# VERIFICATION · 验证证据分级

> **这份文件回答一个问题：我们凭什么相信这些数字？**
>
> 项目里"测试通过"混合了四类完全不同的证据，可信度差一个量级。把它们混在一句
> "全绿"里，最危险的不是夸大，而是**读者无法判断某条结论能撑起什么决策**。
>
> 本文把证据分层，并逐条标注**当前状态**。更新规则：新增/移动验证手段时同步此表；
> 某项从"缺"变成"有"时，必须写清依据文件，不许只写"已完成"。

---

## 〇、范围声明（2026-11-19）

**本项目是内部研发工具，不做实车标定。** L3（外部基准）与 L4（实测相关性）登记为
**当前不追求**的层级，不是"待补的欠债"；真正必须守住的是 L0（回归）、L1（不变量）、
L2（跨实现）——它们决定"模型自己站不站得住"。

建模边界（缺什么、影响哪个指标、方向如何）见 **`MODEL_SCOPE.md`**；
任何对外表述按 `MODEL_SCOPE.md` §七 的口径写。

---

## 一、五个证据层级

| 层级 | 含义 | 能支撑什么 | 不能支撑什么 |
|---|---|---|---|
| **L0 · 回归锚** | 内部黄金值 / 特征化快照（同一实现的历史值） | "这次改动没有意外改变既有行为" | 正确性 |
| **L1 · 内部不变量** | 解析恒等式、守恒律、量纲/对称性、极限退化 | "模型满足这些物理约束" | 具体数值精度 |
| **L2 · 跨实现对拍** | 两份独立实现（JS ↔ Python）在同一输入下收敛 | "两套实现没有意外分叉" | 两套都错的情况 |
| **L3 · 外部基准** | 与第三方软件/公开基准数据对比 | "数值与业界实现量级一致" | 本车精度 |
| **L4 · 实测相关性** | 台架/车载实测数据标定与残差 | "模型能复现这台车" | 外推到其他车 |

**关键教训（已写入 INTENTIONAL_DIFFERENCES.md）**：L2 只能抓"漂移"，抓不到"共同错误"。
M5 的前后轴静载对调就是三内核一致地错 —— 双端对拍与镜像测试全部通过，只有 L1 的
`test_static_split_invariant` 能抓到。**层级之间不可互相替代。**

---

## 二、当前状态（2026-11-26 实测；当前门禁 54 项 / 45 套 node）

### L0 · 回归锚 —— 覆盖广

| 手段 | 位置 | 状态 |
|---|---|---|
| 特征化快照（PRO 基线数值） | `engine/tests/test_v3_api.py`、`test_v3_chassis.py` | ✅ 在位（**非**正确性证明，代码注释已写明） |
| 前端结构/接线断言 | `web/test/test_dom.js`（399 项） | ✅ 在位 |
| 舞台加载与帧循环 | `web/test/stage_boot_check.js`（84 项） | ✅ 在位 |
| Web Audio 合成音效引擎回归 | `web/test/test_sound_engine.js`（48 项，已进 CI） | ✅ 在位 |
| 八大车型平台与弹射起步回归 | `web/test/test_vehicle_classes.js`（74 项，已进 CI） | ✅ 在位 |

### L1 · 内部不变量 —— 项目最强的一层

| 手段 | 位置 | 状态 |
|---|---|---|
| 静态载荷分配不变量 | `engine/tests/test_static_split_invariant.py` | ✅ 在位（曾抓到三内核共同错误） |
| 镜像对称 | `test_mirror_symmetry.py` | ✅ 在位 |
| 设计位自洽（travel=0 精确返回设计 cam/toe） | `test_w4_consistency.py` | ✅ 在位 |
| 胎宽配平等价性（缺字段 ⇒ 逐位复现旧值） | `test_tire_width_balance.py` | ✅ 在位 |
| 惯量恒等式 / 能量单调（含簧下 KE/PE）/ 步长收敛 / 阿克曼 / ISO 路面空间延迟 / 静载守恒 / 簧载拆分 / 簧下承重 / 碰撞耗能 | `web/test/physics_audit.js`（**60 项 --ci / 62 项 full，已进 CI**） | ✅ 在位 |
| 垂向 ride 绝对量（阶跃 T63/超调、扫频共振、脉冲衰减、随机路面 RMS）+ 可重复性 + 单调性 + 解析锚 | `web/test/test_ride_bench.js`（**17 项，已进 CI**） | ✅ 在位（2026-11-19 Phase C） |
| 三层对比 + 受控赛道指标（定圆峰值 ay；对杠杆敏感 0.32%，圈速口径仅 0.017%） | `web/test/test_compare.js`（**27 项，已进 CI**） | ✅ 在位（2026-11-19 Phase D） |
| 侧倾/横向台 + **姿态量解析锚**（稳态侧倾角 vs K_roll 解析式，四预设误差 <0.02%） | `web/test/test_lat_bench.js`（**20 项，已进 CI**） | ✅ 在位（2026-11-19 线 A） |
| 四内核轮胎口径对拍（K1 vs K3 逐点；缺口 10/9，开启后小角 0.02%） | `web/test/test_tire_parity.js`（**7 项，已进 CI**，期望值由 Python 侧跑出） | ✅ 在位（2026-11-19 线 B4） |
| 柔度转向进时序（δ_c=k_c·Fy；T63 +17%、不足转向↑；opt-in） | `web/test/test_compliance_steer.js`（**12 项，已进 CI**） | ✅ 在位（2026-11-19 线 B2） |
| 纵向载荷转移锚（制动/加速 ΔFz vs `m·ax·h/wb`，实测 1.62%） | `web/test/test_load_transfer.js`（**20 项，已进 CI**） | ✅ 在位（2026-11-19 线 B1，`S.pitchInertia` opt-in） |
| 积分稳定性（dt 4ms→0.5ms 无 NaN、侧倾角收敛 <1%、kS ×8 / ARB ×16 有界、**行程限位接线守卫**） | `web/test/test_stability_audit.js`（**24 项，已进 CI**） | ✅ 在位（2026-11-19 线 A） |
| 数据资产内容 hash | `engine/tests/test_provenance.py` | ✅ 在位（P0-3） |
| K&C 样条开关零影响验证 | `engine/tests/test_transient.py` | ✅ 在位（P1 新增 3 项） |
| 求解结果契约（残差门限单一真源 / 非有限归一 / 收敛状态） | `engine/tests/test_solver_contract.py` | ✅ 在位（P1-2 新增 7 项） |
| 输入边界（设计位/载荷/半径/轮距/MF 形状参数） | `engine/tests/test_f45_validation.py` | ✅ 在位（P1-2 新增 7 项） |
| 第 3 元件 Heave/Roll 解耦 + 赛车 Aero Map（Smoothstep 失速 / Rake / CoP / 诱导阻力） | `web/test/test_phase1_heave_aero.js`（**19 项，已进 CI**）、`engine/tests/test_phase1_aero_heave.py`（**7 项**） | ✅ 在位（2026-11-24 Phase 1） |
| 6-DOF 衬套旋转单位/力矩柔度 + 后端多目标全局寻优 + 车型自适应 KPI & AI 闭环扩展 | `web/test/test_phase2_ai_eval_opt.js`（**36 项，已进 CI**）、`engine/tests/test_phase2_bushing_optimizer.py`（**5 项**） | ✅ 在位（2026-11-25 Phase 2） |
| 15-DOF 制动配比/柔顺转向坐标/SVIC+FVIC 几何反力/4 通道 ABS/μ 统一与前后独立差速 | `web/test/test_phase3_physics_fidelity.js`（**28 项，已进 CI**） | ✅ 在位（2026-11-25 Phase 3） |
| K3 双轴差速/遥测分布进 AI/耦合 `brk_f` 寻优/分轴胎配方/制动纵倾束角与侧向外倾柔度/分车型浏览器持久化与固化 | `web/test/test_phase4_telemetry_tire_comp.js`（**36 项，已进 CI**）、`engine/tests/test_phase4_opt_diff.py`（**3 项**） | ✅ 在位（2026-11-25 Phase 4） |
| 真实赛车手纵横向控制（模式机 / 能力包络前馈 / 晚重刹 / 循迹刹车 / 前轴滑移守卫 / 观察增益） | `web/test/test_racing_driver.js`（**16 项，已进 CI**） | ✅ 在位（2026-11-26；GT3 直道 WOT 100%、T14 刹车点 4552.6 m / 364.2 km/h、越界 0；包络跟踪 1.00×，159.7 s 包络 / 160.4 s 实际） |
| 车能力表语义与几何指纹（默认开 / `false` 回退 legacy / 硬点变化必重测） | `web/test/test_car_capability.js`（**19 项，已进 CI**） | ✅ 在位（2026-11-26 新增第 7 节与默认开断言） |

### L2 · 跨实现对拍 —— 三链路覆盖（TPHYS / K&C-Modal / K1↔K3 稳态）

| 手段 | 位置 | 状态 |
|---|---|---|
| TPHYS 闭包 JS ↔ Python transient | `web/test/tphys_parity.cjs`、`engine/tests/test_tphys_parity.py` | ✅ worst 0.35%（门限 5%） |
| 差速器双实现 | `engine/tests/test_differential.py` + `engine/data/diff_parity_cases.json` | ✅ 162 例 |
| **15-DOF 舞台内核 ↔ 引擎** | `web/test/k1_k3_steady_parity.cjs`（6 组匹配稳态工况 / 21 项断言） | ✅ **已建立**（直线/定圆/Aero Map 实测全绿，配合物理锚共证） |
| **K&C 扫掠 / ARB / 第 3 元件 / 模态 JS ↔ Python** | `web/test/kc_parity.cjs`、`engine/tests/test_kc_parity.py` | ✅ 4 预设双轴对拍（cam/toe/damper/mr < 1.5e-5，空心/实心 arb_rate < 1e-6，第 3 元件/modal_audit < 1e-4） |

> 对拍范围要说清：`tphys_parity` 校验 `09-track.js` TPHYS 闭包；`k1_k3_steady_parity` 在一致口径下校验 K1 15-DOF 与 K3 引擎的稳态响应。把“局部对拍”读成“实车级绝对精度”仍是错的（缺 L3/L4 外部标定）。

### L3 · 外部基准 —— 基本空缺

| 手段 | 位置 | 状态 |
|---|---|---|
| OptimumK 算例对比 | `engine/tests/benchmarks/test_optimumk_examples.py` | ⚠️ **显式 skip**：`OPTIMUMK_ROWS=[]`（源 PDF 未入库） |
| 轮胎台架（TTC）参数 | `engine/data/ttc/` | ✅ 有数据，但为 **lab-fit**（台架拟合），且带面→路面 μ 是 2/3 经验先验 |
| 减振器台架 | `engine/data/dampers/` | ✅ 实车台架实测，但上游标注 RAW and uncorrected，且自带已知缺陷 |
| 公开软件量级对照 | — | ❌ 无系统对比 |

**这是当前最大的证据缺口。** 现有"正确性"论证几乎全部来自内部自洽 + 内部对拍，
没有一条能独立证明"这个模型和现实世界/业界工具在同一个量级上"。

### L4 · 实测相关性 —— 有框架，缺数据

| 手段 | 位置 | 状态 |
|---|---|---|
| 轮胎参数辨识框架 | `engine/src/solver/tire_fit.py` + `web/js/14-tire-lab.js` | ✅ 可运行 |
| K&C 台架对拍框架 | `README` §6（CSV 叠画 + RMS 偏差） | ✅ 框架在位 |
| 衬套刚度标定接线 | `engine/src/components/bushing.py` + `web/js/06-ui-panels.js` | ✅ 接线在位 |
| **真实实测数据** | — | ❌ 本仓库无本车实测 K&C / 轮胎数据 |

---

## 三、按层级的"能宣称什么"

- ✅ 可以说：**"改动没有破坏既有行为"**（L0 覆盖广）
- ✅ 可以说：**"模型满足这些物理不变量"**（L1 最强，且已进 CI）
- ✅ 可以说：**"TPHYS、K&C/模态与 K1↔K3 稳态均已双端对拍一致"**（L2 已覆盖三条主链）
- ❌ 不能说：**"仿真结果与真实车辆一致"**（L3/L4 缺数据）
- ❌ 不能说：**"15-DOF 整车模型经过外部软件或实车标定"**（L3/L4 空缺）

---

## 四、下一步（按投入产出排序）

1. **把 OptimumK 算例补进仓库**（L3）：哪怕只录 2~3 个公开算例，也比"全空"强 —
   空基准最容易被误读成"通过"。
2. **建立实测数据入口**（L4）：K&C 台架 CSV 与轮胎 μ-κ 曲线的入库 schema +
   残差报告，优先于新增功能。
3. **对拍范围写进报告**：任何对外材料提到对拍误差时必须同时说明覆盖口径。

---

## 五、更新记录

| 日期 | 变更 |
|---|---|
| 2026-10-31 | 首版。`physics_audit.js` 57 项进 CI（`--ci` 跳过 2 项性能阈值）；CI 与本地清单收敛到 `tools/gates/check_all.py` 单一真源；数据资产内容 hash 锁定 |
| 2026-10-31 | P1-2：求解结果契约（`converged`/`status`/`message`/`degraded`）与输入边界校验落地；引擎 pytest 345 项（2026-11-20 复核：346 项 / 1 skip） |
| 2026-10-31 | P2：`11-stages.js` 拆出 `10b-vehicle-core.js`（物理/控制层 1374 行 vs 舞台层 5496 行）。**验证面未变**：18 套 node + 22 项门禁全绿；测试侧改为「内核+舞台」拼接读取，切片标记与模块清单同步 |
| 2026-11-20 | L1 结构完整性三项：轮胎包络（有效路面）/ 接触力链重排（dt 极差 7260%→2.0%）/ 联合滑移三内核统一并翻默认（对拍 0.35%）。门禁 36/36 |
| 2026-11-20 | 性能档位（轮胎 5 档 × 动力 5 档）+ 与轮胎/动力工坊双向融合；圈速 T5×P5 165.76 s vs 原默认 182.25 s（−9.0%）|
| 2026-11-21 | 主工作台 UI 翻新共 11 提交整体回退（川陀裁定「工作台混乱」）；基线回到 0b938e0 顶栏形态 |
| 2026-11-22 | Formula SAE 离线 Three.js WebGL 实体建模（vendor/three.min.js + 05b-car3d-webgl.js），四视口正交同步、无穿模单体壳 |
| 2026-11-23 | 四阶段收官：check_baselines 基线守卫、全车型 WebGL 与 3D 力学叠加、JS 与 Python 的 K&C 对拍（kc_parity.cjs）、硬点优化器 + 纵动力学台架；门禁 40/40（326 s）|
| 2026-11-23 | FSAE 动态赛场（75m 加速 / Fig-8 绕环 / FSG·FSC 单圈 + 组合计分）；一键全量分析（25-full-report.js，8 维报告，真浏览器实测 5.13 s）。无头集成测试因沙箱 setTimeout 惰性桩挂起（待修）|
| 2026-11-24 | 整体模块化重构：前端超长单文件拆分为 47 个单一职责模块（提取 `STAGE_SHARED` 公共舞台投影/同步库与 `_FsaeBasePath` 基类，分解 `VehicleDynamics15DOF.step`、`syncCarPose`、渲染器及工坊/报告弹窗 UI）；FSAE 新增绕桩与轮转自平衡修复 |
| 2026-11-24 | Phase 0 基线收敛：剥离多构型/多元件实验代码（专注双叉臂体系深化），封存旧前端入口（`dwb-pro-fullchassis.html` / `dwb-pro-allinone.html`）与实验性 CEM-MPC（`15-mpc.js`），全面统一至 `dwb-pro-v4.html` 单入口（门禁 44/44） |
| 2026-11-24 | Phase 1：全预设 `direct` 摇臂/MR 精确对齐（dMR `1.48e-5`）+ 摇臂连续分支跟踪；推/拉杆受约束第 3 元件 Heave/Roll 解耦（`direct` 硬禁止）；双端赛车 Aero Map（Smoothstep 失速 / Rake / CoP 压心迁移 / 诱导阻力）；新增 `test_phase1_heave_aero.js`（19）、`test_phase1_aero_heave.py`（7）与 L2 `k1_k3_steady_parity.cjs`（6 工况 21 项）；pytest **365 passed / 1 skipped**，门禁 **46/46** |
| 2026-11-25 | Phase 2：Python 6-DOF 衬套旋转刚度 `kr_unit` 单位对齐（消除 `deg`↔`rad` 57.3× 偏差）与 6 维 `[fx,fy,fz,mx,my,mz]` / `rotational_compliance` 力矩柔度闭合；新增 `/api/v3/chassis/optimize` 耦合多目标全局优化与帕累托前沿筛选；车型自适应 21-KPI 目标带 (`getEvalBenchmarks`)；AI 闭环扩展 `brake.*`/`heave3rd.*`/`aeroMap.*`/`differential.*` 与 `objectives` 目标反求；`test_full_report` 与 `CAR_CAPABILITY` 消除浏览器/无头约 10% 口径差；新增 `test_phase2_ai_eval_opt.js`（36）与 `test_phase2_bushing_optimizer.py`（5）；pytest **370 passed / 1 skipped**，门禁 **47/47** |
| 2026-11-25 | Phase 3：`S.brkF` 接入 15-DOF 并消除非激活舞台与 `bbias:58` 劫持；`comp_steer` 改读轮胎局部侧向力 `Fy_t` 并统一前后符号；SVIC Anti-Dive/Anti-Squat 与 FVIC 对称 RC 顶升（`geomReaction`）及前后分级 `ReF`/`ReR` 簧下侧倾臂接入 15-DOF；新增 4 通道独立电子 ABS（`gt3`/`gt3_sport` 启用，`LONG_BENCH` 旁路）；`PERF.apply()` 自动统一 `S.tireMuFromParams=true`；`16/25/27/28` 支持独立前后差速 `diffF`/`diffR`；新增 `test_phase3_physics_fidelity.js`（28）；pytest **370 passed / 1 skipped**，门禁 **48/48** |
| 2026-11-25 | Phase 4：K3 `VehiclePlanar` 映射 `PowertrainSpec diffF`/`diffR` 与 `drive_split_f`；`25/27` 采集 `telemetrySummary`（ABS/US-OS/滑移率/内轮抬起）、`compliance` 与 `tireAxles` 进 AI 闭环；`optimizer.py` 新增 `[0,1]` 归一化多目标 Powell 与 `brk_f` 耦合寻优并在 `28-ai-loop.js` 全字段转译 `best_chassis`；`14/10b/03/chassis.py` 支持前后独立轮胎配方；`03/04/10b` 新增制动纵倾束角（`longCompToeDegPerKN`）与侧向外倾柔度退化（`camberCompDegPerKN`）；`02/06c/08/25b/28` 打通按车型分轨存盘（`labsus-veh-pinned-v1.<veh>` 预设固化 + `labsus-active-draft-v1.<veh>`，切车再回不覆盖、显式 `{factory:true}` 还原出厂）；新增 `test_phase4_telemetry_tire_comp.js`（36）与 `test_phase4_opt_diff.py`（3）；pytest **373 passed / 1 skipped**，门禁 **49/49** |
| 2026-11-25 | FSAE 赛道与动态测试重构：`FSC_STD` 重设计为 28 弯 / 14 发卡 / 17 S 折返 / x=66 五桩绕桩高密度技术单圈（`~975 m`）；新增 `TECH_ESSES`（双绕桩+连续 S 弯，`~824 m`）与 `FSC_ENDURANCE`（Bus-Stop+双发卡+6 桩耐力环，`~1.21 km`）；新增 ISO 3888-2 双移线紧急避障（`FsaeDlcPath`）、渐缩半径弯中重刹螺旋（`FsaeTrailBrakePath`）、S1~S4 四扇区分段遥测与干燥/局部湿滑/机场起伏接缝路面工况；`test_fsae_arena.js` 扩展校验全通过 |
| 2026-11-25 | 六色涂装物理模式与魔鬼极限多人竞速赛场：新增 `02b-livery-modes.js` 使 6 色涂装映射至 6 套物理调教模式（均衡/狂暴攻弯/稳健耐力/高下压/长行程飞坡王/暗夜极速）；`05b`/`10b` 打通每车独立动力状态、分支 `_envelopeRoadZ` 透传与 360° 环道法向载荷；新增 `29-chaos-arena.js` 与 `29b-chaos-stage.js` 构建纯直道飞坡、`±11m` 左右分叉、`±10m 先分再升 +5.5m` 高低立交、垂直 `360°` 大回环、起点 `15s` 间隔单圈排位+公示+五红灯发车（可跳过随机）、头车禁氮/后车AI自主氮气及完赛自动弹窗+遥测对比图表；`test_chaos_and_livery.js` 37/37 PASS，`check_all.py`（50 项全门禁）全通 |
| 2026-11-25 | 全场景 Web Audio 实时物理合成音效系统与 7 通道调音台：新增 `30-sound-engine.js` (`LABSUS_AUDIO`)，以粉红噪声基底+双级低通消音器+主输出抗刺耳 EQ 精确合成内燃机（I2/I4/V8 发火阶次、节气门进排气共振、高转断油、换挡冲击、收油回火放炮）、纯电/混动平滑电机啸叫与动能回收变调、高辨识度轮胎侧偏/滑移尖叫（默认 135%）、湿地水花与脱轨碎石路噪、飞坡落地重击/触底刮擦/路肩振动、碰撞/撞桶、DRS/氮气尾流、多普勒伴车声浪与五红灯/发车/冲线音；新增 7 通道实时混音与调试台（独立开关/0–200%增益/`[S]`独奏/波形试听与电平表）；全 5 大舞台与顶栏接入一键静音（`M`）及混音入口；`test_sound_engine.js` **48/48** 全通 |
| 2026-11-25 | 八大差异化车型、动力工坊六套真构型涂装、多车 WebGL 修复与自定义阵容：`02-presets.js`/`16-powertrain.js` 新增 `formula_ev`/`lmp_hybrid`/`drift_v8`/`trophy_truck`（10 套动力预设）与 `02c-vehicle-classes.js` 5 种真物理起步弹射接入 `10b`（修复 `_stepPowertrainFrame` 在切换隔离 `S._ptSpec` 前误读手动箱红线的换挡滞留）及全舞台；`02b-livery-modes.js` 6 色涂装真实映射至动力工坊 6 套构型（`THS 功率分流`/`GT3 V8 RWD 6MT`/`P3 混动前驱`/`EV 双电机 AWD-TV`/`串联增程后驱`/`FSAE I4 RWD 5MT`）并严格体现燃油轻量化 vs 混动 vs 纯电高强高重物理差异；`05b`/`05d`/`02b` 新增 `ST.carBank` 多车缓存与完备 `.show` 掩码修复切车/混战隐身；`11-stages.js`/`29b` 新增「六车异构大乱斗 (`mixed`)」、「🎛️ 自定义参赛阵容 (`custom` + 六大动力工坊 GT3 混战模板)」及追尾视角鼠标拖拽 360° 旋转/滚轮缩放/双击复位；`test_vehicle_classes.js`、`test_chaos_and_livery.js` 与 `check_all.py` 全通 |
| 2026-11-26 | 真实赛车手驾驶模型（`UniversalAutoPilot` 326→586 行）：三模式机 / 能力包络前馈 / 扫描式制动规划 / G-G 摩擦圆 / β 反打 / 前轴滑移守卫 / TCS / 非 ABS 调制 / 观测增益与逐弯学习；能力缓存指纹纳入硬点几何、上赛剖面按配置变化自动重建；高速视距按真实制动距离放宽（中低速逐位不变）。新增 `test_racing_driver.js`（16），`test_car_capability.js` 扩至 19；门禁 **53/53（44 套 node）**，pytest **373 passed / 1 skipped**，test_dom **397**、stage_boot **83** |
| 2026-11-26 | **Phase A1 计算底座升级**：核心物理去全局化与原生 ESM + Web Workers 多核并行。新增不可变序列化 `VehicleSnapshot`（`compileVehicleSnapshot`）与实例化 `POWERTRAIN.create()`，清除 `10b` / `21` / `23` 等跨车全局状态/参考载荷/`S.pitchInertia` 泄漏；建立 `web/core/` 原生 ESM 计算内核与双环境 Worker Pool（浏览器 Module Worker + Node `worker_threads` 同源复跑），Chaos 6 车能力标定与 `FULL_REPORT` 四大台架多核并行。前端正式要求本地 HTTP 打开（附 `file://` 顶栏拦截提示）。新增 `test_snapshot_workers.js`，门禁升至 **54/54（45 套 node）** |
| 2026-11-26（发卡曲率） | 赛车线曲率估计修正：`10a-track-paths.js` 新增 `CircuitPath.chordCurvature = 2·sin(Δψ/2)/弦长`（圆上精确；旧 `Δψ/弦长` 在急弯系统性高估，解析自检最坏 +28.7% ⇒ v_max 偏低 11.9%），`|Δψ| > 2.4` 保守回退；中心线 ±4 / 赛车线 ±7 双处采用，`refCurvature` 急弯（|k|>0.02）改用 ±3 局部窗。`test_racingline.js` 新增 4 项解析自检（30→34），静态舵角权限改为前轴反推 CG + 40 帧收敛（平均 2.70→0.43°、最大 18.34→2.55°）；`test_dom` 393→397。回归：`test_lap_15dof` 23/23（159.7/160.4 s = 1.00×）、`test_fsae_arena` 74/74、`test_racing_driver` 16/16、`test_chaos_and_livery` 37/37、`test_car_capability` 19/19、`test_circuit_ui` 100%、`physics_audit --ci` 60/60 |
| 2026-11-26（Chaos 按车包络） | Chaos 方案 A：`CAR_CAPABILITY.measure/forPath` 支持显式 `S` 与 `quick` 口径、多配置 `_cacheMap` 缓存、`POWERTRAIN.spec` 测后恢复、cfgKey 纳入 `_ptSpec`；`ChaosTrackPath.forCar(S_cfg)` 共享几何 + 每车 v_max 剖面（`_vmaxFor`/`_roughScaleFor`，`sqrt(1000/mTotal)` 夹 [0.82,1.12] 折减粗糙带/飞坡）；`29b` spawn 用 `path.forCar(S_cfg)` 并记录 `car.path`。`test_chaos_and_livery` 37→**40**（共享几何/剖面差异/缓存 3 项）。quick vs full 实测：`ay0` ≤0.01%、`brk0` ≤0.87%、`acc0` 0%；首次开台 ~1.4–1.5 s/车（6 车 ≈8.7 s），二次 0 ms。回归：chaos 40/40、capability 19/19、lap 23/23（159.7/160.4 s=1.00×）、fsae 74/74、driver 16/16、dom 397、stage 83 |
