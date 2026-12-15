# LABSUS · 故意不同清单（INTENTIONAL DIFFERENCES）

> W4 口径统一（讲义第十一讲 / grill-me 审查报告 A.5 修订）：双内核互为审计器
> 是**刻意架构**——允许合理分叉（坐标系、模型简化层级、实现语言），禁止
> 意外漂移。本清单是"允许的差异"的登记真源；不在本清单内的同源物理量
> 必须一致，由 tests/test_w4_consistency.py、tests/test_tphys_parity.py 与
> node web/test/test_dom.js 对拍钉死。

## 坐标系双血脉（F-71 降级为文档问题）

| 血脉 | 约定 | 使用方 | 状态 |
|---|---|---|---|
| v3 主线 | X=外侧（右轮+）/ Y=向前 / Z=向上 | 前端 DWB 命名、/api/v3、pose_metrics、v3service | 生产权威 |
| V1 冻结线 | X=向前 / Y=向右 / Z=向上 | core/convention.py、solver/angles.py、test_s1_gate 手算对照 | 历史冻结，仅教学/门禁 |

- 层间换算由 v3service（DWB→机构点）与 tests/test_w4_consistency.py 的
  `_v3_to_v1` 手工完成；**修改两侧坐标定义必须同步本清单与上述换算**。
- 结论：convention.py "单一真源"表述仅指 V1 冻结线内部；v3 主线的真源在
  v3models.py 的 DWB_KEYS/坐标注释。F-71 的"真源被绕开"记录为已知设计。

## 定位角双权威（F-69）

| 实现 | 轮向恢复 | 接地点 | 用途 |
|---|---|---|---|
| v3 pose_metrics（权威） | Kabsch/SVD 刚体旋转 × 设计轮轴（全 5 节点） | 轮胎投影（rad·tire_R） | 全部 API 输出 |
| V1 compute_alignment_angles（冻结） | UP1→UP5 叉积构造局部标架（旧机构假设） | 轮心近似（无 tire 时） | 仅 test_s1_gate 手算对照 |

- 设计位自洽锚：pose_metrics 在 travel=0/rack=0 精确返回设计 cam/toe
  （tests/test_w4_consistency.py::test_pose_metrics_design_position_exact*）。
- 禁止直接数值对拍两套角度；改动轮向恢复只允许改 v3 权威线。

## 差分窗口（F-10 / F-12 / F-13，2026-08-30 已收敛）

- 唯一内核：`metrics/kandc.py::_slope`（最近邻采样点中央差分，None 跳过，
  端点单侧差分——不再虚高一倍）。v3service/chassis 本地拷贝已删；kinematics.py
  状态机版委托同源（F-12 双语义收敛）。
- 讲义第五讲 h=2mm 钦定窗口的意图（位移残差噪声 1e-13 级）由"最近邻差分"
  保留；力轴差分不再用 ±2N 固定窗口（F-10 修订）。

## MR 链三路来源（F-19 / F-67）

| 优先级 | 实现 | 说明 |
|---|---|---|
| 1 | ax.motion_ratio 显式 | API 层权威 |
| 2 | mr_at_zero 数值推导 | 引擎摇臂链（rocker 真实三维轴 + strut_attach） |
| 3 | 分轴常量回退 0.75/0.78 | 仅异常时；F-67 改为显式上报 + 分轴正确 |

- 引擎侧统一入口 `chassis._resolve_mr_fb`；transient（无摇臂上下文）静态
  使用常量回退并登记此处——**赛道 MR 与准静态 MR 的差异是分叉**（OpenItem-B
  摇臂双根分支），不是漂移。

## ARB 侧倾刚度口（F-08 / F-28）

| 实现 | mrArb | 用途 |
|---|---|---|
| 前端 solveQuasiStatic / arbRate(0.55) | 0.55（第六讲校准值，双端一致） | 准静态 |
| 引擎 chassis.arb_rate | 0.55 常量 | 引擎准静态 |
| TPHYS makeSimContext（F-28 修复后） | 0.55（与 arbRate 逐行同构） | 内置赛道物理 |

- 三处已同源（0.55 + 同一几何链 kt/a²·mr²）；选型差异登记不改。
- 对拍注意：test_tphys_parity 的 ctx 由 Python axle_rc_sweep 注入（karb=0，
  测试用 ARB0=d=0），页面内置路径用 JS arbK。

## 其他已登记分叉（不改，注释在源码）

- **transient 动力半径**：tire_radius 折算（F-26，2026-08-30 起按轴取真实
  半径）——JS TPHYS 侧仍用 0.30 常量，待 bit 级对拍（audit D1）时对齐。
- **hcg/hs 记账**：hs 与 hcg 独立输入，chassis.py 有 20mm 阈值 warning
  （第九讲守恒检查），不强制塞平。
- **Mz 常数拖距 60mm**（tire_mf.py）：APPROXIMATE 标注，调用方需传真实值。

## 禁止的漂移（对拍钉死）

1. 任何同源增益/角度/载荷量不得同时存在第二份独立实现（_slope 已收敛）。
2. TPHYS ↔ transient.py：summary 五字段相对差 <5%（test_tphys_parity）。
3. v3 设计位自洽：travel=0 必须精确返回设计 cam/toe（test_w4_consistency）。
4. 前端 F-01..F-57 已修复项：node web/test/test_dom.js 断言回访。
## G31 动力系统双内核分叉（2026-09-05 登记）

- **前端全动力模型 vs Python 粗略等效**：web/js/16-powertrain.js 实现七架构组合器
  （ice/ev/p2/p3/p4/series/powersplit）+ 轴系动力学（换挡状态机/反射惯量/电池 SOC/
  电机恒扭矩-恒功率/回收）；Python 端 engine/src/api/v3models.py PowertrainSpec 仅
  消费 ice.map 峰值×ratios[0]×finalDrive×eff 推导等效轮上扭矩覆盖 T_max/P_kw
  （transient.py 门控 req.powertrain.ice is not None），**不实现混动组合器/换挡/电池**。
- **缺省锚**：PowertrainSpec=None 时 transient 走旧 T_max=250/P_kw=80/drive_split_f=0.0/
  brake_split_f=0.60（与旧 PowertrainParams 缺省逐位一致，tphys_parity 哈希不变）。
- **前端 legacy 等价锚**：defaultSpec（ice/awd_fixed/splitFront0.2/ratios[1]/final1/
  平直 1200N·m）轮上扭矩后 480/前 120 == 旧常数；集成级 parity maxΔ=0.00e+0。
- **allinone 不内联**：dwb-pro-allinone.html 为 TPHYS 对拍锚，不含 POWERTRAIN →
  接线回退 legacy 常数，与对拍逐位一致（有意不内联以避免锚漂移）。
- **双端已打通（G31-P10-4，提交 3772630，2026-09-06；本条 2026-09-20 勘误）**：
  前端 `09-track.js` 在 `!POWERTRAIN.isLegacyEquivalent()` 时叠加嵌套 `powertrain`
  字段（architecture/drive/splitFront/ice/motorF/motorR/gearbox/battery，
  `:418-427` 与 `:769-778` 两处 payload 均含），缺省等价时不发 → 逐字节对拍锚不变；
  Python `PowertrainSpec` 以 `extra=ignore` 吸收 JS 专有字段。
  历史上"双端只通一半"的描述已作废。

## 性能档位：轮胎 5 档 × 动力 5 档（2026-11-20）

### 单一真源

`web/js/16-powertrain.js` 末尾的 `TIRE_TIERS` / `POWER_TIERS` / `PERF` 是唯一真源；
界面下拉（`perfTireSelect` / `perfPowerSelect`）、K1 15-DOF、K2 TPHYS、K3 引擎请求
都从这里取值。**禁止**在别处另写一套档位数字（会出现"界面显示一档、物理跑另一档"）。

### 与两个既有设计系统的融合（2026-11-20 补，**重要**）

档位系统**不另立一套物理状态**。权威状态仍是：
- 轮胎：`TIRE_LAB.active`（轮胎工坊，写 `S[axle].tire`/`kT`/`SIM.userTire`）
- 动力：`POWERTRAIN.spec`（动力工坊，含预设/自定义/草稿）

档位只是"**基准选择器**"，双向同步：

| 方向 | 行为 |
|---|---|
| 选档位 → 工坊 | 轮胎走 `TIRE_LAB.applyToState()`（正统入口，`active.name` 带 `档位T5·…` 标记）；动力走 `POWERTRAIN.setSpec()`（在**工坊当前基准**上乘倍率，不是永远乘 defaultSpec）|
| 工坊改参数 → 档位 | 档位标记为 `'custom'`，界面下拉显示「自定义」，不再谎报档位 |
| 再选档位 | 以档位为基准覆盖（用户意图明确），工坊参数回到档位值 |
| 恢复内置 | 轮胎回 **T3**（内置胎=引擎缺省 μ1.50）；动力回 **P3**（legacy-equivalent，×1.00）|

实现要点（都在代码注释里）：
- `PERF._applying` 守卫：我们自己 seed 时工坊 hook 不判自定义
- `POWERTRAIN.setSpec` 与 `TIRE_LAB.applyToState` 末尾各有一个**反向通知 hook**
  （`typeof PERF` 保护；14 早于 16 加载时的 TDZ 也安全）
- 动力"自定义"判定用**上次写入指纹**优先：工坊原样 apply 不算改；
  在工坊里微调扭矩曲线（即使残留 perfTier 标记）仍会正确判为自定义
- `TIRE_LAB.applyToState` 的 name 优先级修正为 `传入 name > 旧 active.name`
  （旧逻辑会把档位标记抹掉 ⇒ 误判自定义）
- 轮胎档"自定义"时，`PERF.activeTireParams()` 直接取 `SIM.userTire`，
  保证 K2/K3 载荷跟工坊实际值同源

### 两个维度的接线

| 维度 | 写入点 | 说明 |
|---|---|---|
| 轮胎档 | `SIM.userTire` + `SIM.tireCalibEy` | `10b-vehicle-core.js::resolveTireParams` 的第②优先级层（实测标定 > 用户档 > 缺省）|
| 动力档 | `POWERTRAIN.setSpec()` | K1 的扭矩曲线整体按 `tqScale` 缩放；K3 用档位表的 `T_max`/`P_kw` |
| K2/K3 请求载荷 | `09-track.js` 两处 body 构造 | 档位**优先于滑杆**：选了档位就以档位表覆盖 `body.tire`/`body.powertrain`（滑杆保留为自定义入口）|

### ⚠ 动力档为什么有两套口径

`POWERTRAIN.defaultSpec()` 是 **LEGACY-EQUIVALENT 占位**（恒定 1200 的扭矩等效常数、
ratios=[1]、finalDrive=1），它是**既有圈速与动力对拍锚**，不能直接当真实发动机参数。
因此：

- K1/K2 用 `tqScale`（×0.55 … ×1.80）缩放在这个占位基准上——
  保证"档位越高车越快"，且不动锚的量纲；
- K3（`PowertrainParams` 要真实量级）直接用档位表的 `tmax`/`kw`（40/45 … 117/150，
  FSAE 受限进气 I4 量级）。

由占位 spec 反算 kW 会得到 **2035 kW** 的荒谬值（曾实测），已禁止。

### 无头环境守卫（重要）

档位默认在**浏览器启动**时应用（`16-powertrain.js` 末尾，`initPerfTiers`），
用 `document.getElementById('perfTireSelect')` 守卫：
无头圈速裁判用桩 DOM（`getElementById` 恒 null）⇒ **自动跳过**，
`POWERTRAIN.spec` 保持 LEGACY-EQUIVALENT ⇒ 既有圈速/动力对拍锚逐位不变。
新增测试 `web/test/test_perf_tiers.js` 的 ④ 组专门守这一条。

### 默认档

`PERF_TIERS = { tire: 5, power: 5 }`（最好的轮胎 + 冗余动力），可按用户要求随时切回低档。
低档不是残废而是标定基线：T3 仍与引擎缺省胎同为 μ1.50，便于与历史数据对照。

## 联合滑移（combined slip）三内核统一 · **2026-11-20 已翻默认**

三个内核的轮胎力合成**现在是同一种写法**（相似法）：

| 内核 | 实现 | 默认 |
|---|---|---|
| K1 `10b-vehicle-core.js::magicFormula` | `s=√(sx²+sy²)` + 方向分解 | 常开 |
| K3 `engine/src/tire_mf.py::combined_force` + `transient.py` | 同上；制动力按**附着利用率**下达 | **开**（`tire_combined` 缺省 True，显式 false 回退）|
| K2 `09-track.js::Veh.force` | 同上 | **开**（`tire.tire_combined` 缺省 True，显式 false 回退）|

同一 `s_peak` 解析解（`tan(π/2C)` 二分）⇒ 开启后两端**逐点同式**。

### 制动力为什么按"利用率"而不是"力"下达

```
u  = |Fx_demand| / μFz       # 踏板 = 目标总滑移占比
s_t = s_peak · u
sx = √(max(0, s_t² − sy²))   # 侧向先占额度，剩余给纵向
```
把需求直接当力时，满制动 ⇒ κ=κ_peak，一有侧偏总滑移就越过峰值 ⇒ 侧向被压掉、
纵向也变小。实测"直道 30 m/s 重刹入弯"最大滑移角 **82.07°（打转）**；
改为利用率口径后 **34.41°**，稳态圆环与历史实现在滑移角/侧向加速度上**完全一致**
（2.16°→2.20°、1.193 g→1.193 g）。

### ⚠ 对拍锚（重要）

`tphys_parity` 与 `engine/tests/test_tphys_parity.py` 的 JS 侧**从
`dwb-pro-allinone.html`（冻结快照）改为活模块 `js/09-track.js`**。

理由：TPHYS 已迁入 `js/09-track.js`；而 allinone 是**按设计冻结**的零依赖快照
（不含联合滑移这类后加能力）。继续用快照当锚，对拍测的就不是当前实现——
实测翻默认时会出现 **10.28% 的假缺口**（PY 开 / JS 快照关），而在活模块下真实差异
仅 **0.35%**（门限 5%）。

需要回归冻结快照时显式传 `html_file="dwb-pro-allinone.html"` 或设
`TPHYS_HTML=web/dwb-pro-allinone.html`。

### 翻默认时重标的两条阈值（附实测依据，非为过关放宽）

| 测试 | 原阈值 | 新阈值 | 实测 | 依据 |
|---|---|---|---|---|
| `test_aero_downforce_...` v_end 差 | > 0.2 m/s | > 0.02 m/s | 0.35 → **0.05** | 纵向力不再受 0.75μFz 历史余量限制（驱动 +31%），速度控制器 hold 更紧；气动阻力做功本身未变，断言方向不变 |
| `test_kc_spline_...` 两种插值相对差 | < 1% | < 2% | Δv 0.16% / **Δay 1.12%** | 联合滑移让侧向力在附着极限附近对 Fz 更敏感；2% 仍能抓住"开关未接线（差异=0）" |

## 轮胎包络（有效路面）只在 15-DOF 前端内核（2026-11-20）

`web/js/10b-vehicle-core.js::_envelopeRoadZ` 把点接触路面换成**接地长度加权平均**的
有效路面（胎体柔度对接触斑的平滑）。**引擎侧（`src/solver/transient.py`）没有实现**，
因为引擎是平面 3-DOF + 准静态姿态解，本身不含垂向路面输入（无跳台/短坎场景）。

口径影响面：
- **平路（target 赛道）恒等于 0** ⇒ 圈速/操稳结论逐位不变（`test_lap_15dof` 23 项未改）
- 仅在**有限长障碍**（短坎 < 2L、坡顶断崖、路肩短波纹）上改变结果
- 包络半长 `L = 1.5·√(2·R·Fz0/kT)` 夹在 [20, 90] mm，由静态接地长度推出，不是常数
- 关闭开关 `S.tireEnvelope === false` 或 `S.envelopeProbes = 1` 回到逐点接触（逐位可比）

若日后引擎侧要接垂向路面，必须用同一公式，否则两侧对同一障碍的轮荷会分叉。

## 15-DOF 口径（2026-09-20 登记，M5）

- **名称**：前端 `web/js/10b-vehicle-core.js::VehicleDynamics15DOF` 是历史命名，产品文案
  沿用「15-DOF」。（P2，2026-10-31：该类原在 `11-stages.js`，已随物理/渲染分层拆出，
  符号与加载顺序不变，仅文件位置变化。）**实现口径**：积分状态 16 个标量 = 车身 6 DOF（位置 X/Y/Z +
  姿态 φ/θ/ψ + 体速 u/v/w + 体角速度 p/q/r）+ 四轮自转 ω×4 ⇒ 10 个机械自由度。
- **车轮垂向为运动学从动**：`tr = -(z_corner - z_road)`（droop / 缓冲块钳位），
  轮荷 Fz 由弹簧 + 阻尼 + ARB + 缓冲块**代数**求出后作用于车身 ⇒ **没有非簧载
  质量的垂向惯性，也没有轮胎垂向柔度 DOF**。后果：无 10~16Hz 轮跳/轮荷模态，
  过路肩不"脱开"路面。
- **引擎侧是另一个模型**：`/api/v3/chassis/simulate_track`
  （`src/solver/transient.py`）为平面 3-DOF 车体 + 准静态侧倾/俯仰代数解 +
  一阶滞后，**不是** 15-DOF。
- **对拍锚范围（关键）**：`node web/test/tphys_parity.cjs` +
  `engine/tests/test_tphys_parity.py` 校验的是活模块 `web/js/09-track.js` 的
  **TPHYS 闭包**（Python transient 的 JS 移植，原 `dwb-pro-allinone.html` 已封存至 `archive/legacy-web/`）与 Python 的等价性，
  **不覆盖** 11-stages 的 15-DOF 内核。后者目前只有行为阈值断言
  （test_lap_15dof / stage_boot_check / proving_ground_test），并新增
  `web/test/test_15dof_steady.js` 的解析稳态锚（直线 + 定圆）。
- **升级路径**（独立立项）：每轮引入 zw/vw 状态 + 非簧载质量 + 胎垂向刚度/阻尼，
  并重标 test_lap_15dof / proving_ground 的全部阈值。

## TPHYS 对拍锚的轮胎常数（2026-09-20 登记）

- `web/test/parity_input.example.json` 显式冻结 `Fy0=8000 / By=9 / LS=0.10 / Cg=0.5`
  （G24 之前的旧基线）。两侧收同一组显式参数，故对拍校验的是**实现等价性**，
  不是物理量级——**不得**据此推断生产缺省。
- 生产缺省双端同源为 GT3 基线：`Fy0=5250 / By=20 / Cy=1.2 / Ey=-0.5 / LS=0.10 /
  Cg=6.0`（Python `TireParams` 与 `web/js/09-track.js::mfSetup`）。
- allinone 内联 `mfSetup` 的**缺省值**已同步为 GT3 基线（对拍锚不受影响，因为
  fixture 显式传参），由 `web/test/test_dom.js` 的同构断言看守。

## allinone 冻结快照定位（2026-09-20 登记；2026-11-24 已封存）

- `dwb-pro-allinone.html`（2026-11-24 已从 `web/` 封存移至 `archive/legacy-web/`）≈ 2026-08-24（G9 拆分前）快照：**不含** `VEHICLE_PRESETS` 体系、三舞台、评价报告、15-DOF 内核、轮胎工坊 / 动力工坊，也**不含** `paintStageError` / `hpValidate` / `entityColor`。
- 现行前端唯一入口为 `web/dwb-pro-v4.html`，TPHYS 跨语言对拍锚统一为活模块 `web/js/09-track.js`。封存快照仅作历史参考保留在 `archive/legacy-web/`。

## MR 双口径（2026-09-20 补充登记）

- 前端恒定下发**自身扫掠**得到的 MR（`web/js/06-ui-panels.js` 的
  `motion_ratio: SIM.mrRefF||0.75` —— 值是前端真实几何扫掠结果，不是占位常量）
  ⇒ 引擎 `mr_at_zero` 推导在生产链路**从不执行**。
- 实测分叉：前 0.75 vs 0.47、后 0.78 vs 0.17（OpenItem-B 摇臂双根分支）。
- **数值行为不变**（显式值仍是优先级 1）；引擎现在在命中显式值时仍做一次推导
  比对，相对差 >15% 即写入响应 `warnings`（前端状态行可见），把静默分叉变成
  可观测项。测试：`tests/test_w4_consistency.py::test_mr_explicit_divergence_is_surfaced`。

## transient 纵滑开环（2026-09-20 登记）

- Python 瞬态模型的纵向力由动力需求包络给出（`f_avail = min(T/R, P/v)`、制动分支），
  **κ 不进入 Kr 反馈** —— 纵滑是开环量。
- M5 已删除只写不读的 `TireState.kappa_dyn` 占位字段，并把 `slip_k` 写进 trace
  （`slip_{FL,FR,RL,RR}`，`src/solver/transient.py`）使其可观测；闭环反馈本身
  属独立议程。

## 前后轴静载对调（M5 物理修复，2026-09-20）

**性质：不是"故意不同"，是已修复的错误。** 记录下来是因为它改动了所有准静态
数值与对拍口径，后续会话需要知道数字为何变了。

- **口径**：`a = CG→前轴距`、`b = CG→后轴距`（讲义 ch10 §2.1 定义
  `z_ra = (b/L)·z_rc,f + (a/L)·z_rc,r`，即前轴权重 = `b/L`）。两轴簧载点质量模型
  ⇒ `a = L·m_r/(m_f+m_r)`、`b = L·m_f/(m_f+m_r)`，**簧载重的一端静载更大**。
- **旧实现**（三内核一致）：`b = L·m_r/(m_f+m_r)`，把"后簧载份额"当成 CG→后轴距
  ⇒ 前后轴静载整体对调。实测 `spring_mass_kg` 前 300/后 340 时前轴占比 52.2%，
  物理正确值 46.9%（`tests/test_static_split_invariant.py` 在旧代码下必然 FAIL）。
  三内核一致 ⇒ 双端对拍与镜像测试都无法发现（只查自洽性）。
- **已同步修改的四处**：`engine/src/api/chassis.py`、`web/js/03-mechanism.js`
  （solveQuasiStatic）、`web/js/09-track.js`（quasiLoads/TPHYS）、
  `web/dwb-pro-allinone.html`（内联 TPHYS，作为对拍锚**必须**同步）。
- **对拍影响**：只改引擎不改 JS 时 `tphys_parity` worst 从 0.11% 退化到 **2.36%**
  （对拍网确实抓住了这条口径漂移）；同步后回到 **0.51%**（门限 5%）。

## 轴侧偏刚度按胎宽配平（M5 B3，2026-09-20）

- **机制**：`k_axle = W_axle / mean(W_f, W_r)`，只放大侧偏**刚度因子**
  （引擎 `_ca_mf` 的 By、前端 MF 的 `axleScale`→`sy`），**不动峰值 D**
  （μ·Fz 对同配方同胎压与胎宽基本无关）⇒ G24 的轮胎量级标定（μ=1.50 /
  峰值侧偏角 8.27°）不受影响。
- **为何需要**：预设一直区分前后胎宽（formula 175/205、gt3 265/285、
  gt3_sport 235/255、baja 180/230），但 `tire.W` 此前**只被渲染层消费**
  （`05-scene3d.js` / `14-tire-lab.js`），模型对胎宽完全盲。缺了这条机制后，
  唯一的平衡杠杆是簧载份额——实测要前轴 58~60% 才能进 0.2 °/g 窗口（反物理）。
- **等价性锚**：缺 `tire_width` 或两轴等宽 ⇒ `k≡1`，旧行为逐位不变
  （`tests/test_tire_width_balance.py::test_missing_width_reproduces_legacy_numbers`；
  对拍 fixture 无该字段 ⇒ parity 锚不受此机制影响）。
- **数据契约**：`AxleSpec.tire_width`（引擎，可选）+ `chassisPayload` 的
  `tire_width: f.tire.W`（前端）。`transient.py` 的 `VehiclePlanar` 构造时按轴
  放大 MF 的 By，与准静态同源。

## 预设再配平（M5，2026-09-20）

修复对调后缺省预设翻成中性/轻过度转向，故按"真实胎宽差 + 合理配重"重新配平
（**mS 两轴之和保持原值**，以免扰动 RIG 弹簧预载量级）：

| 预设 | 胎宽 前/后 | 旧前轴份额 → 新 | 旧 US → 新 US @1g |
|---|---|---|---|
| formula | 175/205 | 45.3% → **50.0%**（53/53） | −0.043 → **+0.211** °/g |
| gt3 | 265/285 | 47.1% → **54.0%**（367/313） | +0.105 → **+0.226** °/g |
| gt3_sport | 235/255 | 47.2% → **54.0%**（389/331） | +0.147 → **+0.216** °/g |
| baja | 180/**230**（后胎加宽，23x10-10 REAR） | 46.8% → **50.0%**（47/47） | −0.031 → **+0.274** °/g |

- GT3 两款为前中置/前置引擎车，54% 前轴份额符合真车；formula/baja 取 50/50。
- 扫描工具：`node web/test/preset_balance_sweep.cjs`（诊断工具，不参与回归）。
- **ARB 在本模型里对 US 近乎无效**（实测前 ARB 0→40：TLLTD 45%→83%，US +0.01 °/g）
  —— 因为载荷转移经 LS=0.10 的弱载荷敏感性后对轴刚度影响很小。若将来要提高
  载荷转移类杠杆的效力，需先校准 LS 到真实量级（0.15~0.25，属独立议程）。

## 已知缺口登记（M5 新登记）

- **预设质量数据不自洽**：四款预设的 `mSprung` 与两轴 `spring_mass_kg` 之和对不上
  （formula：185 vs 106；gt3：1100 vs 680）。当前两轴 mS 只作**比例**用于 a/b，
  绝对值另在 `04-dynamics.js` 里当 RIG 弹簧预载用 ⇒ 两条链的质量口径不一致。
  本轮只改比例、保持两轴之和不变；统一绝对值属独立议程。
- **15-DOF 舞台无非簧载质量与胎垂向柔度**（见「15-DOF 口径」节）。
- **`metrics/kinematics.py` 生产零引用**（仅测试导入），而 `jacking` 在
  `api/chassis.py` 就地重写 ⇒ 潜在双实现漂移。

## 差速器双实现（M19 / T2，2026-09-20）

| 实现 | 形式 | 参数键 | 角色 |
|---|---|---|---|
| 前端 `web/js/16-powertrain.js::distributeAxle` | **扭矩域** + 滑差 ramp | `type` / `bias`(TBR) / `lockNm` / `slipRefRadS` | **真源**（已接 TPHYS） |
| 引擎 `components/differential.py::distribute_axle` | 同上，**逐字移植** | 同键名 | 引擎真源路径（`wheel_dof=True` 时启用） |
| 引擎 `differential.py::axle_static_capacity_split` | **力域**准静态能力估算 | `kind` / `preload_nm` / `bias_ratio` | **准静态工具**（方案对比/报告），非运行时 |
| 引擎 `differential.py::split_from_spec` | 力域，喂上面那个 | 同上（力域键） | 仅 `wheel_dof=False` 的**历史路径** |

公式（真源，两侧逐字一致）：

```
Δω = ω_R − ω_L ；ramp = lockNm·min(1, |Δω|/slipRef)
Ttrans = min(lockNm, ((bias−1)/(bias+1))·|tAxle|/2 + ramp)
Δω ≥ 0 → 向左轮转移（对 Δω=0 右连续）；tR ≡ tAxle − tL（逐位守恒）
locked → 按垂直载荷分配（fz 和 ≤0 退化 50/50）；open/未知 → 严格 50/50
```

参数映射（**改动必须两侧同步**）：`bias(TBR) ↔ bias_ratio = (TBR−1)/(TBR+1)`、
`lockNm ↔ preload_nm`、`slipRefRadS` 同名同义。因形式同为 (TBR−1)/(TBR+1)，映射是恒等的。

**对拍工件**：`engine/data/diff_parity_cases.json`（162 例，由 Python 侧生成）。
Python 侧由 `tests/test_differential.py::test_distribute_axle_matches_cross_language_artifact`
逐例断言（实测 worst rel = 4.69e-15）；前端侧由 `web/test/test_dom.js` 读同一文件比对
（相对差门限 1e-9）。**任一侧改公式而不同步工件，对拍立刻失败。**

## 前端 S13 簧下垂向 DOF 开关（K1，2026-11-19 转正）

⚠ **与下一节的"轮自由度开关"同名不同物，勿混**：

| 开关 | 位置 | 管什么 | 默认 |
|---|---|---|---|
| `S.wheelDof` | 前端 K1 `10b-vehicle-core.js` | 簧下质量 + 轮胎垂向柔度（4 组 zw/vzw 状态） | **开**（`=== false` 才关） |
| `TrackSimRequest.wheel_dof` | 引擎 K3 `transient.py` | 平面轮自转的准稳态代数解 | 关 |

- **为什么转正**：动态测试（ride/路面/冲击）要的是簧上+簧下双模态；缺簧下质量时"4-Post"名实不符。
- **回退**：`S.wheelDof = false` 逐位复现转正前行为，由 `physics_audit` 的特征化锚钉住
  （2026-11-19 实测抓的末态，差 <1e-15）。
- **语义变化**：`telemetry.Fz` 固定为**轮胎接触力**（转正前它恒等于悬挂力，所以两者曾可互换）。
  需要悬挂力/阻尼力时用 `telemetry.Fdamp`（逐轮阻尼力）或 `F_susp` 内部量。
- **已知简化**：非簧载**横向/纵向**惯性仍未建（只建了垂向）⇒ TLLTD 的非簧载侧向分量在 K1 缺失。

## 轮自由度开关（M19 / T1）

`TrackSimRequest.wheel_dof`（默认 **False**）。这是**刻意差异开关**，不是"两种物理"：

| 开关 | 状态向量 | 单轮纵向上限 | 滑移/轮速输出 | 差速器路径 |
|---|---|---|---|---|
| **关（默认）** | 平面 6 状态（历史） | `0.75·μFz`（历史余量，出处未说明） | `kappa_*`/`omega_*` 恒 0 | 力域历史路径 |
| **开** | 仍为平面 6 状态（准稳态代数解，**不扩状态**） | `μFz` | 准稳态 κ 与 ω | 扭矩域真源 `distribute_axle` |

- **为什么用代数解而不是扩状态积分**：轮自由度是刚性的 ——
  `τ_eff = I·vx/(Cκ·Re²) ≈ 0.55~2.2 ms`，而引擎子步约 1.6 ms ⇒ 显式积分临界/发散
  （实测 3 m/s、dt=2ms 时 15 步内偏差发散 10 倍以上，断言见
  `tests/test_wheel_dof.py::test_step_size_constraint_is_speed_dependent`）。
  令 `I·dω/dt=0` 解出 κ 得 `κ = clamp(Fx/Cκ, ±κ_peak)`、`ω = vx(1+κ)/Re`，稳定且便宜。
- **刻意差异**：开启后单轮纵向上限由 `0.75·μFz` 改为 `μFz`。历史 0.75 是未说明出处的余量；
  轮自由度模型下上限应由滑移曲线与附着共同决定。差异量级见 DEVLOG（R-0933）。
- **已知局限**：代数形式下 `|κ| ≤ κ_peak` ⇒ **完全抱死（κ=−1）表达不出来**；
  抱死/锁死必须走动态形式（`WheelDof.advance`，已单独测试）。
- `TireParams.kappa_peak`（默认 0.12）**未标定**：取自赛车胎文献区间 0.10~0.15，需按实件校正。

## 轮胎 μ 口径双轨（N2，2026-11-20）

**两套口径并存，用开关互斥，不叠加**：

| 开关 | D 的表达式 | 峰值（μ_surface=1.35、静轮载） | 语义 |
|---|---|---|---|
| `S.tireMuFromParams = false`（**默认**） | `μ_surface · gripScale · Fz` | 1.35 | 路面 μ 是**绝对**峰值；`gripScale` 是轮胎相对引擎缺省胎的 μ 比 |
| `S.tireMuFromParams = true` | `(μ_surface/1.35) · (Fy0/FzNom) · Fz` | 1.50（= Fy0/FzNom） | 路面 μ 退化为**倍率**（1.35 = 干沥青基准）；峰值由轮胎标定给出，与 K2/K3 逐点同源 |

**为什么必须二选一**：`gripScale` 的定义就是 `(Fy0/FzNom)/(缺省胎 Fy0/FzNom)`，
它**已经承载了轮胎标定**。初版在开关打开时又乘了一次 `muTire`，等于标定算两遍：
标定 Fy0 ×1.25 时峰值变成 `1.25 × 1.875/1.35 ≈ 2.34`（正确应 1.875）。
现由 `test_tire_parity` 第 5 节钉死：两种口径下"标定 ×1.25 ⇒ 峰值 ×1.25"，严格线性。

**未翻默认的理由（2026-11-20 决策）**
1. 翻默认会把全车抓地整体抬 11.1%（1.5/1.35），路边 μ 滑块的语义也随之从"绝对峰值"变成"倍率"——这是产品口径变更，需单独一轮评估，不能夹在 bug 修复里。
2. 现有绝对量锚（侧倾角、T63、圈速）全部按 1.35 口径标定；翻默认等于同时移动全部锚。
3. 口径 bug 已修，开关两态都自洽 —— 不翻默认不构成技术债。

**跨内核状态**：K2（`09-track.js` TPHYS）与 K3（`engine/tire_mf.py`）一直用 `Fy0/FzNom`；
K1 在开关关闭时是唯一异类（已知，B4 登记）。开关打开后四内核同源。
## 模态审计仅引擎侧（2026-11-20）

`warp_rate_n_m` / `mode_coupling_ratio` 由 Python 引擎（`suspension_audit` → `chassis.py`）
计算并随 `/api/v3/chassis/solve` 返回。**前端本地路径（`03-mechanism.js` 的 solveQuasiStatic）
没有对应实现**，故引擎离线时 KPI 面板该行显示占位符。

口径依据：这两个量由已被对拍锁定的量（`kwf/kwr`、`kphi_arb`、`tf/tr`）纯代数导出，
不含新建模假设；前端若要补，应镜像 `suspension_modes.TRANSFORM` 与
`arb_corner_stiffness` 的同一公式（`a = k_arb/(4·t_half²)`），不得另立口径。
## 历史退化路径（M19 / T4 登记，2026-09-20）

以下路径**保留但不代表物理**，仅用于"没有更完整模型时"的兜底。**不要把它们当作差速器/轮胎模型的实现**，
也**不要在对比结论里引用它们的数值**。

| 位置 | 触发条件 | 行为 | 与完整模型的差异 |
|---|---|---|---|
| 前端 `11-stages.js` 逐轮 `throttleCmd*480 / *120` | `ptOut` 为空（未启用真实动力总成） | 每轴按固定值给力，**左右恒等** | 相当于"永远 50/50 且可无限转移"；**开放式**下弱侧打滑时整轴上限应为 `2·min(cap)`，此处会高估 |
| 引擎 `transient.wheel_force` 历史分支 | `wheel_dof=False`（默认） | `min(0.75·μFz, demand)` 逐轮独立 | 等价"锁死且 50/50"的混合体；既非开放式（不按弱侧限制整轴）也非锁死式（不按载荷分配）。实测三型整轴能力：开放式 **600 N** / 锁死 **1500 N**（差 2.5 倍） |
| 引擎 `_diff_shares` 力式路径 | `wheel_dof=False` 且给了差速器规格 | 力域准静态分配 `axle_static_capacity_split` | 无 Δω 依赖（拿不到轮速）⇒ 限滑的 ramp 项缺失，**系统性低估**滑差带来的额外锁紧 |

**升级路径**：把 `wheel_dof` 置 True 即走真源路径（准稳态 κ/ω + 扭矩域 `distribute_axle`），
代价是单轮纵向上限由 `0.75·μFz` 变为 `μFz`（登记在案的刻意差异）。

## Phase 1 · 第 3 元件与赛车 Aero Map 双端约定（2026-11-24）

1. **受约束第 3 元件 Heave/Roll 解耦**：
   - 前端 `S.<axis>.heave3rd` 与引擎 `AxleSpec.third_element` **仅允许 `pushrod` / `pullrod` 摇臂构型启用**，`direct` 架构强制拒绝（Python validator 抛 `ValueError`，JS `heave3rdActive()` 返回 `false` 并置轮边刚度为 0）。
   - 四角刚度贡献严格取纯垂向对称耦合阵 $\frac{K_{h,w}}{4}\begin{bmatrix}1&1\\1&1\end{bmatrix}$，零侧倾刚度与零翘曲刚度注入，由 `kc_parity` / `test_phase1_heave_aero.js` 钉死不变性。
2. **Aero Map（失速 / Rake / CoP / 诱导阻力）**：
   - 新增 6 个缺省全 `0.0` 参数（`geStallMm`/`ge_stall_mm`、`aeroRake0Mm`/`aero_rake0_mm`、`aeroRakeClPer10mm`/`aero_rake_cl_per_10mm`、`aeroCopRakePer10mm`/`aero_cop_rake_per_10mm`、`aeroCopHeavePer10mm`/`aero_cop_heave_per_10mm`、`aeroCdClGain`/`aero_cd_cl_gain`），未开启时与既有行为逐位一致。
3. **K1 (15-DOF) ↔ K3 (`transient.py`) L2 稳态对拍边界**：
   - `web/test/k1_k3_steady_parity.cjs` 在一致 `formula` + `tireMuFromParams=true` + 对齐 `AeroParams` 口径下对拍 6 个稳态工况：直线垂载/阻力 `< 2%`、定圆 `ay` / `yaw_rate` `< 12%`、`roll_deg` `< 25%`（差额源于 K1 含轮胎垂向柔度与三维弹簧/非簧载惯性耦合，而 K3 为平面模型 + 准静态侧倾，属模型简化层级的已知物理差异）。

## Phase 2 · 6-DOF 衬套单位 / 后端多目标全局寻优 / 车型自适应与无头能力对齐（2026-11-25）

1. **6-DOF 衬套旋转刚度单位与力矩柔度边界（P3/P4/P5）**：
   - `engine/src/components/bushing.py` 与直接调用 Python API 默认 `BushingSpec.kr_unit = "rad"`（SI/弧度：`N·mm/rad`）以保持 Python 单测向后兼容；前端 `06b-engine-client.js::presetBushings()` 显式发送 `kr_unit: "deg"`，由 `v3service.make_bushings()` 按 `180/π` 换算为 `N·mm/rad`。
   - `KandcRequest.rotational_compliance` 缺省 `False` 以锁定原有 K&C 3-DOF 回归特征化锚；前端 `ENG.useBush=true` 时透传 `rotational_compliance: true`，在 `solve_compliance_full()` 中将 `M_hub = M_cp + cp_rel × F_cp` 按衬套三轴 `kR` 比例分配并求解 6-DOF 旋转位移。
2. **前后双核硬点优化器分治**：
   - 前端 `22-optimizer.js` 保持零依赖、亚百毫秒级协调轮换局部硬点寻优；Python 端 `engine/src/solver/optimizer.py`（`POST /api/v3/chassis/optimize`）采用 SciPy Powell 在有界硬点 + 可选底盘参数（`k_s`/`arb_d`/`third_k`）上进行全局多目标权重扫描，生成非支配帕累托前沿与拐点推荐；`28-ai-loop.js::resolveObjectives*` 按连接状态优先调用后端并可无缝降级本地。
3. **无头能力包络 vs 浏览器 `PERF.apply()` 守卫**：
   - `16c-perf-tiers.js::initPerfTiers()` 在无 DOM（`#perfTierBtn` 缺失）时不自动应用 `T5+P5`（保护 TPHYS/K&C 历史锚）；浏览器全量分析（`FULL_REPORT`）与 `test_full_report.js` 显式调用 `PERF.apply()` 并在快照中标记 `perfTiers.applied: true/false`，彻底消除无头与浏览器约 10% 能力包络口径差。
4. **车型自适应 KPI 评价目标带**：
   - `EVAL_BENCHMARKS` 保持 `formula` 默认契约向后兼容，`getEvalBenchmarks(vehicleType)` 按预设特征为 `gt3`、`gt3_sport` 与 `baja` 返回对应的 21 项评价目标带与打分函数。

## Phase 3 · 15-DOF 几何抗倾反力 / 4 通道 ABS / 轮胎 μ 统一与独立差速（2026-11-25）

1. **`S.brkF` 真源接线与舞台隔离**：
   - `10b-vehicle-core.js::_buildStepFrameConfig()` 现优先尊重显式 `ctrl.brakeBias`，其次读激活舞台的滑块 `liveTune.bbias`（需 `SLOPE_STAGE.active` 或 `CIRCUIT_STAGE.active`），最后直取 `S.brkF`。
   - `11b-stage-slope.js` 与 `11f-stage-circuit.js` 将缺省 `liveTuning.bbias` 设为 `null`，彻底消除非激活舞台或未操作滑块时硬编码 `58%` 对车型预设配比的静默劫持。
2. **柔顺转向坐标系修复与前后分级簧下侧倾臂**：
   - `comp_steer` 改读单轮历史轮胎局部侧向力 `this._FyPrev[w.id] = Fy_t`（前轴 `-kCompSteer_F·Fy_t` 增加不足转向，后轴 `+kCompSteer_R·Fy_t` 统一收敛方向），消除旧实现误读车身纵向力 `Fx` 造成的制动横摆串扰。
   - 侧倾惯性矩计算分别取前/后轮滚动半径 `this.ReF` 与 `this.ReR` 配合实测初始侧倾中心高，适配前后异径轮胎（GT3/Baja）。
3. **SVIC Anti-Dive/Anti-Squat 与 FVIC 对称 RC 顶升（`S.geomReaction`）**：
   - 默认当 `SIM` 运动学解在位且 `S.geomReaction !== false` 时，15-DOF 按瞬心抗倾斜率把纵向加减速载荷经连杆反力注入悬架垂向力 `F_susp`（减小俯仰角响应而不改变刚体前后载荷转移守恒），并注入对称 FVIC 侧倾中心垂向顶升反力（过弯抬升高 RC 车型簧上高度）。`S.geomReaction === false` 仍保留用于逐位回退与纯刚体基准审计。
4. **4 通道独立电子 ABS 与机械台架旁路**：
   - `02-presets.js` 为 `gt3` 与 `gt3_sport` 预设默认开启 `S.absEnabled = true`（Formula/Baja 默认 `false`），`10b` 在各轮独立滑移率超限时分轮脉冲调制制动力矩并上报告警 `telemetry.absActive[w.id]`。
   - `23-long-bench.js::brakeTest()` 缺省传递 `ctrl.abs = false` 旁路电子 ABS，确保纵向 Brake-Bias 扫掠仍在 GT3 预设上真实定位纯机械最先抱死点。
5. **`S.tireMuFromParams` 锚保护与工作台统一**：
   - `10b-vehicle-core.js` 底层仍保留 `S.tireMuFromParams === true` 为 opt-in 门控，防止破坏 `physics_audit` L 段与 `test_tire_parity` 历史基准锚。
   - 完整工作台与分析链路经 `16c-perf-tiers.js::PERF.apply()` 激活性能胎包络时（且未显式置 `false`），自动置位 `S.tireMuFromParams = true`，使 K1 与 K2/K3 共享一致轮胎 $\mu = F_{y0}/F_{z,\text{nom}}$。
6. **前后独立差速器 `diffF` / `diffR`**：
   - `16-powertrain.js`、`25-full-report.js`、`27-report-package.js` 与 `28-ai-loop.js` 全链路支持 `diffF`/`diffR`（`differential.front.*`/`differential.rear.*`）与 `snapshot`/`restore` 回滚，单轴 `diff` 配置保持向后兼容。

## Phase 4 · K3 双轴差速 / 遥测进 AI 与 `brk_f` 寻优 / 分轴胎配方 / 制动与外倾柔度（2026-11-25）

1. **K3 双轴差速映射与向后兼容**：
   - `PowertrainSpec` 新增可选 `diffF` / `diffR`；`09-track.js::trackPayload()` 与 `engine/src/solver/transient.py::VehiclePlanar` 将 `diffF`/`diffR`（及缺省按驱动方式分配的单轴 `diff`）映射至 `front_diff` / `rear_diff` 与 `drive_split_f`，避免旧 AWD 与单轴配平锚漂移。
2. **`[0, 1]` 归一化多目标优化与 `brk_f` 耦合**：
   - `engine/src/solver/optimizer.py` 保留各底盘变量的物理量纲边界，但内部将混合尺度的 `[dofs..., k_s, arb_d, third_k, brk_f]` 统一映射至 `[0, 1]` 无量纲搜索向量执行 Powell 寻优（消除大跨度弹簧刚度 `100+` 与无量纲 `brk_f` `0.40` 步长失衡导致的早停），并在 `28-ai-loop.js::runRound` 中自动转译 `res.best_chassis` 全字段。
3. **前后分轴独立轮胎配方覆盖与回落策略**：
   - `14-tire-lab.js` (`applyToState('front'|'rear')` → `SIM.userTireF`/`userTireR`)、`16c-perf-tiers.js` (`tireCalibF`/`tireCalibR`)、`10b` (`resolveTireParams(axle)`)、`03` (`solveQuasiStatic`) 及 Python `chassis.py`/`transient.py` (`front_tire`/`rear_tire`) 支持独立前后轮胎配方；未配置分轴覆盖时严格回落至共享主胎 `S[ax].tire.mf` / `SIM.userTire` / `tireCalib`，保证单胎历史测试逐位一致。
4. **制动纵倾束角柔度与侧向外倾柔度开关门控**：
   - `03-mechanism.js` 提取共享 `_solveStaticComplianceDelta()` 并新增 `deriveComplianceLongSteer` / `deriveComplianceCamber`；`10b-vehicle-core.js` 按单轮历史纵/侧向接触力 `_FxPrev[w.id]` / `_FyPrev[w.id]` 注入柔顺转向与有效外倾退化，受 `S.complianceSteer && S.longCompliance !== false && S.camberCompliance !== false` 显式门控。

## 驾驶模型 · 刻意简化与口径登记（2026-11-26）

1. **稳态能力 → 瞬态规划**：`CAR_CAPABILITY` 的三项能力来自 15-DOF 稳态实测（定圆/直线），驾驶员纵向规划层额外乘参考路面 μ=1.35 的保守系数 `muPlanRef`（制动 ≈0.96、横向 ≈0.93）；这不是"能力表二次缩放"，而是稳态到瞬态/不确定性的规划余量。去掉它实测会让 `test_racing_driver` 第 2 组跟踪误差 3.24→5.24 m，因此按刻意口径保留。
2. **观察增益单向降额**：`_brkObsGain` / `_latObsGain` 只在实测显示高估时向下学，平稳时缓慢回升但上限约 1.0；不建模"越跑越自信"的正向学习。chaos 场景地板更低（0.70 / 0.65）。
3. **扫描视距有界**：`_scanBrakingDemand` 只负责"当前速度下的在线重规划"，全局最优由 `CircuitPath` 整圈后向/前向 60 遍积分承担；`u > 55 m/s` 时按 `dScan/真实点距` 放宽，中低速保持 280 点。无条件放宽会让 FSAE 湿滑多撞 1 个桶（`test_fsae_arena` 74→73），已用回归锁定。
4. **前轴滑移守卫中心固定标定**：用 `2.88/By` 而非轮胎模型自己的 `tp.alphaPeak`；缺省胎两者同为 8.25°，但 FSAE 湿滑等异配方胎会偏。改用 `tp.alphaPeak` 实测使 `test_fsae_arena` 74→73，故登记为已知简化（详见 `MODEL_SCOPE.md` §4.2）。
5. **极速口径**：能力模式 `vTopVeh` 对 gt3/formula 走 410 km/h 分支（实测 GT3 上赛直道 364 km/h），与真实 GT3 ~290 km/h 不符——这是"占位动力 + 有限气动阻力"的已知口径；`test_racing_driver` 的 ≥340 km/h 断言与之耦合，待单独重基线后再改。
6. **不建模**：轮胎松弛长度（三点曲率预览替代）、转向柱柔度（τ=0.05 s 一阶滞后替代）、驾驶员个体预瞄差异（固定 50 ms 反应距离）。

## Phase C / D · 无构建 Native ESM 依赖图与生产主线坐标系收口（2026-11-27）

1. **零构建 `<script type="module">` 显式依赖图（Phase C）**：
   - `web/dwb-pro-v4.html` 全部 53 个 `js/*.js` 与 `core/*.js` 统一以 `<script type="module">` 执行（`vendor/three.min.js` 保持 UMD 全局），39 个含顶层声明的脚本通过 `globalThis` 显式导出，同时保持 Node `vm` 回归/对拍脚本零回归。
   - 新增声明式有向无环图 `web/core/module-graph.js`（Kahn 拓扑排序 + 文档顺序校验）与统一 ES 模块入口 `web/core/app-entry.js`。
2. **双轨坐标系与历史冻结线收口（Phase D / F-71）**：
   - 全链路生产主线明确锚定 **`X = outboard (+right), Y = forward (+ahead), Z = up`**（`engine/src/core/convention.py::V3_PRODUCTION_CONVENTION`、`web/js/01b-param-schema.js::coordinateConvention`、`web/core/convention.js`、`GET /api/v3/health` 返回的 `coordinate_convention`）。
   - `engine/src/legacy/` 中的 V1 历史定义（`V1_FROZEN_CONVENTION`: `X = forward, Y = right, Z = up`）继续作为历史冻结基线严格隔离（由 `test_legacy_isolation.py` 与跨内核特征化门禁看守），`test_v3_chassis.py` 不再跨界导入 `src.legacy`。

