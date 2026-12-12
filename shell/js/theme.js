/* ============================================================
   数字教材 · 主题系统（运行时自建主题 + 示例皮肤 + 皮肤包分享）
   ------------------------------------------------------------
   职责（对应 references/digital_textbook_build.md §2）：
   1. init 时读 :root 变量导出 window.SEA（ocean/kgraph 取色的单一主题源）；
   2. THEME_META + registerTheme/deriveVars/openCreator 三 API；
   3. star/tundra/sand/ink 四套「示例」皮肤（:root[data-skin] 变量组在 main.css，
      可删可改，不替用户做满）；
   4. 皮肤包 JSON 导入/导出（kb-skin-pack v1）；
   5. localStorage 记忆（oblib:skin.custom / oblib:skin.active）+ 一键删除回落海底。
   派生自由度固定 5 输入：名称/图标/强调色/底色/分区词（设计裁决，不开全自由度）。
   ============================================================ */
(function () {
  "use strict";

  const STORE_PREFIX = "oblib:";
  const KEY_CUSTOM = STORE_PREFIX + "skin.custom";
  const KEY_ACTIVE = STORE_PREFIX + "skin.active";
  const SKIN_CHANGE_EVENT = "kb-skin-change";

  /* ---------- 小工具 ---------- */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function hexToRgb(hex) {
    let h = String(hex || "").trim().replace("#", "");
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    const n = parseInt(h, 16);
    if (isNaN(n) || h.length !== 6) return null;
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function rgbToHex(r, g, b) {
    const c = v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
    return "#" + c(r) + c(g) + c(b);
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (mx + mn) / 2;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h, s: s * 100, l: l * 100 };
  }
  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
  }
  function hexToHsl(hex) { const rgb = hexToRgb(hex); return rgb ? rgbToHsl(rgb.r, rgb.g, rgb.b) : null; }
  function hslToHex(h, s, l) { const rgb = hslToRgb(h, s, l); return rgbToHex(rgb.r, rgb.g, rgb.b); }
  function rgba(hex, a) {
    const rgb = hexToRgb(hex);
    if (!rgb) return `rgba(0,0,0,${a})`;
    return `rgba(${rgb.r},${rgb.g},${rgb.b},${a})`;
  }

  /* ---------- THEME_META（海底默认不在表内，即 :root 缺省） ---------- */
  const THEME_META = [
    {
      id: "star", name: "星图漫游", icon: "✦", badge: "示例",
      tagline: "八大行星带 · 太阳系星图 · 隐藏游鱼",
      words: ["水星带", "金星带", "地月带", "火星带", "木星带", "土星带", "天海带", "柯伊伯带"],
    },
    {
      id: "tundra", name: "苔原长夜", icon: "❄", badge: "示例",
      tagline: "极地分区名 + 纯色球 · 亮底示例",
      words: ["苔原带", "冻湖带", "针林带", "雪脊带"],
    },
    {
      id: "sand", name: "暖沙丘地", icon: "◇", badge: "示例",
      tagline: "暖色分区名 + 纯色球",
      words: ["沙丘带", "绿洲带", "岩谷带", "河谷带"],
    },
    {
      id: "ink", name: "水墨书斋", icon: "〇", badge: "示例",
      tagline: "灰白纸感 + 墨色强调 · 亮底示例",
      words: ["经阁带", "砚池带", "碑林带", "画舫带"],
    },
  ];

  /* ---------- window.SEA 导出（ocean/kgraph 的取色源） ---------- */
  function readVar(name, fallback) {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return v || fallback;
    } catch (e) { return fallback; }
  }
  function exportSea() {
    const s = {
      surface: readVar("--sea-surface", "#0e5a72"),
      shallow: readVar("--sea-shallow", "#0a3d57"),
      mid: readVar("--sea-mid", "#072a44"),
      deep: readVar("--sea-deep", "#041d33"),
      abyss: readVar("--sea-abyss", "#02101f"),
      cyan: readVar("--bio-cyan", "#38e1ff"),
      teal: readVar("--bio-teal", "#2dd4bf"),
      blue: readVar("--bio-blue", "#5b8cff"),
      accent: readVar("--accent", "#38e1ff"),
    };
    s.glow = rgba(s.cyan, 0.55);
    for (let i = 1; i <= 4; i++) s["z" + i] = readVar("--z" + i, "#3fc8e8");
    window.SEA = s;
  }

  /* ---------- deriveVars：5 输入 → 全站变量派生表 ---------- */
  function deriveVars(input) {
    const accent = hexToHsl(input.accent) ? input.accent : "#38e1ff";
    const base = hexToHsl(input.base) ? input.base : "#0a3d57";
    const aH = hexToHsl(accent), bH = hexToHsl(base);
    const lightBase = bH.l > 55;   // 底色为亮底时文字反转为暗阶
    const v = {};
    // 海域五档亮度递降（L 26→20→15→10→6；亮底改为向浅递升）
    const lSteps = lightBase ? [88, 80, 72, 62, 52] : [26, 20, 15, 10, 6];
    v["--sea-surface"] = hslToHex(bH.h, bH.s, lSteps[0]);
    v["--sea-shallow"] = hslToHex(bH.h, bH.s, lSteps[1]);
    v["--sea-mid"] = hslToHex(bH.h, bH.s, lSteps[2]);
    v["--sea-deep"] = hslToHex(bH.h, bH.s, lSteps[3]);
    v["--sea-abyss"] = hslToHex(bH.h, bH.s, lSteps[4]);
    // 强调色族
    v["--accent"] = accent;
    v["--accent-line"] = hslToHex(aH.h, aH.s, clamp(aH.l + 15, 0, 92));
    v["--accent-soft"] = rgba(accent, 0.10);
    v["--accent-mid"] = rgba(accent, 0.30);
    v["--accent-bd"] = rgba(accent, 0.40);
    // 生物荧光族
    v["--bio-cyan"] = accent;
    v["--bio-teal"] = hslToHex(aH.h + 25, aH.s, aH.l);
    v["--bio-blue"] = hslToHex(aH.h - 25, aH.s, aH.l);
    v["--bio-glow"] = rgba(accent, 0.55);
    // 文字阶（暗底用亮阶，亮底反转为暗阶）
    if (lightBase) {
      v["--ink-0"] = "#14212b"; v["--ink-1"] = "#22323e"; v["--ink-2"] = "#3c5061"; v["--ink-3"] = "#5d7284";
    } else {
      v["--ink-0"] = "#eef7fb"; v["--ink-1"] = "#c3dcea"; v["--ink-2"] = "#8fb3c6"; v["--ink-3"] = "#5d8093";
    }
    // 玻璃拟态
    v["--glass"] = rgba(base, lightBase ? 0.35 : 0.55);
    v["--glass-2"] = rgba(base, lightBase ? 0.5 : 0.72);
    // 星图节点四色（色相环 0/60/120/180 步进）
    for (let i = 0; i < 4; i++) {
      v["--z" + (i + 1)] = hslToHex(aH.h + i * 60, 65, 60);
    }
    // body 渐变（结构对齐 :root 海洋渐变）
    v["--body-gradient"] =
      `radial-gradient(120% 90% at 50% -10%, ${rgba(accent, 0.12)}, transparent 55%),` +
      `linear-gradient(180deg, ${v["--sea-surface"]} 0%, ${v["--sea-shallow"]} 28%, ${v["--sea-mid"]} 56%, ${v["--sea-deep"]} 80%, ${v["--sea-abyss"]} 100%)`;
    v["--base-light"] = lightBase ? "1" : "0";
    return v;
  }

  /* ---------- 应用 / 记忆 / 删除 ---------- */
  let levelNamesBackup = null;   // 分区词只覆写显示层，不改动真源结构
  function overrideLevelNames(words) {
    const BOOK = window.BOOK_DATA;
    if (!BOOK || !Array.isArray(BOOK.levels)) return;
    if (!levelNamesBackup) levelNamesBackup = BOOK.levels.map(l => l.name);
    if (!words || !words.length) {
      BOOK.levels.forEach((l, i) => { l.name = levelNamesBackup[i] || l.name; });
      return;
    }
    BOOK.levels.forEach((l, i) => { l.name = words[i % words.length]; });
  }

  function applyVars(vars) {
    const root = document.documentElement;
    Object.keys(vars).forEach(k => root.style.setProperty(k, vars[k]));
    root.style.setProperty("background", vars["--body-gradient"]);
  }
  function clearInlineVars() {
    const root = document.documentElement;
    const names = ["--sea-surface", "--sea-shallow", "--sea-mid", "--sea-deep", "--sea-abyss",
      "--accent", "--accent-line", "--accent-soft", "--accent-mid", "--accent-bd",
      "--bio-cyan", "--bio-teal", "--bio-blue", "--bio-glow",
      "--ink-0", "--ink-1", "--ink-2", "--ink-3", "--glass", "--glass-2",
      "--z1", "--z2", "--z3", "--z4", "--body-gradient"];
    names.forEach(n => root.style.removeProperty(n));
    root.style.removeProperty("background");
  }

  function loadCustom() {
    try { return JSON.parse(localStorage.getItem(KEY_CUSTOM) || "null"); } catch (e) { return null; }
  }
  function persistCustom(obj) {
    try { localStorage.setItem(KEY_CUSTOM, JSON.stringify(obj)); } catch (e) {}
  }
  function persistActive(id) {
    try { localStorage.setItem(KEY_ACTIVE, JSON.stringify(id)); } catch (e) {}
  }

  function applySkin(id) {
    const root = document.documentElement;
    clearInlineVars();
    if (!id || id === "sea") {
      root.removeAttribute("data-skin");
      overrideLevelNames(null);
      exportSea();
      document.dispatchEvent(new CustomEvent(SKIN_CHANGE_EVENT, { detail: { id: "sea" } }));
      persistActive("sea");
      return;
    }
    const custom = loadCustom();
    if (custom && custom.id === id) {
      root.setAttribute("data-skin", id);
      applyVars(deriveVars(custom));
      overrideLevelNames(custom.words);
      exportSea();
      document.dispatchEvent(new CustomEvent(SKIN_CHANGE_EVENT, { detail: { id } }));
      persistActive(id);
      return;
    }
    if (THEME_META.some(t => t.id === id)) {
      root.setAttribute("data-skin", id);
      const meta = THEME_META.find(t => t.id === id);
      overrideLevelNames(meta.words);
      exportSea();
      document.dispatchEvent(new CustomEvent(SKIN_CHANGE_EVENT, { detail: { id } }));
      persistActive(id);
      return;
    }
    // 未知 id：回落海底
    applySkin("sea");
  }

  /* registerTheme：运行时把自建主题并入 THEME_META + 生成面板按钮 */
  function registerTheme(id, meta) {
    const existing = THEME_META.find(t => t.id === id);
    const entry = Object.assign({
      id, name: id, icon: "◇", badge: "自建", tagline: "", words: [],
    }, meta || {}, { id, badge: "自建" });
    if (existing) Object.assign(existing, entry);
    else THEME_META.push(entry);
    persistCustom(entry);
    renderPanelList();
    return entry;
  }

  /* 一键删除：删两键 + 移除 data-skin + 回落 :root 海底缺省 */
  function deleteCustomSkins() {
    try { localStorage.removeItem(KEY_CUSTOM); localStorage.removeItem(KEY_ACTIVE); } catch (e) {}
    const idx = THEME_META.findIndex(t => t.badge === "自建");
    if (idx >= 0) THEME_META.splice(idx, THEME_META.length - idx);
    applySkin("sea");
    renderPanelList();
  }

  /* ---------- 皮肤包导入导出（kb-skin-pack v1） ---------- */
  function exportSkinPack(id) {
    const meta = THEME_META.find(t => t.id === id) || loadCustom();
    if (!meta) return null;
    const pack = {
      format: "kb-skin-pack", version: 1,
      name: meta.name, icon: meta.icon, badge: meta.badge || "", tagline: meta.tagline || "",
      accent: "", base: "", words: meta.words || [], derived: {},
    };
    // 自建主题保存原始 5 输入，便于对方再编辑；示例皮肤导出当前派生值
    const custom = loadCustom();
    if (custom && custom.id === id) {
      pack.accent = custom.accent; pack.base = custom.base; pack.words = custom.words || [];
    } else {
      pack.accent = readVar("--accent", "#38e1ff");
      pack.base = readVar("--sea-shallow", "#0a3d57");
    }
    pack.derived = deriveVars(pack.accent && pack.base ? { accent: pack.accent, base: pack.base } : {});
    return pack;
  }
  function downloadPack(pack, id) {
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "skin-pack-" + id + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function importSkinPackText(text) {
    let pack;
    try { pack = JSON.parse(text); } catch (e) { return { ok: false, msg: "JSON 解析失败" }; }
    if (!pack || pack.format !== "kb-skin-pack") return { ok: false, msg: "格式不符：缺少 format=kb-skin-pack" };
    if (Number(pack.version) !== 1) return { ok: false, msg: "版本不符：仅支持 version=1" };
    if (!/^#[0-9a-f]{6}$/i.test(String(pack.accent || "")) ||
        !/^#[0-9a-f]{6}$/i.test(String(pack.base || ""))) {
      return { ok: false, msg: "accent/base 必须是 #RRGGBB 格式的颜色" };
    }
    const cleanText = (v, fallback, max) => typeof v === "string" && v.trim()
      ? v.trim().slice(0, max) : fallback;
    const words = Array.isArray(pack.words)
      ? pack.words.filter(w => typeof w === "string").map(w => w.trim().slice(0, 12)).filter(Boolean).slice(0, 12)
      : [];
    const id = "custom-" + Date.now().toString(36);
    registerTheme(id, {
      id,
      name: cleanText(pack.name, "导入主题", 12),
      icon: cleanText(pack.icon, "◇", 4),
      badge: "自建",
      tagline: cleanText(pack.tagline, "皮肤包导入", 60),
      words,
      accent: String(pack.accent),
      base: String(pack.base),
    });
    applySkin(id);
    return { ok: true, id };
  }

  /* ---------- 面板 UI（新增 UI 一律 SVG / 标准字形，不用 emoji 图标） ---------- */
  const SVG_PALETTE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h6.5A3.5 3.5 0 0 0 22 8.5C22 5 17.5 3 12 3Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="15" cy="7" r="1"/></svg>';
  const SVG_PLUS = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  const SVG_EXPORT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3m0 0 4 4m-4-4L8 7"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>';
  const SVG_IMPORT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>';
  const SVG_TRASH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14"/></svg>';

  let panelEl = null, creatorEl = null;

  function ensurePanel() {
    if (panelEl) return panelEl;
    panelEl = document.createElement("div");
    panelEl.className = "theme-panel hidden";
    panelEl.innerHTML =
      '<div class="theme-panel-head"><span class="theme-panel-title">主题</span>' +
      '<button type="button" class="theme-x" title="关闭面板">✕</button></div>' +
      '<div class="theme-list" id="theme-list"></div>' +
      '<div class="theme-actions">' +
      '<button type="button" class="theme-act" id="theme-new">' + SVG_PLUS + ' 自定义主题</button>' +
      '<button type="button" class="theme-act" id="theme-import">' + SVG_IMPORT + ' 导入皮肤包</button>' +
      '<button type="button" class="theme-act theme-act-danger" id="theme-del">' + SVG_TRASH + ' 一键删除自建</button>' +
      '</div>' +
      '<input type="file" id="theme-file" accept="application/json,.json" style="display:none">';
    document.body.appendChild(panelEl);
    panelEl.querySelector(".theme-x").onclick = () => panelEl.classList.add("hidden");
    panelEl.querySelector("#theme-new").onclick = () => openCreator();
    panelEl.querySelector("#theme-import").onclick = () => panelEl.querySelector("#theme-file").click();
    panelEl.querySelector("#theme-file").addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        const res = importSkinPackText(String(r.result));
        toastLike(res.ok ? "皮肤包已导入并应用" : "导入失败：" + res.msg);
        if (res.ok) panelEl.classList.add("hidden");
      };
      r.readAsText(f);
      e.target.value = "";
    });
    panelEl.querySelector("#theme-del").onclick = () => {
      if (window.confirm("确定删除全部自建主题并回到海底默认？示例皮肤会保留。")) deleteCustomSkins();
    };
    renderPanelList();
    return panelEl;
  }
  function toastLike(msg) {
    const t = document.getElementById("toast");
    if (t) { t.textContent = msg; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2600); }
    else console.log("[theme] " + msg);
  }

  function renderPanelList() {
    if (!panelEl) return;
    const list = panelEl.querySelector("#theme-list");
    const active = (() => { try { return JSON.parse(localStorage.getItem(KEY_ACTIVE) || '"sea"'); } catch (e) { return "sea"; } })();
    const custom = loadCustom();
    let html = themeRow("sea", "海底", "◎", "唯一完整内置风格", active === "sea");
    THEME_META.forEach(t => {
      html += themeRow(t.id, t.name, t.icon, t.tagline, active === t.id,
        '<span class="theme-badge">' + (t.badge || "示例") + '</span>');
    });
    list.innerHTML = html;
    list.querySelectorAll(".theme-row").forEach(row => {
      row.addEventListener("click", (e) => {
        if (e.target.closest(".theme-row-act")) return;
        applySkin(row.dataset.id);
        renderPanelList();
      });
      const ex = row.querySelector('[data-act="export"]');
      if (ex) ex.onclick = (e) => {
        e.stopPropagation();
        const pack = exportSkinPack(row.dataset.id);
        if (pack) downloadPack(pack, row.dataset.id);
      };
    });
  }
  function themeRow(id, name, icon, tagline, active, extra) {
    return '<div class="theme-row' + (active ? " on" : "") + '" data-id="' + esc(id) + '" role="button" tabindex="0">' +
      '<span class="theme-ic" aria-hidden="true">' + esc(icon) + '</span>' +
      '<span class="theme-nm">' + esc(name) + (extra || "") + '</span>' +
      '<span class="theme-tg">' + esc(tagline) + '</span>' +
      (id !== "sea" ? '<button type="button" class="theme-row-act" data-act="export" title="导出皮肤包">' + SVG_EXPORT + '</button>' : '') +
      '</div>';
  }

  /* ---------- openCreator：5 输入弹层（名称/图标/强调色/底色/分区词） ---------- */
  function openCreator() {
    ensurePanel();
    if (creatorEl) { creatorEl.classList.remove("hidden"); return; }
    creatorEl = document.createElement("div");
    creatorEl.className = "theme-creator hidden";
    creatorEl.innerHTML =
      '<div class="tc-card" role="dialog" aria-label="自定义主题">' +
      '<div class="tc-head"><span class="tc-title">自定义主题</span><button type="button" class="theme-x tc-x" title="关闭">✕</button></div>' +
      '<label class="tc-row"><span>名称</span><input type="text" id="tc-name" placeholder="如：薄荷花园" maxlength="12"></label>' +
      '<label class="tc-row"><span>图标</span><input type="text" id="tc-icon" placeholder="一个字符，如 ◇" maxlength="4"></label>' +
      '<label class="tc-row"><span>强调色</span><input type="color" id="tc-accent" value="#38e1ff"></label>' +
      '<label class="tc-row"><span>底色</span><input type="color" id="tc-base" value="#0a3d57"></label>' +
      '<label class="tc-row"><span>分区词</span><input type="text" id="tc-words" placeholder="逗号分隔，如：苔原带,冻湖带,针林带"></label>' +
      '<div class="tc-note">按这 5 个输入自动派生整套全站主题（海域/星图/氛围/文字阶）；数据与逻辑不动。</div>' +
      '<div class="tc-actions"><button type="button" class="theme-act" id="tc-cancel">取消</button>' +
      '<button type="button" class="theme-act tc-ok" id="tc-ok">创建并应用</button></div>' +
      '</div>';
    document.body.appendChild(creatorEl);
    creatorEl.querySelector(".tc-x").onclick = () => creatorEl.classList.add("hidden");
    creatorEl.querySelector("#tc-cancel").onclick = () => creatorEl.classList.add("hidden");
    creatorEl.querySelector("#tc-ok").onclick = () => {
      const name = creatorEl.querySelector("#tc-name").value.trim();
      if (!name) { toastLike("请先给主题起个名字"); return; }
      const id = "custom-" + Date.now().toString(36);
      registerTheme(id, {
        id, name,
        icon: creatorEl.querySelector("#tc-icon").value.trim() || "◇",
        accent: creatorEl.querySelector("#tc-accent").value,
        base: creatorEl.querySelector("#tc-base").value,
        words: creatorEl.querySelector("#tc-words").value.split(/[,，、]/).map(s => s.trim()).filter(Boolean),
        tagline: "运行时自建",
      });
      applySkin(id);
      creatorEl.classList.add("hidden");
      toastLike("主题「" + name + "」已创建并应用");
    };
    creatorEl.classList.remove("hidden");
  }

  /* ---------- 面板入口按钮（左下角常驻，SVG 图标） ---------- */
  function ensureLauncher() {
    if (document.getElementById("theme-launcher")) return;
    const b = document.createElement("button");
    b.type = "button";
    b.id = "theme-launcher";
    b.title = "主题与皮肤";
    b.setAttribute("aria-label", "打开主题面板");
    b.innerHTML = SVG_PALETTE;
    b.onclick = (e) => {
      e.stopPropagation();
      const p = ensurePanel();
      p.classList.toggle("hidden");
      renderPanelList();
    };
    document.body.appendChild(b);
  }

  /* ---------- init：URL ?skin= 与记忆恢复 ---------- */
  function init() {
    ensureLauncher();
    exportSea();
    let skin = null;
    try {
      const qp = new URLSearchParams(location.search);
      skin = qp.get("skin");
    } catch (e) {}
    if (!skin) { try { skin = JSON.parse(localStorage.getItem(KEY_ACTIVE) || "null"); } catch (e) {} }
    if (skin && skin !== "sea") applySkin(skin);
    else { exportSea(); persistActive("sea"); }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  /* ---------- 对外 API ---------- */
  window.Theme = {
    THEME_META,
    registerTheme,
    deriveVars,
    openCreator,
    applySkin,
    exportSea,
    exportSkinPack,
    importSkinPackText,
    deleteCustomSkins,
    SKIN_CHANGE_EVENT,
  };
})();
