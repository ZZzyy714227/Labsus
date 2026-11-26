#!/usr/bin/env node
/**
 * L2 跨语言稳态对拍：K1 (15-DOF VehicleDynamics15DOF) ⇄ K3 (Python transient.py VehiclePlanar)
 *
 * 在一致物理口径下（formula 预设 + tireMuFromParams=true + 统一气动系数 k_down/k_drag），
 * 跑通 6 组稳态/准稳态工况：
 *   1. straight_15ms      : 15 m/s 直线巡航（总垂载、前后轴荷分配、气动阻力）
 *   2. aero_cruise_35ms   : 35 m/s 高速直线气动巡航（总下压力、轴荷分配、阻力）
 *   3. circle_12ms        : 12 m/s 定圆转向 steer=3.0°（侧向 g、横摆角速度 r、侧倾角 φ）
 *   4. circle_16ms        : 16 m/s 高侧向定圆 steer=3.5°（ay、r、φ、TLLTD）
 *   5. circle_20ms_aero   : 20 m/s 气动定圆 steer=2.5°（ay、r、总垂载、φ）
 *   6. aero_map_30ms      : 30 m/s Aero Map 启用（地效+Rake+CoP 迁移+诱导阻力对比）
 */
'use strict';

const vm = require('vm');
const { execFileSync } = require('child_process');
const { loadStage, MODULES_01_11 } = require('./_stage_harness.js');

const { ctx } = loadStage(MODULES_01_11);
const S = ctx.S;
const VD = ctx.VehicleDynamics15DOF;
const SIM = vm.runInContext('SIM', ctx);
const D2R = Math.PI / 180.0;
const R2D = 180.0 / Math.PI;

ctx.loadVehiclePreset('formula');
SIM.FR = ctx.buildMech('front', 1);
SIM.FL = ctx.buildMech('front', -1);
SIM.RR = ctx.buildMech('rear', 1);
SIM.RL = ctx.buildMech('rear', -1);
ctx.refreshDerived();

// 统一轮胎与气动基准口径
S.tireMuFromParams = true;
S.complianceSteer = false;
const refV = 110.0 / 3.6;
const baseAeroF = 1200.0;
const baseBias = 0.48;
const baseCdA = 0.35 * 0.9;
const kDownF = (baseAeroF * baseBias) / (refV * refV);
const kDownR = (baseAeroF * (1.0 - baseBias)) / (refV * refV);
const kDrag = 0.5 * 1.225 * baseCdA;

function runK1Case(c) {
  const sCfg = JSON.parse(JSON.stringify(S));
  sCfg.tireMuFromParams = true;
  sCfg.complianceSteer = false;
  sCfg.qs = {
    gx: 0, gy: 0, speed: 110, aeroF: baseAeroF, aeroBias: baseBias, cdA: baseCdA,
    geHrefMm: 100, geGain: c.geGain || 0.0, geHminMm: 30, geFloor: 0.80,
    geStallMm: 0, aeroRake0Mm: 0,
    aeroRakeClPer10mm: c.rakeCl || 0.0,
    aeroCopRakePer10mm: c.copRake || 0.0,
    aeroCopHeavePer10mm: 0.0,
    aeroCdClGain: c.cdCl || 0.0,
  };
  const car = new VD(sCfg, SIM, c.u);
  const dt = 0.002;
  const n = Math.round(4.0 / dt);
  const nAvg = Math.round(1.0 / dt);
  let sumAy = 0, sumR = 0, sumPhi = 0, sumFzTot = 0, sumFzF = 0, sumFzR = 0;
  let sumDfF = 0, sumDf = 0, sumDrag = 0, sumDff = 0, sumDfr = 0, cnt = 0;

  for (let i = 0; i < n; i++) {
    if (c.holdPitchRad !== undefined) {
      car.state.theta = c.holdPitchRad;
      car.state.q = 0;
    }
    car.step({ steer: c.steerDeg || 0, throttle: 0, brake: 0, drs: false }, { grade: 0, bumpNoise: 0 }, dt);
    car.state.u = c.u;
    if (i >= n - nAvg) {
      const Fz = car.telemetry.Fz;
      const ae = car.telemetry.aero;
      sumAy += Math.abs(car.state.u * car.state.r) / 9.81;
      sumR += Math.abs(car.state.r);
      sumPhi += Math.abs(car.state.phi) * R2D;
      const fzf = Fz.FL + Fz.FR;
      const fzr = Fz.RL + Fz.RR;
      sumFzF += fzf;
      sumFzR += fzr;
      sumFzTot += fzf + fzr;
      sumDff += Math.abs(Fz.FL - Fz.FR);
      sumDfr += Math.abs(Fz.RL - Fz.RR);
      sumDfF += ae.downF_f;
      sumDf += ae.downF;
      sumDrag += Math.abs(ae.drag);
      cnt++;
    }
  }
  const dfTot = sumDff + sumDfr;
  return {
    ay_g: sumAy / cnt,
    yaw_rate: sumR / cnt,
    roll_deg: sumPhi / cnt,
    fz_total: sumFzTot / cnt,
    fz_front_share: (sumFzF / cnt) / Math.max(1e-6, sumFzTot / cnt),
    tlltd: dfTot > 1e-3 ? (sumDff / dfTot) : 0.5,
    aero_down: sumDf / cnt,
    cop_f: sumDf > 1e-3 ? (sumDfF / sumDf) : baseBias,
    drag: sumDrag / cnt,
  };
}

const CASES = [
  { id: 'straight_15ms', u: 15.0, steerDeg: 0.0 },
  { id: 'aero_cruise_35ms', u: 35.0, steerDeg: 0.0 },
  { id: 'circle_12ms', u: 12.0, steerDeg: 3.0 },
  { id: 'circle_16ms', u: 16.0, steerDeg: 3.5 },
  { id: 'circle_20ms_aero', u: 20.0, steerDeg: 2.5 },
  {
    id: 'aero_map_30ms', u: 30.0, steerDeg: 0.0,
    geGain: 0.5, rakeCl: 0.06, copRake: 0.04, cdCl: 0.15, holdPitchRad: -0.015,
  },
];

const k1Results = {};
for (const c of CASES) k1Results[c.id] = runK1Case(c);

const snap = {
  S_wb: S.wb, S_mTotal: S.mTotal, S_mSprung: S.mSprung, S_hcg: S.hcg, S_hs: S.hs,
  front: JSON.parse(JSON.stringify(S.front)),
  rear: JSON.parse(JSON.stringify(S.rear)),
  mrRefF: SIM.mrRefF, mrRefR: SIM.mrRefR,
  swF: { travel: SIM.swF.rows.map(r => r.tr), cam: SIM.swF.rows.map(r => r.cam), toe: SIM.swF.rows.map(r => r.toe), rc_h: SIM.swF.rows.map(r => r.rcH) },
  swR: { travel: SIM.swR.rows.map(r => r.tr), cam: SIM.swR.rows.map(r => r.cam), toe: SIM.swR.rows.map(r => r.toe), rc_h: SIM.swR.rows.map(r => r.rcH) },
  kDownF, kDownR, kDrag,
  cases: CASES,
};

const pyScript = `
import json, math, sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(${JSON.stringify(require('path').resolve(__dirname, '..', '..'))}) / "engine"))
from src.api import v3models
from src.solver.transient import VehiclePlanar

data = json.loads(sys.stdin.read())
f, r = data["front"], data["rear"]
ax_f = v3models.AxleSpec(
    points=f["hp"], arch=f["arch"], camber_deg=f["cam0"], toe_deg=f["toe0"],
    tire_radius=f["tire"]["R"], tire_rim_w=f["tire"].get("rimW", 178), tire_et=f["tire"].get("et", 20),
    tire_width=f["tire"]["W"], spring_rate=f["kS"], spring_mass_kg=f["mS"],
    unsprung_kg=f["mU"], motion_ratio=data["mrRefF"], arb=v3models.ArbSpec(**f["arb"]),
)
ax_r = v3models.AxleSpec(
    points=r["hp"], arch=r["arch"], camber_deg=r["cam0"], toe_deg=r["toe0"],
    tire_radius=r["tire"]["R"], tire_rim_w=r["tire"].get("rimW", 178), tire_et=r["tire"].get("et", 20),
    tire_width=r["tire"]["W"], spring_rate=r["kS"], spring_mass_kg=r["mS"],
    unsprung_kg=r["mU"], motion_ratio=data["mrRefR"], arb=v3models.ArbSpec(**r["arb"]),
)
veh = v3models.VehicleSpec(
    wheelbase_mm=data["S_wb"], mass_kg=data["S_mTotal"], sprung_mass_kg=data["S_mSprung"],
    hcg_mm=data["S_hcg"], hs_mm=data["S_hs"], front=ax_f, rear=ax_r,
)
tire = v3models.TireParams()
luts = {"front": data["swF"], "rear": data["swR"]}
iz = float(data["S_mTotal"]) * ((data["S_wb"] / 1000.0) ** 2 + 1.6 ** 2) / 12.0

out = {}
for c in data["cases"]:
    ap = v3models.AeroParams(
        k_down_f=data["kDownF"], k_down_r=data["kDownR"], k_drag=data["kDrag"],
        ge_gain=c.get("geGain", 0.0), ge_h0_mm=110.0, ge_href_mm=100.0, ge_hmin_mm=30.0, ge_floor=0.80,
        aero_rake_cl_per_10mm=c.get("rakeCl", 0.0), aero_cop_rake_per_10mm=c.get("copRake", 0.0),
        aero_cd_cl_gain=c.get("cdCl", 0.0),
    )
    car = VehiclePlanar(veh, tire, luts, iz=iz, powertrain={}, aero=ap.model_dump())
    st = np.array([0.0, 0.0, 0.0, c["u"], 0.0, 0.0], float)
    dt = 0.005
    n = round(4.0 / dt)
    n_avg = round(1.0 / dt)
    delta = math.radians(c.get("steerDeg", 0.0))
    sums = {k: 0.0 for k in ("ay", "r", "phi", "fz_tot", "fz_f", "dff", "dfr", "aero", "cop_f", "drag")}
    cnt = 0
    for i in range(n):
        if "holdPitchRad" in c:
            car.pitch_deg = math.degrees(c["holdPitchRad"])
        st, diag = car.step(st, dt, delta, 0.0, 0.0, False)
        st[3] = c["u"]
        if i >= n - n_avg:
            fz_f = diag["FL"]["fz"] + diag["FR"]["fz"]
            fz_r = diag["RL"]["fz"] + diag["RR"]["fz"]
            sums["ay"] += abs(st[3] * st[5]) / 9.81
            sums["r"] += abs(st[5])
            sums["phi"] += abs(car.roll_deg)
            sums["fz_tot"] += fz_f + fz_r
            sums["fz_f"] += fz_f
            sums["dff"] += abs(diag["FL"]["fz"] - diag["FR"]["fz"])
            sums["dfr"] += abs(diag["RL"]["fz"] - diag["RR"]["fz"])
            sums["aero"] += car._aero_down_n
            sums["cop_f"] += car._cop_bias_f
            sums["drag"] += car.drag_force(c["u"], False)
            cnt += 1
    df_tot = sums["dff"] + sums["dfr"]
    out[c["id"]] = {
        "ay_g": sums["ay"] / cnt,
        "yaw_rate": sums["r"] / cnt,
        "roll_deg": sums["phi"] / cnt,
        "fz_total": sums["fz_tot"] / cnt,
        "fz_front_share": (sums["fz_f"] / cnt) / max(1e-6, sums["fz_tot"] / cnt),
        "tlltd": (sums["dff"] / df_tot) if df_tot > 1e-3 else 0.5,
        "aero_down": sums["aero"] / cnt,
        "cop_f": sums["cop_f"] / cnt,
        "drag": sums["drag"] / cnt,
    }
print(json.dumps(out))
`;

const k3Raw = execFileSync(process.env.LABSUS_PY || 'python', ['-c', pyScript], {
  input: JSON.stringify(snap),
  encoding: 'utf8',
});
const k3Results = JSON.parse(k3Raw.trim().split('\n').pop());

function rel(a, b) {
  return Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-9);
}

console.log('=== L2 跨语言稳态对拍：K1 (15-DOF) ⇄ K3 (Python transient.py) ===');
let checked = 0;
function checkRel(id, key, tol) {
  const a = k1Results[id][key], b = k3Results[id][key];
  const r = rel(a, b);
  checked++;
  const line = `  ${id.padEnd(18)} ${key.padEnd(15)} K1=${a.toFixed(4)}  K3=${b.toFixed(4)}  rel=${(r * 100).toFixed(2)}% (<= ${(tol * 100).toFixed(0)}%)`;
  if (!(r <= tol)) { console.error('[FAIL]' + line); process.exit(1); }
  console.log('[PASS]' + line);
}
function checkAbs(id, key, tol) {
  const a = k1Results[id][key], b = k3Results[id][key];
  const d = Math.abs(a - b);
  checked++;
  const line = `  ${id.padEnd(18)} ${key.padEnd(15)} K1=${a.toFixed(4)}  K3=${b.toFixed(4)}  abs=${d.toFixed(4)} (<= ${tol})`;
  if (!(d <= tol)) { console.error('[FAIL]' + line); process.exit(1); }
  console.log('[PASS]' + line);
}

checkRel('straight_15ms', 'fz_total', 0.01);
checkAbs('straight_15ms', 'fz_front_share', 0.02);
checkRel('straight_15ms', 'drag', 0.02);

checkRel('aero_cruise_35ms', 'aero_down', 0.02);
checkRel('aero_cruise_35ms', 'fz_total', 0.01);
checkAbs('aero_cruise_35ms', 'fz_front_share', 0.03);
checkRel('aero_cruise_35ms', 'drag', 0.02);

checkRel('circle_12ms', 'ay_g', 0.12);
checkRel('circle_12ms', 'yaw_rate', 0.12);
checkRel('circle_12ms', 'roll_deg', 0.25);

checkRel('circle_16ms', 'ay_g', 0.12);
checkRel('circle_16ms', 'yaw_rate', 0.12);
checkRel('circle_16ms', 'roll_deg', 0.25);
checkAbs('circle_16ms', 'tlltd', 0.08);

checkRel('circle_20ms_aero', 'ay_g', 0.12);
checkRel('circle_20ms_aero', 'yaw_rate', 0.12);
checkRel('circle_20ms_aero', 'fz_total', 0.02);
checkRel('circle_20ms_aero', 'roll_deg', 0.25);

checkRel('aero_map_30ms', 'aero_down', 0.10);
checkAbs('aero_map_30ms', 'cop_f', 0.03);
checkRel('aero_map_30ms', 'drag', 0.05);

console.log(`\n[PASS] K1<->K3 L2 steady parity: 6 cases / ${checked} checks ALL PASSED`);
process.exit(0);
