"use strict";
/* 液态玻璃双主题：自动跟随系统偏好，手动切换后持久化 */
function applyTheme(t){
  document.documentElement.setAttribute("data-theme",t);
  try{localStorage.setItem("labsus-theme",t);}catch(e){}
  Object.assign(C,PAL[t]);
  const tg=document.getElementById("themeTg");
  if(tg)tg.title=t==="light"?"当前浅色 · 点击切换深色":"当前深色 · 点击切换浅色";
}
(function initTheme(){
  let t=null;try{t=localStorage.getItem("labsus-theme");}catch(e){}
  if(t!=="light"&&t!=="dark")t=(window.matchMedia&&matchMedia("(prefers-color-scheme: light)").matches)?"light":"dark";
  applyTheme(t);
  const tg=document.getElementById("themeTg");
  if(tg)tg.onclick=()=>applyTheme(document.documentElement.getAttribute("data-theme")==="light"?"dark":"light");
})();

/* =====================================================================
   LABSUS 综合性能评价与AI调校诊断引擎 (Evaluation Engine)
   ===================================================================== */
const EVAL_BENCHMARKS = {
  camberGainF:     { name: "前外倾增益 (Camber Gain)", target: "0.04 ~ 0.08 °/mm", unit: "°/mm", eval: v => (v >= 0.04 && v <= 0.08 ? 'good' : (v >= 0.02 && v <= 0.11 ? 'warn' : 'bad')), desc: "过弯侧倾时补偿接地面积，过小易推头，过大影响制动" },
  camberGainR:     { name: "后外倾增益 (Camber Gain)", target: "0.03 ~ 0.07 °/mm", unit: "°/mm", eval: v => (v >= 0.03 && v <= 0.07 ? 'good' : (v >= 0.015 && v <= 0.09 ? 'warn' : 'bad')), desc: "后轴侧倾附着力支撑，保障高速稳定性" },
  bumpSteerF:      { name: "前跳动转向 (Bump Steer)", target: "< 0.02 °/mm", unit: "°/mm", eval: v => (Math.abs(v) <= 0.02 ? 'good' : (Math.abs(v) <= 0.05 ? 'warn' : 'bad')), desc: "路面颠簸时方向稳定性，过大会引起车头晃动" },
  bumpSteerR:      { name: "后跳动转向 (Bump Steer)", target: "0.00 ~ +0.03 °/mm", unit: "°/mm", eval: v => (v >= 0.0 && v <= 0.03 ? 'good' : (v >= -0.01 && v <= 0.05 ? 'warn' : 'bad')), desc: "跳动后束角变化，轻微压下前束增加高速稳定性" },
  rcHeightF:       { name: "前侧倾中心高度 (Roll Center)", target: "30 ~ 75 mm", unit: "mm", eval: v => (v >= 30 && v <= 75 ? 'good' : (v >= 10 && v <= 100 ? 'warn' : 'bad')), desc: "前轴侧向力几何传递高度，过高易千斤顶效应" },
  rcHeightR:       { name: "后侧倾中心高度 (Roll Center)", target: "45 ~ 95 mm", unit: "mm", eval: v => (v >= 45 && v <= 95 ? 'good' : (v >= 20 && v <= 120 ? 'warn' : 'bad')), desc: "后轴侧倾中心应高于前轴，形成自然前倾侧倾轴线" },
  antiDiveF:       { name: "前抗点头率 (Anti-Dive)", target: "20% ~ 40%", unit: "%", eval: v => (v >= 20 && v <= 40 ? 'good' : (v >= 10 && v <= 55 ? 'warn' : 'bad')), desc: "制动时前悬架抗压缩几何能力，抑制俯仰" },
  antiSquatR:      { name: "后抗下蹲率 (Anti-Squat)", target: "30% ~ 60%", unit: "%", eval: v => (v >= 30 && v <= 60 ? 'good' : (v >= 15 && v <= 80 ? 'warn' : 'bad')), desc: "加速时后悬架抗压缩几何能力，防止重心塌陷" },
  scrubRadiusF:    { name: "前磨地半径 (Scrub Radius)", target: "5 ~ 25 mm", unit: "mm", eval: v => (v >= 5 && v <= 25 ? 'good' : (v >= -5 && v <= 40 ? 'warn' : 'bad')), desc: "方向盘路感反馈与制动跑偏容限" },
  casterTrailF:    { name: "前主销拖距 (Caster Trail)", target: "15 ~ 35 mm", unit: "mm", eval: v => (v >= 15 && v <= 35 ? 'good' : (v >= 5 && v <= 45 ? 'warn' : 'bad')), desc: "轮胎回正力矩杠杆，过大导致打方向沉重" },
  motionRatioF:    { name: "前安装比 (Motion Ratio)", target: "0.65 ~ 0.85", unit: "", eval: v => (v >= 0.65 && v <= 0.85 ? 'good' : (v >= 0.5 && v <= 0.95 ? 'warn' : 'bad')), desc: "弹簧避震器杠杆效率，推荐接近线性" },
  motionRatioR:    { name: "后安装比 (Motion Ratio)", target: "0.70 ~ 0.90", unit: "", eval: v => (v >= 0.70 && v <= 0.90 ? 'good' : (v >= 0.55 && v <= 1.0 ? 'warn' : 'bad')), desc: "后轴弹簧避震器杠杆效率" },
  wheelRateF:      { name: "前轮端刚度 (Wheel Rate)", target: "30 ~ 70 N/mm", unit: "N/mm", eval: v => (v >= 30 && v <= 70 ? 'good' : (v >= 20 && v <= 90 ? 'warn' : 'bad')), desc: "前悬架对路面垂直支撑刚度" },
  wheelRateR:      { name: "后轮端刚度 (Wheel Rate)", target: "35 ~ 75 N/mm", unit: "N/mm", eval: v => (v >= 35 && v <= 75 ? 'good' : (v >= 25 && v <= 95 ? 'warn' : 'bad')), desc: "后悬架对路面垂直支撑刚度" },
  /* 偏频目标带：2026-11-19 按 FSAE 实车口径重定（原 1.8~3.2 / 2.0~3.5 是乘用车带）。
     FSAE 车簧载质量小、赛道平整，普遍跑 3~5 Hz；formula 预设实测 4.56 / 5.15 Hz
     在原带里被判"越界"，属**口径错误**而非车偏硬。后轴仍保持比前轴高 ~10%。 */
  rideFreqF:       { name: "前偏频 (Ride Frequency)", target: "3.0 ~ 5.0 Hz", unit: "Hz", eval: v => (v >= 3.0 && v <= 5.0 ? 'good' : (v >= 2.5 && v <= 5.6 ? 'warn' : 'bad')), desc: "赛车前轴垂向固有振动频率（FSAE 口径 3~5 Hz）" },
  rideFreqR:       { name: "后偏频 (Ride Frequency)", target: "3.2 ~ 5.3 Hz", unit: "Hz", eval: v => (v >= 3.2 && v <= 5.3 ? 'good' : (v >= 2.6 && v <= 5.9 ? 'warn' : 'bad')), desc: "后偏频通常比前偏频高 10%~15% 消除平顺颠簸（FSAE 口径 3.2~5.3 Hz）" },
  dampingRatioF:   { name: "前阻尼比 (Damping Ratio)", target: "0.55 ~ 0.75", unit: "", eval: v => (v >= 0.55 && v <= 0.75 ? 'good' : (v >= 0.4 && v <= 0.85 ? 'warn' : 'bad')), desc: "前轴振动衰减能力，防止多余弹跳" },
  dampingRatioR:   { name: "后阻尼比 (Damping Ratio)", target: "0.60 ~ 0.80", unit: "", eval: v => (v >= 0.60 && v <= 0.80 ? 'good' : (v >= 0.45 && v <= 0.90 ? 'warn' : 'bad')), desc: "后轴振动衰减能力" },
  rollStiffnessPct:{ name: "前侧倾刚度占比 (F/T Roll)", target: "48% ~ 58%", unit: "%", eval: v => (v >= 48 && v <= 58 ? 'good' : (v >= 40 && v <= 65 ? 'warn' : 'bad')), desc: "决定稳态过弯平衡：>55% 趋向不足转向，<48% 趋向过度" },
  ackermannPct:    { name: "阿克曼转向百分比 (Ackermann)", target: "30% ~ 80%", unit: "%", eval: v => (v == null ? 'warn' : (v >= 30 && v <= 80 ? 'good' : (v >= 10 && v <= 100 ? 'warn' : 'bad'))), desc: "高速赛车通常采用 40%~60% 减少外侧胎拖拽；未从转向扫掠计算时显示 —（不再给出假数据）" },
  usGradient:      { name: "稳态不足转向梯度 (US Gradient)", target: "0.2 ~ 2.0 °/g", unit: "°/g", eval: v => (v == null ? 'warn' : (v >= 0.2 && v <= 2.0 ? 'good' : (v >= 0.05 && v <= 3.5 ? 'warn' : 'bad'))), desc: "底盘开发第一 KPI：前后轴侧偏角差随侧向加速度的斜率；正=不足转向，负=过度。含轮胎载荷敏感性；高 μ 胎组梯度天然偏小（可×μ归一比较）；|gy|<0.02g 时显示 —" }
};

/* 车型自适应评价目标带（Phase 2.3）：保留 EVAL_BENCHMARKS 作为 formula 基准契约，
   针对 gt3 / gt3_sport / baja 返回匹配各自重量、行程与赛用定位的 KPI 目标区间。 */
function getEvalBenchmarks(vehicleType) {
  const vt = String(vehicleType || "formula").toLowerCase();
  const cloneMap = (overrides) => {
    const out = {};
    for (const k in EVAL_BENCHMARKS) out[k] = EVAL_BENCHMARKS[k];
    for (const k in overrides) out[k] = Object.assign({}, EVAL_BENCHMARKS[k], overrides[k]);
    return out;
  };
  if (vt === "gt3") {
    return cloneMap({
      camberGainF:      { target: "0.03 ~ 0.07 °/mm", eval: v => (v >= 0.03 && v <= 0.07 ? 'good' : (v >= 0.015 && v <= 0.095 ? 'warn' : 'bad')) },
      camberGainR:      { target: "0.025 ~ 0.06 °/mm", eval: v => (v >= 0.025 && v <= 0.06 ? 'good' : (v >= 0.01 && v <= 0.085 ? 'warn' : 'bad')) },
      rcHeightF:        { target: "25 ~ 70 mm", eval: v => (v >= 25 && v <= 70 ? 'good' : (v >= 5 && v <= 95 ? 'warn' : 'bad')) },
      rcHeightR:        { target: "40 ~ 90 mm", eval: v => (v >= 40 && v <= 90 ? 'good' : (v >= 15 && v <= 115 ? 'warn' : 'bad')) },
      wheelRateF:       { target: "55 ~ 130 N/mm", eval: v => (v >= 55 && v <= 130 ? 'good' : (v >= 35 && v <= 165 ? 'warn' : 'bad')) },
      wheelRateR:       { target: "65 ~ 150 N/mm", eval: v => (v >= 65 && v <= 150 ? 'good' : (v >= 40 && v <= 185 ? 'warn' : 'bad')) },
      rideFreqF:        { target: "1.8 ~ 3.2 Hz", eval: v => (v >= 1.8 && v <= 3.2 ? 'good' : (v >= 1.4 && v <= 3.7 ? 'warn' : 'bad')), desc: "GT3 赛道房车前轴垂向固有频率（含下压力车高维持需求）" },
      rideFreqR:        { target: "2.0 ~ 3.5 Hz", eval: v => (v >= 2.0 && v <= 3.5 ? 'good' : (v >= 1.6 && v <= 4.0 ? 'warn' : 'bad')), desc: "GT3 后轴垂向固有频率（略高于前轴避免俯仰耦合）" },
      rollStiffnessPct: { target: "50% ~ 62%", eval: v => (v >= 50 && v <= 62 ? 'good' : (v >= 42 && v <= 68 ? 'warn' : 'bad')) }
    });
  }
  if (vt === "gt3_sport") {
    return cloneMap({
      camberGainF:      { target: "0.02 ~ 0.06 °/mm", eval: v => (v >= 0.02 && v <= 0.06 ? 'good' : (v >= 0.01 && v <= 0.08 ? 'warn' : 'bad')) },
      camberGainR:      { target: "0.02 ~ 0.055 °/mm", eval: v => (v >= 0.02 && v <= 0.055 ? 'good' : (v >= 0.01 && v <= 0.075 ? 'warn' : 'bad')) },
      wheelRateF:       { target: "35 ~ 95 N/mm", eval: v => (v >= 35 && v <= 95 ? 'good' : (v >= 22 && v <= 125 ? 'warn' : 'bad')) },
      wheelRateR:       { target: "40 ~ 110 N/mm", eval: v => (v >= 40 && v <= 110 ? 'good' : (v >= 25 && v <= 140 ? 'warn' : 'bad')) },
      rideFreqF:        { target: "1.5 ~ 2.8 Hz", eval: v => (v >= 1.5 && v <= 2.8 ? 'good' : (v >= 1.2 && v <= 3.2 ? 'warn' : 'bad')), desc: "街道运动型前偏频（兼顾支撑与颠簸滤振）" },
      rideFreqR:        { target: "1.7 ~ 3.0 Hz", eval: v => (v >= 1.7 && v <= 3.0 ? 'good' : (v >= 1.35 && v <= 3.5 ? 'warn' : 'bad')), desc: "街道运动型后偏频" }
    });
  }
  if (vt === "baja") {
    return cloneMap({
      camberGainF:      { target: "0.015 ~ 0.05 °/mm", eval: v => (v >= 0.015 && v <= 0.05 ? 'good' : (v >= 0.005 && v <= 0.075 ? 'warn' : 'bad')) },
      camberGainR:      { target: "0.015 ~ 0.045 °/mm", eval: v => (v >= 0.015 && v <= 0.045 ? 'good' : (v >= 0.005 && v <= 0.065 ? 'warn' : 'bad')) },
      bumpSteerF:       { target: "< 0.04 °/mm", eval: v => (Math.abs(v) <= 0.04 ? 'good' : (Math.abs(v) <= 0.08 ? 'warn' : 'bad')) },
      bumpSteerR:       { target: "-0.01 ~ +0.04 °/mm", eval: v => (v >= -0.01 && v <= 0.04 ? 'good' : (v >= -0.03 && v <= 0.07 ? 'warn' : 'bad')) },
      rcHeightF:        { target: "60 ~ 140 mm", eval: v => (v >= 60 && v <= 140 ? 'good' : (v >= 35 && v <= 170 ? 'warn' : 'bad')) },
      rcHeightR:        { target: "70 ~ 160 mm", eval: v => (v >= 70 && v <= 160 ? 'good' : (v >= 45 && v <= 190 ? 'warn' : 'bad')) },
      antiDiveF:        { target: "15% ~ 45%", eval: v => (v >= 15 && v <= 45 ? 'good' : (v >= 5 && v <= 60 ? 'warn' : 'bad')) },
      antiSquatR:       { target: "20% ~ 55%", eval: v => (v >= 20 && v <= 55 ? 'good' : (v >= 10 && v <= 75 ? 'warn' : 'bad')) },
      wheelRateF:       { target: "12 ~ 35 N/mm", eval: v => (v >= 12 && v <= 35 ? 'good' : (v >= 8 && v <= 45 ? 'warn' : 'bad')) },
      wheelRateR:       { target: "14 ~ 40 N/mm", eval: v => (v >= 14 && v <= 40 ? 'good' : (v >= 10 && v <= 50 ? 'warn' : 'bad')) },
      rideFreqF:        { target: "2.0 ~ 3.2 Hz", eval: v => (v >= 2.0 && v <= 3.2 ? 'good' : (v >= 1.5 && v <= 3.6 ? 'warn' : 'bad')), desc: "Baja 轻量化长行程越野车前轴固有频率（230 kg 级实测 ~2.7~2.8 Hz）" },
      rideFreqR:        { target: "2.1 ~ 3.4 Hz", eval: v => (v >= 2.1 && v <= 3.4 ? 'good' : (v >= 1.6 && v <= 3.8 ? 'warn' : 'bad')), desc: "Baja 轻量化长行程越野车后轴固有频率" },
      dampingRatioF:    { target: "0.45 ~ 0.70", eval: v => (v >= 0.45 && v <= 0.70 ? 'good' : (v >= 0.30 && v <= 0.85 ? 'warn' : 'bad')) },
      dampingRatioR:    { target: "0.50 ~ 0.75", eval: v => (v >= 0.50 && v <= 0.75 ? 'good' : (v >= 0.35 && v <= 0.90 ? 'warn' : 'bad')) }
    });
  }
  if (vt === "formula_ev") {
    return cloneMap({
      rideFreqF:        { target: "3.1 ~ 5.2 Hz", eval: v => (v >= 3.1 && v <= 5.2 ? 'good' : (v >= 2.5 && v <= 5.8 ? 'warn' : 'bad')), desc: "纯电拉杆+第3元件前悬偏频" },
      antiDiveF:        { target: "25% ~ 55%", eval: v => (v >= 25 && v <= 55 ? 'good' : (v >= 12 && v <= 70 ? 'warn' : 'bad')) },
      wheelRateR:       { target: "35 ~ 85 N/mm", eval: v => (v >= 35 && v <= 85 ? 'good' : (v >= 22 && v <= 105 ? 'warn' : 'bad')) }
    });
  }
  if (vt === "lmp_hybrid") {
    return cloneMap({
      wheelRateF:       { target: "95 ~ 220 N/mm", eval: v => (v >= 95 && v <= 220 ? 'good' : (v >= 65 && v <= 260 ? 'warn' : 'bad')) },
      wheelRateR:       { target: "100 ~ 240 N/mm", eval: v => (v >= 100 && v <= 240 ? 'good' : (v >= 70 && v <= 280 ? 'warn' : 'bad')) },
      rideFreqF:        { target: "2.5 ~ 4.6 Hz", eval: v => (v >= 2.5 && v <= 4.6 ? 'good' : (v >= 1.9 && v <= 5.2 ? 'warn' : 'bad')) },
      rideFreqR:        { target: "2.7 ~ 4.8 Hz", eval: v => (v >= 2.7 && v <= 4.8 ? 'good' : (v >= 2.1 && v <= 5.4 ? 'warn' : 'bad')) },
      rollStiffnessPct: { target: "48% ~ 60%", eval: v => (v >= 48 && v <= 60 ? 'good' : (v >= 40 && v <= 66 ? 'warn' : 'bad')) }
    });
  }
  if (vt === "drift_v8") {
    return cloneMap({
      camberGainF:      { target: "0.02 ~ 0.08 °/mm", eval: v => (v >= 0.02 && v <= 0.08 ? 'good' : (v >= 0.01 && v <= 0.11 ? 'warn' : 'bad')) },
      wheelRateR:       { target: "18 ~ 48 N/mm", eval: v => (v >= 18 && v <= 48 ? 'good' : (v >= 12 && v <= 65 ? 'warn' : 'bad')), desc: "漂移战车刻意软后簧以提升加速后轴抓地顺滑度" },
      rollStiffnessPct: { target: "65% ~ 95%", eval: v => (v >= 65 && v <= 95 ? 'good' : (v >= 55 && v <= 98 ? 'warn' : 'bad')), desc: "硬前ARB+拆除后ARB营造宽容受控大角度功率甩尾" }
    });
  }
  if (vt === "trophy_truck") {
    return cloneMap({
      rcHeightF:        { target: "40 ~ 140 mm", eval: v => (v >= 40 && v <= 140 ? 'good' : (v >= 20 && v <= 175 ? 'warn' : 'bad')) },
      rcHeightR:        { target: "45 ~ 150 mm", eval: v => (v >= 45 && v <= 150 ? 'good' : (v >= 25 && v <= 185 ? 'warn' : 'bad')) },
      wheelRateF:       { target: "14 ~ 36 N/mm", eval: v => (v >= 14 && v <= 36 ? 'good' : (v >= 9 && v <= 48 ? 'warn' : 'bad')) },
      wheelRateR:       { target: "15 ~ 38 N/mm", eval: v => (v >= 15 && v <= 38 ? 'good' : (v >= 10 && v <= 52 ? 'warn' : 'bad')) },
      rideFreqF:        { target: "1.1 ~ 2.1 Hz", eval: v => (v >= 1.1 && v <= 2.1 ? 'good' : (v >= 0.8 && v <= 2.6 ? 'warn' : 'bad')), desc: "Trophy Truck ±165mm 长行程吞吐起伏与重落地抗振" },
      rideFreqR:        { target: "1.2 ~ 2.2 Hz", eval: v => (v >= 1.2 && v <= 2.2 ? 'good' : (v >= 0.9 && v <= 2.7 ? 'warn' : 'bad')) },
      dampingRatioF:    { target: "0.45 ~ 0.90", eval: v => (v >= 0.45 && v <= 0.90 ? 'good' : (v >= 0.30 && v <= 1.10 ? 'warn' : 'bad')) },
      dampingRatioR:    { target: "0.50 ~ 0.95", eval: v => (v >= 0.50 && v <= 0.95 ? 'good' : (v >= 0.35 && v <= 1.15 ? 'warn' : 'bad')) }
    });
  }
  return cloneMap({});
}
window.getEvalBenchmarks = getEvalBenchmarks;

function calculateEvaluationData(){
  const swF = SIM.swF, swR = SIM.swR;
  const mF = SIM.mFR, mR = SIM.mRR;
  if(!swF || !swR || !mF || !mR) return null;

  const sampleSweep = (sw, tr0) => {
    if(!sw.rows || sw.rows.length === 0) return null;
    let closest = sw.rows[0], minDiff = 1e9;
    for(const r of sw.rows){
      const diff = Math.abs(r.tr - tr0);
      if(diff < minDiff){ minDiff = diff; closest = r; }
    }
    return closest;
  };

  const nomF = sampleSweep(swF, 0) || swF.rows[Math.floor(swF.rows.length/2)];
  const nomR = sampleSweep(swR, 0) || swR.rows[Math.floor(swR.rows.length/2)];
  
  const trArrF = swF.rows.map(r => r.tr);
  const trArrR = swR.rows.map(r => r.tr);
  const dTrF = Math.max(1, trArrF[trArrF.length-1] - trArrF[0]);
  const dTrR = Math.max(1, trArrR[trArrR.length-1] - trArrR[0]);

  const camGainF = Math.abs((swF.rows[swF.rows.length-1].cam - swF.rows[0].cam) / dTrF);
  const camGainR = Math.abs((swR.rows[swR.rows.length-1].cam - swR.rows[0].cam) / dTrR);
  const bumpSteerF = Math.abs((swF.rows[swF.rows.length-1].toe - swF.rows[0].toe) / dTrF);
  const bumpSteerR = (swR.rows[swR.rows.length-1].toe - swR.rows[0].toe) / dTrR;

  const mrF = Math.abs(nomF.mr || 0.75);
  const mrR = Math.abs(nomR.mr || 0.78);
  const kwF = (S.front.kS || 60) * (mrF * mrF);
  const kwR = (S.rear.kS || 65) * (mrR * mrR);
  const cwF = (S.front.cR || 3.5) * (mrF * mrF);
  const cwR = (S.rear.cR || 4.0) * (mrR * mrR);

  /* F-17（2026-08-30）：簧载质量前后分配不再硬编码 45/55 —— 用预设
     前后轴簧载质量比例（S.front.mS / S.rear.mS，与准静态内核同源），
     换车型后偏频/阻尼比不再系统性偏差。 */
  const msF = (S.front.mS || 55), msR = (S.rear.mS || 65);
  const mSprTot = (S.mSprung || 400);
  const mSprungF = mSprTot * (msF / (msF + msR)) / 2;   /* 单侧簧载质量 */
  const mSprungR = mSprTot * (msR / (msF + msR)) / 2;
  const freqF = (1 / (2 * Math.PI)) * Math.sqrt((kwF * 1000) / mSprungF);
  const freqR = (1 / (2 * Math.PI)) * Math.sqrt((kwR * 1000) / mSprungR);
  const ccF = 2 * Math.sqrt((kwF * 1000) * mSprungF);
  const ccR = 2 * Math.sqrt((kwR * 1000) * mSprungR);
  const dampRatioF = (cwF * 1000) / (ccF || 1);
  const dampRatioR = (cwR * 1000) / (ccR || 1);

  const tf = Math.abs(S.front.hp.WC[0] * 2);
  const tr = Math.abs(S.rear.hp.WC[0] * 2);
  const kRollF = 0.5 * (kwF * 1000) * (tf * tf / 1e6) + (S.front.arb.d > 0 ? 1200 : 0);
  const kRollR = 0.5 * (kwR * 1000) * (tr * tr / 1e6) + (S.rear.arb.d > 0 ? 900 : 0);
  const rollSplitF = (kRollF / (kRollF + kRollR || 1)) * 100;

  /* F-15（2026-08-30）：`||` 会吞掉合法 0 值（RC 恰在地面=0mm、scrub=0 等）；
     fin() 仅对 undefined/NaN 回退，0 值如实显示。 */
  const fin=(v,d)=>Number.isFinite(v)?v:d;
  const metrics = {
    camberGainF: { val: camGainF, formatted: camGainF.toFixed(3) },
    camberGainR: { val: camGainR, formatted: camGainR.toFixed(3) },
    bumpSteerF:  { val: bumpSteerF, formatted: bumpSteerF.toFixed(3) },
    bumpSteerR:  { val: bumpSteerR, formatted: bumpSteerR.toFixed(3) },
    rcHeightF:   { val: fin(nomF.rcH,45), formatted: fin(nomF.rcH,45).toFixed(1) },
    rcHeightR:   { val: fin(nomR.rcH,65), formatted: fin(nomR.rcH,65).toFixed(1) },
    antiDiveF:   { val: fin(nomF.anti,28), formatted: fin(nomF.anti,28).toFixed(1) },
    antiSquatR:  { val: fin(nomR.anti,42), formatted: fin(nomR.anti,42).toFixed(1) },
    scrubRadiusF:{ val: fin(mF.scrub,15), formatted: fin(mF.scrub,15).toFixed(1) },
    casterTrailF:{ val: fin(mF.trail,22), formatted: fin(mF.trail,22).toFixed(1) },
    motionRatioF:{ val: mrF, formatted: mrF.toFixed(3) },
    motionRatioR:{ val: mrR, formatted: mrR.toFixed(3) },
    wheelRateF:  { val: kwF, formatted: kwF.toFixed(1) },
    wheelRateR:  { val: kwR, formatted: kwR.toFixed(1) },
    rideFreqF:   { val: freqF, formatted: freqF.toFixed(2) },
    rideFreqR:   { val: freqR, formatted: freqR.toFixed(2) },
    dampingRatioF:{ val: dampRatioF, formatted: dampRatioF.toFixed(2) },
    dampingRatioR:{ val: dampRatioR, formatted: dampRatioR.toFixed(2) },
    rollStiffnessPct: { val: rollSplitF, formatted: rollSplitF.toFixed(1) },
    /* F-11（2026-08-30）：`S.ackermann || 52` 是假数据——S.ackermann 全文无赋值点，
       恒 52% 使红绿灯失真。未计算时如实显示 "—"（eval 侧同步处理 null）。 */
    ackermannPct:{ val: Number.isFinite(S.ackermann) ? S.ackermann : null,
                   formatted: Number.isFinite(S.ackermann) ? S.ackermann.toFixed(0) : "—" },
    /* 稳态不足转向梯度：取当前准静态工况（需 |gy|≥0.02g）；镜像引擎
       chassis.quasi_loads 的轮胎分量公式（含 LS 载荷敏感性）。 */
    usGradient:{ val: (SIM.qsRes && Math.abs(S.qs.gy) >= 0.02 && Number.isFinite(SIM.qsRes.usGrad)
                       && Math.abs(SIM.qsRes.usGrad) > 1e-9) ? SIM.qsRes.usGrad : null,
                 formatted: (SIM.qsRes && Math.abs(S.qs.gy) >= 0.02 && Number.isFinite(SIM.qsRes.usGrad)
                       && Math.abs(SIM.qsRes.usGrad) > 1e-9) ? SIM.qsRes.usGrad.toFixed(2) : "—" }
  };

  /* F-18（2026-08-30）：dimScores 与 EVAL_BENCHMARKS 双轨制消除 —— 旧公式
     与右侧交通灯评级独立定义（雷达图可给 good 分数、交通灯同值却 warn）。
     改为复用 EVAL_BENCHMARKS 的 eval() 评级（good=90 / warn=62 / bad=30），
     雷达图与交通灯永远同源、不可能矛盾。 */
  const bm = getEvalBenchmarks(S.vehicleType);
  const sc=(rule,val)=>{ if(val==null)return 30;
    const r=(rule&&rule.eval)?rule.eval(val):null;
    return r==="good"?90:(r==="warn"?62:30); };
  const dimScores = {
    "外倾抓地 (Camber)": sc(bm.camberGainF, camGainF),
    "跳动转向 (BumpSteer)": sc(bm.bumpSteerF, bumpSteerF),
    "侧倾中心 (RollCenter)": sc(bm.rcHeightF, nomF.rcH),
    "抗点头俯仰 (AntiDive)": sc(bm.antiDiveF, nomF.anti),
    "平顺阻尼 (Damping)": sc(bm.dampingRatioF, dampRatioF),
    "转向手感 (Steering)": sc(bm.scrubRadiusF, mF.scrub)
  };

  let totalScore = 0, count = 0;
  for(const k in dimScores){ totalScore += dimScores[k]; count++; }
  const overall = Math.round(totalScore / count);

  return { metrics, dimScores, overall, vehicleType: S.vehicleType };
}
window.calculateEvaluationData = calculateEvaluationData;
window.openSuspensionEvaluation = openSuspensionEvaluation;
/* G14（2026-08-31）F-61：此处原有一条把 openSlopeStage 挂到 window 的导出语句。
   该函数定义在 11-stages.js（本文件之后的脚本），G9 拆分为多个 <script src>
   之后函数不再跨文件提升 → 那行抛 ReferenceError → 本文件在此中止执行 →
   下方的 class TrackPath / CirclePath / StraightPath / CircuitPath 停留在
   TDZ 未初始化 → openSlopeStage() 里 new StraightPath(...) 抛错 →
   requestAnimationFrame(slopeStageLoop) 永不执行 = 打开舞台即黑屏。
   11-stages.js 末尾已有正确的导出，此处不得再重复导出。 */

function openSuspensionEvaluation(){
  const modal = document.getElementById("suspEvalModal");
  if(!modal) return;
  const data = calculateEvaluationData();
  if(!data) return;

  document.getElementById("evalVehSubtitle").textContent = (VEHICLE_PRESETS[S.vehicleType]||{}).name || "FIA GT3";
  document.getElementById("evalOverallScore").textContent = data.overall;
  
  const badge = document.getElementById("evalGradeBadge");
  if(data.overall >= 90){ badge.textContent = "GRADE S+ 极致竞赛"; badge.style.background = "#238636"; }
  else if(data.overall >= 80){ badge.textContent = "GRADE A 优秀调校"; badge.style.background = "#1f6feb"; }
  else if(data.overall >= 70){ badge.textContent = "GRADE B 良好平衡"; badge.style.background = "#d29922"; }
  else { badge.textContent = "GRADE C 存在缺陷"; badge.style.background = "#da3633"; }

  const scoreGrid = document.getElementById("evalDimensionScores");
  scoreGrid.innerHTML = "";
  for(const k in data.dimScores){
    const d = document.createElement("div");
    d.className = "eval-score-item";
    d.innerHTML = `<span>${k}</span><b>${Math.round(data.dimScores[k])} 分</b>`;
    scoreGrid.appendChild(d);
  }

  const adviceList = document.getElementById("evalAdviceList");
  adviceList.innerHTML = "";
  const advices = [];
  if(data.metrics.camberGainF.val < 0.035) advices.push({ type: 'danger', text: "【前外倾增益偏低】当前仅 " + data.metrics.camberGainF.formatted + " °/mm，过弯车身侧倾时前轮接地变差，易造成剧烈推头！建议拉长下控制臂或抬高上控制臂外球销。" });
  if(data.metrics.bumpSteerF.val > 0.03) advices.push({ type: 'danger', text: "【前跳动转向过大】当前为 " + data.metrics.bumpSteerF.formatted + " °/mm，赛车冲过路肩时方向盘将剧烈抢把！建议调整转向机高低 (RACK_Z) 使转向拉杆与下摆臂虚拟瞬心重合。" });
  if(data.metrics.rcHeightF.val < 20) advices.push({ type: 'warn', text: "【前侧倾中心过低】侧倾力臂过大导致过弯侧倾严重，建议适当调整内外球销几何高度。" });
  if(data.metrics.rollStiffnessPct.val < 48) advices.push({ type: 'warn', text: "【前侧倾刚度占比偏低】当前后轴过硬，高速弯出弯时后轮附着力容易被突破，车辆趋向过度转向。" });
  if(advices.length === 0) advices.push({ type: 'good', text: "【完美几何架构】当前悬架各项指标均处于职业赛车最佳黄金视窗内，外倾补偿与跳动转向极其收敛！" });

  advices.forEach(adv => {
    const el = document.createElement("div");
    el.className = `eval-advice-item ${adv.type}`;
    el.textContent = adv.text;
    adviceList.appendChild(el);
  });

  const bm = getEvalBenchmarks(S.vehicleType);
  const grid = document.getElementById("evalMetricsGrid");
  grid.innerHTML = "";
  for(const k in data.metrics){
    const def = bm[k];
    if(!def) continue;
    const m = data.metrics[k];
    const status = def.eval(m.val);
    const card = document.createElement("div");
    card.className = "metric-card";
    card.innerHTML = `
      <div class="metric-card-top">
        <span class="metric-name">${def.name}</span>
        <span class="metric-status-dot ${status === 'good' ? 'green' : (status === 'warn' ? 'yellow' : 'red')}"></span>
      </div>
      <div class="metric-val-row">
        <span class="metric-val">${m.formatted} <small style="font-size:10px;font-weight:normal;">${def.unit}</small></span>
        <span class="metric-target">目标: ${def.target}</span>
      </div>
      <div class="metric-desc">${def.desc}</div>
    `;
    grid.appendChild(card);
  }

  drawRadarChart(data.dimScores);
  modal.classList.add("show");
  /* M9（T1-3）：导出按钮在每次打开报告时重绑，避免与关闭按钮的 handler 顺序耦合 */
  const eb = document.getElementById("evalExportBtn");
  if(eb) eb.onclick = exportDesignReport;
}

/* ═══════════════════════════════════════════════════════════════════════════
   M9（2026-09-20）· T1-3 一键设计报告导出（EXPORT DESIGN REPORT）
   ───────────────────────────────────────────────────────────────────────────
   比赛设计报告是刚需，而此前只能靠截图拼。这里把**当前状态**直接序列化成
   一份自包含、可打印的 HTML：
     车辆参数 · 综合评分与六维雷达 · 关键 KPI · 四视图快照 · 特性曲线 ·
     操稳读数 · 敏感度扫描结果（若有）· 基准差异（若有）· 求解器状态与免责说明
   设计约束：
   1. **零依赖**：不引 jsPDF / 不联网，纯字符串 + canvas.toDataURL（与项目
      "零构建、离线可用"一致）。打印用浏览器自带（Ctrl+P → 另存 PDF）。
   2. **数据同源**：KPI 全部走 calculateEvaluationData()（与屏幕上的评价报告
      同一个函数），敏感度走 SIM.sensRes（扫描引擎写的那份），视图与曲线直接
      取画布像素——不另算一套，报告与屏幕不可能对不上。
   3. **诚实标注**：报告末尾显式写清模型边界（准静态线性区、载荷敏感性参考、
      未含项），避免拿去做超出模型的结论——本项目的红线。
   ═══════════════════════════════════════════════════════════════════════════ */
function exportDesignReport(){
  let data = null;
  try{ data = (typeof calculateEvaluationData === "function") ? calculateEvaluationData() : null; }catch(e){ data = null; }
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const num = (v, d) => (typeof v === "number" && isFinite(v)) ? v.toFixed(d === undefined ? 2 : d) : "—";

  /* 车辆与参数 */
  const preset = (typeof VEHICLE_PRESETS !== "undefined" && VEHICLE_PRESETS[S.vehicleType]) || {};
  const vehName = preset.name || S.vehicleType;
  const tireF = (S.front && S.front.tire) || {}, tireR = (S.rear && S.rear.tire) || {};
  const tq = (typeof TIRE_MF_QS !== "undefined") ? TIRE_MF_QS : {};
  const fzRef = Math.max(1, (S.mTotal || 0) * 9.81 / 4);

  const vehRows = [
    ["车型平台", vehName],
    ["轴距 wb", num(S.wb, 0) + " mm"],
    ["整车总质量", num(S.mTotal, 0) + " kg"],
    ["簧载总质量", num(S.mSprung, 0) + " kg"],
    ["质心高 hcg / 簧载质心高 hs", num(S.hcg, 0) + " / " + num(S.hs, 0) + " mm"],
    ["前后角簧上质量", num(S.front.mS, 1) + " / " + num(S.rear.mS, 1) + " kg"],
    ["前后非簧载(单侧)", num(S.front.mU, 1) + " / " + num(S.rear.mU, 1) + " kg"],
    ["前后主弹簧刚度", num(S.front.kS, 0) + " / " + num(S.rear.kS, 0) + " N/mm"],
    ["前后轮胎垂向刚度", num(S.front.kT, 0) + " / " + num(S.rear.kT, 0) + " N/mm"],
    ["前后 ARB 直径", num(S.front.arb && S.front.arb.d, 1) + " / " + num(S.rear.arb && S.rear.arb.d, 1) + " mm"],
    ["前后轮胎宽度", num(tireF.W, 0) + " / " + num(tireR.W, 0) + " mm"],
    ["轮胎 MF", "Fy0=" + num(tq.Fy0, 0) + " N · FzNom=" + num(tq.FzNom, 0) + " N · By=" + num(tq.By, 1)
              + " · Cy=" + num(tq.Cy, 2) + " · LS=" + num(tq.LS, 3) + " · FzRef=" + num(fzRef, 0) + " N"],
    ["准静态工况", "gy=" + num(S.qs && S.qs.gy, 2) + "g · gx=" + num(S.qs && S.qs.gx, 2)
                 + "g · 气动下压 " + num(S.qs && S.qs.aeroF, 0) + " N"],
  ];

  /* KPI 表。两个真源，都不得另算：
     · 四轮定位角（camber/toe/KPI/caster）——右坞站读数的同一个 metrics 对象
       （`SIM.mFR/mRR`）；注意 calculateEvaluationData 的 `metrics` 里**没有**这四个键，
       它们是整车定位量而非评价维度量。
     · 其余评价类量 —— calculateEvaluationData().metrics[key].formatted
       （值为 `{val, formatted}` 结构；直接 num() 会全渲染成 "—"）。 */
  const mM = ((S.axis === "front" ? SIM.mFR : SIM.mRR) || {});
  const kpi = (data && data.metrics) || {};
  const kv = k => { const o = kpi[k];
    if(o == null) return "—";
    if(typeof o === "number") return num(o, 2);
    if(o.formatted != null && o.formatted !== "") return String(o.formatted);
    return (typeof o.val === "number" && isFinite(o.val)) ? num(o.val, 2) : "—";
  };
  const kpiRows = [
    ["车轮外倾角 CAMBER", num(mM.cam, 2) + " °"],
    ["车轮前束角 TOE", num(mM.toe, 3) + " °"],
    ["主销内倾角 KPI / SAI", num(mM.kpi, 2) + " °"],
    ["主销后倾角 CASTER", num(mM.cast, 2) + " °"],
    ["主销接地偏移距 SCRUB", kv("scrubRadiusF") + " mm"],
    ["主销后倾拖距 TRAIL", kv("casterTrailF") + " mm"],
    ["外倾角增益 CAMBER GAIN", kv("camberGainF") + " °/25mm"],
    ["跳动转向 BUMP STEER", kv("bumpSteerF") + " °/25mm"],
    ["侧倾中心高 ROLL CTR H", kv("rcHeightF") + " mm"],
    ["抗俯仰率 ANTI-DIVE", kv("antiDiveF") + " %"],
    ["瞬态运动速比 MOTION RATIO", kv("motionRatioF")],
    ["轮端等效刚度 WHEEL RATE", kv("wheelRateF") + " N/mm"],
    ["簧载固有频率 RIDE FREQ", kv("rideFreqF") + " Hz"],
    ["阻尼比 DAMPING RATIO", kv("dampingRatioF")],
    ["前轴侧倾刚度占比", kv("rollStiffnessPct") + " %"],
    ["阿克曼率 ACKERMANN", kv("ackermannPct") + " %"],
    ["不足转向梯度 US GRADIENT", kv("usGradient") + " °/g"],
  ];
  const qs = SIM.qsRes || {};
  const qsRows = [
    ["稳态侧倾角", num(qs.rollDeg, 2) + " °"], ["整车侧倾梯度", num(qs.rollGrad, 2) + " °/g"],
    ["前/后轴侧倾刚度", num(qs.kphi_f, 0) + " / " + num(qs.kphi_r, 0) + " N·m/°"],
    ["前/后侧偏角", num(qs.alphaF, 2) + " / " + num(qs.alphaR, 2) + " °"],
    ["TLLTD（前轴载荷转移占比）", num(qs.tlltd, 1) + " %"],
    ["四轮接触载荷 FL/FR/RL/RR", qs.fz ? [qs.fz.FL, qs.fz.FR, qs.fz.RL, qs.fz.RR].map(v=>num(v,0)).join(" / ") + " N" : "—"],
    ["Jacking 抬升", num(qs.jackingMm, 2) + " mm"],
  ];

  /* 画布 → 图片。
     ⚠ 捕获前必须**强制重绘一次**：打开评价模态会改变布局 → ResizeObserver 触发
     sizeView → 画布被 resize 清空，而下一帧 rAF 还没跑（同步代码里）⇒ 直接
     toDataURL 会拍到空白帧（上一版实测：视图快照是白框、曲线图正常）。 */
  try{ if(typeof drawAll === "function") drawAll(); }catch(e){}
  const imgs = [];
  const pushCanvas = (cv, label) => {
    if(!cv || !cv.width || cv.width < 40) return;
    let url = null;
    try{
      /* 降采样到 ≤900px 宽：视图画布是全分辨率（1238×794 @dpr2 = 493KB/张），
         直接把 dataURL 塞进报告会让单份报告涨到 750KB+；打印 900px 足够，
         并铺白底（打印不依赖透明）。曲线小图不动。 */
      const MAXW = 900;
      if(cv.width > MAXW){
        const k = MAXW / cv.width;
        const oc = document.createElement("canvas");
        oc.width = MAXW; oc.height = Math.max(1, Math.round(cv.height * k));
        const octx = oc.getContext("2d");
        octx.fillStyle = "#ffffff"; octx.fillRect(0, 0, oc.width, oc.height);
        octx.drawImage(cv, 0, 0, oc.width, oc.height);
        url = oc.toDataURL("image/png");
      } else {
        url = cv.toDataURL("image/png");
      }
    }catch(e){ return; }
    imgs.push({ label, url });
  };
  if(typeof VW !== "undefined") VW.forEach(v => { if(v && v.w > 60) pushCanvas(v.cv, (v.zh||"") + " " + (v.en||"")); });
  if(typeof UI !== "undefined" && UI.plots) UI.plots.forEach((cv,i)=> pushCanvas(cv, "特性曲线 " + (i+1)));
  pushCanvas(document.getElementById("usCurvePlot"), "不足转向特性 δ-ay");
  pushCanvas(document.getElementById("evalRadarCanvas"), "六维评分雷达");

  /* 敏感度扫描（T1-1 结果） */
  const sr = SIM.sensRes;
  let sensHtml = "<p class='mut'>本次会话尚未运行敏感度扫描（左侧「分析 → 灵敏度扫描」）。</p>";
  if(sr && sr.rows){
    const rows = sr.rows.slice().sort((a,b)=> Math.abs(b.S) - Math.abs(a.S));
    sensHtml = "<p class='mut'>参数：<b>" + esc(sr.paramLabel) + "</b> ±" + num(sr.delta,1) + (sr.paramUnit||"")
      + " · " + sr.n + " 点 · 共 " + rows.length + " 个目标 · 参数已还原为 " + num(sr.base,2) + (sr.paramUnit||"")
      + "</p><table><thead><tr><th>目标</th><th>单位</th><th>基准</th><th>−Δ</th><th>+Δ</th><th>斜率 / 单位</th><th>敏感度</th></tr></thead><tbody>";
    rows.forEach(r=>{
      const bad = !isFinite(r.S);
      sensHtml += "<tr><td>" + esc(r.label) + "</td><td>" + esc(r.unit) + "</td><td>" + num(r.v0,2) + "</td><td>"
        + num(r.vLo,2) + "</td><td>" + num(r.vHi,2) + "</td><td>" + num(r.slope,4) + "</td><td class='"
        + (bad ? "" : (Math.abs(r.S) >= 5 ? "hot" : "")) + "'>" + (bad ? "—" : ((r.S>=0?"+":"")+r.S.toFixed(1)+"%")) + "</td></tr>";
    });
    sensHtml += "</tbody></table>";
  }

  /* 双参数交互（E12 结果）：网格表 + 交互强度判定。
     阈值判定走 sens2Verdict() 单一真源，避免面板与报告各写一套阈值后漂移。 */
  const s2 = SIM.sens2Res;
  let inter2Html = "<p class='mut'>本次会话尚未运行双参数交互扫描（左侧「分析 → 双参数交互扫描」）。</p>";
  if(s2 && s2.M && s2.M.length){
    const verdict = (typeof sens2Verdict === "function") ? sens2Verdict(s2.rel) : "";
    inter2Html = "<p class='mut'>X：<b>" + esc(s2.xLabel) + "</b> ±" + num(s2.dx,1) + esc(s2.xUnit)
      + " · Y：<b>" + esc(s2.yLabel) + "</b> ±" + num(s2.dy,1) + esc(s2.yUnit)
      + " · " + s2.n + "×" + s2.n + " 网格 · 目标：" + esc(s2.objLabel) + " [" + esc(s2.objUnit) + "]</p>"
      + "<table><thead><tr><th>Y ↓ / X →</th>"
      + s2.xs.map(v=>"<th>" + num(v,1) + "</th>").join("") + "</tr></thead><tbody>";
    for(let j = s2.n-1; j >= 0; j--){
      inter2Html += "<tr><th>" + num(s2.ys[j],1) + "</th>"
        + s2.M[j].map(v=>"<td>" + (isFinite(v) ? num(v,3) : "—") + "</td>").join("") + "</tr>";
    }
    inter2Html += "</tbody></table>"
      + "<p>主效应 X " + (s2.mainX>=0?"+":"") + num(s2.mainX,4) + " · Y " + (s2.mainY>=0?"+":"") + num(s2.mainY,4)
      + " · 交互项 " + (s2.inter>=0?"+":"") + num(s2.inter,4)
      + "（相对强度 <b>" + (s2.rel*100).toFixed(0) + "%</b>）⇒ " + esc(verdict) + "</p>";
  }

  /* 多方案对比（E11 结果）：直接复用方案库的对比行，不另算 */
  let setupCmpHtml = "<p class='mut'>未勾选方案（左侧「分析 → 方案库与对比」勾选 2~3 条即可）。</p>";
  try{
    if(typeof setupCompareRows === "function"){
      const cmp = setupCompareRows();
      if(cmp.sel.length >= 2){
        setupCmpHtml = "<p class='mut'>"
          + cmp.sel.map((r,i)=> (i===0?"基准：":"") + "<b>" + esc(r.name) + "</b>").join(" · ")
          + "（Δ 相对基准列）</p><table><thead><tr><th>KPI</th><th>单位</th>"
          + cmp.sel.map(r=>"<th>" + esc(r.name) + "</th>").join("") + "</tr></thead><tbody>";
        cmp.rows.forEach(x=>{
          const v0 = x.vals[0];
          setupCmpHtml += "<tr><td>" + esc(x.label) + "</td><td>" + esc(x.unit) + "</td>";
          x.vals.forEach((v,i)=>{
            if(v == null){ setupCmpHtml += "<td>—</td>"; return; }
            let cell = num(v,2);
            if(i > 0 && v0 != null){
              const dv = v - v0;
              cell += " <span class='mut'>(" + (dv>=0?"+":"") + num(dv,2) + ")</span>";
            }
            setupCmpHtml += "<td>" + cell + "</td>";
          });
          setupCmpHtml += "</tr>";
        });
        setupCmpHtml += "</tbody></table>";
      }
    }
  }catch(e){ /* 方案库不可用时保持占位文案，绝不让报告导出失败 */ }

  /* 基准差异（若已锁定基准线） */
  let baseHtml = "";
  if(S.hasBaseline){
    const items = [["外倾增益 CG","cg","°/25mm"],["跳动转向 BS","bs","°/25mm"],["运动速比 MR","mr","-"],
                   ["侧倾中心 RC","rcH","mm"],["轮端刚度 WR","kw","N/mm"]];
    baseHtml = "<h2>基准线差异（Baseline Delta）</h2><table><thead><tr><th>项目</th><th>当前 ACTIVE</th><th>基准 BASE</th><th>差异 DELTA</th></tr></thead><tbody>";
    items.forEach(([lb,k,u])=>{
      const g = id => { const e = document.getElementById(id); return e ? e.textContent : "—"; };
      baseHtml += "<tr><td>" + lb + " <span class='mut'>" + u + "</span></td><td>" + esc(g("df_a_"+k))
        + "</td><td>" + esc(g("df_b_"+k)) + "</td><td class='hot'>" + esc(g("df_d_"+k)) + "</td></tr>";
    });
    baseHtml += "</tbody></table>";
  }

  /* 评分与建议 */
  let scoreHtml = "<p class='mut'>评价数据不可用（缺几何或扫掠结果）。</p>";
  if(data && data.dimScores){
    scoreHtml = "<table><thead><tr><th>维度</th><th>得分</th></tr></thead><tbody>";
    for(const k in data.dimScores) scoreHtml += "<tr><td>" + esc(k) + "</td><td>" + Math.round(data.dimScores[k]) + " / 100</td></tr>";
    scoreHtml += "<tr class='tot'><td>综合评分</td><td>" + (data.overall != null ? data.overall : "—") + " / 100</td></tr></tbody></table>";
  }

  const engineTxt = (typeof ENG !== "undefined" && ENG.ok)
    ? ("已连接引擎 " + esc(ENG.url)) : "内置 JS 求解器（离线）";
  const stamp = new Date().toLocaleString("zh-CN");
  /* 残差取真源：状态栏同源求解残差（07-plots 写 sbRes），缺省回退到当前轴 metrics */
  const resEl = document.getElementById("sbRes");
  const residual = (resEl && resEl.textContent && resEl.textContent !== "—")
    ? resEl.textContent
    : ((SIM.mFR && typeof SIM.mFR.res === "number") ? num(SIM.mFR.res, 5) : "—");

  const rowsTbl = (rows) => "<table><tbody>" + rows.map(r =>
    "<tr><th>" + esc(r[0]) + "</th><td>" + esc(r[1]) + "</td></tr>").join("") + "</tbody></table>";

  const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<title>LABSUS 设计报告 · ${esc(S.vehicleType)} · ${esc(stamp)}</title>
<style>
  :root{color-scheme:light}
  body{font:13px/1.6 -apple-system,"Segoe UI",system-ui,"Microsoft YaHei",sans-serif;color:#1a1f28;background:#fff;margin:0;padding:28px 34px;max-width:1000px}
  h1{font-size:20px;margin:0 0 2px} h2{font-size:14px;margin:22px 0 6px;padding-bottom:3px;border-bottom:1px solid #d8dee8}
  .meta{color:#5b6675;font-size:12px;margin-bottom:14px}
  table{border-collapse:collapse;width:100%;margin:4px 0 10px;font-size:12px}
  th,td{border:1px solid #e2e8f0;padding:4px 8px;text-align:left;vertical-align:top}
  thead th{background:#f4f7fb;font-weight:600}
  tbody th{background:#fafcfe;font-weight:500;width:32%;white-space:nowrap}
  td.hot{color:#c2410c;font-weight:600} tr.tot td{font-weight:700;background:#f4f7fb}
  .mut{color:#64748b;font-size:11.5px}
  .grid{display:flex;flex-wrap:wrap;gap:10px}
  .grid figure{margin:0;border:1px solid #e2e8f0;border-radius:6px;padding:6px;background:#fbfdff}
  .grid img{display:block;max-width:460px;height:auto}
  figcaption{font-size:11px;color:#5b6675;margin-top:4px}
  .note{margin-top:22px;padding:10px 12px;border-left:3px solid #94a3b8;background:#f8fafc;font-size:11.5px;color:#475569}
  @media print{body{padding:0;max-width:none} h2{page-break-after:avoid} figure,table{page-break-inside:avoid}}
</style></head><body>
<h1>LABSUS 悬架设计报告</h1>
<div class="meta">车型：<b>${esc(vehName)}</b> · 生成时间：${esc(stamp)} · 求解器：${engineTxt} · 最大约束残差：${esc(residual)} mm</div>

<h2>一、车辆与调校参数</h2>
${rowsTbl(vehRows)}

<h2>二、综合评分</h2>
${scoreHtml}

<h2>三、关键设计 KPI</h2>
${rowsTbl(kpiRows)}

<h2>四、准静态操稳</h2>
${rowsTbl(qsRows)}

<h2>五、视图快照与特性曲线</h2>
<div class="grid">${imgs.map(x => `<figure><img src="${x.url}" alt="${esc(x.label)}"><figcaption>${esc(x.label)}</figcaption></figure>`).join("") || "<p class='mut'>无可用画布。</p>"}</div>

<h2>六、敏感度扫描</h2>
${sensHtml}

<h2>七、双参数交互扫描</h2>
${inter2Html}

<h2>八、多方案对比</h2>
${setupCmpHtml}
${baseHtml}

<div class="note">
<b>模型边界与免责说明</b>（避免超出模型的结论）：<br>
① 稳态操稳量为<b>线性区准静态解</b>：侧偏角 α 由轴侧偏刚度线性换算，未含轮胎非线性饱和、瞬态松弛与热效应；<br>
② 载荷敏感性按 <b>μ 每翻倍降 LS</b> 建模，参考载荷取整车静轮载均值 mT·g/4；<br>
③ 未含项：衬套旋转柔度（δ_rot≡0）、camber→grip 耦合、路面谱激励、气动地面效应细化；<br>
④ 敏感度扫描为<b>单参数局部扫描</b>（其余参数冻结），未含参数交互；跨参数结论需多变量验证；<br>
⑤ 双内核（Python 引擎 / 前端 JS）通过 <code>tphys_parity</code> 对拍，最差相对差约 0.5%。
</div>
</body></html>`;

  /* 打开新窗口；被拦截则退回 Blob 下载 */
  let w = null;
  try{ w = window.open("", "_blank"); }catch(e){ w = null; }
  if(w && w.document){
    w.document.open(); w.document.write(html); w.document.close();
    try{ w.focus(); }catch(e){}
  } else {
    try{
      const blob = new Blob([html], {type:"text/html;charset=utf-8"});
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "LABSUS_设计报告_" + S.vehicleType + "_" + new Date().toISOString().slice(0,10) + ".html";
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
    }catch(e){
      const st = document.getElementById("evalOverallScore");
      if(st) st.textContent = "导出失败：" + e.message;
    }
  }
  /* 返回完整 HTML 串（便于自动化取证：把返回值写进隐藏节点再 --dump-dom 读回来），
     而不是长度——旧实现 return html.length，导致"看起来成功、实际拿到的是个数字"。 */
  return html;
}
window.exportDesignReport = exportDesignReport;

function drawRadarChart(scores){
  const cv = document.getElementById("evalRadarCanvas");
  if(!cv) return;
  const ctx = cv.getContext("2d");
  const w = cv.width, h = cv.height;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2, cy = h / 2, R = w * 0.38;
  const keys = Object.keys(scores);
  const total = keys.length;
  const angleStep = (Math.PI * 2) / total;

  ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
  ctx.lineWidth = 1;
  for(let layer = 1; layer <= 4; layer++){
    ctx.beginPath();
    const r = (R / 4) * layer;
    for(let i = 0; i < total; i++){
      const ang = i * angleStep - Math.PI / 2;
      const x = cx + r * Math.cos(ang), y = cy + r * Math.sin(ang);
      if(i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }

  for(let i = 0; i < total; i++){
    const ang = i * angleStep - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + R * Math.cos(ang), cy + R * Math.sin(ang));
    ctx.stroke();

    const labelX = cx + (R + 22) * Math.cos(ang);
    const labelY = cy + (R + 22) * Math.sin(ang);
    ctx.fillStyle = "#8b949e";
    ctx.font = "10.5px ui-monospace, sans-serif";
    ctx.textAlign = Math.abs(Math.cos(ang)) < 0.2 ? "center" : (Math.cos(ang) > 0 ? "left" : "right");
    ctx.textBaseline = "middle";
    ctx.fillText(keys[i].split(" ")[0], labelX, labelY);
  }

  ctx.beginPath();
  for(let i = 0; i < total; i++){
    const ang = i * angleStep - Math.PI / 2;
    const scorePct = Math.min(100, Math.max(10, scores[keys[i]])) / 100;
    const r = R * scorePct;
    const x = cx + r * Math.cos(ang), y = cy + r * Math.sin(ang);
    if(i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = "rgba(88, 166, 255, 0.25)";
  ctx.fill();
  ctx.strokeStyle = "#58a6ff";
  ctx.lineWidth = 2.2;
  ctx.stroke();

  for(let i = 0; i < total; i++){
    const ang = i * angleStep - Math.PI / 2;
    const scorePct = Math.min(100, Math.max(10, scores[keys[i]])) / 100;
    const r = R * scorePct;
    const x = cx + r * Math.cos(ang), y = cy + r * Math.sin(ang);
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#58a6ff";
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ applyTheme, EVAL_BENCHMARKS, getEvalBenchmarks, calculateEvaluationData, openSuspensionEvaluation, exportDesignReport, drawRadarChart });
