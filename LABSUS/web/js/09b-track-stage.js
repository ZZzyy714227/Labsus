"use strict";
/* ================================================================
   S3-1 Track Stage (2026-08-24 standalone): setup -> engine sim ->
   80% fullscreen stage with follow cams + live friction circles
   ================================================================ */
const STAGE={
  open:false, res:null, req:null, i:0, speed:1.0, playing:false,
  cam:"behind", trace:null, v:null, tMax:1, raf:0, last:0, built:false, loop:true
};
const STAGE_CAMS=[
  ["behind","尾部跟随"],["front","前部跟随"],["threeq","斜45deg跟随"],
  ["top","顶视跟随"],["trackside","固定机位(起点)"]
];
const STAGE_CAM_OFF={
  behind:[0,-13.5,4.4], front:[0,13.5,3.6], threeq:[8.5,-10.5,4.8],
  top:[0.01,-0.02,55.0], trackside:null
};

function _stageOpenSetup(){
  _stageBuild();
  document.getElementById("stageSetup").style.display="block";
  document.getElementById("stageWrap").style.display="none";
  drawStageSetupPreview();
}
function _stageCloseSetup(){
  document.getElementById("stageSetup").style.display="none";
}
function _stageBuild(){
  if(STAGE.built)return; STAGE.built=true;
  const body=document.body;
  const w=document.createElement("div");w.id="stageWrap";
  w.innerHTML=
    '<div id="stageTop">'+
      '<b class="st-bt">LABSUS - 赛道瞬态舞台</b><span class="st-st" id="stStatus">--</span>'+
      '<span class="sp"></span><span class="st-cams" id="stCams"></span>'+
      '<button class="st-btn" id="stPlay">PAUSE</button>'+
      '<select class="st-sel" id="stRate"><option value="0.5">0.5x</option><option value="1" selected>1.0x</option><option value="2">2.0x</option></select>'+
      '<input id="stScrub" type="range" min="0" max="1000" value="0">'+
      '<button class="st-btn danger" id="stExit">X 退出</button>'+
    '</div>'+
    '<div id="stageBody">'+
      '<div id="stageCanvasBox"><canvas id="stageCanvas"></canvas></div>'+
      '<div id="stageSide">'+
        '<div class="ss-t">四轮摩擦圆 TIRE FRICTION CIRCLES</div>'+
        '<div id="fcGrid"></div>'+
        '<div class="ss-t">关键物理 LIVE TELEMETRY</div>'+
        '<div id="telGrid" class="telg"></div>'+
      '</div>'+
    '</div>';
  body.appendChild(w);
  const st=document.createElement("div");st.id="stageSetup";
  st.innerHTML=
    '<div id="ssHead"><b>赛道仿真 - 初始属性设置</b><button class="st-btn danger" id="ssCancel">取消</button></div>'+
    '<div id="ssBody">'+
      '<div class="ss-col">'+
        '<div class="ss-t">赛道图 TRACK</div>'+
        '<div class="selrow"><label>预设</label><select id="ssPreset"></select></div>'+
        '<canvas id="ssPreview" width="320" height="200"></canvas>'+
        '<div class="selrow"><button class="st-btn" id="ssImport">导入 JSON/CSV 路点</button></div>'+
        '<div class="selrow"><label>模拟时长 s</label><input id="ssTime" type="number" value="25" step="1" min="5" max="120"></div>'+
      '</div>'+
      '<div class="ss-col">'+
        '<div class="ss-t">车辆与动力 VEHICLE and POWERTRAIN</div>'+
        '<div class="telg">'+
          '<label>初速 m/s</label><input id="ssV0" type="number" value="6" step="0.5" min="2" max="30">'+
          '<label>预瞄增益</label><input id="ssLook" type="number" value="0.9" step="0.05" min="0.4" max="1.5">'+
          '<label>峰值扭矩 Nm</label><input id="ssTq" type="number" value="250" step="10" min="40" max="800">'+
          '<label>峰值功率 kW</label><input id="ssPw" type="number" value="80" step="5" min="20" max="400">'+
          '<label>前轴制动 %</label><input id="ssBrk" type="number" value="60" step="5" min="0" max="100">'+
        '</div>'+
        '<div class="ss-t">气动 AERO</div>'+
        '<div class="telg">'+
          '<label>前下压 k</label><input id="ssAkf" type="number" value="0.55" step="0.05" min="0" max="4">'+
          '<label>后下压 k</label><input id="ssAkr" type="number" value="0.45" step="0.05" min="0" max="4">'+
          '<label>阻力 k</label><input id="ssAkd" type="number" value="0.35" step="0.05" min="0" max="4">'+
        '</div>'+
        '<div class="ss-t">轮胎 TIRE (MF)</div>'+
        '<div class="telg">'+
          '<label>Fy0 N</label><input id="ssFy0" type="number" value="5250" step="500" min="2000" max="20000">'+
          '<label>FzNom N</label><input id="ssFzN" type="number" value="3500" step="100" min="1000" max="8000">'+
          '<label>松弛长度 m</label><input id="ssLs" type="number" value="0.35" step="0.05" min="0.05" max="1">'+
          '<label>外倾系数 /rad</label><input id="ssCg" type="number" value="6.0" step="0.5" min="0" max="12">'+
        '</div>'+
        '<button class="st-btn go" id="ssGo">开始赛道仿真</button>'+
        '<label style="margin-left:14px;color:#cbd5e1;cursor:pointer"><input type="checkbox" id="ssUseEng"> 使用引擎 (/api/v3)</label>'+
        '<div class="ss-st" id="ssStatus">选择预设或导入路点 - 设置参数 - 开始仿真</div>'+
      '</div>'+
    '</div>';
  body.appendChild(st);
  STAGE.v={cv:document.getElementById("stageCanvas"),w:10,h:10,dpr:1,ctx:null,
    eye:[0,0,40],tgt:[0,0,0],fw:[1,0,0],rt:[0,1,0],up:[0,0,1],dist:40,s:1};
  const cams=document.getElementById("stCams");
  STAGE_CAMS.forEach((a)=>{
    const b=document.createElement("button");b.className="st-btn cam"+(a[0]==="behind"?" on":"");
    b.textContent=a[1];b.dataset.cam=a[0];
    b.onclick=()=>{STAGE.cam=a[0];cams.querySelectorAll(".st-btn").forEach(q=>q.classList.toggle("on",q.dataset.cam===a[0]));};
    cams.appendChild(b);
  });
  const fg=document.getElementById("fcGrid");
  ["FL","FR","RL","RR"].forEach(wv=>{
    const cell=document.createElement("div");cell.className="fc-cell";
    cell.innerHTML="<div class='fc-t'>"+wv+"</div><canvas class='fc-c' width='130' height='130'></canvas>";
    fg.appendChild(cell);
  });
  const tg=document.getElementById("telGrid");
  [["telV","车速 v","m/s"],["telAx","纵向 ax","m/s2"],["telAy","侧向 ay","g"],
   ["telYaw","横摆 yaw","rad/s"],["telRoll","侧倾 roll","deg"],["telPitch","俯仰 pitch","deg"],
   ["telDelta","转向 delta","deg"],["telMuMax","mu 利用率",""],["telThr","油门",""],
   ["telBrk","制动",""],["telSlipMax","松弛滑移 max","deg"],["telDist","时间","s"]].forEach(d=>{
    const g=document.createElement("div");g.className="telg-item";
    g.innerHTML="<span>"+d[1]+" <u>"+d[2]+"</u></span><b id='"+d[0]+"'>--</b>";
    tg.appendChild(g);
  });
  document.getElementById("stExit").onclick=()=>{STAGE.open=false;document.getElementById("stageWrap").style.display="none";_stageCloseSetup();};
  document.getElementById("stPlay").onclick=()=>{STAGE.playing=!STAGE.playing;document.getElementById("stPlay").textContent=STAGE.playing?"PAUSE":"PLAY";};
  document.getElementById("stRate").onchange=e=>{STAGE.speed=parseFloat(e.target.value);};
  document.getElementById("stScrub").oninput=e=>{if(STAGE.res){STAGE.playing=false;STAGE.i=Math.round(parseFloat(e.target.value)/1000*(STAGE.trace.length-1));}};
  document.getElementById("ssCancel").onclick=_stageCloseSetup;
  const pr=document.getElementById("ssPreset");
  Object.keys(TRACK_PRESETS).forEach(k=>{const o=document.createElement("option");o.value=k;o.textContent=TRACK_PRESETS[k].zh;pr.appendChild(o);});
  pr.onchange=()=>drawStageSetupPreview();
  document.getElementById("ssGo").onclick=trackStageRun;
  STAGE.v.ctx=STAGE.v.cv.getContext("2d");
}

function drawStageSetupPreview(){
  const cv=document.getElementById("ssPreview");if(!cv)return;
  const ctx=cv.getContext("2d");const w=cv.width,h=cv.height;
  ctx.clearRect(0,0,w,h);ctx.fillStyle="#0d1016";ctx.fillRect(0,0,w,h);
  const key=document.getElementById("ssPreset").value;
  const P=TRACK_PRESETS[key]||{};const pts=P.pts||[];
  if(!pts.length)return;
  let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  pts.forEach(p=>{x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]);});
  const sc=Math.min((w-34)/Math.max(1,x1-x0),(h-34)/Math.max(1,y1-y0));
  const cx=(x0+x1)/2,cy=(y0+y1)/2;
  ctx.strokeStyle="#4697E6";ctx.beginPath();
  pts.forEach((p,k)=>{const X=w/2+(p[0]-cx)*sc,Y=h/2-(p[1]-cy)*sc;k?ctx.lineTo(X,Y):ctx.moveTo(X,Y);});
  if(P.closed)ctx.closePath();
  ctx.stroke();
  ctx.fillStyle="#9AA4B5";ctx.font="9px monospace";
  ctx.fillText(pts.length+" pts  v="+(P.v||"-")+"m/s",8,12);
}
function trackStageRun(){
  _stageBuild();
  const st=document.getElementById("ssStatus");
  const wantEng=document.getElementById("ssUseEng")&&document.getElementById("ssUseEng").checked;
  if(!ENG.ok){
    if(wantEng){st.textContent="引擎未连接 → 请先连接，或取消「使用引擎」改走内置 JS 物理 (TPHYS)";return;}
    st.textContent="引擎未连接 → 内置 JS 物理 (TPHYS) 仿真中…";
  }else{
    st.textContent=wantEng?"仿真中...(引擎 /api/v3/chassis/simulate_track)"
      :"仿真中...(内置 JS 物理 TPHYS：MF 松弛/复合滑移 + 动力/气动包络)";
  }
  const base=chassisPayload();
  const lut=sw=>({travel:sw.rows.map(r=>r.tr),toe:sw.rows.map(r=>r.toe),cam:sw.rows.map(r=>r.cam)});
  const key=document.getElementById("ssPreset").value;
  const PP=TRACK_PRESETS[key]||TRACK_PRESETS.skidpad;
  const pts=PP.pts.map(p=>({x:p[0],y:p[1],target_speed:(p[2]!==undefined?p[2]:PP.v)}));
  const body={vehicle:base.vehicle,
    kc_luts:{front:lut(SIM.swF),rear:lut(SIM.swR)},
    track:pts, dt:0.01,
    sim_time:parseFloat(document.getElementById("ssTime").value)||25,
    lookahead_gain:parseFloat(document.getElementById("ssLook").value)||0.9,
    start_speed:parseFloat(document.getElementById("ssV0").value)||6.0,
    powertrain:{T_max:parseFloat(document.getElementById("ssTq").value)||250,
      P_kw:parseFloat(document.getElementById("ssPw").value)||80,
      brake_split_f:(parseFloat(document.getElementById("ssBrk").value)||60)/100},
    aero:{k_down_f:parseFloat(document.getElementById("ssAkf").value)||0.55,
      k_down_r:parseFloat(document.getElementById("ssAkr").value)||0.45,
      k_drag:parseFloat(document.getElementById("ssAkd").value)||0.35},
    tire:{Fy0:parseFloat(document.getElementById("ssFy0").value)||5250,
      FzNom:parseFloat(document.getElementById("ssFzN").value)||3500,
      Ls:parseFloat(document.getElementById("ssLs").value)||0.35, LS:0.10,
      /* M8：载荷敏感性参考载荷＝整车静轮载均值，与前端 11-stages 瞬态层同一个数。
         不发则引擎沿用 FzNom ⇒ 两端 LS 口径分叉（JS 用静载、PY 用 FzNom）。 */
      FzRef:Math.max(1,(S.mTotal||1000)*9.81/4),
      Cg:parseFloat(document.getElementById("ssCg").value)||6.0}};

  /* ★ 2026-11-20 · 性能档位下发（同上）：档位优先于滑杆，保证赛道页与其它舞台同源。 */
  try {
    if (typeof PERF !== 'undefined' && PERF && typeof PERF.tireParams === 'function') {
      var _tp2 = PERF.tireParams(PERF.PERF_TIERS.tire);
      Object.assign(body.tire, {
        Fy0: _tp2.Fy0, FzNom: _tp2.FzNom, By: _tp2.By, Cy: _tp2.Cy, Ey: _tp2.Ey,
        LS: _tp2.LS, Cg: _tp2.Cg, Ls: _tp2.Ls
      });
      var _pl2 = PERF.powerPayload();
      body.powertrain.T_max = _pl2.T_max;
      body.powertrain.P_kw = _pl2.P_kw;
    }
  } catch (e) { console.warn('perf tier payload merge failed (2):', e); }
  /* G31-P10-4：动力工坊定制规格下发——仅当生效 spec 与 legacy-equivalent
     物理不等价时才叠加嵌套字段（PowertrainSpec 继承 PowertrainParams，
     标量键共存；缺省不发 → payload 与旧行为逐字节一致，对拍锚不变）。
     前端专有字段（fricA/fricB/fricC/throttleTau/slipRefRadS/diff/centerDiff）
     由 Python 端 PowertrainSpec extra=ignore 吸收。 */
  if(typeof POWERTRAIN!=="undefined" && POWERTRAIN.spec && !POWERTRAIN.isLegacyEquivalent()){
    const ptSpec=JSON.parse(JSON.stringify(POWERTRAIN.spec));
    body.powertrain.architecture=ptSpec.architecture;
    body.powertrain.drive=ptSpec.drive;
    body.powertrain.splitFront=ptSpec.splitFront;
    if(ptSpec.ice)body.powertrain.ice=ptSpec.ice;
    if(ptSpec.motorF)body.powertrain.motorF=ptSpec.motorF;
    if(ptSpec.motorR)body.powertrain.motorR=ptSpec.motorR;
    if(ptSpec.gearbox)body.powertrain.gearbox=ptSpec.gearbox;
    if(ptSpec.battery)body.powertrain.battery=ptSpec.battery;
  }
  /* 轮胎实测标定优先（讲义 EP08 数据链）：辨识成功后覆写舞台胎参数 */
  if(SIM.tireCalib){const tc=SIM.tireCalib;
    Object.assign(body.tire,{Fy0:tc.Fy0,FzNom:tc.FzNom,LS:tc.LS,By:tc.By,Cy:tc.Cy});
    if(isFinite(SIM.tireCalibEy))body.tire.Ey=SIM.tireCalibEy;}
  const useEng=document.getElementById("ssUseEng")&&document.getElementById("ssUseEng").checked&&ENG.ok;
  const finishStage=function(res){
    if(res.status!=="VALID"){document.getElementById("ssStatus").textContent="仿真失败："+res.status;return;}
    STAGE.res=res;STAGE.trace=res.trace;STAGE.req=body;
    STAGE.tMax=res.t[res.t.length-1]||1;
    STAGE.open=true;STAGE.i=0;STAGE.playing=true;STAGE.scene=null;STAGE.mf=0;
    document.getElementById("stageSetup").style.display="none";
    document.getElementById("stageWrap").style.display="block";
    _stageSize();_stageOpen();STAGE.last=performance.now();requestAnimationFrame(stageTick);
    const sm=res.summary;
    document.getElementById("stStatus").textContent=
      (res.builtin?"[内置JS] ":"")+sm.path_length_m+"m - v_max "+sm.v_max+"m/s - max "+sm.max_ay_g+"g - "+(res.ms|0)+"ms"+(res.finished?" (完赛)":"")+
      (trackFlagsNote(res)?" ⚠ "+trackFlagsNote(res):"");
  };
  if(useEng){
    const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),120000);
    fetch(ENG.url+"/api/v3/chassis/simulate_track",
      {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:ctl.signal})
    .then(r=>{clearTimeout(to);if(!r.ok)throw new Error("HTTP "+r.status);return r.json();})
    .then(res=>{finishStage(res);})
    .catch(err=>{clearTimeout(to);document.getElementById("ssStatus").textContent="仿真失败："+err.message;});
  }else{
    setTimeout(function(){
      const res=TPHYS.run(body, TPHYS.makeSimContext(body));
      res.ms=0;res.builtin=true;
      finishStage(res);
    },30);
  }
}
function _stageUpdateModel(row){
  const rDeg=row.roll||0;
  const z0F=SIM.FR.n[SIM.FR.idx.WC].p0[2],z0R=SIM.RR.n[SIM.RR.idx.WC].p0[2];
  const rack=clamp((row.delta||0)*57.2958/0.5,-20,20);
  driveTo(SIM.FR,z0F+travelR(SIM.halfF,rDeg),rack,'front');SIM.mFR=metrics(SIM.FR,'front');
  driveTo(SIM.RR,z0R+travelR(SIM.halfR,rDeg),0,'rear');SIM.mRR=metrics(SIM.RR,'rear');
  if(S.show.mirror){
    driveTo(SIM.FL,z0F+travelL(SIM.halfF,rDeg),-rack,'front');SIM.mFL=metrics(SIM.FL,'front');
    driveTo(SIM.RL,z0R+travelL(SIM.halfR,rDeg),0,'rear');SIM.mRL=metrics(SIM.RL,'rear');
  }
  STAGE.scene=null;
}
function _stageSize(){
  const v=STAGE.v,cv=v.cv,r=cv.getBoundingClientRect();
  const dpr=Math.min(2,window.devicePixelRatio||1);
  v.w=Math.max(10,r.width);v.h=Math.max(10,r.height);v.dpr=dpr;
  cv.width=v.w*dpr;cv.height=v.h*dpr;v.ctx.setTransform(dpr,0,0,dpr,0,0);
}
function _stageOpen(){
  if(STAGE.trace&&STAGE.trace.length)stageCam(STAGE.trace[STAGE.i]);
}
function stageCam(row){
  const v=STAGE.v;if(!row)return;
  const psi=row.psi,x=row.x,y=row.y;
  const off=STAGE_CAM_OFF[STAGE.cam];
  let eye,tgt;
  if(STAGE.cam==="trackside"){
    const P=TRACK_PRESETS[document.getElementById("ssPreset").value]||{pts:[[0,0]]};
    const p0=P.pts[0];
    eye=[(p0[0]||0)+16,(p0[1]||0)-14,9];
    tgt=[x,y,0.6];
  }else{
    const c=Math.cos(psi),sn=Math.sin(psi);
    const hx=c,hy=sn,rx=sn,ry=-c;
    eye=[x+rx*off[0]+hx*off[1], y+ry*off[0]+hy*off[1], off[2]];
    tgt=[x,y,0.5];
  }
  const k=0.22;
  v.eye=[v.eye[0]+(eye[0]-v.eye[0])*k,v.eye[1]+(eye[1]-v.eye[1])*k,v.eye[2]+(eye[2]-v.eye[2])*k];
  v.tgt=[v.tgt[0]+(tgt[0]-v.tgt[0])*k,v.tgt[1]+(tgt[1]-v.tgt[1])*k,v.tgt[2]+(tgt[2]-v.tgt[2])*k];
  // inline camera basis (camIso needs az/elv which stage-cam object lacks)
  v.dist=Math.max(2,Math.hypot(v.eye[0]-v.tgt[0],v.eye[1]-v.tgt[1],v.eye[2]-v.tgt[2]));
  v.s=Math.min(0.9, 140/v.dist);
  const fw=[v.tgt[0]-v.eye[0],v.tgt[1]-v.eye[1],v.tgt[2]-v.eye[2]];
  const fl=Math.hypot(fw[0],fw[1],fw[2])||1;
  v.fw=[fw[0]/fl,fw[1]/fl,fw[2]/fl];
  let rt=[v.fw[1],-v.fw[0],0.0001];
  const rl=Math.hypot(rt[0],rt[1])||1e-6;
  v.rt=[rt[0]/rl,rt[1]/rl,0];
  v.up=[v.rt[1]*v.fw[2]-v.rt[2]*v.fw[1], v.rt[2]*v.fw[0]-v.rt[0]*v.fw[2], v.rt[0]*v.fw[1]-v.rt[1]*v.fw[0]];
}
function stageTick(ts){
  if(!STAGE.open)return;
  const dt=(ts-STAGE.last)/1000;STAGE.last=ts;
  const row0=STAGE.trace?STAGE.trace[Math.min(STAGE.i,STAGE.trace.length-1)]:null;
  if(row0&&((STAGE.mf=(STAGE.mf||0)+1)%6===0||!STAGE.scene)){
    try{_stageUpdateModel(row0);}catch(e){console.warn("stageModel",e);}
  }
  if(STAGE.playing&&STAGE.trace){
    const n=STAGE.trace.length;
    const adv=Math.max(1,Math.round(dt*STAGE.speed/(STAGE.tMax/Math.max(1,n-1))));
    STAGE.i+=adv;
    if(STAGE.i>=n-1){STAGE.i=0;if(!STAGE.loop){STAGE.playing=false;STAGE.i=n-1;}}
  }
  const row=STAGE.trace[Math.min(STAGE.i,STAGE.trace.length-1)];
  try{stageCam(row);drawStage(row);}catch(e){console.warn("stageRender",e);}
  try{drawStageTelemetry(row);}catch(e){console.warn("stageTel",e);}
  const sc=document.getElementById("stScrub");
  if(sc&&STAGE.trace.length>1)sc.value=Math.round(STAGE.i/(STAGE.trace.length-1)*1000);
  requestAnimationFrame(stageTick);
}

function drawStage(row){
  const v=STAGE.v,ctx=v.ctx;if(!row)return;
  const w=v.w,h=v.h;
  ctx.fillStyle="#0E1218";ctx.fillRect(0,0,w,h);
  const P3=p=>{
    const q=[p[0]-v.eye[0],p[1]-v.eye[1],p[2]-v.eye[2]];
    const z=q[0]*v.fw[0]+q[1]*v.fw[1]+q[2]*v.fw[2];
    if(z<2)return null;
    const f=v.dist/z;
    return [w/2+(q[0]*v.rt[0]+q[1]*v.rt[1]+q[2]*v.rt[2])*f*v.s,
            h/2-(q[0]*v.up[0]+q[1]*v.up[1]+q[2]*v.up[2])*f*v.s];
  };
  ctx.strokeStyle="rgba(70,86,110,0.22)";ctx.lineWidth=1;
  for(let g=-140;g<=140;g+=10){
    let a=P3([g,-140,-0.85]),b=P3([g,140,-0.85]);
    if(a&&b){ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();}
    a=P3([-140,g,-0.85]);b=P3([140,g,-0.85]);
    if(a&&b){ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();}
  }
  const tr=STAGE.trace,reqT=STAGE.req.track;
  ctx.strokeStyle="#6C788A";ctx.setLineDash([9,6]);ctx.lineWidth=1.6;
  ctx.beginPath();
  reqT.forEach((p,k)=>{const pt=P3([p.x,p.y,0]);if(!pt)return;if(k===0)ctx.moveTo(pt[0],pt[1]);else ctx.lineTo(pt[0],pt[1]);});
  ctx.stroke();ctx.setLineDash([]);
  for(let k=1;k<=STAGE.i;k++){
    const a=tr[k-1],b=tr[k],g=Math.min(1,Math.abs(b.ay)/19.62);
    const A=P3([a.x,a.y,0]),B=P3([b.x,b.y,0]);
    if(!A||!B)continue;
    ctx.strokeStyle="hsl("+(120-120*g|0)+",76%,55%)";ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(A[0],A[1]);ctx.lineTo(B[0],B[1]);ctx.stroke();
  }
  const psi=row.psi,c=Math.cos(psi),sn=Math.sin(psi);
  const x=row.x,y=row.y;
  const W=p=>[x+p[1]*c+p[0]*sn, y+p[1]*sn-p[0]*c, p[2]];
  const sc=STAGE.scene||buildScenePRO();
  const drawPoly=(pts,cl,w2,d2,f2)=>{ctx.strokeStyle=cl;ctx.lineWidth=w2||1;ctx.setLineDash(d2||[]);
    ctx.beginPath();let first=true;
    pts.forEach(p=>{const q=P3(W(p));if(!q)return;if(first){ctx.moveTo(q[0],q[1]);first=false;}else ctx.lineTo(q[0],q[1]);});
    ctx.setLineDash([]);
    if(!first&&f2){ctx.fillStyle=f2;ctx.fill();}
    ctx.stroke();};
  for(const el of sc){
    if(el.k==="l"){const A=P3(W(el.a)),B=P3(W(el.b));
      if(A&&B){ctx.strokeStyle=el.c;ctx.lineWidth=el.w||1;ctx.setLineDash(el.d||[]);
        ctx.beginPath();ctx.moveTo(A[0],A[1]);ctx.lineTo(B[0],B[1]);ctx.stroke();ctx.setLineDash([]);}}
    else if(el.k==="p"){drawPoly(el.pts,el.c,el.w,el.d,el.f);}
    else if(el.k==="n"){const p=P3(W(el.p));if(p){ctx.fillStyle=el.fix?"#D9534F":"#4697E6";
      ctx.beginPath();ctx.arc(p[0],p[1],el.sx||2.2,0,6.2832);ctx.fill();}}
  }
  ctx.fillStyle="rgba(10,13,18,0.72)";ctx.fillRect(0,0,w,20);
  ctx.fillStyle="#E6E9EF";ctx.font="10px ui-monospace,monospace";
  ctx.fillText("t="+(STAGE.res.t[STAGE.i]||0).toFixed(1)+"s  v="+row.vx.toFixed(1)+"m/s  ay="+(row.ay/9.81).toFixed(2)+"g  yaw="+row.r.toFixed(2)+"rad/s  cam="+STAGE.cam, 10, 13);
}
function drawStageTelemetry(row){
  if(!row)return;
  const set=(id,t)=>{const e=document.getElementById(id);if(e)e.textContent=t;};
  set("telV",row.vx.toFixed(1));set("telAx",(row.ax||0).toFixed(2));
  set("telAy",(row.ay/9.81).toFixed(2)+" g");set("telYaw",row.r.toFixed(3));
  set("telRoll",(row.roll||0).toFixed(2));set("telPitch",(row.pitch||0).toFixed(2));
  set("telDelta",(row.delta*57.2958).toFixed(1));set("telThr",(row.throttle*100).toFixed(0)+"%");
  set("telBrk",(row.brake*100).toFixed(0)+"%");
  set("telSlipMax",Math.max(Math.abs(row.alphaL_FR||0),Math.abs(row.alphaL_FL||0),Math.abs(row.alphaL_RR||0),Math.abs(row.alphaL_RL||0)).toFixed(2));
  set("telDist",((STAGE.res&&STAGE.res.t[STAGE.i])||0).toFixed(1));
  const maxMu=Math.max(row.mu_FR||0,row.mu_FL||0,row.mu_RR||0,row.mu_RL||0);
  set("telMuMax",(maxMu*100).toFixed(0)+"%");
  const fc=["FL","FR","RL","RR"];
  const gr=document.getElementById("fcGrid").querySelectorAll(".fc-c");
  const mu=5250/3500;
  fc.forEach((wk,idx)=>{
    const cv=gr[idx];if(!cv)return;const ctx=cv.getContext("2d");
    const w=cv.width,h=cv.height,cx=w/2,cy=h/2,R=Math.min(w,h)/2-8;
    ctx.clearRect(0,0,w,h);ctx.fillStyle="#0F141B";ctx.fillRect(0,0,w,h);
    ctx.strokeStyle="#323E52";ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(0,cy);ctx.lineTo(w,cy);ctx.moveTo(cx,0);ctx.lineTo(cx,h);ctx.stroke();
    ctx.strokeStyle="#6C788A";ctx.setLineDash([4,3]);
    ctx.beginPath();ctx.arc(cx,cy,R,0,6.2832);ctx.stroke();ctx.setLineDash([]);
    const fxN=row["fx_"+wk]||0,fyN=row["fy_"+wk]||0,fz=row["fz_"+wk]||1;
    const px=cx+(fxN/(fz*mu))*R, py=cy-(fyN/(fz*mu))*R;
    ctx.strokeStyle="#4697E6";ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(px,py);ctx.stroke();
    ctx.fillStyle="#D99A43";ctx.beginPath();ctx.arc(px,py,3.4,0,6.2832);ctx.fill();
    ctx.fillStyle="#9AA4B5";ctx.font="8px monospace";
    ctx.fillText("Fz "+(fz/1000).toFixed(1)+"kN",6,10);
    ctx.fillText("a "+row["alpha_"+wk]+"  aL "+row["alphaL_"+wk],6,h-8);
    ctx.fillText("mu "+(row["mu_"+wk]||0).toFixed(2),w-30,h-8);
  });
}

function buildTrackPanel(host){
  const b = sec(host, "动态驾驶测试 🏎️", "DYNAMIC TESTS", true, "blu");
  
  const d = E("div");
  d.style.display = "flex"; 
  d.style.flexDirection = "column"; 
  d.style.gap = "6px";
  d.style.padding = "6px 8px 8px 8px";
  
  const b1 = E("button"); 
  b1.innerHTML = "🛣️ 直线综合工况试验场 (PROVING GROUND)"; 
  b1.onclick = () => { openSlopeStage(); };
  b1.style.padding = "7px 8px"; b1.style.background = "rgba(46,160,67,0.12)"; b1.style.border = "1px solid rgba(46,160,67,0.35)"; 
  b1.style.color = "#7ee787"; b1.style.borderRadius = "var(--r-sm)"; b1.style.cursor = "pointer"; b1.style.fontWeight = "600"; b1.style.fontSize = "10.5px"; b1.style.letterSpacing = "0.04em";
  b1.style.transition = "background .18s, border-color .18s, transform .1s";
  
  const b2 = E("button"); 
  b2.innerHTML = "⭕ 定圆绕环稳态测试 (SKIDPAD)"; 
  b2.onclick = () => { openSkidpadStage(); };
  b2.style.padding = "7px 8px"; b2.style.background = "rgba(210,153,34,0.12)"; b2.style.border = "1px solid rgba(210,153,34,0.35)"; 
  b2.style.color = "#e3b341"; b2.style.borderRadius = "var(--r-sm)"; b2.style.cursor = "pointer"; b2.style.fontWeight = "600"; b2.style.fontSize = "10.5px"; b2.style.letterSpacing = "0.04em";
  b2.style.transition = "background .18s, border-color .18s, transform .1s";
  
  const b3 = E("button"); 
  b3.innerHTML = "🏁 综合赛道自动驾驶 (CIRCUIT)"; 
  b3.onclick = () => { openCircuitStage(); };
  b3.style.padding = "7px 8px"; b3.style.background = "rgba(88,166,255,0.12)"; b3.style.border = "1px solid rgba(88,166,255,0.35)"; 
  b3.style.color = "#79c0ff"; b3.style.borderRadius = "var(--r-sm)"; b3.style.cursor = "pointer"; b3.style.fontWeight = "600"; b3.style.fontSize = "10.5px"; b3.style.letterSpacing = "0.04em";
  b3.style.transition = "background .18s, border-color .18s, transform .1s";

  const b4 = E("button");
  b4.id = "btnFsaeArena";
  b4.innerHTML = "🏆 大学生方程式动态赛场 (FSAE / FSC)";
  b4.onclick = () => { if (typeof openFsaeStage === "function") openFsaeStage(); };
  b4.style.padding = "7px 8px"; b4.style.background = "rgba(249,115,22,0.14)"; b4.style.border = "1px solid rgba(249,115,22,0.50)";
  b4.style.color = "#f97316"; b4.style.borderRadius = "var(--r-sm)"; b4.style.cursor = "pointer"; b4.style.fontWeight = "700"; b4.style.fontSize = "10.5px"; b4.style.letterSpacing = "0.04em";
  b4.style.transition = "background .18s, border-color .18s, transform .1s";

  const b5 = E("button");
  b5.id = "btnChaosArena";
  b5.innerHTML = "😈 魔鬼极限多人竞速 (飞坡/暗坑/6车混战)";
  b5.onclick = () => { if (typeof openChaosStage === "function") openChaosStage(); };
  b5.style.padding = "7px 8px"; b5.style.background = "rgba(244,63,94,0.16)"; b5.style.border = "1px solid rgba(244,63,94,0.55)";
  b5.style.color = "#fda4af"; b5.style.borderRadius = "var(--r-sm)"; b5.style.cursor = "pointer"; b5.style.fontWeight = "700"; b5.style.fontSize = "10.5px"; b5.style.letterSpacing = "0.04em";
  b5.style.transition = "background .18s, border-color .18s, transform .1s";
  
  b1.onmouseover = () => { b1.style.background = "rgba(46,160,67,0.25)"; b1.style.borderColor = "#2ea043"; };
  b1.onmouseout = () => { b1.style.background = "rgba(46,160,67,0.12)"; b1.style.borderColor = "rgba(46,160,67,0.35)"; };
  b2.onmouseover = () => { b2.style.background = "rgba(210,153,34,0.25)"; b2.style.borderColor = "#d29922"; };
  b2.onmouseout = () => { b2.style.background = "rgba(210,153,34,0.12)"; b2.style.borderColor = "rgba(210,153,34,0.35)"; };
  b3.onmouseover = () => { b3.style.background = "rgba(88,166,255,0.25)"; b3.style.borderColor = "#58a6ff"; };
  b3.onmouseout = () => { b3.style.background = "rgba(88,166,255,0.12)"; b3.style.borderColor = "rgba(88,166,255,0.35)"; };
  b4.onmouseover = () => { b4.style.background = "rgba(249,115,22,0.28)"; b4.style.borderColor = "#f97316"; };
  b4.onmouseout = () => { b4.style.background = "rgba(249,115,22,0.14)"; b4.style.borderColor = "rgba(249,115,22,0.45)"; };
  b5.onmouseover = () => { b5.style.background = "rgba(244,63,94,0.30)"; b5.style.borderColor = "#f43f5e"; };
  b5.onmouseout = () => { b5.style.background = "rgba(244,63,94,0.16)"; b5.style.borderColor = "rgba(244,63,94,0.55)"; };
  
  d.appendChild(b1);
  d.appendChild(b2);
  d.appendChild(b3);
  d.appendChild(b4);
  d.appendChild(b5);
  b.appendChild(d);
}
function buildTrackTelemetry(host){
  /* M7（2026-09-20）：默认折叠。此前 col=false ⇒ 5 张画布（200+64+110+96+96px）
     在未跑赛道仿真时全部空着展开，把右坞站拉长近 600px 且看起来像坏掉。 */
  const b2=sec(host,"赛道动态遥测","TRACK TELEMETRY · HUD",true,"purp");
  const gg=E("canvas","plot");gg.id="trkGG";gg.style.height="200px";gg.style.width="100%";
  b2.appendChild(gg);
  const fz=E("canvas","plot");fz.id="trkFZ";fz.style.height="64px";fz.style.width="100%";
  b2.appendChild(fz);
  [["trkC1",110],["trkC2",96],["trkC3",96]].forEach(q=>{
    const cv=E("canvas","plot");cv.id=q[0];cv.style.height=q[1]+"px";cv.style.width="100%";
    b2.appendChild(cv);});
}
window.addEventListener("keydown",e=>{
  if(e.code!=="Space")return;
  const t=e.target;
  if(t&&(t.tagName==="INPUT"||t.tagName==="SELECT"||t.tagName==="TEXTAREA"||t.isContentEditable))return;
  /* F-55（2026-08-30）：空格只在回放激活态生效——旧实现判断 TRK.res，
     TRK.res 退出回放后永不清空，slope/skidpad 舞台的 Space 手刹被永久吃掉。 */
  if(TRK.active&&TRK.res){e.preventDefault();TRK.playing=!TRK.playing;syncTrackUI();}
});

/* ================================ 15. 初始化与启动 ================================ */
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ STAGE, STAGE_CAMS, STAGE_CAM_OFF, _stageOpenSetup, _stageCloseSetup, _stageBuild, drawStageSetupPreview, trackStageRun, _stageUpdateModel, _stageSize, _stageOpen, stageCam, stageTick, drawStage, drawStageTelemetry, buildTrackPanel, buildTrackTelemetry });
