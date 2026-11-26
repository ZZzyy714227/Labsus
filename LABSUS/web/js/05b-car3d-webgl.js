"use strict";
/* ============================================================================
   LABSUS · 05b-car3d-webgl.js
   Formula SAE 完整参数化三维实体建模与 Three.js WebGL 实时渲染引擎
   ----------------------------------------------------------------------------
   特性：
   1. 离线零外部请求（依赖 web/vendor/three.min.js），Node 无头沙箱优雅降级为 false。
   2. 与 LABSUS 运动学求解器实时联动：车身随俯仰/侧倾/垂跳，四轮悬架、推杆、摇臂、
      螺旋弹簧、转向拉杆、通风制动盘、随动卡钳及轮胎由 SIM.FR/FL/RR/RL 精确驱动。
   3. 摄像机与 05-scene3d.js (P2) / 11-stages.js (projFast) 像素级矩阵对齐。
   4. 支持「实体涂装 / 半透工程 / CAD 线框」模式与多种团队涂装配色，配合顶部“透视”键。
   ============================================================================ */

(function (global) {
  const LS_KEY = "labsus-car3d-v1";

  const LIVERIES = {
    green:  { name: "竞速绿", hex: "#0e6b3a", paint: 0x0e6b3a, accent: 0xfacc15, rim: 0xd4dce6, cal: 0xdc2626 },
    red:    { name: "赛道红", hex: "#b91c1c", paint: 0xb91c1c, accent: 0xf8fafc, rim: 0xd4dce6, cal: 0xf59e0b },
    blue:   { name: "深海蓝", hex: "#1d4ed8", paint: 0x1d4ed8, accent: 0x38bdf8, rim: 0xd8dee9, cal: 0xef4444 },
    cyan:   { name: "实验室青", hex: "#0284c7", paint: 0x0284c7, accent: 0xf97316, rim: 0xe2e8f0, cal: 0xef4444 },
    pearl:  { name: "钛银白", hex: "#cbd5e1", paint: 0xdbe3ec, accent: 0xef4444, rim: 0x262c36, cal: 0xdc2626 },
    carbon: { name: "暗夜碳纤", hex: "#1f2937", paint: 0x1e242e, accent: 0x10b981, rim: 0xd97706, cal: 0xef4444 }
  };

  const CFG = {
    enabled: true,
    shellMode: "solid", // 'solid' | 'xray' | 'wire'
    livery: "green",
    liveryTune: true,   // true ⇒ 切换涂装颜色同步应用该颜色专属整车配置
    shadows: true
  };

  try {
    const saved = JSON.parse((typeof localStorage !== "undefined" && localStorage.getItem(LS_KEY)) || "null");
    if (saved && typeof saved === "object") {
      if (saved.shellMode === "solid" || saved.shellMode === "xray" || saved.shellMode === "wire") CFG.shellMode = saved.shellMode;
      if (saved.livery && LIVERIES[saved.livery]) CFG.livery = saved.livery;
      if (typeof saved.liveryTune === "boolean") CFG.liveryTune = saved.liveryTune;
      if (typeof saved.enabled === "boolean") CFG.enabled = saved.enabled;
    }
  } catch (e) {}

  function saveCfg() {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(LS_KEY, JSON.stringify(CFG));
    } catch (e) {}
  }

  let _glChecked = false;
  let _glSupported = false;

  function isAvailable() {
    if (_glChecked) return _glSupported;
    _glChecked = true;
    try {
      if (typeof THREE === "undefined" || typeof document === "undefined" || typeof WebGLRenderingContext === "undefined") {
        _glSupported = false;
        return false;
      }
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2", { alpha: true }) || c.getContext("webgl", { alpha: true }) || c.getContext("experimental-webgl", { alpha: true });
      _glSupported = !!gl;
    } catch (e) {
      _glSupported = false;
    }
    return _glSupported;
  }

  function getCarS() {
    return ST.overrideS || (typeof S !== "undefined" ? S : null);
  }

  function supportsCurrentVehicle(carCfg) {
    const cs = carCfg || getCarS();
    return typeof cs !== "undefined" && cs && (
      ["formula", "baja", "gt3", "gt3_sport"].includes(cs.vehicleType) ||
      ["formula_ev", "lmp_hybrid", "drift_v8", "trophy_truck"].includes(cs.vehicleType)
    );
  }

  function getShowFlags(cs, opts) {
    const defShow = {
      frame_main: 1, frame_front: 1, frame_side: 1, frame_rear: 1, powertrain: 1,
      wheel: 1, steer: 1, steer_rack: 1, steer_col: 1, steer_wheel: 1,
      rocker: 1, elastic: 1, arb: 1, mirror: 1, caliper: 1, disc_vent: 1, halfshaft: 1, ground: 1
    };
    const gShow = (typeof S !== "undefined" && S && S.show) ? S.show : defShow;
    const out = Object.assign({}, defShow, gShow, (cs && cs.show) ? cs.show : {});
    if (opts && opts.inStage) {
      out.wheel = 1;
      out.mirror = 1;
    }
    return out;
  }

  function isPureSuspActive() {
    const cs = getCarS();
    const sh = getShowFlags(cs);
    return !sh.frame_main && !sh.frame_front && !sh.frame_side && !sh.frame_rear && !sh.powertrain;
  }

  function isActiveForView() {
    return CFG.enabled && CFG.shellMode !== "wire" && supportsCurrentVehicle() && isAvailable();
  }

  function isActiveForStage(carCfg) {
    return CFG.enabled && CFG.shellMode !== "wire" && supportsCurrentVehicle(carCfg) && isAvailable();
  }

  /* ============================================================================
     内部 Three.js 状态与资源管理
     ============================================================================ */
  const ST = {
    initAttempted: false,
    failed: false,
    renderer: null,
    glCanvas: null,
    scene: null,
    camera: null,
    envRT: null,
    lights: null,
    studioGroup: null,
    studioFloor: null,
    studioGrid: null,
    stageShadowPlane: null,
    stageShadowMat: null,
    carRoot: null,
    _initCarRoot: null,
    carBank: {},
    carBankOrder: [],
    overrideS: null,
    carKey: "",
    parts: null,
    mats: null,
    tex: null,
    lastW: 0,
    lastH: 0,
    lastDpr: 0,
    tmpV1: null,
    tmpV2: null,
    tmpV3: null,
    tmpM4: null,
    tmpQ: null,
    upY: null
  };

  function makeCarbonTexture() {
    const cv = document.createElement("canvas");
    cv.width = 64; cv.height = 64;
    const g = cv.getContext("2d");
    g.fillStyle = "#171b22";
    g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 64; y += 8) {
      for (let x = 0; x < 64; x += 8) {
        const shift = ((y >> 3) & 1) * 4;
        g.fillStyle = "#2d3440";
        g.fillRect((x + shift) % 64, y, 4, 4);
        g.fillStyle = "#232933";
        g.fillRect((x + shift + 4) % 64, y + 4, 4, 4);
        g.fillStyle = "#12151a";
        g.fillRect((x + shift + 4) % 64, y, 4, 4);
      }
    }
    const tx = new THREE.CanvasTexture(cv);
    tx.wrapS = THREE.RepeatWrapping;
    tx.wrapT = THREE.RepeatWrapping;
    tx.repeat.set(14, 14);
    tx.anisotropy = 4;
    tx.encoding = THREE.sRGBEncoding;
    return tx;
  }

  function makeTireSidewallTexture() {
    const cv = document.createElement("canvas");
    cv.width = 512; cv.height = 512;
    const g = cv.getContext("2d");
    g.fillStyle = "#1b1e24";
    g.fillRect(0, 0, 512, 512);
    // Subtle brushed rubber radial grain
    g.strokeStyle = "rgba(255,255,255,0.03)";
    g.lineWidth = 2;
    for (let r = 135; r <= 245; r += 6) {
      g.beginPath(); g.arc(256, 256, r, 0, Math.PI * 2); g.stroke();
    }
    // Classic racing tire sidewall stripe & stencil
    g.strokeStyle = "rgba(226, 232, 240, 0.42)";
    g.lineWidth = 4;
    g.beginPath(); g.arc(256, 256, 178, 0.25, 1.35); g.stroke();
    g.beginPath(); g.arc(256, 256, 178, Math.PI + 0.25, Math.PI + 1.35); g.stroke();
    g.fillStyle = "rgba(241, 245, 249, 0.65)";
    g.font = "bold 22px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.save();
    g.translate(256, 256);
    g.rotate(-0.6);
    g.fillText("LABSUS", 0, -192);
    g.rotate(Math.PI);
    g.fillText("SLICK", 0, -192);
    g.restore();
    const tx = new THREE.CanvasTexture(cv);
    tx.anisotropy = 4;
    tx.encoding = THREE.sRGBEncoding;
    return tx;
  }

  function makeBrakeDiscTexture() {
    const cv = document.createElement("canvas");
    cv.width = 256; cv.height = 256;
    const g = cv.getContext("2d");
    g.fillStyle = "#8a94a0";
    g.fillRect(0, 0, 256, 256);
    for (let r = 64; r <= 122; r += 4) {
      g.strokeStyle = (r % 8 === 0) ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.14)";
      g.lineWidth = 1.5;
      g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke();
    }
    g.fillStyle = "#2b3038";
    for (let k = 0; k < 18; k++) {
      const a0 = (k / 18) * Math.PI * 2;
      for (let s = 0; s < 3; s++) {
        const r = 74 + s * 17;
        const a = a0 + s * 0.08;
        g.beginPath();
        g.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 3.2, 0, Math.PI * 2);
        g.fill();
      }
    }
    const tx = new THREE.CanvasTexture(cv);
    tx.anisotropy = 4;
    tx.encoding = THREE.sRGBEncoding;
    return tx;
  }

  function buildStudioEnvMap(renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();

    // Procedural sky-to-tarmac studio dome
    const domeGeo = new THREE.SphereGeometry(50, 24, 16);
    const pos = domeGeo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const cTop = new THREE.Color(0x4a7cc7);
    const cHor = new THREE.Color(0xdce8f8);
    const cBot = new THREE.Color(0x1f2630);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 50;
      if (y >= 0) tmp.copy(cHor).lerp(cTop, Math.pow(y, 0.7));
      else tmp.copy(cHor).lerp(cBot, Math.pow(-y, 0.45));
      cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
    }
    domeGeo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    envScene.add(new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

    // Crisp studio reflection softboxes for car paint clearcoat highlights
    const addLightCard = (x, y, z, w, h, color, intensity) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide })
      );
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      envScene.add(m);
    };
    addLightCard(0, 22, 18, 28, 10, 0xffffff, 1.8);
    addLightCard(22, 8, -10, 18, 8, 0xd8ebff, 1.3);
    addLightCard(-20, 10, 12, 16, 8, 0xfff3df, 1.1);

    const rt = pmrem.fromScene(envScene, 0.035);
    pmrem.dispose();
    return rt;
  }

  function initEngine() {
    if (ST.initAttempted) return !ST.failed;
    ST.initAttempted = true;
    if (!isAvailable()) { ST.failed = true; return false; }

    try {
      if (THREE.ColorManagement) THREE.ColorManagement.legacyMode = false;
      const cv = document.createElement("canvas");
      const renderer = new THREE.WebGLRenderer({
        canvas: cv,
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance"
      });
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 40, 260000);
      camera.matrixAutoUpdate = false;

      const envRT = buildStudioEnvMap(renderer);
      scene.environment = envRT.texture;

      // Lights (+Z is UP in LABSUS coordinates)
      const hemi = new THREE.HemisphereLight(0xdcebff, 0x262d38, 0.55);
      const sun = new THREE.DirectionalLight(0xfffaf0, 2.15);
      sun.position.set(3200, 4200, 5000);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.near = 500;
      sun.shadow.camera.far = 16000;
      sun.shadow.camera.left = -2200;
      sun.shadow.camera.right = 2200;
      sun.shadow.camera.top = 2200;
      sun.shadow.camera.bottom = -2200;
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 8;

      const fill = new THREE.DirectionalLight(0x9ec5ff, 0.35);
      fill.position.set(-3600, -2400, 2200);

      const rim = new THREE.DirectionalLight(0xffffff, 0.38);
      rim.position.set(0, -4500, 1800);

      scene.add(hemi, sun, sun.target, fill, rim);

      // Studio Floor (ShadowMaterial matches exact theme C.bg seamlessly!)
      const studioGroup = new THREE.Group();
      const studioFloorGeo = new THREE.PlaneGeometry(16000, 16000);
      const studioFloorMat = new THREE.ShadowMaterial({ opacity: 0.42 });
      const studioFloor = new THREE.Mesh(studioFloorGeo, studioFloorMat);
      studioFloor.position.set(0, 0, -1);
      studioFloor.receiveShadow = true;
      studioGroup.add(studioFloor);

      const studioGrid = new THREE.GridHelper(9000, 36, 0x3b4d68, 0x1e2838);
      studioGrid.rotation.x = Math.PI / 2; // Put grid in XY plane (+Z up)
      studioGrid.position.set(0, 0, 0.5);
      const studioGridLight = new THREE.GridHelper(9000, 36, 0xb8ae9c, 0xdfd7c6);
      studioGridLight.rotation.x = Math.PI / 2;
      studioGridLight.position.set(0, 0, 0.5);
      studioGridLight.visible = false;
      studioGroup.add(studioGrid, studioGridLight);
      scene.add(studioGroup);

      // Stage Shadow Receiver (used in Slope / Skidpad / Circuit stages)
      const stageShadowMat = new THREE.ShadowMaterial({ opacity: 0.62 });
      const stageShadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(6800, 6800), stageShadowMat);
      stageShadowPlane.receiveShadow = true;
      stageShadowPlane.visible = false;
      scene.add(stageShadowPlane);

      const tex = {
        carbon: makeCarbonTexture(),
        sidewall: makeTireSidewallTexture(),
        disc: makeBrakeDiscTexture()
      };

      const liv = LIVERIES[CFG.livery] || LIVERIES.green;
      const mats = {
        paint: new THREE.MeshPhysicalMaterial({
          color: liv.paint,
          metalness: 0.16,
          roughness: 0.22,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          envMapIntensity: 1.15
        }),
        accent: new THREE.MeshPhysicalMaterial({
          color: liv.accent,
          metalness: 0.25,
          roughness: 0.26,
          clearcoat: 0.85,
          clearcoatRoughness: 0.08
        }),
        carbon: new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          map: tex.carbon,
          roughness: 0.36,
          metalness: 0.14,
          clearcoat: 0.45,
          clearcoatRoughness: 0.16
        }),
        darkTrim: new THREE.MeshStandardMaterial({
          color: 0x12151b,
          roughness: 0.65,
          metalness: 0.15
        }),
        aluminum: new THREE.MeshStandardMaterial({
          color: 0xd0d7e2,
          metalness: 0.86,
          roughness: 0.22
        }),
        steelTube: new THREE.MeshStandardMaterial({
          color: 0x5d6c7d,
          metalness: 0.72,
          roughness: 0.32
        }),
        wishbone: new THREE.MeshStandardMaterial({
          color: 0x262c36,
          metalness: 0.55,
          roughness: 0.28
        }),
        pushrod: new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          metalness: 0.65,
          roughness: 0.24
        }),
        tieRod: new THREE.MeshStandardMaterial({
          color: 0x2dd4bf,
          metalness: 0.60,
          roughness: 0.26
        }),
        rocker: new THREE.MeshStandardMaterial({
          color: 0xd99b26,
          metalness: 0.80,
          roughness: 0.24
        }),
        spring: new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          metalness: 0.35,
          roughness: 0.24
        }),
        damper: new THREE.MeshStandardMaterial({
          color: 0x475569,
          metalness: 0.78,
          roughness: 0.28
        }),
        caliper: new THREE.MeshStandardMaterial({
          color: liv.cal,
          metalness: 0.50,
          roughness: 0.28,
          emissive: 0x000000
        }),
        disc: new THREE.MeshStandardMaterial({
          color: 0xd4dce6,
          map: tex.disc,
          metalness: 0.82,
          roughness: 0.30,
          emissive: 0x000000
        }),
        tireTread: new THREE.MeshStandardMaterial({
          color: 0x181b21,
          roughness: 0.80,
          metalness: 0.04
        }),
        tireSide: new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: tex.sidewall,
          roughness: 0.76,
          metalness: 0.05
        }),
        rim: new THREE.MeshStandardMaterial({
          color: liv.rim,
          metalness: 0.88,
          roughness: 0.20
        }),
        centerLock: new THREE.MeshStandardMaterial({
          color: 0xef4444,
          metalness: 0.75,
          roughness: 0.22
        }),
        helmet: new THREE.MeshPhysicalMaterial({
          color: 0xf8fafc,
          metalness: 0.15,
          roughness: 0.14,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05
        }),
        visor: new THREE.MeshPhysicalMaterial({
          color: 0x0f172a,
          metalness: 0.85,
          roughness: 0.08,
          clearcoat: 1.0
        }),
        harness: new THREE.MeshStandardMaterial({
          color: 0xdc2626,
          roughness: 0.70,
          metalness: 0.05
        }),
        rainLight: new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xdc2626,
          emissiveIntensity: 1.6,
          roughness: 0.25
        }),
        edu: new THREE.MeshStandardMaterial({
          color: 0x263f57,
          metalness: 0.60,
          roughness: 0.38
        }),
        joint: new THREE.MeshStandardMaterial({
          color: 0xf1c40f,
          metalness: 0.82,
          roughness: 0.20
        }),
        glass: new THREE.MeshPhysicalMaterial({
          color: 0x0f172a,
          metalness: 0.12,
          roughness: 0.08,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.62,
          depthWrite: false
        }),
        headlight: new THREE.MeshStandardMaterial({
          color: 0xf8fafc,
          emissive: 0xe0f2fe,
          emissiveIntensity: 1.45,
          roughness: 0.14,
          metalness: 0.20
        }),
        skid: new THREE.MeshStandardMaterial({
          color: 0xc2cbd6,
          metalness: 0.78,
          roughness: 0.36
        })
      };

      const carRoot = new THREE.Group();
      carRoot.matrixAutoUpdate = false;
      scene.add(carRoot);

      ST.renderer = renderer;
      ST.glCanvas = cv;
      ST.scene = scene;
      ST.camera = camera;
      ST.envRT = envRT;
      ST.lights = { hemi, sun, fill, rim };
      ST.studioGroup = studioGroup;
      ST.studioFloor = studioFloor;
      ST.studioGrid = studioGrid;
      ST.studioGridLight = studioGridLight;
      ST.stageShadowPlane = stageShadowPlane;
      ST.stageShadowMat = stageShadowMat;
      ST.tex = tex;
      ST.mats = mats;
      ST.carRoot = carRoot;
      ST._initCarRoot = carRoot;
      ST.tmpV1 = new THREE.Vector3();
      ST.tmpV2 = new THREE.Vector3();
      ST.tmpV3 = new THREE.Vector3();
      ST.tmpM4 = new THREE.Matrix4();
      ST.tmpQ = new THREE.Quaternion();
      ST.upY = new THREE.Vector3(0, 1, 0);

      return true;
    } catch (e) {
      console.warn("CAR3D_GL init failed:", e);
      ST.failed = true;
      return false;
    }
  }

  const NS = (global._CAR3D_GL_NS = { ST, CFG, geom: {}, builders: {}, core: {} });

  /* ============================================================================
     全车型 3D 共享构建辅助 & 受力/侧倾中心可视化工具
     ============================================================================ */
  function buildCarKey() {
    const CS = getCarS();
    const f = CS.front, r = CS.rear;
    const isDirect = (ax) => ax.arch === "direct" ? 1 : 0;
    return [
      CS.vehicleType, CS.wb,
      f.arch, f.tire.R, f.tire.W, f.tire.rim, f.tire.disc, f.tire.et || 0, f.tire.rimW || 0,
      isDirect(f) ? dst(f.hp.STRUT_OUT, f.hp.DMP_BODY).toFixed(1) : dst(f.hp.RCK_DMP, f.hp.DMP_BODY).toFixed(1),
      r.arch, r.tire.R, r.tire.W, r.tire.rim, r.tire.disc, r.tire.et || 0, r.tire.rimW || 0,
      isDirect(r) ? dst(r.hp.STRUT_OUT, r.hp.DMP_BODY).toFixed(1) : dst(r.hp.RCK_DMP, r.hp.DMP_BODY).toFixed(1)
    ].join("|");
  }
  const buildFormulaKey = buildCarKey;

  function clearGroup(g) {
    while (g.children.length) {
      const ch = g.children[g.children.length - 1];
      g.remove(ch);
      ch.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o._ownsMat && o.material && o.material.dispose) o.material.dispose();
      });
    }
  }

  function createUnitCylinder() {
    return new THREE.CylinderGeometry(1, 1, 1, 14);
  }

  function addTubeMesh(grp, unitCyl, a, b, r, mat) {
    const m = new THREE.Mesh(unitCyl, mat);
    orientBetween(m, a, b, r);
    m.castShadow = true;
    grp.add(m);
    return m;
  }

  function addBoxMesh(grp, center, size, mat, rotXYZ) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
    m.position.set(center[0], center[1], center[2]);
    if (rotXYZ) m.rotation.set(rotXYZ[0] || 0, rotXYZ[1] || 0, rotXYZ[2] || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    grp.add(m);
    return m;
  }

  // Regularized 6x6 solver (A * x = b) for two-force suspension link tension/compression estimation
  function solveLinear6(A, b) {
    const n = 6;
    const M = Array.from({ length: n }, () => new Float64Array(n + 1));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        let s = i === j ? 1e-4 : 0;
        for (let k = 0; k < n; k++) s += A[k][i] * A[k][j];
        M[i][j] = s;
      }
      let rhs = 0;
      for (let k = 0; k < n; k++) rhs += A[k][i] * b[k];
      M[i][n] = rhs;
    }
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      if (piv !== col) { const t = M[col]; M[col] = M[piv]; M[piv] = t; }
      const d = M[col][col];
      if (Math.abs(d) < 1e-12) continue;
      for (let j = col; j <= n; j++) M[col][j] /= d;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const f = M[r][col];
        for (let j = col; j <= n; j++) M[r][j] -= f * M[col][j];
      }
    }
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = Number.isFinite(M[i][n]) ? M[i][n] : 0;
    return x;
  }

  function solveCornerLinkLoadsJS(pts, wc, cp, fCp) {
    if (typeof solveStaticLinkLoads === "function") return solveStaticLinkLoads(pts, wc, cp, fCp);
    // Fallback when 03-mechanism.js is unavailable
    const pairs = [
      [pts.LCA_F, pts.LBJ, pts.LBJ],
      [pts.LCA_R, pts.LBJ, pts.LBJ],
      [pts.UCA_F, pts.UBJ, pts.UBJ],
      [pts.UCA_R, pts.UBJ, pts.UBJ],
      [pts.RACK, pts.TRO, pts.TRO],
      [pts.STRUT_BASE, pts.ST_O, pts.ST_O]
    ];
    const A = Array.from({ length: 6 }, () => new Float64Array(6));
    for (let i = 0; i < 6; i++) {
      const a = pairs[i][0], b = pairs[i][1], app = pairs[i][2];
      const u = nrm(sub(b, a));
      const r = sub(app, wc);
      const tau = cross(r, u);
      A[0][i] = u[0];   A[1][i] = u[1];   A[2][i] = u[2];
      A[3][i] = tau[0]; A[4][i] = tau[1]; A[5][i] = tau[2];
    }
    const rCp = sub(cp, wc);
    const mCp = cross(rCp, fCp);
    const rhs = [fCp[0], fCp[1], fCp[2], mCp[0], mCp[1], mCp[2]];
    return solveLinear6(A, rhs);
  }

  function buildSuspensionCorners(unitCyl, unitSphere, cornerOpts) {
    const co = cornerOpts || {};
    const CS = getCarS();
    const fState = CS.front, rState = CS.rear;
    const frontGeos = NS.geom.makeTireGeometries(
      fState.tire.R || 230, fState.tire.W || 175, fState.tire.rim || 127,
      fState.tire.rimW ? Math.max(18, fState.tire.rimW * 0.30) : 6
    );
    const rearGeos = NS.geom.makeTireGeometries(
      rState.tire.R || 235, rState.tire.W || 205, rState.tire.rim || 127,
      rState.tire.rimW ? Math.max(18, rState.tire.rimW * 0.30) : 6
    );

    const forceConeGeo = new THREE.ConeGeometry(1, 1, 12);
    const forceRingGeo = new THREE.RingGeometry(0.76, 1.0, 36);
    const corners = {};

    [["FR", "front", +1], ["FL", "front", -1], ["RR", "rear", +1], ["RL", "rear", -1]].forEach(([key, axis, sx]) => {
      const state = CS[axis];
      const geos = axis === "front" ? frontGeos : rearGeos;
      const tR = state.tire.R || 230, tW = state.tire.W || 175, rimR = state.tire.rim || 127, dR = state.tire.disc || 95;
      const etOff = -(state.tire.et || 0);
      const isDirect = state.arch === "direct";
      const grp = new THREE.Group();

      const lcaF = new THREE.Mesh(unitCyl, ST.mats.wishbone);
      const lcaR = new THREE.Mesh(unitCyl, ST.mats.wishbone);
      const ucaF = new THREE.Mesh(unitCyl, ST.mats.wishbone);
      const ucaR = new THREE.Mesh(unitCyl, ST.mats.wishbone);
      const strut = new THREE.Mesh(unitCyl, ST.mats.pushrod);
      const tieRod = new THREE.Mesh(unitCyl, ST.mats.tieRod);
      const halfshaft = new THREE.Mesh(unitCyl, ST.mats.steelTube);
      [lcaF, lcaR, ucaF, ucaR, strut, tieRod, halfshaft].forEach(m => { m.castShadow = true; grp.add(m); });

      const joints = {};
      ["LBJ", "UBJ", "TRO", "ST_O", "ST_I"].forEach(j => {
        const jm = new THREE.Mesh(unitSphere, ST.mats.joint);
        jm.scale.setScalar(10);
        grp.add(jm);
        joints[j] = jm;
      });

      const knk1 = new THREE.Mesh(unitCyl, ST.mats.aluminum);
      const knk2 = new THREE.Mesh(unitCyl, ST.mats.aluminum);
      const knk3 = new THREE.Mesh(unitCyl, ST.mats.aluminum);
      [knk1, knk2, knk3].forEach(m => { m.castShadow = true; grp.add(m); });

      const rockerMesh = new THREE.Mesh(new THREE.BufferGeometry(), ST.mats.rocker);
      const rockerAxle = new THREE.Mesh(unitCyl, ST.mats.steelTube);
      const dmpBody    = new THREE.Mesh(unitCyl, ST.mats.damper);
      const dmpShaft   = new THREE.Mesh(unitCyl, ST.mats.aluminum);
      const L_spr0 = isDirect
        ? (dst(state.hp.STRUT_OUT, state.hp.DMP_BODY) || 350)
        : (dst(state.hp.RCK_DMP, state.hp.DMP_BODY) || 180);
      const sprR = co.isBaja ? 26 : (co.isGT3 ? 23 : 19);
      const sprTurns = co.isBaja ? 9.5 : (co.isGT3 ? 8.5 : 7.5);
      const sprWire = co.isBaja ? 5.2 : (co.isGT3 ? 4.4 : 4.0);
      const springGeo = NS.geom.makeHelicalSpringGeo(sprR, L_spr0, sprTurns, sprWire);
      const springMesh = new THREE.Mesh(springGeo, ST.mats.spring);
      [rockerMesh, rockerAxle, dmpBody, dmpShaft, springMesh].forEach(m => { m.castShadow = true; grp.add(m); });

      const carrierGrp = new THREE.Group();
      carrierGrp.matrixAutoUpdate = false;
      const calGroup = new THREE.Group();
      const calSz = co.isGT3 ? [48, 64, 92] : [44, 54, 76];
      const calBody = new THREE.Mesh(new THREE.BoxGeometry(calSz[0], calSz[1], calSz[2]), ST.mats.caliper);
      calBody.castShadow = true;
      calGroup.add(calBody);
      carrierGrp.add(calGroup);

      const spinGrp = new THREE.Group();
      const discMesh = new THREE.Mesh(new THREE.CylinderGeometry(dR, dR, 14, 28), ST.mats.disc);
      discMesh.rotation.z = Math.PI / 2;
      discMesh.position.set(-5, 0, 0);
      const discBell = new THREE.Mesh(new THREE.CylinderGeometry(dR * 0.56, dR * 0.60, 22, 20), ST.mats.darkTrim);
      discBell.rotation.z = Math.PI / 2;
      discBell.position.set(-8, 0, 0);
      spinGrp.add(discMesh, discBell);

      const tireMesh = new THREE.Mesh(geos.tireGeo, ST.mats.tireTread);
      tireMesh.castShadow = true;
      tireMesh.receiveShadow = true;
      const sideOut = new THREE.Mesh(geos.sideRingGeo, ST.mats.tireSide);
      sideOut.position.set(tW * 0.5 + 1.5, 0, 0);
      const sideIn = new THREE.Mesh(geos.sideRingGeo, ST.mats.tireSide);
      sideIn.rotation.y = Math.PI;
      sideIn.position.set(-tW * 0.5 - 1.5, 0, 0);
      spinGrp.add(tireMesh, sideOut, sideIn);

      // Baja off-road tread lugs
      if (co.isBaja) {
        const lugCount = 20;
        const lugGeo = new THREE.BoxGeometry(tW * 0.36, 22, 13);
        for (let l = 0; l < lugCount; l++) {
          const ang = (l / lugCount) * Math.PI * 2;
          const rowSign = (l % 2 === 0) ? 1 : -1;
          const lug = new THREE.Mesh(lugGeo, ST.mats.tireTread);
          lug.position.set(rowSign * tW * 0.22, Math.cos(ang) * (tR - 2), Math.sin(ang) * (tR - 2));
          lug.rotation.x = ang;
          spinGrp.add(lug);
        }
      }

      const rimGrp = new THREE.Group();
      rimGrp.position.set(etOff, 0, 0);
      const barrelMesh = new THREE.Mesh(geos.barrelGeo, ST.mats.rim);
      barrelMesh.castShadow = true;
      rimGrp.add(barrelMesh);

      const spokeX = tW * 0.5 - (co.isBaja ? 32 : 24);
      if (co.isGT3) {
        const pairCount = 5;
        for (let s = 0; s < pairCount; s++) {
          const baseAng = (s / pairCount) * Math.PI * 2;
          for (const da of [-0.17, 0.17]) {
            const ang = baseAng + da;
            const spoke = new THREE.Mesh(new THREE.BoxGeometry(10, 12, rimR * 0.88), ST.mats.rim);
            spoke.position.set(spokeX, Math.cos(ang) * rimR * 0.49, Math.sin(ang) * rimR * 0.49);
            spoke.rotation.x = ang + Math.PI / 2 + da * 0.65;
            rimGrp.add(spoke);
          }
        }
      } else {
        const spokeCount = co.isBaja ? 6 : 8;
        for (let s = 0; s < spokeCount; s++) {
          const ang = (s / spokeCount) * Math.PI * 2;
          const spoke = new THREE.Mesh(new THREE.BoxGeometry(10, co.isBaja ? 20 : 15, rimR * 0.92), ST.mats.rim);
          spoke.position.set(spokeX, Math.cos(ang) * rimR * 0.48, Math.sin(ang) * rimR * 0.48);
          spoke.rotation.x = ang + Math.PI / 2;
          rimGrp.add(spoke);
        }
      }
      if (co.isBaja) {
        const beadRing = new THREE.Mesh(new THREE.TorusGeometry(rimR - 4, 5, 8, 28), ST.mats.aluminum);
        beadRing.rotation.y = Math.PI / 2;
        beadRing.position.set(tW * 0.5 - 10, 0, 0);
        rimGrp.add(beadRing);
      }

      const centerHub = new THREE.Mesh(new THREE.CylinderGeometry(28, 32, 34, 16), ST.mats.rim);
      centerHub.rotation.z = Math.PI / 2;
      centerHub.position.set(spokeX - 2, 0, 0);
      const centerNut = new THREE.Mesh(new THREE.CylinderGeometry(14, 17, 22, 6), ST.mats.centerLock);
      centerNut.rotation.z = Math.PI / 2;
      centerNut.position.set(spokeX + 16, 0, 0);
      rimGrp.add(centerHub, centerNut);

      spinGrp.add(rimGrp);
      carrierGrp.add(spinGrp);
      grp.add(carrierGrp);

      // 3D Force Overlay (Friction circle + horizontal traction vector + vertical Fz column)
      const forceGrp = new THREE.Group();
      const fricMat = new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false });
      const fricFillMat = new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide, transparent: true, opacity: 0.14, depthWrite: false });
      const vecHMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.90 });
      const vecZMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
      const fricRing = new THREE.Mesh(forceRingGeo, fricMat);
      const fricDisk = new THREE.Mesh(new THREE.CircleGeometry(1, 32), fricFillMat);
      fricDisk.position.z = -0.5;
      const vecHShaft = new THREE.Mesh(unitCyl, vecHMat);
      const vecHHead = new THREE.Mesh(forceConeGeo, vecHMat);
      const vecZCol = new THREE.Mesh(unitCyl, vecZMat);
      [fricRing, fricDisk, vecHShaft, vecHHead, vecZCol].forEach(m => { m._ownsMat = true; forceGrp.add(m); });
      forceGrp.visible = false;
      grp.add(forceGrp);

      ST.carRoot.add(grp);

      corners[key] = {
        key, axis, sx, grp, isDirect,
        lcaF, lcaR, ucaF, ucaR, strut, tieRod, halfshaft, joints,
        knk1, knk2, knk3,
        rockerMesh, rockerAxle, dmpBody, dmpShaft, springMesh, L_spr0,
        carrierGrp, spinGrp, calGroup, dR, discMesh,
        forceGrp, fricRing, fricDisk, vecHShaft, vecHHead, vecZCol,
        linkForceMats: null
      };
    });
    return corners;
  }

  function buildArbAssemblies(unitCyl) {
    const arbs = {};
    const arbGrp = new THREE.Group();
    for (const ax of ["front", "rear"]) {
      const bar = new THREE.Mesh(unitCyl, ST.mats.pushrod);
      const armR = new THREE.Mesh(unitCyl, ST.mats.aluminum);
      const armL = new THREE.Mesh(unitCyl, ST.mats.aluminum);
      const dropR = new THREE.Mesh(unitCyl, ST.mats.tieRod);
      const dropL = new THREE.Mesh(unitCyl, ST.mats.tieRod);
      [bar, armR, armL, dropR, dropL].forEach(m => { m.castShadow = true; arbGrp.add(m); });
      arbs[ax] = { bar, armR, armL, dropR, dropL };
    }
    ST.carRoot.add(arbGrp);
    return { arbGrp, arbs };
  }

  function buildRcOverlay(unitSphere) {
    const rcGrp = new THREE.Group();
    const rcMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.92 });
    const lineMat = new THREE.LineBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.85 });
    const frontDot = new THREE.Mesh(unitSphere, rcMat);
    const rearDot = new THREE.Mesh(unitSphere, rcMat);
    frontDot.scale.setScalar(18);
    rearDot.scale.setScalar(18);
    frontDot._ownsMat = true;
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
    const rcLine = new THREE.Line(lineGeo, lineMat);
    rcLine._ownsMat = true;
    rcGrp.add(frontDot, rearDot, rcLine);
    rcGrp.visible = false;
    ST.carRoot.add(rcGrp);
    return { rcGrp, frontDot, rearDot, rcLine };
  }

  function orientBetween(mesh, a, b, r) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const L = Math.hypot(dx, dy, dz) || 1e-4;
    mesh.position.set((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5);
    ST.tmpV1.set(dx / L, dy / L, dz / L);
    mesh.quaternion.setFromUnitVectors(ST.upY, ST.tmpV1);
    mesh.scale.set(r, L, r);
  }

  Object.assign(NS.core, { ST, CFG, getCarS, clearGroup, createUnitCylinder, addTubeMesh, addBoxMesh, buildSuspensionCorners, buildArbAssemblies, buildRcOverlay, buildCarKey, applyMaterialModes, orientBetween });

  function buildTrianglePlate(mesh, p1, p2, p3, halfThick) {
    // 3D triangular rocker plate with front/back faces and bevel walls
    const ux = p2[0] - p1[0], uy = p2[1] - p1[1], uz = p2[2] - p1[2];
    const vx = p3[0] - p1[0], vy = p3[1] - p1[1], vz = p3[2] - p1[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx = (nx / nl) * halfThick; ny = (ny / nl) * halfThick; nz = (nz / nl) * halfThick;

    const a1 = [p1[0] + nx, p1[1] + ny, p1[2] + nz], b1 = [p2[0] + nx, p2[1] + ny, p2[2] + nz], c1 = [p3[0] + nx, p3[1] + ny, p3[2] + nz];
    const a2 = [p1[0] - nx, p1[1] - ny, p1[2] - nz], b2 = [p2[0] - nx, p2[1] - ny, p2[2] - nz], c2 = [p3[0] - nx, p3[1] - ny, p3[2] - nz];

    const verts = new Float32Array([
      ...a1, ...b1, ...c1,
      ...a2, ...c2, ...b2,
      ...a1, ...a2, ...b2, ...a1, ...b2, ...b1,
      ...b1, ...b2, ...c2, ...b1, ...c2, ...c1,
      ...c1, ...c2, ...a2, ...c1, ...a2, ...a1
    ]);
    if (mesh.geometry) mesh.geometry.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    mesh.geometry = geo;
  }

  function applyMaterialModes(opts) {
    if (!ST.mats || !ST.parts) return;
    const liv = LIVERIES[(opts && opts.livery) || CFG.livery] || LIVERIES.green;
    ST.mats.paint.color.setHex(liv.paint);
    ST.mats.accent.color.setHex(liv.accent);
    ST.mats.rim.color.setHex(liv.rim);
    ST.mats.caliper.color.setHex(liv.cal);

    const forceXray = !!(opts && opts.forceXray);
    const onlyAxis = opts && opts.onlyAxis;
    const xray = CFG.shellMode === "xray" || forceXray;
    const pureSusp = isPureSuspActive();

    const setXray = (mat, op, baseOp) => {
      const nextOp = xray ? op : (baseOp !== undefined ? baseOp : 1.0);
      const trans = xray || (baseOp !== undefined && baseOp < 1.0);
      const dw = !trans;
      if (mat.transparent !== trans || mat.opacity !== nextOp || mat.depthWrite !== dw) {
        mat.transparent = trans;
        mat.opacity = nextOp;
        mat.depthWrite = dw;
      }
    };
    const isAutoFrontGhost = forceXray && CFG.shellMode !== "xray";
    setXray(ST.mats.paint, isAutoFrontGhost ? 0.20 : 0.24);
    setXray(ST.mats.carbon, isAutoFrontGhost ? 0.22 : 0.26);
    setXray(ST.mats.accent, isAutoFrontGhost ? 0.26 : 0.30);
    setXray(ST.mats.darkTrim, isAutoFrontGhost ? 0.18 : 0.22);
    if (ST.mats.skid) setXray(ST.mats.skid, isAutoFrontGhost ? 0.22 : 0.30);
    if (ST.mats.glass) setXray(ST.mats.glass, isAutoFrontGhost ? 0.14 : 0.20, 0.62);

    const CS = getCarS();
    const show = getShowFlags(CS, opts);
    const p = ST.parts;
    p.aeroBodyGroup.visible = !pureSusp && !!show.frame_main;
    p.fFront.visible = !!show.frame_front;
    p.fSide.visible  = !!show.frame_side;
    p.fMain.visible  = !!show.frame_main;
    p.fRear.visible  = !!show.frame_rear;
    p.frameGroup.visible = p.isOpenFrame ? !!show.frame_main : (xray || !show.frame_main);
    p.powertrainGroup.visible = (xray || !p.aeroBodyGroup.visible || p.isOpenFrame) && !!show.powertrain;
    p.steerGroup.visible = (!onlyAxis || onlyAxis === "front") && (!!show.steer_rack || !!show.steer_col || !!show.steer_wheel);
    if (p.arbGrp) p.arbGrp.visible = !!show.arb;

    const showInternalSusp = xray || !p.aeroBodyGroup.visible || p.isOpenFrame;
    p.showInternalSusp = showInternalSusp;
    for (const key of ["FR", "FL", "RR", "RL"]) {
      const c = p.corners && p.corners[key];
      if (!c) continue;
      c.rockerMesh.visible = !c.isDirect && showInternalSusp;
      c.rockerAxle.visible = !c.isDirect && showInternalSusp;
      c.dmpBody.visible    = showInternalSusp || c.isDirect;
      c.dmpShaft.visible   = showInternalSusp || c.isDirect;
      c.springMesh.visible = showInternalSusp || c.isDirect;
      if (c.joints && c.joints.ST_I) c.joints.ST_I.visible = !c.isDirect && showInternalSusp;
    }
  }

  function buildActiveVehicle() {
    const CS = getCarS();
    if (typeof CS !== "undefined" && CS) {
      if ((CS.vehicleType === "baja" || CS.vehicleType === "trophy_truck") && NS.builders.buildBajaCar) { NS.builders.buildBajaCar(); return; }
      if (["gt3", "gt3_sport", "drift_v8", "lmp_hybrid"].includes(CS.vehicleType) && NS.builders.buildGT3Car) { NS.builders.buildGT3Car(); return; }
    }
    if (NS.builders.buildFormulaCar) NS.builders.buildFormulaCar();
  }

  function linkHeatColor(ratio) {
    // ratio > 0 (tension): coral/amber-red; ratio < 0 (compression): cyan-blue; near 0: steel slate
    const a = Math.min(1, Math.abs(ratio));
    if (ratio >= 0) {
      return new THREE.Color(0x3b4454).lerp(new THREE.Color(0xef4444), a);
    }
    return new THREE.Color(0x3b4454).lerp(new THREE.Color(0x06b6d4), a);
  }

  function ensureCornerForceMats(c) {
    if (c.linkForceMats) return c.linkForceMats;
    const mk = (base) => base.clone();
    c.linkForceMats = {
      lcaF: mk(ST.mats.wishbone),
      lcaR: mk(ST.mats.wishbone),
      ucaF: mk(ST.mats.wishbone),
      ucaR: mk(ST.mats.wishbone),
      tieRod: mk(ST.mats.tieRod),
      strut: mk(ST.mats.pushrod)
    };
    return c.linkForceMats;
  }

  function buildStaticMechCorner(axCfg, axName, dzMm) {
    const hp = axCfg.hp || {};
    const tR = (axCfg.tire && axCfg.tire.R) || 235;
    const dz = Number.isFinite(dzMm) ? dzMm : 0;
    const ptOr = (k, def) => (hp[k] ? hp[k] : def);
    const shiftZ = (p, frac) => [p[0], p[1], p[2] + dz * frac];
    const dmpB = ptOr("DMP_BODY", [180, 0, 320]);
    const stOut = ptOr("STRUT_OUT", hp.LCA_F || [480, 0, 200]);
    const n = [
      { p: shiftZ(ptOr("LBJ", [520, 0, 180]), 1.0) },
      { p: shiftZ(ptOr("UBJ", [490, 0, 340]), 1.0) },
      { p: shiftZ(ptOr("WC", [600, 0, tR]), 1.0) },
      { p: shiftZ(ptOr("TRO", [510, -90, 220]), 1.0) },
      { p: [...ptOr("LCA_F", [180, 150, 170])] },
      { p: [...ptOr("LCA_R", [180, -150, 170])] },
      { p: [...ptOr("UCA_F", [220, 130, 310])] },
      { p: [...ptOr("UCA_R", [220, -130, 310])] },
      { p: shiftZ(stOut, Math.abs(stOut[0]) > 400 ? 0.65 : 0.35) },
      { p: [...ptOr("STRUT_IN", dmpB)] },
      { p: [...ptOr("RCK_AX_A", dmpB)] },
      { p: [...ptOr("RCK_AX_B", dmpB)] },
      { p: [...ptOr("RCK_DMP", dmpB)] },
      { p: [...dmpB] }
    ];
    const idx = {
      LBJ: 0, UBJ: 1, WC: 2, TRO: 3,
      LCA_F: 4, LCA_R: 5, UCA_F: 6, UCA_R: 7,
      STRUT_OUT: 8, STRUT_IN: 9, RCK_AX_A: 10, RCK_AX_B: 11, RCK_DMP: 12, DMP_BODY: 13
    };
    const wc = n[2].p;
    const camRad = ((axCfg.cam0 || 0) * Math.PI) / 180;
    return {
      M: { n, idx },
      m: {
        ax: [Math.cos(camRad), 0, Math.sin(camRad)],
        cp: [wc[0], wc[1], wc[2] - tR],
        rcH: axName === "front" ? 45 : 65
      }
    };
  }

  function estimateAnalysisCornerLoads(wb) {
    const CS = getCarS();
    const fW = ((CS.front.mS || 0) * 0.5 + (CS.front.mU || 0)) * 9.81;
    const rW = ((CS.rear.mS || 0) * 0.5 + (CS.rear.mU || 0)) * 9.81;
    const gy = (CS.qs && Number.isFinite(CS.qs.gy)) ? CS.qs.gy : 0;
    const gx = (CS.qs && Number.isFinite(CS.qs.gx)) ? CS.qs.gx : 0;
    const fz = { FL: fW, FR: fW, RL: rW, RR: rW };
    if (typeof solveQuasiStatic === "function" && (!ST.overrideS || (typeof S !== "undefined" && CS === S))) {
      try {
        const qs = solveQuasiStatic(gy, gx);
        if (qs && qs.fz && Number.isFinite(qs.fz.FL)) {
          fz.FL = qs.fz.FL; fz.FR = qs.fz.FR; fz.RL = qs.fz.RL; fz.RR = qs.fz.RR;
        }
      } catch (e) {}
    }
    return {
      FR: { fx: fz.FR * gy, fy: fz.FR * gx, fz: fz.FR },
      FL: { fx: fz.FL * gy, fy: fz.FL * gx, fz: fz.FL },
      RR: { fx: fz.RR * gy, fy: fz.RR * gx, fz: fz.RR },
      RL: { fx: fz.RL * gy, fy: fz.RL * gx, fz: fz.RL }
    };
  }

  function syncCarPose(opts) {
    ST.overrideS = (opts && opts.carCfg) ? opts.carCfg : null;
    try {
    const CS = getCarS();
    const wantKey = buildCarKey();
    let bankEntry = ST.carBank[wantKey];
    if (!bankEntry) {
      const carRoot = new THREE.Group();
      carRoot.matrixAutoUpdate = false;
      ST.scene.add(carRoot);
      ST.carRoot = carRoot;
      ST.parts = null;
      buildActiveVehicle();
      bankEntry = { carRoot, parts: ST.parts, key: wantKey };
      ST.carBank[wantKey] = bankEntry;
      ST.carBankOrder.push(wantKey);
      while (ST.carBankOrder.length > 18) {
        const oldK = ST.carBankOrder.shift();
        if (oldK && oldK !== wantKey && ST.carBank[oldK]) {
          clearGroup(ST.carBank[oldK].carRoot);
          ST.scene.remove(ST.carBank[oldK].carRoot);
          delete ST.carBank[oldK];
        }
      }
    }
    for (const k in ST.carBank) {
      if (ST.carBank[k] && ST.carBank[k].carRoot) {
        ST.carBank[k].carRoot.visible = (k === wantKey);
      }
    }
    if (ST._initCarRoot && ST._initCarRoot !== bankEntry.carRoot) {
      ST._initCarRoot.visible = false;
    }
    ST.carRoot = bankEntry.carRoot;
    ST.parts = bankEntry.parts;
    ST.carKey = wantKey;

    applyMaterialModes(opts);

    const p = ST.parts;
    const wb = CS.wb || 1550;
    const yF = wb * 0.5, yR = -wb * 0.5;

    // Driver helmet visibility (hide in cockpit POV)
    p.driverGroup.visible = !(opts && opts.hideDriver);

    // Optional DRS rear flap visual pitch
    if (p.rwFlap2M) {
      const drsOpen = !!(opts && opts.drs);
      p.rwFlap2M.rotation.x = drsOpen ? 0.30 : 0.0;
      p.rwFlap2M.position.set(0, p.rwFlap2BaseY, p.rwFlap2BaseZ + (drsOpen ? 4 : 0));
    }

    // Steering rack & wheel live angle
    const rackVal = (opts && typeof opts.rack === "number") ? opts.rack : (CS.rack || 0);
    const swVal = (opts && typeof opts.swAngle === "number") ? opts.swAngle : (CS.swAngle || 0);
    if (p.rackRod) p.rackRod.position.x = -rackVal;
    if (p.swSpin) p.swSpin.rotation.z = -swVal * (Math.PI / 180);

    // Braking thermal glow on rotor & caliper
    const brk = (opts && opts.brakeIntensity) ? Math.max(0, Math.min(1, opts.brakeIntensity)) : 0;
    ST.mats.disc.emissive.setRGB(brk * 0.55, brk * 0.14, 0.02 * brk);

    const stageTel = opts && opts.telemetry && opts.telemetry.Fz ? opts.telemetry : null;
    const isForeignCfg = !!(opts && opts.carCfg && (typeof S === "undefined" || CS.vehicleType !== S.vehicleType || CS.wb !== S.wb || CS.front.tire.R !== S.front.tire.R));
    const dynTravel = (opts && opts.telemetry && opts.telemetry.travel) ? opts.telemetry.travel : null;
    const mapCorner = isForeignCfg ? {
      FR: Object.assign(buildStaticMechCorner(CS.front, "front", dynTravel ? dynTravel.FR : 0), { yOff: yF, driven: false }),
      FL: Object.assign(buildStaticMechCorner(CS.front, "front", dynTravel ? dynTravel.FL : 0), { yOff: yF, driven: false }),
      RR: Object.assign(buildStaticMechCorner(CS.rear,  "rear",  dynTravel ? dynTravel.RR : 0), { yOff: yR, driven: true  }),
      RL: Object.assign(buildStaticMechCorner(CS.rear,  "rear",  dynTravel ? dynTravel.RL : 0), { yOff: yR, driven: true  })
    } : {
      FR: { M: SIM.FR, m: SIM.mFR, yOff: yF, driven: false },
      FL: { M: SIM.FL, m: SIM.mFL, yOff: yF, driven: false },
      RR: { M: SIM.RR, m: SIM.mRR, yOff: yR, driven: true  },
      RL: { M: SIM.RL, m: SIM.mRL, yOff: yR, driven: true  }
    };

    const ptSpecSrc = (CS && CS._ptSpec && CS._ptSpec.drive)
      ? CS._ptSpec
      : ((typeof POWERTRAIN !== "undefined" && POWERTRAIN.getActiveSpec) ? POWERTRAIN.getActiveSpec() : null);
    if (ptSpecSrc && ptSpecSrc.drive) {
      mapCorner.FR.driven = ptSpecSrc.drive === "FWD" || ptSpecSrc.drive === "AWD" || ptSpecSrc.drive === "4WD";
      mapCorner.FL.driven = mapCorner.FR.driven;
      mapCorner.RR.driven = ptSpecSrc.drive === "RWD" || ptSpecSrc.drive === "AWD" || ptSpecSrc.drive === "4WD";
      mapCorner.RL.driven = mapCorner.RR.driven;
    }

    const poseShow = getShowFlags(CS, opts);
    const forceOn = !!(poseShow.force && ((opts && opts.carCfg) ? (CS.show && CS.show.force) : (typeof S !== "undefined" && S && S.show && S.show.force)));
    // Note: VehicleDynamics15DOF uses +Fx = longitudinal forward (+Y here), +Fy = right lateral (+X here)
    const cornerLoads = forceOn ? (stageTel ? {
      FR: { fx: (stageTel.Fy && stageTel.Fy.FR) || 0, fy: (stageTel.Fx && stageTel.Fx.FR) || 0, fz: stageTel.Fz.FR || 0 },
      FL: { fx: (stageTel.Fy && stageTel.Fy.FL) || 0, fy: (stageTel.Fx && stageTel.Fx.FL) || 0, fz: stageTel.Fz.FL || 0 },
      RR: { fx: (stageTel.Fy && stageTel.Fy.RR) || 0, fy: (stageTel.Fx && stageTel.Fx.RR) || 0, fz: stageTel.Fz.RR || 0 },
      RL: { fx: (stageTel.Fy && stageTel.Fy.RL) || 0, fy: (stageTel.Fx && stageTel.Fx.RL) || 0, fz: stageTel.Fz.RL || 0 }
    } : estimateAnalysisCornerLoads(wb)) : null;

    const onlyAxis = opts && opts.onlyAxis;

    // Update 3D ARB torsion bars & LCA drop-links when enabled
    if (p.arbs) {
      for (const [ax, yOff, rK, lK] of [["front", yF, "FR", "FL"], ["rear", yR, "RR", "RL"]]) {
        const ab = p.arbs[ax];
        const stAx = CS[ax];
        const showAx = !!poseShow.arb && stAx && stAx.arb && stAx.arb.d > 0.5 && (!onlyAxis || onlyAxis === ax) && typeof arbGeom === "function";
        [ab.bar, ab.armR, ab.armL, ab.dropR, ab.dropL].forEach(mesh => { mesh.visible = showAx; });
        if (showAx) {
          const mrInfo = mapCorner[rK], mlInfo = mapCorner[lK];
          const lbjR = (mrInfo && mrInfo.M && mrInfo.M.n) ? mrInfo.M.n[mrInfo.M.idx.LBJ].p : stAx.hp.LBJ;
          const lbjL = (mlInfo && mlInfo.M && mlInfo.M.n) ? mlInfo.M.n[mlInfo.M.idx.LBJ].p : stAx.hp.LBJ;
          const gR = arbGeom(lbjR, stAx), gL = arbGeom(lbjL, stAx);
          const brR = Math.max(4, Math.min(18, stAx.arb.d * 0.44));
          const pBarR = [gR.xa, gR.ay + yOff, gR.az], pBarL = [-gL.xa, gL.ay + yOff, gL.az];
          const pArmR = [gR.E[0], gR.E[1] + yOff, gR.E[2]], pArmL = [-gL.E[0], gL.E[1] + yOff, gL.E[2]];
          const pAttR = [gR.P[0], gR.P[1] + yOff, gR.P[2]], pAttL = [-gL.P[0], gL.P[1] + yOff, gL.P[2]];
          orientBetween(ab.bar, pBarL, pBarR, brR);
          orientBetween(ab.armR, pBarR, pArmR, Math.max(4, brR * 0.72));
          orientBetween(ab.armL, pBarL, pArmL, Math.max(4, brR * 0.72));
          orientBetween(ab.dropR, pArmR, pAttR, 4.5);
          orientBetween(ab.dropL, pArmL, pAttL, 4.5);
        }
      }
    }

    // Update 3D Roll Center markers when enabled
    if (p.rcOverlay) {
      const showRc = !!(poseShow.ic && (forceOn || CFG.shellMode === "xray" || (opts && opts.forceXray)) && !isPureSuspActive());
      p.rcOverlay.rcGrp.visible = showRc;
      if (showRc) {
        const rcF = (mapCorner.FR && mapCorner.FR.m && Number.isFinite(mapCorner.FR.m.rcH)) ? mapCorner.FR.m.rcH : 45;
        const rcR = (mapCorner.RR && mapCorner.RR.m && Number.isFinite(mapCorner.RR.m.rcH)) ? mapCorner.RR.m.rcH : 65;
        p.rcOverlay.frontDot.position.set(0, yF, rcF);
        p.rcOverlay.rearDot.position.set(0, yR, rcR);
        const posAttr = p.rcOverlay.rcLine.geometry.getAttribute("position");
        posAttr.setXYZ(0, 0, yF, rcF);
        posAttr.setXYZ(1, 0, yR, rcR);
        posAttr.needsUpdate = true;
      }
    }
  function _syncCornerForceOverlay(c, ld, m, T, WC, hp, isDirect) {
    const CP = m.cp ? T(m.cp) : [WC[0], WC[1], WC[2] - (CS[c.axis].tire.R || 230)];
    const fzVal = Math.max(0, ld.fz || 0);
    const fzNorm = Math.max(800, fzVal);
    const mags = solveCornerLinkLoadsJS({
      LCA_F: hp.LAF, LCA_R: hp.LAR, LBJ: hp.LBJ,
      UCA_F: hp.UAF, UCA_R: hp.UAR, UBJ: hp.UBJ,
      RACK: hp.RCK, TRO: hp.TRO,
      STRUT_BASE: isDirect ? hp.DMP_B : hp.ST_I, ST_O: hp.ST_O
    }, WC, CP, [ld.fx || 0, ld.fy || 0, fzVal]);

    const fm = ensureCornerForceMats(c);
    const mapLink = [
      [c.lcaF, fm.lcaF, 0], [c.lcaR, fm.lcaR, 1],
      [c.ucaF, fm.ucaF, 2], [c.ucaR, fm.ucaR, 3],
      [c.tieRod, fm.tieRod, 4], [c.strut, fm.strut, 5]
    ];
    for (const [mesh, mat, idx] of mapLink) {
      const col = linkHeatColor(mags[idx] / fzNorm);
      mat.color.copy(col);
      mat.emissive.copy(col).multiplyScalar(0.35);
      mesh.material = mat;
    }

    c.forceGrp.visible = true;
    const refFz = Math.max(400, ((S[c.axis].mS || 0) * 0.5 + (S[c.axis].mU || 0)) * 9.81);
    const fCap = Math.max(120, 1.45 * fzVal);
    const tW = S[c.axis].tire.W || 200;
    const rMax = Math.max(60, Math.min(300, tW * 0.92 * Math.sqrt(Math.max(0.05, fzVal / refFz))));
    const fh = Math.hypot(ld.fx || 0, ld.fy || 0);
    const sat = Math.min(1.15, fh / fCap);
    const fCol = sat > 0.88 ? 0xef4444 : (sat > 0.58 ? 0xf59e0b : 0x34d399);
    c.fricRing.material.color.setHex(fCol);
    c.fricDisk.material.color.setHex(fCol);
    c.fricRing.position.set(CP[0], CP[1], CP[2] + 3);
    c.fricRing.scale.set(rMax, rMax, 1);
    c.fricDisk.position.set(CP[0], CP[1], CP[2] + 2);
    c.fricDisk.scale.set(rMax, rMax, 1);

    const fzLen = Math.min(340, Math.max(16, (fzVal / refFz) * 145));
    orientBetween(c.vecZCol, [CP[0], CP[1], CP[2] + 3], [CP[0], CP[1], CP[2] + 3 + fzLen], 7.5);

    const hLen = Math.min(rMax * 1.15, rMax * (fh / fCap));
    if (hLen > 14) {
      c.vecHShaft.visible = true; c.vecHHead.visible = true;
      const hx = (ld.fx || 0) / fh, hy = (ld.fy || 0) / fh;
      const tipLen = Math.min(34, Math.max(16, hLen * 0.34));
      const p0 = [CP[0], CP[1], CP[2] + 9];
      const pMid = [CP[0] + hx * (hLen - tipLen), CP[1] + hy * (hLen - tipLen), CP[2] + 9];
      orientBetween(c.vecHShaft, p0, pMid, 7.5);
      c.vecHHead.position.set(CP[0] + hx * (hLen - tipLen * 0.5), CP[1] + hy * (hLen - tipLen * 0.5), CP[2] + 9);
      ST.tmpV1.set(hx, hy, 0);
      c.vecHHead.quaternion.setFromUnitVectors(ST.upY, ST.tmpV1);
      c.vecHHead.scale.set(17, tipLen, 17);
    } else {
      c.vecHShaft.visible = false; c.vecHHead.visible = false;
    }
  }

  function _syncCornerMesh(key, c, info, p, forceOn, cornerLoads, opts) {
    c.grp.visible = true;
    const sx = c.sx;
    const yOff = info.yOff;
    const m = info.m || metrics(info.M, c.axis);
    const T = pt => [pt[0] * sx, pt[1] + yOff, pt[2]];
    const N = id => T(info.M.n[info.M.idx[id]].p);

    const LBJ = N("LBJ"), UBJ = N("UBJ"), WC = N("WC"), TRO = N("TRO");
    const LAF = N("LCA_F"), LAR = N("LCA_R"), UAF = N("UCA_F"), UAR = N("UCA_R");
    const ST_O = N("STRUT_OUT"), ST_I = N("STRUT_IN");
    const RK_A = N("RCK_AX_A"), RK_B = N("RCK_AX_B"), RK_D = N("RCK_DMP"), DMP_B = N("DMP_BODY");

    orientBetween(c.lcaF, LAF, LBJ, 7.5);
    orientBetween(c.lcaR, LAR, LBJ, 7.5);
    if (c.ucaF) { c.ucaF.visible = true; orientBetween(c.ucaF, UAF, UBJ, 6.5); }
    if (c.ucaR) { c.ucaR.visible = true; orientBetween(c.ucaR, UAR, UBJ, 6.5); }
    if (c.knk1) c.knk1.visible = true;
    orientBetween(c.knk1, LBJ, UBJ, 11);
    orientBetween(c.knk2, LBJ, WC, 12);
    orientBetween(c.knk3, UBJ, WC, 11);

    c.joints.LBJ.position.set(LBJ[0], LBJ[1], LBJ[2]);
    c.joints.UBJ.position.set(UBJ[0], UBJ[1], UBJ[2]);
    c.joints.TRO.position.set(TRO[0], TRO[1], TRO[2]);
    c.joints.ST_O.position.set(ST_O[0], ST_O[1], ST_O[2]);
    c.joints.ST_I.position.set(ST_I[0], ST_I[1], ST_I[2]);

    const CS = getCarS();
    const show = getShowFlags(CS, opts);
    const RCK = c.axis === "front"
      ? [CS.front.hp.RACK[0] * sx - (CS.rack || 0), CS.front.hp.RACK[1] + yOff, CS.front.hp.RACK[2]]
      : [CS.rear.hp.RACK[0] * sx, CS.rear.hp.RACK[1] + yOff, CS.rear.hp.RACK[2]];
    if (c.axis === "front") {
      c.tieRod.visible = !!show.steer;
      orientBetween(c.tieRod, RCK, TRO, 6.5);
    } else {
      c.tieRod.visible = false;
    }

    const showInt = !!p.showInternalSusp;
    const isDirect = CS[c.axis].arch === "direct";
    const elStart = isDirect ? ST_O : RK_D;
    if (isDirect) {
      c.rockerMesh.visible = false;
      c.rockerAxle.visible = false;
      c.strut.visible = false;
      c.joints.ST_I.visible = false;
    } else {
      const showRck = !!show.rocker && showInt;
      c.rockerMesh.visible = showRck;
      c.rockerAxle.visible = showRck;
      c.strut.visible = true;
      c.joints.ST_I.visible = showInt;
      orientBetween(c.strut, ST_O, ST_I, 7.5);
      if (showRck) {
        buildTrianglePlate(c.rockerMesh, lerp3(RK_A, RK_B, 0.5), ST_I, RK_D, 6);
        orientBetween(c.rockerAxle, RK_A, RK_B, 10);
      }
    }
    const showEl = !!show.elastic && (showInt || isDirect);
    c.dmpBody.visible = showEl; c.dmpShaft.visible = showEl; c.springMesh.visible = showEl;
    if (showEl) {
      const midD = lerp3(elStart, DMP_B, isDirect ? 0.52 : 0.54);
      orientBetween(c.dmpBody, elStart, midD, isDirect ? 16 : 15);
      orientBetween(c.dmpShaft, midD, DMP_B, isDirect ? 9 : 8.5);
      const Lnow = dst(elStart, DMP_B) || c.L_spr0;
      orientBetween(c.springMesh, elStart, DMP_B, 1);
      c.springMesh.position.set(elStart[0], elStart[1], elStart[2]);
      c.springMesh.scale.set(1, Lnow / c.L_spr0, 1);
    }
    const showHeave3rd = showEl && !isDirect && RK_D[0] > 0
      && typeof heave3rdActive === "function" && heave3rdActive(CS[c.axis]);
    if (showHeave3rd || c._heave3rdGrp) {
      if (!c._heave3rdGrp && c.springMesh && c.springMesh.parent) {
        const hg = new THREE.Group();
        const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
        const mkC = (hex, m, r) => new THREE.Mesh(cylGeo, new THREE.MeshStandardMaterial({ color: hex, metalness: m, roughness: r }));
        hg._body = mkC(0x0ea5e9, 0.55, 0.35);
        hg._coil = mkC(0xf59e0b, 0.35, 0.45);
        hg._linkL = mkC(0x94a3b8, 0.7, 0.3);
        hg._linkR = mkC(0x94a3b8, 0.7, 0.3);
        hg.add(hg._body, hg._coil, hg._linkL, hg._linkR);
        c.springMesh.parent.add(hg);
        c._heave3rdGrp = hg;
      }
      if (c._heave3rdGrp) {
        c._heave3rdGrp.visible = !!showHeave3rd;
        if (showHeave3rd) {
          const yC = (DMP_B[1] + RK_D[1]) * 0.5 + 22;
          const zC = Math.max(DMP_B[2], RK_D[2]) + 28;
          const hL = [-68, yC, zC], hR = [68, yC, zC], hMid = [0, yC, zC];
          orientBetween(c._heave3rdGrp._body, hL, hMid, 11.0);
          orientBetween(c._heave3rdGrp._coil, hMid, hR, 14.0);
          orientBetween(c._heave3rdGrp._linkL, [-Math.abs(RK_D[0]), RK_D[1], RK_D[2]], hL, 5.0);
          orientBetween(c._heave3rdGrp._linkR, [Math.abs(RK_D[0]), RK_D[1], RK_D[2]], hR, 5.0);
        }
      }
    }

    if (show.halfshaft && info.driven) {
      c.halfshaft.visible = true;
      orientBetween(c.halfshaft, [135 * sx, yOff, 245], WC, 11);
    } else {
      c.halfshaft.visible = false;
    }

    c.carrierGrp.visible = !!show.wheel;
    if (show.wheel) {
      const axOut = nrm([m.ax[0] * sx, m.ax[1], m.ax[2]]);
      const uUp = nrm(sub([0, 0, 1], mul(axOut, dot([0, 0, 1], axOut))));
      const yLoc = mul(cross(axOut, uUp), -1);
      c.carrierGrp.matrix.set(
        axOut[0], yLoc[0], uUp[0], WC[0],
        axOut[1], yLoc[1], uUp[1], WC[1],
        axOut[2], yLoc[2], uUp[2], WC[2],
        0, 0, 0, 1
      );
      c.calGroup.visible = !!show.caliper;
      if (show.caliper) {
        const calSignY = (c.axis === "front" ? -1 : 1) * sx;
        const calAng = calSignY > 0 ? 0.35 : Math.PI - 0.35;
        const rCal = c.dR * 0.85;
        c.calGroup.position.set(-4, Math.cos(calAng) * rCal, Math.sin(calAng) * rCal);
        c.calGroup.rotation.x = calAng;
      }
      c.discMesh.visible = !!show.disc_vent;
      const spin = (opts && opts.wheelSpin && opts.wheelSpin[key] !== undefined)
        ? opts.wheelSpin[key]
        : ((global._tireSpinAngles && global._tireSpinAngles[key] !== undefined)
          ? global._tireSpinAngles[key] : (global._tireSpinAngle || 0));
      c.spinGrp.rotation.x = sx > 0 ? -spin : spin;
    }

    if (forceOn && cornerLoads) {
      _syncCornerForceOverlay(c, cornerLoads[key], m, T, WC, { LAF, LAR, LBJ, UAF, UAR, UBJ, RCK, TRO, DMP_B, ST_I, ST_O }, isDirect);
    } else {
      c.forceGrp.visible = false;
      if (c.linkForceMats) {
        c.lcaF.material = ST.mats.wishbone; c.lcaR.material = ST.mats.wishbone;
        c.ucaF.material = ST.mats.wishbone; c.ucaR.material = ST.mats.wishbone;
        c.tieRod.material = ST.mats.tieRod; c.strut.material = ST.mats.pushrod;
      }
    }
  }

    for (const key of ["FR", "FL", "RR", "RL"]) {
      const c = p.corners[key];
      const info = mapCorner[key];
      const showMirror = key === "FR" || key === "RR" || !!poseShow.mirror;
      if (!showMirror || (onlyAxis && c.axis !== onlyAxis) || !info.M || !info.M.n) {
        c.grp.visible = false;
        continue;
      }
      _syncCornerMesh(key, c, info, p, forceOn, cornerLoads, opts);
    }
    } finally {
      ST.overrideS = null;
    }
  }
  const syncFormulaPose = syncCarPose;

  function ensureSize(w, h, dpr) {
    const rw = Math.max(10, Math.round(w));
    const rh = Math.max(10, Math.round(h));
    const rd = Math.min(2, dpr || 1);
    if (ST.lastW !== rw || ST.lastH !== rh || ST.lastDpr !== rd) {
      ST.lastW = rw; ST.lastH = rh; ST.lastDpr = rd;
      ST.renderer.setPixelRatio(rd);
      ST.renderer.setSize(rw, rh, false);
    }
  }

  function setCameraBasis(eye, rt, up, fw, fovDist, w, h) {
    const cam = ST.camera;
    const f = Math.max(10, fovDist);
    cam.aspect = Math.max(0.1, w / Math.max(1, h));
    cam.fov = 2 * Math.atan((h * 0.5) / f) * (180 / Math.PI);
    cam.near = 40;
    cam.far = 260000;
    cam.updateProjectionMatrix();
    cam.matrixWorld.set(
      rt[0], up[0], -fw[0], eye[0],
      rt[1], up[1], -fw[1], eye[1],
      rt[2], up[2], -fw[2], eye[2],
      0, 0, 0, 1
    );
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
  }

  /* ============================================================================
     对外渲染入口 1：主工作台 4 号等轴测 3D 视口 (Iso Viewport)
     ============================================================================ */
  function renderIso(v) {
    if (!isActiveForView() || !initEngine()) return false;
    try {
      ensureSize(v.w, v.h, v.dpr || 1);

      syncFormulaPose({ hideDriver: false, drs: false, brakeIntensity: 0 });
      // Reset active carRoot to identity AFTER carBank swap
      ST.carRoot.matrix.identity();

      // Studio lighting & theme background
      const isDark = typeof V4 !== "undefined" ? V4.mode === "dark" : true;
      const bgHex = (typeof C !== "undefined" && C.bg) ? C.bg : (isDark ? "#111621" : "#f5efe4");
      ST.renderer.setClearColor(new THREE.Color(bgHex), 1.0);

      ST.studioGroup.visible = true;
      ST.stageShadowPlane.visible = false;
      ST.studioFloor.material.opacity = isDark ? 0.48 : 0.24;
      ST.studioGrid.visible = !!S.show.ground && isDark;
      if (ST.studioGridLight) ST.studioGridLight.visible = !!S.show.ground && !isDark;

      const s = ST.lights;
      s.sun.position.set(2800, 3800, 4800);
      s.sun.target.position.set(0, 0, 200);
      s.sun.updateMatrixWorld();
      s.sun.target.updateMatrixWorld();
      s.sun.intensity = isDark ? 2.0 : 2.25;
      s.hemi.intensity = isDark ? 0.55 : 0.72;

      setCameraBasis(v.eye, v.rt, v.up, v.fw, v.dist * v.s, v.w, v.h);
      ST.renderer.render(ST.scene, ST.camera);

      v.ctx.drawImage(ST.glCanvas, 0, 0, v.w, v.h);
      return true;
    } catch (e) {
      console.warn("CAR3D_GL.renderIso error:", e);
      return false;
    }
  }

  function setOrthoBasis(v) {
    if (!ST.orthoCam) {
      ST.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 100, 30000);
      ST.orthoCam.matrixAutoUpdate = false;
    }
    const cam = ST.orthoCam;
    const s = Math.max(1e-4, v.s || 0.5);
    const hw = (v.w * 0.5) / s;
    const hh = (v.h * 0.5) / s;
    cam.left = -hw;
    cam.right = hw;
    cam.top = hh;
    cam.bottom = -hh;
    cam.near = 100;
    cam.far = 30000;
    cam.updateProjectionMatrix();

    const rt = v.bx;
    const up = v.by;
    const camZ = [
      rt[1] * up[2] - rt[2] * up[1],
      rt[2] * up[0] - rt[0] * up[2],
      rt[0] * up[1] - rt[1] * up[0]
    ];
    const DIST = 12000;
    const eyeX = rt[0] * v.cx + up[0] * v.cy + camZ[0] * DIST;
    const eyeY = rt[1] * v.cx + up[1] * v.cy + camZ[1] * DIST;
    const eyeZ = rt[2] * v.cx + up[2] * v.cy + camZ[2] * DIST;

    cam.matrixWorld.set(
      rt[0], up[0], camZ[0], eyeX,
      rt[1], up[1], camZ[1], eyeY,
      rt[2], up[2], camZ[2], eyeZ,
      0, 0, 0, 1
    );
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
  }

  function renderOrtho(v) {
    if (!isActiveForView() || !v || v.type !== "o" || !initEngine()) return false;
    try {
      ensureSize(v.w, v.h, v.dpr || 1);

      const isFront = v.key === "front";
      syncFormulaPose({
        hideDriver: false,
        drs: false,
        brakeIntensity: 0,
        forceXray: isFront,
        onlyAxis: isFront ? ((typeof S !== "undefined" && S && S.axis) || "front") : null
      });
      ST.carRoot.matrix.identity();

      const isDark = typeof V4 !== "undefined" ? V4.mode === "dark" : true;
      ST.renderer.setClearColor(0x000000, 0.0);
      ST.studioGroup.visible = false;
      ST.stageShadowPlane.visible = false;

      const s = ST.lights;
      if (isFront) {
        s.sun.position.set(2200, -4200, 3800);
      } else if (v.key === "side") {
        s.sun.position.set(4600, 2200, 4200);
      } else {
        s.sun.position.set(2400, 3200, 5200);
      }
      s.sun.target.position.set(0, 0, 220);
      s.sun.updateMatrixWorld();
      s.sun.target.updateMatrixWorld();
      s.sun.intensity = isDark ? 2.0 : 2.2;
      s.hemi.intensity = isDark ? 0.68 : 0.80;

      setOrthoBasis(v);
      ST.renderer.render(ST.scene, ST.orthoCam);

      v.ctx.drawImage(ST.glCanvas, 0, 0, v.w, v.h);
      return true;
    } catch (e) {
      console.warn("CAR3D_GL.renderOrtho error:", e);
      return false;
    }
  }

  /* ============================================================================
     对外渲染入口 2：三大动态舞台 (Slope / Skidpad / Circuit)
     ============================================================================ */
  function renderStageCar(ctx, opts) {
    if (!isActiveForStage(opts && opts.carCfg) || !initEngine()) return false;
    try {
      const w = opts.w, h = opts.h, dpr = opts.dpr || 1;
      ensureSize(w, h, dpr);

      syncCarPose({
        inStage: true,
        carCfg: opts.carCfg || null,
        livery: opts.livery,
        wheelSpin: opts.wheelSpin,
        hideDriver: !!opts.hideDriver,
        drs: !!opts.drs,
        brakeIntensity: opts.brakeIntensity || 0,
        rack: opts.rack,
        swAngle: opts.swAngle,
        telemetry: opts.telemetry || null
      });

      // Update active vehicle body matrix AFTER carBank swap!
      const R = opts.R; // 9-element row-major rotation matrix
      const pos = opts.carPos;
      ST.carRoot.matrix.set(
        R[0], R[1], R[2], pos[0],
        R[3], R[4], R[5], pos[1],
        R[6], R[7], R[8], pos[2],
        0, 0, 0, 1
      );

      // Transparent clear over stage 2D tarmac
      ST.renderer.setClearColor(0x000000, 0.0);
      ST.studioGroup.visible = false;

      // Ground shadow plane aligned beneath the vehicle
      const groundZ = opts.groundZ !== undefined ? opts.groundZ : 2;
      ST.stageShadowPlane.visible = !!CFG.shadows && opts.shadowAlpha !== 0;
      ST.stageShadowPlane.position.set(pos[0], pos[1], groundZ);
      ST.stageShadowPlane.rotation.set(0, 0, opts.yaw || 0);
      ST.stageShadowMat.opacity = opts.shadowAlpha !== undefined ? opts.shadowAlpha : 0.62;

      // Sun & lighting adaptation (lower sun angle produces crisp diagonal tarmac shadow)
      const s = ST.lights;
      const sd = opts.sunDir || [0.52, 0.38, 0.68];
      const slen = Math.hypot(sd[0], sd[1], sd[2]) || 1;
      s.sun.position.set(
        pos[0] + (sd[0] / slen) * 5500,
        pos[1] + (sd[1] / slen) * 5500,
        groundZ + Math.max(0.25, Math.min(0.68, Math.abs(sd[2] / slen))) * 5500
      );
      s.sun.target.position.set(pos[0], pos[1], pos[2]);
      s.sun.updateMatrixWorld();
      s.sun.target.updateMatrixWorld();

      if (opts.lightMode === "night") {
        s.sun.intensity = 1.15; s.sun.color.setHex(0xcbe2ff);
        s.hemi.intensity = 0.45;
        ST.stageShadowMat.opacity = 0.38;
      } else if (opts.lightMode === "sunset") {
        s.sun.intensity = 2.05; s.sun.color.setHex(0xffb36b);
        s.hemi.intensity = 0.55;
      } else {
        s.sun.intensity = 2.25; s.sun.color.setHex(0xfffaf0);
        s.hemi.intensity = 0.58;
      }

      setCameraBasis(opts.eye, opts.rt, opts.up, opts.fw, opts.fovDist, w, h);
      ST.renderer.render(ST.scene, ST.camera);

      ctx.drawImage(ST.glCanvas, 0, 0, w, h);
      return true;
    } catch (e) {
      console.warn("CAR3D_GL.renderStageCar error:", e);
      return false;
    }
  }

  /* ============================================================================
     对外 API 与 UI 同步
     ============================================================================ */
  function setMode(m) {
    if (m === "solid" || m === "xray" || m === "wire") {
      CFG.shellMode = m;
      saveCfg();
      syncControlsUI();
      if (typeof VW !== "undefined" && Array.isArray(VW)) {
        VW.forEach(v => { if (!v.sLocked) v.geoFitted = false; });
      }
      if (typeof drawAll === "function") drawAll();
    }
  }

  function setLivery(l, opts) {
    if (LIVERIES[l]) {
      CFG.livery = l;
      saveCfg();
      applyMaterialModes();
      if (CFG.liveryTune && !(opts && opts.paintOnly) && typeof LIVERY_MODES !== "undefined" && LIVERY_MODES && typeof LIVERY_MODES.apply === "function") {
        LIVERY_MODES.apply(l);
      } else if (typeof LIVERY_MODES !== "undefined" && LIVERY_MODES && typeof LIVERY_MODES.syncUI === "function") {
        LIVERY_MODES.syncUI(l);
      }
      syncControlsUI();
      if (typeof drawAll === "function") drawAll();
    }
  }

  function setLiveryTune(on) {
    CFG.liveryTune = !!on;
    saveCfg();
    if (CFG.liveryTune && typeof LIVERY_MODES !== "undefined" && LIVERY_MODES && typeof LIVERY_MODES.apply === "function") {
      LIVERY_MODES.apply(CFG.livery);
    } else if (typeof LIVERY_MODES !== "undefined" && LIVERY_MODES && typeof LIVERY_MODES.syncUI === "function") {
      LIVERY_MODES.syncUI(CFG.livery);
    }
    syncControlsUI();
  }

  function syncControlsUI() {
    if (typeof document === "undefined") return;
    document.querySelectorAll("[data-car3d-mode]").forEach(el => {
      el.classList.toggle("on", el.dataset.car3dMode === CFG.shellMode);
    });
    document.querySelectorAll("[data-car3d-livery]").forEach(el => {
      el.classList.toggle("on", el.dataset.car3dLivery === CFG.livery);
    });
    const wrap = document.getElementById("v4Car3dTools");
    if (wrap) {
      wrap.style.display = supportsCurrentVehicle() ? "inline-flex" : "none";
    }
    if (typeof LIVERY_MODES !== "undefined" && LIVERY_MODES && typeof LIVERY_MODES.syncUI === "function") {
      LIVERY_MODES.syncUI(CFG.livery);
    }
  }

  function bindControls() {
    if (typeof document === "undefined") return;
    document.querySelectorAll("[data-car3d-mode]").forEach(el => {
      el.onclick = () => setMode(el.dataset.car3dMode);
    });
    document.querySelectorAll("[data-car3d-livery]").forEach(el => {
      el.onclick = () => setLivery(el.dataset.car3dLivery);
    });
    const tuneBtn = document.getElementById("liveryTuneBtn");
    if (tuneBtn) {
      tuneBtn.onclick = () => setLiveryTune(!CFG.liveryTune);
    }
    syncControlsUI();
  }

  global.CAR3D_GL = {
    CFG,
    LIVERIES,
    isAvailable,
    supportsCurrentVehicle,
    isActiveForView,
    isActiveForStage,
    renderIso,
    renderOrtho,
    renderStageCar,
    setMode,
    setLivery,
    setLiveryTune,
    syncControlsUI,
    bindControls
  };
})(typeof window !== "undefined" ? window : globalThis);
