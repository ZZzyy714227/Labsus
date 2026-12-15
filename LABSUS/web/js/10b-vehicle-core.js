/* ═══════════════════════════════════════════════════════════════════════════
   10b-vehicle-core.js —— 15-DOF 车辆物理与自动驾驶内核（P2 拆分，2026-10-31）

   从 11-stages.js 抽出（原 L95–L1440）。这里只有**数值层**：
     · UniversalAutoPilot   —— 曲率前馈 + Stanley 横向 + G-G 摩擦圆纵向协调
     · WHEEL_IDX            —— 轮位索引常量（FL/FR/RL/RR）
     · applyWallCollision   —— 纯函数：车-墙冲量碰撞（法向反弹 + 切向摩擦 + 防卡死）
     · stageRoadIso         —— ISO 8608 路面激励入口（三处舞台共用）
     · VehicleDynamics15DOF —— 整车积分内核（「15-DOF」是历史命名，口径见
                               INTENTIONAL_DIFFERENCES.md）

   为什么拆（P2，2026-10-31）：
     这 1350 行只依赖 S / SIM 这类全局配置，**完全不碰 DOM / Canvas**；而
     11-stages.js 剩下的 5000 行全是舞台渲染、HUD、事件与场景编排。把两者
     放在同一文件里，任何 HUD 改动都要在物理代码旁边编辑，任何物理审计
     都必须先造一套 DOM 沙箱。

   兼容面（刻意保持零改动）：
     · 仍以经典 <script> 加载，不引入 ES module / 构建步骤；
     · 仍挂全局符号（VehicleDynamics15DOF 显式挂 window，其余为顶层声明），
       舞台层与测试的调用代码一行不改；
     · **加载顺序必须在 11-stages.js 之前**：舞台层在顶层就引用
       VehicleDynamics15DOF（TDZ 检查见 web/test/stage_boot_check.js）。

   下一步（未做）：把 SLOPE/SKIDPAD/CIRCUIT 三套 stage 的 DOM 与绘制进一步
   抽成 adapter，让场景新增不必触碰积分器。
   ═══════════════════════════════════════════════════════════════════════════ */

class UniversalAutoPilot {
  constructor(S_config) {
    this.wb = (S_config.wb || 2600) / 1000.0; 
    /* M5（2026-09-20）：与 VehicleDynamics15DOF 同源就地推导 CG→前轴距离。
       旧值 wb*0.46 源自前后对调的准静态口径（见 VehicleDynamics15DOF 构造器注），
       使前轴参考点系统性偏移；G22 当时只在错值之间对齐（0.48→0.46），
       本次连根修正。缺 mS 的测试桩回落 0.46。 */
    {
      const _mf = (S_config.front && S_config.front.mS) || 0;
      const _mr = (S_config.rear && S_config.rear.mS) || 0;
      this.a = (_mf + _mr) > 0 ? this.wb * (_mr / (_mf + _mr)) : this.wb * 0.46;
    }
    this.pid_speed = { p: 0.95, i: 0.08, d: 0.04, integral: 0, last_err: 0 };
    this.last_steer = 0;
    this.last_throttle = 0;
    this.last_brake = 0;
    // G22：横向增益（Stanley 形式 atan(K·e_y/u) 的 K）。收敛距离 ≈ u/K，故 K 越大
    //     越“急”；旧实现等效 0.65~1.11。取 1.8 的依据（scratch/diag_klat.cjs 全圈扫参）：
    //       K=0.4 → 最大横向偏差 2.88m / 均值 1.10m / 弯心达成率 76%
    //       K=1.2 →                          1.71m /        0.44m /              90%
    //       K=1.8 →                          ~1.4m /       ~0.32m /              ~92%
    //       K=3.0 →                          1.11m /        0.20m /              95%
    //     扫参区间内全圈【转向符号翻转 = 0】且无发散，K 越大越好；但运动学模型
    //     没有轮胎松弛/滞后，会低估振荡风险，故不取上限；1.8 约为旧值 2×，
    //     在 70m/s（252km/h）下收敛距离仍有 39m，足够温和。
    this.kLat = 1.8;
    this.active = false;
    this.path = null;
    // G21 逐圈刹车点试探学习：每弯余量系数（0.85=首圈保守，逐圈→ 1.0 探极限；
    // 冲出即回退并锁定——真实车手“一圈一圈试极限”的机制）
    this.cornerMargins = {};
    this.cornerLock = {};
    this.cornerDirty = {};
    this.aggressiveness = null;
    this._longMode = "WOT";
    this._brkObsGain = 0.98;
    this._latObsGain = 1.00;
    this._airTime = 0;
    this._avoidDelta = 0;
    this._avoidRateS = 0;
    this._avoidSpeedCap = Infinity;
    this._avoidDistS = 999;
    this.Scfg = S_config; // P2a：DRS 速度阈值等 qs 标定由 pilot 回读整车配置
  }

  /* G21：初始化逐弯学习（首圈留余量，随圈推进） */
  initLapLearning(nCorners) {
    this.cornerMargins = {};
    this.cornerLock = {};
    this.cornerDirty = {};
    for (let i = 0; i < (nCorners || 0); i++) this.cornerMargins[i] = 0.88;
  }

  /* G21：冲出赛道事件上报（纯记录不重置）→ 该弯标记，圈末回退并锁定 */
  reportRunoff(cid) {
    if (cid >= 0) this.cornerDirty[cid] = true;
  }

  /* G21：圈末结算——干净弯推进余量（刹车更晚），冲出弯回退 0.12 并锁定不再激进 */
  endLap() {
    for (const k in this.cornerMargins) {
      const i = +k;
      if (this.cornerDirty[i]) {
        this.cornerMargins[i] = Math.max(0.70, this.cornerMargins[i] - 0.12);
        this.cornerLock[i] = true;
      } else if (!this.cornerLock[i]) {
        this.cornerMargins[i] = Math.min(1.0, this.cornerMargins[i] + 0.07);
      }
    }
    this.cornerDirty = {};
  }
  
  setPath(newPath) {
    this.path = newPath;
    this.pid_speed.integral = 0;
    this.pid_speed.last_err = 0;
    this.last_steer = 0;
    this.last_throttle = 0;
    this.last_brake = 0;
    this._longMode = "WOT";
    this._brkObsGain = 0.98;
    this._latObsGain = 1.00;
    this._airTime = 0;
    this._avoidDelta = 0;
    this._avoidRateS = 0;
    this._avoidSpeedCap = Infinity;
    this._avoidDistS = 999;
  }

  _inferDriverMode() {
    const p = this.path;
    if (!p) return "target_speed";
    if (p.driverMode) return p.driverMode;
    if (p.scenario === "accel_brake") return "drag_stop";
    const ev = p.eventType;
    if (ev === "autocross" || ev === "trail_brake" || ev === "chaos" || ev === "accel") return "race";
    if (ev === "skidpad" || ev === "dlc" || ev === "slalom" || p.scenario) return "target_speed";
    if (Array.isArray(p.pts) && p.pts.length > 50 && (p.capabilityMode === "car" || p.capabilityMode === "legacy")) return "race";
    return "target_speed";
  }

  _getAggressiveness() {
    let ag = (typeof this.aggressiveness === "number" && isFinite(this.aggressiveness))
      ? this.aggressiveness
      : ((this.path && typeof this.path.aggressiveness === "number" && isFinite(this.path.aggressiveness))
        ? this.path.aggressiveness : 0.85);
    return Math.max(0.55, Math.min(1.15, ag));
  }

  _getCapabilities(u) {
    const p = this.path || {};
    const capFn = p.capabilityFn || null;
    const capObj = p.capability || null;
    const mu = (typeof p.mu === "number" && isFinite(p.mu)) ? p.mu : 1.25;
    const latFn = (capFn && typeof capFn.lateral === "function")
      ? (v) => capFn.lateral(v)
      : (v) => (capObj && typeof capObj.lateral === "function" ? capObj.lateral(v) : Math.max(5.0, mu * 9.81 * 0.95));
    const brkFn = (capFn && typeof capFn.brake === "function")
      ? (v) => capFn.brake(v)
      : (v) => (capObj && typeof capObj.brake === "function" ? capObj.brake(v) : Math.max(6.5, mu * 9.81 * 0.96 + 0.0008 * v * v));
    const aLatRaw = Math.max(4.5, latFn(u));
    const muRefScale = Math.min(1.02, Math.max(0.55, mu / 1.35));
    const aLatNow = (capFn && !(this.Scfg && this.Scfg.tireMuFromParams === true)) ? (aLatRaw * muRefScale) : aLatRaw;
    const aBrkPure = Math.max(4.5, brkFn(u) * ((capFn && !(this.Scfg && this.Scfg.tireMuFromParams === true)) ? Math.sqrt(muRefScale) : 1.0));
    return { capFn, mu, latFn, brkFn, aLatNow, aBrkPure, muRefScale };
  }

  /* ⚠ 2026-11-26 复核：曾改用轮胎模型自己的 `tp.alphaPeak = atan(sPeak/By)`，
     缺省胎下两者都是 8.25°（逐位不变），但 FSAE 湿滑工况的胎配方不同 ⇒
     护栏中心漂移、`test_fsae_arena` 湿滑多撞 1 个桶（74→73）。按"未经重基线
     不得改已验证行为"的规矩回退，保留 2.88/By 的固定标定；该差异登记为已知
     简化（见 MODEL_SCOPE），换胎配方导致护栏中心偏差属可接受风险。 */
  _getTirePeakSlipDeg() {
    let By = 20.0;
    if (this.eng && typeof this.eng.resolveTireParams === "function") {
      const tp = this.eng.resolveTireParams("front");
      if (tp && typeof tp.By === "number" && isFinite(tp.By) && tp.By > 1.0) By = tp.By;
    }
    const peakRad = Math.max(0.10, Math.min(0.24, 2.88 / Math.max(6.0, By)));
    return peakRad * (180.0 / Math.PI);
  }

  /** Scan racing-line horizon for true threshold braking point & combined-grip braking demand. */
  _scanBrakingDemand(target, u, caps, aggr, latUtilNow) {
    const p = this.path;
    const pts = p && p.pts;
    const closed = !(p && p.closed === false);
    /* 2026-11-26（P1 清理）：删除 `capMarginLow/High` 覆盖通道——全仓无写入者
       （只有这里读），是死代码；逐弯余量 `cornerMargins` 是唯一有效来源。 */
    const calcM = (cid) => {
      if (cid >= 0 && this.cornerMargins[cid] !== undefined) {
        // Scale G21 per-corner confidence gently without choking apex pace
        return Math.min(1.03, Math.max(0.88, 0.94 + 0.08 * (this.cornerMargins[cid] - 0.88) / 0.12));
      }
      return 1.0;
    };

    const _isChaosP = !!(p && p.eventType === "chaos");
    const obsScale = Math.max(_isChaosP ? 0.90 : 0.72, Math.min(1.05, this._brkObsGain || 0.98));
    const aggrBrakeBoost = 0.96 + 0.06 * ((aggr - 0.75) / 0.30);
    const brkEff = caps.aBrkPure * obsScale * Math.max(0.90, Math.min(1.04, aggrBrakeBoost));

    if (!pts || pts.length < 10 || typeof target.idx !== "number" || u <= 3.0) {
      const _vLoc0 = (typeof target.targetSpeed === "number" && isFinite(target.targetSpeed)) ? target.targetSpeed : 20;
      return { ratioComb: 0, ratioPure: 0, minAllow: _vLoc0, sMinAllow: 999, vLocalAllow: _vLoc0, isPlateauCeil: false };
    }

    const N = pts.length;
    const _latFloorP = _isChaosP ? 0.90 : 0.80;
    const _vLocRaw = (typeof target.targetSpeed === "number" && isFinite(target.targetSpeed)) ? target.targetSpeed : 20;
    const _locK = Math.abs(target.targetCurvature || 0);
    const _latCornerMult = Math.sqrt(Math.max(_latFloorP, Math.min(1.01, this._latObsGain || 1.00)));
    const vLocalAllow = _vLocRaw * calcM(typeof target.cornerId === "number" ? target.cornerId : -1) * (_locK > 0.005 ? _latCornerMult : 1.0);
    const dScan = Math.max(55.0, (u * u) / (2.0 * Math.max(3.5, brkEff * 0.55)) + 45.0);
    const reactDist = u * 0.050; // ~50 ms crisp human pedal transition + hydraulic ramp

    if (!p._cumRefS || p._cumRefS.length !== N || p._cumRefClosed !== closed) {
      const cs = new Float64Array(N);
      let px = pts[0].refX !== undefined ? pts[0].refX : pts[0].x;
      let py = pts[0].refY !== undefined ? pts[0].refY : pts[0].y;
      for (let i = 1; i < N; i++) {
        const qx = pts[i].refX !== undefined ? pts[i].refX : pts[i].x;
        const qy = pts[i].refY !== undefined ? pts[i].refY : pts[i].y;
        cs[i] = cs[i - 1] + Math.hypot(qx - px, qy - py);
        px = qx; py = qy;
      }
      const closeSeg = closed ? Math.hypot((pts[0].refX !== undefined ? pts[0].refX : pts[0].x) - px,
                                           (pts[0].refY !== undefined ? pts[0].refY : pts[0].y) - py) : 0;
      p._cumRefS = cs;
      p._totalRefLen = cs[N - 1] + closeSeg;
      p._cumRefClosed = closed;
      p._avgDs = p._totalRefLen / N;   // 2026-11-26：高速视距按真实点距换算用
    }
    const cumS = p._cumRefS;
    const totalRefLen = p._totalRefLen;
    const s0 = cumS[target.idx] || 0;

    let ratioComb = 0;
    let ratioPure = 0;
    let minAllow = vLocalAllow;
    let sMinAllow = 999;
    let prevQV = _vLocRaw;
    let vMaxWindow = _vLocRaw;
    let kPeakAlong = Math.abs(target.targetCurvature || 0);
    const aggrB = Math.max(0.90, Math.min(1.04, aggrBrakeBoost));
    /* 2026-11-26（P1 复核结论）：这里不是"重复乘 μ"。
       `_getCapabilities` 的 `aLatNow/aBrkPure` 在 `tireMuFromParams===true` 时
       已按绝对胎参数计算；扫描层用的是**参考路面 μ=1.35 的规划保守系数**
       （旧实现借 `caps.muRefScale` 表达 = mu/1.35 夹 [0.55,1.02]）。两者用途
       不同，不是同一因子二次缩放。这里显式命名 `muPlanRef` 并注明：数值与
       2026-11-26 之前逐位一致，本次回归不改变行为。 */
    const muPlanRef = caps.muRefScale;
    const muB = caps.capFn ? Math.sqrt(muPlanRef) : 1.0;
    const muL = caps.capFn ? muPlanRef : 1.0;
    const latObs = Math.max(_isChaosP ? 0.90 : 0.78, Math.min(1.02, this._latObsGain || 1.00));

    /* 2026-11-26（P0 视距修复，高速专用）：视距上限不再固定 280 点，但只在
       u>55 m/s（~198 km/h）时按"真实制动距离/真实点距"换算放宽——中低速下
       280 点的覆盖距离（≈280×点距）已大于制动距离，保持原行为逐位不变，
       避免改变 FSAE/绕桩等密集点距赛道的既有标定（实测：无条件放宽会让
       FSAE 湿滑多撞 1 个桶）。
       旧实现在高速段 dScan 已超过 280 点×点距，"能看多远"由点数上限而非
       物理制动距离决定（GT3 364 km/h 恰好压在边界）。 */
    const _avgDs = (typeof p._avgDs === "number" && p._avgDs > 0.3) ? p._avgDs : 2.0;
    const maxScanPts = (u > 55.0)
      ? Math.min(closed ? N - 2 : N - target.idx - 1,
                 Math.ceil(dScan / _avgDs) + 8)
      : 280;
    for (let k = 1; k < maxScanPts; ) {
      const qIdx = target.idx + k;
      if (!closed && qIdx >= N) break;
      const wrap = qIdx >= N;
      const qpIdx = wrap ? (qIdx % N) : qIdx;
      const sAcc = wrap ? (totalRefLen - s0 + cumS[qpIdx]) : (cumS[qpIdx] - s0);
      if (sAcc > dScan) break;

      const qp = pts[qpIdx];
      const qK = Math.abs(qp.refCurvature !== undefined ? qp.refCurvature : (qp.curvature || 0));
      if (qK > kPeakAlong) kPeakAlong = qK;

      const qCid = (typeof qp.cornerId === "number") ? qp.cornerId : -1;
      const qV = Math.max(0, (typeof qp.v_max === "number" && isFinite(qp.v_max))
        ? qp.v_max : ((typeof qp.targetSpeed === "number" && isFinite(qp.targetSpeed)) ? qp.targetSpeed : 20));
      if (qV > vMaxWindow) vMaxWindow = qV;
      const isDescending = (qV < prevQV - 0.04) || (qV < vMaxWindow - 0.4);
      prevQV = qV;
      const qAllow = qV * calcM(qCid) * (qK > 0.005 ? _latCornerMult : 1.0);
      if (qAllow < minAllow) { minAllow = qAllow; sMinAllow = sAcc; }

      // Never brake off a rising straight-line acceleration ramp; only evaluate actual cornering / deceleration / stop points
      const isFlatCeil = (qK < 0.004 && qAllow > 35.0);
      const isBrkTarget = (!isFlatCeil) || isDescending || (qV <= 0.5);
      const minDistCheck = isFlatCeil ? 5.0 : 1.6;
      const minOver = isFlatCeil ? 2.2 : 0.18;
      if (isBrkTarget && sAcc >= minDistCheck && u > qAllow + minOver) {
        const sEff = Math.max(isFlatCeil ? 5.5 : 2.0, sAcc - reactDist);
        const vMid = 0.5 * (u + qAllow);
        const aBrkMid = Math.max(4.5, caps.brkFn(vMid) * muB) * obsScale * aggrB;
        const aLatMid = Math.max(4.5, caps.latFn(vMid) * muL) * latObs;
        // Estimate average lateral utilization along [0..sAcc] so curved braking points shift earlier cleanly
        const ayPathMid = qAllow * qAllow * kPeakAlong;
        const latFracPath = Math.min(0.90, Math.max(0.0, 0.50 * latUtilNow + 0.42 * (ayPathMid / aLatMid)));
        const longFactor = Math.sqrt(Math.max(0.12, 1.0 - latFracPath * latFracPath));

        const aReq = (u * u - qAllow * qAllow) / (2.0 * sEff);
        const rPure = aReq / aBrkMid;
        const rComb = rPure / longFactor;
        if (rComb > ratioComb) ratioComb = rComb;
        if (rPure > ratioPure) ratioPure = rPure;
      }
      k += (k < 18) ? 1 : (k < 65 ? 3 : 6);
    }

    if (this._avoidSpeedCap < Infinity && this._avoidDistS >= 1.5 && u > this._avoidSpeedCap + 0.25) {
      const sEffObs = Math.max(2.0, this._avoidDistS - reactDist);
      const vMidObs = 0.5 * (u + this._avoidSpeedCap);
      const aBrkObs = Math.max(4.5, caps.brkFn(vMidObs) * muB) * obsScale * aggrB;
      const longFacObs = Math.sqrt(Math.max(0.14, 1.0 - Math.min(0.88, latUtilNow) * Math.min(0.88, latUtilNow)));
      const aReqObs = (u * u - this._avoidSpeedCap * this._avoidSpeedCap) / (2.0 * sEffObs);
      const rPureObs = aReqObs / aBrkObs;
      const rCombObs = rPureObs / longFacObs;
      if (rCombObs > ratioComb) ratioComb = rCombObs;
      if (rPureObs > ratioPure) ratioPure = rPureObs;
      if (this._avoidSpeedCap < minAllow) { minAllow = this._avoidSpeedCap; sMinAllow = this._avoidDistS; }
    }

    const isStraightAccelRamp = (_locK < 0.004 && vMaxWindow > _vLocRaw + 0.35);
    const vTopCeiling = (p && typeof p.vTopVeh === "number" && isFinite(p.vTopVeh)) ? p.vTopVeh : 100.0;
    const isPlateauCeil = !isStraightAccelRamp && (_vLocRaw > 35.0 && _locK < 0.004 && _vLocRaw >= Math.min(vTopCeiling * 0.97, 50.0));
    return { ratioComb, ratioPure, minAllow, sMinAllow, vLocalAllow, isPlateauCeil, isStraightAccelRamp };
  }

  /** Smooth visual-horizon avoidance ONLY for visible blocking obstacles (gates / blockers). */
  _planDynamicAvoidance(target, u, dtStep, dynCtx) {
    const hasPathHazards = !!(this.path && typeof this.path.getDynamicHazards === "function");
    if (!hasPathHazards) {
      this._avoidDelta = 0;
      this._avoidRateS = 0;
      this._avoidSpeedCap = Infinity;
      this._avoidDistS = 999;
      return { avoidDelta: 0, avoidHeadingBias: 0, avoidCurvBias: 0, speedCap: Infinity, distS: 999, active: false };
    }
    const simTime = (dynCtx && typeof dynCtx.simTime === "number" && isFinite(dynCtx.simTime)) ? dynCtx.simTime : 0;
    const isChaosHz = !!(this.path && this.path.eventType === "chaos");
    const lookDist = isChaosHz ? Math.max(30.0, Math.min(44.0, u * 1.05)) : Math.max(26.0, Math.min(40.0, u * 1.25));
    const rawHaz = this.path.getDynamicHazards(target.s || 0, simTime, u, lookDist) || [];

    let dNominal = 0;
    if (target.refX !== undefined && target.x !== undefined && target.nx !== undefined) {
      dNominal = (target.refX - target.x) * target.nx + (target.refY - target.y) * target.ny;
    }
    const dCarNow = (typeof target.crossTrackError === "number" && isFinite(target.crossTrackError)) ? target.crossTrackError : dNominal;
    const hw = (typeof target.halfWidth === "number" && isFinite(target.halfWidth)) ? target.halfWidth : 4.7;
    const safeHw = Math.max(1.2, hw - (isChaosHz ? 1.50 : 0.90)); // Keep car outer edges strictly inside road boundaries
    const carHalfW = Math.max(0.65, Math.min(1.05, ((this.Scfg && this.Scfg.front && this.Scfg.front.hp && this.Scfg.front.hp.WC)
      ? Math.abs(this.Scfg.front.hp.WC[0]) / 1000 + 0.14 : 0.74)));
    const prevDelta = this._avoidDelta || 0;
    const prevTargetD = (this._avoidActive && typeof this._avoidTargetD === "number" && isFinite(this._avoidTargetD))
      ? this._avoidTargetD : dNominal;

    // Find closest physical moving obstacle blocking the racing line at the obstacle's s (or current lateral corridor)
    let blockHz = null;
    let minBlockDs = 999;
    let minHazardDs = 999;
    let blockLineObs = dNominal;
    for (let hi = 0; hi < rawHaz.length; hi++) {
      const hz = rawHaz[hi];
      if (hz.kind !== "transverse_gate" && hz.kind !== "moving_blocker") continue;
      if (hz.ds < -2.4 || hz.ds > lookDist) continue;
      if (hz.ds < minHazardDs) minHazardDs = Math.max(0, hz.ds);
      const laneOff = (typeof this.laneOffsetM === "number" && isFinite(this.laneOffsetM)) ? this.laneOffsetM : 0;
      const dLineObs = (typeof hz.refOffset === "number" && isFinite(hz.refOffset))
        ? Math.max(-safeHw, Math.min(safeHw, hz.refOffset + laneOff))
        : dNominal;
      const reqClr = (hz.halfW || 1.0) + carHalfW + 0.34;
      const trigClr = reqClr + (isChaosHz ? 0.42 : 0.10);
      const dMid = hz.dPred;
      const dSpread = hz.vd ? (hz.vd * 0.18) : 0;
      const minGapPred = Math.min(Math.abs(dLineObs - dMid), Math.abs(dLineObs - (dMid + dSpread)), Math.abs(dLineObs - (dMid - dSpread)));
      const hitPred = minGapPred < trigClr;
      const hitPlan = this._avoidActive && (Math.abs(prevTargetD - hz.dPred) < trigClr);
      const hitNow = (hz.ds < 20.0 && typeof hz.dNow === "number" && Math.abs(dCarNow - hz.dNow) < trigClr);
      if ((hitPred || hitPlan || hitNow) && hz.ds < minBlockDs) {
        minBlockDs = hz.ds;
        blockHz = hz;
        blockLineObs = dLineObs;
      }
    }

    let tgtGoalD = dNominal;
    let bestClr = Infinity;
    let cornerDodgeCap = Infinity;
    let immediateBlockCap = Infinity;

    if (blockHz && !target.isSlalom) {
      this._avoidActive = true;
      const reqClr = (blockHz.halfW || 1.0) + carHalfW + 0.24;
      const dObs = (blockHz.ds < 8.0 && typeof blockHz.dNow === "number")
        ? (0.65 * blockHz.dNow + 0.35 * blockHz.dPred)
        : blockHz.dPred;
      const candL = Math.max(-safeHw, Math.min(safeHw, dObs - reqClr));
      const candR = Math.max(-safeHw, Math.min(safeHw, dObs + reqClr));
      const vdObs = blockHz.vd || 0;
      const kObs = (typeof blockHz.refCurvature === "number" && isFinite(blockHz.refCurvature)) ? blockHz.refCurvature : 0;
      const lockedSide = (this._avoidObsId === blockHz.id && this._avoidObsSide) ? this._avoidObsSide : 0;
      const evalCand = (dC) => {
        const clrSelf = Math.abs(dC - dObs) - reqClr;
        const futureDObs = dObs + vdObs * 0.20;
        const clrFuture = Math.abs(dC - futureDObs) - reqClr;
        const minClr = Math.min(clrSelf, clrFuture);
        const dev = Math.abs(dC - blockLineObs);
        const devNow = Math.abs(dC - dCarNow);
        const side = (dC >= dObs) ? 1 : -1;
        // Prefer the wide-open half of the track over squeezing between barrier and guardrail
        const clearRoom = Math.max(-1.0, safeHw - side * dObs - reqClr);
        const roomBonus = -1.65 * clearRoom;
        // Lock chosen side ONLY once committed within ds < 22m AND only if that side still clears
        const hyst = (lockedSide && lockedSide === side && blockHz.ds < 22.0 && minClr > -0.15) ? -14.0 : 0.0;
        const sweepPen = (vdObs * side > 0.25) ? 4.0 : 0.0;
        const wallMarginPen = (Math.abs(dObs + side * reqClr) > safeHw + 0.05) ? 30.0 : 0.0;
        const outPen = (Math.abs(kObs) > 0.025 && Math.sign(dC) !== Math.sign(-kObs)) ? 0.55 * dev : 0.0;
        const edgePen = (minClr < 0) ? (-minClr * 120.0 + 50.0) : 0.0;
        return { dC, side, clr: minClr, score: 0.55 * dev + 0.55 * devNow + roomBonus + outPen + edgePen + wallMarginPen + hyst + sweepPen };
      };
      const cands = [evalCand(candL), evalCand(candR)];
      if (Math.abs(blockLineObs - dObs) >= reqClr && Math.abs(blockLineObs - (dObs + vdObs * 0.20)) >= reqClr) {
        cands.push(evalCand(blockLineObs));
      }
      cands.sort((a, b) => a.score - b.score);
      const pick = cands[0];
      this._avoidObsId = blockHz.id;
      this._avoidObsSide = pick.side;
      bestClr = pick.clr;
      tgtGoalD = Math.max(-safeHw, Math.min(safeHw, pick.dC));
      const dodgeMag = Math.abs(pick.dC - blockLineObs);
      if (isChaosHz && Math.abs(kObs) > 0.030 && dodgeMag > 1.5 && blockHz.ds > -0.5) {
        cornerDodgeCap = 24.5;
      }
      if (isChaosHz && blockHz.ds > -0.5 && blockHz.ds < 22.0 && typeof blockHz.dNow === "number" && Math.abs(dCarNow - blockHz.dNow) < (reqClr + 0.15)) {
        immediateBlockCap = 19.5;
      }
    } else if (Math.abs(prevTargetD - dNominal) < 0.08) {
      this._avoidActive = false;
      this._avoidObsId = null;
      this._avoidObsSide = 0;
    }

    let nextTargetD = dNominal;
    if (this._avoidActive) {
      const rateTgt = blockHz ? (isChaosHz ? 3.8 : 4.2) : (isChaosHz ? 2.2 : 2.8);
      nextTargetD = Math.max(-safeHw, Math.min(safeHw, prevTargetD + (tgtGoalD - prevTargetD) * Math.min(1.0, dtStep * rateTgt)));
      this._avoidTargetD = nextTargetD;
    } else {
      this._avoidTargetD = dNominal;
    }
    const nextDelta = Math.max(-safeHw, Math.min(safeHw, nextTargetD)) - dNominal;
    const dDeltaDt = (nextDelta - prevDelta) / Math.max(1e-4, dtStep);
    const maxSlopeD = isChaosHz ? 0.075 : 0.09;
    const dDeltaDs = Math.max(-maxSlopeD, Math.min(maxSlopeD, dDeltaDt / Math.max(6.0, u)));
    this._avoidDelta = this._avoidActive ? nextDelta : 0;
    this._avoidRateS = this._avoidActive ? dDeltaDs : 0;

    // Trim speed only if directly pinched or taking a large off-line corner dodge
    const pinchCap = (blockHz && bestClr < (isChaosHz ? -0.10 : -0.10) && minHazardDs < (isChaosHz ? 20.0 : 20.0)) ? (isChaosHz ? 19.5 : 20.0) : Infinity;
    const speedCap = Math.min(pinchCap, cornerDodgeCap, immediateBlockCap);
    this._avoidSpeedCap = speedCap;
    this._avoidDistS = minHazardDs;

    return {
      avoidDelta: this._avoidDelta,
      avoidHeadingBias: 0,
      avoidCurvBias: 0,
      speedCap,
      distS: minHazardDs,
      active: this._avoidActive || speedCap < Infinity
    };
  }

  drive(state, dt, dynCtx) {
    if (!this.path || !this.active) return { steer: 0, throttle: 0, brake: 0, target: null };
    
    const u = Math.max(0.1, state.u || 0);
    const fx = state.X - this.a * Math.sin(state.psi);
    const fy = state.Y + this.a * Math.cos(state.psi);
    
    const target = (this._hintObj !== undefined || this.laneOffsetM || (this.branchPref !== undefined && this.branchPref !== null))
      ? this.path.getLookahead(fx, fy, u, undefined, this._hintObj, this.laneOffsetM || 0, this.branchPref)
      : this.path.getLookahead(fx, fy, u);
    
    const _dtStep = (typeof dt === "number" && isFinite(dt) && dt > 0) ? Math.min(0.05, dt) : 0.016;
    const _r = (typeof state.r === 'number' && isFinite(state.r)) ? state.r : 0;
    const _vv = (typeof state.v === 'number' && isFinite(state.v)) ? state.v : 0;
    const _beta = Math.atan2(_vv, Math.max(3.0, u));
    const _dynActive = (Math.abs(_r) > 1e-4 || Math.abs(_beta) > 1e-4);

    const avoidInfo = (_dynActive || dynCtx)
      ? this._planDynamicAvoidance(target, u, _dtStep, dynCtx)
      : { avoidDelta: 0, avoidHeadingBias: 0, avoidCurvBias: 0, speedCap: Infinity, distS: 999, active: false };

    let e_heading = (target.targetHeading + avoidInfo.avoidHeadingBias) - state.psi;
    while (e_heading > Math.PI) e_heading -= 2 * Math.PI;
    while (e_heading < -Math.PI) e_heading += 2 * Math.PI;
    
    let e_line;
    if (typeof target.lineError === "number" && isFinite(target.lineError)) {
      e_line = target.lineError;
    } else if (target.refX !== undefined && target.refNx !== undefined) {
      e_line = (fx - target.refX) * target.refNx + (fy - target.refY) * target.refNy;
    } else if (target.refX !== undefined && target.nx !== undefined) {
      e_line = (fx - target.refX) * target.nx + (fy - target.refY) * target.ny;
    } else {
      e_line = target.crossTrackError;
    }
    const _isChaos = !!(this.path && this.path.eventType === "chaos");

    // In Chaos FSC slalom, apply mild 0.8m preview strictly inside the cone array (never before sGateIn) so entry & exit track cleanly!
    let slalomCutK = 1.0;
    if (_isChaos && target.isSlalom && !avoidInfo.active) {
      if (typeof this.path.getLookahead === "function" && target.s >= 594.0 && target.s <= 649.0) {
        const leadSlM = 0.85;
        const slPrev = (this._hintObj !== undefined || this.laneOffsetM || (this.branchPref !== undefined && this.branchPref !== null))
          ? this.path.getLookahead(fx, fy, u, leadSlM, this._hintObj, this.laneOffsetM || 0, this.branchPref)
          : this.path.getLookahead(fx, fy, u, leadSlM);
        if (slPrev && slPrev.refX !== undefined) {
          const slNx = slPrev.refNx !== undefined ? slPrev.refNx : slPrev.nx;
          const slNy = slPrev.refNy !== undefined ? slPrev.refNy : slPrev.ny;
          const slErr = (fx - slPrev.refX) * slNx + (fy - slPrev.refY) * slNy;
          e_line = 0.70 * e_line + 0.30 * slErr;
        }
      }
      slalomCutK = 0.98;
    }

    e_line -= avoidInfo.avoidDelta;
    let safe_ey = Math.max(-8.0, Math.min(8.0, e_line));
    this.last_line_error = e_line;
    
    const K_LAT_BASE = (typeof this.kLat === "number" && isFinite(this.kLat)) ? this.kLat : 1.8;

    // Track true prolonged airborne flight (>0.09s) and brief landing settle
    if (this.eng && this.eng.telemetry && this.eng.telemetry.Fz) {
      const fz = this.eng.telemetry.Fz;
      const fzTotal = Math.max(0, fz.FL || 0) + Math.max(0, fz.FR || 0) + Math.max(0, fz.RL || 0) + Math.max(0, fz.RR || 0);
      const mg = Math.max(300, (this.eng.m || 1000) * 9.81);
      if (fzTotal < 0.08 * mg) {
        this._airTime = (this._airTime || 0) + _dtStep;
        if (this._airTime > 0.08) this._landCooldown = 0.35;
      } else {
        this._airTime = 0;
        this._landCooldown = Math.max(0, (this._landCooldown || 0) - _dtStep);
      }
    } else {
      this._airTime = 0;
      this._landCooldown = 0;
    }
    const flightFade = (this._airTime > 0.09)
      ? Math.max(0.0, 1.0 - (this._airTime - 0.09) / 0.12)
      : 1.0;

    const caps = this._getCapabilities(u);
    const aggr = this._getAggressiveness();
    const driverMode = this._inferDriverMode();

    // 1. Multi-point Smooth Curvature Preview, Slalom Short-Horizon & Rapid Chicane Phase-Lead
    let kEff = target.targetCurvature || 0;
    let kAheadPeak = Math.abs(kEff);
    const isSkidpad = (this.path.eventType === 'skidpad');
    const isTurnSlalom = !!target.isSlalom;
    let isShortAlt = (_isChaos && isTurnSlalom) || (this.path.eventType === 'slalom' || this.path.eventType === 'dlc' || this.path.scenario === 'moose_test');
    let isRapidChicane = false;
    const isAgileFsc = (this.wb < 1.95);
    let kMidVal = kEff, prevDist = 0;

    if (_dynActive && u > ((_isChaos && isShortAlt) ? 7.5 : 10.0) && typeof this.path.getLookahead === 'function') {
      const qPt = (dM) => (this._hintObj !== undefined || this.laneOffsetM || (this.branchPref !== undefined && this.branchPref !== null))
        ? this.path.getLookahead(fx, fy, u, dM, this._hintObj, this.laneOffsetM || 0, this.branchPref)
        : this.path.getLookahead(fx, fy, u, dM);

      if (_isChaos && !isShortAlt && !isSkidpad && (!this.path.surfaceMode || this.path.surfaceMode === 'dry')) {
        const probeFar = qPt(Math.min(11.0, u * 0.14));
        const kpF = (probeFar && typeof probeFar.targetCurvature === 'number' && isFinite(probeFar.targetCurvature)) ? probeFar.targetCurvature : kEff;
        if ((probeFar && probeFar.isSlalom) || (kEff * kpF < -1e-4 && Math.abs(kEff) > 0.04 && Math.abs(kpF) > 0.04 && Math.abs(kEff - kpF) > 0.12 && (this._latObsGain || 1.0) > 0.92)) {
          isRapidChicane = true;
          isShortAlt = true;
        }
      }

      prevDist = isShortAlt ? (_isChaos ? Math.min(4.6, Math.max(2.0, u * 0.11)) : Math.min(3.5, u * 0.08)) : Math.min(11.0, u * 0.14);
      const midPt = qPt(prevDist * 0.45);
      const farPt = qPt(prevDist);
      const kMid = (midPt && typeof midPt.targetCurvature === 'number' && isFinite(midPt.targetCurvature)) ? midPt.targetCurvature : kEff;
      const kFar = (farPt && typeof farPt.targetCurvature === 'number' && isFinite(farPt.targetCurvature)) ? farPt.targetCurvature : kMid;
      kMidVal = kMid;
      kEff = 0.35 * kEff + 0.40 * kMid + 0.25 * kFar;
      kAheadPeak = Math.max(Math.abs(kEff), Math.abs(kMid), Math.abs(kFar));
    }

    // Smooth tracking without noisy numerical derivative steering spikes
    let kLead = kEff * slalomCutK + avoidInfo.avoidCurvBias;

    // 2. Bounded Speed-Adaptive Stanley Tracking + Physics-Scaled Understeer Feedforward
    const kLatMult = (_dynActive && _isChaos && isTurnSlalom) ? 1.32 : 1.0;
    const K_LAT = (_dynActive ? K_LAT_BASE * (1.0 + 0.006 * Math.max(0, Math.min(40.0, u - 18.0))) : K_LAT_BASE) * kLatMult;
    let stanleyTerm = Math.atan2(K_LAT * safe_ey, _dynActive ? (_isChaos && isTurnSlalom ? Math.max(6.5, u) : Math.max(8.0, u)) : Math.max(3.0, u));
    if (_dynActive && kAheadPeak < 0.004 && !avoidInfo.active) {
      const mergeMax = 0.26 * Math.min(1.0, Math.max(0.30, u / 10.0));
      stanleyTerm = Math.max(-mergeMax, Math.min(mergeMax, stanleyTerm));
    }
    if (_isChaos && u < 11.0 && kAheadPeak < 0.025 && !avoidInfo.active) {
      stanleyTerm *= Math.min(1.0, Math.max(0.18, (u - 1.2) / 9.0));
    }
    const steer_fb = -(e_heading + (avoidInfo.avoidHeadingBias || 0)) - stanleyTerm;

    // Scale understeer gradient feedforward gently down as aero grip rises so high-downforce EV/Formula cars don't over-crank front slip
    const kUsFF = _dynActive ? Math.max(0.0014, Math.min(0.0038, 0.0036 * (16.0 / Math.max(14.0, caps.aLatNow)))) : 0.0;
    const ayPathFF = Math.sign(kLead) * Math.min(caps.aLatNow * 1.02, Math.abs(u * u * kLead));
    const steer_ff = -Math.atan2(this.wb * kLead, 1.0) - kUsFF * ayPathFF;
    
    let raw_steer = (steer_fb + steer_ff) * (180.0 / Math.PI);
    raw_steer = Math.max(-28, Math.min(28, raw_steer));
    if (_isChaos && u < 10.5 && kAheadPeak < 0.025 && !avoidInfo.active) {
      const launchSteerCap = Math.max(5.0, u * 0.90);
      raw_steer = Math.max(-launchSteerCap, Math.min(launchSteerCap, raw_steer));
    }

    // 3. Yaw-Rate Reference Damping (bounded to physical cornering grip) + Progressive Countersteer
    const _rPhysCap = (caps.aLatNow * 1.08) / Math.max(4.0, u);
    const _rTarget = Math.sign(kLead) * Math.min(_rPhysCap, Math.abs(u * kLead));
    const kYawBase = (typeof this.kYaw === 'number' && isFinite(this.kYaw)) ? this.kYaw : (_dynActive ? 0.14 : 0.04);
    const kYaw = _dynActive ? (kYawBase / (1.0 + 0.007 * Math.max(0, u - 22.0))) : kYawBase;
    const yaw_deg = -(180.0 / Math.PI) * kYaw * (_rTarget - _r) * flightFade;

    const kBeta = (typeof this.kBeta === 'number' && isFinite(this.kBeta)) ? this.kBeta : 0.52;
    const _bEx = Math.max(0, Math.abs(_beta) - 2.8 * Math.PI / 180);
    const isOversteer = _dynActive && u > 12.0 && (_r * _beta > 0) && Math.abs(_r) > 0.06 && flightFade > 0.25;
    const spinScale = isOversteer ? Math.min(1.0, Math.abs(_r) / 0.11) * flightFade : 0;
    const beta_deg = isOversteer ? (Math.sign(_beta) * (180.0 / Math.PI) * kBeta * _bEx * spinScale) : 0;
    raw_steer = Math.max(-28, Math.min(28, raw_steer + yaw_deg + beta_deg));

    // 4. Combined-Slip-Aware Front Slip-Angle Guard (skip during jump landing bounce so zeroSlipDeg doesn't pin +20deg steer into rebound!)
    const peakAlphaDeg = this._getTirePeakSlipDeg();
    if (_dynActive && u > 12.0 && (!_isChaos || (this._airTime <= 0 && (this._landCooldown || 0) <= 0))) {
      const zeroSlipDeg = Math.atan2(_vv - this.a * _r, Math.max(4.0, u)) * (180.0 / Math.PI);
      const longUtilPrev = Math.max(this.last_brake || 0, this.last_throttle > 0.2 ? 0.35 * this.last_throttle : 0);
      const slipFloor = _isChaos ? 0.76 : 0.64;
      const maxSlipDeg = Math.max(3.8, (peakAlphaDeg * (slipFloor + (1.0 - slipFloor) * Math.sqrt(Math.max(0.15, 1.0 - longUtilPrev * longUtilPrev)))) * (0.45 + 0.55 * flightFade));
      raw_steer = Math.max(-28, Math.min(28, Math.max(zeroSlipDeg - maxSlipDeg, Math.min(zeroSlipDeg + maxSlipDeg, raw_steer))));
    }
    // Keep wheels calm ONLY while genuinely airborne (>0.09s)
    if (_isChaos && this._airTime > 0.09) {
      raw_steer *= Math.max(0.05, flightFade * 0.25);
    }
    this.last_beta = _beta;
    this.last_r_err = _rTarget - _r;
    const _betaAbs = Math.abs(_beta);

    const max_steer_rate = (_isChaos && isTurnSlalom)
      ? 460.0
      : (_isChaos ? 340.0 : 240.0); // deg/s smooth racing hand speed without twitching
    const d_steer = Math.max(-max_steer_rate * _dtStep, Math.min(max_steer_rate * _dtStep, raw_steer - this.last_steer));
    let ctrl_steer = this.last_steer + d_steer;
    this.last_steer = ctrl_steer;

    // 5. Telemetry Feedback (Lateral G, Wheel Slip Ratios, Front/Rear Alpha)
    const tel = (this.eng && this.eng.telemetry) ? this.eng.telemetry : null;
    let kDriveMax = 0, kBrakeWorst = 0, alphaFDeg = 0, alphaRDeg = 0;
    if (tel && tel.kappa) {
      const kp = tel.kappa;
      if (_isChaos) {
        const kArr = [kp.FL || 0, kp.FR || 0, kp.RL || 0, kp.RR || 0].sort((a, b) => b - a);
        kDriveMax = Math.max(0, kArr[1]);
      } else {
        kDriveMax = Math.max(0, kp.FL || 0, kp.FR || 0, kp.RL || 0, kp.RR || 0);
      }
      kBrakeWorst = Math.max(0, -(kp.FL || 0), -(kp.FR || 0), -(kp.RL || 0), -(kp.RR || 0));
    }
    if (tel && tel.alpha) {
      const al = tel.alpha;
      alphaFDeg = 0.5 * (Math.abs(al.FL || 0) + Math.abs(al.FR || 0)) * (180.0 / Math.PI);
      alphaRDeg = 0.5 * (Math.abs(al.RL || 0) + Math.abs(al.RR || 0)) * (180.0 / Math.PI);
    }

    const _ayPath = u * u * kAheadPeak;
    const _ayMeas = tel ? Math.abs(tel.ay || 0) * 9.81 : 0;
    const steer_ratio = Math.abs(ctrl_steer) / 26.0;
    const tireLatUtil = Math.min(0.99, Math.max(alphaFDeg, alphaRDeg) / Math.max(4.5, peakAlphaDeg));
    const latEffNow = caps.aLatNow * Math.max(0.65, Math.min(1.02, this._latObsGain || 0.98));
    const latUtil = Math.min(0.98, Math.max(steer_ratio * 0.85, Math.max(_ayPath, _ayMeas) / Math.max(4.5, latEffNow), tireLatUtil * 0.96));
    const long_avail = Math.max(0.10, Math.sqrt(Math.max(0.02, 1.0 - latUtil * latUtil)));

    // Adaptive braking & cornering grip calibration from live tire slip & surface feedback (handles wet patches & aero balance shifts)
    if (driverMode === "race" && this.last_brake > 0.65 && latUtil < 0.35 && tel && typeof tel.ax === "number" && isFinite(tel.ax)) {
      const obsDecel = Math.max(0, -tel.ax * 9.81);
      const expected = Math.max(4.0, caps.aBrkPure * this.last_brake);
      const ratio = Math.max(0.68, Math.min(1.06, obsDecel / expected));
      this._brkObsGain = this._brkObsGain + (ratio - this._brkObsGain) * Math.min(1.0, _dtStep * 2.5);
    }
    const _latObsFloor = _isChaos ? 0.91 : 0.78;
    const _brkObsFloor = _isChaos ? 0.86 : 0.74;
    const _betaObsThresh = _isChaos ? 7.8 : 5.6;
    const _betaRecovThresh = _isChaos ? 4.2 : 3.0;
    const _eRecovThresh = _isChaos ? 1.10 : 0.75;
    if (driverMode === "race" && u > 12.0 && (!_isChaos || flightFade > 0.85)) {
      if (_betaAbs > _betaObsThresh * Math.PI / 180 || (alphaFDeg > peakAlphaDeg * (_isChaos ? 1.05 : 0.90) && Math.abs(e_line) > (_isChaos ? 1.20 : 0.80))) {
        this._latObsGain = Math.max(_latObsFloor, (this._latObsGain || 1.00) - (_isChaos ? 0.45 : 0.85) * _dtStep);
        this._brkObsGain = Math.max(_brkObsFloor, (this._brkObsGain || 0.98) - (_isChaos ? 0.35 : 0.65) * _dtStep);
      } else if (_betaAbs < _betaRecovThresh * Math.PI / 180 && Math.abs(e_line) < _eRecovThresh) {
        this._latObsGain = Math.min(1.01, (this._latObsGain || 1.00) + (_isChaos ? 1.25 : 0.35) * _dtStep);
        this._brkObsGain = Math.min(1.00, (this._brkObsGain || 0.98) + (_isChaos ? 1.05 : 0.25) * _dtStep);
      }
    }

    // 6. Longitudinal Race-Driver Control
    let target_throttle = 0, target_brake = 0;

    if (driverMode === "race") {
      const brkPlan = this._scanBrakingDemand(target, u, caps, aggr, latUtil);
      const latFactorCommit = Math.max(0, Math.min(1, (latUtil - 0.22) / 0.45));
      const commitBase = 0.90 + 0.06 * Math.max(0, Math.min(1, (aggr - 0.72) / 0.33));
      const commitThresh = commitBase - 0.23 * latFactorCommit;
      const releaseThresh = 0.24;
      const isFlatCruiseCap = brkPlan.isPlateauCeil && (kAheadPeak < 0.004);
      const isStraightFree = isFlatCruiseCap || brkPlan.isStraightAccelRamp;
      const immediateOverspeed = !isStraightFree && (u > brkPlan.vLocalAllow * (latUtil > 0.52 ? 1.025 : 1.05));

      if (this._longMode === "BRAKE") {
        if (brkPlan.ratioComb < releaseThresh && !immediateOverspeed) {
          this._longMode = (latUtil > 0.46 || (brkPlan.sMinAllow < 40.0 && brkPlan.minAllow < u - 0.8)) ? "APEX" : "WOT";
        }
      } else {
        if (brkPlan.ratioComb >= commitThresh || (!isStraightFree && u > brkPlan.vLocalAllow * 1.04 && u > 8.0)) {
          this._longMode = "BRAKE";
        } else if (latUtil > 0.58 && u > brkPlan.vLocalAllow * (_isChaos ? 0.992 : 0.95)) {
          this._longMode = "APEX";
        } else {
          this._longMode = "WOT";
        }
      }

      if (this._longMode === "BRAKE") {
        target_throttle = 0;
        // Firm threshold braking at ~95-100% straight grip, smoothly scaling down along remaining friction circle in trail-brake
        const straightBrk = Math.min(1.0, brkPlan.ratioPure / 0.87);
        const chaosOverBoost = _isChaos ? Math.min(0.65, 0.14 + Math.max(0, (u / Math.max(4.0, brkPlan.vLocalAllow) - 1.03) * 1.8)) : 0.14;
        const emergOver = (brkPlan.ratioComb > 1.05 || u > brkPlan.vLocalAllow * (_isChaos ? 1.04 : 1.06)) ? chaosOverBoost : 0.0;
        const trailCap = Math.min(1.0, long_avail + emergOver);
        target_brake = Math.min(trailCap, Math.max(straightBrk, immediateOverspeed ? (_isChaos ? 0.45 : 0.35) * trailCap : 0));
      } else if (this._longMode === "APEX") {
        // Balanced apex / high-lateral modulation: maintain carry throttle & strong exit commitment
        target_brake = 0;
        const vTgtApex = brkPlan.vLocalAllow * (_isChaos ? 1.02 : 1.005);
        const vErrRatio = (vTgtApex - u) / Math.max(_isChaos ? 2.0 : 2.5, (_isChaos ? 0.07 : 0.12) * brkPlan.vLocalAllow);
        const speedAllow = Math.max(_isChaos ? 0.28 : 0.18, Math.min(1.0, (_isChaos ? 0.58 : 0.32) + (_isChaos ? 0.48 : 0.68) * vErrRatio));
        const gripExitBudget = Math.max(_isChaos ? 0.48 : 0.30, Math.min(1.0, long_avail * (_isChaos ? 1.60 : 1.25)));
        target_throttle = Math.max(_isChaos ? 0.20 : 0.13, Math.min(1.0, gripExitBudget * speedAllow));
      } else {
        // True Straight / Corner-Exit Full Throttle (WOT), feathering only when hitting flat plateau Vmax ceiling
        target_brake = 0;
        if (brkPlan.vLocalAllow <= 0.5) {
          target_throttle = 0;
          target_brake = (u > 0.15) ? 0.95 : 0.40;
        } else if (isFlatCruiseCap && u > brkPlan.vLocalAllow * 1.002) {
          target_throttle = Math.max(0.0, Math.min(1.0, 1.0 - (u - brkPlan.vLocalAllow * 1.002) / 2.2));
        } else {
          target_throttle = 1.0;
        }
      }

      // Traction-limit, understeer-washout, and oversteer-slip throttle modulation (only cuts aggressively if actually pushing off-line!)
      if (target_throttle > 0.05) {
        const kTcStart = _isChaos ? 0.18 : 0.14;
        if (kDriveMax > kTcStart) {
          const tcCut = Math.min(_isChaos ? 0.55 : 0.84, (kDriveMax - kTcStart) / (_isChaos ? 0.24 : 0.20));
          target_throttle *= (1.0 - tcCut);
        }
        const pushingOffLine = (Math.abs(e_line) > (_isChaos ? 0.85 : 0.58)) || ((alphaFDeg - alphaRDeg) > 4.4 && alphaFDeg > peakAlphaDeg * 0.92);
        if (pushingOffLine && alphaFDeg > peakAlphaDeg * (_isChaos ? 0.92 : 0.84) && (alphaFDeg - alphaRDeg) > (_isChaos ? 3.5 : 2.8)) {
          const usExcess = Math.max((alphaFDeg - peakAlphaDeg * 0.84) / (peakAlphaDeg * 0.28), ((alphaFDeg - alphaRDeg) - 2.8) / 3.5);
          const usCut = Math.min(0.85, Math.max(0.0, usExcess));
          target_throttle *= (1.0 - usCut);
          if (this._longMode === "APEX" && Math.abs(e_line) < 0.65) {
            target_throttle = Math.max(0.10, target_throttle);
          }
          if (alphaFDeg > peakAlphaDeg * 0.96 && Math.abs(e_line) > 0.85 && _ayMeas > 0.45 * 9.81) {
            target_brake = Math.max(target_brake, Math.min(0.28 * long_avail, usCut * 0.28));
          }
        }
      }
    } else if (driverMode === "drag_stop") {
      // Accel & Brake test: flat-out WOT until brake trigger gate, then 100% threshold stop
      const stopNow = (target.targetSpeed <= 0.25);
      if (stopNow) {
        target_throttle = 0;
        target_brake = (u > 0.15) ? 1.0 : 0.45;
      } else {
        target_throttle = (kDriveMax > 0.16) ? Math.max(0.25, 1.0 - (kDriveMax - 0.16) / 0.24) : 1.0;
        target_brake = 0;
      }
    } else {
      // Steady / Proving-ground target-speed mode (moose, skidpad, bumps, DLC, slalom) with crisp preview & explicit stop handling
      let vTarget = (typeof target.targetSpeed === "number" && isFinite(target.targetSpeed)) ? Math.max(0.0, target.targetSpeed) : 20.0;
      if (vTarget <= 0.25) {
        target_throttle = 0;
        target_brake = (u > 0.15) ? 0.95 : 0.40;
      } else {
        if (typeof this.path.getLookahead === "function" && u > 5.0 && this.path.scenario !== "accel_brake") {
          const sAhead = Math.max(20.0, u * u / (2.0 * Math.max(4.0, caps.aBrkPure * 0.75)) + 10.0);
          for (const dM of [12.0, 26.0, Math.min(60.0, sAhead)]) {
            const qp = this.path.getLookahead(fx, fy, u, dM);
            if (qp && typeof qp.targetSpeed === "number" && qp.targetSpeed < u - 0.8) {
              const aReq = (u * u - qp.targetSpeed * qp.targetSpeed) / (2.0 * Math.max(4.0, dM));
              if (aReq > 0.35 * caps.aBrkPure) {
                vTarget = Math.min(vTarget, qp.targetSpeed);
              }
            }
          }
        }
        const cid = (typeof target.cornerId === "number") ? target.cornerId : -1;
        const margin = (cid >= 0 && this.cornerMargins[cid] !== undefined) ? this.cornerMargins[cid] : 1.0;
        const e_v = vTarget * margin - u;
        this.pid_speed.integral = Math.max(-5, Math.min(5, this.pid_speed.integral + e_v * _dtStep));
        const d_err = (e_v - this.pid_speed.last_err) / (_dtStep + 1e-6);
        this.pid_speed.last_err = e_v;
        const accel_cmd = this.pid_speed.p * e_v + this.pid_speed.i * this.pid_speed.integral + this.pid_speed.d * d_err;
        // Mild aerodynamic/rolling cruise trim avoids switching between throttle and zero deadband
        const dragTrim = Math.min(0.26, 0.04 + 0.18 * Math.pow(Math.min(1.2, u / 65.0), 2));
        if (accel_cmd > -0.10) {
          target_throttle = Math.max(0.0, Math.min(1.0, dragTrim + accel_cmd * 0.45)) * long_avail;
          target_brake = 0;
        } else {
          target_throttle = 0;
          target_brake = Math.min(1.0, (-accel_cmd - 0.10) * 0.55) * long_avail;
        }
      }
    }

    // Sideslip stability guard: bleed brake at 3.8 deg to stop trail-brake snap oversteer,
    // while tightening throttle slip protection on Chaos jumps/rough terrain (3.8 deg vs 4.6 deg smooth track).
    if (_betaAbs > 3.8 * Math.PI / 180 && target_brake > 0) {
      const overB = Math.min(1.0, (_betaAbs - 3.8 * Math.PI / 180) / (8.5 * Math.PI / 180));
      target_brake *= (1.0 - 0.85 * overB);
    }
    const betaThrDeg = (flightFade < 0.99) ? 3.8 : (_isChaos ? 6.2 : 4.6);
    if (_betaAbs > betaThrDeg * Math.PI / 180 && target_throttle > 0) {
      const overT = Math.min(1.0, (_betaAbs - betaThrDeg * Math.PI / 180) / (9.0 * Math.PI / 180));
      target_throttle *= (1.0 - 0.92 * overT);
    }

    // Non-ABS Driver Threshold Modulation: keep peak braking slip near 12-14% instead of locking wheels
    const _wheelAbsOn = !!(this.Scfg && this.Scfg.absEnabled);
    if (!_wheelAbsOn && target_brake > 0.02) {
      let _maxSlip = kBrakeWorst;
      if (_maxSlip <= 0 && state.omega) {
        const _pickR = (ax) => {
          const t = this.Scfg && this.Scfg[ax] && this.Scfg[ax].tire;
          return (t && typeof t.R === 'number' && t.R > 0) ? t.R / 1000 : 0.28;
        };
        const _Rf = _pickR('front'), _Rr = _pickR('rear');
        const _au = Math.max(2.0, Math.abs(u));
        for (const _w of [['FL', _Rf], ['FR', _Rf], ['RL', _Rr], ['RR', _Rr]]) {
          const om = state.omega[_w[0]];
          if (typeof om !== 'number' || !isFinite(om) || om < 0) continue;
          const kp = (om * _w[1] - u) / _au;
          if (kp < 0 && -kp > _maxSlip) _maxSlip = -kp;
        }
      }
      if (_maxSlip > 0.125) {
        const _cut = Math.min(0.75, (_maxSlip - 0.125) / 0.22);
        target_brake *= (1.0 - _cut);
      }
    }

    // Asymmetric fast lift/attack actuator response (~25 ms snap lift, ~35 ms threshold brake hit)
    const tauThr = (target_throttle < this.last_throttle) ? 0.022 : 0.040;
    const tauBrk = (target_brake > this.last_brake) ? 0.030 : 0.045;
    let ctrl_throttle = this.last_throttle + (target_throttle - this.last_throttle) * Math.min(1.0, _dtStep / tauThr);
    let ctrl_brake = this.last_brake + (target_brake - this.last_brake) * Math.min(1.0, _dtStep / tauBrk);
    
    if (ctrl_throttle < 0.015) ctrl_throttle = 0;
    if (ctrl_brake < 0.015) ctrl_brake = 0;
    
    this.last_throttle = ctrl_throttle;
    this.last_brake = ctrl_brake;
    
    const qsD = (this.Scfg && this.Scfg.qs) || {};
    const drsVMin = (typeof qsD.drsVms === 'number' && isFinite(qsD.drsVms)) ? qsD.drsVms : 40.0;
    const ctrl_drs = !!(target && target.isDRS && u > drsVMin);
    const ctrl_abs = _wheelAbsOn;

    return { steer: ctrl_steer, throttle: ctrl_throttle, brake: ctrl_brake, drs: ctrl_drs, abs: ctrl_abs, target: target };
  }
}

/* M-2(G31-P6)：轮索引映射提为模块常量，避免每子步重复创建对象字面量 */
const WHEEL_IDX = { FL: 0, FR: 1, RL: 2, RR: 3 };

/* P26（M20，2026-10-17）· ISO 8608 路面等级的统一取值（三处舞台共用）。
   复用台架面板既有的选择：`S.road === "iso"` + `S.roadCls`（"A"~"H"）。
   S.road 缺省 "none" ⇒ 返回 null ⇒ 内核恒不加路面 ⇒ **逐位兼容**。
   ⚠ 用 `typeof S !== 'undefined'` 探测：本文件会被沙箱单独求值（M15b 教训）。 */
/* S15（M20，2026-10-17）· 车-墙碰撞（**冲量法**，纯函数便于单测）。
   ───────────────────────────────────────────────────────────────────────────
   旧实现：赛道出界只记**罚时 5 s + μ 降级**，`checkConeCollisions` 只是
   "去过一次就记 id"的 OBB 计数 ⇒ **完全没有碰撞动力学**（撞墙不减速、不反弹、
   不改变姿态，车会径直穿过缓冲区继续跑）。
   新：超出物理边界时施加冲量（法向反弹 + 切向摩擦 + 擦墙横摆扰动）。
   ⚠ **简化假设**：车体横向（st.v，车体 X 右）≈ 赛道法向。车头大致沿赛道方向时
     成立；横摆很大的退化工况方向可能不准，但速度修正会持续减小 |ey| ⇒ 自动收敛。
     精确解需要赛道切线/法向向量，属二期（真接触几何）。
   ⚠ **恢复系数 e < 1 ⇒ 碰撞一定耗能**（这是 M 段最硬的验收锚：不增能）。
   参数：`{restitution=0.2, friction=0.5, pushBack=0.6}`。 */
function applyWallCollision(st, ey, EDGE, p) {
  const pen = Math.abs(ey) - EDGE;
  if (!(pen > 0)) return false;
  const e = (p && typeof p.restitution === 'number') ? p.restitution : 0.2;
  const muW = (p && typeof p.friction === 'number') ? p.friction : 0.5;
  const push = (p && typeof p.pushBack === 'number') ? p.pushBack : 0.6;
  const outward = ey > 0 ? 1 : -1;
  const vLat = st.v || 0;
  if ((vLat * outward) > 0) {
    /* 仍在往外冲 ⇒ 法向反弹（e<1 耗能）+ 切向摩擦减速 + 擦墙横摆扰动 */
    st.v = -e * vLat;
    st.u = (st.u || 0) * Math.max(0.20, 1.0 - muW * 0.30);
    st.r = (st.r || 0) - outward * 0.22 * Math.abs(vLat);
  } else {
    /* 已在往回走但仍嵌在墙里 ⇒ 给一个向内的最小速度，防止卡住 */
    st.v = -outward * push;
  }
  return true;
}

function stageRoadIso(cfg) {
  const src = cfg || (typeof S !== 'undefined' ? S : null);
  return (src && src.road === 'iso') ? (src.roadCls || 'A') : null;
}

/* ────────────────────────────────────────────────────────────────────────────
   M5（2026-09-20）自由度口径校准 —— 名称与实现必须对得上

   类名 `VehicleDynamics15DOF` 是历史命名（README/手册第 16 章沿用）。实现的实际
   口径是：

     积分状态（16 个标量 / 10 个机械自由度）
       · 车身 6 DOF：X,Y,Z（世界位置）+ phi,theta,psi（欧拉角）
                     + u,v,w（体速）+ p,q,r（体角速度）
       · 车轮 4 DOF：omega{FL,FR,RL,RR}（自转角，state.omega）

     非积分量（代数/运动学从动，不是独立 DOF）
       · 车轮垂向：`tr_w = -(z_corner - z_road_w)`（本文件 step() 内）——车轮
         被**运动学地钉在路面上**，由 droop/bumpstop 钳位；`Fz` 由
         Kw·tr + 阻尼 + ARB + 缓冲块**代数**算出后作用到车身。
       · 结果：**没有非簧载质量的垂向惯性，也没有轮胎垂向柔度 DOF**；弹簧/阻尼
         力经 `F_susp` 直接进车身，不经过中间质量。

   因此"15-DOF"应理解为「6 车身 DOF + 4 轮自转 + 4 个运动学从动轮」，
   而不是「6 车身 + 4 非簧载垂向 + 4 轮自转」的教科书 15-DOF 形式。
   已知后果（登记于 INTENTIONAL_DIFFERENCES.md「15-DOF 口径」）：
     · 无轮跳共振/轮荷高频振荡能力（轮胎与簧下质量的 10~16Hz 模态缺失）；
     · 过路肩/减速带时车轮不"脱开"路面，只由 droop 行程钳位表达；
     · 车身与路面之间是"弹簧+阻尼+缓冲块"单链，无轮胎垂向弹簧串联。
   若要升级为真 15-DOF，须为每轮引入 zw/vw 状态 + 非簧载质量 + 轮胎垂向刚度/阻尼
   （并重标 test_lap_15dof / proving_ground 全部阈值）——属独立立项，不在本轮。
   ──────────────────────────────────────────────────────────────────────────── */

class VehicleDynamics15DOF {
  static _sampleSweepInline(sw, tr, key) {
    if (!sw || !sw.rows || !sw.rows.length) return null;
    const rows = sw.rows;
    if (tr <= rows[0].tr) return rows[0][key];
    if (tr >= rows[rows.length - 1].tr) return rows[rows.length - 1][key];
    for (let k = 1; k < rows.length; k++) {
      if (tr <= rows[k].tr) {
        const t = (tr - rows[k - 1].tr) / ((rows[k].tr - rows[k - 1].tr) || 1e-9);
        const a = rows[k - 1][key], b = rows[k][key];
        return (a === null || b === null || a === undefined || b === undefined) ? null : a + (b - a) * t;
      }
    }
    return rows[rows.length - 1][key];
  }

  static _heave3rdForceInline(axState, trL_m, trR_m, dtrL_ms, dtrR_ms) {
    if (!(axState && axState.arch !== "direct" && axState.heave3rd && axState.heave3rd.enabled)) return 0;
    const h = axState.heave3rd;
    const mr = (typeof h.mr === "number" && isFinite(h.mr) && h.mr > 0) ? h.mr : 0.85;
    const mr2 = mr * mr;
    const kh = Math.max(0, (h.kS || 0) * 1000) * mr2;
    const zh = 0.5 * (trL_m + trR_m);
    const dzh = 0.5 * (dtrL_ms + dtrR_ms);
    const gap = Math.max(0, (h.gapMm || 0) / 1000);
    const engaged = (gap <= 0) || (zh > gap);
    const defl = (gap <= 0) ? zh : Math.max(0, zh - gap);
    const cEff = ((dzh >= 0 ? (h.cB || 0) : (h.cR || 0)) * 1000) * mr2;
    return 0.5 * (kh * defl + (engaged ? cEff * dzh : 0));
  }

  static _arbRateInline(mrArb, state) {
    if (!state || !state.arb || !(state.arb.d > 0.5) || !state.hp || !state.hp.LCA_F || !state.hp.LBJ) {
      return { k: 0, J: 0, kt: 0, di: 0 };
    }
    const d = state.arb.d;
    const w = Math.max(0, state.arb.wall || 0);
    const di = w > 0 ? Math.max(0, d - 2 * w) : 0;
    const J = Math.PI * (Math.pow(d, 4) - Math.pow(di, 4)) / 32;
    const F = state.hp.LCA_F, B = state.hp.LBJ, t = state.arb.t || 0;
    const P0 = [F[0] + (B[0] - F[0]) * t, F[1] + (B[1] - F[1]) * t, F[2] + (B[2] - F[2]) * t];
    const xa = P0[0], ay = F[1] + (state.arb.dy || 0), a = ay - P0[1];
    const L = 2 * xa;
    const kt = (state.arb.G || 0) * J / (L || 1e-9);
    const k = (a && Math.abs(a) > 1e-9) ? (kt / (a * a) * mrArb * mrArb) : 0;
    return { k, J, kt, a, L, di };
  }

  constructor(S_config, SIM_data, initSpeedMs = 0) {
    const _isSnap = !!(S_config && S_config._isSnapshot === true && S_config.S);
    if (_isSnap) {
      this._isSnapshot = true;
      this._snapshot = S_config;
      this._envDefaults = S_config.envDefaults || null;
      if (arguments.length === 2 && typeof SIM_data === 'number') {
        initSpeedMs = SIM_data;
      }
      S_config = S_config.S;
      SIM_data = this._snapshot.SIM || {};
    } else {
      this._isSnapshot = false;
      this._snapshot = null;
      this._envDefaults = null;
    }
    this.S = S_config;
    this.SIM = SIM_data;
    
    this.m = Math.max(150, S_config.mTotal || 1000);
    this.wb = (S_config.wb || 2600) / 1000;
    /* a = CG→前轴距离、b = CG→后轴距离。M5（2026-09-20）修复：
       旧值 `this.wb * 0.46` 是从（当时前后对调的）准静态内核抄来的口径错误值，
       使 Fz0_F = m·g·(b/wb) 把后轴静载份额给了前轴（formula 预设 45.3% ↔ 54.7%
       整体反了）。现按两轴簧载点质量模型就地推导，与 03-mechanism/chassis.py 同源：
         a = L·m_r/(m_f+m_r)、b = L·m_f/(m_f+m_r)
       缺 mS 的测试桩回落 0.46（旧行为）。 */
    {
      const _mf = (S_config.front && S_config.front.mS) || 0;
      const _mr = (S_config.rear && S_config.rear.mS) || 0;
      this.a = (_mf + _mr) > 0 ? this.wb * (_mr / (_mf + _mr)) : this.wb * 0.46;
    }
    this.b = this.wb - this.a;
    /* M5：按胎宽配平的轴侧偏刚度系数 k = W_axle / mean(W_f, W_r)，喂给
       magicFormula 的 axleScale（见该方法注释）。等宽/缺字段 ⇒ 1，旧行为不变。 */
    {
      const _wf = (S_config.front && S_config.front.tire) ? S_config.front.tire.W : null;
      const _wr = (S_config.rear && S_config.rear.tire) ? S_config.rear.tire.W : null;
      if (typeof _wf === 'number' && isFinite(_wf) && _wf > 0 &&
          typeof _wr === 'number' && isFinite(_wr) && _wr > 0) {
        const _ref = 0.5 * (_wf + _wr);
        this.kW_F = _wf / _ref;
        this.kW_R = _wr / _ref;
      } else {
        this.kW_F = 1.0; this.kW_R = 1.0;
      }
    }
    this.h_cg = (S_config.hcg || 350) / 1000;
    
    const hF = (S_config.front && S_config.front.hp && S_config.front.hp.WC) ? S_config.front.hp.WC : [750,0,300];
    const hR = (S_config.rear && S_config.rear.hp && S_config.rear.hp.WC) ? S_config.rear.hp.WC : [750,0,300];
    this.tF = Math.abs(hF[0] * 2) / 1000;
    this.tR = Math.abs(hR[0] * 2) / 1000;

    this.tireF = S_config.front ? S_config.front.tire : { R:330, W:280 };
    this.tireR = S_config.rear ? S_config.rear.tire : { R:330, W:280 };
    this.ReF = (this.tireF.R || 330) / 1000;
    this.ReR = (this.tireR.R || 330) / 1000;
    
    /* ── S1（M20，2026-10-17）· 惯量同源 ────────────────────────────────────
       旧式 `I_yaw = I_pitch + I_roll` 是**平面薄板的垂直轴定理**，对三维车体不成立：
         Izz      = Σm(x²+y²)
         Ixx+Iyy  = Σm[(y²+z²)+(x²+z²)] = Izz + 2Σm·z²
       即两者差 2Σm·z² > 0。实测（formula/FSAE，m=235、wb=1550）：
         旧式 I_yaw = 162.94 kg·m²   vs   部件清单 Izz = 68.78 kg·m²  ⇒ **偏大 137%**
         k_z/L = 0.537（行业带 0.30~0.36）⇒ 横摆响应被系统性算钝。
       现改三档解析，与引擎 `mass_properties.resolve_yaw_inertia` 及 TPHYS
       （09-track.js）同一真源：① 显式给定 → 用它；② 与 FSAE 口径吻合 → 部件清单；
       ③ 其余车型 → 保留旧经验式**并标明来源**（GT3/Baja 数值逐位不变）。
       ⚠ 用 `typeof fsaeMassProps === 'function'` 特性探测而非硬调用：
          本文件可能被单独加载的沙箱求值，硬调用会 ReferenceError（M15b 教训）。
       ⚠ 注意 `C_yaw_damp = I_yaw·0.75` 的时间常数 τ = I_yaw/C = 1/0.75 s，
          **与 I_yaw 无关** ⇒ 本改动不改变人工横摆阻尼的时间常数，只改变
          同样力矩下的角加速度（I_yaw 变小 ⇒ 转向响应变快，这正是修正目的）。 */
    {
      const _wbMm = Number(S_config.wb) || 0;
      let _decIz = 0;
      if (typeof S_config.iz_kg_m2 === 'number' && S_config.iz_kg_m2 > 0) _decIz = S_config.iz_kg_m2;
      else if (typeof S_config.Izz === 'number' && S_config.Izz > 0) _decIz = S_config.Izz;
      const _snapInert = (this._snapshot && this._snapshot.derived) ? this._snapshot.derived.inertia : null;
      if (_decIz > 0) {
        /* 只声明了 Izz 时，Ixx/Iyy 仍走经验式（与引擎单解析 Izz 的口径一致） */
        this.I_pitch = this.m * (this.wb * 0.42) ** 2;
        this.I_roll = this.m * ((this.tF + this.tR) * 0.22) ** 2;
        this.I_yaw = _decIz;
        this.inertiaSrc = 'declared';
      } else if (_snapInert && typeof _snapInert.Izz === 'number' && _snapInert.Izz > 0) {
        this.I_pitch = _snapInert.Ixx;
        this.I_roll = _snapInert.Iyy;
        this.I_yaw = _snapInert.Izz;
        this.inertiaSrc = _snapInert.src || 'inventory:fsae';
      } else if (typeof fsaeMassProps === 'function'
                 && Math.abs(this.m - 235) <= 1.5 && Math.abs(_wbMm - 1550) <= 5) {
        const _mp = fsaeMassProps();
        this.I_pitch = _mp.Ixx;   // 绕 X（横向）→ 俯仰
        this.I_roll = _mp.Iyy;    // 绕 Y（纵向）→ 侧倾
        this.I_yaw = _mp.Izz;     // 绕 Z（垂向）→ 横摆
        this.inertiaSrc = 'inventory:fsae';
      } else {
        this.I_pitch = this.m * (this.wb * 0.42) ** 2;
        this.I_roll = this.m * ((this.tF + this.tR) * 0.22) ** 2;
        this.I_yaw = this.I_pitch + this.I_roll;
        this.inertiaSrc = 'empirical:legacy';
      }
    }
    this.Iw = Math.max(0.35, 1.2 * (this.m / 1250)); // Wheel rotational inertia (kg*m^2)
    
    this.Fz0_F = (this.m * 9.81 * (this.b / this.wb)) / 2.0;
    this.Fz0_R = (this.m * 9.81 * (this.a / this.wb)) / 2.0;
    
    const mrF = Math.abs(SIM_data && SIM_data.mrRefF) || Math.abs(S_config.front.mr || 0.75);
    const mrR = Math.abs(SIM_data && SIM_data.mrRefR) || Math.abs(S_config.rear.mr || 0.78);
    const kS_F = S_config.front ? S_config.front.kS : 60;
    const kS_R = S_config.rear ? S_config.rear.kS : 65;
    const cR_F = S_config.front ? S_config.front.cR : 3.5;
    const cR_R = S_config.rear ? S_config.rear.cR : 4.0;
    // P2b（2026-09-02）：压缩阻尼 cB 独立接线。此前 UI 的 BUMP DAMP 滑块（cB）是
    // 死控件——15-DOF 单系数 Cw（仅源自回弹 cR）压缩/回弹不分。缺省 cB??cR：
    // 无 cB 字段的旧请求退化为压缩=回弹同系数，行为不变。
    const cB_F = S_config.front ? (S_config.front.cB ?? S_config.front.cR ?? 3.5) : 3.5;
    const cB_R = S_config.rear ? (S_config.rear.cB ?? S_config.rear.cR ?? 4.0) : 4.0;

    this.Kw_F = (kS_F * 1000) * (mrF * mrF);
    this.Kw_R = (kS_R * 1000) * (mrR * mrR);
    this.Cw_F = (cR_F * 1000) * (mrF * mrF);   // 回弹（rebound）阻尼 N·s/m
    this.Cw_R = (cR_R * 1000) * (mrR * mrR);
    this.CwB_F = (cB_F * 1000) * (mrF * mrF);  // 压缩（bump）阻尼 N·s/m
    this.CwB_R = (cB_R * 1000) * (mrR * mrR);

    /* 2026-11-19（P35 统一）：防倾杆刚度改走**机构侧同一实现** `arbRate()` ——
       管扭转 G·J/L ÷ 力臂² × 运动比²，不再用 K1 自己那套 `d⁴ × 0.05` 硬编码系数。
       此前同一根杆在两条路径上刚度不同（gt3 d=28：物理 ≈63 kN/m vs 旧式 ≈31 kN/m），
       改材料/力臂在 K1 里毫无反应。现在只有**一个**公式。
       `S_config.arbModel === 'legacy'` 可退回旧式（仅用于 A/B 对比与回退验证）。 */
    const _arbK = (axleState, mr, derivedKey) => {
      if (!axleState || !axleState.arb || !(axleState.arb.d > 0)) return 0;
      const legacy = axleState.arb.d ** 4 * 0.05;
      if (S_config.arbModel === 'legacy') return legacy;
      const _der = (this._snapshot && this._snapshot.derived) ? this._snapshot.derived : null;
      if (_der && typeof _der[derivedKey] === 'number' && isFinite(_der[derivedKey])) {
        return _der[derivedKey];
      }
      const rateFn = (typeof arbRate === 'function') ? arbRate : VehicleDynamics15DOF._arbRateInline;
      try {
        const r = rateFn(mr, axleState);
        return (r && isFinite(r.k) && r.k > 0) ? r.k * 1000.0 : 0;   // N/mm → N/m
      } catch (e) { return legacy; }
    };
    this.K_arb_F = _arbK(S_config.front, mrF, 'kArbF');
    this.K_arb_R = _arbK(S_config.rear, mrR, 'kArbR');

    // Roll Moment Arm: distance from sprung CG to physical roll axis
    const h_rc_f = (SIM_data && SIM_data.rcH_F !== null && SIM_data.rcH_F !== undefined ? SIM_data.rcH_F : 50) / 1000;
    const h_rc_r = (SIM_data && SIM_data.rcH_R !== null && SIM_data.rcH_R !== undefined ? SIM_data.rcH_R : 65) / 1000;
    const h_roll_axis = (h_rc_f + h_rc_r) / 2;
    this.h_rc_f_init = h_rc_f;
    this.h_rc_r_init = h_rc_r;
    /* 2026-11-19（P35 统一）：侧倾力臂用**簧载质心高** `hs`，不是整车质心高 `hcg`。
       物理上侧倾的是簧上质量；簧下质量不随车身滚转（本模型里它只有垂向 DOF）。
       用整车质心会系统性错配——formula 预设 hs=285 vs hcg=270，差 5.6%。
       无 `hs` 时回退 hcg ⇒ 旧行为。 */
    const h_roll_src = (S_config.hs !== undefined && S_config.hs !== null && isFinite(S_config.hs))
      ? S_config.hs : this.h_cg * 1000;
    this.h_roll_arm = Math.max(0.06, h_roll_src / 1000 - h_roll_axis);
    /* P33 侧向（2026-11-19）：侧倾轴高要留到 step() 里算簧下横向分量，挂到实例上 */
    this.h_roll_axis = h_roll_axis;
    /* 线 B · B2：柔度转向系数（rad/N）。deg/1000N → rad/N */
    const _compF = (S_config && S_config.front && isFinite(S_config.front.compSteerDegPerKN))
      ? S_config.front.compSteerDegPerKN : 0.4;
    const _compR = (S_config && S_config.rear && isFinite(S_config.rear.compSteerDegPerKN))
      ? S_config.rear.compSteerDegPerKN : 0.4;
    this.kCompSteer_F = _compF * Math.PI / 180 / 1000;
    this.kCompSteer_R = _compR * Math.PI / 180 / 1000;
    /* Phase 4.5：制动纵向顺应束角 (longCompToeDegPerKN) 与侧向外倾柔度退化 (camberCompDegPerKN) */
    const _lCompF = (S_config && S_config.front && isFinite(S_config.front.longCompToeDegPerKN))
      ? S_config.front.longCompToeDegPerKN : 0.0;
    const _lCompR = (S_config && S_config.rear && isFinite(S_config.rear.longCompToeDegPerKN))
      ? S_config.rear.longCompToeDegPerKN : 0.0;
    const _cCompF = (S_config && S_config.front && isFinite(S_config.front.camberCompDegPerKN))
      ? S_config.front.camberCompDegPerKN : 0.0;
    const _cCompR = (S_config && S_config.rear && isFinite(S_config.rear.camberCompDegPerKN))
      ? S_config.rear.camberCompDegPerKN : 0.0;
    this.kLongCompToe_F = _lCompF * Math.PI / 180 / 1000;
    this.kLongCompToe_R = _lCompR * Math.PI / 180 / 1000;
    this.kCamberComp_F = _cCompF * Math.PI / 180 / 1000;
    this.kCamberComp_R = _cCompR * Math.PI / 180 / 1000;
    this._FyPrev = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this._FxLongPrev = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this._FBodyLongPrev = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this._FBodyLatPrev = { FL: 0, FR: 0, RL: 0, RR: 0 };
    /* 2026-11-19：供 20-lat-bench 的解析侧倾锚读取（P33 侧向翻默认后需要） */
    this.rollInertiaOn = (S_config && S_config.rollInertia !== false);
    this.rTireM = (S_config && S_config.tire && isFinite(S_config.tire.R)) ? S_config.tire.R / 1000 : 0.26;
    
    /* P0（M20）· 性能埋点计数器（整数自增，零开销） */
    this._simStat = { steps: 0, subSteps: 0, roadQueries: 0 };
    /* S3（M20）· 累积行驶距离（m）——ISO 8608 是**空间**谱，路面固定在地上，
       后轴经过的是前轴 wb 之前的位置（比"时间延迟 L/v"更严格：后者只在匀速下成立）。 */
    this._roadS = 0;
    /* S2（M20）· 轮胎松弛状态（一阶滞后）。
       alphaLat/kappaLat = 胎面"实际"滑移（喂给轮胎模型）；_alphaSt/_kappaSt = 本子步
       算出的几何目标值。开关 `S.tireRelax === false` 可关闭（默认开启）。 */
    this.alphaLat = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this.kappaLat = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this._alphaSt = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this._kappaSt = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this.relaxOn = !(S_config && S_config.tireRelax === false);
    /* S2(b)：回正力矩拖距（m）。机械拖距 = 主销后倾拖距（实车 20~40 mm）；
       气动拖距 = 接地印痕变形导致的力心后移（峰值约 0.05~0.08 m，随侧偏角衰减）。 */
    this.alignOn = !(S_config && S_config.tireAlign === false);
    this.trailMech = (S_config && typeof S_config.trailMechM === 'number' && S_config.trailMechM > 0)
      ? S_config.trailMechM : 0.025;
    this.trailPneu0 = (S_config && typeof S_config.trailPneu0M === 'number' && S_config.trailPneu0M > 0)
      ? S_config.trailPneu0M : 0.060;
    /* S2(c)（M20，2026-10-17）· 人工横摆阻尼 C_yaw_damp = I_yaw · yawDampK。
       ⚠ 这是**补偿器不是物理**：它存在的唯一理由是"无轮胎松弛 + 无回正力矩"时
         横摆缺天然阻尼。其时间常数恒为 τ = I_yaw/C = 1/yawDampK 秒（与 I_yaw 无关）。
       **实测（physics_audit I 段扫描，S2(a)(b) 落地后）**：
         yawDampK 从 0.75 退到 0.00，六种工况全部稳定——
           自由衰减 r_end ≈ 5e-17（收敛到 0）、稳态符号翻转 0 次（无持续振荡）、
           T63 恒为 41 ms、稳态 |r| 仅变 1.58%。
       ⇒ 轮胎侧偏力本身 + 回正力矩已提供**全部**横摆阻尼；0.75 是**重复计入**，
         它人为压制横摆（等效给车加了一个 1.33 s 的额外衰减）。故缺省改为 **0**。
       ⚠ 保留通道：若未来某工况出现横摆振荡，可设 `S.yawDampK` 临时调回 0.75。 */
    this.yawDampK = (S_config && typeof S_config.yawDampK === 'number' && isFinite(S_config.yawDampK))
      ? S_config.yawDampK : 0.0;
    /* S6（M20，2026-10-17）· 转向系统动力学。
       `ctrl.steer` 是**驾驶员/控制器给出的指令**（度），真实车要经转向柱 → 齿条 →
       横拉杆 → 车轮，有惯量、扭转柔性、助力阀响应（实车指令→齿条约 50~100 ms）。
       旧实现把指令**直接**当车轮转角用 ⇒ 打方向的瞬间轮胎立刻到位，
       这是开环阶跃 T63 只有 41 ms（真实车 150~350 ms）的主要成因（P27）。
       现插一阶滞后：steerActual →(τ)→ 前轮实际转角。
       **τ 选档依据（audit J 段实测扫描）**：
         τ=0 ⇒ T63 41 ms / 超调 16.7%　τ=0.05 ⇒ 80 ms / **4.8%**　τ=0.20 ⇒ 209 ms / 3.3%
       只有 τ=0.20 能把 T63 顶进真实带(150~350 ms)，但**那是"驾驶员反应"量级，不是机械
       量级**——实车转向柱→齿条→车轮约 50~100 ms。取 **τ = 0.05 s**（机械部分真实值）：
       闭环里 MPC(15-mpc.js) 自身的 0.10 s 低通代表控制器/人，两者叠加后总响应
       ≈0.15 s ⇒ 有效 T63 落入真实带。把机械与人为混在一个 τ 里物理上不诚实。
       ⚠ 与控制器侧的速率限/低通**不重复**：MPC 与 Stanley(11-stages.js:223) 的限幅是
         "手速上限"（人打方向盘的极限），本项是"齿条到车轮的传递"。
       ⚠ 副作用（好的）：超调 16.7%→4.8% —— 原先的大超调是"指令瞬间到位"的假象。 */
    this.steerActual = 0.0;
    this.steerTau = (S_config && typeof S_config.steerTauS === 'number'
                     && isFinite(S_config.steerTauS) && S_config.steerTauS >= 0)
      ? S_config.steerTauS : 0.05;
    /* P28（M20，2026-10-17）· 俯仰/侧倾人工阻尼系数 —— **已退到 0**。
       与已移除的 `C_yaw_damp` 同类（`k·√(K·I)` 形式的经验阻尼），而减振器力
       `calcDamper(dtr)` 已经在 `Fz` 里提供了真实的俯仰/侧倾阻尼。
       **实测（audit K 段扫描 + 本轮对照探针）**：
         k: 0 → 0.45 → 5.0 时，阶跃后 φ 的变化只有 **1e-7 ~ 5e-6 量级**
         （φ −5.2029206397e-3 → −5.2033308479e-3 → −5.2074730442e-3）；
         要到 k=50 才开始明显影响（φ −9.4e-3、p −0.34）。
       ⇒ 在 0~0.45 的**正常工作区间内这两行几乎是死代码**，减振器阻尼远大于它。
         故缺省改为 0（让代码诚实：不再留无作用的"看起来有物理"的项）。
       ⚠ 通道保留（S.pitchDampK / S.rollDampK），若某工况出现俯仰/侧倾振荡可临时调回。 */
    this.pitchDampK = (S_config && typeof S_config.pitchDampK === 'number' && isFinite(S_config.pitchDampK))
      ? S_config.pitchDampK : 0.0;
    this.rollDampK = (S_config && typeof S_config.rollDampK === 'number' && isFinite(S_config.rollDampK))
      ? S_config.rollDampK : 0.0;
    /* ── S13（M20，2026-10-17）· 真 15-DOF：簧下质量 + 轮胎垂向柔度 ──────────
       旧口径（本文件 :291-317 自认）：车轮被**运动学钉在路面上**，
       `tr = z_road − z_corner` 是代数量，`Fz` 由"弹簧+阻尼+ARB+缓冲块"直接算出后
       作用到车身 ⇒ **没有非簧载质量的垂向惯性，也没有轮胎垂向柔度 DOF**。
       已知后果：10~16 Hz 轮跳模态缺失；过路肩/减速带车轮不"脱开"路面。
       新：每轮引入 2 个状态（接地点高度 zw、速度 vzw），轮胎用**穿透量**接触模型
       （同台架 04-dynamics.js:138-144 的 `fz = kT·pen + cT·(żr − żw)`），
       悬挂力作用在簧上与簧下之间。
       ⚠ **默认开启**（2026-11-19 Phase B 转正）：`S.wheelDof === false` 才关闭。
         关闭时逐位复现转正前行为（`physics_audit` 用特征化锚钉住），可随时回退。
       ⚠ 参数：mU（非簧载质量/角，kg）、kT（轮胎垂向刚度 N/mm）、
         cT（轮胎垂向阻尼，由阻尼比 ζ 推导，缺省 0.06）。 */
    this.wheelDof = !(S_config && S_config.wheelDof === false);
    this._tcsEstimate = undefined;
    this._launchTimer = 0;
    this._launchEngaged = false;
    const _snapLp = (this._snapshot && this._snapshot.derived) ? this._snapshot.derived.launchProf : null;
    this._launchProf = (S_config && S_config.launchActive === true)
      ? (S_config.launchCfg || _snapLp || (typeof LAUNCH_MODES !== "undefined" ? (LAUNCH_MODES[S_config.launchMode || "f1_clutch_launch"] || null) : null))
      : null;
    const _ptSpecInit = (this._snapshot && this._snapshot.ptSpec)
      ? this._snapshot.ptSpec
      : ((S_config && S_config._ptSpec) ? S_config._ptSpec : null);
    const _ptStateInit = (this._snapshot && this._snapshot.ptState)
      ? this._snapshot.ptState
      : ((S_config && S_config._ptState) ? S_config._ptState : null);
    if (typeof POWERTRAIN !== "undefined" && (_ptSpecInit || this._isSnapshot)) {
      if (typeof POWERTRAIN.create === "function") {
        const _spUse = _ptSpecInit || POWERTRAIN.spec || POWERTRAIN.defaultSpec();
        this._pt = POWERTRAIN.create(_spUse, _ptStateInit);
        this._ptIsPrivate = true;
      } else {
        this._pt = POWERTRAIN;
        this._ptIsPrivate = false;
      }
    } else {
      this._pt = (typeof POWERTRAIN !== "undefined") ? POWERTRAIN : null;
      this._ptIsPrivate = false;
    }
    /* ★ 2026-11-20 · 轮胎包络开关（见 _envelopeRoadZ）。默认开启；
       `S.tireEnvelope === false` 回到逐点接触（历史行为，逐位可比）。
       `S.envelopeProbes` 给探针数：**缺省 5**。⚠ 不能用 3 —— Hann 窗在 ±1 处
       权重为 0，三点退化成"只看中心点"，包络等于没开（本轮实踩，ON 与 OFF 逐位相同）。 */
    this.tireEnvelope = !(S_config && S_config.tireEnvelope === false);
    this.envelopeProbes = (S_config && typeof S_config.envelopeProbes === 'number' && S_config.envelopeProbes >= 1)
      ? Math.min(9, Math.round(S_config.envelopeProbes)) : 5;
    this.zw = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this.vzw = { FL: 0, FR: 0, RL: 0, RR: 0 };
    this._zRoadPrev = { FL: 0, FR: 0, RL: 0, RR: 0 };
    /* ★ 2026-11-20 · 四轮接触状态（事件驱动）。落地事件（离地→接地）用它判定，
       避免"每一步都当新落地"从而反复施加冲量。初始接地（开局按静平衡预压缩）。 */
    this.contact = { FL: true, FR: true, RL: true, RR: true };
    this.mU_f = (S_config && S_config.front && typeof S_config.front.mU === 'number' && S_config.front.mU > 0)
      ? S_config.front.mU : 12.0;
    this.mU_r = (S_config && S_config.rear && typeof S_config.rear.mU === 'number' && S_config.rear.mU > 0)
      ? S_config.rear.mU : 12.0;
    /* P30-a（2026-11-19）：预设把 kT 平铺在**轴级**（02-presets.js:38 `mU:12, kS:105, kT:180`），
       而 `S[axle].tire` 只有 `{R,W,rim,disc,label}`——**没有 kT**。旧实现只读 `.tire.kT`
       ⇒ 四款预设的 120~280 N/mm 全被忽略、恒回退 260。读法改为三级：
       `.tire.kT`（tire-lab 覆盖层）> 轴级 `kT`（预设真源）> 260（旧缺省）。
       `wheelDof` 关闭时 kT 不被消费 ⇒ 本修复对旧行为逐位兼容。 */
    const _kTAxle = (ax) => {
      const a = S_config && S_config[ax];
      const t = a && a.tire && a.tire.kT;
      if (typeof t === 'number' && t > 0) return t;
      const k = a && a.kT;
      return (typeof k === 'number' && k > 0) ? k : 260;
    };
    this.kT_f = _kTAxle('front') * 1000.0;
    this.kT_r = _kTAxle('rear') * 1000.0;
    /* 轮胎垂向阻尼：cT = 2·ζ·√(kT·mU)，ζ 缺省 0.06（轮胎垂向阻尼比典型 0.05~0.1） */
    const _zeta = (S_config && typeof S_config.tireDampRatio === 'number' && S_config.tireDampRatio > 0)
      ? S_config.tireDampRatio : 0.06;
    this.cT_f = 2.0 * _zeta * Math.sqrt(this.kT_f * this.mU_f);
    this.cT_r = 2.0 * _zeta * Math.sqrt(this.kT_r * this.mU_r);

    /* ── A4（2026-11-19）· 质量拆分：簧载 / 非簧载 ──────────────────────────
       旧口径：车身用 mTotal（= 含簧下），簧下质量只提供惯性、不提供重力。
       S13 打开后簧下惯性被**数了两次**（mTotal 里一次 + 轮上 mU 一次），
       而重量全由弹簧承担 ⇒ 总重与静载自洽，但**簧上模态频率偏低**。
       探针实测（web/test/mass_split_probe.cjs，四预设）：实测 heave 频率贴
       "总质量 + 弹簧/轮胎串联"口径（0.8~3.9%），与簧载口径差 11~22% ⇒ 拆分。
       拆法：车身垂向用 mSprung、簧下方程补 mU·g；**平面方程保持 mTotal**
       （纵横向总惯性本来就是对的，簧下随车一起平移）。 */
    this.mSprung = Math.max(50, this.m - 2 * (this.mU_f + this.mU_r));
    /* 弹簧预压（设计位 = 静平衡位）：S13 开时按簧载口径；关时沿用总口径（逐位兼容）。
       注意 Fz0_F/Fz0_R 本身**不改**——那是轮胎额定载荷（接触力口径，= 簧载/4 + mU·g）。 */
    this.FzSprF = (this.mSprung * 9.81 * (this.b / this.wb)) / 2.0;
    this.FzSprR = (this.mSprung * 9.81 * (this.a / this.wb)) / 2.0;

    this.state = {
      X: 0, Y: 0, Z: 0,           // World Position (m): X (Right), Y (Forward), Z (Up)
      phi: 0, theta: 0, psi: 0,   // Euler Angles (rad): Roll (Y), Pitch (X), Yaw (Z)
      u: initSpeedMs, v: 0, w: 0, // Body Velocities (m/s): u (Forward +Y), v (Right +X), w (Up +Z)
      p: 0, q: 0, r: 0,           // Body Angular Rates (rad/s): p (Roll), q (Pitch), r (Yaw)
      omega: { 
        FL: initSpeedMs / this.ReF, 
        FR: initSpeedMs / this.ReF, 
        RL: initSpeedMs / this.ReR, 
        RR: initSpeedMs / this.ReR 
      }
    };
    
    this.telemetry = { 
      Fz: { FL: this.Fz0_F, FR: this.Fz0_F, RL: this.Fz0_R, RR: this.Fz0_R },
      /* 阻尼力（悬挂力的一部分，不含弹簧/ARB/缓冲块）。
         用途：阻尼器接线测试与台架对照；S13 转正后 Fz 是接触力，不能用 Fz 差分取阻尼。 */
      Fdamp: { FL: 0, FR: 0, RL: 0, RR: 0 }, 
      Fx: { FL: 0, FR: 0, RL: 0, RR: 0 }, 
      Fy: { FL: 0, FR: 0, RL: 0, RR: 0 }, 
      tr: { FL: 0, FR: 0, RL: 0, RR: 0 },
      camber: { FL: -2.8, FR: -2.8, RL: -1.8, RR: -1.8 },
      toe: { FL: 0, FR: 0, RL: 0, RR: 0 },
      z_road: { FL: 0, FR: 0, RL: 0, RR: 0 },
      isKerb: { FL: false, FR: false, RL: false, RR: false },
      alpha: { FL: 0, FR: 0, RL: 0, RR: 0 }, 
      kappa: { FL: 0, FR: 0, RL: 0, RR: 0 },
      absActive: { FL: false, FR: false, RL: false, RR: false },
      ax: 0, ay: 0, az: 0,
      aero: { downF_f: 0, downF_r: 0, downF: 0, drag: 0, geF: 1, geR: 1, hF: 0.11, hR: 0.11, drs: false },
      events: { bottomOut: { FL: 0, FR: 0, RL: 0, RR: 0, chassis: 0 }, scrapes: 0 }
    };
  }

  /* G23-P1b：解析轮胎标定参数（与引擎 src/api/v3models.py 的 TireParams 缺省一致，
     该缺省是 test_dom.js 里的【双端对拍锚】，不得漂移）。
     G24：缺省值已换为真实 GT3 光头胎量级（μ=5250/3500=1.50、By=20 ⇒ 峰值侧偏角
     8.27°），与引擎侧同步修正；旧占位值 8000/9 使峰值落在 17.87°，车需侧滑到
     18° 才拿到满拓地力，导致深度不足转向。
     数据源优先级：SIM.tireCalib（由 applyTireCalib 写入，即 /api/v3/tire/fit 辨识结果）
     → 引擎缺省。Ey 单独存于 SIM.tireCalibEy（03-mechanism.js 注释就写了
     “仅赛道瞬态用”、09-track.js 也确实在发给引擎，但前端实时引擎从未消费）。
     逐项校验：非法值（NaN / FzNom≤0 / By≤0）沿链逐项下探（标定→自定义→缺省），
     不整体报废。
     G29（2026-09-04）：优先级链插入 SIM.userTire（轮胎工坊自定义参数，14-tire-lab.js
     写入）；实测标定仍最高。缺省 D 表未动，test_dom.js:217 正则锁与 tphys_parity 不受影响。 */
  resolveTireParams(axle) {
    /* Ls = 侧偏松弛长度 m（S2，M20 2026-10-17）。缺省 0.35 与引擎 v3models.py:404
       `Ls: float = 0.35` 及 TPHYS 09-track.js:92 同值。
       Phase 4.4：支持分轴独立配方（SIM.tireCalibF/R → S[axle].tire.mf → SIM.userTireF/R），
       未配置分轴来源时按轴无缝回落全局 SIM.tireCalib → SIM.userTire → D。 */
    const D = { Fy0: 5250.0, By: 20.0, Cy: 1.2, Ey: -0.5, FzNom: 3500.0, LS: 0.10, Cg: 6.0, Ls: 0.35 };
    const axKey = (axle === 'front' || axle === 'rear') ? axle : null;
    const tc = (this.SIM && this.SIM.tireCalib) ? this.SIM.tireCalib : null;
    const tcAx = (axKey && this.SIM) ? (axKey === 'front' ? this.SIM.tireCalibF : this.SIM.tireCalibR) : null;
    const stAx = (axKey && this.S && this.S[axKey] && this.S[axKey].tire && this.S[axKey].tire.mf) ? this.S[axKey].tire.mf : null;
    const utAx = (axKey && this.SIM) ? (axKey === 'front' ? this.SIM.userTireF : this.SIM.userTireR) : null;
    const ut = (this.SIM && this.SIM.userTire) ? this.SIM.userTire : null;   // G29 轮胎工坊
    const pick = (k, minExclusive) => {
      const ok = v => (typeof v === 'number' && isFinite(v) &&
                       (minExclusive === undefined || v > minExclusive));
      if (tcAx && ok(tcAx[k])) return tcAx[k]; // ① 分轴实测标定最高
      if (tc && ok(tc[k])) return tc[k];       // ② 整车实测标定次之
      if (stAx && ok(stAx[k])) return stAx[k]; // ③ 分轴 S[axle].tire.mf
      if (utAx && ok(utAx[k])) return utAx[k]; // ④ 分轴工坊 SIM.userTireF/R
      if (ut && ok(ut[k])) return ut[k];       // ⑤ G29 共享工坊 SIM.userTire
      return D[k];                             // ⑥ 引擎缺省（对拍锚，不改值）
    };
    const FzNom = pick('FzNom', 0), By = pick('By', 0), Fy0 = pick('Fy0');
    const eySimAx = (axKey && this.SIM) ? this.SIM[axKey === 'front' ? 'tireCalibEyF' : 'tireCalibEyR'] : NaN;
    const eySim = (this.SIM && typeof this.SIM.tireCalibEy === 'number') ? this.SIM.tireCalibEy : NaN;
    const Ey = isFinite(eySimAx) ? eySimAx : ((isFinite(eySim) && !stAx && !tcAx) ? eySim : pick('Ey'));
    const p = {
      Fy0, FzNom, By, Cy: pick('Cy'), Ey,
      LS: Math.max(0.0, Math.min(1.0, pick('LS'))),   // LS 钳到 [0,1]，防负值/过大括高
      Cg: pick('Cg'),
      Ls: pick('Ls', 0),
      FzRef: (this.S && this.S.mTotal > 0) ? (this.S.mTotal * 9.81 / 4) : ((!this._isSnapshot && typeof S !== 'undefined' && S.mTotal > 0) ? (S.mTotal * 9.81 / 4) : FzNom),
      gripScale: (Fy0 / FzNom) / (D.Fy0 / D.FzNom),
      Bx: By * 1.2                                    // 与 tire_mf.py fx() 的 b = By*1.2 同约定
    };
    const key = [axKey || 'all', p.By, p.Bx, p.Cy, p.Ey, p.FzNom, p.LS, p.Fy0, p.Cg, p.FzRef, p.Ls].join('|');
    if (axKey) {
      if (!this._tpCacheAxle) this._tpCacheAxle = { front: null, rear: null };
      if (!this._tpCacheKeyAxle) this._tpCacheKeyAxle = { front: null, rear: null };
      if (this._tpCacheKeyAxle[axKey] === key && this._tpCacheAxle[axKey]) return this._tpCacheAxle[axKey];
    } else if (this._tpCacheKey === key && this._tpCache) {
      return this._tpCache;
    }
    const argT = (p.Cy >= 1.0) ? Math.tan(Math.PI / (2 * p.Cy)) : Infinity;
    let sPeak = 3.0;
    if (isFinite(argT)) {
      const f = s => s - p.Ey * (s - Math.atan(s)) - argT;
      let lo = 1e-6, hi = 50.0;
      if (f(lo) > 0) sPeak = lo;
      else if (f(hi) < 0) sPeak = hi;
      else {
        for (let i = 0; i < 60; i++) { const mid = 0.5 * (lo + hi); if (f(mid) > 0) hi = mid; else lo = mid; }
        sPeak = 0.5 * (lo + hi);
      }
    }
    p.sPeak = sPeak;
    p.kappaPeak = sPeak / p.Bx;          // 峰值驱动力对应的纵向滑移率
    p.alphaPeak = Math.atan(sPeak / p.By);   // 峰值侧向力对应的侧偏角（rad）
    if (axKey) {
      this._tpCacheKeyAxle[axKey] = key;
      this._tpCacheAxle[axKey] = p;
    } else {
      this._tpCacheKey = key;
      this._tpCache = p;
    }
    return p;
  }

  /* Pacejka 魔术公式（G23-P1b 重写：与引擎 MagicFormulaSub 同构 + 组合滑移）。
     ── 为何不能只把标定参数塞进旧公式 ────────────────────────
     旧实现的归一化滑移量 s_y = C_alpha·tanα / (μ·Fz)，C_alpha 硬编码 110000，
     使曲线在【0.32° 侧偏角】就饱和（实测），等价纯库仑摩擦；初始刚度
     C_alpha = 1993.7 kN/rad（恒值，不随载荷变），是真实量级（15~25 N/rad per N）
     的 25 倍。把 By=9/Cy=1.2 塞进去只会让拐点更畸形。
     ── 新形式 ─────────────────────────────────────────────────
       D = μ_surface · gripScale · Fz · max(0.1, 1 − LS·(Fz/FzNom − 1))
       s = hypot(Bx·κ, By·tanα)；F = D·sin(Cy·atan(s − Ey·(s − atan s)))
       Fx = F·sx/s；Fy = −F·sy/s（侧向力反抗侧滑速度）
     ★ 路面 μ（赛道滑杆 / getRoadElevation 的沥青/路肩/砾石）仍定【绝对拓地力
       上限】，标定参数定【形状 + 载荷敏感性 + 相对拓地力】。故未标定时
       gripScale=1、峰值 Fy/Fz = μ_surface，速度包络（a_lat_max = 0.85μ·g）语义不变。
     ★ 组合滑移保留旧架构的【归一化滑移量 + 方向分解】（已由赛车线回归验证），
       只修正标度：小滑移下 Fy ≈ −D·Cy·By·tanα ⇒ C_alpha = B·C·D，与引擎
       cornering_stiffness() 完全同式；且合力 hypot(Fx,Fy) ≤ D 恒成立（摩擦圆）。 */
  magicFormula(Fz, alpha, kappa, mu_peak = 1.35, axleScale = 1, axle = null) {
    if (Fz <= 1.0) return { Fx: 0, Fy: 0 };
    const tp = this.resolveTireParams(axle);
    // 载荷敏感性（Jensen 效应）：重载 μ 递减——载荷转移损失轴总拓地力、
    // 以及稳态不足转向梯度的轮胎侧根基。钳位与引擎 _d() 的 max(0.1, ...) 同式。
    // M8（2026-09-20）：参考载荷与 FzNom 分离——FzNom 管 μ 量级，FzRef 管
    // "载荷翻倍 μ 降 LS"相对哪个工作点。缺省退化为 FzNom（旧口径逐位不变）。
    const ref = (typeof tp.FzRef === 'number' && tp.FzRef > 0) ? tp.FzRef : tp.FzNom;
    const r = Fz / ref;
    const lsF = Math.max(0.1, 1.0 - tp.LS * (r - 1.0));
    /* 线 B · B4（2026-11-19）＋ N2（2026-11-20）：**四内核轮胎口径同源**。
       实测 K1 与 K3（engine/tire_mf.py）在完全相同参数下 Fy 比值恒为 **10/9**
       （精确，与 Fz/α 无关）——根因是 D 的量级基准不同：
         K1: D = μ_surface(1.35) · Fz
         K3: D = Fy0/FzNom(=5250/3500=1.5) · Fz      ← 轮胎标定值
       K2（09-track TPHYS）也用 Fy0/FzNom ⇒ **K1 是唯一异类**。

       ⚠ N2 修正（2026-11-20）：初版把 `muTire` 乘在原有 `gripScale` 之上，
       造成**标定被算两遍**——`gripScale` 的定义本身就是
       `(Fy0/FzNom)/(缺省胎 Fy0/FzNom)`，即"轮胎相对引擎缺省胎的 μ 比"。
       于是标定 Fy0 ×1.25 时峰值变成 1.25 × 1.875/1.35 ≈ 2.34（正确应 1.875）。
       现在两口径**互斥**：
         关：D = μ_surface · gripScale · Fz          （旧相对口径，逐位不变）
         开：D = (μ_surface/1.35) · (Fy0/FzNom) · Fz （绝对口径：路面 μ 退化为倍率，
             1.35 = 干沥青基准；峰值在 μ=1.35 时恰为 Fy0/FzNom，与 K3 逐点一致） */
    const _muTire = (tp.Fy0 > 0 && tp.FzNom > 0) ? tp.Fy0 / tp.FzNom : 1.35;
    const _useTireMu = !!(this.S && this.S.tireMuFromParams === true);
    const muBase = _useTireMu ? (mu_peak / 1.35) * _muTire : mu_peak;
    const D = muBase * (_useTireMu ? 1.0 : tp.gripScale) * Fz * lsF;

    /* M5（2026-09-20）：axleScale = 按胎宽配平的轴刚度系数 k = W_axle / mean(W_f, W_r)。
       只放大**刚度因子**（侧向归一化滑移 sy 的 By），不动峰值 D —— 胎宽对接触斑
       刚度近似线性、对同配方同胎压的 μ·Fz 基本中性。等宽/缺字段时 k=1，旧行为
       逐位不变（test_dom 与 test_lap_15dof 的 legacy 锚不受影响）。 */
    const sx = tp.Bx * kappa;
    const sy = axleScale * tp.By * Math.tan(alpha);
    const s = Math.max(1e-9, Math.hypot(sx, sy));
    const x = s - tp.Ey * (s - Math.atan(s));
    const F = D * Math.sin(tp.Cy * Math.atan(x));

    return {
      Fx: F * (sx / s),
      Fy: -F * (sy / s),      // Lateral cornering force opposes lateral slip velocity
      // G24-S3：返回组合滑移上限 D，供 step() 对 camber 线性外倾项做摩擦圆
      // 钳位（引擎 transient.py 同式 lat_avail = sqrt((μFz)² - Fx²)）。
      D
    };
  }

  /* ── S4（M20，2026-10-17）· 阿克曼转向几何 ─────────────────────────────────
     旧实现左右前轮共用同一个 δ：低速大转角时内外轮同角，两前轮的转向圆心不重合
     ⇒ 轮胎互相"较劲"（内轮被拖、外轮被推），真实梯形转向机构不会这样。
     与 TPHYS（09-track.js::steer）同式，按转弯半径 R = L/tanδ 分内外轮：
       内轮 δ_in  = atan(L / (R − hf))      外轮 δ_out = atan(L / (R + hf))
     符号：δ>0 = 右转 ⇒ 内侧是右轮（wheels 表 FR 的 x = +tF/2）。
       · δ→0 时两者都→δ（阿克曼是小转角下的高阶修正）⇒ 高速小转角工况几乎不变
       · 主要影响：低速掉头、麋鹿测试、定圆（大转角段）
     ⚠ `Math.max(0.5, R − hf)` 防 R→hf 时除零/反号（同 09-track 的保护）。
     ⚠ **必须限幅**：上式在大转角时内轮会发散到非物理值——δ=30° 时 R=2.68 m、
       R−hf=1.93 ⇒ δ_in = atan(1.55/1.93) = **38.8°**；δ=40° 时更到 54.6°。
       实车齿条行程有限，前轮有机械限位（FSAE 典型 30~35°）。
       实测教训：不加限幅直接接线 ⇒ 赛道闭环峰值侧偏角 21.5°→25.1° 击穿 24° 阈值。 */
  ackermann(delta) {
    if (!(Math.abs(delta) > 1e-6)) return { left: 0, right: 0 };
    const L = this.wb, hf = this.tF / 2.0;
    /* 转向机构机械限位（rad）。缺省 32°（FSAE 典型 30~35°），可由轴级覆盖。 */
    let lim = 32.0 * Math.PI / 180.0;
    const _ov = (this.S && this.S.front) ? this.S.front.maxSteerDeg : undefined;
    if (typeof _ov === 'number' && isFinite(_ov) && _ov > 0) lim = _ov * Math.PI / 180.0;
    /* 转弯半径取**几何值** R = L/tanδ（与 TPHYS 09-track.js::steer 同式）。
       ⚠ 曾尝试改用"实际运动学半径" R = u/|r|（想让阿克曼反映真实的不足转向），
         实测**病态**：四轮侧偏角全部塌成 0.000°。原因是形成正反馈自锁——
         用状态量(r)反推控制输入(δ_in/δ_out)，而 r 又由 δ 产生 ⇒ 系统锁定在
         "侧偏恒为零"的退化解上，车不再产生侧偏力。
       ⚠ 结论（重要，别再改回去）：**阿克曼是转向梯形几何，只由转向角决定**，
         与实际转弯半径无关。它在设计上就是按"低速无侧偏"标定的；高速大侧向
         加速度下内轮侧偏反而增大是**真实且工程界熟知的物理**（正因如此赛道车
         才常用反阿克曼 anti-Ackermann），不是 bug。 */
    const sgn = delta > 0 ? 1 : -1;
    const R = Math.abs(L / Math.tan(delta));
    const cl = d => Math.max(-lim, Math.min(lim, d));
    const d_in = cl(Math.atan(L / Math.max(0.5, R - hf)));
    const d_out = cl(Math.atan(L / (R + hf)));
    return sgn > 0 ? { left: sgn * d_out, right: sgn * d_in }
                   : { left: sgn * d_in, right: sgn * d_out };
  }

  /* ═══════════════════════════════════════════════════════════════════════
     ★ 2026-11-20 · 轮胎包络（有效路面 / tire enveloping）

     问题：旧实现把轮胎当成"一个点"去读路面高程。真实轮胎是半径 R 的弹性环，
     会把短于接地长度的障碍"跨过去"——1.1 m 跳台的断崖、60 mm 减速坎在点接触
     模型下都是"瞬间阶跃"，于是撞击力、弹跳、数值发散全从这里来。

     模型（加权平均核 = 胎体柔度对接触斑的平滑）：
       轮胎不是刚体环——胎面/带束层把接地压力**分布**在接地长度上，
       所以有效路面是路面高程在包络窗内的加权平均：
         z_eff(s) = Σ wᵢ·z_road(s+uᵢ) / Σ wᵢ ， wᵢ = ½(1+cos(π·uᵢ/L))
       ⚠ 反例（本轮实踩）：先用过"刚性环取 max" `z_eff = max_u [z(s+u) − u²/2R]`，
         实测**削峰 0%** —— 探针落在坎顶时惩罚为 0，而刚性轮本来就会爬上坎顶。
         削峰必须来自胎体柔度（平均），不是几何抬高。

     包络半长 L 由**静态接地长度**推出（不是拍脑袋常数）：
       静态穿透 pen0 = Fz0 / kT，接地半长 a0 = √(2·R·pen0)，取 L = 1.5·a0，
       并夹在 [20, 90] mm（覆盖 FSAE 到 GT3 的胎宽/载荷范围）。
       对远长于 L 的障碍（1.1 m 跳台主体）几乎不削峰（正确），但会把
       "断崖"变成有限斜率的过渡 —— 这正是落地点从"硬切"变"滚下来"的来源。

     开关：`S.tireEnvelope === false` 关闭（回到逐点接触 = 历史行为，逐位可比）。
     ═══════════════════════════════════════════════════════════════════════ */
  _envelopeRoadZ(pathObj, x, y, dirX, dirY, Re, Fz0, kT, nProbe, branchPref = null) {
    const pen0 = Math.max(1e-4, Fz0 / Math.max(1, kT));
    const a0 = Math.sqrt(2 * Re * pen0);
    const L = Math.min(0.090, Math.max(0.020, 1.5 * a0));
    const n = nProbe || 5;
    let sum = 0, wsum = 0;
    for (let i = 0; i < n; i++) {
      const t = (n === 1) ? 0 : (2 * i / (n - 1) - 1);   // −1 … +1
      const u = t * L;
      const wt = 0.5 * (1 + Math.cos(Math.PI * t));       // Hann 窗
      const q = pathObj.getRoadElevation(x + dirX * u, y + dirY * u, branchPref);
      const z = (q && isFinite(q.z_road)) ? q.z_road : 0;
      sum += wt * z;
      wsum += wt;
    }
    return wsum > 0 ? sum / wsum : 0;
  }

  _buildStepFrameConfig(ctrl, env) {
    const _envDef = this._envDefaults;
    const liveTune = (env && env.liveTuning)
      ? env.liveTuning
      : ((_envDef && _envDef.liveTuning)
        ? _envDef.liveTuning
        : (!this._isSnapshot && typeof SLOPE_STAGE !== 'undefined' && SLOPE_STAGE.active && SLOPE_STAGE.liveTuning
          ? SLOPE_STAGE.liveTuning
          : ((!this._isSnapshot && typeof CIRCUIT_STAGE !== 'undefined' && CIRCUIT_STAGE.active && CIRCUIT_STAGE.liveTuning) ? CIRCUIT_STAGE.liveTuning : null)));

    const kfScale = liveTune ? (1.0 + (liveTune.k_f_pct || 0) / 100.0) : 1.0;
    const krScale = liveTune ? (1.0 + (liveTune.k_r_pct || 0) / 100.0) : 1.0;
    const cfScale = liveTune ? (1.0 + (liveTune.c_f_pct || 0) / 100.0) : 1.0;
    const crScale = liveTune ? (1.0 + (liveTune.c_r_pct || 0) / 100.0) : 1.0;
    const Kw_F_eff = this.Kw_F * kfScale;
    const Kw_R_eff = this.Kw_R * krScale;
    const Cw_F_eff = this.Cw_F * cfScale;
    const Cw_R_eff = this.Cw_R * crScale;
    const CwB_F_eff = this.CwB_F * cfScale;
    const CwB_R_eff = this.CwB_R * crScale;
    const defaultBias = (this.S && typeof this.S.brkF === 'number' && isFinite(this.S.brkF))
      ? Math.max(0.25, Math.min(0.90, this.S.brkF)) : 0.58;
    const bbias_eff = (ctrl && ctrl.brakeBias != null) ? ctrl.brakeBias
      : ((liveTune && liveTune.bbias != null) ? (liveTune.bbias / 100.0) : defaultBias);
    const rideOffset = (liveTune && liveTune.ride_height_mm != null) ? (liveTune.ride_height_mm / 1000.0) : 0.0;
    const mu_eff = (env && typeof env.mu === 'number' && isFinite(env.mu)) ? env.mu
      : ((_envDef && typeof _envDef.mu === 'number' && isFinite(_envDef.mu)) ? _envDef.mu
        : ((!this._isSnapshot && typeof CIRCUIT_STAGE !== 'undefined' && CIRCUIT_STAGE.mu) ? CIRCUIT_STAGE.mu : 1.35));

    const tpF = this.resolveTireParams('front');
    const tpR = this.resolveTireParams('rear');
    const tpStep = tpF;
    const tpAxle = { front: tpF, rear: tpR };
    const BRAKE_CAP = 1.05;
    const _useTireMuB = !!(this.S && this.S.tireMuFromParams === true);
    const _bMu = tpX => {
      const mAbs = (tpX.Fy0 > 0 && tpX.FzNom > 0) ? tpX.Fy0 / tpX.FzNom : 1.35;
      return (_useTireMuB ? (mu_eff / 1.35) * mAbs : mu_eff * tpX.gripScale) * BRAKE_CAP;
    };
    const maxBrakeTorqueF = _bMu(tpF) * this.Fz0_F * this.ReF;
    const maxBrakeTorqueR = _bMu(tpR) * this.Fz0_R * this.ReR;
    const absActiveMode = (ctrl && ctrl.abs !== undefined) ? !!ctrl.abs : !!(this.S && this.S.absEnabled);
    const _dScale = (this.S && typeof this.S._driveScale === 'number' && isFinite(this.S._driveScale)) ? this.S._driveScale : 1.0;
    const drivePowerFactor = Math.min(1.0, (this.m / 1250) * 1.2) * _dScale;
    const pathObj = (env && env.path) ? env.path
      : ((!this._isSnapshot && typeof CIRCUIT_STAGE !== "undefined" && CIRCUIT_STAGE.path) ? CIRCUIT_STAGE.path : null);

    const dCamber_dz_F = -0.038, dCamber_dz_R = -0.026;
    const dBumpSteer_dz_F = 0.012, dBumpSteer_dz_R = 0.007;
    const staticCamber_F = -2.8, staticCamber_R = -1.8;
    const kcLutOK = sw => !!(sw && sw.rows && sw.rows.length >= 2);
    const swF = (this.SIM && kcLutOK(this.SIM.swF)) ? this.SIM.swF : null;
    const swR = (this.SIM && kcLutOK(this.SIM.swR)) ? this.SIM.swR : null;
    const _swPick = (sw, tr, key) => (typeof sampleSweep === 'function')
      ? sampleSweep(sw, tr, key)
      : VehicleDynamics15DOF._sampleSweepInline(sw, tr, key);
    const lutF = !!swF, lutR = !!swR;

    /* Phase 3.1：SVIC Anti-Dive / Anti-Squat 与 FVIC RC Jacking 几何切线读取（无 SIM 上下文时优雅为 0） */
    const geomReactionOn = !(this.S && this.S.geomReaction === false) && !!(this.SIM && (this.SIM.mFR || swF));
    const clampG = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    let tanAntiF = 0, tanAntiR = 0, zrcF = 0, zrcR = 0;
    if (geomReactionOn) {
      const mFR = this.SIM.mFR, mRR = this.SIM.mRR;
      if (mFR && Array.isArray(mFR.svic) && Array.isArray(mFR.cp)) {
        const dy = mFR.cp[1] - mFR.svic[0], dzz = mFR.svic[1] - mFR.cp[2];
        if (Math.abs(dy) > 10) tanAntiF = clampG(dzz / dy, -0.35, 0.50);
      } else {
        const af = lutF ? _swPick(swF, 0, 'anti') : (mFR && mFR.anti);
        if (typeof af === 'number' && isFinite(af)) {
          tanAntiF = clampG((af / 100.0) / Math.max(0.20, defaultBias) * (this.h_cg / this.wb), -0.35, 0.50);
        }
      }
      if (mRR && Array.isArray(mRR.svic) && Array.isArray(mRR.cp) && Array.isArray(mRR.wc)) {
        const dy = mRR.svic[0] - mRR.cp[1], dzz = mRR.svic[1] - mRR.wc[2];
        if (Math.abs(dy) > 10) tanAntiR = clampG(dzz / dy, -0.35, 0.50);
      } else {
        const ar = lutR ? _swPick(swR, 0, 'anti') : (mRR && mRR.anti);
        if (typeof ar === 'number' && isFinite(ar)) {
          tanAntiR = clampG((ar / 100.0) * (this.h_cg / this.wb), -0.35, 0.50);
        }
      }
      const rcFmm = lutF ? _swPick(swF, 0, 'rcH') : (mFR && mFR.rcH);
      const rcRmm = lutR ? _swPick(swR, 0, 'rcH') : (mRR && mRR.rcH);
      zrcF = (typeof rcFmm === 'number' && isFinite(rcFmm)) ? clampG(rcFmm / 1000.0, 0, 0.30) : 0;
      zrcR = (typeof rcRmm === 'number' && isFinite(rcRmm)) ? clampG(rcRmm / 1000.0, 0, 0.30) : 0;
    }
    const toe0_F = lutF ? _swPick(swF, 0, 'toe') : null;
    const toe0_R = lutR ? _swPick(swR, 0, 'toe') : null;
    const kcCamber = (isFront, tr_mm) => {
      if (isFront ? lutF : lutR) {
        const c = _swPick(isFront ? swF : swR, tr_mm, 'cam');
        if (c !== null && isFinite(c)) return c;
      }
      return (isFront ? staticCamber_F : staticCamber_R) + (isFront ? dCamber_dz_F : dCamber_dz_R) * tr_mm;
    };
    const kcToeDelta = (isFront, tr_mm) => {
      if (isFront ? lutF : lutR) {
        const t = _swPick(isFront ? swF : swR, tr_mm, 'toe');
        const t0 = isFront ? toe0_F : toe0_R;
        if (t !== null && t0 !== null && isFinite(t) && isFinite(t0)) return t - t0;
      }
      return (isFront ? dBumpSteer_dz_F : dBumpSteer_dz_R) * tr_mm;
    };

    const wheels = [
      { id: 'FL', x: -this.tF / 2.0, y: this.a,  Re: this.ReF, axle: 'front', side: 'left',  Fz0: this.Fz0_F },
      { id: 'FR', x: this.tF / 2.0,  y: this.a,  Re: this.ReF, axle: 'front', side: 'right', Fz0: this.Fz0_F },
      { id: 'RL', x: -this.tR / 2.0, y: -this.b, Re: this.ReR, axle: 'rear',  side: 'left',  Fz0: this.Fz0_R },
      { id: 'RR', x: this.tR / 2.0,  y: -this.b, Re: this.ReR, axle: 'rear',  side: 'right', Fz0: this.Fz0_R }
    ];

    const BLOW = 0.38;
    const dk = (ax, key, d) => {
      const o = (ax && ax[key]) !== undefined ? ax[key] : NaN;
      return (typeof o === 'number' && isFinite(o)) ? o : d;
    };
    const fAx = this.S.front || {}, rAx = this.S.rear || {};
    const vkB_F = dk(fAx, 'vkB', 0.13), vkR_F = dk(fAx, 'vkR', 0.18);
    const vkB_R = dk(rAx, 'vkB', 0.13), vkR_R = dk(rAx, 'vkR', 0.18);
    const calcDamper = (C_b, C_r, vkB, vkR, dtr) => {
      const v = Math.abs(dtr);
      if (dtr >= 0) return (v <= vkB) ? C_b * dtr : C_b * vkB + C_b * BLOW * (v - vkB);
      return (v <= vkR) ? C_r * dtr : -(C_r * vkR + C_r * BLOW * (v - vkR));
    };

    const _isoCls = (env && env.roadIso !== undefined) ? env.roadIso : ((_envDef && _envDef.roadIso) || null);
    const _isoOn = !!(_isoCls && typeof isoProfileAtMm === 'function');

    return {
      liveTune, Kw_F_eff, Kw_R_eff, Cw_F_eff, Cw_R_eff, CwB_F_eff, CwB_R_eff,
      bbias_eff, rideOffset, mu_eff, tpStep, tpAxle, maxBrakeTorqueF, maxBrakeTorqueR, absActiveMode,
      tanAntiF, tanAntiR, zrcF, zrcR, geomReactionOn,
      drivePowerFactor, pathObj, kcCamber, kcToeDelta, wheels,
      vkB_F, vkR_F, vkB_R, vkR_R, calcDamper, _isoCls, _isoOn,
      branchPref: (env && env.branchPref) ? env.branchPref : null,
      normalG: (env && typeof env.normalG === 'number' && isFinite(env.normalG)) ? env.normalG : null
    };
  }

  _evalWheelGeometryAndTravel(st, f, env, dt, cPsi, sPsi) {
    const wheelStates = {};
    let numWheelsAirborne = 0;
    const _limM = (v) => (v !== undefined && v !== null && isFinite(v) && Math.abs(v) > 1e-6) ? Math.abs(v) / 1000 : null;
    const _trMaxM = _limM(this.S && this.S.trMax), _trMinM = _limM(this.S && this.S.trMin);

    for (const w of f.wheels) {
      const X_w = st.X - w.y * sPsi + w.x * cPsi;
      const Y_w = st.Y + w.y * cPsi + w.x * sPsi;
      if (this._simStat) this._simStat.roadQueries++;
      const rInfo = f.pathObj ? f.pathObj.getRoadElevation(X_w, Y_w, f.branchPref) : { z_road: 0, isKerb: false, mu: f.mu_eff };

      let z_iso = 0;
      if (f._isoOn && typeof isoProfileAtMm === 'function') {
        const sW = this._roadS - (w.axle === 'rear' ? this.wb : 0.0);
        z_iso = isoProfileAtMm(sW, f._isoCls) / 1000.0;
      }
      const z_rig = (env && env.rig && typeof env.rig[w.id] === 'number') ? env.rig[w.id] : null;
      let z_path = (rInfo.z_road || 0);
      if (z_rig === null && this.tireEnvelope && f.pathObj) {
        z_path = this._envelopeRoadZ(
          f.pathObj, X_w, Y_w, -sPsi, cPsi, w.Re, w.Fz0,
          (w.axle === 'front' ? this.kT_f : this.kT_r), this.envelopeProbes, f.branchPref);
      }
      const z_road_w = (z_rig !== null) ? z_rig : (z_path + z_iso + (env.bumpNoise || 0));
      const mu_w = (rInfo.mu !== undefined ? rInfo.mu : f.mu_eff);

      const z_corner = st.Z + f.rideOffset + w.y * st.theta - w.x * st.phi;
      const dz_corner = st.w + w.y * st.q - w.x * st.p;
      const maxDroop = (_trMinM !== null) ? _trMinM : (w.axle === 'front' ? 0.080 : 0.090);
      const maxBumpStop = (_trMaxM !== null) ? _trMaxM : (w.axle === 'front' ? 0.055 : 0.065);
      const isAirborne = (z_corner - maxDroop > z_road_w);
      if (isAirborne) numWheelsAirborne++;

      let tr_w, dtr_w, Fz_tire_w = 0, _dzRoadValue = 0;
      if (this.wheelDof) {
        const _kT = (w.axle === 'front') ? this.kT_f : this.kT_r;
        const _cT = (w.axle === 'front') ? this.cT_f : this.cT_r;
        if (!this._zwInit) {
          const _Fz0 = (w.axle === 'front') ? this.Fz0_F : this.Fz0_R;
          this.zw[w.id] = z_road_w - _Fz0 / _kT;
          this._zRoadPrev[w.id] = z_road_w;
        }
        const _dzRoad = dt > 0 ? (z_road_w - this._zRoadPrev[w.id]) / dt : 0;
        this._zRoadPrev[w.id] = z_road_w;
        _dzRoadValue = _dzRoad;
        const pen = z_road_w - this.zw[w.id];
        if (pen > 0) {
          Fz_tire_w = _kT * pen + _cT * (_dzRoad - this.vzw[w.id]);
          if (Fz_tire_w < 0) Fz_tire_w = 0;
        }
        tr_w = this.zw[w.id] - z_corner;
        dtr_w = this.vzw[w.id] - dz_corner;
        if (tr_w < -maxDroop) {
          this.zw[w.id] = z_corner - maxDroop;
          if (this.vzw[w.id] < dz_corner) this.vzw[w.id] = dz_corner;
          tr_w = -maxDroop;
          dtr_w = this.vzw[w.id] - dz_corner;
        }
        const _trCompMax = maxBumpStop + 0.030;
        if (tr_w > _trCompMax) {
          this.zw[w.id] = z_corner + _trCompMax;
          if (this.vzw[w.id] > dz_corner) this.vzw[w.id] = dz_corner;
          tr_w = _trCompMax;
          dtr_w = this.vzw[w.id] - dz_corner;
        }
      } else if (isAirborne) {
        tr_w = -maxDroop;
        dtr_w = 0;
      } else {
        tr_w = -(z_corner - z_road_w);
        dtr_w = -dz_corner;
      }

      let F_bumpstop = 0;
      if (tr_w > maxBumpStop) {
        const excess = tr_w - maxBumpStop;
        const Kw_cur = (w.axle === 'front' ? f.Kw_F_eff : f.Kw_R_eff);
        const _axS = (w.axle === 'front') ? this.S.front : this.S.rear;
        const _kBSnm = _axS ? _axS.kBSNm : undefined;
        const kBS_eff = (typeof _kBSnm === 'number' && isFinite(_kBSnm) && _kBSnm > 0) ? _kBSnm : Kw_cur;
        F_bumpstop = kBS_eff * (excess * 8.0 + excess * excess * 200.0);
        const _FzCorner0 = (w.axle === 'front') ? this.Fz0_F : this.Fz0_R;
        const _FbsCap = 8.0 * Math.max(1.0, _FzCorner0);
        if (F_bumpstop > _FbsCap) F_bumpstop = _FbsCap;
        if (this.telemetry.events && this.telemetry.events.bottomOut) {
          this.telemetry.events.bottomOut[w.id] = (this.telemetry.events.bottomOut[w.id] || 0) + 1;
        }
        if (!this._isSnapshot && typeof SLOPE_STAGE !== 'undefined' && SLOPE_STAGE.active && SLOPE_STAGE.stats) {
          SLOPE_STAGE.stats.bottomOutCount[w.id] = (SLOPE_STAGE.stats.bottomOutCount[w.id] || 0) + 1;
        }
      }

      const tr_mm = tr_w * 1000.0;
      const isFrontAxle = (w.axle === 'front');
      const camber_deg = f.kcCamber(isFrontAxle, tr_mm);
      const bump_steer_rad = (w.side === 'left' ? 1.0 : -1.0) * f.kcToeDelta(isFrontAxle, tr_mm) * (Math.PI / 180.0);

      wheelStates[w.id] = {
        z_road: z_road_w,
        dzRoad: (this.wheelDof ? _dzRoadValue : 0),
        isRig: (z_rig !== null),
        isKerb: rInfo.isKerb,
        isBump: rInfo.isBump,
        isPothole: rInfo.isPothole,
        isAirborne,
        Fz_tire: Fz_tire_w,
        F_bumpstop,
        mu: mu_w,
        tr: tr_w,
        dtr: dtr_w,
        camber_rad: camber_deg * (Math.PI / 180.0),
        camber_deg,
        bump_steer_rad
      };
    }
    return { wheelStates, numWheelsAirborne };
  }

  _solveUnsprungVertical(wheels, wheelStates, F_susp, FzContact, dt, normEff = 1.0) {
    for (const w of wheels) {
      const mU = (w.axle === 'front') ? this.mU_f : this.mU_r;
      const a = (FzContact[w.id] - F_susp[w.id] - mU * 9.81 * normEff) / mU;
      this.vzw[w.id] += a * dt;
      const _vzwCap = 8.0;
      if (!isFinite(this.vzw[w.id])) this.vzw[w.id] = 0.0;
      else if (this.vzw[w.id] > _vzwCap) this.vzw[w.id] = _vzwCap;
      else if (this.vzw[w.id] < -_vzwCap) this.vzw[w.id] = -_vzwCap;
      this.zw[w.id] += this.vzw[w.id] * dt;
      if (!isFinite(this.zw[w.id])) this.zw[w.id] = 0.0;
    }
    this._zwInit = true;

    for (const w of wheels) {
      if (wheelStates[w.id].isRig) continue;
      const zr = wheelStates[w.id].z_road;
      const dzr = Math.max(-12, Math.min(12, wheelStates[w.id].dzRoad || 0));
      const _penMax = 0.28 * w.Re;
      const pen = zr - this.zw[w.id];
      const wasAir = (this.contact && this.contact[w.id] === false);
      const closingV = dzr - this.vzw[w.id];
      if (pen > 0 && wasAir && closingV > 1.0) {
        this.zw[w.id] = zr;
        this.vzw[w.id] = dzr;
      } else if (pen > _penMax) {
        this.zw[w.id] = zr - _penMax;
        if (this.vzw[w.id] < dzr) this.vzw[w.id] = dzr;
      }
      if (this.vzw[w.id] > 8.0) this.vzw[w.id] = 8.0;
      else if (this.vzw[w.id] < -8.0) this.vzw[w.id] = -8.0;
    }

    for (const w of wheels) {
      if (wheelStates[w.id].isRig) continue;
      const _kT = (w.axle === 'front') ? this.kT_f : this.kT_r;
      const _cT = (w.axle === 'front') ? this.cT_f : this.cT_r;
      const zr = wheelStates[w.id].z_road;
      const dzr = Math.max(-12, Math.min(12, wheelStates[w.id].dzRoad || 0));
      const pen = zr - this.zw[w.id];
      let F = 0;
      if (pen > 0) {
        F = _kT * pen + _cT * (dzr - this.vzw[w.id]);
        if (F < 0) F = 0;
      }
      wheelStates[w.id].Fz_tire = F;
      FzContact[w.id] = F;
    }
    for (const w of wheels) {
      const pen = wheelStates[w.id].z_road - this.zw[w.id];
      const relV = this.vzw[w.id] - (wheelStates[w.id].dzRoad || 0);
      if (pen >= 0) this.contact[w.id] = true;
      else if (pen < -0.002 && relV > 0.02) this.contact[w.id] = false;
    }
  }

  _stepPowertrainFrame(st, ctrl, drivePowerFactor, dt) {
    if (!this._ptDemand) this._ptDemand = { throttle: 0, brake: 0, shiftCmd: 0, tvBias: undefined, tcsRear: 1 };
    if (!this._ptOmega) this._ptOmega = { FL: 0, FR: 0, RL: 0, RR: 0 };
    const _pd = this._ptDemand, _pw = this._ptOmega;
    _pd.throttle = ctrl.throttle; _pd.brake = ctrl.brake;
    /* C3(G31-FR)：手动箱自动离合转速律换挡生产者 */
    if (this._ptShiftRpm === undefined) this._ptShiftRpm = 0;
    const _explicitShiftCmd = (ctrl.shiftCmd === 1 || ctrl.shiftCmd === -1) ? ctrl.shiftCmd : 0;
    /* TODO(G31-P10)：tvBias 暂用默认 0.5；动态扭矩矢量待后续波次接入 */
    _pd.tvBias = ctrl.tvBias;
    _pd.tcsRear = (this._tcsEstimate !== undefined) ? this._tcsEstimate : 1;
    _pd.wheelLoads = this.telemetry.Fz; /* 上一子步末刷新的 Fz（一子步滞后，供差速锁止分配使用） */
    _pw.FL = st.omega.FL; _pw.FR = st.omega.FR; _pw.RL = st.omega.RL; _pw.RR = st.omega.RR;
    const pt = this._pt || ((typeof POWERTRAIN !== "undefined") ? POWERTRAIN : null);
    const hasCustomPt = !!(this.S && this.S._ptSpec && pt);
    const needsLegacySwap = hasCustomPt && !this._ptIsPrivate;
    let ptOut = null, ptDriveScale = drivePowerFactor, ptIwDrive = 0, _ptIsDrv = { FL: false, FR: false, RL: true, RR: true };
    if (pt && (pt.spec || hasCustomPt)) {
      const _origSpec = needsLegacySwap ? pt.spec : undefined;
      const _origState = needsLegacySwap ? pt.state : undefined;
      if (needsLegacySwap) {
        pt.spec = this.S._ptSpec;
        if (!this.S._ptState) pt.resetState();
        else pt.state = this.S._ptState;
      }
      try {
        let _shiftCmd = _explicitShiftCmd;
        if (_shiftCmd === 0 && this._ptShiftRpm > 0 && typeof pt.shiftCmdFromRpm === "function") {
          const _gbt = (pt.spec && pt.spec.gearbox) ? pt.spec.gearbox.type : "";
          if (_gbt === "manual") _shiftCmd = pt.shiftCmdFromRpm(this._ptShiftRpm);
        }
        _pd.shiftCmd = _shiftCmd;
        ptOut = pt.step(dt, _pd, _pw);
        if (hasCustomPt && !this._isSnapshot) this.S._ptState = pt.state;
        ptDriveScale = (ptOut && pt.hasRealDrivetrain()) ? 1 : drivePowerFactor;
        if (ptOut && pt.spec && pt.spec.architecture === "ev") ptDriveScale = 1;
        ptIwDrive = ptOut ? pt.reflectedInertiaPerDriveWheel() : 0;
        for (const id of ["FL", "FR", "RL", "RR"]) _ptIsDrv[id] = pt.isDriveWheel(id);
      } finally {
        if (needsLegacySwap) {
          pt.spec = _origSpec;
          pt.state = _origState;
        }
      }
    } else {
      _pd.shiftCmd = _explicitShiftCmd;
    }
    const _boost = (ctrl && typeof ctrl.boostMult === 'number' && isFinite(ctrl.boostMult)) ? ctrl.boostMult : 1.0;
    let _launchScale = 1.0;
    if (this._launchProf && ctrl && ctrl.launchPhase !== false) {
      const lp = this._launchProf;
      if (!this._launchEngaged && ctrl.throttle > 0.25 && st.u < 3.5) {
        this._launchEngaged = true;
        this._launchTimer = 0;
      }
      if (this._launchEngaged && this._launchTimer < (lp.burstDurationS || 2.0)) {
        this._launchTimer += dt;
        const bite = lp.clutchBiteS > 0.02
          ? Math.min(1.0, 0.30 + (this._launchTimer / lp.clutchBiteS) * 0.70)
          : 1.0;
        const decayT = this._launchTimer / Math.max(0.2, lp.burstDurationS || 2.0);
        const burst = 1.0 + ((lp.torqueBurstMult || 1.0) - 1.0) * Math.max(0, 1.0 - decayT);
        _launchScale = bite * burst;
      }
      if (lp.lowSpeedCrawlMaxMs > 0 && st.u < lp.lowSpeedCrawlMaxMs && ctrl.throttle > 0.1) {
        const cBlend = Math.max(0, 1.0 - st.u / lp.lowSpeedCrawlMaxMs);
        _launchScale *= (1.0 + ((lp.crawlMult || 1.0) - 1.0) * cBlend);
      }
    }
    ptDriveScale *= _boost * _launchScale;
    this._ptOut = ptOut;
    this._ptShiftRpm = (ptOut && Number.isFinite(ptOut.shiftRpm)) ? ptOut.shiftRpm : 0;
    return { ptOut, ptDriveScale, ptIwDrive, ptIsDriveWheel: _ptIsDrv };
  }

  _computeAeroAndMoments(st, f, wheelStates, F_susp, SumFx_tire, SumFy_tire, SumMz_tire, ctrl, cosA, sinA, normEff = cosA) {
    const qsA = this.S.qs || {};
    const numQ = (v, d) => (typeof v === 'number' && isFinite(v)) ? v : d;
    const aeroF = numQ(qsA.aeroF, 500);
    const aeroRefSpeed = numQ(qsA.speed, 160) * (1000 / 3600);
    const v2 = st.u * st.u + st.v * st.v;
    const aeroScale = v2 / (aeroRefSpeed * aeroRefSpeed + 1e-5);
    const drsOn = !!(ctrl && ctrl.drs);
    const CdA = numQ(qsA.cdA, (this.m < 400 ? 0.35 * 0.9 : 0.35 * 1.8));
    const geHref = numQ(qsA.geHrefMm, 100) / 1000.0;
    const geGain = numQ(qsA.geGain, 0.5);
    const geHmin = numQ(qsA.geHminMm, 30) / 1000.0;
    const geFloor = numQ(qsA.geFloor, 0.80);
    const geMax = 1.0 + geGain * (geHref / geHmin - 1.0);
    const geStall = numQ(qsA.geStallMm, 0) / 1000.0;
    const rake0Mm = numQ(qsA.aeroRake0Mm, 0);
    const rakeClGain = numQ(qsA.aeroRakeClPer10mm, 0);
    const copRakeGain = numQ(qsA.aeroCopRakePer10mm, 0);
    const copHeaveGain = numQ(qsA.aeroCopHeavePer10mm, 0);
    const cdClGain = numQ(qsA.aeroCdClGain, 0);
    const aeroGe = (hM) => {
      let g = Math.max(geFloor, Math.min(geMax, 1.0 + geGain * (geHref / Math.max(hM, geHmin) - 1.0)));
      if (geStall > 0 && hM < geStall) {
        const t = Math.max(0.0, hM) / geStall;
        g *= t * t * (3.0 - 2.0 * t);
      }
      return g;
    };
    const biasF = numQ(qsA.aeroBias, 0.5);
    const zRoadF = 0.5 * (wheelStates.FL.z_road + wheelStates.FR.z_road);
    const zRoadR = 0.5 * (wheelStates.RL.z_road + wheelStates.RR.z_road);
    const hAeroF = 0.11 + st.Z + f.rideOffset + this.a * st.theta - zRoadF;
    const hAeroR = 0.11 + st.Z + f.rideOffset - this.b * st.theta - zRoadR;
    const rakeMm = (hAeroR - hAeroF) * 1000.0 - rake0Mm;
    const gRake = (rakeClGain !== 0) ? Math.max(0.5, 1.0 + rakeClGain * (rakeMm / 10.0)) : 1.0;
    const geF = aeroGe(hAeroF), geR = aeroGe(hAeroR);
    let F_down_f = aeroF * biasF * geF * gRake * aeroScale;
    let F_down_r = aeroF * (1.0 - biasF) * geR * gRake * aeroScale * (drsOn ? numQ(qsA.drsClScale, 0.90) : 1.0);
    const F_down = F_down_f + F_down_r;
    const meanDropMm = (geHref - 0.5 * (hAeroF + hAeroR)) * 1000.0;
    const deltaCop = copRakeGain * (rakeMm / 10.0) + copHeaveGain * (meanDropMm / 10.0);
    let copBiasF = F_down > 1e-6 ? F_down_f / F_down : biasF;
    if (Math.abs(deltaCop) > 1e-12 && F_down > 1e-6) {
      copBiasF = Math.max(0.10, Math.min(0.90, copBiasF + deltaCop));
      F_down_f = F_down * copBiasF;
      F_down_r = F_down - F_down_f;
    }
    const clRatio = (biasF * geF + (1.0 - biasF) * geR) * gRake;
    const cdInd = (cdClGain !== 0) ? (1.0 + cdClGain * Math.max(0.0, clRatio - 1.0)) : 1.0;
    const _draftCd = (ctrl && typeof ctrl.draftCdScale === 'number' && isFinite(ctrl.draftCdScale)) ? ctrl.draftCdScale : 1.0;
    const F_drag = 0.5 * 1.225 * CdA * v2 * (st.u >= 0 ? 1.0 : -1.0)
                 * (drsOn ? numQ(qsA.drsCdScale, 0.72) : 1.0) * cdInd * _draftCd;
    const F_gravity_slope = this.m * 9.81 * sinA;

    let SumFy = SumFy_tire - F_gravity_slope - F_drag;
    const SumFx = SumFx_tire;
    const mBody = this.wheelDof ? this.mSprung : this.m;
    let SumFz = (F_susp.FL + F_susp.FR + F_susp.RL + F_susp.RR) - (mBody * 9.81 * normEff + F_down);

    const roadCenterH = f.pathObj ? (f.pathObj.getRoadElevation(st.X, st.Y, f.branchPref).z_road || 0) : 0;
    const bellyClearance = st.Z + f.rideOffset + 0.11 - roadCenterH;
    if (bellyClearance < 0) {
      const F_scrape = -bellyClearance * (this.m * 9.81 * 75.0);
      SumFz += F_scrape;
      SumFy -= Math.sign(st.u || 1) * F_scrape * 0.35;
      if (this.telemetry.events) {
        if (this.telemetry.events.bottomOut) this.telemetry.events.bottomOut.chassis++;
        this.telemetry.events.scrapes = (this.telemetry.events.scrapes || 0) + 1;
      }
      if (!this._isSnapshot && typeof SLOPE_STAGE !== 'undefined' && SLOPE_STAGE.active) {
        if (SLOPE_STAGE.stats) SLOPE_STAGE.stats.bottomOutCount.chassis++;
        if (SLOPE_STAGE.recordChassisScrape) SLOPE_STAGE.recordChassisScrape(st.X, st.Y, st.Z);
      }
    }

    const C_pitch_damp = Math.sqrt(this.Kw_F * this.a * this.a * this.I_pitch) * this.pitchDampK;
    const C_roll_damp = Math.sqrt(this.Kw_F * (this.tF / 2.0) ** 2 * this.I_roll) * this.rollDampK;
    const C_yaw_damp = this.I_yaw * this.yawDampK;
    const M_aero_pitch = F_down_r * this.b - F_down_f * this.a;
    const _pitchInertia = (this.S && this.S.pitchInertia !== false) ? SumFy_tire * this.h_cg : 0;
    const SumM_pitch = (F_susp.FL + F_susp.FR) * this.a - (F_susp.RL + F_susp.RR) * this.b
                     + F_gravity_slope * this.h_cg - F_drag * this.h_cg - C_pitch_damp * st.q + M_aero_pitch
                     + _pitchInertia;
    let _rollInertia = SumFx * this.h_roll_arm;
    if (this.S && this.S.rollInertia !== false) {
      const hUF = Math.max(0, this.ReF - (this.h_rc_f_init != null ? this.h_rc_f_init : this.h_roll_axis));
      const hUR = Math.max(0, this.ReR - (this.h_rc_r_init != null ? this.h_rc_r_init : this.h_roll_axis));
      const ayNow = Math.abs(SumFx) > 1e-9 ? SumFx / this.m : 0;
      _rollInertia = this.mSprung * ayNow * this.h_roll_arm + (2 * this.mU_f * hUF + 2 * this.mU_r * hUR) * ayNow;
      if (!Number.isFinite(_rollInertia)) _rollInertia = SumFx * this.h_roll_arm;
    }
    const SumM_roll = (F_susp.FL - F_susp.FR) * (this.tF / 2.0) + (F_susp.RL - F_susp.RR) * (this.tR / 2.0)
                    - _rollInertia - C_roll_damp * st.p;
    const SumM_yaw = SumMz_tire - C_yaw_damp * st.r;

    return {
      SumFy, SumFx, SumFz, mBody, SumM_pitch, SumM_roll, SumM_yaw,
      aero: { downF_f: F_down_f, downF_r: F_down_r, downF: F_down, drag: F_drag, geF, geR, hF: hAeroF, hR: hAeroR, drs: drsOn, copBiasF, rakeMm, geRake: gRake }
    };
  }

  _integrateAndRelax(st, f, useCoupledLong, _wImp, aeroRes, dt, cPsi, sPsi) {
    let d_u;
    if (useCoupledLong) {
      let mEffU = this.m, fCoupU = 0;
      for (let _wi = 0; _wi < _wImp.length; _wi++) {
        const _w = _wImp[_wi];
        if (_w.kLongW > 0) {
          mEffU += dt * _w.kLongW * _w.cosD * _w.cosD * (_w.iwEff / _w.D_w);
          fCoupU += _w.kLongW * _w.Re * _w.cosD * _w.dOm0;
        }
      }
      d_u = (aeroRes.SumFy + fCoupU - this.m * (st.v * st.r + st.w * st.q)) / mEffU;
    } else {
      d_u = aeroRes.SumFy / this.m - st.v * st.r - st.w * st.q;
    }
    const d_v = aeroRes.SumFx / this.m + st.u * st.r + st.w * st.p;
    const d_w = aeroRes.SumFz / aeroRes.mBody;
    const d_q = aeroRes.SumM_pitch / this.I_pitch;
    const d_p = aeroRes.SumM_roll / this.I_roll;
    const d_r = aeroRes.SumM_yaw / this.I_yaw;

    const duStep = d_u * dt;
    st.u += duStep;
    if (useCoupledLong) {
      for (let _wi = 0; _wi < _wImp.length; _wi++) {
        const _w = _wImp[_wi];
        let omNext = _w.omPrev + _w.dOm0 + _w.alphaU * duStep;
        if (_w.T_brake > 0 && (_w.omPrev * omNext < 0 || Math.abs(_w.omPrev) <= 1e-6)) {
          if (_w.T_brake >= Math.abs(_w.T_drive)) omNext = 0;
        }
        st.omega[_w.id] = omNext;
      }
    }
    st.v += d_v * dt;
    st.w += d_w * dt;
    st.q += d_q * dt;
    st.p += d_p * dt;
    st.r += d_r * dt;

    const v_world_X = -st.u * sPsi + st.v * cPsi;
    const v_world_Y =  st.u * cPsi + st.v * sPsi;
    st.X += v_world_X * dt;
    st.Y += v_world_Y * dt;
    st.Z = Math.max(-0.25, Math.min(25.0, st.Z + st.w * dt));
    st.theta = Math.max(-1.4, Math.min(1.4, st.theta + st.q * dt));
    st.phi = Math.max(-1.2, Math.min(1.2, st.phi + st.p * dt));
    st.psi += st.r * dt;

    this.telemetry.ax = useCoupledLong ? ((d_u + st.v * st.r + st.w * st.q) / 9.81) : (aeroRes.SumFy / (this.m * 9.81));
    this.telemetry.ay = -aeroRes.SumFx / (this.m * 9.81);
    this.telemetry.az = aeroRes.SumFz / (aeroRes.mBody * 9.81);
    this.telemetry.aero = aeroRes.aero;

    if (this.relaxOn) {
      const spdR = useCoupledLong ? Math.max(0.5, Math.abs(st.u)) : Math.abs(st.u);
      const sigmaF = Math.max(0.3, (f.tpAxle && f.tpAxle.front ? f.tpAxle.front.Ls : f.tpStep.Ls));
      const sigmaR = Math.max(0.3, (f.tpAxle && f.tpAxle.rear ? f.tpAxle.rear.Ls : f.tpStep.Ls));
      const fRelaxF = 1.0 - Math.exp(-dt * spdR / sigmaF);
      const fRelaxR = (sigmaR === sigmaF) ? fRelaxF : (1.0 - Math.exp(-dt * spdR / sigmaR));
      for (const w of f.wheels) {
        const fR = (w.axle === 'front') ? fRelaxF : fRelaxR;
        this.alphaLat[w.id] += (this._alphaSt[w.id] - this.alphaLat[w.id]) * fR;
        if (useCoupledLong) this.kappaLat[w.id] = this._kappaSt[w.id];
        else this.kappaLat[w.id] += (this._kappaSt[w.id] - this.kappaLat[w.id]) * fR;
      }
    }

    const _bad = !isFinite(st.Z) || !isFinite(st.w) || !isFinite(st.theta) || !isFinite(st.q)
      || !isFinite(st.phi) || !isFinite(st.p) || !isFinite(st.X) || !isFinite(st.Y)
      || !isFinite(st.psi) || !isFinite(st.u) || !isFinite(st.v) || !isFinite(st.r)
      || Math.abs(st.w) > 60 || Math.abs(st.q) > 25;
    if (_bad) {
      if (this._stateSnap) {
        for (const k of Object.keys(this._stateSnap)) st[k] = this._stateSnap[k];
      }
      st.w = 0; st.q = 0; st.p = 0; st.r = 0; st.v = 0;
      if (!isFinite(st.u)) st.u = 0;
      for (const id of ['FL', 'FR', 'RL', 'RR']) {
        if (this.zw && !isFinite(this.zw[id])) this.zw[id] = 0;
        if (this.vzw) this.vzw[id] = 0;
      }
      this.diverged = (this.diverged || 0) + 1;
      this.telemetry.diverged = this.diverged;
    }
    this._stateSnap = null;
  }

  _stepSubstep(ctrl, env, f, cosA, sinA, dt) {
    const st = this.state;
    const tpStep = f.tpStep;
    const drivePowerFactor = f.drivePowerFactor;
    this._stateSnap = Object.assign({}, st);
    if (f._isoOn) this._roadS += st.u * dt;
    const cPsi = Math.cos(st.psi), sPsi = Math.sin(st.psi);

    const _steerCmd = (typeof ctrl.steer === 'number' && isFinite(ctrl.steer)) ? ctrl.steer : 0.0;
    if (this.steerTau > 0) this.steerActual += (_steerCmd - this.steerActual) * (1.0 - Math.exp(-dt / this.steerTau));
    else this.steerActual = _steerCmd;
    const _ack = this.ackermann(this.steerActual * Math.PI / 180.0);

    const { wheelStates, numWheelsAirborne } = this._evalWheelGeometryAndTravel(st, f, env, dt, cPsi, sPsi);
    let _botCnt = 0;
    for (const id of ['FL', 'FR', 'RL', 'RR']) {
      if (wheelStates[id].F_bumpstop > 1.0) _botCnt++;
    }
    this.telemetry.airborneWheels = numWheelsAirborne;
    this.telemetry.bottomOutWheels = _botCnt;

    const tr_FL = wheelStates.FL.tr, dtr_FL = wheelStates.FL.dtr;
    const tr_FR = wheelStates.FR.tr, dtr_FR = wheelStates.FR.dtr;
    const tr_RL = wheelStates.RL.tr, dtr_RL = wheelStates.RL.dtr;
    const tr_RR = wheelStates.RR.tr, dtr_RR = wheelStates.RR.dtr;
    const arbF_mult = f.liveTune ? (1.0 + (f.liveTune.arb_f_pct || 0) / 100.0) : 1.0;
    const arbR_mult = f.liveTune ? (1.0 + (f.liveTune.arb_r_pct || 0) / 100.0) : 1.0;
    const F_arb_F = (this.K_arb_F * arbF_mult) * (tr_FL - tr_FR);
    const F_arb_R = (this.K_arb_R * arbR_mult) * (tr_RL - tr_RR);

    const normEff = (f.normalG !== null) ? f.normalG : cosA;
    const preloadScale = (f.normalG !== null) ? Math.max(0.0, Math.min(1.0, normEff)) : cosA;
    const Fz0_F_slope = (this.wheelDof ? this.FzSprF : this.Fz0_F) * preloadScale;
    const Fz0_R_slope = (this.wheelDof ? this.FzSprR : this.Fz0_R) * preloadScale;
    const Fd_FL = f.calcDamper(f.CwB_F_eff, f.Cw_F_eff, f.vkB_F, f.vkR_F, dtr_FL);
    const Fd_FR = f.calcDamper(f.CwB_F_eff, f.Cw_F_eff, f.vkB_F, f.vkR_F, dtr_FR);
    const Fd_RL = f.calcDamper(f.CwB_R_eff, f.Cw_R_eff, f.vkB_R, f.vkR_R, dtr_RL);
    const Fd_RR = f.calcDamper(f.CwB_R_eff, f.Cw_R_eff, f.vkB_R, f.vkR_R, dtr_RR);
    const _heaveFn = (typeof heave3rdForceN === "function") ? heave3rdForceN : VehicleDynamics15DOF._heave3rdForceInline;
    const f3F = (this.S && this.S.front) ? _heaveFn(this.S.front, tr_FL, tr_FR, dtr_FL, dtr_FR) : 0.0;
    const f3R = (this.S && this.S.rear) ? _heaveFn(this.S.rear, tr_RL, tr_RR, dtr_RL, dtr_RR) : 0.0;

    let fAntiFL = 0, fAntiFR = 0, fAntiRL = 0, fAntiRR = 0, fJackAxF = 0, fJackAxR = 0;
    if (f.geomReactionOn && this._FBodyLongPrev && this._FBodyLatPrev) {
      const clG = (v, lim) => Math.max(-lim, Math.min(lim, v));
      fAntiFL = clG(-f.tanAntiF * (this._FBodyLongPrev.FL || 0), 1.5 * this.Fz0_F);
      fAntiFR = clG(-f.tanAntiF * (this._FBodyLongPrev.FR || 0), 1.5 * this.Fz0_F);
      fAntiRL = clG(+f.tanAntiR * (this._FBodyLongPrev.RL || 0), 1.5 * this.Fz0_R);
      fAntiRR = clG(+f.tanAntiR * (this._FBodyLongPrev.RR || 0), 1.5 * this.Fz0_R);
      if (this.tF > 0.2) {
        fJackAxF = clG(0.5 * ((this._FBodyLatPrev.FL || 0) - (this._FBodyLatPrev.FR || 0)) * (f.zrcF / (this.tF * 0.5)), 0.8 * this.Fz0_F);
        if (fJackAxF < 0) fJackAxF = 0;
      }
      if (this.tR > 0.2) {
        fJackAxR = clG(0.5 * ((this._FBodyLatPrev.RL || 0) - (this._FBodyLatPrev.RR || 0)) * (f.zrcR / (this.tR * 0.5)), 0.8 * this.Fz0_R);
        if (fJackAxR < 0) fJackAxR = 0;
      }
    }

    const F_susp = {
      FL: wheelStates.FL.isAirborne ? 0.0 : Math.max(0.0, Fz0_F_slope + f.Kw_F_eff * tr_FL + Fd_FL + F_arb_F + wheelStates.FL.F_bumpstop + f3F + fAntiFL + fJackAxF),
      FR: wheelStates.FR.isAirborne ? 0.0 : Math.max(0.0, Fz0_F_slope + f.Kw_F_eff * tr_FR + Fd_FR - F_arb_F + wheelStates.FR.F_bumpstop + f3F + fAntiFR + fJackAxF),
      RL: wheelStates.RL.isAirborne ? 0.0 : Math.max(0.0, Fz0_R_slope + f.Kw_R_eff * tr_RL + Fd_RL + F_arb_R + wheelStates.RL.F_bumpstop + f3R + fAntiRL + fJackAxR),
      RR: wheelStates.RR.isAirborne ? 0.0 : Math.max(0.0, Fz0_R_slope + f.Kw_R_eff * tr_RR + Fd_RR - F_arb_R + wheelStates.RR.F_bumpstop + f3R + fAntiRR + fJackAxR)
    };
    const Fdamp = { FL: Fd_FL, FR: Fd_FR, RL: Fd_RL, RR: Fd_RR };
    const FzContact = this.wheelDof
      ? { FL: wheelStates.FL.Fz_tire, FR: wheelStates.FR.Fz_tire, RL: wheelStates.RL.Fz_tire, RR: wheelStates.RR.Fz_tire }
      : F_susp;
    if (this.wheelDof) this._solveUnsprungVertical(f.wheels, wheelStates, F_susp, FzContact, dt, f.normalG !== null ? normEff : 1.0);

    let SumFx_tire = 0.0, SumFy_tire = 0.0, SumMz_tire = 0.0;
    const { ptOut, ptDriveScale, ptIwDrive, ptIsDriveWheel } = this._stepPowertrainFrame(st, ctrl, drivePowerFactor, dt);
    let _tcsSumRear = 0, _tcsCntRear = 0;
    const useCoupledLong = this.wheelDof;
    const _wImp = [];

    for (const w of f.wheels) {
      const ws = wheelStates[w.id];
      const Fz_w = FzContact[w.id];
      const v_cp_x = st.v - st.r * w.y;
      const v_cp_y = st.u + st.r * w.x;
      const steer_driver = (w.axle === 'front' ? _ack[w.side] : 0.0);
      let comp_steer = 0.0;
      let camber_eff = ws.camber_rad;
      if (this.S && this.S.complianceSteer === true) {
        const kc = (w.axle === 'front') ? this.kCompSteer_F : this.kCompSteer_R;
        const sgnAx = (w.axle === 'front') ? -1.0 : 1.0;
        const fyPrevW = this._FyPrev[w.id] || 0;
        comp_steer = sgnAx * kc * fyPrevW;
        if (this.S.longCompliance !== false) {
          const kl = (w.axle === 'front') ? this.kLongCompToe_F : this.kLongCompToe_R;
          if (kl !== 0) {
            const brkForce = -(this._FxLongPrev ? (this._FxLongPrev[w.id] || 0) : 0);
            comp_steer += (w.side === 'left' ? 1.0 : -1.0) * kl * brkForce;
          }
        }
        if (this.S.camberCompliance !== false) {
          const kcam = (w.axle === 'front') ? this.kCamberComp_F : this.kCamberComp_R;
          if (kcam !== 0) {
            camber_eff += (w.side === 'left' ? 1.0 : -1.0) * kcam * fyPrevW;
          }
        }
      }
      const steer_total = steer_driver + ws.bump_steer_rad + comp_steer;
      const v_tire_long = v_cp_x * Math.sin(steer_total) + v_cp_y * Math.cos(steer_total);
      const v_tire_lat  = v_cp_x * Math.cos(steer_total) - v_cp_y * Math.sin(steer_total);

      const alpha_inst = Math.atan2(v_tire_lat, Math.max(0.5, Math.abs(v_tire_long)));
      const v_rot = st.omega[w.id] * w.Re;
      const kappa_inst = (v_rot - v_tire_long) / Math.max(0.5, Math.abs(v_tire_long));
      this._alphaSt[w.id] = alpha_inst;
      this._kappaSt[w.id] = kappa_inst;
      const alpha = this.relaxOn ? this.alphaLat[w.id] : alpha_inst;
      const kappa = useCoupledLong ? kappa_inst : (this.relaxOn ? this.kappaLat[w.id] : kappa_inst);

      const tpW = (f.tpAxle && f.tpAxle[w.axle]) ? f.tpAxle[w.axle] : f.tpStep;
      let Fx_t = 0, Fy_t_base = 0, mf = null;
      if (Fz_w > 1.0) {
        mf = this.magicFormula(Fz_w, alpha, kappa, ws.mu, w.axle === 'front' ? this.kW_F : this.kW_R, w.axle);
        Fx_t = mf.Fx;
        Fy_t_base = mf.Fy;
      }
      const Fy_camber = (Fz_w > 1.0) ? ((w.side === 'left' ? -1.0 : 1.0) * tpW.Cg * camber_eff * Fz_w) : 0.0;
      let Fy_t = Fy_t_base + Fy_camber;
      if (Fz_w > 1.0) {
        const latAvail = Math.sqrt(Math.max(0.0, mf.D * mf.D - Fx_t * Fx_t));
        Fy_t = Math.max(-latAvail, Math.min(latAvail, Fy_t));
      }

      const Fx_body = Fx_t * Math.sin(steer_total) + Fy_t * Math.cos(steer_total);
      const Fy_body = Fx_t * Math.cos(steer_total) - Fy_t * Math.sin(steer_total);
      this._FyPrev[w.id] = Fy_t;
      if (this._FxLongPrev) this._FxLongPrev[w.id] = Fx_t;
      if (this._FBodyLatPrev) this._FBodyLatPrev[w.id] = Fx_body;
      if (this._FBodyLongPrev) this._FBodyLongPrev[w.id] = Fy_body;
      SumFx_tire += Fx_body;
      SumFy_tire += Fy_body;
      SumMz_tire += w.x * Fy_body - w.y * Fx_body;

      if (this.alignOn && Fz_w > 1.0) {
        const aPeak = Math.max(0.02, tpW.alphaPeak || 0.144);
        const q = alpha / aPeak;
        SumMz_tire += (this.trailPneu0 * Math.exp(-q * q) + this.trailMech) * Fy_t;
      }

      let throttleCmd = ctrl.throttle;
      const tcsBase = (this._launchProf && typeof this._launchProf.tcsLevel === 'number')
        ? this._launchProf.tcsLevel
        : (f.liveTune ? (f.liveTune.tcs ?? 2) : 2);
      const tcsLvl = (f.liveTune && typeof f.liveTune.tcs === 'number') ? f.liveTune.tcs : tcsBase;
      const kappaLimit = tpW.kappaPeak * (1.20 - 0.15 * Math.max(0, Math.min(5, tcsLvl)));
      if (tcsLvl > 0 && Math.abs(kappa) > kappaLimit && w.axle === 'rear') {
        throttleCmd = Math.max(0, throttleCmd * (1.0 - tcsLvl * 0.15));
      }
      const tcsScale = (ctrl.throttle > 1e-6) ? (throttleCmd / ctrl.throttle) : 1;
      if (w.axle === 'rear') { _tcsSumRear += tcsScale; _tcsCntRear++; }
      const T_drive = ptOut
        ? ((ptOut.tWheel ? ptOut.tWheel[WHEEL_IDX[w.id]]
                         : (w.axle === 'rear' ? ptOut.tRear : ptOut.tFront)) * ptDriveScale * tcsScale)
        : (w.axle === 'rear' ? (throttleCmd * 480.0 * drivePowerFactor)
                             : (throttleCmd * 120.0 * drivePowerFactor));
      let T_brake = (ctrl.brake * (w.axle === 'front' ? f.maxBrakeTorqueF * (f.bbias_eff / 0.58) : f.maxBrakeTorqueR * ((1.0 - f.bbias_eff) / 0.42)));
      let absTripped = false;
      if (f.absActiveMode && T_brake > 0 && !ws.isAirborne && st.u > 2.5) {
        const slipNeg = -kappa;
        if (slipNeg > 0.11) {
          const relief = Math.min(0.95, (slipNeg - 0.11) / 0.10);
          T_brake *= (1.0 - relief);
          absTripped = true;
        }
      }
      if (this.telemetry.absActive) this.telemetry.absActive[w.id] = absTripped;
      const iwEff = this.Iw + ((ptIwDrive > 0 && (ptIsDriveWheel ? ptIsDriveWheel[w.id] : (this._pt && typeof this._pt.isDriveWheel === "function" ? this._pt.isDriveWheel(w.id) : false))) ? ptIwDrive : 0);
      if (useCoupledLong) {
        const vDenomW = Math.max(0.5, Math.abs(v_tire_long));
        let kLongW = 0;
        if (!ws.isAirborne && mf && mf.D > 0) {
          const cKappa0 = tpW.Bx * tpW.Cy * mf.D;
          const kChord = (Math.abs(kappa) < 1e-4) ? cKappa0 : Math.min(cKappa0, Math.abs(Fx_t) / Math.abs(kappa));
          kLongW = kChord / vDenomW;
        }
        const D_w = iwEff + dt * kLongW * w.Re * w.Re;
        let T_brkSigned = 0;
        if (T_brake > 0) {
          const omCur = st.omega[w.id];
          if (Math.abs(omCur) > 1e-6) {
            const maxStopT = Math.abs(omCur) * iwEff / Math.max(1e-6, dt);
            T_brkSigned = Math.sign(omCur) * Math.min(T_brake, maxStopT);
          }
        }
        const T_netW = ws.isAirborne ? (T_drive - T_brkSigned) : (T_drive - T_brkSigned - Fx_t * w.Re);
        const dOm0 = (T_netW * dt) / D_w;
        const cosD = Math.cos(steer_total);
        const alphaU = (dt * kLongW * w.Re * cosD) / D_w;
        _wImp.push({ id: w.id, iwEff, kLongW, Re: w.Re, cosD, D_w, dOm0, alphaU, T_brake, T_drive, omPrev: st.omega[w.id] });
      } else {
        const sgn_w = st.omega[w.id] >= 0 ? 1.0 : -1.0;
        const T_net = (ws.isAirborne ? (T_drive - T_brake * sgn_w) : (T_drive - T_brake * sgn_w - Fx_t * w.Re));
        st.omega[w.id] += (T_net / iwEff) * dt;
      }

      this.telemetry.Fz[w.id] = Fz_w;
      this.telemetry.Fdamp[w.id] = Fdamp[w.id];
      this.telemetry.Fx[w.id] = Fx_body;
      this.telemetry.Fy[w.id] = Fy_body;
      this.telemetry.tr[w.id] = ws.tr;
      this.telemetry.camber[w.id] = ws.camber_deg;
      this.telemetry.toe[w.id] = ws.bump_steer_rad * (180.0 / Math.PI);
      this.telemetry.isKerb[w.id] = ws.isKerb;
      this.telemetry.z_road[w.id] = ws.z_road;
      this.telemetry.kappa[w.id] = kappa;
      this.telemetry.alpha[w.id] = alpha;
    }

    this._tcsEstimate = (ctrl.throttle <= 1e-6) ? 1 : ((_tcsCntRear > 0) ? (_tcsSumRear / _tcsCntRear) : 1);
    const aeroRes = this._computeAeroAndMoments(st, f, wheelStates, F_susp, SumFx_tire, SumFy_tire, SumMz_tire, ctrl, cosA, sinA, normEff);
    this._integrateAndRelax(st, f, useCoupledLong, _wImp, aeroRes, dt, cPsi, sPsi);
  }

  step(ctrl, env, dt_sec) {
    if (this._simStat) this._simStat.steps++;
    const MAX_SUB_DT = 0.001; // 1000Hz Sub-stepping
    let t_remain = Math.min(0.05, dt_sec);
    const alpha_slope = env.grade || 0;
    const cosA = Math.cos(alpha_slope), sinA = Math.sin(alpha_slope);
    const f = this._buildStepFrameConfig(ctrl, env);

    while (t_remain > 0) {
      const dt = Math.min(MAX_SUB_DT, t_remain);
      if (this._simStat) this._simStat.subSteps++;
      this._stepSubstep(ctrl, env, f, cosA, sinA, dt);
      t_remain -= dt;
    }
  }
}
window.VehicleDynamics15DOF = VehicleDynamics15DOF;

/**
 * Compile an immutable, JSON-serializable VehicleSnapshot from chassis config,
 * mechanism/calibration slice SIM, and optional overrides (`over`, `ptSpec`, `mu`, `roadIso`).
 */
function compileVehicleSnapshot(S_src, SIM_src, opts) {
  const o = opts || {};
  const cloneJson = (v) => (v === undefined || v === null) ? null : JSON.parse(JSON.stringify(v));
  const mergeObj = (dst, src) => {
    for (const k of Object.keys(src)) {
      const sv = src[k];
      if (sv && typeof sv === 'object' && !Array.isArray(sv) && dst[k] && typeof dst[k] === 'object' && !Array.isArray(dst[k])) {
        mergeObj(dst[k], sv);
      } else {
        dst[k] = cloneJson(sv);
      }
    }
    return dst;
  };
  const isSnapIn = !!(S_src && S_src._isSnapshot === true && S_src.S);
  const rawS = isSnapIn ? S_src.S : (S_src || (typeof S !== 'undefined' ? S : {}));
  const cfg = cloneJson(rawS) || {};
  if (o.over && typeof o.over === 'object') {
    mergeObj(cfg, o.over);
  }
  delete cfg._ptState;

  const rawSim = isSnapIn ? (S_src.SIM || {}) : (SIM_src || (typeof SIM !== 'undefined' ? SIM : {}) || {});
  const simSlice = {};
  const simKeys = [
    'mrRefF', 'mrRefR', 'rcH_F', 'rcH_R',
    'tireCalib', 'tireCalibF', 'tireCalibR', 'tireCalibEy', 'tireCalibEyF', 'tireCalibEyR',
    'userTire', 'userTireF', 'userTireR'
  ];
  for (const k of simKeys) {
    if (rawSim[k] !== undefined) simSlice[k] = cloneJson(rawSim[k]);
  }
  const pickMech = (m) => {
    if (!m || typeof m !== 'object') return null;
    const out = {};
    if (typeof m.anti === 'number') out.anti = m.anti;
    if (typeof m.rcH === 'number') out.rcH = m.rcH;
    if (Array.isArray(m.svic)) out.svic = m.svic.slice(0, 3);
    if (Array.isArray(m.cp)) out.cp = m.cp.slice(0, 3);
    if (Array.isArray(m.wc)) out.wc = m.wc.slice(0, 3);
    return out;
  };
  if (rawSim.mFR) simSlice.mFR = pickMech(rawSim.mFR);
  if (rawSim.mRR) simSlice.mRR = pickMech(rawSim.mRR);
  if (rawSim.swF && Array.isArray(rawSim.swF.rows)) simSlice.swF = { rows: cloneJson(rawSim.swF.rows) };
  if (rawSim.swR && Array.isArray(rawSim.swR.rows)) simSlice.swR = { rows: cloneJson(rawSim.swR.rows) };

  const ptMod = (typeof POWERTRAIN !== 'undefined' && POWERTRAIN) ? POWERTRAIN : null;
  const ptSpecRaw = o.ptSpec || (isSnapIn ? S_src.ptSpec : null) || cfg._ptSpec || (ptMod && ptMod.spec) || null;
  const ptSpec = ptSpecRaw ? cloneJson(ptSpecRaw) : null;
  const ptStateRaw = o.ptState || (isSnapIn ? S_src.ptState : null) || null;
  const ptState = ptStateRaw ? cloneJson(ptStateRaw) : null;
  if (ptSpec) cfg._ptSpec = ptSpec;

  const mrF = Math.abs(simSlice.mrRefF || (cfg.front && cfg.front.mr) || 0.75);
  const mrR = Math.abs(simSlice.mrRefR || (cfg.rear && cfg.rear.mr) || 0.78);
  const calcArbNm = (axleState, mr) => {
    if (!axleState || !axleState.arb || !(axleState.arb.d > 0)) return 0;
    if (cfg.arbModel === 'legacy') return axleState.arb.d ** 4 * 0.05;
    const fn = (typeof arbRate === 'function') ? arbRate : VehicleDynamics15DOF._arbRateInline;
    try {
      const r = fn(mr, axleState);
      return (r && isFinite(r.k) && r.k > 0) ? r.k * 1000.0 : 0;
    } catch (e) { return axleState.arb.d ** 4 * 0.05; }
  };
  const mVal = Math.max(150, cfg.mTotal || 1000);
  const wbMm = Number(cfg.wb) || 0;
  let inertia = (isSnapIn && S_src.derived) ? cloneJson(S_src.derived.inertia) : null;
  if (!inertia && typeof fsaeMassProps === 'function' && Math.abs(mVal - 235) <= 1.5 && Math.abs(wbMm - 1550) <= 5) {
    const mp = fsaeMassProps();
    inertia = { Ixx: mp.Ixx, Iyy: mp.Iyy, Izz: mp.Izz, src: 'inventory:fsae' };
  }
  const launchProf = (cfg.launchActive === true)
    ? cloneJson(cfg.launchCfg || (typeof LAUNCH_MODES !== 'undefined' ? (LAUNCH_MODES[cfg.launchMode || 'f1_clutch_launch'] || null) : null))
    : null;
  const roadIso = (cfg.road === 'iso') ? (cfg.roadCls || 'A') : null;
  const baseEnv = (isSnapIn && S_src.envDefaults) ? S_src.envDefaults : {};
  return {
    _isSnapshot: true,
    schemaVersion: 1,
    S: cfg,
    SIM: simSlice,
    ptSpec,
    ptState,
    derived: {
      kArbF: calcArbNm(cfg.front, mrF),
      kArbR: calcArbNm(cfg.rear, mrR),
      inertia,
      launchProf,
      roadIso
    },
    envDefaults: {
      mu: (o.mu !== undefined) ? o.mu
        : (baseEnv.mu !== undefined ? baseEnv.mu
          : ((typeof CIRCUIT_STAGE !== 'undefined' && typeof CIRCUIT_STAGE.mu === 'number' && isFinite(CIRCUIT_STAGE.mu)) ? CIRCUIT_STAGE.mu : null)),
      roadIso: (o.roadIso !== undefined) ? o.roadIso : (baseEnv.roadIso !== undefined ? baseEnv.roadIso : roadIso),
      liveTuning: o.liveTuning ? cloneJson(o.liveTuning) : (baseEnv.liveTuning ? cloneJson(baseEnv.liveTuning) : null)
    }
  };
}
VehicleDynamics15DOF.compileSnapshot = compileVehicleSnapshot;
if (typeof globalThis !== 'undefined') {
  globalThis.VehicleDynamics15DOF = VehicleDynamics15DOF;
  globalThis.UniversalAutoPilot = UniversalAutoPilot;
  globalThis.WHEEL_IDX = WHEEL_IDX;
  globalThis.applyWallCollision = applyWallCollision;
  globalThis.stageRoadIso = stageRoadIso;
  globalThis.compileVehicleSnapshot = compileVehicleSnapshot;
}
if (typeof window !== 'undefined') {
  window.compileVehicleSnapshot = compileVehicleSnapshot;
}
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ UniversalAutoPilot, WHEEL_IDX, applyWallCollision, stageRoadIso, VehicleDynamics15DOF, compileVehicleSnapshot });
