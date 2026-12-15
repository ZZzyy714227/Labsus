/**
 * Dual-environment Module Worker entrypoint for LABSUS physics & benches.
 * Supports both Browser Web Workers (`new Worker(..., { type: "module" })`)
 * and Node.js `worker_threads`.
 */
import { executeSimTask } from "./sim-runtime.js";

const isNodeRuntime = (typeof process !== "undefined" && !!(process.versions && process.versions.node) && typeof WorkerGlobalScope === "undefined");

function dispatchTaskMessage(msg, postFn) {
  if (!msg || typeof msg.id === "undefined") return;
  try {
    const result = executeSimTask(msg.task);
    postFn({ id: msg.id, ok: true, result });
  } catch (err) {
    postFn({
      id: msg.id,
      ok: false,
      error: (err && err.stack) ? err.stack : String(err)
    });
  }
}

if (isNodeRuntime) {
  const { parentPort } = await import("node:worker_threads");
  if (parentPort) {
    parentPort.on("message", (msg) => {
      dispatchTaskMessage(msg, (payload) => parentPort.postMessage(payload));
    });
  }
} else if (typeof self !== "undefined") {
  self.onmessage = (ev) => {
    dispatchTaskMessage(ev && ev.data, (payload) => self.postMessage(payload));
  };
}
