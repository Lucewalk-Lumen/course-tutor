/* ============================================================
   数字教材 · 海洋背景引擎
   Canvas 粒子场: 知识光点 + 上浮气泡 + 缓流水母光晕
   支持外部扰动源 (预留接口, 当前无默认扰动源) 驱离/吸引粒子
   ============================================================ */
(function () {
  "use strict";

  const TAU = Math.PI * 2;

  /* ---------- 主题取色（读 js/theme.js 导出的 window.SEA；缺省回退保旧值） ---------- */
  const HUE_FALLBACK = 185;   // 原 青-蓝 粒子色相
  function hexToRgbLocal(hex) {
    let h = String(hex || "").replace("#", "");
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    const n = parseInt(h, 16);
    if (isNaN(n) || h.length !== 6) return null;
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function hueOf(hex) {
    const rgb = hexToRgbLocal(hex);
    if (!rgb) return HUE_FALLBACK;
    const r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (d === 0) return HUE_FALLBACK;
    let h = 0;
    if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return h * 60;
  }
  function seaHue() {
    const S = window.SEA;
    return (S && S.cyan) ? hueOf(S.cyan) : HUE_FALLBACK;
  }
  function seaRgba(a) {
    const S = window.SEA;
    const rgb = hexToRgbLocal((S && S.cyan) || "");
    if (!rgb) return `rgba(150, 220, 245, ${a})`;   // 回退：原气泡色
    return `rgba(${rgb.r},${rgb.g},${rgb.b},${a})`;
  }

  class OceanEngine {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.particles = [];
      this.bubbles = [];
      this.plankton = [];
      this.mouse = { x: -9999, y: -9999, active: false };
      this.disturbers = [];        // 外部扰动区域 [{x,y,r,power}]（原运动识别模块已移除，置空保留引擎接口）
      this.quality = 1;            // 性能自适应
      this.running = true;
      this.paused = false;         // 阅读视图 / 3D 视图下停帧（省电、减少干扰）
      this.reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      this._hue = seaHue();          // 粒子基色相：随 window.SEA（换肤事件刷新）
      document.addEventListener("kb-skin-change", () => { this._hue = seaHue(); this.seed(); });
      this._resize = this.resize.bind(this);
      this._tick = this.tick.bind(this);
      window.addEventListener("resize", this._resize);
      window.addEventListener("mousemove", (e) => {
        this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.active = true;
      }, { passive: true });
      window.addEventListener("mouseout", () => { this.mouse.active = false; });
      document.addEventListener("visibilitychange", () => {
        this.running = !document.hidden;
        if (this.running) { this.last = performance.now(); requestAnimationFrame(this._tick); }
      });
      this.resize();
      this.seed();
      this.last = performance.now();
      if (this.reduceMotion) {
        // 减少动态效果：只画一帧静止画面，不再持续动画
        this.tick(this.last);
        this.running = false;
      } else {
        requestAnimationFrame(this._tick);
      }
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = window.innerWidth;
      this.h = window.innerHeight;
      this.canvas.width = this.w * dpr;
      this.canvas.height = this.h * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.seed();
    }

    seed() {
      const area = this.w * this.h;
      const nP = Math.round((area / 22000) * this.quality);   // 知识光点
      const nB = Math.round((area / 90000) * this.quality);   // 气泡
      const nJ = Math.max(3, Math.round(area / 420000));      // 光晕
      this.particles = Array.from({ length: nP }, () => this.mkParticle(true));
      this.bubbles = Array.from({ length: nB }, () => this.mkBubble(true));
      this.plankton = Array.from({ length: nJ }, () => this.mkJelly());
    }

    mkParticle(anyY) {
      return {
        x: Math.random() * this.w,
        y: anyY ? Math.random() * this.h : this.h + 10,
        r: 0.6 + Math.random() * 1.9,
        vy: 0.08 + Math.random() * 0.3,
        vx: (Math.random() - 0.5) * 0.12,
        tw: Math.random() * TAU,            // 闪烁相位
        tws: 0.008 + Math.random() * 0.02,  // 闪烁速度
        hue: this._hue + Math.random() * 40,      // 青-蓝（取自主题源，缺省 185 起）
        ox: 0, oy: 0,                       // 扰动位移
      };
    }

    mkBubble(anyY) {
      return {
        x: Math.random() * this.w,
        y: anyY ? Math.random() * this.h : this.h + 20,
        r: 1.5 + Math.random() * 4.5,
        vy: 0.25 + Math.random() * 0.65,
        sway: Math.random() * TAU,
        sws: 0.01 + Math.random() * 0.02,
        amp: 8 + Math.random() * 22,
      };
    }

    mkJelly() {
      return {
        x: Math.random() * this.w,
        y: Math.random() * this.h,
        r: 90 + Math.random() * 190,
        vx: (Math.random() - 0.5) * 0.08,
        vy: (Math.random() - 0.5) * 0.05,
        hue: this._hue + 5 + Math.random() * 60,
        a: 0.028 + Math.random() * 0.03,
        ph: Math.random() * TAU,
      };
    }

    /** 外部运动区域扰动接口（原运动识别模块已移除，默认空列表，引擎保留） */
    setDisturbers(list) { this.disturbers = list || []; }

    tick(now) {
      if (!this.running) return;
      const dt = Math.min(50, now - this.last) / 16.7;
      this.last = now;
      const { ctx, w, h } = this;
      ctx.clearRect(0, 0, w, h);
      const frame = this.paused ? 0 : dt;   // 暂停时 frame=0：画面静止但仍可重绘

      // 光晕层
      for (const j of this.plankton) {
        j.ph += 0.004 * frame;
        j.x += j.vx * frame; j.y += j.vy * frame;
        if (j.x < -j.r) j.x = w + j.r; if (j.x > w + j.r) j.x = -j.r;
        if (j.y < -j.r) j.y = h + j.r; if (j.y > h + j.r) j.y = -j.r;
        const a = j.a * (0.75 + 0.25 * Math.sin(j.ph));
        const g = ctx.createRadialGradient(j.x, j.y, 0, j.x, j.y, j.r);
        g.addColorStop(0, `hsla(${j.hue}, 80%, 62%, ${a})`);
        g.addColorStop(1, "transparent");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(j.x, j.y, j.r, 0, TAU); ctx.fill();
      }

      // 知识光点
      const m = this.mouse;
      for (const p of this.particles) {
        p.tw += p.tws * frame;
        p.y -= p.vy * frame;
        p.x += p.vx * frame + Math.sin(p.tw * 0.6) * 0.12;

        // 鼠标轻扰
        if (m.active) {
          const dx = p.x - m.x, dy = p.y - m.y, d2 = dx * dx + dy * dy;
          if (d2 < 120 * 120) {
            const d = Math.sqrt(d2) || 1, f = (120 - d) / 120 * 0.9;
            p.ox += (dx / d) * f * frame; p.oy += (dy / d) * f * frame;
          }
        }
        // 外部运动区域扰动（驱开粒子）
        for (const db of this.disturbers) {
          const dx = p.x - db.x, dy = p.y - db.y, d2 = dx * dx + dy * dy, R = db.r;
          if (d2 < R * R) {
            const d = Math.sqrt(d2) || 1, f = (R - d) / R * (db.power || 1.6);
            p.ox += (dx / d) * f * frame; p.oy += (dy / d) * f * frame;
          }
        }
        p.ox *= 0.92; p.oy *= 0.92;

        if (p.y < -12) Object.assign(p, this.mkParticle(false));
        if (p.x < -12) p.x = w + 10; if (p.x > w + 12) p.x = -10;

        const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(p.tw));
        ctx.fillStyle = `hsla(${p.hue}, 90%, 72%, ${a})`;
        ctx.beginPath();
        ctx.arc(p.x + p.ox, p.y + p.oy, p.r, 0, TAU);
        ctx.fill();
      }

      // 气泡
      for (const b of this.bubbles) {
        b.sway += b.sws * frame;
        b.y -= b.vy * frame;
        const x = b.x + Math.sin(b.sway) * b.amp * 0.3;
        if (b.y < -24) Object.assign(b, this.mkBubble(false));
        ctx.strokeStyle = seaRgba(0.28);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(x, b.y, b.r, 0, TAU); ctx.stroke();
        ctx.fillStyle = seaRgba(0.35);
        ctx.beginPath(); ctx.arc(x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.22, 0, TAU); ctx.fill();
      }

      requestAnimationFrame(this._tick);
    }
  }

  window.OceanEngine = OceanEngine;
})();
