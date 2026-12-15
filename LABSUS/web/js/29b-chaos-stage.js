"use strict";
/* ============================================================================
 * LABSUS · 29b-chaos-stage.js
 * 😈 魔鬼极限多人娱乐竞速舞台 (CHAOS_STAGE)
 * ----------------------------------------------------------------------------
 * 完整赛事闭环与立体赛道体验：
 *   1. 单圈排位赛（Qualifying 1圈独立计时排定发车位，可一键跳过随机顺位）
 *   2. F1 五盏红灯依次点亮 → 随机延迟熄灭动态弹射发车 (Lights Out)
 *   3. 2.00km 单一魔鬼赛道：FSC 6桩11m绕桩 + 移动障碍闸门/干扰车 + 360° 垂直大回环
 *   4. 头车（P1）禁用氮气 + 后车（P2~P6）AI 尾流充能并自主战略喷射氮气加速
 *   5. 正式完赛自动收官结算 + 赛后详细遥测、双车对比与 3 张 Canvas 可视化对比图表
 * ============================================================================ */

const CHAOS_CAMS_CONFIG = {
  behind:  { dx: 0,     dy: -5000, dz: 1650, lookDy: 2400, lookDz: 440, fov: 1.25 },
  cockpit: { dx: 0,     dy: -120,  dz: 680,  lookDy: 2800, lookDz: 340, fov: 1.22 },
  chase:   { dx: 1000,  dy: -6200, dz: 2300, lookDy: 2600, lookDz: 360, fov: 1.32 },
  wheel:   { dx: 1650,  dy: 950,   dz: 380,  lookDy: 450,  lookDz: 240, fov: 1.65 },
  aerial:  { dx: 0,     dy: -9500, dz: 34000, lookDy: 0,   lookDz: 0,   fov: 1.35 }
};

const CHAOS_STAGE = {
  active: false,
  headless: false,
  playing: true,
  autoPilot: true,
  nitroEnabled: true,
  wideMode: false,
  trackId: "devils_gauntlet",
  vehType: "formula",
  playerLivery: "red",
  lapsTotal: 2,
  mu: 1.35,
  timeScale: 1.0,
  camMode: "behind",
  camOrbit: { az: 0, elv: 0, distFactor: 1.0 },
  keys: { w: false, s: false, a: false, d: false, space: false, boost: false },
  lastTime: 0,
  cachedScene: null,
  prevVehType: null,
  path: null,
  cars: [],
  sparks: [],
  simTime: 0,
  phase: "qualifying", // "qualifying" | "qual_result" | "lights" | "racing" | "finished"
  qualOrder: null,
  qualResults: null,
  qualResultTimer: 0,
  qualResultHoldT: 3.8,
  lightsTimer: 0,
  lightsHoldT: 3.1,
  lightsLit: 0,
  lightsOutMsgUntil: 0,
  winnerFinishTime: null,
  resultsShown: false,
  customModalOpen: false,
  customRoster: {
    green:  { enabled: true, vehType: "formula",      launchMode: "", ptPreset: "" },
    red:    { enabled: true, vehType: "drift_v8",     launchMode: "", ptPreset: "" },
    blue:   { enabled: true, vehType: "gt3",          launchMode: "", ptPreset: "" },
    cyan:   { enabled: true, vehType: "lmp_hybrid",   launchMode: "", ptPreset: "" },
    pearl:  { enabled: true, vehType: "trophy_truck", launchMode: "", ptPreset: "" },
    carbon: { enabled: true, vehType: "formula_ev",   launchMode: "", ptPreset: "" }
  },
  bannerMsg: "",
  bannerUntil: 0
};

const CHAOS_LINEUP_PRESETS = {
  allstars: {
    green:  { enabled: true, vehType: "formula",      launchMode: "", ptPreset: "" },
    red:    { enabled: true, vehType: "drift_v8",     launchMode: "", ptPreset: "" },
    blue:   { enabled: true, vehType: "gt3",          launchMode: "", ptPreset: "" },
    cyan:   { enabled: true, vehType: "lmp_hybrid",   launchMode: "", ptPreset: "" },
    pearl:  { enabled: true, vehType: "trophy_truck", launchMode: "", ptPreset: "" },
    carbon: { enabled: true, vehType: "formula_ev",   launchMode: "", ptPreset: "" }
  },
  pt_6styles: {
    green:  { enabled: true, vehType: "gt3", launchMode: "", ptPreset: "THS 功率分流" },
    red:    { enabled: true, vehType: "gt3", launchMode: "", ptPreset: "GT3 V8 RWD 6MT" },
    blue:   { enabled: true, vehType: "gt3", launchMode: "", ptPreset: "P3 混动前驱" },
    cyan:   { enabled: true, vehType: "gt3", launchMode: "", ptPreset: "EV 双电机 AWD-TV" },
    pearl:  { enabled: true, vehType: "gt3", launchMode: "", ptPreset: "串联增程后驱" },
    carbon: { enabled: true, vehType: "gt3", launchMode: "", ptPreset: "FSAE I4 RWD 5MT" }
  },
  ev_vs_v8: {
    green:  { enabled: false, vehType: "formula",     launchMode: "", ptPreset: "" },
    red:    { enabled: true,  vehType: "drift_v8",    launchMode: "drift_burnout", ptPreset: "" },
    blue:   { enabled: true,  vehType: "gt3",         launchMode: "", ptPreset: "" },
    cyan:   { enabled: true,  vehType: "lmp_hybrid",  launchMode: "awd_boost_hole", ptPreset: "" },
    pearl:  { enabled: false, vehType: "baja",        launchMode: "", ptPreset: "" },
    carbon: { enabled: true,  vehType: "formula_ev",  launchMode: "ev_instant_tv", ptPreset: "" }
  },
  offroad_brawl: {
    green:  { enabled: true,  vehType: "baja",         launchMode: "offroad_4l_crawl", ptPreset: "" },
    red:    { enabled: false, vehType: "drift_v8",     launchMode: "", ptPreset: "" },
    blue:   { enabled: true,  vehType: "baja",         launchMode: "offroad_4l_crawl", ptPreset: "" },
    cyan:   { enabled: false, vehType: "lmp_hybrid",   launchMode: "", ptPreset: "" },
    pearl:  { enabled: true,  vehType: "trophy_truck", launchMode: "offroad_4l_crawl", ptPreset: "" },
    carbon: { enabled: true,  vehType: "trophy_truck", launchMode: "offroad_4l_crawl", ptPreset: "" }
  },
  drift_vs_gt3: {
    green:  { enabled: false, vehType: "formula",    launchMode: "", ptPreset: "" },
    red:    { enabled: true,  vehType: "drift_v8",   launchMode: "drift_burnout", ptPreset: "" },
    blue:   { enabled: true,  vehType: "gt3",        launchMode: "f1_clutch_launch", ptPreset: "" },
    cyan:   { enabled: false, vehType: "lmp_hybrid", launchMode: "", ptPreset: "" },
    pearl:  { enabled: false, vehType: "baja",       launchMode: "", ptPreset: "" },
    carbon: { enabled: false, vehType: "formula_ev", launchMode: "", ptPreset: "" }
  }
};

function _chaosActiveOrder(baseOrder) {
  const full = Array.isArray(baseOrder) && baseOrder.length
    ? baseOrder.slice()
    : ((typeof LIVERY_MODES !== "undefined" && LIVERY_MODES.ORDER)
      ? LIVERY_MODES.ORDER.slice() : ["green", "red", "blue", "cyan", "pearl", "carbon"]);
  if (CHAOS_STAGE.vehType !== "custom") return full;
  let picked = full.filter(id => !CHAOS_STAGE.customRoster[id] || CHAOS_STAGE.customRoster[id].enabled !== false);
  if (picked.length < 2) {
    picked = full.slice(0, 2);
    picked.forEach(id => {
      if (CHAOS_STAGE.customRoster[id]) CHAOS_STAGE.customRoster[id].enabled = true;
    });
  }
  return picked;
}

function _chaosMatMul3(A, B) {
  return [
    A[0]*B[0] + A[1]*B[3] + A[2]*B[6], A[0]*B[1] + A[1]*B[4] + A[2]*B[7], A[0]*B[2] + A[1]*B[5] + A[2]*B[8],
    A[3]*B[0] + A[4]*B[3] + A[5]*B[6], A[3]*B[1] + A[4]*B[4] + A[5]*B[7], A[3]*B[2] + A[4]*B[5] + A[5]*B[8],
    A[6]*B[0] + A[7]*B[3] + A[8]*B[6], A[6]*B[1] + A[7]*B[4] + A[8]*B[7], A[6]*B[2] + A[7]*B[5] + A[8]*B[8]
  ];
}

function _chaosPrepareCarConfig(livId, defaultLaneD) {
  const slotOverride = (CHAOS_STAGE.vehType === "custom" && CHAOS_STAGE.customRoster)
    ? CHAOS_STAGE.customRoster[livId] : null;
  const cfgPack = (typeof LIVERY_MODES !== "undefined" && LIVERY_MODES.buildVehicleConfig)
    ? LIVERY_MODES.buildVehicleConfig(CHAOS_STAGE.vehType, livId, slotOverride)
    : { S: JSON.parse(JSON.stringify(VEHICLE_PRESETS[(slotOverride && slotOverride.vehType) || CHAOS_STAGE.vehType] || VEHICLE_PRESETS.formula)), profile: { id: livId, name: livId, shortTag: livId, hex: "#58a6ff", lanePref: defaultLaneD } };
  const S_cfg = cfgPack.S;
  const actualVehType = cfgPack.actualVehType || S_cfg.vehicleType || CHAOS_STAGE.vehType;
  S_cfg.launchActive = true;
  if (!S_cfg.show) {
    S_cfg.show = { frame_main: 1, frame_front: 1, frame_side: 1, frame_rear: 1, powertrain: 1, wheel: 1, steer: 1, steer_rack: 1, steer_col: 1, steer_wheel: 1, rocker: 1, elastic: 1, arb: 1, mirror: 1, caliper: 1, disc_vent: 1, halfshaft: 1 };
  }
  if (!S_cfg.launchMode && typeof VEHICLE_CLASSES !== "undefined") {
    S_cfg.launchMode = VEHICLE_CLASSES.getMeta(actualVehType).launchMode;
  }
  return { livId, slotOverride, cfgPack, S_cfg, actualVehType };
}

function _chaosSpawnCarObj(livId, idx, path, startPt, startS, startD, startSpeed) {
  const prep = _chaosPrepareCarConfig(livId, startD);
  const cfgPack = prep.cfgPack, S_cfg = prep.S_cfg, actualVehType = prep.actualVehType;
  const eng = new VehicleDynamics15DOF(S_cfg, (typeof SIM !== "undefined" ? SIM : {}), 4.0);
  const startX = startPt.x + startPt.nx * startD;
  const startY = startPt.y + startPt.ny * startD;
  const reF = eng.ReF || 0.255, reR = eng.ReR || 0.255;
  Object.assign(eng.state, {
    X: startX, Y: startY, Z: 0,
    phi: 0, theta: 0, psi: startPt.heading,
    u: startSpeed, v: 0, w: 0, p: 0, q: 0, r: 0,
    omega: { FL: startSpeed / reF, FR: startSpeed / reF, RL: startSpeed / reR, RR: startSpeed / reR }
  });
  /* 2026-11-26（方案 A）：共享几何 + 本车专属 v_max 剖面（按 cfgKey 缓存）。 */
  const carPath = (path && typeof path.forCar === "function") ? path.forCar(S_cfg) : path;
  const pilot = new UniversalAutoPilot(S_cfg);
  pilot.setPath(carPath);
  pilot.eng = eng;
  pilot.active = true;
  pilot.kLat = 2.9;
  pilot._hintObj = { idx };
  pilot.laneOffsetM = startD;
  pilot.branchPref = null;

  const dispName = cfgPack.mixedTag
    ? `${(cfgPack.profile.name || livId).split(" · ")[0]} · ${cfgPack.mixedTag.split(" · ")[1] || actualVehType}`
    : (cfgPack.profile.name || livId);

  return {
    id: livId,
    actualVehType,
    mixedTag: cfgPack.mixedTag || null,
    name: dispName,
    shortTag: cfgPack.profile.shortTag || livId,
    hex: cfgPack.profile.hex || "#58a6ff",
    accentHex: cfgPack.profile.accentHex || "#facc15",
    baseLane: cfgPack.profile.lanePref !== undefined ? cfgPack.profile.lanePref : startD,
    S_cfg,
    eng,
    pilot,
    path: carPath,
    isPlayer: (livId === CHAOS_STAGE.playerLivery),
    wheelSpin: { FL: 0, FR: 0, RL: 0, RR: 0 },
    lastCtrl: { steer: 0, throttle: 0, brake: 0 },
    lastTel: eng.telemetry,
    s: startS,
    d: startD,
    lastS: startS,
    lap: 0,
    progress: startS - path.totalLength,
    crossedStart: false,
    gridRank: 1,
    rank: 1,
    qualRank: 1,
    qualDelayT: 0,
    qualState: "done",
    qualWarmT: 0,
    qualDist: 0,
    qualTime: null,
    qualFinished: false,
    nitro: 100.0,
    boosting: false,
    aiBoostLatch: false,
    boostActiveTime: 0,
    drafting: false,
    wasAirborne: false,
    curAirT: 0,
    curAirMaxZ: 0,
    airborneCount: 0,
    totalAirTime: 0,
    maxAirHeightM: 0,
    peakLandG: 0,
    bottomOuts: 0,
    inLoop: null,
    loopArcPos: 0,
    loopCount: 0,
    peakWorldZM: 0,
    lastWorldZ: 0,
    coneHits: 0,
    conePenaltySec: 0,
    obstacleHits: 0,
    obsCooldown: 0,
    slalomPhase: 1,
    slalomPhaseLockUntil: -1,
    currentBranchLabel: "主干赛道",
    bestLap: null,
    lastLap: null,
    lapStartT: 0,
    finishedRace: false,
    finishTime: null,
    maxSpeedKmh: 0,
    sumSpeedKmh: 0,
    speedSamples: 0,
    maxAyG: 0,
    stallT: 0,
    trace: [],
    _lastTraceT: -1
  };
}

function _chaosInitQualifying() {
  const path = CHAOS_STAGE.path;
  if (!path) return [];
  const order = _chaosActiveOrder();
  if (order.length && !order.includes(CHAOS_STAGE.playerLivery)) {
    CHAOS_STAGE.playerLivery = order[0];
  }
  const N = path.pts.length;
  const startIdx = Math.max(0, N - 3);
  const startPt = path.pts[startIdx];
  const cars = [];
  // Real Motorsport Staggered Qualifying: all active cars dispatch strictly from START / FINISH at 15s intervals!
  for (let i = 0; i < order.length; i++) {
    const livId = order[i];
    const isFirst = (i === 0);
    const holdLane = isFirst ? 0.0 : ((i % 2 === 1 ? -1 : 1) * 3.4);
    const car = _chaosSpawnCarObj(livId, startIdx, path, startPt, startPt.s, holdLane, isFirst ? 5.0 : 0.0);
    car.qualDelayT = i * 15.0;
    car.qualState = isFirst ? "running" : "waiting";
    car.qualRank = i + 1;
    car.rank = i + 1;
    cars.push(car);
  }
  return cars;
}

function _chaosInitGrid(orderArr) {
  const path = CHAOS_STAGE.path;
  if (!path) return [];
  const order = (orderArr && orderArr.length >= 2)
    ? orderArr.slice()
    : _chaosActiveOrder();
  if (order.length && !order.includes(CHAOS_STAGE.playerLivery)) {
    CHAOS_STAGE.playerLivery = order[0];
  }
  const L = path.totalLength;
  const cars = [];
  const gridSlots = [
    { ds: -2,  d: -2.0 },
    { ds: -6,  d: +2.0 },
    { ds: -10, d: -2.0 },
    { ds: -14, d: +2.0 },
    { ds: -18, d: -2.0 },
    { ds: -22, d: +2.0 }
  ];
  for (let i = 0; i < order.length; i++) {
    const livId = order[i];
    const slot = gridSlots[i] || { ds: -4 * i, d: 0 };
    const refIdx = path._nearestIdx(path.pts[0].x, path.pts[0].y, 0, false);
    const ptIdx = ((refIdx + Math.round(slot.ds / (L / path.pts.length))) % path.pts.length + path.pts.length) % path.pts.length;
    const pt = path.pts[ptIdx];
    const car = _chaosSpawnCarObj(livId, ptIdx, path, pt, pt.s, slot.d, 0.0);
    car.gridRank = i + 1;
    car.rank = i + 1;
    // Preserve qualifying time if coming from qualifying
    const prevQ = CHAOS_STAGE.qualResults && CHAOS_STAGE.qualResults.find(q => q.id === livId);
    if (prevQ) car.qualTime = prevQ.qualTime;
    cars.push(car);
  }
  return cars;
}

function _chaosHideResults() {
  CHAOS_STAGE.resultsShown = false;
  if (typeof document !== "undefined") {
    const ov = document.getElementById("chaosResultsOverlay");
    if (ov) ov.classList.remove("show");
    const btn = document.getElementById("chaosReportBtn");
    if (btn) btn.classList.remove("ready");
  }
}

function chaosStartQualifying() {
  CHAOS_STAGE.simTime = 0;
  CHAOS_STAGE.sparks = [];
  CHAOS_STAGE.phase = "qualifying";
  CHAOS_STAGE.playing = true;
  CHAOS_STAGE.qualOrder = null;
  CHAOS_STAGE.qualResults = null;
  CHAOS_STAGE.winnerFinishTime = null;
  CHAOS_STAGE.lightsTimer = 0;
  CHAOS_STAGE.lightsLit = 0;
  _chaosHideResults();
  CHAOS_STAGE.path = new ChaosTrackPath(CHAOS_STAGE.trackId, CHAOS_STAGE.mu);
  if (typeof CHAOS_STAGE.path.resetCones === "function") CHAOS_STAGE.path.resetCones();
  CHAOS_STAGE.cars = _chaosInitQualifying();
  if (!CHAOS_STAGE.headless && typeof buildScenePRO === "function") {
    try { CHAOS_STAGE.cachedScene = buildScenePRO(); } catch (e) {}
  }
  CHAOS_STAGE.bannerMsg = `⏱ ${CHAOS_STAGE.path.meta.shortName} 单圈排位赛开始！决定五灯发车位（可随时点跳过排位随机发车）`;
  CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 4200;
  if (!CHAOS_STAGE.headless) syncChaosUI();
}

function chaosStartGridLaunch(opts = {}) {
  CHAOS_STAGE.simTime = 0;
  CHAOS_STAGE.sparks = [];
  CHAOS_STAGE.phase = "lights";
  CHAOS_STAGE.playing = true;
  CHAOS_STAGE.winnerFinishTime = null;
  CHAOS_STAGE.lightsTimer = 0;
  CHAOS_STAGE.lightsLit = 0;
  CHAOS_STAGE.lightsOutMsgUntil = 0;
  // Total wait after Light 5 turns on (~0.55*4 + 0.15 = 2.35s + 0.45..1.25s hold!)
  const randHold = (opts && typeof opts.fixedHold === "number") ? opts.fixedHold : (2.75 + Math.random() * 0.85);
  CHAOS_STAGE.lightsHoldT = randHold;
  _chaosHideResults();
  if (!CHAOS_STAGE.path) CHAOS_STAGE.path = new ChaosTrackPath(CHAOS_STAGE.trackId, CHAOS_STAGE.mu);
  if (typeof CHAOS_STAGE.path.resetCones === "function") CHAOS_STAGE.path.resetCones();

  let order;
  if (opts && Array.isArray(opts.order) && opts.order.length >= 2) {
    order = _chaosActiveOrder(opts.order);
  } else {
    const base = _chaosActiveOrder();
    for (let i = base.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = base[i]; base[i] = base[j]; base[j] = tmp;
    }
    order = base;
    CHAOS_STAGE.qualOrder = order.slice();
    CHAOS_STAGE.qualResults = null;
  }
  CHAOS_STAGE.cars = _chaosInitGrid(order);
  if (!CHAOS_STAGE.headless && typeof buildScenePRO === "function") {
    try { CHAOS_STAGE.cachedScene = buildScenePRO(); } catch (e) {}
  }
  CHAOS_STAGE.bannerMsg = (opts && opts.banner) || (opts && opts.order ? "🔴 五盏红灯依次点亮，准备排位正赛发车！" : "🎲 已跳过排位随机排定发车位 · 🔴 五灯准备起步！");
  CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 3200;
  if (!CHAOS_STAGE.headless) syncChaosUI();
}

let _chaosPrepToken = 0;

/**
 * Pre-measure active cars' `CAR_CAPABILITY` envelopes concurrently via `LABSUS_WORKERS`
 * and populate `path._profileCache` so subsequent spawn completes without blocking UI.
 */
async function chaosWarmCapabilities(order, path) {
  if (!path || typeof path.forCar !== "function") return 0;
  const pool = (typeof LABSUS_WORKERS !== "undefined" && LABSUS_WORKERS) ? LABSUS_WORKERS : null;
  if (!pool || typeof pool.measureCapabilitiesParallel !== "function") return 0;
  const gS = (typeof S !== "undefined" && S) ? S : null;
  const activeOrder = Array.isArray(order) && order.length ? order : _chaosActiveOrder();
  const uncached = [];
  for (const livId of activeOrder) {
    const prep = _chaosPrepareCarConfig(livId, 0);
    const cfg = prep.S_cfg;
    if ((gS && gS.carEnvelope === false) || cfg.carEnvelope === false) continue;
    let cKey = "";
    try {
      cKey = (typeof CAR_CAPABILITY !== "undefined" && typeof CAR_CAPABILITY._cfgKey === "function")
        ? (CAR_CAPABILITY._cfgKey(cfg) + "|car") : "";
    } catch (e) { cKey = ""; }
    if (cKey && path._profileCache && path._profileCache.has(cKey)) continue;
    uncached.push(cfg);
  }
  if (!uncached.length) return 0;
  const results = await pool.measureCapabilitiesParallel(uncached, { quick: true });
  for (let i = 0; i < uncached.length; i++) {
    const item = results && results[i];
    if (item && item.cap) path.forCar(uncached[i], { cap: item.cap });
  }
  return uncached.length;
}

async function chaosStartQualifyingParallel() {
  const token = ++_chaosPrepToken;
  if (CHAOS_STAGE.headless || typeof LABSUS_WORKERS === "undefined" || !LABSUS_WORKERS) {
    chaosStartQualifying();
    return;
  }
  CHAOS_STAGE.playing = false;
  CHAOS_STAGE.phase = "qualifying";
  CHAOS_STAGE.path = new ChaosTrackPath(CHAOS_STAGE.trackId, CHAOS_STAGE.mu);
  CHAOS_STAGE.bannerMsg = "⚡ 多核 Web Workers 并行标定 6 车极限能力包络...";
  CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 6000;
  syncChaosUI();
  try {
    await chaosWarmCapabilities(_chaosActiveOrder(), CHAOS_STAGE.path);
  } catch (e) { /* fall through to sync fallback */ }
  if (token !== _chaosPrepToken || !CHAOS_STAGE.active) return;
  chaosStartQualifying();
}

async function chaosStartGridLaunchParallel(opts = {}) {
  const token = ++_chaosPrepToken;
  if (CHAOS_STAGE.headless || typeof LABSUS_WORKERS === "undefined" || !LABSUS_WORKERS) {
    chaosStartGridLaunch(opts);
    return;
  }
  CHAOS_STAGE.playing = false;
  if (!CHAOS_STAGE.path) CHAOS_STAGE.path = new ChaosTrackPath(CHAOS_STAGE.trackId, CHAOS_STAGE.mu);
  CHAOS_STAGE.bannerMsg = "⚡ 多核 Web Workers 并行标定 6 车极限能力包络...";
  CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 6000;
  syncChaosUI();
  try {
    await chaosWarmCapabilities(_chaosActiveOrder(opts && opts.order), CHAOS_STAGE.path);
  } catch (e) { /* fall through to sync fallback */ }
  if (token !== _chaosPrepToken || !CHAOS_STAGE.active) return;
  chaosStartGridLaunch(opts);
}

function chaosBuildRace() {
  chaosStartQualifying();
}

function _chaosEmitSparks(x, y, zM, count, col) {
  if (CHAOS_STAGE.headless) return;
  for (let i = 0; i < count; i++) {
    if (CHAOS_STAGE.sparks.length > 160) CHAOS_STAGE.sparks.shift();
    CHAOS_STAGE.sparks.push({
      x: x + (Math.random() - 0.5) * 0.7,
      y: y + (Math.random() - 0.5) * 0.7,
      z: Math.max(0.03, zM + 0.06),
      vx: (Math.random() - 0.5) * 5.0,
      vy: (Math.random() - 0.5) * 5.0,
      vz: 1.5 + Math.random() * 4.5,
      life: 0.35 + Math.random() * 0.35,
      col: col || "#fbbf24"
    });
  }
}

function _chaosPlayerCar() {
  return CHAOS_STAGE.cars.find(c => c.id === CHAOS_STAGE.playerLivery) || CHAOS_STAGE.cars[0] || null;
}

function _chaosUpdateCarLoopAndPos(car, path, dt) {
  const st = car.eng.state;
  const L = path.totalLength;
  const N = path.pts.length;
  const avgDs = L / Math.max(1, N);

  if (!car.inLoop && path.loop360s && path.loop360s.length) {
    for (let li = 0; li < path.loop360s.length; li++) {
      const lp = path.loop360s[li];
      if (car.s >= lp.s0 && car.s < lp.s1 - 4.0) {
        car.inLoop = lp;
        car.loopArcPos = Math.max(0, ((car.s - lp.s0) / Math.max(1, lp.s1 - lp.s0)) * lp.arcLen);
        car.loopCount++;
        break;
      }
    }
  }

  if (car.inLoop) {
    const lp = car.inLoop;
    car.loopArcPos += Math.max(4.0, st.u) * dt;
    const uLoop = car.loopArcPos / Math.max(1, lp.arcLen);
    if (uLoop >= 1.0) {
      // Exit loop cleanly back onto track right after lp.s1!
      const exitS = lp.s1 + 0.8;
      const eIdx = Math.min(N - 1, Math.round(exitS / avgDs));
      const ePt = path.pts[eIdx];
      const clampD = Math.max(-path.halfWidth + 0.8, Math.min(path.halfWidth - 0.8, car.d));
      st.X = ePt.x + ePt.nx * clampD;
      st.Y = ePt.y + ePt.ny * clampD;
      st.psi = ePt.heading;
      car.pilot._hintObj.idx = eIdx;
      car.s = ePt.s;
      car.d = clampD;
      car.inLoop = null;
      car.loopArcPos = 0;
    } else {
      const sVirt = lp.s0 + uLoop * (lp.s1 - lp.s0);
      const vIdx = Math.min(N - 1, Math.round(sVirt / avgDs));
      const vPt = path.pts[vIdx];
      // Sync planar XY cleanly onto unfolded chord + lateral lane so getLookahead guides laterally
      const clampD = Math.max(-path.halfWidth + 0.9, Math.min(path.halfWidth - 0.9, car.d));
      st.X = vPt.x + vPt.nx * clampD;
      st.Y = vPt.y + vPt.ny * clampD;
      car.pilot._hintObj.idx = vIdx;
      car.s = sVirt;
      car.d = clampD;
    }
  }
}

function _chaosFinalizeRace() {
  if (CHAOS_STAGE.phase === "finished") return;
  const path = CHAOS_STAGE.path;
  const L = path ? path.totalLength : 1700;
  const totalDistGoal = CHAOS_STAGE.lapsTotal * L;
  for (let i = 0; i < CHAOS_STAGE.cars.length; i++) {
    const c = CHAOS_STAGE.cars[i];
    if (!c.finishedRace) {
      const rem = Math.max(0, totalDistGoal - Math.max(0, c.progress));
      c.finishTime = CHAOS_STAGE.simTime + rem / Math.max(12.0, c.eng.state.u || 18.0);
      c.finishedRace = true;
    }
  }
  const ranked = CHAOS_STAGE.cars.slice().sort((a, b) => _chaosEffectiveFinishTime(a) - _chaosEffectiveFinishTime(b));
  for (let r = 0; r < ranked.length; r++) ranked[r].rank = r + 1;
  CHAOS_STAGE.phase = "finished";
  CHAOS_STAGE.playing = false;
  CHAOS_STAGE.bannerMsg = `🏁 比赛正式结束！冠军: ${ranked[0].name.split(" · ")[0]} (${_chaosEffectiveFinishTime(ranked[0]).toFixed(2)}s)`;
  CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 6000;
  if (!CHAOS_STAGE.headless && typeof LABSUS_AUDIO !== "undefined") {
    LABSUS_AUDIO.silence();
    LABSUS_AUDIO.playFinishChime();
  }
  if (!CHAOS_STAGE.headless) {
    syncChaosUI();
    openChaosResultsOverlay();
  }
}

function _chaosEffectiveFinishTime(car) {
  return (car && typeof car.finishTime === "number" ? car.finishTime : 0) + ((car && car.conePenaltySec) || 0);
}

function _chaosUpdateSlalomAndZone(car, cars, carIdx, path, sdNow, L) {
  let activeSlalomZone = null;
  let approachingSlalom = false;
  if (path.slalomZones && path.slalomZones.length) {
    for (let si = 0; si < path.slalomZones.length; si++) {
      const sz = path.slalomZones[si];
      const sStart = (typeof sz.sWeave0 === "number") ? sz.sWeave0 : sz.sGateIn;
      const sEnd = (typeof sz.sWeave1 === "number") ? sz.sWeave1 : sz.sGateOut;
      let dsToStart = sStart - car.s;
      if (dsToStart < -L * 0.5) dsToStart += L;
      if (dsToStart > L * 0.5) dsToStart -= L;
      if (dsToStart >= 0 && dsToStart <= 40.0) {
        approachingSlalom = true;
        if (CHAOS_STAGE.simTime > (car.slalomPhaseLockUntil || -1)) {
          let posCount = 0, negCount = 0;
          for (let j = 0; j < cars.length; j++) {
            if (carIdx === j) continue;
            const o = cars[j];
            if (o.qualState === "waiting" || o.qualState === "done") continue;
            let oDs = o.s - car.s;
            if (oDs < -L * 0.5) oDs += L;
            if (oDs > 0 && oDs < 26.0) {
              if ((o.slalomPhase || 1) > 0) posCount++; else negCount++;
            }
          }
          car.slalomPhase = (posCount > negCount) ? -1 : 1;
          car.slalomPhaseLockUntil = CHAOS_STAGE.simTime + 8.0;
        }
      }
      if (car.s >= sStart - 4.0 && car.s <= sEnd + 4.0) {
        activeSlalomZone = sz;
        break;
      }
    }
  }
  let zoneLabel = "主干赛道";
  if (car.inLoop) zoneLabel = "360°环道";
  else if (activeSlalomZone) zoneLabel = "FSC绕桩区";
  else if (sdNow.pt && sdNow.pt.isSplitWetZone) zoneLabel = "Split-μ陷阱";
  else if (sdNow.pt && sdNow.pt.isRampZone) zoneLabel = "直道飞坡";
  else if (sdNow.pt && (sdNow.pt.isWashboardZone || sdNow.pt.isMogulZone)) zoneLabel = "越野颠簸";
  car.currentBranchLabel = zoneLabel;
  car.pilot.branchPref = car.slalomPhase || 1;
  return { activeSlalomZone, approachingSlalom, zoneLabel };
}

function _chaosHandleCarHazards(car, path, obsStates, rInfo, airAlt, dt) {
  car.obsCooldown = Math.max(0, (car.obsCooldown || 0) - dt);
  if (car.inLoop) return;
  const st = car.eng.state;
  const carW = ((car.P_cfg && car.P_cfg.track_f) ? car.P_cfg.track_f : 1.24) + 0.22;
  const carL = ((car.P_cfg && car.P_cfg.a && car.P_cfg.b) ? (car.P_cfg.a + car.P_cfg.b) : 1.58) + 0.96;

  // 1. FSC Slalom & Boundary Cone OBB knockdown physics
  if (airAlt < 0.45 && path.checkConeCollisions) {
    const hits = path.checkConeCollisions(st.X, st.Y, st.psi, carW, carL);
    if (hits && hits.length) {
      const cPsi = Math.cos(st.psi), sPsi = Math.sin(st.psi);
      for (let h = 0; h < hits.length; h++) {
        const hc = hits[h];
        car.coneHits = (car.coneHits || 0) + 1;
        car.conePenaltySec = (car.conePenaltySec || 0) + (hc.color === "slalom" ? 2.0 : 1.0);
        const lx = (hc.x - st.X) * cPsi + (hc.y - st.Y) * sPsi;
        st.u = Math.max(3.5, st.u * 0.84);
        st.r += (lx >= 0 ? -1 : 1) * 0.28;
        _chaosEmitSparks(hc.x, hc.y, hc.z || 0.2, 4, "#fb923c");
        if (!CHAOS_STAGE.headless && car.isPlayer && typeof LABSUS_AUDIO !== "undefined" && typeof LABSUS_AUDIO.playCollision === "function") {
          LABSUS_AUDIO.playCollision(0.32, 0);
        }
      }
    }
  }

  // 2. Moving obstacle elastic pushback collision + momentum loss (recoverable, never stalls)
  if (!obsStates || !obsStates.length) return;
  const carHW = carW * 0.5;
  const carHL = carL * 0.5;
  for (let o = 0; o < obsStates.length; o++) {
    const ob = obsStates[o];
    if (airAlt >= (ob.heightM || 1.15)) continue;
    const dx = st.X - ob.x;
    const dy = st.Y - ob.y;
    const maxR = ob.halfL + ob.halfW + 3.0;
    if (Math.abs(dx) > maxR || Math.abs(dy) > maxR) continue;
    const localLat = dx * ob.nx + dy * ob.ny;
    const localLon = -dx * ob.ny + dy * ob.nx;
    const limW = ob.halfW + carHW;
    const limL = ob.halfL + carHL;
    if (Math.abs(localLat) >= limW || Math.abs(localLon) >= limL) continue;

    const penLat = limW - Math.abs(localLat);
    const penLon = limL - Math.abs(localLon);
    const sLat = localLat >= 0 ? 1 : -1;
    const sLon = localLon >= 0 ? 1 : -1;
    if (penLat <= penLon) {
      const push = (penLat + 0.08) * sLat;
      st.X += ob.nx * push;
      st.Y += ob.ny * push;
      st.v *= 0.45;
    } else {
      const push = (penLon + 0.10) * sLon;
      st.X += (-ob.ny) * push;
      st.Y += ob.nx * push;
    }
    if (car.obsCooldown <= 0) {
      car.obstacleHits = (car.obstacleHits || 0) + 1;
      car.obsCooldown = 0.90;
      st.u = Math.max(3.8, st.u * 0.62);
      st.r += sLat * 0.85;
      _chaosEmitSparks(st.X, st.Y, rInfo.z_road || 0.05, 8, "#facc15");
      if (!CHAOS_STAGE.headless && car.isPlayer) {
        if (typeof LABSUS_AUDIO !== "undefined" && typeof LABSUS_AUDIO.playCollision === "function") {
          LABSUS_AUDIO.playCollision(0.75, 0);
        }
        CHAOS_STAGE.bannerMsg = `🧱 ${car.name.split(" · ")[0]} 碰撞 ${ob.label || "移动障碍"}！车速损失！`;
        CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 2000;
      }
    }
  }
}

function chaosStepSimulation(dt) {
  if (!CHAOS_STAGE.path || !CHAOS_STAGE.cars || !CHAOS_STAGE.cars.length) return null;
  if (CHAOS_STAGE.phase === "finished") return { cars: CHAOS_STAGE.cars, ranked: CHAOS_STAGE.cars, player: _chaosPlayerCar() };

  const path = CHAOS_STAGE.path;
  const cars = CHAOS_STAGE.cars;
  const L = path.totalLength;
  const isManual = (CHAOS_STAGE.keys.w || CHAOS_STAGE.keys.s || CHAOS_STAGE.keys.a || CHAOS_STAGE.keys.d || CHAOS_STAGE.keys.space);

  // ── PHASE 0A: Qualifying Podium Showcase Before 5-Red-Lights Launch ────
  if (CHAOS_STAGE.phase === "qual_result") {
    CHAOS_STAGE.qualResultTimer += dt;
    if (CHAOS_STAGE.qualResultTimer >= (CHAOS_STAGE.headless ? 0 : CHAOS_STAGE.qualResultHoldT)) {
      const p1 = CHAOS_STAGE.qualResults && CHAOS_STAGE.qualResults[0];
      chaosStartGridLaunch({
        order: CHAOS_STAGE.qualOrder,
        banner: `🏆 排位赛结束！杆位: ${p1 ? p1.name.split(" · ")[0] : "P1"} (${p1 ? p1.qualTime.toFixed(2) : "--"}s) → 🔴 五灯准备发车！`
      });
    }
    return { cars, ranked: cars, player: _chaosPlayerCar() };
  }

  // ── PHASE 0B: F1 5-Red-Lights Countdown Hold ───────────────────────────
  if (CHAOS_STAGE.phase === "lights") {
    CHAOS_STAGE.lightsTimer += dt;
    const tL = CHAOS_STAGE.lightsTimer;
    if (tL < CHAOS_STAGE.lightsHoldT) {
      const prevLit = CHAOS_STAGE.lightsLit;
      CHAOS_STAGE.lightsLit = Math.min(5, Math.max(0, Math.floor((tL - 0.15) / 0.50) + 1));
      if (!CHAOS_STAGE.headless && CHAOS_STAGE.lightsLit > prevLit && typeof LABSUS_AUDIO !== "undefined") {
        LABSUS_AUDIO.playRedLightBeep(CHAOS_STAGE.lightsLit);
      }
      // Hold cars on grid idle while pre-revving by each car's Launch Mode
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        car.isPlayer = (car.id === CHAOS_STAGE.playerLivery);
        car.boosting = false;
        const lm = (typeof VEHICLE_CLASSES !== "undefined") ? VEHICLE_CLASSES.getLaunchMode(car.S_cfg.launchMode) : null;
        const revThr = lm ? Math.max(0, Math.min(0.92, lm.launchRpmFrac || 0)) : 0.18;
        car.eng.state.u = 0;
        car.eng.state.v = 0;
        car.eng.state.r = 0;
        car.lastCtrl = { steer: 0, throttle: revThr, brake: 1.0 };
        car.eng.step(car.lastCtrl, { grade: 0, path, mu: CHAOS_STAGE.mu, bumpNoise: 0 }, dt);
        car.eng.state.u = 0;
        car.eng.state.v = 0;
        car.eng.state.r = 0;
        car.lastTel = car.eng.telemetry || {};
      }
      return { cars, ranked: cars, player: _chaosPlayerCar() };
    }
    // LIGHTS OUT AND AWAY WE GO!
    CHAOS_STAGE.lightsLit = 0;
    CHAOS_STAGE.phase = "racing";
    if (!CHAOS_STAGE.headless && typeof LABSUS_AUDIO !== "undefined") {
      LABSUS_AUDIO.playLightsOut();
    }
    CHAOS_STAGE.simTime = 0;
    CHAOS_STAGE.lightsOutMsgUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 2200;
    CHAOS_STAGE.bannerMsg = "🟢 五灯熄灭！GO!! 六车同台弹射发车！";
    CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 2600;
    for (let i = 0; i < cars.length; i++) {
      cars[i].eng._launchElapsed = 0;
      cars[i].eng.state.u = 2.8; // Crisp clutch launch bite off grid
    }
  }

  const isQual = (CHAOS_STAGE.phase === "qualifying");
  const obsStates = path.getObstacleStates ? path.getObstacleStates(CHAOS_STAGE.simTime) : [];

  // ── STEP ALL 6 CARS (15-DOF Closed-Loop) ───────────────────────────────
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    car.isPlayer = (car.id === CHAOS_STAGE.playerLivery);
    const st = car.eng.state;
    const prevS = car.s;

    // 0. Qualifying 15s Staggered Release & Post-Lap Park Management
    if (isQual) {
      if (car.qualState === "waiting") {
        if (CHAOS_STAGE.simTime < car.qualDelayT) {
          st.u = 0; st.v = 0; st.r = 0;
          car.lastCtrl = { steer: 0, throttle: 0, brake: 1 };
          car.lastTel = car.eng.telemetry || {};
          continue;
        }
        // Release this qualifier cleanly from START / FINISH launch gate!
        const Np = path.pts.length;
        const relIdx = Math.max(0, Np - 3);
        const relPt = path.pts[relIdx];
        Object.assign(st, {
          X: relPt.x, Y: relPt.y, Z: 0,
          phi: 0, theta: 0, psi: relPt.heading,
          u: 6.0, v: 0, w: 0, p: 0, q: 0, r: 0
        });
        car.pilot._hintObj.idx = relIdx;
        car.pilot.setPath(car.path || path);
        car.pilot.laneOffsetM = 0.0;
        car.s = relPt.s; car.d = 0.0;
        car.crossedStart = false;
        car.qualDist = 0;
        car.qualState = "running";
        if (!CHAOS_STAGE.headless) {
          CHAOS_STAGE.bannerMsg = `⏱ ${car.name.split(" · ")[0]} 起点发车进入排位测速圈 (${i + 1}/${cars.length})！`;
          CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 2200;
          if (typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.playQualChime();
        }
      } else if (car.qualState === "done") {
        st.u = 0; st.v = 0; st.r = 0;
        continue;
      }
    }

    // 1. FSC Slalom Alternating Phase & Active Segment Telemetry Label
    const sdNow = path.worldToTrackSD(st.X, st.Y, car.pilot._hintObj.idx);
    const slalomInfo = _chaosUpdateSlalomAndZone(car, cars, i, path, sdNow, L);

    // 2. Overtaking Lane, Slipstream Draft & TTC Rival Table (optimal zero-offset line during solo Qualifying & slalom)
    const inSlalomZone = !!(slalomInfo.activeSlalomZone || slalomInfo.approachingSlalom);
    let desiredLane = (isQual || inSlalomZone) ? 0.0 : car.baseLane;
    let draftFound = false;
    let closeRivalAhead = false;
    const rivals = [];
    if (!isQual) {
      for (let j = 0; j < cars.length; j++) {
        if (i === j) continue;
        const other = cars[j];
        if (other.inLoop) continue;
        let ds = other.s - car.s;
        if (ds < -L * 0.5) ds += L;
        if (ds > L * 0.5) ds -= L;
        if (ds > 1.0 && ds < 34.0) {
          rivals.push({ ds, d: other.d, u: other.eng.state.u, halfW: 0.92 });
        }
        if (!inSlalomZone && ds > 2.2 && ds < 22.0) {
          const dd = other.d - car.d;
          if (Math.abs(dd) < 1.85) {
            if (ds < 16.0) draftFound = true;
            closeRivalAhead = true;
            if (other.eng.state.u < st.u + 2.8) {
              desiredLane = (other.d >= 0) ? Math.max(-2.6, other.d - 2.4) : Math.min(2.6, other.d + 2.4);
            }
          }
        }
      }
    }
    const laneSlew = inSlalomZone ? 6.0 : 3.0;
    car.pilot.laneOffsetM += (desiredLane - car.pilot.laneOffsetM) * Math.min(1.0, dt * laneSlew);
    car.drafting = draftFound;

    let ctrl = { steer: 0, throttle: 0, brake: 0, draftCdScale: draftFound ? 0.85 : 1.0, boostMult: 1.0 };
    if (!isQual && car.isPlayer && isManual) {
      CHAOS_STAGE.autoPilot = false;
      car.pilot.active = false;
      if (CHAOS_STAGE.keys.a) ctrl.steer -= 19;
      if (CHAOS_STAGE.keys.d) ctrl.steer += 19;
      if (CHAOS_STAGE.keys.w) ctrl.throttle = 1.0;
      if (CHAOS_STAGE.keys.s || CHAOS_STAGE.keys.space) ctrl.brake = 1.0;
    } else {
      car.pilot.active = true;
      const dCtrl = car.pilot.drive(st, dt, { simTime: CHAOS_STAGE.simTime, rivals });
      ctrl.steer = dCtrl.steer;
      ctrl.throttle = dCtrl.throttle;
      ctrl.brake = dCtrl.brake;
    }

    // 3. Nitro Rules: P1 Leader NEVER allowed to boost! P2~P6 AI autonomously bursts & player can boost!
    const absCurv = Math.abs((sdNow.pt && (sdNow.pt.refCurvature || sdNow.pt.curvature)) || 0);
    const betaAbs = (st.u > 4.0) ? Math.abs(Math.atan2(st.v || 0, st.u) * 180 / Math.PI) : 0;
    const isLeader = (!isQual && car.rank === 1);
    const inRampOrLoopRun = !!(sdNow.pt && (sdNow.pt.isRampZone || sdNow.pt.isLoopZone || (sdNow.pt.loopRef !== null)));
    const inSlalomOrAvoid = !!(inSlalomZone || (car.pilot._avoidDistS < 34.0) || Math.abs(car.pilot._avoidDelta || 0) > 0.65);

    let wantBoost = false;
    if (!isQual && !isLeader && CHAOS_STAGE.nitroEnabled) {
      if (car.isPlayer && isManual) {
        wantBoost = CHAOS_STAGE.keys.boost;
      } else {
        // Autonomous AI Nitro strategy for P2..P6 with hysteresis latch (never fires inside slalom or obstacle pinch)
        const cleanAttack = (!car.wasAirborne && !inSlalomOrAvoid && ctrl.brake < 0.12 && ctrl.throttle > 0.72 && Math.abs(ctrl.steer) < 7.5 && betaAbs < 9.5);
        if (!cleanAttack || car.nitro < 8.0) {
          car.aiBoostLatch = false;
        } else if (car.nitro >= 28.0 && (inRampOrLoopRun || absCurv < 0.025 || draftFound || closeRivalAhead || (car.isPlayer && CHAOS_STAGE.keys.boost))) {
          car.aiBoostLatch = true;
        }
        wantBoost = car.aiBoostLatch || (car.isPlayer && CHAOS_STAGE.keys.boost && !isLeader);
      }
    } else {
      car.aiBoostLatch = false;
    }

    if (wantBoost && car.nitro > 2.0 && ctrl.brake < 0.2 && !isLeader) {
      car.boosting = true;
      car.nitro = Math.max(0, car.nitro - dt * 28.0);
      car.boostActiveTime += dt;
      ctrl.boostMult = 1.24;
      ctrl.throttle = Math.max(ctrl.throttle, 0.96);
    } else {
      car.boosting = false;
      const regen = 2.6 + (draftFound ? 9.5 : 0) + (car.wasAirborne ? 14.0 : 0) + (ctrl.brake > 0.25 ? 8.0 : 0);
      car.nitro = Math.min(100.0, car.nitro + dt * regen);
    }

    // Extra safety throttle pin inside 360° vertical loop so AI maintains centripetal apex grip
    let loopEnv = null;
    if (car.inLoop) {
      const lp = car.inLoop;
      const uLoop = Math.max(0, Math.min(1, car.loopArcPos / Math.max(1, lp.arcLen)));
      const alpha = 2.0 * Math.PI * uLoop;
      const centG = (st.u * st.u) / (9.81 * lp.R);
      const edgeEase = uLoop < 0.08 ? (0.5 - 0.5 * Math.cos(Math.PI * (uLoop / 0.08)))
        : (uLoop > 0.92 ? (0.5 - 0.5 * Math.cos(Math.PI * ((1 - uLoop) / 0.08))) : 1.0);
      const normalG = Math.max(-0.5, Math.min(6.2, Math.cos(alpha) + edgeEase * centG));
      loopEnv = { grade: alpha, normalG, uLoop };
      ctrl.throttle = Math.max(ctrl.throttle, 0.92);
      ctrl.brake = 0;
    }

    // Electronic stability trim if sideslip exceeds 16 deg after landing/contact
    if (betaAbs > 16.0 && !car.wasAirborne) {
      st.v *= 0.88;
      st.r *= 0.85;
      ctrl.throttle *= 0.65;
    }

    car.eng.step(ctrl, {
      grade: loopEnv ? loopEnv.grade : 0,
      normalG: loopEnv ? loopEnv.normalG : undefined,
      path,
      mu: CHAOS_STAGE.mu,
      bumpNoise: 0
    }, dt);

    const sdAfter = path.worldToTrackSD(st.X, st.Y, car.pilot._hintObj.idx);
    car.pilot._hintObj.idx = sdAfter.idx;
    car.s = sdAfter.s;
    car.d = sdAfter.d;
    _chaosUpdateCarLoopAndPos(car, path, dt);
    car.lastCtrl = ctrl;
    car.lastTel = car.eng.telemetry || {};

    // Compute world 3D height for telemetry charts & airtime tracking
    const pos3D = path.projectTrack3D(car.s, car.d, st.Z + 0.11);
    car.lastWorldZ = pos3D ? pos3D.z : (st.Z + 0.11);
    if (car.lastWorldZ > car.peakWorldZM) car.peakWorldZM = car.lastWorldZ;

    // 4. Qualifying Progress vs Official Race Lap Counting
    if (isQual) {
      if (!car.crossedStart && prevS > L * 0.85 && car.s < L * 0.25) {
        car.crossedStart = true;
        car.lapStartT = CHAOS_STAGE.simTime;
        car.qualDist = car.s;
      } else if (car.crossedStart && !car.qualFinished) {
        let dsStep = car.s - prevS;
        if (dsStep < -L * 0.5) dsStep += L;
        if (dsStep > L * 0.5) dsStep -= L;
        car.qualDist += Math.max(0, dsStep);
        if (car.qualDist >= L) {
          car.qualFinished = true;
          car.qualState = "done";
          car.qualTime = Math.max(12.0, CHAOS_STAGE.simTime - car.lapStartT) + (car.conePenaltySec || 0);
        }
      }
      car.progress = car.qualDist;
    } else {
      if (!car.crossedStart && prevS > L * 0.85 && car.s < L * 0.20) {
        car.crossedStart = true;
        car.lap = 1;
        car.lapStartT = CHAOS_STAGE.simTime;
      } else if (car.crossedStart && prevS > L * 0.85 && car.s < L * 0.15) {
        const lapT = CHAOS_STAGE.simTime - car.lapStartT;
        if (lapT > 12.0) {
          car.lastLap = lapT;
          if (car.bestLap === null || lapT < car.bestLap) car.bestLap = lapT;
          car.lapStartT = CHAOS_STAGE.simTime;
          car.lap++;
          if (car.lap > CHAOS_STAGE.lapsTotal && !car.finishedRace) {
            car.finishedRace = true;
            car.finishTime = CHAOS_STAGE.simTime;
            if (CHAOS_STAGE.winnerFinishTime === null) {
              CHAOS_STAGE.winnerFinishTime = CHAOS_STAGE.simTime;
              CHAOS_STAGE.bannerMsg = `🏁 ${car.name.split(" · ")[0]} 率先冲线！用时 ${_chaosEffectiveFinishTime(car).toFixed(2)}s`;
              CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 3600;
            }
          }
        }
      }
      car.progress = car.crossedStart ? ((car.lap - 1) * L + car.s) : (car.s - L);
    }

    // 5. Airborne / Bottom-Out / Cones / Moving Obstacles / Wall Guardrail & Telemetry Sampling
    const fz = car.lastTel.Fz || {};
    const fzTot = Math.max(0, fz.FL || 0) + Math.max(0, fz.FR || 0) + Math.max(0, fz.RL || 0) + Math.max(0, fz.RR || 0);
    const isAir = !car.inLoop && (fzTot < 0.08 * (car.eng.m * 9.81) || ((car.lastTel.airborneWheels || 0) >= 3));
    const rInfo = path.getRoadElevation(st.X, st.Y);
    const airAlt = car.inLoop ? 0 : Math.max(0, (st.Z + 0.11) - (rInfo.z_road || 0));

    _chaosHandleCarHazards(car, path, obsStates, rInfo, airAlt, dt);

    if (isAir) {
      if (!car.wasAirborne) { car.wasAirborne = true; car.curAirT = 0; car.curAirMaxZ = airAlt; }
      car.curAirT += dt; car.totalAirTime += dt;
      if (airAlt > car.curAirMaxZ) car.curAirMaxZ = airAlt;
      if (airAlt > car.maxAirHeightM) car.maxAirHeightM = airAlt;
    } else if (car.wasAirborne) {
      car.wasAirborne = false;
      if (car.curAirT >= 0.12) {
        car.airborneCount++;
        const landG = Math.abs(car.lastTel.az || 0);
        if (landG > car.peakLandG) car.peakLandG = landG;
        if (landG > 2.0) _chaosEmitSparks(st.X, st.Y, rInfo.z_road || 0, 10, car.accentHex);
        if (!CHAOS_STAGE.headless && car.isPlayer && typeof LABSUS_AUDIO !== "undefined") {
          LABSUS_AUDIO.playLandingImpact(landG, car.lastTel.bottomOutWheels || 0, landG > 2.0);
        }
        if (!isQual && car.isPlayer && !CHAOS_STAGE.headless) {
          CHAOS_STAGE.bannerMsg = `🚀 ${car.name.split(" · ")[0]} 飞跃滞空 ${car.curAirT.toFixed(2)}s · 离地 ${car.curAirMaxZ.toFixed(2)}m！`;
          CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 2400;
        }
      }
    }
    if ((car.lastTel.bottomOutWheels || 0) > 0) {
      car.bottomOuts += car.lastTel.bottomOutWheels;
      if (Math.random() < 0.30) _chaosEmitSparks(st.X, st.Y, rInfo.z_road || 0, 2, "#f97316");
      if (!CHAOS_STAGE.headless && car.isPlayer && typeof LABSUS_AUDIO !== "undefined") {
        LABSUS_AUDIO.playBottomOut(0.5);
      }
    }

    // Track boundary guardrail measured relative to centerline
    const bLim = path.halfWidth + 1.8;
    if (Math.abs(car.d) > bLim && sdAfter.pt) {
      const sign = Math.sign(car.d);
      const excess = Math.abs(car.d) - bLim;
      st.X -= sdAfter.pt.nx * sign * excess;
      st.Y -= sdAfter.pt.ny * sign * excess;
      st.v *= 0.65; st.u *= 0.94;
    }

    // Anti-stall recovery guard (keeps slow collisions or off-line drops from permanently halting Qualifying/Race!)
    if (!car.inLoop && Math.abs(st.u) < 2.2 && CHAOS_STAGE.simTime > 1.5 && ctrl.throttle > 0.15) {
      car.stallT += dt;
      if (car.stallT > 2.2 && sdAfter.pt) {
        st.X = sdAfter.pt.x; st.Y = sdAfter.pt.y;
        st.Z = Math.max(0.05, rInfo.z_road || 0);
        st.psi = sdAfter.pt.heading;
        st.u = 10.5; st.v = 0; st.w = 0; st.p = 0; st.q = 0; st.r = 0;
        car.stallT = 0;
      }
    } else {
      car.stallT = 0;
    }

    if (!CHAOS_STAGE.headless && st.omega) {
      const sDt = Math.max(0, Math.min(0.033, dt));
      for (const k of ["FL", "FR", "RL", "RR"]) car.wheelSpin[k] += (isFinite(st.omega[k]) ? st.omega[k] : (st.u / 0.255)) * sDt;
    }

    if (!isQual && car.crossedStart) {
      const spdKmh = st.u * 3.6;
      const ayAbs = Math.abs(car.lastTel.ay || 0);
      if (spdKmh > car.maxSpeedKmh) car.maxSpeedKmh = spdKmh;
      if (ayAbs > car.maxAyG) car.maxAyG = ayAbs;
      car.sumSpeedKmh += spdKmh;
      car.speedSamples++;
      if (!car.finishedRace && CHAOS_STAGE.simTime - car._lastTraceT >= 0.25) {
        car._lastTraceT = CHAOS_STAGE.simTime;
        car.trace.push({
          t: CHAOS_STAGE.simTime,
          pct: Math.max(0, Math.min(100, (car.progress / (CHAOS_STAGE.lapsTotal * L)) * 100)),
          lapPct: (car.s / L) * 100,
          speedKmh: spdKmh,
          zM: car.lastWorldZ,
          ayG: ayAbs,
          nitro: car.nitro,
          air: isAir ? 1 : 0,
          inLoop: !!car.inLoop,
          branch: slalomInfo.zoneLabel
        });
      }
    }
  }

  if (path.updateCones) path.updateCones(dt, cars);

  // ── 2. Wheel-to-Wheel Elastic Contact (separate airborne/ground cars cleanly!) ──
  if (!isQual) {
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        if (cars[i].inLoop || cars[j].inLoop) continue;
        const a = cars[i].eng.state, b = cars[j].eng.state;
        const za = cars[i].lastWorldZ || 0, zb = cars[j].lastWorldZ || 0;
        if (Math.abs(za - zb) > 1.2) continue;
        const dx = b.X - a.X, dy = b.Y - a.Y;
        const dist = Math.hypot(dx, dy);
        if (dist > 1e-4 && dist < 1.85) {
          const push = (1.85 - dist) * 0.5;
          const nx = dx / dist, ny = dy / dist;
          a.X -= nx * push; a.Y -= ny * push;
          b.X += nx * push; b.Y += ny * push;
          const avgU = 0.5 * (a.u + b.u);
          a.u = a.u * 0.96 + avgU * 0.04;
          b.u = b.u * 0.96 + avgU * 0.04;
          _chaosEmitSparks(0.5 * (a.X + b.X), 0.5 * (a.Y + b.Y), Math.max(za, zb) * 0.5, 2, "#fde047");
          if (!CHAOS_STAGE.headless && typeof LABSUS_AUDIO !== "undefined") {
            const involvPlayer = (cars[i].isPlayer || cars[j].isPlayer);
            const pCarNow = _chaosPlayerCar();
            const dToCam = pCarNow ? Math.hypot(0.5 * (a.X + b.X) - pCarNow.eng.state.X, 0.5 * (a.Y + b.Y) - pCarNow.eng.state.Y) : 99;
            if (involvPlayer || dToCam < 24.0) {
              const relSpd = Math.abs(a.u - b.u);
              const atten = involvPlayer ? 1.0 : Math.max(0.2, 1.0 - dToCam / 24.0);
              LABSUS_AUDIO.playCollision(Math.min(1.0, (0.38 + relSpd * 0.08) * atten), 0);
            }
          }
        }
      }
    }
  }

  // ── 3. Rankings & Phase Transitions ────────────────────────────────────
  let ranked;
  if (isQual) {
    ranked = cars.slice().sort((a, b) => {
      if (a.qualFinished && b.qualFinished) return a.qualTime - b.qualTime;
      if (a.qualFinished) return -1;
      if (b.qualFinished) return 1;
      if (a.qualState === "running" && b.qualState !== "running") return -1;
      if (b.qualState === "running" && a.qualState !== "running") return 1;
      if (a.qualState === "running" && b.qualState === "running") return b.qualDist - a.qualDist;
      return a.qualDelayT - b.qualDelayT;
    });
    for (let r = 0; r < ranked.length; r++) {
      ranked[r].qualRank = r + 1;
      ranked[r].rank = r + 1;
    }
    if (cars.every(c => c.qualFinished)) {
      CHAOS_STAGE.qualResults = ranked.map(c => ({ id: c.id, name: c.name, hex: c.hex, qualTime: c.qualTime }));
      CHAOS_STAGE.qualOrder = ranked.map(c => c.id);
      if (CHAOS_STAGE.headless) {
        const p1 = ranked[0];
        chaosStartGridLaunch({
          order: CHAOS_STAGE.qualOrder,
          banner: `🏆 排位赛结束！杆位: ${p1.name.split(" · ")[0]} (${p1.qualTime.toFixed(2)}s) → 🔴 五灯准备发车！`
        });
      } else {
        CHAOS_STAGE.phase = "qual_result";
        CHAOS_STAGE.qualResultTimer = 0;
        syncChaosUI();
      }
      return { cars: CHAOS_STAGE.cars, ranked: CHAOS_STAGE.cars, player: _chaosPlayerCar(), qualJustFinished: true };
    }
  } else {
    ranked = cars.slice().sort((a, b) => {
      if (a.finishedRace && b.finishedRace) return a.finishTime - b.finishTime;
      if (a.finishedRace) return -1;
      if (b.finishedRace) return 1;
      return b.progress - a.progress;
    });
    for (let r = 0; r < ranked.length; r++) ranked[r].rank = r + 1;
    // Immediately extinguish nitro when a car takes over P1 (Leader NEVER runs with active nitro!)
    if (ranked[0]) {
      ranked[0].boosting = false;
      ranked[0].aiBoostLatch = false;
    }

    // Official Finish Guard: once all 6 finish OR 8s grace elapsed after winner crosses finish line -> Finish & Report!
    const allDone = cars.every(c => c.finishedRace);
    const graceOver = (CHAOS_STAGE.winnerFinishTime !== null && CHAOS_STAGE.simTime >= CHAOS_STAGE.winnerFinishTime + 8.0);
    if (allDone || graceOver) {
      _chaosFinalizeRace();
    }
  }

  // 4. Advance sparks particles
  for (let i = CHAOS_STAGE.sparks.length - 1; i >= 0; i--) {
    const sp = CHAOS_STAGE.sparks[i];
    sp.life -= dt;
    if (sp.life <= 0) { CHAOS_STAGE.sparks.splice(i, 1); continue; }
    sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.z = Math.max(0.01, sp.z + sp.vz * dt);
    sp.vz -= 12.0 * dt;
  }

  CHAOS_STAGE.simTime += dt;
  const pCar = _chaosPlayerCar();
  if (!CHAOS_STAGE.headless && pCar && pCar.lastTel && pCar.lastTel.tr) {
    const pSteer = (pCar.eng && isFinite(pCar.eng.steerActual)) ? pCar.eng.steerActual : ((pCar.lastCtrl && pCar.lastCtrl.steer) || 0);
    STAGE_SHARED.syncVehicleMesh(pCar.lastTel, pSteer, {
      targetS: pCar.S_cfg,
      rackScale: 1.15, swScale: (pCar.actualVehType === "formula" || pCar.actualVehType === "formula_ev") ? 6.5 : 8.5,
      alwaysMirror: true, limF: pCar.S_cfg.limF, limR: pCar.S_cfg.limR
    });
    window._tireSpinAngles = Object.assign({}, pCar.wheelSpin);
  }
  return { cars, ranked, player: pCar };
}

/* ============================================================================
 * 3D 立体赛道渲染器（多车 WebGL 深度排序同台 + 分叉桥 + 360°环道 + 五灯发车架）
 * ============================================================================ */
function _chaosCar3DPose(car, path) {
  const st = car.eng.state;
  const localZ = st.Z; // meters relative to surface
  if (car.inLoop) {
    const p3 = path.projectTrack3D(car.s, car.d, 0, null);
    const carZ = STAGE_SHARED.getCarBaseZ(st) / 1000.0;
    const cen3 = path.projectTrack3D(car.s, car.d, carZ, null);
    // Construct orthonormal surface triad (B3 right, T3 fwd, N3 normal) composed with local theta/phi!
    const Rsurf = [
      p3.B3[0], p3.T3[0], p3.N3[0],
      p3.B3[1], p3.T3[1], p3.N3[1],
      p3.B3[2], p3.T3[2], p3.N3[2]
    ];
    const localRot = STAGE_SHARED.computeRotationMatrix({ theta: st.theta, phi: st.phi, psi: 0 });
    return {
      posMm: [cen3.x * 1000, cen3.y * 1000, cen3.z * 1000],
      groundMm: [p3.x * 1000, p3.y * 1000, p3.z * 1000],
      R: _chaosMatMul3(Rsurf, localRot),
      N3: p3.N3,
      T3: p3.T3
    };
  }
  const rInf = path.getRoadElevation(st.X, st.Y);
  const p3 = path.projectTrack3D(car.s, car.d, 0);
  const groundZ_mm = Math.max(p3.z, rInf.z_road || 0) * 1000 + 4;
  const carZ_mm = (STAGE_SHARED.getCarBaseZ(st) + p3.z * 1000);
  return {
    posMm: [st.X * 1000, st.Y * 1000, carZ_mm],
    groundMm: [st.X * 1000, st.Y * 1000, groundZ_mm],
    R: STAGE_SHARED.computeRotationMatrix(st),
    N3: [0, 0, 1],
    T3: [-Math.sin(st.psi || 0), Math.cos(st.psi || 0), 0]
  };
}

function _chaosDraw3DCones(ctx, path, fX_mm, fY_mm, E_x, E_y, E_z, fw, fovDist, projFast) {
  if (!path.cones || !path.cones.length) return;
  const colMap = { slalom: "#f97316", orange_big: "#f43f5e", blue: "#38bdf8", yellow: "#facc15" };
  const list = [];
  for (let i = 0; i < path.cones.length; i++) {
    const c = path.cones[i];
    const t = c.hit ? (c.hitTimer || 0) : 0;
    const wx = (c.x + (c.hit ? (c.flyVx || 0) * t : 0)) * 1000;
    const wy = (c.y + (c.hit ? (c.flyVy || 0) * t : 0)) * 1000;
    const wz = Math.max(0, (c.z || 0) + (c.hit ? ((c.flyVz || 3.2) * t - 4.9 * t * t) : 0)) * 1000;
    if ((wx - fX_mm) ** 2 + (wy - fY_mm) ** 2 > 130000 ** 2) continue;
    const zc = (wx - E_x) * fw[0] + (wy - E_y) * fw[1] + (wz - E_z) * fw[2];
    if (zc < 150) continue;
    list.push({ c, wx, wy, wz, zc });
  }
  list.sort((a, b) => b.zc - a.zc);
  for (let i = 0; i < list.length; i++) {
    const { c, wx, wy, wz, zc } = list[i];
    const hMm = (c.color === "orange_big" ? 500 : (c.color === "slalom" ? 400 : 320));
    const rMm = (c.color === "orange_big" ? 185 : 145);
    const pB = projFast(wx, wy, wz);
    const pT = projFast(wx, wy, wz + hMm);
    if (!pB || !pT) continue;
    const rPx = Math.max(2.0, Math.min(18, rMm * fovDist / zc));
    ctx.fillStyle = colMap[c.color] || "#f97316";
    ctx.beginPath();
    ctx.moveTo(pB[0] - rPx, pB[1]);
    ctx.lineTo(pT[0], pT[1]);
    ctx.lineTo(pB[0] + rPx, pB[1]);
    ctx.closePath();
    ctx.fill();
    // White reflective band across middle of slalom/big cones
    if (c.color === "slalom" || c.color === "orange_big") {
      const mxL = pB[0] - rPx * 0.55 + (pT[0] - (pB[0] - rPx * 0.55)) * 0.35;
      const mxR = pB[0] + rPx * 0.55 + (pT[0] - (pB[0] + rPx * 0.55)) * 0.35;
      const my = pB[1] + (pT[1] - pB[1]) * 0.45;
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = Math.max(1.2, rPx * 0.28);
      ctx.beginPath(); ctx.moveTo(mxL, my); ctx.lineTo(mxR, my); ctx.stroke();
    }
  }
}

function _chaosDraw3DObstacles(ctx, obsStates, fX_mm, fY_mm, E_x, E_y, E_z, fw, projFast) {
  if (!obsStates || !obsStates.length) return;
  for (let i = 0; i < obsStates.length; i++) {
    const ob = obsStates[i];
    const cx = ob.x * 1000, cy = ob.y * 1000;
    if ((cx - fX_mm) ** 2 + (cy - fY_mm) ** 2 > 165000 ** 2) continue;
    const zc = (cx - E_x) * fw[0] + (cy - E_y) * fw[1] + (500 - E_z) * fw[2];
    if (zc < 200) continue;
    const hwMm = (ob.halfW || 1.0) * 1000, hlMm = (ob.halfL || 0.8) * 1000;
    const hMm = (ob.heightM || 1.15) * 1000;
    const nx = ob.nx, ny = ob.ny, tx = -ob.ny, ty = ob.nx;
    const bPts = [
      projFast(cx - nx * hwMm - tx * hlMm, cy - ny * hwMm - ty * hlMm, 0),
      projFast(cx + nx * hwMm - tx * hlMm, cy + ny * hwMm - ty * hlMm, 0),
      projFast(cx + nx * hwMm + tx * hlMm, cy + ny * hwMm + ty * hlMm, 0),
      projFast(cx - nx * hwMm + tx * hlMm, cy - ny * hwMm + ty * hlMm, 0)
    ];
    const tPts = [
      projFast(cx - nx * hwMm - tx * hlMm, cy - ny * hwMm - ty * hlMm, hMm),
      projFast(cx + nx * hwMm - tx * hlMm, cy + ny * hwMm - ty * hlMm, hMm),
      projFast(cx + nx * hwMm + tx * hlMm, cy + ny * hwMm + ty * hlMm, hMm),
      projFast(cx - nx * hwMm + tx * hlMm, cy - ny * hwMm + ty * hlMm, hMm)
    ];
    if (bPts.some(p => !p) || tPts.some(p => !p)) continue;

    const isGate = ob.kind === "transverse_gate";
    const bodyCol = isGate ? "rgba(245, 158, 11, 0.88)" : "rgba(239, 68, 68, 0.90)";
    const rimCol = isGate ? "#fde047" : "#fca5a5";
    for (let f = 0; f < 4; f++) {
      const fn = (f + 1) % 4;
      ctx.beginPath();
      ctx.moveTo(bPts[f][0], bPts[f][1]); ctx.lineTo(bPts[fn][0], bPts[fn][1]);
      ctx.lineTo(tPts[fn][0], tPts[fn][1]); ctx.lineTo(tPts[f][0], tPts[f][1]);
      ctx.closePath();
      ctx.fillStyle = (f % 2 === 0) ? bodyCol : "rgba(15, 23, 42, 0.88)";
      ctx.fill();
      ctx.strokeStyle = rimCol; ctx.lineWidth = 1.6; ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(tPts[0][0], tPts[0][1]); ctx.lineTo(tPts[1][0], tPts[1][1]);
    ctx.lineTo(tPts[2][0], tPts[2][1]); ctx.lineTo(tPts[3][0], tPts[3][1]);
    ctx.closePath();
    ctx.fillStyle = isGate ? "rgba(250, 204, 21, 0.92)" : "rgba(248, 113, 113, 0.92)";
    ctx.fill(); ctx.stroke();

    const pLbl = projFast(cx, cy, hMm + 360);
    if (pLbl) {
      ctx.fillStyle = rimCol; ctx.font = "bold 10px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(isGate ? "🚧 闸门" : "🚚 干扰车", pLbl[0], pLbl[1]);
      ctx.textAlign = "left";
    }
  }
}

function renderChaosScene() {
  const cv = document.getElementById("chaosCanvas");
  if (!cv || !CHAOS_STAGE.path || !CHAOS_STAGE.cars.length) return;
  const ctx = cv.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const parent = cv.parentElement;
  const cw = Math.max(320, Math.round(cv.clientWidth || (parent ? parent.clientWidth : 960)));
  const ch = Math.max(360, Math.round(cv.clientHeight || (parent ? parent.clientHeight : 640)));
  const targetW = Math.round(cw * dpr), targetH = Math.round(ch * dpr);
  if (cv.width !== targetW || cv.height !== targetH) {
    cv.width = targetW;
    cv.height = targetH;
  }
  const w = targetW / dpr, h = targetH / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Cyber Arena Sky Backdrop
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#0b1021");
  sky.addColorStop(0.32, "#24193a");
  sky.addColorStop(0.47, "#582c4d");
  sky.addColorStop(0.49, "#1c222d");
  sky.addColorStop(1, "#10151d");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Determine Camera Focus Car (in Qualifying, follow active track runner when player is waiting/finished!)
  let camFocusCar = (CHAOS_STAGE.camMode === "chase")
    ? (CHAOS_STAGE.cars.find(c => c.rank === 1) || _chaosPlayerCar())
    : _chaosPlayerCar();
  if (CHAOS_STAGE.phase === "qualifying" && camFocusCar && camFocusCar.qualState !== "running") {
    camFocusCar = CHAOS_STAGE.cars.find(c => c.qualState === "running") || camFocusCar;
  }
  const focusPose = _chaosCar3DPose(camFocusCar, CHAOS_STAGE.path);
  const fst = camFocusCar.eng.state;
  const camCfg = CHAOS_CAMS_CONFIG[CHAOS_STAGE.camMode] || CHAOS_CAMS_CONFIG.behind;
  const { dx: cam_dx, dy: cam_dy, dz: cam_dz } = STAGE_SHARED.computeOrbitOffset(camCfg, CHAOS_STAGE.camOrbit);

  const fX_mm = focusPose.posMm[0], fY_mm = focusPose.posMm[1], fZ_mm = focusPose.posMm[2];
  const orbitFadeLook = Math.max(0, Math.cos(CHAOS_STAGE.camOrbit.az || 0));
  const effLookDy = (CHAOS_STAGE.camMode === "cockpit") ? camCfg.lookDy : (camCfg.lookDy * orbitFadeLook);
  let E_x, E_y, E_z, look_x, look_y, look_z, camUp = [0, 0, 1];
  if (CHAOS_STAGE.camMode === "aerial") {
    E_x = fX_mm + cam_dx; E_y = fY_mm + cam_dy; E_z = Math.max(10000, cam_dz);
    look_x = fX_mm; look_y = fY_mm; look_z = fZ_mm;
  } else if (camFocusCar.inLoop) {
    // 3D Loop-aligned smooth chase camera so rider sees the upside-down inversion cleanly!
    const T = focusPose.T3, N = focusPose.N3;
    const Rvec = [T[1]*N[2] - T[2]*N[1], T[2]*N[0] - T[0]*N[2], T[0]*N[1] - T[1]*N[0]];
    E_x = fX_mm + T[0] * cam_dy + Rvec[0] * cam_dx + N[0] * cam_dz;
    E_y = fY_mm + T[1] * cam_dy + Rvec[1] * cam_dx + N[1] * cam_dz;
    E_z = fZ_mm + T[2] * cam_dy + Rvec[2] * cam_dx + N[2] * cam_dz;
    look_x = fX_mm + T[0] * effLookDy + N[0] * (camCfg.lookDz || 340);
    look_y = fY_mm + T[1] * effLookDy + N[1] * (camCfg.lookDz || 340);
    look_z = fZ_mm + T[2] * effLookDy + N[2] * (camCfg.lookDz || 340);
    camUp = N;
  } else {
    const cY = Math.cos(fst.psi || 0), sY = Math.sin(fst.psi || 0);
    E_x = fX_mm + (-sY * cam_dy + cY * cam_dx);
    E_y = fY_mm + (cY * cam_dy + sY * cam_dx);
    E_z = Math.max(220, fZ_mm + cam_dz - 260);
    look_x = fX_mm + (-sY * effLookDy);
    look_y = fY_mm + (cY * effLookDy);
    look_z = fZ_mm + (camCfg.lookDz || 340) - 240;
  }

  const fovDist = Math.min(w, h) * (camCfg.fov || 1.25);
  const { fw, rt, up, projFast } = STAGE_SHARED.createProjector(
    [E_x, E_y, E_z], [look_x, look_y, look_z], camUp, w, h, fovDist, 90
  );

  // 2. Render Main Ribbon + FSC Slalom Corridor + Split-μ Half-Wet Patches + Vertical 360° Loops!
  const path = CHAOS_STAGE.path;
  const pts = path.pts, N = pts.length;
  const hwMm = path.halfWidth * 1000;
  const step = 2;
  const quads3d = [];

  const pushStripQuads = (p3A, p3B, hwA, hwB, fillCol, edgeCol, kerbAlt, drawPillars, splitLowSide) => {
    const cxMm = 0.5 * (p3A.x + p3B.x) * 1000, cyMm = 0.5 * (p3A.y + p3B.y) * 1000, czMm = 0.5 * (p3A.z + p3B.z) * 1000;
    const d2 = (cxMm - fX_mm) ** 2 + (cyMm - fY_mm) ** 2 + (czMm - fZ_mm) ** 2;
    if (d2 > 175000 ** 2) return;
    const zc = (cxMm - E_x) * fw[0] + (cyMm - E_y) * fw[1] + (czMm - E_z) * fw[2];
    if (zc < -8000) return;
    quads3d.push({ p3A, p3B, hwA, hwB, zc, fillCol, edgeCol, kerbAlt, drawPillars, splitLowSide });
  };

  for (let i = 0; i < N; i += step) {
    const a = pts[i], b = pts[(i + step) % N];
    if (a.isLoopZone || b.isLoopZone) continue; // Rendered via smooth 48-seg 360° ring loop below!
    if ((a.x * 1000 - fX_mm) ** 2 + (a.y * 1000 - fY_mm) ** 2 > 180000 ** 2) continue;
    const zA = a.zRoad || 0, zB = b.zRoad || 0;
    const fill = a.isRampZone ? (((i / step) % 2 === 0) ? "rgba(234, 88, 12, 0.88)" : "rgba(245, 158, 11, 0.88)")
      : (a.isSlalom ? (((i / step) % 2 === 0) ? "rgba(32, 38, 52, 0.94)" : "rgba(44, 52, 70, 0.94)")
      : (a.isWetZone ? "rgba(30, 75, 130, 0.88)"
      : (a.isRoughZone ? (((i / step) % 2 === 0) ? "rgba(72, 62, 54, 0.90)" : "rgba(44, 48, 56, 0.90)")
      : (((i / step) % 2 === 0) ? "rgba(24, 29, 38, 0.92)" : "rgba(30, 36, 46, 0.92)"))));
    const edgeCol = a.isSlalom
      ? (((i / step) % 2 === 0) ? "#f97316" : "#38bdf8")
      : (((i / step) % 2 === 0) ? "#ef4444" : "#f8fafc");
    pushStripQuads(
      { x: a.x, y: a.y, z: zA, B3: [a.nx, a.ny, 0] },
      { x: b.x, y: b.y, z: zB, B3: [b.nx, b.ny, 0] },
      hwMm, hwMm, fill, edgeCol, i % 4 === 0, false, a.isSplitWetZone ? (a.splitWetLowSide || null) : null
    );
  }

  // Dense 48-segment 3D Vertical 360° Loop Ring Mesh!
  if (path.loop360s) {
    for (let li = 0; li < path.loop360s.length; li++) {
      const lp = path.loop360s[li];
      const segN = 48;
      for (let k = 0; k < segN; k++) {
        const sA = lp.s0 + (k / segN) * (lp.s1 - lp.s0);
        const sB = lp.s0 + ((k + 1) / segN) * (lp.s1 - lp.s0);
        const pA = path.projectTrack3D(sA, 0, 0, null);
        const pB = path.projectTrack3D(sB, 0, 0, null);
        pushStripQuads(
          pA, pB, 4200, 4200,
          (k % 2 === 0) ? "rgba(236, 72, 153, 0.72)" : "rgba(56, 189, 248, 0.72)",
          (k % 2 === 0) ? "#22d3ee" : "#f472b6", true, (k % 12 === 0 && pA.z > 2.0), null
        );
      }
    }
  }

  quads3d.sort((u, v) => v.zc - u.zc);
  for (let k = 0; k < quads3d.length; k++) {
    const q = quads3d[k];
    const axMm = q.p3A.x * 1000, ayMm = q.p3A.y * 1000, azMm = q.p3A.z * 1000;
    const bxMm = q.p3B.x * 1000, byMm = q.p3B.y * 1000, bzMm = q.p3B.z * 1000;
    const pAL = projFast(axMm - q.p3A.B3[0] * q.hwA, ayMm - q.p3A.B3[1] * q.hwA, azMm);
    const pAR = projFast(axMm + q.p3A.B3[0] * q.hwA, ayMm + q.p3A.B3[1] * q.hwA, azMm);
    const pBL = projFast(bxMm - q.p3B.B3[0] * q.hwB, byMm - q.p3B.B3[1] * q.hwB, bzMm);
    const pBR = projFast(bxMm + q.p3B.B3[0] * q.hwB, byMm + q.p3B.B3[1] * q.hwB, bzMm);
    if (!pAL || !pAR || !pBL || !pBR) continue;

    if (q.drawPillars) {
      const gL = projFast(axMm - q.p3A.B3[0] * q.hwA * 0.8, ayMm - q.p3A.B3[1] * q.hwA * 0.8, 0);
      const gR = projFast(axMm + q.p3A.B3[0] * q.hwA * 0.8, ayMm + q.p3A.B3[1] * q.hwA * 0.8, 0);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
      ctx.lineWidth = 3.0;
      if (gL) { ctx.beginPath(); ctx.moveTo(pAL[0], pAL[1]); ctx.lineTo(gL[0], gL[1]); ctx.stroke(); }
      if (gR) { ctx.beginPath(); ctx.moveTo(pAR[0], pAR[1]); ctx.lineTo(gR[0], gR[1]); ctx.stroke(); }
    }

    ctx.beginPath();
    ctx.moveTo(pAL[0], pAL[1]); ctx.lineTo(pAR[0], pAR[1]);
    ctx.lineTo(pBR[0], pBR[1]); ctx.lineTo(pBL[0], pBL[1]);
    ctx.closePath();
    ctx.fillStyle = q.fillCol;
    ctx.fill();

    if (q.splitLowSide) {
      const pAC = projFast(axMm, ayMm, azMm), pBC = projFast(bxMm, byMm, bzMm);
      if (pAC && pBC) {
        ctx.beginPath();
        if (q.splitLowSide === "L") {
          ctx.moveTo(pAL[0], pAL[1]); ctx.lineTo(pAC[0], pAC[1]);
          ctx.lineTo(pBC[0], pBC[1]); ctx.lineTo(pBL[0], pBL[1]);
        } else {
          ctx.moveTo(pAC[0], pAC[1]); ctx.lineTo(pAR[0], pAR[1]);
          ctx.lineTo(pBR[0], pBR[1]); ctx.lineTo(pBC[0], pBC[1]);
        }
        ctx.closePath();
        ctx.fillStyle = "rgba(14, 165, 233, 0.52)";
        ctx.fill();
      }
    }

    if (q.zc < 90000) {
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = q.edgeCol;
      ctx.beginPath(); ctx.moveTo(pAL[0], pAL[1]); ctx.lineTo(pBL[0], pBL[1]); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pAR[0], pAR[1]); ctx.lineTo(pBR[0], pBR[1]); ctx.stroke();
    }
  }

  // FSC Slalom sinusoidal weave chalk guide line
  if (path.slalomZones && path.slalomZones.length && path._slalomOffsetAt) {
    for (let si = 0; si < path.slalomZones.length; si++) {
      const sz = path.slalomZones[si];
      const s0 = (typeof sz.sWeave0 === "number") ? sz.sWeave0 : sz.sGateIn;
      const s1 = (typeof sz.sWeave1 === "number") ? sz.sWeave1 : sz.sGateOut;
      let prevChalk = null;
      ctx.strokeStyle = "rgba(251, 146, 60, 0.42)";
      ctx.lineWidth = 2.0;
      ctx.setLineDash([6, 6]);
      for (let ss = s0; ss <= s1; ss += 2.0) {
        const sp = path._sampleAtS(ss);
        const dOff = path._slalomOffsetAt(sz, ss, 1);
        const pC = projFast((sp.x + sp.nx * dOff) * 1000, (sp.y + sp.ny * dOff) * 1000, 15);
        if (pC && prevChalk) {
          ctx.beginPath(); ctx.moveTo(prevChalk[0], prevChalk[1]); ctx.lineTo(pC[0], pC[1]); ctx.stroke();
        }
        prevChalk = pC;
      }
      ctx.setLineDash([]);
    }
  }

  // Potholes & Gate Arches (Start/Finish, FSC Slalom, Split-μ, Ramps, 360° Loop)
  for (let i = 0; i < path.potholes.length; i++) {
    const ph = path.potholes[i];
    const pIdx = Math.min(N - 1, Math.round((ph.s0 / path.totalLength) * N));
    const pt = pts[pIdx];
    if (!pt) continue;
    const wx = (pt.x + pt.nx * ph.d0) * 1000, wy = (pt.y + pt.ny * ph.d0) * 1000;
    if ((wx - fX_mm) ** 2 + (wy - fY_mm) ** 2 > 140000 ** 2) continue;
    const pCen = projFast(wx, wy, ph.depth * 1000);
    if (pCen) {
      const rPix = Math.max(4, Math.min(28, 1200 * fovDist / pCen[2]));
      ctx.fillStyle = "rgba(8, 10, 14, 0.92)";
      ctx.strokeStyle = "#f97316"; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(pCen[0], pCen[1], rPix, rPix * 0.45, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }

  const drawArch = (sVal, label, col) => {
    const pIdx = ((Math.round((sVal / path.totalLength) * N) % N) + N) % N;
    const pt = pts[pIdx];
    if (!pt) return;
    const d2 = (pt.x * 1000 - fX_mm) ** 2 + (pt.y * 1000 - fY_mm) ** 2;
    if (d2 > 175000 ** 2) return;
    const bL = projFast((pt.x - pt.nx * path.halfWidth) * 1000, (pt.y - pt.ny * path.halfWidth) * 1000, 0);
    const tL = projFast((pt.x - pt.nx * path.halfWidth) * 1000, (pt.y - pt.ny * path.halfWidth) * 1000, 3400);
    const tR = projFast((pt.x + pt.nx * path.halfWidth) * 1000, (pt.y + pt.ny * path.halfWidth) * 1000, 3400);
    const bR = projFast((pt.x + pt.nx * path.halfWidth) * 1000, (pt.y + pt.ny * path.halfWidth) * 1000, 0);
    if (bL && tL && tR && bR) {
      ctx.strokeStyle = col; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(bL[0], bL[1]); ctx.lineTo(tL[0], tL[1]); ctx.lineTo(tR[0], tR[1]); ctx.lineTo(bR[0], bR[1]); ctx.stroke();
      ctx.fillStyle = col; ctx.font = "bold 12px monospace"; ctx.textAlign = "center";
      ctx.fillText(label, 0.5 * (tL[0] + tR[0]), 0.5 * (tL[1] + tR[1]) - 6);
      ctx.textAlign = "left";
    }
  };
  drawArch(0, "🏁 START / FINISH", "#ffffff");
  for (const r of path.ramps) drawArch(r.s0 + r.len, r.tag, "#38bdf8");
  for (const sz of (path.slalomZones || [])) drawArch(sz.sGateIn, "🐍 FSC 绕桩区", "#fb923c");
  for (const sw of (path.splitWetZones || [])) drawArch(sw.s0, "💧 Split-μ", "#22d3ee");
  for (const lp of (path.loop360s || [])) drawArch(lp.s0, lp.tag, "#f472b6");

  // Render 3D Cones & Deterministic Moving Obstacles before cars
  _chaosDraw3DCones(ctx, path, fX_mm, fY_mm, E_x, E_y, E_z, fw, fovDist, projFast);
  const obsStates = path.getObstacleStates ? path.getObstacleStates(CHAOS_STAGE.simTime) : [];
  _chaosDraw3DObstacles(ctx, obsStates, fX_mm, fY_mm, E_x, E_y, E_z, fw, projFast);

  // 3. Render All 6 Colored Cars Sorted Back-to-Front in 3D World Space
  const glActive = (typeof CAR3D_GL !== "undefined" && CAR3D_GL.isActiveForStage());
  const visibleCars = [];
  for (let i = 0; i < CHAOS_STAGE.cars.length; i++) {
    const car = CHAOS_STAGE.cars[i];
    const pose = _chaosCar3DPose(car, path);
    const zc = (pose.posMm[0] - E_x) * fw[0] + (pose.posMm[1] - E_y) * fw[1] + (pose.posMm[2] - E_z) * fw[2];
    if (zc < 200 || zc > 175000) continue;
    visibleCars.push({ car, pose, zc });
  }
  visibleCars.sort((a, b) => b.zc - a.zc);

  for (let i = 0; i < visibleCars.length; i++) {
    const { car, pose } = visibleCars[i];
    const st = car.eng.state;
    const cSteer = (car.eng && isFinite(car.eng.steerActual)) ? car.eng.steerActual : ((car.lastCtrl && car.lastCtrl.steer) || 0);
    STAGE_SHARED.syncVehicleMesh(car.lastTel, cSteer, {
      targetS: car.S_cfg,
      rackScale: 1.15, swScale: (car.actualVehType === "formula" || car.actualVehType === "formula_ev") ? 6.5 : 8.5,
      alwaysMirror: true, limF: car.S_cfg.limF, limR: car.S_cfg.limR
    });

    const glRendered = glActive && CAR3D_GL.renderStageCar(ctx, {
      w, h, dpr,
      eye: [E_x, E_y, E_z], rt, up, fw, fovDist,
      carCfg: car.S_cfg,
      rack: car.S_cfg.rack,
      swAngle: car.S_cfg.swAngle,
      carPos: pose.posMm,
      R: pose.R,
      yaw: st.psi || 0,
      groundZ: pose.groundMm[2],
      shadowAlpha: car.inLoop ? 0.0 : Math.max(0.18, 0.54 - Math.max(0, (pose.posMm[2] - pose.groundMm[2]) / 3000) * 0.32),
      hideDriver: car.isPlayer && CHAOS_STAGE.camMode === "cockpit",
      brakeIntensity: (car.lastCtrl && car.lastCtrl.brake) || 0,
      telemetry: car.lastTel || null,
      livery: car.id,
      wheelSpin: car.wheelSpin
    });

    if (!glRendered) {
      const pCar = projFast(pose.posMm[0], pose.posMm[1], pose.posMm[2] + 240);
      if (pCar) {
        ctx.fillStyle = car.hex;
        ctx.beginPath(); ctx.arc(pCar[0], pCar[1], 11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2; ctx.stroke();
      }
    }

    if (!(car.isPlayer && CHAOS_STAGE.camMode === "cockpit")) {
      const tagPt = projFast(
        pose.posMm[0] + pose.N3[0] * 1150,
        pose.posMm[1] + pose.N3[1] * 1150,
        pose.posMm[2] + pose.N3[2] * 1150
      );
      if (tagPt) {
        const clsShort = ((CHAOS_STAGE.vehType === "mixed" || CHAOS_STAGE.vehType === "custom") && typeof VEHICLE_CLASSES !== "undefined")
          ? ` [${VEHICLE_CLASSES.getMeta(car.actualVehType).shortName}]` : "";
        const badge = `P${car.rank} ${car.name.split(" · ")[0]}${clsShort}${car.boosting ? " 🔥" : ""}${car.inLoop ? " 🌀" : (car.wasAirborne ? " 🚀" : "")}`;
        ctx.font = "bold 10.5px sans-serif";
        const tw = ctx.measureText(badge).width + 12;
        ctx.fillStyle = car.isPlayer ? "rgba(234, 88, 12, 0.90)" : "rgba(13, 17, 23, 0.78)";
        ctx.strokeStyle = car.hex; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.roundRect(tagPt[0] - tw * 0.5, tagPt[1] - 18, tw, 18, 4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#f8fafc"; ctx.textAlign = "center";
        ctx.fillText(badge, tagPt[0], tagPt[1] - 5);
        ctx.textAlign = "left";
      }
    }
  }

  // 4. Sparks + Live Rank Overlay + Minimap
  for (let i = 0; i < CHAOS_STAGE.sparks.length; i++) {
    const sp = CHAOS_STAGE.sparks[i];
    const pSp = projFast(sp.x * 1000, sp.y * 1000, sp.z * 1000);
    if (pSp) { ctx.fillStyle = sp.col; ctx.fillRect(pSp[0] - 1.5, pSp[1] - 1.5, 3, 3); }
  }

  _renderChaosLeaderboard(ctx, w, h);
  _renderChaosMinimap(ctx, w, h, path);

  // 5. Qualifying Podium Showcase / F1 Five-Red-Lights Overhead Starting Gantry Overlay
  const nowMs = (typeof performance !== "undefined") ? performance.now() : 0;
  if (CHAOS_STAGE.phase === "qual_result" && CHAOS_STAGE.qualResults) {
    _renderChaosQualResultCard(ctx, w, h);
  } else if (CHAOS_STAGE.phase === "qualifying") {
    const gapL = 274, gapR = Math.max(gapL + 120, w - 210);
    const bw = Math.min(480, gapR - gapL);
    if (bw >= 180) {
      const nAll = CHAOS_STAGE.cars.length;
      const topC = CHAOS_STAGE.cars.find(c => c.qualState === "running") || CHAOS_STAGE.cars[0];
      const maxPct = (topC && path.totalLength) ? Math.min(100, (topC.qualDist / path.totalLength) * 100) : 0;
      const launchedCnt = CHAOS_STAGE.cars.filter(c => c.qualState !== "waiting").length;
      const finCnt = CHAOS_STAGE.cars.filter(c => c.qualFinished).length;
      const nextWait = CHAOS_STAGE.cars.find(c => c.qualState === "waiting");
      const nextStr = nextWait ? ` · 下车 ${Math.max(0, nextWait.qualDelayT - CHAOS_STAGE.simTime).toFixed(0)}s` : "";
      ctx.save();
      ctx.fillStyle = "rgba(13, 17, 23, 0.88)";
      ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.4;
      const bh = 32, bx = gapL + (gapR - gapL - bw) * 0.5, by = 14;
      ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#bae6fd"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(`⏱ 排位赛(15s间隔起点发车) · 已发 ${launchedCnt}/${nAll} · 完赛 ${finCnt}/${nAll} (${maxPct.toFixed(0)}%)${nextStr}`, bx + bw * 0.5, by + 20, bw - 14);
      ctx.restore();
    }
  } else if (CHAOS_STAGE.phase === "lights" || (CHAOS_STAGE.lightsOutMsgUntil && nowMs < CHAOS_STAGE.lightsOutMsgUntil)) {
    _renderChaosFiveLightsGantry(ctx, w);
  } else if (CHAOS_STAGE.bannerMsg && nowMs < CHAOS_STAGE.bannerUntil) {
    const gapL = 274, gapR = Math.max(gapL + 120, w - 210);
    const bw = Math.min(460, gapR - gapL);
    if (bw >= 180) {
      ctx.save();
      ctx.fillStyle = "rgba(13, 17, 23, 0.88)";
      ctx.strokeStyle = "#f43f5e"; ctx.lineWidth = 1.6;
      const bh = 34, bx = gapL + (gapR - gapL - bw) * 0.5, by = 14;
      ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fecdd3"; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(CHAOS_STAGE.bannerMsg, bx + bw * 0.5, by + 22, bw - 16);
      ctx.restore();
    }
  }
}

function _renderChaosQualResultCard(ctx, w, h) {
  const res = CHAOS_STAGE.qualResults || [];
  const cw = Math.min(440, w - 40), ch = 58 + res.length * 26;
  const cx = (w - cw) * 0.5, cy = Math.max(24, (h - ch) * 0.32);
  const rem = Math.max(0, CHAOS_STAGE.qualResultHoldT - CHAOS_STAGE.qualResultTimer);
  const p1T = (res[0] && res[0].qualTime) || 0;
  ctx.save();
  ctx.fillStyle = "rgba(11, 15, 23, 0.94)";
  ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 12); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#7dd3fc"; ctx.font = "bold 13px sans-serif"; ctx.textAlign = "center";
  ctx.fillText(`⏱ 单圈排位赛结束！ ${rem.toFixed(1)}s 后自动列阵五灯发车`, cx + cw * 0.5, cy + 24);
  ctx.textAlign = "left";
  for (let i = 0; i < res.length; i++) {
    const r = res[i], ry = cy + 48 + i * 26;
    ctx.fillStyle = r.hex; ctx.beginPath(); ctx.arc(cx + 22, ry - 4, 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = i === 0 ? "#fde047" : "#e2e8f0";
    ctx.font = i === 0 ? "bold 12px sans-serif" : "11.5px sans-serif";
    ctx.fillText(`Q${i + 1} · ${r.name}`, cx + 36, ry);
    ctx.fillStyle = i === 0 ? "#fde047" : "#94a3b8";
    ctx.font = "bold 11.5px monospace"; ctx.textAlign = "right";
    const gap = Math.max(0, r.qualTime - p1T);
    ctx.fillText(i === 0 ? `${r.qualTime.toFixed(2)}s (杆位)` : `${r.qualTime.toFixed(2)}s (+${gap.toFixed(2)}s)`, cx + cw - 18, ry);
    ctx.textAlign = "left";
  }
  ctx.restore();
}

function _renderChaosFiveLightsGantry(ctx, w) {
  const gw = 260, gh = 68, gx = (w - gw) * 0.5, gy = 18;
  ctx.save();
  ctx.fillStyle = "rgba(10, 12, 18, 0.94)";
  ctx.strokeStyle = (CHAOS_STAGE.phase === "lights") ? "#ef4444" : "#22c55e";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 10); ctx.fill(); ctx.stroke();
  const lit = CHAOS_STAGE.phase === "lights" ? CHAOS_STAGE.lightsLit : 0;
  for (let i = 0; i < 5; i++) {
    const cx = gx + 34 + i * 48, cy = gy + 26;
    const isOn = (CHAOS_STAGE.phase === "lights" && i < lit);
    ctx.fillStyle = isOn ? "#ef4444" : (CHAOS_STAGE.phase === "racing" ? "#22c55e" : "#262a34");
    ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
    if (isOn) {
      ctx.fillStyle = "rgba(255, 180, 180, 0.7)";
      ctx.beginPath(); ctx.arc(cx - 3, cy - 3, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.fillStyle = (CHAOS_STAGE.phase === "lights") ? "#fca5a5" : "#86efac";
  ctx.font = "bold 11.5px monospace"; ctx.textAlign = "center";
  ctx.fillText(CHAOS_STAGE.phase === "lights" ? `F1 五灯发车倒计时 · ${lit}/5` : "🟢 LIGHTS OUT · 全速起跑！", gx + gw * 0.5, gy + 56);
  ctx.restore();
}

function _renderChaosLeaderboard(ctx) {
  const isQual = (CHAOS_STAGE.phase === "qualifying");
  const ranked = CHAOS_STAGE.cars.slice().sort((a, b) => a.rank - b.rank);
  const bx = 14, by = 14, bw = 252, bh = 28 + ranked.length * 22;
  ctx.save();
  ctx.fillStyle = "rgba(13, 17, 23, 0.86)";
  ctx.strokeStyle = isQual ? "rgba(56, 189, 248, 0.55)" : "rgba(244, 63, 94, 0.50)";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 8); ctx.fill(); ctx.stroke();
  ctx.fillStyle = isQual ? "#7dd3fc" : "#fda4af"; ctx.font = "bold 10.5px monospace";
  ctx.fillText(isQual ? "⏱ QUALIFYING · 单圈排位计时中" : `😈 RACE LIVE · LAPS ${CHAOS_STAGE.lapsTotal} (P1禁氮)`, bx + 10, by + 16);
  for (let i = 0; i < ranked.length; i++) {
    const c = ranked[i];
    const ry = by + 36 + i * 22;
    if (c.isPlayer) { ctx.fillStyle = "rgba(249, 115, 22, 0.22)"; ctx.fillRect(bx + 4, ry - 12, bw - 8, 19); }
    ctx.fillStyle = c.hex; ctx.beginPath(); ctx.arc(bx + 14, ry - 3, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = c.isPlayer ? "#fde047" : "#e6edf3";
    ctx.font = c.isPlayer ? "bold 11px sans-serif" : "11px sans-serif";
    ctx.fillText(`${c.rank}. ${c.name.split(" · ")[0]}`, bx + 24, ry + 1);
    ctx.fillStyle = (!isQual && c.rank === 1) ? "#fb7185" : "#8b949e";
    ctx.font = "10px monospace"; ctx.textAlign = "right";
    let rightTxt;
    if (isQual) {
      if (c.qualFinished) {
        rightTxt = `${c.qualTime.toFixed(2)}s`;
      } else if (c.qualState === "waiting") {
        rightTxt = `待发 ${Math.max(0, c.qualDelayT - CHAOS_STAGE.simTime).toFixed(0)}s`;
      } else {
        const pct = CHAOS_STAGE.path ? Math.min(100, (c.qualDist / CHAOS_STAGE.path.totalLength) * 100) : 0;
        rightTxt = `${pct.toFixed(0)}% ${(c.eng.state.u * 3.6).toFixed(0)}`;
      }
    } else {
      const lapTxt = c.finishedRace ? "FIN" : `L${Math.max(1, c.lap)}`;
      rightTxt = `${c.rank === 1 ? "🚫" : (c.boosting ? "🔥" : "")}${lapTxt} ${(c.eng.state.u * 3.6).toFixed(0)}`;
    }
    ctx.fillText(rightTxt, bx + bw - 8, ry + 1);
    ctx.textAlign = "left";
  }
  ctx.restore();
}

function _renderChaosMinimap(ctx, w, h, path) {
  if (!path || !path.pts.length) return;
  const mw = 186, mh = 186, mx = w - mw - 14, my = 14;
  let mc = CHAOS_STAGE._minimapCache;
  if (!mc || mc.path !== path) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < path.pts.length; i += 2) {
      const p = path.pts[i];
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    }
    const pad = 16, spanX = Math.max(20, maxX - minX + pad * 2), spanY = Math.max(20, maxY - minY + pad * 2);
    const scale = Math.min((mw - 20) / spanX, (mh - 30) / spanY);
    const midX = (minX + maxX) * 0.5, midY = (minY + maxY) * 0.5;
    let bg = null;
    if (typeof document !== "undefined" && document.createElement) {
      bg = document.createElement("canvas");
      bg.width = mw; bg.height = mh;
      const bctx = bg.getContext("2d");
      if (bctx) {
        bctx.fillStyle = "rgba(13, 17, 23, 0.86)";
        bctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
        bctx.lineWidth = 1;
        bctx.beginPath(); bctx.roundRect(0.5, 0.5, mw - 1, mh - 1, 8); bctx.fill(); bctx.stroke();
        const cx0 = mw * 0.5, cy0 = mh * 0.5 + 8;
        const toLocal = (x, y) => [cx0 + (x - midX) * scale, cy0 - (y - midY) * scale];
        const stride = Math.max(1, Math.floor(path.pts.length / 260));
        for (let i = 0; i < path.pts.length; i += stride) {
          const a = path.pts[i], b = path.pts[(i + stride) % path.pts.length];
          const [ax, ay] = toLocal(a.x, a.y), [bx, by] = toLocal(b.x, b.y);
          bctx.beginPath(); bctx.moveTo(ax, ay); bctx.lineTo(bx, by);
          bctx.strokeStyle = a.isLoopZone ? "#f472b6" : (a.isSlalom ? "#fb923c" : (a.isSplitWetZone ? "#22d3ee" : (a.isRampZone ? "#f97316" : (a.isWetZone ? "#38bdf8" : "rgba(148,163,184,0.65)"))));
          bctx.lineWidth = (a.isLoopZone || a.isSlalom || a.isSplitWetZone) ? 3.2 : 2.0;
          bctx.stroke();
        }
        bctx.fillStyle = "#fda4af"; bctx.font = "bold 9.5px monospace";
        bctx.fillText(path.meta.shortName, 8, 13);
      }
    }
    mc = { path, scale, midX, midY, bg };
    CHAOS_STAGE._minimapCache = mc;
  }

  ctx.save();
  if (mc.bg) {
    ctx.drawImage(mc.bg, mx, my);
  }
  const cx = mx + mw * 0.5, cy = my + mh * 0.5 + 8;
  const toM = (x, y) => [cx + (x - mc.midX) * mc.scale, cy - (y - mc.midY) * mc.scale];

  if (path.cones && path.cones.length) {
    for (let i = 0; i < path.cones.length; i++) {
      const c = path.cones[i];
      if (c.color !== "slalom") continue;
      const [kx, ky] = toM(c.x, c.y);
      ctx.fillStyle = c.hit ? "rgba(148,163,184,0.5)" : "#f97316";
      ctx.beginPath(); ctx.arc(kx, ky, 2.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  const obsStates = path.getObstacleStates ? path.getObstacleStates(CHAOS_STAGE.simTime) : [];
  for (let i = 0; i < obsStates.length; i++) {
    const ob = obsStates[i];
    const [ox, oy] = toM(ob.x, ob.y);
    ctx.fillStyle = ob.kind === "transverse_gate" ? "#facc15" : "#ef4444";
    ctx.fillRect(ox - 2.8, oy - 2.8, 5.6, 5.6);
  }

  for (let i = 0; i < CHAOS_STAGE.cars.length; i++) {
    const c = CHAOS_STAGE.cars[i];
    const [vx, vy] = toM(c.eng.state.X, c.eng.state.Y);
    ctx.fillStyle = c.hex;
    ctx.beginPath(); ctx.arc(vx, vy, c.isPlayer ? 4.8 : 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = c.isPlayer ? "#fde047" : "#ffffff";
    ctx.lineWidth = c.isPlayer ? 1.8 : 1.0;
    ctx.stroke();
  }
  ctx.restore();
}

/* ============================================================================
 * 赛后完赛统计与双车对比图表演算引擎
 * ============================================================================ */
function chaosBuildPostRaceSummary() {
  const path = CHAOS_STAGE.path;
  const L = path ? path.totalLength : 2000;
  const totalDist = CHAOS_STAGE.lapsTotal * L;
  const sorted = CHAOS_STAGE.cars.slice().sort((a, b) => a.rank - b.rank);
  const p1Time = (sorted[0] && _chaosEffectiveFinishTime(sorted[0])) || CHAOS_STAGE.simTime || 1;
  return sorted.map(c => {
    const fin = c.finishTime || CHAOS_STAGE.simTime;
    const pen = c.conePenaltySec || 0;
    const effFin = fin + pen;
    const avgKmh = c.speedSamples > 0 ? (c.sumSpeedKmh / c.speedSamples) : (totalDist / Math.max(1, fin)) * 3.6;
    const hazardStr = `桩${c.coneHits || 0}(+${pen.toFixed(0)}s) / 障${c.obstacleHits || 0}`;
    return {
      id: c.id,
      rank: c.rank,
      gridRank: c.gridRank || c.rank,
      deltaGrid: (c.gridRank || c.rank) - c.rank,
      name: c.name,
      shortTag: c.shortTag,
      hex: c.hex,
      qualTime: c.qualTime,
      finishTime: fin,
      effFinishTime: effFin,
      coneHits: c.coneHits || 0,
      conePenaltySec: pen,
      obstacleHits: c.obstacleHits || 0,
      gapSec: Math.max(0, effFin - p1Time),
      bestLap: c.bestLap,
      maxSpeedKmh: c.maxSpeedKmh || 0,
      avgSpeedKmh: avgKmh,
      maxAyG: c.maxAyG || 0,
      airCount: c.airborneCount,
      maxAirM: c.maxAirHeightM,
      peakWorldZM: c.peakWorldZM,
      peakLandG: c.peakLandG,
      bottomOuts: c.bottomOuts,
      boostSec: c.boostActiveTime || 0,
      loopCount: c.loopCount || 0,
      hazardStr,
      branchesStr: hazardStr,
      cfg: c.S_cfg,
      trace: c.trace || [],
      isPlayer: c.isPlayer
    };
  });
}

function _chaosDrawChartAxes(ctx, W, H, titleL, pad) {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#0b0f16";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
  ctx.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const y = pad.t + (g / 4) * (H - pad.t - pad.b);
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
  }
  ctx.fillStyle = "#94a3b8"; ctx.font = "10px monospace";
  ctx.fillText(titleL, pad.l, 14);
}

function _chaosDrawTelemetryCharts(rows, idA, idB) {
  const cSpd = document.getElementById("chaosChartSpeed");
  const cElv = document.getElementById("chaosChartElev");
  const cMet = document.getElementById("chaosChartMetrics");
  if (!cSpd || !cElv || !cMet || !rows.length) return;

  const pad = { l: 44, r: 16, t: 22, b: 26 };
  const path = CHAOS_STAGE.path;
  const L = path ? path.totalLength : 1700;

  // Helper to paint feature bands (FSC slalom / Split-μ / 360° loops / ramps)
  const paintFeatureBands = (ctx, W, H) => {
    if (!path) return;
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
    const bands = [];
    for (const sz of (path.slalomZones || [])) bands.push({ s0: sz.sGateIn, s1: sz.sGateOut, col: "rgba(251,146,60,0.16)", lbl: "FSC绕桩" });
    for (const sw of (path.splitWetZones || [])) bands.push({ s0: sw.s0, s1: sw.s1, col: "rgba(34,211,238,0.14)", lbl: "Split-μ" });
    for (const lp of (path.loop360s || [])) bands.push({ s0: lp.s0, s1: lp.s1, col: "rgba(244,114,182,0.16)", lbl: "360°环" });
    for (const r of (path.ramps || [])) bands.push({ s0: r.s0, s1: r.landingS, col: "rgba(249,115,22,0.12)", lbl: "飞坡" });
    for (const b of bands) {
      const x0 = pad.l + (b.s0 / L) * pw, x1 = pad.l + (b.s1 / L) * pw;
      ctx.fillStyle = b.col;
      ctx.fillRect(x0, pad.t, Math.max(4, x1 - x0), ph);
      ctx.fillStyle = "rgba(226,232,240,0.65)"; ctx.font = "9px sans-serif";
      ctx.fillText(b.lbl, x0 + 2, pad.t + 10);
    }
  };

  // 1. Speed vs Single-Lap % (last lap or whole race mean by bin)
  {
    const W = cSpd.width, H = cSpd.height, ctx = cSpd.getContext("2d");
    _chaosDrawChartAxes(ctx, W, H, "km/h", pad);
    paintFeatureBands(ctx, W, H);
    let maxSpd = 160;
    rows.forEach(r => r.trace.forEach(pt => { if (pt.speedKmh > maxSpd) maxSpd = pt.speedKmh; }));
    maxSpd = Math.ceil(maxSpd / 20) * 20;
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
    for (let g = 0; g <= 4; g++) {
      ctx.fillStyle = "#64748b"; ctx.font = "9.5px monospace";
      ctx.fillText(String(Math.round(maxSpd * (1 - g / 4))), 6, pad.t + (g / 4) * ph + 3);
    }
    rows.forEach(r => {
      const hi = (r.id === idA || r.id === idB);
      if (!r.trace.length) return;
      ctx.save();
      ctx.strokeStyle = r.hex;
      ctx.globalAlpha = hi ? 1.0 : 0.28;
      ctx.lineWidth = hi ? 2.4 : 1.1;
      // Average/sample across first completed lap cleanly (pct <= 100/lapsTotal or normalized progress 0..100%)
      const bins = new Array(50).fill(null);
      r.trace.forEach(p => {
        const bi = Math.min(49, Math.max(0, Math.floor((p.lapPct / 100) * 50)));
        if (!bins[bi]) bins[bi] = { s: 0, n: 0 };
        bins[bi].s += p.speedKmh; bins[bi].n++;
      });
      ctx.beginPath();
      let started = false;
      for (let bi = 0; bi < 50; bi++) {
        if (!bins[bi]) continue;
        const px = pad.l + ((bi + 0.5) / 50) * pw;
        const py = pad.t + ph * (1 - Math.min(1, (bins[bi].s / bins[bi].n) / maxSpd));
        if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    });
  }

  // 2. Elevation / 360° Loop Z-Profile vs Lap %
  {
    const W = cElv.width, H = cElv.height, ctx = cElv.getContext("2d");
    _chaosDrawChartAxes(ctx, W, H, "高度 Z(m)", pad);
    paintFeatureBands(ctx, W, H);
    let maxZ = 6.0;
    rows.forEach(r => r.trace.forEach(pt => { if (pt.zM > maxZ) maxZ = pt.zM; }));
    maxZ = Math.ceil(maxZ / 5) * 5;
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
    for (let g = 0; g <= 4; g++) {
      ctx.fillStyle = "#64748b"; ctx.font = "9.5px monospace";
      ctx.fillText(String(Math.round(maxZ * (1 - g / 4))) + "m", 4, pad.t + (g / 4) * ph + 3);
    }
    rows.forEach(r => {
      const hi = (r.id === idA || r.id === idB);
      if (!r.trace.length) return;
      ctx.save();
      ctx.strokeStyle = r.hex;
      ctx.globalAlpha = hi ? 1.0 : 0.30;
      ctx.lineWidth = hi ? 2.4 : 1.1;
      const bins = new Array(60).fill(null);
      r.trace.forEach(p => {
        const bi = Math.min(59, Math.max(0, Math.floor((p.lapPct / 100) * 60)));
        if (bins[bi] === null || p.zM > bins[bi]) bins[bi] = p.zM;
      });
      ctx.beginPath();
      let started = false;
      for (let bi = 0; bi < 60; bi++) {
        if (bins[bi] === null) continue;
        const px = pad.l + ((bi + 0.5) / 60) * pw;
        const py = pad.t + ph * (1 - Math.min(1, bins[bi] / maxZ));
        if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    });
  }

  // 3. Multi-Metric Normalized Bar Chart (All 6 Cars + Highlight A/B)
  {
    const W = cMet.width, H = cMet.height, ctx = cMet.getContext("2d");
    _chaosDrawChartAxes(ctx, W, H, "六车实战指标评分对比", pad);
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
    const maxS = Math.max(100, ...rows.map(r => r.maxSpeedKmh));
    const maxG = Math.max(1.0, ...rows.map(r => r.maxAyG));
    const maxAir = Math.max(0.5, ...rows.map(r => r.maxAirM));
    const maxBot = Math.max(10, ...rows.map(r => r.bottomOuts));
    const rowH = ph / rows.length;
    rows.forEach((r, idx) => {
      const y0 = pad.t + idx * rowH + 3;
      const barH = Math.max(8, rowH - 12);
      const isHi = (r.id === idA || r.id === idB);
      ctx.fillStyle = isHi ? "#fde047" : "#cbd5e1";
      ctx.font = isHi ? "bold 10.5px sans-serif" : "10px sans-serif";
      ctx.fillText(`P${r.rank} ${r.name.split(" · ")[0]}`, 6, y0 + barH * 0.72);
      const xStart = 115, availW = pw - 75;
      const metrics = [
        { val: r.maxSpeedKmh / maxS, col: "#38bdf8", lbl: "极速" },
        { val: r.maxAyG / maxG, col: "#a855f7", lbl: "弯道G" },
        { val: r.maxAirM / maxAir, col: "#f97316", lbl: "滞空" },
        { val: 1.0 - Math.min(0.85, r.bottomOuts / (maxBot * 1.15)), col: "#22c55e", lbl: "抗触底" }
      ];
      const segW = availW / metrics.length;
      metrics.forEach((m, mi) => {
        const bx = xStart + mi * segW + 4;
        ctx.fillStyle = "rgba(255,255,255,0.06)";
        ctx.fillRect(bx, y0, segW - 10, barH);
        ctx.fillStyle = m.col;
        ctx.fillRect(bx, y0, Math.max(3, (segW - 10) * m.val), barH);
        if (idx === 0) {
          ctx.fillStyle = m.col; ctx.font = "9px sans-serif";
          ctx.fillText(m.lbl, bx, pad.t - 4);
        }
      });
    });
  }
}

function _chaosRenderCmpCards(rows, idA, idB) {
  const cA = rows.find(r => r.id === idA) || rows[0];
  const cB = rows.find(r => r.id === idB) || rows[1] || rows[0];
  const host = document.getElementById("chaosCmpDiffCards");
  if (!host || !cA || !cB) return;
  const fKS_A = cA.cfg.front ? cA.cfg.front.kS : 0, fKS_B = cB.cfg.front ? cB.cfg.front.kS : 0;
  const tr_A = cA.cfg.limF ? cA.cfg.limF[1] : 50, tr_B = cB.cfg.limF ? cB.cfg.limF[1] : 50;
  const aeroA = cA.cfg.qs ? cA.cfg.qs.aeroF : 1000, aeroB = cB.cfg.qs ? cB.cfg.qs.aeroF : 1000;
  const cards = [
    { k: "完赛名次 & 排位变化", a: `P${cA.rank} (排位P${cA.gridRank})`, b: `P${cB.rank} (排位P${cB.gridRank})`, d: `${(cA.effFinishTime - cB.effFinishTime >= 0 ? "+" : "")}${(cA.effFinishTime - cB.effFinishTime).toFixed(2)} s` },
    { k: "极速 / 平均车速", a: `${cA.maxSpeedKmh.toFixed(1)} / ${cA.avgSpeedKmh.toFixed(1)} km/h`, b: `${cB.maxSpeedKmh.toFixed(1)} / ${cB.avgSpeedKmh.toFixed(1)} km/h`, d: `极速差 ${(cA.maxSpeedKmh - cB.maxSpeedKmh).toFixed(1)} km/h` },
    { k: "悬挂刚度 & 行程设定", a: `kS=${fKS_A} · ±${tr_A}mm`, b: `kS=${fKS_B} · ±${tr_B}mm`, d: `触底 ${cA.bottomOuts} vs ${cB.bottomOuts} 次` },
    { k: "气动下压力 / 质量", a: `${aeroA}N · ${cA.cfg.mTotal}kg`, b: `${aeroB}N · ${cB.cfg.mTotal}kg`, d: `最大侧G ${cA.maxAyG.toFixed(2)} vs ${cB.maxAyG.toFixed(2)}g` },
    { k: "飞坡滞空 & 环道峰值", a: `${cA.airCount}次 · 最高Z=${cA.peakWorldZM.toFixed(1)}m`, b: `${cB.airCount}次 · 最高Z=${cB.peakWorldZM.toFixed(1)}m`, d: `落地G ${cA.peakLandG.toFixed(1)} vs ${cB.peakLandG.toFixed(1)}g` },
    { k: "氮气加速 & 绕桩/障碍控制", a: `用氮${cA.boostSec.toFixed(1)}s · ${cA.hazardStr}`, b: `用氮${cB.boostSec.toFixed(1)}s · ${cB.hazardStr}`, d: `最速圈 ${cA.bestLap ? cA.bestLap.toFixed(2) + "s" : "--"} vs ${cB.bestLap ? cB.bestLap.toFixed(2) + "s" : "--"}` }
  ];
  host.innerHTML = cards.map(cd => `
    <div class="chaos-cmp-stat">
      <div style="color:#94a3b8;margin-bottom:4px;font-weight:600;">${cd.k}</div>
      <div style="display:flex;justify-content:space-between;gap:6px;"><span style="color:#fde047;">${cA.name.split(" · ")[0]}: <b>${cd.a}</b></span></div>
      <div style="display:flex;justify-content:space-between;gap:6px;"><span style="color:#38bdf8;">${cB.name.split(" · ")[0]}: <b>${cd.b}</b></span></div>
      <div style="margin-top:3px;color:#fb7185;font-family:monospace;font-size:10px;">差值: ${cd.d}</div>
    </div>`).join("");
}

function openChaosResultsOverlay() {
  const rows = chaosBuildPostRaceSummary();
  const ov = document.getElementById("chaosResultsOverlay");
  const tbWrap = document.getElementById("chaosResTableWrap");
  if (!ov || !tbWrap) return rows;

  const sub = document.getElementById("chaosResSub");
  if (sub && CHAOS_STAGE.path) {
    const modeLabel = (CHAOS_STAGE.vehType === "mixed")
      ? "MIXED 六车异构大乱斗"
      : (CHAOS_STAGE.vehType === "custom" ? `CUSTOM 自定义 ${rows.length} 车混战` : CHAOS_STAGE.vehType.toUpperCase());
    sub.textContent = `赛道：${CHAOS_STAGE.path.meta.name} | 车型平台：${modeLabel} | 完赛圈数：${CHAOS_STAGE.lapsTotal} 圈 | 冠军：${rows[0].name} (${rows[0].effFinishTime.toFixed(2)} s)`;
  }

  tbWrap.innerHTML = `
    <table class="chaos-res-table">
      <thead>
        <tr>
          <th>名次</th><th>涂装 / 调教流派</th><th>排位→完赛</th><th>总用时 / Gap</th><th>最快圈速</th>
          <th>极速 / 均速</th><th>腾空次数 / 最高滞空</th><th>触底 / 落地G</th><th>氮气使用</th><th>绕桩碰桩 / 障碍碰撞</th><th>机械核心参数</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(r => {
          const deltaStr = r.deltaGrid > 0 ? `<span style="color:#4ade80;">▲+${r.deltaGrid}</span>` : (r.deltaGrid < 0 ? `<span style="color:#f87171;">▼${r.deltaGrid}</span>` : `<span style="color:#94a3b8;">-</span>`);
          const aeroF = r.cfg.qs ? r.cfg.qs.aeroF : 0;
          const kSF = r.cfg.front ? r.cfg.front.kS : 0;
          const limF = r.cfg.limF ? r.cfg.limF[1] : 50;
          const cMeta = (typeof VEHICLE_CLASSES !== "undefined") ? VEHICLE_CLASSES.getMeta(r.cfg.vehicleType) : null;
          const cLm = (typeof VEHICLE_CLASSES !== "undefined") ? VEHICLE_CLASSES.getLaunchMode(r.cfg.launchMode) : null;
          const clsSub = cMeta ? `<div style="font-size:10px;color:#7dd3fc;">${cMeta.shortName} · ${cLm ? cLm.shortTag : ""}</div>` : "";
          const penTag = r.conePenaltySec > 0 ? `<span style="color:#fb923c;">(+${r.conePenaltySec.toFixed(0)}s罚)</span>` : "";
          return `<tr class="${r.isPlayer ? "me-row" : ""}">
            <td><b>P${r.rank}</b></td>
            <td><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${r.hex};margin-right:6px;border:1px solid #fff;"></span><b>${r.name}</b>${clsSub}</td>
            <td>Q${r.gridRank} → P${r.rank} (${deltaStr})</td>
            <td style="font-family:monospace;"><b>${r.effFinishTime.toFixed(2)}s</b> ${penTag} <span style="color:#94a3b8;">(+${r.gapSec.toFixed(2)}s)</span></td>
            <td style="font-family:monospace;">${r.bestLap ? r.bestLap.toFixed(2) + "s" : "--"}</td>
            <td style="font-family:monospace;">${r.maxSpeedKmh.toFixed(1)} / ${r.avgSpeedKmh.toFixed(1)}</td>
            <td>${r.airCount}次 · ${r.maxAirM.toFixed(2)}m</td>
            <td>${r.bottomOuts}次 · ${r.peakLandG.toFixed(1)}g</td>
            <td>${r.boostSec.toFixed(1)} s</td>
            <td style="font-size:10.5px;color:#7dd3fc;">${r.hazardStr}</td>
            <td style="font-size:10.5px;color:#94a3b8;font-family:monospace;">kS=${kSF} ±${limF}mm · ${aeroF}N · ${r.cfg.mTotal}kg</td>
          </tr>`;
        }).join("")}
      </tbody>
    </table>`;

  const selA = document.getElementById("chaosCmpCarA");
  const selB = document.getElementById("chaosCmpCarB");
  if (selA && selB) {
    const optsHtml = rows.map(r => `<option value="${r.id}">P${r.rank} · ${r.name}</option>`).join("");
    selA.innerHTML = optsHtml;
    selB.innerHTML = optsHtml;
    selA.value = rows[0].id;
    const pCar = _chaosPlayerCar();
    selB.value = (pCar && pCar.id !== rows[0].id) ? pCar.id : (rows[1] ? rows[1].id : rows[0].id);
    const refreshCmp = () => {
      _chaosRenderCmpCards(rows, selA.value, selB.value);
      _chaosDrawTelemetryCharts(rows, selA.value, selB.value);
    };
    selA.onchange = refreshCmp;
    selB.onchange = refreshCmp;
    refreshCmp();
  }

  CHAOS_STAGE.resultsShown = true;
  ov.classList.add("show");
  return rows;
}

/* ============================================================================
 * UI 同步与事件绑定
 * ============================================================================ */
function syncChaosUI() {
  if (typeof document === "undefined") return;
  document.querySelectorAll(".chaos-cam-btn").forEach(btn => btn.classList.toggle("on", btn.dataset.ccam === CHAOS_STAGE.camMode));
  document.querySelectorAll(".chaos-col-btn").forEach(btn => {
    const lid = btn.dataset.cliv;
    btn.classList.toggle("on", lid === CHAOS_STAGE.playerLivery);
    const isOut = (CHAOS_STAGE.vehType === "custom" && CHAOS_STAGE.customRoster[lid] && CHAOS_STAGE.customRoster[lid].enabled === false);
    btn.classList.toggle("is-out", !!isOut);
    btn.disabled = !!isOut;
  });

  const elPlay = document.getElementById("chaosPlayBtn");
  if (elPlay) elPlay.textContent = CHAOS_STAGE.playing ? "⏸ 暂停" : "▶ 继续";
  const elAuto = document.getElementById("chaosAutoBtn");
  if (elAuto) {
    elAuto.textContent = CHAOS_STAGE.autoPilot ? "🤖 自动竞速: 开" : "🎮 手动驾驶 (WASD)";
    elAuto.classList.toggle("on", CHAOS_STAGE.autoPilot);
  }
  const elModal = document.getElementById("chaosStageModal");
  if (elModal) elModal.classList.toggle("chaos-wide", !!CHAOS_STAGE.wideMode);
  const elWide = document.getElementById("chaosWideBtn");
  if (elWide) {
    elWide.textContent = CHAOS_STAGE.wideMode ? "📊 显示遥测" : "⛶ 宽屏观赛";
    elWide.classList.toggle("on", !!CHAOS_STAGE.wideMode);
  }
  const elRep = document.getElementById("chaosReportBtn");
  if (elRep) elRep.classList.toggle("ready", CHAOS_STAGE.phase === "finished");
  const elSkip = document.getElementById("chaosSkipQualBtn");
  if (elSkip) elSkip.style.display = (CHAOS_STAGE.phase === "qualifying") ? "inline-flex" : "none";
  const elVeh = document.getElementById("chaosVehSelect");
  if (elVeh) elVeh.value = CHAOS_STAGE.vehType;
  const elLaps = document.getElementById("chaosLapsSelect");
  if (elLaps) elLaps.value = String(CHAOS_STAGE.lapsTotal);
  const elSpd = document.getElementById("chaosSpeedSelect");
  if (elSpd) elSpd.value = String(CHAOS_STAGE.timeScale);
}

function updateChaosHUD(res, force) {
  let pCar = (res && res.player) || _chaosPlayerCar();
  if (!pCar) return;
  if (!force && typeof performance !== "undefined") {
    const nowMs = performance.now();
    if (nowMs - (CHAOS_STAGE._hudLastMs || 0) < 90 && CHAOS_STAGE.phase !== "finished") return;
    CHAOS_STAGE._hudLastMs = nowMs;
  }
  const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  const isQual = (CHAOS_STAGE.phase === "qualifying");
  const focusCar = (isQual && pCar.qualState !== "running")
    ? (CHAOS_STAGE.cars.find(c => c.qualState === "running") || pCar)
    : pCar;
  const sd = CHAOS_STAGE.path.worldToTrackSD(focusCar.eng.state.X, focusCar.eng.state.Y, focusCar.pilot._hintObj.idx);

  const totalCars = Math.max(1, CHAOS_STAGE.cars.length);
  let badgeTxt = `P${pCar.rank} / ${totalCars} · 第 ${Math.max(1, Math.min(CHAOS_STAGE.lapsTotal, pCar.lap))}/${CHAOS_STAGE.lapsTotal} 圈`;
  if (isQual) {
    if (pCar.qualState === "waiting") badgeTxt = `⏱ 排位待发 · 倒计时 ${Math.max(0, pCar.qualDelayT - CHAOS_STAGE.simTime).toFixed(0)}s`;
    else if (pCar.qualFinished) badgeTxt = `✅ 排位完赛 Q${pCar.qualRank} · ${pCar.qualTime.toFixed(2)}s`;
    else badgeTxt = `⏱ 排位测速 Q${pCar.qualRank}/${totalCars} · ${(Math.min(100, (pCar.qualDist / Math.max(1, CHAOS_STAGE.path.totalLength)) * 100)).toFixed(0)}%`;
  } else if (CHAOS_STAGE.phase === "lights") badgeTxt = `🔴 五灯准备发车 · 格位 P${pCar.gridRank}`;
  else if (CHAOS_STAGE.phase === "finished") badgeTxt = `🏁 完赛 P${pCar.rank} / ${totalCars} · 已出结果`;
  setTxt("chaosHudRank", badgeTxt);

  setTxt("chaosHudPhase", (isQual && focusCar !== pCar ? `[观战 ${focusCar.name.split(" · ")[0]}] ` : "") + (focusCar.inLoop ? "🌀 360°大回环!" : (sd.pt ? sd.pt.turn : "--")));
  setTxt("chaosHudSpeed", `${(focusCar.eng.state.u * 3.6).toFixed(1)} km/h${focusCar.drafting ? " 💨尾流" : ""}`);
  setTxt("chaosHudTimer", `${CHAOS_STAGE.simTime.toFixed(1)} s · ${focusCar.currentBranchLabel}`);
  setTxt("chaosHudAir", `${focusCar.airborneCount} 次 · 最高Z ${focusCar.peakWorldZM.toFixed(1)}m`);
  setTxt("chaosHudBottomOut", `${focusCar.bottomOuts} 次 · 落地 ${focusCar.peakLandG.toFixed(1)} g`);
  const nitroMsg = (CHAOS_STAGE.phase === "racing" && focusCar.rank === 1)
    ? `${focusCar.nitro.toFixed(0)}% 🚫 P1头车禁用`
    : `${focusCar.nitro.toFixed(0)}%${focusCar.boosting ? " 🔥喷射中!" : ""}`;
  setTxt("chaosHudNitro", nitroMsg);

  const prof = (typeof LIVERY_MODES !== "undefined") ? LIVERY_MODES.getProfile(pCar.id) : { name: pCar.id, desc: "" };
  const fMeta = (typeof VEHICLE_CLASSES !== "undefined") ? VEHICLE_CLASSES.getMeta(focusCar.actualVehType || focusCar.S_cfg.vehicleType) : null;
  const fLm = (typeof VEHICLE_CLASSES !== "undefined") ? VEHICLE_CLASSES.getLaunchMode(focusCar.S_cfg.launchMode) : null;
  setTxt("chaosHudSpec", fMeta
    ? `${fMeta.shortName} · ${fLm ? fLm.shortTag : ""} | ${fMeta.powerTag} | ${prof.desc}`
    : `${prof.name} — ${prof.desc}`);

  const ranked = CHAOS_STAGE.cars.slice().sort((a, b) => a.rank - b.rank);
  const host = document.getElementById("chaosStandingsList");
  if (host) {
    let html = "";
    for (let i = 0; i < ranked.length; i++) {
      const c = ranked[i];
      const nBadge = (CHAOS_STAGE.phase === "racing" && c.rank === 1) ? "🚫禁氮" : (c.boosting ? "🔥" : (c.drafting ? "💨" : ""));
      let rightCol = `${(c.eng.state.u * 3.6).toFixed(0)} km/h`;
      if (isQual) {
        if (c.qualFinished) rightCol = `✅ ${c.qualTime.toFixed(2)}s`;
        else if (c.qualState === "waiting") rightCol = `⏳ ${Math.max(0, c.qualDelayT - CHAOS_STAGE.simTime).toFixed(0)}s`;
        else rightCol = `${Math.min(100, (c.qualDist / Math.max(1, CHAOS_STAGE.path.totalLength)) * 100).toFixed(0)}%`;
      }
      html += `<div class="fsae-score-row" style="${c.isPlayer ? "background:rgba(249,115,22,0.14);border-radius:4px;padding:3px 5px;" : "padding:3px 5px;"}">
        <div style="display:flex;align-items:center;gap:6px;">
          <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${c.hex};border:1px solid #fff;"></span>
          <div>
            <div class="fsae-sc-title" style="font-size:11px;">${isQual ? "Q" : "P"}${c.rank} · ${c.name} <span style="color:#8b949e;font-weight:400;">(${c.currentBranchLabel})</span> ${nBadge}</div>
            <div class="fsae-sc-sub">跳台${c.airborneCount}次 · 最高Z ${c.peakWorldZM.toFixed(1)}m · 桩${c.coneHits || 0} 障${c.obstacleHits || 0}</div>
          </div>
        </div>
        <b class="fsae-sc-pts" style="color:${c.isPlayer ? "#fde047" : "#79c0ff"};font-size:11px;">${rightCol}</b>
      </div>`;
    }
    host.innerHTML = html;
  }
}

function _chaosSyncAudio(res) {
  if (CHAOS_STAGE.headless || typeof LABSUS_AUDIO === "undefined") return;
  if (!CHAOS_STAGE.active || !CHAOS_STAGE.playing || CHAOS_STAGE.phase === "finished" || !CHAOS_STAGE.path) {
    LABSUS_AUDIO.silence();
    return;
  }
  const path = CHAOS_STAGE.path;
  let fc = (CHAOS_STAGE.camMode === "chase")
    ? (CHAOS_STAGE.cars.find(c => c.rank === 1) || _chaosPlayerCar())
    : _chaosPlayerCar();
  if (CHAOS_STAGE.phase === "qualifying" && fc && fc.qualState !== "running") {
    fc = CHAOS_STAGE.cars.find(c => c.qualState === "running") || fc;
  }
  if (!fc || !fc.eng) { LABSUS_AUDIO.silence(); return; }
  const st = fc.eng.state;
  const sd = path.worldToTrackSD(st.X, st.Y, fc.pilot && fc.pilot._hintObj ? fc.pilot._hintObj.idx : 0);
  const pt = sd && sd.pt;
  const surf = fc.inLoop ? "loop" : (pt && pt.isWetZone ? "wet" : (pt && pt.isRoughZone ? "washboard" : "dry"));
  const rivals = [];
  for (let i = 0; i < CHAOS_STAGE.cars.length; i++) {
    const oc = CHAOS_STAGE.cars[i];
    if (!oc || oc === fc || oc.qualState === "waiting" || oc.qualState === "done") continue;
    let ds = oc.s - fc.s;
    const L = path.totalLength || 1800;
    if (ds < -L * 0.5) ds += L;
    if (ds > L * 0.5) ds -= L;
    if (Math.abs(ds) < 30.0) {
      rivals.push({
        relS: ds,
        relD: oc.d - fc.d,
        u: oc.eng.state.u,
        vehType: oc.actualVehType || (oc.S_cfg && oc.S_cfg.vehicleType) || CHAOS_STAGE.vehType,
        ptSpec: oc.S_cfg && oc.S_cfg._ptSpec,
        ptOut: oc.eng._ptOut
      });
    }
  }
  LABSUS_AUDIO.updateFromVehicleFrame({
    vehType: fc.actualVehType || (fc.S_cfg && fc.S_cfg.vehicleType) || CHAOS_STAGE.vehType,
    ptSpec: (fc.S_cfg && fc.S_cfg._ptSpec) || (typeof POWERTRAIN !== "undefined" ? POWERTRAIN.spec : null),
    ptOut: fc.eng._ptOut,
    u: st.u,
    v: st.v,
    throttle: fc.lastCtrl ? fc.lastCtrl.throttle : 0,
    brake: fc.lastCtrl ? fc.lastCtrl.brake : 0,
    tel: fc.lastTel || fc.eng.telemetry,
    isAirborne: !!fc.wasAirborne,
    boosting: !!fc.boosting,
    drafting: !!fc.drafting,
    surface: surf,
    mu: CHAOS_STAGE.mu,
    rivals
  });
}

let _chaosRaf = null;
function openChaosStage() {
  const modal = document.getElementById("chaosStageModal");
  if (!modal) return;
  modal.classList.add("show");
  CHAOS_STAGE.active = true;
  CHAOS_STAGE.playing = true;
  if (typeof CAR3D_GL !== "undefined" && CAR3D_GL.CFG && CAR3D_GL.CFG.livery) {
    CHAOS_STAGE.playerLivery = CAR3D_GL.CFG.livery;
  }
  CHAOS_STAGE.prevVehType = (typeof S !== "undefined" && S.vehicleType) ? S.vehicleType : "formula";
  CHAOS_STAGE.vehType = CHAOS_STAGE.prevVehType;
  chaosStartQualifyingParallel();
  CHAOS_STAGE.lastTime = performance.now();
  if (_chaosRaf) cancelAnimationFrame(_chaosRaf);
  const loop = (now) => {
    if (!CHAOS_STAGE.active) return;
    const rawDt = Math.min(0.04, Math.max(0.001, (now - CHAOS_STAGE.lastTime) / 1000));
    CHAOS_STAGE.lastTime = now;
    if (CHAOS_STAGE.playing && CHAOS_STAGE.phase !== "finished") {
      const scaledDt = rawDt * (CHAOS_STAGE.timeScale || 1.0);
      const subN = (CHAOS_STAGE.timeScale <= 1.05 && scaledDt <= 0.028)
        ? 1
        : Math.max(1, Math.min(4, Math.round(scaledDt / (1 / 60))));
      const h = scaledDt / subN;
      let res = null;
      for (let s = 0; s < subN; s++) res = chaosStepSimulation(h);
      renderChaosScene();
      updateChaosHUD(res);
      _chaosSyncAudio(res);
    } else {
      renderChaosScene();
      _chaosSyncAudio(null);
    }
    _chaosRaf = requestAnimationFrame(loop);
  };
  _chaosRaf = requestAnimationFrame(loop);
}

function chaosRenderCustomOverlay() {
  if (typeof document === "undefined") return;
  const host = document.getElementById("chaosCustomRows");
  if (!host) return;
  const order = (typeof LIVERY_MODES !== "undefined" && LIVERY_MODES.ORDER)
    ? LIVERY_MODES.ORDER : ["green", "red", "blue", "cyan", "pearl", "carbon"];
  const allVehs = (typeof VEHICLE_PRESETS !== "undefined")
    ? Object.keys(VEHICLE_PRESETS)
    : ["formula", "formula_ev", "lmp_hybrid", "gt3", "gt3_sport", "drift_v8", "baja", "trophy_truck"];
  const allLaunch = (typeof LAUNCH_MODES !== "undefined") ? Object.values(LAUNCH_MODES) : [];
  const allPt = (typeof POWERTRAIN_PRESETS !== "undefined") ? Object.keys(POWERTRAIN_PRESETS) : [];
  const enabledCnt = order.filter(id => !CHAOS_STAGE.customRoster[id] || CHAOS_STAGE.customRoster[id].enabled !== false).length;
  const lbl = document.getElementById("chaosCustomCountLbl");
  if (lbl) lbl.textContent = `已选 ${enabledCnt} / ${order.length} 车参赛`;

  host.innerHTML = "";
  for (let i = 0; i < order.length; i++) {
    const livId = order[i];
    const slot = CHAOS_STAGE.customRoster[livId] || (CHAOS_STAGE.customRoster[livId] = { enabled: true, vehType: "formula", launchMode: "", ptPreset: "" });
    const prof = (typeof LIVERY_MODES !== "undefined") ? LIVERY_MODES.getProfile(livId) : { name: livId, hex: "#58a6ff", desc: "" };
    const meta = (typeof VEHICLE_CLASSES !== "undefined") ? VEHICLE_CLASSES.getMeta(slot.vehType) : null;
    const isOn = slot.enabled !== false;

    const card = document.createElement("div");
    card.className = "chaos-custom-row" + (isOn ? "" : " is-disabled");
    const hd = document.createElement("div");
    hd.className = "chaos-custom-row-hd";

    const chkWrap = document.createElement("label");
    chkWrap.style.cssText = "display:flex;align-items:center;gap:7px;cursor:pointer;font-size:12px;font-weight:700;color:#e2e8f0;";
    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.checked = isOn;
    chk.onchange = () => {
      if (!chk.checked && enabledCnt <= 2) {
        chk.checked = true;
        return;
      }
      slot.enabled = chk.checked;
      chaosRenderCustomOverlay();
    };
    const dot = document.createElement("span");
    dot.style.cssText = `display:inline-block;width:10px;height:10px;border-radius:50%;background:${prof.hex};border:1px solid #fff;`;
    const titleSpan = document.createElement("span");
    titleSpan.textContent = prof.name;
    chkWrap.appendChild(chk);
    chkWrap.appendChild(dot);
    chkWrap.appendChild(titleSpan);

    const stateTag = document.createElement("span");
    stateTag.style.cssText = `font:600 10.5px var(--font-mono);color:${isOn ? "#4ade80" : "#94a3b8"};`;
    stateTag.textContent = isOn ? "✔ 出战" : "○ 休战";
    hd.appendChild(chkWrap);
    hd.appendChild(stateTag);

    const selRow = document.createElement("div");
    selRow.className = "chaos-custom-row-sel";

    const vSel = document.createElement("select");
    vSel.className = "fsae-select";
    vSel.style.width = "100%";
    vSel.disabled = !isOn;
    allVehs.forEach(vk => {
      const opt = document.createElement("option");
      opt.value = vk;
      const vm = (typeof VEHICLE_CLASSES !== "undefined") ? VEHICLE_CLASSES.getMeta(vk) : null;
      opt.textContent = vm ? `${vm.badge.split(" ")[0]} ${vm.shortName}` : vk;
      vSel.appendChild(opt);
    });
    vSel.value = slot.vehType || "formula";
    vSel.onchange = () => {
      slot.vehType = vSel.value;
      chaosRenderCustomOverlay();
    };

    const pSel = document.createElement("select");
    pSel.className = "fsae-select";
    pSel.style.width = "100%";
    pSel.disabled = !isOn;
    const defPtOpt = document.createElement("option");
    defPtOpt.value = "";
    const defPtName = (meta && meta.ptPreset) ? meta.ptPreset : (prof.ptPreset || "车型默认");
    defPtOpt.textContent = `🔧 默认 (${defPtName.split(" ")[0]})`;
    pSel.appendChild(defPtOpt);
    allPt.forEach(pn => {
      const pt = POWERTRAIN_PRESETS[pn];
      const opt = document.createElement("option");
      opt.value = pn;
      const drvTxt = pt ? `${pt.architecture.toUpperCase()}/${(pt.drive || "").toUpperCase()}` : "";
      opt.textContent = drvTxt ? `${pn} (${drvTxt})` : pn;
      pSel.appendChild(opt);
    });
    pSel.value = slot.ptPreset || "";
    pSel.onchange = () => {
      slot.ptPreset = pSel.value;
      chaosRenderCustomOverlay();
    };

    const lSel = document.createElement("select");
    lSel.className = "fsae-select";
    lSel.style.width = "100%";
    lSel.disabled = !isOn;
    const defOpt = document.createElement("option");
    defOpt.value = "";
    defOpt.textContent = meta ? `🚀 默认 (${VEHICLE_CLASSES.getLaunchMode(meta.launchMode).shortTag})` : "🚀 随车型默认";
    lSel.appendChild(defOpt);
    allLaunch.forEach(m => {
      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.name;
      lSel.appendChild(opt);
    });
    lSel.value = slot.launchMode || "";
    lSel.onchange = () => {
      slot.launchMode = lSel.value;
      chaosRenderCustomOverlay();
    };

    selRow.appendChild(vSel);
    selRow.appendChild(pSel);
    selRow.appendChild(lSel);

    const activePt = (slot.ptPreset && typeof POWERTRAIN_PRESETS !== "undefined" && POWERTRAIN_PRESETS[slot.ptPreset])
      ? POWERTRAIN_PRESETS[slot.ptPreset]
      : ((meta && meta.ptPreset && typeof POWERTRAIN_PRESETS !== "undefined") ? POWERTRAIN_PRESETS[meta.ptPreset] : null);
    const ptMassNote = activePt
      ? (activePt.architecture === "ice" ? "燃油轻量化(0.92x)" : (activePt.architecture === "ev" ? "纯电强扭高重(1.22x)" : "混动双擎配重(1.07x)"))
      : "";
    const descEl = document.createElement("div");
    descEl.style.cssText = "font-size:10.5px;color:#94a3b8;line-height:1.3;";
    descEl.textContent = activePt
      ? `${slot.ptPreset || (meta && meta.ptPreset) || ""} · ${activePt.drive.toUpperCase()} · ${ptMassNote}`
      : (meta ? `${meta.powerTag} | ${meta.suspTag}` : (prof.desc || ""));

    card.appendChild(hd);
    card.appendChild(selRow);
    card.appendChild(descEl);
    host.appendChild(card);
  }
}

function openChaosCustomOverlay() {
  if (typeof document === "undefined") return;
  _chaosHideResults();
  const ov = document.getElementById("chaosCustomOverlay");
  if (!ov) return;
  chaosRenderCustomOverlay();
  CHAOS_STAGE.customModalOpen = true;
  ov.classList.add("show");
}

function closeChaosCustomOverlay() {
  CHAOS_STAGE.customModalOpen = false;
  if (typeof document === "undefined") return;
  const ov = document.getElementById("chaosCustomOverlay");
  if (ov) ov.classList.remove("show");
}

function chaosApplyCustomPreset(presetId) {
  const tpl = CHAOS_LINEUP_PRESETS[presetId];
  if (!tpl) return;
  for (const k of Object.keys(tpl)) {
    CHAOS_STAGE.customRoster[k] = Object.assign({}, tpl[k]);
  }
  CHAOS_STAGE.vehType = "custom";
  chaosRenderCustomOverlay();
  syncChaosUI();
}

function closeChaosStage() {
  CHAOS_STAGE.active = false;
  if (_chaosRaf) { cancelAnimationFrame(_chaosRaf); _chaosRaf = null; }
  if (typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.silence();
  closeChaosCustomOverlay();
  _chaosHideResults();
  const modal = document.getElementById("chaosStageModal");
  if (modal) modal.classList.remove("show");
  if (typeof CAR3D_GL !== "undefined" && typeof CAR3D_GL.syncControlsUI === "function") CAR3D_GL.syncControlsUI();
  if (typeof drawAll === "function") drawAll();
}

function initChaosStageEvents() {
  document.querySelectorAll(".chaos-cam-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      CHAOS_STAGE.camMode = btn.dataset.ccam || "behind";
      CHAOS_STAGE.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
      syncChaosUI();
    });
  });
  document.querySelectorAll(".chaos-col-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      CHAOS_STAGE.playerLivery = btn.dataset.cliv || "green";
      if (typeof CAR3D_GL !== "undefined" && CAR3D_GL.setLivery === "function") CAR3D_GL.setLivery(CHAOS_STAGE.playerLivery);
      CHAOS_STAGE.cars.forEach(c => { c.isPlayer = (c.id === CHAOS_STAGE.playerLivery); });
      syncChaosUI();
    });
  });
  const selVeh = document.getElementById("chaosVehSelect");
  if (selVeh) selVeh.addEventListener("change", () => {
    CHAOS_STAGE.vehType = selVeh.value || "formula";
    if (CHAOS_STAGE.vehType === "custom") {
      chaosStartQualifyingParallel();
      CHAOS_STAGE.bannerMsg = "🎛️ 已开启自定义阵容模式，可点「选车混战」随时勾选出战车辆与搭配！";
      CHAOS_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 3600;
    } else {
      chaosStartQualifyingParallel();
    }
  });
  const btnCustom = document.getElementById("chaosCustomBtn");
  if (btnCustom) btnCustom.addEventListener("click", () => openChaosCustomOverlay());
  const btnCustomClose = document.getElementById("chaosCustomCloseBtn");
  if (btnCustomClose) btnCustomClose.addEventListener("click", () => closeChaosCustomOverlay());
  const btnCustomQual = document.getElementById("chaosCustomStartQualBtn");
  if (btnCustomQual) btnCustomQual.addEventListener("click", () => {
    CHAOS_STAGE.vehType = "custom";
    closeChaosCustomOverlay();
    chaosStartQualifyingParallel();
  });
  const btnCustomGrid = document.getElementById("chaosCustomStartGridBtn");
  if (btnCustomGrid) btnCustomGrid.addEventListener("click", () => {
    CHAOS_STAGE.vehType = "custom";
    closeChaosCustomOverlay();
    chaosStartGridLaunchParallel({ order: null });
  });
  document.querySelectorAll(".chaos-preset-btn").forEach(btn => {
    btn.addEventListener("click", () => chaosApplyCustomPreset(btn.dataset.cpreset || "allstars"));
  });
  const selLaps = document.getElementById("chaosLapsSelect");
  if (selLaps) selLaps.addEventListener("change", () => { CHAOS_STAGE.lapsTotal = Math.max(1, parseInt(selLaps.value || "2", 10)); syncChaosUI(); });
  const selSpd = document.getElementById("chaosSpeedSelect");
  if (selSpd) selSpd.addEventListener("change", () => { CHAOS_STAGE.timeScale = Math.max(0.5, parseFloat(selSpd.value || "1")); syncChaosUI(); });

  const btnSkip = document.getElementById("chaosSkipQualBtn");
  if (btnSkip) btnSkip.addEventListener("click", () => chaosStartGridLaunchParallel({ order: null }));
  const btnPlay = document.getElementById("chaosPlayBtn");
  if (btnPlay) btnPlay.addEventListener("click", () => { CHAOS_STAGE.playing = !CHAOS_STAGE.playing; syncChaosUI(); });
  const btnWide = document.getElementById("chaosWideBtn");
  if (btnWide) btnWide.addEventListener("click", () => { CHAOS_STAGE.wideMode = !CHAOS_STAGE.wideMode; syncChaosUI(); });
  const btnRep = document.getElementById("chaosReportBtn");
  if (btnRep) btnRep.addEventListener("click", () => openChaosResultsOverlay());
  const btnAuto = document.getElementById("chaosAutoBtn");
  if (btnAuto) btnAuto.addEventListener("click", () => { CHAOS_STAGE.autoPilot = !CHAOS_STAGE.autoPilot; syncChaosUI(); });
  const btnReset = document.getElementById("chaosResetBtn");
  if (btnReset) btnReset.addEventListener("click", () => chaosStartQualifyingParallel());

  const btnResQ = document.getElementById("chaosResQualBtn");
  if (btnResQ) btnResQ.addEventListener("click", () => chaosStartQualifyingParallel());
  const btnResR = document.getElementById("chaosResRandBtn");
  if (btnResR) btnResR.addEventListener("click", () => chaosStartGridLaunchParallel({ order: null }));
  const btnResC = document.getElementById("chaosResCloseBtn");
  if (btnResC) btnResC.addEventListener("click", () => _chaosHideResults());

  const btnNitro = document.getElementById("chaosNitroBtn");
  if (btnNitro) {
    btnNitro.addEventListener("mousedown", () => { CHAOS_STAGE.keys.boost = true; });
    btnNitro.addEventListener("mouseup", () => { CHAOS_STAGE.keys.boost = false; });
    btnNitro.addEventListener("mouseleave", () => { CHAOS_STAGE.keys.boost = false; });
  }

  window.addEventListener("keydown", (e) => {
    if (!CHAOS_STAGE.active) return;
    const k = e.key.toLowerCase();
    if (k === "w" || e.key === "ArrowUp") CHAOS_STAGE.keys.w = true;
    if (k === "s" || e.key === "ArrowDown") CHAOS_STAGE.keys.s = true;
    if (k === "a" || e.key === "ArrowLeft") CHAOS_STAGE.keys.a = true;
    if (k === "d" || e.key === "ArrowRight") CHAOS_STAGE.keys.d = true;
    if (e.key === " ") CHAOS_STAGE.keys.space = true;
    if (e.key === "Shift" || k === "f") CHAOS_STAGE.keys.boost = true;
    if (k === "r") chaosStartQualifyingParallel();
    if (k === "v") { CHAOS_STAGE.wideMode = !CHAOS_STAGE.wideMode; syncChaosUI(); }
    if (e.key === "Escape") closeChaosStage();
  });
  window.addEventListener("keyup", (e) => {
    if (!CHAOS_STAGE.active) return;
    const k = e.key.toLowerCase();
    if (k === "w" || e.key === "ArrowUp") CHAOS_STAGE.keys.w = false;
    if (k === "s" || e.key === "ArrowDown") CHAOS_STAGE.keys.s = false;
    if (k === "a" || e.key === "ArrowLeft") CHAOS_STAGE.keys.a = false;
    if (k === "d" || e.key === "ArrowRight") CHAOS_STAGE.keys.d = false;
    if (e.key === " ") CHAOS_STAGE.keys.space = false;
    if (e.key === "Shift" || k === "f") CHAOS_STAGE.keys.boost = false;
  });

  const cv = document.getElementById("chaosCanvas");
  if (cv && typeof STAGE_SHARED !== "undefined" && STAGE_SHARED.bindOrbitCamera) {
    STAGE_SHARED.bindOrbitCamera(cv, () => CHAOS_STAGE.camOrbit, (v) => { CHAOS_STAGE.camOrbit = v; }, () => CHAOS_STAGE.active);
  }
}

if (typeof window !== "undefined") {
  window.CHAOS_STAGE = CHAOS_STAGE;
  window.chaosBuildRace = chaosBuildRace;
  window.chaosStartQualifying = chaosStartQualifying;
  window.chaosStartGridLaunch = chaosStartGridLaunch;
  window.chaosStartQualifyingParallel = chaosStartQualifyingParallel;
  window.chaosStartGridLaunchParallel = chaosStartGridLaunchParallel;
  window.chaosWarmCapabilities = chaosWarmCapabilities;
  window.chaosStepSimulation = chaosStepSimulation;
  window.chaosBuildPostRaceSummary = chaosBuildPostRaceSummary;
  window.openChaosResultsOverlay = openChaosResultsOverlay;
  window.openChaosCustomOverlay = openChaosCustomOverlay;
  window.closeChaosCustomOverlay = closeChaosCustomOverlay;
  window.chaosApplyCustomPreset = chaosApplyCustomPreset;
  window.chaosRenderCustomOverlay = chaosRenderCustomOverlay;
  window.openChaosStage = openChaosStage;
  window.closeChaosStage = closeChaosStage;
  window.initChaosStageEvents = initChaosStageEvents;
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initChaosStageEvents);
    else initChaosStageEvents();
  }
}
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ CHAOS_CAMS_CONFIG, CHAOS_STAGE, CHAOS_LINEUP_PRESETS, _chaosActiveOrder, _chaosMatMul3, _chaosPrepareCarConfig, _chaosSpawnCarObj, _chaosInitQualifying, _chaosInitGrid, _chaosHideResults, chaosStartQualifying, chaosStartGridLaunch, _chaosPrepToken, chaosBuildRace, _chaosEmitSparks, _chaosPlayerCar, _chaosUpdateCarLoopAndPos, _chaosFinalizeRace, _chaosEffectiveFinishTime, _chaosUpdateSlalomAndZone, _chaosHandleCarHazards, chaosStepSimulation, _chaosCar3DPose, _chaosDraw3DCones, _chaosDraw3DObstacles, renderChaosScene, _renderChaosQualResultCard, _renderChaosFiveLightsGantry, _renderChaosLeaderboard, _renderChaosMinimap, chaosBuildPostRaceSummary, _chaosDrawChartAxes, _chaosDrawTelemetryCharts, _chaosRenderCmpCards, openChaosResultsOverlay, syncChaosUI, updateChaosHUD, _chaosSyncAudio, _chaosRaf, openChaosStage, chaosRenderCustomOverlay, openChaosCustomOverlay, closeChaosCustomOverlay, chaosApplyCustomPreset, closeChaosStage, initChaosStageEvents });
