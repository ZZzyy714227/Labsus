"""/api/v3 整车分析业务层（S2-5；quasi 内核 P0 统一 2026-08-22）。

四角装配（FR/FL/RR/RL）：
- FR = vehicle.front.points（右轮，X=外侧）；FL = 镜像（x→−x）+ steer_axis 反号；
- RR = vehicle.rear.points；RL = 镜像。
每角用引擎机制求解器（solve_pose）出定位角；准静态载荷转移与前端
solveQuasiStatic 同一内核（侧倾耦合迭代 3 轮：rc_h 引擎扫掠迁移 +
kw 前端曲线迁移 → 三路径解耦 + TLLTD 随 gy 单调变化）。

坐标系与前端一致：X=外侧 / Y=向前 / Z=向上；轮跳正 = 压缩。
"""
from __future__ import annotations

import bisect
import math
import threading
import time
from collections import OrderedDict

import numpy as np

from src.api.v3models import (
    AxleSpec,
    ChassisLoads,
    ChassisPoseResponse,
    ChassisRequest,
    ChassisSweepResponse,
    DesignSpec,
    QuasiInputs,
    VehicleSpec,
)
from src.api.v3service import _new_mech, mirror_left, pose_metrics
from src.components.suspension_audit import modal_audit, per_corner_stiffness_matrix
from src.metrics.kandc import _slope  # F-13：单一差分内核（全局共用）
from src.solver.mechanism.solver import solve_pose
from src.tire_mf import cornering_stiffness  # M5：Cα 唯一实现（避免第三份拷贝）

R2D = 180.0 / math.pi
D2R = math.pi / 180.0
G = 9.81

CORNER_KEYS = ("FL", "FR", "RL", "RR")


def make_corners(vehicle: VehicleSpec) -> dict[str, dict]:
    """四角装配：返回 {角名: {points, left: bool}}。"""
    f_r = vehicle.front.points
    r_r = vehicle.rear.points
    return {
        "FR": {"points": f_r, "left": False},
        "FL": {"points": mirror_left(f_r), "left": True},
        "RR": {"points": r_r, "left": False},
        "RL": {"points": mirror_left(r_r), "left": True},
    }


def corner_pose(ax: AxleSpec, points: dict, travel: float, rack: float,
                left: bool) -> tuple[dict, float, list[str]]:
    """单角求解：返回 (metrics, residual, warnings)。P2：arch→strut 附着拓扑。"""
    mech = _new_mech(points, left=left, arch=ax.arch)
    rep = solve_pose(mech, travel, rack)
    m = pose_metrics(mech, ax.tire_radius,
                     DesignSpec(camber_deg=ax.camber_deg, toe_deg=ax.toe_deg),
                     arch=ax.arch)
    side = "L" if left else "R"
    if not rep.ok:
        warn = [f"{side} corner residual {rep.residual:.3f} mm"]
    elif rep.degraded:
        # P1-2：残差达标但优化器未正常收敛 ⇒ 可用但必须可见
        warn = [f"{side} corner converged=False (status={rep.status}: {rep.message})，"
                f"residual {rep.residual:.4f} mm 仍在门限内"]
    else:
        warn = []
    m["residual"] = float(rep.residual)
    return m, float(rep.residual), warn


def mr_at_zero(ax: AxleSpec, points: dict, left: bool) -> float:
    """MR@0：damper 对轮跳的中心差分导数绝对值（|ΔL/Δtravel|，±2mm）。

    direct 架构减振器直连轮侧 UP4（STRUT_OUT）→ 车身 DAMPER_CHASSIS；
    pushrod/pullrod 摇臂架构取摇臂端 RK_DAMPER → 车身 DAMPER_CHASSIS（与 v3service.pose_metrics 同源）。

    MR 取绝对值：下游仅用 mr²（kw=kS·mr²、kphi∝mr²），符号无关。
    """
    dmp_node = "UP4" if ax.arch == "direct" else "RK_DAMPER"
    mech = _new_mech(points, left=left, arch=ax.arch)
    rep1 = solve_pose(mech, 2.0, 0.0)
    if not rep1.ok:
        raise RuntimeError(f"mr_at_zero: +2mm pose 残差 {rep1.residual:.3f}mm > 0.02")
    d1 = mech.node(dmp_node).pos - mech.node("DAMPER_CHASSIS").pos
    lp = float(np.linalg.norm(d1))
    mech2 = _new_mech(points, left=left, arch=ax.arch)
    rep2 = solve_pose(mech2, -2.0, 0.0)
    if not rep2.ok:
        raise RuntimeError(f"mr_at_zero: -2mm pose 残差 {rep2.residual:.3f}mm > 0.02")
    d2 = mech2.node(dmp_node).pos - mech2.node("DAMPER_CHASSIS").pos
    lm = float(np.linalg.norm(d2))
    return max(0.02, abs(-(lp - lm) / 4.0))


def arb_geom(points: dict, arb) -> dict:
    """横向稳定杆几何（镜像前端 arbGeom，全部用设计位硬点）。"""
    F = np.asarray(points["LCA_F"], float)
    B = np.asarray(points["LBJ"], float)
    t = arb.t
    P0 = F + (B - F) * t
    xa = float(P0[0])
    ay = float(F[1] + arb.dy)
    az = float(F[2] + arb.dz)
    a = ay - float(P0[1])
    E0 = np.array([xa, ay - a, az])
    ldl = float(np.linalg.norm(E0 - P0))
    P = F + (B - F) * t
    A = ay - float(P[1])
    Bz = az - float(P[2])
    R = math.hypot(A, Bz)
    K = (xa - float(P[0])) ** 2 + A * A + Bz * Bz + a * a - ldl * ldl
    denom = 2 * a * R
    c = float(np.clip(K / (denom if abs(denom) > 1e-9 else 1e-9), -1.0, 1.0))
    f0 = math.atan2(Bz, A)
    sg = 1.0 if math.atan2(az - float(P0[2]), ay - float(P0[1])) >= 0 else -1.0
    psi = f0 - sg * math.acos(c)
    E = np.array([xa, ay - a * math.cos(psi), az - a * math.sin(psi)])
    return {"xa": xa, "ay": ay, "az": az, "a": a, "ldl": ldl, "P": P,
            "P0": P0, "E": E, "psi": psi}


def arb_rate(ax: AxleSpec) -> dict:
    """稳定杆扭转刚度 → 等效侧倾刚度系数（镜像前端 arbRate，mrArb=0.55 常量）。"""
    d = ax.arb.d
    if d <= 0.5:
        return {"k": 0.0, "J": 0.0, "kt": 0.0}
    w = max(0.0, float(getattr(ax.arb, "wall", 0.0) or 0.0))
    di = max(0.0, d - 2.0 * w) if w > 0.0 else 0.0
    J = math.pi * (d ** 4 - di ** 4) / 32.0
    g = arb_geom(ax.points, ax.arb)
    L = 2 * g["xa"]
    kt = ax.arb.G * J / L
    mr_arb = 0.55
    k = kt / (g["a"] * g["a"]) * mr_arb * mr_arb
    return {"k": k, "J": J, "kt": kt, "a": g["a"], "L": L}


_RC_SWEEP_CACHE: OrderedDict[tuple, dict] = OrderedDict()
_RC_SWEEP_LOCK = threading.Lock()  # F-70：FastAPI 端点跑线程池，缓存读写加锁


def axle_rc_sweep(ax: AxleSpec, lim: float = 90.0, n: int = 21) -> dict:
    """单轴 rc_h-行程扫掠（右轮机构，rack=0）——侧倾耦合迭代用。

    rc_h 只依赖双叉臂几何（CH1-4 / LBJ / UBJ / WC），不受 STRUT_OUT 拓扑
    影响，引擎可权威计算（对比：damper 链 MR 在引擎拓扑下失真，kw 迁移
    改由前端 kw_curve 下发）。按轴参数缓存，重复 solve 免重算。

    F-70（2026-08-30）：dict 淘汰/写入此前无锁（CPython 下竞态良性但
    非零风险）；加锁保证并发的 Hit/Miss 与 LRU 淘汰原子化。
    M5（2026-09-20）：docstring 一直自称 LRU，实现却是 FIFO（`pop(next(iter))`
    淘汰最早插入项）——改为 OrderedDict + move_to_end / popitem(last=False)，
    实现与声明一致。
    """
    key = (tuple(sorted((k, tuple(map(float, v))) for k, v in ax.points.items())),
           float(ax.tire_radius), float(ax.camber_deg), float(ax.toe_deg),
           ax.arch, float(lim), int(n))
    with _RC_SWEEP_LOCK:
        hit = _RC_SWEEP_CACHE.get(key)
        if hit is not None:
            _RC_SWEEP_CACHE.move_to_end(key)   # 真 LRU：命中即刷新新鲜度
            return hit
    mech = _new_mech(ax.points, arch=ax.arch)
    design = DesignSpec(camber_deg=ax.camber_deg, toe_deg=ax.toe_deg)
    xs = [float(v) for v in np.linspace(-lim, lim, n)]
    rc: list[float | None] = []
    for t in xs:
        solve_pose(mech, t, 0.0)
        m = pose_metrics(mech, ax.tire_radius, design, arch=ax.arch)
        rc.append(None if m["rc_h"] is None else float(m["rc_h"]))
    out = {"travel": xs, "rc_h": rc}
    with _RC_SWEEP_LOCK:
        while len(_RC_SWEEP_CACHE) >= 16:
            _RC_SWEEP_CACHE.popitem(last=False)   # 淘汰最久未使用项
        _RC_SWEEP_CACHE[key] = out
    return out


def _interp_fb(xs: list[float], ys: list, x: float, fb: float) -> float:
    """线性插值 + 端点钳位（镜像前端 sampleSweep）；任一邻点 None → 回退 fb。"""
    if x <= xs[0]:
        return ys[0] if ys[0] is not None else fb
    if x >= xs[-1]:
        return ys[-1] if ys[-1] is not None else fb
    i = bisect.bisect_right(xs, x)
    y0, y1 = ys[i - 1], ys[i]
    if y0 is None or y1 is None:
        return fb
    t = (x - xs[i - 1]) / ((xs[i] - xs[i - 1]) or 1e-9)
    return float(y0 + (y1 - y0) * t)


def _third_heave_wheel_rate_n_m(ax: AxleSpec) -> float:
    """中央第 3 垂向元件轮端等效刚度 (N/m)：仅 pushrod/pullrod 且无介入间隙时计入线性模态矩阵。"""
    te = getattr(ax, "third_element", None)
    if te is None or not te.enabled or ax.arch == "direct" or te.gap_mm > 0.0:
        return 0.0
    return float(te.k_heave_n_mm) * 1000.0 * float(te.mr) * float(te.mr)


def _kw_at(ax: AxleSpec, tr: float, kw0_nm: float) -> float:
    """轮端刚度 @行程（N/m）：kw_curve 插值（N/mm→N/m）优先，否则常数 kw0。"""
    cur = ax.kw_curve
    if cur is None:
        return kw0_nm
    v = _interp_fb(cur.travel, cur.kw, tr, math.nan)
    if v is None or not math.isfinite(v) or v <= 0:
        return kw0_nm
    return v * 1000.0


def quasi_loads(vehicle: VehicleSpec, q: QuasiInputs,
                mr: dict[str, float], rcH: dict[str, float],
                rc_sw: dict[str, dict],
                warnings: list[str] | None = None,
                tire=None,
                front_tire=None,
                rear_tire=None) -> ChassisLoads:
    """准静态载荷转移 —— 侧倾耦合迭代（镜像前端 solveQuasiStatic 修复版）。

    3 轮迭代：每轮由当前侧倾角解外侧（压缩侧）轮行程差 dt=roll·半轮距 →
    rc_h 取引擎扫掠在 dt 处值（GEO 项随行程迁移）、kw 取 ±dt 处均值
    （ELA 项迁移，kw_curve 优先否则常数）→ 更新前后侧倾刚度 → 重解侧倾角。
    迁移后三路径不再与 ay 线性齐次 → TLLTD 随 gy 真实单调变化。

    warnings：可选收集列表（F-16：侧倾失稳时显式上报而非静默置零）。
    """
    wb = vehicle.wheelbase_mm
    L = wb / 1000.0
    mS = vehicle.sprung_mass_kg
    mT = vehicle.mass_kg
    mU_f = vehicle.front.unsprung_kg * 2
    mU_r = vehicle.rear.unsprung_kg * 2

    f_ms = vehicle.front.spring_mass_kg
    r_ms = vehicle.rear.spring_mass_kg
    # ── a/b 口径（M5 2026-09-20 修复前后轴对调）────────────────────────────
    # a = CG→前轴距、b = CG→后轴距（讲义 ch10 §2.1：z_ra = (b/L)·z_rc,f + (a/L)·z_rc,r
    # 即前轴权重 = b/L）。两轴簧载按点质量模型：a = L·m_r/(m_f+m_r)、
    # b = L·m_f/(m_f+m_r) —— 簧载重的一端离它更近、且承担更多静载。
    # 旧实现写成 b = L·m_r/(m_f+m_r)（把"后簧载份额"当成 CG→后轴距），
    # 使前后轴静载整体对调：实测 f_ms=300/r_ms=340 时前轴占比 52.2%，
    # 而物理正确值应为 46.9%（簧载 300/640）。见 tests/test_static_split_invariant.py。
    b = L * (f_ms / (f_ms + r_ms))
    a = L - b

    tf = (abs(vehicle.front.points["WC"][0]) * 2) / 1000.0
    tr = (abs(vehicle.rear.points["WC"][0]) * 2) / 1000.0
    huf = vehicle.front.tire_radius / 1000.0
    hur = vehicle.rear.tire_radius / 1000.0
    hs = vehicle.hs_mm / 1000.0

    ay = q.gy * G
    ax = q.gx * G

    # 初值/回退（F-15，2026-08-30）：`or 45.0` 会吞掉合法 0 值（侧倾中心恰在
    # 地面）；改为仅对 None/NaN/非正回退。MR≤0 物理退化（摇臂失效）仍走回退。
    _zf = rcH.get("FR")
    _zr = rcH.get("RR")
    zrc_f0 = _zf if (_zf is not None and math.isfinite(_zf)) else 45.0
    zrc_r0 = _zr if (_zr is not None and math.isfinite(_zr)) else 65.0
    zrc_f, zrc_r = zrc_f0 / 1000.0, zrc_r0 / 1000.0

    _mf = mr.get("front")
    _mrr = mr.get("rear")
    mrF = _mf if (_mf is not None and math.isfinite(_mf) and _mf > 0.05) else 0.75
    mrR = _mrr if (_mrr is not None and math.isfinite(_mrr) and _mrr > 0.05) else 0.78
    kw_f0 = vehicle.front.spring_rate * 1000.0 * mrF * mrF   # N/m
    kw_r0 = vehicle.rear.spring_rate * 1000.0 * mrR * mrR

    arF = arb_rate(vehicle.front)
    arR = arb_rate(vehicle.rear)
    kphi_arb_f = arF["k"] * 1000.0 * tf * tf / 2.0
    kphi_arb_r = arR["k"] * 1000.0 * tr * tr / 2.0

    kphi_f = 0.5 * kw_f0 * tf * tf + kphi_arb_f
    kphi_r = 0.5 * kw_r0 * tr * tr + kphi_arb_r
    kphi_tot = kphi_f + kphi_r
    roll_rad = 0.0

    swf, swr = rc_sw["front"], rc_sw["rear"]
    half_f = abs(vehicle.front.points["WC"][0])   # mm
    half_r = abs(vehicle.rear.points["WC"][0])
    _roll_unstable = False
    for _ in range(3):
        hra = zrc_f + (a / L) * (zrc_r - zrc_f)
        h_arm = max(0.05, hs - hra)
        denom = kphi_tot - mS * G * h_arm
        if denom > 100:
            roll_rad = (mS * ay * h_arm) / denom
        else:
            # 第 9 讲失稳判据：kphi_tot ≤ mS·g·h_arm（P-Δ 几何负刚度）→ 侧倾发散。
            # 防线保留（讲义钦定），但 F-16：显式上报，不再静默置零。
            _roll_unstable = True
            roll_rad = 0.0
        dt_f = roll_rad * half_f    # 侧倾角×半轮距 = 轮行程差 mm
        dt_r = roll_rad * half_r
        zrc_f = _interp_fb(swf["travel"], swf["rc_h"], dt_f, zrc_f0) / 1000.0
        zrc_r = _interp_fb(swr["travel"], swr["rc_h"], dt_r, zrc_r0) / 1000.0
        kwf = (_kw_at(vehicle.front, dt_f, kw_f0) + _kw_at(vehicle.front, -dt_f, kw_f0)) / 2.0
        kwr = (_kw_at(vehicle.rear, dt_r, kw_r0) + _kw_at(vehicle.rear, -dt_r, kw_r0)) / 2.0
        kphi_f = 0.5 * kwf * tf * tf + kphi_arb_f
        kphi_r = 0.5 * kwr * tr * tr + kphi_arb_r
        kphi_tot = kphi_f + kphi_r

    hra = zrc_f + (a / L) * (zrc_r - zrc_f)
    h_arm = max(0.05, hs - hra)
    denom = kphi_tot - mS * G * h_arm
    if denom > 100:
        roll_rad = (mS * ay * h_arm) / denom
        roll_grad = ((mS * G * h_arm) / denom) * R2D
    else:
        _roll_unstable = True
        roll_rad = 0.0
        roll_grad = 0.0
    if warnings is not None and _roll_unstable:
        warnings.append(
            "侧倾失稳：kphi_tot ≤ mS·g·h_arm（P-Δ 几何负刚度，第 9 讲判据），"
            "侧倾角置零——本工况载荷转移结果不可信")
    roll_deg = roll_rad * R2D

    F_aero = q.aero_force_n
    Fzf0 = mS * G * (b / L) + mU_f * G + F_aero * q.aero_bias
    Fzr0 = mS * G * (a / L) + mU_r * G + F_aero * (1 - q.aero_bias)

    dFz_u_f = mU_f * ay * (huf / tf)
    dFz_u_r = mU_r * ay * (hur / tr)
    dFz_geo_f = (mS * ay * (b / L)) * (zrc_f / tf)
    dFz_geo_r = (mS * ay * (a / L)) * (zrc_r / tr)
    dFz_elas_f = (kphi_f * roll_rad) / tf
    dFz_elas_r = (kphi_r * roll_rad) / tr
    dFz_f_tot = dFz_u_f + dFz_geo_f + dFz_elas_f
    dFz_r_tot = dFz_u_r + dFz_geo_r + dFz_elas_r

    sum_transfer = dFz_f_tot + dFz_r_tot
    # F-09（2026-08-30）：`sum_transfer > 1` 使左转（gy<0，sum<0）恒显示 50%。
    # 改 |sum|>1；50% 占位仅用于 ay≈0（讲义第九讲钦定约定，保留）。
    tlltd = (dFz_f_tot / sum_transfer) * 100 if abs(sum_transfer) > 1 else 50.0
    dFz_long = (mT * ax * (vehicle.hcg_mm / 1000.0)) / L

    sgn_y = 1.0 if q.gy >= 0 else -1.0
    fz = {
        "FL": max(0.0, (Fzf0 - dFz_long) / 2 - dFz_f_tot * sgn_y),
        "FR": max(0.0, (Fzf0 - dFz_long) / 2 + dFz_f_tot * sgn_y),
        "RL": max(0.0, (Fzr0 + dFz_long) / 2 - dFz_r_tot * sgn_y),
        "RR": max(0.0, (Fzr0 + dFz_long) / 2 + dFz_r_tot * sgn_y),
    }

    # ── 稳态不足转向梯度（线性区，镜像前端 solveQuasiStatic）──
    # α轴 = Fy轴 / ΣCα(各轮真实载荷)；Cα = B·C·D(Fz) 含 LS 载荷敏感性
    # （EP08/EP10：载荷转移使轴总刚度次线性增长 → 梯度含非线性饱和种子）。
    # 只含轮胎分量；roll steer / 柔度项在 sweep_roll / compliance 通道另查。
    # M5（2026-09-20）：Cα 再乘**按胎宽配平的轴系数** k = W_axle / mean(W_f, W_r)
    # （AxleSpec.tire_width_scale）——补上"后胎更宽 ⇒ 后轴更抓 ⇒ 不足转向"这条
    # 真车主平衡机制（此前 tire.W 从不进入刚度，模型对胎宽盲，导致只能靠
    # 前重配重才能凑出不足转向）。等宽或缺字段时 k≡1，旧行为逐位不变。
    us_grad = alpha_f = alpha_r = 0.0
    if tire is not None and abs(q.gy) >= 0.02:
        k_f = vehicle.front.tire_width_scale(vehicle.rear)
        k_r = vehicle.rear.tire_width_scale(vehicle.front)
        # M8（2026-09-20）：把**整车静轮载均值 mT·g/4**作为载荷敏感性参考（单胎模型
        # 只有一个工作点口径）。此前 LS 一律相对 FzNom=3500 计算，而 FSAE 轮载仅约
        # 580 N ⇒ dμ/dFz 被稀释约 6 倍：实测 ARB 直径 0→30mm 时 kphi_f 470→3351
        # N·m/°、TLLTD 45.5%→74.9%、侧倾梯度 0.456→0.119 °/g，US 梯度却只从
        # 0.2104 动到 0.2262（+0.016 °/g）——载荷转移类杠杆形同虚设。改后同一处
        # 杠杆约 +0.083 °/g。取均值（而非按轴）是为了与前端 03-mechanism.js 及
        # 瞬态层 11-stages/transient 用**同一个数**，避免稳态/瞬态静默分叉。
        # 注意 FzNom 仍用于 D 的量级（μ_nom=Fy0/FzNom 标定不变）。
        fz_ref_v = max(1.0, mT * G / 4.0)

        def _ca_mf(fz_w: float, k: float = 1.0, t_src=None) -> float:
            """侧偏刚度 Cα（N/rad）——委托 tire_mf 的唯一实现（M5 单源化）。"""
            ts = t_src or tire
            return cornering_stiffness(fz_w, Fy0=ts.Fy0, By=ts.By,
                                       Cy=ts.Cy, FzNom=ts.FzNom,
                                       LS=ts.LS, axle_scale=k,
                                       FzRef=ts.FzRef if ts.FzRef else fz_ref_v)
        tf_spec = front_tire or tire
        tr_spec = rear_tire or tire
        fy_f = mT * ay * (b / L)
        fy_r = mT * ay * (a / L)
        ca_f = _ca_mf(fz["FL"], k_f, tf_spec) + _ca_mf(fz["FR"], k_f, tf_spec)
        ca_r = _ca_mf(fz["RL"], k_r, tr_spec) + _ca_mf(fz["RR"], k_r, tr_spec)
        # ── M11（2026-09-20）· P12 外倾→抓地耦合 ────────────────────────────
        # 真车上 ARB 的另一条（常是主导的）平衡杠杆是"侧倾→外倾→抓地"，而旧模型
        # 的 US 梯度只含 Cα(Fz)：ARB 只能靠载荷敏感性间接影响平衡。实测前 ARB
        # 0→30mm 时 US 仅 +0.083 °/g（M8 修完参考载荷后），与真车"ARB 一动平衡
        # 就变"的直觉仍不符。
        #
        # 建模（线性区标准处理）：侧倾使轮对车身产生行程差 dt = roll_rad·半轮距
        # （上面已算出 dt_f/dt_r，原用于弹性载荷转移），经悬架外倾增益产生外倾变化，
        # 而外倾在零侧偏角下就有侧向力（外倾推力）：
        #     γ_w = camber_deg + (camber_gain°/25mm)/25 · dz_w
        #     Fy_cam,w = Cg · (−radians(γ_w)) · Fz_w      （外倾推力，朝弯心为正）
        # 于是轮到轴一级：α_axle = [Fy_axle − ΣFy_cam] / ΣCα
        # 符号自检：外轮（受载侧）在压缩行程、增益为负 ⇒ γ 更负 ⇒ (−γ)>0 ⇒ 贡献正
        # 侧向力（帮忙）；内轮反向 ⇒ 帮忙更少甚至帮倒忙。两侧之差正是"侧倾改变平衡"。
        #
        # 开关：两轴 `camber_gain_deg_per_25mm` 缺省 0 ⇒ 本项恒 0 ⇒ **历史行为逐位不变**
        # （直接调 API 的调用方不受影响）；前端把自身扫掠得到的 cg 随 payload 下发。
        # 只加推力项、不动 Cα：外倾对 Cα 是二阶小量，把两项都塞进来会让"这个数是
        # 哪来的"变得不可审计。
        cam_gain_f = vehicle.front.camber_gain_deg_per_25mm
        cam_gain_r = vehicle.rear.camber_gain_deg_per_25mm
        cam_f = cam_r = 0.0
        cg_f = float(getattr(tf_spec, "Cg", 0.0) or 0.0)
        cg_r = float(getattr(tr_spec, "Cg", 0.0) or 0.0)
        if (cg_f or cg_r) and (cam_gain_f or cam_gain_r):
            def _camber_thrust(cg_coef, axle_camber, gain_per_25mm, dz_outer, fz_out, fz_in):
                """外轮 dz=+dt、内轮 dz=−dt；返回该轴外倾推力之和（N，朝弯心为正）。"""
                if not cg_coef or not gain_per_25mm:
                    return 0.0
                g_out = axle_camber + (gain_per_25mm / 25.0) * dz_outer
                g_in = axle_camber - (gain_per_25mm / 25.0) * dz_outer
                return (cg_coef * (-math.radians(g_out)) * fz_out
                        + cg_coef * (-math.radians(g_in)) * fz_in)
            if (q.gy or 0.0) >= 0:
                cam_f = _camber_thrust(cg_f, vehicle.front.camber_deg, cam_gain_f, dt_f, fz["FR"], fz["FL"])
                cam_r = _camber_thrust(cg_r, vehicle.rear.camber_deg, cam_gain_r, dt_r, fz["RR"], fz["RL"])
            else:
                cam_f = _camber_thrust(cg_f, vehicle.front.camber_deg, cam_gain_f, dt_f, fz["FL"], fz["FR"])
                cam_r = _camber_thrust(cg_r, vehicle.rear.camber_deg, cam_gain_r, dt_r, fz["RL"], fz["RR"])
        if ca_f > 1e-6 and ca_r > 1e-6:
            alpha_f = ((fy_f - cam_f) / ca_f) * R2D
            alpha_r = ((fy_r - cam_r) / ca_r) * R2D
            us_grad = (alpha_f - alpha_r) / q.gy   # deg/g（gy 以 g 为单位）
    elif tire is not None and warnings is not None and abs(q.gy) < 0.02:
        warnings.append("|gy|<0.02g：不足转向梯度与前后侧偏角不计算（线性区除零保护）")

    # ── Jacking 效应（kinematics.jacking 同源，讲义 EP10）──
    kh3_f = _third_heave_wheel_rate_n_m(vehicle.front)
    kh3_r = _third_heave_wheel_rate_n_m(vehicle.rear)
    f_jack_f = mS * ay * (b / L) * (2.0 * zrc_f / tf)
    f_jack_r = mS * ay * (a / L) * (2.0 * zrc_r / tr)
    f_jack = f_jack_f + f_jack_r
    jack_heave_mm = f_jack / ((kw_f0 + kw_r0 + 0.5 * (kh3_f + kh3_r)) / 1000.0)   # 簧载 heave（mm）

    # ── 模态审计（2026-11-20 接线；2026-11-24 接入强约束中央第 3 垂向元件）──
    _K4 = per_corner_stiffness_matrix(
        [kwf, kwf, kwr, kwr],
        arb_front_nm_rad=2.0 * kphi_arb_f,
        arb_rear_nm_rad=2.0 * kphi_arb_r,
        half_track_front_m=tf / 2.0,
        half_track_rear_m=tr / 2.0,
        heave_third_front_n_m=kh3_f,
        heave_third_rear_n_m=kh3_r,
    )
    _ma = modal_audit(_K4)
    heave_rate = float(_ma["modal_rates"]["heave"])
    roll_rate_modal = float(_ma["modal_rates"]["roll"])
    pitch_rate = float(_ma["modal_rates"]["pitch"])
    warp_rate = float(_ma["modal_rates"]["warp"])
    coupling_ratio = float(_ma["coupling_ratio"])

    return ChassisLoads(
        roll_deg=roll_deg, roll_grad_deg_per_g=roll_grad,
        kphi_f=kphi_f * D2R, kphi_r=kphi_r * D2R, kphi_tot=kphi_tot * D2R,
        arb_share_f=(kphi_arb_f / kphi_f) * 100 if kphi_f > 0 else 0,
        arb_share_r=(kphi_arb_r / kphi_r) * 100 if kphi_r > 0 else 0,
        dFz_u_f=dFz_u_f, dFz_geo_f=dFz_geo_f, dFz_elas_f=dFz_elas_f, dFz_f_tot=dFz_f_tot,
        dFz_u_r=dFz_u_r, dFz_geo_r=dFz_geo_r, dFz_elas_r=dFz_elas_r, dFz_r_tot=dFz_r_tot,
        dFz_long=dFz_long, tlltd_pct=tlltd, fz={k: round(float(v), 2) for k, v in fz.items()},
        us_grad_deg_per_g=round(us_grad, 4),
        alpha_f_deg=round(alpha_f, 4), alpha_r_deg=round(alpha_r, 4),
        jacking_f_n=round(f_jack, 1), jacking_heave_mm=round(jack_heave_mm, 4),
        heave_rate_n_m=round(heave_rate, 1),
        roll_rate_modal_n_m=round(roll_rate_modal, 1),
        pitch_rate_n_m=round(pitch_rate, 1),
        warp_rate_n_m=round(warp_rate, 1),
        mode_coupling_ratio=round(coupling_ratio, 6),
    )


def _roll_steer_rate(vehicle: VehicleSpec) -> dict[str, float]:
    """侧倾转向率 @0（°toe/mm，外轮，±10mm 轮跳中央差分）。

    完整版不足转向特性的 roll steer 分量基底（讲义 EP02/EP13）：
    侧倾时轮对车身的附加转向角 δ_rs(roll) ≈ rate · roll_rad · half。
    """
    corners = make_corners(vehicle)
    out: dict[str, float] = {}
    for ax_name, ax_key in (("front", "FR"), ("rear", "RR")):
        ax = vehicle.front if ax_name == "front" else vehicle.rear
        c = corners[ax_key]
        m_p, _, _ = corner_pose(ax, c["points"], 10.0, 0.0, c["left"])
        m_m, _, _ = corner_pose(ax, c["points"], -10.0, 0.0, c["left"])
        out[ax_name] = (m_p["toe"] - m_m["toe"]) / 20.0   # °/mm
    return out


def _us_curve(vehicle: VehicleSpec, tire, mr: dict[str, float],
              rcH: dict[str, float], rc_sw: dict[str, dict],
              roll_steer: dict[str, float] | None = None,
              n: int = 21, gy_max: float = 2.0,
              front_tire=None, rear_tire=None) -> dict[str, list]:
    """不足转向特性 δ-ay 扫掠（底盘开发汇报核心图，讲义 EP11/EP12）。

    沿 gy 0→gy_max 均匀扫描准静态工况。完整版：
        δ_us = (αf − αr)  [轮胎分量]
             + (δ_rs,f − δ_rs,r)  [侧倾转向分量，rate·roll_rad·half]
    compliance steer 项在 compliance 通道另查，不在此伪造。
    输出同时携带分量（us_tire_deg / us_roll_steer_deg）供前端双线叠画。
    """
    from src.api.v3models import QuasiInputs
    half_f = abs(vehicle.front.points["WC"][0])    # mm
    half_r = abs(vehicle.rear.points["WC"][0])
    gy_l, af_l, ar_l, tire_l, rs_l, us_l, roll_l = [], [], [], [], [], [], []
    for i in range(n):
        g = gy_max * i / (n - 1)
        q = QuasiInputs(gy=g, gx=0.0, aero_force_n=0.0, aero_bias=0.5)
        ld = quasi_loads(vehicle, q, mr, rcH, rc_sw, warnings=None,
                         tire=tire, front_tire=front_tire, rear_tire=rear_tire)
        roll_rad = math.radians(ld.roll_deg)
        rs = 0.0
        if roll_steer:
            rs_f = roll_steer.get("front", 0.0) * roll_rad * half_f
            rs_r = roll_steer.get("rear", 0.0) * roll_rad * half_r
            rs = rs_f - rs_r
        tire_us = round(ld.alpha_f_deg - ld.alpha_r_deg, 4) if g >= 0.02 else 0.0
        gy_l.append(round(g, 4))
        af_l.append(ld.alpha_f_deg)
        ar_l.append(ld.alpha_r_deg)
        tire_l.append(tire_us)
        rs_l.append(round(rs, 4))
        us_l.append(round(tire_us + rs, 4))
        roll_l.append(ld.roll_deg)
    return {"gy": gy_l, "alpha_f_deg": af_l, "alpha_r_deg": ar_l,
            "us_tire_deg": tire_l, "us_roll_steer_deg": rs_l,
            "us_angle_deg": us_l, "roll_deg": roll_l}


def _resolve_mr_fb(ax: AxleSpec, points: dict, is_front: bool,
                   warnings: list[str]) -> tuple[float, bool]:
    """MR 三路优先级（F-19/F-67）：显式参数 > mr_at_zero 数值推导 > 分轴常量。

    返回 (mr, 是否回退常量)。回退常量分轴（前 0.75 / 后 0.78——旧实现恒
    0.75 使后轴也吃到前轴常量），且异常原因随 warning 上报（不再静默吞）。

    M5（2026-09-20）**MR 口径分歧显式化**：前端恒定下发自己的扫掠 MR
    （web/js/06-ui-panels.js `motion_ratio: SIM.mrRefF||0.75`，其值是前端真实
    几何扫掠得到的 mr@0，不是占位常量）⇒ 显式分支永远命中，引擎的
    `mr_at_zero` 推导在**生产链路上从未被执行**，两口径的分叉（实测前
    0.47 vs 0.75、后 0.17 vs 0.78，OpenItem-B 摇臂双根分支）因此永久静默。
    本函数现在在命中显式值时**仍然算一遍推导并比对**，相对差 >15% 即上报
    warning——数值行为不变（显式值仍是权威），只是把分叉暴露在响应的
    warnings 里（前端会显示在状态行）。
    """
    if ax.motion_ratio is not None:
        mr = round(float(ax.motion_ratio), 4)
        try:
            derived = round(mr_at_zero(ax, points, False), 4)
        except Exception:  # noqa: BLE001
            derived = None   # 推导失败不影响显式值；兜底告警由无显式分支负责
        if derived:
            rel = abs(mr - derived) / max(mr, derived, 1e-9)
            if rel > 0.15:
                warnings.append(
                    f"MR 口径分歧（{'前' if is_front else '后'}轴）：前端显式 {mr} "
                    f"vs 引擎推导 {derived}（相对差 {rel * 100:.0f}%）→ 取显式值；"
                    f"根因登记 OpenItem-B（摇臂双根分支选择）")
        return mr, False
    try:
        v = round(mr_at_zero(ax, points, False), 4)
        return v, False
    except Exception as exc:  # noqa: BLE001
        c = 0.75 if is_front else 0.78
        warnings.append(f"MR compute failed for {'front' if is_front else 'rear'}: "
                        f"{exc.__class__.__name__} {exc} → 回退常量 {c}")
        return c, True


def solve_chassis(req: ChassisRequest) -> ChassisPoseResponse:
    """整车单点：四角运动学 + 姿态 + 准静态载荷。"""
    t0 = time.perf_counter()
    corners = make_corners(req.vehicle)
    tr = req.travel
    trav = {"FL": tr.fl, "FR": tr.fr, "RL": tr.rl, "RR": tr.rr}
    pose: dict[str, dict] = {}
    warnings: list[str] = []
    statuses: set[str] = set()
    rcH: dict[str, float] = {}
    # MR 链（P2，2026-08-22；F-67 提取模块级）：显式参数 > 引擎数值推导
    # mr_at_zero（rocker 真实三维轴 + strut_attach 对齐后恢复可信）> 前端
    # 同源常量回退（SIM.mrRefF||0.75 / mrRefR||0.78，仅解算异常时使用）。
    mr_f, _fb_f = _resolve_mr_fb(req.vehicle.front, req.vehicle.front.points,
                                 is_front=True, warnings=warnings)
    mr_r, _fb_r = _resolve_mr_fb(req.vehicle.rear, req.vehicle.rear.points,
                                 is_front=False, warnings=warnings)
    mr = {"front": round(mr_f, 4), "rear": round(mr_r, 4)}

    for key in CORNER_KEYS:
        ax = req.vehicle.front if key in ("FL", "FR") else req.vehicle.rear
        c = corners[key]
        m, res, warn = corner_pose(ax, c["points"], trav[key],
                                   req.rack if key in ("FL", "FR") else 0.0, c["left"])
        statuses.add("VALID" if res < 0.02 else "SOLVER_FAILED")
        warnings.extend(warn)
        out = {k: (None if v is None else round(float(v), 6))
               for k, v in m.items() if k != "residual"}
        out["residual"] = round(res, 6)
        pose[key] = out
        if m["rc_h"] is not None:
            rcH[key] = float(m["rc_h"])

    rc_sw = {"front": axle_rc_sweep(req.vehicle.front),
             "rear": axle_rc_sweep(req.vehicle.rear)}
    # 守恒记账检查（2026-08-22）：hs 与 hcg 是独立输入，若
    # (mS·hs + mU·hu)/mT ≠ hcg，轴转移之和与整车力矩公式不严格闭合（第 9 讲发现）。
    v_ = req.vehicle
    h_weighted = (v_.sprung_mass_kg * v_.hs_mm
                  + v_.front.unsprung_kg * 2 * v_.front.tire_radius
                  + v_.rear.unsprung_kg * 2 * v_.rear.tire_radius) / v_.mass_kg
    if abs(h_weighted - v_.hcg_mm) > 20.0:
        warnings.append(f"hs/hcg 记账不自洽：加权高度 {h_weighted:.0f}mm vs hcg "
                        f"{v_.hcg_mm:.0f}mm（载荷转移之和与整车公式将有偏差）")
    loads = quasi_loads(req.vehicle, req.quasi, mr, rcH, rc_sw, warnings=warnings,
                        tire=req.tire, front_tire=req.front_tire, rear_tire=req.rear_tire)
    us_curve = _us_curve(req.vehicle, req.tire, mr, rcH, rc_sw,
                         roll_steer=_roll_steer_rate(req.vehicle),
                         front_tire=req.front_tire, rear_tire=req.rear_tire)
    attitude = _attitude(trav, req.vehicle)
    return ChassisPoseResponse(
        status="SOLVER_FAILED" if "SOLVER_FAILED" in statuses else "VALID",
        ms=(time.perf_counter() - t0) * 1000.0,
        pose=pose, attitude=attitude, loads=loads, mr=mr, us_curve=us_curve,
        warnings=list(dict.fromkeys(warnings))[:8],
    )


def _attitude(trav: dict[str, float], vehicle: VehicleSpec) -> dict[str, float]:
    """由四轮轮跳推导整车姿态（heave/roll/pitch，同 core/models derived_pose）。"""
    t = trav
    heave = (t["FL"] + t["FR"] + t["RL"] + t["RR"]) / 4.0
    track_avg = (abs(vehicle.front.points["WC"][0]) * 2
                 + abs(vehicle.rear.points["WC"][0]) * 2) / 2.0
    roll = math.degrees(math.atan2(((t["FL"] + t["RL"]) - (t["FR"] + t["RR"])) / 2.0,
                                   track_avg))
    pitch = math.degrees(math.atan2(((t["FL"] + t["FR"]) - (t["RL"] + t["RR"])) / 2.0,
                                    vehicle.wheelbase_mm))
    return {"heave_mm": round(heave, 4), "roll_deg": round(roll, 4),
            "pitch_deg": round(pitch, 4)}


def _merged_status(ss: set[str]) -> str:
    return "SOLVER_FAILED" if "SOLVER_FAILED" in ss else "VALID"


def sweep_bump(req: ChassisRequest) -> ChassisSweepResponse:
    """整车平行轮跳扫掠：四轮同向 ±travel。"""
    from src.metrics.kandc import bump_steer_deg_per_25, camber_gain_deg_per_25

    t0 = time.perf_counter()
    corners = make_corners(req.vehicle)
    xs = np.linspace(req.sweep.min, req.sweep.max, req.sweep.n)
    curves: dict[str, list] = {"travel": [round(float(v), 4) for v in xs]}
    statuses: set[str] = set()
    warnings: list[str] = []
    for t in xs:
        for key in CORNER_KEYS:
            ax = req.vehicle.front if key in ("FL", "FR") else req.vehicle.rear
            c = corners[key]
            m, res, warn = corner_pose(ax, c["points"], float(t), 0.0, c["left"])
            statuses.add("VALID" if res < 0.02 else "SOLVER_FAILED")
            warnings.extend(warn)
            for kk in ("cam", "toe"):
                curves.setdefault(f"{kk}_{key}", []).append(round(float(m[kk]), 6))
    gains: dict[str, float] = {}
    for side, key in (("front", "FR"), ("rear", "RR")):
        gains[f"camber_gain_{side}"] = camber_gain_deg_per_25(
            curves[f"cam_{key}"], curves["travel"], at=0.0)
        gains[f"bump_steer_{side}"] = bump_steer_deg_per_25(
            curves[f"toe_{key}"], curves["travel"], at=0.0)
    return ChassisSweepResponse(
        case="bump", status=_merged_status(statuses),
        ms=(time.perf_counter() - t0) * 1000.0,
        curves=curves, gains=gains, warnings=list(dict.fromkeys(warnings))[:8],
    )


def sweep_roll(req: ChassisRequest) -> ChassisSweepResponse:
    """整车侧倾扫掠：左轮 −t / 右轮 +t（前后同幅）。"""
    t0 = time.perf_counter()
    corners = make_corners(req.vehicle)
    xs = np.linspace(req.sweep.min, req.sweep.max, req.sweep.n)
    curves: dict[str, list] = {"travel": [], "roll_deg": []}
    statuses: set[str] = set()
    warnings: list[str] = []
    track_avg = (abs(req.vehicle.front.points["WC"][0]) * 2
                 + abs(req.vehicle.rear.points["WC"][0]) * 2) / 2.0
    for t in xs:
        roll_deg = math.degrees(math.atan2(2.0 * t, track_avg))
        curves["travel"].append(round(float(t), 4))
        curves["roll_deg"].append(round(float(roll_deg), 5))
        for key, tt in (("FL", -t), ("FR", t), ("RL", -t), ("RR", t)):
            ax = req.vehicle.front if key in ("FL", "FR") else req.vehicle.rear
            c = corners[key]
            m, res, warn = corner_pose(ax, c["points"], float(tt), 0.0, c["left"])
            statuses.add("VALID" if res < 0.02 else "SOLVER_FAILED")
            warnings.extend(warn)
            for kk in ("cam", "toe"):
                curves.setdefault(f"{kk}_{key}", []).append(round(float(m[kk]), 6))
    gains: dict[str, float] = {}
    rd = curves["roll_deg"]
    if rd and abs(rd[-1] - rd[0]) > 1e-9:
        for side, key in (("front", "FR"), ("rear", "RR")):
            gains[f"roll_camber_gain_{side}"] = round(float(
                _slope(curves[f"cam_{key}"], rd, 0.0)), 6)
            gains[f"roll_steer_{side}"] = round(float(
                _slope(curves[f"toe_{key}"], rd, 0.0)), 6)
    return ChassisSweepResponse(
        case="roll", status=_merged_status(statuses),
        ms=(time.perf_counter() - t0) * 1000.0,
        curves=curves, gains=gains, warnings=list(dict.fromkeys(warnings))[:8],
    )


def sweep_steer(req: ChassisRequest) -> ChassisSweepResponse:
    """整车转向扫掠：rack 位移扫描（前轴两轮；后轮 rack=0）。

    gains 额外输出转向外倾增益分解（讲义 EP04×EP06：Caster 转向时给外轮
    负 camber、KPI 反向夺走；@最大转向角处：合成 ≈ −caster·sin δ + kpi·(1−cos δ)
    + 残差（连杆几何/摆臂高阶效应）。合成值来自真实机构求解曲线。
    """
    t0 = time.perf_counter()
    corners = make_corners(req.vehicle)
    xs = np.linspace(req.sweep.min, req.sweep.max, req.sweep.n)
    curves: dict[str, list] = {"rack": [round(float(v), 4) for v in xs]}
    statuses: set[str] = set()
    warnings: list[str] = []
    for rk in xs:
        for key in ("FL", "FR"):
            ax = req.vehicle.front
            c = corners[key]
            m, res, warn = corner_pose(ax, c["points"], 0.0, float(rk), c["left"])
            statuses.add("VALID" if res < 0.02 else "SOLVER_FAILED")
            warnings.extend(warn)
            for kk in ("cam", "toe", "cast", "kpi"):
                curves.setdefault(f"{kk}_{key}", []).append(round(float(m[kk]), 6))
    gains: dict[str, float] = {}
    if len(xs) >= 3:
        gains["steer_toe_gain_deg_per_mm"] = round(
            float(np.interp(0.0 + 2.0, xs, curves["toe_FR"])
                  - np.interp(0.0 - 2.0, xs, curves["toe_FR"])) / 4.0, 6)
        # 转向外倾增益分解（δ 用内轮 toe 相对直行的变化近似转向角）
        toe0 = float(np.interp(0.0, xs, curves["toe_FR"]))
        cam0 = float(np.interp(0.0, xs, curves["cam_FR"]))
        deltas = [v - toe0 for v in curves["toe_FR"]]
        imax = int(np.argmax(np.abs(deltas)))
        dmax = deltas[imax]
        cast0 = float(np.interp(0.0, xs, curves["cast_FR"]))
        kpi0 = float(np.interp(0.0, xs, curves["kpi_FR"]))
        total = curves["cam_FR"][imax] - cam0
        d_rad = math.radians(abs(dmax))
        caster_term = -cast0 * math.sin(d_rad)
        kpi_term = kpi0 * (1.0 - math.cos(d_rad))
        gains["steer_camber_gain_deg_per_deg"] = round(
            float(_slope(curves["cam_FR"], deltas, 0.0)), 6)
        gains["steer_camber_total_at_max_deg"] = round(total, 4)
        gains["steer_camber_caster_at_max_deg"] = round(caster_term, 4)
        gains["steer_camber_kpi_at_max_deg"] = round(kpi_term, 4)
        gains["steer_camber_residual_at_max_deg"] = round(
            total - caster_term - kpi_term, 4)
    return ChassisSweepResponse(
        case="steer", status=_merged_status(statuses),
        ms=(time.perf_counter() - t0) * 1000.0,
        curves=curves, gains=gains, warnings=list(dict.fromkeys(warnings))[:8],
    )
