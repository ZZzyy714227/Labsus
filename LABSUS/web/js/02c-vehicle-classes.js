"use strict";
/* ============================================================================
 * LABSUS · 02c-vehicle-classes.js
 * 多维度车型平台差异化注册表：动力单元配对 + 起步弹射模式 + 异构混战阵列
 * ----------------------------------------------------------------------------
 * 1. LAUNCH_MODES：五种物理级启动配置（F1 离合器咬合 / 纯电瞬扭矢量 /
 *    KERS 混动保压 / 烧胎弹离合 / 越野 4L 低速加力）
 * 2. VEHICLE_CLASS_META：8 大底盘平台（4 基准 + 4 极限差异化新作）专属标签
 * 3. CHAOS_MIXED_ROSTER：魔鬼极限赛场 6 色“异构大乱斗”真多车物理阵容
 * ============================================================================ */

const LAUNCH_MODES = {
  f1_clutch_launch: {
    id: "f1_clutch_launch",
    name: "🚀 F1 离合弹射 (Clutch Bite)",
    shortTag: "F1 离合弹射",
    launchRpmFrac: 0.64,
    torqueBurstMult: 1.12,
    burstDurationS: 1.8,
    clutchBiteS: 0.28,
    lowSpeedCrawlMaxMs: 0,
    crawlMult: 1.0,
    tcsLevel: 2,
    initTempGrip: 0.98,
    desc: "发车前预拉高转至 64% 红线，绿灯瞬间可控咬合并启用 2 档防滑，抑制空转冲线。"
  },
  ev_instant_tv: {
    id: "ev_instant_tv",
    name: "⚡ 纯电瞬扭矢量 (EV Instant TV)",
    shortTag: "纯电瞬扭四驱",
    launchRpmFrac: 0.0,
    torqueBurstMult: 1.24,
    burstDurationS: 2.2,
    clutchBiteS: 0.02,
    lowSpeedCrawlMaxMs: 8.0,
    crawlMult: 1.12,
    tcsLevel: 4,
    initTempGrip: 1.00,
    desc: "零离合延迟 20ms 内四轮矢量满扭爆发 + 4 档高频电控防滑，0-100km/h 起步撕裂地面。"
  },
  awd_boost_hole: {
    id: "awd_boost_hole",
    name: "🔥 KERS 混动全驱 (Hole-Shot)",
    shortTag: "KERS 全驱弹射",
    launchRpmFrac: 0.56,
    torqueBurstMult: 1.26,
    burstDurationS: 2.6,
    clutchBiteS: 0.16,
    lowSpeedCrawlMaxMs: 10.0,
    crawlMult: 1.15,
    tcsLevel: 3,
    initTempGrip: 0.99,
    desc: "内燃机预增压保压 + 前桥 250kW KERS 电机同频起步拽拉，兼顾低速抓地与中段暴力加速。"
  },
  drift_burnout: {
    id: "drift_burnout",
    name: "💨 漂移烧胎弹离合 (No-TCS Kick)",
    shortTag: "烧胎甩尾起步",
    launchRpmFrac: 0.80,
    torqueBurstMult: 1.32,
    burstDurationS: 2.2,
    clutchBiteS: 0.05,
    lowSpeedCrawlMaxMs: 0,
    crawlMult: 1.0,
    tcsLevel: 0,
    initTempGrip: 0.92,
    desc: "关闭电子牵引力 (TCS=0)，78% 红线弹离合瞬间击穿后轮附着限度，拉起高温胎烟与尖叫出弯。"
  },
  offroad_4l_crawl: {
    id: "offroad_4l_crawl",
    name: "🦖 越野 4L 加力锁差 (4L Crawl)",
    shortTag: "4L 低速巨扭",
    launchRpmFrac: 0.45,
    torqueBurstMult: 1.18,
    burstDurationS: 3.0,
    clutchBiteS: 0.22,
    lowSpeedCrawlMaxMs: 14.0,
    crawlMult: 1.36,
    tcsLevel: 1,
    initTempGrip: 1.02,
    desc: "40km/h 以下分动箱 1.36x 低速扭矩放大 + 强锁差，专治极端深坑/陡坡/湿滑脱困攀爬。"
  }
};

const VEHICLE_CLASS_META = {
  formula: {
    id: "formula",
    shortName: "Formula SAE",
    badge: "🏎️ 轻量化推杆方程式",
    ptPreset: "FSAE I4 RWD 5MT",
    launchMode: "f1_clutch_launch",
    suspTag: "前后推杆 Pushrod · 235kg 轻敏反应",
    powerTag: "600cc I4 13,000rpm 5MT 后驱LSD",
    category: "formula"
  },
  formula_ev: {
    id: "formula_ev",
    shortName: "Formula-E EV",
    badge: "⚡ 电动双电机拉杆方程式",
    ptPreset: "Formula-E 双电机 AWD-TV",
    launchMode: "ev_instant_tv",
    suspTag: "前拉杆 Pullrod + Heave第3元件 · 后推杆",
    powerTag: "440kW 双电机四驱扭矩矢量 TV · 16,000rpm",
    category: "formula"
  },
  lmp_hybrid: {
    id: "lmp_hybrid",
    shortName: "LMP1-H 混动原型",
    badge: "🚀 勒芒混动地面效应原型",
    ptPreset: "LMP1-H 前电后油 P4",
    launchMode: "awd_boost_hole",
    suspTag: "前推后拉双3元件解耦 + 6800N地效Aero",
    powerTag: "P4 双轴混动 (V6 11,000rpm + 前250kW KERS)",
    category: "gt"
  },
  gt3: {
    id: "gt3",
    shortName: "FIA GT3",
    badge: "🏁 GT3 赛道耐力战神",
    ptPreset: "GT3 V8 RWD 6MT",
    launchMode: "f1_clutch_launch",
    suspTag: "直立绞牙 Direct · 3600N 气动 + 4通道ABS",
    powerTag: "4.0L NA V8 8,500rpm 6MT 后驱LSD",
    category: "gt"
  },
  gt3_sport: {
    id: "gt3_sport",
    shortName: "GT3 日常运动",
    badge: "🚗 街道舒适混动GT",
    ptPreset: "P3 混动前驱",
    launchMode: "awd_boost_hole",
    suspTag: "加高舒适绞牙 · 软衬套滤振 + 街道胎",
    powerTag: "P3 1.5L I4 + 100kW 电驱并联 5AT",
    category: "gt"
  },
  drift_v8: {
    id: "drift_v8",
    shortName: "Drift V8 漂移",
    badge: "🔥 6.2L 机械增压漂移战车",
    ptPreset: "Drift 6.2L V8 后驱锁差",
    launchMode: "drift_burnout",
    suspTag: "-4.8°前外倾大舵角 + 硬前ARB + 零后ARB软尾",
    powerTag: "6.2L SC V8 780N·m 后驱 + 焊死差速器 Locked",
    category: "gt"
  },
  baja: {
    id: "baja",
    shortName: "SAE Baja",
    badge: "🏜️ 轻型管架越野车",
    ptPreset: "FSAE I4 RWD 5MT",
    launchMode: "offroad_4l_crawl",
    suspTag: "大行程直立绞牙 · 钢管防滚笼全地形",
    powerTag: "高扭紧凑后驱 + 强锁定脱困差速",
    category: "offroad"
  },
  trophy_truck: {
    id: "trophy_truck",
    shortName: "Trophy Truck",
    badge: "🦖 7.0L V8 沙漠飞跃重卡",
    ptPreset: "Trophy Truck 7.0L V8 4L",
    launchMode: "offroad_4l_crawl",
    suspTag: "±165mm 超长双旁通行程 · 大脚全地形胎",
    powerTag: "7.0L V8 880N·m 全时四驱 + 4L 强力LSD",
    category: "offroad"
  }
};

/* Chaos Arena 6-Color Mixed Class Roster: 6 Completely Distinct Platforms Racing Together! */
const CHAOS_MIXED_ROSTER = {
  green:  { vehType: "formula",      tag: "绿 · FSAE轻量化" },
  red:    { vehType: "drift_v8",     tag: "红 · 780Nm V8漂移" },
  blue:   { vehType: "gt3",          tag: "蓝 · GT3 V8稳健" },
  cyan:   { vehType: "lmp_hybrid",   tag: "青 · LMP混动地效" },
  pearl:  { vehType: "trophy_truck", tag: "白 · 7.0L飞坡重卡" },
  carbon: { vehType: "formula_ev",   tag: "黑 · 440kW纯电矢量" }
};

const VEHICLE_CLASSES = {
  LAUNCH_MODES,
  META: VEHICLE_CLASS_META,
  MIXED_ROSTER: CHAOS_MIXED_ROSTER,

  getMeta(vehType) {
    return VEHICLE_CLASS_META[vehType] || VEHICLE_CLASS_META.formula;
  },

  getLaunchMode(id) {
    return LAUNCH_MODES[id] || LAUNCH_MODES.f1_clutch_launch;
  },

  buildIsolatedPowertrainFor(vehType, opts) {
    const meta = this.getMeta(vehType);
    if (typeof POWERTRAIN_PRESETS === "undefined") return null;
    const raw = POWERTRAIN_PRESETS[meta.ptPreset];
    if (!raw) return null;
    const sp = JSON.parse(JSON.stringify(raw));
    // Give Baja higher low-end off-road ratio if mapped cleanly
    if (vehType === "baja" && sp.gearbox) {
      sp.gearbox.finalDrive = 4.6;
      sp.diff = { type: "lsd", bias: 2.4, lockNm: 60 };
      sp.diffR = { type: "lsd", bias: 2.4, lockNm: 60 };
    }
    if (opts && opts.powerBoost && opts.powerBoost !== 1.0 && sp.ice && Array.isArray(sp.ice.map)) {
      sp.ice.map = sp.ice.map.map(([rpm, tq]) => [rpm, tq * opts.powerBoost]);
    }
    if (opts && opts.diffRear && (!sp.diff || sp.diff.type !== "locked")) {
      sp.diff = JSON.parse(JSON.stringify(opts.diffRear));
      sp.diffR = JSON.parse(JSON.stringify(opts.diffRear));
    }
    return sp;
  },

  applyClassPowertrain(vehType, opts) {
    if (typeof POWERTRAIN === "undefined" || !POWERTRAIN) return null;
    const sp = this.buildIsolatedPowertrainFor(vehType, opts);
    if (!sp) return null;
    try {
      const prevLock = (typeof PERF !== "undefined" && PERF) ? PERF._applying : undefined;
      if (typeof PERF !== "undefined" && PERF && (opts && opts.keepTierLabel)) PERF._applying = true;
      POWERTRAIN.setSpec(sp);
      if (typeof S !== "undefined" && S) {
        S._ptSpec = POWERTRAIN.spec;
        S._ptState = POWERTRAIN.state;
      }
      if (typeof PERF !== "undefined" && PERF && prevLock !== undefined) PERF._applying = prevLock;
    } catch (_e) {}
    return sp;
  },

  setLaunchMode(modeId, opts) {
    const lm = this.getLaunchMode(modeId);
    if (typeof S !== "undefined" && S) {
      S.launchMode = lm.id;
    }
    this.syncUI();
    if (!(opts && opts.quiet) && typeof document !== "undefined" && typeof LABSUS_AUDIO !== "undefined") {
      if (lm.id === "drift_burnout" || lm.id === "f1_clutch_launch") LABSUS_AUDIO.playOverrunPop(0.85, (typeof S !== "undefined" && S.vehicleType) || "gt3");
      else if (lm.id === "ev_instant_tv" || lm.id === "awd_boost_hole") LABSUS_AUDIO.playQualChime();
      else LABSUS_AUDIO.playBump(0.5);
    }
    return lm;
  },

  syncUI() {
    if (typeof document === "undefined") return;
    const curVeh = (typeof S !== "undefined" && S && S.vehicleType) ? S.vehicleType : "formula";
    const meta = this.getMeta(curVeh);
    const curLaunch = (typeof S !== "undefined" && S && S.launchMode) ? S.launchMode : meta.launchMode;
    const lm = this.getLaunchMode(curLaunch);

    const selL = document.getElementById("launchModeSelect");
    if (selL && selL.value !== lm.id) selL.value = lm.id;

    const ptEl = document.getElementById("vehPowerDesc");
    if (ptEl) {
      const activePt = (typeof POWERTRAIN !== "undefined" && POWERTRAIN && POWERTRAIN.spec) ? POWERTRAIN.spec : null;
      const archTag = activePt
        ? `${activePt.architecture.toUpperCase()} · ${activePt.drive.toUpperCase()}${activePt.diff && activePt.diff.type ? " · " + activePt.diff.type.toUpperCase() : ""}`
        : meta.powerTag;
      ptEl.textContent = `动力: ${meta.powerTag} [${archTag}]`;
    }
    const suspEl = document.getElementById("vehSuspDesc");
    if (suspEl) suspEl.textContent = `悬架: ${meta.suspTag}`;
    const lDesc = document.getElementById("launchModeDesc");
    if (lDesc) lDesc.textContent = lm.desc;
  }
};

if (typeof globalThis !== "undefined") {
  globalThis.LAUNCH_MODES = LAUNCH_MODES;
  globalThis.VEHICLE_CLASS_META = VEHICLE_CLASS_META;
  globalThis.CHAOS_MIXED_ROSTER = CHAOS_MIXED_ROSTER;
  globalThis.VEHICLE_CLASSES = VEHICLE_CLASSES;
}
if (typeof window !== "undefined") {
  window.LAUNCH_MODES = LAUNCH_MODES;
  window.VEHICLE_CLASS_META = VEHICLE_CLASS_META;
  window.CHAOS_MIXED_ROSTER = CHAOS_MIXED_ROSTER;
  window.VEHICLE_CLASSES = VEHICLE_CLASSES;
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = { LAUNCH_MODES, VEHICLE_CLASS_META, CHAOS_MIXED_ROSTER, VEHICLE_CLASSES };
}
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ LAUNCH_MODES, VEHICLE_CLASS_META, CHAOS_MIXED_ROSTER, VEHICLE_CLASSES });
