/**
 * Compatibility shim loaded first in worker/ESM runtimes so single-source
 * browser scripts assigning to `window.*` populate `globalThis.*` cleanly.
 */
if (typeof globalThis.window === "undefined") {
  globalThis.window = globalThis;
}
