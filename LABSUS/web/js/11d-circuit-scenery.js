/* =====================================================================
   CIRCUIT LIGHTING PRESETS & 3D REALISTIC SCENERY ENGINE
   ===================================================================== */
const CIRCUIT_LIGHTING = {
  day: {
    sunDir: [0.45, 0.35, 0.82],
    skyStops: [
      { p: 0.00, c: "#1d4ed8" }, // Deep azure blue
      { p: 0.32, c: "#3b82f6" }, // Clear sky blue
      { p: 0.60, c: "#60a5fa" }, // Soft cyan
      { p: 0.82, c: "#bfdbfe" }, // Horizon haze
      { p: 1.00, c: "#1f4a38" }  // Distant lush green horizon rim
    ],
    groundBase: "#143323",
    grassLight: "#2d6a4f",
    grassDark: "#1b4332",
    gravel: "#a37b51",
    gravelDark: "#855f36",
    asphalt: "#181f28",
    asphaltSun: "#2c3644",
    asphaltGlint: 0.35,
    guardrail: "#cbd5e1",
    guardrailShade: "#64748b",
    shadowCol: "rgba(10, 25, 18, 0.45)",
    shadowLen: 0.65,
    treeLeaves1: "#15803d",
    treeLeaves2: "#166534",
    treeLeaves3: "#14532d",
    grandstandRoof: "#f8fafc",
    grandstandBase: "#334155"
  },
  sunset: {
    sunDir: [-0.75, 0.25, 0.28], // Low golden sunset
    skyStops: [
      { p: 0.00, c: "#1e1035" }, // Deep purple twilight
      { p: 0.30, c: "#581c87" }, // Violet
      { p: 0.55, c: "#c2410c" }, // Crimson amber
      { p: 0.78, c: "#f97316" }, // Bright orange horizon
      { p: 1.00, c: "#fde047" }  // Golden glowing rim
    ],
    groundBase: "#2b2914",
    grassLight: "#3d421e",
    grassDark: "#2b3015",
    gravel: "#8c603b",
    gravelDark: "#6b4526",
    asphalt: "#1a1622",
    asphaltSun: "#382932",
    asphaltGlint: 0.65,
    guardrail: "#f1f5f9",
    guardrailShade: "#78716c",
    shadowCol: "rgba(25, 12, 35, 0.62)",
    shadowLen: 2.2,
    treeLeaves1: "#3f5e28",
    treeLeaves2: "#2d441c",
    treeLeaves3: "#1e2e13",
    grandstandRoof: "#ffedd5",
    grandstandBase: "#44343f"
  },
  night: {
    sunDir: [0, 0, 1.0], // Moonlight
    skyStops: [
      { p: 0.00, c: "#020617" }, // Pitch midnight black
      { p: 0.45, c: "#0b1222" }, // Navy blue
      { p: 0.70, c: "#111827" }, // Dark slate
      { p: 1.00, c: "#09121a" }  // Distant illuminated horizon glow
    ],
    groundBase: "#07120c",
    grassLight: "#0c1f15",
    grassDark: "#07140d",
    gravel: "#3f3325",
    gravelDark: "#2a2218",
    asphalt: "#0f141c",
    asphaltSun: "#1a222e",
    asphaltGlint: 0.15,
    guardrail: "#475569",
    guardrailShade: "#1e293b",
    shadowCol: "rgba(0, 0, 0, 0.75)",
    shadowLen: 0.3,
    treeLeaves1: "#0b2e17",
    treeLeaves2: "#071e0f",
    treeLeaves3: "#041209",
    grandstandRoof: "#334155",
    grandstandBase: "#1e293b"
  }
};

function renderCircuitLandmarks(ctx, projFast, E_x, E_y, lightCfg, lightMode) {
  // 1. Main Grandstand & White Lotus Canopy (发车主看台与荷花飞翼顶棚)
  const distToMainStand = Math.hypot(E_x - 16000, E_y - 99000) / 1000;
  if (distToMainStand < 700) {
    const u = [0.316, 0.948];
    const n = [0.948, -0.316];
    const getSFPt = (s, offN, z) => [(s * u[0] + offN * n[0]) * 1000, (s * u[1] + offN * n[1]) * 1000, z];

    const tiers = [
      { z: 1500, off: -16 },
      { z: 6500, off: -23 },
      { z: 12500, off: -30 },
      { z: 18000, off: -38 }
    ];

    // Ground shadow of Main Grandstand
    if (lightMode !== "night") {
      const sLen = lightCfg.shadowLen;
      const shX = -lightCfg.sunDir[0] * 24000 * sLen;
      const shY = -lightCfg.sunDir[1] * 24000 * sLen;
      const b1 = getSFPt(-40, -16, 0), b2 = getSFPt(240, -16, 0);
      const b3 = getSFPt(240, -42, 0), b4 = getSFPt(-40, -42, 0);
      const sb1 = projFast(b1[0], b1[1], 0);
      const sb2 = projFast(b2[0], b2[1], 0);
      const st3 = projFast(b3[0] + shX, b3[1] + shY, 0);
      const st4 = projFast(b4[0] + shX, b4[1] + shY, 0);
      if (sb1 && sb2 && st3 && st4) {
        ctx.beginPath();
        ctx.moveTo(sb1[0], sb1[1]); ctx.lineTo(sb2[0], sb2[1]);
        ctx.lineTo(st3[0], st3[1]); ctx.lineTo(st4[0], st4[1]);
        ctx.closePath();
        ctx.fillStyle = lightCfg.shadowCol;
        ctx.fill();
      }
    }

    // Concrete stepped tiers & crowds
    for (let t = 0; t < tiers.length - 1; t++) {
      const t1 = tiers[t], t2 = tiers[t + 1];
      const pA1 = projFast(...getSFPt(-40, t1.off, t1.z));
      const pB1 = projFast(...getSFPt(240, t1.off, t1.z));
      const pB2 = projFast(...getSFPt(240, t2.off, t2.z));
      const pA2 = projFast(...getSFPt(-40, t2.off, t2.z));
      if (pA1 && pB1 && pB2 && pA2) {
        ctx.beginPath();
        ctx.moveTo(pA1[0], pA1[1]); ctx.lineTo(pB1[0], pB1[1]);
        ctx.lineTo(pB2[0], pB2[1]); ctx.lineTo(pA2[0], pA2[1]);
        ctx.closePath();
        const tierColors = ["#1e293b", "#334155", "#475569"];
        ctx.fillStyle = tierColors[t % tierColors.length];
        ctx.fill();
        ctx.strokeStyle = "rgba(0, 0, 0, 0.4)";
        ctx.lineWidth = 1;
        ctx.stroke();

        // Crowd dotting
        if (distToMainStand < 250) {
          ctx.beginPath();
          const nDots = 18;
          for (let d = 0; d < nDots; d++) {
            const frac = (d + 0.5) / nDots;
            const pt = [pA1[0] * (1 - frac) + pB1[0] * frac, pA1[1] * (1 - frac) + pB1[1] * frac - 2];
            ctx.arc(pt[0], pt[1], 1.5, 0, 2 * Math.PI);
          }
          ctx.fillStyle = (t % 2 === 0) ? "#ef4444" : "#3b82f6";
          ctx.fill();
        }
      }
    }

    // Iconic Cantilevered Lotus Canopy (荷花白张拉膜顶棚)
    const roofP1 = projFast(...getSFPt(-45, -12, 24000));
    const roofP2 = projFast(...getSFPt(245, -12, 24000));
    const roofP3 = projFast(...getSFPt(245, -45, 29000));
    const roofP4 = projFast(...getSFPt(-45, -45, 29000));
    if (roofP1 && roofP2 && roofP3 && roofP4) {
      ctx.beginPath();
      ctx.moveTo(roofP1[0], roofP1[1]); ctx.lineTo(roofP2[0], roofP2[1]);
      ctx.lineTo(roofP3[0], roofP3[1]); ctx.lineTo(roofP4[0], roofP4[1]);
      ctx.closePath();
      ctx.fillStyle = lightCfg.grandstandRoof;
      ctx.fill();
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2;
      ctx.stroke();

      for (let sPos = -30; sPos <= 230; sPos += 65) {
        const pylonBase = projFast(...getSFPt(sPos, -45, 0));
        const pylonTop = projFast(...getSFPt(sPos, -45, 34000));
        const roofEdge = projFast(...getSFPt(sPos, -12, 24000));
        if (pylonBase && pylonTop && roofEdge) {
          ctx.beginPath();
          ctx.moveTo(pylonBase[0], pylonBase[1]); ctx.lineTo(pylonTop[0], pylonTop[1]);
          ctx.strokeStyle = "#475569"; ctx.lineWidth = 3.5; ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(pylonTop[0], pylonTop[1]); ctx.lineTo(roofEdge[0], roofEdge[1]);
          ctx.strokeStyle = "rgba(255, 255, 255, 0.75)"; ctx.lineWidth = 1.5; ctx.stroke();
        }
      }
    }

    // 2. Pit Building Complex & FIA Timing Tower (发车直道右侧维修站大楼与计时塔)
    const pitP1 = projFast(...getSFPt(-20, 16, 0));
    const pitP2 = projFast(...getSFPt(220, 16, 0));
    const pitP1_t = projFast(...getSFPt(-20, 16, 9500));
    const pitP2_t = projFast(...getSFPt(220, 16, 9500));

    if (pitP1 && pitP2 && pitP1_t && pitP2_t) {
      ctx.beginPath();
      ctx.moveTo(pitP1[0], pitP1[1]); ctx.lineTo(pitP2[0], pitP2[1]);
      ctx.lineTo(pitP2_t[0], pitP2_t[1]); ctx.lineTo(pitP1_t[0], pitP1_t[1]);
      ctx.closePath();
      ctx.fillStyle = (lightMode === "night") ? "#111827" : "#e2e8f0";
      ctx.fill();
      ctx.strokeStyle = "#475569"; ctx.lineWidth = 1.5; ctx.stroke();

      if (distToMainStand < 350) {
        const nGarages = 16;
        for (let g = 0; g < nGarages; g++) {
          const frac1 = g / nGarages, frac2 = (g + 0.85) / nGarages;
          const g1 = [pitP1[0]*(1-frac1) + pitP2[0]*frac1, pitP1[1]*(1-frac1) + pitP2[1]*frac1];
          const g2 = [pitP1[0]*(1-frac2) + pitP2[0]*frac2, pitP1[1]*(1-frac2) + pitP2[1]*frac2];
          const gt1 = [pitP1_t[0]*(1-frac1) + pitP2_t[0]*frac1, pitP1_t[1]*(1-frac1) + pitP2_t[1]*frac1];
          ctx.beginPath();
          ctx.moveTo(g1[0], g1[1]); ctx.lineTo(g2[0], g2[1]);
          ctx.lineTo(gt1[0]*0.5 + g1[0]*0.5, gt1[1]*0.5 + g1[1]*0.5);
          ctx.fillStyle = "#1e293b"; ctx.fill();
        }
      }
    }

    // FIA Timing Tower (尖顶计时塔) at s = 200m
    const twBase = projFast(...getSFPt(200, 26, 0));
    const twTop = projFast(...getSFPt(200, 26, 24000));
    if (twBase && twTop) {
      ctx.beginPath();
      ctx.moveTo(twBase[0] - 5, twBase[1]); ctx.lineTo(twBase[0] + 5, twBase[1]);
      ctx.lineTo(twTop[0] + 2, twTop[1]); ctx.lineTo(twTop[0] - 2, twTop[1]);
      ctx.closePath();
      ctx.fillStyle = "#0f172a"; ctx.fill();
      ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.5; ctx.stroke();

      ctx.beginPath();
      ctx.arc(twTop[0], twTop[1], 4, 0, 2*Math.PI);
      ctx.fillStyle = "#ef4444"; ctx.fill();
    }
  }

  // 3. Back Straight Overhead Sponsor Bridge (1.17km 漫长后直道巨型跨线立交天桥)
  const distToBackBridge = Math.hypot(E_x - 180000, E_y - (-295000)) / 1000;
  if (distToBackBridge < 550) {
    const brX = 180000, brY = -295000;
    const pL_b = projFast(brX, brY + 8500, 0);
    const pL_t = projFast(brX, brY + 8500, 7500);
    const pR_b = projFast(brX, brY - 8500, 0);
    const pR_t = projFast(brX, brY - 8500, 7500);
    const pL_deck = projFast(brX, brY + 8500, 5600);
    const pR_deck = projFast(brX, brY - 8500, 5600);

    if (pL_b && pL_t && pR_b && pR_t && pL_deck && pR_deck) {
      ctx.beginPath();
      ctx.moveTo(pL_b[0] - 4, pL_b[1]); ctx.lineTo(pL_b[0] + 4, pL_b[1]);
      ctx.lineTo(pL_t[0] + 4, pL_t[1]); ctx.lineTo(pL_t[0] - 4, pL_t[1]);
      ctx.fillStyle = "#334155"; ctx.fill();

      ctx.beginPath();
      ctx.moveTo(pR_b[0] - 4, pR_b[1]); ctx.lineTo(pR_b[0] + 4, pR_b[1]);
      ctx.lineTo(pR_t[0] + 4, pR_t[1]); ctx.lineTo(pR_t[0] - 4, pR_t[1]);
      ctx.fillStyle = "#334155"; ctx.fill();

      ctx.beginPath();
      ctx.moveTo(pL_deck[0], pL_deck[1]); ctx.lineTo(pR_deck[0], pR_deck[1]);
      ctx.lineTo(pR_t[0], pR_t[1]); ctx.lineTo(pL_t[0], pL_t[1]);
      ctx.closePath();
      ctx.fillStyle = "#dc2626";
      ctx.fill();
      ctx.strokeStyle = "#facc15"; ctx.lineWidth = 2; ctx.stroke();

      const brMid = [(pL_deck[0] + pR_deck[0] + pL_t[0] + pR_t[0]) * 0.25, (pL_deck[1] + pR_deck[1] + pL_t[1] + pR_t[1]) * 0.25];
      const brScale = Math.max(8, Math.min(22, 180 / (distToBackBridge + 15)));
      ctx.fillStyle = "#facc15";
      ctx.font = `900 ${Math.round(brScale)}px "Arial Black", sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("PIRELLI", brMid[0], brMid[1]);
    }
  }

  // 4. T14 Heavy Braking Hairpin Grandstand (T14重刹发卡弯外侧巨型看台)
  const distToT14Stand = Math.hypot(E_x - (-620000), E_y - (-290000)) / 1000;
  if (distToT14Stand < 500) {
    const t14_c1 = projFast(-650000, -320000, 0);
    const t14_c2 = projFast(-580000, -320000, 0);
    const t14_c3 = projFast(-580000, -345000, 16000);
    const t14_c4 = projFast(-650000, -345000, 16000);
    if (t14_c1 && t14_c2 && t14_c3 && t14_c4) {
      ctx.beginPath();
      ctx.moveTo(t14_c1[0], t14_c1[1]); ctx.lineTo(t14_c2[0], t14_c2[1]);
      ctx.lineTo(t14_c3[0], t14_c3[1]); ctx.lineTo(t14_c4[0], t14_c4[1]);
      ctx.closePath();
      ctx.fillStyle = lightCfg.grandstandBase;
      ctx.fill();
      ctx.strokeStyle = "rgba(0, 0, 0, 0.35)"; ctx.lineWidth = 1.5; ctx.stroke();
    }
  }
}

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ CIRCUIT_LIGHTING, renderCircuitLandmarks });
