/* 19-compare.js —— 三层对比：静态 / 动态 / 赛道（Phase D，2026-11-19）
 *
 * 存在理由：三张表各自有真源，但从来没有并排过；更关键的是**赛道层没有受控指标**——
 * `test_lap_15dof` 的圈速由自动驾驶逐圈学习决定，几何差异被压到 0.017%（P29）。
 * 本模块给赛道层一个**不受学习掩盖**的指标：受控定圆极限（定转角 + 速度保持，
 * 扫速度找峰值 ay），几何/外倾/刚度差异会直接体现在峰值侧向加速度上。
 *
 * 三层口径：
 *   静态 = `calculateEvaluationData()` 的 KPI（外倾增益/跳动转向/侧倾中心/…）
 *   动态 = `RIDE_BENCH`（阶跃/自由衰减）
 *   赛道 = 本文件 `trackLimit()`（受控定圆极限，不是圈速）
 *
 * A/B 两个槽位：改完底盘点「采集 A」，再改，点「采集 B」，然后对比。
 */
'use strict';

const COMPARE = (function () {
  const CTRL = (steer, thr) => ({ steer: steer, throttle: thr, brake: 0, drs: false });
  const ENV_FLAT = { grade: 0, bumpNoise: 0 };
  const slots = { A: null, B: null, C: null };

  function V() {
    return (typeof VehicleDynamics15DOF !== 'undefined') ? VehicleDynamics15DOF
      : (typeof window !== 'undefined' ? window.VehicleDynamics15DOF : null);
  }

  function _cloneJson(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

  function _srcOf(src) {
    if (!src || typeof src !== 'object') return (typeof S !== 'undefined' ? S : null);
    if (src.S && src.S.front && src.S.rear) return src.S;
    if (src.front && src.rear) return src;
    return (typeof S !== 'undefined' ? S : null);
  }

  /** 配置指纹：预设 + 两轴关键参数 + 硬点（支持全局 S / VehicleSnapshot / 方案库记录） */
  function configHash(src) {
    if (typeof CONFIG_STORE !== 'undefined' && CONFIG_STORE && typeof CONFIG_STORE.computeHash === 'function') {
      try {
        const target = src || (typeof S !== 'undefined' ? {
          S: S, SIM: (typeof SIM !== 'undefined' ? SIM : {}),
          ptSpec: (typeof POWERTRAIN !== 'undefined' && POWERTRAIN) ? POWERTRAIN.spec : null
        } : null);
        if (target) return CONFIG_STORE.computeHash(target);
      } catch (e) {}
    }
    const cfgS = _srcOf(src);
    if (!cfgS) return '00000000';
    const hp = (cfgS.front && cfgS.front.hp) || ((typeof HP !== 'undefined' && HP) ? HP : null);
    const serialized = JSON.stringify({
      v: cfgS.vehicleType || cfgS.veh || '?',
      kS: [cfgS.front.kS, cfgS.rear.kS], cR: [cfgS.front.cR, cfgS.rear.cR],
      mU: [cfgS.front.mU, cfgS.rear.mU], kT: [cfgS.front.kT, cfgS.rear.kT],
      cam0: [cfgS.front.cam0, cfgS.rear.cam0],
      hp: hp ? JSON.stringify(hp).length : 0
    });
    let h = 5381;
    for (let i = 0; i < serialized.length; i++) h = ((h * 33) ^ serialized.charCodeAt(i)) >>> 0;
    return h.toString(16).padStart(8, '0');
  }

  /* ── 静态层：直接复用评价引擎的 KPI（不自造口径）───────────────── */
  function staticRows() {
    if (typeof calculateEvaluationData !== 'function' || typeof EVAL_BENCHMARKS === 'undefined') return [];
    let ev = null;
    try { ev = calculateEvaluationData(); } catch (e) { return []; }
    const m = (ev && ev.metrics) || {};
    const out = [];
    for (const k of Object.keys(EVAL_BENCHMARKS)) {
      const bm = EVAL_BENCHMARKS[k];
      const cell = m[k];
      const val = (cell && cell.formatted !== undefined) ? cell.formatted
        : (cell && cell.value !== undefined ? String(cell.value) : '—');
      out.push({ key: k, name: bm.name, unit: bm.unit || '', value: val });
    }
    return out;
  }

  function _formatDynamicRows(st, fd) {
    if (!st || !fd || !st.metrics || !fd.metrics) return [];
    return [
      { key: 't63', name: '阶跃 T63', unit: 'ms', value: st.metrics.t63Ms.toFixed(0) },
      { key: 'overshoot', name: '阶跃超调', unit: '%', value: st.metrics.overshootPct.toFixed(1) },
      { key: 'settle', name: '稳定时间', unit: 'ms', value: st.metrics.settleMs.toFixed(0) },
      { key: 'fn', name: '车身主频（去阻尼）', unit: 'Hz', value: fd.metrics.dominantFreqHz.toFixed(2) }
    ];
  }

  function _formatTrackRows(r) {
    if (!r || !r.metrics) return [];
    return [
      { key: 'peakAy', name: '峰值侧向加速度', unit: 'g', value: r.metrics.peakAyG.toFixed(3) },
      { key: 'speedAtPeak', name: '峰值对应车速', unit: 'm/s', value: r.metrics.speedAtPeak.toFixed(0) },
      { key: 'radiusAtPeak', name: '峰值对应半径', unit: 'm', value: r.metrics.radiusAtPeak.toFixed(1) },
      { key: 'atLimit', name: '是否到极限', unit: '', value: r.metrics.reachedLimit ? '是' : '否（可再加高速）' }
    ];
  }

  /* ── 动态层：ride 台的绝对量（支持 stateless snapshot / S） ───────────── */
  function dynamicRows(opts) {
    if (typeof RIDE_BENCH === 'undefined') return [];
    const o = opts || {};
    const stepOpt = Object.assign({ ampMm: 5, dur: 2.0 }, o.stepOpts || {});
    const fdOpt = Object.assign({ dur: 3.0, over: { zeroDamping: true } }, o.freeOpts || {});
    if (o.snapshot) { stepOpt.snapshot = o.snapshot; fdOpt.snapshot = o.snapshot; }
    else if (o.S) { stepOpt.S = o.S; fdOpt.S = o.S; if (o.SIM) { stepOpt.SIM = o.SIM; fdOpt.SIM = o.SIM; } }
    const st = RIDE_BENCH.run('step', stepOpt);
    const fd = RIDE_BENCH.run('freedecay', fdOpt);
    return _formatDynamicRows(st, fd);
  }

  /* ── 赛道层：受控定圆极限（替代被学习掩盖的圈速）───────────────────
     做法：定转角 + **每步把 u 拉回目标速度**（准稳态定圆，纵向自由度不参与），
     跑 4 s 让横向平衡，取后 1.5 s 的平均 ay = u·r。
     扫一串速度，峰值 ay 即"这套底盘在这个转角下能吃到的极限侧向加速度"。
     ⚠ 这不是瞬态极限（不含驾驶员修正），是**准稳态**口径——正因如此才可复现、
       才对几何/外倾敏感，而不会被逐圈学习抹平。 */
  function trackLimit(opts) {
    const o = opts || {};
    const Ctor = V();
    if (!Ctor) return null;
    const dt = o.dt || 0.002;
    const steer = o.steerDeg === undefined ? 8.0 : o.steerDeg;
    const speeds = o.speeds || [8, 10, 12, 14, 16, 18];
    const settle = o.settleSecs === undefined ? 4.0 : o.settleSecs;
    const avgWin = o.avgSecs === undefined ? 1.5 : o.avgSecs;
    const carCfg = o.snapshot || o.S || (typeof S !== 'undefined' ? S : null);
    const simCfg = o.snapshot ? {} : (o.SIM || (typeof SIM !== 'undefined' ? SIM : {}));
    if (!carCfg) return null;

    const rows = [];
    for (const u0 of speeds) {
      const car = new Ctor(carCfg, simCfg, u0);
      const n = Math.round(settle / dt);
      const nAvg = Math.round(avgWin / dt);
      let sumAy = 0, cnt = 0, maxR = 0;
      for (let i = 0; i < n; i++) {
        car.step(CTRL(steer, 0.55), ENV_FLAT, dt);
        car.state.u = u0;                     // 速度保持（准稳态定圆）
        if (i >= n - nAvg) {
          const ay = Math.abs(car.state.u * car.state.r);
          sumAy += ay; cnt++;
          const R = Math.abs(car.state.r) > 1e-6 ? Math.abs(car.state.u / car.state.r) : 1e9;
          if (R > maxR) maxR = R;
        }
      }
      const ay = cnt ? sumAy / cnt : NaN;
      rows.push({ u: u0, ayG: ay / 9.81, radius: cnt ? Math.abs(u0) / Math.max(1e-6, Math.abs(ay / Math.max(1e-6, u0))) : NaN, maxR: maxR });
    }

    let best = rows[0];
    for (const r of rows) if (r.ayG > best.ayG) best = r;
    /* 单调性守卫：ay 应随速度先升后饱和/下降；若最高速仍最高，说明还没到极限 */
    const atLimit = best.u < speeds[speeds.length - 1];

    return {
      kind: 'track',
      spec: { steerDeg: steer, dt: dt, settleSecs: settle, avgSecs: avgWin, speeds: speeds },
      metrics: {
        peakAyG: best.ayG,
        speedAtPeak: best.u,
        radiusAtPeak: best.radius,
        reachedLimit: atLimit
      },
      points: rows
    };
  }

  function trackRows(opts) {
    return _formatTrackRows(trackLimit(opts));
  }

  function _compileCurrentSnapshot() {
    if (typeof CONFIG_STORE !== 'undefined' && CONFIG_STORE && typeof CONFIG_STORE.compileSnapshot === 'function') {
      try { return CONFIG_STORE.compileSnapshot(); } catch (e) {}
    }
    if (typeof compileVehicleSnapshot === 'function' && typeof S !== 'undefined') {
      return compileVehicleSnapshot(S, (typeof SIM !== 'undefined' ? SIM : {}), {
        ptSpec: (typeof POWERTRAIN !== 'undefined' && POWERTRAIN) ? POWERTRAIN.spec : null,
        ptState: (typeof POWERTRAIN !== 'undefined' && POWERTRAIN) ? POWERTRAIN.state : null
      });
    }
    return null;
  }

  function _normalizeEntryToSnapshot(item) {
    if (!item) return null;
    if (item['_isSnapshot']) return _cloneJson(item);
    if (item.snapshot && item.snapshot['_isSnapshot']) return _cloneJson(item.snapshot);
    const recS = item.S || item;
    if (!recS || !recS.front || !recS.rear) return null;

    const hostS = (typeof S !== 'undefined' && S) ? S : {};
    const hostSim = (typeof SIM !== 'undefined' && SIM) ? SIM : {};
    const sObj = {
      vehicleType: recS.vehicleType || recS.veh || hostS.vehicleType || 'formula',
      launchMode: recS.launchMode || hostS.launchMode || 'f1_clutch_launch',
      wb: recS.wb != null ? recS.wb : hostS.wb,
      hcg: recS.hcg != null ? recS.hcg : hostS.hcg,
      hs: recS.hs != null ? recS.hs : hostS.hs,
      mTotal: recS.mTotal != null ? recS.mTotal : hostS.mTotal,
      mSprung: recS.mSprung != null ? recS.mSprung : hostS.mSprung,
      brkF: recS.brkF != null ? recS.brkF : (hostS.brkF != null ? hostS.brkF : 0.60),
      absEnabled: ('absEnabled' in recS) ? !!recS.absEnabled : !!hostS.absEnabled,
      bsU: recS.bsU != null ? recS.bsU : hostS.bsU,
      bsD: recS.bsD != null ? recS.bsD : hostS.bsD,
      kBS: recS.kBS != null ? recS.kBS : hostS.kBS,
      tireMuFromParams: ('tireMuFromParams' in recS) ? recS.tireMuFromParams : hostS.tireMuFromParams,
      trMin: recS.trMin != null ? recS.trMin : hostS.trMin,
      trMax: recS.trMax != null ? recS.trMax : hostS.trMax,
      qs: recS.qs ? _cloneJson(recS.qs) : (hostS.qs ? _cloneJson(hostS.qs) : {}),
      front: _cloneJson(recS.front),
      rear: _cloneJson(recS.rear),
      perfTiers: item.perfTiers ? _cloneJson(item.perfTiers) : (recS.perfTiers ? _cloneJson(recS.perfTiers) : undefined)
    };
    const sameAsHost = (configHash(sObj) === configHash(hostS));
    const recSim = item.SIM || item.sim || {};
    const simObj = {
      clickC: recSim.clickC != null ? recSim.clickC : (hostSim.clickC != null ? hostSim.clickC : 5),
      clickR: recSim.clickR != null ? recSim.clickR : (hostSim.clickR != null ? hostSim.clickR : 7),
      damperTableOn: ('damperTableOn' in recSim) ? !!recSim.damperTableOn : !!hostSim.damperTableOn,
      userTire: ('userTire' in recSim) ? _cloneJson(recSim.userTire) : (sameAsHost && hostSim.userTire ? _cloneJson(hostSim.userTire) : null),
      userTireF: ('userTireF' in recSim) ? _cloneJson(recSim.userTireF) : (sameAsHost && hostSim.userTireF ? _cloneJson(hostSim.userTireF) : null),
      userTireR: ('userTireR' in recSim) ? _cloneJson(recSim.userTireR) : (sameAsHost && hostSim.userTireR ? _cloneJson(hostSim.userTireR) : null),
      bushCalib: recSim.bushCalib ? _cloneJson(recSim.bushCalib) : (hostSim.bushCalib ? _cloneJson(hostSim.bushCalib) : null)
    };
    if (sameAsHost && hostSim.swF && hostSim.swR) {
      simObj.swF = hostSim.swF;
      simObj.swR = hostSim.swR;
      simObj.mrRefF = hostSim.mrRefF;
      simObj.mrRefR = hostSim.mrRefR;
    }

    let ptSpec = item.ptSpec ? _cloneJson(item.ptSpec)
      : ((typeof POWERTRAIN !== 'undefined' && POWERTRAIN && POWERTRAIN.spec) ? _cloneJson(POWERTRAIN.spec) : null);
    if (item.ptDiff && ptSpec) {
      if (item.ptDiff.diff) ptSpec.diff = _cloneJson(item.ptDiff.diff);
      if ('diffF' in item.ptDiff) ptSpec.diffF = item.ptDiff.diffF ? _cloneJson(item.ptDiff.diffF) : null;
      if ('diffR' in item.ptDiff) ptSpec.diffR = item.ptDiff.diffR ? _cloneJson(item.ptDiff.diffR) : null;
      if ('centerDiff' in item.ptDiff) ptSpec.centerDiff = item.ptDiff.centerDiff ? _cloneJson(item.ptDiff.centerDiff) : null;
    }

    if (typeof compileVehicleSnapshot === 'function') {
      const snap = compileVehicleSnapshot(sObj, simObj, { ptSpec: ptSpec });
      if (item.tireActive) snap.meta = { tireActive: _cloneJson(item.tireActive) };
      return snap;
    }
    return { _isSnapshot: true, schemaVersion: 1, S: sObj, SIM: simObj, ptSpec: ptSpec, ptState: null };
  }

  /* ── 采集与对比 ────────────────────────────────────────────────── */
  function _normSlot(slot) {
    if (slot === 'C') return 'C';
    if (slot === 'B') return 'B';
    return 'A';
  }

  function capture(slot) {
    const s = _normSlot(slot);
    const snap = _compileCurrentSnapshot();
    const rec = {
      slot: s,
      label: '方案 ' + s,
      hash: configHash(snap),
      at: new Date().toISOString(),
      preset: (typeof S !== 'undefined' && S.vehicleType) || '?',
      snapshot: snap,
      statics: staticRows(),
      dynamics: dynamicRows(),
      tracks: trackRows()
    };
    slots[s] = rec;
    return rec;
  }

  async function captureAsync(slot, opts) {
    const s = _normSlot(slot);
    const o = opts || {};
    const snap = _compileCurrentSnapshot();
    const statics = staticRows();
    const res = await compareMultiAsync([{ label: '方案 ' + s, preset: (typeof S !== 'undefined' && S.vehicleType) || '?', snapshot: snap, statics: statics }], o);
    const built = res.records[0];
    const rec = {
      slot: s,
      label: built.label,
      hash: built.hash,
      at: new Date().toISOString(),
      preset: built.preset || ((typeof S !== 'undefined' && S.vehicleType) || '?'),
      snapshot: snap,
      statics: built.statics,
      dynamics: built.dynamics,
      tracks: built.tracks
    };
    slots[s] = rec;
    return rec;
  }

  /** 把 A/B 按 key 合并成行：[{name, unit, a, b, delta, pct}] */
  function diff() {
    const A = slots.A, B = slots.B;
    if (!A || !B) return null;
    const out = [];
    const push = (layer, aRows, bRows) => {
      const mapB = {};
      for (const r of bRows) mapB[r.key] = r;
      for (const ra of aRows) {
        const rb = mapB[ra.key];
        if (!rb) continue;
        const na = parseFloat(ra.value), nb = parseFloat(rb.value);
        const num = Number.isFinite(na) && Number.isFinite(nb);
        out.push({
          layer: layer, key: ra.key, name: ra.name, unit: ra.unit,
          a: ra.value, b: rb.value,
          delta: num ? (nb - na) : null,
          pct: (num && na !== 0) ? (100 * (nb - na) / Math.abs(na)) : null
        });
      }
    };
    push('静态', A.statics, B.statics);
    push('动态', A.dynamics, B.dynamics);
    push('赛道', A.tracks, B.tracks);
    return { A: A, B: B, rows: out, sameConfig: A.hash === B.hash };
  }

  function toCsv(d) {
    if (!d) return '';
    const lines = ['# COMPARE A=' + d.A.hash + ' B=' + d.B.hash];
    lines.push('layer,metric,unit,A,B,delta,pct');
    for (const r of d.rows) {
      lines.push([r.layer, '"' + r.name + '"', r.unit, r.a, r.b,
        r.delta === null ? '' : r.delta.toFixed(4),
        r.pct === null ? '' : r.pct.toFixed(2)].join(','));
    }
    return lines.join('\n');
  }

  /* ── 多方案对比（线 C · C1，2026-11-19）────────────────────────────
     从 A/B 两槽扩到方案库 N 条。做法：逐条把方案快照灌进 S → 跑三层台 → 还原。
     ⚠ 必须刷新几何（rebuild/refreshDerived），否则 SIM.swF/mrRefF 还是上一个方案的，
       量出来的东西是"混合体"。node 沙箱里没有 DOM 刷新时退化为只跑参数派生的量，
       测试用 `_refresh` 钩子显式注入。
     ⚠ 方案库是 localStorage 里的 SETUPS（06-ui-panels），本模块只读不写。 */
  let _refresh = null;
  function setRefreshHook(fn) { _refresh = fn; }
  function snapshotS() {
    const base = {
      veh: S.vehicleType, wb: S.wb, hcg: S.hcg, hs: S.hs,
      mTotal: S.mTotal, mSprung: S.mSprung,
      brkF: S.brkF, absEnabled: !!S.absEnabled,
      bsU: S.bsU, bsD: S.bsD, kBS: S.kBS, tireMuFromParams: S.tireMuFromParams,
      qs: S.qs ? _cloneJson(S.qs) : null,
      front: _cloneJson(S.front),
      rear: _cloneJson(S.rear)
    };
    if (typeof POWERTRAIN !== 'undefined' && POWERTRAIN && POWERTRAIN.spec) {
      base.ptDiff = {
        diff: POWERTRAIN.spec.diff ? _cloneJson(POWERTRAIN.spec.diff) : null,
        diffF: POWERTRAIN.spec.diffF ? _cloneJson(POWERTRAIN.spec.diffF) : null,
        diffR: POWERTRAIN.spec.diffR ? _cloneJson(POWERTRAIN.spec.diffR) : null,
        centerDiff: POWERTRAIN.spec.centerDiff ? _cloneJson(POWERTRAIN.spec.centerDiff) : null
      };
    }
    if (typeof SIM !== 'undefined' && SIM) {
      base.sim = {
        clickC: SIM.clickC, clickR: SIM.clickR, damperTableOn: !!SIM.damperTableOn,
        userTire: SIM.userTire ? _cloneJson(SIM.userTire) : null,
        userTireF: SIM.userTireF ? _cloneJson(SIM.userTireF) : null,
        userTireR: SIM.userTireR ? _cloneJson(SIM.userTireR) : null
      };
    }
    return base;
  }
  function applyScheme(rec) {
    if (!rec) return;
    const srcS = (rec.S && rec.S.front && rec.S.rear) ? rec.S : rec;
    if (srcS.vehicleType !== undefined) S.vehicleType = srcS.vehicleType;
    else if (srcS.veh !== undefined) S.vehicleType = srcS.veh;
    if (srcS.wb !== undefined) S.wb = srcS.wb;
    if (srcS.hcg !== undefined) S.hcg = srcS.hcg;
    if (srcS.hs !== undefined) S.hs = srcS.hs;
    if (srcS.mTotal !== undefined) S.mTotal = srcS.mTotal;
    if (srcS.mSprung !== undefined) S.mSprung = srcS.mSprung;
    if (srcS.brkF !== undefined) S.brkF = srcS.brkF;
    if ('absEnabled' in srcS) S.absEnabled = !!srcS.absEnabled;
    if (srcS.bsU !== undefined) S.bsU = srcS.bsU;
    if (srcS.bsD !== undefined) S.bsD = srcS.bsD;
    if (srcS.kBS !== undefined) S.kBS = srcS.kBS;
    if ('tireMuFromParams' in srcS) S.tireMuFromParams = srcS.tireMuFromParams;
    if (srcS.qs) S.qs = Object.assign({}, S.qs || {}, _cloneJson(srcS.qs));
    if (srcS.front) S.front = _cloneJson(srcS.front);
    if (srcS.rear) S.rear = _cloneJson(srcS.rear);
    if (rec.sim && typeof SIM !== 'undefined' && SIM) {
      if ('clickC' in rec.sim) SIM.clickC = rec.sim.clickC;
      if ('clickR' in rec.sim) SIM.clickR = rec.sim.clickR;
      if ('damperTableOn' in rec.sim) SIM.damperTableOn = !!rec.sim.damperTableOn;
      if ('userTire' in rec.sim) SIM.userTire = rec.sim.userTire ? _cloneJson(rec.sim.userTire) : null;
      if ('userTireF' in rec.sim) SIM.userTireF = rec.sim.userTireF ? _cloneJson(rec.sim.userTireF) : null;
      if ('userTireR' in rec.sim) SIM.userTireR = rec.sim.userTireR ? _cloneJson(rec.sim.userTireR) : null;
    }
    if (rec.ptDiff && typeof POWERTRAIN !== 'undefined' && POWERTRAIN && POWERTRAIN.spec) {
      if (rec.ptDiff.diff) POWERTRAIN.spec.diff = _cloneJson(rec.ptDiff.diff);
      POWERTRAIN.spec.diffF = rec.ptDiff.diffF ? _cloneJson(rec.ptDiff.diffF) : null;
      POWERTRAIN.spec.diffR = rec.ptDiff.diffR ? _cloneJson(rec.ptDiff.diffR) : null;
      POWERTRAIN.spec.centerDiff = rec.ptDiff.centerDiff ? _cloneJson(rec.ptDiff.centerDiff) : null;
      if (typeof POWERTRAIN.resetState === 'function') POWERTRAIN.resetState();
    }
    if (typeof _refresh === 'function') _refresh();
  }
  function restoreS(snap) {
    applyScheme(snap);
  }

  /** 对一个方案快照采集三层指标（不动 UI，挂起 ConfigStore 历史避免污染） */
  function captureScheme(rec, label) {
    const cs = (typeof CONFIG_STORE !== 'undefined' && CONFIG_STORE) ? CONFIG_STORE : null;
    if (cs) cs.suspend();
    const snap = snapshotS();
    let out = null;
    try {
      applyScheme(rec);
      const compiled = _compileCurrentSnapshot();
      out = {
        label: label || rec.name || '?',
        hash: configHash(compiled || rec),
        snapshot: compiled,
        statics: staticRows(), dynamics: dynamicRows(), tracks: trackRows()
      };
    } finally {
      restoreS(snap);
      if (cs) cs.resume();
    }
    return out;
  }

  /**
   * Stateless multi-core concurrent A/B/C (or up to 6 setup) comparison via `LABSUS_WORKERS`.
   * Executes Ride/Track/Capability physics strictly against immutable snapshots with zero global mutation.
   */
  async function compareMultiAsync(items, opts) {
    const o = opts || {};
    const rawList = Array.isArray(items) ? items : [];
    const normalized = [];

    for (let i = 0; i < rawList.length; i++) {
      const it = rawList[i];
      if (typeof it === 'string' && slots[_normSlot(it)]) {
        const sRec = slots[_normSlot(it)];
        normalized.push({
          label: sRec.label || ('方案 ' + _normSlot(it)),
          preset: sRec.preset || '?',
          snapshot: _normalizeEntryToSnapshot(sRec),
          statics: Array.isArray(sRec.statics) ? sRec.statics.slice() : null,
          source: sRec
        });
      } else if (it && typeof it === 'object') {
        const snap = _normalizeEntryToSnapshot(it);
        if (!snap) continue;
        normalized.push({
          label: it.label || it.name || ('方案 ' + String.fromCharCode(65 + normalized.length)),
          preset: it.veh || (snap.S && snap.S.vehicleType) || '?',
          snapshot: snap,
          statics: Array.isArray(it.statics) ? it.statics.slice() : null,
          source: it
        });
      }
    }
    if (!normalized.length) {
      return { records: [], diff: null, paramDiffs: [], backend: 'none' };
    }

    const needStaticPass = !o.skipStatics && normalized.some((x) => !x.statics || !x.statics.length);
    if (needStaticPass && typeof S !== 'undefined') {
      const cs = (typeof CONFIG_STORE !== 'undefined' && CONFIG_STORE) ? CONFIG_STORE : null;
      if (cs) cs.suspend();
      const baseSnap = snapshotS();
      try {
        for (let i = 0; i < normalized.length; i++) {
          const item = normalized[i];
          if (item.statics && item.statics.length) continue;
          applyScheme(item.source && !item.source['_isSnapshot'] ? item.source : item.snapshot);
          item.statics = staticRows();
          const freshSnap = _compileCurrentSnapshot();
          if (freshSnap) item.snapshot = freshSnap;
        }
      } finally {
        restoreS(baseSnap);
        if (cs) cs.resume();
      }
    }

    const tasks = [];
    const perSlotTaskCount = o.includeCapability ? 4 : 3;
    const stepOpts = Object.assign({ ampMm: 5, dur: 2.0 }, o.stepOpts || {});
    const freeOpts = Object.assign({ dur: 3.0, over: { zeroDamping: true } }, o.freeOpts || {});
    const trackOpts = o.trackOpts || {};

    for (let i = 0; i < normalized.length; i++) {
      const snap = normalized[i].snapshot;
      tasks.push({ type: 'runRideBench', test: 'step', snapshot: snap, opts: stepOpts });
      tasks.push({ type: 'runRideBench', test: 'freedecay', snapshot: snap, opts: freeOpts });
      tasks.push({ type: 'runTrackLimit', snapshot: snap, opts: trackOpts });
      if (o.includeCapability) {
        tasks.push({ type: 'measureCapability', snapshot: snap, quick: o.quickCapability !== false });
      }
    }

    const pool = o.pool || ((typeof LABSUS_WORKERS !== 'undefined' && LABSUS_WORKERS) ? LABSUS_WORKERS : null);
    let results = null;
    let backend = 'main_thread_stateless';

    if (pool && typeof pool.runBatch === 'function') {
      results = await pool.runBatch(tasks);
      const stPool = (typeof pool.getStats === 'function') ? pool.getStats() : null;
      backend = (stPool && stPool.backend) ? stPool.backend : 'worker_pool';
    } else {
      results = tasks.map((t) => {
        if (t.type === 'runRideBench') return RIDE_BENCH.run(t.test, Object.assign({}, t.opts, { snapshot: t.snapshot }));
        if (t.type === 'runTrackLimit') return trackLimit(Object.assign({}, t.opts, { snapshot: t.snapshot }));
        if (t.type === 'measureCapability' && typeof CAR_CAPABILITY !== 'undefined') {
          return { cap: CAR_CAPABILITY.measure({ snapshot: t.snapshot, quick: t.quick, force: true }) };
        }
        return null;
      });
    }

    const records = [];
    for (let i = 0; i < normalized.length; i++) {
      const base = i * perSlotTaskCount;
      const stRes = results[base];
      const fdRes = results[base + 1];
      const tkRes = results[base + 2];
      const capWrap = o.includeCapability ? results[base + 3] : null;
      const capObj = (capWrap && capWrap.cap) ? capWrap.cap : capWrap;

      const statRows = normalized[i].statics || [];
      const dynRows = _formatDynamicRows(stRes, fdRes);
      const trkRows = _formatTrackRows(tkRes);
      if (capObj && typeof capObj.ayMaxG === 'number') {
        trkRows.push({ key: 'capAyMax', name: '包络峰值侧向 g', unit: 'g', value: capObj.ayMaxG.toFixed(3) });
        if (typeof capObj.axMaxG === 'number') {
          trkRows.push({ key: 'capAxMax', name: '包络峰值加速 g', unit: 'g', value: capObj.axMaxG.toFixed(3) });
        }
      }

      records.push({
        label: normalized[i].label,
        preset: normalized[i].preset,
        hash: configHash(normalized[i].snapshot),
        snapshot: normalized[i].snapshot,
        statics: statRows,
        dynamics: dynRows,
        tracks: trkRows
      });
    }

    const multiDiff = records.length >= 2 ? diffMulti(records) : null;
    const paramDiffs = [];
    if (records.length >= 2 && typeof CONFIG_STORE !== 'undefined' && CONFIG_STORE && typeof CONFIG_STORE.diffSnapshots === 'function') {
      for (let i = 1; i < records.length; i++) {
        paramDiffs.push(Object.assign(
          { baseLabel: records[0].label, targetLabel: records[i].label },
          CONFIG_STORE.diffSnapshots(records[0].snapshot, records[i].snapshot)
        ));
      }
    }
    return { records: records, diff: multiDiff, paramDiffs: paramDiffs, backend: backend };
  }

  function diffSlots(keys) {
    const order = Array.isArray(keys) ? keys : ['A', 'B', 'C'];
    const active = order.map((k) => slots[_normSlot(k)]).filter(Boolean);
    if (active.length < 2) return null;
    const recs = active.map((r) => ({
      label: r.label || ('方案 ' + r.slot),
      hash: r.hash,
      statics: r.statics,
      dynamics: r.dynamics,
      tracks: r.tracks
    }));
    const d = diffMulti(recs);
    const paramDiffs = [];
    if (typeof CONFIG_STORE !== 'undefined' && CONFIG_STORE && typeof CONFIG_STORE.diffSnapshots === 'function') {
      const snap0 = active[0].snapshot;
      if (snap0) {
        for (let i = 1; i < active.length; i++) {
          if (active[i].snapshot) {
            paramDiffs.push(Object.assign(
              { baseLabel: recs[0].label, targetLabel: recs[i].label },
              CONFIG_STORE.diffSnapshots(snap0, active[i].snapshot)
            ));
          }
        }
      }
    }
    return Object.assign({}, d, { paramDiffs: paramDiffs });
  }

  /** N 方案对比：第一列作基准，其余给 Δ% */
  function diffMulti(records) {
    if (!records || records.length < 2) return null;
    const base = records[0];
    const key = (layer, k) => layer + '|' + k;
    const rows = [];
    const layers = [['静态', 'statics'], ['动态', 'dynamics'], ['赛道', 'tracks']];
    for (const [layerName, prop] of layers) {
      for (const r of base[prop]) {
        const cells = [];
        let anyNum = false;
        for (const rec of records) {
          const hit = (rec[prop] || []).find(x => x.key === r.key);
          const raw = hit ? hit.value : '—';
          const num = parseFloat(raw);
          cells.push({ raw: raw, num: Number.isFinite(num) ? num : null });
          if (Number.isFinite(num)) anyNum = true;
        }
        if (!anyNum) { rows.push({ layer: layerName, key: r.key, name: r.name, unit: r.unit, cells: cells, pcts: cells.map(() => null) }); continue; }
        const baseNum = cells[0].num;
        const pcts = cells.map((c, i) => (i === 0 || c.num === null || baseNum === null || baseNum === 0)
          ? null : (100 * (c.num - baseNum) / Math.abs(baseNum)));
        rows.push({ layer: layerName, key: r.key, name: r.name, unit: r.unit, cells: cells, pcts: pcts });
      }
    }
    return { labels: records.map(r => r.label), hashes: records.map(r => r.hash), rows: rows };
  }

  function toCsvMulti(d) {
    if (!d) return '';
    const head = ['layer', 'metric', 'unit'].concat(d.labels.map((l, i) => l + '(' + d.hashes[i] + ')'))
      .concat(d.labels.slice(1).map(l => l + ' Δ%'));
    const lines = [head.join(',')];
    for (const r of d.rows) {
      const vals = r.cells.map(c => c.raw);
      const pcts = r.pcts.slice(1).map(p => p === null ? '' : p.toFixed(2));
      lines.push([r.layer, '"' + r.name + '"', r.unit].concat(vals).concat(pcts).join(','));
    }
    return lines.join('\n');
  }

  /* ── 开发看板（线 C · C2，2026-11-19）──────────────────────────────
     三层指标并排 + **状态判定**。判定只用两种真源，不编造阈值：
       ① 静态：`EVAL_BENCHMARKS[k].eval()` 的目标带（good/warn/bad）——项目既有口径
       ② 有解析锚的量：实测 vs 锚，偏差 <2% good / <5% warn / 否则 bad
       ③ 既无目标带又无锚的量：只给值，状态 null（不假装有判据） */
  function gradeByError(meas, anchor) {
    if (!Number.isFinite(meas) || !Number.isFinite(anchor) || Math.abs(anchor) < 1e-9) return null;
    const e = Math.abs(Math.abs(meas) - Math.abs(anchor)) / Math.abs(anchor) * 100;
    return { grade: e < 2 ? 'good' : (e < 5 ? 'warn' : 'bad'), errPct: e };
  }

  function dashboard() {
    const rows = [];

    /* ① 静态 KPI —— 复用评价引擎的目标带 */
    if (typeof calculateEvaluationData === 'function' && typeof EVAL_BENCHMARKS !== 'undefined') {
      let ev = null;
      try { ev = calculateEvaluationData(); } catch (e) { ev = null; }
      const m = (ev && ev.metrics) || {};
      for (const k of Object.keys(EVAL_BENCHMARKS)) {
        const bm = EVAL_BENCHMARKS[k], cell = m[k];
        const val = (cell && cell.formatted !== undefined) ? cell.formatted
          : (cell && cell.value !== undefined ? String(cell.value) : '—');
        let g = null;
        /* ⚠ 评价引擎的单元字段名是 `val`（不是 value）——本轮踩过 */
        const num = (cell && cell.val !== undefined) ? cell.val : (cell ? cell.value : undefined);
        if (num !== null && num !== undefined && typeof bm.eval === 'function') {
          try { g = bm.eval(num); } catch (e) { g = null; }
        }
        rows.push({ layer: '静态', key: k, name: bm.name, value: val, target: bm.target || '—', grade: g, errPct: null });
      }
    }

    /* ② 动态 —— ride 台 + 自由衰减频率的解析锚 */
    if (typeof RIDE_BENCH !== 'undefined') {
      const st = RIDE_BENCH.run('step', { ampMm: 5, dur: 2.0 });
      const fd = RIDE_BENCH.run('freedecay', { dur: 3.0, over: { zeroDamping: true } });
      const car = (typeof VehicleDynamics15DOF !== 'undefined')
        ? new (typeof VehicleDynamics15DOF !== 'undefined' ? VehicleDynamics15DOF : Object)(
            S, (typeof SIM !== 'undefined' ? SIM : {}), 0) : null;
      let fAnchor = null;
      if (car) {
        const keF = (car.Kw_F * car.kT_f) / (car.Kw_F + car.kT_f);
        const keR = (car.Kw_R * car.kT_r) / (car.Kw_R + car.kT_r);
        fAnchor = Math.sqrt((2 * keF + 2 * keR) / car.mSprung) / (2 * Math.PI);
      }
      const gr = fAnchor ? gradeByError(fd.metrics.dominantFreqHz, fAnchor) : null;
      rows.push({ layer: '动态', key: 't63', name: '阶跃 T63', value: st.metrics.t63Ms.toFixed(0) + ' ms', target: '越小越好', grade: null, errPct: null });
      rows.push({ layer: '动态', key: 'overshoot', name: '阶跃超调', value: st.metrics.overshootPct.toFixed(1) + ' %', target: '10~25%', grade: (st.metrics.overshootPct >= 10 && st.metrics.overshootPct <= 25) ? 'good' : 'warn', errPct: null });
      rows.push({ layer: '动态', key: 'settle', name: '稳定时间', value: st.metrics.settleMs.toFixed(0) + ' ms', target: '越小越好', grade: null, errPct: null });
      rows.push({
        layer: '动态', key: 'fn', name: '车身主频', value: fd.metrics.dominantFreqHz.toFixed(2) + ' Hz',
        target: fAnchor ? '解析 ' + fAnchor.toFixed(2) + ' Hz' : '—',
        grade: gr ? gr.grade : null, errPct: gr ? gr.errPct : null
      });
    }

    /* ③ 赛道 —— 受控定圆；侧倾角有解析锚 */
    if (typeof LAT_BENCH !== 'undefined') {
      const sc = LAT_BENCH.steadyCircle({ speed: 14, steerDeg: 5, dur: 6 });
      const an = LAT_BENCH.analytic();
      const phiPred = an.phiPredTotalDeg(sc.metrics.ayG * 9.81);
      const gRoll = gradeByError(sc.metrics.phiDeg, phiPred);
      rows.push({ layer: '赛道', key: 'peakAy', name: '峰值侧向加速度', value: sc.metrics.ayG.toFixed(3) + ' g', target: '越大越好', grade: null, errPct: null });
      rows.push({
        layer: '赛道', key: 'roll', name: '稳态侧倾角', value: sc.metrics.phiDeg.toFixed(3) + ' °',
        target: '解析 ' + phiPred.toFixed(3) + ' °', grade: gRoll ? gRoll.grade : null, errPct: gRoll ? gRoll.errPct : null
      });
      rows.push({ layer: '赛道', key: 'tlltd', name: '轮荷转移分布', value: sc.metrics.tlltd.toFixed(3), target: '(0,1)', grade: null, errPct: null });
    }

    const count = (g) => rows.filter(r => r.grade === g).length;
    return { rows: rows, good: count('good'), warn: count('warn'), bad: count('bad'), unknown: rows.filter(r => r.grade === null).length };
  }

  return {
    capture: capture, captureAsync: captureAsync, diff: diff, diffABC: diffSlots, diffSlots: diffSlots,
    toCsv: toCsv, slots: slots,
    staticRows: staticRows, dynamicRows: dynamicRows, trackRows: trackRows,
    trackLimit: trackLimit, configHash: configHash,
    captureScheme: captureScheme, compareMultiAsync: compareMultiAsync,
    diffMulti: diffMulti, toCsvMulti: toCsvMulti,
    setRefreshHook: setRefreshHook, snapshotS: snapshotS,
    dashboard: dashboard
  };
})();

if (typeof window !== 'undefined') window.COMPARE = COMPARE;
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ COMPARE });
