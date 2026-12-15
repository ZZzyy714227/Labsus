/**
 * Multi-core Worker Pool for LABSUS compute tasks.
 * - Browser: spawns native Module Web Workers (`new Worker(..., { type: "module" })`) over HTTP(S).
 *   Automatically falls back to in-thread execution if Workers are unavailable or blocked (e.g. legacy file://).
 * - Node.js: spawns `node:worker_threads` ESM Workers with the exact same `sim-worker.js` file.
 */
const isNode = (typeof process !== "undefined" && !!(process.versions && process.versions.node) && typeof document === "undefined" && typeof WorkerGlobalScope === "undefined");

function detectHardwareThreads() {
  try {
    if (!isNode && typeof navigator !== "undefined" && navigator.hardwareConcurrency > 0) {
      return Math.max(2, Math.min(6, navigator.hardwareConcurrency));
    }
  } catch (e) { /* ignore */ }
  return 4;
}

export class SimWorkerPool {
  constructor(opts = {}) {
    this.maxWorkers = opts.maxWorkers || detectHardwareThreads();
    this.workerUrl = opts.workerUrl || new URL("./sim-worker.js", import.meta.url).href;
    this._workers = [];
    this._rrIndex = 0;
    this._nextTaskId = 1;
    this._pending = new Map();
    this._initPromise = null;
    this._disabled = !!opts.disabled;
    this._nodeRuntime = null;
    this._lastBackend = "idle";
  }

  _canUseBrowserWorkers() {
    if (isNode || this._disabled) return false;
    if (typeof Worker !== "function") return false;
    try {
      if (typeof location !== "undefined" && location.protocol === "file:") return false;
    } catch (e) { /* ignore */ }
    return true;
  }

  async _ensureWorkers(desiredCount) {
    const target = Math.max(1, Math.min(this.maxWorkers, desiredCount || this.maxWorkers));
    if (this._workers.length >= target) return true;
    if (this._disabled) return false;
    if (this._initPromise) {
      await this._initPromise;
      return this._workers.length > 0;
    }

    this._initPromise = (async () => {
      try {
        if (isNode) {
          const wt = await import("node:worker_threads");
          const os = await import("node:os");
          const cpuCap = Math.max(2, Math.min(this.maxWorkers, (os.cpus() || []).length || 4));
          const n = Math.min(cpuCap, target);
          while (this._workers.length < n) {
            const w = new wt.Worker(new URL("./sim-worker.js", import.meta.url), { execArgv: [] });
            this._wireWorker(w, true);
            this._workers.push({ worker: w, isNode: true });
          }
          this._lastBackend = "node:worker_threads";
        } else if (this._canUseBrowserWorkers()) {
          while (this._workers.length < target) {
            const w = new Worker(this.workerUrl, { type: "module" });
            this._wireWorker(w, false);
            this._workers.push({ worker: w, isNode: false });
          }
          this._lastBackend = "web_worker";
        }
      } catch (err) {
        this._disabled = true;
        this._terminateWorkers();
      } finally {
        this._initPromise = null;
      }
    })();

    await this._initPromise;
    return this._workers.length > 0;
  }

  _wireWorker(w, nodeMode) {
    const onMsg = (payload) => {
      const msg = nodeMode ? payload : (payload && payload.data);
      if (!msg || typeof msg.id === "undefined") return;
      const entry = this._pending.get(msg.id);
      if (!entry) return;
      this._pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(msg.error || "Worker task failed"));
    };
    const onErr = (err) => {
      const msg = (err && err.message) ? err.message : "Worker crashed";
      for (const [id, entry] of this._pending.entries()) {
        if (entry.worker === w) {
          this._pending.delete(id);
          entry.reject(new Error(msg));
        }
      }
    };
    if (nodeMode) {
      w.on("message", onMsg);
      w.on("error", onErr);
    } else {
      w.onmessage = onMsg;
      w.onerror = onErr;
    }
  }

  async _runLocalFallback(task) {
    this._lastBackend = "main_thread_fallback";
    if (!isNode && typeof globalThis.CAR_CAPABILITY !== "undefined" && typeof globalThis.VehicleDynamics15DOF === "function") {
      // Browser main thread already has classic globals loaded; execute directly without double-importing ESM
      const snap = task.snapshot || null;
      const type = task.type;
      if (type === "ping") return { ok: true, hasEngine: true };
      if (type === "measureCapability" || type === "chaosForCar") {
        const useSnap = snap || (task.S && typeof globalThis.compileVehicleSnapshot === "function"
          ? globalThis.compileVehicleSnapshot(task.S, task.SIM || {})
          : null);
        const cap = globalThis.CAR_CAPABILITY.measure({
          snapshot: useSnap || undefined,
          S: useSnap ? undefined : task.S,
          SIM: useSnap ? undefined : task.SIM,
          dt: task.dt || 0.002,
          quick: (type === "chaosForCar") ? (task.quick !== false) : !!task.quick,
          force: true
        });
        return { key: globalThis.CAR_CAPABILITY._cfgKey(useSnap || task.S), cap };
      }
      if (type === "runRideBench") {
        const o = Object.assign({}, task.opts || {}, snap ? { snapshot: snap } : {});
        return globalThis.RIDE_BENCH.run(task.test || o.test || "step", o);
      }
      if (type === "runLatBench") {
        const o = Object.assign({}, task.opts || {}, snap ? { snapshot: snap } : {});
        return globalThis.LAT_BENCH[task.method || "steadyCircle"](o);
      }
      if (type === "runLongBench") {
        const o = Object.assign({}, task.opts || {}, snap ? { snapshot: snap } : {});
        return globalThis.LONG_BENCH[task.method || "accelTest"](o);
      }
      if (type === "runTrackLimit") {
        const useSnap = snap || (task.S && typeof globalThis.compileVehicleSnapshot === "function"
          ? globalThis.compileVehicleSnapshot(task.S, task.SIM || {}) : null);
        const o = Object.assign({}, task.opts || {}, useSnap ? { snapshot: useSnap } : {});
        if (globalThis.COMPARE && typeof globalThis.COMPARE.trackLimit === "function") {
          return globalThis.COMPARE.trackLimit(o);
        }
      }
      if (type === "runBatch") {
        const out = [];
        for (const sub of (task.tasks || [])) out.push(await this._runLocalFallback(sub));
        return out;
      }
    }
    if (!this._nodeRuntime) {
      this._nodeRuntime = await import("./sim-runtime.js");
    }
    return this._nodeRuntime.executeSimTask(task);
  }

  async runTask(task, opts = {}) {
    const ok = await this._ensureWorkers(opts.workerHint || this.maxWorkers);
    if (!ok || !this._workers.length) {
      return this._runLocalFallback(task);
    }
    const slot = this._workers[this._rrIndex % this._workers.length];
    this._rrIndex = (this._rrIndex + 1) % this._workers.length;
    const id = this._nextTaskId++;
    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject, worker: slot.worker });
      try {
        slot.worker.postMessage({ id, task });
      } catch (err) {
        this._pending.delete(id);
        reject(err);
      }
    });
  }

  async runBatch(tasks) {
    if (!Array.isArray(tasks) || tasks.length === 0) return [];
    await this._ensureWorkers(Math.min(this.maxWorkers, tasks.length));
    return Promise.all(tasks.map((task) => this.runTask(task, { workerHint: tasks.length })));
  }

  /**
   * Parallelize multi-car `CAR_CAPABILITY` profiling (e.g. Chaos 6-car envelope build).
   * Compiles JSON-safe `VehicleSnapshot` per car, runs across worker threads, and returns `[{ key, cap }, ...]`.
   */
  async measureCapabilitiesParallel(configs, opts = {}) {
    const list = Array.isArray(configs) ? configs : [];
    if (!list.length) return [];
    const quick = opts.quick !== false;
    const simGlobal = (typeof globalThis.SIM !== "undefined") ? globalThis.SIM : {};
    const compileFn = globalThis.compileVehicleSnapshot || (this._nodeRuntime && this._nodeRuntime.compileVehicleSnapshot);
    const tasks = list.map((item) => {
      const cfg = (item && item._isSnapshot) ? item : null;
      const rawS = cfg ? null : ((item && item.S_cfg) || (item && item.S) || item);
      const rawSim = (item && item.SIM) || simGlobal;
      const snapshot = cfg || (compileFn ? compileFn(rawS, rawSim) : null);
      return {
        type: "chaosForCar",
        snapshot,
        S: snapshot ? undefined : rawS,
        SIM: snapshot ? undefined : rawSim,
        quick,
        dt: opts.dt || 0.002
      };
    });
    return this.runBatch(tasks);
  }

  _terminateWorkers() {
    const terms = [];
    for (const slot of this._workers) {
      try {
        if (slot.isNode && typeof slot.worker.removeAllListeners === "function") {
          slot.worker.removeAllListeners("message");
          slot.worker.removeAllListeners("error");
        }
        if (slot.isNode && typeof slot.worker.unref === "function") {
          slot.worker.unref();
        }
        const p = slot.worker.terminate();
        if (p && typeof p.then === "function") terms.push(p);
      } catch (e) { /* ignore */ }
    }
    this._workers = [];
    for (const [id, entry] of this._pending.entries()) {
      this._pending.delete(id);
      entry.reject(new Error("SimWorkerPool terminated"));
    }
    return terms;
  }

  async terminate() {
    const terms = this._terminateWorkers();
    if (terms.length) {
      await Promise.allSettled(terms);
    }
  }

  getStats() {
    return {
      backend: this._lastBackend,
      activeWorkers: this._workers.length,
      maxWorkers: this.maxWorkers,
      pending: this._pending.size
    };
  }
}

if (!isNode && typeof globalThis !== "undefined") {
  if (!globalThis.LABSUS_WORKERS) {
    globalThis.LABSUS_WORKERS = new SimWorkerPool();
  }
  if (typeof globalThis.window !== "undefined" && !globalThis.window.LABSUS_WORKERS) {
    globalThis.window.LABSUS_WORKERS = globalThis.LABSUS_WORKERS;
  }
}
