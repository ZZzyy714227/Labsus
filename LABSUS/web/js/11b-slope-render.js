/* =====================================================================
   SLOPE / PROVING GROUND 3D RENDERER
   ===================================================================== */
function renderSlopeScene(alpha, st){
  const cv = document.getElementById("slopeCanvas");
  if(!cv) return;
  const ctx = cv.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if(cv.width !== cv.clientWidth * dpr || cv.height !== cv.clientHeight * dpr){
    cv.width = cv.clientWidth * dpr;
    cv.height = cv.clientHeight * dpr;
  }
  const w = cv.width / dpr, h = cv.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Background Sky / Atmosphere Gradient
  const isUndulStage = (SLOPE_STAGE.scenario === "undulating_road");
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  if(isUndulStage){
    skyGrad.addColorStop(0, "#111827");    // Atmospheric twilight / natural outdoor sky
    skyGrad.addColorStop(0.48, "#1f2937"); // Soft horizon transition
    skyGrad.addColorStop(0.56, "#2e394b"); // Horizon haze
    skyGrad.addColorStop(1, "#18202c");    // Distant terrain base
  } else {
    skyGrad.addColorStop(0, "#070a10");
    skyGrad.addColorStop(0.55, "#0d1420");
    skyGrad.addColorStop(1, "#040608");
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Road Orientation vectors
  const cosA = Math.cos(alpha), sinA = Math.sin(alpha);
  const u_road = [0, cosA, sinA];    // Forward
  const n_road = [0, -sinA, cosA];   // Normal Up
  const t_road = [1, 0, 0];          // Right

  const camCfg = SLOPE_CAMS_CONFIG[SLOPE_STAGE.camMode] || SLOPE_CAMS_CONFIG.behind;
  const { dx: cam_dx, dy: cam_dy, dz: cam_dz } = STAGE_SHARED.computeOrbitOffset(camCfg, SLOPE_STAGE.camOrbit);

  const E = [
    cam_dx*t_road[0] + cam_dy*u_road[0] + cam_dz*n_road[0],
    cam_dx*t_road[1] + cam_dy*u_road[1] + cam_dz*n_road[1],
    cam_dx*t_road[2] + cam_dy*u_road[2] + cam_dz*n_road[2]
  ];

  const lookTarget = [
    camCfg.lookDy*u_road[0] + camCfg.lookDz*n_road[0],
    camCfg.lookDy*u_road[1] + camCfg.lookDz*n_road[1],
    camCfg.lookDy*u_road[2] + camCfg.lookDz*n_road[2]
  ];

  const fovDist = Math.min(w, h) * (camCfg.fov || 1.6);
  const { fw, halfW, m11, m12, m13, m21, m22, m23, m31, m32, m33, v0z, projFast } = STAGE_SHARED.createProjector(
    E, lookTarget, n_road, w, h, fovDist, 50, { t: t_road, u: u_road, n: n_road }
  );

  // 1. Draw 3D Dynamic Road
  const carY = (st && st.Y ? st.Y : 0); // in meters
  const carX = (st && st.X ? st.X : 0); // in meters
  const pathObj = window.straightTestPath;
  const isUndulating = (SLOPE_STAGE.scenario === "undulating_road" || (pathObj && pathObj.undulatingSections && pathObj.undulatingSections.length > 0));

  if (isUndulating && pathObj) {
    // 🌊 自然非铺装旷野 · 越野连续交错波浪起伏地表 (Universal Depth-Sorted Moguls Terrain)
    const xHalfW = 9600;  // 19.2m wide terrain
    // G28-fix 非均匀横向采样：左右反相过渡带仅 ±0.9m，旧均匀 1.2m 粗格把
    // 整段交叉轴结构抹进同一列；赛道区(|x|≤2.4m)用 0.4m 细格，外围 1.6m 粗格
    const xEdges = [];
    const pushEdgeBand = (a, b, step) => { for (let x = a; x <= b + 1e-6; x += step) xEdges.push(Math.round(x)); };
    pushEdgeBand(-xHalfW, -3200, 1600);
    pushEdgeBand(-2400, 2400, 400);
    pushEdgeBand(3200, xHalfW, 1600);
    const xCols = xEdges.length - 1;
    const yBack = -22000;  // 22m behind vehicle
    const yFront = 32000;  // 32m in front of vehicle
    const dyStep = 900;    // 0.9m steps（λ≥4m 时每波 ≥4.4 行，保证波峰波谷可见）

    const z_ground_car = (pathObj.getRoadElevation(carX, carY).z_road || 0);
    const slp_car = (typeof pathObj.getRoadSlope === "function") ? pathObj.getRoadSlope(carX, carY) : { slopeAngle: 0 };
    const alpha_car = slp_car.slopeAngle || 0;
    const cosA_c = Math.cos(alpha_car), sinA_c = Math.sin(alpha_car);

    // 1. Generate 2D Grid Vertices with 3D positions in vehicle coordinate frame
    const gridNodes = [];
    const nRows = Math.round((yFront - yBack) / dyStep);
    for (let r = 0; r <= nRows; r++) {
      const yRel = yBack + r * dyStep;
      const worldY = carY + yRel / 1000;
      const row = [];
      for (let c = 0; c <= xCols; c++) {
        const xRel = xEdges[c];
        const worldX = carX + xRel / 1000;
        const elevInfo = pathObj.getRoadElevation(worldX, worldY);
        const zWorld = (elevInfo.z_road || 0);
        const dZ_m = zWorld - z_ground_car;
        const dY_m = yRel / 1000;

        const y_veh_mm = (dY_m * cosA_c + dZ_m * sinA_c) * 1000;
        const z_veh_mm = (-dY_m * sinA_c + dZ_m * cosA_c) * 1000;

        // Camera space depth: zc = m31*x + m32*y + m33*z + v0z
        const zc = m31 * xRel + m32 * y_veh_mm + m33 * z_veh_mm + v0z;
        const p2d = projFast(xRel, y_veh_mm, z_veh_mm);
        row.push({ x: xRel, y: y_veh_mm, z: z_veh_mm, zc, p2d, zWorld });
      }
      gridNodes.push(row);
    }

    // 2. Build Terrain Quads & Depth Sort (Universal Painter's Algorithm)
    const terrainQuads = [];
    for (let r = 0; r < nRows; r++) {
      for (let c = 0; c < xCols; c++) {
        const nTL = gridNodes[r][c];
        const nTR = gridNodes[r][c + 1];
        const nBR = gridNodes[r + 1][c + 1];
        const nBL = gridNodes[r + 1][c];

        if (nTL.p2d && nTR.p2d && nBR.p2d && nBL.p2d) {
          const avgZc = (nTL.zc + nTR.zc + nBR.zc + nBL.zc) * 0.25;
          if (avgZc > 60) {
            // Normal vector & sunlight calculation
            const dz_y = (nBL.z - nTL.z) / dyStep;
            const dz_x = (nTR.z - nTL.z) / Math.max(1, nTR.x - nTL.x);
            // Sun vector: from front-right-above (0.35, -0.55, 0.75)
            const sunDot = (-dz_x * 0.35 - dz_y * (-0.55) + 0.75) / Math.hypot(dz_x, dz_y, 1.0);
            const diffuse = Math.max(0.25, Math.min(1.0, 0.55 + sunDot * 0.45));

            // Elevation highlight (peaks catch more sun)
            const avgZ = (nTL.zWorld + nTR.zWorld + nBR.zWorld + nBL.zWorld) * 0.25;
            // G28-fix：高光归一化尺度随实际浪幅自适应，避免旧固定 /0.16 夸张
            const elevRef = (pathObj.undulatingSections && pathObj.undulatingSections[0])
              ? Math.max(0.04, pathObj.undulatingSections[0].amp * 1.4) : 0.16;
            const elevNorm = Math.max(-1, Math.min(1, avgZ / elevRef));

            // Off-road slate / desert earth palette
            const rCol = Math.round(56 * diffuse + elevNorm * 16);
            const gCol = Math.round(66 * diffuse + elevNorm * 18);
            const bCol = Math.round(80 * diffuse + elevNorm * 22);

            terrainQuads.push({
              zc: avgZc,
              pts: [nTL.p2d, nTR.p2d, nBR.p2d, nBL.p2d],
              fill: `rgb(${rCol},${gCol},${bCol})`,
              stroke: `rgba(125, 155, 190, ${Math.max(0.08, Math.min(0.35, 12000 / avgZc)).toFixed(2)})`
            });
          }
        }
      }
    }

    // Sort from furthest to nearest
    terrainQuads.sort((a, b) => b.zc - a.zc);

    // Draw all visible quads
    for (let i = 0; i < terrainQuads.length; i++) {
      const q = terrainQuads[i];
      ctx.beginPath();
      ctx.moveTo(q.pts[0][0], q.pts[0][1]);
      ctx.lineTo(q.pts[1][0], q.pts[1][1]);
      ctx.lineTo(q.pts[2][0], q.pts[2][1]);
      ctx.lineTo(q.pts[3][0], q.pts[3][1]);
      ctx.closePath();
      ctx.fillStyle = q.fill;
      ctx.fill();
      ctx.strokeStyle = q.stroke;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  } else {
    // Normal flat road rendering
    const roadHalfW = 4400;
    const isFrontFacing = fw[1] < -0.1;
    const roadNearY = isFrontFacing ? 2000 : -15000;
    const roadFarY = isFrontFacing ? -60000 : 140000;
    const roadGridStep = 3000;
    const animOffset = (SLOPE_STAGE.distTraveled % roadGridStep);

    const pL_near = projFast(-roadHalfW, roadNearY, 0), pR_near = projFast(roadHalfW, roadNearY, 0);
    const pR_far  = projFast(roadHalfW, roadFarY, 0),  pL_far  = projFast(-roadHalfW, roadFarY, 0);

    if(pL_near && pR_near && pR_far && pL_far){
      ctx.beginPath();
      ctx.moveTo(pL_near[0], pL_near[1]); ctx.lineTo(pR_near[0], pR_near[1]);
      ctx.lineTo(pR_far[0], pR_far[1]); ctx.lineTo(pL_far[0], pL_far[1]);
      ctx.closePath();
      const roadGrad = ctx.createLinearGradient(halfW, h, halfW, 0);
      roadGrad.addColorStop(0, "#191f2a");
      roadGrad.addColorStop(0.6, "#121720");
      roadGrad.addColorStop(1, "#0a0e14");
      ctx.fillStyle = roadGrad;
      ctx.fill();
      ctx.strokeStyle = "rgba(78,161,211,0.25)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Red and White Track Kerbs & Centerlines
    for(let y = roadNearY; y <= roadFarY; y += roadGridStep){
      const curY = y - animOffset;
      const nextY = curY + roadGridStep;
      const isRed = (Math.floor((curY + SLOPE_STAGE.distTraveled) / roadGridStep) % 2 === 0);
      const kerbCol = isRed ? "#e74c3c" : "#ecf0f1";

      const kL1 = projFast(-roadHalfW, curY, 15),       kL2 = projFast(-roadHalfW-650, curY, 25);
      const kL3 = projFast(-roadHalfW-650, nextY, 25),  kL4 = projFast(-roadHalfW, nextY, 15);
      if(kL1 && kL2 && kL3 && kL4){
        ctx.beginPath();
        ctx.moveTo(kL1[0], kL1[1]); ctx.lineTo(kL2[0], kL2[1]); ctx.lineTo(kL3[0], kL3[1]); ctx.lineTo(kL4[0], kL4[1]);
        ctx.closePath();
        ctx.fillStyle = kerbCol; ctx.fill();
      }

      const kR1 = projFast(roadHalfW, curY, 15),       kR2 = projFast(roadHalfW+650, curY, 25);
      const kR3 = projFast(roadHalfW+650, nextY, 25),  kR4 = projFast(roadHalfW, nextY, 15);
      if(kR1 && kR2 && kR3 && kR4){
        ctx.beginPath();
        ctx.moveTo(kR1[0], kR1[1]); ctx.lineTo(kR2[0], kR2[1]); ctx.lineTo(kR3[0], kR3[1]); ctx.lineTo(kR4[0], kR4[1]);
        ctx.closePath();
        ctx.fillStyle = kerbCol; ctx.fill();
      }

      // Center Dash Line
      const d1 = projFast(0, curY + 600, 2);
      const d2 = projFast(0, curY + 2200, 2);
      if(d1 && d2){
        ctx.beginPath(); ctx.moveTo(d1[0], d1[1]); ctx.lineTo(d2[0], d2[1]);
        ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 3; ctx.stroke();
      }
    }
  }

  // 2. Render 3D Obstacles from Active Track Compiler
  if (pathObj) {
    // 2.1 Render Jump Ramps (Supports 10x consecutive jumps!)
    if (pathObj.ramps && pathObj.ramps.length) {
      for (const r of pathObj.ramps) {
        const relY0 = (r.y0 - carY) * 1000;
        const relY1 = (r.y0 + r.len - carY) * 1000;
        const rH = r.h * 1000;

        if (relY1 > -10000 && relY0 < 110000) {
          const rw = 2200;
          const bL0 = projFast(-rw, relY0, 0), bR0 = projFast(rw, relY0, 0);
          const tL1 = projFast(-rw, relY1, rH), tR1 = projFast(rw, relY1, rH);
          const bL1 = projFast(-rw, relY1, 0), bR1 = projFast(rw, relY1, 0);

          if (bL0 && bR0 && tL1 && tR1) {
            ctx.beginPath();
            ctx.moveTo(bL0[0], bL0[1]); ctx.lineTo(bR0[0], bR0[1]);
            ctx.lineTo(tR1[0], tR1[1]); ctx.lineTo(tL1[0], tL1[1]);
            ctx.closePath();
            ctx.fillStyle = "rgba(232, 160, 76, 0.88)"; ctx.fill();
            ctx.strokeStyle = "#e8a04c"; ctx.lineWidth = 2.5; ctx.stroke();

            // Hazard Arrow
            const midY = (relY0 + relY1) / 2;
            const c1 = projFast(-rw*0.65, midY, rH*0.5);
            const c2 = projFast(0, midY + 1200, rH*0.6);
            const c3 = projFast(rw*0.65, midY, rH*0.5);
            if (c1 && c2 && c3) {
              ctx.beginPath(); ctx.moveTo(c1[0], c1[1]); ctx.lineTo(c2[0], c2[1]); ctx.lineTo(c3[0], c3[1]);
              ctx.strokeStyle = "#111"; ctx.lineWidth = 4; ctx.stroke();
            }
          }
          if (tL1 && tR1 && bR1 && bL1) {
            ctx.beginPath();
            ctx.moveTo(tL1[0], tL1[1]); ctx.lineTo(tR1[0], tR1[1]);
            ctx.lineTo(bR1[0], bR1[1]); ctx.lineTo(bL1[0], bL1[1]);
            ctx.closePath();
            ctx.fillStyle = "#a82020"; ctx.fill();
            ctx.strokeStyle = "#ff4d4f"; ctx.lineWidth = 2; ctx.stroke();
          }
        }
      }
    }

    // 2.2 Render Speed Bumps / Cleats
    if (pathObj.bumps && pathObj.bumps.length) {
      for (const b of pathObj.bumps) {
        const relY = (b.y0 - carY) * 1000;
        const bH = b.h * 1000;
        if (relY > -6000 && relY < 95000) {
          const x0 = b.xMin * 1000, x1 = b.xMax * 1000;
          const p1 = projFast(x0, relY, 0), p2 = projFast(x1, relY, 0);
          const p3 = projFast(x1, relY + 500, 0), p4 = projFast(x0, relY + 500, 0);
          const top1 = projFast(x0, relY + 250, bH), top2 = projFast(x1, relY + 250, bH);

          if (p1 && p2 && p3 && p4 && top1 && top2) {
            ctx.beginPath();
            ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(top2[0], top2[1]); ctx.lineTo(top1[0], top1[1]);
            ctx.closePath();
            ctx.fillStyle = "#e0a020"; ctx.fill();

            ctx.beginPath();
            ctx.moveTo(top1[0], top1[1]); ctx.lineTo(top2[0], top2[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(p4[0], p4[1]);
            ctx.closePath();
            ctx.fillStyle = "#222"; ctx.fill();
            ctx.strokeStyle = "#faad14"; ctx.lineWidth = 1.2; ctx.stroke();
          }
        }
      }
    }

    // 2.3 Render 3D Traffic Cones (For all continuous moose tests!)
    if (pathObj._cones && pathObj._cones.length) {
      for (const c of pathObj._cones) {
        const relY = (c.y - carY) * 1000;
        const cX = c.x * 1000;
        if (relY > -8000 && relY < 110000) {
          const isHit = pathObj._coneHits.has(c.id);
          const baseSize = 240;
          const coneH = isHit ? 80 : 500;
          const tiltX = isHit ? 250 : 0;

          const b1 = projFast(cX - baseSize, relY - baseSize, 0);
          const b2 = projFast(cX + baseSize, relY - baseSize, 0);
          const b3 = projFast(cX + baseSize, relY + baseSize, 0);
          const b4 = projFast(cX - baseSize, relY + baseSize, 0);
          const tip = projFast(cX + tiltX, relY, coneH);
          const ring1 = projFast(cX + tiltX*0.4, relY, coneH * 0.4);
          const ring2 = projFast(cX + tiltX*0.7, relY, coneH * 0.7);

          if (b1 && b2 && b3 && b4 && tip) {
            ctx.beginPath();
            ctx.moveTo(b1[0], b1[1]); ctx.lineTo(b2[0], b2[1]); ctx.lineTo(b3[0], b3[1]); ctx.lineTo(b4[0], b4[1]);
            ctx.closePath();
            ctx.fillStyle = isHit ? "#555" : "#222"; ctx.fill();

            ctx.beginPath();
            ctx.moveTo(b1[0], b1[1]); ctx.lineTo(b2[0], b2[1]); ctx.lineTo(tip[0], tip[1]);
            ctx.closePath();
            ctx.fillStyle = isHit ? "#843d10" : "#fa541c"; ctx.fill();

            if (!isHit && ring1 && ring2) {
              ctx.beginPath();
              ctx.moveTo(ring1[0] - 8, ring1[1]); ctx.lineTo(ring1[0] + 8, ring1[1]);
              ctx.lineTo(ring2[0] + 5, ring2[1]); ctx.lineTo(ring2[0] - 5, ring2[1]);
              ctx.closePath();
              ctx.fillStyle = "#ffffff"; ctx.fill();
            }
          }
        }
      }
    }

    // 2.4 Render Washboard & Potholes
    if (pathObj.washboardSections && pathObj.washboardSections.length) {
      for (const wSec of pathObj.washboardSections) {
        for (let y = wSec.y0; y < wSec.y0 + wSec.len; y += 1.25) {
          const relY = (y - carY) * 1000;
          if (relY > -8000 && relY < 95000) {
            const p1 = projFast(-2800, relY, 15);
            const p2 = projFast(2800, relY, 15);
            if (p1 && p2) {
              ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]);
              ctx.strokeStyle = "rgba(255, 255, 255, 0.25)"; ctx.lineWidth = 3; ctx.stroke();
            }
          }
        }
      }
    }

    // 2.5 Render 3D Gantries & Overhead Section Banners
    if (pathObj.gantries && pathObj.gantries.length) {
      for (const g of pathObj.gantries) {
        const relY = (g.y - carY) * 1000;
        if (relY > -4000 && relY < 120000) {
          const gw = 4600, gh = 4200;
          const pL_bot = projFast(-gw, relY, 0), pL_top = projFast(-gw, relY, gh);
          const pR_bot = projFast(gw, relY, 0),  pR_top = projFast(gw, relY, gh);
          const pMid_top = projFast(0, relY, gh);

          if (pL_bot && pL_top && pR_bot && pR_top) {
            // Metallic Truss Posts
            ctx.beginPath();
            ctx.moveTo(pL_bot[0], pL_bot[1]); ctx.lineTo(pL_top[0], pL_top[1]);
            ctx.moveTo(pR_bot[0], pR_bot[1]); ctx.lineTo(pR_top[0], pR_top[1]);
            ctx.moveTo(pL_top[0], pL_top[1]); ctx.lineTo(pR_top[0], pR_top[1]);
            ctx.strokeStyle = "#4ea1d3"; ctx.lineWidth = 4.0; ctx.stroke();

            // Overhead Banner Box
            const bL = projFast(-3200, relY, gh - 800);
            const bR = projFast(3200, relY, gh - 800);
            const tL = projFast(-3200, relY, gh + 200);
            const tR = projFast(3200, relY, gh + 200);
            if (bL && bR && tL && tR) {
              ctx.beginPath();
              ctx.moveTo(bL[0], bL[1]); ctx.lineTo(bR[0], bR[1]);
              ctx.lineTo(tR[0], tR[1]); ctx.lineTo(tL[0], tL[1]);
              ctx.closePath();
              ctx.fillStyle = "rgba(13, 22, 38, 0.92)"; ctx.fill();
              ctx.strokeStyle = "#58a6ff"; ctx.lineWidth = 1.8; ctx.stroke();

              // Banner Text
              if (pMid_top) {
                const fs = Math.max(10, Math.min(22, 28000 / Math.max(100, relY)));
                ctx.fillStyle = "#58a6ff";
                ctx.font = `bold ${fs}px ui-monospace, sans-serif`;
                ctx.textAlign = "center";
                ctx.fillText(g.text || "STAGE SECTION", pMid_top[0], pMid_top[1] + fs * 0.4);
                ctx.textAlign = "left";
              }
            }
          }
        }
      }
    }
  }

  // 3. 3D Ground Shadow with Dynamic Flight Altitude Scaling & Soft Blurring
  const shadowW = Math.max(1200, (S.front.tire.R || 300) * 3);
  const shadowL = (S.wb || 2600) + 800;
  const flightH = Math.max(0, st.Z);
  const shadowScale = 1.0 + Math.min(2.5, flightH * 0.85);
  const shadowAlpha = Math.max(0.10, 0.45 / (1.0 + flightH * 1.8));

  const cX_shad = (st && st.X ? st.X : 0) * 1000;
  const cY_shad = Math.cos(st && st.psi ? st.psi : 0);
  const sY_shad = Math.sin(st && st.psi ? st.psi : 0);

  const projShad = (lx, ly) => {
    const rx = cY_shad * (lx * shadowScale) - sY_shad * (ly * shadowScale) + cX_shad;
    const ry = sY_shad * (lx * shadowScale) + cY_shad * (ly * shadowScale);
    if (isUndulating && pathObj) {
      const zWorld = (pathObj.getRoadElevation(carX + rx / 1000, carY + ry / 1000).z_road || 0);
      const z_ground_car = (pathObj.getRoadElevation(carX, carY).z_road || 0);
      const dZ_m = zWorld - z_ground_car;
      const dY_m = ry / 1000;
      const slp_car = (typeof pathObj.getRoadSlope === "function") ? pathObj.getRoadSlope(carX, carY) : { slopeAngle: 0 };
      const aC = slp_car.slopeAngle || 0;
      const y_veh = (dY_m * Math.cos(aC) + dZ_m * Math.sin(aC)) * 1000;
      const z_veh = (-dY_m * Math.sin(aC) + dZ_m * Math.cos(aC)) * 1000 + 4;
      return projFast(rx, y_veh, z_veh);
    }
    const gZ = pathObj ? (pathObj.getRoadElevation(rx / 1000, carY + ry / 1000).z_road * 1000 + 4) : 2;
    return projFast(rx, ry, gZ);
  };

  const glActive = (typeof CAR3D_GL !== "undefined" && CAR3D_GL.isActiveForStage());
  const s1 = projShad(-shadowW/2, -shadowL/2);
  const s2 = projShad(shadowW/2, -shadowL/2);
  const s3 = projShad(shadowW/2, shadowL/2);
  const s4 = projShad(-shadowW/2, shadowL/2);

  if((!glActive || isUndulating) && s1 && s2 && s3 && s4){
    ctx.beginPath();
    ctx.moveTo(s1[0], s1[1]); ctx.lineTo(s2[0], s2[1]); ctx.lineTo(s3[0], s3[1]); ctx.lineTo(s4[0], s4[1]);
    ctx.closePath();
    ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha.toFixed(2)})`;
    ctx.fill();
  }

  // 4. Render 3D Sparks on Chassis Bottoming Out
  if (SLOPE_STAGE.stats.sparks && SLOPE_STAGE.stats.sparks.length > 0) {
    ctx.save();
    for (const sp of SLOPE_STAGE.stats.sparks) {
      const p1 = projFast(sp.x, sp.y, sp.z);
      const p2 = projFast(sp.x - sp.vx * 0.02, sp.y - sp.vy * 0.02, sp.z - sp.vz * 0.02);
      if (p1 && p2) {
        ctx.beginPath();
        ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]);
        ctx.strokeStyle = `rgba(255, 200, 50, ${Math.min(1, sp.life * 4).toFixed(2)})`;
        ctx.lineWidth = 2.0;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 5. Render 3D Full Chassis Multibody Vehicle Scene
  let sc;
  try {
    sc = SLOPE_STAGE.cachedScene || buildScenePRO();
  } catch(e) {
    console.error("buildScenePRO error:", e);
    sc = [];
  }
  
  const cx = (st && st.X ? st.X : 0) * 1000;
  const cy = 0;
  const cz = STAGE_SHARED.getCarBaseZ(st);
  const rotM = STAGE_SHARED.computeRotationMatrix(st);

  const glRendered = glActive && CAR3D_GL.renderStageCar(ctx, {
    w, h, dpr,
    eye: [cam_dx, cam_dy, cam_dz],
    rt: [m11, m12, m13],
    up: [m21, m22, m23],
    fw: [m31, m32, m33],
    fovDist,
    carPos: [cx, cy, cz],
    R: rotM,
    yaw: st && st.psi ? st.psi : 0,
    groundZ: (!isUndulating && pathObj) ? ((pathObj.getRoadElevation(cx / 1000, carY).z_road || 0) * 1000 + 2) : 2,
    shadowAlpha: isUndulating ? 0 : shadowAlpha,
    hideDriver: SLOPE_STAGE.camMode === "cockpit",
    brakeIntensity: SLOPE_STAGE.lastCtrl ? SLOPE_STAGE.lastCtrl.brake : 0,
    telemetry: window.physicsEngine ? window.physicsEngine.telemetry : null
  });

  if (!glRendered) {
    STAGE_SHARED.drawCarFallback(ctx, sc, rotM, [cx, cy, cz], projFast, {
      defaultColor: "#58a6ff",
      useFixColor: true,
      logTag: "Render Loop Error:"
    });
  }

  ctx.setLineDash([]);
}

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ renderSlopeScene });
