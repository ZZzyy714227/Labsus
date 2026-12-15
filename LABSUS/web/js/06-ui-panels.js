"use strict";
/* ================================ 11. UI 控制面板构建 ================================ */
const PICK=[];
const UI={hover:null,selHP:null,drag:null,ro:{},sync:[],plots:[],syncBase:null};

function E(t,c,h){const e=document.createElement(t);if(c)e.className=c;if(h!==undefined)e.textContent=h;return e;} /* F-44（2026-08-30）：innerHTML→textContent，引擎响应入 DOM 不再有 XSS 面 */
function EH(t,c,html){const e=document.createElement(t);if(c)e.className=c;if(html!==undefined)e.innerHTML=html;return e;} /* G12（2026-08-31）：静态 UI 结构专用 innerHTML（代码内常量，非引擎数据）。F-44 的 E() 已改 textContent，含 <b>/<u>/<i> 静态标签的调用点必须走本函数，否则标签字面渲染成"乱码"。 */
/* G12：分组分隔线——用灰色小号字 + hairline 隔开面板内的逻辑组 */
function groupDiv(host,label){
  const d=E("div");
  d.style.cssText="display:flex;align-items:center;gap:8px;padding:6px 12px 2px;color:var(--ink-3);font:500 8px/1 var(--font-ui);letter-spacing:.16em;text-transform:uppercase;user-select:none";
  const l=E("span"); l.style.cssText="flex:1;height:1px;background:var(--hairline)";
  const r=E("span"); r.style.cssText="flex:1;height:1px;background:var(--hairline)";
  d.appendChild(l);d.appendChild(document.createTextNode(label));d.appendChild(r);
  host.appendChild(d);
}
function sec(host,zh,en,col,cls){
  const s=E("div","sec"+(col?" col":""));
  /* F-44/F-56：标题含语义 span（zh 高亮 + 折叠箭头 tg）——E() 已改 textContent，
     这里用节点组装（zh 是代码内静态文案，非引擎数据；en 同理） */
  const h=E("div","sh"+(cls?" "+cls:""));
  const zhEl=E("span","zh",zh); h.appendChild(zhEl);
  h.appendChild(document.createTextNode(en));
  const tg=E("span","tg"); h.appendChild(tg);
  const b=E("div","sb");
  h.onclick=()=>s.classList.toggle("col");
  s.appendChild(h);s.appendChild(b);host.appendChild(s);return b;
}
function rowSlider(b,zh,en,unit,min,max,step,get,set,dec){
  const r=E("div","ctl");
  r.appendChild(EH("label",null,zh+' <u>'+en+(unit?" ["+unit+"]":"")+'</u>'));
  const sl=E("input");sl.type="range";sl.min=min;sl.max=max;sl.step=step;
  const nb=E("input");nb.type="number";nb.step=step;
  r.appendChild(sl);r.appendChild(nb);b.appendChild(r);
  const flash=()=>{
    r.classList.add("just-chg");
    clearTimeout(r._chgT);
    r._chgT=setTimeout(()=>r.classList.remove("just-chg"),1200);
  };
  const push=v=>{
    const lo=typeof min==="function"?min():min, hi=typeof max==="function"?max():max;
    set(clamp(parseFloat(v),lo,hi));
    flash();
    if(typeof CONFIG_STORE!=="undefined"&&CONFIG_STORE&&!CONFIG_STORE.isSuspended()){
      if(en!=="WHEEL TRAVEL"&&en!=="BODY ROLL"&&en!=="FRONT RACK"&&en!=="TRAVEL AMP"&&en!=="FREQ"){
        CONFIG_STORE.scheduleAutoRecord("slider",zh,{coalesceKey:"slider:"+en});
      }
    }
  };
  sl.oninput=()=>push(sl.value);
  nb.onchange=()=>push(nb.value);
  nb.oninput=()=>{if(nb.value!=="")push(nb.value);};
  UI.sync.push(()=>{
    const v=get();
    const lo=typeof min==="function"?min():min, hi=typeof max==="function"?max():max;
    sl.min=lo;sl.max=hi;
    sl.title="范围 ["+fmt(lo,dec===undefined?1:dec)+" ~ "+fmt(hi,dec===undefined?1:dec)+"]"+(unit?" "+unit:"");
    if(document.activeElement!==sl)sl.value=v;
    if(document.activeElement!==nb)nb.value=fmt(v,dec===undefined?1:dec);
  });
  return r;
}
function rowSchemaSlider(host, schemaId, fallback){
  if(typeof PARAM_SCHEMA!=="undefined"&&PARAM_SCHEMA&&typeof PARAM_SCHEMA.uiSliderSpec==="function"){
    const sp=PARAM_SCHEMA.uiSliderSpec(schemaId);
    return rowSlider(host,sp.zh,sp.en,sp.unit,sp.min,sp.max,sp.step,sp.get,sp.set,sp.dec);
  }
  return fallback ? rowSlider(host, ...fallback) : null;
}
function rowBtns(b,list){
  const r=E("div","btnrow");
  list.forEach(it=>{const bt=E("button",it[3]||null,it[0]);bt.onclick=it[1];
    if(it[2])UI.sync.push(()=>bt.classList.toggle("on",!!it[2]()));
    r.appendChild(bt);});
  b.appendChild(r);return r;
}
function chkList(b,items){
  const g=E("div","grid2");
  items.forEach(it=>{
    const c=EH("div","chk",'<i></i><span>'+it[1]+'</span>');
    c.onclick=()=>{S.show[it[0]]=S.show[it[0]]?0:1;};
    g.appendChild(c);
    UI.sync.push(()=>c.classList.toggle("on",!!S.show[it[0]]));
  });
  b.appendChild(g);
}
const KPI_HINTS={
  roCG:"手册 ch05 · 外倾角增益（-0.7~-1.2 °/25mm）：压下车轮时负外倾增加补偿车身侧倾；上调 UCA 内点或降低 UCA 倾角可抑制过度增益。",
  roBS:"手册 ch05 · 跳动转向（|BS|<0.15 °/25mm）：横拉杆随动面与上下摆臂瞬心交会偏离所致；调节 RACK_Z 或 TRO_Z 使其与摆臂平面对齐即可消除。",
  roRC:"手册 ch11 · 侧倾中心高度（前 15~55mm / 后 30~80mm）：决定几何抗侧倾力矩分配；过低增大弹性侧倾，过高加剧 Jacking 抬升效应。",
  roAnti:"手册 ch02 · 抗点头/抗下蹲率：前轴用接地点→SVIC（制动）；后轴用轮心→SVIC 乘以 POWERTRAIN 后驱比（加速），过大 (>50%) 易在制动/开油凹凸引发悬架干涉。",
  roAck:"手册 ch09 · 阿克曼率（赛道车常用 30%~65%）：由主销后倾投影与转向臂 RACK→TRO 三角偏角决定，调大 RACK_Y 前置量或内移 TRO_X 可改变大小角差。",
  roArbSh:"手册 ch11 · 稳定杆侧倾刚度占比（推荐 25%~45%）：控制前后 TLLTD 横向载荷转移分配，前占比↑→不足转向↑；支持空心壁厚 arb.wall。",
  roUsGrad:"手册 ch12 · 不足转向梯度（+1~+3 °/g 稳态中性微不足转向）：综合前后轮胎侧偏差与侧倾转向/柔度转向，>0 为不足转向，<0 存在转向过度风险。",
  roQsRollGrad:"手册 ch12 · 整车侧倾梯度（Formula <0.8 °/g，GT3 <1.6 °/g）：由簧载侧倾力臂与总侧倾刚度比决定，调硬主弹簧 kS 或 ARB 直径可抑制。",
  roWarp:"手册 ch24 · 四角模态翘曲刚度：斜对角交叉受力能力，受前后轮端垂向刚度与稳定杆主导；过高会削弱高低路面的抓地随动。",
  roCompSteer:"手册 ch24 · 等效柔度转向：由 3D 衬套刚度矩阵（或标定 SIM.bushCalib）与六连杆静力平衡派生，增大纵向/外倾柔度会提升不足转向裕度。",
};
function ro(b,zh,en,unit,id,cls){
  const r=E("div","ro"+(cls?" "+cls:""));
  const tipText=KPI_HINTS[id];
  let sp;
  if(tipText){
    r.classList.add("has-tip");
    sp=E("span",null);
    sp.appendChild(EH("span","ro-lbl",zh+' <u>'+en+'</u>'));
    const q=E("button","kpi-q","?");
    q.type="button";q.title=tipText;
    q.onclick=ev=>{
      ev.stopPropagation();
      let tip=r.querySelector(".kpi-tip");
      if(tip){tip.remove();q.classList.remove("on");return;}
      tip=E("div","kpi-tip",tipText);
      r.appendChild(tip);q.classList.add("on");
    };
    sp.appendChild(q);
  }else{
    sp=EH("span",null,zh+' <u>'+en+'</u>');
  }
  r.appendChild(sp);
  const v=E("b",null,"--");r.appendChild(v);
  r.appendChild(E("i",null,unit||""));
  b.appendChild(r);UI.ro[id]=v;return v;
}
function setRO(id,txt,warn){const e=UI.ro[id];if(!e)return;e.textContent=txt;
  e.parentElement.classList.toggle("warn",!!warn);}

function buildVehiclePresetSection(host){
  const b = sec(host, "🏎️ 八大车型平台与弹射起步", "VEHICLE CLASS & LAUNCH");
  const row = E("div");
  row.style.cssText = "display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:4px 8px;";
  
  [
    ["formula",      "🏎️ FSAE"],
    ["formula_ev",   "⚡ EV矢量"],
    ["lmp_hybrid",   "🚀 LMP混动"],
    ["gt3",          "🏁 GT3赛道"],
    ["gt3_sport",    "🚗 GT3街道"],
    ["drift_v8",     "🔥 V8漂移"],
    ["baja",         "🏜️ Baja"],
    ["trophy_truck", "🦖 重卡7L"]
  ].forEach(([k, label]) => {
    const btn = E("button", "eng-btn veh-btn-tab");
    btn.dataset.veh = k;
    btn.textContent = label;
    btn.title = (VEHICLE_PRESETS[k] && VEHICLE_PRESETS[k].name) || k;
    btn.style.cssText = "min-width:0;font-size:9.5px;padding:4px 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
    if(S.vehicleType === k) btn.classList.add("on");
    btn.onclick = () => {
      loadVehiclePreset(k, { interactive: true, applyPowertrain: true, playStarter: true });
    };
    row.appendChild(btn);
  });
  b.appendChild(row);
  
  const desc = E("div");
  desc.id = "vehPresetDesc";
  desc.style.cssText = "font:9.5px var(--font-mono);color:var(--ink-2);padding:2px 8px 3px;line-height:1.3;";
  const curName = (VEHICLE_PRESETS[S.vehicleType]||{}).name || "";
  desc.textContent = "当前载入: " + curName;
  b.appendChild(desc);

  const ptLine = E("div");
  ptLine.id = "vehPowerDesc";
  ptLine.style.cssText = "font:9px var(--font-mono);color:var(--pri);padding:1px 8px;line-height:1.25;";
  b.appendChild(ptLine);

  const suspLine = E("div");
  suspLine.id = "vehSuspDesc";
  suspLine.style.cssText = "font:9px var(--font-mono);color:var(--ink-2);padding:1px 8px 4px;line-height:1.25;";
  b.appendChild(suspLine);

  const lRow = E("div");
  lRow.style.cssText = "display:flex;align-items:center;gap:6px;padding:2px 8px 3px;";
  const lLbl = E("span");
  lLbl.textContent = "🚀 起步弹射:";
  lLbl.style.cssText = "font:600 10px var(--font-ui);color:var(--ink);white-space:nowrap;";
  const lSel = E("select");
  lSel.id = "launchModeSelect";
  lSel.style.cssText = "flex:1;min-width:0;background:var(--bg-2);color:var(--ink);border:1px solid var(--line);border-radius:4px;font:10px var(--font-ui);padding:3px 5px;cursor:pointer;";
  if (typeof LAUNCH_MODES !== "undefined") {
    Object.values(LAUNCH_MODES).forEach(m => {
      const opt = E("option");
      opt.value = m.id;
      opt.textContent = m.name;
      lSel.appendChild(opt);
    });
  }
  lSel.value = S.launchMode || "f1_clutch_launch";
  lSel.onchange = () => {
    if (typeof VEHICLE_CLASSES !== "undefined") VEHICLE_CLASSES.setLaunchMode(lSel.value);
  };
  lRow.appendChild(lLbl);
  lRow.appendChild(lSel);
  b.appendChild(lRow);

  const lDesc = E("div");
  lDesc.id = "launchModeDesc";
  lDesc.style.cssText = "font:9px var(--font-ui);color:var(--ink-2);padding:1px 8px 6px;line-height:1.3;";
  b.appendChild(lDesc);

  if (typeof VEHICLE_CLASSES !== "undefined") VEHICLE_CLASSES.syncUI();
}

function buildLeft(){
  const host=document.getElementById("lp");
  host.innerHTML="";

  /* ═══════════════ GROUP 1: CORE — 车型 · 轴选择 · 几何输入 ═══════════════ */
  groupDiv(host,"CORE");
  buildVehiclePresetSection(host);

  let b=sec(host,"悬架底盘模块编辑","CHASSIS EDITOR");
  rowBtns(b,[["编辑前悬架 (FRONT)",()=>{S.axis='front'; UI.sync.forEach(f=>f());},()=>S.axis==='front'],
             ["编辑后悬架 (REAR)",()=>{S.axis='rear'; UI.sync.forEach(f=>f());},()=>S.axis==='rear']]);

  b=sec(host,"几何与转向输入","INPUT DRIVERS");
  rowSlider(b,"轮心垂向行程","WHEEL TRAVEL","mm",()=>S.trMin,()=>S.trMax,0.5,()=>S.travel,
    v=>{S.travel=v;S.exc="off";},1);
  rowSlider(b,"车身侧倾角","BODY ROLL","°",-5,5,0.1,()=>S.roll,v=>S.roll=v,2);
  rowSlider(b,"前轮转向位移","FRONT RACK","mm",-60,60,0.5,()=>S.rack,
    v=>{S.rack=v;SIM.dirtySweep=true;},1);
  rowSchemaSlider(b,"tieTrim",["单侧前束微调","TOE TRIM","mm",-15,15,0.1,()=>S[S.axis].tieTrim,v=>{S[S.axis].tieTrim=v;rebuild();},2]);

  /* ═══════════════ GROUP 2: TUNING — 求解 · 弹簧 · 阻尼 · ARB · 操稳 ═══════════════ */
  groupDiv(host,"TUNING");

  b=sec(host,"多体求解模式","SOLVER CONTROLS",false,"grn");
  /* G32 修复：切 RIG 时若路面激励仍为 none，台架点运行会纹丝不动（用户困惑点）
     → 自动给默认正弦激励（UI.sync 每帧会同步路面激励区块的 select 显示） */
  rowBtns(b,[["运动学 KIN",()=>{S.mode="kin";},()=>S.mode==="kin"],
             ["4-Post 台架 RIG",()=>{S.mode="rig";S.simT=0;if(S.road==="none")S.road="sine";},()=>S.mode==="rig"],
             ["准静态操稳 QS",()=>{S.mode="quasi";},()=>S.mode==="quasi"]]);
  rowBtns(b,[["运行 / 暂停",()=>{S.play=!S.play;},()=>S.play],
             ["复位 RESET",()=>{S.travel=0;S.roll=0;S.rack=0;rebuild();}]]);
  /* G32 修复：这两个滑杆原只写 S.excA/S.excF（仅 KIN 正弦消费）——RIG 模式下
     完全无效（台架激励走 S.rA/S.rF，roadSignal）。rig 时同步下发。 */
  rowSlider(b,"轮跳幅值","TRAVEL AMP","mm",0,75,1,()=>S.excA,v=>{S.excA=v;if(S.mode==="rig")S.rA=v;},0);
  rowSlider(b,"轮跳频率","FREQ","Hz",0.05,1.5,0.01,()=>S.excF,v=>{S.excF=v;if(S.mode==="rig")S.rF=v;},2);

  b=sec(host,"内置弹性与阻尼元件","SPRINGS & DAMPERS",false);
  rowSchemaSlider(b,"spring_kS",["主弹簧刚度","SPRING RATE","N/mm",15,260,5,()=>S[S.axis].kS,v=>{S[S.axis].kS=v;refreshDerived(false);},0]);
  rowSchemaSlider(b,"damper_cB",["压缩阻尼系数","BUMP DAMP","N·s/mm",0.5,35,0.5,()=>S[S.axis].cB,v=>S[S.axis].cB=v,1]);
  rowSchemaSlider(b,"damper_cR",["复原阻尼系数","REB DAMP","N·s/mm",0.5,40,0.5,()=>S[S.axis].cR,v=>S[S.axis].cR=v,1]);
  if(true){
    const dqChk=EH("div","chk",'<i></i><span>四象限非线表阻尼 (4Q Table)</span>');
    dqChk.style.margin="2px 10px 4px";
    dqChk.onclick=()=>{
      if(typeof damperForce4Q!=="function")return;
      SIM.damperTableOn=!SIM.damperTableOn;if(SIM.clickC==null)SIM.clickC=5;if(SIM.clickR==null)SIM.clickR=7;
    };
    UI.sync.push(()=>dqChk.classList.toggle("on",!!SIM.damperTableOn));
    b.appendChild(dqChk);
    rowSchemaSlider(b,"clickC",["压缩挡位","COMP CLICK","clk",0,11,1,()=>SIM.clickC!=null?SIM.clickC:5,v=>{SIM.clickC=Math.round(v);},0]);
    rowSchemaSlider(b,"clickR",["复原挡位","REB CLICK","clk",0,11,1,()=>SIM.clickR!=null?SIM.clickR:7,v=>{SIM.clickR=Math.round(v);},0]);
  }
  rowSchemaSlider(b,"tire_kT",["轮胎垂向刚度","TIRE RATE","N/mm",100,450,10,()=>S[S.axis].kT,v=>{S[S.axis].kT=v;refreshDerived(false);},0]);
  rowSchemaSlider(b,"corner_mS",["角簧上质量","SPRUNG MASS","kg",40,750,5,()=>S[S.axis].mS,v=>{S[S.axis].mS=v;refreshDerived(false);},0]);
  {
    const hWrap=E("div");
    hWrap.style.cssText="border-top:1px dashed rgba(148,163,184,0.22);margin-top:4px;padding-top:4px";
    const hChk=EH("div","chk",'<i></i><span>中央第 3 垂向/抗俯仰元件 (3RD HEAVE)</span>');
    hChk.style.margin="2px 10px 4px";
    const ensureH=st=>{
      if(!st.heave3rd)st.heave3rd={enabled:false,kS:120,cB:6,cR:8,mr:0.85,gapMm:0};
      return st.heave3rd;
    };
    hChk.onclick=()=>{
      const st=S[S.axis];
      if(st.arch==="direct")return;
      const h=ensureH(st); h.enabled=!h.enabled; refreshDerived(false);
    };
    const hSliders=E("div");
    rowSchemaSlider(hSliders,"heave3rd_kS",["3rd 垂向刚度","3RD HEAVE K","N/mm",0,400,5,()=>ensureH(S[S.axis]).kS,v=>{ensureH(S[S.axis]).kS=v;refreshDerived(false);},0]);
    rowSchemaSlider(hSliders,"heave3rd_cB",["3rd 压缩阻尼","3RD HEAVE CB","N·s/mm",0,40,0.5,()=>ensureH(S[S.axis]).cB,v=>{ensureH(S[S.axis]).cB=v;},1]);
    rowSchemaSlider(hSliders,"heave3rd_cR",["3rd 复原阻尼","3RD HEAVE CR","N·s/mm",0,50,0.5,()=>ensureH(S[S.axis]).cR,v=>{ensureH(S[S.axis]).cR=v;},1]);
    rowSchemaSlider(hSliders,"heave3rd_mr",["3rd 杠杆比","3RD HEAVE MR","",0.2,1.6,0.02,()=>ensureH(S[S.axis]).mr,v=>{ensureH(S[S.axis]).mr=v;refreshDerived(false);},2]);
    rowSchemaSlider(hSliders,"heave3rd_gapMm",["3rd 介入间隙","3RD GAP","mm",0,25,1,()=>ensureH(S[S.axis]).gapMm||0,v=>{ensureH(S[S.axis]).gapMm=v;refreshDerived(false);},0]);
    const hHint=E("div","eng-status");
    hHint.textContent="直连减振架构不支持中央第 3 元件（仅推/拉杆摇臂可用）。";
    hWrap.appendChild(hChk); hWrap.appendChild(hSliders); hWrap.appendChild(hHint);
    b.appendChild(hWrap);
    UI.sync.push(()=>{
      const st=S[S.axis], isDir=st.arch==="direct", h=ensureH(st);
      if(isDir && h.enabled) h.enabled=false;
      hChk.style.display=isDir?"none":"";
      hHint.style.display=isDir?"":"none";
      hChk.classList.toggle("on", !isDir && !!h.enabled);
      hSliders.style.display=(!isDir && h.enabled)?"":"none";
    });
  }
  
  b=sec(host,"横向稳定杆 (ARB)","ANTI-ROLL BAR",true);
  rowSchemaSlider(b,"arb_d",["稳定杆直径 (0=拆除)","ARB DIA","mm",0,45,0.5,()=>S[S.axis].arb.d,v=>{S[S.axis].arb.d=v;SIM.dirtySweep=true;refreshDerived(false);},1]);
  rowSchemaSlider(b,"arb_wall",["空心壁厚 (0=实心)","ARB WALL","mm",0,12,0.5,()=>S[S.axis].arb.wall||0,v=>{S[S.axis].arb.wall=Math.min(v,Math.max(0,(S[S.axis].arb.d||0)*0.45));SIM.dirtySweep=true;refreshDerived(false);},1]);
  rowSchemaSlider(b,"arb_t",["稳定杆连杆位置比","ARB LINK POS","-",0.25,0.92,0.01,()=>S[S.axis].arb.t,v=>{S[S.axis].arb.t=v;SIM.dirtySweep=true;},2]);
  rowSchemaSlider(b,"arb_dy",["稳定杆纵向偏置","ARB OFFSET Y","mm",-60,180,2,()=>S[S.axis].arb.dy,v=>{S[S.axis].arb.dy=v;SIM.dirtySweep=true;},0]);
  rowSchemaSlider(b,"arb_dz",["稳定杆高度偏置","ARB OFFSET Z","mm",40,300,2,()=>S[S.axis].arb.dz,v=>{S[S.axis].arb.dz=v;SIM.dirtySweep=true;},0]);

  {
    const bo=sec(host,"硬点运动学优化","KINEMATIC OPTIMIZER",true,"purp");
    const optOut=E("div","eng-status"); optOut.id="optOut";
    optOut.textContent="给定目标 Roll Center 与 Camber Gain，在边界内坐标轮换消除 Bump Steer。";
    bo.appendChild(optOut);
    let tgtRc=null, tgtCg=null, boundMm=15;
    rowSlider(bo,"最大硬点变动界","OPT BOUND","mm",3,25,1,()=>boundMm,v=>{boundMm=Math.round(v);},0);
    rowSlider(bo,"目标侧倾中心高","TARGET RC H","mm",-20,100,2,()=>tgtRc!=null?tgtRc:(SIM.mFR&&SIM.mFR.rcH!=null?SIM.mFR.rcH:30),v=>{tgtRc=v;},0);
    rowSlider(bo,"目标外倾角增益","TARGET CAM GAIN","°/25",-2.0,0.0,0.05,()=>tgtCg!=null?tgtCg:-0.9,v=>{tgtCg=v;},2);
    const paretoBox=E("div"); paretoBox.id="optPareto";
    paretoBox.style.cssText="display:flex;flex-wrap:wrap;gap:3px;padding:2px 8px";
    bo.appendChild(paretoBox);
    rowBtns(bo,[
      ["寻优 OPTIMIZE",()=>{
        if(typeof OPTIMIZER==="undefined"){optOut.textContent="OPTIMIZER 未加载";return;}
        const ax=S.axis||"front";
        const curCg=(SIM.swF&&ax==="front"?sampleSweep(SIM.swF,0,"cg"):null);
        const rcT=(tgtRc!=null)?tgtRc:(S[ax]&&SIM.mFR&&SIM.mFR.rcH!=null?SIM.mFR.rcH:30);
        const cgT=(tgtCg!=null)?tgtCg:(curCg!=null&&isFinite(curCg)?curCg:-0.9);
        const res=OPTIMIZER.optimize({axis:ax,boundMm:boundMm,target:{bs:0,rcH:rcT,cg:cgT}});
        if(!res.ok){optOut.textContent="寻优失败："+(res.reason||"几何约束不合法");return;}
        paretoBox.innerHTML="";
        const dStr=Object.entries(res.deltas).filter(([,v])=>Math.abs(v)>=0.05).map(([k,v])=>k+(v>=0?"+":"")+v.toFixed(1)).join(" ");
        optOut.textContent=`[${ax}] BS ${res.initial.bs.toFixed(3)}→${res.best.bs.toFixed(3)}° · RC ${res.initial.rcH0.toFixed(1)}→${res.best.rcH0.toFixed(1)}mm · (${res.evals}次/${res.elapsedMs}ms) ${dStr}`;
        if(typeof rebuild==="function") rebuild();
      },null,"hl"],
      ["后端全局 GLOBAL",async()=>{
        if(!ENG.ok||typeof engineOptimize!=="function"){
          optOut.textContent="后端全局多目标寻优需连接 Python 引擎 (:8001)，未连接请先点右侧「寻优 OPTIMIZE」。";
          return;
        }
        const ax=S.axis||"front";
        const snap=typeof OPTIMIZER!=="undefined"?OPTIMIZER.captureSnapshot(ax):null;
        const curCg=(SIM.swF&&ax==="front"?sampleSweep(SIM.swF,0,"cg"):null);
        const rcT=(tgtRc!=null)?tgtRc:(S[ax]&&SIM.mFR&&SIM.mFR.rcH!=null?SIM.mFR.rcH:30);
        const cgT=(tgtCg!=null)?tgtCg:(curCg!=null&&isFinite(curCg)?curCg:-0.9);
        optOut.textContent=`[${ax}] Python 引擎多目标全局寻优中…`;
        try{
          const res=await engineOptimize({axis:ax,boundMm:boundMm,includeVehicle:true,
            targets:{bump_steer_deg_25:0,rc_h_mm:rcT,camber_gain_deg_25:cgT}});
          if(res.status!=="VALID"){optOut.textContent="全局寻优失败："+(res.warnings||[]).join("; ");return;}
          if(res.best_points) Object.keys(res.best_points).forEach(k=>{if(Array.isArray(S[ax].hp[k]))S[ax].hp[k]=res.best_points[k].slice();});
          if(typeof refreshDerived==="function")refreshDerived(false);
          if(typeof rebuild==="function")rebuild();
          if(typeof UI!=="undefined"&&Array.isArray(UI.sync))UI.sync.forEach(f=>f());
          paretoBox.innerHTML="";
          (res.pareto||[]).forEach(c=>{
            const b1=E("button","eng-btn");
            b1.textContent=`${c.label} BS:${Number(c.metrics.bump_steer_deg_25||0).toFixed(2)} RC:${Number(c.metrics.rc_h_mm||0).toFixed(0)}`;
            b1.onclick=()=>{
              if(!snap)return;
              Object.keys(snap.hp).forEach(k=>{if(Array.isArray(S[ax].hp[k]))S[ax].hp[k]=snap.hp[k].slice();});
              Object.entries(c.variables||{}).forEach(([vn,val])=>{
                const parts=vn.split("_");const ci={X:0,Y:1,Z:2}[parts.pop()];const hk=parts.join("_");
                if(ci!=null&&Array.isArray(S[ax].hp[hk]))S[ax].hp[hk][ci]=val;
              });
              if(typeof refreshDerived==="function")refreshDerived(false);
              if(typeof rebuild==="function")rebuild();
            };
            paretoBox.appendChild(b1);
          });
          optOut.textContent=`[${ax} 后端帕累托×${(res.pareto||[]).length}] BS ${Number(res.before_metrics.bump_steer_deg_25||0).toFixed(3)}→${Number(res.after_metrics.bump_steer_deg_25||0).toFixed(3)}° · ${res.ms.toFixed(0)}ms`;
        }catch(err){optOut.textContent="全局寻优异常："+err.message;}
      }],
      ["还原 UNDO",()=>{
        if(typeof OPTIMIZER==="undefined")return;
        const r=OPTIMIZER.getLastResult();
        if(r&&r.baselineSnap&&OPTIMIZER.restoreSnapshot(r.baselineSnap)){
          optOut.textContent="已还原寻优前硬点坐标。";
          if(typeof rebuild==="function") rebuild();
        }
      }],
      ["存方案 SAVE",()=>{
        if(typeof OPTIMIZER==="undefined")return;
        const r=OPTIMIZER.saveToSetup();
        optOut.textContent=r&&r.ok?("已保存："+r.msg):"保存方案失败";
        if(typeof renderSetupPanel==="function") renderSetupPanel();
      }]
    ]);
  }

  b=sec(host,"准静态操稳工况输入","QUASI-STATIC",true,"amb");
  rowSchemaSlider(b,"qs_gy",["侧向加速度","LATERAL ACC","g",-1.8,1.8,0.05,()=>S.qs.gy,v=>{S.qs.gy=v;simulate(0.016);},2]);
  rowSchemaSlider(b,"qs_gx",["纵向加速度","LONG ACC","g",-1.5,1.5,0.05,()=>S.qs.gx,v=>{S.qs.gx=v;simulate(0.016);},2]);
  rowSchemaSlider(b,"aeroF",["气动总下压力","AERO DOWNFORCE","N",0,8000,50,()=>S.qs.aeroF,v=>{S.qs.aeroF=v;simulate(0.016);},0]);
  rowSchemaSlider(b,"aeroBias",["气动前轴分配比","AERO FRONT BIAS","-",0.25,0.70,0.01,()=>S.qs.aeroBias,v=>{S.qs.aeroBias=v;simulate(0.016);},2]);
  rowSchemaSlider(b,"mTotal",["整车总质量","TOTAL MASS","kg",150,2400,10,()=>S.mTotal,v=>{S.mTotal=v;refreshDerived(false);},0]);
  rowSchemaSlider(b,"mSprung",["簧载总质量","SPRUNG MASS","kg",100,2200,10,()=>S.mSprung,v=>{S.mSprung=v;refreshDerived(false);},0]);
  {
    const aeroChk=EH("div","chk",'<i></i><span>启用赛车 Aero Map (Rake/Stall/CoP)</span>');
    aeroChk.style.margin="4px 10px";
    const isAeroMapOn=()=>!!((S.qs.geStallMm||0)>0 || (S.qs.aeroRakeClPer10mm||0)!==0 || (S.qs.aeroCopRakePer10mm||0)!==0);
    aeroChk.onclick=()=>{
      if(!isAeroMapOn()){
        S.qs.geStallMm=28; S.qs.aeroRakeClPer10mm=0.06;
        S.qs.aeroCopRakePer10mm=0.04; S.qs.aeroCopHeavePer10mm=0.015; S.qs.aeroCdClGain=0.12;
      }else{
        S.qs.geStallMm=0; S.qs.aeroRake0Mm=0; S.qs.aeroRakeClPer10mm=0;
        S.qs.aeroCopRakePer10mm=0; S.qs.aeroCopHeavePer10mm=0; S.qs.aeroCdClGain=0;
      }
      UI.sync.forEach(fn=>fn()); simulate(0.016);
    };
    UI.sync.push(()=>aeroChk.classList.toggle("on",isAeroMapOn()));
    b.appendChild(aeroChk);
  }
  rowSchemaSlider(b,"geStallMm",["底盘失速高度 STALL","AERO STALL","mm",0,60,2,()=>S.qs.geStallMm||0,v=>{S.qs.geStallMm=v;simulate(0.016);},0]);
  rowSchemaSlider(b,"aeroRakeClPer10mm",["Rake Cl 灵敏度","RAKE CL /10mm","-/10mm",-0.5,1.5,0.01,()=>S.qs.aeroRakeClPer10mm||0,v=>{S.qs.aeroRakeClPer10mm=v;simulate(0.016);},2]);
  rowSchemaSlider(b,"aeroCopRakePer10mm",["压心 CoP/Rake 迁移","COP RAKE","-/10mm",-0.25,0.25,0.005,()=>S.qs.aeroCopRakePer10mm||0,v=>{S.qs.aeroCopRakePer10mm=v;simulate(0.016);},3]);
  rowSchemaSlider(b,"aeroCopHeavePer10mm",["压心 CoP/Heave 迁移","COP HEAVE","-/10mm",-0.25,0.25,0.005,()=>S.qs.aeroCopHeavePer10mm||0,v=>{S.qs.aeroCopHeavePer10mm=v;simulate(0.016);},3]);
  rowSchemaSlider(b,"aeroCdClGain",["诱导阻力耦合 Cd/Cl","INDUCED CD","-",-0.5,1.0,0.02,()=>S.qs.aeroCdClGain||0,v=>{S.qs.aeroCdClGain=v;simulate(0.016);},2]);

  b=sec(host,"Baseline 基准快照","BASELINE SNAPSHOT",true,"amb");
  rowBtns(b,[["快照基准线 SAVE",()=>{takeBaselineSnapshot();buildRight();},null,"hl"],
             ["清除基准线 CLEAR",()=>{clearBaselineSnapshot();buildRight();},null,"danger"]]);

  /* ═══════════════ GROUP 3: ADVANCED — 引擎 · 台架 · 硬点 · 图层 ═══════════════ */
  groupDiv(host,"ADVANCED");

  /* M9（T1-1）：灵敏度扫描排在分析组最前——它是"先调哪个杠杆"的入口，
     后面那些（引擎 K&C / 台架对拍 / 轮胎标定）都是单点验证工具。 */
  buildSensitivityPanel(host);
  buildSens2Panel(host);
  buildSetupPanel(host);
  buildEnginePanel(host);
  buildChassisPanel(host);
  buildTireCalibPanel(host);
  buildKcMeasuredPanel(host);
  buildBushingCalibPanel(host);
  buildTrackPanel(host);
  buildPersistencePanel(host);
  buildSystemShowPanel(host);

  b=sec(host,"4-Post 台架路面激励","4-POST RIG PROFILE",true);
  const roadSel=E("div","ctl");
  roadSel.innerHTML='<label>路面输入信号 <u>ROAD INPUT</u></label>';
  const sel=E("select");
  [["none","平整路面 (NONE)"],["step","阶跃冲击 (STEP)"],["sine","连续正弦 (SINE)"],["pulse","单次脉冲 (PULSE)"],["isoA","ISO 8608 · A 级 很好"],["isoB","ISO 8608 · B 级 好"],["isoC","ISO 8608 · C 级 一般"],["isoD","ISO 8608 · D 级 差"],["isoE","ISO 8608 · E 级 很差"],["isoF","ISO 8608 · F 级 极差"],["chirp","扫频激励 (CHIRP)"],["rand","随机粗糙路面 (RAND)"]].forEach(it=>{
    const opt=E("option",null,it[1]);opt.value=it[0];sel.appendChild(opt);
  });
  sel.onchange=()=>{ const v=sel.value;
    /* ISO 8608 选项把路面等级编码在值里（isoA~isoH）*/ 
    if(v.indexOf("iso")===0){ S.road="iso"; S.roadCls=v.slice(3); }
    else { S.road=v; } };
  roadSel.appendChild(sel);b.appendChild(roadSel);
  UI.sync.push(()=>{sel.value=S.road;});
  rowSlider(b,"路面位移幅值","ROAD AMP","mm",1,40,1,()=>S.rA,v=>S.rA=v,0);
  rowSlider(b,"路面输入频率","ROAD FREQ","Hz",0.2,8.0,0.1,()=>S.rF,v=>S.rF=v,1);
  rowSlider(b,"车速 (ISO 用)","SPEED","m/s",5,60,1,()=>S.roadV,v=>S.roadV=v,1);
  const isoNote=E("div","eng-status"); isoNote.id="isoNote";
  isoNote.textContent="ISO 8608 模式：幅值由路面等级谱决定（不受 ROAD AMP 影响）；后轴按轮距/车速延迟 L/v。";
  b.appendChild(isoNote);
  UI.sync.push(()=>{ if(S.road!=="iso") return; const cls="iso"+(S.roadCls||"A");
    const el=document.getElementById("isoNote");
    if(el){ const r=isoRmsMm(S.roadCls||"A"); const lag=isoLag("rear");
      el.textContent=`ISO 8608 ${S.roadCls||"A"} 级：目标谱 RMS ${r.toFixed(2)} mm（标准带 0.011~2.83 cycle/m，w=2）· `
        + `车速 ${(S.roadV||20).toFixed(0)} m/s · 后轴延迟 ${(lag*1000).toFixed(0)} ms`; } });

  /* Phase C（2026-11-19）：垂向 ride 测试台。跑的是真 15-DOF 内核（四轮独立路面
     `env.rig`），不是下面的单角台架——台架没有簧下质量，测不到轮跳模态。 */
  b=sec(host,"垂向 ride 测试台","RIDE BENCH",true);
  const rbOut=E("div","eng-status"); rbOut.id="rideOut";
  rbOut.textContent="点下面任一测试：跑真 15-DOF 内核，输出绝对量指标（阶跃 T63/超调、扫频共振、脉冲衰减、随机路面 RMS）。";
  b.appendChild(rbOut);
  const runRide=(kind)=>{
    if(typeof RIDE_BENCH==="undefined"){ rbOut.textContent="RIDE_BENCH 未加载"; return; }
    rbOut.textContent="运行中…（" + kind + "）";
    setTimeout(()=>{
      let r;
      try { r=RIDE_BENCH.run(kind,{}); }
      catch(e){ rbOut.textContent="失败："+e.message; return; }
      const m=r.metrics; let s="";
      if(kind==="step") s=`阶跃 ${r.spec.ampMm} mm：稳态 ${m.steadyMm.toFixed(2)} mm · T63 ${m.t63Ms.toFixed(0)} ms · 超调 ${m.overshootPct.toFixed(1)}% · 稳定 ${m.settleMs.toFixed(0)} ms`;
      else if(kind==="sweep") s=`扫频：共振 ${m.peakFreqHz} Hz · 传递率 ${m.peakTrans.toFixed(2)} · ζ≈${isFinite(m.zeta)?m.zeta.toFixed(2):"—"}`;
      else if(kind==="impulse") s=`脉冲：主频 ${m.dominantFreqHz.toFixed(1)} Hz · 包络衰减比 ${m.decayRatio.toFixed(3)} · 衰减到 5% ${m.decayTo5PctMs.toFixed(0)} ms`;
      else if(kind==="random") s=`随机路面 ${r.spec.isoClass} 级：车身 RMS ${m.bodyRmsMm.toFixed(2)} mm · 峰值 ${m.bodyPeakMm.toFixed(2)} mm · 轮荷 RMS ${m.loadRmsN.toFixed(0)} N`;
      else s=`自由衰减：主频 ${m.dominantFreqHz.toFixed(2)} Hz`;
      rbOut.textContent=s+"　（数据已存，可导出 CSV）";
    },10);
  };
  rowBtns(b,[["阶跃 STEP",()=>runRide("step")],["扫频 SWEEP",()=>runRide("sweep")],
             ["脉冲 IMPULSE",()=>runRide("impulse")],["随机 RANDOM",()=>runRide("random")]]);
  rowBtns(b,[["导出 CSV",()=>{ if(typeof RIDE_BENCH!=="undefined"&&RIDE_BENCH.last) RIDE_BENCH.download(RIDE_BENCH.last); },null,"hl"]]);

  /* Phase D + A2：多核并发三层对比 A / B / C（静态 K&C + 动态 Ride + 受控赛道 + 参数 Diff） */
  b=sec(host,"三层对比 A / B / C","COMPARE A / B / C",true);
  const cmpOut=E("div","eng-status"); cmpOut.id="cmpOut";
  cmpOut.textContent="改完底盘 →「采集 A」→ 再改 →「采集 B / C」→「并发对比」。重仿真在 Web Workers 多核并发运行，不冻结主线程。";
  b.appendChild(cmpOut);
  const cmpDiffBox=E("div","eng-status"); cmpDiffBox.id="cmpDiffBox"; cmpDiffBox.style.display="none";
  b.appendChild(cmpDiffBox);
  const cmpTbl=E("table","hp"); cmpTbl.id="cmpTbl"; b.appendChild(cmpTbl);
  const renderCmpMulti=(d)=>{
    cmpTbl.textContent="";
    if(!d){ cmpOut.textContent="请至少采集 2 个方案（A / B / C）"; cmpDiffBox.style.display="none"; return; }
    const head=E("thead"), hr=E("tr");
    hr.appendChild(E("th",null,"层")); hr.appendChild(E("th",null,"指标"));
    d.labels.forEach((l,i)=>hr.appendChild(E("th",null,l+(i===0?"（基准）":""))));
    d.labels.slice(1).forEach(l=>hr.appendChild(E("th",null,l+" Δ%")));
    head.appendChild(hr); cmpTbl.appendChild(head);
    const body=E("tbody");
    d.rows.forEach(r=>{
      const tr=E("tr");
      tr.appendChild(E("td",null,r.layer));
      tr.appendChild(E("td",null,r.name+(r.unit?" ("+r.unit+")":"")));
      r.cells.forEach(c=>tr.appendChild(E("td",null,String(c.raw))));
      r.pcts.slice(1).forEach(p=>{
        const td=E("td",null,p===null?"—":(p>0?"+":"")+p.toFixed(2)+"%");
        if(p!==null&&Math.abs(p)>0.1) td.className="hl";
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    cmpTbl.appendChild(body);
    const n=d.rows.filter(r=>r.pcts.some(p=>p!==null&&Math.abs(p)>0.1)).length;
    cmpOut.textContent=d.labels.map((l,i)=>`${l}=${d.hashes[i]}`).join(" · ")+` · ${d.rows.length} 项指标，${n} 项差异 >0.1%`;
    if(d.paramDiffs&&d.paramDiffs.length){
      cmpDiffBox.style.display="";
      cmpDiffBox.textContent="参数差异：" + d.paramDiffs.map(pd=>`[${pd.targetLabel} vs ${pd.baseLabel}] ${pd.summary}`).join(" | ");
    } else {
      cmpDiffBox.style.display="none";
    }
  };
  const captureSlotAction=(slot)=>{
    if(typeof COMPARE==="undefined"){cmpOut.textContent="COMPARE 未加载";return;}
    if(typeof COMPARE.captureAsync==="function"&&typeof LABSUS_WORKERS!=="undefined"){
      cmpOut.textContent=`正在后台并发采集方案 ${slot}…`;
      COMPARE.captureAsync(slot).then(r=>{
        cmpOut.textContent=`已采集 ${slot}：${r.hash}（${r.preset}）`;
      }).catch(e=>{
        cmpOut.textContent=`采集 ${slot} 失败：`+(e&&e.message?e.message:e);
      });
      return;
    }
    const r=COMPARE.capture(slot);
    cmpOut.textContent=`已采集 ${slot}：${r.hash}（${r.preset}）`;
  };
  rowBtns(b,[
    ["采集 A",()=>captureSlotAction("A")],
    ["采集 B",()=>captureSlotAction("B")],
    ["采集 C",()=>captureSlotAction("C")],
    ["并发对比",()=>{
      if(typeof COMPARE==="undefined"){cmpOut.textContent="COMPARE 未加载";return;}
      const active=["A","B","C"].filter(k=>COMPARE.slots&&COMPARE.slots[k]);
      if(active.length<2){cmpOut.textContent="请先至少采集 2 个方案（A/B/C）";return;}
      if(typeof COMPARE.compareMultiAsync==="function"){
        cmpOut.textContent=`正在通过多核 Worker 并发对比 ${active.join(" / ")}…`;
        COMPARE.compareMultiAsync(active,{includeCapability:false}).then(res=>{
          if(!res||!res.diff){cmpOut.textContent="对比数据为空";return;}
          renderCmpMulti(Object.assign({},res.diff,{paramDiffs:res.paramDiffs}));
          if(res.backend) cmpOut.textContent+=` (${res.backend})`;
        }).catch(e=>{
          const d=COMPARE.diffSlots?COMPARE.diffSlots(active):null;
          renderCmpMulti(d);
        });
      } else {
        const d=COMPARE.diffSlots?COMPARE.diffSlots(active):null;
        renderCmpMulti(d);
      }
    }]
  ]);
  rowBtns(b,[["导出对比 CSV",()=>{
    if(typeof COMPARE==="undefined") return;
    const d=(COMPARE.diffSlots?COMPARE.diffSlots(["A","B","C"]):null)||COMPARE.diff();
    if(!d){ cmpOut.textContent="请先至少采集 2 个方案"; return; }
    const csv=(typeof COMPARE.toCsvMulti==="function"&&d.labels)?COMPARE.toCsvMulti(d):COMPARE.toCsv(COMPARE.diff());
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
    const a2=document.createElement("a");
    a2.href=URL.createObjectURL(blob); a2.download="compare_"+Date.now()+".csv"; a2.click();
    setTimeout(()=>URL.revokeObjectURL(a2.href),1000);
  },null,"hl"]]);

  /* ── 线 C · C1（2026-11-19）：方案库 N 方案对比 ────────────────────
     A/B 两槽只够"改一下看一眼"。方案库（SETUPS，localStorage，12 条）能存住
     多套底盘，这里一次性把库里的方案逐条灌入 → 跑三层台 → 并排。
     ⚠ 必须刷新几何（rebuild/refreshDerived），否则 SIM 还是上一个方案的 LUT。 */
  b=sec(host,"方案库对比","SCHEME LIBRARY",true);
  const schOut=E("div","eng-status"); schOut.id="schOut";
  schOut.textContent="在「方案库」里存几套底盘，这里一键并排（基准列 = 列表最上面那条）。";
  b.appendChild(schOut);
  const schTbl=E("table","hp"); schTbl.id="schTbl"; b.appendChild(schTbl);
  if(typeof COMPARE!=="undefined" && typeof COMPARE.setRefreshHook==="function"){
    COMPARE.setRefreshHook(()=>{
      try{ if(typeof rebuild==="function") rebuild(); }catch(e){}
      try{ if(typeof refreshDerived==="function") refreshDerived(true); }catch(e){}
    });
  }
  const renderMulti=(d)=>{
    schTbl.textContent="";
    if(!d){ schOut.textContent="方案库至少要有 2 套方案"; return; }
    const head=E("thead"), hr=E("tr");
    hr.appendChild(E("th",null,"层")); hr.appendChild(E("th",null,"指标"));
    d.labels.forEach((l,i)=>hr.appendChild(E("th",null,l+(i===0?"（基准）":""))));
    d.labels.slice(1).forEach(l=>hr.appendChild(E("th",null,l+" Δ%")));
    head.appendChild(hr); schTbl.appendChild(head);
    const body=E("tbody");
    d.rows.forEach(r=>{
      const tr=E("tr");
      tr.appendChild(E("td",null,r.layer));
      tr.appendChild(E("td",null,r.name+(r.unit?" ("+r.unit+")":"")));
      r.cells.forEach(c=>tr.appendChild(E("td",null,String(c.raw))));
      r.pcts.slice(1).forEach(p=>{
        const td=E("td",null,p===null?"—":(p>0?"+":"")+p.toFixed(2)+"%");
        if(p!==null&&Math.abs(p)>1) td.className="hl";
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    schTbl.appendChild(body);
    const n=d.rows.filter(r=>r.pcts.some(p=>p!==null&&Math.abs(p)>1)).length;
    schOut.textContent=`${d.labels.length} 套方案 · ${d.rows.length} 项指标 · ${n} 项差异 >1%`;
  };
  rowBtns(b,[
    ["存为方案",()=>{
      const nm=prompt("方案名（存进方案库，可对比 N 套）","方案 "+(SETUPS.list.length+1));
      if(nm===null) return;
      const r=setupSaveCurrent(nm);
      schOut.textContent=r.ok?r.msg:"保存失败："+r.msg;
    }],
    ["对比方案库",()=>{
      if(typeof COMPARE==="undefined"){ schOut.textContent="COMPARE 未加载"; return; }
      setupListLoad();
      const list=SETUPS.list.slice(0,6);           // 最多 6 列，再多表就糊了
      if(list.length<2){ schOut.textContent="方案库至少要有 2 套方案"; return; }
      if(typeof COMPARE.compareMultiAsync==="function"){
        schOut.textContent="正在多核并发对比 "+list.length+" 套方案（每套跑三层台）…";
        COMPARE.compareMultiAsync(list,{includeCapability:false}).then(res=>{
          renderMulti(res&&res.diff?res.diff:null);
          if(res&&res.paramDiffs&&res.paramDiffs.length){
            schOut.textContent+=" | 参数差异："+res.paramDiffs.map(pd=>`[${pd.targetLabel}] ${pd.summary}`).join("；");
          }
        }).catch(()=>{
          const recs=[];
          for(const r of list) recs.push(COMPARE.captureScheme(r, r.name));
          renderMulti(COMPARE.diffMulti(recs));
        });
      } else {
        schOut.textContent="正在采集 "+list.length+" 套方案（每套跑三层台）…";
        setTimeout(()=>{
          const recs=[];
          for(const r of list) recs.push(COMPARE.captureScheme(r, r.name));
          renderMulti(COMPARE.diffMulti(recs));
        },10);
      }
    }]
  ]);
  rowBtns(b,[["导出多方案 CSV",()=>{
    if(typeof COMPARE==="undefined") return;
    setupListLoad();
    const list=SETUPS.list.slice(0,6);
    if(list.length<2){ schOut.textContent="方案库至少要有 2 套方案"; return; }
    const recs=list.map(r=>COMPARE.captureScheme(r, r.name));
    const csv=COMPARE.toCsvMulti(COMPARE.diffMulti(recs));
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
    const a2=document.createElement("a");
    a2.href=URL.createObjectURL(blob); a2.download="schemes_"+Date.now()+".csv"; a2.click();
    setTimeout(()=>URL.revokeObjectURL(a2.href),1000);
  },null,"hl"]]);

  /* 线 A · A1（2026-11-19）：侧倾/横向台。补的是**姿态量**——本会话 ARB 统一让
     侧倾角变 −33~41%，当时 24 项门禁零反应；这里给侧倾角/梯度/轮荷转移/yaw 一个台面，
     解析锚已进 CI（误差 <2%）。 */
  b=sec(host,"侧倾 / 横向台","LAT BENCH",true);
  const latOut=E("div","eng-status"); latOut.id="latOut";
  latOut.textContent="准稳态定圆（定转角+速度保持）：侧倾角 / 侧倾梯度 / 轮荷转移分布 / yaw。解析锚已进 CI。";
  b.appendChild(latOut);
  const latTbl=E("table","hp"); latTbl.id="latTbl"; b.appendChild(latTbl);
  const renderLat=(rows)=>{
    latTbl.textContent="";
    const head=E("thead"), hr=E("tr");
    ["指标","实测","解析锚","误差"].forEach(h=>hr.appendChild(E("th",null,h)));
    head.appendChild(hr); latTbl.appendChild(head);
    const body=E("tbody");
    rows.forEach(r=>{
      const tr=E("tr");
      [r.name, r.value, r.anchor, r.err].forEach(v=>tr.appendChild(E("td",null,String(v))));
      body.appendChild(tr);
    });
    latTbl.appendChild(body);
  };
  const fmtPct=(a,b)=> (a===null||b===null||a===undefined) ? '—'
    : (Math.abs(a)<1e-9 ? '—' : (100*(Math.abs(b)-Math.abs(a))/Math.abs(a)).toFixed(2)+'%');
  rowBtns(b,[
    ["稳态定圆",()=>{ setTimeout(()=>{
      if(typeof LAT_BENCH==="undefined"){latOut.textContent="LAT_BENCH 未加载";return;}
      const st=LAT_BENCH.steadyCircle({speed:14,steerDeg:5,dur:8,avgSecs:3});
      const an=LAT_BENCH.analytic();
      const m=st.metrics, phiPred=an.phiPredTotalDeg(m.ayG*9.81);
      renderLat([
        {name:"侧倾角", value:m.phiDeg.toFixed(3)+" °", anchor:phiPred.toFixed(3)+" °", err:fmtPct(m.phiDeg,phiPred)},
        {name:"侧向加速度", value:m.ayG.toFixed(3)+" g", anchor:"—", err:"—"},
        {name:"轮荷转移分布 TLLTD", value:m.tlltd.toFixed(3), anchor:"(0,1)", err:"—"},
        {name:"转弯半径", value:m.radius.toFixed(1)+" m", anchor:"—", err:"—"},
        {name:"侧倾刚度 K_roll", value:an.Kroll.toFixed(0)+" N·m/rad", anchor:"杆占 "+(an.KrollArb/an.Kroll*100).toFixed(0)+"%", err:"—"}
      ]);
      latOut.textContent=`14 m/s / 5°：侧倾 ${m.phiDeg.toFixed(3)}°（解析 ${phiPred.toFixed(3)}°）· ay ${m.ayG.toFixed(3)} g · TLLTD ${m.tlltd.toFixed(3)}`;
    },10);}],
    ["侧倾梯度",()=>{ setTimeout(()=>{
      if(typeof LAT_BENCH==="undefined"){latOut.textContent="LAT_BENCH 未加载";return;}
      const g=LAT_BENCH.rollGradient({speeds:[8,10,12,14,16],dur:5});
      renderLat(g.points.map(p=>({name:p.speed+" m/s", value:p.phiDeg.toFixed(3)+" °", anchor:p.ayG.toFixed(3)+" g", err:"—"}))
        .concat([{name:"梯度", value:g.metrics.gradDegPerG.toFixed(3)+" °/g", anchor:"—", err:"—"}]));
      latOut.textContent=`侧倾梯度 ${g.metrics.gradDegPerG.toFixed(3)} °/g（${g.points.length} 个速度点线性回归）`;
    },10);}],
    ["转向阶跃",()=>{ setTimeout(()=>{
      if(typeof LAT_BENCH==="undefined"){latOut.textContent="LAT_BENCH 未加载";return;}
      const s=LAT_BENCH.steerStep({speed:14,steerDeg:4,dur:3});
      const m=s.metrics;
      renderLat([
        {name:"yaw 稳态角速度", value:m.yawRateSS.toFixed(4)+" rad/s", anchor:"—", err:"—"},
        {name:"上升时间 (10-90%)", value:m.riseTimeMs.toFixed(0)+" ms", anchor:"—", err:"—"},
        {name:"超调", value:m.overshootPct.toFixed(1)+" %", anchor:"—", err:"—"}
      ]);
      latOut.textContent=`14 m/s / 4° 阶跃：yaw 稳态 ${m.yawRateSS.toFixed(4)} rad/s · 上升 ${m.riseTimeMs.toFixed(0)} ms · 超调 ${m.overshootPct.toFixed(1)}%`;
    },10);}]
  ]);

  b=sec(host,"纵动力学台架","LONGITUDINAL BENCH",true);
  const longOut=E("div","eng-status"); longOut.id="longOut";
  longOut.textContent="开启 15-DOF 俯仰惯量耦合（pitchInertia），实测 75m 起步加速、100→0 制动与 Brake-Bias 抱死扫掠。";
  b.appendChild(longOut);
  const longTbl=E("table","hp"); longTbl.id="longTbl"; b.appendChild(longTbl);
  const renderLong=(cols,rows)=>{
    longTbl.textContent="";
    const hd=E("thead"), hr=E("tr");
    cols.forEach(c=>hr.appendChild(E("th",null,c)));
    hd.appendChild(hr); longTbl.appendChild(hd);
    const bd=E("tbody");
    rows.forEach(r=>{const tr=E("tr");r.forEach(c=>tr.appendChild(E("td",null,String(c))));bd.appendChild(tr);});
    longTbl.appendChild(bd);
  };
  rowBtns(b,[
    ["75m 起步加速",()=>{ setTimeout(()=>{
      if(typeof LONG_BENCH==="undefined"){longOut.textContent="LONG_BENCH 未加载";return;}
      const r=LONG_BENCH.accelTest({distM:75});
      renderLong(["指标","实测值"],[
        ["75m 用时",r.timeSec.toFixed(3)+" s"],
        ["撞线尾速",r.vEndKmh.toFixed(1)+" km/h"],
        ["峰值纵向加速",r.peakAxG.toFixed(3)+" g"],
        ["最大抬头 Squat",r.maxSquatDeg.toFixed(3)+" °"],
        ["前轴载荷转移减少",r.frontLoadDropN.toFixed(0)+" N"],
      ]);
      longOut.textContent=`75m 起步：${r.timeSec.toFixed(3)} s · 尾速 ${r.vEndKmh.toFixed(1)} km/h · 抬头 ${r.maxSquatDeg.toFixed(2)}°`;
    },10);}],
    ["100→0 制动",()=>{ setTimeout(()=>{
      if(typeof LONG_BENCH==="undefined"){longOut.textContent="LONG_BENCH 未加载";return;}
      const r=LONG_BENCH.brakeTest({vStartKmh:100,pedal:0.9,brakeBias:S.brkF||0.62});
      renderLong(["指标","实测值"],[
        ["制动距离 (100→0)",r.stopDistM.toFixed(2)+" m"],
        ["制动时间",r.stopTimeSec.toFixed(3)+" s"],
        ["峰值减速度",r.peakDecelG.toFixed(3)+" g"],
        ["最大点头 Dive",r.maxDiveDeg.toFixed(3)+" °"],
        ["先抱死轴",r.firstLockup||"无抱死"],
      ]);
      longOut.textContent=`100→0 km/h (Bias ${(r.brakeBias*100).toFixed(0)}%)：${r.stopDistM.toFixed(2)} m · ${r.peakDecelG.toFixed(2)} g · 点头 ${r.maxDiveDeg.toFixed(2)}°`;
    },10);}],
    ["Bias 扫掠",()=>{ setTimeout(()=>{
      if(typeof LONG_BENCH==="undefined"){longOut.textContent="LONG_BENCH 未加载";return;}
      const sw=LONG_BENCH.brakeBiasSweep({vStartKmh:100,pedal:0.9});
      renderLong(["Bias","刹距","峰值g","抱死"],sw.points.map(p=>[
        (p.brakeBias*100).toFixed(0)+"%",
        p.stopDistM.toFixed(2)+"m",
        p.peakDecelG.toFixed(2),
        p.firstLockup||"无"
      ]));
      longOut.textContent=`安全最优 Brake Bias ${(sw.bestBias*100).toFixed(0)}% → 刹距 ${sw.safeBestDistM.toFixed(2)} m`;
    },10);}]
  ]);

  /* ── 线 C · C2（2026-11-19）：开发看板 ────────────────────────────
     三层指标并排 + 状态判定。判定只用两种真源：EVAL_BENCHMARKS 的目标带，
     或解析锚（偏差 <2% good / <5% warn）。既无目标带又无锚的量只给值。 */
  b=sec(host,"开发看板","DEVELOPMENT DASHBOARD",true);
  const dashOut=E("div","eng-status"); dashOut.id="dashOut";
  dashOut.textContent="把静态/动态/赛道的指标按目标带或解析锚判成三态。点「刷新看板」。";
  b.appendChild(dashOut);
  const dashTbl=E("table","hp"); dashTbl.id="dashTbl"; b.appendChild(dashTbl);
  rowBtns(b,[["刷新看板",()=>{
    if(typeof COMPARE==="undefined"||typeof COMPARE.dashboard!=="function"){ dashOut.textContent="看板未加载"; return; }
    dashOut.textContent="正在跑三层台…";
    setTimeout(()=>{
      const d=COMPARE.dashboard();
      dashTbl.textContent="";
      const head=E("thead"), hr=E("tr");
      ["","层","指标","实测","目标 / 锚","偏差"].forEach(h=>hr.appendChild(E("th",null,h)));
      head.appendChild(hr); dashTbl.appendChild(head);
      const body=E("tbody");
      const mark={good:"✓",warn:"!",bad:"✗"};
      d.rows.forEach(r=>{
        const tr=E("tr");
        const c0=E("td",null,mark[r.grade]||"·"); if(r.grade==="bad") c0.className="hl";
        tr.appendChild(c0);
        tr.appendChild(E("td",null,r.layer));
        tr.appendChild(E("td",null,r.name));
        tr.appendChild(E("td",null,String(r.value)));
        tr.appendChild(E("td",null,String(r.target)));
        tr.appendChild(E("td",null,r.errPct===null?"—":r.errPct.toFixed(2)+"%"));
        body.appendChild(tr);
      });
      dashTbl.appendChild(body);
      dashOut.textContent=`${d.good} 项达标 · ${d.warn} 项边缘 · ${d.bad} 项越界 · ${d.unknown} 项无判据`
        + (d.bad?"　（✗ 项见下表标红）":"");
    },10);
  },null,"hl"]]);

  b=sec(host,"3D 空间硬点表","HARDPOINTS [mm]",true);
  const tb=E("table","hp");
  tb.innerHTML="<thead><tr><th>硬点 ID</th><th>X 横向</th><th>Y 纵向</th><th>Z 垂向</th></tr></thead>";
  const tbody=E("tbody");
  HP_META.forEach(d=>{
    const tr=E("tr");tr.dataset.id=d[0];
    const td=EH("td","n",'<b>'+d[0]+'</b>');td.title=d[1]+" ("+d[2]+")";tr.appendChild(td);
    for(let k=0;k<3;k++){
      const c=E("td",d[4]?"fx":(d[3]==="rocker"?"rk":"fr"));
      const inp=E("input");inp.type="number";inp.step="0.1";
      inp.oninput=()=>{const v=parseFloat(inp.value);if(isFinite(v)){S[S.axis].hp[d[0]][k]=v;rebuild();}};
      inp.onfocus=()=>{UI.selHP=d[0];};
      c.appendChild(inp);tr.appendChild(c);
      UI.sync.push(()=>{if(document.activeElement!==inp)inp.value=fmt(S[S.axis].hp[d[0]][k],1);});
    }
    tr.onclick=()=>{UI.selHP=d[0];};
    UI.sync.push(()=>{
      const isDir = (S[S.axis].arch || "pushrod") === "direct";
      const isRck = d[3] === "rocker" || d[0].startsWith("RCK_") || d[0] === "STRUT_IN";
      tr.style.display = (isDir && isRck) ? "none" : "";
      if(isDir && d[0] === "STRUT_OUT") td.title = "减振器下支点 SPR_L (" + d[2] + ")";
      else if(isDir && d[0] === "DMP_BODY") td.title = "减振器塔顶上支点 DMP_T (" + d[2] + ")";
      else td.title = d[1] + " (" + d[2] + ")";
      tr.classList.toggle("sel",UI.selHP===d[0]);
    });
    tbody.appendChild(tr);
  });
  tb.appendChild(tbody);b.appendChild(tb);

  b=sec(host,"显示图层控制","DISPLAY LAYERS",true);
  /* F-43（2026-08-30）：死开关替换——rigid/steer/disc 无任何绘制逻辑读取
     （真消费键为 halfshaft/steer_rack/disc_vent），旧项点开关无效。 */
  chkList(b,[["node","节点"],["label","硬点标号"],["halfshaft","半轴/传动"],["elastic","内置弹簧"],
    ["face","摆臂三角面"],["rocker","摇臂总成"],["wheel","车轮与轮胎"],["disc_vent","制动盘/卡钳"],
    ["arb","横向稳定杆"],["chassis","副车架/机架"],["steer_rack","转向拉杆"],["kp","主销轴线"],
    ["kpsw","主销扫掠"],["path","运动轨迹"],["dim","尺寸/角度辅助"],["ic","瞬心/侧倾中心"],["force","3D 力学叠加"],["mirror","对侧镜像悬架"]]);
}

/* M7（2026-09-20）：折叠区标题右侧显示"项数"徽标。
   此前右坞站 11 张卡一列到底，其中 5 张默认折叠成"只有一行标题"的空壳，
   读起来像坏掉的行；给出项数后一眼能看出是"折叠的组，里面有 N 条读数"。 */
function secBadges(host){
  host.querySelectorAll(".sec").forEach(s=>{
    const tg=s.querySelector(".sh .tg"); if(!tg) return;
    const n=s.querySelectorAll(".sb .ro, .sb .ctl, .sb .diffbox, .sb canvas").length;
    if(n){ tg.textContent=n; tg.title=n+" 项读数"; }
  });
}

function buildRight(){
  /* F-53（2026-08-30）：buildRight 会被基线快照等重复调用（takeBaselineSnapshot
     后重建），旧实现每次 push 全部读数闭包且从不清理 → UI.sync 只增不减，
     主循环每帧全量执行，越用越卡。改为记录首次构建前的闭包基线，重建前
     先截断回基线（纯 UI 同步闭包随 DOM 一起重建）。 */
  if(UI.syncBase===null)UI.syncBase=UI.sync.length;
  else if(UI.sync.length>UI.syncBase)UI.sync.length=UI.syncBase;
  const host=document.getElementById("rp");
  host.innerHTML="";
  UI.plots.length=0;

  /* M7（2026-09-20）：右坞站按语义分组。此前 11 张卡一列到底、无层级、要滚很久；
     分组后形成"定位 → 载荷 → 高阶 → 曲线 → 引擎/赛道 → 诊断"的阅读脉络。 */
  groupDiv(host,"几何与定位 · GEOMETRY");

  let b=sec(host,"车轮定位参数","WHEEL ALIGNMENT");
  ro(b,"车轮外倾角","CAMBER","°","roCam","k hero");
  ro(b,"车轮前束角","TOE","°","roToe","k");
  ro(b,"主销内倾角","KPI / SAI","°","roKpi");
  ro(b,"主销后倾角","CASTER","°","roCast");
  ro(b,"主销接地偏移距","SCRUB RADIUS","mm","roScrub","hl");
  ro(b,"主销后倾拖距","CASTER TRAIL","mm","roTrail");

  b=sec(host,"运动学导数与动态","KINEMATICS DERIVATIVES");
  ro(b,"外倾角增益","CAMBER GAIN","°/25","roCG","hl");
  ro(b,"跳动转向","BUMP STEER","°/25","roBS");
  ro(b,"侧倾中心高度","ROLL CTR H","mm","roRC","k hero");
  ro(b,"抗俯仰/下蹲率","ANTI-DIVE / SQUAT","%","roAnti");
  ro(b,"Jacking 抬升","JACKING","mm","roJacking");
  ro(b,"簧载固有频率","RIDE FREQ","Hz","roFreq");

  groupDiv(host,"载荷与操稳 · LOAD & HANDLING");

  b=sec(host,"准静态载荷转移分析","LOAD TRANSFER BREAKDOWN",false,"amb");
  ro(b,"稳态车身侧倾角","ROLL ANGLE","°","roQsRoll","hl");
  ro(b,"整车侧倾梯度","ROLL GRADIENT","°/g","roQsRollGrad","k hero");
  ro(b,"前轴侧倾刚度","FRONT ROLL K","Nm/°","roQsKf");
  ro(b,"后轴侧倾刚度","REAR ROLL K","Nm/°","roQsKr");
  ro(b,"左前轮接触载荷 FL","LOAD FL","N","roFzFL");
  ro(b,"右前轮接触载荷 FR","LOAD FR","N","roFzFR","hl");
  ro(b,"左后轮接触载荷 RL","LOAD RL","N","roFzRL");
  ro(b,"右后轮接触载荷 RR","LOAD RR","N","roFzRR","hl");
  const bb=E("div","bar-box");
  bb.innerHTML='<div class="bar-fill-f" id="tlltdBar" style="width:52%"></div><div class="bar-lbl" style="left:6px" id="tlltdLblF">前: 52%</div><div class="bar-lbl" style="right:6px" id="tlltdLblR">后: 48%</div>';
  b.appendChild(bb);
  ro(b,"不足转向梯度","US GRADIENT","°/g","roUsGrad","k hero");
  ro(b,"前轴侧偏角","SLIP ANG F","°","roAlphaF");
  ro(b,"后轴侧偏角","SLIP ANG R","°","roAlphaR");
  ro(b,"操稳倾向判断","HANDLING BIAS","","roHandling","g");
  /* 不足转向特性 δ-ay 曲线（usSweepCompute 节流重算，drawPlots 绘制） */
  const uc=E("canvas","plot");uc.id="usCurvePlot";
  uc.style.cssText="height:110px;width:100%;margin-top:4px";
  b.appendChild(uc);

  groupDiv(host,"高阶读数 · ADVANCED");

  b=sec(host,"推拉杆与摇臂高阶读数","PUSH/PULL & ROCKER METRICS",true);
  ro(b,"构型模式","ARCH MODE","","roArch","k");
  ro(b,"摇臂转角","ROCKER ANGLE","°","roRckDeg","hl");
  ro(b,"瞬态运动速比","MOTION RATIO","-","roMR","k");
  ro(b,"减振器行程","DAMPER DISP","mm","roDmpDisp");
  ro(b,"内置弹簧弹力","SPRING FORCE","N","roSprF","hl");
  ro(b,"轮端等效刚度","WHEEL RATE","N/mm","roWR","k");

  b=sec(host,"转向与侧倾刚度 (ARB)","STEERING & ROLL STIFFNESS",true);
  ro(b,"阿克曼率 (前桥)","ACKERMANN","%","roAck","hl");
  ro(b,"转弯半径","TURN RADIUS","m","roTrad");
  ro(b,"扭杆扭转角","ARB TWIST","°","roArbTw");
  ro(b,"扭杆扭转刚度","ARB TORSION","N·m/°","roArbKt");
  ro(b,"稳定杆侧倾刚度","ARB ROLL K","N·m/°","roArbKr");
  ro(b,"轴总侧倾刚度","AXLE ROLL K","N·m/°","roArbTot","k");
  ro(b,"稳定杆占比","ARB SHARE","%","roArbSh","hl");
  ro(b,"翘曲模态刚度","WARP STIFFNESS","kN/m","roWarp");
  ro(b,"侧倾↔翘曲耦合","ROLL-WARP COUPLE","%","roCouple");
  ro(b,"等效柔度转向 F/R","COMP STEER F/R","°/kN","roCompSteer");

  if(S.hasBaseline){
    b=sec(host,"基准线差异分析 (Delta Diff)","BASELINE DELTA",false,"purp");
    const db=E("div",null);
    db.innerHTML='<div class="diffbox head"><span>项目 PARAM</span><b>ACTIVE</b><b>BASE</b><b>DELTA</b></div>';
    const items=[["外倾增益 CG","cg","°/25mm"],["跳动转向 BS","bs","°/25mm"],["运动速比 MR","mr","-"],["侧倾中心 RC","rcH","mm"],["轮端刚度 WR","kw","N/mm"]];
    items.forEach(it=>{
      const row=E("div","diffbox");
      row.innerHTML='<span>'+it[0]+'</span><b class="act" id="df_a_'+it[1]+'">--</b><b class="base" id="df_b_'+it[1]+'">--</b><b class="delta" id="df_d_'+it[1]+'">--</b>';
      db.appendChild(row);
    });
    b.appendChild(db);
  }

  groupDiv(host,"特性曲线 · CURVES");

  b=sec(host,"运动学特性曲线扫掠 (含双线对比)","CHARACTERISTIC CURVES");
  const pb=E("div","plotbox");
  for(let i=0;i<4;i++){
    const cv=E("canvas","plot");pb.appendChild(cv);UI.plots.push(cv);
    if(i<3){const sp=E("div");sp.style.height="3px";pb.appendChild(sp);}
  }
  b.appendChild(pb);
  groupDiv(host,"引擎 · 台架 · 赛道 · ENGINE & STAGE");
  buildEngineResults(host);
  buildChassisResults(host);
  buildTrackTelemetry(host);

  groupDiv(host,"诊断 · DIAGNOSTICS");

  b=sec(host,"多体求解器状态","SOLVER RESIDUALS",true);
  ro(b,"活动节点数","NODES","","roNodes");
  ro(b,"拓扑刚性约束","RIGID LINKS","","roRigLinks");
  ro(b,"最大约束残差","MAX RESIDUAL","mm","roRes");
  ro(b,"单步迭代耗时","SOLVE TIME","ms","roSolveMs");
  secBadges(host);
}

if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ PICK, UI, E, EH, groupDiv, sec, rowSlider, rowSchemaSlider, rowBtns, chkList, KPI_HINTS, ro, setRO, buildVehiclePresetSection, buildLeft, secBadges, buildRight });
