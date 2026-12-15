"""Phase 2 tests: 2.1 6-DOF bushing moment/kR-unit alignment & 2.2 multi-objective optimizer."""
from __future__ import annotations

import copy
import math
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

ENGINE_DIR = Path(__file__).resolve().parents[1]
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

from server import app  # noqa: E402

from src.api import v3models, v3service  # noqa: E402
from src.components.bushing import Bushing6DOF, Curve  # noqa: E402
from src.solver.compliance import solve_compliance, solve_compliance_full  # noqa: E402
from src.solver.forces import QSLoad  # noqa: E402
from tests.test_kc_parity import _js  # noqa: E402

client = TestClient(app)


# ── Phase 2.1: 6-DOF bushing unit alignment + external moment equilibrium ─────

def test_phase2_bushing_kr_unit_deg_vs_rad_conversion() -> None:
    pts = v3service.DEFAULT_DWB_POINTS
    spec_deg = v3models.BushingSpec(
        name="bLCA", node="LCA_F", kT=[500.0] * 3, kR=[80000.0] * 3, kr_unit="deg"
    )
    spec_rad = v3models.BushingSpec(
        name="bLCA", node="LCA_F", kT=[500.0] * 3, kR=[80000.0 * (180.0 / math.pi)] * 3, kr_unit="rad"
    )
    b_deg = v3service.make_bushings([spec_deg], pts)["bLCA"]
    b_rad = v3service.make_bushings([spec_rad], pts)["bLCA"]
    for i in range(3):
        assert b_deg._fR[i][1](0.0) == pytest.approx(b_rad._fR[i][1](0.0), rel=1e-9)


def test_phase2_6dof_moment_compliance_and_rotational_transfer() -> None:
    pts = copy.deepcopy(v3service.DEFAULT_DWB_POINTS)
    mech = v3service._new_mech(pts, arch="pushrod")

    # Pure 6-DOF moment injection on CH1 bushing -> solves rx/ry/rz cleanly
    b_ch1 = Bushing6DOF(
        name="bCH1",
        anchor=np.asarray(pts["LCA_F"], float),
        kT=[Curve("linear", k=500.0)] * 3,
        kR=[Curve("linear", k=4e6)] * 3,
        cT=[0.0] * 3,
        cR=[0.0] * 3,
        preload=np.zeros(6),
    )
    b_ch1.member_nodes = ["CH1"]
    b_ch1.member_p0 = {"CH1": np.asarray(pts["LCA_F"], float)}

    res6 = solve_compliance(
        mech,
        bushings={"bCH1": b_ch1},
        load=np.array([0.0, 500.0, 0.0, 40000.0, -20000.0, 80000.0]),
        travel=0.0,
        rack=0.0,
    )
    assert res6.status == "VALID"
    assert res6.delta["bCH1"][3] == pytest.approx(40000.0 / 4e6, rel=1e-4)
    assert res6.delta["bCH1"][5] == pytest.approx(80000.0 / 4e6, rel=1e-4)

    # Full corner compliance with rotational_compliance=True carries m_hub on active bushings
    bush_pair = v3service.make_bushings(
        [
            v3models.BushingSpec(name="bF", node="LCA_F", kT=[1200.0] * 3, kR=[8e4] * 3, kr_unit="deg"),
            v3models.BushingSpec(name="bR", node="LCA_R", kT=[1200.0] * 3, kR=[8e4] * 3, kr_unit="deg"),
        ],
        pts,
    )
    case = QSLoad(fx=0.0, fy=1500.0, fz=2500.0, mx=0.0, my=0.0, mz=50000.0)
    res_rot = solve_compliance_full(
        v3service._new_mech(pts, arch="pushrod"),
        bushings=bush_pair,
        case=case,
        travel=0.0,
        rack=0.0,
        rotational_compliance=True,
    )
    assert np.linalg.norm(res_rot.delta["bF"][3:6]) > 1e-4
    # (-R k) × (Fy j) = +R * Fy i -> +325 * 1500 N·mm
    assert res_rot.bush_loads["bF"][3] + res_rot.bush_loads["bR"][3] == pytest.approx(+325.0 * 1500.0, rel=1e-3)


def test_phase2_kandc_api_rotational_compliance_flag() -> None:
    r = client.post(
        "/api/v3/kandc/compliance",
        json={
            "compliance_axis": "fy",
            "sweep": {"min": -1000.0, "max": 1000.0, "n": 5},
            "bushings": [
                {"name": "bF", "node": "LCA_F", "kT": [800.0, 800.0, 800.0], "kR": [8e4, 8e4, 8e4], "kr_unit": "deg"}
            ],
            "rotational_compliance": True,
        },
    )
    assert r.status_code == 200
    d = r.json()
    assert d["status"] in ("VALID", "APPROXIMATE")
    assert d["bushing_deltas"] is not None
    assert abs(d["bushing_deltas"]["bF"][3]) > 1e-4


# ── Phase 2.2: Python Multi-Objective Global Optimizer API ───────────────────

def test_phase2_optimizer_reduces_bump_steer_with_pareto_frontier() -> None:
    pts = copy.deepcopy(v3service.DEFAULT_DWB_POINTS)
    # Deliberately perturb RACK_Z by +12 mm to create strong bump steer
    pts["RACK"][2] += 12.0
    r = client.post(
        "/api/v3/chassis/optimize",
        json={
            "axis": "front",
            "points": pts,
            "arch": "pushrod",
            "variables": ["RACK_Z", "TRO_Z", "UCA_F_Z"],
            "bound_mm": 16.0,
            "targets": {"bump_steer_deg_25": 0.0, "rc_h_mm": 40.0},
            "max_evals": 90,
            "n_pareto": 4,
        },
    )
    assert r.status_code == 200
    res = r.json()
    assert res["status"] == "VALID"
    assert abs(res["after_metrics"]["bump_steer_deg_25"]) < abs(res["before_metrics"]["bump_steer_deg_25"]) * 0.5
    assert len(res["pareto"]) >= 1
    assert abs(res["deltas"]["RACK_Z"]) <= 16.0001


def test_phase2_optimizer_coupled_chassis_and_direct_guard() -> None:
    d = _js()["formula"]
    f, rear = d["front"], d["rear"]
    veh_payload = {
        "wheelbase_mm": d["S_wb"],
        "mass_kg": d["S_mTotal"],
        "sprung_mass_kg": d["S_mSprung"],
        "hcg_mm": d["S_hcg"],
        "hs_mm": d["S_hs"],
        "front": {
            "points": f["hp"], "arch": f["arch"], "camber_deg": f["cam0"], "toe_deg": f["toe0"],
            "tire_radius": f["tire"]["R"], "tire_width": f["tire"]["W"], "spring_rate": f["kS"],
            "spring_mass_kg": f["mS"], "unsprung_kg": f["mU"], "motion_ratio": d["mrRefF"],
            "arb": f["arb"],
        },
        "rear": {
            "points": rear["hp"], "arch": rear["arch"], "camber_deg": rear["cam0"], "toe_deg": rear["toe0"],
            "tire_radius": rear["tire"]["R"], "tire_width": rear["tire"]["W"], "spring_rate": rear["kS"],
            "spring_mass_kg": rear["mS"], "unsprung_kg": rear["mU"], "motion_ratio": d["mrRefR"],
            "arb": rear["arb"],
        },
    }
    r = client.post(
        "/api/v3/chassis/optimize",
        json={
            "axis": "front",
            "vehicle": veh_payload,
            "arch": f["arch"],
            "variables": ["RACK_Z", "k_s_front", "arb_d_front", "third_k_front"],
            "bound_mm": 10.0,
            "targets": {"bump_steer_deg_25": 0.0, "tlltd_pct": 52.0, "roll_grad_deg_per_g": 0.35},
            "max_evals": 80,
            "n_pareto": 3,
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "VALID"
    assert "k_s_front" in body["best_chassis"]
    assert "third_k_front" in body["best_chassis"]

    # Direct coilover axle must reject third_k_front (returns 422)
    veh_direct = copy.deepcopy(veh_payload)
    veh_direct["front"]["arch"] = "direct"
    r_bad = client.post(
        "/api/v3/chassis/optimize",
        json={
            "axis": "front",
            "vehicle": veh_direct,
            "arch": "direct",
            "variables": ["RACK_Z", "third_k_front"],
            "max_evals": 40,
            "n_pareto": 2,
        },
    )
    assert r_bad.status_code == 422


def test_schema_registry_single_source_parity() -> None:
    """Phase B: Python 后端优化器与前端 PARAM_SCHEMA 共享同一 JSON 注册表边界。"""
    from src.api.schema_registry import get_ai_bounds, get_backend_chassis_vars

    vars_meta = get_backend_chassis_vars()
    assert vars_meta["k_s_front"] == ("front", "spring_rate", 15.0, 260.0)
    assert vars_meta["k_s_rear"] == ("rear", "spring_rate", 12.0, 260.0)
    assert vars_meta["arb_d_front"] == ("front", "arb_d", 0.0, 45.0)
    assert vars_meta["brk_f"] == ("vehicle", "brk_f", 0.45, 0.85)
    ai_bounds = get_ai_bounds()
    assert ai_bounds["springs.front.kSNmm"] == [15.0, 260.0]
    assert ai_bounds["mass.mTotalKg"] == [150.0, 2400.0]
