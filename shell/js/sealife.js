/* ============================================================
   数字教材 · 海洋生物氛围层
   在各页面背景自然游动的海洋元素: 小鱼群 / 水母 / 海龟 / 海马
   - 纯 CSS/SVG 动画, 低功耗, 不遮挡内容, 不响应指针
   - 视口越深(页面下潜)生物越偏深海种类
   - 同时提供"海洋风格自定义光标"(全站, 滚动时保持)
   ============================================================ */
(function () {
  "use strict";

  /* ---------- SVG 生物模板 ---------- */
  const FISH = (c) => `
    <svg viewBox="0 0 60 30" xmlns="http://www.w3.org/2000/svg">
      <path d="M6 15 Q22 2 40 15 Q22 28 6 15 Z" fill="${c}" opacity=".9"/>
      <path d="M40 15 L54 6 L50 15 L54 24 Z" fill="${c}" opacity=".85"/>
      <circle cx="14" cy="13" r="2.2" fill="#03222f"/>
      <path d="M22 9 Q26 13 22 17" stroke="rgba(255,255,255,.35)" stroke-width="1.4" fill="none"/>
    </svg>`;
  const JELLY = (c) => `
    <svg viewBox="0 0 50 70" xmlns="http://www.w3.org/2000/svg">
      <path d="M25 4 C42 4 46 22 45 32 C38 40 12 40 5 32 C4 22 8 4 25 4 Z" fill="${c}" opacity=".75"/>
      <path d="M25 4 C42 4 46 22 45 32 L25 30 Z" fill="rgba(255,255,255,.14)"/>
      <g stroke="${c}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".6">
        <path d="M14 38 q-3 12 2 22"/>
        <path d="M22 39 q0 12 -2 24"/>
        <path d="M30 39 q2 12 0 24"/>
        <path d="M38 38 q3 12 -2 22"/>
      </g>
    </svg>`;
  const TURTLE = (c) => `
    <svg viewBox="0 0 70 46" xmlns="http://www.w3.org/2000/svg">
      <ellipse cx="34" cy="24" rx="20" ry="14" fill="${c}" opacity=".9"/>
      <ellipse cx="34" cy="24" rx="14" ry="9" fill="rgba(255,255,255,.14)"/>
      <circle cx="58" cy="20" r="6.5" fill="${c}"/>
      <circle cx="60" cy="18" r="1.4" fill="#03222f"/>
      <path d="M16 14 q-8 -6 -12 -2 q6 2 8 6 Z" fill="${c}"/>
      <path d="M16 34 q-8 6 -12 2 q6 -2 8 -6 Z" fill="${c}"/>
      <path d="M50 36 q6 6 10 4 q-4 -4 -6 -6 Z" fill="${c}"/>
    </svg>`;
  const SEAHORSE = (c) => `
    <svg viewBox="0 0 40 60" xmlns="http://www.w3.org/2000/svg">
      <path d="M22 6 q10 2 8 12 q-1 6 -6 7 q4 3 3 9 q-1 8 -8 12 q-6 3 -9 -2 q-2 -5 3 -7 q3 -1 4 2 q3 -2 3 -6 q0 -4 -4 -6 q-5 -2 -4 -10 q1 -9 10 -11 Z"
        fill="${c}" opacity=".9"/>
      <circle cx="24" cy="11" r="1.6" fill="#03222f"/>
      <path d="M30 14 q6 1 7 5" stroke="${c}" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    </svg>`;

  const PALETTES = {
    shallow: ["#3fc8e8", "#35b6d8", "#4fd0e8", "#2fa8cc"],  // 光照带
    mid:     ["#2a9ec0", "#5b8cff", "#3fb0d0", "#7fd0e0"],  // 弱光带
    deep:    ["#4a6fb0", "#6a5fd0", "#3a5a9a", "#8a7fe0"],  // 深海带
    abyss:   ["#b06ad0", "#e06ab0", "#7a4ab0", "#d05a90"],  // 深渊带(生物荧光)
  };

  // 真实海洋动物按海域分布(调用 creatures.js 图库)
  const ZONE_SPECIES = {
    shallow: ["clownfish", "butterflyfish", "turtle", "seahorse", "school"],
    mid:     ["clownfish", "butterflyfish", "jellyfish", "dolphin", "school"],
    deep:    ["jellyfish", "shark", "school", "seahorse"],
    abyss:   ["jellyfish", "orca", "coral"],
  };
  const SIZE = {
    whale: 120, clownfish: 64, butterflyfish: 64, school: 42, dolphin: 92,
    orca: 96, shark: 96, jellyfish: 54, seahorse: 42, turtle: 80, coral: 70,
  };

  function rand(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  /* 生成一个真实海洋动物元素 */
  function makeCreature(zone) {
    const sp = pick(ZONE_SPECIES[zone] || ["clownfish"]);
    const el = (window.Creatures ? Creatures.el(sp, { cls: "sea-creature" })
                                 : document.createElement("div"));
    if (!window.Creatures) { el.className = "sea-creature"; el.textContent = "🐟"; }
    const scale = rand(0.7, 1.4);
    el.style.width = ((SIZE[sp] || 60) * scale) + "px";

    // 垂直位置: 按区分层
    const zoneTop = { shallow: 8, mid: 34, deep: 60, abyss: 82 }[zone];
    el.style.top = zoneTop + rand(-6, 14) + "%";

    // 游动: 左->右 或 右->左, 时长与延迟随机
    const drift = (sp === "jellyfish" || sp === "coral");
    const dur = drift ? rand(22, 42) : rand(18, 40);
    const delay = rand(0, 20);
    // 摆尾般的整体摆动, 让游动更自然(作用在容器, 与内层翻转 scaleX 不冲突)
    const wig = `creatureWiggle ${rand(2.4, 3.6).toFixed(2)}s ease-in-out ${rand(0, 2).toFixed(2)}s infinite`;
    if (drift) {
      el.style.animation = `driftUp ${dur}s linear ${delay}s infinite, bobY ${rand(4, 7)}s ease-in-out infinite, ${wig}`;
    } else {
      const dir = Math.random() > 0.5 ? "swimR" : "swimL";
      el.style.animation = `${dir} ${dur}s linear ${delay}s infinite, bobY ${rand(3, 6)}s ease-in-out ${rand(0, 3)}s infinite, ${wig}`;
      // 翻转由内层照片/矢量承担, 避免与 bobY 的 transform 冲突
      if (dir === "swimL") {
        const inner = el.querySelector("img,svg");
        if (inner) inner.style.transform = "scaleX(-1)";
      }
    }
    return el;
  }

  /* 在页面注入一层生物 */
  function populate(box, density) {
    box.innerHTML = "";
    const zones = ["shallow", "mid", "deep", "abyss"];
    const counts = density || { shallow: 4, mid: 4, deep: 3, abyss: 3 };
    for (const z of zones) {
      for (let i = 0; i < (counts[z] || 3); i++) {
        box.appendChild(makeCreature(z));
      }
    }
  }

  /* 全站背景生物层(固定, 不随滚动消失) */
  function initGlobalLayer() {
    if (document.getElementById("sea-life-layer")) return;
    const box = document.createElement("div");
    box.id = "sea-life-layer";
    box.setAttribute("aria-hidden", "true");
    document.body.appendChild(box);
    // 减少动态效果偏好：直接不创建生物层，避免满屏游动干扰阅读
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      box.style.display = "none";
      return;
    }
    populate(box);
    // 滚动"下潜": 根据滚动深度切换生物带（深海生物上浮进入视野）
    let ticking = false;
    window.addEventListener("scroll", () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const doc = document.documentElement;
        const max = doc.scrollHeight - window.innerHeight;
        const depth = max > 0 ? window.scrollY / max : 0;  // 0..1
        // 越深, 整体生物层上移, 让深海带生物进入视野
        box.style.transform = `translateY(${(-depth * 30).toFixed(1)}vh)`;
        ticking = false;
      });
    }, { passive: true });
  }

  /** 暂停/恢复全站生物层（阅读视图与 3D 视图下调用） */
  function setPaused(on) {
    const box = document.getElementById("sea-life-layer");
    if (!box) return;
    box.style.visibility = on ? "hidden" : "";
  }

  /* ---------- 海洋风格自定义光标 ---------- */
  const CURSOR_SVG = (inner) => "data:image/svg+xml;utf8," + encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">
      <defs>
        <radialGradient id="g" cx="35%" cy="30%" r="80%">
          <stop offset="0%" stop-color="#bff0ff"/>
          <stop offset="55%" stop-color="#3fc8e8"/>
          <stop offset="100%" stop-color="#0a6a8a"/>
        </radialGradient>
      </defs>
      ${inner}
    </svg>`);

  function initCursor() {
    // 正常光标: 一颗带高光的"海水珠"(3D 感), 尖头指示
    const normal = CURSOR_SVG(`
      <path d="M8 3 L8 24 L13.5 19 L17 27 L20.5 25.5 L17 17 L24 17 Z" fill="url(#g)" stroke="#03222f" stroke-width="1.3"/>
      <circle cx="12" cy="8" r="2.4" fill="rgba(255,255,255,.85)"/>
    `);
    // 可点击(链接/按钮): 换成小鱼
    const pointer = CURSOR_SVG(`
      <g transform="translate(3,8) rotate(-8 14 9)">
        <path d="M3 9 Q14 0 24 9 Q14 18 3 9 Z" fill="url(#g)" stroke="#03222f" stroke-width="1"/>
        <path d="M24 9 L31 4 L28.5 9 L31 14 Z" fill="url(#g)" stroke="#03222f" stroke-width="1"/>
        <circle cx="7" cy="7.6" r="1.5" fill="#03222f"/>
      </g>
    `);
    // 文本: 竖直水泡条
    const text = CURSOR_SVG(`
      <rect x="15" y="4" width="4" height="26" rx="2" fill="url(#g)" stroke="#03222f" stroke-width="1"/>
      <circle cx="17" cy="9" r="1.4" fill="rgba(255,255,255,.8)"/>
    `);

    const css = document.createElement("style");
    css.id = "ocean-cursor-style";
    css.textContent = `
      html.ocean-cursor, html.ocean-cursor body { cursor: url("${normal}") 8 3, auto !important; }
      html.ocean-cursor a, html.ocean-cursor button, html.ocean-cursor .book3d,
      html.ocean-cursor .filter-chip, html.ocean-cursor .toc-item, html.ocean-cursor .g-node,
      html.ocean-cursor .tool-chip, html.ocean-cursor .side-item, html.ocean-cursor .pagenav-card,
      html.ocean-cursor .sr-item, html.ocean-cursor .crumb, html.ocean-cursor .hud-chip,
      html.ocean-cursor [role="button"], html.ocean-cursor .mark-item, html.ocean-cursor .note-item {
        cursor: url("${pointer}") 8 8, pointer !important;
      }
      html.ocean-cursor input, html.ocean-cursor textarea, html.ocean-cursor [contenteditable] {
        cursor: url("${text}") 17 17, text !important;
      }
      /* 3D 书房 & 沉浸层仍用潜水员, 不强制水珠光标 */
      html.ocean-cursor .diver-zone, html.ocean-cursor .diver-zone * { cursor: none !important; }
    `;
    document.head.appendChild(css);
    document.documentElement.classList.add("ocean-cursor");
  }

  window.SeaLife = {
    initGlobalLayer, populate, initCursor, setPaused,
    svg: { FISH, JELLY, TURTLE, SEAHORSE },
    palettes: PALETTES,
    makeCreature,
  };
})();
