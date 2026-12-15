/**
 * test_snapshot_workers.js —— Phase A1 Stateless VehicleSnapshot & Native ESM Worker Pool Suite
 *
 * Verifies:
 *   1. Native ES Module runtime (`web/core/sim-runtime.js`) + `compileVehicleSnapshot`
 *   2. Private `POWERTRAIN.create()` instance isolation (zero global spec/state leak)
 *   3. `VehicleDynamics15DOF(snapshot)` isolation from global `S`, `SIM`, `POWERTRAIN`, `SLOPE_STAGE`
 *   4. `CAR_CAPABILITY` + `LAT_BENCH` + `LONG_BENCH` + `RIDE_BENCH` snapshot parity & non-mutation
 *   5. `SimWorkerPool` (`node:worker_threads`) bit-exact parity against single-thread baseline
 *   6. HTTP origin guard + `dwb-pro-v4.html` native ESM Worker wiring
 *   7. Phase C `<script type="module">` shell migration + topological DAG & isolated strict boot
 *   8. Phase D canonical V3 production coordinate convention (`X=outboard / Y=forward / Z=up`)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadStage, MODULES_01_11, makeFakeEl } = require('./_stage_harness.js');

const webDir = path.join(__dirname, '..');
const checks = [];
function assert(cond, msg) {
  checks.push({ cond: !!cond, msg });
  if (!cond) {
    console.error(`[FAIL] ${msg}`);
    process.exit(1);
  }
  console.log(`[PASS] ${msg}`);
}

async function main() {
  console.log('=== 1. Native ESM Core Runtime & Worker Pool Import ===');
  const rt = await import('../core/sim-runtime.js');
  const { SimWorkerPool } = await import('../core/worker-pool.js');

  assert(typeof rt.VehicleDynamics15DOF === 'function', 'ESM runtime exports VehicleDynamics15DOF');
  assert(typeof rt.compileVehicleSnapshot === 'function', 'ESM runtime exports compileVehicleSnapshot');
  assert(typeof rt.POWERTRAIN.create === 'function', 'ESM runtime exports POWERTRAIN.create');
  assert(typeof rt.CAR_CAPABILITY.measure === 'function', 'ESM runtime exports CAR_CAPABILITY');
  assert(typeof rt.RIDE_BENCH.run === 'function', 'ESM runtime exports RIDE_BENCH');
  assert(typeof rt.LAT_BENCH.steadyCircle === 'function', 'ESM runtime exports LAT_BENCH');
  assert(typeof rt.LONG_BENCH.accelTest === 'function', 'ESM runtime exports LONG_BENCH');
  assert(typeof rt.ChaosTrackPath === 'function', 'ESM runtime exports ChaosTrackPath');

  console.log('=== 2. POWERTRAIN.create() Private Instance Isolation ===');
  const specBase = rt.POWERTRAIN.defaultSpec();
  const evSpec = rt.POWERTRAIN_PRESETS['EV 双电机 AWD-TV'];
  const gtSpec = rt.POWERTRAIN_PRESETS['GT3 V8 RWD 6MT'];
  assert(!!evSpec && !!gtSpec, 'Loaded EV and GT3 powertrain presets');

  rt.POWERTRAIN.setSpec(specBase);
  const origArch = rt.POWERTRAIN.spec.architecture;
  const ptEv = rt.POWERTRAIN.create(evSpec);
  const ptGt = rt.POWERTRAIN.create(gtSpec);

  const outEv = ptEv.step(0.002, { throttle: 0.9, brake: 0, shiftCmd: 0 }, { FL: 40, FR: 40, RL: 40, RR: 40 });
  const outGt = ptGt.step(0.002, { throttle: 0.9, brake: 0, shiftCmd: 0 }, { FL: 40, FR: 40, RL: 40, RR: 40 });
  assert(rt.POWERTRAIN.spec.architecture === origArch, 'Global POWERTRAIN.spec untouched after private instance steps');
  assert(ptEv.spec.architecture === 'ev' && ptGt.spec.architecture === 'ice', 'Private powertrain specs remain isolated');
  assert(outEv.tFront > 0 && outGt.tFront === 0, 'AWD EV drives front axle while RWD GT3 keeps front axle zero');

  console.log('=== 3. VehicleSnapshot Immutability & Cross-Car Non-Contamination ===');
  const { ctx } = loadStage([...MODULES_01_11, '16-powertrain.js', '16b-powertrain-ui.js', '18-ride-bench.js', '20-lat-bench.js', '21-car-capability.js', '23-long-bench.js']);
  ctx.loadVehiclePreset('formula');
  const snapFormula = ctx.compileVehicleSnapshot(ctx.S, ctx.SIM, { ptSpec: evSpec });
  ctx.loadVehiclePreset('gt3');
  const snapGt3 = ctx.compileVehicleSnapshot(ctx.S, ctx.SIM, { ptSpec: gtSpec });

  // Mutate globals aggressively after snapshot compilation
  ctx.S.mTotal = 8888;
  ctx.S.pitchInertia = false;
  ctx.POWERTRAIN.setSpec(rt.POWERTRAIN_PRESETS['THS 功率分流']);
  ctx.SLOPE_STAGE = { active: true, liveTuning: { k_f_pct: 90 }, stats: { bottomOutCount: { FL: 0, FR: 0, RL: 0, RR: 0, chassis: 0 } } };
  ctx.CIRCUIT_STAGE = { active: true, mu: 0.25 };

  const carF = new ctx.VehicleDynamics15DOF(snapFormula, 16);
  const carG = new ctx.VehicleDynamics15DOF(snapGt3, 16);
  assert(Math.abs(carF.m - 235) < 1e-6 && Math.abs(carG.m - 1250) < 1e-6,
    'Snapshot engines ignore mutated global S.mTotal');
  const tpF = carF.resolveTireParams('front');
  const tpG = carG.resolveTireParams('front');
  assert(Math.abs(tpF.FzRef - (235 * 9.81 / 4)) < 1e-6 && Math.abs(tpG.FzRef - (1250 * 9.81 / 4)) < 1e-6,
    'resolveTireParams().FzRef uses per-car snapshot mass, not global S.mTotal');

  for (let i = 0; i < 60; i++) {
    carF.step({ steer: 2, throttle: 0.8, brake: 0 }, { grade: 0, bumpNoise: 0 }, 0.002);
    carG.step({ steer: 2, throttle: 0.8, brake: 0 }, { grade: 0, bumpNoise: 0 }, 0.002);
  }
  assert(ctx.POWERTRAIN.spec.architecture === 'powersplit',
    'Stepping EV and ICE snapshot cars left global POWERTRAIN.spec untouched');
  assert(ctx.SLOPE_STAGE.stats.bottomOutCount.chassis === 0,
    'Snapshot simulation never writes into global SLOPE_STAGE.stats');

  // Verify LONG_BENCH does not mutate global S.pitchInertia
  const longSnapRes = ctx.LONG_BENCH.accelTest({ snapshot: snapGt3, distM: 25, maxSecs: 3.0 });
  assert(ctx.S.pitchInertia === false, 'LONG_BENCH.accelTest({ snapshot }) does not mutate global S.pitchInertia');
  assert(longSnapRes.peakAxG > 0.2 && longSnapRes.reached, 'LONG_BENCH.accelTest runs cleanly on snapshot');

  // Verify CAR_CAPABILITY respects per-car snapshot when LAT_BENCH is active
  ctx.loadVehiclePreset('formula'); // global S is now 235 kg
  const capGt3FromFormulaHost = ctx.CAR_CAPABILITY.measure({ snapshot: snapGt3, quick: true, force: true });
  ctx.loadVehiclePreset('gt3'); // global S matches snapGt3 (1250 kg)
  const capGt3FromGt3Host = ctx.CAR_CAPABILITY.measure({ snapshot: snapGt3, quick: true, force: true });
  assert(Math.abs(capGt3FromFormulaHost.W - 1250 * 9.81) < 1e-6,
    'CAR_CAPABILITY.measure({ snapshot }) uses snapshot mass even when global S is a different vehicle');
  assert(Math.abs(capGt3FromFormulaHost.ay0 - capGt3FromGt3Host.ay0) < 1e-9 &&
         Math.abs(capGt3FromFormulaHost.brk0 - capGt3FromGt3Host.brk0) < 1e-9 &&
         Math.abs(capGt3FromFormulaHost.acc0 - capGt3FromGt3Host.acc0) < 1e-9,
    'CAR_CAPABILITY + LAT_BENCH yields bit-identical capability regardless of global S');

  console.log('=== 4. Node worker_threads Pool Bit-Parity & Multi-Core Fan-Out ===');
  const snapBaja = (() => {
    ctx.loadVehiclePreset('baja');
    return ctx.compileVehicleSnapshot(ctx.S, ctx.SIM);
  })();
  const snapSport = (() => {
    ctx.loadVehiclePreset('gt3_sport');
    return ctx.compileVehicleSnapshot(ctx.S, ctx.SIM);
  })();

  // Clean JSON round-trip verifies Worker postMessage structuredClone safety
  const clonedSnaps = [snapFormula, snapGt3, snapBaja, snapSport].map(s => JSON.parse(JSON.stringify(s)));

  const syncRide = rt.executeSimTask({ type: 'runRideBench', snapshot: clonedSnaps[0], test: 'step', opts: { ampMm: 5, dur: 1.0 } });
  const syncLat = rt.executeSimTask({ type: 'runLatBench', snapshot: clonedSnaps[1], method: 'steadyCircle', opts: { speed: 14, steerDeg: 6, dur: 3.0, avgSecs: 1.0 } });
  const syncLong = rt.executeSimTask({ type: 'runLongBench', snapshot: clonedSnaps[1], method: 'brakeTest', opts: { vStartKmh: 90, pedal: 0.95, maxSecs: 4.0 } });
  const syncCaps = clonedSnaps.map(s => rt.executeSimTask({ type: 'chaosForCar', snapshot: s, quick: true }));

  const pool = new SimWorkerPool({ maxWorkers: 4 });
  try {
    const t0 = Date.now();
    const batchRes = await pool.runBatch([
      { type: 'runRideBench', snapshot: clonedSnaps[0], test: 'step', opts: { ampMm: 5, dur: 1.0 } },
      { type: 'runLatBench', snapshot: clonedSnaps[1], method: 'steadyCircle', opts: { speed: 14, steerDeg: 6, dur: 3.0, avgSecs: 1.0 } },
      { type: 'runLongBench', snapshot: clonedSnaps[1], method: 'brakeTest', opts: { vStartKmh: 90, pedal: 0.95, maxSecs: 4.0 } }
    ]);
    const stats = pool.getStats();
    assert(stats.backend === 'node:worker_threads' && stats.activeWorkers >= 2,
      `SimWorkerPool runs real multi-thread workers (${stats.backend}, workers=${stats.activeWorkers})`);

    assert(Math.abs(batchRes[0].metrics.t63Ms - syncRide.metrics.t63Ms) < 1e-12,
      `Worker vs sync Ride step t63Ms bit-parity (Δ=${Math.abs(batchRes[0].metrics.t63Ms - syncRide.metrics.t63Ms).toExponential(2)})`);
    assert(Math.abs(batchRes[1].metrics.ayG - syncLat.metrics.ayG) < 1e-12,
      `Worker vs sync Lat steadyCircle ayG bit-parity (Δ=${Math.abs(batchRes[1].metrics.ayG - syncLat.metrics.ayG).toExponential(2)})`);
    assert(Math.abs(batchRes[2].stopDistM - syncLong.stopDistM) < 1e-12,
      `Worker vs sync Long brake stopDistM bit-parity (Δ=${Math.abs(batchRes[2].stopDistM - syncLong.stopDistM).toExponential(2)})`);

    const workerCaps = await pool.measureCapabilitiesParallel(clonedSnaps, { quick: true });
    const elapsedMs = Date.now() - t0;
    assert(workerCaps.length === 4, `Parallel Chaos capability profiling completed 4 cars in ${elapsedMs}ms`);
    for (let i = 0; i < 4; i++) {
      assert(
        Math.abs(workerCaps[i].cap.ay0 - syncCaps[i].cap.ay0) < 1e-12 &&
        Math.abs(workerCaps[i].cap.brk0 - syncCaps[i].cap.brk0) < 1e-12 &&
        Math.abs(workerCaps[i].cap.acc0 - syncCaps[i].cap.acc0) < 1e-12,
        `Worker vs sync Chaos car[${i}] capability bit-parity exact`
      );
    }
  } finally {
    await pool.terminate();
  }

  console.log('=== 5. Frontend ESM Tag & HTTP Origin Guard ===');
  const html = fs.readFileSync(path.join(webDir, 'dwb-pro-v4.html'), 'utf8');
  assert(/<script\s+type="module"\s+src="core\/worker-pool\.js"><\/script>/.test(html),
    'dwb-pro-v4.html loads core/worker-pool.js via <script type="module">');

  const bootSrc = fs.readFileSync(path.join(webDir, 'js', '11h-stage-bootstrap.js'), 'utf8');
  assert(/location\.protocol\s*!==\s*["']file:["']/.test(bootSrc) && /labsusHttpWarn/.test(bootSrc),
    '11h-stage-bootstrap.js enforces user-facing HTTP origin warning when opened on file://');

  const appnd = [];
  const fakeDoc = {
    body: { appendChild: (el) => appnd.push(el) },
    getElementById: () => null,
    createElement: (tag) => ({ tag, id: '', style: {}, textContent: '' })
  };
  const guardMatch = bootSrc.match(/\(function checkHttpOriginGuard\(\)[\s\S]*?\)\(\);/);
  assert(!!guardMatch, 'Found checkHttpOriginGuard IIFE');
  const fileSb = { window: {}, location: { protocol: 'file:' }, document: fakeDoc, console: { warn() {} } };
  vm.runInNewContext(guardMatch[0], fileSb);
  assert(appnd.length === 1 && appnd[0].id === 'labsusHttpWarn', 'HTTP guard renders banner on file://');

  const httpAppnd = [];
  const httpSb = {
    window: {},
    location: { protocol: 'http:' },
    document: { ...fakeDoc, body: { appendChild: (el) => httpAppnd.push(el) } },
    console: { warn() {} }
  };
  vm.runInNewContext(guardMatch[0], httpSb);
  assert(httpAppnd.length === 0, 'HTTP guard stays silent on http://');

  console.log('=== 6. Chaos Parallel Warmup & FULL_REPORT Worker Parity ===');
  const chaos = loadStage([
    ...MODULES_01_11,
    '02b-livery-modes.js', '02c-vehicle-classes.js',
    '16-powertrain.js', '16b-powertrain-ui.js', '16c-perf-tiers.js', '17-damper4q.js',
    '18-ride-bench.js', '19-compare.js', '20-lat-bench.js', '21-car-capability.js',
    '23-long-bench.js', '24-fsae-arena.js', '24b-fsae-stage.js',
    '26-report-charts.js', '25-full-report.js', '29-chaos-arena.js', '29b-chaos-stage.js'
  ]).ctx;
  chaos.loadVehiclePreset('formula');
  assert(typeof chaos.chaosWarmCapabilities === 'function' &&
         typeof chaos.chaosStartQualifyingParallel === 'function' &&
         typeof chaos.chaosStartGridLaunchParallel === 'function',
    '29b-chaos-stage.js exports parallel capability warmup & launchers');

  const warmPool = new SimWorkerPool({ maxWorkers: 3 });
  chaos.LABSUS_WORKERS = warmPool;
  try {
    const syncReport = await chaos.FULL_REPORT.runAll({
      useWorkers: false, includeFsae: false, includeProving: false
    });
    const parReport = await chaos.FULL_REPORT.runAll({
      useWorkers: true, includeFsae: false, includeProving: false
    });
    assert(Math.abs(parReport.ride.step.t63Ms - syncReport.ride.step.t63Ms) < 1e-12,
      'FULL_REPORT parallel Worker ride step matches sync baseline bit-for-bit');
    assert(Math.abs(parReport.lateral.steadyCircle14ms5deg.ayG - syncReport.lateral.steadyCircle14ms5deg.ayG) < 1e-12,
      'FULL_REPORT parallel Worker lateral steadyCircle matches sync baseline bit-for-bit');
    assert(Math.abs(parReport.longitudinal.brake100kmh.stopDistM - syncReport.longitudinal.brake100kmh.stopDistM) < 1e-12,
      'FULL_REPORT parallel Worker longitudinal brake matches sync baseline bit-for-bit');
    assert(Math.abs(parReport.capability.ayMaxG - syncReport.capability.ayMaxG) < 1e-12,
      'FULL_REPORT parallel Worker capability matches sync baseline bit-for-bit');
  } finally {
    await pool.terminate();
  }

  console.log('=== 7. Phase C: Native <script type="module"> Graph & Isolated Strict Boot ===');
  const modGraph = await import('../core/module-graph.js');
  const topo = modGraph.validateModuleGraph();
  assert(topo.ok && topo.errors.length === 0 && topo.moduleCount >= 60,
    `Module graph is acyclic & complete (${topo.moduleCount} nodes, 0 cycles/missing deps)`);

  const v4HtmlNow = fs.readFileSync(path.join(webDir, 'dwb-pro-v4.html'), 'utf8');
  const moduleTags = [...v4HtmlNow.matchAll(/<script\s+type="module"\s+src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  const jsModuleTags = moduleTags.filter((s) => s.startsWith('js/'));
  const diskJsFiles = fs.readdirSync(path.join(webDir, 'js')).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f);
  assert(jsModuleTags.length === diskJsFiles.length,
    `All ${diskJsFiles.length} web/js/*.js files loaded as <script type="module"> in dwb-pro-v4.html (found ${jsModuleTags.length})`);
  const htmlScriptSeq = [...v4HtmlNow.matchAll(/<script(?:\s+type="module")?\s+src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  const seqAudit = modGraph.verifyScriptOrder(htmlScriptSeq);
  assert(seqAudit.ok && seqAudit.violations.length === 0,
    `dwb-pro-v4.html load sequence satisfies all module dependency edges (${seqAudit.checkedCount} scripts${seqAudit.violations.length ? ': ' + seqAudit.violations.join('; ') : ''})`);
  assert(fs.existsSync(path.join(webDir, 'core', 'app-entry.js')),
    'Unified native ESM entrypoint web/core/app-entry.js exists');

  // Verify every js/*.js module boots cleanly in isolated strict-mode scope & communicates via explicit globalThis exports
  const fakeEl = makeFakeEl();
  const elCache = new Map();
  const fakeDocEl = fakeEl('html');
  fakeDocEl.style = { setProperty() {}, removeProperty() {} };
  const strictSb = {
    Math, JSON, Date, Number, String, Boolean, Array, Object, Error, TypeError, RangeError,
    Float64Array, Float32Array, Int32Array, Uint8Array, Uint16Array, Uint32Array,
    Map, Set, WeakMap, RegExp, Symbol, Promise, Proxy, Reflect, URL, Blob: class {},
    isNaN, isFinite, parseFloat, parseInt,
    setTimeout: () => 0, clearTimeout: () => {},
    setInterval: () => 0, clearInterval: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    performance: { now: () => 1000 },
    devicePixelRatio: 1,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', maxTouchPoints: 0, hardwareConcurrency: 4 },
    location: { href: 'http://127.0.0.1:714/dwb-pro-v4.html', protocol: 'http:', search: '' },
    fetch: () => Promise.reject(new Error('no net')),
    alert: () => {}, confirm: () => true, prompt: () => null,
    addEventListener: () => {}, removeEventListener: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    Image: class { set src(_v) {} addEventListener() {} },
    Path2D: class { moveTo() {} lineTo() {} arc() {} closePath() {} },
    WheelEvent: class {}, KeyboardEvent: class {}, MouseEvent: class {}, CustomEvent: class {},
    console,
    document: {
      getElementById(id) { if (!elCache.has(id)) elCache.set(id, fakeEl(id)); return elCache.get(id); },
      querySelector: () => fakeEl('q'),
      querySelectorAll: () => [],
      createElement: (t) => fakeEl(t),
      createElementNS: (_ns, t) => fakeEl(t),
      createTextNode: () => fakeEl('#text'),
      createDocumentFragment: () => fakeEl('#frag'),
      addEventListener: () => {}, removeEventListener: () => {},
      body: fakeEl('body'), documentElement: fakeDocEl, head: fakeEl('head')
    }
  };
  strictSb.window = strictSb; strictSb.globalThis = strictSb; strictSb.self = strictSb;
  const strictCtx = vm.createContext(strictSb);
  let strictBootCount = 0;
  for (const rel of htmlScriptSeq) {
    if (rel.startsWith('core/')) continue;
    const src = fs.readFileSync(path.join(webDir, rel), 'utf8');
    if (rel.startsWith('vendor/')) {
      vm.runInContext(src, strictCtx, { filename: rel });
    } else {
      vm.runInContext(`(function() {\n"use strict";\n${src}\n})();`, strictCtx, { filename: rel + '::strict-module' });
    }
    strictBootCount++;
  }
  vm.runInContext("loadVehiclePreset('gt3'); rebuild(); simulate(0.016);", strictCtx);
  assert(strictBootCount === 54 && typeof strictCtx.VehicleDynamics15DOF === 'function',
    `Isolated strict-mode module boot + gt3 simulation passed across all ${strictBootCount} scripts`);

  console.log('=== 8. Phase D: Production Coordinate Convention (X=outboard / Y=forward / Z=up) ===');
  const { PARAM_SCHEMA } = await import('../core/param-schema.js');
  const convMod = await import('../core/convention.js');
  const schemaConv = PARAM_SCHEMA.getCoordinateConvention();
  assert(schemaConv && schemaConv.xAxis === 'outboard' && schemaConv.yAxis === 'forward' && schemaConv.zAxis === 'up',
    'PARAM_SCHEMA.getCoordinateConvention() declares V3 production axes (X=outboard, Y=forward, Z=up)');
  assert(convMod.isV3Convention(convMod.COORDINATE_CONVENTION) && convMod.COORDINATE_CONVENTION.specRevision === 'v3-production',
    'web/core/convention.js aligns with v3-production revision');
  const mirrored = convMod.mirrorLeftV3([780, 1450, 220]);
  const rtV3 = convMod.fromV1Point(convMod.toV1Point([780, 1450, 220]));
  assert(mirrored[0] === -780 && mirrored[1] === 1450 && mirrored[2] === 220,
    'mirrorLeftV3 flips outboard X axis across vehicle centerline');
  assert(rtV3[0] === 780 && rtV3[1] === 1450 && rtV3[2] === 220,
    'toV1Point / fromV1Point round-trips V3<->V1 axes without loss');

  console.log(`\nPhase A1 Snapshot & Worker Suite PASS: ${checks.length}/${checks.length}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
