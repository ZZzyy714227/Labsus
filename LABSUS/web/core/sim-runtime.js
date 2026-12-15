/**
 * Native ES Module facade over single-source pure LABSUS physics and bench modules.
 * Shared identically by Browser Module Web Workers (`type: "module"`) and Node.js ESM/`worker_threads`.
 */
import "./worker-env.js";
import "../js/02c-vehicle-classes.js";
import "../js/04-dynamics.js";
import "../js/16-powertrain.js";
import "../js/10a-track-paths.js";
import "../js/10b-vehicle-core.js";
import "../js/18-ride-bench.js";
import "../js/20-lat-bench.js";
import "../js/21-car-capability.js";
import "../js/23-long-bench.js";
import "../js/29-chaos-arena.js";

const G = globalThis;

export const VehicleDynamics15DOF = G.VehicleDynamics15DOF;
export const UniversalAutoPilot = G.UniversalAutoPilot;
export const WHEEL_IDX = G.WHEEL_IDX;
export const applyWallCollision = G.applyWallCollision;
export const stageRoadIso = G.stageRoadIso;
export const compileVehicleSnapshot = G.compileVehicleSnapshot;

export const POWERTRAIN = G.POWERTRAIN;
export const POWERTRAIN_PRESETS = G.POWERTRAIN_PRESETS;
export const LAUNCH_MODES = G.LAUNCH_MODES;
export const VEHICLE_CLASS_META = G.VEHICLE_CLASS_META;
export const CHAOS_MIXED_ROSTER = G.CHAOS_MIXED_ROSTER;
export const VEHICLE_CLASSES = G.VEHICLE_CLASSES;

export const CAR_CAPABILITY = G.CAR_CAPABILITY;
export const RIDE_BENCH = G.RIDE_BENCH;
export const LAT_BENCH = G.LAT_BENCH;
export const LONG_BENCH = G.LONG_BENCH;

export const TrackPath = G.TrackPath;
export const CirclePath = G.CirclePath;
export const StraightPath = G.StraightPath;
export const CircuitPath = G.CircuitPath;
export const ChaosTrackPath = G.ChaosTrackPath;
export const CHAOS_TRACK_DATA = G.CHAOS_TRACK_DATA;
export const CHAOS_TRACK_META = G.CHAOS_TRACK_META;
export const isoProfileAtMm = G.isoProfileAtMm;

/**
 * Strip non-cloneable helper methods when serializing analytic outputs across Worker boundaries.
 */
function sanitizeAnalyticResult(res) {
  if (!res || typeof res !== "object") return res;
  const out = {};
  for (const k of Object.keys(res)) {
    if (typeof res[k] !== "function") out[k] = res[k];
  }
  return out;
}

/**
 * Pure stateless controlled constant-radius lateral limit sweep (`COMPARE.trackLimit` parity).
 */
export function runTrackLimit(snapshot, opts = {}) {
  if (typeof VehicleDynamics15DOF !== "function") {
    throw new Error("VehicleDynamics15DOF is not loaded in worker runtime");
  }
  const dt = opts.dt || 0.002;
  const steer = opts.steerDeg === undefined ? 8.0 : opts.steerDeg;
  const speeds = opts.speeds || [8, 10, 12, 14, 16, 18];
  const settle = opts.settleSecs === undefined ? 4.0 : opts.settleSecs;
  const avgWin = opts.avgSecs === undefined ? 1.5 : opts.avgSecs;
  const envFlat = { grade: 0, bumpNoise: 0 };

  const rows = [];
  for (let si = 0; si < speeds.length; si++) {
    const u0 = speeds[si];
    const car = new VehicleDynamics15DOF(snapshot, opts.SIM || {}, u0);
    const n = Math.round(settle / dt);
    const nAvg = Math.round(avgWin / dt);
    let sumAy = 0, cnt = 0, maxR = 0;
    for (let i = 0; i < n; i++) {
      car.step({ steer, throttle: 0.55, brake: 0, drs: false }, envFlat, dt);
      car.state.u = u0;
      if (i >= n - nAvg) {
        const ay = Math.abs(car.state.u * car.state.r);
        sumAy += ay;
        cnt++;
        const R = Math.abs(car.state.r) > 1e-6 ? Math.abs(car.state.u / car.state.r) : 1e9;
        if (R > maxR) maxR = R;
      }
    }
    const ay = cnt ? sumAy / cnt : NaN;
    rows.push({
      u: u0,
      ayG: ay / 9.81,
      radius: cnt ? Math.abs(u0) / Math.max(1e-6, Math.abs(ay / Math.max(1e-6, u0))) : NaN,
      maxR
    });
  }

  let best = rows[0];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].ayG > best.ayG) best = rows[i];
  }
  const atLimit = best.u < speeds[speeds.length - 1];
  return {
    kind: "track",
    spec: { steerDeg: steer, dt, settleSecs: settle, avgSecs: avgWin, speeds: speeds.slice() },
    metrics: {
      peakAyG: best.ayG,
      speedAtPeak: best.u,
      radiusAtPeak: best.radius,
      reachedLimit: atLimit
    },
    points: rows
  };
}

/**
 * Execute a stateless simulation or bench task given an immutable `VehicleSnapshot`.
 * All heavy physics runs execute against private instance state with zero shared global mutation.
 * @param {object} task
 */
export function executeSimTask(task) {
  if (!task || typeof task !== "object") {
    throw new Error("executeSimTask requires a task object");
  }
  const type = task.type;
  const snap = task.snapshot || null;

  if (type === "ping") {
    return { ok: true, hasEngine: typeof VehicleDynamics15DOF === "function" };
  }

  if (type === "measureCapability" || type === "chaosForCar") {
    if (!CAR_CAPABILITY || typeof CAR_CAPABILITY.measure !== "function") {
      throw new Error("CAR_CAPABILITY is not loaded in worker runtime");
    }
    const useSnap = snap || (task.S && compileVehicleSnapshot
      ? compileVehicleSnapshot(task.S, task.SIM || {})
      : null);
    if (!useSnap) throw new Error("Capability task requires snapshot or S");
    const quick = (type === "chaosForCar") ? (task.quick !== false) : !!task.quick;
    const cap = CAR_CAPABILITY.measure({
      snapshot: useSnap,
      dt: task.dt || 0.002,
      quick,
      force: true
    });
    const key = CAR_CAPABILITY._cfgKey(useSnap);
    return { key, cap };
  }

  if (type === "runRideBench") {
    const o = Object.assign({}, task.opts || {});
    if (snap) o.snapshot = snap;
    if (task.S && !o.S) o.S = task.S;
    if (task.SIM && !o.SIM) o.SIM = task.SIM;
    const testName = task.test || o.test || "step";
    return RIDE_BENCH.run(testName, o);
  }

  if (type === "runLatBench") {
    const method = task.method || "steadyCircle";
    if (typeof LAT_BENCH[method] !== "function") {
      throw new Error("Unknown LAT_BENCH method: " + method);
    }
    const o = Object.assign({}, task.opts || {});
    if (snap) o.snapshot = snap;
    if (task.S && !o.S) o.S = task.S;
    if (task.SIM && !o.SIM) o.SIM = task.SIM;
    const res = LAT_BENCH[method](o);
    return (method === "analytic") ? sanitizeAnalyticResult(res) : res;
  }

  if (type === "runLongBench") {
    const method = task.method || "accelTest";
    if (typeof LONG_BENCH[method] !== "function") {
      throw new Error("Unknown LONG_BENCH method: " + method);
    }
    const o = Object.assign({}, task.opts || {});
    if (snap) o.snapshot = snap;
    if (task.S && !o.S) o.S = task.S;
    if (task.SIM && !o.SIM) o.SIM = task.SIM;
    return LONG_BENCH[method](o);
  }

  if (type === "runTrackLimit") {
    const useSnap = snap || (task.S && compileVehicleSnapshot
      ? compileVehicleSnapshot(task.S, task.SIM || {})
      : null);
    if (!useSnap) throw new Error("runTrackLimit requires snapshot or S");
    return runTrackLimit(useSnap, task.opts || {});
  }

  if (type === "runBatch") {
    const items = Array.isArray(task.tasks) ? task.tasks : [];
    return items.map((sub) => executeSimTask(sub));
  }

  throw new Error("Unknown simulation task type: " + String(type));
}
