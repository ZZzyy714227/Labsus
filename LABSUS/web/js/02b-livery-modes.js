"use strict";
/* ============================================================================
 * LABSUS · 02b-livery-modes.js
 * 六色赛车涂装与物理调教配置模式映射（单一真源：6 色涂装 = 6 套实车机械/气动/动力配方）
 * ----------------------------------------------------------------------------
 * 每种颜色对应独立工程流派：
 *   green  竞速绿 —— 均衡耐力标准型（全能基准）
 *   red    赛道红 —— 狂暴攻弯过转向（P5×T5、硬后簧/后ARB、前移弱转向刹车平衡）
 *   blue   深海蓝 —— 稳健防滑长续航（宽容温和推头、强回弹抑制、防甩尾差速）
 *   cyan   实验室青 —— 高下压贴地弯道怪兽（+45% 下压力、负外倾与前压缩抗点头）
 *   pearl  钛银白 —— 全地形长行程飞坡越野王（±40% 行程、软簧+1.65x 高压缩阻尼、高离地、强锁定LSD）
 *   carbon 暗夜碳纤 —— 超轻低阻极速火箭（-7% 轻量化、-25% 低风阻、极速高扭矩 P5）
 * ============================================================================ */

const LIVERY_ORDER = ["green", "red", "blue", "cyan", "pearl", "carbon"];

const LIVERY_PROFILES = {
  green: {
    id: "green",
    name: "竞速绿 · THS功率分流混动",
    shortTag: "THS混动",
    ptPreset: "THS 功率分流",
    hex: "#0e6b3a",
    accentHex: "#facc15",
    desc: "THS 功率分流混动 (前驱e-CVT + 6.5kWh电池)：1.00× 基准重量，平顺高效全能基准。",
    massScale: 1.00,
    tireTier: 4,
    powerTier: 4,
    brkFDelta: 0.00,
    absPreferred: null,
    hcgDeltaMm: 0,
    hsDeltaMm: 0,
    travelScale: 1.00,
    kSFScale: 1.00,
    kSRScale: 1.00,
    cBFScale: 1.00,
    cBRScale: 1.00,
    cRFScale: 1.00,
    cRRScale: 1.00,
    arbFScale: 1.00,
    arbRScale: 1.00,
    camFDeltaDeg: 0.0,
    camRDeltaDeg: 0.0,
    toeFDeltaDeg: 0.0,
    aeroFScale: 1.00,
    aeroBiasDelta: 0.00,
    cdScale: 1.00,
    diffRear: { type: "lsd", bias: 1.6, lockNm: 28, slipRefRadS: 8 },
    lanePref: -1.4
  },
  red: {
    id: "red",
    name: "赛道红 · V8纯燃油后驱",
    shortTag: "V8燃油RWD",
    ptPreset: "GT3 V8 RWD 6MT",
    hex: "#b91c1c",
    accentHex: "#f8fafc",
    desc: "纯燃油 4.0L NA V8 后驱 6MT (无电池轻量化 0.96×)：硬后悬+重刹尾滑攻弯。",
    massScale: 0.96,
    tireTier: 5,
    powerTier: 5,
    brkFDelta: -0.02,
    absPreferred: false,
    hcgDeltaMm: -6,
    hsDeltaMm: -8,
    travelScale: 0.90,
    kSFScale: 1.18,
    kSRScale: 1.28,
    cBFScale: 1.18,
    cBRScale: 1.22,
    cRFScale: 1.20,
    cRRScale: 1.22,
    arbFScale: 1.05,
    arbRScale: 1.18,
    camFDeltaDeg: -0.35,
    camRDeltaDeg: -0.15,
    toeFDeltaDeg: -0.12,
    aeroFScale: 1.10,
    aeroBiasDelta: 0.03,
    cdScale: 1.02,
    diffRear: { type: "lsd", bias: 2.2, lockNm: 45, slipRefRadS: 6 },
    lanePref: -0.5
  },
  blue: {
    id: "blue",
    name: "深海蓝 · P3并联混动前驱",
    shortTag: "P3混动FWD",
    ptPreset: "P3 混动前驱",
    hex: "#1d4ed8",
    accentHex: "#38bdf8",
    desc: "1.5L+100kW P3 混动前驱 (15kWh电池略重 1.07×)：前防倾+12%抑制推头、动能回收稳态耐力。",
    massScale: 1.07,
    tireTier: 4,
    powerTier: 4,
    brkFDelta: 0.03,
    absPreferred: true,
    hcgDeltaMm: 4,
    hsDeltaMm: 6,
    travelScale: 1.12,
    kSFScale: 0.96,
    kSRScale: 0.94,
    cBFScale: 1.10,
    cBRScale: 1.10,
    cRFScale: 1.20,
    cRRScale: 1.18,
    arbFScale: 1.12,
    arbRScale: 0.92,
    camFDeltaDeg: 0.0,
    camRDeltaDeg: -0.25,
    toeFDeltaDeg: 0.06,
    aeroFScale: 1.05,
    aeroBiasDelta: -0.03,
    cdScale: 1.00,
    diffRear: { type: "lsd", bias: 1.4, lockNm: 20, slipRefRadS: 10 },
    lanePref: 0.6
  },
  cyan: {
    id: "cyan",
    name: "实验室青 · 纯电双电机四驱",
    shortTag: "EV四驱TV",
    ptPreset: "EV 双电机 AWD-TV",
    hex: "#0284c7",
    accentHex: "#f97316",
    desc: "纯电双电机 500kW AWD-TV (80kWh大电池最重 1.22×)：爆发四驱瞬扭 +45%下压力贴地切弯。",
    massScale: 1.22,
    tireTier: 5,
    powerTier: 4,
    brkFDelta: -0.01,
    absPreferred: null,
    hcgDeltaMm: -5,
    hsDeltaMm: -6,
    travelScale: 0.95,
    kSFScale: 1.15,
    kSRScale: 1.12,
    cBFScale: 1.25,
    cBRScale: 1.12,
    cRFScale: 1.15,
    cRRScale: 1.10,
    arbFScale: 1.04,
    arbRScale: 1.06,
    camFDeltaDeg: -0.50,
    camRDeltaDeg: -0.40,
    toeFDeltaDeg: -0.18,
    aeroFScale: 1.45,
    aeroBiasDelta: 0.02,
    cdScale: 1.12,
    diffRear: { type: "lsd", bias: 1.85, lockNm: 34, slipRefRadS: 7 },
    lanePref: 1.4
  },
  pearl: {
    id: "pearl",
    name: "钛银白 · 串联增程后驱",
    shortTag: "串联增程RWD",
    ptPreset: "串联增程后驱",
    hex: "#cbd5e1",
    accentHex: "#ef4444",
    desc: "1.2T发电+150kW后驱串联增程 (40kWh电池 1.12×)：超强电驱低扭 + ±40%飞坡长行程。",
    massScale: 1.12,
    tireTier: 4,
    powerTier: 5,
    brkFDelta: 0.01,
    absPreferred: true,
    hcgDeltaMm: 12,
    hsDeltaMm: 18,
    travelScale: 1.42,
    kSFScale: 0.76,
    kSRScale: 0.78,
    cBFScale: 1.65,
    cBRScale: 1.70,
    cRFScale: 1.32,
    cRRScale: 1.34,
    arbFScale: 0.85,
    arbRScale: 0.86,
    camFDeltaDeg: 0.25,
    camRDeltaDeg: 0.15,
    toeFDeltaDeg: 0.0,
    aeroFScale: 0.92,
    aeroBiasDelta: -0.02,
    cdScale: 0.96,
    diffRear: { type: "lsd", bias: 2.5, lockNm: 55, slipRefRadS: 5 },
    lanePref: -2.1
  },
  carbon: {
    id: "carbon",
    name: "暗夜碳纤 · 超轻纯燃油",
    shortTag: "轻燃油极速",
    ptPreset: "FSAE I4 RWD 5MT",
    hex: "#1e242e",
    accentHex: "#10b981",
    desc: "超轻纯燃油高转后驱 (无电池最轻 0.90×)：碳纤减重 + -25%低风阻翼面直道极速火箭。",
    massScale: 0.90,
    tireTier: 5,
    powerTier: 5,
    powerBoost: 1.08,
    brkFDelta: 0.01,
    absPreferred: null,
    hcgDeltaMm: -8,
    hsDeltaMm: -8,
    travelScale: 0.92,
    kSFScale: 1.16,
    kSRScale: 1.14,
    cBFScale: 1.15,
    cBRScale: 1.15,
    cRFScale: 1.16,
    cRRScale: 1.16,
    arbFScale: 1.02,
    arbRScale: 1.04,
    camFDeltaDeg: -0.25,
    camRDeltaDeg: -0.20,
    toeFDeltaDeg: 0.04,
    aeroFScale: 0.75,
    aeroBiasDelta: 0.00,
    cdScale: 0.75,
    diffRear: { type: "lsd", bias: 2.0, lockNm: 38, slipRefRadS: 7 },
    lanePref: 2.1
  }
};

function _cloneObj(o) {
  return JSON.parse(JSON.stringify(o));
}

function _applyProfileToStateObj(cfg, basePreset, prof) {
  const sf = Math.max(0.5, prof.kSFScale || 1.0);
  const sr = Math.max(0.5, prof.kSRScale || 1.0);
  cfg.mTotal = Math.round(basePreset.mTotal * (prof.massScale || 1.0) * 10) / 10;
  cfg.mSprung = Math.round((basePreset.mSprung || basePreset.mTotal * 0.85) * (prof.massScale || 1.0) * 10) / 10;
  cfg.hcg = Math.max(180, Math.round((basePreset.hcg + (prof.hcgDeltaMm || 0)) * 10) / 10);
  cfg.hs = Math.max(200, Math.round(((basePreset.hs || basePreset.hcg + 20) + (prof.hsDeltaMm || 0)) * 10) / 10);
  cfg.brkF = Math.max(0.45, Math.min(0.75, Math.round(((basePreset.brkF != null ? basePreset.brkF : 0.60) + (prof.brkFDelta || 0)) * 1000) / 1000));
  if (typeof prof.absPreferred === "boolean") cfg.absEnabled = prof.absPreferred;
  const trav = prof.travelScale || 1.0;
  if (basePreset.limF) {
    cfg.limF = [Math.round(basePreset.limF[0] * trav), Math.round(basePreset.limF[1] * trav)];
    cfg.trMin = cfg.limF[0];
    cfg.trMax = cfg.limF[1];
    cfg.bsD = Math.abs(cfg.limF[0]);
    cfg.bsU = cfg.limF[1];
  }
  if (basePreset.limR) {
    cfg.limR = [Math.round(basePreset.limR[0] * trav), Math.round(basePreset.limR[1] * trav)];
  }
  if (cfg.front) {
    cfg.front.kS = Math.round(basePreset.front.kS * sf * 10) / 10;
    cfg.front.cB = Math.round((basePreset.front.cB || basePreset.front.cR) * (prof.cBFScale || 1.0) * 100) / 100;
    cfg.front.cR = Math.round(basePreset.front.cR * (prof.cRFScale || 1.0) * 100) / 100;
    cfg.front.cam0 = Math.round((basePreset.front.cam0 + (prof.camFDeltaDeg || 0)) * 100) / 100;
    cfg.front.toe0 = Math.round((basePreset.front.toe0 + (prof.toeFDeltaDeg || 0)) * 100) / 100;
    if (cfg.front.arb && basePreset.front.arb) {
      cfg.front.arb.d = Math.round(basePreset.front.arb.d * (prof.arbFScale || 1.0) * 10) / 10;
    }
  }
  if (cfg.rear) {
    cfg.rear.kS = Math.round(basePreset.rear.kS * sr * 10) / 10;
    cfg.rear.cB = Math.round((basePreset.rear.cB || basePreset.rear.cR) * (prof.cBRScale || 1.0) * 100) / 100;
    cfg.rear.cR = Math.round(basePreset.rear.cR * (prof.cRRScale || 1.0) * 100) / 100;
    cfg.rear.cam0 = Math.round((basePreset.rear.cam0 + (prof.camRDeltaDeg || 0)) * 100) / 100;
    if (cfg.rear.arb && basePreset.rear.arb) {
      const baseD = basePreset.rear.arb.d || 0;
      const scR = prof.arbRScale || 1.0;
      cfg.rear.arb.d = (baseD < 1.0 && scR > 1.1)
        ? Math.round(12.0 * scR * 10) / 10
        : Math.round(baseD * scR * 10) / 10;
    }
  }
  if (cfg.qs && basePreset.qs) {
    cfg.qs.aeroF = Math.round((basePreset.qs.aeroF || 1000) * (prof.aeroFScale || 1.0));
    cfg.qs.aeroBias = Math.max(0.30, Math.min(0.65, Math.round(((basePreset.qs.aeroBias || 0.5) + (prof.aeroBiasDelta || 0)) * 1000) / 1000));
    const baseCdA = (typeof basePreset.qs.cdA === "number") ? basePreset.qs.cdA : (basePreset.mTotal < 400 ? 0.35 * 0.9 : 0.35 * 1.8);
    cfg.qs.cdA = Math.round(baseCdA * (prof.cdScale || 1.0) * 1000) / 1000;
  }
  return cfg;
}

function _archMassScale(arch) {
  if (arch === "ice") return 0.92;
  if (arch === "ev") return 1.22;
  return 1.07; // powersplit, p2, p3, p4, series hybrids
}

function _buildLiveryPowertrainSpec(presetName, baseMass, prof) {
  if (typeof POWERTRAIN_PRESETS === "undefined" || !presetName) return null;
  const raw = POWERTRAIN_PRESETS[presetName];
  if (!raw) return null;
  const sp = _cloneObj(raw);
  // Keep lightweight high-revving FSAE I4 drivable inside heavy GT3/off-road chassis
  if (presetName === "FSAE I4 RWD 5MT" && baseMass > 550 && sp.ice && Array.isArray(sp.ice.map)) {
    const scale = Math.max(1.0, (baseMass / 310) * 0.68);
    sp.ice.map = sp.ice.map.map(([r, tq]) => [r, +(tq * scale).toFixed(1)]);
  }
  if (prof && prof.powerBoost && prof.powerBoost !== 1.0 && sp.ice && Array.isArray(sp.ice.map)) {
    sp.ice.map = sp.ice.map.map(([r, tq]) => [r, +(tq * prof.powerBoost).toFixed(1)]);
  }
  if (prof && prof.diffRear && (!sp.diff || sp.diff.type === "lsd")) {
    sp.diffRear = _cloneObj(prof.diffRear);
    sp.diff = _cloneObj(prof.diffRear);
    sp.diffR = _cloneObj(prof.diffRear);
  }
  return sp;
}

const LIVERY_MODES = {
  ORDER: LIVERY_ORDER,
  PROFILES: LIVERY_PROFILES,
  activeId: "green",

  getProfile(id) {
    return LIVERY_PROFILES[id] || LIVERY_PROFILES.green;
  },

  /**
   * Build an isolated physical vehicle configuration + powertrain spec + per-axle tire MF
   * for any (baseVehType, liveryId) without mutating global S / SIM / POWERTRAIN!
   */
  buildVehicleConfig(baseVehType, liveryId, slotOverride) {
    const prof = this.getProfile(liveryId);
    const isMixed = baseVehType === "mixed";
    const isCustom = baseVehType === "custom";
    const mixedEntry = (isMixed && typeof VEHICLE_CLASSES !== "undefined" && VEHICLE_CLASSES.MIXED_ROSTER)
      ? VEHICLE_CLASSES.MIXED_ROSTER[prof.id]
      : null;
    const overrideVeh = (isCustom && slotOverride && slotOverride.vehType) ? slotOverride.vehType : null;
    const actualVehType = overrideVeh || ((mixedEntry && mixedEntry.vehType) ? mixedEntry.vehType : (baseVehType || "formula"));
    const base = (typeof VEHICLE_PRESETS !== "undefined" && (VEHICLE_PRESETS[actualVehType] || VEHICLE_PRESETS.formula)) || null;
    if (!base) return null;
    const cfg = _cloneObj(base);
    cfg.vehicleType = actualVehType;
    if (!cfg.front.hp) cfg.front.hp = _cloneObj(base.front.hp);
    if (!cfg.rear.hp) cfg.rear.hp = _cloneObj(base.rear.hp);
    cfg.show = (typeof S !== "undefined" && S && S.show)
      ? _cloneObj(S.show)
      : {
          frame_main: 1, frame_front: 1, frame_side: 1, frame_rear: 1, powertrain: 1,
          wheel: 1, steer: 1, steer_rack: 1, steer_col: 1, steer_wheel: 1,
          rocker: 1, elastic: 1, arb: 1, mirror: 1, caliper: 1, disc_vent: 1, halfshaft: 1, ground: 1
        };
    // Isolated stage vehicle builds always display complete body shell, wheels & mirrored corners
    cfg.show.frame_main = 1; cfg.show.frame_front = 1; cfg.show.frame_side = 1; cfg.show.frame_rear = 1;
    cfg.show.wheel = 1; cfg.show.mirror = 1; cfg.show.caliper = 1; cfg.show.disc_vent = 1;
    _applyProfileToStateObj(cfg, base, prof);

    // Resolve tire tier into per-axle tire.mf (isolated per VehicleDynamics15DOF instance!)
    const tParams = (typeof PERF !== "undefined" && typeof PERF.tireParams === "function")
      ? PERF.tireParams(prof.tireTier || 4)
      : { Fy0: 5950, By: 22, Cy: 1.2, Ey: -0.5, FzNom: 3500, LS: 0.09, Cg: 6.5, Ls: 0.32 };
    cfg.front.tire = cfg.front.tire || { R: 255, W: 195 };
    cfg.rear.tire = cfg.rear.tire || { R: 255, W: 205 };
    cfg.front.tire.mf = _cloneObj(tParams);
    cfg.rear.tire.mf = _cloneObj(tParams);
    cfg.tireMuFromParams = true;

    // Isolated class-specific or livery-specific Powertrain Lab spec + state + launch profile
    const classMeta = (typeof VEHICLE_CLASSES !== "undefined") ? VEHICLE_CLASSES.getMeta(actualVehType) : null;
    const overrideLaunch = (isCustom && slotOverride && slotOverride.launchMode) ? slotOverride.launchMode : null;
    const overridePt = (isCustom && slotOverride && slotOverride.ptPreset) ? slotOverride.ptPreset : null;
    cfg.launchMode = overrideLaunch || (classMeta ? classMeta.launchMode : (cfg.launchMode || "f1_clutch_launch"));
    cfg.launchActive = true;

    let ptSpec = null;
    if (overridePt) {
      ptSpec = _buildLiveryPowertrainSpec(overridePt, base.mTotal || 310, null);
      if (ptSpec) {
        const aScale = _archMassScale(ptSpec.architecture);
        cfg.mTotal = (base.mTotal || 310) * aScale;
        cfg.mSprung = (base.mSprung || 255) * aScale;
        if (base.Izz) cfg.Izz = base.Izz * aScale;
      }
    } else if (!isMixed && !isCustom && prof.ptPreset) {
      ptSpec = _buildLiveryPowertrainSpec(prof.ptPreset, base.mTotal || 310, prof);
    }
    if (!ptSpec && (isMixed || isCustom || actualVehType !== "formula") && typeof VEHICLE_CLASSES !== "undefined" && typeof VEHICLE_CLASSES.buildIsolatedPowertrainFor === "function") {
      ptSpec = VEHICLE_CLASSES.buildIsolatedPowertrainFor(actualVehType, {
        powerBoost: prof.powerBoost,
        diffRear: prof.diffRear
      });
    }
    if (!ptSpec && typeof POWERTRAIN !== "undefined" && typeof POWERTRAIN.defaultSpec === "function") {
      const defBase = (typeof PERF !== "undefined" && typeof PERF.powerSpec === "function")
        ? PERF.powerSpec(prof.powerTier || 4, POWERTRAIN.defaultSpec())
        : _cloneObj(POWERTRAIN.defaultSpec());
      ptSpec = defBase;
      if (prof.powerBoost && prof.powerBoost !== 1.0 && ptSpec.ice && Array.isArray(ptSpec.ice.map)) {
        ptSpec.ice.map = ptSpec.ice.map.map(([rpm, tq]) => [rpm, tq * prof.powerBoost]);
      }
      if (prof.diffRear) {
        ptSpec.diffRear = _cloneObj(prof.diffRear);
        ptSpec.diff = _cloneObj(prof.diffRear);
      }
    }
    if (ptSpec) {
      cfg._ptSpec = ptSpec;
      cfg._ptState = {
        iceOmega: (ptSpec.architecture !== "ev" && ptSpec.ice) ? ptSpec.ice.idleRpm * Math.PI / 30 : 0,
        gearIdx: 0, shiftT: 0, shiftDir: 0, shiftLockT: 0, shiftLockDir: 0,
        soc: ptSpec.battery ? (ptSpec.battery.soc0 !== undefined ? ptSpec.battery.soc0 : 0.8) : 1,
        thrSm: 0
      };
    }
    cfg._driveScale = prof.powerBoost || 1.0;
    const _PT_SHORT_MAP = {
      "THS 功率分流": "THS混动",
      "GT3 V8 RWD 6MT": "V8后驱",
      "P3 混动前驱": "P3前驱",
      "EV 双电机 AWD-TV": "EV四驱",
      "串联增程后驱": "增程后驱",
      "FSAE I4 RWD 5MT": "I4轻量化"
    };
    const ptShort = overridePt
      ? (_PT_SHORT_MAP[overridePt] || overridePt.split(" ")[0])
      : (ptSpec ? ptSpec.architecture.toUpperCase() : "");
    const customTag = (isCustom && classMeta) ? `${prof.id} · ${classMeta.shortName}${ptShort ? "/" + ptShort : ""}` : null;
    return { S: cfg, profile: prof, ptSpec, actualVehType, mixedTag: (mixedEntry ? mixedEntry.tag : customTag) };
  },

  /**
   * Apply a livery configuration directly onto active global S / PERF / POWERTRAIN.
   * Starts cleanly from VEHICLE_PRESETS[S.vehicleType] so color switches never compound!
   */
  apply(liveryId, opts) {
    if (typeof S === "undefined" || !S || typeof VEHICLE_PRESETS === "undefined") return null;
    const prof = this.getProfile(liveryId);
    const base = VEHICLE_PRESETS[S.vehicleType] || VEHICLE_PRESETS.formula;
    if (!base) return null;

    this.activeId = prof.id;
    const cleanFront = _cloneObj(base.front);
    const cleanRear = _cloneObj(base.rear);
    if (!cleanFront.heave3rd) cleanFront.heave3rd = { enabled: false, kS: 120, cB: 6, cR: 8, mr: 0.85, gapMm: 0 };
    if (!cleanRear.heave3rd) cleanRear.heave3rd = { enabled: false, kS: 120, cB: 6, cR: 8, mr: 0.85, gapMm: 0 };
    // Preserve user custom third-element heave toggle/rates if enabled on pushrod/pullrod
    if (S.front && S.front.heave3rd && cleanFront.arch !== "direct") cleanFront.heave3rd = _cloneObj(S.front.heave3rd);
    if (S.rear && S.rear.heave3rd && cleanRear.arch !== "direct") cleanRear.heave3rd = _cloneObj(S.rear.heave3rd);
    S.front = cleanFront;
    S.rear = cleanRear;
    S._driveScale = prof.powerBoost || 1.0;
    S._ptSpec = null;
    S._ptState = null;
    _applyProfileToStateObj(S, base, prof);

    const ptTarget = (prof && prof.ptPreset && typeof POWERTRAIN_PRESETS !== "undefined" && POWERTRAIN_PRESETS[prof.ptPreset])
      ? prof.ptPreset
      : null;
    if (ptTarget && typeof POWERTRAIN !== "undefined" && POWERTRAIN && typeof POWERTRAIN.setSpec === "function") {
      if (typeof PERF !== "undefined" && PERF && typeof PERF.apply === "function") {
        PERF.apply({ tire: prof.tireTier });
      }
      const sp = _buildLiveryPowertrainSpec(ptTarget, base.mTotal || 310, prof);
      if (sp) {
        const prevLock = (typeof PERF !== "undefined" && PERF) ? PERF._applying : undefined;
        if (typeof PERF !== "undefined" && PERF) PERF._applying = true;
        POWERTRAIN.setSpec(sp);
        S._ptSpec = POWERTRAIN.spec;
        S._ptState = POWERTRAIN.state;
        S.diffR = _cloneObj(POWERTRAIN.spec.diffR || POWERTRAIN.spec.diff || prof.diffRear);
        if (typeof PERF !== "undefined" && PERF && prevLock !== undefined) PERF._applying = prevLock;
      }
      S.launchMode = base.launchMode || ((typeof VEHICLE_CLASSES !== "undefined") ? VEHICLE_CLASSES.getMeta(S.vehicleType).launchMode : (S.launchMode || "f1_clutch_launch"));
    } else if (S.vehicleType !== "formula" && typeof VEHICLE_CLASSES !== "undefined") {
      if (typeof PERF !== "undefined" && PERF && typeof PERF.apply === "function") {
        PERF.apply({ tire: prof.tireTier });
      }
      VEHICLE_CLASSES.applyClassPowertrain(S.vehicleType, {
        powerBoost: prof.powerBoost,
        diffRear: prof.diffRear,
        keepTierLabel: true
      });
      S.launchMode = base.launchMode || VEHICLE_CLASSES.getMeta(S.vehicleType).launchMode;
    } else {
      if (typeof PERF !== "undefined" && PERF && typeof PERF.apply === "function") {
        PERF.apply({ tire: prof.tireTier, power: prof.powerTier });
      }
      if (typeof POWERTRAIN !== "undefined" && POWERTRAIN && POWERTRAIN.spec) {
        if (prof.powerBoost && prof.powerBoost !== 1.0 && POWERTRAIN.spec.ice && Array.isArray(POWERTRAIN.spec.ice.map)) {
          POWERTRAIN.spec.ice.map = POWERTRAIN.spec.ice.map.map(([r, tq]) => [r, tq * prof.powerBoost]);
        }
        if (prof.diffRear) {
          POWERTRAIN.spec.diffRear = _cloneObj(prof.diffRear);
          POWERTRAIN.spec.diff = _cloneObj(prof.diffRear);
        }
        S.diffR = _cloneObj(prof.diffRear);
      }
    }
    this.syncUI(prof.id);
    if (typeof VEHICLE_CLASSES !== "undefined") VEHICLE_CLASSES.syncUI();
    if (typeof rebuild === "function" && !(opts && opts.skipRebuild)) rebuild();
    if (typeof drawAll === "function" && !(opts && opts.skipDraw)) drawAll();
    if (!(opts && opts.skipSave) && typeof SETUPS !== "undefined" && SETUPS && typeof SETUPS.saveDraft === "function") {
      try {
        if (SETUPS.isAutoDraftEnabled && SETUPS.isAutoDraftEnabled()) SETUPS.saveDraft("livery_mode");
      } catch (e) {}
    }
    return prof;
  },

  syncUI(liveryId) {
    if (typeof document === "undefined") return;
    const id = liveryId || (typeof CAR3D_GL !== "undefined" && CAR3D_GL.CFG ? CAR3D_GL.CFG.livery : this.activeId);
    const prof = this.getProfile(id);
    const pill = document.getElementById("liveryModePill");
    if (pill) {
      const tuneOn = (typeof CAR3D_GL === "undefined" || !CAR3D_GL.CFG || CAR3D_GL.CFG.liveryTune !== false);
      pill.textContent = tuneOn ? `${prof.name} (T${prof.tireTier}/P${prof.powerTier})` : `${prof.name.split(" · ")[0]} · 仅涂装`;
      pill.style.borderColor = prof.hex;
      pill.title = prof.desc;
    }
    const tuneBtn = document.getElementById("liveryTuneBtn");
    if (tuneBtn && typeof CAR3D_GL !== "undefined" && CAR3D_GL.CFG) {
      const on = CAR3D_GL.CFG.liveryTune !== false;
      tuneBtn.classList.toggle("on", on);
      tuneBtn.textContent = on ? "⚙ 配色联动: 开" : "⚙ 仅涂装";
    }
  }
};

window.LIVERY_MODES = LIVERY_MODES;
window.LIVERY_PROFILES = LIVERY_PROFILES;
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ LIVERY_ORDER, LIVERY_PROFILES, _cloneObj, _applyProfileToStateObj, _archMassScale, _buildLiveryPowertrainSpec, LIVERY_MODES });
