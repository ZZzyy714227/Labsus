/* ============================================================================
 * LABSUS · 24b-fsae-stage.js
 * 大学生方程式动态赛场控制器 (FSAE_STAGE, Step, 3D Render, HUD, Events)
 * ============================================================================ */
/* ============================================================================
 * 6. 大学生方程式动态赛场控制器 (FSAE_STAGE)
 * ============================================================================ */
const FSAE_CAMS_CONFIG = {
  behind:  { dx: 0,     dy: -3800, dz: 1150, lookDy: 1200, lookDz: 320, fov: 1.55 },
  cockpit: { dx: 0,     dy: -120,  dz: 660,  lookDy: 2600, lookDz: 340, fov: 1.28 },
  nose:    { dx: 0,     dy: 1650,  dz: 420,  lookDy: -300, lookDz: 220, fov: 1.55 },
  wheel:   { dx: 1550,  dy: 900,   dz: 360,  lookDy: 400,  lookDz: 240, fov: 1.85 },
  aerial:  { dx: 0,     dy: -8000, dz: 28000, lookDy: 0,   lookDz: 0,   fov: 1.35 }
};

const FSAE_STAGE = {
  active: false,
  headless: false,       // true ⇒ 批量分析（25-full-report.js）：跳过 3D 场景重建 / 悬架驱动 / DOM 同步
  playing: true,
  autoPilot: true,
  event: "accel",        // "accel" | "skidpad" | "slalom" | "dlc" | "trail_brake" | "autocross" | "combined"
  activeSubEvent: "accel", // actual running event when in combined mode
  autocrossTrack: "fsg", // "fsg" | "fsi" | "fsc_std" | "tech_esses" | "fsc_endurance"
  surfaceMode: "dry",    // "dry" | "wet_patch" | "bumpy_airfield"
  mu: 1.35,
  timeScale: 1.0,
  camMode: "behind",
  camOrbit: { az: 0, elv: 0, distFactor: 1.0 },
  keys: { w: false, s: false, a: false, d: false, space: false },
  lastTime: 0,
  cachedScene: null,
  prevVehType: null,
  path: null,
  eng: null,
  pilot: null,
  simTime: 0,
  phaseTimer: 0,
  combinedQueue: ["accel", "skidpad", "autocross"],
  combinedIdx: 0,
  combinedHoldT: 0,
  bannerMsg: "",
  bannerUntil: 0,

  // Live run telemetry & official scorecard
  run: {
    started: false,
    finished: false,
    startTime: 0,
    elapsed: 0,
    coneHits: 0,
    peakAxG: 0,
    peakAyG: 0,
    peakAyR: 0,
    peakAyL: 0,
    peakSpeedKmh: 0,
    trapSpeedKmh: 0,
    t0_100: null,
    brakeDist: null,
    // Skidpad split stamps
    tR2Start: null, tR2: null,
    tL2Start: null, tL2: null,
    lastS: 0,
    // Autocross splits
    lap: 0,
    lapStartTime: 0,
    bestLap: null,
    lastLap: null,
    maxBetaDeg: 0,
    entryKmh: 0,
    peakCombG: 0,
    sectorTimes: [null, null, null, null],
    _curSector: 1,
    _secStartTime: 0
  },

  scores: {
    accel:       { rawTime: null, penalty: 0, finalTime: null, pts: 0, trapKmh: 0, coneHits: 0 },
    skidpad:     { tRight: null, tLeft: null, rawTime: null, penalty: 0, finalTime: null, pts: 0, peakAyG: 0, coneHits: 0 },
    slalom:      { rawTime: null, penalty: 0, finalTime: null, avgKmh: 0, peakAyG: 0, peakYawRateDegS: 0, coneHits: 0 },
    dlc:         { rawTime: null, penalty: 0, finalTime: null, entryKmh: 0, exitKmh: 0, peakAyG: 0, peakYawRateDegS: 0, maxBetaDeg: 0, coneHits: 0 },
    trail_brake: { rawTime: null, penalty: 0, finalTime: null, entryKmh: 0, peakCombG: 0, peakAyG: 0, maxBetaDeg: 0, coneHits: 0 },
    autocross:   { trackId: "fsg", rawTime: null, penalty: 0, finalTime: null, pts: 0, coneHits: 0, sectors: null }
  }
};

function _fsaeGetCapFn() {
  try {
    if (typeof CAR_CAPABILITY !== "undefined" && typeof CAR_CAPABILITY.forPath === "function" &&
        typeof S !== "undefined" && S && S.carEnvelope !== false) {
      const cap = CAR_CAPABILITY.forPath();
      if (cap && typeof cap.lateral === "function") return cap;
    }
  } catch (e) {}
  return null;
}

function buildFsaePath(eventId, trackId, mu, surfaceMode) {
  const capFn = _fsaeGetCapFn();
  const surf = surfaceMode || FSAE_STAGE.surfaceMode || "dry";
  let p;
  if (eventId === "accel") p = new FsaeAccelPath(mu);
  else if (eventId === "skidpad") p = new FsaeSkidpadPath(mu, capFn);
  else if (eventId === "slalom") p = new FsaeSlalomPath(mu, capFn);
  else if (eventId === "dlc") p = new FsaeDlcPath(mu, surf);
  else if (eventId === "trail_brake") p = new FsaeTrailBrakePath(mu, capFn, surf);
  else p = new FsaeAutocrossPath(trackId || FSAE_STAGE.autocrossTrack, mu, capFn);
  if (p && typeof p.setSurfaceMode === "function") p.setSurfaceMode(surf);
  return p;
}

function _fsaeResetRunState() {
  FSAE_STAGE.simTime = 0;
  FSAE_STAGE.combinedHoldT = 0;
  FSAE_STAGE.run = {
    started: false, finished: false, startTime: 0, elapsed: 0,
    coneHits: 0, peakAxG: 0, peakAyG: 0, peakAyR: 0, peakAyL: 0,
    peakYawRateDegS: 0, maxBetaDeg: 0, entryKmh: 0, peakCombG: 0,
    peakSpeedKmh: 0, trapSpeedKmh: 0, t0_100: null, brakeDist: null,
    tR2Start: null, tR2: null, tL2Start: null, tL2: null,
    lastS: 0, lap: 0, lapStartTime: 0, bestLap: null, lastLap: null,
    sectorTimes: [null, null, null, null], _curSector: 1, _secStartTime: 0
  };
}

function fsaeBuildSubEvent(subEvent) {
  FSAE_STAGE.activeSubEvent = subEvent;
  FSAE_STAGE.path = buildFsaePath(subEvent, FSAE_STAGE.autocrossTrack, FSAE_STAGE.mu, FSAE_STAGE.surfaceMode);
  const st0 = FSAE_STAGE.path.startState || { X: 0, Y: 0, psi: 0, u: 0 };
  const uInit = (subEvent === "slalom" || subEvent === "dlc") ? 6.0
    : ((subEvent === "autocross" || subEvent === "trail_brake") ? 4.5 : (subEvent === "skidpad" ? 3.0 : 0.0));
  if (typeof POWERTRAIN !== "undefined" && typeof POWERTRAIN.resetState === "function") {
    POWERTRAIN.resetState();
  }
  const stageCfg = (typeof S !== "undefined" && S) ? Object.assign({}, S, { launchActive: (subEvent === "accel") }) : S;
  FSAE_STAGE.eng = new VehicleDynamics15DOF(stageCfg, SIM, uInit);
  const reF = FSAE_STAGE.eng.ReF || 0.255;
  const reR = FSAE_STAGE.eng.ReR || 0.255;
  Object.assign(FSAE_STAGE.eng.state, {
    X: st0.X, Y: st0.Y, Z: 0,
    phi: 0, theta: 0, psi: st0.psi,
    u: uInit, v: 0, w: 0, p: 0, q: 0, r: 0,
    omega: { FL: uInit / reF, FR: uInit / reF, RL: uInit / reR, RR: uInit / reR }
  });
  FSAE_STAGE.pilot = new UniversalAutoPilot(S);
  FSAE_STAGE.pilot.setPath(FSAE_STAGE.path);
  FSAE_STAGE.pilot.eng = FSAE_STAGE.eng;
  FSAE_STAGE.pilot.active = FSAE_STAGE.autoPilot;
  // Tighter lateral tracking on narrow cone courses, slalom and ISO double lane change
  FSAE_STAGE.pilot.kLat = (subEvent === "slalom" || subEvent === "dlc") ? 3.6
    : (subEvent === "skidpad" ? 3.5 : ((subEvent === "autocross" || subEvent === "trail_brake") ? 3.4 : 1.8));
  FSAE_STAGE.path.resetCones();
  _fsaeResetRunState();
  if (!FSAE_STAGE.headless && typeof window !== "undefined") {
    window._tireSpinAngles = { FL: 0, FR: 0, RL: 0, RR: 0 };
  }
  if (subEvent === "autocross") {
    FSAE_STAGE.run.started = true;
    FSAE_STAGE.run.startTime = 0;
    FSAE_STAGE.run.lapStartTime = 0;
  }
  if (!FSAE_STAGE.headless && typeof buildScenePRO === "function") {
    try { FSAE_STAGE.cachedScene = buildScenePRO(); } catch (e) {}
  }
  if (!FSAE_STAGE.headless) syncFsaeUI();
}

function fsaeSwitchEvent(ev) {
  FSAE_STAGE.event = ev;
  if (ev === "combined") {
    FSAE_STAGE.combinedIdx = 0;
    FSAE_STAGE.scores.accel = { rawTime: null, penalty: 0, finalTime: null, pts: 0, trapKmh: 0, coneHits: 0 };
    FSAE_STAGE.scores.skidpad = { tRight: null, tLeft: null, rawTime: null, penalty: 0, finalTime: null, pts: 0, peakAyG: 0, coneHits: 0 };
    FSAE_STAGE.scores.autocross = { trackId: FSAE_STAGE.autocrossTrack, rawTime: null, penalty: 0, finalTime: null, pts: 0, coneHits: 0 };
    FSAE_STAGE.bannerMsg = "🏆 三项组合联测启动：第 1/3 项 · 75m 直线加速赛";
    FSAE_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 3200;
    fsaeBuildSubEvent("accel");
  } else {
    fsaeBuildSubEvent(ev);
  }
}

function fsaeSwitchAutocrossTrack(trackId) {
  if (!FSAE_AUTOCROSS_META[trackId]) return;
  FSAE_STAGE.autocrossTrack = trackId;
  if (FSAE_STAGE.activeSubEvent === "autocross") {
    fsaeBuildSubEvent("autocross");
  } else {
    syncFsaeUI();
  }
}

function fsaeSwitchVehicle(vtype) {
  if (typeof loadVehiclePreset === "function" && VEHICLE_PRESETS && VEHICLE_PRESETS[vtype]) {
    loadVehiclePreset(vtype, { applyPowertrain: true, playStarter: true });
    fsaeBuildSubEvent(FSAE_STAGE.activeSubEvent);
  }
}

/* ============================================================================
 * 7. 单步仿真逻辑（独立可供 Headless 单元测试调用）
 * ============================================================================ */
function fsaeStepSimulation(dt) {
  if (!FSAE_STAGE.eng || !FSAE_STAGE.path) return null;
  const eng = FSAE_STAGE.eng;
  const path = FSAE_STAGE.path;
  const sub = FSAE_STAGE.activeSubEvent;
  const run = FSAE_STAGE.run;

  const isManual = (FSAE_STAGE.keys.w || FSAE_STAGE.keys.s || FSAE_STAGE.keys.a || FSAE_STAGE.keys.d || FSAE_STAGE.keys.space);
  let ctrl = { steer: 0, throttle: 0, brake: 0 };
  if (isManual) {
    FSAE_STAGE.autoPilot = false;
    if (FSAE_STAGE.pilot) FSAE_STAGE.pilot.active = false;
    if (FSAE_STAGE.keys.a) ctrl.steer -= 18;
    if (FSAE_STAGE.keys.d) ctrl.steer += 18;
    if (FSAE_STAGE.keys.w) ctrl.throttle = 1.0;
    if (FSAE_STAGE.keys.s || FSAE_STAGE.keys.space) ctrl.brake = 1.0;
  } else if (FSAE_STAGE.autoPilot && FSAE_STAGE.pilot) {
    FSAE_STAGE.pilot.active = true;
    ctrl = FSAE_STAGE.pilot.drive(eng.state, dt);
    // Standing launch boost for 75m Acceleration so standing start launches decisively
    if (sub === "accel" && eng.state.Y < path.timedLength) {
      ctrl.throttle = 1.0;
      ctrl.brake = 0.0;
    } else if ((sub === "accel" || sub === "slalom") && eng.state.Y >= path.timedLength) {
      ctrl.throttle = 0.0;
      ctrl.brake = eng.state.u > 0.25 ? (sub === "slalom" ? 0.90 : 0.92) : 1.0;
    } else if (sub === "dlc" && eng.state.Y >= (path.exitGateY || 99.0) + 2.0) {
      ctrl.throttle = 0.0;
      ctrl.brake = eng.state.u > 0.25 ? 0.92 : 1.0;
    }
  }

  const prevY = eng.state.Y;
  const prevT = FSAE_STAGE.simTime;
  const env = {
    grade: 0,
    path,
    bumpNoise: 0,
    roadIso: (typeof stageRoadIso === "function") ? stageRoadIso() : null
  };
  eng.step(ctrl, env, dt);
  FSAE_STAGE.simTime += dt;

  const st = eng.state;
  const tel = eng.telemetry || {};
  const _wasFinished = !!run.finished;
  const spdKmh = st.u * 3.6;
  if (spdKmh > run.peakSpeedKmh) run.peakSpeedKmh = spdKmh;
  const axG = Math.abs(tel.ax || 0);
  const ayG = Math.abs(tel.ay || 0);
  if (axG > run.peakAxG) run.peakAxG = axG;
  if (ayG > run.peakAyG) run.peakAyG = ayG;
  const yawRateDegS = Math.abs(st.r || 0) * 180 / Math.PI;
  if (yawRateDegS > run.peakYawRateDegS) run.peakYawRateDegS = yawRateDegS;
  const betaDeg = (st.u > 2.5) ? Math.abs(Math.atan2(st.v || 0, st.u) * 180 / Math.PI) : 0;
  if (betaDeg > (run.maxBetaDeg || 0)) run.maxBetaDeg = betaDeg;

  // Cone collision check (OBB using actual vehicle width & wheelbase)
  const vehW = (S && S.front && S.front.hp && S.front.hp.WC) ? (Math.abs(S.front.hp.WC[0]) * 2 / 1000 + 0.18) : 1.42;
  const vehL = ((S && S.wb) ? S.wb / 1000 : 1.62) + 1.15;
  const newHits = path.checkConeCollisions(st.X, st.Y, st.psi, vehW, vehL);
  if (newHits > 0) {
    run.coneHits += newHits;
    if (!FSAE_STAGE.headless && typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.playConeHit(st.u);
  }
  if (!FSAE_STAGE.headless && (tel.bottomOutWheels || 0) > 0 && typeof LABSUS_AUDIO !== "undefined") {
    LABSUS_AUDIO.playBottomOut(0.45);
  }

  const tp = path.getLookahead(st.X, st.Y, st.u);
  if ((sub === "autocross" || sub === "trail_brake") && tp && tp.sector && run.sectorTimes) {
    if (tp.sector > run._curSector && run._curSector >= 1 && run._curSector <= 4) {
      run.sectorTimes[run._curSector - 1] = FSAE_STAGE.simTime - (run._secStartTime || 0);
      run._curSector = tp.sector;
      run._secStartTime = FSAE_STAGE.simTime;
    }
  }

  // ---- Event-specific Timing & Scoring ----
  if (sub === "accel") {
    if (!run.started && st.Y >= 0.0) {
      const frac = (st.Y - prevY) > 1e-6 ? Math.max(0, Math.min(1, (0.0 - prevY) / (st.Y - prevY))) : 0;
      run.started = true;
      run.startTime = prevT + frac * dt;
    }
    if (run.started && !run.finished) {
      run.elapsed = FSAE_STAGE.simTime - run.startTime;
      if (run.t0_100 === null && spdKmh >= 100.0) run.t0_100 = run.elapsed;
      if (st.Y >= path.timedLength) {
        const frac = (st.Y - prevY) > 1e-6 ? Math.max(0, Math.min(1, (path.timedLength - prevY) / (st.Y - prevY))) : 1;
        const finT = prevT + frac * dt;
        run.elapsed = finT - run.startTime;
        run.trapSpeedKmh = spdKmh;
        run.finished = true;
        const pen = run.coneHits * 2.0;
        const finalT = run.elapsed + pen;
        const pts = computeFsaeAccelScore(finalT);
        FSAE_STAGE.scores.accel = {
          rawTime: run.elapsed, penalty: pen, finalTime: finalT,
          pts, trapKmh: run.trapSpeedKmh, coneHits: run.coneHits
        };
      }
    } else if (run.finished && run.brakeDist === null && st.u < 0.35) {
      run.brakeDist = Math.max(0, st.Y - path.timedLength);
    }
  } else if (sub === "slalom") {
    if (!run.started && st.Y >= 0.0) {
      const frac = (st.Y - prevY) > 1e-6 ? Math.max(0, Math.min(1, (0.0 - prevY) / (st.Y - prevY))) : 0;
      run.started = true;
      run.startTime = prevT + frac * dt;
    }
    if (run.started && !run.finished) {
      run.elapsed = FSAE_STAGE.simTime - run.startTime;
      if (st.Y >= path.timedLength) {
        const frac = (st.Y - prevY) > 1e-6 ? Math.max(0, Math.min(1, (path.timedLength - prevY) / (st.Y - prevY))) : 1;
        const finT = prevT + frac * dt;
        run.elapsed = finT - run.startTime;
        run.finished = true;
        const pen = run.coneHits * 2.0;
        const finalT = run.elapsed + pen;
        const avgKmh = (path.timedLength / Math.max(0.1, run.elapsed)) * 3.6;
        FSAE_STAGE.scores.slalom = {
          rawTime: run.elapsed, penalty: pen, finalTime: finalT,
          avgKmh, peakAyG: run.peakAyG, peakYawRateDegS: run.peakYawRateDegS,
          coneHits: run.coneHits
        };
      }
    } else if (run.finished && run.brakeDist === null && st.u < 0.35) {
      run.brakeDist = Math.max(0, st.Y - path.timedLength);
    }
  } else if (sub === "dlc") {
    if (!run.started && st.Y >= path.entryGateY) {
      const frac = (st.Y - prevY) > 1e-6 ? Math.max(0, Math.min(1, (path.entryGateY - prevY) / (st.Y - prevY))) : 0;
      run.started = true;
      run.startTime = prevT + frac * dt;
      run.entryKmh = spdKmh;
    }
    if (run.started && !run.finished) {
      run.elapsed = FSAE_STAGE.simTime - run.startTime;
      if (st.Y >= path.exitGateY) {
        const frac = (st.Y - prevY) > 1e-6 ? Math.max(0, Math.min(1, (path.exitGateY - prevY) / (st.Y - prevY))) : 1;
        const finT = prevT + frac * dt;
        run.elapsed = finT - run.startTime;
        run.finished = true;
        const pen = run.coneHits * 2.0;
        const finalT = run.elapsed + pen;
        FSAE_STAGE.scores.dlc = {
          rawTime: run.elapsed, penalty: pen, finalTime: finalT,
          entryKmh: run.entryKmh || spdKmh, exitKmh: spdKmh,
          peakAyG: run.peakAyG, peakYawRateDegS: run.peakYawRateDegS,
          maxBetaDeg: run.maxBetaDeg || 0, coneHits: run.coneHits
        };
      }
    } else if (run.finished && run.brakeDist === null && st.u < 0.35) {
      run.brakeDist = Math.max(0, st.Y - path.exitGateY);
    }
  } else if (sub === "trail_brake") {
    const curS = tp.s;
    if (!run.started && st.Y >= 0.0) {
      const frac = (st.Y - prevY) > 1e-6 ? Math.max(0, Math.min(1, (0.0 - prevY) / (st.Y - prevY))) : 0;
      run.started = true;
      run.startTime = prevT + frac * dt;
    }
    if (run.started && !run.finished) {
      run.elapsed = FSAE_STAGE.simTime - run.startTime;
      run.entryKmh = Math.max(run.entryKmh || 0, spdKmh);
      const combG = Math.hypot(tel && tel.ax ? tel.ax : 0, ayG);
      if (combG > (run.peakCombG || 0)) run.peakCombG = combG;
      if (curS >= path.finishS) {
        if (run.sectorTimes && run._curSector === 4 && run.sectorTimes[3] === null) {
          run.sectorTimes[3] = FSAE_STAGE.simTime - (run._secStartTime || 0);
        }
        run.finished = true;
        const pen = run.coneHits * 2.0;
        const finalT = run.elapsed + pen;
        FSAE_STAGE.scores.trail_brake = {
          rawTime: run.elapsed, penalty: pen, finalTime: finalT,
          entryKmh: run.entryKmh || spdKmh,
          peakCombG: run.peakCombG || 0,
          peakAyG: run.peakAyG,
          maxBetaDeg: run.maxBetaDeg || 0,
          coneHits: run.coneHits
        };
      }
    }
  } else if (sub === "skidpad") {
    const curS = tp.s;
    if (tp.phase === "R_LAP2" && ayG > run.peakAyR) run.peakAyR = ayG;
    if (tp.phase === "L_LAP2" && ayG > run.peakAyL) run.peakAyL = ayG;

    if (!run.started && curS >= path.sEnterR) {
      run.started = true;
      run.startTime = FSAE_STAGE.simTime;
    }
    if (run.started && !run.finished) {
      run.elapsed = FSAE_STAGE.simTime - run.startTime;
      if (run.tR2Start === null && curS >= path.sStartR2) run.tR2Start = FSAE_STAGE.simTime;
      if (run.tR2 === null && run.tR2Start !== null && curS >= path.sEndR2) {
        run.tR2 = FSAE_STAGE.simTime - run.tR2Start;
      }
      if (run.tL2Start === null && curS >= path.sStartL2) run.tL2Start = FSAE_STAGE.simTime;
      if (run.tL2 === null && run.tL2Start !== null && curS >= path.sEndL2) {
        run.tL2 = FSAE_STAGE.simTime - run.tL2Start;
        run.finished = true;
        const rawAvg = 0.5 * ((run.tR2 || 6.0) + run.tL2);
        const pen = run.coneHits * 0.125;
        const finalT = rawAvg + pen;
        const pts = computeFsaeSkidpadScore(finalT);
        FSAE_STAGE.scores.skidpad = {
          tRight: run.tR2, tLeft: run.tL2, rawTime: rawAvg,
          penalty: pen, finalTime: finalT, pts,
          peakAyG: Math.max(run.peakAyR, run.peakAyL, run.peakAyG),
          coneHits: run.coneHits
        };
      }
    }
    run.lastS = curS;
  } else if (sub === "autocross") {
    const curS = tp.s;
    run.elapsed = FSAE_STAGE.simTime - run.lapStartTime;
    if (run.lastS > path.totalLength * 0.85 && curS < path.totalLength * 0.15 && run.elapsed > 8.0) {
      if (run.sectorTimes && run._curSector === 4 && run.sectorTimes[3] === null) {
        run.sectorTimes[3] = FSAE_STAGE.simTime - (run._secStartTime || 0);
      }
      run.lap++;
      run.lastLap = run.elapsed;
      const pen = run.coneHits * 2.0;
      const finalT = run.lastLap + pen;
      if (run.bestLap === null || finalT < run.bestLap) {
        run.bestLap = finalT;
        const pts = computeFsaeAutocrossScore(finalT, FSAE_STAGE.autocrossTrack);
        FSAE_STAGE.scores.autocross = {
          trackId: FSAE_STAGE.autocrossTrack,
          rawTime: run.lastLap, penalty: pen, finalTime: finalT,
          pts, coneHits: run.coneHits,
          sectors: run.sectorTimes ? run.sectorTimes.slice() : null
        };
      }
      run.finished = true;
      run.lapStartTime = FSAE_STAGE.simTime;
      run._curSector = 1;
      run._secStartTime = FSAE_STAGE.simTime;
    }
    run.lastS = curS;
  }
  if (!_wasFinished && run.finished && !FSAE_STAGE.headless && typeof LABSUS_AUDIO !== "undefined") {
    LABSUS_AUDIO.playFinishChime();
  }

  // Combined 3-Event Competition auto-advance
  if (FSAE_STAGE.event === "combined" && run.finished) {
    const readyToAdvance = (sub === "accel" && (st.u < 0.8 || FSAE_STAGE.combinedHoldT > 2.2))
      || (sub === "skidpad" && (st.u < 1.2 || FSAE_STAGE.combinedHoldT > 2.0))
      || (sub === "autocross");
    if (readyToAdvance) {
      FSAE_STAGE.combinedHoldT += dt;
      if (FSAE_STAGE.combinedHoldT >= 1.6) {
        const nextIdx = FSAE_STAGE.combinedIdx + 1;
        if (nextIdx < FSAE_STAGE.combinedQueue.length) {
          FSAE_STAGE.combinedIdx = nextIdx;
          const nextEv = FSAE_STAGE.combinedQueue[nextIdx];
          const names = { accel: "75m 直线加速赛", skidpad: "八字绕环赛 (Skidpad)", autocross: "单圈赛 (Autocross)" };
          FSAE_STAGE.bannerMsg = `🏆 组合联测切换：第 ${nextIdx + 1}/3 项 · ${names[nextEv]}`;
          FSAE_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 3200;
          fsaeBuildSubEvent(nextEv);
        } else if (FSAE_STAGE.combinedHoldT < 1.8) {
          const totPts = (FSAE_STAGE.scores.accel.pts || 0) + (FSAE_STAGE.scores.skidpad.pts || 0) + (FSAE_STAGE.scores.autocross.pts || 0);
          FSAE_STAGE.bannerMsg = `🏁 三项组合联测完赛！动态总分 ${totPts.toFixed(1)} / 275.0 分`;
          FSAE_STAGE.bannerUntil = (typeof performance !== "undefined" ? performance.now() : 0) + 6000;
        }
      }
    }
  }

  // Drive live 4-corner 3D suspension rack & wheel travel (skipped in headless batch analysis)
  if (!FSAE_STAGE.headless && tel && tel.tr) {
    STAGE_SHARED.syncVehicleMesh(tel, ctrl.steer, {
      rackScale: 1.15, swScale: 4.5, alwaysMirror: true,
      limF: (typeof SIM !== "undefined" && SIM && SIM.limF) || undefined,
      limR: (typeof SIM !== "undefined" && SIM && SIM.limR) || undefined
    });
  }
  if (!FSAE_STAGE.headless && typeof window !== "undefined" && st && st.omega) {
    STAGE_SHARED.integrateTireSpin(st, dt, 0.255);
  }

  return { st, tel, ctrl, tp };
}

/* ============================================================================
 * 8. 3D 赛场渲染器 (空军机场式 FSAE 沥青试车坪 + 蓝/黄/橙桩桶 + WebGL 方程式赛车 + 鸟瞰雷达)
 * ============================================================================ */
function renderFsaeScene(st, tel, ctrl) {
  const cv = document.getElementById("fsaeCanvas");
  if (!cv) return;
  const ctx = cv.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== cv.clientWidth * dpr || cv.height !== cv.clientHeight * dpr) {
    cv.width = cv.clientWidth * dpr;
    cv.height = cv.clientHeight * dpr;
  }
  const w = cv.width / dpr, h = cv.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Crisp Daylight Airfield Sky & Tarmac Horizon
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, "#3b669e");
  skyGrad.addColorStop(0.35, "#8cb5db");
  skyGrad.addColorStop(0.47, "#cedfeb");
  skyGrad.addColorStop(0.49, "#2d3540");
  skyGrad.addColorStop(1, "#1e242d");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // 2. Camera Matrix
  const camCfg = FSAE_CAMS_CONFIG[FSAE_STAGE.camMode] || FSAE_CAMS_CONFIG.behind;
  const { dx: cam_dx, dy: cam_dy, dz: cam_dz } = STAGE_SHARED.computeOrbitOffset(camCfg, FSAE_STAGE.camOrbit);

  const carX_mm = st.X * 1000, carY_mm = st.Y * 1000, carYaw = st.psi || 0;
  let E_x, E_y, E_z, look_x, look_y, look_z;
  if (FSAE_STAGE.camMode === "aerial") {
    E_x = carX_mm + cam_dx;
    E_y = carY_mm + cam_dy;
    E_z = Math.max(9000, cam_dz);
    look_x = carX_mm; look_y = carY_mm; look_z = 0;
  } else {
    const cY = Math.cos(carYaw), sY = Math.sin(carYaw);
    E_x = carX_mm + (-sY * cam_dy + cY * cam_dx);
    E_y = carY_mm + (cY * cam_dy + sY * cam_dx);
    E_z = Math.max(150, cam_dz);
    look_x = carX_mm + (-sY * camCfg.lookDy);
    look_y = carY_mm + (cY * camCfg.lookDy);
    look_z = camCfg.lookDz || 320;
  }

  const fovDist = Math.min(w, h) * (camCfg.fov || 1.5);
  const { fw, rt, up, projFast } = STAGE_SHARED.createProjector(
    [E_x, E_y, E_z], [look_x, look_y, look_z], [0, 0, 1], w, h, fovDist, 90
  );

  // 3. Airfield Concrete Pad Grid around vehicle
  const gridStep = 10000; // 10m slabs
  const gx0 = Math.floor(carX_mm / gridStep) * gridStep;
  const gy0 = Math.floor(carY_mm / gridStep) * gridStep;
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  for (let gx = gx0 - 80000; gx <= gx0 + 80000; gx += gridStep) {
    const a = projFast(gx, gy0 - 80000, 0), b = projFast(gx, gy0 + 80000, 0);
    if (a && b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  }
  for (let gy = gy0 - 80000; gy <= gy0 + 80000; gy += gridStep) {
    const a = projFast(gx0 - 80000, gy, 0), b = projFast(gx0 + 80000, gy, 0);
    if (a && b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  }

  // 4. Render Track Ribbon & Chalk Markings
  const path = FSAE_STAGE.path;
  if (path && path.pts && path.pts.length > 2) {
    const pts = path.pts;
    const hwMmDefault = (path.halfWidth || 1.65) * 1000;
    const closed = (path.eventType === "autocross");
    const step = (pts.length > 350) ? 2 : 1;
    const totalSeg = closed ? pts.length : pts.length - step;
    for (let i = 0; i < totalSeg; i += step) {
      const a = pts[i];
      const b = pts[(i + step) % pts.length];
      if (!closed && i + step >= pts.length) break;
      const dx = a.x * 1000 - carX_mm, dy = a.y * 1000 - carY_mm;
      if (dx * dx + dy * dy > 150000 * 150000) continue;
      const axMm = (a.ribbonCenterX !== undefined ? a.ribbonCenterX : a.x) * 1000;
      const bxMm = (b.ribbonCenterX !== undefined ? b.ribbonCenterX : b.x) * 1000;
      const ayMm = (a.ribbonCenterY !== undefined ? a.ribbonCenterY : a.y) * 1000;
      const byMm = (b.ribbonCenterY !== undefined ? b.ribbonCenterY : b.y) * 1000;
      const hwA = (a.ribbonHalfWidth !== undefined ? a.ribbonHalfWidth * 1000 : hwMmDefault);
      const hwB = (b.ribbonHalfWidth !== undefined ? b.ribbonHalfWidth * 1000 : hwMmDefault);
      const nxA = (a.ribbonNx !== undefined) ? a.ribbonNx : a.nx;
      const nyA = (a.ribbonNy !== undefined) ? a.ribbonNy : a.ny;
      const nxB = (b.ribbonNx !== undefined) ? b.ribbonNx : b.nx;
      const nyB = (b.ribbonNy !== undefined) ? b.ribbonNy : b.ny;
      const p1 = projFast(axMm - nxA * hwA, ayMm - nyA * hwA, 1);
      const p2 = projFast(axMm + nxA * hwA, ayMm + nyA * hwA, 1);
      const p3 = projFast(bxMm + nxB * hwB, byMm + nyB * hwB, 1);
      const p4 = projFast(bxMm - nxB * hwB, byMm - nyB * hwB, 1);
      if (p1 && p2 && p3 && p4) {
        ctx.beginPath();
        ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(p4[0], p4[1]);
        ctx.closePath();
        const isWet = (path.surfaceMode === "wet_patch" && (Math.sin(a.x * 0.13 + a.y * 0.09) + 0.45 * Math.cos(a.x * 0.07 - a.y * 0.16)) > 0.55);
        ctx.fillStyle = isWet ? "rgba(30, 64, 110, 0.86)" : (((i / step) % 2 === 0) ? "rgba(22, 27, 34, 0.88)" : "rgba(27, 33, 42, 0.88)");
        ctx.fill();
      }
      // Subtle chalk racing guide line
      const c1 = projFast(a.refX * 1000, a.refY * 1000, 3);
      const c2 = projFast(b.refX * 1000, b.refY * 1000, 3);
      if (c1 && c2) {
        ctx.beginPath(); ctx.moveTo(c1[0], c1[1]); ctx.lineTo(c2[0], c2[1]);
        ctx.strokeStyle = "rgba(250, 204, 21, 0.55)"; ctx.lineWidth = 2.0; ctx.stroke();
      }
    }

    // Start / Finish timing chalk line & infrared gate posts
    const drawGateLine = (gx, gy, nx, ny, label) => {
      const gateHw = Math.max(1.9, path.halfWidth || 1.9);
      const l = projFast((gx - nx * gateHw) * 1000, (gy - ny * gateHw) * 1000, 5);
      const r = projFast((gx + nx * gateHw) * 1000, (gy + ny * gateHw) * 1000, 5);
      if (l && r) {
        ctx.beginPath(); ctx.moveTo(l[0], l[1]); ctx.lineTo(r[0], r[1]);
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 4; ctx.stroke();
      }
      const postL = projFast((gx - nx * (gateHw + 0.25)) * 1000, (gy - ny * (gateHw + 0.25)) * 1000, 950);
      const baseL = projFast((gx - nx * (gateHw + 0.25)) * 1000, (gy - ny * (gateHw + 0.25)) * 1000, 0);
      const postR = projFast((gx + nx * (gateHw + 0.25)) * 1000, (gy + ny * (gateHw + 0.25)) * 1000, 950);
      const baseR = projFast((gx + nx * (gateHw + 0.25)) * 1000, (gy + ny * (gateHw + 0.25)) * 1000, 0);
      ctx.strokeStyle = "#f97316"; ctx.lineWidth = 3;
      if (postL && baseL) { ctx.beginPath(); ctx.moveTo(baseL[0], baseL[1]); ctx.lineTo(postL[0], postL[1]); ctx.stroke(); }
      if (postR && baseR) { ctx.beginPath(); ctx.moveTo(baseR[0], baseR[1]); ctx.lineTo(postR[0], postR[1]); ctx.stroke(); }
      if (postL && postR && label) {
        ctx.fillStyle = "#f97316"; ctx.font = "bold 11px monospace"; ctx.textAlign = "center";
        ctx.fillText(label, (postL[0] + postR[0]) * 0.5, Math.min(postL[1], postR[1]) - 6);
        ctx.textAlign = "left";
      }
    };
    if (path.eventType === "accel") {
      drawGateLine(0, 0, 1, 0, "START 0m");
      drawGateLine(0, 75, 1, 0, "FINISH 75m");
    } else if (path.eventType === "slalom") {
      drawGateLine(0, 0, 1, 0, "START 0m");
      drawGateLine(0, path.timedLength, 1, 0, "FINISH 84m");
    } else if (path.eventType === "dlc") {
      drawGateLine(0, path.entryGateY || 35, 1, 0, "GATE 1 · 35m");
      drawGateLine(0, path.exitGateY || 99, 1, 0, "EXIT · 99m");
    } else if (path.eventType === "trail_brake") {
      drawGateLine(0, 0, 1, 0, "START 0m");
      const fPt = path.pts.find(p => p.s >= path.finishS);
      if (fPt) drawGateLine(fPt.x, fPt.y, fPt.nx, fPt.ny, "FINISH");
    } else if (path.eventType === "skidpad") {
      drawGateLine(0, 0, 1, 0, "TIMING GATE");
    } else if (path.pts.length) {
      drawGateLine(path.pts[0].x, path.pts[0].y, path.pts[0].nx, path.pts[0].ny, "START / FINISH");
    }
  }

  // 5. Render Authentic FSAE Blue / Yellow / Orange / Slalom 3D Cones (sorted back-to-front)
  if (path && path.cones && path.cones.length) {
    const visible = [];
    for (let i = 0; i < path.cones.length; i++) {
      const c = path.cones[i];
      const cx = c.x * 1000, cy = c.y * 1000;
      const d2 = (cx - carX_mm) * (cx - carX_mm) + (cy - carY_mm) * (cy - carY_mm);
      if (d2 > 130000 * 130000) continue;
      const base = projFast(cx, cy, 0);
      if (!base) continue;
      const coneH = (c.color === "orange_big") ? 505 : (c.color === "slalom" ? 460 : 325);
      const top = c.hit
        ? projFast(cx + 280, cy + 120, 80) // Knocked cone visibly tips over!
        : projFast(cx, cy, coneH);
      if (!top) continue;
      visible.push({ c, base, top, zc: base[2] });
    }
    visible.sort((a, b) => b.zc - a.zc);
    for (let i = 0; i < visible.length; i++) {
      const { c, base, top, zc } = visible[i];
      const rFactor = (c.color === "orange_big") ? 160 : (c.color === "slalom" ? 145 : 120);
      const rPix = Math.max(2.0, Math.min(18.0, rFactor * fovDist / zc));
      const bodyCol = c.hit ? "#ef4444"
        : (c.color === "blue" ? "#2563eb"
        : (c.color === "yellow" ? "#facc15"
        : (c.color === "slalom" ? "#ff4500" : "#f97316")));
      const stripeCol = (c.color === "yellow") ? "#111827" : "#ffffff";
      if (c.color === "slalom" && !c.hit && rPix > 2.5) {
        ctx.save();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(base[0], base[1], rPix * 1.45, Math.max(2.0, rPix * 0.48), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.moveTo(base[0] - rPix, base[1]);
      ctx.lineTo(top[0], top[1]);
      ctx.lineTo(base[0] + rPix, base[1]);
      ctx.closePath();
      ctx.fillStyle = bodyCol;
      ctx.fill();
      if (!c.hit && rPix > 3.2) {
        const bL = [base[0] * 0.56 + top[0] * 0.44 - rPix * 0.56, base[1] * 0.56 + top[1] * 0.44];
        const bR = [base[0] * 0.56 + top[0] * 0.44 + rPix * 0.56, base[1] * 0.56 + top[1] * 0.44];
        const tL = [base[0] * 0.30 + top[0] * 0.70 - rPix * 0.30, base[1] * 0.30 + top[1] * 0.70];
        const tR = [base[0] * 0.30 + top[0] * 0.70 + rPix * 0.30, base[1] * 0.30 + top[1] * 0.70];
        ctx.beginPath();
        ctx.moveTo(bL[0], bL[1]); ctx.lineTo(bR[0], bR[1]); ctx.lineTo(tR[0], tR[1]); ctx.lineTo(tL[0], tL[1]);
        ctx.closePath();
        ctx.fillStyle = stripeCol;
        ctx.fill();
      }
    }
  }

  // 6. Render 3D WebGL Car (Full Formula SAE / GT3 / Baja 3D model)
  const carZ_mm = STAGE_SHARED.getCarBaseZ(st);
  const rotM = STAGE_SHARED.computeRotationMatrix(st);

  const glActive = (typeof CAR3D_GL !== "undefined" && CAR3D_GL.isActiveForStage());
  const glRendered = glActive && CAR3D_GL.renderStageCar(ctx, {
    w, h, dpr,
    eye: [E_x, E_y, E_z],
    rt, up, fw,
    fovDist,
    carPos: [carX_mm, carY_mm, carZ_mm],
    R: rotM,
    yaw: st.psi || 0,
    groundZ: 2,
    shadowAlpha: 0.48,
    hideDriver: FSAE_STAGE.camMode === "cockpit",
    brakeIntensity: ctrl ? ctrl.brake : 0,
    telemetry: tel || null
  });
  if (!glRendered) {
    // Wireframe fallback when WebGL is disabled (e.g., headless tests)
    const pCar = projFast(carX_mm, carY_mm, carZ_mm + 200);
    if (pCar) {
      ctx.fillStyle = "#58a6ff";
      ctx.beginPath(); ctx.arc(pCar[0], pCar[1], 10, 0, Math.PI * 2); ctx.fill();
    }
  }

  // 7. Top-Right 2D Live Bird's-Eye Cone Map Overlay
  _renderFsaeMinimap(ctx, w, h, st, path);

  // 8. Center Competition Banner (Combined mode transitions / Finish callouts)
  const nowMs = (typeof performance !== "undefined") ? performance.now() : 0;
  if (FSAE_STAGE.bannerMsg && nowMs < FSAE_STAGE.bannerUntil) {
    ctx.save();
    ctx.fillStyle = "rgba(13, 17, 23, 0.88)";
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.5;
    const bw = Math.min(w - 40, 440), bh = 36, bx = (w - bw) * 0.5, by = 14;
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#fde68a"; ctx.font = "bold 13px sans-serif"; ctx.textAlign = "center";
    ctx.fillText(FSAE_STAGE.bannerMsg, w * 0.5, by + 23);
    ctx.restore();
  }
}

function _renderFsaeMinimap(ctx, w, h, st, path) {
  if (!path || !path.pts || !path.pts.length) return;
  const mw = 176, mh = 176;
  const mx = w - mw - 14, my = 14;
  ctx.save();
  ctx.fillStyle = "rgba(13, 17, 23, 0.82)";
  ctx.strokeStyle = "rgba(88, 166, 255, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 8); ctx.fill(); ctx.stroke();

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const scan = (arr) => {
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].x < minX) minX = arr[i].x;
      if (arr[i].x > maxX) maxX = arr[i].x;
      if (arr[i].y < minY) minY = arr[i].y;
      if (arr[i].y > maxY) maxY = arr[i].y;
    }
  };
  scan(path.pts);
  if (path.cones && path.cones.length) scan(path.cones);
  const pad = 6;
  const spanX = Math.max(12, maxX - minX + pad * 2);
  const spanY = Math.max(12, maxY - minY + pad * 2);
  const scale = Math.min((mw - 20) / spanX, (mh - 28) / spanY);
  const cx = mx + mw * 0.5, cy = my + mh * 0.5 + 6;
  const midX = (minX + maxX) * 0.5, midY = (minY + maxY) * 0.5;
  const toM = (x, y) => [cx + (x - midX) * scale, cy - (y - midY) * scale];

  // Path polyline (color-coded by sector S1..S4 on Autocross / Trail-Brake / DLC)
  const stride = Math.max(1, Math.floor(path.pts.length / 280));
  const secColors = ["rgba(56,189,248,0.85)", "rgba(250,204,21,0.85)", "rgba(192,132,252,0.85)", "rgba(52,211,153,0.85)"];
  if (path.eventType === "autocross" || path.eventType === "trail_brake") {
    for (let i = 0; i < path.pts.length; i += stride) {
      const a = path.pts[i];
      const j = (i + stride) % path.pts.length;
      if (path.eventType !== "autocross" && i + stride >= path.pts.length) break;
      const b = path.pts[j];
      const [ax, ay] = toM(a.refX, a.refY);
      const [bx, by] = toM(b.refX, b.refY);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      ctx.strokeStyle = secColors[((a.sector || 1) - 1) & 3];
      ctx.lineWidth = 2.0; ctx.stroke();
    }
  } else {
    ctx.beginPath();
    for (let i = 0; i < path.pts.length; i += stride) {
      const [px, py] = toM(path.pts[i].refX, path.pts[i].refY);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = "rgba(250, 204, 21, 0.72)"; ctx.lineWidth = 1.8; ctx.stroke();
  }

  // Cones
  if (path.cones) {
    for (let i = 0; i < path.cones.length; i++) {
      const c = path.cones[i];
      const [px, py] = toM(c.x, c.y);
      if (c.color === "slalom") {
        ctx.fillStyle = c.hit ? "#ef4444" : "#ff4500";
        ctx.fillRect(px - 2.1, py - 2.1, 4.2, 4.2);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 0.8;
        ctx.strokeRect(px - 2.1, py - 2.1, 4.2, 4.2);
      } else {
        ctx.fillStyle = c.hit ? "#ef4444" : (c.color === "blue" ? "#3b82f6" : (c.color === "yellow" ? "#facc15" : "#f97316"));
        ctx.fillRect(px - 1.3, py - 1.3, 2.6, 2.6);
      }
    }
  }

  // Vehicle marker
  const [vx, vy] = toM(st.X, st.Y);
  ctx.fillStyle = "#22c55e";
  ctx.beginPath(); ctx.arc(vx, vy, 4.0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.2; ctx.stroke();

  ctx.fillStyle = "#8b949e"; ctx.font = "bold 9.5px monospace";
  const lbl = path.eventType === "accel" ? "75m ACCEL PAD"
    : (path.eventType === "skidpad" ? "FIGURE-8 SKIDPAD"
    : (path.eventType === "slalom" ? "SLALOM · 6×12m"
    : (path.eventType === "dlc" ? "ISO 3888-2 MOOSE"
    : (path.eventType === "trail_brake" ? "TRAIL-BRAKE SPIRAL"
    : ("AUTOCROSS · " + FSAE_STAGE.autocrossTrack.toUpperCase())))));
  ctx.fillText(lbl, mx + 8, my + 13);
  ctx.restore();
}

/* ============================================================================
 * 9. HUD 更新 & 生命周期（openFsaeStage / closeFsaeStage / fsaeStageLoop）
 * ============================================================================ */
function syncFsaeUI() {
  document.querySelectorAll(".fsae-ev-btn").forEach(btn => {
    btn.classList.toggle("on", btn.dataset.ev === FSAE_STAGE.event);
  });
  document.querySelectorAll(".fsae-trk-btn").forEach(btn => {
    btn.classList.toggle("on", btn.dataset.trk === FSAE_STAGE.autocrossTrack);
  });
  document.querySelectorAll(".fsae-cam-btn").forEach(btn => {
    btn.classList.toggle("on", btn.dataset.cam === FSAE_STAGE.camMode);
  });
  const trkRow = document.getElementById("fsaeTrackSelectorRow");
  if (trkRow) {
    trkRow.style.display = (FSAE_STAGE.event === "autocross" || FSAE_STAGE.event === "combined") ? "flex" : "none";
  }
  const elPlay = document.getElementById("fsaePlayBtn");
  if (elPlay) elPlay.textContent = FSAE_STAGE.playing ? "⏸ 暂停" : "▶ 继续";
  const elAuto = document.getElementById("fsaeAutoBtn");
  if (elAuto) {
    elAuto.textContent = FSAE_STAGE.autoPilot ? "🤖 自动驾驶: 开" : "🎮 手动驾驶 (WASD)";
    elAuto.classList.toggle("on", FSAE_STAGE.autoPilot);
  }
  const elVeh = document.getElementById("fsaeVehSelect");
  if (elVeh && typeof S !== "undefined" && S.vehicleType) elVeh.value = S.vehicleType;
  const elSurf = document.getElementById("fsaeSurfaceSelect");
  if (elSurf && FSAE_STAGE.surfaceMode) elSurf.value = FSAE_STAGE.surfaceMode;
}

function updateFsaeHUD(res) {
  if (!res) return;
  const { st, tel, ctrl, tp } = res;
  const run = FSAE_STAGE.run;
  const sc = FSAE_STAGE.scores;
  const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };

  const evBadge = FSAE_STAGE.activeSubEvent === "accel" ? "⚡ 直线加速 (75m)"
    : (FSAE_STAGE.activeSubEvent === "skidpad" ? "∞ 八字绕环 (18.25m)"
    : (FSAE_STAGE.activeSubEvent === "slalom" ? "🐍 蛇形绕桩 (6×12m)"
    : (FSAE_STAGE.activeSubEvent === "dlc" ? "🔀 双移线避障 (ISO 3888-2)"
    : (FSAE_STAGE.activeSubEvent === "trail_brake" ? "🛑 弯中重刹 (R34→R8.8m)"
    : `🏁 单圈赛 · ${(FSAE_AUTOCROSS_META[FSAE_STAGE.autocrossTrack] || {}).name || "FSG"}`))));
  setTxt("fsaeHudEventBadge", FSAE_STAGE.event === "combined" ? `🏆 组合联测 (${FSAE_STAGE.combinedIdx + 1}/3) · ${evBadge}` : evBadge);
  setTxt("fsaeHudPhase", tp ? (tp.turn || "--") : "--");
  if (run.sectorTimes && run.sectorTimes.some(x => x !== null)) {
    const sFmt = run.sectorTimes.map((v, idx) => `S${idx + 1}:${v !== null ? v.toFixed(1) + "s" : ".."}`).join(" ");
    setTxt("fsaeHudSectors", sFmt);
  } else {
    setTxt("fsaeHudSectors", tp && tp.sector ? `Sector ${tp.sector} / 4` : "--");
  }
  setTxt("fsaeHudSpeed", (st.u * 3.6).toFixed(1) + " km/h");
  setTxt("fsaeHudTimer", (run.elapsed || 0).toFixed(2) + " s");
  setTxt("fsaeHudAxAy", `${(tel.ax || 0).toFixed(2)} g / ${(tel.ay || 0).toFixed(2)} g`);
  setTxt("fsaeHudSteer", (ctrl.steer || 0).toFixed(1) + "°");
  setTxt("fsaeHudCones", run.coneHits > 0 ? `${run.coneHits} 桶 (罚时!)` : "0 桶 (干净)");

  // Scorecard table
  setTxt("fsaeScAccelTime", sc.accel.finalTime !== null ? `${sc.accel.finalTime.toFixed(3)}s (${sc.accel.trapKmh.toFixed(0)}km/h)` : "--");
  setTxt("fsaeScAccelPts", `${(sc.accel.pts || 0).toFixed(1)} / 100`);

  setTxt("fsaeScSkidTime", sc.skidpad.finalTime !== null
    ? `${sc.skidpad.finalTime.toFixed(3)}s (R:${(sc.skidpad.tRight || 0).toFixed(2)} L:${(sc.skidpad.tLeft || 0).toFixed(2)})`
    : (run.tR2 !== null ? `右环 ${run.tR2.toFixed(2)}s · 左环进行中` : "--"));
  setTxt("fsaeScSkidPts", `${(sc.skidpad.pts || 0).toFixed(1)} / 75`);

  setTxt("fsaeScAutoTime", sc.autocross.finalTime !== null ? `${sc.autocross.finalTime.toFixed(2)}s (罚+${sc.autocross.penalty.toFixed(0)}s)` : "--");
  setTxt("fsaeScAutoPts", `${(sc.autocross.pts || 0).toFixed(1)} / 100`);

  setTxt("fsaeScSlalomTime", sc.slalom && sc.slalom.finalTime !== null ? `${sc.slalom.finalTime.toFixed(2)}s · ${sc.slalom.avgKmh.toFixed(0)}km/h` : "--");
  setTxt("fsaeScSlalomVal", sc.slalom && sc.slalom.finalTime !== null ? `${sc.slalom.peakAyG.toFixed(2)}g / ${sc.slalom.peakYawRateDegS.toFixed(0)}°/s` : "--");

  setTxt("fsaeScDlcTime", sc.dlc && sc.dlc.finalTime !== null ? `${sc.dlc.finalTime.toFixed(2)}s · 入口${(sc.dlc.entryKmh || 0).toFixed(0)}km/h` : "--");
  setTxt("fsaeScDlcVal", sc.dlc && sc.dlc.finalTime !== null ? `${sc.dlc.peakAyG.toFixed(2)}g / β${(sc.dlc.maxBetaDeg || 0).toFixed(1)}°` : "--");

  setTxt("fsaeScTbTime", sc.trail_brake && sc.trail_brake.finalTime !== null ? `${sc.trail_brake.finalTime.toFixed(2)}s · 合G ${sc.trail_brake.peakCombG.toFixed(2)}g` : "--");
  setTxt("fsaeScTbVal", sc.trail_brake && sc.trail_brake.finalTime !== null ? `${sc.trail_brake.peakAyG.toFixed(2)}g / β${(sc.trail_brake.maxBetaDeg || 0).toFixed(1)}°` : "--");

  const totPts = (sc.accel.pts || 0) + (sc.skidpad.pts || 0) + (sc.autocross.pts || 0);
  setTxt("fsaeScTotalPts", `${totPts.toFixed(1)} / 275.0`);

  // Rule info card
  const ruleText = FSAE_STAGE.activeSubEvent === "accel"
    ? "FSAE D5 规则：静止起步 75m 计时 + ≥75m 制动区，道宽 3.6m (≥3.0m)，撞桶 +2.0s。"
    : (FSAE_STAGE.activeSubEvent === "skidpad"
      ? "FSAE D6 规则：双切圆心距 18.25m、内径 15.25m、道宽 3.0m；右2圈(第2圈计时)+左2圈(第2圈计时)，撞桶 +0.125s。"
      : (FSAE_STAGE.activeSubEvent === "slalom"
        ? "FSAE D7 绕桩规则：6 桩居中直线排布（桩距 12.0m，规则范围 7.5~12m），84m 计时 + 40m 制动区，撞桶 +2.0s。"
        : (FSAE_STAGE.activeSubEvent === "dlc"
          ? "ISO 3888-2 双移线避障：15m入口→13.5m左偏(-3.2m)→11m偏置走廊→12.5m回正，评估高速瞬态横摆与侧偏稳定。"
          : (FSAE_STAGE.activeSubEvent === "trail_brake"
            ? "弯中重刹变曲率测试：64m冲刺入 R34→R8.8m 渐缩右螺旋，测试纵横向耦合摩擦圆、抗点头几何与前后制动平衡。"
            : `FSAE D7 规则：${(FSAE_AUTOCROSS_META[FSAE_STAGE.autocrossTrack] || {}).source || ""}，撞桶 +2.0s。`))));
  setTxt("fsaeRuleHint", ruleText);
}

function fsaeStageLoop(now) {
  if (!FSAE_STAGE.active) return;
  const rawDt = Math.min(0.033, Math.max(0.001, (now - (FSAE_STAGE.lastTime || now)) / 1000));
  FSAE_STAGE.lastTime = now;
  const dt = rawDt * (FSAE_STAGE.timeScale || 1.0);

  let res = null;
  if (FSAE_STAGE.playing) {
    res = fsaeStepSimulation(dt);
  } else if (FSAE_STAGE.eng && FSAE_STAGE.path) {
    res = {
      st: FSAE_STAGE.eng.state,
      tel: FSAE_STAGE.eng.telemetry || {},
      ctrl: { steer: FSAE_STAGE.pilot ? FSAE_STAGE.pilot.last_steer : 0, throttle: 0, brake: 0 },
      tp: FSAE_STAGE.path.getLookahead(FSAE_STAGE.eng.state.X, FSAE_STAGE.eng.state.Y, FSAE_STAGE.eng.state.u)
    };
  }
  if (res) {
    renderFsaeScene(res.st, res.tel, res.ctrl);
    updateFsaeHUD(res);
  }
  if (!FSAE_STAGE.headless && typeof LABSUS_AUDIO !== "undefined") {
    if (FSAE_STAGE.playing && res && res.st) {
      LABSUS_AUDIO.updateFromVehicleFrame({
        vehType: typeof S !== "undefined" ? S.vehicleType : "formula",
        ptSpec: typeof POWERTRAIN !== "undefined" ? POWERTRAIN.spec : null,
        ptOut: FSAE_STAGE.eng ? FSAE_STAGE.eng._ptOut : null,
        u: res.st.u, v: res.st.v,
        throttle: res.ctrl ? res.ctrl.throttle : 0,
        brake: res.ctrl ? res.ctrl.brake : 0,
        tel: res.tel,
        surface: FSAE_STAGE.surfaceMode || "dry",
        mu: FSAE_STAGE.mu || 1.35
      });
    } else {
      LABSUS_AUDIO.silence();
    }
  }
  requestAnimationFrame(fsaeStageLoop);
}

function openFsaeStage(initialEvent) {
  const modal = document.getElementById("fsaeStageModal");
  if (!modal) return;
  if (typeof closeSlopeStage === "function" && window.SLOPE_STAGE && SLOPE_STAGE.active) closeSlopeStage();
  if (typeof closeSkidpadStage === "function" && window.SKIDPAD_STAGE && SKIDPAD_STAGE.active) closeSkidpadStage();
  if (typeof closeCircuitStage === "function" && window.CIRCUIT_STAGE && CIRCUIT_STAGE.active) closeCircuitStage();

  // Auto-switch to Formula SAE vehicle if currently on GT3/Baja, restoring on exit
  FSAE_STAGE.prevVehType = (typeof S !== "undefined" && S.vehicleType) ? S.vehicleType : null;
  if (typeof S !== "undefined" && S.vehicleType !== "formula" && typeof loadVehiclePreset === "function") {
    loadVehiclePreset("formula");
  }

  FSAE_STAGE.active = true;
  FSAE_STAGE.playing = true;
  FSAE_STAGE.autoPilot = true;
  FSAE_STAGE.lastTime = (typeof performance !== "undefined") ? performance.now() : 0;
  FSAE_STAGE.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
  modal.classList.add("show");

  const cv = document.getElementById("fsaeCanvas");
  if (cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = (cv.clientWidth || 960) * dpr;
    cv.height = (cv.clientHeight || 540) * dpr;
  }

  try {
    fsaeSwitchEvent(initialEvent || FSAE_STAGE.event || "accel");
    requestAnimationFrame(fsaeStageLoop);
  } catch (err) {
    console.error("FSAE Stage Init Error:", err);
    FSAE_STAGE.active = false;
    if (typeof paintStageError === "function") paintStageError("fsaeCanvas", "大学生方程式赛场初始化失败", err);
  }
}

function closeFsaeStage() {
  const modal = document.getElementById("fsaeStageModal");
  if (modal) modal.classList.remove("show");
  FSAE_STAGE.active = false;
  if (typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.silence();
  if (typeof S !== "undefined") {
    S.rack = 0; S.swAngle = 0;
    if (FSAE_STAGE.prevVehType && FSAE_STAGE.prevVehType !== S.vehicleType && typeof loadVehiclePreset === "function") {
      loadVehiclePreset(FSAE_STAGE.prevVehType);
    } else if (typeof rebuild === "function") {
      rebuild();
    }
  }
  FSAE_STAGE.prevVehType = null;
}

function initFsaeStageEvents() {
  document.querySelectorAll(".fsae-ev-btn").forEach(btn => {
    btn.onclick = () => fsaeSwitchEvent(btn.dataset.ev);
  });
  document.querySelectorAll(".fsae-trk-btn").forEach(btn => {
    btn.onclick = () => fsaeSwitchAutocrossTrack(btn.dataset.trk);
  });
  document.querySelectorAll(".fsae-cam-btn").forEach(btn => {
    btn.onclick = () => {
      FSAE_STAGE.camMode = btn.dataset.cam;
      FSAE_STAGE.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
      syncFsaeUI();
    };
  });
  const btnPlay = document.getElementById("fsaePlayBtn");
  if (btnPlay) btnPlay.onclick = () => { FSAE_STAGE.playing = !FSAE_STAGE.playing; syncFsaeUI(); };
  const btnReset = document.getElementById("fsaeResetBtn");
  if (btnReset) btnReset.onclick = () => fsaeBuildSubEvent(FSAE_STAGE.activeSubEvent);
  const btnAuto = document.getElementById("fsaeAutoBtn");
  if (btnAuto) btnAuto.onclick = () => { FSAE_STAGE.autoPilot = !FSAE_STAGE.autoPilot; syncFsaeUI(); };
  const selVeh = document.getElementById("fsaeVehSelect");
  if (selVeh) selVeh.onchange = () => fsaeSwitchVehicle(selVeh.value);
  const selSurf = document.getElementById("fsaeSurfaceSelect");
  if (selSurf) {
    selSurf.addEventListener("change", () => {
      FSAE_STAGE.surfaceMode = selSurf.value || "dry";
      fsaeBuildSubEvent(FSAE_STAGE.activeSubEvent);
      syncFsaeUI();
    });
  }
  const slMu = document.getElementById("fsaeMuSlider");
  if (slMu) slMu.oninput = () => {
    FSAE_STAGE.mu = parseFloat(slMu.value) || 1.35;
    const lbl = document.getElementById("fsaeMuVal");
    if (lbl) lbl.textContent = FSAE_STAGE.mu.toFixed(2);
    if (FSAE_STAGE.path) FSAE_STAGE.path.mu = FSAE_STAGE.mu;
  };
  const slSpd = document.getElementById("fsaeTimeScale");
  if (slSpd) slSpd.onchange = () => { FSAE_STAGE.timeScale = parseFloat(slSpd.value) || 1.0; };

  // Keyboard controls (WASD / Space / R / Esc)
  window.addEventListener("keydown", e => {
    if (!FSAE_STAGE.active) return;
    const tag = (e.target && e.target.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const k = e.key.toLowerCase();
    if (k === "w" || e.key === "ArrowUp") FSAE_STAGE.keys.w = true;
    else if (k === "s" || e.key === "ArrowDown") FSAE_STAGE.keys.s = true;
    else if (k === "a" || e.key === "ArrowLeft") FSAE_STAGE.keys.a = true;
    else if (k === "d" || e.key === "ArrowRight") FSAE_STAGE.keys.d = true;
    else if (e.code === "Space") { e.preventDefault(); FSAE_STAGE.keys.space = true; }
    else if (k === "r") fsaeBuildSubEvent(FSAE_STAGE.activeSubEvent);
    else if (e.key === "Escape") closeFsaeStage();
  });
  window.addEventListener("keyup", e => {
    if (!FSAE_STAGE.active) return;
    const k = e.key.toLowerCase();
    if (k === "w" || e.key === "ArrowUp") FSAE_STAGE.keys.w = false;
    else if (k === "s" || e.key === "ArrowDown") FSAE_STAGE.keys.s = false;
    else if (k === "a" || e.key === "ArrowLeft") FSAE_STAGE.keys.a = false;
    else if (k === "d" || e.key === "ArrowRight") FSAE_STAGE.keys.d = false;
    else if (e.code === "Space") FSAE_STAGE.keys.space = false;
  });

  // Mouse orbit & wheel zoom on fsaeCanvas
  const cv = document.getElementById("fsaeCanvas");
  if (cv) {
    let dragging = false, lx = 0, ly = 0;
    cv.addEventListener("mousedown", e => { dragging = true; lx = e.clientX; ly = e.clientY; });
    window.addEventListener("mouseup", () => { dragging = false; });
    window.addEventListener("mousemove", e => {
      if (!dragging || !FSAE_STAGE.active) return;
      FSAE_STAGE.camOrbit.az += (e.clientX - lx) * 0.008;
      FSAE_STAGE.camOrbit.elv = Math.max(-0.25, Math.min(0.85, FSAE_STAGE.camOrbit.elv + (e.clientY - ly) * 0.006));
      lx = e.clientX; ly = e.clientY;
    });
    cv.addEventListener("wheel", e => {
      if (!FSAE_STAGE.active) return;
      e.preventDefault();
      FSAE_STAGE.camOrbit.distFactor = Math.max(0.45, Math.min(2.8, FSAE_STAGE.camOrbit.distFactor * (1 + Math.sign(e.deltaY) * 0.08)));
    }, { passive: false });
  }
}

window.FSAE_STAGE = FSAE_STAGE;
window.openFsaeStage = openFsaeStage;
window.closeFsaeStage = closeFsaeStage;
window.fsaeSwitchEvent = fsaeSwitchEvent;
window.fsaeSwitchAutocrossTrack = fsaeSwitchAutocrossTrack;
window.fsaeStepSimulation = fsaeStepSimulation;
window.buildFsaePath = buildFsaePath;

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initFsaeStageEvents);
  } else {
    initFsaeStageEvents();
  }
}
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ FSAE_CAMS_CONFIG, FSAE_STAGE, _fsaeGetCapFn, buildFsaePath, _fsaeResetRunState, fsaeBuildSubEvent, fsaeSwitchEvent, fsaeSwitchAutocrossTrack, fsaeSwitchVehicle, fsaeStepSimulation, renderFsaeScene, _renderFsaeMinimap, syncFsaeUI, updateFsaeHUD, fsaeStageLoop, openFsaeStage, closeFsaeStage, initFsaeStageEvents });
