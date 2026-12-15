"use strict";

function buildShanghaiCircuit(mu = 1.35, aggressiveness = 1.0) {
  // 69 High-Precision Waypoints strictly matching FIA Shanghai International Circuit official layout (0 intersections)
  const wp = [
    // Main Start/Finish Straight (Heading NNE, DRS Zone 1)
    {x: 0.0, y: 0.0, v_target: 75.0, turn: "S/F", turnZh: "发车主直道 (起终点)", sector: 1, gear: 6, isDRS: true},
    {x: 40.0, y: 120.0, v_target: 80.0, turn: "Main Straight", turnZh: "主大直道", sector: 1, gear: 6, isDRS: true},
    {x: 80.0, y: 240.0, v_target: 85.0, turn: "Main Straight", turnZh: "主直道 · DRS 1 区", sector: 1, gear: 6, isDRS: true},
    {x: 120.0, y: 360.0, v_target: 86.0, turn: "Main Straight", turnZh: "主直道 (极速 310 km/h)", sector: 1, gear: 6, isDRS: true, brakingBoard: 150},
    {x: 150.0, y: 450.0, v_target: 75.0, turn: "T1-Entry", turnZh: "T1 入弯制动区 (100m)", sector: 1, gear: 5, brakingBoard: 100},
    
    // T1 - T2 - T3 - T4 (The Snail / 螺线蜗牛弯 - 纯净无交叉)
    {x: 180.0, y: 520.0, v_target: 64.0, turn: "T1", turnZh: "T1 高速右弯入弯 (230 km/h)", sector: 1, gear: 4, kerbSide: "left", brakingBoard: 50},
    {x: 235.0, y: 580.0, v_target: 64.0, turn: "T1", turnZh: "T1 弯心", sector: 1, gear: 4, kerbSide: "right", runoff: "gravel"},
    {x: 305.0, y: 585.0, v_target: 60.0, turn: "T1/T2", turnZh: "T1-T2 螺线过渡", sector: 1, gear: 3, kerbSide: "right", runoff: "gravel"},
    {x: 360.0, y: 545.0, v_target: 55.0, turn: "T2", turnZh: "T2 紧缩螺线弯 (175 km/h)", sector: 1, gear: 3, kerbSide: "right", runoff: "gravel"},
    {x: 370.0, y: 490.0, v_target: 48.0, turn: "T2", turnZh: "T2 顺时针内收", sector: 1, gear: 3, kerbSide: "right"},
    {x: 335.0, y: 450.0, v_target: 45.0, turn: "T2", turnZh: "T2 弯心", sector: 1, gear: 3, kerbSide: "right"},
    {x: 275.0, y: 450.0, v_target: 38.0, turn: "T2/T3", turnZh: "T2-T3 持续内收", sector: 1, gear: 2},
    {x: 215.0, y: 470.0, v_target: 28.0, turn: "T3", turnZh: "T3 极慢速弯心入弯", sector: 1, gear: 2, kerbSide: "right"},
    {x: 185.0, y: 440.0, v_target: 22.0, turn: "T3", turnZh: "T3 极限低速发卡弯心 (78 km/h)", sector: 1, gear: 2, kerbSide: "right"},
    {x: 200.0, y: 400.0, v_target: 24.0, turn: "T3", turnZh: "T3 环岛换向过渡", sector: 1, gear: 2, kerbSide: "right"},
    {x: 240.0, y: 390.0, v_target: 30.0, turn: "T3/T4", turnZh: "T3-T4 换向切点", sector: 1, gear: 2},
    {x: 285.0, y: 370.0, v_target: 35.0, turn: "T4", turnZh: "T4 换向左弯弯心 (125 km/h)", sector: 1, gear: 2, kerbSide: "left"},
    {x: 345.0, y: 360.0, v_target: 45.0, turn: "T4", turnZh: "T4 逆时针开油出弯", sector: 1, gear: 3, kerbSide: "right"},
    {x: 415.0, y: 365.0, v_target: 55.0, turn: "T4", turnZh: "T4 出弯加速冲刺", sector: 1, gear: 3, kerbSide: "right"},

    // T5 - T6 (East Straight & T6 Hairpin)
    {x: 500.0, y: 380.0, v_target: 75.0, turn: "T5", turnZh: "T5 东向加速大直道", sector: 1, gear: 5},
    {x: 595.0, y: 390.0, v_target: 80.0, turn: "T5", turnZh: "T5 极速冲刺 (290 km/h)", sector: 1, gear: 6, brakingBoard: 150},
    {x: 685.0, y: 375.0, v_target: 70.0, turn: "T6-Entry", turnZh: "S1 终点 / T6 减速区 (100m)", sector: 1, gear: 5, brakingBoard: 100},
    {x: 760.0, y: 330.0, v_target: 45.0, turn: "T6-Entry", turnZh: "T6 重刹点 (50m)", sector: 2, gear: 3, brakingBoard: 50},
    {x: 815.0, y: 265.0, v_target: 25.0, turn: "T6", turnZh: "T6 入弯转向点", sector: 2, gear: 2, kerbSide: "left"},
    {x: 815.0, y: 205.0, v_target: 20.0, turn: "T6", turnZh: "T6 180°发卡弯心 (70 km/h)", sector: 2, gear: 2, kerbSide: "right", runoff: "gravel"},
    {x: 775.0, y: 175.0, v_target: 25.0, turn: "T6", turnZh: "T6 发卡出弯", sector: 2, gear: 2, kerbSide: "right"},
    {x: 710.0, y: 200.0, v_target: 35.0, turn: "T6", turnZh: "T6 出弯加速段", sector: 2, gear: 3, kerbSide: "left"},

    // T7 - T8 (Fast Esses / 高速连续 S 弯)
    {x: 625.0, y: 255.0, v_target: 46.0, turn: "T7", turnZh: "T7 高速左扫入弯", sector: 2, gear: 4, kerbSide: "right"},
    {x: 545.0, y: 280.0, v_target: 46.0, turn: "T7", turnZh: "T7 高速左弯弯心 (165 km/h)", sector: 2, gear: 4, kerbSide: "left"},
    {x: 485.0, y: 265.0, v_target: 48.0, turn: "T7/T8", turnZh: "T7-T8 高速换向", sector: 2, gear: 4},
    {x: 445.0, y: 220.0, v_target: 55.0, turn: "T8", turnZh: "T8 高G右扫入弯", sector: 2, gear: 5, kerbSide: "left"},
    {x: 430.0, y: 155.0, v_target: 55.0, turn: "T8", turnZh: "T8 高速右扫弯心 (200 km/h)", sector: 2, gear: 5, kerbSide: "right", runoff: "asphalt_stripes"},
    {x: 445.0, y: 85.0, v_target: 50.0, turn: "T8", turnZh: "T8 出弯 (250 km/h)", sector: 2, gear: 5, kerbSide: "left"},

    // T9 - T10 (Left-Left Chicane & Intermediate Straight)
    {x: 480.0, y: 25.0, v_target: 35.0, turn: "T9", turnZh: "T9 90°左弯刹车点 (100m)", sector: 2, gear: 3, brakingBoard: 100},
    {x: 465.0, y: -30.0, v_target: 25.0, turn: "T9", turnZh: "T9 90°左弯弯心 (88 km/h)", sector: 2, gear: 2, kerbSide: "left"},
    {x: 420.0, y: -60.0, v_target: 30.0, turn: "T9/T10", turnZh: "T9-T10 短过渡", sector: 2, gear: 2, kerbSide: "right"},
    {x: 395.0, y: -95.0, v_target: 40.0, turn: "T10", turnZh: "T10 左弯入弯", sector: 2, gear: 3, kerbSide: "right"},
    {x: 420.0, y: -130.0, v_target: 48.0, turn: "T10", turnZh: "T10 左弯出弯开油 (175 km/h)", sector: 2, gear: 3, kerbSide: "left"},
    {x: 480.0, y: -140.0, v_target: 65.0, turn: "Straight", turnZh: "中间大直道", sector: 2, gear: 5},
    {x: 570.0, y: -140.0, v_target: 75.0, turn: "Straight", turnZh: "中间大直道 (270 km/h)", sector: 2, gear: 6, brakingBoard: 150},

    // T11 - T12 - T13 (Chicane to Parabolic Sweeper)
    {x: 670.0, y: -140.0, v_target: 65.0, turn: "T11-Entry", turnZh: "S2 终点 / T11 减速弯入弯 (100m)", sector: 2, gear: 4, brakingBoard: 100},
    {x: 755.0, y: -130.0, v_target: 35.0, turn: "T11", turnZh: "T11 紧凑左弯 (88 km/h)", sector: 3, gear: 2, kerbSide: "left", brakingBoard: 50},
    {x: 785.0, y: -95.0, v_target: 25.0, turn: "T11", turnZh: "T11 弯心", sector: 3, gear: 2, kerbSide: "left"},
    {x: 780.0, y: -60.0, v_target: 35.0, turn: "T12", turnZh: "T12 快速右转折 (165 km/h)", sector: 3, gear: 3, kerbSide: "right"},
    {x: 810.0, y: -40.0, v_target: 46.0, turn: "T12", turnZh: "T12 弯心", sector: 3, gear: 3, kerbSide: "right"},
    {x: 860.0, y: -40.0, v_target: 55.0, turn: "T13", turnZh: "T13 极速抛物线入弯", sector: 3, gear: 4, kerbSide: "left"},
    {x: 915.0, y: -75.0, v_target: 60.0, turn: "T13", turnZh: "T13 高速倾斜大圆弧", sector: 3, gear: 4, kerbSide: "right", runoff: "asphalt_stripes"},
    {x: 935.0, y: -145.0, v_target: 65.0, turn: "T13", turnZh: "T13 抛物线中段全油门", sector: 3, gear: 5, kerbSide: "right", runoff: "asphalt_stripes"},
    {x: 910.0, y: -220.0, v_target: 68.0, turn: "T13", turnZh: "T13 大圆弧出弯蓄力", sector: 3, gear: 5, kerbSide: "right"},
    {x: 840.0, y: -275.0, v_target: 69.0, turn: "T13", turnZh: "T13 出弯 (250 km/h)", sector: 3, gear: 5, kerbSide: "left"},
    {x: 740.0, y: -295.0, v_target: 75.0, turn: "T13", turnZh: "后大直道起跑点", sector: 3, gear: 6, isDRS: true},

    // Back Straight (1.17km Flat Out, Speed 326+ km/h, DRS Zone 2)
    {x: 580.0, y: -295.0, v_target: 82.0, turn: "Back Straight", turnZh: "1.17km 超长后直道 · DRS 2 区", sector: 3, gear: 6, isDRS: true},
    {x: 380.0, y: -295.0, v_target: 88.0, turn: "Back Straight", turnZh: "后大直道 (280 km/h)", sector: 3, gear: 6, isDRS: true},
    {x: 180.0, y: -295.0, v_target: 90.0, turn: "Back Straight", turnZh: "后大直道 (310 km/h)", sector: 3, gear: 6, isDRS: true},
    {x: -30.0, y: -295.0, v_target: 90.5, turn: "Back Straight", turnZh: "后直道 Speed Trap 测速点 (326 km/h)", sector: 3, gear: 6, isDRS: true, brakingBoard: 150},
    {x: -240.0, y: -295.0, v_target: 85.0, turn: "T14-Entry", turnZh: "T14 极限制动 200m 牌", sector: 3, gear: 6, brakingBoard: 150},
    {x: -430.0, y: -295.0, v_target: 60.0, turn: "T14-Entry", turnZh: "T14 重刹区 100m 牌 (326→85 km/h)", sector: 3, gear: 4, brakingBoard: 100},
    {x: -550.0, y: -295.0, v_target: 35.0, turn: "T14", turnZh: "T14 50m 入弯点", sector: 3, gear: 2, kerbSide: "right", brakingBoard: 50},

    // T14 Hairpin (180 deg Extreme Left Hairpin)
    {x: -605.0, y: -280.0, v_target: 25.0, turn: "T14", turnZh: "T14 极限制动发卡入弯", sector: 3, gear: 2, kerbSide: "right"},
    {x: -625.0, y: -245.0, v_target: 24.0, turn: "T14", turnZh: "T14 发卡弯心 (85 km/h)", sector: 3, gear: 2, kerbSide: "left", runoff: "gravel"},
    {x: -600.0, y: -210.0, v_target: 26.0, turn: "T14", turnZh: "T14 发卡出弯", sector: 3, gear: 2, kerbSide: "left"},
    {x: -540.0, y: -200.0, v_target: 45.0, turn: "T14", turnZh: "T14 出弯全油门加速", sector: 3, gear: 3, kerbSide: "right"},

    // T15 - T16 (Final Corners back to Start/Finish)
    {x: -420.0, y: -200.0, v_target: 65.0, turn: "T15", turnZh: "T15 连续加速微弯", sector: 3, gear: 4},
    {x: -290.0, y: -195.0, v_target: 69.0, turn: "T15", turnZh: "T15 冲刺 (250 km/h)", sector: 3, gear: 5, brakingBoard: 100},
    {x: -150.0, y: -190.0, v_target: 55.0, turn: "T16-Entry", turnZh: "T16 进弯前制动区", sector: 3, gear: 4, brakingBoard: 50},
    {x: -75.0, y: -175.0, v_target: 46.0, turn: "T16", turnZh: "T16 90°左弯入弯点", sector: 3, gear: 3, kerbSide: "right"},
    {x: -45.0, y: -130.0, v_target: 46.0, turn: "T16", turnZh: "T16 90°左弯弯心 (165 km/h)", sector: 3, gear: 3, kerbSide: "left", runoff: "gravel"},
    {x: -25.0, y: -70.0, v_target: 55.0, turn: "T16", turnZh: "T16 出弯冲刺进入主直道", sector: 3, gear: 4, kerbSide: "right", isDRS: true}
  ];
  return new CircuitPath(wp, mu, aggressiveness);
}

/* ───────────────────────────────────────────────────────────────────────────
   P2（2026-10-31）：15-DOF 车辆物理与自动驾驶内核（UniversalAutoPilot /
   WHEEL_IDX / applyWallCollision / stageRoadIso / VehicleDynamics15DOF）
   已整体移至 `js/10b-vehicle-core.js`，并在本文件之前加载。
   本文件自此只负责舞台层：场景编排、渲染、HUD、事件与遥测面板。
   ─────────────────────────────────────────────────────────────────────────── */


function paintStageError(canvasId, tag, err){
  try {
    const cv = document.getElementById(canvasId);
    if(!cv) return;
    const ctx = cv.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if(cv.width !== cv.clientWidth * dpr || cv.height !== cv.clientHeight * dpr){
      cv.width = Math.max(1, cv.clientWidth * dpr);
      cv.height = Math.max(1, cv.clientHeight * dpr);
    }
    const w = cv.width / dpr, h = cv.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0b0f16"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#f85149";
    ctx.font = "700 15px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillText("⚠ " + tag, 24, 34);
    ctx.fillStyle = "#c9d1d9";
    ctx.font = "12px ui-monospace, Menlo, Consolas, monospace";
    const msg = String((err && err.message) || err || "unknown");
    const lines = String(msg).match(/.{1,72}/g) || [msg];
    lines.slice(0, 8).forEach((ln, i) => ctx.fillText(ln, 24, 62 + i * 18));
    if(err && err.stack){
      const at = String(err.stack).split("\n").filter(l => /\bat\b/.test(l)).slice(0, 4);
      ctx.fillStyle = "#8b949e";
      at.forEach((ln, i) => ctx.fillText(String(ln).trim().slice(0, 90), 24, 62 + (lines.length + 1) * 18 + i * 18));
    }
  } catch(_e){ }
}


/* =====================================================================
   STAGE SHARED: Camera Projection, Mesh Sync & Fallback Car Helpers
   ===================================================================== */
const STAGE_SHARED = {
  /** Compute orbit-adjusted camera offset from config + { az, elv, distFactor }. */
  computeOrbitOffset(camCfg, camOrbit) {
    const distFactor = (camOrbit && camOrbit.distFactor) || 1.0;
    let dx = camCfg.dx * distFactor;
    let dy = camCfg.dy * distFactor;
    let dz = camCfg.dz * distFactor;
    const az = (camOrbit && camOrbit.az) || 0;
    const elv = (camOrbit && camOrbit.elv) || 0;
    if (az !== 0 || elv !== 0) {
      const rH = Math.hypot(dx, dy);
      const angH = Math.atan2(dx, dy) + az;
      dx = Math.sin(angH) * rH;
      dy = Math.cos(angH) * rH;
      dz = dz + Math.tan(elv) * rH;
    }
    return { dx, dy, dz };
  },

  /** Bind mouse drag orbit (az/elv), wheel zoom (distFactor) & dblclick reset to a stage canvas. */
  bindOrbitCamera(cv, getOrbit, setOrbit, isActiveFn) {
    if (!cv || typeof window === "undefined") return;
    cv.style.cursor = "grab";
    let dragging = false, lx = 0, ly = 0;
    cv.addEventListener("mousedown", (e) => {
      if (isActiveFn && !isActiveFn()) return;
      dragging = true;
      lx = e.clientX; ly = e.clientY;
      cv.style.cursor = "grabbing";
    });
    window.addEventListener("mouseup", () => {
      if (!dragging) return;
      dragging = false;
      cv.style.cursor = "grab";
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragging || (isActiveFn && !isActiveFn())) return;
      const cur = (typeof getOrbit === "function" ? getOrbit() : null) || { az: 0, elv: 0, distFactor: 1.0 };
      const next = {
        az: (cur.az || 0) + (e.clientX - lx) * 0.008,
        elv: Math.max(-0.25, Math.min(0.85, (cur.elv || 0) + (e.clientY - ly) * 0.006)),
        distFactor: cur.distFactor || 1.0
      };
      lx = e.clientX; ly = e.clientY;
      if (typeof setOrbit === "function") setOrbit(next);
    });
    cv.addEventListener("wheel", (e) => {
      if (isActiveFn && !isActiveFn()) return;
      e.preventDefault();
      const cur = (typeof getOrbit === "function" ? getOrbit() : null) || { az: 0, elv: 0, distFactor: 1.0 };
      const next = Object.assign({}, cur, {
        distFactor: Math.max(0.45, Math.min(2.8, (cur.distFactor || 1.0) * (1 + Math.sign(e.deltaY) * 0.08)))
      });
      if (typeof setOrbit === "function") setOrbit(next);
    }, { passive: false });
    cv.addEventListener("dblclick", () => {
      if (isActiveFn && !isActiveFn()) return;
      if (typeof setOrbit === "function") setOrbit({ az: 0, elv: 0, distFactor: 1.0 });
    });
  },

  /**
   * Build orthonormal camera basis and fast perspective projector.
   * Returns [sx, sy, zc] (or null behind clipNear), plus basis vectors & matrix coeffs.
   */
  createProjector(eye, lookTarget, upRef, w, h, fovDist, clipNear, basis) {
    const up0 = upRef || [0, 0, 1];
    const fwUn = [lookTarget[0] - eye[0], lookTarget[1] - eye[1], lookTarget[2] - eye[2]];
    const lFw = Math.hypot(fwUn[0], fwUn[1], fwUn[2]) || 1;
    const fw = [fwUn[0] / lFw, fwUn[1] / lFw, fwUn[2] / lFw];

    let rtUn = [
      fw[1] * up0[2] - fw[2] * up0[1],
      fw[2] * up0[0] - fw[0] * up0[2],
      fw[0] * up0[1] - fw[1] * up0[0]
    ];
    if (Math.hypot(rtUn[0], rtUn[1], rtUn[2]) < 1e-4) rtUn = [1, 0, 0];
    const lRt = Math.hypot(rtUn[0], rtUn[1], rtUn[2]) || 1;
    const rt = [rtUn[0] / lRt, rtUn[1] / lRt, rtUn[2] / lRt];

    const up = [
      rt[1] * fw[2] - rt[2] * fw[1],
      rt[2] * fw[0] - rt[0] * fw[2],
      rt[0] * fw[1] - rt[1] * fw[0]
    ];

    const halfW = w / 2, halfH = h / 2;
    const near = clipNear || 50;
    let m11, m12, m13, m21, m22, m23, m31, m32, m33;
    if (basis) {
      const t = basis.t, u = basis.u, n = basis.n;
      m11 = rt[0] * t[0] + rt[1] * t[1] + rt[2] * t[2];
      m12 = rt[0] * u[0] + rt[1] * u[1] + rt[2] * u[2];
      m13 = rt[0] * n[0] + rt[1] * n[1] + rt[2] * n[2];
      m21 = up[0] * t[0] + up[1] * t[1] + up[2] * t[2];
      m22 = up[0] * u[0] + up[1] * u[1] + up[2] * u[2];
      m23 = up[0] * n[0] + up[1] * n[1] + up[2] * n[2];
      m31 = fw[0] * t[0] + fw[1] * t[1] + fw[2] * t[2];
      m32 = fw[0] * u[0] + fw[1] * u[1] + fw[2] * u[2];
      m33 = fw[0] * n[0] + fw[1] * n[1] + fw[2] * n[2];
    } else {
      m11 = rt[0]; m12 = rt[1]; m13 = rt[2];
      m21 = up[0]; m22 = up[1]; m23 = up[2];
      m31 = fw[0]; m32 = fw[1]; m33 = fw[2];
    }
    const v0x = -(rt[0] * eye[0] + rt[1] * eye[1] + rt[2] * eye[2]);
    const v0y = -(up[0] * eye[0] + up[1] * eye[1] + up[2] * eye[2]);
    const v0z = -(fw[0] * eye[0] + fw[1] * eye[1] + fw[2] * eye[2]);

    const projFast = (x, y, z) => {
      const zc = m31 * x + m32 * y + m33 * z + v0z;
      if (zc < near) return null;
      const f = fovDist / zc;
      return [
        halfW + (m11 * x + m12 * y + m13 * z + v0x) * f,
        halfH - (m21 * x + m22 * y + m23 * z + v0y) * f,
        zc
      ];
    };
    return { fw, rt, up, fovDist, halfW, halfH, m11, m12, m13, v0x, m21, m22, m23, v0y, m31, m32, m33, v0z, projFast };
  },

  /** Compute ZYX (Yaw-Pitch-Roll) 3x3 body rotation matrix [R11..R33]. */
  computeRotationMatrix(st) {
    const cP = Math.cos(st && st.theta ? st.theta : 0), sP = Math.sin(st && st.theta ? st.theta : 0);
    const cR = Math.cos(st && st.phi ? st.phi : 0),     sR = Math.sin(st && st.phi ? st.phi : 0);
    const cY = Math.cos(st && st.psi ? st.psi : 0),     sY = Math.sin(st && st.psi ? st.psi : 0);
    return [
      cY * cR - sY * sP * sR, -sY * cP, cY * sR + sY * sP * cR,
      sY * cR + cY * sP * sR,  cY * cP, sY * sR - cY * sP * cR,
      -cP * sR,                sP,      cP * cR
    ];
  },

  /** Compute ground-contact Z offset in mm for WebGL / 3D wireframe placement. */
  getCarBaseZ(st) {
    const tireR = (typeof S !== "undefined" && S && S.front && S.front.tire && S.front.tire.R) ? S.front.tire.R : 330;
    const wcZ = (typeof S !== "undefined" && S && S.front && S.front.hp && S.front.hp.WC) ? S.front.hp.WC[2] : 300;
    return ((st && st.Z) ? st.Z : 0) * 1000 + (tireR - wcZ);
  },

  /** Sync 4-corner multibody suspension kinematics and steering visuals with 15-DOF telemetry. */
  syncVehicleMesh(tel, steerDeg, opts) {
    if (typeof S === "undefined" || typeof SIM === "undefined") return;
    const o = opts || {};
    const tgtS = o.targetS || S;
    const isFormula = (tgtS.vehicleType || S.vehicleType) === "formula";
    let rackDisplacement;
    if (typeof o.rackScale === "number") {
      rackDisplacement = (steerDeg || 0) * o.rackScale;
    } else {
      const rackRatio = isFormula ? -0.55 : -1.5;
      const rackMax = isFormula ? 18 : 38;
      rackDisplacement = Math.max(-rackMax, Math.min(rackMax, (steerDeg || 0) * rackRatio));
    }
    const preset = (typeof VEHICLE_PRESETS !== "undefined" && VEHICLE_PRESETS[tgtS.vehicleType || S.vehicleType]) || {};
    const limF = o.limF || SIM.limF || preset.limF || [-60, 65];
    const limR = o.limR || SIM.limR || preset.limR || [-60, 65];
    const tr = (tel && tel.tr) || { FL: 0, FR: 0, RL: 0, RR: 0 };
    const clamp = (v, lim) => o.clampTravel === false ? v : Math.max(lim[0], Math.min(lim[1], v));
    const trFR = clamp((tr.FR || 0) * 1000, limF);
    const trRR = clamp((tr.RR || 0) * 1000, limR);
    const trFL = clamp((tr.FL || 0) * 1000, limF);
    const trRL = clamp((tr.RL || 0) * 1000, limR);
    const z0F = (SIM.FR && SIM.FR.n && SIM.FR.idx) ? SIM.FR.n[SIM.FR.idx.WC].p0[2] : ((S.front && S.front.hp && S.front.hp.WC) ? S.front.hp.WC[2] : 250);
    const z0R = (SIM.RR && SIM.RR.n && SIM.RR.idx) ? SIM.RR.n[SIM.RR.idx.WC].p0[2] : ((S.rear && S.rear.hp && S.rear.hp.WC) ? S.rear.hp.WC[2] : 250);
    if (typeof driveTo === "function") {
      if (SIM.FR) driveTo(SIM.FR, z0F + trFR, rackDisplacement, "front");
      if (SIM.RR) driveTo(SIM.RR, z0R + trRR, 0, "rear");
      if (o.alwaysMirror || (tgtS.show && tgtS.show.mirror) || (S.show && S.show.mirror)) {
        if (SIM.FL) driveTo(SIM.FL, z0F + trFL, -rackDisplacement, "front");
        if (SIM.RL) driveTo(SIM.RL, z0R + trRL, 0, "rear");
      }
    }
    const swAng = (steerDeg || 0) * (typeof o.swScale === "number" ? o.swScale : (isFormula ? 6.5 : 8.5));
    S.rack = rackDisplacement;
    S.swAngle = swAng;
    tgtS.rack = rackDisplacement;
    tgtS.swAngle = swAng;
  },

  /** Integrate 4-wheel spin angles (rad) with fixed max dt clamp for clean visual rotation. */
  integrateTireSpin(st, dt, fallbackR) {
    const last = window._tireSpinAngles || { FL: 0, FR: 0, RL: 0, RR: 0 };
    const sDt = Math.max(0, Math.min(0.033, dt));
    const omDef = (st && st.u ? st.u : 0) / (fallbackR || 0.255);
    const om = (st && st.omega) || null;
    window._tireSpinAngles = {
      FL: last.FL + (om && isFinite(om.FL) ? om.FL : omDef) * sDt,
      FR: last.FR + (om && isFinite(om.FR) ? om.FR : omDef) * sDt,
      RL: last.RL + (om && isFinite(om.RL) ? om.RL : omDef) * sDt,
      RR: last.RR + (om && isFinite(om.RR) ? om.RR : omDef) * sDt
    };
  },

  /** Render fallback 2D wireframe/polygon car when WebGL renderer is inactive (F-34). */
  drawCarFallback(ctx, sc, R, carPos, projFast, opts) {
    if (!sc || !sc.length) return;
    const cfg = opts || {};
    const defCol = cfg.defaultColor || "#58a6ff";
    const [R11, R12, R13, R21, R22, R23, R31, R32, R33] = R;
    const [cx, cy, cz] = carPos;
    const projBody = (lx, ly, lz) => projFast(
      R11 * lx + R12 * ly + R13 * lz + cx,
      R21 * lx + R22 * ly + R23 * lz + cy,
      R31 * lx + R32 * ly + R33 * lz + cz
    );
    try {
      for (let i = 0; i < sc.length; i++) {
        const o = sc[i];
        if (!o) continue;
        if (o.k === "l") {
          if (!o.a || !o.b) continue;
          const A = projBody(o.a[0], o.a[1], o.a[2]);
          const B = projBody(o.b[0], o.b[1], o.b[2]);
          if (!A || !B) continue;
          ctx.beginPath();
          if (o.d && o.d.length) ctx.setLineDash(o.d); else ctx.setLineDash([]);
          ctx.strokeStyle = o.c || defCol;
          ctx.lineWidth = o.w || 1.2;
          if (o.al !== undefined) ctx.globalAlpha = o.al;
          ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]);
          ctx.stroke();
          ctx.globalAlpha = 1;
        } else if (o.k === "p") {
          if (!o.pts || o.pts.length < 2) continue;
          ctx.beginPath();
          if (o.d && o.d.length) ctx.setLineDash(o.d); else ctx.setLineDash([]);
          let started = false;
          for (let j = 0; j < o.pts.length; j++) {
            const Q = projBody(o.pts[j][0], o.pts[j][1], o.pts[j][2]);
            if (!Q) { started = false; continue; }
            if (!started) { ctx.moveTo(Q[0], Q[1]); started = true; }
            else ctx.lineTo(Q[0], Q[1]);
          }
          if (o.f) { ctx.fillStyle = o.f; ctx.fill(); }
          ctx.strokeStyle = o.c || defCol;
          ctx.lineWidth = o.w || 1.2;
          ctx.stroke();
        } else if (o.k === "n") {
          if (!o.p) continue;
          const A = projBody(o.p[0], o.p[1], o.p[2]);
          if (!A) continue;
          ctx.beginPath();
          ctx.arc(A[0], A[1], 2.5, 0, Math.PI * 2);
          ctx.fillStyle = cfg.useFixColor ? (o.fix ? "#e0a040" : "#fff") : (o.c || defCol);
          ctx.fill();
          if (cfg.useFixColor) {
            ctx.strokeStyle = "#000"; ctx.lineWidth = 0.8; ctx.stroke();
          }
        }
      }
      ctx.setLineDash([]);
    } catch (e) {
      if (cfg.logTag) console.error(cfg.logTag, e);
    }
  },

  /** Bind mouse orbit drag + wheel zoom to a stage canvas. */
  bindStageCanvasInput(canvasId, stageObj, opts) {
    const cv = document.getElementById(canvasId);
    if (!cv) return null;
    const o = opts || {};
    const azSens = o.azSens || 0.008;
    const elvSens = o.elvSens || 0.006;
    const elvMin = o.elvMin !== undefined ? o.elvMin : -0.35;
    const elvMax = o.elvMax !== undefined ? o.elvMax : 1.2;
    const minDist = o.minDist !== undefined ? o.minDist : 0.3;
    const maxDist = o.maxDist !== undefined ? o.maxDist : 3.5;
    let drag = null;
    cv.addEventListener("mousedown", (e) => {
      drag = { x0: e.clientX, y0: e.clientY, az0: stageObj.camOrbit.az, elv0: stageObj.camOrbit.elv };
    });
    window.addEventListener("mousemove", (e) => {
      if (!drag || !stageObj.active) return;
      stageObj.camOrbit.az = drag.az0 - (e.clientX - drag.x0) * azSens;
      stageObj.camOrbit.elv = Math.max(elvMin, Math.min(elvMax, drag.elv0 - (e.clientY - drag.y0) * elvSens));
    });
    window.addEventListener("mouseup", () => { drag = null; });
    cv.addEventListener("wheel", (e) => {
      if (!stageObj.active) return;
      e.preventDefault();
      const mult = e.deltaY > 0 ? (o.zoomOut || 1.1) : (o.zoomIn || 0.9);
      stageObj.camOrbit.distFactor = Math.max(minDist, Math.min(maxDist, stageObj.camOrbit.distFactor * mult));
    }, { passive: false });
    return cv;
  }
};
window.STAGE_SHARED = STAGE_SHARED;
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ buildShanghaiCircuit, paintStageError, STAGE_SHARED });
