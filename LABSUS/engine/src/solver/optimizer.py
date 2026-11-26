"""多目标有界悬架与底盘联合优化器（Phase 2 · Route A Python 重数值计算）。

支持两类耦合变量：
1. 硬点坐标自由度（如 RACK_Z / TRO_Z / LCA_F_Z / UCA_F_Z 或带 front./rear. 前缀）；
2. 可选底盘刚度参数（k_s_front/rear, arb_d_front/rear, third_k_front/rear）。

算法：
- 对每个权衡权重系数 λ_kin（扫描 `n_pareto` 个主/次目标配比），在严格约束界内运行
  `scipy.optimize.minimize(..., method="Powell")`（自带运动学收敛残差硬惩罚）；
- 过滤非支配解构造帕累托前沿 `pareto`，并选取归一化综合最优折中解（Knee point）
  返回高精度复算后的指标与硬点/底盘变更量。
"""
from __future__ import annotations

import copy
import math
import time
from dataclasses import dataclass

import numpy as np
from scipy.optimize import minimize

from src.api import chassis as chassis_api
from src.api import v3models, v3service
from src.solver.mechanism.solver import solve_pose

_COORD_IDX = {"X": 0, "Y": 1, "Z": 2}

# 底盘级变量名 -> (作用域, 字段, 默认下界, 默认上界)
_CHASSIS_VAR_META: dict[str, tuple[str, str, float, float]] = {
    "k_s_front": ("front", "spring_rate", 15.0, 260.0),
    "k_s_rear": ("rear", "spring_rate", 15.0, 260.0),
    "arb_d_front": ("front", "arb_d", 0.0, 45.0),
    "arb_d_rear": ("rear", "arb_d", 0.0, 45.0),
    "third_k_front": ("front", "third_k", 0.0, 350.0),
    "third_k_rear": ("rear", "third_k", 0.0, 350.0),
    "brk_f": ("vehicle", "brk_f", 0.45, 0.85),
}


@dataclass(frozen=True)
class _VarBinding:
    name: str
    kind: str  # "hp" | "chassis"
    axis: str  # "front" | "rear" | "vehicle"
    key: str   # hardpoint key or chassis field
    idx: int   # 0/1/2 for hp, 0 otherwise
    base: float
    lo: float
    hi: float


def _parse_var_binding(var_name: str, req: v3models.OptimizeRequest, base_pts_f: dict, base_pts_r: dict) -> _VarBinding:
    """解析单个优化变量名与有界约束（硬点或底盘刚度/制动分配参数）。"""
    if var_name in _CHASSIS_VAR_META:
        axis, field_key, def_lo, def_hi = _CHASSIS_VAR_META[var_name]
        if field_key == "brk_f":
            base = float(req.brk_f if req.brk_f is not None else 0.60)
            lo, hi = (req.bounds or {}).get(var_name, (def_lo, def_hi))
            return _VarBinding(var_name, "chassis", "vehicle", "brk_f", 0, base, float(lo), float(hi))
        if req.vehicle is None:
            raise ValueError(f"variable {var_name!r} requires 'vehicle' specification")
        ax_spec = req.vehicle.front if axis == "front" else req.vehicle.rear
        if field_key == "third_k" and ax_spec.arch == "direct":
            raise ValueError(f"{var_name!r} disallowed on 'direct' coilover axle ({axis})")
        if field_key == "spring_rate":
            base = float(ax_spec.spring_rate)
        elif field_key == "arb_d":
            base = float(ax_spec.arb.d)
        else:
            base = float(ax_spec.third_element.k_heave_n_mm if ax_spec.third_element else 0.0)
        lo, hi = (req.bounds or {}).get(var_name, (def_lo, def_hi))
        return _VarBinding(var_name, "chassis", axis, field_key, 0, base, float(lo), float(hi))

    if "." in var_name:
        axis, token = var_name.split(".", 1)
        if axis not in ("front", "rear"):
            raise ValueError(f"invalid axis prefix in variable {var_name!r}")
    else:
        axis, token = req.axis, var_name

    if "_" not in token:
        raise ValueError(f"unsupported variable {var_name!r}: expected '<HP>_<X|Y|Z>' or chassis key")
    hp_key, coord_ch = token.rsplit("_", 1)
    if coord_ch not in _COORD_IDX or hp_key not in v3models.DWB_KEYS:
        raise ValueError(f"unsupported hardpoint variable {var_name!r}")

    pts = base_pts_f if axis == "front" else base_pts_r
    ci = _COORD_IDX[coord_ch]
    base = float(pts[hp_key][ci])
    lo, hi = (req.bounds or {}).get(var_name, (base - req.bound_mm, base + req.bound_mm))
    return _VarBinding(var_name, "hp", axis, hp_key, ci, base, float(lo), float(hi))


def _eval_kinematics(
    points: dict[str, list[float]],
    arch: str,
    tire_radius: float,
    design: v3models.DesignSpec,
    sweep_lim: tuple[float, float],
    n_pts: int = 5,
) -> dict[str, float]:
    """在指定行程区间评估单轴几何指标（快速 5 点用于寻优，9 点用于复核）。"""
    travels = np.linspace(float(sweep_lim[0]), float(sweep_lim[1]), n_pts)
    cams: list[float] = []
    toes: list[float] = []
    rcs: list[float | None] = []
    dmps: list[float] = []
    max_resid = 0.0
    anti0 = 0.0
    m0 = None

    for tr in travels:
        mech = v3service._new_mech(points, arch=arch)
        rep = solve_pose(mech, float(tr), 0.0)
        max_resid = max(max_resid, float(rep.residual))
        pm = v3service.pose_metrics(mech, tire_radius, design, arch=arch)
        cams.append(float(pm["cam"]))
        toes.append(float(pm["toe"]))
        rcs.append(float(pm["rc_h"]) if pm.get("rc_h") is not None else None)
        dmps.append(float(pm["damper"]))
        if abs(tr) < 1e-6:
            m0 = pm

    if m0 is None:
        mech0 = v3service._new_mech(points, arch=arch)
        rep0 = solve_pose(mech0, 0.0, 0.0)
        max_resid = max(max_resid, float(rep0.residual))
        m0 = v3service.pose_metrics(mech0, tire_radius, design, arch=arch)

    anti_key = "anti_dive" if "anti_dive" in m0 else "anti"
    anti0 = float(m0.get(anti_key) or 0.0)
    span = float(travels[-1] - travels[0]) or 1.0
    scale = 25.0 / span
    camber_gain = (cams[-1] - cams[0]) * scale
    bump_steer = (toes[-1] - toes[0]) * scale
    toe0 = float(m0["toe"])
    toe_rms = float(math.sqrt(sum((t - toe0) ** 2 for t in toes) / len(toes)))
    rc_valid = [r for r in rcs if r is not None and math.isfinite(r)]
    rc_h0 = float(m0["rc_h"]) if m0.get("rc_h") is not None else (rc_valid[0] if rc_valid else 0.0)
    rc_mig = float(max(rc_valid) - min(rc_valid)) if len(rc_valid) >= 2 else 0.0
    mr0 = float(-(dmps[-1] - dmps[0]) / span)

    return {
        "valid": 1.0 if max_resid < 0.05 else 0.0,
        "kin_residual": max_resid,
        "bump_steer_deg_25": bump_steer,
        "toe_rms_deg": toe_rms,
        "camber_gain_deg_25": camber_gain,
        "rc_h_mm": rc_h0,
        "rc_migration_mm": rc_mig,
        "mr0": mr0,
        "anti_pct": anti0,
    }


def _apply_vector(
    x: np.ndarray,
    bindings: list[_VarBinding],
    base_pts_f: dict[str, list[float]],
    base_pts_r: dict[str, list[float]],
    base_veh: v3models.VehicleSpec | None,
) -> tuple[dict[str, list[float]], dict[str, list[float]], v3models.VehicleSpec | None, dict[str, float]]:
    pts_f = copy.deepcopy(base_pts_f)
    pts_r = copy.deepcopy(base_pts_r)
    chassis_vals: dict[str, float] = {}

    for val, b in zip(x, bindings):
        v = float(np.clip(val, b.lo, b.hi))
        if b.kind == "hp":
            target_pts = pts_f if b.axis == "front" else pts_r
            target_pts[b.key][b.idx] = v
        else:
            chassis_vals[b.name] = v

    if base_veh is None:
        return pts_f, pts_r, None, chassis_vals

    veh = base_veh.model_copy(deep=True)
    veh.front.points = pts_f
    veh.rear.points = pts_r
    for b in bindings:
        if b.kind != "chassis" or b.key == "brk_f":
            continue
        v = chassis_vals[b.name]
        ax_spec = veh.front if b.axis == "front" else veh.rear
        if b.key == "spring_rate":
            ax_spec.spring_rate = v
        elif b.key == "arb_d":
            ax_spec.arb.d = v
        elif b.key == "third_k":
            if ax_spec.third_element is None:
                ax_spec.third_element = v3models.ThirdElementSpec(enabled=v > 0.0, k_heave_n_mm=v)
            else:
                ax_spec.third_element.enabled = v > 0.0
                ax_spec.third_element.k_heave_n_mm = v
    return pts_f, pts_r, veh, chassis_vals


def _eval_full(
    x: np.ndarray,
    bindings: list[_VarBinding],
    req: v3models.OptimizeRequest,
    base_pts_f: dict[str, list[float]],
    base_pts_r: dict[str, list[float]],
    n_sweep: int,
    rc_sw_cache: dict[str, dict] | None = None,
) -> dict[str, float]:
    pts_f, pts_r, veh, ch_vals = _apply_vector(x, bindings, base_pts_f, base_pts_r, req.vehicle)
    axis_pts = pts_f if req.axis == "front" else pts_r
    tire_r = req.tire_radius
    arch = req.arch
    design = req.design
    if veh is not None:
        ax_spec = veh.front if req.axis == "front" else veh.rear
        tire_r = float(ax_spec.tire_radius)
        arch = ax_spec.arch
        design = v3models.DesignSpec(camber_deg=ax_spec.camber_deg, toe_deg=ax_spec.toe_deg)
    m = _eval_kinematics(axis_pts, arch, tire_r, design, req.sweep_lim_mm, n_pts=n_sweep)

    if veh is not None and m.get("valid", 0.0) >= 0.5:
        try:
            w_tmp: list[str] = []
            # 若优化变量含硬点，失效该轴缓存并允许重新推导 mr_at_zero
            hp_axes = {b.axis for b in bindings if b.kind == "hp"}
            if "front" in hp_axes:
                veh.front.motion_ratio = None
            if "rear" in hp_axes:
                veh.rear.motion_ratio = None
            mr_f, _ = chassis_api._resolve_mr_fb(veh.front, veh.front.points, is_front=True, warnings=w_tmp)
            mr_r, _ = chassis_api._resolve_mr_fb(veh.rear, veh.rear.points, is_front=False, warnings=w_tmp)
            mr = {"front": mr_f, "rear": mr_r}
            if rc_sw_cache is not None:
                sw_f = rc_sw_cache["front"] if "front" not in hp_axes else chassis_api.axle_rc_sweep(veh.front)
                sw_r = rc_sw_cache["rear"] if "rear" not in hp_axes else chassis_api.axle_rc_sweep(veh.rear)
            else:
                sw_f = chassis_api.axle_rc_sweep(veh.front)
                sw_r = chassis_api.axle_rc_sweep(veh.rear)
            rc_f = float(np.interp(0.0, sw_f["travel"], [v if v is not None else 45.0 for v in sw_f["rc_h"]]))
            rc_r = float(np.interp(0.0, sw_r["travel"], [v if v is not None else 65.0 for v in sw_r["rc_h"]]))
            q = v3models.QuasiInputs(gy=1.2, gx=0.0, aero_force_n=0.0, aero_bias=0.5)
            ld = chassis_api.quasi_loads(veh, q, mr, {"FR": rc_f, "RR": rc_r}, {"front": sw_f, "rear": sw_r})
            m["tlltd_pct"] = float(ld.tlltd_pct)
            m["roll_grad_deg_per_g"] = float(ld.roll_grad_deg_per_g)
            m["jacking_heave_mm"] = float(ld.jacking_heave_mm)
            m["us_grad_deg_per_g"] = float(ld.us_grad_deg_per_g)
            if "brk_f" in ch_vals:
                q_brk = v3models.QuasiInputs(gy=0.0, gx=-1.0, aero_force_n=0.0, aero_bias=0.5)
                ld_brk = chassis_api.quasi_loads(
                    veh, q_brk, mr, {"FR": rc_f, "RR": rc_r}, {"front": sw_f, "rear": sw_r}
                )
                fz_tot = sum(float(v) for v in ld_brk.fz.values())
                fz_front = float(ld_brk.fz.get("FL", 0.0)) + float(ld_brk.fz.get("FR", 0.0))
                ideal_brk = fz_front / max(1.0, fz_tot)
                m["brk_f"] = float(ch_vals["brk_f"])
                m["ideal_brk_f"] = ideal_brk
                m["brake_balance_err"] = abs(m["brk_f"] - ideal_brk)
        except Exception:
            m["valid"] = 0.0
    elif "brk_f" in ch_vals:
        brk_v = float(ch_vals["brk_f"])
        tgt_b = float(req.targets.brake_balance_target) if req.targets.brake_balance_target is not None else 0.62
        m["brk_f"] = brk_v
        m["ideal_brk_f"] = tgt_b
        m["brake_balance_err"] = abs(brk_v - tgt_b)
    return m


def _costs(
    m: dict[str, float],
    targets: v3models.OptimizeTargets,
    weights: dict[str, float],
) -> tuple[float, float]:
    """返回 (主运动学目标代价 cost_kin, 次级/底盘稳定平衡代价 cost_secondary)。"""
    if m.get("valid", 0.0) < 0.5:
        pen = 1e6 + 1e4 * m.get("kin_residual", 10.0)
        return pen, pen

    w_bs = float(weights.get("bump_steer", 120.0))
    w_rc = float(weights.get("rc_h", 1.2))
    w_cg = float(weights.get("camber_gain", 40.0))
    w_anti = float(weights.get("anti", 0.15))
    w_mig = float(weights.get("rc_migration", 0.30))
    w_tlltd = float(weights.get("tlltd", 2.0))
    w_rollg = float(weights.get("roll_grad", 60.0))
    w_jack = float(weights.get("jacking", 0.5))
    w_brk = float(weights.get("brake_balance", 400.0))

    e_bs = m["bump_steer_deg_25"] - targets.bump_steer_deg_25
    c_kin = w_bs * (e_bs * e_bs + 0.35 * m["toe_rms_deg"] ** 2)
    if targets.rc_h_mm is not None:
        c_kin += w_rc * (m["rc_h_mm"] - targets.rc_h_mm) ** 2
    if targets.camber_gain_deg_25 is not None:
        c_kin += w_cg * (m["camber_gain_deg_25"] - targets.camber_gain_deg_25) ** 2
    if targets.anti_pct is not None:
        c_kin += w_anti * (m["anti_pct"] - targets.anti_pct) ** 2

    c_sec = w_mig * (m["rc_migration_mm"] - targets.rc_migration_mm) ** 2
    if targets.tlltd_pct is not None and "tlltd_pct" in m:
        c_sec += w_tlltd * (m["tlltd_pct"] - targets.tlltd_pct) ** 2
    if targets.roll_grad_deg_per_g is not None and "roll_grad_deg_per_g" in m:
        c_sec += w_rollg * (m["roll_grad_deg_per_g"] - targets.roll_grad_deg_per_g) ** 2
    if targets.jacking_heave_mm is not None and "jacking_heave_mm" in m:
        c_sec += w_jack * (m["jacking_heave_mm"] - targets.jacking_heave_mm) ** 2
    if "brk_f" in m:
        brk_tgt = (
            targets.brake_balance_target
            if targets.brake_balance_target is not None
            else m.get("ideal_brk_f", 0.62)
        )
        c_sec += w_brk * (m["brk_f"] - float(brk_tgt)) ** 2
    return float(c_kin), float(c_sec)


def run_multi_objective_optimize(req: v3models.OptimizeRequest) -> v3models.OptimizeResponse:
    """执行多目标约束优化并构造帕累托前沿。"""
    t0 = time.perf_counter()
    if req.vehicle is not None:
        base_pts_f = copy.deepcopy(req.vehicle.front.points)
        base_pts_r = copy.deepcopy(req.vehicle.rear.points)
    else:
        base_f = copy.deepcopy(req.points or v3service.DEFAULT_DWB_POINTS)
        base_pts_f, base_pts_r = base_f, copy.deepcopy(base_f)

    bindings = [_parse_var_binding(vn, req, base_pts_f, base_pts_r) for vn in req.variables]
    x0 = np.array([b.base for b in bindings], float)
    lo_arr = np.array([b.lo for b in bindings], float)
    span_arr = np.array([max(1e-9, b.hi - b.lo) for b in bindings], float)
    u0 = np.clip((x0 - lo_arr) / span_arr, 0.0, 1.0)
    u_bounds = [(0.0, 1.0)] * len(bindings)
    # 混合尺度（硬点 mm / 弹簧 N/mm / 制动力比 0.45..0.85）在 [0,1] 归一空间寻优，避免单步过冲边界

    def _u_to_x(u_vec: np.ndarray) -> np.ndarray:
        return np.clip(lo_arr + np.asarray(u_vec, float) * span_arr, lo_arr, lo_arr + span_arr)

    rc_sw_cache = None
    if req.vehicle is not None:
        hp_axes = {b.axis for b in bindings if b.kind == "hp"}
        rc_sw_cache = {
            "front": {} if "front" in hp_axes else chassis_api.axle_rc_sweep(req.vehicle.front),
            "rear": {} if "rear" in hp_axes else chassis_api.axle_rc_sweep(req.vehicle.rear),
        }

    before_metrics = _eval_full(x0, bindings, req, base_pts_f, base_pts_r, n_sweep=7, rc_sw_cache=rc_sw_cache)
    b_ck, b_cs = _costs(before_metrics, req.targets, req.weights)

    eval_count = 0
    weights_grid = np.linspace(0.85, 0.25, req.n_pareto) if req.n_pareto > 1 else np.array([0.70])
    per_run_fev = max(35, int(req.max_evals // len(weights_grid)))

    candidates: list[dict] = []
    # 基准点作为可行参考备选
    candidates.append({
        "label": "baseline",
        "weight_kin": 1.0,
        "x": x0.copy(),
        "metrics": before_metrics,
        "cost_kin": b_ck,
        "cost_secondary": b_cs,
    })

    for idx_w, w_kin in enumerate(weights_grid):
        w_sec = 1.0 - float(w_kin)

        def _obj(u_vec: np.ndarray, _wk=float(w_kin), _ws=w_sec) -> float:
            nonlocal eval_count
            xc = _u_to_x(u_vec)
            m_cur = _eval_full(xc, bindings, req, base_pts_f, base_pts_r, n_sweep=5, rc_sw_cache=rc_sw_cache)
            eval_count += 1
            ck, cs = _costs(m_cur, req.targets, req.weights)
            return _wk * ck + _ws * cs

        res = minimize(
            _obj,
            u0,
            method="Powell",
            bounds=u_bounds,
            options={"maxfev": per_run_fev, "xtol": 5e-3, "ftol": 1e-3},
        )
        x_best_run = _u_to_x(res.x)
        m_hi = _eval_full(x_best_run, bindings, req, base_pts_f, base_pts_r, n_sweep=7, rc_sw_cache=rc_sw_cache)
        ck_hi, cs_hi = _costs(m_hi, req.targets, req.weights)
        candidates.append({
            "label": f"pareto_{idx_w + 1}",
            "weight_kin": round(float(w_kin), 3),
            "x": x_best_run,
            "metrics": m_hi,
            "cost_kin": ck_hi,
            "cost_secondary": cs_hi,
        })

    # 筛选非支配解（Pareto front on (cost_kin, cost_secondary)）
    valid_cands = [c for c in candidates if c["metrics"].get("valid", 0.0) >= 0.5]
    if not valid_cands:
        return v3models.OptimizeResponse(
            status="SOLVER_FAILED",
            axis=req.axis,
            ms=(time.perf_counter() - t0) * 1000.0,
            evals=eval_count,
            before_metrics={k: round(float(v), 6) for k, v in before_metrics.items()},
            after_metrics={k: round(float(v), 6) for k, v in before_metrics.items()},
            best_points=base_pts_f if req.axis == "front" else base_pts_r,
            warnings=["no kinematically valid candidate found within bounds"],
        )

    front: list[dict] = []
    for c in valid_cands:
        dominated = any(
            (other is not c)
            and other["cost_kin"] <= c["cost_kin"] + 1e-9
            and other["cost_secondary"] <= c["cost_secondary"] + 1e-9
            and (other["cost_kin"] < c["cost_kin"] - 1e-9 or other["cost_secondary"] < c["cost_secondary"] - 1e-9)
            for other in valid_cands
        )
        if not dominated:
            # 去重相近向量
            if not any(float(np.linalg.norm(c["x"] - f["x"])) < 1e-3 for f in front):
                front.append(c)

    if not front:
        front = [min(valid_cands, key=lambda c: c["cost_kin"] + c["cost_secondary"])]

    front.sort(key=lambda c: c["cost_kin"])
    # 选取归一化综合折中（Knee）解
    ck_max = max(c["cost_kin"] for c in front) or 1.0
    cs_max = max(c["cost_secondary"] for c in front) or 1.0
    best = min(
        front,
        key=lambda c: 0.7 * (c["cost_kin"] / ck_max) + 0.3 * (c["cost_secondary"] / cs_max),
    )

    pts_f_out, pts_r_out, _, ch_out = _apply_vector(best["x"], bindings, base_pts_f, base_pts_r, req.vehicle)
    best_pts = pts_f_out if req.axis == "front" else pts_r_out
    deltas_best = {b.name: round(float(val - b.base), 4) for val, b in zip(best["x"], bindings)}

    pareto_out: list[v3models.OptimizeCandidate] = []
    for c in front:
        vars_d = {b.name: round(float(val), 4) for val, b in zip(c["x"], bindings)}
        dlt_d = {b.name: round(float(val - b.base), 4) for val, b in zip(c["x"], bindings)}
        pareto_out.append(v3models.OptimizeCandidate(
            label=c["label"],
            weight_kin=float(c["weight_kin"]),
            variables=vars_d,
            deltas=dlt_d,
            metrics={k: round(float(v), 6) for k, v in c["metrics"].items()},
            cost_kin=round(float(c["cost_kin"]), 6),
            cost_secondary=round(float(c["cost_secondary"]), 6),
            total_cost=round(float(c["cost_kin"] + c["cost_secondary"]), 6),
        ))

    return v3models.OptimizeResponse(
        status="VALID",
        axis=req.axis,
        ms=round((time.perf_counter() - t0) * 1000.0, 2),
        evals=eval_count,
        before_metrics={k: round(float(v), 6) for k, v in before_metrics.items()},
        after_metrics={k: round(float(v), 6) for k, v in best["metrics"].items()},
        best_points=best_pts,
        best_chassis={k: round(float(v), 4) for k, v in ch_out.items()},
        deltas=deltas_best,
        pareto=pareto_out,
        warnings=[],
    )
