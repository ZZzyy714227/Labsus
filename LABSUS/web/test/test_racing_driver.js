"use strict";
/* ============================================================================
 * Real Racing-Driver Control & Path Envelope Verification Suite
 * Covers:
 *   1. Straight-line WOT commitment (no early partial-throttle cruise/coast)
 *   2. Late heavy threshold braking into T14 hairpin + smooth trail-braking
 *   3. Formula-E Turn 11 front-washout understeer recovery (zero off-track)
 *   4. CAR_CAPABILITY high-downforce load-sensitivity & FSAE TrailBrake wiring
 *   5. targetSpeed === 0 falsy-zero guard & StraightPath accel_brake drag_stop
 * ============================================================================ */
const path = require("path");
const vm = require("vm");
const { loadStage, MODULES_01_11 } = require(path.resolve(__dirname, "_stage_harness.js"));

const { ctx } = loadStage([
  ...MODULES_01_11,
  "02c-vehicle-classes.js",
  "16-powertrain.js",
  "16c-perf-tiers.js",
  "21-car-capability.js",
  "24-fsae-arena.js",
  "24b-fsae-stage.js",
  "29-chaos-arena.js",
]);
vm.runInContext(`
  this.UAP = UniversalAutoPilot;
  this.VD = VehicleDynamics15DOF;
  this.SP = StraightPath;
  this.FTB = FsaeTrailBrakePath;
`, ctx);
if (ctx.POWERTRAIN && typeof ctx.POWERTRAIN.refreshPresetSelect !== "function") {
  ctx.POWERTRAIN.refreshPresetSelect = () => {};
}

let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; console.log("[PASS] " + msg); }
  else { fail++; console.log("[FAIL] " + msg); }
}

function setupCar(presetKey, opts = {}) {
  ctx.loadVehiclePreset(presetKey);
  if (typeof ctx.rebuild === "function") ctx.rebuild();
  if (opts.perf !== false && ctx.PERF && typeof ctx.PERF.apply === "function") ctx.PERF.apply();
  ctx.S.carEnvelope = opts.carEnvelope !== undefined ? opts.carEnvelope : true;
}

console.log("=== 1. Shanghai Back-Straight WOT -> Late Threshold Brake -> Trail-Brake T14 (GT3) ===");
{
  setupCar("gt3");
  const track = ctx.buildShanghaiCircuit(1.25, 0.85);
  const sp = track.pts.find(pt => pt.s >= 3700) || track.pts[0];
  const eng = new ctx.VD(ctx.S, ctx.SIM, 62.0);
  eng.state.X = sp.refX; eng.state.Y = sp.refY; eng.state.psi = sp.refHeading;
  const pilot = new ctx.UAP(ctx.S);
  pilot.active = true;
  pilot.setPath(track);
  pilot.eng = eng;

  let wotSamples = 0, straightSamples = 0, coastSamples = 0;
  let peakBrk = 0, trailSamples = 0, brkFlutterOnStraight = 0;
  let minUAtT14 = 999, overEdge = 0, firstBrkS = null, uAtBrkKmh = 0, exitWotSamples = 0;

  const N = Math.round(24.0 * 60);
  for (let i = 0; i < N; i++) {
    const c = pilot.drive(eng.state, 1 / 60);
    eng.step(c, { path: track, mu: 1.25, grade: 0 }, 1 / 60);
    const s = c.target ? c.target.s : 0;
    const cte = Math.abs(c.target ? (c.target.lineError ?? c.target.crossTrackError ?? 0) : 0);
    if (cte > 7.2) overEdge++;

    // Mid-back-straight attack zone (s = 3750 .. 4300, well before T14 braking zone)
    if (s >= 3750 && s <= 4300) {
      straightSamples++;
      if (c.throttle >= 0.96) wotSamples++;
      if (c.brake > 0.05) brkFlutterOnStraight++;
    }
    if (s >= 3800 && s <= 5150 && c.throttle <= 0.05 && c.brake <= 0.05) coastSamples++;
    if (s >= 4450 && s <= 4960 && c.brake > 0.08 && firstBrkS === null) {
      firstBrkS = s;
      uAtBrkKmh = eng.state.u * 3.6;
    }
    if (s >= 4550 && s <= 5020) {
      if (c.brake > peakBrk) peakBrk = c.brake;
      if (c.brake > 0.12 && Math.abs(eng.telemetry.ay || 0) > 0.45) trailSamples++;
      if (eng.state.u < minUAtT14) minUAtT14 = eng.state.u;
    }
    if (s >= 5000 && s <= 5250 && Math.abs(eng.telemetry.ay || 0) < 0.7 && c.throttle >= 0.92) {
      exitWotSamples++;
    }
  }

  const wotPct = 100 * wotSamples / Math.max(1, straightSamples);
  assert(straightSamples > 100 && wotPct >= 95.0,
    `GT3 holds WOT down Shanghai back straight (${wotPct.toFixed(1)}% >= 95%, flutter=${brkFlutterOnStraight})`);
  assert(brkFlutterOnStraight === 0,
    `Zero phantom straight-line brake flutter (count=${brkFlutterOnStraight})`);
  assert(firstBrkS !== null && firstBrkS >= 4500 && uAtBrkKmh >= 340.0,
    `True late braking point into T14 from ${uAtBrkKmh.toFixed(1)} km/h (first brake s=${firstBrkS ? firstBrkS.toFixed(1) : 'none'}m >= 4500m, vs baseline 265 km/h @ 4397m)`);
  assert(peakBrk >= 0.88,
    `Threshold heavy braking reaches >= 0.88 pedal (actual ${peakBrk.toFixed(2)})`);
  assert(trailSamples >= 12,
    `Trail-braking friction-circle overlap into T14 (samples=${trailSamples} >= 12)`);
  assert(coastSamples <= 6,
    `Minimal artificial coasting through T14 complex (coast samples=${coastSamples} <= 6)`);
  assert(overEdge === 0 && minUAtT14 < 34.0 && exitWotSamples >= 10,
    `Clean T14 apex (${(minUAtT14 * 3.6).toFixed(1)} km/h), zero overEdge (${overEdge}), WOT exit (${exitWotSamples})`);
}

console.log("\n=== 2. High-Downforce Formula-E Turn 11 Front-Grip & Understeer Recovery ===");
{
  setupCar("formula_ev");
  const capEv = ctx.CAR_CAPABILITY.forPath();
  assert(capEv && capEv.lateral(60) < 38.0 && capEv.lateral(60) > capEv.lateral(15),
    `Formula-E lateral(60)=${capEv ? capEv.lateral(60).toFixed(2) : 0} m/s^2 load-sensitivity bounded`);

  const track = ctx.buildShanghaiCircuit(1.25, 0.85);
  const sp = track.pts.find(pt => pt.s >= 2420) || track.pts[0];
  const eng = new ctx.VD(ctx.S, ctx.SIM, Math.min(55.0, sp.v_max || 48.0));
  eng.state.X = sp.refX; eng.state.Y = sp.refY; eng.state.psi = sp.refHeading;
  const pilot = new ctx.UAP(ctx.S);
  pilot.active = true;
  pilot.setPath(track);
  pilot.eng = eng;

  let maxErr = 0, overEdge = 0, maxAlphaFDeg = 0;
  for (let i = 0; i < Math.round(14.0 * 60); i++) {
    const c = pilot.drive(eng.state, 1 / 60);
    eng.step(c, { path: track, mu: 1.25, grade: 0 }, 1 / 60);
    const err = Math.abs(c.target ? (c.target.lineError ?? c.target.crossTrackError ?? 0) : 0);
    if (err > maxErr) maxErr = err;
    if (err > 7.2) overEdge++;
    const aF = 0.5 * (Math.abs(eng.telemetry.alpha.FL) + Math.abs(eng.telemetry.alpha.FR)) * 180 / Math.PI;
    if (aF > maxAlphaFDeg) maxAlphaFDeg = aF;
  }
  assert(overEdge === 0 && maxErr < 5.0,
    `Formula-E tracks T11-T13 without front washout (maxErr=${maxErr.toFixed(2)}m, overEdge=${overEdge})`);
  assert(maxAlphaFDeg < 11.2,
    `Formula-E front slip guard avoids post-peak 12° plow (maxAlphaF=${maxAlphaFDeg.toFixed(1)}°)`);
}

console.log("\n=== 3. FSAE TrailBrake Wiring & Curved Preview Contract ===");
{
  setupCar("formula");
  const capFn = ctx._fsaeGetCapFn();
  assert(capFn && typeof capFn.lateral === "function" && typeof capFn.brake === "function",
    "_fsaeGetCapFn() resolves real CAR_CAPABILITY.forPath() instead of nonexistent compute()");
  const tb = new ctx.FTB(1.25, capFn);
  assert(tb.capabilityMode === "car" && tb.driverMode === "race" && tb.closed === false,
    `FsaeTrailBrakePath exposes capabilityMode=${tb.capabilityMode}, driverMode=${tb.driverMode}, closed=${tb.closed}`);
  const entryPt = tb.pts.find(pt => pt.s >= 56.0) || tb.pts[10];
  const p0 = tb.getLookahead(entryPt.x, entryPt.y, 20.0);
  const pLead = tb.getLookahead(entryPt.x, entryPt.y, 20.0, 22.0);
  assert(pLead && Math.abs(pLead.targetCurvature) > Math.abs(p0.targetCurvature),
    `FsaeTrailBrakePath.getLookahead honors distOverride (${Math.abs(p0.targetCurvature).toFixed(4)} -> ${Math.abs(pLead.targetCurvature).toFixed(4)})`);
}

console.log("\n=== 4. targetSpeed === 0 Falsy-Zero Stop & StraightPath accel_brake drag_stop ===");
{
  setupCar("gt3");
  const stopPath = {
    driverMode: "target_speed",
    mu: 1.25,
    getLookahead() {
      return { targetHeading: 0, targetCurvature: 0, targetSpeed: 0.0, crossTrackError: 0, lineError: 0 };
    }
  };
  const pilot = new ctx.UAP(ctx.S);
  pilot.active = true;
  pilot.setPath(stopPath);
  let lastC = null;
  for (let i = 0; i < 6; i++) {
    lastC = pilot.drive({ X: 0, Y: 10, Z: 0, psi: 0, u: 12.0, v: 0, r: 0 }, 1 / 60);
  }
  assert(lastC.throttle === 0 && lastC.brake > 0.70,
    `targetSpeed === 0 triggers firm stop instead of 20m/s falsy fallback (thr=${lastC.throttle}, brk=${lastC.brake.toFixed(2)})`);

  const sp = new ctx.SP(0, "accel_brake", { accelBrakeTriggerY: 80.0 });
  assert(sp.driverMode === "drag_stop", `StraightPath accel_brake uses drag_stop mode (got ${sp.driverMode})`);
  const eng = new ctx.VD(ctx.S, ctx.SIM, 0.0);
  const pDrag = new ctx.UAP(ctx.S);
  pDrag.active = true;
  pDrag.setPath(sp);
  pDrag.eng = eng;
  let wotBeforeTrig = 0, preTrigBrk = 0, brkAfterTrig = 0;
  for (let i = 0; i < 12 * 60; i++) {
    const c = pDrag.drive(eng.state, 1 / 60);
    eng.step(c, { path: sp, mu: 1.25, grade: 0 }, 1 / 60);
    if (eng.state.Y > 6.0 && eng.state.Y < 76.0) {
      if (c.throttle >= 0.90) wotBeforeTrig++;
      if (c.brake > 0.05) preTrigBrk++;
    }
    if (eng.state.Y >= 81.0 && eng.state.u > 2.0 && c.brake >= 0.80) brkAfterTrig++;
    if (eng.state.Y > 82.0 && eng.state.u < 0.3) break;
  }
  assert(wotBeforeTrig > 60 && preTrigBrk === 0 && brkAfterTrig >= 20,
    `accel_brake sprints WOT (${wotBeforeTrig}) with zero pre-brake (${preTrigBrk}) and heavy post-trigger brake (${brkAfterTrig})`);
}

console.log(`\n========================================`);
console.log(`Racing Driver Suite: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
process.exit(0);
