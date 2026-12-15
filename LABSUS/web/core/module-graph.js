/**
 * LABSUS Phase C — Declarative Zero-Build ES Module Dependency Graph.
 *
 * Documents every browser module (<script type="module">) and core ESM facade
 * in verified topological load order, eliminating implicit load-order debt.
 */

export const LABSUS_MODULE_GRAPH = Object.freeze([
  {
    "id": "vendor/three.min.js",
    "kind": "classic-umd",
    "layer": "vendor",
    "deps": [],
    "provides": [
      "THREE"
    ]
  },
  {
    "id": "js/01-core.js",
    "kind": "es-module",
    "layer": "physics-kernel",
    "deps": [],
    "provides": [
      "abs",
      "D2R",
      "add",
      "sub",
      "mul",
      "dot",
      "cross",
      "len",
      "nrm",
      "dst",
      "cpy",
      "lerp3"
    ]
  },
  {
    "id": "js/01b-param-schema.js",
    "kind": "es-module",
    "layer": "physics-kernel",
    "deps": [],
    "provides": [
      "PARAM_SCHEMA",
      "LABSUS_PARAM_REGISTRY"
    ]
  },
  {
    "id": "js/02-presets.js",
    "kind": "es-module",
    "layer": "physics-kernel",
    "deps": [
      "js/01-core.js"
    ],
    "provides": [
      "VEHICLE_PRESETS",
      "HP_META",
      "S",
      "loadVehiclePreset",
      "initData",
      "MASS_ITEMS_FSAE",
      "massItemsFSAE",
      "massPropsOf",
      "_massPropsCache",
      "fsaeMassProps",
      "resolveYawInertia"
    ]
  },
  {
    "id": "js/02b-livery-modes.js",
    "kind": "es-module",
    "layer": "physics-kernel",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js"
    ],
    "provides": [
      "LIVERY_ORDER",
      "LIVERY_PROFILES",
      "_cloneObj",
      "_applyProfileToStateObj",
      "_archMassScale",
      "_buildLiveryPowertrainSpec",
      "LIVERY_MODES"
    ]
  },
  {
    "id": "js/02c-vehicle-classes.js",
    "kind": "es-module",
    "layer": "physics-kernel",
    "deps": [
      "js/02-presets.js"
    ],
    "provides": [
      "LAUNCH_MODES",
      "VEHICLE_CLASS_META",
      "CHAOS_MIXED_ROSTER",
      "VEHICLE_CLASSES"
    ]
  },
  {
    "id": "js/03-mechanism.js",
    "kind": "es-module",
    "layer": "physics-kernel",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js"
    ],
    "provides": [
      "buildMech",
      "projLink",
      "projHinge",
      "projBody",
      "projRockerStrut",
      "residual",
      "sweepProj",
      "solveKin",
      "setChassis",
      "resetMech",
      "driveTo",
      "isect2"
    ]
  },
  {
    "id": "js/04-dynamics.js",
    "kind": "es-module",
    "layer": "physics-kernel",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js"
    ],
    "provides": [
      "ROAD_ISO_N0",
      "ROAD_ISO_W",
      "ROAD_ISO_NMIN",
      "ROAD_ISO_NH",
      "ROAD_ISO_SEED",
      "ROAD_ISO",
      "isoRand",
      "isoRmsMm",
      "_isoCache",
      "isoHarmonics",
      "isoProfileAtMm",
      "isoProfileMm"
    ]
  },
  {
    "id": "js/05-scene3d.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js"
    ],
    "provides": [
      "EC",
      "circPts",
      "cylinder",
      "box3D",
      "springPts",
      "bellows3D",
      "arcTube",
      "buildScenePRO",
      "buildGT3Spaceframe",
      "buildBajaSpaceframe",
      "buildDecoupledImpactSpaceframe",
      "buildPowertrainEDU"
    ]
  },
  {
    "id": "js/05a-viewport2d.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05-scene3d.js"
    ],
    "provides": [
      "VDEF",
      "VW",
      "initViews",
      "sizeView",
      "toggleMax",
      "camIso",
      "P2",
      "fitPoints",
      "fitView",
      "dash",
      "dimLine",
      "angArc"
    ]
  },
  {
    "id": "js/05b-car3d-webgl.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "vendor/three.min.js",
      "js/01-core.js",
      "js/02-presets.js",
      "js/02b-livery-modes.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js"
    ],
    "provides": [
      "_CAR3D_GL_NS",
      "CAR3D_GL"
    ]
  },
  {
    "id": "js/05c-car3d-geom.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "vendor/three.min.js",
      "js/01-core.js",
      "js/05b-car3d-webgl.js"
    ],
    "provides": [
      "_CAR3D_GL_NS"
    ]
  },
  {
    "id": "js/05d-car3d-vehicles.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "vendor/three.min.js",
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05b-car3d-webgl.js"
    ],
    "provides": []
  },
  {
    "id": "js/06-ui-panels.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "js/01-core.js",
      "js/01b-param-schema.js",
      "js/02-presets.js",
      "js/02c-vehicle-classes.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js"
    ],
    "provides": [
      "PICK",
      "UI",
      "E",
      "EH",
      "groupDiv",
      "sec",
      "rowSlider",
      "rowSchemaSlider",
      "rowBtns",
      "chkList",
      "KPI_HINTS",
      "ro"
    ]
  },
  {
    "id": "js/06b-engine-client.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/06-ui-panels.js"
    ],
    "provides": [
      "ENG",
      "engRow",
      "engNum",
      "setKcStatus",
      "engineSyncTb",
      "engineDisconnect",
      "presetBushings",
      "_ENGINE_DWB_KEYS",
      "_engineSafePoints",
      "_engineSafeArch",
      "enginePayload",
      "engineRender"
    ]
  },
  {
    "id": "js/06c-analysis-panels.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "js/01-core.js",
      "js/01b-param-schema.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05b-car3d-webgl.js",
      "js/06-ui-panels.js"
    ],
    "provides": [
      "SENS",
      "SENS_OBJ",
      "sensSweepVal",
      "sensMetricVal",
      "sensWheelRate",
      "sensParamList",
      "sensParamByKey",
      "buildSensitivityPanel",
      "renderSensResult",
      "drawSensChart",
      "runSensitivitySweep",
      "SETUPS"
    ]
  },
  {
    "id": "js/14-tire-lab.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/06-ui-panels.js"
    ],
    "provides": [
      "_tlEsc",
      "TIRE_LAB"
    ]
  },
  {
    "id": "js/07-plots.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js"
    ],
    "provides": [
      "plotXYMulti",
      "fitAll",
      "updateReadouts",
      "plotXYOverlay",
      "kcMeasuredRMS",
      "plotUsCurve",
      "drawPlots"
    ]
  },
  {
    "id": "js/08-interact.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js",
      "js/06b-engine-client.js",
      "js/06c-analysis-panels.js",
      "js/07-plots.js"
    ],
    "provides": [
      "HP_SAVE_KEY",
      "hpValidate",
      "hpSnapshot",
      "hpSave",
      "hpLoad",
      "hpReset",
      "hpExport",
      "hpImport",
      "buildPersistencePanel",
      "buildSystemShowPanel",
      "hookView",
      "pickNode"
    ]
  },
  {
    "id": "js/09-track.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js",
      "js/06b-engine-client.js",
      "js/07-plots.js"
    ],
    "provides": [
      "TPHYS",
      "TRK",
      "TRACK_PRESETS",
      "trackPayload",
      "trackFlagsNote",
      "trackExit",
      "applyTrackFrame",
      "trackStep",
      "fitTopViewToTrack",
      "drawTrackOverlay",
      "renderTrackTelemetry",
      "syncTrackUI"
    ]
  },
  {
    "id": "js/09b-track-stage.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05-scene3d.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js",
      "js/06b-engine-client.js",
      "js/08-interact.js",
      "js/09-track.js"
    ],
    "provides": [
      "STAGE",
      "STAGE_CAMS",
      "STAGE_CAM_OFF",
      "_stageOpenSetup",
      "_stageCloseSetup",
      "_stageBuild",
      "drawStageSetupPreview",
      "trackStageRun",
      "_stageUpdateModel",
      "_stageSize",
      "_stageOpen",
      "stageCam"
    ]
  },
  {
    "id": "js/10-eval.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js",
      "js/06b-engine-client.js",
      "js/06c-analysis-panels.js"
    ],
    "provides": [
      "applyTheme",
      "EVAL_BENCHMARKS",
      "getEvalBenchmarks",
      "calculateEvaluationData",
      "openSuspensionEvaluation",
      "exportDesignReport",
      "drawRadarChart"
    ]
  },
  {
    "id": "js/10a-track-paths.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/06-ui-panels.js"
    ],
    "provides": [
      "TrackPath",
      "CirclePath",
      "StraightPath",
      "CircuitPath"
    ]
  },
  {
    "id": "js/10b-vehicle-core.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/02c-vehicle-classes.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js",
      "js/09-track.js"
    ],
    "provides": [
      "UniversalAutoPilot",
      "WHEEL_IDX",
      "applyWallCollision",
      "stageRoadIso",
      "VehicleDynamics15DOF",
      "compileVehicleSnapshot"
    ]
  },
  {
    "id": "js/11-stages.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/09b-track-stage.js",
      "js/10a-track-paths.js",
      "js/10b-vehicle-core.js"
    ],
    "provides": [
      "buildShanghaiCircuit",
      "paintStageError",
      "STAGE_SHARED",
      "_tireSpinAngles"
    ]
  },
  {
    "id": "js/11b-slope-render.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/05-scene3d.js",
      "js/05b-car3d-webgl.js",
      "js/06-ui-panels.js",
      "js/09b-track-stage.js",
      "js/11-stages.js"
    ],
    "provides": [
      "renderSlopeScene"
    ]
  },
  {
    "id": "js/11b-stage-slope.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05-scene3d.js",
      "js/05b-car3d-webgl.js",
      "js/06-ui-panels.js",
      "js/09b-track-stage.js",
      "js/10a-track-paths.js",
      "js/10b-vehicle-core.js",
      "js/11-stages.js",
      "js/11b-slope-render.js"
    ],
    "provides": [
      "SLOPE_STAGE",
      "SLOPE_CAMS_CONFIG",
      "openSlopeStage",
      "closeSlopeStage",
      "slopeStageLoop",
      "updateSlopeHUD",
      "syncSlopeScenarioUI",
      "initSlopeStageEvents"
    ]
  },
  {
    "id": "js/11c-stage-skidpad.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05-scene3d.js",
      "js/05a-viewport2d.js",
      "js/05b-car3d-webgl.js",
      "js/09b-track-stage.js",
      "js/10a-track-paths.js",
      "js/10b-vehicle-core.js",
      "js/11-stages.js",
      "js/11b-stage-slope.js"
    ],
    "provides": [
      "SKIDPAD_STAGE",
      "SKIDPAD_CAMS_CONFIG",
      "openSkidpadStage",
      "closeSkidpadStage",
      "skidpadStageLoop",
      "renderSkidpadScene",
      "updateSkidpadHUD",
      "initSkidpadStageEvents"
    ]
  },
  {
    "id": "js/11d-circuit-scenery.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [],
    "provides": [
      "CIRCUIT_LIGHTING",
      "renderCircuitLandmarks"
    ]
  },
  {
    "id": "js/11e-circuit-render.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/05b-car3d-webgl.js",
      "js/06-ui-panels.js",
      "js/11-stages.js",
      "js/11d-circuit-scenery.js"
    ],
    "provides": [
      "renderCircuitScene"
    ]
  },
  {
    "id": "js/11f-stage-circuit.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05-scene3d.js",
      "js/05b-car3d-webgl.js",
      "js/09b-track-stage.js",
      "js/10a-track-paths.js",
      "js/10b-vehicle-core.js",
      "js/11-stages.js",
      "js/11b-stage-slope.js",
      "js/11c-stage-skidpad.js",
      "js/11e-circuit-render.js"
    ],
    "provides": [
      "CIRCUIT_STAGE",
      "updateCircuitPanelLayout",
      "toggleCircuitPanel",
      "setCircuitTelemetryTab",
      "setCircuitAggressiveness",
      "switchCircuitVehicle",
      "initCircuitStageEvents",
      "renderCircuitTelemetry",
      "openCircuitStage",
      "closeCircuitStage",
      "respawnCircuitVehicle",
      "trackLimitsAndLaps"
    ]
  },
  {
    "id": "js/11g-stage-telemetry.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/04-dynamics.js",
      "js/06-ui-panels.js"
    ],
    "provides": [
      "LapTelemetryRecorder",
      "TELEMETRY_LOG_STATE",
      "openCircuitTelemetryLogModal",
      "closeCircuitTelemetryLogModal",
      "toggleCircuitTelemetryLog",
      "handleTelemetryCanvasMouseMove",
      "handleTelemetryCanvasMouseLeave",
      "exportTelemetryCSV",
      "renderTelemetryLogCanvas"
    ]
  },
  {
    "id": "js/11h-stage-bootstrap.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/05b-car3d-webgl.js",
      "js/06-ui-panels.js",
      "js/06b-engine-client.js",
      "js/08-interact.js",
      "js/10-eval.js",
      "js/11b-stage-slope.js",
      "js/11c-stage-skidpad.js",
      "js/11f-stage-circuit.js"
    ],
    "provides": [
      "evalBtn",
      "evalCloseBtn"
    ]
  },
  {
    "id": "js/12-v4-arrange.js",
    "kind": "es-module",
    "layer": "ui-viewport",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js",
      "js/06b-engine-client.js",
      "js/07-plots.js",
      "js/10-eval.js",
      "js/11f-stage-circuit.js"
    ],
    "provides": [
      "V4",
      "v4Rgba",
      "V4_TOKEN_KEYS",
      "V4THEMES",
      "v4TintPal",
      "V4_CUSTOM_DEF",
      "V4_CUSTOM_LB",
      "v4CustomCss",
      "v4CustomPal",
      "v4Apply",
      "v4BuildThemePop",
      "v4RenderThemePop"
    ]
  },
  {
    "id": "js/16-powertrain.js",
    "kind": "es-module",
    "layer": "benches-powertrain",
    "deps": [
      "js/01-core.js",
      "js/06-ui-panels.js",
      "js/10b-vehicle-core.js",
      "js/11f-stage-circuit.js"
    ],
    "provides": [
      "POWERTRAIN",
      "POWERTRAIN_PRESETS"
    ]
  },
  {
    "id": "js/16b-powertrain-ui.js",
    "kind": "es-module",
    "layer": "benches-powertrain",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js",
      "js/10b-vehicle-core.js",
      "js/11b-stage-slope.js",
      "js/11c-stage-skidpad.js",
      "js/11f-stage-circuit.js",
      "js/16-powertrain.js"
    ],
    "provides": []
  },
  {
    "id": "js/16c-perf-tiers.js",
    "kind": "es-module",
    "layer": "benches-powertrain",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js",
      "js/14-tire-lab.js",
      "js/09-track.js",
      "js/16-powertrain.js"
    ],
    "provides": [
      "TIRE_TIERS",
      "POWER_TIERS",
      "PERF_TIERS",
      "PERF",
      "__PERF_UI_READY"
    ]
  },
  {
    "id": "js/17-damper4q.js",
    "kind": "es-module",
    "layer": "benches-powertrain",
    "deps": [
      "js/01-core.js",
      "js/04-dynamics.js"
    ],
    "provides": [
      "DAMPER4Q"
    ]
  },
  {
    "id": "js/18-ride-bench.js",
    "kind": "es-module",
    "layer": "benches-powertrain",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/06-ui-panels.js",
      "js/10b-vehicle-core.js"
    ],
    "provides": [
      "RIDE_BENCH"
    ]
  },
  {
    "id": "js/19-compare.js",
    "kind": "es-module",
    "layer": "benches-powertrain",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/06-ui-panels.js",
      "js/06c-analysis-panels.js",
      "js/10-eval.js",
      "js/10b-vehicle-core.js",
      "js/16-powertrain.js",
      "js/18-ride-bench.js"
    ],
    "provides": [
      "COMPARE"
    ]
  },
  {
    "id": "js/20-lat-bench.js",
    "kind": "es-module",
    "layer": "benches-powertrain",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/10b-vehicle-core.js"
    ],
    "provides": [
      "LAT_BENCH"
    ]
  },
  {
    "id": "js/21-car-capability.js",
    "kind": "es-module",
    "layer": "benches-powertrain",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/10a-track-paths.js",
      "js/10b-vehicle-core.js",
      "js/16-powertrain.js",
      "js/20-lat-bench.js"
    ],
    "provides": [
      "CAR_CAPABILITY"
    ]
  },
  {
    "id": "js/22-optimizer.js",
    "kind": "es-module",
    "layer": "benches-powertrain",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/06-ui-panels.js",
      "js/06c-analysis-panels.js"
    ],
    "provides": [
      "OPTIMIZER"
    ]
  },
  {
    "id": "js/23-long-bench.js",
    "kind": "es-module",
    "layer": "benches-powertrain",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/10b-vehicle-core.js"
    ],
    "provides": [
      "LONG_BENCH"
    ]
  },
  {
    "id": "js/24-fsae-arena.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js"
    ],
    "provides": [
      "FSAE_TRACK_DATA",
      "FSAE_AUTOCROSS_META",
      "computeFsaeAccelScore",
      "computeFsaeSkidpadScore",
      "computeFsaeAutocrossScore",
      "checkFsaeCones",
      "_FsaeBasePath",
      "FsaeAccelPath",
      "FsaeSkidpadPath",
      "FsaeSlalomPath",
      "FsaeAutocrossPath",
      "FsaeDlcPath"
    ]
  },
  {
    "id": "js/24b-fsae-stage.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05-scene3d.js",
      "js/05b-car3d-webgl.js",
      "js/10b-vehicle-core.js",
      "js/11-stages.js",
      "js/11b-stage-slope.js",
      "js/11c-stage-skidpad.js",
      "js/11f-stage-circuit.js",
      "js/16-powertrain.js",
      "js/21-car-capability.js",
      "js/24-fsae-arena.js"
    ],
    "provides": [
      "FSAE_CAMS_CONFIG",
      "FSAE_STAGE",
      "_fsaeGetCapFn",
      "buildFsaePath",
      "_fsaeResetRunState",
      "fsaeBuildSubEvent",
      "fsaeSwitchEvent",
      "fsaeSwitchAutocrossTrack",
      "fsaeSwitchVehicle",
      "fsaeStepSimulation",
      "renderFsaeScene",
      "_renderFsaeMinimap"
    ]
  },
  {
    "id": "js/26-report-charts.js",
    "kind": "es-module",
    "layer": "reports-ai-audio",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js"
    ],
    "provides": [
      "CHART"
    ]
  },
  {
    "id": "js/25-full-report.js",
    "kind": "es-module",
    "layer": "reports-ai-audio",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/06-ui-panels.js",
      "js/14-tire-lab.js",
      "js/08-interact.js",
      "js/10-eval.js",
      "js/10a-track-paths.js",
      "js/10b-vehicle-core.js",
      "js/11-stages.js",
      "js/16-powertrain.js",
      "js/16c-perf-tiers.js",
      "js/18-ride-bench.js",
      "js/19-compare.js",
      "js/20-lat-bench.js",
      "js/21-car-capability.js",
      "js/22-optimizer.js",
      "js/23-long-bench.js",
      "js/24b-fsae-stage.js",
      "js/26-report-charts.js"
    ],
    "provides": [
      "FULL_REPORT"
    ]
  },
  {
    "id": "js/25b-report-modal.js",
    "kind": "es-module",
    "layer": "reports-ai-audio",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js",
      "js/06c-analysis-panels.js",
      "js/08-interact.js",
      "js/25-full-report.js"
    ],
    "provides": []
  },
  {
    "id": "js/27-report-package.js",
    "kind": "es-module",
    "layer": "reports-ai-audio",
    "deps": [
      "js/01-core.js",
      "js/01b-param-schema.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05a-viewport2d.js",
      "js/06-ui-panels.js",
      "js/26-report-charts.js"
    ],
    "provides": [
      "REPORT_PACKAGE"
    ]
  },
  {
    "id": "js/28-ai-loop.js",
    "kind": "es-module",
    "layer": "reports-ai-audio",
    "deps": [
      "js/01-core.js",
      "js/01b-param-schema.js",
      "js/02-presets.js",
      "js/04-dynamics.js",
      "js/06b-engine-client.js",
      "js/06c-analysis-panels.js",
      "js/14-tire-lab.js",
      "js/08-interact.js",
      "js/16-powertrain.js",
      "js/22-optimizer.js",
      "js/25-full-report.js",
      "js/27-report-package.js"
    ],
    "provides": [
      "AI_LOOP",
      "__LABSUS_BOOT_DONE"
    ]
  },
  {
    "id": "js/29-chaos-arena.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/08-interact.js",
      "js/21-car-capability.js"
    ],
    "provides": [
      "CHAOS_TRACK_DATA",
      "CHAOS_TRACK_META",
      "_chaosPlateauBell",
      "_chaosBridgePlateauBell",
      "ChaosTrackPath"
    ]
  },
  {
    "id": "js/29b-chaos-stage.js",
    "kind": "es-module",
    "layer": "stages-track",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/02b-livery-modes.js",
      "js/02c-vehicle-classes.js",
      "js/03-mechanism.js",
      "js/04-dynamics.js",
      "js/05-scene3d.js",
      "js/05a-viewport2d.js",
      "js/05b-car3d-webgl.js",
      "js/06-ui-panels.js",
      "js/08-interact.js",
      "js/10b-vehicle-core.js",
      "js/11-stages.js",
      "js/16-powertrain.js",
      "js/21-car-capability.js",
      "js/29-chaos-arena.js"
    ],
    "provides": [
      "CHAOS_CAMS_CONFIG",
      "CHAOS_STAGE",
      "CHAOS_LINEUP_PRESETS",
      "_chaosActiveOrder",
      "_chaosMatMul3",
      "_chaosPrepareCarConfig",
      "_chaosSpawnCarObj",
      "_chaosInitQualifying",
      "_chaosInitGrid",
      "_chaosHideResults",
      "chaosStartQualifying"
    ]
  },
  {
    "id": "js/30-sound-engine.js",
    "kind": "es-module",
    "layer": "reports-ai-audio",
    "deps": [
      "js/01-core.js",
      "js/02-presets.js",
      "js/08-interact.js"
    ],
    "provides": [
      "LABSUS_AUDIO"
    ]
  },
  {
    "id": "core/worker-env.js",
    "kind": "es-module",
    "layer": "core-esm",
    "staticEsm": true,
    "deps": [],
    "provides": [
      "globalThis.window"
    ]
  },
  {
    "id": "core/param-schema.js",
    "kind": "es-module",
    "layer": "core-esm",
    "staticEsm": true,
    "deps": [
      "core/worker-env.js",
      "js/01b-param-schema.js"
    ],
    "provides": [
      "PARAM_SCHEMA",
      "LABSUS_PARAM_REGISTRY"
    ]
  },
  {
    "id": "core/convention.js",
    "kind": "es-module",
    "layer": "core-esm",
    "staticEsm": true,
    "deps": [
      "core/param-schema.js"
    ],
    "provides": [
      "COORDINATE_CONVENTION",
      "mirrorLeftV3",
      "toV1Point",
      "fromV1Point"
    ]
  },
  {
    "id": "core/config-store.js",
    "kind": "es-module",
    "layer": "core-esm",
    "staticEsm": true,
    "deps": [
      "core/param-schema.js"
    ],
    "provides": [
      "ConfigStore",
      "diffCanonicalStates",
      "createConfigStore"
    ]
  },
  {
    "id": "core/worker-pool.js",
    "kind": "es-module",
    "layer": "core-esm",
    "staticEsm": true,
    "deps": [],
    "provides": [
      "SimWorkerPool",
      "getSharedWorkerPool"
    ]
  },
  {
    "id": "core/sim-runtime.js",
    "kind": "es-module",
    "layer": "core-esm",
    "staticEsm": true,
    "deps": [
      "core/worker-env.js",
      "js/02c-vehicle-classes.js",
      "js/04-dynamics.js",
      "js/10a-track-paths.js",
      "js/10b-vehicle-core.js",
      "js/16-powertrain.js",
      "js/18-ride-bench.js",
      "js/20-lat-bench.js",
      "js/21-car-capability.js",
      "js/23-long-bench.js",
      "js/29-chaos-arena.js"
    ],
    "provides": [
      "executeSimTask",
      "runTrackLimit"
    ]
  },
  {
    "id": "core/module-graph.js",
    "kind": "es-module",
    "layer": "core-esm",
    "staticEsm": true,
    "deps": [],
    "provides": [
      "LABSUS_MODULE_GRAPH",
      "validateModuleGraph",
      "verifyScriptOrder"
    ]
  }
]);

/**
 * Validate topological acyclicity and dependency completeness using Kahn's algorithm.
 */
export function validateModuleGraph(graph = LABSUS_MODULE_GRAPH) {
  const byId = new Map();
  const errors = [];
  for (const node of graph) {
    if (byId.has(node.id)) {
      errors.push(`Duplicate module id: ${node.id}`);
    } else {
      byId.set(node.id, node);
    }
  }
  const inDegree = new Map();
  const dependents = new Map();
  for (const node of byId.values()) {
    inDegree.set(node.id, 0);
    dependents.set(node.id, []);
  }
  for (const node of byId.values()) {
    for (const dep of (node.deps || [])) {
      if (!byId.has(dep)) {
        errors.push(`${node.id} depends on missing module: ${dep}`);
        continue;
      }
      inDegree.set(node.id, inDegree.get(node.id) + 1);
      dependents.get(dep).push(node.id);
    }
  }
  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const order = [];
  while (queue.length > 0) {
    const id = queue.shift();
    order.push(id);
    for (const nxt of dependents.get(id)) {
      const nextDeg = inDegree.get(nxt) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }
  if (order.length !== byId.size) {
    errors.push(`Cycle detected: sorted ${order.length} of ${byId.size} modules`);
  }
  return { ok: errors.length === 0, order, errors, moduleCount: byId.size };
}

/**
 * Verify that an HTML document's <script> load sequence satisfies every dependency edge.
 */
export function verifyScriptOrder(scriptList, graph = LABSUS_MODULE_GRAPH) {
  const byId = new Map(graph.map((n) => [n.id, n]));
  const pos = new Map();
  scriptList.forEach((id, i) => pos.set(id, i));
  const violations = [];

  function resolveShellDeps(node, seen = new Set()) {
    const out = [];
    for (const dep of (node.deps || [])) {
      if (seen.has(dep)) continue;
      seen.add(dep);
      const depNode = byId.get(dep);
      // Native ESM modules resolve static `core/*` ES imports internally; check their transitive `js/*` / `vendor/*` deps in HTML
      if (node.staticEsm && depNode && depNode.staticEsm) {
        out.push(...resolveShellDeps(depNode, seen));
      } else {
        out.push(dep);
      }
    }
    return out;
  }

  for (const node of graph) {
    if (!pos.has(node.id)) continue;
    const nodeIdx = pos.get(node.id);
    for (const dep of resolveShellDeps(node)) {
      if (!pos.has(dep)) {
        violations.push(`${node.id} loaded at #${nodeIdx} but dependency ${dep} not present in shell`);
      } else if (pos.get(dep) >= nodeIdx) {
        violations.push(`${node.id} (#${nodeIdx}) loaded before/equal to dependency ${dep} (#${pos.get(dep)})`);
      }
    }
  }
  return { ok: violations.length === 0, violations, checkedCount: scriptList.length };
}

if (typeof globalThis !== "undefined") {
  globalThis.LABSUS_MODULE_GRAPH = LABSUS_MODULE_GRAPH;
  globalThis.validateModuleGraph = validateModuleGraph;
  globalThis.verifyScriptOrder = verifyScriptOrder;
}
