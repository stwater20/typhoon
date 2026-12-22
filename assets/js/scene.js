/* 首頁風雨場景：椰子樹、曬衣繩、機車、雨和積水，依目前設定的風雨即時變化。
 * 只是示意動畫，不是氣象資料。對外介面：window.StormScene.set({ wind, gust, rain }) */
(function () {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const $ = (id) => document.getElementById(id);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const target = { wind: 6, gust: 9, rain: 0 };
  const now = { wind: 6, gust: 9, rain: 0 }; // 往 target 平滑靠近，拉滑桿時才不會跳動

  // ---------- 椰子樹 ----------
  const PALMS = [{ x: 330, h: 176, w: 11 }, { x: 420, h: 124, w: 9 }, { x: 512, h: 152, w: 10 }];
  const FRONDS = [-172, -146, -112, -78, -40, -8, 18];
  const palms = PALMS.map((p) => {
    const g = document.createElementNS(NS, 'g');
    const trunk = document.createElementNS(NS, 'path');
    trunk.setAttribute('class', 'sc-trunk');
    trunk.setAttribute('stroke-width', p.w);
    g.appendChild(trunk);
    const fronds = FRONDS.map(() => {
      const f = document.createElementNS(NS, 'path');
      f.setAttribute('class', 'sc-frond');
      g.appendChild(f);
      return f;
    });
    $('scPalms').appendChild(g);
    return { ...p, trunk, fronds };
  });

  function drawPalm(p, lean, flutter) {
    const baseY = 448;
    const tipX = p.x + Math.sin(lean) * p.h;
    const tipY = baseY - Math.cos(lean) * p.h;
    p.trunk.setAttribute('d', `M${p.x} ${baseY}Q${p.x} ${baseY - p.h * 0.6} ${tipX} ${tipY}`);
    const blow = clamp(lean / 0.95, 0, 1);
    p.fronds.forEach((f, i) => {
      // 風越大，葉子越往下風處（右邊）集中
      const deg = FRONDS[i] * (1 - blow * 0.82) + blow * 6 + flutter * (i % 2 ? 1 : -1);
      const a = (deg * Math.PI) / 180;
      const len = p.h * 0.36;
      const ex = tipX + Math.cos(a) * len;
      const ey = tipY + Math.sin(a) * len + len * 0.42 * (1 - blow * 0.75);
      const cx = tipX + Math.cos(a) * len * 0.62;
      const cy = tipY + Math.sin(a) * len * 0.62 - len * 0.2;
      f.setAttribute('d', `M${tipX} ${tipY}Q${cx} ${cy} ${ex} ${ey}Q${cx} ${cy + len * 0.24} ${tipX} ${tipY}z`);
    });
  }

  // ---------- 雨 ----------
  const canvas = $('rain');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0;
  let drops = [];
  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drops = Array.from({ length: Math.round(W / 3.2) }, () => ({ x: Math.random(), y: Math.random(), s: 0.7 + Math.random() * 0.6 }));
  }
  function drawRain(dt) {
    ctx.clearRect(0, 0, W, H);
    const amount = clamp(now.rain / 500, 0, 1);
    const n = Math.round(drops.length * amount);
    if (!n) return;
    const slant = clamp((now.wind - 3) / 9, 0, 1) * 1.5;
    ctx.strokeStyle = getComputedStyle(canvas).color;
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const d = drops[i];
      d.y += dt * d.s * 1.5;
      d.x += (dt * d.s * 1.5 * slant * H) / W;
      if (d.y > 1.05) { d.y = -0.05; d.x = Math.random() * 1.3 - 0.3; }
      if (d.x > 1.05) d.x -= 1.15;
      const x = d.x * W, y = d.y * H, len = 13 * d.s;
      ctx.moveTo(x, y);
      ctx.lineTo(x + slant * len, y + len);
    }
    ctx.stroke();
  }

  // ---------- 每一格 ----------
  const clouds = Array.from($('scClouds').children).map((el, i) => ({ el, x: 0, base: [60, 520, 900][i] }));
  const clothes = Array.from($('scClothes').children).map((g) => g.firstElementChild);

  function draw(t, dt) {
    const w = clamp((now.wind - 3) / 9, 0, 1);
    const g = clamp((now.gust - 5) / 11, 0, 1);
    // 陣風：偶爾來一下比平均風更大的力道
    const puff = Math.max(0, Math.sin(t * 1.3) * Math.sin(t * 0.47 + 1)) * g;

    palms.forEach((p, i) => {
      const sway = Math.sin(t * (1.1 + w * 3) + i * 1.7) * (0.02 + w * 0.05);
      drawPalm(p, w * 0.72 + puff * 0.26 + sway, Math.sin(t * 9 + i) * (1 + w * 5));
    });
    clothes.forEach((el, i) => {
      const deg = -(w * 66 + puff * 26 + Math.sin(t * (2 + w * 9) + i) * (2 + w * 9));
      el.setAttribute('transform', `rotate(${clamp(deg, -100, 6)})`);
    });
    // 陣風 12 級以上，路邊的機車就倒了
    const fall = clamp((now.gust - 11) / 1, 0, 1);
    $('scScooter').setAttribute('transform', `rotate(${fall * 84} 34 -4)`);

    const storm = clamp(Math.max(w, now.rain / 500), 0, 1);
    clouds.forEach((c, i) => {
      c.x += dt * (4 + w * 90) * (1 + i * 0.2);
      if (c.base + c.x > 1260) c.x = -c.base - 240;
      c.el.setAttribute('transform', `translate(${c.x} 0)`);
    });
    $('scSun').style.opacity = String(clamp(1 - storm * 1.5, 0, 1));
    // 雨量超過 200mm 開始積水
    const flood = clamp((now.rain - 200) / 600, 0, 1);
    $('scWater').setAttribute('transform', `translate(0 ${500 - flood * 74 + Math.sin(t * 1.6) * 1.5})`);
    document.querySelector('.hero').style.setProperty('--storm', storm.toFixed(3));
    drawRain(dt);
  }

  let last = 0, visible = true, raf = 0;
  function frame(ms) {
    const dt = Math.min(0.05, (ms - last) / 1000 || 0);
    last = ms;
    ['wind', 'gust', 'rain'].forEach((k) => { now[k] += (target[k] - now[k]) * Math.min(1, dt * 5); });
    draw(ms / 1000, dt);
    raf = visible && !document.hidden && !reduce.matches ? requestAnimationFrame(frame) : 0;
  }
  function start() {
    if (raf) return;
    if (reduce.matches) { Object.assign(now, target); draw(0, 0); return; } // 減少動態效果：只畫一張靜態畫面
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  window.StormScene = { set(v) { Object.assign(target, v); start(); } };

  window.addEventListener('resize', () => { resize(); start(); });
  document.addEventListener('visibilitychange', start);
  reduce.addEventListener('change', start);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((e) => { visible = e[0].isIntersecting; if (visible) start(); }).observe($('scene'));
  }
  resize();
  start();
})();
