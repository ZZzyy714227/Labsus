"use strict";
/* ============================================================================
 * LABSUS · 29-chaos-arena.js
 * 😈 魔鬼极限竞速赛道引擎 · DEVIL'S GAUNTLET 2.00 km (FSC 绕桩 + 移动障碍 + 复合陷阱)
 * ----------------------------------------------------------------------------
 * 工程化赛道规划原则：
 *   1. 单一 2.00 km 综合高难环道（移除 SKY_JUMPER_GP 与左右/高低分叉）。
 *   2. 起步 0~25% 为纯直道加速 + NE 渐缩半径发卡弯重刹攻弯（无早期飞坡）。
 *   3. 东直道段布置 FSC 同款 6 桩 11.0 m 间距蛇形绕桩区（支持双相位超车与 OBB 撞桶）。
 *   4. 关键弯道叠加难度：渐缩弯心、左右 Split-μ 非对称湿滑、错位暗坑、横向往复
 *      移动路障闸门与弯道巡航干扰车（基于 simTime 确定性运动）。
 *   5. 保留西区直道 360° 垂直大回环、3 座直道飞坡跳台、搓板带与交叉轴波浪带。
 * ============================================================================ */

const CHAOS_TRACK_DATA = {
  // Devil's Gauntlet (~2.00km):
  //   Start [0,0->205] -> NE Decreasing-Radius Hairpin [12,248 -> 125,150] ->
  //   East Slalom Straight [160,115 -> 160,-105] -> SE Decreasing Hairpin [148,-150 -> 105,-175] ->
  //   South Straight [105,-175 -> -135,-175] -> SW Sweeper -> West 360° Loop + Ramps [-205,-85 -> -205,178] ->
  //   North Technical S-Bends + Moving Obstacles -> Finish [0,-22]
  DEVILS_GAUNTLET: [
    [0, 0], [0, 70], [0, 140], [0, 205],
    [12, 248], [46, 266], [82, 248], [92, 212], [86, 186], [110, 154], [136, 150],
    [160, 122], [160, 62], [160, 0], [160, -60], [160, -110],
    [150, -152], [116, -175], [56, -175], [-6, -175], [-68, -175], [-130, -175],
    [-178, -162], [-218, -124], [-218, -64], [-218, 0], [-218, 64], [-218, 126], [-218, 182],
    [-192, 224], [-142, 236], [-108, 206], [-102, 156], [-132, 112], [-118, 66], [-74, 48], [-48, 12], [-20, -40], [0, -22]
  ]
};

const CHAOS_TRACK_META = {
  devils_gauntlet: {
    id: "devils_gauntlet",
    name: "😈 魔鬼极限 FSC 绕桩障碍环道 (~2.00km)",
    shortName: "DEVIL'S GAUNTLET · 2.00km",
    desc: "2.00km 单赛道 · FSC 6桩11m绕桩 · 关键弯道移动闸门/干扰车 · Split-μ 渐缩弯 · 360°大回环 & 3大飞坡",
    halfWidth: 4.7,
    sectors: [
      "S1 · 起步直道与 NE 渐缩发卡 + 移动闸门",
      "S2 · 东直道 FSC 6桩11m蛇形绕桩 + SE 干扰弯",
      "S3 · 南区飞坡 & 西区 360°垂直大回环",
      "S4 · 北区 Split-μ 交叉轴 S 弯与移动路障冲刺"
    ]
  }
};

function _chaosPlateauBell(u, rampFrac = 0.22) {
  if (u <= 0 || u >= 1) return 0;
  if (u < rampFrac) return 0.5 - 0.5 * Math.cos(Math.PI * (u / rampFrac));
  if (u > 1.0 - rampFrac) return 0.5 - 0.5 * Math.cos(Math.PI * ((1.0 - u) / rampFrac));
  return 1.0;
}

/** Legacy export retained for module-graph compatibility (no bridges in 2km single-track mode). */
function _chaosBridgePlateauBell(u) {
  if (u <= 0.16 || u >= 0.84) return 0;
  return _chaosPlateauBell((u - 0.16) / 0.68, 0.34);
}

function _chaosSmoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
  return t * t * (3 - 2 * t);
}

function _chaosChordCurvature(dh, ds) {
  if (!(ds > 1e-6)) return 0;
  if (Math.abs(dh) > 2.4) return dh / ds;
  return (2.0 * Math.sin(0.5 * dh)) / ds;
}

class ChaosTrackPath {
  constructor(trackId = "devils_gauntlet", mu = 1.35) {
    this.eventType = "chaos";
    this.trackId = "devils_gauntlet";
    void trackId;
    this.meta = CHAOS_TRACK_META.devils_gauntlet;
    this.mu = mu;
    this.aggressiveness = 1.12;
    this.halfWidth = this.meta.halfWidth || 4.7;
    this.pts = [];
    this.ramps = [];
    this.washboards = [];
    this.potholes = [];
    this.moguls = [];
    this.wetZones = [];
    this.splitWetZones = [];
    this.splitZones = []; // Splits removed per 2km single-track redesign
    this.slalomZones = [];
    this.obstacles = [];
    this.loop360s = [];
    this.cones = [];
    this._hitSet = new Set();
    this.totalLength = 0;
    this._cellSize = 8.0;
    this._grid = new Map();
    this._build();
  }

  _catmullRomClosed(ctrl, stepM = 1.15) {
    const n = ctrl.length, out = [];
    for (let i = 0; i < n; i++) {
      const p0 = ctrl[(i - 1 + n) % n];
      const p1 = ctrl[i];
      const p2 = ctrl[(i + 1) % n];
      const p3 = ctrl[(i + 2) % n];
      const segL = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const m = Math.max(4, Math.ceil(segL / stepM));
      for (let j = 0; j < m; j++) {
        const t = j / m, t2 = t * t, t3 = t2 * t;
        const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
        const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
        out.push([x, y]);
      }
    }
    return out;
  }

  /** Find nearest track arc length `s` matching a target `[x, y]` coordinate. */
  _sNearPoint(tx, ty) {
    let bestS = 0, bestD2 = Infinity;
    for (let i = 0; i < this.pts.length; i++) {
      const p = this.pts[i];
      const d2 = (p.x - tx) ** 2 + (p.y - ty) ** 2;
      if (d2 < bestD2) { bestD2 = d2; bestS = p.s; }
    }
    return bestS;
  }

  /** Deterministic sample `(x, y, heading, nx, ny, pt)` at arbitrary arc length `s` via exact `pts[i].s` binary search. */
  _sampleAtS(s) {
    const pts = this.pts, N = pts.length;
    if (!N) return { x: 0, y: 0, heading: 0, nx: 1, ny: 0, curvature: 0, refCurvature: 0, offset: 0, s: 0 };
    const L = Math.max(1e-6, this.totalLength);
    const sW = ((s % L) + L) % L;
    let i0 = N - 1, i1 = 0, frac = 0;
    if (sW >= pts[N - 1].s) {
      i0 = N - 1;
      i1 = 0;
      const span = Math.max(1e-4, L - pts[N - 1].s);
      frac = Math.max(0, Math.min(1, (sW - pts[N - 1].s) / span));
    } else {
      let lo = 0, hi = N - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (pts[mid].s <= sW) lo = mid;
        else hi = mid;
      }
      i0 = lo;
      i1 = hi;
      const span = Math.max(1e-4, pts[i1].s - pts[i0].s);
      frac = Math.max(0, Math.min(1, (sW - pts[i0].s) / span));
    }
    const p0 = pts[i0], p1 = pts[i1];
    let dh = p1.heading - p0.heading;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    const heading = p0.heading + dh * frac;
    const nx = Math.cos(heading), ny = Math.sin(heading);
    return {
      x: p0.x + (p1.x - p0.x) * frac,
      y: p0.y + (p1.y - p0.y) * frac,
      heading,
      nx,
      ny,
      curvature: p0.curvature + (p1.curvature - p0.curvature) * frac,
      refCurvature: (p0.refCurvature !== undefined ? p0.refCurvature : p0.curvature)
        + ((p1.refCurvature !== undefined ? p1.refCurvature : p1.curvature) - (p0.refCurvature !== undefined ? p0.refCurvature : p0.curvature)) * frac,
      offset: (p0.offset || 0) + ((p1.offset || 0) - (p0.offset || 0)) * frac,
      s: sW
    };
  }

  /** Compute FSC slalom lateral weave offset `d(s)` for phase `+1` or `-1`. */
  _slalomOffsetAt(sz, s, phaseSign = 1) {
    if (!sz || s < sz.sWeave0 || s > sz.sWeave1) return 0;
    const env = _chaosSmoothstep(sz.sWeave0, sz.sWeave0 + 5.5, s)
      * (1.0 - _chaosSmoothstep(sz.sWeave1 - 5.5, sz.sWeave1, s));
    const wave = Math.sin((Math.PI * (s - sz.sGateIn)) / sz.pitch);
    return (phaseSign >= 0 ? 1 : -1) * sz.weaveAmp * env * wave;
  }

  _build() {
    const dense = this._catmullRomClosed(CHAOS_TRACK_DATA.DEVILS_GAUNTLET, 1.15);
    const N = dense.length;
    this.pts = new Array(N);
    let sAcc = 0;
    for (let i = 0; i < N; i++) {
      const prev = dense[(i - 1 + N) % N], cur = dense[i], next = dense[(i + 1) % N];
      if (i > 0) sAcc += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
      const dx = next[0] - prev[0], dy = next[1] - prev[1];
      const heading = Math.atan2(-dx, dy);
      const nx = Math.cos(heading), ny = Math.sin(heading);
      this.pts[i] = {
        x: cur[0], y: cur[1], refX: cur[0], refY: cur[1],
        heading, refHeading: heading, nx, ny,
        s: sAcc, curvature: 0, refCurvature: 0,
        offset: 0, v_max: 35.0, sector: 1, turn: "魔鬼赛道",
        isSlalom: false, slalomRef: null
      };
    }
    this.totalLength = sAcc + Math.hypot(dense[0][0] - dense[N - 1][0], dense[0][1] - dense[N - 1][1]);

    // Accurate chord curvature over +-3 points (~7m span) for crisp hairpin speed envelopes
    const rawK = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = this.pts[(i - 3 + N) % N], b = this.pts[(i + 3) % N];
      let dh = b.heading - a.heading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const ds = Math.max(0.5, Math.hypot(b.x - a.x, b.y - a.y));
      rawK[i] = _chaosChordCurvature(dh, ds);
    }

    // ── 1. FSC-identical Slalom Zone on East Straight (X = 160, Y: +115 -> -105) ──
    // 6 centerline cones @ 11.0m pitch (55m cone array), 77m weave zone, +-2.2m sinusoidal weave
    const eastCenterS = this._sNearPoint(160, 0);
    const pitch = 11.0;
    const nCones = 6;
    const sCone0 = Math.round(eastCenterS - ((nCones - 1) * pitch) * 0.5);
    const sGateIn = sCone0 - 5.5;
    const sGateOut = sCone0 + (nCones - 1) * pitch + 5.5;
    const slZone = {
      id: "fsc_slalom_east",
      sCone0,
      sGateIn,
      sGateOut,
      sWeave0: sGateIn - 5.5,
      sWeave1: sGateOut + 5.5,
      pitch,
      nCones,
      weaveAmp: 2.20,
      corridorHw: 4.4,
      conePitch: pitch,
      tag: "🐍 东直道 FSC 6桩 11m 蛇形绕桩"
    };
    this.slalomZones = [slZone];

    // ── 2. 360° Vertical Loop & 3 Straight-Corridor Jump Ramps ──
    const lpS0 = Math.round(this._sNearPoint(-218, -48));
    const lpS1 = lpS0 + 36.0;
    this.loop360s = [
      {
        id: "loop_devil",
        s0: lpS0,
        s1: lpS1,
        arcLen: 81.7,
        R: 13.0,
        latShift: 6.8,
        tag: "🌀 360° 魔鬼垂直大回环"
      }
    ];

    const southJump = Math.round(this._sNearPoint(-72, -175));
    const westJump1 = Math.round(this._sNearPoint(-218, 38));
    const westJump2 = Math.round(this._sNearPoint(-218, 112));
    this.ramps = [
      { id: "r1", s0: southJump, len: 13.0, h: 0.60, landingS: southJump + 25.0, landingLen: 17.0, widthHw: 4.4, tag: "🚀 南直道高速1号飞坡" },
      { id: "r2", s0: westJump1, len: 13.5, h: 0.64, landingS: westJump1 + 26.0, landingLen: 17.0, widthHw: 4.4, tag: "🔥 出环弹射2号飞坡" },
      { id: "r3", s0: westJump2, len: 14.0, h: 0.70, landingS: westJump2 + 27.0, landingLen: 18.0, widthHw: 4.4, tag: "😈 西直道超级大跳台" }
    ];

    const neApexS = Math.round(this._sNearPoint(92, 212));
    const seApexS = Math.round(this._sNearPoint(150, -152));
    const nwApexS = Math.round(this._sNearPoint(-108, 206));
    // Split-μ key corner traps: asymmetric wet grip on inside half vs dry high-grip on outside half!
    this.splitWetZones = [
      { id: "splitmu_ne", s0: neApexS - 18.0, s1: neApexS + 20.0, lowSide: "R", muLowFactor: 0.62, muHighFactor: 1.00, tag: "💧 NE 渐缩发卡内侧 Split-μ" },
      { id: "splitmu_se", s0: seApexS - 16.0, s1: seApexS + 20.0, lowSide: "R", muLowFactor: 0.64, muHighFactor: 1.00, tag: "💧 SE 折返弯内侧 Split-μ" },
      { id: "splitmu_nw", s0: nwApexS - 16.0, s1: nwApexS + 22.0, lowSide: "L", muLowFactor: 0.63, muHighFactor: 1.00, tag: "💧 NW S弯左半湿滑 Split-μ" }
    ];

    // Multi-grid K1999 minimum-curvature racing line strictly inside asphalt boundaries (zero kerbs, smooth geometry)
    const maxCornerOff = Math.max(1.6, this.halfWidth - 1.80); // +-2.90m on hw=4.7m keeps full car cleanly inside track edges
    const lb = new Float64Array(N), ub = new Float64Array(N);
    const distLocked = new Float64Array(N).fill(999);
    const lockCenter = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const pt = this.pts[i];
      let inLoop = false, inRamp = false;
      for (const lp of this.loop360s) {
        if (pt.s >= lp.s0 - 16.0 && pt.s <= lp.s1 + 12.0) inLoop = true;
      }
      for (const r of this.ramps) {
        if (pt.s >= r.s0 - 10.0 && pt.s <= r.landingS + r.landingLen + 8.0) inRamp = true;
      }
      if (inLoop) {
        lb[i] = 0; ub[i] = 0; distLocked[i] = 0; lockCenter[i] = 0;
      } else if (pt.s >= slZone.sWeave0 - 4.0 && pt.s <= slZone.sWeave1 + 4.0) {
        const sd = this._slalomOffsetAt(slZone, pt.s, 1);
        lb[i] = sd; ub[i] = sd; distLocked[i] = 0; lockCenter[i] = sd;
      } else if (inRamp) {
        lb[i] = -0.35; ub[i] = 0.35; distLocked[i] = 0; lockCenter[i] = 0;
      } else {
        lb[i] = -maxCornerOff; ub[i] = maxCornerOff;
      }
    }
    for (let k = 1; k < 24; k++) {
      for (let i = 0; i < N; i++) {
        const d1 = distLocked[(i - 1 + N) % N] + 1, d2 = distLocked[(i + 1) % N] + 1;
        if (d1 < distLocked[i]) { distLocked[i] = d1; lockCenter[i] = lockCenter[(i - 1 + N) % N]; }
        if (d2 < distLocked[i]) { distLocked[i] = d2; lockCenter[i] = lockCenter[(i + 1) % N]; }
      }
      for (let i = N - 1; i >= 0; i--) {
        const d1 = distLocked[(i - 1 + N) % N] + 1, d2 = distLocked[(i + 1) % N] + 1;
        if (d1 < distLocked[i]) { distLocked[i] = d1; lockCenter[i] = lockCenter[(i - 1 + N) % N]; }
        if (d2 < distLocked[i]) { distLocked[i] = d2; lockCenter[i] = lockCenter[(i + 1) % N]; }
      }
    }
    for (let i = 0; i < N; i++) {
      if (distLocked[i] > 0 && distLocked[i] < 22) {
        const tf = Math.min(1.0, distLocked[i] / 22.0);
        const sm = tf * tf * (3.0 - 2.0 * tf);
        const w = maxCornerOff * sm;
        const c = lockCenter[i] * (1.0 - sm);
        lb[i] = Math.max(-maxCornerOff, c - w);
        ub[i] = Math.min(maxCornerOff, c + w);
      }
    }
    const evalGrid = (nX, nY, Lseg, kap, ptsG, offG, M) => {
      for (let j = 0; j < M; j++) {
        nX[j] = ptsG[j].x + ptsG[j].nx * offG[j];
        nY[j] = ptsG[j].y + ptsG[j].ny * offG[j];
      }
      for (let j = 0; j < M; j++) {
        const jp = (j + 1) % M;
        Lseg[j] = Math.max(0.7, Math.hypot(nX[jp] - nX[j], nY[jp] - nY[j]));
      }
      for (let j = 0; j < M; j++) {
        const jm = (j - 1 + M) % M, jp = (j + 1) % M;
        const cross = (nX[j] - nX[jm]) * (nY[jp] - nY[j]) - (nY[j] - nY[jm]) * (nX[jp] - nX[j]);
        const denom = Math.max(0.7, Lseg[jm] * Lseg[j] * Math.hypot(nX[jp] - nX[jm], nY[jp] - nY[j]));
        kap[j] = 2.0 * cross / denom;
      }
    };
    const solveGrid = (stride, nIter, stepMul, prevNodes, prevStride) => {
      const M = Math.floor(N / stride);
      const ptsG = new Array(M), offG = new Float64Array(M), lbG = new Float64Array(M), ubG = new Float64Array(M);
      for (let j = 0; j < M; j++) {
        const pi = j * stride;
        ptsG[j] = this.pts[pi]; lbG[j] = lb[pi]; ubG[j] = ub[pi];
        if (prevNodes) {
          const fp = (pi / prevStride) % prevNodes.length, i0 = Math.floor(fp), i1 = (i0 + 1) % prevNodes.length, tf = fp - i0;
          offG[j] = Math.max(lbG[j], Math.min(ubG[j], prevNodes[i0] * (1 - tf) + prevNodes[i1] * tf));
        } else {
          offG[j] = 0.5 * (lbG[j] + ubG[j]);
        }
      }
      const nX = new Float64Array(M), nY = new Float64Array(M), Lseg = new Float64Array(M), kap = new Float64Array(M), vel = new Float64Array(M);
      const Lavg = stride * (this.totalLength / Math.max(1, N));
      const stepSize = stepMul * (Lavg * Lavg * Lavg) * 0.048;
      for (let it = 0; it < nIter; it++) {
        evalGrid(nX, nY, Lseg, kap, ptsG, offG, M);
        for (let j = 0; j < M; j++) {
          if (ubG[j] - lbG[j] < 1e-4) { vel[j] = 0; offG[j] = lbG[j]; continue; }
          const jm = (j - 1 + M) % M, jp = (j + 1) % M;
          const dJ = (-kap[jm] / Lseg[jm] + kap[j] * (1.0 / Lseg[jm] + 1.0 / Lseg[j]) - kap[jp] / Lseg[j])
                   + 8e-6 * (2.0 * offG[j] - offG[jm] - offG[jp]);
          vel[j] = 0.82 * vel[j] - stepSize * dJ;
          let next = offG[j] + vel[j];
          if (next < lbG[j]) { next = lbG[j]; vel[j] *= 0.15; }
          else if (next > ubG[j]) { next = ubG[j]; vel[j] *= 0.15; }
          offG[j] = next;
        }
      }
      return { offG, stride };
    };
    const g1 = solveGrid(10, 260, 1.0, null, 1);
    const g2 = solveGrid(5, 190, 0.90, g1.offG, g1.stride);
    const g3 = solveGrid(2, 200, 0.80, g2.offG, g2.stride);
    const offArr = new Float64Array(N);
    const Mg = g3.offG.length;
    for (let j = 0; j < Mg; j++) {
      const pi0 = j * 2, pi1 = (j + 1 < Mg) ? (j + 1) * 2 : N;
      const vm1 = g3.offG[(j - 1 + Mg) % Mg], v0 = g3.offG[j], v1 = g3.offG[(j + 1) % Mg], v2 = g3.offG[(j + 2) % Mg];
      const span = pi1 - pi0;
      for (let k = 0; k < span; k++) {
        const t = k / span, t2 = t * t, t3 = t2 * t;
        const val = 0.5 * ((2 * v0) + (-vm1 + v1) * t + (2 * vm1 - 5 * v0 + 4 * v1 - v2) * t2 + (-vm1 + 3 * v0 - 3 * v1 + v2) * t3);
        offArr[(pi0 + k) % N] = Math.max(lb[(pi0 + k) % N], Math.min(ub[(pi0 + k) % N], val));
      }
    }
    for (let sp = 0; sp < 4; sp++) {
      const cp = offArr.slice();
      for (let i = 0; i < N; i++) {
        if (ub[i] - lb[i] < 1e-4) continue;
        let sSum = 0, wSum = 0;
        for (let w = -4; w <= 4; w++) { const wt = 5 - Math.abs(w); sSum += wt * cp[(i + w + N) % N]; wSum += wt; }
        offArr[i] = Math.max(lb[i], Math.min(ub[i], sSum / wSum));
      }
    }
    for (let i = 0; i < N; i++) {
      const pt = this.pts[i];
      pt.offset = offArr[i];
      pt.refX = pt.x + pt.nx * pt.offset;
      pt.refY = pt.y + pt.ny * pt.offset;
    }
    for (let i = 0; i < N; i++) {
      const a = this.pts[(i - 2 + N) % N], b = this.pts[(i + 2) % N];
      this.pts[i].refHeading = Math.atan2(-(b.refX - a.refX), b.refY - a.refY);
    }
    const rawRefK = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = this.pts[(i - 2 + N) % N], b = this.pts[(i + 2) % N];
      let dh = b.refHeading - a.refHeading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const ds = Math.max(0.5, Math.hypot(b.refX - a.refX, b.refY - a.refY));
      rawRefK[i] = _chaosChordCurvature(dh, ds);
    }
    for (let i = 0; i < N; i++) {
      const inSl = (this.pts[i].s >= slZone.sWeave0 && this.pts[i].s <= slZone.sWeave1);
      const rk = inSl ? rawRefK[i]
        : (0.20 * rawRefK[(i - 1 + N) % N] + 0.60 * rawRefK[i] + 0.20 * rawRefK[(i + 1) % N]);
      this.pts[i].refCurvature = rk;
      this.pts[i].curvature = rk;
    }

    // ── 3. Surface Hazards: Washboards, Relocated Potholes, Moguls, Wet & Split-μ Corner Traps ──
    this.washboards = [
      { s0: Math.round(this._sNearPoint(0, 128)), len: 32.0, amp: 0.011, wavelength: 1.65 },
      { s0: westJump1 + 45.0, len: 24.0, amp: 0.011, wavelength: 1.65 }
    ];
    this.potholes = [
      // Two potholes relocated from removed lower tunnel onto South straight + NE inner apex trap!
      { s0: Math.round(this._sNearPoint(18, -175)), d0: +1.8, rx: 1.45, ry: 1.25, depth: -0.052 },
      { s0: neApexS + 4.0,                          d0: +2.3, rx: 1.35, ry: 1.20, depth: -0.050 },
      { s0: Math.round(this._sNearPoint(-74, 48)),  d0: -1.5, rx: 1.35, ry: 1.20, depth: -0.048 },
      { s0: Math.round(this._sNearPoint(-48, 12)),  d0: +1.7, rx: 1.35, ry: 1.20, depth: -0.050 }
    ];
    this.moguls = [
      { s0: Math.round(this._sNearPoint(-118, 66)), len: 42.0, amp: 0.022, wavelength: 9.0 }
    ];
    this.wetZones = [
      { s0: Math.round(this._sNearPoint(46, 266)) - 14, len: 32.0, muFactor: 0.78 },
      { s0: Math.round(this._sNearPoint(-132, 112)) - 12, len: 34.0, muFactor: 0.76 }
    ];

    // ── 4. FSC Slalom Cones + Corridor Gate Cones ──
    this.cones = [];
    this._hitSet.clear();
    let cid = 0;
    for (let k = 0; k < nCones; k++) {
      const cs = sCone0 + k * pitch;
      const sp = this._sampleAtS(cs);
      this.cones.push({
        id: `chaos_sl_${k}`,
        s: cs,
        d: 0,
        x: sp.x,
        y: sp.y,
        color: "slalom",
        hit: false,
        hitTimer: 0,
        flyVx: 0,
        flyVy: 0,
        flyVz: 0
      });
    }
    const cHw = slZone.corridorHw;
    for (let s = slZone.sGateIn; s <= slZone.sGateOut + 0.1; s += 4.5) {
      const sp = this._sampleAtS(s);
      const isGate = (Math.abs(s - slZone.sGateIn) < 0.8 || Math.abs(s - slZone.sGateOut) < 0.8);
      const colL = isGate ? "orange_big" : "blue";
      const colR = isGate ? "orange_big" : "yellow";
      this.cones.push({
        id: `chaos_slL_${cid}`, s, d: -cHw,
        x: sp.x - sp.nx * cHw, y: sp.y - sp.ny * cHw,
        color: colL, hit: false, hitTimer: 0, flyVx: 0, flyVy: 0, flyVz: 0
      });
      this.cones.push({
        id: `chaos_slR_${cid}`, s, d: +cHw,
        x: sp.x + sp.nx * cHw, y: sp.y + sp.ny * cHw,
        color: colR, hit: false, hitTimer: 0, flyVx: 0, flyVy: 0, flyVz: 0
      });
      cid++;
    }

    // ── 5. Key-Corner Deterministic Moving Obstacles (3 Transverse Gates + 2 Moving Blockers) ──
    const sGateNE = Math.round(this._sNearPoint(136, 150));
    const sGateSouth = Math.round(this._sNearPoint(48, -175));
    const sGateNW = Math.round(this._sNearPoint(-192, 224));
    const sBlkSE = Math.round(this._sNearPoint(160, -95));
    const sBlkN = Math.round(this._sNearPoint(-132, 112));
    this.obstacles = [
      {
        id: "obs_gate_ne",
        kind: "transverse_gate",
        label: "🚧 NE出弯往复闸门",
        s0: sGateNE,
        dCenter: 0.0,
        dAmp: 2.15,
        omega: (2 * Math.PI) / 4.8,
        phase: 0.4,
        halfW: 1.00,
        halfL: 0.55,
        heightM: 1.15
      },
      {
        id: "obs_gate_south",
        kind: "transverse_gate",
        label: "🚧 南区刹点移动路障",
        s0: sGateSouth,
        dCenter: 0.0,
        dAmp: 2.25,
        omega: (2 * Math.PI) / 5.2,
        phase: 1.9,
        halfW: 1.05,
        halfL: 0.55,
        heightM: 1.15
      },
      {
        id: "obs_gate_nw",
        kind: "transverse_gate",
        label: "🚧 北区入弯摆动闸门",
        s0: sGateNW,
        dCenter: 0.0,
        dAmp: 2.15,
        omega: (2 * Math.PI) / 4.8,
        phase: 3.1,
        halfW: 1.00,
        halfL: 0.55,
        heightM: 1.15
      },
      {
        id: "obs_blocker_se",
        kind: "moving_blocker",
        label: "🚜 SE弯道巡航干扰车",
        sStart: sBlkSE,
        span: 68.0,
        speedS: 14.5,
        dCenter: 0.0,
        dAmp: 1.45,
        dOmega: (2 * Math.PI) / 5.8,
        dPhase: 0.8,
        halfW: 0.90,
        halfL: 1.75,
        heightM: 1.20
      },
      {
        id: "obs_blocker_n",
        kind: "moving_blocker",
        label: "🚜 北区S弯干扰车",
        sStart: sBlkN,
        span: 72.0,
        speedS: 15.2,
        dCenter: 0.0,
        dAmp: 1.50,
        dOmega: (2 * Math.PI) / 5.4,
        dPhase: 2.4,
        halfW: 0.90,
        halfL: 1.75,
        heightM: 1.20
      }
    ];

    // Numeric spatial hash grid for zero-GC O(1) track queries
    this._grid.clear();
    const cs = this._cellSize;
    for (let i = 0; i < N; i++) {
      const gx = Math.floor(this.pts[i].x / cs), gy = Math.floor(this.pts[i].y / cs);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const key = (gx + ox + 2048) * 4096 + (gy + oy + 2048);
          let arr = this._grid.get(key);
          if (!arr) { arr = []; this._grid.set(key, arr); }
          arr.push(i);
        }
      }
    }

    let _chaosCap = null;
    try {
      const _cc = (typeof CAR_CAPABILITY !== "undefined") ? CAR_CAPABILITY
        : ((typeof globalThis !== "undefined") ? globalThis.CAR_CAPABILITY : null);
      const _gS = (typeof S !== "undefined" && S) ? S
        : ((typeof globalThis !== "undefined" && globalThis.S) ? globalThis.S : null);
      if (_cc && typeof _cc.forPath === "function" && _gS && _gS.carEnvelope !== false) {
        _chaosCap = _cc.forPath();
      }
    } catch (e) { _chaosCap = null; }
    this.capabilityMode = _chaosCap ? "car" : "legacy";
    this.capabilityFn = _chaosCap;
    this.driverMode = "race";
    this.closed = true;
    this._profileCache = new Map();

    for (let i = 0; i < N; i++) {
      const pt = this.pts[i];
      const absK = Math.max(Math.abs(pt.refCurvature), Math.abs(pt.curvature) * 0.90);
      const frac = pt.s / Math.max(1, this.totalLength);
      pt.sector = Math.min(4, Math.floor(frac * 4) + 1);
      pt.isRampZone = false;
      pt.isRoughZone = false;
      pt.isWetZone = false;
      pt.isSplitZone = false;
      pt.isLoopZone = false;
      pt.isSlalom = false;
      pt.slalomRef = null;
      pt.loopRef = null;
      pt.splitRef = null;
      pt.muFactorAhead = 1.0;

      for (const lp of this.loop360s) {
        if (pt.s >= lp.s0 - 20.0 && pt.s <= lp.s1 + 8.0) {
          pt.isLoopZone = (pt.s >= lp.s0 && pt.s <= lp.s1);
          pt.loopRef = lp;
          pt.turn = `S${pt.sector} · ${lp.tag}`;
        }
      }
      if (pt.s >= slZone.sWeave0 && pt.s <= slZone.sWeave1) {
        pt.isSlalom = true;
        pt.slalomRef = slZone;
        if (!pt.loopRef) pt.turn = `S${pt.sector} · ${slZone.tag}`;
      }
      for (const r of this.ramps) {
        if (pt.s >= r.s0 && pt.s <= r.landingS + r.landingLen) {
          pt.isRampZone = true;
          pt.turn = `S${pt.sector} · ${r.tag}`;
          break;
        }
      }
      if (!pt.isRampZone && !pt.isLoopZone && !pt.isSlalom) {
        for (const w of this.washboards) {
          if (pt.s >= w.s0 && pt.s <= w.s0 + w.len) { pt.isRoughZone = true; pt.turn = `S${pt.sector} · 搓板阵带`; break; }
        }
      }
      if (!pt.isRampZone && !pt.isRoughZone && !pt.isLoopZone && !pt.isSlalom) {
        for (const m of this.moguls) {
          if (pt.s >= m.s0 && pt.s <= m.s0 + m.len) { pt.isRoughZone = true; pt.turn = `S${pt.sector} · 交叉轴波浪带`; break; }
        }
      }
      for (const wz of this.wetZones) {
        if (pt.s >= wz.s0 && pt.s <= wz.s0 + wz.len) {
          pt.isWetZone = true;
          pt.muFactorAhead = Math.min(pt.muFactorAhead, wz.muFactor);
        }
      }
      for (const sz of this.splitWetZones) {
        if (pt.s >= sz.s0 && pt.s <= sz.s1) {
          pt.isWetZone = true;
          pt.isSplitWetZone = true;
          pt.splitWetLowSide = sz.lowSide;
          pt.muFactorAhead = Math.min(pt.muFactorAhead, sz.muLowFactor);
          if (!pt.isRampZone && !pt.isLoopZone && !pt.isSlalom) pt.turn = `S${pt.sector} · ${sz.tag}`;
        }
      }
      if (!pt.isRampZone && !pt.isRoughZone && !pt.isLoopZone && !pt.isSlalom && !pt.isWetZone) {
        pt.turn = absK > 0.08 ? `S${pt.sector} · 渐缩死神弯` : (absK > 0.03 ? `S${pt.sector} · 高速蛇形S弯` : `S${pt.sector} · 全速尾流直道`);
      }
      let hasPotNear = false;
      for (let pi = 0; pi < this.potholes.length; pi++) {
        const ph = this.potholes[pi];
        let dsP = Math.abs(pt.s - ph.s0);
        if (dsP > this.totalLength * 0.5) dsP = this.totalLength - dsP;
        if (dsP <= (ph.rx || 1.8) + 3.0) { hasPotNear = true; break; }
      }
      pt._hasSurfFeature = !!(pt.isRampZone || pt.isRoughZone || pt.isWetZone || pt.isSplitWetZone || hasPotNear);
      pt.zRoad = 0;
    }
    this._applyVmax(this._vmaxFor(this.capabilityFn, null));
    for (let i = 0; i < N; i++) {
      const p = this.pts[i];
      if (p._hasSurfFeature) p.zRoad = this.getRoadElevation(p.x, p.y).z_road || 0;
    }
  }

  _roughScaleFor(S) {
    if (!S) return 1.0;
    const m = Math.max(250, Number(S.mTotal) || 1000);
    return Math.max(0.82, Math.min(1.12, Math.sqrt(1000.0 / m)));
  }

  _vmaxFor(cap, S) {
    const N = this.pts.length;
    const useTireMu = !!(S && S.tireMuFromParams === true);
    const muEnv = useTireMu ? 1.0 : Math.min(1.04, Math.max(0.55, this.mu / 1.35));
    const ayBase = cap ? (cap.lateral(20) * muEnv) : (this.mu * 9.81 * 1.08);
    const roughScale = this._roughScaleFor(S);
    const vArr = new Float64Array(N);
    const r3 = this.ramps && this.ramps[2];
    const r3S0 = r3 ? (r3.s0 - 8.0) : -1;
    const r3S1 = r3 ? (r3.s0 + r3.len + 12.0) : -1;
    for (let i = 0; i < N; i++) {
      const pt = this.pts[i];
      const rawAbsK = Math.abs(pt.refCurvature !== undefined ? pt.refCurvature : pt.curvature);
      // Match pilot's clean +-2.20m slalom weave envelope (zero cone hits!)
      const absK = pt.isSlalom ? (rawAbsK * 0.96) : rawAbsK;
      const tightScale = pt.isSlalom ? 0.94 : (absK > 0.085 ? 0.95 : (absK > 0.045 ? 0.975 : 1.0));
      let wetScale = 1.0;
      if (pt.isSplitWetZone) {
        const off = pt.offset || 0;
        const onWetHalf = (pt.splitWetLowSide === "R") ? (off > 0.10) : (off < -0.10);
        wetScale = onWetHalf ? Math.max(0.72, (pt.muFactorAhead || 0.63) + 0.10) : 0.99;
      } else if (pt.isWetZone) {
        wetScale = Math.max(0.76, pt.muFactorAhead || 0.78);
      }
      const roughCap = pt.loopRef ? 58.0
        : (pt.isRampZone ? (60.0 * roughScale)
          : (pt.isRoughZone ? (64.0 * roughScale) : (pt.isSlalom ? 36.0 : 75.0)));
      let ayPt = ayBase;
      if (cap) {
        const vEst = Math.sqrt((ayBase * tightScale * wetScale) / (absK + 1e-4));
        const latV = cap.lateral(vEst) * muEnv;
        if (isFinite(latV) && latV > 4.0) ayPt = latV * (pt.isSlalom ? 0.97 : 0.985);
      }
      vArr[i] = Math.min(roughCap, Math.sqrt((ayPt * tightScale * wetScale) / (absK + 1e-5)));
      if (pt.loopRef && vArr[i] < 37.5) vArr[i] = 38.0;
    }
    for (let cyc = 0; cyc < 18; cyc++) {
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const d = Math.hypot(this.pts[j].refX - this.pts[i].refX, this.pts[j].refY - this.pts[i].refY);
        const kP = Math.abs(this.pts[i].refCurvature || 0) * (this.pts[i].isSlalom ? 0.96 : 1.0);
        const latF = Math.min(0.95, (vArr[i] * vArr[i] * kP) / Math.max(4.0, cap ? cap.lateral(vArr[i]) * muEnv : ayBase));
        const aA = ((cap && typeof cap.accel === "function") ? cap.accel(vArr[i]) * 0.99 : 9.7) * Math.sqrt(Math.max(0.08, 1.0 - latF * latF));
        const vn = Math.sqrt(vArr[i] * vArr[i] + 2 * aA * d);
        if (vn < vArr[j]) vArr[j] = vn;
      }
      for (let i = N - 1; i >= 0; i--) {
        const j = (i + 1) % N;
        const d = Math.hypot(this.pts[j].refX - this.pts[i].refX, this.pts[j].refY - this.pts[i].refY);
        const kN = Math.abs(this.pts[j].refCurvature || 0) * (this.pts[j].isSlalom ? 0.96 : 1.0);
        const ayUse = vArr[j] * vArr[j] * kN;
        const latF = Math.min(0.95, ayUse / Math.max(4.0, cap ? cap.lateral(vArr[j]) * muEnv : ayBase));
        const aB = ((cap && typeof cap.brake === "function") ? cap.brake(vArr[j]) * 0.95 : 12.8) * Math.sqrt(Math.max(0.08, 1.0 - latF * latF));
        const vp = Math.sqrt(vArr[j] * vArr[j] + 2 * aB * d);
        if (vp < vArr[i]) vArr[i] = vp;
      }
    }
    return vArr;
  }

  _applyVmax(vArr) {
    for (let i = 0; i < vArr.length; i++) this.pts[i].v_max = Math.max(8.2, vArr[i]);
  }

  forCar(S_cfg, opts) {
    const o = opts || {};
    const CC = (typeof CAR_CAPABILITY !== "undefined") ? CAR_CAPABILITY
      : ((typeof globalThis !== "undefined" && globalThis.CAR_CAPABILITY) ? globalThis.CAR_CAPABILITY
        : ((typeof window !== "undefined") ? window.CAR_CAPABILITY : null));
    const _gS = (typeof S !== "undefined" && S) ? S
      : ((typeof globalThis !== "undefined" && globalThis.S) ? globalThis.S : null);
    const envOn = !(_gS && _gS.carEnvelope === false) && !(S_cfg && S_cfg.carEnvelope === false);
    let key = "";
    try { key = (CC && typeof CC._cfgKey === "function") ? CC._cfgKey(S_cfg) : ""; } catch (e) { key = ""; }
    if (!key) key = "veh:" + ((S_cfg && S_cfg.vehicleType) || "unknown") + ":" + ((S_cfg && S_cfg.mTotal) || 0);
    key += envOn ? "|car" : "|legacy";
    if (!o.force) {
      const cached = this._profileCache.get(key);
      if (cached) return cached;
    }

    let cap = null;
    if (envOn && CC && typeof CC.forPath === "function") {
      try {
        cap = CC.forPath({ S: S_cfg, snapshot: o.snapshot, cap: o.cap, quick: true });
      } catch (e) { cap = null; }
    }
    const vArr = this._vmaxFor(cap, S_cfg);
    const pts = new Array(this.pts.length);
    for (let i = 0; i < this.pts.length; i++) {
      pts[i] = Object.assign({}, this.pts[i], { v_max: Math.max(8.2, vArr[i]) });
    }
    const clone = Object.create(Object.getPrototypeOf(this));
    Object.assign(clone, this);
    clone.pts = pts;
    clone.capabilityFn = cap;
    clone.capabilityMode = cap ? "car" : "legacy";
    clone._isCarProfile = true;
    clone._cfgKey = key;
    clone._hintCtrl = 0;
    clone._hintRoad = 0;
    clone._profileCache = this._profileCache;
    this._profileCache.set(key, clone);
    return clone;
  }

  resetCones() {
    this._hitSet.clear();
    for (let i = 0; i < this.cones.length; i++) {
      const c = this.cones[i];
      c.hit = false;
      c.hitTimer = 0;
      c.flyVx = 0;
      c.flyVy = 0;
      c.flyVz = 0;
    }
  }

  /** Step flying/knocked cone timers & reset cones after 3.5s when clear of cars (supports multi-lap races). */
  updateCones(dt, cars) {
    for (let i = 0; i < this.cones.length; i++) {
      const c = this.cones[i];
      if (!c.hit) continue;
      c.hitTimer += dt;
      if (c.hitTimer >= 3.5) {
        let clear = true;
        if (Array.isArray(cars)) {
          for (let j = 0; j < cars.length; j++) {
            const st = cars[j] && cars[j].eng && cars[j].eng.state;
            if (st && Math.hypot(st.X - c.x, st.Y - c.y) < 4.5) { clear = false; break; }
          }
        }
        if (clear) {
          c.hit = false;
          c.hitTimer = 0;
          c.flyVx = 0;
          c.flyVy = 0;
          c.flyVz = 0;
          this._hitSet.delete(c.id);
        }
      }
    }
  }

  /** OBB cone collision check returning newly hit cone objects for physics & audio. */
  checkConeCollisions(posX, posY, psi, vehW, vehL) {
    if (!this.cones || !this.cones.length) return [];
    const cPsi = Math.cos(psi), sPsi = Math.sin(psi);
    const halfW = (vehW || 1.42) * 0.5 + 0.08;
    const halfL = (vehL || 2.70) * 0.5 + 0.08;
    const hits = [];
    for (let i = 0; i < this.cones.length; i++) {
      const c = this.cones[i];
      if (c.hit) continue;
      const dx = c.x - posX;
      const dy = c.y - posY;
      if (Math.abs(dx) > 3.2 || Math.abs(dy) > 3.2) continue;
      const lx = dx * cPsi + dy * sPsi;
      const ly = -dx * sPsi + dy * cPsi;
      if (Math.abs(lx) <= halfW && Math.abs(ly) <= halfL) {
        c.hit = true;
        c.hitTimer = 0;
        this._hitSet.add(c.id);
        const dir = lx >= 0 ? 1 : -1;
        c.flyVx = (-sPsi * 4.5 + cPsi * dir * 3.0);
        c.flyVy = (cPsi * 4.5 + sPsi * dir * 3.0);
        c.flyVz = 3.2;
        hits.push(c);
      }
    }
    return hits;
  }

  /** Deterministic moving obstacle kinematics evaluated at simulation time `simTime`. */
  getObstacleStates(simTime = 0) {
    const t = (typeof simTime === "number" && isFinite(simTime)) ? simTime : 0;
    if (this._obsCacheT === t && this._obsCache) return this._obsCache;
    const L = Math.max(1, this.totalLength);
    const out = [];
    for (let i = 0; i < this.obstacles.length; i++) {
      const ob = this.obstacles[i];
      let s, d, vs, vd;
      if (ob.kind === "transverse_gate") {
        s = ob.s0;
        const ph = ob.omega * t + ob.phase;
        d = ob.dCenter + ob.dAmp * Math.sin(ph);
        vs = 0;
        vd = ob.dAmp * ob.omega * Math.cos(ph);
      } else {
        const span = Math.max(10, ob.span || 60);
        const omegaS = Math.PI * Math.max(4.0, ob.speedS || 12) / span;
        s = (ob.sStart + span * (0.5 - 0.5 * Math.cos(omegaS * t))) % L;
        const ph = ob.dOmega * t + ob.dPhase;
        d = ob.dCenter + ob.dAmp * Math.sin(ph);
        vs = 0.5 * span * omegaS * Math.sin(omegaS * t);
        vd = ob.dAmp * ob.dOmega * Math.cos(ph);
      }
      const sp = this._sampleAtS(s);
      const wx = sp.x + sp.nx * d;
      const wy = sp.y + sp.ny * d;
      out.push({
        id: ob.id,
        kind: ob.kind,
        label: ob.label,
        s,
        d,
        vs,
        vd,
        x: wx,
        y: wy,
        heading: sp.heading,
        nx: sp.nx,
        ny: sp.ny,
        halfW: ob.halfW,
        halfL: ob.halfL,
        heightM: ob.heightM || 1.15,
        dAt: (tFuture) => {
          const tf = (typeof tFuture === "number" && isFinite(tFuture)) ? tFuture : t;
          if (ob.kind === "transverse_gate") return ob.dCenter + ob.dAmp * Math.sin(ob.omega * tf + ob.phase);
          return ob.dCenter + ob.dAmp * Math.sin(ob.dOmega * tf + ob.dPhase);
        },
        vdAt: (tFuture) => {
          const tf = (typeof tFuture === "number" && isFinite(tFuture)) ? tFuture : t;
          if (ob.kind === "transverse_gate") return ob.dAmp * ob.omega * Math.cos(ob.omega * tf + ob.phase);
          return ob.dAmp * ob.dOmega * Math.cos(ob.dOmega * tf + ob.dPhase);
        },
        sAt: (tFuture) => {
          const tf = (typeof tFuture === "number" && isFinite(tFuture)) ? tFuture : t;
          if (ob.kind === "transverse_gate") return ob.s0;
          const span = Math.max(10, ob.span || 60);
          const omegaS = Math.PI * Math.max(4.0, ob.speedS || 12) / span;
          return (ob.sStart + span * (0.5 - 0.5 * Math.cos(omegaS * tf))) % L;
        }
      });
    }
    this._obsCacheT = t;
    this._obsCache = out;
    return out;
  }

  /** Standard dynamic-hazard lookahead query used by UniversalAutoPilot for TTC obstacle avoidance. */
  getDynamicHazards(sNow, simTime = 0, u = 20, lookDist = 34) {
    const states = this.getObstacleStates(simTime);
    const L = Math.max(1, this.totalLength);
    const hazards = [];
    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      let ds = st.s - sNow;
      if (ds < -L * 0.5) ds += L;
      if (ds > L * 0.5) ds -= L;
      if (ds >= -2.4 && ds <= lookDist) {
        const uSafe = Math.max(8.0, u || 15);
        const spInit = this._sampleAtS(st.s);
        const ptIdxInit = this._nearestIdx(spInit.x, spInit.y, null, false);
        const vCorner = (this.pts[ptIdxInit] && this.pts[ptIdxInit].v_max) ? this.pts[ptIdxInit].v_max : uSafe;
        const uTravel = (uSafe > vCorner + 2.0) ? (0.45 * uSafe + 0.55 * vCorner) : uSafe;
        const relSpd = Math.max(6.0, uTravel - st.vs);
        let ttc = Math.min(2.2, Math.max(0, ds / relSpd));
        let tArr = simTime + ttc;
        let sArr = st.sAt(tArr);
        let dsArr = sArr - sNow;
        if (dsArr < -L * 0.5) dsArr += L;
        if (dsArr > L * 0.5) dsArr -= L;
        // One fixed-point refinement so moving_blocker longitudinal velocity changes solve accurately
        if (st.kind === "moving_blocker" && ds > 0) {
          ttc = Math.min(2.2, Math.max(0, dsArr / Math.max(6.0, uTravel)));
          tArr = simTime + ttc;
          sArr = st.sAt(tArr);
          dsArr = sArr - sNow;
          if (dsArr < -L * 0.5) dsArr += L;
          if (dsArr > L * 0.5) dsArr -= L;
        }
        const effDs = (dsArr >= -2.4 && dsArr <= lookDist + 10.0) ? dsArr : ds;
        const effS = (dsArr >= -2.4 && dsArr <= lookDist + 10.0) ? sArr : st.s;
        const dPred = st.dAt(tArr);
        const vdPred = typeof st.vdAt === "function" ? st.vdAt(tArr) : st.vd;
        const spObs = this._sampleAtS(effS);
        hazards.push({
          id: st.id,
          kind: st.kind,
          ds: effDs,
          ttc,
          s: effS,
          dNow: st.d,
          dPred,
          vd: vdPred,
          vs: st.vs,
          refOffset: spObs.offset || 0,
          refCurvature: spObs.refCurvature || 0,
          halfW: st.halfW,
          halfL: st.halfL
        });
      }
    }
    return hazards;
  }

  _nearestIdx(x, y, hintIdx, useRef = false) {
    const pts = this.pts, N = pts.length;
    if (typeof hintIdx === "number" && hintIdx >= 0 && hintIdx < N) {
      let bestI = hintIdx, bestD2 = Infinity;
      const win = 28;
      for (let d = -win; d <= win; d++) {
        const idx = (hintIdx + d + N) % N;
        const p = pts[idx];
        const dx = x - (useRef ? p.refX : p.x), dy = y - (useRef ? p.refY : p.y);
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; bestI = idx; }
      }
      if (bestD2 < 360) return bestI;
    } else if (!useRef && typeof this._lastRoadIdx === "number" && this._lastRoadIdx >= 0 && this._lastRoadIdx < N) {
      const rp = pts[this._lastRoadIdx];
      const rdx = x - rp.x, rdy = y - rp.y;
      if (rdx * rdx + rdy * rdy < 49.0) {
        let bestI = this._lastRoadIdx, bestD2 = Infinity;
        for (let d = -7; d <= 7; d++) {
          const idx = (this._lastRoadIdx + d + N) % N;
          const p = pts[idx];
          const dx = x - p.x, dy = y - p.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) { bestD2 = d2; bestI = idx; }
        }
        if (bestD2 < 56.0) { this._lastRoadIdx = bestI; return bestI; }
      }
    }
    const cs = this._cellSize;
    const gx = Math.floor(x / cs), gy = Math.floor(y / cs);
    const cand = this._grid.get((gx + 2048) * 4096 + (gy + 2048));
    if (cand && cand.length) {
      let bestI = cand[0], bestD2 = Infinity;
      for (let k = 0; k < cand.length; k++) {
        const idx = cand[k], p = pts[idx];
        const dx = x - (useRef ? p.refX : p.x), dy = y - (useRef ? p.refY : p.y);
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; bestI = idx; }
      }
      if (bestD2 < 450) { if (!useRef) this._lastRoadIdx = bestI; return bestI; }
    }
    let bestI = 0, bestD2 = Infinity;
    for (let i = 0; i < N; i += 2) {
      const p = pts[i];
      const dx = x - (useRef ? p.refX : p.x), dy = y - (useRef ? p.refY : p.y);
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; bestI = i; }
    }
    if (!useRef) this._lastRoadIdx = bestI;
    return bestI;
  }

  worldToTrackSD(x, y, hintIdx) {
    const idx = this._nearestIdx(x, y, hintIdx, false);
    const pt = this.pts[idx];
    const tx = -Math.sin(pt.heading), ty = Math.cos(pt.heading);
    const dx = x - pt.x, dy = y - pt.y;
    const along = dx * tx + dy * ty;
    let s = pt.s + along;
    if (s < 0) s += this.totalLength;
    if (s >= this.totalLength) s -= this.totalLength;
    const d = dx * pt.nx + dy * pt.ny;
    return { idx, s, d, pt };
  }

  /** Retained for API compatibility; returns null since all splits were removed. */
  getSplitGeometryAtS() {
    return null;
  }

  getLoopStateAtS(s, speedU = 36) {
    for (let i = 0; i < this.loop360s.length; i++) {
      const lp = this.loop360s[i];
      if (s >= lp.s0 && s <= lp.s1) {
        const u = Math.max(0, Math.min(1, (s - lp.s0) / Math.max(1, lp.s1 - lp.s0)));
        const alpha = 2.0 * Math.PI * u;
        const cosA = Math.cos(alpha), sinA = Math.sin(alpha);
        const centG = (speedU * speedU) / (9.81 * lp.R);
        const edgeEase = u < 0.08 ? (0.5 - 0.5 * Math.cos(Math.PI * (u / 0.08)))
          : (u > 0.92 ? (0.5 - 0.5 * Math.cos(Math.PI * ((1 - u) / 0.08))) : 1.0);
        const normalG = Math.max(-0.5, Math.min(6.2, cosA + edgeEase * centG));
        return { active: true, loop: lp, u, alpha, cosA, sinA, normalG, grade: alpha };
      }
    }
    return null;
  }

  projectTrack3D(s, d, localZ = 0) {
    const N = this.pts.length;
    const avgDs = this.totalLength / Math.max(1, N);
    const sW = ((s % this.totalLength) + this.totalLength) % this.totalLength;
    const fIdx = sW / avgDs;
    const i0 = Math.floor(fIdx) % N, i1 = (i0 + 1) % N;
    const frac = fIdx - Math.floor(fIdx);
    const p0 = this.pts[i0], p1 = this.pts[i1];
    const xBase = p0.x + (p1.x - p0.x) * frac;
    const yBase = p0.y + (p1.y - p0.y) * frac;
    const nx = p0.nx + (p1.nx - p0.nx) * frac;
    const ny = p0.ny + (p1.ny - p0.ny) * frac;
    const nLen = Math.hypot(nx, ny) || 1;
    const rX = nx / nLen, rY = ny / nLen;
    const tX = -rY, tY = rX;

    for (let i = 0; i < this.loop360s.length; i++) {
      const lp = this.loop360s[i];
      if (sW >= lp.s0 && sW <= lp.s1) {
        const entryPt = this.pts[Math.min(N - 1, Math.round(lp.s0 / avgDs))];
        const exitPt = this.pts[Math.min(N - 1, Math.round(lp.s1 / avgDs))];
        const cX0 = 0.5 * (entryPt.x + exitPt.x), cY0 = 0.5 * (entryPt.y + exitPt.y);
        const eR = Math.hypot(entryPt.nx, entryPt.ny) || 1;
        const bX = entryPt.nx / eR, bY = entryPt.ny / eR;
        const fX = -bY, fY = bX;
        const u = Math.max(0, Math.min(1, (sW - lp.s0) / Math.max(1, lp.s1 - lp.s0)));
        const alpha = 2.0 * Math.PI * u;
        const cA = Math.cos(alpha), sA = Math.sin(alpha);
        const latShift = lp.latShift * sA;
        const spanFwd = (exitPt.x - entryPt.x) * fX + (exitPt.y - entryPt.y) * fY;
        const baseFwd = (u - 0.5) * spanFwd;
        const archFwd = lp.R * sA;
        const archZ = lp.R * (1.0 - cA);
        const T3 = [fX * cA, fY * cA, sA];
        const B3 = [bX, bY, 0];
        const N3 = [-fX * sA, -fY * sA, cA];
        return {
          x: cX0 + fX * (baseFwd + archFwd) + bX * (d + latShift) + N3[0] * localZ,
          y: cY0 + fY * (baseFwd + archFwd) + bY * (d + latShift) + N3[1] * localZ,
          z: archZ + N3[2] * localZ,
          T3, B3, N3, inLoop: true, alpha
        };
      }
    }

    return {
      x: xBase + rX * d,
      y: yBase + rY * d,
      z: localZ,
      T3: [tX, tY, 0],
      B3: [rX, rY, 0],
      N3: [0, 0, 1],
      inLoop: false,
      alpha: 0
    };
  }

  getRoadElevation(x, y) {
    const { s, d, pt } = this.worldToTrackSD(x, y, null);
    let z_road = 0.0;
    let isKerb = false;
    let isBump = false;
    let isPothole = false;
    let isRamp = false;
    let mu = this.mu;
    const activeHw = this.halfWidth;

    if (pt.isLoopZone) {
      return { z_road: 0.0, isKerb: false, isBump: false, isPothole: false, isRamp: false, mu: this.mu * 1.05, curvature: pt.curvature };
    }

    if (Math.abs(d) > activeHw) {
      const over = Math.abs(d) - activeHw;
      return {
        z_road: over > 1.2 ? -0.015 : 0.0,
        isKerb: false,
        isBump: over > 1.2,
        isPothole: false,
        isRamp: false,
        mu: Math.max(0.60, mu * (over > 1.2 ? 0.65 : 0.80)),
        curvature: pt.curvature
      };
    }
    if (!pt._hasSurfFeature) {
      return { z_road, isKerb, isBump, isPothole, isRamp, mu, curvature: pt.curvature };
    }

    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      if (Math.abs(d) <= r.widthHw) {
        if (s >= r.s0 && s <= r.s0 + r.len) {
          isRamp = true;
          const t = (s - r.s0) / r.len;
          z_road = Math.max(z_road, r.h * (0.25 * t + 0.75 * t * t));
        } else if (s >= r.landingS && s <= r.landingS + r.landingLen) {
          isRamp = true;
          const t = (s - r.landingS) / r.landingLen;
          z_road = Math.max(z_road, 0.28 * (1.0 - t));
        }
      }
    }

    for (let i = 0; i < this.washboards.length; i++) {
      const w = this.washboards[i];
      if (s >= w.s0 && s <= w.s0 + w.len && Math.abs(d) <= activeHw - 0.4) {
        isBump = true;
        z_road += w.amp * Math.sin((2.0 * Math.PI * (s - w.s0)) / w.wavelength);
      }
    }

    for (let i = 0; i < this.potholes.length; i++) {
      const ph = this.potholes[i];
      const ds = s - ph.s0;
      const dd = d - ph.d0;
      const r2 = (ds / ph.rx) * (ds / ph.rx) + (dd / ph.ry) * (dd / ph.ry);
      if (r2 <= 1.0) {
        isPothole = true;
        const fac = Math.cos((Math.PI / 2) * Math.sqrt(r2));
        z_road = Math.min(z_road, ph.depth * fac);
      }
    }

    for (let i = 0; i < this.moguls.length; i++) {
      const mg = this.moguls[i];
      if (s >= mg.s0 && s <= mg.s0 + mg.len && Math.abs(d) <= activeHw - 0.3) {
        const ky = (2.0 * Math.PI * (s - mg.s0)) / mg.wavelength;
        const latBlend = Math.max(-1.0, Math.min(1.0, d / 1.1));
        const leftZ = mg.amp * Math.sin(ky);
        const rightZ = mg.amp * Math.sin(ky + Math.PI);
        z_road += 0.5 * (1.0 - latBlend) * leftZ + 0.5 * (1.0 + latBlend) * rightZ;
      }
    }

    for (let i = 0; i < this.wetZones.length; i++) {
      const wz = this.wetZones[i];
      if (s >= wz.s0 && s <= wz.s0 + wz.len) {
        mu = Math.min(mu, this.mu * wz.muFactor);
      }
    }
    for (let i = 0; i < this.splitWetZones.length; i++) {
      const sz = this.splitWetZones[i];
      if (s >= sz.s0 && s <= sz.s1) {
        const isLow = (sz.lowSide === "R") ? (d > 0.15) : (d < -0.15);
        const fac = isLow ? sz.muLowFactor : (Math.abs(d) <= 0.15 ? 0.5 * (sz.muLowFactor + sz.muHighFactor) : sz.muHighFactor);
        mu = Math.min(mu, this.mu * fac);
      }
    }
    return { z_road, isKerb, isBump, isPothole, isRamp, mu, curvature: pt.curvature };
  }

  /** Slalom-phase-aware & surface-preview lookahead. */
  getLookahead(fx, fy, u, distOverride, hintObj, laneOffsetM = 0.0, slalomPhase = null) {
    const pts = this.pts, N = pts.length;
    const prevHint = (hintObj && typeof hintObj.idx === "number") ? hintObj.idx : 0;
    const bestI = this._nearestIdx(fx, fy, prevHint, true);
    if (hintObj && distOverride === undefined) hintObj.idx = bestI;
    const avgDs = this.totalLength / Math.max(1, N);
    const leadM = (typeof distOverride === "number") ? distOverride : 0.0;
    const lookIdx = (bestI + Math.round(leadM / avgDs)) % N;
    const cp = pts[bestI];
    const lp = pts[lookIdx];

    // Inside FSC slalom, support mirrored weave phase (-1) for multi-car overtaking while strictly weaving around cones!
    let tx, ty, targHead, refCurv, refNx, refNy;
    const inSl = !!(cp.isSlalom && cp.slalomRef);
    const useMirror = (slalomPhase === -1 && inSl);
    if (useMirror) {
      const sz = cp.slalomRef;
      const dM = this._slalomOffsetAt(sz, cp.s, -1);
      const np2 = pts[(bestI + 2) % N];
      const dN2 = this._slalomOffsetAt(sz, np2.s, -1);
      tx = cp.x + cp.nx * dM;
      ty = cp.y + cp.ny * dM;
      const nx2 = np2.x + np2.nx * dN2;
      const ny2 = np2.y + np2.ny * dN2;
      targHead = Math.atan2(-(nx2 - tx), ny2 - ty);
      refCurv = -((typeof distOverride === "number") ? lp.refCurvature : cp.refCurvature);
      refNx = Math.cos(targHead);
      refNy = Math.sin(targHead);
    } else {
      const clOff = inSl ? 0.0 : Math.max(-this.halfWidth + 1.5, Math.min(this.halfWidth - 1.5, laneOffsetM || 0));
      tx = cp.refX + cp.nx * clOff;
      ty = cp.refY + cp.ny * clOff;
      targHead = cp.refHeading;
      refCurv = (typeof distOverride === "number") ? lp.refCurvature : cp.refCurvature;
      refNx = Math.cos(targHead);
      refNy = Math.sin(targHead);
    }

    const crossErr = (fx - cp.x) * cp.nx + (fy - cp.y) * cp.ny;
    const lineError = (fx - tx) * refNx + (fy - ty) * refNy;
    const aheadPt = pts[(bestI + Math.round(14.0 / avgDs)) % N];
    const muRatioAhead = Math.min(cp.muFactorAhead || 1.0, aheadPt ? (aheadPt.muFactorAhead || 1.0) : 1.0);

    return {
      targetHeading: targHead,
      targetCurvature: refCurv,
      targetSpeed: cp.v_max,
      crossTrackError: crossErr,
      lineError,
      refX: tx,
      refY: ty,
      refNx,
      refNy,
      x: cp.x,
      y: cp.y,
      nx: cp.nx,
      ny: cp.ny,
      idx: bestI,
      s: cp.s,
      halfWidth: this.halfWidth,
      isSlalom: (typeof distOverride === "number") ? !!(lp.isSlalom && lp.slalomRef) : inSl,
      muRatioAhead,
      turn: cp.turn,
      sector: cp.sector || 1
    };
  }
}

if (typeof globalThis !== "undefined") {
  globalThis.CHAOS_TRACK_DATA = CHAOS_TRACK_DATA;
  globalThis.CHAOS_TRACK_META = CHAOS_TRACK_META;
  globalThis.ChaosTrackPath = ChaosTrackPath;
}
if (typeof window !== "undefined") {
  window.CHAOS_TRACK_DATA = CHAOS_TRACK_DATA;
  window.CHAOS_TRACK_META = CHAOS_TRACK_META;
  window.ChaosTrackPath = ChaosTrackPath;
}
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ CHAOS_TRACK_DATA, CHAOS_TRACK_META, _chaosPlateauBell, _chaosBridgePlateauBell, ChaosTrackPath });
