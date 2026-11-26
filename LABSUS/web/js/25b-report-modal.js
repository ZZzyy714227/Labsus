"use strict";
/* ============================================================================
 * LABSUS · 25b-report-modal.js
 * 一键全量分析模态弹窗 UI 与 AI 调参闭环工作台 (附着于 global.FULL_REPORT)
 * ============================================================================ */
(function (global) {
  const FR = global.FULL_REPORT;
  if (!FR || !FR._ctx) return;
  const { fin, fmt, getLast, setLast, setCancel } = FR._ctx;
  let _activeTab = "summary"; // "summary" | "markdown" | "json" | "ai"
  /* --------------------------------------------------------------------------
   * 12. 一键全量分析模态弹窗 UI（自动注入样式与 DOM，兼容 v4 与 fullchassis 双入口）
   * -------------------------------------------------------------------------- */
  function ensureStylesAndModal() {
    if (typeof document === "undefined") return null;
    if (!document.getElementById("fullReportStyle")) {
      const st = document.createElement("style");
      st.id = "fullReportStyle";
      st.textContent = `
        /* ── 全量分析报告 · 阅读优先（G36，2026-11-24）──────────────────────
           三条硬约束：
           1) 颜色只走主界面 token（--ink-* / --pri* / --ok/warn/err / --hairline），
              明暗主题自动同源，不再在这里硬编码 #0d1117 之类；
           2) 内容一律衬线（--fr-serif），字号放大到 12.5~14px，靠「细线 + 留白」分层，
              不用彩色块、渐变、emoji 堆叠；
           3) 滚动只发生在 .fr-ai 与 .fr-body 两个容器里，且 .fr-ai 有高度上限 ——
              旧版把 AI 面板当普通块，面板一展开就把 .fr-body 顶出可视区（内容被裁掉）。 */
        .fr-backdrop{
          --fr-serif:"Palatino Linotype",Palatino,"Book Antiqua",Georgia,
                     "Songti SC","Source Han Serif SC","Noto Serif CJK SC","STSong","SimSun",serif;
          position:fixed;inset:0;z-index:100000;display:none;
          align-items:center;justify-content:center;padding:24px;
          background:rgba(4,7,12,.62);backdrop-filter:blur(10px) saturate(1.04);
          font-family:var(--fr-serif);color:var(--ink-1);letter-spacing:.005em;
        }
        [data-theme="light"] .fr-backdrop{background:rgba(96,88,78,.34)}
        .fr-backdrop.show{display:flex}
        /* 主界面有一条全局 button{flex:1;background:--glass-3;text-transform:uppercase}（fullchassis.css:197），
           弹窗里的按钮/页签必须显式复位，否则每个按钮都会被拉满整行、文字被强制大写。 */
        .fr-backdrop .fr-btn,.fr-backdrop .fr-tab{
          flex:0 0 auto;box-shadow:none;text-transform:none;letter-spacing:.02em;white-space:nowrap}
        .fr-backdrop .fr-btn{background:transparent;border:1px solid var(--glass-bd-2)}
        .fr-backdrop .fr-tab{background:transparent;border:0;border-bottom:2px solid transparent;border-radius:0}
        .fr-backdrop .fr-tab.on{background:transparent;border-bottom-color:var(--pri)}
        .fr-backdrop .fr-btn:active,.fr-backdrop .fr-tab:active{transform:none}
        .fr-box{display:flex;flex-direction:column;overflow:hidden;
          width:min(1220px,96vw);height:min(900px,92vh);
          background:var(--bg-base);border:1px solid var(--glass-bd-2);border-radius:16px;
          box-shadow:0 40px 120px -40px rgba(0,0,0,.85)}
        [data-theme="light"] .fr-box{box-shadow:0 30px 80px -34px rgba(60,52,44,.55)}
        .fr-hd{display:flex;align-items:center;gap:10px 24px;flex-wrap:wrap;
          padding:18px 28px 14px;background:var(--glass-2);border-bottom:1px solid var(--hairline)}
        .fr-title{flex:0 1 auto;font-size:17px;font-weight:600;letter-spacing:.01em;color:var(--ink-1)}
        .fr-opts{display:flex;align-items:center;gap:18px;margin-left:auto;font-size:13px;color:var(--ink-3)}
        .fr-opts label{display:inline-flex;align-items:center;gap:7px;cursor:pointer;color:var(--ink-3);transition:color .15s}
        .fr-opts label:hover{color:var(--ink-1)}
        .fr-opts input{width:13px;height:13px;accent-color:var(--pri);cursor:pointer}
        .fr-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:0 1 auto;justify-content:flex-start}
        .fr-btn{appearance:none;cursor:pointer;padding:7px 16px;border-radius:999px;
          border:1px solid var(--glass-bd-2);background:transparent;color:var(--ink-2);
          font:500 13.5px/1.15 var(--fr-serif);
          transition:background .16s,border-color .16s,color .16s}
        .fr-btn:hover{background:var(--glass-hov);color:var(--ink-1)}
        .fr-btn.pri{background:var(--pri-fill);border-color:var(--pri-bd);color:var(--pri)}
        .fr-btn.pri:hover{border-color:var(--pri);color:var(--pri-strong)}
        .fr-btn.ai{border-color:var(--pri-bd);color:var(--pri)}
        .fr-btn.ai:hover{background:var(--pri-fill)}
        .fr-btn.cls{border-color:var(--hairline);color:var(--ink-3)}
        .fr-btn.cls:hover{background:var(--err-fill);border-color:var(--err-fill);color:var(--err)}
        .fr-prog-wrap{display:flex;align-items:center;gap:16px;padding:11px 28px;border-bottom:1px solid var(--hairline)}
        .fr-prog-bar{flex:1;height:2px;background:var(--track);border-radius:2px;overflow:hidden}
        .fr-prog-fill{width:0;height:100%;background:var(--pri);transition:width .25s ease}
        .fr-prog-txt{min-width:300px;font-size:12px;color:var(--ink-3);font-variant-numeric:tabular-nums}
        /* AI 面板：输入区固定，只有「校验预览 + 复跑对比」那块滚动 —— 否则读结果时
           输入框会被滚出视口，且面板一长就把下面的 .fr-body 顶掉。 */
        /* AI 调参闭环 = 第 4 个页签：整屏独占、整屏滚动。
           旧版把它当"抽屉"塞在进度条和页签之间，面板一展开就抢正文空间 —— 那才是"看不全"的根。 */
        .fr-ai{display:none;flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;
          padding:22px 28px 30px;scrollbar-gutter:stable}
        .fr-ai.on{display:block}
        .fr-ai-hd{display:flex;align-items:baseline;gap:8px 20px;flex-wrap:wrap;margin-bottom:14px;
          font-size:12.5px;line-height:1.75;color:var(--ink-3)}
        .fr-ai-hd .hint{flex:1 1 420px}
        .fr-ai-hd code{font-family:var(--font-mono);font-size:12px;color:var(--ink-2)}
        .fr-ai-hash{white-space:nowrap;font-size:12.5px;color:var(--ink-3)}
        .fr-ai-hash b{font-family:var(--font-mono);font-weight:500;letter-spacing:.04em;color:var(--ink-1)}
        .fr-ai textarea{width:100%;min-height:88px;max-height:26vh;margin:12px 0 10px;resize:vertical;
          background:var(--well);color:var(--ink-1);border:1px solid var(--glass-bd-2);border-radius:10px;
          padding:12px 14px;font:12px/1.7 var(--font-mono)}
        .fr-ai textarea:focus{border-color:var(--pri-bd);box-shadow:var(--ring)}
        .fr-ai .fr-actions{margin-bottom:4px}
        .fr-tabs{display:flex;gap:28px;padding:0 28px;background:transparent;border-bottom:1px solid var(--hairline)}
        .fr-tab{appearance:none;cursor:pointer;background:none;border:none;border-bottom:2px solid transparent;
          padding:13px 1px 11px;color:var(--ink-3);font:500 14px/1 var(--fr-serif);letter-spacing:.02em;
          transition:color .15s,border-color .15s}
        .fr-tab:hover{color:var(--ink-2)}
        .fr-tab.on{color:var(--ink-1);border-bottom-color:var(--pri)}
        .fr-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:24px 28px 32px}
        .fr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:22px 30px;margin:4px 0 20px}
        .fr-card{padding:14px 0 0;border-top:1px solid var(--glass-bd-2)}
        .fr-card h4{margin:0 0 10px;font-size:13px;font-weight:600;color:var(--ink-2);letter-spacing:.05em}
        .fr-kv{display:flex;justify-content:space-between;gap:16px;padding:6px 0;
          border-bottom:1px dotted var(--hairline);font-size:13.5px}
        .fr-kv span{color:var(--ink-3);white-space:nowrap}
        .fr-kv b{color:var(--ink-1);font-weight:500;text-align:right;font-variant-numeric:tabular-nums}
        .fr-insight{margin:0 0 15px;padding:1px 0 1px 16px;border-left:2px solid var(--pri);
          font-size:14px;line-height:1.9;color:var(--ink-2)}
        .fr-ai table,.fr-compare{width:100%;border-collapse:collapse;margin:12px 0 6px;font-size:13px}
        .fr-ai th,.fr-compare th{padding:8px 12px 8px 0;text-align:left;white-space:nowrap;
          border-bottom:1px solid var(--glass-bd-2);color:var(--ink-3);
          font-size:11.5px;font-weight:600;letter-spacing:.09em;text-transform:uppercase}
        .fr-ai td,.fr-compare td{padding:9px 12px 9px 0;border-bottom:1px solid var(--hairline);
          color:var(--ink-2);vertical-align:top}
        .fr-ai td:first-child,.fr-compare td:first-child{color:var(--ink-1)}
        .fr-ai td:nth-child(2),.fr-ai td:nth-child(3),.fr-ai td:nth-child(4),
        .fr-compare td:nth-child(2),.fr-compare td:nth-child(3),.fr-compare td:nth-child(4){
          white-space:nowrap;font-variant-numeric:tabular-nums}
        .fr-ai td:last-child,.fr-compare td:last-child{max-width:52ch;font-size:12.5px;line-height:1.75;color:var(--ink-3)}
        /* 结论行：AI 页签整屏可滚，不再需要 sticky（sticky 会浮在表格上盖住数据） */
        .ai-loop-summary,.fr-ai-verdict{margin:14px 0 2px;padding:10px 0 0;
          border-top:1px solid var(--glass-bd-2);font-size:13px;line-height:1.7;color:var(--ink-2)}
        .err{margin:8px 0;color:var(--err);font-size:13px;line-height:1.7}
        .fr-pre{width:100%;height:100%;min-height:0;resize:none;padding:20px;
          background:var(--well);border:1px solid var(--hairline);border-radius:12px;
          color:var(--ink-2);font:12.5px/1.9 var(--font-mono)}
        .fr-ai::-webkit-scrollbar,.fr-body::-webkit-scrollbar{width:10px}
        .fr-ai::-webkit-scrollbar-thumb,.fr-body::-webkit-scrollbar-thumb{
          background:var(--glass-bd-2);background-clip:padding-box;border:3px solid transparent;border-radius:999px}
        .fr-ai::-webkit-scrollbar-thumb:hover,.fr-body::-webkit-scrollbar-thumb:hover{background:var(--ink-3)}
        @media (max-height:820px){.fr-ai{max-height:38vh}.fr-box{height:96vh}}
      `;
      document.head.appendChild(st);
    }

    let modal = document.getElementById("fullReportModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "fullReportModal";
      modal.className = "fr-backdrop";
      modal.innerHTML = `
        <div class="fr-box">
          <div class="fr-hd">
            <div class="fr-title">一键全量分析与终极数据报告</div>
            <div class="fr-opts">
              <label><input type="checkbox" id="frOptFsae" checked> 含 FSAE 三项赛</label>
              <label><input type="checkbox" id="frOptFsc"> 含 FSC 744m</label>
              <label><input type="checkbox" id="frOptProving" checked> 含试验场快检</label>
              <label><input type="checkbox" id="frOptShanghai"> 含上海赛道实跑（+25s）</label>
            </div>
            <div class="fr-actions">
              <button class="fr-btn pri" id="frRunBtn">重新全面分析</button>
              <button class="fr-btn ai" id="frCopyAiBtn">复制 AI 提示词</button>
              <button class="fr-btn" id="frExportMdBtn">导出 .md</button>
              <button class="fr-btn" id="frExportJsonBtn">导出 .json</button>
              <button class="fr-btn" id="frExportHtmlBtn">导出 HTML</button>
              <button class="fr-btn cls" id="frCloseBtn">关闭</button>
            </div>
          </div>
          <div class="fr-prog-wrap">
            <div class="fr-prog-bar"><div class="fr-prog-fill" id="frProgFill"></div></div>
            <div class="fr-prog-txt" id="frProgTxt">准备就绪</div>
          </div>
          <div class="fr-tabs">
            <button class="fr-tab on" data-frtab="summary">工程诊断总览</button>
            <button class="fr-tab" data-frtab="markdown">AI Markdown 原文</button>
            <button class="fr-tab" data-frtab="json">完整 JSON 数据</button>
            <button class="fr-tab" data-frtab="ai">AI 调参闭环</button>
          </div>
          <div class="fr-body" id="frBody"></div>
          <div class="fr-ai" id="frAiPane">
            <div class="fr-ai-hd">
              <span class="hint">把 AI 返回的 <code>LABSUS_PROPOSAL_V1</code> 粘进来 → ① 校验并预览 → ② 应用并复跑；不满意可回滚上一轮。</span>
              <span class="fr-ai-hash">当前分析 <b id="frAiHash">—</b><em id="frAiSegs" style="font-style:normal;margin-left:8px;color:var(--ink-3)"></em></span>
            </div>
            <textarea id="frAiInput" spellcheck="false" placeholder="在此粘贴 LABSUS_PROPOSAL_V1（可直接整段粘贴，围栏与前后解释文字会自动跳过）"></textarea>
            <div class="fr-actions">
              <button class="fr-btn" id="frAiCheckBtn">① 校验并预览</button>
              <button class="fr-btn pri" id="frAiApplyBtn">② 应用并复跑</button>
              <button class="fr-btn" id="frAiSaveSetupBtn" title="把当前整车调校永久固化为当前车型的预设并存档进方案库；切到其他车型再切回、或刷新页面都会一直保留">③ 固化为当前车型预设</button>
              <button class="fr-btn" id="frAiRollbackBtn">↺ 回滚上一轮</button>
              <button class="fr-btn cls" id="frAiUnpinBtn" style="display:none" title="清除当前车型的固化配置与草稿，还原到出厂预设">恢复此车出厂</button>
              <button class="fr-btn" id="frAiRebaseBtn" style="display:none">按当前分析重新盖章</button>
              <label style="margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-3);cursor:pointer"><input type="checkbox" id="frAiAutoDraftChk" checked> 切车/刷新自动保留调校</label>
            </div>
            <div id="frAiPreview"></div>
            <div id="frAiResult"></div>
          </div>
        </div>`;
      document.body.appendChild(modal);

      /* 恢复上次的赛段勾选（否则刷新后回到默认，hash 会"无故"变化） */
      try {
        const o = JSON.parse(localStorage.getItem("labsus-fr-opts") || "null");
        if (o) {
          [["frOptFsae", o.includeFsae], ["frOptFsc", o.includeFsc],
           ["frOptProving", o.includeProving], ["frOptShanghai", o.includeShanghai]].forEach(([id, v]) => {
            const el = document.getElementById(id);
            if (el && v != null) el.checked = !!v;
          });
        }
      } catch (e) { /* noop */ }

      modal.querySelector("#frCloseBtn").onclick = closeModal;
      modal.querySelector("#frRunBtn").onclick = () => runFromUI();
      modal.querySelector("#frCopyAiBtn").onclick = () => copyMarkdown();
      modal.querySelector("#frExportMdBtn").onclick = () => downloadText("md");
      modal.querySelector("#frExportJsonBtn").onclick = () => downloadText("json");
      modal.querySelector("#frExportHtmlBtn").onclick = () => downloadText("html");
      const aiCheck = modal.querySelector("#frAiCheckBtn");
      if (aiCheck) aiCheck.onclick = () => aiCheckProposal();
      const aiApply = modal.querySelector("#frAiApplyBtn");
      if (aiApply) aiApply.onclick = () => aiApplyProposal();
      const aiSaveSetup = modal.querySelector("#frAiSaveSetupBtn");
      if (aiSaveSetup) aiSaveSetup.onclick = () => aiPinCurrentSetup();
      const aiRoll = modal.querySelector("#frAiRollbackBtn");
      if (aiRoll) aiRoll.onclick = () => aiRollbackRound();
      const aiUnpin = modal.querySelector("#frAiUnpinBtn");
      if (aiUnpin) {
        aiUnpin.onclick = () => {
          const curVeh = (typeof S !== "undefined" && S && S.vehicleType) ? S.vehicleType : "formula";
          if (typeof confirm === "function" && !confirm("清除「" + curVeh + "」的固化配置与工作草稿，恢复出厂默认值？")) return;
          if (typeof loadVehiclePreset === "function") loadVehiclePreset(curVeh, { factory: true });
          const box = _aiEl("frAiResult");
          if (box) box.innerHTML = '<div class="fr-ai-verdict">已还原「' + _esc(curVeh) + '」为出厂默认预设（其余车型固化不受影响）。</div>';
        };
      }
      const aiAutoChk = modal.querySelector("#frAiAutoDraftChk");
      if (aiAutoChk) {
        if (typeof SETUPS !== "undefined" && SETUPS && typeof SETUPS.isAutoDraftEnabled === "function") {
          aiAutoChk.checked = SETUPS.isAutoDraftEnabled();
        }
        aiAutoChk.onchange = () => {
          if (typeof SETUPS !== "undefined" && SETUPS && typeof SETUPS.setAutoDraftEnabled === "function") {
            SETUPS.setAutoDraftEnabled(aiAutoChk.checked);
            if (aiAutoChk.checked && typeof SETUPS.saveDraft === "function") SETUPS.saveDraft("manual_toggle", (typeof S !== "undefined" && S) ? S.vehicleType : "formula");
          }
        };
      }
      const aiReb = modal.querySelector("#frAiRebaseBtn");
      if (aiReb) aiReb.onclick = () => aiRebase();
      modal.querySelectorAll(".fr-tab").forEach(btn => {
        btn.onclick = () => {
          _activeTab = btn.dataset.frtab;
          modal.querySelectorAll(".fr-tab").forEach(x => x.classList.toggle("on", x === btn));
          if (getLast()) renderModalContent(getLast());
        };
      });
    }
    return modal;
  }

  function updateModalProgress(pct, text) {
    if (typeof document === "undefined") return;
    const fill = document.getElementById("frProgFill");
    const txt = document.getElementById("frProgTxt");
    if (fill) fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    if (txt) txt.textContent = text;
  }

  function renderModalContent(rep) {
    if (typeof document === "undefined" || !rep) return;
    const body = document.getElementById("frBody");
    if (!body) return;

    /* 「AI 调参闭环」是独立页签：独占正文区并整屏滚动，不再挤在报告上方。
       切到它时不重绘 body（否则会冲掉已经填好的校验/对比结果）。 */
    const pane = document.getElementById("frAiPane");
    if (_activeTab === "ai") {
      body.style.display = "none";
      if (pane) pane.classList.add("on");
      const h = document.getElementById("frAiHash");
      const pkg = _pkg();
      if (h && pkg) h.textContent = pkg.hash;
      const sg = document.getElementById("frAiSegs");
      if (sg) sg.textContent = _segLabel();
      const ad = document.getElementById("frAiAutoDraftChk");
      if (ad && typeof SETUPS !== "undefined" && SETUPS && typeof SETUPS.isAutoDraftEnabled === "function") {
        ad.checked = SETUPS.isAutoDraftEnabled();
      }
      if (typeof SETUPS !== "undefined" && SETUPS && typeof SETUPS.syncUiWidgets === "function") {
        SETUPS.syncUiWidgets();
      }
      return;
    }
    if (pane) pane.classList.remove("on");
    body.style.display = "";

    if (_activeTab === "markdown") {
      body.innerHTML = `<textarea class="fr-pre" readonly>${(rep.markdown || "").replace(/</g, "&lt;")}</textarea>`;
      return;
    }
    if (_activeTab === "json") {
      const clean = Object.assign({}, rep);
      delete clean.markdown;
      body.innerHTML = `<textarea class="fr-pre" readonly>${JSON.stringify(clean, null, 2).replace(/</g, "&lt;")}</textarea>`;
      return;
    }

    const v = rep.vehicle || {}, sk = rep.staticKC || {}, r = rep.ride || {}, la = rep.lateral || {}, lo = rep.longitudinal || {}, cp = rep.capability || {}, f = rep.fsae || {};
    const insHtml = (rep.insights || []).map(s => `<div class="fr-insight">${s.replace(/</g, "&lt;")}</div>`).join("");
    const kv = (k, val) => `<div class="fr-kv"><span>${k}</span><b>${val}</b></div>`;

    body.innerHTML = `
      <div style="margin-bottom:14px;">${insHtml}</div>
      <div class="fr-grid">
        <div class="fr-card">
          <h4>车型与 K&C 静态总评</h4>
          ${kv("车型平台", `${v.vehicleName} (${v.vehicleType})`)}
          ${kv("总质量 / 簧载 / 轴距", `${fmt(v.mTotalKg, 0)}kg / ${fmt(v.mSprungKg, 0)}kg / ${fmt(v.wbMm, 0)}mm`)}
          ${kv("K&C 综合评分", `${fmt(sk.overallScore, 0)} / 100（${sk.counts.good} 优 · ${sk.counts.warn} 警 · ${sk.counts.bad} 差）`)}
          ${kv("准静态 TLLTD / 侧倾梯度", `${fmt(sk.quasiStatic && sk.quasiStatic.tlltdPct, 1)}% / ${fmt(sk.quasiStatic && sk.quasiStatic.rollGradDegPerG, 2)} °/g`)}
          ${kv("不足转向梯度", `${fmt(sk.quasiStatic && sk.quasiStatic.usGradDegPerG, 2)} °/g`)}
        </div>
        <div class="fr-card">
          <h4>垂向平顺性与模态台架</h4>
          ${kv("阶跃 T63 / 超调", `${fmt(r.step && r.step.t63Ms, 0)} ms / ${fmt(r.step && r.step.overshootPct, 1)}%`)}
          ${kv("扫频共振峰 / 传递率", `${fmt(r.sweep && r.sweep.peakFreqHz, 1)} Hz / ${fmt(r.sweep && r.sweep.peakTrans, 2)}x`)}
          ${kv("扫频等效阻尼比 ζ", fmt(r.sweep && r.sweep.zeta, 3))}
          ${kv("ISO-C 车身 RMS (60km/h)", `${fmt(r.randomIsoC60kmh && r.randomIsoC60kmh.bodyRmsMm, 2)} mm`)}
          ${kv("去阻尼主频", `${fmt(r.freeDecayNoDamp && r.freeDecayNoDamp.dominantFreqHz, 2)} Hz`)}
        </div>
        <div class="fr-card">
          <h4>横向与纵向台架</h4>
          ${kv("定圆极限峰值 ay", `${fmt(la.skidpadLimit && la.skidpadLimit.peakAyG, 3)} g`)}
          ${kv("实测多车速侧倾梯度", `${fmt(la.rollGradientDegPerG, 3)} °/g`)}
          ${kv("阶跃转向超调 / 上升", `${fmt(la.steerStep && la.steerStep.overshootPct, 1)}% / ${fmt(la.steerStep && la.steerStep.riseTimeMs, 0)} ms`)}
          ${kv("100→0 km/h 制动距离", `${fmt(lo.brake100kmh && lo.brake100kmh.stopDistM, 2)} m (推荐 brkF=${fmt(lo.brakeBiasSweep && lo.brakeBiasSweep.bestBias, 2)})`)}
          ${kv("能力包络 (ay / brk / acc)", `${fmt(cp.ayMaxG, 2)}g / ${fmt((cp.brakePeakMs2 || 0) / 9.81, 2)}g / ${fmt((cp.accelPeakMs2 || 0) / 9.81, 2)}g`)}
        </div>
        <div class="fr-card">
          <h4>FSAE 赛场与赛道评估</h4>
          ${f.skipped ? kv("FSAE 三项赛", "已跳过") : (
            kv("75m 直线加速", `${fmt(f.accel && f.accel.finalTime, 3)}s (${fmt(f.accel && f.accel.pts, 1)} / 100)`) +
            kv("八字绕环 Skidpad", `${fmt(f.skidpad && f.skidpad.finalTime, 3)}s (${fmt(f.skidpad && f.skidpad.pts, 1)} / 75)`) +
            kv("FSG 单圈 Autocross", `${fmt(f.autocrossFsg && f.autocrossFsg.finalTime, 2)}s (${fmt(f.autocrossFsg && f.autocrossFsg.pts, 1)} / 100)`) +
            kv("FSAE 组合总分", `${fmt(f.total275, 1)} / 275.0`)
          )}
          ${rep.tracks && rep.tracks.shanghaiEnvelope ? kv("上海赛道包络圈速", `${fmt(rep.tracks.shanghaiEnvelope.theoreticalLapSec, 2)} s`) : ""}
        </div>
      </div>
    `;
  }

  function openAndRun() {
    const modal = ensureStylesAndModal();
    if (!modal) return;
    modal.classList.add("show");
    runFromUI();
  }

  function runFromUI() {
    const g = id => { const el = document.getElementById(id); return el ? !!el.checked : false; };
    const opts = {
      includeFsae: document.getElementById("frOptFsae") ? g("frOptFsae") : true,
      includeFsc: g("frOptFsc"),
      includeProving: document.getElementById("frOptProving") ? g("frOptProving") : true,
      includeShanghaiLap: g("frOptShanghai")
    };
    /* 赛段勾选会改变分析内容（进而改变 hash），必须跟着会话记忆走 ——
       否则刷新后悄悄回到默认，就会出现"我没动过、hash 却变了"。 */
    try { localStorage.setItem("labsus-fr-opts", JSON.stringify(opts)); } catch (e) { /* noop */ }
    FR.runAll(opts);
  }

  /** 本次分析包含哪些赛段 —— hash 的一部分就在这些开关上，得让人看得见 */
  function _segLabel() {
    const g = id => { const el = (typeof document !== "undefined") ? document.getElementById(id) : null; return el ? !!el.checked : null; };
    const on = [];
    if (g("frOptFsae") !== false) on.push("FSAE");
    if (g("frOptFsc")) on.push("FSC744");
    if (g("frOptProving") !== false) on.push("试验场");
    if (g("frOptShanghai")) on.push("上海赛道");
    return on.length ? "（含 " + on.join(" · ") + "）" : "（仅基础台架）";
  }

  function closeModal() {
    setCancel(true);
    const modal = document.getElementById("fullReportModal");
    if (modal) modal.classList.remove("show");
  }

  /* 三件套（P2）：优先走 REPORT_PACKAGE（自包含 HTML / ANALYSIS_V2 / AI 提示词） */
  function _pkg() {
    const lr = getLast(); if (!lr) return null;
    if (typeof REPORT_PACKAGE === "undefined" || typeof REPORT_PACKAGE.build !== "function") return null;
    try { return REPORT_PACKAGE.build(lr); } catch (e) { return null; }
  }

  function copyMarkdown() {
    const pkg = _pkg();
    const lr = getLast(); const text = pkg ? pkg.markdown : (lr && lr.markdown);
    if (!text) return;
    if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        updateModalProgress(100, "📋 已复制 AI 提示词（" + (pkg ? "ANALYSIS_V2 三件套" : "旧版 Markdown") + "）到剪贴板");
      }).catch(() => {});
    }
  }

  function downloadText(ext) {
    const lr = getLast(); if (!lr || typeof document === "undefined") return;
    const pkg = _pkg();
    const isHtml = (ext === "html"), isJson = (ext === "json");
    let content, mime, suffix = "";
    if (isHtml) {
      content = pkg ? pkg.html : "";
      mime = "text/html;charset=utf-8";
    } else if (isJson) {
      if (pkg) { content = pkg.json; } else {
        const clean = Object.assign({}, lr); delete clean.markdown;
        content = JSON.stringify(clean, null, 2);
      }
      mime = "application/json;charset=utf-8";
    } else {
      content = pkg ? pkg.markdown : (lr.markdown || "");
      mime = "text/markdown;charset=utf-8";
    }
    if (!content) return;
    if (pkg && pkg.hash) suffix = "_" + pkg.hash;
    const blob = new Blob([content], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `LABSUS_FullReport_${(lr.vehicle && lr.vehicle.vehicleType) || "car"}${suffix}_${Date.now()}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  /* --------------------------------------------------------------------------
   * AI 回灌闭环（P3/P4）：解析 → 校验预览 → 人确认 → 应用 → 复跑 → 对比 → 回滚
   * -------------------------------------------------------------------------- */
  let _pendingProposal = null, _pendingAnalysis = null;

  function _loopAnalysis() {
    const pkg = _pkg();
    if (pkg && pkg.analysis) return pkg.analysis;
    const lr = getLast();
    if (typeof REPORT_PACKAGE !== "undefined" && REPORT_PACKAGE && REPORT_PACKAGE.toAnalysis && lr) {
      const a = REPORT_PACKAGE.toAnalysis(lr);
      a.hash = REPORT_PACKAGE.hash(a);
      return a;
    }
    return null;
  }

  function _aiEl(id) { return (typeof document !== "undefined") ? document.getElementById(id) : null; }
  function _esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

  /** 把 AI 页签的滚动定位到底部/顶部：校验结果与复跑对比都在列表下方，
      不滚过去用户会以为"又被截断了"。 */
  function _aiScroll(to) {
    const scr = _aiEl("frAiPane");
    if (!scr) return;
    try { scr.scrollTop = to === "bottom" ? scr.scrollHeight : 0; } catch (e) { /* noop */ }
  }

  function _fmtCmp(v) {
    if (v == null || typeof v !== "number" || !isFinite(v)) return "—";
    const a = Math.abs(v);
    return a >= 100 ? v.toFixed(0) : (a >= 10 ? v.toFixed(1) : (a >= 1 ? v.toFixed(2) : v.toFixed(3)));
  }

  function _compareHTML(cmp) {
    if (!cmp) return "";
    const rows = cmp.rows.map(r => '<tr><td>' + r.label + '</td><td>' + _fmtCmp(r.from) +
      '</td><td>' + _fmtCmp(r.to) + '</td><td>' + (r.delta == null ? "—" : (r.delta > 0 ? "+" : "") + _fmtCmp(Math.abs(r.delta))) +
      '</td><td>' + r.verdict + '</td></tr>').join("");
    return '<table class="fr-compare"><thead><tr><th>指标</th><th>改前</th><th>改后</th><th>Δ</th><th>判定</th></tr></thead><tbody>' +
      rows + '</tbody></table><div class="fr-ai-verdict">本轮：改善 ' + cmp.improved + ' 项 / 变差 ' + cmp.worsened + ' 项 · ' +
      (cmp.verdict === "overall-better" ? "✅ 整体变好" : (cmp.verdict === "overall-worse" ? "⚠ 整体变差" : "≈ 基本持平")) + '</div>';
  }

  function aiCheckProposal() {
    if (typeof AI_LOOP === "undefined") return;
    const pv = _aiEl("frAiPreview"), ta = _aiEl("frAiInput");
    const parsed = AI_LOOP.parse(ta ? ta.value : "");
    _pendingAnalysis = _loopAnalysis();
    if (!parsed.ok) {
      _pendingProposal = null;
      if (pv) pv.innerHTML = '<div class="err">✖ ' + parsed.errors.join("；") + '</div>';
      return;
    }
    const v = AI_LOOP.validate(parsed.proposal, _pendingAnalysis || {});
    _pendingProposal = v.ok ? parsed.proposal : null;
    if (pv) pv.innerHTML = AI_LOOP.previewHTML(parsed.proposal, _pendingAnalysis || {});
    /* 只有「盖章对不上」这一种失败是可以就地挽救的（白名单/边界错误必须回 AI 重出方案） */
    const rb = _aiEl("frAiRebaseBtn");
    if (rb) rb.style.display = (!v.ok && v.errors.length === 1 && /basedOn/i.test(v.errors[0])) ? "" : "none";
    _aiScroll("top");
    updateModalProgress(100, v.ok ? "✅ 方案校验通过：" + v.accepted.length + " 条待应用（点 ② 应用并复跑）"
                                  : "✖ 方案校验未通过（整份不会应用，见预览）");
  }

  /** 盖章不匹配时的一键补救：把方案的 basedOn 换成当前分析的 hash 再校验。
      只在「方案本身合格、只是车/版本变了」时给人用 —— 默认仍要求回 AI 重出，故带二次确认。 */
  function aiRebase() {
    if (typeof AI_LOOP === "undefined") return;
    const ta = _aiEl("frAiInput"), pkg = _pkg();
    if (!ta || !pkg) return;
    const parsed = AI_LOOP.parse(ta.value);
    if (!parsed || !parsed.ok) {
      const pv = _aiEl("frAiPreview");
      if (pv) pv.innerHTML = '<div class="err">✖ 文本里没有可解析的 PROPOSAL JSON</div>';
      return;
    }
    const old = String((parsed.proposal && parsed.proposal.basedOn) || "—");
    const fresh = pkg.hash;
    if (old === fresh) { aiCheckProposal(); return; }
    if (typeof confirm === "function" &&
        !confirm("把 basedOn 从 " + old + " 改成当前分析的 " + fresh + "？\n\n" +
                 "确认「车没变、只是重新分析过」才这样做；否则请让 AI 基于新数据重出方案。")) return;
    parsed.proposal.basedOn = fresh;
    ta.value = JSON.stringify(parsed.proposal, null, 2);
    aiCheckProposal();
  }

  async function aiApplyProposal() {
    if (typeof AI_LOOP === "undefined") return;
    const box = _aiEl("frAiResult");
    if (!_pendingProposal) { if (box) box.innerHTML = '<div class="err">✖ 请先点「① 校验并预览」</div>'; return; }
    const n = (_pendingProposal.changes || []).length;
    if (typeof confirm === "function" && !confirm("将应用 " + n + " 条参数变更，并自动复跑全量分析（约 5 s）。\n确认应用？")) return;
    updateModalProgress(5, "🧠 应用 AI 方案…");
    const res = await AI_LOOP.runRound(_pendingProposal, _pendingAnalysis, {
      onProgress: (p, t) => updateModalProgress(p, t)
    });
    if (!res.ok) { if (box) box.innerHTML = '<div class="err">✖ ' + res.error + '</div>'; return; }
    const nextRep = res.after || getLast(); setLast(nextRep);
    renderModalContent(nextRep);
    if (box) {
      box.innerHTML = '<div class="fr-ai-result">' + _compareHTML(res.compare) +
        '<div class="fr-ai-verdict">✅ 已应用 ' + (res.apply ? res.apply.applied.length : 0) +
        ' 条并复跑；第 ' + (res.historyRecord ? res.historyRecord.iteration : "?") +
        ' 轮已存档（刷新自动保留当前调校；可点「③ 固化到方案库」命名留档或「↺ 回滚上一轮」撤销）。</div></div>';
    }
    _aiScroll("bottom");
    updateModalProgress(100, "✅ 闭环完成：参数已应用 + 全量分析已复跑");
  }

  function aiPinCurrentSetup(customName) {
    const box = _aiEl("frAiResult");
    if (typeof setupSaveCurrent !== "function") {
      if (box) box.innerHTML = '<div class="err">✖ 方案库未加载（无法固化）</div>';
      return { ok: false };
    }
    const rep = getLast();
    const score = (rep && rep.staticKC && rep.staticKC.overallScore != null) ? (" " + Math.round(rep.staticKC.overallScore) + "分") : "";
    const iter = (typeof AI_LOOP !== "undefined" && AI_LOOP.historyList) ? AI_LOOP.historyList().length : 0;
    const veh = (typeof S !== "undefined" && S && S.vehicleType) ? S.vehicleType : "setup";
    const defName = "AI调校" + (iter > 0 ? (" #" + iter) : "") + " (" + veh + score + ")";
    let name = (typeof customName === "string") ? customName : defName;
    if (customName === undefined && typeof prompt === "function") {
      const inp = prompt("输入固化方案名称（同时永久固化为「" + veh + "」当前预设并存入方案库，切车/刷新均不丢）：", defName);
      if (inp === null) return { ok: false, cancelled: true };
      name = inp;
    }
    const pinOk = (typeof SETUPS !== "undefined" && SETUPS && typeof SETUPS.savePin === "function")
      ? SETUPS.savePin("ai_pin", veh) : false;
    const r = setupSaveCurrent(name);
    if (typeof renderSetupPanel === "function") {
      try { renderSetupPanel(); } catch (e) {}
    }
    if (box) {
      const msgHtml = r.ok
        ? ('<div class="fr-ai-verdict">🔒 已永久固化为「' + _esc(veh) + '」默认配置' + (pinOk ? '' : '（仅存方案库）') +
           '并存档至方案库「' + _esc(r.rec.name) + '」（共 ' +
           (typeof SETUPS !== "undefined" && SETUPS.list ? SETUPS.list.length : "?") +
           ' 条；切换到其他车型再切回或刷新页面均不会覆盖，点「恢复此车出厂」可还原）。</div>')
        : ('<div class="err">✖ 固化失败：' + _esc(r.msg || "未知错误") + '</div>');
      box.innerHTML = box.innerHTML ? (box.innerHTML + msgHtml) : msgHtml;
    }
    return Object.assign({}, r, { pinned: pinOk, veh: veh });
  }

  function aiRollbackRound() {
    if (typeof AI_LOOP === "undefined") return;
    const box = _aiEl("frAiResult");
    const h = AI_LOOP.historyList();
    if (!h.length || !h[0].snapshot) { if (box) box.innerHTML = '<div class="err">✖ 没有可回滚的轮次</div>'; return; }
    if (typeof confirm === "function" && !confirm("回滚到上一轮应用前的参数，并重新复跑分析？")) return;
    const ok = AI_LOOP.restore(h[0].snapshot);
    AI_LOOP.historyPush({ ts: new Date().toISOString(), rolledBackTo: h[0].ts, changes: [], compare: null });
    if (ok && typeof SETUPS !== "undefined" && SETUPS && SETUPS.isAutoDraftEnabled && SETUPS.isAutoDraftEnabled() && typeof SETUPS.saveDraft === "function") {
      SETUPS.saveDraft("ai_rollback", (typeof S !== "undefined" && S) ? S.vehicleType : "formula");
    }
    if (box) box.innerHTML = ok ? '<div class="fr-ai-verdict">↺ 已回滚到上一轮快照，正在复跑…</div>'
                              : '<div class="err">✖ 回滚失败（快照不可用）</div>';
    if (ok) runFromUI();
  }

  function bindTopButton() {
    if (typeof document === "undefined") return;
    const btn = document.getElementById("fullReportBtn");
    if (btn) btn.onclick = openAndRun;
  }

  FR._ui = { updateProgress: updateModalProgress, renderContent: renderModalContent };
  FR._ai = { pinSetup: aiPinCurrentSetup };
  FR.openAndRun = openAndRun;
  FR.closeModal = closeModal;

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindTopButton);
    else bindTopButton();
  }
})(typeof window !== "undefined" ? window : globalThis);
