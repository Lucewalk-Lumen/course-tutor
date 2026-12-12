/* ============================================================
   数字教材 · 应用主逻辑
   视图路由 / 书屋 / 详情 / 阅读器 / 搜索 / 知识星图 / 书签笔记 / 触屏横滑翻章
   ============================================================ */
(function () {
  "use strict";

  /* ================= 工具 ================= */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  // 富文本块只允许无属性白名单标签；带属性、未知标签与事件处理器一律保留为文本。
  const safeRich = (s) => esc(s).replace(/&lt;(\/?(?:strong|b|em|i|u|br|code|pre|ul|ol|li|blockquote|p|span))&gt;/gi, "<$1>");
  // 课程资源只走同源相对路径；HTML 转义不能阻止 javascript:、data: 或协议相对 URL。
  function safeAssetUrl(value, opts) {
    opts = opts || {};
    let raw = String(value == null ? "" : value).trim();
    if (!raw) return "";
    raw = raw.replace(/^\$\{CODEBUDDY_PLUGIN_ROOT\}\/shell\//, "");
    if (/[\u0000-\u001f\u007f\\]/.test(raw)) return "";
    let decoded = raw;
    try {
      for (let i = 0; i < 3; i++) {
        const next = decodeURIComponent(decoded);
        if (next === decoded) break;
        decoded = next;
      }
    } catch (e) { return ""; }
    if (!decoded || /[\u0000-\u001f\u007f\\]/.test(decoded)) return "";
    if (/^[a-z][a-z0-9+.-]*:/i.test(decoded) || decoded.startsWith("//")) return "";
    if (decoded.startsWith("/") || /^[a-z]:/i.test(decoded)) return "";
    const parts = decoded.split("/");
    if (parts.some(p => p === "..")) return "";
    const pathOnly = decoded.split(/[?#]/, 1)[0];
    if (opts.prefix && !pathOnly.toLowerCase().startsWith(opts.prefix)) return "";
    const exts = opts.exts || (opts.ext ? [opts.ext] : null);
    if (exts && !exts.some(ext => pathOnly.toLowerCase().endsWith(ext))) return "";
    return raw;
  }
  function safeColor(value, fallback) {
    const s = String(value == null ? "" : value).trim();
    return /^#[0-9a-f]{6}$/i.test(s) ? s : fallback;
  }
  // 供后加载的 interactive.js / kgraph.js 复用同一套校验；不新增脚本文件，不改变包文件集合。
  window.CourseSafe = Object.freeze({ esc, rich: safeRich, assetUrl: safeAssetUrl, color: safeColor });
  const CN = ["零","一","二","三","四","五","六","七","八","九","十","十一","十二"];

  /* ================= 章首导读语音（Web Speech API · 本机音色优先） =========
     浏览器或系统 TTS；优先 localService 音色。标注“在线”的音色可能由浏览器、
     操作系统或其语音云服务处理朗读文本；没有本机音色时由用户自行选择是否使用。 */
  const SPEECH = (function () {
    const synth = (typeof window !== "undefined" && window.speechSynthesis) || null;
    let voices = [], activeBtn = null, token = 0, keep = null, chosenURI = null;
    function supported() { return !!synth; }
    function loadVoices() { if (synth) { try { voices = synth.getVoices() || []; } catch (e) { voices = []; } } return voices; }
    function isOnlineVoice(v) {
      if (v && v.localService === false) return true;
      const n = String((v && (v.name || "") + " " + (v.voiceURI || "")) || "");
      return /online|cloud|remote|云端|在线/i.test(n);
    }
    // 本机服务优先；在线/云端/远程音色降权。自然音色只作小幅排序，不压倒隐私偏好。
    function voiceScore(v) {
      const n = (v.name || "") + " " + (v.voiceURI || "");
      let s = 0;
      if (v.localService === true) s += 200;
      if (isOnlineVoice(v)) s -= 160;
      if (/natural|neural/i.test(n)) s += 12;
      if (/xiaoxiao|yunxi|yunjian|xiaoyi|yunxia|yunfeng|hibiki|nanping|liaoning|shijing/i.test(n)) s += 8;
      if (/google.*(普通话|mandarin|zh)/i.test(n)) s += 5;
      if (/^zh[-_]CN/i.test(v.lang)) s += 20; else if (/^zh/i.test(v.lang)) s += 10;
      return s;
    }
    function pickVoice() {
      if (!voices.length) loadVoices();
      manualVoiceURI();
      // 用户明确选择优先于自动隐私排序，包括手动选择的在线音色。
      if (chosenURI) {
        const m = voices.find(v => (v.voiceURI || v.name) === chosenURI);
        if (m) return m;
      }
      const isZh = v => /^zh|^yue|^cmn/i.test(v.lang || "") || /Chinese|中文|普通话|粤语|Mandarin|Cantonese/i.test(v.name || "");
      const localZh = voices.filter(v => v.localService === true && isZh(v));
      if (localZh.length) {
        localZh.sort((a, b) => voiceScore(b) - voiceScore(a));
        return localZh[0];
      }
      const zh = voices.filter(isZh);
      zh.sort((a, b) => voiceScore(b) - voiceScore(a));
      return zh[0] || (voices[0] || null);
    }
    function listVoices() { if (!voices.length) loadVoices(); return voices.slice(); }
    function manualVoiceURI() {
      if (chosenURI === null) { try { chosenURI = store.get("voice", "") || ""; } catch (e) { chosenURI = ""; } }
      return chosenURI;
    }
    function setVoice(uri) { chosenURI = uri || null; try { store.set("voice", uri || ""); } catch (e) {} }
    function currentVoiceURI() { return manualVoiceURI() || (pickVoice() ? (pickVoice().voiceURI || pickVoice().name) : ""); }
    // 按句读切分，长句聚合到约 26 字，使引擎产生自然停顿，并规避 Chrome 长语音截断
    function chunk(s) {
      const withBreaks = s.replace(/([。！？；])/g, "$1\n");
      const segs = withBreaks.split("\n").map(t => t.trim()).filter(Boolean);
      const out = []; let cur = "";
      for (const seg of segs) {
        cur = cur ? cur + seg : seg;
        if (cur.length >= 34) { out.push(cur); cur = ""; }
      }
      if (cur) out.push(cur);
      return out.length ? out : [s];
    }
    function resetBtn(btn) {
      if (!btn) return;
      btn.classList.remove("speaking"); btn.removeAttribute("aria-pressed");
      const ic = btn.querySelector(".ico"); if (ic) ic.textContent = ic.dataset.orig || "🔊";
      const lb = btn.querySelector(".lbl"); if (lb) lb.textContent = lb.dataset.orig || "本章导读";
    }
    function markBtn(btn) {
      const ic = btn.querySelector(".ico"); if (ic && !ic.dataset.orig) ic.dataset.orig = ic.textContent.trim();
      const lb = btn.querySelector(".lbl"); if (lb && !lb.dataset.orig) lb.dataset.orig = lb.textContent.trim();
    }
    function stop() {
      token++;
      if (keep) { clearInterval(keep); keep = null; }
      if (synth) { try { synth.cancel(); } catch (e) {} }
      if (activeBtn) { resetBtn(activeBtn); activeBtn = null; }
    }
    function speak(text, btn) {
      if (!synth || !text) return;
      if (activeBtn === btn) { stop(); return; }   // 同一按钮再点 = 停止
      stop();
      markBtn(btn);
      const myToken = ++token;
      const clean = String(text).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const parts = chunk(clean);
      const v = pickVoice();
      let idx = 0;
      btn.classList.add("speaking"); btn.setAttribute("aria-pressed", "true");
      const ic = btn.querySelector(".ico"); if (ic) ic.textContent = "⏹";
      const lb = btn.querySelector(".lbl"); if (lb) lb.textContent = "停止朗读";
      activeBtn = btn;
      // Chrome 长语音会在 ~15s 静默挂起；短分句已缓解，再加周期性 resume 保活，避免后段变机械/停顿
      keep = setInterval(() => { if (myToken !== token) return; if (synth.speaking && !synth.paused) { try { synth.resume(); } catch (e) {} } }, 9000);
      function next() {
        if (myToken !== token) return;                 // 已被停止/新的朗读取代
        if (idx >= parts.length) { if (keep) { clearInterval(keep); keep = null; } resetBtn(btn); if (activeBtn === btn) activeBtn = null; return; }
        const u = new SpeechSynthesisUtterance(parts[idx++]);
        u.lang = "zh-CN";
        if (v) u.voice = v;
        u.rate = 0.98; u.pitch = 1.0; u.volume = 1.0;   // 略慢、自然音高
        const onDone = () => { if (myToken !== token) return; setTimeout(next, 220); };  // 句间自然停顿
        u.onend = onDone; u.onerror = onDone;
        synth.speak(u);
      }
      next();
    }
    function chapterText(ch) {
      const strip = s => String(s || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const out = ["本章导入。" + strip(ch.introPlain || ch.intro)];
      (ch.sections || []).forEach(s => {
        out.push("第" + s.num + "节。" + strip(s.title) + "。");
        (s.blocks || []).forEach(b => out.push(strip(b && b.html)));
      });
      if (ch.summary && ch.summary.length) { out.push("本章小结。"); ch.summary.forEach(b => out.push(strip(b && b.html))); }
      return out.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    }
    function speakChapter(ch, btn) { if (ch) speak(chapterText(ch), btn); }
    if (synth) {
      loadVoices();
      if (typeof synth.onvoiceschanged !== "undefined") synth.onvoiceschanged = loadVoices;
      document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
    }
    return { supported, speak, speakChapter, stop, listVoices, setVoice, currentVoiceURI, manualVoiceURI, pickVoice, voiceScore, isOnlineVoice };
  })();
  window.CourseSpeech = SPEECH;

  function ttsBtnHtml(id) {
    const dis = SPEECH.supported() ? "" : ' disabled title="当前浏览器不支持语音朗读"';
    return `<button type="button" class="tts-btn" id="${id}"${dis}>` +
           `<span class="ico">🔊</span><span class="lbl">本章导读</span></button>`;
  }

  /* ================= 学习目标（章首，可勾选自查） + 关键概念卡 ================= */
  function goalsHtml(ch) {
    if (!(Array.isArray(ch.goals) && ch.goals.length)) return "";
    const done = (store.get("goals:" + ch.num, {}) || {});
    const items = ch.goals.map((g, i) =>
      `<li><label><input type="checkbox" data-goal="${i}"${done[i] ? " checked" : ""}><span>${esc(g)}</span></label></li>`
    ).join("");
    const n = ch.goals.filter((_, i) => done[i]).length;
    return `<div class="goal-box" id="sec-goals">
      <div class="gb-head"><span class="gb-ico">🎯</span> 本章学习目标
        <span class="gb-sub">已达成 <b class="gb-count">${n}</b>/${ch.goals.length} · 学完逐条勾选</span></div>
      <ul class="gb-list">${items}</ul>
      <div class="gb-bar"><span class="gb-fill" style="width:${ch.goals.length ? (n / ch.goals.length * 100).toFixed(0) : 0}%"></span></div>
    </div>`;
  }
  function conceptsHtml(ch) {
    if (!(Array.isArray(ch.concepts) && ch.concepts.length)) return "";
    const cards = ch.concepts.map((c, i) =>
      `<div class="concept-card" id="sec-cpt-${i}" data-term="${esc(c.t)}">` +
      `<div class="cc-no">${i + 1}</div>` +
      `<div class="cc-body"><div class="cc-term">${esc(c.t)}<button class="cc-mark" data-cpt="${i}" title="收藏此知识点">🔖</button></div><div class="cc-def">${esc(c.d)}</div></div></div>`
    ).join("");
    return `<div class="concept-grid">${cards}</div>`;
  }

  /* B2: 案例结构化研读（决策点 / 理论对照 / 讨论问题） */
  function caseStudyHtml(ch) {
    const s = ch.case && ch.case.structured;
    if (!s) return "";
    const list = (items) => items && items.length
      ? `<ol class="csd-ol">${items.map((x, i) => `<li><span class="csd-num">${i + 1}</span><span class="csd-tx">${esc(x)}</span></li>`).join("")}</ol>` : "";
    const theory = (s.theory || []).length
      ? `<ul class="csd-map">${s.theory.map(t => `<li><span class="csd-fact">${esc(t[0])}</span><span class="csd-arrow" aria-hidden="true"></span><span class="csd-th">${esc(t[1])}</span></li>`).join("")}</ul>` : "";
    const hasAny = (s.decision && s.decision.length) || (s.theory && s.theory.length) || (s.discuss && s.discuss.length);
    if (!hasAny) return "";
    return `<div class="csd" id="sec-casestudy">
      <div class="csd-head">案例研读</div>
      ${s.decision && s.decision.length ? `<div class="csd-part"><div class="csd-h"><span class="csd-ic">◎</span>关键决策点</div>${list(s.decision)}</div>` : ""}
      ${theory ? `<div class="csd-part"><div class="csd-h"><span class="csd-ic">⧉</span>理论对照</div>${theory}</div>` : ""}
      ${s.discuss && s.discuss.length ? `<div class="csd-part"><div class="csd-h"><span class="csd-ic">✎</span>讨论问题</div>${list(s.discuss)}</div>` : ""}
    </div>`;
  }

  /* A2: 章间衔接条 — 前置/后续/跨域 */
  function chapterLinksBar(ch) {
    const prev = BOOK.chapters.find(c => c.num === ch.num - 1);
    const next = BOOK.chapters.find(c => c.num === ch.num + 1);
    const myLv = levelOf(ch.num);
    const prevLv = prev ? levelOf(prev.num) : null;
    const crossIn = prevLv && prevLv.id !== myLv.id;
    const crossOut = next && levelOf(next.num).id !== myLv.id;
    let html = '<div class="ch-links-bar">';
    if (prev) html += '<span class="cl-item cl-prev' + (crossIn ? ' cl-cross' : '') + '">← 前置：<b class="cl-ref" data-ch="' + esc(prev.num) + '">第' + CN[prev.num] + '章 ' + esc(prev.title) + '</b></span>';
    if (crossIn) html += '<span class="cl-zone-badge">🌊 跨入' + esc(myLv.name) + '</span>';
    if (next) html += '<span class="cl-item cl-next' + (crossOut ? ' cl-cross' : '') + '">后续：<b class="cl-ref" data-ch="' + esc(next.num) + '">第' + CN[next.num] + '章 ' + esc(next.title) + '</b> →</span>';
    html += '</div>';
    return html;
  }

  /* A1: 术语表总览视图 */
  let glFilter = "all";
  function renderGlossary() {
    const ZC = { individual: "#3fc8e8", group: "#38e1a0", leadership: "#8a7fe0", organization: "#e06ab0" };
    const all = [];
    BOOK.chapters.forEach(c => {
      const lv = levelOf(c.num);
      (c.concepts || []).forEach(item => all.push({ t: item.t, d: item.d, chNum: c.num, chTitle: c.title, zone: lv.id }));
    });
    const totalEl = $("#gl-total"); if (totalEl) totalEl.textContent = all.length;
    const zc = {}; BOOK.levels.forEach(lv => zc[lv.id] = all.filter(x => x.zone === lv.id).length);
    let chips = '<button class="cs-chip all' + (glFilter === "all" ? ' active' : '') + '" data-f="all"><span class="cc-t">全部海域</span><span class="cc-c">' + all.length + '</span></button>';
    BOOK.levels.forEach(lv => {
      chips += '<button class="cs-chip zone' + (glFilter === lv.id ? ' active' : '') + '" data-f="' + esc(lv.id) + '" style="--zc:' + (ZC[lv.id] || "#38e1ff") + '"><span class="cc-dot"></span><span class="cc-t">' + esc(lv.name) + '</span><span class="cc-c">' + (zc[lv.id] || 0) + '</span></button>';
    });
    $("#gl-filters").innerHTML = chips;
    $$("#gl-filters .cs-chip").forEach(b => b.onclick = () => { glFilter = b.dataset.f; renderGlossary(); });

    const cardHtml = (x) =>
      '<div class="gl-card" data-ch="' + x.chNum + '" data-s="' + esc((x.t + ' ' + x.d + ' ' + x.chTitle).toLowerCase()) + '">' +
      '<div class="gl-term">' + esc(x.t) + '</div><div class="gl-def">' + esc(x.d) + '</div>' +
      '<div class="gl-foot"><span class="gl-ref">第' + CN[x.chNum] + '章 ' + esc(x.chTitle) + '</span>' +
      '<button class="gl-map" data-ch="' + x.chNum + '" title="在知识星图中定位本章">🗺️ 图谱定位</button></div></div>';

    const zones = BOOK.levels.filter(lv => glFilter === "all" || glFilter === lv.id);
    $("#gl-body").innerHTML = zones.map(lv => {
      const color = ZC[lv.id] || "#38e1ff";
      const inZone = all.filter(x => x.zone === lv.id);
      if (!inZone.length) return "";
      const byCh = {}; inZone.forEach(x => { (byCh[x.chNum] = byCh[x.chNum] || []).push(x); });
      const chBlocks = BOOK.chapters.filter(ch => lv.chapters.includes(ch.num) && byCh[ch.num]).map(ch => {
        const items = byCh[ch.num];
        return '<div class="cs-chgrp"><h3 class="cs-ch-h"><span class="cs-ch-no">' + CN[ch.num] + '</span>' + esc(ch.title) +
          '<span class="cs-ch-cnt">' + items.length + '</span></h3><div class="gl-grid">' + items.map(cardHtml).join('') + '</div></div>';
      }).join("");
      return '<section class="cs-zone" style="--zc:' + color + '"><div class="cs-zone-hd"><div class="cs-zone-tx"><h2>' + esc(lv.name) +
        '<span class="cs-zone-en">' + esc(lv.en || "") + '</span></h2><p class="cs-zone-desc">' + esc(lv.desc || "") + '</p></div>' +
        '<span class="cs-zone-cnt">' + inZone.length + ' 条</span></div>' + chBlocks + '</section>';
    }).join("");

    const inp = $("#gl-search");
    if (inp) inp.oninput = () => {
      const q = inp.value.trim().toLowerCase();
      $$("#gl-body .gl-card").forEach(el => { el.style.display = !q || el.dataset.s.includes(q) ? '' : 'none'; });
      $$("#gl-body .cs-chgrp").forEach(g => {
        const vis = [...g.querySelectorAll('.gl-card')].some(c => c.style.display !== 'none');
        g.style.display = vis ? '' : 'none';
      });
      $$("#gl-body .cs-zone").forEach(z => {
        const vis = [...z.querySelectorAll('.gl-card')].some(c => c.style.display !== 'none');
        z.style.display = vis ? '' : 'none';
      });
    };
    $$("#gl-body .gl-card").forEach(el => el.addEventListener('click', (e) => {
      if (e.target.closest('.gl-map')) return;
      show("detail", { chapter: +el.dataset.ch });
    }));
    $$("#gl-body .gl-map").forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      show("graph");
      const num = +b.dataset.ch;
      setTimeout(() => { try { window.KGraph.highlightChapter(num); } catch (err) {} }, 80);
      toast('已在知识星图中定位第' + CN[num] + '章');
    }));
  }

  /* 案例库视图：案例按章节归类，可筛选/搜索/点开 PDF */
  let csFilter = "all";
  function renderCases() {
    const all = (typeof window !== "undefined" && window.CASES) ? window.CASES : [];
    const csHead = document.querySelector(".cs-head");
    if (!all.length) {
      if (csHead) csHead.style.display = "none";
      $("#cs-body").innerHTML = '<div class="cs-empty">本课程未内置案例库。<br>案例库是<b>可选模块</b>——需要时把案例 PDF 放入 <code>cases/</code>、在 <code>data/cases.js</code> 的 <code>window.CASES</code> 里登记条目，顶栏「📁 案例库」按钮会自动出现。</div>';
      const note = $("#cs-note"); if (note) note.textContent = "";
      return;
    }
    if (csHead) csHead.style.display = "";
    $("#cs-total").textContent = all.length;
    const ZC = { individual: "#3fc8e8", group: "#38e1a0", leadership: "#8a7fe0", organization: "#e06ab0" };
    const primaryCh = (c) => (c.chapters.length ? c.chapters[0] : 1);
    const primaryZone = (c) => levelOf(primaryCh(c));
    // 大类(海域)筛选 chips
    const zoneCounts = {}; BOOK.levels.forEach(lv => zoneCounts[lv.id] = 0);
    all.forEach(c => { zoneCounts[primaryZone(c).id] = (zoneCounts[primaryZone(c).id] || 0) + 1; });
    let chips = '<button class="cs-chip all' + (csFilter === "all" ? ' active' : '') + '" data-f="all"><span class="cc-t">全部海域</span><span class="cc-c">' + all.length + '</span></button>';
    BOOK.levels.forEach(lv => {
      chips += '<button class="cs-chip zone' + (csFilter === lv.id ? ' active' : '') + '" data-f="' + esc(lv.id) + '" style="--zc:' + (ZC[lv.id] || "#38e1ff") + '"><span class="cc-dot"></span><span class="cc-t">' + esc(lv.name) + '</span><span class="cc-c">' + (zoneCounts[lv.id] || 0) + '</span></button>';
    });
    $("#cs-filters").innerHTML = chips;
    $$("#cs-filters .cs-chip").forEach(b => b.onclick = () => { csFilter = b.dataset.f; renderCases(); });

    const cardHtml = (c) => {
      const primary = primaryCh(c);
      const related = c.chapters.filter(x => x !== primary);
      const rel = related.length
        ? '<div class="cs-rel">相关章节 · ' + related.map(x => '第' + CN[x] + '章').join(' ') + '</div>'
        : '<div class="cs-rel">&nbsp;</div>';
      const file = safeAssetUrl(c.file, { prefix: "cases/", ext: ".pdf" });
      const inner = '<span class="cs-accent"></span><div class="cs-title">' + esc(c.name) + '</div>' + rel +
        '<div class="cs-open">' + (file ? '打开 PDF<span class="cs-open-ic">↗</span>' : '案例文件路径不可用') + '</div>';
      return file
        ? '<a class="cs-card" href="' + esc(file) + '" target="_blank" rel="noopener">' + inner + '</a>'
        : '<div class="cs-card" aria-disabled="true" title="仅允许打开 cases/ 目录内的本地 PDF">' + inner + '</div>';
    };

    const zones = BOOK.levels.filter(lv => csFilter === "all" || csFilter === lv.id);
    $("#cs-body").innerHTML = zones.map(lv => {
      const color = ZC[lv.id] || "#38e1ff";
      const casesInZone = all.filter(c => primaryZone(c).id === lv.id);
      if (!casesInZone.length) return "";
      const byCh = {};
      casesInZone.forEach(c => { const n = primaryCh(c); (byCh[n] = byCh[n] || []).push(c); });
      const chBlocks = BOOK.chapters.filter(ch => lv.chapters.includes(ch.num) && byCh[ch.num]).map(ch => {
        const items = byCh[ch.num];
        return '<div class="cs-chgrp"><h3 class="cs-ch-h"><span class="cs-ch-no">' + CN[ch.num] + '</span>' + esc(ch.title) +
          '<span class="cs-ch-cnt">' + items.length + '</span></h3><div class="cs-grid">' + items.map(cardHtml).join("") + '</div></div>';
      }).join("");
      return '<section class="cs-zone" style="--zc:' + color + '">' +
        '<div class="cs-zone-hd"><span class="cs-zone-bar"></span><div class="cs-zone-tx"><h2>' + esc(lv.name) +
        '<span class="cs-zone-en">' + esc(lv.en || "") + '</span></h2><p class="cs-zone-desc">' + esc(lv.desc || "") + '</p></div>' +
        '<span class="cs-zone-cnt">' + casesInZone.length + ' 例</span></div>' + chBlocks + '</section>';
    }).join("") || '<div class="empty-hint">无匹配案例</div>';
    const note = $("#cs-note");
    if (note) note.innerHTML = all.length ? '📂 ' + all.length + ' 个案例 PDF 已随包内置于 <code>cases/</code> 目录，离线双击即可点开。' : '⚠️ 未载入案例数据（data/cases.js 缺失）。';
  }

  /* ============ C4 每日目标 + 连续打卡 / C3 跨设备快照 ============ */
  function todayKey(d) { return (d || new Date()).toISOString().slice(0, 10); }
  function dailyState() {
    return Object.assign({ targetMin: 20, history: {} }, store.get("daily", {}) || {});
  }
  function saveDaily(s) { store.set("daily", s); }
  function streakOf(s) {
    let days = 0; const d = new Date();
    if ((s.history[todayKey(d)] || 0) < s.targetMin) d.setDate(d.getDate() - 1);
    for (let i = 0; i < 3650; i++) {
      const k = todayKey(d);
      if ((s.history[k] || 0) >= s.targetMin) { days++; d.setDate(d.getDate() - 1); }
      else break;
    }
    return days;
  }
  let _readTimer = null, _readAcc = 0;
  function startReadTimer() {
    if (_readTimer) return;
    _readAcc = 0;
    _readTimer = setInterval(() => {
      _readAcc += 15;
      if (_readAcc >= 60) { addReadingMin(1); _readAcc = 0; }
    }, 15000);
  }
  function stopReadTimer() { if (_readTimer) { clearInterval(_readTimer); _readTimer = null; } }
  function addReadingMin(m) {
    const s = dailyState(); const t = todayKey();
    s.history[t] = (s.history[t] || 0) + m;
    saveDaily(s);
  }
  function exportSnapshot() {
    const data = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf("oblib:") === 0) data[k.slice(6)] = JSON.parse(localStorage.getItem(k));
      }
    } catch (e) { return toast("导出失败：" + e.message); }
    const keys = Object.keys(data);
    if (!keys.length) return toast("暂无学习数据可导出");
    const payload = { app: "数字教材", ver: 1, ts: new Date().toISOString(), keys: keys.length, data };
    const blob = new Blob([JSON.stringify(payload, null, 1)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "数字教材-学习进度-" + todayKey() + ".json";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast("📦 已导出进度快照（" + keys.length + " 项）");
  }
  function importSnapshot(file) {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const o = JSON.parse(r.result);
        const data = (o && o.data) ? o.data : o;
        let n = 0;
        for (const k in data) {
          const key = k.indexOf("oblib:") === 0 ? k : "oblib:" + k;
          try { localStorage.setItem(key, JSON.stringify(data[k])); n++; } catch (e) {}
        }
        if (!n) return toast("导入失败：文件内无有效数据");
        toast("✅ 已导入 " + n + " 项，正在刷新…");
        setTimeout(() => location.reload(), 700);
      } catch (e) { toast("导入失败：JSON 解析错误"); }
    };
    r.onerror = () => toast("导入失败：无法读取文件");
    r.readAsText(file);
  }

  /* A4: 学习仪表盘 + C3/C4 数据与目标 */

  /* D4 评价链：章节达成度纯本地聚合（io 判分事件 oblib:io:<章> + mcq 本地记录）。
     数据全部 localStorage+内存同步可读，打开抽屉时同步计算，零网络（P0 红线 §6-1）。
     纯函数，供 renderDashboard learn 分支调用；证据 = io(goalRef==gi) ∪ mcq(goalRef==gi)。 */
  function achPassLine() {
    const a = BOOK.meta && BOOK.meta.assessment;
    const n = a ? Number(a.pass_line) : NaN;
    return (n >= 0 && n <= 100) ? n : 60;   // meta.assessment.pass_line 缺省 60
  }
  function achChapter(c, passLine) {
    const ioEv = store.get("io:" + c.num, []) || [];
    const mrec = store.get("mcq:" + c.num, {}) || {};
    const perGoal = [];
    (c.goals || []).forEach((_, i) => {
      const gi = i + 1;
      let total = 0, right = 0, wrongSec = null;
      ioEv.forEach(ev => {
        if (ev && ev.goalRef === gi) {
          total++;
          if (ev.correct) right++;
          else if (!wrongSec && ev.sec) wrongSec = ev.sec;
        }
      });
      (c.mcq || []).forEach((m, mi) => {
        if (m && m.goalRef === gi && typeof mrec[mi] === "number") {
          total++;
          if (mrec[mi] === m.a) right++;
          else if (!wrongSec && m.sec) wrongSec = m.sec;
        }
      });
      perGoal.push({ gi, total, right, wrongSec });
    });
    const evd = perGoal.filter(g => g.total > 0);
    const pct = evd.length ? Math.round(evd.reduce((s, g) => s + g.right / g.total, 0) / evd.length * 100) : null;
    // 干预建议规则表 R1-R4：按序命中即停，每章最多 3 条；全章无证据不渲染建议（空态静默）
    const sug = [];
    const mcqDone = (c.mcq || []).filter((m, mi) => typeof mrec[mi] === "number").length;
    const mcqRight = (c.mcq || []).filter((m, mi) => typeof mrec[mi] === "number" && mrec[mi] === m.a).length;
    const pr = store.get("progress:" + c.num, null);
    const readPct = pr ? (pr.best || pr.pct || 0) : 0;
    if (evd.length && pct < passLine) {
      const sec = (evd.find(g => g.wrongSec) || {}).wrongSec;
      sug.push("达成度未过线，建议重读" + (sec ? "第" + (CN[sec] || sec) + "节并" : "") + "重做对应练习");
    }
    const untested = perGoal.filter(g => g.total === 0).map(g => g.gi);
    if (untested.length && evd.length) sug.push("目标 " + untested.join("、") + " 尚未自测");
    if (mcqDone >= 3 && Math.round(mcqRight / mcqDone * 100) < passLine) sug.push("自测正确率未过线，建议清空重做本章选择题");
    if (readPct < 50 && mcqDone > 0) sug.push("本章阅读进度不足一半，建议先读完再做自测");
    return { pct, perGoal, suggestions: sug.slice(0, 3), hasEvidence: evd.length > 0 };
  }

  /* D4 UI：章节达成度区块（learn tab 尾部）。复用 dt-bar/dr-item 结构与既有 token；
     新元素不用 emoji 图标（P0-1 增量）；点击行跳章复用 dr-item data-ch 模式。 */
  function achBlockHtml() {
    const passLine = achPassLine();
    const rows = BOOK.chapters.map(c => {
      const r = achChapter(c, passLine);
      const meter = r.hasEvidence
        ? '<span class="dr-bar"><i style="width:' + r.pct + '%"></i></span><span class="ach-pct' + (r.pct < passLine ? ' ach-low' : '') + '">' + r.pct + '%</span>'
        : '<span class="ach-pct ach-na">未自测</span>';
      const sug = r.suggestions.length
        ? '<div class="ach-sug">' + r.suggestions.map(s => '· ' + esc(s)).join('<br>') + '</div>'
        : '';
      return '<button class="dr-item ach-row" data-ch="' + c.num + '"><span class="dr-no">第' + CN[c.num] + '章</span>' +
        '<span class="dr-nm">' + esc(c.title) + '</span>' + meter + '</button>' + sug;
    }).join('');
    return '<div class="dash-record ach-block"><div class="dr-title">章节达成度（过线 ' + passLine + ' 分 · 本地作答聚合）</div>' +
      '<div class="dr-list">' + rows + '</div></div>';
  }

  /* D5/D6 评价模板区块（learn tab 达成度尾部，纯展示不打分——C3 裁决）。
     meta.assessment.templates 为空或缺省 → 整区块不渲染。模板间切换记 oblib:assessTpl
     （不进 clearLearningData keep 清单：清记录后回落首模板，可接受）。 */
  function tplBlockHtml() {
    const asmt = BOOK.meta && BOOK.meta.assessment;
    const tpls = (asmt && Array.isArray(asmt.templates)) ? asmt.templates : [];
    if (!tpls.length) return "";
    const cur = tpls.find(t => t && t.id === store.get("assessTpl", "")) || tpls[0];
    const dims = (cur.dims || []);
    const rows = dims.map(d =>
      '<tr><td>' + esc(d.name || '') + '</td><td>' + (Number(d.weight) || 0) + '%</td><td>' +
      esc(d.evaluator || '—') + '</td><td>' + esc(d.criterion || '—') + '</td></tr>').join('');
    const scoring = cur.scoring
      ? '<div class="tpl-note">评分：每维满分 ' + esc(String(cur.scoring.per_dim_max)) +
        '，每维合格 ' + esc(String(cur.scoring.pass_line)) +
        (cur.scoring.formula ? '，公式 ' + esc(String(cur.scoring.formula)) : '') + '（展示用，不在书屋内打分）</div>'
      : '';
    const vetos = (cur.veto || []).map(v =>
      '<div class="tpl-veto">否决项：' + esc(v.name || '') + '（' + esc(v.note || '') + '）——' +
      esc(v.action === "reject" ? "一票否决" : String(v.action || "")) + '</div>').join('');
    return '<div class="dash-record tpl-block"><div class="dr-title">评价模板（展示）</div>' +
      '<select id="tpl-select" class="rs-select">' +
      tpls.map(t => '<option value="' + esc(t.id) + '"' + (t.id === cur.id ? ' selected' : '') + '>' +
        esc(t.name || t.id) + (t.kind === 'scale7' ? '（七维量表）' : '（量规）') + '</option>').join('') +
      '</select>' +
      '<table class="tpl-table"><thead><tr><th>维度</th><th>权重</th><th>评价主体</th><th>判据</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' + scoring + vetos + '</div>';
  }

  function renderDashboard() {
    const el = $("#dash-section");
    if (!el) return;
    let chaptersRead = 0, mcqDone = 0, mcqRight = 0, goalsDone = 0, goalsTotal = 0;
    const records = [];
    BOOK.chapters.forEach(c => {
      const pr = store.get("progress:" + c.num, null);
      if (pr && (pr.best || pr.pct) > 5) { chaptersRead++; records.push({ num: c.num, title: c.title, pct: pr.best || pr.pct, at: pr.at || 0 }); }
      const rec = store.get("mcq:" + c.num, {}) || {};
      (c.mcq || []).forEach((m, i) => { if (typeof rec[i] === 'number') { mcqDone++; if (rec[i] === m.a) mcqRight++; } });
      const gmap = store.get("goals:" + c.num, {}) || {};
      (c.goals || []).forEach((_, i) => { goalsTotal++; if (gmap[i]) goalsDone++; });
    });
    records.sort((a, b) => b.at - a.at);
    const hasActivity = chaptersRead > 0 || mcqDone > 0 || goalsDone > 0;
    const d = dailyState();
    const todayMin = d.history[todayKey()] || 0;
    const streak = streakOf(d);
    const reached = todayMin >= d.targetMin;
    const goalPct = Math.min(100, Math.round(todayMin / d.targetMin * 100));
    const pRead = Math.round(chaptersRead / 12 * 100);
    const agoOf = (t) => { if (!t) return ''; const day = 86400000, n = Math.floor((Date.now() - t) / day); return n <= 0 ? '今天' : n === 1 ? '昨天' : n + ' 天前'; };
    const conceptCount = BOOK.chapters.reduce((s, c) => s + (c.concepts || []).length, 0);
    const dueCount = leitnerDue().length;
    const pGoals = goalsTotal ? Math.round(goalsDone / goalsTotal * 100) : 0;
    const pMcq = mcqDone ? Math.round(mcqRight / mcqDone * 100) : 0;

    const tile = (ic, cap, val, extra) =>
      '<div class="dtile"><div class="dt-top"><span class="dt-ic">' + ic + '</span><span class="dt-cap">' + cap + '</span></div>' +
      '<div class="dt-val">' + val + '</div>' + (extra || '') + '</div>';
    const bar = (p) => '<div class="dt-bar"><i style="width:' + p + '%"></i></div>';

    const recInner = records.length ? '<div class="dash-record"><div class="dr-title">最近阅读</div><div class="dr-list">' +
      records.slice(0, 6).map(r =>
        '<button class="dr-item" data-ch="' + r.num + '"><span class="dr-no">第' + CN[r.num] + '章</span>' +
        '<span class="dr-nm">' + esc(r.title) + '</span><span class="dr-bar"><i style="width:' + esc(r.pct) + '%"></i></span>' +
        '<span class="dr-pct">' + esc(r.pct) + '%</span></button>').join('') + '</div></div>' : '';

    // 继续阅读（并入面板顶部）
    let contTarget = null;
    BOOK.chapters.forEach(c => {
      const p = store.get("progress:" + c.num, null);
      if (!p) return;
      if (!contTarget) contTarget = { ch: c, p };
      else if (c.num > contTarget.ch.num && (p.pct < 95 || contTarget.p.pct >= 95)) contTarget = { ch: c, p };
    });
    const contRow = contTarget ? (() => {
      const { ch, p } = contTarget; const lv = levelOf(ch.num);
      return '<div class="dp-continue" id="dp-continue"><div class="dp-cont-l">' +
        '<span class="dp-cont-tag">继续阅读</span>' +
        '<span class="dp-cont-title">第' + CN[ch.num] + '章 ' + esc(ch.title) + '</span>' +
        '<span class="dp-cont-lv">' + esc(lv.name) + '</span></div>' +
        '<div class="dp-cont-bar"><i style="width:' + esc(Math.max(2, Math.min(100, p.pct))) + '%"></i><span>' + esc(p.pct) + '%</span></div>' +
        '<button class="dt-btn" id="dp-cont-go">继续 →</button></div>';
    })() : '';

    // 下拉切换分组，避免一屏堆太多功能
    const tab = store.get("dashTab", "overview");
    const open = !!store.get("dashOpen", false);
    const tabs = [["overview", "概览"], ["learn", "学习"], ["review", "复习"], ["data", "数据"]];
    const tabSel = '<label class="dp-tablbl">查看</label><select id="dash-tab" class="rs-select">' +
      tabs.map(t => '<option value="' + t[0] + '"' + (tab === t[0] ? ' selected' : '') + '>' + t[1] + '</option>').join('') + '</select>';

    let body = '';
    if (tab === "overview") {
      let t = tile(reached ? '🔥' : '🎯', '今日阅读', esc(todayMin) + ' <span class="dt-u">分钟</span>' + (reached ? ' <span class="dt-ok">已达标</span>' : ''),
        bar(goalPct) + '<label class="dt-set">目标 <input type="number" class="dd-target" id="dd-target" min="5" max="240" step="5" value="' + esc(d.targetMin) + '"> 分</label>');
      t += tile('📖', '阅读进度', chaptersRead + ' <span class="dt-u">/ 12 章</span>', bar(pRead));
      t += tile('🔥', '连续打卡', streak + ' <span class="dt-u">天</span>', '');
      body = '<div class="dash-tiles">' + t + '</div>' + recInner;
    } else if (tab === "learn") {
      let t = tile('◎', '目标达成', pGoals + ' <span class="dt-u">%</span>' + (goalsTotal ? ' <span class="dt-u">(' + goalsDone + '/' + goalsTotal + ')</span>' : ''), bar(pGoals));
      t += tile('✓', '自测正确', pMcq + ' <span class="dt-u">%</span>' + (mcqDone ? ' <span class="dt-u">(' + mcqRight + '/' + mcqDone + ')</span>' : ''), bar(pMcq));
      t += tile('◈', '概念卡', conceptCount + ' <span class="dt-u">条</span>', '<a class="dt-link" id="dash-gl-link">打开术语表 →</a>');
      body = '<div class="dash-tiles">' + t + '</div>' + achBlockHtml() + tplBlockHtml();
    } else if (tab === "review") {
      body = dueCount
        ? '<div class="dash-tiles">' + tile('↻', '待复习', dueCount + ' <span class="dt-u">张</span>', '<button class="dt-btn" id="dash-start-review">开始复习</button>') + '</div>'
        : '<div class="dp-empty">暂无到期需要复习的概念。学过并收藏的概念卡会按遗忘曲线（1/3/7/14/30 天）自动排入这里。</div>';
    } else {
      body = '<div class="dp-data">' +
        '<div class="dp-data-row"><span class="dp-foot-l"><span class="dt-ic">⛁</span>学习数据 · 跨设备同步（U 盘换机迁移全部进度）</span>' +
        '<span class="dt-acts"><button class="dt-btn" id="dd-export">📦 导出进度</button><button class="dt-btn" id="dd-import">📥 导入进度</button></span></div>' +
        '<div class="dp-data-row"><span class="dp-foot-l"><span class="dt-ic dt-ic-warn">⚠</span>清理本机学习记录（进度 / 笔记 / 书签 / 高亮 / 自测 / 复习；不影响字号主题等阅读设置）</span>' +
        '<span class="dt-acts"><button class="dt-btn dt-btn-danger" id="dd-clear">🗑 清理记录</button></span></div>' +
        '</div>';
    }

    const panel = '<div class="dp-head"><span class="dp-title">学情面板</span>' +
      '<div class="dp-ctrls">' + tabSel +
      '<button type="button" class="dp-close" id="dp-close" title="收起面板">✕</button>' +
      '</div></div>' +
      '<div class="dp-inner">' + contRow + body + '</div>';
    el.innerHTML = panel;
    el.classList.toggle("open", open);
    const fab = $("#dash-fab"); if (fab) fab.classList.toggle("hidden", open);
    const cb = $("#dp-close"); if (cb) cb.onclick = () => setDashOpen(false);
    const tabEl = $("#dash-tab"); if (tabEl) tabEl.onchange = () => { store.set("dashTab", tabEl.value); renderDashboard(); };
    const tplSel = $("#tpl-select"); if (tplSel) tplSel.onchange = () => { store.set("assessTpl", tplSel.value); renderDashboard(); };
    const glLink = $("#dash-gl-link"); if (glLink) glLink.onclick = (e) => { e.preventDefault(); show("glossary"); };
    const rBtn = $("#dash-start-review"); if (rBtn) rBtn.onclick = () => startReview();
    const rvClose = $("#rv-close"); if (rvClose) rvClose.onclick = () => { $("#review-overlay").classList.remove("open"); };
    const tgt = $("#dd-target"); if (tgt) tgt.onchange = () => { const s = dailyState(); s.targetMin = Math.max(1, Math.min(600, parseInt(tgt.value, 10) || 20)); saveDaily(s); renderDashboard(); toast('每日目标已设为 ' + s.targetMin + ' 分钟'); };
    const ex = $("#dd-export"); if (ex) ex.onclick = () => exportSnapshot();
    const im = $("#dd-import"); if (im) im.onclick = () => $("#dd-file").click();
    const clr = $("#dd-clear"); if (clr) clr.onclick = clearLearningData;
    $$("#dash-section .dr-item").forEach(el => el.onclick = () => show("reader", { chapter: +el.dataset.ch }));
    const cgo = $("#dp-cont-go"); if (cgo) cgo.onclick = () => { if (contTarget) show("reader", { chapter: contTarget.ch.num }); };
  }

  function setDashOpen(v) { store.set("dashOpen", !!v); renderDashboard(); }

  // 清理本机学习记录（保留阅读设置/主题/语音/标签选择）
  function clearLearningData() {    if (!window.confirm('确定清空本机学习记录？\n进度、笔记、书签、高亮、自测作答、复习排期都会被删除，且不可恢复。\n（字号、主题、语音等阅读设置不受影响）')) return;
    const keep = ["theme", "rs", "voice", "dashTab", "filehint-off"];
    try {
      const rm = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith("oblib:")) continue;
        const name = k.slice(6);
        if (keep.includes(name)) continue;
        if (name === "settings") continue;
        rm.push(k);
      }
      rm.forEach(k => localStorage.removeItem(k));
    } catch (e) {}
    renderDashboard();
    toast('已清空本机学习记录');
  }

  /* ================= 章节题图位 =================
      ch.image 存在 → 用图片；无图片（当前默认）→ 不渲染空横幅，避免破版。
      缺图三层降级（D2 定案 4）：①无字段返回空串；②图 404 → onerror 隐藏整个 figure；
      ③加载中 loading="lazy"。${CODEBUDDY_PLUGIN_ROOT}/shell/ 前缀在渲染时折算为壳内相对路径。*/
  function heroHtml(ch) {
    if (ch.image) {
      const lv = levelOf(ch.num);
      const src = safeAssetUrl(ch.image, { exts: [".png", ".jpg", ".jpeg", ".gif", ".webp"] });
      if (!src) return "";
      return `<figure class="ch-hero"><img src="${esc(src)}" alt="${esc(ch.title)}配图" loading="lazy" onerror="this.closest('figure').remove()">` +
             `<figcaption class="hero-cap">第${CN[ch.num]}章 · ${esc(ch.title)} — ${esc(lv.name)}</figcaption></figure>`;
    }
    return "";
  }

  /* ================= 自测选择题（单选 · 即时判分 · 本地记录） =========
     数据结构：ch.mcq = [{ q, opts:[..], a:<正确项下标>, why? }]  */
  const MKL = ["A", "B", "C", "D", "E", "F"];
  function mcqHtml(ch) {
    const saved = (store.get("mcq:" + ch.num, {}) || {});
    let html = `<div class="mcq" data-ch="${esc(ch.num)}">
      <div class="mcq-tools">
        <span class="mcq-score">已答 <b class="mcq-done">0</b> / ${ch.mcq.length} · 正确 <b class="mcq-right">0</b></span>
        <button type="button" class="mcq-reset">清空重做</button>
      </div>`;
    ch.mcq.forEach((m, i) => {
      const pick = saved[i];
      html += `<div class="mcq-item" data-i="${i}">
        <div class="mcq-stem"><span class="mcq-no">${i + 1}</span><span>${esc(m.q)}</span></div>
        <ul class="mcq-opts">`;
      (m.opts || []).forEach((o, j) => {
        const isPicked = pick === j;
        let status = "";
        if (isPicked) status = (j === m.a) ? "correct" : "wrong";
        html += `<li class="mcq-opt${isPicked ? " picked" : ""}" data-j="${j}"` +
                (status ? ` data-status="${status}"` : "") + `>` +
                `<span class="mk">${MKL[j] || (j + 1)}</span><span class="ot">${esc(o)}</span></li>`;
      });
      html += `</ul>`;
      if (typeof pick === "number") {
        const correct = pick === m.a;
        const jump = (!correct && m.sec) ? `<a class="mcq-jump" data-anchor="sec-${esc(m.sec)}">→ 重读第${CN[m.sec]}节</a>` : "";
        html += `<div class="mcq-expl"><span class="lbl">${correct ? "回答正确" : "参考答案 " + (MKL[m.a] || m.a + 1)}</span>${esc(m.why || "见对应小节要点。")}${jump}</div>`;
        html = html.replace(`data-i="${i}"`, `data-i="${i}" data-answered="1"`);
      } else {
        html += `<div class="mcq-expl hidden" data-expl></div>`;
      }
      html += `</div>`;
    });
    return html + `</div>`;
  }

  /* B4: MCQ 自适应路径判定 */
  function adaptiveNextBlock(ch, rec) {
    const total = ch.mcq ? ch.mcq.length : 0;
    let done = 0, right = 0;
    if (!total) return "";
    ch.mcq.forEach((m, i) => { if (typeof rec[i] === "number") { done++; if (rec[i] === m.a) right++; } });
    if (done < total) return ""; // not finished yet
    const pct = Math.round(right / total * 100);
    const nextCh = BOOK.chapters.find(c => c.num === ch.num + 1);
    const next = nextCh || BOOK.chapters.find(c => c.num === 1);
    let html = '<div class="adaptive-next">';
    if (pct >= 80) {
      html += '<div class="an-badge an-pass">✅ 掌握良好 (' + right + '/' + total + ' = ' + pct + '%)</div>';
      html += '<p>你已充分理解本章内容，建议进入下一章继续推进。</p>';
      if (nextCh) html += '<a class="an-action an-next" data-ch="' + nextCh.num + '">🌊 潜入第' + CN[nextCh.num] + '章 ' + esc(nextCh.title) + ' →</a>';
      else html += '<p class="dim">🎉 恭喜完成全部章节！</p>';
    } else if (pct >= 60) {
      html += '<div class="an-badge an-mid">⚠️ 基本掌握 (' + right + '/' + total + ')</div>';
      html += '<p>部分知识点尚需巩固，建议回看答错项对应的小节：</p>';
      const weakSecs = [...new Set(ch.mcq.map((m, i) => rec[i] !== m.a && m.sec ? m.sec : null).filter(Boolean))];
      html += '<div class="an-links">' + weakSecs.map(s => '<a class="an-jump" data-anchor="sec-' + esc(s) + '">第' + CN[s] + '节</a>').join(' ') + '</div>';
      if (nextCh) html += '<p class="dim">掌握后可继续：<a class="an-next-link" data-ch="' + nextCh.num + '">第' + CN[nextCh.num] + '章 ' + esc(nextCh.title) + ' →</a></p>';
    } else {
      html += '<div class="an-badge an-low">📖 需要深入复习 (' + right + '/' + total + ')</div>';
      html += '<p>本章核心概念理解不足，建议系统回读以下内容：</p>';
      const allSecs = ch.sections.map(s => s.num);
      html += '<div class="an-links">' + allSecs.map(s => '<a class="an-jump" data-anchor="sec-' + esc(s) + '">第' + CN[s] + '节</a>').join(' ') + '</div>';
      html += '<p class="dim">回读后点"清空重做"重新自测。</p>';
    }
    html += '</div>';
    return html;
  }
  function bindAdaptive(ch) {
    const root = $("#paper-body .mcq");
    if (!root) return;
    let block = root.querySelector(".adaptive-next");
    const rec = Object.assign({}, store.get("mcq:" + ch.num, {}) || {});
    const html = adaptiveNextBlock(ch, rec);
    if (!block && html) { block = document.createElement('div'); root.appendChild(block); }
    if (block) {
      block.outerHTML = html || '';
      // rebind clicks
      $$("#paper-body .an-jump").forEach(el => el.onclick = (e) => { e.preventDefault(); scrollToAnchor(el.dataset.anchor); });
      $$("#paper-body .an-next, .an-next-link").forEach(el => el.onclick = (e) => { e.preventDefault(); show("reader", { chapter: +el.dataset.ch }); });
    }
  }
  function bindMcq(ch) {
    const root = $("#paper-body .mcq");
    if (!root) return;
    const rec = Object.assign({}, store.get("mcq:" + ch.num, {}) || {});
    const refreshCount = () => {
      let done = 0, right = 0;
      ch.mcq.forEach((m, i) => {
        if (typeof rec[i] === "number") { done++; if (rec[i] === m.a) right++; }
      });
      const d = root.querySelector(".mcq-done"), r = root.querySelector(".mcq-right");
      if (d) d.textContent = done; if (r) r.textContent = right;
    };
    root.querySelectorAll(".mcq-item").forEach((item) => {
      const i = +item.dataset.i;
      const m = ch.mcq[i];
      if (typeof rec[i] === "number") {
        item.dataset.answered = "1";
        item.querySelectorAll(".mcq-opt").forEach((opt) => {
          const j = +opt.dataset.j;
          if (!opt.dataset.status && j === m.a) opt.dataset.status = "correct";
        });
      }
      item.querySelectorAll(".mcq-opt").forEach((opt) => {
        opt.addEventListener("click", () => {
          if (item.dataset.answered === "1") return; // 锁定，避免反复试探
          const j = +opt.dataset.j;
          rec[i] = j;
          store.set("mcq:" + ch.num, rec);
          item.dataset.answered = "1";
          item.querySelectorAll(".mcq-opt").forEach((o) => {
            o.classList.remove("picked");
            const oj = +o.dataset.j;
            if (oj === j) o.classList.add("picked");
            if (oj === m.a) o.dataset.status = "correct";
            else if (oj === j) o.dataset.status = "wrong";
          });
          let expl = item.querySelector(".mcq-expl");
          if (!expl) { expl = document.createElement("div"); expl.className = "mcq-expl"; item.appendChild(expl); }
          expl.classList.remove("hidden");
          const ok = j === m.a;
          const jump = (!ok && m.sec) ? `<a class="mcq-jump" data-anchor="sec-${esc(m.sec)}">→ 重读第${CN[m.sec]}节</a>` : "";
          expl.innerHTML = `<span class="lbl">${ok ? "回答正确" : "参考答案 " + (MKL[m.a] || m.a + 1)}</span>${esc(m.why || "见对应小节要点。")}${jump}`;
          const jlink = expl.querySelector(".mcq-jump");
          if (jlink) jlink.addEventListener("click", (e) => { e.preventDefault(); scrollToAnchor(jlink.dataset.anchor); });
          refreshCount();
          bindAdaptive(ch);
        });
      });
    });
    const reset = root.querySelector(".mcq-reset");
    if (reset) reset.addEventListener("click", () => {
      store.set("mcq:" + ch.num, {});
      renderReader(ch.num);
    });
    refreshCount();
    bindAdaptive(ch);
  }


  const fmtTime = (ts) => {
    const d = new Date(ts);
    return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  /* ================= 全局状态 ================= */
  const BOOK = window.BOOK_DATA;
  // 字数归一：作者未预置 chars/totalChars 时，按正文文本长度自动计算（避免统计显示 NaN）
  (function normalizeChars() {
    const strip = (h) => String(h || "").replace(/<[^>]+>/g, "");
    const chChars = (c) => {
      let n = strip(c.introPlain || c.intro).length;
      (c.sections || []).forEach(s => (s.blocks || []).forEach(b => n += strip(b.html).length));
      (c.summary || []).forEach(b => n += strip(b.html).length);
      if (c.case) { n += strip(c.case.title).length; (c.case.blocks || []).forEach(b => n += strip(b.html).length); }
      return n;
    };
    if (BOOK && Array.isArray(BOOK.chapters)) {
      BOOK.chapters.forEach(c => { if (typeof c.chars !== "number") c.chars = chChars(c); });
      if (typeof BOOK.totalChars !== "number") BOOK.totalChars = BOOK.chapters.reduce((s, c) => s + (c.chars || 0), 0);
    }
  })();
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem("oblib:" + k); return v ? JSON.parse(v) : d; }
      catch (e) { return d; }
    },
    set(k, v) { try { localStorage.setItem("oblib:" + k, JSON.stringify(v)); } catch (e) {} },
  };

  const state = {
    view: "shelf",               // shelf | detail | reader | graph
    chapter: null,               // 当前章对象
    filter: "all",
  };

  let ocean = null;
  let lastReaderChapter = 1;   // 记录最近阅读章节, 让"上/下一章"按钮与键盘在任何视图都能翻章(不在阅读视图时自动进入)

  /* ================= 阅读设置（字号 / 行距 / 字体 / 主题） =================
     全部持久化到 localStorage；用 CSS 变量下发，改一次全站生效。 */
  const   RS_DEFAULTS = { fs: 17.5, lh: 2.05, font: "sans", theme: "paper" };
  const RS_FONTS = {
    serif: '"Times New Roman","Songti SC","Noto Serif CJK SC","Source Han Serif SC","STSong",serif',
    sans: '"Microsoft YaHei","PingFang SC","Hiragino Sans GB",sans-serif',
    kai: '"Times New Roman","Kaiti SC","STKaiti","KaiTi","Noto Serif CJK SC",serif',
  };
  const RS_THEME_LABEL = { paper: "纸", dusk: "暮", night: "夜", mint: "薄荷", forest: "森林" };

  function getRS() {
    return Object.assign({}, RS_DEFAULTS, store.get("readSettings", {}) || {});
  }
  function applyRS() {
    const r = getRS();
    const root = document.documentElement;
    root.style.setProperty("--read-fs", r.fs + "px");
    root.style.setProperty("--read-lh", String(r.lh));
    root.style.setProperty("--read-font", RS_FONTS[r.font] || RS_FONTS.serif);
    root.setAttribute("data-theme", r.theme);
    const fs = $("#rs-fs"), lh = $("#rs-lh");
    if (fs) fs.value = r.fs;
    if (lh) lh.value = r.lh;
    const fv = $("#rs-fs-val"), lv = $("#rs-lh-val");
    if (fv) fv.textContent = r.fs + "px";
    if (lv) lv.textContent = Number(r.lh).toFixed(2);
    $$("#rs-font button").forEach((b) => b.classList.toggle("on", b.dataset.v === r.font));
    $$("#rs-theme button").forEach((b) => b.classList.toggle("on", b.dataset.v === r.theme));
  }
  function saveRS(patch) {
    store.set("readSettings", Object.assign(getRS(), patch));
    applyRS();
  }
  function populateVoices() {
    const sel = $("#rs-voice");
    if (!sel || !SPEECH.supported()) { if (sel) sel.disabled = !SPEECH.supported(); return; }
    const vs = SPEECH.listVoices();
    if (!vs.length) { setTimeout(populateVoices, 500); return; }  // 音色异步加载，稍后重试一次
    const cur = SPEECH.currentVoiceURI();
    // 方言友好名：按语音名称/语言码识别
    const friendly = (v) => {
      const n = (v.name || "") + " " + (v.voiceURI || "");
      const l = (v.lang || "").toLowerCase();
      if (/xiaobei|liaoning|northeast|东北|辽宁/i.test(n)) return " · 东北话";
      if (/shaanxi|sxiaoni|陕西/i.test(n)) return " · 陕西话";
      if (l.startsWith("zh-hk") || /hiugaai|hiumaan|hiuwai|wanlung|cantonese|粤|港/i.test(n)) return " · 粤语";
      if (l.startsWith("zh-tw") || /tiantian|chloe|hanyu|台/i.test(n)) return " · 台式中文";
      if (l.startsWith("zh-cn") || /xiaoxiao|xiaoyi|yunxi|yunjian|yunxia|yaoyao|huihui|kangkang|普通话/i.test(n)) return " · 普通话";
      return "";
    };
    const opt = (v) => {
      const uri = v.voiceURI || v.name;
      const online = SPEECH.isOnlineVoice(v) ? " ·可能在线" : (v.localService === true ? " ·本机" : "");
      return `<option value="${esc(uri)}"${uri === cur ? " selected" : ""}>${esc(v.name)}${friendly(v)}（${esc(v.lang)}${online}）</option>`;
    };
    const zh = [], other = [];
    vs.forEach(v => ((/^zh|^yue|^cmn/i.test(v.lang) || /Chinese|中文|普通话|粤语|台|Mandarin|Cantonese/i.test(v.name)) ? zh : other).push(v));
    sel.innerHTML = `<option value=""${!SPEECH.manualVoiceURI() ? " selected" : ""}>自动（优先本机音色）</option>` +
      (zh.length ? `<optgroup label="中文 / 方言">${zh.map(opt).join("")}</optgroup>` : "") +
      (other.length ? `<optgroup label="其他语言">${other.map(opt).join("")}</optgroup>` : "");
    // 报告四种目标方言可用性
    const all = vs.map(v => ((v.name || "") + " " + (v.voiceURI || "") + " " + (v.lang || "")).toLowerCase());
    const has = (re) => all.some(s => re.test(s));
    const avail = {
      "河南话": /(henan|zhengzhou|xiaoni.*henan)/i.test(all.join("|")),
      "四川话": /(sichuan|chengdu|yunye)/i.test(all.join("|")),
      "粤语": has(/zh-hk|cantonese|hiugaai|hiumaan|wanlung|粤/),
      "东北话": has(/xiaobei|liaoning|东北|辽宁/),
    };
    const note = $("#rs-note-inline");
    if (note) {
      const miss = Object.keys(avail).filter(k => !avail[k]);
      note.innerHTML = "本机可选方言：" + Object.entries(avail).map(([k, v]) => `${k}<b style="color:${v ? "#37c46a" : "#ff8a8a"}">${v ? "✔" : "✘"}</b>`).join("　") +
        (miss.length ? `<br>缺失（${miss.join("、")}）需：①用 Microsoft Edge 且已装对应语音包；或 ②预生成音频。浏览器内置 TTS 不提供这些方言。` : "") +
        "<br>「可能在线」的音色由浏览器或系统语音服务处理，朗读内容可能离开本机；自动模式优先选择本机音色，你仍可手动指定。";
    }
  }
  function bindReadingSettings() {
    const fs = $("#rs-fs"), lh = $("#rs-lh");
    if (fs) fs.addEventListener("input", () => saveRS({ fs: parseFloat(fs.value) }));
    if (lh) lh.addEventListener("input", () => saveRS({ lh: parseFloat(lh.value) }));
    const seg = (sel, key) => $$(sel + " button").forEach((b) =>
      b.addEventListener("click", () => saveRS({ [key]: b.dataset.v })));
    seg("#rs-font", "font");
    seg("#rs-theme", "theme");
    const btn = $("#btn-font"), panel = $("#rs-panel");
    populateVoices();
    const rv = $("#rs-voice");
    if (rv) rv.addEventListener("change", () => { SPEECH.setVoice(rv.value); toast(rv.value ? "已切换朗读音色" : "朗读音色已设为自动"); });
    if (btn && panel) {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        panel.classList.toggle("open");
        if (panel.classList.contains("open")) populateVoices();
      });
      document.addEventListener("click", (e) => {
        if (!panel.contains(e.target) && e.target !== btn) panel.classList.remove("open");
      });
    }
    const rst = $("#rs-reset");
    if (rst) rst.addEventListener("click", () => { saveRS(RS_DEFAULTS); toast("阅读设置已恢复默认"); });
  }

  /* ================= 划词高光（持久化 · 支持跨段落） ================= */
  function getHighlights() { return store.get("highlights", []) || []; }

  /* B3: 导出学习记录为 Markdown */
  function exportStudyNotes() {
    const lines = [];
    const d = new Date();
    lines.push('# 《' + BOOK.title + '》学习记录', '', '> 导出于 ' + d.toLocaleString(), '');
    const notes = getNotes();
    const bks = getBookmarks();
    const hls = getHighlights();
    const ans = getAnswers();
    if (notes.length) {
      lines.push('## 📝 笔记（' + notes.length + ' 条）', '');
      notes.forEach(n => {
        const ch = BOOK.chapters.find(c => c.num === n.ch);
        lines.push('- **第' + (ch ? CN[ch.num] + '章 ' + ch.title : '?') + '** 第' + CN[n.sec||0] + '节');
        if (n.quote) lines.push('  > ' + n.quote);
        lines.push('  ' + n.text);
      });
      lines.push('');
    }
    if (bks.length) {
      lines.push('## 🔖 书签（' + bks.length + ' 个）', '');
      bks.forEach(b => { lines.push('- 第' + (b.ch||'?') + '章 · ' + (b.title||b.chTitle||'')); });
      lines.push('');
    }
    if (hls.length) {
      lines.push('## 🖍 高亮（' + hls.length + ' 处）', '');
      hls.forEach(h => { lines.push('- 第' + (CN[h.ch]||h.ch||'?') + '章 第' + CN[h.sec||0] + '节：' + (h.text||'').slice(0, 100)); });
      lines.push('');
    }
    BOOK.chapters.forEach(c => {
      const gmap = store.get("goals:" + c.num, {}) || {};
      const mcqRec = store.get("mcq:" + c.num, {}) || {};
      const anyGoals = Object.values(gmap).some(v => v);
      const anyMcq = Object.keys(mcqRec).length;
      const anyAns = c.questions ? c.questions.some((_,i) => ans[c.num+'-'+(i+1)]) : false;
      if (anyGoals || anyMcq || anyAns) {
        lines.push('## 第' + CN[c.num] + '章 ' + c.title);
        if (anyGoals) {
          lines.push('', '### 🎯 学习目标');
          c.goals.forEach((g,i) => lines.push('- [' + (gmap[i]? 'x':' ') + '] ' + g));
        }
        if (anyMcq && c.mcq) {
          lines.push('', '### 📊 自测选择题');
          c.mcq.forEach((m,i) => {
            const picked = mcqRec[i];
            if (typeof picked !== "number") return;
            const ok = picked === m.a;
            lines.push('- Q' + (i+1) + ' ' + m.q.slice(0,60) + (m.q.length>60?'…':''));
            lines.push('  ' + (ok ? '✅ 正确' : '❌ 错选' + (MKL[picked]||'') + ' · 正确=' + (MKL[m.a]||'')));
          });
        }
        if (anyAns) {
          lines.push('', '### ✍️ 思考题作答');
          c.questions.forEach((q,i) => {
            const a = ans[c.num+'-'+(i+1)];
            if (a) { lines.push('- Q' + (i+1) + ' ' + q.slice(0,50) + '…'); lines.push('  > ' + a.slice(0, 200)); }
          });
        }
        lines.push('');
      }
    });
    lines.push('---', '*由数字教材导出*');
    const md = lines.join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = BOOK.title + '-学习记录-' + d.toISOString().slice(0,10) + '.md';
    a.click(); URL.revokeObjectURL(url);
    toast('📤 已导出 Markdown 学习记录');
  }


  function saveHighlights(list) { store.set("highlights", list); }

  /** 取 range 与某文本节点的交集偏移 */
  function _nodeOffsets(range, node) {
    const len = node.nodeValue.length;
    let s = -1, e = -1;
    for (let i = 0; i <= len; i++) {
      let c;
      try { c = range.comparePoint(node, i); } catch (e) { return null; }
      if (c >= 0 && s < 0) s = i;
      if (c <= 0) e = i;
    }
    return (s < 0 || e < s) ? null : [s, e];
  }

  /** 把一个 range 覆盖到的每个文本节点片段各自包进 <mark>（跨段落也成立） */
  function wrapRange(range, color) {
    const HLCLS = "hl hl-" + (color || "yellow");
    const body = $("#paper-body");
    if (!body) return 0;
    const nodes = [];
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (n.parentElement && n.parentElement.closest("mark.hl")) return NodeFilter.FILTER_REJECT;
        if (!range.intersectsNode(n)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    let count = 0;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      const off = _nodeOffsets(range, node);
      if (!off) continue;
      const [s, e] = off;
      let target = node;
      if (e < node.nodeValue.length) target.splitText(e);
      if (s > 0) target = target.splitText(s);
      const mark = document.createElement("mark");
      mark.className = HLCLS;
      target.parentNode.insertBefore(mark, target);
      mark.appendChild(target);
      count++;
    }
    return count;
  }

  /** 建立 #paper-body 的文本索引：拼接全文 + 每个文本节点的起始偏移 */
  function _textIndex() {
    const body = $("#paper-body");
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    let full = "", n;
    while ((n = walker.nextNode())) {
      if (!n.nodeValue) continue;
      nodes.push({ node: n, start: full.length });
      full += n.nodeValue;
    }
    return { full, nodes };
  }

  /** 渲染时把已存高光回填到 DOM（按文本精确匹配，允许多处同句） */
  function applyHighlights(ch) {
    const list = getHighlights().filter((h) => h.ch === ch.num);
    if (!list.length) return;
    for (const h of list) {
      const idx = _textIndex();
      let at = idx.full.indexOf(h.text);
      if (at < 0) continue;                    // 正文已改写，该高光自动失效（不硬套）
      const end = at + h.text.length;
      const hits = [];
      idx.nodes.forEach((it) => {
        const s = it.start, e = s + it.node.nodeValue.length;
        if (e <= at || s >= end) return;
        hits.push({ it, s: Math.max(0, at - s), e: Math.min(it.node.nodeValue.length, end - s) });
      });
      for (let i = hits.length - 1; i >= 0; i--) {
        const { it, s, e } = hits[i];
        let target = it.node;
        if (e < target.nodeValue.length) target.splitText(e);
        if (s > 0) target = target.splitText(s);
        const mark = document.createElement("mark");
        mark.className = "hl hl-" + (h.color || "yellow");
        mark.dataset.hid = h.id;
        target.parentNode.insertBefore(mark, target);
        mark.appendChild(target);
      }
    }
  }


  /* ================= 图标 ================= */
  const ICONS = {
    compass: "🧭", fingerprint: "🫆", scale: "⚖️", flame: "🔥", eye: "👁️",
    wave: "🌊", users: "👥", message: "💬", swords: "⚔️", flag: "🚩",
    layers: "🏛️", refresh: "🔄", book: "📘",
  };
  const icon = (name) => ICONS[name] || ICONS.book;

  /* ================= 视图路由 ================= */
  const views = ["shelf", "detail", "reader", "graph", "glossary", "cases"];
  function show(view, opts) {
    state.view = view;
    views.forEach((v) => $("#view-" + v).classList.toggle("active", v === view));
    const fab = $("#dash-fab"); if (fab) fab.classList.toggle("gone", view !== "shelf");
    if (view !== "shelf") { const dr = $("#dash-section"); if (dr) dr.classList.remove("open"); }
    window.scrollTo({ top: 0, behavior: "instant" });
    if (view === "shelf") renderShelf();
    if (view === "graph") renderGraph();
    if (view === "glossary") renderGlossary();
    if (view === "cases") renderCases();
    if (view === "detail" && opts && opts.chapter != null) renderDetail(opts.chapter);
    if (view === "reader" && opts && opts.chapter != null) renderReader(opts.chapter, opts.anchor);
    applyAmbient(view);
    syncHash();
    if (view === "reader") startReadTimer(); else stopReadTimer();
  }

  /* ================= 翻章入口：上一章 / 回页首 / 下一章 =================
     三种等价且可靠的入口：常驻按钮 / 键盘 / 触屏横滑。 */
  function goChapter(num) {
    const ch = BOOK.chapters.find((c) => c.num === num);
    if (ch) { show("reader", { chapter: ch.num }); return true; }
    return false;
  }
  function scrollTop() { window.scrollTo({ top: 0, behavior: "smooth" }); }

  /* 触屏横滑翻章（原快捷坞已移除：其翻章功能与工具条 ‹ ›、底部导航、键盘重复）。
     仅保留这套移动端横滑，其余入口不变。 */
  function bindTouchSwipe() {
    let sx = 0, sy = 0, st = 0, tracking = false;
    document.addEventListener("touchstart", (e) => {
      if (state.view !== "reader" || !state.chapter || e.touches.length !== 1) { tracking = false; return; }
      const t = e.touches[0];
      sx = t.clientX; sy = t.clientY; st = Date.now(); tracking = true;
    }, { passive: true });
    document.addEventListener("touchend", (e) => {
      if (!tracking || !state.chapter) return;
      tracking = false;
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Date.now() - st > 900) return;
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        const dir = dx > 0 ? 1 : -1;           // 右滑=下一章, 左滑=上一章(与键盘 → ← 一致)
        if (goChapter(state.chapter.num + dir)) toast(dir > 0 ? "→ 下一章" : "← 上一章");
        else toast(dir > 0 ? "已是末章" : "已是第一章");
      }
    }, { passive: true });
  }
  function syncHash() {
    const h = state.view === "shelf" ? "#/"
      : state.view === "graph" ? "#/graph"
      : `#/${state.view}/${state.chapter ? state.chapter.num : ""}`;
    history.replaceState(null, "", h);
  }
  function routeFromHash() {
    const h = location.hash;
    let m = h.match(/^#\/reader\/(\d+)/);
    if (m) return openChapter(+m[1], "reader");
    m = h.match(/^#\/detail\/(\d+)/);
    if (m) return openChapter(+m[1], "detail");
    if (h.match(/^#\/graph/)) return show("graph");
    if (h.match(/^#\/glossary/)) return show("glossary");
    if (h.match(/^#\/cases/)) return show("cases");
    show("shelf");
  }
  function openChapter(num, view) {
    const ch = BOOK.chapters.find((c) => c.num === num);
    if (!ch) return show("shelf");
    show(view, { chapter: ch.num });
  }

  /* ================= 顶栏 ================= */
  function bindTopbar() {
    $("#brand").addEventListener("click", () => show("shelf"));
    $("#btn-graph").addEventListener("click", () => show("graph"));
    $("#btn-shelf").addEventListener("click", () => show("shelf"));
    $("#btn-glossary").addEventListener("click", () => show("glossary"));
    $("#btn-cases").addEventListener("click", () => show("cases"));
    // 案例库为可选模块：无案例数据时隐藏顶栏入口
    if (!(window.CASES && window.CASES.length)) $("#btn-cases").classList.add("btn-off");

    const input = $("#search-input");
    let deb = null;
    input.addEventListener("input", () => {
      clearTimeout(deb);
      deb = setTimeout(() => doSearch(input.value.trim()), 220);
    });
    input.addEventListener("focus", () => { if (input.value.trim()) doSearch(input.value.trim()); });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".searchbox") && !e.target.closest(".search-results")) {
        $("#search-results").classList.remove("open");
      }
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { input.blur(); $("#search-results").classList.remove("open"); }
    });
  }

  /** 全站氛围层（2D 粒子场 / 海洋生物）按视图暂停：
      阅读视图需要安静的画布 —— 这是"读得进去"的前提。 */
  function applyAmbient(view) {
    const pause = (view === "reader");
    const full = document.body.classList.contains("reading-fs");
    if (ocean) ocean.paused = pause || full;
    if (window.SeaLife && typeof SeaLife.setPaused === "function") SeaLife.setPaused(pause || full);
    document.body.classList.toggle("ambient-paused", pause || full);
    document.body.classList.toggle("reader-mode", view === "reader");
  }

  /* ================= 书屋 ================= */
  function levelOf(chapterNum) {
    return BOOK.levels.find((l) => l.chapters.includes(chapterNum));
  }

  function bookCard(ch) {
    const lv = levelOf(ch.num);
    const chColor = safeColor(ch.color, "#3fc8e8");
    return `
      <div class="book3d" data-ch="${esc(ch.num)}" role="button" tabindex="0"
           aria-label="第${CN[ch.num]}章 ${esc(ch.title)}">
        <div class="inner" style="--c1:${chColor}cc;--c2:#072a44">
          <div class="face cover">
            <span class="cover-num" aria-hidden="true">${esc(ch.num)}</span>
            <div class="ch-no">第 ${CN[ch.num]} 章</div>
            <div class="ch-title">${esc(ch.title)}</div>
            <div class="ch-icon">${icon(ch.icon)}</div>
            <div class="ch-kw">${esc(ch.keywords.slice(0, 2).join(" · "))}</div>
          </div>
          <div class="spine"></div>
          <div class="pages"></div>
        </div>
        <div class="book-name">第${CN[ch.num]}章 ${esc(ch.title)}</div>
      </div>`;
  }

  /* ---------- 海域分区(书屋): 四层分析框架 -> 海洋动物部落(海底场景归类) ---------- */
  const ZONES = {
    individual: {
      zone: "光照带", zoneEn: "Sunlight Zone", depth: "0 – 200 m",
      tribe: "珊瑚礁鱼群", tribeEn: "Reef Fish Tribe", creature: "clownfish", icon: "🐠",
      color: "#3fc8e8", c1: "rgba(63,200,232,.16)", c2: "rgba(63,200,232,.03)",
      line: "rgba(63,200,232,.38)",
      hint: "阳光穿透的表层海域——个体如珊瑚礁鱼群,在光与浪间习得需要与动机",
    },
    group: {
      zone: "弱光带", zoneEn: "Twilight Zone", depth: "200 – 1000 m",
      tribe: "洄游鱼群", tribeEn: "Schooling Tribe", creature: "school", icon: "🐟",
      color: "#5b8cff", c1: "rgba(91,140,255,.15)", c2: "rgba(91,140,255,.03)",
      line: "rgba(91,140,255,.36)",
      hint: "光线渐弱的暮光海——个体汇成洄游鱼群,规范与沟通在暗流中成形",
    },
    leadership: {
      zone: "深海带", zoneEn: "Midnight Zone", depth: "1000 – 4000 m",
      tribe: "深海猎手", tribeEn: "Apex Predator Tribe", creature: "orca", icon: "🐋",
      color: "#8a7fe0", c1: "rgba(138,127,224,.15)", c2: "rgba(138,127,224,.03)",
      line: "rgba(138,127,224,.36)",
      hint: "永夜的午夜海——领导力如虎鲸巡游,在黑暗中指引方向",
    },
    organization: {
      zone: "深渊带", zoneEn: "Abyssal Zone", depth: "4000 m +",
      tribe: "珊瑚聚落", tribeEn: "Coral Colony Tribe", creature: "coral", icon: "🪸",
      color: "#e06ab0", c1: "rgba(224,106,176,.14)", c2: "rgba(224,106,176,.03)",
      line: "rgba(224,106,176,.36)",
      hint: "生物荧光的深渊——文化与结构如珊瑚虫聚成聚落,沉淀为稳定生态",
    },
  };
  function zoneOf(levelId) { return ZONES[levelId] || ZONES.individual; }

  /* 深度刻度尺: 随分区依次下潜 */
  function depthScaleHtml(activeDepth) {
    const marks = [
      { d: "0 m", z: "光照带" }, { d: "200 m", z: "弱光带" },
      { d: "1000 m", z: "深海带" }, { d: "4000 m", z: "深渊带" },
    ];
    return `<div class="depth-scale" aria-hidden="true">` +
      marks.map((m) => `<div class="ds-mark ${m.z === activeDepth ? "on" : ""}">
        <span class="ds-line"></span><span class="ds-d">${m.d}</span><span class="ds-z">${m.z}</span>
      </div>`).join("") + `</div>`;
  }


  /* B1: Leitner 间隔重复引擎 */
  const LEITNER = { boxes: [0,1,2,3,4], intervals: [0, 1, 3, 7, 14, 30], labels: ["新学","1天","3天","7天","14天","30天"] };
  function leitnerState() { return store.get("leitner", {}) || {}; }
  function leitnerSave(s) { store.set("leitner", s); }
  function leitnerDue() {
    const st = leitnerState(), now = Date.now();
    const cards = [];
    BOOK.chapters.forEach(c => (c.concepts||[]).forEach((item,i) => {
      const id = c.num + '-' + i;
      const rec = st[id];
      if (!rec) { cards.push({ id, term: item.t, def: item.d, ch: c.num, box: 0, due: 0, isNew: true }); }
      else if (rec.due <= now) cards.push({ id, term: item.t, def: item.d, ch: c.num, box: rec.box, due: rec.due });
    }));
    return cards.sort((a,b) => a.due - b.due);
  }
  function leitnerGrade(id, quality) { // quality: -1=hard, 0=good, 1=easy
    const st = leitnerState();
    const cur = st[id] || { box: 0 };
    if (quality === -1) cur.box = 0; // hard → reset
    else if (quality === 0) cur.box = Math.min(cur.box + 1, 4); // good → advance
    else cur.box = Math.min(cur.box + 2, 4); // easy → advance two
    const days = LEITNER.intervals[cur.box + 1] || 30;
    cur.due = Date.now() + days * 86400000;
    cur.ts = Date.now();
    st[id] = cur;
    leitnerSave(st);
  }
  let reviewQueue = [], reviewIdx = 0, reviewRevealed = false;
  function startReview() {
    reviewQueue = leitnerDue();
    reviewIdx = 0;
    if (!reviewQueue.length) { toast("🎉 今日无待复习概念"); return; }
    renderReviewCard();
    $("#review-overlay").classList.add("open");
  }
  function renderReviewCard() {
    const c = reviewQueue[reviewIdx];
    if (!c) { $("#review-overlay").classList.remove("open"); return; }
    const el = $("#review-card");
    if (!el) return;
    const pos = (reviewIdx + 1) + '/' + reviewQueue.length;
    const boxLabel = c.isNew ? "🆕 新学" : LEITNER.labels[c.box + 1] || "复习";
    reviewRevealed = false;
    el.innerHTML = '<div class="rc-hud"><span>' + pos + '</span><span class="rc-box">' + boxLabel + '</span></div>' +
      '<div class="rc-term">' + esc(c.term) + '</div>' +
      '<div class="rc-ch">第' + CN[c.ch] + '章</div>' +
      '<div class="rc-def hidden" id="rc-def">' + esc(c.def) + '</div>' +
      '<div class="rc-btns"><button class="rc-show" id="rc-reveal">显示答案</button></div>';
    $("#rc-reveal").onclick = () => {
      reviewRevealed = true;
      $("#rc-def").classList.remove("hidden");
      el.querySelector(".rc-btns").innerHTML =
        '<button class="rc-hard" data-q="-1">😓 困难</button><button class="rc-good" data-q="0">👍 一般</button><button class="rc-easy" data-q="1">😎 简单</button>';
      el.querySelectorAll("[data-q]").forEach(b => b.onclick = () => {
        leitnerGrade(c.id, +b.dataset.q);
        reviewIdx++;
        if (reviewIdx >= reviewQueue.length) {
          $("#review-overlay").classList.remove("open");
          toast("✅ 复习完毕！");
          renderDashboard();
        } else renderReviewCard();
      });
    };
  }

  function renderShelf() {
    // 统计
    $("#stat-chapters").textContent = BOOK.chapters.length;
    $("#stat-sections").textContent = BOOK.chapters.reduce((a, c) => a + c.sections.length, 0);
    $("#stat-chars").textContent = (BOOK.totalChars / 10000).toFixed(1) + "万";

    // 分类筛选(按海域)
    const filters = [{ id: "all", name: "全部海域", color: "#38e1ff", icon: "🌊" }]
      .concat(BOOK.levels.map((l) => {
        const z = zoneOf(l.id);
        return { id: l.id, name: z.zone + " · " + l.name, color: z.color, icon: z.icon };
      }));
    $("#shelf-filters").innerHTML = filters.map((f) => `
      <button class="filter-chip ${state.filter === f.id ? "active" : ""}" data-f="${esc(f.id)}">
        <span class="dot" style="background:${esc(f.color)};box-shadow:0 0 8px ${esc(f.color)}"></span>${esc(f.icon)} ${esc(f.name)}
      </button>`).join("");
    $$("#shelf-filters .filter-chip").forEach((b) =>
      b.addEventListener("click", () => { state.filter = b.dataset.f; renderShelf(); }));

    // 书屋分组(海洋动物部落 · 海底场景归类)
    const wrap = $("#shelf-wrap");
    const groups = state.filter === "all"
      ? BOOK.levels
      : BOOK.levels.filter((l) => l.id === state.filter);
    const creatureSvg = (id) => (window.Creatures ? Creatures.svg(id) : "");
    wrap.innerHTML = `<div class="shelf-ocean">` + groups.map((lv) => {
      const chs = BOOK.chapters.filter((c) => lv.chapters.includes(c.num));
      if (!chs.length) return "";
      const z = zoneOf(lv.id);
      return `
        <section class="shelf-section zone-${esc(lv.id)} biome"
                 style="--zc:${z.color};--zc1:${z.c1};--zc2:${z.c2};--zline:${z.line}">
          ${depthScaleHtml(z.zone)}
          <div class="shelf-label">
            <span class="zone-creature" aria-hidden="true">${creatureSvg(z.creature)}</span>
            <div class="zone-names">
              <span class="tribe-tag">🐚 海洋动物部落</span>
              <h2>${esc(z.tribe)}<span class="zone-dot">·</span>${esc(lv.name)}</h2>
              <span class="en">${esc(z.zone)} · ${esc(z.zoneEn)}</span>
            </div>
            <div class="zone-meta">
              <span class="depth-badge">${z.icon} ${esc(z.tribe)} · 下潜至 ${esc(z.depth)}</span>
              <span class="desc">${esc(z.hint)}</span>
            </div>
          </div>
          <div class="shelf">${chs.map(bookCard).join("")}</div>
        </section>`;
    }).join("") + `</div>`;

    $$(".book3d", wrap).forEach((el) => {
      const go = () => show("detail", { chapter: +el.dataset.ch });
      el.addEventListener("click", go);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    });

    renderDashboard();
  }

  /* ================= 详情 ================= */
  function renderDetail(num) {
    const ch = BOOK.chapters.find((c) => c.num === num);
    if (!ch) return show("shelf");
    state.chapter = ch;
    const lv = levelOf(ch.num);
    const chColor = safeColor(ch.color, "#3fc8e8");

    $("#detail-book").innerHTML = `
      <div class="inner" style="--c1:${chColor}cc;--c2:#072a44">
        <div class="face cover">
          <div class="ch-no">第 ${CN[ch.num]} 章 · ${esc(lv.name)}</div>
          <div class="ch-title">${esc(ch.title)}</div>
          <div class="ch-icon">${icon(ch.icon)}</div>
        </div>
        <div class="spine"></div>
        <div class="pages"></div>
      </div>`;
    $("#detail-info").innerHTML = `
      <span class="level-tag">${icon(ch.icon)} ${esc(lv.name)}层 · ${esc(lv.desc)}</span>
      <h1>第${CN[ch.num]}章 ${esc(ch.title)}</h1>
      <div class="sub">${esc(BOOK.title)} · 叙事教材</div>
      <div class="detail-stats">
        <div class="m"><b>${ch.sections.length}</b>小节</div>
        <div class="m"><b>${(ch.chars / 10000).toFixed(1)}万</b>字数</div>
        <div class="m"><b>${ch.questions.length}</b>思考题</div>
        <div class="m"><b>${Math.max(8, Math.round(ch.chars / 550))}</b>分钟</div>
      </div>
      <div class="detail-intro"><span class="block-label" style="color:#7de7f5;border-color:rgba(56,225,255,.4)">本章导入</span><br>${esc(ch.intro)}</div>
      <div class="kw-row">${ch.keywords.map((k) => `<span class="kw">${esc(k)}</span>`).join("")}</div>
      <div class="detail-actions">
        <button class="btn primary big" id="btn-read">🌊 潜入阅读</button>
        <button class="btn big" id="btn-mark-ch">🔖 收藏本章</button>
        ${SPEECH.supported() ? `<button type="button" class="tts-btn big" id="btn-tts"><span class="ico">🔊</span><span class="lbl">听本章导读</span></button>` : ""}
        ${SPEECH.supported() ? `<button type="button" class="tts-btn big" id="btn-tts-full"><span class="ico">🔊</span><span class="lbl">听本章全文</span></button>` : ""}
      </div>`;
    $("#btn-read").addEventListener("click", () => show("reader", { chapter: ch.num }));
    $("#btn-mark-ch").addEventListener("click", () => {
      addBookmark(ch.num, 0, `第${CN[ch.num]}章 ${ch.title}`);
    });
    const dtts = $("#btn-tts");
    if (dtts) dtts.addEventListener("click", () => SPEECH.speak(ch.introPlain || ch.intro, dtts));
    const dfull = $("#btn-tts-full");
    if (dfull) dfull.addEventListener("click", () => SPEECH.speakChapter(ch, dfull));

    // 目录
    const ol = chapterOutline(ch);
    const icOf = (id) => id === "sec-intro" ? "▸" : id === "sec-goals" ? "◎" : id === "sec-summary" ? "▤" : id === "sec-case" ? "▣" : id === "sec-concepts" ? "◈" : id === "sec-mcq" ? "✎" : id === "sec-questions" ? "✦" : "▪";
    const toc = [];
    ol.forEach((o, i) => {
      if (o.id === "sec-concepts") toc.push('<div class="toc-div"><span>复习巩固</span></div>');
      toc.push(`<div class="toc-item" data-anchor="${esc(o.id)}">
        <span class="no">${i + 1}</span><span class="t">${esc(o.label)}${o.count != null ? `（${o.count}）` : ""}</span><span class="arrow">→</span></div>`);
    });
    $("#detail-toc").innerHTML = toc.join("");
    $$("#detail-toc .toc-item").forEach((el) =>
      el.addEventListener("click", () => show("reader", { chapter: ch.num, anchor: el.dataset.anchor })));

    $("#detail-back").addEventListener("click", () => show("shelf"), { once: true });
  }

  /* ================= 阅读器 ================= */
  function blocksHtml(blocks) {
    if (!Array.isArray(blocks)) return "";
    let html = "", listBuf = [];
    const flushList = () => {
      if (listBuf.length) { html += `<ul class="plain">${listBuf.map((li) => `<li>${li}</li>`).join("")}</ul>`; listBuf = []; }
    };
    for (const b of blocks) {
      if (b.type === "h") { flushList(); html += `<h3 class="sub-heading">${safeRich(b.html)}</h3>`; }
      else if (b.type === "li") { listBuf.push(safeRich(b.html)); }
      else if (b.type === "io") { flushList(); html += (window.Interactive ? window.Interactive.render(b) : (b.html ? `<p>${safeRich(b.html)}</p>` : "")); }
      else if (b.type === "note") { flushList(); html += (window.Interactive ? window.Interactive.renderNote(b) : `<p>${safeRich(b.html || "")}</p>`); }
      else if (b.type === "media") { flushList(); html += (window.Interactive ? window.Interactive.renderMedia(b) : `<p>${safeRich(b.html || "")}</p>`); }
      else { flushList(); html += `<p>${safeRich(b.html)}</p>`; }
    }
    flushList();
    return html;
  }

  function renderReader(num, anchor) {
    const ch = BOOK.chapters.find((c) => c.num === num);
    if (!ch) return show("shelf");
    state.chapter = ch;
    lastReaderChapter = ch.num;
    const lv = levelOf(ch.num);

    // 侧栏目录
    $("#reader-side-title").innerHTML =
      `第${CN[ch.num]}章 ${esc(ch.title)}<span class="small">${esc(lv.name)} · ${esc(BOOK.title)}</span>`;
    // 章节切换下拉
    const csel = $("#chapter-switch");
    if (csel) {
      if (!csel._built) {
        csel.innerHTML = BOOK.chapters.map(c => `<option value="${esc(c.num)}">第${CN[c.num]}章 · ${esc(c.title)}</option>`).join("");
        csel._built = true;
        csel.addEventListener("change", () => { const v = +csel.value; if (v) show("reader", { chapter: v }); });
      }
      csel.value = String(ch.num);
    }
    const ol = chapterOutline(ch);
    const icOf = (id) => id === "sec-intro" ? "▸" : id === "sec-goals" ? "◎" : id === "sec-summary" ? "▤" : id === "sec-case" ? "▣" : id === "sec-concepts" ? "◈" : id === "sec-mcq" ? "✎" : id === "sec-questions" ? "✦" : "▪";
    let navHtml = "";
    ol.forEach((o, i) => {
      if (o.id === "sec-concepts") navHtml += '<div class="side-div"><span>复习巩固</span></div>';
      navHtml += `<div class="side-item" data-anchor="${esc(o.id)}"><span class="n">${i + 1}</span><span class="lb">${esc(o.label)}</span></div>`;
    });
    const nav = [navHtml];
    $("#reader-toc").innerHTML = nav.join("");
    $$("#reader-toc .side-item").forEach((el) =>
      el.addEventListener("click", () => scrollToAnchor(el.dataset.anchor)));

    // 正文
    let body = `
      <div class="ch-kicker">${esc(BOOK.title)} · 第${CN[ch.num]}章</div>
      <h1 class="ch-heading">${esc(ch.title)}</h1>
      <div class="ch-rule"></div>
      ${heroHtml(ch)}
      <div id="sec-intro">
        <div class="intro-head"><span class="block-label">本章导入</span></div>
        <p class="intro-lead">${esc(ch.intro)}</p>
      </div>
      ${chapterLinksBar(ch)}
      ${goalsHtml(ch)}`;
    ch.sections.forEach((s) => {
      body += `<h2 class="sec-heading" id="sec-${esc(s.num)}">第${CN[s.num]}节 ${esc(s.title)}</h2>${blocksHtml(s.blocks)}`;
    });
    body += `<h2 class="sec-heading" id="sec-summary">本章小结</h2>${blocksHtml(ch.summary)}`;
    if (ch.case) {
      body += `<h2 class="sec-heading" id="sec-case">案例分析</h2>
        <div class="case-box"><span class="block-label">${esc(ch.case.title)}</span>${blocksHtml(ch.case.blocks)}${caseStudyHtml(ch)}</div>`;
    }
    // 关键概念卡（章末巩固）
    if (Array.isArray(ch.concepts) && ch.concepts.length) {
      body += `<h2 class="sec-heading" id="sec-concepts">关键概念</h2>` + conceptsHtml(ch);
    }
    // 自测选择题（章节含 ch.mcq 时出现）
    if (Array.isArray(ch.mcq) && ch.mcq.length) {
      body += `<h2 class="sec-heading" id="sec-mcq">自测选择题</h2>` + mcqHtml(ch);
    }
    body += `<h2 class="sec-heading" id="sec-questions">思考题</h2>
      <div class="q-list">${ch.questions.map((q, i) => {
        const key = `${ch.num}-${i + 1}`;
        const ans = getAnswers()[key] || "";
        const ref = (window.BOOK_ANSWERS || {})[key];
        const hasRef = ref && ref.length;
        return `<div class="q-item" data-qkey="${esc(key)}">
          <div class="q-text">${esc(q)}</div>
          <div class="q-tools">
            <button type="button" class="q-btn" data-act="toggle-answer">✍️ 我的作答</button>
            ${hasRef ? `<button type="button" class="q-btn" data-act="toggle-ref">📌 参考要点</button>` : ""}
          </div>
          <textarea class="q-answer hidden" placeholder="写下你的思考（自动保存到本机）">${esc(ans)}</textarea>
          ${hasRef ? `<div class="q-ref hidden"><b>参考要点（作者提供）</b><ul>${ref.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>` : ""}
        </div>`;
      }).join("")}</div>`;
    $("#paper-body").innerHTML = body;

    // A2 章间衔接条：点击前置/后续 → 跳转
    $$("#paper-body .cl-ref").forEach(el => el.addEventListener("click", () => {
      show("reader", { chapter: +el.dataset.ch });
    }));
    // A3 已答题里的 mcq-jump 锚点（初始渲染时已有的）
    $$("#paper-body .mcq-jump").forEach(el => el.addEventListener("click", (e) => {
      e.preventDefault(); scrollToAnchor(el.dataset.anchor);
    }));

    // 思考题作答（本地保存；参考答案位由 data/answers.js 提供，默认空）
    $$("#paper-body .q-item").forEach((item) => {
      const key = item.dataset.qkey;
      const ta = item.querySelector(".q-answer");
      let t = null;
      ta.addEventListener("input", () => {
        clearTimeout(t);
        t = setTimeout(() => {
          const map = getAnswers();
          map[key] = ta.value;
          store.set("answers", map);
        }, 400);
      });
      $$(".q-btn", item).forEach((b) => b.addEventListener("click", () => {
        const act = b.dataset.act;
        if (act === "toggle-answer") {
          ta.classList.toggle("hidden");
          if (!ta.classList.contains("hidden")) ta.focus();
        } else if (act === "toggle-ref") {
          const ref = item.querySelector(".q-ref");
          if (ref) ref.classList.toggle("hidden");
        }
      }));
    });

    // 章首导读语音 + 自测选择题
    SPEECH.stop();
    const popAudio = $("#pop-audio");
    const rtts1 = $("#rtts-intro"), rtts2 = $("#rtts-full"), rttsStop = $("#rtts-stop");
    if (!SPEECH.supported()) { if (popAudio) popAudio.style.display = "none"; }
    if (rtts1) rtts1.addEventListener("click", () => SPEECH.speak(ch.introPlain || ch.intro, rtts1));
    if (rtts2) rtts2.addEventListener("click", () => SPEECH.speakChapter(ch, rtts2));
    if (rttsStop) rttsStop.addEventListener("click", () => SPEECH.stop());
    bindMcq(ch);

    // 交互块（io 四类）渲染后绑定判分（绑定模式对齐 bindMcq）
    if (window.Interactive) window.Interactive.bind($("#paper-body"), ch);
    attachIoResultListener(ch);

    // 学习目标勾选自查（本地持久化）
    $$("#paper-body .goal-box input[type=checkbox]").forEach((cb) => cb.addEventListener("change", () => {
      const map = Object.assign({}, store.get("goals:" + ch.num, {}) || {});
      map[cb.dataset.goal] = cb.checked;
      store.set("goals:" + ch.num, map);
      const box = cb.closest(".goal-box");
      const n = ch.goals.filter((_, i) => map[i]).length;
      const cnt = box.querySelector(".gb-count"), fill = box.querySelector(".gb-fill");
      if (cnt) cnt.textContent = n;
      if (fill) fill.style.width = (ch.goals.length ? n / ch.goals.length * 100 : 0).toFixed(0) + "%";
    }));

    // #6 知识点级书签：收藏单个概念卡
    $$("#paper-body .cc-mark").forEach((btn) => btn.addEventListener("click", () => {
      const card = btn.closest(".concept-card");
      addBookmark(ch.num, "cpt-" + btn.dataset.cpt, "知识点 · " + (card ? card.dataset.term : ""));
      btn.classList.toggle("on", getBookmarks().some((b) => b.key === ch.num + ":cpt-" + btn.dataset.cpt));
    }));
    $$("#paper-body .concept-card").forEach((card) => {
      const i = card.id.replace("sec-cpt-", "");
      const mk = card.querySelector(".cc-mark");
      if (mk) mk.classList.toggle("on", getBookmarks().some((b) => b.key === ch.num + ":cpt-" + i));
    });

    // 回填已保存的高光
    applyHighlights(ch);

    // 上下章导航
    const prev = BOOK.chapters.find((c) => c.num === ch.num - 1);
    const next = BOOK.chapters.find((c) => c.num === ch.num + 1);
    $("#reader-pagenav").innerHTML = `
      <div class="pagenav-card ${prev ? "" : "disabled"}" id="pn-prev">
        <div class="dir">← 上一章</div><div class="t">${prev ? `第${CN[prev.num]}章 ${esc(prev.title)}` : "已是第一章"}</div>
      </div>
      <div class="pagenav-card next ${next ? "" : "disabled"}" id="pn-next">
        <div class="dir">下一章 →</div><div class="t">${next ? `第${CN[next.num]}章 ${esc(next.title)}` : "已是末章"}</div>
      </div>`;
    if (prev) $("#pn-prev").addEventListener("click", () => show("reader", { chapter: prev.num }));
    if (next) $("#pn-next").addEventListener("click", () => show("reader", { chapter: next.num }));

    // 工具条
    bindReaderTools(ch);

    // 恢复阅读进度
    const saved = store.get("progress:" + ch.num, null);
    if (anchor) setTimeout(() => scrollToAnchor(anchor), 60);
    else if (saved && saved.y > 200) {
      setTimeout(() => window.scrollTo({ top: saved.y, behavior: "instant" }), 60);
      toast(`已从上次位置继续阅读（${saved.pct}%）`);
    }
    renderSidePanels(ch);
    updateBookmarkBtn(ch);
    setTimeout(updateProgress, 80);
  }

  /* ---- 判分事件监听（kb-io-result）：回流契约的壳侧挂点 ----
     interactive.js 每次判分 dispatch 该事件并写入 window.__ioEvents 环形缓冲；
     此处挂监听做轻量联动（学习目标可达性提示），不实现任何后端回流。 */
  let _ioListenerAttached = null;
  function attachIoResultListener(ch) {
    if (_ioListenerAttached) document.removeEventListener("kb-io-result", _ioListenerAttached);
    _ioListenerAttached = (e) => {
      const d = e.detail || {};
      if (d.chapter !== (ch && ch.num)) return;
      // 轻联动：判分事件仅作本地提示来源，不改变任何数据契约
    };
    document.addEventListener("kb-io-result", _ioListenerAttached);
  }

  /* ---- 导出学情回流 JSON（阅读器按钮，回流契约 student + events[{kp_id,kind,correct,ts}]） ---- */
  function exportReflow() {
    const events = [];
    // 1) io 判分事件（环形缓冲）
    (Array.isArray(window.__ioEvents) ? window.__ioEvents : []).forEach((e) => {
      events.push({ kp_id: e.kp_id, kind: e.kind, correct: !!e.correct, ts: e.ts, chapter: e.chapter, sec: e.sec, goalRef: e.goalRef });
    });
    // 2) mcq 本地作答记录（store 键 mcq:<章>）
    BOOK.chapters.forEach((c) => {
      const rec = store.get("mcq:" + c.num, {}) || {};
      (c.mcq || []).forEach((m, i) => {
        if (typeof rec[i] !== "number") return;
        events.push({
          kp_id: "ch" + c.num + "-goal" + (m.goalRef != null ? m.goalRef : "?"),
          kind: "mcq", correct: rec[i] === m.a, ts: Date.now(),
          chapter: c.num, sec: m.sec || null, goalRef: m.goalRef != null ? m.goalRef : null,
        });
      });
    });
    events.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    if (!events.length) { toast("暂无可导出的作答记录（先在教材里完成一次交互或自测）"); return; }
    const payload = {
      student: "local",           // 单机壳无账号体系，回流身份由接收端映射
      book: BOOK.title,
      exportedAt: new Date().toISOString(),
      events,
    };
    const blob = new Blob([JSON.stringify(payload, null, 1)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "教材学情回流-" + todayKey() + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast("已导出学情回流 JSON（" + events.length + " 条事件）");
  }

  /* ---- 🧪 自检报告：渲染 meta.bloomReport + meta.manifest（生成器产物，壳侧出口） ---- */
  /* 出版性门槛 → 可操作建议映射（壳侧常量）。
     选壳侧而非生成器内置的理由：publishGaps 的「事实清单」由生成器产出，「怎么办」属教师侧呈现职责；
     壳侧按子串匹配，对旧版生成器产物同样生效，生成器保持只报事实、不捆绑文案。 */
  const PUBLISH_GAP_ADVICE = [
    { key: "ISBN", advice: "向合作出版社提交选题申报，通过后按书号分配流程取得 ISBN；自建课程可先请教材管理部门推荐出版社，并准备选题材料（课程大纲 + 样章 + 编写团队信息）" },
    { key: "审核", advice: "在课程三件套的 config.json 补 review_status / review_by / review_date 字段（生成器会写入 meta.review），并按三审三校留存初审、复审、终审记录与签字日期后再发布" },
    { key: "封装", advice: "按 T/CADPA 55 填全 manifest 各字段（isbn / publisher / version / license），打包发布时随教材附带 manifest JSON，对齐 GB/T 41469 元数据项" },
    { key: "备案", advice: "向目标数字教材平台（国家智慧教育平台或校内平台）提交出版信息与样章，按 T/CADPA 58 接口约定走接入审核流程" },
    { key: "平台", advice: "向目标数字教材平台（国家智慧教育平台或校内平台）提交出版信息与样章，按 T/CADPA 58 接口约定走接入审核流程" },
  ];
  function gapAdvice(gapText) {
    const s = String(gapText);
    const hit = PUBLISH_GAP_ADVICE.find((m) => s.indexOf(m.key) !== -1);
    return hit ? hit.advice : "该项属出版/合规流程：先咨询学校教材管理部门或合作出版社，确认责任人与时间表后补办（静态壳无法代为完成）";
  }
  function ensureCheckOverlay() {
    let el = document.getElementById("check-overlay");
    if (el) return el;
    el = document.createElement("div");
    el.className = "check-overlay";
    el.id = "check-overlay";
    el.innerHTML =
      '<div class="check-panel" role="dialog" aria-label="教材自检报告">' +
      '<div class="check-head"><span class="check-title">教材自检报告</span>' +
      '<span class="check-acts"><button type="button" class="check-btn" id="check-print">打印</button>' +
      '<button type="button" class="check-btn" id="check-close">关闭</button></span></div>' +
      '<div class="check-body" id="check-body"></div></div>';
    document.body.appendChild(el);
    el.querySelector("#check-close").onclick = () => el.classList.remove("open");
    el.querySelector("#check-print").onclick = () => window.print();
    return el;
  }
  function buildCheckHtml(meta) {
    const br = meta.bloomReport, mf = meta.manifest;
    let html = "";
    if (br) {
      html += '<h3 class="check-h">目标—活动—评价对齐（布鲁姆层级）</h3>';
      html += '<p class="check-line">全书目标评价覆盖 <b>' + esc(String(br.totalCovered != null ? br.totalCovered : "—")) + "</b> / " + esc(String(br.totalGoals != null ? br.totalGoals : "—")) + '</p>';
      html += '<table class="check-table"><thead><tr><th>层级</th><th>目标</th><th>有活动</th><th>有评价</th><th>缺口</th></tr></thead><tbody>';
      (br.levels || []).forEach((lv) => {
        const s = (br.aggregate || {})[lv] || {};
        html += "<tr><td>" + esc(lv) + "</td><td>" + esc(String(s.goals != null ? s.goals : "—")) + "</td><td>" +
          esc(String(s.act != null ? s.act : "—")) + "</td><td>" + esc(String(s.eval != null ? s.eval : "—")) + "</td><td>" +
          esc(String(s.gap != null ? s.gap : "—")) + "</td></tr>";
      });
      html += "</tbody></table>";
      if (Array.isArray(br.chapters) && br.chapters.length) {
        html += '<h3 class="check-h">逐章覆盖（目标 · 布鲁姆层级 · 活动 · 评价）</h3>';
        br.chapters.forEach((c) => {
          html += '<p class="check-line"><b>第 ' + esc(String(c.num)) + " 章 " + esc(c.title || "") + '</b>：目标 ' + esc(String(c.goals != null ? c.goals : "—")) +
            "，已覆盖评价 " + esc(String(c.covered_eval != null ? c.covered_eval : "—")) +
            (Array.isArray(c.uncovered) && c.uncovered.length ? "，未覆盖：" + esc(c.uncovered.join("、")) : "") + "</p>";
          html += '<table class="check-table"><thead><tr><th>目标</th><th>布鲁姆层级</th><th>活动</th><th>评价</th></tr></thead><tbody>';
          (c.rows || []).forEach((r) => {
            html += "<tr><td>" + esc(String(r.goal)) + "</td><td>" + esc(String(r.bloom || "—")) + "</td><td>" +
              (r.activity ? "有" : "无") + "</td><td>" + (r.eval ? "有" : "无") + "</td></tr>";
          });
          html += "</tbody></table>";
        });
      }
    }
    if (mf) {
      html += '<h3 class="check-h">元数据与合规清单（manifest）</h3>';
      if (mf.standardRef) html += '<p class="check-line">依据标准：<b>' + esc(String(mf.standardRef)) + "</b></p>";
      if (mf.dc) {
        const dcRows = [["题名", "title"], ["创作者", "creator"], ["主题", "subject"], ["出版者", "publisher"], ["发布", "issued"], ["版次", "edition"], ["语言", "language"], ["受众", "audience"]];
        const seen = {};
        html += '<table class="check-table"><tbody>';
        dcRows.forEach(([lbl, k]) => {
          seen[k] = true;
          if (mf.dc[k] !== undefined && mf.dc[k] !== "") html += "<tr><td>" + esc(lbl) + "</td><td>" + esc(String(mf.dc[k])) + "</td></tr>";
        });
        Object.keys(mf.dc).forEach((k) => {   // 其余 dc.* 键逐项补显（description/identifier/modified 等）
          if (!seen[k] && mf.dc[k] !== "") html += "<tr><td>" + esc(k) + "</td><td>" + esc(String(mf.dc[k])) + "</td></tr>";
        });
        html += "</tbody></table>";
      }
      if (mf.attributes) {
        html += '<h4 class="check-h2">三层属性自评</h4><table class="check-table"><thead><tr><th>属性</th><th>自评</th><th>说明</th></tr></thead><tbody>';
        Object.keys(mf.attributes).forEach((k) => {
          const a = mf.attributes[k] || {};
          html += "<tr><td>" + esc(k) + "</td><td>" + (a.ok ? "达成" : "有边界") + "</td><td>" + esc(String(a.note || "")) + "</td></tr>";
        });
        html += "</tbody></table>";
      }
      if (mf.compliance) {
        html += '<h4 class="check-h2">合规自评（含出版性门槛）</h4><table class="check-table"><tbody>';
        Object.keys(mf.compliance).forEach((grp) => {
          const g = mf.compliance[grp] || {};
          Object.keys(g).forEach((k) => { html += "<tr><td>" + esc(grp + " · " + k) + "</td><td>" + esc(String(g[k])) + "</td></tr>"; });
        });
        html += "</tbody></table>";
      }
      if (Array.isArray(mf.publishGaps) && mf.publishGaps.length) {
        html += '<h4 class="check-h2">待补门槛（如实呈现，不夸大）</h4><ul class="check-list">' +
          mf.publishGaps.map((g) => '<li>' + esc(String(g)) +
            '<div class="check-gap-advice">建议：' + esc(gapAdvice(g)) + "</div></li>").join("") + "</ul>";
      }
      if (mf.aigcLabel) html += '<p class="check-line check-aigc">' + esc(String(mf.aigcLabel)) + "</p>";
    }
    if (!html) html = '<p class="check-line">本教材数据未包含 meta.bloomReport / meta.manifest（旧式骨架数据无此字段）。请用 <code>scripts/course_textbook.py</code> 重新生成 data/book.js。</p>';
    return html;
  }
  function renderCheckReport() {
    const el = ensureCheckOverlay();
    const meta = (BOOK && BOOK.meta) || {};
    el.querySelector("#check-body").innerHTML = buildCheckHtml(meta);
    el.classList.add("open");
  }
  window.CheckReport = { buildHtml: buildCheckHtml };
  function bindCheckAndReflow() {
    const bc = $("#btn-check");
    if (bc) bc.addEventListener("click", renderCheckReport);
    const br = $("#btn-io-export");
    if (br) br.addEventListener("click", exportReflow);
  }

  function scrollToAnchor(id) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      $$("#reader-toc .side-item").forEach((x) =>
        x.classList.toggle("active", x.dataset.anchor === id));
    }
  }

  /* ---- 章内小节导航（导入 / 各节 / 小结 / 案例 / 思考题） ---- */
  function sectionAnchors(ch) {
    const a = [{ id: "sec-intro", label: "本章导入" }];
    if (Array.isArray(ch.goals) && ch.goals.length) a.push({ id: "sec-goals", label: "学习目标" });
    ch.sections.forEach((s) => a.push({ id: "sec-" + s.num, label: `第${CN[s.num]}节 ${s.title}` }));
    a.push({ id: "sec-summary", label: "本章小结" });
    if (ch.case) a.push({ id: "sec-case", label: "案例分析" });
    if (Array.isArray(ch.concepts) && ch.concepts.length) a.push({ id: "sec-concepts", label: "关键概念" });
    if (Array.isArray(ch.mcq) && ch.mcq.length) a.push({ id: "sec-mcq", label: "自测选择题" });
    a.push({ id: "sec-questions", label: "思考题" });
    return a;
  }
  function currentAnchorId(ch) {
    const heads = $$("#paper-body .sec-heading, #paper-body #sec-intro");
    let cur = "sec-intro";
    for (const h of heads) { if (h.getBoundingClientRect().top < 170) cur = h.id; }
    return cur;
  }
  /* 统一的章内目录结构：分组(开始/正文/收束/复习) + 顺序编号，供阅读器侧栏与详情页共用 */
  function chapterOutline(ch) {
    const g = [];
    g.push({ group: "开始", id: "sec-intro", label: "本章导入" });
    if (Array.isArray(ch.goals) && ch.goals.length) g.push({ group: "开始", id: "sec-goals", label: "学习目标", count: ch.goals.length });
    ch.sections.forEach((s) => g.push({ group: "正文", id: "sec-" + s.num, label: `第${CN[s.num]}节 ${s.title}` }));
    g.push({ group: "收束", id: "sec-summary", label: "本章小结" });
    if (ch.case) g.push({ group: "收束", id: "sec-case", label: "案例分析" });
    if (Array.isArray(ch.concepts) && ch.concepts.length) g.push({ group: "复习", id: "sec-concepts", label: "关键概念", count: ch.concepts.length });
    if (Array.isArray(ch.mcq) && ch.mcq.length) g.push({ group: "复习", id: "sec-mcq", label: "自测选择题", count: ch.mcq.length });
    g.push({ group: "复习", id: "sec-questions", label: "思考题", count: ch.questions.length });
    return g;
  }
  function updateSecNav() {
    const ch = state.chapter;
    if (!ch || state.view !== "reader") return;
    const list = sectionAnchors(ch);
    let i = list.findIndex((x) => x.id === currentAnchorId(ch));
    if (i < 0) i = 0;
    const cnt = $("#sec-count");
    if (cnt) {
      const cur = list[i];
      const short = cur.label.length > 16 ? cur.label.slice(0, 16) + "…" : cur.label;
      cnt.textContent = `${i + 1} / ${list.length} · ${short}`;
      cnt.title = cur.label;
    }
    const prev = $("#sec-prev"), next = $("#sec-next");
    if (prev) prev.disabled = i <= 0;
    if (next) next.disabled = i >= list.length - 1;
    state._secList = list; state._secIdx = i;
  }
  function gotoAdjacentSection(delta) {
    const list = state._secList;
    if (!list || !list.length) return;
    const i = Math.max(0, Math.min(list.length - 1, (state._secIdx || 0) + delta));
    scrollToAnchor(list[i].id);
    state._secIdx = i;
    setTimeout(updateSecNav, 400);
  }

  /* ---- 阅读进度 ---- */
  let scrollBound = false;
  function bindScrollProgress() {
    if (scrollBound) return;
    scrollBound = true;
    let ticking = false;
    window.addEventListener("scroll", () => {
      if (state.view !== "reader" || ticking) return;
      ticking = true;
      requestAnimationFrame(() => { updateProgress(); ticking = false; });
    }, { passive: true });
  }
  function updateProgress() {
    if (state.view !== "reader" || !state.chapter) return;
    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    const pct = max > 0 ? Math.min(100, Math.round((window.scrollY / max) * 100)) : 0;
    $("#progress-fill").style.width = pct + "%";
    $("#progress-pct").textContent = pct + "%";
    store.set("progress:" + state.chapter.num, (function () {
      var old = store.get("progress:" + state.chapter.num, {}) || {};
      return { y: window.scrollY, pct: pct, at: Date.now(), best: Math.max(old.best || 0, pct) };
    })());
    // 侧栏高亮当前节
    const heads = $$("#paper-body .sec-heading, #paper-body #sec-intro");
    let cur = "sec-intro";
    for (const h of heads) { if (h.getBoundingClientRect().top < 160) cur = h.id; }
    $$("#reader-toc .side-item").forEach((x) =>
      x.classList.toggle("active", x.dataset.anchor === cur));
    updateSecNav();
  }

  /* ---- 阅读工具条 ---- */
  function bindReaderTools(ch) {
    $("#btn-ch-back").onclick = () => show("detail", { chapter: ch.num });
    $("#btn-toc-toggle").onclick = () => $("#reader-side").classList.toggle("open");
    $("#btn-bookmark").onclick = () => {
      const r = findCurrentSection();
      addBookmark(ch.num, r.sec, r.title);
    };
    $("#btn-note").onclick = () => openNoteEditor(null);
    // 章内小节导航
    $("#sec-prev").onclick = () => gotoAdjacentSection(-1);
    $("#sec-next").onclick = () => gotoAdjacentSection(1);
    // 图谱定位：跳到知识星图并高亮本章
    $("#btn-export").onclick = () => exportStudyNotes();
    $("#btn-graph-jump").onclick = () => {
      show("graph");
      setTimeout(() => {
        if (window.KGraph && KGraph.highlightChapter(ch.num)) toast(`🕸️ 已在图谱中定位：第${CN[ch.num]}章 ${ch.title}`);
        else toast("图谱尚未就绪");
      }, 120);
    };
    $("#btn-fullscreen").onclick = (e) => {
      const on = document.body.classList.toggle("reading-fs");
      e.currentTarget.classList.toggle("on", on);
      $("#paper").classList.toggle("fs", on);
      applyAmbient(state.view);            // 专注模式彻底停掉背景动画
      toast(on ? "已进入全屏专注阅读" : "已退出全屏阅读");
    };
  }
  function findCurrentSection() {
    const ch = state.chapter;
    const heads = $$("#paper-body .sec-heading, #paper-body #sec-intro");
    let cur = { sec: 0, title: "本章导入" };
    const map = {};
    heads.forEach((h) => { map[h.id] = h; });
    let curId = "sec-intro";
    for (const h of heads) { if (h.getBoundingClientRect().top < 160) curId = h.id; }
    if (curId.startsWith("sec-")) {
      const n = +curId.slice(4);
      const sec = ch.sections.find((s) => s.num === n);
      if (sec) cur = { sec: n, title: `第${CN[n]}节 ${sec.title}` };
      else if (curId === "sec-summary") cur = { sec: 90, title: "本章小结" };
      else if (curId === "sec-case") cur = { sec: 91, title: "案例分析" };
      else if (curId === "sec-goals") cur = { sec: 93, title: "学习目标" };
      else if (curId === "sec-concepts") cur = { sec: 94, title: "关键概念" };
      else if (curId === "sec-questions") cur = { sec: 92, title: "思考题" };
    }
    return cur;
  }

  /* ================= 书签 / 笔记 ================= */
  function getBookmarks() { return store.get("bookmarks", []); }
  function getNotes() { return store.get("notes", []); }
  function getAnswers() { return store.get("answers", {}) || {}; }

  function addBookmark(chNum, sec, title) {
    const list = getBookmarks();
    const key = `${chNum}:${sec}`;
    const idx = list.findIndex((b) => b.key === key);
    if (idx >= 0) {
      list.splice(idx, 1);
      store.set("bookmarks", list);
      toast("已取消该书签");
    } else {
      const ch = BOOK.chapters.find((c) => c.num === chNum);
      list.unshift({ key, ch: chNum, sec, title, chTitle: ch ? ch.title : "", ts: Date.now() });
      store.set("bookmarks", list);
      toast(`🔖 已添加书签 · ${title}`);
    }
    updateBookmarkBtn(state.chapter);
    if (state.view === "reader") renderSidePanels(state.chapter);
  }

  function updateBookmarkBtn(ch) {
    if (!ch || state.view !== "reader") return;
    const r = findCurrentSection();
    const has = getBookmarks().some((b) => b.key === `${ch.num}:${r.sec}`);
    $("#btn-bookmark").classList.toggle("on", has);
  }

  function openNoteEditor(quote) {
    const ed = $("#note-editor");
    ed.classList.add("open");
    $("#note-quote").textContent = quote ? `“${quote}”` : "（自由笔记：记录本章心得）";
    $("#note-text").value = "";
    $("#note-text").focus();
    $("#note-save").onclick = () => {
      const text = $("#note-text").value.trim();
      if (!text) return toast("笔记内容为空");
      const ch = state.chapter;
      const r = findCurrentSection();
      const list = getNotes();
      list.unshift({
        id: "n" + Date.now(),
        ch: ch.num, chTitle: ch.title,
        sec: r.sec, secTitle: r.title,
        quote: quote || null, text, ts: Date.now(),
      });
      store.set("notes", list);
      ed.classList.remove("open");
      toast("📝 笔记已保存");
      renderSidePanels(ch);
    };
    $("#note-cancel").onclick = () => ed.classList.remove("open");
  }

  function renderSidePanels(ch) {
    if (!ch) return;
    // 书签
    const bms = getBookmarks();
    $("#panel-bookmarks").innerHTML = bms.length ? bms.map((b) => `
      <div class="mark-item" data-ch="${esc(b.ch)}" data-sec="${esc(b.sec)}">
        <span class="mi-del" data-del="${esc(b.key)}" title="删除">×</span>
        <div class="mi-sec">🔖 第${CN[b.ch]}章 · ${esc(b.title)}</div>
        <div class="mi-time">${fmtTime(b.ts)}</div>
      </div>`).join("")
      : `<div class="empty-hint">还没有书签<br>阅读时点击工具条「书签」<br>或按 <b>B</b> 键快速添加</div>`;
    $$("#panel-bookmarks .mark-item").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.dataset.del) return;
        const target = +el.dataset.ch;
        if (state.chapter && target === state.chapter.num) scrollToAnchor("sec-" + el.dataset.sec);
        else show("reader", { chapter: target, anchor: "sec-" + el.dataset.sec });
      });
    });
    $$("#panel-bookmarks .mi-del").forEach((el) =>
      el.addEventListener("click", () => {
        store.set("bookmarks", getBookmarks().filter((b) => b.key !== el.dataset.del));
        renderSidePanels(state.chapter);
        updateBookmarkBtn(state.chapter);
      }));

    // 笔记
    const notes = getNotes();
    $("#panel-notes").innerHTML = notes.length ? notes.map((n) => `
      <div class="note-item" data-ch="${esc(n.ch)}">
        <span class="ni-del" data-del="${esc(n.id)}" title="删除">×</span>
        ${n.quote ? `<div class="ni-text" style="color:var(--ink-2)">“${esc(n.quote.slice(0, 60))}${n.quote.length > 60 ? "…" : ""}”</div>` : ""}
        <div class="ni-text">${esc(n.text)}</div>
        <div class="ni-sec">第${CN[n.ch]}章 · ${esc(n.secTitle)} · ${fmtTime(n.ts)}</div>
      </div>`).join("")
      : `<div class="empty-hint">还没有笔记<br>选中正文文字可「记笔记」<br>或按 <b>N</b> 键快速打开</div>`;
    $$("#panel-notes .note-item").forEach((el) =>
      el.addEventListener("click", (e) => {
        if (e.target.dataset.del) return;
        const target = +el.dataset.ch;
        if (!state.chapter || target !== state.chapter.num) show("reader", { chapter: target });
      }));
    $$("#panel-notes .ni-del").forEach((el) =>
      el.addEventListener("click", () => {
        store.set("notes", getNotes().filter((n) => n.id !== el.dataset.del));
        renderSidePanels(state.chapter);
      }));

    // 高光
    const hls = getHighlights();
    const HLDOT = { yellow: "#ffd97a", green: "#6ef7d4", blue: "#8ab4ff" };
    $("#panel-marks").innerHTML = hls.length ? hls.map((h) => `
      <div class="note-item" data-hid="${esc(h.id)}">
        <span class="ni-del" data-del="${esc(h.id)}" title="删除">×</span>
        <div class="ni-text" style="border-left:3px solid ${HLDOT[h.color] || HLDOT.yellow};padding-left:8px"><span class="hl-tag" style="background:${HLDOT[h.color] || HLDOT.yellow}">${HL_LABEL[h.color] || "重点"}</span>${esc(h.text)}</div>
        <div class="ni-sec">第${CN[h.ch]}章 · ${esc(h.secTitle || "")} · ${fmtTime(h.ts)}</div>
      </div>`).join("")
      : `<div class="empty-hint">还没有高光<br>选中正文文字后，可用<br>🟡重点 / 🟢疑问 / 🔵待复习 三色标记</div>`;
    $$("#panel-marks .note-item").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.dataset.del) return;
        const h = hls.find((x) => x.id === el.dataset.hid);
        if (!h) return;
        if (!state.chapter || state.chapter.num !== h.ch) show("reader", { chapter: h.ch });
        setTimeout(() => {
          const mark = document.querySelector(`mark.hl[data-hid="${h.id}"]`) || document.querySelector("mark.hl");
          if (mark) mark.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 120);
      });
    });
    $$("#panel-marks .ni-del").forEach((el) =>
      el.addEventListener("click", () => {
        const id = el.dataset.del;
        saveHighlights(getHighlights().filter((h) => h.id !== id));
        // 同时把 DOM 里的 mark 拆掉
        $$("mark.hl").forEach((m) => { if (m.dataset.hid === id) { const p = m.parentNode; while (m.firstChild) p.insertBefore(m.firstChild, m); p.removeChild(m); p.normalize(); } });
        renderSidePanels(state.chapter);
      }));
  }

  function bindSideTabs() {
    $$(".side-tab").forEach((t) =>
      t.addEventListener("click", () => {
        $$(".side-tab").forEach((x) => x.classList.toggle("active", x === t));
        $$(".side-panel").forEach((p) => p.classList.toggle("hidden", p.id !== "panel-" + t.dataset.tab));
        $("#panel-toc").style.display = t.dataset.tab === "toc" ? "" : "none";
      }));
  }

  /* ---- 划词: 高亮 + 记笔记 ---- */
  function bindSelection() {
    const pop = $("#sel-pop");
    let selText = "";
    document.addEventListener("mouseup", (e) => {
      if (state.view !== "reader") return pop.classList.remove("open");
      if (e.target.closest(".sel-pop") || e.target.closest(".note-editor")) return;
      const sel = window.getSelection();
      const text = sel ? sel.toString().trim() : "";
      const inPaper = e.target.closest("#paper-body");
      if (text && text.length >= 4 && inPaper) {
        selText = text;
        pop.style.left = Math.min(window.innerWidth - 240, e.clientX + 8) + "px";
        pop.style.top = (e.clientY - 52) + "px";
        pop.classList.add("open");
      } else {
        pop.classList.remove("open");
      }
    });
    $("#sel-note").addEventListener("click", () => {
      pop.classList.remove("open");
      openNoteEditor(selText.slice(0, 120));
    });
    ["#sel-hl", "#sel-hl-g", "#sel-hl-b"].forEach(sel => {
      const b = $(sel);
      if (b) b.addEventListener("click", () => { highlightSelection(b.dataset.c); pop.classList.remove("open"); });
    });
  }
  const HL_LABEL = { yellow: "重点", green: "疑问", blue: "待复习" };
  function highlightSelection(color) {
    color = color || "yellow";
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const body = $("#paper-body");
    if (!body || !body.contains(range.commonAncestorContainer)) return;
    // 取 DOM 自身的文本（而非 selection.toString）以保证与回填时的索引完全一致
    let text = "";
    try { text = range.cloneContents().textContent || ""; } catch (e) { text = sel.toString(); }
    text = text.replace(/\s+/g, " ").trim();
    if (text.length < 2) return toast("选区太短");
    const n = wrapRange(range, color);
    if (!n) return toast("该选区暂不支持高光");
    sel.removeAllRanges();
    const ch = state.chapter;
    const r = findCurrentSection();
    const list = getHighlights();
    list.unshift({ id: "h" + Date.now(), ch: ch.num, sec: r.sec, secTitle: r.title, text, color, ts: Date.now() });
    saveHighlights(list);
    toast("✨ 已标记「" + HL_LABEL[color] + "」高光（本地保存）");
    renderSidePanels(ch);
  }

  /* ================= 搜索 ================= */
  let searchIndex = null;
  function buildIndex() {
    searchIndex = [];
    const strip = (html) => html.replace(/<[^>]+>/g, "");
    for (const ch of BOOK.chapters) {
      const lv = levelOf(ch.num);
      searchIndex.push({
        ch: ch.num, sec: 0, anchor: "sec-intro",
        path: `第${CN[ch.num]}章 ${ch.title} · 本章导入`,
        level: lv.id, text: strip(ch.intro),
      });
      for (const s of ch.sections) {
        searchIndex.push({
          ch: ch.num, sec: s.num, anchor: "sec-" + s.num,
          path: `第${CN[ch.num]}章 ${ch.title} · 第${CN[s.num]}节 ${s.title}`,
          level: lv.id, text: s.title + "。" + s.blocks.map((b) => strip(b.html)).join(""),
        });
      }
      searchIndex.push({
        ch: ch.num, sec: 90, anchor: "sec-summary",
        path: `第${CN[ch.num]}章 ${ch.title} · 本章小结`,
        level: lv.id, text: ch.summary.map((b) => strip(b.html)).join(""),
      });
      if (ch.case) searchIndex.push({
        ch: ch.num, sec: 91, anchor: "sec-case",
        path: `第${CN[ch.num]}章 ${ch.title} · 案例分析 ${ch.case.title}`,
        level: lv.id, text: ch.case.title + "。" + ch.case.blocks.map((b) => strip(b.html)).join(""),
      });
    }
  }

  function doSearch(q) {
    const box = $("#search-results");
    if (!q) { box.classList.remove("open"); return; }
    if (!searchIndex) buildIndex();
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = [];
    for (const item of searchIndex) {
      const text = item.text.toLowerCase();
      let score = 0, firstIdx = -1;
      for (const t of terms) {
        const i = text.indexOf(t);
        if (i < 0) { score = 0; break; }
        score += (text.match(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length;
        if (firstIdx < 0) firstIdx = i;
      }
      if (score > 0) hits.push({ item, score, firstIdx });
    }
    hits.sort((a, b) => b.score - a.score);
    const top = hits.slice(0, 24);
    box.innerHTML = `
      <div class="sr-head">共 <b>${hits.length}</b> 处提到「${esc(q)}」${hits.length > 24 ? "（显示前 24 条）" : ""}</div>
      ${top.length ? top.map(({ item, firstIdx }) => {
        const s = Math.max(0, firstIdx - 40);
        let snippet = item.text.substr(s, 130);
        if (s > 0) snippet = "…" + snippet;
        for (const t of terms) {
          snippet = esc(snippet).replace(new RegExp(esc(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `<em>${m}</em>`);
        }
        return `<div class="sr-item" data-ch="${esc(item.ch)}" data-anchor="${esc(item.anchor)}">
          <div class="sr-path">${esc(item.path)}</div>
          <div class="sr-text">${snippet}…</div>
        </div>`;
      }).join("") : `<div class="sr-none">这片海域没有找到「${esc(q)}」<br>换个关键词试试，如：动机、领导、群体、文化</div>`}`;
    box.classList.add("open");
    $$(".sr-item", box).forEach((el) =>
      el.addEventListener("click", () => {
        box.classList.remove("open");
        show("reader", { chapter: +el.dataset.ch, anchor: el.dataset.anchor });
      }));
  }

  /* ================= 知识星图 ================= */
  let graphDrawn = false;
  function renderGraph() {
    if (graphDrawn && window.KGraph && KGraph.isBuilt()) return;
    if (!window.KGraph) return;
    KGraph.render({
      svg: $("#graph-svg"),
      BOOK, CN, esc,
      zoneOf,
      onOpenChapter: (num) => show("reader", { chapter: num, anchor: "sec-concepts" }),
      onOpenLevel: (id) => { state.filter = id; show("shelf"); },
    });
    graphDrawn = true;
  }

  /* 工具条下拉气泡（朗读 / 更多）：一次一个，点项或外部自动收起 */
  function bindToolbarPopovers() {
    const pops = ["#pop-audio", "#pop-more"].map((s) => $(s)).filter(Boolean);
    if (!pops.length) return;
    const closeAll = () => pops.forEach((p) => { p.classList.remove("open"); const b = p.querySelector(".tool-chip"); if (b) b.setAttribute("aria-expanded", "false"); });
    pops.forEach((p) => {
      const btn = p.querySelector(".tool-chip");
      if (btn) btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const wasOpen = p.classList.contains("open");
        closeAll();
        if (!wasOpen) { p.classList.add("open"); btn.setAttribute("aria-expanded", "true"); }
      });
      p.querySelectorAll(".tt-item").forEach((it) => it.addEventListener("click", () => setTimeout(closeAll, 0)));
    });
    document.addEventListener("click", (e) => { if (!e.target.closest(".tt-pop")) closeAll(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAll(); });
  }

  /* ================= Toast ================= */
  let toastTimer = null;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  /* ================= 键盘快捷键 ================= */
  function bindKeys() {
    document.addEventListener("keydown", (e) => {
      if (e.target.matches("input, textarea")) return;
      if (state.view === "reader" && state.chapter) {
        if (e.key === "ArrowRight" || e.key === "PageDown") {
          const next = BOOK.chapters.find((c) => c.num === state.chapter.num + 1);
          if (next && e.key === "ArrowRight") show("reader", { chapter: next.num });
          if (e.key === "PageDown") { e.preventDefault(); window.scrollBy({ top: window.innerHeight * 0.85, behavior: "smooth" }); }
        }
        if (e.key === "ArrowLeft" || e.key === "PageUp") {
          const prev = BOOK.chapters.find((c) => c.num === state.chapter.num - 1);
          if (prev && e.key === "ArrowLeft") show("reader", { chapter: prev.num });
          if (e.key === "PageUp") { e.preventDefault(); window.scrollBy({ top: -window.innerHeight * 0.85, behavior: "smooth" }); }
        }
        if (e.key.toLowerCase() === "b") { const r = findCurrentSection(); addBookmark(state.chapter.num, r.sec, r.title); }
        if (e.key.toLowerCase() === "n") openNoteEditor(null);
      }
      /* 回页首：Home / T（任意视图） */
      if (e.key === "Home" || e.key.toLowerCase() === "t") {
        e.preventDefault();
        scrollTop();
        toast("↑ 已回到页首");
      }
      if (e.key === "Escape") {
        $("#note-editor").classList.remove("open");
        $("#sel-pop").classList.remove("open");
        $("#reader-side").classList.remove("open");
      }
      if (e.key === "/" && state.view !== "reader") { e.preventDefault(); $("#search-input").focus(); }
    });
  }

  /* ================= 启动 ================= */
  function startHeartbeat() {
    try {
      if (location.protocol !== "http:" && location.protocol !== "https:") return;
      const ping = () => { try { fetch('/__ping', { cache: 'no-store' }).catch(() => {}); } catch (e) {} };
      ping();
      setInterval(ping, 20000);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) ping(); });
    } catch (e) {}
  }

  function showFileHint() {
    try {
      if (location.protocol !== "file:") return;
      if (store.get("filehint-off", false)) return;
      if (document.getElementById("file-hint")) return;
      const bar = document.createElement("div");
      bar.id = "file-hint";
      bar.className = "file-hint";
      bar.innerHTML =
        '<span class="fh-ic">ℹ️</span>' +
        '<span class="fh-tx">当前以 <b>file://</b> 直接打开：阅读、术语表、自测、案例文本正常，但 <b>部分案例 PDF</b> 可能受限。要全功能，请关闭本页后<strong>双击 <code>start-win.bat</code></strong> 启动（自动起本地服务并打开）。</span>' +
        '<button class="fh-x" title="本次不再提示">知道了 ×</button>';
      (document.body || document.documentElement).appendChild(bar);
      const x = bar.querySelector(".fh-x");
      if (x) x.onclick = () => { bar.remove(); store.set("filehint-off", true); };
    } catch (e) {}
  }

  /** 品牌与标题动态回填：以 BOOK_DATA.title 更新 document.title / 顶栏品牌 / 书屋主标题，
      保证教师生成真实课程后壳 UI 不再显示静态占位口径；BOOK_DATA.title 缺失时兜底「数字教材」。 */
  function applyBrand() {
    const t = (BOOK && BOOK.title && String(BOOK.title).trim()) ? String(BOOK.title).trim() : "数字教材";
    try { document.title = t + " · 数字教材"; } catch (e) {}
    const brand = $("#brand-name");
    if (brand) brand.textContent = t;
    const hero = $("#hero-title");
    if (hero) hero.textContent = t;
  }

  function boot() {
    if (!BOOK || !BOOK.chapters) {
      document.body.innerHTML = `<div style="padding:80px;text-align:center;color:#8fb3c6">教材数据未加载（data/book.js 缺失）</div>`;
      return;
    }
    applyBrand();            // 标题/品牌以 BOOK_DATA.title 动态回填（兜底「数字教材」，见上方注释）
    applyRS();               // 阅读设置（字号/行距/字体/主题）先落 CSS 变量
    // 调试钩子（仅影响显示，不改持久化）：?theme=forest 预览主题；?static=1 关闭背景动画便于无头取证
    const _qp = new URLSearchParams(location.search);
    if (_qp.get("theme")) document.documentElement.setAttribute("data-theme", _qp.get("theme"));
    if (_qp.get("nocases")) window.CASES = [];   // 调试：模拟"无案例库"，验证可选模块降级
    showFileHint();
    startHeartbeat();
    const fab0 = $("#dash-fab"); if (fab0) fab0.onclick = () => setDashOpen(true);
    if (_qp.get("dash")) { store.set("dashTab", _qp.get("dash")); setDashOpen(true); }
    ocean = new OceanEngine($("#ocean-canvas"));
    if (_qp.get("static") && ocean) ocean.paused = true;
    // 海洋生物氛围层/自定义光标: 即便失败也绝不能阻断后续绑定(否则顶栏与阅读器交互全部失效)
    try {
      if (window.SeaLife) {
        SeaLife.initGlobalLayer();   // 全站海洋生物氛围层(滚动下潜联动)
        SeaLife.initCursor();        // 海洋风格自定义光标(滚动保持)
      }
    } catch (e) {
      console.warn("[SeaLife] 初始化跳过:", e);
    }
    bindTopbar();
    bindSideTabs();
    bindSelection();
    bindKeys();
    bindTouchSwipe();
    bindScrollProgress();
    bindReadingSettings();
    bindToolbarPopovers();
    bindCheckAndReflow();
    const ddFile = $("#dd-file");
    if (ddFile) ddFile.addEventListener("change", () => { if (ddFile.files && ddFile.files[0]) importSnapshot(ddFile.files[0]); ddFile.value = ""; });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopReadTimer();
      else if (state.view === "reader") startReadTimer();
    });
    window.addEventListener("hashchange", routeFromHash);
    routeFromHash();
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
