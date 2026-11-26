"use strict";
/* ============================================================================
 * LABSUS · 30-sound-engine.js (LABSUS_AUDIO)
 * Physically Driven Web Audio Procedural Motorsport & EV Sound Synthesizer
 * ----------------------------------------------------------------------------
 * Synthesizes multi-layered vehicle acoustics strictly from 15-DOF & powertrain
 * telemetry without any external audio assets:
 *   1. ICE Engine Roar: Cylinder firing order (I2/I3/I4/V6/V8), intake growl,
 *      exhaust resonance sweep, redline fuel-cut flutter, shift bark & overrun pops
 *   2. EV / Hybrid Motor Whine: Helical reduction gear + SiC inverter PWM whine,
 *      plus regenerative braking pitch shift
 *   3. Tire & Surface Acoustics: Per-corner slip (alpha/kappa weighted by Fz),
 *      dual rubber stick-slip squeal resonances, wet water spray & off-track gravel
 *   4. Terrain, Jumps & Impacts: Airborne wind whoosh, G-scaled landing shock,
 *      bumpstop bottom-out clack, sparks sizzle, FIA kerb rumble, pothole thud
 *   5. Collisions & Race Cues: Car-to-car crunch, FSAE cone thwack, Nitro jet,
 *      DRS aero shift, F1 5-Red-Lights countdown & checkered flag fanfare
 * ============================================================================ */

(function (root) {
  const clamp = (x, lo, hi) => (x < lo ? lo : (x > hi ? hi : x));
  const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
  const STORAGE_KEY = "labsus-audio-v1";

  const PROFILE_DEFAULTS = {
    formula: {
      cyl: 4, layout: "I4", idleRpm: 1850, redlineRpm: 13200, maxSpeedMs: 74,
      gears: 6, topGearScale: 1.0, growlWeight: 0.28, screamWeight: 0.92, gearWhine: 0.24
    },
    formula_ev: {
      cyl: 4, layout: "I4", idleRpm: 1200, redlineRpm: 16000, maxSpeedMs: 78,
      gears: 1, topGearScale: 1.0, growlWeight: 0.10, screamWeight: 0.98, gearWhine: 0.35
    },
    lmp_hybrid: {
      cyl: 6, layout: "V6", idleRpm: 1800, redlineRpm: 11000, maxSpeedMs: 92,
      gears: 6, topGearScale: 1.0, growlWeight: 0.72, screamWeight: 0.90, gearWhine: 0.32
    },
    gt3: {
      cyl: 8, layout: "V8", idleRpm: 950, redlineRpm: 8500, maxSpeedMs: 84,
      gears: 6, topGearScale: 1.0, growlWeight: 0.95, screamWeight: 0.48, gearWhine: 0.28
    },
    gt3_sport: {
      cyl: 8, layout: "V8", idleRpm: 820, redlineRpm: 8000, maxSpeedMs: 80,
      gears: 6, topGearScale: 1.0, growlWeight: 0.85, screamWeight: 0.36, gearWhine: 0.14
    },
    drift_v8: {
      cyl: 8, layout: "V8", idleRpm: 1050, redlineRpm: 7600, maxSpeedMs: 72,
      gears: 5, topGearScale: 1.0, growlWeight: 1.00, screamWeight: 0.58, gearWhine: 0.32
    },
    baja: {
      cyl: 2, layout: "I2", idleRpm: 1300, redlineRpm: 7400, maxSpeedMs: 42,
      gears: 5, topGearScale: 1.0, growlWeight: 0.88, screamWeight: 0.22, gearWhine: 0.10
    },
    trophy_truck: {
      cyl: 8, layout: "V8", idleRpm: 850, redlineRpm: 6800, maxSpeedMs: 56,
      gears: 4, topGearScale: 1.0, growlWeight: 1.00, screamWeight: 0.28, gearWhine: 0.14
    }
  };

  /* Derive realistic multi-gear virtual RPM when Powertrain Lab runs in default 1-gear legacy mode */
  function _deriveVirtualEngineState(uAbs, prof, isAirborne) {
    const idle = prof.idleRpm;
    const red = prof.redlineRpm;
    const gears = prof.gears || 6;
    const vmax = prof.maxSpeedMs || 75;
    const spdNorm = clamp(uAbs / vmax, 0, 1.18);
    // Progressive logarithmic gear shift bands: [0..0.22, 0.22..0.40, 0.40..0.58, 0.58..0.76, 0.76..0.92, 0.92..1.18]
    const gearEdges = [0, 0.21, 0.38, 0.55, 0.72, 0.88, 1.25];
    let gIdx = 0;
    while (gIdx < gears - 1 && spdNorm > gearEdges[gIdx + 1]) gIdx++;
    const lo = gearEdges[gIdx];
    const hi = gearEdges[Math.min(gearEdges.length - 1, gIdx + 1)];
    const prevSpan = gIdx === 0 ? 0.18 : 0.46; // in-gear RPM floor on upshift (~46%..95%)
    const bandFrac = clamp((spdNorm - lo) / Math.max(0.05, hi - lo), 0, 1.05);
    const rpmFrac = clamp(prevSpan + (1.0 - prevSpan) * bandFrac, 0, 1.04);
    let rpm = idle + (red - idle) * rpmFrac;
    if (isAirborne) rpm = Math.min(red * 1.03, rpm * 1.08 + 900);
    return { rpm, gearIdx: gIdx, idleRpm: idle, redlineRpm: red };
  }

  /* Pure physics-to-acoustic DSP mapping (deterministic, zero DOM/WebAudio side effects) */
  function computeFrameParams(inp) {
    const f = inp || {};
    const vehType = f.vehType && PROFILE_DEFAULTS[f.vehType] ? f.vehType : "formula";
    const prof = PROFILE_DEFAULTS[vehType];
    const spec = f.ptSpec || null;
    const ptOut = f.ptOut || null;
    const arch = (spec && spec.architecture) ? String(spec.architecture).toLowerCase() : "ice";
    const isEVOnly = (arch === "ev");
    const isSeries = (arch === "series");
    const isSplit = (arch === "powersplit");
    const hasMotor = isEVOnly || isSeries || isSplit || arch === "p2" || arch === "p3" || arch === "p4" ||
      !!(spec && (spec.motorF || spec.motorR));

    const u = Number.isFinite(f.u) ? f.u : 0;
    const v = Number.isFinite(f.v) ? f.v : 0;
    const uAbs = Math.abs(u);
    const speedKmh = uAbs * 3.6;
    const throttle = clamp(Number.isFinite(f.throttle) ? f.throttle : 0, 0, 1);
    const brake = clamp(Number.isFinite(f.brake) ? f.brake : 0, 0, 1);
    const tel = f.tel || {};
    const fz = tel.Fz || {};
    const fzSum = Math.max(0, fz.FL || 0) + Math.max(0, fz.FR || 0) + Math.max(0, fz.RL || 0) + Math.max(0, fz.RR || 0);
    const isAirborne = !!(f.isAirborne || (tel.airborneWheels || 0) >= 3 || (f.expectAirWeight && fzSum < 120));
    const boosting = !!f.boosting;
    const drs = !!f.drs;
    const drafting = !!f.drafting;
    const surface = f.surface || "dry";
    const mu = Number.isFinite(f.mu) ? f.mu : 1.35;
    const isWet = (surface === "wet" || surface === "wet_patch" || mu < 1.02);
    const isGravel = (surface === "gravel" || surface === "offtrack");
    const kerbHit = !!(
      surface === "kerb" ||
      (tel.isKerb && (tel.isKerb.FL || tel.isKerb.FR || tel.isKerb.RL || tel.isKerb.RR))
    );

    // ── 1. Powertrain RPM & Gear Extraction ────────────────────────────────
    const hasRealIceSpec = !!(spec && spec.ice);
    const hasRealMultiGear = !!(spec && spec.gearbox && Array.isArray(spec.gearbox.ratios) && spec.gearbox.ratios.length > 1);
    const iceSpec = hasRealIceSpec ? spec.ice : prof;
    const cyl = Math.max(1, Number.isFinite(iceSpec.cyl) ? iceSpec.cyl : prof.cyl);
    const layout = String(iceSpec.layout || prof.layout || "I4").toUpperCase();
    const idleRpm = Number.isFinite(iceSpec.idleRpm) ? iceSpec.idleRpm : prof.idleRpm;
    const redlineRpm = Number.isFinite(iceSpec.redlineRpm) ? iceSpec.redlineRpm : prof.redlineRpm;

    let iceRpm = 0;
    let gearIdx = 0;
    let shifting = !!(ptOut && ptOut.shifting);

    if (!isEVOnly) {
      if (ptOut && Number.isFinite(ptOut.iceRpm) && ptOut.iceRpm > 120 && (hasRealMultiGear || isSeries || isSplit)) {
        iceRpm = ptOut.iceRpm;
        gearIdx = Number.isFinite(ptOut.gearIdx) ? ptOut.gearIdx : 0;
      } else {
        const virt = _deriveVirtualEngineState(uAbs, prof, isAirborne);
        // If custom single-gear ICE spec has its own idle/redline, map fractional load cleanly onto it
        const vFrac = (virt.rpm - virt.idleRpm) / Math.max(1, virt.redlineRpm - virt.idleRpm);
        iceRpm = idleRpm + (redlineRpm - idleRpm) * vFrac;
        gearIdx = virt.gearIdx;
      }
      if (uAbs < 1.0 && throttle > 0.05) {
        // Stationary clutch/launch rev flare
        iceRpm = Math.max(iceRpm, idleRpm + throttle * (redlineRpm - idleRpm) * 0.58);
      }
      if (boosting) iceRpm = Math.min(redlineRpm * 1.04, iceRpm * 1.06 + 350);
    }

    const rpmNorm = isEVOnly ? 0 : clamp((iceRpm - idleRpm * 0.7) / Math.max(1, redlineRpm - idleRpm * 0.7), 0, 1.12);
    const revCutActive = !isEVOnly && (iceRpm >= redlineRpm * 0.965) && (throttle > 0.45);

    // Firing frequency (Hz): 4-stroke engine pulses at (cyl / 2) * (RPM / 60)
    const firingFreqHz = isEVOnly ? 0 : Math.max(14, (iceRpm / 60) * (cyl * 0.5));
    // V8 / flat-twin sub-order rumble multiplier for muscular throatiness
    const isV8 = (cyl === 8 || layout.includes("V8"));
    const subRatio = isV8 ? 0.5 : (cyl <= 2 ? 0.5 : 0.5);
    const overtoneRatio = isV8 ? 1.5 : (cyl === 4 ? 2.0 : 1.5);

    let iceGain = 0;
    if (!isEVOnly) {
      const seriesLoadFactor = isSeries ? (0.36 + 0.48 * clamp((ptOut && ptOut.P_gen ? Math.abs(ptOut.P_gen) : 45000) / 80000, 0, 1)) : 1.0;
      const idleFloor = 0.22;
      const loadGain = idleFloor + 0.50 * throttle + 0.32 * Math.pow(rpmNorm, 0.85);
      const shiftDip = shifting ? 0.28 : 1.0;
      iceGain = clamp(loadGain * seriesLoadFactor * shiftDip * (boosting ? 1.12 : 1.0), 0, 1.0);
    }
    const exhaustCutoffHz = isEVOnly
      ? 200
      : lerp(310, vehType === "formula" ? 2900 : 2100, clamp(0.28 * rpmNorm + 0.68 * throttle + (boosting ? 0.2 : 0), 0, 1));
    const intakeGrowlGain = isEVOnly ? 0 : clamp((0.06 + 0.42 * throttle) * (0.35 + 0.65 * rpmNorm) * (shifting ? 0.2 : 1), 0, 0.55);
    const gearboxWhineGain = isEVOnly
      ? 0
      : clamp((uAbs / 65) * prof.gearWhine * (0.35 + 0.65 * throttle + 0.35 * brake), 0, 0.34);
    const gearboxWhineHz = 280 + uAbs * 26.5 + (gearIdx * 55);

    // ── 2. Electric Motor / Inverter Acoustic Synthesis ────────────────────
    let motorRpm = 0;
    if (hasMotor) {
      if (ptOut && Number.isFinite(ptOut.shiftRpm) && (isEVOnly || isSeries || isSplit)) {
        motorRpm = Math.abs(ptOut.shiftRpm);
      } else if (arch === "p2") {
        motorRpm = Math.max(0, iceRpm);
      } else {
        // Axle motor (p3/p4 or fallback)
        motorRpm = (uAbs / 0.29) * 9.2 * 30 / Math.PI;
      }
      if (isEVOnly && uAbs < 0.8 && throttle > 0.08) {
        motorRpm = Math.max(motorRpm, 950 * throttle);
      }
    }
    const motorRpmNorm = hasMotor ? clamp(motorRpm / 16000, 0, 1.15) : 0;
    const isRegen = hasMotor && (brake > 0.14 && uAbs > 2.2);
    const evEffort = Math.max(throttle * 0.95, isRegen ? brake * 0.82 : 0, clamp(uAbs / 55, 0, 0.55));
    const evArchScale = isEVOnly ? 1.0 : (isSeries || isSplit ? 0.82 : 0.56);
    const evWhineGain = hasMotor
      ? clamp((0.08 + 0.68 * evEffort) * (0.18 + 0.88 * Math.pow(motorRpmNorm, 0.72)) * evArchScale, 0, 0.78)
      : 0;
    // Iconic dual-band EV whine (stator carrier + helical reduction pitch)
    const evPitchShift = isRegen ? 1.055 : 1.0;
    const evMainHz = hasMotor ? clamp((195 + motorRpm * 0.145) * evPitchShift, 150, 3200) : 200;
    const evHarmHz = hasMotor ? clamp(evMainHz * 2.12 + 180, 380, 5600) : 400;
    const evInverterGain = hasMotor ? clamp(evWhineGain * (0.28 + 0.45 * evEffort) * (isRegen ? 1.25 : 1.0), 0, 0.48) : 0;

    // ── 3. Per-Corner Tire Squeal, Wet Spray & Gravel Scrub ────────────────
    const corners = ["FL", "FR", "RL", "RR"];
    const totalW = Math.max(1800, fzSum);
    let slipWeighted = 0;
    let latBalance = 0;
    if (!isAirborne && uAbs > 1.2) {
      const alphaObj = tel.alpha || {};
      const kappaObj = tel.kappa || {};
      for (let i = 0; i < corners.length; i++) {
        const c = corners[i];
        const fzc = Math.max(0, fz[c] || 0);
        const wgt = fzSum > 200 ? (fzc / totalW) : 0.25;
        const aAbs = Math.abs(alphaObj[c] || 0);
        const kAbs = Math.abs(kappaObj[c] || 0);
        // Combined tire slip intensity (~0.14 marks edge of adhesion, >=0.45 is deep slide/lock)
        const cSlip = Math.hypot(aAbs * 4.8, kAbs * 2.2);
        slipWeighted += cSlip * wgt;
        latBalance += ((c === "FR" || c === "RR") ? 1 : -1) * cSlip * wgt;
      }
      // Fallback sideslip contribution when kinematics-only stage supplies sparse per-wheel alpha
      if (slipWeighted < 0.04) {
        const bodyBeta = Math.abs(Math.atan2(v, Math.max(3.0, uAbs)));
        const ayFallback = Math.abs(tel.ay || 0);
        slipWeighted = Math.max(slipWeighted, bodyBeta * 5.2 + Math.max(0, ayFallback - 0.55) * 0.45);
      }
    }
    const slipExcess = clamp((slipWeighted - 0.08) / 0.42, 0, 1.0);
    const speedFade = clamp((uAbs - 1.5) / 4.2, 0, 1);
    const tireSquealGain = (isAirborne || isGravel)
      ? 0
      : clamp(Math.pow(slipExcess, 0.68) * speedFade * (isWet ? 0.42 : 0.98), 0, 0.98);
    const tireSquealFreq1 = clamp(660 + slipExcess * 210 + (vehType === "formula" ? 110 : 0) - (isWet ? 150 : 0), 500, 1280);
    const tireSquealFreq2 = clamp(tireSquealFreq1 * 1.68 + clamp(Math.abs(tel.ay || 0) * 55, 0, 180), 900, 2150);
    const tirePan = clamp(latBalance * 1.2 + clamp((tel.ay || 0) * 0.14, -0.35, 0.35), -0.5, 0.5);

    const roadHumGain = isAirborne ? 0 : clamp((speedKmh / 145) * 0.24, 0, 0.28);
    const roadHumHz = clamp(95 + speedKmh * 0.85, 90, 320);
    const wetSprayGain = (!isAirborne && isWet) ? clamp(Math.pow(uAbs / 32, 1.25) * 0.52, 0, 0.58) : 0;
    const gravelGain = (!isAirborne && isGravel) ? clamp((uAbs / 18) * (0.45 + 0.35 * slipExcess), 0, 0.62) : 0;

    // ── 4. Aero Wind, DRS, Nitro & Kerbs ───────────────────────────────────
    const windGain = clamp(Math.pow(Math.max(0, uAbs - 12) / 68, 1.65) * (isAirborne ? 1.25 : 0.42) * (drs ? 1.18 : 1.0), 0, 0.52);
    const windCutoffHz = clamp(420 + uAbs * 19 + (drs ? 580 : 0) + (drafting ? 180 : 0), 380, 2800);
    const nitroGain = boosting ? clamp(0.45 + 0.35 * (0.5 + 0.5 * throttle), 0, 0.78) : 0;
    const nitroHz = 780 + uAbs * 14;
    const kerbGain = (!isAirborne && kerbHit && uAbs > 2.5) ? clamp(0.28 + uAbs * 0.008, 0.22, 0.55) : 0;
    const kerbFreqHz = clamp(18 + uAbs * 1.85, 16, 72);

    // ── 5. Nearby Rival Pack Sound (Chaos Multi-Car) ───────────────────────
    let rivalGain = 0;
    let rivalHz = 120;
    let rivalPan = 0;
    let rivalIsEV = false;
    if (Array.isArray(f.rivals) && f.rivals.length) {
      let bestDist = Infinity;
      let bestR = null;
      for (let i = 0; i < f.rivals.length; i++) {
        const rv = f.rivals[i];
        if (!rv) continue;
        const dist = Math.hypot(rv.relS || 0, rv.relD || 0);
        if (dist < bestDist && dist < 30.0) {
          bestDist = dist;
          bestR = rv;
        }
      }
      if (bestR) {
        const prox = Math.pow(clamp(1.0 - bestDist / 30.0, 0, 1), 1.45);
        const sgnPos = (bestR.relS || 0) >= 0 ? 1 : -1;
        const closingVel = clamp(-sgnPos * ((bestR.u || 0) - u), -35, 35);
        const doppler = clamp(1.0 + closingVel * 0.005, 0.82, 1.22);
        const rArch = bestR.ptSpec && bestR.ptSpec.architecture ? String(bestR.ptSpec.architecture).toLowerCase() : "ice";
        rivalIsEV = (rArch === "ev");
        const rRpm = (bestR.ptOut && bestR.ptOut.iceRpm > 120)
          ? bestR.ptOut.iceRpm
          : _deriveVirtualEngineState(Math.abs(bestR.u || 0), PROFILE_DEFAULTS[bestR.vehType || vehType] || prof, false).rpm;
        const rCyl = (bestR.ptSpec && bestR.ptSpec.ice && bestR.ptSpec.ice.cyl) || prof.cyl;
        rivalHz = (rivalIsEV ? (240 + Math.abs(bestR.u || 0) * 14) : ((rRpm / 60) * rCyl * 0.5)) * doppler;
        rivalGain = clamp(prox * 0.34, 0, 0.36);
        rivalPan = clamp((bestR.relD || 0) / 6.0, -0.82, 0.82);
      }
    }

    return {
      vehType,
      arch,
      isEVOnly,
      hasMotor,
      isAirborne,
      isWet,
      isGravel,
      kerbHit,
      boosting,
      drs,
      drafting,
      throttle,
      brake,
      speedKmh,
      iceRpm,
      rpmNorm,
      gearIdx,
      shifting,
      revCutActive,
      firingFreqHz,
      subRatio,
      overtoneRatio,
      iceGain,
      exhaustCutoffHz,
      intakeGrowlGain,
      gearboxWhineGain,
      gearboxWhineHz,
      motorRpm,
      evWhineGain,
      evMainHz,
      evHarmHz,
      evInverterGain,
      tireSquealGain,
      tireSquealFreq1,
      tireSquealFreq2,
      tirePan,
      roadHumGain,
      roadHumHz,
      wetSprayGain,
      gravelGain,
      windGain,
      windCutoffHz,
      nitroGain,
      nitroHz,
      kerbGain,
      kerbFreqHz,
      rivalGain,
      rivalHz,
      rivalPan,
      rivalIsEV
    };
  }

  const AUDIO_CHANNEL_META = [
    { key: "ice",     label: "引擎咆哮 (ICE/进气/变速箱)", defaultGain: 1.00 },
    { key: "ev",      label: "电机嘶吼 (EV高频/逆变器)",    defaultGain: 1.00 },
    { key: "tire",    label: "轮胎滑移尖叫 (Stick-Slip)",   defaultGain: 1.35 },
    { key: "surface", label: "路面与碎石/水花",             defaultGain: 1.00 },
    { key: "aero",    label: "风切/氮气/压路肩",            defaultGain: 1.00 },
    { key: "impact",  label: "落地/底盘/碰撞与换挡爆燃",     defaultGain: 1.00 },
    { key: "rivals",  label: "对手伴车空间混音",            defaultGain: 1.00 }
  ];

  function _defaultChannels() {
    const out = {};
    for (let i = 0; i < AUDIO_CHANNEL_META.length; i++) {
      const m = AUDIO_CHANNEL_META[i];
      out[m.key] = { enabled: true, gain: m.defaultGain, label: m.label };
    }
    return out;
  }

  /* ── Web Audio Procedural Synthesizer Engine ────────────────────────────── */
  const LABSUS_AUDIO = {
    muted: false,
    volume: 0.72,
    channels: _defaultChannels(),
    _soloKey: null,
    _meters: { ice: 0, ev: 0, tire: 0, surface: 0, aero: 0, impact: 0, rivals: 0 },
    _lastMeterUiT: 0,
    initialized: false,
    ctx: null,
    masterGain: null,
    comp: null,
    nodes: null,
    _noiseBuf: null,
    _lastParams: null,
    _trk: {
      gearIdx: -1,
      wasShifting: false,
      prevThrottle: 0,
      prevRpmNorm: 0,
      lastPopT: 0,
      lastKerbPulseT: 0,
      lastBumpT: 0,
      lastSparkT: 0,
      lastCollT: 0,
      lastLandT: 0
    },
    _eventLog: [], // lightweight ring buffer for deterministic automated verification

    getChannelGain(key) {
      const ch = this.channels && this.channels[key];
      if (!ch || !ch.enabled) return 0;
      if (this._soloKey && this._soloKey !== key) return 0;
      return clamp(Number.isFinite(ch.gain) ? ch.gain : 1.0, 0, 2.0);
    },

    setChannel(key, patch) {
      if (!this.channels || !this.channels[key]) return null;
      const ch = this.channels[key];
      if (patch && typeof patch.enabled === "boolean") ch.enabled = patch.enabled;
      if (patch && Number.isFinite(patch.gain)) ch.gain = clamp(patch.gain, 0, 2.0);
      if (patch && patch.solo !== undefined) {
        this._soloKey = (patch.solo === true || patch.solo === "toggle")
          ? (this._soloKey === key ? null : key)
          : (typeof patch.solo === "string" ? patch.solo : null);
      }
      this.saveSettings();
      this.syncMixerUI();
      return Object.assign({ solo: this._soloKey === key, effectiveGain: this.getChannelGain(key) }, ch);
    },

    resetMixer() {
      this.channels = _defaultChannels();
      this._soloKey = null;
      this.volume = 0.72;
      this.saveSettings();
      this._applyMasterGain();
      this.syncMixerUI();
    },

    loadSettings() {
      try {
        if (typeof localStorage === "undefined") return;
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.muted === "boolean") this.muted = parsed.muted;
        if (parsed && Number.isFinite(parsed.volume)) this.volume = clamp(parsed.volume, 0, 1);
        if (parsed && parsed.channels && typeof parsed.channels === "object") {
          for (let i = 0; i < AUDIO_CHANNEL_META.length; i++) {
            const k = AUDIO_CHANNEL_META[i].key;
            const c = parsed.channels[k];
            if (c && this.channels[k]) {
              if (typeof c.enabled === "boolean") this.channels[k].enabled = c.enabled;
              if (Number.isFinite(c.gain)) this.channels[k].gain = clamp(c.gain, 0, 2.0);
            }
          }
        }
        if (parsed && typeof parsed.soloKey === "string" && this.channels[parsed.soloKey]) {
          this._soloKey = parsed.soloKey;
        }
      } catch (_e) {}
    },

    saveSettings() {
      try {
        if (typeof localStorage === "undefined") return;
        const chSave = {};
        for (let i = 0; i < AUDIO_CHANNEL_META.length; i++) {
          const k = AUDIO_CHANNEL_META[i].key;
          const ch = this.channels[k];
          chSave[k] = { enabled: !!ch.enabled, gain: Number((ch.gain || 0).toFixed(2)) };
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          muted: !!this.muted,
          volume: Number(this.volume.toFixed(2)),
          soloKey: this._soloKey || null,
          channels: chSave
        }));
      } catch (_e) {}
    },

    syncButtons() {
      if (typeof document === "undefined") return;
      const btns = document.querySelectorAll(".labsus-audio-toggle");
      btns.forEach((b) => {
        b.classList.toggle("on", !this.muted);
        b.classList.toggle("muted", !!this.muted);
        const compact = b.dataset.compact === "1";
        b.textContent = this.muted
          ? (compact ? "🔇 静音" : "🔇 音效: 关 (M)")
          : (compact ? "🔊 音效" : "🔊 音效: 开 (M)");
      });
    },

    setMuted(flag) {
      this.muted = !!flag;
      this.saveSettings();
      if (this.muted) this.silence();
      else this.ensureContext();
      this._applyMasterGain();
      this.syncButtons();
      return !this.muted;
    },

    toggleMute() {
      return this.setMuted(!this.muted);
    },

    setVolume(v) {
      if (!Number.isFinite(v)) return this.volume;
      this.volume = clamp(v, 0, 1);
      this.saveSettings();
      this._applyMasterGain();
      return this.volume;
    },

    _applyMasterGain() {
      if (!this.ctx || !this.masterGain) return;
      const t = this.ctx.currentTime;
      const target = this.muted ? 0.0 : this.volume;
      this.masterGain.gain.setTargetAtTime(target, t, 0.03);
    },

    _createNoiseBuffer(ctx) {
      const len = Math.floor((ctx.sampleRate || 44100) * 2.0);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate || 44100);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      return buf;
    },

    _createPinkNoiseBuffer(ctx) {
      const len = Math.floor((ctx.sampleRate || 44100) * 2.5);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate || 44100);
      const ch = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        ch[i] = clamp((b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11, -0.9, 0.9);
        b6 = w * 0.115926;
      }
      return buf;
    },

    _makeSoftClipCurve(amount) {
      const n = 256;
      const curve = new Float32Array(n);
      const k = amount || 18;
      for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
      }
      return curve;
    },

    ensureContext() {
      if (typeof window === "undefined") return false;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      if (!this.ctx) {
        try {
          this.ctx = new AC();
        } catch (_e) {
          return false;
        }
      }
      if (this.ctx.state === "suspended" && typeof this.ctx.resume === "function") {
        try { this.ctx.resume(); } catch (_e) {}
      }
      if (!this.initialized && this.ctx) {
        this._buildGraph(this.ctx);
        this.initialized = true;
      }
      this._applyMasterGain();
      return this.initialized;
    },

    _buildGraph(ctx) {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 3.8;
      comp.attack.value = 0.008;
      comp.release.value = 0.18;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume;

      // Studio acoustic warmth + anti-harshness smoothing chain
      const masterWarm = ctx.createBiquadFilter();
      masterWarm.type = "lowshelf";
      masterWarm.frequency.value = 165;
      if (masterWarm.gain) masterWarm.gain.value = 3.0;

      const masterSoft = ctx.createBiquadFilter();
      masterSoft.type = "peaking";
      masterSoft.frequency.value = 3200;
      masterSoft.Q.value = 0.9;
      if (masterSoft.gain) masterSoft.gain.value = -5.5;

      const masterLP = ctx.createBiquadFilter();
      masterLP.type = "lowpass";
      masterLP.frequency.value = 4600;
      masterLP.Q.value = 0.65;

      master.connect(masterWarm);
      masterWarm.connect(masterSoft);
      masterSoft.connect(masterLP);
      masterLP.connect(comp);
      comp.connect(ctx.destination);
      this.comp = comp;
      this.masterGain = master;

      const noiseBuf = this._createNoiseBuffer(ctx);
      const pinkBuf = this._createPinkNoiseBuffer(ctx);
      this._noiseBuf = noiseBuf;
      this._pinkBuf = pinkBuf;
      const makeLoopNoise = (buf) => {
        const s = ctx.createBufferSource();
        s.buffer = buf || pinkBuf || noiseBuf;
        s.loop = true;
        s.start();
        return s;
      };
      const makeOsc = (type, freq) => {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        o.start();
        return o;
      };

      // ── ICE Warm Muffler Bank (Sub Sine + Saw Main + Tri Overtone -> 24dB/oct Muffler)
      const iceShaper = ctx.createWaveShaper();
      iceShaper.curve = this._makeSoftClipCurve(5.5);
      iceShaper.oversample = "2x";
      const iceLP = ctx.createBiquadFilter();
      iceLP.type = "lowpass";
      iceLP.frequency.value = 520;
      iceLP.Q.value = 0.9;
      const iceLP2 = ctx.createBiquadFilter();
      iceLP2.type = "lowpass";
      iceLP2.frequency.value = 780;
      iceLP2.Q.value = 0.65;
      const iceGain = ctx.createGain();
      iceGain.gain.value = 0;

      const oscSub = makeOsc("sine", 45);
      const gSub = ctx.createGain(); gSub.gain.value = 0.68;
      const oscMain = makeOsc("sawtooth", 90);
      const gMain = ctx.createGain(); gMain.gain.value = 0.40;
      const oscOver = makeOsc("triangle", 180);
      const gOver = ctx.createGain(); gOver.gain.value = 0.22;

      oscSub.connect(gSub); gSub.connect(iceShaper);
      oscMain.connect(gMain); gMain.connect(iceShaper);
      oscOver.connect(gOver); gOver.connect(iceShaper);
      iceShaper.connect(iceLP);
      iceLP.connect(iceLP2);
      iceLP2.connect(iceGain);
      iceGain.connect(master);

      // Intake induction bandpass (warm pink noise) + subtle Gearbox whine
      const intakeSrc = makeLoopNoise(pinkBuf);
      const intakeBP = ctx.createBiquadFilter();
      intakeBP.type = "bandpass";
      intakeBP.frequency.value = 760;
      intakeBP.Q.value = 1.25;
      const intakeGain = ctx.createGain();
      intakeGain.gain.value = 0;
      intakeSrc.connect(intakeBP); intakeBP.connect(intakeGain); intakeGain.connect(master);

      const gbOsc = makeOsc("sine", 420);
      const gbBP = ctx.createBiquadFilter();
      gbBP.type = "bandpass";
      gbBP.frequency.value = 1200;
      gbBP.Q.value = 1.8;
      const gbGain = ctx.createGain();
      gbGain.gain.value = 0;
      gbOsc.connect(gbBP); gbBP.connect(gbGain); gbGain.connect(master);

      // ── EV / Hybrid Smooth Turbine Motor & Subtle Inverter Voice ─────────
      const evOsc1 = makeOsc("sine", 220);
      const evOsc2 = makeOsc("triangle", 460);
      const evInvOsc = makeOsc("sine", 1450);
      const evG1 = ctx.createGain(); evG1.gain.value = 0.78;
      const evG2 = ctx.createGain(); evG2.gain.value = 0.20;
      const evGInv = ctx.createGain(); evGInv.gain.value = 0;
      const evBus = ctx.createGain(); evBus.gain.value = 0;
      const evBP = ctx.createBiquadFilter();
      evBP.type = "lowpass";
      evBP.frequency.value = 1400;
      evBP.Q.value = 0.7;

      evOsc1.connect(evG1); evG1.connect(evBP);
      evOsc2.connect(evG2); evG2.connect(evBP);
      evBP.connect(evBus);
      evInvOsc.connect(evGInv); evGInv.connect(master);
      evBus.connect(master);

      // ── Tire Squeal (Warm Pink Stick-Slip Resonators + Smooth LFO Flutter)
      const squealSrc = makeLoopNoise(pinkBuf);
      const sqWarmLP = ctx.createBiquadFilter();
      sqWarmLP.type = "lowpass"; sqWarmLP.frequency.value = 2150; sqWarmLP.Q.value = 0.65;
      const sqLfo = makeOsc("sine", 14);
      const sqLfoG = ctx.createGain(); sqLfoG.gain.value = 34;
      const sqBP1 = ctx.createBiquadFilter();
      sqBP1.type = "bandpass"; sqBP1.frequency.value = 780; sqBP1.Q.value = 3.2;
      const sqBP2 = ctx.createBiquadFilter();
      sqBP2.type = "bandpass"; sqBP2.frequency.value = 1420; sqBP2.Q.value = 3.8;
      sqLfo.connect(sqLfoG); sqLfoG.connect(sqBP1.frequency);

      const sqGain = ctx.createGain(); sqGain.gain.value = 0;
      const sqPan = (typeof ctx.createStereoPanner === "function") ? ctx.createStereoPanner() : null;
      squealSrc.connect(sqWarmLP);
      sqWarmLP.connect(sqBP1); sqWarmLP.connect(sqBP2);
      sqBP1.connect(sqGain); sqBP2.connect(sqGain);
      if (sqPan) { sqGain.connect(sqPan); sqPan.connect(master); }
      else { sqGain.connect(master); }

      // ── Road Hum / Wet Spray / Gravel / Wind / Nitro / Kerbs (Warm Pink)
      const roadSrc = makeLoopNoise(pinkBuf);
      const roadBP = ctx.createBiquadFilter();
      roadBP.type = "bandpass"; roadBP.frequency.value = 125; roadBP.Q.value = 0.9;
      const roadGain = ctx.createGain(); roadGain.gain.value = 0;
      roadSrc.connect(roadBP); roadBP.connect(roadGain); roadGain.connect(master);

      const wetSrc = makeLoopNoise(pinkBuf);
      const wetHP = ctx.createBiquadFilter();
      wetHP.type = "bandpass"; wetHP.frequency.value = 1850; wetHP.Q.value = 0.7;
      const wetGain = ctx.createGain(); wetGain.gain.value = 0;
      wetSrc.connect(wetHP); wetHP.connect(wetGain); wetGain.connect(master);

      const gravelSrc = makeLoopNoise(pinkBuf);
      const gravelBP = ctx.createBiquadFilter();
      gravelBP.type = "bandpass"; gravelBP.frequency.value = 360; gravelBP.Q.value = 0.85;
      const gravelGain = ctx.createGain(); gravelGain.gain.value = 0;
      gravelSrc.connect(gravelBP); gravelBP.connect(gravelGain); gravelGain.connect(master);

      const windSrc = makeLoopNoise(pinkBuf);
      const windLP = ctx.createBiquadFilter();
      windLP.type = "bandpass"; windLP.frequency.value = 480; windLP.Q.value = 0.65;
      const windGain = ctx.createGain(); windGain.gain.value = 0;
      windSrc.connect(windLP); windLP.connect(windGain); windGain.connect(master);

      const nitroSrc = makeLoopNoise(pinkBuf);
      const nitroBP = ctx.createBiquadFilter();
      nitroBP.type = "bandpass"; nitroBP.frequency.value = 880; nitroBP.Q.value = 1.1;
      const nitroOsc = makeOsc("triangle", 135);
      const nitroOscG = ctx.createGain(); nitroOscG.gain.value = 0.16;
      const nitroGain = ctx.createGain(); nitroGain.gain.value = 0;
      nitroSrc.connect(nitroBP); nitroBP.connect(nitroGain);
      nitroOsc.connect(nitroOscG); nitroOscG.connect(nitroGain);
      nitroGain.connect(master);

      const kerbOsc = makeOsc("triangle", 34);
      const kerbLP = ctx.createBiquadFilter();
      kerbLP.type = "lowpass"; kerbLP.frequency.value = 190;
      const kerbGain = ctx.createGain(); kerbGain.gain.value = 0;
      kerbOsc.connect(kerbLP); kerbLP.connect(kerbGain); kerbGain.connect(master);

      // ── Rival Pack Proximity Hum ────────────────────────────────────────
      const rivOsc = makeOsc("triangle", 120);
      const rivLP = ctx.createBiquadFilter();
      rivLP.type = "lowpass"; rivLP.frequency.value = 420;
      const rivGain = ctx.createGain(); rivGain.gain.value = 0;
      const rivPan = (typeof ctx.createStereoPanner === "function") ? ctx.createStereoPanner() : null;
      rivOsc.connect(rivLP); rivLP.connect(rivGain);
      if (rivPan) { rivGain.connect(rivPan); rivPan.connect(master); }
      else { rivGain.connect(master); }

      this.nodes = {
        oscSub, oscMain, oscOver, iceLP, iceLP2, iceGain,
        intakeBP, intakeGain, gbOsc, gbBP, gbGain,
        evOsc1, evOsc2, evInvOsc, evBP, evBus, evGInv,
        sqBP1, sqBP2, sqGain, sqPan,
        roadBP, roadGain, wetGain, gravelGain,
        windLP, windGain, nitroBP, nitroGain,
        kerbOsc, kerbGain,
        rivOsc, rivLP, rivGain, rivPan
      };
    },

    silence() {
      this._lastParams = null;
      if (!this.ctx || !this.nodes) return;
      const t = this.ctx.currentTime;
      const n = this.nodes;
      const zeroNodes = [
        n.iceGain, n.intakeGain, n.gbGain, n.evBus, n.evGInv,
        n.sqGain, n.roadGain, n.wetGain, n.gravelGain,
        n.windGain, n.nitroGain, n.kerbGain, n.rivGain
      ];
      for (let i = 0; i < zeroNodes.length; i++) {
        if (zeroNodes[i] && zeroNodes[i].gain) {
          zeroNodes[i].gain.setTargetAtTime(0, t, 0.035);
        }
      }
    },

    _logEvent(type, detail) {
      if (this._eventLog.length > 64) this._eventLog.shift();
      this._eventLog.push({ type, detail, t: Date.now() });
    },

    updateFromVehicleFrame(inp) {
      const p = computeFrameParams(inp);
      this._lastParams = p;

      const nowMs = (typeof performance !== "undefined" && typeof performance.now === "function") ? performance.now() : Date.now();
      const tr = this._trk;

      // Edge-triggered gearshift bark & overrun exhaust crackles
      if (tr.gearIdx >= 0 && p.gearIdx !== tr.gearIdx && !p.isEVOnly && p.speedKmh > 12) {
        const isUp = p.gearIdx > tr.gearIdx;
        this.playShiftBark(isUp, p.vehType);
      }
      tr.gearIdx = p.gearIdx;

      if (!p.isEVOnly && tr.prevThrottle > 0.55 && p.throttle < 0.14 && p.rpmNorm > 0.45 && (nowMs - tr.lastPopT > 280)) {
        tr.lastPopT = nowMs;
        this.playOverrunPop(p.rpmNorm, p.vehType);
      }
      tr.prevThrottle = p.throttle;
      tr.prevRpmNorm = p.rpmNorm;

      if (this.muted || !this.ctx || this.ctx.state !== "running" || !this.nodes) {
        return p;
      }

      const t = this.ctx.currentTime;
      const n = this.nodes;
      const tau = 0.032;

      // Rev-limiter ignition cut flutter gate (28Hz pulse)
      const cutGate = p.revCutActive ? (((Math.floor(nowMs / 18)) % 2 === 0) ? 1.0 : 0.25) : 1.0;
      const gIce = this.getChannelGain("ice");
      const gEv = this.getChannelGain("ev");
      const gTire = this.getChannelGain("tire");
      const gSurf = this.getChannelGain("surface");
      const gAero = this.getChannelGain("aero");
      const gRiv = this.getChannelGain("rivals");

      // Update live channel meters (normalized 0..1 for mixer debug display)
      this._meters.ice = clamp(Math.max(p.iceGain, p.intakeGrowlGain, p.gearboxWhineGain) * gIce, 0, 1);
      this._meters.ev = clamp(Math.max(p.evWhineGain, p.evInverterGain) * gEv, 0, 1);
      this._meters.tire = clamp(p.tireSquealGain * gTire * 0.9, 0, 1);
      this._meters.surface = clamp(Math.max(p.roadHumGain, p.wetSprayGain, p.gravelGain) * gSurf, 0, 1);
      this._meters.aero = clamp(Math.max(p.windGain, p.nitroGain, p.kerbGain) * gAero, 0, 1);
      this._meters.rivals = clamp(p.rivalGain * gRiv, 0, 1);
      this._meters.impact = Math.max(0, (this._meters.impact || 0) * 0.88);
      if (nowMs - this._lastMeterUiT > 70) {
        this._lastMeterUiT = nowMs;
        this._updateMeterBars();
      }

      // 1. ICE Voice (2-stage muffler rolloff)
      n.oscSub.frequency.setTargetAtTime(Math.max(12, p.firingFreqHz * p.subRatio), t, tau);
      n.oscMain.frequency.setTargetAtTime(Math.max(20, p.firingFreqHz), t, tau);
      n.oscOver.frequency.setTargetAtTime(Math.max(30, p.firingFreqHz * p.overtoneRatio), t, tau);
      n.iceLP.frequency.setTargetAtTime(p.exhaustCutoffHz, t, tau);
      if (n.iceLP2) n.iceLP2.frequency.setTargetAtTime(Math.min(3400, p.exhaustCutoffHz * 1.45), t, tau);
      n.iceGain.gain.setTargetAtTime(p.iceGain * 0.36 * cutGate * gIce, t, 0.025);
      n.intakeBP.frequency.setTargetAtTime(Math.max(240, p.exhaustCutoffHz * 1.05), t, tau);
      n.intakeGain.gain.setTargetAtTime(p.intakeGrowlGain * 0.22 * gIce, t, tau);
      n.gbOsc.frequency.setTargetAtTime(p.gearboxWhineHz, t, tau);
      n.gbBP.frequency.setTargetAtTime(Math.min(2600, p.gearboxWhineHz * 1.05), t, tau);
      n.gbGain.gain.setTargetAtTime(p.gearboxWhineGain * 0.10 * gIce, t, tau);

      // 2. EV / Hybrid Smooth Turbine Voice
      n.evOsc1.frequency.setTargetAtTime(p.evMainHz, t, tau);
      n.evOsc2.frequency.setTargetAtTime(p.evHarmHz, t, tau);
      n.evInvOsc.frequency.setTargetAtTime(Math.min(3400, p.evHarmHz * 1.25), t, tau);
      n.evBP.frequency.setTargetAtTime(clamp(p.evMainHz * 2.2, 420, 2600), t, tau);
      n.evBus.gain.setTargetAtTime(p.evWhineGain * 0.22 * gEv, t, tau);
      n.evGInv.gain.setTargetAtTime(p.evInverterGain * 0.022 * gEv, t, tau);

      // 3. Tires, Wet Spray, Gravel (tire squeal boosted for clear slip feedback)
      n.sqBP1.frequency.setTargetAtTime(p.tireSquealFreq1, t, tau);
      n.sqBP2.frequency.setTargetAtTime(p.tireSquealFreq2, t, tau);
      n.sqGain.gain.setTargetAtTime(p.tireSquealGain * 0.68 * gTire, t, 0.025);
      if (n.sqPan && n.sqPan.pan) n.sqPan.pan.setTargetAtTime(p.tirePan, t, 0.05);

      n.roadBP.frequency.setTargetAtTime(p.roadHumHz, t, 0.05);
      n.roadGain.gain.setTargetAtTime(p.roadHumGain * 0.28 * gSurf, t, 0.04);
      n.wetGain.gain.setTargetAtTime(p.wetSprayGain * 0.22 * gSurf, t, 0.04);
      n.gravelGain.gain.setTargetAtTime(p.gravelGain * 0.32 * gSurf, t, 0.04);

      // 4. Wind / Nitro / Kerbs
      n.windLP.frequency.setTargetAtTime(p.windCutoffHz, t, 0.05);
      n.windGain.gain.setTargetAtTime(p.windGain * 0.22 * gAero, t, 0.05);
      n.nitroBP.frequency.setTargetAtTime(p.nitroHz, t, 0.04);
      n.nitroGain.gain.setTargetAtTime(p.nitroGain * 0.26 * gAero, t, 0.03);
      n.kerbOsc.frequency.setTargetAtTime(p.kerbFreqHz, t, 0.02);
      n.kerbGain.gain.setTargetAtTime(p.kerbGain * 0.26 * gAero, t, 0.02);

      // 5. Rival Proximity Hum
      n.rivOsc.frequency.setTargetAtTime(Math.max(20, p.rivalHz), t, 0.04);
      n.rivOsc.type = p.rivalIsEV ? "triangle" : "sawtooth";
      n.rivLP.frequency.setTargetAtTime(p.rivalIsEV ? 1600 : 480, t, 0.05);
      n.rivGain.gain.setTargetAtTime(p.rivalGain * 0.22 * gRiv, t, 0.04);
      if (n.rivPan && n.rivPan.pan) n.rivPan.pan.setTargetAtTime(p.rivalPan, t, 0.05);

      return p;
    },

    /* ── Procedural Transient One-Shot Events ───────────────────────────── */
    _canPlayOneShot(channelKey) {
      if (this.muted) return false;
      if (channelKey && this.getChannelGain(channelKey) <= 0.001) return false;
      if (!this.ctx && !this.ensureContext()) return false;
      return !!(this.ctx && this.masterGain && this.ctx.state === "running");
    },

    playLandingImpact(gForce, bottomOuts, hasSparks) {
      const g = clamp(Number.isFinite(gForce) ? gForce : 2.0, 1.0, 9.0);
      this._logEvent("landing", { g, bottomOuts: bottomOuts || 0 });
      const nowMs = (typeof performance !== "undefined" ? performance.now() : Date.now());
      if (nowMs - this._trk.lastLandT < 140) return;
      this._trk.lastLandT = nowMs;
      if (!this._canPlayOneShot("impact")) return;

      const chImp = this.getChannelGain("impact");
      this._meters.impact = Math.max(this._meters.impact || 0, clamp(g / 4.5, 0.35, 1.0));
      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      const lvl = clamp(0.28 + (g - 1.0) * 0.14, 0.28, 0.92) * chImp;

      // Heavy chassis suspension thump (115Hz -> 34Hz)
      const thump = ctx.createOscillator();
      const thumpG = ctx.createGain();
      thump.type = "sine";
      thump.frequency.setValueAtTime(118 + g * 8, t);
      thump.frequency.exponentialRampToValueAtTime(32, t + 0.19);
      thumpG.gain.setValueAtTime(0.55 * lvl, t);
      thumpG.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      thump.connect(thumpG); thumpG.connect(out);
      thump.start(t); thump.stop(t + 0.25);

      // Damper compression noise slam
      if (this._noiseBuf) {
        const ns = ctx.createBufferSource();
        ns.buffer = this._noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(340, t);
        bp.frequency.exponentialRampToValueAtTime(110, t + 0.15);
        bp.Q.value = 1.6;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.38 * lvl, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        ns.connect(bp); bp.connect(ng); ng.connect(out);
        ns.start(t); ns.stop(t + 0.19);
      }

      if ((bottomOuts || 0) > 0 || hasSparks) {
        this.playBottomOut(lvl);
      }
    },

    playBottomOut(intensity) {
      const lvl = clamp(Number.isFinite(intensity) ? intensity : 0.65, 0.2, 1.0);
      this._logEvent("bottomOut", { lvl });
      const nowMs = (typeof performance !== "undefined" ? performance.now() : Date.now());
      if (nowMs - this._trk.lastSparkT < 110) return;
      this._trk.lastSparkT = nowMs;
      if (!this._canPlayOneShot("impact")) return;

      const chImp = this.getChannelGain("impact");
      const lvlCh = lvl * chImp;
      this._meters.impact = Math.max(this._meters.impact || 0, clamp(lvl, 0.35, 1.0));
      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      // Sharp hydraulic bumpstop clack + metallic skidplate scrape sizzle
      const clack = ctx.createOscillator();
      const clackG = ctx.createGain();
      clack.type = "triangle";
      clack.frequency.setValueAtTime(420, t);
      clack.frequency.exponentialRampToValueAtTime(135, t + 0.075);
      clackG.gain.setValueAtTime(0.28 * lvlCh, t);
      clackG.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      clack.connect(clackG); clackG.connect(out);
      clack.start(t); clack.stop(t + 0.09);

      if (this._noiseBuf) {
        const ns = ctx.createBufferSource();
        ns.buffer = this._noiseBuf;
        const hp = ctx.createBiquadFilter();
        hp.type = "bandpass";
        hp.frequency.setValueAtTime(3600, t);
        hp.Q.value = 2.4;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.18 * lvlCh, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        ns.connect(hp); hp.connect(ng); ng.connect(out);
        ns.start(t); ns.stop(t + 0.13);
      }
    },

    playBump(strength) {
      const lvl = clamp(Number.isFinite(strength) ? strength : 0.5, 0.15, 1.0);
      const nowMs = (typeof performance !== "undefined" ? performance.now() : Date.now());
      if (nowMs - this._trk.lastBumpT < 95) return;
      this._trk.lastBumpT = nowMs;
      this._logEvent("bump", { lvl });
      if (!this._canPlayOneShot("impact")) return;

      const chImp = this.getChannelGain("impact");
      this._meters.impact = Math.max(this._meters.impact || 0, clamp(lvl * 0.7, 0.25, 0.9));
      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(98, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.09);
      g.gain.setValueAtTime(0.26 * lvl * chImp, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      o.connect(g); g.connect(out);
      o.start(t); o.stop(t + 0.12);
    },

    playCollision(intensity, pan) {
      const lvl = clamp(Number.isFinite(intensity) ? intensity : 0.7, 0.15, 1.0);
      this._logEvent("collision", { lvl, pan: pan || 0 });
      const nowMs = (typeof performance !== "undefined" ? performance.now() : Date.now());
      if (nowMs - this._trk.lastCollT < 130) return;
      this._trk.lastCollT = nowMs;
      if (!this._canPlayOneShot("impact")) return;

      const chImp = this.getChannelGain("impact");
      const lvlCh = lvl * chImp;
      this._meters.impact = 1.0;
      const ctx = this.ctx, t = ctx.currentTime;
      const dest = (typeof ctx.createStereoPanner === "function" && Number.isFinite(pan))
        ? (() => { const sp = ctx.createStereoPanner(); sp.pan.value = clamp(pan, -0.85, 0.85); sp.connect(this.masterGain); return sp; })()
        : this.masterGain;

      // 1. Bodywork kinetic slam
      const slam = ctx.createOscillator();
      const slamG = ctx.createGain();
      slam.type = "triangle";
      slam.frequency.setValueAtTime(165, t);
      slam.frequency.exponentialRampToValueAtTime(36, t + 0.18);
      slamG.gain.setValueAtTime(0.50 * lvlCh, t);
      slamG.gain.exponentialRampToValueAtTime(0.001, t + 0.21);
      slam.connect(slamG); slamG.connect(dest);
      slam.start(t); slam.stop(t + 0.22);

      // 2. Carbon / composite crunch noise
      if (this._noiseBuf) {
        const ns = ctx.createBufferSource();
        ns.buffer = this._noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(1450, t);
        bp.frequency.exponentialRampToValueAtTime(420, t + 0.16);
        bp.Q.value = 1.1;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.36 * lvlCh, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
        ns.connect(bp); bp.connect(ng); ng.connect(dest);
        ns.start(t); ns.stop(t + 0.18);
      }

      // 3. Metallic rim ping
      const ping = ctx.createOscillator();
      const pingG = ctx.createGain();
      ping.type = "sine";
      ping.frequency.setValueAtTime(1180 + Math.random() * 240, t);
      ping.frequency.exponentialRampToValueAtTime(620, t + 0.14);
      pingG.gain.setValueAtTime(0.14 * lvlCh, t);
      pingG.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      ping.connect(pingG); pingG.connect(dest);
      ping.start(t); ping.stop(t + 0.17);
    },

    playConeHit(speedMs) {
      const spd = clamp(Number.isFinite(speedMs) ? speedMs : 16, 2, 45);
      this._logEvent("cone", { spd });
      if (!this._canPlayOneShot("impact")) return;

      const chImp = this.getChannelGain("impact");
      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      const lvl = clamp(0.28 + spd * 0.015, 0.28, 0.72) * chImp;
      // Hollow PVC cone thwack + plastic snap
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(215 + Math.min(80, spd * 2), t);
      o.frequency.exponentialRampToValueAtTime(76, t + 0.09);
      g.gain.setValueAtTime(0.34 * lvl, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      o.connect(g); g.connect(out);
      o.start(t); o.stop(t + 0.12);

      const snap = ctx.createOscillator();
      const snapG = ctx.createGain();
      snap.type = "triangle";
      snap.frequency.setValueAtTime(980, t);
      snap.frequency.exponentialRampToValueAtTime(340, t + 0.04);
      snapG.gain.setValueAtTime(0.16 * lvl, t);
      snapG.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      snap.connect(snapG); snapG.connect(out);
      snap.start(t); snap.stop(t + 0.05);
    },

    playShiftBark(isUpshift, vehType) {
      this._logEvent("shift", { isUpshift: !!isUpshift, vehType });
      if (!this._canPlayOneShot("impact")) return;

      const chImp = this.getChannelGain("impact");
      this._meters.impact = Math.max(this._meters.impact || 0, 0.55);
      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      if (isUpshift) {
        // Sequential dog-box pneumatic ignition cut THUMP + BRAP
        if (this._noiseBuf) {
          const ns = ctx.createBufferSource();
          ns.buffer = this._noiseBuf;
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass";
          bp.frequency.setValueAtTime(vehType === "formula" ? 560 : 320, t);
          bp.Q.value = 1.6;
          const ng = ctx.createGain();
          ng.gain.setValueAtTime(0.18 * chImp, t);
          ng.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
          ns.connect(bp); bp.connect(ng); ng.connect(out);
          ns.start(t); ns.stop(t + 0.08);
        }
      } else {
        // Auto-blip rev-match bark on downshift
        const blip = ctx.createOscillator();
        const blipG = ctx.createGain();
        blip.type = "sawtooth";
        blip.frequency.setValueAtTime(vehType === "formula" ? 210 : 140, t);
        blip.frequency.exponentialRampToValueAtTime(vehType === "formula" ? 310 : 195, t + 0.06);
        blipG.gain.setValueAtTime(0.10 * chImp, t);
        blipG.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
        blip.connect(blipG); blipG.connect(out);
        blip.start(t); blip.stop(t + 0.10);
      }
    },

    playOverrunPop(rpmNorm, vehType) {
      this._logEvent("pop", { rpmNorm });
      if (!this._canPlayOneShot("impact")) return;
      const chImp = this.getChannelGain("impact");
      this._meters.impact = Math.max(this._meters.impact || 0, 0.5);
      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      const bursts = vehType === "gt3" ? 2 : 1;
      for (let b = 0; b < bursts; b++) {
        const dt = b * (0.06 + Math.random() * 0.05);
        if (this._noiseBuf) {
          const ns = ctx.createBufferSource();
          ns.buffer = this._noiseBuf;
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass";
          bp.frequency.setValueAtTime(380 + Math.random() * 240, t + dt);
          bp.Q.value = 2.0;
          const ng = ctx.createGain();
          ng.gain.setValueAtTime(0.18 * chImp, t + dt);
          ng.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.075);
          ns.connect(bp); bp.connect(ng); ng.connect(out);
          ns.start(t + dt); ns.stop(t + dt + 0.085);
        }
      }
    },

    playRedLightBeep(lightIdx) {
      this._logEvent("redLight", { lightIdx });
      if (!this._canPlayOneShot()) return;
      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(440 + Math.max(0, (lightIdx || 1) - 1) * 18, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      o.connect(g); g.connect(out);
      o.start(t); o.stop(t + 0.15);
    },

    playLightsOut() {
      this._logEvent("lightsOut", {});
      if (!this._canPlayOneShot()) return;
      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      const notes = [880, 1174.66];
      notes.forEach((f, idx) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "triangle";
        o.frequency.setValueAtTime(f, t + idx * 0.05);
        g.gain.setValueAtTime(0.24, t + idx * 0.05);
        g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.05 + 0.28);
        o.connect(g); g.connect(out);
        o.start(t + idx * 0.05); o.stop(t + idx * 0.05 + 0.30);
      });
    },

    playQualChime() {
      this._logEvent("qualChime", {});
      if (!this._canPlayOneShot()) return;
      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      [523.25, 783.99].forEach((f, idx) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sine";
        o.frequency.setValueAtTime(f, t + idx * 0.08);
        g.gain.setValueAtTime(0.14, t + idx * 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.08 + 0.22);
        o.connect(g); g.connect(out);
        o.start(t + idx * 0.08); o.stop(t + idx * 0.08 + 0.24);
      });
    },

    playFinishChime() {
      this._logEvent("finishChime", {});
      if (!this._canPlayOneShot()) return;
      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "triangle";
        o.frequency.setValueAtTime(f, t + idx * 0.09);
        g.gain.setValueAtTime(0.16, t + idx * 0.09);
        g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.09 + 0.36);
        o.connect(g); g.connect(out);
        o.start(t + idx * 0.09); o.stop(t + idx * 0.09 + 0.38);
      });
    },

    testChannel(key) {
      const ch = this.channels && this.channels[key];
      const gain = ch ? clamp(Number.isFinite(ch.gain) ? ch.gain : 1.0, 0.15, 2.0) : 1.0;
      this._logEvent("testChannel", { key, gain });
      this._meters[key] = 1.0;
      this._updateMeterBars();
      if (this.muted) this.setMuted(false);
      if (!this.ctx && !this.ensureContext()) return false;
      if (!this.ctx || !this.masterGain || this.ctx.state !== "running") return false;

      const ctx = this.ctx, t = ctx.currentTime, out = this.masterGain;
      const warmNoise = this._pinkBuf || this._noiseBuf;
      if (key === "ice") {
        const o = ctx.createOscillator();
        const o2 = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        o.type = "triangle";
        o2.type = "sawtooth";
        o.frequency.setValueAtTime(78, t);
        o.frequency.exponentialRampToValueAtTime(220, t + 0.28);
        o.frequency.exponentialRampToValueAtTime(115, t + 0.50);
        o2.frequency.setValueAtTime(156, t);
        o2.frequency.exponentialRampToValueAtTime(440, t + 0.28);
        o2.frequency.exponentialRampToValueAtTime(230, t + 0.50);
        lp.type = "lowpass"; lp.frequency.value = 680; lp.Q.value = 0.7;
        g.gain.setValueAtTime(0.24 * gain, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
        o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(out);
        o.start(t); o.stop(t + 0.54);
        o2.start(t); o2.stop(t + 0.54);
      } else if (key === "ev") {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sine";
        o.frequency.setValueAtTime(320, t);
        o.frequency.exponentialRampToValueAtTime(1350, t + 0.42);
        g.gain.setValueAtTime(0.20 * gain, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
        o.connect(g); g.connect(out);
        o.start(t); o.stop(t + 0.50);
      } else if (key === "tire" && warmNoise) {
        const ns = ctx.createBufferSource();
        ns.buffer = warmNoise;
        const bp1 = ctx.createBiquadFilter();
        bp1.type = "bandpass"; bp1.frequency.setValueAtTime(740, t); bp1.frequency.exponentialRampToValueAtTime(980, t + 0.35); bp1.Q.value = 3.2;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.42 * gain, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
        ns.connect(bp1); bp1.connect(g); g.connect(out);
        ns.start(t); ns.stop(t + 0.50);
      } else if (key === "surface" && warmNoise) {
        const ns = ctx.createBufferSource();
        ns.buffer = warmNoise;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass"; bp.frequency.value = 280; bp.Q.value = 0.85;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.32 * gain, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
        ns.connect(bp); bp.connect(g); g.connect(out);
        ns.start(t); ns.stop(t + 0.47);
      } else if (key === "aero" && warmNoise) {
        const ns = ctx.createBufferSource();
        ns.buffer = warmNoise;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass"; bp.frequency.setValueAtTime(520, t); bp.frequency.exponentialRampToValueAtTime(1280, t + 0.36); bp.Q.value = 0.9;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.30 * gain, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.44);
        ns.connect(bp); bp.connect(g); g.connect(out);
        ns.start(t); ns.stop(t + 0.46);
      } else if (key === "impact") {
        this.playLandingImpact(4.2, 1, false);
      } else if (key === "rivals") {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "triangle"; o.frequency.setValueAtTime(185, t); o.frequency.exponentialRampToValueAtTime(110, t + 0.42);
        g.gain.setValueAtTime(0.20 * gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
        o.connect(g); g.connect(out);
        o.start(t); o.stop(t + 0.46);
      }
      return true;
    },

    _ensureMixerDOM() {
      if (typeof document === "undefined" || typeof document.createElement !== "function" || !document.body) return null;
      let ov = document.getElementById("labsusAudioMixer");
      if (ov) return ov;

      ov = document.createElement("div");
      ov.id = "labsusAudioMixer";
      ov.style.cssText = "position:fixed;inset:0;z-index:100020;display:none;align-items:center;justify-content:center;background:rgba(4,9,17,0.72);backdrop-filter:blur(6px);padding:16px;";
      const card = document.createElement("div");
      card.style.cssText = "width:min(680px,95vw);max-height:90vh;overflow:auto;background:#0d1421;border:1px solid rgba(56,189,248,0.38);border-radius:12px;box-shadow:0 24px 64px rgba(0,0,0,0.68);padding:16px 18px;color:#e2e8f0;font-family:var(--font-sans,system-ui);";
      card.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;border-bottom:1px solid rgba(148,163,184,0.18);padding-bottom:10px;margin-bottom:12px;">
          <div>
            <div style="font-size:15px;font-weight:700;color:#f8fafc;">🎛️ 多通道声效混合与实时调试台</div>
            <div style="font-size:11.5px;color:#94a3b8;margin-top:2px;">独立调节引擎/电机/轮胎滑移/路面/碰撞等 7 路增益 (0–200%)，支持 [S] 独奏隔离调试</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button id="mixerResetBtn" style="padding:5px 10px;border-radius:6px;border:1px solid rgba(148,163,184,0.3);background:rgba(30,41,59,0.8);color:#cbd5e1;font-size:11.5px;cursor:pointer;">↺ 恢复默认</button>
            <button id="mixerCloseBtn" style="padding:5px 10px;border-radius:6px;border:1px solid rgba(248,113,113,0.4);background:rgba(127,29,29,0.5);color:#fecaca;font-size:11.5px;cursor:pointer;">✕ 关闭</button>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;background:rgba(15,23,42,0.8);border:1px solid rgba(56,189,248,0.2);margin-bottom:10px;">
          <button id="mixerMasterMuteBtn" style="padding:4px 10px;border-radius:6px;border:1px solid rgba(56,189,248,0.45);background:rgba(14,116,144,0.35);color:#e0f2fe;font-size:12px;font-weight:700;cursor:pointer;">🔊 总音开</button>
          <span style="font-size:12px;font-weight:600;color:#cbd5e1;">主音量</span>
          <input id="mixerMasterSlider" type="range" min="0" max="100" step="1" style="flex:1;accent-color:#38bdf8;cursor:pointer;">
          <span id="mixerMasterPct" style="min-width:44px;text-align:right;font:700 12px var(--font-mono,monospace);color:#38bdf8;">72%</span>
        </div>
        <div id="mixerRows" style="display:flex;flex-direction:column;gap:8px;"></div>
        <div style="margin-top:10px;font-size:11px;color:#94a3b8;line-height:1.45;">💡 提示：已默认将轮胎滑移增益调高至 135% 以便清晰分辨抓地临界与甩尾尖叫；点击 [S] 可单独监听某路声源，点击 [▶] 可立即试听该路波形。</div>
      `;
      ov.appendChild(card);
      document.body.appendChild(ov);

      const rowsHost = ov.querySelector("#mixerRows");
      AUDIO_CHANNEL_META.forEach((m) => {
        const row = document.createElement("div");
        row.dataset.chKey = m.key;
        row.style.cssText = "display:grid;grid-template-columns:auto 1fr auto minmax(120px,170px) 46px 52px;align-items:center;gap:8px;padding:7px 10px;border-radius:8px;background:rgba(15,23,42,0.65);border:1px solid rgba(148,163,184,0.16);";
        row.innerHTML = `
          <input type="checkbox" data-role="en" style="width:15px;height:15px;accent-color:#4ade80;cursor:pointer;" title="启用/关闭此通道">
          <div>
            <div style="font-size:12px;font-weight:600;color:#f1f5f9;">${m.label}</div>
            <div style="height:4px;background:rgba(30,41,59,0.95);border-radius:3px;overflow:hidden;margin-top:4px;">
              <div data-role="meter" style="height:100%;width:0%;background:linear-gradient(90deg,#22c55e,#facc15,#ef4444);transition:width 0.06s linear;"></div>
            </div>
          </div>
          <button data-role="solo" title="独奏调试此通道 (S)" style="padding:3px 7px;border-radius:5px;border:1px solid rgba(148,163,184,0.3);background:rgba(30,41,59,0.85);color:#cbd5e1;font:700 11px var(--font-mono,monospace);cursor:pointer;">S</button>
          <input type="range" data-role="gain" min="0" max="200" step="5" style="width:100%;accent-color:#4ade80;cursor:pointer;">
          <span data-role="pct" style="text-align:right;font:700 11.5px var(--font-mono,monospace);color:#cbd5e1;">100%</span>
          <button data-role="test" style="padding:3px 7px;border-radius:5px;border:1px solid rgba(56,189,248,0.35);background:rgba(14,116,144,0.28);color:#bae6fd;font-size:11px;cursor:pointer;">▶ 试听</button>
        `;
        row.querySelector('[data-role="en"]').onchange = (e) => {
          this.setChannel(m.key, { enabled: !!e.target.checked });
        };
        row.querySelector('[data-role="solo"]').onclick = () => {
          this.setChannel(m.key, { solo: "toggle" });
        };
        row.querySelector('[data-role="gain"]').oninput = (e) => {
          const val = Number(e.target.value) / 100;
          this.setChannel(m.key, { gain: val });
        };
        row.querySelector('[data-role="test"]').onclick = () => {
          this.testChannel(m.key);
        };
        rowsHost.appendChild(row);
      });

      ov.querySelector("#mixerCloseBtn").onclick = () => this.closeMixer();
      ov.querySelector("#mixerResetBtn").onclick = () => this.resetMixer();
      ov.querySelector("#mixerMasterMuteBtn").onclick = () => {
        this.toggleMute();
        this.syncMixerUI();
      };
      ov.querySelector("#mixerMasterSlider").oninput = (e) => {
        this.setVolume(Number(e.target.value) / 100);
        this.syncMixerUI();
      };
      ov.addEventListener("click", (e) => {
        if (e.target === ov) this.closeMixer();
      });
      return ov;
    },

    openMixer() {
      const ov = this._ensureMixerDOM();
      if (!ov) return false;
      this.syncMixerUI();
      ov.style.display = "flex";
      return true;
    },

    closeMixer() {
      if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
      const ov = document.getElementById("labsusAudioMixer");
      if (ov) ov.style.display = "none";
    },

    syncMixerUI() {
      if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
      const ov = document.getElementById("labsusAudioMixer");
      if (!ov) return;
      const mBtn = ov.querySelector("#mixerMasterMuteBtn");
      const mSl = ov.querySelector("#mixerMasterSlider");
      const mPct = ov.querySelector("#mixerMasterPct");
      if (mBtn) {
        mBtn.textContent = this.muted ? "🔇 总音关" : "🔊 总音开";
        mBtn.style.borderColor = this.muted ? "rgba(248,113,113,0.45)" : "rgba(56,189,248,0.45)";
        mBtn.style.background = this.muted ? "rgba(127,29,29,0.45)" : "rgba(14,116,144,0.35)";
      }
      if (mSl) mSl.value = String(Math.round((this.volume || 0) * 100));
      if (mPct) mPct.textContent = `${Math.round((this.volume || 0) * 100)}%`;
      ov.querySelectorAll("[data-ch-key]").forEach((row) => {
        const k = row.dataset.chKey;
        const ch = this.channels[k];
        if (!ch) return;
        const isSolo = this._soloKey === k;
        const dimmed = !ch.enabled || (this._soloKey && !isSolo);
        row.style.opacity = dimmed ? "0.52" : "1";
        const enEl = row.querySelector('[data-role="en"]');
        const sEl = row.querySelector('[data-role="solo"]');
        const gEl = row.querySelector('[data-role="gain"]');
        const pEl = row.querySelector('[data-role="pct"]');
        if (enEl) enEl.checked = !!ch.enabled;
        if (sEl) {
          sEl.style.background = isSolo ? "#f59e0b" : "rgba(30,41,59,0.85)";
          sEl.style.color = isSolo ? "#0b1120" : "#cbd5e1";
          sEl.style.borderColor = isSolo ? "#fbbf24" : "rgba(148,163,184,0.3)";
        }
        if (gEl) gEl.value = String(Math.round((ch.gain || 0) * 100));
        if (pEl) pEl.textContent = `${Math.round((ch.gain || 0) * 100)}%`;
      });
    },

    _updateMeterBars() {
      if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
      const ov = document.getElementById("labsusAudioMixer");
      if (!ov || ov.style.display === "none") return;
      ov.querySelectorAll("[data-ch-key]").forEach((row) => {
        const k = row.dataset.chKey;
        const bar = row.querySelector('[data-role="meter"]');
        if (bar) bar.style.width = `${Math.round(clamp(this._meters[k] || 0, 0, 1) * 100)}%`;
      });
    }
  };

  LABSUS_AUDIO.computeFrameParams = computeFrameParams;
  LABSUS_AUDIO.PROFILE_DEFAULTS = PROFILE_DEFAULTS;
  LABSUS_AUDIO.CHANNEL_META = AUDIO_CHANNEL_META;
  LABSUS_AUDIO.loadSettings();

  if (typeof window !== "undefined") {
    window.LABSUS_AUDIO = LABSUS_AUDIO;
    if (typeof document !== "undefined") {
      const unlock = () => {
        if (!LABSUS_AUDIO.muted) LABSUS_AUDIO.ensureContext();
      };
      const initDom = () => {
        LABSUS_AUDIO.syncButtons();
        document.querySelectorAll(".labsus-audio-toggle").forEach((btn) => {
          btn.addEventListener("click", () => {
            LABSUS_AUDIO.toggleMute();
          });
        });
        document.querySelectorAll(".labsus-audio-mixer-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            LABSUS_AUDIO.openMixer();
          });
        });
      };
      window.addEventListener("pointerdown", unlock, { passive: true });
      window.addEventListener("keydown", (e) => {
        unlock();
        const tag = e.target && e.target.tagName;
        if (tag && /INPUT|TEXTAREA|SELECT/i.test(tag)) return;
        if (e.key === "m" || e.key === "M") {
          LABSUS_AUDIO.toggleMute();
        }
      });
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) LABSUS_AUDIO.silence();
      });
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initDom);
      } else {
        initDom();
      }
    }
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { LABSUS_AUDIO, computeFrameParams, PROFILE_DEFAULTS };
  }
})(typeof window !== "undefined" ? window : globalThis);
