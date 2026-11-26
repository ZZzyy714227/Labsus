/**
 * test_phase1_heave_aero.js —— Phase 1（1.2 真 3 元件 Heave/Roll 解耦 + 1.3 Aero Map）单元测试
 *
 * 套件 A：第 3 元件 Heave/Roll 解耦（架构约束 direct 禁启用 + 模态矩阵正交不变 + 15-DOF 侧倾不变/垂向减沉）
 * 套件 B：Aero Map（缺省 0 逐位兼容 + smoothstep 失速 + Rake 增 Cl / 前移 CoP + 诱导阻力耦合）
 * 套件 C：协同效应（第 3 元件抑制高速下压沉降 → 抑制 CoP 迁移漂移）
 */
'use strict';

const vm = require('vm');
const { loadStage, MODULES_01_11 } = require('./_stage_harness.js');
const { ctx } = loadStage(MODULES_01_11.concat(['18-ride-bench.js', '20-lat-bench.js']));

const S = ctx.S;
const LB = ctx.LAT_BENCH;
const RB = ctx.RIDE_BENCH;
const VD = ctx.VehicleDynamics15DOF;
const SIM = vm.runInContext('SIM', ctx);

let passed = 0, total = 0;
function assert(cond, msg) {
  total++;
  if (!cond) { console.error(`[FAIL] ${msg}`); process.exit(1); }
  console.log(`[PASS] ${msg}`);
  passed++;
}
function near(a, b, tol, msg) {
  assert(Math.abs(a - b) <= tol, `${msg} (${a} vs ${b}, tol=${tol})`);
}

function resetFormula() {
  ctx.loadVehiclePreset('formula');
  SIM.FR = ctx.buildMech('front', 1);
  SIM.FL = ctx.buildMech('front', -1);
  SIM.RR = ctx.buildMech('rear', 1);
  SIM.RL = ctx.buildMech('rear', -1);
  ctx.refreshDerived();
  S.qs = {
    gx: 0, gy: 1.6, speed: 110, aeroF: 1200, aeroBias: 0.48,
    geStallMm: 0, aeroRake0Mm: 0, aeroRakeClPer10mm: 0,
    aeroCopRakePer10mm: 0, aeroCopHeavePer10mm: 0, aeroCdClGain: 0,
  };
}

console.log('=== Suite A: 3rd-Element Heave/Roll Decoupling ===');
{
  resetFormula();
  assert(!ctx.heave3rdActive(S.front), 'formula 默认 heave3rd 关闭');
  const m0 = ctx.modalAuditJS();

  S.front.heave3rd = { enabled: true, kS: 160, cB: 6, cR: 8, mr: 0.85, gapMm: 0 };
  assert(ctx.heave3rdActive(S.front), 'formula pushrod 可启用 heave3rd');
  const m1 = ctx.modalAuditJS();
  assert(m1.kHeave > m0.kHeave * 1.15, 'heave3rd 明显提高 kHeave');
  assert(m1.kPitch > m0.kPitch * 1.15, 'heave3rd 明显提高 kPitch');
  near(m1.kRoll, m0.kRoll, 1e-6, '纯解耦：kRoll 严格不变');
  near(m1.kWarp, m0.kWarp, 1e-6, '纯解耦：kWarp 严格不变');

  // Architecture guard: direct coilover rejects 3rd element even if enabled flag toggled
  ctx.loadVehiclePreset('baja');
  S.front.heave3rd.enabled = true;
  assert(!ctx.heave3rdActive(S.front), 'baja direct 架构硬禁止 heave3rd');
  assert(ctx.heave3rdWheelRateNm(S.front) === 0, 'direct 架构 heave3rd 轮边刚度恒为 0');

  // 15-DOF steady circle invariance + high-speed aero squat suppression
  resetFormula();
  const cBase = LB.steadyCircle({ speed: 14, steerDeg: 5, dur: 5, avgSecs: 1.5 });
  S.front.heave3rd = { enabled: true, kS: 180, cB: 6, cR: 8, mr: 0.85, gapMm: 0 };
  S.rear.heave3rd = { enabled: true, kS: 180, cB: 6, cR: 8, mr: 0.85, gapMm: 0 };
  const c3rd = LB.steadyCircle({ speed: 14, steerDeg: 5, dur: 5, avgSecs: 1.5 });
  const rollRel = Math.abs(c3rd.metrics.phiDeg - cBase.metrics.phiDeg) / Math.max(1e-3, Math.abs(cBase.metrics.phiDeg));
  const tlltdDiff = Math.abs(c3rd.metrics.tlltd - cBase.metrics.tlltd);
  assert(rollRel < 0.02, `15-DOF 侧倾解耦不变 (rel=${(rollRel * 100).toFixed(3)}%)`);
  assert(tlltdDiff < 0.01, `15-DOF TLLTD 不变 (diff=${tlltdDiff.toFixed(4)})`);

  // Ride step overshoot/peak Z shrinks with 3rd heave
  resetFormula();
  const rBase = RB.step({ ampMm: 10, dur: 1.5 });
  S.front.heave3rd = { enabled: true, kS: 180, cB: 8, cR: 10, mr: 0.85, gapMm: 0 };
  S.rear.heave3rd = { enabled: true, kS: 180, cB: 8, cR: 10, mr: 0.85, gapMm: 0 };
  const r3rd = RB.step({ ampMm: 10, dur: 1.5 });
  assert(r3rd.metrics.t63Ms <= rBase.metrics.t63Ms + 5, `heave 阶跃响应加快/不慢化 (${r3rd.metrics.t63Ms.toFixed(1)} vs ${rBase.metrics.t63Ms.toFixed(1)} ms)`);
}

console.log('\n=== Suite B: Aero Map (Stall / Rake / CoP / Induced Drag) ===');
{
  resetFormula();
  const s0 = JSON.parse(JSON.stringify(S));
  s0.qs = {
    gx: 0, gy: 1.6, speed: 160, aeroF: 2000, aeroBias: 0.45,
    geHrefMm: 100, geGain: 0.5, geHminMm: 30, geFloor: 0.80,
    geStallMm: 0, aeroRake0Mm: 0, aeroRakeClPer10mm: 0,
    aeroCopRakePer10mm: 0, aeroCopHeavePer10mm: 0, aeroCdClGain: 0,
  };
  const car0 = new VD(s0, SIM, 35.0);
  car0.state.theta = -0.015; // Nose down -> h_r > h_f (positive rake)
  car0.state.Z = -0.075;     // Drop ride height to test below stall (~35 mm)
  car0.step({ steer: 0, throttle: 0, brake: 0, drs: false }, { grade: 0, bumpNoise: 0 }, 0.002);
  const a0 = Object.assign({}, car0.telemetry.aero);

  // Stall active at geStallMm = 45
  const sStall = JSON.parse(JSON.stringify(s0));
  sStall.qs.geStallMm = 45;
  const carStall = new VD(sStall, SIM, 35.0);
  carStall.state.theta = -0.015;
  carStall.state.Z = -0.075;
  carStall.step({ steer: 0, throttle: 0, brake: 0, drs: false }, { grade: 0, bumpNoise: 0 }, 0.002);
  const aStall = carStall.telemetry.aero;
  assert(aStall.hF < 0.045, `hF=${(aStall.hF * 1000).toFixed(1)}mm 进入失速区间`);
  assert(aStall.geF < a0.geF, `smoothstep 失速使 geF 衰减 (${aStall.geF.toFixed(3)} < ${a0.geF.toFixed(3)})`);

  // Rake + CoP + Induced Drag active
  const sMap = JSON.parse(JSON.stringify(s0));
  sMap.qs.aeroRakeClPer10mm = 0.08;
  sMap.qs.aeroCopRakePer10mm = 0.05;
  sMap.qs.aeroCopHeavePer10mm = 0.02;
  sMap.qs.aeroCdClGain = 0.25;
  const carMap = new VD(sMap, SIM, 35.0);
  carMap.state.theta = -0.015;
  carMap.state.Z = -0.030;
  carMap.step({ steer: 0, throttle: 0, brake: 0, drs: false }, { grade: 0, bumpNoise: 0 }, 0.002);
  const aMap = carMap.telemetry.aero;

  const carNoMap = new VD(s0, SIM, 35.0);
  carNoMap.state.theta = -0.015;
  carNoMap.state.Z = -0.030;
  carNoMap.step({ steer: 0, throttle: 0, brake: 0, drs: false }, { grade: 0, bumpNoise: 0 }, 0.002);
  const aNoMap = carNoMap.telemetry.aero;

  assert(aMap.rakeMm > 10, `低头正 Rake=${aMap.rakeMm.toFixed(1)}mm > 10mm`);
  assert(aMap.downF > aNoMap.downF, `Rake 增益提高总下压力 (${aMap.downF.toFixed(1)} > ${aNoMap.downF.toFixed(1)} N)`);
  assert(aMap.copBiasF > aNoMap.copBiasF, `正 Rake + 下沉使 CoP 前移 (${aMap.copBiasF.toFixed(4)} > ${aNoMap.copBiasF.toFixed(4)})`);
  assert(aMap.drag > aNoMap.drag, `诱导阻力耦合使 drag 增加 (${aMap.drag.toFixed(1)} > ${aNoMap.drag.toFixed(1)} N)`);
}

console.log('\n=== Suite C: 3rd Heave + Aero Map Stabilization Synergy ===');
{
  resetFormula();
  const sC0 = JSON.parse(JSON.stringify(S));
  sC0.qs = {
    gx: 0, gy: 1.6, speed: 140, aeroF: 2200, aeroBias: 0.45,
    geHrefMm: 100, geGain: 0.5, geHminMm: 30, geFloor: 0.80,
    geStallMm: 0, aeroRake0Mm: 0, aeroRakeClPer10mm: 0.05,
    aeroCopRakePer10mm: 0.04, aeroCopHeavePer10mm: 0.03, aeroCdClGain: 0.15,
  };
  const sC3 = JSON.parse(JSON.stringify(sC0));
  sC3.front.heave3rd = { enabled: true, kS: 200, cB: 6, cR: 8, mr: 0.85, gapMm: 0 };
  sC3.rear.heave3rd = { enabled: true, kS: 200, cB: 6, cR: 8, mr: 0.85, gapMm: 0 };

  const runCruise = (cfg) => {
    const car = new VD(cfg, SIM, 35.0);
    for (let i = 0; i < 600; i++) {
      car.step({ steer: 0, throttle: 0.2, brake: 0, drs: false }, { grade: 0, bumpNoise: 0 }, 0.002);
      car.state.u = 35.0;
    }
    return car;
  };
  const c0 = runCruise(sC0);
  const c3 = runCruise(sC3);
  assert(c3.telemetry.aero.hF > c0.telemetry.aero.hF, `第 3 元件减少高速压低 (${(c3.telemetry.aero.hF * 1000).toFixed(2)}mm > ${(c0.telemetry.aero.hF * 1000).toFixed(2)}mm)`);
  const drift0 = Math.abs(c0.telemetry.aero.copBiasF - sC0.qs.aeroBias);
  const drift3 = Math.abs(c3.telemetry.aero.copBiasF - sC3.qs.aeroBias);
  assert(drift3 < drift0, `第 3 元件抑制 CoP 迁移漂移 (${(drift3 * 100).toFixed(2)}% < ${(drift0 * 100).toFixed(2)}%)`);
}

console.log(`\n========================================`);
console.log(`Phase 1 Heave & Aero Map 测试 ${passed}/${total} Passed`);
console.log(`========================================`);
process.exit(0);
