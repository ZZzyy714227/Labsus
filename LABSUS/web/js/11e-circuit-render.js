function renderCircuitScene(st, tel, ctrl) {
  if (!st || !isFinite(st.X) || !isFinite(st.Y) || !isFinite(st.psi)) return;
  const cv = document.getElementById("circuitCanvas");
  if(!cv) return;
  const ctx = cv.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if(cv.width !== cv.clientWidth * dpr || cv.height !== cv.clientHeight * dpr){
    cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
  }
  const w = cv.width / dpr, h = cv.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Atmospheric Sky & Dynamic Lighting
  const lightMode = CIRCUIT_STAGE.lightingMode || "day";
  const lightCfg = CIRCUIT_LIGHTING[lightMode] || CIRCUIT_LIGHTING.day;
  const isScenery = (CIRCUIT_STAGE.showScenery !== false);

  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  for (const stop of lightCfg.skyStops) {
    skyGrad.addColorStop(stop.p, stop.c);
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);
  
  const carX_mm = st.X * 1000;
  const carY_mm = st.Y * 1000;
  const carYaw = st.psi;
  
  const isFormulaCam = (typeof S !== "undefined" && S && S.vehicleType === "formula");
  const CIRCUIT_CAMS = {
    behind:  isFormulaCam
      ? { dx: 0, dy: -5600, dz: 1580, lookDx: 0, lookDy: 2400, lookDz: 340, fov: 0.95 }
      : { dx: 0, dy: -8500, dz: 3600, lookDx: 0, lookDy: 2500, lookDz: 350, fov: 0.95 },
    cockpit: { dx: 0, dy: 100, dz: 900, lookDx: 0, lookDy: 16000, lookDz: 800, fov: 0.58 },
    nose:    { dx: 0, dy: 2400, dz: 650, lookDx: 0, lookDy: 14000, lookDz: 100, fov: 0.70 },
    wheel:   { dx: 1750, dy: 1350, dz: 650, lookDx: 0, lookDy: 600, lookDz: 250, fov: 0.85 },
    rear:    { dx: 0, dy: -1200, dz: 1200, lookDx: 0, lookDy: -16000, lookDz: 300, fov: 0.80 },
    heli:    { dx: -16000, dy: -22000, dz: 18000, lookDx: 0, lookDy: 2000, lookDz: 300, fov: 0.95 },
    tv:      { dx: -24000, dy: 16000, dz: 5500, lookDx: 0, lookDy: 0, lookDz: 500, fov: 0.95 },
    blimp:   { dx: 0, dy: -100, dz: 32000, lookDx: 0, lookDy: 0, lookDz: 0, fov: 0.95 }
  };
  const path = CIRCUIT_STAGE.path;
  const camCfg = CIRCUIT_CAMS[CIRCUIT_STAGE.camMode] || CIRCUIT_CAMS.behind;
  const { dx: cam_dx, dy: cam_dy, dz: cam_dz } = STAGE_SHARED.computeOrbitOffset(camCfg, CIRCUIT_STAGE.camOrbit);
  const distFactor = CIRCUIT_STAGE.camOrbit.distFactor;

  const cY = Math.cos(carYaw), sY = Math.sin(carYaw);
  let E_x, E_y, E_z, look_x, look_y, look_z;

  if(CIRCUIT_STAGE.camMode === 'tv') {
    // Dynamic Roadside TV Broadcast Camera
    const tvLookahead = 30.0;
    const tvPt = path ? path.getLookahead(st.X + (-sY) * tvLookahead, st.Y + (cY) * tvLookahead, 10.0) : null;
    if (tvPt) {
      E_x = (tvPt.x * 1000) + tvPt.nx * 22000;
      E_y = (tvPt.y * 1000) + tvPt.ny * 22000;
      E_z = 6000;
    } else {
      E_x = carX_mm - 20000;
      E_y = carY_mm + 16000;
      E_z = 5500;
    }
    look_x = carX_mm;
    look_y = carY_mm;
    look_z = Math.max(100, (st.Z || 0) * 1000 + 400);
  } else if(CIRCUIT_STAGE.camMode === 'blimp') {
    E_x = carX_mm;
    E_y = carY_mm;
    E_z = (camCfg.dz || 32000) * distFactor;
    look_x = carX_mm;
    look_y = carY_mm + 100;
    look_z = 0;
  } else {
    // Attached vehicle frame rotated by car yaw
    E_x = carX_mm + (-sY * cam_dy + cY * cam_dx);
    E_y = carY_mm + ( cY * cam_dy + sY * cam_dx);
    E_z = Math.max(150, (st.Z || 0) * 1000 + cam_dz);
    const lDx = camCfg.lookDx || 0;
    const lDy = camCfg.lookDy || 0;
    const lDz = camCfg.lookDz || 350;
    look_x = carX_mm + (-sY * lDy + cY * lDx);
    look_y = carY_mm + ( cY * lDy + sY * lDx);
    look_z = (st.Z || 0) * 1000 + lDz;
  }

  const fovDist = Math.max(w, h) * (camCfg.fov || 0.95);
  const { fw, rt, up, projFast } = STAGE_SHARED.createProjector(
    [E_x, E_y, E_z], [look_x, look_y, look_z], [0, 0, 1], w, h, fovDist, 50
  );

  // 1. Draw 3D Continuous Asphalt Surface, Kerbs & Walls (Sorted Back-to-Front via Painter's Algorithm)
  if (path && path.pts) {
    const hw = 4900; // G21 窄道：4.9m 沥青半宽（原 7.0m 缩短 30%，路肩 1.35m 保留）
    const N = path.pts.length;
    
    // Collect visible track segments and compute distance to camera
    const segs = [];
    for (let i = 0; i < N; i++) {
      const p1 = path.pts[i];
      const p2 = path.pts[(i + 1) % N];
      
      const p1x_mm = p1.x * 1000, p1y_mm = p1.y * 1000;
      const p2x_mm = p2.x * 1000, p2y_mm = p2.y * 1000;
      const midX = (p1x_mm + p2x_mm) * 0.5;
      const midY = (p1y_mm + p2y_mm) * 0.5;
      
      const dx = midX - E_x, dy = midY - E_y;
      const distSq = dx * dx + dy * dy;
      if (distSq > 400000**2) continue; // 400m view distance
      
      // Cull segments strictly behind the camera
      const dotFw = fw[0] * dx + fw[1] * dy;
      if (dotFw < -20000) continue;
      
      segs.push({
        i, p1, p2, p1x_mm, p1y_mm, p2x_mm, p2y_mm,
        distToCam: Math.sqrt(distSq) / 1000
      });
    }
    
    // Crucial: Sort segments from FARTHEST to CLOSEST (Painter's Algorithm)
    segs.sort((a, b) => b.distToCam - a.distToCam);

    // Render 3D Circuit Landmarks (Main Grandstand, Lotus Canopy, Pit Building & Timing Tower, Back Straight Bridge)
    if (isScenery) {
      renderCircuitLandmarks(ctx, projFast, E_x, E_y, lightCfg, lightMode);
    }
    
    for (const seg of segs) {
      const { i, p1, p2, p1x_mm, p1y_mm, p2x_mm, p2y_mm, distToCam } = seg;
      
      const pl1 = projFast(p1x_mm - p1.nx * hw, p1y_mm - p1.ny * hw, 0);
      const pr1 = projFast(p1x_mm + p1.nx * hw, p1y_mm + p1.ny * hw, 0);
      const pr2 = projFast(p2x_mm + p2.nx * hw, p2y_mm + p2.ny * hw, 0);
      const pl2 = projFast(p2x_mm - p2.nx * hw, p2y_mm - p2.ny * hw, 0);
      
      if (!pl1 || !pr1 || !pr2 || !pl2) continue;

      let vergeW_L = 18000, vergeW_R = 18000;
      const isGravel = (p1.runoff === "gravel");
      const isStripes = (p1.runoff === "asphalt_stripes");
      const kSide = p1.kerbSide || ((p1.curvature || 0) > 0 ? "right" : "left");
      
      if (isGravel) {
        if (kSide === "left") vergeW_L = 28000; else vergeW_R = 28000;
      } else if (isStripes) {
        if (kSide === "left") vergeW_L = 22000; else vergeW_R = 22000;
      }

      // 1. Verges (草坪修剪条纹 / 砂石避险区 / 彩色减速带)
      if (isScenery) {
        const pl_out1 = projFast(p1x_mm - p1.nx * (hw + vergeW_L), p1y_mm - p1.ny * (hw + vergeW_L), 0);
        const pl_out2 = projFast(p2x_mm - p2.nx * (hw + vergeW_L), p2y_mm - p2.ny * (hw + vergeW_L), 0);
        const pr_out1 = projFast(p1x_mm + p1.nx * (hw + vergeW_R), p1y_mm + p1.ny * (hw + vergeW_R), 0);
        const pr_out2 = projFast(p2x_mm + p2.nx * (hw + vergeW_R), p2y_mm + p2.ny * (hw + vergeW_R), 0);

        if (pl_out1 && pl_out2) {
          ctx.beginPath();
          ctx.moveTo(pl1[0], pl1[1]); ctx.lineTo(pl_out1[0], pl_out1[1]);
          ctx.lineTo(pl_out2[0], pl_out2[1]); ctx.lineTo(pl2[0], pl2[1]);
          ctx.closePath();
          if (isGravel && kSide === "left") {
            ctx.fillStyle = (i % 2 === 0) ? lightCfg.gravel : lightCfg.gravelDark;
          } else if (isStripes && kSide === "left") {
            ctx.fillStyle = (Math.floor(i / 3) % 2 === 0) ? "#2563eb" : "#dc2626";
          } else {
            ctx.fillStyle = (Math.floor(i / 6) % 2 === 0) ? lightCfg.grassLight : lightCfg.grassDark;
          }
          ctx.fill();
        }

        if (pr_out1 && pr_out2) {
          ctx.beginPath();
          ctx.moveTo(pr1[0], pr1[1]); ctx.lineTo(pr_out1[0], pr_out1[1]);
          ctx.lineTo(pr_out2[0], pr_out2[1]); ctx.lineTo(pr2[0], pr2[1]);
          ctx.closePath();
          if (isGravel && kSide === "right") {
            ctx.fillStyle = (i % 2 === 0) ? lightCfg.gravel : lightCfg.gravelDark;
          } else if (isStripes && kSide === "right") {
            ctx.fillStyle = (Math.floor(i / 3) % 2 === 0) ? "#2563eb" : "#dc2626";
          } else {
            ctx.fillStyle = (Math.floor(i / 6) % 2 === 0) ? lightCfg.grassLight : lightCfg.grassDark;
          }
          ctx.fill();
        }
      }

      // 2. Clean Asphalt Ribbon with Sunlight Shading
      const tLen = Math.hypot(p2x_mm - p1x_mm, p2y_mm - p1y_mm) || 1;
      const tx = (p2x_mm - p1x_mm) / tLen, ty = (p2y_mm - p1y_mm) / tLen;
      const sunAlign = Math.abs(tx * lightCfg.sunDir[0] + ty * lightCfg.sunDir[1]);

      ctx.beginPath();
      ctx.moveTo(pl1[0], pl1[1]); ctx.lineTo(pr1[0], pr1[1]);
      ctx.lineTo(pr2[0], pr2[1]); ctx.lineTo(pl2[0], pl2[1]);
      ctx.closePath();
      ctx.fillStyle = (sunAlign > 0.45 && lightMode !== "night") ? lightCfg.asphaltSun : lightCfg.asphalt;
      ctx.fill();
      
      // Dynamic Rubber Skid Mark Grooves on racing line
      const rk1_l = projFast(p1x_mm - p1.nx * 1800, p1y_mm - p1.ny * 1800, 2);
      const rk2_l = projFast(p2x_mm - p2.nx * 1800, p2y_mm - p2.ny * 1800, 2);
      const rk1_r = projFast(p1x_mm + p1.nx * 1800, p1y_mm + p1.ny * 1800, 2);
      const rk2_r = projFast(p2x_mm + p2.nx * 1800, p2y_mm + p2.ny * 1800, 2);
      if(rk1_l && rk2_l) {
        ctx.beginPath(); ctx.moveTo(rk1_l[0], rk1_l[1]); ctx.lineTo(rk2_l[0], rk2_l[1]);
        ctx.strokeStyle = "rgba(0, 0, 0, 0.42)"; ctx.lineWidth = 3.5; ctx.stroke();
      }
      if(rk1_r && rk2_r) {
        ctx.beginPath(); ctx.moveTo(rk1_r[0], rk1_r[1]); ctx.lineTo(rk2_r[0], rk2_r[1]);
        ctx.strokeStyle = "rgba(0, 0, 0, 0.42)"; ctx.lineWidth = 3.5; ctx.stroke();
      }
      
      // 3D Physical Bevel Kerbs (38mm elevation with alternating FIA Red/White tiles)
      const hasKerb = p1.kerbSide || (Math.abs(p1.curvature || 0) > 0.006);
      if (hasKerb) {
        const kerbCol = (i % 6 < 3) ? "#e11d48" : "#f8fafc";
        const kw = 1350; // 1.35m kerb width
        const kh = 38;   // 38mm bevel elevation
        
        if (kSide === "left" || kSide === "both") {
          const kl1_in = projFast(p1x_mm - p1.nx * hw, p1y_mm - p1.ny * hw, 0);
          const kl1_out = projFast(p1x_mm - p1.nx * (hw + kw), p1y_mm - p1.ny * (hw + kw), kh);
          const kl2_out = projFast(p2x_mm - p2.nx * (hw + kw), p2y_mm - p2.ny * (hw + kw), kh);
          const kl2_in = projFast(p2x_mm - p2.nx * hw, p2y_mm - p2.ny * hw, 0);
          if(kl1_in && kl1_out && kl2_out && kl2_in) {
            ctx.beginPath();
            ctx.moveTo(kl1_in[0], kl1_in[1]); ctx.lineTo(kl1_out[0], kl1_out[1]);
            ctx.lineTo(kl2_out[0], kl2_out[1]); ctx.lineTo(kl2_in[0], kl2_in[1]);
            ctx.closePath();
            ctx.fillStyle = kerbCol; ctx.fill();
            ctx.strokeStyle = "rgba(0, 0, 0, 0.15)"; ctx.lineWidth = 1; ctx.stroke();
          }
        }
        if (kSide === "right" || kSide === "both") {
          const kr1_in = projFast(p1x_mm + p1.nx * hw, p1y_mm + p1.ny * hw, 0);
          const kr1_out = projFast(p1x_mm + p1.nx * (hw + kw), p1y_mm + p1.ny * (hw + kw), kh);
          const kr2_out = projFast(p2x_mm + p2.nx * (hw + kw), p2y_mm + p2.ny * (hw + kw), kh);
          const kr2_in = projFast(p2x_mm + p2.nx * hw, p2y_mm + p2.ny * hw, 0);
          if(kr1_in && kr1_out && kr2_out && kr2_in) {
            ctx.beginPath();
            ctx.moveTo(kr1_in[0], kr1_in[1]); ctx.lineTo(kr1_out[0], kr1_out[1]);
            ctx.lineTo(kr2_out[0], kr2_out[1]); ctx.lineTo(kr2_in[0], kr2_in[1]);
            ctx.closePath();
            ctx.fillStyle = kerbCol; ctx.fill();
            ctx.strokeStyle = "rgba(0, 0, 0, 0.15)"; ctx.lineWidth = 1; ctx.stroke();
          }
        }
      }
      
      // Outer Track Asphalt Clean Border Lines
      ctx.beginPath();
      ctx.moveTo(pl1[0], pl1[1]); ctx.lineTo(pl2[0], pl2[1]);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)"; ctx.lineWidth = 2.0; ctx.stroke();
      
      ctx.beginPath();
      ctx.moveTo(pr1[0], pr1[1]); ctx.lineTo(pr2[0], pr2[1]);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)"; ctx.lineWidth = 2.0; ctx.stroke();
      
      // Center White Dashed Guide
      if(i % 6 < 3) {
        const pc1 = projFast(p1x_mm, p1y_mm, 2);
        const pc2 = projFast(p2x_mm, p2y_mm, 2);
        if(pc1 && pc2) {
          ctx.beginPath(); ctx.moveTo(pc1[0], pc1[1]); ctx.lineTo(pc2[0], pc2[1]);
          ctx.strokeStyle = "rgba(255,255,255,0.40)"; ctx.lineWidth = 2.5; ctx.stroke();
        }
      }

      // 3. Double-Corrugated Armco Guardrails (防撞金属钢护栏)
      if (isScenery && distToCam < 260) {
        const railZ = 850;
        const rl_top1 = projFast(p1x_mm - p1.nx * (hw + vergeW_L), p1y_mm - p1.ny * (hw + vergeW_L), railZ);
        const rl_bot1 = projFast(p1x_mm - p1.nx * (hw + vergeW_L), p1y_mm - p1.ny * (hw + vergeW_L), 250);
        const rl_top2 = projFast(p2x_mm - p2.nx * (hw + vergeW_L), p2y_mm - p2.ny * (hw + vergeW_L), railZ);
        const rl_bot2 = projFast(p2x_mm - p2.nx * (hw + vergeW_L), p2y_mm - p2.ny * (hw + vergeW_L), 250);
        if (rl_top1 && rl_bot1 && rl_top2 && rl_bot2) {
          ctx.beginPath();
          ctx.moveTo(rl_bot1[0], rl_bot1[1]); ctx.lineTo(rl_top1[0], rl_top1[1]);
          ctx.lineTo(rl_top2[0], rl_top2[1]); ctx.lineTo(rl_bot2[0], rl_bot2[1]);
          ctx.closePath();
          ctx.fillStyle = lightCfg.guardrail; ctx.fill();
          ctx.strokeStyle = lightCfg.guardrailShade; ctx.lineWidth = 1; ctx.stroke();
        }

        const rr_top1 = projFast(p1x_mm + p1.nx * (hw + vergeW_R), p1y_mm + p1.ny * (hw + vergeW_R), railZ);
        const rr_bot1 = projFast(p1x_mm + p1.nx * (hw + vergeW_R), p1y_mm + p1.ny * (hw + vergeW_R), 250);
        const rr_top2 = projFast(p2x_mm + p2.nx * (hw + vergeW_R), p2y_mm + p2.ny * (hw + vergeW_R), railZ);
        const rr_bot2 = projFast(p2x_mm + p2.nx * (hw + vergeW_R), p2y_mm + p2.ny * (hw + vergeW_R), 250);
        if (rr_top1 && rr_bot1 && rr_top2 && rr_bot2) {
          ctx.beginPath();
          ctx.moveTo(rr_bot1[0], rr_bot1[1]); ctx.lineTo(rr_top1[0], rr_top1[1]);
          ctx.lineTo(rr_top2[0], rr_top2[1]); ctx.lineTo(rr_bot2[0], rr_bot2[1]);
          ctx.closePath();
          ctx.fillStyle = lightCfg.guardrail; ctx.fill();
          ctx.strokeStyle = lightCfg.guardrailShade; ctx.lineWidth = 1; ctx.stroke();
        }
      }

      // 4. Trackside Sponsor Billboards (FIA 赞助商长板广告牌)
      if (isScenery && (i % 12 === 0) && distToCam < 200) {
        const sponsors = [
          { name: "PIRELLI", bg: "#dc2626", fg: "#facc15" },
          { name: "ROLEX", bg: "#064e3b", fg: "#f59e0b" },
          { name: "Mobil 1", bg: "#ffffff", fg: "#dc2626" },
          { name: "SHELL", bg: "#facc15", fg: "#dc2626" },
          { name: "PETRONAS", bg: "#0d9488", fg: "#ffffff" },
          { name: "DHL", bg: "#eab308", fg: "#dc2626" }
        ];
        const sp = sponsors[Math.floor(i / 12) % sponsors.length];
        const sideSign = (i % 24 === 0) ? -1 : 1;
        const sideW = (sideSign < 0) ? vergeW_L : vergeW_R;
        const bPos_x = p1x_mm + sideSign * p1.nx * (hw + sideW + 600);
        const bPos_y = p1y_mm + sideSign * p1.ny * (hw + sideW + 600);
        
        const bP1_x = bPos_x - tx * 4500, bP1_y = bPos_y - ty * 4500;
        const bP2_x = bPos_x + tx * 4500, bP2_y = bPos_y + ty * 4500;
        
        const b_b1 = projFast(bP1_x, bP1_y, 400);
        const b_t1 = projFast(bP1_x, bP1_y, 1800);
        const b_t2 = projFast(bP2_x, bP2_y, 1800);
        const b_b2 = projFast(bP2_x, bP2_y, 400);
        
        if (b_b1 && b_t1 && b_t2 && b_b2) {
          const post1_b = projFast(bP1_x + tx * 1500, bP1_y + ty * 1500, 0);
          const post1_t = projFast(bP1_x + tx * 1500, bP1_y + ty * 1500, 1600);
          const post2_b = projFast(bP2_x - tx * 1500, bP2_y - ty * 1500, 0);
          const post2_t = projFast(bP2_x - tx * 1500, bP2_y - ty * 1500, 1600);
          if (post1_b && post1_t) {
            ctx.beginPath(); ctx.moveTo(post1_b[0], post1_b[1]); ctx.lineTo(post1_t[0], post1_t[1]);
            ctx.strokeStyle = "#475569"; ctx.lineWidth = 2.5; ctx.stroke();
          }
          if (post2_b && post2_t) {
            ctx.beginPath(); ctx.moveTo(post2_b[0], post2_b[1]); ctx.lineTo(post2_t[0], post2_t[1]);
            ctx.strokeStyle = "#475569"; ctx.lineWidth = 2.5; ctx.stroke();
          }

          ctx.beginPath();
          ctx.moveTo(b_b1[0], b_b1[1]); ctx.lineTo(b_t1[0], b_t1[1]);
          ctx.lineTo(b_t2[0], b_t2[1]); ctx.lineTo(b_b2[0], b_b2[1]);
          ctx.closePath();
          ctx.fillStyle = sp.bg; ctx.fill();
          ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 1.2; ctx.stroke();

          const bMid = [(b_t1[0] + b_t2[0] + b_b1[0] + b_b2[0]) * 0.25, (b_t1[1] + b_t2[1] + b_b1[1] + b_b2[1]) * 0.25];
          const bAng = Math.atan2(b_t2[1] - b_t1[1], b_t2[0] - b_t1[0]);
          const fontSize = Math.max(7, Math.min(18, 140 / (distToCam + 15)));

          ctx.save();
          ctx.translate(bMid[0], bMid[1]);
          ctx.rotate(bAng);
          ctx.fillStyle = sp.fg;
          ctx.font = `900 ${Math.round(fontSize)}px "Arial Black", sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(sp.name, 0, 0);
          ctx.restore();
        }
      }

      // 5. 3D Trees & Foliage (防护林)
      if (isScenery && (i % 8 === 0) && distToCam < 320) {
        const tSide = (i % 16 === 0) ? -1 : 1;
        const tOffset = (tSide < 0 ? vergeW_L : vergeW_R) + 5000 + ((i * 1337) % 14000);
        const tx_pos = p1x_mm + tSide * p1.nx * (hw + tOffset);
        const ty_pos = p1y_mm + tSide * p1.ny * (hw + tOffset);
        const treeH = 7500 + ((i * 7919) % 3500);

        const pTrunkBase = projFast(tx_pos, ty_pos, 0);
        const pTrunkTop = projFast(tx_pos, ty_pos, treeH * 0.35);
        const pTier1 = projFast(tx_pos, ty_pos, treeH * 0.60);
        const pTier2 = projFast(tx_pos, ty_pos, treeH * 0.85);
        const pApex = projFast(tx_pos, ty_pos, treeH);

        if (pTrunkBase && pApex) {
          if (lightMode !== "night") {
            const sLen = lightCfg.shadowLen;
            const sDx = -lightCfg.sunDir[0] * treeH * sLen;
            const sDy = -lightCfg.sunDir[1] * treeH * sLen;
            const pShadTip = projFast(tx_pos + sDx, ty_pos + sDy, 0);
            if (pShadTip) {
              ctx.beginPath();
              ctx.moveTo(pTrunkBase[0] - 4, pTrunkBase[1]); ctx.lineTo(pShadTip[0], pShadTip[1]);
              ctx.lineTo(pTrunkBase[0] + 4, pTrunkBase[1]); ctx.closePath();
              ctx.fillStyle = lightCfg.shadowCol; ctx.fill();
            }
          }

          ctx.beginPath();
          ctx.moveTo(pTrunkBase[0], pTrunkBase[1]);
          ctx.lineTo(pTrunkTop ? pTrunkTop[0] : pApex[0], pTrunkTop ? pTrunkTop[1] : pApex[1]);
          ctx.strokeStyle = "#452b1e";
          ctx.lineWidth = Math.max(1.5, Math.min(6, 4000 / distToCam));
          ctx.stroke();

          const crownR1 = Math.max(3, Math.min(22, 14000 / distToCam));
          const crownR2 = crownR1 * 0.75;
          const crownR3 = crownR1 * 0.50;

          if (pTier1) {
            ctx.beginPath(); ctx.arc(pTier1[0], pTier1[1], crownR1, 0, 2*Math.PI);
            ctx.fillStyle = lightCfg.treeLeaves3; ctx.fill();
          }
          if (pTier2) {
            ctx.beginPath(); ctx.arc(pTier2[0], pTier2[1], crownR2, 0, 2*Math.PI);
            ctx.fillStyle = lightCfg.treeLeaves2; ctx.fill();
          }
          ctx.beginPath(); ctx.arc(pApex[0], pApex[1], crownR3, 0, 2*Math.PI);
          ctx.fillStyle = lightCfg.treeLeaves1; ctx.fill();
        }
      }

      // 6. Night Mode Floodlight Towers & Ground Illumination
      if (lightMode === "night" && (i % 20 === 0) && distToCam < 250) {
        const mastX = p1x_mm - p1.nx * (hw + vergeW_L + 2000);
        const mastY = p1y_mm - p1.ny * (hw + vergeW_L + 2000);
        const mastBase = projFast(mastX, mastY, 0);
        const mastTop = projFast(mastX, mastY, 14000);
        if (mastBase && mastTop) {
          ctx.beginPath(); ctx.moveTo(mastBase[0], mastBase[1]); ctx.lineTo(mastTop[0], mastTop[1]);
          ctx.strokeStyle = "#475569"; ctx.lineWidth = 3; ctx.stroke();

          ctx.beginPath(); ctx.arc(mastTop[0], mastTop[1], 5, 0, 2*Math.PI);
          ctx.fillStyle = "#fef08a"; ctx.fill();

          const pPool = projFast(p1x_mm, p1y_mm, 2);
          if (pPool) {
            const poolR = Math.max(8, Math.min(60, 22000 / distToCam));
            const poolGrad = ctx.createRadialGradient(pPool[0], pPool[1], 0, pPool[0], pPool[1], poolR);
            poolGrad.addColorStop(0, "rgba(254, 240, 138, 0.28)");
            poolGrad.addColorStop(1, "rgba(254, 240, 138, 0.0)");
            ctx.beginPath(); ctx.arc(pPool[0], pPool[1], poolR, 0, 2*Math.PI);
            ctx.fillStyle = poolGrad; ctx.fill();
          }
        }
      }
      
      // 3D Braking Distance Boards (150m, 100m, 50m) - Clean white boards with distance culling
      if (p1.brakingBoard && distToCam < 160) {
        const alpha = Math.max(0, Math.min(1, (160 - distToCam) / 60));
        const bpx = p1x_mm + p1.nx * (hw + 3200);
        const bpy = p1y_mm + p1.ny * (hw + 3200);
        const b_base = projFast(bpx, bpy, 0);
        const b_top = projFast(bpx, bpy, 2300);
        if(b_base && b_top) {
          const bScale = Math.max(0.6, Math.min(1.25, 75 / (distToCam + 25)));
          const bw = 32 * bScale, bh = 20 * bScale;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.moveTo(b_base[0], b_base[1]); ctx.lineTo(b_top[0], b_top[1]);
          ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 3 * bScale; ctx.stroke();
          
          ctx.fillStyle = "#ffffff";
          if (ctx.roundRect) ctx.roundRect(b_top[0] - bw/2, b_top[1] - bh/2, bw, bh, 3 * bScale);
          else ctx.fillRect(b_top[0] - bw/2, b_top[1] - bh/2, bw, bh);
          ctx.fill();
          ctx.strokeStyle = "#111827"; ctx.lineWidth = 1.5 * bScale; ctx.stroke();
          
          ctx.fillStyle = "#111827";
          ctx.font = `bold ${Math.round(11 * bScale)}px monospace`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(p1.brakingBoard, b_top[0], b_top[1]);
          ctx.restore();
        }
      }
    }
    
    // Start / Finish Line Checkered Grid & 3D Overhead Gantry
    const pStart = path.pts[0];
    if(pStart) {
      const gantryH = 6500; // 6.5m overhead gantry
      const ps_l = projFast(pStart.x * 1000 - pStart.nx * hw, pStart.y * 1000 - pStart.ny * hw, 0);
      const ps_r = projFast(pStart.x * 1000 + pStart.nx * hw, pStart.y * 1000 + pStart.ny * hw, 0);
      const ps_lt = projFast(pStart.x * 1000 - pStart.nx * (hw + 1500), pStart.y * 1000 - pStart.ny * (hw + 1500), gantryH);
      const ps_rt = projFast(pStart.x * 1000 + pStart.nx * (hw + 1500), pStart.y * 1000 + pStart.ny * (hw + 1500), gantryH);
      
      if(ps_l && ps_r) {
        ctx.beginPath();
        ctx.moveTo(ps_l[0], ps_l[1]); ctx.lineTo(ps_r[0], ps_r[1]);
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 8; ctx.stroke();
      }
      if(ps_lt && ps_rt && ps_l && ps_r) {
        ctx.beginPath();
        ctx.moveTo(ps_l[0], ps_l[1]); ctx.lineTo(ps_lt[0], ps_lt[1]);
        ctx.lineTo(ps_rt[0], ps_rt[1]); ctx.lineTo(ps_r[0], ps_r[1]);
        ctx.strokeStyle = "rgba(78, 161, 211, 0.85)"; ctx.lineWidth = 4; ctx.stroke();
        
        // Start Lights on Gantry
        const pMid = projFast(pStart.x * 1000, pStart.y * 1000, gantryH - 600);
        if(pMid) {
          ctx.beginPath(); ctx.arc(pMid[0], pMid[1], 7, 0, 2*Math.PI);
          ctx.fillStyle = "#ef4444"; ctx.fill(); ctx.stroke();
        }
      }
    }
  }

  // 2. Soft Contact Ground Shadow under the car
  const shadowW = Math.max(1200, (S.front.tire.R || 300) * 3);
  const shadowL = (S.wb || 2600) + 800;
  const sOffX = (lightMode !== "night") ? -lightCfg.sunDir[0] * 350 * lightCfg.shadowLen : 0;
  const sOffY = (lightMode !== "night") ? -lightCfg.sunDir[1] * 350 * lightCfg.shadowLen : 0;
  const projShad = (lx, ly) => {
    const rx = cY * lx - sY * ly + carX_mm + sOffX;
    const ry = sY * lx + cY * ly + carY_mm + sOffY;
    return projFast(rx, ry, 2);
  };
  const s1 = projShad(-shadowW/2, -shadowL/2);
  const s2 = projShad(shadowW/2, -shadowL/2);
  const s3 = projShad(shadowW/2, shadowL/2);
  const s4 = projShad(-shadowW/2, shadowL/2);
  if(s1 && s2 && s3 && s4){
    ctx.beginPath();
    ctx.moveTo(s1[0], s1[1]); ctx.lineTo(s2[0], s2[1]); ctx.lineTo(s3[0], s3[1]); ctx.lineTo(s4[0], s4[1]);
    ctx.closePath();
    ctx.fillStyle = lightCfg.shadowCol;
    ctx.fill();
  }

  // Night Mode Dual Vehicle Headlight Projectors
  if (lightMode === "night") {
    const fwHead_x = -sY, fwHead_y = cY;
    const rtHead_x = cY, rtHead_y = sY;
    const hBeamL1 = projFast(carX_mm - rtHead_x * 700, carY_mm - rtHead_y * 700, 300);
    const hBeamR1 = projFast(carX_mm + rtHead_x * 700, carY_mm + rtHead_y * 700, 300);
    const hBeamL2 = projFast(carX_mm + fwHead_x * 55000 - rtHead_x * 9000, carY_mm + fwHead_y * 55000 - rtHead_y * 9000, 10);
    const hBeamR2 = projFast(carX_mm + fwHead_x * 55000 + rtHead_x * 9000, carY_mm + fwHead_y * 55000 + rtHead_y * 9000, 10);
    if (hBeamL1 && hBeamR1 && hBeamL2 && hBeamR2) {
      ctx.beginPath();
      ctx.moveTo(hBeamL1[0], hBeamL1[1]); ctx.lineTo(hBeamR1[0], hBeamR1[1]);
      ctx.lineTo(hBeamR2[0], hBeamR2[1]); ctx.lineTo(hBeamL2[0], hBeamL2[1]);
      ctx.closePath();
      const hGrad = ctx.createLinearGradient(hBeamL1[0], hBeamL1[1], hBeamL2[0], hBeamL2[1]);
      hGrad.addColorStop(0, "rgba(254, 240, 138, 0.45)");
      hGrad.addColorStop(0.35, "rgba(254, 240, 138, 0.22)");
      hGrad.addColorStop(1, "rgba(254, 240, 138, 0.0)");
      ctx.fillStyle = hGrad;
      ctx.fill();
    }
  }

  // 3. Draw 3D Vehicle Multibody Chassis & Suspension
  const cx = carX_mm, cy = carY_mm;
  const cz = STAGE_SHARED.getCarBaseZ(st);
  const rotM = STAGE_SHARED.computeRotationMatrix(st);

  const glRendered = (typeof CAR3D_GL !== "undefined" && CAR3D_GL.isActiveForStage()) && CAR3D_GL.renderStageCar(ctx, {
    w, h, dpr,
    eye: [E_x, E_y, E_z],
    rt, up, fw,
    fovDist,
    carPos: [cx, cy, cz],
    R: rotM,
    yaw: carYaw,
    groundZ: 2,
    sunDir: lightCfg.sunDir,
    lightMode,
    shadowAlpha: lightMode === "night" ? 0.30 : 0.48,
    hideDriver: CIRCUIT_STAGE.camMode === "cockpit",
    drs: !!(ctrl && (ctrl.drs || (ctrl.target && ctrl.target.isDRS))),
    brakeIntensity: ctrl ? ctrl.brake : 0,
    telemetry: tel || null
  });

  if (!glRendered) {
    STAGE_SHARED.drawCarFallback(ctx, CIRCUIT_STAGE.cachedScene, rotM, [cx, cy, cz], projFast, {
      defaultColor: "#58a6ff"
    });
  }

  // 4. Draw Official FIA Shanghai International Circuit Telemetry Mini-Map
  if (path && path.pts) {
    const mmW = 290, mmH = 225;
    const mmPad = 18;
    const mx = w - mmW - mmPad, my = h - mmH - mmPad;
    
    // Luxury Glassmorphic Map Card
    ctx.save();
    ctx.fillStyle = "rgba(10, 15, 26, 0.88)";
    ctx.strokeStyle = "rgba(56, 139, 253, 0.35)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(mx, my, mmW, mmH, 12);
    else ctx.rect(mx, my, mmW, mmH);
    ctx.fill(); ctx.stroke();
    
    // Header title with sleek sector pill
    ctx.fillStyle = "#58a6ff";
    ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("📍 上海国际赛车场 (SIC 5.45km)", mx + 14, my + 20);
    
    // Track bounds calculation
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for(let pt of path.pts) {
      if(pt.x < minX) minX = pt.x; if(pt.x > maxX) maxX = pt.x;
      if(pt.y < minY) minY = pt.y; if(pt.y > maxY) maxY = pt.y;
    }
    const tW = Math.max(1, maxX - minX), tH = Math.max(1, maxY - minY);
    const scale = (Math.min(mmW, mmH) - 64) / Math.max(tW, tH);
    const cX = minX + tW/2, cY = minY + tH/2;
    
    const trX = (x) => mx + mmW/2 + (x - cX) * scale;
    const trY = (y) => my + mmH/2 + 10 - (y - cY) * scale; // Y is flipped in canvas
    
    // Draw Glowing Track Shadow / Underglow
    for(let i = 0; i < path.pts.length; i++) {
      const p1 = path.pts[i];
      const p2 = path.pts[(i + 1) % path.pts.length];
      ctx.beginPath();
      ctx.moveTo(trX(p1.x), trY(p1.y));
      ctx.lineTo(trX(p2.x), trY(p2.y));
      ctx.strokeStyle = (p1.sector === 1) ? "rgba(0, 242, 254, 0.25)" : (p1.sector === 2) ? "rgba(255, 183, 3, 0.25)" : "rgba(188, 140, 255, 0.25)";
      ctx.lineWidth = 6.0;
      ctx.stroke();
    }

    // Draw Crisp Sector Segments
    for(let i = 0; i < path.pts.length; i++) {
      const p1 = path.pts[i];
      const p2 = path.pts[(i + 1) % path.pts.length];
      ctx.beginPath();
      ctx.moveTo(trX(p1.x), trY(p1.y));
      ctx.lineTo(trX(p2.x), trY(p2.y));
      ctx.strokeStyle = (p1.sector === 1) ? "#00f2fe" : (p1.sector === 2) ? "#ffb703" : "#c084fc";
      ctx.lineWidth = (p1.isDRS) ? 3.8 : 2.6;
      ctx.stroke();
    }
    
    // Draw 16 Official Turn Markers (T1 ~ T16) on Mini-Map with Smart Non-Overlapping Offsets
    const turnAnchors = [
      {no:"1", x:235, y:580, ox: 10, oy: -10},
      {no:"2", x:360, y:545, ox: 12, oy: -5},
      {no:"3", x:185, y:440, ox: -12, oy: 8},
      {no:"4", x:285, y:370, ox: 0, oy: -12},
      {no:"5", x:500, y:380, ox: 0, oy: -12},
      {no:"6", x:815, y:205, ox: 14, oy: 0},
      {no:"7", x:545, y:280, ox: 0, oy: 12},
      {no:"8", x:430, y:155, ox: -14, oy: 0},
      {no:"9", x:465, y:-30, ox: 12, oy: 0},
      {no:"10", x:420, y:-130, ox: -12, oy: 0},
      {no:"11", x:785, y:-95, ox: 12, oy: 0},
      {no:"12", x:810, y:-40, ox: 12, oy: -8},
      {no:"13", x:935, y:-145, ox: 14, oy: 0},
      {no:"14", x:-625, y:-245, ox: -14, oy: 0},
      {no:"15", x:-420, y:-200, ox: 0, oy: 12},
      {no:"16", x:-45, y:-130, ox: -12, oy: 0}
    ];
    for(let ta of turnAnchors) {
      const px = trX(ta.x) + (ta.ox || 0), py = trY(ta.y) + (ta.oy || 0);
      ctx.beginPath();
      ctx.arc(px, py, 6.5, 0, 2*Math.PI);
      ctx.fillStyle = "rgba(13, 20, 36, 0.95)"; ctx.fill();
      ctx.strokeStyle = "rgba(56, 139, 253, 0.75)"; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = "#e6edf3";
      ctx.font = "bold 8.5px -apple-system, BlinkMacSystemFont, monospace";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(ta.no, px, py);
    }
    
    // Draw Start/Finish Flag & Indicator
    const pStart = path.pts[0];
    if(pStart) {
      const sx = trX(pStart.x), sy = trY(pStart.y);
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5, 0, 2*Math.PI);
      ctx.fillStyle = "#ef4444"; ctx.fill();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.2; ctx.stroke();
    }
    
    // Draw Live Car Position & Heading Cone with Glowing Pulse
    const carPx = trX(carX_mm / 1000);
    const carPy = trY(carY_mm / 1000);
    
    // Car Pulse Ring
    ctx.beginPath();
    ctx.arc(carPx, carPy, 8, 0, 2*Math.PI);
    ctx.strokeStyle = "rgba(16, 185, 129, 0.5)"; ctx.lineWidth = 2; ctx.stroke();
    
    ctx.save();
    ctx.translate(carPx, carPy);
    ctx.rotate(-carYaw + Math.PI); // canvas heading rotation
    ctx.beginPath();
    ctx.moveTo(0, 9); ctx.lineTo(-6, -7); ctx.lineTo(0, -4); ctx.lineTo(6, -7);
    ctx.closePath();
    ctx.fillStyle = "#10b981"; ctx.fill();
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
    
    ctx.restore();
  }

  // 5. Draw Respawn Insurance Banner
  if (CIRCUIT_STAGE.respawnNoticeTime && performance.now() < CIRCUIT_STAGE.respawnNoticeTime) {
    ctx.save();
    const bannerW = 430, bannerH = 36;
    const bx = (w - bannerW) / 2, by = 22;
    ctx.fillStyle = "rgba(239, 68, 68, 0.90)";
    ctx.beginPath();
    ctx.roundRect(bx, by, bannerW, bannerH, 8);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 13px 'Segoe UI', -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("⚠️ 触发赛道脱轨保护 · 已自动重置至前序安全路点继续仿真", w / 2, by + bannerH / 2);
    ctx.restore();
  }
}

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ renderCircuitScene });
