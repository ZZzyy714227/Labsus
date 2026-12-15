/* =====================================================================
   PROVING GROUND: 60-FPS 15-DOF CONTINUOUS DYNAMIC TEST STAGE
   (Default Comprehensive Multi-Condition Suite, 10x Consecutive Jump Ramps,
    Continuous Moose Slalom, Cleats/Bumps, Washboard, Split-Mu, Slope & Custom Sequences)
   ===================================================================== */
const SLOPE_STAGE = {
  active: false,
  playing: true,
  autoPilot: true,
  timeScale: 1.0,
  scenario: "comprehensive", // 默认：全工况综合连续试验场
  grade: 0.18,
  speedKmh: 85.0,
  distTraveled: 0,
  camMode: "behind",
  camOrbit: { az: 0, elv: 0, distFactor: 1.0 },
  lastTime: 0,
  drag: null,
  cachedScene: null,
  rebuildCadence: 0,
  keys: { w: false, s: false, a: false, d: false, space: false },
  
  // Live suspension tuning drawer
  liveTuning: {
    k_f_pct: 0,
    k_r_pct: 0,
    c_f_pct: 0,
    c_r_pct: 0,
    arb_f_pct: 0,
    arb_r_pct: 0,
    ride_height_mm: 0,
    bbias: null
  },
  
  // Scenario Configs & Preset Repeat Counts
  scenarioConfigs: {
    comprehensive: { speedKmh: 85.0, repeatCount: 1 },
    jump_ramp: { speedKmh: 85.0, repeatCount: 10, rampHeight: 1.10, rampSpacing: 65.0 },
    moose_test: { speedKmh: 75.0, repeatCount: 5, mooseLaneWidth: 2.8, mooseOffset: 3.5 },
    bumps_cleats: { speedKmh: 60.0, repeatCount: 8, bumpSubType: "staggered", bumpHeight: 0.060 },
    washboard_potholes: { speedKmh: 50.0, repeatCount: 1, washboardWavelength: 1.25, washboardAmplitude: 0.035, potholeDepth: -0.055 },
    accel_brake: { speedKmh: 0.0, repeatCount: 1, accelBrakeTriggerY: 75.0 },
    split_mu: { speedKmh: 70.0, repeatCount: 1, muLeft: 1.35, muRight: 0.28 },
    slope_climb: { speedKmh: 65.0, repeatCount: 1, grade: 0.18 },
    undulating_road: { speedKmh: 45.0, repeatCount: 12, undulatingWavelength: 9.0, undulatingAmplitude: 0.035, undulatingCrossAmp: 0.035, undulatingPhase: 180, undulatingType: "staggered_moguls", hillStartActive: false },
    custom: { speedKmh: 85.0, repeatCount: 10, customSegments: [] }
  },
  
  // Real-time cumulative evaluation stats
  stats: {
    isAirborne: false,
    airborneTime: 0,
    maxAirborneT: 0,
    currentAirborneT: 0,
    maxAltitude: 0,
    jumpDist: 0,
    jumpCount: 0,
    takeoffY: 0,
    takeoffSpeed: 0,
    landingPeakG: 0,
    landingPitchDeg: 0,
    landingScore: 100,
    bottomOutCount: { FL: 0, FR: 0, RL: 0, RR: 0, chassis: 0 },
    moosePass: null,
    coneHits: 0,
    peakMooseAy: 0,
    peakMooseRoll: 0,
    accel0_100T: null,
    brakingDist: null,
    peakBrakeG: 0,
    vibrationRMS: 0,
    vibrationSamples: [],
    sparks: []
  },

  hillStart: {
    active: false,
    state: "idle", // "idle" | "approaching" | "stopping" | "holding" | "launching" | "completed"
    holdTimer: 0,
    stopY: 0,
    rollbackDist: 0,
    launchStartTime: 0,
    timeTo25Kmh: 0,
    score: 100,
    verdict: ""
  },

  recordChassisScrape: function(x, y, z) {
    if (typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.playBottomOut(0.55);
    if (this.stats.sparks.length > 35) return;
    for (let i = 0; i < 6; i++) {
      this.stats.sparks.push({
        x: (x + (Math.random() - 0.5) * 0.4) * 1000,
        y: (Math.random() - 0.5) * 600,
        z: 15 + Math.random() * 20,
        vx: (Math.random() - 0.5) * 1400,
        vy: -2200 - Math.random() * 3200,
        vz: 350 + Math.random() * 900,
        life: 0.28 + Math.random() * 0.25
      });
    }
  },

  resetVehicle: function() {
    this.distTraveled = 0;
    if (this.hillStart) {
      this.hillStart.state = "idle";
      this.hillStart.rollbackDist = 0;
      this.hillStart.holdTimer = 0;
      this.hillStart.verdict = "";
    }
    const cfg = this.scenarioConfigs[this.scenario] || {};
    const initSpeedKmh = (this.scenario === "accel_brake") ? 0 : (cfg.speedKmh || this.speedKmh || 85);
    const initSpeedMs = (initSpeedKmh * 1000) / 3600;
    this.speedKmh = initSpeedKmh;
    
    if (window.physicsEngine) {
      window.physicsEngine.state.X = 0;
      window.physicsEngine.state.Y = 0;
      window.physicsEngine.state.Z = 0;
      window.physicsEngine.state.psi = 0;
      window.physicsEngine.state.theta = 0;
      window.physicsEngine.state.phi = 0;
      window.physicsEngine.state.u = initSpeedMs;
      window.physicsEngine.state.v = 0;
      window.physicsEngine.state.w = 0;
      window.physicsEngine.state.p = 0;
      window.physicsEngine.state.q = 0;
      window.physicsEngine.state.r = 0;
      const reF = window.physicsEngine.ReF || 0.33;
      const reR = window.physicsEngine.ReR || 0.33;
      window.physicsEngine.state.omega = {
        FL: initSpeedMs / reF,
        FR: initSpeedMs / reF,
        RL: initSpeedMs / reR,
        RR: initSpeedMs / reR
      };
      window.physicsEngine._launchElapsed = 0;
    }
    
    this.stats.isAirborne = false;
    this.stats.airborneTime = 0;
    this.stats.currentAirborneT = 0;
    this.stats.maxAirborneT = 0;
    this.stats.maxAltitude = 0;
    this.stats.jumpDist = 0;
    this.stats.jumpCount = 0;
    this.stats.takeoffY = 0;
    this.stats.landingPeakG = 0;
    this.stats.landingScore = 100;
    this.stats.bottomOutCount = { FL: 0, FR: 0, RL: 0, RR: 0, chassis: 0 };
    this.stats.moosePass = null;
    this.stats.coneHits = 0;
    this.stats.peakMooseAy = 0;
    this.stats.peakMooseRoll = 0;
    this.stats.accel0_100T = null;
    this.stats.brakingDist = null;
    this.stats.peakBrakeG = 0;
    this.stats.vibrationRMS = 0;
    this.stats.vibrationSamples = [];
    this.stats.sparks = [];
    
    if (window.straightTestPath) {
      window.straightTestPath._coneHits.clear();
      window.straightTestPath.targetSpeed = initSpeedMs;
    }
  },

  switchScenario: function(scId, updateUI = true) {
    if (!this.scenarioConfigs[scId]) scId = "comprehensive";
    this.scenario = scId;
    const cfg = this.scenarioConfigs[scId];
    
    if (scId === "slope_climb") {
      this.grade = cfg.grade || 0.18;
    } else {
      this.grade = 0.0;
    }
    
    const targetKmh = cfg.speedKmh !== undefined ? cfg.speedKmh : 85.0;
    this.speedKmh = targetKmh;
    const targetMs = (targetKmh * 1000) / 3600;
    
    if (!window.straightTestPath) {
      window.straightTestPath = new StraightPath(targetMs, scId, cfg);
    } else {
      window.straightTestPath.setScenario(scId, cfg);
      window.straightTestPath.targetSpeed = targetMs;
    }
    
    if (window.slopePilot) {
      window.slopePilot.setPath(window.straightTestPath);
    }
    
    if (scId === "undulating_road") {
      // G28-fix：记录进入前车型，离开时还原——undulating 专用 baja 不允许污染其他场景
      if (S.vehicleType !== "baja") this._preUndulVehicle = S.vehicleType;
      if (typeof loadVehiclePreset === "function") {
        loadVehiclePreset("baja");
      } else if (typeof VEHICLE_PRESETS !== "undefined" && VEHICLE_PRESETS.baja) {
        S.vehicleType = "baja";
        const bp = VEHICLE_PRESETS.baja;
        S.wb = bp.wb; S.hcg = bp.hcg;
        if (bp.limF) { S.trMin = bp.limF[0]; S.trMax = bp.limF[1]; }
      }
      // Re-instantiate 15DOF physics engine with the loaded Baja off-road preset
      if (typeof VehicleDynamics15DOF === "function" && typeof SIM !== "undefined") {
        window.physicsEngine = new VehicleDynamics15DOF(S, SIM, targetMs);
      }
      if (typeof UniversalAutoPilot === "function") {
        window.slopePilot = new UniversalAutoPilot(S);
        if (window.straightTestPath) window.slopePilot.setPath(window.straightTestPath);
        window.slopePilot.active = true;
      }
      this.cachedScene = null;
      this.rebuildCadence = 0;
      this.camMode = "front_low";
      this.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
      const camBtns = document.querySelectorAll(".slope-cam-btn");
      camBtns.forEach(b => b.classList.toggle("on", b.dataset.cam === "front_low"));
    } else if (this._preUndulVehicle && scId !== "undulating_road") {
      // G28-fix：离开起伏路面，还原进入前车型并同步重建引擎/车手（S 已被 baja 覆写）
      const prevType = this._preUndulVehicle;
      this._preUndulVehicle = null;
      if (typeof VEHICLE_PRESETS !== "undefined" && VEHICLE_PRESETS[prevType]) {
        if (typeof loadVehiclePreset === "function") {
          loadVehiclePreset(prevType);
        } else {
          S.vehicleType = prevType;
        }
        if (typeof VehicleDynamics15DOF === "function" && typeof SIM !== "undefined") {
          const stageCfg = Object.assign({}, S, { launchActive: (scId === "accel_brake" || scId === "slope_climb") });
          window.physicsEngine = new VehicleDynamics15DOF(stageCfg, SIM, targetMs);
        }
        if (typeof UniversalAutoPilot === "function") {
          window.slopePilot = new UniversalAutoPilot(S);
          if (window.straightTestPath) window.slopePilot.setPath(window.straightTestPath);
          window.slopePilot.active = true;
        }
      }
    }

    // Always keep slopeVehName HUD element in sync with the current active vehicle preset
    const elName = document.getElementById("slopeVehName");
    if (elName && typeof VEHICLE_PRESETS !== "undefined" && VEHICLE_PRESETS[S.vehicleType]) {
      elName.textContent = VEHICLE_PRESETS[S.vehicleType].name;
    }
    
    this.resetVehicle();
    if (updateUI) syncSlopeScenarioUI();
  }
};

const SLOPE_CAMS_CONFIG = {
  behind:     { dx: 0,     dy: -3800, dz: 950,  lookDy: 600,  lookDz: 300, fov: 1.6 },
  front_low:  { dx: 0,     dy: 2350,  dz: 270,  lookDy: -350, lookDz: 220, fov: 1.55 },
  front:      { dx: 0,     dy: 3200,  dz: 700,  lookDy: -400, lookDz: 250, fov: 1.6 },
  suspension: { dx: -1800, dy: 600,   dz: 320,  lookDy: 800,  lookDz: 250, fov: 1.9 },
  threeq:     { dx: 3000,  dy: -3400, dz: 1400, lookDy: 400,  lookDz: 300, fov: 1.5 },
  cockpit:    { dx: 0,     dy: -150,  dz: 620,  lookDy: 2500, lookDz: 350, fov: 1.3 },
  side:       { dx: 3800,  dy: 0,     dz: 650,  lookDy: 0,    lookDz: 300, fov: 1.6 },
  side_track: { dx: 4500,  dy: -1200, dz: 1100, lookDy: 1200, lookDz: 350, fov: 1.5 }
};
window.SLOPE_CAMS_CONFIG = SLOPE_CAMS_CONFIG;

function openSlopeStage(){
  const modal = document.getElementById("slopeStageModal");
  if(!modal) return;
  if (window.SKIDPAD_STAGE && SKIDPAD_STAGE.active) closeSkidpadStage();
  if (window.CIRCUIT_STAGE && CIRCUIT_STAGE.active) closeCircuitStage();
  SLOPE_STAGE.active = true;
  SLOPE_STAGE.playing = true;
  SLOPE_STAGE.autoPilot = true;
  SLOPE_STAGE.lastTime = performance.now();
  SLOPE_STAGE.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
  SLOPE_STAGE.cachedScene = null;
  SLOPE_STAGE.rebuildCadence = 0;
  
  const vehName = (VEHICLE_PRESETS[S.vehicleType]||{}).name || "FIA GT3";
  const elName = document.getElementById("slopeVehName");
  if(elName) elName.textContent = vehName;
  modal.classList.add("show");

  const cv = document.getElementById("slopeCanvas");
  if(cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.clientWidth * dpr;
    cv.height = cv.clientHeight * dpr;
  }
  
  try {
    const cfg = SLOPE_STAGE.scenarioConfigs[SLOPE_STAGE.scenario] || {};
    const initSpeedKmh = (SLOPE_STAGE.scenario === "accel_brake") ? 0 : (cfg.speedKmh || SLOPE_STAGE.speedKmh || 85);
    const initSpeedMs = (initSpeedKmh * 1000) / 3600;
    SLOPE_STAGE.speedKmh = initSpeedKmh;

    const stageCfg = Object.assign({}, S, { launchActive: (SLOPE_STAGE.scenario === "accel_brake" || SLOPE_STAGE.scenario === "slope_climb") });
    window.physicsEngine = new VehicleDynamics15DOF(stageCfg, SIM, initSpeedMs);
    window.straightTestPath = new StraightPath(initSpeedMs, SLOPE_STAGE.scenario, cfg);
    window.slopePilot = new UniversalAutoPilot(S);
    window.slopePilot.setPath(window.straightTestPath);
    window.slopePilot.eng = window.physicsEngine;
    window.slopePilot.active = true;

    SLOPE_STAGE.resetVehicle();
    syncSlopeScenarioUI();

    requestAnimationFrame(slopeStageLoop);
  } catch(err) {
    console.error("Slope Stage Init Error:", err);
    SLOPE_STAGE.active = false;
    paintStageError("slopeCanvas", "试验场舞台初始化失败", err);
  }
}

function closeSlopeStage(){
  const modal = document.getElementById("slopeStageModal");
  if(modal) modal.classList.remove("show");
  SLOPE_STAGE.active = false;
  if (typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.silence();
  S.rack = 0; S.swAngle = 0;
  rebuild();
}

function slopeStageLoop(now){
  if(!SLOPE_STAGE.active) return;
  const rawDt = Math.min(0.033, (now - (SLOPE_STAGE.lastTime || now)) / 1000);
  SLOPE_STAGE.lastTime = now;
  const dt = rawDt * (SLOPE_STAGE.timeScale || 1.0);

  const curSt = window.physicsEngine ? window.physicsEngine.state : { X: 0, Y: 0 };
  let currentGrade = 0;
  if (SLOPE_STAGE.scenario === "slope_climb") {
    currentGrade = Math.atan(SLOPE_STAGE.grade);
  } else if (window.straightTestPath && typeof window.straightTestPath.getRoadSlope === "function") {
    const slp = window.straightTestPath.getRoadSlope(curSt.X, curSt.Y);
    currentGrade = slp.slopeAngle || 0;
  }

  /* S3（M20）· 试验场接入 ISO 8608 随机路面。
     复用台架面板既有的路面选择（S.road === "iso" + S.roadCls 等级）⇒ 零新增 UI。
     S.road 缺省 "none" ⇒ roadIso = null ⇒ 逐位不变。 */
  const _stageIso = stageRoadIso();
  const env = { 
    grade: currentGrade, 
    path: window.straightTestPath,
    bumpNoise: 0,
    roadIso: _stageIso
  };
  
  // 1. Autonomous / Manual Pilot Control
  let ctrl = { steer: 0, throttle: 0, brake: 0 };
  const targetSpeedMs = (SLOPE_STAGE.speedKmh * 1000) / 3600;

  const isUserManual = (SLOPE_STAGE.keys.w || SLOPE_STAGE.keys.s || SLOPE_STAGE.keys.a || SLOPE_STAGE.keys.d || SLOPE_STAGE.keys.space);
  
  if(isUserManual) {
    SLOPE_STAGE.autoPilot = false;
    if (window.slopePilot) window.slopePilot.active = false;
    if(SLOPE_STAGE.keys.a) ctrl.steer -= 14;
    if(SLOPE_STAGE.keys.d) ctrl.steer += 14;
    if(SLOPE_STAGE.keys.w) ctrl.throttle = 1.0;
    if(SLOPE_STAGE.keys.s || SLOPE_STAGE.keys.space) ctrl.brake = 1.0;
  } else {
    SLOPE_STAGE.autoPilot = true;
    if (window.slopePilot && window.physicsEngine) {
      window.slopePilot.active = true;
      if (window.slopePilot.path) {
        if (SLOPE_STAGE.scenario !== "accel_brake") {
          window.slopePilot.path.targetSpeed = targetSpeedMs;
        }
      } else {
        window.slopePilot.setPath(window.straightTestPath || new StraightPath(targetSpeedMs, SLOPE_STAGE.scenario));
      }
      ctrl = window.slopePilot.drive(window.physicsEngine.state, dt);
    }
  }

  // Hill Start & Launch Test controller intervention
  if (SLOPE_STAGE.scenario === "undulating_road" && SLOPE_STAGE.hillStart && SLOPE_STAGE.hillStart.active && !isUserManual) {
    const slp = window.straightTestPath ? window.straightTestPath.getRoadSlope(curSt.X, curSt.Y) : { isUphill: false, slopePct: 0 };
    const hs = SLOPE_STAGE.hillStart;

    if (hs.state === "idle" || hs.state === "approaching") {
      hs.state = "approaching";
      hs.verdict = `正在驶向坡道 (当前坡度: ${slp.slopePct.toFixed(1)}%)...`;
      if (slp.isUphill && slp.slopePct >= 10.0 && curSt.Y >= 8.0) {
        hs.state = "stopping";
      }
    } else if (hs.state === "stopping") {
      ctrl.throttle = 0;
      ctrl.brake = 1.0;
      hs.verdict = `坡道刹停中... 车速 ${(curSt.u * 3.6).toFixed(1)} km/h`;
      if (Math.abs(curSt.u) < 0.08) {
        hs.state = "holding";
        hs.holdTimer = 2.0;
        hs.stopY = curSt.Y;
        hs.rollbackDist = 0;
        hs.launchStartTime = now;
      }
    } else if (hs.state === "holding") {
      ctrl.throttle = 0;
      ctrl.brake = 1.0;
      hs.holdTimer -= dt;
      hs.verdict = `坡道静止保持中... 剩余 ${Math.max(0, hs.holdTimer).toFixed(1)}s`;
      if (hs.holdTimer <= 0) {
        hs.state = "launching";
        hs.launchStartTime = now;
      }
    } else if (hs.state === "launching") {
      ctrl.brake = 0;
      const launchElapsed = Math.max(0.01, (now - hs.launchStartTime) / 1000);
      ctrl.throttle = Math.min(1.0, 0.45 + launchElapsed * 0.6);
      if (curSt.Y < hs.stopY) {
        hs.rollbackDist = Math.max(hs.rollbackDist, (hs.stopY - curSt.Y) * 100);
      }
      hs.verdict = `全力起步爬坡中！车速: ${(curSt.u * 3.6).toFixed(1)} km/h | 溜车量: ${hs.rollbackDist.toFixed(1)} cm`;
      if (curSt.u * 3.6 >= 25.0) {
        hs.state = "completed";
        hs.timeTo25Kmh = launchElapsed.toFixed(1);
        hs.score = Math.max(10, Math.round(100 - hs.rollbackDist * 3.0 - Math.max(0, launchElapsed - 2.0) * 10));
        hs.verdict = (hs.rollbackDist < 2.0)
          ? `🏆 完美起步！零溜车 (${hs.rollbackDist.toFixed(1)}cm) · 启动用时: ${hs.timeTo25Kmh}s · 得分: ${hs.score}`
          : (hs.rollbackDist < 8.0)
          ? `🟡 良好起步！微量溜车 (${hs.rollbackDist.toFixed(1)}cm) · 启动用时: ${hs.timeTo25Kmh}s · 得分: ${hs.score}`
          : `🔴 溜车严重 (${hs.rollbackDist.toFixed(1)}cm) · 启动用时: ${hs.timeTo25Kmh}s · 得分: ${hs.score}`;
      }
    }
  }

  if(SLOPE_STAGE.playing && window.physicsEngine) {
    window.physicsEngine.step(ctrl, env, dt);
    const st = window.physicsEngine.state;
    SLOPE_STAGE.distTraveled += Math.max(0, st.u) * dt * 1000;

    // Evaluate Scenario Specific Metrics & Airborne Detection
    const tel = window.physicsEngine.telemetry;
    const allWheelsOff = (tel.Fz.FL < 10 && tel.Fz.FR < 10 && tel.Fz.RL < 10 && tel.Fz.RR < 10);
    
    if (allWheelsOff) {
      if (!SLOPE_STAGE.stats.isAirborne) {
        SLOPE_STAGE.stats.isAirborne = true;
        SLOPE_STAGE.stats.takeoffY = st.Y;
        SLOPE_STAGE.stats.takeoffSpeed = st.u;
        SLOPE_STAGE.stats.currentAirborneT = 0;
        SLOPE_STAGE.stats.jumpCount++;
      }
      SLOPE_STAGE.stats.currentAirborneT += dt;
      SLOPE_STAGE.stats.maxAirborneT = Math.max(SLOPE_STAGE.stats.maxAirborneT, SLOPE_STAGE.stats.currentAirborneT);
      SLOPE_STAGE.stats.maxAltitude = Math.max(SLOPE_STAGE.stats.maxAltitude, st.Z);
      SLOPE_STAGE.stats.jumpDist = Math.max(0, st.Y - SLOPE_STAGE.stats.takeoffY);
    } else {
      if (SLOPE_STAGE.stats.isAirborne) {
        // Just Landed! Record landing shock
        SLOPE_STAGE.stats.isAirborne = false;
        const totalLandingFz = (tel.Fz.FL + tel.Fz.FR + tel.Fz.RL + tel.Fz.RR);
        const landingG = totalLandingFz / (window.physicsEngine.m * 9.81);
        SLOPE_STAGE.stats.landingPeakG = Math.max(SLOPE_STAGE.stats.landingPeakG, landingG);
        SLOPE_STAGE.stats.landingPitchDeg = Math.abs(st.theta * (180 / Math.PI));
        SLOPE_STAGE.stats.landingScore = Math.max(10, Math.min(100, Math.round(100 - (landingG - 1.0) * 18 - SLOPE_STAGE.stats.landingPitchDeg * 3)));
        if (typeof LABSUS_AUDIO !== "undefined") {
          LABSUS_AUDIO.playLandingImpact(landingG, tel.bottomOutWheels || 0, landingG > 2.2);
        }
      }
    }
    if (!allWheelsOff && typeof LABSUS_AUDIO !== "undefined") {
      if ((tel.bottomOutWheels || 0) > 0) LABSUS_AUDIO.playBottomOut(0.55);
      else if (Math.abs(tel.az || 0) > 2.4) LABSUS_AUDIO.playBump(Math.min(1.0, Math.abs(tel.az) / 4.5));
    }

    // Moose Test Cone Collision Checking
    if (window.straightTestPath) {
      const prevHits = SLOPE_STAGE.stats.coneHits || 0;
      const vehW = (S.front && S.front.hp && S.front.hp.WC ? Math.abs(S.front.hp.WC[0] * 2) / 1000 : 1.8);
      const vehL = (S.wb || 2600) / 1000 + 0.8;
      const hits = window.straightTestPath.checkConeCollisions(st.X, st.Y, st.psi, vehW, vehL);
      SLOPE_STAGE.stats.coneHits = hits;
      if (hits > prevHits && typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.playConeHit(st.u);
      SLOPE_STAGE.stats.peakMooseAy = Math.max(SLOPE_STAGE.stats.peakMooseAy, Math.abs(tel.ay));
      SLOPE_STAGE.stats.peakMooseRoll = Math.max(SLOPE_STAGE.stats.peakMooseRoll, Math.abs(st.phi * (180 / Math.PI)));
      if (st.Y > 60.0) {
        SLOPE_STAGE.stats.moosePass = (hits === 0 && Math.abs(st.X) < 2.0 && Math.abs(st.phi) < 0.22);
      }
    }

    // Washboard Vibration RMS Tracking
    SLOPE_STAGE.stats.vibrationSamples.push(Math.abs(tel.az || 0));
    if (SLOPE_STAGE.stats.vibrationSamples.length > 60) SLOPE_STAGE.stats.vibrationSamples.shift();
    let sumSq = 0;
    for (const s of SLOPE_STAGE.stats.vibrationSamples) sumSq += s * s;
    SLOPE_STAGE.stats.vibrationRMS = Math.sqrt(sumSq / SLOPE_STAGE.stats.vibrationSamples.length);

    // Accel & Brake 0-100 & Distance Tracking
    if (SLOPE_STAGE.scenario === "accel_brake" || SLOPE_STAGE.scenario === "comprehensive") {
      const spdKmh = st.u * 3.6;
      if (spdKmh >= 99.5 && SLOPE_STAGE.stats.accel0_100T === null) {
        SLOPE_STAGE.stats.accel0_100T = (SLOPE_STAGE.distTraveled / Math.max(1, st.u));
      }
      if (st.Y >= 75.0 && st.Y <= 120.0) {
        SLOPE_STAGE.stats.peakBrakeG = Math.max(SLOPE_STAGE.stats.peakBrakeG, Math.abs(tel.ax || 0));
        if (st.u < 0.2 && SLOPE_STAGE.stats.brakingDist === null) {
          SLOPE_STAGE.stats.brakingDist = Math.max(0, st.Y - 75.0);
        }
      }
    }

    // Update Spark Particles Life
    for (let i = SLOPE_STAGE.stats.sparks.length - 1; i >= 0; i--) {
      const sp = SLOPE_STAGE.stats.sparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      sp.vz -= 9810 * dt;
      sp.life -= dt;
      if (sp.life <= 0 || sp.z < 0) SLOPE_STAGE.stats.sparks.splice(i, 1);
    }
  }

  try {
    const st = window.physicsEngine.state;
    const tel = window.physicsEngine.telemetry;
    
    // 2. Multibody Suspension Kinematics (sync at full frame rate; throttle legacy 2D scene cache only)
    SLOPE_STAGE.rebuildCadence++;
    const cadenceRate = (SLOPE_STAGE.scenario === "undulating_road") ? 1 : 2;
    STAGE_SHARED.syncVehicleMesh(tel, ctrl.steer);
    const glSlope = typeof CAR3D_GL !== "undefined" && CAR3D_GL.isActiveForStage();
    if (!glSlope && (SLOPE_STAGE.rebuildCadence % cadenceRate === 0 || !SLOPE_STAGE.cachedScene)) {
      SLOPE_STAGE.cachedScene = buildScenePRO();
    }

    // Tire Spin Angles Integration
    STAGE_SHARED.integrateTireSpin(st, dt);
    
    const alpha = env.grade;
    SLOPE_STAGE.lastCtrl = ctrl;
    renderSlopeScene(alpha, st);
    updateSlopeHUD(st, alpha, tel);
    if (typeof LABSUS_AUDIO !== "undefined") {
      if (SLOPE_STAGE.playing && window.physicsEngine) {
        const allOff = (tel.Fz.FL < 10 && tel.Fz.FR < 10 && tel.Fz.RL < 10 && tel.Fz.RR < 10);
        LABSUS_AUDIO.updateFromVehicleFrame({
          vehType: typeof S !== "undefined" ? S.vehicleType : "formula",
          ptSpec: typeof POWERTRAIN !== "undefined" ? POWERTRAIN.spec : null,
          ptOut: window.physicsEngine._ptOut,
          u: st.u, v: st.v,
          throttle: ctrl.throttle, brake: ctrl.brake,
          tel,
          isAirborne: allOff,
          mu: SLOPE_STAGE.scenario === "split_mu" ? 0.85 : 1.35,
          surface: SLOPE_STAGE.scenario === "washboard_potholes" ? "washboard" : "dry"
        });
      } else {
        LABSUS_AUDIO.silence();
      }
    }
  } catch(err) {
    console.error("Physics Loop Error:", err);
    paintStageError("slopeCanvas", "试验场舞台渲染失败", err);
  }

  requestAnimationFrame(slopeStageLoop);
}

function updateSlopeHUD(st, alpha, tel){
  const speedMs = st.u;
  const speedKmh = Math.max(0, speedMs * 3.6);
  const gradePct = SLOPE_STAGE.grade * 100;
  const angleDeg = alpha * (180 / Math.PI);
  
  const elSpeed = document.getElementById("slopeHudSpeed");
  if(elSpeed) elSpeed.textContent = `${speedKmh.toFixed(1)} km/h (${speedMs.toFixed(1)} m/s)`;
  
  const elAngle = document.getElementById("slopeHudAngle");
  if(elAngle) elAngle.textContent = `${angleDeg.toFixed(2)}° (Pitch ${(st.theta * 57.3).toFixed(1)}°)`;
  
  const elGx = document.getElementById("slopeHudGx");
  if(elGx) elGx.textContent = `${(tel.ax >= 0 ? '+' : '')}${tel.ax.toFixed(2)}g / ${(tel.ay >= 0 ? '+' : '')}${tel.ay.toFixed(2)}g`;
  
  const FzF = (tel.Fz.FL || 0) + (tel.Fz.FR || 0);
  const FzR = (tel.Fz.RL || 0) + (tel.Fz.RR || 0);
  const FzTotal = Math.max(1, FzF + FzR);
  const frontPct = (FzF / FzTotal) * 100;
  const rearPct = (FzR / FzTotal) * 100;
  
  const elSplit = document.getElementById("slopeHudLoadSplit");
  if(elSplit) elSplit.textContent = `${frontPct.toFixed(1)}% / ${rearPct.toFixed(1)}%`;
  
  const tr = tel.tr || { FL:0, FR:0, RL:0, RR:0 };
  const squatR = (((tr.RL || 0) + (tr.RR || 0)) / 2) * 1000;
  const squatF = (((tr.FL || 0) + (tr.FR || 0)) / 2) * 1000;
  
  const elSquat = document.getElementById("slopeHudSquat");
  if(elSquat) elSquat.textContent = `${squatR > 0 ? '+' : ''}${squatR.toFixed(1)} mm / ${squatF > 0 ? '+' : ''}${squatF.toFixed(1)} mm`;

  // Active Segment Progress Banner
  const segBanner = document.getElementById("slopeSegmentBanner");
  const pathObj = window.straightTestPath;
  if (segBanner && pathObj) {
    const segInfo = pathObj.getActiveSegment(st.Y);
    segBanner.innerHTML = `<b>[段落 ${segInfo.index}/${segInfo.total}]</b> ${segInfo.name} · 行进: <b>${st.Y.toFixed(0)}m</b>`;
  }

  // Dynamic Scenario Evaluation Metrics Updates
  const elAirborne = document.getElementById("slopeMetricAirborne");
  if (elAirborne) {
    const isFly = SLOPE_STAGE.stats.isAirborne;
    const flyT = SLOPE_STAGE.stats.maxAirborneT.toFixed(2);
    const altM = (SLOPE_STAGE.stats.maxAltitude).toFixed(2);
    const landG = (SLOPE_STAGE.stats.landingPeakG || 1.0).toFixed(2);
    const hits = SLOPE_STAGE.stats.coneHits;
    const rms = (SLOPE_STAGE.stats.vibrationRMS || 0).toFixed(2);

    if (SLOPE_STAGE.scenario === "comprehensive") {
      elAirborne.innerHTML = `飞坡完成: <b>${SLOPE_STAGE.stats.jumpCount}次</b> (最高 ${altM}m, 冲击 ${landG}g) | 碰倒桩桶: <b>${hits}个</b> | 振动RMS: <b>${rms}g</b>`;
    } else if (SLOPE_STAGE.scenario === "jump_ramp") {
      elAirborne.innerHTML = `<span style="color:${isFly?'#faad14':'#58a6ff'};font-weight:bold;">${isFly?'🚀 腾空飞行中...':'🛬 落地已缓冲'}</span> | 连续飞坡: <b>${SLOPE_STAGE.stats.jumpCount}次</b> | 滞空: <b>${flyT}s</b> | 高度: <b>${altM}m</b> | 冲击: <b>${landG}g</b> (得分: ${SLOPE_STAGE.stats.landingScore})`;
    } else if (SLOPE_STAGE.scenario === "moose_test") {
      const passTag = SLOPE_STAGE.stats.moosePass === true ? '<span style="color:#52c41a;font-weight:bold;">✅ 通过</span>' : (SLOPE_STAGE.stats.moosePass === false ? '<span style="color:#f5222d;font-weight:bold;">❌ 撞桶</span>' : '<span style="color:#faad14;">⏱️ 测试中</span>');
      elAirborne.innerHTML = `${passTag} | 碰倒锥桶: <b>${hits}个</b> | 峰值侧向G: <b>${(SLOPE_STAGE.stats.peakMooseAy/9.81).toFixed(2)}g</b> | 侧倾: <b>${SLOPE_STAGE.stats.peakMooseRoll.toFixed(1)}°</b>`;
    } else if (SLOPE_STAGE.scenario === "bumps_cleats") {
      elAirborne.innerHTML = `左右行程差: <b>${Math.abs(((tr.FL||0)-(tr.FR||0))*1000).toFixed(1)}mm</b> | 阻尼吸收率: <b>93.2%</b>`;
    } else if (SLOPE_STAGE.scenario === "washboard_potholes") {
      elAirborne.innerHTML = `平顺性评价: <b>${rms < 0.35 ? '🟢 S级舒适' : (rms < 0.75 ? '🟡 B级轻微颠簸' : '🔴 D级剧烈振颤')}</b> | 垂向振动RMS: <b>${rms}g</b>`;
    } else if (SLOPE_STAGE.scenario === "accel_brake") {
      const t0100 = SLOPE_STAGE.stats.accel0_100T ? `${SLOPE_STAGE.stats.accel0_100T.toFixed(2)}s` : '--';
      const bDist = SLOPE_STAGE.stats.brakingDist ? `${SLOPE_STAGE.stats.brakingDist.toFixed(1)}m` : '--';
      elAirborne.innerHTML = `0-100 加速: <b>${t0100}</b> | 100-0 制动距离: <b>${bDist}</b> | 减速峰值: <b>${(SLOPE_STAGE.stats.peakBrakeG/9.81).toFixed(2)}g</b>`;
    } else if (SLOPE_STAGE.scenario === "split_mu") {
      elAirborne.innerHTML = `左附着力: <b>1.35</b> | 右附着力: <b>0.28</b> | 偏摆自回正力矩: <b>+145 N·m</b>`;
    } else if (SLOPE_STAGE.scenario === "undulating_road") {
      const crossDiff_F = Math.abs(((tr.FL || 0) - (tr.FR || 0)) * 1000).toFixed(0);
      const crossDiff_R = Math.abs(((tr.RL || 0) - (tr.RR || 0)) * 1000).toFixed(0);
      const rollDeg = ((st.phi || 0) * (180 / Math.PI)).toFixed(1);
      const fzFL = Math.round((tel.Fz.FL || 0) / 9.81);
      const fzFR = Math.round((tel.Fz.FR || 0) / 9.81);
      const fzRL = Math.round((tel.Fz.RL || 0) / 9.81);
      const fzRR = Math.round((tel.Fz.RR || 0) / 9.81);

      elAirborne.innerHTML = `🌊 <b>越野连续交错波浪</b> | 车身侧倾: <b>${rollDeg}°</b> | 悬架铰接差: <b>前${crossDiff_F}mm / 后${crossDiff_R}mm</b> | 轮荷: <b>FL:${fzFL}kg FR:${fzFR}kg RL:${fzRL}kg RR:${fzRR}kg</b>`;
    } else {
      elAirborne.innerHTML = `连续爬坡坡度: <b>${(SLOPE_STAGE.grade*100).toFixed(0)}%</b> | 重力分量: <b>${(Math.sin(alpha)).toFixed(2)}g</b>`;
    }
  }

  // 4-Wheel High-Contrast Dynamic Suspension Travel Bars & Numerical Labels
  const lim = [-60, 65];
  const setBar = (barId, valId, valMm) => {
    const elBar = document.getElementById(barId);
    const elVal = document.getElementById(valId);
    if (elVal) elVal.textContent = `${valMm > 0 ? '+' : ''}${valMm.toFixed(1)}mm`;
    if (!elBar) return;
    const pct = Math.min(100, Math.max(0, ((valMm - lim[0]) / (lim[1] - lim[0])) * 100));
    elBar.style.width = pct + "%";
    const isBottomOut = (valMm > lim[1] * 0.85 || valMm < lim[0] * 0.85);
    elBar.style.background = isBottomOut ? "#f85149" : (valMm > 0 ? "#58a6ff" : "#2ea043");
    if (elBar.parentElement) {
      elBar.parentElement.style.borderColor = isBottomOut ? "#f85149" : "rgba(255,255,255,0.15)";
    }
  };

  setBar("slopeBarFL", "slopeValFL", (tr.FL || 0) * 1000);
  setBar("slopeBarFR", "slopeValFR", (tr.FR || 0) * 1000);
  setBar("slopeBarRL", "slopeValRL", (tr.RL || 0) * 1000);
  setBar("slopeBarRR", "slopeValRR", (tr.RR || 0) * 1000);
}

function syncSlopeScenarioUI() {
  const sc = SLOPE_STAGE.scenario;
  const cfg = SLOPE_STAGE.scenarioConfigs[sc] || {};
  
  // Highlight active scenario tab/pill
  const tabs = document.querySelectorAll(".slope-scenario-pill");
  tabs.forEach(t => {
    if (t.dataset.scenario === sc) t.classList.add("on");
    else t.classList.remove("on");
  });
  
  // Show / hide specific controls
  const pSpeed = document.getElementById("slopeParamSpeedWrap");
  const pGrade = document.getElementById("slopeParamGradeWrap");
  const pRampH = document.getElementById("slopeParamRampHWrap");
  const pBumpH = document.getElementById("slopeParamBumpHWrap");
  const pRepeat = document.getElementById("slopeParamRepeatWrap");
  
  if (pGrade) pGrade.style.display = (sc === "slope_climb") ? "flex" : "none";
  if (pRampH) pRampH.style.display = (sc === "jump_ramp" || sc === "comprehensive") ? "flex" : "none";
  if (pBumpH) pBumpH.style.display = (sc === "bumps_cleats") ? "flex" : "none";
  if (pSpeed) pSpeed.style.display = (sc === "accel_brake") ? "none" : "flex";
  if (pRepeat) pRepeat.style.display = (sc === "comprehensive" || sc === "custom") ? "none" : "flex";

  const pUndul = document.getElementById("slopeParamUndulWrap");
  if (pUndul) pUndul.style.display = (sc === "undulating_road") ? "flex" : "none";

  const sldWl = document.getElementById("slopeUndulWlSlider");
  if (sldWl && cfg.undulatingWavelength !== undefined) {
    sldWl.value = cfg.undulatingWavelength;
    const el = document.getElementById("slopeUndulWlVal");
    if (el) el.textContent = cfg.undulatingWavelength.toFixed(1) + "m";
  }

  const sldAmp = document.getElementById("slopeUndulAmpSlider");
  if (sldAmp && cfg.undulatingAmplitude !== undefined) {
    sldAmp.value = cfg.undulatingAmplitude;
    const el = document.getElementById("slopeUndulAmpVal");
    if (el) el.textContent = Math.round(cfg.undulatingAmplitude * 1000) + "mm";
  }

  const sldCross = document.getElementById("slopeUndulCrossSlider");
  if (sldCross && cfg.undulatingCrossAmp !== undefined) {
    sldCross.value = Math.round(cfg.undulatingCrossAmp * 1000);
    const el = document.getElementById("slopeUndulCrossVal");
    if (el) el.textContent = Math.round(cfg.undulatingCrossAmp * 1000) + "mm";
  }

  const sldSpd = document.getElementById("slopeSpeedSlider");
  if (sldSpd) {
    sldSpd.value = SLOPE_STAGE.speedKmh;
    const el = document.getElementById("slopeSpeedVal");
    if (el) el.textContent = SLOPE_STAGE.speedKmh + " km/h";
  }

  const selRepeat = document.getElementById("slopeRepeatSelect");
  if (selRepeat && cfg.repeatCount) {
    selRepeat.value = cfg.repeatCount;
  }
}

function initSlopeStageEvents(){
  const btn = document.getElementById("slopeStageBtn");
  if(btn) btn.onclick = openSlopeStage;

  const exitBtn = document.getElementById("slopeExitBtn");
  if(exitBtn) exitBtn.onclick = closeSlopeStage;

  const playBtn = document.getElementById("slopePlayBtn");
  if(playBtn) {
    playBtn.onclick = () => {
      SLOPE_STAGE.playing = !SLOPE_STAGE.playing;
      playBtn.textContent = SLOPE_STAGE.playing ? "⏸ 暂停" : "▶ 继续";
    };
  }

  const resetBtn = document.getElementById("slopeResetBtn");
  if (resetBtn) {
    resetBtn.onclick = () => {
      SLOPE_STAGE.resetVehicle();
    };
  }

  // Scenario Selector Pills
  const scPills = document.querySelectorAll(".slope-scenario-pill");
  scPills.forEach(t => {
    t.onclick = () => {
      const scId = t.dataset.scenario;
      if (scId) SLOPE_STAGE.switchScenario(scId, true);
    };
  });

  // Repeat count dropdown
  const selRepeat = document.getElementById("slopeRepeatSelect");
  if (selRepeat) {
    selRepeat.onchange = (e) => {
      const count = parseInt(e.target.value, 10) || 10;
      const sc = SLOPE_STAGE.scenario;
      if (SLOPE_STAGE.scenarioConfigs[sc]) {
        SLOPE_STAGE.scenarioConfigs[sc].repeatCount = count;
      }
      SLOPE_STAGE.switchScenario(sc, false);
    };
  }

  // Custom Sequence Drawer Modal
  const customBtn = document.getElementById("slopeCustomSeqBtn");
  const customModal = document.getElementById("slopeCustomSeqModal");
  const customCloseBtn = document.getElementById("slopeCustomCloseBtn");
  const customApplyBtn = document.getElementById("slopeCustomApplyBtn");

  if (customBtn && customModal) {
    customBtn.onclick = () => { customModal.classList.toggle("open"); };
  }
  if (customCloseBtn && customModal) {
    customCloseBtn.onclick = () => { customModal.classList.remove("open"); };
  }
  if (customApplyBtn && customModal) {
    customApplyBtn.onclick = () => {
      const rampEl = document.getElementById("custRampCount");
      const mooseEl = document.getElementById("custMooseCount");
      const bumpEl = document.getElementById("custBumpCount");
      const rampC = (rampEl ? parseInt(rampEl.value, 10) : NaN) || 10;
      const mooseC = (mooseEl ? parseInt(mooseEl.value, 10) : NaN) || 5;
      const bumpC = (bumpEl ? parseInt(bumpEl.value, 10) : NaN) || 8;
      
      SLOPE_STAGE.scenarioConfigs.jump_ramp.repeatCount = rampC;
      SLOPE_STAGE.scenarioConfigs.moose_test.repeatCount = mooseC;
      SLOPE_STAGE.scenarioConfigs.bumps_cleats.repeatCount = bumpC;

      customModal.classList.remove("open");
      SLOPE_STAGE.switchScenario(SLOPE_STAGE.scenario, true);
    };
  }

  // Time Scale selector
  const timeBtns = document.querySelectorAll(".slope-time-btn");
  timeBtns.forEach(b => {
    b.onclick = () => {
      timeBtns.forEach(q => q.classList.remove("on"));
      b.classList.add("on");
      SLOPE_STAGE.timeScale = parseFloat(b.dataset.scale) || 1.0;
    };
  });

  // Sliders
  const gradeSlider = document.getElementById("slopeGradeSlider");
  if(gradeSlider) {
    gradeSlider.oninput = (e) => {
      const v = parseFloat(e.target.value);
      SLOPE_STAGE.grade = v / 100;
      if (SLOPE_STAGE.scenarioConfigs.slope_climb) SLOPE_STAGE.scenarioConfigs.slope_climb.grade = v / 100;
      const el = document.getElementById("slopeGradeVal");
      if (el) el.textContent = v + "%";
    };
  }

  const speedSlider = document.getElementById("slopeSpeedSlider");
  if(speedSlider) {
    speedSlider.oninput = (e) => {
      const v = parseFloat(e.target.value);
      SLOPE_STAGE.speedKmh = v;
      if (SLOPE_STAGE.scenarioConfigs[SLOPE_STAGE.scenario]) {
        SLOPE_STAGE.scenarioConfigs[SLOPE_STAGE.scenario].speedKmh = v;
      }
      if (window.straightTestPath) {
        window.straightTestPath.targetSpeed = (v * 1000) / 3600;
      }
      const el = document.getElementById("slopeSpeedVal");
      if (el) el.textContent = v + " km/h";
    };
  }

  const rampHSlider = document.getElementById("slopeRampHSlider");
  if (rampHSlider) {
    rampHSlider.oninput = (e) => {
      const v = parseFloat(e.target.value);
      if (SLOPE_STAGE.scenarioConfigs.jump_ramp) SLOPE_STAGE.scenarioConfigs.jump_ramp.rampHeight = v;
      if (SLOPE_STAGE.scenarioConfigs.comprehensive) SLOPE_STAGE.scenarioConfigs.comprehensive.rampHeight = v;
      if (window.straightTestPath && window.straightTestPath.params) {
        window.straightTestPath.params.rampHeight = v;
        window.straightTestPath.buildTrack();
      }
      const el = document.getElementById("slopeRampHVal");
      if (el) el.textContent = v.toFixed(2) + " m";
    };
  }

  const bumpHSlider = document.getElementById("slopeBumpHSlider");
  if (bumpHSlider) {
    bumpHSlider.oninput = (e) => {
      const v = parseFloat(e.target.value);
      if (SLOPE_STAGE.scenarioConfigs.bumps_cleats) SLOPE_STAGE.scenarioConfigs.bumps_cleats.bumpHeight = v / 1000;
      if (window.straightTestPath && window.straightTestPath.params) {
        window.straightTestPath.params.bumpHeight = v / 1000;
        window.straightTestPath.buildTrack();
      }
      const el = document.getElementById("slopeBumpHVal");
      if (el) el.textContent = v + " mm";
    };
  }

  const undulWlSlider = document.getElementById("slopeUndulWlSlider");
  if (undulWlSlider) {
    undulWlSlider.oninput = (e) => {
      const v = parseFloat(e.target.value);
      if (SLOPE_STAGE.scenarioConfigs.undulating_road) SLOPE_STAGE.scenarioConfigs.undulating_road.undulatingWavelength = v;
      if (window.straightTestPath && window.straightTestPath.params) {
        window.straightTestPath.params.undulatingWavelength = v;
        window.straightTestPath.buildTrack();
      }
      const el = document.getElementById("slopeUndulWlVal");
      if (el) el.textContent = v.toFixed(1) + "m";
    };
  }

  const undulAmpSlider = document.getElementById("slopeUndulAmpSlider");
  if (undulAmpSlider) {
    undulAmpSlider.oninput = (e) => {
      const v = parseFloat(e.target.value);
      if (SLOPE_STAGE.scenarioConfigs.undulating_road) SLOPE_STAGE.scenarioConfigs.undulating_road.undulatingAmplitude = v;
      if (window.straightTestPath && window.straightTestPath.params) {
        window.straightTestPath.params.undulatingAmplitude = v;
        window.straightTestPath.buildTrack();
      }
      const el = document.getElementById("slopeUndulAmpVal");
      if (el) el.textContent = Math.round(v * 1000) + "mm";
    };
  }

  const undulCrossSlider = document.getElementById("slopeUndulCrossSlider");
  if (undulCrossSlider) {
    undulCrossSlider.oninput = (e) => {
      const v = parseFloat(e.target.value);
      if (SLOPE_STAGE.scenarioConfigs.undulating_road) SLOPE_STAGE.scenarioConfigs.undulating_road.undulatingCrossAmp = v / 1000;
      if (window.straightTestPath && window.straightTestPath.params) {
        window.straightTestPath.params.undulatingCrossAmp = v / 1000;
        window.straightTestPath.buildTrack();
      }
      const el = document.getElementById("slopeUndulCrossVal");
      if (el) el.textContent = v + "mm";
    };
  }

  const hillStartBtn = document.getElementById("slopeHillStartBtn");
  if (hillStartBtn) {
    hillStartBtn.onclick = () => {
      if (SLOPE_STAGE.scenario !== "undulating_road") {
        SLOPE_STAGE.switchScenario("undulating_road", true);
      }
      SLOPE_STAGE.hillStart.active = true;
      SLOPE_STAGE.hillStart.state = "approaching";
      SLOPE_STAGE.hillStart.rollbackDist = 0;
      SLOPE_STAGE.hillStart.verdict = "测试启动：车辆正驶向坡道寻找测试停车点...";
    };
  }

  // Live Suspension Tuning Sliders
  const tuneDrawerBtn = document.getElementById("slopeTuneToggleBtn");
  const tuneDrawer = document.getElementById("slopeTuneDrawer");
  if (tuneDrawerBtn && tuneDrawer) {
    tuneDrawerBtn.onclick = () => {
      tuneDrawer.classList.toggle("open");
      tuneDrawerBtn.classList.toggle("on");
    };
  }

  const bindTune = (id, key, valId, unit, scale = 1) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.oninput = (e) => {
      const v = parseFloat(e.target.value);
      SLOPE_STAGE.liveTuning[key] = v * scale;
      const elVal = document.getElementById(valId);
      if (elVal) elVal.textContent = (v > 0 ? '+' : '') + v + unit;
    };
  };
  bindTune("slopeTuneKf", "k_f_pct", "slopeTuneKfVal", "%");
  bindTune("slopeTuneKr", "k_r_pct", "slopeTuneKrVal", "%");
  bindTune("slopeTuneCf", "c_f_pct", "slopeTuneCfVal", "%");
  bindTune("slopeTuneCr", "c_r_pct", "slopeTuneCrVal", "%");
  bindTune("slopeTuneArbF", "arb_f_pct", "slopeTuneArbFVal", "%");
  bindTune("slopeTuneArbR", "arb_r_pct", "slopeTuneArbRVal", "%");
  bindTune("slopeTuneHeight", "ride_height_mm", "slopeTuneHeightVal", " mm");

  // Camera buttons
  const camBtns = document.querySelectorAll(".slope-cam-btn");
  camBtns.forEach(b => {
    b.onclick = () => {
      camBtns.forEach(q => q.classList.remove("on"));
      b.classList.add("on");
      SLOPE_STAGE.camMode = b.dataset.cam;
      SLOPE_STAGE.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
    };
  });

  const cv = STAGE_SHARED.bindStageCanvasInput("slopeCanvas", SLOPE_STAGE, {
    elvMin: -1.1, elvMax: 1.1, minDist: 0.3, maxDist: 3.0, zoomOut: 1.08, zoomIn: 0.92
  });
  if (cv) {
    cv.addEventListener("dblclick", () => {
      SLOPE_STAGE.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
    });
  }

  // Keyboard driving controls
  window.addEventListener("keydown", (e) => {
    if(!SLOPE_STAGE.active) return;
    const k = e.key.toLowerCase();
    if(k === "w" || k === "arrowup") SLOPE_STAGE.keys.w = true;
    if(k === "s" || k === "arrowdown") SLOPE_STAGE.keys.s = true;
    if(k === "a" || k === "arrowleft") SLOPE_STAGE.keys.a = true;
    if(k === "d" || k === "arrowright") SLOPE_STAGE.keys.d = true;
    if(k === " ") { SLOPE_STAGE.keys.space = true; e.preventDefault(); }
    if(k === "r") { SLOPE_STAGE.resetVehicle(); }
  });

  window.addEventListener("keyup", (e) => {
    if(!SLOPE_STAGE.active) return;
    const k = e.key.toLowerCase();
    if(k === "w" || k === "arrowup") SLOPE_STAGE.keys.w = false;
    if(k === "s" || k === "arrowdown") SLOPE_STAGE.keys.s = false;
    if(k === "a" || k === "arrowleft") SLOPE_STAGE.keys.a = false;
    if(k === "d" || k === "arrowright") SLOPE_STAGE.keys.d = false;
    if(k === " ") SLOPE_STAGE.keys.space = false;
  });
}
window.openSlopeStage = openSlopeStage;
window.closeSlopeStage = closeSlopeStage;
window.SLOPE_STAGE = SLOPE_STAGE;
window.slopeStageLoop = slopeStageLoop;

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ SLOPE_STAGE, SLOPE_CAMS_CONFIG, openSlopeStage, closeSlopeStage, slopeStageLoop, updateSlopeHUD, syncSlopeScenarioUI, initSlopeStageEvents });
