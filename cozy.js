'use strict';

/**
 * Cozy living-room backdrop for the drawing screen: wooden wall, a window with a
 * snowstorm outside, a fireplace with a flickering fire, tree and a rug.
 * Pixel art at 480x280, scaled over the viewport.
 */
(function () {
  const W = 480;
  const H = 280;
  let canvas = null;
  let ctx = null;
  let visible = false;
  let flakes = [];
  let sparkles = [];
  let t = 0;

  const C = {
    wall: '#8d5740',
    wall2: '#814b37',
    wallSeam: '#4a271c',
    beam: '#3f2018',
    floor: '#573322',
    floor2: '#634028',
    floorSeam: '#35190f',
    rug: '#8e2f2b',
    rug2: '#b44437',
    rugEdge: '#d9b06a',
    frame: '#2e1a12',
    night: '#1b2a4a',
    night2: '#233a63',
    moon: '#fff3cf',
    curtain: '#2a4a7a',
    curtain2: '#35598e',
    curtain3: '#1f3a63',
    brick: '#7a3b2a',
    brick2: '#8d4733',
    mortar: '#5c2b1f',
    mantel: '#5a2a1c',
    firebox: '#1a1013',
    stone: '#6a5a56',
    tree: '#1f4a32',
    tree2: '#2b6642',
    light: '#ffd166',
    light2: '#ff6f61',
    glow: 'rgba(255,150,60,0.10)',
  };

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function init(el) {
    canvas = el;
    ctx = canvas.getContext('2d');
    canvas.width = W;
    canvas.height = H;
    ctx.imageSmoothingEnabled = false;
    flakes = [];
    for (let i = 0; i < 70; i++) {
      flakes.push({ x: rnd(78, 212), y: rnd(32, 160), vy: rnd(0.15, 0.5), vx: rnd(-0.2, 0.05), s: Math.random() < 0.3 ? 2 : 1 });
    }
    sparkles = [];
    requestAnimationFrame(loop);
  }

  function setVisible(v) {
    visible = !!v;
    if (canvas) canvas.style.display = visible ? 'block' : 'none';
  }

  function loop(time) {
    requestAnimationFrame(loop);
    if (!visible) return;
    const dt = 1;
    t += 0.016;
    step(dt);
    draw();
  }

  function step() {
    for (const f of flakes) {
      f.y += f.vy;
      f.x += f.vx;
      if (f.y > 158) { f.y = 30; f.x = rnd(78, 212); }
      if (f.x < 76) f.x = 212;
    }
    // embers from the fire
    if (Math.random() < 0.25) {
      sparkles.push({ x: rnd(348, 404), y: rnd(150, 200), vy: rnd(-0.9, -0.4), vx: rnd(-0.2, 0.2), life: 0 });
    }
    for (let i = sparkles.length - 1; i >= 0; i--) {
      const s = sparkles[i];
      s.life += 1;
      s.x += s.vx;
      s.y += s.vy;
      if (s.life > 40) sparkles.splice(i, 1);
    }
  }

  /* --------------------------------------------------------------- draw */

  function draw() {
    // wall
    for (let x = 0; x < W; x += 24) {
      ctx.fillStyle = (x / 24) % 2 ? C.wall : C.wall2;
      ctx.fillRect(x, 0, 24, 206);
      ctx.fillStyle = C.wallSeam;
      ctx.fillRect(x, 0, 2, 206);
    }
    // wall top beam with a string of lights
    ctx.fillStyle = C.beam;
    ctx.fillRect(0, 0, W, 12);
    ctx.fillStyle = '#2c1610';
    ctx.fillRect(0, 11, W, 2);
    ctx.strokeStyle = '#1f3a2a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 6) {
      const y = 14 + Math.sin(x * 0.04) * 3;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (let i = 0; i < 24; i++) {
      const lx = 6 + i * 20;
      const ly = 15 + Math.sin(lx * 0.04) * 3;
      const on = Math.sin(t * 3 + i * 1.3) > -0.3;
      ctx.fillStyle = on ? (i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? '#ff6f61' : '#8fe3a1') : '#5a4a2a';
      ctx.fillRect(Math.round(lx), Math.round(ly) + 1, 3, 3);
      if (on) {
        ctx.globalAlpha = 0.25;
        ctx.fillRect(Math.round(lx) - 2, Math.round(ly) - 1, 7, 7);
        ctx.globalAlpha = 1;
      }
    }

    drawTree();
    drawWindow();
    drawFloor();
    drawRug();
    drawFireplace();

    // warm glow near the fireplace
    const pulse = 0.26 + Math.sin(t * 5.3) * 0.05;
    const g = ctx.createRadialGradient(370, 170, 10, 370, 170, 190);
    g.addColorStop(0, 'rgba(255,150,60,' + pulse.toFixed(3) + ')');
    g.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = g;
    ctx.fillRect(200, 0, 280, 280);

    // vignette
    const v = ctx.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, 320);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(10,4,2,0.28)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }

  function drawTree() {
    const baseY = 214;
    // trunk
    ctx.fillStyle = '#3a2114';
    ctx.fillRect(40, baseY - 26, 10, 26);
    for (let layer = 0; layer < 4; layer++) {
      const ly = baseY - 24 - layer * 32;
      const w = 66 - layer * 12;
      ctx.fillStyle = layer % 2 ? C.tree : '#245339';
      ctx.beginPath();
      ctx.moveTo(45, ly - 40);
      ctx.lineTo(45 - w / 2, ly);
      ctx.lineTo(45 + w / 2, ly);
      ctx.closePath();
      ctx.fill();
      // ornaments
      ctx.fillStyle = C.light;
      ctx.fillRect(45 - w * 0.25, ly - 10, 3, 3);
      ctx.fillStyle = C.light2;
      ctx.fillRect(45 + w * 0.2, ly - 18, 3, 3);
      ctx.fillStyle = '#7ad0ff';
      ctx.fillRect(45 - w * 0.05, ly - 4, 3, 3);
    }
    // star
    ctx.fillStyle = C.light;
    ctx.fillRect(42, 16, 6, 6);
    ctx.fillRect(44, 12, 2, 14);
    ctx.fillRect(39, 19, 12, 2);
  }

  function drawWindow() {
    const x = 78;
    const y = 34;
    const w = 136;
    const h = 122;
    // night sky inside
    ctx.fillStyle = C.night;
    ctx.fillRect(x, y, w, h);
    // stars
    ctx.fillStyle = '#dfe9ff';
    for (let i = 0; i < 16; i++) {
      const sx = x + ((i * 37) % (w - 6)) + 3;
      const sy = y + ((i * 53) % (h - 40)) + 3;
      ctx.fillRect(sx, sy, 1, 1);
    }
    // snowy hills + trees
    ctx.fillStyle = '#2b3f63';
    ctx.fillRect(x, y + h - 46, w, 46);
    ctx.fillStyle = '#3d5878';
    ctx.beginPath();
    ctx.moveTo(x, y + h - 40);
    ctx.lineTo(x + 34, y + h - 64);
    ctx.lineTo(x + 70, y + h - 40);
    ctx.lineTo(x + 104, y + h - 58);
    ctx.lineTo(x + w, y + h - 40);
    ctx.lineTo(x + w, y + h - 30);
    ctx.lineTo(x, y + h - 30);
    ctx.closePath();
    ctx.fill();
    // moon
    ctx.fillStyle = C.moon;
    ctx.beginPath();
    ctx.arc(x + 100, y + 30, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,243,207,0.18)';
    ctx.beginPath();
    ctx.arc(x + 100, y + 30, 18, 0, Math.PI * 2);
    ctx.fill();
    // snow storm outside
    for (const f of flakes) {
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(f.x), Math.round(f.y), f.s, f.s);
    }
    ctx.globalAlpha = 1;
    // snow on the bottom of the window
    ctx.fillStyle = '#eaf4ff';
    ctx.fillRect(x, y + h - 8, w, 8);
    // frame
    ctx.strokeStyle = C.frame;
    ctx.lineWidth = 6;
    ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w / 2, y + h);
    ctx.moveTo(x, y + h / 2);
    ctx.lineTo(x + w, y + h / 2);
    ctx.stroke();
    // curtains
    for (const side of [0, 1]) {
      const cx = side ? x + w + 2 : x - 22;
      ctx.fillStyle = C.curtain;
      ctx.fillRect(cx, y - 14, 20, h + 20);
      ctx.fillStyle = C.curtain2;
      ctx.fillRect(cx + (side ? 0 : 14), y - 14, 6, h + 20);
      ctx.fillStyle = C.curtain3;
      ctx.fillRect(cx + (side ? 16 : 0), y - 14, 4, h + 20);
      ctx.fillStyle = '#1b2f52';
      ctx.fillRect(cx - 2, y - 16, 24, 4);
    }
    // snowy sill
    ctx.fillStyle = '#eaf4ff';
    ctx.fillRect(x - 10, y + h + 4, w + 20, 8);
    ctx.fillStyle = '#cfe3f4';
    ctx.fillRect(x - 10, y + h + 11, w + 20, 2);
  }

  function drawFloor() {
    ctx.fillStyle = C.floor;
    ctx.fillRect(0, 206, W, H - 206);
    for (let y = 206; y < H; y += 12) {
      ctx.fillStyle = (y / 12) % 2 ? C.floor : C.floor2;
      ctx.fillRect(0, y, W, 12);
      ctx.fillStyle = C.floorSeam;
      ctx.fillRect(0, y, W, 1);
    }
    // skirting board
    ctx.fillStyle = '#2e1a12';
    ctx.fillRect(0, 200, W, 7);
  }

  function drawRug() {
    ctx.fillStyle = C.rug;
    ctx.beginPath();
    ctx.ellipse(235, 250, 130, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.rugEdge;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(235, 250, 112, 23, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = C.rug2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(235, 250, 88, 16, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawFireplace() {
    const x = 300;
    const y = 82;
    const w = 150;
    const h = 148;
    // brick surround
    ctx.fillStyle = C.brick;
    ctx.fillRect(x, y, w, h);
    for (let by = y; by < y + h; by += 12) {
      for (let bx = x; bx < x + w; bx += 26) {
        ctx.fillStyle = ((bx + by) / 12) % 2 ? C.brick : C.brick2;
        ctx.fillRect(bx + 1, by + 1, 24, 10);
      }
    }
    ctx.fillStyle = C.mortar;
    for (let by = y; by < y + h; by += 12) ctx.fillRect(x, by, w, 2);
    // mantel
    ctx.fillStyle = C.mantel;
    ctx.fillRect(x - 12, y - 12, w + 24, 16);
    ctx.fillStyle = '#7a3b2a';
    ctx.fillRect(x - 12, y - 12, w + 24, 4);
    // garland on the mantel
    ctx.fillStyle = '#1f6a3d';
    for (let i = 0; i < 15; i++) {
      const gx = x - 8 + i * 10.5;
      ctx.fillRect(gx, y - 16 + Math.sin(i) * 2, 10, 5);
    }
    ctx.fillStyle = '#e23b35';
    for (let i = 0; i < 7; i++) ctx.fillRect(x + 2 + i * 21, y - 14, 3, 3);
    // stockings
    ctx.fillStyle = '#c8382f';
    ctx.fillRect(x + 6, y + 2, 10, 14);
    ctx.fillRect(x + 4, y + 14, 14, 5);
    ctx.fillStyle = '#f5f0e6';
    ctx.fillRect(x + 6, y + 2, 10, 3);
    ctx.fillStyle = '#2f8f5a';
    ctx.fillRect(x + 128, y + 2, 10, 14);
    ctx.fillRect(x + 126, y + 14, 14, 5);
    ctx.fillStyle = '#f5f0e6';
    ctx.fillRect(x + 128, y + 2, 10, 3);
    // firebox
    const fx = x + 30;
    const fy = y + 48;
    const fw = w - 60;
    const fh = h - 58;
    ctx.fillStyle = C.firebox;
    ctx.fillRect(fx, fy, fw, fh);
    // logs
    ctx.fillStyle = '#4a2a1c';
    ctx.fillRect(fx + 8, fy + fh - 16, fw - 16, 8);
    ctx.fillStyle = '#5c3624';
    ctx.fillRect(fx + 14, fy + fh - 24, fw - 28, 8);
    // flames
    const baseY = fy + fh - 20;
    const flick = Math.sin(t * 9) * 0.5 + Math.sin(t * 13.3) * 0.3;
    for (let i = 0; i < 7; i++) {
      const cx = fx + 10 + i * ((fw - 20) / 6);
      const hh = 18 + Math.sin(t * 7 + i * 1.7) * 6 + Math.random() * 5 + flick * 4;
      ctx.fillStyle = i % 2 ? '#ffb23a' : '#ff8a2a';
      ctx.beginPath();
      ctx.moveTo(cx - 7, baseY);
      ctx.lineTo(cx, baseY - hh);
      ctx.lineTo(cx + 7, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe08a';
      ctx.beginPath();
      ctx.moveTo(cx - 3, baseY);
      ctx.lineTo(cx, baseY - hh * 0.55);
      ctx.lineTo(cx + 3, baseY);
      ctx.closePath();
      ctx.fill();
    }
    // embers
    ctx.fillStyle = '#ffcf5a';
    for (const s of sparkles) ctx.fillRect(Math.round(s.x), Math.round(s.y), 1, 2);
    // hearth
    ctx.fillStyle = C.stone;
    ctx.fillRect(x - 6, y + h, w + 12, 12);
    ctx.fillStyle = '#7f6f6a';
    ctx.fillRect(x - 6, y + h, w + 12, 4);
    // candles on the mantel
    for (const cx of [x + 26, x + 74, x + 122]) {
      ctx.fillStyle = '#f5f0e6';
      ctx.fillRect(cx, y - 30, 5, 14);
      const flameH = 5 + Math.sin(t * 10 + cx) * 1.5;
      ctx.fillStyle = '#ffcf5a';
      ctx.fillRect(cx + 1, y - 30 - flameH, 3, flameH);
      ctx.fillStyle = '#fff3cf';
      ctx.fillRect(cx + 2, y - 30 - flameH + 1, 1, Math.max(1, flameH - 2));
    }
  }

  window.CozyScene = { init, setVisible };
})();
