'use strict';
/* ============================================================================
 * LABSUS · web/test/test_ai_loop.js
 * 28-ai-loop.js 回灌闭环测试（2026-11-24，AI 闭环 P3/P4）
 *   - parse：围栏/前后文字容忍、非法输入
 *   - validate：schema / basedOn / 白名单 / 边界 / 类型 / 档位禁改（原子）
 *   - diff：旧值→新值
 *   - apply/restore：原子应用、失败回滚、快照恢复
 *   - compare：前后对比判定
 *   - runRound：应用→复跑→对比→历史（用假 runAll）
 * usage: node web/test/test_ai_loop.js
 * ============================================================================ */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const webDir = path.join(__dirname, '..');

const S = {
  vehicleType: 'formula',
  front: { kS: 30, cR: 1.8, arb: { d: 12 }, tire: { p: 160 }, hp: { UCA_in: [-120, 150, 250], WC: [0, 0, 255] } },
  rear: { kS: 32, cR: 1.9, arb: { d: 10 }, tire: { p: 165 }, hp: { UCA_in: [-130, 160, 260], WC: [0, 0, 255] } },
  mTotal: 300, mSprung: 240, hcg: 300
};
let rebuildCount = 0;
function rebuild() { rebuildCount++; }

const ctx = {
  console, Math, Number, Array, Object, JSON, String, Boolean, Promise,
  isFinite, isNaN, Error, Date, RegExp, Map, Set, parseInt, parseFloat, setTimeout,
  S, SIM: { clickC: 3, clickR: 4 }, rebuild,
};
ctx.globalThis = ctx; ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(webDir, 'js', '01b-param-schema.js'), 'utf8'), ctx, { filename: '01b-param-schema.js' });
vm.runInContext(fs.readFileSync(path.join(webDir, 'js', '28-ai-loop.js'), 'utf8'), ctx, { filename: '28-ai-loop.js' });

const LOOP = ctx.AI_LOOP;
let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { console.log('[PASS] ' + msg); passed++; }
  else { console.error('[FAIL] ' + msg); failed++; }
}

const analysis = {
  hash: 'A12345678',
  editable: ['hardpoints.*', 'springs.*', 'arb.*', 'damperClicks.*', 'tire.pressures.*', 'mass.*'],
  bounds: {
    'springs.front.kSNmm': [15, 60], 'springs.rear.kSNmm': [12, 60],
    'arb.front.dMm': [0, 25], 'arb.rear.dMm': [0, 25],
    damperClicks: [0, 11], 'tire.pressures': [120, 240],
    'mass.mTotalKg': [200, 380]
  }
};
const baseProposal = {
  schema: 'LABSUS_PROPOSAL_V1', basedOn: 'A12345678',
  changes: [{ path: 'springs.front.kSNmm', value: 26, unit: 'N/mm', reason: '前轴偏推头' }],
  rationale: '降前簧', risk: '侧倾角增大'
};

/* ── 1. parse ── */
let p = LOOP.parse('```json\n' + JSON.stringify(baseProposal) + '\n```');
assert(p.ok && p.proposal.schema === 'LABSUS_PROPOSAL_V1', 'parse 去围栏');
p = LOOP.parse('方案如下：\n' + JSON.stringify(baseProposal) + '\n以上，请复核。');
assert(p.ok && p.proposal.basedOn === 'A12345678', 'parse 容忍前后解释文字');
p = LOOP.parse('not json at all');
assert(p.ok === false && p.errors.length > 0, 'parse 非法输入报错');
p = LOOP.parse('');
assert(p.ok === false, 'parse 空输入报错');

/* ── 2. validate ── */
let v = LOOP.validate(baseProposal, analysis);
assert(v.ok === true && v.accepted.length === 1, '合法方案通过');
v = LOOP.validate(Object.assign({}, baseProposal, { schema: 'X' }), analysis);
assert(v.ok === false && v.errors.join().indexOf('schema') >= 0, 'schema 错误被拒');
v = LOOP.validate(Object.assign({}, baseProposal, { basedOn: 'OLD' }), analysis);
assert(v.ok === false && v.errors.join().indexOf('basedOn') >= 0, 'basedOn 不匹配被拒（防方案对不上号）');
v = LOOP.validate({ schema: 'LABSUS_PROPOSAL_V1', basedOn: 'A12345678',
  changes: [{ path: 'tireTier', value: 5 }] }, analysis);
assert(v.ok === false && v.rejected[0].error.indexOf('档位') >= 0, '档位不可改（tireTier 被拒）');
v = LOOP.validate({ schema: 'LABSUS_PROPOSAL_V1', basedOn: 'A12345678',
  changes: [{ path: 'aero.wingAngle', value: 3 }] }, analysis);
assert(v.ok === false && v.rejected[0].error.indexOf('白名单') >= 0, '白名单外参数被拒');
v = LOOP.validate({ schema: 'LABSUS_PROPOSAL_V1', basedOn: 'A12345678',
  changes: [{ path: 'springs.front.kSNmm', value: 200 }] }, analysis);
assert(v.ok === false && v.rejected[0].error.indexOf('越界') >= 0, '越界被拒（不做静默夹紧）');
v = LOOP.validate({ schema: 'LABSUS_PROPOSAL_V1', basedOn: 'A12345678',
  changes: [{ path: 'springs.front.kSNmm', value: '26' }] }, analysis);
assert(v.ok === false && v.rejected[0].error.indexOf('数值') >= 0, '非数值被拒');
v = LOOP.validate({ schema: 'LABSUS_PROPOSAL_V1', basedOn: 'A12345678',
  changes: [{ path: 'mass.mTotalKg', value: 100 }] }, analysis);
assert(v.ok === false, '质量越界被拒');
v = LOOP.validate({ schema: 'LABSUS_PROPOSAL_V1', basedOn: 'A12345678', changes: [] }, analysis);
assert(v.ok === true, '空 changes 合法（AI 认为无需改）');
v = LOOP.validate({ schema: 'LABSUS_PROPOSAL_V1', basedOn: 'A12345678',
  changes: [baseProposal.changes[0], { path: 'arb.front.dMm', value: 99 }] }, analysis);
assert(v.ok === false && v.accepted.length === 1 && v.rejected.length === 1, '一条非法 ⇒ 整份不通过（原子）');

/* ── 3. diff ── */
const d = LOOP.diff(baseProposal, analysis);
assert(d.length === 1 && d[0].from === 30 && d[0].to === 26 && d[0].delta === -4, 'diff 给出旧值/新值/Δ');
assert(d[0].hasCurrent === true && d[0].reason.length > 0, 'diff 带理由与「当前值存在」标记');
const d2 = LOOP.diff({ changes: [{ path: 'mass.hcgMm', value: 310 }] }, analysis);
assert(d2[0].from === 300 && d2[0].hasCurrent === true, 'diff 读取 S 当前值');

/* ── 4. apply / rollback / restore ── */
const before = LOOP.snapshot();
const ap = LOOP.apply([
  { path: 'springs.front.kSNmm', value: 26 },
  { path: 'damperClicks.rebound', value: 5 },
  { path: 'tire.pressures.front', value: 180 },
  { path: 'hardpoints.front.UCA_in.x', value: -125 },
  { path: 'mass.hcgMm', value: 305 }
]);
assert(ap.ok === true && ap.applied.length === 5, 'apply 应用 5 条');
assert(S.front.kS === 26 && ctx.SIM.clickR === 5 && S.front.tire.p === 180, '弹簧/减振器/胎压已写入');
assert(S.front.hp.UCA_in[0] === -125 && S.hcg === 305, '硬点/质量已写入');
assert(rebuildCount > 0, 'apply 后触发 rebuild');

const beforeBad = LOOP.snapshot();
const bad = LOOP.apply([
  { path: 'springs.front.kSNmm', value: 40 },
  { path: 'hardpoints.front.NOPE.x', value: 1 }
]);
assert(bad.ok === false && bad.applied.length === 0, 'apply 一条失败 ⇒ 返回失败');
assert(S.front.kS === 26, 'apply 失败已整体回滚（前一条的 40 未生效）');
assert(LOOP.restore(before) === true && S.front.kS === 30 && S.hcg === 300, 'restore 快照恢复');

/* ── 5. compare ── */
const fakeBefore = { staticKC: { overallScore: 70, counts: { bad: 4 } },
  lateral: { rollGradientDegPerG: 0.5 }, capability: { ayMaxG: 1.1 },
  longitudinal: { brake100kmh: { stopDistM: 31 } }, fsae: { total275: 140 } };
const fakeAfter = { staticKC: { overallScore: 74, counts: { bad: 3 } },
  lateral: { rollGradientDegPerG: 0.45 }, capability: { ayMaxG: 1.2 },
  longitudinal: { brake100kmh: { stopDistM: 29.5 } }, fsae: { total275: 150 } };
const cmp = LOOP.compare(fakeBefore, fakeAfter);
assert(cmp.rows.length === Object.keys(LOOP.keyMetrics(fakeBefore)).length, 'compare 覆盖全部关键指标');
const byKey = k => cmp.rows.find(r => r.key === k);
assert(byKey('overallScore').verdict.indexOf('改善') >= 0, '分数升高判为改善');
assert(byKey('kpiBad').verdict.indexOf('改善') >= 0, '红灯减少判为改善（down better）');
assert(byKey('ayMaxG').verdict.indexOf('改善') >= 0, '侧向 g 升高判为改善（up better）');
assert(cmp.improved >= 5 && cmp.worsened === 0, '整体判定 overall-better');

/* ── 6. history ── */
const store = { _d: {}, getItem(k) { return k in this._d ? this._d[k] : null; },
  setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } };
LOOP._useStorage(store);
LOOP.historyClear();
LOOP.historyPush({ iteration: 1, changes: [] });
LOOP.historyPush({ iteration: 2, changes: [] });
assert(LOOP.historyList().length === 2 && LOOP.historyList()[0].iteration === 2, '历史新→旧、可累积');
LOOP.historyClear();
assert(LOOP.historyList().length === 0, '历史可清空');

/* ── 7. previewHTML ── */
const pv = LOOP.previewHTML(baseProposal, analysis);
assert(pv.indexOf('springs.front.kSNmm') >= 0 && pv.indexOf('26') >= 0, 'preview 含参数与建议值');
const pvBad = LOOP.previewHTML({ schema: 'X', basedOn: 'Y', changes: [] }, analysis);
assert(pvBad.indexOf('校验未通过') >= 0, 'preview 展示校验失败原因');

/* ── 8. runRound（假 runAll） ── */
(async () => {
  const fakeRun = async () => fakeAfter;
  const res = await LOOP.runRound(baseProposal, analysis, { runAll: fakeRun });
  assert(res.ok === true, 'runRound 成功（应用→复跑→对比）');
  assert(res.compare && res.compare.rows.length > 0, 'runRound 产出前后对比');
  assert(res.historyRecord && res.historyRecord.basedOn === 'A12345678', 'runRound 写历史（带 basedOn）');
  assert(LOOP.historyList().length === 1, 'runRound 后历史 +1');

  /* 校验不通过时不应用 */
  const badRes = await LOOP.runRound(Object.assign({}, baseProposal, { basedOn: 'OLD' }), analysis, { runAll: fakeRun });
  assert(badRes.ok === false && S.front.kS === 26, '校验失败不应用（S 保持 runRound 前状态）');

  console.log('\nAI Loop Tests: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
