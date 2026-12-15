"use strict";
/* ================================ 11.5 引擎接入 /api/v3（S2-2 双模，移植并入 Gemini 基线） ================================ */
const ENG={url:"http://127.0.0.1:8001",ok:false,busy:false,kcCase:"bump",
  sweep:{min:-50,max:50,n:21},fz:3000,useBush:true,result:null};
function engRow(lb,el){const d=E("div","eng-row");
  const s=E("span","eng-lb");s.textContent=lb;
  d.appendChild(s);d.appendChild(el);return d;}
function engNum(def,step){const i=E("input","eng-input");i.type="number";i.value=def;i.step=step;return i;}
function setKcStatus(t,c){const e=document.getElementById("kcStatus");if(e){e.textContent=t;e.style.color=c||C.txt3;}}
function engineSyncTb(){const e=document.getElementById("tbEng");if(!e)return;
  e.textContent=ENG.ok?"引擎 v3":"内置 JS";e.className=ENG.ok?"g":"";
  const btn=document.getElementById("engBtn");if(btn)btn.textContent=ENG.ok?"断开引擎":"连接引擎";}
async function engineConnect(){
  const url=ENG.url.replace(/\/+$/,"");
  try{
    const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),4000);
    const r=await fetch(url+"/api/v3/health",{signal:ctl.signal});clearTimeout(to);
    if(!r.ok)throw new Error("HTTP "+r.status);
    const h=await r.json();
    if(h.status!=="ok")throw new Error("engine status="+h.status);
    ENG.ok=true;ENG.url=url;
    setKcStatus("已连接引擎 "+url+"\nK&C 工况: "+h.kandc.join(" / "),C.pathC);engineSyncTb();
  }catch(err){
    ENG.ok=false;setKcStatus("连接失败："+err.message+"\n→ 本地 JS 仅运动学/几何扫掠；K&C/整车/赛道需引擎 ("+ENG.url+")",C.nodeFix);engineSyncTb();
  }
}
function engineDisconnect(){ENG.ok=false;setKcStatus("已断开引擎 → 内置 JS 求解器",C.txt3);engineSyncTb();}
/* 衬套刚度预设 → 引擎 payload（VEHICLE_PRESETS[vehicleType].bushings；缺省回退 bLCA_F 500N/mm）。
   F-70（2026-09-01）：供应商实测衬套刚度标定（SIM.bushCalib，左坞站面板）优先于预设——
   真实悬架柔度标定通道，影响引擎 K&C 力偏移（compliance）工况。 */
function presetBushings(){
  const cal=SIM.bushCalib&&SIM.bushCalib[S.axis];
  if(cal&&Object.keys(cal).length){
    return Object.keys(cal).map(n=>({name:"b_"+n,node:n,
      kT:cal[n].kT.slice(0,3),
      kR:(Array.isArray(cal[n].kR)?cal[n].kR:[8e4,8e4,8e4]).slice(0,3),
      kr_unit:"deg",
      preload:[0,0,0,0,0,0]}));
  }
  const p=(VEHICLE_PRESETS[S.vehicleType]||{})[S.axis]||{};
  const bp=p.bushings;
  if(!bp||!Object.keys(bp).length)return[{name:"bLCA_F",node:"LCA_F",kT:[500,500,500],kR:[8e4,8e4,8e4],kr_unit:"deg",preload:[0,0,0,0,0,0]}];
  return Object.keys(bp).map(n=>({name:"b_"+n,node:n,kT:bp[n].slice(0,3),kR:[8e4,8e4,8e4],kr_unit:"deg",preload:[0,0,0,0,0,0]}));
}
const _ENGINE_DWB_KEYS=["LCA_F","LCA_R","LBJ","UCA_F","UCA_R","UBJ","RACK","TRO","WC","STRUT_OUT","STRUT_IN","RCK_AX_A","RCK_AX_B","RCK_DMP","DMP_BODY"];
function _engineSafePoints(hp){
  const out={};
  for(const k of _ENGINE_DWB_KEYS){
    if(hp && Array.isArray(hp[k])) out[k]=hp[k].slice(0,3);
  }
  return out;
}
function _engineSafeArch(arch){
  if(arch==="pushrod"||arch==="f1_pushrod") return "pushrod";
  if(arch==="pullrod"||arch==="f1_pullrod") return "pullrod";
  return "direct";
}
function enginePayload(){
  const st=S[S.axis];
  return {
    points:_engineSafePoints(st.hp), arch:_engineSafeArch(st.arch), tire_radius:st.tire.R,
    design:{camber_deg:st.cam0,toe_deg:st.toe0},
    sweep:{min:ENG.sweep.min,max:ENG.sweep.max,n:ENG.sweep.n},
    case:{fx:0,fy:0,fz:ENG.fz,mx:0,my:0,mz:0},
    track_width:2*st.hp.WC[0],
    bushings:ENG.useBush?presetBushings():[],
    rotational_compliance:Boolean(ENG.useBush)
  };
}
async function engineRun(){
  if(!ENG.ok){setKcStatus("未连接引擎 → 请先连接（或继续使用内置 JS）",C.ela);return;}
  if(ENG.busy)return;ENG.busy=true;
  const runBtn=document.getElementById("kcRun");if(runBtn)runBtn.textContent="求解中…";
  setKcStatus("求解 "+ENG.kcCase+" …",C.txt2);
  try{
    const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),60000);
    const r=await fetch(ENG.url+"/api/v3/kandc/"+ENG.kcCase,
      {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(enginePayload()),signal:ctl.signal});
    clearTimeout(to);
    if(!r.ok){const t=await r.text();throw new Error("HTTP "+r.status+" "+t.slice(0,140));}
    ENG.result=await r.json();
    engineRender();
  }catch(err){setKcStatus("求解失败："+err.message,C.nodeFix);}
  finally{ENG.busy=false;if(runBtn)runBtn.textContent="运行 K&C 分析 RUN";}
}
function engineRender(){
  const d=ENG.result;if(!d)return;
  const g=document.getElementById("kcGains");if(g){g.innerHTML="";
    const mk=(lb,val,col)=>{const r=E("div","ro"+(col?((col===C.pathC)?"":" warn"):""));
      r.appendChild(E("span",null,lb));
      const v=E("b",null,String(val));if(col)v.style.color=col;r.appendChild(v);g.appendChild(r);};
    mk("状态 STATUS · "+d.case,d.status+" · "+d.ms.toFixed(0)+"ms",
       d.status==="VALID"?C.pathC:C.nodeFix);
    for(const k in d.gains)mk(k,d.gains[k]);
  }
  const cv=document.getElementById("kcPlot");if(!cv||!d.curves)return;
  const xk=d.case==="steer"?"rack":(d.case==="compliance"?"force":"travel");
  const xs=d.curves[xk];if(!xs||!xs.length)return;
  const ser=[];
  const pairs=d.case==="roll"?
    [["cam_r",C.knu],["cam_l",C.path],["toe_r",C.ela],["toe_l",C.tie]]:
    [["cam",C.knu],["toe",C.ela],["cast",C.kp]];
  pairs.forEach(([k,c])=>{if(!d.curves[k])return;
    ser.push({pts:xs.map((x,i)=>[x,d.curves[k][i]]),c:c,w:1.4});});
  const title={bump:"外倾/前束 ← 轮跳 [mm]",roll:"左右外倾/前束 ← 轮跳 [mm]",
    steer:"前束/外倾/后倾 ← 齿条 [mm]",compliance:"前束/外倾/后倾 ← 力 [N]"}[d.case]||d.case;
  plotXYMulti(cv,title,"°",ser,[xs[0],xs[xs.length-1]],null);
  setKcStatus(d.case+" 完成 · status="+d.status+" · "+d.ms.toFixed(1)+"ms"+(d.warnings&&d.warnings.length?"\n⚠ "+d.warnings.join("；"):""),C.pathC);
}
/* ── 衬套刚度标定（真实柔度数据链：供应商实测 → K&C compliance 工况） ── */
function bushCalibParse(text){
  try{
    const j=JSON.parse(text);
    if(!j||typeof j!=="object"||Array.isArray(j))return null;
    const out={};
    for(const n in j){
      const e=j[n];
      if(!e||!Array.isArray(e.kT)||e.kT.length!==3||!e.kT.every(isFinite))return null;
      out[n]={kT:e.kT.map(Number),
        kR:(Array.isArray(e.kR)&&e.kR.length===3&&e.kR.every(isFinite))?e.kR.map(Number):[8e4,8e4,8e4]};
    }
    return Object.keys(out).length?out:null;
  }catch(err){return null;}
}
function bushCalibApply(){
  const st=document.getElementById("bushCalibStatus");
  const setSt=(t,col)=>{if(st){st.textContent=t;st.style.color=col||"";}};
  const ta=document.getElementById("bushCalibData");
  const d=bushCalibParse(ta?ta.value:"");
  if(!d){setSt("解析失败：JSON 形如 {\"LCA_F\":{\"kT\":[x,y,z],\"kR\":[..]}}，kT 必须为 3 个平移刚度 N/mm",C.nodeFix);return;}
  if(!SIM.bushCalib)SIM.bushCalib={};
  SIM.bushCalib[S.axis||"front"]=d;
  const nodes=Object.keys(d).join("、");
  if(typeof refreshDerived==="function"){refreshDerived(false);if(typeof simulate==="function")simulate(0);UI.sync.forEach(fn=>fn());}
  setSt("✓ 已应用"+(S.axis==="rear"?"后轴":"前轴")+"实测衬套（"+nodes+"）→ 已同步柔度转向并可重跑 COMPLIANCE",C.pathC);
}
function bushCalibReset(){
  const st=document.getElementById("bushCalibStatus");
  if(SIM.bushCalib)delete SIM.bushCalib[S.axis||"front"];
  if(typeof refreshDerived==="function"){refreshDerived(false);if(typeof simulate==="function")simulate(0);UI.sync.forEach(fn=>fn());}
  if(st)st.textContent="已恢复车型预设衬套刚度。",st.style.color="";
}
function buildBushingCalibPanel(host){
  const b=sec(host,"衬套刚度标定","BUSHING CALIBRATION",true);
  const hint=E("div","eng-status");
  hint.textContent="供应商实测衬套刚度（平移 kT N/mm×3，可选旋转 kR N·mm/°×3）→ 覆盖车型预设，用于引擎 K&C 力偏移 (COMPLIANCE) 工况——真实悬架柔度数据链（当前轴随左侧轴选择切换）。";
  b.appendChild(hint);
  const ta=E("textarea");ta.id="bushCalibData";ta.rows=5;
  ta.placeholder='JSON: {"LCA_F":{"kT":[2500,2500,2500],"kR":[80000,80000,80000]},\n        "UCA_F":{"kT":[3500,3500,3500]}}';
  ta.style.cssText="width:calc(100% - 16px);margin:2px 8px;font:10px/1.4 ui-monospace,monospace;background:var(--well);color:var(--ink-2);border:1px solid var(--glass-bd);padding:4px;box-sizing:border-box";
  b.appendChild(ta);
  const row=E("div");row.style.cssText="display:flex;gap:3px;padding:3px 8px";
  const apBtn=E("button","eng-run");apBtn.id="bushCalibApply";apBtn.textContent="应用实测刚度 APPLY";apBtn.style.flex="2";
  apBtn.onclick=bushCalibApply;
  const rsBtn=E("button","eng-btn");rsBtn.textContent="恢复预设 RESET";rsBtn.style.flex="1";
  rsBtn.onclick=bushCalibReset;
  row.appendChild(apBtn);row.appendChild(rsBtn);b.appendChild(row);
  const st=E("div","eng-status");st.id="bushCalibStatus";
  st.textContent="当前生效：车型预设衬套（在前轴 LCA/UCA 2500~3500 N/mm 量级）。";
  b.appendChild(st);
}
function buildEnginePanel(host){
  let b=sec(host,"引擎连接与 K&C 分析","ENGINE /api/v3");
  const urlInp=E("input");urlInp.type="text";urlInp.value=ENG.url;
  urlInp.className="eng-input";urlInp.style.cssText="flex:1;min-width:0";
  urlInp.onchange=()=>{ENG.url=urlInp.value.replace(/\/+$/,"");};
  b.appendChild(engRow("引擎地址",urlInp));
  const engBtn=E("button","eng-btn");engBtn.id="engBtn";engBtn.textContent="连接引擎";
  engBtn.onclick=()=>{ENG.ok?engineDisconnect():engineConnect();};
  b.appendChild(engRow("连接",engBtn));
  const kcCaseBtns=E("div");kcCaseBtns.id="kcCaseBtns";
  kcCaseBtns.style.cssText="display:flex;gap:3px;padding:3px 8px;flex-wrap:wrap";
  /* M7：4 个工况按钮在 280px 栏宽下按 minWidth:64 会折成 3+1 的残行；
     52px 正好一行放下 4 个（4×52+3×3 = 217 < 栏宽），布局由"3+1 残行"变为整齐一排。 */
  [["bump","平行跳动"],["roll","侧倾"],["steer","转向"],["compliance","力偏移"]].forEach(([v,lb])=>{
    const k=E("button","eng-btn");k.textContent=lb;k.dataset.c=v;k.style.flex="1";k.style.minWidth="52px";
    k.onclick=()=>{ENG.kcCase=v;kcCaseBtns.querySelectorAll("button").forEach(x=>x.style.borderColor="");k.style.borderColor=C.strut;};
    kcCaseBtns.appendChild(k);
  });
  b.appendChild(kcCaseBtns);
  const kcMin=engNum(-50,5),kcMax=engNum(50,5),kcN=engNum(21,2),kcFz=engNum(3000,100);
  /* F-47（2026-08-30）：min/max 交互式校验——旧 `parseFloat(...)||0` 清空输入
     静默变 0，可造 min>max 的非法 payload（引擎侧 F-45 会 422）。前端先纠偏： */
  const kcSetMin=()=>{const v=parseFloat(kcMin.value); if(!isFinite(v)){ENG.sweep.min=-50;kcMin.value=-50;return;} if(v>ENG.sweep.max){ENG.sweep.max=v;} ENG.sweep.min=v;};
  const kcSetMax=()=>{const v=parseFloat(kcMax.value); if(!isFinite(v)){ENG.sweep.max=50;kcMax.value=50;return;} if(v<ENG.sweep.min){ENG.sweep.min=v;} ENG.sweep.max=v;};
  kcMin.onchange=kcSetMin;kcMax.onchange=kcSetMax;
  kcN.onchange=()=>{ENG.sweep.n=Math.max(3,parseInt(kcN.value)||3);};kcFz.onchange=()=>{ENG.fz=parseFloat(kcFz.value)||0;};
  /* M7（2026-09-20）：旧实现把「范围 −50 ~ 50 点 21 Fz」8 个元素塞进一条无标签列的
     flex 行，而 .eng-input 固定 62px ⇒ 一行约 500px 宽，在 280px 的左栏里必然挤压
     （实测"范围"被压成竖排两字、输入框互相重叠）。改为两行标准 eng-row，
     复用 74px 标签列；并把"范围"统一为与整车底盘分析一致的"扫掠范围"。 */
  const r1=E("div","eng-row");
  r1.appendChild(E("span","eng-lb w86","扫掠范围"));
  r1.appendChild(kcMin); r1.appendChild(E("span",null,"~")); r1.appendChild(kcMax);
  b.appendChild(r1);
  const r2=E("div","eng-row");
  r2.appendChild(E("span","eng-lb w86","采样点 / Fz"));
  r2.appendChild(kcN); r2.appendChild(E("span",null,"点")); r2.appendChild(kcFz);
  r2.appendChild(E("span",null,"N"));
  b.appendChild(r2);
  const kcBush=E("input");kcBush.type="checkbox";kcBush.checked=ENG.useBush;
  kcBush.onchange=()=>{ENG.useBush=kcBush.checked;};
  /* M7：布尔项改为"先勾选框、后读得懂的说明"，不再塞进固定宽度的标签列 */
  const rB=E("div","eng-row");
  rB.appendChild(kcBush);
  const bLb=E("span",null,"LCA 衬套刚度按 500 N/mm 计入");
  bLb.style.cssText="font-size:9.5px;color:var(--ink-2)";
  rB.appendChild(bLb); b.appendChild(rB);
  const kcRun=E("button","eng-run");kcRun.id="kcRun";kcRun.textContent="运行 K&C 分析 RUN";
  kcRun.onclick=engineRun;b.appendChild(kcRun);
  const kcStatus=E("div","eng-status");kcStatus.id="kcStatus";
  kcStatus.textContent="未连接 → 本地 JS 仅运动学/几何扫掠；K&C 曲线需引擎（"+ENG.url+"）";
  b.appendChild(kcStatus);
}
function buildEngineResults(host){
  const b2=sec(host,"引擎 K&C 结果","ENGINE K&C RESULTS",true);
  const kcGains=E("div");kcGains.id="kcGains";b2.appendChild(kcGains);
  const kcPlot=E("canvas","plot");kcPlot.id="kcPlot";kcPlot.style.height="150px";kcPlot.style.width="100%";
  b2.appendChild(kcPlot);
}
/* ── 整车底盘分析（S2-5：四角+整车参数 → /api/v3/chassis/*，双模） ── */
const CH={busy:false,kcCase:"solve",sweep:{min:-50,max:50,n:21},result:null};
function buildChassisPanel(host){
  let b=sec(host,"整车底盘分析 (引擎)","FULL-CHASSIS ENGINE");
  const ck=E("div");ck.style.cssText="display:flex;gap:3px;padding:3px 8px;flex-wrap:wrap";
  [["solve","单点 SOLVE"],["bump","整车 BUMP"],["roll","整车 ROLL"],["steer","整车 STEER"]].forEach(([v,lb])=>{
    const k=E("button","eng-btn");k.textContent=lb;k.dataset.c=v;k.style.flex="1";k.style.minWidth="58px";
    k.onclick=()=>{CH.kcCase=v;ck.querySelectorAll("button").forEach(x=>x.style.borderColor="");k.style.borderColor=C.rc;};
    ck.appendChild(k);
  });
  b.appendChild(ck);
  /* M7：与 K&C 面板同构——标签列 + 标准行，避免无标签列的裸 flex 行在窄栏里挤压 */
  const cMin=engNum(-50,5),cMax=engNum(50,5),cN=engNum(21,2);
  cMin.onchange=()=>{CH.sweep.min=parseFloat(cMin.value)||0;};
  cMax.onchange=()=>{CH.sweep.max=parseFloat(cMax.value)||0;};
  cN.onchange=()=>{CH.sweep.n=Math.max(3,parseInt(cN.value)||3);};
  const cs=E("div","eng-row");
  cs.appendChild(E("span","eng-lb w86","扫掠范围"));
  cs.appendChild(cMin);cs.appendChild(E("span",null,"~"));cs.appendChild(cMax);
  b.appendChild(cs);
  const cs2=E("div","eng-row");
  cs2.appendChild(E("span","eng-lb w86","采样点"));
  cs2.appendChild(cN);cs2.appendChild(E("span",null,"点"));
  b.appendChild(cs2);
  const cRun=E("button","eng-run ch");cRun.id="chRun";cRun.textContent="运行整车分析 RUN";
  cRun.onclick=chassisRun;b.appendChild(cRun);
  const cSt=E("div","eng-status");cSt.id="chStatus";
  cSt.textContent="整车分析：四角硬点+整车参数 → /api/v3/chassis/*（需先连接引擎）";
  b.appendChild(cSt);
}
function buildChassisResults(host){
  const b2=sec(host,"整车引擎结果","FULL-CHASSIS ENGINE RESULTS",true);
  const box=E("div");box.id="chResult";b2.appendChild(box);
  const cv=E("canvas","plot");cv.id="chPlot";cv.style.height="150px";cv.style.width="100%";
  b2.appendChild(cv);
}
/* ── 轮胎实测标定（讲义 EP08 数据链：实测 Fy-α → /api/v3/tire/fit 辨识 MF） ── */
function tireCalibParse(text){
  const t=(text||"").trim();
  if(!t)return null;
  if(t[0]==="["||t[0]==="{"){
    try{
      const j=JSON.parse(t);
      const arr=Array.isArray(j)?j:(j.curves||[]);
      return arr.map(c=>({fz:+c.fz,
        alpha_deg:(c.alpha_deg||[]).map(Number),
        fy:(c.fy||[]).map(Number)}));
    }catch(e){return null;}
  }
  /* CSV：每行 fz,alpha,fy（一行一点，按 fz 自动分组） */
  const byFz={};
  for(const line of t.split(/\r?\n/)){
    const p=line.split(/[,;\t]+/).map(s=>parseFloat(s));
    if(p.length>=3&&isFinite(p[0])&&isFinite(p[1])&&isFinite(p[2])){
      if(!byFz[p[0]])byFz[p[0]]={a:[],f:[]};
      byFz[p[0]].a.push(p[1]);byFz[p[0]].f.push(p[2]);
    }
  }
  const out=Object.keys(byFz).map(k=>({fz:+k,alpha_deg:byFz[k].a,fy:byFz[k].f}));
  return out.length?out:null;
}
function tireCalibSample(){
  /* 示例：用引擎缺省 GT3 MF 在 2000/3500/5000 N 三个载荷层级合成曲线 */
  const P={Fy0:5250,By:20,Cy:1.2,Ey:-0.5,LS:0.10,FzNom:3500};
  const al=[];for(let a=0;a<=20;a+=0.5)al.push(a);
  return [2000,3500,5000].map(fz=>{
    const r=fz/P.FzNom, d=P.Fy0*r*Math.max(0.1,1-P.LS*(r-1));
    return {fz:fz,alpha_deg:al,fy:al.map(a=>{
      const x=P.By*a*Math.PI/180;
      return + (d*Math.sin(P.Cy*Math.atan(x-P.Ey*(x-Math.atan(x))))).toFixed(1);})};
  });
}
async function tireCalibRun(){
  const st=document.getElementById("tireCalibStatus");
  const setSt=(t,col)=>{if(st){st.textContent=t;st.style.color=col||"";}};
  if(!ENG.ok){setSt("引擎未连接 → 先在“引擎连接”面板连接（辨识走 /api/v3/tire/fit）",C.nodeFix);return;}
  const ta=document.getElementById("tireCalibData");
  const curves=tireCalibParse(ta?ta.value:"");
  if(!curves){setSt("解析失败：请填 JSON 数组（[{fz, alpha_deg[], fy[]}]）或 CSV（每行 fz,alpha,fy）",C.nodeFix);return;}
  const btn=document.getElementById("tireCalibRun");if(btn)btn.textContent="辨识中…";
  setSt("辨识中（"+curves.length+" 个载荷层级）…",C.txt2);
  try{
    const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),30000);
    const r=await fetch(ENG.url+"/api/v3/tire/fit",
      {method:"POST",headers:{"Content-Type":"application/json"},
       body:JSON.stringify({curves:curves,fit_ls:true}),signal:ctl.signal});
    clearTimeout(to);
    if(!r.ok){const t=await r.text();throw new Error("HTTP "+r.status+" "+t.slice(0,120));}
    const d=await r.json();
    if(d.status!=="VALID"||!d.params)throw new Error(d.note||d.status);
    applyTireCalib(d.params);
    const p=d.params;
    setSt("✓ 已应用实胎特性：Fy0 "+p.Fy0+"N · By "+p.By+" · Cy "+p.Cy+" · Ey "+p.Ey+
      " · LS "+p.LS+" · RMS "+d.rms_pct+"%（"+d.n_loads+" 层级 · "+d.n_points+" 点）"+
      (d.note?"\n⚠ "+d.note:""),C.pathC);
  }catch(err){setSt("辨识失败："+err.message,C.nodeFix);}
  finally{if(btn)btn.textContent="辨识 MF 参数 FIT";}
}
function buildTireCalibPanel(host){
  const b=sec(host,"轮胎实测标定","TIRE CALIBRATION",true);
  const hint=E("div","eng-status");
  hint.textContent="实测 Fy-α 曲线（≥2 个载荷层级可辨识载荷敏感性 LS）→ 引擎辨识 Pacejka MF 参数，即时应用于准静态操稳指标（US Gradient）与赛道仿真（讲义 EP08）。";
  b.appendChild(hint);
  const ta=E("textarea");ta.id="tireCalibData";ta.rows=5;
  ta.placeholder='JSON: [{"fz":2000,"alpha_deg":[0,1,2,...],"fy":[0,500,...]},...]\n或 CSV：每行 fz,alpha,fy（一行一点）';
  ta.style.cssText="width:calc(100% - 16px);margin:2px 8px;font:10px/1.4 ui-monospace,monospace;background:var(--well);color:var(--ink-2);border:1px solid var(--glass-bd);padding:4px;box-sizing:border-box";
  b.appendChild(ta);
  const row=E("div");row.style.cssText="display:flex;gap:3px;padding:3px 8px";
  const exBtn=E("button","eng-btn");exBtn.textContent="示例 SAMPLE";exBtn.style.flex="1";
  exBtn.onclick=()=>{ta.value=JSON.stringify(tireCalibSample());};
  const runBtn=E("button","eng-run");runBtn.id="tireCalibRun";
  runBtn.textContent="辨识 MF 参数 FIT";runBtn.style.flex="2";
  runBtn.onclick=tireCalibRun;
  row.appendChild(exBtn);row.appendChild(runBtn);b.appendChild(row);
  const st=E("div","eng-status");st.id="tireCalibStatus";
  st.textContent="当前缺省胎（引擎 TireParams）：Fy0 5250 N · μ 1.50 · LS 0.10；辨识成功后此处显示实胎参数。";
  b.appendChild(st);
}
/* ── K&C 台架对拍（真实开发闭环：仿真预测 ↔ 台架验证，讲义 EP02“仿真 vs 实测”纪律） ── */
function kcMeasuredParse(text){
  const lines=(text||"").split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  if(!lines.length)return null;
  /* 表头自动映射：含 travel/tr/行程、camber/cam/外倾、toe/前束关键词的列 */
  let ci={travel:0,cam:1,toe:2};
  let start=0;
  const head=lines[0].toLowerCase();
  if(/[a-z\u4e00-\u9fa5]/.test(head.replace(/[\d.,;\t -]/g,""))){
    const cols=lines[0].split(/[,;\t]+/).map(s=>s.trim().toLowerCase());
    const find=(re,d)=>{const i=cols.findIndex(c=>re.test(c));return i>=0?i:d;};
    ci={travel:find(/travel|^tr$|行程/,0),cam:find(/camber|^cam$|外倾/,1),toe:find(/toe|前束/,2)};
    start=1;
    if(ci.cam<0&&ci.toe<0)return null;
  }
  const d={travel:[],cam:[],toe:[]};
  for(let i=start;i<lines.length;i++){
    const p=lines[i].split(/[,;\t ]+/).map(parseFloat);
    if(!isFinite(p[ci.travel]))continue;
    d.travel.push(p[ci.travel]);
    d.cam.push(isFinite(p[ci.cam])?p[ci.cam]:null);
    d.toe.push(isFinite(p[ci.toe])?p[ci.toe]:null);
  }
  return (d.travel.length>=3)?d:null;
}
function kcMeasuredApply(){
  const st=document.getElementById("kcMeasStatus");
  const setSt=(t,col)=>{if(st){st.textContent=t;st.style.color=col||"";}};
  const ta=document.getElementById("kcMeasData");
  const d=kcMeasuredParse(ta?ta.value:"");
  if(!d){setSt("解析失败：需 ≥3 行数据；表头行自动识别 travel/camber/toe 列（或按此顺序无表头）",C.nodeFix);return;}
  const axis=S.axis||"front";
  if(!SIM.kcMeasured)SIM.kcMeasured={};
  SIM.kcMeasured[axis]=d;
  const rc=kcMeasuredRMS(axis,"cam"), rt=kcMeasuredRMS(axis,"toe");
  setSt("✓ 已载入"+(axis==="front"?"前轴":"后轴")+"实测曲线（"+d.travel.length+" 点） · "
    +"Camber RMS "+(rc===null?"—":rc.toFixed(3)+"°")
    +" · Toe RMS "+(rt===null?"—":rt.toFixed(3)+"°")
    +" → 轮跳图已叠画点划线（红色）",C.pathC);
  if(typeof drawPlots==="function")drawPlots();
}
function kcMeasuredClear(){
  const st=document.getElementById("kcMeasStatus");
  if(SIM.kcMeasured)delete SIM.kcMeasured[S.axis||"front"];
  if(st)st.textContent="已清除当前轴实测曲线 → 轮跳图恢复仿真/基准双线。",st.style.color="";
  if(typeof drawPlots==="function")drawPlots();
}
function buildKcMeasuredPanel(host){
  const b=sec(host,"K&C 台架对拍","RIG CORRELATION",true);
  const hint=E("div","eng-status");
  hint.textContent="导入台架实测轮跳曲线（travel, camber, toe），与仿真曲线同图叠画点划线，并给出重叠区间 RMS 偏差——仿真预测↔台架验证闭环（当前轴随左侧轴选择切换）。";
  b.appendChild(hint);
  const ta=E("textarea");ta.id="kcMeasData";ta.rows=5;
  ta.placeholder="CSV（可带表头）：\ntravel,camber,toe\n-40,-3.9,-0.2\n-20,-3.4,-0.1\n0,-2.0,0.05\n20,-0.6,0.2 ...";
  ta.style.cssText="width:calc(100% - 16px);margin:2px 8px;font:10px/1.4 ui-monospace,monospace;background:var(--well);color:var(--ink-2);border:1px solid var(--glass-bd);padding:4px;box-sizing:border-box";
  b.appendChild(ta);
  const row=E("div");row.style.cssText="display:flex;gap:3px;padding:3px 8px";
  const impBtn=E("button","eng-run");impBtn.id="kcMeasApply";impBtn.textContent="导入并叠画 IMPORT";impBtn.style.flex="2";
  impBtn.onclick=kcMeasuredApply;
  const clrBtn=E("button","eng-btn");clrBtn.textContent="清除 CLEAR";clrBtn.style.flex="1";
  clrBtn.onclick=kcMeasuredClear;
  row.appendChild(impBtn);row.appendChild(clrBtn);b.appendChild(row);
  const st=E("div","eng-status");st.id="kcMeasStatus";
  st.textContent="尚无实测曲线：粘入台架导出 CSV 后点导入。";
  b.appendChild(st);
}
function chassisPayload(){
  const f=S.front,r=S.rear;
  const halfF=Math.abs(f.hp.WC[0]),halfR=Math.abs(r.hp.WC[0]);
  const kwCurve=sw=>(sw&&sw.rows&&sw.rows.length>=2)
    ?{travel:sw.rows.map(q=>q.tr),kw:sw.rows.map(q=>q.kw)}:undefined;
  /* G29 轮胎工坊：自定义激活时注入 MF 参数与胎压（读 SIM.userTire，LS 已含
     胎压修正，p 为前轴胎压单值）；未激活时 undefined——JSON.stringify 丢弃
     undefined 键，payload 与未自定义时逐字节一致（回归安全）。vehicle 轴的
     tire_rim_w/tire_et 无条件注入，同样依赖"预设态无此键→undefined→JSON 丢弃" */
  const ut = (typeof SIM !== "undefined" && SIM.userTire) ? SIM.userTire : null;
  const _axTirePayload = (axle) => {
    const cal = (typeof SIM !== "undefined" && SIM) ? (axle === "front" ? SIM.tireCalibF : SIM.tireCalibR) : null;
    const uAx = (typeof SIM !== "undefined" && SIM) ? (axle === "front" ? SIM.userTireF : SIM.userTireR) : null;
    const sAx = (S[axle] && S[axle].tire && S[axle].tire.mf) ? S[axle].tire.mf : null;
    const src = cal || sAx || uAx;
    if (!src || typeof src !== "object" || !isFinite(src.Fy0)) return undefined;
    return { Fy0: src.Fy0, FzNom: src.FzNom, By: src.By, Cy: src.Cy, Ey: src.Ey, LS: src.LS, Cg: src.Cg, Ls: src.Ls, p: src.p };
  };
  const ft = _axTirePayload("front");
  const rt = _axTirePayload("rear");
  const thirdSpec = ax => (typeof heave3rdActive === "function" && heave3rdActive(ax)) ? {
    enabled: true,
    k_heave_n_mm: ax.heave3rd.kS,
    c_bump_ns_mm: ax.heave3rd.cB,
    c_reb_ns_mm: ax.heave3rd.cR,
    mr: ax.heave3rd.mr,
    gap_mm: ax.heave3rd.gapMm || 0
  } : undefined;
  return {
    vehicle:{
      wheelbase_mm:S.wb,mass_kg:S.mTotal,sprung_mass_kg:S.mSprung,hcg_mm:S.hcg,hs_mm:S.hs,
      front:{points:_engineSafePoints(f.hp),arch:_engineSafeArch(f.arch),camber_deg:f.cam0,toe_deg:f.toe0,
        /* M11（P12）：把本轴扫掠得到的外倾增益下发，引擎的 US 梯度才能含"侧倾→外倾→抓地"
           这一项；不下发则引擎缺省 0 ⇒ 耦合关闭 ⇒ 双端口径分叉（前端有、引擎无）。 */
        camber_gain_deg_per_25mm:(function(){ const v=sampleSweep(SIM.swF,0,"cg"); return isFinite(v)?v:0; })(),
        tire_radius:f.tire.R,tire_rim_w:f.tire.rimW,tire_et:f.tire.et,tire_width:f.tire.W,
        spring_rate:f.kS,spring_mass_kg:f.mS,unsprung_kg:f.mU,
        motion_ratio:SIM.mrRefF||0.75,
        kw_curve:kwCurve(SIM.swF),
        arb:{d:f.arb.d,wall:f.arb.wall||0,t:f.arb.t,dy:f.arb.dy,dz:f.arb.dz,G:f.arb.G},
        third_element:thirdSpec(f)},
      rear:{points:_engineSafePoints(r.hp),arch:_engineSafeArch(r.arch),camber_deg:r.cam0,toe_deg:r.toe0,
        camber_gain_deg_per_25mm:(function(){ const v=sampleSweep(SIM.swR,0,"cg"); return isFinite(v)?v:0; })(),
        tire_radius:r.tire.R,tire_rim_w:r.tire.rimW,tire_et:r.tire.et,tire_width:r.tire.W,
        spring_rate:r.kS,spring_mass_kg:r.mS,unsprung_kg:r.mU,
        motion_ratio:SIM.mrRefR||0.78,
        kw_curve:kwCurve(SIM.swR),
        arb:{d:r.arb.d,wall:r.arb.wall||0,t:r.arb.t,dy:r.arb.dy,dz:r.arb.dz,G:r.arb.G},
        third_element:thirdSpec(r)}
    },
    quasi:{gy:S.qs.gy,gx:S.qs.gx,aero_force_n:S.qs.aeroF,aero_bias:S.qs.aeroBias},
    travel:{fl:travelL(halfF,S.roll),fr:travelR(halfF,S.roll),
            rl:travelL(halfR,S.roll),rr:travelR(halfR,S.roll)},
    rack:S.rack,
    sweep:{min:CH.sweep.min,max:CH.sweep.max,n:CH.sweep.n},
    tire: ut ? { Fy0:ut.Fy0, FzNom:ut.FzNom, By:ut.By, Cy:ut.Cy, Ey:ut.Ey, LS:ut.LS, Cg:ut.Cg, p:ut.p } : undefined,
    front_tire: ft,
    rear_tire: rt
  };
}
function setChStatus(t,c){const e=document.getElementById("chStatus");if(e){e.textContent=t;e.style.color=c||C.txt3;}}
async function chassisRun(){
  if(!ENG.ok){setChStatus("未连接引擎 → 请先连接引擎（连接后整车分析走 /api/v3/chassis/*）",C.ela);return;}
  if(CH.busy)return;CH.busy=true;
  const runBtn=document.getElementById("chRun");if(runBtn)runBtn.textContent="求解中…";
  setChStatus("整车 "+CH.kcCase+" 求解中…（四角机制 + 准静态载荷）",C.txt2);
  const ep=CH.kcCase==="solve"?"solve":"kandc/"+CH.kcCase;
  try{
    const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),90000);
    const r=await fetch(ENG.url+"/api/v3/chassis/"+ep,
      {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(chassisPayload()),signal:ctl.signal});
    clearTimeout(to);
    if(!r.ok){const t=await r.text();throw new Error("HTTP "+r.status+" "+t.slice(0,140));}
    CH.result=await r.json();
    chassisRender();
  }catch(err){setChStatus("整车求解失败："+err.message,C.nodeFix);}
  finally{CH.busy=false;if(runBtn)runBtn.textContent="运行整车分析 RUN";}
}
function chassisRender(){
  const d=CH.result;if(!d)return;
  const box=document.getElementById("chResult");if(!box)return;
  box.innerHTML="";
  if(d.pose){
    /* 单点：四轮定位表 + 姿态 + 载荷 */
    const tb=E("table","hp");
    tb.innerHTML="<thead><tr><th>角</th><th>CAM°</th><th>TOE°</th><th>CAST°</th><th>KPI°</th><th>SCRUB</th><th>TRAIL</th><th>RC</th></tr></thead>";
    const tbb=E("tbody");
    ["FL","FR","RL","RR"].forEach(k=>{
      const m=d.pose[k]||{};
      const tr=E("tr");tr.appendChild(EH("td","n","<b>"+k+"</b>"));
      ["cam","toe","cast","kpi","scrub","trail","rc_h"].forEach(kk=>{
        const v=m[kk];const c=E("td","pose-cell");
        c.textContent=(v===null||v===undefined)?"--":Number(v).toFixed(2);
        tr.appendChild(c);
      });
      tbb.appendChild(tr);
    });
    tb.appendChild(tbb);box.appendChild(tb);
    const L=d.loads||{},att=d.attitude||{},fz=L.fz||{};
    const rows=[
      ["整车姿态","heave "+fmt(att.heave_mm,1)+"mm · roll "+fmt(att.roll_deg,2)+"° · pitch "+fmt(att.pitch_deg,2)+"°",C.pathC],
      ["稳态侧倾",""+fmt(L.roll_deg,2)+"° @ "+fmt(L.roll_grad_deg_per_g,2)+"°/g",C.knu],
      ["侧倾刚度","Kφ前 "+fmt(L.kphi_f,0)+" · 后 "+fmt(L.kphi_r,0)+" N·m/°（ARB 占 "+fmt(L.arb_share_f,1)+"/"+fmt(L.arb_share_r,1)+"%）",C.ela],
      ["前轴载荷转移","UNS "+fmt(L.dFz_u_f,0)+" + GEO "+fmt(L.dFz_geo_f,0)+" + ELA "+fmt(L.dFz_elas_f,0)+" = "+fmt(L.dFz_f_tot,0)+" N",C.tie],
      ["四轮接地载荷","FL "+fmt(fz.FL,0)+" · FR "+fmt(fz.FR,0)+" · RL "+fmt(fz.RL,0)+" · RR "+fmt(fz.RR,0)+" N",C.kp],
      ["TLLTD 前轴占比",""+fmt(L.tlltd_pct,1)+"%",(L.tlltd_pct>54)?C.nodeFix:((L.tlltd_pct<47)?C.ela:C.pathC)],
      /* 模态审计（2026-11-20 接线）：引擎侧把逐角刚度+ARB 变到 heave/roll/pitch/warp 基。
         warp = 单轮受扰时的抵抗（ARB 无贡献）；耦合比量化"加 ARB 让单轮工况变硬"。
         仅引擎在线时提供（前端本地路径无此分析），缺值时显示占位。 */
      ["模态审计","warp "+fmt(L.warp_rate_n_m,0)+" N/m · roll↔warp 耦合 "+fmt(L.mode_coupling_ratio,3),C.knu],
    ];
    rows.forEach(([lb,val,col])=>{
      const r2=E("div","ro");r2.appendChild(E("span",null,lb));
      const v2=E("b",null,val);if(col)v2.style.color=col;r2.appendChild(v2);box.appendChild(r2);
    });
    setChStatus("整车单点完成 · status="+d.status+" · "+d.ms.toFixed(1)+"ms"+(d.warnings&&d.warnings.length?"\n⚠ "+d.warnings.join("；"):""),C.pathC);
  } else if(d.curves){
    /* 扫掠：四轮 cam 曲线 + 增益 */
    const cv=document.getElementById("chPlot");
    const xk=d.case==="steer"?"rack":(d.case==="roll"?"roll_deg":"travel");
    const xs=d.curves[xk];
    if(cv&&xs&&xs.length){
      const ser=[];
      [["cam_FL",C.knu],["cam_FR",C.ela],["cam_RL",C.path],["cam_RR",C.kp]].forEach(([k,c])=>{
        if(!d.curves[k])return;ser.push({pts:xs.map((x,i)=>[x,d.curves[k][i]]),c:c,w:1.4});});
      plotXYMulti(cv,d.case+" 四轮外倾 CAMBER ← "+(d.case==="roll"?"roll [°]":(d.case==="steer"?"rack [mm]":"travel [mm]")),
        "°",ser,[xs[0],xs[xs.length-1]],null);
    }
    const gx=E("div");
    for(const k in (d.gains||{})){
      const r3=E("div","ro");r3.appendChild(E("span",null,k));r3.appendChild(E("b",null,String(d.gains[k])));gx.appendChild(r3);
    }
    box.appendChild(gx);
    setChStatus("整车 "+d.case+" 完成 · status="+d.status+" · "+d.ms.toFixed(1)+"ms"+(d.warnings&&d.warnings.length?"\n⚠ "+d.warnings.join("；"):""),C.pathC);
  } else {
    setChStatus("响应无 pose/curves 字段："+JSON.stringify(d).slice(0,120),C.nodeFix);
  }
}

/* Phase 2: 后端多目标全局约束优化客户端 (/api/v3/chassis/optimize) */
async function engineOptimize(opts){
  if(!ENG.ok) throw new Error("引擎未连接");
  const o=opts||{};
  const ax=o.axis||S.axis||"front";
  const st=S[ax];
  const cp=chassisPayload();
  const body={
    axis:ax,
    points:_engineSafePoints(st.hp),
    arch:_engineSafeArch(st.arch),
    tire_radius:st.tire.R,
    design:{camber_deg:st.cam0,toe_deg:st.toe0},
    vehicle:o.includeVehicle?cp.vehicle:null,
    brk_f:(typeof S.brkF==="number"&&isFinite(S.brkF))?S.brkF:undefined,
    variables:Array.isArray(o.variables)?o.variables:["RACK_Z","TRO_Z","LCA_F_Z","LCA_R_Z","UCA_F_Z","UCA_R_Z"],
    bounds:o.bounds||undefined,
    bound_mm:o.boundMm!=null?Number(o.boundMm):15,
    targets:o.targets||{bump_steer_deg_25:0.0},
    weights:o.weights||undefined,
    max_evals:o.maxEvals||140,
    n_pareto:o.nPareto||5
  };
  const ctl=typeof AbortController!=="undefined"?new AbortController():null;
  const to=ctl?setTimeout(()=>ctl.abort(),60000):null;
  try{
    const reqInit={method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
    if(ctl) reqInit.signal=ctl.signal;
    const r=await fetch(ENG.url+"/api/v3/chassis/optimize",reqInit);
    if(to)clearTimeout(to);
    if(!r.ok){const t=await r.text();throw new Error("HTTP "+r.status+" "+t.slice(0,140));}
    return await r.json();
  }finally{if(to)clearTimeout(to);}
}
if(typeof window!=="undefined") window.engineOptimize=engineOptimize;

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ ENG, engRow, engNum, setKcStatus, engineSyncTb, engineDisconnect, presetBushings, _ENGINE_DWB_KEYS, _engineSafePoints, _engineSafeArch, enginePayload, engineRender, bushCalibParse, bushCalibApply, bushCalibReset, buildBushingCalibPanel, buildEnginePanel, buildEngineResults, CH, buildChassisPanel, buildChassisResults, tireCalibParse, tireCalibSample, buildTireCalibPanel, kcMeasuredParse, kcMeasuredApply, kcMeasuredClear, buildKcMeasuredPanel, chassisPayload, setChStatus, chassisRender });
