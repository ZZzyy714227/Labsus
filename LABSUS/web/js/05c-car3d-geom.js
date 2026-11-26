"use strict";
/* ============================================================================
   LABSUS · 05c-car3d-geom.js
   Three.js 参数化放样曲面、翼型、轮胎/轮毂与螺旋弹簧几何构建器
   依赖：05b-car3d-webgl.js 创建的 window._CAR3D_GL_NS
   ============================================================================ */

(function (global) {
  const NS = global._CAR3D_GL_NS;
  if (!NS) return;

  function buildLoftGeometry(rings, closedEnds) {
    const nR = rings.length;
    const nP = rings[0].length;
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let r = 0; r < nR; r++) {
      const v = nR > 1 ? r / (nR - 1) : 0;
      const ring = rings[r];
      for (let p = 0; p < nP; p++) {
        const pt = ring[p];
        positions.push(pt[0], pt[1], pt[2]);
        uvs.push(p / (nP - 1), v);
      }
    }

    for (let r = 0; r < nR - 1; r++) {
      for (let p = 0; p < nP; p++) {
        const pNext = (p + 1) % nP;
        const a = r * nP + p;
        const b = r * nP + pNext;
        const c = (r + 1) * nP + pNext;
        const d = (r + 1) * nP + p;
        indices.push(a, b, c, a, c, d);
      }
    }

    if (closedEnds) {
      const addCap = (ringIdx, reverse) => {
        const ring = rings[ringIdx];
        let cx = 0, cy = 0, cz = 0;
        for (let p = 0; p < nP; p++) { cx += ring[p][0]; cy += ring[p][1]; cz += ring[p][2]; }
        const centerIdx = positions.length / 3;
        positions.push(cx / nP, cy / nP, cz / nP);
        uvs.push(0.5, ringIdx === 0 ? 0 : 1);
        const base = ringIdx * nP;
        for (let p = 0; p < nP; p++) {
          const pNext = (p + 1) % nP;
          if (reverse) indices.push(centerIdx, base + pNext, base + p);
          else indices.push(centerIdx, base + p, base + pNext);
        }
      };
      addCap(0, true);
      addCap(nR - 1, false);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // Watertight multi-material loft builder: ONE continuous shared-vertex mesh with per-quad material groups (zero shell overlap!)
  function buildMultiMatLoftGeometry(rings, closedEnds, quadMatFn, capMats) {
    const nR = rings.length;
    const nP = rings[0].length;
    const stride = nP + 1; // duplicate ring[0] at col=nP for seamless UV wrap
    const positions = [];
    const uvs = [];

    for (let r = 0; r < nR; r++) {
      const ring = rings[r];
      const yCoord = ring[0][1];
      for (let c = 0; c <= nP; c++) {
        const pt = ring[c % nP];
        positions.push(pt[0], pt[1], pt[2]);
        uvs.push(c / nP, yCoord / 600);
      }
    }

    const buckets = [[], [], [], [], []];
    for (let r = 0; r < nR - 1; r++) {
      for (let p = 0; p < nP; p++) {
        const a = r * stride + p;
        const b = r * stride + p + 1;
        const c = (r + 1) * stride + p + 1;
        const d = (r + 1) * stride + p;
        const m = quadMatFn ? (quadMatFn(r, p, nP) || 0) : 0;
        while (buckets.length <= m) buckets.push([]);
        buckets[m].push(a, b, c, a, c, d);
      }
    }

    if (closedEnds) {
      const addCap = (ringIdx, reverse, matIdx) => {
        const ring = rings[ringIdx];
        let cx = 0, cy = 0, cz = 0;
        for (let p = 0; p < nP; p++) { cx += ring[p][0]; cy += ring[p][1]; cz += ring[p][2]; }
        const centerIdx = positions.length / 3;
        positions.push(cx / nP, cy / nP, cz / nP);
        uvs.push(0.5, cy / nP / 600);
        const base = ringIdx * stride;
        const bkt = buckets[matIdx || 0];
        for (let p = 0; p < nP; p++) {
          if (reverse) bkt.push(centerIdx, base + p + 1, base + p);
          else bkt.push(centerIdx, base + p, base + p + 1);
        }
      };
      addCap(0, true, capMats ? capMats[0] : 0);
      addCap(nR - 1, false, capMats ? capMats[1] : 0);
    }

    const indices = [];
    const geo = new THREE.BufferGeometry();
    for (let m = 0; m < buckets.length; m++) {
      if (buckets[m].length > 0) {
        geo.addGroup(indices.length, buckets[m].length, m);
        for (let i = 0; i < buckets[m].length; i++) indices.push(buckets[m][i]);
      }
    }

    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  // Unified 32-vertex monocoque cross-section ring: seamlessly morphs from closed nose -> open U-cockpit -> closed engine cover!
  function monocoqueRing(s) {
    const y = s.y, rx = s.rx, rxBot = s.rxBot, zBot = s.zBot, zSplit = s.zSplit, zTop = s.zTop, zCrown = s.zCrown;
    const open = s.open || 0;
    const rxIn = s.rxIn || (rx * 0.65);
    const zFloor = s.zFloor !== undefined ? s.zFloor : zBot + 14;
    const right = [];

    // p = 1..3: lower right carbon belly (zBot -> zSplit)
    right.push([rxBot * 0.62, y, zBot]);
    right.push([rxBot * 0.96, y, zBot + (zSplit - zBot) * 0.18]);
    right.push([rxBot * 0.35 + rx * 0.65, y, zBot + (zSplit - zBot) * 0.56]);
    // p = 4: right waist seam
    right.push([rx, y, zSplit]);
    // p = 5..8: smooth painted outer right wall rising to shoulder (p=8 at th = 0.24*PI -> xSh ≈ 0.87*rx)
    const maxTh = Math.PI * 0.24;
    const sinMax = Math.sin(maxTh);
    for (let k = 1; k <= 4; k++) {
      const u = k / 4;
      const th = u * maxTh;
      const x = rx * Math.pow(Math.cos(th), 0.44);
      const z = zSplit + (zTop - zSplit) * Math.pow(Math.sin(th) / sinMax, 0.76);
      right.push([x, y, z]);
    }
    const xSh = right[7][0]; // p = 8

    // p = 9..16: blend smoothly between closed convex dome (open=0) and open U-cockpit coaming + inner wall + floor (open=1)
    const openRight = [
      [xSh * 0.88 + rxIn * 0.12, zTop + 6],                       // p = 9: outer coaming crest
      [rxIn + 6,                 zTop + 3],                       // p = 10: inner coaming lip
      [rxIn,                     zTop - 24],                      // p = 11: upper inner cockpit wall
      [rxIn * 0.97,              zFloor + (zTop - zFloor) * 0.62],// p = 12: mid-upper inner wall
      [rxIn * 0.93,              zFloor + (zTop - zFloor) * 0.30],// p = 13: mid-lower inner wall
      [rxIn * 0.82,              zFloor + 20],                    // p = 14: inner floor fillet
      [rxIn * 0.46,              zFloor],                         // p = 15: inner floor
      [0,                        zFloor]                          // p = 16: centerline floor
    ];
    for (let j = 1; j <= 8; j++) {
      const ang = (j / 8) * Math.PI * 0.5;
      const xc = xSh * Math.cos(ang);
      const zc = zTop + (zCrown - zTop) * Math.sin(ang);
      const op = openRight[j - 1];
      right.push([
        xc + (op[0] - xc) * open,
        y,
        zc + (op[1] - zc) * open
      ]);
    }

    // Assemble 32-point CCW ring: p=0 (bottom center), p=1..16 (right->top/center), p=17..31 (mirror of p=15..1)
    const pts = [[0, y, zBot]];
    for (let i = 0; i < right.length; i++) pts.push(right[i]);
    for (let i = right.length - 2; i >= 0; i--) pts.push([-right[i][0], y, right[i][2]]);
    return pts;
  }

  // Smooth superellipse section ring in XZ plane at fixed Y (CCW viewed from +Y so normals face outward)
  function superSectionRing(y, rx, zBot, zTop, expTop, expBot, nPts, xOffset) {
    const pts = [];
    const ox = xOffset || 0;
    const zMid = (zBot + zTop) * 0.5;
    const rz = (zTop - zBot) * 0.5;
    for (let i = 0; i < nPts; i++) {
      const th = (i / nPts) * Math.PI * 2;
      const ct = Math.cos(th), st = Math.sin(th);
      const ex = st >= 0 ? expTop : expBot;
      const x = ox + Math.sign(ct) * Math.pow(Math.abs(ct), ex) * rx;
      const z = zMid + Math.sign(st) * Math.pow(Math.abs(st), ex) * rz;
      pts.push([x, y, z]);
    }
    return pts;
  }

  // U-shaped open cockpit tub section ring (smooth rounded shoulder tumblehome matching monocoque nose cleanly)

  function makeAirfoilGeo(chord, thickness, camber, aoaDeg, span) {
    const shape = new THREE.Shape();
    const N = 20;
    const aoa = -aoaDeg * Math.PI / 180;
    const ca = Math.cos(aoa), sa = Math.sin(aoa);
    const rot = (py, pz) => [py * ca - pz * sa, py * sa + pz * ca];

    const topPts = [], botPts = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N; // 0 = leading edge (+Y), 1 = trailing edge (-Y)
      const yc = (0.5 - u) * chord;
      const yt = 5 * thickness * (0.2969 * Math.sqrt(u) - 0.1260 * u - 0.3516 * u * u + 0.2843 * u * u * u - 0.1036 * u * u * u * u);
      const zc = -camber * 4 * u * (1 - u); // convex underside for downforce
      topPts.push(rot(yc, zc + yt));
      botPts.push(rot(yc, zc - yt));
    }
    shape.moveTo(topPts[0][0], topPts[0][1]);
    for (let i = 1; i < topPts.length; i++) shape.lineTo(topPts[i][0], topPts[i][1]);
    for (let i = botPts.length - 2; i >= 0; i--) shape.lineTo(botPts[i][0], botPts[i][1]);
    shape.closePath();

    const raw = new THREE.ExtrudeGeometry(shape, {
      depth: span,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 1.2,
      bevelThickness: 1.8
    });
    // Raw coords: x_raw = yc (+front), y_raw = zc (+up), z_raw = span [0..span]
    // Even permutation (x,y,z) -> (z,x,y) keeps outward face winding intact
    const pos = raw.attributes.position;
    const uv = raw.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const xr = pos.getX(i), yr = pos.getY(i), zr = pos.getZ(i);
      pos.setXYZ(i, zr - span * 0.5, xr, yr);
      if (uv) uv.setXY(i, (zr - span * 0.5) / 600, xr / 600);
    }
    raw.computeVertexNormals();
    raw.computeBoundingSphere();
    return raw;
  }

  function makeExtrudedPlateYZ(ptsYZ, thicknessX) {
    const shape = new THREE.Shape();
    shape.moveTo(ptsYZ[0][0], ptsYZ[0][1]);
    for (let i = 1; i < ptsYZ.length; i++) shape.lineTo(ptsYZ[i][0], ptsYZ[i][1]);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thicknessX,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 1.5,
      bevelThickness: 1.5
    });
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const xr = pos.getX(i), yr = pos.getY(i), zr = pos.getZ(i);
      pos.setXYZ(i, zr - thicknessX * 0.5, xr, yr);
      if (uv) uv.setXY(i, xr / 600, yr / 600);
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  // Build Lathe-profiled slick tire along +X axis (outboard at +X, wheel centered at origin)
  function makeTireGeometries(tR, tW, rimR, rimHalf) {
    const hw = tW * 0.5;
    const shoulder = Math.min(26, tW * 0.14);
    const bulge = 6;
    const treadR = tR;
    const beadR = rimR + 2;

    // LatheGeometry revolves around Y axis -> we generate profile in (radius, X_axial), then rotateZ(-PI/2) so Y_lathe -> +X_wheel
    const treadPts = [
      new THREE.Vector2(beadR, -hw + 8),
      new THREE.Vector2(rimR + (tR - rimR) * 0.48, -hw - bulge),
      new THREE.Vector2(tR - shoulder * 0.65, -hw - 1),
      new THREE.Vector2(treadR, -hw + shoulder),
      new THREE.Vector2(treadR + 1.5, 0),
      new THREE.Vector2(treadR, hw - shoulder),
      new THREE.Vector2(tR - shoulder * 0.65, hw + 1),
      new THREE.Vector2(rimR + (tR - rimR) * 0.48, hw + bulge),
      new THREE.Vector2(beadR, hw - 8)
    ];
    const tireGeo = new THREE.LatheGeometry(treadPts, 40);
    tireGeo.rotateZ(-Math.PI / 2); // Y_lathe -> +X_wheel
    tireGeo.computeVertexNormals();

    // Sidewall planar stencil rings on outer & inner faces (for crisp tire lettering & spin cue)
    const sideRingGeo = new THREE.RingGeometry(rimR + 4, tR - shoulder * 0.5, 36, 1);
    // Rotate plane normal +Z -> +X
    sideRingGeo.rotateY(Math.PI / 2);

    // Deep-dish rim barrel (Lathe)
    const rimOutX = hw - 8;
    const rimInX = -hw + 12;
    const barrelPts = [
      new THREE.Vector2(rimR + 3, rimInX),
      new THREE.Vector2(rimR - 4, rimInX),
      new THREE.Vector2(rimR - 10, rimInX + 12),
      new THREE.Vector2(rimR - 12, rimOutX - rimHalf * 1.4),
      new THREE.Vector2(rimR - 4, rimOutX - 6),
      new THREE.Vector2(rimR + 3, rimOutX),
      new THREE.Vector2(rimR - 4, rimOutX + 1.5),
      new THREE.Vector2(rimR - 9, rimOutX - 4),
      new THREE.Vector2(rimR - 16, rimOutX - rimHalf)
    ];
    const barrelGeo = new THREE.LatheGeometry(barrelPts, 32);
    barrelGeo.rotateZ(-Math.PI / 2);
    barrelGeo.computeVertexNormals();

    return { tireGeo, sideRingGeo, barrelGeo };
  }

  function makeHelicalSpringGeo(sprR, L, turns, wireR) {
    const pts = [];
    const seg = 96;
    const t0 = 0.08, t1 = 0.92;
    for (let k = 0; k <= seg; k++) {
      const frac = k / seg;
      const y = (t0 + (t1 - t0) * frac) * L;
      const an = 2 * Math.PI * turns * frac;
      pts.push(new THREE.Vector3(sprR * Math.cos(an), y, sprR * Math.sin(an)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.TubeGeometry(curve, 96, wireR || 4.0, 8, false);
  }


  function gt3SectionRing(y, cfg) {
    const smoothstep = (e0, e1, x) => {
      const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    };

    // Widebody planform: muscular front & rear fender flares with gentle mid-door waist scallop (AMG GT3)
    const uMid = clamp((cfg.yF - y) / Math.max(1, cfg.yF - cfg.yR), 0, 1);
    const waistDip = Math.sin(uMid * Math.PI) * (cfg.isSport ? 22 : 34);
    let rxMax = cfg.halfBodyF * (1 - uMid) + cfg.halfBodyR * uMid - waistDip;
    if (y > cfg.yF + 190) {
      const fn = clamp((y - (cfg.yF + 190)) / Math.max(1, cfg.yNose - (cfg.yF + 190)), 0, 1);
      rxMax = cfg.halfBodyF * (1 - 0.30 * Math.pow(fn, 1.85));
    } else if (y < cfg.yR - 170) {
      const rn = clamp(((cfg.yR - 170) - y) / Math.max(1, (cfg.yR - 170) - cfg.yTail), 0, 1);
      rxMax = cfg.halfBodyR * (1 - 0.16 * Math.pow(rn, 1.65));
    }

    // Bottom underbody height (flush front chin -> flat floor -> integrated rear diffuser rise)
    let zBot = cfg.isSport ? 105 : 82;
    if (y > cfg.yNose - 110) {
      const k = clamp((y - (cfg.yNose - 110)) / 110, 0, 1);
      zBot += k * k * 42;
    } else if (y < cfg.yR - 210) {
      const k = clamp(((cfg.yR - 210) - y) / Math.max(1, (cfg.yR - 210) - cfg.yTail), 0, 1);
      zBot += k * k * 140;
    }

    // True circular wheel-arch openings centered at (yF, wcZf) and (yR, wcZr)
    // Strictly clears full tire diameter (wcZ + tR + 38mm) so tires NEVER clip or get wrapped!
    const dyF = Math.abs(y - cfg.yF);
    const dyR = Math.abs(y - cfg.yR);
    let inArch = 0, archMask = 0, zArch = zBot + 36, wellRx = rxMax;
    const evalArch = (dy, rArch, wcZ, wRx) => {
      if (dy < rArch) {
        const zCirc = wcZ + Math.sqrt(Math.max(0, rArch * rArch - dy * dy));
        return { active: 1, mask: 1, zCut: Math.max(zBot + 36, zCirc), wRx };
      }
      if (dy < rArch + 45) {
        const s = 1 - smoothstep(rArch, rArch + 45, dy);
        return { active: s, mask: s, zCut: zBot + 36 + s * (wcZ - (zBot + 36)) * 0.45, wRx };
      }
      return null;
    };
    const aF = evalArch(dyF, cfg.rArchF, cfg.wcZf, cfg.fWellRx);
    const aR = evalArch(dyR, cfg.rArchR, cfg.wcZr, cfg.rWellRx);
    const aHit = (aF && (!aR || aF.mask >= aR.mask)) ? aF : aR;
    if (aHit) {
      inArch = aHit.active;
      archMask = aHit.mask;
      zArch = aHit.zCut;
      wellRx = rxMax * (1 - archMask) + aHit.wRx * archMask;
    }

    // AMG GT3 sculpted fender beltline: muscular peak over front & rear arches, sloping down to Panamericana nose
    const zFenderF = cfg.wcZf + cfg.rArchF + (cfg.isSport ? 88 : 98);
    const zFenderR = cfg.wcZr + cfg.rArchR + (cfg.isSport ? 118 : 128);
    let zBelt = zFenderF * (1 - uMid) + zFenderR * uMid;
    if (y > cfg.yF + 120) {
      const k = clamp((y - (cfg.yF + 120)) / Math.max(1, cfg.yNose - (cfg.yF + 120)), 0, 1);
      zBelt = zFenderF - (zFenderF - 455) * Math.pow(k, 1.55);
    } else if (y < cfg.yR - 140) {
      const k = clamp(((cfg.yR - 140) - y) / Math.max(1, (cfg.yR - 140) - cfg.yTail), 0, 1);
      // Slight AMG GT3 ducktail rear deck kick
      zBelt = zFenderR + 28 * Math.sin(k * Math.PI * 0.65) - 18 * k * k;
    }
    // Ensure fender crown always rises cleanly above wheel-arch opening
    if (zBelt < zArch + 62 && archMask > 0.15) zBelt = zArch + 62;

    // Long sculpted hood -> set-back fastback greenhouse (signature Mercedes-AMG GT3 proportions)
    const yWs = cfg.yF - 470;
    const yRfF = cfg.yF - 930;
    const yRfR = cfg.yR + 500;
    const yTailDeck = cfg.yR - 280;
    let zCrown = zBelt + 26;
    let rxRoof = rxMax * 0.86;
    if (y < yWs && y > yTailDeck) {
      if (y >= yRfF) {
        // Steep raked panoramic windshield
        const s = smoothstep(yWs, yRfF, y);
        zCrown = (zBelt + 24) + s * (cfg.zRoofMax - (zBelt + 24));
        rxRoof = rxMax * (0.86 - 0.25 * s);
      } else if (y >= yRfR) {
        // Arched coupe roofline
        const midU = (yRfF - y) / Math.max(1, yRfF - yRfR);
        zCrown = cfg.zRoofMax + Math.sin(midU * Math.PI) * 18;
        rxRoof = cfg.halfBodyR * 0.61;
      } else {
        // Smooth fastback rear glass tapering cleanly into muscular rear haunches
        const s = smoothstep(yRfR, yTailDeck, y);
        zCrown = cfg.zRoofMax - s * (cfg.zRoofMax - (zBelt + 24));
        rxRoof = cfg.halfBodyR * (0.61 + 0.22 * s);
      }
    } else if (y >= yWs) {
      // Sculpted AMG GT3 long hood: gentle central dome sloping into the Panamericana grille top
      const hoodDrop = y > cfg.yF + 260 ? 22 * smoothstep(cfg.yF + 260, cfg.yNose, y) : 0;
      zCrown = zBelt + 22 - hoodDrop;
      rxRoof = rxMax * 0.84;
    } else {
      zCrown = zBelt + 18;
      rxRoof = rxMax * 0.82;
    }

    // Cross-section ring:
    //   0..3 : flat floor -> inner wheelwell recess (strictly inboard at wellRx when inside wheel arch!)
    //   4    : crisp wheel-arch ceiling lip / flush rocker sill outside arch
    //   5..7 : widebody fender flare & rounded upper shoulder up to zBelt
    //   8..12: greenhouse tumblehome / hood / roof crown
    const zWellMid = zBot + (zArch - zBot) * 0.52;
    const zFendMid = zArch + (zBelt - zArch) * 0.52;
    const rxLip = inArch > 0.2 ? rxMax : (rxMax - 12);
    const right = [
      [wellRx * 0.58, zBot],
      [wellRx * 0.96, zBot + 10],
      [wellRx,        zWellMid],
      [wellRx,        Math.max(zBot + 24, zArch - 6)],
      [rxLip,         zArch],
      [rxMax,         zFendMid],
      [rxMax * 0.965, zBelt - 18],
      [rxMax * 0.89,  zBelt],
      [rxMax * 0.56 + rxRoof * 0.44, zBelt + (zCrown - zBelt) * 0.40],
      [rxRoof * 0.94, zBelt + (zCrown - zBelt) * 0.80],
      [rxRoof * 0.58, zCrown - 10],
      [rxRoof * 0.24, zCrown - 2],
      [0,             zCrown]
    ];
    const pts = [[0, y, zBot]];
    for (let i = 0; i < right.length; i++) pts.push([right[i][0], y, right[i][1]]);
    for (let i = right.length - 2; i >= 0; i--) pts.push([-right[i][0], y, right[i][1]]);
    return { pts, meta: { y, zBelt, zCrown, arch: archMask, rxMax, rxRoof, zBot, yWs, yRfF, yRfR, yTailDeck } };
  }


  Object.assign(NS.geom, {
    buildLoftGeometry,
    buildMultiMatLoftGeometry,
    monocoqueRing,
    superSectionRing,
    makeAirfoilGeo,
    makeExtrudedPlateYZ,
    makeTireGeometries,
    makeHelicalSpringGeo,
    gt3SectionRing
  });
})(typeof window !== "undefined" ? window : globalThis);
