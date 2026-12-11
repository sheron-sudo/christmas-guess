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
  // snowballs fall like real snowballs: steady pull down, capped speed
  const GRAVITY = 0.5;
  const MAX_VY = 15;
  // a ball dropped from too high bursts back into powder snow
  const BURST_DROP = 92;
  const BURST_SPEED = 5.6;
  const BURST_HARD = 13.2;
  // the snow cover grows back from the falling flakes
  const REGROW_RATE = 0.05;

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
  let baseHeights = new Float32Array(W);
  let flakes = [];
  let balls = [];
  let snowmen = [];
  let hat = null;
  let sprout = null;
  let carrot = null;
  let stars = [];
  let clouds = [];
  let smoke = [];
  let puffs = [];
  let lastTime = 0;
  let hoverPlowAt = 0;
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

  function addSnow(x, amount, spread, upToBase) {
    const i = Math.max(0, Math.min(W - 1, Math.round(x)));
    const sp = spread === undefined ? 3 : spread;
    for (let d = -sp; d <= sp; d++) {
      const j = i + d;
      if (j < 0 || j >= W) continue;
      const falloff = 1 - Math.abs(d) / (sp + 1);
      const next = heights[j] + amount * falloff;
      if (upToBase) {
        // flakes refill what was dug away, they never pile the cover up
        if (heights[j] >= baseHeights[j]) continue;
        heights[j] = Math.min(baseHeights[j], next);
      } else {
        heights[j] = Math.min(64, next);
      }
    }
  }

  function initHeights() {
    for (let x = 0; x < W; x++) {
      const h = 16 + Math.sin(x * 0.05) * 2.6 + Math.sin(x * 0.013 + 1.7) * 3.4 + rnd(-0.6, 0.6);
      heights[x] = h;
      baseHeights[x] = h;
    }
  }

  // The flakes keep falling: every dip the snowballs dug out fills up again
  // within a few seconds, up to the normal snow cover.
  function regrowSnow() {
    for (let x = 0; x < W; x++) {
      const target = baseHeights[x];
      const deficit = target - heights[x];
      if (deficit > 0.06) heights[x] = Math.min(target, heights[x] + REGROW_RATE);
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
    hat = { x: 44, y: GROUND - 6, w: 26, h: 20, held: false, attached: null, used: false, homeX: 44, homeY: GROUND - 6 };
    sprout = { x: 78, y: GROUND - 12, gone: false, wobble: 0 };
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
    // sprout -> pull the carrot out of the ground
    if (sprout && !sprout.gone && !carrot && Math.hypot(p.x - sprout.x, p.y - sprout.y) < 26) {
      pointer.mode = 'pull';
      carrot = {
        x: sprout.x, y: groundAt(sprout.x) - 2, held: true, emerge: 0,
        originX: sprout.x, originY: groundAt(sprout.x) - 2,
      };
      sprout.wobble = 1;
      return;
    }
    // a dropped carrot can be picked up again
    if (carrot && !carrot.attached && !carrot.held && Math.hypot(p.x - carrot.x, p.y - carrot.y) < 24) {
      pointer.mode = 'carrot';
      carrot.held = true;
      return;
    }
    // existing ball?
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      if (b.frozen) continue;
      if (Math.hypot(p.x - b.x, p.y - b.y) <= b.r + 8 && p.y < b.y + b.r * 0.2) {
        pointer.mode = 'ball';
        pointer.target = b;
        b.held = true;
        b.vx = 0;
        b.vy = 0;
        b.throwVX = 0;
        b.throwVY = 0;
        b.restingOn = null;
        return;
      }
    }
    // pressing the snow starts a ball that rolls along the ground
    if (p.y > groundAt(p.x) - 12) {
      pointer.mode = 'roll';
      pointer.target = {
        x: p.x, y: groundAt(p.x) - 4, r: 3.5, vx: 0, vy: 0,
        held: true, restFrame: 0, rot: 0, rMax: 26,
      };
      return;
    }
    pointer.mode = null;
  }

  function onMove(ev) {
    if (!interactive) return;
    const p = toLocal(ev);
    if (!pointer.down) {
      const now = performance.now();
      if (now - hoverPlowAt > 24) {
        hoverPlowAt = now;
        plowSnow(p.x, p.y);
      }
      return;
    }
    if (ev.pointerId !== pointer.id) return;
    pointer.x = p.x;
    pointer.y = p.y;
    if (pointer.mode === 'ball') {
      const b = pointer.target;
      if (!b) return;
      // remember the drag speed so a quick flick carries over into the fall
      b.throwVX = (p.x - b.x) * 5;
      b.throwVY = (p.y - b.y) * 5;
      b.x = p.x;
      b.y = p.y;
    } else if (pointer.mode === 'roll') {
      const b = pointer.target;
      if (!b) return;
      const dx = p.x - b.x;
      b.x = Math.max(6, Math.min(W - 6, p.x));
      b.rot += dx / Math.max(4, b.r);
      b.vx = Math.max(-3, Math.min(3, dx * 0.35));
      // the ball takes the snow it rolls over and grows with it
      collectSnow(b, 2.2);
      b.r = Math.min(b.rMax, b.r + Math.abs(dx) * 0.012);
      b.y = groundAt(b.x) - b.r;
    } else if (pointer.mode === 'hat') {
      hat.x = p.x;
      hat.y = p.y;
    } else if (pointer.mode === 'pull' || pointer.mode === 'carrot') {
      if (carrot) {
        carrot.x += (p.x - carrot.x) * 0.45;
        carrot.y += (p.y - carrot.y) * 0.45;
      }
    }
  }

  // push the snow aside where the cursor moves through it
  function plowSnow(x, y) {
    if (x < 2 || x > W - 2 || y < 0 || y > H) return;
    const surface = groundAt(x);
    if (y < surface - 12 || y > surface + 22) return;
    const i = Math.round(x);
    for (let d = -5; d <= 5; d++) {
      const j = i + d;
      if (j < 3 || j >= W - 3) continue;
      if (heights[j] <= 0.2) continue;
      const take = Math.min(Math.max(0, heights[j] - 3), 1.2 * (1 - Math.abs(d) / 6));
      heights[j] -= take;
      const side = d < 0 ? -7 : 7;
      const k = Math.max(0, Math.min(W - 1, j + side));
      heights[k] = Math.min(52, heights[k] + take * 0.62);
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

    if (mode === 'carrot' || mode === 'pull') {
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
      if (!attached && carrot) {
        carrot.held = false;
        if (carrot.y > groundAt(carrot.x) - 6) carrot.y = groundAt(carrot.x) - 3;
        onToast('The carrot is out of the ground — drag it onto the snowman\u2019s head.');
      }
      return;
    }

    if (mode === 'roll' && b) {
      b.held = false;
      b.vy = 0;
      b.airFrom = undefined;
      b.restingOn = null;
      balls.push(b);
      sessionBalls += 1;
      if (sessionBalls === 2 && completeCount === 0) {
        onToast('Nice snowball! Stack three, then add the hat and the carrot.');
      }
      return;
    }

    if (mode === 'ball' && b) {
      b.held = false;
      // let go: the ball drops from where it is and falls down to the ground
      b.vx = Math.max(-4, Math.min(4, b.throwVX || 0));
      b.vy = Math.max(0, Math.min(7, b.throwVY || 0));
      b.throwVX = 0;
      b.throwVY = 0;
      b.airFrom = b.y;
      b.restingOn = null;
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
    hat.used = true;
    hat.attached = null;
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
        addSnow(f.x, 0.085, 2, true);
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
      smoke.push({ x: 160 + rnd(-2, 2), y: 124, r: 2.4, life: 0, vx: rnd(-0.06, 0.12), vy: rnd(-0.35, -0.2) });
    }
    for (let i = smoke.length - 1; i >= 0; i--) {
      const s = smoke[i];
      s.life += 1;
      s.x += s.vx + Math.sin(s.life * 0.06) * 0.08;
      s.y += s.vy;
      s.r += 0.05;
      if (s.life > 150) smoke.splice(i, 1);
    }

    // bursting balls throw a little puff of powder into the air
    for (let i = puffs.length - 1; i >= 0; i--) {
      const q = puffs[i];
      q.life += 1;
      q.vy += 0.17;
      q.x += q.vx;
      q.y += q.vy;
      if (q.life > 24) puffs.splice(i, 1);
    }

    // carrot pull animation
    if (carrot && !carrot.attached) {
      if (carrot.emerge < 1) {
        carrot.emerge = Math.min(1, carrot.emerge + 0.05);
        if (carrot.emerge >= 1 && !sprout.gone) sprout.gone = true;
      }
      if (sprout.wobble > 0) sprout.wobble = Math.max(0, sprout.wobble - 0.02);
    }

    stepBalls();

    // flakes fill the holes the snowballs dug, so the cover is back in seconds
    regrowSnow();

    // remove burst balls
    balls = balls.filter((b) => !b.dead);
  }

  /* ------------------------------------------------------- ball physics */

  function stepBalls() {
    const active = [];
    for (const b of balls) {
      if (b.dead || b.frozen) continue;
      if (b.held) {
        // snow sticks to a ball that is dragged along the ground
        collectSnow(b);
        continue;
      }
      active.push(b);
    }
    // highest ball first, so the one on top always settles onto the one below
    active.sort((a, b) => a.y - b.y);

    // 1. gravity: a ball in the air always falls, down to the ground
    for (const b of active) {
      const y0 = b.y;
      b.vy = Math.min(MAX_VY, (b.vy || 0) + GRAVITY);
      b.vx = (b.vx || 0) * 0.994;
      b.x += b.vx;
      b.y += b.vy;
      if (b.airFrom === undefined) b.airFrom = y0;
      b.rot = (b.rot || 0) + b.vx / Math.max(4, b.r);

      // side walls: the ball bursts and its snow runs down the wall
      if (b.x < b.r * 0.45 || b.x > W - b.r * 0.45) { burst(b, 'wall'); continue; }
      if (b.y > H + 40) { burst(b, 'wall'); continue; }
    }

    // 2. ground contact: land softly, or burst when dropped from too high
    for (const b of active) {
      if (b.dead) continue;
      const gy = groundAt(b.x);
      if (b.y + b.r < gy) continue;
      const drop = b.airFrom === undefined ? 0 : b.y - b.airFrom;
      const impact = b.vy;
      if (impact > BURST_HARD || (drop > BURST_DROP && impact > BURST_SPEED)) {
        burst(b, 'hard');
        continue;
      }
      b.y = gy - b.r;
      if (impact > 1.8) {
        b.vy = -impact * 0.2;
        b.vx *= 0.72;
        b.airFrom = b.y;
      } else {
        b.vy = 0;
        b.vx *= Math.abs(b.vx) > 0.8 ? 0.95 : 0.55;
        b.airFrom = undefined;
      }
      if (Math.abs(b.vx) > 0.14) collectSnow(b);
    }

    // 3. ball against ball: proper contact, so nothing hovers in mid air
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < active.length; i++) {
        const b = active[i];
        if (b.dead) continue;
        for (let j = i + 1; j < active.length; j++) {
          const o = active[j];
          if (o.dead) continue;
          let dx = b.x - o.x;
          let dy = b.y - o.y;
          let dist = Math.hypot(dx, dy);
          const minD = b.r + o.r;
          if (dist >= minD) continue;
          if (dist < 0.001) { dx = 0; dy = -1; dist = 0.001; }
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minD - dist;

          // one ball pretty much on top of the other: it settles onto it
          if (ny < 0 && Math.abs(nx) < 0.6) {
            const drop = b.airFrom === undefined ? 0 : b.y - b.airFrom;
            if (b.vy > BURST_HARD || (drop > BURST_DROP && b.vy > BURST_SPEED)) {
              burst(b, 'hard');
              continue;
            }
            b.x += (o.x - b.x) * 0.35;
            b.y = o.y - minD;
            b.vy = 0;
            b.vx *= 0.5;
            b.airFrom = undefined;
            b.restingOn = o;
            continue;
          }

          // side by side: push apart and trade the speed along the contact
          const total = b.r + o.r;
          b.x += nx * overlap * (o.r / total);
          b.y += ny * overlap * (o.r / total);
          o.x -= nx * overlap * (b.r / total);
          o.y -= ny * overlap * (b.r / total);
          const vn = (b.vx - o.vx) * nx + (b.vy - o.vy) * ny;
          if (vn < 0) {
            const k = vn * 0.55;
            b.vx -= nx * k;
            b.vy -= ny * k;
            o.vx += nx * k;
            o.vy += ny * k;
          }
          if (Math.abs(ny) > 0.3) {
            b.restingOn = null;
            o.restingOn = null;
          }
        }
      }
    }

    // 4. nothing ends up inside the snow: sitting on the surface is the floor
    for (const b of active) {
      if (b.dead) continue;
      const gy = groundAt(b.x);
      if (b.y + b.r > gy) {
        b.y = gy - b.r;
        if (b.vy > 0) b.vy = 0;
        b.airFrom = undefined;
      }
    }

    // 5. refresh who rests on whom from the real contacts
    for (const b of active) {
      if (b.dead) continue;
      let on = null;
      for (const o of active) {
        if (o === b || o.dead) continue;
        const dx = b.x - o.x;
        const dy = b.y - o.y;
        const d = Math.hypot(dx, dy);
        if (d > b.r + o.r + 0.8) continue;
        if (dy < 0 && Math.abs(dx) < (b.r + o.r) * 0.62) { on = o; break; }
      }
      b.restingOn = on;
      b.restFrame = on || b.y + b.r >= groundAt(b.x) - 1.5 ? 2 : 0;
    }
  }

  function collectSnow(b, strength) {
    const surface = groundAt(b.x);
    if (b.y + b.r < surface - 4) return;
    const mult = strength || 1;
    const reach = Math.max(3, Math.round(b.r * 0.6));
    let took = 0;
    for (let d = -reach; d <= reach; d++) {
      const j = Math.round(b.x) + d;
      if (j < 1 || j >= W - 1) continue;
      if (heights[j] <= 0.25) continue;
      const take = Math.min(Math.max(0, heights[j] - 2), 1.6 * mult);
      heights[j] -= take;
      took += take;
    }
    if (took > 0 && b.r < (b.rMax || 24)) {
      b.r = Math.min(b.rMax || 24, b.r + took * 0.008);
    }
  }

  // a bursting ball turns back into powder snow and leaves a little mound
  function burst(b, cause) {
    if (b.dead) return;
    b.dead = true;
    const spread = Math.max(5, Math.round(b.r * 1.25));
    addSnow(b.x, 3.4 + b.r * 0.6, spread);
    const n = Math.min(22, 8 + Math.round(b.r * 0.6));
    for (let i = 0; i < n; i++) {
      puffs.push({
        x: b.x + rnd(-b.r * 0.7, b.r * 0.7),
        y: b.y + rnd(-b.r * 0.6, b.r * 0.5),
        vx: rnd(-1.7, 1.7),
        vy: rnd(-2.3, -0.3),
        s: Math.random() < 0.55 ? 1 : 2,
        life: 0,
      });
    }
    onToastThrottled(cause === 'hard'
      ? 'Too high! The snowball burst into a heap of powder snow.'
      : 'Poof! The snowball burst back into snow.');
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

    // powder thrown up by a bursting ball
    for (const q of puffs) {
      ctx.globalAlpha = Math.max(0, 1 - q.life / 24);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(q.x), Math.round(q.y), q.s, q.s);
    }
    ctx.globalAlpha = 1;

    // snow props and snowballs
    drawSprout();
    drawBalls();
    drawSnowmen();
    if (!hat.used) {
      if (!hat.attached) drawHat(hat.x, hat.y);
      else drawHatOn(hat.attached);
    }
    if (carrot && !carrot.attached) drawCarrot(carrot.x, carrot.y, carrot.held, carrot.emerge);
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
    const x = 110;
    const w = 100;
    const h = 86;
    const groundY = GROUND + 4;
    const base = groundY + 16;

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

    // soft shadow line + light blue rim, so grooves and tracks read well
    ctx.fillStyle = COL.snowShade;
    for (let x = 0; x < W; x += 2) {
      const y = Math.round(groundAt(x));
      ctx.fillRect(x, y - 1, 2, 1);
    }
    ctx.fillStyle = '#dbe9f6';
    for (let x = 0; x < W; x += 2) {
      const y = Math.round(groundAt(x));
      ctx.fillRect(x, y + 1, 2, 2);
    }
    // deeper snow shading at the bottom
    ctx.fillStyle = 'rgba(183,210,233,0.45)';
    for (let x = 0; x < W; x += 4) {
      const y = Math.round(groundAt(x) + 12 + Math.sin(x * 0.07) * 3);
      ctx.fillRect(x, y, 4, 1);
    }
  }

  function drawSprout() {
    if (sprout.gone) return;
    const x = Math.round(sprout.x);
    const y = Math.round(groundAt(sprout.x));
    ctx.save();
    if (sprout.wobble > 0) {
      ctx.translate(x, y);
      ctx.rotate(Math.sin(sprout.wobble * 40) * 0.12 * sprout.wobble);
      ctx.translate(-x, -y);
    }
    ctx.fillStyle = COL.leaf;
    ctx.fillRect(x - 1, y - 12, 3, 12);
    ctx.fillRect(x - 7, y - 14, 6, 3);
    ctx.fillRect(x + 2, y - 16, 6, 3);
    ctx.fillStyle = '#57b566';
    ctx.fillRect(x - 6, y - 13, 4, 2);
    ctx.fillRect(x + 3, y - 15, 4, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillRect(x - 3, y - 19, 1, 2);
    ctx.restore();
  }

  function drawBalls() {
    for (const b of balls) {
      if (b.dead || b.frozen) continue;
      drawSnowball(b.x, b.y, b.r, b.rot || 0);
    }
    if (pointer.mode === 'roll' && pointer.target) {
      const b = pointer.target;
      drawSnowball(b.x, b.y, b.r, b.rot || 0);
    }
  }

  function pixelDisc(cx, cy, rx, ry, color) {
    ctx.fillStyle = color;
    const y0 = Math.round(cy - ry);
    const y1 = Math.round(cy + ry);
    for (let y = y0; y <= y1; y++) {
      const dy = (y - cy) / ry;
      const half = rx * Math.sqrt(Math.max(0, 1 - dy * dy));
      ctx.fillRect(Math.round(cx - half), y, Math.max(1, Math.round(half * 2)), 1);
    }
  }

  function drawSnowball(x, y, r, rot) {
    const cx = Math.round(x);
    const cy = Math.round(y);
    const rr = Math.max(3, r);
    // dark outline, solid shade underneath, solid white face: nothing transparent
    pixelDisc(cx, cy, rr + 1.6, rr + 1.6, '#17151f');
    pixelDisc(cx, cy, rr, rr, '#c7d8e8');
    pixelDisc(cx, cy - 1.2, rr * 0.92, rr * 0.9, '#ffffff');
    // rolling marks: little snow clumps that turn as the ball rolls
    ctx.fillStyle = '#d5e4f2';
    for (let i = 0; i < 2; i++) {
      const a = rot + i * 3.1416;
      const px = Math.round(cx + Math.cos(a) * rr * 0.5);
      const py = Math.round(cy + Math.sin(a) * rr * 0.45);
      const sz = Math.max(1, Math.round(rr * 0.12));
      ctx.fillRect(px - sz, py - sz, sz * 2, sz);
    }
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

  function drawCarrot(x, y, held, emerge) {
    const e = emerge === undefined ? 1 : Math.max(0.15, emerge);
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    if (!held) ctx.rotate(0.2);
    ctx.scale(0.35 + 0.65 * e, 0.35 + 0.65 * e);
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
    const unit = Math.max(1.25, (bottom.r * 2) / 30);
    const cx = bottom.x;
    const baseY = bottom.y + bottom.r;
    const Hh = 48;
    const X = (x) => cx + (x - 17) * unit;
    const Y = (y) => baseY - (Hh - y) * unit;

    const rect = (x, y, w, h, c) => {
      ctx.fillStyle = c;
      ctx.fillRect(Math.round(X(x)), Math.round(Y(y)), Math.ceil(w * unit), Math.ceil(h * unit));
    };
    const disc = (dx, dy, rx, ry, c) => {
      ctx.fillStyle = c;
      for (let row = -ry; row <= ry; row += 0.5) {
        const half = rx * Math.sqrt(Math.max(0, 1 - (row * row) / (ry * ry)));
        ctx.fillRect(Math.round(X(dx - half)), Math.round(Y(dy + row)), Math.ceil(half * 2 * unit), Math.ceil(0.5 * unit) + 1);
      }
    };

    const balls = [
      { x: 17, y: 40, rx: 15, ry: 7.6 },
      { x: 17, y: 29, rx: 11.4, ry: 7 },
      { x: 17, y: 17.4, rx: 8.5, ry: 6 },
    ];
    // thick dark outline, light shaded underside, solid white face
    for (const b of balls) disc(b.x, b.y, b.rx + 1.1, b.ry + 1.1, '#17151f');
    for (const b of balls) disc(b.x, b.y, b.rx, b.ry, '#ccdaea');
    for (const b of balls) disc(b.x, b.y - 1.1, b.rx - 0.5, b.ry - 0.6, '#ffffff');

    // twig arms
    const arm = '#17151f';
    rect(0.5, 24.4, 7, 1.4, arm);
    rect(5.4, 21.2, 1.4, 3.6, arm);
    rect(1.6, 22.4, 3.4, 1.3, arm);
    rect(26.5, 24.4, 7, 1.4, arm);
    rect(27.2, 21.2, 1.4, 3.6, arm);
    rect(29, 22.4, 3.4, 1.3, arm);

    // buttons
    rect(16, 26.6, 2, 2, '#555b68');
    rect(16, 31.4, 2, 2, '#555b68');
    rect(16, 39.2, 2, 2, '#555b68');

    // scarf
    rect(8.6, 22, 16.8, 3.4, '#1e8a4b');
    rect(8.6, 24.6, 16.8, 1.2, '#146536');
    rect(9, 25.8, 3.4, 6.2, '#1e8a4b');
    rect(9, 28.6, 3.4, 1.2, '#146536');

    // face
    rect(12.6, 13.6, 2.1, 2.4, '#17151f');
    rect(19.3, 13.6, 2.1, 2.4, '#17151f');
    rect(24, 16.2, 6.2, 1.9, '#f39a1f');
    rect(29.4, 16.6, 1.8, 1.2, '#f39a1f');
    rect(14.2, 19.2, 2.2, 1.5, '#e23b35');
    rect(17.4, 19.8, 2.2, 1.4, '#e23b35');

    // top hat: brim, crown, red band and the little green sprig
    rect(7, 10.4, 20, 2.2, '#17151f');
    rect(10.4, 0.6, 13.2, 10.2, '#17151f');
    rect(10.4, 7.4, 13.2, 2.1, '#e23b35');
    rect(7.3, 7.6, 2.8, 2.6, '#1e8a4b');
    rect(7.6, 9.4, 2.2, 1, '#e23b35');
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
