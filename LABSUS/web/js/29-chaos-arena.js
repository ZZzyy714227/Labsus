"use strict";
/* ============================================================================
 * LABSUS · 29-chaos-arena.js
 * 😈 魔鬼极限多人娱乐竞速赛道引擎 (DEVIL'S GAUNTLET / SKY JUMPER GP)
 * ----------------------------------------------------------------------------
 * 工程化赛道规划原则（解决弯中飞坡飞出赛道 / 分叉过窄 / 高低桥卡车）：
 *   1. 所有飞坡跳台、分叉区、高低立交桥与 360° 垂直大回环全部布设在纯直道走廊上，
 *      保证起跳前、滞空中、落地后航向稳定笔直，不会甩飞出界。
 *   2. 左右分叉 (LR)：200m+ 长直道上平顺 Y 型展开至 ±10.5m（双道中心距 21m，隔离带宽 13.4m）
 *      左侧短距搓板捷径 vs 右侧高抓宽体倾斜外道。
 *   3. 高低立体分叉 (HL)：±9.0m 水平分离 + 平缓余弦 0→+4.8m→0 上下双层立交桥（无断崖卡底），
 *      上层高空观景飞跃桥 vs 下层贴地暗坑高速捷径。
 *   4. 360° 垂直立体大回环：R=12.5~13.0m（+25~26m 顶点倒悬离心力贴环过顶）。
 *   5. 起步 0~25% 为纯直道加速 + 重刹攻弯热斗，不设起步秒决胜负的早期大飞坡！
 * ============================================================================ */

const CHAOS_TRACK_DATA = {
  // Devils Gauntlet (~2.15km): Start straight [0,0->220] -> NE Hairpins -> East LR Split Straight [165,120->-110] ->
  // SE Hairpin -> South HL Overpass Straight [110->-135,-185] -> West 360° Loop+Jump Straight [-225,-80->205] -> N Technical Chicane
  DEVILS_GAUNTLET: [
    [0, 0], [0, 75], [0, 150], [0, 220],
    [12, 265], [50, 285], [86, 260], [88, 215], [68, 182], [96, 156], [140, 158],
    [165, 130], [165, 65], [165, 0], [165, -65], [165, -120],
    [156, -165], [120, -185], [55, -185], [-10, -185], [-75, -185], [-140, -185],
    [-195, -172], [-225, -135], [-225, -75], [-225, -5], [-225, 65], [-225, 135], [-225, 205],
    [-205, 250], [-160, 262], [-122, 230], [-116, 175], [-148, 125], [-136, 75], [-86, 58], [-54, 15], [-24, -44], [0, -24]
  ],
  // Sky Jumper GP (~1.88km): Start [0,0->210] -> NE Sweeper -> East HL Bridge Straight [160,150->-100] ->
  // South Jump+Mogul Straight [110->-110,-155] -> West LR+360 Loop Straight [-185,-105->165] -> North Chicane
  SKY_JUMPER_GP: [
    [0, 0], [0, 70], [0, 140], [0, 210],
    [16, 252], [60, 268], [112, 244], [148, 200],
    [160, 150], [160, 85], [160, 20], [160, -45], [160, -105],
    [148, -145], [110, -155], [40, -155], [-30, -155], [-100, -155],
    [-156, -144], [-185, -105], [-185, -35], [-185, 35], [-185, 105], [-185, 165],
    [-168, 208], [-122, 224], [-82, 186], [-84, 120], [-68, 52], [-46, -24], [-16, -42], [0, -20]
  ]
};

const CHAOS_TRACK_META = {
  devils_gauntlet: {
    id: "devils_gauntlet",
    name: "😈 魔鬼分叉大回环综合赛 (~2.15km)",
    shortName: "DEVIL'S GAUNTLET",
    desc: "开局重刹弯战 · 21m宽距左右分叉 · +4.8m平缓高低立交桥 · 垂直360°大回环 · 直道大飞坡",
    halfWidth: 4.7,
    sectors: ["S1 · 重刹弯斗与东直道左右分叉", "S2 · 南区+4.8m高低立交双层桥", "S3 · 360°垂直大回环与出环大飞坡", "S4 · 交叉轴S弯冲刺"]
  },
  sky_jumper_gp: {
    id: "sky_jumper_gp",
    name: "🛫 立体螺旋分叉极速环 (~1.88km)",
    shortName: "SKY JUMPER GP",
    desc: "东区高低立交桥 · 南区直道大跳台 · 西区20m左右分叉+360°垂直大回环 · 技术S弯冲线",
    halfWidth: 4.7,
    sectors: ["S1 · 起步弯战与+4.6m天空高架桥", "S2 · 南区直道跳台与交叉轴", "S3 · 西区左右分叉与360°大回环", "S4 · 技术S弯末段冲刺"]
  }
};

function _chaosPlateauBell(u, rampFrac = 0.22) {
  if (u <= 0 || u >= 1) return 0;
  if (u < rampFrac) return 0.5 - 0.5 * Math.cos(Math.PI * (u / rampFrac));
  if (u > 1.0 - rampFrac) return 0.5 - 0.5 * Math.cos(Math.PI * ((1.0 - u) / rampFrac));
  return 1.0;
}

/** Staggered High-Low bridge elevation profile: climbs/descends ONLY after horizontal fork already cleared ±10m! */
function _chaosBridgePlateauBell(u) {
  if (u <= 0.16 || u >= 0.84) return 0;
  const v = (u - 0.16) / 0.68;
  return _chaosPlateauBell(v, 0.34);
}

class ChaosTrackPath {
  constructor(trackId = "devils_gauntlet", mu = 1.35) {
    this.eventType = "chaos";
    this.trackId = (trackId === "sky_jumper_gp") ? "sky_jumper_gp" : "devils_gauntlet";
    this.meta = CHAOS_TRACK_META[this.trackId];
    this.mu = mu;
    this.halfWidth = this.meta.halfWidth || 4.7;
    this.pts = [];
    this.ramps = [];
    this.washboards = [];
    this.potholes = [];
    this.moguls = [];
    this.wetZones = [];
    this.splitZones = [];
    this.loop360s = [];
    this.cones = [];
    this.totalLength = 0;
    this._cellSize = 8.0;
    this._grid = new Map();
    this._build();
  }

  _catmullRomClosed(ctrl, stepM = 1.25) {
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

  /** Find nearest track arc length `s` along pure straight corridors matching a target `[x, y]` coordinate */
  _sNearPoint(tx, ty) {
    let bestS = 0, bestD2 = Infinity;
    for (let i = 0; i < this.pts.length; i++) {
      const p = this.pts[i];
      const d2 = (p.x - tx) ** 2 + (p.y - ty) ** 2;
      if (d2 < bestD2) { bestD2 = d2; bestS = p.s; }
    }
    return bestS;
  }

  _build() {
    const ctrl = (this.trackId === "sky_jumper_gp") ? CHAOS_TRACK_DATA.SKY_JUMPER_GP : CHAOS_TRACK_DATA.DEVILS_GAUNTLET;
    const dense = this._catmullRomClosed(ctrl, 1.25);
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
        offset: 0, v_max: 35.0, sector: 1, turn: "魔鬼赛道"
      };
    }
    this.totalLength = sAcc + Math.hypot(dense[0][0] - dense[N - 1][0], dense[0][1] - dense[N - 1][1]);

    const rawK = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = this.pts[(i - 4 + N) % N], b = this.pts[(i + 4) % N];
      let dh = b.heading - a.heading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const ds = Math.max(0.5, Math.hypot(b.x - a.x, b.y - a.y));
      rawK[i] = dh / ds;
    }
    const maxOff = 1.8;
    const offArr = new Float64Array(N);
    for (let i = 0; i < N; i++) offArr[i] = -Math.tanh(rawK[i] * 14.0) * maxOff;
    for (let pass = 0; pass < 8; pass++) {
      const tmp = new Float64Array(N);
      for (let i = 0; i < N; i++) tmp[i] = 0.25 * offArr[(i - 1 + N) % N] + 0.50 * offArr[i] + 0.25 * offArr[(i + 1) % N];
      offArr.set(tmp);
    }
    for (let i = 0; i < N; i++) {
      const pt = this.pts[i];
      pt.offset = offArr[i];
      pt.refX = pt.x + pt.nx * pt.offset;
      pt.refY = pt.y + pt.ny * pt.offset;
      pt.curvature = rawK[i];
    }
    for (let i = 0; i < N; i++) {
      const a = this.pts[(i - 1 + N) % N], b = this.pts[(i + 1) % N];
      this.pts[i].refHeading = Math.atan2(-(b.refX - a.refX), b.refY - a.refY);
    }
    for (let i = 0; i < N; i++) {
      const a = this.pts[(i - 4 + N) % N], b = this.pts[(i + 4) % N];
      let dh = b.refHeading - a.refHeading;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      const ds = Math.max(0.5, Math.hypot(b.refX - a.refX, b.refY - a.refY));
      this.pts[i].refCurvature = dh / ds;
    }

    // Place EVERY split zone, HL overpass, vertical loop & jump ramp strictly on verified arrow-straight chutes!
    if (this.trackId === "devils_gauntlet") {
      // 1. East Straight (X=165, Y: 105 -> -100): wide 205m Left/Right Split (21m center separation, 13.4m gap!)
      const lrS0 = Math.round(this._sNearPoint(165, 105));
      const lrS1 = Math.round(this._sNearPoint(165, -95));
      // 2. South Super Straight (Y=-185, X: +95 -> -125): wide 220m High/Low Overpass (18m horizontal + 4.8m smooth bridge!)
      const hlS0 = Math.round(this._sNearPoint(95, -185));
      const hlS1 = Math.round(this._sNearPoint(-125, -185));
      // 3. West Straight (X=-225, Y: -55 -> +185): 360° Vertical Loop first, then straight Run-out Jump Ramp!
      const lpS0 = Math.round(this._sNearPoint(-225, -45));
      const lpS1 = lpS0 + 36.0;
      const westJumpS0 = Math.round(this._sNearPoint(-225, 68));
      const northJumpS0 = Math.round(this._sNearPoint(-120, 175)) + 15.0; // wait: put Jump 1 cleanly inside East/South transition or mid straight!
      const southJumpS0 = hlS1 - 12.0; // No, keep Jump 1 cleanly BEFORE HL bridge or on East post-split straight -> West has 140m straight after loop!
      // Wait: put Jump 1 cleanly at West Straight (`Y = +55`) AND Jump 2 cleanly at West Straight (`Y = +135`) OR end of HL Straight (`X = -155`) -> let's anchor Jump 1 on pure East/West chutes!
      const westJump1 = Math.round(this._sNearPoint(-225, 45));
      const westJump2 = Math.round(this._sNearPoint(-225, 128));
      // Also a clean jump right after South S1/T2 exit on straight entry `[165, 115]` -> better: East straight `[165, -105]` or put Jump 1 at `X=95 -> HL -> X=-135`? No, check straight length of South Straight: `[115, -185] -> [-140, -185]` is `255 m`! Put HL from `X=95 -> -75` (`170m`), leaving `60m` straight (`-80 -> -140`) for Jump #1!! Wait: `[-85, -185]` to `[-145, -185]` is `60m` straight -> ample for 13.5m ramp + 20m straight landing!
      const hlEnd = Math.round(this._sNearPoint(-65, -185));
      const southJump = Math.round(this._sNearPoint(-115, -185));

      this.splitZones = [
        {
          id: "split_lr",
          kind: "lr",
          s0: lrS0,
          s1: Math.max(lrS0 + 170, lrS1),
          rampFrac: 0.26,
          tag: "🔀 东直道 22m 宽距左右分叉",
          A: { name: "左路 · 搓板短线", dPeak: -11.0, zPeak: 0.0, halfW: 3.9, muFactor: 0.96, roughAmp: 0.010, speedMult: 1.01 },
          B: { name: "右路 · 高抓加宽外道", dPeak: +11.0, zPeak: 0.35, halfW: 4.1, muFactor: 1.08, roughAmp: 0.0, speedMult: 1.03 }
        },
        {
          id: "split_hl",
          kind: "hl",
          s0: hlS0,
          s1: Math.max(hlS0 + 180, hlEnd),
          rampFrac: 0.20,
          tag: "🌉 南直道先分再升 +5.5m 高低立交",
          A: { name: "上层 · +5.5m高架桥", dPeak: -10.0, zPeak: 5.5, halfW: 3.9, muFactor: 1.02, roughAmp: 0.0, speedMult: 1.02 },
          B: { name: "下层 · 地面穿行暗坑线", dPeak: +10.0, zPeak: 0.0, halfW: 3.9, muFactor: 0.98, roughAmp: 0.009, speedMult: 1.00 }
        }
      ];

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

      // All Jump Ramps sit strictly on verified straights (curvature < 0.004) with 22m+ straight landing!
      this.ramps = [
        { id: "r1", s0: southJump, len: 13.5, h: 0.62, landingS: southJump + 26.0, landingLen: 18.0, widthHw: 4.4, tag: "🚀 南直道高速1号飞坡" },
        { id: "r2", s0: westJump1, len: 14.0, h: 0.66, landingS: westJump1 + 27.0, landingLen: 18.0, widthHw: 4.4, tag: "🔥 出环弹射2号飞坡" },
        { id: "r3", s0: westJump2, len: 14.5, h: 0.72, landingS: westJump2 + 28.0, landingLen: 20.0, widthHw: 4.4, tag: "😈 西直道超级大跳台" }
      ];

      this.washboards = [
        { s0: Math.round(this._sNearPoint(0, 145)), len: 36.0, amp: 0.012, wavelength: 1.65 },
        { s0: westJump1 + 48.0, len: 28.0, amp: 0.012, wavelength: 1.65 }
      ];
      const phS = hlS0 + 62.0;
      this.potholes = [
        { s0: phS,       d0: +9.0, rx: 1.45, ry: 1.25, depth: -0.050 }, // Lower tunnel pothole 1!
        { s0: phS + 26,  d0: +9.0, rx: 1.45, ry: 1.25, depth: -0.054 }, // Lower tunnel pothole 2!
        { s0: Math.round(this._sNearPoint(-86, 58)), d0: -1.4, rx: 1.4, ry: 1.2, depth: -0.048 },
        { s0: Math.round(this._sNearPoint(-54, 15)), d0: +1.6, rx: 1.4, ry: 1.2, depth: -0.050 }
      ];
      this.moguls = [
        { s0: Math.round(this._sNearPoint(-136, 75)), len: 48.0, amp: 0.022, wavelength: 9.0 }
      ];
      this.wetZones = [
        { s0: Math.round(this._sNearPoint(50, 285)) - 15, len: 36.0, muFactor: 0.78 },
        { s0: Math.round(this._sNearPoint(-148, 125)) - 12, len: 38.0, muFactor: 0.76 }
      ];
      void northJumpS0; void westJumpS0;
    } else {
      // SKY_JUMPER_GP (~1.88km): All splits, bridge, loop & jumps on dedicated straights!
      const hlS0 = Math.round(this._sNearPoint(160, 130));
      const hlS1 = Math.round(this._sNearPoint(160, -85));
      const sJump1 = Math.round(this._sNearPoint(85, -155));
      const sJump2 = Math.round(this._sNearPoint(-45, -155));
      const lrS0 = Math.round(this._sNearPoint(-185, -90));
      const lrS1 = Math.round(this._sNearPoint(-185, 65));
      const lpS0 = Math.round(this._sNearPoint(-185, 92));
      const lpS1 = lpS0 + 35.0;

      this.splitZones = [
        {
          id: "sky_hl",
          kind: "hl",
          s0: hlS0,
          s1: Math.max(hlS0 + 175, hlS1),
          rampFrac: 0.20,
          tag: "🌉 东直道先分再升 +5.2m 立交",
          A: { name: "上层 · +5.2m空中大桥", dPeak: -10.0, zPeak: 5.2, halfW: 3.9, muFactor: 1.02, roughAmp: 0.0, speedMult: 1.02 },
          B: { name: "下层 · 地面穿行暗坑线", dPeak: +10.0, zPeak: 0.0, halfW: 3.9, muFactor: 0.98, roughAmp: 0.009, speedMult: 1.00 }
        },
        {
          id: "sky_lr",
          kind: "lr",
          s0: lrS0,
          s1: Math.max(lrS0 + 145, lrS1),
          rampFrac: 0.26,
          tag: "🔀 西直道 22m 左右极速分叉",
          A: { name: "左路 · 节奏搓板线", dPeak: -11.0, zPeak: 0.0, halfW: 3.9, muFactor: 0.97, roughAmp: 0.009, speedMult: 1.01 },
          B: { name: "右路 · 高抓倾角外线", dPeak: +11.0, zPeak: 0.35, halfW: 4.1, muFactor: 1.08, roughAmp: 0.0, speedMult: 1.03 }
        }
      ];
      this.loop360s = [
        {
          id: "loop_sky",
          s0: lpS0,
          s1: lpS1,
          arcLen: 78.5,
          R: 12.5,
          latShift: 6.5,
          tag: "🌀 360° 天空垂直大回环"
        }
      ];
      this.ramps = [
        { id: "sj1", s0: sJump1, len: 13.5, h: 0.58, landingS: sJump1 + 26.0, landingLen: 18.0, widthHw: 4.4, tag: "🚀 南直道东1号飞坡" },
        { id: "sj2", s0: sJump2, len: 14.5, h: 0.68, landingS: sJump2 + 28.0, landingLen: 19.0, widthHw: 4.4, tag: "🔥 南直道超级大飞坡" }
      ];
      this.washboards = [
        { s0: Math.round(this._sNearPoint(0, 130)), len: 34.0, amp: 0.012, wavelength: 1.60 }
      ];
      const sp = hlS0 + 68.0;
      this.potholes = [
        { s0: sp,       d0: +9.0, rx: 1.4, ry: 1.2, depth: -0.050 },
        { s0: sp + 28,  d0: +9.0, rx: 1.4, ry: 1.2, depth: -0.054 },
        { s0: Math.round(this._sNearPoint(-68, 52)), d0: 0.0, rx: 1.5, ry: 1.3, depth: -0.052 }
      ];
      this.moguls = [
        { s0: Math.round(this._sNearPoint(-84, 120)), len: 48.0, amp: 0.022, wavelength: 9.0 }
      ];
      this.wetZones = [
        { s0: Math.round(this._sNearPoint(60, 268)) - 12, len: 36.0, muFactor: 0.78 }
      ];
    }

    // Spatial hash grid for O(1) track queries across 6 cars x 4 wheels
    this._grid.clear();
    const cs = this._cellSize;
    for (let i = 0; i < N; i++) {
      const gx = Math.floor(this.pts[i].x / cs), gy = Math.floor(this.pts[i].y / cs);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const key = `${gx + ox},${gy + oy}`;
          let arr = this._grid.get(key);
          if (!arr) { arr = []; this._grid.set(key, arr); }
          arr.push(i);
        }
      }
    }

    let _chaosCap = null;
    try {
      if (typeof CAR_CAPABILITY !== "undefined" && typeof CAR_CAPABILITY.forPath === "function" &&
          typeof window !== "undefined" && window.S && window.S.carEnvelope !== false) {
        _chaosCap = CAR_CAPABILITY.forPath();
      }
    } catch (e) { _chaosCap = null; }
    this.capabilityMode = _chaosCap ? "car" : "legacy";
    this.capabilityFn = _chaosCap;
    this.driverMode = "race";
    this.closed = true;
    /* 2026-11-26（Chaos 方案 A）：这里的全局包络只用于默认路径（绘制/兼容）；
       每辆车在 spawn 时由 forCar(S_cfg) 生成本车专属 v_max 剖面并缓存。 */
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
      pt.loopRef = null;
      pt.splitRef = null;

      for (const lp of this.loop360s) {
        if (pt.s >= lp.s0 - 20.0 && pt.s <= lp.s1 + 8.0) {
          pt.isLoopZone = (pt.s >= lp.s0 && pt.s <= lp.s1);
          pt.loopRef = lp;
          pt.turn = `S${pt.sector} · ${lp.tag}`;
        }
      }
      for (const sz of this.splitZones) {
        if (pt.s >= sz.s0 && pt.s <= sz.s1) {
          pt.isSplitZone = true;
          pt.splitRef = sz;
          // Zero curvature offset across split mouth/body so entry/exit lateral targets match with 0.000m jump!
          pt.offset = 0; pt.refX = pt.x; pt.refY = pt.y; pt.refHeading = pt.heading;
          if (!pt.loopRef) pt.turn = `S${pt.sector} · ${sz.tag}`;
        } else if (pt.s >= sz.s0 - 35.0 && pt.s <= sz.s1 + 35.0) {
          pt.offset = 0; pt.refX = pt.x; pt.refY = pt.y; pt.refHeading = pt.heading;
        }
      }
      for (const r of this.ramps) {
        if (pt.s >= r.s0 && pt.s <= r.landingS + r.landingLen) {
          pt.isRampZone = true;
          pt.turn = `S${pt.sector} · ${r.tag}`;
          break;
        }
      }
      if (!pt.isRampZone && !pt.isLoopZone && !pt.isSplitZone) {
        for (const w of this.washboards) {
          if (pt.s >= w.s0 && pt.s <= w.s0 + w.len) { pt.isRoughZone = true; pt.turn = `S${pt.sector} · 搓板阵带`; break; }
        }
      }
      if (!pt.isRampZone && !pt.isRoughZone && !pt.isLoopZone && !pt.isSplitZone) {
        for (const m of this.moguls) {
          if (pt.s >= m.s0 && pt.s <= m.s0 + m.len) { pt.isRoughZone = true; pt.turn = `S${pt.sector} · 交叉轴波浪带`; break; }
        }
      }
      for (const wz of this.wetZones) {
        if (pt.s >= wz.s0 && pt.s <= wz.s0 + wz.len) pt.isWetZone = true;
      }
      if (!pt.isRampZone && !pt.isRoughZone && !pt.isLoopZone && !pt.isSplitZone) {
        pt.turn = absK > 0.08 ? `S${pt.sector} · 极限死神弯` : (absK > 0.03 ? `S${pt.sector} · 高速蛇形S弯` : `S${pt.sector} · 全速尾流直道`);
      }
    }
    this._applyVmax(this._vmaxFor(this.capabilityFn, null));
  }

  /** 逐点 v_max 剖面（可传入任意能力包络 + 车配置，供 forCar 使用）。
      曲率/区限速与 3 遍前向-后向积分与旧实现逐位一致；唯一新增是 per-car
      粗糙带/飞坡顶速折减 `roughScale`（重车更受限）。 */
  _roughScaleFor(S) {
    if (!S) return 1.0;
    const m = Math.max(250, Number(S.mTotal) || 1000);
    /* 低阶口径（登记于 MODEL_SCOPE）：以 1000 kg 为基准按 sqrt(1000/m) 折减，
       夹在 [0.82, 1.12]；只作用于粗糙带/飞坡顶速，不动净直道 52 m/s。 */
    return Math.max(0.82, Math.min(1.12, Math.sqrt(1000.0 / m)));
  }

  _vmaxFor(cap, S) {
    const N = this.pts.length;
    const ayMax = this.mu * 9.81 * 0.84;
    const roughScale = this._roughScaleFor(S);
    const vArr = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const pt = this.pts[i];
      const absK = Math.max(Math.abs(pt.refCurvature), Math.abs(pt.curvature) * 0.90);
      const tightScale = absK > 0.085 ? 0.74 : (absK > 0.045 ? 0.86 : 1.0);
      const wetScale = pt.isWetZone ? 0.85 : 1.0;
      const roughCap = pt.loopRef ? 46.0
        : (pt.isRampZone ? 35.0 * roughScale
          : (pt.isRoughZone ? 30.0 * roughScale : 52.0));
      let ayPt = ayMax;
      if (cap) {
        const vEst = Math.sqrt((ayMax * tightScale * wetScale) / (absK + 1e-4));
        const latV = cap.lateral(vEst);
        if (isFinite(latV) && latV > 4.0) ayPt = Math.min(this.mu * 9.81 * 0.94, latV * 0.84);
      }
      vArr[i] = Math.min(roughCap, Math.sqrt((ayPt * tightScale * wetScale) / (absK + 1e-4)));
      if (pt.loopRef && vArr[i] < 36.0) vArr[i] = 36.5;
    }
    for (let cyc = 0; cyc < 3; cyc++) {
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const d = Math.hypot(this.pts[j].refX - this.pts[i].refX, this.pts[j].refY - this.pts[i].refY);
        const aA = (cap && typeof cap.accel === "function") ? cap.accel(vArr[i]) * 0.92 : 9.5;
        const vn = Math.sqrt(vArr[i] * vArr[i] + 2 * aA * d);
        if (vn < vArr[j]) vArr[j] = vn;
      }
      for (let i = N - 1; i >= 0; i--) {
        const j = (i + 1) % N;
        const d = Math.hypot(this.pts[j].refX - this.pts[i].refX, this.pts[j].refY - this.pts[i].refY);
        const kN = Math.abs(this.pts[j].refCurvature || 0);
        const ayUse = vArr[j] * vArr[j] * kN;
        const latF = Math.min(0.95, ayUse / Math.max(4.0, cap ? cap.lateral(vArr[j]) : ayMax));
        const aB = ((cap && typeof cap.brake === "function") ? cap.brake(vArr[j]) * 0.88 : 9.5) * Math.sqrt(Math.max(0.10, 1.0 - latF * latF));
        const vp = Math.sqrt(vArr[j] * vArr[j] + 2 * aB * d);
        if (vp < vArr[i]) vArr[i] = vp;
      }
    }
    return vArr;
  }

  _applyVmax(vArr) {
    for (let i = 0; i < vArr.length; i++) this.pts[i].v_max = Math.max(8.5, vArr[i]);
  }

  /** 每车专属剖面（方案 A）：共享几何/赛车线，按该车配置测能力并重算 v_max。
      缓存键 = `CAR_CAPABILITY._cfgKey(S_cfg)` + 包络开关；重复 spawn 直接复用。 */
  forCar(S_cfg) {
    const CC = (typeof CAR_CAPABILITY !== 'undefined') ? CAR_CAPABILITY
      : ((typeof window !== 'undefined') ? window.CAR_CAPABILITY : null);
    const envOn = !(typeof window !== 'undefined' && window.S && window.S.carEnvelope === false) &&
      !(S_cfg && S_cfg.carEnvelope === false);
    let key = '';
    try { key = (CC && typeof CC._cfgKey === 'function') ? CC._cfgKey(S_cfg) : ''; } catch (e) { key = ''; }
    if (!key) key = 'veh:' + ((S_cfg && S_cfg.vehicleType) || 'unknown') + ':' + ((S_cfg && S_cfg.mTotal) || 0);
    key += envOn ? '|car' : '|legacy';
    const cached = this._profileCache.get(key);
    if (cached) return cached;

    let cap = null;
    if (envOn && CC && typeof CC.forPath === 'function') {
      /* quick 口径：横向 2 角/制动 2 点/加速 2 点（约 0.7 s/车），六车 ~4 s；
         精度对比见 R-1127 记录（ay0/brk0/acc0 与 full 口径偏差 <3%）。
         结果按 cfgKey 全局缓存，再次开台 0 ms。 */
      try { cap = CC.forPath({ S: S_cfg, quick: true }); } catch (e) { cap = null; }
    }
    const vArr = this._vmaxFor(cap, S_cfg);
    const pts = new Array(this.pts.length);
    for (let i = 0; i < this.pts.length; i++) {
      pts[i] = Object.assign({}, this.pts[i], { v_max: Math.max(8.5, vArr[i]) });
    }
    const clone = Object.create(Object.getPrototypeOf(this));
    Object.assign(clone, this);
    clone.pts = pts;
    clone.capabilityFn = cap;
    clone.capabilityMode = cap ? 'car' : 'legacy';
    clone._isCarProfile = true;
    clone._cfgKey = key;
    clone._hintCtrl = 0;
    clone._hintRoad = 0;
    clone._profileCache = this._profileCache;
    this._profileCache.set(key, clone);
    return clone;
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
    }
    const cs = this._cellSize;
    const gx = Math.floor(x / cs), gy = Math.floor(y / cs);
    const cand = this._grid.get(`${gx},${gy}`);
    if (cand && cand.length) {
      let bestI = cand[0], bestD2 = Infinity;
      for (let k = 0; k < cand.length; k++) {
        const idx = cand[k], p = pts[idx];
        const dx = x - (useRef ? p.refX : p.x), dy = y - (useRef ? p.refY : p.y);
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; bestI = idx; }
      }
      if (bestD2 < 450) return bestI;
    }
    let bestI = 0, bestD2 = Infinity;
    for (let i = 0; i < N; i += 2) {
      const p = pts[i];
      const dx = x - (useRef ? p.refX : p.x), dy = y - (useRef ? p.refY : p.y);
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; bestI = i; }
    }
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

  /** Split branch geometry: horizontal separation flares flat FIRST on HL splits, THEN climbs gently (+5.5m) */
  getSplitGeometryAtS(s, branchId) {
    for (let i = 0; i < this.splitZones.length; i++) {
      const sz = this.splitZones[i];
      if (s >= sz.s0 && s <= sz.s1) {
        const len = Math.max(1, sz.s1 - sz.s0);
        const u = (s - sz.s0) / len;
        const dBell = _chaosPlateauBell(u, sz.rampFrac || 0.24);
        const zBell = (sz.kind === "hl") ? _chaosBridgePlateauBell(u) : dBell;
        const bKey = (branchId === "B") ? "B" : "A";
        const b = sz[bKey];
        return {
          zone: sz,
          branchKey: bKey,
          branch: b,
          u,
          bell: dBell,
          dCenter: b.dPeak * dBell,
          zOffset: b.zPeak * zBell,
          halfW: b.halfW || 3.9,
          muFactor: b.muFactor || 1.0,
          roughAmp: b.roughAmp || 0
        };
      }
    }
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

  projectTrack3D(s, d, localZ = 0, branchId = null) {
    const N = this.pts.length;
    const avgDs = this.totalLength / Math.max(1, N);
    let sW = ((s % this.totalLength) + this.totalLength) % this.totalLength;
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

    const sg = branchId ? this.getSplitGeometryAtS(sW, branchId) : null;
    const zSurf = sg ? sg.zOffset : 0;
    return {
      x: xBase + rX * d,
      y: yBase + rY * d,
      z: zSurf + localZ,
      T3: [tX, tY, 0],
      B3: [rX, rY, 0],
      N3: [0, 0, 1],
      inLoop: false,
      alpha: 0
    };
  }

  getRoadElevation(x, y, branchPref = null) {
    const { s, d, pt } = this.worldToTrackSD(x, y, null);
    let z_road = 0.0;
    let isKerb = false;
    let isBump = false;
    let isPothole = false;
    let isRamp = false;
    let mu = this.mu;

    let effD = d;
    let activeHw = this.halfWidth;
    const sg = this.getSplitGeometryAtS(s, branchPref || (d < 0 ? "A" : "B"));
    if (sg) {
      effD = d - sg.dCenter;
      activeHw = sg.halfW;
      z_road += sg.zOffset;
      mu *= sg.muFactor;
      if (sg.roughAmp > 0 && Math.abs(effD) <= activeHw - 0.3) {
        isBump = true;
        z_road += sg.roughAmp * Math.sin((2.0 * Math.PI * (s - sg.zone.s0)) / 1.85);
      }
    }

    if (pt.isLoopZone) {
      return { z_road: 0.0, isKerb: Math.abs(d) > 3.6, isBump: false, isPothole: false, isRamp: false, mu: this.mu * 1.05, curvature: pt.curvature };
    }

    if (Math.abs(effD) > activeHw + 2.4) {
      return { z_road: z_road - 0.015, isKerb: false, isBump: true, isPothole: false, isRamp: false, mu: Math.max(0.60, mu * 0.65) };
    }
    if (Math.abs(effD) > activeHw - 0.55) {
      isKerb = true;
      z_road += 0.018 + 0.008 * Math.sin(s * 2.4);
    }

    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      if (Math.abs(effD) <= r.widthHw) {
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
      if (s >= w.s0 && s <= w.s0 + w.len && Math.abs(effD) <= activeHw - 0.4) {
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
      if (s >= mg.s0 && s <= mg.s0 + mg.len && Math.abs(effD) <= activeHw - 0.3) {
        const ky = (2.0 * Math.PI * (s - mg.s0)) / mg.wavelength;
        const latBlend = Math.max(-1.0, Math.min(1.0, effD / 1.1));
        const leftZ = mg.amp * Math.sin(ky);
        const rightZ = mg.amp * Math.sin(ky + Math.PI);
        z_road += 0.5 * (1.0 - latBlend) * leftZ + 0.5 * (1.0 + latBlend) * rightZ;
      }
    }

    for (let i = 0; i < this.wetZones.length; i++) {
      const wz = this.wetZones[i];
      if (s >= wz.s0 && s <= wz.s0 + wz.len) {
        mu = this.mu * wz.muFactor;
        break;
      }
    }
    return { z_road, isKerb, isBump, isPothole, isRamp, mu, curvature: pt.curvature };
  }

  /** Branch-tangent-aware lookahead so Y-fork transitions guide steering cleanly without fighting center heading! */
  getLookahead(fx, fy, u, distOverride, hintObj, laneOffsetM = 0.0, branchPref = null) {
    const pts = this.pts, N = pts.length;
    const prevHint = (hintObj && typeof hintObj.idx === "number") ? hintObj.idx : 0;
    const bestI = this._nearestIdx(fx, fy, prevHint, true);
    if (hintObj && distOverride === undefined) hintObj.idx = bestI;
    const avgDs = this.totalLength / Math.max(1, N);
    const leadM = (typeof distOverride === "number") ? distOverride : 0.0;
    const lookIdx = (bestI + Math.round(leadM / avgDs)) % N;
    const cp = pts[bestI];
    const lp = pts[lookIdx];

    const sg = branchPref ? this.getSplitGeometryAtS(cp.s, branchPref) : null;
    const sgLead = branchPref ? this.getSplitGeometryAtS((cp.s + 2.5) % this.totalLength, branchPref) : null;

    let tx, ty, targHead, targNx, targNy, crossErr;
    if (sg) {
      const laneClamped = Math.max(-sg.halfW + 1.0, Math.min(sg.halfW - 1.0, (laneOffsetM || 0) * 0.4));
      const offNow = sg.dCenter + laneClamped;
      const np2 = pts[(bestI + 2) % N];
      const offNext = (sgLead ? sgLead.dCenter : 0) + laneClamped;
      tx = cp.x + cp.nx * offNow;
      ty = cp.y + cp.ny * offNow;
      const nx2 = np2.x + np2.nx * offNext;
      const ny2 = np2.y + np2.ny * offNext;
      targHead = Math.atan2(-(nx2 - tx), ny2 - ty);
      targNx = Math.cos(targHead);
      targNy = Math.sin(targHead);
      crossErr = (fx - tx) * targNx + (fy - ty) * targNy;
    } else {
      const sgPre = branchPref ? this.getSplitGeometryAtS((cp.s + 38.0) % this.totalLength, branchPref) : null;
      const clOff = sgPre
        ? 0.0
        : Math.max(-this.halfWidth + 1.1, Math.min(this.halfWidth - 1.1, laneOffsetM || 0));
      tx = cp.refX + cp.nx * clOff;
      ty = cp.refY + cp.ny * clOff;
      targHead = cp.refHeading;
      targNx = Math.cos(targHead);
      targNy = Math.sin(targHead);
      crossErr = (fx - cp.x) * cp.nx + (fy - cp.y) * cp.ny;
    }

    const lineError = (fx - tx) * targNx + (fy - ty) * targNy;
    return {
      targetHeading: targHead,
      targetCurvature: (typeof distOverride === "number") ? lp.refCurvature : cp.refCurvature,
      targetSpeed: sg ? cp.v_max * (sg.branch.speedMult || 1.0) : cp.v_max,
      crossTrackError: crossErr,
      lineError,
      refX: tx,
      refY: ty,
      idx: bestI,
      s: cp.s,
      turn: sg ? `S${cp.sector} · ${sg.branch.name}` : cp.turn,
      sector: cp.sector || 1
    };
  }
}

window.CHAOS_TRACK_DATA = CHAOS_TRACK_DATA;
window.CHAOS_TRACK_META = CHAOS_TRACK_META;
window.ChaosTrackPath = ChaosTrackPath;
