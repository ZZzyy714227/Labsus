"use strict";
const TPHYS = (function(){
  const G=9.81, R2D=180/Math.PI, D2R=Math.PI/180;
  const _W="FR,FL,RR,RL".split(",");
  function interp(xs,ys,x,fb){
    if(!xs||xs.length<2)return fb;
    if(x<=xs[0]){const v=ys[0];return (v===null||v===undefined)?fb:v;}
    if(x>=xs[xs.length-1]){const v=ys[ys.length-1];return (v===null||v===undefined)?fb:v;}
    let i=1; while(i<xs.length&&xs[i]<x)i++;
    const y0=ys[i-1],y1=ys[i];
    if(y0===null||y0===undefined||y1===null||y1===undefined)return fb;
    const t=(x-xs[i-1])/((xs[i]-xs[i-1])||1e-9);
    return y0+(y1-y0)*t;
  }
  function lut(l,key,travel,fb){
    if(!l||!l.travel||!l[key])return fb;
    return interp(l.travel,l[key],travel,fb);
  }
  /* ★ 2026-11-20 · 联合滑移（相似法）—— 与引擎 `tire_mf.combined_force`、
     前端 K1 `magicFormula` 同式。开关 `tire.tire_combined`（**默认关** ⇒ 历史
     "各算各的 + 摩擦圆钳位" 逐位不变）。
     峰值滑移量 s_peak 解析求解（与 K1 `resolveTireParams` 同一二分）：
     峰值条件 sin(C·atan(arg))=1 ⇒ arg = tan(π/(2C))，arg = s − E(s − atan s)。 */
  function solveSPeak(C,E){
    if(!(C>=1))return 3.0;
    const argT=Math.tan(Math.PI/(2*C));
    const f=s=>s-E*(s-Math.atan(s))-argT;
    let lo=1e-6,hi=50;
    if(f(lo)>0)return lo;
    if(f(hi)<0)return hi;
    for(let i=0;i<60;i++){const mid=0.5*(lo+hi); if(f(mid)>0)hi=mid; else lo=mid;}
    return 0.5*(lo+hi);
  }
  function mfSetup(p){
    const B=(p.By!==undefined?p.By:20), C=(p.Cy!==undefined?p.Cy:1.2),
          E=(p.Ey!==undefined?p.Ey:-0.5), D0=p.Fy0||5250,
          LS=(p.LS!==undefined?p.LS:0.10), FzN=p.FzNom||3500,
          /* M8（2026-09-20）：LS 的参考载荷与 μ 量级参考（FzN）分离。
             缺省退化为 FzN ⇒ 旧口径逐位不变；赛道仿真由 payload 传真实静轮载。 */
          FzR=(typeof p.FzRef==='number'&&p.FzRef>0)?p.FzRef:FzN,
          Sh=p.Sh||0, Sv=p.Sv||0;
    const fy=function(aRad,fz){
      if(fz<=0)return 0;
      const d=D0*(fz/FzN)*(1-LS*(fz/FzR-1));
      const x=B*aRad+Sh;
      const arg=x-E*(x-Math.atan(x));
      return d*Math.sin(C*Math.atan(arg))+Sv;
    };
    /* 联合滑移需要的参数暴露（只读；不改动 fy 本身的行为） */
    fy.p={B:B,C:C,E:E,D0:D0,LS:LS,FzN:FzN,FzR:FzR,Sh:Sh,Sv:Sv};
    fy.sPeak=solveSPeak(C,E);
    return fy;
  }
  // --- quasi_loads as JS (port of chassis.quasiLoads; rc/kw LUT supplied) ---
  function kwAt(xs,ys,x,k0){
    const v=interp(xs,ys,x,NaN);
    return (v===null||v===undefined||!isFinite(v)||v<=0)?k0:v*1000;
  }
  function quasiLoads(v,gy,gx,aeroN,aeroBias,rc,kw){
    const L=v.wheelbase_mm/1000, mS=v.sprung_mass_kg, mT=v.mass_kg;
    const mUf=v.front.unsprung_kg*2, mUr=v.rear.unsprung_kg*2;
    const fms=v.front.spring_mass_kg, rms=v.rear.spring_mass_kg;
    /* a = CG→前轴、b = CG→后轴（M5 2026-09-20 修复前后轴对调，与
       chassis.quasi_loads / 03-mechanism.solveQuasiStatic 同源）：
       点质量模型 ⇒ b = L·m_f/(m_f+m_r)。旧式用后簧载份额当 b，使前后轴静载整体反了。 */
    const b=L*(fms/(fms+rms)), a=L-b;
    const tf=Math.abs(v.front.points.WC[0])*2/1000;
    const tr=Math.abs(v.rear.points.WC[0])*2/1000;
    const huf=v.front.tire_radius/1000, hur=v.rear.tire_radius/1000;
    const hs=v.hs_mm/1000;
    const ay=gy*G, ax=gx*G;
    const zf0=rc.zrc0_f, zr0=rc.zrc0_r;
    const mrf=v.front.motion_ratio||0.75, mrr=v.rear.motion_ratio||0.78;
    const kwf0=v.front.spring_rate*1000*mrf*mrf;
    const kwr0=v.rear.spring_rate*1000*mrr*mrr;
    let zf=zf0/1000, zr=zr0/1000;
    let kf=0.5*kwf0*tf*tf+rc.karb_f, kr=0.5*kwr0*tr*tr+rc.karb_r, kt=kf+kr, roll=0;
    for(let it=0;it<3;it++){
      const hra=zf+(a/L)*(zr-zf), hArm=Math.max(0.05,hs-hra);
      const denom=kt-mS*G*hArm;
      roll=denom>100?(mS*ay*hArm)/denom:0;
      const dtf=roll*Math.abs(v.front.points.WC[0]);
      const dtr=roll*Math.abs(v.rear.points.WC[0]);
      zf=interp(rc.travel,rc.rcF,dtf,zf0)/1000;
      zr=interp(rc.travel,rc.rcR,dtr,zr0)/1000;
      const kfw=(kwAt(kw.travel,kw.kwF,dtf,kwf0)+kwAt(kw.travel,kw.kwF,-dtf,kwf0))/2;
      const krw=(kwAt(kw.travel,kw.kwR,dtr,kwr0)+kwAt(kw.travel,kw.kwR,-dtr,kwr0))/2;
      kf=0.5*kfw*tf*tf+rc.karb_f; kr=0.5*krw*tr*tr+rc.karb_r; kt=kf+kr;
    }
    const hra=zf+(a/L)*(zr-zf), hArm=Math.max(0.05,hs-hra);
    const denom=kt-mS*G*hArm;
    roll=denom>100?(mS*ay*hArm)/denom:0;
    const Fzf0=mS*G*(b/L)+mUf*G+aeroN*aeroBias;
    const Fzr0=mS*G*(a/L)+mUr*G+aeroN*(1-aeroBias);
    const dFuF=mUf*ay*(huf/tf), dFuR=mUr*ay*(hur/tr);
    const dGf=(mS*ay*(b/L))*(zf/tf), dGr=(mS*ay*(a/L))*(zr/tr);
    const dEf=(kf*roll)/tf, dEr=(kr*roll)/tr;
    const df=dFuF+dGf+dEf, dr=dFuR+dGr+dEr;
    const sgn=gy>=0?1:-1;
    const dLon=(mT*ax*(v.hcg_mm/1000))/L;
    const fz={FL:Math.max(0,(Fzf0-dLon)/2-df*sgn),FR:Math.max(0,(Fzf0-dLon)/2+df*sgn),
              RL:Math.max(0,(Fzr0+dLon)/2-dr*sgn),RR:Math.max(0,(Fzr0+dLon)/2+dr*sgn)};
    return {fz:fz, rollDeg:roll*R2D};
  }
  // --- vehicle ---
  function Veh(body,ctx){
    const v=body.vehicle, t=body.tire||{}, pt=body.powertrain||{}, ae=body.aero||{};
    this.v=v; this.pt=pt; this.ae=ae;
    this.mu=(t.Fy0||5250)/(t.FzNom||3500);
    this.Cg=(t.Cg!==undefined?t.Cg:6.0);
    this.Ls=(t.Ls!==undefined?t.Ls:0.35);
    this.fy=mfSetup(t);
    /* ★ 联合滑移开关（默认关 ⇒ 历史钳位路径逐位不变）与峰值滑移率 */
    this.tireCombined=(t.tire_combined!==false&&body.tire_combined!==false);  // 2026-11-20 默认开
    this.kappaPeak=(typeof t.kappa_peak==='number'&&t.kappa_peak>0)?t.kappa_peak:0.12;
    this.L=v.wheelbase_mm/1000;
    const fms=v.front.spring_mass_kg, rms=v.rear.spring_mass_kg;
    this.b=this.L*(rms/(fms+rms)); this.a=this.L-this.b;
    this.hf=Math.abs(v.front.points.WC[0])/1000;
    this.hr_=Math.abs(v.rear.points.WC[0])/1000;
    this.pos={FR:[this.a,+this.hf],FL:[this.a,-this.hf],RR:[-this.b,+this.hr_],RL:[-this.b,-this.hr_]};
    /* M15（2026-09-20）：横摆惯量三档解析（显式 > FSAE 部件清单 > 矩形近似），
     与引擎 transient.py::resolve_yaw_inertia 同一真源。
     ⚠ 这里**内联**而不调 02-presets.js::resolveYawInertia：本文件会被 tphys_parity
     对拍沙箱**单独加载**（不含其他模块），硬调用会 ReferenceError 直接打死对拍
     （本轮实测踩到）。故用特性探测：沙箱里自动退回矩形近似（对拍锚显式给 iz，不受影响），
     完整应用里用部件清单。 */
  const _izDecl = body.iz_kg_m2;
  let _izVal, _izSrc;
  if(_izDecl){ _izVal = _izDecl; _izSrc = "declared"; }
  else if(typeof fsaeMassProps === "function" && Math.abs(v.mass_kg-235)<=1.5
          && Math.abs(v.wheelbase_mm-1550)<=5){
    _izVal = fsaeMassProps().Izz; _izSrc = "inventory:fsae";
  } else {
    _izVal = v.mass_kg*(this.L*this.L+1.6*1.6)/12; _izSrc = "rectangle:approx";
  }
  this.iz=_izVal; this.izSrc=_izSrc;
    this.LsT=Math.max(0.3,this.Ls);   /* F-24：σ 地板 0.3m，与 Python max(0.3,Ls) 对齐 */
    this.rollDeg=0; this.pitchDeg=0; this.prevAy=0; this.prevAx=0; this.tNow=0;
    this.alphaLat={FR:0,FL:0,RR:0,RL:0};
    this._aStT={FR:0,FL:0,RR:0,RL:0};   /* F-22：侧偏目标缓存（derivs 只记录不推进） */
    this.lutF=body.kc_luts&&body.kc_luts.front||{};
    this.lutR=body.kc_luts&&body.kc_luts.rear||{};
    this.rc=ctx.rc; this.kw=ctx.kw;
  }
  Veh.prototype._aero=function(vx){
    const ae=this.ae||{};
    const kf=ae.k_down_f||0.55, kr=ae.k_down_r||0.45, kd=ae.k_drag||0.35;
    const v2=vx*vx;
    const geGain=ae.ge_gain||0, geStall=(ae.ge_stall_mm||0)/1000;
    const rakeCl=ae.aero_rake_cl_per_10mm||0, copRake=ae.aero_cop_rake_per_10mm||0;
    const copHeave=ae.aero_cop_heave_per_10mm||0, cdGain=ae.aero_cd_cl_gain||0;
    if(!geGain && !geStall && !rakeCl && !copRake && !copHeave && !cdGain){
      return [kf*v2, kr*v2, kd*v2];
    }
    const h0=(ae.ge_h0_mm!==undefined?ae.ge_h0_mm:100)/1000;
    const href=(ae.ge_href_mm!==undefined?ae.ge_href_mm:100)/1000;
    const hmin=(ae.ge_hmin_mm!==undefined?ae.ge_hmin_mm:30)/1000;
    const flr=(ae.ge_floor!==undefined?ae.ge_floor:0.80);
    const p=this.pitchDeg*D2R;
    const hf=h0+this.a*Math.tan(p), hr=h0-this.b*Math.tan(p);
    const geFnc=(hM)=>{
      if(geGain<=0 && geStall<=0)return 1;
      const gMax=1+geGain*(href/hmin-1);
      let g=Math.max(flr,Math.min(gMax,1+geGain*(href/Math.max(hM,hmin)-1)));
      if(geStall>0 && hM<geStall){const t=Math.max(0,Math.min(1,hM/geStall));g*=t*t*(3-2*t);}
      return g;
    };
    const gf=geFnc(hf), gr=geFnc(hr);
    const rakeMm=(hr-hf)*1000-(ae.aero_rake0_mm||0);
    const gRake=rakeCl?Math.max(0.5,1+rakeCl*(rakeMm/10)):1;
    let df=kf*v2*gf*gRake, dr=kr*v2*gr*gRake;
    const tot=df+dr;
    const dCop=copRake*(rakeMm/10)+copHeave*(((href-0.5*(hf+hr))*1000)/10);
    if(Math.abs(dCop)>1e-12 && tot>1e-9){
      const bEff=Math.max(0.10,Math.min(0.90,df/tot+dCop));
      df=tot*bEff; dr=tot-df;
    }
    let cdInd=1;
    if(cdGain && (kf+kr)>1e-9){
      const clRatio=(kf*gf*gRake+kr*gr*gRake)/(kf+kr);
      cdInd=1+cdGain*Math.max(0,clRatio-1);
    }
    return [df, dr, kd*v2*cdInd];
  };
  Veh.prototype.loads=function(vx){
    const [dnf,dnr]=this._aero(vx);
    return quasiLoads(this.v, this.prevAy/G, this.prevAx/G,
      dnf+dnr, dnf/(dnf+dnr||1), this.rc, this.kw);
  };
  Veh.prototype.steer=function(delta){
    if(Math.abs(delta)<1e-6)return {FR:0,FL:0};
    let R=this.L/Math.tan(delta);
    const sgn=R>0?1:-1; R=Math.abs(R);
    const din=Math.atan(this.L/Math.max(0.5,R-this.hf));
    const dout=Math.atan(this.L/(R+this.hf));
    return sgn>0?{FR:sgn*din,FL:sgn*dout}:{FR:sgn*dout,FL:sgn*din};
  };
  Veh.prototype.force=function(w,vxw,vyw,delta,fz,thr,brk,vx,dt){
    const lut=w==="FR"||w==="FL"?this.lutF:this.lutR;
    const travel=this.rollDeg*D2R*Math.abs(this.pos[w][1])*1000;
    const toeDeg=(lut.travel&&lut.toe)?interp(lut.travel,lut.toe,travel,0):0;
    const camRad=(lut.travel&&lut.cam)?interp(lut.travel,lut.cam,travel,0)*D2R:0;
    const d=delta+toeDeg*D2R;
    const cd=Math.cos(d), sd=Math.sin(d);
    const vwx=vxw*cd+vyw*sd, vwy=-vxw*sd+vyw*cd;
    const spd=Math.hypot(vwx,vwy);
    const ts=this.alphaLat;
    if(spd<0.8||fz<=1){
      this._aStT[w]=ts[w];
      return {fx:0,fy:0,alpha:0,alphaL:ts[w]*R2D,toe:toeDeg,cam:camRad*R2D,fz:fz,muUse:0};
    }
    const aSt=Math.atan2(vwy,Math.max(Math.abs(vwx),0.5));
    this._aStT[w]=aSt;
    const aLat=ts[w];
    const muFz=this.mu*fz;
    let fy=-this.fy(aLat,fz);
    fy+=-this.Cg*camRad*fz;
    let fx=0;
    if(thr>0){
      const tEff=(this.pt.T_max||250)/0.30;
      const pEff=((this.pt.P_kw||80)*1000)/Math.max(0.8,vx);
      const fAvail=Math.min(tEff,pEff)*thr;
      const split=this.pt.drive_split_f||0;
      const share=(w==="RR"||w==="RL")?(1-split):split;
      if(share>0) fx=Math.min(0.75*muFz,fAvail*share)*0.5;
    }
    if(brk>0){
      const spf=("brake_split_f" in this.pt)?this.pt.brake_split_f:0.6;
      const share=w==="FR"||w==="FL"?spf/2:(1-spf)/2;
      fx=-Math.sign(vwx)*Math.min(muFz,brk*share*14000);
    }
    /* ★ 联合滑移（相似法）：纵向需求归一化成附着利用率 u=|Fx|/μFz（= 目标总滑移占比），
       侧向滑移先占额度，剩余给纵向：sx=√(max(0, s_t²−sy²))。
       与引擎 `transient.py` 的联合滑移分支**同一口径**（同一 s_peak 解析解）。
       ⚠ 不能把需求直接当力：满制动 ⇒ κ=κ_peak，一有侧偏就总滑移越过峰值 ⇒
         侧向被压掉、纵向也变小（实测"重刹入弯"打转）。开关关闭时原钳位逐位不变。 */
    if(this.tireCombined){
      const P=this.fy.p, kp=this.kappaPeak, sp=this.fy.sPeak;
      const sy=P.B*Math.tan(aLat);
      const u=Math.min(1,Math.abs(fx)/Math.max(muFz,1));
      const st=sp*u;
      const sx2=st*st-sy*sy;
      let sx=sx2>0?Math.sqrt(sx2):0;
      if(fx<0)sx=-sx;
      const sTot=Math.hypot(sx,sy);
      if(sTot>1e-12){
        const arg=sTot-P.E*(sTot-Math.atan(sTot));
        const F=muFz*Math.sin(P.C*Math.atan(arg));
        fx=F*sx/sTot;
        fy=-F*sy/sTot-this.Cg*camRad*fz;      // 外倾推力（线性）叠加一次
        const cap=Math.sqrt(Math.max(0,muFz*muFz-fx*fx));
        fy=Math.max(-cap,Math.min(cap,fy));   // 外倾项可能越界 ⇒ 圆钳位兜底
      }
    }
    const latAvail=Math.sqrt(Math.max(0,muFz*muFz-fx*fx));
    fy=Math.max(-latAvail,Math.min(latAvail,fy));
    const muUse=Math.min(1,Math.hypot(fx,fy)/Math.max(muFz,1));
    return {fx:fx*cd-fy*sd, fy:fx*sd+fy*cd,
            alpha:aSt*R2D, alphaL:aLat*R2D, toe:toeDeg, cam:camRad*R2D,
            fz:fz, muUse:muUse};
  };
  Veh.prototype.derivs=function(s,delta,thr,brk,dt){
    const vx=s[3],vy=s[4],r=s[5];
    const L=this.loads(vx);
    this._rollSs=L.rollDeg;
    const st=this.steer(delta);
    let Fx=0,Fy=0,Mz=0,camRow={};
    for(const w of _W){
      const lx=this.pos[w][0], ly=this.pos[w][1];
      const vxw=vx-r*ly, vyw=vy+r*lx;
      const fw=this.force(w,vxw,vyw,st[w]||0,L.fz[w],thr,brk,vx,dt);
      Fx+=fw.fx; Fy+=fw.fy; Mz+=lx*fw.fy-ly*fw.fx;
      camRow[w]=fw;
    }
    const [df,,fdr]=this._aero(vx);
    Fx-=fdr;
    const m=this.v.mass_kg;
    const ax=Fx/m+r*vy, ay=Fy/m-r*vx, ar=Mz/this.iz;
    return {d:[0,0,0,ax,ay,ar], diag:camRow};
  };
  Veh.prototype.step=function(s,dt,delta,thr,brk){
    const k1=this.derivs(s,delta,thr,brk,dt);
    const mid=s.slice(); 
    for(let j=3;j<6;j++) mid[j]=Math.max(-90,Math.min(90,s[j]+0.5*dt*k1.d[j]));
    const k2=this.derivs(mid,delta,thr,brk,dt);
    const s2=s.slice();
    for(let j=3;j<6;j++) s2[j]=Math.max(-90,Math.min(90,s[j]+dt*k2.d[j]));
    const psi=s2[2];
    s2[0]+=dt*(s2[3]*Math.cos(psi)-s2[4]*Math.sin(psi));
    s2[1]+=dt*(s2[3]*Math.sin(psi)+s2[4]*Math.cos(psi));
    s2[2]+=dt*s2[5];
    this.prevAx=k2.d[3]-s2[5]*s2[4];
    this.prevAy=k2.d[4]+s2[5]*s2[3];
    this.rollDeg+=(this._rollSs-this.rollDeg)*(dt/0.18);
    const pSs=Math.atan2(this.prevAx,G)*R2D*0.55;
    this.pitchDeg+=(pSs-this.pitchDeg)*(dt/0.25);
    const sig=Math.max(0.3,this.LsT);
    const vxNow=Math.max(s2[3],0);
    for(const w of _W) this.alphaLat[w]+=(this._aStT[w]-this.alphaLat[w])*(1-Math.exp(-dt*vxNow/sig));
    this.tNow+=dt;
    return {s:s2, diag:k2.diag};
  };
  // --- driver (pure pursuit + PI) ---
  function DriverPI(gain){ this.gain=gain; this.ei=0; }
  DriverPI.prototype.call=function(track,s,idx,vT,L,dt){
    const x=s[0],y=s[1],psi=s[2],vx=s[3];
    let best=idx,bd=Infinity;
    for(let k=idx;k<track.length;k++){
      const d=(track[k][0]-x)*(track[k][0]-x)+(track[k][1]-y)*(track[k][1]-y);
      if(d<bd){bd=d;best=k;}
    }
    idx=best;
    const ld=Math.max(4,Math.min(18,3+this.gain*vx));
    let acc=0,la=track[idx];
    for(let k=idx;k<track.length-1;k++){
      const sx=track[k+1][0]-track[k][0], sy=track[k+1][1]-track[k][1];
      const sl=Math.hypot(sx,sy);
      if(acc+sl>=ld&&sl>1e-9){
        const t=(ld-acc)/sl;
        la=[track[k][0]+sx*t, track[k][1]+sy*t]; break;
      }
      acc+=sl; la=track[k+1];
    }
    const dx=la[0]-x, dy=la[1]-y;
    const c=Math.cos(psi), sn=Math.sin(psi);
    const lx=dx*c+dy*sn, ly=-dx*sn+dy*c;
    const al=Math.atan2(ly,Math.max(lx,1));
    const delta=Math.atan2(2*L*Math.sin(al),ld);
    const e=vT-vx;
    this.ei=Math.max(-2,Math.min(2,this.ei+e*(dt||0.05)));
    const thr=Math.max(0,Math.min(1,0.9*e+0.12*this.ei));
    const brk=e<-0.5?Math.max(0,Math.min(1,-0.9*e-0.15)):0;
    return [delta,thr,brk,idx];
  };
  // --- main ---
  function run(body, simCtx){
    const v=body.vehicle;
    const track=(body.track||[]).map(p=>[p.x,p.y]);
    const tgt=(body.track||[]).map(p=>p.target_speed||15);
    if(track.length<2)return {status:"SOLVER_FAILED",warnings:["track < 2 pts"],t:[],trace:[]};
    const L=v.wheelbase_mm/1000;
    const ctx=simCtx||makeSimContext(body);
    const car=new Veh(body,ctx);
    const drv=new DriverPI(body.lookahead_gain!==undefined?body.lookahead_gain:0.9);
    const dt=body.dt||0.01, simT=body.sim_time||25;
    const startV=body.start_speed||5;
    let s=[0,0,0,startV,0,0];
    s[2]=Math.atan2(track[1][1]-track[0][1],track[1][0]-track[0][0]);
    s[0]=track[0][0]; s[1]=track[0][1];
    const nSteps=Math.min(Math.round(simT/dt),60000);
    const keep=Math.max(1,Math.floor(nSteps/1500));
    const ts=[],trace=[];
    let idx=0, finished=false, warnings=[], maxAy=0;
    for(let k=0;k<nSteps;k++){
      const t=k*dt;
      const vT=tgt[Math.min(idx,tgt.length-1)];
      const [delta,thr,brk,nidx]=drv.call(track,s,idx,vT,L,dt);
      idx=nidx;
      let t2=thr, b2=brk;
      if(thr<0.02&&brk<0.02&&Math.abs(vT-s[3])>0.5)t2=0.05;
      const r=car.step(s,dt,delta,t2,b2);
      s=r.s; const diag=r.diag;
      maxAy=Math.max(maxAy,Math.abs(car.prevAy));
      if(k%keep===0||k===nSteps-1){
        const row={x:+s[0].toFixed(3),y:+s[1].toFixed(3),psi:+s[2].toFixed(4),
          vx:+s[3].toFixed(3),vy:+s[4].toFixed(3),r:+s[5].toFixed(4),
          roll:+car.rollDeg.toFixed(3),pitch:+car.pitchDeg.toFixed(3),
          ay:+car.prevAy.toFixed(2),ax:+car.prevAx.toFixed(2),
          delta:+delta.toFixed(4),throttle:+t2.toFixed(2),brake:+b2.toFixed(2)};
        for(const w of _W){
          row["alpha_"+w]=+ (diag[w]?diag[w].alpha:0).toFixed(3);
          row["alphaL_"+w]=+ (diag[w]?diag[w].alphaL:0).toFixed(3);
          row["fz_"+w]=+ (diag[w]?diag[w].fz:0).toFixed(1);
          row["fy_"+w]=+ (diag[w]?diag[w].fy:0).toFixed(1);
          row["fx_"+w]=+ (diag[w]?diag[w].fx:0).toFixed(1);
          row["mu_"+w]=+ (diag[w]?diag[w].muUse:0).toFixed(3);
          row["cam_"+w]=+ (diag[w]?diag[w].cam:0).toFixed(2);
        }
        ts.push(+t.toFixed(4));
        trace.push(row);
      }
      const dxe=s[0]-track[track.length-1][0], dye=s[1]-track[track.length-1][1];
      if(Math.hypot(dxe,dye)<6&&idx>=track.length-3){finished=true;break;}
      if(!isFinite(s[0]+s[1]+s[2]+s[3]+s[4]+s[5])){warnings.push("diverged at t="+t.toFixed(2));break;}
    }
    const N=trace.length;
    let seg=0;
    for(let i=1;i<N;i++)seg+=Math.hypot(trace[i].x-trace[i-1].x,trace[i].y-trace[i-1].y);
    let vMax=0; for(const p of trace)vMax=Math.max(vMax,p.vx);
    let maxSlip=0;
    const npy=Math.min(N,1200);
    for(let i=N-npy;i<N;i++){if(i<0)continue;for(const w of _W)maxSlip=Math.max(maxSlip,Math.abs(trace[i]["alphaL_"+w]||0));}
    return {status:(isFinite(s[0]+s[1]+s[2])?"VALID":"SOLVER_FAILED"),ms:0,
      steps:ts.length,finished:finished,t:ts,trace:trace,
      summary:{path_length_m:+seg.toFixed(1),v_end:+s[3].toFixed(2),
        v_max:+vMax.toFixed(2),max_ay_g:+(maxAy/G).toFixed(3),
        max_slip_deg:+maxSlip.toFixed(2)},warnings:warnings,
      builtin:true};
  }
  function makeSimContext(body){
    const v=body.vehicle;
    const col=(sw,key,f0)=>(sw&&sw.rows&&sw.rows.length>=2)
      ?{travel:sw.rows.map(q=>q.tr),vals:sw.rows.map(q=>{const x=q[key];return (x===null||x===undefined||!isFinite(x))?f0:x;})}
      :{travel:[-90,-60,-30,-15,0,15,30,60,90],vals:[f0,f0,f0,f0,f0,f0,f0,f0,f0]};
    const rF=col(SIM.swF,"rcH",55), rR=col(SIM.swR,"rcH",63);
    const kwF=col(SIM.swF,"kw",(v.front.spring_rate||60)*(v.front.motion_ratio||0.75)**2);
    const kwR=col(SIM.swR,"kw",(v.rear.spring_rate||65)*(v.rear.motion_ratio||0.78)**2);
    const arbK=(ax)=>{const ab=ax.arb||{};const d=ab.d||0;
      if(d<=0.5)return 0;
      const J=Math.PI*Math.pow(d,4)/32;
      const F=ax.points?ax.points.LCA_F:null;
      const B=ax.points?ax.points.LBJ:null;
      if(!F||!B)return 0;
      const t=ab.t||0.55, dy=ab.dy||50, dz=ab.dz||120, G=ab.G||79000;
      const P0=[F[0]+(B[0]-F[0])*t, F[1]+(B[1]-F[1])*t, F[2]+(B[2]-F[2])*t];
      const xa=P0[0], ay=F[1]+dy, az=F[2]+dz;
      const a=ay-P0[1];
      const E0=[xa, ay-a, az];
      const ldl=Math.hypot(E0[0]-P0[0],E0[1]-P0[1],E0[2]-P0[2]);
      const P=[F[0]+(B[0]-F[0])*t, F[1]+(B[1]-F[1])*t, F[2]+(B[2]-F[2])*t];
      const A=ay-P[1], Bz=az-P[2], R=Math.hypot(A,Bz);
      const K=(xa-P[0])**2+A*A+Bz*Bz+a*a-ldl*ldl;
      const c=Math.max(-1,Math.min(1,K/(2*a*R||1e-9)));
      const f0=Math.atan2(Bz,A), sg=Math.atan2(az-P0[2],ay-P0[1])>=0?1:-1;
      const psi=f0-sg*Math.acos(c);
      void [xa, ay, az, E0, P, A, Bz, R, K, c, f0, sg, psi];
      const L=2*xa;
      const kt=G*J/(L||1e-9);
      return kt/(a*a)*0.55*0.55;
    };
    const kf=arbK(v.front), kr=arbK(v.rear);
    const tF=(Math.abs((v.front.points&&v.front.points.WC[0])||750)*2)/1000;
    const tR=(Math.abs((v.rear.points&&v.rear.points.WC[0])||750)*2)/1000;
    return {
      rc:{travel:rF.travel,rcF:rF.vals,rcR:rR.vals,
          zrc0_f:(SIM.mFR&&SIM.mFR.rcH)||55,zrc0_r:(SIM.mRR&&SIM.mRR.rcH)||63,
          karb_f:kf*1000*(tF*tF)/2,karb_r:kr*1000*(tR*tR)/2},
      kw:{travel:kwF.travel,kwF:kwF.vals,kwR:kwR.vals}
    };
  }
  return {run:run, makeSimContext:makeSimContext};
})();

/* ================================ 14b. 赛道瞬态仿真（S3-2 前端闭环） ================================ */
/* 数据链：本面板调校状态 → trackPayload()（复用整车 vehicle + 前端扫掠 K&C 查表）
   → POST /api/v3/chassis/simulate_track (或内置 TPHYS 闭包) → trace 时序 → 回放（俯视轨迹 + 3D 侧倾联动
   + 遥测 HUD）。回放时 simulate() 被 trackStep 接管（roll 来自引擎准静态内核）。 */
const TRK={
  res:null, req:null, mu:5250/3500,
  playing:false, i:0, speed:1.0, active:false, ready:false,
  preset:"skidpad", custom:null
};
const TRACK_PRESETS={
  skidpad:{zh:"FSAE 稳态定圆 R=30m",closed:true,v:12.0,pts:(function(){
    const o=[];for(let k=0;k<64;k++){const t=2*PI*k/64;o.push([30*Math.cos(t),30*Math.sin(t)]);}return o;})()},
  skidpad8:{zh:"FSAE 官方 8字定圆 (双环 R=15m)",closed:true,v:11.0,pts:(function(){
    const o=[];
    for(let k=0;k<48;k++){const t=-PI/2-2*PI*k/48;o.push([+(15+15*Math.cos(t)).toFixed(3),+(15*Math.sin(t)).toFixed(3),11.0]);}
    for(let k=0;k<48;k++){const t=-PI/2+2*PI*k/48;o.push([+(-15-15*Math.cos(t)).toFixed(3),+(15*Math.sin(t)).toFixed(3),11.0]);}
    return o;})()},
  autocross:{zh:"FSAE 官方 Autocross (800m 综合计时)",closed:true,v:0,pts:[
    [0,0,14],[40,0,18],[80,5,16],[110,25,12],[125,55,10],[115,85,11],[95,115,13],[70,140,9],
    [40,145,9],[15,130,12],[-15,105,15],[-45,85,14],[-75,70,11],[-95,45,9],[-85,20,11],
    [-65,0,13],[-40,-15,12],[-15,-15,11]]},
  accel:{zh:"FSAE 官方 75m 加速与制动区",closed:false,v:0,pts:[
    [0,0,0],[10,0,10],[25,0,18],[50,0,26],[75,0,32],[90,0,15],[110,0,0]]},
  slalom:{zh:"FSAE 蛇形绕桩 (30m 桩距)",closed:false,v:13.0,pts:(function(){
    const o=[[0,0]];for(let k=0;k<5;k++)o.push([15+30*k,(k%2?3.6:-3.6)]);o.push([180,0]);return o;})()},
  minigp:{zh:"Mini GP 短道（发卡+S弯）",closed:true,v:0,pts:[
    [0,0,15],[50,0,17],[80,2,13],[95,15,10],[92,35,9],[75,45,10],
    [50,42,13],[35,48,11],[18,42,10],[5,28,9],[0,12,12]]},
  shanghai:{zh:"上海国际赛车场 (F1 SIC 5.45km 全赛道)",closed:true,v:0,pts:[
    [0,0,75],[40,120,80],[80,240,85],[120,360,86],[150,450,75],
    [180,520,64],[235,580,64],[305,585,60],[360,545,55],[370,490,48],[335,450,45],[275,450,38],
    [215,470,28],[185,440,22],[200,400,24],[240,390,30],
    [285,370,35],[345,360,45],[415,365,55],
    [500,380,75],[595,390,80],[685,375,70],[760,330,45],[815,265,25],[815,205,20],[775,175,25],[710,200,35],
    [625,255,46],[545,280,46],[485,265,48],[445,220,55],[430,155,55],[445,85,50],
    [480,25,35],[465,-30,25],[420,-60,30],[395,-95,40],[420,-130,48],[480,-140,65],[570,-140,75],
    [670,-140,65],[755,-130,35],[785,-95,25],[780,-60,35],[810,-40,46],[860,-40,55],[915,-75,60],[935,-145,65],
    [910,-220,68],[840,-275,69],[740,-295,75],[580,-295,82],[380,-295,88],[180,-295,90],[-30,-295,90.5],
    [-240,-295,85],[-430,-295,60],[-550,-295,35],[-605,-280,25],[-625,-245,24],[-600,-210,26],
    [-540,-200,45],[-420,-200,65],[-290,-195,69],[-150,-190,55],[-75,-175,46],[-45,-130,46],[-25,-70,55]
  ]}
};

function trackPayload(){
  const base=chassisPayload();
  const lut=sw=>({travel:sw.rows.map(r=>r.tr),toe:sw.rows.map(r=>r.toe),cam:sw.rows.map(r=>r.cam)});
  let pts,closed=false;
  if(TRK.preset==="custom"&&TRK.custom){pts=TRK.custom;closed=false;}
  else{const P=TRACK_PRESETS[TRK.preset]||TRACK_PRESETS.skidpad;closed=P.closed;
    pts=P.pts.map(p=>({x:p[0],y:p[1],target_speed:(p[2]!==undefined?p[2]:P.v)}));}
  /* F-52（2026-08-30）：trkLook/trkV0 控件可能尚未在 DOM 创建（与 ：4219/:4353 的
     null 防御同款兜底）——此前直接 .value 抛 TypeError 使整条赛道链路死亡。 */
  const ctlVal=(id,dflt)=>{const e=document.getElementById(id);
    if(!e)return dflt;const v=parseFloat(e.value);return Number.isFinite(v)?v:dflt;};
  const body={vehicle:base.vehicle,
    kc_luts:{front:lut(SIM.swF),rear:lut(SIM.swR)},
    track:pts, dt:0.01, sim_time:25.0,
    lookahead_gain:ctlVal("trkLook",0.9),
    start_speed:ctlVal("trkV0",6.0), _closed:closed,
    powertrain:{T_max:ctlVal("ssTq",250),
      P_kw:ctlVal("ssPw",80),
      brake_split_f:ctlVal("ssBrk",60)/100},
    aero:{k_down_f:ctlVal("ssAkf",0.55),
      k_down_r:ctlVal("ssAkr",0.45),
      k_drag:ctlVal("ssAkd",0.35),
      ...((typeof S!=="undefined"&&S.qs)?{
        ...(S.qs.geStallMm?{ge_stall_mm:S.qs.geStallMm}:{}),
        ...(S.qs.aeroRake0Mm?{aero_rake0_mm:S.qs.aeroRake0Mm}:{}),
        ...(S.qs.aeroRakeClPer10mm?{aero_rake_cl_per_10mm:S.qs.aeroRakeClPer10mm}:{}),
        ...(S.qs.aeroCopRakePer10mm?{aero_cop_rake_per_10mm:S.qs.aeroCopRakePer10mm}:{}),
        ...(S.qs.aeroCopHeavePer10mm?{aero_cop_heave_per_10mm:S.qs.aeroCopHeavePer10mm}:{}),
        ...(S.qs.aeroCdClGain?{aero_cd_cl_gain:S.qs.aeroCdClGain}:{}),
      }:{})},
    tire:{Fy0:ctlVal("ssFy0",5250),
      FzNom:ctlVal("ssFzN",3500),
      Ls:ctlVal("ssLs",0.35),
      Cg:ctlVal("ssCg",6.0),
      /* M8：同 792 行处——LS 参考载荷与前端瞬态层同源，防两内核口径分叉 */
      FzRef:Math.max(1,(typeof S!=="undefined"&&S.mTotal?S.mTotal:1000)*9.81/4),
      LS:0.10, By:20, Cy:1.2, Ey:-0.5}};

  /* ★ 2026-11-20 · 性能档位下发（K2 TPHYS / K3 引擎同源）
     档位**优先于滑杆**：滑杆保留为"自定义/微调"入口，但一旦选了档位，就以档位表为准。
     否则会出现"界面选了 T5 顶级胎，赛道页仍按滑杆缺省 5250 跑"的静默分叉。 */
  try {
    if (typeof PERF !== 'undefined' && PERF && typeof PERF.tireParams === 'function') {
      var _tp = PERF.tireParams(PERF.PERF_TIERS.tire);
      Object.assign(body.tire, {
        Fy0: _tp.Fy0, FzNom: _tp.FzNom, By: _tp.By, Cy: _tp.Cy, Ey: _tp.Ey,
        LS: _tp.LS, Cg: _tp.Cg, Ls: _tp.Ls
      });
      var _pl = PERF.powerPayload();
      body.powertrain.T_max = _pl.T_max;
      body.powertrain.P_kw = _pl.P_kw;
    }
  } catch (e) { console.warn('perf tier payload merge failed:', e); }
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
    body.powertrain.drive_split_f=(ptSpec.drive==="rwd")?0.0:((ptSpec.drive==="fwd")?1.0:Number(ptSpec.splitFront)||0);
    if(ptSpec.ice)body.powertrain.ice=ptSpec.ice;
    if(ptSpec.motorF)body.powertrain.motorF=ptSpec.motorF;
    if(ptSpec.motorR)body.powertrain.motorR=ptSpec.motorR;
    if(ptSpec.gearbox)body.powertrain.gearbox=ptSpec.gearbox;
    if(ptSpec.battery)body.powertrain.battery=ptSpec.battery;
    /* Phase 4.1：前后独立差速器 diffF/diffR → Python K3 front_diff/rear_diff；
       若未拆轴但显式修改了单轴 diff，则按驱动型式同步下发至驱动轴。 */
    const diffF=ptSpec.diffF||((!ptSpec.diffR && ptSpec.diff && (ptSpec.drive==="fwd" || String(ptSpec.drive).indexOf("awd")===0))?ptSpec.diff:null);
    const diffR=ptSpec.diffR||((!ptSpec.diffF && ptSpec.diff && (ptSpec.drive==="rwd" || String(ptSpec.drive).indexOf("awd")===0))?ptSpec.diff:null);
    if(diffF)body.powertrain.front_diff=diffF;
    if(diffR)body.powertrain.rear_diff=diffR;
  }
  /* G29 轮胎工坊自定义参数注入（base.tire 来自 chassisPayload 的 SIM.userTire） */
  if(base.tire) Object.assign(body.tire, base.tire);
  if(base.front_tire) body.front_tire = base.front_tire;
  if(base.rear_tire) body.rear_tire = base.rear_tire;
  /* 轮胎实测标定优先（讲义 EP08 数据链）：辨识成功后覆写参数 */
  if(typeof SIM!=="undefined" && SIM.tireCalib){const tc=SIM.tireCalib;
    Object.assign(body.tire,{Fy0:tc.Fy0,FzNom:tc.FzNom,LS:tc.LS,By:tc.By,Cy:tc.Cy});
    if(isFinite(SIM.tireCalibEy))body.tire.Ey=SIM.tireCalibEy;}
  return body;
}
async function trackRun(){
  const btn=document.getElementById("trkRun");if(btn)btn.textContent="仿真中…";
  setTrkStatus(ENG.ok?"赛道瞬态仿真中…（引擎 /api/v3/chassis/simulate_track）":"赛道瞬态仿真中…（内置 JS 物理 TPHYS）",C.txt2);
  try{
    const body=trackPayload();TRK.req=body;
    let res;
    if(ENG.ok){
      const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),120000);
      const r=await fetch(ENG.url+"/api/v3/chassis/simulate_track",
        {method:"POST",headers:{"Content-Type":"application/json"},
         body:JSON.stringify(body),signal:ctl.signal});
      clearTimeout(to);
      if(!r.ok){const t=await r.text();throw new Error("HTTP "+r.status+" "+t.slice(0,140));}
      res=await r.json();
    }else{
      await new Promise(r=>setTimeout(r,30));
      res=TPHYS.run(body, TPHYS.makeSimContext(body));
      res.ms=0;res.builtin=true;
    }
    if(res.status!=="VALID")throw new Error(res.status+" "+(res.warnings||[]).join(";"));
    TRK.res=res;
    TRK.i=0;TRK.playing=true;TRK.active=true;TRK.ready=true;
    fitTopViewToTrack();
    const sm=TRK.res.summary;
    setTrkStatus((res.builtin?"[内置JS] ":"")+`完成：${sm.path_length_m}m · v_max ${sm.v_max}m/s · max ${sm.max_ay_g}g · ${TRK.res.ms|0}ms`+
      (TRK.res.finished?"（到达终点）":"（限时截止）")+(trackFlagsNote(res)?" ⚠ "+trackFlagsNote(res):""),C.ok);
  }catch(err){setTrkStatus("仿真失败："+err.message,C.nodeFix);}
  finally{if(btn)btn.textContent="运行赛道仿真 RUN";}
  syncTrackUI();
}
function trackFlagsNote(resp) {
  const f = (resp && resp.flags) || {}, s = (resp && resp.summary) || {};
  const notes = [];
  if (f.kc_lut_spline && !f.kc_spline_ready) notes.push('K&C 样条未就绪，已回退分段线性');
  if ((s.kc_clamp_events || 0) > 0) notes.push('K&C 表越界夹紧 ' + s.kc_clamp_events + ' 次（表覆盖不足）');
  return notes.join('；');
}
if (typeof window !== 'undefined') window.trackFlagsNote = trackFlagsNote;
function trackExit(){TRK.active=false;TRK.playing=false;syncTrackUI();setTrkStatus("已退出回放（恢复本地求解模式）",C.txt3);}

function applyTrackFrame(i){
  const tr=TRK.res.trace;if(!tr||!tr[i])return;
  const row=tr[i],rDeg=row.roll||0;
  const MF=SIM.FR,MR=SIM.RR,NF=SIM.FL,NR=SIM.RL;
  const z0F=MF.n[MF.idx.WC].p0[2],z0R=MR.n[MR.idx.WC].p0[2];
  const rack=clamp((row.delta||0)*R2D/0.5,-20,20);      /* 自行车转角→齿条 mm（显示用近似） */
  driveTo(MF,z0F+travelR(SIM.halfF,rDeg),rack,'front');  SIM.mFR=metrics(MF,'front');
  driveTo(MR,z0R+travelR(SIM.halfR,rDeg),0,'rear');      SIM.mRR=metrics(MR,'rear');
  if(S.show.mirror){
    driveTo(NF,z0F+travelL(SIM.halfF,rDeg),-rack,'front');SIM.mFL=metrics(NF,'front');
    driveTo(NR,z0R+travelL(SIM.halfR,rDeg),0,'rear');     SIM.mRL=metrics(NR,'rear');
  }
  TRK.i=i;renderTrackTelemetry(row,i);
}
function trackStep(dt){
  if(!TRK.res||!TRK.playing)return;
  const n=TRK.res.trace.length;
  const adv=Math.max(1,Math.round(dt*TRK.speed/TRK.res.t[1]||0.01));
  const ni=Math.min(n-1,TRK.i+adv);
  applyTrackFrame(ni);
  if(ni>=n-1){TRK.playing=false;}
  syncTrackUI();
}
function fitTopViewToTrack(){
  const v=VW.find(q=>q.key==="top");if(!v)return;
  let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  const acc=p=>{x0=Math.min(x0,p.x*1000);x1=Math.max(x1,p.x*1000);y0=Math.min(y0,p.y*1000);y1=Math.max(y1,p.y*1000);};
  TRK.req.track.forEach(acc);TRK.res.trace.forEach(acc);
  v.cx=(x0+x1)/2;v.cy=(y0+y1)/2;
  v.s=Math.min((v.w-44)/Math.max(1,x1-x0),(v.h-44)/Math.max(1,y1-y0));
}
function drawTrackOverlay(v){
  if(!TRK.res)return;const ctx=v.ctx;
  const W=p=>P2(v,[p[0]*1000,p[1]*1000,0]);
  ctx.setLineDash([9,6]);ctx.strokeStyle=C.dim;ctx.lineWidth=2;ctx.beginPath();
  TRK.req.track.forEach((p,k)=>{const s=W([p.x,p.y]);k?ctx.lineTo(s[0],s[1]):ctx.moveTo(s[0],s[1]);});
  if(TRK.req._closed){const s=W([TRK.req.track[0].x,TRK.req.track[0].y]);ctx.lineTo(s[0],s[1]);}
  ctx.stroke();ctx.setLineDash([]);
  const tr=TRK.res.trace,gRef=2.0;
  for(let k=1;k<=TRK.i;k++){
    const a=tr[k-1],b=tr[k],g=Math.min(1,Math.abs(b.ay)/(gRef*9.81));
    ctx.strokeStyle="hsl("+(120-120*g|0)+",72%,55%)";ctx.lineWidth=1.6;
    const A=W([a.x,a.y]),B=W([b.x,b.y]);
    ctx.beginPath();ctx.moveTo(A[0],A[1]);ctx.lineTo(B[0],B[1]);ctx.stroke();
  }
  const row=tr[TRK.i];if(!row)return;
  const psi=row.psi,L=S.wb,T=Math.abs(S.front.hp.WC[0])+Math.abs(S.rear.hp.WC[0]);
  const c=[row.x*1000,row.y*1000],cp=Math.cos(psi),sp=Math.sin(psi);
  const rot=(dx,dy)=>[c[0]+dx*cp-dy*sp,c[1]+dx*sp+dy*cp,0];
  ctx.strokeStyle=C.node;ctx.lineWidth=2;ctx.beginPath();
  [[L/2,T/2],[-L/2,T/2],[-L/2,-T/2],[L/2,-T/2]].forEach((d,k)=>{
    const q=P2(v,rot(d[0],d[1]));k?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);});
  ctx.closePath();ctx.stroke();
  const cc=P2(v,rot(L/2,0)),hh=P2(v,rot(L/2+700,0));
  ctx.lineWidth=2.4;ctx.beginPath();ctx.moveTo(cc[0],cc[1]);ctx.lineTo(hh[0],hh[1]);ctx.stroke();
  ctx.fillStyle=C.txt2;ctx.font="9px ui-monospace,monospace";
  const tNow=TRK.res.t[TRK.i]||0;
  ctx.fillText("t="+tNow.toFixed(1)+"s  v="+row.vx.toFixed(1)+"m/s  ay="+(row.ay/9.81).toFixed(2)+"g",10,16);
}
function renderTrackTelemetry(row,i){
  const tr=TRK.res.trace;
  /* G-G 图（ax 数值微分） */
  const gg=document.getElementById("trkGG");
  if(gg){const tArr=TRK.res.t;const dpr=Math.min(2,devicePixelRatio||1),w=gg.clientWidth||200,h=gg.clientHeight||200;
    if(gg.width!==w*dpr){gg.width=w*dpr;gg.height=h*dpr;}
    const ctx=gg.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);ctx.fillStyle=C.bg;ctx.fillRect(0,0,w,h);
    const cx0=w/2,cy0=h/2,sc=Math.min(w,h)/2/(TRK.mu*1.15);
    ctx.strokeStyle=C.grid2;ctx.beginPath();ctx.moveTo(0,cy0);ctx.lineTo(w,cy0);
    ctx.moveTo(cx0,0);ctx.lineTo(cx0,h);ctx.stroke();
    ctx.strokeStyle=C.kp;ctx.setLineDash([4,3]);ctx.beginPath();
    ctx.arc(cx0,cy0,TRK.mu*sc,0,6.2832);ctx.stroke();ctx.setLineDash([]);
    for(let k=1;k<=i;k++){
      const axk=(tr[k].vx-tr[Math.max(0,k-1)].vx)/((tArr[k]-tArr[Math.max(0,k-1)])||0.01)/9.81;
      const ayk=tr[k].ay/9.81;
      ctx.fillStyle="hsla("+(120-120*Math.min(1,Math.hypot(axk,ayk)/TRK.mu))+",70%,55%,.45)";
      ctx.fillRect(cx0+axk*sc-1.2,cy0-ayk*sc-1.2,2.4,2.4);
    }
    const ax=(tr[i].vx-tr[Math.max(0,i-1)].vx)/((tArr[i]-tArr[Math.max(0,i-1)])||0.01)/9.81;
    ctx.fillStyle=C.nodeSel;ctx.beginPath();
    ctx.arc(cx0+ax*sc,cy0-(row.ay/9.81)*sc,3.6,0,6.2832);ctx.fill();
    ctx.fillStyle=C.txt3;ctx.font="8.5px ui-monospace,monospace";
    ctx.fillText("G-G (μ="+TRK.mu.toFixed(2)+")",6,11);}
  /* 四轮载荷柱 */
  const fz=document.getElementById("trkFZ");
  if(fz){const dpr=Math.min(2,devicePixelRatio||1),w=fz.clientWidth||280,h=fz.clientHeight||64;
    if(fz.width!==w*dpr){fz.width=w*dpr;fz.height=h*dpr;}
    const ctx=fz.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);ctx.fillStyle=C.bg;ctx.fillRect(0,0,w,h);
    const ks=["FL","FR","RL","RR"],mx=8000;
    ks.forEach((k,q)=>{
      const v0=Math.max(0,row["fz_"+k]||0),bw=(w-24)/4;
      const bh=v0/mx*(h-18);
      ctx.fillStyle=q<2?C.arb:C.tie;ctx.fillRect(12+q*bw+4,h-12-bh,bw-8,bh);
      ctx.fillStyle=C.txt2;ctx.font="8.5px ui-monospace,monospace";
      ctx.fillText(k,12+q*bw+bw/2-6,h-3);
      ctx.fillText((v0|0)+"",12+q*bw+4,h-16-bh);});}
  /* 三联曲线 */
  const t=TRK.res.t,xr=[t[0],t[t.length-1]||1];
  const mk=(id,title,unit,key,fn)=>{
    const cv=document.getElementById(id);if(!cv)return;
    plotXYMulti(cv,title,unit,[{c:C.strut,pts:tr.map((p,k)=>[t[k],fn?fn(p):(p[key]||0)])}],xr,t[i]);};
  mk("trkC1","车速 SPEED","m/s","vx");
  mk("trkC2","侧向加速度 LAT ACC","m/s²","ay");
  mk("trkC3","转向角 STEER","rad","delta");
}
function syncTrackUI(){
  const pb=document.getElementById("trkPlay"),sc=document.getElementById("trkScrub");
  if(pb)pb.textContent=TRK.playing?"⏸ 暂停":"▶ 播放";
  if(sc&&TRK.res){sc.max=TRK.res.trace.length-1;sc.value=TRK.i;}
}
function setTrkStatus(t,c){const e=document.getElementById("trkStatus");if(e){e.textContent=t;e.style.color=c||C.txt3;}}
function trackCSV(){
  if(!TRK.res){setTrkStatus("先运行一次仿真",C.ela);return;}
  const tr=TRK.res.trace,ks=Object.keys(tr[0]);
  const csv=[ks.join(",")].concat(tr.map(p=>ks.map(k=>p[k]).join(","))).join("\n");
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
  a.download="labsus_telemetry_"+TRK.preset+".csv";a.click();
}
if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ TPHYS, TRK, TRACK_PRESETS, trackPayload, trackFlagsNote, trackExit, applyTrackFrame, trackStep, fitTopViewToTrack, drawTrackOverlay, renderTrackTelemetry, syncTrackUI, setTrkStatus, trackCSV });
