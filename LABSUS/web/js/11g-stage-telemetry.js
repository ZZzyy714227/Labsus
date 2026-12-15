/* =====================================================================
   9. MoTeC i2 Pro 专业赛车工程遥测波形 LOG 分析系统
   ===================================================================== */
class LapTelemetryRecorder {
  constructor() {
    this.liveBuffer = [];
    this.currentLap = [];
    this.bestLap = null;
    this.lastCompletedLap = null;
    this.currentLapNum = 1;
    this.lapStartTime = 0;
    this.lastCrossDist = 0;
    this.totalDistanceTraveled = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.maxSpeed = 0;
    this.maxAy = 0;
    this.sampleCadence = 0;
  }

  reset() {
    this.liveBuffer = [];
    this.currentLap = [];
    this.currentLapNum = 1;
    this.lapStartTime = performance.now() / 1000;
    this.totalDistanceTraveled = 0;
    this.lastCrossDist = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.maxSpeed = 0;
    this.maxAy = 0;
    this.sampleCadence = 0;
  }

  record(st, tel, ctrl, path, target) {
    if (!st || !isFinite(st.X) || !isFinite(st.Y)) return;

    this.sampleCadence++;
    if (this.sampleCadence % 2 !== 0) return; // 50Hz sampling

    const nowSec = performance.now() / 1000;
    if (!this.lapStartTime) this.lapStartTime = nowSec;

    if (this.lastX !== 0 || this.lastY !== 0) {
      const d = Math.hypot(st.X - this.lastX, st.Y - this.lastY);
      if (d < 40) this.totalDistanceTraveled += d;
    }
    this.lastX = st.X;
    this.lastY = st.Y;

    const v_kmh = Math.max(0, st.u) * 3.6;
    if (v_kmh > this.maxSpeed) this.maxSpeed = v_kmh;
    const ay_abs = Math.abs(tel.ay || 0);
    if (ay_abs > this.maxAy) this.maxAy = ay_abs;

    const curLapTime = nowSec - this.lapStartTime;
    const distOnLap = this.totalDistanceTraveled % 5450;

    const tr = tel.tr || { FL: 0, FR: 0, RL: 0, RR: 0 };
    const fz = tel.Fz || { FL: 2500, FR: 2500, RL: 2500, RR: 2500 };
    const camber = tel.camber || { FL: -2.8, FR: -2.8, RL: -1.8, RR: -1.8 };
    const toe = tel.toe || { FL: 0, FR: 0, RL: 0, RR: 0 };
    const onKerb = tel.isKerb && (tel.isKerb.FL || tel.isKerb.FR || tel.isKerb.RL || tel.isKerb.RR);

    const ptInfo = target || (path ? path.getLookahead(st.X, st.Y, st.u) : {});

    const record = {
      t: curLapTime,
      s: distOnLap,
      totalDist: this.totalDistanceTraveled,
      v: v_kmh,
      v_tar: (ptInfo.targetSpeed ? ptInfo.targetSpeed * 3.6 : v_kmh),
      thr: (ctrl.throttle || 0) * 100,
      brk: (ctrl.brake || 0) * 100,
      steer: (ctrl.steer || 0),
      ay: tel.ay || 0,
      ax: tel.ax || 0,
      az: tel.az || 0,
      gear: (v_kmh > 260 ? 6 : v_kmh > 200 ? 5 : v_kmh > 145 ? 4 : v_kmh > 95 ? 3 : v_kmh > 50 ? 2 : 1),
      drs: !!ptInfo.isDRS,
      tr_FL: (tr.FL || 0) * 1000,
      tr_FR: (tr.FR || 0) * 1000,
      tr_RL: (tr.RL || 0) * 1000,
      tr_RR: (tr.RR || 0) * 1000,
      Fz_FL: fz.FL || 0,
      Fz_FR: fz.FR || 0,
      Fz_RL: fz.RL || 0,
      Fz_RR: fz.RR || 0,
      camber_FL: camber.FL || -2.8,
      camber_FR: camber.FR || -2.8,
      toe_FL: toe.FL || 0,
      toe_FR: toe.FR || 0,
      isKerb: onKerb,
      turn: ptInfo.turnZh || ptInfo.turn || "",
      sector: ptInfo.sector || 1,
      x: st.X,
      y: st.Y
    };

    this.liveBuffer.push(record);
    if (this.liveBuffer.length > 3000) this.liveBuffer.shift();

    this.currentLap.push(record);

    // Lap completion detection
    if (this.totalDistanceTraveled - this.lastCrossDist > 5300 && (ptInfo.idx < 50 || distOnLap < 50)) {
      this.lastCompletedLap = [...this.currentLap];
      if (!this.bestLap || curLapTime < this.bestLap.lapTime) {
        this.bestLap = {
          data: [...this.currentLap],
          lapTime: curLapTime,
          vMax: this.maxSpeed,
          ayMax: this.maxAy,
          lapNum: this.currentLapNum
        };
      }
      this.currentLap = [];
      this.currentLapNum++;
      this.lapStartTime = nowSec;
      this.lastCrossDist = this.totalDistanceTraveled;
      this.maxSpeed = 0;
      this.maxAy = 0;
    }
  }
}
window.circuitTelemetryRecorder = new LapTelemetryRecorder();

const TELEMETRY_LOG_STATE = {
  modalOpen: false,
  axis: "dist", // "dist" | "time"
  source: "current", // "current" | "best"
  channels: {
    speed: true,
    pedals: true,
    accel: true,
    susp: true,
    loads: true,
    kc: true
  },
  hoverIdx: -1,
  hoverMouseX: -1
};

function openCircuitTelemetryLogModal() {
  const modal = document.getElementById("circuitTelemetryLogModal");
  if (!modal) return;
  modal.classList.add("show");
  TELEMETRY_LOG_STATE.modalOpen = true;
  renderTelemetryLogCanvas();
}

function closeCircuitTelemetryLogModal() {
  const modal = document.getElementById("circuitTelemetryLogModal");
  if (!modal) return;
  modal.classList.remove("show");
  TELEMETRY_LOG_STATE.modalOpen = false;
  TELEMETRY_LOG_STATE.hoverIdx = -1;
  const tip = document.getElementById("telemetryCursorTooltip");
  if (tip) tip.style.display = "none";
}

function toggleCircuitTelemetryLog() {
  if (TELEMETRY_LOG_STATE.modalOpen) closeCircuitTelemetryLogModal();
  else openCircuitTelemetryLogModal();
}

function handleTelemetryCanvasMouseMove(e) {
  const cv = document.getElementById("telemetryLogCanvas");
  if (!cv) return;
  const rect = cv.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  TELEMETRY_LOG_STATE.hoverMouseX = mouseX;
  renderTelemetryLogCanvas();
}

function handleTelemetryCanvasMouseLeave() {
  TELEMETRY_LOG_STATE.hoverMouseX = -1;
  TELEMETRY_LOG_STATE.hoverIdx = -1;
  const tip = document.getElementById("telemetryCursorTooltip");
  if (tip) tip.style.display = "none";
  renderTelemetryLogCanvas();
}

function exportTelemetryCSV() {
  const rec = window.circuitTelemetryRecorder;
  if (!rec) return;
  const data = (TELEMETRY_LOG_STATE.source === 'best' && rec.bestLap) ? rec.bestLap.data : 
               (TELEMETRY_LOG_STATE.source === 'current' && rec.currentLap.length > 10 ? rec.currentLap : rec.liveBuffer);
  if (!data || data.length === 0) {
    alert("暂无遥测数据可导出，请在赛道上行驶几秒后重试！");
    return;
  }

  let csv = "Time_s,Distance_m,Speed_kmh,TargetSpeed_kmh,Throttle_pct,Brake_pct,Steer_deg,LateralG_g,LongitudinalG_g,Gear,DRS,Travel_FL_mm,Travel_FR_mm,Travel_RL_mm,Travel_RR_mm,Fz_FL_N,Fz_FR_N,Fz_RL_N,Fz_RR_N,Camber_FL_deg,Toe_FL_deg,IsKerb,Turn,Sector,World_X,World_Y\n";
  for (const d of data) {
    csv += `${d.t.toFixed(3)},${d.s.toFixed(1)},${d.v.toFixed(1)},${d.v_tar.toFixed(1)},${d.thr.toFixed(0)},${d.brk.toFixed(0)},${d.steer.toFixed(1)},${d.ay.toFixed(3)},${d.ax.toFixed(3)},${d.gear},${d.drs?1:0},${d.tr_FL.toFixed(1)},${d.tr_FR.toFixed(1)},${d.tr_RL.toFixed(1)},${d.tr_RR.toFixed(1)},${Math.round(d.Fz_FL)},${Math.round(d.Fz_FR)},${Math.round(d.Fz_RL)},${Math.round(d.Fz_RR)},${d.camber_FL.toFixed(2)},${d.toe_FL.toFixed(2)},${d.isKerb?1:0},"${d.turn}",${d.sector},${d.x.toFixed(2)},${d.y.toFixed(2)}\n`;
  }

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", `shanghai_telemetry_log_${Date.now()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function renderTelemetryLogCanvas() {
  const cv = document.getElementById("telemetryLogCanvas");
  if (!cv) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== cv.clientWidth * dpr || cv.height !== cv.clientHeight * dpr) {
    cv.width = cv.clientWidth * dpr;
    cv.height = cv.clientHeight * dpr;
  }
  const W = cv.width / dpr, H = cv.height / dpr;
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const rec = window.circuitTelemetryRecorder;
  const isBest = (TELEMETRY_LOG_STATE.source === 'best' && rec && rec.bestLap);
  const data = isBest ? rec.bestLap.data : 
               ((rec && rec.currentLap && rec.currentLap.length > 5) ? rec.currentLap : (rec ? rec.liveBuffer : []));

  // Update Stats Header
  const elLapTime = document.getElementById("tl_stat_laptime");
  const elVmax = document.getElementById("tl_stat_vmax");
  const elAyMax = document.getElementById("tl_stat_aymax");
  const elDist = document.getElementById("tl_stat_dist");

  if (data && data.length > 0) {
    let maxV = 0, maxAy = 0;
    for (let d of data) {
      if (d.v > maxV) maxV = d.v;
      if (Math.abs(d.ay) > maxAy) maxAy = Math.abs(d.ay);
    }
    const tDur = data[data.length - 1].t - data[0].t;
    const mins = Math.floor(tDur / 60);
    const secs = (tDur % 60).toFixed(3);
    if (elLapTime) elLapTime.textContent = (mins > 0 ? `${mins}:${secs.padStart(6, '0')}` : `${secs}s`);
    if (elVmax) elVmax.textContent = `${maxV.toFixed(1)} km/h`;
    if (elAyMax) elAyMax.textContent = `${maxAy.toFixed(2)} g`;
    if (elDist) elDist.textContent = `${(data[data.length - 1].s || 5450).toFixed(0)} m`;
  }

  if (!data || data.length < 2) {
    ctx.fillStyle = "rgba(139, 148, 158, 0.8)";
    ctx.font = "14px 'Segoe UI', -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("⏳ 正在采集赛车遥测数据流... 请驾驶赛车或开启 AutoPilot 行驶以生成波形图", W / 2, H / 2);
    return;
  }

  const leftPad = 75;
  const rightPad = 35;
  const topPad = 10;
  const bottomPad = 26;
  const plotW = W - leftPad - rightPad;
  const plotH = H - topPad - bottomPad;

  // Active channels list
  const activeChannels = [];
  if (TELEMETRY_LOG_STATE.channels.speed) activeChannels.push("speed");
  if (TELEMETRY_LOG_STATE.channels.pedals) activeChannels.push("pedals");
  if (TELEMETRY_LOG_STATE.channels.accel) activeChannels.push("accel");
  if (TELEMETRY_LOG_STATE.channels.susp) activeChannels.push("susp");
  if (TELEMETRY_LOG_STATE.channels.loads) activeChannels.push("loads");
  if (TELEMETRY_LOG_STATE.channels.kc) activeChannels.push("kc");

  if (activeChannels.length === 0) activeChannels.push("speed");

  const numChannels = activeChannels.length;
  const chanH = plotH / numChannels;

  // X Range (Distance 0~5450m OR Time 0~maxT)
  const isDistAxis = (TELEMETRY_LOG_STATE.axis === "dist");
  const xMin = isDistAxis ? 0 : data[0].t;
  const xMax = isDistAxis ? 5450 : Math.max(xMin + 10, data[data.length - 1].t);

  const getX = (rec) => {
    const val = isDistAxis ? rec.s : rec.t;
    return leftPad + Math.max(0, Math.min(1, (val - xMin) / (xMax - xMin))) * plotW;
  };

  // 1. Draw Sector Backgrounds
  if (isDistAxis) {
    const s1End = leftPad + (1420 / 5450) * plotW;
    const s2End = leftPad + (3260 / 5450) * plotW;
    ctx.fillStyle = "rgba(0, 242, 254, 0.035)";
    ctx.fillRect(leftPad, topPad, s1End - leftPad, plotH);
    ctx.fillStyle = "rgba(255, 183, 3, 0.035)";
    ctx.fillRect(s1End, topPad, s2End - s1End, plotH);
    ctx.fillStyle = "rgba(192, 132, 252, 0.035)";
    ctx.fillRect(s2End, topPad, leftPad + plotW - s2End, plotH);
  }

  // 2. Draw Official Turn Markers on X-Axis
  const turns = [
    { name: "T1/T2", s: 420 },
    { name: "T3/T4", s: 800 },
    { name: "T6", s: 1680 },
    { name: "T8/T9", s: 2350 },
    { name: "T11", s: 3100 },
    { name: "T13 (大倾角)", s: 3900 },
    { name: "T14 (1.2km发卡)", s: 4850 },
    { name: "T16", s: 5380 }
  ];

  for (const turn of turns) {
    const tx = isDistAxis ? (leftPad + (turn.s / 5450) * plotW) : null;
    if (tx && tx >= leftPad && tx <= leftPad + plotW) {
      ctx.beginPath();
      ctx.moveTo(tx, topPad);
      ctx.lineTo(tx, topPad + plotH);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = "rgba(88, 166, 255, 0.75)";
      ctx.font = "bold 9px monospace";
      ctx.textAlign = "center";
      ctx.fillText(turn.name, tx, topPad + plotH + 16);
    }
  }

  // 3. Draw Each Active Channel Strip Chart
  activeChannels.forEach((chanKey, cIdx) => {
    const cy = topPad + cIdx * chanH;
    const ch = chanH - 8;

    // Sub-chart card background
    ctx.fillStyle = (cIdx % 2 === 0) ? "rgba(22, 27, 34, 0.65)" : "rgba(13, 17, 23, 0.65)";
    ctx.fillRect(leftPad, cy, plotW, ch);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    ctx.strokeRect(leftPad, cy, plotW, ch);

    // Channel 1: Speed
    if (chanKey === "speed") {
      const yMin = 0, yMax = 350;
      const getY = (v) => cy + ch - ((v - yMin) / (yMax - yMin)) * ch;

      // Y Grid & Labels
      [0, 100, 200, 300].forEach(yVal => {
        const py = getY(yVal);
        ctx.beginPath();
        ctx.moveTo(leftPad, py); ctx.lineTo(leftPad + plotW, py);
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.stroke();
        ctx.fillStyle = "#8b949e";
        ctx.font = "9.5px monospace";
        ctx.textAlign = "right";
        ctx.fillText(yVal.toString(), leftPad - 8, py + 3);
      });

      // Target Speed (Dashed Yellow)
      ctx.beginPath();
      ctx.strokeStyle = "rgba(250, 204, 21, 0.65)";
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.2;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]);
        const py = getY(data[i].v_tar);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Actual Speed (Cyan Gradient)
      ctx.beginPath();
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2.0;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]);
        const py = getY(data[i].v);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Title
      ctx.fillStyle = "#38bdf8";
      ctx.font = "bold 10.5px -apple-system, monospace";
      ctx.textAlign = "left";
      ctx.fillText("SPEED (km/h)", leftPad + 8, cy + 14);
    }

    // Channel 2: Pedals & Steer
    else if (chanKey === "pedals") {
      const getYPedal = (pct) => cy + ch - (pct / 100) * ch;
      const getYSteer = (ang) => cy + ch / 2 - (ang / 30) * (ch / 2);

      // Y Grid (0, 50, 100%)
      [0, 50, 100].forEach(pVal => {
        const py = getYPedal(pVal);
        ctx.beginPath();
        ctx.moveTo(leftPad, py); ctx.lineTo(leftPad + plotW, py);
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.stroke();
        ctx.fillStyle = "#8b949e";
        ctx.font = "9.5px monospace";
        ctx.textAlign = "right";
        ctx.fillText(pVal + "%", leftPad - 8, py + 3);
      });

      // Steer Zero Line
      ctx.beginPath();
      ctx.moveTo(leftPad, cy + ch/2); ctx.lineTo(leftPad + plotW, cy + ch/2);
      ctx.strokeStyle = "rgba(96, 165, 250, 0.25)";
      ctx.stroke();

      // Throttle (Green)
      ctx.beginPath();
      ctx.strokeStyle = "#22c55e";
      ctx.lineWidth = 1.6;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]);
        const py = getYPedal(data[i].thr);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Brake (Red)
      ctx.beginPath();
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 1.6;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]);
        const py = getYPedal(data[i].brk);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Steer (Blue)
      ctx.beginPath();
      ctx.strokeStyle = "#60a5fa";
      ctx.lineWidth = 1.2;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]);
        const py = getYSteer(data[i].steer);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.fillStyle = "#4ade80";
      ctx.font = "bold 10.5px -apple-system, monospace";
      ctx.textAlign = "left";
      ctx.fillText("PEDALS & STEER (Thr% / Brk% / Steer°)", leftPad + 8, cy + 14);
    }

    // Channel 3: Accelerations (ay, ax)
    else if (chanKey === "accel") {
      const getY_G = (g) => cy + ch / 2 - (g / 2.8) * (ch / 2);

      [-2, -1, 0, 1, 2].forEach(gVal => {
        const py = getY_G(gVal);
        ctx.beginPath();
        ctx.moveTo(leftPad, py); ctx.lineTo(leftPad + plotW, py);
        ctx.strokeStyle = (gVal === 0) ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.06)";
        ctx.stroke();
        ctx.fillStyle = "#8b949e";
        ctx.font = "9.5px monospace";
        ctx.textAlign = "right";
        ctx.fillText(gVal + "g", leftPad - 8, py + 3);
      });

      // Lateral G (Amber)
      ctx.beginPath();
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1.8;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]);
        const py = getY_G(data[i].ay);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Long G (Cyan)
      ctx.beginPath();
      ctx.strokeStyle = "#06b6d4";
      ctx.lineWidth = 1.3;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]);
        const py = getY_G(data[i].ax);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.fillStyle = "#fbbf24";
      ctx.font = "bold 10.5px -apple-system, monospace";
      ctx.textAlign = "left";
      ctx.fillText("G-G ACCELERATIONS (ay: Amber / ax: Cyan)", leftPad + 8, cy + 14);
    }

    // Channel 4: Suspension Damper Travel
    else if (chanKey === "susp") {
      const getY_TR = (tr_mm) => cy + ch / 2 - (tr_mm / 35.0) * (ch / 2);

      [-20, 0, 20].forEach(trVal => {
        const py = getY_TR(trVal);
        ctx.beginPath();
        ctx.moveTo(leftPad, py); ctx.lineTo(leftPad + plotW, py);
        ctx.strokeStyle = (trVal === 0) ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.06)";
        ctx.stroke();
        ctx.fillStyle = "#8b949e";
        ctx.font = "9.5px monospace";
        ctx.textAlign = "right";
        ctx.fillText(trVal + "mm", leftPad - 8, py + 3);
      });

      // Kerb highlight bands
      for (let i = 0; i < data.length; i++) {
        if (data[i].isKerb) {
          const px = getX(data[i]);
          ctx.fillStyle = "rgba(245, 158, 11, 0.18)";
          ctx.fillRect(px - 1.5, cy, 3, ch);
        }
      }

      // FL (Teal)
      ctx.beginPath(); ctx.strokeStyle = "#14b8a6"; ctx.lineWidth = 1.5;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]); const py = getY_TR(data[i].tr_FL);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // FR (Sky)
      ctx.beginPath(); ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.5;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]); const py = getY_TR(data[i].tr_FR);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // RL (Orange)
      ctx.beginPath(); ctx.strokeStyle = "#f97316"; ctx.lineWidth = 1.2;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]); const py = getY_TR(data[i].tr_RL);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // RR (Rose)
      ctx.beginPath(); ctx.strokeStyle = "#f43f5e"; ctx.lineWidth = 1.2;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]); const py = getY_TR(data[i].tr_RR);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.fillStyle = "#2dd4bf";
      ctx.font = "bold 10.5px -apple-system, monospace";
      ctx.textAlign = "left";
      ctx.fillText("DAMPER POTENTIOMETERS (FL:Teal FR:Sky RL:Orange RR:Rose)", leftPad + 8, cy + 14);
    }

    // Channel 5: Wheel Loads Fz
    else if (chanKey === "loads") {
      const getY_Fz = (fz) => cy + ch - (fz / 6000.0) * ch;

      [0, 2000, 4000, 6000].forEach(fVal => {
        const py = getY_Fz(fVal);
        ctx.beginPath();
        ctx.moveTo(leftPad, py); ctx.lineTo(leftPad + plotW, py);
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.stroke();
        ctx.fillStyle = "#8b949e";
        ctx.font = "9.5px monospace";
        ctx.textAlign = "right";
        ctx.fillText(fVal + "N", leftPad - 8, py + 3);
      });

      // FL
      ctx.beginPath(); ctx.strokeStyle = "#14b8a6"; ctx.lineWidth = 1.4;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]); const py = getY_Fz(data[i].Fz_FL);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // FR
      ctx.beginPath(); ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.4;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]); const py = getY_Fz(data[i].Fz_FR);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.fillStyle = "#fb7185";
      ctx.font = "bold 10.5px -apple-system, monospace";
      ctx.textAlign = "left";
      ctx.fillText("VERTICAL WHEEL LOADS Fz (N)", leftPad + 8, cy + 14);
    }

    // Channel 6: K&C Camber & Toe
    else if (chanKey === "kc") {
      const getYCamber = (c_deg) => cy + ch - ((c_deg - (-5.0)) / (0.0 - (-5.0))) * ch;

      [-4, -3, -2, -1].forEach(cVal => {
        const py = getYCamber(cVal);
        ctx.beginPath();
        ctx.moveTo(leftPad, py); ctx.lineTo(leftPad + plotW, py);
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.stroke();
        ctx.fillStyle = "#8b949e";
        ctx.font = "9.5px monospace";
        ctx.textAlign = "right";
        ctx.fillText(cVal + "°", leftPad - 8, py + 3);
      });

      // FL Camber (Violet)
      ctx.beginPath(); ctx.strokeStyle = "#a855f7"; ctx.lineWidth = 1.8;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]); const py = getYCamber(data[i].camber_FL);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // FR Camber (Fuchsia)
      ctx.beginPath(); ctx.strokeStyle = "#e879f9"; ctx.lineWidth = 1.8;
      for (let i = 0; i < data.length; i++) {
        const px = getX(data[i]); const py = getYCamber(data[i].camber_FR);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.fillStyle = "#c084fc";
      ctx.font = "bold 10.5px -apple-system, monospace";
      ctx.textAlign = "left";
      ctx.fillText("K&C DYNAMIC CAMBER (FL:Violet / FR:Fuchsia)", leftPad + 8, cy + 14);
    }
  });

  // 4. Interactive Hairline Cursor & Tooltip
  if (TELEMETRY_LOG_STATE.hoverMouseX >= leftPad && TELEMETRY_LOG_STATE.hoverMouseX <= leftPad + plotW) {
    const hx = TELEMETRY_LOG_STATE.hoverMouseX;
    ctx.beginPath();
    ctx.moveTo(hx, topPad);
    ctx.lineTo(hx, topPad + plotH);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 2]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Find nearest data point
    let closestD = null;
    let minDiff = Infinity;
    for (let d of data) {
      const px = getX(d);
      const diff = Math.abs(px - hx);
      if (diff < minDiff) { minDiff = diff; closestD = d; }
    }

    if (closestD) {
      const tip = document.getElementById("telemetryCursorTooltip");
      if (tip) {
        tip.style.display = "block";
        const tipX = Math.min(W - 240, Math.max(leftPad + 10, hx + 15));
        const tipY = Math.min(H - 220, Math.max(topPad + 10, 40));
        tip.style.left = tipX + "px";
        tip.style.top = tipY + "px";

        const elTipPos = document.getElementById("tl_tip_pos");
        if (elTipPos) elTipPos.textContent = `📍 距离: ${closestD.s.toFixed(0)}m ${closestD.turn ? '(' + closestD.turn + ')' : ''}`;
        const elTipTime = document.getElementById("tl_tip_time");
        if (elTipTime) elTipTime.textContent = `⏱️ ${closestD.t.toFixed(2)}s`;
        const elTipSpeed = document.getElementById("tl_tip_speed");
        if (elTipSpeed) elTipSpeed.textContent = `${closestD.v.toFixed(1)} / ${closestD.v_tar.toFixed(1)} km/h`;
        const elTipPedals = document.getElementById("tl_tip_pedals");
        if (elTipPedals) elTipPedals.textContent = `🟢 ${closestD.thr.toFixed(0)}% / 🔴 ${closestD.brk.toFixed(0)}% (${closestD.gear}档)`;
        const elTipSteer = document.getElementById("tl_tip_steer");
        if (elTipSteer) elTipSteer.textContent = `${closestD.steer >= 0 ? '+' : ''}${closestD.steer.toFixed(1)}°`;
        const elTipG = document.getElementById("tl_tip_g");
        if (elTipG) elTipG.textContent = `${closestD.ay.toFixed(2)}g / ${closestD.ax >= 0 ? '+' : ''}${closestD.ax.toFixed(2)}g`;
        const elTipTrF = document.getElementById("tl_tip_tr_f");
        if (elTipTrF) elTipTrF.textContent = `FL:${closestD.tr_FL.toFixed(1)} FR:${closestD.tr_FR.toFixed(1)} mm`;
        const elTipTrR = document.getElementById("tl_tip_tr_r");
        if (elTipTrR) elTipTrR.textContent = `RL:${closestD.tr_RL.toFixed(1)} RR:${closestD.tr_RR.toFixed(1)} mm`;
        const elTipFz = document.getElementById("tl_tip_fz");
        if (elTipFz) elTipFz.textContent = `${Math.round(closestD.Fz_FL)} / ${Math.round(closestD.Fz_FR)} / ${Math.round(closestD.Fz_RL)} / ${Math.round(closestD.Fz_RR)} N`;
        const elTipKc = document.getElementById("tl_tip_kc");
        if (elTipKc) elTipKc.textContent = `γ:${closestD.camber_FL.toFixed(2)}° / δ:${closestD.toe_FL.toFixed(2)}°`;
      }
    }
  }
}

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ LapTelemetryRecorder, TELEMETRY_LOG_STATE, openCircuitTelemetryLogModal, closeCircuitTelemetryLogModal, toggleCircuitTelemetryLog, handleTelemetryCanvasMouseMove, handleTelemetryCanvasMouseLeave, exportTelemetryCSV, renderTelemetryLogCanvas });
