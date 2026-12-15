"use strict";
/* ================================ 9-10. 四视口正交/透视投影与 HUD 渲染 ================================ */
/* ================================ 9. 四视口正交/透视投影引擎 ================================ */
const VDEF=[
  {key:"front",zh:"正视图",en:"FRONT VIEW",ax:"X-Z",bx:[1,0,0],by:[0,0,1],type:"o",note:"+Y⊗车头  +X→外侧"},
  {key:"top",  zh:"俯视图",en:"PLAN VIEW", ax:"X-Y",bx:[1,0,0],by:[0,1,0],type:"o",note:"+Z⊙向上  ↑车头"},
  {key:"side", zh:"侧视图",en:"SIDE VIEW", ax:"Y-Z",bx:[0,1,0],by:[0,0,1],type:"o",note:"+X⊙外侧  →车头"},
  {key:"iso",  zh:"等轴测",en:"ISOMETRIC", ax:"3D", type:"p",note:"左键旋转 · 滚轮缩放"}
];
const VW=[];

function initViews(){
  const vp=document.getElementById("vp");
  VDEF.forEach((d)=>{
    const w=document.createElement("div");w.className="vw";w.dataset.k=d.key;
    /* M7（2026-09-20）：视图名单独包一层 .vnm。单视口模式下顶栏 #v4VpTitle 已显示
       同一个名字，视口内再写一遍是纯重复；四宫格时各口需要自标，故只收起名字、
       保留轴向刻度 [X-Z] 与语义提示（+Y⊗车头）以及 F/M 按钮。 */
    w.innerHTML='<div class="vwh"><span class="vnm"><b>'+d.zh+'</b>'+d.en+' <span class="vax">['+d.ax+']</span></span>'+
      '<span class="vi">'+d.note+'</span><span class="vb" title="适应">F</span><span class="vb" title="最大化">M</span></div>'+
      '<canvas></canvas>';
    vp.appendChild(w);
    const v=Object.assign({},d,{el:w,cv:w.querySelector("canvas"),w:10,h:10,dpr:1,
      s:0.5,cx:0,cy:0,az:-35*D2R,elv:24*D2R,dist:3200,tgt:[420,0,340],mx:false});
    v.ctx=v.cv.getContext("2d"); VW.push(v);
    const bts=w.querySelectorAll(".vb");
    bts[0].onclick=e=>{e.stopPropagation();v.sLocked=false;v.geoFitted=false;fitView(v);};   // M7：F=适应，交还自动取景
    bts[1].onclick=e=>{e.stopPropagation();toggleMax(v);};
    hookView(v);
    w.addEventListener("mouseenter",()=>{VW.forEach(q=>q.el.classList.remove("act"));w.classList.add("act");});
  });
  const ro=new ResizeObserver(()=>{VW.forEach(sizeView);});
  ro.observe(vp); VW.forEach(sizeView);
}

function sizeView(v){
  const r=v.cv.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1);
  const w=Math.max(10,Math.round(r.width)),h=Math.max(10,Math.round(r.height));
  if(v.w!==w||v.h!==h||v.dpr!==dpr){
    v.w=w;v.h=h;v.dpr=dpr;v.cv.width=w*dpr;v.cv.height=h*dpr;
    v.ctx.setTransform(dpr,0,0,dpr,0,0);
    /* M7（2026-09-20）：初次布局竞态修复 —— 改为"用户接管前一直自适应"。
       旧实现只在第一次 sizeView 时 fitView 并立刻 `inited=true`，而启动期画布会经历
       多次尺寸变化（四宫格 2×2 布局 → 单视口 .vp-single → 最终尺寸），首次往往拿到
       四分之一大的格子（实测 iso 格 613×310，而终态 1238×794），一锁死就再不自适应
       ⇒ 车只占视口 38%×27%、四宫格里还会裁出画面。现在：只要用户还没手动旋转/缩放/
       平移（v.sLocked），尺寸每变一次就重新取景；用户一接管即永久让位。
       手工适应入口（F 按钮 / 双击）会清掉 sLocked，交还给自动取景。 */
    if(!v.sLocked) fitView(v);
  }
}
function toggleMax(v){
  const vp=document.getElementById("vp"); const on=!v.mx;
  VW.forEach(q=>{q.mx=false;q.el.classList.remove("mx");});
  if(on){v.mx=true;v.el.classList.add("mx");vp.classList.add("max0");}else vp.classList.remove("max0");
  setTimeout(()=>VW.forEach(sizeView),0);
}
function camIso(v){
  const ce=cos(v.elv),se=sin(v.elv), dir=[ce*cos(v.az),ce*sin(v.az),se];
  v.eye=add(v.tgt,mul(dir,v.dist)); v.fw=nrm(sub(v.tgt,v.eye));
  v.rt=nrm(cross(v.fw,[0,0,1])); v.up=cross(v.rt,v.fw);
}
function P2(v,p){
  if(v.type==="o") return[v.w/2+(dot(p,v.bx)-v.cx)*v.s, v.h/2-(dot(p,v.by)-v.cy)*v.s];
  const q=sub(p,v.eye),z=dot(q,v.fw); if(z<80)return null;
  const f=v.dist/z; return[v.w/2+dot(q,v.rt)*f*v.s, v.h/2-dot(q,v.up)*f*v.s];
}
function fitPoints(){
  const pts=[]; if(!SIM.FR)return[[0,0,0],[900,-1400,760],[-900,1400,0]];
  const yF = S.wb/2, yR = -S.wb/2;
  const inst=[[SIM.FR,1,yF], [SIM.RR,1,yR]];
  if(S.show.mirror){inst.push([SIM.FL,-1,yF]); inst.push([SIM.RL,-1,yR]);}
  inst.forEach(q=>{
    const M=q[0],sx=q[1],yOff=q[2];
    M.n.forEach(n=>pts.push([n.p[0]*sx, n.p[1]+yOff, n.p[2]]));
  });
  pts.push([0,0,0]); return pts;
}
function fitView(v){
  if(v.w<20||v.h<20){v.s=0.5;return;}   // 防初次布局竞态 (2026-08-24)
  const pts=fitPoints();
  if((typeof CAR3D_GL!=="undefined" && CAR3D_GL.isActiveForView()) || (v.type==="p" && typeof S!=="undefined" && S && (S.vehicleType==="formula" || S.vehicleType==="formula_ev"))){
    const yF = S.wb/2, yR = -S.wb/2;
    const vt = typeof S!=="undefined" && S ? S.vehicleType : "formula";
    if(vt==="baja" || vt==="trophy_truck"){
      const wB = vt==="trophy_truck" ? 1050 : 690;
      pts.push([-wB, yF+450, 180], [wB, yF+450, 180], [-wB, yR-380, 1280], [wB, yR-380, 1280]);
    }else if(vt==="gt3" || vt==="gt3_sport" || vt==="drift_v8" || vt==="lmp_hybrid"){
      pts.push([-920, yF+810, 80], [920, yF+810, 80], [-920, yR-680, 1240], [920, yR-680, 1240]);
    }else if(v.type==="p"){
      pts.push([-670, yF+585, 120], [670, yF+585, 120], [-560, yR-430, 1020], [560, yR-430, 1020]);
    }else{
      pts.push([-670, yF+520, 120], [670, yF+520, 120], [-560, yR-360, 980], [560, yR-360, 980]);
    }
  }
  /* M7（2026-09-20）：自适应必须计入"硬点之外的绘制量"。
     fitPoints() 只给硬点节点，而实际画出的是轮胎圆（半径 R）、减振柱、鱼眼球、
     尺寸标注线——它们会画到硬点云之外约一个轮胎半径。旧实现只按硬点云取景，
     于是"贴合"时车实际被裁掉一圈（实测 1:2.0 时前后轮与尾翼全部出画）。
     这里在包围盒两侧各加一个轮胎半径的余量；同时对整体留 82% 的目标占比。 */
  /* 2026-11-20（N1）：旧式读 `S.tire.R`，但预设只有 `S.front.tire` / `S.rear.tire`
     —— `S.tire` 恒 undefined，于是**永远回落 260 mm**。gt3 胎半径 300（留白应 315）
     被少留 17% ⇒ 贴边时轮胎被裁。取前后轴轮胎半径的较大值。 */
  const _tireR = (() => {
    if (typeof S === 'undefined' || !S) return 0;
    const fr = (S.front && S.front.tire && S.front.tire.R) || 0;
    const rr = (S.rear && S.rear.tire && S.rear.tire.R) || 0;
    return Math.max(fr, rr);   // 预设只有分轴 tire，`S.tire` 从不存在
  })();
  const pad = _tireR > 0 ? _tireR * 1.05 : 260;
  const FILL = 0.82;
  if(v.type==="o"){
    let a0=1e9,a1=-1e9,b0=1e9,b1=-1e9;
    pts.forEach(p=>{const a=dot(p,v.bx),b=dot(p,v.by);
      if(a<a0)a0=a;if(a>a1)a1=a;if(b<b0)b0=b;if(b>b1)b1=b;});
    v.cx=(a0+a1)/2;v.cy=(b0+b1)/2;
    v.s=FILL*Math.min((v.w-30)/Math.max(1,(a1-a0)+2*pad),(v.h-34)/Math.max(1,(b1-b0)+2*pad));
  }else{
    let c=[0,0,0];pts.forEach(p=>c=add(c,p));c=mul(c,1/pts.length);
    let r=1;pts.forEach(p=>r=Math.max(r,dst(p,c)));
    v.tgt=c;v.dist=Math.max(2600,r*4.2);
    /* 等轴测：先用 s=1 试投影求屏幕包围盒，再按目标占比反解 s。
       透视投影对 s 是线性的，所以这一步是精确解而不是再估一次
       （旧实现 `s = min(w,h)/(r*2.2)` 用 3D 半径估，对"长而扁"车身严重失配：
       单视口只占 38%×27%，四宫格里又横向裁出画面）。 */
    camIso(v);
    let a0=1e9,a1=-1e9,b0=1e9,b1=-1e9,seen=0;
    pts.forEach(p=>{
      const q=sub(p,v.eye),z=dot(q,v.fw); if(z<80)return;
      const f=v.dist/z,x=dot(q,v.rt)*f,y=dot(q,v.up)*f; seen++;
      if(x<a0)a0=x;if(x>a1)a1=x;if(y<b0)b0=y;if(y>b1)b1=y;
    });
    if(seen>1&&a1>a0&&b1>b0){
      v.s=FILL*Math.min((v.w-30)/Math.max(1,(a1-a0)+2*pad),(v.h-40)/Math.max(1,(b1-b0)+2*pad));
    }else{
      v.s=Math.min(v.w,v.h)/(r*1.45);   // 兜底：点云退化时退回半径估算
    }
  }
}

/* ================================ 10. 渲染绘制与 HUD ================================ */
function dash(ctx,d){ctx.setLineDash(d||[]);}

function dimLine(ctx,A,B,txt,off,col){
  const dx=B[0]-A[0],dy=B[1]-A[1],L=Math.hypot(dx,dy);
  if(L<1)return;
  const nx=-dy/L,ny=dx/L;
  const a=[A[0]+nx*off,A[1]+ny*off],b=[B[0]+nx*off,B[1]+ny*off];
  ctx.strokeStyle=col||C.dim;ctx.lineWidth=1;dash(ctx,[]);
  ctx.beginPath();
  ctx.moveTo(A[0]+nx*(off>0?4:-4),A[1]+ny*(off>0?4:-4));ctx.lineTo(a[0]+nx*5,a[1]+ny*5);
  ctx.moveTo(B[0]+nx*(off>0?4:-4),B[1]+ny*(off>0?4:-4));ctx.lineTo(b[0]+nx*5,b[1]+ny*5);
  ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);
  const ux=dx/L,uy=dy/L,t=4.5;
  ctx.moveTo(a[0]-ux*t+nx*t,a[1]-uy*t+ny*t);ctx.lineTo(a[0]+ux*t-nx*t,a[1]+uy*t-ny*t);
  ctx.moveTo(b[0]-ux*t+nx*t,b[1]-uy*t+ny*t);ctx.lineTo(b[0]+ux*t-nx*t,b[1]+uy*t-ny*t);
  ctx.stroke();
  const mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2;
  ctx.font="8.5px ui-monospace,monospace";ctx.textAlign="center";ctx.textBaseline="middle";
  const w=ctx.measureText(txt).width+5;
  ctx.fillStyle=C.bg;ctx.fillRect(mx-w/2,my-6,w,11);
  ctx.fillStyle=C.dimT;ctx.fillText(txt,mx,my);
  ctx.textAlign="left";ctx.textBaseline="alphabetic";
}

function angArc(ctx,O,r,a0,a1,txt,col){
  if(!O||!(r>0))return;   // 防负半径竞态 (2026-08-24)
  ctx.strokeStyle=col||C.dim;ctx.lineWidth=1;dash(ctx,[3,2]);
  ctx.beginPath();ctx.arc(O[0],O[1],r,Math.min(a0,a1),Math.max(a0,a1));ctx.stroke();dash(ctx,[]);
  const am=(a0+a1)/2;
  ctx.font="8.5px ui-monospace,monospace";ctx.fillStyle=col||C.dimT;ctx.textAlign="left";
  ctx.fillText(txt,O[0]+cos(am)*(r+6),O[1]+sin(am)*(r+6));
}

function drawOverlay(v){
  if(v.key==="top")drawTrackOverlay(v);
  const ctx = v.ctx;
  const yF = S.wb/2, yR = -S.wb/2;

  /* ---- 1. 正视图：瞬心 IC / 侧倾中心 RC / KPI / Camber / 主销偏移距 ---- */
  if(v.key === "front"){
    const isF = S.axis === 'front';
    const m = isF ? SIM.mFR : SIM.mRR;
    const mL = isF ? SIM.mFL : SIM.mRL;
    const state = S[S.axis];
    const yOff = isF ? yF : yR;
    if(!m) return;

    if(S.show.ic && m.ic){
      const cpS = P2(v, [m.cp[0], yOff, m.cp[2]]);
      const icS = P2(v, [m.ic[0], yOff, m.ic[1]]);
      const lp = axisAtY(state.hp.LCA_F, state.hp.LCA_R, m.wc[1]);
      const up = axisAtY(state.hp.UCA_F, state.hp.UCA_R, m.wc[1]);
      const l1 = P2(v, [lp[0], yOff, lp[2]]), l2 = P2(v, [m.lbj[0], yOff, m.lbj[2]]);
      const u1 = P2(v, [up[0], yOff, up[2]]), u2 = P2(v, [m.ubj[0], yOff, m.ubj[2]]);
      
      dash(ctx, [6,3]); ctx.lineWidth = 1; ctx.strokeStyle = C.ic;
      ctx.beginPath();
      ctx.moveTo(l1[0], l1[1]); ctx.lineTo(icS[0], icS[1]);
      ctx.moveTo(u1[0], u1[1]); ctx.lineTo(icS[0], icS[1]);
      ctx.moveTo(cpS[0], cpS[1]); ctx.lineTo(icS[0], icS[1]);
      ctx.stroke(); dash(ctx, []);

      ctx.strokeStyle = C.ic; ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(icS[0]-7, icS[1]); ctx.lineTo(icS[0]+7, icS[1]);
      ctx.moveTo(icS[0], icS[1]-7); ctx.lineTo(icS[0], icS[1]+7);   /* F-42（2026-08-30）：竖线端点应为 (x,y+7)，旧实现写成斜线 */
      ctx.stroke();
      ctx.fillStyle = C.ic; ctx.font = "8.5px ui-monospace,monospace";
      ctx.fillText("IC 瞬心", icS[0]+9, icS[1]-4);

      // RC 侧倾中心
      const rc = SIM.rc2 ? SIM.rc2 : (m.rcH!==null ? [0, m.rcH] : null);
      if(rc){
        const rS = P2(v, [rc[0], yOff, rc[1]]);
        if(mL && mL.ic){
          const cl = P2(v, [-mL.cp[0], yOff, mL.cp[2]]);
          dash(ctx, [6,3]); ctx.strokeStyle = C.ic;
          ctx.beginPath(); ctx.moveTo(cl[0], cl[1]); ctx.lineTo(rS[0], rS[1]); ctx.stroke(); dash(ctx, []);
        }
        ctx.strokeStyle = C.rc; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(rS[0], rS[1], 4.5, 0, 6.2832); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(rS[0]-9, rS[1]); ctx.lineTo(rS[0]+9, rS[1]);
        ctx.moveTo(rS[0], rS[1]-9); ctx.lineTo(rS[0], rS[1]+9); ctx.stroke();
        ctx.fillStyle = C.rc; ctx.fillText("RC 侧倾中心 "+fmt(rc[1],1)+"mm", rS[0]+11, rS[1]-4);

        // RC 动态迁移包络（沿扫掠行程 rcH 轨迹区间）
        const sw = isF ? SIM.swF : SIM.swR;
        if(sw && Array.isArray(sw.rows) && sw.rows.length > 1){
          let rcMin = Infinity, rcMax = -Infinity;
          for(const row of sw.rows){
            if(row && Number.isFinite(row.rcH)){
              if(row.rcH < rcMin) rcMin = row.rcH;
              if(row.rcH > rcMax) rcMax = row.rcH;
            }
          }
          if(Number.isFinite(rcMin) && rcMax - rcMin > 0.5){
            const pLo = P2(v, [rc[0], yOff, rcMin]), pHi = P2(v, [rc[0], yOff, rcMax]);
            dash(ctx, [3,3]); ctx.strokeStyle = C.rc; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.moveTo(pLo[0], pLo[1]); ctx.lineTo(pHi[0], pHi[1]);
            ctx.moveTo(pLo[0]-4, pLo[1]); ctx.lineTo(pLo[0]+4, pLo[1]);
            ctx.moveTo(pHi[0]-4, pHi[1]); ctx.lineTo(pHi[0]+4, pHi[1]);
            ctx.stroke(); dash(ctx, []);
          }
        }
      }
    }

    if(S.show.dim){
      const O = P2(v, [0, yOff, m.cp[2]]), Cp = P2(v, [m.cp[0], yOff, m.cp[2]]);
      dimLine(ctx, O, Cp, "轮距半宽 "+fmt(m.cp[0],1), 34, C.dim);
      const K = P2(v, [m.kg[0], yOff, m.kg[2]]);
      dimLine(ctx, K, Cp, "主销偏移距 "+fmt(m.scrub,1), -30, C.kpg);
      
      const Mcur = isF ? SIM.FR : SIM.RR;
      const W0 = P2(v, [m.wc[0], yOff, Mcur.n[Mcur.idx.WC].p0[2]]), W1 = P2(v, [m.wc[0], yOff, m.wc[2]]);
      if(abs(m.tr) > 0.5) dimLine(ctx, W0, W1, "轮跳 "+sfmt(m.tr,1), 46, C.path);

      // KPI 主销内倾角
      const kb = P2(v, [m.lbj[0], yOff, m.lbj[2]]), kt = P2(v, [m.ubj[0], yOff, m.ubj[2]]);
      const a0 = atan2(kt[1]-kb[1], kt[0]-kb[0]);
      angArc(ctx, kb, 52, -PI/2, a0, "KPI "+fmt(m.kpi,2)+"°", C.kp);

      // Camber 外倾角
      const wcS = P2(v, [m.wc[0], yOff, m.wc[2]]);
      const up = [-m.ax[2], m.ax[0]];
      const a1 = atan2(-up[1], up[0]);
      angArc(ctx, wcS, state.tire.R * v.s * 0.72, -PI/2, a1, "γ "+fmt(m.cam,2)+"°", C.knu);
    }
  }

  /* ---- 2. 侧视图：后倾角 Caster / 拖距 Trail / 侧视瞬心 SVIC & Anti-Dive ---- */
  if(v.key === "side" && S.show.dim){
    const isF = S.axis === 'front';
    const m = isF ? SIM.mFR : SIM.mRR;
    const yOff = isF ? yF : yR;
    if(!m) return;

    const kb = P2(v, [0, m.lbj[1]+yOff, m.lbj[2]]), kt = P2(v, [0, m.ubj[1]+yOff, m.ubj[2]]);
    const a0 = atan2(kt[1]-kb[1], kt[0]-kb[0]);
    angArc(ctx, kb, 55, -PI/2, a0, "后倾 "+fmt(m.cast,2)+"°", C.kp);
    const K = P2(v, [0, m.kg[1]+yOff, m.kg[2]]), Cp = P2(v, [0, m.cp[1]+yOff, m.cp[2]]);
    dimLine(ctx, Cp, K, "拖距 "+fmt(m.trail,1), -26, C.kpg);

    if(m.svic){
      const A = P2(v, [0, m.cp[1]+yOff, m.cp[2]]), B = P2(v, [0, m.svic[0]+yOff, m.svic[1]]);
      dash(ctx, [6,3]); ctx.strokeStyle = C.ic; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke(); dash(ctx, []);
      ctx.fillStyle = C.ic; ctx.font = "8.5px ui-monospace,monospace";
      ctx.fillText("→侧视瞬心 抗俯仰 "+(m.anti===null?"--":fmt(m.anti,0)+"%"), A[0]+14, A[1]-8);
    }
  }

  /* ---- 3. 俯视图：车轮中心基准线 / 角度扇形弧 / Toe-In & Toe-Out 辅助线 / 转向中心 ---- */
  if(v.key === "top"){
    const drawSteerGuide = (mm, sx, yAxisOff, labelPrefix, state) => {
      if(!mm) return;
      const wc = [mm.wc[0]*sx, mm.wc[1]+yAxisOff, mm.wc[2]];
      const fWheel = nrm([-mm.ax[1]*sx, mm.ax[0], 0]);
      
      const extL = 580;
      const A_wheel = P2(v, sub(wc, mul(fWheel, extL)));
      const B_wheel = P2(v, add(wc, mul(fWheel, extL)));
      dash(ctx, [7,4]); ctx.strokeStyle = C.knu; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(A_wheel[0], A_wheel[1]); ctx.lineTo(B_wheel[0], B_wheel[1]); ctx.stroke();

      const A_axis = P2(v, [wc[0], wc[1]-extL, wc[2]]);
      const B_axis = P2(v, [wc[0], wc[1]+extL, wc[2]]);
      dash(ctx, [4,4]); ctx.strokeStyle = C.axis; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(A_axis[0], A_axis[1]); ctx.lineTo(B_axis[0], B_axis[1]); ctx.stroke();
      dash(ctx, []);

      const O = P2(v, wc);
      const aa = atan2(B_axis[1]-O[1], B_axis[0]-O[0]);
      const bb = atan2(B_wheel[1]-O[1], B_wheel[0]-O[0]);
      const currentToe = sx > 0 ? -mm.toe : mm.toe;
      const toeState = abs(mm.toe) < 0.005 ? "PARALLEL" : (mm.toe > 0 ? "TOE-IN" : "TOE-OUT");
      const lbl = labelPrefix + " " + sfmt(currentToe, 2) + "° (" + toeState + ")";
      angArc(ctx, O, state.tire.R * v.s * 0.95, aa, bb, lbl, C.knu);
    };

    drawSteerGuide(SIM.mFR, 1, yF, "前右 FR", S.front);
    if(S.show.mirror) drawSteerGuide(SIM.mFL, -1, yF, "前左 FL", S.front);

    drawSteerGuide(SIM.mRR, 1, yR, "后右 RR", S.rear);
    if(S.show.mirror) drawSteerGuide(SIM.mRL, -1, yR, "后左 RL", S.rear);

    if(S.show.dim && SIM.mFL && abs(S.rack) > 2){
      const ak = ackermann('front');
      if(ak && ak.icr){
        const P = P2(v, [ak.icr[0], ak.icr[1]+yF, 0]);
        if(P && P[0] > -4000 && P[0] < 8000){
          ctx.strokeStyle = C.ic; ctx.lineWidth = 1; dash(ctx, [4,3]);
          const a = P2(v, [SIM.mFR.cp[0], SIM.mFR.cp[1]+yF, 0]);
          const b = P2(v, [-SIM.mFL.cp[0], SIM.mFL.cp[1]+yF, 0]);
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(P[0], P[1]);
          ctx.moveTo(b[0], b[1]); ctx.lineTo(P[0], P[1]); ctx.stroke(); dash(ctx, []);
          ctx.strokeStyle = C.ic; ctx.beginPath();
          ctx.moveTo(P[0]-6, P[1]); ctx.lineTo(P[0]+6, P[1]);
          ctx.moveTo(P[0], P[1]-6); ctx.lineTo(P[0]+6, P[1]);
          ctx.stroke();
          ctx.fillStyle = C.ic; ctx.fillText("转向中心 ICR", P[0]+8, P[1]-4);
        }
      }
    }
  }
}

function drawAll(){
  const sc=buildScene(); PICK.length=0;
  VW.forEach(v=>{
    if(document.getElementById("vp").classList.contains("max0")&&!v.mx)return;
    /* M7（2026-09-20）：几何就绪后补一次取景。首个 sizeView 往往早于机构求解——
       那时 fitPoints() 只有 fallback 点云（`if(!SIM.FR)return[[0,0,0],…]`），按它取景
       会把真实车辆画到视口外。这里等 SIM.FR 出现且拿到真实尺寸后再定一次；
       同样受 sLocked 保护，用户手动调过视角就不再打扰。 */
    if(!v.sLocked && SIM.FR && v.w>=20 && v.h>=20 && !v.geoFitted){ fitView(v); v.geoFitted=true; }
    drawView(v,sc);
  });
}
function drawView(v,sc){
  const ctx=v.ctx; if(v.type==="p") camIso(v);
  ctx.save(); ctx.fillStyle=C.bg; ctx.fillRect(0,0,v.w,v.h);
  ctx.lineJoin="round";ctx.lineCap="butt";

  if(v.key==="iso" && typeof CAR3D_GL!=="undefined" && CAR3D_GL.isActiveForView() && CAR3D_GL.renderIso(v)){
    const isXray = CAR3D_GL.CFG && CAR3D_GL.CFG.shellMode==="xray";
    if(S.show.node){
      for(let i=0;i<sc.length;i++){
        const o=sc[i]; if(o.k!=="n")continue;
        const sel=(UI.hover===o.id || UI.selHP===o.id) && S.axis===o.axis;
        if(!isXray && !sel)continue;
        const A=P2(v,o.p);if(!A)continue;
        dash(ctx,[]);
        ctx.fillStyle=C.bg;ctx.strokeStyle=sel?C.nodeSel:(o.fix?C.nodeFix:C.node);ctx.lineWidth=sel?1.8:1.2;
        if(o.fix){ctx.beginPath();ctx.rect(A[0]-3.5,A[1]-3.5,7,7);ctx.fill();ctx.stroke();}
        else{ctx.beginPath();ctx.arc(A[0],A[1],3.5,0,6.2832);ctx.fill();ctx.stroke();}
        if(S.show.label&&sel){
          ctx.fillStyle=C.nodeSel;ctx.font="8.5px ui-monospace,monospace";
          ctx.fillText(o.id,A[0]+6,A[1]-5);
        }
      }
    }
    dash(ctx,[]);
    drawHUD(v);
    ctx.restore();
    return;
  }

  drawGrid(v);

  if(v.type==="o" && typeof CAR3D_GL!=="undefined" && CAR3D_GL.isActiveForView() && CAR3D_GL.renderOrtho(v)){
    for(let i=0;i<sc.length;i++){
      const o=sc[i];
      if(o.k==="l" && o.d){
        const A=P2(v,o.a),B=P2(v,o.b);if(!A||!B)continue;
        ctx.beginPath();dash(ctx,o.d);ctx.strokeStyle=o.c;ctx.lineWidth=o.w;
        if(o.al!==undefined)ctx.globalAlpha=o.al;
        ctx.moveTo(A[0],A[1]);ctx.lineTo(B[0],B[1]);ctx.stroke();ctx.globalAlpha=1;
      }else if(o.k==="n"){
        const A=P2(v,o.p);if(!A)continue;
        PICK.push({x:A[0],y:A[1],id:o.id,v:v,p:o.p,sx:o.sx||1,axis:o.axis});
        const sel=(UI.hover===o.id || UI.selHP===o.id) && S.axis===o.axis;
        dash(ctx,[]);
        ctx.fillStyle=C.bg;ctx.strokeStyle=sel?C.nodeSel:(o.fix?C.nodeFix:C.node);ctx.lineWidth=sel?1.8:1.3;
        if(o.fix){ctx.beginPath();ctx.rect(A[0]-3.5,A[1]-3.5,7,7);ctx.fill();ctx.stroke();}
        else{ctx.beginPath();ctx.arc(A[0],A[1],3.5,0,6.2832);ctx.fill();ctx.stroke();}
        if(S.show.label&&sel){
          ctx.fillStyle=C.nodeSel;ctx.font="8.5px ui-monospace,monospace";
          ctx.fillText(o.id,A[0]+6,A[1]-5);
        }
      }
    }
    dash(ctx,[]);
    drawOverlay(v);
    drawHUD(v);
    ctx.restore();
    return;
  }

  for(let i=0;i<sc.length;i++){
    const o=sc[i];
    if(o.k==="l"){
      const A=P2(v,o.a),B=P2(v,o.b);if(!A||!B)continue;
      ctx.beginPath();dash(ctx,o.d);ctx.strokeStyle=o.c;ctx.lineWidth=o.w;
      if(o.al!==undefined)ctx.globalAlpha=o.al;
      ctx.moveTo(A[0],A[1]);ctx.lineTo(B[0],B[1]);ctx.stroke();ctx.globalAlpha=1;
    }else if(o.k==="p"){
      ctx.beginPath();dash(ctx,o.d);let st=false;
      for(let j=0;j<o.pts.length;j++){const Q=P2(v,o.pts[j]);
        if(!Q){st=false;continue;}
        if(!st){ctx.moveTo(Q[0],Q[1]);st=true;}else ctx.lineTo(Q[0],Q[1]);}
      if(o.f){ctx.fillStyle=o.f;ctx.fill();}
      ctx.strokeStyle=o.c;ctx.lineWidth=o.w;ctx.stroke();
    }else if(o.k==="n"){
      const A=P2(v,o.p);if(!A)continue;
      PICK.push({x:A[0],y:A[1],id:o.id,v:v,p:o.p,sx:o.sx||1,axis:o.axis});
      const sel=(UI.hover===o.id || UI.selHP===o.id) && S.axis===o.axis;
      dash(ctx,[]);
      ctx.fillStyle=C.bg;ctx.strokeStyle=sel?C.nodeSel:(o.fix?C.nodeFix:C.node);ctx.lineWidth=sel?1.8:1.3;
      if(o.fix){ctx.beginPath();ctx.rect(A[0]-3.5,A[1]-3.5,7,7);ctx.fill();ctx.stroke();}
      else{ctx.beginPath();ctx.arc(A[0],A[1],3.5,0,6.2832);ctx.fill();ctx.stroke();}
      if(S.show.label&&sel){
        ctx.fillStyle=C.nodeSel;ctx.font="8.5px ui-monospace,monospace";
        ctx.fillText(o.id,A[0]+6,A[1]-5);
      }
    }
  }
  dash(ctx,[]); 
  drawOverlay(v);
  drawHUD(v); 
  ctx.restore();
}

function drawGrid(v){
  const ctx=v.ctx; if(v.type==="p")return;
  const step=100,maj=500;
  const a0=v.cx-v.w/2/v.s,a1=v.cx+v.w/2/v.s,b0=v.cy-v.h/2/v.s,b1=v.cy+v.h/2/v.s;
  if((a1-a0)/step>280)return;
  ctx.lineWidth=1;dash(ctx,[]);
  for(let a=Math.ceil(a0/step)*step;a<=a1;a+=step){
    const x=Math.round(v.w/2+(a-v.cx)*v.s)+.5;
    ctx.beginPath();ctx.strokeStyle=(a%maj===0)?C.grid2:C.grid;
    ctx.moveTo(x,0);ctx.lineTo(x,v.h);ctx.stroke();
  }
  for(let b=Math.ceil(b0/step)*step;b<=b1;b+=step){
    const y=Math.round(v.h/2-(b-v.cy)*v.s)+.5;
    ctx.beginPath();ctx.strokeStyle=(b%maj===0)?C.grid2:C.grid;
    ctx.moveTo(0,y);ctx.lineTo(v.w,y);ctx.stroke();
  }
}

function drawHUD(v){
  const ctx=v.ctx;
  if(S.show.axis){
    const ox=48,oy=v.h-28,L0=24;
    const A=[["X",[1,0,0],"#d2543f"],["Y",[0,1,0],"#54a06a"],["Z",[0,0,1],"#2fa9d6"]];
    ctx.font="8.5px ui-monospace,monospace";
    A.forEach(a=>{
      let dx,dy;
      if(v.type==="o"){dx=dot(a[1],v.bx);dy=-dot(a[1],v.by);}
      else{const q=a[1];dx=dot(q,v.rt);dy=-dot(q,v.up);}
      ctx.strokeStyle=a[2];ctx.lineWidth=1.3;ctx.beginPath();
      ctx.moveTo(ox,oy);ctx.lineTo(ox+dx*L0,oy+dy*L0);ctx.stroke();
      ctx.fillStyle=a[2];ctx.fillText(a[0],ox+dx*L0*1.3-2,oy+dy*L0*1.3+3);
    });
  }
  ctx.fillStyle=C.txt3;ctx.font="8.5px ui-monospace,monospace";
  ctx.fillText("1:"+fmt(1/v.s,1),8,14);
}

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ VDEF, VW, initViews, sizeView, toggleMax, camIso, P2, fitPoints, fitView, dash, dimLine, angArc, drawOverlay, drawAll, drawView, drawGrid, drawHUD });
