'use strict';
/**
 * test_phase3_physics_fidelity.js —— Phase 3 物理仿真真实度回归测试（2026-11-25）
 *
 * 覆盖：
 *   1. 10b-vehicle-core.js + 11b/11f: S.brkF 真实接入 15-DOF 默认制动力分配（不被非激活舞台或 bbias:58 劫持）
 *   2. 10b-vehicle-core.js: comp_steer 读取轮胎局部侧向力 Fy_t，消除直行制动串扰并验证前后轴柔顺转向独立生效
 *   3. 10b-vehicle-core.js: SVIC Anti-Dive/Anti-Squat + FVIC 对称 RC 顶升（geomReaction）
 *   4. 10b-vehicle-core.js + 02-presets.js + 23-long-bench.js: 4 通道独立电子 ABS 与台架旁路
 *   5. 16c-perf-tiers.js + 16/25/27/28: PERF.apply() 统一 K1 μ 口径；前后独立差速器 diffF/diffR 全链路闭环
 *
 * usage: node web/test/test_phase3_physics_fidelity.js
 */

const vm = require('vm');
const { loadStage, MODULES_01_11 } = require('./_stage_harness.js');

const extraModules = [
  '14-tire-lab.js',
  '16-powertrain.js',
  '16b-powertrain-ui.js',
  '16c-perf-tiers.js',
  '17-damper4q.js',
  '18-ride-bench.js',
  '20-lat-bench.js',
  '21-car-capability.js',
  '22-optimizer.js',
  '23-long-bench.js',
  '26-report-charts.js',
  '25-full-report.js',
  '27-report-package.js',
  '28-ai-loop.js',
];

const { ctx } = loadStage(MODULES_01_11.concat(extraModules));
const S = ctx.S;
const SIM = vm.runInContext('SIM', ctx);
const PT = ctx.POWERTRAIN;
const PERF = ctx.PERF;
const BENCH = ctx.LONG_BENCH;
const REPORT = ctx.FULL_REPORT;
const PKG = ctx.REPORT_PACKAGE;
const LOOP = ctx.AI_LOOP;

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) {
    console.log('[PASS] ' + msg);
    passed++;
  } else {
    console.error('[FAIL] ' + msg);
    failed++;
  }
}

function resetPreset(name) {
  ctx.loadVehiclePreset(name);
  SIM.FR = ctx.buildMech('front', 1);
  SIM.FL = ctx.buildMech('front', -1);
  SIM.RR = ctx.buildMech('rear', 1);
  SIM.RL = ctx.buildMech('rear', -1);
  ctx.rebuild();
  if (S.tireMuFromParams !== undefined) delete S.tireMuFromParams;
}

function runSteps(vd, ctrlFn, env, n, dt) {
  let maxAbsX = 0;
  let maxAbsPsi = 0;
  let maxAbsTheta = 0;
  let maxAbsBeta = 0;
  let minKappaF = 0;
  let minKappaR = 0;
  let absFSeen = false;
  let absRSeen = false;
  for (let i = 0; i < n; i++) {
    const ctrl = typeof ctrlFn === 'function' ? ctrlFn(i, vd) : ctrlFn;
    vd.step(ctrl, env, dt);
    const kF = 0.5 * (vd.telemetry.kappa.FL + vd.telemetry.kappa.FR);
    const kR = 0.5 * (vd.telemetry.kappa.RL + vd.telemetry.kappa.RR);
    if (kF < minKappaF) minKappaF = kF;
    if (kR < minKappaR) minKappaR = kR;
    if (Math.abs(vd.state.X) > maxAbsX) maxAbsX = Math.abs(vd.state.X);
    if (Math.abs(vd.state.psi) > maxAbsPsi) maxAbsPsi = Math.abs(vd.state.psi);
    if (Math.abs(vd.state.theta) > maxAbsTheta) maxAbsTheta = Math.abs(vd.state.theta);
    const beta = Math.abs(Math.atan2(vd.state.v, Math.max(1.0, Math.abs(vd.state.u))));
    if (beta > maxAbsBeta) maxAbsBeta = beta;
    if (vd.telemetry.absActive.FL || vd.telemetry.absActive.FR) absFSeen = true;
    if (vd.telemetry.absActive.RL || vd.telemetry.absActive.RR) absRSeen = true;
  }
  return { maxAbsX, maxAbsPsi, maxAbsTheta, maxAbsBeta, minKappaF, minKappaR, absFSeen, absRSeen };
}

(async () => {
  const E0 = { grade: 0, bumpNoise: 0 };

  console.log('=== Suite 1: S.brkF Wiring in 15-DOF ===');
  {
    resetPreset('formula');
    S.absEnabled = false;
    S.brkF = 0.48;
    const vdRear = new ctx.VehicleDynamics15DOF(S, SIM, 24);
    const rRear = runSteps(vdRear, { steer: 0, throttle: 0, brake: 0.72, drs: false }, E0, 200, 0.002);

    resetPreset('formula');
    S.absEnabled = false;
    S.brkF = 0.78;
    const vdFront = new ctx.VehicleDynamics15DOF(S, SIM, 24);
    const rFront = runSteps(vdFront, { steer: 0, throttle: 0, brake: 0.72, drs: false }, E0, 200, 0.002);

    assert(Math.abs(rRear.minKappaR) > Math.abs(rRear.minKappaF),
      `S.brkF=0.48 时后轮纵向滑移更大 (|kR|=${Math.abs(rRear.minKappaR).toFixed(3)} > |kF|=${Math.abs(rRear.minKappaF).toFixed(3)})`);
    assert(Math.abs(rFront.minKappaF) > Math.abs(rFront.minKappaR),
      `S.brkF=0.78 时前轮纵向滑移更大 (|kF|=${Math.abs(rFront.minKappaF).toFixed(3)} > |kR|=${Math.abs(rFront.minKappaR).toFixed(3)})`);
  }

  console.log('\n=== Suite 2: comp_steer Reads Tire Local Fy_t (No Straight-Brake Crosstalk) ===');
  {
    resetPreset('formula');
    S.absEnabled = false;
    S.complianceSteer = false;
    const vdOff = new ctx.VehicleDynamics15DOF(S, SIM, 25);
    runSteps(vdOff, { steer: 0, throttle: 0, brake: 0.9, drs: false }, E0, 250, 0.002);

    resetPreset('formula');
    S.absEnabled = false;
    S.complianceSteer = true;
    S.longCompliance = false;
    S.camberCompliance = false;
    S.front.compSteerDegPerKN = 0.8;
    S.rear.compSteerDegPerKN = 0.8;
    const vdOn = new ctx.VehicleDynamics15DOF(S, SIM, 25);
    const rStraight = runSteps(vdOn, { steer: 0, throttle: 0, brake: 0.9, drs: false }, E0, 250, 0.002);

    assert(rStraight.maxAbsX < 1e-6 && rStraight.maxAbsPsi < 1e-6 && Math.abs(vdOn.state.r) < 1e-6,
      `直行重刹开启 comp_steer 无虚幻横向偏航 (max|X|=${rStraight.maxAbsX.toExponential(2)}, max|psi|=${rStraight.maxAbsPsi.toExponential(2)})`);
    assert(Math.abs(vdOn.state.u - vdOff.state.u) < 5e-3,
      `直行纯制动无侧向串扰，车速与关闭 comp_steer 一致仅含静态外倾对称前束微差 (du=${Math.abs(vdOn.state.u - vdOff.state.u).toExponential(2)})`);

    // Cornering check: rear compliance steer changes yaw response vs front-only
    resetPreset('formula');
    S.complianceSteer = true;
    S.front.compSteerDegPerKN = 0.8;
    S.rear.compSteerDegPerKN = 0.0;
    const vdFOnly = new ctx.VehicleDynamics15DOF(S, SIM, 18);
    runSteps(vdFOnly, { steer: 6, throttle: 0.12, brake: 0, drs: false }, E0, 500, 0.002);

    resetPreset('formula');
    S.complianceSteer = true;
    S.front.compSteerDegPerKN = 0.8;
    S.rear.compSteerDegPerKN = 0.8;
    const vdBoth = new ctx.VehicleDynamics15DOF(S, SIM, 18);
    runSteps(vdBoth, { steer: 6, throttle: 0.12, brake: 0, drs: false }, E0, 500, 0.002);

    assert(Math.abs(vdFOnly.state.r - vdBoth.state.r) > 0.005,
      `稳态过弯时前/后轴侧向柔顺转向独立作用于横摆 (r_Fonly=${vdFOnly.state.r.toFixed(4)}, r_Both=${vdBoth.state.r.toFixed(4)})`);
  }

  console.log('\n=== Suite 3: SVIC Anti-Dive & FVIC RC Heave Jacking (geomReaction) ===');
  {
    resetPreset('formula');
    S.absEnabled = false;
    S.geomReaction = false;
    const vdNoGeom = new ctx.VehicleDynamics15DOF(S, SIM, 26);
    const rNoGeom = runSteps(vdNoGeom, { steer: 0, throttle: 0, brake: 0.75, drs: false }, E0, 220, 0.002);

    resetPreset('formula');
    S.absEnabled = false;
    S.geomReaction = true;
    const vdGeom = new ctx.VehicleDynamics15DOF(S, SIM, 26);
    const rGeom = runSteps(vdGeom, { steer: 0, throttle: 0, brake: 0.75, drs: false }, E0, 220, 0.002);

    const dFzNo = (vdNoGeom.telemetry.Fz.FL + vdNoGeom.telemetry.Fz.FR) - (vdNoGeom.telemetry.Fz.RL + vdNoGeom.telemetry.Fz.RR);
    const dFzYes = (vdGeom.telemetry.Fz.FL + vdGeom.telemetry.Fz.FR) - (vdGeom.telemetry.Fz.RL + vdGeom.telemetry.Fz.RR);
    const relTransferDiff = Math.abs(dFzYes - dFzNo) / Math.max(1, Math.abs(dFzNo));

    assert(rGeom.maxAbsTheta < rNoGeom.maxAbsTheta,
      `geomReaction=true 激活 SVIC 抗点头减小制动俯仰 (|theta|: ${(rNoGeom.maxAbsTheta * 57.2958).toFixed(3)}° → ${(rGeom.maxAbsTheta * 57.2958).toFixed(3)}°)`);
    assert(relTransferDiff < 0.05,
      `抗点头反力不破坏刚体纵移守恒 (ΔFz 相对差 ${(relTransferDiff * 100).toFixed(2)}% < 5%)`);

    // Baja cornering RC heave jacking (+Z up => higher RC should lift sprung body more)
    resetPreset('baja');
    S.geomReaction = false;
    const vdBajaOff = new ctx.VehicleDynamics15DOF(S, SIM, 15);
    runSteps(vdBajaOff, { steer: 10, throttle: 0.15, brake: 0, drs: false }, E0, 450, 0.002);

    resetPreset('baja');
    S.geomReaction = true;
    const vdBajaOn = new ctx.VehicleDynamics15DOF(S, SIM, 15);
    runSteps(vdBajaOn, { steer: 10, throttle: 0.15, brake: 0, drs: false }, E0, 450, 0.002);

    assert(vdBajaOn.state.Z > vdBajaOff.state.Z + 1e-4,
      `baja 过弯时 FVIC 侧倾中心顶升抬高车身 Z (Z_off=${(vdBajaOff.state.Z * 1000).toFixed(2)}mm → Z_on=${(vdBajaOn.state.Z * 1000).toFixed(2)}mm)`);
  }

  console.log('\n=== Suite 4: 4-Channel Electronic ABS & Mechanical Bench Bypass ===');
  {
    resetPreset('gt3');
    assert(S.absEnabled === true, 'gt3 预设默认启用 absEnabled=true');
    resetPreset('gt3_sport');
    assert(S.absEnabled === true, 'gt3_sport 预设默认启用 absEnabled=true');
    resetPreset('formula');
    assert(S.absEnabled === false, 'formula 预设默认关闭 absEnabled=false');

    // Compare gt3 trail-braking stability with ABS off vs on under front-biased lockup (brkF=0.78)
    resetPreset('gt3');
    S.brkF = 0.78;
    S.absEnabled = false;
    const vdAbsOff = new ctx.VehicleDynamics15DOF(S, SIM, 32);
    const rAbsOff = runSteps(vdAbsOff, { steer: 5, throttle: 0, brake: 0.98, drs: false }, E0, 450, 0.002);

    resetPreset('gt3');
    S.brkF = 0.78;
    S.absEnabled = true;
    const vdAbsOn = new ctx.VehicleDynamics15DOF(S, SIM, 32);
    const rAbsOn = runSteps(vdAbsOn, { steer: 5, throttle: 0, brake: 0.98, drs: false }, E0, 450, 0.002);

    assert(rAbsOn.absFSeen || rAbsOn.absRSeen, '重刹循迹制动时 4 通道 ABS 触发标志置位');
    assert(Math.abs(rAbsOn.minKappaF) < 0.35 && Math.abs(rAbsOn.minKappaR) < 0.35,
      `ABS 调制把前/后轮滑移率钳在抱死线下 (minKappaF=${rAbsOn.minKappaF.toFixed(3)}, minKappaR=${rAbsOn.minKappaR.toFixed(3)})`);
    assert(Math.abs(rAbsOff.minKappaF) > 0.5 || Math.abs(rAbsOff.minKappaR) > 0.5,
      `关闭 ABS 时同工况确实进入深度抱死 (minKappaF=${rAbsOff.minKappaF.toFixed(3)}, minKappaR=${rAbsOff.minKappaR.toFixed(3)})`);
    assert(Math.abs(vdAbsOn.state.psi) > Math.abs(vdAbsOff.state.psi) * 1.5 && rAbsOn.maxAbsBeta > 0.002,
      `ABS 防止前轮抱死推头，重刹循迹保留转向能力 (|psi|: ${(Math.abs(vdAbsOff.state.psi) * 57.2958).toFixed(2)}° → ${(Math.abs(vdAbsOn.state.psi) * 57.2958).toFixed(2)}°)`);

    // Mechanical lockup bias sweep must bypass ABS by default even on gt3
    resetPreset('gt3');
    const swGt3 = BENCH.brakeBiasSweep({ vStartKmh: 100, pedal: 0.95, biases: [0.46, 0.62, 0.78] });
    assert(swGt3.points.some(p => p.lockupFront || p.lockupRear),
      'LONG_BENCH.brakeBiasSweep 默认旁路 ABS，在 gt3 上仍能检出纯机械极限抱死点');
  }

  console.log('\n=== Suite 5: PERF.apply() Tire μ Unification & Dual-Axle diffF/diffR ===');
  {
    resetPreset('formula');
    PERF.apply('T5', 'P5');
    assert(S.tireMuFromParams === true, 'PERF.apply() 自动开启 S.tireMuFromParams=true 统一 K1/K2/K3 μ 口径');

    const vdMuOn = new ctx.VehicleDynamics15DOF(S, SIM, 22);
    runSteps(vdMuOn, { steer: 8, throttle: 0.1, brake: 0, drs: false }, E0, 350, 0.002);

    S.tireMuFromParams = false;
    const vdMuOff = new ctx.VehicleDynamics15DOF(S, SIM, 22);
    runSteps(vdMuOff, { steer: 8, throttle: 0.1, brake: 0, drs: false }, E0, 350, 0.002);

    assert(Math.abs(vdMuOn.telemetry.ay) > Math.abs(vdMuOff.telemetry.ay) * 1.05,
      `T5 激活 tireMuFromParams=true 后侧向极限显著高于未统一口径 (${Math.abs(vdMuOff.telemetry.ay).toFixed(3)}g → ${Math.abs(vdMuOn.telemetry.ay).toFixed(3)}g)`);

    // Dual-axle independent differential: front open + rear LSD
    resetPreset('formula');
    PT.resetState();
    const specDual = Object.assign(PT.defaultSpec(), {
      drive: 'awd_fixed',
      splitFront: 0.4,
      diffF: { type: 'open', lockNm: 0, bias: 2.0 },
      diffR: { type: 'lsd', lockNm: 140, bias: 2.5, slipRefRadS: 8 },
    });
    const setRes = PT.setSpec(specDual);
    assert(setRes.ok === true, 'POWERTRAIN.setSpec 校验并接受独立 diffF/diffR');

    const ptStep = PT.step(0.01, { throttle: 0.85, brake: 0 }, { FL: 40, FR: 56, RL: 40, RR: 56 });
    assert(Array.isArray(ptStep.tWheel) && ptStep.tWheel.length === 4, 'AWD 独立前后差速器产出 4 轮独立扭矩 tWheel');
    assert(Math.abs(ptStep.tWheel[0] - ptStep.tWheel[1]) < 1e-6,
      `前轴 open 差速保持左右对称 (FL=${ptStep.tWheel[0].toFixed(2)}, FR=${ptStep.tWheel[1].toFixed(2)})`);
    assert(ptStep.tWheel[2] > ptStep.tWheel[3] + 5,
      `后轴 LSD 向慢轮 RL 锁止转移扭矩 (RL=${ptStep.tWheel[2].toFixed(2)} > RR=${ptStep.tWheel[3].toFixed(2)})`);

    // Report snapshot + AI whitelist + snapshot/restore round-trip
    const rep = await REPORT.runAll({ includeFsae: false, includeProving: false });
    assert(Boolean(rep.vehicle.powertrain && rep.vehicle.powertrain.diffF && rep.vehicle.powertrain.diffR),
      'FULL_REPORT 快照含 powertrain.diffF 与 diffR');
    const ana = PKG.build(rep).analysis;
    assert(Boolean(ana.setup.differential && ana.setup.differential.front && ana.setup.differential.rear),
      'ANALYSIS_V2.setup 包含 differential.front 与 differential.rear');

    const snap = LOOP.snapshot();
    const propDual = {
      schema: 'LABSUS_PROPOSAL_V1',
      basedOn: ana.hash,
      changes: [
        { path: 'differential.front.type', value: 'open' },
        { path: 'differential.rear.type', value: 'lsd' },
        { path: 'differential.rear.lockNm', value: 185 },
        { path: 'differential.rear.bias', value: 2.8 },
      ],
      rationale: 'Phase 3 前后独立差速闭环验证',
    };
    const vDual = LOOP.validate(propDual, ana);
    assert(vDual.ok === true && vDual.accepted.length === 4,
      `AI 白名单校验通过 differential.front/rear 4 项 (${vDual.errors.join(';')})`);
    assert(LOOP.apply(vDual.accepted).ok === true, 'AI 提案原子写入 diffF/diffR');
    assert(PT.spec.diffR.lockNm === 185 && PT.spec.diffR.bias === 2.8 && PT.spec.diffF.type === 'open',
      'POWERTRAIN.spec.diffF / diffR 数值正确生效');
    LOOP.restore(snap);
    assert(PT.spec.diffR.lockNm === 140 && PT.spec.diffR.bias === 2.5,
      'AI_LOOP.restore() 原子回滚 diffF 与 diffR');
    PT.setSpec(PT.defaultSpec());
  }

  console.log(`\nPhase 3 Tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
