'use strict';

/* ------------------------------------------------------------------ setup */

const $ = (id) => document.getElementById(id);
const ROOM_PREFIX = 'ddx-christmas-';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_KEY = 'doodle-drama-pixel-session';
const BOARD_W = 960;
const BOARD_H = 600;

const PALETTE = [
  '#ffe0e8', '#ffc2d4', '#f59ac2', '#d98ad6', '#b48ae0', '#8f95e8', '#7ab6ea', '#63d8e0',
  '#ff8fa0', '#ff5a78', '#e0387a', '#c02a8a', '#8a3ab0', '#4a4ac0', '#2a6ad0', '#1090b0',
  '#e02a2a', '#ff6a2a', '#ff9a2a', '#ffbe2a', '#ffd94a', '#d8dc3a', '#8ad03a', '#3ab04a',
  '#a02a2a', '#8a4a2a', '#8a6a3a', '#6a5a4a', '#9a9a9a', '#6a6a7a', '#3a3a4a', '#ffffff',
  '#fff5e0', '#ffe0c0', '#f0d0b0', '#d0b0a0', '#b0b0c0', '#9090a0', '#707080', '#101018',
];

const TOOLS = [
  { id: 'pencil', label: 'Pencil', width: 0.006, fixed: '#5a5a68', mode: 'draw', cap: 'round' },
  { id: 'fineliner', label: 'Fineliner', width: 0.0085, fixed: '#20202a', mode: 'draw', cap: 'round' },
  { id: 'marker', label: 'Marker', width: 0.022, fixed: null, mode: 'draw', cap: 'square' },
  { id: 'colorpencil', label: 'Colour pencil', width: 0.011, fixed: null, mode: 'draw', cap: 'round' },
  { id: 'eraser', label: 'Eraser', width: 0.04, fixed: '#ffffff', mode: 'erase', cap: 'square' },
  { id: 'bucket', label: 'Fill', width: 0, fixed: null, mode: 'fill', cap: 'round' },
];

const TOOL_ICONS = {
  pencil: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4L16 5l3 3L8 19z" fill="#e9e2d0" stroke="#1b1a2b" stroke-width="1.6"/><path d="M4 20l1-4 3 3z" fill="#3a3242" stroke="#1b1a2b" stroke-width="1.2"/><path d="M16 5l3 3" stroke="#1b1a2b" stroke-width="1.4"/></svg>',
  fineliner: '<svg viewBox="0 0 24 24"><rect x="10" y="3" width="4" height="12" fill="#2a2a36" stroke="#1b1a2b" stroke-width="1.4"/><path d="M10 15l2 5 2-5z" fill="#1b1a2b"/><rect x="10" y="6" width="4" height="3" fill="#8a8aa0"/></svg>',
  marker: '<svg viewBox="0 0 24 24"><rect x="8" y="4" width="8" height="11" fill="#f2a03a" stroke="#1b1a2b" stroke-width="1.4"/><rect x="8" y="10" width="8" height="5" fill="#c86a20"/><path d="M9 15h6l-3 5z" fill="#3a2a20" stroke="#1b1a2b" stroke-width="1.2"/></svg>',
  colorpencil: '<svg viewBox="0 0 24 24"><path d="M7 21l1-4L17 4l4 4L10 20z" fill="#e05a6a" stroke="#1b1a2b" stroke-width="1.5"/><path d="M17 4l4 4" stroke="#1b1a2b" stroke-width="1.3"/><path d="M7 21l1-4 3 3z" fill="#f4c0a0" stroke="#1b1a2b" stroke-width="1.1"/></svg>',
  eraser: '<svg viewBox="0 0 24 24"><path d="M6 15l8-9 6 4-7 9H8z" fill="#cfe3f4" stroke="#1b1a2b" stroke-width="1.5"/><path d="M11 20h9" stroke="#1b1a2b" stroke-width="1.6"/></svg>',
  bucket: '<svg viewBox="0 0 24 24"><path d="M5 11l7-6 7 6-6 7H9z" fill="#8fd0e8" stroke="#1b1a2b" stroke-width="1.5"/><path d="M19 12c2 2 2 4 1 5s-3 1-3-1 2-4 2-4z" fill="#4a9ad0" stroke="#1b1a2b" stroke-width="1.2"/></svg>',
};

/* ------------------------------------------------------------------ state */

let WORDS = [];
let WORDS_DE = {};
let engine = null;
let hostPlayer = null;
let peer = null;
let conn = null;
let mode = null;          // 'host' | 'guest'
let me = null;            // { id, code, isHost }
let room = null;          // latest state from the host
let boards = [];
let visibleCtx = null;
let tool = 'marker';
let color = '#e02a2a';
let drawing = null;       // active pointer stroke
let lastFlush = 0;
let pendingPoints = [];
let lastPoint = null;
let localDeadline = 0;
let chatEntries = [];
let lastRoundKey = null;
let settingsDraft = null;
let settingsTimer = null;
let joinedCode = null;
let restoreTried = false;
let reconnectTries = 0;
let galleryOpen = false;
let lastPhase = null;
let germanOn = false;

/* --------------------------------------------------------------- session */

function loadSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (_) { return null; } 
}
function saveSession(s) {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (_) { /* ignore */ }
}
function clearSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch (_) { /* ignore */ }
}

/* -------------------------------------------------------------- transport */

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

function hostRoom(name, tries) {
  resetNet();
  mode = 'host';
  const code = randomCode();
  engine = DoodleEngine.createEngine(WORDS, handleMessage);
  peer = new Peer(ROOM_PREFIX + code, { debug: 0 });

  peer.on('open', () => {
    hostPlayer = engine.create(code, name, settingsDraft || undefined);
    me = { id: hostPlayer.id, code, isHost: true };
    joinedCode = code;
    saveSession({ playerId: hostPlayer.id, code, name, host: true });
    room = lastState();
    render();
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
    const type = err && err.type;
    if (type === 'unavailable-id' && (tries || 0) < 5) {
      hostRoom(name, (tries || 0) + 1);
      return;
    }
    if (type === 'peer-unavailable' || type === 'network' || type === 'server-error' || type === 'socket-error') {
      toast('Connection problem — trying again.');
      return;
    }
    toast('The room could not be opened. Check your internet and try again.');
  });
}

function lastState() {
  if (!room) return null;
  return room;
}

function joinRoom(code, name, playerId) {
  resetNet();
  mode = 'guest';
  joinedCode = code;
  peer = new Peer({ debug: 0 });
  let greeted = false;
  const joinTimer = setTimeout(() => {
    if (me) return;
    showHomeError('Cannot reach room ' + code + '. Check the code and your connection, then try again.');
    toast('Could not connect to that room.');
    resetNet();
    setScreen('home');
  }, 12000);

  peer.on('open', () => {
    conn = peer.connect(ROOM_PREFIX + code, { reliable: true });
    conn.on('open', () => {
      conn.send(JSON.stringify({ t: 'join', code, name, playerId: playerId || null }));
    });
    conn.on('data', (raw) => {
      reconnectTries = 0;
      let data = raw;
      if (typeof raw === 'string') { try { data = JSON.parse(raw); } catch (_) { return; } }
      handleMessage(data);
    });
    conn.on('close', () => {
      if (!me) return;
      reconnectTries += 1;
      if (reconnectTries > 5) {
        toast('The host closed the room. Ask for a new room code.');
        resetNet();
        setScreen('home');
        return;
      }
      toast('Connection lost — trying to rejoin.');
      setTimeout(() => {
        const s = loadSession();
        if (s && s.code) joinRoom(s.code, s.name || name, s.playerId);
      }, 1600);
    });
    conn.on('error', () => toast('Connection problem.'));
  });

  peer.on('error', (err) => {
    if (err && err.type === 'peer-unavailable') {
      showHomeError('No room with that code. Check the four letters.');
      resetNet();
      setScreen('home');
      return;
    }
    if (err && err.type === 'network') {
      showHomeError('Network problem. Please try again.');
      return;
    }
  });
}

function resetNet() {
  try { if (conn) conn.close(); } catch (_) { /* ignore */ }
  try { if (peer) peer.destroy(); } catch (_) { /* ignore */ }
  conn = null;
  peer = null;
  engine = null;
  hostPlayer = null;
  mode = null;
  me = null;
  room = null;
  joinedCode = null;
}

/* ----------------------------------------------------------- message bus */

function handleMessage(msg) {
  if (!msg || !msg.t) return;
  switch (msg.t) {
    case 'hello':
      me = { id: msg.playerId, code: msg.code, isHost: msg.isHost };
      if (conn) conn.__greeted = true;
      saveSession({ playerId: msg.playerId, code: msg.code, name: ($('nameInput').value || '').trim(), host: false });
      break;
    case 'state':
      applyState(msg);
      break;
    case 'op':
      applyOp(msg.team || 0, msg.op);
      break;
    case 'redraw':
      redoBoard(msg.team || 0, msg.ops || []);
      break;
    case 'guess':
      addChatEntry(msg.entry);
      break;
    case 'error':
      showHomeError(msg.message);
      toast(msg.message);
      resetNet();
      setScreen('home');
      break;
  }
}

function applyState(state) {
  const prev = room;
  room = state;
  if (!me) me = { id: state.hostId, code: state.code, isHost: true };

  if (state.phase !== lastPhase) {
    lastPhase = state.phase;
  }
  localDeadline = performance.now() + Math.max(0, state.remainMs);

  if (state.roundKey !== lastRoundKey) {
    lastRoundKey = state.roundKey;
    germanOn = false;
    clearAllBoards();
    chatEntries = [];
    if (state.ops) {
      (state.ops || []).forEach((list, team) => {
        if (list && list.length) redoBoard(team, list);
      });
    }
    drawing = null;
  }
  if (state.phase === 'lobby') {
    chatEntries = [];
  }
  if (state.guessLog && state.guessLog.length > chatEntries.length) {
    // sync after reconnect
    chatEntries = state.guessLog.slice();
  }
  render();
}

/* ---------------------------------------------------------------- boards */

function initBoards() {
  boards = [];
  for (let i = 0; i < 4; i++) {
    const c = document.createElement('canvas');
    c.width = BOARD_W;
    c.height = BOARD_H;
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.fillStyle = '#ffffff';
    cx.fillRect(0, 0, BOARD_W, BOARD_H);
    boards.push({ canvas: c, ctx: cx });
  }
  const vis = $('board');
  vis.width = BOARD_W;
  vis.height = BOARD_H;
  visibleCtx = vis.getContext('2d');
  visibleCtx.fillStyle = '#ffffff';
  visibleCtx.fillRect(0, 0, BOARD_W, BOARD_H);
}

function clearAllBoards() {
  for (const b of boards) {
    b.ctx.fillStyle = '#ffffff';
    b.ctx.fillRect(0, 0, BOARD_W, BOARD_H);
  }
}

function normalizeColor(c) {
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c : '#20202a';
}

function paintStroke(ctx, op) {
  const pts = op.points || [];
  if (!pts.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = op.mode === 'erase' ? '#ffffff' : normalizeColor(op.color);
  ctx.lineWidth = Math.max(1, (Number(op.width) || 4) * BOARD_H);
  ctx.beginPath();
  ctx.moveTo(pts[0][0] * BOARD_W, pts[0][1] * BOARD_H);
  if (pts.length === 1) {
    ctx.lineTo(pts[0][0] * BOARD_W + 0.01, pts[0][1] * BOARD_H + 0.01);
  } else {
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0] * BOARD_W, pts[i][1] * BOARD_H);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function applyOp(team, op) {
  if (!op) return;
  const b = boards[team] || boards[0];
  if (!b) return;
  if (op.kind === 'stroke') {
    paintStroke(b.ctx, op);
  } else if (op.kind === 'clear') {
    b.ctx.fillStyle = '#ffffff';
    b.ctx.fillRect(0, 0, BOARD_W, BOARD_H);
  } else if (op.kind === 'snapshot') {
    const img = new Image();
    img.onload = () => {
      b.ctx.fillStyle = '#ffffff';
      b.ctx.fillRect(0, 0, BOARD_W, BOARD_H);
      b.ctx.drawImage(img, 0, 0, BOARD_W, BOARD_H);
    };
    img.src = op.data;
  }
}

function redoBoard(team, ops) {
  const b = boards[team] || boards[0];
  if (!b) return;
  b.ctx.fillStyle = '#ffffff';
  b.ctx.fillRect(0, 0, BOARD_W, BOARD_H);
  for (const op of ops) {
    if (op.kind === 'snapshot') {
      const img = new Image();
      img.src = op.data;
      img.onload = () => b.ctx.drawImage(img, 0, 0, BOARD_W, BOARD_H);
    } else {
      applyOp(team, op);
    }
  }
}

function myTeam() {
  if (!room || !me) return 0;
  const p = room.players.find((x) => x.id === me.id);
  return p ? p.team : 0;
}

function isDrawer() {
  if (!room || !me) return false;
  return (room.drawers || []).indexOf(me.id) >= 0;
}

/* ------------------------------------------------------------------ views */

function setScreen(name) {
  for (const id of ['screen-home', 'screen-lobby', 'screen-game', 'screen-end']) {
    $(id).classList.toggle('hidden', id !== 'screen-' + name);
  }
  if (name !== 'game') {
    document.body.classList.remove('cozy-on');
    if (window.CozyScene) CozyScene.setVisible(false);
  }
  if (name !== 'lobby') {
    document.body.classList.remove('snow-mode');
    $('snowToggle').classList.remove('on');
    $('snowToggle').textContent = 'SNOW PLAYGROUND';
    $('snowHint').hidden = true;
  }
  const interactiveScene = name === 'home' || name === 'lobby';
  if (window.SnowScene) SnowScene.setInteractive(interactiveScene);
  $('sceneShade').classList.toggle('dark', name === 'game' || name === 'end');
}

function render() {
  if (!room) { setScreen('home'); return; }
  if (room.phase === 'lobby') { setScreen('lobby'); renderLobby(); }
  else if (room.phase === 'end') { setScreen('end'); renderEnd(); }
  else { setScreen('game'); renderGame(); }
}

/* ---------------------------------------------------------------- lobby */

function hostSettingsFromControls() {
  return {
    drawSeconds: Number($('drawSeconds').value),
    guessSeconds: Number($('guessSeconds').value),
    rounds: Number($('rounds').value),
    mode: document.querySelector('#modeSeg .active').dataset.mode,
    teamCount: Number(document.querySelector('#teamCountSeg .active').dataset.teams),
    allowRepeat: $('allowRepeat').checked,
    showLive: $('showLive').checked,
  };
}

function renderLobby() {
  $('lobbyCode').textContent = room.code;
  $('playerCount').textContent = String(room.players.length);
  const isHost = me && room.hostId === me.id;

  // controls reflect the room (guests see the host's values)
  const s = room.settings;
  $('drawSeconds').value = s.drawSeconds;
  $('guessSeconds').value = s.guessSeconds;
  $('rounds').value = s.rounds;
  $('drawSecondsVal').textContent = s.drawSeconds + ' s';
  $('guessSecondsVal').textContent = s.guessSeconds + ' s';
  $('roundsVal').textContent = String(s.rounds);
  document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === s.mode));
  document.querySelectorAll('#teamCountSeg button').forEach((b) => b.classList.toggle('active', Number(b.dataset.teams) === (room.teams.length || 2)));
  $('allowRepeat').checked = !!s.allowRepeat;
  $('showLive').checked = !!s.showLive;
  $('teamCountRow').hidden = s.mode !== 'teams';
  $('hostSettings').hidden = !isHost;
  $('guestSetupNote').hidden = isHost;
  $('startBtn').hidden = !isHost;
  $('startHint').hidden = !isHost;

  const count = room.players.length;
  $('roundsHint').textContent = s.mode === 'teams'
    ? 'Each round: one drawer per team, same word.'
    : 'One player draws per round. ' + (count > 1 ? 'With ' + count + ' players and ' + s.rounds + ' rounds everyone draws ' + (s.rounds / count).toFixed(1) + ' times.' : '');

  renderLobbyPlayers(isHost);
  $('lobbyHint').textContent = count < 2 ? 'You can start alone — others can join a new room later.' : 'Share the code or the invite link.';
  $('teamNote').hidden = s.mode !== 'teams';
  if (s.mode === 'teams') {
    $('teamNote').textContent = 'Teams: ' + room.teams.map((t, i) => room.players.filter((p) => p.team === i).length + ' in ' + t.name).join(' · ');
  }
}

function renderLobbyPlayers(isHost) {
  const box = $('lobbyPlayers');
  const s = room.settings;
  box.innerHTML = '';

  const makeRow = (p) => {
    const row = document.createElement('div');
    row.className = 'player-row' + (p.id === me.id ? ' me' : '') + (p.connected ? '' : ' offline');
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = p.color;
    const name = document.createElement('input');
    name.className = 'name-edit';
    name.value = p.name;
    name.maxLength = 18;
    name.disabled = p.id !== me.id || room.phase !== 'lobby';
    name.addEventListener('change', () => send({ t: 'name', name: name.value }));
    name.addEventListener('blur', () => { if (name.value.trim()) send({ t: 'name', name: name.value }); });
    const meta = document.createElement('span');
    meta.className = 'pr-meta';
    meta.textContent = p.isHost ? 'HOST' : (p.connected ? '' : 'away');
    row.appendChild(dot);
    row.appendChild(name);
    row.appendChild(meta);
    if (isHost && s.mode === 'teams' && room.players.length > 1) {
      const mv = document.createElement('button');
      mv.className = 'btn btn-mini move-team';
      mv.textContent = 'TEAM';
      mv.title = 'Move to the next team';
      mv.addEventListener('click', () => send({ t: 'assign', playerId: p.id, team: (p.team + 1) % room.teams.length }));
      row.appendChild(mv);
    }
    return row;
  };

  if (s.mode === 'teams' && room.teams.length) {
    room.teams.forEach((t, i) => {
      const head = document.createElement('div');
      head.className = 'team-head';
      const label = document.createElement('input');
      label.className = 'team-name';
      label.value = t.name;
      label.maxLength = 16;
      label.disabled = !isHost;
      label.addEventListener('change', () => send({ t: 'renameTeam', index: i, name: label.value }));
      head.appendChild(label);
      const score = document.createElement('span');
      score.className = 'team-score';
      score.textContent = (room.players.filter((p) => p.team === i).length) + ' players';
      head.appendChild(score);
      box.appendChild(head);
      const list = document.createElement('div');
      list.className = 'team-list';
      const members = room.players.filter((p) => p.team === i);
      if (!members.length) {
        const empty = document.createElement('p');
        empty.className = 'hint';
        empty.textContent = 'Nobody yet — the host can move players here.';
        list.appendChild(empty);
      }
      members.forEach((p) => list.appendChild(makeRow(p)));
      box.appendChild(list);
    });
    const unassigned = room.players.filter((p) => p.team < 0 || p.team >= room.teams.length);
    unassigned.forEach((p) => box.appendChild(makeRow(p)));
  } else {
    room.players.forEach((p) => box.appendChild(makeRow(p)));
  }
}

/* ----------------------------------------------------------------- game */

function renderGame() {
  const s = room.settings;
  $('roundNow').textContent = String(room.round);
  $('roundTotal').textContent = String(room.totalRounds || s.rounds);
  const drawerLabel = (room.drawerNames || []).join(' & ');
  $('drawerLine').textContent = room.phase === 'select'
    ? drawerLabel + ((room.drawerNames || []).length > 1 ? ' will draw' : ' will draw')
    : drawerLabel + ((room.drawerNames || []).length > 1 ? ' draw' : ' draws');

  const drawer = isDrawer();
  const activeTeam = myTeam();
  const showStage = room.phase !== 'select';
  const watching = room.phase === 'draw' && !drawer && !s.showLive;
  $('screen-game').classList.toggle('watching', watching);
  if (window.SnowScene) SnowScene.setInteractive(watching);
  $('sceneShade').classList.toggle('dark', !watching);
  const showCozy = !watching && room.phase !== 'end';
  document.body.classList.toggle('cozy-on', showCozy);
  if (window.CozyScene) CozyScene.setVisible(showCozy);
  $('watchNote').hidden = !watching;
  if (watching) {
    $('watchNote').textContent = (room.drawerNames || []).join(' & ') + ' is drawing — play in the snow while you wait';
  }
  $('galleryWord').textContent = room.phase === 'guess' ? 'Guess the word in the chat' : '';

  // stage selection overlay
  const selectOpen = room.phase === 'select';
  $('selectOverlay').hidden = !selectOpen;
  if (selectOpen) {
    $('selectName').textContent = (room.drawerNames || []).join(' & ') || '…';
    $('selectKicker').textContent = s.mode === 'teams' ? 'THE TEAMS DRAW WITH THE SAME WORD' : 'NEXT UP';
    $('selectSub').textContent = s.mode === 'teams' ? 'is drawing for their team!' : 'is drawing!';
  }

  // canvas + tools
  const canDraw = drawer && room.phase === 'draw';
  $('toolRail').classList.toggle('disabled', !canDraw);
  $('canvasLock').hidden = room.phase !== 'draw' || drawer;
  if ($('canvasLock').hidden === false) {
    $('lockText').textContent = (room.drawerNames || []).join(' & ') + ' is drawing — watch!';
  }

  // word banner: drawer sees the word, everyone else gets the hangman mask while guessing
  const showWord = drawer && (room.phase === 'draw' || room.phase === 'guess') && room.word;
  const showMask = !drawer && room.phase === 'guess' && room.mask;
  $('wordBanner').hidden = watching || (!showWord && !showMask);
  $('wordKicker').textContent = showWord ? 'DRAW THIS' : 'GUESS THE WORD';
  if (!watching && showWord) {
    const german = germanOn ? (WORDS_DE[room.word] || '') : '';
    $('wordText').textContent = room.word;
    $('wordBlanks').textContent = german ? 'auf Deutsch: ' + german : '';
    $('wordBanner').classList.toggle('with-de', !!german);
  } else if (!watching && showMask) {
    $('wordText').textContent = room.mask;
    $('wordBlanks').textContent = 'guess the word in the chat';
  } else {
    $('wordText').textContent = '';
    $('wordBlanks').textContent = '';
  }

  // German help button (drawer only)
  const canGerman = drawer && (room.phase === 'draw' || room.phase === 'guess') && !!WORDS_DE[room.word];
  $('germanBtn').hidden = !canGerman;
  $('germanBtn').classList.toggle('active', germanOn || !!room.germanHelp);
  $('germanBtn').textContent = (germanOn || room.germanHelp) ? 'DEUTSCH AN (½ PUNKTE)' : 'DEUTSCH';

  // scores strip
  renderChaosBar();

  // chat/guessing
  const canGuess = room.phase === 'guess' && !drawer;
  $('guessInput').disabled = !canGuess;
  $('guessForm').classList.toggle('off', !canGuess);
  $('guessInput').placeholder = canGuess ? 'Type your guess…' : (drawer ? 'You are drawing…' : 'Guessing opens soon…');
  $('guessTimer').textContent = room.phase === 'guess' ? Math.ceil(Math.max(0, localDeadline - performance.now()) / 1000) + ' s' : '—';

  // team gallery
  const wantGallery = s.mode === 'teams' && (room.phase === 'guess' || room.phase === 'reveal');
  $('galleryOverlay').hidden = !wantGallery;
  if (wantGallery) {
    if (!galleryOpen) { galleryOpen = true; renderGallery(); }
  } else {
    galleryOpen = false;
  }
  if (wantGallery) {
    const status = room.results && room.results.teams ? room.results.teams : null;
    const scoreBox = $('galleryScores');
    if (status && room.phase === 'reveal') {
      scoreBox.innerHTML = status.map((t, i) => '<span class="gs" style="border-color:' + teamColor(i) + '">' + escapeHtml(t.name) + ': ' + (t.guesser ? escapeHtml(t.guesser) + ' got it' : 'no guess') + ' +' + t.points + '</span>').join('');
    } else {
      scoreBox.innerHTML = '';
    }
  }

  // result overlay
  const showResult = room.phase === 'reveal' && room.results;
  $('resultOverlay').hidden = !showResult;
  if (showResult) renderResult();

  $('nextBtn').hidden = !(showResult && me && room.hostId === me.id);
  $('nextBtn').onclick = () => send({ t: 'next' });

  renderChat();
  updateTimer();
  if (room.phase === 'select') updateSelectCountdown();
  drawVisible();
  if (wantGallery) paintGallery();
}

function teamColor(i) {
  return ['#ffd166', '#5aa9ff', '#4dd4ac', '#c39bff'][i % 4];
}

function renderChaosBar() {
  const bar = $('chaosBar');
  if (room.settings.mode === 'teams' && room.teams.length) {
    bar.innerHTML = room.teams.map((t, i) =>
      '<span class="chip" style="--c:' + teamColor(i) + '"><b>' + escapeHtml(t.name) + '</b><em>' + t.score + '</em></span>'
    ).join('');
    return;
  }
  const top = room.players.slice().sort((a, b) => b.score - a.score).slice(0, 6);
  bar.innerHTML = top.map((p) =>
    '<span class="chip' + (p.id === me.id ? ' mine' : '') + '" style="--c:' + p.color + '"><b>' + escapeHtml(p.name) + '</b><em>' + p.score + '</em></span>'
  ).join('');
}

function renderChat() {
  const list = $('chatList');
  list.innerHTML = '';
  for (const e of chatEntries) {
    const li = document.createElement('li');
    li.className = 'chat-item ' + (e.status || 'wrong');
    const who = document.createElement('span');
    who.className = 'who';
    who.style.color = e.color || '#fff';
    who.textContent = e.name;
    const txt = document.createElement('span');
    txt.className = 'txt';
    txt.textContent = e.status === 'correct' ? '*** got it! ***' : e.text;
    li.appendChild(who);
    li.appendChild(txt);
    list.appendChild(li);
  }
  list.scrollTop = list.scrollHeight;
}

function addChatEntry(entry) {
  if (!entry) return;
  chatEntries.push(entry);
  if (chatEntries.length > 240) chatEntries.shift();
  renderChat();
  const list = $('chatList');
  list.scrollTop = list.scrollHeight;
}

function renderResult() {
  const r = room.results;
  $('resultWord').textContent = r.word || '—';
  const body = $('resultBody');
  if (r.mode === 'teams' && r.teams) {
    body.innerHTML = '<table class="res-table"><thead><tr><th>TEAM</th><th>GUESSER</th><th>TIME</th><th>POINTS</th></tr></thead><tbody>' +
      r.teams.map((t) => '<tr><td>' + escapeHtml(t.name) + '</td><td>' + (t.guesser ? escapeHtml(t.guesser) : '—') + '</td><td>' + (t.seconds !== null && t.seconds !== undefined ? t.seconds + ' s' : '—') + '</td><td class="pts">+' + t.points + '</td></tr>').join('') +
      '</tbody></table>' +
      (r.drawerBonus ? '<p class="hint">Drawing team bonus: +' + r.drawerBonus + '</p>' : '');
  } else if (r.results && r.results.length) {
    body.innerHTML = '<ul class="res-list">' + r.results.map((x) =>
      '<li><span>' + escapeHtml(x.name) + '</span><span class="hint">' + x.seconds + ' s</span><b class="pts">+' + x.points + '</b></li>'
    ).join('') + '</ul>' +
      (r.drawerBonus ? '<p class="hint">' + escapeHtml((r.drawerNames || []).join(' & ')) + ' gets +' + r.drawerBonus + ' for drawing' + (r.german ? ' (half points — German help was used).' : '.') + '</p>' : '');
  } else {
    body.innerHTML = '<p class="hint">Nobody guessed it in time.</p>';
  }
  const remain = Math.ceil(Math.max(0, localDeadline - performance.now()) / 1000);
  $('resultNext').textContent = remain > 0 ? 'Next round in ' + remain + ' s…' : 'Next round…';
}

function renderGallery() {
  const grid = $('galleryGrid');
  grid.innerHTML = '';
  const teamCount = room.teams.length || room.settings.teamCount || 2;
  for (let i = 0; i < teamCount; i++) {
    const cell = document.createElement('div');
    cell.className = 'g-cell';
    const label = document.createElement('div');
    label.className = 'g-label';
    label.style.borderColor = teamColor(i);
    const dname = (room.players.find((p) => (room.drawers || []).indexOf(p.id) >= 0 && p.team === i) || {}).name || '—';
    label.textContent = room.teams[i].name + ' · ' + dname;
    const cv = document.createElement('canvas');
    cv.width = 480;
    cv.height = 300;
    cv.className = 'g-canvas';
    cell.appendChild(label);
    cell.appendChild(cv);
    grid.appendChild(cell);
  }
  paintGallery();
}

function paintGallery() {
  const canvases = document.querySelectorAll('#galleryGrid .g-canvas');
  canvases.forEach((cv, i) => {
    const cx = cv.getContext('2d');
    cx.fillStyle = '#ffffff';
    cx.fillRect(0, 0, cv.width, cv.height);
    if (boards[i]) cx.drawImage(boards[i].canvas, 0, 0, cv.width, cv.height);
  });
}

/* ------------------------------------------------------------------ draw */

function drawVisible() {
  if (!visibleCtx || !$('board')) return;
  if (!room || (room.phase !== 'draw' && room.phase !== 'guess')) return;
  const team = room.settings.mode === 'teams' ? myTeam() : 0;
  const b = boards[team] || boards[0];
  visibleCtx.fillStyle = '#ffffff';
  visibleCtx.fillRect(0, 0, BOARD_W, BOARD_H);
  if (b) visibleCtx.drawImage(b.canvas, 0, 0);
}

function boardPoint(ev) {
  const rect = $('board').getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height)),
  };
}

function currentTool() {
  return TOOLS.find((t) => t.id === tool) || TOOLS[2];
}

function strokeWidth() {
  return currentTool().width;
}

function strokeColor() {
  const t = currentTool();
  return t.fixed || color;
}

function onBoardDown(ev) {
  if (!room || room.phase !== 'draw' || !isDrawer()) return;
  ev.preventDefault();
  try { $('board').setPointerCapture(ev.pointerId); } catch (_) { /* synthetic or already released pointer */ }
  const p = boardPoint(ev);
  const t = currentTool();
  if (t.mode === 'fill') {
    doFill(p.x * BOARD_W, p.y * BOARD_H, false);
    return;
  }
  drawing = { points: [p], mode: t.mode, color: strokeColor(), width: strokeWidth() };
  pendingPoints = [p];
  lastPoint = p;
  lastFlush = performance.now();
  const ctx = boards[myTeam()].ctx;
  paintStroke(ctx, { kind: 'stroke', points: [[p.x, p.y]], color: drawing.color, width: drawing.width, mode: drawing.mode });
  drawVisible();
  flushStroke(true);
}

function onBoardMove(ev) {
  if (!drawing || !room || room.phase !== 'draw' || !isDrawer()) return;
  ev.preventDefault();
  const p = boardPoint(ev);
  const last = drawing.points[drawing.points.length - 1];
  if (last && Math.hypot(p.x - last.x, p.y - last.y) < 0.002) return;
  drawing.points.push(p);
  pendingPoints.push(p);
  paintStroke(boards[myTeam()].ctx, { kind: 'stroke', points: [[(last || p).x, (last || p).y], [p.x, p.y]], color: drawing.color, width: drawing.width, mode: drawing.mode });
  drawVisible();
  const now = performance.now();
  if (now - lastFlush > 55) {
    lastFlush = now;
    flushStroke(false);
  }
}

function flushStroke(first) {
  if (!drawing || !pendingPoints.length) return;
  const pts = pendingPoints.map((q) => [q.x, q.y]);
  if (!first && lastPoint) pts.unshift([lastPoint.x, lastPoint.y]);
  lastPoint = pendingPoints[pendingPoints.length - 1];
  pendingPoints = [];
  send({ t: 'op', op: { kind: 'stroke', points: pts, color: drawing.color, width: drawing.width, mode: drawing.mode } });
}

function onBoardUp(ev) {
  if (!drawing) return;
  try { $('board').releasePointerCapture(ev.pointerId); } catch (_) { /* ignore */ }
  flushStroke(false);
  drawing = null;
  pendingPoints = [];
  lastPoint = null;
}

function doFill(px, py, wholeBoard) {
  const team = myTeam();
  const b = boards[team];
  const ctx = b.ctx;
  const w = b.canvas.width;
  const h = b.canvas.height;
  if (wholeBoard) {
    ctx.fillStyle = strokeColor();
    ctx.fillRect(0, 0, w, h);
    pushSnapshot(team);
    return;
  }
  const x = Math.max(0, Math.min(w - 1, Math.round(px)));
  const y = Math.max(0, Math.min(h - 1, Math.round(py)));
  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;
  const idx = (y * w + x) * 4;
  const target = [data[idx], data[idx + 1], data[idx + 2]];
  const fill = hexToRgb(strokeColor());
  if (Math.abs(target[0] - fill[0]) < 4 && Math.abs(target[1] - fill[1]) < 4 && Math.abs(target[2] - fill[2]) < 4) return;
  const tol = 26;
  const visited = new Uint8Array(w * h);
  const stack = [y * w + x];
  visited[y * w + x] = 1;
  let guard = 0;
  while (stack.length && guard < w * h) {
    guard += 1;
    const pos = stack.pop();
    const px2 = pos % w;
    const py2 = (pos - px2) / w;
    const i4 = pos * 4;
    if (Math.abs(data[i4] - target[0]) > tol || Math.abs(data[i4 + 1] - target[1]) > tol || Math.abs(data[i4 + 2] - target[2]) > tol) continue;
    data[i4] = fill[0];
    data[i4 + 1] = fill[1];
    data[i4 + 2] = fill[2];
    data[i4 + 3] = 255;
    if (px2 > 0 && !visited[pos - 1]) { visited[pos - 1] = 1; stack.push(pos - 1); }
    if (px2 < w - 1 && !visited[pos + 1]) { visited[pos + 1] = 1; stack.push(pos + 1); }
    if (py2 > 0 && !visited[pos - w]) { visited[pos - w] = 1; stack.push(pos - w); }
    if (py2 < h - 1 && !visited[pos + w]) { visited[pos + w] = 1; stack.push(pos + w); }
  }
  ctx.putImageData(img, 0, 0);
  drawVisible();
  pushSnapshot(team);
}

function hexToRgb(hex) {
  const h = normalizeColor(hex).slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function pushSnapshot(team) {
  const data = boards[team].canvas.toDataURL('image/png');
  send({ t: 'op', op: { kind: 'snapshot', data } });
}

/* ------------------------------------------------------------------ end */

function renderEnd() {
  const isHost = me && room.hostId === me.id;
  $('againBtn').hidden = !isHost;
  $('endGuestBar').hidden = isHost;
  const r = room.results || {};
  const teamMode = room.settings.mode === 'teams';
  const list = teamMode
    ? (r.teams || []).slice().sort((a, b) => b.score - a.score)
    : room.players.slice().sort((a, b) => b.score - a.score).map((p) => ({ name: p.name, score: p.score, color: p.color }));
  $('endListTitle').textContent = teamMode ? 'FINAL TEAM SCORES' : 'FINAL SCORES';
  const podium = $('podium');
  const top = list.slice(0, 3);
  const order = [1, 0, 2];
  podium.innerHTML = order.map((i) => {
    const item = top[i];
    if (!item) return '<div class="podium-col empty"></div>';
    const place = i + 1;
    return '<div class="podium-col place-' + place + '">' +
      '<div class="podium-name">' + escapeHtml(item.name) + '</div>' +
      '<div class="podium-bar"><span>' + item.score + '</span></div>' +
      '<div class="podium-step">' + place + '</div>' +
      '</div>';
  }).join('');

  $('finalList').innerHTML = list.map((p, i) =>
    '<li><span class="rank">' + (i + 1) + '</span><span class="fname">' + escapeHtml(p.name) + '</span><span class="fscore">' + p.score + '</span></li>'
  ).join('');
}

/* ----------------------------------------------------------------- misc */

function showHomeError(text) {
  const el = $('homeError');
  if (!text) { el.hidden = true; el.textContent = ''; return; }
  el.textContent = text;
  el.hidden = false;
}

let toastTimer = null;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function updateTimer() {
  if (!room) return;
  const remain = Math.max(0, localDeadline - performance.now());
  if (room.phase === 'draw' || room.phase === 'guess') {
    $('timerNum').textContent = String(Math.ceil(remain / 1000));
    $('timerBox').classList.toggle('low', remain < 6000 && room.phase === 'draw');
  } else if (room.phase === 'select') {
    $('timerNum').textContent = String(Math.max(1, Math.ceil(remain / 1000)));
    $('timerBox').classList.remove('low');
  } else {
    $('timerNum').textContent = '0';
    $('timerBox').classList.remove('low');
  }
  if (room.phase === 'guess') {
    $('guessTimer').textContent = Math.ceil(remain / 1000) + ' s';
  }
  if (room.phase === 'reveal' && room.results) {
    const r = Math.ceil(remain / 1000);
    $('resultNext').textContent = r > 0 ? 'Next round in ' + r + ' s…' : 'Next round…';
  }
}

function updateSelectCountdown() {
  const remain = Math.max(0, localDeadline - performance.now());
  $('selectCount').textContent = String(Math.max(1, Math.ceil(remain / 1000)));
}

/* ---------------------------------------------------------------- events */

function bind() {
  $('createBtn').addEventListener('click', () => {
    const name = ($('nameInput').value || '').trim() || 'Host';
    showHomeError('');
    hostRoom(name);
  });
  $('joinBtn').addEventListener('click', () => {
    const name = ($('nameInput').value || '').trim() || 'Player';
    const code = ($('codeInput').value || '').trim().toUpperCase();
    if (code.length < 4) { showHomeError('Type the four-letter room code.'); return; }
    showHomeError('');
    joinRoom(code, name);
  });
  $('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });
  $('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('createBtn').click(); });

  $('copyLinkBtn').addEventListener('click', async () => {
    const url = location.origin + location.pathname + '#' + room.code;
    try {
      await navigator.clipboard.writeText(url);
      toast('Invite link copied: ' + url);
    } catch (_) {
      toast('Invite link: ' + url);
    }
  });

  $('snowToggle').addEventListener('click', () => {
    const on = !$('snowToggle').classList.contains('on');
    $('snowToggle').classList.toggle('on', on);
    $('snowToggle').textContent = on ? 'BACK TO ROOM' : 'SNOW PLAYGROUND';
    document.body.classList.toggle('snow-mode', on);
    $('snowHint').hidden = !on;
    SnowScene.setInteractive(true);
  });

  $('leaveBtn').addEventListener('click', () => {
    resetNet();
    clearSession();
    location.href = location.origin + location.pathname;
  });

  $('startBtn').addEventListener('click', () => send({ t: 'start' }));
  $('againBtn').addEventListener('click', () => send({ t: 'again' }));

  // host settings
  const pushSettings = () => {
    const s = hostSettingsFromControls();
    settingsDraft = s;
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => send({ t: 'settings', settings: s }), 120);
  };
  ['drawSeconds', 'guessSeconds', 'rounds', 'allowRepeat', 'showLive'].forEach((id) => {
    $(id).addEventListener('input', () => {
      $('drawSecondsVal').textContent = $('drawSeconds').value + ' s';
      $('guessSecondsVal').textContent = $('guessSeconds').value + ' s';
      $('roundsVal').textContent = $('rounds').value;
      pushSettings();
    });
  });
  document.querySelectorAll('#modeSeg button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#modeSeg button').forEach((x) => x.classList.toggle('active', x === b));
    $('teamCountRow').hidden = b.dataset.mode !== 'teams';
    pushSettings();
  }));
  document.querySelectorAll('#teamCountSeg button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#teamCountSeg button').forEach((x) => x.classList.toggle('active', x === b));
    pushSettings();
  }));
  document.querySelectorAll('[data-rounds]').forEach((b) => b.addEventListener('click', () => {
    const input = $('rounds');
    input.value = String(Math.max(2, Math.min(50, Number(input.value) + Number(b.dataset.rounds))));
    $('roundsVal').textContent = input.value;
    pushSettings();
  }));

  // drawing
  const board = $('board');
  board.addEventListener('pointerdown', onBoardDown);
  board.addEventListener('pointermove', onBoardMove);
  board.addEventListener('pointerup', onBoardUp);
  board.addEventListener('pointercancel', onBoardUp);
  board.addEventListener('pointerleave', (e) => { if (drawing) onBoardUp(e); });

  // tools
  const toolList = $('toolList');
  TOOLS.forEach((t) => {
    const btn = document.createElement('button');
    btn.className = 'tool-btn';
    btn.dataset.tool = t.id;
    btn.title = t.label;
    btn.innerHTML = TOOL_ICONS[t.id] || '';
    btn.addEventListener('click', () => selectTool(t.id));
    toolList.appendChild(btn);
  });
  const pal = $('palette');
  PALETTE.forEach((c) => {
    const sw = document.createElement('button');
    sw.className = 'swatch';
    sw.style.background = c;
    sw.dataset.color = c;
    sw.addEventListener('click', () => {
      color = c;
      const t = currentTool();
      if (t.id === 'pencil' || t.id === 'fineliner' || t.id === 'eraser') selectTool('marker');
      document.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('active', x.dataset.color === c));
    });
    pal.appendChild(sw);
  });
  selectTool('marker');

  $('germanBtn').addEventListener('click', () => {
    if (!isDrawer() || germanOn) return;
    if (!WORDS_DE[room.word]) return;
    germanOn = true;
    send({ t: 'german', on: true });
    renderGame();
  });

  $('bgFillBtn').addEventListener('click', () => {
    if (!isDrawer() || room.phase !== 'draw') return;
    doFill(0, 0, true);
  });
  $('undoBtn').addEventListener('click', () => {
    if (!isDrawer()) return;
    send({ t: 'undo' });
  });
  $('clearBtn').addEventListener('click', () => {
    if (!isDrawer() || room.phase !== 'draw') return;
    send({ t: 'op', op: { kind: 'clear' } });
  });

  // guessing
  $('guessForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('guessInput');
    const text = input.value.trim();
    if (!text) return;
    send({ t: 'guess', text });
    input.value = '';
  });

  window.addEventListener('hashchange', tryHashJoin);
}

function selectTool(id) {
  tool = id;
  document.querySelectorAll('.tool-btn[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === id));
}

function tryHashJoin() {
  const code = (location.hash || '').replace('#', '').trim().toUpperCase();
  if (code.length !== 4 || room || mode) return;
  $('codeInput').value = code;
  const saved = loadSession();
  if (saved && saved.name) {
    $('nameInput').value = saved.name;
    showHomeError('');
    setTimeout(() => {
      if (!room && !mode) joinRoom(code, saved.name);
    }, 500);
  } else {
    if (!$('nameInput').value) $('nameInput').focus();
    showHomeError('Room ' + code + ' — type your name and tap Join.');
  }
}

/* ------------------------------------------------------------------ boot */

async function boot() {
  initBoards();
  SnowScene.init($('scene'), toast);
  CozyScene.init($('cozy'));
  bind();

  try {
    const res = await fetch('words.json?x=' + Date.now());
    WORDS = await res.json();
  } catch (_) {
    WORDS = ['snowman', 'reindeer', 'stocking', 'candy cane', 'fireplace', 'mistletoe', 'sled', 'wreath'];
  }
  try {
    const resDe = await fetch('words-de.json?x=' + Date.now());
    WORDS_DE = await resDe.json();
  } catch (_) {
    WORDS_DE = {};
  }
  if (!Array.isArray(WORDS) || !WORDS.length) WORDS = ['snowman'];

  const s = loadSession();
  if (s && s.name) $('nameInput').value = s.name;
  tryHashJoin();

  setInterval(() => {
    updateTimer();
    if (room && room.phase === 'select') updateSelectCountdown();
    if (room && (room.phase === 'draw' || room.phase === 'guess')) drawVisible();
  }, 100);
}

document.addEventListener('DOMContentLoaded', boot);
