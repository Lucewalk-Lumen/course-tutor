/* ============================================================
   数字教材 · 真实海洋动物矢量图库
   - 可识别的真实海洋物种插画(非 emoji / 非简笔), 用于:
     全站背景游动生物 / 知识星图节点 / 书屋生物 billboard
   - 每个物种为独立 <svg>, 渐变 id 带唯一后缀避免文档内冲突
   - 提供 svg() / el() / preload() / drawTo() 便于 Canvas/3D 复用
   ============================================================ */
(function () {
  "use strict";

  let _uid = 0;
  const nextUid = () => "cr" + (++_uid);

  /* ---------- 真实照片素材(照片级海底, AI 生成水下摄影) ---------- */
  const IMG = {
    whale: "assets/img/whale.jpg", clownfish: "assets/img/clownfish.jpg",
    butterflyfish: "assets/img/butterflyfish.jpg", school: "assets/img/school.jpg",
    dolphin: "assets/img/dolphin.jpg", orca: "assets/img/orca.jpg",
    shark: "assets/img/shark.jpg", jellyfish: "assets/img/jellyfish.jpg",
    seahorse: "assets/img/seahorse.jpg", turtle: "assets/img/turtle.jpg",
    coral: "assets/img/coral.jpg",
  };
  const ENV = {
    shallow: "assets/img/env_shallow.jpg", mid: "assets/img/env_mid.jpg",
    deep: "assets/img/env_deep.jpg", abyss: "assets/img/env_abyss.jpg",
    shelf: "assets/img/shelf_bg.jpg",
  };
  function url(sp) { return IMG[sp] || IMG.clownfish; }
  function envUrl(zone) { return ENV[zone] || ENV.shallow; }

  /* ---------- 各物种插画: (id, color?) => svg 字符串 ---------- */

  const whale = (id) => `
    <svg viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#5b7fa6"/><stop offset="1" stop-color="#2c4a6e"/></linearGradient></defs>
      <path d="M10 50 Q40 30 90 34 Q150 38 182 50 Q150 62 90 66 Q40 70 10 50Z" fill="url(#g${id})" stroke="#1b324c" stroke-width="1.6"/>
      <path d="M10 50 Q-6 36 2 50 Q-6 64 10 50Z" fill="url(#g${id})" stroke="#1b324c" stroke-width="1.4"/>
      <path d="M40 60 Q90 72 150 58 Q100 66 50 64Z" fill="#cfe0ee" opacity=".5"/>
      <circle cx="168" cy="46" r="3" fill="#0c1828"/>
      <path d="M96 64 Q108 82 122 70 Q110 66 96 64Z" fill="#3a5a82" stroke="#1b324c" stroke-width="1.2"/>
      <path d="M150 36 q2 -10 -2 -16" stroke="#9fc4e6" stroke-width="2" fill="none" opacity=".6"/>
    </svg>`;

  const clownfish = (id) => `
    <svg viewBox="0 0 120 70" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ff8a3d"/><stop offset="1" stop-color="#ef6a1c"/></linearGradient></defs>
      <path d="M18 35 Q2 18 4 35 Q2 52 18 35 Z" fill="url(#g${id})" stroke="#7a2e08" stroke-width="1.5"/>
      <path d="M18 35 Q40 12 78 22 Q108 28 104 35 Q108 42 78 48 Q40 58 18 35 Z" fill="url(#g${id})" stroke="#7a2e08" stroke-width="1.5"/>
      <path d="M30 20 Q34 35 30 50 Q40 52 42 35 Q40 18 30 20Z" fill="#fff" stroke="#222" stroke-width="1.4"/>
      <path d="M58 18 Q62 35 58 52 Q68 54 70 35 Q68 16 58 18Z" fill="#fff" stroke="#222" stroke-width="1.4"/>
      <path d="M44 16 Q52 6 64 14 Q54 18 44 16Z" fill="#ff7a2e" stroke="#7a2e08" stroke-width="1.2"/>
      <path d="M52 48 Q56 58 66 52 Q58 50 52 48Z" fill="#ff7a2e" stroke="#7a2e08" stroke-width="1.2"/>
      <circle cx="92" cy="33" r="4.5" fill="#fff" stroke="#222" stroke-width="1"/><circle cx="93" cy="33" r="2.2" fill="#111"/>
    </svg>`;

  const butterflyfish = (id) => `
    <svg viewBox="0 0 120 80" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffd23d"/><stop offset="1" stop-color="#f0a818"/></linearGradient></defs>
      <path d="M16 40 Q30 16 60 16 Q92 16 104 40 Q92 64 60 64 Q30 64 16 40Z" fill="url(#g${id})" stroke="#b9760a" stroke-width="1.5"/>
      <path d="M104 40 L116 36 L116 44 Z" fill="url(#g${id})" stroke="#b9760a" stroke-width="1.2"/>
      <path d="M40 18 Q44 40 40 62" stroke="#2a2a2a" stroke-width="3" fill="none"/>
      <path d="M58 17 Q62 40 58 63" stroke="#2a2a2a" stroke-width="3" fill="none"/>
      <path d="M76 18 Q80 40 76 62" stroke="#2a2a2a" stroke-width="3" fill="none"/>
      <path d="M40 17 Q60 6 82 17" fill="#ffdf6a" stroke="#b9760a" stroke-width="1"/>
      <path d="M40 63 Q60 74 82 63" fill="#ffdf6a" stroke="#b9760a" stroke-width="1"/>
      <circle cx="98" cy="38" r="3.6" fill="#fff" stroke="#222" stroke-width="1"/><circle cx="99" cy="38" r="1.8" fill="#111"/>
    </svg>`;

  const school = (id) => `
    <svg viewBox="0 0 60 36" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#dfeaf2"/><stop offset="1" stop-color="#9fb4c6"/></linearGradient></defs>
      <path d="M6 18 Q20 6 38 12 Q52 15 50 18 Q52 21 38 24 Q20 30 6 18Z" fill="url(#g${id})" stroke="#5b7384" stroke-width="1"/>
      <path d="M50 18 L58 12 L56 18 L58 24 Z" fill="url(#g${id})" stroke="#5b7384" stroke-width="1"/>
      <circle cx="44" cy="17" r="1.8" fill="#23323d"/>
    </svg>`;

  const dolphin = (id) => `
    <svg viewBox="0 0 140 80" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#9fb3c8"/><stop offset="1" stop-color="#5d738a"/></linearGradient></defs>
      <path d="M10 50 Q30 40 60 42 Q90 44 120 30 Q132 26 136 34 Q126 40 118 44 Q96 60 64 62 Q30 64 10 50Z" fill="url(#g${id})" stroke="#3c4d60" stroke-width="1.5"/>
      <path d="M58 42 Q66 20 80 40 Q70 42 58 42Z" fill="#6b8094" stroke="#3c4d60" stroke-width="1.2"/>
      <path d="M120 30 Q134 30 136 34 Q128 38 118 44Z" fill="#7d92a6" stroke="#3c4d60" stroke-width="1"/>
      <circle cx="116" cy="34" r="2.6" fill="#10202e"/>
      <path d="M120 38 Q130 37 135 35" stroke="#2c3a4a" stroke-width="1" fill="none"/>
    </svg>`;

  const orca = (id) => `
    <svg viewBox="0 0 150 80" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#2b2f36"/><stop offset="1" stop-color="#0c0f13"/></linearGradient></defs>
      <path d="M8 48 Q28 38 58 40 Q92 42 126 30 Q140 26 144 34 Q132 40 122 44 Q96 60 60 62 Q28 64 8 48Z" fill="url(#g${id})" stroke="#000" stroke-width="1.4"/>
      <path d="M54 40 Q58 8 70 38 Q62 42 54 40Z" fill="#1a1d22" stroke="#000" stroke-width="1.2"/>
      <path d="M112 34 Q120 30 122 38 Q116 40 112 34Z" fill="#fff"/>
      <path d="M40 58 Q70 66 100 56 Q80 62 50 60Z" fill="#eef2f5"/>
      <circle cx="118" cy="35" r="2.4" fill="#000"/>
    </svg>`;

  const shark = (id) => `
    <svg viewBox="0 0 150 70" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#8b97a3"/><stop offset="1" stop-color="#515c66"/></linearGradient></defs>
      <path d="M6 35 Q30 18 70 24 Q110 30 138 35 Q110 40 70 46 Q30 52 6 35Z" fill="url(#g${id})" stroke="#39424b" stroke-width="1.4"/>
      <path d="M138 35 Q150 33 150 35 Q150 37 138 35Z" fill="#6b7681"/>
      <path d="M70 24 Q82 4 96 26 Q84 28 70 24Z" fill="#6b7681" stroke="#39424b" stroke-width="1"/>
      <path d="M84 44 Q96 60 108 50 Q96 48 84 44Z" fill="#6b7681" stroke="#39424b" stroke-width="1"/>
      <path d="M120 30 L122 40 M126 29 L128 41 M132 29 L134 41" stroke="#39424b" stroke-width="1.2" fill="none"/>
      <path d="M6 35 Q-6 22 0 35 Q-6 48 6 35Z" fill="url(#g${id})" stroke="#39424b" stroke-width="1.4"/>
      <circle cx="134" cy="33" r="2.4" fill="#0c1116"/>
    </svg>`;

  const jellyfish = (id) => `
    <svg viewBox="0 0 80 120" xmlns="http://www.w3.org/2000/svg">
      <defs><radialGradient id="g${id}" cx="50%" cy="35%" r="65%">
        <stop offset="0" stop-color="#ffd0f0"/><stop offset="60%" stop-color="#e07ad0"/><stop offset="100%" stop-color="#9b3fb0"/></radialGradient></defs>
      <path d="M10 44 Q8 10 40 8 Q72 10 70 44 Q60 52 50 46 Q40 54 30 46 Q20 52 10 44Z" fill="url(#g${id})" opacity=".92" stroke="#7a2f9a" stroke-width="1"/>
      <path d="M40 8 Q72 10 70 44 L40 42Z" fill="#fff" opacity=".15"/>
      <g stroke="url(#g${id})" stroke-width="3" fill="none" stroke-linecap="round" opacity=".8">
        <path d="M18 50 q-4 24 2 48"/><path d="M30 52 q-2 26 3 50"/><path d="M40 53 q0 26 0 52"/>
        <path d="M50 52 q2 26 -3 50"/><path d="M62 50 q4 24 -2 48"/>
      </g>
      <circle cx="34" cy="30" r="3" fill="#fff" opacity=".5"/><circle cx="48" cy="34" r="2.5" fill="#fff" opacity=".4"/>
    </svg>`;

  const seahorse = (id) => `
    <svg viewBox="0 0 70 110" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#f6c453"/><stop offset="1" stop-color="#d98e2b"/></linearGradient></defs>
      <path d="M40 8 q14 2 12 16 q-2 10 -10 12 q6 5 4 14 q-2 12 -12 18 q-9 6 -14 -2 q-3 -8 5 -11 q5 -2 6 3 q4 -3 4 -9 q0 -6 -6 -9 q-8 -3 -6 -15 q2 -13 15 -16 Z" fill="url(#g${id})" stroke="#9c6516" stroke-width="1.4"/>
      <path d="M52 14 q10 0 12 6" stroke="#d98e2b" stroke-width="3" fill="none" stroke-linecap="round"/>
      <circle cx="48" cy="18" r="2" fill="#3a2208"/>
      <path d="M30 36 q-8 6 -10 16 q8 -2 11 -8 Z" fill="#f0b53e" stroke="#9c6516" stroke-width="1"/>
      <path d="M30 70 q-8 8 -2 16 q5 6 11 1" stroke="#d98e2b" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      <path d="M36 8 l-3 -6 l4 3 l2 -5 l3 5 l4 -3 l-3 6Z" fill="#f0b53e" stroke="#9c6516" stroke-width="1"/>
    </svg>`;

  const turtle = (id) => `
    <svg viewBox="0 0 120 84" xmlns="http://www.w3.org/2000/svg">
      <defs><radialGradient id="g${id}" cx="45%" cy="40%" r="60%">
        <stop offset="0" stop-color="#6fd0a8"/><stop offset="1" stop-color="#2f8f6b"/></radialGradient></defs>
      <ellipse cx="56" cy="44" rx="34" ry="22" fill="url(#g${id})" stroke="#1c5e45" stroke-width="1.5"/>
      <path d="M56 26 L70 38 L56 50 L42 38 Z" fill="#bfe9d2" opacity=".7" stroke="#1c5e45" stroke-width="1"/>
      <path d="M30 40 q-6 -8 -10 -4 q5 5 8 9 Z" fill="url(#g${id})" stroke="#1c5e45" stroke-width="1.2"/>
      <path d="M30 52 q-7 8 -11 3 q4 -5 7 -8 Z" fill="url(#g${id})" stroke="#1c5e45" stroke-width="1.2"/>
      <path d="M82 56 q7 7 11 4 q-4 -5 -7 -8 Z" fill="url(#g${id})" stroke="#1c5e45" stroke-width="1.2"/>
      <circle cx="92" cy="38" r="9" fill="url(#g${id})" stroke="#1c5e45" stroke-width="1.2"/>
      <circle cx="95" cy="36" r="1.6" fill="#0c2c20"/>
    </svg>`;

  const coral = (id) => `
    <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="g${id}" x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" stop-color="#ff7a9c"/><stop offset="1" stop-color="#ffb38a"/></linearGradient></defs>
      <g fill="url(#g${id})" stroke="#c84d6e" stroke-width="1.2">
        <path d="M50 96 Q48 70 50 52 Q50 40 40 28 Q36 20 44 14 Q48 22 50 30 Q52 22 58 14 Q66 22 60 32 Q56 44 54 54 Q56 72 54 96Z"/>
        <path d="M50 70 Q34 64 26 50 Q22 42 30 36 Q34 44 38 52 Q44 60 50 64Z"/>
        <path d="M52 76 Q68 70 76 56 Q80 48 72 42 Q68 50 64 58 Q58 66 52 70Z"/>
      </g>
      <g fill="#fff" opacity=".5"><circle cx="44" cy="16" r="2"/><circle cx="58" cy="16" r="2"/><circle cx="30" cy="38" r="1.6"/><circle cx="72" cy="44" r="1.6"/></g>
    </svg>`;

  const MAP = {
    whale, clownfish, butterflyfish, school, dolphin, orca, shark,
    jellyfish, seahorse, turtle, coral,
  };
  const LIST = Object.keys(MAP);

  function svg(species, opts) {
    const fn = MAP[species] || clownfish;
    const id = (opts && opts.uid) || nextUid();
    return fn(id);
  }

  /* 给 svg 注入显式 width/height(来自 viewBox), 保证作为 Image/drawImage 时
     具备固有尺寸(否则部分浏览器 naturalWidth=0, 画到 Canvas 上不可见) */
  function sizedSvg(species, opts) {
    const raw = svg(species, opts);
    const m = /viewBox="0 0 ([0-9.]+) ([0-9.]+)"/.exec(raw);
    if (!m) return raw;
    const w = m[1], h = m[2];
    return raw.replace(/<svg /, `<svg width="${w}" height="${h}" `);
  }

  function el(species, opts) {
    const d = document.createElement("div");
    d.className = "creature-el " + (opts && opts.cls || "");
    // 平面化风格: 直接使用矢量插画(可叠加 CSS 动画做摆尾/漂浮)
    d.innerHTML = svg(species, opts);
    if (opts && opts.style) Object.assign(d.style, opts.style);
    return d;
  }

  /* ---------- 供 Canvas / 3D 使用: 预加载矢量图为 Image ---------- */
  const imgCache = {};
  function preload(cb) {
    let pending = LIST.length, done = 0;
    const finish = () => { if (++done >= pending && cb) cb(); };
    LIST.forEach((sp) => {
      const img = new Image();
      img.onload = finish;
      img.onerror = finish;
      img.src = "data:image/svg+xml;utf8," + encodeURIComponent(sizedSvg(sp));
      imgCache[sp] = img;
    });
  }
  /* 画到 canvas: 矢量生物(透明背景)作 3D billboard, 面向相机 */
  function drawTo(ctx, species, x, y, w, h, flip) {
    const img = imgCache[species];
    if (!img || !img.complete || !img.naturalWidth) return false;
    ctx.save();
    if (flip) { ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0, w, h); }
    else ctx.drawImage(img, x, y, w, h);
    ctx.restore();
    return true;
  }
  function has(species) { return !!(imgCache[species] && imgCache[species].complete); }

  window.Creatures = { svg, el, preload, drawTo, has, url, envUrl, IMG, ENV, MAP, LIST };
})();
