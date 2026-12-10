'use strict';

const $ = (id) => document.getElementById(id);

const COLORS = ['#ffffff', '#ffd166', '#ff7a7a', '#4dd4ac', '#5aa9ff', '#c39bff', '#ff9f43'];
const SIZES = [4, 9, 18];
const SESSION_KEY = 'doodle-drama-session';
const ROOM_PREFIX = 'ddx-christmas-';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

let WORDS = [];
let engine = null;          // host only
let hostPlayer = null;      // host only
let peer = null;
let conn = null;            // guest only
let mode = null;            // 'host' | 'guest'
let me = null;              // { id, code, isHost }
let room = null;            // last state from the engine
let heroError = null;

let strokes = [];
let strokeIndex = new Map();
let currentStroke = null;
let outbox = [];
let flushTimer = null;
let currentColor = COLORS[0];
let currentSize = SIZES[1];
let eraserOn = false;
let sidCounter = 0;
let lastRoundKey = null;

/* -------------------------------------------------------------- session */

function loadSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (_) { return null; }
}
function saveSession(s) {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (_) { /* ignore */ }
}
function clearSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch (_) { /* ignore */ }
}

/* ------------------------------------------------------------ transport */

function randomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return code;
}

function send(payload) {
  if (mode === 'host') {
    if (engine && hostPlayer) engine.handle(payload, hostPlayer);
    return;
  }
  if (conn && conn.open) {
    try { conn.send(JSON.stringify(payload)); } catch (_) { /* ignore */ }
  }
}

function handle(msg) {
  switch (msg.t) {
    case 'hello':
      me = { id: msg.playerId, code: msg.code, isHost: msg.isHost };
      saveSession({ playerId: msg.playerId, code: msg.code, name: ($('nameInput').value || '').trim(), savedAt: Date.now() });
      break;
    case 'state':
      room = msg;
      render();
      break;
    case 'stroke':
      applyRemoteStroke(msg.stroke);
      break;
    case 'strokes':
      strokes = msg.strokes || [];
      reindex();
      redraw();
      break;
    case 'chat':
      appendChat(msg);
      break;
    case 'error':
      showHomeError(msg.message);
      toast(msg.message);
      resetNet();
      break;
  }
}

function resetNet() {
  try { if (conn) conn.close(); } catch (_) {}
  try { if (peer) peer.destroy(); } catch (_) {}
  conn = null;
  peer = null;
  engine = null;
  hostPlayer = null;
  mode = null;
  me = null;
  room = null;
  clearSession();
}

function hostRoom(name) {
  resetNet();
  const code = randomCode();
  engine = DoodleEngine.createEngine(WORDS, handle);
  peer = new Peer(ROOM_PREFIX + code, { debug: 0 });

  peer.on('open', () => {
    hostPlayer = engine.create(code, name);
    me = { id: hostPlayer.id, code, isHost: true };
    saveSession({ playerId: hostPlayer.id, code, name, savedAt: Date.now(), host: true });
    mode = 'host';
    render();
    toast('Room ' + code + ' is open');
  });

  peer.on('connection', (incoming) => {
    incoming.on('data', (raw) => {
      let data = raw;
      if (typeof raw === 'string') { try { data = JSON.parse(raw); } catch (_) { return; } }
      if (!data || typeof data.t !== 'string') return;
      if (data.t === 'join') { engine.join(incoming, data); return; }
      const player = engine.room ? engine.room.players.get(incoming.__playerId) : null;
      engine.handle(data, player);
    });
    incoming.on('close', () => engine.dropConnection(incoming));
    incoming.on('error', () => engine.dropConnection(incoming));
  });

  peer.on('error', (err) => {
    if (err && err.type === 'unavailable-id') {
      // code taken: try another one
      hostRoom(name);
      return;
    }
    if (err && (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')) {
      toast('Connection problem — trying again');
      return;
    }
    toast('Room could not be opened');
  });
}

function joinRoom(code, name, playerId) {
  resetNet();
  mode = 'guest';
  peer = new Peer({ debug: 0 });

  peer.on('open', () => {
    conn = peer.connect(ROOM_PREFIX + code, { reliable: true });
    conn.on('open', () => {
      conn.send(JSON.stringify({ t: 'join', code, name, playerId: playerId || null }));
    });
    conn.on('data', (raw) => {
      let data = raw;
      if (typeof raw === 'string') { try { data = JSON.parse(raw); } catch (_) { return; } }
      handle(data);
    });
    conn.on('close', () => {
      if (!me) return;
      toast('Connection lost — trying to rejoin');
      setTimeout(() => {
        const s = loadSession();
        if (s && s.code) joinRoom(s.code, s.name || name, s.playerId);
      }, 1500);
    });
    conn.on('error', () => toast('Connection problem'));
  });

  peer.on('error', (err) => {
    if (err && err.type === 'peer-unavailable') {
      showHomeError('No room with that code.');
      resetNet();
      return;
    }
    toast('Connection problem — checking again');
  });
}

/* --------------------------------------------------------------- views */

function show(screen) {
  for (const id of ['screen-home', 'screen-lobby', 'screen-game', 'screen-end']) {
    $(id).classList.toggle('hidden', id !== screen);
  }
}

function render() {
  if (!room || !me) return;
  const mine = room.players.find((p) => p.id === (me && me.id));

  if (room.state === 'lobby') {
    show('screen-lobby');
    $('lobbyCode').textContent = room.code;
    $('playerCount').textContent = String(room.players.length);
    renderLobbyPlayers(room.players, mine);
    const isHost = room.hostId === me.id;
    $('hostBar').hidden = !isHost;
    $('guestBar').hidden = isHost;
    $('startBtn').disabled = room.players.length < 2;
    return;
  }

  if (room.state === 'drawing' || room.state === 'reveal') {
    show('screen-game');
    renderGame(room, mine);
    return;
  }

  if (room.state === 'end') {
    show('screen-end');
    renderEnd(room, mine);
  }
}

function renderLobbyPlayers(players, mine) {
  const list = $('lobbyPlayers');
  list.innerHTML = '';
  for (const p of players) {
    const li = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p.color;
    const name = document.createElement('span');
    name.textContent = p.name;
    li.append(dot, name);
    if (mine && p.id === mine.id) {
      const you = document.createElement('span');
      you.className = 'you';
      you.textContent = '(you)';
      li.append(you);
    }
    if (p.id === room.hostId) {
      const crown = document.createElement('span');
      crown.className = 'crown';
      crown.textContent = 'host';
      li.append(crown);
    }
    list.append(li);
  }
}

function renderGame(state, mine) {
  $('roundNow').textContent = String(Math.min(state.round, state.totalRounds));
  $('roundTotal').textContent = String(state.totalRounds);
  $('drawerName').textContent = state.drawerName || '…';

  const isDrawer = state.drawerId && mine && state.drawerId === mine.id;
  const drawing = state.state === 'drawing';

  $('wordBanner').hidden = !(isDrawer && state.word);
  if (isDrawer && state.word) $('wordText').textContent = state.word;

  $('tools').hidden = !(isDrawer && drawing);
  $('guessForm').hidden = !(!isDrawer && drawing);
  $('spectatorNote').hidden = !(isDrawer && drawing);

  const board = $('board');
  board.classList.toggle('locked', !(isDrawer && drawing));

  const reveal = $('revealOverlay');
  if (state.state === 'reveal') {
    reveal.hidden = false;
    $('revealWord').textContent = state.lastWord || '—';
    $('revealWho').textContent = state.winnerName ? state.winnerName + ' got it!' : 'Nobody got it in time.';
  } else {
    reveal.hidden = true;
  }

  const roundKey = `${state.round}-${state.drawerId}`;
  if (roundKey !== lastRoundKey) {
    lastRoundKey = roundKey;
    strokes = (state.strokes || []).slice();
    reindex();
    redraw();
  }

  renderChat(state.chat || []);
  tickTimer();
}

function renderChat(messages) {
  const list = $('chatList');
  list.innerHTML = '';
  for (const m of messages) appendChatRow(list, m);
  list.scrollTop = list.scrollHeight;
}

function appendChatRow(list, m) {
  const li = document.createElement('li');
  if (m.system) {
    li.className = 'sys';
    li.textContent = m.text;
  } else {
    const who = document.createElement('span');
    who.className = 'who';
    who.style.color = m.color || '#fff';
    who.textContent = m.name;
    const text = document.createElement('span');
    text.textContent = m.correct ? ' guessed it! 🎉' : ' ' + m.text;
    if (m.correct) li.className = 'good';
    li.append(who, text);
  }
  list.append(li);
}

function appendChat(m) {
  const list = $('chatList');
  appendChatRow(list, m);
  list.scrollTop = list.scrollHeight;
}

function renderEnd(state, mine) {
  const list = $('finalList');
  list.innerHTML = '';
  state.players.forEach((p, i) => {
    const li = document.createElement('li');
    const rank = document.createElement('span');
    rank.className = 'rank';
    rank.textContent = `${i + 1}.`;
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p.color;
    const name = document.createElement('span');
    name.textContent = p.name + (mine && p.id === mine.id ? ' (you)' : '');
    const pts = document.createElement('span');
    pts.className = 'pts';
    pts.textContent = String(p.score);
    li.append(rank, dot, name, pts);
    list.append(li);
  });
  const isHost = state.hostId === (me && me.id);
  $('endHostBar').hidden = !isHost;
  $('endGuestBar').hidden = isHost;
  $('endSub').textContent = state.players.length ? `Winner: ${state.players[0].name}` : 'Final scores';
}

/* -------------------------------------------------------------- timer */

let timerInterval = null;

function tickTimer() {
  clearInterval(timerInterval);
  const el = $('timerNum');
  const box = $('timer');
  const update = () => {
    if (!room || !room.deadline) { el.textContent = '–'; return; }
    const left = Math.max(0, room.deadline - Date.now());
    el.textContent = String(Math.ceil(left / 1000));
    box.classList.toggle('hot', left <= 3500);
  };
  update();
  timerInterval = setInterval(update, 100);
}

/* ------------------------------------------------------------- canvas */

const board = $('board');
const ctx = board.getContext('2d');

function resizeCanvas() {
  const rect = board.getBoundingClientRect();
  if (!rect.width) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  if (board.width !== w || board.height !== h) {
    board.width = w;
    board.height = h;
    redraw();
  }
}

function toCanvas(x, y) {
  return [x * board.width, y * board.height];
}

function setupCtx(stroke) {
  ctx.globalCompositeOperation = stroke.eraser ? 'destination-out' : 'source-over';
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = Math.max(1, stroke.width * (board.width / 800));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function drawFrom(stroke, fromIdx) {
  const pts = stroke.points;
  if (!pts || pts.length === 0) return;
  setupCtx(stroke);
  if (pts.length === 1 && fromIdx === 0) {
    const [x, y] = toCanvas(pts[0][0], pts[0][1]);
    ctx.beginPath();
    ctx.arc(x, y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fillStyle = stroke.color;
    ctx.fill();
    return;
  }
  ctx.beginPath();
  const start = Math.max(0, fromIdx - 1);
  const [sx, sy] = toCanvas(pts[start][0], pts[start][1]);
  ctx.moveTo(sx, sy);
  for (let i = start + 1; i < pts.length; i++) {
    const [x, y] = toCanvas(pts[i][0], pts[i][1]);
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function redraw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, board.width, board.height);
  ctx.globalCompositeOperation = 'source-over';
  for (const s of strokes) drawFrom(s, 0);
}

function reindex() {
  strokeIndex = new Map();
  for (const s of strokes) strokeIndex.set(s.sid, s);
}

function normPoint(e) {
  const rect = board.getBoundingClientRect();
  return [
    Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
    Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
  ];
}

function canDraw() {
  return room && room.state === 'drawing' && me && room.drawerId === me.id;
}

board.addEventListener('pointerdown', (e) => {
  if (!canDraw()) return;
  e.preventDefault();
  board.setPointerCapture(e.pointerId);
  const p = normPoint(e);
  sidCounter += 1;
  currentStroke = {
    sid: `s${me.id}-${sidCounter}`,
    color: eraserOn ? '#000000' : currentColor,
    width: currentSize,
    eraser: eraserOn,
    points: [p],
  };
  strokes.push(currentStroke);
  strokeIndex.set(currentStroke.sid, currentStroke);
  drawFrom(currentStroke, 0);
  outbox.push(p);
});

board.addEventListener('pointermove', (e) => {
  if (!currentStroke || !canDraw()) return;
  const p = normPoint(e);
  currentStroke.points.push(p);
  drawFrom({ ...currentStroke, points: [currentStroke.points[currentStroke.points.length - 2], p] }, 0);
  outbox.push(p);
  scheduleFlush();
});

function endStroke() {
  if (!currentStroke) return;
  flush();
  currentStroke = null;
}

board.addEventListener('pointerup', endStroke);
board.addEventListener('pointercancel', endStroke);
board.addEventListener('pointerleave', () => { if (currentStroke) endStroke(); });

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 60);
}

function flush() {
  if (!outbox.length || !currentStroke) return;
  const points = outbox.splice(0, outbox.length);
  send({
    t: 'stroke',
    sid: currentStroke.sid,
    color: currentStroke.color,
    width: currentStroke.width,
    eraser: currentStroke.eraser,
    points,
  });
}

function applyRemoteStroke(stroke) {
  let s = strokeIndex.get(stroke.sid);
  const incoming = stroke.points || [];
  if (!s) {
    s = { sid: stroke.sid, color: stroke.color, width: stroke.width, eraser: stroke.eraser, points: [] };
    strokes.push(s);
    strokeIndex.set(stroke.sid, s);
  }
  const from = s.points.length;
  s.points.push(...incoming);
  drawFrom(s, from);
}

/* --------------------------------------------------------------- tools */

function buildTools() {
  const wrap = $('swatches');
  wrap.innerHTML = '';
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.className = 'swatch' + (c === currentColor ? ' active' : '');
    b.style.background = c;
    b.type = 'button';
    b.addEventListener('click', () => {
      currentColor = c;
      eraserOn = false;
      $('eraserBtn').classList.remove('active');
      buildTools();
    });
    wrap.append(b);
  }
  for (const s of SIZES) {
    const b = document.createElement('button');
    b.className = 'swatch' + (s === currentSize ? ' active' : '');
    b.type = 'button';
    b.style.width = b.style.height = `${20 + s}px`;
    b.style.background = 'rgba(255,255,255,0.14)';
    b.title = `Brush ${s}`;
    b.addEventListener('click', () => { currentSize = s; buildTools(); });
    wrap.append(b);
  }
}

/* -------------------------------------------------------------- events */

$('createBtn').addEventListener('click', () => {
  const name = $('nameInput').value.trim();
  if (!name) return showHomeError('Please enter your name first.');
  hideHomeError();
  hostRoom(name);
});

$('joinBtn').addEventListener('click', () => {
  const name = $('nameInput').value.trim();
  const code = $('codeInput').value.trim().toUpperCase();
  if (!name) return showHomeError('Please enter your name first.');
  if (code.length < 4) return showHomeError('Please enter the room code.');
  hideHomeError();
  joinRoom(code, name, null);
});

$('codeInput').addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});

$('startBtn').addEventListener('click', () => send({ t: 'start' }));
$('againBtn').addEventListener('click', () => send({ t: 'again' }));
$('eraserBtn').addEventListener('click', () => {
  eraserOn = !eraserOn;
  $('eraserBtn').classList.toggle('active', eraserOn);
});
$('undoBtn').addEventListener('click', () => send({ t: 'undo' }));

$('copyCodeBtn').addEventListener('click', () => {
  if (!room) return;
  copyText(room.code, 'Code copied');
});
$('copyLinkBtn').addEventListener('click', () => {
  if (!room) return;
  copyText(`${location.origin}${location.pathname}?code=${room.code}`, 'Invite link copied');
});

$('guessForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('guessInput');
  const text = input.value.trim();
  if (!text) return;
  send({ t: 'chat', text });
  input.value = '';
});

window.addEventListener('beforeunload', (e) => {
  if (mode === 'host' && room && (room.state === 'drawing' || room.state === 'reveal')) {
    e.preventDefault();
    e.returnValue = '';
  }
});

function copyText(text, note) {
  const done = () => toast(note);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(fallback);
  } else fallback();
  function fallback() {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    ta.remove();
    done();
  }
}

function showHomeError(message) {
  const el = $('homeError');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
}

function hideHomeError() {
  const el = $('homeError');
  if (el) el.hidden = true;
}

let toastTimer = null;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

/* ---------------------------------------------------------------- boot */

function boot() {
  buildTools();
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  if (window.ResizeObserver) new ResizeObserver(resizeCanvas).observe(board);

  const params = new URLSearchParams(location.search);
  const urlCode = (params.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (urlCode) $('codeInput').value = urlCode;

  const session = loadSession();
  if (session && session.name) $('nameInput').value = session.name;

  fetch('words.json')
    .then((r) => r.json())
    .then((list) => { WORDS = list; })
    .catch(() => { WORDS = ['Christmas tree', 'snowman', 'candy cane']; });

  // a guest may slip back into the room it was in
  const fresh = session && session.savedAt && Date.now() - session.savedAt < 20 * 60 * 1000;
  if (session && session.code && session.playerId && !session.host && (fresh || session.code === urlCode)) {
    joinRoom(session.code, session.name || 'Player', session.playerId);
  } else if (urlCode) {
    setTimeout(() => $('nameInput').focus(), 200);
  } else {
    $('nameInput').focus();
  }
}

window.addEventListener('error', (e) => { const el = document.getElementById('homeError'); if (el) { el.hidden = false; el.textContent = 'JS: ' + e.message; } });
boot();
