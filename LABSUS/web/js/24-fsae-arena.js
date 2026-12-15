"use strict";
/* ============================================================================
 * LABSUS · 24-fsae-arena.js
 * 大学生方程式动态赛场 (Formula Student / FSAE / FSC Dynamic Competition Arena)
 *
 * 严格遵循 FSAE / FSG / FSC 动态赛规则组合设计：
 *   1. 直线加速赛 (75m Acceleration)         — 75m 计时 + ≥75m 制动区，DOO +2.0s，满分 100
 *   2. 八字绕环赛 (Figure-8 Skidpad)         — 双切圆心距 18.25m / 内径 15.25m / 宽 3.0m，
 *                                              右圈×2(第2圈计时) → 左圈×2(第2圈计时)，DOO +0.125s，满分 75
 *   3. 单圈赛 / 高速避障 (Autocross / Sprint) — 内置 3 条真实/合规赛道：
 *        - FSG 德国大学生方程式官方赛道 (MIT License: mvanlobensels/random-track-generator)
 *        - FSI 意大利大学生方程式官方赛道 (MIT License: mvanlobensels/random-track-generator)
 *        - FSC 中国大学生方程式 744m 标准组合单圈 (规则全要素：最窄≥3.0m、最长直线≤80m、
 *          发卡弯直径≥9m、5桩蛇形绕桩、高速S弯、定半径回旋弯)
 *   4. 三项组合联测 (Combined Competition)    — 依次跑完 直线加速 → 八字绕环 → 单圈赛，
 *                                              自动汇总 275 分动态赛总成绩单。
 * ============================================================================ */

const FSAE_TRACK_DATA = {"FSG":{"center":[[0.01,1.92],[0.07,5.11],[0.32,9.13],[0.61,13.54],[0.91,18.01],[1.25,22.43],[1.67,26.61],[2.09,30.44],[2.51,33.88],[2.91,36.86],[3.41,39.29],[4.2,41.6],[5.36,43.06],[7.61,44.61],[9.32,45.14],[10.87,45.25],[12.86,45.12],[15.16,44.75],[17.33,44.09],[19.35,43.06],[21.37,41.54],[23.35,39.27],[24.84,36.54],[26.06,33.03],[26.82,29.83],[27.41,26.91],[27.74,23.96],[27.43,20.68],[26.13,17.47],[24.64,15.63],[23.14,14.2],[21.37,12.52],[19.44,10.57],[17.45,8.23],[15.8,5.09],[15.4,1.26],[16.56,-2.56],[20.17,-5.23],[24.05,-6.1],[27.43,-6.12],[30.41,-6.27],[33.22,-7.29],[36.01,-8.7],[39.45,-9.78],[42.47,-9.33],[45.0,-8.06],[47.64,-6.11],[49.79,-3.05],[50.73,1.28],[50.66,5.98],[50.59,9.92],[51.04,12.53],[51.8,14.51],[53.04,16.18],[54.81,17.97],[57.63,19.94],[60.99,21.79],[64.16,23.19],[67.1,23.89],[69.42,23.88],[71.21,23.19],[73.16,20.59],[73.44,17.83],[72.92,14.83],[71.87,11.42],[70.61,7.65],[69.38,3.93],[68.18,0.41],[66.86,-2.89],[64.99,-5.68],[62.45,-8.0],[60.15,-9.71],[57.77,-11.59],[55.11,-13.81],[52.31,-15.95],[49.59,-18.02],[46.79,-20.07],[43.83,-22.19],[40.83,-23.99],[37.23,-25.29],[33.66,-25.48],[30.2,-25.24],[26.62,-24.73],[22.86,-23.84],[19.14,-22.73],[15.43,-21.39],[11.87,-20.01],[8.72,-18.49],[6.2,-16.36],[4.28,-14.08],[2.76,-11.62],[1.53,-8.62],[0.77,-5.6],[0.29,-2.87],[0.07,-0.5]],"left":[[-1.97,-0.12],[-1.83,4.42],[-1.47,8.92],[-1.12,13.66],[-0.83,18.16],[-0.5,22.64],[-0.02,27.41],[0.38,30.57],[0.86,34.39],[1.25,37.57],[1.63,41.13],[2.68,43.25],[4.12,45.09],[6.05,46.46],[8.11,47.13],[10.6,47.19],[13.1,47.09],[15.43,46.74],[17.83,46.0],[19.87,45.08],[22.32,43.44],[24.77,40.93],[26.81,37.27],[27.98,33.89],[28.57,30.44],[29.43,26.56],[29.86,23.56],[29.92,21.0],[28.53,16.94],[25.96,14.34],[24.39,12.96],[22.45,11.0],[20.74,9.07],[19.12,7.4],[17.48,4.82],[17.02,1.36],[17.72,-1.63],[21.03,-3.46],[24.3,-3.83],[26.72,-3.84],[29.39,-3.76],[33.32,-4.73],[36.23,-6.73],[39.35,-8.38],[41.87,-7.9],[44.07,-6.6],[46.77,-4.61],[48.25,-2.4],[48.69,1.51],[48.07,5.55],[48.13,9.46],[48.66,12.42],[49.62,15.0],[50.88,16.87],[53.53,19.69],[56.96,22.15],[60.47,24.05],[63.9,25.4],[67.65,26.03],[70.95,25.83],[73.91,24.68],[75.6,22.24],[75.76,18.99],[75.3,15.23],[73.73,11.07],[72.34,6.99],[71.04,3.12],[69.88,-0.36],[68.5,-4.32],[66.35,-7.52],[64.07,-9.39],[61.42,-10.93],[58.97,-12.85],[56.79,-14.85],[53.18,-17.43],[50.64,-19.33],[48.06,-21.18],[44.28,-24.11],[40.9,-26.75],[37.75,-27.51],[34.31,-27.52],[29.98,-27.04],[26.04,-26.51],[22.15,-25.45],[18.41,-24.43],[14.84,-23.14],[11.39,-21.67],[7.16,-19.97],[4.49,-17.41],[2.01,-14.33],[0.67,-12.19],[-0.43,-10.03],[-1.38,-5.46],[-1.81,-2.48],[-1.97,-0.12]],"right":[[1.97,0.12],[1.83,4.53],[2.08,8.83],[2.34,13.47],[2.67,18.12],[2.97,22.33],[3.49,27.24],[3.79,30.32],[4.2,33.87],[4.67,37.19],[6.01,41.04],[8.88,43.09],[10.64,43.39],[13.02,43.17],[14.63,42.94],[16.6,42.41],[18.24,41.56],[19.85,40.5],[21.79,38.32],[23.07,35.89],[24.28,32.33],[25.42,27.93],[25.86,24.86],[25.97,22.36],[24.6,18.29],[22.37,15.85],[19.58,13.46],[17.94,11.92],[16.55,10.44],[14.03,7.14],[13.47,4.71],[13.4,1.49],[13.53,-2.41],[14.86,-4.59],[18.06,-7.2],[22.1,-8.57],[26.13,-8.63],[30.0,-8.06],[33.74,-9.79],[37.95,-12.07],[42.54,-11.32],[46.53,-9.35],[49.63,-7.29],[51.16,-5.16],[52.34,-3.06],[52.9,-0.89],[53.17,1.21],[53.25,5.81],[52.71,10.12],[53.39,13.52],[55.97,16.46],[58.52,18.07],[64.93,21.4],[67.58,22.12],[69.94,21.87],[71.38,20.3],[71.42,16.7],[70.28,12.55],[68.87,8.31],[67.65,4.46],[66.48,1.07],[65.04,-2.66],[63.34,-4.73],[60.92,-6.82],[58.95,-8.36],[56.21,-10.59],[54.04,-12.4],[51.05,-14.76],[48.7,-16.63],[46.44,-18.31],[44.37,-19.71],[42.38,-21.09],[38.88,-22.71],[37.24,-23.49],[34.65,-23.61],[31.03,-23.57],[27.48,-23.18],[23.42,-22.23],[19.63,-21.07],[16.0,-19.65],[12.39,-18.41],[8.99,-16.81],[7.18,-14.73],[5.73,-12.98],[4.46,-10.76],[3.61,-8.45],[2.73,-5.12],[2.22,-2.5],[1.97,0.12]]},"FSI":{"center":[[0.28,-0.81],[0.16,1.57],[0.89,4.23],[1.66,5.38],[3.22,6.65],[5.95,7.9],[8.85,8.53],[11.73,8.79],[14.71,8.6],[17.63,7.9],[20.24,6.88],[22.52,5.8],[24.86,4.62],[27.35,3.36],[30.25,2.12],[33.64,1.46],[37.48,2.66],[39.84,4.9],[41.42,7.13],[43.07,9.18],[45.19,11.11],[46.98,12.2],[49.31,13.04],[52.0,13.54],[54.2,13.83],[56.5,14.13],[59.76,14.53],[62.91,14.93],[65.68,15.21],[68.46,15.21],[71.59,14.49],[73.67,13.4],[75.73,12.15],[78.49,10.95],[81.76,10.51],[84.71,10.61],[86.91,10.87],[89.11,10.91],[90.9,10.59],[92.61,9.69],[93.47,8.77],[94.08,7.1],[94.18,4.91],[93.62,3.66],[92.34,2.29],[91.2,1.57],[89.75,1.1],[87.69,0.57],[85.13,-0.0],[82.17,-0.6],[79.08,-1.17],[76.26,-2.05],[73.54,-3.74],[71.06,-5.82],[69.0,-7.06],[66.3,-8.06],[62.84,-8.91],[59.03,-9.75],[55.1,-10.5],[50.97,-11.26],[46.78,-11.99],[42.79,-12.67],[39.34,-13.22],[36.56,-13.37],[33.78,-12.85],[31.38,-11.82],[29.78,-10.71],[28.4,-9.47],[26.87,-8.06],[24.78,-6.33],[22.07,-4.58],[18.5,-3.65],[15.3,-4.18],[12.48,-5.43],[9.64,-6.4],[7.24,-6.6],[5.37,-6.33],[3.21,-5.26],[2.03,-4.19],[0.91,-2.58]],"left":[[-2.12,-0.21],[-2.06,2.59],[-1.16,5.12],[0.38,7.11],[2.2,8.79],[4.66,9.84],[7.55,10.47],[11.08,10.69],[14.36,10.77],[17.88,9.96],[20.35,8.87],[23.08,7.33],[25.7,6.0],[28.02,4.82],[31.27,3.61],[33.94,3.01],[36.3,3.98],[38.33,5.95],[40.0,8.46],[41.8,10.72],[43.87,12.55],[46.44,14.09],[49.42,15.12],[51.66,15.32],[54.08,15.48],[55.62,15.81],[59.43,16.26],[63.04,16.69],[66.03,17.09],[69.23,17.26],[72.02,16.47],[74.44,14.95],[76.57,13.68],[79.19,12.6],[81.77,12.48],[84.67,12.53],[87.56,12.98],[90.55,13.06],[92.87,12.38],[94.7,10.99],[96.18,8.88],[96.93,6.87],[96.93,4.67],[96.01,2.7],[94.81,1.19],[93.26,0.07],[91.31,-0.66],[88.95,-1.25],[86.32,-1.73],[82.86,-2.31],[79.32,-3.01],[76.79,-3.76],[74.84,-5.13],[72.97,-6.84],[69.79,-8.71],[66.74,-9.86],[63.7,-10.46],[59.68,-11.31],[55.67,-12.0],[51.19,-12.86],[46.7,-13.7],[42.72,-14.44],[38.55,-15.22],[35.47,-15.27],[32.86,-14.59],[30.65,-13.71],[28.91,-12.4],[27.45,-10.93],[25.89,-9.44],[23.95,-7.89],[21.49,-5.94],[18.35,-5.32],[15.92,-5.86],[13.63,-7.12],[10.67,-8.25],[7.52,-8.5],[4.5,-8.02],[2.26,-6.77],[0.21,-4.93],[-1.21,-2.79]],"right":[[46.79,10.2],[49.73,11.32],[51.89,11.72],[54.16,12.16],[56.3,12.34],[57.11,12.23],[60.76,12.92],[64.26,13.39],[67.78,13.55],[71.09,12.96],[73.45,11.52],[75.98,9.71],[78.61,8.54],[81.1,8.35],[84.07,8.48],[86.98,8.97],[89.72,8.86],[91.56,7.8],[92.01,5.46],[90.48,3.49],[88.53,2.88],[86.18,2.2],[83.36,1.52],[80.87,0.9],[80.19,1.12],[77.49,0.43],[75.18,-0.2],[73.2,-1.27],[71.44,-2.82],[69.64,-4.89],[66.84,-6.17],[63.52,-7.02],[60.55,-7.7],[57.96,-8.36],[54.72,-8.97],[50.87,-9.64],[47.37,-10.23],[43.7,-10.78],[40.08,-11.33],[37.2,-11.79],[34.18,-11.17],[31.52,-9.89],[29.58,-8.23],[27.76,-6.49],[25.89,-4.93],[23.88,-3.48],[21.41,-2.0],[18.96,-1.42],[16.48,-1.5],[14.26,-2.41],[12.1,-3.57],[9.29,-4.78],[5.95,-4.89],[3.8,-3.81],[2.3,-1.54],[2.02,1.23],[2.72,3.63],[4.3,4.98],[6.48,6.04],[9.44,6.67],[11.93,7.04],[14.93,6.7],[17.49,6.01],[20.61,4.92],[23.68,3.45],[25.75,2.34],[27.97,1.09],[30.73,-0.18],[33.61,-0.96],[36.48,-0.68],[38.92,0.59],[40.85,2.74],[42.15,4.92],[43.99,7.58],[46.79,10.2]]},"FSC_CTRL":[[0,0],[0,22],[-10,38],[-20,54],[-12,72],[-16,88],[-2,102],[18,106],[40,100],[58,88],[65,76],[66,66],[63.8,55],[68.2,44],[63.8,33],[68.2,22],[63.8,11],[66,0],[72,-16],[90,-18],[108,-6],[126,-6],[142,-18],[140,-38],[122,-46],[102,-40],[94,-56],[110,-70],[108,-88],[90,-90],[74,-76],[70,-56],[54,-56],[46,-74],[32,-90],[10,-88],[-4,-70],[-20,-64],[-34,-80],[-52,-92],[-72,-86],[-80,-68],[-70,-52],[-58,-40],[-62,-22],[-74,-4],[-60,12],[-42,10],[-30,-8],[-22,-26],[-8,-32],[2,-18]],"TECH_ESSES":[[0,0],[0,12],[2.1,21],[-2.1,30.5],[2.1,40],[-2.1,49.5],[0,58],[10,74],[30,88],[56,86],[78,72],[86,52],[74,34],[90,20],[114,24],[128,10],[122,-8],[100,-10],[86,8],[72,2],[72,-22],[92,-36],[92,-56],[72,-64],[52,-48],[34,-56],[22,-66],[11,-64.4],[0,-68.0],[-11,-64.4],[-22,-68.0],[-33,-64.4],[-46,-66],[-68,-56],[-82,-36],[-78,-14],[-60,-8],[-49,14],[-45,29],[-32,30],[-23,16],[-24,-10],[-14,-26],[-2,-24],[2,-14]],"FSC_ENDURANCE":[[0,0],[0,28],[0,58],[-12,76],[-28,84],[-26,104],[-6,112],[20,114],[52,116],[82,108],[104,88],[106,62],[84,52],[66,58],[56,44],[64,28],[84,24],[106,34],[128,38],[146,22],[142,0],[122,-8],[102,6],[86,0],[88,-22],[108,-32],[134,-36],[144,-56],[128,-76],[106,-68],[94,-48],[76,-54],[78,-78],[62,-96],[38,-90],[28,-68],[10,-60],[-4,-78],[-22,-94],[-48,-92],[-64,-74],[-70,-56],[-68.0,-45.5],[-72.0,-35],[-68.0,-24.5],[-72.0,-14],[-68.0,-3.5],[-72.0,7],[-70,18],[-64,38],[-44,44],[-32,26],[-38,4],[-24,-14],[-8,-22],[0,-14]]};

const FSAE_AUTOCROSS_META = {
  fsg: {
    id: "fsg",
    name: "FSG 德国官方赛道",
    fullName: "Formula Student Germany (FSG Official · GitHub MIT)",
    source: "MIT: mvanlobensels/random-track-generator (FSG.yaml)",
    tMin: 24.5,
    halfWidth: 1.55,
    coneOffset: 0.06
  },
  fsi: {
    id: "fsi",
    name: "FSI 意大利官方赛道",
    fullName: "Formula Student Italy (FSI Official · GitHub MIT)",
    source: "MIT: mvanlobensels/random-track-generator (FSI.yaml)",
    tMin: 18.5,
    halfWidth: 1.50,
    coneOffset: 0.06
  },
  fsc_std: {
    id: "fsc_std",
    name: "FSC 标准28弯单圈 (~975m)",
    fullName: "FSC 中国大学生方程式规则全要素28弯单圈 (~975m)",
    source: "LABSUS FSC D7 自研全要素赛道（3.6m道宽 / 28弯 / 14发卡 / 5桩绕桩 / 渐缩弯 & 连续S弯）",
    tMin: 73.5,
    halfWidth: 1.80,
    coneOffset: 0.22,
    slalomZones: [{ axis: "y", coord: 66.0, tol: 8.0, minS: 5.0, maxS: 61.0, cones: [55.0, 44.0, 33.0, 22.0, 11.0], corridorHw: 4.4 }],
    sectors: ["S1 · 减速弯+渐缩北弯", "S2 · 5桩绕桩+东双发卡", "S3 · 南区折返S弯+发卡", "S4 · 西双连续折返尾弯"]
  },
  tech_esses: {
    id: "tech_esses",
    name: "技术 S 弯双绕桩赛道 (~822m)",
    fullName: "FSAE / FSC 高密度连续S弯与双绕桩技术测试道 (~822m)",
    source: "LABSUS 悬架/差速专项调教赛道（3.5m道宽 / 25弯 / 起步4桩+回程5桩双绕桩 / 连续节奏S弯）",
    tMin: 62.0,
    halfWidth: 1.75,
    coneOffset: 0.20,
    slalomZones: [
      { axis: "y", coord: 0.0, tol: 5.5, minS: 15.0, maxS: 54.0, cones: [21.0, 30.5, 40.0, 49.5], corridorHw: 4.0 },
      { axis: "x", coord: -66.2, tol: 5.5, minS: -36.0, maxS: 14.0, cones: [11.0, 0.0, -11.0, -22.0, -33.0], corridorHw: 4.0 }
    ],
    sectors: ["S1 · 起步4桩+北渐缩弯", "S2 · 东区双发卡折返", "S3 · 南S弯+回程5桩绕桩", "S4 · 西区连续发卡尾段"]
  },
  fsc_endurance: {
    id: "fsc_endurance",
    name: "FSC 复合耐力测试环 (~1.21km)",
    fullName: "FSC 复合耐力高速环线（Bus-Stop 减速弯 + 高G高速弧 + 双发卡 + 6桩绕桩）",
    source: "LABSUS FSC D8 耐力工况复现（3.7m道宽 / 32弯 / Bus-Stop 重刹 / 高速扫弯 / 6桩高速绕桩）",
    tMin: 88.0,
    halfWidth: 1.85,
    coneOffset: 0.22,
    slalomZones: [{ axis: "y", coord: -70.0, tol: 7.0, minS: -50.0, maxS: 12.0, cones: [-45.5, -35.0, -24.5, -14.0, -3.5, 7.0], corridorHw: 4.2 }],
    sectors: ["S1 · Bus-Stop+高速北弧", "S2 · 东区复合折返发卡", "S3 · 南区双发卡连续弯", "S4 · 西区6桩绕桩+尾弯"]
  }
};

/* ============================================================================
 * 1. FSAE / FSC 官方动态赛积分计算器 (满分 100 + 75 + 100 = 275 分)
 * ============================================================================ */
function computeFsaeAccelScore(tSec) {
  if (!isFinite(tSec) || tSec <= 0) return 0;
  const tMin = 3.85;
  const tMax = tMin * 1.50; // 5.775s
  if (tSec <= tMin) return 100.0;
  if (tSec >= tMax) return 4.5;
  const ratio = ((tMax / tSec) - 1.0) / ((tMax / tMin) - 1.0);
  return Math.max(4.5, Math.min(100.0, 4.5 + 95.5 * ratio));
}

function computeFsaeSkidpadScore(tSec) {
  if (!isFinite(tSec) || tSec <= 0) return 0;
  const tMin = 4.85;
  const tMax = tMin * 1.25; // 6.0625s
  if (tSec <= tMin) return 75.0;
  if (tSec >= tMax) return 3.5;
  const num = Math.pow(tMax / tSec, 2) - 1.0;
  const den = Math.pow(tMax / tMin, 2) - 1.0;
  return Math.max(3.5, Math.min(75.0, 3.5 + 71.5 * (num / den)));
}

function computeFsaeAutocrossScore(tSec, trackId) {
  if (!isFinite(tSec) || tSec <= 0) return 0;
  const meta = FSAE_AUTOCROSS_META[trackId] || FSAE_AUTOCROSS_META.fsg;
  const tMin = meta.tMin;
  const tMax = tMin * 1.45;
  if (tSec <= tMin) return 100.0;
  if (tSec >= tMax) return 4.5;
  const ratio = ((tMax / tSec) - 1.0) / ((tMax / tMin) - 1.0);
  return Math.max(4.5, Math.min(100.0, 4.5 + 95.5 * ratio));
}

/* ============================================================================
 * 2. 通用桩桶碰撞检测（OBB 近似，匹配 FSAE 规则 DOO 撞桶罚时）
 * ============================================================================ */
function checkFsaeCones(cones, hitSet, posX, posY, psi, vehW, vehL) {
  if (!cones || !cones.length) return 0;
  const cPsi = Math.cos(psi), sPsi = Math.sin(psi);
  const halfW = (vehW || 1.42) * 0.5 + 0.08;
  const halfL = (vehL || 2.85) * 0.5 + 0.08;
  let newHits = 0;
  for (let i = 0; i < cones.length; i++) {
    const c = cones[i];
    if (c.hit || hitSet.has(c.id)) continue;
    const dx = c.x - posX;
    const dy = c.y - posY;
    if (Math.abs(dx) > 3.2 || Math.abs(dy) > 3.2) continue;
    // Vehicle frame: forward = (-sin(psi), cos(psi)), right = (cos(psi), sin(psi))
    const lx = dx * cPsi + dy * sPsi;
    const ly = -dx * sPsi + dy * cPsi;
    if (Math.abs(lx) <= halfW && Math.abs(ly) <= halfL) {
      c.hit = true;
      hitSet.add(c.id);
      newHits++;
    }
  }
  return newHits;
}

/* ============================================================================
 * 3. 赛事一：75m 直线加速赛 (FsaeAccelPath)
 * ============================================================================ */
/* Shared base class for FSAE track path generators (cone tracking + configurable surface conditions). */
class _FsaeBasePath {
  constructor(eventType, mu = 1.35, surfaceMode = "dry") {
    this.eventType = eventType;
    this.mu = mu;
    this.surfaceMode = surfaceMode || "dry";
    this.pts = [];
    this.cones = [];
    this._hitSet = new Set();
    this._hintIdx = 0;
  }

  setSurfaceMode(mode) {
    this.surfaceMode = mode || "dry";
  }

  resetCones() {
    this._hitSet.clear();
    this._hintIdx = 0;
    for (const c of this.cones) c.hit = false;
  }

  checkConeCollisions(x, y, psi, vehW, vehL) {
    return checkFsaeCones(this.cones, this._hitSet, x, y, psi, vehW, vehL);
  }

  getRoadElevation(x = 0, y = 0) {
    if (this.surfaceMode === "bumpy_airfield") {
      // Simulated concrete airfield expansion joints & corner ripples (±22mm + subtle chatter loss)
      const zJoint = 0.014 * Math.sin(x * 0.52 + y * 0.14) * Math.cos(y * 0.54);
      const zChatter = 0.008 * Math.sin((x - y) * 1.45);
      const zTot = zJoint + zChatter;
      const isKerb = Math.abs(zTot) > 0.014;
      return { z_road: zTot, isKerb, mu: isKerb ? this.mu * 0.88 : this.mu * 0.96 };
    }
    if (this.surfaceMode === "wet_patch") {
      // Deterministic localized wet corner/transition patches (0.58 * mu) creating genuine split-mu / damp apexes
      const pat = Math.sin(x * 0.13 + y * 0.09) + 0.45 * Math.cos(x * 0.07 - y * 0.16);
      const isWet = pat > 0.55;
      return { z_road: 0, isKerb: false, mu: isWet ? this.mu * 0.58 : this.mu };
    }
    return { z_road: 0, isKerb: false, mu: this.mu };
  }
}

class FsaeAccelPath extends _FsaeBasePath {
  constructor(mu = 1.35) {
    super("accel", mu);
    this.halfWidth = 1.80; // 3.6m lane width (>= 3.0m FSAE rule)
    this.timedLength = 75.0;
    this.runoffLength = 90.0; // >= 75m FSAE rule
    this.totalLength = 175.0;
    this.startState = { X: 0, Y: -0.30, psi: 0, u: 0 };
    this._build();
  }

  _build() {
    this.pts = [];
    for (let y = -10; y <= 165; y += 2.0) {
      this.pts.push({
        x: 0, y, refX: 0, refY: y,
        heading: 0, refHeading: 0,
        nx: 1, ny: 0,
        curvature: 0, refCurvature: 0,
        s: y + 10,
        v_max: y < 75.0 ? 55.0 : 0.0,
        turn: y < 0 ? "发车区" : (y <= 75.0 ? "75m 计时加速段" : "制动缓冲区")
      });
    }
    this.cones = [];
    const hw = this.halfWidth;
    let id = 0;
    for (let y = -5; y <= 165; y += 5.0) {
      const isGate = (Math.abs(y) < 0.1 || Math.abs(y - 75.0) < 0.1);
      const isBrakeZone = y > 75.0;
      const colL = isGate ? "orange_big" : (isBrakeZone ? "orange" : "blue");
      const colR = isGate ? "orange_big" : (isBrakeZone ? "orange" : "yellow");
      this.cones.push({ id: `acc_L_${id}`, x: -hw, y, color: colL, hit: false });
      this.cones.push({ id: `acc_R_${id}`, x: hw, y, color: colR, hit: false });
      if (isGate) {
        // Double big-orange timing gate cones per FSG/FSAE rules
        this.cones.push({ id: `acc_Lg_${id}`, x: -hw - 0.45, y, color: "orange_big", hit: false });
        this.cones.push({ id: `acc_Rg_${id}`, x: hw + 0.45, y, color: "orange_big", hit: false });
      }
      id++;
    }
    // End stop barrier cones
    for (let x = -1.2; x <= 1.21; x += 0.8) {
      this.cones.push({ id: `acc_end_${id++}`, x, y: 165, color: "orange", hit: false });
    }
  }

  getLookahead(fx, fy, u, distOverride) {
    const isAccel = (fy < this.timedLength);
    const turn = fy < 0 ? "发车准备区" : (isAccel ? "75m 全油门冲刺" : "终点制动区");
    return {
      targetHeading: 0,
      targetCurvature: 0,
      targetSpeed: isAccel ? 55.0 : 0.0,
      crossTrackError: fx,
      lineError: fx,
      refX: 0,
      refY: Math.max(-10, Math.min(165, fy + (distOverride || 0))),
      idx: Math.max(0, Math.min(this.pts.length - 1, Math.round((fy + 10) / 2))),
      s: Math.max(0, fy),
      turn
    };
  }
}

/* ============================================================================
 * 4. 赛事二：标准八字绕环赛 (FsaeSkidpadPath)
 *    官方 FSAE / FSG / FSC 几何：
 *      - 双切圆心距 18.25 m，左圆心 (-9.125, 0)，右圆心 (+9.125, 0)
 *      - 行驶中心半径 R_c = 9.125 m (直径 18.25 m)
 *      - 内圈桩桶直径 15.25 m (R_in = 7.625 m)，外圈桩桶直径 21.25 m (R_out = 10.625 m)
 *      - 赛道宽度 3.00 m
 *      - 行驶流程：入场直道 → 右圈×2（第2圈计时）→ 左圈×2（第2圈计时）→ 出场制动
 * ============================================================================ */
class FsaeSkidpadPath extends _FsaeBasePath {
  constructor(mu = 1.35, capFn = null) {
    super("skidpad", mu);
    this.Rc = 9.125;
    this.Rin = 7.625;
    this.Rout = 10.625;
    this.halfWidth = 1.50;
    this.entryLen = 15.0;
    this.exitLen = 24.0;
    this.circLen = 2 * Math.PI * this.Rc; // 57.334m per circle lap
    this.sEnterR = this.entryLen;
    this.sStartR2 = this.entryLen + this.circLen;
    this.sEndR2 = this.entryLen + 2 * this.circLen;
    this.sStartL2 = this.entryLen + 3 * this.circLen;
    this.sEndL2 = this.entryLen + 4 * this.circLen;
    this.totalLength = this.sEndL2 + this.exitLen;
    this.startState = { X: 0, Y: -this.entryLen + 0.5, psi: 0, u: 0 };

    // Determine safe steady cornering speed on R = 9.125m from vehicle capability (staying below rear breakaway)
    let ayTarget = this.mu * 9.81 * 0.74;
    if (capFn && typeof capFn.lateral === "function") {
      const ayCap = capFn.lateral(11.0);
      if (isFinite(ayCap) && ayCap > 4.0) {
        ayTarget = Math.min(ayTarget, ayCap * 0.78);
      }
    }
    this.vCorner = Math.max(7.8, Math.min(10.6, Math.sqrt(ayTarget * this.Rc)));

    this.pts = [];
    this.cones = [];
    this._hitSet = new Set();
    this._hintIdx = 0;
    this._build();
  }

  _build() {
    this.pts = [];
    const Rc = this.Rc;
    const ds = 0.45;
    let sAcc = 0;
    const pushPt = (x, y, heading, k, vMax, turn, phase) => {
      const nx = Math.cos(heading), ny = Math.sin(heading);
      this.pts.push({
        x, y, refX: x, refY: y,
        heading, refHeading: heading,
        nx, ny,
        curvature: k, refCurvature: k,
        s: sAcc, v_max: vMax, turn, phase
      });
    };

    // Phase 0: Entry chute y = -15 -> 0
    const nEnt = Math.round(this.entryLen / ds);
    for (let i = 0; i < nEnt; i++) {
      const d = (i / nEnt) * this.entryLen;
      sAcc = d;
      // Gently blend curvature in final 1.8m before circle entry
      const blend = d > (this.entryLen - 1.8) ? (d - (this.entryLen - 1.8)) / 1.8 : 0;
      const k = (-1.0 / Rc) * blend * 0.45;
      pushPt(0, -this.entryLen + d, 0, k, this.vCorner * 0.94, "入场直道", "ENTRY");
    }

    // Phase 1 & 2: Two CW laps around Right Circle (+Rc, 0)
    // Angle theta: 0 -> 4*PI. At theta=0: (0,0), heading=0 (+Y), turning RIGHT (CW => k = -1/Rc, heading = -theta)
    const nCirc = Math.round((2 * this.circLen) / ds);
    for (let i = 0; i < nCirc; i++) {
      const frac = i / nCirc;
      const theta = frac * 4 * Math.PI;
      const x = Rc * (1.0 - Math.cos(theta));
      const y = Rc * Math.sin(theta);
      let heading = -theta;
      while (heading > Math.PI) heading -= 2 * Math.PI;
      while (heading < -Math.PI) heading += 2 * Math.PI;
      sAcc = this.entryLen + frac * 2 * this.circLen;
      const isLap2 = (theta >= 2 * Math.PI);
      // Slight speed trim right before the figure-8 inflection at theta -> 4*PI
      const distToSwitch = (4 * Math.PI - theta) * Rc;
      const vTar = distToSwitch < 6.0 ? this.vCorner * 0.82 : this.vCorner;
      pushPt(x, y, heading, -1.0 / Rc, vTar, isLap2 ? "右环第2圈 (计时)" : "右环第1圈 (热身)", isLap2 ? "R_LAP2" : "R_LAP1");
    }

    // Phase 3 & 4: Two CCW laps around Left Circle (-Rc, 0)
    // Angle phi: 0 -> 4*PI. At phi=0: (0,0), heading=0 (+Y), turning LEFT (CCW => k = +1/Rc, heading = +phi)
    for (let i = 0; i < nCirc; i++) {
      const frac = i / nCirc;
      const phi = frac * 4 * Math.PI;
      const x = -Rc * (1.0 - Math.cos(phi));
      const y = Rc * Math.sin(phi);
      let heading = phi;
      while (heading > Math.PI) heading -= 2 * Math.PI;
      while (heading < -Math.PI) heading += 2 * Math.PI;
      sAcc = this.sEndR2 + frac * 2 * this.circLen;
      const isLap2 = (phi >= 2 * Math.PI);
      const distFromSwitch = phi * Rc;
      const vTar = distFromSwitch < 4.0 ? this.vCorner * 0.90 : this.vCorner;
      pushPt(x, y, heading, +1.0 / Rc, vTar, isLap2 ? "左环第2圈 (计时)" : "左环第1圈 (热身)", isLap2 ? "L_LAP2" : "L_LAP1");
    }

    // Phase 5: Exit chute y = 0 -> +24m (brake to stop)
    const nExt = Math.round(this.exitLen / ds);
    for (let i = 0; i <= nExt; i++) {
      const d = (i / nExt) * this.exitLen;
      sAcc = this.sEndL2 + d;
      const vTar = d < 4.0 ? this.vCorner * 0.65 : 0.0;
      pushPt(0, d, 0, 0, vTar, "出场制动区", "EXIT");
    }

    // Build regulation Figure-8 cones (16 inner + outer with gate clearances + entry/exit chutes)
    this.cones = [];
    let cid = 0;
    const addCircleCones = (cx, isRight) => {
      // 16 inner cones (R_in = 7.625m)
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * 2 * Math.PI;
        const x = cx + this.Rin * Math.cos(a);
        const y = this.Rin * Math.sin(a);
        // Right circle CW: inner is right (yellow); Left circle CCW: inner is left (blue)
        this.cones.push({ id: `sp_in_${cid++}`, x, y, color: isRight ? "yellow" : "blue", hit: false });
      }
      // 16 outer cones (R_out = 10.625m), omitting the center crossing chute (|x| < 1.85m and |y| < 6.5m)
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * 2 * Math.PI;
        const x = cx + this.Rout * Math.cos(a);
        const y = this.Rout * Math.sin(a);
        if (Math.abs(x) < 2.2 && Math.abs(y) < 7.2) continue;
        this.cones.push({ id: `sp_out_${cid++}`, x, y, color: isRight ? "blue" : "yellow", hit: false });
      }
    };
    addCircleCones(+Rc, true);
    addCircleCones(-Rc, false);

    // Entry & Exit chute cones strictly outside outer circle intersection (y = +-7.40m per FSAE D6 diagram)
    for (let y = -16.5; y <= -7.5; y += 3.0) {
      this.cones.push({ id: `sp_entL_${cid++}`, x: -1.65, y, color: "orange", hit: false });
      this.cones.push({ id: `sp_entR_${cid++}`, x: +1.65, y, color: "orange", hit: false });
    }
    for (let y = 7.5; y <= 24.0; y += 3.0) {
      this.cones.push({ id: `sp_extL_${cid++}`, x: -1.65, y, color: "orange", hit: false });
      this.cones.push({ id: `sp_extR_${cid++}`, x: +1.65, y, color: "orange", hit: false });
    }
    // Center timing gate big-orange cones at y = 0, x = +-1.90 (outside 3.0m chute per FSAE D6)
    this.cones.push({ id: `sp_gateL`, x: -1.90, y: 0, color: "orange_big", hit: false });
    this.cones.push({ id: `sp_gateR`, x: +1.90, y: 0, color: "orange_big", hit: false });
  }

  getLookahead(fx, fy, u, distOverride) {
    const pts = this.pts, N = pts.length;
    // Monotonic forward-biased local window prevents Figure-8 center crossing ambiguity!
    const lo = Math.max(0, this._hintIdx - 4);
    const hi = Math.min(N - 1, this._hintIdx + 24);
    let bestI = this._hintIdx, bestD2 = Infinity;
    for (let i = lo; i <= hi; i++) {
      const dx = fx - pts[i].x, dy = fy - pts[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; bestI = i; }
    }
    // Only update hint on primary call (not preview distOverride)
    if (distOverride === undefined) {
      this._hintIdx = bestI;
    }
    const leadM = (typeof distOverride === "number") ? distOverride : 0.0;
    const stepAhead = Math.round(leadM / 0.45);
    const lookIdx = Math.min(N - 1, bestI + stepAhead);
    const cp = pts[bestI];
    const lp = pts[lookIdx];
    const ey = (fx - cp.x) * cp.nx + (fy - cp.y) * cp.ny;
    return {
      targetHeading: cp.heading,
      targetCurvature: (typeof distOverride === "number") ? lp.curvature : cp.curvature,
      targetSpeed: cp.v_max,
      crossTrackError: ey,
      lineError: ey,
      refX: cp.x,
      refY: cp.y,
      idx: bestI,
      s: cp.s,
      turn: cp.turn,
      phase: cp.phase
    };
  }
}

/* ============================================================================
 * 4b. 专项测试：蛇形绕桩赛 (FsaeSlalomPath)
 *     FSAE D7 规则：6 个桩桶居中直线排布（桩距 12.0m ∈ [7.5m, 12.0m]），
 *     84m 计时段 + 18m 入场加速区 + 40m 终点制动区，道宽 8.0m，撞桶 +2.0s。
 * ============================================================================ */
class FsaeSlalomPath extends _FsaeBasePath {
  constructor(mu = 1.35, capFn = null) {
    super("slalom", mu);
    this.conePitch = 12.0;
    this.nCones = 6;
    this.timedLength = 84.0;
    this.entryLen = 18.0;
    this.runoffLength = 40.0;
    this.totalLength = this.entryLen + this.timedLength + this.runoffLength;
    this.halfWidth = 4.0;
    this.weaveAmp = 2.05;
    this.startState = { X: 0, Y: -16.0, psi: 0, u: 0 };

    let ayTarget = this.mu * 9.81 * 0.72;
    if (capFn && typeof capFn.lateral === "function") {
      const ayCap = capFn.lateral(11.0);
      if (isFinite(ayCap) && ayCap > 4.0) {
        ayTarget = Math.min(ayTarget, ayCap * 0.78);
      }
    }
    this.vSlalom = Math.max(8.2, Math.min(11.2, Math.sqrt(ayTarget / 0.145)));

    this.pts = [];
    this.cones = [];
    this._hitSet = new Set();
    this._dy = 0.5;
    this._build();
  }

  _build() {
    this.pts = [];
    const dy = this._dy;
    const yStart = -this.entryLen;
    const yEnd = this.timedLength + this.runoffLength;
    const smoothstep = (e0, e1, x) => {
      const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    for (let y = yStart; y <= yEnd + 1e-6; y += dy) {
      let refX = 0;
      if (y > 0 && y < this.timedLength) {
        const env = smoothstep(0.0, 10.0, y) * (1.0 - smoothstep(this.timedLength - 10.0, this.timedLength, y));
        refX = -this.weaveAmp * env * Math.sin(Math.PI * (y - 6.0) / this.conePitch);
      }
      const turn = y < 0 ? "入场加速区" : (y <= this.timedLength ? "蛇形绕桩计时段 (6桩·12m)" : "终点制动区");
      let vTar = this.vSlalom;
      if (y >= this.timedLength) vTar = 0.0;
      else if (y >= this.timedLength - 2.0) vTar = this.vSlalom * 0.85;
      this.pts.push({
        x: 0, y,
        refX, refY: y,
        heading: 0, refHeading: 0,
        nx: 1, ny: 0,
        curvature: 0, refCurvature: 0,
        s: y - yStart,
        v_max: vTar,
        turn
      });
    }

    const N = this.pts.length;
    for (let i = 0; i < N; i++) {
      const a = this.pts[Math.max(0, i - 1)];
      const b = this.pts[Math.min(N - 1, i + 1)];
      this.pts[i].refHeading = Math.atan2(-(b.refX - a.refX), Math.max(1e-4, b.refY - a.refY));
    }
    const rawK = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = this.pts[Math.max(0, i - 2)];
      const b = this.pts[Math.min(N - 1, i + 2)];
      let dh = b.refHeading - a.refHeading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const ds2 = Math.max(0.4, Math.hypot(b.refX - a.refX, b.refY - a.refY));
      rawK[i] = dh / ds2;
    }
    for (let pass = 0; pass < 2; pass++) {
      const tmp = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const i0 = Math.max(0, i - 1), i1 = Math.min(N - 1, i + 1);
        tmp[i] = 0.25 * rawK[i0] + 0.50 * rawK[i] + 0.25 * rawK[i1];
      }
      rawK.set(tmp);
    }
    for (let i = 0; i < N; i++) this.pts[i].refCurvature = rawK[i];

    this.cones = [];
    for (let k = 0; k < this.nCones; k++) {
      this.cones.push({
        id: `sl_mid_${k}`,
        x: 0,
        y: 12.0 + k * this.conePitch,
        color: "slalom",
        hit: false
      });
    }
    const hw = this.halfWidth;
    let cid = 0;
    for (let y = -18.0; y <= 120.0 + 1e-6; y += 6.0) {
      const isGate = (Math.abs(y) < 0.1 || Math.abs(y - this.timedLength) < 0.1);
      const isBrake = (y > this.timedLength);
      const colL = isGate ? "orange_big" : (isBrake ? "orange" : "blue");
      const colR = isGate ? "orange_big" : (isBrake ? "orange" : "yellow");
      this.cones.push({ id: `sl_L_${cid}`, x: -hw, y, color: colL, hit: false });
      this.cones.push({ id: `sl_R_${cid}`, x: hw, y, color: colR, hit: false });
      if (isGate) {
        this.cones.push({ id: `sl_Lg_${cid}`, x: -hw - 0.45, y, color: "orange_big", hit: false });
        this.cones.push({ id: `sl_Rg_${cid}`, x: hw + 0.45, y, color: "orange_big", hit: false });
      }
      cid++;
    }
    for (let x = -2.4; x <= 2.41; x += 1.2) {
      this.cones.push({ id: `sl_end_${cid++}`, x, y: this.timedLength + this.runoffLength, color: "orange", hit: false });
    }
  }

  getLookahead(fx, fy, u, distOverride) {
    const pts = this.pts, N = pts.length;
    const bestI = Math.max(0, Math.min(N - 1, Math.round((fy + this.entryLen) / this._dy)));
    const leadM = (typeof distOverride === "number") ? distOverride : 0.0;
    const lookIdx = Math.max(0, Math.min(N - 1, bestI + Math.round(leadM / this._dy)));
    const cp = pts[bestI];
    const lp = pts[lookIdx];
    const rNx = Math.cos(cp.refHeading), rNy = Math.sin(cp.refHeading);
    const lineError = (fx - cp.refX) * rNx + (fy - cp.refY) * rNy;
    return {
      targetHeading: cp.refHeading,
      targetCurvature: (typeof distOverride === "number") ? lp.refCurvature : cp.refCurvature,
      targetSpeed: cp.v_max,
      crossTrackError: fx,
      lineError,
      refX: cp.refX,
      refY: cp.refY,
      idx: bestI,
      s: Math.max(0, fy),
      turn: cp.turn
    };
  }
}

/* ============================================================================
 * 5. 赛事三：单圈赛 / 高速避障赛 (FsaeAutocrossPath)
 *    支持：FSG 德国官方 / FSI 意大利官方 / FSC 744m 规则全要素标准单圈
 * ============================================================================ */
class FsaeAutocrossPath extends _FsaeBasePath {
  constructor(trackId = "fsg", mu = 1.35, capFn = null) {
    super("autocross", mu);
    this.trackId = FSAE_AUTOCROSS_META[trackId] ? trackId : "fsg";
    this.meta = FSAE_AUTOCROSS_META[this.trackId];
    this.mu = mu;
    this.halfWidth = this.meta.halfWidth;
    this.pts = [];
    this.cones = [];
    this._hitSet = new Set();
    this._hintIdx = 0;
    this.totalLength = 0;
    this.startState = { X: 0, Y: 0, psi: 0, u: 0 };
    this.capabilityMode = capFn ? "car" : "legacy";
    this.capabilityFn = capFn || null;
    this.driverMode = "race";
    this.closed = true;
    this._build(capFn);
  }

  _catmullRomClosed(ctrl, stepM) {
    const n = ctrl.length;
    const out = [];
    for (let i = 0; i < n; i++) {
      const p0 = ctrl[(i - 1 + n) % n];
      const p1 = ctrl[i];
      const p2 = ctrl[(i + 1) % n];
      const p3 = ctrl[(i + 2) % n];
      const segL = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const m = Math.max(2, Math.round(segL / stepM));
      for (let j = 0; j < m; j++) {
        const t = j / m, t2 = t * t, t3 = t2 * t;
        const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
        const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
        out.push([x, y]);
      }
    }
    return out;
  }

  _build(capFn) {
    let rawCtrl, rawLeft = null, rawRight = null;
    if (this.trackId === "fsg") {
      rawCtrl = FSAE_TRACK_DATA.FSG.center;
      rawLeft = FSAE_TRACK_DATA.FSG.left;
      rawRight = FSAE_TRACK_DATA.FSG.right;
    } else if (this.trackId === "fsi") {
      rawCtrl = FSAE_TRACK_DATA.FSI.center;
      rawLeft = FSAE_TRACK_DATA.FSI.left;
      rawRight = FSAE_TRACK_DATA.FSI.right;
    } else if (this.trackId === "tech_esses") {
      rawCtrl = FSAE_TRACK_DATA.TECH_ESSES;
    } else if (this.trackId === "fsc_endurance") {
      rawCtrl = FSAE_TRACK_DATA.FSC_ENDURANCE;
    } else {
      rawCtrl = FSAE_TRACK_DATA.FSC_CTRL;
    }

    const stepM = (this.trackId === "fsg" || this.trackId === "fsi") ? 0.85 : 1.0;
    const dense = this._catmullRomClosed(rawCtrl, stepM);
    const N = dense.length;

    // 1. Centerline geometry (heading, normal, arc length, raw curvature)
    this.pts = new Array(N);
    let sAcc = 0;
    for (let i = 0; i < N; i++) {
      const prev = dense[(i - 1 + N) % N];
      const cur = dense[i];
      const next = dense[(i + 1) % N];
      if (i > 0) sAcc += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
      const dx = next[0] - prev[0], dy = next[1] - prev[1];
      const heading = Math.atan2(-dx, dy);
      const nx = Math.cos(heading), ny = Math.sin(heading);
      this.pts[i] = {
        x: cur[0], y: cur[1],
        refX: cur[0], refY: cur[1],
        heading, refHeading: heading,
        nx, ny,
        s: sAcc,
        curvature: 0, refCurvature: 0,
        offset: 0,
        v_max: 25.0,
        turn: "赛道段"
      };
    }
    const lastSeg = Math.hypot(dense[0][0] - dense[N - 1][0], dense[0][1] - dense[N - 1][1]);
    this.totalLength = sAcc + lastSeg;

    // 2. Smooth curvature over +-2 samples (stable on tight R=4..6m hairpins)
    const rawK = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = this.pts[(i - 2 + N) % N];
      const b = this.pts[(i + 2) % N];
      let dh = b.heading - a.heading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const ds2 = Math.max(0.4, Math.hypot(b.x - a.x, b.y - a.y));
      rawK[i] = dh / ds2;
    }
    for (let pass = 0; pass < 2; pass++) {
      const tmp = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        tmp[i] = 0.25 * rawK[(i - 1 + N) % N] + 0.50 * rawK[i] + 0.25 * rawK[(i + 1) % N];
      }
      rawK.set(tmp);
    }

    const slZones = Array.isArray(this.meta.slalomZones) ? this.meta.slalomZones : [];
    const findSlalomZone = (x, y) => {
      for (let z = 0; z < slZones.length; z++) {
        const zn = slZones[z];
        if (zn.axis === "y") {
          if (Math.abs(x - zn.coord) < (zn.tol || 7.0) && y >= zn.minS && y <= zn.maxS) return zn;
        } else {
          if (Math.abs(y - zn.coord) < (zn.tol || 7.0) && x >= zn.minS && x <= zn.maxS) return zn;
        }
      }
      return null;
    };
    const isFscSlalom = (x, y) => !!findSlalomZone(x, y);

    // 3. Narrow-corridor racing line offset (gentle apex clipping inside safe cone clearance)
    const maxOff = this.meta.coneOffset;
    const offArr = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      // Inside slalom zones keep centered lane clearance around centerline slalom cones
      const desired = isFscSlalom(this.pts[i].x, this.pts[i].y) ? 0.0 : (-Math.tanh(rawK[i] * 8.0) * maxOff);
      offArr[i] = desired;
    }
    for (let pass = 0; pass < 6; pass++) {
      const tmp = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        tmp[i] = 0.25 * offArr[(i - 1 + N) % N] + 0.50 * offArr[i] + 0.25 * offArr[(i + 1) % N];
      }
      offArr.set(tmp);
    }
    for (let i = 0; i < N; i++) {
      const pt = this.pts[i];
      pt.offset = offArr[i];
      pt.refX = pt.x + pt.nx * pt.offset;
      pt.refY = pt.y + pt.ny * pt.offset;
      pt.curvature = rawK[i];
    }
    // Recompute refHeading & refCurvature on shifted racing line
    for (let i = 0; i < N; i++) {
      const a = this.pts[(i - 1 + N) % N];
      const b = this.pts[(i + 1) % N];
      this.pts[i].refHeading = Math.atan2(-(b.refX - a.refX), b.refY - a.refY);
    }
    for (let i = 0; i < N; i++) {
      const a = this.pts[(i - 2 + N) % N];
      const b = this.pts[(i + 2) % N];
      let dh = b.refHeading - a.refHeading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const ds2 = Math.max(0.4, Math.hypot(b.refX - a.refX, b.refY - a.refY));
      this.pts[i].refCurvature = dh / ds2;
    }

    // 4. Sector names & Forward-Backward Friction-Circle Speed Envelope
    let ayMax = this.mu * 9.81 * 0.80;
    let aAcc = 8.2;
    let aBrk = 10.8;
    const hasCap = !!(capFn && typeof capFn.lateral === "function");
    if (hasCap) {
      const ayMid = capFn.lateral(18.0);
      if (isFinite(ayMid) && ayMid > 4.0) ayMax = Math.min(this.mu * 9.81 * 0.96, ayMid * 0.93);
      if (typeof capFn.brake === "function") {
        const bMid = capFn.brake(20.0);
        if (isFinite(bMid) && bMid > 4.0) aBrk = Math.max(7.5, bMid * 0.93);
      }
      if (typeof capFn.accel === "function") {
        const aMid = capFn.accel(18.0);
        if (isFinite(aMid) && aMid > 2.5) aAcc = Math.max(6.0, aMid * 0.94);
      }
    }
    const vCapTop = 36.0; // ~130 km/h realistic FSAE autocross ceiling
    const vArr = new Float64Array(N);
    const sectorNames = Array.isArray(this.meta.sectors) ? this.meta.sectors : [
      "S1 技术弯段", "S2 连续S弯段", "S3 复合高速段", "S4 末端折返段"
    ];
    for (let i = 0; i < N; i++) {
      const pt = this.pts[i];
      const absK = Math.max(Math.abs(pt.refCurvature), Math.abs(pt.curvature) * 0.90);
      // Slight margin on tight R < 9m hairpins so vehicle never clips inner/outer cones
      const tightScale = absK > 0.11 ? 0.82 : (absK > 0.07 ? 0.92 : 1.0);
      let ayPt = ayMax;
      if (hasCap) {
        const vEst = Math.sqrt((ayMax * tightScale) / (absK + 1e-4));
        const latV = capFn.lateral(vEst);
        if (isFinite(latV) && latV > 4.0) ayPt = Math.min(this.mu * 9.81 * 0.97, latV * 0.93);
      }
      vArr[i] = Math.min(vCapTop, Math.sqrt((ayPt * tightScale) / (absK + 1e-4)));
      const sFrac = pt.s / Math.max(1, this.totalLength);
      const secIdx = Math.min(3, Math.floor(sFrac * 4));
      pt.sector = secIdx + 1;
      const zn = findSlalomZone(pt.x, pt.y);
      if (zn) {
        pt.turn = `S${pt.sector} ${zn.cones.length}桩蛇形绕桩`;
        const cHw = zn.corridorHw || 4.2;
        if (zn.axis === "y") {
          pt.ribbonCenterX = zn.coord;
          pt.ribbonNx = (pt.nx >= 0) ? 1 : -1;
          pt.ribbonNy = 0;
        } else {
          pt.ribbonCenterY = zn.coord;
          pt.ribbonNx = 0;
          pt.ribbonNy = (pt.ny >= 0) ? 1 : -1;
        }
        pt.ribbonHalfWidth = cHw;
      } else {
        // Check 5m entry/exit taper for any slalom zone
        for (let z = 0; z < slZones.length; z++) {
          const sz = slZones[z];
          const cHw = sz.corridorHw || 4.2;
          if (sz.axis === "y" && Math.abs(pt.x - sz.coord) < (sz.tol || 7.0) + 2.0) {
            if (pt.y > sz.maxS && pt.y <= sz.maxS + 5.0) {
              const blend = (sz.maxS + 5.0 - pt.y) / 5.0;
              pt.ribbonCenterX = pt.x * (1 - blend) + sz.coord * blend;
              pt.ribbonHalfWidth = this.halfWidth + (cHw - this.halfWidth) * blend;
            } else if (pt.y >= sz.minS - 5.0 && pt.y < sz.minS) {
              const blend = (pt.y - (sz.minS - 5.0)) / 5.0;
              pt.ribbonCenterX = pt.x * (1 - blend) + sz.coord * blend;
              pt.ribbonHalfWidth = this.halfWidth + (cHw - this.halfWidth) * blend;
            }
          } else if (sz.axis === "x" && Math.abs(pt.y - sz.coord) < (sz.tol || 7.0) + 2.0) {
            if (pt.x > sz.maxS && pt.x <= sz.maxS + 5.0) {
              const blend = (sz.maxS + 5.0 - pt.x) / 5.0;
              pt.ribbonCenterY = pt.y * (1 - blend) + sz.coord * blend;
              pt.ribbonHalfWidth = this.halfWidth + (cHw - this.halfWidth) * blend;
              pt.ribbonNx = 0; pt.ribbonNy = 1;
            } else if (pt.x >= sz.minS - 5.0 && pt.x < sz.minS) {
              const blend = (pt.x - (sz.minS - 5.0)) / 5.0;
              pt.ribbonCenterY = pt.y * (1 - blend) + sz.coord * blend;
              pt.ribbonHalfWidth = this.halfWidth + (cHw - this.halfWidth) * blend;
              pt.ribbonNx = 0; pt.ribbonNy = 1;
            }
          }
        }
        const sTag = `S${pt.sector}`;
        if (absK > 0.105) pt.turn = `${sTag} 发卡急弯`;
        else if (absK > 0.055) pt.turn = `${sTag} 连续减速弯`;
        else if (absK > 0.025) pt.turn = `${sTag} 高速S弯`;
        else pt.turn = secIdx === 0 ? `${sTag} 发车冲刺` : `${sTag} 短加速直道`;
      }
    }
    // 4 cyclic passes forward (accel) + backward (braking) with friction-circle derating
    for (let cyc = 0; cyc < 4; cyc++) {
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const d = Math.hypot(this.pts[j].refX - this.pts[i].refX, this.pts[j].refY - this.pts[i].refY);
        const kP = Math.abs(this.pts[i].refCurvature || 0);
        const ayUse = vArr[i] * vArr[i] * kP;
        const latRef = hasCap ? Math.max(4.0, capFn.lateral(vArr[i])) : Math.max(4.0, ayMax);
        const latF = Math.min(0.95, ayUse / latRef);
        const aA = (hasCap && typeof capFn.accel === "function" ? capFn.accel(vArr[i]) * 0.92 : aAcc) * Math.sqrt(Math.max(0.10, 1.0 - latF * latF));
        const vNext = Math.sqrt(vArr[i] * vArr[i] + 2 * aA * d);
        if (vNext < vArr[j]) vArr[j] = vNext;
      }
      for (let i = N - 1; i >= 0; i--) {
        const j = (i + 1) % N;
        const d = Math.hypot(this.pts[j].refX - this.pts[i].refX, this.pts[j].refY - this.pts[i].refY);
        const kN = Math.abs(this.pts[j].refCurvature || 0);
        const ayUse = vArr[j] * vArr[j] * kN;
        const latRef = hasCap ? Math.max(4.0, capFn.lateral(vArr[j])) : Math.max(4.0, ayMax);
        const latF = Math.min(0.95, ayUse / latRef);
        const aB = (hasCap && typeof capFn.brake === "function" ? capFn.brake(vArr[j]) * 0.93 : aBrk) * Math.sqrt(Math.max(0.10, 1.0 - latF * latF));
        const vPrev = Math.sqrt(vArr[j] * vArr[j] + 2 * aB * d);
        if (vPrev < vArr[i]) vArr[i] = vPrev;
      }
    }
    for (let i = 0; i < N; i++) this.pts[i].v_max = Math.max(4.5, vArr[i]);

    // 5. Build Cone Array (real cones for FSG/FSI; rule-generated +-1.8m blue/yellow + orange gate for FSC_STD)
    this.cones = [];
    let cid = 0;
    if (rawLeft && rawRight) {
      for (const p of rawLeft) {
        const isGate = Math.hypot(p[0] - this.pts[0].x, p[1] - this.pts[0].y) < 3.0;
        this.cones.push({ id: `ac_L_${cid++}`, x: p[0], y: p[1], color: isGate ? "orange_big" : "blue", hit: false });
      }
      for (const p of rawRight) {
        const isGate = Math.hypot(p[0] - this.pts[0].x, p[1] - this.pts[0].y) < 3.0;
        this.cones.push({ id: `ac_R_${cid++}`, x: p[0], y: p[1], color: isGate ? "orange_big" : "yellow", hit: false });
      }
    } else {
      // FSC_STD: place cones every ~4.0m along both track edges (halfWidth = 1.8m -> 3.6m lane),
      // and widen the S2 slalom corridor (x=66, y=5..61) with 5 centerline slalom cones at 11.0m pitch
      let nextConeS = 0;
      for (let i = 0; i < N; i++) {
        const pt = this.pts[i];
        if (isFscSlalom(pt.x, pt.y)) {
          nextConeS = pt.s + 3.2;
          continue;
        }
        if (pt.s >= nextConeS) {
          const isGate = (pt.s < 2.0);
          const hw = this.halfWidth;
          this.cones.push({
            id: `fsc_L_${cid++}`,
            x: pt.x - pt.nx * hw, y: pt.y - pt.ny * hw,
            color: isGate ? "orange_big" : "blue", hit: false
          });
          this.cones.push({
            id: `fsc_R_${cid++}`,
            x: pt.x + pt.nx * hw, y: pt.y + pt.ny * hw,
            color: isGate ? "orange_big" : "yellow", hit: false
          });
          if (isGate) {
            this.cones.push({ id: `fsc_Lg`, x: pt.x - pt.nx * (hw + 0.45), y: pt.y - pt.ny * (hw + 0.45), color: "orange_big", hit: false });
            this.cones.push({ id: `fsc_Rg`, x: pt.x + pt.nx * (hw + 0.45), y: pt.y + pt.ny * (hw + 0.45), color: "orange_big", hit: false });
          }
          // Closer spacing in tight corners/slalom (3.2m) vs straights (4.5m)
          nextConeS = pt.s + (Math.abs(pt.curvature) > 0.06 ? 3.2 : 4.5);
        }
      }
      for (let z = 0; z < slZones.length; z++) {
        const zn = slZones[z];
        const cHw = zn.corridorHw || 4.4;
        if (zn.axis === "y") {
          for (let k = 0; k < zn.cones.length; k++) {
            this.cones.push({ id: `${this.trackId}_sl_${z}_${k}`, x: zn.coord, y: zn.cones[k], color: "slalom", hit: false });
          }
          for (let y = zn.maxS - 1.0; y >= zn.minS + 1.0; y -= 4.5) {
            this.cones.push({ id: `slL_${z}_${cid++}`, x: zn.coord + cHw, y, color: "blue", hit: false });
            this.cones.push({ id: `slR_${z}_${cid++}`, x: zn.coord - cHw, y, color: "yellow", hit: false });
          }
        } else {
          for (let k = 0; k < zn.cones.length; k++) {
            this.cones.push({ id: `${this.trackId}_sl_${z}_${k}`, x: zn.cones[k], y: zn.coord, color: "slalom", hit: false });
          }
          for (let x = zn.maxS - 1.0; x >= zn.minS + 1.0; x -= 4.5) {
            this.cones.push({ id: `slL_${z}_${cid++}`, x, y: zn.coord + cHw, color: "blue", hit: false });
            this.cones.push({ id: `slR_${z}_${cid++}`, x, y: zn.coord - cHw, color: "yellow", hit: false });
          }
        }
      }
    }

    const p0 = this.pts[0];
    this.startState = { X: p0.refX, Y: p0.refY, psi: p0.refHeading, u: 0 };
  }

  resetCones() {
    this._hitSet.clear();
    this._hintIdx = 0;
    for (const c of this.cones) c.hit = false;
  }

  checkConeCollisions(x, y, psi, vehW, vehL) {
    return checkFsaeCones(this.cones, this._hitSet, x, y, psi, vehW, vehL);
  }

  _nearestIdx(x, y, hint) {
    const pts = this.pts, N = pts.length;
    let bestI = hint, bestD2 = Infinity;
    const win = 35;
    for (let d = -win; d <= win; d++) {
      const idx = (hint + d + N) % N;
      const dx = x - pts[idx].refX, dy = y - pts[idx].refY;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; bestI = idx; }
    }
    if (bestD2 > 144) {
      for (let i = 0; i < N; i++) {
        const dx = x - pts[i].refX, dy = y - pts[i].refY;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; bestI = i; }
      }
    }
    return bestI;
  }

  getLookahead(fx, fy, u, distOverride) {
    const pts = this.pts, N = pts.length;
    const bestI = this._nearestIdx(fx, fy, this._hintIdx);
    if (distOverride === undefined) this._hintIdx = bestI;
    const avgDs = this.totalLength / Math.max(1, N);
    const leadM = (typeof distOverride === "number") ? distOverride : 0.0;
    const lookIdx = (bestI + Math.round(leadM / avgDs)) % N;
    const cp = pts[bestI];
    const lp = pts[lookIdx];
    const rNx = Math.cos(cp.refHeading), rNy = Math.sin(cp.refHeading);
    const lineError = (fx - cp.refX) * rNx + (fy - cp.refY) * rNy;
    const crossTrackError = (fx - cp.x) * cp.nx + (fy - cp.y) * cp.ny;
    return {
      targetHeading: cp.refHeading,
      targetCurvature: (typeof distOverride === "number") ? lp.refCurvature : cp.refCurvature,
      targetSpeed: cp.v_max,
      crossTrackError,
      lineError,
      refX: cp.refX,
      refY: cp.refY,
      idx: bestI,
      s: cp.s,
      turn: cp.turn,
      sector: cp.sector || 1
    };
  }
}

/* ============================================================================
 * 7. 专项测试四：ISO 3888-2 双移线紧急避障 (FsaeDlcPath / Moose Evasive Test)
 * ============================================================================ */
class FsaeDlcPath extends _FsaeBasePath {
  constructor(mu = 1.35, surfaceMode = "dry") {
    super("dlc", mu, surfaceMode);
    this.halfWidth = 1.65;
    this.entryGateY = 35.0;
    this.exitGateY = 99.0;
    this.timedLength = 64.0; // 35m .. 99m ISO 3888-2 test corridor
    this.totalLength = 175.0;
    this.startState = { X: 0, Y: -0.30, psi: 0, u: 0 };
    this._build();
  }

  _build() {
    this.pts = [];
    const latOffset = -3.20; // ISO 3888-2 shifted left offset box (m)
    const centerAtY = (y) => {
      if (y <= 50.0) return 0.0;
      if (y <= 63.5) {
        const t = (y - 50.0) / 13.5;
        return 0.5 * latOffset * (1 - Math.cos(Math.PI * t));
      }
      if (y <= 74.5) return latOffset;
      if (y <= 87.0) {
        const t = (y - 74.5) / 12.5;
        return 0.5 * latOffset * (1 + Math.cos(Math.PI * t));
      }
      return 0.0;
    };
    const vEntry = Math.min(23.5, Math.max(17.0, 21.8 * Math.sqrt(Math.max(0.6, this.mu) / 1.35)));
    let sAcc = 0, prevX = 0, prevY = -5;
    for (let y = -5.0; y <= 165.0; y += 0.75) {
      const x = centerAtY(y);
      if (y > -5.0) sAcc += Math.hypot(x - prevX, y - prevY);
      prevX = x; prevY = y;
      let turn = "加速助跑段";
      if (y >= 35 && y < 50) turn = "S1 · 入口门 (Gate 1)";
      else if (y >= 50 && y < 63.5) turn = "S2 · 左切快速换道 (-3.2m)";
      else if (y >= 63.5 && y < 74.5) turn = "S2 · 偏置避障盒 (Box)";
      else if (y >= 74.5 && y < 87.0) turn = "S3 · 右摆快速回正";
      else if (y >= 87.0 && y <= 99.0) turn = "S4 · 出口门 (Gate 3)";
      else if (y > 99.0) turn = "终点制动停止区";
      const vmax = y <= 101.0 ? vEntry : 0.0;
      this.pts.push({
        x, y, refX: x, refY: y,
        heading: 0, refHeading: 0, nx: 1, ny: 0,
        curvature: 0, refCurvature: 0, s: sAcc,
        v_max: vmax, turn, sector: y < 63.5 ? 1 : (y < 74.5 ? 2 : (y < 87 ? 3 : 4))
      });
    }
    const N = this.pts.length;
    for (let i = 0; i < N; i++) {
      const a = this.pts[Math.max(0, i - 1)];
      const b = this.pts[Math.min(N - 1, i + 1)];
      const h = Math.atan2(-(b.x - a.x), b.y - a.y);
      this.pts[i].heading = h; this.pts[i].refHeading = h;
      this.pts[i].nx = Math.cos(h); this.pts[i].ny = Math.sin(h);
    }
    for (let i = 0; i < N; i++) {
      const a = this.pts[Math.max(0, i - 2)];
      const b = this.pts[Math.min(N - 1, i + 2)];
      let dh = b.heading - a.heading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const ds = Math.max(0.4, Math.hypot(b.x - a.x, b.y - a.y));
      this.pts[i].curvature = dh / ds;
      this.pts[i].refCurvature = dh / ds;
    }
    this.totalLength = sAcc;
    // ISO 3888-2 cone gates & corridors
    this.cones = [];
    let id = 0;
    const addBox = (y0, y1, cx, hw, step, colL, colR) => {
      for (let y = y0; y <= y1 + 1e-4; y += step) {
        const g = (Math.abs(y - 35.0) < 0.2 || Math.abs(y - 99.0) < 0.2);
        this.cones.push({ id: `dlc_L_${id}`, x: cx - hw, y, color: g ? "orange_big" : colL, hit: false });
        this.cones.push({ id: `dlc_R_${id}`, x: cx + hw, y, color: g ? "orange_big" : colR, hit: false });
        id++;
      }
    };
    addBox(0, 34, 0, 2.2, 6.0, "blue", "yellow");
    addBox(35, 50, 0, 1.65, 3.0, "blue", "yellow"); // Entry Lane 15m
    addBox(63.5, 74.5, latOffset, 1.60, 2.75, "slalom", "slalom"); // Shifted Offset Box 11m
    addBox(87, 99, 0, 1.70, 3.0, "blue", "yellow"); // Exit Lane 12m
    addBox(104, 160, 0, 2.2, 7.0, "orange", "orange");
  }

  getLookahead(fx, fy, u, distOverride) {
    const pts = this.pts, N = pts.length;
    const bestI = this._nearestIdx(fx, fy, this._hintIdx);
    if (distOverride === undefined) this._hintIdx = bestI;
    const avgDs = this.totalLength / Math.max(1, N);
    const leadM = (typeof distOverride === "number") ? distOverride : 0.0;
    const lookIdx = Math.min(N - 1, Math.max(0, bestI + Math.round(leadM / Math.max(0.2, avgDs))));
    const cp = pts[bestI];
    const lp = pts[lookIdx];
    const lineError = (fx - cp.refX) * Math.cos(cp.refHeading) + (fy - cp.refY) * Math.sin(cp.refHeading);
    return {
      targetHeading: cp.refHeading,
      targetCurvature: (typeof distOverride === "number") ? lp.refCurvature : cp.refCurvature,
      targetSpeed: cp.v_max,
      crossTrackError: lineError,
      lineError,
      refX: cp.refX,
      refY: cp.refY,
      idx: bestI,
      s: cp.s,
      turn: cp.turn,
      sector: cp.sector || 1
    };
  }

  _nearestIdx(x, y, hint) {
    const pts = this.pts, N = pts.length;
    let bestI = hint, bestD2 = Infinity;
    const lo = Math.max(0, hint - 18), hi = Math.min(N - 1, hint + 45);
    for (let i = lo; i <= hi; i++) {
      const dx = x - pts[i].refX, dy = y - pts[i].refY;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; bestI = i; }
    }
    if (bestD2 > 100) {
      for (let i = 0; i < N; i++) {
        const dx = x - pts[i].refX, dy = y - pts[i].refY;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; bestI = i; }
      }
    }
    return bestI;
  }
}

/* ============================================================================
 * 8. 专项测试五：弯中重刹变曲率 (FsaeTrailBrakePath / Decreasing-Radius Spiral)
 * ============================================================================ */
class FsaeTrailBrakePath extends _FsaeBasePath {
  constructor(mu = 1.35, capFn = null, surfaceMode = "dry") {
    super("trail_brake", mu, surfaceMode);
    this.halfWidth = 1.85;
    this.timedLength = 0;
    this.finishS = 0;
    this.totalLength = 0;
    this.startState = { X: 0, Y: -0.30, psi: 0, u: 0 };
    this._build(capFn);
  }

  _build(capFn) {
    const rawPts = [];
    // 1) Straight sprint (Y = -2 .. 64m -> reaches ~105 km/h)
    for (let y = -2; y <= 64; y += 1.0) {
      rawPts.push({ x: 0, y, sector: 1, tag: y < 44 ? "S1 · 直线全油门冲刺" : "S1 · 50m 重刹入弯点" });
    }
    // 2) Closing-Radius Decreasing Right-Hand Spiral (R: 34m -> 8.8m over 185 deg)
    let px = 0, py = 64, psi = 0; // psi = 0 (+Y north), clockwise right turn decreases psi (turns right)
    const dTheta = 0.032; // ~1.83 deg steps
    const totalTheta = 185 * Math.PI / 180;
    for (let th = dTheta; th <= totalTheta; th += dTheta) {
      const frac = th / totalTheta;
      const R = 34.0 - 25.2 * Math.pow(frac, 1.08); // smoothly shrinks 34m -> 8.8m
      const ds = R * dTheta;
      psi -= dTheta; // right turn decreases mathematical heading relative +Y (dx = -sin(psi)*ds)
      px += -Math.sin(psi) * ds;
      py += Math.cos(psi) * ds;
      const tag = frac < 0.35 ? "S2 · R34m 渐缩入弯" : (frac < 0.72 ? "S2 · 重刹载荷转移 (R18m)" : "S3 · 极限弯心 R8.8m");
      rawPts.push({ x: px, y: py, sector: frac < 0.65 ? 2 : 3, tag });
    }
    // 3) Exit S-Kink (smooth Left R=13m over 62 deg) -> Finish Chute & Stop
    const leftTheta = 62 * Math.PI / 180;
    for (let th = dTheta; th <= leftTheta; th += dTheta) {
      const ds = 13.5 * dTheta;
      psi += dTheta;
      px += -Math.sin(psi) * ds;
      py += Math.cos(psi) * ds;
      rawPts.push({ x: px, y: py, sector: 4, tag: "S4 · 出弯反打 S 折返" });
    }
    const finishStartIdx = rawPts.length;
    for (let d = 1.0; d <= 68.0; d += 1.0) {
      px += -Math.sin(psi) * 1.0;
      py += Math.cos(psi) * 1.0;
      rawPts.push({ x: px, y: py, sector: 4, tag: d <= 22.0 ? "S4 · 终点加速计时" : "终点制动区" });
    }

    const N = rawPts.length;
    this.pts = new Array(N);
    let sAcc = 0;
    for (let i = 0; i < N; i++) {
      const a = rawPts[Math.max(0, i - 1)];
      const c = rawPts[i];
      const b = rawPts[Math.min(N - 1, i + 1)];
      if (i > 0) sAcc += Math.hypot(c.x - a.x, c.y - a.y);
      const h = Math.atan2(-(b.x - a.x), b.y - a.y);
      this.pts[i] = {
        x: c.x, y: c.y, refX: c.x, refY: c.y,
        heading: h, refHeading: h, nx: Math.cos(h), ny: Math.sin(h),
        curvature: 0, refCurvature: 0, s: sAcc,
        v_max: 25.0, turn: c.tag, sector: c.sector
      };
    }
    this.totalLength = sAcc;
    this.finishS = this.pts[Math.min(N - 1, finishStartIdx + 22)].s;
    this.timedLength = this.finishS;

    for (let i = 0; i < N; i++) {
      const a = this.pts[Math.max(0, i - 2)];
      const b = this.pts[Math.min(N - 1, i + 2)];
      let dh = b.heading - a.heading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const ds = Math.max(0.4, Math.hypot(b.x - a.x, b.y - a.y));
      this.pts[i].curvature = dh / ds;
      this.pts[i].refCurvature = dh / ds;
    }
    // Smooth discrete curvature transitions so steering & trail-braking remain jitter-free
    for (let sm = 0; sm < 3; sm++) {
      const ks = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const km = this.pts[Math.max(0, i - 1)].refCurvature;
        const k0 = this.pts[i].refCurvature;
        const kp = this.pts[Math.min(N - 1, i + 1)].refCurvature;
        ks[i] = 0.25 * km + 0.50 * k0 + 0.25 * kp;
      }
      for (let i = 0; i < N; i++) {
        this.pts[i].curvature = ks[i];
        this.pts[i].refCurvature = ks[i];
      }
    }

    this.capabilityMode = capFn ? "car" : "legacy";
    this.capabilityFn = capFn || null;
    this.driverMode = "race";
    this.closed = false;

    // Forward-Backward Friction-Circle Speed Envelope forcing real trail braking
    let ayMax = this.mu * 9.81 * 0.91, aBrk = 10.5, aAcc = 8.4;
    const hasCap = !!(capFn && typeof capFn.lateral === "function");
    if (hasCap) {
      const ayMid = capFn.lateral(18.0);
      if (isFinite(ayMid) && ayMid > 4.0) ayMax = Math.min(this.mu * 9.81 * 0.96, ayMid * 0.93);
      if (typeof capFn.brake === "function") {
        const bMid = capFn.brake(20.0);
        if (isFinite(bMid) && bMid > 4.0) aBrk = Math.max(7.5, bMid * 0.93);
      }
      if (typeof capFn.accel === "function") {
        const aMid = capFn.accel(18.0);
        if (isFinite(aMid) && aMid > 2.5) aAcc = Math.max(6.0, aMid * 0.94);
      }
    }
    const vArr = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const absK = Math.abs(this.pts[i].curvature);
      if (this.pts[i].s > this.finishS + 2.0) {
        vArr[i] = 0.0;
      } else {
        const tightScale = absK > 0.095 ? 0.86 : 1.0;
        let ayPt = ayMax;
        if (hasCap) {
          const vEst = Math.sqrt((ayMax * tightScale) / (absK + 1e-4));
          const latV = capFn.lateral(vEst);
          if (isFinite(latV) && latV > 4.0) ayPt = Math.min(this.mu * 9.81 * 0.97, latV * 0.93);
        }
        vArr[i] = Math.min(36.0, Math.sqrt((ayPt * tightScale) / (absK + 1e-4)));
      }
    }
    for (let cyc = 0; cyc < 3; cyc++) {
      for (let i = 0; i < N - 1; i++) {
        const d = Math.hypot(this.pts[i + 1].x - this.pts[i].x, this.pts[i + 1].y - this.pts[i].y);
        const kP = Math.abs(this.pts[i].refCurvature || 0);
        const latF = Math.min(0.95, (vArr[i] * vArr[i] * kP) / Math.max(4.0, ayMax));
        const aA = (hasCap && typeof capFn.accel === "function" ? capFn.accel(vArr[i]) * 0.92 : aAcc) * Math.sqrt(Math.max(0.10, 1.0 - latF * latF));
        const vn = Math.sqrt(vArr[i] * vArr[i] + 2 * aA * d);
        if (vn < vArr[i + 1]) vArr[i + 1] = vn;
      }
      for (let i = N - 2; i >= 0; i--) {
        const d = Math.hypot(this.pts[i + 1].x - this.pts[i].x, this.pts[i + 1].y - this.pts[i].y);
        const kN = Math.abs(this.pts[i + 1].refCurvature || 0);
        const latF = Math.min(0.95, (vArr[i + 1] * vArr[i + 1] * kN) / Math.max(4.0, ayMax));
        const aB = (hasCap && typeof capFn.brake === "function" ? capFn.brake(vArr[i + 1]) * 0.93 : aBrk) * Math.sqrt(Math.max(0.10, 1.0 - latF * latF));
        const vp = Math.sqrt(vArr[i + 1] * vArr[i + 1] + 2 * aB * d);
        if (vp < vArr[i]) vArr[i] = vp;
      }
    }
    for (let i = 0; i < N; i++) this.pts[i].v_max = (this.pts[i].s > this.finishS + 2.0) ? 0.0 : Math.max(5.5, vArr[i]);

    // Cones along edges + orange start/brake/finish gates
    this.cones = [];
    let cid = 0, nextS = 0;
    for (let i = 0; i < N; i++) {
      const pt = this.pts[i];
      if (pt.s >= nextS) {
        const isStart = Math.abs(pt.y) < 0.9;
        const isFin = Math.abs(pt.s - this.finishS) < 1.2;
        const isBrkMarker = (Math.abs(pt.y - 40) < 0.8 || Math.abs(pt.y - 55) < 0.8);
        const isBrake = pt.s > this.finishS + 2.0;
        const cL = (isStart || isFin || isBrkMarker) ? "orange_big" : (isBrake ? "orange" : "blue");
        const cR = (isStart || isFin || isBrkMarker) ? "orange_big" : (isBrake ? "orange" : "yellow");
        this.cones.push({ id: `tb_L_${cid}`, x: pt.x - pt.nx * this.halfWidth, y: pt.y - pt.ny * this.halfWidth, color: cL, hit: false });
        this.cones.push({ id: `tb_R_${cid}`, x: pt.x + pt.nx * this.halfWidth, y: pt.y + pt.ny * this.halfWidth, color: cR, hit: false });
        cid++;
        nextS = pt.s + (Math.abs(pt.curvature) > 0.05 ? 3.2 : 4.6);
      }
    }
  }

  getLookahead(fx, fy, u, distOverride) {
    const pts = this.pts, N = pts.length;
    const bestI = this._nearestIdx(fx, fy, this._hintIdx);
    if (distOverride === undefined) this._hintIdx = bestI;
    const avgDs = this.totalLength / Math.max(1, N);
    const leadM = (typeof distOverride === "number") ? distOverride : 0.0;
    const lookIdx = Math.min(N - 1, Math.max(0, bestI + Math.round(leadM / Math.max(0.2, avgDs))));
    const cp = pts[bestI];
    const lp = pts[lookIdx];
    const lineError = (fx - cp.refX) * Math.cos(cp.refHeading) + (fy - cp.refY) * Math.sin(cp.refHeading);
    return {
      targetHeading: cp.refHeading,
      targetCurvature: (typeof distOverride === "number") ? lp.refCurvature : cp.refCurvature,
      targetSpeed: cp.v_max,
      crossTrackError: lineError,
      lineError,
      refX: cp.refX,
      refY: cp.refY,
      idx: bestI,
      s: cp.s,
      turn: cp.turn,
      sector: cp.sector || 1
    };
  }

  _nearestIdx(x, y, hint) {
    const pts = this.pts, N = pts.length;
    let bestI = hint, bestD2 = Infinity;
    const lo = Math.max(0, hint - 18), hi = Math.min(N - 1, hint + 45);
    for (let i = lo; i <= hi; i++) {
      const dx = x - pts[i].refX, dy = y - pts[i].refY;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; bestI = i; }
    }
    if (bestD2 > 144) {
      for (let i = 0; i < N; i++) {
        const dx = x - pts[i].refX, dy = y - pts[i].refY;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; bestI = i; }
      }
    }
    return bestI;
  }
}

window.FSAE_TRACK_DATA = FSAE_TRACK_DATA;
window.FSAE_AUTOCROSS_META = FSAE_AUTOCROSS_META;
window._FsaeBasePath = _FsaeBasePath;
window.FsaeAccelPath = FsaeAccelPath;
window.FsaeSkidpadPath = FsaeSkidpadPath;
window.FsaeSlalomPath = FsaeSlalomPath;
window.FsaeDlcPath = FsaeDlcPath;
window.FsaeTrailBrakePath = FsaeTrailBrakePath;
window.FsaeAutocrossPath = FsaeAutocrossPath;
window.computeFsaeAccelScore = computeFsaeAccelScore;
window.computeFsaeSkidpadScore = computeFsaeSkidpadScore;
window.computeFsaeAutocrossScore = computeFsaeAutocrossScore;
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ FSAE_TRACK_DATA, FSAE_AUTOCROSS_META, computeFsaeAccelScore, computeFsaeSkidpadScore, computeFsaeAutocrossScore, checkFsaeCones, _FsaeBasePath, FsaeAccelPath, FsaeSkidpadPath, FsaeSlalomPath, FsaeAutocrossPath, FsaeDlcPath, FsaeTrailBrakePath });
