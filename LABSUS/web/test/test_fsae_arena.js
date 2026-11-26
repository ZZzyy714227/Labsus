'use strict';
/* ============================================================================
 * LABSUS · web/test/test_fsae_arena.js
 * 大学生方程式动态赛场 (FSAE / FSC Dynamic Arena) 规则几何、计分与 15-DOF 闭环验证
 * usage: node web/test/test_fsae_arena.js
 * ============================================================================ */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadStage, MODULES_01_11 } = require('./_stage_harness.js');

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { console.log('[PASS] ' + msg); passed++; }
  else { console.error('[FAIL] ' + msg); failed++; }
}

const { ctx } = loadStage([
  ...MODULES_01_11,
  '14-tire-lab.js',
  '16-powertrain.js',
  '16b-powertrain-ui.js',
  '16c-perf-tiers.js',
  '20-lat-bench.js',
  '21-car-capability.js',
  '24-fsae-arena.js',
  '24b-fsae-stage.js'
]);

console.log('=== 1. HTML / Modal / Launcher Contract ===');
const html = fs.readFileSync(path.join(__dirname, '..', 'dwb-pro-v4.html'), 'utf8');
assert(html.includes('id="fsaeStageModal"'), 'HTML contains fsaeStageModal');
assert(html.includes('id="fsaeCanvas"'), 'HTML contains fsaeCanvas');
assert(html.includes('js/24-fsae-arena.js'), 'HTML loads js/24-fsae-arena.js');
assert(html.includes('data-ev="slalom"'), 'v4 HTML contains data-ev="slalom"');
assert(html.includes('data-ev="dlc"') && html.includes('data-ev="trail_brake"'), 'v4 HTML contains DLC & Trail-Brake handling test buttons');
assert(html.includes('data-trk="tech_esses"') && html.includes('data-trk="fsc_endurance"'), 'v4 HTML contains TECH_ESSES & FSC_ENDURANCE track buttons');
assert(html.includes('id="fsaeSurfaceSelect"') && html.includes('id="fsaeHudSectors"'), 'v4 HTML contains surface mode selector & sector split telemetry');
assert(typeof ctx.openFsaeStage === 'function' && typeof ctx.closeFsaeStage === 'function', 'openFsaeStage / closeFsaeStage exported');

console.log('\n=== 2. FSAE / FSC Official Rulebook Track Geometry ===');
const pAcc = new ctx.FsaeAccelPath(1.35);
assert(pAcc.timedLength === 75.0, 'Accel timed length is exactly 75.0 m');
assert(pAcc.runoffLength >= 75.0, `Accel runoff length >= 75 m (actual ${pAcc.runoffLength}m)`);
assert(pAcc.halfWidth * 2 >= 3.0, `Accel lane width >= 3.0 m (actual ${(pAcc.halfWidth * 2).toFixed(1)}m)`);
assert(pAcc.cones.length >= 60, `Accel generates cone corridor (count=${pAcc.cones.length})`);

const pSkid = new ctx.FsaeSkidpadPath(1.35);
assert(Math.abs(pSkid.Rc * 2 - 18.25) < 1e-6, 'Skidpad center-to-center distance = 18.25 m');
assert(Math.abs(pSkid.Rin * 2 - 15.25) < 1e-6, 'Skidpad inner diameter = 15.25 m');
assert(Math.abs(pSkid.Rout * 2 - 21.25) < 1e-6, 'Skidpad outer diameter = 21.25 m');
assert(Math.abs((pSkid.Rout - pSkid.Rin) - 3.00) < 1e-6, 'Skidpad lane width = 3.00 m');

const pFsg = new ctx.FsaeAutocrossPath('fsg', 1.35);
const pFsi = new ctx.FsaeAutocrossPath('fsi', 1.35);
const pFsc = new ctx.FsaeAutocrossPath('fsc_std', 1.35);
const pEsses = new ctx.FsaeAutocrossPath('tech_esses', 1.35);
const pEndur = new ctx.FsaeAutocrossPath('fsc_endurance', 1.35);
const fscSlalomCones = pFsc.cones.filter(c => c.color === 'slalom');
const essesSlalomCones = pEsses.cones.filter(c => c.color === 'slalom');
const endurSlalomCones = pEndur.cones.filter(c => c.color === 'slalom');
assert(pFsg.totalLength > 280 && pFsg.cones.length >= 150, `FSG official dataset loaded (${pFsg.totalLength.toFixed(1)}m, ${pFsg.cones.length} cones)`);
assert(pFsi.totalLength > 190 && pFsi.cones.length >= 130, `FSI official dataset loaded (${pFsi.totalLength.toFixed(1)}m, ${pFsi.cones.length} cones)`);
assert(pFsc.totalLength > 900 && pFsc.cones.length >= 400, `FSC redesigned 28-turn circuit built (${pFsc.totalLength.toFixed(1)}m, ${pFsc.cones.length} cones)`);
assert(fscSlalomCones.length === 5 && fscSlalomCones.every(c => Math.abs(c.x - 66.0) < 1e-6), `FSC standard circuit places 5 centerline slalom cones at x=66 (actual ${fscSlalomCones.length})`);
assert(pEsses.totalLength > 780 && pEsses.cones.length >= 320 && essesSlalomCones.length === 9, `TECH_ESSES dual-slalom technical loop built (${pEsses.totalLength.toFixed(1)}m, ${pEsses.cones.length} cones, ${essesSlalomCones.length} slalom cones)`);
assert(pEndur.totalLength > 1150 && pEndur.cones.length >= 480 && endurSlalomCones.length === 6, `FSC_ENDURANCE compound circuit built (${pEndur.totalLength.toFixed(1)}m, ${pEndur.cones.length} cones, ${endurSlalomCones.length} slalom cones)`);

// Verify non-self-intersection clearance (> 10m across > 26m arc distance) on new tracks
for (const [label, pathObj] of [['fsc_std', pFsc], ['tech_esses', pEsses], ['fsc_endurance', pEndur]]) {
  const pts = pathObj.pts;
  let minClear = Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    for (let j = i + 2; j < pts.length; j += 2) {
      const da = Math.min(Math.abs(pts[j].s - pts[i].s), pathObj.totalLength - Math.abs(pts[j].s - pts[i].s));
      if (da < 26.0) continue;
      const d = Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
      if (d < minClear) minClear = d;
    }
  }
  assert(minClear >= 10.0, `Track [${label}] free of self-intersections (minClearance=${minClear.toFixed(2)}m >= 10.0m)`);
}

const pDlc = new ctx.FsaeDlcPath(1.35);
assert(pDlc.timedLength === 64.0 && pDlc.entryGateY === 35.0 && pDlc.exitGateY === 99.0 && pDlc.cones.length >= 50,
  `ISO 3888-2 Double Lane Change built (len=${pDlc.totalLength.toFixed(1)}m, cones=${pDlc.cones.length})`);

const pTb = new ctx.FsaeTrailBrakePath(1.35);
const tbMaxK = Math.max(...pTb.pts.map(p => Math.abs(p.curvature)));
assert(pTb.totalLength > 200 && tbMaxK >= 0.095 && pTb.cones.length >= 80,
  `Decreasing-radius Trail-Brake spiral built (len=${pTb.totalLength.toFixed(1)}m, minR=${(1 / tbMaxK).toFixed(1)}m, cones=${pTb.cones.length})`);

const pSlalom = new ctx.FsaeSlalomPath(1.35);
const slMidCones = pSlalom.cones.filter(c => c.color === 'slalom');
assert(pSlalom.nCones === 6 && pSlalom.conePitch >= 7.5 && pSlalom.conePitch <= 12.0, `Slalom path complies with FSAE D7 pitch (6 cones @ ${pSlalom.conePitch}m)`);
assert(slMidCones.length === 6 && slMidCones.every(c => Math.abs(c.x) < 1e-6), `Slalom path places 6 centerline cones (actual ${slMidCones.length})`);

console.log('\n=== 3. Official FSAE Dynamic Scoring Formulas ===');
assert(ctx.computeFsaeAccelScore(3.85) === 100.0, 'Accel score at Tmin = 100.0 pts');
assert(ctx.computeFsaeAccelScore(5.80) === 4.5, 'Accel score beyond Tmax = 4.5 pts');
assert(ctx.computeFsaeSkidpadScore(4.85) === 75.0, 'Skidpad score at Tmin = 75.0 pts');
assert(ctx.computeFsaeAutocrossScore(24.5, 'fsg') === 100.0, 'Autocross FSG score at Tmin = 100.0 pts');

console.log('\n=== 4. Full 15-DOF Closed-Loop Formula SAE Dynamic Events ===');
Object.assign(ctx.S, JSON.parse(JSON.stringify(ctx.VEHICLE_PRESETS.formula)));
ctx.rebuild();
ctx.FSAE_STAGE.active = true;
ctx.FSAE_STAGE.playing = true;
ctx.FSAE_STAGE.autoPilot = true;

function runSim(ev, trk, maxSec) {
  if (trk) ctx.FSAE_STAGE.autocrossTrack = trk;
  ctx.fsaeSwitchEvent(ev);
  let maxBeta = 0, maxEy = 0, hasNaN = false;
  for (let i = 0; i < Math.round(maxSec * 60); i++) {
    const r = ctx.fsaeStepSimulation(1 / 60);
    const st = r.st;
    if (!isFinite(st.X) || !isFinite(st.Y) || !isFinite(st.u)) { hasNaN = true; break; }
    const beta = Math.atan2(st.v, Math.max(1, st.u)) * 180 / Math.PI;
    maxBeta = Math.max(maxBeta, Math.abs(beta));
    maxEy = Math.max(maxEy, Math.abs(r.tp.crossTrackError));
    if (ev !== 'combined' && ctx.FSAE_STAGE.run.finished) {
      if (ev === 'accel' && st.u < 0.35) break;
      if (ev === 'slalom' && st.u < 0.35) break;
      if (ev === 'dlc' && st.u < 0.35) break;
      if (ev === 'skidpad' && st.u < 0.5) break;
      if (ev === 'autocross' || ev === 'trail_brake') break;
    }
    if (ev === 'combined' && ctx.FSAE_STAGE.combinedIdx === 2 && ctx.FSAE_STAGE.run.finished) break;
  }
  return {
    run: JSON.parse(JSON.stringify(ctx.FSAE_STAGE.run)),
    sc: JSON.parse(JSON.stringify(ctx.FSAE_STAGE.scores)),
    maxBeta, maxEy, hasNaN
  };
}

// 4a. 75m Acceleration
const rAcc = runSim('accel', null, 15);
assert(!rAcc.hasNaN && rAcc.run.finished, `75m Accel completed (${rAcc.sc.accel.finalTime.toFixed(3)}s, trap ${rAcc.sc.accel.trapKmh.toFixed(1)} km/h, score ${rAcc.sc.accel.pts.toFixed(1)}/100)`);
assert(rAcc.sc.accel.rawTime > 3.5 && rAcc.sc.accel.rawTime < 5.5, `75m Accel realistic time (${rAcc.sc.accel.rawTime.toFixed(3)}s)`);
assert(rAcc.run.coneHits === 0, `75m Accel zero cone hits (actual ${rAcc.run.coneHits})`);
assert(rAcc.run.brakeDist !== null && rAcc.run.brakeDist < 75.0, `75m Accel stops cleanly within runoff (${rAcc.run.brakeDist.toFixed(1)}m < 75m)`);

// 4b. Figure-8 Skidpad
const rSkid = runSim('skidpad', null, 45);
assert(!rSkid.hasNaN && rSkid.run.finished, `Figure-8 Skidpad completed (R=${rSkid.sc.skidpad.tRight.toFixed(2)}s, L=${rSkid.sc.skidpad.tLeft.toFixed(2)}s, avg=${rSkid.sc.skidpad.rawTime.toFixed(2)}s, cones=${rSkid.run.coneHits}, score=${rSkid.sc.skidpad.pts.toFixed(1)}/75)`);
assert(Math.abs(rSkid.sc.skidpad.tRight - rSkid.sc.skidpad.tLeft) < 0.25, `Skidpad L/R symmetry < 0.25s`);
assert(rSkid.run.coneHits === 0, `Skidpad zero cone hits (actual ${rSkid.run.coneHits})`);
assert(rSkid.maxBeta < 15.0, `Skidpad no spinout (maxBeta=${rSkid.maxBeta.toFixed(1)} deg)`);

// 4c. Autocross FSG, FSI, FSC_STD, TECH_ESSES, FSC_ENDURANCE
let rEssDry = null;
for (const [trk, maxSec, maxCones] of [['fsg', 55, 1], ['fsi', 45, 2], ['fsc_std', 95, 0], ['tech_esses', 90, 0], ['fsc_endurance', 120, 0]]) {
  ctx.FSAE_STAGE.surfaceMode = 'dry';
  const rAc = runSim('autocross', trk, maxSec);
  if (trk === 'tech_esses') rEssDry = rAc;
  assert(!rAc.hasNaN && rAc.run.finished, `Autocross [${trk}] completed (${rAc.sc.autocross.rawTime.toFixed(2)}s, cones=${rAc.run.coneHits}, maxBeta=${rAc.maxBeta.toFixed(1)}deg, score=${rAc.sc.autocross.pts.toFixed(1)}/100)`);
  assert(rAc.run.coneHits <= maxCones, `Autocross [${trk}] clean cone tracking (cones=${rAc.run.coneHits} <= ${maxCones})`);
  assert(rAc.maxBeta < 16.0, `Autocross [${trk}] no spinout (maxBeta=${rAc.maxBeta.toFixed(1)} deg)`);
  if (trk === 'fsc_std' || trk === 'tech_esses' || trk === 'fsc_endurance') {
    const secs = rAc.sc.autocross.sectors;
    assert(Array.isArray(secs) && secs.length === 4 && secs.every(v => typeof v === 'number' && v > 5.0),
      `Autocross [${trk}] recorded 4 sector splits (${secs && secs.map(v => v ? v.toFixed(1) : '-').join('/')})`);
  }
}

// 4d. Dedicated 6-cone Slalom
const rSlm = runSim('slalom', null, 25);
assert(!rSlm.hasNaN && rSlm.run.finished, `6-Cone Slalom completed (${rSlm.sc.slalom.finalTime.toFixed(2)}s, avg ${rSlm.sc.slalom.avgKmh.toFixed(1)} km/h, ay ${rSlm.sc.slalom.peakAyG.toFixed(2)}g)`);
assert(rSlm.run.coneHits === 0, `Slalom zero cone hits (actual ${rSlm.run.coneHits})`);
assert(rSlm.maxBeta < 15.0, `Slalom no spinout (maxBeta=${rSlm.maxBeta.toFixed(1)} deg)`);
assert(rSlm.sc.slalom.avgKmh > 25.0, `Slalom realistic average speed (${rSlm.sc.slalom.avgKmh.toFixed(1)} km/h > 25)`);

// 4e. ISO 3888-2 Double Lane Change & Decreasing-Radius Trail Brake + Wet Patch differentiation
const rDlc = runSim('dlc', null, 25);
assert(!rDlc.hasNaN && rDlc.run.finished && rDlc.run.coneHits === 0 && rDlc.sc.dlc.entryKmh > 70 && rDlc.sc.dlc.peakAyG > 1.2 && rDlc.maxBeta < 15.0,
  `ISO 3888-2 Double Lane Change passed cleanly (t=${rDlc.sc.dlc.rawTime.toFixed(2)}s, entry=${rDlc.sc.dlc.entryKmh.toFixed(1)}km/h, ay=${rDlc.sc.dlc.peakAyG.toFixed(2)}g, cones=${rDlc.run.coneHits})`);

const rTb = runSim('trail_brake', null, 40);
assert(!rTb.hasNaN && rTb.run.finished && rTb.run.coneHits === 0 && rTb.sc.trail_brake.entryKmh > 85 && rTb.sc.trail_brake.peakCombG > 1.4 && rTb.maxBeta < 15.0,
  `Decreasing-Radius Trail-Brake passed cleanly (t=${rTb.sc.trail_brake.rawTime.toFixed(2)}s, entry=${rTb.sc.trail_brake.entryKmh.toFixed(1)}km/h, combG=${rTb.sc.trail_brake.peakCombG.toFixed(2)}g, cones=${rTb.run.coneHits})`);

ctx.FSAE_STAGE.surfaceMode = 'wet_patch';
const rEssWet = runSim('autocross', 'tech_esses', 90);
ctx.FSAE_STAGE.surfaceMode = 'dry';
assert(!rEssWet.hasNaN && rEssWet.run.finished && rEssWet.run.coneHits <= 1 && rEssWet.sc.autocross.rawTime > rEssDry.sc.autocross.rawTime && rEssWet.maxBeta > rEssDry.maxBeta,
  `Wet-patch surface slows lap & raises sideslip (dry=${rEssDry.sc.autocross.rawTime.toFixed(2)}s/${rEssDry.maxBeta.toFixed(1)}deg vs wet=${rEssWet.sc.autocross.rawTime.toFixed(2)}s/${rEssWet.maxBeta.toFixed(1)}deg)`);

// 4f. Combined 3-event competition mode
const rComb = runSim('combined', 'fsc_std', 180);
const totPts = (rComb.sc.accel.pts || 0) + (rComb.sc.skidpad.pts || 0) + (rComb.sc.autocross.pts || 0);
assert(!rComb.hasNaN && ctx.FSAE_STAGE.combinedIdx === 2 && rComb.run.finished, `Combined 3-event competition finished all 3 stages (Total: ${totPts.toFixed(1)} / 275.0 pts)`);
assert(totPts > 120.0, `Combined FSAE dynamic score competitive (${totPts.toFixed(1)} / 275.0 pts)`);

console.log('\n=== 5. Tire Self-Rotation & Custom Powertrain/Tire Accel Stability ===');
{
  const prevHeadless = ctx.FSAE_STAGE.headless;
  ctx.FSAE_STAGE.headless = false;
  for (const evName of ['accel', 'slalom']) {
    ctx.fsaeSwitchEvent(evName);
    for (let i = 0; i < 90; i++) ctx.fsaeStepSimulation(1 / 60);
    const sp = ctx.window._tireSpinAngles;
    assert(sp && isFinite(sp.FL) && isFinite(sp.FR) && isFinite(sp.RL) && isFinite(sp.RR)
      && sp.FL > 10 && sp.FR > 10 && sp.RL > 10 && sp.RR > 10,
      `Tire spin angles accumulate in ${evName} (FL=${sp && sp.FL.toFixed(1)}, RL=${sp && sp.RL.toFixed(1)} rad)`);
  }
  ctx.FSAE_STAGE.headless = prevHeadless;
}

{
  ctx.FSAE_STAGE.headless = true;
  const runCustomAccel = (label, setupFn) => {
    Object.assign(ctx.S, JSON.parse(JSON.stringify(ctx.VEHICLE_PRESETS.formula)));
    vm.runInContext('SIM.userTire = null; SIM.tireCalib = null; SIM.tireCalibEy = null;', ctx);
    ctx.PERF._powerBase = null;
    ctx.POWERTRAIN.setSpec(ctx.POWERTRAIN.defaultSpec());
    ctx.rebuild();
    setupFn();
    ctx.fsaeSwitchEvent('accel');
    let minU = 0, minOmega = 0, axDrops = 0, prevAx = 0, hasNaN = false;
    for (let i = 0; i < 60 * 10; i++) {
      const r = ctx.fsaeStepSimulation(1 / 60);
      const st = r.st;
      if (!isFinite(st.u) || !isFinite(st.omega.RL)) { hasNaN = true; break; }
      if (st.u < minU) minU = st.u;
      if (st.omega.RL < minOmega) minOmega = st.omega.RL;
      const ax = r.tel.ax || 0;
      if (st.Y < 75 && i > 5 && prevAx > 0.2 && ax < 0.0) axDrops++;
      prevAx = ax;
      if (ctx.FSAE_STAGE.run.finished && st.u < 0.35) break;
    }
    assert(!hasNaN && ctx.FSAE_STAGE.run.finished && minU >= -0.01 && minOmega >= -0.5 && axDrops === 0,
      `Custom Accel [${label}] smooth without reversal/stutter (t=${(ctx.FSAE_STAGE.scores.accel.rawTime || 0).toFixed(3)}s, minU=${minU.toFixed(3)}, minOm=${minOmega.toFixed(2)}, drops=${axDrops})`);
  };

  runCustomAccel('EV RWD 120Nm 4:1 + T5', () => {
    ctx.PERF.apply({ tire: 5, power: 3 });
    ctx.POWERTRAIN.setSpec({
      architecture: 'ev', drive: 'rwd', splitFront: 0, ice: null, motorF: null,
      motorR: { peakTorqueNm: 120, peakPowerKw: 80, maxRpm: 12000, regenMaxKw: 60, inertia: 0.04 },
      battery: { capacityKwh: 7, soc0: 0.9, maxDischargeKw: 80, maxChargeKw: 40 },
      gearbox: { type: 'auto', ratios: [4.0], finalDrive: 1.0, shiftTimeMs: 0, eff: 0.96, autoUpFrac: 0.92, autoDownFrac: 0.55 },
      diff: { type: 'open', bias: 1, lockNm: 0 }
    });
  });
  runCustomAccel('EV Direct 200Nm 1:1 + T5', () => {
    ctx.PERF.apply({ tire: 5, power: 3 });
    ctx.POWERTRAIN.setSpec({
      architecture: 'ev', drive: 'rwd', splitFront: 0, ice: null, motorF: null,
      motorR: { peakTorqueNm: 200, peakPowerKw: 80, maxRpm: 6000, regenMaxKw: 50, inertia: 0.05 },
      battery: { capacityKwh: 7, soc0: 0.9, maxDischargeKw: 80, maxChargeKw: 40 },
      gearbox: { type: 'auto', ratios: [1.0], finalDrive: 1.0, shiftTimeMs: 0, eff: 0.96, autoUpFrac: 0.92, autoDownFrac: 0.55 },
      diff: { type: 'open', bias: 1, lockNm: 0 }
    });
  });
  runCustomAccel('ICE fricA=40 tau=0.25', () => {
    ctx.POWERTRAIN.setSpec({
      architecture: 'ice', drive: 'rwd', splitFront: 0,
      ice: { cyl: 4, layout: 'I4', dispL: 0.6, idleRpm: 1500, redlineRpm: 13000, fuelCutRpm: 13500,
             map: [[1500, 50], [6000, 70], [13000, 50]], fricA: 40, fricB: 0.001, fricC: 0, inertia: 0.06, throttleTau: 0.25 },
      motorF: null, motorR: null, battery: null,
      gearbox: { type: 'seq', ratios: [3.6, 2.4, 1.9, 1.6, 1.35], finalDrive: 3.6, shiftTimeMs: 90, eff: 0.97, autoUpFrac: 0.95, autoDownFrac: 0.5 },
      diff: { type: 'lsd', bias: 1.6, lockNm: 25, slipRefRadS: 8 }
    });
  });
  runCustomAccel('Custom Sticky Tire R=260 Fy0=9000 + P5', () => {
    ctx.PERF.apply({ tire: 5, power: 5 });
    ctx.TIRE_LAB.applyToState({
      front: { R: 260, W: 220, rim: 254, rimW: 180, et: 0, p: 150 },
      rear:  { R: 260, W: 240, rim: 254, rimW: 200, et: 0, p: 150 },
      mf: { Fy0: 9000, FzNom: 3500, By: 28, Cy: 1.3, Ey: -0.5, LS: 0.05, Cg: 6.0 }
    });
  });

  // Restore clean defaults
  Object.assign(ctx.S, JSON.parse(JSON.stringify(ctx.VEHICLE_PRESETS.formula)));
  vm.runInContext('SIM.userTire = null; SIM.tireCalib = null; SIM.tireCalibEy = null;', ctx);
  ctx.PERF._powerBase = null;
  ctx.POWERTRAIN.setSpec(ctx.POWERTRAIN.defaultSpec());
  ctx.rebuild();
}

console.log(`\n========================================`);
console.log(`FSAE Dynamic Arena Tests: ${passed} passed, ${failed} failed`);
console.log(`========================================`);
process.exit(failed > 0 ? 1 : 0);
