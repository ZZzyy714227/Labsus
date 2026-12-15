'use strict';
/* ============================================================================
 * LABSUS · web/test/test_chaos_and_livery.js
 * 六色涂装专属赛车配置模式 + 魔鬼极限多人竞速赛场 (15-DOF 6车同台/飞坡/暗坑/交叉轴) 回归验证
 * usage: node web/test/test_chaos_and_livery.js
 * ============================================================================ */
const fs = require('fs');
const path = require('path');
const { loadStage, MODULES_01_11 } = require('./_stage_harness.js');

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { console.log('[PASS] ' + msg); passed++; }
  else { console.error('[FAIL] ' + msg); failed++; }
}

const { ctx } = loadStage([
  ...MODULES_01_11,
  '02b-livery-modes.js',
  '14-tire-lab.js',
  '16-powertrain.js',
  '16b-powertrain-ui.js',
  '16c-perf-tiers.js',
  '20-lat-bench.js',
  '21-car-capability.js',
  '29-chaos-arena.js',
  '29b-chaos-stage.js'
]);

console.log('=== 1. HTML / Launcher / Module Contract ===');
const html = fs.readFileSync(path.join(__dirname, '..', 'dwb-pro-v4.html'), 'utf8');
assert(html.includes('js/02b-livery-modes.js') && html.includes('js/29-chaos-arena.js') && html.includes('js/29b-chaos-stage.js'),
  'v4 HTML loads 02b-livery-modes.js, 29-chaos-arena.js & 29b-chaos-stage.js');
assert(html.includes('id="chaosStageModal"') && html.includes('id="chaosCanvas"') && html.includes('id="chaosResultsOverlay"'),
  'v4 HTML contains chaosStageModal, chaosCanvas & chaosResultsOverlay');
assert(html.includes('chaos-badge') && !html.includes('data-ctrk="sky_jumper_gp"') && !html.includes('chaos-trk-btn'),
  'v4 HTML displays single 2.00km Chaos track badge and removes 2-track fork buttons');
assert(html.includes('id="chaosSkipQualBtn"') && html.includes('id="chaosReportBtn"') && html.includes('id="chaosChartSpeed"'),
  'v4 HTML contains chaosSkipQualBtn, chaosReportBtn & telemetry chart canvases');
assert(html.includes('id="liveryModePill"') && html.includes('id="liveryTuneBtn"'),
  'v4 HTML contains liveryModePill & liveryTuneBtn');
const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'v4.css'), 'utf8');
assert(/#fsaeCanvas\s*,\s*#chaosCanvas[\s\S]*?height:\s*100%/m.test(css),
  'v4 CSS gives #chaosCanvas full 100% height inside .fsae-viewport-wrap');
assert(typeof ctx.LIVERY_MODES === 'object' && typeof ctx.chaosStartQualifying === 'function' && typeof ctx.chaosStartGridLaunch === 'function' && typeof ctx.chaosBuildPostRaceSummary === 'function',
  'LIVERY_MODES, chaosStartQualifying, chaosStartGridLaunch & chaosBuildPostRaceSummary exported');

console.log('\n=== 2. Six Livery-Color Configuration Modes (Isolation & Distinct Physics) ===');
const order = ['green', 'red', 'blue', 'cyan', 'pearl', 'carbon'];
const builds = {};
for (const lid of order) {
  builds[lid] = ctx.LIVERY_MODES.buildVehicleConfig('formula', lid);
  assert(builds[lid] && builds[lid].S && builds[lid].S._ptSpec && builds[lid].S.front.tire.mf,
    `Livery [${lid}] builds isolated config (${builds[lid].profile.name})`);
}
assert(builds.pearl.S.limF[1] > builds.green.S.limF[1] && builds.pearl.S.front.cB > builds.green.S.front.cB && builds.pearl.S.front.kS < builds.green.S.front.kS,
  `Pearl jump spec extends travel (${builds.pearl.S.limF[1]}mm > ${builds.green.S.limF[1]}mm), raises bump damping (${builds.pearl.S.front.cB} > ${builds.green.S.front.cB}) & softens springs`);
assert(builds.red.S.rear.kS > builds.green.S.rear.kS && builds.red.S.rear.arb.d > builds.green.S.rear.arb.d && builds.red.S.brkF < builds.green.S.brkF,
  `Red attack spec stiffens rear spring/ARB & shifts brake bias (${builds.red.S.brkF} < ${builds.green.S.brkF})`);
assert(builds.cyan.S.qs.aeroF > builds.green.S.qs.aeroF * 1.3 && builds.cyan.S.front.cam0 < builds.green.S.front.cam0,
  `Cyan lab aero boosts downforce (${builds.cyan.S.qs.aeroF}N) & increases negative camber (${builds.cyan.S.front.cam0}deg)`);
assert(builds.carbon.S.mTotal < builds.green.S.mTotal && builds.carbon.S.qs.cdA < builds.green.S.qs.cdA && builds.carbon.S._driveScale > 1.0,
  `Carbon top-speed spec cuts mass (${builds.carbon.S.mTotal}kg), cuts drag (${builds.carbon.S.qs.cdA}) & boosts power`);
assert(builds.blue.S.brkF > builds.green.S.brkF && builds.blue.S.front.cR > builds.green.S.front.cR,
  `Blue endurance spec stabilizes brake bias (${builds.blue.S.brkF}) & rebound (${builds.blue.S.front.cR})`);

// Check repeated global apply never compounds multipliers destructively
Object.assign(ctx.S, JSON.parse(JSON.stringify(ctx.VEHICLE_PRESETS.formula)));
ctx.rebuild();
const baselineGreenKS = ctx.LIVERY_MODES.apply('green', { skipDraw: true, skipSave: true });
const firstRedKS = ctx.S.front.kS;
ctx.LIVERY_MODES.apply('red', { skipDraw: true, skipSave: true });
const kAfterRed = ctx.S.front.kS;
ctx.LIVERY_MODES.apply('pearl', { skipDraw: true, skipSave: true });
ctx.LIVERY_MODES.apply('red', { skipDraw: true, skipSave: true });
assert(Math.abs(ctx.S.front.kS - kAfterRed) < 1e-6 && Math.abs(firstRedKS - ctx.VEHICLE_PRESETS.formula.front.kS) < 1e-6,
  `Switching colors multiple times cleanly recomputes from base preset without compounding (red kS=${kAfterRed})`);
ctx.LIVERY_MODES.apply('green', { skipDraw: true, skipSave: true });

console.log('\n=== 3. Single 2.00 km Chaos Track: FSC Slalom, Split-mu, Moving Obstacles, Ramps & 360 Loop ===');
const trackMetaKeys = Object.keys(ctx.CHAOS_TRACK_META || {});
const trackDataKeys = Object.keys(ctx.CHAOS_TRACK_DATA || {});
assert(trackMetaKeys.length === 1 && trackMetaKeys[0] === 'devils_gauntlet' && trackDataKeys.length === 1 && trackDataKeys[0] === 'DEVILS_GAUNTLET',
  `CHAOS_TRACK_META/DATA expose single 2.00 km track only (${trackMetaKeys.join(', ')})`);

{
  const trkId = 'devils_gauntlet';
  const cpFallback = new ctx.ChaosTrackPath('sky_jumper_gp', 1.35);
  assert(cpFallback.trackId === 'devils_gauntlet', 'Legacy trackId falls back cleanly to devils_gauntlet');

  const cp = new ctx.ChaosTrackPath(trkId, 1.35);
  assert(cp.totalLength >= 1980 && cp.totalLength <= 2020 && cp.halfWidth >= 4.4,
    `Chaos track [${trkId}] converged to 2.00km (${cp.totalLength.toFixed(1)}m, width=${(cp.halfWidth * 2).toFixed(1)}m)`);
  assert(Array.isArray(cp.splitZones) && cp.splitZones.length === 0,
    `[${trkId}] removes L/R & H/L split forks (splitZones=${cp.splitZones.length})`);

  /* 2026-11-26（方案 A）：共享几何 + 每车专属 v_max 剖面（能力函数随剖面传入） */
  const cfgLight = { vehicleType: 'formula', mTotal: 300, carEnvelope: true };
  const cfgHeavy = { vehicleType: 'formula', mTotal: 1800, carEnvelope: true };
  const pA = cp.forCar(cfgLight);
  const pB = cp.forCar(cfgHeavy);
  assert(pA && pA !== cp && pA.pts !== cp.pts && pA.pts.length === cp.pts.length && pA.pts[0].refX === cp.pts[0].refX,
    `[${trkId}] forCar 生成共享几何的独立剖面（点数一致、ref 几何同源、可传出能力函数位）`);
  let diffN = 0;
  for (let i2 = 0; i2 < pA.pts.length; i2++) {
    if (Math.abs(pA.pts[i2].v_max - pB.pts[i2].v_max) > 0.05) diffN++;
  }
  assert(diffN > 0,
    `[${trkId}] 每车剖面不同：轻车 vs 重车 v_max 差异点 ${diffN}/${pA.pts.length}（粗糙/飞坡限速按车折减）`);
  assert(cp.forCar(cfgLight) === pA, `[${trkId}] forCar 同配置命中缓存（返回同一剖面对象）`);

  // Check self-intersection clearance
  let minClear = Infinity;
  for (let i = 0; i < cp.pts.length; i += 2) {
    for (let j = i + 2; j < cp.pts.length; j += 2) {
      const da = Math.min(Math.abs(cp.pts[j].s - cp.pts[i].s), cp.totalLength - Math.abs(cp.pts[j].s - cp.pts[i].s));
      if (da < 36.0) continue;
      const d = Math.hypot(cp.pts[j].x - cp.pts[i].x, cp.pts[j].y - cp.pts[i].y);
      if (d < minClear) minClear = d;
    }
  }
  assert(minClear >= 18.0, `Chaos track [${trkId}] free of self-intersections (minClear=${minClear.toFixed(2)}m >= 18.0m)`);

  // Verify real 3D Jump Ramps (+z >= 0.5m), Potholes (-z <= -0.04m), Cross-Axle Moguls, and Asymmetric Split-mu
  let maxZ = -Infinity, minZ = Infinity;
  let maxCrossDiff = 0;
  for (let i = 0; i < cp.pts.length; i++) {
    const p = cp.pts[i];
    const zL = cp.getRoadElevation(p.x - p.nx * 1.2, p.y - p.ny * 1.2).z_road;
    const zR = cp.getRoadElevation(p.x + p.nx * 1.2, p.y + p.ny * 1.2).z_road;
    const zC = cp.getRoadElevation(p.x, p.y).z_road;
    maxZ = Math.max(maxZ, zC, zL, zR);
    minZ = Math.min(minZ, zC, zL, zR);
    maxCrossDiff = Math.max(maxCrossDiff, Math.abs(zL - zR));
  }
  for (const ph of cp.potholes) {
    const pIdx = Math.min(cp.pts.length - 1, Math.round((ph.s0 / cp.totalLength) * cp.pts.length));
    const pt = cp.pts[pIdx];
    const zPh = cp.getRoadElevation(pt.x + pt.nx * ph.d0, pt.y + pt.ny * ph.d0).z_road;
    minZ = Math.min(minZ, zPh);
  }
  assert(maxZ >= 0.50 && minZ <= -0.040 && maxCrossDiff >= 0.035,
    `[${trkId}] generates jump ramps (+${maxZ.toFixed(2)}m), potholes (${(minZ * 1000).toFixed(0)}mm) & cross-axle moguls (Δ=${(maxCrossDiff * 1000).toFixed(0)}mm)`);

  // Verify Split-mu traps actually differentiate muL vs muR, and NO kerbs/excessive width on racing line
  const maxRefOffsetM = Math.max(...cp.pts.map(pt => Math.abs(pt.offset || 0)));
  const edgeCheck = cp.getRoadElevation(cp.pts[0].x + cp.pts[0].nx * (cp.halfWidth - 0.3), cp.pts[0].y + cp.pts[0].ny * (cp.halfWidth - 0.3));
  assert(maxRefOffsetM <= cp.halfWidth - 1.5 && edgeCheck.isKerb === false,
    `[${trkId}] keeps K1999 racing line strictly inside asphalt (maxRefOff=${maxRefOffsetM.toFixed(2)}m <= ${(cp.halfWidth - 1.5).toFixed(2)}m, no internal kerbs)`);
  assert(Array.isArray(cp.splitWetZones) && cp.splitWetZones.length >= 2,
    `[${trkId}] places ${cp.splitWetZones.length} Split-mu corner traps`);
  const swMid = cp.splitWetZones[0];
  const spSw = cp._sampleAtS(0.5 * (swMid.s0 + swMid.s1));
  const eSwL = cp.getRoadElevation(spSw.x - spSw.nx * 2.0, spSw.y - spSw.ny * 2.0);
  const eSwR = cp.getRoadElevation(spSw.x + spSw.nx * 2.0, spSw.y + spSw.ny * 2.0);
  assert(Math.abs((eSwL.mu || 1.35) - (eSwR.mu || 1.35)) >= 0.30,
    `[${trkId}] Split-mu corner produces distinct L/R grip (muL=${(eSwL.mu || 0).toFixed(2)} vs muR=${(eSwR.mu || 0).toFixed(2)})`);

  // Verify FSC Slalom section: 6 centered cones at 11.0m pitch + phase-opposing weave lookahead + OBB knockdown
  const slalomCones = cp.cones.filter(c => c.color === 'slalom');
  const coneSpacings = slalomCones.slice(1).map((c, idx) => Math.hypot(c.x - slalomCones[idx].x, c.y - slalomCones[idx].y));
  const spacingOk = coneSpacings.every(d => Math.abs(d - 11.0) <= 0.35);
  const sz = cp.slalomZones && cp.slalomZones[0];
  const ptSl = sz ? cp.pts.find(p => p.s >= sz.sCone0 + 10.5) : cp._sampleAtS(628);
  const lkPos = cp.getLookahead(ptSl.refX, ptSl.refY, 12.0, 0.0, { idx: 0 }, 0, +1);
  const lkNeg = cp.getLookahead(ptSl.refX, ptSl.refY, 12.0, 0.0, { idx: 0 }, 0, -1);
  const dPos = (lkPos.refX - lkPos.x) * lkPos.nx + (lkPos.refY - lkPos.y) * lkPos.ny;
  const dNeg = (lkNeg.refX - lkNeg.x) * lkNeg.nx + (lkNeg.refY - lkNeg.y) * lkNeg.ny;
  assert(slalomCones.length === 6 && spacingOk && Math.abs(dPos + dNeg) < 0.25 && dPos * dNeg < -3.5,
    `[${trkId}] FSC slalom builds 6 centerline cones @ 11.0m pitch & +/- weave ref (${dPos.toFixed(2)}m vs ${dNeg.toFixed(2)}m)`);

  const c0 = slalomCones[0];
  const oHits = cp.checkConeCollisions(c0.x, c0.y, ptSl.heading, 1.45, 2.55);
  assert(oHits.length === 1 && oHits[0].hit === true, `[${trkId}] OBB cone collision detects & launches knocked cone`);
  cp.resetCones();
  assert(slalomCones.every(c => !c.hit), `[${trkId}] resetCones restores all slalom cones cleanly`);

  // Verify Deterministic Moving Obstacles & Dynamic Hazard API
  const obT0 = cp.getObstacleStates(0);
  const obT2 = cp.getObstacleStates(2.0);
  const dynHaz = cp.getDynamicHazards(cp.obstacles[0].s0 - 25.0, 0, 20.0, 60.0);
  const movedOk = obT0.length === 5 && obT0.some((o, idx) => Math.hypot(o.x - obT2[idx].x, o.y - obT2[idx].y) > 0.25);
  assert(movedOk && dynHaz.length >= 1 && isFinite(dynHaz[0].ttc),
    `[${trkId}] deterministic time-driven obstacles (${obT0.length}) move cleanly & emit TTC hazard lookahead`);

  // Verify NO launch-dominating start-line jump ramps in first 25% of lap & ALL ramps sit on genuine straights!
  const avgDs = cp.totalLength / cp.pts.length;
  const maxRampCurv = Math.max(...cp.ramps.map(r => Math.abs(cp.pts[Math.min(cp.pts.length - 1, Math.round(r.s0 / avgDs))].curvature || 0)));
  assert(cp.ramps.every(r => r.s0 >= cp.totalLength * 0.25) && maxRampCurv < 0.015,
    `[${trkId}] places all jump ramps on post-S1 straights (earliest=${(Math.min(...cp.ramps.map(r => r.s0)) / cp.totalLength * 100).toFixed(1)}%, maxK=${maxRampCurv.toFixed(4)})`);

  // Verify Vertical 360° Loop (+24m apex)
  let maxLoopZ3d = 0;
  for (const lp of cp.loop360s) {
    for (let k = 0; k <= 20; k++) {
      const p3 = cp.projectTrack3D(lp.s0 + (k / 20) * (lp.s1 - lp.s0), 0, 0, null);
      if (p3.z > maxLoopZ3d) maxLoopZ3d = p3.z;
    }
  }
  assert(cp.loop360s.length === 1 && maxLoopZ3d >= 24.0,
    `[${trkId}] preserves 360° vertical loop (apex=+${maxLoopZ3d.toFixed(1)}m)`);
}

console.log('\n=== 4. Full Race Lifecycle: Qualifying -> 5-Light Start -> FSC Slalom/Obstacles -> Auto Finish ===');
ctx.CHAOS_STAGE.active = true;
ctx.CHAOS_STAGE.headless = true;
ctx.CHAOS_STAGE.playing = true;
ctx.CHAOS_STAGE.autoPilot = true;

// 4A. Qualifying -> 5 Red Lights -> 6-Car FSC Formula Race on devils_gauntlet
{
  ctx.CHAOS_STAGE.trackId = 'devils_gauntlet';
  ctx.CHAOS_STAGE.vehType = 'formula';
  ctx.CHAOS_STAGE.lapsTotal = 1;
  ctx.CHAOS_STAGE.keys.boost = true; // Even if player tries boosting while P1, leader ban MUST block it!
  ctx.chaosStartQualifying();
  const minQualS = ctx.CHAOS_STAGE.path.totalLength - 40.0;
  const qDelaysOk = ctx.CHAOS_STAGE.cars.every((c, idx) => Math.abs(c.qualDelayT - idx * 15.0) < 1e-6 && c.s > minQualS);
  assert(ctx.CHAOS_STAGE.phase === 'qualifying' && qDelaysOk,
    '[devils_gauntlet] Qualifying stages all 6 FSC cars at START/FINISH releasing at exact 15s intervals (0s..75s)');

  let qualDone = false, lightsSeenMax = 0, launchStarted = false;
  let leaderBoostViolations = 0, hasNaN = false, maxBeta = 0;
  const trailingBoosters = new Set();

  for (let i = 0; i < 290 * 60; i++) {
    const res = ctx.chaosStepSimulation(1 / 60);
    const ph = ctx.CHAOS_STAGE.phase;
    if (ph === 'lights') {
      qualDone = true;
      lightsSeenMax = Math.max(lightsSeenMax, ctx.CHAOS_STAGE.lightsLit);
      if (ctx.CHAOS_STAGE.cars.some(c => Math.abs(c.eng.state.u) > 0.25)) hasNaN = true;
    } else if (ph === 'racing' || ph === 'finished') {
      launchStarted = true;
      for (const c of res.cars) {
        const st = c.eng.state;
        if (!isFinite(st.X) || !isFinite(st.Y) || !isFinite(st.Z) || !isFinite(st.u)) { hasNaN = true; break; }
        if (st.u > 4.0) maxBeta = Math.max(maxBeta, Math.abs(Math.atan2(st.v, st.u) * 180 / Math.PI));
        if (ph === 'racing' && c.rank === 1 && c.boosting) leaderBoostViolations++;
        if (ph === 'racing' && c.rank >= 2 && c.boosting) trailingBoosters.add(c.id);
      }
    }
    if (hasNaN || ph === 'finished') break;
  }
  ctx.CHAOS_STAGE.keys.boost = false;
  const cars = ctx.CHAOS_STAGE.cars;
  const summary = ctx.chaosBuildPostRaceSummary();
  const totCones = cars.reduce((s, c) => s + (c.coneHits || 0), 0);
  const totObs = cars.reduce((s, c) => s + (c.obstacleHits || 0), 0);
  assert(qualDone && Array.isArray(ctx.CHAOS_STAGE.qualOrder) && ctx.CHAOS_STAGE.qualOrder.length === 6,
    `[devils_gauntlet] 1-lap Qualifying ranked all 6 cars cleanly (P1=${ctx.CHAOS_STAGE.qualOrder && ctx.CHAOS_STAGE.qualOrder[0]})`);
  const greenQ = (ctx.CHAOS_STAGE.qualResults || []).find(q => q.id === 'green');
  assert(greenQ && greenQ.qualTime < 85.0,
    `[devils_gauntlet] Green (THS Hybrid FWD) runs competitive Qualifying pace (${greenQ ? greenQ.qualTime.toFixed(2) : '?'}s < 85s)`);
  assert(lightsSeenMax === 5 && launchStarted,
    `[devils_gauntlet] F1 5-Red-Lights gantry counted 1..${lightsSeenMax} then extinguished for launch`);
  assert(!hasNaN && ctx.CHAOS_STAGE.phase === 'finished' && ctx.CHAOS_STAGE.playing === false,
    `[devils_gauntlet] 6-car FSC race officially finished & halted into summary (maxBeta=${maxBeta.toFixed(1)}deg, cones=${totCones}, obs=${totObs})`);
  assert(totCones <= 8 && totObs <= 16,
    `[devils_gauntlet] 6 FSC cars navigated slalom & moving hazards cleanly (total cones=${totCones}, obsHits=${totObs})`);
  assert(leaderBoostViolations === 0 && trailingBoosters.size >= 3,
    `[devils_gauntlet] P1 Leader Nitro blocked (violations=${leaderBoostViolations}) & ${trailingBoosters.size} trailing cars deployed AI Nitro autonomously`);
  assert(cars.every(c => c.peakWorldZM >= 23.0 && c.loopCount >= 1 && c.airborneCount >= 1),
    `[devils_gauntlet] All 6 cars climbed 360° vertical loop (min peak Z=${Math.min(...cars.map(c => c.peakWorldZM)).toFixed(1)}m) & hit mid/late jumps`);
  assert(summary.length === 6 && summary.every(r => r.trace.length >= 20 && r.maxSpeedKmh > 90 && typeof r.hazardStr === 'string'),
    `[devils_gauntlet] Post-race summary & telemetry traces ready (${summary[0].trace.length} samples, P1=${summary[0].effFinishTime.toFixed(2)}s)`);
}

// 4B. Skip Qualifying Random Grid -> 5 Red Lights -> 6-Car FSC Formula-E Race on devils_gauntlet
{
  ctx.CHAOS_STAGE.trackId = 'devils_gauntlet';
  ctx.CHAOS_STAGE.vehType = 'formula_ev';
  ctx.CHAOS_STAGE.lapsTotal = 1;
  ctx.chaosStartGridLaunch({ fixedHold: 2.6 });
  assert(ctx.CHAOS_STAGE.phase === 'lights', '[devils_gauntlet / EV] Skip-qualifying random grid enters 5-red-lights launch directly');

  let hasNaN = false;
  for (let i = 0; i < 120 * 60; i++) {
    const res = ctx.chaosStepSimulation(1 / 60);
    for (const c of res.cars) {
      const st = c.eng.state;
      if (!isFinite(st.X) || !isFinite(st.Y) || !isFinite(st.Z) || !isFinite(st.u)) { hasNaN = true; break; }
    }
    if (hasNaN || ctx.CHAOS_STAGE.phase === 'finished') break;
  }
  const cars = ctx.CHAOS_STAGE.cars;
  const rankSet = new Set(cars.map(c => c.rank));
  assert(!hasNaN && ctx.CHAOS_STAGE.phase === 'finished' && rankSet.size === 6,
    `[devils_gauntlet / EV] 6-car Formula-E random-grid race finished cleanly P1..P6 (loop Z=${Math.max(...cars.map(c => c.peakWorldZM)).toFixed(1)}m)`);
}

// Restore clean default Formula preset
Object.assign(ctx.S, JSON.parse(JSON.stringify(ctx.VEHICLE_PRESETS.formula)));
ctx.PERF._powerBase = null;
ctx.POWERTRAIN.setSpec(ctx.POWERTRAIN.defaultSpec());
ctx.rebuild();

console.log(`\n========================================`);
console.log(`Chaos Arena & Color Config Mode Tests: ${passed} passed, ${failed} failed`);
console.log(`========================================`);
process.exit(failed > 0 ? 1 : 0);
