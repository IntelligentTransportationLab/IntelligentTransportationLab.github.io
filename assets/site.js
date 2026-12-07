/* 空地协同交通管控与智能驾驶课题组 · 全站脚本
   导航 / 滚动显现 / 首页主视觉 / 本页章节 / 成员页索引
   全部是渐进增强：禁用脚本不影响阅读、跳转与菜单。 */
(() => {
  'use strict';

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));
  const easeOut = t => 1 - Math.pow(1 - t, 3);

  /* ---------- 导航：滚动状态、阅读进度、窄屏菜单 ---------- */
  function initHeader() {
    const header = $('.lab-header');
    if (!header) return;

    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY || 0;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        header.classList.toggle('is-scrolled', y > 8);
        header.style.setProperty('--site-progress', max > 0 ? Math.min(1, y / max).toFixed(4) : '0');
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);

    const toggle = $('.lab-menu-toggle', header);
    const nav = $('nav', header);
    if (!toggle || !nav) return;

    const mobile = window.matchMedia('(max-width: 1100px)');
    const setMenu = open => {
      header.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.textContent = open ? '收起' : '菜单';
    };

    $$('.lab-links li', nav).forEach((item, index) => item.style.setProperty('--i', index));
    header.classList.add('has-menu');
    toggle.addEventListener('click', () => setMenu(!header.classList.contains('is-open')));
    nav.addEventListener('click', event => {
      if (event.target.closest('a') && mobile.matches) setMenu(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && header.classList.contains('is-open')) {
        setMenu(false);
        toggle.focus();
      }
    });
    document.addEventListener('click', event => {
      if (!header.contains(event.target)) setMenu(false);
    });
    mobile.addEventListener('change', () => setMenu(false));
  }

  /* ---------- 滚动显现：带 .fade-up 的元素进入视口时上浮 ---------------------- */
  function initReveal() {
    const items = $$('.fade-up');
    if (!items.length) return;

    const show = element => element.classList.add('is-visible');
    if (reducedMotion.matches || !('IntersectionObserver' in window)) return;

    const observer = new IntersectionObserver(entries => {
      // 同一批进入视口的元素（例如同一行头像）按位置依次出现
      const batch = entries.filter(entry => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
      batch.forEach((entry, index) => {
        entry.target.style.setProperty('--reveal-delay', `${Math.min(index, 7) * 60}ms`);
        show(entry.target);
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: .06 });

    const limit = window.innerHeight * .96;
    items.forEach(element => {
      // 首屏内已经可见的元素直接显示，避免先隐藏再出现的闪烁
      if (element.getBoundingClientRect().top < limit) show(element);
      else observer.observe(element);
    });
    document.documentElement.classList.add('reveal');
  }

  /* ---------- 首页主视觉：空地协同示意 ----------------------------------------
     地面：汇聚的车流；低空：沿航线飞行的无人机；
     空地之间：无人机向下方车流发出的感知脉冲。全部为程序绘制，不加载图片。 */
  function initHeroScene() {
    const hero = $('.home-hero');
    if (!hero) return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const base = document.createElement('canvas');
    const baseCtx = base.getContext('2d');
    canvas.className = 'hero-scene';
    canvas.setAttribute('aria-hidden', 'true');
    hero.prepend(canvas);

    const palettes = {
      night: {
        background: '#0c0c15', ground: '#07070d', overpass: '#0a0a12',
        line: '243,241,249', roadEdge: '226,222,240', haze: '124,108,180',
        accent: '189,166,242', vehicle: '240,238,250', highlight: '222,211,255', core: '255,255,255'
      },
      day: {
        background: '#fcfaff', ground: '#eee6fa', overpass: '#f4edfc',
        line: '99,75,135', roadEdge: '89,60,132', haze: '176,141,225',
        accent: '117,69,181', vehicle: '105,86,139', highlight: '98,46,160', core: '63,44,99'
      }
    };
    const getPalette = () => palettes[document.documentElement.dataset.theme] || palettes.night;
    const tint = (rgb, alpha) => `rgba(${rgb},${alpha})`;
    let palette = getPalette();

    const TAU = Math.PI * 2;
    const lerp = (a, b, t) => a + (b - a) * t;
    const clamp = t => Math.min(1, Math.max(0, t));
    const rand = (a, b) => a + Math.random() * (b - a);

    const scene = { w: 0, h: 0, s: 1, vp: { x: 0, y: 0 }, horizon: 0, contours: [], roads: [], corridors: [], vehicles: [], drones: [], scans: [] };
    let running = false;
    let paused = false;
    let inView = true;
    let rafId = 0;
    let lastTime = 0;
    let fade = .1;
    const drift = { x: 0, y: 0, tx: 0, ty: 0 };

    // 三次贝塞尔曲线 → 等弧长采样的折线，带切线
    function curve(points, count) {
      const raw = [];
      for (let i = 0; i <= 240; i++) {
        const t = i / 240;
        const mt = 1 - t;
        const a = mt * mt * mt;
        const b = 3 * mt * mt * t;
        const c = 3 * mt * t * t;
        const d = t * t * t;
        raw.push({
          x: a * points[0].x + b * points[1].x + c * points[2].x + d * points[3].x,
          y: a * points[0].y + b * points[1].y + c * points[2].y + d * points[3].y
        });
      }
      const lengths = [0];
      for (let i = 1; i < raw.length; i++) lengths.push(lengths[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
      const total = lengths[lengths.length - 1];
      const pts = [];
      let j = 0;
      for (let i = 0; i < count; i++) {
        const target = total * i / (count - 1);
        while (j < lengths.length - 2 && lengths[j + 1] < target) j++;
        const f = (target - lengths[j]) / ((lengths[j + 1] - lengths[j]) || 1);
        pts.push({ x: lerp(raw[j].x, raw[j + 1].x, f), y: lerp(raw[j].y, raw[j + 1].y, f) });
      }
      pts.forEach((p, i) => {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        p.tx = (b.x - a.x) / len;
        p.ty = (b.y - a.y) / len;
      });
      return { pts, total };
    }

    // 路径上比例 u 处的坐标；lane 为相对路宽的横向偏移
    function pointAt(path, u, lane = 0) {
      const f = clamp(u) * (path.pts.length - 1);
      const i = Math.min(path.pts.length - 2, Math.floor(f));
      const k = f - i;
      const a = path.pts[i];
      const t = i / (path.pts.length - 1);
      const offset = lane * (path.half ? path.half(t) : 0);
      return { x: lerp(a.x, path.pts[i + 1].x, k) - a.ty * offset, y: lerp(a.y, path.pts[i + 1].y, k) + a.tx * offset, tx: a.tx, ty: a.ty, t };
    }

    function spawn(index, anywhere) {
      const lane = Math.random() < .5 ? -.5 : .5;
      // 一侧驶向远处，另一侧驶向画面近处
      const dir = lane > 0 ? 1 : -1;
      return { index, lane, dir, u: anywhere ? Math.random() : (dir > 0 ? 0 : 1), speed: rand(36, 74), accent: Math.random() < .22 };
    }

    function build() {
      const rect = hero.getBoundingClientRect();
      // 画布比主视觉四周各大 12px，指针视差移动时不会露出边缘
      const w = Math.max(1, Math.round(rect.width) + 24);
      const h = Math.max(1, Math.round(rect.height) + 24);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const narrow = rect.width < 820;
      const P = list => list.map(([x, y]) => ({ x: x * w, y: y * h }));

      scene.w = w;
      scene.h = h;
      scene.s = Math.max(.6, Math.min(1.25, Math.min(w, h) / 900));
      // 窄屏时文字在上、场景在下，消失点随之下移
      scene.vp = narrow ? { x: .68 * w, y: .6 * h } : { x: .7 * w, y: .42 * h };
      scene.horizon = scene.vp.y;

      for (const layer of [canvas, base]) {
        layer.width = Math.round(w * dpr);
        layer.height = Math.round(h * dpr);
        layer.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      // 道路与航线的控制点以画面宽高的比例给出
      const roads = narrow
        ? [[[.52, 1.14], [.58, .92], [.66, .74], [.685, .615]], [[-.12, 1.12], [.18, .94], [.50, .76], [.675, .62]], [[1.28, 1.12], [1.02, .92], [.82, .74], [.69, .62]], [[-.12, .80], [.30, .76], [.70, .86], [1.14, .74]]]
        : [[[.60, 1.12], [.63, .92], [.69, .64], [.705, .435]], [[.20, 1.16], [.34, .96], [.58, .66], [.692, .44]], [[1.18, 1.10], [1.04, .88], [.86, .62], [.72, .44]], [[-.08, 1.0], [.28, .84], [.66, .93], [1.12, .70]]];
      const corridors = narrow
        ? [[[.06, .66], [.38, .62], [.74, .63], [1.12, .70]], [[.26, .77], [.58, .73], [.90, .76], [1.14, .85]]]
        : [[[.40, .15], [.60, .03], [.86, .08], [1.12, .27]], [[.50, .34], [.68, .21], [.92, .21], [1.16, .42]], [[.58, .05], [.74, .15], [.86, .30], [.99, .52]]];

      scene.roads = roads.map((def, index) => {
        const path = curve(P(def), 150);
        const overpass = index === roads.length - 1;
        const near = overpass ? 9 : 14;
        const far = overpass ? 9 : 2.4;
        path.half = t => lerp(near, far, Math.pow(t, .85)) * scene.s;
        path.overpass = overpass;
        return path;
      });
      scene.corridors = corridors.map(def => curve(P(def), 120));

      // 山地等高线：以几个山头为中心的一圈圈闭合曲线
      scene.contours = [];
      [[.10, 1.3, .30, .4], [.56, 1.55, .36, 2.1], [1.08, 1.25, .34, 4.0]].forEach(([px, py, radius, phase]) => {
        for (let k = 1; k <= 9; k++) {
          const ring = [];
          const R = radius * Math.min(w, h) * Math.pow(k, 1.08);
          for (let i = 0; i <= 110; i++) {
            const angle = i / 110 * TAU;
            const r = R * (1 + .11 * Math.sin(3 * angle + phase) + .06 * Math.sin(5 * angle + phase * 1.7) + .04 * Math.cos(2 * angle - phase));
            ring.push({ x: px * w + Math.cos(angle) * r, y: py * h + Math.sin(angle) * r });
          }
          scene.contours.push(ring);
        }
      });

      if (!scene.vehicles.length) {
        const counts = scene.roads.map((_, index) => Math.round([19, 19, 19, 15][index] * (narrow ? .55 : 1)));
        counts.forEach((count, index) => {
          for (let i = 0; i < count; i++) scene.vehicles.push(spawn(index, true));
        });
        const drones = narrow ? 3 : 5;
        for (let i = 0; i < drones; i++) {
          scene.drones.push({ corridor: i % scene.corridors.length, u: Math.random(), dir: Math.random() < .5 ? 1 : -1, speed: rand(.035, .06), timer: rand(.6, 3) });
        }
      }
      drawBase();
    }

    function polygon(context, a, b) {
      context.beginPath();
      a.forEach((p, i) => (i ? context.lineTo(p.x, p.y) : context.moveTo(p.x, p.y)));
      for (let i = b.length - 1; i >= 0; i--) context.lineTo(b[i].x, b[i].y);
      context.closePath();
    }

    function drawRoad(context, road) {
      const last = road.pts.length - 1;
      const offset = (p, i, extra) => {
        const o = road.half(i / last) + extra;
        return { x: p.x - p.ty * o, y: p.y + p.tx * o };
      };
      const edges = extra => {
        const a = road.pts.map((p, i) => offset(p, i, extra));
        const b = road.pts.map((p, i) => ({ x: p.x + p.ty * (road.half(i / last) + extra), y: p.y - p.tx * (road.half(i / last) + extra) }));
        return [a, b];
      };
      const [casingA, casingB] = edges(3.5 * scene.s);
      const [left, right] = edges(0);

      if (road.overpass) {
        // 高架桥：先用底色垫一圈，遮住它下方的道路
        polygon(context, casingA, casingB);
        context.fillStyle = palette.overpass;
        context.fill();
      }
      polygon(context, left, right);
      const surface = context.createLinearGradient(0, road.pts[0].y, 0, road.pts[last].y);
      surface.addColorStop(0, tint(palette.line, .09));
      surface.addColorStop(1, tint(palette.line, .035));
      context.fillStyle = surface;
      context.fill();

      // 边线：近处亮、远处淡
      for (const side of [left, right]) {
        for (let i = 0; i < last; i++) {
          const t = i / last;
          context.strokeStyle = tint(palette.roadEdge, (road.overpass ? .5 : .34) * (1 - t * .68));
          context.lineWidth = road.overpass ? 1.2 : lerp(1.4, .8, t);
          context.beginPath();
          context.moveTo(side[i].x, side[i].y);
          context.lineTo(side[i + 1].x, side[i + 1].y);
          context.stroke();
        }
      }
      // 中线
      context.setLineDash([6 * scene.s, 12 * scene.s]);
      context.strokeStyle = tint(palette.line, .16);
      context.lineWidth = 1;
      context.beginPath();
      road.pts.forEach((p, i) => (i ? context.lineTo(p.x, p.y) : context.moveTo(p.x, p.y)));
      context.stroke();
      context.setLineDash([]);
    }

    // 静态层：底色、网格、等高线、道路、航线，在尺寸或主题变化时重绘
    function drawBase() {
      const { w, h, s, vp, horizon } = scene;
      const background = baseCtx.createLinearGradient(0, 0, 0, h);
      background.addColorStop(0, palette.background);
      background.addColorStop(1, palette.ground);
      baseCtx.fillStyle = background;
      baseCtx.fillRect(0, 0, w, h);

      // 地平线处的城市微光
      const haze = baseCtx.createRadialGradient(vp.x, horizon, 0, vp.x, horizon, Math.max(w, h) * .6);
      haze.addColorStop(0, tint(palette.haze, .3));
      haze.addColorStop(.3, tint(palette.haze, .09));
      haze.addColorStop(1, tint(palette.haze, 0));
      baseCtx.fillStyle = haze;
      baseCtx.fillRect(0, 0, w, h);

      // 透视地面网格
      baseCtx.lineWidth = 1;
      baseCtx.strokeStyle = tint(palette.line, .05);
      baseCtx.beginPath();
      for (let x = -.3 * w; x <= 1.3 * w; x += .1 * w) {
        baseCtx.moveTo(lerp(vp.x, x, .06), lerp(vp.y, h, .06));
        baseCtx.lineTo(x, h);
      }
      for (let d = .1; d <= 1.0001; d += .1) {
        const y = horizon + (h - horizon) * Math.pow(d, 2.3);
        baseCtx.moveTo(0, y);
        baseCtx.lineTo(w, y);
      }
      baseCtx.stroke();

      // 等高线贴在地面平面上，纵向压扁
      baseCtx.strokeStyle = tint(palette.line, .06);
      scene.contours.forEach(ring => {
        baseCtx.beginPath();
        ring.forEach((p, i) => {
          const y = horizon + (p.y - horizon) * .62;
          if (i) baseCtx.lineTo(p.x, y);
          else baseCtx.moveTo(p.x, y);
        });
        baseCtx.closePath();
        baseCtx.stroke();
      });

      // 地平线
      const line = baseCtx.createLinearGradient(w * .3, 0, w, 0);
      line.addColorStop(0, tint(palette.line, 0));
      line.addColorStop(.6, tint(palette.line, .22));
      line.addColorStop(1, tint(palette.line, .05));
      baseCtx.strokeStyle = line;
      baseCtx.beginPath();
      baseCtx.moveTo(w * .3, horizon);
      baseCtx.lineTo(w, horizon);
      baseCtx.stroke();

      scene.roads.forEach(road => drawRoad(baseCtx, road));

      // 低空航线：细虚线加航路点
      scene.corridors.forEach(path => {
        baseCtx.setLineDash([2 * s, 7 * s]);
        baseCtx.strokeStyle = tint(palette.accent, .36);
        baseCtx.lineWidth = 1;
        baseCtx.beginPath();
        path.pts.forEach((p, i) => (i ? baseCtx.lineTo(p.x, p.y) : baseCtx.moveTo(p.x, p.y)));
        baseCtx.stroke();
        baseCtx.setLineDash([]);
        for (let k = 1; k < 6; k++) {
          const p = pointAt(path, k / 6);
          baseCtx.beginPath();
          baseCtx.arc(p.x, p.y, 6 * s, 0, TAU);
          baseCtx.strokeStyle = tint(palette.accent, .22);
          baseCtx.stroke();
          baseCtx.beginPath();
          baseCtx.arc(p.x, p.y, 2 * s, 0, TAU);
          baseCtx.fillStyle = tint(palette.accent, .75);
          baseCtx.fill();
        }
      });
    }

    function sense(drone) {
      // 无人机向下方最近的车流发出一次感知
      const from = pointAt(scene.corridors[drone.corridor], drone.u);
      let target = null;
      let best = Infinity;
      scene.roads.forEach(road => road.pts.forEach(p => {
        if (p.y < from.y + 24 * scene.s) return;
        const d = (p.x - from.x) ** 2 + (p.y - from.y) ** 2 * .6;
        if (d < best) {
          best = d;
          target = p;
        }
      }));
      if (target) scene.scans.push({ x1: from.x, y1: from.y, x2: target.x, y2: target.y, age: 0, life: 1.9 });
    }

    function step(dt) {
      scene.vehicles.forEach(v => {
        const road = scene.roads[v.index];
        // 近处快、远处慢
        v.u += v.dir * v.speed * (1 - .72 * v.u) * dt / road.total;
        if (v.u > 1) Object.assign(v, spawn(v.index, false));
        else if (v.u < 0) Object.assign(v, spawn(v.index, false));
      });
      scene.drones.forEach(d => {
        d.u += d.dir * d.speed * dt;
        if (d.u > 1.04) d.u = -.04;
        else if (d.u < -.04) d.u = 1.04;
        d.timer -= dt;
        if (d.timer <= 0) {
          if (scene.scans.length < 4) sense(d);
          d.timer = rand(2.2, 3.8);
        }
      });
      scene.scans = scene.scans.filter(scan => (scan.age += dt) < scan.life);
    }

    function render() {
      const { w, h, s } = scene;
      // 上一帧逐渐淡回底图，移动的光点因此留下光轨
      ctx.globalAlpha = fade;
      ctx.drawImage(base, 0, 0, w, h);
      ctx.globalAlpha = 1;
      ctx.lineCap = 'round';

      // 感知脉冲：先连线，再在地面扩散一圈
      scene.scans.forEach(scan => {
        const reach = easeOut(clamp(scan.age / .5));
        const alpha = 1 - clamp((scan.age - .9) / .8);
        ctx.setLineDash([3 * s, 5 * s]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = tint(palette.accent, .6 * alpha);
        ctx.beginPath();
        ctx.moveTo(scan.x1, scan.y1);
        ctx.lineTo(lerp(scan.x1, scan.x2, reach), lerp(scan.y1, scan.y2, reach));
        ctx.stroke();
        ctx.setLineDash([]);
        const q = clamp((scan.age - .35) / 1.25);
        if (q > 0 && q < 1) {
          const r = easeOut(q) * 34 * s;
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = tint(palette.accent, .7 * (1 - q));
          ctx.beginPath();
          ctx.ellipse(scan.x2, scan.y2, r, r * .36, 0, 0, TAU);
          ctx.stroke();
          ctx.strokeStyle = tint(palette.accent, .34 * (1 - q));
          ctx.beginPath();
          ctx.ellipse(scan.x2, scan.y2, r * .45, r * .16, 0, 0, TAU);
          ctx.stroke();
        }
      });

      // 车流：一段沿行进方向的光条
      scene.vehicles.forEach(v => {
        const p = pointAt(scene.roads[v.index], v.u, v.lane);
        const near = 1 - p.t;
        const length = lerp(5, 22, Math.pow(near, 1.6)) * s;
        const alpha = lerp(.4, 1, near);
        ctx.beginPath();
        ctx.moveTo(p.x - v.dir * p.tx * length, p.y - v.dir * p.ty * length);
        ctx.lineTo(p.x, p.y);
        ctx.lineWidth = lerp(1.1, 2.6, near);
        ctx.strokeStyle = tint(v.accent ? palette.accent : palette.vehicle, alpha);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, lerp(.7, 1.7, near), 0, TAU);
        ctx.fillStyle = tint(v.accent ? palette.highlight : palette.core, Math.min(1, alpha + .08));
        ctx.fill();
      });

      // 无人机：柔光、沿航向的菱形机身与亮核
      scene.drones.forEach(d => {
        const p = pointAt(scene.corridors[d.corridor], d.u);
        const u = clamp(d.u);
        const edge = Math.min(1, u / .08, (1 - u) / .08);
        const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 20 * s);
        halo.addColorStop(0, tint(palette.accent, .34 * edge));
        halo.addColorStop(1, tint(palette.accent, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 20 * s, 0, TAU);
        ctx.fill();
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.atan2(p.ty * d.dir, p.tx * d.dir) + Math.PI / 4);
        ctx.fillStyle = tint(palette.highlight, edge);
        ctx.fillRect(-3.2 * s, -3.2 * s, 6.4 * s, 6.4 * s);
        ctx.restore();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.5 * s, 0, TAU);
        ctx.fillStyle = tint(palette.core, edge);
        ctx.fill();
      });
    }

    function frame(now) {
      rafId = 0;
      const dt = lastTime ? Math.min(.05, (now - lastTime) / 1000) : 1 / 60;
      lastTime = now;
      fade = 1 - Math.pow(.935, dt * 60);
      step(dt);
      render();
      drift.x += (drift.tx - drift.x) * .06;
      drift.y += (drift.ty - drift.y) * .06;
      canvas.style.translate = `${drift.x.toFixed(2)}px ${drift.y.toFixed(2)}px`;
      if (running) rafId = requestAnimationFrame(frame);
    }

    function still() {
      // 停下时留下一幅完整的静帧
      fade = 1;
      render();
    }

    function sync() {
      const active = inView && !paused && !document.hidden && !reducedMotion.matches;
      if (active && !running) {
        running = true;
        lastTime = 0;
        rafId = requestAnimationFrame(frame);
      } else if (!active && running) {
        running = false;
        cancelAnimationFrame(rafId);
        rafId = 0;
        still();
      }
    }

    build();
    still();
    sync();

    document.addEventListener('site-theme-change', () => {
      palette = getPalette();
      drawBase();
      still();
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting;
        sync();
      }).observe(hero);
    }
    if ('ResizeObserver' in window) {
      let pending = 0;
      new ResizeObserver(() => {
        cancelAnimationFrame(pending);
        pending = requestAnimationFrame(() => {
          build();
          if (!running) still();
        });
      }).observe(hero);
    } else {
      window.addEventListener('resize', () => { build(); if (!running) still(); });
    }

    document.addEventListener('visibilitychange', sync);
    reducedMotion.addEventListener('change', sync);

    // 指针视差：只对有精确指针的设备生效
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      hero.addEventListener('pointermove', event => {
        const rect = hero.getBoundingClientRect();
        drift.tx = ((event.clientX - rect.left) / rect.width - .5) * -14;
        drift.ty = ((event.clientY - rect.top) / rect.height - .5) * -10;
      });
      hero.addEventListener('pointerleave', () => {
        drift.tx = 0;
        drift.ty = 0;
      });
    }

    // 动效开关：画面持续运动，按无障碍要求提供暂停
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'hero-motion';
    control.setAttribute('aria-pressed', 'false');
    control.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path class="hero-motion-pause" d="M5.5 3.5v9M10.5 3.5v9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path class="hero-motion-play" d="M5.5 3.4l7 4.6-7 4.6z" fill="currentColor"/></svg><span class="hero-motion-label">暂停动效</span>';
    control.hidden = reducedMotion.matches;
    control.addEventListener('click', () => {
      paused = !paused;
      control.setAttribute('aria-pressed', String(paused));
      $('.hero-motion-label', control).textContent = paused ? '播放动效' : '暂停动效';
      sync();
    });
    hero.append(control);
    reducedMotion.addEventListener('change', () => {
      control.hidden = reducedMotion.matches;
      paused = false;
      control.setAttribute('aria-pressed', 'false');
      $('.hero-motion-label', control).textContent = '暂停动效';
    });
  }

  /* ---------- 本页章节：首页左侧的序号导航，随滚动标出当前章节 ---------------- */
  function initSectionRail() {
    const hero = $('.home-hero');
    const sections = hero ? $$('main > section[id]') : [];
    if (sections.length < 2 || !('IntersectionObserver' in window)) return;

    const rail = document.createElement('nav');
    rail.className = 'section-rail';
    rail.setAttribute('aria-label', '本页章节');
    const links = sections.map((section, index) => {
      const labelId = section.getAttribute('aria-labelledby');
      const label = labelId ? document.getElementById(labelId) : null;
      const link = document.createElement('a');
      const number = document.createElement('span');
      const text = document.createElement('span');
      link.href = '#' + section.id;
      number.className = 'rail-index';
      number.lang = 'en';
      number.textContent = String(index + 1).padStart(2, '0');
      text.className = 'rail-label';
      text.textContent = label ? label.textContent : '';
      link.append(number, text);
      rail.append(link);
      return link;
    });
    document.body.append(rail);

    // 画面中线落在哪个章节，哪个序号就高亮；回到主视觉时取消高亮
    const mark = id => links.forEach(link => {
      if (id && link.hash === '#' + id) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
    const spy = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) mark(entry.target === hero ? null : entry.target.id);
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(section => spy.observe(section));
    spy.observe(hero);

    let ticking = false;
    const near = () => rail.classList.toggle('is-active', hero.getBoundingClientRect().bottom < window.innerHeight * .72);
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        near();
      });
    };
    near();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
  }

  /* ---------- 成员页：人数统计、分节高亮、头像聚光 ---------------------------- */
  function initPeople() {
    const main = $('.people-directory');
    if (!main) return;
    const count = scope => $$('.faculty-card, .roster-card', scope).length;

    // 人数都从名单实时统计，名单增减后不需要另外维护
    const stats = $('.directory-stats', main);
    if (stats) {
      stats.hidden = false;
      $$('[data-count]', stats).forEach(item => {
        const section = document.getElementById(item.dataset.count);
        const output = $('dd', item);
        const value = section ? count(section) : 0;
        if (reducedMotion.matches) {
          output.textContent = String(value);
          return;
        }
        const start = performance.now();
        const tick = now => {
          const t = Math.min(1, (now - start) / 900);
          output.textContent = String(Math.round(value * easeOut(t)));
          if (t < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    }

    const jump = $('.directory-jump', main);
    if (!jump) return;
    const links = $$('a', jump);
    links.forEach(link => {
      const section = document.getElementById(link.hash.slice(1));
      if (!section) return;
      const total = document.createElement('span');
      total.className = 'jump-count';
      total.lang = 'en';
      total.textContent = String(count(section));
      link.append(total);
    });
    $$('.cohort', main).forEach(cohort => {
      const total = $('.cohort-count', cohort);
      if (!total) return;
      total.hidden = false;
      total.textContent = `${$$('.roster-card', cohort).length} 人`;
    });

    if (!('IntersectionObserver' in window)) return;
    const hero = $('.directory-hero', main);
    // 画面上部落在哪个分组，哪个标签就高亮；回到首屏时取消高亮
    const mark = id => links.forEach(link => {
      const active = Boolean(id) && link.hash === '#' + id;
      if (active) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
      // 窄屏下分类导航横向滚动，把当前项滚到中间
      if (!active) return;
      if (jump.scrollWidth > jump.clientWidth) {
        jump.scrollTo({ left: link.offsetLeft - (jump.clientWidth - link.offsetWidth) / 2, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      }
    });
    const home = () => { if (!jump.querySelector('[aria-current]')) jump.scrollTo({ left: 0, behavior: 'auto' }); };
    const spy = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          mark(entry.target === hero ? null : entry.target.id);
          home();
        }
      });
    }, { rootMargin: '-25% 0px -65% 0px' });
    links.forEach(link => {
      const section = document.getElementById(link.hash.slice(1));
      if (section) spy.observe(section);
    });
    if (hero) spy.observe(hero);

    // 头像上的聚光随指针移动
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    document.addEventListener('pointermove', event => {
      const photo = event.target.closest('.roster-photo, .faculty-photo');
      if (!photo) return;
      const rect = photo.getBoundingClientRect();
      photo.style.setProperty('--mx', `${event.clientX - rect.left}px`);
      photo.style.setProperty('--my', `${event.clientY - rect.top}px`);
    }, { passive: true });
  }

  function init() {
    initHeader();
    initReveal();
    initHeroScene();
    initSectionRail();
    initPeople();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
