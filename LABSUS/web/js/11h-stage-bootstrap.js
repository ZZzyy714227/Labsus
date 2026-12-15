
// Init Pure Suspension button
(function initPureSuspButton(){
  const btn = document.getElementById("pureSuspTg");
  if(!btn) return;
  btn.onclick = () => {
    const isCurrentlyPure = !S.show.frame_main && !S.show.frame_front && !S.show.frame_side && !S.show.frame_rear && !S.show.powertrain;
    if(isCurrentlyPure) {
      S.show.frame_main = 1; S.show.frame_front = 1; S.show.frame_side = 1; S.show.frame_rear = 1;
      S.show.powertrain = 1; S.show.steer_col = 1; S.show.master_cyl = 1; S.show.chassis = 1;
      btn.style.background = "rgba(255,255,255,0.06)";
      btn.style.borderColor = "rgba(255,255,255,0.12)";
      btn.style.color = "var(--ink-1)";
    } else {
      S.show.frame_main = 0; S.show.frame_front = 0; S.show.frame_side = 0; S.show.frame_rear = 0;
      S.show.powertrain = 0; S.show.steer_col = 0; S.show.master_cyl = 0; S.show.chassis = 0;
      btn.style.background = "rgba(241, 196, 15, 0.2)";
      btn.style.borderColor = "#f1c40f";
      btn.style.color = "#f1c40f";
    }
    rebuild();
    if(typeof CAR3D_GL !== "undefined") CAR3D_GL.syncControlsUI();
    if(typeof UI !== 'undefined' && UI.sync) UI.sync.forEach(f => { try{ f(); }catch(e){} });
  };
})();


/* =====================================================================
   GLOBAL PAGE BOOTSTRAP INITIALIZATION
   ===================================================================== */
const evalBtn = document.getElementById("evalModalBtn");
if(evalBtn) evalBtn.onclick = openSuspensionEvaluation;
const evalCloseBtn = document.getElementById("evalCloseBtn");
if(evalCloseBtn) evalCloseBtn.onclick = () => document.getElementById("suspEvalModal").classList.remove("show");

initSlopeStageEvents();
initSkidpadStageEvents();
initCircuitStageEvents();

if(typeof loadVehiclePreset === 'function') loadVehiclePreset("formula");
if(typeof CAR3D_GL !== 'undefined') CAR3D_GL.bindControls();
buildLeft();
buildRight();
rebuild();
initViews();
simulate(0.016);
simulate(0.016);
VW.forEach(v=>{sizeView(v);fitView(v);});
requestAnimationFrame(loop);

/* G13（2026-08-31）：start.bat 默认拉起后端引擎（:8001），页面加载后自动连接；
   引擎若未就绪则轮询重试（最多 5 次），不在线时静默回落内置 JS 求解器。 */
(function tryEngineConnect(retries){
  if(typeof ENG === 'undefined' || ENG.ok) return;
  if(typeof engineConnect === 'function') {
    engineConnect().then(()=>{
      if(!ENG.ok && retries > 0) setTimeout(()=>tryEngineConnect(retries-1), 1200);
    });
  }
})(5);

(function checkHttpOriginGuard(){
  if(typeof window === "undefined" || typeof location === "undefined" || typeof document === "undefined") return;
  if(location.protocol !== "file:") return;
  console.warn("[LABSUS] Open via local HTTP (start.bat or python -m http.server 8000 --directory LABSUS/web); ES Modules & Web Workers are blocked under file://.");
  if(!document.body || document.getElementById("labsusHttpWarn")) return;
  const bar = document.createElement("div");
  bar.id = "labsusHttpWarn";
  bar.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:99999;background:#7c2d12;color:#fef3c7;padding:8px 14px;font:600 13px/1.4 sans-serif;text-align:center;border-bottom:1px solid #f59e0b;";
  bar.textContent = "⚠ 请通过本地 HTTP 服务打开本页面（双击 LABSUS/start.bat 或运行 python -m http.server 8000 --directory LABSUS/web）：当前为 file:// 协议，Web Workers 多核并行与原生 ES 模块将被浏览器拦截。";
  document.body.appendChild(bar);
})();


if (typeof globalThis !== "undefined" && this !== globalThis) Object.assign(globalThis, { /* @esm-globals */ evalBtn, evalCloseBtn });
