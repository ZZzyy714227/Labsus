'use strict';
/**
 * test_phase4_telemetry_tire_comp.js —— Phase 4 端到端回归测试（2026-11-25）
 *
 * 覆盖：
 *   1. 03-mechanism + 04-dynamics + 10b: 制动纵向柔顺束角 (longCompToeDegPerKN) 与侧向外倾退化 (camberCompDegPerKN)
 *   2. 14-tire-lab + 10b + 03 + 06b: 轮胎分轴配方（MF/胎压 LS/松弛 Ls/制动 μ/准静态 Cα 与载荷敏感性）
 *   3. 09-track + 25-full-report + 27-report-package + 28-ai-loop:
 *      - trackPayload() 下发 front_diff/rear_diff 与 drive_split_f
 *      - FULL_REPORT telemetrySummary（ABS 介入/不足过度转向占比/卸荷率/滑移峰值）与 compliance/tireAxles 快照
 *      - resolveObjectivesAsync + runRound 联合透传 best_chassis（弹簧/ARB/第3元件/brkF）闭环应用
 *
 * usage: node web/test/test_phase4_telemetry_tire_comp.js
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
  '25b-report-modal.js',
  '27-report-package.js',
  '28-ai-loop.js',
];

const { ctx } = loadStage(MODULES_01_11.concat(extraModules));
const S = ctx.S;
const SIM = vm.runInContext('SIM', ctx);
const ENG = vm.runInContext('ENG', ctx);
const PT = ctx.POWERTRAIN;
const TL = ctx.TIRE_LAB;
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
  delete SIM.bushCalib;
  SIM.tireCalib = null; SIM.tireCalibF = null; SIM.tireCalibR = null;
  SIM.userTire = null; SIM.userTireF = null; SIM.userTireR = null;
  ctx.rebuild();
  if (S.tireMuFromParams !== undefined) delete S.tireMuFromParams;
}

(async () => {
  const E0 = { grade: 0, bumpNoise: 0 };

  console.log('=== Suite 1: Brake Longitudinal Toe & Lateral Camber Compliance ===');
  {
    resetPreset('formula');
    const lBase = SIM.longCompToeF;
    const cBase = SIM.camberCompF;
    assert(isFinite(lBase) && Math.abs(lBase) > 1e-4, `deriveComplianceLongSteer('front') 派生非零值 (${lBase} °/kN)`);
    assert(isFinite(cBase) && cBase > 1e-4, `deriveComplianceCamber('front') 派生正外倾退化 (${cBase} °/kN)`);

    const saveBush = JSON.parse(JSON.stringify(S.front.bushings));
    for (const k of Object.keys(S.front.bushings)) {
      S.front.bushings[k] = S.front.bushings[k].map(v => v * 0.5);
    }
    const cSoft = ctx.deriveComplianceCamber('front');
    assert(cSoft > cBase * 1.4, `衬套刚度减半后外倾柔度显著上升 (${cBase} → ${cSoft} °/kN)`);
    S.front.bushings = saveBush;

    // Split-mu straight braking: positive vs negative longCompToe shifts yaw cleanly, while uniform road stays straight
    resetPreset('formula');
    S.absEnabled = false;
    S.complianceSteer = true;
    S.longCompliance = true;
    S.camberCompliance = false;
    S.front.compSteerDegPerKN = 0; S.rear.compSteerDegPerKN = 0;
    S.front.longCompToeDegPerKN = 0.9; S.rear.longCompToeDegPerKN = 0.0;
    const vdStr = new ctx.VehicleDynamics15DOF(S, SIM, 24);
    let maxAbsX = 0, maxAbsPsi = 0;
    for (let i = 0; i < 200; i++) {
      vdStr.step({ steer: 0, throttle: 0, brake: 0.75, drs: false }, E0, 0.002);
      maxAbsX = Math.max(maxAbsX, Math.abs(vdStr.state.X));
      maxAbsPsi = Math.max(maxAbsPsi, Math.abs(vdStr.state.psi));
    }
    assert(maxAbsX < 1e-6 && maxAbsPsi < 1e-6,
      `均质直道开启制动柔度保持对称零偏航 (max|X|=${maxAbsX.toExponential(2)}, max|psi|=${maxAbsPsi.toExponential(2)})`);

    const splitPath = new ctx.StraightPath(22, 'split_mu', { speedKmh: 80, repeatCount: 1, muLeft: 1.35, muRight: 0.35 });
    splitPath.splitMuSections[0].y0 = -5;
    const runSplit = (kLong) => {
      resetPreset('formula');
      S.absEnabled = false; S.complianceSteer = true; S.longCompliance = true; S.camberCompliance = false;
      S.front.compSteerDegPerKN = 0; S.rear.compSteerDegPerKN = 0;
      S.front.longCompToeDegPerKN = kLong; S.rear.longCompToeDegPerKN = 0;
      const vd = new ctx.VehicleDynamics15DOF(S, SIM, 22);
      for (let i = 0; i < 160; i++) vd.step({ steer: 0, throttle: 0, brake: 0.65, drs: false }, { grade: 0, path: splitPath, bumpNoise: 0 }, 0.002);
      return vd.state.psi;
    };
    const psiPos = runSplit(+1.2);
    const psiNeg = runSplit(-1.2);
    assert(Math.abs(psiPos - psiNeg) > 0.015,
      `对开路面制动下制动顺应束角真实影响横摆偏转 (psi(+1.2)=${(psiPos * 57.2958).toFixed(2)}° vs psi(-1.2)=${(psiNeg * 57.2958).toFixed(2)}°)`);

    // Cornering lateral camber compliance degrades outer grip & reduces cornering ay / |r|
    const runCornerCam = (kCam) => {
      resetPreset('formula');
      S.complianceSteer = true; S.longCompliance = false; S.camberCompliance = kCam > 0;
      S.front.compSteerDegPerKN = 0; S.rear.compSteerDegPerKN = 0;
      S.front.camberCompDegPerKN = kCam; S.rear.camberCompDegPerKN = kCam;
      const vd = new ctx.VehicleDynamics15DOF(S, SIM, 22);
      for (let i = 0; i < 450; i++) vd.step({ steer: 6, throttle: 0.1, brake: 0, drs: false }, E0, 0.002);
      return { ay: Math.abs(vd.telemetry.ay), r: Math.abs(vd.state.r) };
    };
    const cam0 = runCornerCam(0);
    const camSoft = runCornerCam(1.6);
    assert(camSoft.ay < cam0.ay && camSoft.r < cam0.r,
      `侧向外倾柔度退化降低有效弯心外倾推力 (ay: ${cam0.ay.toFixed(4)}g → ${camSoft.ay.toFixed(4)}g, |r|: ${cam0.r.toFixed(4)} → ${camSoft.r.toFixed(4)})`);
  }

  console.log('\n=== Suite 2: Per-Axle Staggered Tire Compounds (TireLab / 15-DOF / QS / Payload) ===');
  {
    resetPreset('formula');
    const softMF = { Fy0: 4200, FzNom: 3500, By: 16, Cy: 1.2, Ey: -0.5, LS: 0.10, Cg: 4.0, Ls: 0.30 };
    const gripMF = { Fy0: 6600, FzNom: 3500, By: 25, Cy: 1.2, Ey: -0.5, LS: 0.10, Cg: 8.0, Ls: 0.85 };

    TL.applyToState({
      front: { R: 230, W: 175, rim: 127, rimW: 126, et: 0, p: 160 },
      rear: { R: 235, W: 205, rim: 127, rimW: 148, et: 0, p: 160 },
      mf: softMF,
      mfFront: softMF,
      mfRear: gripMF,
    });
    assert(Boolean(SIM.userTireF && SIM.userTireR), 'TIRE_LAB.applyToState 写入独立前后轴 SIM.userTireF / SIM.userTireR');
    assert(SIM.userTireF.Fy0 === 4200 && SIM.userTireR.Fy0 === 6600, '前后轴独立 Fy0 数值精确隔离');

    const eng = new ctx.VehicleDynamics15DOF(S, SIM, 20);
    assert(eng.resolveTireParams('front').Fy0 === 4200 && eng.resolveTireParams('rear').Fy0 === 6600,
      'VehicleDynamics15DOF.resolveTireParams(axle) 按轴独立解析配方');
    const fyF = eng.magicFormula(2000, 0.10, 0, 1.35, 1, 'front').Fy;
    const fyR = eng.magicFormula(2000, 0.10, 0, 1.35, 1, 'rear').Fy;
    assert(Math.abs(fyR) > Math.abs(fyF) * 1.4,
      `分轴 magicFormula 后轮高抓配方侧向力显著大于前轮 (${Math.abs(fyF).toFixed(0)}N vs ${Math.abs(fyR).toFixed(0)}N)`);

    // Quasi-static US gradient shifts strongly understeer when front soft & rear grippy vs swapped
    const qsUS = ctx.solveQuasiStatic(1.2);
    TL.applyToState({
      front: { R: 230, W: 175, rim: 127, rimW: 126, et: 0, p: 160 },
      rear: { R: 235, W: 205, rim: 127, rimW: 148, et: 0, p: 160 },
      mf: gripMF,
      mfFront: gripMF,
      mfRear: softMF,
    });
    const qsOS = ctx.solveQuasiStatic(1.2);
    assert(qsUS.usGrad > qsOS.usGrad + 0.5,
      `准静态 solveQuasiStatic 正确消费分轴胎配方 (前弱后强 US=${qsUS.usGrad.toFixed(2)} vs 前强后弱 ${qsOS.usGrad.toFixed(2)} °/g)`);

    const cpStag = ctx.chassisPayload();
    assert(cpStag.front_tire && cpStag.rear_tire && cpStag.front_tire.Fy0 === 6600 && cpStag.rear_tire.Fy0 === 4200,
      'chassisPayload() 下发分轴 front_tire / rear_tire');

    TL.restoreBuiltin();
    const cpRestored = ctx.chassisPayload();
    assert(SIM.userTireF === null && SIM.userTireR === null && cpRestored.front_tire === undefined && cpRestored.rear_tire === undefined,
      'TIRE_LAB.restoreBuiltin() 彻底清空分轴轮胎覆盖，payload 保持干净');
  }

  console.log('\n=== Suite 3: Track Dual-Diff Payload, Telemetry Distribution & Coupled Optimizer Round-Trip ===');
  {
    resetPreset('gt3');
    PT.resetState();
    const specDual = Object.assign(PT.defaultSpec(), {
      drive: 'awd_fixed',
      splitFront: 0.4,
      diffF: { type: 'open', lockNm: 0, bias: 1.5, slipRefRadS: 8 },
      diffR: { type: 'lsd', lockNm: 150, bias: 2.6, slipRefRadS: 8 },
    });
    PT.setSpec(specDual);
    const tp = ctx.trackPayload();
    assert(tp.powertrain && tp.powertrain.front_diff && tp.powertrain.rear_diff,
      'trackPayload() 为 K3 下发 front_diff 与 rear_diff');
    assert(tp.powertrain.front_diff.type === 'open' && tp.powertrain.rear_diff.type === 'lsd' && tp.powertrain.drive_split_f === 0.4,
      'trackPayload() 精确映射双轴差速与驱动比例');

    const rep = await REPORT.runAll({ includeFsae: false, includeProving: true, applyPerfTiers: true });
    assert(Boolean(rep.tracks && rep.tracks.telemetrySummary), 'FULL_REPORT 产出来自 15-DOF 实跑的 telemetrySummary 分布');
    const ts = rep.tracks.telemetrySummary;
    assert(ts.samples > 100 && ts.kappaPeakNegF <= 0 && ts.understeerSharePct + ts.oversteerSharePct <= 100.01,
      `遥测统计合法 (samples=${ts.samples}, absF=${ts.absPctF}%, US/OS=${ts.understeerSharePct}/${ts.oversteerSharePct}%)`);
    assert(Boolean(rep.vehicle.compliance && rep.vehicle.front.tire && rep.vehicle.rear.tire),
      'FULL_REPORT 整车快照含 compliance 与前后轴 tire 字段');

    const pkg = PKG.build(rep);
    assert(Boolean(pkg.analysis.setup.compliance && pkg.analysis.setup.tireAxles),
      'ANALYSIS_V2.setup 包含 compliance 与 tireAxles');
    const trkSec = pkg.analysis.sections.find(s => s.id === 'tracks');
    assert(Boolean(trkSec && trkSec.metrics && trkSec.metrics.telemetrySummary),
      'ANALYSIS_V2.sections[tracks].metrics 透传 telemetrySummary 给 AI');
    assert(pkg.markdown.includes('瞬态遥测分布'), 'prompt.md 摘要表渲染瞬态遥测分布');

    // Mock backend coupled optimizer returning best_points + best_chassis (brk_f / k_s / arb / third_k)
    resetPreset('formula');
    const repF = await REPORT.runAll({ includeFsae: false, includeProving: false });
    const anaF = PKG.build(repF).analysis;
    const origFetch = ctx.fetch;
    const origOk = ENG.ok;
    const bestPtsMock = JSON.parse(JSON.stringify(S.front.hp));
    bestPtsMock.RACK[2] += 1.5;
    try {
      ENG.ok = true;
      ctx.fetch = async () => ({
        ok: true,
        json: async () => ({
          status: 'VALID',
          axis: 'front',
          ms: 15.0,
          before_metrics: { bump_steer_deg_25: 0.1 },
          after_metrics: { bump_steer_deg_25: 0.01 },
          best_points: bestPtsMock,
          best_chassis: { k_s_front: 118.0, arb_d_rear: 18.0, third_k_front: 165.0, brk_f: 0.64 },
          pareto: [],
        }),
      });
      const rr = await LOOP.runRound({
        schema: 'LABSUS_PROPOSAL_V1',
        basedOn: anaF.hash,
        changes: [],
        objectives: [{
          axis: 'front',
          boundMm: 12,
          variables: ['RACK_Z', 'k_s_front', 'arb_d_rear', 'third_k_front', 'brk_f'],
          target: { bs: 0, tlltd: 52.0 },
        }],
        rationale: 'Phase 4 耦合寻优回灌测试',
      }, anaF, {
        useBackend: true,
        runAll: async () => await REPORT.runAll({ includeFsae: false, includeProving: false }),
      });
      assert(rr.ok === true, 'runRound 后端耦合目标寻优执行成功');
      assert(Math.abs(S.front.kS - 118.0) < 1e-6 && Math.abs(S.rear.arb.d - 18.0) < 1e-6 &&
             Math.abs(S.front.heave3rd.kS - 165.0) < 1e-6 && Math.abs(S.brkF - 0.64) < 1e-6,
        `best_chassis 全字段自动转译并写入 (kS=${S.front.kS}, arbR=${S.rear.arb.d}, 3rdK=${S.front.heave3rd.kS}, brkF=${S.brkF})`);
    } finally {
      ctx.fetch = origFetch;
      ENG.ok = origOk;
      PT.setSpec(PT.defaultSpec());
    }
  }

  console.log('\n=== Suite 4: Per-Vehicle Pinning, Vehicle-Switch Isolation & Full-State Browser Persistence ===');
  {
    const store = new Map();
    const memLS = {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); },
    };
    const allModules = MODULES_01_11.concat(extraModules);

    // Session 1: switch to gt3, apply AI changes + staggered tires, and solidify gt3 preset
    const s1 = loadStage(allModules, { localStorage: memLS });
    s1.ctx.loadVehiclePreset('gt3');
    const c1 = s1.ctx.TIRE_LAB.captureFromPreset();
    c1.front.p = 205;
    c1.rear.p = 215;
    c1.mfFront = { Fy0: 5400, FzNom: 3500, By: 20, Cy: 1.2, Ey: -0.5, LS: 0.10, Cg: 6.0 };
    c1.mfRear = { Fy0: 6800, FzNom: 3500, By: 24, Cy: 1.2, Ey: -0.5, LS: 0.08, Cg: 7.0 };
    s1.ctx.TIRE_LAB.applyToState(c1);

    const apGt3 = s1.ctx.AI_LOOP.apply([
      { path: 'springs.front.kSNmm', value: 132 },
      { path: 'arb.rear.dMm', value: 22 },
      { path: 'brake.brkF', value: 0.65 },
      { path: 'aeroMap.geStallMm', value: 18 },
      { path: 'differential.front.lockNm', value: 85 },
      { path: 'damperClicks.rebound', value: 6 },
    ]);
    assert(apGt3.ok === true, 'AI_LOOP.apply 成功应用 6 项混合底盘/气动/差速/刹车变更');
    assert(store.has('labsus-active-draft-v1.gt3'), 'apply 后自动写入分车型工作草稿 labsus-active-draft-v1.gt3');

    const pinRes = s1.ctx.FULL_REPORT._ai.pinSetup('AI调校_GT3_固化基准');
    assert(pinRes && pinRes.ok && pinRes.pinned && store.has('labsus-veh-pinned-v1.gt3') && store.has('labsus-setups-v1'),
      '一键固化同时写入 gt3 车型预设覆盖 labsus-veh-pinned-v1.gt3 与方案库 labsus-setups-v1');

    // Core regression test: switch to Formula (virgin) -> check Formula is stock, NOT polluted by GT3 tires/brkF!
    s1.ctx.loadVehiclePreset('formula');
    assert(s1.ctx.S.vehicleType === 'formula' && Math.abs(s1.ctx.S.front.kS - 105) < 1e-9 &&
           Math.abs(s1.ctx.S.brkF - 0.60) < 1e-9 && Math.abs(s1.ctx.S.front.tire.R - 230) < 1e-6,
      '从已固化 gt3 切换到未调校 Formula：干净载入出厂 Formula（未被 GT3 轮胎或刹车覆盖）');

    // Switch BACK from Formula to GT3 -> GT3 MUST automatically restore the AI-tuned/solidified setup!
    s1.ctx.loadVehiclePreset('gt3');
    const sim1 = vm.runInContext('SIM', s1.ctx);
    assert(s1.ctx.S.vehicleType === 'gt3' && Math.abs(s1.ctx.S.front.kS - 132) < 1e-9 &&
           Math.abs(s1.ctx.S.rear.arb.d - 22) < 1e-9 && Math.abs(s1.ctx.S.brkF - 0.65) < 1e-9 &&
           Math.abs(s1.ctx.S.qs.geStallMm - 18) < 1e-9 && sim1.clickR === 6 &&
           s1.ctx.POWERTRAIN.spec.diffF && Math.abs(s1.ctx.POWERTRAIN.spec.diffF.lockNm - 85) < 1e-9 &&
           sim1.userTireF && Math.abs(sim1.userTireF.Fy0 - 5400) < 1e-6 &&
           sim1.userTireR && Math.abs(sim1.userTireR.Fy0 - 6800) < 1e-6,
      '切回 GT3 后完整保留 AI 调校/固化设定（弹簧/ARB/brkF/AeroMap/差速/减振/分轴胎零丢失）');

    // Also verify un-pinned AI tuning on Formula survives switching Formula -> GT3 -> Formula!
    s1.ctx.loadVehiclePreset('formula');
    s1.ctx.AI_LOOP.apply([{ path: 'springs.front.kSNmm', value: 88 }, { path: 'brake.brkF', value: 0.62 }]);
    s1.ctx.loadVehiclePreset('gt3');
    assert(Math.abs(s1.ctx.S.front.kS - 132) < 1e-9, '未固化 Formula 切回 GT3 仍展示固化后的 GT3');
    s1.ctx.loadVehiclePreset('formula');
    assert(Math.abs(s1.ctx.S.front.kS - 88) < 1e-9 && Math.abs(s1.ctx.S.brkF - 0.62) < 1e-9,
      '切到 GT3 再切回 Formula：未固化的 AI 草稿同样自动保留不被出厂预设覆盖');

    // Session 2: brand new VM session simulating F5 refresh with same localStorage
    const s2 = loadStage(allModules, { localStorage: memLS });
    assert(s2.ctx.S.vehicleType === 'formula' && Math.abs(s2.ctx.S.front.kS - 88) < 1e-9 &&
           Math.abs(s2.ctx.S.brkF - 0.62) < 1e-9,
      '页面刷新后自动回到上次所在车型（Formula）并保留其 AI 调校');
    s2.ctx.loadVehiclePreset('gt3');
    const sim2 = vm.runInContext('SIM', s2.ctx);
    assert(s2.ctx.S.vehicleType === 'gt3' && Math.abs(s2.ctx.S.front.kS - 132) < 1e-9 &&
           Math.abs(s2.ctx.S.brkF - 0.65) < 1e-9 && sim2.userTireR && Math.abs(sim2.userTireR.Fy0 - 6800) < 1e-6,
      '刷新后在新会话中切换车型，已固化的 GT3 依旧完好无损');

    // Turning off auto-draft clears temporary drafts (Formula) while preserving explicitly solidified GT3 pin!
    s2.ctx.SETUPS.setAutoDraftEnabled(false);
    assert(!store.has('labsus-active-draft-v1.formula') && store.has('labsus-veh-pinned-v1.gt3'),
      '关闭「切车/刷新自动保留」只清除临时草稿，绝不误删已显式固化的 GT3 预设');
    s2.ctx.loadVehiclePreset('formula');
    assert(Math.abs(s2.ctx.S.front.kS - 105) < 1e-9 && Math.abs(s2.ctx.S.brkF - 0.60) < 1e-9,
      '关闭自动草稿后，未固化的 Formula 回到出厂默认');
    s2.ctx.loadVehiclePreset('gt3');
    assert(Math.abs(s2.ctx.S.front.kS - 132) < 1e-9 && Math.abs(s2.ctx.S.brkF - 0.65) < 1e-9,
      '即使关闭自动草稿，已固化的 GT3 依然保持固化调校');

    // Explicit factory reset clears ONLY target vehicle back to stock
    s2.ctx.loadVehiclePreset('gt3', { factory: true });
    assert(s2.ctx.S.vehicleType === 'gt3' && Math.abs(s2.ctx.S.front.kS - 120) < 1e-9 &&
           Math.abs(s2.ctx.S.brkF - 0.60) < 1e-9 && !store.has('labsus-veh-pinned-v1.gt3'),
      '点击「恢复此车出厂」显式解除固化后，GT3 干净恢复出厂默认');
  }

  console.log(`\nPhase 4 Tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
