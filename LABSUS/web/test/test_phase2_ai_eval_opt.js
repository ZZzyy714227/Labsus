'use strict';
/**
 * test_phase2_ai_eval_opt.js —— Phase 2 端到端回归测试（2026-11-25）
 *
 * 覆盖：
 *   1. 10-eval.js: getEvalBenchmarks(vehicleType) 车型自适应 KPI 目标带（formula / gt3 / gt3_sport / baja）
 *   2. 25-full-report.js + 27-report-package.js + 28-ai-loop.js:
 *      - perfTiers.applied / heave3rd / aeroMap / differential 快照采集
 *      - 扩展白名单 (brake.*, heave3rd.*, aeroMap.*, differential.*)
 *      - direct 架构禁启用 heave3rd.*.enabled=true 护栏
 *      - AI_LOOP.resolveObjectives() 目标反求硬点并纳入 runRound 闭环
 *   3. 21-car-capability.js: brkF / heave3rd / aeroMap 修改触发 cfgKey 缓存失效
 *   4. 06b-engine-client.js: presetBushings kr_unit="deg"、rotational_compliance、engineOptimize 请求载荷
 *
 * usage: node web/test/test_phase2_ai_eval_opt.js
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
const ENG = vm.runInContext('ENG', ctx);
const PKG = ctx.REPORT_PACKAGE;
const LOOP = ctx.AI_LOOP;
const CAP = ctx.CAR_CAPABILITY;
const REPORT = ctx.FULL_REPORT;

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
}

(async () => {
  console.log('=== Suite 1: Vehicle-Adaptive Evaluation Benchmarks ===');
  {
    const bmFormula = ctx.getEvalBenchmarks('formula');
    const bmGt3 = ctx.getEvalBenchmarks('gt3');
    const bmSport = ctx.getEvalBenchmarks('gt3_sport');
    const bmBaja = ctx.getEvalBenchmarks('baja');

    assert(bmFormula.rideFreqF.target === '3.0 ~ 5.0 Hz', 'formula 默认保持 3.0~5.0 Hz 目标带');
    assert(bmGt3.rideFreqF.target === '1.8 ~ 3.2 Hz', 'gt3 自适应到 1.8~3.2 Hz 目标带');
    assert(bmSport.rideFreqF.target === '1.5 ~ 2.8 Hz', 'gt3_sport 自适应到 1.5~2.8 Hz 目标带');
    assert(bmBaja.rideFreqF.target === '2.0 ~ 3.2 Hz', 'baja 自适应到 2.0~3.2 Hz 目标带');
    assert(bmBaja.rcHeightF.target === '60 ~ 140 mm', 'baja 前侧倾中心目标带适配长行程 (60~140 mm)');

    resetPreset('gt3');
    const evGt3 = ctx.calculateEvaluationData();
    const rfGt3 = evGt3 && evGt3.metrics && evGt3.metrics.rideFreqF ? evGt3.metrics.rideFreqF.val : null;
    assert(rfGt3 !== null && bmGt3.rideFreqF.eval(rfGt3) === 'good', `gt3 前偏频 (${rfGt3 && rfGt3.toFixed(2)} Hz) 在 GT3 目标带评为 good`);
    assert(bmFormula.rideFreqF.eval(rfGt3) !== 'good', '若套用 formula 标尺则会误判 GT3 偏频');

    resetPreset('baja');
    const evBaja = ctx.calculateEvaluationData();
    const rfBaja = evBaja && evBaja.metrics && evBaja.metrics.rideFreqF ? evBaja.metrics.rideFreqF.val : null;
    assert(rfBaja !== null && bmBaja.rideFreqF.eval(rfBaja) === 'good', `baja 前偏频 (${rfBaja && rfBaja.toFixed(2)} Hz) 在 Baja 目标带评为 good`);
  }

  console.log('\n=== Suite 2: Snapshot, Expanded AI Whitelist, Direct Guard & Objective Solver ===');
  {
    resetPreset('formula');
    if (ctx.POWERTRAIN && !ctx.POWERTRAIN.spec) ctx.POWERTRAIN.init();
    const rep = await REPORT.runAll({ includeFsae: false, includeProving: false, applyPerfTiers: true });
    assert(rep && rep.vehicle && rep.vehicle.perfTiers && rep.vehicle.perfTiers.applied === true, 'applyPerfTiers: true 同步并标记 perfTiers.applied=true');
    assert(Boolean(rep.vehicle.front && rep.vehicle.front.heave3rd), '全量报告快照含 front.heave3rd');
    assert(Boolean(rep.vehicle.aeroMap), '全量报告快照含 aeroMap');

    const pkg = PKG.build(rep);
    const analysis = pkg.analysis;
    assert(analysis.setup.arch && analysis.setup.arch.front === 'pushrod', 'ANALYSIS_V2.setup 记录轴悬架架构');
    assert(analysis.setup.brake && typeof analysis.setup.brake.brkF === 'number', 'ANALYSIS_V2.setup 记录 brake.brkF');
    assert(Boolean(analysis.setup.aeroMap && analysis.setup.heave3rd && analysis.setup.differential), 'ANALYSIS_V2.setup 包含 aeroMap / heave3rd / differential');
    assert(['brake.*', 'heave3rd.*', 'aeroMap.*', 'differential.*'].every(p => analysis.editable.indexOf(p) >= 0), '白名单包含 4 类扩展前缀');
    assert(analysis.editable.indexOf('tireTier') < 0 && analysis.editable.indexOf('powerTier') < 0, '档位仍禁止出现在白名单内');

    const snap0 = LOOP.snapshot();
    const propExt = {
      schema: 'LABSUS_PROPOSAL_V1',
      basedOn: analysis.hash,
      changes: [
        { path: 'brake.brkF', value: 0.64 },
        { path: 'heave3rd.front.enabled', value: true },
        { path: 'heave3rd.front.kSNmm', value: 175 },
        { path: 'aeroMap.aeroF', value: 1850 },
        { path: 'aeroMap.geStallMm', value: 26 },
        { path: 'differential.type', value: 'lsd' },
        { path: 'differential.lockNm', value: 75 },
      ],
      rationale: 'Phase 2 扩展参数联调测试',
    };
    const vExt = LOOP.validate(propExt, analysis);
    assert(vExt.ok === true && vExt.accepted.length === 7, `扩展白名单 7 项全部通过校验 (errors=${vExt.errors.join(';')})`);
    const apExt = LOOP.apply(vExt.accepted);
    assert(apExt.ok === true, '扩展参数原子应用成功');
    assert(S.brkF === 0.64 && S.front.heave3rd.enabled === true && S.front.heave3rd.kS === 175, 'brake 与 heave3rd 已真实写入 S');
    assert(S.qs.aeroF === 1850 && S.qs.geStallMm === 26, 'aeroMap 已真实写入 S.qs');
    assert(ctx.POWERTRAIN.spec.diff.type === 'lsd' && ctx.POWERTRAIN.spec.diff.lockNm === 75, 'differential 已真实写入 POWERTRAIN.spec.diff');
    LOOP.restore(snap0);
    assert(S.front.heave3rd.enabled === false && S.brkF === snap0.S.brkF && ctx.POWERTRAIN.spec.diff.lockNm === snap0.PT_DIFF.diff.lockNm, 'restore() 原子恢复 S / POWERTRAIN.spec.diff');

    // Architecture direct guard
    resetPreset('baja');
    const repBaja = await REPORT.runAll({ includeFsae: false, includeProving: false });
    const anaBaja = PKG.build(repBaja).analysis;
    const vDirect = LOOP.validate({
      schema: 'LABSUS_PROPOSAL_V1',
      basedOn: anaBaja.hash,
      changes: [{ path: 'heave3rd.front.enabled', value: true }],
    }, anaBaja);
    assert(vDirect.ok === false && vDirect.rejected[0].error.indexOf('direct') >= 0, 'direct 直推架构 AI 提案启用 heave3rd 被 validate() 拒绝');
    assert(LOOP.writePath('heave3rd.front.enabled', true).ok === false, 'writePath 同样拒绝 direct 启用 heave3rd');

    // Objective solver -> hardpoint deltas & runRound
    resetPreset('formula');
    const anaF = PKG.build(await REPORT.runAll({ includeFsae: false, includeProving: false })).analysis;
    const ubjBefore = S.front.hp.UBJ.slice();
    const objProp = {
      schema: 'LABSUS_PROPOSAL_V1',
      basedOn: anaF.hash,
      changes: [{ path: 'brake.brkF', value: 0.63 }],
      objectives: [{ axis: 'front', boundMm: 10, target: { bs: 0, rcH: 38, cg: -0.9 } }],
      rationale: 'AI 目标驱动硬点 + 制动配平',
    };
    const resObj = LOOP.resolveObjectives(objProp);
    assert(resObj.ok === true && resObj.changesGenerated.length > 0, `resolveObjectives() 从目标生成 ${resObj.changesGenerated.length} 条硬点改变量`);
    assert(Math.abs(S.front.hp.UBJ[2] - ubjBefore[2]) < 1e-6, 'resolveObjectives() 仅生成改动，调用结束后干净还原 S');
    const rr = await LOOP.runRound(objProp, anaF, {
      runAll: async () => await REPORT.runAll({ includeFsae: false, includeProving: false }),
    });
    assert(rr.ok === true && S.brkF === 0.63, 'runRound 支持 objectives 闭环：先寻优后原子应用并复跑');
  }

  console.log('\n=== Suite 3: CAR_CAPABILITY Cache Invalidation (brkF / heave3rd / aeroMap) ===');
  {
    resetPreset('formula');
    const c1 = CAP.measure();
    const fp1 = CAP.forPath();
    S.brkF = 0.42;
    const c2 = CAP.measure();
    assert(c2 !== c1 && Math.abs(c2.brk0 - c1.brk0) > 0.1, `修改 brkF 后车能力表制动峰值立即重算 (${c1.brk0.toFixed(2)} → ${c2.brk0.toFixed(2)} m/s²)`);

    S.brkF = 0.60;
    S.front.heave3rd.enabled = true;
    S.front.heave3rd.kS = 220;
    const cH = CAP.measure();
    assert(cH !== c2, '修改 heave3rd 后 cfgKey 失效并重算能力表');

    S.qs.aeroF = 2800;
    S.qs.geStallMm = 28;
    S.qs.aeroRakeClPer10mm = 0.45;
    S.qs.aeroCdClGain = 0.3;
    const c3 = CAP.measure();
    const fp3 = CAP.forPath();
    assert(c3 !== cH && fp3.lateral(60) > fp1.lateral(60), `修改 aeroMap 后高速极限重算无陈旧缓存 (60m/s lat: ${fp1.lateral(60).toFixed(2)} → ${fp3.lateral(60).toFixed(2)} m/s²)`);
  }

  console.log('\n=== Suite 4: Engine Client Phase 2 Payloads (kr_unit, rotational_compliance, engineOptimize) ===');
  {
    resetPreset('formula');
    S.axis = 'front';
    const pb = ctx.presetBushings();
    assert(Array.isArray(pb) && pb.length > 0 && pb.every(b => b.kr_unit === 'deg'), 'presetBushings() 明确声明 kr_unit="deg"');

    ENG.useBush = true;
    const pl = ctx.enginePayload();
    assert(pl.rotational_compliance === true && Array.isArray(pl.bushings) && pl.bushings.every(b => b.kr_unit === 'deg'),
      'ENG.useBush=true 时 enginePayload 传递 rotational_compliance=true 与 kr_unit="deg"');
    ENG.useBush = false;
    assert(ctx.enginePayload().rotational_compliance === false, 'ENG.useBush=false 时 rotational_compliance=false');

    const origFetch = ctx.fetch;
    const origOk = ENG.ok;
    let capturedUrl = null;
    let capturedBody = null;
    try {
      ENG.ok = true;
      ctx.fetch = async (url, init) => {
        capturedUrl = url;
        capturedBody = JSON.parse(init.body);
        return {
          ok: true,
          json: async () => ({
            status: 'VALID',
            axis: 'front',
            ms: 12.3,
            before_metrics: { bump_steer_deg_25: 0.12 },
            after_metrics: { bump_steer_deg_25: 0.01 },
            best_points: S.front.hp,
            pareto: [],
          }),
        };
      };
      const optRes = await ctx.engineOptimize({
        axis: 'front',
        boundMm: 12,
        includeVehicle: true,
        targets: { bump_steer_deg_25: 0, rc_h_mm: 35, camber_gain_deg_25: -0.9 },
      });
      assert(optRes.status === 'VALID', 'engineOptimize 正确解析响应');
      assert(String(capturedUrl).endsWith('/api/v3/chassis/optimize'), 'engineOptimize 请求路径为 /api/v3/chassis/optimize');
      assert(capturedBody && capturedBody.arch === 'pushrod' && capturedBody.bound_mm === 12 && capturedBody.vehicle !== null && capturedBody.targets.rc_h_mm === 35,
        'engineOptimize 发送完整的轴向硬点/车辆/多目标载荷');
    } finally {
      ctx.fetch = origFetch;
      ENG.ok = origOk;
    }
  }

  console.log(`\nPhase 2 Tests: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
