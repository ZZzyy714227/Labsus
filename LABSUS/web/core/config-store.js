/**
 * LABSUS Phase A2 — Immutable Config History Store (Undo/Redo) & Structural Snapshot Diff.
 * Zero-build native ES Module shared across Browser UI, ES Modules, and Node tests.
 */
import { PARAM_SCHEMA } from "./param-schema.js";

function deepCloneJson(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function stableSortValue(v) {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(stableSortValue);
  const out = {};
  const keys = Object.keys(v).sort();
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const val = v[k];
    if (typeof val === "function" || val === undefined) continue;
    out[k] = stableSortValue(val);
  }
  return out;
}

function fnv1aHex(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function extractAxleSetup(ax) {
  if (!ax || typeof ax !== "object") return {};
  const keys = [
    "arch", "kS", "cB", "cR", "kT", "mS", "tieTrim", "steerMax",
    "antiDive", "antiSquat", "complianceSteer", "compSteerDegPerKN",
    "longCompliance", "longCompToeDegPerKN", "camberCompliance", "camberCompDegPerKN",
    "arb", "heave3rd", "tire", "hp", "bell", "rod"
  ];
  const out = {};
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (ax[k] !== undefined) out[k] = deepCloneJson(ax[k]);
  }
  return out;
}

function extractCanonicalState(src) {
  const s = (src && src._isSnapshot && src.S) ? src.S : (src && src.S ? src.S : (src || {}));
  const sim = (src && src._isSnapshot && src.SIM) ? src.SIM : (src && src.SIM ? src.SIM : {});
  const ptSpec = (src && src._isSnapshot && src.ptSpec) ? src.ptSpec : (src && src.ptSpec ? src.ptSpec : null);
  const meta = (src && src.meta) ? src.meta : null;

  const qs = {};
  if (s.qs && typeof s.qs === "object") {
    const qKeys = Object.keys(s.qs).sort();
    for (let i = 0; i < qKeys.length; i++) {
      const k = qKeys[i];
      if (typeof s.qs[k] !== "function" && s.qs[k] !== undefined) qs[k] = deepCloneJson(s.qs[k]);
    }
  }

  const pt = ptSpec ? {
    mode: ptSpec.mode,
    arch: ptSpec.arch,
    drive: ptSpec.drive,
    diff: ptSpec.diff ? deepCloneJson(ptSpec.diff) : null,
    diffF: ptSpec.diffF ? deepCloneJson(ptSpec.diffF) : null,
    diffR: ptSpec.diffR ? deepCloneJson(ptSpec.diffR) : null,
    centerDiff: ptSpec.centerDiff ? deepCloneJson(ptSpec.centerDiff) : null,
    motor: ptSpec.motor ? deepCloneJson(ptSpec.motor) : null,
    ice: ptSpec.ice ? deepCloneJson(ptSpec.ice) : null,
    gearbox: ptSpec.gearbox ? deepCloneJson(ptSpec.gearbox) : null,
    finalDrive: ptSpec.finalDrive,
    shiftMs: ptSpec.shiftMs
  } : null;

  return {
    S: {
      vehicleType: s.vehicleType || s.veh || "formula",
      launchMode: s.launchMode || "f1_clutch_launch",
      wb: s.wb,
      hcg: s.hcg,
      hs: s.hs,
      mTotal: s.mTotal,
      mSprung: s.mSprung,
      brkF: (typeof s.brkF === "number") ? s.brkF : 0.60,
      absEnabled: !!s.absEnabled,
      bsU: s.bsU,
      bsD: s.bsD,
      bs: s.bs,
      kBS: s.kBS,
      tireMuFromParams: s.tireMuFromParams,
      perfTiers: s.perfTiers ? deepCloneJson(s.perfTiers) : null,
      qs,
      front: extractAxleSetup(s.front),
      rear: extractAxleSetup(s.rear)
    },
    SIM: {
      clickC: sim.clickC != null ? sim.clickC : 5,
      clickR: sim.clickR != null ? sim.clickR : 7,
      damperTableOn: !!sim.damperTableOn,
      userTire: sim.userTire ? deepCloneJson(sim.userTire) : null,
      userTireF: sim.userTireF ? deepCloneJson(sim.userTireF) : null,
      userTireR: sim.userTireR ? deepCloneJson(sim.userTireR) : null,
      bushCalib: sim.bushCalib ? deepCloneJson(sim.bushCalib) : null
    },
    ptSpec: pt,
    tireActive: (meta && meta.tireActive) ? deepCloneJson(meta.tireActive) : (src && src.tireActive ? deepCloneJson(src.tireActive) : null)
  };
}

export function canonicalSignature(snapOrState) {
  return JSON.stringify(stableSortValue(extractCanonicalState(snapOrState)));
}

export function computeSnapshotHash(snapOrState) {
  return fnv1aHex(canonicalSignature(snapOrState));
}

/**
 * Compile an immutable setup snapshot from explicit sources or global LABSUS host objects.
 * Reuses global/runtime `compileVehicleSnapshot` when available so physics derived fields match 1:1.
 */
export function compileSetupSnapshot(srcS, srcSim, opts = {}) {
  if (srcS && srcS._isSnapshot && srcS.S) {
    const out = deepCloneJson(srcS);
    if (opts.tireActive !== undefined) {
      out.meta = Object.assign({}, out.meta || {}, { tireActive: deepCloneJson(opts.tireActive) });
    }
    return out;
  }

  const hostS = srcS || (typeof globalThis.S !== "undefined" ? globalThis.S : null);
  const hostSim = srcSim || (typeof globalThis.SIM !== "undefined" ? globalThis.SIM : {});
  const hostPt = opts.ptSpec !== undefined ? { spec: opts.ptSpec, state: opts.ptState }
    : (typeof globalThis.POWERTRAIN !== "undefined" && globalThis.POWERTRAIN ? globalThis.POWERTRAIN : null);
  const tireActive = opts.tireActive !== undefined ? opts.tireActive
    : ((typeof globalThis.TIRE_LAB !== "undefined" && globalThis.TIRE_LAB && globalThis.TIRE_LAB.active)
      ? globalThis.TIRE_LAB.active : null);

  const compileFn = typeof opts.compileSnapshot === "function" ? opts.compileSnapshot
    : (typeof globalThis.compileVehicleSnapshot === "function" ? globalThis.compileVehicleSnapshot : null);

  let snap = null;
  if (typeof compileFn === "function" && hostS) {
    snap = compileFn(hostS, hostSim, {
      ptSpec: hostPt && hostPt.spec ? hostPt.spec : null,
      ptState: hostPt && hostPt.state ? hostPt.state : null
    });
  } else {
    const baseS = hostS ? deepCloneJson(hostS) : {};
    if (baseS.veh && !baseS.vehicleType) baseS.vehicleType = baseS.veh;
    const baseSim = hostSim ? {
      clickC: hostSim.clickC,
      clickR: hostSim.clickR,
      damperTableOn: !!hostSim.damperTableOn,
      userTire: hostSim.userTire ? deepCloneJson(hostSim.userTire) : null,
      userTireF: hostSim.userTireF ? deepCloneJson(hostSim.userTireF) : null,
      userTireR: hostSim.userTireR ? deepCloneJson(hostSim.userTireR) : null,
      bushCalib: hostSim.bushCalib ? deepCloneJson(hostSim.bushCalib) : null,
      swF: hostSim.swF ? deepCloneJson(hostSim.swF) : null,
      swR: hostSim.swR ? deepCloneJson(hostSim.swR) : null,
      mrRefF: hostSim.mrRefF,
      mrRefR: hostSim.mrRefR
    } : {};
    snap = {
      _isSnapshot: true,
      schemaVersion: 1,
      S: baseS,
      SIM: baseSim,
      ptSpec: (hostPt && hostPt.spec) ? deepCloneJson(hostPt.spec) : null,
      ptState: (hostPt && hostPt.state) ? deepCloneJson(hostPt.state) : null
    };
  }

  if (opts.perfTiers && snap.S) snap.S.perfTiers = deepCloneJson(opts.perfTiers);
  else if (!snap.S.perfTiers && typeof globalThis.PERF_TIERS !== "undefined" && globalThis.PERF_TIERS) {
    snap.S.perfTiers = { tire: globalThis.PERF_TIERS.tire, power: globalThis.PERF_TIERS.power };
  }
  if (tireActive) {
    snap.meta = Object.assign({}, snap.meta || {}, { tireActive: deepCloneJson(tireActive) });
  }
  return snap;
}

const FIELD_META = {
  "S.vehicleType": { label: "车型平台", unit: "" },
  "S.wb": { label: "轴距", unit: "mm" },
  "S.hcg": { label: "质心高度", unit: "mm" },
  "S.hs": { label: "簧载质心高", unit: "mm" },
  "S.mTotal": { label: "整车质量", unit: "kg" },
  "S.mSprung": { label: "簧载总质量", unit: "kg" },
  "S.brkF": { label: "制动力前分配", unit: "-" },
  "S.absEnabled": { label: "ABS 开关", unit: "" },
  "S.bsU": { label: "上跳缓冲行程", unit: "mm" },
  "S.bsD": { label: "回弹缓冲行程", unit: "mm" },
  "S.qs.aeroF": { label: "参考下压力", unit: "N" },
  "S.qs.aeroBias": { label: "气动平衡前占比", unit: "-" },
  "S.qs.geStallMm": { label: "地效失速高度", unit: "mm" },
  "SIM.clickC": { label: "压缩阻尼档位", unit: "clk" },
  "SIM.clickR": { label: "复原阻尼档位", unit: "clk" },
  "SIM.damperTableOn": { label: "4Q 阻尼表", unit: "" },
  "ptSpec.mode": { label: "动力架构", unit: "" },
  "ptSpec.drive": { label: "驱动形式", unit: "" },
  "ptSpec.diff.type": { label: "差速器类型", unit: "" },
  "ptSpec.diff.bias": { label: "差速锁止率/TBR", unit: "" },
  "ptSpec.diff.lockNm": { label: "差速器预紧", unit: "Nm" },
  "ptSpec.centerDiff.lockNm": { label: "中差锁止", unit: "Nm" }
};

function describeField(path) {
  if (PARAM_SCHEMA && typeof PARAM_SCHEMA.diffMetaForPath === "function") {
    const schemaMeta = PARAM_SCHEMA.diffMetaForPath(path);
    if (schemaMeta) return schemaMeta;
  }
  if (FIELD_META[path]) return FIELD_META[path];
  const seg = path.split(".");
  if (seg[0] === "S" && (seg[1] === "front" || seg[1] === "rear")) {
    const axName = seg[1] === "front" ? "前" : "后";
    if (seg[2] === "hp" && seg.length >= 5) {
      const coord = ["x", "y", "z"][Number(seg[4])] || seg[4];
      return { path: `${axName}.${seg[3]}.${coord}`, label: `${axName}硬点 ${seg[3]}.${coord}`, unit: "mm" };
    }
    const axLabels = {
      kS: ["主弹簧刚度", "N/mm"],
      cB: ["压缩阻尼", "N·s/mm"],
      cR: ["复原阻尼", "N·s/mm"],
      kT: ["轮胎垂向刚度", "N/mm"],
      mS: ["角簧上质量", "kg"],
      tieTrim: ["前束微调", "mm"],
      arch: ["悬架架构", ""],
      "arb.d": ["稳定杆直径", "mm"],
      "arb.wall": ["稳定杆壁厚", "mm"],
      "heave3rd.enabled": ["第3元件启用", ""],
      "heave3rd.kS": ["第3元件刚度", "N/mm"],
      "heave3rd.mr": ["第3元件杠杆比", ""],
      "heave3rd.gapMm": ["第3元件间隙", "mm"],
      "tire.p": ["胎压", "kPa"]
    };
    const sub = seg.slice(2).join(".");
    if (axLabels[sub]) {
      const entry = axLabels[sub];
      const lbl = Array.isArray(entry) ? entry[0] : String(entry);
      const u = Array.isArray(entry) ? (entry[1] || "") : "";
      return { label: `${axName}${lbl}`, unit: u };
    }
  }
  return { label: path.replace(/^S\./, ""), unit: "" };
}

function collectObjectDiffs(prefix, a, b, out) {
  if (Object.is(a, b)) return;
  if (typeof a === "number" && typeof b === "number") {
    if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-6) return;
  }
  const isArrA = Array.isArray(a), isArrB = Array.isArray(b);
  const isObjA = a !== null && typeof a === "object" && !isArrA;
  const isObjB = b !== null && typeof b === "object" && !isArrB;

  if (isArrA && isArrB && a.length === b.length) {
    for (let i = 0; i < a.length; i++) {
      collectObjectDiffs(`${prefix}.${i}`, a[i], b[i], out);
    }
    return;
  }
  if (isObjA && isObjB) {
    const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).sort();
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      collectObjectDiffs(`${prefix}.${k}`, a[k], b[k], out);
    }
    return;
  }

  const meta = describeField(prefix);
  const num = (typeof a === "number" && Number.isFinite(a) && typeof b === "number" && Number.isFinite(b));
  let cleanPath = prefix.replace(/^S\./, "");
  cleanPath = cleanPath.replace(/\.hp\.([^.]+)\.([012])$/, (_, pt, idx) => `.hp.${pt}.${["x", "y", "z"][Number(idx)]}`);
  out.push({
    path: cleanPath,
    label: meta.label,
    unit: meta.unit || "",
    before: a === undefined ? null : a,
    after: b === undefined ? null : b,
    delta: num ? +(b - a).toFixed(4) : null
  });
}

/**
 * Compute structural parameter differences between two setup snapshots.
 */
export function diffSnapshots(snapA, snapB, opts = {}) {
  const ca = extractCanonicalState(snapA);
  const cb = extractCanonicalState(snapB);
  const hashA = computeSnapshotHash(snapA);
  const hashB = computeSnapshotHash(snapB);
  const changes = [];
  collectObjectDiffs("S", ca.S, cb.S, changes);
  collectObjectDiffs("SIM", ca.SIM, cb.SIM, changes);
  collectObjectDiffs("ptSpec", ca.ptSpec, cb.ptSpec, changes);
  if (ca.tireActive || cb.tireActive) {
    collectObjectDiffs("tireActive", ca.tireActive, cb.tireActive, changes);
  }
  const maxItems = opts.maxSummary || 3;
  return {
    equal: changes.length === 0,
    hashA,
    hashB,
    count: changes.length,
    changes,
    summary: summarizeSnapshotDiff(changes, maxItems)
  };
}

export function summarizeSnapshotDiff(changes, maxItems = 3) {
  if (!Array.isArray(changes) || !changes.length) return "配置完全一致";
  const fmtVal = (v) => {
    if (v === null || v === undefined) return "—";
    if (typeof v === "boolean") return v ? "开" : "关";
    if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(+v.toFixed(3));
    return String(v);
  };
  const parts = changes.slice(0, maxItems).map((c) => {
    const unit = c.unit ? " " + c.unit : "";
    return `${c.label} ${fmtVal(c.before)}→${fmtVal(c.after)}${unit}`;
  });
  if (changes.length > maxItems) parts.push(`等共 ${changes.length} 项`);
  return parts.join(" · ");
}

/**
 * Apply an immutable snapshot back onto mutable host globals (`S`, `SIM`, `POWERTRAIN`, etc.)
 * without mutating the source snapshot object.
 */
export function applySnapshotToHost(snap, host = {}) {
  if (!snap || typeof snap !== "object") return false;
  const srcS = snap.S || snap;
  if (!srcS || !srcS.front || !srcS.rear) return false;

  const targetS = host.S || (typeof globalThis.S !== "undefined" ? globalThis.S : null);
  const targetSim = host.SIM || (typeof globalThis.SIM !== "undefined" ? globalThis.SIM : null);
  const pt = host.POWERTRAIN || (typeof globalThis.POWERTRAIN !== "undefined" ? globalThis.POWERTRAIN : null);
  const tl = host.TIRE_LAB || (typeof globalThis.TIRE_LAB !== "undefined" ? globalThis.TIRE_LAB : null);
  const perfTiers = host.PERF_TIERS || (typeof globalThis.PERF_TIERS !== "undefined" ? globalThis.PERF_TIERS : null);
  const perfApi = host.PERF || (typeof globalThis.PERF !== "undefined" ? globalThis.PERF : null);
  const capApi = host.CAR_CAPABILITY || (typeof globalThis.CAR_CAPABILITY !== "undefined" ? globalThis.CAR_CAPABILITY : null);

  if (!targetS) return false;
  const prevVeh = targetS.vehicleType;
  const nextVeh = srcS.vehicleType || srcS.veh || targetS.vehicleType;

  const scalarKeys = [
    "vehicleType", "launchMode", "wb", "hcg", "hs", "mTotal", "mSprung",
    "brkF", "absEnabled", "bsU", "bsD", "bs", "kBS", "tireMuFromParams", "trMin", "trMax"
  ];
  for (let i = 0; i < scalarKeys.length; i++) {
    const k = scalarKeys[i];
    if (srcS[k] !== undefined) targetS[k] = srcS[k];
  }
  if (nextVeh) targetS.vehicleType = nextVeh;
  if (srcS.qs && typeof srcS.qs === "object") {
    targetS.qs = Object.assign({}, targetS.qs || {}, deepCloneJson(srcS.qs));
  }
  targetS.front = deepCloneJson(srcS.front);
  targetS.rear = deepCloneJson(srcS.rear);
  for (const ax of [targetS.front, targetS.rear]) {
    if (ax && !ax.heave3rd) ax.heave3rd = { enabled: false, kS: 120, cB: 6, cR: 8, mr: 0.85, gapMm: 0 };
    if (ax && ax.arch === "direct" && ax.heave3rd) ax.heave3rd.enabled = false;
  }
  if (typeof targetS.trMin === "number" && typeof targetS.trMax === "number") {
    const tr = typeof targetS.travel === "number" ? targetS.travel : 0;
    targetS.travel = Math.max(targetS.trMin, Math.min(targetS.trMax, tr));
  }

  const srcSim = snap.SIM || null;
  if (targetSim && srcSim) {
    targetSim.qsRes = null;
    if ("clickC" in srcSim) targetSim.clickC = srcSim.clickC;
    if ("clickR" in srcSim) targetSim.clickR = srcSim.clickR;
    if ("damperTableOn" in srcSim) targetSim.damperTableOn = !!srcSim.damperTableOn;
    if ("userTire" in srcSim) targetSim.userTire = srcSim.userTire ? deepCloneJson(srcSim.userTire) : null;
    if ("userTireF" in srcSim) targetSim.userTireF = srcSim.userTireF ? deepCloneJson(srcSim.userTireF) : null;
    if ("userTireR" in srcSim) targetSim.userTireR = srcSim.userTireR ? deepCloneJson(srcSim.userTireR) : null;
    if ("bushCalib" in srcSim) targetSim.bushCalib = srcSim.bushCalib ? deepCloneJson(srcSim.bushCalib) : null;
  }

  const tireActive = (snap.meta && snap.meta.tireActive !== undefined)
    ? snap.meta.tireActive : (snap.tireActive !== undefined ? snap.tireActive : undefined);
  if (tireActive !== undefined && tl) {
    tl.active = tireActive ? deepCloneJson(tireActive) : null;
    if (typeof tl.persistActive === "function") tl.persistActive();
  }

  if (snap.ptSpec && pt && pt.spec) {
    if (typeof pt.setSpec === "function") pt.setSpec(deepCloneJson(snap.ptSpec));
    else pt.spec = deepCloneJson(snap.ptSpec);
    if (typeof pt.resetState === "function") pt.resetState();
  }

  if (srcS.perfTiers && perfTiers) {
    if (srcS.perfTiers.tire !== undefined) perfTiers.tire = srcS.perfTiers.tire;
    if (srcS.perfTiers.power !== undefined) perfTiers.power = srcS.perfTiers.power;
    targetS.perfTiers = { tire: perfTiers.tire, power: perfTiers.power };
    if (perfApi && typeof perfApi.refreshUI === "function") perfApi.refreshUI();
  }

  if (capApi && typeof capApi.invalidate === "function") {
    try { capApi.invalidate(); } catch (e) {}
  }

  const rebuildFn = host.rebuild || (typeof globalThis.rebuild === "function" ? globalThis.rebuild : null);
  const refreshFn = host.refreshDerived || (typeof globalThis.refreshDerived === "function" ? globalThis.refreshDerived : null);
  if (rebuildFn) rebuildFn();
  else if (refreshFn) refreshFn(true);

  if (typeof document !== "undefined" && document.getElementById) {
    const sel = document.getElementById("topVehSelect");
    if (sel && targetS.vehicleType) sel.value = targetS.vehicleType;
    if (typeof document.querySelectorAll === "function") {
      document.querySelectorAll(".veh-btn-tab").forEach((b) => b.classList.toggle("on", b.dataset.veh === targetS.vehicleType));
    }
    const tbArch = document.getElementById("tbArch");
    if (tbArch && targetS[targetS.axis] && targetS[targetS.axis].arch) {
      tbArch.textContent = (targetS.axis === "front" ? "前悬架 " : "后悬架 ") + targetS[targetS.axis].arch.toUpperCase();
    }
  }

  const uiObj = host.UI || (typeof globalThis.UI !== "undefined" ? globalThis.UI : null);
  if (uiObj && Array.isArray(uiObj.sync)) {
    uiObj.sync.forEach((fn) => { try { fn(); } catch (e) {} });
  }
  if (typeof globalThis.CAR3D_GL !== "undefined" && globalThis.CAR3D_GL && typeof globalThis.CAR3D_GL.syncControlsUI === "function") {
    try { globalThis.CAR3D_GL.syncControlsUI(); } catch (e) {}
  }
  if (prevVeh !== nextVeh && typeof globalThis.VW !== "undefined" && typeof globalThis.sizeView === "function" && typeof globalThis.fitView === "function") {
    try { globalThis.VW.forEach((v) => { globalThis.sizeView(v); globalThis.fitView(v); }); } catch (e) {}
  }
  return true;
}

/**
 * Bounded Undo / Redo history stack over immutable setup snapshots.
 */
export class ConfigStore {
  constructor(opts = {}) {
    this.maxEntries = Math.max(2, opts.maxEntries || 40);
    this._captureFn = typeof opts.capture === "function" ? opts.capture : (() => compileSetupSnapshot());
    this._applyFn = typeof opts.apply === "function" ? opts.apply : ((snap) => applySnapshotToHost(snap));
    this._entries = [];
    this._index = -1;
    this._nextId = 1;
    this._applying = false;
    this._suspendDepth = 0;
    this._autoTimer = null;
    this._pendingLabel = null;
    this._pendingCoalesceKey = null;
    this._listeners = new Set();
  }

  isRestoring() { return this._applying; }
  isSuspended() { return this._applying || this._suspendDepth > 0; }

  suspend() { this._suspendDepth++; }
  resume() { if (this._suspendDepth > 0) this._suspendDepth--; }
  withSuspended(fn) {
    this.suspend();
    try { return fn(); } finally { this.resume(); }
  }

  subscribe(fn) {
    if (typeof fn !== "function") return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const st = this.getStatus();
    for (const fn of this._listeners) {
      try { fn(st); } catch (e) {}
    }
  }

  _clearPendingTimer() {
    if (this._autoTimer) {
      clearTimeout(this._autoTimer);
      this._autoTimer = null;
    }
    this._pendingLabel = null;
    this._pendingCoalesceKey = null;
  }

  flushPending() {
    if (!this._autoTimer) return null;
    const label = this._pendingLabel || "底盘调校";
    const key = this._pendingCoalesceKey;
    this._clearPendingTimer();
    return this.record(label, null, { coalesceKey: key });
  }

  /**
   * Record a new immutable checkpoint (or coalesce rapid slider edits).
   */
  record(label, explicitSnap, opts = {}) {
    if (this.isSuspended() && !opts.force) return null;
    if (opts.clearPending !== false) this._clearPendingTimer();

    const rawSnap = explicitSnap ? compileSetupSnapshot(explicitSnap, null, opts) : this._captureFn(opts);
    if (!rawSnap || !rawSnap.S || !rawSnap.S.front || !rawSnap.S.rear) return null;

    const sig = canonicalSignature(rawSnap);
    const hash = fnv1aHex(sig);
    const cur = this.current();
    if (cur && cur._sig === sig) {
      return { recorded: false, reason: "unchanged", entry: cur };
    }

    const nowMs = Date.now();
    const cKey = opts.coalesceKey || null;
    const cWin = opts.coalesceMs != null ? opts.coalesceMs : 600;
    const frozenSnap = deepCloneJson(rawSnap);

    if (cKey && cur && this._index > 0 && cur._coalesceKey === cKey && (nowMs - cur._ms) <= cWin) {
      const prev = this._entries[this._index - 1];
      if (prev && prev._sig === sig) {
        this._entries.splice(this._index, 1);
        this._index = this._entries.length - 1;
        this._emit();
        return { recorded: false, reason: "reverted_to_prev", entry: prev };
      }
      cur.snapshot = frozenSnap;
      cur.hash = hash;
      cur._sig = sig;
      cur._ms = nowMs;
      cur.ts = new Date(nowMs).toISOString();
      if (label) cur.label = label;
      cur.summary = diffSnapshots(prev.snapshot, frozenSnap).summary;
      this._emit();
      return { recorded: true, coalesced: true, entry: cur };
    }

    if (this._index < this._entries.length - 1) {
      this._entries.length = this._index + 1;
    }

    let summary = "初始基线";
    if (cur) summary = diffSnapshots(cur.snapshot, frozenSnap).summary;
    const entry = {
      id: this._nextId++,
      ts: new Date(nowMs).toISOString(),
      _ms: nowMs,
      _sig: sig,
      _coalesceKey: cKey,
      hash,
      source: opts.source || "manual",
      label: label || (cur ? summary : "初始状态"),
      summary,
      snapshot: frozenSnap
    };
    this._entries.push(entry);
    while (this._entries.length > this.maxEntries) {
      this._entries.shift();
    }
    this._index = this._entries.length - 1;
    this._emit();
    return { recorded: true, coalesced: false, entry };
  }

  /** Debounce continuous UI edits (sliders / numeric typing) into one Undo node once settled. */
  scheduleAutoRecord(source, label, opts = {}) {
    if (this.isSuspended()) return;
    if (opts.lowPriority && this._autoTimer) return;
    const delay = opts.delayMs != null ? opts.delayMs : 220;
    const cKey = opts.coalesceKey || (source ? String(source) : "ui");
    if (this._autoTimer) clearTimeout(this._autoTimer);
    this._pendingLabel = label || "参数调整";
    this._pendingCoalesceKey = cKey;
    this._autoTimer = setTimeout(() => {
      const lbl = this._pendingLabel || "参数调整";
      const key = this._pendingCoalesceKey;
      this._autoTimer = null;
      this._pendingLabel = null;
      this._pendingCoalesceKey = null;
      this.record(lbl, null, { source: source || "ui", coalesceKey: key, coalesceMs: opts.coalesceMs != null ? opts.coalesceMs : 600 });
    }, delay);
  }

  canUndo() { return this._index > 0; }
  canRedo() { return this._index >= 0 && this._index < this._entries.length - 1; }
  current() { return (this._index >= 0 && this._index < this._entries.length) ? this._entries[this._index] : null; }

  list() {
    return this._entries.map((e, i) => ({
      id: e.id,
      index: i,
      active: i === this._index,
      ts: e.ts,
      hash: e.hash,
      source: e.source,
      label: e.label,
      summary: e.summary
    }));
  }

  getStatus() {
    const cur = this.current();
    const prev = this.canUndo() ? this._entries[this._index - 1] : null;
    const next = this.canRedo() ? this._entries[this._index + 1] : null;
    return {
      index: this._index,
      length: this._entries.length,
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      currentHash: cur ? cur.hash : null,
      currentLabel: cur ? cur.label : null,
      undoLabel: cur ? cur.label : null,
      undoTargetLabel: prev ? prev.label : null,
      redoLabel: next ? next.label : null
    };
  }

  jumpTo(indexOrId, opts = {}) {
    let idx = -1;
    if (opts.byId) idx = this._entries.findIndex((e) => e.id === indexOrId);
    else idx = Number(indexOrId);
    if (!Number.isInteger(idx) || idx < 0 || idx >= this._entries.length || idx === this._index) {
      return { ok: false, changed: false, entry: this.current() };
    }
    const target = this._entries[idx];
    const fromEntry = this.current();
    this._applying = true;
    let applied = false;
    try {
      applied = this._applyFn(deepCloneJson(target.snapshot), { from: fromEntry, to: target });
    } finally {
      this._applying = false;
    }
    if (applied === false) {
      return { ok: false, changed: false, entry: fromEntry };
    }
    this._index = idx;
    const delta = fromEntry ? diffSnapshots(fromEntry.snapshot, target.snapshot) : null;
    this._emit();
    return {
      ok: true,
      changed: true,
      entry: target,
      diff: delta,
      status: this.getStatus()
    };
  }

  undo() {
    this.flushPending();
    if (!this.canUndo()) return { ok: false, changed: false, entry: this.current() };
    return this.jumpTo(this._index - 1);
  }

  redo() {
    this._clearPendingTimer();
    if (!this.canRedo()) return { ok: false, changed: false, entry: this.current() };
    return this.jumpTo(this._index + 1);
  }

  clear(keepCurrent = false) {
    this._clearPendingTimer();
    const cur = this.current();
    this._entries = (keepCurrent && cur) ? [cur] : [];
    this._index = this._entries.length ? 0 : -1;
    this._emit();
  }

  diffBetween(idxA, idxB) {
    const a = this._entries[idxA];
    const b = this._entries[idxB];
    if (!a || !b) return null;
    return diffSnapshots(a.snapshot, b.snapshot);
  }

  diffCurrentVs(idx) {
    return this.diffBetween(idx, this._index);
  }

  diffSnapshots(snapA, snapB, opts) { return diffSnapshots(snapA, snapB, opts); }
  compileSnapshot(srcS, srcSim, opts) { return compileSetupSnapshot(srcS, srcSim, opts); }
  computeHash(snap) { return computeSnapshotHash(snap); }
  applySnapshot(snap, host) { return applySnapshotToHost(snap, host); }
}

export function createConfigStore(opts) {
  return new ConfigStore(opts);
}

const isWorkerScope = (typeof WorkerGlobalScope !== "undefined");
const isNodeProcess = (typeof process !== "undefined" && !!(process.versions && process.versions.node) && typeof document === "undefined" && !isWorkerScope);

if (!isNodeProcess && !isWorkerScope && typeof globalThis !== "undefined") {
  if (!globalThis.CONFIG_STORE) {
    globalThis.CONFIG_STORE = new ConfigStore();
  }
  if (typeof globalThis.window !== "undefined" && !globalThis.window.CONFIG_STORE) {
    globalThis.window.CONFIG_STORE = globalThis.CONFIG_STORE;
  }
  if (typeof globalThis.S !== "undefined" && globalThis.S && globalThis.S.front && globalThis.S.rear) {
    if (!globalThis.CONFIG_STORE.current()) {
      globalThis.CONFIG_STORE.record("初始状态", null, { source: "init", force: true });
    }
  }
  if (typeof globalThis.window !== "undefined" && typeof globalThis.window.dispatchEvent === "function" && typeof CustomEvent === "function") {
    try {
      globalThis.window.dispatchEvent(new CustomEvent("labsus-config-store-ready", { detail: globalThis.CONFIG_STORE }));
    } catch (e) {}
  }
}
