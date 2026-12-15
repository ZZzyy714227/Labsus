"use strict";
/* ============================================================================
 * LABSUS · web/test/test_vehicle_classes.js
 * 8 大差异化车型平台（架构/动力/起步弹射/混战阵列/3D几何映射/声浪区分）回归验证
 * Run: node web/test/test_vehicle_classes.js
 * ============================================================================ */

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { loadStage, MODULES_01_11 } = require("./_stage_harness.js");

let pass = 0;
let fail = 0;
function assert(cond, msg) {
  if (cond) {
    pass++;
    console.log("  [PASS] " + msg);
  } else {
    fail++;
    console.error("  [FAIL] " + msg);
  }
}

const { ctx } = loadStage([
  ...MODULES_01_11,
  "02b-livery-modes.js",
  "02c-vehicle-classes.js",
  "14-tire-lab.js",
  "16-powertrain.js",
  "16b-powertrain-ui.js",
  "16c-perf-tiers.js",
  "29-chaos-arena.js",
  "29b-chaos-stage.js"
]);
const simObj = vm.runInContext("SIM", ctx);

const soundMod = require(path.join(__dirname, "..", "js", "30-sound-engine.js"));
const htmlSrc = fs.readFileSync(path.join(__dirname, "..", "dwb-pro-v4.html"), "utf8");
const glVehiclesSrc = fs.readFileSync(path.join(__dirname, "..", "js", "05d-car3d-vehicles.js"), "utf8");

console.log("=== 1. Eight Vehicle Class Presets & M8 Mass Invariants ===");
const all8 = ["formula", "formula_ev", "lmp_hybrid", "gt3", "gt3_sport", "drift_v8", "baja", "trophy_truck"];
for (const vt of all8) {
  const p = ctx.VEHICLE_PRESETS[vt];
  assert(!!p, `Preset [${vt}] exists in VEHICLE_PRESETS`);
  if (!p) continue;
  const expectTotal = p.mSprung + (p.front.mU + p.rear.mU) * 2;
  const expectSprung = p.front.mS + p.rear.mS;
  assert(Math.abs(p.mTotal - expectTotal) < 1e-6 && Math.abs(p.mSprung - expectSprung) < 1e-6,
    `Preset [${vt}] satisfies M8 mass invariants (mTotal=${p.mTotal}kg, mSprung=${p.mSprung}kg)`);
}

assert(ctx.VEHICLE_PRESETS.formula_ev.front.arch === "pullrod" && !!ctx.VEHICLE_PRESETS.formula_ev.front.heave3rd.enabled,
  "Formula-E EV uses Pullrod front suspension + enabled front Heave 3rd element");
assert(ctx.VEHICLE_PRESETS.lmp_hybrid.front.arch === "pushrod" && ctx.VEHICLE_PRESETS.lmp_hybrid.rear.arch === "pullrod"
  && !!ctx.VEHICLE_PRESETS.lmp_hybrid.front.heave3rd.enabled && !!ctx.VEHICLE_PRESETS.lmp_hybrid.rear.heave3rd.enabled
  && ctx.VEHICLE_PRESETS.lmp_hybrid.qs.aeroF >= 6500 && ctx.VEHICLE_PRESETS.lmp_hybrid.qs.geStallMm > 0,
  "LMP1-H uses Pushrod front + Pullrod rear + dual 3rd heave elements + 6800N ground-effect Aero Map");
assert(ctx.VEHICLE_PRESETS.drift_v8.front.cam0 <= -4.5 && ctx.VEHICLE_PRESETS.drift_v8.rear.arb.d === 0 && ctx.VEHICLE_PRESETS.drift_v8.front.arb.d >= 26,
  "Drift V8 configures extreme -4.8deg front camber, stiff front ARB & zero rear ARB for angle hold");
assert(ctx.VEHICLE_PRESETS.trophy_truck.front.arch === "direct" && ctx.VEHICLE_PRESETS.trophy_truck.limF[1] >= 170
  && ctx.VEHICLE_PRESETS.trophy_truck.limR[1] >= 175 && ctx.VEHICLE_PRESETS.trophy_truck.front.tire.R >= 430,
  "Trophy Truck configures direct long-travel bypass (±175/185mm) & giant R435mm all-terrain tires");

console.log("\n=== 2. Closed-Form K&C Sweep Convergence Across All 8 Platforms ===");
for (const vt of all8) {
  ctx.loadVehiclePreset(vt);
  ctx.rebuild();
  const vp = ctx.VEHICLE_PRESETS[vt];
  const resF = ctx.runSweep(simObj.FR, 0, vp.limF, 9, "front").rows;
  const resR = ctx.runSweep(simObj.RR, 0, vp.limR, 9, "rear").rows;
  const finiteF = resF.every(pt => Number.isFinite(pt.cam) && Number.isFinite(pt.mr) && pt.mr > 0.2);
  const finiteR = resR.every(pt => Number.isFinite(pt.cam) && Number.isFinite(pt.mr) && pt.mr > 0.2);
  assert(finiteF && finiteR, `Kinematics sweep converges cleanly across full bump/droop stroke for [${vt}]`);
}

console.log("\n=== 3. Powertrain Registry & Legacy Equivalence Anchor ===");
assert(Object.keys(ctx.POWERTRAIN_PRESETS).length === 10,
  `POWERTRAIN_PRESETS exposes all 10 architectures (actual=${Object.keys(ctx.POWERTRAIN_PRESETS).length})`);
for (const [k, sp] of Object.entries(ctx.POWERTRAIN_PRESETS)) {
  const v = ctx.POWERTRAIN.validate(sp);
  assert(v && v.ok === true, `POWERTRAIN_PRESETS["${k}"] validates cleanly`);
}

ctx.loadVehiclePreset("formula");
assert(ctx.POWERTRAIN.isLegacyEquivalent() === true,
  "Non-interactive loadVehiclePreset('formula') preserves legacy-equivalent powertrain anchor");
ctx.loadVehiclePreset("gt3");
assert(ctx.POWERTRAIN.isLegacyEquivalent() === true,
  "Non-interactive loadVehiclePreset('gt3') preserves legacy-equivalent powertrain anchor");

const archChecks = [
  ["formula_ev",   "ev",  "tv",        "ev_instant_tv"],
  ["lmp_hybrid",   "p4",  "tv",        "awd_boost_hole"],
  ["drift_v8",     "ice", "rwd",       "drift_burnout"],
  ["trophy_truck", "ice", "awd_fixed", "offroad_4l_crawl"]
];
for (const [vt, expArch, expDrive, expLaunch] of archChecks) {
  ctx.loadVehiclePreset(vt, { interactive: true, applyPowertrain: true });
  assert(ctx.POWERTRAIN.spec.architecture === expArch && ctx.POWERTRAIN.spec.drive === expDrive && ctx.S.launchMode === expLaunch,
    `Class [${vt}] wires real powertrain (${expArch}/${expDrive}) & launch profile (${expLaunch})`);
}

console.log("\n=== 4. 5 Launch Modes Real 15-DOF Physics Differentiation ===");
function simLaunch(vt, gradeVal, durS, opts = {}) {
  const base = JSON.parse(JSON.stringify(ctx.VEHICLE_PRESETS[vt]));
  const sp = ctx.VEHICLE_CLASSES.buildIsolatedPowertrainFor(vt);
  base._ptSpec = sp;
  base._ptState = {
    iceOmega: (sp.architecture !== "ev" && sp.ice) ? sp.ice.idleRpm * Math.PI / 30 : 0,
    gearIdx: 0, shiftT: 0, shiftDir: 0, shiftLockT: 0, shiftLockDir: 0,
    soc: sp.battery ? (sp.battery.soc0 !== undefined ? sp.battery.soc0 : 0.8) : 1,
    thrSm: 0
  };
  base.launchMode = opts.launchMode || ctx.VEHICLE_CLASSES.getMeta(vt).launchMode;
  base.launchActive = opts.launchActive !== undefined ? opts.launchActive : true;
  const eng = new ctx.VehicleDynamics15DOF(base, simObj, 0.0);
  eng.state.u = 0.2;
  let peakRearSlip = 0;
  let maxX = 0;
  const steps = Math.round(durS * 60);
  for (let i = 0; i < steps; i++) {
    eng.step({ steer: 0, throttle: 1.0, brake: 0.0 }, { grade: gradeVal, mu: 1.25, bumpNoise: 0 }, 1 / 60);
    const reR = eng.ReR || 0.25;
    const wVelR = Math.max(eng.state.omega.RL, eng.state.omega.RR) * reR;
    const slipR = (wVelR - Math.max(0.5, eng.state.u)) / Math.max(2.0, eng.state.u);
    if (slipR > peakRearSlip) peakRearSlip = slipR;
    if (eng.state.X > maxX) maxX = eng.state.X;
  }
  return { uEnd: eng.state.u, X: maxX, peakRearSlip };
}

const rEvLaunch = simLaunch("formula_ev", 0.0, 2.0, { launchActive: true });
const rEvNoLaunch = simLaunch("formula_ev", 0.0, 2.0, { launchActive: false });
const rDriftBurnout = simLaunch("drift_v8", 0.0, 2.0, { launchActive: true });
const rTrophy4L = simLaunch("trophy_truck", 0.28, 2.5, { launchMode: "offroad_4l_crawl", launchActive: true });
const rTrophyNo4L = simLaunch("trophy_truck", 0.28, 2.5, { launchActive: false });

assert(Number.isFinite(rEvLaunch.uEnd) && rEvLaunch.uEnd >= rEvNoLaunch.uEnd && rEvLaunch.uEnd > 22.0,
  `EV Instant TV launch surges strongly from standstill (launch u=${(rEvLaunch.uEnd * 3.6).toFixed(1)}km/h >= base ${(rEvNoLaunch.uEnd * 3.6).toFixed(1)}km/h)`);
assert(rDriftBurnout.peakRearSlip > 0.20,
  `Drift No-TCS burnout clutch kick induces real rear wheelspin (peakRearSlip=${(rDriftBurnout.peakRearSlip * 100).toFixed(1)}%)`);
assert(rTrophy4L.uEnd > rTrophyNo4L.uEnd && rTrophy4L.uEnd > 14.0,
  `Trophy Truck 4L crawl torque multiplier climbs 28% incline faster (${(rTrophy4L.uEnd * 3.6).toFixed(1)} vs ${(rTrophyNo4L.uEnd * 3.6).toFixed(1)}km/h)`);

console.log("\n=== 5. Chaos Arena 6-Car Mixed-Class Race (6 Distinct Platforms Simultaneously) ===");
ctx.CHAOS_STAGE.active = true;
ctx.CHAOS_STAGE.headless = true;
ctx.CHAOS_STAGE.playing = true;
ctx.CHAOS_STAGE.autoPilot = true;
ctx.CHAOS_STAGE.trackId = "devils_gauntlet";
ctx.CHAOS_STAGE.vehType = "mixed";
ctx.CHAOS_STAGE.lapsTotal = 1;
ctx.chaosStartGridLaunch({ fixedHold: 0.6 });

const distinctVehs = new Set(ctx.CHAOS_STAGE.cars.map(c => c.actualVehType));
const distinctArchs = new Set(ctx.CHAOS_STAGE.cars.map(c => c.S_cfg._ptSpec && c.S_cfg._ptSpec.architecture));
const distinctLaunch = new Set(ctx.CHAOS_STAGE.cars.map(c => c.S_cfg.launchMode));
assert(distinctVehs.size === 6, `Mixed-class grid spawns 6 unique vehicle platforms (${Array.from(distinctVehs).join(", ")})`);
assert(distinctArchs.size >= 3 && distinctLaunch.size >= 4,
  `Mixed-class grid spans distinct powertrain archs (${Array.from(distinctArchs).join("/")}) & ${distinctLaunch.size} launch modes`);

let mixedLightsZeroHoldOk = true;
let mixedDriftPreRevSeen = false;
let mixedEvQuietWaitSeen = false;
let mixedNaN = false;
for (let i = 0; i < 140 * 60; i++) {
  const res = ctx.chaosStepSimulation(1 / 60);
  if (ctx.CHAOS_STAGE.phase === "lights") {
    for (const c of res.cars) {
      if (Math.abs(c.eng.state.u) > 0.25) mixedLightsZeroHoldOk = false;
      if (c.actualVehType === "drift_v8" && c.lastCtrl && c.lastCtrl.throttle >= 0.75) mixedDriftPreRevSeen = true;
      if (c.actualVehType === "formula_ev" && c.lastCtrl && c.lastCtrl.throttle === 0) mixedEvQuietWaitSeen = true;
    }
  }
  for (const c of res.cars) {
    const st = c.eng.state;
    if (!isFinite(st.X) || !isFinite(st.Y) || !isFinite(st.Z) || !isFinite(st.u)) mixedNaN = true;
  }
  if (mixedNaN || ctx.CHAOS_STAGE.phase === "finished") break;
}
assert(mixedLightsZeroHoldOk && mixedDriftPreRevSeen && mixedEvQuietWaitSeen,
  "Grid hold keeps all 6 cars stationary while Drift V8 pre-revs (>=75%) and Formula-E awaits instant TV launch");
assert(!mixedNaN && ctx.CHAOS_STAGE.phase === "finished" && new Set(ctx.CHAOS_STAGE.cars.map(c => c.rank)).size === 6,
  `6-car Mixed-Class race completed full 360° loop track cleanly to P1..P6 without NaN`);

console.log("\n=== 6. Acoustics, 3D WebGL Builders & HTML Selector Wiring ===");
const afEv = soundMod.computeFrameParams({
  vehType: "formula_ev",
  ptSpec: ctx.POWERTRAIN_PRESETS["Formula-E 双电机 AWD-TV"],
  ptOut: { iceRpm: 0, shiftRpm: 11500, gearIdx: 0 },
  u: 38, throttle: 0.95, brake: 0
});
const afDrift = soundMod.computeFrameParams({
  vehType: "drift_v8",
  ptSpec: ctx.POWERTRAIN_PRESETS["Drift 6.2L V8 后驱锁差"],
  ptOut: { iceRpm: 5800, gearIdx: 2 },
  u: 28, throttle: 0.95, brake: 0
});
const afLmp = soundMod.computeFrameParams({
  vehType: "lmp_hybrid",
  ptSpec: ctx.POWERTRAIN_PRESETS["LMP1-H 前电后油 P4"],
  ptOut: { iceRpm: 9200, shiftRpm: 12000, gearIdx: 4 },
  u: 65, throttle: 1.0, brake: 0
});
const afTrophy = soundMod.computeFrameParams({
  vehType: "trophy_truck",
  ptSpec: ctx.POWERTRAIN_PRESETS["Trophy Truck 7.0L V8 4L"],
  ptOut: { iceRpm: 3600, gearIdx: 1 },
  u: 25, throttle: 0.9, brake: 0
});

assert(afEv.isEVOnly === true && afEv.evWhineGain > 0.2 && afEv.iceGain === 0,
  `Formula-E audio produces pure EV motor whine (evWhineGain=${afEv.evWhineGain.toFixed(2)}, ice=0)`);
assert(afLmp.iceGain > 0.15 && afLmp.evWhineGain > 0.08,
  `LMP1-H audio layers V6 ICE roar (${afLmp.iceGain.toFixed(2)}) + P4 KERS whine (${afLmp.evWhineGain.toFixed(2)})`);
assert(afDrift.iceGain > 0.2 && afTrophy.iceGain > 0.2 && afDrift.firingFreqHz > afTrophy.firingFreqHz,
  `V8 platforms emit differentiated firing tone (Drift@5.8k=${afDrift.firingFreqHz.toFixed(0)}Hz vs Trophy@3.6k=${afTrophy.firingFreqHz.toFixed(0)}Hz)`);

assert(htmlSrc.includes('js/02c-vehicle-classes.js') && htmlSrc.includes('value="mixed"') && htmlSrc.includes('value="custom"')
  && htmlSrc.includes('id="chaosCustomOverlay"') && htmlSrc.includes('id="chaosCustomBtn"')
  && all8.every(vt => htmlSrc.includes(`value="${vt}"`)),
  "dwb-pro-v4.html loads 02c-vehicle-classes.js & wires Mixed/Custom Class + all 8 classes in selectors");
assert(glVehiclesSrc.includes("formula_ev") && glVehiclesSrc.includes("trophy_truck")
  && glVehiclesSrc.includes("lmp_hybrid") && glVehiclesSrc.includes("drift_v8"),
  "05d-car3d-vehicles.js renders distinct 3D bodies for EV Halo / Trophy Truck / LMP Sharkfin / Drift Wing");

console.log("\n=== 7. Custom Participant Roster (2-6 Cars) & Complete Visibility Flags ===");
for (const vt of all8) {
  const pack = ctx.LIVERY_MODES.buildVehicleConfig(vt, "red");
  const sh = pack && pack.S && pack.S.show;
  assert(!!(sh && sh.frame_main && sh.wheel && sh.mirror && sh.caliper),
    `LIVERY_MODES.buildVehicleConfig('${vt}') populates complete .show visibility flags (prevents vanished bodies/wheels)`);
}

ctx.CHAOS_STAGE.customRoster = {
  green:  { enabled: false, vehType: "formula",      launchMode: "" },
  red:    { enabled: true,  vehType: "drift_v8",     launchMode: "drift_burnout" },
  blue:   { enabled: true,  vehType: "gt3",          launchMode: "f1_clutch_launch" },
  cyan:   { enabled: false, vehType: "lmp_hybrid",   launchMode: "" },
  pearl:  { enabled: true,  vehType: "trophy_truck", launchMode: "offroad_4l_crawl" },
  carbon: { enabled: false, vehType: "formula_ev",   launchMode: "" }
};
ctx.CHAOS_STAGE.playerLivery = "green"; // Disabled slot should auto-fallback cleanly
ctx.CHAOS_STAGE.vehType = "custom";
ctx.CHAOS_STAGE.lapsTotal = 1;
ctx.chaosStartGridLaunch({ fixedHold: 0.4 });

assert(ctx.CHAOS_STAGE.cars.length === 3, `Custom lineup spawns exact 3 selected cars (actual=${ctx.CHAOS_STAGE.cars.length})`);
assert(ctx.CHAOS_STAGE.cars.map(c => c.actualVehType).slice().sort().join(",") === "drift_v8,gt3,trophy_truck",
  `Custom lineup preserves exact per-slot chassis selection (drift_v8, gt3, trophy_truck)`);
assert(ctx.CHAOS_STAGE.cars.some(c => c.id === ctx.CHAOS_STAGE.playerLivery),
  `Player livery auto-reassigns cleanly when original color is unchecked (${ctx.CHAOS_STAGE.playerLivery})`);

let customNaN = false;
for (let i = 0; i < 120 * 60; i++) {
  const r = ctx.chaosStepSimulation(1 / 60);
  if (r.cars.some(c => !isFinite(c.eng.state.X) || !isFinite(c.eng.state.u))) { customNaN = true; break; }
  if (ctx.CHAOS_STAGE.phase === "finished") break;
}
assert(!customNaN && ctx.CHAOS_STAGE.phase === "finished" && ctx.CHAOS_STAGE.cars.every(c => c.rank >= 1 && c.rank <= 3),
  "Custom 3-car cross-class race completed cleanly P1..P3 without NaN");

console.log("\n=== 8. 6 Color Profiles Bound to 6 Real Powertrain Lab Architectures + Fuel/EV Weight Physics ===");
const ptBuilds = {};
for (const lid of ["green", "red", "blue", "cyan", "pearl", "carbon"]) {
  ptBuilds[lid] = ctx.LIVERY_MODES.buildVehicleConfig("gt3", lid);
}
assert(
  ptBuilds.green.ptSpec.architecture === "powersplit"
  && ptBuilds.red.ptSpec.architecture === "ice" && ptBuilds.red.ptSpec.drive === "rwd"
  && ptBuilds.blue.ptSpec.architecture === "p3" && ptBuilds.blue.ptSpec.drive === "fwd"
  && ptBuilds.cyan.ptSpec.architecture === "ev" && ptBuilds.cyan.ptSpec.drive === "tv"
  && ptBuilds.pearl.ptSpec.architecture === "series" && ptBuilds.pearl.ptSpec.drive === "rwd"
  && ptBuilds.carbon.ptSpec.architecture === "ice" && ptBuilds.carbon.ptSpec.drive === "rwd",
  "6 livery colors map to 6 distinct Powertrain Lab architectures (THS, GT3 V8, P3 FWD, EV AWD-TV, Series REX, FSAE I4)"
);
assert(
  ptBuilds.carbon.S.mTotal < ptBuilds.red.S.mTotal
  && ptBuilds.red.S.mTotal < ptBuilds.green.S.mTotal
  && ptBuilds.green.S.mTotal < ptBuilds.blue.S.mTotal
  && ptBuilds.blue.S.mTotal < ptBuilds.pearl.S.mTotal
  && ptBuilds.pearl.S.mTotal < ptBuilds.cyan.S.mTotal,
  `Fuel-light / Hybrid-mid / EV-heavy weight hierarchy enforced (${ptBuilds.carbon.S.mTotal.toFixed(0)} < ${ptBuilds.red.S.mTotal.toFixed(0)} < ${ptBuilds.green.S.mTotal.toFixed(0)} < ${ptBuilds.blue.S.mTotal.toFixed(0)} < ${ptBuilds.pearl.S.mTotal.toFixed(0)} < ${ptBuilds.cyan.S.mTotal.toFixed(0)} kg)`
);

ctx.chaosApplyCustomPreset("pt_6styles");
ctx.CHAOS_STAGE.lapsTotal = 1;
ctx.chaosStartGridLaunch({ fixedHold: 0.4 });
const pt6Archs = ctx.CHAOS_STAGE.cars.map(c => c.eng.S._ptSpec && c.eng.S._ptSpec.architecture).slice().sort().join(",");
assert(ctx.CHAOS_STAGE.cars.length === 6 && pt6Archs === "ev,ice,ice,p3,powersplit,series",
  `pt_6styles custom preset spawns 6 GT3 chassis with all 6 Powertrain Lab designs (${pt6Archs})`);

let pt6Err = false;
for (let i = 0; i < 60; i++) {
  const r = ctx.chaosStepSimulation(1 / 60);
  if (r.cars.some(c => !isFinite(c.eng.state.X) || !isFinite(c.eng.state.u))) { pt6Err = true; break; }
}
assert(!pt6Err, "pt_6styles 6-architecture GT3 chaos battle simulates smoothly without NaN");

assert(typeof ctx.STAGE_SHARED === "object" && typeof ctx.STAGE_SHARED.bindOrbitCamera === "function",
  "STAGE_SHARED.bindOrbitCamera helper exported for Chaos chase-camera rotation & zoom");

// Restore clean default Formula preset before exiting
ctx.loadVehiclePreset("formula");
ctx.rebuild();

console.log(`\n========================================`);
console.log(`8 Vehicle Classes & Launch Modes Tests: ${pass} passed, ${fail} failed`);
console.log(`========================================`);
process.exit(fail > 0 ? 1 : 0);
