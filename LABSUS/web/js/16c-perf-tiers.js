/* =====================================================================
   PERFORMANCE TIERS (5x5 Tire x Power Tier Selector & UI)
   ===================================================================== */
/* ══════════════════════════════════════════════════════════════════════════
   性能档位（2026-11-20）：轮胎 5 档 × 动力 5 档，**两个维度自由组合**（5×5）
   ──────────────────────────────────────────────────────────────────────────
   设计原则（P：单一真源 + 真接线 + 可解释）
   · 档位是**物理参数集**，不是贴标签：轮胎档改 `Magic Formula` 的 Fy0/By/LS/Cg/Ls
     （⇒ 附着力、峰值侧偏角、载荷敏感性、外倾推力、松弛长度一起变），
     动力档改扭矩曲线（⇒ 牵引力/功率包络一起变）。
   · 只写**一个**真源：`TIRE_TIERS` / `POWER_TIERS`。前端 UI、K1 15-DOF、K2 TPHYS、
     引擎请求都从这里取，避免"界面显示一档、物理跑另一档"的静默漂移。
   · 默认 = **最好的轮胎 + 冗余动力**（tire 5 + power 5），符合"动力要够、胎要好"
     的设定；随时可切回低档做对比（低档不是残废，是标定基线）。
   · 轮胎档写入 `SIM.userTire`（`resolveTireParams` 的第②优先级层），
     动力档通过 `POWERTRAIN.setSpec()` 写入——两者都是既有正统入口，不新增旁路。
   ══════════════════════════════════════════════════════════════════════════ */

/* 轮胎 5 档：μ_nom = Fy0 / FzNom（FzNom=3500N 固定），By 控制峰值侧偏角，
   LS 是载荷敏感性（越好的胎越"不挑载荷"），Cg 外倾推力系数，Ls 侧偏松弛长度。
   档 3 = 引擎缺省胎（5250/3500 = μ1.50），**保持它就是历史标定锚**。 */
const TIRE_TIERS = [
  { id: 1, name: 'T1 经济街胎', mu: 1.10, Fy0: 3850, By: 15, Cy: 1.2, Ey: -0.5, FzNom: 3500, LS: 0.14, Cg: 4.5, Ls: 0.42 },
  { id: 2, name: 'T2 街道性能', mu: 1.30, Fy0: 4550, By: 18, Cy: 1.2, Ey: -0.5, FzNom: 3500, LS: 0.12, Cg: 5.5, Ls: 0.38 },
  { id: 3, name: 'T3 半热熔', mu: 1.50, Fy0: 5250, By: 20, Cy: 1.2, Ey: -0.5, FzNom: 3500, LS: 0.10, Cg: 6.0, Ls: 0.35 },
  { id: 4, name: 'T4 全热熔', mu: 1.70, Fy0: 5950, By: 22, Cy: 1.2, Ey: -0.5, FzNom: 3500, LS: 0.09, Cg: 6.5, Ls: 0.32 },
  { id: 5, name: 'T5 顶级光头胎', mu: 1.90, Fy0: 6650, By: 24, Cy: 1.2, Ey: -0.5, FzNom: 3500, LS: 0.08, Cg: 7.0, Ls: 0.30 }
];

/* 动力 5 档：对**基准规格**（`POWERTRAIN.defaultSpec()`，LEGACY-EQUIVALENT 锚）
   的扭矩曲线整体缩放。tqScale 直接乘在 `ice.map` 的扭矩列上（形状不变 ⇒ 峰值转速
   位置不变，只改量级）；kw/tmax 是给引擎侧（K3 `PowertrainParams`）的等效标量。 */
const POWER_TIERS = [
  /* 两套口径，各有其位：
     · `tqScale`：乘在 K1/POWERTRAIN 的**基准扭矩曲线**上。基准 spec 是
       LEGACY-EQUIVALENT 占位（恒定 1200 的扭矩等效常数、ratios=[1]、finalDrive=1），
       它是既有圈速标定锚 —— 所以这里只能给"倍率"，不能给真实 N·m。
     · `tmax`/`kw`：给**引擎侧 K3**（`PowertrainParams`，要求真实量级）的等效值，
       按 FSAE 实际量级给（受限进气 I4：60~70 N·m / 80 kW 为基准）。
     tqScale 与 tmax 单调同向，保证"K1 跑得快 ⇒ K3 也给得大"，不会两内核打架。 */
  { id: 1, name: 'P1 入门 ×0.55', tqScale: 0.55, tmax: 40, kw: 45 },
  { id: 2, name: 'P2 运动 ×0.75', tqScale: 0.75, tmax: 52, kw: 60 },
  { id: 3, name: 'P3 赛道 ×1.00', tqScale: 1.00, tmax: 65, kw: 80 },
  { id: 4, name: 'P4 强化 ×1.35', tqScale: 1.35, tmax: 88, kw: 110 },
  { id: 5, name: 'P5 冗余 ×1.80', tqScale: 1.80, tmax: 117, kw: 150 }
];

/* 当前选择。默认按用户设定：**最好的轮胎 + 冗余动力**。 */
const PERF_TIERS = { tire: 5, power: 5 };

const PERF = {
  TIRE_TIERS, POWER_TIERS, PERF_TIERS,

  /* ── 与两个既有设计系统的融合状态（2026-11-20 补）────────────────────────
     本模块**不另立一套物理状态**：轮胎的权威状态在 `TIRE_LAB.active`（写
     `S[axle].tire`/`kT`/`SIM.userTire`），动力的权威状态在 `POWERTRAIN.spec`。
     档位只是"基准选择器"（seed）：
       · 选档位  → 把该档参数**灌进工坊**（工坊打开时看到的就是档位值）
       · 改工坊  → 档位标记为 `'custom'`（界面显示"自定义"），不再谎报档位
       · 再选档  → 以档位为基准重新覆盖（用户意图明确，不是静默覆盖）
     关系登记见 INTENTIONAL_DIFFERENCES.md「性能档位 × 两个设计系统」。 */
  _applying: false,       // 防止"我们自己写状态"被工坊 hook 误判成用户自定义
  _powerBase: null,       // 动力基准规格（工坊选的预设/自定义），档位在它之上乘倍率

  _clampTier(v, list) {
    const n = Number(v);
    return list.some(x => x.id === n) ? n : null;
  },

  tireParams(id) {
    const n = this._clampTier(id, TIRE_TIERS) || TIRE_TIERS[2].id;
    const t = TIRE_TIERS.find(x => x.id === n);
    return { Fy0: t.Fy0, By: t.By, Cy: t.Cy, Ey: t.Ey, FzNom: t.FzNom, LS: t.LS, Cg: t.Cg, Ls: t.Ls, tier: t.id, tierName: t.name };
  },
  /** 当前**实际生效**的轮胎参数：档位模式下取档位表；自定义模式下取工坊写入的 userTire。 */
  activeTireParams() {
    if (PERF_TIERS.tire !== 'custom') return this.tireParams(PERF_TIERS.tire);
    const ut = (typeof SIM !== 'undefined' && SIM && SIM.userTire) ? SIM.userTire : null;
    if (!ut) return this.tireParams(3);
    return {
      Fy0: ut.Fy0, By: ut.By, Cy: ut.Cy, Ey: ut.Ey, FzNom: ut.FzNom,
      LS: ut.LS, Cg: ut.Cg, Ls: ut.Ls, tier: 'custom', tierName: '自定义（轮胎工坊）'
    };
  },
  powerTier(id) {
    return POWER_TIERS.find(x => x.id === Number(id)) || POWER_TIERS[2];
  },
  /** 生成该档位的动力规格：深拷贝**基准**规格后缩放扭矩/电机（不改其它字段）。
     基准 = 工坊当前选中的预设或自定义（`_powerBase`），缺省才回落 defaultSpec。 */
  powerSpec(id, base) {
    const tier = this.powerTier(id);
    const b = base || this._powerBase || POWERTRAIN.defaultSpec();
    const sp = JSON.parse(JSON.stringify(b));
    delete sp.perfTier; delete sp.perfTierName;
    if (sp.ice && Array.isArray(sp.ice.map)) {
      sp.ice.map = sp.ice.map.map(([rpm, tq]) => [rpm, tq * tier.tqScale]);
    }
    /* EV/powersplit 预设也要能被档位放大：电机峰值扭矩/功率同比缩放 */
    ["motorF", "motorR"].forEach(k => {
      if (sp[k] && typeof sp[k] === "object") {
        if (typeof sp[k].peakTorqueNm === "number") sp[k].peakTorqueNm *= tier.tqScale;
        if (typeof sp[k].peakPowerKw === "number") sp[k].peakPowerKw *= tier.tqScale;
      }
    });
    if (sp.battery && typeof sp.battery.maxDischargeKw === "number") {
      sp.battery.maxDischargeKw *= Math.max(1, tier.tqScale);
    }
    sp.perfTier = tier.id;
    sp.perfTierName = tier.name;
    return sp;
  },
  /** 用档位参数去 seed 轮胎工坊（走它的正统 `applyToState`，不是旁路写 SIM） */
  _seedTireLab(tp) {
    if (typeof TIRE_LAB === 'undefined' || !TIRE_LAB || typeof TIRE_LAB.applyToState !== 'function') {
      /* 无工坊（无头沙箱/旧快照）：退回最小写入，保持 `resolveTireParams` 第②层可用 */
      if (typeof SIM !== 'undefined' && SIM) {
        SIM.userTire = tp;
        SIM.userTireF = null;
        SIM.userTireR = null;
        SIM.tireCalibEy = tp.Ey;
      }
      return false;
    }
    const cfg = { front: null, rear: null, mf: {
      Fy0: tp.Fy0, FzNom: tp.FzNom, By: tp.By, Cy: tp.Cy, Ey: tp.Ey, LS: tp.LS, Cg: tp.Cg
    }, name: this._tierTireName(tp) };
    let p0 = 180;
    try { p0 = TIRE_LAB.pressureBase(S.vehicleType); } catch (e) { p0 = 180; }
    ["front", "rear"].forEach(ax => {
      const cur = (typeof S !== 'undefined' && S && S[ax] && S[ax].tire) ? S[ax].tire : {};
      cfg[ax] = {
        R: cur.R || 230, W: cur.W || 175, rim: cur.rim || 127,
        rimW: cur.rimW || cur.W || 175, et: cur.et || 0, p: p0
      };
    });
    TIRE_LAB.applyToState(cfg);
    return true;
  },
  _tierTireName(tp) { return '档位T' + tp.tier + '·' + (tp.tierName || ''); },

  /** 应用档位（唯一入口；界面下拉与启动都走这里） */
  apply(patch) {
    const prev = this._applying;
    this._applying = true;
    try {
      if (patch) {
        if (patch.tire !== undefined) {
          const n = this._clampTier(patch.tire, TIRE_TIERS);
          PERF_TIERS.tire = (n === null) ? 'custom' : n;
        }
        if (patch.power !== undefined) {
          const n = this._clampTier(patch.power, POWER_TIERS);
          PERF_TIERS.power = (n === null) ? 'custom' : n;
        }
      }
      /* 轮胎：档位模式才 seed；自定义模式下保持工坊当前值（不再覆盖用户编辑） */
      if (PERF_TIERS.tire !== 'custom') this._seedTireLab(this.tireParams(PERF_TIERS.tire));
      /* 动力：档位模式才写 spec；自定义模式保持工坊当前规格 */
      if (PERF_TIERS.power !== 'custom') {
        POWERTRAIN.setSpec(this.powerSpec(PERF_TIERS.power));
        /* 记录"这是我们自己写的"指纹：工坊若只是原样 apply（未改数值），不该被判自定义 */
        try { this._lastSpecJSON = JSON.stringify(POWERTRAIN.spec); } catch (e) {}
      } else if (!this._powerBase && POWERTRAIN.spec) {
        this._powerBase = JSON.parse(JSON.stringify(POWERTRAIN.spec));
      }
      if (typeof S !== 'undefined' && S) {
        S.perfTiers = { tire: PERF_TIERS.tire, power: PERF_TIERS.power };
        /* Phase 3.3：经 PERF.apply() 激活性能分级胎包络时，统一 K1 (10b) 与 K2/K3/准静态 μ=Fy0/FzNom 口径；
         * 保留显式设为 false 的基准沙箱（physics_audit L 段、test_tire_parity 默认口径）逐位锚定。 */
        if (S.tireMuFromParams === undefined) S.tireMuFromParams = true;
      }
      /* 换档 ⇒ 车能力表必须重测（横向/制动/加速能力都随胎与动力变）。 */
      try {
        if (typeof CAR_CAPABILITY !== 'undefined' && CAR_CAPABILITY &&
            typeof CAR_CAPABILITY.invalidate === 'function') CAR_CAPABILITY.invalidate();
      } catch (e) { /* 旧沙箱无能力表：忽略 */ }
    } finally {
      this._applying = prev;
    }
    this.refreshUI();
    return this.describe();
  },

  /* ── 工坊 → 档位 的反向同步（由 TIRE_LAB.applyToState / POWERTRAIN.setSpec 调用）── */
  onTireChanged(name) {
    if (this._applying) return;
    /* 我们自己 seed 的名字不算用户自定义 */
    if (typeof name === 'string' && name.indexOf('档位T') === 0) return;
    /* 「恢复内置」= 引擎缺省胎 = T3（μ1.50），不是"自定义" */
    if (name === '内置') { PERF_TIERS.tire = 3; this.refreshUI(); return; }
    PERF_TIERS.tire = 'custom';
    if (typeof S !== 'undefined' && S) S.perfTiers = { tire: PERF_TIERS.tire, power: PERF_TIERS.power };
    this.refreshUI();
  },
  onPowerChanged(spec) {
    if (this._applying) return;
    /* ① 与我们上次写入的规格逐字节相同 ⇒ 是我们自己的，不算用户自定义 */
    try { if (this._lastSpecJSON && JSON.stringify(spec) === this._lastSpecJSON) return; } catch (e) {}
    /* ② 带 perfTier 标记但数值被改过 ⇒ 仍是用户编辑（不能只看标记，否则
          "在工坊里微调扭矩曲线后档位还谎报档位"）。 */
    if (spec && spec.perfTier !== undefined) {
      PERF_TIERS.power = 'custom';
      this._powerBase = JSON.parse(JSON.stringify(spec));
      delete this._powerBase.perfTier; delete this._powerBase.perfTierName;
      if (typeof S !== 'undefined' && S) S.perfTiers = { tire: PERF_TIERS.tire, power: PERF_TIERS.power };
      this.refreshUI();
      return;
    }
    /* 「恢复内置」= legacy-equivalent = P3（tqScale 1.00），不是"自定义" */
    let isDefault = false;
    try { isDefault = (JSON.stringify(spec) === JSON.stringify(POWERTRAIN.defaultSpec())); } catch (e) {}
    if (isDefault) { PERF_TIERS.power = 3; this.refreshUI(); return; }
    PERF_TIERS.power = 'custom';
    if (spec) {
      this._powerBase = JSON.parse(JSON.stringify(spec));   // 工坊选中/编辑的规格成为新基准
      delete this._powerBase.perfTier;
    }
    if (typeof S !== 'undefined' && S) S.perfTiers = { tire: PERF_TIERS.tire, power: PERF_TIERS.power };
    this.refreshUI();
  },
  /** 让界面下拉反映当前状态（initPerfTiers 会注册具体实现） */
  _uiSync: null,
  refreshUI() { try { if (typeof this._uiSync === 'function') this._uiSync(); } catch (e) {} },

  /** 引擎侧（K3）载荷：T_max / P_kw 按档位等效值 */
  powerPayload() {
    const custom = (PERF_TIERS.power === 'custom');
    const tier = custom ? null : this.powerTier(PERF_TIERS.power);
    /* ⚠ K3 的 `PowertrainParams` 要**真实量级**（T_max N·m / P_kw kW）；
       而 K1 用的基准 spec 是 LEGACY-EQUIVALENT 占位（恒定 1200 扭矩等效），
       由它反推 kW 会得到 2000+ kW 的荒谬值（实测 2035.8 kW）。故这里直接用档位表
       的物理等效值，不从前端 spec 反算。自定义动力按基准规格峰值扭矩估算。 */
    let tmax, kw;
    if (tier) { tmax = tier.tmax; kw = tier.kw; }
    else {
      const sp = POWERTRAIN.spec || this._powerBase || POWERTRAIN.defaultSpec();
      const map = (sp.ice && Array.isArray(sp.ice.map)) ? sp.ice.map : [];
      tmax = map.length ? map.reduce((m, r) => Math.max(m, Number(r[1]) || 0), 0) : 0;
      kw = map.length ? map.reduce((mx, r) => Math.max(mx, (Number(r[1]) * Number(r[0]) * 2 * Math.PI / 60) / 1000), 0) : 0;
      if (sp.motorR && sp.motorR.peakPowerKw) kw += sp.motorR.peakPowerKw;
    }
    return {
      T_max: +(+tmax).toFixed(1),
      P_kw: +(+kw).toFixed(1),
      drive_split_f: 0,
      tire: this.activeTireParams()
    };
  },
  describe() {
    const tc = (PERF_TIERS.tire === 'custom');
    const pc = (PERF_TIERS.power === 'custom');
    const t = tc ? null : TIRE_TIERS.find(x => x.id === Number(PERF_TIERS.tire));
    const p = pc ? null : POWER_TIERS.find(x => x.id === Number(PERF_TIERS.power));
    const tn = tc ? '自定义（轮胎工坊）' : (t ? t.name : '?');
    const pn = pc ? '自定义（动力工坊）' : (p ? p.name : '?');
    return { tire: t, power: p, tireCustom: tc, powerCustom: pc, text: tn + ' × ' + pn };
  }
};

if (typeof window !== 'undefined') {
  window.TIRE_TIERS = TIRE_TIERS;
  window.POWER_TIERS = POWER_TIERS;
  window.PERF_TIERS = PERF_TIERS;
  window.PERF = PERF;
}

/* ⚠ 这里**不自动**应用档位：既有圈速/对拍锚要求 `POWERTRAIN.spec` 缺省保持
   LEGACY-EQUIVALENT（`test_lap_15dof` 的动力对拍就靠它）。默认档在界面启动时
   由 `11-stages.js` 末尾应用（浏览器路径），无头测试不受影响。 */


/* ══════════════════════════════════════════════════════════════════════════
   性能档位启动应用 + UI 接线（2026-11-20）
   ──────────────────────────────────────────────────────────────────────────
   ⚠ 两道守卫缺一不可：
   1. **DOM 守卫**（`document.getElementById('perfTireSelect')` 存在）：浏览器里
      才应用默认档；无头圈速裁判用桩 DOM（`getElementById` 恒 null）⇒ 自动跳过，
      `POWERTRAIN.spec` 保持 LEGACY-EQUIVALENT，既有圈速与动力对拍锚逐位不变。
   2. **`typeof PERF` 守卫**：脚本顺序保证 16 在末尾，但防御性保留。
   为什么不在 11-stages：它比 16 **先**加载（PERF 尚未定义），放那儿是死代码。
   ══════════════════════════════════════════════════════════════════════════ */
(function initPerfTiers() {
  try {
    if (typeof document === 'undefined' || !document.getElementById) return;
    var btn = document.getElementById('perfTierBtn');
    if (!btn) return;                              // 无头环境：保持历史缺省
    if (typeof PERF === 'undefined' || !PERF) return;

    /* 浮层（点按钮才出现）：两个下拉 + 覆盖规则说明。顶栏只占一个按钮宽度。 */
    var pop = document.getElementById('perfTierPop');
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'perfTierPop';
      pop.innerHTML =
        '<div class="pt-hd">性能档位 · DEFAULT TIER</div>' +
        '<label class="pt-row"><span>轮胎</span><select id="perfTireSelect"></select></label>' +
        '<label class="pt-row"><span>动力</span><select id="perfPowerSelect"></select></label>' +
        '<div id="perfTierHint" class="pt-hint"></div>' +
        '<div class="pt-foot">档位是基准：轮胎/动力工坊改过参数后自动显示「自定义」，' +
        '再选档位会以档位基准覆盖。</div>';
      document.body.appendChild(pop);
    }
    var ts = document.getElementById('perfTireSelect');
    var ps = document.getElementById('perfPowerSelect');
    if (!ts || !ps) return;

    PERF.apply();                                  // 默认 tire 5 + power 5

    /* 选项只放短标签（T1…T5 / P1…P5）；全名与 μ/kW 进 title，避免长文本撑宽。 */
    function fill(sel, list, cur, prefix) {
      var html = list.map(function (x) {
        var full = (prefix || '') + x.id + ' · ' + x.name;
        return '<option value="' + x.id + '"' + (x.id === cur ? ' selected' : '') +
               ' title="' + full + '">' + (prefix || '') + x.id + ' · ' + x.name + '</option>';
      }).join('');
      if (cur === 'custom') {
        html += '<option value="0" selected title="由工坊手动设置（再选档位会以档位基准覆盖）">自定义（工坊）</option>';
      }
      sel.innerHTML = html;
    }
    function sync() {
      fill(ts, PERF.TIRE_TIERS, PERF.PERF_TIERS.tire, 'T');
      fill(ps, PERF.POWER_TIERS, PERF.PERF_TIERS.power, 'P');
      var d = PERF.describe();
      var lab = document.getElementById('perfTierLabel');
      var ts2 = d.tireCustom ? '自定义' : ('T' + PERF.PERF_TIERS.tire);
      var ps2 = d.powerCustom ? '自定义' : ('P' + PERF.PERF_TIERS.power);
      if (lab) lab.textContent = '档位 ' + ts2 + '·' + ps2;
      btn.title = '性能档位：' + d.text + '（点击设置）';
      ts.title = d.tireCustom ? '轮胎：自定义（轮胎工坊已接管）'
                              : ('轮胎：' + (d.tire ? d.tire.name + '（μ ' + d.tire.mu + '）' : ''));
      ps.title = d.powerCustom ? '动力：自定义（动力工坊已接管）'
                               : ('动力：' + (d.power ? d.power.name + '（' + d.power.kw + ' kW）' : ''));
      var hint = document.getElementById('perfTierHint');
      if (hint) hint.textContent = d.text;
    }
    PERF._uiSync = sync;

    function place() {
      var r = btn.getBoundingClientRect();
      pop.style.left = Math.max(8, Math.min(r.left, (window.innerWidth || 1200) - 270)) + 'px';
      pop.style.top = (r.bottom + 6) + 'px';
    }
    function openPop() { place(); pop.classList.add('show'); btn.classList.add('on'); }
    function closePop() { pop.classList.remove('show'); btn.classList.remove('on'); }
    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (pop.classList.contains('show')) closePop(); else openPop();
    });
    pop.addEventListener('click', function (ev) { ev.stopPropagation(); });
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('click', closePop);
      document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closePop(); });
    }
    function onChange() {
      PERF.apply({ tire: ts.value === '0' ? 'custom' : +ts.value,
                   power: ps.value === '0' ? 'custom' : +ps.value });
      sync();
    }
    ts.addEventListener('change', onChange);
    ps.addEventListener('change', onChange);
    sync();
    if (typeof window !== 'undefined') window.__PERF_UI_READY = true;
  } catch (e) { console.warn('PERF tiers init failed:', e); }
})();
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ TIRE_TIERS, POWER_TIERS, PERF_TIERS, PERF });
