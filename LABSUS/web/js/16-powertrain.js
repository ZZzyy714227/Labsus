/* =====================================================================
   16-powertrain.js — G31 动力工坊（2026-09-05）
   段1 数据模型/校验/默认(legacy-equivalent)/状态/mapLookup
   段2 动力源(ICE/Motor) 段3 传动链 段4 电池 段5 组合器+step 段6 UI
   设计：docs/superpowers/specs/2026-09-05-powertrain-design.md
   计划：docs/superpowers/plans/2026-09-05-powertrain.md
   legacy 等价锚：默认规格轮上扭矩 == 旧常数（后 480 / 前 120，未乘 drivePowerFactor）
     曲轴 map 平直 1200 N·m × ratio(1) × final(1) = 轴 1200
     → splitFront 0.2 → 前轴 240（轮 120）/ 后轴 960（轮 480）
   F-61：window 导出与定义同文件
   ===================================================================== */
"use strict";
const POWERTRAIN = {
  isGlobalInstance: true,
  spec: null, state: null, customs: {},
  /** Create an isolated, instance-scoped powertrain engine without touching global POWERTRAIN.spec/state. */
  create(spec, initState) {
    const inst = Object.create(this);
    inst.isGlobalInstance = false;
    inst.customs = {};
    inst.spec = null;
    inst.state = null;
    const targetSpec = spec || (this.spec ? JSON.parse(JSON.stringify(this.spec)) : this.defaultSpec());
    const v = inst.setSpec(targetSpec);
    if (!v || !v.ok) {
      // Fall back to cloning validated defaults if caller supplied a partial synthetic spec,
      // while keeping raw spec fields intact when validate throws no structural error.
      if (targetSpec && typeof targetSpec === "object") {
        inst.spec = JSON.parse(JSON.stringify(targetSpec));
        inst.resetState();
      } else {
        inst.setSpec(this.defaultSpec());
      }
    }
    if (initState && typeof initState === "object") {
      inst.state = Object.assign(inst.state || {}, JSON.parse(JSON.stringify(initState)));
    }
    return inst;
  },
  defaultSpec() {
    return {
      architecture: "ice", drive: "awd_fixed", splitFront: 0.2,
      ice: { cyl: 8, layout: "V8", dispL: 4.0, idleRpm: 800, redlineRpm: 9000, fuelCutRpm: 9200,
             map: [[800, 1200], [2000, 1200], [5000, 1200], [9000, 1200]],
             fricA: 0, fricB: 0, fricC: 0, inertia: 0, throttleTau: 0 },
      motorF: null, motorR: null,
      battery: null,
      gearbox: { type: "manual", ratios: [1], finalDrive: 1, shiftTimeMs: 0, eff: 1.0,
                 autoUpFrac: 0.92, autoDownFrac: 0.55 },
      diff: { type: "open", bias: 1.0, lockNm: 0, slipRefRadS: 8 },
      diffF: null,
      diffR: null,
      centerDiff: null
    };
  },
  validate(sp) {
    const errs = [];
    if (!sp || typeof sp !== "object") return { ok: false, errors: ["spec(null or not object)"] };
    if (!["ice","ev","p2","p3","p4","series","powersplit"].includes(sp.architecture)) errs.push("architecture");
    if (!["fwd","rwd","awd_fixed","awd_center","tv"].includes(sp.drive)) errs.push("drive");
    if (!(sp.splitFront >= 0 && sp.splitFront <= 1)) errs.push("splitFront");
    if (sp.ice) {
      if (!Array.isArray(sp.ice.map) || sp.ice.map.length < 2 ||
          sp.ice.map.some(p => !Array.isArray(p) || p.length !== 2 || !(p[0] > 0) || !(p[1] >= 0))) errs.push("ice.map");
      /* I-1：map 转速点必须严格单调递增，否则插值分母可为零或负 */
      if (Array.isArray(sp.ice.map) && sp.ice.map.some((p, i) => i > 0 && !(p[0] > sp.ice.map[i - 1][0]))) errs.push("ice.map(ascending)");
      if (!(sp.ice.idleRpm > 0) || !(sp.ice.redlineRpm > sp.ice.idleRpm)) errs.push("ice.rpm");
      /* M-2：断油转速必须 ≥ 红线，否则物理上不可达 */
      if (sp.ice.fuelCutRpm !== undefined && !(sp.ice.fuelCutRpm >= sp.ice.redlineRpm)) errs.push("ice.fuelCutRpm");
    }
    if (sp.architecture !== "ev" && !sp.ice) errs.push("ice(required for non-ev)");
    if (sp.architecture === "ev" && sp.ice) errs.push("ice(forbidden for ev)");
    if (sp.architecture === "ice" && (sp.motorF || sp.motorR)) errs.push("motor(forbidden for ice)");
    if (sp.architecture === "ev" && !sp.motorF && !sp.motorR) errs.push("motor(required for ev)");
    if (sp.drive === "tv" && !(sp.motorF && sp.motorR)) errs.push("tv(requires motorF & motorR)");
    /* M-3：混动架构必须至少一台电机 */
    if (["p2","p3","p4","series","powersplit"].includes(sp.architecture) && !sp.motorF && !sp.motorR) errs.push("motor(required for hybrid)");
    if (sp.gearbox) {
      if (!Array.isArray(sp.gearbox.ratios) || sp.gearbox.ratios.length < 1 ||
          sp.gearbox.ratios.some(r => !(r > 0))) errs.push("gearbox.ratios");
      if (!(sp.gearbox.finalDrive > 0)) errs.push("gearbox.finalDrive");
      if (!(sp.gearbox.shiftTimeMs >= 0)) errs.push("gearbox.shiftTimeMs");
    }
    for (const k of ["motorF", "motorR"]) if (sp[k]) {
      if (!(sp[k].peakTorqueNm > 0) || !(sp[k].peakPowerKw > 0) || !(sp[k].maxRpm > 0)) errs.push(k);
      /* I-1：baseRpm 一致性校验——若提供则必须与 P/T 拐点匹配（±5%） */
      if (sp[k].baseRpm !== undefined && sp[k].peakTorqueNm > 0 && sp[k].peakPowerKw > 0) {
        const knee = 30 * sp[k].peakPowerKw * 1000 / (Math.PI * sp[k].peakTorqueNm);
        if (Math.abs(sp[k].baseRpm - knee) / sp[k].baseRpm >= 0.05) errs.push(`${k}.baseRpm(inconsistent with P/T)`);
      }
    }
    if (sp.battery) {
      if (!(sp.battery.capacityKwh > 0)) errs.push("battery.capacityKwh");
      if (sp.battery.soc0 !== undefined && !(sp.battery.soc0 >= 0 && sp.battery.soc0 <= 1)) errs.push("battery.soc0");
    }
    /* Task4 审查修复：电气化架构（ev + 含 motor 的混动 p2/p3/p4/series/powersplit）必须携带 battery，
       否则段5 组合器的 SOC 积分/充放钳制无落点，能量流不守恒。 */
    if (sp.architecture === "ev" && !sp.battery) errs.push("battery(required for electrified)");
    if (["p2","p3","p4","series","powersplit"].includes(sp.architecture) &&
        (sp.motorF || sp.motorR) && !sp.battery) errs.push("battery(required for electrified)");
    /* G31-P10-1：中央差速可选——缺省 null（awd_fixed/其他）不校验；
       携带时 lockNm 必须 ≥0（负预紧无物理意义），slipRefRadS（若给）必须 >0。 */
    if (sp.centerDiff !== null && sp.centerDiff !== undefined) {
      if (!(sp.centerDiff.lockNm >= 0)) errs.push("centerDiff.lockNm");
      if (sp.centerDiff.slipRefRadS !== undefined && !(sp.centerDiff.slipRefRadS > 0)) errs.push("centerDiff.slipRefRadS");
    }
    for (const dk of ["diffF", "diffR"]) {
      const df = sp[dk];
      if (df !== null && df !== undefined) {
        if (!["open", "lsd", "locked"].includes(df.type)) errs.push(dk + ".type");
        if (df.bias !== undefined && !(df.bias >= 1)) errs.push(dk + ".bias");
        if (df.lockNm !== undefined && !(df.lockNm >= 0)) errs.push(dk + ".lockNm");
        if (df.slipRefRadS !== undefined && !(df.slipRefRadS > 0)) errs.push(dk + ".slipRefRadS");
      }
    }
    return { ok: errs.length === 0, errors: errs };
  },
  setSpec(sp) {
    const v = this.validate(sp);
    if (!v.ok) return v;
    this.spec = JSON.parse(JSON.stringify(sp));
    this.resetState();
    /* 2026-11-20（性能档位融合）：工坊/预设改规格时通知档位层。
       我们自己写档位规格时 `PERF._applying === true`，不会误判成用户自定义；
       外部调用（工坊选预设/应用草稿）则把档位标记为「自定义」。 */
    try {
      if (this.isGlobalInstance && typeof PERF !== 'undefined' && PERF && PERF._applying !== true &&
          typeof PERF.onPowerChanged === 'function') PERF.onPowerChanged(this.spec);
    } catch (e) { /* PERF 尚未定义（本文件头部 setSpec(defaultSpec) 初始化）：忽略 */ }
    return v;
  },
  resetState() {
    const sp = this.spec || this.defaultSpec();
    this.state = {
      /* M-1：EV 无曲轴，iceOmega 置 0（非 EV 无 ice 时同样置 0，不伪造怠速）；
         下游组合器（段5）不得对该值做除法或扭矩计算 */
      iceOmega: (sp.architecture !== "ev" && sp.ice) ? sp.ice.idleRpm * Math.PI / 30 : 0,
      gearIdx: 0, shiftT: 0, shiftDir: 0,
      /* C3(G31-FR)：换挡完成后的【反向】锁止窗口（剩余 ms）与刚完成的换挡方向。
         防大齿比间隔箱升挡后转速直接落到 downFrac 以下造成的 1↔2 挡往复振荡。 */
      shiftLockT: 0, shiftLockDir: 0,
      soc: sp.battery ? (sp.battery.soc0 !== undefined ? sp.battery.soc0 : 0.8) : 1,
      thrSm: 0
    };
  },
  /* 扭矩 map 查表：控制点线性插值，端点外钳位 */
  mapLookup(map, x) {
    if (!Array.isArray(map) || map.length === 0) return 0;
    if (x <= map[0][0]) return map[0][1];
    for (let i = 1; i < map.length; i++) {
      if (x <= map[i][0]) {
        const x0 = map[i - 1][0], y0 = map[i - 1][1], x1 = map[i][0], y1 = map[i][1];
        return y0 + (y1 - y0) * (x - x0) / Math.max(1e-9, x1 - x0);
      }
    }
    return map[map.length - 1][1];
  },
  /* ICE 曲轴扭矩：map×cmd − 摩擦/泵气损失。
     断油（rpm>fuelCut）后驱动=0 但摩擦保留 → 负扭矩=发动机制动。
     摩擦随油门减小而占比升高（泵气损失在节气门关闭时最大）：
       fric_eff = fric × (0.35 + 0.65×(1−c_eff))
     M-3：0.35 = WOT 机械摩擦占比经验值；0.65 = 泵气损失占比，可后续替换为 MAP 模型。
     断油时节气门视为全关（c_eff=0）→ 满泵气损失，与"节气门关闭时最大"一致。 */
  iceTorque(rpm, cmd) {
    const ice = this.spec ? this.spec.ice : null;
    if (!ice) return 0;
    const c = Math.max(0, Math.min(1, cmd));
    const tMap = this.mapLookup(ice.map, rpm);
    const fric = (ice.fricA || 0) + (ice.fricB || 0) * rpm + (ice.fricC || 0) * rpm * rpm;
    const cut = rpm > (ice.fuelCutRpm !== undefined ? ice.fuelCutRpm : 1e9);
    const drive = cut ? 0 : tMap * c;
    const c_eff = cut ? 0 : c;
    return drive - fric * (0.35 + 0.65 * (1 - c_eff));
  },
  /* Motor 扭矩：恒扭矩区(rpm<base)→恒功率区(T=P/ω)。
     cmd<0 = 回收：受 regenMaxKw 与 SOC 双重限制。
     SOC 降额：放电 soc<0.2 线性降额至 0（soc=0.05 截止）；回收 soc>0.95 线性降额。
     M-2：支持负 rpm（反转）——ω 取绝对值，扭矩乘 sgn(rpm)。
     G31-P10-2：maxRpm 是 ECU/逆变器超转保护（硬截止），不是软衰减——
     |rpm| 超过 maxRpm 时驱动与回收一律归零（超转不回收：转子反电动势超限后
     逆变器无法安全施加制动扭矩）；maxRpm 缺失/非有限 → 不启用截止（向后兼容）。 */
  motorTorque(motor, rpm, cmd, soc) {
    /* I-2：NaN 防护——缺少有效 peakTorqueNm/peakPowerKw 时直接返回 0 */
    if (!motor || !(motor.peakTorqueNm > 0) || !(motor.peakPowerKw > 0)) return 0;
    if (motor.maxRpm !== undefined && Number.isFinite(motor.maxRpm) && Math.abs(rpm) > motor.maxRpm) return 0;
    const wAbs = Math.max(1, Math.abs(rpm) * Math.PI / 30);
    const sgn = (rpm < 0) ? -1 : 1;
    const Tp = motor.peakPowerKw * 1000 / wAbs;
    const cap = Math.min(motor.peakTorqueNm, Tp);
    if (cmd >= 0) {
      let derate = 1;
      if (soc !== undefined && soc < 0.2) derate = Math.max(0, (soc - 0.05) / 0.15);
      return cap * Math.min(1, cmd) * derate * sgn;
    }
    const Rcap = Math.min(cap, (motor.regenMaxKw !== undefined ? motor.regenMaxKw : motor.peakPowerKw) * 1000 / wAbs);
    let derate = 1;
    if (soc !== undefined && soc > 0.95) derate = Math.max(0, (1 - soc) / 0.05);
    return -Rcap * Math.min(1, -cmd) * derate * sgn;
  },
  /* I-1(G31-P6)：判断当前规格是否携带真实传动比（非 legacy 恒等箱）。
     legacy 默认 gearbox = { ratios:[1], finalDrive:1 } → 恒等传动 → iceOmega=轮速，
     HUD/声浪若直接读 iceOmega 会塌到轮速/怠速。本方法供下游判据：
     true = 存在真实齿轮比，可信任 iceOmega 作为 rpm 源。 */
  hasRealDrivetrain() {
    const g = this.spec && this.spec.gearbox;
    return !!(g && !(g.ratios.length === 1 && g.ratios[0] === 1 && g.finalDrive === 1));
  },
  /* G31-P10-4：当前生效 spec 是否仍与 legacy-equivalent 默认物理等价。
     true → payload 不发嵌套 powertrain 字段（与旧行为逐字节一致，对拍锚）；
     false → 09-track.js 把 spec 发给 Python 引擎。
     逐项比较影响物理的字段（map 平直性/比表/惯量/摩擦/架构/驱动/分裂比），
     不比 UI 专用字段（slipRefRadS 等在缺省 open diff 下无物理效应）。 */
  isLegacyEquivalent() {
    const sp = this.spec;
    if (!sp) return true;
    if (sp.architecture !== "ice" || sp.drive !== "awd_fixed") return false;
    if (Math.abs((sp.splitFront || 0) - 0.2) > 1e-12) return false;
    if (sp.motorF || sp.motorR || sp.battery) return false;
    const g = sp.gearbox;
    if (!g || g.ratios.length !== 1 || g.ratios[0] !== 1 || g.finalDrive !== 1 ||
        (g.eff !== undefined && g.eff !== 1) || (g.shiftTimeMs || 0) !== 0) return false;
    const d = sp.diff;
    if (d && d.type && d.type !== "open") return false;
    if (sp.diffF && sp.diffF.type && sp.diffF.type !== "open") return false;
    if (sp.diffR && sp.diffR.type && sp.diffR.type !== "open") return false;
    const ice = sp.ice;
    if (!ice) return false;
    if ((ice.fricA || 0) !== 0 || (ice.fricB || 0) !== 0 || (ice.fricC || 0) !== 0) return false;
    if ((ice.inertia || 0) !== 0 || (ice.throttleTau || 0) !== 0) return false;
    const m = ice.map;
    if (!Array.isArray(m) || m.length === 0) return false;
    const t0 = m[0][1];
    if (Math.abs(t0 - 1200) > 1e-9) return false;
    return m.every(p => Math.abs(p[1] - t0) < 1e-9);
  },
  /* M-1(G31-P6-fix)：封装 rpm 源判据——architecture==="ev"（直驱，无曲轴/iceOmega
     不可用，rpm 源必须落到驱动轮速）或 hasRealDrivetrain()（存在真实齿轮比，
     iceOmega 可信）二者任一为真时，state.iceOmega/驱动轮速才作为 HUD rpm 源。
     `11-stages.js`（HUD renderCircuitTelemetry）使用此判据。
     （2026-11-20：赛道模式的声浪功能已整体移除，`13-engine-sound.js` 不再存在。）
     legacy 恒等箱 + 非 EV → false（回退轮速×齿比估算，保对拍锚）。 */
  hasLiveRpmSource() {
    return !!(this.spec && this.state &&
      (this.spec.architecture === "ev" || this.hasRealDrivetrain()));
  },
  /* ═══ 段3 传动链：gearbox 换挡状态机 + 反射惯量 ═══
     I1(G31-FR)：驱动轮判定——反射惯量只应加到【实际接收驱动扭矩】的轮上。
     fwd → FL/FR；rwd → RL/RR；awd_fixed/awd_center/tv → 四轮。
     未知 wheelId / spec 缺失 → false（失效安全，接线层按 0 处理，不污染 Iw）。 */
  isDriveWheel(wheelId) {
    const d = this.spec ? this.spec.drive : null;
    if (d === "awd_fixed" || d === "awd_center" || d === "tv") return true;
    const isF = (wheelId === "FL" || wheelId === "FR");
    const isR = (wheelId === "RL" || wheelId === "RR");
    if (!isF && !isR) return false;
    if (d === "fwd") return isF;
    if (d === "rwd") return isR;
    return false;
  },
  /* I1(G31-FR)：驱动轮数（归一分母）。spec/drive 缺失 → 0。 */
  driveWheelCount() {
    const d = this.spec ? this.spec.drive : null;
    if (d === "awd_fixed" || d === "awd_center" || d === "tv") return 4;
    if (d === "fwd" || d === "rwd") return 2;
    return 0;
  },
  /* 反射到【单个驱动轮】的旋转惯量（kg·m²/轮）：(I_ice + I_motCoupled)×(ratio×final)²/nDrive。
     I-2(G31-P6)：nDrive 按驱动轮数归一——awd/tv=4 轮、fwd/rwd=2 轮。
     I1(G31-FR)：本值只应加到 isDriveWheel(id)===true 的轮上（接线层负责筛选）；
       旧接线把它加到全 4 轮 → 非驱动轮 Iw 被无物理依据地放大、且驱动轴等效质量翻倍。
     legacy 默认 inertia=0 → 0，15-DOF 的 Iw 不变（等价锚）。
     p2 架构电机在 ICE 与 gearbox 之间同轴 → 计入；p3/p4 电机在箱后直连轮轴
       （速比 1，放大量可忽略）→ 沿用不计。
     G31-P10-2：ev/series/powersplit 的驱动电机经减速器(ratio×finalDrive)接轮 →
       按【实际驱动电机】求和计入（电机不出力 → 其惯量不经传动链到轮，不计）：
       ev：fwd→motorF、rwd→motorR、tv/awd_*→双电机（与 step 出力分支同判据）；
       series：轮端只由电机驱动 → 计存在的电机（预设为 motorR）；
       powersplit：motorB(motorR 字段) 与 ICE 同在驱动轴 → 计 motorR；
         motorF(MG1) 为发电角色不进轮 → 不计（fwd/rwd 同）。
       单值函数的固有限制：双电机 inertia 不对称时前后轮取同值（求和/nDrive 近似）。
     ICE 惯量：series 的 ICE 只发电不接轮 → 不计入（P10-2 修正）；
       powersplit 的 ICE 经行星排机械路径耦合 → 保留计入（简化，与 P10-1 前现状一致）；
       ev 无曲轴。 */
  reflectedInertiaPerDriveWheel() {
    const sp = this.spec, st = this.state;
    if (!sp || !st || !sp.gearbox) return 0;
    const r = (sp.gearbox.ratios[st.gearIdx] || 1) * sp.gearbox.finalDrive;
    const arch = sp.architecture;
    let I = 0;
    if (sp.ice && arch !== "series") {
      I += (sp.ice.inertia || 0);   // series ICE 不接轮不计；ev 无 ice；其余（含 powersplit）保留
    }
    if (arch === "p2") {
      I += (sp.motorF ? (sp.motorF.inertia || 0) : 0) + (sp.motorR ? (sp.motorR.inertia || 0) : 0);
    } else if (arch === "ev") {
      /* 只计实际出力的电机（与 step 的 ev 出力分支同判据：fwd/rwd 单电机，其余双电机） */
      if (sp.drive === "fwd") I += (sp.motorF ? (sp.motorF.inertia || 0) : 0);
      else if (sp.drive === "rwd") I += (sp.motorR ? (sp.motorR.inertia || 0) : 0);
      else I += (sp.motorF ? (sp.motorF.inertia || 0) : 0) + (sp.motorR ? (sp.motorR.inertia || 0) : 0);
    } else if (arch === "series") {
      /* series 的出力分支不按 drive 过滤（存在的电机都出力）→ 求和同判据 */
      I += (sp.motorF ? (sp.motorF.inertia || 0) : 0) + (sp.motorR ? (sp.motorR.inertia || 0) : 0);
    } else if (arch === "powersplit") {
      if (sp.drive === "awd_fixed" || sp.drive === "awd_center") {
        I += (sp.motorF ? (sp.motorF.inertia || 0) : 0) + (sp.motorR ? (sp.motorR.inertia || 0) : 0);
      } else {
        I += (sp.motorR ? (sp.motorR.inertia || 0) : 0);   // 仅 motorB 进驱动轴；MG1 不计
      }
    }
    const nDrive = Math.max(1, this.driveWheelCount());
    return I * r * r / nDrive;
  },
  /* 向后兼容别名（既有调用点/测试沿用）——语义即“每驱动轮”反射惯量。 */
  reflectedInertia() { return this.reflectedInertiaPerDriveWheel(); },
  /* 换挡状态机推进（每子步调用）。返回 true = 本子步处于扭矩中断期。
     完成时：gearIdx += shiftDir、iceOmega 跳变 = wheelOmegaAxle×ratio_new×final
     （刚性传动链运动学耦合；离合器结合瞬态不做半联动物理，见设计非目标）。 */
  advanceGearbox(dt, wheelOmegaAxle) {
    const sp = this.spec, st = this.state;
    if (!sp || !st || !sp.gearbox) return false;
    /* M：dt 必须有限，否则 shiftT -= NaN 会把状态机推入 NaN 死锁 */
    if (!Number.isFinite(dt)) return false;
    /* C3(G31-FR)：反向锁止窗口递减（与换挡计时同源，每子步一次） */
    if (st.shiftLockT > 0) {
      st.shiftLockT -= dt * 1000;
      if (st.shiftLockT <= 0) { st.shiftLockT = 0; st.shiftLockDir = 0; }
    }
    if (st.shiftT > 0) {
      st.shiftT -= dt * 1000;
      if (st.shiftT <= 0) {
        const dirDone = st.shiftDir;
        st.gearIdx = Math.max(0, Math.min(sp.gearbox.ratios.length - 1, st.gearIdx + st.shiftDir));
        st.shiftDir = 0; st.shiftT = 0;
        st.iceOmega = (wheelOmegaAxle || 0) * (sp.gearbox.ratios[st.gearIdx] || 1) * sp.gearbox.finalDrive;
        /* C3：换挡完成 → 开启反向锁止窗口（只挡反向，同向与 requestShift 不受影响） */
        st.shiftLockDir = dirDone; st.shiftLockT = this.SHIFT_LOCK_MS;
      }
      return true;
    }
    return false;
  },
  /* 换挡请求（dir=+1 升 / −1 降）。越界或正在换挡时忽略（幂等，无副作用）。 */
  requestShift(dir) {
    const sp = this.spec, st = this.state;
    /* M：dir 定义域守卫——仅允许 +1/−1，其他值（0/2/NaN/字符串）一律拒绝，
       避免 ni = gearIdx + 2 造成的跳挡与 shiftDir=0 的“永久换挡中”死锁。 */
    if (dir !== 1 && dir !== -1) return;
    if (!sp || !st || !sp.gearbox || st.shiftT > 0) return;
    const ni = st.gearIdx + dir;
    if (ni < 0 || ni >= sp.gearbox.ratios.length) return;
    st.shiftDir = dir;
    st.shiftT = Math.max(1, sp.gearbox.shiftTimeMs || 1);
  },
  /* C3(G31-FR)：自动换挡白名单——auto/dct/seq/cvt 四类具备自动换挡能力；
     manual 仍为纯手动（由 shiftCmdFromRpm 转速律或 UI 显式驱动）。
     白名单外（undefined、"single"、"AUTO" 大小写不符等）一律不自动换挡，
     由 requestShift 显式驱动。
     终审缺陷：旧白名单仅 auto/dct → 6 内置预设里 5 个（GT3=manual、FSAE=seq、
     THS=cvt，以及 EV/串联的转速源缺失）全部卡 1 挡，极速被齿比封顶。
     说明：cvt（e-CVT）通常 ratios.length===1 → 天然不越界换挡，纳入白名单只为
     多速比 e-CVT/模拟挡位留口子，不改变 THS 预设行为。 */
  AUTO_GB_TYPES: ["auto", "dct", "seq", "cvt"],
  /* C3：换挡完成后的反向锁止窗口（ms）。齿比间隔大的箱（如 P3 预设 3.5→2.1）
     升挡后转速比直接落到 autoDownFrac 以下 → 1↔2 挡往复振荡、永远升不上去
     （终审实测 P3 极速卡在 ~49 km/h）。锁止只挡【反向】、不挡同向，
     也不影响 requestShift 的显式请求（驾驶员意图优先）。 */
  SHIFT_LOCK_MS: 400,
  /* C3(G31-FR)：架构感知红线（换挡判据的分母）。
     ev/series/powersplit：驱动电机不经曲轴 → 用驱动电机 maxRpm（取轴与 shiftRpm
       一致：fwd 看前电机、其余看后电机）；EV 的 iceOmega≡0、series/powersplit 的
       iceOmega 是发电控制律转速，二者均不可用作换挡判据。
     ice/p2/p3/p4：曲轴经齿轮刚性耦合 → ice.redlineRpm。
     缺失时逐级回退，最后回退 9000（防御，不抛错）。 */
  shiftRedlineRpm() {
    const sp = this.spec;
    if (!sp) return 0;
    const motRed = (sp.drive === "fwd")
      ? (sp.motorF ? sp.motorF.maxRpm : (sp.motorR ? sp.motorR.maxRpm : 0))
      : (sp.motorR ? sp.motorR.maxRpm : (sp.motorF ? sp.motorF.maxRpm : 0));
    const iceRed = sp.ice ? (sp.ice.redlineRpm || 0) : 0;
    if (sp.architecture === "ev") return motRed || 9000;
    if (sp.architecture === "series" || sp.architecture === "powersplit") return motRed || iceRed || 9000;
    return iceRed || motRed || 9000;
  },
  /* 自动换挡策略（白名单 AUTO_GB_TYPES）：rpm/红线 超 autoUpFrac 升、低于 autoDownFrac 降。
     入参 rpm 由 step() 传入 shiftRpm（架构感知转速源），也可由外部直接调用。
     C3：受 SHIFT_LOCK_MS 反向锁止约束（只挡反向）。 */
  autoShift(rpm) {
    const sp = this.spec, st = this.state;
    if (!sp || !st || !sp.gearbox) return;
    if (!Number.isFinite(rpm) || !(rpm >= 0)) return;
    if (this.AUTO_GB_TYPES.indexOf(sp.gearbox.type) < 0) return;
    if (st.shiftT > 0) return;
    const red = this.shiftRedlineRpm();
    if (!(red > 0)) return;
    const rr = rpm / red;
    const up = (sp.gearbox.autoUpFrac !== undefined ? sp.gearbox.autoUpFrac : 0.92);
    const dn = (sp.gearbox.autoDownFrac !== undefined ? sp.gearbox.autoDownFrac : 0.55);
    const locked = (st.shiftLockT > 0);
    if (rr > up && st.gearIdx < sp.gearbox.ratios.length - 1) {
      if (!(locked && st.shiftLockDir === -1)) this.requestShift(1);
    } else if (rr < dn && st.gearIdx > 0) {
      if (!(locked && st.shiftLockDir === 1)) this.requestShift(-1);
    }
  },
  /* C3(G31-FR)：手动/序列箱的换挡生产者——简单转速律（“手动箱自动离合”简化）。
     设计取舍：UI 换挡键需要键盘焦点管理 + 三处舞台 ctrl 构造改造，成本高；
     本律由接线层（11-stages.js VehicleDynamics15DOF.step）每子步调用并写入
     demand.shiftCmd；驾驶员显式换挡（ctrl.shiftCmd=±1）优先级更高。
     upFrac=0.95（近红线升挡）/ downFrac=0.55（低转降挡），中间带保持；
     与 autoShift 同享 SHIFT_LOCK_MS 反向锁止。返回 +1/−1/0（不直接改状态）。 */
  shiftCmdFromRpm(rpm, upFrac, downFrac) {
    const sp = this.spec, st = this.state;
    if (!sp || !st || !sp.gearbox) return 0;
    if (!Number.isFinite(rpm) || !(rpm >= 0)) return 0;
    const g = sp.gearbox;
    const red = this.shiftRedlineRpm();
    if (!(red > 0)) return 0;
    if (st.shiftT > 0) return 0;
    const up = Number.isFinite(upFrac) ? upFrac : 0.95;
    const dn = Number.isFinite(downFrac) ? downFrac : 0.55;
    const rr = rpm / red;
    const locked = (st.shiftLockT > 0);
    if (rr > up && st.gearIdx < g.ratios.length - 1) return (locked && st.shiftLockDir === -1) ? 0 : 1;
    if (rr < dn && st.gearIdx > 0) return (locked && st.shiftLockDir === 1) ? 0 : -1;
    return 0;
  },
  /* 电池 SOC 积分：dSoc = −P_net·dt/(cap×3.6e6)。P_net>0=放电、<0=充电。
     钳位 [0,1]；无 battery / 非有限输入 → no-op（失效安全）。
     充放功率上限（maxDischargeKw/maxChargeKw）由调用方（段 5 组合器）在
     计算 P_net 前钳制——本方法只做积分，保持单一职责。 */
  integrateBattery(P_net_W, dt) {
    const b = this.spec ? this.spec.battery : null;
    const st = this.state;
    if (!b || !st) return;
    if (!Number.isFinite(P_net_W) || !Number.isFinite(dt)) return;
    /* Task4 审查修复：dt 必须为正（dt=0/负 → no-op，避免零步长或倒流积分） */
    if (!(dt > 0)) return;
    /* Task4 审查修复：soc 已损坏（NaN/Infinity）时不再积分，防止污染扩散 */
    if (!Number.isFinite(st.soc)) return;
    st.soc = Math.max(0, Math.min(1, st.soc - P_net_W * dt / (b.capacityKwh * 3.6e6)));
  },
  /* ═══ 段4b 差速器分配（G31-P10-1）═══
     distributeAxle：把【一根轴】的扭矩分到左右轮 → [tL, tR]（N·m/轮）。
       open/缺省：[tAxle/2, tAxle/2]（legacy 语义，逐位不变，忽略 fz 与速差）。
       locked：两轮锁死同速 → 按垂直载荷分配 [tAxle·fzL/(fzL+fzR), …]；fz 和 ≤0 退化 50/50。
       lsd：开式基础上从快轮向慢轮转移，转移量
              Ttrans = min(lockNm, ((bias−1)/(bias+1))·|tAxle|/2 + lockNm·min(1,|Δω|/slipRef))
            Δω = wR − wL（正 = 右轮快 → 向左轮转移）；slipRef = diff.slipRefRadS ?? 8 rad/s 满锁。
            Tsign：Δω≥0 → +1（向左轮，右连续约定）；否则 −1（向右轮）。
       守恒：tR ≡ tAxle − tL（逐位），任意输入 |tL+tR−tAxle| < 1e−12。 */
  distributeAxle(tAxle, wL, wR, fzL, fzR, diff) {
    const ty = diff ? diff.type : "open";
    if (ty === "locked") {
      const fl = fzL || 0, fr = fzR || 0, fs = fl + fr;
      if (fs > 0) { const tL = tAxle * fl / fs; return [tL, tAxle - tL]; }
      return [tAxle / 2, tAxle / 2];
    }
    if (ty === "lsd") {
      const bias = (Number.isFinite(diff.bias) && diff.bias >= 1) ? diff.bias : 1;
      const lockNm = (Number.isFinite(diff.lockNm) && diff.lockNm > 0) ? diff.lockNm : 0;
      const slipRef = (Number.isFinite(diff.slipRefRadS) && diff.slipRefRadS > 0) ? diff.slipRefRadS : 8;
      const dW = (wR || 0) - (wL || 0);
      const ramp = lockNm * Math.min(1, Math.abs(dW) / Math.max(1e-3, slipRef));
      const Ttrans = Math.min(lockNm, ((bias - 1) / (bias + 1)) * Math.abs(tAxle) / 2 + ramp);
      const Tsign = dW >= 0 ? 1 : -1;   // 右轮快(含零速差)→向左轮转移；对 Δω>0 右连续
      const tL = tAxle / 2 + Tsign * Ttrans;
      return [tL, tAxle - tL];
    }
    return [tAxle / 2, tAxle / 2];   // open / 未知类型 → 对称（失效安全）
  },
  /* distributeCenter：中央差速——单源【总扭矩】按 splitFront 前后分裂，速差时向慢轴转移。
     返回 [tFrontAxle, tRearAxle]（N·m/轴，未 /2）。cd = spec.centerDiff（缺省 lockNm 0 → 纯
     splitFront）。当前后轴轮速不等且有 lockNm：向慢轴转移 min(lockNm, lockNm·min(1,|Δω|/slipRef))。
     守恒：tR ≡ tTotal − tF（逐位）。awd_fixed 不经此路（组合器保持现状纯 splitFront，逐位不变）。 */
  distributeCenter(tTotal, wF, wR, splitFront, cd) {
    const tF0 = tTotal * splitFront;
    let tF = tF0;
    const lock = (cd && Number.isFinite(cd.lockNm) && cd.lockNm > 0) ? cd.lockNm : 0;
    if (lock > 0) {
      const slipRef = (cd && Number.isFinite(cd.slipRefRadS) && cd.slipRefRadS > 0) ? cd.slipRefRadS : 8;
      const dW = wF - wR;   // 正 = 前轴快 → 借向后轴（前减）；负 = 后轴快 → 前增（向慢轴）
      if (dW !== 0) {
        const Ttrans = Math.min(lock, lock * Math.min(1, Math.abs(dW) / Math.max(1e-3, slipRef)));
        const sgn = dW > 0 ? -1 : 1;
        tF = tF0 + sgn * Ttrans;
      }
    }
    return [tF, tTotal - tF];
  },
  /* ═══ 段5 组合器 + step 主循环 ═══
     step(dt, demand, wheelOmega)：每子步调用一次（在 15-DOF 轮循环之前）。
       demand     = { throttle, brake, shiftCmd?, tvBias?, tcsRear? }
       wheelOmega = { FL, FR, RL, RR }（rad/s）
     返回 { tFront, tRear, tWheel|null, iceRpm, shiftRpm, gearIdx, soc, shifting, P_gen, P_out }
       tFront/tRear = 单轮驱动扭矩（轴扭矩 / 2，与 legacy 常数 480/120 同量纲，未乘 drivePowerFactor）
       tWheel       = 逐轮 [FL,FR,RL,RR]：drive==='tv'（tvBias 分裂）或差速器产出左/右非对称
                      （locked 按载荷 / lsd 速差转移）时；否则 null（对称，走 tFront/tRear）
       shiftRpm     = C3(G31-FR) 架构感知换挡转速源（ev/series/powersplit → 电机 rpm，
                      其余 → iceRpm）；接线层的换挡生产者与 HUD/声浪应统一取此值
       P_gen        = ICE 发电功率（W，仅 series/powersplit > 0）
       P_out        = G31-P10-2 轮上机械功率（W，正=驱动 负=制动/回收；tWheel 时逐轮×各轮 ω）
     tWheel 为逐轮扭矩（不再 /2）；tFront/tRear 为轴扭矩/2——接线层勿对 tWheel 再除 2。
     七架构功率流见各 case 注释。TCS 机械通道不在本层（接线层按轮滑移切轮扭矩）。
     I-3(G31-P6-fix)：dm.tcsRear（默认 1）为 TCS 能量通道——仅缩放 P_mot 中后电机
       贡献（T_motR×tcsRear 进 P_mot，用于 SOC/油耗积分的能量近似守恒），不影响
       tFront/tRear/tWheel 轮扭矩输出（机械通道由接线层轮循环内 tcsScale 单独切）。 */
  step(dt, demand, wheelOmega) {
    const sp = this.spec || this.defaultSpec();
    if (!this.state) this.resetState();
    const st = this.state;
    const g = sp.gearbox || { ratios: [1], finalDrive: 1, eff: 1, type: "manual" };
    const dm = demand || {}, wo = wheelOmega || {};
    /* I-3(G31-P6-fix)：TCS 能量通道——dm.tcsRear（默认 1，钳位 [0,1]，NaN/非数值回退 1）
       仅用于下方 P_mot 中后电机贡献的缩放，不进入任何扭矩输出路径。 */
    const tcsRear = (typeof dm.tcsRear === "number" && Number.isFinite(dm.tcsRear))
      ? Math.max(0, Math.min(1, dm.tcsRear)) : 1;
    /* 轴平均轮速（rad/s） */
    const wF = 0.5 * ((wo.FL || 0) + (wo.FR || 0));
    const wR = 0.5 * ((wo.RL || 0) + (wo.RR || 0));
    const iceAxleW = (sp.drive === "fwd") ? wF : wR;   // ICE 运动学耦合参考轴
    const thr = Math.max(0, Math.min(1, dm.throttle || 0));
    const brk = Math.max(0, Math.min(1, dm.brake || 0));
    /* 电机指令：油门驱动为正；制动强于油门时反转矩回收（regen） */
    const motCmd = (brk > thr) ? -brk : thr;
    /* 油门一阶惯性（throttleTau）；tau→0.001 时单步即达目标（legacy 等价锚要求瞬时响应） */
    const tau = Math.max(0.001, sp.ice ? (sp.ice.throttleTau || 0) : 0);
    if (Number.isFinite(dt)) st.thrSm += (thr - st.thrSm) * Math.min(1, dt / tau);
    const cmd = Math.max(0, Math.min(1, st.thrSm));
    /* 显式换挡请求（仅 +1/−1 生效，requestShift 内自守卫） */
    if (dm.shiftCmd === 1 || dm.shiftCmd === -1) this.requestShift(dm.shiftCmd);
    /* 换挡状态机推进：返回 true = 本子步处于扭矩中断期 */
    const shifting = this.advanceGearbox(dt, iceAxleW);
    const ratio = (g.ratios[st.gearIdx] || 1) * (g.finalDrive !== undefined ? g.finalDrive : 1);
    const eff = g.eff !== undefined ? g.eff : 1;
    /* 刚性传动链运动学耦合：非 series/powersplit 且非换挡期 → iceOmega = 轴轮速 × 总传动比。
       series/powersplit 的 ICE 与轮无刚性耦合，转速由下方发电控制律决定。 */
    if (!shifting && sp.ice && sp.architecture !== "series" && sp.architecture !== "powersplit") {
      st.iceOmega = iceAxleW * ratio;
    }
    /* C1(G31-FR)：电机是否位于减速器【上游】。
       ev/series/powersplit：电机轴 → 减速器(ratios[gear]×finalDrive) → 半轴，
         故轮端电机扭矩 = T_mot × ratio × eff，且电机角速度 = 轮速 × ratio。
         终审缺陷：旧实现两者都取轮端 → 轮扭矩小一个齿比（EV 单速比 9.73 时
         tRear 仅 175 N·m 而非 1652）；且电机转速被低估 → 恒功率拐点永不到达、
         电池 maxDischargeKw 钳制形同虚设（EV 变成无限功率）、P_mot 与轮功率
         不同源（能量不守恒）。p2/p3 早已成对处理，本修只补齐 ev/series/powersplit。
       p2：电机在曲轴链（组合器内已统一乘 ratio×eff）→ motGeared=1；
       p3/p4：电机在箱后直连轮轴 → motGeared=1。二者逐位不变（保既有断言/对拍锚）。 */
    const MOTOR_GEARED = (sp.architecture === "ev" || sp.architecture === "series" || sp.architecture === "powersplit");
    const motGeared = MOTOR_GEARED ? ratio * eff : 1;
    /* 电机轴角速度（rad/s）：p2 → iceOmega；MOTOR_GEARED → 轮速×ratio；p3/p4 → 轮速 */
    const wMotF = (sp.architecture === "p2") ? st.iceOmega : (MOTOR_GEARED ? wF * ratio : wF);
    const wMotR = (sp.architecture === "p2") ? st.iceOmega : (MOTOR_GEARED ? wR * ratio : wR);
    /* 电机转速（rpm）与 wMot* 严格同源（C1 前按架构分叉，现统一由 wMot* 导出） */
    const rpmF = wMotF * 30 / Math.PI;
    const rpmR = wMotR * 30 / Math.PI;
    let T_motF = 0, T_motR = 0;
    if (motCmd >= 0) {
      /* Forward throttle demand always drives forward even if a wheel briefly rebounds < 0 */
      if (sp.motorF) T_motF = this.motorTorque(sp.motorF, Math.max(0, rpmF), motCmd, st.soc);
      if (sp.motorR) T_motR = this.motorTorque(sp.motorR, Math.max(0, rpmR), motCmd, st.soc);
    } else {
      /* Regen fades smoothly to 0 below 2 rad/s wheel speed so braking at standstill never reverses */
      const wRefF = (sp.architecture === "p2") ? iceAxleW : wF;
      const wRefR = (sp.architecture === "p2") ? iceAxleW : wR;
      const rfF = Math.min(1, Math.abs(wRefF) / 2.0);
      const rfR = Math.min(1, Math.abs(wRefR) / 2.0);
      if (sp.motorF) T_motF = this.motorTorque(sp.motorF, rpmF, motCmd, st.soc) * rfF;
      if (sp.motorR) T_motR = this.motorTorque(sp.motorR, rpmR, motCmd, st.soc) * rfR;
    }
    /* I2：电池功率上限反馈——在组合器前对电机扭矩做功率钳制（电机轴侧，与 P_mot 同源） */
    const pLim = (sp.battery && sp.battery.maxDischargeKw !== undefined) ? sp.battery.maxDischargeKw * 1000 : Infinity;
    const pMotRaw = Math.abs(T_motF * wMotF) + Math.abs(T_motR * wMotR);
    if (pMotRaw > pLim && pMotRaw > 0) {
      const scale = pLim / pMotRaw;
      T_motF *= scale; T_motR *= scale;
    }
    const P_mot = (T_motF * wMotF + T_motR * tcsRear * wMotR) / 0.95;
    /* C1：轮端电机扭矩（已过减速器）。非 MOTOR_GEARED 架构下 motGeared===1 → 与 T_mot* 同值，
       组合器/tv 块统一只用 _w 版本，避免“某条路径忘乘齿比”类缺陷再次发生。
       能量关系：P_wheel = P_mot × 0.95（电机/逆变器）× eff（齿轮），与下方 P_mot 严格同源。 */
    const T_motF_w = T_motF * motGeared;
    const T_motR_w = T_motR * motGeared;
    /* series/powersplit：ICE 转速不跟轮速，按增程/功率分流控制律。
       iceOmega = max(idle, min(redline, idle + (P_demand/P_rated)×(redline−idle)))，P_demand = 电机消耗功率估计。 */
    if ((sp.architecture === "series" || sp.architecture === "powersplit") && sp.ice) {
      const idle = sp.ice.idleRpm * Math.PI / 30, red = sp.ice.redlineRpm * Math.PI / 30;
      let P_rated = 0;
      if (Array.isArray(sp.ice.map)) for (const p of sp.ice.map) P_rated = Math.max(P_rated, p[1] * p[0] * Math.PI / 30);
      if (!(P_rated > 0)) P_rated = 1;
      const P_demand = Math.max(0, P_mot);
      st.iceOmega = Math.max(idle, Math.min(red, idle + (P_demand / P_rated) * (red - idle)));
    }
    const iceRpm = st.iceOmega * 30 / Math.PI;
    /* C3(G31-FR)：架构感知换挡转速源——ev/series/powersplit 的电机不经曲轴，
       iceOmega（EV≡0、series/powersplit 为发电控制律转速）不可用作换挡判据 →
       改用驱动电机的电机轴 rpm（= 轮速×ratio）；其余架构 iceOmega 已含齿比 → 直接用。
       本值同时回传（out.shiftRpm），供接线层换挡生产者与 HUD/声浪统一取用。 */
    const wMotShift = (sp.drive === "fwd") ? wMotF : wMotR;
    const shiftRpm = MOTOR_GEARED ? (wMotShift * 30 / Math.PI) : iceRpm;
    this.autoShift(shiftRpm);   // 自守卫：仅 AUTO_GB_TYPES 生效（+ 反向锁止）
    /* ICE 曲轴扭矩（换挡中断期置 0） */
    let T_ice = (sp.ice && !shifting) ? this.iceTorque(Math.max(0, iceRpm), cmd) : 0;
    if (T_ice < 0 && sp.architecture !== "series" && sp.architecture !== "powersplit") {
      /* Passive engine braking cannot drive stationary wheels in reverse (clutch disengagement < 2 rad/s) */
      T_ice *= Math.max(0, Math.min(1, iceAxleW / 2.0));
    }
    const T_ice_wheel = shifting ? 0 : T_ice * ratio * eff;   // ICE 经变速箱到轴的扭矩
    /* ── 七架构组合器 → 轴扭矩 Tf/Tr（N·m/轴） ── */
    let Tf = 0, Tr = 0, P_gen = 0;
    switch (sp.architecture) {
      case "ice":
        /* 单动力源经 gearbox；fwd/rwd 单轴，awd_* 按 splitFront 前后分裂 */
        if (sp.drive === "fwd") Tf = T_ice_wheel;
        else if (sp.drive === "rwd") Tr = T_ice_wheel;
        else { Tf = T_ice_wheel * sp.splitFront; Tr = T_ice_wheel * (1 - sp.splitFront); }
        break;
      case "ev":
        /* 电机经单速减速器驱轮（无 ICE）；C1：扭矩用轮端值 T_mot*_w（已×ratio×eff）。
           drive==='tv' 逐轮在下方 tv 块处理 */
        if (sp.drive === "tv") { /* 见下方 tv 块 */ }
        else if (sp.drive === "fwd") Tf = T_motF_w;
        else if (sp.drive === "rwd") Tr = T_motR_w;
        else { Tf = T_motF_w; Tr = T_motR_w; }
        break;
      case "p2": {
        /* I1：电机在 ICE 与 gearbox 之间同轴：T_shaft = (T_ice + T_motF + T_motR)×ratio×eff；换挡期整轴切断 */
        const Ts = (T_ice + T_motF + T_motR) * ratio * eff * (shifting ? 0 : 1);
        if (sp.drive === "fwd") Tf = Ts;
        else if (sp.drive === "rwd") Tr = Ts;
        else { Tf = Ts * sp.splitFront; Tr = Ts * (1 - sp.splitFront); }
        break;
      }
      case "p3": {
        /* I1：电机在箱后（与 ICE 输出并联到轮）：T_axle = T_ice×ratio×eff + T_motF + T_motR */
        const Ta = T_ice_wheel + T_motF + T_motR;
        if (sp.drive === "fwd") Tf = Ta;
        else if (sp.drive === "rwd") Tr = Ta;
        else { Tf = Ta * sp.splitFront; Tr = Ta * (1 - sp.splitFront); }
        break;
      }
      case "p4": {
        /* ICE 驱一轴 + 电机驱另一轴（through-the-road）；awd_x/tv 时 ICE 轴扭矩按 splitFront 分裂 */
        const iceF = (sp.drive === "fwd") ? 1 : (sp.drive === "rwd") ? 0 : sp.splitFront;
        const iceR = (sp.drive === "fwd") ? 0 : (sp.drive === "rwd") ? 1 : (1 - sp.splitFront);
        Tf = T_ice_wheel * iceF + (sp.motorF ? T_motF : 0);
        Tr = T_ice_wheel * iceR + (sp.motorR ? T_motR : 0);
        break;
      }
      case "series":
        /* 增程：轮只由电机驱动（C1：×ratio×eff）；ICE 仅发电 P_gen = max(0,T_ice)×iceOmega×0.9（不接轮） */
        P_gen = Math.max(0, T_ice) * st.iceOmega * 0.9;
        Tf = sp.motorF ? T_motF_w : 0;
        Tr = sp.motorR ? T_motR_w : 0;
        break;
            case "powersplit": {
        /* 功率分流（行星排简化）：72% 机械路径到轮，28% 发电；
           motorB（MG2）叠加到轮——C1：电机路径同样×ratio×eff（与机械路径共用主减）。
           G31-P10-2：单行星排前置——motorB(motorR 字段) 与 ICE 同在【驱动轴】，
           T_motR_w 与机械路径统一路由：fwd → 全部进 Tf（后轴归零；旧实现把 MG2 出力到
           后轴 = “前驱”车后轴出力的物理错误）；rwd → 全部进 Tr。
           motorF(MG1) 在 fwd/rwd 为发电角色 → 不进轮扭矩（发电分流由 P_gen 承担）。
           awd_* 保持 splitFront 分裂（既有行为）；p4 异轴独立语义不受影响。 */
        const Tmech = T_ice * 0.72 * ratio * eff * (shifting ? 0 : 1);
        P_gen = Math.max(0, T_ice) * 0.28 * st.iceOmega * 0.9;
        const T_motB_w = (sp.motorR ? T_motR_w : 0);   // motorB 轮端扭矩（motorR 字段承载）
        if (sp.drive === "fwd") { Tf = Tmech + T_motB_w; Tr = 0; }
        else if (sp.drive === "rwd") { Tr = Tmech + T_motB_w; Tf = 0; }
        else { Tf = Tmech * sp.splitFront + (sp.motorF ? T_motF_w : 0); Tr = Tmech * (1 - sp.splitFront) + T_motB_w; }
        break;
      }
    }
    /* G31-P10-1：awd_center 中央差速——用前后轴平均轮速差把总轴扭矩(Tf+Tr)向慢轴转移。
       awd_fixed/fwd/rwd/tv 不经此路（组合器现状逐位不变）。 */
    if (sp.drive === "awd_center") {
      const cSplit = this.distributeCenter(Tf + Tr, wF, wR, sp.splitFront, sp.centerDiff);
      Tf = cSplit[0]; Tr = cSplit[1];
    }
    /* tv 逐轮：tvBias 将前/后电机轮端扭矩分裂到左右轮（守恒：四轮和 = T_motF_w + T_motR_w） */
    let tWheel = null;
    if (sp.drive === "tv" && sp.motorF && sp.motorR) {
      /* M1：tvBias 钳位 [0,1]，NaN/undefined 回退 0.5（C1：用轮端扭矩 T_mot*_w）
         TODO(G31-P10)：动态扭矩矢量（按横摆角速度误差/前后轴侧偏分配 bias）尚未接入——
         接线层恒传 undefined → 0.5 均分；生产者待后续操纵性波次落地。 */
      const b = Math.max(0, Math.min(1, Number.isFinite(dm.tvBias) ? dm.tvBias : 0.5));
      tWheel = [T_motF_w * b, T_motF_w * (1 - b), T_motR_w * b, T_motR_w * (1 - b)];
      Tf = T_motF_w; Tr = T_motR_w;
    }
    /* G31-P10-1：差速器轮端分配——把每轴扭矩(Tf/Tr)分到左右轮（open/locked/lsd）。
       tv 已由上方 tv 块逐轮分配（tWheel 非 null），此处跳过（tvBias 优先，diff 不重复分配）。
       仅当某轴左/右非对称（|tL−tR|>1e−12）才产出 tWheel，否则维持 null（tFront/tRear 对称，
       legacy 等价锚逐位不变）。fz 取 demand.wheelLoads（接线层传上一子步各轮垂直载荷，缺省 0 →
       locked 退化 50/50、open/lsd 不受影响）。守恒自检：违反即回退对称，绝不容忍扭矩凭空产生。 */
    if (!tWheel) {
      const wl = dm.wheelLoads || {};
      const df = sp.diff || { type: "open" };
      const dfBaseF = sp.diffF || df;
      const dfBaseR = sp.diffR || df;
      /* 非通过扭矩轴强制 open：lsd/locked 的转移需有输入扭矩路径才物理成立。
         tAxle=0 时若应用 lsd 会产生 ±X 自消力偶，且在 ωL≠ωR 下净功率 = X·Δω ≠ 0
         （能量凭空产生）。判据：仅 |tAxle|>1e−12（有通过扭矩）的轴应用 diff。 */
      const dfF = (Math.abs(Tf) > 1e-12) ? dfBaseF : { type: "open" };
      const dfR = (Math.abs(Tr) > 1e-12) ? dfBaseR : { type: "open" };
      const pf = this.distributeAxle(Tf, wo.FL || 0, wo.FR || 0, wl.FL || 0, wl.FR || 0, dfF);
      const pr = this.distributeAxle(Tr, wo.RL || 0, wo.RR || 0, wl.RL || 0, wl.RR || 0, dfR);
      if (Math.abs(pf[0] + pf[1] - Tf) > 1e-12 || Math.abs(pr[0] + pr[1] - Tr) > 1e-12) {
        pf[0] = pf[1] = Tf / 2; pr[0] = pr[1] = Tr / 2;
      }
      if (Math.abs(pf[0] - pf[1]) > 1e-12 || Math.abs(pr[0] - pr[1]) > 1e-12) {
        tWheel = [pf[0], pf[1], pr[0], pr[1]];
      }
    }
    /* 电池能量流：P_net = 电机耗电 − ICE 发电；按 maxDischargeKw/maxChargeKw 钳制后积分 SOC */
    let P_net = P_mot - P_gen;
    const bat = sp.battery;
    if (bat) {
      const maxDis = (bat.maxDischargeKw !== undefined ? bat.maxDischargeKw : Infinity) * 1000;
      const maxChg = (bat.maxChargeKw !== undefined ? bat.maxChargeKw : Infinity) * 1000;
      P_net = Math.max(-maxChg, Math.min(maxDis, P_net));
    }
    /* G31-P10-2：轮上机械功率 P_out（W，正=驱动 负=制动/回收）——P10-3 HUD 数据源。
       含 tWheel 时按逐轮×各轮 ω（左右速差下轴级近似不守恒）；否则轴扭矩×轴均轮速。
       机械侧功率：与电池电功率 P_net 不同源（中间隔电机/逆变器 0.95 与齿轮 eff）。 */
    const P_out = tWheel
      ? tWheel[0] * (wo.FL || 0) + tWheel[1] * (wo.FR || 0) + tWheel[2] * (wo.RL || 0) + tWheel[3] * (wo.RR || 0)
      : Tf * wF + Tr * wR;
    this.integrateBattery(P_net, dt);
    return { tFront: Tf / 2, tRear: Tr / 2, tWheel, iceRpm, shiftRpm, gearIdx: st.gearIdx,
             soc: st.soc, shifting, P_gen, P_out };
  }
};

/* ═══ 段6-b 内置预设 POWERTRAIN_PRESETS（name → spec，全部通过 POWERTRAIN.validate）═══
   数值取真实量级，不追求逐位对拍（启用后圈速变化属预期行为，不守 legacy 锚）。
   电机不写 baseRpm：motorTorque 只读 peakTorqueNm/peakPowerKw（min(T, P/ω)），
   拐点由表单按 30·P·1000/(π·T) 自动导出，避免手写值与 validate 的 ±5% 一致性检查冲突。 */
const POWERTRAIN_PRESETS = {
  /* 1) FIA GT3：4.0L 自然吸气 V8（量级：GT3 赛车 ~500–520 N·m / ~600 hp，红线 8500）
     6 速序列式手动 + 主减 3.9（GT3 典型 3.9–4.1）；机械式 LSD 预紧 ~120 N·m。 */
  "GT3 V8 RWD 6MT": {
    architecture: "ice", drive: "rwd", splitFront: 0,
    ice: {
      cyl: 8, layout: "V8", dispL: 4.0, idleRpm: 900, redlineRpm: 8500, fuelCutRpm: 8700,
      /* 全负荷扭矩曲线：低转 300→峰值 520@6500→高转回落 470（NA V8 典型驼峰） */
      map: [[900, 300], [2000, 400], [3500, 470], [5000, 510], [6500, 520], [7500, 505], [8500, 470]],
      fricA: 20, fricB: 0.008, fricC: 0,   // 摩擦+泵气：8500rpm 约 88 N·m（~17% 峰值）
      inertia: 0.35,                        // 曲轴+飞轮+离合 ~0.3–0.5 kg·m²
      throttleTau: 0.06                     // 节气门一阶响应 ~60 ms
    },
    motorF: null, motorR: null, battery: null,
    gearbox: { type: "manual", ratios: [3.0, 2.2, 1.7, 1.4, 1.15, 0.95], finalDrive: 3.9,
               shiftTimeMs: 180, eff: 0.96, autoUpFrac: 0.92, autoDownFrac: 0.55 },
    diff: { type: "lsd", bias: 2.5, lockNm: 120 }
  },

  /* 2) Formula SAE：600cc 直列四缸（摩托式高转，红线 13000）+ 5 速序列式。
     量级：FSAE 限制进气（20mm）后 ~60–70 N·m；齿比密、主减 3.6；惯量极小 ~0.06 kg·m²。 */
  "FSAE I4 RWD 5MT": {
    architecture: "ice", drive: "rwd", splitFront: 0,
    ice: {
      cyl: 4, layout: "I4", dispL: 0.6, idleRpm: 1500, redlineRpm: 13000, fuelCutRpm: 13500,
      map: [[1500, 40], [3000, 55], [5500, 65], [8000, 62], [10500, 55], [13000, 42]],
      fricA: 4, fricB: 0.0012, fricC: 0,   // 13000rpm 约 20 N·m（小排量高转，占峰值 ~30%）
      inertia: 0.06, throttleTau: 0.04
    },
    motorF: null, motorR: null, battery: null,
    gearbox: { type: "seq", ratios: [3.6, 2.4, 1.9, 1.6, 1.35], finalDrive: 3.6,
               shiftTimeMs: 90, eff: 0.97, autoUpFrac: 0.95, autoDownFrac: 0.5 },
    /* T3（2026-09）· 限滑 LSD：FSAE 后轴主流是摩擦片式（Salisbury/离合器式）限滑，
       取代原「开放式/死轴」标注——该标注只对少数用死轴的车队成立，不具代表性。
       ⚠ **未标定**：TBR 1.6 落在文献区间 1.4~2.0 内、breakaway（预紧）25 N·m 落在
       20~50 N·m 内，两者都是「文献量级」而非本车实件测量值。台架/实车标定后回填：
         bias        ← 实测 TBR（低速大速差稳态下 T_慢轮 / T_快轮）
         lockNm      ← 实测 breakaway 扭矩（缓加载至输出轴开始相对转动）
         slipRefRadS ← 实测「满锁速差」（预紧被速差完全抵消处的 Δω）
       三者同时决定出弯牵引力上限与横摆力矩方向，A/B 实测见 test_powertrain 节 12。 */
    diff: { type: "lsd", bias: 1.6, lockNm: 25, slipRefRadS: 8 }
  },

  /* 3) 纯电双电机扭矩矢量：前后各 250 kW / 350 N·m（量级：高性能双电机 EV），
     80 kWh 电池、放电 450 kW / 充电 270 kW；单速减速器 ~9.7（典型 EV 减速比）。 */
  "EV 双电机 AWD-TV": {
    architecture: "ev", drive: "tv", splitFront: 0.5,
    ice: null,
    motorF: { peakTorqueNm: 350, peakPowerKw: 250, maxRpm: 16000, regenMaxKw: 200, inertia: 0.05 },
    motorR: { peakTorqueNm: 350, peakPowerKw: 250, maxRpm: 16000, regenMaxKw: 200, inertia: 0.05 },
    battery: { capacityKwh: 80, soc0: 0.9, maxDischargeKw: 450, maxChargeKw: 270 },
    gearbox: { type: "auto", ratios: [9.73], finalDrive: 1.0, shiftTimeMs: 0, eff: 0.97,
               autoUpFrac: 0.92, autoDownFrac: 0.55 },
    diff: { type: "open", bias: 1.0, lockNm: 0 }   // TV 逐轮由双电机直接分配，无机械差速需求
  },

  /* 4) P3 混动前驱：1.5L 直列四缸（阿特金森，~86 kW/165 N·m）+ 箱后电机 100 kW/300 N·m，
     15 kWh 电池（量级：PHEV/强混），5 速 AT + 主减 4.1（前驱主减速典型 3.9–4.3）。 */
  "P3 混动前驱": {
    architecture: "p3", drive: "fwd", splitFront: 1,
    ice: {
      cyl: 4, layout: "I4", dispL: 1.5, idleRpm: 800, redlineRpm: 6500, fuelCutRpm: 6700,
      map: [[800, 100], [2000, 140], [3500, 160], [5000, 165], [6500, 140]],
      fricA: 12, fricB: 0.004, fricC: 0, inertia: 0.15, throttleTau: 0.10
    },
    motorF: null,
    motorR: { peakTorqueNm: 300, peakPowerKw: 100, maxRpm: 8000, regenMaxKw: 60, inertia: 0.06 },
    battery: { capacityKwh: 15, soc0: 0.6, maxDischargeKw: 120, maxChargeKw: 80 },
    gearbox: { type: "auto", ratios: [3.5, 2.1, 1.5, 1.1, 0.9], finalDrive: 4.1,
               shiftTimeMs: 250, eff: 0.94, autoUpFrac: 0.9, autoDownFrac: 0.55 },
    diff: { type: "open", bias: 1.0, lockNm: 0 }
  },

  /* 5) 串联增程后驱：1.2L 直列三缸只发电（~86 kW@4000rpm），驱动全交给 150 kW/400 N·m 后电机，
     40 kWh 电池（量级：增程电动 SUV）；单速减速 9.0 + LSD。 */
  "串联增程后驱": {
    architecture: "series", drive: "rwd", splitFront: 0,
    ice: {
      cyl: 3, layout: "I3", dispL: 1.2, idleRpm: 1000, redlineRpm: 5500, fuelCutRpm: 5600,
      map: [[1000, 140], [2500, 200], [4000, 210], [5500, 185]],
      fricA: 12, fricB: 0.004, fricC: 0, inertia: 0.12, throttleTau: 0.15
    },
    motorF: null,
    motorR: { peakTorqueNm: 400, peakPowerKw: 150, maxRpm: 12000, regenMaxKw: 100, inertia: 0.08 },
    battery: { capacityKwh: 40, soc0: 0.7, maxDischargeKw: 200, maxChargeKw: 150 },
    gearbox: { type: "auto", ratios: [9.0], finalDrive: 1.0, shiftTimeMs: 0, eff: 0.97,
               autoUpFrac: 0.92, autoDownFrac: 0.55 },
    diff: { type: "lsd", bias: 2.0, lockNm: 60 }
  },

  /* 6) THS 功率分流（行星排）：1.8L 阿特金森 I4（~75 kW/142 N·m，量级：丰田 2ZR-FXE）
     + MG1 前电机 60 kW/150 N·m（发电为主）+ MG2 后电机 80 kW/207 N·m（驱动为主），
     6.5 kWh 电池（功率型，量级：PHEV 版 THS）；e-CVT 无挡位，主减 3.6。 */
  "THS 功率分流": {
    architecture: "powersplit", drive: "fwd", splitFront: 1,
    ice: {
      cyl: 4, layout: "I4", dispL: 1.8, idleRpm: 900, redlineRpm: 6000, fuelCutRpm: 6200,
      map: [[900, 100], [2000, 130], [4000, 142], [5200, 138], [6000, 120]],
      fricA: 14, fricB: 0.004, fricC: 0, inertia: 0.18, throttleTau: 0.12
    },
    motorF: { peakTorqueNm: 150, peakPowerKw: 60, maxRpm: 12000, regenMaxKw: 60, inertia: 0.03 },
    motorR: { peakTorqueNm: 207, peakPowerKw: 80, maxRpm: 13500, regenMaxKw: 60, inertia: 0.04 },
    battery: { capacityKwh: 6.5, soc0: 0.6, maxDischargeKw: 80, maxChargeKw: 60 },
    gearbox: { type: "cvt", ratios: [1], finalDrive: 3.6, shiftTimeMs: 0, eff: 0.95,
               autoUpFrac: 0.92, autoDownFrac: 0.55 },
    diff: { type: "open", bias: 1.0, lockNm: 0 }
  },

  /* 7) Formula-E 双电机四驱矢量：前后各 220 kW / 310 N·m @ 16000 rpm，轻量化 52 kWh 高倍率包，减速比 8.8 */
  "Formula-E 双电机 AWD-TV": {
    architecture: "ev", drive: "tv", splitFront: 0.5,
    ice: null,
    motorF: { peakTorqueNm: 310, peakPowerKw: 220, maxRpm: 16000, regenMaxKw: 180, inertia: 0.03 },
    motorR: { peakTorqueNm: 310, peakPowerKw: 220, maxRpm: 16000, regenMaxKw: 180, inertia: 0.03 },
    battery: { capacityKwh: 52, soc0: 0.95, maxDischargeKw: 440, maxChargeKw: 240 },
    gearbox: { type: "auto", ratios: [8.8], finalDrive: 1.0, shiftTimeMs: 0, eff: 0.97,
               autoUpFrac: 0.94, autoDownFrac: 0.55 },
    diff: { type: "open", bias: 1.0, lockNm: 0 }
  },

  /* 8) LMP1-H 勒芒混动原型 P4：高转 3.5L V6 (11000rpm) 驱后桥 + 前桥 250 kW KERS 电驱四驱 */
  "LMP1-H 前电后油 P4": {
    architecture: "p4", drive: "tv", splitFront: 0.35,
    ice: {
      cyl: 6, layout: "V6", dispL: 3.5, idleRpm: 1800, redlineRpm: 11000, fuelCutRpm: 11300,
      map: [[1800, 260], [4000, 360], [6500, 420], [9000, 435], [11000, 395]],
      fricA: 15, fricB: 0.004, fricC: 0, inertia: 0.14, throttleTau: 0.04
    },
    motorF: { peakTorqueNm: 380, peakPowerKw: 250, maxRpm: 16000, regenMaxKw: 200, inertia: 0.04 },
    motorR: { peakTorqueNm: 180, peakPowerKw: 80, maxRpm: 14000, regenMaxKw: 80, inertia: 0.03 },
    battery: { capacityKwh: 18, soc0: 0.88, maxDischargeKw: 300, maxChargeKw: 220 },
    gearbox: { type: "seq", ratios: [2.9, 2.15, 1.65, 1.32, 1.08, 0.90], finalDrive: 3.7,
               shiftTimeMs: 75, eff: 0.97, autoUpFrac: 0.94, autoDownFrac: 0.55 },
    diff: { type: "lsd", bias: 2.2, lockNm: 85 }
  },

  /* 9) Formula Drift 6.2L V8 后驱锁差：780 N·m 机械增压暴扭 + 焊死后桥差速器 + 5 速密齿序列式 */
  "Drift 6.2L V8 后驱锁差": {
    architecture: "ice", drive: "rwd", splitFront: 0,
    ice: {
      cyl: 8, layout: "V8", dispL: 6.2, idleRpm: 1050, redlineRpm: 7400, fuelCutRpm: 7600,
      map: [[1050, 520], [2500, 680], [4200, 765], [5800, 780], [7400, 690]],
      fricA: 24, fricB: 0.009, fricC: 0, inertia: 0.38, throttleTau: 0.04
    },
    motorF: null, motorR: null, battery: null,
    gearbox: { type: "seq", ratios: [2.95, 2.05, 1.52, 1.18, 0.94], finalDrive: 3.7,
               shiftTimeMs: 110, eff: 0.96, autoUpFrac: 0.94, autoDownFrac: 0.52 },
    diff: { type: "locked", bias: 1.0, lockNm: 500 }
  },

  /* 10) Baja Trophy Truck 7.0L V8 4L：880 N·m 低扭猛兽 + 全时四驱 + 强锁定前后 LSD */
  "Trophy Truck 7.0L V8 4L": {
    architecture: "ice", drive: "awd_fixed", splitFront: 0.35,
    ice: {
      cyl: 8, layout: "V8", dispL: 7.0, idleRpm: 850, redlineRpm: 6600, fuelCutRpm: 6850,
      map: [[850, 620], [2000, 790], [3600, 880], [5200, 850], [6600, 740]],
      fricA: 26, fricB: 0.009, fricC: 0, inertia: 0.45, throttleTau: 0.07
    },
    motorF: null, motorR: null, battery: null,
    gearbox: { type: "auto", ratios: [3.2, 2.1, 1.48, 1.06], finalDrive: 4.3,
               shiftTimeMs: 160, eff: 0.95, autoUpFrac: 0.90, autoDownFrac: 0.52 },
    diff: { type: "lsd", bias: 3.0, lockNm: 220 }
  }
};

if (typeof globalThis !== "undefined") {
  globalThis.POWERTRAIN = POWERTRAIN;
  globalThis.POWERTRAIN_PRESETS = POWERTRAIN_PRESETS;
}
if (typeof window !== "undefined") {
  window.POWERTRAIN = POWERTRAIN;
  window.POWERTRAIN_PRESETS = POWERTRAIN_PRESETS;   // F-61：导出与定义同文件
}
POWERTRAIN.setSpec(POWERTRAIN.defaultSpec());

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ POWERTRAIN, POWERTRAIN_PRESETS });
