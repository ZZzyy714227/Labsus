"""Phase 4 regression tests: dual-diff K3 wiring, staggered axle tires, and coupled brk_f optimizer."""
from __future__ import annotations

import copy
import sys
from pathlib import Path

from fastapi.testclient import TestClient

ENGINE_DIR = Path(__file__).resolve().parents[1]
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

from server import app  # noqa: E402

from tests.test_kc_parity import _js  # noqa: E402

client = TestClient(app)


def _veh_payload(preset: str = "formula") -> dict:
    d = _js()[preset]
    f, r = d["front"], d["rear"]
    return {
        "wheelbase_mm": d["S_wb"],
        "mass_kg": d["S_mTotal"],
        "sprung_mass_kg": d["S_mSprung"],
        "hcg_mm": d["S_hcg"],
        "hs_mm": d["S_hs"],
        "front": {
            "points": f["hp"],
            "arch": f["arch"],
            "camber_deg": f["cam0"],
            "toe_deg": f["toe0"],
            "tire_radius": f["tire"]["R"],
            "tire_width": f["tire"]["W"],
            "spring_rate": f["kS"],
            "spring_mass_kg": f["mS"],
            "unsprung_kg": f["mU"],
            "motion_ratio": d["mrRefF"],
            "arb": f["arb"],
        },
        "rear": {
            "points": r["hp"],
            "arch": r["arch"],
            "camber_deg": r["cam0"],
            "toe_deg": r["toe0"],
            "tire_radius": r["tire"]["R"],
            "tire_width": r["tire"]["W"],
            "spring_rate": r["kS"],
            "spring_mass_kg": r["mS"],
            "unsprung_kg": r["mU"],
            "motion_ratio": d["mrRefR"],
            "arb": r["arb"],
        },
    }


def _corner_track() -> list[dict]:
    return [
        {"x": 0.0, "y": 0.0, "target_speed": 18.0},
        {"x": 35.0, "y": 0.0, "target_speed": 18.0},
        {"x": 65.0, "y": 14.0, "target_speed": 16.0},
        {"x": 85.0, "y": 42.0, "target_speed": 16.0},
        {"x": 92.0, "y": 78.0, "target_speed": 20.0},
    ]


def test_phase4_k3_dual_diff_mapping() -> None:
    veh = _veh_payload("formula")
    trk = _corner_track()
    base_pt = {
        "T_max": 320.0,
        "P_kw": 90.0,
        "architecture": "ice",
        "drive": "awd_fixed",
        "splitFront": 0.35,
        "diffF": {"type": "open", "bias": 1.5, "lockNm": 0.0, "slipRefRadS": 8.0},
        "diffR": {"type": "open", "bias": 1.5, "lockNm": 0.0, "slipRefRadS": 8.0},
    }
    r_open = client.post(
        "/api/v3/chassis/simulate_track",
        json={"vehicle": veh, "track": trk, "sim_time": 6.0, "wheel_dof": True, "powertrain": base_pt},
    )
    assert r_open.status_code == 200
    d_open = r_open.json()
    assert d_open["status"] == "VALID"
    assert d_open["flags"]["wheel_dof"] is True

    pt_lsd = copy.deepcopy(base_pt)
    pt_lsd["diffR"] = {"type": "lsd", "bias": 3.0, "lockNm": 180.0, "slipRefRadS": 8.0}
    r_lsd = client.post(
        "/api/v3/chassis/simulate_track",
        json={"vehicle": veh, "track": trk, "sim_time": 6.0, "wheel_dof": True, "powertrain": pt_lsd},
    )
    assert r_lsd.status_code == 200
    d_lsd = r_lsd.json()
    assert d_lsd["status"] == "VALID"
    assert d_lsd["summary"]["v_end"] != d_open["summary"]["v_end"] or (
        d_lsd["summary"]["max_ay_g"] != d_open["summary"]["max_ay_g"]
    )


def test_phase4_staggered_axle_tires_chassis_and_track() -> None:
    veh = _veh_payload("formula")
    soft_tire = {"Fy0": 4300.0, "FzNom": 3500.0, "By": 16.0, "Cy": 1.2, "Ey": -0.5, "LS": 0.10, "Cg": 4.0, "Ls": 0.35}
    grip_tire = {"Fy0": 6400.0, "FzNom": 3500.0, "By": 25.0, "Cy": 1.2, "Ey": -0.5, "LS": 0.10, "Cg": 8.0, "Ls": 0.35}

    r_us = client.post(
        "/api/v3/chassis/solve",
        json={"vehicle": veh, "quasi": {"gy": 1.2}, "front_tire": soft_tire, "rear_tire": grip_tire},
    )
    r_os = client.post(
        "/api/v3/chassis/solve",
        json={"vehicle": veh, "quasi": {"gy": 1.2}, "front_tire": grip_tire, "rear_tire": soft_tire},
    )
    assert r_us.status_code == 200 and r_os.status_code == 200
    us_a = r_us.json()["loads"]["us_grad_deg_per_g"]
    us_b = r_os.json()["loads"]["us_grad_deg_per_g"]
    assert us_a > us_b + 0.5

    trk = _corner_track()
    r_trk_a = client.post(
        "/api/v3/chassis/simulate_track",
        json={"vehicle": veh, "track": trk, "sim_time": 5.0, "front_tire": soft_tire, "rear_tire": grip_tire},
    )
    r_trk_b = client.post(
        "/api/v3/chassis/simulate_track",
        json={"vehicle": veh, "track": trk, "sim_time": 5.0, "front_tire": grip_tire, "rear_tire": soft_tire},
    )
    assert r_trk_a.status_code == 200 and r_trk_b.status_code == 200
    assert abs(r_trk_a.json()["summary"]["max_ay_g"] - r_trk_b.json()["summary"]["max_ay_g"]) > 0.05


def test_phase4_optimizer_coupled_brk_f_and_chassis() -> None:
    veh = _veh_payload("formula")
    r = client.post(
        "/api/v3/chassis/optimize",
        json={
            "axis": "front",
            "vehicle": veh,
            "arch": veh["front"]["arch"],
            "brk_f": 0.48,
            "variables": ["RACK_Z", "k_s_front", "arb_d_rear", "brk_f"],
            "bound_mm": 10.0,
            "targets": {"bump_steer_deg_25": 0.0, "tlltd_pct": 52.0},
            "max_evals": 160,
            "n_pareto": 3,
        },
    )
    assert r.status_code == 200
    res = r.json()
    assert res["status"] == "VALID"
    assert "brk_f" in res["best_chassis"]
    assert "k_s_front" in res["best_chassis"]
    assert "arb_d_rear" in res["best_chassis"]
    assert res["after_metrics"]["brake_balance_err"] < res["before_metrics"]["brake_balance_err"]
    assert 0.54 <= res["best_chassis"]["brk_f"] <= 0.72
