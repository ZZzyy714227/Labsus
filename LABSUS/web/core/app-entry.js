/**
 * LABSUS Phase C — Unified Zero-Build ES Module Entrypoint.
 * Imports core shims, convention helpers, and all 53 <script type="module">
 * application modules in verified topological order without a bundler.
 */
import "./worker-env.js";
import "../js/01-core.js";
import "../js/01b-param-schema.js";
import "../js/02-presets.js";
import "../js/02b-livery-modes.js";
import "../js/02c-vehicle-classes.js";
import "../js/03-mechanism.js";
import "../js/04-dynamics.js";
import "../js/05-scene3d.js";
import "../js/05a-viewport2d.js";
import "../js/05b-car3d-webgl.js";
import "../js/05c-car3d-geom.js";
import "../js/05d-car3d-vehicles.js";
import "../js/06-ui-panels.js";
import "../js/06b-engine-client.js";
import "../js/06c-analysis-panels.js";
import "../js/14-tire-lab.js";
import "../js/07-plots.js";
import "../js/08-interact.js";
import "../js/09-track.js";
import "../js/09b-track-stage.js";
import "../js/10-eval.js";
import "../js/10a-track-paths.js";
import "../js/10b-vehicle-core.js";
import "../js/11-stages.js";
import "../js/11b-slope-render.js";
import "../js/11b-stage-slope.js";
import "../js/11c-stage-skidpad.js";
import "../js/11d-circuit-scenery.js";
import "../js/11e-circuit-render.js";
import "../js/11f-stage-circuit.js";
import "../js/11g-stage-telemetry.js";
import "../js/11h-stage-bootstrap.js";
import "../js/12-v4-arrange.js";
import "../js/16-powertrain.js";
import "../js/16b-powertrain-ui.js";
import "../js/16c-perf-tiers.js";
import "../js/17-damper4q.js";
import "../js/18-ride-bench.js";
import "../js/19-compare.js";
import "../js/20-lat-bench.js";
import "../js/21-car-capability.js";
import "../js/22-optimizer.js";
import "../js/23-long-bench.js";
import "../js/24-fsae-arena.js";
import "../js/24b-fsae-stage.js";
import "../js/26-report-charts.js";
import "../js/25-full-report.js";
import "../js/25b-report-modal.js";
import "../js/27-report-package.js";
import "../js/28-ai-loop.js";
import "../js/29-chaos-arena.js";
import "../js/29b-chaos-stage.js";
import "../js/30-sound-engine.js";
import "./param-schema.js";
import "./convention.js";
import "./config-store.js";
import "./worker-pool.js";
import { LABSUS_MODULE_GRAPH, validateModuleGraph, verifyScriptOrder } from "./module-graph.js";

export {
  LABSUS_MODULE_GRAPH,
  validateModuleGraph,
  verifyScriptOrder
};
