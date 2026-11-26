"use strict";
/* ============================================================================
   LABSUS · 05d-car3d-vehicles.js
   全车型三维车身/车架总成构建（Formula SAE / SAE Baja / FIA GT3）
   依赖：05b-car3d-webgl.js (_CAR3D_GL_NS) 与 05c-car3d-geom.js (_CAR3D_GL_NS.geom)
   ============================================================================ */

(function (global) {
  const NS = global._CAR3D_GL_NS;
  if (!NS) return;

  const {
    ST, getCarS, clearGroup, createUnitCylinder, addTubeMesh, addBoxMesh,
    buildSuspensionCorners, buildArbAssemblies, buildRcOverlay,
    buildCarKey, applyMaterialModes, orientBetween
  } = NS.core;
  const {
    buildLoftGeometry, buildMultiMatLoftGeometry, monocoqueRing, superSectionRing,
    makeAirfoilGeo, makeExtrudedPlateYZ, gt3SectionRing
  } = NS.geom;

  function buildFormulaCar() {
    clearGroup(ST.carRoot);

    const CS = (typeof getCarS === "function" ? getCarS() : null) || S;
    const wb = CS.wb || 1550;
    const yF = wb * 0.5;
    const yR = -wb * 0.5;
    const hpF = CS.front.hp, hpR = CS.rear.hp;
    const tRf = CS.front.tire.R || 230;
    const tWf = CS.front.tire.W || 175;
    const tRr = CS.rear.tire.R || 235;
    const tWr = CS.rear.tire.W || 205;

    // Hardpoint-derived safe chassis envelopes (guarantees zero wishbone/rocker/rack/tire interpenetration)
    const fLcaX = Math.min(Math.abs(hpF.LCA_F[0]), Math.abs(hpF.LCA_R[0]));
    const fRackX = Math.abs(hpF.RACK[0]);
    const fUcaX = Math.min(Math.abs(hpF.UCA_F[0]), Math.abs(hpF.UCA_R[0]));
    const fRckX = Math.min(Math.abs(hpF.RCK_AX_A[0]), Math.abs(hpF.RCK_AX_B[0]));
    const fSafeBotX = Math.max(85, Math.min(fLcaX, fRackX) - 22);   // ~153 mm at bottom arms
    const fSafeMidX = Math.max(96, Math.min(fUcaX, fRckX) - 24);    // ~171 mm at upper bay

    const rLcaX = Math.min(Math.abs(hpR.LCA_F[0]), Math.abs(hpR.LCA_R[0]));
    const rRackX = Math.abs(hpR.RACK[0]);
    const rUcaX = Math.min(Math.abs(hpR.UCA_F[0]), Math.abs(hpR.UCA_R[0]));
    const rRckX = Math.min(Math.abs(hpR.RCK_AX_A[0]), Math.abs(hpR.RCK_AX_B[0]));
    const rSafeBotX = Math.max(84, Math.min(rLcaX, rRackX) - 22);   // ~148 mm at rear lower bay
    const rSafeMidX = Math.max(92, Math.min(rUcaX, rRckX) - 26);    // ~164 mm at rear upper bay

    const unitCyl = createUnitCylinder();
    const unitSphere = new THREE.SphereGeometry(1, 12, 10);

    const aeroBodyGroup = new THREE.Group();
    const paintMeshes = [];
    const carbonMeshes = [];
    const accentMeshes = [];

    const addBody = (geo, mat, list) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      aeroBodyGroup.add(m);
      if (list) list.push(m);
      return m;
    };

    // Longitudinal stations (mm)
    const Y_tip  = yF + 595;
    const Y_ia   = yF + 485;
    const Y_fbh  = yF + 235;
    const Y_fh   = yF - 205;
    const Y_mh   = yR + 510;
    const Y_tail = yR - 235;

    // ------------------------------------------------------------------------
    // 1. 一体化无缝单体壳（鼻锥 → 开放式碳纤驾驶舱 → 后引擎/电池罩，单一连续网格零重叠！）
    // ------------------------------------------------------------------------
    const noseFullW = Math.max(242, fRckX + 46); // ~242 mm wraps front rockers & pushrod inner joints cleanly inside
    const rearFullW = Math.max(238, rRckX + 46); // ~238 mm wraps rear rockers, dampers & differential cleanly inside
    const fKeelHalf = Math.min(150, fSafeBotX + 6);

    const monoStations = [
      // Nosecone (closed smooth convex dome; r=0 tip pure paint, r>=1 two-tone carbon belly + accent center stripe)
      { y: Y_tip,           rx: 24,            rxBot: 18,             zBot: 148, zSplit: 166, zTop: 178, zCrown: 186, open: 0,    stripe: false },
      { y: Y_tip - 55,      rx: 64,            rxBot: 44,             zBot: 104, zSplit: 162, zTop: 200, zCrown: 216, open: 0,    stripe: true  },
      { y: Y_ia,            rx: 96,            rxBot: 66,             zBot:  78, zSplit: 160, zTop: 226, zCrown: 244, open: 0,    stripe: true  },
      { y: Y_fbh + 75,      rx: 148,           rxBot: 104,            zBot:  60, zSplit: 158, zTop: 274, zCrown: 296, open: 0,    stripe: true  },
      { y: Y_fbh,           rx: 188,           rxBot: 136,            zBot:  52, zSplit: 160, zTop: 322, zCrown: 346, open: 0,    stripe: true  },
      { y: yF + 115,        rx: noseFullW - 6, rxBot: fKeelHalf,      zBot:  50, zSplit: 164, zTop: 370, zCrown: 394, open: 0,    stripe: true  },
      { y: yF + 42,         rx: noseFullW,     rxBot: fKeelHalf + 8,  zBot:  50, zSplit: 168, zTop: 404, zCrown: 428, open: 0,    stripe: true  },
      { y: yF - 80,         rx: 238,           rxBot: 176,            zBot:  50, zSplit: 172, zTop: 456, zCrown: 480, open: 0,    stripe: true  },
      { y: Y_fh + 18,       rx: 232,           rxBot: 184,            zBot:  50, zSplit: 176, zTop: 498, zCrown: 516, open: 0,    stripe: true  },
      // Seamless front cockpit rim transition (continuous shared vertices -> zero crack / zero overlap!)
      { y: Y_fh - 2,        rx: 232,           rxBot: 188,            zBot:  50, zSplit: 176, zTop: 508, zCrown: 520, open: 0.06, rxIn: 112, zFloor: 455 },
      { y: Y_fh - 24,       rx: 236,           rxBot: 192,            zBot:  50, zSplit: 176, zTop: 508, zCrown: 516, open: 0.50, rxIn: 152, zFloor: 210 },
      { y: Y_fh - 56,       rx: 242,           rxBot: 198,            zBot:  50, zSplit: 174, zTop: 504, zCrown: 508, open: 1.0,  rxIn: 172, zFloor:  64 },
      // Open cockpit U-tub (matte carbon interior, glossy painted outer wall & rolled coaming)
      { y: Y_fh - 135,      rx: 250,           rxBot: 206,            zBot:  48, zSplit: 170, zTop: 498, zCrown: 502, open: 1.0,  rxIn: 184, zFloor:  60 },
      { y: (Y_fh + Y_mh)/2, rx: 256,           rxBot: 212,            zBot:  48, zSplit: 168, zTop: 494, zCrown: 498, open: 1.0,  rxIn: 188, zFloor:  60 },
      { y: Y_mh + 145,      rx: 254,           rxBot: 210,            zBot:  48, zSplit: 170, zTop: 514, zCrown: 518, open: 1.0,  rxIn: 186, zFloor:  64 },
      // Seamless rear firewall transition back into closed engine cover
      { y: Y_mh + 62,       rx: 248,           rxBot: 202,            zBot:  48, zSplit: 172, zTop: 542, zCrown: 548, open: 0.78, rxIn: 166, zFloor: 165 },
      { y: Y_mh + 22,       rx: 244,           rxBot: 196,            zBot:  48, zSplit: 174, zTop: 558, zCrown: 568, open: 0.24, rxIn: 128, zFloor: 435 },
      { y: Y_mh - 8,        rx: 242,           rxBot: 190,            zBot:  48, zSplit: 174, zTop: 552, zCrown: 574, open: 0 },
      // Smooth full-bodied rear engine/battery cowling enclosing rear rockers, dampers & differential
      { y: Y_mh - 115,      rx: 236,           rxBot: 180,            zBot:  52, zSplit: 170, zTop: 526, zCrown: 552, open: 0 },
      { y: yR + 185,        rx: rearFullW,     rxBot: 174,            zBot:  54, zSplit: 168, zTop: 468, zCrown: 494, open: 0 },
      { y: yR + 40,         rx: rearFullW,     rxBot: 164,            zBot:  58, zSplit: 168, zTop: 392, zCrown: 418, open: 0 },
      { y: yR - 95,         rx: 162,           rxBot: 116,            zBot:  84, zSplit: 165, zTop: 298, zCrown: 318, open: 0 },
      { y: Y_tail + 18,     rx: 92,            rxBot:  72,            zBot: 130, zSplit: 172, zTop: 236, zCrown: 250, open: 0 }
    ];

    const bodyMats = [ST.mats.paint, ST.mats.carbon, ST.mats.accent, ST.mats.darkTrim];
    const monoRings = monoStations.map(monocoqueRing);
    const monoGeo = buildMultiMatLoftGeometry(monoRings, true, (r, p) => {
      const s0 = monoStations[r], s1 = monoStations[r + 1];
      if (r >= 1 && (p <= 3 || p >= 28)) return 1; // lower carbon belly skirt
      if ((s0.open > 0.02 || s1.open > 0.02) && p >= 10 && p <= 21) return 1; // carbon cockpit interior tub
      if (s0.stripe && s1.stripe && p >= 14 && p <= 17) return 2; // flush center nose racing stripe
      return 0; // glossy painted upper bodywork
    }, [0, 1]);
    const monoMesh = new THREE.Mesh(monoGeo, bodyMats);
    monoMesh.castShadow = true;
    monoMesh.receiveShadow = true;
    aeroBodyGroup.add(monoMesh);
    paintMeshes.push(monoMesh);

    // ------------------------------------------------------------------------
    // 2. 驾驶舱内部桶形座椅（无车手）+ 低阻碳纤后视镜 (Carbon Seat & Aero Mirrors, NO Driver)
    // ------------------------------------------------------------------------
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(270, 32, 385), ST.mats.carbon);
    seatBack.position.set(0, Y_mh + 150, 290);
    seatBack.rotation.x = 0.38;
    seatBack.castShadow = true;
    const seatPan = new THREE.Mesh(new THREE.BoxGeometry(276, 285, 22), ST.mats.darkTrim);
    seatPan.position.set(0, Y_mh + 295, 88);
    seatPan.rotation.x = -0.14;
    [-128, 128].forEach(bx => {
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(24, 72, 260), ST.mats.darkTrim);
      bolster.position.set(bx, Y_mh + 178, 262);
      bolster.rotation.x = 0.38;
      aeroBodyGroup.add(bolster);
    });
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(152, 40, 128), ST.mats.darkTrim);
    headrest.position.set(0, Y_mh + 58, 635);
    headrest.castShadow = true;
    const headrestShell = new THREE.Mesh(new THREE.BoxGeometry(172, 24, 152), ST.mats.paint);
    headrestShell.position.set(0, Y_mh + 34, 638);
    aeroBodyGroup.add(seatBack, seatPan, headrest, headrestShell);
    carbonMeshes.push(seatBack);
    paintMeshes.push(headrestShell);

    // Empty driverGroup retained solely for external visibility interface compatibility (no driver rendered)
    const driverGroup = new THREE.Group();

    // Compact FSAE aero carbon mirrors neatly tucked at cockpit front shoulders
    [-1, 1].forEach(side => {
      const stalk = new THREE.Mesh(new THREE.BoxGeometry(44, 14, 10), ST.mats.carbon);
      stalk.position.set(222 * side, Y_fh - 68, 510);
      stalk.rotation.z = 0.22 * side;
      const housing = new THREE.Mesh(new THREE.SphereGeometry(25, 14, 10), ST.mats.carbon);
      housing.scale.set(1.25, 0.72, 0.58);
      housing.position.set(250 * side, Y_fh - 64, 522);
      housing.castShadow = true;
      aeroBodyGroup.add(stalk, housing);
      carbonMeshes.push(stalk, housing);
    });

    // ------------------------------------------------------------------------
    // 3. 敞开式管状主防滚环 + 鲨鱼鳍 + 后防撞结构 (Tubular Main Roll Hoop + Shark Fin + Crash Box)
    // ------------------------------------------------------------------------
    const hoopPts = [
      new THREE.Vector3(-224, Y_mh, 85),
      new THREE.Vector3(-230, Y_mh, 420),
      new THREE.Vector3(-135, Y_mh - 8, 905),
      new THREE.Vector3(0,    Y_mh - 12, 965),
      new THREE.Vector3(135,  Y_mh - 8, 905),
      new THREE.Vector3(230,  Y_mh, 420),
      new THREE.Vector3(224,  Y_mh, 85)
    ];
    const hoopGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hoopPts), 40, 17, 12, false);
    addBody(hoopGeo, ST.mats.darkTrim);

    // High-visibility FSAE top marshal/towing loop marker on roll hoop crown
    const topTag = new THREE.Mesh(new THREE.BoxGeometry(24, 24, 34), ST.mats.accent);
    topTag.position.set(0, Y_mh - 12, 982);
    aeroBodyGroup.add(topTag);
    accentMeshes.push(topTag);

    // Twin main roll hoop diagonal rear stays anchored cleanly into rear cowling
    [-125, 125].forEach(sx => {
      const stay = new THREE.Mesh(unitCyl, ST.mats.darkTrim);
      const pA = [sx * 0.92, Y_mh - 8, 895], pB = [sx * 0.76, yR + 150, 325];
      orientBetween(stay, pA, pB, 13);
      stay.castShadow = true;
      aeroBodyGroup.add(stay);
    });

    // Clean Shark Fin spine connecting headrest fairing to rear crashbox along upper centerline
    const sharkFin = makeExtrudedPlateYZ([
      [Y_mh - 35, 745], [yR + 120, 485], [yR - 140, 335], [yR - 140, 245], [Y_mh - 35, 480]
    ], 12);
    addBody(sharkFin, ST.mats.carbon, carbonMeshes);

    // Compact Rear Gearbox / Crash Box + FIA Red LED Rain Light
    const crashBox = new THREE.Mesh(new THREE.BoxGeometry(138, 125, 120), ST.mats.carbon);
    crashBox.position.set(0, Y_tail - 30, 192);
    crashBox.castShadow = true;
    aeroBodyGroup.add(crashBox);
    carbonMeshes.push(crashBox);

    const rainLight = new THREE.Mesh(new THREE.BoxGeometry(54, 16, 44), ST.mats.rainLight);
    rainLight.position.set(0, Y_tail - 94, 194);
    aeroBodyGroup.add(rainLight);

    // ------------------------------------------------------------------------
    // 4. 一体化收腰侧箱 + 导流鳍 (Single-Mesh Multi-Material Sidepods — Zero Lip Overlap!)
    // ------------------------------------------------------------------------
    const spFrontY = Math.min(Y_fh - 35, yF - tRf - 130);
    const spRearY  = yR + tRr + 68;
    const spMidY   = (spFrontY + spRearY) * 0.5;
    const spSpanY  = spFrontY - spRearY;

    [-1, 1].forEach(side => {
      // Single continuous multi-material sidepod: recessed radiator core -> carbon intake lip -> painted undercut body!
      const spStations = [
        [spFrontY + 4,             44, 102, 278, 294 * side], // r=0: recessed radiator throat core
        [spFrontY + 24,            58,  84, 302, 296 * side], // r=1: carbon intake outer lip
        [spFrontY,                 68,  72, 316, 300 * side], // r=2: painted cowl transition
        [spFrontY - spSpanY*0.18, 108,  56, 338, 326 * side],
        [spMidY,                  116,  50, 335, 322 * side],
        [spRearY + spSpanY*0.24,   90,  52, 305, 278 * side],
        [spRearY + 45,             58,  58, 255, 225 * side],
        [spRearY,                  36,  68, 208, 178 * side]
      ];
      const spRings = spStations.map(s => superSectionRing(s[0], s[1], s[2], s[3], 0.36, 0.28, 22, s[4]));
      const spGeo = buildMultiMatLoftGeometry(spRings, true, (r, p) => {
        if (r === 0) return 3; // dark recessed radiator intake throat
        if (r === 1) return 1; // carbon intake bezel lip
        if (p >= 12 && p <= 20) return 1; // lower carbon undercut skirt
        return 0; // glossy painted outer sidepod
      }, [3, 0]);
      const spMesh = new THREE.Mesh(spGeo, bodyMats);
      spMesh.castShadow = true;
      spMesh.receiveShadow = true;
      aeroBodyGroup.add(spMesh);
      paintMeshes.push(spMesh);

      // Twin curved aero turning vanes ahead of sidepod (matching reference e77659f6)
      [0, 1].forEach(vi => {
        const vane = makeExtrudedPlateYZ([
          [spFrontY + 90 - vi * 36, 48],
          [spFrontY + 68 - vi * 36, 158 - vi * 20],
          [spFrontY + 18 - vi * 30, 148 - vi * 20],
          [spFrontY + 12 - vi * 30, 48]
        ], 6);
        vane.translate((292 + vi * 70) * side, 0, 0);
        vane.rotateZ(-0.16 * side);
        addBody(vane, ST.mats.carbon, carbonMeshes);
      });

      // Sidepod upper exit louver slots
      for (let v = 0; v < 4; v++) {
        const louver = new THREE.Mesh(new THREE.BoxGeometry(92, 16, 6), ST.mats.darkTrim);
        louver.position.set(314 * side, spMidY - 55 - v * 38, 330 - v * 5);
        louver.rotation.x = 0.28;
        aeroBodyGroup.add(louver);
      }
    });

    // ------------------------------------------------------------------------
    // 5. 碳纤维平底板 + 后悬后置扩散器 (Carbon Undertray Floor + Clear Rear Diffuser)
    // ------------------------------------------------------------------------
    // Floor stays narrow (<= fSafeBotX / rSafeBotX) around front & rear suspension bays, wide only between axles!
    const fFloorClearY = yF - tRf - 65;
    const rFloorClearY = yR + tRr + 50;
    const floorShape = new THREE.Shape();
    const fW_front = Math.min(116, fSafeBotX - 24);
    const fW_side  = 450;
    const fW_rearSpine = Math.min(126, rSafeBotX - 20); // strictly narrower than rear LCA & Rack!
    floorShape.moveTo(-fW_front, yF + 135);
    floorShape.lineTo( fW_front, yF + 135);
    floorShape.lineTo( fW_front + 22, fFloorClearY + 35);
    floorShape.lineTo( fW_side, spFrontY + 75);
    floorShape.lineTo( fW_side, spRearY - 12);
    floorShape.lineTo( fW_rearSpine, rFloorClearY - 35);
    floorShape.lineTo( fW_rearSpine, yR - 140);
    floorShape.lineTo(-fW_rearSpine, yR - 140);
    floorShape.lineTo(-fW_rearSpine, rFloorClearY - 35);
    floorShape.lineTo(-fW_side, spRearY - 12);
    floorShape.lineTo(-fW_side, spFrontY + 75);
    floorShape.lineTo(-fW_front - 22, fFloorClearY + 35);
    floorShape.closePath();

    const floorGeo = new THREE.ExtrudeGeometry(floorShape, { depth: 10, bevelEnabled: true, bevelSegments: 1, bevelSize: 2, bevelThickness: 1.5 });
    const fUv = floorGeo.attributes.uv;
    if (fUv) {
      for (let i = 0; i < fUv.count; i++) fUv.setXY(i, fUv.getX(i) / 600, fUv.getY(i) / 600);
    }
    const floorMesh = new THREE.Mesh(floorGeo, ST.mats.carbon);
    floorMesh.position.set(0, 0, 38);
    floorMesh.castShadow = true;
    floorMesh.receiveShadow = true;
    aeroBodyGroup.add(floorMesh);
    carbonMeshes.push(floorMesh);

    // Side floor edge aero flicks cleanly ahead of rear tires
    [-1, 1].forEach(side => {
      const fence = makeExtrudedPlateYZ([
        [spRearY + 125, 48], [spRearY + 75, 138], [spRearY - 8, 108], [spRearY - 12, 48]
      ], 8);
      fence.translate((fW_side - 6) * side, 0, 0);
      addBody(fence, ST.mats.carbon, carbonMeshes);
    });

    // ------------------------------------------------------------------------
    // 6. 双层翼型前翼 + 中心桥拱 + 远胎端板 (Gull-Wing Multi-Element Front Wing — Zero Tire Overlap!)
    // ------------------------------------------------------------------------
    const fwSpan = Math.max(1220, (hpF.WC[0] + tWf * 0.5) * 2 - 20);
    const fwHalf = fwSpan * 0.5;
    // Trailing edge of mainplane/endplates stays strictly >= yF + tRf + 68 ahead of front tires!
    const fwTrailClearY = yF + tRf + 68;
    const fwLeadY = Math.max(yF + 645, fwTrailClearY + 340);
    const fwY = (fwLeadY + fwTrailClearY) * 0.5 + 45;

    // Lower carbon mainplane + subtle silver/accent front splitter lip
    const fwMain = makeAirfoilGeo(215, 22, 14, 4, fwSpan);
    const fwMainM = addBody(fwMain, ST.mats.carbon, carbonMeshes);
    fwMainM.position.set(0, fwY, 64);

    const fwLip = new THREE.Mesh(new THREE.BoxGeometry(fwSpan - 16, 16, 8), ST.mats.accent);
    fwLip.position.set(0, fwY + 106, 62);
    aeroBodyGroup.add(fwLip);
    accentMeshes.push(fwLip);

    // Separate left & right outer upper flaps cleanly flanking the nosecone (never cutting through nose or tire!)
    const flapInX = 128;
    const outerFlapSpan = Math.max(240, fwHalf - flapInX - 10);
    const outerFlapMidX = flapInX + outerFlapSpan * 0.5;
    [-1, 1].forEach(side => {
      const f1 = makeAirfoilGeo(110, 14, 9, 18, outerFlapSpan);
      const f1M = addBody(f1, ST.mats.carbon, carbonMeshes);
      f1M.position.set(outerFlapMidX * side, Math.max(fwTrailClearY + 95, fwY - 115), 96);

      const f2 = makeAirfoilGeo(88, 11, 7, 30, outerFlapSpan - 12);
      const f2M = addBody(f2, ST.mats.paint, paintMeshes);
      f2M.position.set((outerFlapMidX + 4) * side, Math.max(fwTrailClearY + 42, fwY - 180), 136);
    });

    // Front wing nose pylons anchored strictly inside carbon belly width (zero nose-tip side poke!)
    [-34, 34].forEach(px => {
      const pylon = makeExtrudedPlateYZ([
        [fwY + 20, 70], [fwY - 95, 72], [fwY - 95, 152], [fwY - 15, 146]
      ], 10);
      pylon.translate(px, 0, 0);
      addBody(pylon, ST.mats.carbon, carbonMeshes);
    });

    // Sculpted trapezoidal carbon endplates + painted side chevrons (trailing edge >= fwTrailClearY -> 68mm clear of tire!)
    const epFrontY = fwY + 122;
    const epRearY  = fwTrailClearY;
    [-1, 1].forEach(side => {
      const ep = makeExtrudedPlateYZ([
        [epFrontY, 50], [epRearY, 50], [epRearY, 210], [epRearY + 85, 208], [epFrontY - 35, 118]
      ], 12);
      ep.translate(fwHalf * side, 0, 0);
      addBody(ep, ST.mats.carbon, carbonMeshes);

      const epTrim = makeExtrudedPlateYZ([
        [epFrontY - 55, 62], [epRearY + 12, 62], [epRearY + 12, 165], [epRearY + 95, 165]
      ], 4);
      epTrim.translate((fwHalf + 6) * side, 0, 0);
      addBody(epTrim, ST.mats.paint, paintMeshes);

      const foot = new THREE.Mesh(new THREE.BoxGeometry(52, epFrontY - epRearY - 12, 9), ST.mats.carbon);
      foot.position.set((fwHalf - 16) * side, (epFrontY + epRearY) * 0.5, 52);
      aeroBodyGroup.add(foot);
      carbonMeshes.push(foot);
    });

    // ------------------------------------------------------------------------
    // 7. 曲臂端板尾翼 + DRS 副翼 (Swan-Swept Rear Wing Mounted Strictly Behind Axle/Tires!)
    // ------------------------------------------------------------------------
    const rwSpan = Math.max(1020, (hpR.WC[0] + tWr * 0.42) * 2 - 44);
    const rwHalf = rwSpan * 0.5;
    const rwY = yR - 265;
    const rwZ = 830;

    const rwMain  = makeAirfoilGeo(235, 28, 22, 8, rwSpan);
    const rwFlap1 = makeAirfoilGeo(130, 16, 11, 22, rwSpan - 18);
    const rwFlap2 = makeAirfoilGeo(110, 14, 9,  34, rwSpan - 18);

    const rwMainM = addBody(rwMain, ST.mats.carbon, carbonMeshes);
    rwMainM.position.set(0, rwY + 35, rwZ);
    const rwFlap1M = addBody(rwFlap1, ST.mats.carbon, carbonMeshes);
    rwFlap1M.position.set(0, rwY - 82, rwZ + 54);
    const rwFlap2M = addBody(rwFlap2, ST.mats.paint, paintMeshes);
    rwFlap2M.position.set(0, rwY - 146, rwZ + 118);

    // Tall Rear Wing Endplates supported cleanly on twin central carbon pylons (zero overlap with rear tires or rockers!)
    [-1, 1].forEach(side => {
      const ep = makeExtrudedPlateYZ([
        [rwY + 145, rwZ - 160], [rwY - 125, rwZ - 105], [rwY - 225, rwZ - 45], [rwY - 225, rwZ + 215], [rwY + 125, rwZ + 185]
      ], 14);
      ep.translate(rwHalf * side, 0, 0);
      addBody(ep, ST.mats.carbon, carbonMeshes);

      // Painted upper endplate trim stripe
      const epPaint = makeExtrudedPlateYZ([
        [rwY + 110, rwZ + 15], [rwY - 210, rwZ + 35], [rwY - 210, rwZ + 195], [rwY + 100, rwZ + 165]
      ], 4);
      epPaint.translate((rwHalf + 7) * side, 0, 0);
      addBody(epPaint, ST.mats.paint, paintMeshes);

      // Sleek twin rear wing mounting pylons anchored strictly BEHIND rear axle & rockers (Y <= yR - 170!)
      const pylon = makeExtrudedPlateYZ([
        [yR - 175, 220], [yR - 310, 220], [rwY - 55, rwZ + 18], [rwY + 45, rwZ + 12]
      ], 12);
      pylon.translate(92 * side, 0, 0);
      addBody(pylon, ST.mats.carbon, carbonMeshes);
    });

    const isFormulaEV = (typeof CS !== "undefined" && CS && CS.vehicleType === "formula_ev");
    // Lower beam wing connecting rear pylons cleanly behind R_LCA_R
    const beamWing = makeAirfoilGeo(115, 14, 9, 12, 460);
    const beamWingM = addBody(beamWing, ST.mats.carbon, carbonMeshes);
    beamWingM.position.set(0, yR - 265, 340);

    if (isFormulaEV) {
      // Formula-E Titanium HALO Cockpit Protection + Electric HV Copper Front/Rear Inverter Packs
      const haloL = addTubeMesh(aeroBodyGroup, unitCyl, [-165, Y_mh + 145, 515], [0, Y_fh + 5, 555], 18, ST.mats.carbon);
      const haloR = addTubeMesh(aeroBodyGroup, unitCyl, [165, Y_mh + 145, 515], [0, Y_fh + 5, 555], 18, ST.mats.carbon);
      const haloStem = addTubeMesh(aeroBodyGroup, unitCyl, [0, Y_fh + 5, 555], [0, Y_fh + 30, 495], 16, ST.mats.carbon);
      carbonMeshes.push(haloL, haloR, haloStem);
      addBoxMesh(aeroBodyGroup, [0, yF - 50, 210], [160, 180, 95], ST.mats.accent, null);
    }

    ST.carRoot.add(aeroBodyGroup);

    // ------------------------------------------------------------------------
    // 8. 内部空间管架 + 电驱总成 + 转向管柱方向盘 (Frame + EDU + Steering)
    // ------------------------------------------------------------------------
    const frameGroup = new THREE.Group();
    const addTube = (grp, a, b, r, mat) => {
      const m = new THREE.Mesh(unitCyl, mat);
      orientBetween(m, a, b, r);
      m.castShadow = true;
      grp.add(m);
      return m;
    };

    const FBH_Y = yF + 235, IA_Y = FBH_Y + 200;
    const FBH_TL = [-120, FBH_Y, 265], FBH_TR = [120, FBH_Y, 265], FBH_BL = [-125, FBH_Y, 72], FBH_BR = [125, FBH_Y, 72];
    const IA_TL = [-80, IA_Y, 215], IA_TR = [80, IA_Y, 215], IA_BL = [-85, IA_Y, 88], IA_BR = [85, IA_Y, 88];
    const FH_Y = yF - 205, CC_Y = (yF + yR) / 2 + 40, MH_Y = yR + 510;
    const FH_TopL = [-142, FH_Y, 500], FH_TopR = [142, FH_Y, 500], FH_ML = [-185, FH_Y, 330], FH_MR = [185, FH_Y, 330], FH_BL = [-175, FH_Y, 62], FH_BR = [175, FH_Y, 62];
    const CC_TL = [-235, CC_Y, 360], CC_TR = [235, CC_Y, 360], CC_BL = [-235, CC_Y, 58], CC_BR = [235, CC_Y, 58];
    const MH_ML = [-235, MH_Y, 380], MH_MR = [235, MH_Y, 380], MH_BL = [-235, MH_Y, 55], MH_BR = [235, MH_Y, 55];

    const fFront = new THREE.Group();
    [[FBH_TL,FBH_TR,12],[FBH_BL,FBH_BR,12],[FBH_TL,FBH_BL,12],[FBH_TR,FBH_BR,12],[FBH_TL,FBH_BR,9],
     [IA_TL,IA_TR,8],[IA_BL,IA_BR,8],[IA_TL,IA_BL,8],[IA_TR,IA_BR,8],[FBH_TL,IA_TL,8],[FBH_TR,IA_TR,8],[FBH_BL,IA_BL,8],[FBH_BR,IA_BR,8],
     [FH_BL,FH_ML,13],[FH_ML,FH_TopL,13],[FH_TopL,FH_TopR,13],[FH_TopR,FH_MR,13],[FH_MR,FH_BR,13],[FH_BL,FH_BR,13],[FH_ML,FH_MR,10]
    ].forEach(t => addTube(fFront, t[0], t[1], t[2], ST.mats.steelTube));
    frameGroup.add(fFront);

    const fSide = new THREE.Group();
    [[FH_ML,CC_TL,12],[FH_MR,CC_TR,12],[CC_TL,MH_ML,12],[CC_TR,MH_MR,12],
     [FH_BL,CC_BL,13],[FH_BR,CC_BR,13],[CC_BL,MH_BL,13],[CC_BR,MH_BR,13],
     [FH_ML,CC_BL,10],[FH_MR,CC_BR,10],[CC_TL,MH_BL,10],[CC_TR,MH_BR,10],
     [CC_TL,CC_BL,10],[CC_TR,CC_BR,10],[CC_BL,CC_BR,12],[MH_BL,MH_BR,13]
    ].forEach(t => addTube(fSide, t[0], t[1], t[2], ST.mats.steelTube));
    frameGroup.add(fSide);

    const fMain = new THREE.Group();
    for (let i = 0; i < hoopPts.length - 1; i++) {
      addTube(fMain, [hoopPts[i].x, hoopPts[i].y, hoopPts[i].z], [hoopPts[i+1].x, hoopPts[i+1].y, hoopPts[i+1].z], 15, ST.mats.steelTube);
    }
    addTube(fMain, MH_ML, MH_MR, 12, ST.mats.steelTube);
    frameGroup.add(fMain);

    const fRear = new THREE.Group();
    const RSB2_Y = yR - 155;
    const RSB_TL = [-115, RSB2_Y, 270], RSB_TR = [115, RSB2_Y, 270], RSB_BL = [-125, RSB2_Y, 68], RSB_BR = [125, RSB2_Y, 68];
    [[RSB_TL,RSB_TR,11],[RSB_BL,RSB_BR,12],[RSB_TL,RSB_BL,11],[RSB_TR,RSB_BR,11],[RSB_TL,RSB_BR,9]
    ].forEach(t => addTube(fRear, t[0], t[1], t[2], ST.mats.steelTube));
    frameGroup.add(fRear);
    ST.carRoot.add(frameGroup);

    // Powertrain EDU (tucked cleanly forward of rear suspension bay so dampers stay exposed!)
    const powertrainGroup = new THREE.Group();
    const rMotor = new THREE.Mesh(new THREE.BoxGeometry(185, 165, 145), ST.mats.edu);
    rMotor.position.set(0, yR + 225, 215);
    const rCyl = new THREE.Mesh(new THREE.CylinderGeometry(64, 64, 185, 16), ST.mats.edu);
    rCyl.rotation.z = Math.PI / 2;
    rCyl.position.set(0, yR + 225, 215);
    const rDiff = new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 104, 14), ST.mats.darkTrim);
    rDiff.rotation.z = Math.PI / 2;
    rDiff.position.set(0, yR, 232); // compact differential housing cleanly clear of rear springs/dampers!
    const rInv = new THREE.Mesh(new THREE.BoxGeometry(165, 115, 52), ST.mats.darkTrim);
    rInv.position.set(0, yR + 245, 315);
    powertrainGroup.add(rMotor, rCyl, rDiff, rInv);
    ST.carRoot.add(powertrainGroup);

    // Steering Rack, Column & Rotating Butterfly Steering Wheel
    const steerGroup = new THREE.Group();
    const rackY = hpF.RACK[1] + yF;
    const rackZ = hpF.RACK[2];
    const rackHousing = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, Math.min(285, fRackX * 1.65), 14), ST.mats.darkTrim);
    rackHousing.rotation.z = Math.PI / 2;
    rackHousing.position.set(0, rackY, rackZ);
    const rackRod = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, hpF.RACK[0] * 2, 12), ST.mats.aluminum);
    rackRod.rotation.z = Math.PI / 2;
    rackRod.position.set(0, rackY, rackZ);
    steerGroup.add(rackHousing, rackRod);

    const pPinion = [0, rackY + 25, rackZ + 45];
    const pUJoint = [0, yF - 205, rackZ + 160];
    const pWheelC = [0, yF - 370, rackZ + 255];
    addTube(steerGroup, pPinion, pUJoint, 10, ST.mats.aluminum);
    addTube(steerGroup, pUJoint, pWheelC, 12, ST.mats.aluminum);

    // Butterfly steering wheel assembly aligned to column axis
    const swPivot = new THREE.Group();
    swPivot.position.set(pWheelC[0], pWheelC[1], pWheelC[2]);
    const colDir = new THREE.Vector3(pWheelC[0] - pUJoint[0], pWheelC[1] - pUJoint[1], pWheelC[2] - pUJoint[2]).normalize();
    swPivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), colDir);

    const swSpin = new THREE.Group();
    const swPlate = new THREE.Mesh(new THREE.BoxGeometry(265, 130, 14), ST.mats.carbon);
    const swGripL = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 108, 12), ST.mats.darkTrim);
    swGripL.position.set(-128, 0, 4);
    const swGripR = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 108, 12), ST.mats.darkTrim);
    swGripR.position.set(128, 0, 4);
    const swDash = new THREE.Mesh(new THREE.BoxGeometry(78, 44, 8), new THREE.MeshBasicMaterial({ color: 0x0ea5e9 }));
    swDash.position.set(0, 26, 7);
    const swHub = new THREE.Mesh(new THREE.CylinderGeometry(26, 26, 32, 14), ST.mats.pushrod);
    swHub.rotation.x = Math.PI / 2;
    swHub.position.set(0, 0, -14);
    swSpin.add(swPlate, swGripL, swGripR, swDash, swHub);
    swPivot.add(swSpin);
    steerGroup.add(swPivot);
    ST.carRoot.add(steerGroup);

    // ------------------------------------------------------------------------
    // 9. 四轮独立悬架 + 摇臂推杆 + 螺旋弹簧 + ARB + 受力叠层
    // ------------------------------------------------------------------------
    const corners = buildSuspensionCorners(unitCyl, unitSphere, { isFormula: true });
    const { arbGrp, arbs } = buildArbAssemblies(unitCyl);
    const rcOverlay = buildRcOverlay(unitSphere);

    ST.parts = {
      vehicleType: "formula",
      isOpenFrame: false,
      aeroBodyGroup, paintMeshes, carbonMeshes, accentMeshes,
      driverGroup, rwFlap2M, rwFlap2BaseY: rwY - 146, rwFlap2BaseZ: rwZ + 118,
      frameGroup, fFront, fSide, fMain, fRear,
      powertrainGroup, steerGroup, rackRod, swSpin,
      arbGrp, arbs, rcOverlay,
      corners
    };
    ST.carKey = buildCarKey();
    applyMaterialModes();
  }


  function buildBajaCar() {
    clearGroup(ST.carRoot);

    const CS = (typeof getCarS === "function" ? getCarS() : null) || S;
    const wb = CS.wb || 1400;
    const yF = wb * 0.5;
    const yR = -wb * 0.5;
    const hpF = CS.front.hp, hpR = CS.rear.hp;
    const unitCyl = createUnitCylinder();
    const unitSphere = new THREE.SphereGeometry(1, 12, 10);

    const aeroBodyGroup = new THREE.Group();
    const paintMeshes = [], carbonMeshes = [], accentMeshes = [];
    const addBody = (geo, mat, list) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      aeroBodyGroup.add(m);
      if (list) list.push(m);
      return m;
    };

    // Parameterized clearances derived from hardpoints so coilovers & arms never clip cage
    const fLcaX = Math.min(Math.abs(hpF.LCA_F[0]), Math.abs(hpF.LCA_R[0]));
    const rLcaX = Math.min(Math.abs(hpR.LCA_F[0]), Math.abs(hpR.LCA_R[0]));
    const fRailX = Math.max(115, fLcaX - 18);
    const rRailX = Math.max(115, rLcaX - 18);
    const fDmpX = Math.abs(hpF.DMP_BODY[0]), fDmpY = yF + hpF.DMP_BODY[1], fDmpZ = hpF.DMP_BODY[2];
    const rDmpX = Math.abs(hpR.DMP_BODY[0]), rDmpY = yR + hpR.DMP_BODY[1], rDmpZ = hpR.DMP_BODY[2];
    const zBelly = Math.min(165, hpF.LCA_F[2] - 12, hpR.LCA_F[2] - 12);
    const wCock = 345;
    const zRoof = 1145;
    const Y_fw = yF - 210, Y_brow = yF - 380, Y_b = yR + 350, Y_eng = yR - 290;

    // 1. Baja Bottom Belly Skid Plate ONLY (clean open-cage look: no nose/side/roof body panels, no rear black blocks)
    const skidPts = [
      superSectionRing(yF + 370, 110, 212, 226, 2.6, 2.6, 16),
      superSectionRing(yF + 140, fRailX - 4, zBelly - 12, zBelly + 2, 2.6, 2.6, 16),
      superSectionRing(Y_fw,     268, zBelly - 12, zBelly + 2, 2.6, 2.6, 16),
      superSectionRing(Y_b,      wCock - 8, zBelly - 12, zBelly + 2, 2.6, 2.6, 16),
      superSectionRing(yR,       rRailX - 4, zBelly - 4, zBelly + 10, 2.6, 2.6, 16),
      superSectionRing(Y_eng + 10, 178, 246, 260, 2.6, 2.6, 16)
    ];
    addBody(buildLoftGeometry(skidPts, true), ST.mats.skid, carbonMeshes);

    // Compact LED lightbar mounted flush on the front roof brow bar + rear brake light on tail bar
    const isTrophy = (typeof CS !== "undefined" && CS && CS.vehicleType === "trophy_truck");
    addBoxMesh(aeroBodyGroup, [0, Y_brow + 14, zRoof + 8], [isTrophy ? 520 : 380, 36, 30], ST.mats.darkTrim);
    addBoxMesh(aeroBodyGroup, [0, Y_brow + 34, zRoof + 8], [isTrophy ? 490 : 350, 10, 18], ST.mats.headlight);
    addBoxMesh(aeroBodyGroup, [0, Y_eng - 12, 495], [130, 14, 28], ST.mats.rainLight);
    if (isTrophy) {
      // Wide Trophy Truck Fiberglass Fenders, Rear Angled Spare Carrier & Twin Bypass Reservoirs
      for (const sx of [-1, 1]) {
        addBoxMesh(aeroBodyGroup, [sx * 790, yF - 10, 745], [220, 620, 42], ST.mats.paint);
        addBoxMesh(aeroBodyGroup, [sx * 810, yR + 10, 765], [220, 640, 42], ST.mats.paint);
        addBoxMesh(aeroBodyGroup, [sx * 490, (yF + yR) * 0.5, 560], [55, 1280, 290], ST.mats.paint);
      }
      const spT = new THREE.Mesh(new THREE.CylinderGeometry(330, 330, 220, 20), ST.mats.darkTrim);
      spT.rotation.z = Math.PI / 2;
      spT.rotation.y = Math.PI / 2;
      spT.rotation.x = 0.52;
      spT.position.set(0, yR - 140, 680);
      aeroBodyGroup.add(spT);
    }
    ST.carRoot.add(aeroBodyGroup);

    // 2. Exposed Tubular Steel Spaceframe Roll Cage (always visible when frame_main on)
    const frameGroup = new THREE.Group();
    const fFront = new THREE.Group();
    const fSide = new THREE.Group();
    const fMain = new THREE.Group();
    const fRear = new THREE.Group();

    const FBL = [-fRailX, yF + 140, zBelly], FBR = [fRailX, yF + 140, zBelly];
    const FTL = [-fRailX - 25, yF + 120, 405], FTR = [fRailX + 25, yF + 120, 405];
    const NOSE_BL = [-115, yF + 375, 225], NOSE_BR = [115, yF + 375, 225];
    const NOSE_TL = [-105, yF + 355, 390], NOSE_TR = [105, yF + 355, 390];
    const FST_L = [-fDmpX, fDmpY, fDmpZ], FST_R = [fDmpX, fDmpY, fDmpZ];

    const FW_BL = [-275, Y_fw, zBelly], FW_BR = [275, Y_fw, zBelly];
    const FW_TL = [-270, Y_fw, 640], FW_TR = [270, Y_fw, 640];
    const BRW_L = [-285, Y_brow, zRoof - 10], BRW_R = [285, Y_brow, zRoof - 10];
    const MH_TL = [-300, Y_b, zRoof], MH_TR = [300, Y_b, zRoof];
    const MH_ML = [-wCock, Y_b, 560], MH_MR = [wCock, Y_b, 560];
    const MH_BL = [-wCock, Y_b, zBelly], MH_BR = [wCock, Y_b, zBelly];
    const NERF_FL = [-wCock - 85, Y_fw - 55, 240], NERF_FR = [wCock + 85, Y_fw - 55, 240];
    const NERF_RL = [-wCock - 85, Y_b - 20, 240], NERF_RR = [wCock + 85, Y_b - 20, 240];

    const RST_L = [-rDmpX, rDmpY, rDmpZ], RST_R = [rDmpX, rDmpY, rDmpZ];
    const RBL = [-rRailX, yR, zBelly + 10], RBR = [rRailX, yR, zBelly + 10];
    const ENG_TL = [-190, Y_eng, 495], ENG_TR = [190, Y_eng, 495];
    const ENG_BL = [-185, Y_eng, 260], ENG_BR = [185, Y_eng, 260];

    [
      [NOSE_BL, NOSE_BR, 14], [NOSE_TL, NOSE_TR, 14], [NOSE_BL, NOSE_TL, 14], [NOSE_BR, NOSE_TR, 14],
      [NOSE_BL, FBL, 13], [NOSE_BR, FBR, 13], [NOSE_TL, FTL, 12], [NOSE_TR, FTR, 12],
      [FBL, FBR, 13], [FTL, FTR, 12], [FBL, FTL, 12], [FBR, FTR, 12],
      [FTL, FST_L, 12], [FTR, FST_R, 12], [FBL, FST_L, 11], [FBR, FST_R, 11],
      [FST_L, FST_R, 14], [FST_L, FW_TL, 13], [FST_R, FW_TR, 13],
      [FBL, FW_BL, 14], [FBR, FW_BR, 14]
    ].forEach(t => addTubeMesh(fFront, unitCyl, t[0], t[1], t[2], ST.mats.steelTube));

    [
      [FW_BL, FW_BR, 14], [FW_TL, FW_TR, 14], [FW_BL, FW_TL, 14], [FW_BR, FW_TR, 14],
      [FW_TL, BRW_L, 15], [FW_TR, BRW_R, 15], [BRW_L, BRW_R, 15],
      [BRW_L, MH_TL, 16], [BRW_R, MH_TR, 16], [BRW_L, MH_TR, 10],
      [MH_TL, MH_TR, 17], [MH_TL, MH_ML, 16], [MH_TR, MH_MR, 16],
      [MH_ML, MH_BL, 16], [MH_MR, MH_BR, 16], [MH_BL, MH_BR, 15],
      [MH_ML, MH_MR, 14], [FW_BL, MH_BL, 15], [FW_BR, MH_BR, 15],
      [FW_TL, MH_ML, 12], [FW_TR, MH_MR, 12]
    ].forEach(t => addTubeMesh(fMain, unitCyl, t[0], t[1], t[2], ST.mats.steelTube));

    [
      [FW_BL, NERF_FL, 13], [MH_BL, NERF_RL, 13], [NERF_FL, NERF_RL, 15],
      [FW_BR, NERF_FR, 13], [MH_BR, NERF_RR, 13], [NERF_FR, NERF_RR, 15],
      [NERF_FL, FW_TL, 10], [NERF_FR, FW_TR, 10]
    ].forEach(t => addTubeMesh(fSide, unitCyl, t[0], t[1], t[2], ST.mats.steelTube));

    [
      [MH_TL, RST_L, 14], [MH_TR, RST_R, 14], [MH_BL, RBL, 14], [MH_BR, RBR, 14],
      [MH_ML, ENG_TL, 12], [MH_MR, ENG_TR, 12],
      [RST_L, RST_R, 14], [RBL, RBR, 13], [RBL, RST_L, 12], [RBR, RST_R, 12],
      [RST_L, ENG_TL, 12], [RST_R, ENG_TR, 12], [RBL, ENG_BL, 12], [RBR, ENG_BR, 12],
      [ENG_TL, ENG_TR, 13], [ENG_BL, ENG_BR, 13], [ENG_TL, ENG_BL, 12], [ENG_TR, ENG_BR, 12],
      [ENG_TL, ENG_BR, 9]
    ].forEach(t => addTubeMesh(fRear, unitCyl, t[0], t[1], t[2], ST.mats.steelTube));

    frameGroup.add(fFront, fSide, fMain, fRear);
    ST.carRoot.add(frameGroup);

    // 3. Sculpted Baja Racing Bucket Seat (NO spherical driver figure)
    const driverGroup = new THREE.Group();
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(310, 44, 470), ST.mats.darkTrim);
    seatBack.position.set(0, Y_b + 100, zBelly + 255);
    seatBack.rotation.x = -0.25;
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(310, 320, 44), ST.mats.darkTrim);
    seatBase.position.set(0, Y_b + 240, zBelly + 40);
    const headRest = new THREE.Mesh(new THREE.BoxGeometry(195, 42, 115), ST.mats.carbon);
    headRest.position.set(0, Y_b + 35, zBelly + 505);
    headRest.rotation.x = -0.18;
    for (const sx of [-1, 1]) {
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(34, 105, 390), ST.mats.carbon);
      bolster.position.set(sx * 162, Y_b + 145, zBelly + 240);
      bolster.rotation.x = -0.25;
      const thigh = new THREE.Mesh(new THREE.BoxGeometry(34, 290, 82), ST.mats.carbon);
      thigh.position.set(sx * 162, Y_b + 255, zBelly + 72);
      aeroBodyGroup.add(bolster, thigh);
    }
    aeroBodyGroup.add(seatBack, seatBase, headRest);
    ST.carRoot.add(driverGroup);

    // 4. Baja Engine / CVT / Rear Differential Powertrain (compact, clear of springs & arms)
    const powertrainGroup = new THREE.Group();
    addBoxMesh(powertrainGroup, [0, yR + 125, 295], [200, 225, 200], ST.mats.edu);
    addBoxMesh(powertrainGroup, [-118, yR + 65, 290], [56, 255, 138], ST.mats.darkTrim);
    const diffC = new THREE.Mesh(new THREE.CylinderGeometry(48, 48, 120, 14), ST.mats.darkTrim);
    diffC.rotation.z = Math.PI / 2;
    diffC.position.set(0, yR, 275);
    powertrainGroup.add(diffC);
    addTubeMesh(powertrainGroup, unitCyl, [60, yR + 30, 355], [105, Y_eng + 30, 390], 20, ST.mats.aluminum);
    ST.carRoot.add(powertrainGroup);

    // 5. Steering Rack & Clear 3-Spoke Circular Off-road Steering Wheel
    const steerGroup = new THREE.Group();
    const rackY = yF + hpF.RACK[1], rackZ = hpF.RACK[2];
    const rHousing = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, Math.min(260, Math.abs(hpF.RACK[0]) * 1.6), 14), ST.mats.darkTrim);
    rHousing.rotation.z = Math.PI / 2;
    rHousing.position.set(0, rackY, rackZ);
    const rackRod = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, hpF.RACK[0] * 2, 12), ST.mats.aluminum);
    rackRod.rotation.z = Math.PI / 2;
    rackRod.position.set(0, rackY, rackZ);
    steerGroup.add(rHousing, rackRod);
    const pPin = [0, rackY + 10, rackZ + 38], pWhl = [0, Y_fw - 205, 610];
    addTubeMesh(steerGroup, unitCyl, pPin, pWhl, 11, ST.mats.aluminum);
    const swPivot = new THREE.Group();
    swPivot.position.set(pWhl[0], pWhl[1], pWhl[2]);
    // Orient steering wheel cleanly toward driver (~22 deg tilt from vertical)
    const wheelNorm = new THREE.Vector3(0, -0.92, 0.39).normalize();
    swPivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), wheelNorm);
    const swSpin = new THREE.Group();
    const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(132, 14, 12, 32), ST.mats.darkTrim);
    const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(36, 36, 22, 16), ST.mats.carbon);
    hubCap.rotation.x = Math.PI / 2;
    const barH = new THREE.Mesh(new THREE.BoxGeometry(245, 22, 10), ST.mats.aluminum);
    const barV = new THREE.Mesh(new THREE.BoxGeometry(22, 122, 10), ST.mats.aluminum);
    barV.position.set(0, -60, 0);
    const topBand = new THREE.Mesh(new THREE.BoxGeometry(20, 18, 30), ST.mats.rainLight);
    topBand.position.set(0, 132, 0);
    swSpin.add(rimTorus, hubCap, barH, barV, topBand);
    swPivot.add(swSpin);
    steerGroup.add(swPivot);
    ST.carRoot.add(steerGroup);

    const corners = buildSuspensionCorners(unitCyl, unitSphere, { isBaja: true });
    const { arbGrp, arbs } = buildArbAssemblies(unitCyl);
    const rcOverlay = buildRcOverlay(unitSphere);

    ST.parts = {
      vehicleType: "baja",
      isOpenFrame: true,
      aeroBodyGroup, paintMeshes, carbonMeshes, accentMeshes,
      driverGroup, rwFlap2M: null, rwFlap2BaseY: 0, rwFlap2BaseZ: 0,
      frameGroup, fFront, fSide, fMain, fRear,
      powertrainGroup, steerGroup, rackRod, swSpin,
      arbGrp, arbs, rcOverlay,
      corners
    };
    ST.carKey = buildCarKey();
    applyMaterialModes();
  }


  function buildGT3Car() {
    clearGroup(ST.carRoot);

    const CS = (typeof getCarS === "function" ? getCarS() : null) || S;
    const isSport = CS.vehicleType === "gt3_sport";
    const isLMP = CS.vehicleType === "lmp_hybrid";
    const isDrift = CS.vehicleType === "drift_v8";
    const wb = CS.wb || 2600;
    const yF = wb * 0.5, yR = -wb * 0.5;
    const hpF = CS.front.hp, hpR = CS.rear.hp;
    const tRf = CS.front.tire.R || 300, tWf = CS.front.tire.W || 265;
    const tRr = CS.rear.tire.R || 310, tWr = CS.rear.tire.W || 285;
    const wcXf = Math.abs(hpF.WC[0]), wcXr = Math.abs(hpR.WC[0]);
    const wcZf = hpF.WC[2] || tRf, wcZr = hpR.WC[2] || tRr;

    const unitCyl = createUnitCylinder();
    const unitSphere = new THREE.SphereGeometry(1, 12, 10);

    const aeroBodyGroup = new THREE.Group();
    const paintMeshes = [], carbonMeshes = [], accentMeshes = [];
    const addBody = (geo, mat, list) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      aeroBodyGroup.add(m);
      if (list) list.push(m);
      return m;
    };

    // Tire-derived widebody clearances: outer fenders wrap cleanly outside tire face, wheelwells clear inside
    const halfBodyF = Math.max(wcXf + tWf * 0.5 + (isSport ? 20 : 32), 910);
    const halfBodyR = Math.max(wcXr + tWr * 0.5 + (isSport ? 24 : 38), 945);
    const fWellRx = Math.min(wcXf - tWf * 0.5 - 88, 515);
    const rWellRx = Math.min(wcXr - tWr * 0.5 - 75, 530);
    const rArchF = tRf + 38;
    const rArchR = tRr + 38;
    const Y_nose = yF + 820, Y_tail = yR - 635;
    const zRoofMax = isSport ? 1245 : 1215;

    // 1. Dense Clustered Longitudinal Stations (ultra-smooth circular wheel arches + nose/tail curves)
    const addSpan = (arr, y0, y1, n) => {
      for (let i = 0; i < n; i++) arr.push(y0 + (y1 - y0) * (i / n));
    };
    const ys = [];
    const fA0 = Math.min(Y_nose - 80, yF + rArchF + 38);
    const fA1 = yF - rArchF - 38;
    const rA0 = yR + rArchR + 38;
    const rA1 = Math.max(Y_tail + 80, yR - rArchR - 38);
    addSpan(ys, Y_nose, fA0, 9);
    addSpan(ys, fA0, fA1, 18);
    addSpan(ys, fA1, rA0, 14);
    addSpan(ys, rA0, rA1, 18);
    addSpan(ys, rA1, Y_tail, 7);
    ys.push(Y_tail);

    const ringCfg = {
      isSport, yF, yR, wcZf, wcZr, rArchF, rArchR,
      halfBodyF, halfBodyR, fWellRx, rWellRx,
      yNose: Y_nose, yTail: Y_tail, zRoofMax
    };
    const secData = ys.map(y => gt3SectionRing(y, ringCfg));
    const rings = secData.map(d => d.pts);
    const yWs = yF - 470, yRfF = yF - 930, yRfR = yR + 500, yTailDeck = yR - 280;

    const bodyGeo = buildMultiMatLoftGeometry(rings, true, (r, q, n) => {
      const ym = (secData[r].meta.y + secData[r + 1].meta.y) * 0.5;
      const arch = Math.max(secData[r].meta.arch, secData[r + 1].meta.arch);
      const halfN = n / 2;
      const symIdx = q < halfN ? q : (n - 1 - q);
      // Flat floor pan & inner wheelwell arch liner
      if (symIdx <= 2) return 2;
      if (arch > 0.12 && symIdx <= 4) return 2;
      // Flush lower rocker molding strip (body-integrated, no detached floating black plank)
      if (arch <= 0.12 && symIdx === 3) return 1;
      // Panoramic windshield, side coupe windows, and tapered C-pillar fastback glass
      if (ym < yWs - 15 && ym > yTailDeck + 45) {
        if (ym > yRfF - 15 && symIdx >= 8) return 4; // wraparound raked windshield
        if (ym <= yRfF - 15 && ym >= yRfR + 10 && symIdx >= 8 && symIdx <= 10) return 4; // side coupe windows
        if (ym < yRfR + 10 && ym > yTailDeck + 115 && symIdx >= 9 && symIdx <= 10) return 4; // smooth C-pillar quarter glass
        if (ym < yRfR + 10 && ym > yTailDeck + 70 && symIdx >= 11) return 4; // fastback rear glass
      }
      // Subtle AMG GT3 center racing stripe along hood & roof (only in Race mode)
      if (!isSport && symIdx >= 12 && (ym > yWs + 20 || (ym < yRfF - 10 && ym > yRfR + 10))) return 3;
      return 0;
    }, [0, 2]);
    const bodyMesh = addBody(bodyGeo, [ST.mats.paint, ST.mats.carbon, ST.mats.darkTrim, ST.mats.accent, ST.mats.glass], paintMeshes);
    bodyMesh.castShadow = true;

    // 2. Mercedes-AMG GT3 Signature Panamericana Elliptical Grille, Brake Ducts & Swept LED Headlights
    // Build curved column segments proud of the painted nose bumper (clean mouth border on white nose)
    for (let k = -5; k <= 5; k++) {
      const gx = k * 52;
      const ellipseH = Math.sqrt(Math.max(0.35, 1 - Math.pow(gx / 305, 2)));
      const backH = 166 * ellipseH;
      const bowY = Y_nose + 4 - 0.00018 * gx * gx;
      const backCol = new THREE.Mesh(new THREE.BoxGeometry(54, 14, backH), ST.mats.darkTrim);
      backCol.position.set(gx, bowY, 302);
      aeroBodyGroup.add(backCol);

      const slat = new THREE.Mesh(new THREE.BoxGeometry(10, 10, backH - 12), ST.mats.aluminum);
      slat.position.set(gx, bowY + 6, 302);
      aeroBodyGroup.add(slat);
    }
    // Lower central splitter cooling slot contoured cleanly across the lower painted bumper
    for (let k = -4; k <= 4; k++) {
      const gx = k * 64;
      const bowY = Y_nose + 2 - 0.00016 * gx * gx;
      const lowSeg = new THREE.Mesh(new THREE.BoxGeometry(66, 12, 54), ST.mats.darkTrim);
      lowSeg.position.set(gx, bowY, 166);
      aeroBodyGroup.add(lowSeg);
    }
    // Center circular metallic emblem ring & 3-pointed star spokes
    const emblemGrp = new THREE.Group();
    emblemGrp.position.set(0, Y_nose + 12, 304);
    emblemGrp.rotation.x = Math.PI / 2;
    const embRing = new THREE.Mesh(new THREE.TorusGeometry(54, 6.0, 10, 28), ST.mats.aluminum);
    emblemGrp.add(embRing);
    for (let s = 0; s < 3; s++) {
      const ang = (s * 2 * Math.PI) / 3 + Math.PI / 2;
      const spk = new THREE.Mesh(new THREE.BoxGeometry(8.5, 47, 8), ST.mats.aluminum);
      spk.position.set(Math.cos(ang) * 23, Math.sin(ang) * 23, 0);
      spk.rotation.z = ang - Math.PI / 2;
      emblemGrp.add(spk);
    }
    aeroBodyGroup.add(emblemGrp);

    // Swept LED headlights (seated flush on sculpted fender slope), brake ducts, louvers, mirrors & side exhaust
    const yHead = Y_nose - 210;
    const sHead = gt3SectionRing(yHead, ringCfg).meta;
    for (const sx of [-1, 1]) {
      // Flanking lower bumper brake-cooling ducts tucked behind curved nose corners
      addBoxMesh(aeroBodyGroup, [sx * 440, Y_nose - 105, 178], [160, 18, 62], ST.mats.darkTrim, [0, 0, -sx * 0.42]);

      // Swept AMG GT3 headlight cluster seated smoothly on outer hood shoulder
      const hx = sx * sHead.rxMax * 0.72;
      const hz = sHead.zBelt - 2;
      addBoxMesh(aeroBodyGroup, [hx, yHead, hz], [176, 128, 32], ST.mats.darkTrim, [0.27, sx * 0.14, -sx * 0.36]);
      addBoxMesh(aeroBodyGroup, [hx - sx * 4, yHead + 14, hz + 10], [160, 30, 18], ST.mats.headlight, [0.27, sx * 0.14, -sx * 0.36]);

      // AMG GT3 front fender top louver vents (5 flush carbon gills over each front arch)
      if (!isSport) {
        for (let g = 0; g < 5; g++) {
          const gy = yF + 110 - g * 58;
          const sInfo = gt3SectionRing(gy, ringCfg).meta;
          addBoxMesh(
            aeroBodyGroup,
            [sx * (sInfo.rxMax * 0.78), gy, sInfo.zBelt + 6],
            [118, 22, 10],
            ST.mats.darkTrim,
            [0.06, sx * 0.12, -sx * 0.18]
          );
        }
      }

      // Sculpted aerodynamic teardrop side mirrors connected cleanly on stalks
      const mirBase = [sx * (halfBodyF * 0.78), yWs - 140, 765];
      const mirTip = [sx * (halfBodyF * 0.98), yWs - 175, 818];
      addTubeMesh(aeroBodyGroup, unitCyl, mirBase, mirTip, 11, ST.mats.carbon);
      const mirPod = new THREE.Mesh(new THREE.SphereGeometry(48, 14, 12), ST.mats.paint);
      mirPod.scale.set(1.45, 1.05, 0.72);
      mirPod.position.set(mirTip[0], mirTip[1], mirTip[2]);
      mirPod.castShadow = true;
      aeroBodyGroup.add(mirPod);
      paintMeshes.push(mirPod);

      // Side-exit metallic exhaust port tucked cleanly at lower sill behind front wheel
      const exh = new THREE.Mesh(new THREE.CylinderGeometry(18, 18, 36, 12), ST.mats.aluminum);
      exh.rotation.z = Math.PI / 2;
      exh.position.set(sx * (halfBodyF - 40), yF - rArchF - 145, 125);
      aeroBodyGroup.add(exh);

      // Slim horizontal rear LED taillights
      addBoxMesh(aeroBodyGroup, [sx * 545, Y_tail - 2, 765], [340, 20, 32], ST.mats.rainLight, [0, 0, sx * 0.06]);
    }

    // Central recessed AMG hood extractor louver (flush on hood surface)
    const hoodMid = gt3SectionRing(yF + 20, ringCfg).meta;
    addBoxMesh(aeroBodyGroup, [0, yF + 20, hoodMid.zCrown - 2], [440, 230, 14], ST.mats.darkTrim, [0.12, 0, 0]);

    // Clean integrated rear diffuser strakes strictly tucked inside rear under-bumper contour
    for (let k = -2; k <= 2; k++) {
      addBoxMesh(aeroBodyGroup, [k * 215, Y_tail + 165, 152], [12, 260, 96], ST.mats.carbon);
    }

    // 3. GT3 Swan-Neck Wing vs GT3 Sport Subtle Ducktail Lip
    let rwFlap2M = null;
    let rwFlap2BaseY = 0, rwFlap2BaseZ = 0;
    if (!isSport) {
      const rwY = isDrift ? (yR - 640) : (isLMP ? (yR - 630) : (yR - 610));
      const rwZ = isDrift ? 1245 : (isLMP ? 1055 : 1135);
      const rwSpan = isDrift ? 1880 : (isLMP ? 1920 : 1780);
      const rwChord = isLMP ? 310 : 255;
      const rwMainGeo = makeAirfoilGeo(rwChord, 28, 16, 10, rwSpan);
      addBody(rwMainGeo, ST.mats.carbon, carbonMeshes).position.set(0, rwY, rwZ);

      const flapGeo = makeAirfoilGeo(isLMP ? 130 : 105, 13, 10, 22, rwSpan - 20);
      rwFlap2M = addBody(flapGeo, ST.mats.accent, accentMeshes);
      rwFlap2BaseY = rwY - (isLMP ? 205 : 168);
      rwFlap2BaseZ = rwZ + 48;
      rwFlap2M.position.set(0, rwFlap2BaseY, rwFlap2BaseZ);

      const pylonPts = [[rwY + 170, 770], [rwY + 82, rwZ + 44], [rwY - 38, rwZ + 44], [rwY + 42, 770]];
      for (const sx of [-1, 1]) {
        const py = addBody(makeExtrudedPlateYZ(pylonPts, 14), ST.mats.carbon, carbonMeshes);
        py.position.x = sx * 310;
        const epPts = [[rwY + 125, rwZ - 55], [rwY - 245, rwZ - 38], [rwY - 255, rwZ + 122], [rwY + 115, rwZ + 72]];
        const ep = addBody(makeExtrudedPlateYZ(epPts, 10), ST.mats.carbon, carbonMeshes);
        ep.position.x = sx * (rwSpan * 0.5 + 5);
      }
      if (isLMP) {
        // Towering Le Mans Central Dorsal Shark Fin + Front KERS HV Housing
        const finPts = [[yR + 480, zRoofMax - 20], [rwY + 120, rwZ - 20], [rwY + 120, rwZ + 65], [yR + 260, zRoofMax + 110]];
        const sharkFin = addBody(makeExtrudedPlateYZ(finPts, 18), ST.mats.carbon, carbonMeshes);
        sharkFin.position.x = 0;
        addBoxMesh(aeroBodyGroup, [0, yF, 215], [320, 280, 140], ST.mats.accent);
      }
      if (isDrift) {
        // Bold Twin Rear Burnt-Metal Drift Exhaust Cannon Tips
        for (const sx of [-1, 1]) {
          addTubeMesh(aeroBodyGroup, unitCyl, [sx * 280, Y_tail + 120, 200], [sx * 310, Y_tail - 115, 225], 34, ST.mats.aluminum);
        }
      }
    } else {
      const lipGeo = makeAirfoilGeo(135, 18, 12, 7, 1440);
      addBody(lipGeo, ST.mats.carbon, carbonMeshes).position.set(0, yR - 595, 865);
    }

    // 4. Clean Interior Cockpit (Recessed Dark Dashboard + Carbon Bucket Seat — NO spherical driver!)
    const Y_fh = yF - 460, Y_b = yR + 460;
    addBoxMesh(aeroBodyGroup, [0, Y_fh - 355, 595], [860, 165, 85], ST.mats.darkTrim);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(360, 48, 520), ST.mats.darkTrim);
    seatBack.position.set(-295, Y_b + 130, 505);
    seatBack.rotation.x = -0.22;
    const seatBase = new THREE.Mesh(new THREE.BoxGeometry(360, 360, 48), ST.mats.darkTrim);
    seatBase.position.set(-295, Y_b + 285, 260);
    aeroBodyGroup.add(seatBack, seatBase);
    ST.carRoot.add(aeroBodyGroup);

    // 5. Internal Rollcage & Front/Rear Subframes (kept strictly inside greenhouse envelope)
    const frameGroup = new THREE.Group();
    const fFront = new THREE.Group(), fSide = new THREE.Group(), fMain = new THREE.Group(), fRear = new THREE.Group();
    const fSubX = Math.max(210, hpF.LCA_F[0] - 15), rSubX = Math.max(210, hpR.LCA_F[0] - 15);
    [
      [[-fSubX, yF + 260, 155], [fSubX, yF + 260, 155], 16],
      [[-fSubX, yF + 260, 155], [-fSubX, Y_fh, 130], 16], [[fSubX, yF + 260, 155], [fSubX, Y_fh, 130], 16],
      [[-hpF.DMP_BODY[0], yF, hpF.DMP_BODY[2]], [hpF.DMP_BODY[0], yF, hpF.DMP_BODY[2]], 15],
      [[-fSubX, yF + 240, 155], [-hpF.DMP_BODY[0], yF, hpF.DMP_BODY[2]], 13],
      [[fSubX, yF + 240, 155], [hpF.DMP_BODY[0], yF, hpF.DMP_BODY[2]], 13]
    ].forEach(t => addTubeMesh(fFront, unitCyl, t[0], t[1], t[2], ST.mats.steelTube));
    [
      [[-540, Y_fh, 130], [-540, Y_b, 130], 16], [[540, Y_fh, 130], [540, Y_b, 130], 16],
      [[-510, Y_fh, 720], [-470, Y_b, zRoofMax - 70], 15], [[510, Y_fh, 720], [470, Y_b, zRoofMax - 70], 15],
      [[-470, Y_b, zRoofMax - 70], [470, Y_b, zRoofMax - 70], 16],
      [[-470, Y_b, zRoofMax - 70], [-540, Y_b, 130], 16], [[470, Y_b, zRoofMax - 70], [540, Y_b, 130], 16]
    ].forEach(t => addTubeMesh(fMain, unitCyl, t[0], t[1], t[2], ST.mats.steelTube));
    [
      [[-540, Y_fh, 290], [-540, Y_b, 430], 14], [[540, Y_fh, 290], [540, Y_b, 430], 14]
    ].forEach(t => addTubeMesh(fSide, unitCyl, t[0], t[1], t[2], ST.mats.steelTube));
    [
      [[-rSubX, Y_b, 130], [-rSubX, yR - 260, 180], 16], [[rSubX, Y_b, 130], [rSubX, yR - 260, 180], 16],
      [[-hpR.DMP_BODY[0], yR, hpR.DMP_BODY[2]], [hpR.DMP_BODY[0], yR, hpR.DMP_BODY[2]], 15],
      [[-470, Y_b, zRoofMax - 70], [-hpR.DMP_BODY[0], yR, hpR.DMP_BODY[2]], 13],
      [[470, Y_b, zRoofMax - 70], [hpR.DMP_BODY[0], yR, hpR.DMP_BODY[2]], 13]
    ].forEach(t => addTubeMesh(fRear, unitCyl, t[0], t[1], t[2], ST.mats.steelTube));
    frameGroup.add(fFront, fSide, fMain, fRear);
    ST.carRoot.add(frameGroup);

    // 6. Empty driverGroup (NO driver sphere) + Front-Mid V8 Powertrain + Proper GT3 Racing Steering Wheel
    const driverGroup = new THREE.Group();
    ST.carRoot.add(driverGroup);

    const powertrainGroup = new THREE.Group();
    addBoxMesh(powertrainGroup, [0, yF - 90, 320], [340, 520, 310], ST.mats.edu);
    addBoxMesh(powertrainGroup, [0, yR + 120, 295], [260, 400, 215], ST.mats.darkTrim);
    addTubeMesh(powertrainGroup, unitCyl, [-160, yR - 200, 195], [-160, yR - 560, 195], 24, ST.mats.aluminum);
    addTubeMesh(powertrainGroup, unitCyl, [160, yR - 200, 195], [160, yR - 560, 195], 24, ST.mats.aluminum);
    ST.carRoot.add(powertrainGroup);

    const steerGroup = new THREE.Group();
    const rackY = yF + hpF.RACK[1], rackZ = hpF.RACK[2];
    const rHousing = new THREE.Mesh(new THREE.CylinderGeometry(18, 18, Math.min(340, Math.abs(hpF.RACK[0]) * 1.4), 14), ST.mats.darkTrim);
    rHousing.rotation.z = Math.PI / 2;
    rHousing.position.set(0, rackY, rackZ);
    const rackRod = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, hpF.RACK[0] * 2, 12), ST.mats.aluminum);
    rackRod.rotation.z = Math.PI / 2;
    rackRod.position.set(0, rackY, rackZ);
    steerGroup.add(rHousing, rackRod);
    const pPin = [-235, rackY, rackZ + 55], pWhl = [-295, Y_fh - 410, 710];
    addTubeMesh(steerGroup, unitCyl, pPin, pWhl, 12, ST.mats.aluminum);
    const swPivot = new THREE.Group();
    swPivot.position.set(pWhl[0], pWhl[1], pWhl[2]);
    // Orient steering wheel cleanly toward driver (~18 deg tilt from vertical)
    const gtWhlNorm = new THREE.Vector3(0, -0.95, 0.31).normalize();
    swPivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), gtWhlNorm);
    const swSpin = new THREE.Group();
    const gtRim = new THREE.Mesh(new THREE.TorusGeometry(132, 13, 12, 32), ST.mats.darkTrim);
    const gtHub = new THREE.Mesh(new THREE.CylinderGeometry(38, 38, 22, 16), ST.mats.carbon);
    gtHub.rotation.x = Math.PI / 2;
    const gtSpokeH = new THREE.Mesh(new THREE.BoxGeometry(245, 22, 10), ST.mats.aluminum);
    const gtSpokeV = new THREE.Mesh(new THREE.BoxGeometry(22, 122, 10), ST.mats.aluminum);
    gtSpokeV.position.set(0, -60, 0);
    const gtTopMark = new THREE.Mesh(new THREE.BoxGeometry(18, 18, 28), ST.mats.rainLight);
    gtTopMark.position.set(0, 132, 0);
    swSpin.add(gtRim, gtHub, gtSpokeH, gtSpokeV, gtTopMark);
    swPivot.add(swSpin);
    steerGroup.add(swPivot);
    ST.carRoot.add(steerGroup);

    const corners = buildSuspensionCorners(unitCyl, unitSphere, { isGT3: true });
    const { arbGrp, arbs } = buildArbAssemblies(unitCyl);
    const rcOverlay = buildRcOverlay(unitSphere);

    ST.parts = {
      vehicleType: CS.vehicleType,
      isOpenFrame: false,
      aeroBodyGroup, paintMeshes, carbonMeshes, accentMeshes,
      driverGroup, rwFlap2M, rwFlap2BaseY, rwFlap2BaseZ,
      frameGroup, fFront, fSide, fMain, fRear,
      powertrainGroup, steerGroup, rackRod, swSpin,
      arbGrp, arbs, rcOverlay,
      corners
    };
    ST.carKey = buildCarKey();
    applyMaterialModes();
  }


  Object.assign(NS.builders, {
    buildFormulaCar,
    buildBajaCar,
    buildGT3Car
  });
})(typeof window !== "undefined" ? window : globalThis);
