/**
 * Native ES Module facade over single-source LABSUS Parameter Schema Registry (`web/js/01b-param-schema.js`).
 * Ensures Browser ESM modules (config-store, worker-pool) and Node ESM tests read identical schema definitions.
 */
import "./worker-env.js";
import "../js/01b-param-schema.js";

const G = globalThis;

export const PARAM_SCHEMA = G.PARAM_SCHEMA;
export const LABSUS_PARAM_REGISTRY = G.LABSUS_PARAM_REGISTRY;
export default PARAM_SCHEMA;
