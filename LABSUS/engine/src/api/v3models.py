"""/api/v3 请求/响应模型（S2 服务层）。

命名约定：请求中的硬点一律使用前端 `dwb-pro-fullchassis.html` 的 DWB 命名
（LCA_F / LCA_R / LBJ / UCA_F / UCA_R / UBJ / WC / TRO / RACK /
STRUT_OUT / RCK_AX_A / RCK_AX_B / STRUT_IN / RCK_DMP / DMP_BODY），
由 v3service 在内部映射为引擎机构点（CH*/UP*/FL1/RK_*）。

坐标系（与前端一致）：X = 外侧（右轮 +X）/ Y = 向前 / Z = 向上。
"""
from __future__ import annotations

import math
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

# ── 前端 DWB 硬点键（同 HP_META） ────────────────────────────────────
DWB_KEYS = frozenset({
    "LCA_F", "LCA_R", "LBJ", "UCA_F", "UCA_R", "UBJ", "WC", "TRO",
    "RACK", "STRUT_OUT", "RCK_AX_A", "RCK_AX_B", "STRUT_IN",
    "RCK_DMP", "DMP_BODY",
})


def _check_points_values(points: dict) -> None:
    """F-45（2026-08-30）：硬点值兜底校验 —— 3 分量 + 全部有限。

    pydantic 默认 allow_inf_nan=True，NaN/Inf 硬点可直达求解器（引擎天然
    免疫 NaN 但会报 SOLVER_FAILED；前端 F-01/F-02 防线已补）。这里在
    服务边界统一拒绝非法几何，同时避免超长列表（长度 != 3 直接拒绝）。
    """
    for k, v in points.items():
        if not isinstance(v, (list, tuple)) or len(v) != 3:
            raise ValueError(f"hardpoint {k!r} must be a length-3 list, got {v!r}")
        if not all(math.isfinite(float(c)) for c in v):
            raise ValueError(f"hardpoint {k!r} contains non-finite value: {v!r}")

# 衬套可挂节点：引擎摇臂模型为单枢轴（RCK_AX_A->RK_PIVOT），RCK_AX_B
# 未建模（OpenItem：精确轴方向），挂它的衬套无法解析 -> 明确拒绝。
BUSHING_NODES = frozenset(DWB_KEYS - {"RCK_AX_B"})


class BushingSpec(BaseModel):
    """衬套定义（S2 + Phase 2 6-DOF 完善）：挂在某个前端命名节点上的 6DOF 衬套。

    kR 单位由 `kr_unit` 显式声明（缺省 `"rad"` 为 N·mm/rad，向后兼容；
    前端标定台架输入为 N·mm/° 时传 `"deg"`，由服务层精确换算 ×180/π）。
    """
    name: str
    node: str                                # 前端 DWB 命名节点（如 "LCA_F"）
    kT: list[float] = Field(default_factory=lambda: [500.0] * 3)
    kR: list[float] = Field(default_factory=lambda: [8e4] * 3)
    kr_unit: Literal["rad", "deg"] = "rad"
    preload: list[float] = Field(default_factory=lambda: [0.0] * 6)
    coupled: list[list[float]] | None = None

    @model_validator(mode="after")
    def _check(self):
        if self.node not in BUSHING_NODES:
            raise ValueError(f"unsupported bushing node {self.node!r} "
                             f"(engine rocker is single-pivot RCK_AX_A->RK_PIVOT; "
                             f"supported: {sorted(BUSHING_NODES)})")
        if len(self.kT) != 3 or len(self.kR) != 3 or len(self.preload) != 6:
            raise ValueError("kT/kR must be length 3, preload length 6")
        if not all(math.isfinite(float(v)) for v in (*self.kT, *self.kR, *self.preload)):
            raise ValueError("kT/kR/preload must be finite")
        if self.coupled is not None:
            if len(self.coupled) != 6 or any(len(row) != 6 for row in self.coupled):
                raise ValueError("coupled must be 6x6 matrix")
            if not all(math.isfinite(float(v)) for row in self.coupled for v in row):
                raise ValueError("coupled matrix values must be finite")
        return self


class SweepSpec(BaseModel):
    """扫掠范围（mm 或 N，随工况语义变化）。"""
    min: float = -50.0
    max: float = 50.0
    n: int = Field(default=21, ge=3, le=201)

    @model_validator(mode="after")
    def _check_range(self):
        # F-45（2026-08-30）：min/max 有限性 + 方向校验（允许 min==max 的单点
        # 扫掠——test_bump_no_bushing_matches_pose_consistency 即用 7..7；仅
        # 拒绝 min>max 的反向扫掠）
        if not (math.isfinite(self.min) and math.isfinite(self.max)):
            raise ValueError(f"sweep min/max must be finite: {self.min}/{self.max}")
        if self.min > self.max:
            raise ValueError(f"sweep requires min <= max, got min={self.min} max={self.max}")
        return self


class DesignSpec(BaseModel):
    """设计位轮轴参数（前端 PRESETS cam0/toe0；决定 camber/toe 的绝对基准）。

    P1-2（2026-10-31）：补有限性与物理范围校验。此前只靠 pydantic 的 float 类型，
    NaN/Inf 可直达角度基准 —— 会让"设计位自洽锚"（travel=0 精确返回设计 cam/toe）
    在无任何报错的情况下失效。
    """
    camber_deg: float = -1.2
    toe_deg: float = 0.05

    @model_validator(mode="after")
    def _check(self):
        for name, v in (("camber_deg", self.camber_deg), ("toe_deg", self.toe_deg)):
            if not math.isfinite(v):
                raise ValueError(f"design.{name} must be finite, got {v!r}")
            if abs(v) > 90.0:
                raise ValueError(f"design.{name} |{v}| > 90° 不像真实设计位，拒绝")
        return self


class CaseLoad(BaseModel):
    """接地点准静态载荷（N / N·mm，全局坐标）。

    P1-2：六分量全部要求有限。此前 NaN 载荷会穿过准静态解算，最终表现为
    "某轮 Fz 是 nan" 这种远离源头的症状，定位成本高。
    """
    fx: float = 0.0
    fy: float = 0.0
    fz: float = 3000.0
    mx: float = 0.0
    my: float = 0.0
    mz: float = 0.0

    @model_validator(mode="after")
    def _check(self):
        for name in ("fx", "fy", "fz", "mx", "my", "mz"):
            v = getattr(self, name)
            if not math.isfinite(v):
                raise ValueError(f"case.{name} must be finite, got {v!r}")
        return self


class KandcRequest(BaseModel):
    """K&C 工况请求（bump / roll / steer / compliance 共用）。"""
    points: dict[str, list[float]] | None = None   # 缺省 → PRO 基线
    arch: str = "pushrod"                          # pushrod | pullrod（记录用，机构同构）
    bushings: list[BushingSpec] = Field(default_factory=list)
    sweep: SweepSpec = Field(default_factory=SweepSpec)
    case: CaseLoad = Field(default_factory=CaseLoad)
    design: DesignSpec = Field(default_factory=DesignSpec)
    compliance_axis: str = "fy"                    # compliance 工况扫掠力轴：fx|fy|mz
    rotational_compliance: bool = False            # Phase 2: True 时向 6-DOF 衬套注入接地点等效外力矩
    # P1-2：轮胎半径与轮距是接地点/侧倾刚度的**除数量纲**，<=0 会让结果静默失真
    # （接地点偏移反向、roll 工况轮距参与分母）。要求有限且严格为正。
    tire_radius: float = Field(default=325.0, gt=0)   # 接地点计算
    track_width: float = Field(default=1580.0, gt=0)  # roll 工况两侧轮距（mm）

    @model_validator(mode="after")
    def _check(self):
        if self.points is not None:
            bad = set(self.points) - DWB_KEYS
            if bad:
                raise ValueError(f"unknown hardpoint keys: {sorted(bad)}")
            missing = DWB_KEYS - set(self.points)
            if missing:
                raise ValueError(f"missing hardpoint keys: {sorted(missing)}")
            _check_points_values(self.points)   # F-45：3 分量 + 有限性
        if self.compliance_axis not in ("fx", "fy", "mz"):
            raise ValueError("compliance_axis must be fx|fy|mz")
        if not (math.isfinite(self.tire_radius) and math.isfinite(self.track_width)):
            raise ValueError("tire_radius / track_width must be finite")
        return self


class KandcResponse(BaseModel):
    """K&C 工况响应：曲线 + 增益表 + 可信度状态。"""
    case: str                                    # bump | roll | steer | compliance
    status: str                                  # VALID | APPROXIMATE | SOLVER_FAILED | ...
    ms: float = 0.0
    curves: dict[str, list] = Field(default_factory=dict)
    gains: dict[str, float] = Field(default_factory=dict)
    bushing_deltas: dict[str, list] | None = None
    warnings: list[str] = Field(default_factory=list)


class PoseRequest(BaseModel):
    """单点机制求解请求。"""
    points: dict[str, list[float]] | None = None
    arch: str = "pushrod"
    travel: float = 0.0
    rack: float = 0.0
    # P1-2：有限性 + 正值校验（理由同 KandcRequest）
    tire_radius: float = Field(default=325.0, gt=0)
    design: DesignSpec = Field(default_factory=DesignSpec)

    @model_validator(mode="after")
    def _check(self):
        for name, v in (("travel", self.travel), ("rack", self.rack)):
            if not math.isfinite(v):
                raise ValueError(f"{name} must be finite, got {v!r}")
        if not math.isfinite(self.tire_radius):
            raise ValueError("tire_radius must be finite")
        if self.points is not None:
            bad = set(self.points) - DWB_KEYS
            if bad:
                raise ValueError(f"unknown hardpoint keys: {sorted(bad)}")
            missing = DWB_KEYS - set(self.points)
            if missing:
                raise ValueError(f"missing hardpoint keys: {sorted(missing)}")
            _check_points_values(self.points)   # F-45：3 分量 + 有限性
        return self


class PoseResponse(BaseModel):
    """单点求解响应：姿态 + 定位角。"""
    status: str
    ms: float = 0.0
    residual_mm: float = 0.0
    travel: float = 0.0
    rack: float = 0.0
    pose: dict[str, list[float]] = Field(default_factory=dict)   # {引擎点: [x,y,z]}
    metrics: dict[str, float] = Field(default_factory=dict)      # cam/toe/kpi/cast/scrub/trail/...
    rocker: dict | None = None
    warnings: list[str] = Field(default_factory=list)


# ── 整车分析（S2-5：四角装配 + 准静态载荷转移，镜像单文件版 solveQuasiStatic） ──

class ArbSpec(BaseModel):
    """横向稳定杆（每轴）。d<=0.5 视为拆除。wall=0 为实心杆，>0 为空心壁厚 mm。"""
    d: float = 18.0              # 外径 mm
    t: float = 0.55              # 连杆位置比（LCA_F→LBJ 插值）
    dy: float = 50.0             # 纵向偏置 mm
    dz: float = 120.0            # 高度偏置 mm
    G: float = 79000.0           # 剪切模量 MPa
    wall: float = 0.0            # 空心管壁厚 mm（0 = 实心）


class ThirdElementSpec(BaseModel):
    """强约束中央第 3 垂向/抗俯仰元件（仅适用于摇臂推/拉杆双叉臂）。"""
    enabled: bool = False
    k_heave_n_mm: float = Field(default=120.0, ge=0.0)
    c_bump_ns_mm: float = Field(default=6.0, ge=0.0)
    c_reb_ns_mm: float = Field(default=8.0, ge=0.0)
    mr: float = Field(default=0.85, gt=0.0, le=3.0)
    gap_mm: float = Field(default=0.0, ge=0.0)


class KwCurve(BaseModel):
    """轮端刚度-行程特性（quasi 侧倾耦合迭代用）。

    travel mm / kw N/mm；由前端随 payload 下发（前端扫掠 kw=kS·mr(tr)²）。
    P2（2026-08-22）：STRUT_OUT OpenItem 关闭（rocker 真实三维轴 RCK_AX_A→B +
    strut_attach 按 arch 对齐前端），引擎已可用 mr_at_zero 权威推导 MR 与
    常数 kw；kw_curve 通道保留为**可选细化**（真实 mr(tr)² 曲率），缺省
    回退常数 kS·(engine_mr)²，不再依赖前端曲线才能工作。
    """
    travel: list[float]
    kw: list[float]

    @model_validator(mode="after")
    def _check(self):
        if len(self.travel) != len(self.kw) or len(self.travel) < 2:
            raise ValueError("kw_curve travel/kw must be equal length >= 2")
        if any(k <= 0 for k in self.kw):
            raise ValueError("kw_curve values must be > 0 (N/mm)")
        return self


class AxleSpec(BaseModel):
    """单轴（右轮）定义；左轮由镜像生成。

    arch（P2，2026-08-22 起为功能参数）：pushrod → STRUT_OUT 挂下臂（前端
    FRONT strutOutAttach:"lca"）；pullrod → 挂上臂（REAR:"uca"）；其余 → knuckle
    （up4 固定转向节，历史行为）。
    """
    points: dict[str, list[float]]          # 15 键 DWB 命名
    arch: str = "pushrod"                   # pushrod|pullrod（→ strut 附着拓扑）
    camber_deg: float = -1.2
    toe_deg: float = 0.05
    # M11（2026-09-20）· P12：悬架外倾增益（°外倾变化 / 25mm 轮跳，生产方向负号）。
    # 侧倾 → 轮跳差 → 外倾差 → 外倾推力差 = 真车上 ARB 影响平衡的主杠杆。
    # 缺省 0 ⇒ 耦合项恒 0、历史行为逐位不变（直接调 API 的调用方不受影响）；
    # 前端把自身扫掠得到的 cg（sampleSweep(sw,tr,"cg")）随 payload 下发。
    camber_gain_deg_per_25mm: float = 0.0
    tire_radius: float = 325.0
    spring_rate: float = 110.0              # kS N/mm
    spring_mass_kg: float = 330.0           # 本轴簧载质量（CG 分配用）
    unsprung_kg: float = 38.0               # mU 单侧
    motion_ratio: float | None = None       # 缺省 → 引擎 mr_at_zero 数值推导
    kw_curve: KwCurve | None = None         # 缺省 → 常数 kw = kS·mr²（见 KwCurve）
    tire_width: float | None = None         # M5 胎宽 mm：参与前后轴侧偏刚度配平（见下）
    tire_rim_w: float | None = None         # G29 轮胎工坊：轮毂宽度 mm（可选，缺省不参与计算）
    tire_et: float | None = None            # G29 轮胎工坊：偏距 mm（可选）
    arb: ArbSpec = Field(default_factory=ArbSpec)
    third_element: ThirdElementSpec | None = None

    @model_validator(mode="after")
    def _check_third_element(self):
        if self.third_element is not None and self.third_element.enabled and self.arch == "direct":
            raise ValueError(
                "third_element (central 3rd heave) is only supported on "
                "pushrod/pullrod rocker architectures, not 'direct'"
            )
        return self

    def tire_width_scale(self, other: "AxleSpec | None") -> float:
        """M5（2026-09-20）：按胎宽配平侧偏刚度因子的轴系数 k = W_axle / mean(W_f, W_r)。

        物理依据：侧偏刚度随胎宽（接触斑尺度）近似线性增长，而峰值摩擦 μ·Fz
        对同配方/同胎压基本与胎宽无关 ⇒ 只放大刚度因子（MF 的 B），**不动峰值 D**。
        这样 G24 的轮胎量级标定（μ=1.50 / 峰值侧偏角 8.27°）不被改动，只改前后
        轴平衡——补上"后胎更宽 ⇒ 后轴更抓 ⇒ 不足转向"这条真车主平衡机制
        （此前 tire.W 只被渲染层消费，模型对胎宽完全盲）。

        归一化用两轴均值：等宽时 k≡1（旧行为逐位不变）；不等宽时只在两轴之间
        重新分配刚度，整车平均拓地力不变。任一轴缺 tire_width ⇒ 返回 1（不参与）。
        """
        w_a = self.tire_width
        w_b = other.tire_width if other is not None else None
        if w_a is None or w_b is None:
            return 1.0
        w_a, w_b = float(w_a), float(w_b)
        ref = 0.5 * (w_a + w_b)
        if ref <= 0.0:
            return 1.0
        return w_a / ref


class VehicleSpec(BaseModel):
    wheelbase_mm: float = 2750.0
    mass_kg: float = 1420.0                 # mTotal
    sprung_mass_kg: float = 1260.0          # mS
    hcg_mm: float = 350.0
    hs_mm: float = 370.0                    # 簧载质心高
    front: AxleSpec
    rear: AxleSpec


class QuasiInputs(BaseModel):
    gy: float = 0.0                         # 侧向加速度 g
    gx: float = 0.0                         # 纵向加速度 g（+ 加速）
    aero_force_n: float = 0.0
    aero_bias: float = 0.5                  # 前轴气动分配


class CornerTravel(BaseModel):
    fl: float = 0.0
    fr: float = 0.0
    rl: float = 0.0
    rr: float = 0.0


class ChassisRequest(BaseModel):
    """整车分析请求（solve 单点 / kandc 扫掠共用）。"""
    vehicle: VehicleSpec
    quasi: QuasiInputs = Field(default_factory=QuasiInputs)
    travel: CornerTravel = Field(default_factory=CornerTravel)
    rack: float = 0.0
    sweep: SweepSpec = Field(default_factory=lambda: SweepSpec(min=-50, max=50, n=21))
    # 轮胎 MF 参数：稳态不足转向梯度（US Gradient）用（前向引用，文件末尾 rebuild）
    tire: "TireParams" = Field(default_factory=lambda: TireParams())
    front_tire: "TireParams | None" = None
    rear_tire: "TireParams | None" = None

    @model_validator(mode="after")
    def _check(self):
        for ax in (self.vehicle.front, self.vehicle.rear):
            bad = set(ax.points) - DWB_KEYS
            if bad:
                raise ValueError(f"unknown axle hardpoint keys: {sorted(bad)}")
            missing = DWB_KEYS - set(ax.points)
            if missing:
                raise ValueError(f"missing axle hardpoint keys: {sorted(missing)}")
            _check_points_values(ax.points)   # F-45：3 分量 + 有限性
        return self


class ChassisLoads(BaseModel):
    """准静态载荷转移输出（镜像 solveQuasiStatic）。"""
    roll_deg: float = 0.0
    roll_grad_deg_per_g: float = 0.0
    kphi_f: float = 0.0                      # N·m/°
    kphi_r: float = 0.0
    kphi_tot: float = 0.0
    arb_share_f: float = 0.0                 # %
    arb_share_r: float = 0.0
    dFz_u_f: float = 0.0                     # 非簧载直接转移
    dFz_geo_f: float = 0.0                   # RC 几何力矩
    dFz_elas_f: float = 0.0                  # 弹性力矩
    dFz_f_tot: float = 0.0
    dFz_u_r: float = 0.0
    dFz_geo_r: float = 0.0
    dFz_elas_r: float = 0.0
    dFz_r_tot: float = 0.0
    dFz_long: float = 0.0                    # 纵向转移
    tlltd_pct: float = 50.0
    fz: dict[str, float] = Field(default_factory=dict)   # FL/FR/RL/RR
    # 稳态不足转向梯度（线性区，含载荷敏感性：真实四轮载荷下的侧偏刚度）
    us_grad_deg_per_g: float = 0.0           # (αf−αr)/ay；|gy|<0.02 时不可信，置 0
    alpha_f_deg: float = 0.0                 # 前轴侧偏角 @当前工况（线性近似）
    alpha_r_deg: float = 0.0
    # Jacking 效应：侧向力经 RC 传递的垂向分量（正 = 抬升簧载）
    jacking_f_n: float = 0.0
    jacking_heave_mm: float = 0.0
    # 模态审计（2026-11-20 接线 src/components/suspension_audit.py）：
    # warp 模态刚度 = 单轮受扰时车身抵抗（ARB 无贡献）；耦合比 = 非对角/对角最大值，
    # 量化"加 ARB 让单轮工况变硬"的程度。无因次，便于跨布置比较。
    heave_rate_n_m: float = 0.0
    roll_rate_modal_n_m: float = 0.0
    pitch_rate_n_m: float = 0.0
    warp_rate_n_m: float = 0.0
    mode_coupling_ratio: float = 0.0


class ChassisPoseResponse(BaseModel):
    status: str
    ms: float = 0.0
    pose: dict[str, dict] = Field(default_factory=dict)     # FL/FR/RL/RR → 定位角
    attitude: dict[str, float] = Field(default_factory=dict)  # heave/roll/pitch
    loads: ChassisLoads = Field(default_factory=ChassisLoads)
    mr: dict[str, float] = Field(default_factory=dict)
    # 不足转向特性 δ-ay 扫掠（gy 0→2g 均匀 21 点；与 loads.us_grad 同口径）
    us_curve: dict[str, list] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)


class ChassisSweepResponse(BaseModel):
    case: str
    status: str
    ms: float = 0.0
    curves: dict[str, list] = Field(default_factory=dict)
    gains: dict[str, float] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)


# ── 整车瞬态赛道仿真（S3-1：平面 3-DOF + 四轮 MF + 准静态载荷转移） ──

class TrackPoint(BaseModel):
    """赛道中心线点（世界坐标 m，target_speed m/s）。"""
    x: float
    y: float
    target_speed: float = 15.0

    @model_validator(mode="after")
    def _check(self):
        # F-45：target_speed 必须有限且 >= 0（负速度会使松弛/漂移模型无意义）
        if not math.isfinite(self.x) or not math.isfinite(self.y):
            raise ValueError(f"track point must be finite: ({self.x}, {self.y})")
        if not math.isfinite(self.target_speed) or self.target_speed < 0:
            raise ValueError(f"target_speed must be finite >= 0, got {self.target_speed}")
        return self


class TireParams(BaseModel):
    """四轮共用的 MF 参数（缺省 = tire_mf 默认）。μ 由 Fy0/FzNom 推导用于摩擦圆。

    G24（2026-09-02）：缺省值换为真实 GT3 光头胎量级。旧缺省 Fy0=8000 / By=9 是
    “先填个数让代码跑起来”的占位值，两处不真实：
      • μ = 8000/3500 = 2.29 —— 真实赛车胎峰值摩擦 1.5~1.6；2.29 意味着无空力
        的干地也能跑 2.29g，物理上做不到。
      • By = 9 —— 配合 Cy=1.2/Ey=-0.5 使峰值出现在侧偏角 17.87°，真实光头胎
        6~10°。后果：车需侧滑到 18° 才拿到满拓地力，实测前轴已过峰值饱和
        （20.5°）而后轴只用 23%（4.2°）⇒ 深度不足转向，自动驾驶在弯里爬（47km/h）。
    新缺省：μ = 5250/3500 = 1.50；By = 20 ⇒ 峰值侧偏角 atan(2.901/20) = 8.27°，
    峰值滑移率 2.901/(20×1.2) = 12.1%（真实胎 8~15%）。
    Cy/Ey/LS/FzNom 保留：LS=0.10 即“载荷翻倍 μ 降 10%”，已在真实量级。
    注：s_peak=2.901 仅由 Cy/Ey 定（解 1.5s−0.5·atan s = tan(π/(2Cy))），
    故调 By 就是线性地调峰值侧偏角。"""
    Fy0: float = 5250.0
    By: float = 20.0
    Cy: float = 1.2
    Ey: float = -0.5
    Sh: float = 0.0
    Sv: float = 0.0
    FzNom: float = 3500.0
    LS: float = 0.10               # 载荷敏感性（重载 μ 递减；0 = 线性基线）
    FzRef: float | None = None     # M8（2026-09-20）：载荷敏感性的**参考载荷**（N）。
                                   # 与 FzNom 分离：FzNom 定 μ 量级（μ=Fy0/FzNom），
                                   # FzRef 定"载荷翻倍 μ 降 LS"这句话相对哪个工作点。
                                   # 旧实现混用 FzNom=3500（GT3 级）而 FSAE 实际轮载
                                   # ~580 N ⇒ 敏感度稀释约 6 倍，载荷转移类杠杆
                                   # （ARB/弹簧/配重）对 US 梯度几乎失效（实测
                                   # ARB 0→30 只动 +0.016 °/g，而 TLLTD 45%→75%）。
                                   # 缺省 None ⇒ 退化为 FzNom（历史调用逐位不变）。
    Cg: float = 6.0                # 外倾推力系数 1/rad（Fy += -Cg·γ·Fz）
                                   # G24-S3（2026-09-02）：0.5 → 6.0。0.5 只给 1750 N/rad
                                   # @ FzNom（真实 15~25 kN/rad），实测 camber 对总侧向力
                                   # 贡献 <3% ⇒ 调悬架几何改不动圈速（lap 回归 Δ=0.012%）。
                                   # 6.0 @ FzNom=3500 给 21 000 N/rad，入真实量级。
                                   # ⚠ 提级必须与摩擦圆钳位同来：线性外倾项在 MF 力之外
                                   #   叠加会顶破 μ·Fz（transient.wheel_force 用
                                   #   lat_avail=sqrt(μfz²-fx²) 钳位，前端 11-stages.js 同式）。
    Ls: float = 0.35               # 侧偏松弛长度 m（瞬态一阶滞后）
    kappa_peak: float = 0.029     # 纵向峰值滑移率（无量纲）——**台架数据推导**，非文献猜测
    # 定义与来源（T1，2026-10-20；推导实现在 src/tire_data.py）：
    #   κ_pk = μ_road · Fz / Cκ，其中 Cκ 取自 TTC（Tire Test Consortium）台架对
    #   Hoosier 43075 R20（12 psi / 8" rim，B2356 runs 8 & 72）的简化 UniTire 拟合。
    #   在 f_z_rated=660 N 处：Cκ = 35.85 kN/单位κ、μ_road = 1.5574（带面 2.3362 × 2/3）
    #   ⇒ κ_pk ≈ **0.0287**；FSAE 前轴静载 592 N ⇒ 0.0286，后轴 560 N ⇒ 0.0284。
    #   ⇒ 取 0.029（对载荷弱敏感，见 tests/test_tire_data.py::test_kappa_peak_is_weakly_load_dependent）。
    # ⚠ **历史修正**：M19（2026-09-20）的缺省值是 **0.12**（文献区间 0.10~0.15 的猜测），
    #   比台架数据高约 **4.2 倍**。改为数据值后，`wheel_dof=True` 路径的纵向力上限（μFz）不变，
    #   但"达到该上限所需的滑移率"从 12% 降到 2.9% —— 即同样驱动力下**滑移率输出更真实**。
    # ⚠ 残留不确定性：带面 μ 与路面 μ 的 2/3 是队伍经验先验（非本车验证）；台架纵向数据
    #   取自 43100 R20 的 run 72（上游自述的代理）；本拟合零外倾、无回正力矩。
    # 仅在求解器轮自由度开关打开时被消费；开关默认关 ⇒ 既有数值逐位不变。
    p: float | None = Field(default=None, exclude=True)
    # ↑ G29 轮胎工坊：胎压 kPa（信息字段，引擎不改缺省行为）。exclude=True：
    #   请求验证仍接受 p，但 model_dump() 不输出——transient.py 把 TireParams
    #   dump 后逐键 float 化（tire_mf.load_tir_params），None 会炸，且引擎内部
    #   不消费 p，序列化排除即可保持参数表与未自定义时逐键一致。

    @model_validator(mode="after")
    def _check(self):
        # F-45：FzNom=0 → tire_mf._d 除零；By<=0 → MF 形状退化；Cg/Ls 需有限
        if not math.isfinite(self.FzNom) or self.FzNom <= 0:
            raise ValueError(f"FzNom must be finite > 0, got {self.FzNom}")
        if not math.isfinite(self.By) or self.By <= 0:
            raise ValueError(f"By must be finite > 0, got {self.By}")
        if not math.isfinite(self.kappa_peak) or not (0.0 < self.kappa_peak <= 1.0):
            raise ValueError(f"kappa_peak must be finite in (0,1], got {self.kappa_peak}")
        # P1-2：Cy 出现在峰值滑移率解析式 tan(π/(2·Cy)) 内，Cy=0 直接除零；
        # Ey 与 LS 同属 MF 形状参数，非有限值会静默污染整条力曲线。
        if not math.isfinite(self.Cy) or self.Cy <= 0:
            raise ValueError(f"Cy must be finite > 0, got {self.Cy}")
        if not math.isfinite(self.Ey):
            raise ValueError(f"Ey must be finite, got {self.Ey}")
        if not (math.isfinite(self.LS) and self.LS >= 0):
            raise ValueError(f"LS must be finite >= 0, got {self.LS}")
        if self.FzRef is not None and not (math.isfinite(self.FzRef) and self.FzRef > 0):
            raise ValueError(f"FzRef must be finite > 0 when given, got {self.FzRef}")
        for name, val in (("Cg", self.Cg), ("Ls", self.Ls), ("Fy0", self.Fy0)):
            if not math.isfinite(val):
                raise ValueError(f"{name} must be finite, got {val}")
        if self.Ls < 0:
            raise ValueError(f"Ls（松弛长度）must be >= 0, got {self.Ls}")
        return self


class DifferentialSpec(BaseModel):
    """差速器规格（M19 / T2：**字段名对齐真源** `web/js/16-powertrain.js::distributeAxle`）。

    ⚠ 字段名的历史坑：M16 初版用的是**力域**键（kind/preload_nm/bias_ratio），而真源用的是
    **扭矩域**键（type/bias/lockNm/slipRefRadS）。两者名字不同 ⇒ 前端把规格原样发来时会被
    pydantic 静默忽略、退化成 open（左右驱动力恒等），**看起来正常但物理是错的**。
    现统一采用真源键名，前端规格可**原样下发**。

    type        ：open（左右等扭矩）/ lsd（锁紧扭矩 = lockNm 与偏置共同决定）/ locked（两轮同速）
    bias        ：扭矩偏置比 TBR ≥ 1（1.0 = 无偏置）
    lockNm      ：锁紧扭矩 N·m（0 = 无锁紧能力，LSD 等同 open；也是转移量上限）
    slipRefRadS ：满锁滑差 rad/s（缺省 8）；滑差越大锁紧越接近上限
    """

    type: str = "open"
    bias: float = 1.0
    lockNm: float = 0.0
    slipRefRadS: float = 8.0

    @model_validator(mode="after")
    def _check(self):
        if self.type not in ("open", "lsd", "locked"):
            raise ValueError(f"差速器 type 非法：{self.type}（应为 open/lsd/locked）")
        if not math.isfinite(self.bias) or self.bias < 1.0:
            raise ValueError(f"bias(TBR) 必须 ≥ 1，got {self.bias}")
        if not math.isfinite(self.lockNm) or self.lockNm < 0.0:
            raise ValueError(f"lockNm 必须 ≥ 0，got {self.lockNm}")
        if not math.isfinite(self.slipRefRadS) or self.slipRefRadS <= 0.0:
            raise ValueError(f"slipRefRadS 必须 > 0，got {self.slipRefRadS}")
        return self


class PowertrainParams(BaseModel):
    """动力总成（S3-1 升级）：恒扭矩-恒功率包络 + 制动分配。"""
    T_max: float = 250.0           # 峰值扭矩 N·m
    P_kw: float = 80.0             # 峰值功率 kW
    drive_split_f: float = 0.0     # 前轴驱动比例（0=纯后驱）
    # M16：差速器（None = 不使用，保持历史分配路径；显式给定才启用轴级分配）
    front_diff: DifferentialSpec | None = None
    rear_diff: DifferentialSpec | None = None
    brake_split_f: float = 0.6     # 前轴制动分配（剩余给后轴）


# ── G31-P7 动力工坊：详细动力链规格（可选，前端 16-powertrain.js POWERTRAIN.spec 同构）──
# 设计原则（G29 教训 + 对拍锚不变）：
#   • PowertrainSpec **继承** PowertrainParams —— 旧标量键 T_max/P_kw/drive_split_f/
#     brake_split_f 仍被识别，历史请求（test_transient 自定义 T_max=320、
#     drive_split_f=1.0、tphys_parity 锚 payload）逐位不变；新增嵌套字段并存不冲突。
#   • TrackSimRequest.powertrain 缺省 = None（非 default_factory）：未下发时
#     model_dump()["powertrain"] is None，不引入新键；transient 侧 `if req.powertrain
#     is not None` 门控，缺省走旧 .get(key, default) 路径（默认值 == 旧 PowertrainParams
#     缺省，数值逐位一致）。

class IceSpec(BaseModel):
    """内燃机：扭矩 map [[rpm, N·m], ...] + 转速/惯量。

    G31-P10-4：前端会下发 fricA/fricB/fricC/throttleTau（JS 侧摩擦/泵气模型），
    Python 瞬态不消费——显式 extra=ignore 吸收，防全局 strict 化后 422。"""
    model_config = ConfigDict(extra="ignore")
    cyl: int = 8
    layout: str = "V8"
    dispL: float = 4.0
    idleRpm: float = 800.0
    redlineRpm: float = 9000.0
    fuelCutRpm: float = 9200.0
    map: list[list[float]] = Field(default_factory=lambda: [[800, 1200], [9000, 1200]])
    inertia: float = 0.0

    @model_validator(mode="after")
    def _check_map(self):
        # G31-P7 审查修复：map 边界校验。畸形 map 若不在此拦截，会直达
        # transient.run_track_sim 的 `p[1] for p in ice.map` / `p[0]*p[1]` ——
        # 每项长度 != 2 触发 IndexError（500），NaN/非递增则静默污染扭矩推导。
        # 语义对齐前端 16-powertrain.js validate 的 ice.map / ice.map(ascending)：
        #   非空 + 每项 [rpm, N·m] 长度 2 + 全部分量有限 + rpm 严格单调递增。
        if not self.map:
            raise ValueError("ice.map must be non-empty")
        for p in self.map:
            if len(p) != 2:
                raise ValueError(
                    f"ice.map item must be [rpm, Nm] (length 2), got {p!r}")
            if not (math.isfinite(p[0]) and math.isfinite(p[1])):
                raise ValueError(f"ice.map item must be finite, got {p!r}")
        for i in range(1, len(self.map)):
            if not (self.map[i][0] > self.map[i - 1][0]):
                raise ValueError(
                    f"ice.map rpm must be strictly ascending, got "
                    f"{self.map[i - 1][0]} -> {self.map[i][0]}")
        return self


class MotorSpec(BaseModel):
    """驱动电机：峰值扭矩/功率 + 基速/最高转 + 回馈制动。"""
    peakTorqueNm: float = 300.0
    peakPowerKw: float = 150.0
    baseRpm: float = 4775.0
    maxRpm: float = 12000.0
    regenMaxKw: float = 100.0
    inertia: float = 0.1


class GearboxSpec(BaseModel):
    """变速箱：挡位比列表 + 主减速 + 换挡时间 + 效率。

    G31-P10-4：autoUpFrac/autoDownFrac（JS 自动换挡策略）Python 不消费，extra=ignore。"""
    model_config = ConfigDict(extra="ignore")
    type: str = "manual"
    ratios: list[float] = Field(default_factory=lambda: [1.0])
    finalDrive: float = 1.0
    shiftTimeMs: float = 0.0
    eff: float = 1.0


class BatterySpec(BaseModel):
    """动力电池：容量 + 初始 SOC + 充放电功率上限。"""
    capacityKwh: float = 60.0
    soc0: float = 0.8
    maxDischargeKw: float = 400.0
    maxChargeKw: float = 150.0


class PowertrainSpec(PowertrainParams):
    """G31 详细动力链规格（可选）。

    继承 PowertrainParams（T_max/P_kw/drive_split_f/brake_split_f/front_diff/rear_diff）保持向后兼容；
    新增 architecture/drive/ice/motor/gearbox/battery 与可选 diffF/diffR 描述真实动力链。
    transient 仅在 `ice is not None` 时用 map×传动比推导等效轮上扭矩覆盖 T_max（见 run_track_sim）。
    Phase 4.1：若携带 `diffF`/`diffR`（前端 16-powertrain.js 命名），`run_track_sim` 自动映射至
    `front_diff`/`rear_diff`；其余前端专有字段（centerDiff 等）仍由 extra=ignore 吸收。
    """
    model_config = ConfigDict(extra="ignore")
    architecture: str = "ice"       # ice | ev | hybrid
    drive: str = "awd_fixed"        # fwd | rwd | awd_fixed | ...
    splitFront: float = 0.2         # 前轴扭矩分配（awd 用；与 drive_split_f 语义分离）
    ice: IceSpec | None = None
    motorF: MotorSpec | None = None
    motorR: MotorSpec | None = None
    gearbox: GearboxSpec | None = None
    battery: BatterySpec | None = None
    diffF: DifferentialSpec | None = None
    diffR: DifferentialSpec | None = None


class AeroParams(BaseModel):
    """气动（S3-1 升级 + P2a 双端统一标定，2026-09-02）：

    基础：下压力/阻力随 v²，k 单位 N/(m/s)²。
    P2a 新增两链（与前端 qs ge*/drs* 同构）：
    - cl(h)：ge(h) = clamp(1 + ge_gain·(href/max(h,hmin) − 1), floor, 1+ge_gain·(href/hmin−1))，
      h 为该轴车底净高 m（平面模型无 heave 状态，用名义 ge_h0_mm ± 姿态俯仰估计）；
    - DRS：开翼削总阻力 ×drs_cd_scale、后轴 cl ×drs_cl_scale（尾翼襟翼物理），
      直道（局部曲率半径 > drs_curve_radius_m）且 vx > drs_v_ms 自动触发。
    向后兼容：缺省 ge_gain=0（h 无效应）⇒ 未显式配置新字段的旧请求行为不变。
    """
    k_down_f: float = 0.55         # 前轴下压力系数
    k_down_r: float = 0.45         # 后轴下压力系数
    k_drag: float = 0.35           # 纵向阻力系数
    # ── P2a cl(h) 地面效应（高度敏感）──
    ge_gain: float = 0.0           # 高度敏感强度；0 = 关闭（向后兼容缺省）
    ge_h0_mm: float = 100.0        # 名义车底净高 mm（h_f/h_r 姿态基准）
    ge_href_mm: float = 100.0      # ge=1 参考高 mm（h=href 时无增强）
    ge_hmin_mm: float = 30.0       # 车底净高下限 mm（触底防护，增强在此饱和）
    ge_floor: float = 0.80         # 高 h 下压衰减下限（cl 不归零）
    # ── P2a DRS 尾翼 ──
    drs_v_ms: float = 40.0         # 开翼速度阈值 m/s（前端预设同构，~144 km/h）
    drs_cd_scale: float = 0.72     # 开翼总阻力缩放（−28%）
    drs_cl_scale: float = 0.90     # 开翼后轴 cl 缩放（−10%）
    drs_curve_radius_m: float = 300.0   # 直道判定：局部曲率半径下限 m
    # ── Phase 1.3 · 赛车 Aero Map（俯仰 / Rake / Stall / 压心迁移）──
    # 缺省全 0.0 = 向后兼容旧请求（逐位不变）
    ge_stall_mm: float = 0.0             # >0 时在 [0, stall] mm 内 smoothstep 失速衰减
    aero_rake0_mm: float = 0.0           # 设计名义静俯仰差 (h_r - h_f)_0 mm
    aero_rake_cl_per_10mm: float = 0.0   # 每 +10 mm 后高前低 Rake 引起总 Cl 增量比例
    aero_cop_rake_per_10mm: float = 0.0  # 每 +10 mm Rake 引起气动压心 CoP 前移量 Δbias_f
    aero_cop_heave_per_10mm: float = 0.0 # 每 -10 mm 平均车高（下沉）引起 CoP 前移量 Δbias_f
    aero_cd_cl_gain: float = 0.0         # 诱导阻力耦合系数：Cd *= 1 + gain * max(0, cl_ratio - 1)


class TrackSimRequest(BaseModel):
    """赛道瞬态仿真请求。

    kc_luts：前端下发的 K&C 查表（与 KwCurve 同源思路）：
      {"front": {"travel": [mm...], "toe": [deg...], "cam": [deg...]}, "rear": {...}}
      缺省 toe/cam = 0（LUT 影响关闭）；travel 索引由准静态侧倾角×半轮距给出。
    """
    vehicle: VehicleSpec
    track: list[TrackPoint] = Field(min_length=2)
    dt: float = Field(0.01, gt=1e-4, le=0.05)
    sim_time: float = Field(30.0, gt=0.0, le=300.0)
    kc_luts: dict[str, dict[str, list[float]]] = Field(default_factory=dict)
    tire: TireParams = Field(default_factory=TireParams)
    front_tire: TireParams | None = None
    rear_tire: TireParams | None = None
    # M19：轮自由度开关（**默认关**）。开启后纵向力受 μFz 限制（历史用 0.75μFz 余量）、
    # 并输出准稳态滑移率 kappa_qs 与轮速 omega_qs（供差速器 Δω 使用）。
    # 关闭时状态仍为平面 6 状态、数值逐位不变。
    wheel_dof: bool = False
    # ★ 2026-11-20 · 联合滑移（相似法）。**默认关** ⇒ 历史「各算各的 + 摩擦圆钳位」，
    # 数值逐位不变。开启后制动/驱动时侧向力连续衰减（消除摩擦圆的硬拐点），
    # 与前端 K1 `magicFormula` 同式（见 tire_mf.combined_force）。
    tire_combined: bool = True
    # T2（2026-10-20）：K&C 查表插值方式。False（默认）走历史 `np.interp` 分段线性，
    # 数值逐位不变；True 走 C1 单调样条（保形、导数连续），并把越界夹紧**显式计数**后
    # 从 summary 暴露（旧实现是静默夹紧，无从发现表覆盖不足）。
    kc_lut_spline: bool = False
    # G31-P7：缺省 None（不污染对拍锚）；下发时可为旧标量（T_max/P_kw，继承）或
    # 详细动力链（ice/gearbox/...）。transient 用 `if req.powertrain is not None` 门控。
    powertrain: PowertrainSpec | None = None
    aero: AeroParams = Field(default_factory=AeroParams)
    iz_kg_m2: float | None = None          # 缺省 ≈ m(L²+t̄²)/12
    lookahead_gain: float = 0.9            # 纯追踪预视距离 = 3 + gain·vx（m）
    start_speed: float = 5.0               # 初始车速 m/s

    @model_validator(mode="after")
    def _check_luts(self):
        for ax, lut in self.kc_luts.items():
            if ax not in ("front", "rear"):
                raise ValueError(f"kc_luts axis must be front|rear, got {ax!r}")
            for key in ("travel",):
                if key in lut and len(lut[key]) < 2:
                    raise ValueError("kc_luts travel needs >= 2 points")
            for key in ("toe", "cam"):
                if key in lut and "travel" in lut and len(lut[key]) != len(lut["travel"]):
                    raise ValueError(f"kc_luts {ax}.{key} length must match travel")
        return self


class TrackSimResponse(BaseModel):
    """整车瞬态赛道仿真响应（M5：由 server.py 绑为 response_model，契约不再裸奔）。

    summary 的值允许 None：`run_track_sim` 出口统一过 `_wash_json`，非有限量
    （发散工况）会被洗成 null 以保证 RFC8259 严格合法 JSON（F-25）。若此处收紧
    为 `float`，发散工况会从"诚实的 SOLVER_FAILED 响应"退化成 500。
    键名本身仍被钉死——前端按 key 取值（web/js/09-track.js），改名即红。
    """
    status: str
    ms: float = 0.0
    steps: int = 0
    finished: bool = False
    t: list[float] = Field(default_factory=list)
    trace: list[dict] = Field(default_factory=list)
    # T2：布尔开关单独走这个通道。`summary` 的契约是 `float | None`（KPI 数值），
    # 把 bool 塞进去会被 pydantic 强转成 0.0/1.0（实测），而宽化联合类型又会把
    # 既有数值 1.0 反解成 True ⇒ 只能分通道。
    flags: dict[str, bool] = Field(default_factory=dict)
    summary: dict[str, float | None] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)


# ── 轮胎实测数据 → MF 参数辨识（真实开发数据链，讲义 EP08）──

class TireCurve(BaseModel):
    """单一载荷层级的侧偏扫掠实测曲线：α[°] 与 |Fy|[N]（对称，取绝对值拟合）。"""
    fz: float = Field(gt=0)                      # 该层级法向载荷 N
    alpha_deg: list[float] = Field(min_length=5)
    fy: list[float] = Field(min_length=5)

    @model_validator(mode="after")
    def _check(self):
        if len(self.alpha_deg) != len(self.fy):
            raise ValueError("alpha_deg/fy length must match")
        if not all(math.isfinite(v) for v in self.alpha_deg):
            raise ValueError("alpha_deg must be finite")
        if not all(math.isfinite(v) for v in self.fy):
            raise ValueError("fy must be finite")
        return self


class TireFitRequest(BaseModel):
    """MF 辨识请求：≥1 个载荷层级；LS 辨识需 ≥2 个不同层级。"""
    curves: list[TireCurve] = Field(min_length=1)
    fit_ls: bool = True


class TireFitResponse(BaseModel):
    status: str                                   # VALID / SOLVER_FAILED / NOT_APPLICABLE
    ms: float = 0.0
    params: TireParams | None = None              # 辨识出的 MF 子集参数（可直接回传仿真）
    rms_pct: float | None = None                  # 归一残差 RMS（% of 各层级峰值）
    per_load_rms_pct: dict[str, float] = Field(default_factory=dict)
    n_points: int = 0
    n_loads: int = 0
    note: str = ""


class OptimizeTargets(BaseModel):
    """多目标寻优工程目标（kinematic + optional chassis balance）。"""
    bump_steer_deg_25: float = 0.0
    rc_h_mm: float | None = None
    camber_gain_deg_25: float | None = None
    anti_pct: float | None = None
    rc_migration_mm: float = 0.0
    tlltd_pct: float | None = None
    roll_grad_deg_per_g: float | None = None
    jacking_heave_mm: float | None = None
    brake_balance_target: float | None = Field(default=None, ge=0.35, le=0.90)


class OptimizeRequest(BaseModel):
    """后端多目标约束优化请求（硬点 + 弹簧/ARB/第3元件/brk_f 联动，输出帕累托前沿）。"""
    axis: Literal["front", "rear"] = "front"
    points: dict[str, list[float]] | None = None
    arch: str = "pushrod"
    tire_radius: float = Field(default=325.0, gt=0)
    design: DesignSpec = Field(default_factory=DesignSpec)
    vehicle: VehicleSpec | None = None
    brk_f: float | None = Field(default=None, ge=0.35, le=0.90)
    variables: list[str] = Field(
        default_factory=lambda: ["RACK_Z", "TRO_Z", "LCA_F_Z", "LCA_R_Z", "UCA_F_Z", "UCA_R_Z"]
    )
    bounds: dict[str, tuple[float, float]] | None = None
    bound_mm: float = Field(default=15.0, gt=0.0, le=50.0)
    sweep_lim_mm: tuple[float, float] = (-25.0, 25.0)
    targets: OptimizeTargets = Field(default_factory=OptimizeTargets)
    weights: dict[str, float] = Field(default_factory=dict)
    max_evals: int = Field(default=140, ge=20, le=800)
    n_pareto: int = Field(default=5, ge=1, le=9)

    @model_validator(mode="after")
    def _check(self):
        if self.points is not None:
            bad = set(self.points) - DWB_KEYS
            if bad:
                raise ValueError(f"unknown hardpoint keys: {sorted(bad)}")
            missing = DWB_KEYS - set(self.points)
            if missing:
                raise ValueError(f"missing hardpoint keys: {sorted(missing)}")
            _check_points_values(self.points)
        lo, hi = self.sweep_lim_mm
        if not (math.isfinite(lo) and math.isfinite(hi)) or lo >= hi:
            raise ValueError("sweep_lim_mm must be finite (lo < hi)")
        if not self.variables:
            raise ValueError("variables must contain at least one optimization DOF")
        return self


class OptimizeCandidate(BaseModel):
    """帕累托前沿单个非支配候选解。"""
    label: str
    weight_kin: float
    variables: dict[str, float] = Field(default_factory=dict)
    deltas: dict[str, float] = Field(default_factory=dict)
    metrics: dict[str, float] = Field(default_factory=dict)
    cost_kin: float = 0.0
    cost_secondary: float = 0.0
    total_cost: float = 0.0


class OptimizeResponse(BaseModel):
    """后端多目标优化响应（推荐最优解 + 帕累托权衡解集）。"""
    status: str
    axis: str
    ms: float = 0.0
    evals: int = 0
    before_metrics: dict[str, float] = Field(default_factory=dict)
    after_metrics: dict[str, float] = Field(default_factory=dict)
    best_points: dict[str, list[float]] = Field(default_factory=dict)
    best_chassis: dict[str, float] = Field(default_factory=dict)
    deltas: dict[str, float] = Field(default_factory=dict)
    pareto: list[OptimizeCandidate] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


# ChassisRequest.tire 前向引用解析（TireParams 定义在本文件后部）
ChassisRequest.model_rebuild()
