<div align="center">

# LABSUS

**Full-Chassis Suspension Engineering & 15-DOF Dynamics Workbench**
*Kinematics & Compliance · Offline 3D WebGL · Hardpoint Optimizer · Transient Track Simulation*

<p>
  <a href="README.md">简体中文</a> · <b>English</b>
</p>

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-2563eb.svg?style=flat-square" alt="MIT License" /></a>
  <a href="https://www.python.org/"><img src="https://img.shields.io/badge/Python-3.11%2B-059669.svg?style=flat-square" alt="Python 3.11+" /></a>
  <a href="https://fastapi.tiangolo.com/"><img src="https://img.shields.io/badge/FastAPI-v3%20API-0d9488.svg?style=flat-square" alt="FastAPI v3" /></a>
  <img src="https://img.shields.io/badge/pytest-373%20passed-16a34a.svg?style=flat-square" alt="pytest 373 passed" />
  <img src="https://img.shields.io/badge/Frontend-Zero--Build%20WebGL-ea580c.svg?style=flat-square" alt="Zero-Build WebGL" />
</p>

A lightweight full-chassis suspension engineering and vehicle dynamics platform for **track & off-road racing (Formula, FIA GT3, and Baja)**.<br/>
Powered by a zero-build browser workbench and an optional Python numerical engine — spanning 3D spatial kinematics, K&C compliance, hardpoint optimization, and 15-DOF transient circuit simulation.

<br/>

<img src="LABSUS/assets/labsus_v4_formula_light.png" alt="LABSUS V4 Workbench — Formula SAE" width="100%" />

</div>

> **Engineering Scope**: Layered after OptimumKinematics and ADAMS/Car for internal consistency and tuning sensitivity; **no real-vehicle calibration is claimed**. Degrees of freedom, simplifications, and verification tiers are documented transparently in [`LABSUS/MODEL_SCOPE.md`](LABSUS/MODEL_SCOPE.md), [`LABSUS/VERIFICATION.md`](LABSUS/VERIFICATION.md), and [`LABSUS/INTENTIONAL_DIFFERENCES.md`](LABSUS/INTENTIONAL_DIFFERENCES.md). All source code resides under [`LABSUS/`](LABSUS/).

---

## Visual Tour

<table>
  <tr>
    <td width="50%">
      <img src="LABSUS/assets/labsus_v4_baja_offroad.png" alt="Baja SAE 3D Force Overlay" />
      <br/><sub><b>Baja SAE · X-Ray & 3D Force Overlay</b> — Tubular roll cage, direct long-travel coilovers, two-force link coloring, and contact-patch friction circles.</sub>
    </td>
    <td width="50%">
      <img src="LABSUS/assets/labsus_v4_gt3_dark.png" alt="FIA GT3 Dark Theme" />
      <br/><sub><b>FIA GT3 · Dark Cockpit Theme</b> — Continuous multi-material coupe shell, hollow ARB tuning, and live US Gradient / TLLTD balance diagnostics.</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2">
      <img src="LABSUS/assets/labsus_circuit_sim.png" alt="Shanghai International Circuit 15-DOF Stage" />
      <br/><sub><b>Shanghai International Circuit (SIC 5.45 km) · 15-DOF Stage</b> — Pacejka combined-slip tires, autonomous racing-line pilot, and live telemetry HUD.</sub>
    </td>
  </tr>
</table>

---

## Core Capabilities

| Domain | Highlights |
| :--- | :--- |
| **3D WebGL Modeling & Force Overlays** | Offline Three.js r147 solid/X-ray/wireframe rendering across Formula, Baja, GT3, and GT3 Sport with 6 liveries; pixel-accurate 4-viewport sync plus live 3D Roll Center (`ic`), two-force link loads, and friction-circle (`force`) overlays. |
| **Kinematics, K&C & Hardpoint Optimizer** | Closed-form 3D projection ($10^{-13}\,\text{mm}$ residual), separated front Anti-Dive / rear IRS Anti-Squat, hollow ARB (`arb.wall`), constrained push/pullrod **3rd-Element Heave/Roll decoupling**, modal warp audit, **6-DOF bushing moment compliance** (`kr_unit="deg"`), plus local bounded **Hardpoint Optimizer** and **`[0,1]`-normalized Python Multi-Objective Global Optimizer** (`/api/v3/chassis/optimize` coupling `k_s`/`arb_d`/`third_k`/`brk_f` with Pareto selection). |
| **Dynamics Benches & 15-DOF Stages** | Quasi-static 3-path TLLTD & $\delta\text{-}a_y$ sweeps; 4-Post RIG (virtual-work equilibrium, ISO 8608 road spectra, 4Q click damper table); Ride, Lateral, and **Longitudinal (75 m launch & Brake-Bias lockup sweep)** benches; SIC circuit, skidpad, and slope stages (with **Rake / smoothstep stall / CoP shift Aero Map**, SVIC/FVIC geometric reaction, **brake toe & lateral camber compliance**, GT3 4-channel ABS, **per-axle staggered tire compounds**, and K3-mapped `diffF`/`diffR`). |
| **Dual-Core Engine & Calibration Loop** | Zero-build browser core paired with an optional FastAPI v3 backend (`:8001`); **per-axle Pacejka Tire Fit**, K&C bench CSV overlay, bushing overrides, **vehicle-adaptive 21-KPI evaluation bands**, **15-DOF telemetry distributions (`telemetrySummary`) & full `best_chassis` AI loop**, plus left-dock search and KPI handbook popovers `[?]`. |

---

## Quick Start

> **Prerequisite**: The frontend uses native ES Modules (`<script type="module">`) and Web Workers; **open via a local HTTP server** rather than `file://` direct open.

**Zero-Dependency Local HTTP Server**

```bash
python -m http.server 8000 --directory LABSUS/web
# Open http://127.0.0.1:8000/dwb-pro-v4.html
```

**Windows One-Click Launcher**

Double-click `LABSUS/start.bat` to launch the Python FastAPI engine (`:8001`) alongside the local no-cache frontend server.

**Python FastAPI Engine (Optional)**

```bash
pip install -r LABSUS/requirements.txt
python LABSUS/engine/server.py   # Interactive API docs: http://127.0.0.1:8001/docs
```

---

## Verification & Quality Gates

All test suites run from `LABSUS/` using zero-npm Node `vm` sandboxes plus dual JS ↔ Python cross-language parity checks:

```bash
cd LABSUS

# Run every gate in one command (non-zero exit on failure)
python tools/gates/check_all.py           # 54 checks: ruff / pytest / 45 node suites / triple parity / provenance / docs / baselines
python tools/gates/check_all.py --quick   # 5 sub-second checks (ruff / module-roles / provenance / docs / baselines)

# Individual entry points
pytest engine/tests -q                 # 373 passed / 1 skipped (skip = OptimumK rows not entered, explicit)
ruff check engine                      # All checks passed
node web/test/test_dom.js              # 399 assertions: shell structure / V4 parity / regressions
node web/test/stage_boot_check.js      # 84 assertions: module order / TDZ / 3 stages x 20 frames
node web/test/tphys_parity.cjs         # JS TPHYS <-> Python transient parity (measured worst 0.35%)
node web/test/kc_parity.cjs            # 4-preset dual-axle K&C / ARB / 3rd-element / Modal parity (< 1e-4)
node web/test/k1_k3_steady_parity.cjs  # K1 15-DOF <-> K3 Python transient 6-case steady parity
node web/test/physics_audit.js         # Physics audit（60 checks, in CI regression）
```

<details>
<summary><b>Expand Full Project Structure</b></summary>

```text
LABSUS/                           # Engineering root
├── assets/                       # Preview screenshots & media assets
├── web/                          # Native Web frontend
│   ├── index.html                # Auto-redirect landing page
│   ├── dwb-pro-v4.html           # V4 Main Workbench (sole entry)
│   ├── css/
│   │   ├── fullchassis.css       # Core component & instrument CSS
│   │   └── v4.css                # V4 layout & light/dark theme tokens
│   ├── vendor/
│   │   └── three.min.js          # Three.js r147 offline WebGL kernel
│   ├── core/                     # Native ES Module + Web Workers multi-core compute kernel (VehicleSnapshot & Worker Pool)
│   ├── js/                       # Modular domain scripts (53 single-responsibility modules)
│   │   ├── 01-core.js            # Math library / state / matrix ops
│   │   ├── 01b-param-schema.js   # Single-source Parameter Schema Registry (UI/AI/Diff/Backend)
│   │   ├── 02-presets.js         # 8 vehicle presets (FSAE / Formula-E EV / LMP1-H / GT3 / Drift V8 / Baja / Trophy Truck)
│   │   ├── 02b-livery-modes.js   # 6-color livery setup mapping & heterogeneous Mixed-Class config builder
│   │   ├── 02c-vehicle-classes.js# 5 launch modes & 8-class powertrain/suspension registry
│   │   ├── 03-mechanism.js       # Closed-form projection, K&C, static loads & modal audit
│   │   ├── 04-dynamics.js        # Quasi-static load transfer & 4-Post rig dynamics
│   │   ├── 05-scene3d.js         # 3D suspension & chassis scene-graph builder
│   │   ├── 05a-viewport2d.js     # 4-viewport 2D/3D orthographic Canvas renderer & HUD
│   │   ├── 05b-car3d-webgl.js    # Three.js WebGL stage mounting, pose sync & force overlays
│   │   ├── 05c-car3d-geom.js     # Parametric lofting, tire & spring geometry builders
│   │   ├── 05d-car3d-vehicles.js # Formula / Baja / GT3 3D vehicle assemblies
│   │   ├── 06-ui-panels.js       # Control panels, setup cards & KPI handbook hints
│   │   ├── 06b-engine-client.js  # Python engine REST client (K&C / 6-DOF bushing / backend optimizer / tire fit)
│   │   ├── 06c-analysis-panels.js# Sensitivity matrix, setup comparison & optimizer UI
│   │   ├── 07-plots.js           # Interactive kinematic characteristic plots
│   │   ├── 08-interact.js        # Persistence & viewport drag interactions
│   │   ├── 09-track.js           # TPHYS closure & telemetry CSV parser
│   │   ├── 09b-track-stage.js    # Track playback stage, controls & overlay HUD
│   │   ├── 10-eval.js            # Vehicle-adaptive 21-KPI evaluation & grading
│   │   ├── 10a-track-paths.js    # TrackPath / CirclePath / StraightPath / CircuitPath & racing-line planner
│   │   ├── 10b-vehicle-core.js   # 15-DOF vehicle dynamics core & autopilot
│   │   ├── 11-stages.js          # Shanghai track generator, canvas errors & STAGE_SHARED utilities
│   │   ├── 11b-slope-render.js   # Proving-ground 3D road, mogul & obstacle renderer
│   │   ├── 11b-stage-slope.js    # Proving-ground (slope / jump / moose / moguls) loop & HUD
│   │   ├── 11c-stage-skidpad.js  # Constant-radius skidpad stage & balance HUD
│   │   ├── 11d-circuit-scenery.js# Circuit lighting presets & 3D grandstands/landmarks
│   │   ├── 11e-circuit-render.js # Continuous asphalt, kerbs & minimap renderer
│   │   ├── 11f-stage-circuit.js  # Shanghai circuit controller, lap timing & live telemetry
│   │   ├── 11g-stage-telemetry.js# MoTeC i2 Pro multi-channel waveform log & CSV export
│   │   ├── 11h-stage-bootstrap.js# Stage launcher wiring & DOM bootstrap
│   │   ├── 12-v4-arrange.js      # V4 layout orchestration, parameter search & hero cards
│   │   ├── 14-tire-lab.js        # Tire Lab (Magic Formula fitting)
│   │   ├── 16-powertrain.js      # 7-architecture powertrain core, differentials & presets
│   │   ├── 16b-powertrain-ui.js  # Powertrain Studio modal, interactive torque curve & persistence
│   │   ├── 16c-perf-tiers.js     # 5x5 tire/power performance tiers & topbar selector
│   │   ├── 17-damper4q.js        # 4-quadrant nonlinear damper table & clicks
│   │   ├── 18-ride-bench.js      # Vertical ride dynamics bench
│   │   ├── 19-compare.js         # A/B 3-layer & setup-library comparison
│   │   ├── 20-lat-bench.js       # Lateral & roll dynamics bench
│   │   ├── 21-car-capability.js  # Vehicle capability envelope table
│   │   ├── 22-optimizer.js       # Bounded multi-scale kinematic hardpoint optimizer
│   │   ├── 23-long-bench.js      # Longitudinal accel & braking / Brake-Bias bench
│   │   ├── 24-fsae-arena.js      # FSAE track geometry & scoring (Accel/Skidpad/Slalom/ISO DLC/Trail-Brake/5 circuits + wet/bumpy modes)
│   │   ├── 24b-fsae-stage.js     # FSAE dynamic arena 15-DOF loop, 3D renderer & 4-sector HUD
│   │   ├── 25-full-report.js     # One-click full analysis collector & Markdown/insights engine
│   │   ├── 25b-report-modal.js   # Full report modal UI & AI tuning loop workbench
│   │   ├── 26-report-charts.js   # Report chart layer (chart spec → canvas → PNG, data/plot separated)
│   │   ├── 27-report-package.js  # Delivery layer (self-contained HTML / ANALYSIS_V2 JSON / AI prompt)
│   │   ├── 28-ai-loop.js         # AI closed loop (PROPOSAL_V1 validation → diff → atomic apply → re-run/rollback)
│   │   ├── 29-chaos-arena.js     # Devil's Gauntlet chaos tracks (L/R & H/L forks / 360° vertical loops / straight jumps)
│   │   ├── 29b-chaos-stage.js    # Qualifying + 5-light start, P1 nitro ban, 6-car WebGL & post-race telemetry charts
│   │   └── 30-sound-engine.js    # Web Audio physical sound synthesizer (ICE/EV/tire squeal/landings/impacts/lights)
│   └── test/                     # 45 regression suites + physics_audit + triple parity
├── engine/                       # Python FastAPI numerical engine
│   ├── server.py                 # FastAPI server entry (:8001)
│   ├── src/                      # Solvers (K&C / Bushing / Optimizer / Pacejka / Transient)
│   ├── data/                     # External data assets (sha256-locked)
│   └── tests/                    # pytest unit test suite (373 passed / 1 skipped)
├── handbook/                     # Suspension engineering reference handbook
├── tools/gates/                  # Unified gate runner (check_all.py / check_baselines.py)
├── scripts/                      # Doc sync & maintenance utilities
├── MODEL_SCOPE.md                # 4-kernel DOF & modeling scope register
├── VERIFICATION.md               # L0–L4 verification evidence matrix
└── INTENTIONAL_DIFFERENCES.md    # Dual-implementation architectural conventions
```

</details>

---

## License

Released under the [MIT License](LICENSE). Issues and pull requests are welcome.
