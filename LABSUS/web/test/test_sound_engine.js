"use strict";
/* ============================================================================
 * LABSUS · web/test/test_sound_engine.js
 * Procedural Web Audio Engine DSP & Stage Integration Regression Suite
 * Run: node web/test/test_sound_engine.js
 * ============================================================================ */

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const webDir = path.join(__dirname, "..");
const { loadStage, MODULES_01_11 } = require("./_stage_harness.js");

let pass = 0;
let fail = 0;
function chk(cond, msg) {
  if (cond) {
    pass++;
    console.log("  [PASS] " + msg);
  } else {
    fail++;
    console.error("  [FAIL] " + msg);
  }
}

/* Minimal mock AudioContext verifying full DSP node graph & AudioParam safety */
function makeMockAudioContext() {
  const makeParam = (init) => {
    const p = {
      value: init || 0,
      calls: [],
      setTargetAtTime(v, t, tau) {
        assert(Number.isFinite(v), "setTargetAtTime value finite: " + v);
        this.value = v;
        this.calls.push(["target", v, t, tau]);
      },
      setValueAtTime(v, t) {
        assert(Number.isFinite(v), "setValueAtTime value finite: " + v);
        this.value = v;
        this.calls.push(["set", v, t]);
      },
      exponentialRampToValueAtTime(v, t) {
        assert(Number.isFinite(v) && v > 0, "expRamp value finite positive: " + v);
        this.value = v;
        this.calls.push(["exp", v, t]);
      }
    };
    return p;
  };
  const makeNode = (extra) => Object.assign({
    connect() { return this; },
    disconnect() {},
    start() {},
    stop() {}
  }, extra || {});

  const created = { osc: 0, gain: 0, filter: 0, bufSrc: 0, panner: 0 };
  return {
    state: "running",
    currentTime: 1.25,
    sampleRate: 44100,
    destination: makeNode(),
    created,
    resume() { this.state = "running"; return Promise.resolve(); },
    createGain() { created.gain++; return makeNode({ gain: makeParam(1) }); },
    createOscillator() { created.osc++; return makeNode({ type: "sine", frequency: makeParam(440) }); },
    createBiquadFilter() { created.filter++; return makeNode({ type: "lowpass", frequency: makeParam(350), Q: makeParam(1) }); },
    createWaveShaper() { return makeNode({ curve: null, oversample: "none" }); },
    createDynamicsCompressor() {
      return makeNode({
        threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12),
        attack: makeParam(0.003), release: makeParam(0.25)
      });
    },
    createStereoPanner() { created.panner++; return makeNode({ pan: makeParam(0) }); },
    createBuffer(ch, len, sr) {
      const data = new Float32Array(len);
      return { getChannelData: () => data, length: len, sampleRate: sr, numberOfChannels: ch };
    },
    createBufferSource() { created.bufSrc++; return makeNode({ buffer: null, loop: false }); }
  };
}

console.log("=== test_sound_engine.js ===");

// 1. Direct module & HTML integration verification
const soundSrc = fs.readFileSync(path.join(webDir, "js", "30-sound-engine.js"), "utf8");
const htmlSrc = fs.readFileSync(path.join(webDir, "dwb-pro-v4.html"), "utf8");
const mod = require(path.join(webDir, "js", "30-sound-engine.js"));
const { LABSUS_AUDIO, computeFrameParams, PROFILE_DEFAULTS } = mod;

chk(typeof computeFrameParams === "function" && typeof LABSUS_AUDIO === "object", "1. Module exports LABSUS_AUDIO & computeFrameParams");
chk(htmlSrc.includes('src="js/30-sound-engine.js"'), "2. dwb-pro-v4.html loads js/30-sound-engine.js");
for (const btnId of ["audioToggleBtn", "chaosAudioBtn", "fsaeAudioBtn", "circuitAudioBtn", "skidpadAudioBtn", "slopeAudioBtn"]) {
  chk(htmlSrc.includes(`id="${btnId}"`), `3. Audio toggle UI control #${btnId} present in dwb-pro-v4.html`);
}
chk(!!PROFILE_DEFAULTS.formula && !!PROFILE_DEFAULTS.gt3 && !!PROFILE_DEFAULTS.baja, "4. Acoustic profiles exist for Formula / GT3 / Baja");

// 2. ICE Roar: Formula I4 vs GT3 V8 vs Baja I2 + Throttle/Speed/Limiter response
const pIdle = computeFrameParams({ vehType: "formula", u: 0, throttle: 0, brake: 0 });
const pLow = computeFrameParams({ vehType: "formula", u: 6, throttle: 0.45, brake: 0 });
const pMid = computeFrameParams({ vehType: "formula", u: 14, throttle: 0.9, brake: 0 });
const pWOT = computeFrameParams({ vehType: "formula", u: 68, throttle: 1.0, brake: 0 });
chk(pWOT.iceGain > pIdle.iceGain && pMid.firingFreqHz > pLow.firingFreqHz && pMid.gearIdx === pLow.gearIdx,
  `5. Formula ICE frequency & gain scale within gear (${pLow.firingFreqHz.toFixed(1)} -> ${pMid.firingFreqHz.toFixed(1)} Hz) & WOT`);
chk(pWOT.exhaustCutoffHz > pLow.exhaustCutoffHz && pWOT.intakeGrowlGain > pIdle.intakeGrowlGain,
  "6. Full throttle opens exhaust cutoff & intake induction roar");

const ptGt3 = { architecture: "ice", drive: "rwd", ice: { cyl: 8, layout: "V8", idleRpm: 900, redlineRpm: 8500 }, gearbox: { ratios: [3, 2.2, 1.7, 1.4, 1.15, 0.95] } };
const ptFsae = { architecture: "ice", drive: "rwd", ice: { cyl: 4, layout: "I4", idleRpm: 1500, redlineRpm: 13000 }, gearbox: { ratios: [3.6, 2.4, 1.9, 1.6, 1.35] } };
const v8At6k = computeFrameParams({ vehType: "gt3", ptSpec: ptGt3, ptOut: { iceRpm: 6000, gearIdx: 2 }, u: 45, throttle: 0.9 });
const i4At6k = computeFrameParams({ vehType: "formula", ptSpec: ptFsae, ptOut: { iceRpm: 6000, gearIdx: 2 }, u: 45, throttle: 0.9 });
chk(Math.abs(v8At6k.firingFreqHz - 400) < 1 && Math.abs(i4At6k.firingFreqHz - 200) < 1,
  `7. Cylinder firing order accurate (V8@6k=${v8At6k.firingFreqHz}Hz vs I4@6k=${i4At6k.firingFreqHz}Hz)`);

const cutAtRedline = computeFrameParams({ vehType: "formula", ptSpec: ptFsae, ptOut: { iceRpm: 12750, gearIdx: 3 }, u: 55, throttle: 0.95 });
chk(cutAtRedline.revCutActive === true, "8. Redline fuel-cut flutter activates near limiter");

// 3. EV & Hybrid Electric Motor Whine
const ptEV = {
  architecture: "ev", drive: "tv", ice: null,
  motorF: { peakTorqueNm: 350, peakPowerKw: 250, maxRpm: 16000 },
  motorR: { peakTorqueNm: 350, peakPowerKw: 250, maxRpm: 16000 },
  gearbox: { ratios: [9.73] }
};
const evSlow = computeFrameParams({ vehType: "gt3", ptSpec: ptEV, ptOut: { iceRpm: 0, shiftRpm: 2500, gearIdx: 0 }, u: 12, throttle: 0.7 });
const evFast = computeFrameParams({ vehType: "gt3", ptSpec: ptEV, ptOut: { iceRpm: 0, shiftRpm: 12500, gearIdx: 0 }, u: 56, throttle: 0.95 });
const evRegen = computeFrameParams({ vehType: "gt3", ptSpec: ptEV, ptOut: { iceRpm: 0, shiftRpm: 9000, gearIdx: 0 }, u: 40, throttle: 0.0, brake: 0.85 });
chk(evFast.isEVOnly && evFast.iceGain === 0 && evSlow.iceGain === 0, "9. Pure EV suppresses all ICE sound (iceGain === 0)");
chk(evFast.evWhineGain > 0.3 && evFast.evMainHz > evSlow.evMainHz && evFast.evHarmHz > evSlow.evHarmHz,
  `10. EV motor & helical pitch climb with motor RPM (${evSlow.evMainHz.toFixed(0)} -> ${evFast.evMainHz.toFixed(0)} Hz)`);
chk(evRegen.evInverterGain > 0.08 && evRegen.evWhineGain > 0.2, "11. EV regenerative braking drives pitched inverter whine");

const ptP3 = {
  architecture: "p3", drive: "fwd",
  ice: { cyl: 4, layout: "I4", idleRpm: 800, redlineRpm: 6500 },
  motorR: { peakTorqueNm: 300, peakPowerKw: 100, maxRpm: 8000 },
  gearbox: { ratios: [3.5, 2.1, 1.5, 1.1, 0.9] }
};
const p3Blend = computeFrameParams({ vehType: "gt3_sport", ptSpec: ptP3, ptOut: { iceRpm: 4400, gearIdx: 2 }, u: 32, throttle: 0.85 });
chk(p3Blend.iceGain > 0.25 && p3Blend.evWhineGain > 0.1, "12. P3 Hybrid simultaneously layers ICE roar and electric motor whine");

// 4. Tire Squeal, Wet Spray, Off-Track Gravel
const noSlip = computeFrameParams({
  vehType: "formula", u: 30, v: 0, throttle: 0.5,
  tel: { Fz: { FL: 700, FR: 700, RL: 800, RR: 800 }, alpha: { FL: 0.005, FR: 0.005, RL: 0.003, RR: 0.003 }, kappa: { FL: 0.01, FR: 0.01, RL: 0.02, RR: 0.02 }, ay: 0.1 }
});
const moderateSlide = computeFrameParams({
  vehType: "formula", u: 28, v: 1.0, throttle: 0.65,
  tel: { Fz: { FL: 500, FR: 900, RL: 550, RR: 950 }, alpha: { FL: 0.055, FR: 0.065, RL: 0.06, RR: 0.07 }, kappa: { FL: 0.02, FR: 0.02, RL: 0.05, RR: 0.05 }, ay: 1.05 }
});
const hardSlide = computeFrameParams({
  vehType: "formula", u: 30, v: 2.2, throttle: 0.8,
  tel: { Fz: { FL: 350, FR: 1100, RL: 380, RR: 1150 }, alpha: { FL: 0.14, FR: 0.16, RL: 0.19, RR: 0.21 }, kappa: { FL: 0.04, FR: 0.05, RL: 0.14, RR: 0.16 }, ay: 1.6 }
});
const wetSlide = computeFrameParams({
  vehType: "formula", u: 30, v: 1.8, throttle: 0.6, surface: "wet", mu: 0.72,
  tel: { Fz: { FL: 500, FR: 900, RL: 520, RR: 960 }, alpha: { FL: 0.13, FR: 0.14, RL: 0.15, RR: 0.16 }, kappa: { FL: 0.05, FR: 0.05, RL: 0.12, RR: 0.12 }, ay: 0.9 }
});
const offTrack = computeFrameParams({
  vehType: "formula", u: 24, throttle: 0.4, surface: "gravel", mu: 0.78,
  tel: { Fz: { FL: 600, FR: 600, RL: 700, RR: 700 }, alpha: { FL: 0.12, FR: 0.12, RL: 0.15, RR: 0.15 }, kappa: { FL: 0.1, FR: 0.1, RL: 0.1, RR: 0.1 } }
});
chk(noSlip.tireSquealGain === 0 && noSlip.roadHumGain > 0, "13. Pure grip produces rolling hum with zero squeal");
chk(moderateSlide.tireSquealGain > 0.35 && hardSlide.tireSquealGain > 0.75 && hardSlide.tireSquealFreq1 > 700 && hardSlide.tirePan > 0.1,
  `14. Slip triggers boosted directional rubber squeal (mod=${moderateSlide.tireSquealGain.toFixed(2)}, hard=${hardSlide.tireSquealGain.toFixed(2)}, pan=${hardSlide.tirePan.toFixed(2)})`);
chk(wetSlide.isWet && wetSlide.wetSprayGain > 0.2 && wetSlide.tireSquealGain < hardSlide.tireSquealGain,
  "15. Wet surface shifts screech into water spray hiss");
chk(offTrack.isGravel && offTrack.gravelGain > 0.3 && offTrack.tireSquealGain === 0,
  "16. Off-track gravel triggers gravel rumble & suppresses asphalt squeal");

// 5. Airborne, Kerbs, Nitro, DRS, Rival Doppler Passby
const airFrame = computeFrameParams({ vehType: "pearl", u: 42, isAirborne: true, boosting: true, throttle: 1.0, tel: { Fz: { FL: 0, FR: 0, RL: 0, RR: 0 }, airborneWheels: 4 } });
chk(airFrame.isAirborne && airFrame.tireSquealGain === 0 && airFrame.roadHumGain === 0 && airFrame.windGain > 0.15 && airFrame.nitroGain > 0.4,
  "17. Airborne zeroes road/tire contact while retaining aero wind & nitro afterburner");

const kerbFrame = computeFrameParams({ vehType: "gt3", u: 38, tel: { isKerb: { FL: true, FR: false, RL: true, RR: false }, Fz: { FL: 3000, FR: 3000, RL: 3200, RR: 3200 } } });
chk(kerbFrame.kerbHit && kerbFrame.kerbGain > 0.3 && kerbFrame.kerbFreqHz > 40, "18. FIA kerb traversal triggers speed-coupled rumble");

const rivalApproaching = computeFrameParams({
  vehType: "formula", u: 40,
  rivals: [{ relS: -8.0, relD: 2.5, u: 56, vehType: "gt3", ptSpec: ptGt3, ptOut: { iceRpm: 6200, gearIdx: 3 } }]
});
const rivalReceding = computeFrameParams({
  vehType: "formula", u: 40,
  rivals: [{ relS: 8.0, relD: -2.5, u: 56, vehType: "gt3", ptSpec: ptGt3, ptOut: { iceRpm: 6200, gearIdx: 3 } }]
});
chk(rivalApproaching.rivalGain > 0.15 && rivalApproaching.rivalHz > rivalReceding.rivalHz && rivalApproaching.rivalPan > 0 && rivalReceding.rivalPan < 0,
  `19. Nearby Chaos rival Doppler & stereo pan active (${rivalApproaching.rivalHz.toFixed(1)} vs ${rivalReceding.rivalHz.toFixed(1)} Hz)`);

// 6. Live Mock AudioContext Synthesis Lifecycle + All Event One-Shots
const mockWin = {
  AudioContext: function () { return makeMockAudioContext(); },
  addEventListener() {}, removeEventListener() {},
  localStorage: { getItem: () => null, setItem() {} }
};
const sandbox = {
  window: mockWin,
  Math, JSON, Date, Number, String, Boolean, Array, Object, Error, Float32Array,
  performance: { now: () => mockNow },
  document: { readyState: "complete", addEventListener() {}, querySelectorAll: () => [] },
  console
};
sandbox.globalThis = sandbox;
let mockNow = 1000;
vm.createContext(sandbox);
vm.runInContext(soundSrc, sandbox);
const AU = sandbox.window.LABSUS_AUDIO;

chk(AU.ensureContext() === true && AU.initialized === true && AU.ctx.created.osc >= 8 && AU.ctx.created.filter >= 8,
  "20. Mock AudioContext builds full multi-oscillator & multi-filter WebAudio graph");

AU._eventLog.length = 0;
AU.updateFromVehicleFrame({ vehType: "formula", u: 18, throttle: 0.9, ptSpec: ptFsae, ptOut: { iceRpm: 9000, gearIdx: 0 } });
mockNow = 1500;
AU.updateFromVehicleFrame({ vehType: "formula", u: 32, throttle: 0.95, ptSpec: ptFsae, ptOut: { iceRpm: 11200, gearIdx: 2 } });
mockNow = 2000;
AU.updateFromVehicleFrame({ vehType: "formula", u: 31, throttle: 0.0, ptSpec: ptFsae, ptOut: { iceRpm: 10500, gearIdx: 2 } });
AU.playLandingImpact(4.4, 2, true);
mockNow = 2400;
AU.playCollision(0.85, -0.4);
AU.playConeHit(21.5);
AU.playRedLightBeep(5);
AU.playLightsOut();
AU.playQualChime();
AU.playFinishChime();

const evTypes = new Set(AU._eventLog.map(e => e.type));
for (const reqEv of ["shift", "pop", "landing", "bottomOut", "collision", "cone", "redLight", "lightsOut", "qualChime", "finishChime"]) {
  chk(evTypes.has(reqEv), `21. Triggered sound event logged & synthesized safely: ${reqEv}`);
}

AU.setMuted(true);
chk(AU.muted === true && AU.masterGain.gain.value === 0, "22. Mute cleanly zeroes master gain & persists state");
AU.setMuted(false);
chk(AU.muted === false && AU.masterGain.gain.value > 0, "23. Unmute cleanly restores master gain");
AU.silence();
chk(AU.nodes.iceGain.gain.value === 0 && AU.nodes.evBus.gain.value === 0 && AU.nodes.sqGain.gain.value === 0,
  "24. silence() fades all continuous engine/motor/tire gains to 0");

// 6-b. Multi-channel Mixer, Solo Debug & Channel Test
chk(AU.channels && AU.channels.tire && AU.channels.tire.gain === 1.35 && Object.keys(AU.channels).length === 7,
  "24b. 7-channel audio mixer initialized with boosted 135% default tire channel");
AU.setChannel("tire", { gain: 1.85, solo: true });
chk(Math.abs(AU.getChannelGain("tire") - 1.85) < 1e-6 && AU.getChannelGain("ice") === 0 && AU.getChannelGain("ev") === 0,
  "24c. Solo debug isolates tire channel (1.85) while muting non-solo channels (ice=0, ev=0)");
AU.testChannel("tire");
chk(AU._eventLog.some(e => e.type === "testChannel" && e.detail && e.detail.key === "tire"),
  "24d. testChannel('tire') auditions single channel and logs verification event");
AU.resetMixer();
chk(AU._soloKey === null && AU.getChannelGain("tire") === 1.35 && AU.getChannelGain("ice") === 1.0,
  "24e. resetMixer() restores default 7-channel gains and clears solo state");

// 7. Full Integration Run in All Stages (Headless Stage Simulation Verification)
for (const stgFile of ["11b-stage-slope.js", "11c-stage-skidpad.js", "11f-stage-circuit.js", "24b-fsae-stage.js", "29b-chaos-stage.js"]) {
  const txt = fs.readFileSync(path.join(webDir, "js", stgFile), "utf8");
  chk(txt.includes("LABSUS_AUDIO.updateFromVehicleFrame") && txt.includes("LABSUS_AUDIO.silence()"),
    `25. Stage ${stgFile} hooked into LABSUS_AUDIO frame loop & close/pause silence`);
}

// Verify combined load with Chaos + FSAE headless stages works seamlessly
const { ctx: stageCtx } = loadStage([
  ...MODULES_01_11, "02b-livery-modes.js", "14-tire-lab.js",
  "16-powertrain.js", "16b-powertrain-ui.js", "16c-perf-tiers.js",
  "24-fsae-arena.js", "24b-fsae-stage.js", "29-chaos-arena.js", "29b-chaos-stage.js",
  "30-sound-engine.js"
]);
stageCtx.CHAOS_STAGE.active = true;
stageCtx.CHAOS_STAGE.headless = true;
stageCtx.chaosStartGridLaunch({ fixedHold: 0.2 });
let chaosErr = null;
try {
  for (let i = 0; i < 60; i++) stageCtx.chaosStepSimulation(1 / 60);
} catch (e) { chaosErr = e; }
chk(!chaosErr && typeof stageCtx.LABSUS_AUDIO === "object", "26. Full Chaos + Sound Engine headless simulation executes with 0 errors");

console.log(`\nResult: ${pass}/${pass + fail} PASS`);
process.exit(fail > 0 ? 1 : 0);
