/* =====================================================================
   CIRCUIT STAGE: AUTONOMOUS GRAND PRIX
   ===================================================================== */
const CIRCUIT_STAGE = {
  camMode: "behind",
  lightingMode: "day",
  showScenery: true,
  active: false,
  playing: false,
  autoPilot: true,
  path: null,
  cachedScene: null,
  rebuildCadence: 0,
  camOrbit: { az: 0, elv: 0.03, distFactor: 1.0 },
  keys: { w:false, a:false, s:false, d:false, space:false, drs:false },
  telemetryTab: "general",
  tabList: ["general", "friction", "suspension", "gmeter", "tires", "temp", "damage"],
  panels: {
    hud: true,
    bottom: true,
    right: true
  },
  aggressiveness: 0.78,
  mu: 1.25,
  liveTuning: {
    k_f_pct: 0,
    k_r_pct: 0,
    bbias: null,
    tcs: 2
  },
  gHistory: []
};
window.CIRCUIT_STAGE = CIRCUIT_STAGE;

function updateCircuitPanelLayout() {
  const ws = document.querySelector(".circuit-stage-workspace");
  const leftCol = document.querySelector(".circuit-left-column");
  const vp = document.querySelector(".circuit-3d-viewport");

  const showHud = CIRCUIT_STAGE.panels.hud !== false;
  const showBottom = CIRCUIT_STAGE.panels.bottom !== false;
  const showRight = CIRCUIT_STAGE.panels.right !== false;

  if (ws) ws.classList.toggle("hide-right", !showRight);
  if (leftCol) leftCol.classList.toggle("hide-bottom", !showBottom);
  if (vp) vp.classList.toggle("hide-hud", !showHud);

  // Sync Topbar Button Classes
  const btnHud = document.getElementById("btn_toggle_hud");
  if (btnHud) btnHud.classList.toggle("on", showHud);
  const btnBottom = document.getElementById("btn_toggle_bottom");
  if (btnBottom) btnBottom.classList.toggle("on", showBottom);
  const btnRight = document.getElementById("btn_toggle_right");
  if (btnRight) btnRight.classList.toggle("on", showRight);

  const isPureFullscreen = (!showBottom && !showRight);
  const btnFs = document.getElementById("btn_toggle_fullscreen");
  if (btnFs) {
    btnFs.classList.toggle("on", isPureFullscreen);
    btnFs.textContent = isPureFullscreen ? "↩️ 还原面板" : "🔲 纯净全屏";
  }

  // Force canvas resolution resize on next animation frame
  const cv = document.getElementById("circuitCanvas");
  if (cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.clientWidth * dpr;
    cv.height = cv.clientHeight * dpr;
  }
}

function toggleCircuitPanel(panelName) {
  if (panelName === "fullscreen") {
    const currentlyFull = (!CIRCUIT_STAGE.panels.bottom && !CIRCUIT_STAGE.panels.right);
    if (currentlyFull) {
      CIRCUIT_STAGE.panels.bottom = true;
      CIRCUIT_STAGE.panels.right = true;
    } else {
      CIRCUIT_STAGE.panels.bottom = false;
      CIRCUIT_STAGE.panels.right = false;
    }
  } else if (CIRCUIT_STAGE.panels[panelName] !== undefined) {
    CIRCUIT_STAGE.panels[panelName] = !CIRCUIT_STAGE.panels[panelName];
  }
  updateCircuitPanelLayout();
}

function setCircuitTelemetryTab(tab) {
  if(!CIRCUIT_STAGE.tabList.includes(tab)) tab = "general";
  CIRCUIT_STAGE.telemetryTab = tab;
  
  const titles = {
    general: "一般",
    friction: "轮胎摩擦力",
    suspension: "悬挂系统",
    gmeter: "车身加速度",
    tires: "其他轮胎数据",
    temp: "轮胎温度",
    damage: "损坏与损耗"
  };
  const titleEl = document.getElementById("c_tel_title_text");
  if(titleEl) titleEl.textContent = titles[tab] || "遥测";

  document.querySelectorAll(".c-tel-pill").forEach(p => {
    p.classList.toggle("on", p.dataset.tab === tab);
  });
  document.querySelectorAll(".c-tel-view").forEach(v => {
    v.classList.toggle("on", v.id === "tel_view_" + tab);
  });
}

function setCircuitAggressiveness(val) {
  CIRCUIT_STAGE.aggressiveness = val;
  const sl = document.getElementById("c_slider_aggr");
  if(sl) sl.value = val;
  const valTxt = document.getElementById("c_val_aggr");
  if(valTxt) valTxt.textContent = val.toFixed(2) + " μ";

  document.querySelectorAll(".c-aggr-btn").forEach(b => {
    const bVal = parseFloat(b.dataset.aggr);
    b.classList.toggle("on", Math.abs(bVal - val) < 0.04);
  });

  CIRCUIT_STAGE.path = buildShanghaiCircuit(CIRCUIT_STAGE.mu, CIRCUIT_STAGE.aggressiveness);
  // 2026-11-26：原 `computeAdaptiveLine(CIRCUIT_STAGE.drivingPersona)` 钩子已删——
  // `drivingPersona` 与 `computeAdaptiveLine` 全仓无定义，是死代码（改 aggressiveness 时重算赛车线从未执行）。
  if (window.circuitPilot) {
    window.circuitPilot.aggressiveness = CIRCUIT_STAGE.aggressiveness;
    window.circuitPilot.setPath(CIRCUIT_STAGE.path);
  }
}

function switchCircuitVehicle(type) {
  if(!VEHICLE_PRESETS || !VEHICLE_PRESETS[type]) return;
  
  loadVehiclePreset(type, { applyPowertrain: true, playStarter: true });
  rebuild();
  
  CIRCUIT_STAGE.path = buildShanghaiCircuit(CIRCUIT_STAGE.mu, CIRCUIT_STAGE.aggressiveness);
  const p0 = CIRCUIT_STAGE.path && CIRCUIT_STAGE.path.pts ? CIRCUIT_STAGE.path.pts[0] : null;
  const startHeading = p0 ? (p0.refHeading !== undefined ? p0.refHeading : p0.heading) : 0;
  
  const startState = {
    X: p0 ? (p0.refX !== undefined ? p0.refX : p0.x) : 0, Y: p0 ? (p0.refY !== undefined ? p0.refY : p0.y) : 0, Z: 0.0,
    phi: 0, theta: 0, psi: startHeading,
    u: 5.0, v: 0, w: 0,
    p: 0, q: 0, r: 0,
    omega: { FL: 5.0 / 0.33, FR: 5.0 / 0.33, RL: 5.0 / 0.33, RR: 5.0 / 0.33 }
  };

  window.physicsEngine = new VehicleDynamics15DOF(S, SIM, 5.0);
  Object.assign(window.physicsEngine.state, startState);

  window.circuitPilot = new UniversalAutoPilot(S);
  window.circuitPilot.setPath(CIRCUIT_STAGE.path);
  window.circuitPilot.eng = window.physicsEngine;
  window.circuitPilot.active = CIRCUIT_STAGE.autoPilot;

  CIRCUIT_STAGE.cachedScene = null;
  CIRCUIT_STAGE.rebuildCadence = 0;
  
  document.querySelectorAll(".c-veh-btn").forEach(b => {
    b.classList.toggle("on", b.dataset.veh === type);
  });
}

function initCircuitStageEvents() {
  bindCircuitStageCamAndLight();
  // 1. Telemetry Tab Pills
  const pills = document.querySelectorAll(".c-tel-pill");
  pills.forEach(p => {
    p.onclick = () => {
      setCircuitTelemetryTab(p.dataset.tab);
    };
  });

  // 2. Telemetry Tab Prev / Next buttons
  const btnPrev = document.getElementById("c_tel_prev");
  if(btnPrev) {
    btnPrev.onclick = () => {
      const idx = CIRCUIT_STAGE.tabList.indexOf(CIRCUIT_STAGE.telemetryTab);
      const nextIdx = (idx - 1 + CIRCUIT_STAGE.tabList.length) % CIRCUIT_STAGE.tabList.length;
      setCircuitTelemetryTab(CIRCUIT_STAGE.tabList[nextIdx]);
    };
  }
  const btnNext = document.getElementById("c_tel_next");
  if(btnNext) {
    btnNext.onclick = () => {
      const idx = CIRCUIT_STAGE.tabList.indexOf(CIRCUIT_STAGE.telemetryTab);
      const nextIdx = (idx + 1) % CIRCUIT_STAGE.tabList.length;
      setCircuitTelemetryTab(CIRCUIT_STAGE.tabList[nextIdx]);
    };
  }

  // 3. Quick Vehicle Switch Buttons
  const vehBtns = document.querySelectorAll(".c-veh-btn");
  vehBtns.forEach(b => {
    b.onclick = () => {
      switchCircuitVehicle(b.dataset.veh);
    };
  });

  // 4. Aggressiveness Preset Buttons & Slider
  const aggrBtns = document.querySelectorAll(".c-aggr-btn");
  aggrBtns.forEach(b => {
    b.onclick = () => {
      const val = parseFloat(b.dataset.aggr);
      setCircuitAggressiveness(val);
    };
  });
  const slAggr = document.getElementById("c_slider_aggr");
  if(slAggr) {
    slAggr.oninput = () => {
      const val = parseFloat(slAggr.value);
      setCircuitAggressiveness(val);
    };
  }

  // 5. Live Tuning Sliders
  const slKf = document.getElementById("c_slider_k_f");
  const valKf = document.getElementById("c_val_k_f");
  if(slKf) {
    slKf.oninput = () => {
      const v = parseInt(slKf.value, 10);
      CIRCUIT_STAGE.liveTuning.k_f_pct = v;
      if(valKf) valKf.textContent = (v >= 0 ? "+" : "") + v + "%";
    };
  }

  const slKr = document.getElementById("c_slider_k_r");
  const valKr = document.getElementById("c_val_k_r");
  if(slKr) {
    slKr.oninput = () => {
      const v = parseInt(slKr.value, 10);
      CIRCUIT_STAGE.liveTuning.k_r_pct = v;
      if(valKr) valKr.textContent = (v >= 0 ? "+" : "") + v + "%";
    };
  }

  const slBbias = document.getElementById("c_slider_bbias");
  const valBbias = document.getElementById("c_val_bbias");
  if(slBbias) {
    slBbias.oninput = () => {
      const v = parseInt(slBbias.value, 10);
      CIRCUIT_STAGE.liveTuning.bbias = v;
      if(valBbias) valBbias.textContent = v + "% 前 / " + (100 - v) + "% 后";
    };
  }

  const slTcs = document.getElementById("c_slider_tcs");
  const valTcs = document.getElementById("c_val_tcs");
  if(slTcs) {
    slTcs.oninput = () => {
      const v = parseInt(slTcs.value, 10);
      CIRCUIT_STAGE.liveTuning.tcs = v;
      const descs = ["关 (OFF)", "等级 1 (弱)", "等级 2 (适中)", "等级 3 (强)", "等级 4 (雨地)", "等级 5 (极限介入)"];
      if(valTcs) valTcs.textContent = descs[v] || ("等级 " + v);
    };
  }

  // 6. Track Mu Slider & Autopilot & Respawn
  const slMu = document.getElementById("c_slider_mu");
  const valMu = document.getElementById("c_val_mu");
  if(slMu) {
    slMu.oninput = () => {
      const v = parseFloat(slMu.value);
      CIRCUIT_STAGE.mu = v;
      const desc = v >= 1.3 ? " (热熔干地)" : (v >= 1.1 ? " (标准干地)" : (v >= 0.8 ? " (湿地)" : " (低附着/雨雪)"));
      if(valMu) valMu.textContent = v.toFixed(2) + desc;
      CIRCUIT_STAGE.path = buildShanghaiCircuit(CIRCUIT_STAGE.mu, CIRCUIT_STAGE.aggressiveness);
      if(window.circuitPilot) window.circuitPilot.setPath(CIRCUIT_STAGE.path);
    };
  }

  const btnAuto = document.getElementById("c_btn_autopilot");
  if(btnAuto) {
    btnAuto.onclick = () => {
      CIRCUIT_STAGE.autoPilot = !CIRCUIT_STAGE.autoPilot;
      if(window.circuitPilot) window.circuitPilot.active = CIRCUIT_STAGE.autoPilot;
      btnAuto.textContent = CIRCUIT_STAGE.autoPilot ? "🤖 AutoPilot: 开" : "🎮 手动驾驶 (WASD)";
      btnAuto.style.background = CIRCUIT_STAGE.autoPilot ? "#238636" : "#8957e5";
    };
  }

  const btnRespawn = document.getElementById("c_btn_respawn");
  if(btnRespawn) {
    btnRespawn.onclick = () => {
      if(window.physicsEngine && CIRCUIT_STAGE.path) {
        respawnCircuitVehicle(window.physicsEngine, CIRCUIT_STAGE.path, 0);
      }
    };
  }

  // 7. Panel Visibility Toggle Buttons
  const btnTogHud = document.getElementById("btn_toggle_hud");
  if(btnTogHud) btnTogHud.onclick = () => toggleCircuitPanel("hud");
  const btnTogBottom = document.getElementById("btn_toggle_bottom");
  if(btnTogBottom) btnTogBottom.onclick = () => toggleCircuitPanel("bottom");
  const btnTogRight = document.getElementById("btn_toggle_right");
  if(btnTogRight) btnTogRight.onclick = () => toggleCircuitPanel("right");
  const btnTogFs = document.getElementById("btn_toggle_fullscreen");
  if(btnTogFs) btnTogFs.onclick = () => toggleCircuitPanel("fullscreen");

  // 8. MoTeC Telemetry LOG Modal Events
  const btnOpenLog = document.getElementById("btn_open_telemetry_log");
  if(btnOpenLog) btnOpenLog.onclick = () => openCircuitTelemetryLogModal();
  const btnCloseLog = document.getElementById("tl_btn_close");
  if(btnCloseLog) btnCloseLog.onclick = () => closeCircuitTelemetryLogModal();

  const btnAxisDist = document.getElementById("tl_btn_axis_dist");
  const btnAxisTime = document.getElementById("tl_btn_axis_time");
  if(btnAxisDist) {
    btnAxisDist.onclick = () => {
      TELEMETRY_LOG_STATE.axis = "dist";
      btnAxisDist.classList.add("active");
      if(btnAxisTime) btnAxisTime.classList.remove("active");
      renderTelemetryLogCanvas();
    };
  }
  if(btnAxisTime) {
    btnAxisTime.onclick = () => {
      TELEMETRY_LOG_STATE.axis = "time";
      btnAxisTime.classList.add("active");
      if(btnAxisDist) btnAxisDist.classList.remove("active");
      renderTelemetryLogCanvas();
    };
  }

  const btnSrcCurr = document.getElementById("tl_btn_src_current");
  const btnSrcBest = document.getElementById("tl_btn_src_best");
  if(btnSrcCurr) {
    btnSrcCurr.onclick = () => {
      TELEMETRY_LOG_STATE.source = "current";
      btnSrcCurr.classList.add("active");
      if(btnSrcBest) btnSrcBest.classList.remove("active");
      renderTelemetryLogCanvas();
    };
  }
  if(btnSrcBest) {
    btnSrcBest.onclick = () => {
      TELEMETRY_LOG_STATE.source = "best";
      btnSrcBest.classList.add("active");
      if(btnSrcCurr) btnSrcCurr.classList.remove("active");
      renderTelemetryLogCanvas();
    };
  }

  const btnExportCsv = document.getElementById("tl_btn_export_csv");
  if(btnExportCsv) btnExportCsv.onclick = () => exportTelemetryCSV();

  document.querySelectorAll(".c-tel-chan-tag").forEach(tag => {
    tag.onclick = () => {
      const ch = tag.dataset.ch;
      if(ch && TELEMETRY_LOG_STATE.channels[ch] !== undefined) {
        TELEMETRY_LOG_STATE.channels[ch] = !TELEMETRY_LOG_STATE.channels[ch];
        tag.classList.toggle("off", !TELEMETRY_LOG_STATE.channels[ch]);
        renderTelemetryLogCanvas();
      }
    };
  });

  const telCv = document.getElementById("telemetryLogCanvas");
  if(telCv) {
    telCv.onmousemove = e => handleTelemetryCanvasMouseMove(e);
    telCv.onmouseleave = () => handleTelemetryCanvasMouseLeave();
  }
}

function renderCircuitTelemetry(st, tel, ctrl) {
  const tab = CIRCUIT_STAGE.telemetryTab || "general";
  
  // 1. General tab update
  if(tab === "general") {
    const spd = Math.max(0, st.u) * 3.6;
    const curKm = spd;
    // G31-P6 I-1：真实动力链挡位优先——仅当 POWERTRAIN 携带真实传动比
    //   （hasRealDrivetrain()===true）时才信任 gearIdx；legacy 恒等箱下挡位无物理意义，
    //   回退旧查表估算（对拍锚）。
    const pt = (typeof window !== "undefined" && window.physicsEngine && window.physicsEngine._ptOut)
      ? window.physicsEngine._ptOut : null;
    const _ptHasReal = (typeof POWERTRAIN !== "undefined" && POWERTRAIN.spec && POWERTRAIN.state && POWERTRAIN.hasRealDrivetrain());
    let recGear;
    if (pt && _ptHasReal && Number.isFinite(pt.gearIdx)) {
      recGear = String(pt.gearIdx + 1);
    } else {
      recGear = "1";
      if (curKm > 260) recGear = "6";
      else if (curKm > 200) recGear = "5";
      else if (curKm > 145) recGear = "4";
      else if (curKm > 95) recGear = "3";
      else if (curKm > 50) recGear = "2";
    }
    if (curKm < 1 && Math.abs(ctrl.throttle) < 0.05) recGear = "N";

    // M-1(G31-P6-fix)：rpm 判据改架构感知——POWERTRAIN.hasLiveRpmSource()
    //   （spec && state && (architecture==="ev" || hasRealDrivetrain())）为真时才信任动力链 rpm 源，
    //   （2026-11-20 起赛道模式的声浪功能已整体移除，此判据只服务 HUD/遥测。）
    //   EV：用驱动轮 ω×30/π（不查 motorR 是否存在；ev+fwd 用前轮均值，否则后轮均值）；
    //   非 EV + 真实传动比：用 iceRpm；legacy 恒等箱 + 非 EV：hasLiveRpmSource()=false
    //   → 回退旧轮速×齿比估算（对拍锚）。
    const _ptLive = (typeof POWERTRAIN !== "undefined" && POWERTRAIN.hasLiveRpmSource && POWERTRAIN.hasLiveRpmSource());
    let rpm;
    if (pt && _ptLive && Number.isFinite(pt.iceRpm)) {
      if (POWERTRAIN.spec.architecture === "ev") {
        /* G31-P10-3：EV rpm 源改用 step() 回传的 shiftRpm（驱动电机轴 rpm，
           = 轮速×减速器 ratio×finalDrive，fwd/rwd 架构感知已在 16-powertrain 内算好）——
           旧式前端轮速×30/π 换算漏乘减速器齿比（把电机轴转速当轮速）。shiftRpm
           无效（早期帧/异常）→ guard 回退旧轮速换算。 */
        if (Number.isFinite(pt.shiftRpm) && pt.shiftRpm > 0) {
          rpm = Math.min(9500, Math.max(900, pt.shiftRpm));
        } else {
          const driveOmega = (POWERTRAIN.spec.drive === "fwd")
            ? (st.omega.FL + st.omega.FR) * 0.5
            : (st.omega.RL + st.omega.RR) * 0.5;
          rpm = Math.min(9500, Math.max(900, driveOmega * 30 / Math.PI));
        }
      } else {
        rpm = Math.min(9500, Math.max(900, pt.iceRpm));
      }
    } else {
      rpm = Math.min(9500, Math.max(900, (st.omega.RL * 60 / (2 * Math.PI)) * 4.2));
    }

    /* G31-P10-3：功率/扭矩/boost 行真实值——POWERTRAIN 可用（spec 在）且本帧有
       step 回传 _ptOut 时直读物理输出：P_out=轮上机械功率 W（制动/回收为负，
       显示取绝对值）；轮上总扭矩 = tWheel 逐轮绝对值求和（tv/LSD 不对称时）或
       (|tFront|+|tRear|)×2（轴扭矩/2 → 轮扭矩）；boost 行 ev/series 无进气增压
       概念 → 改显示 SOC%（soc 0..1 → 百分比，复用现有槽位不加 DOM）。
       不可用（POWERTRAIN 加载失败/无 _ptOut）→ 回退旧假公式（legacy 显示锚）。
       HUD 为显示层，不触碰物理 parity。 */
    const _ptReal = !!(pt && typeof POWERTRAIN !== "undefined" && POWERTRAIN.spec);
    let pwr;
    if (_ptReal && Number.isFinite(pt.P_out)) {
      pwr = (Math.abs(pt.P_out) / 1000).toFixed(0);
    } else {
      pwr = Math.max(0, (ctrl.throttle * 320 * (rpm / 8000))).toFixed(0);
    }
    let trq;
    if (_ptReal) {
      const tSum = (Array.isArray(pt.tWheel))
        ? pt.tWheel.reduce((a, t) => a + Math.abs(Number.isFinite(t) ? t : 0), 0)
        : (Math.abs(Number.isFinite(pt.tFront) ? pt.tFront : 0) +
           Math.abs(Number.isFinite(pt.tRear) ? pt.tRear : 0)) * 2.0;
      trq = Math.max(0, tSum).toFixed(1);
    } else {
      trq = Math.max(0, (ctrl.throttle * 480 * (1.0 - (rpm - 5000)**2 / (7000**2)))).toFixed(1);
    }
    const _ptArch = _ptReal ? POWERTRAIN.spec.architecture : null;
    let boost;
    if ((_ptArch === "ev" || _ptArch === "series") && Number.isFinite(pt.soc)) {
      boost = Math.max(0, Math.min(100, pt.soc * 100)).toFixed(0) + "%";
    } else {
      boost = (ctrl.throttle * 1.85 * (rpm / 7500)).toFixed(2);
    }

    const elSpd = document.getElementById("tg_val_speed"); if(elSpd) elSpd.textContent = spd.toFixed(0);
    const elGear = document.getElementById("tg_val_gear"); if(elGear) elGear.textContent = recGear;
    const elRpm = document.getElementById("tg_val_rpm"); if(elRpm) elRpm.textContent = rpm.toLocaleString("en-US", {minimumFractionDigits: 1, maximumFractionDigits: 1});
    const elPwr = document.getElementById("tg_val_pwr"); if(elPwr) elPwr.textContent = pwr;
    const elTrq = document.getElementById("tg_val_trq"); if(elTrq) elTrq.textContent = trq;
    const elBoost = document.getElementById("tg_val_boost"); if(elBoost) elBoost.textContent = boost;

    // Steering Angle Gauge Canvas & Text
    const elSteer = document.getElementById("tg_val_steer");
    const stAng = (ctrl.steer || 0);
    if(elSteer) elSteer.textContent = (stAng >= 0 ? "+" : "") + stAng.toFixed(1) + "°";
    
    const cvSteer = document.getElementById("tg_steer_canvas");
    if(cvSteer) {
      const ctx = cvSteer.getContext("2d");
      ctx.clearRect(0, 0, cvSteer.width, cvSteer.height);
      const cx = cvSteer.width / 2, cy = cvSteer.height - 10, r = 40;
      // Background Arc
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.strokeStyle = "rgba(255,255,255,0.15)";
      ctx.lineWidth = 4;
      ctx.stroke();

      // Active Arc
      const steerNorm = Math.max(-1, Math.min(1, stAng / 28.0));
      const midAng = -Math.PI * 0.5;
      const targetAng = midAng + steerNorm * (Math.PI * 0.35);
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.min(midAng, targetAng), Math.max(midAng, targetAng));
      ctx.strokeStyle = "#58a6ff";
      ctx.lineWidth = 4;
      ctx.stroke();

      // Needle Dot
      const nx = cx + r * Math.cos(targetAng);
      const ny = cy + r * Math.sin(targetAng);
      ctx.beginPath();
      ctx.arc(nx, ny, 4, 0, 2*Math.PI);
      ctx.fillStyle = "#fff";
      ctx.fill();
    }

    // Pedals
    const elBarClutch = document.getElementById("tg_bar_clutch"); if(elBarClutch) elBarClutch.style.height = "0%";
    const elBarThr = document.getElementById("tg_bar_thr"); if(elBarThr) elBarThr.style.height = (ctrl.throttle * 100).toFixed(0) + "%";
    const elValThr = document.getElementById("tg_val_throttle"); if(elValThr) elValThr.textContent = (ctrl.throttle * 100).toFixed(0);
    const elBarBrk = document.getElementById("tg_bar_brk"); if(elBarBrk) elBarBrk.style.height = (ctrl.brake * 100).toFixed(0) + "%";
    const elValBrk = document.getElementById("tg_val_brake"); if(elValBrk) elValBrk.textContent = (ctrl.brake * 100).toFixed(0);
  }

  // 2. Friction tab update (G-G Friction Circles)
  else if(tab === "friction") {
    const corners = ['fl', 'fr', 'rl', 'rr'];
    const cornerKeys = { fl: 'FL', fr: 'FR', rl: 'RL', rr: 'RR' };
    corners.forEach(c => {
      const id = cornerKeys[c];
      const cv = document.getElementById("fric_cv_" + c);
      if(!cv) return;
      const ctx = cv.getContext("2d");
      const w = cv.width, h = cv.height;
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, r = w * 0.38;

      // Outer Friction Ellipse
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * 0.9, 0, 0, 2 * Math.PI);
      ctx.strokeStyle = "rgba(88, 166, 255, 0.4)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Crosshairs
      ctx.beginPath();
      ctx.moveTo(cx, 8); ctx.lineTo(cx, h - 8);
      ctx.moveTo(8, cy); ctx.lineTo(w - 8, cy);
      ctx.strokeStyle = "rgba(255,255,255,0.1)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // Forces
      const fx = tel.Fx ? (tel.Fx[id] || 0) : 0;
      const fy = tel.Fy ? (tel.Fy[id] || 0) : 0;
      const fz = tel.Fz ? (tel.Fz[id] || 2500) : 2500;
      const f_max = Math.max(100, fz * 1.35);
      const util = Math.min(2.0, Math.hypot(fx, fy) / f_max);
      const utilPct = Math.round(util * 100);

      const elUtil = document.getElementById("fric_util_" + c);
      if(elUtil) {
        elUtil.textContent = utilPct + "%";
        elUtil.style.color = utilPct > 100 ? "#f85149" : (utilPct > 85 ? "#f1c40f" : "#58a6ff");
      }

      // Projected Dot (Fy: lateral -> X, Fx: tractive -> -Y)
      const dotX = cx + (fy / f_max) * r;
      const dotY = cy - (fx / f_max) * (r * 0.9);

      // Trajectory vector line
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(dotX, dotY);
      ctx.strokeStyle = utilPct > 100 ? "#f85149" : (utilPct > 85 ? "#f1c40f" : "#388bfd");
      ctx.lineWidth = 2;
      ctx.stroke();

      // Glowing dot
      ctx.beginPath();
      ctx.arc(dotX, dotY, 4, 0, 2*Math.PI);
      ctx.fillStyle = utilPct > 100 ? "#ff7b72" : "#7ee787";
      ctx.fill();
    });
  }

  // 3. Suspension Tab
  else if(tab === "suspension") {
    const corners = ['fl', 'fr', 'rl', 'rr'];
    const cornerKeys = { fl: 'FL', fr: 'FR', rl: 'RL', rr: 'RR' };
    corners.forEach(c => {
      const id = cornerKeys[c];
      const tr = tel.tr ? (tel.tr[id] || 0) : 0;
      const fz = tel.Fz ? (tel.Fz[id] || 2500) : 2500;
      
      const elDisp = document.getElementById("susp_disp_" + c);
      if(elDisp) elDisp.textContent = (tr * 1000 >= 0 ? "+" : "") + (tr * 1000).toFixed(1) + " mm";
      
      const elFz = document.getElementById("susp_fz_" + c);
      if(elFz) elFz.textContent = Math.round(fz) + " N";
      
      const elBar = document.getElementById("susp_bar_" + c);
      if(elBar) {
        const norm = Math.max(0, Math.min(100, 50 + (tr * 1000 / 60) * 50));
        elBar.style.height = norm.toFixed(0) + "%";
        elBar.style.backgroundColor = norm > 85 ? "#f85149" : (norm < 15 ? "#f1c40f" : "#2ea043");
      }
    });
  }

  // 4. G-Meter Tab
  else if(tab === "gmeter") {
    const cv = document.getElementById("gmeter_canvas");
    if(cv) {
      const ctx = cv.getContext("2d");
      const w = cv.width, h = cv.height;
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, maxR = w * 0.42;

      // Concentric Rings (0.5g, 1.0g, 1.5g, 2.0g)
      const gLevels = [0.5, 1.0, 1.5, 2.0];
      gLevels.forEach(g => {
        const r = (g / 2.0) * maxR;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, 2*Math.PI);
        ctx.strokeStyle = g === 1.0 ? "rgba(88,166,255,0.4)" : "rgba(255,255,255,0.1)";
        ctx.lineWidth = g === 1.0 ? 1.5 : 1;
        ctx.stroke();
        
        ctx.fillStyle = "rgba(255,255,255,0.4)";
        ctx.font = "9px monospace";
        ctx.fillText(g.toFixed(1) + "g", cx + r + 2, cy - 2);
      });

      // Crosshairs
      ctx.beginPath();
      ctx.moveTo(cx, 15); ctx.lineTo(cx, h - 15);
      ctx.moveTo(15, cy); ctx.lineTo(w - 15, cy);
      ctx.strokeStyle = "rgba(255,255,255,0.15)";
      ctx.stroke();

      const ay = tel.ay || 0; // Lateral G (+ right)
      const ax = tel.ax || 0; // Longitudinal G (+ forward)
      const totalG = Math.hypot(ax, ay);

      // Trail history
      if(!CIRCUIT_STAGE.gHistory) CIRCUIT_STAGE.gHistory = [];
      CIRCUIT_STAGE.gHistory.push({ ax, ay });
      if(CIRCUIT_STAGE.gHistory.length > 25) CIRCUIT_STAGE.gHistory.shift();

      ctx.beginPath();
      CIRCUIT_STAGE.gHistory.forEach((pt, idx) => {
        const px = cx + (pt.ay / 2.0) * maxR;
        const py = cy - (pt.ax / 2.0) * maxR;
        if(idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = "rgba(88,166,255,0.3)";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Current G dot
      const curX = cx + (ay / 2.0) * maxR;
      const curY = cy - (ax / 2.0) * maxR;

      ctx.beginPath();
      ctx.arc(curX, curY, 6, 0, 2*Math.PI);
      ctx.fillStyle = totalG > 1.5 ? "#f85149" : (totalG > 1.0 ? "#f1c40f" : "#388bfd");
      ctx.fill();

      // Numerical outputs
      const elTot = document.getElementById("gm_val_total"); if(elTot) elTot.textContent = totalG.toFixed(2) + " g";
      const elAy = document.getElementById("gm_val_ay"); if(elAy) elAy.textContent = (ay >= 0 ? "+" : "") + ay.toFixed(2) + " g";
      const elAx = document.getElementById("gm_val_ax"); if(elAx) elAx.textContent = (ax >= 0 ? "+" : "") + ax.toFixed(2) + " g";
      const elYaw = document.getElementById("gm_val_yaw"); if(elYaw) elYaw.textContent = (st.r || 0).toFixed(2) + " rad/s";
    }
  }

  // 5. Tires Detail Tab
  else if(tab === "tires") {
    const corners = ['fl', 'fr', 'rl', 'rr'];
    const cornerKeys = { fl: 'FL', fr: 'FR', rl: 'RL', rr: 'RR' };
    corners.forEach(c => {
      const id = cornerKeys[c];
      const wRot = (st.omega[id] || 0) * (id.startsWith('F') ? 0.33 : 0.33) * 3.6;
      const slipRatio = tel.kappa ? ((tel.kappa[id] || 0) * 100).toFixed(1) : "0.0";
      
      const elTemp = document.getElementById("td_temp_" + c); if(elTemp) elTemp.textContent = (95.0 + Math.abs(tel.ay||0)*4.5).toFixed(1) + " °C";
      const elPrs = document.getElementById("td_prs_" + c); if(elPrs) elPrs.textContent = (2.40 + (Math.abs(tel.ay||0)*0.15)).toFixed(2) + " BAR";
      const elSpd = document.getElementById("td_spd_" + c); if(elSpd) elSpd.textContent = wRot.toFixed(0) + " km/h";
      const elCam = document.getElementById("td_cam_" + c); if(elCam) elCam.textContent = (id.startsWith('F') ? (-2.2 + (tel.tr?tel.tr[id]*15:0)) : (-1.8 + (tel.tr?tel.tr[id]*12:0))).toFixed(2) + "°";
      const elSlip = document.getElementById("td_slip_" + c); if(elSlip) elSlip.textContent = slipRatio + "%";
    });
  }

  // 6. Tire Temperature IMO Tab
  else if(tab === "temp") {
    const corners = ['fl', 'fr', 'rl', 'rr'];
    const cornerKeys = { fl: 'FL', fr: 'FR', rl: 'RL', rr: 'RR' };
    const ay = tel.ay || 0;
    corners.forEach(c => {
      const isLeft = (c === 'fl' || c === 'rl');
      const baseTemp = 96.0 + Math.abs(ay) * 5.0;
      
      // Inside gets hotter in high camber/cornering
      const tIn = baseTemp + (isLeft ? (ay > 0 ? 4.2 : -1.0) : (ay < 0 ? 4.2 : -1.0));
      const tMid = baseTemp + 1.2;
      const tOut = baseTemp + (isLeft ? (ay < 0 ? 3.5 : -1.5) : (ay > 0 ? 3.5 : -1.5));
      
      const elIn = document.getElementById("imo_v_" + c + "_i"); if(elIn) elIn.textContent = tIn.toFixed(1) + "°C";
      const elMid = document.getElementById("imo_v_" + c + "_m"); if(elMid) elMid.textContent = tMid.toFixed(1) + "°C";
      const elOut = document.getElementById("imo_v_" + c + "_o"); if(elOut) elOut.textContent = tOut.toFixed(1) + "°C";
      
      const getHeatColor = t => {
        if(t < 85) return "#388bfd";
        if(t <= 104) return "#2ea043";
        if(t <= 112) return "#f1c40f";
        return "#f85149";
      };
      const blIn = document.getElementById("imo_bl_" + c + "_i"); if(blIn) blIn.style.backgroundColor = getHeatColor(tIn);
      const blMid = document.getElementById("imo_bl_" + c + "_m"); if(blMid) blMid.style.backgroundColor = getHeatColor(tMid);
      const blOut = document.getElementById("imo_bl_" + c + "_o"); if(blOut) blOut.style.backgroundColor = getHeatColor(tOut);
    });
  }

  // 7. Damage & Wear Tab
  else if(tab === "damage") {
    const elFuel = document.getElementById("dm_val_fuel");
    if(elFuel) {
      const curLap = CIRCUIT_STAGE.rebuildCadence ? (100.0 - (CIRCUIT_STAGE.rebuildCadence * 0.002)) : 98.5;
      elFuel.textContent = Math.max(0, curLap).toFixed(1) + "%";
    }
  }
}

function openCircuitStage() {
  const modal = document.getElementById("circuitStageModal");
  if(!modal) return;
  
  if (window.SLOPE_STAGE && SLOPE_STAGE.active) closeSlopeStage();
  if (window.SKIDPAD_STAGE && SKIDPAD_STAGE.active) closeSkidpadStage();

  /* G14（2026-08-31）F-61：与 openSlopeStage 同款防御。buildShanghaiCircuit()
     内部会 new CircuitPath，初始化失败时必须把错误画到画布上。 */
  try {
    CIRCUIT_STAGE.playing = true;
    CIRCUIT_STAGE.path = buildShanghaiCircuit(CIRCUIT_STAGE.mu, CIRCUIT_STAGE.aggressiveness);
    CIRCUIT_STAGE.cachedScene = null;
    CIRCUIT_STAGE.rebuildCadence = 0;

    const p0 = CIRCUIT_STAGE.path && CIRCUIT_STAGE.path.pts ? CIRCUIT_STAGE.path.pts[0] : null;
    const startHeading = p0 ? (p0.refHeading !== undefined ? p0.refHeading : p0.heading) : 0;

    const startState = {
      X: p0 ? (p0.refX !== undefined ? p0.refX : p0.x) : 0, Y: p0 ? (p0.refY !== undefined ? p0.refY : p0.y) : 0, Z: 0.0,
      phi: 0, theta: 0, psi: startHeading,
      u: 5.0, v: 0, w: 0,
      p: 0, q: 0, r: 0,
      omega: { FL: 5.0 / 0.33, FR: 5.0 / 0.33, RL: 5.0 / 0.33, RR: 5.0 / 0.33 }
    };

    window.physicsEngine = new VehicleDynamics15DOF(S, SIM, 5.0);
    Object.assign(window.physicsEngine.state, startState);

    window.circuitPilot = new UniversalAutoPilot(S);
    window.circuitPilot.setPath(CIRCUIT_STAGE.path);
    window.circuitPilot.eng = window.physicsEngine;
    window.circuitPilot.active = CIRCUIT_STAGE.autoPilot;

    CIRCUIT_STAGE.active = true;
  } catch(err) {
    console.error("Circuit Stage Init Error:", err);
    CIRCUIT_STAGE.active = false;
    modal.classList.add("show");
    paintStageError("circuitCanvas", "赛道舞台初始化失败", err);
    return;
  }

  modal.classList.add("show");
  
  const circuitCamBtns = document.querySelectorAll("#circuitStageModal .circuit-cam-btn");
  circuitCamBtns.forEach(b => {
    b.classList.toggle("on", b.dataset.cam === (CIRCUIT_STAGE.camMode || "behind"));
  });

  // Sync lighting and scenery buttons
  const lightBtns = document.querySelectorAll("#circuitStageModal .circuit-light-btn:not(#circuitSceneryToggle)");
  lightBtns.forEach(b => {
    b.classList.toggle("on", b.dataset.light === (CIRCUIT_STAGE.lightingMode || "day"));
  });
  const sceneryBtn = document.getElementById("circuitSceneryToggle");
  if(sceneryBtn) sceneryBtn.classList.toggle("on", CIRCUIT_STAGE.showScenery !== false);


  // Sync vehicle buttons
  document.querySelectorAll(".c-veh-btn").forEach(b => {
    b.classList.toggle("on", b.dataset.veh === S.vehicleType);
  });
  // Sync tab
  setCircuitTelemetryTab(CIRCUIT_STAGE.telemetryTab || "general");
  // Sync panel layout
  updateCircuitPanelLayout();
  
  const cv = document.getElementById("circuitCanvas");
  if(cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.clientWidth * dpr;
    cv.height = cv.clientHeight * dpr;
    
    cv.onkeydown = e => {
      if(e.key==='w'||e.key==='W') CIRCUIT_STAGE.keys.w = true;
      if(e.key==='s'||e.key==='S') CIRCUIT_STAGE.keys.s = true;
      if(e.key==='a'||e.key==='A') CIRCUIT_STAGE.keys.a = true;
      if(e.key==='d'||e.key==='D') CIRCUIT_STAGE.keys.d = true;
      if(e.key===' ') CIRCUIT_STAGE.keys.space = true;
      if(e.key==='t'||e.key==='T') CIRCUIT_STAGE.keys.drs = true;  /* P2a：手动 DRS 开翼（T） */
      if(e.key==='f'||e.key==='F') toggleCircuitPanel("fullscreen");
      if(e.key==='h'||e.key==='H') toggleCircuitPanel("hud");
      if(e.key==='l'||e.key==='L') toggleCircuitTelemetryLog();
    };
    cv.onkeyup = e => {
      if(e.key==='w'||e.key==='W') CIRCUIT_STAGE.keys.w = false;
      if(e.key==='s'||e.key==='S') CIRCUIT_STAGE.keys.s = false;
      if(e.key==='a'||e.key==='A') CIRCUIT_STAGE.keys.a = false;
      if(e.key==='d'||e.key==='D') CIRCUIT_STAGE.keys.d = false;
      if(e.key===' ') CIRCUIT_STAGE.keys.space = false;
      if(e.key==='t'||e.key==='T') CIRCUIT_STAGE.keys.drs = false;
    };
    
    let isDragging = false;
    cv.onmousedown = () => { isDragging = true; cv.focus(); };
    /* F-33（2026-08-30）：window 级监听泄漏修复——旧实现每次开舞台
       新增一对 mouseup/mousemove（从不清理），多次开关后监听无限堆积。
       改为命名函数 + _circuitDragHandlers 引用：打开时只注册一次（覆盖），
       关闭时显式移除。 */
    if(!window._circuitDragHandlers){
      const onUp=()=>{isDragging=false;};
      const onMove=e=>{
        if(isDragging && CIRCUIT_STAGE.active) {
          CIRCUIT_STAGE.camOrbit.az -= e.movementX * 0.005;
          CIRCUIT_STAGE.camOrbit.elv += e.movementY * 0.005;
          CIRCUIT_STAGE.camOrbit.elv = Math.max(0.05, Math.min(1.5, CIRCUIT_STAGE.camOrbit.elv));
        }
      };
      window.addEventListener("mouseup", onUp);
      window.addEventListener("mousemove", onMove);
      window._circuitDragHandlers={onUp,onMove};
    }
    cv.onwheel = e => {
      e.preventDefault();
      CIRCUIT_STAGE.camOrbit.distFactor *= (e.deltaY > 0 ? 1.1 : 0.9);
      CIRCUIT_STAGE.camOrbit.distFactor = Math.max(0.3, Math.min(5.0, CIRCUIT_STAGE.camOrbit.distFactor));
    };
  }
  
  const playBtn = document.getElementById("circuitPlayBtn");
  if(playBtn) {
    playBtn.onclick = () => {
      CIRCUIT_STAGE.playing = !CIRCUIT_STAGE.playing;
      playBtn.textContent = CIRCUIT_STAGE.playing ? "⏸ 暂停" : "▶ 继续";
    };
  }
  
  // G21：轻量圈数统计（过起终点线计圈 + 圈时）与越界记录状态初始化；
  // 驾驶系统逐圈刹车学习按弯道数初始化（首圈 15% 余量）。
  CIRCUIT_STAGE.lapState = {
    lap: 0, lapStarted: false, t0: 0, lastS: 0,
    lapTimes: [], events: [],
    lapOffs: 0, lapPenalty: 0, totalOffs: 0, totalPenalty: 0,
    lastLapTime: null, onGravel: false, runoffFlash: 0, lapFlash: 0
  };
  if(window.circuitPilot && CIRCUIT_STAGE.path && window.circuitPilot.initLapLearning) {
    window.circuitPilot.initLapLearning(CIRCUIT_STAGE.path.cornerCount || 0);
  }
  
  requestAnimationFrame(circuitStageLoop);
}

function closeCircuitStage() {
  const modal = document.getElementById("circuitStageModal");
  if(modal) modal.classList.remove("show");
  CIRCUIT_STAGE.active = false;
  if (typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.silence();
  /* F-33：关闭时移除 window 级拖拽监听（配合 open 侧覆盖式注册，杜绝泄漏） */
  if(window._circuitDragHandlers){
    window.removeEventListener("mouseup", window._circuitDragHandlers.onUp);
    window.removeEventListener("mousemove", window._circuitDragHandlers.onMove);
    window._circuitDragHandlers=null;
  }
  S.rack = 0; S.swAngle = 0;
  rebuild();
}

function respawnCircuitVehicle(eng, path, closestIdx) {
  if(!eng || !path || !path.pts || !path.pts.length) return;
  const P = path.pts.length;
  // Respawn 22 waypoints upstream (~44 meters back)
  const respawnIdx = (closestIdx - 22 + P) % P;
  const rp = path.pts[respawnIdx];
  const safeSpeed = Math.min(10.0, (rp.v_max || 10.0) * 0.7);
  
  eng.state.X = rp.x;
  eng.state.Y = rp.y;
  eng.state.Z = 0.0;
  eng.state.phi = 0;
  eng.state.theta = 0;
  eng.state.psi = rp.heading;
  eng.state.u = safeSpeed;
  eng.state.v = 0;
  eng.state.w = 0;
  eng.state.p = 0;
  eng.state.q = 0;
  eng.state.r = 0;
  
  const wRe = eng.ReF || 0.33;
  eng.state.omega = {
    FL: safeSpeed / wRe,
    FR: safeSpeed / wRe,
    RL: safeSpeed / (eng.ReR || wRe),
    RR: safeSpeed / (eng.ReR || wRe)
  };
  
  if(window.circuitPilot) {
    window.circuitPilot.pid_speed.integral = 0;
    window.circuitPilot.pid_speed.last_err = 0;
    window.circuitPilot.last_steer = 0;
  }
  
  CIRCUIT_STAGE.respawnNoticeTime = performance.now() + 2500;
}

/* G21：出界检测（纯记录不重置）+ 轻量圈数统计。
   四轮出路肩判定：|中心线偏离| > 沥青半宽 + 路肩宽 + 半车宽（≈0.95m）。
   冲出 → 记录事件/罚时 +5s + 上报驾驶学习；回赛道需自驶回（滞回防抖）。
   计圈：弧长 wrap 越起终点线即完圈，圈时/越界/罚时挂在该圈。 */
function trackLimitsAndLaps(pt, eng) {
  const ls = CIRCUIT_STAGE.lapState;
  if(!ls) return;
  const path = CIRCUIT_STAGE.path;
  const hw = (path && path.hw_m) || 4.9, kw = (path && path.kerb_m) || 1.35;
  const EDGE = hw + kw + 0.95;
  const ey = pt.crossTrackError;
  const offTrack = Math.abs(ey) > EDGE;
  /* S15（M20）· 车-墙碰撞动力学（开关 `S.wallCollision`，**默认关闭** ⇒ 逐位兼容）。
     旧行为只罚时 + μ 降级，车会径直穿过缓冲区继续跑——没有碰撞动力学。
     开启后在超出物理边界时施加冲量（见 applyWallCollision 的说明与简化假设）。 */
  if (typeof S !== 'undefined' && S.wallCollision && eng && eng.state) {
    applyWallCollision(eng.state, ey, EDGE,
      (S.wallCollision && typeof S.wallCollision === 'object') ? S.wallCollision : null);
    if (offTrack && typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.playCollision(0.6, ey > 0 ? 0.5 : -0.5);
  }
  if(offTrack && !ls.onGravel) {
    ls.onGravel = true;
    if (typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.playBump(0.85);
    ls.lapOffs++; ls.totalOffs++;
    ls.lapPenalty += 5; ls.totalPenalty += 5;
    ls.runoffFlash = performance.now();
    ls.events.push({ lap: ls.lap, turn: pt.turnZh || pt.turn || "?",
                     speed: Math.round((eng.state.u || 0) * 3.6), t: performance.now() });
    if(ls.events.length > 50) ls.events.shift();
    if(window.circuitPilot && window.circuitPilot.reportRunoff) window.circuitPilot.reportRunoff(pt.cornerId);
  } else if(!offTrack && ls.onGravel && Math.abs(ey) < EDGE - 0.7) {
    ls.onGravel = false;
  }
  const totalLen = (path && path.totalLength) || 0;
  const sArc = pt.s || 0;
  if(totalLen > 0) {
    if(!ls.lapStarted && sArc < totalLen * 0.1) {
      ls.lapStarted = true; ls.t0 = performance.now(); ls.lap = 1;
    } else if(ls.lapStarted && ls.lastS > totalLen * 0.9 && sArc < totalLen * 0.1) {
      const nowT = performance.now();
      const lapTime = (nowT - ls.t0) / 1000;
      ls.lapTimes.push({ lap: ls.lap, time: lapTime, offs: ls.lapOffs, penalty: ls.lapPenalty });
      if(ls.lapTimes.length > 20) ls.lapTimes.shift();
      ls.lastLapTime = lapTime;
      ls.lapFlash = nowT;
      if(window.circuitPilot && window.circuitPilot.endLap) window.circuitPilot.endLap();
      if(typeof LABSUS_AUDIO !== "undefined") LABSUS_AUDIO.playQualChime();
      ls.lap++;
      ls.t0 = nowT; ls.lapOffs = 0; ls.lapPenalty = 0;
    }
    ls.lastS = sArc;
  }
}

function circuitStageLoop(now) {
  if (!CIRCUIT_STAGE.active) return;

  /* 2026-11-26（P1 修复）：能力指纹变化（换胎/换档/改硬点）后自动重建剖面。
     旧实现 `v_max` 在建路时烘焙进 pts[]，阶段开着改配置会一直用旧包络。
     每 60 帧检查一次（字符串指纹，开销可忽略），只重建一次。 */
  CIRCUIT_STAGE._capCheckN = (CIRCUIT_STAGE._capCheckN || 0) + 1;
  if (CIRCUIT_STAGE._capCheckN % 60 === 0 && CIRCUIT_STAGE.path &&
      CIRCUIT_STAGE.path._capCfgKey != null &&
      typeof CAR_CAPABILITY !== "undefined" && typeof CAR_CAPABILITY._cfgKey === "function") {
    try {
      if (CAR_CAPABILITY._cfgKey() !== CIRCUIT_STAGE.path._capCfgKey) {
        CIRCUIT_STAGE.path = buildShanghaiCircuit(CIRCUIT_STAGE.mu, CIRCUIT_STAGE.aggressiveness);
        if (window.circuitPilot) window.circuitPilot.setPath(CIRCUIT_STAGE.path);
        CIRCUIT_STAGE.cachedScene = null;
        CIRCUIT_STAGE.rebuildCadence = 0;
      }
    } catch (e) { /* 重建失败保持旧剖面，不打断驾驶 */ }
  }

  const eng = window.physicsEngine;
  /* F-33（2026-08-30）：真实帧间隔（钳 0.033s 上限防卡顿跳步） */
  let dt = Math.min(0.033, (now - (CIRCUIT_STAGE.lastTime || now)) / 1000);
  CIRCUIT_STAGE.lastTime = now;
  let ctrl = { steer: 0, throttle: 0, brake: 0 };
  let e_y = 0, v_tar = 0;

  if (eng && CIRCUIT_STAGE.path) {
    // 🛡️ NaN 自愈卫哨：若状态出现非有限数，立即安全复位
    if(!isFinite(eng.state.X) || !isFinite(eng.state.Y) || !isFinite(eng.state.u)){
      respawnCircuitVehicle(eng, CIRCUIT_STAGE.path, 0);
    }
    
    const isUserManual = (CIRCUIT_STAGE.keys.w || CIRCUIT_STAGE.keys.s || CIRCUIT_STAGE.keys.a || CIRCUIT_STAGE.keys.d || CIRCUIT_STAGE.keys.space);
    let trackPt = null;
    if(isUserManual) {
      if(window.circuitPilot) window.circuitPilot.active = false;
      if(CIRCUIT_STAGE.keys.a) ctrl.steer -= 8;
      if(CIRCUIT_STAGE.keys.d) ctrl.steer += 8;
      if(CIRCUIT_STAGE.keys.w) ctrl.throttle = 1.0;
      if(CIRCUIT_STAGE.keys.s || CIRCUIT_STAGE.keys.space) ctrl.brake = 1.0;
      trackPt = CIRCUIT_STAGE.path.getLookahead(eng.state.X, eng.state.Y, eng.state.u);
    } else {
      if(window.circuitPilot) {
        window.circuitPilot.active = CIRCUIT_STAGE.autoPilot;
        ctrl = window.circuitPilot.drive(eng.state, dt);
        trackPt = CIRCUIT_STAGE.path.getLookahead(eng.state.X, eng.state.Y, eng.state.u);
      }
    }
    // P2a：T 键手动强开 DRS（自动模式下手动优先；松开即交还自动判定/关闭）
    if(CIRCUIT_STAGE.keys.drs) ctrl.drs = true;
    // G21：出界自动重置已关闭——四轮出路肩后纯物理接管（砾石 μ=0.78 打滑减速，
    // 可控后自己开回赛道），只记录越界事件 + 罚时，并反馈给逐圈刹车学习。
    if(trackPt) {
      e_y = trackPt.crossTrackError;
      v_tar = trackPt.targetSpeed;
      trackLimitsAndLaps(trackPt, eng);
    }
  }

  if (CIRCUIT_STAGE.playing && eng) {
    eng.step(ctrl, { grade: 0, bumpNoise: 0, roadIso: stageRoadIso() }, dt);
  }

  try {
    const st = eng.state;
    const tel = eng.telemetry;
    
    // Full-frame-rate suspension & wheel kinematics sync (eliminates 20Hz visual wheel oscillation vs 60Hz body Z/pitch/roll)
    CIRCUIT_STAGE.rebuildCadence++;
    STAGE_SHARED.syncVehicleMesh(tel, ctrl.steer);
    const glCircuit = typeof CAR3D_GL !== "undefined" && CAR3D_GL.isActiveForStage();
    if(!glCircuit && (CIRCUIT_STAGE.rebuildCadence % 3 === 0 || !CIRCUIT_STAGE.cachedScene)) {
      CIRCUIT_STAGE.cachedScene = buildScenePRO();
    }
    STAGE_SHARED.integrateTireSpin(st, dt);
    
    renderCircuitScene(st, tel, ctrl);
    renderCircuitTelemetry(st, tel, ctrl);
    if (typeof LABSUS_AUDIO !== "undefined") {
      if (CIRCUIT_STAGE.playing && eng) {
        if (tel && (tel.bottomOutWheels || 0) > 0) LABSUS_AUDIO.playBottomOut(0.45);
        LABSUS_AUDIO.updateFromVehicleFrame({
          vehType: typeof S !== "undefined" ? S.vehicleType : "formula",
          ptSpec: typeof POWERTRAIN !== "undefined" ? POWERTRAIN.spec : null,
          ptOut: eng._ptOut,
          u: st.u, v: st.v,
          throttle: ctrl.throttle, brake: ctrl.brake,
          tel,
          surface: (CIRCUIT_STAGE.lapState && CIRCUIT_STAGE.lapState.onGravel) ? "gravel" : "dry",
          mu: 1.35,
          drs: !!(ctrl && ctrl.drs)
        });
      } else {
        LABSUS_AUDIO.silence();
      }
    }

    // Continuous MoTeC Telemetry Logging
    const tgt = (ctrl && ctrl.target) ? ctrl.target : (CIRCUIT_STAGE.path ? CIRCUIT_STAGE.path.getLookahead(st.X, st.Y, st.u) : null);
    if (window.circuitTelemetryRecorder) {
      window.circuitTelemetryRecorder.record(st, tel, ctrl, CIRCUIT_STAGE.path, tgt);
    }
    if (typeof TELEMETRY_LOG_STATE !== 'undefined' && TELEMETRY_LOG_STATE.modalOpen && (CIRCUIT_STAGE.rebuildCadence % 2 === 0)) {
      renderTelemetryLogCanvas();
    }
    
    // HUD Update
    
    const elV = document.getElementById("c_hud_v");
    if(elV) elV.textContent = (Math.max(0, st.u) * 3.6).toFixed(1) + " km/h";
    const elVT = document.getElementById("c_hud_vtar");
    if(elVT) elVT.textContent = (v_tar * 3.6).toFixed(1) + " km/h";
    const elAy = document.getElementById("c_hud_ay");
    if(elAy) elAy.textContent = Math.abs(tel.ay || 0).toFixed(2) + " g";
    const elThr = document.getElementById("c_hud_thr");
    if(elThr) elThr.textContent = (ctrl.throttle * 100).toFixed(0) + " %";
    const elBrk = document.getElementById("c_hud_brk");
    if(elBrk) elBrk.textContent = (ctrl.brake * 100).toFixed(0) + " %";
    const elErr = document.getElementById("c_hud_err");
    if(elErr) {
      /* G21：循迹偏离改为相对赛车线（外-内-外目标线）而非中心线 */
      const lineErr = (window.circuitPilot && typeof window.circuitPilot.last_line_error === "number")
        ? window.circuitPilot.last_line_error : e_y;
      elErr.textContent = Math.abs(lineErr).toFixed(2) + " m";
    }
    /* G21：圈数/越界/罚时读数 */
    const elLap = document.getElementById("c_hud_lap");
    if(elLap && CIRCUIT_STAGE.lapState) {
      const ls = CIRCUIT_STAGE.lapState;
      const lapTxt = ls.lapStarted ? ("L" + ls.lap) : "L-";
      const lastTxt = ls.lastLapTime ? (" · 上圈 " + ls.lastLapTime.toFixed(1) + "s") : "";
      elLap.textContent = lapTxt + lastTxt + " · 冲出 " + ls.totalOffs + " · 罚 " + ls.totalPenalty + "s";
      elLap.style.color = ls.totalOffs > 0 ? "#f2cc60" : "#79c0ff";
    }
    
    if(tgt) {
      const elTurn = document.getElementById("c_hud_turn");
      if(elTurn) elTurn.textContent = tgt.turnZh || tgt.turn || "主赛道";
      const elBadge = document.getElementById("c_hud_corner_badge");
      if(elBadge) {
        /* G21：冲出赛道闪示 3 秒（红）——越界只记录不重置 */
        const ls = CIRCUIT_STAGE.lapState;
        if(ls && ls.runoffFlash && performance.now() - ls.runoffFlash < 3000) {
          elBadge.textContent = "⚠ 冲出赛道！+5s 罚时（记录已入圈）";
          elBadge.style.background = "rgba(120,20,20,0.92)";
          elBadge.style.borderColor = "#ef4444";
          elBadge.style.color = "#ffd7d7";
        } else {
          elBadge.textContent = "🏁 [S" + (tgt.sector || 1) + "] " + (tgt.turnZh || tgt.turn || "主赛道");
          elBadge.style.background = "rgba(23,42,69,0.9)";
          elBadge.style.borderColor = "#388bfd";
          elBadge.style.color = "#58a6ff";
        }
      }
      
      const elSecBadge = document.getElementById("c_hud_sector_badge");
      if(elSecBadge) {
        elSecBadge.textContent = "SECTOR " + (tgt.sector || 1);
        elSecBadge.style.background = (tgt.sector === 1) ? "#1f6feb" : (tgt.sector === 2) ? "#d29922" : "#8957e5";
      }
      
      // Calculate recommended gear based on current speed
      const curKm = Math.max(0, st.u) * 3.6;
      let recGear = 1;
      if (curKm > 260) recGear = 6;
      else if (curKm > 200) recGear = 5;
      else if (curKm > 145) recGear = 4;
      else if (curKm > 95) recGear = 3;
      else if (curKm > 50) recGear = 2;
      // G31-P10-3：真实动力链可用时用真实挡位（POWERTRAIN.state.gearIdx），
      //   否则回退旧车速查表（legacy 锚/无工坊场景不变）
      const ptG = (typeof POWERTRAIN !== "undefined" && POWERTRAIN.spec &&
                   POWERTRAIN.hasRealDrivetrain && POWERTRAIN.hasRealDrivetrain() &&
                   POWERTRAIN.state && Number.isFinite(POWERTRAIN.state.gearIdx))
        ? (POWERTRAIN.state.gearIdx + 1) : null;
      if (ptG !== null) recGear = ptG;
      
      const elGear = document.getElementById("c_hud_gear");
      if(elGear) elGear.textContent = recGear + " 档";
      const elGearBadge = document.getElementById("c_hud_gear_badge");
      if(elGearBadge) elGearBadge.textContent = recGear + " 档";
      
      const elDRSBadge = document.getElementById("c_hud_drs_badge");
      if(elDRSBadge) {
        /* P2a：徽章改读 ctrl.drs 真状态（物理已消费），赛道区段仅是候选条件 */
        if(ctrl && ctrl.drs) {
          elDRSBadge.style.background = "#238636";
          elDRSBadge.textContent = "🟢 DRS 开翼 −28%阻力";
        } else if(tgt.isDRS) {
          elDRSBadge.style.background = "#1f6feb";
          elDRSBadge.textContent = "🔵 DRS 区 · 提速开翼";
        } else {
          elDRSBadge.style.background = "#30363d";
          elDRSBadge.textContent = "⚪ DRS 关闭";
        }
      }
      
      const elKerbBadge = document.getElementById("c_hud_kerb_badge");
      if(elKerbBadge) {
        const onKerb = tel.isKerb && (tel.isKerb.FL || tel.isKerb.FR || tel.isKerb.RL || tel.isKerb.RR);
        elKerbBadge.style.display = onKerb ? "inline-block" : "none";
      }
    }
    
  } catch (e) {
    console.error("Circuit Loop Error:", e);
    paintStageError("circuitCanvas", "赛道舞台渲染失败", e);
  }

  requestAnimationFrame(circuitStageLoop);
}


function bindCircuitStageCamAndLight() {
  const circuitCamBtns = document.querySelectorAll("#circuitStageModal .circuit-cam-btn");
  circuitCamBtns.forEach(b => {
    b.onclick = () => {
      circuitCamBtns.forEach(q => q.classList.remove("on"));
      b.classList.add("on");
      CIRCUIT_STAGE.camMode = b.dataset.cam;
      CIRCUIT_STAGE.camOrbit = { az: 0, elv: 0, distFactor: 1.0 };
    };
  });

  const lightBtns = document.querySelectorAll("#circuitStageModal .circuit-light-btn:not(#circuitSceneryToggle)");
  lightBtns.forEach(b => {
    b.onclick = () => {
      lightBtns.forEach(q => q.classList.remove("on"));
      b.classList.add("on");
      CIRCUIT_STAGE.lightingMode = b.dataset.light || "day";
    };
  });

  const sceneryBtn = document.getElementById("circuitSceneryToggle");
  if(sceneryBtn) {
    sceneryBtn.onclick = () => {
      CIRCUIT_STAGE.showScenery = !CIRCUIT_STAGE.showScenery;
      sceneryBtn.classList.toggle("on", CIRCUIT_STAGE.showScenery);
    };
  }
}

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ CIRCUIT_STAGE, updateCircuitPanelLayout, toggleCircuitPanel, setCircuitTelemetryTab, setCircuitAggressiveness, switchCircuitVehicle, initCircuitStageEvents, renderCircuitTelemetry, openCircuitStage, closeCircuitStage, respawnCircuitVehicle, trackLimitsAndLaps, circuitStageLoop, bindCircuitStageCamAndLight });
