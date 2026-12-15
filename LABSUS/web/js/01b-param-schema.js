"use strict";
/* ============================================================================
 * LABSUS · 01b-param-schema.js —— 单一真源参数注册表 (Parameter Schema Registry)
 *
 * Phase B（零构建跨端单一真源）：
 *   - 内嵌纯 JSON 定义块（/*@schema-json* / ... /*@/schema-json* /），
 *     同时供浏览器经典脚本、Native ESM (web/core/param-schema.js)
 *     与 Python 后端 (engine/src/api/schema_registry.py) 直接消费。
 *   - 统一驱动：
 *       1) 前端滑块控件 (06-ui-panels.js) 与灵敏度扫描清单 (06c-analysis-panels.js)
 *       2) AI 白名单 / 物理上下界 / PROPOSAL_V1 路径读写 (27 / 28)
 *       3) 不可变快照 Diff 字段元数据 (web/core/config-store.js)
 *       4) 后端耦合优化器边界与变量映射 (engine/src/solver/optimizer.py)
 * ============================================================================ */
(function (global) {
  const LABSUS_PARAM_REGISTRY = /*@schema-json*/{
  "version": 1,
  "coordinateConvention": {
    "xAxis": "outboard",
    "yAxis": "forward",
    "zAxis": "up",
    "origin": "axle_center_ground",
    "camberPositive": "top_out",
    "toePositive": "toe_in_positive",
    "kpiPositive": "axis_top_inboard",
    "casterPositive": "axis_top_rearward",
    "scrubDefinition": "contact_outboard_of_kingpin_positive",
    "trailDefinition": "kingpin_ground_ahead_of_contact_positive",
    "rackPositive": "rack_toward_outboard_right",
    "specRevision": "v3-production",
    "legacyFrozenRevision": "v1-p2-0"
  },
  "aiPolicy": {
    "editablePrefixes": [
      "hardpoints.*",
      "springs.*",
      "arb.*",
      "heave3rd.*",
      "damperClicks.*",
      "tire.pressures.*",
      "brake.*",
      "aeroMap.*",
      "differential.*",
      "mass.*"
    ],
    "forbiddenPaths": ["tireTier", "powerTier"],
    "hardpointBoundsMm": [-900, 900],
    "units": {
      "length": "mm",
      "force": "N",
      "angle": "deg",
      "mass": "kg",
      "speed": "m/s",
      "freq": "Hz"
    }
  },
  "parameters": [
    {
      "id": "vehicleType",
      "scope": "S",
      "path": "vehicleType",
      "type": "string",
      "zh": "车型平台",
      "en": "VEHICLE CLASS",
      "unit": ""
    },
    {
      "id": "wb",
      "scope": "S",
      "path": "wb",
      "type": "number",
      "zh": "轴距",
      "en": "WHEELBASE",
      "unit": "mm",
      "bounds": [1000, 4000]
    },
    {
      "id": "hcg",
      "scope": "S",
      "path": "hcg",
      "aiPath": "mass.hcgMm",
      "type": "number",
      "zh": "质心高度",
      "en": "CG HEIGHT",
      "unit": "mm",
      "bounds": [200, 600],
      "ai": { "editable": true }
    },
    {
      "id": "hs",
      "scope": "S",
      "path": "hs",
      "type": "number",
      "zh": "簧载质心高",
      "en": "SPRUNG CG H",
      "unit": "mm",
      "bounds": [180, 750]
    },
    {
      "id": "mTotal",
      "scope": "S",
      "path": "mTotal",
      "aiPath": "mass.mTotalKg",
      "type": "number",
      "zh": "整车总质量",
      "en": "TOTAL MASS",
      "unit": "kg",
      "bounds": [150, 2400],
      "step": 10,
      "dec": 0,
      "ui": { "section": "qs", "onChange": "refreshDerived" },
      "sens": { "group": "整车", "key": "mTotal", "delta": 15, "minClamp": 10 },
      "ai": { "editable": true }
    },
    {
      "id": "mSprung",
      "scope": "S",
      "path": "mSprung",
      "aiPath": "mass.mSprungKg",
      "type": "number",
      "zh": "簧载总质量",
      "en": "SPRUNG MASS",
      "unit": "kg",
      "bounds": [100, 2200],
      "step": 10,
      "dec": 0,
      "ui": { "section": "qs", "onChange": "refreshDerived" },
      "sens": { "group": "整车", "key": "mSprung", "delta": 15, "minClamp": 10 },
      "ai": { "editable": true }
    },
    {
      "id": "brkF",
      "scope": "S",
      "path": "brkF",
      "aiPath": "brake.brkF",
      "backendVar": "brk_f",
      "backendScope": "vehicle",
      "backendField": "brk_f",
      "type": "number",
      "zh": "制动力前分配",
      "en": "BRAKE BIAS",
      "unit": "-",
      "bounds": [0.45, 0.85],
      "step": 0.01,
      "dec": 2,
      "defaultVal": 0.60,
      "sens": { "group": "整车", "key": "brkF", "delta": 0.05 },
      "ai": { "editable": true }
    },
    {
      "id": "absEnabled",
      "scope": "S",
      "path": "absEnabled",
      "type": "boolean",
      "zh": "ABS 开关",
      "unit": ""
    },
    {
      "id": "bsU",
      "scope": "S",
      "path": "bsU",
      "type": "number",
      "zh": "上跳缓冲行程",
      "unit": "mm",
      "bounds": [5, 250]
    },
    {
      "id": "bsD",
      "scope": "S",
      "path": "bsD",
      "type": "number",
      "zh": "回弹缓冲行程",
      "unit": "mm",
      "bounds": [5, 250]
    },
    {
      "id": "qs_gy",
      "scope": "S",
      "path": "qs.gy",
      "type": "number",
      "zh": "侧向加速度",
      "en": "LATERAL ACC",
      "unit": "g",
      "bounds": [-1.8, 1.8],
      "step": 0.05,
      "dec": 2,
      "ui": { "section": "qs", "onChange": "simulate" }
    },
    {
      "id": "qs_gx",
      "scope": "S",
      "path": "qs.gx",
      "type": "number",
      "zh": "纵向加速度",
      "en": "LONG ACC",
      "unit": "g",
      "bounds": [-1.5, 1.5],
      "step": 0.05,
      "dec": 2,
      "ui": { "section": "qs", "onChange": "simulate" }
    },
    {
      "id": "aeroF",
      "scope": "S",
      "path": "qs.aeroF",
      "aiPath": "aeroMap.aeroF",
      "type": "number",
      "zh": "气动总下压力",
      "en": "AERO DOWNFORCE",
      "unit": "N",
      "bounds": [0, 8000],
      "step": 50,
      "dec": 0,
      "defaultVal": 0,
      "ui": { "section": "qs", "onChange": "simulate" },
      "ai": { "editable": true }
    },
    {
      "id": "aeroBias",
      "scope": "S",
      "path": "qs.aeroBias",
      "aiPath": "aeroMap.aeroBias",
      "type": "number",
      "zh": "气动前轴分配比",
      "en": "AERO FRONT BIAS",
      "unit": "-",
      "bounds": [0.25, 0.70],
      "step": 0.01,
      "dec": 2,
      "defaultVal": 0.50,
      "ui": { "section": "qs", "onChange": "simulate" },
      "ai": { "editable": true }
    },
    {
      "id": "geStallMm",
      "scope": "S",
      "path": "qs.geStallMm",
      "aiPath": "aeroMap.geStallMm",
      "type": "number",
      "zh": "底盘失速高度 STALL",
      "en": "AERO STALL",
      "unit": "mm",
      "bounds": [0, 60],
      "step": 2,
      "dec": 0,
      "defaultVal": 0,
      "ui": { "section": "qs", "onChange": "simulate" },
      "ai": { "editable": true }
    },
    {
      "id": "aeroRake0Mm",
      "scope": "S",
      "path": "qs.aeroRake0Mm",
      "aiPath": "aeroMap.aeroRake0Mm",
      "type": "number",
      "zh": "基准倾角 Rake0",
      "en": "AERO RAKE0",
      "unit": "mm",
      "bounds": [-20, 40],
      "step": 1,
      "dec": 0,
      "defaultVal": 0,
      "ai": { "editable": true }
    },
    {
      "id": "aeroRakeClPer10mm",
      "scope": "S",
      "path": "qs.aeroRakeClPer10mm",
      "aiPath": "aeroMap.aeroRakeClPer10mm",
      "type": "number",
      "zh": "Rake Cl 灵敏度",
      "en": "RAKE CL /10mm",
      "unit": "-/10mm",
      "bounds": [-0.5, 1.5],
      "step": 0.01,
      "dec": 2,
      "defaultVal": 0,
      "ui": { "section": "qs", "onChange": "simulate" },
      "ai": { "editable": true }
    },
    {
      "id": "aeroCopRakePer10mm",
      "scope": "S",
      "path": "qs.aeroCopRakePer10mm",
      "aiPath": "aeroMap.aeroCopRakePer10mm",
      "type": "number",
      "zh": "压心 CoP/Rake 迁移",
      "en": "COP RAKE",
      "unit": "-/10mm",
      "bounds": [-0.25, 0.25],
      "step": 0.005,
      "dec": 3,
      "defaultVal": 0,
      "ui": { "section": "qs", "onChange": "simulate" },
      "ai": { "editable": true }
    },
    {
      "id": "aeroCopHeavePer10mm",
      "scope": "S",
      "path": "qs.aeroCopHeavePer10mm",
      "aiPath": "aeroMap.aeroCopHeavePer10mm",
      "type": "number",
      "zh": "压心 CoP/Heave 迁移",
      "en": "COP HEAVE",
      "unit": "-/10mm",
      "bounds": [-0.25, 0.25],
      "step": 0.005,
      "dec": 3,
      "defaultVal": 0,
      "ui": { "section": "qs", "onChange": "simulate" },
      "ai": { "editable": true }
    },
    {
      "id": "aeroCdClGain",
      "scope": "S",
      "path": "qs.aeroCdClGain",
      "aiPath": "aeroMap.aeroCdClGain",
      "type": "number",
      "zh": "诱导阻力耦合 Cd/Cl",
      "en": "INDUCED CD",
      "unit": "-",
      "bounds": [-0.5, 1.0],
      "step": 0.02,
      "dec": 2,
      "defaultVal": 0,
      "ui": { "section": "qs", "onChange": "simulate" },
      "ai": { "editable": true }
    },
    {
      "id": "tieTrim",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.tieTrim",
      "type": "number",
      "zh": "单侧前束微调",
      "en": "TOE TRIM",
      "unit": "mm",
      "bounds": [-15, 15],
      "step": 0.1,
      "dec": 2,
      "ui": { "section": "drivers", "onChange": "rebuild" }
    },
    {
      "id": "spring_kS",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.kS",
      "aiPath": "springs.{axis}.kSNmm",
      "backendVar": "k_s_{axis}",
      "backendField": "spring_rate",
      "type": "number",
      "zh": "主弹簧刚度",
      "en": "SPRING RATE",
      "unit": "N/mm",
      "bounds": [15, 260],
      "boundsByAxis": { "front": [15, 260], "rear": [12, 260] },
      "step": 5,
      "dec": 0,
      "ui": { "section": "springs", "onChange": "refreshDerived" },
      "sens": { "group": "弹簧与稳定杆", "key": "kS.{axis}", "delta": 20, "minClamp": 1 },
      "ai": { "editable": true }
    },
    {
      "id": "damper_cB",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.cB",
      "type": "number",
      "zh": "压缩阻尼系数",
      "en": "BUMP DAMP",
      "unit": "N·s/mm",
      "bounds": [0.5, 35],
      "step": 0.5,
      "dec": 1,
      "ui": { "section": "springs", "onChange": "none" }
    },
    {
      "id": "damper_cR",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.cR",
      "aiPath": "springs.{axis}.cRNsmm",
      "type": "number",
      "zh": "复原阻尼系数",
      "en": "REB DAMP",
      "unit": "N·s/mm",
      "bounds": [0.5, 40],
      "step": 0.5,
      "dec": 1,
      "ui": { "section": "springs", "onChange": "none" },
      "ai": { "editable": true }
    },
    {
      "id": "tire_kT",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.kT",
      "type": "number",
      "zh": "轮胎垂向刚度",
      "en": "TIRE RATE",
      "unit": "N/mm",
      "bounds": [100, 450],
      "step": 10,
      "dec": 0,
      "ui": { "section": "springs", "onChange": "refreshDerived" },
      "sens": { "group": "弹簧与稳定杆", "key": "kT.{axis}", "delta": 30, "minClamp": 1 }
    },
    {
      "id": "corner_mS",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.mS",
      "type": "number",
      "zh": "角簧上质量",
      "en": "SPRUNG MASS",
      "unit": "kg",
      "bounds": [40, 750],
      "step": 5,
      "dec": 0,
      "ui": { "section": "springs", "onChange": "refreshDerived" }
    },
    {
      "id": "clickC",
      "scope": "SIM",
      "path": "clickC",
      "aiPath": "damperClicks.compression",
      "aiBoundGroup": "damperClicks",
      "type": "number",
      "integer": true,
      "zh": "压缩挡位",
      "en": "COMP CLICK",
      "unit": "clk",
      "bounds": [0, 11],
      "step": 1,
      "dec": 0,
      "defaultVal": 5,
      "ui": { "section": "springs", "onChange": "none" },
      "ai": { "editable": true }
    },
    {
      "id": "clickR",
      "scope": "SIM",
      "path": "clickR",
      "aiPath": "damperClicks.rebound",
      "aiBoundGroup": "damperClicks",
      "type": "number",
      "integer": true,
      "zh": "复原挡位",
      "en": "REB CLICK",
      "unit": "clk",
      "bounds": [0, 11],
      "step": 1,
      "dec": 0,
      "defaultVal": 7,
      "ui": { "section": "springs", "onChange": "none" },
      "ai": { "editable": true }
    },
    {
      "id": "heave3rd_enabled",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.heave3rd.enabled",
      "aiPath": "heave3rd.{axis}.enabled",
      "disallowArch": "direct",
      "type": "boolean",
      "zh": "第3元件启用",
      "unit": "",
      "defaultVal": false,
      "ai": { "editable": true }
    },
    {
      "id": "heave3rd_kS",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.heave3rd.kS",
      "aiPath": "heave3rd.{axis}.kSNmm",
      "backendVar": "third_k_{axis}",
      "backendField": "third_k",
      "disallowArch": "direct",
      "type": "number",
      "zh": "3rd 垂向刚度",
      "en": "3RD HEAVE K",
      "unit": "N/mm",
      "bounds": [0, 400],
      "aiBounds": [10, 400],
      "step": 5,
      "dec": 0,
      "defaultVal": 120,
      "ui": { "section": "heave3rd", "onChange": "refreshDerived" },
      "ai": { "editable": true }
    },
    {
      "id": "heave3rd_cB",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.heave3rd.cB",
      "aiPath": "heave3rd.{axis}.cBNsmm",
      "type": "number",
      "zh": "3rd 压缩阻尼",
      "en": "3RD HEAVE CB",
      "unit": "N·s/mm",
      "bounds": [0, 40],
      "step": 0.5,
      "dec": 1,
      "defaultVal": 6,
      "ui": { "section": "heave3rd", "onChange": "none" },
      "ai": { "editable": true }
    },
    {
      "id": "heave3rd_cR",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.heave3rd.cR",
      "aiPath": "heave3rd.{axis}.cRNsmm",
      "type": "number",
      "zh": "3rd 复原阻尼",
      "en": "3RD HEAVE CR",
      "unit": "N·s/mm",
      "bounds": [0, 50],
      "step": 0.5,
      "dec": 1,
      "defaultVal": 8,
      "ui": { "section": "heave3rd", "onChange": "none" },
      "ai": { "editable": true }
    },
    {
      "id": "heave3rd_mr",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.heave3rd.mr",
      "aiPath": "heave3rd.{axis}.mr",
      "type": "number",
      "zh": "3rd 杠杆比",
      "en": "3RD HEAVE MR",
      "unit": "",
      "bounds": [0.2, 1.6],
      "aiBounds": [0.2, 1.5],
      "step": 0.02,
      "dec": 2,
      "defaultVal": 0.85,
      "ui": { "section": "heave3rd", "onChange": "refreshDerived" },
      "ai": { "editable": true }
    },
    {
      "id": "heave3rd_gapMm",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.heave3rd.gapMm",
      "aiPath": "heave3rd.{axis}.gapMm",
      "type": "number",
      "zh": "3rd 介入间隙",
      "en": "3RD GAP",
      "unit": "mm",
      "bounds": [0, 25],
      "step": 1,
      "dec": 0,
      "defaultVal": 0,
      "ui": { "section": "heave3rd", "onChange": "refreshDerived" },
      "ai": { "editable": true }
    },
    {
      "id": "arb_d",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.arb.d",
      "aiPath": "arb.{axis}.dMm",
      "backendVar": "arb_d_{axis}",
      "backendField": "arb_d",
      "type": "number",
      "zh": "稳定杆直径 (0=拆除)",
      "en": "ARB DIA",
      "unit": "mm",
      "bounds": [0, 45],
      "step": 0.5,
      "dec": 1,
      "ui": { "section": "arb", "onChange": "refreshDerived", "dirtySweep": true },
      "sens": { "group": "弹簧与稳定杆", "key": "arb.{axis}", "label": "ARB 直径", "delta": 10, "minClamp": 0 },
      "ai": { "editable": true }
    },
    {
      "id": "arb_wall",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.arb.wall",
      "type": "number",
      "zh": "空心壁厚 (0=实心)",
      "en": "ARB WALL",
      "unit": "mm",
      "bounds": [0, 12],
      "step": 0.5,
      "dec": 1,
      "defaultVal": 0,
      "ui": { "section": "arb", "onChange": "refreshDerived", "dirtySweep": true, "wallClamp": true }
    },
    {
      "id": "arb_t",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.arb.t",
      "type": "number",
      "zh": "稳定杆连杆位置比",
      "en": "ARB LINK POS",
      "unit": "-",
      "bounds": [0.25, 0.92],
      "step": 0.01,
      "dec": 2,
      "ui": { "section": "arb", "dirtySweep": true }
    },
    {
      "id": "arb_dy",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.arb.dy",
      "type": "number",
      "zh": "稳定杆纵向偏置",
      "en": "ARB OFFSET Y",
      "unit": "mm",
      "bounds": [-60, 180],
      "step": 2,
      "dec": 0,
      "ui": { "section": "arb", "dirtySweep": true }
    },
    {
      "id": "arb_dz",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.arb.dz",
      "type": "number",
      "zh": "稳定杆高度偏置",
      "en": "ARB OFFSET Z",
      "unit": "mm",
      "bounds": [40, 300],
      "step": 2,
      "dec": 0,
      "ui": { "section": "arb", "dirtySweep": true }
    },
    {
      "id": "tire_p",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.tire.p",
      "aiPath": "tire.pressures.{axis}",
      "aiBoundGroup": "tire.pressures",
      "type": "number",
      "zh": "胎压",
      "en": "TIRE PRESSURE",
      "unit": "kPa",
      "bounds": [80, 260],
      "writer": "tirePressure",
      "ai": { "editable": true }
    },
    {
      "id": "tire_W",
      "scope": "S",
      "axles": ["front", "rear"],
      "path": "{axis}.tire.W",
      "type": "number",
      "zh": "轮胎宽度",
      "en": "TIRE WIDTH",
      "unit": "mm",
      "bounds": [40, 450],
      "sens": { "group": "轮胎", "key": "W.{axis}", "delta": 20, "minClamp": 40 }
    },
    {
      "id": "diff_type",
      "scope": "PT",
      "path": "diff.type",
      "aiPath": "differential.type",
      "type": "enum",
      "enum": ["open", "lsd", "locked"],
      "zh": "差速器类型",
      "unit": "",
      "ai": { "editable": true }
    },
    {
      "id": "diff_bias",
      "scope": "PT",
      "path": "diff.bias",
      "aiPath": "differential.bias",
      "aiAliases": ["differential.biasRatio"],
      "type": "number",
      "zh": "差速扭矩偏置比",
      "unit": "",
      "bounds": [1.0, 5.0],
      "ai": { "editable": true }
    },
    {
      "id": "diff_lockNm",
      "scope": "PT",
      "path": "diff.lockNm",
      "aiPath": "differential.lockNm",
      "aiAliases": ["differential.preloadNm"],
      "type": "number",
      "zh": "差速器预紧锁止",
      "unit": "Nm",
      "bounds": [0, 300],
      "ai": { "editable": true }
    },
    {
      "id": "diff_centerLockNm",
      "scope": "PT",
      "path": "centerDiff.lockNm",
      "aiPath": "differential.centerLockNm",
      "type": "number",
      "zh": "中差锁止",
      "unit": "Nm",
      "bounds": [0, 500],
      "ai": { "editable": true }
    },
    {
      "id": "diff_ax_type",
      "scope": "PT",
      "axles": ["front", "rear"],
      "path": "{axis}.type",
      "aiPath": "differential.{axis}.type",
      "type": "enum",
      "enum": ["open", "lsd", "locked"],
      "zh": "轴差速器类型",
      "unit": "",
      "ai": { "editable": true }
    },
    {
      "id": "diff_ax_bias",
      "scope": "PT",
      "axles": ["front", "rear"],
      "path": "{axis}.bias",
      "aiPath": "differential.{axis}.bias",
      "aiAliases": ["differential.{axis}.biasRatio"],
      "type": "number",
      "zh": "轴差速扭矩偏置比",
      "unit": "",
      "bounds": [1.0, 5.0],
      "ai": { "editable": true }
    },
    {
      "id": "diff_ax_lockNm",
      "scope": "PT",
      "axles": ["front", "rear"],
      "path": "{axis}.lockNm",
      "aiPath": "differential.{axis}.lockNm",
      "aiAliases": ["differential.{axis}.preloadNm"],
      "type": "number",
      "zh": "轴差速器预紧锁止",
      "unit": "Nm",
      "bounds": [0, 300],
      "ai": { "editable": true }
    }
  ]
}/*@/schema-json*/;

  function _clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
  if (global.PARAM_SCHEMA && global.PARAM_SCHEMA.VERSION === LABSUS_PARAM_REGISTRY.version) {
    if (typeof module !== "undefined" && module.exports) module.exports = global.PARAM_SCHEMA;
    return;
  }
  function _isNum(v) { return typeof v === "number" && isFinite(v); }
  function _subAxis(str, ax) { return (typeof str === "string" && ax) ? str.replace(/\{axis\}/g, ax) : str; }

  const _byId = Object.create(null);
  const _byAiPath = Object.create(null);
  const _byBackendVar = Object.create(null);
  const _expanded = [];
  const _templates = Object.create(null);

  (function _buildIndices() {
    for (let i = 0; i < LABSUS_PARAM_REGISTRY.parameters.length; i++) {
      const def = LABSUS_PARAM_REGISTRY.parameters[i];
      _templates[def.id] = def;
      const axes = Array.isArray(def.axles) ? def.axles : [null];
      for (let j = 0; j < axes.length; j++) {
        const ax = axes[j];
        const b = (ax && def.boundsByAxis && def.boundsByAxis[ax]) ? def.boundsByAxis[ax] : def.bounds;
        const aiB = (ax && def.aiBoundsByAxis && def.aiBoundsByAxis[ax]) ? def.aiBoundsByAxis[ax] : (def.aiBounds || b);
        const axZh = ax === "front" ? "前" : (ax === "rear" ? "后" : "");
        const item = Object.assign({}, def, {
          fullId: ax ? (def.id + "." + ax) : def.id,
          axis: ax,
          targetPath: _subAxis(def.path, ax),
          aiPath: _subAxis(def.aiPath, ax),
          backendVar: _subAxis(def.backendVar, ax),
          bounds: b ? b.slice() : null,
          aiBounds: aiB ? aiB.slice() : null,
          labelWithAxis: ax ? (axZh + def.zh) : def.zh
        });
        _expanded.push(item);
        _byId[item.fullId] = item;
        if (!ax) _byId[def.id] = item;
        if (item.aiPath) _byAiPath[item.aiPath] = item;
        if (Array.isArray(def.aiAliases)) {
          for (let k = 0; k < def.aiAliases.length; k++) {
            const al = _subAxis(def.aiAliases[k], ax);
            if (al) _byAiPath[al] = item;
          }
        }
        if (item.backendVar) _byBackendVar[item.backendVar] = item;
      }
    }
  })();

  function _resolveHost(hostCtx) {
    const h = hostCtx || {};
    const hostS = ("S" in h) ? h.S : (typeof global.S !== "undefined" ? global.S : null);
    const hostSim = ("SIM" in h) ? h.SIM : (typeof global.SIM !== "undefined" ? global.SIM : null);
    const hostPt = ("POWERTRAIN" in h) ? h.POWERTRAIN : (typeof global.POWERTRAIN !== "undefined" ? global.POWERTRAIN : null);
    const hostTl = ("TIRE_LAB" in h) ? h.TIRE_LAB : (typeof global.TIRE_LAB !== "undefined" ? global.TIRE_LAB : null);
    return { S: hostS, SIM: hostSim, POWERTRAIN: hostPt, TIRE_LAB: hostTl };
  }

  function _readObjPath(root, dotted) {
    if (!root || typeof root !== "object") return undefined;
    const seg = String(dotted).split(".");
    let cur = root;
    for (let i = 0; i < seg.length; i++) {
      if (cur == null || typeof cur !== "object") return undefined;
      cur = cur[seg[i]];
    }
    return cur;
  }

  function _writeObjPath(root, dotted, value) {
    if (!root || typeof root !== "object") return false;
    const seg = String(dotted).split(".");
    let cur = root;
    for (let i = 0; i < seg.length - 1; i++) {
      if (cur[seg[i]] == null || typeof cur[seg[i]] !== "object") return false;
      cur = cur[seg[i]];
    }
    cur[seg[seg.length - 1]] = value;
    return true;
  }

  function _ptTarget(PT, entry, createMissing) {
    if (!PT || !PT.spec || !PT.spec.diff) return null;
    if (entry.axis === "front" || entry.axis === "rear") {
      const dk = entry.axis === "front" ? "diffF" : "diffR";
      if (!PT.spec[dk] && createMissing) PT.spec[dk] = _clone(PT.spec.diff);
      return { obj: PT.spec[dk] || PT.spec.diff, field: entry.targetPath.split(".")[1] };
    }
    if (entry.targetPath === "centerDiff.lockNm") {
      if (!PT.spec.centerDiff) {
        if (!createMissing) return { obj: { lockNm: 0 }, field: "lockNm" };
        PT.spec.centerDiff = { lockNm: 0, slipRefRadS: 8 };
      }
      return { obj: PT.spec.centerDiff, field: "lockNm" };
    }
    return { obj: PT.spec.diff, field: entry.targetPath.split(".")[1] };
  }

  function readHardpointPath(path, hostS) {
    const seg = String(path || "").split(".");
    if (seg[0] !== "hardpoints" || (seg[1] !== "front" && seg[1] !== "rear")) return undefined;
    const axObj = hostS && hostS[seg[1]];
    if (!axObj || !axObj.hp) return undefined;
    const ci = { x: 0, y: 1, z: 2 }[seg[3]];
    if (ci === undefined || !Array.isArray(axObj.hp[seg[2]])) return undefined;
    return axObj.hp[seg[2]][ci];
  }

  function writeHardpointPath(path, value, hostS) {
    const seg = String(path || "").split(".");
    if (seg[0] !== "hardpoints" || (seg[1] !== "front" && seg[1] !== "rear")) {
      return { ok: false, error: "硬点路径无效：" + path };
    }
    const axObj = hostS && hostS[seg[1]];
    if (!axObj || !axObj.hp) return { ok: false, error: "硬点不存在：" + path };
    const ci = { x: 0, y: 1, z: 2 }[seg[3]];
    if (ci === undefined || !Array.isArray(axObj.hp[seg[2]])) {
      return { ok: false, error: "未知硬点：" + path };
    }
    axObj.hp[seg[2]][ci] = value;
    return { ok: true };
  }

  /**
   * Read parameter value by AI path (`springs.front.kSNmm`) or fullId (`spring_kS.front`).
   */
  function readPath(path, hostCtx) {
    const ctx = _resolveHost(hostCtx);
    const p = String(path || "");
    if (p.indexOf("hardpoints.") === 0) return readHardpointPath(p, ctx.S);
    const entry = _byAiPath[p] || _byId[p];
    if (!entry) return undefined;
    if (entry.scope === "S") {
      if (!ctx.S) return undefined;
      return _readObjPath(ctx.S, entry.targetPath);
    }
    if (entry.scope === "SIM") {
      if (!ctx.SIM) return undefined;
      return _readObjPath(ctx.SIM, entry.targetPath);
    }
    if (entry.scope === "PT") {
      const t = _ptTarget(ctx.POWERTRAIN, entry, false);
      return (t && t.obj) ? t.obj[t.field] : undefined;
    }
    return undefined;
  }

  /**
   * Write parameter value safely through canonical schema rules (handles direct heave3rd guard,
   * TIRE_LAB staggered pressure route, and POWERTRAIN state reset).
   */
  function writePath(path, value, hostCtx) {
    const ctx = _resolveHost(hostCtx);
    const p = String(path || "");
    if (p.indexOf("hardpoints.") === 0) return writeHardpointPath(p, value, ctx.S);
    const entry = _byAiPath[p] || _byId[p];
    if (!entry) return { ok: false, error: "未知参数路径：" + p };

    if (entry.type === "boolean") {
      if (typeof value !== "boolean") return { ok: false, error: entry.id + " 必须为布尔值：" + p };
    } else if (entry.type === "enum") {
      if (typeof value !== "string" || (entry.enum || []).indexOf(value) < 0) {
        return { ok: false, error: "非法枚举值 " + value + "：" + p };
      }
    } else if (!_isNum(value)) {
      return { ok: false, error: "数值必须有限：" + p };
    }

    if (entry.disallowArch && entry.axis && ctx.S && ctx.S[entry.axis]) {
      const arch = ctx.S[entry.axis].arch;
      if (arch === entry.disallowArch && (entry.type !== "boolean" || value === true)) {
        return { ok: false, error: entry.disallowArch + " 直推架构禁止设置 " + p };
      }
    }

    if (entry.writer === "tirePressure") {
      if (!ctx.S || !ctx.S[entry.axis]) return { ok: false, error: "轴不存在：" + p };
      if (ctx.TIRE_LAB && typeof ctx.TIRE_LAB.captureFromPreset === "function" &&
          typeof ctx.TIRE_LAB.applyToState === "function") {
        try {
          const cfg = ctx.TIRE_LAB.captureFromPreset();
          cfg[entry.axis].p = value;
          ctx.TIRE_LAB.applyToState(cfg);
          return { ok: true };
        } catch (e) {
          return { ok: false, error: "轮胎工坊应用失败：" + e.message };
        }
      }
      if (!ctx.S[entry.axis].tire) return { ok: false, error: "轮胎字段不存在：" + p };
      ctx.S[entry.axis].tire.p = value;
      return { ok: true };
    }

    if (entry.scope === "S") {
      if (!ctx.S) return { ok: false, error: "S 未初始化" };
      if (!_writeObjPath(ctx.S, entry.targetPath, value)) {
        return { ok: false, error: "目标路径不存在：" + p };
      }
      return { ok: true };
    }
    if (entry.scope === "SIM") {
      if (!ctx.SIM) return { ok: false, error: "SIM 未初始化" };
      if (!_writeObjPath(ctx.SIM, entry.targetPath, value)) {
        return { ok: false, error: "SIM 目标路径不存在：" + p };
      }
      return { ok: true };
    }
    if (entry.scope === "PT") {
      const t = _ptTarget(ctx.POWERTRAIN, entry, true);
      if (!t || !t.obj) return { ok: false, error: "POWERTRAIN.spec 未初始化：" + p };
      t.obj[t.field] = value;
      if (typeof ctx.POWERTRAIN.resetState === "function") ctx.POWERTRAIN.resetState();
      return { ok: true };
    }
    return { ok: false, error: "未知作用域：" + entry.scope };
  }

  function matchWhitelist(path, patterns) {
    if (typeof path !== "string" || !path) return false;
    const pats = Array.isArray(patterns) ? patterns : LABSUS_PARAM_REGISTRY.aiPolicy.editablePrefixes;
    return pats.some((p) => {
      if (typeof p !== "string" || !p) return false;
      if (p.slice(-2) === ".*") return path.indexOf(p.slice(0, -1)) === 0;
      return path === p || path.indexOf(p + ".") === 0;
    });
  }

  function getAiPolicy() {
    const bounds = {};
    const chassisVarToPath = {};
    for (let i = 0; i < _expanded.length; i++) {
      const it = _expanded[i];
      if (it.ai && it.ai.editable && it.aiPath) {
        if (it.aiBoundGroup && it.aiBounds) {
          if (!bounds[it.aiBoundGroup]) bounds[it.aiBoundGroup] = it.aiBounds.slice();
        } else if (it.aiBounds) {
          bounds[it.aiPath] = it.aiBounds.slice();
        }
      }
      if (it.backendVar && it.aiPath) {
        chassisVarToPath[it.backendVar] = { path: it.aiPath, unit: it.unit || "" };
      }
    }
    bounds.hardpoints = LABSUS_PARAM_REGISTRY.aiPolicy.hardpointBoundsMm.slice();
    return {
      editable: LABSUS_PARAM_REGISTRY.aiPolicy.editablePrefixes.slice(),
      forbidden: LABSUS_PARAM_REGISTRY.aiPolicy.forbiddenPaths.slice(),
      bounds: bounds,
      units: _clone(LABSUS_PARAM_REGISTRY.aiPolicy.units),
      chassisVarToPath: chassisVarToPath
    };
  }

  function boundFor(path, customBounds) {
    const bMap = customBounds || getAiPolicy().bounds;
    if (!bMap || typeof bMap !== "object") return null;
    if (Array.isArray(bMap[path])) return bMap[path];
    const keys = Object.keys(bMap).filter((k) => Array.isArray(bMap[k]) && path.indexOf(k + ".") === 0);
    if (!keys.length) return null;
    keys.sort((a, b) => b.length - a.length);
    return bMap[keys[0]];
  }

  /**
   * Build UI slider spec (`{ zh, en, unit, min, max, step, dec, get, set }`) from single-source schema.
   * Dynamically resolves front/rear axis for axle-scoped templates via `S.axis`.
   */
  function uiSliderSpec(templateId, hostCtx) {
    const def = _templates[templateId];
    if (!def) throw new Error("Unknown PARAM_SCHEMA uiSliderSpec: " + templateId);
    const hasAxles = Array.isArray(def.axles) && def.axles.length > 0;
    const isHeave = def.id.indexOf("heave3rd_") === 0;
    const min = def.bounds ? def.bounds[0] : 0;
    const max = def.bounds ? def.bounds[1] : 100;
    const uiCfg = def.ui || {};

    const resolveDynamic = (ctx) => {
      const hostS = ctx.S;
      const ax = hasAxles ? ((hostS && hostS.axis) || "front") : null;
      const key = hasAxles ? (def.id + "." + ax) : def.id;
      return _byId[key] || def;
    };

    const ensureHeave = (st) => {
      if (st && !st.heave3rd) st.heave3rd = { enabled: false, kS: 120, cB: 6, cR: 8, mr: 0.85, gapMm: 0 };
      return st ? st.heave3rd : null;
    };

    const get = () => {
      const ctx = _resolveHost(hostCtx);
      const item = resolveDynamic(ctx);
      if (isHeave && ctx.S && item.axis && ctx.S[item.axis]) ensureHeave(ctx.S[item.axis]);
      const v = readPath(item.fullId, ctx);
      if (v !== undefined && v !== null) return v;
      return def.defaultVal !== undefined ? def.defaultVal : 0;
    };

    const set = (rawVal) => {
      const ctx = _resolveHost(hostCtx);
      const item = resolveDynamic(ctx);
      if (isHeave && ctx.S && item.axis && ctx.S[item.axis]) ensureHeave(ctx.S[item.axis]);
      let v = def.integer ? Math.round(rawVal) : rawVal;
      if (uiCfg.wallClamp && ctx.S && item.axis && ctx.S[item.axis] && ctx.S[item.axis].arb) {
        const dMax = Math.max(0, (ctx.S[item.axis].arb.d || 0) * 0.45);
        v = Math.min(v, dMax);
      }
      writePath(item.fullId, v, ctx);
      if (uiCfg.dirtySweep && ctx.SIM) ctx.SIM.dirtySweep = true;
      if (uiCfg.onChange === "refreshDerived" && typeof global.refreshDerived === "function") {
        global.refreshDerived(false);
      } else if (uiCfg.onChange === "rebuild" && typeof global.rebuild === "function") {
        global.rebuild();
      } else if (uiCfg.onChange === "simulate" && typeof global.simulate === "function") {
        global.simulate(0.016);
      }
    };

    const computeMin = () => {
      if (!hasAxles || !def.boundsByAxis) return min;
      const ctx = _resolveHost(hostCtx);
      const ax = (ctx.S && ctx.S.axis) || "front";
      return (def.boundsByAxis[ax] && def.boundsByAxis[ax][0] != null) ? def.boundsByAxis[ax][0] : min;
    };
    const computeMax = () => {
      if (!hasAxles || !def.boundsByAxis) return max;
      const ctx = _resolveHost(hostCtx);
      const ax = (ctx.S && ctx.S.axis) || "front";
      return (def.boundsByAxis[ax] && def.boundsByAxis[ax][1] != null) ? def.boundsByAxis[ax][1] : max;
    };

    return {
      id: def.id,
      zh: def.zh,
      en: def.en || def.id.toUpperCase(),
      unit: def.unit || "",
      min: def.boundsByAxis ? computeMin : min,
      max: def.boundsByAxis ? computeMax : max,
      step: def.step != null ? def.step : 1,
      dec: def.dec != null ? def.dec : 1,
      get: get,
      set: set
    };
  }

  /**
   * Generate sensitivity sweep parameters from the single registry + axle hardpoints.
   */
  function sensEntries(hostCtx) {
    const ctx = _resolveHost(hostCtx);
    const out = [];
    for (let i = 0; i < _expanded.length; i++) {
      const it = _expanded[i];
      if (!it.sens) continue;
      const axZh = it.axis === "front" ? "前轴" : (it.axis === "rear" ? "后轴" : "");
      const lbl = it.sens.label ? (axZh + it.sens.label) : it.labelWithAxis;
      const minClamp = it.sens.minClamp;
      out.push({
        key: _subAxis(it.sens.key, it.axis),
        schemaId: it.fullId,
        g: it.sens.group,
        label: lbl,
        unit: it.unit || "",
        dDef: it.sens.delta,
        bounds: it.bounds ? it.bounds.slice() : null,
        get: () => readPath(it.fullId, ctx),
        set: (v) => {
          const val = (minClamp !== undefined) ? Math.max(minClamp, v) : v;
          writePath(it.fullId, val, ctx);
        }
      });
    }
    return out;
  }

  /**
   * Lookup label + unit metadata for snapshot diff paths (`S.front.kS` / `SIM.clickC` / `ptSpec.diff.type`).
   */
  function diffMetaForPath(snapshotPath) {
    const p = String(snapshotPath || "");
    if (p.indexOf("S.") === 0) {
      const rel = p.slice(2);
      for (let i = 0; i < _expanded.length; i++) {
        const it = _expanded[i];
        if (it.scope === "S" && it.targetPath === rel) {
          return { label: it.labelWithAxis, unit: it.unit || "" };
        }
      }
    } else if (p.indexOf("SIM.") === 0) {
      const rel = p.slice(4);
      for (let i = 0; i < _expanded.length; i++) {
        const it = _expanded[i];
        if (it.scope === "SIM" && it.targetPath === rel) {
          return { label: it.labelWithAxis, unit: it.unit || "" };
        }
      }
    } else if (p.indexOf("ptSpec.") === 0) {
      const rel = p.slice(7);
      for (let i = 0; i < _expanded.length; i++) {
        const it = _expanded[i];
        if (it.scope === "PT" && it.targetPath === rel) {
          return { label: it.labelWithAxis, unit: it.unit || "" };
        }
      }
    }
    return null;
  }

  function backendOptimizeMeta() {
    const out = {};
    for (let i = 0; i < _expanded.length; i++) {
      const it = _expanded[i];
      if (!it.backendVar || !it.bounds) continue;
      out[it.backendVar] = {
        axis: it.backendScope || it.axis,
        field: it.backendField,
        lo: it.bounds[0],
        hi: it.bounds[1],
        aiPath: it.aiPath,
        unit: it.unit || ""
      };
    }
    return out;
  }

  const api = {
    VERSION: LABSUS_PARAM_REGISTRY.version,
    REGISTRY: LABSUS_PARAM_REGISTRY,
    all: () => _expanded.slice(),
    get: (id) => _byId[id] || null,
    getTemplate: (id) => _templates[id] || null,
    byPath: (p) => _byAiPath[p] || _byId[p] || null,
    byBackendVar: (v) => _byBackendVar[v] || null,
    readPath: readPath,
    writePath: writePath,
    matchWhitelist: matchWhitelist,
    boundFor: boundFor,
    getAiPolicy: getAiPolicy,
    getCoordinateConvention: () => LABSUS_PARAM_REGISTRY.coordinateConvention || null,
    uiSliderSpec: uiSliderSpec,
    sensEntries: sensEntries,
    diffMetaForPath: diffMetaForPath,
    backendOptimizeMeta: backendOptimizeMeta
  };

  global.PARAM_SCHEMA = api;
  global.LABSUS_PARAM_REGISTRY = LABSUS_PARAM_REGISTRY;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
