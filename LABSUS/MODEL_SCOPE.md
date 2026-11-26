# MODEL_SCOPE · 模型完整性登记表

> **这份文件回答一个问题：这个仿真器到底建了什么、简化了什么、边界在哪？**
>
> 它不追求"和真车一致"——本项目**不做实车标定**。它追求的是：任何一项物理，
> 要么在位，要么**明确登记"缺什么、影响哪个指标、方向如何"**。这样"不标定"也不会
> 损害内部可靠性，因为你知道每个数字的可信边界。
>
> 更新规则：**改动物理模型（自由度/本构/约束/数值）必须同步本表**，并在
> `docs/superpowers/specs/` 留重标记录。不更新本表的物理改动视为未完成。

---

## 一、读法：三态

| 标记 | 含义 |
|---|---|
| ✅ **在位** | 有状态/本构/断言，可被测试覆盖 |
| ⚠️ **缺** | 未建模；必须写清"影响哪个指标 + 方向 + 量级" |
| ⛔ **有意不做** | 明确取舍，附理由（不是遗忘） |

**验收口径**：随便挑一项物理改动，都能在本表指到"改的是哪一格、影响哪几层"。

---

## 二、范围声明（2026-11-19 定稿）

**本项目是内部研发工具，不是经外部验证的工程仿真器。**

| 可以宣称 | 不能宣称 |
|---|---|
| 改动没有破坏既有行为（L0 回归锚） | 与实车/台架一致（无 L4 数据） |
| 模型满足这些物理不变量（L1 解析锚） | 与商业软件同量级（L3 基本空缺） |
| TPHYS 这一条链双端一致（L2 局部） | 15-DOF 内核经过外部验证 |
| 参数来自合理假设且有边界登记 | 绝对精度 |

> 因此 README 不得写"深度对标 OptimumKinematics 与 ADAMS/Car"这类**精度**表述；
> 只能说"架构分层参考其思路"。详见 `VERIFICATION.md` 与本文 §七。

---

## 三、四个内核（口径互不相同，这是刻意架构）

| # | 内核 | 位置 | 用户可见面 | 积分器 | 真状态 |
|---|---|---|---|---|---|
| **K1** | 15-DOF 舞台内核 | `web/js/10b-vehicle-core.js` | 试验场 / 定圆 / 赛道三舞台 | 显式前向欧拉，子步 1 ms | 16 标量（S13 开：24） |
| **K2** | TPHYS 平面瞬态 | `web/js/09-track.js` | 赛道页（与 Python 对拍） | RK2 中点法 | 6 + 侧偏松弛 |
| **K3** | 引擎平面瞬态 | `engine/src/solver/transient.py` | `POST /api/v3/chassis/simulate_track` | RK2，固定 dt | 真动力学 3（vx,vy,r）+ 准静态侧倾 |
| **K4** | 4-Post 台架 RIG | `web/js/04-dynamics.js` | 台架模式 / 单角垂向 | 半隐式欧拉 + 约束投影 | 节点数 × 3 |

**K1 与 K2/K3 不是同一个模型**：K1 是三维车身 + 四轮，K2/K3 是平面 + 准静态侧倾/俯仰代数解。
跨语言对拍（`tphys_parity.cjs`）校验的是 **K2 ↔ K3**，不覆盖 K1。

---

## 四、K1（主舞台）逐轴登记

### 4.1 自由度

| 项 | 状态 | 说明 |
|---|---|---|
| 车身 6 DOF（X,Y,Z / φ,θ,ψ）+ 体速 u,v,w + 角速度 p,q,r | ✅ | 12 状态 |
| 四轮自转 ω | ✅ | 4 状态，含反射惯量、TCS、制动 |
| 四轮垂向 zw/vzw（S13） | ✅ **默认开**（2026-11-19 转正） | 4+4 状态；`S.wheelDof === false` 才关，关时逐位复现转正前行为（特征化锚钉住） |
| 轮跳模态可观测性 | ⚠️ **实际不可见** | 预设阻尼把轮跳压到 **ζ≈1.6（过阻尼）**，自由衰减不振铃；无阻尼频率 √((Kw+kT)/mU)/2π ≈ **21.4 Hz**（formula，实算 mrF=0.598 ⇒ KwF=37.5 N/mm），也不在常说的 10~16 Hz 带内。要"看见"轮跳须先改阻尼/簧下质量（标定决策，未做，登记 P34） |
| 防倾杆（ARB）与第 3 元件 | ✅ **物理公式 + Heave/Roll 解耦**（Phase 1 闭合） | `arbRate()` 统一支持实心/空心 (`arb.wall`)、`arb.G`/`arb.t` 连杆比 (`arbGeom`)；推/拉杆预设可选中央 **第 3 元件** (`heave3rd`，`direct` 硬禁止)，按纯对称刚度阵 $\frac{K_{h,w}}{4}[[1,1],[1,1]]$ 注入垂向刚度/阻尼且严格零侧倾/零翘曲贡献 |
| 侧倾力臂与几何抗倾斜反力 | ✅ 簧载质心高 + SVIC/FVIC（Phase 3 补齐） | 用 `hs` 而非 `hcg`，Unsprung 侧倾惯性臂分轴采用 `ReF`/`ReR`；默认启用 `S.geomReaction` 注入 SVIC Anti-Dive/Anti-Squat 俯仰反力与 FVIC 对称 RC 垂向顶升反力（`false` 可退回纯刚体参考） |
| 非簧载**横向/纵向**惯性 | ⚠️ **部分补齐**（K1 侧倾臂在位，缺独立横/纵状态 DOF） | K1 已纳入 `mU·ay·(rTire−h_axis)` 簧下侧倾惯性臂（分轴 `ReF`/`ReR`）与纵向轴荷转移，但仍不设独立簧下横/纵速度 DOF（`MODEL_SCOPE §4.1` 有意简化） |
| 转向柱/齿条柔度 | ⚠️ 缺（一阶滞后替代） | τ=0.05 s 代表机械量级；开环 T63 80 ms vs 真实 150~350 ms |
| 衬套柔度进时序 | ✅ **转向 + 制动束角 + 侧向外倾柔度在位**（Phase 3/4） | `comp_steer` 改读局部侧向力 `Fy_t`（`compSteerDegPerKN`）；Phase 4 进一步由衬套矩阵派生并按单轮 `_FxPrev` / `_FyPrev` 注入制动纵倾束角（`longCompToeDegPerKN`，受 `S.longCompliance` 门控）与侧向外倾退化（`camberCompDegPerKN`，受 `S.camberCompliance` 门控） |

### 4.2 本构

| 项 | 状态 | 说明 |
|---|---|---|
| 轮胎纵/侧向（Pacejka MF，分轴配方 + 组合滑移 + μ 统一） | ✅ | 支持 `TIRE_LAB`/`resolveTireParams(axle)` 前后分轴独立配方、`axleScale` 胎宽配平；`PERF.apply()` 自动统一 `S.tireMuFromParams=true`（裸核保留 opt-in 基准锚）；含 4 通道独立 ABS（GT3 默认开、`LONG_BENCH` 旁路）及 K3 映射独立 `diffF`/`diffR` |
| 轮胎松弛长度 Ls | ✅ | 默认 0.35 m，支持按前后轴独立解析 `Ls`（解析精确指数滞后） |
| 回正力矩 Mz | ✅ | `Mz = trail·Fy_t`，气动拖距随 α 衰减 |
| 前轴滑移护栏中心 | ⚠️ **固定标定（已知简化，2026-11-26 复核）** | 驾驶员护栏用 `α_peak = clamp(2.88/By, 0.10, 0.24)`，未用轮胎模型自己的 `tp.alphaPeak = atan(sPeak/By)`。缺省胎两者同为 8.25°，但 FSAE 湿滑等异配方胎会偏差；改用 `tp.alphaPeak` 实测使 `test_fsae_arena` 74→73（多撞 1 桶），按"未经重基线不得改已验证行为"回退，待重基线后再启用 |
| 轮胎垂向（穿透量 kT·pen + cT·Δż） | ✅ **默认开**（S13） | 只压不拉 ⇒ 天然离地 |
| 阻尼力观测通道 | ✅ | `telemetry.Fdamp`（逐轮）+ `telemetrySummary`（ABS/US-OS/滑移率/离地占比进 AI 闭环） |
| 弹簧/阻尼（cB/cR 独立 + 双拐点 + BLOW） | ✅ | `17-damper4q` 四象限表可选 |
| ARB（差动） | ✅ | `K_arb·(tr_L − tr_R)` ⇒ 纯 heave 不作用（正确） |
| 缓冲块 | ✅ | 独立参数通道 `kBSNm`（刻意不用台架 `kBS`，单位 N/mm） |
| 气动（Aero Map：Rake / 失速 / CoP / 诱导阻力） | ✅ | 合速度 √(u²+v²)、`ge_stall_mm` Smoothstep 失速、`rake` 增升与 CoP 压心迁移、`cd_cl_gain`（缺省全 0，向后兼容） |
| 轮胎热-压-磨 | ⛔ 有意不做 | 对"快速调底盘"影响小于成本；长距离圈速不可信 |

### 4.3 约束与限位

| 项 | 状态 |
|---|---|
| 悬挂 droop/bump 限位 | ✅ |
| 轮胎只压不拉（离地） | ✅ |
| 转向 32° 机械限位 | ✅ |
| 车身/底盘触地（belly scrape） | ✅ 罚函数式 |
| 车-墙碰撞 | ✅ **通道**（S15，默认关） |
| 车-车碰撞 | ⛔ 有意不做 |

### 4.4 数值

| 项 | 状态 | 实测 |
|---|---|---|
| 显式欧拉 + 1 ms 子步 | ✅ | 步长收敛：1 ms vs 0.5 ms 差 0.028%（`physics_audit` D 段） |
| 能量单调（无驱动时） | ✅ | `physics_audit` B/C 段 |
| 静载守恒 | ✅ | 四预设 100.00%（`mass_split_probe`） |

### 4.5 驾驶模型（UniversalAutoPilot，2026-11-26）

| 项 | 状态 | 说明 |
|---|---|---|
| 三模式机 | ✅ | `race` / `drag_stop` / `target_speed`；`targetSpeed===0` 显式停车 |
| 能力包络前馈 | ✅ 默认开 | 依赖 `S.carEnvelope !== false`；显式 `false` 回退旧常数（回归对照） |
| 稳态能力 → 瞬态规划 | ⚠️ 有意简化 | 能力表是定圆/直线稳态实测；规划层乘参考路面 μ=1.35 的保守系数 `muPlanRef`（≈0.93/0.96） |
| 观察增益方向 | ⚠️ 单向降额 | 制动/横向增益只向下学（下限 0.74/0.78，chaos 0.70/0.65），平稳时缓慢回升，上限约 1.0 |
| 扫描视距 | ⚠️ 有界 | `u>55 m/s` 按真实制动距离放宽，中低速 280 点；全局最优由整圈剖面后向/前向积分承担 |
| 前轴滑移守卫中心 | ⚠️ 固定标定 | `2.88/By`，未用 `tp.alphaPeak`（见 §4.2 同项登记） |
| 逐弯学习 | ✅ | 首圈 0.88、每圈 +0.07、冲出 −0.12 锁定、下限 0.70；生命周期限于单舞台 |
| 极速口径 | ⚠️ 待重基线 | 能力模式 `vTopVeh` 对 gt3/formula 放宽到 410 km/h（GT3 实测直道 364 km/h），与真实 ~290 km/h 不符 |
| 不建模 | — | 轮胎松弛（曲率预览替代）、转向柱柔度（τ=0.05 s 一阶滞后替代）、驾驶员个体预瞄差异（固定 50 ms 反应） |

### 4.6 路径 / Chaos 近似（2026-11-26）

| 项 | 状态 | 说明 |
|---|---|---|
| 赛车线曲率估计 | ✅ 精确 | 圆弧上 `κ = 2·sin(Δψ/2)/弦长` 精确还原 1/R；`|Δψ| > 2.4` 退回旧式（保守回退）。旧式 `Δψ/弦长` 在急弯系统性高估（最坏 +28.7% ⇒ v_max 偏低 11.9%） |
| Chaos 每车剖面 | ✅ | 共享几何/赛车线；按车配置实测能力（`forCar`）后重算 v_max，按 `cfgKey` 全局缓存；拿不到能力（旧沙箱）时退回共享全局包络（逐位不变） |
| Chaos quick 测量口径 | ⚠️ 有界近似 | 横向 2 个转向角（full 4）、制动 3 点（full 4）、加速 3 点（full 4）；5 涂装抽样与 full 偏差：`ay0` ≤0.01%、`brk0` ≤0.87%、`acc0` 0%。仅用于 Chaos 公平性排序，不用于圈速基线 |
| Chaos 粗糙/飞坡顶速按车折减 | ⚠️ 低阶 | `roughScale = clamp(sqrt(1000/mTotal), 0.82, 1.12)`，只乘粗糙带 30 m/s 与飞坡 35 m/s 上限；净直道 52 m/s 与环道 46 m/s 不动（未建模垂向/悬架行程，仅按质量做低阶折减） |
| Chaos 首次开台成本 | ⚠️ 实测 | `quick` 口径约 1.4–1.5 s/车（6 车 ≈8.7 s，Node 实测），之后再开台 0 ms（全局 cfgKey 缓存）。0.3–1 s 目标未达成；再快需改解析缩放或异步分帧测量（未做） |

---

## 五、参数 → 物理接线状态（P35，2026-11-19 审计）

`web/test/param_wiring_audit.cjs` 对 `S` 里 **110 个数值参数**逐个扰动，跑同一段综合工况
（直线加速 → 4° 转向 + 20 mm 路面凸起 → 回正），比对 15 维状态与轮荷签名：
**24 个进物理，86 个不进**。不进的分四类，只有第三类是真缺口：

| 类别 | 例子 | 判定 |
|---|---|---|
| ① 显示/开关 | `show.*`（20 项） | ✅ 正常 |
| ② 仿真循环的**输入**（不是模型参数） | `travel/roll/rack/swAngle/driveTorque/brakePedal/excA/excF/rA/rF/roadV` | ✅ 正常（由舞台/循环消费，不是内核构造参数） |
| ③ **设计上由几何决定**，`cam0/toe0` 只是显示值 | `cam0`、`toe0`、`tieTrim`、`tire.rim/disc` | ✅ 正常：K1 的 camber/toe 查 `SIM.swF/swR` 扫掠表（几何真源），改 `cam0` 不该动物理——**改硬点才动** |
| ④ **真缺口：只在机构/K&C 路径接线，K1 没接** | `arb.G`、`arb.t`、`arb.dy`、`arb.dz`、`hs` | ⚠️ 见下 |

**④ 的具体后果**
- **ARB**：K1 用 `K_arb = arb.d⁴ × 0.05`（硬编码系数），`03-mechanism.js` 用 `G·J/L`（含壁厚、材料、力臂）。
  ⇒ 同一根防倾杆在两条路径上刚度不同；改材料/壁厚/力臂在 K1 里**毫无反应**。
- **`hs`（簧载质心高）**：K1 只用 `hcg`（整车质心高）。侧倾力矩按整车质心算，而它应由簧载质心产生。
- **行程限位**：`trMin/trMax/bsU/bsD` 不进 K1，K1 硬编码 `maxDroop=0.080/0.090`、
  `maxBumpStop=0.055/0.065`（代码里已有 ⚠ 注释承认此债）。

**用法**：`node web/test/param_wiring_audit.cjs`。这是**诊断**不是门禁——第 ①②③ 类不进物理是正常的，
它给的是"需要人工确认的清单"。改完接线后重跑，看参数从"未接线"挪到"已接线"。

## 六、K2 / K3 / K4 摘要

| 轴 | K2 TPHYS | K3 引擎瞬态 | K4 台架 RIG |
|---|---|---|---|
| 自由度 | 平面 6 + 松弛 | 平面 3 + 准静态侧倾 | 单角节点 ×3（含 `MR(tr)` 虚功平衡） |
| 轮胎与差速 | MF 同源（与 K3 对拍） | MF 同源（含 `front_tire`/`rear_tire`、Aero Map、`front_diff`/`rear_diff`） | 仅垂向 kT/cT |
| 路面 | 平路 / 赛道高程 | 平路 + 可选 ISO | ISO 8608 + 正弦/阶跃 |
| 简化 | 无垂向动力学 | 无垂向动力学 | 单角，无整车耦合 |
| 与 K1 关系 | `PERF.apply()` 下与 K1/K3 μ 口径统一 | **K1↔K3 六工况稳态对拍在位** (`k1_k3_steady_parity.cjs`) | ⚠️ 三条链路互不相连（P9）；K&C 柔度现已注入 K1 |

---

## 七、变更记录（本表必须跟着物理改动走）

| 日期 | 改动 | 影响 | 验证 |
|---|---|---|---|
| 2026-11-25 | **Phase 4（4.1–4.2）**：① `PowertrainSpec diffF`/`diffR` 透传至 K3 `VehiclePlanar`；`25/27` 采集 15-DOF `telemetrySummary`、`compliance` 与 `tireAxles` 进 AI 闭环；`optimizer.py` 采用 `[0,1]` 归一化协调搜索耦合 `brk_f` 并于 `28-ai-loop.js` 自动转译 `best_chassis`；② `14-tire-lab.js`、`10b`、`03` 与 `chassis.py`/`transient.py` 支持前后独立轮胎配方；`03/04/10b` 派生并注入制动纵倾束角（`longCompToeDegPerKN`）与侧向外倾柔度（`camberCompDegPerKN`）；③ `02/06c/08/25b/28` 打通按车型分轨存盘（`labsus-veh-pinned-v1.<veh>` + `labsus-active-draft-v1.<veh>`）与一键固化 | 对开路面制动产生可控顺应偏航，过弯外倾柔度退化真实折减有效侧偏力（均质直道保持零偏航不变量）；前弱后强分轴配方准确反转稳态/瞬态 US/OS；Python 全局优化可联合整定前后制动配比并全字段回灌 AI 闭环；切车型再切回或刷新页面均不覆盖各车调校与固化配置 | `test_phase4_opt_diff.py`（3 项）、`test_phase4_telemetry_tire_comp.js`（36 项）；门禁 **49/49**、pytest **373 passed / 1 skipped** |
| 2026-11-25 | **Phase 3（3.1–3.5）**：15-DOF 接入 `S.brkF` 并清除 `CIRCUIT_STAGE.active`/缺省 `bbias` 劫持；`comp_steer` 改读局部侧向力 `Fy_t`；SVIC Anti-Dive/Anti-Squat + FVIC 对称 RC 顶升（`geomReaction`）+ `ReF`/`ReR` 侧倾臂耦合；GT3 系列启用 4 通道独立电子 ABS（台架缺省旁路）；`PERF.apply()` 统一 `S.tireMuFromParams`；`16/25/27/28` 全链支持前后独立差速 `diffF`/`diffR` | 消除直行制动柔度串扰与 0.58 配比劫持；体现几何抗点头/抗后坐与 RC 顶升；GT3 重刹循迹防推头并保持机械抱死扫掠准确；AWD 可独立优化前后差速锁止特性 | `test_phase3_physics_fidelity.js`（28 项）；门禁 **48/48**、pytest **370 passed / 1 skipped** |
| 2026-11-25 | **Phase 2（2.1–2.4）**：Python 6-DOF 衬套 `kr_unit="deg"` 换算 + 6 维 `[fx,fy,fz,mx,my,mz]` / `rotational_compliance` 力矩分配；新增 `optimizer.py` (`/api/v3/chassis/optimize` 多目标全局寻优与帕累托前沿)；`10-eval.js` `getEvalBenchmarks()` 车型自适应 21-KPI 目标带；`25/27/28` AI 闭环扩展与 `objectives` 联动、`CAR_CAPABILITY` 缓存键补齐与无头/浏览器 `PERF.apply()` 对等 | 消除 `N·mm/°` vs `N·mm/rad` 57.3× 量纲偏差并支持轮心外力矩耦合柔度；GT3/Baja 偏频与 RC 目标不再错用 Formula 标尺；AI 闭环可直接调优制动/气动/第 3 元件/差速与目标驱动硬点 | `test_phase2_bushing_optimizer.py`（5 项）、`test_phase2_ai_eval_opt.js`（36 项）；pytest **370 passed / 1 skipped**，门禁 **47/47** |
| 2026-11-24 | **Phase 1（1.1–1.4）**：`direct` 摇臂/减振 MR 对齐与摇臂双根连续性；严格受约束中央 **第 3 元件 Heave/Roll 解耦**（仅允许推杆/拉杆，禁止 `direct`，零侧倾/零翘曲贡献）；双端 **Aero Map**（Smoothstep 失速 / Rake 增 Cl / CoP 压心前移 / 诱导阻力耦合，缺省全 0）；K1↔K3 六工况稳态对拍 | K&C 全预设双轴 `mr_at_zero` 对齐到 `1.48e-5`；3rd 元件显著降高速压低并抑制 CoP 迁移（0.52% vs 3.16%），侧倾/TLLTD 严格不变 | `kc_parity`、`test_phase1_aero_heave.py`（7 项）、`test_phase1_heave_aero.js`（19 项）、`k1_k3_steady_parity.cjs`（6 工况 21 项）；全量门禁 **46/46** |
| 2026-11-19 | **P30-a**：kT 读预设轴级真源（旧只读 `.tire.kT` ⇒ 恒回退 260 N/mm） | S13 打开后四预设 kT 从"全 260"恢复为 120~280 | `test_15dof_steady` 14→18；`wheelDof` 关时逐位不变 |
| 2026-11-19 | **A4**：质量拆分——车身垂向用 `mSprung`、簧下补 `mU·g`、弹簧预压改簧载口径 | 簧上 heave 频率 +7.7%~21.4%（四预设）；静载与总重不变 | `physics_audit` 57→59（新增 2 条恒等式）；`mass_split_probe` 静载 100.00%、残差 <1e-3 N |
| 2026-11-19 | **Phase B**：S13 默认开（`S.wheelDof === false` 才关）；新增 `telemetry.Fdamp`；能量审计计入簧下 KE/PE | 三舞台与赛道默认走真 15-DOF；`telemetry.Fz` 语义固定为**接触力** | 门禁 22/22；`physics_audit` 59→60；`test_p2b_damper` 28/28、`test_kc_wiring` 25/25、`test_dom` 350 全绿；显式关闭仍逐位复现转正前末态 |
| 2026-11-19 | **偏频目标带按 FSAE 口径重定** | `rideFreqF/R` 1.8~3.2 / 2.0~3.5 → **3.0~5.0 / 3.2~5.3 Hz**（原带是乘用车口径）；看板 good 11→14、bad 5→3 | 只剩磨地半径与阻尼比（后者是 P34 真过阻尼） |
| 2026-11-19 | **线 A（A4）**：行程限位接线完成 + 审计工况修正 | `S.trMin/trMax` 进 K1；发现审计 E 级 20 m/s 已超稳定包线（θ=1.4 rad）⇒ 降到 12 m/s 并补直立断言；`physics_audit` 60→**62** 项 | 门禁 26/26；`test_stability_audit` 22→**24** 项（含限位接线守卫） |
| 2026-11-19 | **线 A（A1/A2/A3）**：侧倾/横向台 + 姿态量解析锚 + 稳定性审计 | 稳态侧倾角解析式 `K_roll=t²/2·kT(Kw+2K_arb)/(kT+Kw+2K_arb)`（杆行程按轮胎串联折减）；四预设误差 <0.02% | 新增 `test_lat_bench`（20）+ `test_stability_audit`（22）进 CI；门禁 24→**26**；**A4 受阻回退**（悬挂力单向钳位，droop 需双向力） |
| 2026-11-19 | **P35 统一**：防倾杆改走机构侧 `arbRate()`（管扭转）、侧倾力臂改用 `hs` | gt3 ARB **2.78×**、gt3_sport **3.23×**；侧倾角 gt3 系 −33%/−41%、formula +7%；ay 变化 <0.2% | 门禁 24/24；**行程限位接线因 ISO E 级 NaN 回退**（瞬时 droop 约束 + 1 ms 显式积分发散，需渐进限位）⇒ 登记 P36 |
| 2026-11-19 | **P35 审计**：`param_wiring_audit.cjs` 摸清 110 个参数的接线状态 | 24 进物理 / 86 不进；其中真缺口只有 ARB 的 `G/t/dy/dz`、`hs`、行程限位（其余是显示值或循环输入） | 新增诊断工具（不进 CI）；MODEL_SCOPE 新增 §五 接线状态表 |
| 2026-11-19 | **Phase D**：三层对比（`19-compare.js`）+ 受控赛道指标 | 赛道层改用**受控定圆峰值 ay**（定转角 + 速度保持扫速度），不依赖逐圈学习；A/B 槽位并排 29 项指标 | `test_compare.js` **14 项**进 CI；门禁 23→24；杠杆灵敏度 0.32% vs 圈速 0.017% |
| 2026-11-19 | **Phase C**：ride 测试台（`18-ride-bench.js`）+ `env.rig` 四轮独立路面输入 | 新增阶跃/扫频/脉冲/随机四个标准测试与**绝对量**指标（此前 K1 只有行为阈值）；解析锚实测 1.6% | `test_ride_bench.js` **17 项**进 CI；门禁 22→23；`test_dom` 352、`stage_boot` 48 |

**A4 的量化依据**（`web/test/mass_split_probe.cjs`，四预设）：

| 预设 | mTotal / mSprung | heave 实测 | 拆分前口径(mTotal) | 拆分后口径(mSprung) |
|---|---|---|---|---|
| formula | 235 / 183 | 5.14 Hz | 4.63（+11.0%） | 5.25（+2.0%） |
| gt3 | 1250 / 1064 | 2.23 Hz | 2.20（+1.7%） | 2.38（+6.1%） |
| gt3_sport | 1350 / 1164 | 1.77 Hz | 1.74（+1.8%） | 1.87（+5.5%） |
| baja | 230 / 156 | 3.31 Hz | 2.91（+13.7%） | 3.53（+6.3%） |

> 诚实披露：四预设中有两档（gt3/gt3_sport）的实测仍贴 mTotal 口径 —— 原因是
> 自由衰减里 heave 与 pitch 模态耦合（重车更明显），零交叉计数会被污染。
> **静载恒等式（残差 <1e-3 N）是决定性的**；精确模态辨识留给 ride 测试台的强制扫频（计划 Task 9）。

---

## 八、对外表述口径（写 README / 答辩 / 简历时照这个）

| 场景 | 可以写 | 不要写 |
|---|---|---|
| 项目定位 | "自研悬架分析工作台，双内核互为审计器" | "对标 OptimumK / ADAMS 精度" |
| 数值能力 | "几何求解残差 1e-13 mm；静载/能量/步长等不变量全过" | "仿真结果与实车一致" |
| 验证深度 | "内部不变量 + 跨实现局部对拍" | "经过充分验证" |
| 物理完整度 | "四内核、含真 15-DOF 通道；已知简化见 MODEL_SCOPE" | "全物理 15-DOF" |

---

## 九、已知缺口索引（与 `.worklog.md` §5 对应）

| 缺口 | 编号 | 影响 |
|---|---|---|
| 非簧载垂向 DOF | ~~P2 / P31~~ **已完成**（2026-11-19 S13 转正） | 轮跳模态、过路肩响应 —— 已建，但见 P34 |
| ~~纵向惯性力矩缺失~~ **已修并翻默认**（2026-11-19；2026-11-25 Phase 3 补几何反力） | P33（纵向/侧向）已关 | 俯仰含 `SumFx_tire·h_cg` 刚体转移，侧倾分解为 `mS·ay·hArm + mU·ay·(rTire−h_axis)`（Phase 3 补齐前后分级 `ReF`/`ReR` 轮径）；Phase 3 新增 `S.geomReaction` 注入 SVIC Anti-Dive/Anti-Squat 俯仰阻尼反力与 FVIC 对称 RC heave jacking 垂向反力（`geomReaction=false` 可退回纯刚体参考） |
| 轮跳模态过阻尼不可见 | P34 | S13 的簧下自由度实际不振铃（ζ≈1.6、21.4 Hz） |
| ~~行程限位未接线~~ **已接线**（2026-11-19 A4） | P36 已关 | `S.trMin/trMax` 现为 K1 行程限位真源（「几何极限 ∩ 缓冲块」交集）。**阻塞真相**：不是限位实现难，而是审计的 E 级工况用了 20 m/s——实测已超出模型稳定包线（车翻到 θ=1.4 rad，只是没 NaN，旧断言靠运气过）。降到 12 m/s 后接线即稳定，并补「必须保持直立」断言 |
| ~~`arb.t` / 空心杆表达缺失~~ **已闭合**（2026-11-23 Stage 3） | P37 已关 | 新增 `arb.wall` 空心壁厚（`J = π(d⁴ - di⁴)/32`），JS `arbRate`、Python `ArbSpec`/`arb_rate`、前端 UI 与载荷透传全链路闭合（`kc_parity` 差 `0.00`）；`arb.t` 为稳定杆连杆位置比（已接入 `arbGeom`） |
| ~~衬套 6-DOF 实为 3-DOF~~ **K&C 主链已补齐 6-DOF 力矩柔度**（2026-11-25 Phase 2） | P3/P4/P5 已关（K&C 层） | Python `BushingSpec` 新增 `kr_unit="deg"`（×180/π 转 `N·mm/rad`，修复 UI 57.3× 量纲失配）与可选 `coupled` 6×6 刚度；`solve_compliance`/`solve_compliance_full` 支持 6 维 `[fx,fy,fz,mx,my,mz]` 与 opt-in `rotational_compliance`（按三轴旋转刚度比例向衬套分配 `M_hub = M_cp + r_cp × F_cp`）；时序 K1 侧仍用 `deriveComplianceSteer()` 派生等效 `compSteerDegPerKN`（`P27`） |
| ~~compliance steer 未进时序~~ **已接线并扩展纵向/外倾柔度**（2026-11-25 Phase 3/4） | P27 已关 | `comp_steer` 改读轮胎局部侧向力 `Fy_t` 并统一前后柔顺转向符号（`-kCompSteer_F·Fy_t` 前轮增加不足转向、`+kCompSteer_R·Fy_t` 后轮）；Phase 4 进一步从衬套矩阵派生并注入制动纵向束角柔度（`longCompToeDegPerKN` ← `_FxPrev`，受 `S.longCompliance !== false` 门控）与侧向外倾柔度退化（`camberCompDegPerKN` ← `_FyPrev`，受 `S.camberCompliance !== false` 门控），均质直道保持零偏航 |
| ~~四内核轮胎口径不一致~~ **工作台已统一且支持前后分轴配方**（2026-11-25 Phase 3/4） | P18 部分关闭 | 经 `PERF.apply()` 激活分级包络时自动置 `S.tireMuFromParams=true`，统一 K1 与 K2/K3 轮胎 `μ=Fy0/FzNom` 口径；Phase 4 新增前后分轴独立配方（`TIRE_LAB` `userTireF`/`userTireR`、`resolveTireParams(axle)`、`solveQuasiStatic` 及两端 `front_tire`/`rear_tire`），裸 `10b` 仍保留 `tireMuFromParams === true` opt-in 基准锚。**仍欠**：`By·tanα` vs `By·α` 统一 |
| 2026-11-20 / 2026-11-25 | **车能力表（P29）+ 4 通道 ABS + 双轴差速/遥测进 AI** | 新增 `CAR_CAPABILITY` 实测能力包络与 4 通道 ABS；Phase 4 将 `diffF`/`diffR` 映射到 K3 `VehiclePlanar`、`25/27` 采集 `telemetrySummary`（ABS/US-OS/滑移率/悬空）进 `ANALYSIS_V2`/`prompt.md`，并以 `[0,1]` 归一化多目标优化耦合 `brk_f` 与 `best_chassis` 全字段 AI 闭环 | 持续优化实车标定与多圈自适应控制 |
| **翻默认**（2026-11-19） | pitch + roll 已翻默认；tireMu 仍 opt-in | 全开 `test_lap_15dof` **4/23**（车打转、侧偏 87°）；轮胎 +11% 抓地不足以抵消载荷转移失稳；根因＝驾驶员模型无载荷/抓地反馈。方正＝驾驶员模型升级后圈速 23/23。影响面（formula）：侧倾 −0.566→**−0.506°**（−10.6%）、峰值 ay 0.912→**0.860 g**（−5.7%）、T63 36→**52 ms**（+44%）、主频不变。**tireMu 仍 opt-in**：其 `gripScale` 已含轮胎标定，直接乘 μ 会双重计入（实测 2.344=1.875×1.25），需单独设计 μ 语义 |
| 台架三链路互不相连 | P9 | 台架数据无法互证 |
| **姿态量无绝对锚**（侧倾角/轮荷转移分布） | 本轮新增 | 物理改动在回归面上静默（ARB 统一致侧倾 −33~41%，24 项门禁零反应） |
| 外部基准为空 | P11 / L3 | 不能宣称与业界同量级（**按范围声明不做**） |
| 本车实测缺失 | L4 | 不能宣称复现本车（**按范围声明不做**） |