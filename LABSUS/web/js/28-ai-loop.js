"use strict";
/* ============================================================================
 * LABSUS · 28-ai-loop.js —— AI 回灌闭环层（2026-11-24，AI 闭环 P3/P4）
 *
 * 职责：
 *   ① parse()   解析 AI 给的文本（容忍 ```json 围栏 / 前后解释文字）
 *   ② validate() schema + basedOn 对号 + 白名单 + 边界 + 类型（逐条报错，原子）
 *   ③ diff()    生成 旧值→新值 预览表数据
 *   ④ apply()   原子应用（先快照；任一写入失败则回滚）
 *   ⑤ runRound()应用 → 复跑全量分析 → 前后对比 → 历史存档（可回滚）
 *
 * 安全边界：
 *   · 只允许白名单前缀（硬点 / 弹簧 / ARB / 减振器 click / 胎压 / 配重）
 *   · 档位（tireTier / powerTier）**刻意禁止**——避免 AI 用换胎绕过调校
 *   · 越界一律拒绝，不做静默夹紧
 * 依赖：全局 S / SIM / rebuild / TIRE_LAB / FULL_REPORT（可选，缺失时降级）
 * ============================================================================ */
(function (global) {
  const SCHEMA = "LABSUS_PROPOSAL_V1";
  const HISTORY_KEY = "labsus-ai-loop-history";
  const HISTORY_MAX = 20;

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }

  /* ── 0. 存储（浏览器 localStorage；无头测试可注入内存实现） ───────── */
  const _mem = {};
  const _memStore = {
    getItem: k => (k in _mem ? _mem[k] : null),
    setItem: (k, v) => { _mem[k] = String(v); },
    removeItem: k => { delete _mem[k]; }
  };
  let _storageOverride = null;
  function storage() {
    if (_storageOverride) return _storageOverride;
    try {
      if (typeof localStorage !== "undefined" && localStorage) return localStorage;
    } catch (e) { /* noop */ }
    return _memStore;
  }

  /* ── 1. 解析 AI 文本 ─────────────────────────────────────────────── */
  function parse(text) {
    if (typeof text !== "string" || !text.trim()) return { ok: false, errors: ["输入为空"], proposal: null };
    let s = text.trim();
    /* 去围栏 */
    s = s.replace(/^```[a-zA-Z]*\s*/m, "").replace(/```\s*$/m, "").trim();
    let obj = null;
    try {
      obj = JSON.parse(s);
    } catch (e) {
      /* 容忍前后解释文字：取第一个 { 到最后一个 } */
      const i = s.indexOf("{"), j = s.lastIndexOf("}");
      if (i >= 0 && j > i) {
        try { obj = JSON.parse(s.slice(i, j + 1)); } catch (e2) { obj = null; }
      }
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      return { ok: false, errors: ["无法解析为 JSON 对象（请直接粘贴 PROPOSAL_V1 JSON）"], proposal: null };
    }
    return { ok: true, errors: [], proposal: obj };
  }

  /* ── 2. 白名单 / 边界匹配（优先复用 PARAM_SCHEMA 单一真源） ─────────── */
  function _schema() { return (global.PARAM_SCHEMA && typeof global.PARAM_SCHEMA.readPath === "function") ? global.PARAM_SCHEMA : null; }

  function matchWhitelist(path, patterns) {
    const ps = _schema();
    if (ps && typeof ps.matchWhitelist === "function") return ps.matchWhitelist(path, patterns);
    if (typeof path !== "string" || !path) return false;
    return (patterns || []).some(p => {
      if (typeof p !== "string" || !p) return false;
      if (p.slice(-2) === ".*") return path.indexOf(p.slice(0, -1)) === 0;
      return path === p || path.indexOf(p + ".") === 0;
    });
  }

  function boundFor(path, bounds) {
    const ps = _schema();
    if (ps && typeof ps.boundFor === "function") return ps.boundFor(path, bounds);
    if (!bounds || typeof bounds !== "object") return null;
    if (Array.isArray(bounds[path])) return bounds[path];
    const keys = Object.keys(bounds).filter(k => Array.isArray(bounds[k]) && path.indexOf(k + ".") === 0);
    if (!keys.length) return null;
    keys.sort((a, b) => b.length - a.length);
    return bounds[keys[0]];
  }

  /* ── 3. 校验（原子：全部通过才算 ok） ───────────────────────────── */
  function _isObjectiveValid(obj, idx) {
    const tag = "objectives[" + idx + "]";
    if (!obj || typeof obj !== "object") return tag + " 非对象";
    if (obj.axis !== "front" && obj.axis !== "rear") return tag + " axis 必须为 front 或 rear";
    if (obj.boundMm !== undefined && (!isNum(obj.boundMm) || obj.boundMm <= 0 || obj.boundMm > 35)) {
      return tag + " boundMm 必须在 (0, 35] mm 内";
    }
    if (obj.variables !== undefined && (!Array.isArray(obj.variables) || !obj.variables.length)) {
      return tag + " variables 必须为非空数组";
    }
    const tgt = obj.target || obj.targets;
    if (!tgt || typeof tgt !== "object") return tag + " 缺少 target 对象";
    const keys = [
      "bs", "rcH", "cg", "tlltd", "rollGrad", "jackingHeave", "antiPct", "brakeBalance",
      "bump_steer_deg_25", "rc_h_mm", "camber_gain_deg_25",
      "tlltd_pct", "roll_grad_deg_per_g", "jacking_heave_mm", "anti_pct", "brake_balance_target"
    ];
    const hasGoal = keys.some(k => isNum(tgt[k]));
    if (!hasGoal) return tag + " target 至少需要一个数值目标 (bs / rcH / cg / tlltd / rollGrad / brakeBalance 等)";
    return null;
  }

  function validate(proposal, analysis) {
    const errors = [], accepted = [], rejected = [];
    if (!proposal || typeof proposal !== "object") {
      return { ok: false, errors: ["proposal 不是对象"], accepted, rejected };
    }
    if (proposal.schema !== SCHEMA) errors.push("schema 必须为 " + SCHEMA + "（实际：" + proposal.schema + "）");
    const hash = analysis && analysis.hash;
    if (!hash) errors.push("缺少当前分析包 hash（请先跑一次全量分析）");
    else if (proposal.basedOn !== hash) {
      errors.push("basedOn 不匹配：方案基于 " + (proposal.basedOn || "(空)") + "，当前分析为 " + hash + "（请重新导出并让 AI 基于新数据出方案）");
    }
    const hasObjectives = Array.isArray(proposal.objectives) && proposal.objectives.length > 0;
    const changes = (proposal.changes === undefined && hasObjectives) ? [] : proposal.changes;
    if (!Array.isArray(changes)) {
      errors.push("changes 必须是数组（无改动请给空数组）");
      return { ok: false, errors, accepted, rejected };
    }
    const editable = (analysis && analysis.editable) || [];
    const bounds = (analysis && analysis.bounds) || {};
    const S = _S();

    if (proposal.objectives !== undefined) {
      if (!Array.isArray(proposal.objectives)) {
        errors.push("objectives 必须是数组");
      } else {
        if (proposal.objectives.length > 0 && !matchWhitelist("hardpoints.front.LBJ.z", editable)) {
          errors.push("objectives 需 hardpoints.* 在白名单内");
        }
        proposal.objectives.forEach((obj, idx) => {
          const err = _isObjectiveValid(obj, idx);
          if (err) errors.push(err);
        });
      }
    }

    changes.forEach((c, i) => {
      const tag = "changes[" + i + "]";
      const row = { index: i, path: c && c.path, value: c && c.value, unit: c && c.unit,
                    reason: c && c.reason, expected: c && c.expected };
      if (!c || typeof c !== "object") { rejected.push(Object.assign(row, { error: tag + " 非对象" })); return; }
      if (typeof c.path !== "string" || !c.path) { rejected.push(Object.assign(row, { error: tag + " 缺 path" })); return; }
      if (/tireTier|powerTier/i.test(c.path)) {
        rejected.push(Object.assign(row, { error: tag + " 档位不可由 AI 修改（" + c.path + "）" }));
        return;
      }
      const isHeaveBool = /^heave3rd\.(front|rear)\.enabled$/.test(c.path);
      const isDiffType = c.path === "differential.type" || /^differential\.(front|rear)\.type$/.test(c.path);
      if (isHeaveBool) {
        if (typeof c.value !== "boolean") {
          rejected.push(Object.assign(row, { error: tag + " value 必须是布尔值" }));
          return;
        }
      } else if (isDiffType) {
        if (typeof c.value !== "string" || ["open", "lsd", "locked"].indexOf(c.value) < 0) {
          rejected.push(Object.assign(row, { error: tag + " differential.type 必须为 open / lsd / locked" }));
          return;
        }
      } else if (!isNum(c.value)) {
        rejected.push(Object.assign(row, { error: tag + " value 必须是有限数值" }));
        return;
      }
      if (!matchWhitelist(c.path, editable)) {
        rejected.push(Object.assign(row, { error: tag + " 不在白名单（" + c.path + "）" }));
        return;
      }
      if (isHeaveBool && c.value === true) {
        const ax = c.path.split(".")[1];
        const arch = (S && S[ax] && S[ax].arch) || (analysis && analysis.setup && analysis.setup.arch && analysis.setup.arch[ax]);
        if (arch === "direct") {
          rejected.push(Object.assign(row, { error: tag + " direct 直推架构禁止启用第 3 元件（" + c.path + "）" }));
          return;
        }
      }
      if (!isHeaveBool && !isDiffType) {
        const bd = boundFor(c.path, bounds);
        if (bd && (c.value < bd[0] || c.value > bd[1])) {
          rejected.push(Object.assign(row, { error: tag + " 越界：" + c.path + "=" + c.value + "，允许 [" + bd[0] + ", " + bd[1] + "]" }));
          return;
        }
      }
      accepted.push(row);
    });

    if (rejected.length) errors.push("有 " + rejected.length + " 条变更被拒绝（整份方案不会应用）");
    return { ok: errors.length === 0, errors: errors, accepted: accepted, rejected: rejected };
  }

  /* ── 4. 读写当前值（唯一真源映射） ──────────────────────────────── */
  /** 取路径所属轴：tire.pressures.<axle> 的轴在第 3 段，其余在第 2 段 */
  function _axleOf(seg) {
    if (seg[0] === "tire") return (seg[2] === "front" || seg[2] === "rear") ? seg[2] : null;
    return (seg[1] === "front" || seg[1] === "rear") ? seg[1] : null;
  }

  function _S() { return (typeof S !== "undefined" && S) ? S : null; }
  function _SIM() { return (typeof SIM !== "undefined" && SIM) ? SIM : null; }

  function _PT() { return (typeof POWERTRAIN !== "undefined" && POWERTRAIN) ? POWERTRAIN : null; }
  const AERO_KEYS = ["aeroF", "aeroBias", "geStallMm", "aeroRake0Mm", "aeroRakeClPer10mm",
                     "aeroCopRakePer10mm", "aeroCopHeavePer10mm", "aeroCdClGain"];
  const HEAVE_MAP = { enabled: "enabled", kSNmm: "kS", cBNsmm: "cB", cRNsmm: "cR", mr: "mr", gapMm: "gapMm" };

  /** 读取某 path 的当前值（供 diff / 复跑对比用）；不存在返回 undefined */
  function readPath(path) {
    const ps = _schema();
    if (ps) {
      return ps.readPath(path, { S: _S(), SIM: _SIM(), POWERTRAIN: _PT(), TIRE_LAB: typeof TIRE_LAB !== "undefined" ? TIRE_LAB : null });
    }
    const S = _S(), SIM = _SIM();
    if (!S) return undefined;
    const seg = String(path || "").split(".");
    const axle = _axleOf(seg);
    switch (seg[0]) {
      case "springs":
        if (!axle) return undefined;
        if (seg[2] === "kSNmm") return S[axle].kS;
        if (seg[2] === "cRNsmm") return S[axle].cR;
        return undefined;
      case "arb":
        if (!axle) return undefined;
        return (seg[2] === "dMm" && S[axle].arb) ? S[axle].arb.d : undefined;
      case "heave3rd":
        if (!axle || !S[axle] || !S[axle].heave3rd) return undefined;
        {
          const fk = HEAVE_MAP[seg[2]];
          return fk ? S[axle].heave3rd[fk] : undefined;
        }
      case "damperClicks":
        if (!SIM) return undefined;
        if (seg[1] === "compression") return SIM.clickC;
        if (seg[1] === "rebound") return SIM.clickR;
        return undefined;
      case "tire":
        if (seg[1] === "pressures" && axle) return S[axle].tire ? S[axle].tire.p : undefined;
        return undefined;
      case "brake":
        return seg[1] === "brkF" ? S.brkF : undefined;
      case "aeroMap":
        if (!S.qs || AERO_KEYS.indexOf(seg[1]) < 0) return undefined;
        return S.qs[seg[1]];
      case "differential":
        {
          const PT = _PT();
          if (!PT || !PT.spec || !PT.spec.diff) return undefined;
          const isAx = (seg[1] === "front" || seg[1] === "rear");
          const k = isAx ? seg[2] : seg[1];
          if (!isAx && k === "centerLockNm") return PT.spec.centerDiff ? PT.spec.centerDiff.lockNm : 0;
          const target = isAx ? (seg[1] === "front" ? (PT.spec.diffF || PT.spec.diff) : (PT.spec.diffR || PT.spec.diff)) : PT.spec.diff;
          if (k === "type") return target.type;
          if (k === "bias" || k === "biasRatio") return target.bias;
          if (k === "lockNm" || k === "preloadNm") return target.lockNm;
          return undefined;
        }
      case "mass":
        if (seg[1] === "mTotalKg") return S.mTotal;
        if (seg[1] === "mSprungKg") return S.mSprung;
        if (seg[1] === "hcgMm") return S.hcg;
        return undefined;
      case "hardpoints":
        if (!axle || !S[axle].hp) return undefined;
        {
          const key = seg[2], coord = seg[3];
          const d = { x: 0, y: 1, z: 2 }[coord];
          if (d === undefined || !Array.isArray(S[axle].hp[key])) return undefined;
          return S[axle].hp[key][d];
        }
      default:
        return undefined;
    }
  }

  /** 写入某 path；返回 {ok, error}。只做单点写入，原子性由 apply 的快照保证 */
  function writePath(path, value) {
    const ps = _schema();
    if (ps) {
      return ps.writePath(path, value, { S: _S(), SIM: _SIM(), POWERTRAIN: _PT(), TIRE_LAB: typeof TIRE_LAB !== "undefined" ? TIRE_LAB : null });
    }
    const S = _S(), SIM = _SIM();
    if (!S) return { ok: false, error: "S 未初始化" };
    const seg = String(path || "").split(".");
    const axle = _axleOf(seg);
    const needAxle = () => (axle && S[axle]) ? true : false;
    switch (seg[0]) {
      case "springs":
        if (!needAxle()) return { ok: false, error: "轴不存在：" + path };
        if (seg[2] === "kSNmm") { S[axle].kS = value; return { ok: true }; }
        if (seg[2] === "cRNsmm") { S[axle].cR = value; return { ok: true }; }
        return { ok: false, error: "未知弹簧字段：" + path };
      case "arb":
        if (!needAxle() || !S[axle].arb) return { ok: false, error: "ARB 不存在：" + path };
        if (seg[2] === "dMm") { S[axle].arb.d = value; return { ok: true }; }
        return { ok: false, error: "未知 ARB 字段：" + path };
      case "heave3rd":
        if (!needAxle() || !S[axle].heave3rd) return { ok: false, error: "第 3 元件不存在：" + path };
        {
          const fk = HEAVE_MAP[seg[2]];
          if (!fk) return { ok: false, error: "未知 heave3rd 字段：" + path };
          if (fk === "enabled") {
            if (typeof value !== "boolean") return { ok: false, error: "enabled 必须为布尔值：" + path };
            if (value === true && S[axle].arch === "direct") {
              return { ok: false, error: "direct 直推架构禁止启用 heave3rd：" + path };
            }
            S[axle].heave3rd.enabled = value;
            return { ok: true };
          }
          S[axle].heave3rd[fk] = value;
          return { ok: true };
        }
      case "damperClicks":
        if (!SIM) return { ok: false, error: "SIM 未初始化" };
        if (seg[1] === "compression") { SIM.clickC = value; return { ok: true }; }
        if (seg[1] === "rebound") { SIM.clickR = value; return { ok: true }; }
        return { ok: false, error: "未知减振器字段：" + path };
      case "tire":
        if (seg[1] !== "pressures" || !needAxle()) return { ok: false, error: "未知胎压字段：" + path };
        /* 走轮胎工坊正统入口：改分轴压力后重算 kT / LS 覆盖层 */
        if (typeof TIRE_LAB !== "undefined" && TIRE_LAB && typeof TIRE_LAB.captureFromPreset === "function"
            && typeof TIRE_LAB.applyToState === "function") {
          try {
            const cfg = TIRE_LAB.captureFromPreset();
            cfg[axle].p = value;
            TIRE_LAB.applyToState(cfg);
            return { ok: true };
          } catch (e) { return { ok: false, error: "轮胎工坊应用失败：" + e.message }; }
        }
        if (!S[axle].tire) return { ok: false, error: "轮胎字段不存在：" + path };
        S[axle].tire.p = value;
        return { ok: true };
      case "brake":
        if (seg[1] !== "brkF") return { ok: false, error: "未知制动字段：" + path };
        S.brkF = value;
        return { ok: true };
      case "aeroMap":
        if (!S.qs || AERO_KEYS.indexOf(seg[1]) < 0) return { ok: false, error: "未知气动字段：" + path };
        S.qs[seg[1]] = value;
        return { ok: true };
      case "differential":
        {
          const PT = _PT();
          if (!PT || !PT.spec || !PT.spec.diff) return { ok: false, error: "POWERTRAIN.spec 未初始化：" + path };
          const isAx = (seg[1] === "front" || seg[1] === "rear");
          const k = isAx ? seg[2] : seg[1];
          if (!isAx && k === "centerLockNm") {
            if (!PT.spec.centerDiff) PT.spec.centerDiff = { lockNm: value, slipRefRadS: 8 };
            else PT.spec.centerDiff.lockNm = value;
            if (typeof PT.resetState === "function") PT.resetState();
            return { ok: true };
          }
          let target = PT.spec.diff;
          if (isAx) {
            const dk = seg[1] === "front" ? "diffF" : "diffR";
            if (!PT.spec[dk]) PT.spec[dk] = clone(PT.spec.diff);
            target = PT.spec[dk];
          }
          if (k === "type") {
            if (["open", "lsd", "locked"].indexOf(value) < 0) return { ok: false, error: "非法差速器类型：" + value };
            target.type = value;
          } else if (k === "bias" || k === "biasRatio") {
            target.bias = value;
          } else if (k === "lockNm" || k === "preloadNm") {
            target.lockNm = value;
          } else {
            return { ok: false, error: "未知差速器字段：" + path };
          }
          if (typeof PT.resetState === "function") PT.resetState();
          return { ok: true };
        }
      case "mass":
        if (seg[1] === "mTotalKg") { S.mTotal = value; return { ok: true }; }
        if (seg[1] === "mSprungKg") { S.mSprung = value; return { ok: true }; }
        if (seg[1] === "hcgMm") { S.hcg = value; return { ok: true }; }
        return { ok: false, error: "未知质量字段：" + path };
      case "hardpoints":
        if (!needAxle() || !S[axle].hp) return { ok: false, error: "硬点不存在：" + path };
        {
          const key = seg[2], coord = seg[3];
          const d = { x: 0, y: 1, z: 2 }[coord];
          if (d === undefined || !Array.isArray(S[axle].hp[key])) return { ok: false, error: "未知硬点：" + path };
          S[axle].hp[key][d] = value;
          return { ok: true };
        }
      default:
        return { ok: false, error: "未知参数前缀：" + path };
    }
  }

  /* ── 5. diff（旧值 → 新值） ─────────────────────────────────────── */
  function diff(proposal, analysis) {
    const changes = (proposal && Array.isArray(proposal.changes)) ? proposal.changes : [];
    return changes.map((c, i) => {
      const from = readPath(c.path);
      return {
        index: i, path: c.path, unit: c.unit || "",
        from: (from === undefined ? null : from),
        to: c.value,
        delta: (isNum(from) && isNum(c.value)) ? +(c.value - from).toFixed(4) : null,
        reason: c.reason || "",
        expected: c.expected || null,
        hasCurrent: from !== undefined
      };
    });
  }

  /* ── 6. 快照 / 应用 / 回滚 ──────────────────────────────────────── */
  function snapshot() {
    const S = _S(), SIM = _SIM(), PT = _PT();
    const TL = (typeof TIRE_LAB !== "undefined" && TIRE_LAB) ? TIRE_LAB : null;
    return {
      S: S ? clone(S) : null,
      SIM: SIM ? {
        clickC: SIM.clickC, clickR: SIM.clickR,
        userTire: clone(SIM.userTire),
        userTireF: SIM.userTireF ? clone(SIM.userTireF) : null,
        userTireR: SIM.userTireR ? clone(SIM.userTireR) : null
      } : null,
      TIRE_ACTIVE: (TL && TL.active) ? clone(TL.active) : null,
      PT_DIFF: (PT && PT.spec) ? {
        diff: clone(PT.spec.diff),
        diffF: clone(PT.spec.diffF),
        diffR: clone(PT.spec.diffR),
        centerDiff: clone(PT.spec.centerDiff)
      } : null
    };
  }

  function restore(snap, opts) {
    const o = opts || {};
    const S = _S(), SIM = _SIM(), PT = _PT();
    const TL = (typeof TIRE_LAB !== "undefined" && TIRE_LAB) ? TIRE_LAB : null;
    if (!snap) return false;
    const cs = (typeof CONFIG_STORE !== "undefined" && CONFIG_STORE) ? CONFIG_STORE : null;
    if (cs) cs.suspend();
    try {
      if (snap.S && S) {
        Object.keys(snap.S).forEach(k => { S[k] = snap.S[k]; });
        /* 删除快照中不存在的键（深拷贝语义） */
        Object.keys(S).forEach(k => { if (!(k in snap.S)) delete S[k]; });
      }
      if (snap.SIM && SIM) {
        if ("clickC" in snap.SIM) SIM.clickC = snap.SIM.clickC;
        if ("clickR" in snap.SIM) SIM.clickR = snap.SIM.clickR;
        if ("userTire" in snap.SIM) SIM.userTire = snap.SIM.userTire;
        if ("userTireF" in snap.SIM) SIM.userTireF = snap.SIM.userTireF;
        if ("userTireR" in snap.SIM) SIM.userTireR = snap.SIM.userTireR;
      }
      if ("TIRE_ACTIVE" in snap && TL) {
        TL.active = snap.TIRE_ACTIVE ? clone(snap.TIRE_ACTIVE) : null;
        if (typeof TL.persistActive === "function") TL.persistActive();
      }
      if (snap.PT_DIFF && PT && PT.spec) {
        PT.spec.diff = clone(snap.PT_DIFF.diff);
        PT.spec.diffF = clone(snap.PT_DIFF.diffF);
        PT.spec.diffR = clone(snap.PT_DIFF.diffR);
        PT.spec.centerDiff = clone(snap.PT_DIFF.centerDiff);
        if (typeof PT.resetState === "function") PT.resetState();
      }
      _rebuild();
    } catch (e) {
      if (cs) cs.resume();
      return false;
    }
    if (cs) {
      cs.resume();
      if (o.recordHistory !== false && !cs.isSuspended()) {
        cs.record(o.historyLabel || "恢复快照", null, { source: o.historySource || "restore" });
      }
    }
    return true;
  }

  function _rebuild() {
    if (typeof rebuild === "function") { try { rebuild(); } catch (e) { /* noop */ } }
  }

  /** 原子应用：先快照 → 逐条写 → 任一条失败则整体回滚 */
  function apply(changes) {
    const list = Array.isArray(changes) ? changes : ((changes && changes.changes) || []);
    const snap = snapshot();
    const applied = [];
    const cs = (typeof CONFIG_STORE !== "undefined" && CONFIG_STORE) ? CONFIG_STORE : null;
    if (cs) cs.suspend();
    try {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const r = writePath(c && c.path, c && c.value);
        if (!r.ok) {
          restore(snap);
          return { ok: false, error: "应用失败（已回滚）：" + (r.error || (c && c.path)), applied: [], snapshot: snap };
        }
        applied.push({ path: c.path, value: c.value });
      }
      _rebuild();
    } finally {
      if (cs) cs.resume();
    }
    if (cs && !cs.isSuspended()) {
      cs.record("AI 调校应用 (" + applied.length + " 项)", null, { source: "ai" });
    }
    if (typeof SETUPS !== "undefined" && SETUPS && typeof SETUPS.saveDraft === "function" &&
        SETUPS.isAutoDraftEnabled && SETUPS.isAutoDraftEnabled()) {
      SETUPS.saveDraft("ai_apply", (typeof _S === "function" && _S()) ? _S().vehicleType : "formula");
    }
    return { ok: true, error: null, applied: applied, snapshot: snap };
  }

  /* ── 7. 关键指标抽取 + 前后对比 ─────────────────────────────────── */
  function keyMetrics(rep) {
    rep = rep || {};
    const g = (o, f) => { try { return isNum(o) ? o : (typeof f === "function" ? f() : null); } catch (e) { return null; } };
    const kc = rep.staticKC || {}, ride = rep.ride || {}, lat = rep.lateral || {},
          lon = rep.longitudinal || {}, cap = rep.capability || {}, fsae = rep.fsae || {};
    /* 21 项 KPI 里的连续量（评分被量化成 30/62/90，闭环对比需要更细的判据） */
    const kpi = k => {
      const it = (kc.kpis || []).find(x => x && x.key === k);
      return it && isNum(it.value) ? it.value : null;
    };
    return {
      overallScore: g(kc.overallScore),
      kpiBad: (kc.counts && isNum(kc.counts.bad)) ? kc.counts.bad : null,
      dampingRatioF: kpi("dampingRatioF"),
      rideFreqF: kpi("rideFreqF"),
      rollStiffPct: kpi("rollStiffnessPct"),
      t63Ms: ride.step && isNum(ride.step.t63Ms) ? ride.step.t63Ms : null,
      ridePeakHz: (ride.sweep && isNum(ride.sweep.peakFreqHz)) ? ride.sweep.peakFreqHz : null,
      rollGradDegPerG: g(lat.rollGradientDegPerG),
      yawRiseMs: (lat.steerStep && isNum(lat.steerStep.riseTimeMs)) ? lat.steerStep.riseTimeMs : null,
      brakeStopM: (lon.brake100kmh && isNum(lon.brake100kmh.stopDistM)) ? lon.brake100kmh.stopDistM : null,
      accel75mSec: (lon.accel75m && isNum(lon.accel75m.timeSec)) ? lon.accel75m.timeSec : null,
      ayMaxG: g(cap.ayMaxG),
      fsaeTotal: g(fsae.total275)
    };
  }

  const METRIC_META = {
    overallScore: { label: "综合评价分", better: "up", unit: "" },
    kpiBad: { label: "红灯 KPI 数", better: "down", unit: "项" },
    dampingRatioF: { label: "前阻尼比", better: "none", unit: "-" },
    rideFreqF: { label: "前 ride 频率", better: "none", unit: "Hz" },
    rollStiffPct: { label: "前轴侧倾刚度占比", better: "none", unit: "%" },
    t63Ms: { label: "阶跃 T63", better: "down", unit: "ms" },
    ridePeakHz: { label: "共振峰频率", better: "none", unit: "Hz" },
    rollGradDegPerG: { label: "侧倾梯度", better: "down", unit: "deg/g" },
    yawRiseMs: { label: "横摆上升时间", better: "down", unit: "ms" },
    brakeStopM: { label: "100→0 制动距离", better: "down", unit: "m" },
    accel75mSec: { label: "75m 加速用时", better: "down", unit: "s" },
    ayMaxG: { label: "最大侧向 g", better: "up", unit: "g" },
    fsaeTotal: { label: "FSAE 动态总分", better: "up", unit: "/275" }
  };

  function compare(before, after) {
    const a = keyMetrics(before), b = keyMetrics(after);
    const rows = Object.keys(METRIC_META).map(k => {
      const meta = METRIC_META[k];
      const from = a[k], to = b[k];
      let delta = (isNum(from) && isNum(to)) ? +(to - from).toFixed(3) : null;
      let verdict = "—";
      if (delta != null) {
        if (meta.better === "none") verdict = Math.abs(delta) < 1e-9 ? "持平" : "变化";
        else if (meta.better === "up") verdict = delta > 0.0005 ? "↑ 改善" : (delta < -0.0005 ? "↓ 变差" : "持平");
        else verdict = delta < -0.0005 ? "↓ 改善" : (delta > 0.0005 ? "↑ 变差" : "持平");
      }
      return { key: k, label: meta.label, unit: meta.unit, from: from, to: to, delta: delta, verdict: verdict };
    });
    const improved = rows.filter(r => r.verdict.indexOf("改善") >= 0).length;
    const worsened = rows.filter(r => r.verdict.indexOf("变差") >= 0).length;
    return { rows: rows, improved: improved, worsened: worsened,
             verdict: (improved > worsened) ? "overall-better" : (worsened > improved ? "overall-worse" : "neutral") };
  }

  /* ── 8. 历史（localStorage，可回滚） ────────────────────────────── */
  function historyList() {
    try {
      const raw = storage().getItem(HISTORY_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function historyPush(rec) {
    const arr = historyList();
    arr.unshift(rec);
    while (arr.length > HISTORY_MAX) arr.pop();
    try { storage().setItem(HISTORY_KEY, JSON.stringify(arr)); return true; } catch (e) { return false; }
  }

  function historyClear() {
    try { storage().removeItem(HISTORY_KEY); return true; } catch (e) { return false; }
  }

  function _normalizeTarget(obj) {
    const tgt = (obj && (obj.target || obj.targets)) || {};
    return {
      bs: isNum(tgt.bs) ? tgt.bs : (isNum(tgt.bump_steer_deg_25) ? tgt.bump_steer_deg_25 : 0),
      rcH: isNum(tgt.rcH) ? tgt.rcH : (isNum(tgt.rc_h_mm) ? tgt.rc_h_mm : undefined),
      cg: isNum(tgt.cg) ? tgt.cg : (isNum(tgt.camber_gain_deg_25) ? tgt.camber_gain_deg_25 : undefined),
      tlltd: isNum(tgt.tlltd) ? tgt.tlltd : (isNum(tgt.tlltd_pct) ? tgt.tlltd_pct : undefined),
      rollGrad: isNum(tgt.rollGrad) ? tgt.rollGrad : (isNum(tgt.roll_grad_deg_per_g) ? tgt.roll_grad_deg_per_g : undefined),
      jackingHeave: isNum(tgt.jackingHeave) ? tgt.jackingHeave : (isNum(tgt.jacking_heave_mm) ? tgt.jacking_heave_mm : undefined),
      antiPct: isNum(tgt.antiPct) ? tgt.antiPct : (isNum(tgt.anti_pct) ? tgt.anti_pct : undefined),
      brakeBalance: isNum(tgt.brakeBalance) ? tgt.brakeBalance : (isNum(tgt.brake_balance_target) ? tgt.brake_balance_target : undefined)
    };
  }

  const CHASSIS_VAR_TO_PATH = (_schema() && _schema().getAiPolicy().chassisVarToPath) || {
    k_s_front: { path: "springs.front.kSNmm", unit: "N/mm" },
    k_s_rear: { path: "springs.rear.kSNmm", unit: "N/mm" },
    arb_d_front: { path: "arb.front.dMm", unit: "mm" },
    arb_d_rear: { path: "arb.rear.dMm", unit: "mm" },
    third_k_front: { path: "heave3rd.front.kSNmm", unit: "N/mm" },
    third_k_rear: { path: "heave3rd.rear.kSNmm", unit: "N/mm" },
    brk_f: { path: "brake.brkF", unit: "-" }
  };

  function _collectHpDiff(snapS, curS, axis, reason) {
    const out = [];
    if (!snapS || !curS || !snapS[axis] || !curS[axis] || !snapS[axis].hp || !curS[axis].hp) return out;
    const base = snapS[axis].hp, now = curS[axis].hp;
    const coords = ["x", "y", "z"];
    Object.keys(base).forEach(k => {
      if (!Array.isArray(base[k]) || !Array.isArray(now[k])) return;
      for (let i = 0; i < 3; i++) {
        if (Math.abs((now[k][i] || 0) - (base[k][i] || 0)) > 1e-4) {
          out.push({ path: "hardpoints." + axis + "." + k + "." + coords[i],
                     value: +Number(now[k][i]).toFixed(3), unit: "mm", reason: reason || ("目标寻优(" + axis + ")") });
        }
      }
    });
    return out;
  }

  function _mergeObjectiveChanges(explicitChanges, generated) {
    const byPath = new Map();
    generated.forEach(c => byPath.set(c.path, c));
    (explicitChanges || []).forEach(c => { if (c && c.path) byPath.set(c.path, c); });
    return Array.from(byPath.values());
  }

  /** 将 objectives（{axis, boundMm, target:{bs,rcH,cg}}）同步转译为硬点 changes */
  function resolveObjectives(proposal, opts) {
    const o = opts || {};
    if (!proposal || !Array.isArray(proposal.objectives) || !proposal.objectives.length) {
      return { ok: true, proposal: clone(proposal), results: [], changesGenerated: [] };
    }
    const S = _S();
    const optFn = o.optimize || (typeof OPTIMIZER !== "undefined" && OPTIMIZER && typeof OPTIMIZER.optimize === "function" ? OPTIMIZER.optimize : null);
    if (!S || !optFn) return { ok: false, error: "OPTIMIZER 未加载或 S 未初始化" };
    const snap = snapshot();
    const generated = [], results = [];
    try {
      for (let i = 0; i < proposal.objectives.length; i++) {
        const obj = proposal.objectives[i];
        const err = _isObjectiveValid(obj, i);
        if (err) return { ok: false, error: err };
        const axis = obj.axis || "front";
        const boundMm = obj.boundMm != null ? Number(obj.boundMm) : 15;
        const tgt = _normalizeTarget(obj);
        const beforeSnap = clone(S);
        const res = optFn({ axis: axis, boundMm: boundMm, target: tgt, dofs: obj.dofs });
        if (!res || !res.ok) {
          return { ok: false, error: "目标反求失败(" + axis + "): " + ((res && res.reason) || "几何不可达") };
        }
        results.push(res);
        _collectHpDiff(beforeSnap, S, axis, obj.reason).forEach(ch => generated.push(ch));
      }
    } finally {
      restore(snap);
    }
    const merged = clone(proposal);
    merged.changes = _mergeObjectiveChanges(proposal.changes, generated);
    return { ok: true, proposal: merged, results: results, changesGenerated: generated };
  }

  /** 异步目标反求：若后端引擎已连接且允许，则优先调用 /api/v3/chassis/optimize，否则降级本地 OPTIMIZER */
  async function resolveObjectivesAsync(proposal, opts) {
    const o = opts || {};
    if (!proposal || !Array.isArray(proposal.objectives) || !proposal.objectives.length) {
      return { ok: true, proposal: clone(proposal), results: [], changesGenerated: [] };
    }
    const useEngine = o.useBackend !== false && typeof ENG !== "undefined" && ENG && ENG.ok && typeof engineOptimize === "function";
    if (!useEngine) return resolveObjectives(proposal, opts);
    const S = _S();
    if (!S) return { ok: false, error: "S 未初始化" };
    const generated = [], results = [];
    for (let i = 0; i < proposal.objectives.length; i++) {
      const obj = proposal.objectives[i];
      const err = _isObjectiveValid(obj, i);
      if (err) return { ok: false, error: err };
      const axis = obj.axis || "front";
      const tgt = _normalizeTarget(obj);
      const res = await engineOptimize({
        axis: axis,
        boundMm: obj.boundMm != null ? Number(obj.boundMm) : 15,
        variables: Array.isArray(obj.variables) ? obj.variables : undefined,
        bounds: obj.bounds || undefined,
        weights: obj.weights || undefined,
        includeVehicle: true,
        targets: {
          bump_steer_deg_25: tgt.bs,
          rc_h_mm: tgt.rcH,
          camber_gain_deg_25: tgt.cg,
          tlltd_pct: tgt.tlltd,
          roll_grad_deg_per_g: tgt.rollGrad,
          jacking_heave_mm: tgt.jackingHeave,
          anti_pct: tgt.antiPct,
          brake_balance_target: tgt.brakeBalance
        }
      });
      if (!res || res.status !== "VALID" || !res.best_points) {
        return { ok: false, error: "后端目标寻优失败(" + axis + "): " + ((res && res.warnings && res.warnings.join("; ")) || "status!=VALID") };
      }
      results.push(res);
      const baseHp = (S[axis] && S[axis].hp) || {};
      const coords = ["x", "y", "z"];
      Object.keys(res.best_points).forEach(k => {
        if (!Array.isArray(baseHp[k]) || !Array.isArray(res.best_points[k])) return;
        for (let ci = 0; ci < 3; ci++) {
          if (Math.abs(res.best_points[k][ci] - baseHp[k][ci]) > 1e-4) {
            generated.push({ path: "hardpoints." + axis + "." + k + "." + coords[ci],
                             value: +Number(res.best_points[k][ci]).toFixed(3), unit: "mm",
                             reason: obj.reason || ("后端全局寻优(" + axis + ")") });
          }
        }
      });
      if (res.best_chassis && typeof res.best_chassis === "object") {
        Object.keys(res.best_chassis).forEach(cv => {
          const mapInfo = CHASSIS_VAR_TO_PATH[cv];
          const val = res.best_chassis[cv];
          if (!mapInfo || !isNum(val)) return;
          const cur = readPath(mapInfo.path);
          if (!isNum(cur) || Math.abs(val - cur) > 1e-4) {
            generated.push({ path: mapInfo.path, value: +Number(val).toFixed(4), unit: mapInfo.unit,
                             reason: obj.reason || ("后端底盘耦合寻优(" + cv + ")") });
          }
        });
      }
    }
    const merged = clone(proposal);
    merged.changes = _mergeObjectiveChanges(proposal.changes, generated);
    return { ok: true, proposal: merged, results: results, changesGenerated: generated };
  }

  /* ── 9. 一轮闭环：应用 → 复跑 → 对比 → 存档 ─────────────────────── */
  /**
   * @param {object} proposal  已通过 validate 的 PROPOSAL_V1
   * @param {object} analysis  当前 ANALYSIS_V2（含 hash / editable / bounds）
   * @param {object} opts      { runOpts, onProgress, runAll, optimize, useBackend }
   * @returns {Promise<{ok, before, after, compare, historyRecord, error}>}
   */
  async function runRound(proposal, analysis, opts) {
    const o = opts || {};
    const v0 = validate(proposal, analysis);
    if (!v0.ok) return { ok: false, error: v0.errors.join("；"), validation: v0 };

    let workingProposal = proposal;
    if (Array.isArray(proposal.objectives) && proposal.objectives.length > 0) {
      const rObj = (o.useBackend && typeof ENG !== "undefined" && ENG && ENG.ok && typeof engineOptimize === "function")
        ? await resolveObjectivesAsync(proposal, o)
        : resolveObjectives(proposal, o);
      if (!rObj.ok) return { ok: false, error: rObj.error, validation: v0 };
      workingProposal = rObj.proposal;
    }

    const v = validate(workingProposal, analysis);
    if (!v.ok) return { ok: false, error: v.errors.join("；"), validation: v };

    const runAll = o.runAll || (typeof FULL_REPORT !== "undefined" && FULL_REPORT && FULL_REPORT.runAll);
    const before = (typeof FULL_REPORT !== "undefined" && FULL_REPORT && FULL_REPORT.getLastReport)
      ? FULL_REPORT.getLastReport() : null;

    /* ⚠ from 必须在 apply 之前读，否则记录会变成 from==to（实测踩过） */
    const beforeValues = v.accepted.map(x => ({ path: x.path, from: readPath(x.path), to: x.value }));

    const ap = apply(v.accepted);
    if (!ap.ok) return { ok: false, error: ap.error, apply: ap };

    let after = null;
    try {
      if (typeof runAll === "function") {
        after = await runAll(Object.assign({ includeFsae: true, includeProving: true }, o.runOpts || {}));
      }
    } catch (e) {
      restore(ap.snapshot, { recordHistory: false });
      return { ok: false, error: "复跑失败（已回滚到应用前状态）：" + (e && e.message), apply: ap };
    }

    const cmp = compare(before, after);
    const rec = {
      ts: new Date().toISOString(),
      snapshot: ap.snapshot,
      basedOn: analysis && analysis.hash,
      iteration: historyList().length + 1,
      changes: beforeValues,
      rationale: proposal.rationale || "",
      compare: cmp,
      afterHash: (typeof REPORT_PACKAGE !== "undefined" && REPORT_PACKAGE && REPORT_PACKAGE.hash)
        ? REPORT_PACKAGE.hash(REPORT_PACKAGE.toAnalysis(after || {})) : null
    };
    historyPush(rec);
    return { ok: true, before: before, after: after, compare: cmp, historyRecord: rec, apply: ap, validation: v };
  }

  /* ── 10. 预览表（DOM-free HTML 字符串） ─────────────────────────── */
  function previewHTML(proposal, analysis) {
    const v = validate(proposal, analysis);
    const d = diff(proposal, analysis);
    const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const rows = d.map(x => '<tr><td>' + esc(x.path) + '</td><td>' + (x.from == null ? "—" : esc(x.from)) +
      '</td><td>' + esc(x.to) + '</td><td>' + (x.delta == null ? "—" : (x.delta > 0 ? "+" : "") + x.delta) +
      '</td><td>' + esc(x.reason) + '</td></tr>').join("");
    const errs = v.errors.map(e => '<div class="err">✖ ' + esc(e) + '</div>').join("");
    const rej = v.rejected.map(r => '<div class="err">✖ ' + esc(r.error) + '</div>').join("");
    return '<div class="ai-loop-preview">' + errs + rej +
      '<table><thead><tr><th>参数</th><th>当前</th><th>AI 建议</th><th>Δ</th><th>理由</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5">（无变更）</td></tr>') + '</tbody></table>' +
      '<div class="ai-loop-summary">' + (v.ok ? '✅ 校验通过：' + v.accepted.length + ' 条待应用'
        : '✖ 校验未通过（整份方案不会应用）') + '</div></div>';
  }

  const api = {
    SCHEMA: SCHEMA,
    parse: parse, validate: validate, diff: diff,
    readPath: readPath, writePath: writePath,
    snapshot: snapshot, restore: restore, apply: apply,
    keyMetrics: keyMetrics, compare: compare,
    historyList: historyList, historyPush: historyPush, historyClear: historyClear,
    resolveObjectives: resolveObjectives, resolveObjectivesAsync: resolveObjectivesAsync,
    runRound: runRound, previewHTML: previewHTML,
    matchWhitelist: matchWhitelist, boundFor: boundFor,
    _useStorage: (s) => { _storageOverride = s; }
  };
  global.AI_LOOP = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* ── 11. 浏览器工作态恢复与退出兜底存盘（仅在完整桌面 DOM 下激活，零污染无头沙箱） ── */
  (function _bootBrowserPersistence() {
    if (typeof document === "undefined" || !document.getElementById) return;
    if (!document.getElementById("topVehSelect") || !document.getElementById("perfTierBtn")) return;
    try {
      if (typeof SETUPS !== "undefined" && SETUPS && typeof SETUPS.restoreDraftIfPresent === "function") {
        const res = SETUPS.restoreDraftIfPresent();
        if (res && res.restored && typeof setKcStatus === "function") {
          const src = (res.draft && res.draft.source) || "draft";
          setKcStatus("已恢复上次调校工作态 (" + src + ")", (typeof C !== "undefined" && C.pathC) ? C.pathC : "#38bdf8");
        }
      }
    } catch (e) {
      if (typeof console !== "undefined" && console.warn) console.warn("Draft restore skipped:", e);
    }
    global.__LABSUS_BOOT_DONE = true;
    if (typeof global.addEventListener === "function") {
      global.addEventListener("beforeunload", function () {
        try {
          if (typeof SETUPS !== "undefined" && SETUPS &&
              SETUPS.isAutoDraftEnabled && SETUPS.isAutoDraftEnabled() &&
              ((SETUPS.hasDraft && SETUPS.hasDraft()) || (SETUPS.hasPin && SETUPS.hasPin()))) {
            SETUPS.saveDraft("beforeunload", (typeof _S === "function" && _S()) ? _S().vehicleType : "formula");
          }
        } catch (e) {}
      });
    }
  })();
})(typeof window !== "undefined" ? window : globalThis);
