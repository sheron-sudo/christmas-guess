'use strict';

/**
 * Pixel-art winter scene behind the app, plus the playable snow:
 * drag snow into balls, stack three of them, put the hat on top and the
 * carrot in the face to build a snowman. Purely local (not synced).
 */
(function () {
  const W = 480;
  const H = 280;
  const GROUND = 214;
  const GRAVITY = 0.14;

  const COL = {
    sky: ['#171239', '#201847', '#2a1d55', '#352463', '#463070'],
    cloud: ['#382a63', '#463673', '#544083'],
    star: '#fdf9e8',
    moon: '#fff8e2',
    moonShade: '#efe2bd',
    hill: '#2c2352',
    hill2: '#3a2d66',
    snow: '#f3fbff',
    snowShade: '#cfe3f4',
    snowDeep: '#b7d2e9',
    pineDark: '#1d4632',
    pine: '#2b5c3d',
    pineLight: '#3d7a4e',
    trunk: '#5a3b28',
    wood: '#8f3f34',
    woodDark: '#6d2c26',
    woodLight: '#a9503f',
    roof: '#5c2823',
    window: '#ffcf5a',
    windowDark: '#e0a63a',
    outline: '#1b1a2b',
    hat: '#23202f',
    hatBand: '#c8382f',
    scarf: '#2f8f5a',
    carrot: '#f08a2c',
    leaf: '#3f9a4f',
    berry: '#d6473e',
  };

  let canvas = null;
  let ctx = null;
  let dprW = W;
  let dprH = H;

  let heights = new Float32Array(W);
  let flakes = [];
  let balls = [];
  let snowmen = [];
  let hat = null;
  let sprout = null;
  let carrot = null;
  let stars = [];
  let clouds = [];
  let smoke = [];
  let lastTime = 0;
  let interactive = false;
  let onToast = null;
  let pointer = { down: false, x: 0, y: 0, id: null, mode: null, target: null, startX: 0, startY: 0, lastX: 0, lastY: 0 };
  let sessionBalls = 0;
  let completeCount = 0;

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function groundAt(x) {
    const i = Math.max(0, Math.min(W - 1, Math.round(x)));
    return GROUND - heights[i];
  }

  function addSnow(x, amount) {
    const i = Math.max(0, Math.min(W - 1, Math.round(x)));
    const spread = 3;
    for (let d = -spread; d <= spread; d++) {
      const j = i + d;
      if (j < 0 || j >= W) continue;
      const falloff = 1 - Math.abs(d) / (spread + 1);
      heights[j] = Math.min(52, heights[j] + amount * falloff);
    }
  }

  function initHeights() {
    for (let x = 0; x < W; x++) {
      heights[x] = 6 + Math.sin(x * 0.05) * 2.4 + Math.sin(x * 0.013 + 1.7) * 3.2 + rnd(-0.6, 0.6);
    }
  }

  function initProps() {
    stars = [];
    for (let i = 0; i < 70; i++) {
      stars.push({ x: rnd(0, W), y: rnd(0, 120), s: Math.random() < 0.18 ? 2 : 1, p: rnd(0, 6.28), sp: rnd(0.6, 2.2)  });
    }
    clouds = [];
    for (let i = 0; i < 4; i++) {
      clouds.push({ x: rnd(-40, W), y: rnd(18, 70), w: rnd(60, 130), h: rnd(7, 14), sp: rnd(0.02, 0.07) });
    }
    flakes = [];
    for (let i = 0; i < 150; i++) {
      flakes.push({ x: rnd(0, W), y: rnd(0, H), s: Math.random() < 0.25 ? 2 : 1, vy: rnd(0.18, 0.55), vx: rnd(-0.12, 0.12), p: rnd(0, 6.28) });
    }
    smoke = [];
    hat = { x: 44, y: GROUND - 6, w: 26, h: 20, held: false, attached: null, homeX: 44, homeY: GROUND - 6 };
    sprout = { x: 78, y: GROUND - 12, pulled: false };
    carrot = null;
    balls = [];
    snowmen = [];
    completeCount = 0;
  }

  function init(el, toastCb) {
    canvas = el;
    ctx = canvas.getContext('2d');
    onToast = toastCb || function () {};
    resize();
    initHeights();
    initProps();
    window.addEventListener('resize', resize);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', onUp);
    requestAnimationFrame(loop);
  }

  function resize() {
    if (!canvas) return;
    canvas.width = W;
    canvas.height = H;
    if (ctx) ctx.imageSmoothingEnabled = false;
  }

  function setInteractive(value) {
    interactive = !!value;
    if (!interactive) endPointer();
    canvas.style.pointerEvents = interactive ? 'auto' : 'none';
  }

  /* ---------------------------------------------------------------- input */

  function toLocal(ev) {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.max(rect.width / W, rect.height / H);
    const ox = (rect.width - W * scale) / 2;
    const oy = (rect.height - H * scale) / 2;
    return {
      x: (ev.clientX - rect.left - ox) / scale,
      y: (ev.clientY - rect.top - oy) / scale,
      scale,
    };
  }

  function onDown(ev) {
    if (!interactive) return;
    const p = toLocal(ev);
    if (p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20) return;
    ev.preventDefault();
    pointer.down = true;
    pointer.id = ev.pointerId;
    pointer.startX = p.x;
    pointer.startY = p.y;
    pointer.lastX = p.x;
    pointer.lastY = p.y;
    pointer.x = p.x;
    pointer.y = p.y;

    // hat?
    if (hat && !hat.attached && Math.hypot(p.x - hat.x, p.y - (hat.y - hat.h * 0.5)) < 26) {
      pointer.mode = 'hat';
      hat.held = true;
      return;
    }
    // sprout -> pull carrot
    if (sprout && !sprout.pulled && Math.hypot(p.x - sprout.x, p.y - sprout.y) < 26) {
      pointer.mode = 'carrot';
      sprout.pulled = true;
      carrot = { x: p.x, y: p.y, held: true };
      return;
    }
    // existing ball?
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      if (b.frozen) continue;
      if (Math.hypot(p.x - b.x, p.y - b.y) <= b.r + 8) {
        pointer.mode = 'ball';
        pointer.target = b;
        b.held = true;
        b.vx = 0;
        b.vy = 0;
        b.restingOn = null;
        return;
      }
    }
    // snow ground -> form a new ball
    if (p.y > groundAt(p.x) - 14) {
      pointer.mode = 'form';
      pointer.target = { x: p.x, y: p.y, r: 4, vx: 0, vy: 0, held: true, forming: true, restFrame: 0 };
      return;
    }
    pointer.mode = null;
  }

  function onMove(ev) {
    if (!interactive || !pointer.down || ev.pointerId !== pointer.id) return;
    const p = toLocal(ev);
    pointer.x = p.x;
    pointer.y = p.y;
    if (pointer.mode === 'ball' || pointer.mode === 'form') {
      const b = pointer.target;
      if (!b) return;
      b.x = p.x;
      b.y = p.y;
      if (b.forming) {
        const d = Math.hypot(p.x - pointer.startX, p.y - pointer.startY);
        b.r = Math.min(22, 4 + d * 0.16);
      }
    } else if (pointer.mode === 'hat') {
      hat.x = p.x;
      hat.y = p.y;
    } else if (pointer.mode === 'carrot') {
      if (carrot) { carrot.x = p.x; carrot.y = p.y; }
    }
  }

  function onUp(ev) {
    if (!pointer.down) return;
    if (ev && ev.pointerId !== undefined && pointer.id !== null && ev.pointerId !== pointer.id) return;
    endPointer();
  }

  function endPointer() {
    if (!pointer.down) return;
    const mode = pointer.mode;
    const b = pointer.target;
    pointer.down = false;
    pointer.id = null;
    pointer.mode = null;
    pointer.target = null;

    if (mode === 'hat') {
      hat.held = false;
      const stack = findStack(3);
      let attached = false;
      if (stack) {
        const top = stack[stack.length - 1];
        if (Math.hypot(hat.x - top.x, hat.y - (top.y - top.r)) < 34) {
          hat.attached = top;
          hat.x = top.x;
          hat.y = top.y - top.r;
          attached = true;
          tryFinish(stack);
        }
      }
      if (!attached) {
        hat.x = hat.homeX;
        hat.y = hat.homeY;
      }
      return;
    }

    if (mode === 'carrot') {
      const stack = findStack(3);
      let attached = false;
      if (stack && hat.attached === stack[stack.length - 1]) {
        const head = stack[stack.length - 1];
        if (carrot && Math.hypot(carrot.x - head.x, carrot.y - head.y) < 40) {
          carrot.attached = head;
          carrot.held = false;
          carrot.x = head.x + head.r * 0.5;
          carrot.y = head.y + 2;
          attached = true;
          tryFinish(stack);
        }
      }
      if (!attached) {
        carrot = null;
        sprout.pulled = false;
        onToast('The carrot slipped into the snow — pull the green tuft again.');
      }
      return;
    }

    if (mode === 'form' && b) {
      b.forming = false;
      b.held = false;
      b.vy = 0.6;
      balls.push(b);
      sessionBalls += 1;
      if (sessionBalls === 2 && completeCount === 0) {
        onToast('Nice snowball! Stack three, then add the hat and the carrot.');
      }
      return;
    }

    if (mode === 'ball' && b) {
      b.held = false;
      const vx = (pointer.x - pointer.lastX);
      b.vx = Math.max(-3, Math.min(3, vx * 0.25));
      b.vy = 0.3;
      b.restFrame = 0;
    }
  }

  function findStack(size) {
    // build vertical chains from restingOn links
    const chains = [];
    for (const b of balls) {
      if (b.frozen) continue;
      let isTop = true;
      for (const o of balls) {
        if (o !== b && o.restingOn === b) { isTop = false; break; }
      }
      if (!isTop) continue;
      const chain = [b];
      let cur = b;
      let guard = 0;
      while (cur.restingOn && guard++ < 12) {
        cur = cur.restingOn;
        chain.unshift(cur);
      }
      if (chain.length === size) chains.push(chain);
    }
    // prefer a chain whose bottom sits on the snow
    for (const chain of chains) {
      const bottom = chain[0];
      if (bottom.y + bottom.r >= groundAt(bottom.x) - 6) return chain;
    }
    return chains[0] || null;
  }

  function tryFinish(stack) {
    if (!hat.attached || !carrot || !carrot.attached) return;
    if (hat.attached !== stack[stack.length - 1]) return;
    if (carrot.attached !== stack[stack.length - 1]) return;
    for (const b of stack) {
      b.frozen = true;
      b.restingOn = null;
    }
    snowmen.push({ balls: stack.slice(), x: stack[1].x, y: stack[1].y });
    completeCount += 1;
    onToast('Snowman complete! ⛄ Nice work.');
  }

  /* -------------------------------------------------------------- physics */

  function step() {
    // falling snow
    for (const f of flakes) {
      f.p += 0.02;
      f.y += f.vy;
      f.x += f.vx + Math.sin(f.p) * 0.14;
      if (f.x < -2) f.x = W + 2;
      if (f.x > W + 2) f.x = -2;
      const gy = groundAt(f.x);
      if (f.y > gy - 1) {
        addSnow(f.x, 0.035);
        f.y = rnd(-12, -2);
        f.x = rnd(0, W);
      }
    }

    // clouds
    for (const c of clouds) {
      c.x += c.sp;
      if (c.x > W + 80) c.x = -c.w - 40;
    }

    // smoke
    smokeTimer -= 1;
    if (smokeTimer <= 0) {
      smokeTimer = 8 + Math.random() * 6;
      smoke.push({ x: 168 + rnd(-2, 2), y: 108, r: 2.4, life: 0, vx: rnd(-0.06, 0.12), vy: rnd(-0.35, -0.2) });
    }
    for (let i = smoke.length - 1; i >= 0; i--) {
      const s = smoke[i];
      s.life += 1;
      s.x += s.vx + Math.sin(s.life * 0.06) * 0.08;
      s.y += s.vy;
      s.r += 0.05;
      if (s.life > 150) smoke.splice(i, 1);
    }

    // balls
    for (const b of balls) {
      if (b.held || b.frozen) continue;
      b.vy += GRAVITY;
      b.vx *= 0.995;
      b.x += b.vx;
      b.y += b.vy;

      // side walls: burst
      if (b.x < b.r * 0.4 || b.x > W - b.r * 0.4) {
        burst(b);
        continue;
      }
      const gy = groundAt(b.x);
      if (b.y + b.r > gy) {
        if (b.vy > 7.5) { burst(b); continue; }
        b.y = gy - b.r;
        b.vy *= -0.28;
        b.vx *= 0.78;
        if (Math.abs(b.vy) < 0.35) b.vy = 0;
        b.restingOn = null;
        b.restFrame += 1;
      } else if (b.y + b.r > groundAt(b.x) - 3) {
        b.restFrame += 1;
      } else {
        b.restFrame = 0;
      }
      if (b.y > H + 40) { burst(b); continue; }

      // ball-ball
      for (const o of balls) {
        if (o === b || o.held) continue;
        const dx = b.x - o.x;
        const dy = b.y - o.y;
        const dist = Math.hypot(dx, dy);
        const minD = b.r + o.r;
        if (dist > 0 && dist < minD) {
          const above = dy < -Math.abs(dx) * 0.6;
          if (above && Math.abs(b.vx) < 2.2) {
            b.y = o.y - minD;
            b.x += (o.x - b.x) * 0.25;
            b.vy = 0;
            b.vx *= 0.6;
            b.restingOn = o;
            b.restFrame += 2;
          } else {
            const push = (minD - dist) / 2;
            const nx = dx / dist;
            const ny = dy / dist;
            b.x += nx * push;
            b.y += ny * push;
            b.vx += nx * 0.4;
            b.vy += ny * 0.25;
          }
        }
      }
    }
    // remove old bursts handled in place
    balls = balls.filter((b) => !b.dead);
  }

  function burst(b) {
    b.dead = true;
    addSnow(b.x, b.r * 0.55 + 1);
    onToastThrottled('Poof! The snowball burst back into snow.');
  }

  let smokeTimer = 30;
  let lastToast = 0;
  function onToastThrottled(text) {
    const now = Date.now();
    if (now - lastToast < 4000) return;
    lastToast = now;
    onToast(text);
  }

  /* -------------------------------------------------------------- drawing */

  function draw(time) {
    // sky
    const band = Math.ceil(H / COL.sky.length);
    for (let i = 0; i < COL.sky.length; i++) {
      ctx.fillStyle = COL.sky[i];
      ctx.fillRect(0, i * band, W, band + 1);
    }

    // stars
    for (const s of stars) {
      const a = 0.45 + 0.55 * Math.abs(Math.sin(s.p + time * 0.0007 * s.sp));
      ctx.globalAlpha = a;
      ctx.fillStyle = COL.star;
      ctx.fillRect(Math.round(s.x), Math.round(s.y), s.s, s.s);
      if (s.s === 2) {
        ctx.fillRect(Math.round(s.x) - 1, Math.round(s.y) + 0.5, 4, 1);
        ctx.fillRect(Math.round(s.x) + 0.5, Math.round(s.y) - 1, 1, 4);
      }
    }
    ctx.globalAlpha = 1;

    // moon
    drawMoon(392, 52, 17);

    // clouds
    for (const c of clouds) {
      ctx.fillStyle = COL.cloud[Math.floor(c.y) % COL.cloud.length];
      const x = Math.round(c.x);
      const y = Math.round(c.y);
      ctx.fillRect(x, y, Math.round(c.w), Math.round(c.h));
      ctx.fillRect(x + 8, y - 3, Math.round(c.w * 0.55), 4);
      ctx.fillRect(x + Math.round(c.w * 0.2), y + Math.round(c.h), Math.round(c.w * 0.6), 3);
    }

    // hills
    ctx.fillStyle = COL.hill;
    for (let x = 0; x < W; x += 2) {
      const y = 150 + Math.sin(x * 0.012 + 0.6) * 10 + Math.sin(x * 0.03) * 4;
      ctx.fillRect(x, Math.round(y), 2, H - Math.round(y));
    }

    drawPines(true);
    drawHut();
    drawPines(false);

    // snow ground
    drawGround();

    // falling snow
    ctx.fillStyle = '#ffffff';
    for (const f of flakes) {
      const x = Math.round(f.x);
      const y = Math.round(f.y);
      ctx.globalAlpha = 0.85;
      ctx.fillRect(x, y, f.s, f.s);
      if (f.s === 2) ctx.fillRect(x + 1, y + 1, 1, 1);
    }
    ctx.globalAlpha = 1;

    // snow props and snowballs
    drawSprout();
    drawBalls();
    drawSnowmen();
    if (!hat.attached) drawHat(hat.x, hat.y);
    else drawHatOn(hat.attached);
    if (carrot && !carrot.attached) drawCarrot(carrot.x, carrot.y, carrot.held);
  }

  function drawMoon(cx, cy, r) {
    ctx.fillStyle = 'rgba(255,246,214,0.07)';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,246,214,0.05)';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COL.moon;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COL.moonShade;
    ctx.fillRect(cx - 8, cy - 4, 3, 2);
    ctx.fillRect(cx + 2, cy + 4, 4, 2);
    ctx.fillRect(cx + 6, cy - 8, 2, 2);
    ctx.fillRect(cx - 4, cy + 8, 3, 2);
  }

  function drawPines(back) {
    const list = back
      ? [{ x: 22, s: 0.9 }, { x: 60, s: 0.7 }, { x: 330, s: 0.75 }, { x: 460, s: 0.85 }]
      : [{ x: 120, s: 1.25 }, { x: 250, s: 1 }, { x: 300, s: 0.85 }, { x: 430, s: 1.1 }, { x: 470, s: 0.9 }];
    for (const t of list) {
      const baseY = GROUND + 2 - (back ? 10 : 0);
      drawPine(t.x, baseY, t.s, back);
    }
  }

  function drawPine(x, baseY, s, back) {
    const h = 48 * s;
    const w = 30 * s;
    ctx.fillStyle = COL.trunk;
    ctx.fillRect(Math.round(x - 2 * s), Math.round(baseY - 8 * s), Math.round(4 * s), Math.round(9 * s));
    for (let layer = 0; layer < 3; layer++) {
      const ly = baseY - h * (0.32 + layer * 0.26);
      const lw = w * (1 - layer * 0.24);
      ctx.fillStyle = back ? '#244b3a' : COL.pineDark;
      ctx.beginPath();
      ctx.moveTo(Math.round(x), Math.round(ly - 20 * s));
      ctx.lineTo(Math.round(x - lw / 2), Math.round(ly + 6 * s));
      ctx.lineTo(Math.round(x + lw / 2), Math.round(ly + 6 * s));
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = back ? '#2c5a45' : COL.pine;
      ctx.beginPath();
      ctx.moveTo(Math.round(x), Math.round(ly - 16 * s));
      ctx.lineTo(Math.round(x - lw * 0.38), Math.round(ly + 4 * s));
      ctx.lineTo(Math.round(x + lw * 0.38), Math.round(ly + 4 * s));
      ctx.closePath();
      ctx.fill();

      // snow on the branches
      ctx.fillStyle = COL.snow;
      ctx.fillRect(Math.round(x - lw * 0.4), Math.round(ly + 2 * s), Math.round(lw * 0.8), Math.max(1, Math.round(2 * s)));
      ctx.fillRect(Math.round(x - lw * 0.2), Math.round(ly + 5 * s), Math.round(lw * 0.4), Math.max(1, Math.round(1.5 * s)));
    }
    ctx.fillStyle = COL.snow;
    ctx.fillRect(Math.round(x - 2 * s), Math.round(baseY - h * 0.98), Math.round(5 * s), Math.round(3 * s));
  }

  function drawHut() {
    const x = 118;
    const y = 128;
    const w = 100;
    const h = 86;
    const groundY = GROUND + 4;
    const base = groundY;

    // body
    ctx.fillStyle = COL.wood;
    ctx.fillRect(x, base - h, w, h);
    // planks
    ctx.fillStyle = COL.woodDark;
    for (let i = 0; i < h; i += 5) ctx.fillRect(x, base - h + i, w, 1);
    for (let i = 6; i < w; i += 12) ctx.fillRect(x + i, base - h, 1, h);
    // roof
    ctx.fillStyle = COL.roof;
    ctx.beginPath();
    ctx.moveTo(x - 10, base - h);
    ctx.lineTo(x + w / 2, base - h - 34);
    ctx.lineTo(x + w + 10, base - h);
    ctx.closePath();
    ctx.fill();
    // snow on roof
    ctx.fillStyle = COL.snow;
    ctx.beginPath();
    ctx.moveTo(x - 12, base - h + 1);
    ctx.lineTo(x + w / 2, base - h - 36);
    ctx.lineTo(x + w + 12, base - h + 1);
    ctx.lineTo(x + w + 6, base - h + 4);
    ctx.lineTo(x + w / 2, base - h - 30);
    ctx.lineTo(x - 6, base - h + 4);
    ctx.closePath();
    ctx.fill();

    // chimney
    ctx.fillStyle = COL.woodDark;
    ctx.fillRect(x + 68, base - h - 30, 14, 28);
    ctx.fillStyle = COL.snow;
    ctx.fillRect(x + 66, base - h - 33, 18, 4);

    // door
    ctx.fillStyle = '#4b3020';
    ctx.fillRect(x + 42, base - 40, 20, 40);
    ctx.fillStyle = COL.window;
    ctx.fillRect(x + 46, base - 32, 12, 10);
    ctx.fillStyle = '#2c1c12';
    ctx.fillRect(x + 46, base - 18, 12, 2);
    ctx.fillStyle = COL.window;
    ctx.fillRect(x + 56, base - 30, 2, 2);

    // windows
    for (const wx of [x + 12, x + 74]) {
      ctx.fillStyle = '#3a2318';
      ctx.fillRect(wx - 2, base - 56, 20, 20);
      ctx.fillStyle = COL.window;
      ctx.fillRect(wx, base - 54, 16, 16);
      ctx.fillStyle = COL.windowDark;
      ctx.fillRect(wx + 7, base - 54, 2, 16);
      ctx.fillRect(wx, base - 47, 16, 2);
      ctx.fillStyle = 'rgba(255,207,90,0.12)';
      ctx.fillRect(wx - 6, base - 60, 32, 30);
    }

    // smoke
    for (const s of smoke) {
      ctx.globalAlpha = Math.max(0, 0.5 - s.life / 300);
      ctx.fillStyle = '#eef4ff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // decorations: red ribbon over the door
    ctx.fillStyle = COL.berry;
    ctx.fillRect(x + 40, base - 44, 24, 3);
    ctx.fillStyle = COL.scarf;
    ctx.fillRect(x + 36, base - 44, 4, 10);
    ctx.fillRect(x + 64, base - 44, 4, 10);
  }

  function drawGround() {
    ctx.fillStyle = COL.snow;
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, groundAt(0));
    for (let x = 0; x < W; x += 2) {
      ctx.lineTo(x, groundAt(x));
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // soft shadow line
    ctx.fillStyle = COL.snowShade;
    for (let x = 0; x < W; x += 2) {
      const y = Math.round(groundAt(x));
      ctx.fillRect(x, y - 1, 2, 1);
    }
    // deeper snow shading at the bottom
    ctx.fillStyle = 'rgba(183,210,233,0.45)';
    for (let x = 0; x < W; x += 4) {
      const y = Math.round(groundAt(x) + 12 + Math.sin(x * 0.07) * 3);
      ctx.fillRect(x, y, 4, 1);
    }
  }

  function drawSprout() {
    const x = Math.round(sprout.x);
    const y = Math.round(groundAt(sprout.x));
    ctx.fillStyle = COL.leaf;
    ctx.fillRect(x - 1, y - 12, 3, 12);
    ctx.fillRect(x - 7, y - 14, 6, 3);
    ctx.fillRect(x + 2, y - 16, 6, 3);
    ctx.fillStyle = '#57b566';
    ctx.fillRect(x - 6, y - 13, 4, 2);
    ctx.fillRect(x + 3, y - 15, 4, 2);
    if (!sprout.pulled) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(x - 3, y - 19, 1, 2);
    }
  }

  function drawBalls() {
    for (const b of balls) {
      if (b.dead) continue;
      drawSnowball(b.x, b.y, b.r);
    }
    if (pointer.mode === 'form' && pointer.target) {
      const b = pointer.target;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r + 3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawSnowball(x, y, r) {
    const cx = Math.round(x);
    const cy = Math.round(y);
    const rr = Math.round(r);
    ctx.fillStyle = COL.snowShade;
    ctx.beginPath();
    ctx.arc(cx, cy + 1, rr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - 0.5, cy - 1, rr * 0.92, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(207,227,244,0.8)';
    ctx.fillRect(cx + rr * 0.2, cy + rr * 0.25, Math.max(1, rr * 0.35), Math.max(1, rr * 0.25));
  }

  function drawHat(x, y) {
    // top hat with red band, drawn from its bottom center anchor (x,y)
    const bx = Math.round(x - hat.w / 2);
    const by = Math.round(y - hat.h);
    ctx.fillStyle = COL.outline;
    ctx.fillRect(bx - 3, by + hat.h - 4, hat.w + 6, 5);
    ctx.fillStyle = COL.hat;
    ctx.fillRect(bx + 3, by, hat.w - 6, hat.h - 3);
    ctx.fillStyle = COL.hatBand;
    ctx.fillRect(bx + 3, by + hat.h - 8, hat.w - 6, 3);
    ctx.fillStyle = '#3a3550';
    ctx.fillRect(bx + 3, by, hat.w - 6, 1);
    ctx.fillStyle = '#c9d6e6';
    ctx.fillRect(bx - 2, by + hat.h - 4, hat.w + 4, 1);
  }

  function drawHatOn(topBall) {
    drawHat(topBall.x, topBall.y - topBall.r + 1);
  }

  function drawCarrot(x, y, held) {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (!held) ctx.rotate(0.2);
    ctx.fillStyle = COL.outline;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(15, -4);
    ctx.lineTo(16, 2);
    ctx.lineTo(2, 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = COL.carrot;
    ctx.beginPath();
    ctx.moveTo(1, 0);
    ctx.lineTo(14, -3);
    ctx.lineTo(15, 1);
    ctx.lineTo(2, 3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = COL.leaf;
    ctx.fillRect(13, -5, 4, 2);
    ctx.fillRect(15, -6, 2, 4);
    ctx.restore();
  }

  function drawSnowmanOn(stack) {
    const bottom = stack[0];
    const mid = stack[1];
    const top = stack[2];
    // body outline
    for (const b of [bottom, mid, top]) {
      ctx.fillStyle = COL.outline;
      ctx.beginPath();
      ctx.arc(Math.round(b.x), Math.round(b.y), Math.round(b.r) + 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const b of [bottom, mid, top]) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(Math.round(b.x), Math.round(b.y), Math.round(b.r), 0, Math.PI * 2);
      ctx.fill();
    }
    // buttons
    ctx.fillStyle = COL.outline;
    const bx = Math.round(mid.x);
    for (let i = -1; i <= 1; i++) ctx.fillRect(bx - 1, Math.round(mid.y + i * 6), 2, 2);
    // scarf
    ctx.fillStyle = COL.scarf;
    ctx.fillRect(Math.round(top.x - top.r * 0.9), Math.round(top.y + top.r * 0.75), Math.round(top.r * 1.8), 3);
    ctx.fillRect(Math.round(top.x + top.r * 0.45), Math.round(top.y + top.r * 0.8), 4, 9);
    // eyes
    ctx.fillStyle = COL.outline;
    ctx.fillRect(Math.round(top.x - 6), Math.round(top.y - 1), 3, 3);
    ctx.fillRect(Math.round(top.x + 3), Math.round(top.y - 1), 3, 3);
    // mouth dots
    ctx.fillRect(Math.round(top.x - 5), Math.round(top.y + 6), 2, 2);
    ctx.fillRect(Math.round(top.x - 1), Math.round(top.y + 7), 2, 2);
    ctx.fillRect(Math.round(top.x + 3), Math.round(top.y + 6), 2, 2);
    // twig arms
    ctx.strokeStyle = COL.outline;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(mid.x - mid.r * 0.7, mid.y - 2);
    ctx.lineTo(mid.x - mid.r - 12, mid.y - 10);
    ctx.moveTo(mid.x - mid.r - 10, mid.y - 9);
    ctx.lineTo(mid.x - mid.r - 14, mid.y - 13);
    ctx.moveTo(mid.x + mid.r * 0.7, mid.y - 2);
    ctx.lineTo(mid.x + mid.r + 12, mid.y - 10);
    ctx.moveTo(mid.x + mid.r + 10, mid.y - 9);
    ctx.lineTo(mid.x + mid.r + 14, mid.y - 13);
    ctx.stroke();
    // carrot nose on the head
    drawCarrot(top.x + top.r * 0.45, top.y + 3, false);
  }

  function drawSnowmen() {
    for (const s of snowmen) drawSnowmanOn(s.balls);
  }

  /* ---------------------------------------------------------------- loop */

  function loop(time) {
    const dt = lastTime ? Math.min(3, (time - lastTime) / 16.667) : 1;
    lastTime = time;
    // physics in fixed-ish steps
    const rounds = Math.max(1, Math.min(3, Math.round(dt)));
    for (let i = 0; i < rounds; i++) step();
    draw(time);
    requestAnimationFrame(loop);
  }

  window.SnowScene = {
    init,
    setInteractive,
    get heights() { return heights; },
    // test helpers
    _debug: {
      get balls() { return balls; },
      get snowmen() { return snowmen; },
      get hat() { return hat; },
      get sprout() { return sprout; },
      get carrot() { return carrot; },
      addBall(x, y, r) { const b = { x, y, r: r || 10, vx: 0, vy: 0 }; balls.push(b); return b; },
      buildStack(x, y, r1, r2, r3) {
        const bottom = { x, y: groundAt(x) - (r1 || 14), r: r1 || 14, vx: 0, vy: 0 };
        const mid = { x, y: bottom.y - bottom.r - (r2 || 11), r: r2 || 11, vx: 0, vy: 0, restingOn: bottom };
        const top = { x, y: mid.y - mid.r - (r3 || 8), r: r3 || 8, vx: 0, vy: 0, restingOn: mid };
        balls.push(bottom, mid, top);
        return [bottom, mid, top];
      },
      groundAt,
    },
  };
})();
