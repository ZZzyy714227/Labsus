/* 21-car-capability.js —— 车能力表（CAR_CAPABILITY，2026-11-20）
 *
 * 存在理由（P29 的病根）
 * ─────────────────────────────────────────────────────────────────────
 * `CircuitPath` 的速度包络此前用**三个硬编码常数**：
 *     a_lat_max = max(4.5, mu·9.81·0.85·aggr)   // 质点经验值
 *     a_brake   = 5.5 m/s²                       // 0.56 g
 *     a_accel   = 5.8 m/s²
 * 它们与 15-DOF 车模型**完全无关**。实测偏差：
 *     横向：包络 11.25 m/s²（1.15 g） vs 真车 0.860 g  → 乐观 33%
 *     制动：包络 5.5 m/s²（0.56 g）   vs 真车 1.17 g   → 保守 2 倍
 * 弯里给太快、直道刹车太早，两边错叠加；驾驶员再用「逐圈学习」调 margin 去补，
 * 于是**圈速由常数决定而不是由悬架决定**——这正是 P29「几何差异被压平」的根因。
 *
 * 本模块做的事
 * ─────────────────────────────────────────────────────────────────────
 * 用 15-DOF 实测三个基础能力（低速、气动可忽略）：
 *     ay0     横向极限（g）      ← 低速定圆扫角找饱和
 *     brk0    制动减速（m/s²）   ← 直线全力制动
 *     acc0    低速加速（m/s²）   ← 直线全油门
 *     accHi   高速加速（m/s²）   ← 高速全油门（用于功率受限段）
 * 然后用**与内核同一个气动公式**把下压力带来的抓地增益接上：
 *     F_down(v) = aeroF · (v / aeroRefSpeed)²        （与 10b step() 同式）
 *     ay(v)    = ay0 · (1 + F_down(v)/W)
 *     brake(v) = brk0·(1 + F_down(v)/W)
 *     accel(v) = min(acc0·(1+F_down/W), accHi·vHi/v)  ← 低速附着受限 / 高速功率受限
 *
 * ⚠ 横向口径：按用户 2026-11-20 决策用**峰值 ay**（理论最快），不留安全余量。
 *   控制器跟踪时可能跑宽，靠驾驶员跟踪误差而不是降能力来兜底。
 *
 * 兜底：拿不到 15-DOF（旧沙箱/单文件快照）时 `forPath()` 返回 null，
 *       `CircuitPath` 走原来的常数分支 ⇒ **逐位不变**。
 */
'use strict';

const CAR_CAPABILITY = (function () {
  const G = 9.81;
  const CTRL_ZERO = { steer: 0, throttle: 0, brake: 0, drs: false };
  const ENV_FLAT = { grade: 0, bumpNoise: 0 };

  let _cache = null;
  let _cacheKey = '';
  /* 2026-11-26（Chaos 方案 A）：能力表按配置指纹缓存，支持多车并存。
     `measure({S})` / `forPath({S})` 可对任意一台车的配置测量；默认仍读全局 S。 */
  const _cacheMap = new Map();

  function V() {
    if (typeof VehicleDynamics15DOF !== 'undefined') return VehicleDynamics15DOF;
    if (typeof window !== 'undefined' && window.VehicleDynamics15DOF) return window.VehicleDynamics15DOF;
    return null;
  }
  function Sref() {
    if (typeof S !== 'undefined' && S) return S;
    if (typeof window !== 'undefined' && window.S) return window.S;
    return null;
  }
  function SIMref() {
    if (typeof SIM !== 'undefined' && SIM) return SIM;
    if (typeof window !== 'undefined' && window.SIM) return window.SIM;
    return {};
  }

  /** 配置指纹：任何会影响能力的参数变了就重测（缓存失效） */
  function cfgKey(S) {
    const ax = (a) => [
      a && a.kS, a && a.cR, a && a.kT, a && a.mU, a && a.mS,
      a && a.arb && a.arb.d, a && a.arb && a.arb.wall, a && a.arb && a.arb.t,
      a && a.heave3rd && a.heave3rd.enabled ? 1 : 0,
      a && a.heave3rd && a.heave3rd.kS, a && a.heave3rd && a.heave3rd.mr, a && a.heave3rd && a.heave3rd.gapMm,
    ].join(',');
    const q = (S && S.qs) || {};
    /* 2026-11-20（N1）：质量必须用**真实字段** `mTotal`（预设里没有 `S.m`）。
       旧式写 `S && S.m` ⇒ 指纹里恒为 "undefined"，用户只改总质量时缓存不失效，
       能力表会沿用旧测值。同理去掉不存在的 `S.tire` / `S.powertrain` 探测。 */
    const _tR = (a) => (a && a.tire && a.tire.R) || 0;
    /* ★ 2026-11-20（性能档位）：**胎种与动力必须进指纹**。
       旧实现只含轮胎半径（几何），换配方/换档位时缓存不失效 ⇒ 能力表沿用旧测值，
       表现为"界面换了 T5 顶级胎，圈速与判定完全不变"（实测 T3/T4/T5 圈速差 <0.2 s）。
       真源取 `SIM.userTire`（性能档位写入点）与 `POWERTRAIN.spec` 的峰值扭矩。 */
    let _ut = null, _utF = null, _utR = null;
    try {
      const _sim = (typeof SIM !== 'undefined' && SIM) ? SIM : ((typeof window !== 'undefined' && window.SIM) ? window.SIM : null);
      if (_sim) {
        _ut = _sim.userTire || null;
        _utF = _sim.userTireF || null;
        _utR = _sim.userTireR || null;
      }
    } catch (e) { _ut = null; }
    const _tpKey = (tp) => tp ? [tp.Fy0, tp.By, tp.Cy, tp.Ey, tp.LS, tp.Cg, tp.Ls].join(',') : '0';
    let _peak = 0, _ptId = '';
    try {
      const _sp = (typeof POWERTRAIN !== 'undefined' && POWERTRAIN && POWERTRAIN.spec) || null;
      _ptId = (typeof POWERTRAIN !== 'undefined' && POWERTRAIN && (POWERTRAIN.activePreset || POWERTRAIN.id)) || '';
      if (_sp && _sp.ice && Array.isArray(_sp.ice.map)) {
        _peak = _sp.ice.map.reduce((m, r) => Math.max(m, Number(r[1]) || 0), 0);
      }
    } catch (e) { _peak = 0; }
    const _mfKey = (a) => (a && a.tire && a.tire.mf) ? _tpKey(a.tire.mf) : '0';
    /* 2026-11-26（P1 修复）：硬点几何/架构/衬套/静态定位角必须进指纹。
       旧 `cfgKey` 只含质量/弹簧/ARB/气动等——改 A 臂硬点后指纹不变，能力表
       继续沿用旧测值（`v_max` 在建路时烘焙进 pts[]，更放大该问题）。
       这里只做字符串指纹，不触发测量；点值四舍五入到 0.01 mm 抗浮点噪声。 */
    const _hpKey = (a) => {
      const hp = a && a.hp;
      if (!hp) return '0';
      const order = ['LCA_F', 'LCA_R', 'LBJ', 'UCA_F', 'UCA_R', 'UBJ', 'WC', 'TRO',
        'RACK', 'STRUT_OUT', 'RCK_AX_A', 'RCK_AX_B', 'STRUT_IN', 'RCK_DMP', 'DMP_BODY'];
      let s = '';
      for (const k of order) {
        const q = hp[k];
        if (Array.isArray(q)) {
          s += q.map(v => (typeof v === 'number' && isFinite(v)) ? (Math.round(v * 100) / 100) : 0).join(',') + ';';
        } else {
          s += ';';
        }
      }
      return s;
    };
    const _bushKey = (a) => {
      const b = a && a.bushings;
      if (!b) return '0';
      let s = '';
      for (const c of ['LCA_F', 'LCA_R', 'UCA_F', 'UCA_R']) {
        const q = b[c];
        if (Array.isArray(q)) s += q.join(',');
        s += ';';
      }
      return s;
    };
    /* 2026-11-26：Chaos 六车共用一份全局能力表的根因之一是"动力只按全局 POWERTRAIN
       指纹"——两台同底盘不同动力的车会撞 key。这里把每车 `S._ptSpec` 也纳入指纹。 */
    const _ptSpecKey = (a) => {
      const p = a && a._ptSpec;
      if (!p) return '0';
      try {
        return JSON.stringify({
          arch: p.architecture || '',
          ice: p.ice ? [p.ice.peakNm || 0, p.ice.redlineRpm || p.ice.redline || 0, p.ice.idleRpm || 0] : null,
          ev: p.ev ? [p.ev.powerKW || p.ev.peakKW || 0, p.ev.torqueNm || 0] : null,
          drive: p.driveType || p.drive || '',
          diff: p.diff || p.diffRear || null,
          boost: (a && a._driveScale) || 1
        });
      } catch (e) { return 'err'; }
    };
    return [
      (S && S.vehicleType) || '?',
      (S && S.mTotal) || 0, (S && S.mSprung) || 0,
      S && S.wb, S && S.hcg, S && S.hs, S && S.brkF,
      S && S.absEnabled ? 1 : 0, S && S.tireMuFromParams ? 1 : 0,
      ax(S && S.front), ax(S && S.rear),
      _mfKey(S && S.front), _mfKey(S && S.rear),
      q.aeroF, q.speed, q.aeroBias, q.geStallMm, q.aeroRakeClPer10mm, q.aeroCopRakePer10mm, q.aeroCdClGain,
      Math.max(_tR(S && S.front), _tR(S && S.rear)),
      _tpKey(_ut), _tpKey(_utF), _tpKey(_utR),
      _ptId, _peak, _ptSpecKey(S),
      /* 2026-11-26：几何/衬套/静态定位角 */
      _hpKey(S && S.front), _hpKey(S && S.rear),
      (S && S.front && S.front.arch) || '', (S && S.rear && S.rear.arch) || '',
      _bushKey(S && S.front), _bushKey(S && S.rear),
      (S && S.front && S.front.cam0) || 0, (S && S.front && S.front.toe0) || 0,
      (S && S.rear && S.rear.cam0) || 0, (S && S.rear && S.rear.toe0) || 0,
    ].join('|');
  }

  /** 横向极限：稳态定圆扫角，取饱和峰值（气动在此速度下可忽略）
   *
   * ⚠ 2026-11-20 修正两处：
   *   ① 早期版本每步强制 `state.u = u0`（准稳态 hack）⇒ 假抓地 1.085 g。
   *   ② 自己写速度保持器与 LAT_BENCH 的控制器不同 ⇒ 偏高 4%。
   *   现**优先复用 `LAT_BENCH.steadyCircle`**（已有锚的稳态定圆实现），
   *   拿不到时才退回内部简化实现。
   *   实测（formula）：13 m/s 峰值 1.083 g、17 m/s 峰值 1.141 g —— 取高者。
   *   注：用户口头引用的 "0.860 g" 是**5° 转向那一点**的读数，不是峰值。 */
  function measureLateral(Ctor, cfgArg, simArg, snapArg, dt, quick) {
    /* 2026-11-29 修复：多涂装/自定义动力（_ptSpec）或 snapshot 隔离工况下，LAT_BENCH.steadyCircle
       从 u=0 起步 + 每步强制 state.u=u0 + 固定 0.5 油门，会造成后驱高扭车原地甩尾打转（5.2g 假峰值）
       与前驱开放差速/混动（如竞速绿 THS）单轮空转（κ>1.5 → 0.49g 假低值、Chaos 113s 慢圈）。
       因此：无自定义动力且非 snapshot 时优先沿用 LAT_BENCH（守住 FSAE/GT3 标定锚），并加失控边界拦截；
       存在 _ptSpec / snapshot 或 LAT_BENCH 越界时，采用 u0 初速 + 滑移抑制 + |β|<14° 过滤的 steady_u0。 */
    const ptMod = (typeof POWERTRAIN !== 'undefined' && POWERTRAIN) ? POWERTRAIN : null;
    const rawPt = (snapArg && snapArg.ptSpec) || (cfgArg && cfgArg._ptSpec) || (ptMod && ptMod.spec) || null;
    const isDefaultPt = !rawPt || (rawPt.architecture === 'ice' && rawPt.drive === 'awd_fixed'
      && !rawPt.motorF && !rawPt.motorR && !rawPt.battery
      && (!rawPt.diff || !rawPt.diff.type || rawPt.diff.type === 'open')
      && (!rawPt.gearbox || !Array.isArray(rawPt.gearbox.ratios) || (rawPt.gearbox.ratios.length <= 1 && (rawPt.gearbox.finalDrive || 1) === 1))
      && (!rawPt.ice || (Array.isArray(rawPt.ice.map) && rawPt.ice.map.length > 0 && rawPt.ice.map.every(p => Math.abs(p[1] - rawPt.ice.map[0][1]) < 1e-6))));
    const hasCustomPt = !isDefaultPt;
    const LB = (typeof LAT_BENCH !== 'undefined') ? LAT_BENCH
      : ((typeof window !== 'undefined' && window.LAT_BENCH) ? window.LAT_BENCH : null);

    if (!hasCustomPt && LB && typeof LB.steadyCircle === 'function') {
      let best = 0, bestAt = null;
      const steers = quick ? [9, 13] : [7, 9, 11, 13];
      for (const speed of [16]) {
        for (const st of steers) {
          const r = LB.steadyCircle({
            snapshot: snapArg || undefined,
            S: cfgArg,
            SIM: simArg,
            speed: speed, steerDeg: st, dur: 6, avgSecs: 2
          });
          const ayG = r && r.metrics ? r.metrics.ayG : NaN;
          if (isFinite(ayG) && ayG > 0.6 && ayG < 2.4 && ayG > best) {
            best = ayG; bestAt = { u0: speed, st: st, ayG: ayG };
          }
        }
      }
      if (best > 0) return { ay0: best, at: bestAt, via: 'LAT_BENCH' };
    }

    let best = 0, bestAt = null;
    let fallbackBest = 0, fallbackAt = null;
    const u0 = 16;
    const steers = quick ? [8.5, 11, 13] : [6, 8.5, 11, 13];
    const durSec = quick ? 3.8 : 4.6;
    const nSettle = Math.round(0.4 / dt);
    const n = Math.round(durSec / dt);
    const iStart = Math.round(n * 0.55);
    for (const st of steers) {
      const car = snapArg ? new Ctor(snapArg, u0) : new Ctor(cfgArg, simArg, u0);
      for (let i = 0; i < nSettle; i++) {
        car.step({ steer: 0, throttle: 0.05, brake: 0, drs: false }, ENV_FLAT, dt);
      }
      let sumAy = 0, sumBeta = 0, cnt = 0;
      for (let i = 0; i < n; i++) {
        const err = u0 - car.state.u;
        const tel = car.telemetry;
        const kp = (tel && tel.kappa)
          ? Math.max(tel.kappa.FL || 0, tel.kappa.FR || 0, tel.kappa.RL || 0, tel.kappa.RR || 0)
          : 0;
        let thr = Math.max(0, Math.min(0.45, 0.08 + 0.14 * err));
        if (kp > 0.12) thr *= Math.max(0.15, 1.0 - (kp - 0.12) * 5.0);
        const brk = err < -0.5 ? Math.min(0.35, -0.08 * err) : 0;
        car.step({ steer: st, throttle: thr, brake: brk, drs: false }, ENV_FLAT, dt);
        if (i >= iStart) {
          const ay = Math.abs(car.state.u * car.state.r);
          const betaDeg = Math.abs(Math.atan2(car.state.v, Math.max(1.0, car.state.u)) * 180 / Math.PI);
          if (isFinite(ay) && isFinite(betaDeg)) { sumAy += ay; sumBeta += betaDeg; cnt++; }
        }
      }
      if (!cnt) continue;
      const ayG = (sumAy / cnt) / G;
      const betaAvg = sumBeta / cnt;
      if (betaAvg < 14.0 && ayG > best) {
        best = ayG;
        bestAt = { u0: u0, st: st, ayG: ayG, betaDeg: betaAvg };
      } else if (ayG > fallbackBest) {
        fallbackBest = ayG;
        fallbackAt = { u0: u0, st: st, ayG: ayG, betaDeg: betaAvg };
      }
    }
    if (best > 0) return { ay0: best, at: bestAt, via: 'steady_u0' };
    return { ay0: fallbackBest || 0.85, at: fallbackAt, via: 'steady_u0_fallback' };
  }

  /** 直线制动：全力踩刹车，取稳定窗内的平均减速度 */
  /** 直线制动：多点实测（2026-11-20 改）
   *
   * 早期版本只测 22/30 m/s 两点的最大值，然后 `brake(v) = brk0 · (1+F_down/W)`
   * 用**解析气动增益**外推高速——实测该外推高估 16%（gt3 @70 m/s：预测 15.6，
   * 实车 13.4 m/s²）。后果：剖面以为高速刹得住，实跑刹不住 ⇒ 长直末端冲出赛道
   * （实测第 2 圈 T1 处侧偏 78.5°）。改为与加速同理的**多点实测分段线性插值**。 */
  function measureBrake(Ctor, cfgArg, simArg, snapArg, dt, quick) {
    const at = (u0) => {
      const car = snapArg ? new Ctor(snapArg, u0) : new Ctor(cfgArg, simArg, u0);
      const nSettle = Math.round(0.4 / dt);
      for (let i = 0; i < nSettle; i++) car.step(CTRL_ZERO, ENV_FLAT, dt);
      const n = Math.round(1.2 / dt);
      const uA = car.state.u;
      for (let i = 0; i < n; i++) car.step({ steer: 0, throttle: 0, brake: 1, drs: false }, ENV_FLAT, dt);
      const decel = (uA - car.state.u) / 1.2;
      return (isFinite(decel) && decel > 0.3) ? decel : NaN;
    };
    const pts = [];
    /* quick（Chaos 按车测量）：保留 full 的首/尾速度点 + 中点，避免端点外推失真。
       实测（见 R-1127）：2 点口径 acc0 偏差可达 +56%；改为 3 点后 <5%。 */
    for (const u0 of (quick ? [25, 45, 85] : [25, 45, 65, 85])) {
      const a = at(u0);
      if (isFinite(a)) pts.push({ v: u0, a: a });
    }
    if (!pts.length) return { best: 6.0, pts: [{ v: 25, a: 6.0 }] };
    pts.sort((p, q) => p.v - q.v);
    let best = 0;
    for (const p of pts) best = Math.max(best, p.a);
    return { best: best, pts: pts };
  }

  /** 直线加速：多点实测（2026-11-20 改）
   *
   * 早期版本只测 8 / 42 m/s 两点，然后用 `accHi·vHi/v` 外推功率段——
   * 实测偏差很大（剖面假设 4.33 m/s²，实跑 ~2.7），导致包络在直道上过分乐观。
   * 现改为在 10 / 25 / 40 / 60 m/s 四点实测，`accel(v)` 用**分段线性插值**，
   * 超出范围按端点外推（低速用首段斜率、高速用末段斜率，且不为负）。 */
  function measureAccel(Ctor, cfgArg, simArg, snapArg, dt, quick) {
    const at = (u0, secs) => {
      const car = snapArg ? new Ctor(snapArg, u0) : new Ctor(cfgArg, simArg, u0);
      const n = Math.round(secs / dt);
      const uA = car.state.u;
      let ok = true;
      for (let i = 0; i < n; i++) {
        const tel = car.telemetry;
        const kp = (tel && tel.kappa)
          ? Math.max(tel.kappa.FL || 0, tel.kappa.FR || 0, tel.kappa.RL || 0, tel.kappa.RR || 0)
          : 0;
        const thr = kp > 0.22 ? Math.max(0.45, 1.0 - (kp - 0.22) * 3.0) : 1.0;
        car.step({ steer: 0, throttle: thr, brake: 0, drs: false }, ENV_FLAT, dt);
        if (!isFinite(car.state.u)) { ok = false; break; }
      }
      return ok ? (car.state.u - uA) / secs : NaN;
    };
    const pts = [];
    for (const u0 of (quick ? [10, 35, 60] : [10, 25, 40, 60])) {
      const a = at(u0, 1.8);
      if (isFinite(a) && a > 0.05) {
        pts.push({ v: u0, a: a });
      } else if (isFinite(a) && a > -2.5 && pts.length > 0 && u0 > pts[pts.length - 1].v) {
        // Record top-speed drag/rev-limit taper point instead of extrapolating low-speed acceleration flatly
        pts.push({ v: u0, a: 0.08 });
      }
    }
    if (!pts.length) return { pts: [{ v: 10, a: 1.0 }], acc0: 1.0, accHi: 0, vHi: 42 };
    pts.sort((p, q) => p.v - q.v);
    return {
      pts: pts,
      acc0: pts[0].a,
      accHi: pts[pts.length - 1].a,
      vHi: pts[pts.length - 1].v
    };
  }

  /** 分段线性插值加速能力（v → m/s²），端点按相邻段斜率外推且下限 0.3 */
  function accelAt(pts, v) {
    if (!pts || !pts.length) return 1.0;
    const n = pts.length;
    if (n === 1) return pts[0].a;
    let a;
    if (v <= pts[0].v) {
      const k = (pts[1].a - pts[0].a) / (pts[1].v - pts[0].v);
      a = pts[0].a + k * (v - pts[0].v);
    } else if (v >= pts[n - 1].v) {
      const k = (pts[n - 1].a - pts[n - 2].a) / (pts[n - 1].v - pts[n - 2].v);
      a = pts[n - 1].a + k * (v - pts[n - 1].v);
    } else {
      a = pts[n - 1].a;
      for (let i = 1; i < n; i++) {
        if (v <= pts[i].v) {
          const t = (v - pts[i - 1].v) / Math.max(1e-9, pts[i].v - pts[i - 1].v);
          a = pts[i - 1].a + t * (pts[i].a - pts[i - 1].a);
          break;
        }
      }
    }
    return Math.max(0.3, a);
  }

  /** 气动下压力（N）——与 10b step() 同式：aeroF·(v/vRef)² */
  function aeroDown(S, v) {
    const q = (S && S.qs) || {};
    const aeroF = (typeof q.aeroF === 'number' && isFinite(q.aeroF)) ? q.aeroF : 500;
    const vRef = (typeof q.speed === 'number' && isFinite(q.speed) ? q.speed : 160) * (1000 / 3600);
    if (!(vRef > 0)) return 0;
    return aeroF * (v * v) / (vRef * vRef);
  }

  /**
   * 实测并缓存能力表。返回 null 表示不具备测量条件（无 15-DOF / 无配置）。
   * @param {{dt?:number, force?:boolean}} [opts]
   */
  function measure(opts) {
    const o = opts || {};
    const Ctor = V();
    const snapIn = (o.snapshot && o.snapshot._isSnapshot === true) ? o.snapshot
      : ((o.S && o.S['_isSnapshot'] === true) ? o.S : null);
    const cfgObj = snapIn ? snapIn.S : (o.S || Sref());
    const simArg = snapIn ? (snapIn.SIM || {}) : (o.SIM || SIMref());
    if (!Ctor || !cfgObj || !cfgObj.front) return null;
    const key = cfgKey(cfgObj) + (o.quick ? '|q' : '');
    if (!o.force) {
      const hit = _cacheMap.get(key);
      if (hit) { _cache = hit; _cacheKey = key; return _cache; }
    }

    const dt = o.dt || 0.002;
    const quick = !!o.quick;
    const snapUse = snapIn || (typeof Ctor.compileSnapshot === 'function' ? Ctor.compileSnapshot(cfgObj, simArg) : null);
    const lat = measureLateral(Ctor, cfgObj, simArg, snapUse, dt, quick);
    const brk = measureBrake(Ctor, cfgObj, simArg, snapUse, dt, quick);
    const acc = measureAccel(Ctor, cfgObj, simArg, snapUse, dt, quick);

    const m = Math.max(150,
      (typeof cfgObj.mTotal === 'number' && cfgObj.mTotal > 0) ? cfgObj.mTotal : 1000);
    const W = m * G;

    _cache = {
      source: 'car',
      ay0: lat.ay0, ayAt: lat.at,
      brk0: brk.best, brkPts: brk.pts, acc0: acc.acc0, accHi: acc.accHi, vHi: acc.vHi, accPts: acc.pts,
      m: m, W: W,
      measuredAt: { dt: dt }
    };
    _cacheKey = key;
    _cacheMap.set(key, _cache);
    return _cache;
  }

  /**
   * 给 CircuitPath 用的封装：返回 v 相关的三个极限函数。
   * 支持传入 Worker 预计算好的 `o.cap`（跳过主线程重复测算，并写回缓存）。
   * @returns {{source:string, lateral:function, brake:function, accel:function, cap:object}|null}
   */
  function forPath(opts) {
    const o = opts || {};
    const snapIn = (o.snapshot && o.snapshot._isSnapshot === true) ? o.snapshot
      : ((o.S && o.S['_isSnapshot'] === true) ? o.S : null);
    const cfgObj = snapIn ? snapIn.S : (o.S || Sref() || {});
    let cap = o.cap || null;
    if (cap && cap.source === 'car' && cfgObj && cfgObj.front) {
      const key = cfgKey(cfgObj) + (o.quick ? '|q' : '');
      _cache = cap;
      _cacheKey = key;
      _cacheMap.set(key, cap);
    } else {
      cap = measure(o);
    }
    if (!cap) return null;
    const W = cap.W || 1;
    // Load-sensitivity compressed aero grip gain (matches full 15-DOF steady circle across GT3 & high-downforce EV/Formula)
    const latGain = (v) => Math.pow(1.0 + aeroDown(cfgObj, Math.max(0, v || 0)) / W, 0.72);
    return {
      source: 'car',
      cap: cap,
      /** 横向加速度上限（m/s²）——含胎荷敏感性压缩的气动增益 */
      lateral: (v) => cap.ay0 * G * latGain(v),
      /** 制动减速度上限（m/s²）——四点实测分段线性插值 */
      brake: (v) => accelAt(cap.brkPts, Math.max(1, v || 1)),
      /** 加速上限（m/s²）——四点实测已含真实气动阻力与下压 */
      accel: (v) => accelAt(cap.accPts, Math.max(1, v || 1))
    };
  }

  function invalidate() { _cache = null; _cacheKey = ''; _cacheMap.clear(); }
  function peek() { return _cache; }

  return {
    measure: measure,
    forPath: forPath,
    invalidate: invalidate,
    peek: peek,
    _aeroDown: aeroDown,
    /** 2026-11-26：配置指纹（测试/诊断用）。能力表缓存是否失效由它决定。
     *  可选传入某台车的配置 `cfg`（Chaos 方案 A 按车测量用）。 */
    _cfgKey: (s) => cfgKey((s && s._isSnapshot && s.S) ? s.S : (s || Sref() || {}))
  };
})();
if (typeof globalThis !== 'undefined') globalThis.CAR_CAPABILITY = CAR_CAPABILITY;
if (typeof window !== 'undefined') window.CAR_CAPABILITY = CAR_CAPABILITY;
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ CAR_CAPABILITY });
