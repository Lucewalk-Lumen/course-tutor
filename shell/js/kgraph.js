/* ============================================================
   数字教材 · 交互式海洋知识星图 (力导向 + 自由拖拽 + 平移缩放)
   - 层级: 全书名(鲸) -> 海域层(水母) -> 章(鱼/龟/海马) -> 节(气泡)
   - 节点即海洋生物: 游弋动画(悬浮时), 光环呼吸
   - 链路: 洋流曲线(流动虚线), 鱼群洄游链路(章节先后)
   - 交互: 滚轮缩放 / 拖拽空白平移 / 拖拽节点(物理弹回) / 双击重置
   ============================================================ */
(function () {
  "use strict";

  let _api = null;   // build() 产出的内部句柄, 供 highlightChapter 使用

  /* ---------- 主题取色（读 js/theme.js 导出的 window.SEA；缺省回退保旧值） ---------- */
  const SEA_FALLBACK = { accent: "#7de7f5", z: ["#3fc8e8", "#5b8cff", "#8a7fe0", "#e06ab0"] };
  function safeColor(value, fallback) {
    if (window.CourseSafe) return window.CourseSafe.color(value, fallback);
    return /^#[0-9a-f]{6}$/i.test(String(value || "")) ? String(value) : fallback;
  }
  function seaAccent() { return safeColor(window.SEA && window.SEA.accent, SEA_FALLBACK.accent); }
  function seaZ(i) {
    const fallback = SEA_FALLBACK.z[i - 1] || SEA_FALLBACK.z[0];
    return safeColor(window.SEA && window.SEA["z" + i], fallback);
  }
  function hexToRgba(hex, a) {
    const h = String(hex || "");
    if (!/^#[0-9a-f]{6}$/i.test(h)) return "rgba(125,231,245,.55)";
    const n = parseInt(h.slice(1), 16);
    const alpha = Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1;
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }

  /* ---------- 力模拟 (velocity-Verlet, 与 D3 力模型一致的直观实现) ---------- */
  function Sim(nodes, links, opts) {
    this.nodes = nodes;
    this.links = links.map((l) => ({
      s: typeof l.s === "object" ? l.s : nodes.find((n) => n.id === l.s),
      t: typeof l.t === "object" ? l.t : nodes.find((n) => n.id === l.t),
      strength: l.strength != null ? l.strength : 0.06,
      dist: l.dist != null ? l.dist : 90,
      kind: l.kind || "tree",
    }));
    this.alpha = 1;
    this.opts = Object.assign(
      { cx: 0, cy: 0, gravity: 0.006, repel: 26000, collide: 1.0, damp: 0.85 },
      opts || {}
    );
    const byId = {};
    nodes.forEach((n) => (byId[n.id] = n));
    this.byId = byId;
  }
  Sim.prototype.tick = function () {
    if (this.alpha < 0.015) return false;
    const o = this.opts, ns = this.nodes;
    // 1) 节点间斥力 + 碰撞(按类型分级, 确保分散不重叠)
    for (let i = 0; i < ns.length; i++) {
      const a = ns[i];
      for (let j = i + 1; j < ns.length; j++) {
        const b = ns[j];
        let dx = a.x - b.x, dy = a.y - b.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) { dx = (Math.random() - 0.5); dy = (Math.random() - 0.5); d2 = 1; }
        if (d2 > 620 * 620) continue;
        const d = Math.sqrt(d2);
        // 斥力: 大节点(根/层)之间更强, 气泡节点弱
        const chargeA = a.type === "root" ? 3.2 : a.type === "level" ? 2.4 : a.type === "chapter" ? 1.5 : 0.5;
        const chargeB = b.type === "root" ? 3.2 : b.type === "level" ? 2.4 : b.type === "chapter" ? 1.5 : 0.5;
        let f = (chargeA * chargeB) * o.repel / d2 * this.alpha;
        // 碰撞: 半径 + 标签留白, 近距强排斥(硬约束)
        const minD = a.r + b.r + (a.type === "chapter" || b.type === "chapter" ? 40 : 18);
        if (d < minD) f += (minD - d) * 0.28 * o.collide * this.alpha;
        const fx = (dx / d) * f, fy = (dy / d) * f;
        if (!a.fixed) { a.vx += fx; a.vy += fy; }
        if (!b.fixed) { b.vx -= fx; b.vy -= fy; }
      }
    }
    // 2) 链路飞线 (弹簧, 较弱以免拉拢堆叠)
    for (const L of this.links) {
      const a = L.s, b = L.t;
      let dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      const f = (d - L.dist) * L.strength * this.alpha;
      const fx = (dx / d) * f, fy = (dy / d) * f;
      if (!a.fixed) { a.vx += fx; a.vy += fy; }
      if (!b.fixed) { b.vx -= fx; b.vy -= fy; }
    }
    // 3) 弱中心引力(仅防飘散, 不拉拢) + 层向心锚定
    for (const n of ns) {
      if (n.fixed) continue;
      n.vx += (o.cx - n.x) * o.gravity * this.alpha;
      n.vy += (o.cy - n.y) * o.gravity * this.alpha;
      if (n.type === "level" && n.home) {
        n.vx += (n.home.x - n.x) * 0.012 * this.alpha;
        n.vy += (n.home.y - n.y) * 0.012 * this.alpha;
      }
      // 章节锚定到所属层附近(防跨域漂移), 气泡锚定到所属章
      if (n.anchor) {
        n.vx += (n.anchor.x - n.x) * (n.anchorK || 0.01) * this.alpha;
        n.vy += (n.anchor.y - n.y) * (n.anchorK || 0.01) * this.alpha;
      }
    }
    // 4) 积分 + 阻尼 + 画布边界(硬夹取, 节点恒在视野内)
    const M = 48, BW = (o.bounds ? o.bounds.w : 1e9), BH = (o.bounds ? o.bounds.h : 1e9);
    for (const n of ns) {
      if (n.fixed) { n.vx = n.vy = 0; continue; }
      n.x += n.vx *= o.damp;
      n.y += n.vy *= o.damp;
      if (n.x < M) { n.x = M; n.vx = Math.abs(n.vx) * 0.4; }
      if (n.x > BW - M) { n.x = BW - M; n.vx = -Math.abs(n.vx) * 0.4; }
      if (n.y < M) { n.y = M; n.vy = Math.abs(n.vy) * 0.4; }
      if (n.y > BH - M) { n.y = BH - M; n.vy = -Math.abs(n.vy) * 0.4; }
    }
    this.alpha *= 0.985;
    return true;
  };

  /* ---------- 生物 SVG: 复用真实海洋动物图库(creatures.js) ----------
     兼容性要点（Safari 踩坑记录）:
     早期实现把生物放进 <foreignObject><div><svg>…</svg></div></foreignObject>。
     foreignObject 里再嵌 SVG、外面还套 display:grid + overflow:visible，
     是 WebKit 历史上最容易出问题的组合：Safari 上常常整块不绘制，
     表现为"节点在、动物没了"。Chromium/WebKit 新版恰好能画，所以很难自测发现。
     现在改为**纯 SVG 命名空间内联**：用 DOMParser 解析出真正的 <svg> 元素
     再挂进节点组，完全不碰 foreignObject —— 任何浏览器都稳，且省掉一次
     HTML/SVG 跨命名空间的排版开销。 */
  const SPECIES_KEY = {
    whale: "whale", fish: "clownfish", jelly: "jellyfish", turtle: "turtle",
    seahorse: "seahorse", clownfish: "clownfish", school: "school",
    orca: "orca", coral: "coral",
  };
  /* 生物在节点内的摆放框: [x, y, w, h]，相对节点中心 */
  const CREATURE_BOX = {
    root:    [-52, -30, 104, 60],
    level:   [-26, -30,  52, 60],
    chapter: [-24, -15,  48, 30],
  };

  /** 取生物的 SVG 源码字符串 */
  function creatureMarkup(key) {
    if (window.Creatures) return window.Creatures.svg(SPECIES_KEY[key] || "clownfish");
    // 兜底(图库未加载时)
    return `<svg viewBox="0 0 60 40"><circle cx="30" cy="20" r="16" fill="${seaZ(1)}"/></svg>`;
  }

  /** 把生物 SVG 变成可挂载的 DOM 元素（纯 SVG 命名空间，无 foreignObject）
      box = [x, y, w, h]；解析失败一律返回 null（调用方跳过，绝不抛错） */
  function creatureNode(key, box) {
    try {
      const doc = new DOMParser().parseFromString(creatureMarkup(key), "image/svg+xml");
      const root = doc.documentElement;
      if (!root || root.nodeName !== "svg" || doc.querySelector("parsererror")) return null;
      const el = document.importNode(root, true);
      el.setAttribute("class", "kg-creature");
      el.setAttribute("x", String(box[0]));
      el.setAttribute("y", String(box[1]));
      el.setAttribute("width", String(box[2]));
      el.setAttribute("height", String(box[3]));
      el.setAttribute("preserveAspectRatio", "xMidYMid meet");
      el.setAttribute("overflow", "visible");
      return el;
    } catch (e) {
      console.warn("[KGraph] 生物 SVG 解析失败:", e);
      return null;
    }
  }

  /* ---------- 主构建 ---------- */
  let built = false;
  function build(opts) {
    const { svg, BOOK, CN, esc, onOpenChapter, onOpenLevel, zoneOf } = opts;
    const W = Math.max(svg.clientWidth || 1180, 760), H = Math.max(svg.clientHeight || 0, Math.max(560, Math.round(W * 0.62)));
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const cx = W / 2, cy = H / 2;
    // levelColors 改读 window.SEA（z1..z4 语义位，随皮肤派生），缺省回退保旧值
    const levelColorOf = (lv, i) => seaZ((i % 4) + 1);
    // 海域 -> 真实海洋动物部落(与书屋归类一致): 礁栖鱼类 / 群游 / 顶级掠食 / 共生聚落
    const levelCreature = { individual: "clownfish", group: "school", leadership: "orca", organization: "coral" };

    /* 节点: 分带布局 —— 根居中, 层在中环四象限, 章在层外侧扇形带, 节环绕章 */
    const nodes = [];
    const links = [];
    nodes.push({
      id: "root", type: "root", label: BOOK.title, sub: "12 章 · 四层海域",
      x: cx, y: cy, vx: 0, vy: 0, r: 62, color: seaAccent(), creature: "whale", fixed: false,
    });
    // 层象限 home (左上/右上/左下/右下), 中环
    const homeA = [-Math.PI * 0.75, -Math.PI * 0.25, Math.PI * 0.75, Math.PI * 0.25];
    const Rhome = Math.min(W, H) * 0.26;
    BOOK.levels.forEach((lv, i) => {
      const hx = cx + Math.cos(homeA[i]) * Rhome, hy = cy + Math.sin(homeA[i]) * Rhome;
      nodes.push({
        id: lv.id, type: "level", label: lv.name, sub: lv.en,
        x: hx, y: hy, vx: 0, vy: 0, r: 34, color: levelColorOf(lv, i),
        creature: levelCreature[lv.id], home: { x: hx, y: hy }, lv,
      });
      links.push({ s: "root", t: lv.id, kind: "tree", dist: Rhome * 0.9, strength: 0.04 });
    });
    // 章 + 节: 章沿"层方向"外侧扇形带分布(同一层的章彼此拉开, 不堆叠)
    BOOK.levels.forEach((lv, li) => {
      const lvNode = nodes.find((n) => n.id === lv.id);
      const chs = BOOK.chapters.filter((c) => lv.chapters.includes(c.num));
      const nCh = chs.length;
      chs.forEach((ch, ci) => {
        // 以层方向为中心, 章在该方向外侧张开扇形(弧度随章数加宽)
        const spread = Math.min(1.4, 0.45 + nCh * 0.16);
        const ang = homeA[li] + (nCh > 1 ? (ci / (nCh - 1) - 0.5) * spread : 0);
        const r0 = Math.min(W, H) * 0.5;
        const x = cx + Math.cos(ang) * r0, y = cy + Math.sin(ang) * r0;
        const cid = "ch" + ch.num;
        const chColor = safeColor(ch.color, seaZ((li % 4) + 1));
        nodes.push({
          id: cid, type: "chapter", label: ch.title,
          x, y, vx: 0, vy: 0, r: 24, color: chColor, creature: levelCreature[lv.id],
          ch: ch.num, kws: ch.keywords,
          anchor: { x, y }, anchorK: 0.022,        // 软锚定到初始扇形位(收紧防出界)
          anchor0: { x, y },                        // 初始位(双击复位用)
        });
        links.push({ s: lv.id, t: cid, kind: "tree", dist: 150, strength: 0.03 });
        // 节(气泡): 全部小节, 环绕章 (错开角度+半径抖动)
        const secs = ch.sections;
        secs.forEach((s, si) => {
          const sa = (si / secs.length) * Math.PI * 2 + ci * 1.3 + li * 0.7;
          const sr = 60 + (si % 2) * 12;
          const sid = `${cid}-s${s.num}`;
          nodes.push({
            id: sid, type: "section", label: `${s.num} ${s.title}`,
            x: x + Math.cos(sa) * sr, y: y + Math.sin(sa) * sr,
            vx: 0, vy: 0, r: 9, color: chColor, creature: "bubble", ch: ch.num,
            anchor: { x, y }, anchorK: 0.02,
            anchor0: { x, y },
          });
          links.push({ s: cid, t: sid, kind: "tree", dist: sr, strength: 0.08 });
        });
      });
      // 章节先后: 鱼群洄游链
      for (let i = 0; i + 1 < chs.length; i++) {
        links.push({ s: "ch" + chs[i].num, t: "ch" + chs[i + 1].num, kind: "flow", dist: 150, strength: 0.012 });
      }
    });

    const sim = new Sim(nodes, links, { cx, cy, gravity: 0.006, repel: 26000, collide: 1.0, damp: 0.85, bounds: { w: W, h: H } });
    const nodeById = (id) => sim.byId[id];

    /* 渲染层 */
    svg.innerHTML = `
      <defs>
        <radialGradient id="kgGrad"><stop offset="0%" stop-color="${hexToRgba(seaAccent(), .55)}"/><stop offset="100%" stop-color="${hexToRgba(seaAccent(), .06)}"/></radialGradient>
        <marker id="kgArr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 Z" fill="${hexToRgba(seaAccent(), .6)}"/>
        </marker>
      </defs>
      <g class="kg-view">
        <g class="links"></g>
        <g class="nodes"></g>
      </g>`;
    const view = svg.querySelector(".kg-view");
    const gLinks = svg.querySelector(".links");
    const gNodes = svg.querySelector(".nodes");

    // 链路 (树=洋流曲线, flow=洄游虚线)
    const linkEls = sim.links.map((L) => {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("class", "kg-link " + L.kind);
      if (L.kind === "flow") p.setAttribute("marker-end", "url(#kgArr)");
      gLinks.appendChild(p);
      return p;
    });

    // 节点
    const nodeEls = {};
    nodes.forEach((n) => {
      const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
      g.setAttribute("class", "kg-node " + n.type);
      g.dataset.id = n.id;
      let inner = "";
      let creatureKey = null;
      if (n.type === "root") {
        inner = `<circle r="${n.r}" fill="url(#kgGrad)" stroke="${n.color}" stroke-width="1.6"/>
                 <text text-anchor="middle" dy="${n.r + 22}" class="kg-t root-t">${esc(n.label)}</text>
                 <text text-anchor="middle" dy="${n.r + 40}" class="kg-s">${esc(n.sub)}</text>`;
        creatureKey = "whale";
      } else if (n.type === "level") {
        inner = `<circle class="halo" r="${n.r + 8}" stroke="${n.color}" fill="none"/>
                 <circle r="${n.r}" fill="${n.color}22" stroke="${n.color}" stroke-width="1.6"/>
                 <text text-anchor="middle" dy="${n.r + 18}" class="kg-t">${esc(n.label)}</text>
                 <text text-anchor="middle" dy="${n.r + 33}" class="kg-s">${esc(n.sub)}</text>`;
        creatureKey = n.creature;
      } else if (n.type === "chapter") {
        inner = `<circle class="halo" r="${n.r + 6}" stroke="${n.color}" fill="none"/>
                 <circle r="${n.r}" fill="${n.color}20" stroke="${n.color}" stroke-width="1.5"/>
                 <text text-anchor="middle" dy="${n.r + 16}" class="kg-t ch-t">${esc(n.label)}</text>`;
        creatureKey = n.creature;
      } else {
        // 节: 气泡
        inner = `<circle r="${n.r}" fill="${n.color}18" stroke="${n.color}" stroke-width="1" stroke-dasharray="2 3"/>
                 <circle r="${n.r * 0.45}" cx="${-n.r * 0.25}" cy="${-n.r * 0.25}" fill="rgba(255,255,255,.28)"/>
                 <text text-anchor="middle" dy="${n.r + 12}" class="kg-s sec-t">${esc(n.label.length > 11 ? n.label.slice(0, 11) + "…" : n.label)}</text>`;
      }
      g.innerHTML = inner;
      // 生物: 纯 SVG 内联（不用 foreignObject，Safari 才稳定绘制）
      if (creatureKey) {
        const c = creatureNode(creatureKey, CREATURE_BOX[n.type] || CREATURE_BOX.chapter);
        if (c) g.appendChild(c);
      }
      gNodes.appendChild(g);
      nodeEls[n.id] = g;
    });

    /* 视口变换 (缩放/平移) */
    const viewState = { k: 1, tx: 0, ty: 0 };
    function applyView() {
      view.setAttribute("transform", `translate(${viewState.tx},${viewState.ty}) scale(${viewState.k})`);
    }
    applyView();
    function toWorld(e) {
      const pt = svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      const ctm = view.getScreenCTM().inverse();
      const p = pt.matrixTransform(ctm);
      return { x: p.x, y: p.y };
    }
    svg.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      const dk = Math.exp(-e.deltaY * 0.0014);
      const k2 = Math.min(3.2, Math.max(0.4, viewState.k * dk));
      const s = k2 / viewState.k;
      viewState.tx = mx - (mx - viewState.tx) * s;
      viewState.ty = my - (my - viewState.ty) * s;
      viewState.k = k2;
      applyView();
    }, { passive: false });

    /* 渲染循环 */
    let raf = null;
    function render() {
      sim.links.forEach((L, i) => {
        const a = L.s, b = L.t;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        // 洋流弯曲: 垂直偏移
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.max(1, Math.hypot(dx, dy));
        const bend = L.kind === "flow" ? d * 0.18 : d * 0.08;
        const cxp = mx - (dy / d) * bend, cyp = my + (dx / d) * bend;
        linkEls[i].setAttribute("d", `M${a.x},${a.y} Q${cxp},${cyp} ${b.x},${b.y}`);
      });
      nodes.forEach((n) => nodeEls[n.id].setAttribute("transform", `translate(${n.x},${n.y})`));
      declutterLabels();
    }

    /* ---------- 标签避让 ----------
       实测问题：相邻章节的标题会互相压字（截图里"五·知觉归因"被小丑鱼
       与邻章标题压住），密集区尤其明显。
       做法：章节标题优先，向下错位到不重叠为止（超过上限就停）；
       小节标题（字号小、纯装饰）一旦与已放置标签冲突就直接隐藏，
       宁可少几个字，也不要糊成一团。纯视觉层，不动节点与连线。 */
    const LABEL_CAP_CHAPTER = 34, LABEL_CAP_SECTION = 0;
    function declutterLabels() {
      const items = [];
      for (const n of nodes) {
        if (n.type !== "chapter" && n.type !== "section") continue;
        const el = nodeEls[n.id].querySelector("text");
        if (!el) continue;
        if (n._labelW == null) {
          // 首次测量: 字体可能还没加载完, 拿不到宽度就下轮再试
          let w = 0;
          try { w = el.getComputedTextLength(); } catch (e) { w = 0; }
          if (!w) continue;
          n._labelW = w;
        }
        items.push({
          n, el,
          w: n._labelW,
          y: n.y + n.r + (n.type === "chapter" ? 16 : 12),
          h: n.type === "chapter" ? 12 : 8.5,
          isChapter: n.type === "chapter",
        });
      }
      // 章节优先, 同类按 y 排序
      items.sort((a, b) => (a.isChapter === b.isChapter ? a.y - b.y : (a.isChapter ? -1 : 1)));
      const placed = [];
      for (const it of items) {
        let dy = 0, hidden = false;
        for (const p of placed) {
          const dx = Math.abs(it.n.x - p.n.x);
          if (dx > (it.w + p.w) / 2 + 4) continue;         // 横向不交叠, 无需处理
          const need = (it.h + p.h) / 2 + 3;
          const gap = it.y + dy - p.y;
          if (gap < need && gap > -need) {
            const cap = it.isChapter ? LABEL_CAP_CHAPTER : LABEL_CAP_SECTION;
            if (dy + (need - gap) > cap) { hidden = true; break; }
            dy += need - gap;
          }
        }
        if (hidden) {
          it.el.setAttribute("opacity", "0");
          continue;
        }
        it.el.removeAttribute("opacity");
        it.el.setAttribute("transform", dy ? `translate(0, ${dy.toFixed(1)})` : "");
        it.y += dy;
        placed.push(it);
      }
    }

    function loop() {
      const alive = sim.tick();
      render();
      if (alive) raf = requestAnimationFrame(loop);
      else raf = null;
    }
    function kick(a) { sim.alpha = Math.max(sim.alpha, a || 0.3); if (!raf) raf = requestAnimationFrame(loop); }
    kick(1);

    /* ---------- 拖拽 (节点 & 空白平移) ---------- */
    let dragNode = null, panning = null, moved = 0;
    function pointerPos(e) { return { x: e.clientX, y: e.clientY }; }
    // 从事件目标向上找最近的节点 group (兼容点击到内部 text/circle/foreignObject)
    function nodeGroupOf(e) {
      let el = e.target;
      while (el && el !== svg) {
        if (el.classList && el.classList.contains("kg-node")) return el;
        el = el.parentNode || (el.correspondingUseElement || null);
      }
      return null;
    }

    nodes.forEach((n) => {
      const g = nodeEls[n.id];
      g.addEventListener("pointerdown", (e) => {
        e.stopPropagation();                 // 阻止冒泡到 svg 平移
        e.preventDefault();
        try { g.setPointerCapture(e.pointerId); } catch (err) {}
        dragNode = { n, g, w0: toWorld(e), x0: n.x, y0: n.y };
        moved = 0;
        n.fixed = true;
        n.vx = n.vy = 0;
        g.classList.add("dragging");
      });
    });
    svg.addEventListener("pointerdown", (e) => {
      if (nodeGroupOf(e)) return;            // 点在节点上 -> 由节点 handler 处理, 不平移
      panning = { p0: pointerPos(e), tx0: viewState.tx, ty0: viewState.ty };
      moved = 0;
      svg.classList.add("panning");
    });
    window.addEventListener("pointermove", (e) => {
      if (dragNode) {
        const w = toWorld(e);
        const n = dragNode.n;
        n.x = dragNode.x0 + (w.x - dragNode.w0.x);
        n.y = dragNode.y0 + (w.y - dragNode.w0.y);
        moved = Math.max(moved, Math.hypot(n.x - dragNode.x0, n.y - dragNode.y0));
        kick(0.25);
        render();
      } else if (panning) {
        const p = pointerPos(e);
        const dx = p.x - panning.p0.x, dy = p.y - panning.p0.y;
        moved = Math.max(moved, Math.hypot(dx, dy));
        viewState.tx = panning.tx0 + dx;
        viewState.ty = panning.ty0 + dy;
        applyView();
      }
    });
    window.addEventListener("pointerup", () => {
      if (dragNode) {
        const n = dragNode.n;
        n.fixed = false; // 释放: 物理回弹/稳定
        // 把软锚定更新到释放点(章节/气泡), 松手后不被拉回初始位
        if (n.anchor && (n.type === "chapter" || n.type === "section")) {
          n.anchor = { x: n.x, y: n.y };
        }
        dragNode.g && dragNode.g.classList.remove("dragging");
        svg.querySelectorAll(".dragging").forEach((el) => el.classList.remove("dragging"));
        kick(0.4);
        dragNode = null;
      }
      if (panning) { panning = null; svg.classList.remove("panning"); }
    });
    svg.addEventListener("dblclick", () => {
      viewState.k = 1; viewState.tx = 0; viewState.ty = 0; applyView();
      // 复位: 层回象限, 章/节回初始扇形锚位
      nodes.forEach((n) => {
        if (n.type === "level" && n.home) { n.x = n.home.x; n.y = n.home.y; }
        if ((n.type === "chapter" || n.type === "section") && n.anchor0) { n.anchor = { x: n.anchor0.x, y: n.anchor0.y }; n.x = n.anchor0.x; n.y = n.anchor0.y; }
      });
      kick(1);
    });

    /* ---------- 悬浮 / 点击 ---------- */
    const tip = document.getElementById("graph-tip");
    nodes.forEach((n) => {
      const g = nodeEls[n.id];
      g.addEventListener("mouseenter", () => {
        let html = "";
        if (n.type === "root") html = `<b>${esc(BOOK.title)}</b>${esc(BOOK.subtitle)} · 共 ${(BOOK.totalChars / 10000).toFixed(1)} 万字<br>拖动节点 / 滚轮缩放 / 双击复位`;
        else if (n.type === "level") html = `<b>${esc(n.lv.name)} · ${esc(n.lv.en)}</b>${esc(n.lv.desc)}<br>含 ${n.lv.chapters.length} 章 · 点击潜入该海域`;
        else if (n.type === "chapter") {
          const ch = BOOK.chapters.find((c) => c.num === n.ch);
          html = `<b>第${CN[ch.num]}章 ${esc(ch.title)}</b>${esc(ch.keywords.join(" · "))}<br>${ch.sections.length} 节 · 点击潜入本章 →`;
        } else {
          const ch = BOOK.chapters.find((c) => c.num === n.ch);
          html = `<b>${esc(n.label)}</b>第${CN[ch.num]}章 小节`;
        }
        tip.innerHTML = html;
        tip.style.opacity = 1;
        g.classList.add("hover");
      });
      g.addEventListener("mousemove", (e) => {
        const rect = svg.parentElement.getBoundingClientRect();
        tip.style.left = Math.min(rect.width - 280, e.clientX - rect.left + 16) + "px";
        tip.style.top = (e.clientY - rect.top + 12) + "px";
      });
      g.addEventListener("mouseleave", () => { tip.style.opacity = 0; g.classList.remove("hover"); });
      g.addEventListener("click", () => {
        if (moved > 8) return; // 拖拽后不算点击
        if (n.type === "chapter" || n.type === "section") onOpenChapter(n.ch);
        else if (n.type === "level") onOpenLevel(n.id);
        else onOpenLevel("all");
      });
    });

    // 图例 (含操作提示)
    const legend = document.getElementById("graph-legend");
    legend.innerHTML = BOOK.levels.map((lv, i) => {
      const c = levelColorOf(lv, i);
      return `
      <span class="lg"><span class="dot" style="background:${c};box-shadow:0 0 8px ${c}"></span>${esc(lv.name)}（${lv.chapters.length}章）</span>`;
    }).join("") +
      `<span class="lg hint">🖱️ 拖动节点 · 滚轮缩放 · 双击复位</span>`;

    built = true;
    _api = {
      nodes, nodeEls, sim,
      viewState,
      applyView,
      kick,
      W, H, cx, cy,
    };
  }

  /* 从阅读器跳转到图谱时：高亮当前章并把视角移过去 */
  function highlightChapter(num) {
    if (!_api) return false;
    const id = "ch" + num;
    const n = _api.nodes.find((x) => x.id === id);
    if (!n) return false;
    Object.keys(_api.nodeEls).forEach((k) => _api.nodeEls[k].classList.remove("cur"));
    const el = _api.nodeEls[id];
    if (el) el.classList.add("cur");
    // 把该节点平移到画布中心（保持当前缩放）
    const vs = _api.viewState;
    vs.tx = _api.cx - n.x * vs.k;
    vs.ty = _api.cy - n.y * vs.k;
    _api.applyView();
    _api.kick(0.35);
    return true;
  }

  window.KGraph = {
    render(opts) { build(opts); },
    isBuilt() { return built; },
    highlightChapter,
    /* 供 tools/graph_layout_test.js 单测：暴露纯数学的力模拟层（不依赖 DOM） */
    __test: { Sim },
  };
})();
