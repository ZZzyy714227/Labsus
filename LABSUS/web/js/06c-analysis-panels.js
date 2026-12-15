"use strict";
/* ================================ 11.6 灵敏度扫描 / 方案库 / 双参数交互 ================================ */
/* ═══════════════════════════════════════════════════════════════════════════
   M9（2026-09-20）· T1-1 灵敏度扫描（SENSITIVITY SWEEP）
   ───────────────────────────────────────────────────────────────────────────
   目的：把工具从"告诉我现在是多少"推进到"告诉我该怎么改"。
   给定**一个**设计参数，扫一段对称范围，看 10 个设计 KPI 各自怎么动，
   再按**归一化敏感度**排序 —— 直接回答"先调哪个杠杆最划算"。

   三条设计约束（都与本项目既有纪律对齐）：
   1. **零引擎往返 / 离线可用**：全部用前端本地求解器（`rebuild()`），
      与 allinone 单文件版的能力边界一致；引擎侧将来若要镜像，口径见下条。
   2. **取值口径与右坞站读数逐字同源**：目标量全部走 `updateReadouts` 用的
      同一条路径（`sampleSweep(sw, m.tr, field)` / `m.rcH` / `kS·mr²` /
      `SIM.qsRes.*`），不另写一份公式 —— 否则扫描结果与面板读数会打架。
   3. **可复现**：扫描结束后**精确还原**参数原值并 `rebuild()` 一次；结果
      存 `SIM.sensRes` 供报告导出（T1-3）与复算。

   敏感度定义：
     斜率 k  = (v(+Δ) − v(−Δ)) / (2Δ)        … 单位：目标单位 / 参数单位
     敏感度 S = (v(+Δ) − v(−Δ)) / |v(基准)| × 100%   … 无量纲，用于跨目标排序
   |v(基准)| 过小时（<1e-6）改用区间中点作分母并标注，避免除零放大。
   ═══════════════════════════════════════════════════════════════════════════ */
const SENS = { key: null, delta: 10, n: 5, busy: false, res: null };

/* 目标量（设计 KPI）。read() 返回 NaN 表示该工况下不可用（如 |gy|<0.02 时的 US 梯度） */
const SENS_OBJ = [
  { key:"us",    label:"不足转向梯度", unit:"°/g",    read:()=> (SIM.qsRes? SIM.qsRes.usGrad : NaN) },
  { key:"rollg", label:"侧倾梯度",     unit:"°/g",    read:()=> (SIM.qsRes? SIM.qsRes.rollGrad : NaN) },
  { key:"cgF",   label:"前轴外倾增益", unit:"°/25mm", read:()=> sensSweepVal("front","cg") },
  { key:"bsF",   label:"前轴跳动转向", unit:"°/25mm", read:()=> sensSweepVal("front","bs") },
  { key:"rcF",   label:"前侧倾中心高", unit:"mm",     read:()=> sensMetricVal("front","rcH") },
  { key:"wrF",   label:"前轮端刚度",   unit:"N/mm",   read:()=> sensWheelRate("front") },
  { key:"cgR",   label:"后轴外倾增益", unit:"°/25mm", read:()=> sensSweepVal("rear","cg") },
  { key:"bsR",   label:"后轴跳动转向", unit:"°/25mm", read:()=> sensSweepVal("rear","bs") },
  { key:"rcR",   label:"后侧倾中心高", unit:"mm",     read:()=> sensMetricVal("rear","rcH") },
  { key:"wrR",   label:"后轮端刚度",   unit:"N/mm",   read:()=> sensWheelRate("rear") },
  /* 线 C · C3（2026-11-19）：把线 A 新建的**动态/赛道台**指标接进灵敏度目标。
     此前目标全是准静态设计量（US/侧倾梯度/外倾增益…），问不到"哪个杠杆能改
     峰值侧向加速度 / 稳态侧倾角 / 车身主频"。这三个是**慢目标**（每次读取要跑台架），
     标签里标注，扫一次约多花几秒。 */
  { key:"peakay", label:"峰值侧向加速度〔慢〕", unit:"g", read:()=>{
      if(typeof LAT_BENCH==="undefined") return NaN;
      return LAT_BENCH.steadyCircle({speed:14,steerDeg:5,dur:4,avgSecs:1.5}).metrics.ayG; } },
  { key:"rollss", label:"稳态侧倾角〔慢〕", unit:"°", read:()=>{
      if(typeof LAT_BENCH==="undefined") return NaN;
      return LAT_BENCH.steadyCircle({speed:14,steerDeg:5,dur:4,avgSecs:1.5}).metrics.phiDeg; } },
  { key:"ridefn", label:"车身主频〔慢〕", unit:"Hz", read:()=>{
      if(typeof RIDE_BENCH==="undefined") return NaN;
      return RIDE_BENCH.run('freedecay',{dur:2.5,over:{zeroDamping:true}}).metrics.dominantFreqHz; } },
];

/* —— 目标量取值：与 07-plots.updateReadouts 同路径 —— */
function sensSweepVal(ax, field){
  const m = ax==="front" ? SIM.mFR : SIM.mRR;
  const sw = ax==="front" ? SIM.swF : SIM.swR;
  if(!m || !sw) return NaN;
  const v = sampleSweep(sw, m.tr, field);
  return (v===null || v===undefined || !isFinite(v)) ? NaN : v;
}
function sensMetricVal(ax, field){
  const m = ax==="front" ? SIM.mFR : SIM.mRR;
  if(!m || m[field]===undefined || !isFinite(m[field])) return NaN;
  return m[field];
}
function sensWheelRate(ax){
  const mr = sensSweepVal(ax, "mr");
  if(!isFinite(mr)) return NaN;
  return (ax==="front" ? S.front.kS : S.rear.kS) * mr * mr;
}

/* —— 可扫参数表：由 PARAM_SCHEMA 单一真源生成，叠加两轴硬点 —— */
function sensParamList(){
  const out = [];
  if (typeof PARAM_SCHEMA !== "undefined" && PARAM_SCHEMA && typeof PARAM_SCHEMA.sensEntries === "function") {
    PARAM_SCHEMA.sensEntries().forEach(e => out.push(e));
  } else {
    const axLabel = { front:"前轴", rear:"后轴" };
    ["front","rear"].forEach(ax=>{
      const lb = axLabel[ax];
      out.push({ key:`kS.${ax}`,  g:"弹簧与稳定杆", label:`${lb}主弹簧刚度`,   unit:"N/mm", dDef:20, get:()=>S[ax].kS,    set:v=>{ S[ax].kS = Math.max(1, v); } });
      out.push({ key:`arb.${ax}`, g:"弹簧与稳定杆", label:`${lb}ARB 直径`,     unit:"mm",   dDef:10, get:()=>S[ax].arb.d, set:v=>{ S[ax].arb.d = Math.max(0, v); } });
      out.push({ key:`kT.${ax}`,  g:"弹簧与稳定杆", label:`${lb}轮胎垂向刚度`, unit:"N/mm", dDef:30, get:()=>S[ax].kT,    set:v=>{ S[ax].kT = Math.max(1, v); } });
      out.push({ key:`W.${ax}`,   g:"轮胎",         label:`${lb}轮胎宽度`,     unit:"mm",   dDef:20, get:()=>S[ax].tire && S[ax].tire.W, set:v=>{ if(S[ax].tire) S[ax].tire.W = Math.max(40, v); } });
    });
    out.push({ key:"mSprung", g:"整车", label:"簧载总质量", unit:"kg", dDef:15, get:()=>S.mSprung, set:v=>{ S.mSprung = Math.max(10, v); } });
    out.push({ key:"mTotal",  g:"整车", label:"整车总质量", unit:"kg", dDef:15, get:()=>S.mTotal,  set:v=>{ S.mTotal  = Math.max(10, v); } });
  }
  const axLabel = { front:"前轴", rear:"后轴" };
  ["front","rear"].forEach(ax=>{
    const lb = axLabel[ax];
    Object.keys(S[ax].hp).forEach(k=>{
      ["X","Y","Z"].forEach((c,ci)=>{
        out.push({ key:`hp.${ax}.${k}.${ci}`, g:`${lb}硬点`, label:`${k} · ${c}`, unit:"mm", dDef:10,
                   get:()=>S[ax].hp[k][ci], set:v=>{ S[ax].hp[k][ci] = v; } });
      });
    });
  });
  return out;
}
function sensParamByKey(k){ return sensParamList().find(p=>p.key===k) || null; }

/* —— 面板 —— */
function buildSensitivityPanel(host){
  const b = sec(host,"灵敏度扫描","SENSITIVITY SWEEP",false,"pur");
  const wrap = E("div"); wrap.style.cssText = "padding:4px 10px 8px";
  b.appendChild(wrap);

  const hint = E("div","eng-status");
  hint.textContent = "扫一个参数 ±Δ，看 10 个设计 KPI 各自怎么动，按归一化敏感度排序——回答“先调哪个杠杆最划算”。全部用本地求解器，离线可用。";
  wrap.appendChild(hint);

  /* 参数选择（optgroup 分组，硬点很多） */
  const pRow = E("div","eng-row");
  pRow.appendChild(E("span","eng-lb w86","扫描参数"));
  const sel = E("select","eng-input"); sel.id = "sensParam";
  sel.style.cssText = "flex:1;min-width:0;width:auto!important;text-align:left";
  const groups = {};
  sensParamList().forEach(p=>{ (groups[p.g] = groups[p.g] || []).push(p); });
  Object.keys(groups).forEach(g=>{
    const og = document.createElement("optgroup"); og.label = g;
    groups[g].forEach(p=>{
      const o = document.createElement("option"); o.value = p.key; o.textContent = p.label + (p.unit?` [${p.unit}]`:"");
      og.appendChild(o);
    });
    sel.appendChild(og);
  });
  pRow.appendChild(sel); wrap.appendChild(pRow);

  /* 步长 / 点数 */
  const dRow = E("div","eng-row");
  dRow.appendChild(E("span","eng-lb w86","± 步长 / 点数"));
  const dInp = E("input","eng-input"); dInp.id = "sensDelta"; dInp.type = "number"; dInp.step = 1; dInp.value = "10";
  const nSel = E("select","eng-input"); nSel.id = "sensN";
  nSel.style.cssText = "width:52px!important;text-align:left";
  [3,5,7,9].forEach(n=>{ const o = document.createElement("option"); o.value = n; o.textContent = n + " 点"; nSel.appendChild(o); });
  nSel.value = "5";
  dRow.appendChild(dInp); dRow.appendChild(nSel); wrap.appendChild(dRow);

  /* 运行 */
  const run = E("button","eng-run"); run.id = "sensRun"; run.textContent = "运行敏感度扫描 SWEEP";
  run.onclick = runSensitivitySweep; wrap.appendChild(run);
  const st = E("div","eng-status"); st.id = "sensStatus";
  st.textContent = "选参数 → 设 ±Δ 与点数 → 运行。扫描结束后参数会精确还原。";
  wrap.appendChild(st);

  /* 结果区（表格 + 条形图） */
  const out = E("div"); out.id = "sensOut"; wrap.appendChild(out);

  sel.value = SENS.key || (sensParamList()[0] && sensParamList()[0].key);
  SENS.key = sel.value;
  sel.onchange = ()=>{
    SENS.key = sel.value;
    const p = sensParamByKey(SENS.key);
    if(p && p.dDef){ dInp.value = String(p.dDef); SENS.delta = p.dDef; }   /* 换参数给个合理的默认步长 */
  };
  if(SENS.res) renderSensResult(SENS.res);   /* 重建面板（基线快照）后恢复上次结果 */
}

function renderSensResult(res){
  const out = document.getElementById("sensOut"); if(!out) return;
  out.innerHTML = "";
  if(!res || !res.rows || !res.rows.length) return;

  /* 表格：按 |敏感度| 降序（这就是"先调哪个"的答案）。
     M9 布局：左栏只有 280px，四列网格会把"37.5 / 30.4 → 44.7"挤成三行；
     改为每目标两行——首行「名称 + 敏感度」，次行「基准 · 区间」。 */
  const rows = res.rows.slice().sort((a,b)=> Math.abs(b.S) - Math.abs(a.S));
  const tb = E("div"); tb.style.cssText = "margin-top:5px;border-top:1px solid var(--hairline)";
  const head = E("div");
  head.style.cssText = "padding:3px 2px;font:500 8px var(--font-ui);color:var(--ink-3);letter-spacing:.06em";
  head.textContent = "目标 OBJECTIVE（按敏感度降序）";
  tb.appendChild(head);
  rows.forEach(r=>{
    const bad = !isFinite(r.S);
    const col = bad ? "var(--ink-3)" : (Math.abs(r.S) >= 5 ? "var(--warn)" : "var(--ink-2)");
    const d = E("div");
    d.style.cssText = "display:grid;grid-template-columns:1fr 52px;gap:0 4px;padding:3px 2px;" +
                      "border-top:1px solid var(--hairline);align-items:baseline";
    const lb = E("span",null,r.label);
    lb.style.cssText = "font:400 9.5px var(--font-ui);color:var(--ink-2);overflow:hidden;white-space:nowrap;text-overflow:ellipsis";
    const u = E("u",null," "+r.unit);
    u.style.cssText = "text-decoration:none;color:var(--ink-3);font-size:8px";
    lb.appendChild(u);
    const se = E("b",null, bad ? "—" : ((r.S>=0?"+":"")+r.S.toFixed(1)+"%"));
    se.style.cssText = "text-align:right;font:500 10px var(--font-mono);color:"+col;
    const sub = E("span",null, "基准 "+fmt(r.v0,2)+" · "+fmt(r.vLo,2)+" → "+fmt(r.vHi,2));
    sub.style.cssText = "grid-column:1/3;font:400 8px var(--font-mono);color:var(--ink-3);margin-top:1px";
    d.appendChild(lb); d.appendChild(se); d.appendChild(sub);
    tb.appendChild(d);
  });
  out.appendChild(tb);

  /* 条形图：归一化敏感度（龙卷风图），正=目标增大，负=减小 */
  const cv = E("canvas","plot"); cv.id = "sensChart";
  cv.style.cssText = "width:100%;height:" + Math.max(60, rows.length*13 + 12) + "px;margin-top:5px";
  out.appendChild(cv);
  drawSensChart(cv, rows);
}
function drawSensChart(cv, rows){
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth || 260, h = cv.clientHeight || 140;
  cv.width = w*dpr; cv.height = h*dpr;
  const ctx = cv.getContext("2d"); ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,w,h);
  const vals = rows.map(r=> isFinite(r.S) ? Math.abs(r.S) : 0);
  const vmax = Math.max(1e-6, Math.max.apply(null, vals));
  const cx = w*0.42, mid = h/2, bh = Math.max(6, (h - 14) / rows.length - 3);
  ctx.font = "8px ui-monospace,monospace";
  ctx.strokeStyle = "rgba(128,140,160,.45)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx+.5, 4); ctx.lineTo(cx+.5, h-4); ctx.stroke();
  rows.forEach((r,i)=>{
    const y = 7 + i*(bh+3);
    const frac = isFinite(r.S) ? Math.abs(r.S)/vmax : 0;
    const len = Math.max(1, frac * (w*0.50));
    const pos = (r.S||0) >= 0;
    ctx.fillStyle = !isFinite(r.S) ? "rgba(128,140,160,.35)" : (pos ? "rgba(240,136,62,.85)" : "rgba(47,169,214,.85)");
    ctx.fillRect(pos ? cx : cx-len, y, len, bh);
    ctx.fillStyle = "rgba(160,170,185,.95)";
    const nm = r.label.length > 7 ? r.label.slice(0,7) : r.label;
    ctx.fillText(nm, 2, y + bh - 1);
  });
  ctx.fillStyle = "rgba(160,170,185,.9)";
  ctx.fillText("← 减小", 2, h-2);
  ctx.fillText("增大 →", cx+4, h-2);
}

/* —— 扫描引擎 —— */
function runSensitivitySweep(){
  if(SENS.busy) return;
  const P = sensParamByKey(SENS.key);
  const st = document.getElementById("sensStatus");
  const dEl = document.getElementById("sensDelta"), nEl = document.getElementById("sensN");
  if(!P){ if(st) st.textContent = "未选中参数。"; return; }
  const delta = Math.abs(parseFloat(dEl && dEl.value)) || 10;
  let n = parseInt(nEl && nEl.value) || 5;
  if(n < 3) n = 3;
  if(n % 2 === 0) n += 1;                       /* 保证含基准点，基准值直接取中点，避免插值 */
  const base = P.get();
  if(!isFinite(base)){ if(st) st.textContent = `参数「${P.label}」当前值不可用（${base}）。`; return; }

  SENS.busy = true;
  const t0 = (window.performance && performance.now) ? performance.now() : Date.now();
  const vals = SENS_OBJ.map(()=>[]);
  if (typeof CONFIG_STORE !== "undefined" && CONFIG_STORE) CONFIG_STORE.suspend();
  try{
    for(let i=0;i<n;i++){
      const x = base - delta + (2*delta)*i/(n-1);
      P.set(x);
      rebuild();                                 /* 本地全量重解：机构 + 扫掠 + 准静态 */
      SENS_OBJ.forEach((o,k)=> vals[k].push(o.read()));
    }
    P.set(base); rebuild();                      /* 精确还原 + 复算，界面回到扫描前状态 */
  } catch(err){
    P.set(base); rebuild();
    SENS.busy = false;
    if(st) st.textContent = "扫描中断：" + err.message + "（参数已还原）";
    return;
  } finally {
    if (typeof CONFIG_STORE !== "undefined" && CONFIG_STORE) CONFIG_STORE.resume();
  }
  const ms = ((window.performance && performance.now) ? performance.now() : Date.now()) - t0;
  SENS.busy = false;

  const mid = (n-1)/2;
  const rows = SENS_OBJ.map((o,k)=>{
    const arr = vals[k];
    const v0 = arr[mid], vLo = arr[0], vHi = arr[n-1];
    const span = vHi - vLo;
    const denom = Math.abs(v0) > 1e-6 ? Math.abs(v0) : Math.abs((vHi+vLo)/2);
    const S = (isFinite(span) && denom > 1e-6) ? (span/denom)*100 : NaN;
    const slope = isFinite(span) ? span/(2*delta) : NaN;
    return { label:o.label, unit:o.unit, v0:v0, vLo:vLo, vHi:vHi, span:span, S:S, slope:slope };
  });
  SENS.res = { param:P.key, paramLabel:P.label, paramUnit:P.unit, base:base, delta:delta, n:n,
               xs:(()=>{ const a=[]; for(let i=0;i<n;i++) a.push(base-delta+(2*delta)*i/(n-1)); return a; })(),
               rows:rows, ms:ms };
  SIM.sensRes = SENS.res;                        /* 交给报告导出（T1-3）与复算 */

  if(st){
    const top = rows.filter(r=>isFinite(r.S)).sort((a,b)=>Math.abs(b.S)-Math.abs(a.S))[0];
    /* ms 在无头虚拟时钟下恒为 0（performance.now 被虚拟化）——显示成 "<1ms" 而不是 "0ms" */
    const msTxt = ms < 1 ? "<1" : String(Math.round(ms));
    st.textContent = `${P.label} ±${delta}${P.unit||""} · ${n} 点 · ${SENS_OBJ.length} 个目标 · ${msTxt}ms`
      + (top ? `\n最敏感：${top.label}（${top.S>=0?"+":""}${top.S.toFixed(1)}% over range）` : "\n（本工况下目标量均不可用）")
      + `\n参数已还原为 ${fmt(base,2)}${P.unit||""}`;
  }
  renderSensResult(SENS.res);
}

/* ═══════════════════════════════════════════════════════════════════════════
   M10（2026-09-20）· T1-2 方案库与多方案对比（SETUP LIBRARY & COMPARE）
   ───────────────────────────────────────────────────────────────────────────
   目的：让"我们试了 3 套，这是为什么选它"变成可复现的证据链。
   与既有"基准线快照"的分工：baseline 是**一条**临时对照线（存 KPI，不存设计，
   只用于 Active vs Base 的 delta 表）；方案库是**多条命名方案**，每条**同时存
   设计快照（硬点+参数）与保存时的 KPI 快照**，可跨会话（localStorage）：
     存设计 → 能"载入回那套设计"；
     存 KPI  → 对比表不必逐个载入模型即可渲染（快、且绝不污染当前状态）。

   三条纪律：
   1. **载入必须完整还原设计**：`S.front/S.rear` 整体 deepClone（与预设加载同一条
      路径），再 `rebuild() + refreshDerived(true)`；不逐个字段搬，避免漏字段
      （历史教训：硬点导出漏 tieTrimF/R，导入后横拉杆静默回默认）。
   2. **KPI 同源**：与右坞站读数 / 灵敏度扫描 / 设计报告用同一批取值路径。
   3. **不破坏当前状态**：对比只读快照；删除/覆盖均需显式操作；上限 12 条并
      从最旧的开始淘汰（localStorage 有配额，且无限增长迟早写失败）。
   ═══════════════════════════════════════════════════════════════════════════ */
const SETUPS = { lsKey: "labsus-setups-v1", draftKey: "labsus-active-draft-v1", pinKey: "labsus-veh-pinned-v1", lastVehKey: "labsus-active-veh-v1", autoKey: "labsus-autodraft-v1", list: [], sel: {}, max: 12 };

function _setupStorageGet(key) {
  try { return (typeof localStorage !== "undefined" && localStorage) ? localStorage.getItem(key) : null; }
  catch (e) { return null; }
}
function _setupStorageSet(key, val) {
  try { if (typeof localStorage !== "undefined" && localStorage) { localStorage.setItem(key, val); return true; } }
  catch (e) { /* noop */ }
  return false;
}
function _setupStorageDel(key) {
  try { if (typeof localStorage !== "undefined" && localStorage) { localStorage.removeItem(key); return true; } }
  catch (e) { /* noop */ }
  return false;
}

function _captureFullSetupState(){
  const st = {
    veh: S.vehicleType,
    wb: S.wb, hcg: S.hcg, hs: S.hs, mTotal: S.mTotal, mSprung: S.mSprung,
    brkF: (typeof S.brkF === "number" && isFinite(S.brkF)) ? S.brkF : 0.60,
    absEnabled: !!S.absEnabled,
    qs: S.qs ? deepClone(S.qs) : null,
    bsU: S.bsU, bsD: S.bsD, kBS: S.kBS,
    tireMuFromParams: S.tireMuFromParams,
    front: deepClone(S.front), rear: deepClone(S.rear),
    sim: (typeof SIM !== "undefined" && SIM) ? {
      clickC: SIM.clickC, clickR: SIM.clickR,
      userTire: SIM.userTire ? deepClone(SIM.userTire) : null,
      userTireF: SIM.userTireF ? deepClone(SIM.userTireF) : null,
      userTireR: SIM.userTireR ? deepClone(SIM.userTireR) : null,
    } : null,
    tireActive: (typeof TIRE_LAB !== "undefined" && TIRE_LAB && TIRE_LAB.active) ? deepClone(TIRE_LAB.active) : null,
    ptDiff: (typeof POWERTRAIN !== "undefined" && POWERTRAIN && POWERTRAIN.spec) ? {
      diff: POWERTRAIN.spec.diff ? deepClone(POWERTRAIN.spec.diff) : null,
      diffF: POWERTRAIN.spec.diffF ? deepClone(POWERTRAIN.spec.diffF) : null,
      diffR: POWERTRAIN.spec.diffR ? deepClone(POWERTRAIN.spec.diffR) : null,
      centerDiff: POWERTRAIN.spec.centerDiff ? deepClone(POWERTRAIN.spec.centerDiff) : null,
    } : null,
    perfTiers: (typeof PERF_TIERS !== "undefined" && PERF_TIERS) ? {
      tire: PERF_TIERS.tire, power: PERF_TIERS.power,
    } : null,
  };
  return st;
}

function _applyFullSetupState(r, opts){
  if(!r || !r.front || !r.rear) return false;
  const o = opts || {};
  /* 与 loadVehiclePreset 同一路径：整车标量 + 两轴整体替换（兼容旧版缺失拓展字段的记录） */
  if (r.veh) S.vehicleType = r.veh;
  if (typeof r.wb === "number" && isFinite(r.wb)) S.wb = r.wb;
  if (typeof r.hcg === "number" && isFinite(r.hcg)) S.hcg = r.hcg;
  if (typeof r.hs === "number" && isFinite(r.hs)) S.hs = r.hs;
  if (typeof r.mTotal === "number" && isFinite(r.mTotal)) S.mTotal = r.mTotal;
  if (typeof r.mSprung === "number" && isFinite(r.mSprung)) S.mSprung = r.mSprung;
  if (typeof r.brkF === "number" && isFinite(r.brkF)) S.brkF = r.brkF;
  if ("absEnabled" in r) S.absEnabled = !!r.absEnabled;
  if (r.qs && typeof r.qs === "object") S.qs = Object.assign({}, S.qs || {}, deepClone(r.qs));
  if (typeof r.bsU === "number" && isFinite(r.bsU)) S.bsU = r.bsU;
  if (typeof r.bsD === "number" && isFinite(r.bsD)) S.bsD = r.bsD;
  if (typeof r.kBS === "number" && isFinite(r.kBS)) S.kBS = r.kBS;
  if ("tireMuFromParams" in r && r.tireMuFromParams !== undefined) S.tireMuFromParams = r.tireMuFromParams;

  S.front = deepClone(r.front); S.rear = deepClone(r.rear);
  for (const ax of [S.front, S.rear]) {
    if (ax && !ax.heave3rd) ax.heave3rd = { enabled: false, kS: 120, cB: 6, cR: 8, mr: 0.85, gapMm: 0 };
    if (ax && ax.arch === "direct" && ax.heave3rd) ax.heave3rd.enabled = false;
  }
  S.travel = 0; S.roll = 0; S.rack = 0; S.simT = 0;

  if(typeof SIM !== "undefined" && SIM){
    SIM.qsRes = null;
    if (r.sim && typeof r.sim === "object") {
      if ("clickC" in r.sim && r.sim.clickC !== undefined) SIM.clickC = r.sim.clickC;
      if ("clickR" in r.sim && r.sim.clickR !== undefined) SIM.clickR = r.sim.clickR;
      if ("userTire" in r.sim) SIM.userTire = r.sim.userTire ? deepClone(r.sim.userTire) : null;
      if ("userTireF" in r.sim) SIM.userTireF = r.sim.userTireF ? deepClone(r.sim.userTireF) : null;
      if ("userTireR" in r.sim) SIM.userTireR = r.sim.userTireR ? deepClone(r.sim.userTireR) : null;
    }
  }
  if ("tireActive" in r && typeof TIRE_LAB !== "undefined" && TIRE_LAB) {
    TIRE_LAB.active = r.tireActive ? deepClone(r.tireActive) : null;
    if (typeof TIRE_LAB.persistActive === "function") TIRE_LAB.persistActive();
  }
  if (r.ptDiff && typeof POWERTRAIN !== "undefined" && POWERTRAIN && POWERTRAIN.spec) {
    if (r.ptDiff.diff) POWERTRAIN.spec.diff = deepClone(r.ptDiff.diff);
    POWERTRAIN.spec.diffF = r.ptDiff.diffF ? deepClone(r.ptDiff.diffF) : null;
    POWERTRAIN.spec.diffR = r.ptDiff.diffR ? deepClone(r.ptDiff.diffR) : null;
    POWERTRAIN.spec.centerDiff = r.ptDiff.centerDiff ? deepClone(r.ptDiff.centerDiff) : null;
    if (typeof POWERTRAIN.resetState === "function") POWERTRAIN.resetState();
  }
  if (r.perfTiers && typeof PERF_TIERS !== "undefined" && PERF_TIERS) {
    if (r.perfTiers.tire !== undefined) PERF_TIERS.tire = r.perfTiers.tire;
    if (r.perfTiers.power !== undefined) PERF_TIERS.power = r.perfTiers.power;
    S.perfTiers = { tire: PERF_TIERS.tire, power: PERF_TIERS.power };
    if (typeof PERF !== "undefined" && typeof PERF.refreshUI === "function") PERF.refreshUI();
  }
  try {
    if (typeof CAR_CAPABILITY !== "undefined" && CAR_CAPABILITY && typeof CAR_CAPABILITY.invalidate === "function") {
      CAR_CAPABILITY.invalidate();
    }
  } catch (e) {}

  if(typeof rebuild === "function") rebuild();
  if(typeof refreshDerived === "function") refreshDerived(true);

  if (typeof document !== "undefined" && document.getElementById) {
    const sel = document.getElementById("topVehSelect");
    if (sel && S.vehicleType) sel.value = S.vehicleType;
    if (typeof document.querySelectorAll === "function") {
      document.querySelectorAll(".veh-btn-tab").forEach(b => b.classList.toggle("on", b.dataset.veh === S.vehicleType));
    }
    const tbArch = document.getElementById("tbArch");
    if (tbArch && S[S.axis] && S[S.axis].arch) tbArch.textContent = (S.axis === "front" ? "前悬架 " : "后悬架 ") + S[S.axis].arch.toUpperCase();
    const vehDesc = document.getElementById("vehPresetDesc");
    const vp = (typeof VEHICLE_PRESETS !== "undefined" && S.vehicleType) ? VEHICLE_PRESETS[S.vehicleType] : null;
    if (vehDesc && vp) {
      const hasPin = (typeof SETUPS.hasPin === "function") && SETUPS.hasPin(S.vehicleType);
      const hasDr = (typeof SETUPS.hasDraft === "function") && SETUPS.hasDraft(S.vehicleType);
      vehDesc.textContent = "当前载入: " + vp.name + (hasPin ? " [已固化调校]" : (hasDr ? " [已保留调校]" : ""));
    }
  }
  if (typeof UI !== "undefined" && UI && Array.isArray(UI.sync)) {
    UI.sync.forEach(f => { try { f(); } catch (e) {} });
  }
  if (typeof CAR3D_GL !== "undefined" && CAR3D_GL && typeof CAR3D_GL.syncControlsUI === "function") {
    try { CAR3D_GL.syncControlsUI(); } catch (e) {}
  }
  if (o.saveDraft !== false && SETUPS.isAutoDraftEnabled()) SETUPS.saveDraft(o.source || "load", S.vehicleType);
  _syncDraftUiWidgets();
  return true;
}

function _vehStorageKey(base, veh){
  return base + "." + (veh || (typeof S !== "undefined" && S && S.vehicleType) || "formula");
}
SETUPS.getLastVeh = function(){
  const v = _setupStorageGet(SETUPS.lastVehKey);
  return (v && typeof VEHICLE_PRESETS !== "undefined" && VEHICLE_PRESETS[v]) ? v : null;
};
SETUPS.setLastVeh = function(veh){
  if (veh && typeof VEHICLE_PRESETS !== "undefined" && VEHICLE_PRESETS[veh]) {
    _setupStorageSet(SETUPS.lastVehKey, veh);
  }
};
SETUPS.isAutoDraftEnabled = function(){
  return _setupStorageGet(SETUPS.autoKey) !== "0";
};
SETUPS.setAutoDraftEnabled = function(on){
  const flag = !!on;
  _setupStorageSet(SETUPS.autoKey, flag ? "1" : "0");
  if (!flag) {
    /* 关闭自动草稿仅清临时草稿，绝不误删用户明确「固化」过的车型预设 */
    const _allV = (typeof VEHICLE_PRESETS !== "undefined" && VEHICLE_PRESETS) ? Object.keys(VEHICLE_PRESETS) : ["formula", "gt3", "gt3_sport", "baja"];
    _allV.forEach(v => SETUPS.clearDraft(v));
    _setupStorageDel(SETUPS.draftKey);
  }
  _syncDraftUiWidgets();
  return flag;
};
SETUPS.loadDraft = function(veh){
  try {
    const v = veh || (typeof S !== "undefined" && S && S.vehicleType) || "formula";
    let raw = _setupStorageGet(_vehStorageKey(SETUPS.draftKey, v));
    if (!raw) {
      const leg = _setupStorageGet(SETUPS.draftKey);
      if (leg) {
        const ld = JSON.parse(leg);
        if (ld && ld.state && ld.state.veh === v) raw = leg;
      }
    }
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || !d.state || !d.state.front || !d.state.rear || !d.state.veh) return null;
    return d;
  } catch (e) { return null; }
};
SETUPS.hasDraft = function(veh){ return !!SETUPS.loadDraft(veh); };
SETUPS.saveDraft = function(source, targetVeh){
  const v = targetVeh || (typeof S !== "undefined" && S && S.vehicleType) || "formula";
  const rec = {
    v: 1,
    veh: v,
    savedAt: new Date().toISOString(),
    source: source || "auto",
    state: _captureFullSetupState()
  };
  rec.state.veh = v;
  const ok = _setupStorageSet(_vehStorageKey(SETUPS.draftKey, v), JSON.stringify(rec));
  _setupStorageDel(SETUPS.draftKey);
  SETUPS.setLastVeh(v);
  _syncDraftUiWidgets(rec);
  return ok;
};
SETUPS.clearDraft = function(veh){
  const v = veh || (typeof S !== "undefined" && S && S.vehicleType) || "formula";
  _setupStorageDel(_vehStorageKey(SETUPS.draftKey, v));
  _setupStorageDel(SETUPS.draftKey);
  _syncDraftUiWidgets();
  return true;
};

SETUPS.loadPin = function(veh){
  try {
    const v = veh || (typeof S !== "undefined" && S && S.vehicleType) || "formula";
    const raw = _setupStorageGet(_vehStorageKey(SETUPS.pinKey, v));
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || !d.state || !d.state.front || !d.state.rear || !d.state.veh) return null;
    return d;
  } catch (e) { return null; }
};
SETUPS.hasPin = function(veh){ return !!SETUPS.loadPin(veh); };
SETUPS.savePin = function(source, targetVeh){
  const v = targetVeh || (typeof S !== "undefined" && S && S.vehicleType) || "formula";
  const rec = {
    v: 1,
    veh: v,
    savedAt: new Date().toISOString(),
    source: source || "pin",
    state: _captureFullSetupState()
  };
  rec.state.veh = v;
  const ok = _setupStorageSet(_vehStorageKey(SETUPS.pinKey, v), JSON.stringify(rec));
  if (SETUPS.isAutoDraftEnabled()) _setupStorageSet(_vehStorageKey(SETUPS.draftKey, v), JSON.stringify(rec));
  SETUPS.setLastVeh(v);
  _syncDraftUiWidgets();
  return ok;
};
SETUPS.clearPin = function(veh){
  const v = veh || (typeof S !== "undefined" && S && S.vehicleType) || "formula";
  _setupStorageDel(_vehStorageKey(SETUPS.pinKey, v));
  _syncDraftUiWidgets();
  return true;
};
SETUPS.clearVehiclePersistence = function(veh){
  const v = veh || (typeof S !== "undefined" && S && S.vehicleType) || "formula";
  _setupStorageDel(_vehStorageKey(SETUPS.draftKey, v));
  _setupStorageDel(_vehStorageKey(SETUPS.pinKey, v));
  _setupStorageDel(SETUPS.draftKey);
  _syncDraftUiWidgets();
  return true;
};
SETUPS.hasSaved = function(veh){
  const v = veh || (typeof S !== "undefined" && S && S.vehicleType) || "formula";
  return SETUPS.hasPin(v) || (SETUPS.isAutoDraftEnabled() && SETUPS.hasDraft(v));
};
SETUPS.restoreVehicleIfSaved = function(veh){
  const v = veh || SETUPS.getLastVeh() || (typeof S !== "undefined" && S && S.vehicleType) || "formula";
  let rec = null, kind = null;
  if (SETUPS.isAutoDraftEnabled()) {
    rec = SETUPS.loadDraft(v);
    if (rec) kind = "draft";
  }
  if (!rec) {
    rec = SETUPS.loadPin(v);
    if (rec) kind = "pin";
  }
  if (!rec) { _syncDraftUiWidgets(); return { restored: false, reason: "empty" }; }
  SETUPS._restoringDraft = true;
  try {
    const ok = _applyFullSetupState(rec.state, { saveDraft: false });
    SETUPS.setLastVeh(v);
    _syncDraftUiWidgets(rec);
    if (typeof renderSetupPanel === "function" && typeof document !== "undefined" && document.getElementById && document.getElementById("setupOut")) {
      renderSetupPanel();
    }
    return { restored: ok, kind: kind, draft: rec };
  } finally {
    SETUPS._restoringDraft = false;
  }
};
SETUPS.restoreDraftIfPresent = function(){
  const v = SETUPS.getLastVeh() || (typeof S !== "undefined" && S && S.vehicleType) || "formula";
  const res = SETUPS.restoreVehicleIfSaved(v);
  if (res.restored) return res;
  try {
    const leg = _setupStorageGet(SETUPS.draftKey);
    if (leg) {
      const ld = JSON.parse(leg);
      if (ld && ld.state && ld.state.veh && SETUPS.isAutoDraftEnabled()) {
        SETUPS._restoringDraft = true;
        try {
          const ok = _applyFullSetupState(ld.state, { saveDraft: false });
          return { restored: ok, kind: "draft", draft: ld };
        } finally {
          SETUPS._restoringDraft = false;
        }
      }
    }
  } catch (e) {}
  return { restored: false, reason: "empty" };
};
function _syncDraftUiWidgets(){
  if (typeof document === "undefined" || !document.getElementById) return;
  const en = SETUPS.isAutoDraftEnabled();
  const curVeh = (typeof S !== "undefined" && S && S.vehicleType) ? S.vehicleType : "formula";
  const p = SETUPS.loadPin(curVeh);
  const d = SETUPS.loadDraft(curVeh);
  ["setupAutoDraftChk", "frAiAutoDraftChk"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.checked = en;
  });
  const unpin = document.getElementById("frAiUnpinBtn");
  if (unpin) unpin.style.display = (p || d) ? "" : "none";
  const vehDesc = document.getElementById("vehPresetDesc");
  const vp = (typeof VEHICLE_PRESETS !== "undefined" && curVeh) ? VEHICLE_PRESETS[curVeh] : null;
  if (vehDesc && vp) {
    vehDesc.textContent = "当前载入: " + vp.name + (p ? " [已固化调校]" : ((en && d) ? " [已保留调校]" : ""));
  }
  const st = document.getElementById("setupDraftStatus");
  if (st) {
    const rec = (en && d) ? d : p;
    if (p && !d) {
      st.textContent = `🔒 已固化为「${curVeh}」当前预设（切车型/刷新均保留；点「恢复出厂」可还原）。`;
    } else if (p && rec) {
      let tm = ""; try { tm = new Date(rec.savedAt).toLocaleTimeString("zh-CN"); } catch (e) { tm = rec.savedAt || ""; }
      st.textContent = `🔒 已固化「${curVeh}」+ 同步草稿（${tm}），切车不覆盖、刷新自动恢复。`;
    } else if (!en) {
      st.textContent = "已关闭自动草稿（仅显式「固化」的车型配置会保留，其余刷新回出厂）。";
    } else if (rec) {
      let tm = ""; try { tm = new Date(rec.savedAt).toLocaleTimeString("zh-CN"); } catch (e) { tm = rec.savedAt || ""; }
      st.textContent = `💾 已自动保留「${curVeh}」调校（${rec.source || "auto"} · ${tm}），切车再回/刷新均不丢。`;
    } else {
      st.textContent = `「${curVeh}」当前为出厂预设；应用 AI 方案 / 载入 / 固化后自动按车型分轨保存。`;
    }
  }
}
SETUPS.syncUiWidgets = _syncDraftUiWidgets;

/* —— 对比用的 KPI（label/unit/读法）。读法与右坞站、灵敏度扫描同源 —— */
const SETUP_KPI = [
  { k:"us",    label:"不足转向梯度",  unit:"°/g",    read:()=> (SIM.qsRes ? SIM.qsRes.usGrad : NaN) },
  { k:"rollg", label:"侧倾梯度",      unit:"°/g",    read:()=> (SIM.qsRes ? SIM.qsRes.rollGrad : NaN) },
  { k:"tlltd", label:"TLLTD 前轴占比", unit:"%",     read:()=> (SIM.qsRes ? SIM.qsRes.tlltd : NaN) },
  { k:"cgF",   label:"前外倾增益",    unit:"°/25mm", read:()=> sensSweepVal("front","cg") },
  { k:"bsF",   label:"前跳动转向",    unit:"°/25mm", read:()=> sensSweepVal("front","bs") },
  { k:"rcF",   label:"前侧倾中心高",  unit:"mm",     read:()=> sensMetricVal("front","rcH") },
  { k:"wrF",   label:"前轮端刚度",    unit:"N/mm",   read:()=> sensWheelRate("front") },
  { k:"cgR",   label:"后外倾增益",    unit:"°/25mm", read:()=> sensSweepVal("rear","cg") },
  { k:"bsR",   label:"后跳动转向",    unit:"°/25mm", read:()=> sensSweepVal("rear","bs") },
  { k:"rcR",   label:"后侧倾中心高",  unit:"mm",     read:()=> sensMetricVal("rear","rcH") },
  { k:"wrR",   label:"后轮端刚度",    unit:"N/mm",   read:()=> sensWheelRate("rear") },
  { k:"cam",   label:"外倾角",        unit:"°",      read:()=> sensMetricVal(S.axis,"cam") },
  { k:"toe",   label:"前束角",        unit:"°",      read:()=> sensMetricVal(S.axis,"toe") },
  { k:"scrub", label:"主销偏移距",    unit:"mm",     read:()=> sensMetricVal(S.axis,"scrub") },
  { k:"freq",  label:"簧载固有频率",  unit:"Hz",     read:()=>{ const m=sensSweepVal(S.axis,"mr");
      if(!isFinite(m)) return NaN; const kS=(S.axis==="front"?S.front.kS:S.rear.kS);
      const mS=(S.axis==="front"?S.front.mS:S.rear.mS); return mS>0 ? Math.sqrt(kS*m*m*1000/mS)/(2*Math.PI) : NaN; } },
];

function setupKpiSnapshot(){
  const o = {};
  SETUP_KPI.forEach(x=>{ const v = x.read(); o[x.k] = (typeof v === "number" && isFinite(v)) ? +v.toFixed(4) : null; });
  return o;
}
function setupListLoad(){
  try{
    const raw = localStorage.getItem(SETUPS.lsKey);
    const arr = raw ? JSON.parse(raw) : [];
    SETUPS.list = Array.isArray(arr) ? arr.filter(x=>x && x.id && x.name && x.front && x.rear).slice(0, SETUPS.max) : [];
  }catch(e){ SETUPS.list = []; }
  return SETUPS.list;
}
function setupListPersist(){
  try{ localStorage.setItem(SETUPS.lsKey, JSON.stringify(SETUPS.list)); return true; }
  catch(e){ return false; }   /* 配额满/隐私模式：不抛，由调用方提示 */
}
function setupSaveCurrent(name){
  const nm = (name || "").trim();
  if(!nm) return { ok:false, msg:"请先填方案名" };
  setupListLoad();
  const snap = _captureFullSetupState();
  const rec = Object.assign({
    id: "s" + Date.now().toString(36) + Math.random().toString(36).slice(2,6),
    name: nm, at: new Date().toISOString(), veh: S.vehicleType,
    /* seq：单调保存序号。只用 `at`（ISO 毫秒）排序在"同一毫秒内连存两条"时会并列，
       稳定排序退回列表原序（最新在前）⇒ 对比基准列会取成最新那条（实测踩到：
       三条方案同毫秒保存，基准列变成了 C）。序号彻底消除并列歧义。 */
    seq: SETUPS.list.reduce((m,r)=>Math.max(m, r.seq || 0), 0) + 1,
    wb:S.wb, hcg:S.hcg, hs:S.hs, mTotal:S.mTotal, mSprung:S.mSprung,
    /* 设计快照：整体 deepClone，与预设加载同一条路径（不逐个字段搬），并附带全车刹车/气动/减振/差速/胎状态 */
    front: deepClone(S.front), rear: deepClone(S.rear),
    kpi: setupKpiSnapshot(),
  }, {
    brkF: snap.brkF, absEnabled: snap.absEnabled, qs: snap.qs,
    bsU: snap.bsU, bsD: snap.bsD, kBS: snap.kBS, tireMuFromParams: snap.tireMuFromParams,
    sim: snap.sim, tireActive: snap.tireActive, ptDiff: snap.ptDiff, perfTiers: snap.perfTiers,
  });
  SETUPS.list.unshift(rec);
  if(SETUPS.list.length > SETUPS.max) SETUPS.list.length = SETUPS.max;   /* 淘汰最旧 */
  if(!setupListPersist()) return { ok:false, msg:"写入 localStorage 失败（配额满或隐私模式）" };
  if (SETUPS.isAutoDraftEnabled()) SETUPS.saveDraft("setup_save", S.vehicleType);
  return { ok:true, msg:`已存「${nm}」`, rec };
}
function setupLoadInto(id){
  const r = SETUPS.list.find(x=>x.id === id); if(!r) return false;
  SETUPS._loadingSetup = true;
  if (typeof CONFIG_STORE !== "undefined" && CONFIG_STORE) CONFIG_STORE.suspend();
  try {
    /* 与 loadVehiclePreset 同一路径：整车标量 + 两轴整体替换（+ 全车扩展调校状态） */
    S.vehicleType = r.veh;
    S.wb = r.wb; S.hcg = r.hcg; S.hs = r.hs; S.mTotal = r.mTotal; S.mSprung = r.mSprung;
    S.front = deepClone(r.front); S.rear = deepClone(r.rear);
    return _applyFullSetupState(r, { source: "setup_load" });
  } finally {
    if (typeof CONFIG_STORE !== "undefined" && CONFIG_STORE) CONFIG_STORE.resume();
    SETUPS._loadingSetup = false;
    if (typeof CONFIG_STORE !== "undefined" && CONFIG_STORE && !CONFIG_STORE.isSuspended()) {
      CONFIG_STORE.record("载入方案: " + r.name, null, { source: "setup" });
    }
  }
}
function setupDelete(id){
  setupListLoad();
  const i = SETUPS.list.findIndex(x=>x.id === id); if(i < 0) return false;
  SETUPS.list.splice(i,1); delete SETUPS.sel[id];
  setupListPersist();
  return true;
}
function setupCompareRows(){
  /* 基准列取**最早保存**的方案（而不是列表首个 = 最新）：
     "我们试了 A，再试 B"的直觉是拿 A 作基准看 B 差多少；列表展示仍最新在前，
     只有对比列序按保存序号升序（`seq` 单调递增，避免同毫秒保存时并列）。
     旧记录没有 seq 时回退按 `at` 排序。 */
  const sel = SETUPS.list.filter(r=>SETUPS.sel[r.id])
    .sort((a,b)=> ((a.seq||0) - (b.seq||0)) || String(a.at).localeCompare(String(b.at)));
  const ref = sel[0] || null;
  return { sel, ref, rows: SETUP_KPI.map(x=>({
    label:x.label, unit:x.unit,
    vals: sel.map(r=> (r.kpi && typeof r.kpi[x.k] === "number") ? r.kpi[x.k] : null)
  })) };
}

SETUPS.captureState = _captureFullSetupState;
SETUPS.applyState = _applyFullSetupState;
SETUPS.saveCurrent = setupSaveCurrent;
SETUPS.loadInto = setupLoadInto;
SETUPS.delete = setupDelete;
SETUPS.listLoad = setupListLoad;
SETUPS.renderPanel = renderSetupPanel;
if (typeof window !== "undefined") window.SETUPS = SETUPS;

/* —— 面板 —— */
function buildSetupPanel(host){
  const b = sec(host,"方案库与对比","SETUP LIBRARY & COMPARE",false,"pur");
  const wrap = E("div"); wrap.style.cssText = "padding:4px 10px 8px";
  b.appendChild(wrap);
  const hint = E("div","eng-status");
  hint.textContent = "保存命名方案（完整底盘/硬点/弹簧/ARB/第3元件/刹车/气动/差速/胎配方 + KPI 快照，跨刷新保留）。勾选 2~3 条生成对比表；载入可完整还原整车。";
  wrap.appendChild(hint);

  /* 工作草稿（刷新自动保留 / 清除并恢复出厂） */
  const drRow = E("div","eng-row");
  drRow.style.cssText = "flex-wrap:wrap;gap:4px;margin:2px 0";
  const drLb = E("label");
  drLb.style.cssText = "display:inline-flex;align-items:center;gap:4px;font:400 9px var(--font-ui);color:var(--ink-2);cursor:pointer;flex:1 1 auto";
  const drChk = E("input"); drChk.id = "setupAutoDraftChk"; drChk.type = "checkbox";
  drChk.checked = SETUPS.isAutoDraftEnabled();
  drChk.onchange = ()=>{
    SETUPS.setAutoDraftEnabled(drChk.checked);
    if (drChk.checked) SETUPS.saveDraft("manual_toggle", S.vehicleType);
  };
  drLb.appendChild(drChk); drLb.appendChild(document.createTextNode("切车/刷新自动保留"));
  const drSaveBtn = E("button","eng-btn"); drSaveBtn.id = "setupSaveDraftBtn"; drSaveBtn.textContent = "存草稿";
  drSaveBtn.style.flex = "0 0 48px";
  drSaveBtn.onclick = ()=>{ SETUPS.saveDraft("manual_draft", S.vehicleType); };
  const drClrBtn = E("button","eng-btn"); drClrBtn.id = "setupClearDraftBtn"; drClrBtn.textContent = "恢复此车出厂";
  drClrBtn.title = "清除当前车型的固化配置与工作草稿，恢复出厂默认值";
  drClrBtn.style.cssText = "flex:0 0 72px;color:var(--err)";
  drClrBtn.onclick = ()=>{
    const curVeh = S.vehicleType || "formula";
    if (typeof loadVehiclePreset === "function") loadVehiclePreset(curVeh, { factory: true });
    else SETUPS.clearVehiclePersistence(curVeh);
  };
  drRow.appendChild(drLb); drRow.appendChild(drSaveBtn); drRow.appendChild(drClrBtn);
  wrap.appendChild(drRow);
  const drSt = E("div","eng-status"); drSt.id = "setupDraftStatus";
  wrap.appendChild(drSt);

  /* 保存行 */
  const sv = E("div","eng-row");
  sv.appendChild(E("span","eng-lb w86","存为新方案"));
  const nm = E("input"); nm.id = "setupName"; nm.type = "text"; nm.placeholder = "如：LCA 内点外移 10mm";
  nm.style.cssText = "flex:1;min-width:0;background:var(--well);border:1px solid var(--glass-bd);border-radius:var(--r-sm);color:var(--ink-1);font:400 9.5px var(--font-ui);padding:3px 6px";
  const btn = E("button","eng-btn"); btn.id = "setupSave"; btn.textContent = "保存"; btn.style.flex = "0 0 44px";
  btn.onclick = ()=>{
    const r = setupSaveCurrent(nm.value);
    const st = document.getElementById("setupStatus");
    if(st) st.textContent = r.msg + (r.ok ? `（共 ${SETUPS.list.length} 条）` : "");
    if(r.ok){ nm.value = ""; renderSetupPanel(); }
  };
  sv.appendChild(nm); sv.appendChild(btn); wrap.appendChild(sv);

  const st = E("div","eng-status"); st.id = "setupStatus";
  st.textContent = "尚未保存任何方案。";
  wrap.appendChild(st);
  const out = E("div"); out.id = "setupOut"; wrap.appendChild(out);

  setupListLoad();
  renderSetupPanel();
  _syncDraftUiWidgets();
}

function renderSetupPanel(){
  const out = document.getElementById("setupOut"); if(!out) return;
  out.innerHTML = "";
  setupListLoad();
  const st = document.getElementById("setupStatus");
  if(st && SETUPS.list.length) st.textContent = `${SETUPS.list.length} 套方案（上限 ${SETUPS.max}，超出从最旧淘汰）`;
  if(!SETUPS.list.length) return;

  /* 方案列表：勾选（对比） / 载入 / 删除 */
  SETUPS.list.forEach(r=>{
    const row = E("div");
    row.style.cssText = "display:grid;grid-template-columns:16px 1fr 34px 18px;gap:4px;align-items:center;" +
                        "padding:3px 2px;border-top:1px solid var(--hairline)";
    const cb = E("input"); cb.type = "checkbox"; cb.checked = !!SETUPS.sel[r.id];
    cb.onchange = ()=>{
      const n = Object.keys(SETUPS.sel).filter(k=>SETUPS.sel[k]).length;
      if(cb.checked && n >= 3){ cb.checked = false; if(st) st.textContent = "一次最多对比 3 套（280px 栏宽下的可读性上限）"; return; }
      SETUPS.sel[r.id] = cb.checked; renderSetupPanel();
    };
    const lb = E("span",null,r.name);
    lb.style.cssText = "font:400 9.5px var(--font-ui);color:var(--ink-2);overflow:hidden;white-space:nowrap;text-overflow:ellipsis";
    lb.title = `${r.name} · ${r.veh} · ${new Date(r.at).toLocaleString("zh-CN")}`;
    const ld = E("button","eng-btn"); ld.textContent = "载入"; ld.style.cssText = "padding:2px 0!important;font-size:8.5px";
    ld.onclick = ()=>{
      const ok = setupLoadInto(r.id);
      if(st) st.textContent = ok ? `已载入「${r.name}」（设计已还原，读数已复算）` : "载入失败：记录不存在";
      if(ok){ if(typeof buildRight === "function") buildRight(); if(typeof updateReadouts === "function") updateReadouts(); }
    };
    const del = E("button","eng-btn"); del.textContent = "✕"; del.title = "删除该方案";
    del.style.cssText = "padding:2px 0!important;font-size:8.5px;color:var(--err)";
    del.onclick = ()=>{ if(setupDelete(r.id)) renderSetupPanel(); };
    row.appendChild(cb); row.appendChild(lb); row.appendChild(ld); row.appendChild(del);
    out.appendChild(row);
  });

  /* 对比表（列 = 方案，行 = KPI；Δ 相对第一列） */
  const { sel, ref, rows } = setupCompareRows();
  if(sel.length >= 2){
    const tbl = E("div");
    tbl.style.cssText = "margin-top:6px;border-top:1px solid var(--hairline)";
    const cols = `1fr repeat(${sel.length}, 50px)`;
    const hd = E("div");
    hd.style.cssText = `display:grid;grid-template-columns:${cols};gap:3px;padding:3px 2px;` +
                       "font:500 8px var(--font-ui);color:var(--ink-3);letter-spacing:.04em";
    hd.innerHTML = "<span>对比 KPI（Δ 相对第 1 列）</span>" + sel.map((r,i)=>
      `<span style="text-align:right;overflow:hidden;text-overflow:ellipsis" title="${r.name}">${i===0?"基准":("方案"+String.fromCharCode(65+i))}</span>`).join("");
    tbl.appendChild(hd);
    rows.forEach(x=>{
      const d = E("div");
      d.style.cssText = `display:grid;grid-template-columns:${cols};gap:3px;padding:2px;` +
                        "border-top:1px solid var(--hairline);font:400 8.5px var(--font-mono);align-items:baseline";
      const nmEl = E("span",null,x.label);
      nmEl.style.cssText = "overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--ink-2)";
      d.appendChild(nmEl);
      const v0 = x.vals[0];
      x.vals.forEach((v,i)=>{
        const c = E("b");
        if(v == null){ c.textContent = "—"; c.style.color = "var(--ink-3)"; }
        else if(i === 0){ c.textContent = fmt(v, 2); c.style.color = "var(--ink-1)"; }
        else{
          const dv = (v0 != null) ? v - v0 : NaN;
          c.textContent = fmt(v, 2);
          c.title = isFinite(dv) ? ("Δ " + (dv>=0?"+":"") + dv.toFixed(3) + " " + x.unit) : "";
          /* |Δ| 超过基准 5% 或绝对量显著时标黄，便于一眼看出哪套真的不同 */
          const big = isFinite(dv) && v0 != null && (Math.abs(v0) > 1e-6 ? Math.abs(dv/v0) > 0.05 : Math.abs(dv) > 0.01);
          c.style.color = big ? "var(--warn)" : "var(--ink-3)";
        }
        c.style.textAlign = "right"; c.style.fontWeight = "400";
        d.appendChild(c);
      });
      tbl.appendChild(d);
    });
    out.appendChild(tbl);
    const ex = E("button","eng-run"); ex.textContent = "导出对比 CSV";
    ex.style.marginTop = "4px"; ex.onclick = exportSetupCompareCsv;
    out.appendChild(ex);
    if(ref) { /* 参考列提示 */ }
  } else if(SETUPS.list.length >= 2){
    const t = E("div","eng-status"); t.textContent = "勾选 2~3 条方案即可生成对比表。";
    out.appendChild(t);
  }
}

function exportSetupCompareCsv(){
  const { sel, rows } = setupCompareRows();
  if(sel.length < 2) return;
  const q = s => '"' + String(s == null ? "" : s).replace(/"/g,'""') + '"';
  const head = ["KPI", "单位", ...sel.map(r=>r.name + " (" + new Date(r.at).toLocaleString("zh-CN") + ")")].map(q).join(",");
  const body = rows.map(x => [q(x.label), q(x.unit), ...x.vals.map(v => q(v == null ? "" : v))].join(",")).join("\r\n");
  const veh = ["车型", "轴距mm", "整车质量kg", "簧载质量kg", "前kS", "后kS", "前ARB", "后ARB"];
  const vehRows = sel.map(r => [q(r.name), q(r.wb), q(r.mTotal), q(r.mSprung),
    q(r.front && r.front.kS), q(r.rear && r.rear.kS),
    q(r.front && r.front.arb && r.front.arb.d), q(r.rear && r.rear.arb && r.rear.arb.d)].join(",")).join("\r\n");
  const csv = "\ufeff" + "LABSUS 方案对比\r\n" + head + "\r\n" + body +
              "\r\n\r\n方案参数\r\n" + veh.map(q).join(",") + "\r\n" + vehRows + "\r\n";
  try{
    const blob = new Blob([csv], {type:"text/csv;charset=utf-8"});
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "LABSUS_方案对比_" + new Date().toISOString().slice(0,10) + ".csv";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
    const st = document.getElementById("setupStatus");
    if(st) st.textContent = `已导出 ${sel.length} 套方案的对比 CSV（${rows.length} 项 KPI）`;
  }catch(e){
    const st = document.getElementById("setupStatus");
    if(st) st.textContent = "导出失败：" + e.message;
  }
}
window.exportSetupCompareCsv = exportSetupCompareCsv;

/* ═══════════════════════════════════════════════════════════════════════════
   M12（2026-09-20）· E12 双参数交互扫描（2-PARAMETER INTERACTION SWEEP）
   ───────────────────────────────────────────────────────────────────────────
   单参数扫描（T1-1）回答"哪个杠杆最划算"，但它有一个隐含前提：**参数之间相互独立**。
   真车上这个前提经常不成立——最典型的是"前 ARB × 前弹簧刚度"（都改前轴侧倾刚度，
   边际效应互相吃掉）、"硬点高度 × 弹簧刚度"（改运动速比）。此时单参数扫描的排序会误导：
   两个各自"很有效"的参数，一起调可能几乎没有额外收益。

   本面板做二维网格扫描（n×n，n=3/5/7），并给出**交互强度**：
     主效应  mainX = f(x_max) − f(x_min)   （Y 取基准行）
             mainY = f(y_max) − f(y_min)   （X 取基准列）
     交互项  I = [f(++,+) − f(+,−)] − [f(−,+) − f(−,−)]   （差分之差）
     相对强度 = |I| / max(|mainX|, |mainY|)
   判定：<20% 基本独立（单参数结论可信）；20~50% 中等耦合；>50% 强耦合
   （**单参数扫描会误导，必须以本网格为准**）。

   纪律与 T1-1 一致：本地 rebuild() 零引擎往返；目标量取值与右坞站读数同源；
   扫完**精确还原**两个参数并复算（放在 finally，中途出错也还原）；结果存 SIM.sens2Res。
   代价：n² 次 rebuild（5×5=25 次），状态栏给出实际耗时。
   ═══════════════════════════════════════════════════════════════════════════ */
const SENS2 = { xKey:"arb.front", yKey:"kS.front", dx:10, dy:20, n:5, objKey:"us", res:null };

function buildSens2Panel(host){
  const b = sec(host,"双参数交互扫描","2-PARAMETER INTERACTION",true,"pur");
  const wrap = E("div"); wrap.style.cssText = "padding:4px 10px 8px";
  b.appendChild(wrap);
  const hint = E("div","eng-status");
  hint.textContent = "两个参数同时扫成网格，并算出交互强度：它告诉你单参数扫描的排序是否可信。n×n 次本地复算，扫完精确还原。";
  wrap.appendChild(hint);

  const plist = sensParamList();
  const mkSel = (label, id, val) => {
    const r = E("div","eng-row");
    r.appendChild(E("span","eng-lb w86",label));
    const s = E("select","eng-input"); s.id = id;
    /* 选项文案必须**参数名在前**：左栏只有 280px，<option> 被截断时只剩前缀——
       旧写法 `分组 · 参数名 [单位]` 截断后只剩"弹簧与稳定杆"，根本看不出选的是哪个参数。 */
    plist.forEach(p=>{ const op=E("option",null,p.label+" ["+p.unit+"] · "+p.g); op.value=p.key; s.appendChild(op); });
    s.value = val; r.appendChild(s); wrap.appendChild(r);
    return s;
  };
  const xSel = mkSel("X 轴参数", "sens2X", SENS2.xKey);
  const ySel = mkSel("Y 轴参数", "sens2Y", SENS2.yKey);
  const dr = E("div","eng-row");
  dr.appendChild(E("span","eng-lb w86","± 步长 X / Y"));
  const dxInp = E("input","eng-input"); dxInp.id="sens2Dx"; dxInp.type="number"; dxInp.min="0"; dxInp.style.flex="1";
  const dyInp = E("input","eng-input"); dyInp.id="sens2Dy"; dyInp.type="number"; dyInp.min="0"; dyInp.style.flex="1";
  dr.appendChild(dxInp); dr.appendChild(dyInp); wrap.appendChild(dr);
  const nr = E("div","eng-row"); nr.appendChild(E("span","eng-lb w86","点数/轴 n"));
  const nSel = E("select","eng-input"); nSel.id="sens2N"; nSel.style.flex="1";
  [3,5,7].forEach(k=>{ const op=E("option",null,k+" × "+k+" = "+(k*k)+" 次"); op.value=String(k); nSel.appendChild(op); });
  nSel.value = String(SENS2.n); nr.appendChild(nSel); wrap.appendChild(nr);
  const orow = E("div","eng-row"); orow.appendChild(E("span","eng-lb w86","目标量"));
  const objSel = E("select","eng-input"); objSel.id="sens2Obj"; objSel.style.flex="1";
  SENS_OBJ.forEach(o=>{ const op=E("option",null,o.label+" ["+o.unit+"]"); op.value=o.key; objSel.appendChild(op); });
  objSel.value = SENS2.objKey; orow.appendChild(objSel); wrap.appendChild(orow);

  const syncDefault = (sel, inp, isX) => {
    const p = sensParamByKey(sel.value); if(!p) return;
    inp.value = String(p.dDef != null ? p.dDef : 10);
    if(isX){ SENS2.xKey = sel.value; SENS2.dx = parseFloat(inp.value)||0; }
    else   { SENS2.yKey = sel.value; SENS2.dy = parseFloat(inp.value)||0; }
  };
  xSel.onchange = ()=> syncDefault(xSel, dxInp, true);
  ySel.onchange = ()=> syncDefault(ySel, dyInp, false);
  nSel.onchange = ()=>{ SENS2.n = parseInt(nSel.value,10); };
  objSel.onchange = ()=>{ SENS2.objKey = objSel.value; };
  syncDefault(xSel, dxInp, true); syncDefault(ySel, dyInp, false);

  const run = E("button","eng-run"); run.id="sens2Run"; run.textContent="运行交互扫描 INTERACTION";
  run.onclick = ()=>{
    SENS2.dx = parseFloat(dxInp.value)||0; SENS2.dy = parseFloat(dyInp.value)||0;
    SENS2.n = parseInt(nSel.value,10); SENS2.objKey = objSel.value;
    SENS2.xKey = xSel.value; SENS2.yKey = ySel.value;
    runSens2Sweep();
  };
  wrap.appendChild(run);
  const st = E("div","eng-status"); st.id="sens2Status";
  st.textContent = "尚未运行。默认给出「前 ARB 直径 × 前主弹簧刚度」——两者都改前轴侧倾刚度，是最典型的耦合对。";
  wrap.appendChild(st);
  const cv = E("canvas"); cv.id="sens2Chart";
  cv.width=520; cv.height=300;
  cv.style.cssText = "width:100%;height:auto;margin-top:5px;background:var(--well);border:1px solid var(--hairline);border-radius:var(--r-sm)";
  wrap.appendChild(cv);
}
window.buildSens2Panel = buildSens2Panel;

function runSens2Sweep(){
  const P = sensParamByKey(SENS2.xKey), Q = sensParamByKey(SENS2.yKey);
  const obj = SENS_OBJ.find(o=>o.key === SENS2.objKey) || SENS_OBJ[0];
  const st = document.getElementById("sens2Status");
  if(!P || !Q || !obj){ if(st) st.textContent = "参数或目标量无效。"; return null; }
  if(P.key === Q.key){ if(st) st.textContent = "X 与 Y 不能是同一个参数（那样只会得到对角线）。"; return null; }
  const n = Math.max(3, Math.min(7, (SENS2.n|0) % 2 ? (SENS2.n|0) : 5));
  const bxp = P.get(), byq = Q.get();
  const lin = (c, d) => { const o=[]; for(let i=0;i<n;i++) o.push(c + (i/(n-1)*2-1)*d); return o; };
  const xs = lin(bxp, SENS2.dx), ys = lin(byq, SENS2.dy);
  /* 钳位检测：setter 可能拒收（最典型：ARB 直径 ≥ 0，基准 0 时 −Δ 全被夹到 0）。
     某轴若有 ≥2 个点落到同一处，网格就不正交、交互项会系统性偏小——必须如实报出，
     而不是把带缺陷的网格当成有效结论。 */
  const probeClamp = (par, vals, base) => {
    const out = [];
    vals.forEach(v=>{ par.set(v); out.push(Math.abs(par.get() - v) > 1e-6); });
    par.set(base);
    return out;
  };
  const ncx = probeClamp(P, xs, bxp).filter(Boolean).length;
  const ncy = probeClamp(Q, ys, byq).filter(Boolean).length;
  const now = ()=> (typeof performance!=="undefined" && performance.now) ? performance.now() : Date.now();
  const t0 = now();
  const M = [];
  if (typeof CONFIG_STORE !== "undefined" && CONFIG_STORE) CONFIG_STORE.suspend();
  try{
    for(let j=0;j<n;j++){
      const row = [];
      for(let i=0;i<n;i++){
        P.set(xs[i]); Q.set(ys[j]); rebuild();
        const v = obj.read();
        row.push((typeof v==="number" && isFinite(v)) ? v : NaN);
      }
      M.push(row);
    }
  } finally {
    /* 无论中途是否出错，两个参数都必须精确还原（与 T1-1 同一条纪律） */
    P.set(bxp); Q.set(byq); rebuild(); refreshDerived(true);
    if (typeof CONFIG_STORE !== "undefined" && CONFIG_STORE) CONFIG_STORE.resume();
  }
  const flat = M.flat().filter(v=>isFinite(v));
  if(!flat.length){ if(st) st.textContent = "网格内目标量全部不可用（当前工况下该目标无定义）。"; return null; }
  const mid = (n-1)>>1;
  const mainX = M[mid][n-1] - M[mid][0];
  const mainY = M[n-1][mid] - M[0][mid];
  const inter = (M[n-1][n-1] - M[n-1][0]) - (M[0][n-1] - M[0][0]);
  const scale = Math.max(Math.abs(mainX), Math.abs(mainY), 1e-12);
  const res = {
    xKey:P.key, xLabel:P.label, xUnit:P.unit, xBase:+bxp.toFixed(4), dx:SENS2.dx, xs,
    yKey:Q.key, yLabel:Q.label, yUnit:Q.unit, yBase:+byq.toFixed(4), dy:SENS2.dy, ys,
    objKey:obj.key, objLabel:obj.label, objUnit:obj.unit,
    M, n, min:Math.min.apply(null,flat), max:Math.max.apply(null,flat),
    mainX, mainY, inter, rel:Math.abs(inter)/scale,
    /* 钳位计数：某轴被 setter 夹住的点数（≥2 即网格非正交、交互项会系统性偏小） */
    clamped:{ x:ncx, y:ncy, n },
    ms: now()-t0, at:new Date().toISOString(),
  };
  SENS2.res = res; SIM.sens2Res = res;
  renderSens2Result(res);
  return res;
}
window.runSens2Sweep = runSens2Sweep;

/* 交互强度判定（单一真源：面板与设计报告共用，避免两处阈值漂移） */
function sens2Verdict(rel){
  return rel < 0.20 ? "两参数基本独立（单参数扫描结论可信）"
       : (rel < 0.50 ? "中等耦合（排序仍可用，但幅度会偏）"
                     : "强耦合（单参数扫描会误导，以本网格为准）");
}
window.sens2Verdict = sens2Verdict;

function renderSens2Result(res){
  const st = document.getElementById("sens2Status");
  if(st){
    st.textContent =
      `X ${res.xLabel} ±${res.dx}${res.xUnit} × Y ${res.yLabel} ±${res.dy}${res.yUnit} · `
      + `${res.n}×${res.n} · 目标 ${res.objLabel} [${res.objUnit}] · `
      + (res.ms<1 ? "<1" : Math.round(res.ms)) + `ms\n`
      + `主效应 X ${res.mainX>=0?"+":""}${res.mainX.toFixed(4)} / Y ${res.mainY>=0?"+":""}${res.mainY.toFixed(4)} · `
      + `交互项 ${res.inter>=0?"+":""}${res.inter.toFixed(4)}（相对强度 ${(res.rel*100).toFixed(0)}%）→ ${sens2Verdict(res.rel)}\n`
      + `区间 ${fmt(res.min,3)} ~ ${fmt(res.max,3)} ${res.objUnit} · 两参数已精确还原 `
      + `(${fmt(res.xBase,2)} / ${fmt(res.yBase,2)})`
      /* 钳位警告：ARB 直径这类"≥0"参数在基准 0 附近扫 ±Δ 时，负半轴全被夹到 0
         ⇒ 该轴出现重复列/行，网格不再正交、交互项偏小。不提示就等于给人假结论。 */
      + ((res.clamped && (res.clamped.x >= 2 || res.clamped.y >= 2))
          ? `\n⚠ 钳位警告：${res.clamped.x >= 2 ? `X 轴 ${res.clamped.x}/${res.n} 点` : ""}`
            + `${(res.clamped.x >= 2 && res.clamped.y >= 2) ? "、" : ""}`
            + `${res.clamped.y >= 2 ? `Y 轴 ${res.clamped.y}/${res.n} 点` : ""}`
            + `被参数 setter 夹住（如 ARB 直径 ≥ 0）⇒ 网格非正交、交互项会偏小。`
            + `请把基准值移到区间中部，或收窄 ±Δ。`
          : "");
  }
  drawSens2Chart(res);
}

function drawSens2Chart(res){
  const cv = document.getElementById("sens2Chart"); if(!cv) return;
  const ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  const L=8, R=8, T=24, B=42;
  const gw = W-L-R, gh = H-T-B;
  ctx.clearRect(0,0,W,H);
  const n = res.n, cw = gw/n, ch = gh/n;
  const span = Math.max(1e-12, res.max - res.min);
  for(let j=0;j<n;j++){
    for(let i=0;i<n;i++){
      const v = res.M[j][i];
      const x = L + i*cw, y = T + (n-1-j)*ch;      /* Y 轴向上增大 */
      let fill, fg, txt;
      if(!isFinite(v)){ fill="rgba(120,130,145,.18)"; fg="rgba(180,190,205,.75)"; txt="—"; }
      else{
        const t = (v - res.min)/span;              /* 0..1：低=蓝 → 高=橙 */
        fill = `rgba(${Math.round(70+t*175)},${Math.round(120-t*40)},${Math.round(190-t*120)},.62)`;
        fg = "rgba(12,16,22,.92)"; txt = fmt(v,2);
      }
      ctx.fillStyle = fill; ctx.fillRect(x, y, cw-1, ch-1);
      if(n <= 5){
        ctx.fillStyle = fg; ctx.font = "600 10px ui-monospace,monospace";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(txt, x + cw/2, y + ch/2);
      }
    }
  }
  if(n % 2 === 1){                                  /* 基准格（两参数当前值）描边 */
    const b = (n-1)>>1;
    ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 1.5;
    ctx.strokeRect(L + b*cw + .5, T + (n-1-b)*ch + .5, cw-2, ch-2);
  }
  ctx.fillStyle = "rgba(200,210,225,.95)"; ctx.font = "500 10px sans-serif";
  ctx.textAlign = "left"; ctx.textBaseline = "top";
  ctx.fillText(`↑ Y ${res.yLabel}  ${fmt(res.ys[0],1)} → ${fmt(res.ys[n-1],1)} ${res.yUnit}`, 4, 2);
  ctx.textAlign = "center";
  ctx.fillText(`X ${res.xLabel}  ${fmt(res.xs[0],1)} → ${fmt(res.xs[n-1],1)} ${res.xUnit}`, L + gw/2, H-B+16);
  ctx.textAlign = "left"; ctx.font = "400 9px sans-serif"; ctx.fillStyle = "rgba(160,170,185,.9)";
  ctx.fillText(`${res.objLabel}：低 ${fmt(res.min,3)} / 高 ${fmt(res.max,3)} ${res.objUnit}`
             + `（白框 = 当前基准）`, 4, H-14);
}
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ SENS, SENS_OBJ, sensSweepVal, sensMetricVal, sensWheelRate, sensParamList, sensParamByKey, buildSensitivityPanel, renderSensResult, drawSensChart, runSensitivitySweep, SETUPS, _setupStorageGet, _setupStorageSet, _setupStorageDel, _captureFullSetupState, _applyFullSetupState, _vehStorageKey, _syncDraftUiWidgets, SETUP_KPI, setupKpiSnapshot, setupListLoad, setupListPersist, setupSaveCurrent, setupLoadInto, setupDelete, setupCompareRows, buildSetupPanel, renderSetupPanel, exportSetupCompareCsv, SENS2, buildSens2Panel, runSens2Sweep, sens2Verdict, renderSens2Result, drawSens2Chart });
