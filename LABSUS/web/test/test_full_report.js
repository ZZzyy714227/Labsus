'use strict';
/* ============================================================================
 * LABSUS · web/test/test_full_report.js
 * 一键全量分析与终极数据报告集成测试
 * usage: node web/test/test_full_report.js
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
  '16-powertrain.js',
  '16b-powertrain-ui.js',
  '16c-perf-tiers.js',
  '18-ride-bench.js',
  '19-compare.js',
  '20-lat-bench.js',
  '21-car-capability.js',
  '22-optimizer.js',
  '23-long-bench.js',
  '24-fsae-arena.js',
  '24b-fsae-stage.js',
  '26-report-charts.js',
  '25-full-report.js',
  '25b-report-modal.js',
  '27-report-package.js',
  '28-ai-loop.js'
]);

(async () => {
  console.log('=== 1. HTML Entry Points & Export Contract ===');
  for (const fn of ['dwb-pro-v4.html']) {
    const src = fs.readFileSync(path.join(__dirname, '..', fn), 'utf8');
    assert(src.includes('id="fullReportBtn"'), `${fn} contains #fullReportBtn`);
    assert(src.includes('js/25-full-report.js'), `${fn} loads js/25-full-report.js`);
  }
  assert(ctx.FULL_REPORT && typeof ctx.FULL_REPORT.runAll === 'function', 'FULL_REPORT.runAll exported');

  console.log('\n=== 2. Run Full Analysis Suite (Formula SAE) ===');
  ctx.loadVehiclePreset('formula');
  if (ctx.PERF && typeof ctx.PERF.apply === 'function') ctx.PERF.apply();
  ctx.rebuild();
  const rep = await ctx.FULL_REPORT.runAll({ includeFsae: true, includeFsc: false, includeProving: true, includeShanghaiLap: false });

  assert(rep && rep.schema === 'LABSUS_ULTIMATE_REPORT_V1', 'Report schema valid');
  assert(rep.vehicle && rep.vehicle.vehicleType === 'formula', 'Vehicle snapshot matches formula');
  assert(rep.staticKC && rep.staticKC.kpis.length === 21, `Static K&C collected 21 KPIs (got ${rep.staticKC && rep.staticKC.kpis.length})`);
  assert(rep.ride && rep.ride.step && rep.ride.sweep && rep.ride.randomIsoC60kmh, 'Ride bench metrics complete');
  assert(rep.lateral && rep.lateral.skidpadLimit && isFinite(rep.lateral.rollGradientDegPerG), 'Lateral bench metrics complete');
  assert(rep.longitudinal && rep.longitudinal.brake100kmh && rep.longitudinal.brakeBiasSweep, 'Longitudinal bench & bias sweep complete');
  assert(rep.capability && isFinite(rep.capability.ayMaxG) && rep.capability.ayMaxG > 0.8, `Capability ayMaxG valid (${rep.capability && rep.capability.ayMaxG.toFixed(2)}g)`);
  assert(rep.fsae && rep.fsae.accel && rep.fsae.skidpad && rep.fsae.autocrossFsg, 'FSAE 3-event results collected');
  assert(rep.fsae.total275 > 100, `FSAE total score realistic (${rep.fsae.total275.toFixed(1)}/275)`);
  assert(rep.tracks && rep.tracks.provingGround.length === 3 && rep.tracks.shanghaiEnvelope.theoreticalLapSec > 60, 'Proving ground + Shanghai envelope collected');
  assert(Array.isArray(rep.insights) && rep.insights.length >= 4, `Engineering insights generated (${rep.insights.length})`);
  assert(typeof rep.markdown === 'string' && rep.markdown.includes('## 🤖 给 AI 工程助手的提示词') && rep.markdown.length > 1500, `AI Markdown report generated (${rep.markdown.length} chars)`);

  const _cs = (x) => (x && Array.isArray(x.charts)) ? x.charts : [];
  assert(_cs(rep.staticKC).length >= 4, `K&C 图表生成 (${_cs(rep.staticKC).length})`);
  assert(_cs(rep.ride).length >= 2, `振动/平顺图表生成 (${_cs(rep.ride).length})`);
  assert(_cs(rep.lateral).length >= 1, `横向台架图表生成 (${_cs(rep.lateral).length})`);
  assert(_cs(rep.longitudinal).length >= 2, `纵向台架图表生成 (${_cs(rep.longitudinal).length})`);
  assert(_cs(rep.capability).length >= 1, `能力包络图表生成 (${_cs(rep.capability).length})`);
  assert(Array.isArray(rep.fsae.charts) && rep.fsae.charts.length >= 2, `FSAE 事件图表生成 (${rep.fsae && rep.fsae.charts ? rep.fsae.charts.length : 0})`);
  const _all = [].concat(_cs(rep.staticKC), _cs(rep.ride), _cs(rep.lateral), _cs(rep.longitudinal), _cs(rep.capability), (rep.fsae && rep.fsae.charts) || []);
  assert(_all.length >= 10, `全量图表总数 >= 10 (${_all.length})`);
  assert(_all.every(c => c && c.data && Array.isArray(c.data.series)), '每张图都带原始数据（JSON 可导出）');
  assert(rep.vehicle.perfTiers !== undefined && rep.vehicle.workshop, '档位/工坊快照已采集');

  /* 闭环层（P3/P4）集成：AI_LOOP 已加载 + 白名单/边界校验真的生效 */
  const _an = ctx.REPORT_PACKAGE.build(rep).analysis;
  assert(ctx.AI_LOOP && typeof ctx.AI_LOOP.validate === 'function', 'AI_LOOP 已加载（闭环层）');
  assert(ctx.AI_LOOP.validate({ schema: 'LABSUS_PROPOSAL_V1', basedOn: _an.hash,
    changes: [{ path: 'springs.front.kSNmm', value: 26 }] }, _an).ok === true, '合法 AI 方案通过校验');
  assert(ctx.AI_LOOP.validate({ schema: 'LABSUS_PROPOSAL_V1', basedOn: _an.hash,
    changes: [{ path: 'tireTier', value: 5 }] }, _an).ok === false, '档位方案被拒绝（白名单生效）');
  const _radar = (_an.sections.find(s => s.id === 'kc') || {}).charts.find(c => c.type === 'radar');
  assert(_radar && Array.isArray(_radar.values) && _radar.values.length >= 3, '真实分析：雷达图数据进入 analysis.json');
  assert(_an.setup.pressures && _an.setup.springs.front.kSNmm > 0, '真实分析：胎压/弹簧进入 setup');
  assert(ctx.AI_LOOP.validate({ schema: 'LABSUS_PROPOSAL_V1', basedOn: 'STALE',
    changes: [{ path: 'springs.front.kSNmm', value: 26 }] }, _an).ok === false, 'basedOn 不符被拒绝（防方案错配）');

  console.log('\n========================================');
  console.log(`Full Report Tests: ${passed} passed, ${failed} failed`);
  console.log('========================================');
  process.exit(failed > 0 ? 1 : 0);
})();
