/* =====================================================================
   SKIDPAD STAGE: 60-FPS 15-DOF CONSTANT RADIUS CORNERING DYNAMICS
   ===================================================================== */
const SKIDPAD_STAGE = {
  active: false,
  playing: true,
  autoPilot: true,
  mode: "steady", // "steady" | "sweep"
  dir: -1,        // -1: CCW (left turn), +1: CW (right turn)
  radius: 15.25,  // meters (Standard ISO/FSAE skidpad radius)
  speedKmh: 45.0, // km/h
  camMode: "behind",
  camOrbit: { az: 0, elv: 0, distFactor: 1.0 },
  lastTime: 0,
  drag: null,
  cachedScene: null,
  rebuildCadence: 0,
  lapCount: 0,
  lapStartTime: 0,
  lastLapTime: 0,
  lastTheta: 0,
  peakAy: 0,
  skidTrails: [], // [{x, y, alpha, t}]
  keys: { w: false, s: false, a: false, d: false, space: false }
};

const SKIDPAD_CAMS_CONFIG = {
  behind:  { dx: 0,     dy: -4500, dz: 1200, lookDy: 800,  lookDz: 350, fov: 1.5 },
  blimp:   { dx: 0,     dy: -24000, dz: 32000, lookDy: 0,   lookDz: 0,   fov: 1.4 },
  outer:   { dx: 4500,  dy: -1200, dz: 900,  lookDy: 400,  lookDz: 300, fov: 1.5 },
  center:  { dx: 0,     dy: 0,     dz: 1500, lookDy: 0,    lookDz: 400, fov: 1.4 },
  cockpit: { dx: 0,     dy: -150,  dz: 620,  lookDy: 2500, lookDz: 350, fov: 1.3 }
};

function openSkidpadStage(){
  const modal = document.getElementById("skidpadStageModal");
  if(!modal) return;
  /* F-31（2026-08-30）：与 openCircuitStage 同款——先关其它舞台，防止
     slope/skidpad/circuit 多个 rAF 循环并行争写同一 SIM.FR/FL/RR/RL。 */
  if (window.SLOPE_STAGE && SLOPE_STAGE.active) closeSlopeStage();
  if (window.CIRCUIT_STAGE && CIRCUIT_STAGE.active) closeCircuitStage();
  SKIDPAD_STAGE.active = true;
  SKIDPAD_STAGE.playing = true;
  SKIDPAD_STAGE.autoPilot = true;
  SKIDPAD_STAGE.lastTime = performance.now();
  SKIDPAD_STAGE.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
  SKIDPAD_STAGE.cachedScene = null;
  SKIDPAD_STAGE.rebuildCadence = 0;
  SKIDPAD_STAGE.lapCount = 0;
  SKIDPAD_STAGE.lapStartTime = performance.now();
  SKIDPAD_STAGE.lastLapTime = 0;
  SKIDPAD_STAGE.peakAy = 0;
  SKIDPAD_STAGE.skidTrails = [];
  
  const vehName = (VEHICLE_PRESETS[S.vehicleType]||{}).name || "Formula SAE";
  const elName = document.getElementById("skidpadVehName");
  if(elName) elName.textContent = vehName;
  modal.classList.add("show");

  const cv = document.getElementById("skidpadCanvas");
  if(cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.clientWidth * dpr;
    cv.height = cv.clientHeight * dpr;
  }
  
  /* G14（2026-08-31）F-61：与 openSlopeStage 同款防御——初始化失败要把错误
     画到画布上，而不是留一片空白。 */
  try {
    // Initial car position at (R, 0) facing North (psi = 0)
    const initSpeedMs = (SKIDPAD_STAGE.speedKmh * 1000) / 3600;
    window.skidpadEngine = new VehicleDynamics15DOF(S, SIM, initSpeedMs);
    window.skidpadPilot = new UniversalAutoPilot(S);
    window.skidpadPilot.setPath(new CirclePath(SKIDPAD_STAGE.radius, SKIDPAD_STAGE.dir, initSpeedMs));
    window.skidpadPilot.active = true;
    /* 2026-11-26（P1 修复）：与 slope/circuit/fsae 对齐，把引擎交给 pilot，
       否则失重淡化/轮胎峰滑移/遥测反馈全部缺失（定圆本不受影响，但口径要一致）。 */
    window.skidpadPilot.eng = window.skidpadEngine;

    const R = SKIDPAD_STAGE.radius;
    window.skidpadEngine.state.X = R;
    window.skidpadEngine.state.Y = 0;
    window.skidpadEngine.state.Z = 0;
    window.skidpadEngine.state.phi = 0;
    window.skidpadEngine.state.theta = 0;
    window.skidpadEngine.state.psi = (SKIDPAD_STAGE.dir === -1) ? 0 : Math.PI; // Heading North for CCW, South for CW
    window.skidpadEngine.state.u = initSpeedMs;
    window.skidpadEngine.state.v = 0;
    window.skidpadEngine.state.r = 0;
    SKIDPAD_STAGE.lastTheta = 0;

    requestAnimationFrame(skidpadStageLoop);
  } catch(err) {
    console.error("Skidpad Stage Init Error:", err);
    SKIDPAD_STAGE.active = false;
    paintStageError("skidpadCanvas", "定圆舞台初始化失败", err);
  }
}

function closeSkidpadStage(){
  const modal = document.getElementById("skidpadStageModal");
  if(modal) modal.classList.remove("show");
  SKIDPAD_STAGE.active = false;
  if (typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.silence();
  S.rack = 0; S.swAngle = 0;
  rebuild();
}

function skidpadStageLoop(now){
  if(!SKIDPAD_STAGE.active) return;
  const dt = Math.min(0.033, (now - (SKIDPAD_STAGE.lastTime || now)) / 1000);
  SKIDPAD_STAGE.lastTime = now;

  const R_target = SKIDPAD_STAGE.radius;
  const dir = SKIDPAD_STAGE.dir; // -1: CCW (left), +1: CW (right)
  const eng = window.skidpadEngine;

  // 1. Universal Auto Pilot integration
  let ctrl = { steer: 0, throttle: 0, brake: 0 };
  let targetSpeedMs = (SKIDPAD_STAGE.speedKmh * 1000) / 3600;

  // Limit Grip Sweep Mode: Slowly ramp speed
  if(SKIDPAD_STAGE.mode === "sweep" && SKIDPAD_STAGE.playing) {
    SKIDPAD_STAGE.speedKmh += 0.5 * dt;
    if(SKIDPAD_STAGE.speedKmh > 105) SKIDPAD_STAGE.speedKmh = 105;
    const speedSlider = document.getElementById("skidpadSpeedSlider");
    if(speedSlider) speedSlider.value = SKIDPAD_STAGE.speedKmh.toFixed(0);
    const speedVal = document.getElementById("skidpadSpeedVal");
    if(speedVal) speedVal.textContent = SKIDPAD_STAGE.speedKmh.toFixed(0) + " km/h";
    targetSpeedMs = (SKIDPAD_STAGE.speedKmh * 1000) / 3600;
  }

  const isUserManual = (SKIDPAD_STAGE.keys.w || SKIDPAD_STAGE.keys.s || SKIDPAD_STAGE.keys.a || SKIDPAD_STAGE.keys.d || SKIDPAD_STAGE.keys.space);

  if (isUserManual) {
    SKIDPAD_STAGE.autoPilot = false;
    if (window.skidpadPilot) window.skidpadPilot.active = false;
    if(SKIDPAD_STAGE.keys.a) ctrl.steer -= 14;
    if(SKIDPAD_STAGE.keys.d) ctrl.steer += 14;
    if(SKIDPAD_STAGE.keys.w) ctrl.throttle = 1.0;
    if(SKIDPAD_STAGE.keys.s || SKIDPAD_STAGE.keys.space) ctrl.brake = 1.0;
  } else {
    SKIDPAD_STAGE.autoPilot = true;
    if (window.skidpadPilot && eng) {
      window.skidpadPilot.active = true;
      // Update dynamic target parameters
      if (window.skidpadPilot.path) {
        window.skidpadPilot.path.R = SKIDPAD_STAGE.radius;
        window.skidpadPilot.path.dir = SKIDPAD_STAGE.dir;
        window.skidpadPilot.path.targetSpeed = targetSpeedMs;
      } else {
        window.skidpadPilot.setPath(new CirclePath(SKIDPAD_STAGE.radius, SKIDPAD_STAGE.dir, targetSpeedMs));
      }
      ctrl = window.skidpadPilot.drive(eng.state, dt);
    }
  }

  if(SKIDPAD_STAGE.playing && eng) {
    eng.step(ctrl, { grade: 0, bumpNoise: 0, roadIso: stageRoadIso() }, dt);
    
    // Lap Timing detection (crossing positive X-axis in CCW / CW)
    const st = eng.state;
    const curTheta = Math.atan2(st.Y, st.X);
    if(dir === -1) {
      if(SKIDPAD_STAGE.lastTheta < 0 && curTheta >= 0 && Math.abs(curTheta - SKIDPAD_STAGE.lastTheta) < 2.0) {
        SKIDPAD_STAGE.lapCount++;
        SKIDPAD_STAGE.lastLapTime = (now - SKIDPAD_STAGE.lapStartTime) / 1000;
        SKIDPAD_STAGE.lapStartTime = now;
      }
    } else {
      if(SKIDPAD_STAGE.lastTheta > 0 && curTheta <= 0 && Math.abs(curTheta - SKIDPAD_STAGE.lastTheta) < 2.0) {
        SKIDPAD_STAGE.lapCount++;
        SKIDPAD_STAGE.lastLapTime = (now - SKIDPAD_STAGE.lapStartTime) / 1000;
        SKIDPAD_STAGE.lapStartTime = now;
      }
    }
    SKIDPAD_STAGE.lastTheta = curTheta;

    // Record tire skid marks
    if(Math.abs(eng.telemetry.ay) > 0.6) {
      SKIDPAD_STAGE.skidTrails.push({
        x: st.X * 1000,
        y: st.Y * 1000,
        ay: Math.abs(eng.telemetry.ay),
        t: now
      });
      if(SKIDPAD_STAGE.skidTrails.length > 250) SKIDPAD_STAGE.skidTrails.shift();
    }
  }

  try {
    const st = eng.state;
    const tel = eng.telemetry;

    // Kinematics update at full frame rate to stay strictly locked to body Z/pitch/roll
    SKIDPAD_STAGE.rebuildCadence++;
    STAGE_SHARED.syncVehicleMesh(tel, ctrl.steer, { clampTravel: false, rackScale: -1.8 });
    const glSkid = typeof CAR3D_GL !== "undefined" && CAR3D_GL.isActiveForStage();
    if (!glSkid && (SKIDPAD_STAGE.rebuildCadence % 3 === 0 || !SKIDPAD_STAGE.cachedScene)) {
      SKIDPAD_STAGE.cachedScene = buildScenePRO();
    }

    /* F-35（2026-08-30）：轮胎转角真积分（同 slopeStage/circuitStage 修复） */
    const spinDtK = (now - (SKIDPAD_STAGE.lastDt || now)) / 1000;
    SKIDPAD_STAGE.lastDt = now;
    STAGE_SHARED.integrateTireSpin(st, spinDtK);

    renderSkidpadScene(st, tel, ctrl);
    updateSkidpadHUD(st, tel, ctrl, now);
    if (typeof LABSUS_AUDIO !== "undefined") {
      if (SKIDPAD_STAGE.playing && eng) {
        LABSUS_AUDIO.updateFromVehicleFrame({
          vehType: typeof S !== "undefined" ? S.vehicleType : "formula",
          ptSpec: typeof POWERTRAIN !== "undefined" ? POWERTRAIN.spec : null,
          ptOut: eng._ptOut,
          u: st.u, v: st.v,
          throttle: ctrl.throttle, brake: ctrl.brake,
          tel,
          surface: "dry",
          mu: 1.35
        });
      } else {
        LABSUS_AUDIO.silence();
      }
    }
  } catch(err) {
    console.error("Skidpad Render Error:", err);
    paintStageError("skidpadCanvas", "定圆舞台渲染失败", err);
  }

  requestAnimationFrame(skidpadStageLoop);
}

function renderSkidpadScene(st, tel, ctrl){
  const cv = document.getElementById("skidpadCanvas");
  if(!cv) return;
  const ctx = cv.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if(cv.width !== cv.clientWidth * dpr || cv.height !== cv.clientHeight * dpr){
    cv.width = cv.clientWidth * dpr;
    cv.height = cv.clientHeight * dpr;
  }
  const w = cv.width / dpr, h = cv.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Sky & Atmosphere Background (Daytime clear horizon for Formula / WebGL realism)
  const glSkidActive = (typeof CAR3D_GL !== "undefined" && CAR3D_GL.isActiveForStage());
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (glSkidActive) {
    skyGrad.addColorStop(0, "#4c74ab");
    skyGrad.addColorStop(0.36, "#9ec0e0");
    skyGrad.addColorStop(0.47, "#d4e2ef");
    skyGrad.addColorStop(0.50, "#1d2633");
    skyGrad.addColorStop(1, "#151c26");
  } else {
    skyGrad.addColorStop(0, "#0c131f");
    skyGrad.addColorStop(0.6, "#080c14");
    skyGrad.addColorStop(1, "#030508");
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  const R_mm = SKIDPAD_STAGE.radius * 1000;
  const trackW_mm = 6500;
  const Rin_mm = Math.max(1000, R_mm - trackW_mm / 2);
  const Rout_mm = R_mm + trackW_mm / 2;

  // Camera Coordinate Matrix
  const camCfg = SKIDPAD_CAMS_CONFIG[SKIDPAD_STAGE.camMode] || SKIDPAD_CAMS_CONFIG.behind;
  const { dx: cam_dx, dy: cam_dy, dz: cam_dz } = STAGE_SHARED.computeOrbitOffset(camCfg, SKIDPAD_STAGE.camOrbit);

  const carX_mm = st.X * 1000;
  const carY_mm = st.Y * 1000;
  const carYaw = st.psi;

  // Transform Camera Eye and LookTarget relative to vehicle or track center
  let E_x, E_y, E_z;
  let look_x, look_y, look_z;

  if(SKIDPAD_STAGE.camMode === "center") {
    E_x = 0; E_y = 0; E_z = cam_dz;
    look_x = carX_mm; look_y = carY_mm; look_z = 350;
  } else if(SKIDPAD_STAGE.camMode === "blimp") {
    E_x = cam_dx; E_y = cam_dy; E_z = Math.max(8000, cam_dz);
    look_x = 0; look_y = 0; look_z = 0;
  } else {
    // Follows car heading
    const cY = Math.cos(carYaw), sY = Math.sin(carYaw);
    E_x = carX_mm + (-sY * cam_dy + cY * cam_dx);
    E_y = carY_mm + ( cY * cam_dy + sY * cam_dx);
    E_z = Math.max(150, cam_dz);
    look_x = carX_mm + (-sY * camCfg.lookDy);
    look_y = carY_mm + ( cY * camCfg.lookDy);
    look_z = camCfg.lookDz || 350;
  }

  const fovDist = Math.min(w, h) * (camCfg.fov || 1.5);
  const { fw, rt, up, projFast } = STAGE_SHARED.createProjector(
    [E_x, E_y, E_z], [look_x, look_y, look_z], [0, 0, 1], w, h, fovDist, 80
  );

  // 2. Render Circular Skidpad Ground Track
  const segs = 48;
  const angleStep = (Math.PI * 2) / segs;

  // Asphalt Ring
  for(let i = 0; i < segs; i++){
    const a1 = i * angleStep, a2 = (i + 1) * angleStep;
    const p1 = projFast(Rin_mm * Math.cos(a1), Rin_mm * Math.sin(a1), 0);
    const p2 = projFast(Rout_mm * Math.cos(a1), Rout_mm * Math.sin(a1), 0);
    const p3 = projFast(Rout_mm * Math.cos(a2), Rout_mm * Math.sin(a2), 0);
    const p4 = projFast(Rin_mm * Math.cos(a2), Rin_mm * Math.sin(a2), 0);

    if(p1 && p2 && p3 && p4){
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(p4[0], p4[1]);
      ctx.closePath();
      ctx.fillStyle = (i % 2 === 0) ? "#161c24" : "#131820";
      ctx.fill();
    }
  }

  // Inner & Outer Checkered Kerbs
  const kerbW = 600;
  for(let i = 0; i < segs; i++){
    const a1 = i * angleStep, a2 = (i + 1) * angleStep;
    const isRed = (i % 2 === 0);
    const kerbCol = isRed ? "#e74c3c" : "#ecf0f1";

    // Outer Kerb
    const ok1 = projFast(Rout_mm * Math.cos(a1), Rout_mm * Math.sin(a1), 15);
    const ok2 = projFast((Rout_mm + kerbW) * Math.cos(a1), (Rout_mm + kerbW) * Math.sin(a1), 25);
    const ok3 = projFast((Rout_mm + kerbW) * Math.cos(a2), (Rout_mm + kerbW) * Math.sin(a2), 25);
    const ok4 = projFast(Rout_mm * Math.cos(a2), Rout_mm * Math.sin(a2), 15);
    if(ok1 && ok2 && ok3 && ok4){
      ctx.beginPath();
      ctx.moveTo(ok1[0], ok1[1]); ctx.lineTo(ok2[0], ok2[1]); ctx.lineTo(ok3[0], ok3[1]); ctx.lineTo(ok4[0], ok4[1]);
      ctx.closePath();
      ctx.fillStyle = kerbCol; ctx.fill();
    }

    // Inner Kerb
    const ik1 = projFast((Rin_mm - kerbW) * Math.cos(a1), (Rin_mm - kerbW) * Math.sin(a1), 25);
    const ik2 = projFast(Rin_mm * Math.cos(a1), Rin_mm * Math.sin(a1), 15);
    const ik3 = projFast(Rin_mm * Math.cos(a2), Rin_mm * Math.sin(a2), 15);
    const ik4 = projFast((Rin_mm - kerbW) * Math.cos(a2), (Rin_mm - kerbW) * Math.sin(a2), 25);
    if(ik1 && ik2 && ik3 && ik4){
      ctx.beginPath();
      ctx.moveTo(ik1[0], ik1[1]); ctx.lineTo(ik2[0], ik2[1]); ctx.lineTo(ik3[0], ik3[1]); ctx.lineTo(ik4[0], ik4[1]);
      ctx.closePath();
      ctx.fillStyle = kerbCol; ctx.fill();
    }

    // Center Radius Guide Line (Golden yellow FSAE target path in WebGL mode, white dash otherwise)
    if (glSkidActive) {
      const cd1 = projFast(R_mm * Math.cos(a1), R_mm * Math.sin(a1), 2);
      const cd2 = projFast(R_mm * Math.cos(a2), R_mm * Math.sin(a2), 2);
      if(cd1 && cd2){
        ctx.beginPath(); ctx.moveTo(cd1[0], cd1[1]); ctx.lineTo(cd2[0], cd2[1]);
        ctx.strokeStyle = "#facc15"; ctx.lineWidth = 4.0; ctx.stroke();
      }
    } else if(i % 2 === 0){
      const cd1 = projFast(R_mm * Math.cos(a1 + angleStep*0.2), R_mm * Math.sin(a1 + angleStep*0.2), 2);
      const cd2 = projFast(R_mm * Math.cos(a1 + angleStep*0.8), R_mm * Math.sin(a1 + angleStep*0.8), 2);
      if(cd1 && cd2){
        ctx.beginPath(); ctx.moveTo(cd1[0], cd1[1]); ctx.lineTo(cd2[0], cd2[1]);
        ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 2.5; ctx.stroke();
      }
    }
  }

  // Pylon Cones (FSAE Yellow/Black & Blue/White Track Markers)
  for(let i = 0; i < 16; i++){
    const ang = i * (Math.PI * 2 / 16);
    const coneBase = projFast((Rin_mm - 150) * Math.cos(ang), (Rin_mm - 150) * Math.sin(ang), 0);
    const coneTop = projFast((Rin_mm - 150) * Math.cos(ang), (Rin_mm - 150) * Math.sin(ang), 400);
    if(coneBase && coneTop){
      ctx.beginPath();
      ctx.moveTo(coneBase[0]-7, coneBase[1]);
      ctx.lineTo(coneTop[0], coneTop[1]);
      ctx.lineTo(coneBase[0]+7, coneBase[1]);
      ctx.closePath();
      ctx.fillStyle = glSkidActive ? "#facc15" : "#ff6b35"; ctx.fill();
      if (glSkidActive) {
        const midL = [coneBase[0]*0.55 + coneTop[0]*0.45 - 3.5, coneBase[1]*0.55 + coneTop[1]*0.45];
        const midR = [coneBase[0]*0.55 + coneTop[0]*0.45 + 3.5, coneBase[1]*0.55 + coneTop[1]*0.45];
        const hiL  = [coneBase[0]*0.32 + coneTop[0]*0.68 - 2.2, coneBase[1]*0.32 + coneTop[1]*0.68];
        const hiR  = [coneBase[0]*0.32 + coneTop[0]*0.68 + 2.2, coneBase[1]*0.32 + coneTop[1]*0.68];
        ctx.beginPath();
        ctx.moveTo(midL[0], midL[1]); ctx.lineTo(midR[0], midR[1]);
        ctx.lineTo(hiR[0], hiR[1]); ctx.lineTo(hiL[0], hiL[1]);
        ctx.closePath();
        ctx.fillStyle = "#1e293b"; ctx.fill();
      }
    }
  }

  // Central Glowing Telemetry Gyro Compass
  const centerP0 = projFast(0, 0, 0);
  if(centerP0){
    const cR1 = projFast(1800, 0, 0);
    if(cR1){
      const radPix = Math.hypot(cR1[0] - centerP0[0], cR1[1] - centerP0[1]);
      ctx.beginPath();
      ctx.arc(centerP0[0], centerP0[1], radPix, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(243, 156, 18, 0.4)"; ctx.lineWidth = 1.5; ctx.stroke();
      
      const cN = projFast(0, 2400, 0), cS = projFast(0, -2400, 0);
      const cE = projFast(2400, 0, 0), cW = projFast(-2400, 0, 0);
      if(cN && cS){ ctx.beginPath(); ctx.moveTo(cN[0], cN[1]); ctx.lineTo(cS[0], cS[1]); ctx.strokeStyle="rgba(243,156,18,0.2)"; ctx.stroke(); }
      if(cE && cW){ ctx.beginPath(); ctx.moveTo(cE[0], cE[1]); ctx.lineTo(cW[0], cW[1]); ctx.strokeStyle="rgba(243,156,18,0.2)"; ctx.stroke(); }
    }
  }

  // Dynamic Tire Skid Trails
  if(SKIDPAD_STAGE.skidTrails.length > 2){
    ctx.beginPath();
    let started = false;
    for(let i = 0; i < SKIDPAD_STAGE.skidTrails.length; i++){
      const tr = SKIDPAD_STAGE.skidTrails[i];
      const p = projFast(tr.x, tr.y, 3);
      if(!p) { started = false; continue; }
      if(!started) { ctx.moveTo(p[0], p[1]); started = true; }
      else ctx.lineTo(p[0], p[1]);
    }
    ctx.strokeStyle = "rgba(10, 10, 10, 0.45)";
    ctx.lineWidth = 14;
    ctx.stroke();
  }

  // 3. Dynamic Soft Ground Shadow under Car
  const glActive = (typeof CAR3D_GL !== "undefined" && CAR3D_GL.isActiveForStage());
  const shadowW = Math.max(1200, (S.front.tire.R || 300) * 3);
  const shadowL = (S.wb || 2600) + 800;
  const cY_c = Math.cos(carYaw), sY_c = Math.sin(carYaw);

  const projShad = (lx, ly) => {
    const rx = -sY_c * ly + cY_c * lx + carX_mm;
    const ry =  cY_c * ly + sY_c * lx + carY_mm;
    return projFast(rx, ry, 2);
  };

  const s1 = projShad(-shadowW/2, -shadowL/2);
  const s2 = projShad(shadowW/2, -shadowL/2);
  const s3 = projShad(shadowW/2, shadowL/2);
  const s4 = projShad(-shadowW/2, shadowL/2);
  if(!glActive && s1 && s2 && s3 && s4){
    ctx.beginPath();
    ctx.moveTo(s1[0], s1[1]); ctx.lineTo(s2[0], s2[1]); ctx.lineTo(s3[0], s3[1]); ctx.lineTo(s4[0], s4[1]);
    ctx.closePath();
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fill();
  }

  // 4. 3D Full Chassis Multibody Scene (Euler Rotation & World Offset)
  let sc;
  try {
    sc = SKIDPAD_STAGE.cachedScene || buildScenePRO();
  } catch(e) {
    sc = [];
  }

  const carZ_mm = STAGE_SHARED.getCarBaseZ(st);
  const rotM = STAGE_SHARED.computeRotationMatrix(st);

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
    hideDriver: SKIDPAD_STAGE.camMode === "cockpit",
    brakeIntensity: ctrl ? ctrl.brake : 0,
    telemetry: tel || null
  });

  if (!glRendered) {
    STAGE_SHARED.drawCarFallback(ctx, sc, rotM, [carX_mm, carY_mm, carZ_mm], projFast, {
      defaultColor: "#f39c12",
      useFixColor: true,
      logTag: "Skidpad Render Error:"
    });
  }

  ctx.setLineDash([]);
}

function updateSkidpadHUD(st, tel, ctrl, now){
  const speedKmh = Math.max(0, st.u * 3.6);
  const yawRate = Math.abs(st.r || 0);
  const ay_g = Math.abs(tel.ay || 0);

  const elSpeed = document.getElementById("skidpadHudSpeed");
  if(elSpeed) elSpeed.textContent = `${speedKmh.toFixed(1)} km/h (${yawRate.toFixed(2)} rad/s)`;

  const curLapElapsed = (now - SKIDPAD_STAGE.lapStartTime) / 1000;
  const elLap = document.getElementById("skidpadHudLap");
  if(elLap) {
    const lastLapStr = SKIDPAD_STAGE.lastLapTime > 0 ? ` (Last: ${SKIDPAD_STAGE.lastLapTime.toFixed(2)}s)` : '';
    elLap.textContent = `${curLapElapsed.toFixed(2)} s (Lap ${SKIDPAD_STAGE.lapCount})${lastLapStr}`;
  }

  const muPeak = 1.45;
  const gripPct = Math.min(100, (ay_g / muPeak) * 100);
  const elAy = document.getElementById("skidpadHudAy");
  if(elAy) elAy.textContent = `${ay_g.toFixed(2)} g (抓地利用 ${gripPct.toFixed(1)}%)`;

  const isCCW = (SKIDPAD_STAGE.dir === -1);
  const innerFz = isCCW ? ((tel.Fz.FL || 0) + (tel.Fz.RL || 0)) : ((tel.Fz.FR || 0) + (tel.Fz.RR || 0));
  const outerFz = isCCW ? ((tel.Fz.FR || 0) + (tel.Fz.RR || 0)) : ((tel.Fz.FL || 0) + (tel.Fz.RL || 0));
  const totalFz = Math.max(1, innerFz + outerFz);
  const innerPct = (innerFz / totalFz) * 100;
  const outerPct = (outerFz / totalFz) * 100;

  const elSplit = document.getElementById("skidpadHudLoadSplit");
  if(elSplit) elSplit.textContent = `${innerPct.toFixed(1)}% / ${outerPct.toFixed(1)}%`;

  const rollDeg = (st.phi || 0) * (180 / Math.PI);
  const elRoll = document.getElementById("skidpadHudRoll");
  if(elRoll) elRoll.textContent = `${rollDeg > 0 ? '+' : ''}${rollDeg.toFixed(2)}°`;

  const alphaF = Math.abs(tel.alpha.FL + tel.alpha.FR) / 2;
  const alphaR = Math.abs(tel.alpha.RL + tel.alpha.RR) / 2;
  const diffAlpha = (alphaF - alphaR) * (180 / Math.PI);
  const elSteer = document.getElementById("skidpadHudSteerBehavior");
  if(elSteer) {
    if(diffAlpha > 0.8) {
      elSteer.textContent = `转向不足 (Understeer +${diffAlpha.toFixed(1)}°)`;
      elSteer.className = "warn";
    } else if(diffAlpha < -0.8) {
      elSteer.textContent = `过度转向 (Oversteer ${diffAlpha.toFixed(1)}°)`;
      elSteer.className = "warn";
    } else {
      elSteer.textContent = `中性稳态响应 (Neutral Balance)`;
      elSteer.className = "good";
    }
  }

  const tr = tel.tr || { FL:0, FR:0, RL:0, RR:0 };
  const outerTr = isCCW ? (((tr.FR||0)+(tr.RR||0))/2)*1000 : (((tr.FL||0)+(tr.RL||0))/2)*1000;
  const innerTr = isCCW ? (((tr.FL||0)+(tr.RL||0))/2)*1000 : (((tr.FR||0)+(tr.RR||0))/2)*1000;

  const elOuter = document.getElementById("skidpadHudOuterSquat");
  if(elOuter) elOuter.textContent = `${outerTr > 0 ? '+' : ''}${outerTr.toFixed(1)} mm`;

  const elInner = document.getElementById("skidpadHudInnerLift");
  if(elInner) elInner.textContent = `${innerTr > 0 ? '+' : ''}${innerTr.toFixed(1)} mm`;
}

function initSkidpadStageEvents(){
  const btn = document.getElementById("skidpadStageBtn");
  if(btn) btn.onclick = openSkidpadStage;

  const exitBtn = document.getElementById("skidpadExitBtn");
  if(exitBtn) exitBtn.onclick = closeSkidpadStage;

  const playBtn = document.getElementById("skidpadPlayBtn");
  if(playBtn) {
    playBtn.onclick = () => {
      SKIDPAD_STAGE.playing = !SKIDPAD_STAGE.playing;
      playBtn.textContent = SKIDPAD_STAGE.playing ? "⏸ 暂停" : "▶ 继续";
    };
  }

  const radiusSlider = document.getElementById("skidpadRadiusSlider");
  if(radiusSlider) {
    radiusSlider.oninput = (e) => {
      const v = parseFloat(e.target.value);
      SKIDPAD_STAGE.radius = v;
      document.getElementById("skidpadRadiusVal").textContent = v.toFixed(2) + " m";
    };
  }

  const speedSlider = document.getElementById("skidpadSpeedSlider");
  if(speedSlider) {
    speedSlider.oninput = (e) => {
      const v = parseFloat(e.target.value);
      SKIDPAD_STAGE.speedKmh = v;
      document.getElementById("skidpadSpeedVal").textContent = v + " km/h";
    };
  }

  const modeSelect = document.getElementById("skidpadModeSelect");
  if(modeSelect) {
    modeSelect.onchange = (e) => {
      SKIDPAD_STAGE.mode = e.target.value;
    };
  }

  const dirBtn = document.getElementById("skidpadDirBtn");
  if(dirBtn) {
    dirBtn.onclick = () => {
      SKIDPAD_STAGE.dir = (SKIDPAD_STAGE.dir === -1) ? 1 : -1;
      dirBtn.textContent = SKIDPAD_STAGE.dir === -1 ? "🔄 逆时针 (CCW)" : "🔁 顺时针 (CW)";
    };
  }

  const camBtns = document.querySelectorAll("#skidpadStageModal .skidpad-cam-btn");
  camBtns.forEach(b => {
    b.onclick = () => {
      camBtns.forEach(q => q.classList.remove("on"));
      b.classList.add("on");
      SKIDPAD_STAGE.camMode = b.dataset.cam;
      SKIDPAD_STAGE.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
    };
  });

  const cv = STAGE_SHARED.bindStageCanvasInput("skidpadCanvas", SKIDPAD_STAGE, {
    elvMin: -0.6, elvMax: 0.6, minDist: 0.3, maxDist: 3.5, zoomOut: 1.08, zoomIn: 0.92
  });
  if (cv) {
    cv.addEventListener("dblclick", () => {
      SKIDPAD_STAGE.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
    });
  }

  // Keyboard driving controls for Skidpad
  window.addEventListener("keydown", (e) => {
    if(!SKIDPAD_STAGE.active) return;
    const k = e.key.toLowerCase();
    if(k === "w" || k === "arrowup") SKIDPAD_STAGE.keys.w = true;
    if(k === "s" || k === "arrowdown") SKIDPAD_STAGE.keys.s = true;
    if(k === "a" || k === "arrowleft") SKIDPAD_STAGE.keys.a = true;
    if(k === "d" || k === "arrowright") SKIDPAD_STAGE.keys.d = true;
    if(k === " ") { SKIDPAD_STAGE.keys.space = true; e.preventDefault(); }
  });

  window.addEventListener("keyup", (e) => {
    if(!SKIDPAD_STAGE.active) return;
    const k = e.key.toLowerCase();
    if(k === "w" || k === "arrowup") SKIDPAD_STAGE.keys.w = false;
    if(k === "s" || k === "arrowdown") SKIDPAD_STAGE.keys.s = false;
    if(k === "a" || k === "arrowleft") SKIDPAD_STAGE.keys.a = false;
    if(k === "d" || k === "arrowright") SKIDPAD_STAGE.keys.d = false;
    if(k === " ") SKIDPAD_STAGE.keys.space = false;
  });
}

window.openSkidpadStage = openSkidpadStage;
window.closeSkidpadStage = closeSkidpadStage;
window.SKIDPAD_STAGE = SKIDPAD_STAGE;

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ SKIDPAD_STAGE, SKIDPAD_CAMS_CONFIG, openSkidpadStage, closeSkidpadStage, skidpadStageLoop, renderSkidpadScene, updateSkidpadHUD, initSkidpadStageEvents });
