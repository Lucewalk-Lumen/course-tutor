/* ============================================================
   数字教材 · 交互块渲染与即时判分（io.order / io.fill / io.pair / io.hotspot）
   ------------------------------------------------------------
   数据形态与 scripts/course_textbook.py 生成器逐字段对齐：
   - order:   {type:"io",kind:"order",label,prompt,items:[str],answer:[下标],goalRef,sec,retry}
   - fill:    {type:"io",kind:"fill",label,prompt,items:[{q(含____空位),a:[可接受答案]}],goalRef,sec,retry}
   - pair:    {type:"io",kind:"pair",label,prompt,left:[str],right:[str],answer:{左下标:右下标},goalRef,sec,retry}
   - hotspot: {type:"io",kind:"hotspot",label,prompt,image,alt,targets:[{x,y,r,label}],goalRef,sec,retry}
              （坐标为图面百分比；命中 = 与圆心欧氏距离 ≤ r，同一百分比坐标系）
   公共行为：做错即判 + retry=true 可重来；答错给「→ 重读第 N 节」回链（复用 mcq 锚跳模式）；
   判分反馈不泄答案全量，只指回小节。
   判分事件钩子（回流预留，不实现后端）：
     dispatchEvent(CustomEvent("kb-io-result",{detail:{goalRef,kind,correct,ts,chapter,sec}}))
     + 环形缓冲 window.__ioEvents（上限 500 条）。
   另实现 note 卡与 media.structured（生成器暂不产出，壳先行支持）。
   兜底纪律：blocksHtml 未认识的 block type 一律按段落渲染，旧数据不炸。
   ============================================================ */
(function () {
  "use strict";

  const IO_EVENTS_MAX = 500;
  if (!Array.isArray(window.__ioEvents)) window.__ioEvents = [];

  /* render→bind 传块对象：render 时写入注册表，HTML 带 data-io-id，bind 时取回 */
  const REGISTRY = new Map();
  let RENDER_SEQ = 0;
  function registerBlock(b) {
    const id = "io-" + (++RENDER_SEQ);
    REGISTRY.set(id, b);
    return id;
  }

  function esc(s) {
    if (window.CourseSafe) return window.CourseSafe.esc(s);
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function safeRich(s) {
    if (window.CourseSafe) return window.CourseSafe.rich(s);
    // app.js 未正常加载时采取纯文本降级，绝不放行原始 HTML。
    return esc(s);
  }
  function safeAsset(value, opts) {
    return window.CourseSafe ? window.CourseSafe.assetUrl(value, opts) : "";
  }
  function pushEvent(detail) {
    window.__ioEvents.push(detail);
    if (window.__ioEvents.length > IO_EVENTS_MAX) window.__ioEvents.shift();
    // D4 评价链：判分事件按章落盘（键 oblib:io:<章号>，走既有 oblib: 前缀包装，
    // 天然被 clearLearningData 清除，无需改 keep 清单；每章仅保留最近 200 条，同环形缓冲纪律）。
    try {
      const ck = "oblib:io:" + (detail && detail.chapter != null ? detail.chapter : "?");
      const arr = JSON.parse(localStorage.getItem(ck) || "[]");
      arr.push(detail);
      while (arr.length > 200) arr.shift();
      localStorage.setItem(ck, JSON.stringify(arr));
    } catch (e) {}
    try {
      document.dispatchEvent(new CustomEvent("kb-io-result", { detail }));
    } catch (e) {}
  }
  function jumpHtml(b, cn) {
    if (!b || !b.sec) return "";
    const n = typeof cn === "function" ? cn(b.sec) : b.sec;
    return '<a class="io-jump" data-anchor="sec-' + esc(b.sec) + '">→ 重读第 ' + n + ' 节</a>';
  }
  function headHtml(b) {
    return '<div class="io-head"><span class="io-label">' + esc(b.label || "交互练习") + '</span>' +
      (b.prompt ? '<span class="io-prompt">' + esc(b.prompt) + '</span>' : '') + '</div>';
  }
  function feedbackHtml(ok, msg, b, cn) {
    return '<div class="io-fb' + (ok ? " ok" : " no") + '">' +
      '<span class="io-fb-lbl">' + (ok ? "回答正确" : "再想想") + '</span>' +
      (msg ? '<span class="io-fb-tx">' + esc(msg) + "</span>" : "") +
      (ok ? "" : jumpHtml(b, cn)) + "</div>";
  }

  /* ================= order：项卡上移/下移，提交逐位比对 ================= */
  function renderOrder(b) {
    const items = (b.items || []).map((t, i) => ({ t, i }));
    let html = '<div class="io" data-io-kind="order">' + headHtml(b);
    html += '<ul class="io-order-list">';
    items.forEach((it, pos) => {
      html += '<li class="io-order-item" data-pos="' + pos + '">' +
        '<span class="io-order-no">' + (pos + 1) + '</span>' +
        '<span class="io-order-tx">' + esc(it.t) + '</span>' +
        '<span class="io-order-ops">' +
        '<button type="button" class="io-op" data-move="up" data-pos="' + pos + '" title="上移" aria-label="上移">↑</button>' +
        '<button type="button" class="io-op" data-move="down" data-pos="' + pos + '" title="下移" aria-label="下移">↓</button>' +
        "</span></li>";
    });
    html += "</ul>";
    html += '<div class="io-actions"><button type="button" class="io-btn io-submit">提交判分</button>' +
      (b.retry ? '<button type="button" class="io-btn io-retry hidden">重做</button>' : "") + "</div>";
    html += '<div class="io-out" data-out></div></div>';
    return html;
  }
  function bindOrder(root, b, ctx) {
    const order = (b.items || []).map((_, i) => i);
    const list = root.querySelector(".io-order-list");
    function repaint() {
      const rows = Array.from(list.children);
      order.forEach((itemIdx, pos) => {
        const li = rows[pos];
        if (!li) return;
        li.dataset.pos = String(pos);
        li.querySelector(".io-order-no").textContent = String(pos + 1);
        li.querySelector(".io-order-tx").textContent = b.items[itemIdx];
        li.querySelector('[data-move="up"]').dataset.pos = String(pos);
        li.querySelector('[data-move="down"]').dataset.pos = String(pos);
      });
    }
    list.addEventListener("click", (e) => {
      const btn = e.target.closest(".io-op");
      if (!btn) return;
      const pos = +btn.dataset.pos;
      const dir = btn.dataset.move === "up" ? -1 : 1;
      const np = pos + dir;
      if (np < 0 || np >= order.length) return;
      const t = order[pos]; order[pos] = order[np]; order[np] = t;
      repaint();
    });
    root.querySelector(".io-submit").addEventListener("click", () => {
      const ok = order.every((v, i) => v === (b.answer ? b.answer[i] : i));
      const out = root.querySelector("[data-out]");
      out.innerHTML = feedbackHtml(ok, ok ? "顺序全部正确" : "有 " + order.filter((v, i) => v !== (b.answer ? b.answer[i] : i)).length + " 处位置不对（已标出，可调整后重新提交）", b, ctx.cn);
      const rows = Array.from(list.children);
      rows.forEach((li, pos) => {
        li.classList.toggle("right", order[pos] === (b.answer ? b.answer[pos] : pos));
        li.classList.toggle("wrong", order[pos] !== (b.answer ? b.answer[pos] : pos));
      });
      finish(root, b, ctx, ok);
    });
    bindRetry(root, b, ctx, () => {
      order.length = 0;
      for (let i = 0; i < (b.items || []).length; i++) order.push(i);
      repaint();
      root.querySelectorAll(".io-order-item").forEach(li => li.classList.remove("right", "wrong"));
    });
  }

  /* ================= fill：归一化匹配（trim/全半角/大小写） ================= */
  function normalize(s) {
    return String(s == null ? "" : s)
      .trim()
      .replace(/[０-９Ａ-Ｚａ-ｚ：；（），、]/g, ch => {
        const map = { "：": ":", "；": ";", "（": "(", "）": ")", "，": ",", "、": "," };
        return map[ch] !== undefined ? map[ch] : String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
      })
      .toLowerCase();
  }
  function renderFill(b) {
    let html = '<div class="io" data-io-kind="fill">' + headHtml(b);
    (b.items || []).forEach((it, i) => {
      html += '<div class="io-fill-item" data-i="' + i + '">' +
        '<div class="io-fill-q">' + esc(it.q) + '</div>' +
        '<div class="io-fill-row"><input type="text" class="io-fill-input" data-i="' + i + '" placeholder="填入答案" aria-label="第' + (i + 1) + '空">' +
        '<span class="io-fill-mark" data-mark></span></div></div>';
    });
    html += '<div class="io-actions"><button type="button" class="io-btn io-submit">提交判分</button>' +
      (b.retry ? '<button type="button" class="io-btn io-retry hidden">重做</button>' : "") + "</div>";
    html += '<div class="io-out" data-out></div></div>';
    return html;
  }
  function bindFill(root, b, ctx) {
    root.querySelector(".io-submit").addEventListener("click", () => {
      let allOk = true;
      (b.items || []).forEach((it, i) => {
        const input = root.querySelector('.io-fill-input[data-i="' + i + '"]');
        const mark = root.querySelector('.io-fill-item[data-i="' + i + '"] [data-mark]');
        const val = normalize(input.value);
        const ok = (it.a || []).some(x => normalize(x) === val) && val !== "";
        if (!ok) allOk = false;
        input.classList.toggle("right", ok);
        input.classList.toggle("wrong", !ok);
        if (mark) { mark.textContent = ok ? "✓" : "✗"; mark.classList.toggle("ok", ok); mark.classList.toggle("no", !ok); }
      });
      const out = root.querySelector("[data-out]");
      out.innerHTML = feedbackHtml(allOk, allOk ? "全部填对" : "有未填对的空（已标出，可改后重新提交）", b, ctx.cn);
      finish(root, b, ctx, allOk);
    });
    bindRetry(root, b, ctx, () => {
      root.querySelectorAll(".io-fill-input").forEach(inp => { inp.value = ""; inp.classList.remove("right", "wrong"); });
      root.querySelectorAll("[data-mark]").forEach(m => { m.textContent = ""; m.classList.remove("ok", "no"); });
    });
  }

  /* ================= pair：右列乱序，点选配对，全对即判 ================= */
  function renderPair(b) {
    const rightOrder = (b.right || []).map((_, i) => i);
    for (let i = rightOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = rightOrder[i]; rightOrder[i] = rightOrder[j]; rightOrder[j] = t;
    }
    let html = '<div class="io" data-io-kind="pair">' + headHtml(b);
    html += '<div class="io-pair-wrap"><ul class="io-pair-col" data-col="left">';
    (b.left || []).forEach((t, i) => {
      html += '<li class="io-pair-item" data-side="left" data-i="' + i + '" role="button" tabindex="0">' + esc(t) + "</li>";
    });
    html += '</ul><ul class="io-pair-col" data-col="right">';
    rightOrder.forEach((origIdx, dispPos) => {
      html += '<li class="io-pair-item" data-side="right" data-i="' + origIdx + '" role="button" tabindex="0">' + esc(b.right[origIdx]) + "</li>";
    });
    html += "</ul></div>";
    html += '<div class="io-pair-hint">先点左列一项，再点右列一项即成一对；点已配对项可取消。</div>';
    html += '<div class="io-actions"><button type="button" class="io-btn io-submit">提交判分</button>' +
      (b.retry ? '<button type="button" class="io-btn io-retry hidden">重做</button>' : "") + "</div>";
    html += '<div class="io-out" data-out></div></div>';
    return html;
  }
  function bindPair(root, b, ctx) {
    let pickedLeft = null;
    const pairs = {};   // 左下标 -> 右下标
    root.querySelectorAll(".io-pair-item").forEach(el => {
      el.addEventListener("click", () => {
        const side = el.dataset.side, i = +el.dataset.i;
        if (side === "left") {
          root.querySelectorAll('.io-pair-item[data-side="left"]').forEach(x => x.classList.remove("picked"));
          el.classList.add("picked");
          pickedLeft = i;
        } else if (pickedLeft !== null) {
          // 若该左项已配对，先取消旧对
          delete pairs[pickedLeft];
          pairs[pickedLeft] = i;
          el.classList.remove("picked");
          root.querySelectorAll('.io-pair-item[data-side="left"]').forEach(x => x.classList.remove("picked"));
          pickedLeft = null;
          repaintPairs(root, b, pairs);
        }
      });
    });
    root.querySelector(".io-submit").addEventListener("click", () => {
      const ans = b.answer || {};
      let allOk = true;
      (b.left || []).forEach((_, i) => {
        const p = pairs[i];
        const ok = p !== undefined && ans[String(i)] === p;
        if (!ok) allOk = false;
        root.querySelectorAll('.io-pair-item[data-side="left"][data-i="' + i + '"]').forEach(x => {
          x.classList.toggle("right", ok); x.classList.toggle("wrong", !ok);
        });
        if (p !== undefined) {
          root.querySelectorAll('.io-pair-item[data-side="right"][data-i="' + p + '"]').forEach(x => {
            x.classList.toggle("right", ok); x.classList.toggle("wrong", !ok);
          });
        }
      });
      const out = root.querySelector("[data-out]");
      out.innerHTML = feedbackHtml(allOk, allOk ? "全部配对正确" : "有配对不对（已标出，可重连后重新提交）", b, ctx.cn);
      finish(root, b, ctx, allOk);
    });
    bindRetry(root, b, ctx, () => {
      for (const k of Object.keys(pairs)) delete pairs[k];
      pickedLeft = null;
      root.querySelectorAll(".io-pair-item").forEach(x => x.classList.remove("picked", "right", "wrong"));
    });
  }
  function repaintPairs(root, b, pairs) {
    root.querySelectorAll(".io-pair-item").forEach(x => x.classList.remove("paired"));
    Object.keys(pairs).forEach(li => {
      root.querySelectorAll('.io-pair-item[data-side="left"][data-i="' + li + '"]').forEach(x => x.classList.add("paired"));
      root.querySelectorAll('.io-pair-item[data-side="right"][data-i="' + pairs[li] + '"]').forEach(x => x.classList.add("paired"));
    });
  }

  /* ================= hotspot：图上点选，命中 = 欧氏距离 ≤ r（百分比坐标） ================= */
  function renderHotspot(b) {
    let html = '<div class="io" data-io-kind="hotspot">' + headHtml(b);
    // 与章首图相同：仅允许本地相对图片；地址不可用时不生成 img，避免远程请求与协议注入。
    const imgSrc = safeAsset(b.image, { exts: [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"] });
    html += '<div class="io-hot-wrap">';
    if (imgSrc) html += '<img class="io-hot-img" src="' + esc(imgSrc) + '" alt="' + esc(b.alt || "交互示意图") + '">';
    else html += '<div class="io-media-missing">示意图路径不可用，仍可根据文字提示完成练习。</div>';
    html += '<div class="io-hot-layer" data-layer></div></div>';
    html += '<div class="io-hot-tip">在图上点出：' + (b.targets || []).map(t => esc(t.label)).join("、") + '</div>';
    html += '<div class="io-actions"><button type="button" class="io-btn io-submit">提交判分</button>' +
      (b.retry ? '<button type="button" class="io-btn io-retry hidden">重做</button>' : "") + "</div>";
    html += '<div class="io-out" data-out></div></div>';
    return html;
  }
  function bindHotspot(root, b, ctx) {
    const layer = root.querySelector("[data-layer]");
    const picks = [];   // {x,y,label 已命中 target 下标}
    (b.targets || []).forEach(() => picks.push(null));
    layer.addEventListener("click", (e) => {
      const rect = layer.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      let hit = -1;
      (b.targets || []).forEach((t, i) => {
        if (picks[i] !== null) return;   // 已命中的不再吃点
        const d = Math.sqrt((x - t.x) * (x - t.x) + (y - t.y) * (y - t.y));
        if (d <= t.r) hit = i;
      });
      if (hit >= 0) {
        picks[hit] = { x, y };
        const dot = document.createElement("span");
        dot.className = "io-hot-dot";
        dot.style.left = x + "%"; dot.style.top = y + "%";
        dot.textContent = b.targets[hit].label || String(hit + 1);
        layer.appendChild(dot);
      } else {
        const dot = document.createElement("span");
        dot.className = "io-hot-miss";
        dot.style.left = x + "%"; dot.style.top = y + "%";
        layer.appendChild(dot);
        setTimeout(() => dot.remove(), 900);
      }
    });
    root.querySelector(".io-submit").addEventListener("click", () => {
      const found = picks.filter(p => p !== null).length;
      const ok = found === (b.targets || []).length;
      const out = root.querySelector("[data-out]");
      out.innerHTML = feedbackHtml(ok,
        ok ? "全部命中" : "已命中 " + found + "/" + (b.targets || []).length + "（点错的点已淡出，可继续在图上补点）",
        b, ctx.cn);
      finish(root, b, ctx, ok);
    });
    bindRetry(root, b, ctx, () => {
      for (let i = 0; i < picks.length; i++) picks[i] = null;
      layer.querySelectorAll(".io-hot-dot,.io-hot-miss").forEach(d => d.remove());
    });
  }

  /* ================= 公共：判分上报 + 重做 + 回链绑定 ================= */
  function finish(root, b, ctx, ok) {
    const sub = root.querySelector(".io-submit");
    if (sub && b.retry) sub.classList.add("hidden");
    const retry = root.querySelector(".io-retry");
    if (retry && b.retry) retry.classList.remove("hidden");
    pushEvent({
      goalRef: b.goalRef != null ? b.goalRef : null,
      kp_id: "ch" + ctx.chapter + "-goal" + (b.goalRef != null ? b.goalRef : "?"),
      kind: b.kind, correct: !!ok, ts: Date.now(),
      chapter: ctx.chapter, sec: b.sec || null,
    });
  }
  function bindRetry(root, b, ctx, resetFn) {
    const retry = root.querySelector(".io-retry");
    if (!retry) return;
    retry.addEventListener("click", () => {
      resetFn();
      const out = root.querySelector("[data-out]");
      if (out) out.innerHTML = "";
      retry.classList.add("hidden");
      const sub = root.querySelector(".io-submit");
      if (sub) sub.classList.remove("hidden");
    });
  }
  function bindJump(root) {
    root.querySelectorAll(".io-jump").forEach(a => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        const el = document.getElementById(a.dataset.anchor);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  /* ================= note 卡 / media.structured（壳先行支持） ================= */
  function renderNote(b) {
    const tone = b.tone === "warn" ? " warn" : " tip";
    return '<div class="io-note' + tone + '"><span class="io-note-kind">' + (b.tone === "warn" ? "!" : "i") + "</span>" +
      (b.title ? '<div class="io-note-title">' + esc(b.title) + "</div>" : "") +
      '<div class="io-note-body">' + safeRich(b.html || "") + "</div></div>";
  }
  function renderMedia(b) {
    const m = b.media || b;
    const rawSrc = m.src || m.image || "";
    const isVideo = m.kind === "video" || /\.(mp4|webm)(?:[?#]|$)/i.test(String(rawSrc));
    const src = safeAsset(rawSrc, isVideo
      ? { exts: [".mp4", ".webm"] }
      : { exts: [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"] });
    if (!src) return '<p class="io-media-missing">媒体地址不可用；仅支持包内相对路径的图片或视频。</p>';
    const poster = safeAsset(m.poster, { exts: [".png", ".jpg", ".jpeg", ".webp"] });
    const track = safeAsset(m.track, { ext: ".vtt" });
    const lang = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(String(m.srclang || "")) ? String(m.srclang) : "";
    let html = '<figure class="io-media">';
    if (isVideo) {
      html += '<video controls' + (poster ? ' poster="' + esc(poster) + '"' : "") + ' src="' + esc(src) + '">' +
        (track ? '<track kind="captions" src="' + esc(track) + '"' + (lang ? ' srclang="' + esc(lang) + '"' : "") + ' label="字幕">' : "") +
        "</video>";
    } else {
      html += '<img src="' + esc(src) + '" alt="' + esc(m.alt || "") + '" loading="lazy">';
    }
    html += (m.caption ? "<figcaption>" + esc(m.caption) + "</figcaption>" : "") + "</figure>";
    return html;
  }

  /* ================= 对外 API ================= */
  window.Interactive = {
    render(b) {
      try {
        const kind = b && b.kind;
        if (kind === "note") return renderNote(b);
        if (kind === "media") return renderMedia(b);
        if (kind !== "order" && kind !== "fill" && kind !== "pair" && kind !== "hotspot") {
          return b.html ? "<p>" + safeRich(b.html) + "</p>" : "";
        }
        const id = registerBlock(b);
        let html = "";
        switch (kind) {
          case "order": html = renderOrder(b); break;
          case "fill": html = renderFill(b); break;
          case "pair": html = renderPair(b); break;
          case "hotspot": html = renderHotspot(b); break;
        }
        return html.replace('class="io"', 'class="io" data-io-id="' + id + '"');
      } catch (e) {
        // 渲染异常兜底：只显示白名单文本，绝不能把异常数据中的 HTML 当可信内容。
        return b && b.html ? "<p>" + safeRich(b.html) + "</p>" : "";
      }
    },
    renderNote,
    renderMedia,
    bind(root, ch) {
      if (!root) return;
      const cn = (n) => {
        const CNT = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];
        return CNT[n] || String(n);
      };
      const ctxOf = (el) => {
        const b = findB(el);
        return { b, c: { chapter: ch ? ch.num : 0, cn } };
      };
      root.querySelectorAll('.io[data-io-kind="order"]').forEach(el => { const { b, c } = ctxOf(el); bindOrder(el, b, c); });
      root.querySelectorAll('.io[data-io-kind="fill"]').forEach(el => { const { b, c } = ctxOf(el); bindFill(el, b, c); });
      root.querySelectorAll('.io[data-io-kind="pair"]').forEach(el => { const { b, c } = ctxOf(el); bindPair(el, b, c); });
      root.querySelectorAll('.io[data-io-kind="hotspot"]').forEach(el => { const { b, c } = ctxOf(el); bindHotspot(el, b, c); });
      bindJump(root);
    },
  };

  /* 从 data-io-id 找回原始块对象 */
  function findB(el) {
    const id = el && el.dataset ? el.dataset.ioId : null;
    if (id && REGISTRY.has(id)) return REGISTRY.get(id);
    return {};
  }
})();
