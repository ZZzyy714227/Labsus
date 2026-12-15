"use strict";
/* =====================================================================
   10a-track-paths.js — 赛道几何路径与速度包络 (TrackPath / Circle / Straight / Circuit)
   ===================================================================== */
class TrackPath {
  getLookahead(x, y, v) { return null; }
}

class CirclePath extends TrackPath {
  constructor(radius, dir, speedMs) {
    super();
    this.R = radius;
    this.dir = dir; // -1: CCW, 1: CW
    this.targetSpeed = speedMs;
  }
  
  getLookahead(x, y, v) {
    const r_cur = Math.hypot(x, y);
    const theta = (r_cur < 1e-3) ? 0 : Math.atan2(y, x);
    
    const psi_tangent = (this.dir === -1) ? theta : (theta + Math.PI);
    
    const tx = -Math.sin(psi_tangent);
    const ty = Math.cos(psi_tangent);
    const nx_norm = ty;
    const ny_norm = -tx;
    
    const nx = this.R * Math.cos(theta);
    const ny = this.R * Math.sin(theta);
    
    const e_y = (x - nx) * nx_norm + (y - ny) * ny_norm;
    
    return {
      targetHeading: psi_tangent,
      targetCurvature: (this.dir === -1) ? (-1.0 / this.R) : (1.0 / this.R), 
      targetSpeed: this.targetSpeed,
      crossTrackError: e_y
    };
  }
}

class StraightPath extends TrackPath {
  constructor(speedMs = 23.6, scenario = "comprehensive", params = {}) {
    super();
    this.targetSpeed = speedMs;
    this.scenario = scenario || "comprehensive";
    this.params = Object.assign({
      repeatCount: 10,
      rampHeight: 1.10,
      rampLen: 14.0,
      rampSpacing: 65.0,
      bumpSubType: "staggered",
      bumpHeight: 0.060,
      bumpSpacing: 4.0,
      mooseLaneWidth: 2.8,
      mooseOffset: 3.5,
      mooseSpeedKmh: 75.0,
      washboardWavelength: 1.25,
      washboardAmplitude: 0.035,
      potholeDepth: -0.055,
      undulatingWavelength: 9.0,
      undulatingAmplitude: 0.035,
      undulatingCrossAmp: 0.035,
      undulatingPhase: 180,
      undulatingType: "staggered_moguls",
      muLeft: 1.35,
      muRight: 0.28,
      grade: 0.18,
      customSegments: null
    }, params);

    this.segments = [];
    this.ramps = [];
    this.bumps = [];
    this.mooseSections = [];
    this.washboardSections = [];
    this.undulatingSections = [];
    this.splitMuSections = [];
    this.slopeSections = [];
    this.gantries = [];
    this._cones = [];
    this._coneHits = new Set();

    this.buildTrack();
  }

  setScenario(scenario, params = {}) {
    this.scenario = scenario;
    if (params) Object.assign(this.params, params);
    this._coneHits.clear();
    this.buildTrack();
  }

  buildTrack() {
    this.segments = [];
    this.ramps = [];
    this.bumps = [];
    this.mooseSections = [];
    this.washboardSections = [];
    this.undulatingSections = []; // G28-fix：必须随场景重建清空，否则波浪永久叠加到其他所有场景
    this.splitMuSections = [];
    this.slopeSections = [];
    this.gantries = [];
    this._cones = [];

    const sc = this.scenario;
    const rCount = Math.max(1, Math.min(50, this.params.repeatCount || 10));

    if (sc === "comprehensive") {
      // 🏆 默认：全工况综合连环大试验场 (7 大工况连续串联)
      let curY = 0;
      
      // 1. 弹射加速与制动区 (0-100 & 100-0)
      this.segments.push({
        id: "seg_accel", type: "accel_brake", name: "⚡ 弹射加速与制动",
        yStart: curY, yEnd: curY + 110.0, targetSpeed: 38.0, triggerY: curY + 75.0
      });
      this.gantries.push({ y: curY, text: "🏁 START · 0-100 ACCEL & BRAKE" });
      curY += 120.0;

      // 2. 三连飞坡跳台 (3x Jump Ramps)
      this.gantries.push({ y: curY, text: "🚀 TRIPLE JUMP RAMPS · 三连飞坡" });
      for (let i = 0; i < 3; i++) {
        const ry = curY + 15.0 + i * 65.0;
        const rH = this.params.rampHeight || 1.10;
        this.ramps.push({
          id: `comp_ramp_${i}`, y0: ry, len: 14.0, h: rH, landingY: ry + 28.0, landingLen: 16.0, index: i + 1, total: 3
        });
      }
      this.segments.push({
        id: "seg_ramp", type: "jump_ramp", name: "🚀 三连飞坡跳台 (3x Ramps)",
        yStart: curY, yEnd: curY + 220.0, targetSpeed: this.targetSpeed
      });
      curY += 230.0;

      // 3. 连续交错坎与减速丘 (Speed Bumps & Cleats)
      this.gantries.push({ y: curY, text: "🚧 SPEED BUMPS & CLEATS · 连续过坎" });
      const bH = this.params.bumpHeight || 0.060;
      for (let i = 0; i < 6; i++) {
        const by = curY + 15.0 + i * 8.0;
        this.bumps.push({
          y0: by, side: (i % 2 === 0 ? "L" : "R"), h: bH,
          xMin: (i % 2 === 0 ? -2.5 : 0.1), xMax: (i % 2 === 0 ? -0.1 : 2.5)
        });
      }
      this.segments.push({
        id: "seg_bumps", type: "bumps_cleats", name: "🚧 连续交错减速坎 (6x Bumps)",
        yStart: curY, yEnd: curY + 80.0, targetSpeed: 16.7
      });
      curY += 90.0;

      // 4. 连续双移线麋鹿避障 (2x Moose Tests, alternating left and right)
      this.gantries.push({ y: curY, text: "🦌 ISO 3888-2 MOOSE TEST · 连续麋鹿避障" });
      for (let i = 0; i < 2; i++) {
        const my = curY + 15.0 + i * 70.0;
        const dir = (i % 2 === 0 ? -1 : 1);
        this.mooseSections.push({
          id: `comp_moose_${i}`, y0: my, offset: dir * (this.params.mooseOffset || 3.5),
          width: this.params.mooseLaneWidth || 2.8, len: 60.0, index: i + 1, total: 2
        });
      }
      this.segments.push({
        id: "seg_moose", type: "moose_test", name: "🦌 连续双移线避障 (2x Moose)",
        yStart: curY, yEnd: curY + 160.0, targetSpeed: (this.params.mooseSpeedKmh || 75.0) / 3.6
      });
      curY += 170.0;

      // 5. 搓板与暗坑耐久路 (Washboard & Potholes)
      this.gantries.push({ y: curY, text: "🪨 WASHBOARD & POTHOLES · 搓板坑洼耐久" });
      this.washboardSections.push({
        id: "comp_wash", y0: curY + 10.0, len: 45.0,
        wavelength: this.params.washboardWavelength || 1.25,
        amp: this.params.washboardAmplitude || 0.035,
        potholeDepth: this.params.potholeDepth || -0.055
      });
      this.segments.push({
        id: "seg_wash", type: "washboard_potholes", name: "🪨 搓板波纹与暗坑路",
        yStart: curY, yEnd: curY + 80.0, targetSpeed: 13.9
      });
      curY += 90.0;

      // 6. 对开冰雪沥青路 ($\mu$-Split Surface)
      this.gantries.push({ y: curY, text: "❄️ SPLIT-MU SURFACE · 对开冰雪制动" });
      this.splitMuSections.push({
        id: "comp_split", y0: curY + 10.0, len: 90.0,
        muLeft: this.params.muLeft || 1.35, muRight: this.params.muRight || 0.28
      });
      this.segments.push({
        id: "seg_split", type: "split_mu", name: "❄️ 对开路面附着偏摆",
        yStart: curY, yEnd: curY + 100.0, targetSpeed: 19.4
      });
      curY += 110.0;

      // 7. 连续极限坡度爬坡 (Slope Climb)
      this.gantries.push({ y: curY, text: "⛰️ EXTREME SLOPE CLIMB · 极限陡坡爬坡" });
      this.slopeSections.push({
        id: "comp_slope", y0: curY + 10.0, len: 120.0, grade: this.params.grade || 0.20
      });
      this.segments.push({
        id: "seg_slope", type: "slope_climb", name: "⛰️ 连续极限陡坡爬坡",
        yStart: curY, yEnd: curY + 130.0, targetSpeed: 18.0
      });
      curY += 140.0;

      this.gantries.push({ y: curY, text: "🏁 FINISH · LAP COMPLETE" });
      this.totalLength = curY;

    } else if (sc === "jump_ramp") {
      // 🚀 连续飞坡极限界 (连续 10 个飞坡跳台)
      const rH = this.params.rampHeight || 1.10;
      const rLen = this.params.rampLen || 14.0;
      const rY0 = this.params.rampY !== undefined ? this.params.rampY : 20.0;
      const sp = this.params.rampSpacing || 65.0;
      let curY = rY0;
      this.gantries.push({ y: 0, text: `🚀 ${rCount}x CONSECUTIVE JUMP RAMPS · 十连飞坡极限界` });

      for (let i = 0; i < rCount; i++) {
        const ry = curY;
        this.ramps.push({
          id: `ramp_${i}`, y0: ry, len: rLen, h: rH, landingY: ry + rLen + 14.0, landingLen: 16.0, index: i + 1, total: rCount
        });
        this.segments.push({
          id: `seg_ramp_${i}`, type: "jump_ramp", name: `🚀 第 ${i + 1}/${rCount} 个飞坡跳台`,
          yStart: ry - 10.0, yEnd: ry + sp - 10.0, targetSpeed: this.targetSpeed
        });
        curY += sp;
      }
      this.totalLength = curY + 50.0;

    } else if (sc === "moose_test") {
      // 🦌 连续麋鹿避障测试 (连续 5~10 组左右交替双移线)
      const off = Math.abs(this.params.mooseOffset || 3.5);
      const w = this.params.mooseLaneWidth || 2.8;
      const mY0 = this.params.mooseStartY !== undefined ? this.params.mooseStartY : 20.0;
      let curY = mY0;
      this.gantries.push({ y: 0, text: `🦌 ${rCount}x CONSECUTIVE MOOSE TESTS · 连续麋鹿避障` });

      for (let i = 0; i < rCount; i++) {
        const my = curY;
        const dir = (i % 2 === 0 ? -1 : 1);
        this.mooseSections.push({
          id: `moose_${i}`, y0: my, offset: dir * off, width: w, len: 60.0, index: i + 1, total: rCount
        });
        this.segments.push({
          id: `seg_moose_${i}`, type: "moose_test", name: `🦌 第 ${i + 1}/${rCount} 组麋鹿双移线 (${dir < 0 ? '向左' : '向右'})`,
          yStart: my - 10.0, yEnd: my + 68.0, targetSpeed: (this.params.mooseSpeedKmh || 75.0) / 3.6
        });
        curY += 75.0;
      }
      this.totalLength = curY + 50.0;

    } else if (sc === "bumps_cleats") {
      // 🚧 连续过坎与减速带
      const bH = this.params.bumpHeight || 0.060;
      const bY0 = this.params.bumpStartY !== undefined ? this.params.bumpStartY : 20.0;
      const bSp = this.params.bumpSpacing || 4.0;
      let curY = bY0;
      this.gantries.push({ y: 0, text: `🚧 ${rCount * 4}x SPEED BUMPS & CLEATS · 连续过坎测试` });

      for (let i = 0; i < rCount * 4; i++) {
        const by = curY + i * bSp;
        this.bumps.push({
          y0: by, side: (i % 2 === 0 ? "L" : "R"), h: bH,
          xMin: (i % 2 === 0 ? -2.5 : 0.1), xMax: (i % 2 === 0 ? -0.1 : 2.5)
        });
      }
      this.segments.push({
        id: "seg_bumps_all", type: "bumps_cleats", name: `🚧 连续交错过坎 (${rCount * 4} 连坎)`,
        yStart: 0, yEnd: curY + rCount * 4 * bSp, targetSpeed: this.targetSpeed
      });
      this.totalLength = curY + rCount * 4 * bSp + 50.0;

    } else if (sc === "washboard_potholes") {
      // 🪨 连续搓板与深坑路
      const wY0 = this.params.washboardStartY !== undefined ? this.params.washboardStartY : 20.0;
      let curY = wY0;
      this.gantries.push({ y: 0, text: "🪨 CONTINUOUS WASHBOARD & POTHOLES · 连续搓板坑洼" });
      const wLen = 120.0;
      this.washboardSections.push({
        id: "wash_main", y0: curY, len: wLen,
        wavelength: this.params.washboardWavelength || 1.25,
        amp: this.params.washboardAmplitude || 0.035,
        potholeDepth: this.params.potholeDepth || -0.055
      });
      this.segments.push({
        id: "seg_wash_all", type: "washboard_potholes", name: "🪨 连续搓板坑洼耐久路",
        yStart: 0, yEnd: curY + wLen + 50.0, targetSpeed: this.targetSpeed
      });
      this.totalLength = curY + wLen + 80.0;

    } else if (sc === "accel_brake") {
      const trigY = this.params.accelBrakeTriggerY || 90.0;
      const abLen = Math.max(150.0, trigY + 120.0);
      this.gantries.push({ y: 0, text: "⚡ 0-100 ACCELERATION & MAXIMUM BRAKING" });
      this.segments.push({
        id: "seg_accel", type: "accel_brake", name: "⚡ 0-100 弹射加速与全力制动",
        yStart: 0, yEnd: abLen, targetSpeed: 70.0, triggerY: trigY
      });
      this.totalLength = abLen + 50.0;
      this.driverMode = "drag_stop";
      this.closed = false;

    } else if (sc === "split_mu") {
      this.gantries.push({ y: 0, text: "❄️ SPLIT-MU RUNWAY · 对开路面附着稳定性" });
      this.splitMuSections.push({
        id: "split_main", y0: 10.0, len: 180.0,
        muLeft: this.params.muLeft || 1.35, muRight: this.params.muRight || 0.28
      });
      this.segments.push({
        id: "seg_split", type: "split_mu", name: "❄️ 对开路面附着偏摆测试",
        yStart: 0, yEnd: 200.0, targetSpeed: this.targetSpeed
      });
      this.totalLength = 240.0;

    } else if (sc === "slope_climb") {
      this.gantries.push({ y: 0, text: "⛰️ CONTINUOUS SLOPE CLIMB · 连续大坡度爬坡" });
      this.slopeSections.push({
        id: "slope_main", y0: 10.0, len: 300.0, grade: this.params.grade || 0.18
      });
      this.segments.push({
        id: "seg_slope", type: "slope_climb", name: "⛰️ 连续极限大坡度爬坡",
        yStart: 0, yEnd: 320.0, targetSpeed: this.targetSpeed
      });
      this.totalLength = 350.0;

    } else if (sc === "undulating_road") {
      // 🌊 越野连续交错波浪起伏荒原 (Off-Road Staggered Moguls & Articulation)
      // G28-fix 参数重标定：波浪必须满足 a = A·(2πv/λ)² < g 才不会把车抛飞；
      // 默认 0.035m/9m @45km/h ≈ 2.7m/s²（舒缓旷野起伏），旧 0.14m/4.8m ≈ 2.4g 必飞车
      const wL = this.params.undulatingWavelength || 9.0;
      const amp = this.params.undulatingAmplitude !== undefined ? this.params.undulatingAmplitude : 0.035;
      const crossAmp = this.params.undulatingCrossAmp !== undefined ? this.params.undulatingCrossAmp : 0.035;
      const phaseDeg = this.params.undulatingPhase !== undefined ? this.params.undulatingPhase : 180;
      const uType = this.params.undulatingType || "staggered_moguls";
      const uY0 = 3.0;
      const totalLen = Math.max(250.0, rCount * wL * 2.0);

      this.undulatingSections.push({
        id: "undul_main", y0: uY0, len: totalLen,
        wavelength: wL, amp: amp, crossAmp: crossAmp, phaseDeg: phaseDeg, uType: uType,
        repeatCount: rCount
      });

      this.gantries.push({ y: 0, text: `🌊 OFF-ROAD MOGULS · 越野连续交错起伏包 (波长 ${wL.toFixed(1)}m · 浪高 ${(amp*1000).toFixed(0)}mm)` });

      for (let i = 0; i < rCount; i++) {
        const segY = uY0 + i * wL;
        this.segments.push({
          id: `seg_undul_${i}`, type: "undulating_road",
          name: `🌊 越野交错起伏包 (${i + 1}/${rCount}) · 左右反相铰接 · 浪高 ${(amp*1000).toFixed(0)}mm`,
          yStart: segY, yEnd: segY + wL, targetSpeed: this.targetSpeed
        });
      }
      this.totalLength = uY0 + totalLen + 50.0;
    }

    this.rebuildCones();
  }

  rebuildCones() {
    this._cones = [];
    if (!this.mooseSections.length) return;

    for (const sec of this.mooseSections) {
      const sy = sec.y0;
      const w = sec.width || 2.8;
      const off = sec.offset || -3.5;
      const prefix = sec.id;

      // Section 1: Entry Lane (Length 12m)
      for (let y = sy; y <= sy + 12; y += 3.0) {
        this._cones.push({ id: `${prefix}_eL_${y}`, x: -w / 2, y: y, side: "L" });
        this._cones.push({ id: `${prefix}_eR_${y}`, x: w / 2, y: y, side: "R" });
      }
      // Section 3: Offset Evasion Lane (Length 11m, lateral offset)
      const s3_start = sy + 12 + 13.5;
      const s3_end = s3_start + 11.0;
      for (let y = s3_start; y <= s3_end; y += 2.75) {
        this._cones.push({ id: `${prefix}_mL_${y}`, x: off - (w * 1.05) / 2, y: y, side: "L" });
        this._cones.push({ id: `${prefix}_mR_${y}`, x: off + (w * 1.05) / 2, y: y, side: "R" });
      }
      // Section 5: Return / Exit Lane (Length 12m)
      const s5_start = s3_end + 12.5;
      const s5_end = s5_start + 12.0;
      for (let y = s5_start; y <= s5_end; y += 3.0) {
        this._cones.push({ id: `${prefix}_xL_${y}`, x: -(w * 1.15) / 2, y: y, side: "L" });
        this._cones.push({ id: `${prefix}_xR_${y}`, x: (w * 1.15) / 2, y: y, side: "R" });
      }
    }
  }

  checkConeCollisions(posX, posY, psi, vehW = 1.8, vehL = 3.8) {
    if (!this._cones.length) return 0;
    const cPsi = Math.cos(psi), sPsi = Math.sin(psi);
    const halfW = vehW / 2 + 0.15;
    const halfL = vehL / 2 + 0.15;

    for (const c of this._cones) {
      if (this._coneHits.has(c.id)) continue;
      // Quick radius reject
      if (Math.abs(c.y - posY) > 4.5 || Math.abs(c.x - posX) > 3.5) continue;
      const dx = c.x - posX;
      const dy = c.y - posY;
      const lx = dx * cPsi + dy * sPsi;
      const ly = -dx * sPsi + dy * cPsi;
      if (Math.abs(lx) <= halfW && Math.abs(ly) <= halfL) {
        this._coneHits.add(c.id);
      }
    }
    return this._coneHits.size;
  }

  getActiveSegment(y) {
    if (!this.segments.length) return { name: "直线道路", type: "straight", index: 1, total: 1, progress: 0 };
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      if (y >= seg.yStart && y <= seg.yEnd) {
        const prog = (y - seg.yStart) / Math.max(1, seg.yEnd - seg.yStart);
        return { name: seg.name, type: seg.type, index: i + 1, total: this.segments.length, progress: prog, seg };
      }
    }
    const last = this.segments[this.segments.length - 1];
    if (y > last.yEnd) {
      return { name: "🏁 终点冲刺区", type: "finish", index: this.segments.length, total: this.segments.length, progress: 1.0 };
    }
    return { name: this.segments[0].name, type: this.segments[0].type, index: 1, total: this.segments.length, progress: 0 };
  }

  getLookahead(x, y, v, distOverride) {
    const yQ = y + (typeof distOverride === "number" ? distOverride : 0.0);
    // 1. Check if inside any Moose Section
    for (const sec of this.mooseSections) {
      const sy = sec.y0;
      const off = sec.offset;
      const s1_end = sy + 12.0;
      const s2_end = s1_end + 13.5;
      const s3_end = s2_end + 11.0;
      const s4_end = s3_end + 12.5;

      if (yQ >= sy && yQ <= s4_end + 10.0) {
        let targetX = 0;
        let targetHeading = 0;
        let targetCurvature = 0;

        if (yQ <= s1_end) {
          targetX = 0; targetHeading = 0; targetCurvature = 0;
        } else if (yQ <= s2_end) {
          const t = (yQ - s1_end) / 13.5;
          const s_curve = 0.5 - 0.5 * Math.cos(Math.PI * t);
          const ds_dy = (0.5 * Math.PI / 13.5) * Math.sin(Math.PI * t);
          const d2s_dy2 = (0.5 * Math.PI * Math.PI / (13.5 * 13.5)) * Math.cos(Math.PI * t);
          targetX = off * s_curve;
          targetHeading = Math.atan2(off * ds_dy, 1.0);
          targetCurvature = (off * d2s_dy2) / Math.pow(1.0 + (off * ds_dy) ** 2, 1.5);
        } else if (yQ <= s3_end) {
          targetX = off; targetHeading = 0; targetCurvature = 0;
        } else if (yQ <= s4_end) {
          const t = (yQ - s3_end) / 12.5;
          const s_curve = 0.5 + 0.5 * Math.cos(Math.PI * t);
          const ds_dy = -(0.5 * Math.PI / 12.5) * Math.sin(Math.PI * t);
          const d2s_dy2 = -(0.5 * Math.PI * Math.PI / (12.5 * 12.5)) * Math.cos(Math.PI * t);
          targetX = off * s_curve;
          targetHeading = Math.atan2(off * ds_dy, 1.0);
          targetCurvature = (off * d2s_dy2) / Math.pow(1.0 + (off * ds_dy) ** 2, 1.5);
        } else {
          targetX = 0; targetHeading = 0; targetCurvature = 0;
        }

        const e_y = (x - targetX);
        const targetSpeed = (this.params.mooseSpeedKmh || 75.0) * (1000 / 3600);
        return { targetHeading, targetCurvature, targetSpeed, crossTrackError: e_y, targetX };
      }
    }

    // 2. Check if inside Accel & Brake Segment
    for (const seg of this.segments) {
      if (seg.type === "accel_brake" && y >= seg.yStart && y <= seg.yEnd) {
        const triggerY = seg.triggerY || (seg.yStart + 75.0);
        const targetSpeed = (yQ < triggerY) ? seg.targetSpeed : 0.0;
        return { targetHeading: 0, targetCurvature: 0, targetSpeed, crossTrackError: x, targetX: 0, brakeTriggerY: triggerY };
      }
    }

    // Default straight path
    return { targetHeading: 0, targetCurvature: 0, targetSpeed: this.targetSpeed, crossTrackError: x, targetX: 0 };
  }

  getRoadElevation(x, y) {
    let z_road = 0.0;
    let isKerb = false;
    let isBump = false;
    let isPothole = false;
    let isRamp = false;
    let mu = 1.35;

    // 1. Jump Ramps
    for (const r of this.ramps) {
      if (y >= r.y0 && y <= (r.y0 + r.len) && Math.abs(x) <= 3.8) {
        isRamp = true;
        const t = (y - r.y0) / r.len;
        z_road = Math.max(z_road, r.h * (t * t * (3.0 - 2.0 * t)));
      } else if (y > (r.y0 + r.len) && y < r.landingY) {
        // Drop-off flight gap: ground elevation is 0
      } else if (y >= r.landingY && y <= (r.landingY + r.landingLen) && Math.abs(x) <= 4.0) {
        const t = (y - r.landingY) / r.landingLen;
        z_road = Math.max(z_road, (1.0 - t) * 0.04);
      }
    }

    // 2. Speed Bumps & Cleats
    for (const bp of this.bumps) {
      if (y >= bp.y0 && y <= bp.y0 + 1.0 && x >= bp.xMin && x <= bp.xMax) {
        isBump = true;
        const t = (y - bp.y0) / 1.0;
        z_road = Math.max(z_road, bp.h * Math.sin(Math.PI * t) ** 2);
      }
    }

    // 3. Washboard & Potholes
    for (const w of this.washboardSections) {
      if (y >= w.y0 && y <= (w.y0 + w.len) && Math.abs(x) <= 3.8) {
        isBump = true;
        z_road += w.amp * Math.sin((2.0 * Math.PI * (y - w.y0)) / w.wavelength);
      } else if (y > (w.y0 + w.len) && y <= (w.y0 + w.len + 50.0)) {
        const pits = [
          { y0: w.y0 + w.len + 8.0, x0: -0.75, rx: 0.6, ry: 0.8 },
          { y0: w.y0 + w.len + 18.0, x0: 0.85, rx: 0.65, ry: 0.85 },
          { y0: w.y0 + w.len + 28.0, x0: -0.45, rx: 0.7, ry: 0.9 },
          { y0: w.y0 + w.len + 38.0, x0: 0.60, rx: 0.6, ry: 0.8 }
        ];
        for (const p of pits) {
          const dx = (x - p.x0) / p.rx;
          const dy = (y - p.y0) / p.ry;
          const r2 = dx * dx + dy * dy;
          if (r2 <= 1.0) {
            isPothole = true;
            const factor = Math.cos((Math.PI / 2) * Math.sqrt(r2));
            z_road = Math.min(z_road, w.potholeDepth * factor);
          }
        }
        if (Math.abs(x) <= 3.8) {
          z_road += 0.005 * Math.sin(y * 11.3) * Math.cos(x * 9.7);
        }
      }
    }

    // 4. Split-Mu Friction
    for (const sp of this.splitMuSections) {
      if (y >= sp.y0 && y <= (sp.y0 + sp.len)) {
        mu = (x > 0 ? sp.muRight : sp.muLeft);
      }
    }

    // 5. Undulating Road Surface (自然非铺装起伏荒原 · 左右连续交错波浪包)
    if (this.undulatingSections && this.undulatingSections.length) {
      for (const u of this.undulatingSections) {
        if (y >= u.y0 && y <= (u.y0 + u.len)) {
          isBump = false; // 自然地表起伏，非离散碰撞坎
          const dy = y - u.y0;
          const k_y = (2.0 * Math.PI) / Math.max(1.5, u.wavelength);
          const phaseRad = (u.phaseDeg !== undefined ? u.phaseDeg : 180) * (Math.PI / 180);

          // 左右反相交错起伏波浪 (Staggered Moguls)
          // 左轮 (x < 0) 遇波峰时，右轮 (x > 0) 正好进入波谷，激发悬架极限交叉轴运动
          const leftWave = u.amp * Math.sin(k_y * dy);
          const rightWave = u.amp * Math.sin(k_y * dy + phaseRad);

          // 横向平滑过渡带 (中心 x=0 处平缓过渡)
          const blend = Math.max(0.0, Math.min(1.0, (x + 0.9) / 1.8));
          const smoothBlend = blend * blend * (3.0 - 2.0 * blend);
          let localZ = leftWave * (1.0 - smoothBlend) + rightWave * smoothBlend;

          // 叠加细微的自然荒原旷野微地形质感 (波长较长的平缓地貌)
          // G28-fix：微地形幅值随浪高设置自适应，否则 H 调小时固定 40mm 微项反成主波形
          const microAmp = Math.min(0.04, u.amp * 0.6);
          localZ += microAmp * Math.sin(0.35 * k_y * dy + x * 0.4);

          // 边缘平缓渐变融入外围自然地表
          const absX = Math.abs(x);
          if (absX > 4.5) {
            const edgeFade = Math.max(0.0, Math.min(1.0, (7.5 - absX) / 3.0));
            localZ *= edgeFade;
          }

          z_road += localZ;
        }
      }
    }

    return { z_road, isKerb, isBump, isPothole, isRamp, mu };
  }

  getRoadSlope(x, y) {
    let dz_dy = 0;
    let dz_dx = 0;

    if (this.scenario === "slope_climb") {
      dz_dy = this.params.grade || 0.18;
    } else if (this.undulatingSections && this.undulatingSections.length) {
      for (const u of this.undulatingSections) {
        if (y >= u.y0 && y <= (u.y0 + u.len)) {
          const dy = y - u.y0;
          const k_y = (2.0 * Math.PI) / Math.max(1.5, u.wavelength);
          const phaseRad = (u.phaseDeg !== undefined ? u.phaseDeg : 180) * (Math.PI / 180);

          const dLeft_dy = u.amp * k_y * Math.cos(k_y * dy);
          const dRight_dy = u.amp * k_y * Math.cos(k_y * dy + phaseRad);
          const blend = Math.max(0.0, Math.min(1.0, (x + 0.9) / 1.8));
          const smoothBlend = blend * blend * (3.0 - 2.0 * blend);

          dz_dy += dLeft_dy * (1.0 - smoothBlend) + dRight_dy * smoothBlend;

          const leftWave = u.amp * Math.sin(k_y * dy);
          const rightWave = u.amp * Math.sin(k_y * dy + phaseRad);
          if (Math.abs(x) <= 1.2) {
            dz_dx += (rightWave - leftWave) / 1.8;
          }
        }
      }
    }

    const slopeAngle = Math.atan(dz_dy);
    const slopePct = dz_dy * 100;
    const isUphill = dz_dy > 0.04;
    const isDownhill = dz_dy < -0.04;
    const elev = this.getRoadElevation(x, y).z_road;
    const isSummit = Math.abs(dz_dy) <= 0.04 && elev > 0.08;
    const isTrough = Math.abs(dz_dy) <= 0.04 && elev < -0.08;

    return {
      dz_dy,
      dz_dx,
      slopeGrade: dz_dy,
      slopeAngle,
      slopePct,
      isUphill,
      isDownhill,
      isSummit,
      isTrough
    };
  }

  getMu(x, y) {
    return this.getRoadElevation(x, y).mu;
  }
}

// -------------------- CIRCUIT TRACK SPLINE & PROFILING --------------------
class CircuitPath extends TrackPath {
  /* 2026-11-26（发卡曲率修复）：圆上曲率的精确式。
     旧实现一律用 κ = Δψ / 弦长；弦长 < 弧长 ⇒ 在"弦/弧不可忽略"的急弯处**系统性高估**
     （R=10m、8 段×2m 弦长时 +11.6%；赛车线 ±7 跨距 28m 时 +16~40%），
     v_max = √(a_lat/κ) 因此被压得过低（发卡弯过度保守、白丢圈速）。
     精确关系：弧长 = R·Δψ，弦长 = 2R·sin(Δψ/2) ⇒ κ = 2·sin(Δψ/2)/弦长。
     跨度大到 |Δψ| > 2.4 rad 时半角正弦失真/可能跨过半圆导致符号翻转，退回旧式（保守高估）。 */
  static chordCurvature(dpsi, chord) {
    if (!(chord > 0.05) || !isFinite(dpsi)) return 0;
    if (Math.abs(dpsi) > 2.4) return dpsi / (chord + 1e-6);
    return 2.0 * Math.sin(0.5 * dpsi) / chord;
  }

  constructor(waypoints, mu = 1.35, aggressiveness = 1.0, opts = null) {
    super();
    const _o = opts || {};
    this.mu = mu;
    this.aggressiveness = aggressiveness || 1.0;
    this.pts = [];
    this.waypoints = waypoints;
    
    // 1. Closed-Loop Catmull-Rom Spline with rich telemetry interpolation
    const N = waypoints.length;
    for(let i = 0; i < N; i++){
      const p0 = waypoints[(i - 1 + N) % N];
      const p1 = waypoints[i];
      const p2 = waypoints[(i + 1) % N];
      const p3 = waypoints[(i + 2) % N];
      
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const steps = Math.max(4, Math.ceil(dist / 2.0)); // 2 meters step
      for(let s = 0; s < steps; s++){
        const t = s / steps, t2 = t*t, t3 = t2*t;
        const x = 0.5 * ((2*p1.x) + (-p0.x + p2.x)*t + (2*p0.x - 5*p1.x + 4*p2.x - p3.x)*t2 + (-p0.x + 3*p1.x - 3*p2.x + p3.x)*t3);
        const y = 0.5 * ((2*p1.y) + (-p0.y + p2.y)*t + (2*p0.y - 5*p1.y + 4*p2.y - p3.y)*t2 + (-p0.y + 3*p1.y - 3*p2.y + p3.y)*t3);
        const v_target = (p1.v_target || 45.0) * (1 - t) + (p2.v_target || 45.0) * t;
        
        this.pts.push({ 
          x, y,
          v_max: v_target,
          turn: p1.turn || "",
          turnZh: p1.turnZh || p1.turn || "",
          turnApex: (s === 0 ? !!p1.turnApex : false),
          sector: p1.sector || 1,
          gear: p1.gear || 3,
          isDRS: !!p1.isDRS,
          kerbSide: p1.kerbSide || null,
          runoff: p1.runoff || null,
          brakingBoard: (s === 0 ? (p1.brakingBoard || null) : null)
        });
      }
    }
    
    const P = this.pts.length;
    this.totalPoints = P;
    
    // 2. Heading, Normal & Cumulative Arc-Length Distance
    let totalDist = 0;
    for(let i = 0; i < P; i++){
      const prev = this.pts[(i - 1 + P) % P];
      const curr = this.pts[i];
      const next = this.pts[(i + 1) % P];
      
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      curr.heading = Math.atan2(-dx, dy);
      curr.nx = Math.cos(curr.heading);
      curr.ny = Math.sin(curr.heading);
      
      const stepDist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
      totalDist += stepDist;
      curr.s = totalDist;
    }
    this.totalLength = totalDist;
    
    // 3. Smooth Curvature Calculation across all points (7-point span)
    for(let i = 0; i < P; i++){
      const prev = this.pts[(i - 4 + P) % P];
      const curr = this.pts[i];
      const next = this.pts[(i + 4) % P];
      
      const ds = Math.hypot(next.x - prev.x, next.y - prev.y);
      let dpsi = next.heading - prev.heading;
      while(dpsi > Math.PI) dpsi -= 2 * Math.PI;
      while(dpsi < -Math.PI) dpsi += 2 * Math.PI;
      
      // 2026-11-26：弦长修正（见 CircuitPath.chordCurvature 注释），消除急弯系统高估。
      curr.curvature = CircuitPath.chordCurvature(dpsi, ds);
    }
    
    // 3b. Variational Minimum-Curvature Racing Line (Multi-scale Elastic Band inside FIA Kerb Bounds)
    const HW_M = 4.9, KERB_M = 1.35;
    const CURV_ENTER = 0.0045;
    const CURV_EXIT = CURV_ENTER * 0.30;
    const MIN_TURN_DEG = 25.0;
    const SLOPE_MAX = 0.24;
    this.hw_m = HW_M; this.kerb_m = KERB_M;
    for (let i2 = 0; i2 < P; i2++) { this.pts[i2].offset = 0; this.pts[i2].cornerId = -1; }

    // (1) Detect corner segments with hysteresis (used for cornerId telemetry & lap-learning)
    const rawSegs = [];
    let ci = 0;
    while (ci < P) {
      if (Math.abs(this.pts[ci].curvature) > CURV_ENTER) {
        let cj = ci + 1;
        while (cj < P && Math.abs(this.pts[cj].curvature) > CURV_EXIT) cj++;
        rawSegs.push([ci, cj - 1]);
        ci = cj;
      } else ci++;
    }
    const turnOf = (i0, i1) => {
      let t = 0;
      for (let k = i0; k < i1; k++) t += this.pts[k].curvature * (this.pts[k + 1].s - this.pts[k].s);
      return t;
    };
    const cornerSegs = [];
    for (const sg of rawSegs) {
      if (Math.abs(turnOf(sg[0], sg[1])) * 180 / Math.PI >= MIN_TURN_DEG) cornerSegs.push(sg);
    }
    this.cornerSegsDropped = rawSegs.length - cornerSegs.length;

    // Assign cornerId windows (extends 40m into entry/exit for lap-learning attribution)
    const TL = this.totalLength;
    const cidW = new Array(P).fill(-1), cidBest = new Array(P).fill(-1);
    let cid = 0;
    for (const [i0, i1] of cornerSegs) {
      const s0 = this.pts[i0].s, s1 = this.pts[i1].s;
      const wA = s0 - 40.0, wB = s1 + 40.0, L_eff = Math.max(1.0, wB - wA);
      for (let k = 0; k < P; k++) {
        const sk = this.pts[k].s;
        let cand = null;
        for (let m = -1; m <= 1; m++) {
          const c = sk + m * TL;
          if (c >= wA && c <= wB) { cand = c; break; }
        }
        if (cand === null) continue;
        const w = 1.0 - Math.abs((cand - wA) / L_eff - 0.5) * 2.0;
        if (w > cidBest[k]) { cidBest[k] = w; cidW[k] = cid; }
      }
      cid++;
    }
    for (let k = 0; k < P; k++) this.pts[k].cornerId = cidW[k];
    this.cornerCount = cid;

    // (2) Asymmetric corridor bounds: allow riding inside apex kerbs up to HW + 0.62*KERB (~5.74m, leaving >0.55m safety margin to EDGE=7.20m),
    //     stay cleanly within asphalt edges (HW - 0.15 = 4.75m) on outside & straights
    const MAX_ASPH = HW_M - 0.15;
    const MAX_KERB = HW_M + 0.62 * KERB_M; // ~5.737m (>= 5.20m apex requirement, <= 5.90m safe from EDGE overshoots)
    const lb = new Array(P), ub = new Array(P);
    for (let k = 0; k < P; k++) {
      let kSum = 0;
      for (let w2 = -10; w2 <= 10; w2++) kSum += this.pts[(k + w2 + P) % P].curvature;
      const kAvg = kSum / 21;
      const kerbBlend = Math.min(1.0, Math.max(0.0, (Math.abs(kAvg) - 0.0025) / 0.005));
      // Right bend (kAvg < 0): inside is +offset (ub); Left bend (kAvg > 0): inside is -offset (lb)
      ub[k] = (kAvg < 0) ? (MAX_ASPH + (MAX_KERB - MAX_ASPH) * kerbBlend) : MAX_ASPH;
      lb[k] = (kAvg > 0) ? -(MAX_ASPH + (MAX_KERB - MAX_ASPH) * kerbBlend) : -MAX_ASPH;
    }

    // (3) Multi-Grid Minimum-Curvature Optimization: Minimize sum(kappa_ref^2 * ds) across coarse -> medium -> fine grids
    //     Multi-grid sweeps converge rapidly across both 400m sweeping complexes (T1-T2, T13) and tight hairpins (T6, T14).
    const evalGrid = (nX, nY, Lseg, kap, ptsG, offG, M) => {
      for (let j = 0; j < M; j++) {
        const pt = ptsG[j];
        nX[j] = pt.x + pt.nx * offG[j];
        nY[j] = pt.y + pt.ny * offG[j];
      }
      for (let j = 0; j < M; j++) {
        const jp = (j + 1) % M;
        Lseg[j] = Math.max(1.0, Math.hypot(nX[jp] - nX[j], nY[jp] - nY[j]));
      }
      for (let j = 0; j < M; j++) {
        const jm = (j - 1 + M) % M, jp = (j + 1) % M;
        const ax = nX[j] - nX[jm], ay = nY[j] - nY[jm];
        const bx = nX[jp] - nX[j], by = nY[jp] - nY[j];
        const cx = nX[jp] - nX[jm], cy = nY[jp] - nY[jm];
        const cross = ax * by - ay * bx;
        const denom = Math.max(1.0, Lseg[jm] * Lseg[j] * Math.hypot(cx, cy));
        kap[j] = 2.0 * cross / denom;
      }
    };

    const solveGrid = (stride, nIter, stepMul, prevNodes, prevStride) => {
      const M = Math.floor(P / stride);
      const ptsG = new Array(M), offG = new Float64Array(M), lbG = new Float64Array(M), ubG = new Float64Array(M);
      for (let j = 0; j < M; j++) {
        const pi = j * stride;
        ptsG[j] = this.pts[pi];
        lbG[j] = lb[pi];
        ubG[j] = ub[pi];
        if (prevNodes) {
          const fp = (pi / prevStride) % prevNodes.length;
          const i0 = Math.floor(fp), i1 = (i0 + 1) % prevNodes.length, tf = fp - i0;
          offG[j] = Math.max(lbG[j], Math.min(ubG[j], prevNodes[i0] * (1 - tf) + prevNodes[i1] * tf));
        }
      }
      const nX = new Float64Array(M), nY = new Float64Array(M), Lseg = new Float64Array(M), kap = new Float64Array(M);
      const vel = new Float64Array(M);
      const Lavg = stride * 2.0;
      const stepSize = stepMul * (Lavg * Lavg * Lavg) * 0.045;
      for (let it = 0; it < nIter; it++) {
        evalGrid(nX, nY, Lseg, kap, ptsG, offG, M);
        for (let j = 0; j < M; j++) {
          const jm = (j - 1 + M) % M, jp = (j + 1) % M;
          const dJ = (-kap[jm] / Lseg[jm] + kap[j] * (1.0 / Lseg[jm] + 1.0 / Lseg[j]) - kap[jp] / Lseg[j])
                   + (1e-5 * (2.0 * offG[j] - offG[jm] - offG[jp]));
          vel[j] = 0.80 * vel[j] - stepSize * dJ;
          let next = offG[j] + vel[j];
          if (next < lbG[j]) { next = lbG[j]; vel[j] *= 0.15; }
          else if (next > ubG[j]) { next = ubG[j]; vel[j] *= 0.15; }
          offG[j] = next;
        }
      }
      return { offG, stride };
    };

    const g1 = solveGrid(14, 240, 1.0, null, 1);
    const g2 = solveGrid(7,  160, 0.85, g1.offG, g1.stride);
    const g3 = solveGrid(3,  100, 0.70, g2.offG, g2.stride);
    const nodes = [];
    const M = g3.offG.length;
    for (let j = 0; j < M; j++) {
      nodes.push({ idx: j * g3.stride, off: g3.offG[j] });
    }

    // Smooth C1 Catmull-Rom interpolation from fine nodes back onto dense spline points P
    const off = new Array(P).fill(0);
    for (let j = 0; j < M; j++) {
      const pi0 = nodes[j].idx;
      const pi1 = (j + 1 < M) ? nodes[j + 1].idx : P;
      const v_m1 = nodes[(j - 1 + M) % M].off;
      const v0   = nodes[j].off;
      const v1   = nodes[(j + 1) % M].off;
      const v2   = nodes[(j + 2) % M].off;
      const span = pi1 - pi0;
      for (let k = 0; k < span; k++) {
        const t = k / span, t2 = t * t, t3 = t2 * t;
        off[(pi0 + k) % P] = 0.5 * ((2 * v0) + (-v_m1 + v1) * t + (2 * v_m1 - 5 * v0 + 4 * v1 - v2) * t2 + (-v_m1 + 3 * v0 - 3 * v1 + v2) * t3);
      }
    }

    // (4) Multi-pass C2 Hann smoothing -> bidirectional slope clamp -> final polish smooth
    for (let sp = 0; sp < 4; sp++) {
      const src = (sp === 0) ? off : this.pts.map(p => p.offset);
      for (let i3 = 0; i3 < P; i3++) {
        let s = 0, ws = 0;
        for (let w2 = -5; w2 <= 5; w2++) {
          const wt = 6 - Math.abs(w2);
          s += wt * src[(i3 + w2 + P) % P];
          ws += wt;
        }
        this.pts[i3].offset = Math.max(lb[i3], Math.min(ub[i3], s / ws));
      }
    }
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      for (let k = 0; k < P - 1; k++) {
        const lim = SLOPE_MAX * Math.max(1e-6, this.pts[k + 1].s - this.pts[k].s);
        const d = this.pts[k + 1].offset - this.pts[k].offset;
        if (d > lim) { this.pts[k + 1].offset = this.pts[k].offset + lim; changed = true; }
        else if (d < -lim) { this.pts[k + 1].offset = this.pts[k].offset - lim; changed = true; }
      }
      for (let k = P - 1; k > 0; k--) {
        const lim = SLOPE_MAX * Math.max(1e-6, this.pts[k].s - this.pts[k - 1].s);
        const d = this.pts[k].offset - this.pts[k - 1].offset;
        if (d > lim) { this.pts[k - 1].offset = this.pts[k].offset - lim; changed = true; }
        else if (d < -lim) { this.pts[k - 1].offset = this.pts[k].offset + lim; changed = true; }
      }
      if (!changed) break;
    }
    // Single gentle C2 smooth without breaking bounds/slope
    {
      const snap = this.pts.map(p => p.offset);
      for (let k = 0; k < P; k++) {
        const sm = (snap[(k - 2 + P) % P] + 2 * snap[(k - 1 + P) % P] + 4 * snap[k] + 2 * snap[(k + 1) % P] + snap[(k + 2) % P]) / 10.0;
        this.pts[k].offset = Math.max(lb[k], Math.min(ub[k], sm));
      }
    }
    for(let i4 = 0; i4 < P; i4++){
      const pt = this.pts[i4];
      pt.refX = pt.x + pt.nx * pt.offset;
      pt.refY = pt.y + pt.ny * pt.offset;
    }

    // 3c. G22 赛车线自身的切向 / 曲率 / 法向 / 弧长（与中心线同口径的 7 点跨距）。
    //     ★ 根因修复核心：控制器此前用【中心线】的 heading/curvature 去追【赛车线】的
    //       横向目标，航向项增益 1.0 对横向项 ~0.03 形成 30:1 压制 ⇒ 车被拉回中线。
    //       这三个量让赛车线成为一等公民，drive() 的三个参考量得以同源。
    for (let i5 = 0; i5 < P; i5++) {
      const pv = this.pts[(i5 - 4 + P) % P], nx5 = this.pts[(i5 + 4) % P];
      this.pts[i5].refHeading = Math.atan2(-(nx5.refX - pv.refX), nx5.refY - pv.refY);
    }
    let sRef = 0;
    for (let i6 = 0; i6 < P; i6++) {
      const pv = this.pts[(i6 - 1 + P) % P], cu = this.pts[i6];
      sRef += Math.hypot(cu.refX - pv.refX, cu.refY - pv.refY);
      cu.sRef = sRef;
    }
    this.totalLengthRef = sRef;
    for (let i7 = 0; i7 < P; i7++) {
      const pv = this.pts[(i7 - 4 + P) % P], nx7 = this.pts[(i7 + 4) % P];
      const ds = Math.hypot(nx7.refX - pv.refX, nx7.refY - pv.refY);
      let dpsi = nx7.refHeading - pv.refHeading;
      while (dpsi > Math.PI) dpsi -= 2 * Math.PI;
      while (dpsi < -Math.PI) dpsi += 2 * Math.PI;
      /* 2026-11-26：弦长修正（同上）。±7 跨距 ≈ 28m，发卡处旧式高估 16~40% ⇒
         refCurvature 偏高 ⇒ v_max 偏低。但修正后仍保留 28m 跨度会把短发卡"平均"掉
         （控制器 FF 用的局部曲率偏小 → 发卡静态舵角不足），所以急弯改用 ±3 局部窗；
         平缓段仍用 ±7 抑制样条噪声。跨距过大（|Δψ|>2.2 rad，短半径跨过半圆）强制短窗。 */
      let kk = CircuitPath.chordCurvature(dpsi, ds);
      const pv3 = this.pts[(i7 - 3 + P) % P], nx3 = this.pts[(i7 + 3) % P];
      const ds3 = Math.hypot(nx3.refX - pv3.refX, nx3.refY - pv3.refY);
      let d3 = nx3.refHeading - pv3.refHeading;
      while (d3 > Math.PI) d3 -= 2 * Math.PI;
      while (d3 < -Math.PI) d3 += 2 * Math.PI;
      const k3 = CircuitPath.chordCurvature(d3, ds3);
      if (Math.abs(k3) > 0.020 || Math.abs(dpsi) > 2.2) kk = k3;
      this.pts[i7].refCurvature = kk;
      this.pts[i7].refNx = Math.cos(this.pts[i7].refHeading);
      this.pts[i7].refNy = Math.sin(this.pts[i7].refHeading);
    }
    this._hintCtrl = 0;   // getLookahead 最近点搜索的 hint 缓存
    this._hintRoad = 0;   // getRoadElevation 的 hint 缓存（每子步 4 轮，热路径）
    
    // 4. Physical Aerodynamic Speed Envelope & Friction Limits
    // G21（2026-09-01）push 升级：横向包络 0.72μ→0.85μ，制动 4.8→5.5，加速 5.2→5.8（真实车手探极限口径）
    // G22：横向包络改用【赛车线曲率 refCurvature】而非中心线曲率 —— 车跑的是赛车线，
    //      可用侧向加速度由赛车线的真实半径决定。弯心处赛车线半径更大 → 曲率更小
    //      → 自然得到更高弯速，这就是「赛车线圈速奖励」的物理来源，无需再拍一个
    //      经验百分比（原 5b 的 +4% 已删）；而换线过渡区 refCurvature 偏大 → 自动压速，
    //      也是正确的（横向移动本身要吃掉一部分抓地力预算）。
    /* ── 车能力表（2026-11-20，P29 病根修复）──────────────────────────────
       原实现用**三个硬编码常数**（1.35·9.81·0.85 横向、5.5 制动、5.8 加速），
       与 15-DOF 车模型无关 ⇒ 弯里给太快、直道刹车太早，圈速由常数决定而不是
       由悬架决定（P29「几何差异被逐圈学习压平」的根因）。
       `CAR_CAPABILITY` 用 15-DOF 实测三项能力并接上气动 v² 项；拿不到就回退
       旧常数 ⇒ **逐位不变**。 */
    const _capMod = _o.capMod
      || ((typeof CAR_CAPABILITY !== 'undefined') ? CAR_CAPABILITY
        : ((typeof globalThis !== 'undefined' && globalThis.CAR_CAPABILITY) ? globalThis.CAR_CAPABILITY
          : ((typeof window !== 'undefined' && window.CAR_CAPABILITY) ? window.CAR_CAPABILITY : null)));
    const _srcS = (_o.snapshot && _o.snapshot.S) ? _o.snapshot.S
      : (_o.S || ((typeof S !== 'undefined' && S) ? S
        : ((typeof globalThis !== 'undefined' && globalThis.S) ? globalThis.S
          : ((typeof window !== 'undefined' && window.S) ? window.S : null))));
    const _capEnabled = (_o.carEnvelope !== undefined) ? !!_o.carEnvelope : !!(_srcS && _srcS.carEnvelope !== false);
    const _cap = (_capEnabled && _capMod && typeof _capMod.forPath === 'function')
      ? _capMod.forPath({ cap: _o.cap, S: _srcS, snapshot: _o.snapshot, quick: _o.quick })
      : null;
    this.capabilityMode = _cap ? 'car' : 'legacy';
    this.capability = _cap ? _cap.cap : null;
    this.capabilityFn = _cap || null;   // 供测试/诊断：v 相关的 lateral/brake/accel
    this._capCfgKey = (_cap && _capMod && typeof _capMod._cfgKey === 'function')
      ? _capMod._cfgKey(_srcS) : null;
    this.driverMode = 'race';
    this.closed = true;

    const vehType = (_srcS && _srcS.vehicleType) ? _srcS.vehicleType : (_o.vehicleType || "formula");
    const v_top_kmh = _cap
      ? ((vehType === "kart") ? 165.0 : (vehType === "baja" || vehType === "trophy_truck") ? 240.0 : 410.0)
      : ((vehType === "formula") ? 335.0 : (vehType === "gt3" || vehType === "sport") ? 295.0 : (vehType === "kart") ? 140.0 : 245.0);
    const v_top_veh = v_top_kmh * (1000.0 / 3600.0);
    this.vTopVeh = v_top_veh;
    const aggrScale = Math.min(1.35, Math.max(0.65, this.aggressiveness));
    const aggrFrac = Math.max(0.0, Math.min(1.0, (aggrScale - 0.70) / 0.35));
    // Smooth vehicle-limit utilization scaled monotonically with aggressiveness
    const latUtilPlan = 0.83 + 0.13 * aggrFrac;
    const brkUtilPlan = 0.84 + 0.13 * aggrFrac;
    const accUtilPlan = 0.92 + 0.08 * aggrFrac;
    const a_lat_max = Math.max(4.5, this.mu * 9.81 * 0.85 * aggrScale);

    const useTireMuP = !!(_srcS && _srcS.tireMuFromParams === true);
    const muEnvRatio = useTireMuP ? 1.0 : Math.min(1.02, Math.max(0.55, this.mu / 1.35));

    for(let i = 0; i < P; i++){
      const pt = this.pts[i];
      const kLine = (pt.refCurvature !== undefined) ? pt.refCurvature : pt.curvature;
      let curv_v;
      if (_cap) {
        const ak = Math.abs(kLine) + 1e-5;
        let v = Math.sqrt((latUtilPlan * _cap.lateral(20) * muEnvRatio) / ak);
        v = Math.sqrt((latUtilPlan * _cap.lateral(v) * muEnvRatio) / ak);
        curv_v = v;
        pt.v_max = Math.min(v_top_veh, curv_v);
      } else {
        curv_v = Math.sqrt(a_lat_max / (Math.abs(kLine) + 1e-5));
        pt.v_max = Math.min(v_top_veh, Math.min(pt.v_max, curv_v));
      }
      pt.v_corner = pt.v_max;
    }
    
    // 5. Backward & Forward Braking/Acceleration Passes with Friction-Circle Trail-Braking Budget
    const a_brake = 5.5 * Math.min(1.2, Math.max(0.8, aggrScale));
    const a_accel = 5.8 * Math.min(1.2, Math.max(0.8, aggrScale));
    
    for(let pass = 0; pass < 60; pass++) {
      let maxDiff = 0;
      for(let i = P - 1; i >= 0; i--){
        const nextIdx = (i + 1) % P;
        const pCur = this.pts[i], pNxt = this.pts[nextIdx];
        const ds = Math.hypot((pNxt.refX !== undefined ? pNxt.refX : pNxt.x) - (pCur.refX !== undefined ? pCur.refX : pCur.x),
                              (pNxt.refY !== undefined ? pNxt.refY : pNxt.y) - (pCur.refY !== undefined ? pCur.refY : pCur.y));
        let aB = _cap ? _cap.brake(pNxt.v_max) * brkUtilPlan : a_brake;
        if (_cap) {
          const kNxt = Math.abs(pNxt.refCurvature !== undefined ? pNxt.refCurvature : (pNxt.curvature || 0));
          const ayUse = pNxt.v_max * pNxt.v_max * kNxt;
          const aLatRef = Math.max(1.0, _cap.lateral(pNxt.v_max));
          const latFrac = Math.min(0.95, ayUse / aLatRef);
          aB *= Math.sqrt(Math.max(0.08, 1.0 - latFrac * latFrac));
        }
        const v_limit = Math.sqrt(pNxt.v_max * pNxt.v_max + 2 * aB * ds);
        if(v_limit < pCur.v_max){
          maxDiff = Math.max(maxDiff, pCur.v_max - v_limit);
          pCur.v_max = v_limit;
        }
      }
      if(maxDiff < 0.01) break;
    }

    for(let pass = 0; pass < 60; pass++) {
      let maxDiff = 0;
      for(let i = 0; i < P; i++){
        const prevIdx = (i - 1 + P) % P;
        const pCur = this.pts[i], pPrv = this.pts[prevIdx];
        const ds = Math.hypot((pCur.refX !== undefined ? pCur.refX : pCur.x) - (pPrv.refX !== undefined ? pPrv.refX : pPrv.x),
                              (pCur.refY !== undefined ? pCur.refY : pCur.y) - (pPrv.refY !== undefined ? pPrv.refY : pPrv.y));
        let aA = _cap ? _cap.accel(pPrv.v_max) * accUtilPlan : a_accel;
        if (_cap) {
          const kPrv = Math.abs(pPrv.refCurvature !== undefined ? pPrv.refCurvature : (pPrv.curvature || 0));
          const ayUse = pPrv.v_max * pPrv.v_max * kPrv;
          const aLatRef = Math.max(1.0, _cap.lateral(pPrv.v_max));
          const latFrac = Math.min(0.95, ayUse / aLatRef);
          aA *= Math.sqrt(Math.max(0.08, 1.0 - latFrac * latFrac));
        }
        const v_limit = Math.sqrt(pPrv.v_max * pPrv.v_max + 2 * aA * ds);
        if(v_limit < pCur.v_max){
          maxDiff = Math.max(maxDiff, pCur.v_max - v_limit);
          pCur.v_max = v_limit;
        }
      }
      if(maxDiff < 0.01) break;
    }

    // 5b. G22：原「弯点 +4% 速度奖励」已删除 —— 该经验加成是在补偿「速度包络用中心线
    //      曲率、但车实际跑赛车线」的口径不一致。步骤 4 改用 refCurvature 后，弯速奖励
    //      由赛车线的真实几何半径直接给出（弯心半径更大 → 曲率更小 → v_max 更高），
    //      物理自洽且逐点连续，不再需要按 cornerId 拍一个全局百分比。
  }

  /* G22：带 hint 窗口的最近点搜索。
     性能根由：VehicleDynamics15DOF.step() 以 1000Hz 子步对【四个车轮】各调一次
     getRoadElevation，单帧约 16 子步 × 4 轮 = 64 次；旧的 O(P) 全量遍历在 P=2884 时
     是 ~18万次距离计算/帧。窗口 ±WIN 点（≈±80m）+ 两道退化护栏后降至 ~5千次。
     useRef=true 时对赛车线(refX/refY)搜索，false 对中心线(x/y)。
     护栏：① 命中窗口边界 ⇒ 可能真最近点在窗外；② 窗口内最近距离 > 25m ⇒
     车辆可能已传送/重生。任一命中则回退全量搜索，保证结果与旧实现一致。 */
  _nearestIdx(x, y, hint, useRef) {
    const P = this.pts.length;
    const WIN = 40;
    const px = p => (useRef ? p.refX : p.x), py = p => (useRef ? p.refY : p.y);
    if (typeof hint === "number" && hint >= 0 && hint < P && P > WIN * 2) {
      let best = -1, bd = Infinity, lo = -1, hi = -1;
      for (let k = -WIN; k <= WIN; k++) {
        const i = (hint + k + P) % P, p = this.pts[i];
        const d = (px(p) - x) ** 2 + (py(p) - y) ** 2;
        if (d < bd) { bd = d; best = i; }
        if (k === -WIN) lo = i;
        if (k === WIN) hi = i;
      }
      if (best !== lo && best !== hi && bd < 625.0) return best;
    }
    let best = 0, bd = Infinity;
    for (let i = 0; i < P; i++) {
      const p = this.pts[i];
      const d = (px(p) - x) ** 2 + (py(p) - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /* G22：沿赛车线弧长前进 ld 米，返回目标点索引。
     旧实现名为 getLookahead 但只返回【最近点】，v 参数完全未用。现保留真弧长
     前进能力，但【默认关闭】——原因见 _leadDist。 */
  _advanceIdx(i, ld) {
    if (!(ld > 0)) return i;
    const P = this.pts.length;
    let acc = 0, k = i;
    for (let n = 0; n < P; n++) {
      const kn = (k + 1) % P;
      const a = this.pts[k], b = this.pts[kn];
      const seg = Math.hypot(b.refX - a.refX, b.refY - a.refY);
      if (acc + seg >= ld) return kn;
      acc += seg; k = kn;
    }
    return k;
  }

  /* G22：前视距离——【默认 0】，这是经过推导的结论而非遗漏。
     drive() 是 Stanley 型控制器：横向误差在前轴量 + 曲率前馈。该组合在等曲率
     弧上【精确】：车在线上且对齐时 e_ψ=0、e_y=0 ⇒ δ = -atan(WB·k)，正好等于所需。
     若再对 heading 施加弧长前视 ld，前视点切向相对车身已转过 k·ld，会与曲率
     前馈【重复计权】：k=0.02（R=50m）、ld=20m 时多打 23°，而真正需要的只有 3°。
     旧代码的 `+forward*(lookDist*0.22)` 平移就是这类重复计权（且平移方向跟车身
     航向而非赛道）。如确需预览，请显式传 leadM 并同步下调曲率前馈。 */
  _leadDist(v, leadM, kAt) {
    if (typeof leadM !== "number" || !isFinite(leadM) || leadM <= 0) return 0;
    // 显式启用时：急弯自动少看（发卡弯 R≈25m 里看 30m 等于看到 70° 开外）
    const ldCurv = 0.75 / Math.max(0.004, Math.abs(kAt || 0));
    return Math.max(0, Math.min(45.0, Math.min(leadM, ldCurv)));
  }

  getLookahead(x, y, v, leadM) {
    // ★ G22：最近点对【赛车线】搜索 —— 控制基准必须与目标线同源。
    const closestIdx = this._nearestIdx(x, y, this._hintCtrl, true);
    this._hintCtrl = closestIdx;
    const pt = this.pts[closestIdx];

    // 两套横向误差，语义必须分开：
    //   crossTrackError —— 相对【中心线】，物理赛道边界与罚时判定用（赛道边缘
    //                      关于中心线对称，不能用赛车线量，否则弯心永远不触发）；
    //   lineError       —— 相对【赛车线】，控制用（法向也取赛车线法向 refNx/refNy）。
    const crossTrackError = (x - pt.x) * pt.nx + (y - pt.y) * pt.ny;
    const lineError = (x - pt.refX) * pt.refNx + (y - pt.refY) * pt.refNy;

    const ld = this._leadDist(v, leadM, pt.refCurvature);
    const lookIdx = this._advanceIdx(closestIdx, ld);
    const tp = this.pts[lookIdx];

    return {
      // ★ G22：三个控制参考量全部取自赛车线的前视点（修复前：heading/curvature
      //   取中心线、横向目标取赛车线，两条线互相打架）
      targetHeading: tp.refHeading,
      targetCurvature: tp.refCurvature,
      targetSpeed: tp.v_max,
      crossTrackError: crossTrackError,
      lineError: lineError,
      // 以下 x/y/nx/ny 保持【中心线】语义不变（向后兼容：11-stages.js:3782 的
      // 转播机位用 tvPt.x/y/nx/ny 向赛道侧外推 22m，改成赛车线会偏移最多 5.8m）
      nx: pt.nx,
      ny: pt.ny,
      x: pt.x,
      y: pt.y,
      idx: closestIdx,
      // G21/G22：赛车线目标点与法向（外-内-外）、弯道索引（逐圈刹车学习用）
      offset: pt.offset || 0,
      refX: pt.refX,
      refY: pt.refY,
      refNx: pt.refNx,
      refNy: pt.refNy,
      cornerId: pt.cornerId !== undefined ? pt.cornerId : -1,
      lookIdx: lookIdx,
      leadM: ld,
      s: pt.s || 0,
      sRef: pt.sRef || 0,
      turn: pt.turn,
      turnZh: pt.turnZh,
      sector: pt.sector,
      gear: pt.gear || 3,
      isDRS: pt.isDRS,
      kerbSide: pt.kerbSide,
      runoff: pt.runoff,
      brakingBoard: pt.brakingBoard
    };
  }

  /* G30（2026-09-04）：参考线等距采样——MPC 预测时域用。从弧长 sStart 起、
     沿赛车线每 ds 取一个参考点，共 n 个（闭合赛道对 totalLength 取模）。
     返回字段与 pts/赛车线同源：x/y（赛车线）、heading、curvature（赛车线）、
     v_max、cornerId、isDRS、s。StraightPath/CirclePath 等无 refX 的路径回退中心线。 */
  samplePath(sStart, n, ds = 2.0) {
    const L = this.totalLength || 0;
    const out = [];
    if (L <= 0) return out;
    for (let k = 0; k < n; k++) {
      const s = (((sStart + k * ds) % L) + L) % L;
      const idx = this._idxAtS(s);
      const p = this.pts[idx];
      out.push({
        x: p.refX !== undefined ? p.refX : p.x,
        y: p.refY !== undefined ? p.refY : p.y,
        heading: p.refHeading !== undefined ? p.refHeading : p.heading,
        curvature: p.refCurvature !== undefined ? p.refCurvature : (p.curvature || 0),
        v_max: p.v_max,
        cornerId: p.cornerId !== undefined ? p.cornerId : -1,
        isDRS: !!p.isDRS,
        s
      });
    }
    return out;
  }

  /* 弧长 → pts 索引（pts[i].s 沿环单调递增；s ∈ [0, L) 环形归属）。
     二分 + 端部回绕：pts[0].s 为首段长（非 0），首段覆盖 s ∈ [0, pts[0].s)。 */
  _idxAtS(s) {
    const pts = this.pts, N = pts.length;
    if (N === 0) return 0;
    // 首段 [0, pts[0].s) 归属：s 超过半段就近 pts[0]，否则回绕到 pts[N-1]
    if (s <= pts[0].s) return (s > pts[0].s * 0.5) ? 0 : N - 1;
    let lo = 0, hi = N - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (pts[mid].s <= s) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  getRoadElevation(x, y) {
    // G22：热路径——VehicleDynamics15DOF.step() 以 1000Hz 子步对四轮各调一次，
    // 单帧 ~64 次。旧的 O(P) 全量遍历在 P=2884 时是 ~18万次距离计算/帧，
    // 改用 hint 窗口后降至 ~5千次。路面高程/路肩/砾石均关于【中心线】定义，
    // 故此处仍对中心线搜索（useRef=false），与 getLookahead 的赛车线基准分开。
    const closestIdx = this._nearestIdx(x, y, this._hintRoad, false);
    this._hintRoad = closestIdx;

    const pt = this.pts[closestIdx];
    const ey = (x - pt.x) * pt.nx + (y - pt.y) * pt.ny;
    const absEy = Math.abs(ey);
    const hw = this.hw_m || 7.0; // G21：窄道——沥青半宽（新 4.9m，旧赛道对象回退 7.0）
    const kw = this.kerb_m || 1.35; // 1.35m FIA Kerb width
    const s = pt.s || (closestIdx * 2.0); // G22：用真实累计弧长（旧实现用 idx*2 估算）
    
    let z_road = 0.0;
    let isKerb = false;
    let kerbRatio = 0.0;
    let mu = this.mu || 1.35;
    
    const hasKerb = pt.kerbSide || (Math.abs(pt.curvature || 0) > 0.006);
    
    if (absEy > hw && absEy <= (hw + kw) && hasKerb) {
      isKerb = true;
      kerbRatio = (absEy - hw) / kw;
      // Smooth continuous arch (0mm at both edges -> 26mm crest) eliminating lateral 50mm step cliff
      const archEnv = Math.sin(kerbRatio * Math.PI);
      const z_bevel = 0.026 * archEnv;
      // Realistic subtle rumble strip modulation (4mm serrations at 0.55m wavelength)
      const lambda = 0.55;
      const z_rumble = 0.004 * Math.sin((Math.PI * s) / lambda) ** 2;
      z_road = z_bevel + z_rumble * archEnv;
      mu = 1.18; // Painted kerb friction coefficient
    } else if (absEy > (hw + kw)) {
      // Smooth ramp down into grass / gravel apron (zero instantaneous vertical drop)
      const apronT = Math.min(1.0, (absEy - (hw + kw)) / 0.45);
      z_road = apronT * (-0.010 + 0.003 * Math.sin(s * 2.4) * Math.cos(ey * 1.6));
      mu = 0.78;
    } else {
      // Pristine track asphalt
      z_road = 0.0;
      mu = this.mu || 1.35;
    }
    
    return { z_road, isKerb, kerbRatio, mu, ey, s, pt };
  }
}

if (typeof globalThis !== "undefined") {
  globalThis.TrackPath = TrackPath;
  globalThis.CirclePath = CirclePath;
  globalThis.StraightPath = StraightPath;
  globalThis.CircuitPath = CircuitPath;
}
if (typeof window !== "undefined") {
  window.TrackPath = TrackPath;
  window.CirclePath = CirclePath;
  window.StraightPath = StraightPath;
  window.CircuitPath = CircuitPath;
}



if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ TrackPath, CirclePath, StraightPath, CircuitPath });
