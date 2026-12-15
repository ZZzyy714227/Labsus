<div align="center">

# LABSUS

**全车底盘悬架工程分析工作台**
*Kinematics & Compliance · 3D WebGL 实车建模 · 硬点优化器 · 15-DOF 瞬态仿真*

<p>
  <b>简体中文</b> · <a href="README.en.md">English</a>
</p>

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-2563eb.svg?style=flat-square" alt="MIT License" /></a>
  <a href="https://www.python.org/"><img src="https://img.shields.io/badge/Python-3.11%2B-059669.svg?style=flat-square" alt="Python 3.11+" /></a>
  <a href="https://fastapi.tiangolo.com/"><img src="https://img.shields.io/badge/FastAPI-v3%20API-0d9488.svg?style=flat-square" alt="FastAPI v3" /></a>
  <img src="https://img.shields.io/badge/pytest-373%20passed-16a34a.svg?style=flat-square" alt="pytest 373 passed" />
  <img src="https://img.shields.io/badge/Frontend-Zero--Build%20WebGL-ea580c.svg?style=flat-square" alt="Zero-Build WebGL" />
</p>

面向场地与越野赛车（**Formula、FIA GT3 与 Baja**）的轻量级底盘悬架工程分析与动态仿真平台。<br/>
纯原生零构建前端与 Python 数值引擎双核驱动，从 3D 硬点运动学、K&C 柔度分析到 15-DOF 整车动力学与赛道仿真一站闭环。

<br/>

<img src="LABSUS/assets/labsus_v4_formula_light.png" alt="LABSUS V4 Workbench — Formula SAE" width="100%" />

</div>

> **工程边界**：架构分层参考 OptimumKinematics 与 ADAMS/Car，专注模型内部自洽与设计灵敏度，**不宣称实车标定精度**。所有模型自由度、已知局限与验证证据分级公开登记于 [`LABSUS/MODEL_SCOPE.md`](LABSUS/MODEL_SCOPE.md)、[`LABSUS/VERIFICATION.md`](LABSUS/VERIFICATION.md) 与 [`LABSUS/INTENTIONAL_DIFFERENCES.md`](LABSUS/INTENTIONAL_DIFFERENCES.md)。工程源码均位于 [`LABSUS/`](LABSUS/) 子目录。

---

## 界面一览

<table>
  <tr>
    <td width="50%">
      <img src="LABSUS/assets/labsus_v4_baja_offroad.png" alt="Baja SAE 3D Force Overlay" />
      <br/><sub><b>Baja SAE · 3D 力学叠加与半透模式</b> — 管笼护板、直连大行程减振柱、二力杆拉压着色与胎印摩擦圆。</sub>
    </td>
    <td width="50%">
      <img src="LABSUS/assets/labsus_v4_gt3_dark.png" alt="FIA GT3 Dark Theme" />
      <br/><sub><b>FIA GT3 · 深色驾驶舱主题</b> — 连续多材质轿跑外壳、空心 ARB 与实时 US Gradient / TLLTD 操稳诊断。</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2">
      <img src="LABSUS/assets/labsus_circuit_sim.png" alt="Shanghai International Circuit 15-DOF Stage" />
      <br/><sub><b>上海国际赛车场 (SIC 5.45 km) · 15-DOF 瞬态赛道舞台</b> — Pacejka 复合滑移轮胎、自动驾驶循迹与实时遥测 HUD。</sub>
    </td>
  </tr>
</table>

---

## 核心能力

| 模块 | 核心特性 |
| :--- | :--- |
| **全车型 3D WebGL 与力学叠加** | 离线 Three.js r147 渲染覆盖 Formula / Baja / GT3 / GT3 Sport 四预设；实体/半透/线框与 6 涂装切换；四视口正交精准同步，支持 3D 侧倾中心 (`ic`)、二力杆静力拉压着色与接触印迹摩擦圆 (`force`) 实时叠加。 |
| **运动学、K&C 与正向优化** | 闭式几何投影（残差 $10^{-13}\,\text{mm}$）与前 Anti-Dive / 后 IRS Anti-Squat 分离；空心 ARB (`arb.wall`)、推/拉杆受约束 **第 3 元件 Heave/Roll 解耦**、四角模态翘曲审计及 **6-DOF 衬套力矩柔度**（`kr_unit="deg"`、三维旋转刚度分配）；内置前端 **硬点运动学优化器** 与 Python 后端 **`[0,1]` 归一化多目标全局优化器**（`/api/v3/chassis/optimize` 耦合 `k_s`/`arb_d`/`third_k`/`brk_f` 与帕累托前沿筛选）。 |
| **操稳、台架与 15-DOF 舞台** | 准静态三路径 TLLTD 与 $\delta\text{-}a_y$ 扫掠；4-Post 台架（虚功垂向平衡 + ISO 8608 路面谱 + 四象限表阻尼）；Ride / Lateral / **Longitudinal（75 m 加速与 Brake-Bias 抱死扫掠）** 三维标准台架；SIC 赛道、定圆与爬坡飞坡 15-DOF 瞬态舞台（含 **Rake / Smoothstep 失速 / CoP 压心迁移 Aero Map**、SVIC/FVIC 几何反力、**制动纵倾束角与侧向外倾柔度**、GT3 4 通道 ABS、**分轴前后轮胎配方**与 K3 映射独立 `diffF`/`diffR`）。 |
| **双核架构与实测标定闭环** | 零构建浏览器内核 + 可选 FastAPI 数值后端（`:8001`）；提供 **前后分轴轮胎 Pacejka 辨识（Tire Fit）**、K&C 台架 CSV 叠画对比、衬套标定覆盖、**车型自适应 21 项 KPI 评价目标带**、**15-DOF 瞬态遥测分布（ABS/US-OS/滑移率）与 `best_chassis` 全字段 AI 闭环**，以及参数搜索与 KPI 手册速查浮窗 `[?]`。 |

---

## 快速开始

> **运行前提**：前端使用原生 ES Modules (`<script type="module">`) 与多核 Web Workers，**请通过本地 HTTP 服务打开**（不支持直接 `file://` 双击打开）。

**命令行一键本地 HTTP（零依赖）**

```bash
python -m http.server 8000 --directory LABSUS/web
# 打开 http://127.0.0.1:8000/dwb-pro-v4.html
```

**Windows 一键启动（前端 + FastAPI 引擎）**

双击 `LABSUS/start.bat`，自动拉起 `:8001` Python 数值引擎与无缓存前端服务。

**手动启动 Python FastAPI 后端（可选增强）**

```bash
pip install -r LABSUS/requirements.txt
python LABSUS/engine/server.py   # API 文档：http://127.0.0.1:8001/docs
```

---

## 验证与门禁

所有测试均在 `LABSUS/` 目录下执行，前端回归采用零 npm 的 Node `vm` 沙箱，并包含 JS ↔ Python 双链路跨语言对拍：

```bash
cd LABSUS

# 一键运行全量门禁（退出码非零即失败）
python tools/gates/check_all.py           # 54 项：ruff / pytest / 45 套 node / 三对拍 / 溯源 / 文档 / 基线
python tools/gates/check_all.py --quick   # 5 项秒级检查（ruff / 角色审计 / 溯源 / 文档 / 基线）

# 独立验证入口
pytest engine/tests -q                 # 373 passed / 1 skipped（skip = OptimumK 未录入，显式）
ruff check engine                      # All checks passed
node web/test/test_dom.js              # 399 断言：薄壳结构 / 双端同构 / 回归守卫
node web/test/stage_boot_check.js      # 84 断言：模块序 / TDZ / 三舞台 20 帧
node web/test/tphys_parity.cjs         # JS TPHYS ↔ Python transient 对拍（实测 worst 0.35%）
node web/test/kc_parity.cjs            # 4 预设双轴 K&C / ARB / 第3元件 / Modal 对拍（< 1e-4）
node web/test/k1_k3_steady_parity.cjs  # K1 15-DOF ↔ K3 Python transient 六工况稳态对拍
node web/test/physics_audit.js         # 物理审计（60 项，进 CI 回归）
```

<details>
<summary><b>展开查看完整工程目录结构</b></summary>

```text
LABSUS/                           # 工程代码根
├── assets/                       # 界面预览截图与工程资源
├── web/                          # 原生 Web 前端
│   ├── index.html                # 自动重定向引导页
│   ├── dwb-pro-v4.html           # V4 主工作台唯一入口
│   ├── css/
│   │   ├── fullchassis.css       # 核心组件与仪器台样式
│   │   └── v4.css                # V4 布局编排与双主题令牌
│   ├── vendor/
│   │   └── three.min.js          # Three.js r147 离线 WebGL 渲染内核
│   ├── core/                     # 原生 ES Module + Web Workers 多核计算底座（VehicleSnapshot 与 Worker Pool）
│   ├── js/                       # 按文件名序加载的核心域模块（共 53 模块，单一职责拆分）
│   │   ├── 01-core.js            # 数学库 / 状态管理 / 矩阵运算
│   │   ├── 01b-param-schema.js   # 单一真源参数注册表 (UI/AI/Diff/后端边界驱动)
│   │   ├── 02-presets.js         # 八大车型预设 (FSAE / Formula-E EV / LMP1-H / GT3 / Drift V8 / Baja / Trophy Truck)
│   │   ├── 02b-livery-modes.js   # 六色涂装调教映射与 6 车异构大乱斗配置构建
│   │   ├── 02c-vehicle-classes.js# 五种起步弹射模式 / 八大车型动力单元与悬架差异注册表
│   │   ├── 03-mechanism.js       # 闭式几何投影、K&C 扫掠、静力与模态审计
│   │   ├── 04-dynamics.js        # 准静态载荷转移与 4-Post 台架动力学
│   │   ├── 05-scene3d.js         # 3D 骨架与机械零件场景图构建
│   │   ├── 05a-viewport2d.js     # 四视口 2D/3D 正交 Canvas 渲染、网格与 HUD
│   │   ├── 05b-car3d-webgl.js    # Three.js WebGL 实体挂载、姿态同步与力学叠层
│   │   ├── 05c-car3d-geom.js     # 参数化放样截面、轮胎与弹簧网格几何生成
│   │   ├── 05d-car3d-vehicles.js # Formula / Baja / GT3 整车 3D 实体建模
│   │   ├── 06-ui-panels.js       # 主侧栏硬点/参数控件、KPI 展示与手册浮窗
│   │   ├── 06b-engine-client.js  # Python 计算引擎 REST 客户端（K&C / 6-DOF 衬套 / 后端全局优化 / 轮胎标定）
│   │   ├── 06c-analysis-panels.js# 灵敏度矩阵、方案库对比与二次寻优面板
│   │   ├── 07-plots.js           # 运动学与特性曲线图
│   │   ├── 08-interact.js        # 持久化与视图拖拽交互
│   │   ├── 09-track.js           # TPHYS 物理闭包与赛道数据解析
│   │   ├── 09b-track-stage.js    # 历史赛道回放舞台、控制器与 HUD 面板
│   │   ├── 10-eval.js            # 车型自适应 21 项综合评价指标与打分模型
│   │   ├── 10a-track-paths.js    # TrackPath / CirclePath / StraightPath / CircuitPath 与赛车线规划
│   │   ├── 10b-vehicle-core.js   # 15-DOF 车辆物理内核与自适应自动驾驶
│   │   ├── 11-stages.js          # 上海赛道生成、错误上屏与 STAGE_SHARED 舞台公共库
│   │   ├── 11b-slope-render.js   # 试验场三维路面（波浪/坡道/桩桶）渲染器
│   │   ├── 11b-stage-slope.js    # 试验场（坡道/飞坡/麋鹿/波浪）舞台状态与物理循环
│   │   ├── 11c-stage-skidpad.js  # 定圆侧偏舞台与实时姿态 HUD
│   │   ├── 11d-circuit-scenery.js# 赛道日落/夜景光照与地标看台建筑
│   │   ├── 11e-circuit-render.js # 赛道连续沥青/路肩渲染器与小地图
│   │   ├── 11f-stage-circuit.js  # 上海国际赛车场舞台控制器、圈速与遥测仪表
│   │   ├── 11g-stage-telemetry.js# MoTeC i2 Pro 多通道遥测波形回放与 CSV 导出
│   │   ├── 11h-stage-bootstrap.js# 舞台入口事件挂载与全局初始化引导
│   │   ├── 12-v4-arrange.js      # V4 布局、参数搜索与结论卡
│   │   ├── 14-tire-lab.js        # 轮胎实验室 (Magic Formula 拟合)
│   │   ├── 16-powertrain.js      # 七架构动力总成内核、差速器与内置预设
│   │   ├── 16b-powertrain-ui.js  # 动力工坊交互弹窗、曲线拖拽与自定义持久化
│   │   ├── 16c-perf-tiers.js     # 轮胎 5×动力 5 性能档位表与顶栏联动浮层
│   │   ├── 17-damper4q.js        # 四象限非线表阻尼（保形样条 + 挡位）
│   │   ├── 18-ride-bench.js      # 垂向 Ride 动力学测试台
│   │   ├── 19-compare.js         # A/B 三层对比与方案库对比
│   │   ├── 20-lat-bench.js       # 横向与侧倾动力学测试台
│   │   ├── 21-car-capability.js  # 车能力包络表（加减速/过弯极限）
│   │   ├── 22-optimizer.js       # 正向硬点运动学优化器（多尺度有界寻优）
│   │   ├── 23-long-bench.js      # 纵向加减速与制动台架（Brake-Bias / 纵倾）
│   │   ├── 24-fsae-arena.js      # FSAE 赛道几何与计分（加速/八字/绕桩/ISO双移线/弯中重刹/5条单圈+湿滑起伏路面）
│   │   ├── 24b-fsae-stage.js     # FSAE 动态赛场 15-DOF 仿真编排、3D 渲染与四扇区竞赛 HUD
│   │   ├── 25-full-report.js     # 一键全量分析数据采集与 Markdown/洞察引擎
│   │   ├── 25b-report-modal.js   # 全量分析报告弹窗 UI 与 AI 调参闭环工作台
│   │   ├── 26-report-charts.js   # 报告图表层（chart spec → canvas → PNG，数据与绘图分离）
│   │   ├── 27-report-package.js  # 标准交付层（自包含 HTML / ANALYSIS_V2 JSON / AI 提示词三件套）
│   │   ├── 28-ai-loop.js         # AI 回灌闭环（PROPOSAL_V1 校验/白名单/边界 → diff → 原子应用 → 复跑对比/回滚）
│   │   ├── 29-chaos-arena.js     # 魔鬼极限多人竞速赛道（9.4m宽道 / 直道3D飞坡 / 左右·高低立交分叉 / 垂直360°大回环）
│   │   ├── 29b-chaos-stage.js    # 排位赛+五灯发车 / P1禁氮+后车AI氮气 / 6车WebGL混战与赛后遥测对比图表
│   │   └── 30-sound-engine.js    # Web Audio 物理合成音效引擎（ICE咆哮/EV嘶吼/轮胎尖叫/飞坡落地/碰撞/五灯）
│   └── test/                     # 前端 45 套回归 + physics_audit + 三对拍
├── engine/                       # Python FastAPI 数值计算引擎
│   ├── server.py                 # FastAPI 入口服务 (:8001)
│   ├── src/                      # 求解器源码 (K&C / 衬套 / 全局优化 / Pacejka / 瞬态)
│   ├── data/                     # 外部数据资产（sha256 锁定）
│   └── tests/                    # pytest 单元测试套件 (373 passed / 1 skipped)
├── handbook/                     # 悬架工程设计参考手册
├── tools/gates/                  # 统一门禁运行器 (check_all.py / check_baselines.py)
├── scripts/                      # 文档同步与开发运维脚本
├── MODEL_SCOPE.md                # 四内核自由度与建模边界登记
├── VERIFICATION.md               # L0–L4 验证证据分级清单
└── INTENTIONAL_DIFFERENCES.md    # 双端架构故意差异登记
```

</details>

---

## 开源许可

本项目基于 [MIT License](LICENSE) 开源发布，欢迎 Issue 与 Pull Request。
