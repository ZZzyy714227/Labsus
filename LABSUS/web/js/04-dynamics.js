"use strict";
/* ═══════════════════════════════════════════════════════════════════════════
   M13（2026-09-20）· P6 ISO 8608 随机路面谱
   ───────────────────────────────────────────────────────────────────────────
   此前的 `rand` 是 5 个谐波手工叠加的占位信号：幅值随频率按 1/k 衰减，与
   实测路面统计无关。ISO 8608 规定路面**位移**功率谱密度按空间频率幂律衰减：
       Gd(n) = Gd(n0) · (n/n0)^(−w)      n0 = 0.1 cycle/m，w = 2（标准值）
   等级 A~H 由 Gd(n0) 分档（16 / 64 / 256 / 1024 / 4096 / 16384 / 65536 / 262144 ×10⁻⁶ m³）。
   工程常用空间频率带 n ∈ [0.011, 2.83] cycle/m（对应波长 0.35~91 m）。

   合成（band-limited random road，标准做法）：
     把频带按对数分 N 个箱，第 i 个箱的中心频率 n_i、带宽 Δn_i，
     取幅值 a_i = sqrt(2·Gd(n_i)·Δn_i)、随机相位 φ_i，则
        z(s) = Σ a_i · cos(2π·n_i·s + φ_i)     （s = 行驶距离 m）
     其均方满足 E[z²] = Σ a_i²/2 = Σ Gd(n_i)·Δn_i → ∫Gd(n)dn （谱一致）。
     class A 在标准带上 RMS ≈ 3.8 mm，与教科书值一致。

   两条工程细节：
   1. **相位由固定种子生成（mulberry32）** ⇒ 每次打开得到同一条路，可复现、
      两次截图读数一致（工作台的基本要求，也是测试可断言的前提）。
   2. **后轴按轮距/车速延迟**：z_rear(t) = z_front(t − L/v)。同一条路后轴后到，
      这是"前后轴输入不相关"这一常见说法在单轨直行下的正确形态；不延迟就等于
      四轮同步抖动，会低估俯仰并高估一致性。
   ═══════════════════════════════════════════════════════════════════════════ */
const ROAD_ISO_N0 = 0.1;                  /* cycle/m：ISO 8608 参考空间频率 */
const ROAD_ISO_W  = 2.0;                  /* 位移 PSD 幂律指数（ISO 8608 标准值） */
const ROAD_ISO_NMIN = 0.011, ROAD_ISO_NMAX = 2.83;
const ROAD_ISO_NH = 160;                  /* 谐波数（对数分箱） */
const ROAD_ISO_SEED = 20260920;           /* 固定种子 ⇒ 同一条路可复现 */
const ROAD_ISO = {
  A:{gd:16,     zh:"A 级 很好"},   B:{gd:64,     zh:"B 级 好"},
  C:{gd:256,    zh:"C 级 一般"},   D:{gd:1024,   zh:"D 级 差"},
  E:{gd:4096,   zh:"E 级 很差"},   F:{gd:16384,  zh:"F 级 极差"},
  G:{gd:65536,  zh:"G 级 试验场"}, H:{gd:262144, zh:"H 级 极恶劣"},
};

/* mulberry32：小而快的确定性 PRNG（相位用，不用于安全用途） */
function isoRand(seed){
  let a = seed >>> 0;
  return function(){
    a = (a + 0x6D2B79F5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/* 目标谱的解析 RMS（mm）：RMS² = ∫Gd dn，用于自检与面板显示 */
function isoRmsMm(cls){
  const c = ROAD_ISO[cls] || ROAD_ISO.A;
  const g0 = c.gd * 1e-6;                                    /* m³ */
  const integ = Math.pow(ROAD_ISO_N0, ROAD_ISO_W) *
    ((Math.pow(ROAD_ISO_NMAX, 1-ROAD_ISO_W) - Math.pow(ROAD_ISO_NMIN, 1-ROAD_ISO_W)) / (1-ROAD_ISO_W));
  return Math.sqrt(g0 * integ) * 1000;                       /* m → mm */
}

let _isoCache = { key:"", harm:null };
function isoHarmonics(cls){
  const key = cls + "|" + ROAD_ISO_NMIN + "|" + ROAD_ISO_NMAX + "|" + ROAD_ISO_NH + "|" + ROAD_ISO_SEED;
  if(_isoCache.key === key) return _isoCache.harm;
  const c = ROAD_ISO[cls] || ROAD_ISO.A, g0 = c.gd * 1e-6;
  const rnd = isoRand(ROAD_ISO_SEED);
  const lg0 = Math.log(ROAD_ISO_NMIN), lg1 = Math.log(ROAD_ISO_NMAX);
  const harm = [];
  for(let i=0;i<ROAD_ISO_NH;i++){
    const nA = Math.exp(lg0 + (lg1-lg0)*i/ROAD_ISO_NH);
    const nB = Math.exp(lg0 + (lg1-lg0)*(i+1)/ROAD_ISO_NH);
    const dn = nB - nA, n = 0.5*(nA+nB);
    const gd = g0 * Math.pow(n/ROAD_ISO_N0, -ROAD_ISO_W);     /* m³ */
    const amp = Math.sqrt(2*gd*dn) * 1000;                    /* m → mm */
    harm.push({ n, amp, ph: rnd()*2*Math.PI });
  }
  _isoCache = { key, harm };
  return harm;
}

/* z(s)：**空间域**——s 为行驶距离 m，返回路面高程 mm（正 = 上凸）。
   S3（M20，2026-10-17）：把台架原本"时间驱动"的实现拆出空间域版本，供整车内核用。
   为什么必须拆：整车车速是**变化的**，而台架 isoProfileMm(t) 用固定参考车速
   S.roadV 把 t 折成距离（s = v·t）——同一条路在不同车速下会被拉伸/压缩，
   对整车不成立。空间域版本让"路面固定在地上"，车速只影响经过它的快慢。 */
function isoProfileAtMm(sMeters, cls){
  if(!(sMeters > 0)) return 0;               /* 驶入前路面为零（避免开局瞬态） */
  const harm = isoHarmonics(cls || (typeof S !== 'undefined' && S.roadCls) || "A");
  let z = 0;
  for(let i=0;i<harm.length;i++){
    const h = harm[i];
    z += h.amp * Math.cos(2*Math.PI*h.n*sMeters + h.ph);
  }
  return z;
}
if (typeof globalThis !== "undefined") {
  globalThis.isoProfileAtMm = isoProfileAtMm;
}

/* z(t)：t 为时间 s，返回路面高程 mm（正 = 上凸）。
   台架入口（固定参考车速折算距离）——改为调用空间域版本，**行为逐位不变**。 */
function isoProfileMm(t){
  if(t <= 0) return 0;                       /* 车辆驶入前路面为零（避免开局瞬态） */
  const cls = S.roadCls || "A";
  const v = Math.max(1, S.roadV || 20);      /* m/s */
  return isoProfileAtMm(v * t, cls);
}

/* 后轴延迟：同一条路，后轴后到 L/v 秒（单轨直行下的严格关系） */
function isoLag(axis){
  if(S.road !== "iso" || axis !== "rear") return 0;
  return (S.wb/1000) / Math.max(1, S.roadV || 20);
}

function roadSignal(t, axis){
  const A=S.rA;
  switch(S.road){
    case "step":  {const x=(t-0.40)/0.030;return A*0.5*(1+Math.tanh(clamp(x,-6,6)));}
    case "sine":  return A*sin(2*PI*S.rF*t);
    case "pulse": {const x=(t-0.5)/0.06;return A*Math.exp(-x*x);}
    case "chirp": {const f=0.4+ (S.rF)*Math.min(1,t/8);return A*sin(2*PI*f*t);}
    case "rand":  {let v=0;for(let k=1;k<=5;k++)v+=sin(2*PI*(1.1*k*S.rF*0.55)*t+k*2.399)/k;return A*v*0.45;}
    /* ISO 8608：幅值由等级谱决定，不用 ROAD AMP（那是给确定性信号用的） */
    case "iso":   return isoProfileMm(t - isoLag(axis));
    default: return 0;
  }
}

function stepDyn(M,dt,rack,tSim,axis){
  const NS=10,h=dt/NS,g=9810, state=S[axis];
  const kS=state.kS*FS,cB=state.cB*FS,cR=state.cR*FS,kT=state.kT*FS,cT=0.55*FS,kBS=S.kBS*FS;
  const iW=M.idx.WC, iDmpR=(state.arch==="direct"?M.idx.STRUT_OUT:M.idx.RCK_DMP), iDmpB=M.idx.DMP_BODY;
  const z0=M.n[iW].p0[2];
  let Fs=0,Fd=0,Ft=0,pen=0,accz=0;
  setChassis(M,rack,axis);

  for(let s=0;s<NS;s++){
    const tt=tSim+s*h, rz=M.roadZ0+roadSignal(tt, axis);
    const rzv=clamp((roadSignal(tt+2e-4)-roadSignal(tt-2e-4))/4e-4,-4000,4000);
    for(let k=0;k<M.n.length;k++){const N=M.n[k];N.f[0]=0;N.f[1]=0;N.f[2]=N.w>0?-N.m*g:0;}

    const A=M.n[iDmpR],B=M.n[iDmpB];
    const d=sub(B.p,A.p),L=len(d)||1e-9,u=mul(d,1/L);
    const rel=dot(sub(B.v,A.v),u);
    const Fk=M.springF0+kS*(M.damperL0-L);
    // T5/P4：四象限表阻尼（17-damper4q.js，输出 N 乘 FS 转 mN 统一动力学量纲）。开关关闭或缺模块时退回线性两常数模型。
    const Fc=(typeof damperForce4Q==='function'&&SIM&&SIM.damperTableOn)
      ?damperForce4Q(-rel/1000,(SIM.clickC!=null?SIM.clickC:5),(SIM.clickR!=null?SIM.clickR:7))*FS
      :-(rel<0?cB:cR)*rel;
    let F=Fk+Fc; if(F<0)F=0;
    A.f=add(A.f,mul(u,-F));
    // P15：sweepProj 仅按几何反推从动端(RCK_DMP / STRUT_OUT)，A.f 会被运动学覆盖；
    // 按瞬时杠杆比 MR(tr) 以虚功等效垂向力作用于 WC，闭合垂向静平衡与簧载/减振传递路径。
    const trNow=M.n[iW].p[2]-M.n[iW].p0[2];
    const swAx=axis==="front"?SIM.swF:SIM.swR;
    const mrInst=Math.max(0.05,(swAx&&typeof sampleSweep==="function"?sampleSweep(swAx,trNow,"mr"):null)||(axis==="front"?SIM.mrRefF:SIM.mrRefR)||0.7);
    const f3=typeof heave3rdForceN==="function"?heave3rdForceN(state,trNow/1000,trNow/1000,M.n[iW].v[2]/1000,M.n[iW].v[2]/1000):0;
    M.n[iW].f[2]-=F*mrInst+f3*FS;
    Fs=Fk; Fd=Fc;

    const tr=M.n[iW].p[2]-z0;
    if(tr>S.bsU){const x=tr-S.bsU;M.n[iW].f[2]-=kBS*x*x/20;}
    if(tr<-S.bsD){const x=-S.bsD-tr;M.n[iW].f[2]+=kBS*x*x/20;}

    const mm=metrics(M,axis);
    pen=rz-mm.cp[2];
    if(pen>0){
      const vz=M.n[iW].v[2];
      let fz=kT*pen+cT*(rzv-vz); if(fz<0)fz=0;
      M.n[iW].f[2]+=fz; Ft=fz;
    }else Ft=0;

    for(let k=0;k<M.n.length;k++){
      const N=M.n[k];if(N.w<=0)continue;
      N.v[0]+=N.f[0]*h/N.m;N.v[1]+=N.f[1]*h/N.m;N.v[2]+=N.f[2]*h/N.m;
      const sp=Math.hypot(N.v[0],N.v[1],N.v[2]);
      if(sp>2e4){const q=2e4/sp;N.v[0]*=q;N.v[1]*=q;N.v[2]*=q;}
      N.pp[0]=N.p[0];N.pp[1]=N.p[1];N.pp[2]=N.p[2];
      N.p[0]+=N.v[0]*h;N.p[1]+=N.v[1]*h;N.p[2]+=N.v[2]*h;
    }

    for(let it=0;it<12;it++) sweepProj(M,null);

    for(let k=0;k<M.n.length;k++){
      const N=M.n[k];if(N.w<=0)continue;
      const nv=[(N.p[0]-N.pp[0])/h,(N.p[1]-N.pp[1])/h,(N.p[2]-N.pp[2])/h];
      if(k===iW)accz=(nv[2]-N.v[2])/h;
      N.v[0]=nv[0]*0.99995;N.v[1]=nv[1]*0.99995;N.v[2]=nv[2]*0.99995;
    }
  }
  M.res=residual(M,null);M.iter=12*NS;
  return{load:Ft/FS,fs:Fs/FS,fd:Fd/FS,pen:pen,acc:accz/1000,road:roadSignal(tSim)};
}

/* ================================ 7. 全车多体仿真管理体系 ================================ */
const SIM={
  FR:null, FL:null, RR:null, RL:null,
  mFR:null, mFL:null, mRR:null, mRL:null,
  swF:null, swR:null, geoF:null, geoR:null, limF:[-80,80], limR:[-80,80],
  dirtyGeom:true, dirtySweep:true, lastSweep:0, rc2:null, trace:[],
  qsRes: null
};

function rebuild(){
  SIM.FR=buildMech('front'); SIM.FL=buildMech('front');
  SIM.RR=buildMech('rear');  SIM.RL=buildMech('rear');
  SIM.dirtyGeom=true; SIM.dirtySweep=true; SIM.trace=[];
  refreshDerived(true);
}

function refreshDerived(full){
  const stFR=saveState(SIM.FR), stFL=saveState(SIM.FL);
  const stRR=saveState(SIM.RR), stRL=saveState(SIM.RL);
  if(full||!SIM.geoF) SIM.geoF = findLimits(SIM.FR, 0, 'front');
  if(full||!SIM.geoR) SIM.geoR = findLimits(SIM.RR, 0, 'rear');
  
  S.trMax = Math.min(SIM.geoF[1], SIM.geoR[1], S.bsU || 50);
  S.trMin = Math.max(SIM.geoF[0], SIM.geoR[0], -(S.bsD || 45));
  SIM.limF = [S.trMin, S.trMax]; SIM.limR = [S.trMin, S.trMax];
  S.travel = clamp(S.travel, S.trMin, S.trMax);
  
  SIM.swF = runSweep(SIM.FR, S.rack, SIM.limF, 45, 'front');
  SIM.swR = runSweep(SIM.RR, 0, SIM.limR, 45, 'rear');
  SIM.mrRefF = Math.max(0.05, sampleSweep(SIM.swF, 0, "mr") || 0.75);
  SIM.mrRefR = Math.max(0.05, sampleSweep(SIM.swR, 0, "mr") || 0.75);
  
  const sprNF = S.front.mS*9.81, corNF = (S.front.mS+unsprungMass('front'))*9.81;
  [SIM.FR, SIM.FL].forEach(m=>{ m.springF0 = sprNF/SIM.mrRefF*FS; m.damperL0 = m.damper.Ld; });
  const sprNR = S.rear.mS*9.81, corNR = (S.rear.mS+unsprungMass('rear'))*9.81;
  [SIM.RR, SIM.RL].forEach(m=>{ m.springF0 = sprNR/SIM.mrRefR*FS; m.damperL0 = m.damper.Ld; });

  resetMech(SIM.FR); setChassis(SIM.FR, 0, 'front'); driveTo(SIM.FR, SIM.FR.n[SIM.FR.idx.WC].p0[2], 0, 'front');
  resetMech(SIM.RR); setChassis(SIM.RR, 0, 'rear');  driveTo(SIM.RR, SIM.RR.n[SIM.RR.idx.WC].p0[2], 0, 'rear');
  
  const m0F=metrics(SIM.FR, 'front'), m0R=metrics(SIM.RR, 'rear');
  const rzF = m0F.cp[2] + corNF/S.front.kT; SIM.FR.roadZ0=rzF; SIM.FL.roadZ0=rzF;
  const rzR = m0R.cp[2] + corNR/S.rear.kT;  SIM.RR.roadZ0=rzR; SIM.RL.roadZ0=rzR;
  
  loadState(SIM.FR, stFR); loadState(SIM.FL, stFL);
  loadState(SIM.RR, stRR); loadState(SIM.RL, stRL);
  if(typeof deriveComplianceSteer==="function"){
    SIM.compSteerF=deriveComplianceSteer("front");
    SIM.compSteerR=deriveComplianceSteer("rear");
    if(S.front.compSteerDegPerKN==null||S.front.compSteerDegPerKN===SIM._lastCompF){
      S.front.compSteerDegPerKN=SIM.compSteerF; SIM._lastCompF=SIM.compSteerF;
    }
    if(S.rear.compSteerDegPerKN==null||S.rear.compSteerDegPerKN===SIM._lastCompR){
      S.rear.compSteerDegPerKN=SIM.compSteerR; SIM._lastCompR=SIM.compSteerR;
    }
  }
  if(typeof deriveComplianceLongSteer==="function"){
    SIM.longCompToeF=deriveComplianceLongSteer("front");
    SIM.longCompToeR=deriveComplianceLongSteer("rear");
    if(S.front.longCompToeDegPerKN==null||S.front.longCompToeDegPerKN===SIM._lastLongCompF){
      S.front.longCompToeDegPerKN=SIM.longCompToeF; SIM._lastLongCompF=SIM.longCompToeF;
    }
    if(S.rear.longCompToeDegPerKN==null||S.rear.longCompToeDegPerKN===SIM._lastLongCompR){
      S.rear.longCompToeDegPerKN=SIM.longCompToeR; SIM._lastLongCompR=SIM.longCompToeR;
    }
  }
  if(typeof deriveComplianceCamber==="function"){
    SIM.camberCompF=deriveComplianceCamber("front");
    SIM.camberCompR=deriveComplianceCamber("rear");
    if(S.front.camberCompDegPerKN==null||S.front.camberCompDegPerKN===SIM._lastCamCompF){
      S.front.camberCompDegPerKN=SIM.camberCompF; SIM._lastCamCompF=SIM.camberCompF;
    }
    if(S.rear.camberCompDegPerKN==null||S.rear.camberCompDegPerKN===SIM._lastCamCompR){
      S.rear.camberCompDegPerKN=SIM.camberCompR; SIM._lastCamCompR=SIM.camberCompR;
    }
  }
  if(typeof evalAckermannPct==="function") S.ackermann=evalAckermannPct();
  SIM.qsRes = solveQuasiStatic();
  SIM.modalAudit = (SIM.qsRes && SIM.qsRes.modal) ? SIM.qsRes.modal : (typeof modalAuditJS==="function" ? modalAuditJS() : null);
  SIM.dirtySweep=true;
  if (typeof CONFIG_STORE !== "undefined" && CONFIG_STORE && !CONFIG_STORE.isSuspended()) {
    CONFIG_STORE.scheduleAutoRecord(full ? "rebuild" : "tuning", full ? "悬架/硬点更新" : "弹性/阻尼参数", {
      coalesceKey: full ? "rebuild" : "refreshDerived",
      lowPriority: true
    });
  }
}

function rollOffset(half, deg){return (half||790)*Math.tan((deg!==undefined?deg:S.roll)*D2R);}
function travelR(half, deg){return clamp(S.travel+rollOffset(half,deg),S.trMin,S.trMax);}
function travelL(half, deg){return clamp(S.travel-rollOffset(half,deg),S.trMin,S.trMax);}

function simulate(dt){
  if(TRK.active){trackStep(dt);return;}
  /* G32 修复：原此处对 STAGE.open/SLOPE/SKIDPAD 分支各注册一次 rAF(loop)，
     而主循环自身每帧自注册（08-interact.js）→ 舞台打开期间 rAF 实例每帧翻倍，
     关台后大量并行 loop 永久残留（卡顿源）。直接 return 即可，主循环自续。 */
  if(STAGE.open){return;}
  if((typeof SLOPE_STAGE !== 'undefined' && SLOPE_STAGE.active) || (typeof SKIDPAD_STAGE !== 'undefined' && SKIDPAD_STAGE.active)){return;}
  const MF=SIM.FR, NF=SIM.FL, MR=SIM.RR, NR=SIM.RL;
  if(S.mode==="kin"){
    const z0F=MF.n[MF.idx.WC].p0[2], z0R=MR.n[MR.idx.WC].p0[2];
    driveTo(MF, z0F+travelR(SIM.halfF), S.rack, 'front'); SIM.mFR = metrics(MF, 'front');
    driveTo(MR, z0R+travelR(SIM.halfR), 0, 'rear');       SIM.mRR = metrics(MR, 'rear');
    
    if(S.show.mirror){
      driveTo(NF, z0F+travelL(SIM.halfF), -S.rack, 'front'); SIM.mFL = metrics(NF, 'front');
      driveTo(NR, z0R+travelL(SIM.halfR), 0, 'rear');        SIM.mRL = metrics(NR, 'rear');
    }else{SIM.mFL=null; SIM.mRL=null;}
    S.dyn.on=false;
  }else if(S.mode==="quasi"){
    const z0F=MF.n[MF.idx.WC].p0[2], z0R=MR.n[MR.idx.WC].p0[2];
    const rDeg = SIM.qsRes ? SIM.qsRes.rollDeg : 0;
    driveTo(MF, z0F+travelR(SIM.halfF, rDeg), S.rack, 'front'); SIM.mFR = metrics(MF, 'front');
    driveTo(MR, z0R+travelR(SIM.halfR, rDeg), 0, 'rear');       SIM.mRR = metrics(MR, 'rear');
    if(S.show.mirror){
      driveTo(NF, z0F+travelL(SIM.halfF, rDeg), -S.rack, 'front'); SIM.mFL = metrics(NF, 'front');
      driveTo(NR, z0R+travelL(SIM.halfR, rDeg), 0, 'rear');        SIM.mRL = metrics(NR, 'rear');
    }else{SIM.mFL=null; SIM.mRL=null;}
    S.dyn.on=false;
  }else{
    /* G32 修复（用户报告"有bug"）：RIG 模式点一次「运行/暂停」即永久冻死。
       根因：暂停帧 simulate(0)（08-interact.js F-20）进入 stepDyn 后
       h=dt/NS=0 → 速度差分 (p-pp)/0=NaN 毒化全部节点，复位前不可自愈。
       dt=0（暂停）时跳过积分，仅刷新读数快照。 */
    if(dt>0){
      const rF=stepDyn(MF, dt, S.rack, S.simT, 'front');
      SIM.mFR=metrics(MF, 'front');
      const rR=stepDyn(MR, dt, 0, S.simT, 'rear');       SIM.mRR=metrics(MR, 'rear');
      S.dyn={on:true,load:rF.load,fs:rF.fs,fd:rF.fd,pen:rF.pen,acc:rF.acc,road:rF.road,z:SIM.mFR.tr};
      if(S.show.mirror){
        stepDyn(NF, dt, -S.rack, S.simT, 'front'); SIM.mFL=metrics(NF, 'front');
        stepDyn(NR, dt, 0, S.simT, 'rear');        SIM.mRL=metrics(NR, 'rear');
      }else{SIM.mFL=null; SIM.mRL=null;}
      SIM.trace.push({t:S.simT,tr:SIM.mFR.tr,load:rF.load,fs:rF.fs,fd:rF.fd,road:rF.road});
      if(SIM.trace.length>1400)SIM.trace.shift();
      S.simT+=dt;
    }else{
      SIM.mFR=metrics(MF, 'front'); SIM.mRR=metrics(MR, 'rear');
      if(S.show.mirror){SIM.mFL=metrics(NF, 'front'); SIM.mRL=metrics(NR, 'rear');}
      else{SIM.mFL=null; SIM.mRL=null;}
    }
  }
  SIM.halfF = SIM.mFR?abs(SIM.mFR.cp[0]):790;
  SIM.halfR = SIM.mRR?abs(SIM.mRR.cp[0]):790;
  
  SIM.rc2=null;
  const isF = S.axis==='front', mmR=isF?SIM.mFR:SIM.mRR, mmL=isF?SIM.mFL:SIM.mRL;
  if(mmR&&mmL&&mmR.ic&&mmL.ic){
    const a=[mmR.cp[0],mmR.cp[2]], ad=[mmR.ic[0]-a[0],mmR.ic[1]-a[1]];
    const b=[-mmL.cp[0],mmL.cp[2]], bd=[-mmL.ic[0]-b[0],mmL.ic[1]-b[1]];
    SIM.rc2=isect2(a,ad,b,bd);
  }
  SIM.qsRes = solveQuasiStatic();
}

function takeBaselineSnapshot(){
  S.baseline = {
    front: deepClone(S.front),
    rear: deepClone(S.rear),
    swF: deepClone(SIM.swF),
    swR: deepClone(SIM.swR),
    qsRes: deepClone(SIM.qsRes)
  };
  S.hasBaseline = true;
  document.getElementById("tbBase").textContent = "已锁定 (双线比对)";
  document.getElementById("tbBase").className = "a";
}
function clearBaselineSnapshot(){
  S.baseline = null;
  S.hasBaseline = false;
  document.getElementById("tbBase").textContent = "未锁定 (无比对)";
  document.getElementById("tbBase").className = "";
}

/* ================================ 8. 渲染色彩与全局装配 ================================ */
/* 双主题画布调色板：浅色（奶杏米白基底）/ 深色（深普鲁士蓝灰基底），
   数据分类专属映射：普鲁士蓝=主操作/速比 · 陶土棕=外倾/转向节 · 鼠尾灰绿=前束/拉杆 ·
   蜜橘赭=摇臂/弹性 · 灰薰紫=轨迹 · 雾蓝灰=稳定杆 · 暗铜金=瞬心 · 酒红=固定点/力 */
const PAL={
light:{bg:"#F5EFE4",grid:"#E9DFCE",grid2:"#DCD0BA",axis:"#C6B89F",
 rig:"#8C96A2",rigArm:"#6E7883",arm:"rgba(64,90,120,0.05)",
 strut:"#405A78",rocker:"#B98A4F",rockerF:"rgba(185,138,79,0.14)",
 ela:"#B98A4F",elaF:"rgba(185,138,79,0.10)",
 node:"#405A78",nodeFix:"#943948",nodeSel:"#292E36",
 knu:"#A66B58",knuF:"rgba(166,107,88,0.08)",
 tire:"#7C828B",tread:"#5C626B",rim:"#9A9FA7",disc:"#8A9098",cal:"#B07A52",
 kp:"#943948",kpsw:"rgba(148,57,72,0.14)",kpg:"#943948",
 tie:"#7A8C7E",rack:"#8A9098",
 chas:"#A9AEB5",chas2:"#B9BDC3",
 gnd:"#C4BBA9",path:"#8B7A9E",pathC:"#6E8F77",pathK:"#B98A4F",
 ic:"#C98C65",rc:"#6E8F77",dim:"#9A9FA7",dimT:"#5C626B",
 arb:"#637B94",frc:"#943948",txt:"#292E36",txt2:"#5C626B",txt3:"#9A9FA7",base:"#A9AEB5"},
dark:{bg:"#111621",grid:"#1C2432",grid2:"#273246",axis:"#3A4658",
 rig:"#8C96A2",rigArm:"#A5AFBB",arm:"rgba(165,175,187,0.06)",
 strut:"#8FB0D4",rocker:"#E0BE8E",rockerF:"rgba(224,190,142,0.14)",
 ela:"#E0BE8E",elaF:"rgba(224,190,142,0.10)",
 node:"#8FB0D4",nodeFix:"#D27886",nodeSel:"#F2EDE4",
 knu:"#D89A83",knuF:"rgba(216,154,131,0.08)",
 tire:"#5A6470",tread:"#383F47",rim:"#76828F",disc:"#636E7A",cal:"#B07A52",
 kp:"#D27886",kpsw:"rgba(210,120,134,0.16)",kpg:"#D27886",
 tie:"#A3BCA9",rack:"#4A5663",
 chas:"#3D4752",chas2:"#2F3740",
 gnd:"#363E46",path:"#B3A3C6",pathC:"#9CC4A8",pathK:"#E0BE8E",
 ic:"#DDAE85",rc:"#9CC4A8",dim:"#7E7A70",dimT:"#BAB3A6",
 arb:"#96B1C6",frc:"#D27886",txt:"#F2EDE4",txt2:"#BAB3A6",txt3:"#7E7A70",base:"#6A7280"}
};
const C=Object.assign({},PAL.dark);

const L3=(sc,a,b,c,w,d,al)=>sc.push({k:"l",a:a,b:b,c:c,w:w||1,d:d,al:al});
const PL=(sc,pts,c,w,d,f,al)=>sc.push({k:"p",pts:pts,c:c,w:w||1,d:d,f:f,al:al});
const TX=(sc,p,s,c,dx,dy,sz)=>sc.push({k:"t",p:p,s:s,c:c,dx:dx||0,dy:dy||0,sz:sz||9});
const ND=(sc,p,fix,id,zh,sx,axis)=>sc.push({k:"n",p:p,fix:fix,id:id,zh:zh,sx:sx||1,axis:axis});

/* F-41（2026-08-30）：circPts/cylinder/springPts 曾有前后两份定义（后者覆盖
   前者，改错份即白改）。保留后一组（cylinder 带 fillCol 超集），此处仅注释。 */

const SYSTEM_COLORS={
  bg:"#05070a",grid:"#12161c",grid2:"#1a212a",axis:"#242d38",
  frameMain:"#7a8d9f", frameSec:"#4d5e6e", frameDiag:"#3b4855", frameNode:"#e0a040",
  swRim:"#23282f", swGrip:"#181b20", swHubBlue:"#0099ff", swHubPlate:"#2fa9d6",
  colShaft:"#c8d2dc", uJointGold:"#f1c40f", rackBody:"#3e4751", rackClevis:"#5a6775",
  tie:"#43c9c0", bellows:"#15191d",
  rig:"#808e9d", rigArm:"#98abbd", arm:"rgba(140,165,190,0.06)",
  strut:"#2fa9d6", rocker:"#d9a238", rockerF:"rgba(217,162,56,0.25)",
  spring:"#f39c12", damper:"#5c6b77", arb:"#7cae8f",
  knu:"#36bca8", knuF:"rgba(54,188,168,0.10)",
  tire:"#404852", tread:"#22272e", rim:"#6d7987", kp:"#e0603f",
  motor:"#22425d", motorBody:"#15293a", diff:"#3c566e", shaft:"#e67e22", cvBoot:"#15191d",
  caliper:"#d24d3e", caliperPin:"#e67e22", disc:"#95a5a6", discSlot:"#3b464f",
  masterCyl:"#d9a238", brakeLine:"#b0bcc6", hose:"#1b1f23"
};

/* ================================ 实体着色（按零件/实体分色） ================================
   开关 S.show.entityColor=1 时，用 ENTITY_COLORS 覆盖 SYSTEM_COLORS 逐实体分色；
   关闭时完全回退系统分色。EC(key, fallback) 为统一入口。 */
const ENTITY_COLORS={
  frameMain:"#9fb0c0", frameSec:"#5d6f81", frameDiag:"#42536a", frameNode:"#e8b84b",
  lca:"#e0704f", lcaFill:"rgba(224,112,79,0.14)",
  uca:"#5b8fd6", ucaFill:"rgba(91,143,214,0.14)",
  knu:"#3ec3a0", knuFill:"rgba(62,195,160,0.12)",
  rocker:"#e3a03f", rockerFill:"rgba(227,160,63,0.18)",
  strut:"#a9c1dd", spring:"#e68a35", damper:"#8e9cab",
  arb:"#7cae8f", tierod:"#43c9c0", kp:"#e0603f", rig:"#8d9aa8",
  shaft:"#e67e22", cvBoot:"#3d4a57", disc:"#aebbc4", discSlot:"#5a6a76",
  caliper:"#d24d3e", hose:"#b0bcc6",
  tire:"#4c5763", tread:"#2b323b", rim:"#8d99a6",
  motor:"#2e4d6e", motorBody:"#1e3a54", diff:"#4a6b8a",
  rack:"#56636f", bellows:"#21262b", cols:"#c8d2dc", ujoint:"#f1c40f",
  swHub:"#0099ff", swPlate:"#2fa9d6", swRim:"#3a4149", swGrip:"#1a1e24",
  pedal:"#9aa7b5", masterCyl:"#d9a238", brakeLine:"#b0bcc6"
};
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ ROAD_ISO_N0, ROAD_ISO_W, ROAD_ISO_NMIN, ROAD_ISO_NH, ROAD_ISO_SEED, ROAD_ISO, isoRand, isoRmsMm, _isoCache, isoHarmonics, isoProfileAtMm, isoProfileMm, isoLag, roadSignal, stepDyn, SIM, rebuild, refreshDerived, rollOffset, travelR, travelL, simulate, takeBaselineSnapshot, clearBaselineSnapshot, PAL, C, L3, PL, TX, ND, SYSTEM_COLORS, ENTITY_COLORS, ROAD_ISO_NMAX });
