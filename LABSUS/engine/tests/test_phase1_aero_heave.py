"""Phase 1 regression tests: 1.1 rocker/direct parity, 1.2 3rd-element decoupling, 1.3 Aero Map."""
from __future__ import annotations

import copy
import sys
from pathlib import Path

import pytest

ENGINE_DIR = Path(__file__).resolve().parents[1]
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

from src.api import chassis, v3models, v3service  # noqa: E402
from src.solver.mechanism.solver import solve_pose  # noqa: E402
from src.solver.transient import VehiclePlanar, _ge_factor  # noqa: E402
from tests.test_kc_parity import _js  # noqa: E402


def _make_axle(ax_d: dict, mr_ref: float, third: dict | None = None) -> v3models.AxleSpec:
    return v3models.AxleSpec(
        points=ax_d["hp"],
        arch=ax_d["arch"],
        camber_deg=ax_d["cam0"],
        toe_deg=ax_d["toe0"],
        tire_radius=ax_d["tire"]["R"],
        tire_rim_w=ax_d["tire"].get("rimW", 178),
        tire_et=ax_d["tire"].get("et", 20),
        tire_width=ax_d["tire"]["W"],
        spring_rate=ax_d["kS"],
        spring_mass_kg=ax_d["mS"],
        unsprung_kg=ax_d["mU"],
        motion_ratio=mr_ref,
        arb=v3models.ArbSpec(**ax_d["arb"]),
        third_element=v3models.ThirdElementSpec(**third) if third else None,
    )


def _make_vehicle(preset: str = "formula", third_f: dict | None = None, third_r: dict | None = None):
    d = _js()[preset]
    ax_f = _make_axle(d["front"], d["mrRefF"], third_f)
    ax_r = _make_axle(d["rear"], d["mrRefR"], third_r)
    return v3models.VehicleSpec(
        wheelbase_mm=d["S_wb"],
        mass_kg=d["S_mTotal"],
        sprung_mass_kg=d["S_mSprung"],
        hcg_mm=d["S_hcg"],
        hs_mm=d["S_hs"],
        front=ax_f,
        rear=ax_r,
    ), d


# ── Phase 1.1: direct coilover MR + rocker branch continuity ────────────────

@pytest.mark.parametrize("preset", ["formula", "baja", "gt3", "gt3_sport"])
def test_phase1_mr_at_zero_and_branch_continuity(preset: str) -> None:
    veh, d = _make_vehicle(preset)
    assert abs(chassis.mr_at_zero(veh.front, veh.front.points, False) - d["mrRefF"]) < 1e-3
    assert abs(chassis.mr_at_zero(veh.rear, veh.rear.points, False) - d["mrRefR"]) < 1e-3

    # Rocker sweep branch continuity check for pushrod/pullrod presets
    if veh.front.arch != "direct":
        m = v3service._new_mech(copy.deepcopy(d["front"]["hp"]), arch=veh.front.arch)
        thetas = []
        for tr in (-40.0, -20.0, 0.0, 20.0, 40.0):
            solve_pose(m, tr, 0.0)
            thetas.append(m._last_rocker_theta)
        assert all(th is not None for th in thetas)
        diffs = [abs(thetas[i + 1] - thetas[i]) for i in range(len(thetas) - 1)]
        assert max(diffs) < 0.8


# ── Phase 1.2: 3rd element architecture guard & Heave/Roll decoupling ───────

def test_phase1_direct_rejects_third_element() -> None:
    d = _js()["baja"]
    with pytest.raises(ValueError, match="direct"):
        _make_axle(d["front"], d["mrRefF"], {"enabled": True, "k_heave_n_mm": 120.0, "mr": 0.85})


def test_phase1_third_element_pure_heave_roll_decoupling() -> None:
    veh_base, _ = _make_vehicle("formula")
    veh_3rd, _ = _make_vehicle(
        "formula",
        third_f={"enabled": True, "k_heave_n_mm": 160.0, "c_bump_ns_mm": 6.0, "c_reb_ns_mm": 8.0, "mr": 0.85},
        third_r={"enabled": True, "k_heave_n_mm": 140.0, "c_bump_ns_mm": 6.0, "c_reb_ns_mm": 8.0, "mr": 0.85},
    )
    q = v3models.QuasiInputs(gy=1.5, gx=0.0, aero_force_n=1200.0, aero_bias=0.46)
    res_base = chassis.solve_chassis(v3models.ChassisRequest(vehicle=veh_base, quasi=q)).loads
    res_3rd = chassis.solve_chassis(v3models.ChassisRequest(vehicle=veh_3rd, quasi=q)).loads

    # Pure decoupling: roll rate, warp rate, roll angle, and TLLTD must be invariant
    assert res_3rd.roll_rate_modal_n_m == pytest.approx(res_base.roll_rate_modal_n_m, rel=1e-9)
    assert res_3rd.warp_rate_n_m == pytest.approx(res_base.warp_rate_n_m, rel=1e-9)
    assert res_3rd.roll_deg == pytest.approx(res_base.roll_deg, rel=1e-9)
    assert res_3rd.tlltd_pct == pytest.approx(res_base.tlltd_pct, rel=1e-9)

    # Heave & pitch stiffness increase and aero squat/jack-heave shrinks significantly
    assert res_3rd.heave_rate_n_m > res_base.heave_rate_n_m * 1.4
    assert res_3rd.pitch_rate_n_m > res_base.pitch_rate_n_m * 1.4
    assert abs(res_3rd.jacking_heave_mm) < abs(res_base.jacking_heave_mm) * 0.75


# ── Phase 1.3: Aero Map stall / rake / CoP shift / induced drag ─────────────

def test_phase1_aero_map_physics_and_backward_compat() -> None:
    veh, _ = _make_vehicle("formula")
    tire = v3models.TireParams()
    luts = {"front": v3service.run_bump(v3models.KandcRequest(points=veh.front.points, arch=veh.front.arch)).curves,
            "rear": v3service.run_bump(v3models.KandcRequest(points=veh.rear.points, arch=veh.rear.arch)).curves}

    # 1. Backward compatibility when new Aero Map parameters are default 0.0
    ap_base = v3models.AeroParams(
        k_down_f=0.60, k_down_r=0.60, k_drag=0.35, ge_gain=0.5, ge_h0_mm=80.0, ge_href_mm=100.0
    )
    car_base = VehiclePlanar(veh, tire, luts, iz=110.0, powertrain={}, aero=ap_base.model_dump())
    df_f0, df_r0, drag0 = car_base.aero_forces(30.0)
    assert drag0 == pytest.approx(0.35 * 900.0, rel=1e-12)
    assert df_f0 == pytest.approx(df_r0, rel=1e-12)

    # 2. Smoothstep floor stall attenuates downforce below ge_stall_mm
    g_nostall = _ge_factor(0.020, 0.5, 0.100, 0.015, 0.80, stall_m=0.0)
    g_stall = _ge_factor(0.020, 0.5, 0.100, 0.015, 0.80, stall_m=0.035)
    t_s = 0.020 / 0.035
    assert g_stall == pytest.approx(g_nostall * (t_s * t_s * (3.0 - 2.0 * t_s)), rel=1e-12)

    # 3. Positive rake + CoP shift + induced drag
    ap_map = v3models.AeroParams(
        k_down_f=0.60, k_down_r=0.60, k_drag=0.35,
        ge_gain=0.5, ge_h0_mm=80.0, ge_href_mm=100.0, ge_stall_mm=25.0,
        aero_rake_cl_per_10mm=0.08, aero_cop_rake_per_10mm=0.05,
        aero_cop_heave_per_10mm=0.02, aero_cd_cl_gain=0.20,
    )
    car_map = VehiclePlanar(veh, tire, luts, iz=110.0, powertrain={}, aero=ap_map.model_dump())
    car_map.pitch_deg = -1.0  # Nose down -> h_r > h_f (+rake)
    h_f, h_r = car_map._ride_h()
    assert h_r > h_f
    df_f1, df_r1, drag1 = car_map.aero_forces(30.0, h_f, h_r)
    assert df_f1 + df_r1 > 1.20 * 900.0  # Lower mean ride height + positive rake boosts total Cl
    assert car_map._cop_bias_f > 0.50   # Front bias moves forward
    assert drag1 > drag0                 # Induced drag coupling activates
