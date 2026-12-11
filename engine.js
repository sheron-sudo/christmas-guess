'use strict';

/**
 * Doodle Drama — host-side game engine.
 * Runs in the tab of the player who created the room. Every other player is a
 * WebRTC data connection to this tab, so the host tab is the "server".
 */
(function () {
  const MAX_PLAYERS = 30;
  const SELECT_MS = 3200;
  const RESULT_MS = 7000;
  const COLORS = [
    '#ff6b6b', '#ffd166', '#4dd4ac', '#5aa9ff', '#c39bff', '#ff9f43',
    '#7ce07c', '#4dd6c1', '#ff8fcf', '#9be36b', '#f4a261', '#a5b4fc',
    '#ffb4a2', '#8ee3a1', '#f7a1c4', '#9ad0ff',
  ];

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function cleanName(raw, fallback) {
    const name = String(raw || '').replace(/[\u0000-\u001f<>&"']/g, '').trim().slice(0, 18);
    return name || fallback || 'Player';
  }

  function normalize(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let prev = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(
          prev[j] + 1,
          cur[j - 1] + 1,
          prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
        );
      }
      prev = cur;
    }
    return prev[b.length];
  }

  function maskWord(word) {
    const chars = Array.from(String(word || ''));
    const letters = [];
    chars.forEach((c, i) => { if (/[a-zA-Z0-9]/.test(c)) letters.push(i); });
    if (!letters.length) return String(word || '');
    const first = letters[0];
    const last = letters[letters.length - 1];
    return chars
      .map((c, i) => {
        if (i === first || i === last) return c;
        if (/[a-zA-Z0-9]/.test(c)) return '_';
        return c;
      })
      .join(' ');
  }

  function clampInt(value, min, max, fallback) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function sanitizeSettings(raw, base) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const mode = src.mode === 'teams' ? 'teams' : 'ffa';
    const settings = {
      drawSeconds: clampInt(src.drawSeconds, 10, 60, base.drawSeconds),
      guessSeconds: clampInt(src.guessSeconds, 15, 120, base.guessSeconds),
      rounds: clampInt(src.rounds, 2, 50, base.rounds),
      mode,
      teamCount: mode === 'teams' ? clampInt(src.teamCount, 2, 4, base.teamCount) : 0,
      allowRepeat: !!src.allowRepeat,
      showLive: !!src.showLive,
      teamNames: Array.isArray(src.teamNames) ? src.teamNames.slice(0, 4).map((n, i) => cleanName(n, 'Team ' + (i + 1))) : null,
    };
    if (settings.mode === 'teams' && settings.teamNames) settings.teamNames = settings.teamNames.slice(0, settings.teamCount);
    return settings;
  }

  function createEngine(words, emitToHost) {
    let room = null;
    let seq = 0;

    function nextId() {
      seq += 1;
      return 'p' + seq.toString(36) + Math.random().toString(36).slice(2, 6);
    }

    function send(player, payload) {
      if (!player) return;
      if (player.isHost) return emitToHost(payload);
      if (player.conn && player.conn.open) {
        try {
          player.conn.send(JSON.stringify(payload));
        } catch (_) { /* connection dropped mid-send */ }
      }
    }

    function broadcast(payload) {
      for (const p of room.players.values()) send(p, payload);
    }

    function connected(p) {
      return p && (p.isHost || (p.conn && p.conn.open));
    }

    function playersInGame() {
      return [...room.players.values()].filter(connected);
    }

    function playerList() {
      return [...room.players.values()]
        .map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          score: p.score,
          team: p.team,
          connected: connected(p),
          isHost: p.id === room.hostId,
        }))
        .sort((a, b) => (a.team - b.team) || b.score - a.score || a.name.localeCompare(b.name));
    }

    function drawerNames() {
      return room.drawerIds.map((id) => (room.players.get(id) || {}).name).filter(Boolean);
    }

    function stateFor(player, withOps) {
      const isDrawer = room.drawerIds.indexOf(player.id) >= 0;
      const showWord = isDrawer && (room.phase === 'draw' || room.phase === 'guess');
      const state = {
        t: 'state',
        code: room.code,
        hostId: room.hostId,
        phase: room.phase,
        settings: room.settings,
        players: playerList(),
        teams: room.teams.map((t) => ({ name: t.name, score: t.score })),
        round: room.round,
        totalRounds: room.totalRounds,
        drawers: room.drawerIds,
        drawerNames: drawerNames(),
        roundKey: room.roundKey,
        remainMs: room.phaseEndsAt ? Math.max(0, room.phaseEndsAt - Date.now()) : 0,
        phaseMs: room.phaseMs,
        word: showWord ? room.word : null,
        mask: (room.phase === 'draw' || room.phase === 'guess') && room.word ? maskWord(room.word) : '',
        germanHelp: !!(room.roundData && room.roundData.german),
        wordLetters: room.word ? room.word.replace(/[^a-zA-Z0-9]/g, '').length : 0,
        lastWord: room.phase === 'reveal' && room.results ? room.results.word : null,
        results: room.phase === 'reveal' || room.phase === 'end' ? room.results : null,
        guessLog: room.guessLog,
        opsVersion: room.ops.reduce((n, list) => n + list.length, 0),
      };
      if (withOps) state.ops = room.ops;
      return state;
    }

    function broadcastState(opts) {
      for (const p of room.players.values()) send(p, stateFor(p, opts && opts.ops));
    }

    /* ------------------------------------------------------------ timers */

    function setPhase(phase, ms, fn) {
      clearTimeout(room.timer);
      room.phase = phase;
      room.phaseMs = ms;
      room.phaseEndsAt = ms ? Date.now() + ms : 0;
      room.timer = ms ? setTimeout(() => { room.timer = null; fn(); }, ms) : null;
    }

    function clearTimer() {
      clearTimeout(room.timer);
      room.timer = null;
      room.phaseEndsAt = 0;
      room.phaseMs = 0;
    }

    /* ------------------------------------------------------------- lobby */

    function resetForLobby() {
      clearTimer();
      room.phase = 'lobby';
      room.round = 0;
      room.totalRounds = 0;
      room.drawerIds = [];
      room.word = null;
      room.results = null;
      room.guessLog = [];
      room.ops = [[], [], [], []];
      room.roundKey = 'lobby';
      room.queues = null;
      for (const p of room.players.values()) p.score = 0;
      for (const t of room.teams) t.score = 0;
      broadcastState();
    }

    function create(code, hostName, settings) {
      const host = {
        id: nextId(), name: cleanName(hostName, 'Host'), color: COLORS[0],
        score: 0, team: 0, isHost: true, conn: null,
      };
      const base = { drawSeconds: 30, guessSeconds: 60, rounds: 6, teamCount: 2, allowRepeat: false, showLive: false, teamNames: null };
      const s = sanitizeSettings(settings, base);
      if (s.mode === 'teams') {
        const names = (s.teamNames || ['Team 1', 'Team 2', 'Team 3', 'Team 4']).slice(0, s.teamCount);
        while (names.length < s.teamCount) names.push('Team ' + (names.length + 1));
        s.teamNames = names;
      }
      room = {
        code,
        hostId: host.id,
        players: new Map([[host.id, host]]),
        teams: s.mode === 'teams' ? s.teamNames.map((name) => ({ name, score: 0 })) : [],
        settings: s,
        phase: 'lobby',
        round: 0,
        totalRounds: 0,
        drawerIds: [],
        word: null,
        results: null,
        guessLog: [],
        ops: [[], [], [], []],
        roundKey: 'lobby',
        phaseEndsAt: 0,
        phaseMs: 0,
        timer: null,
        deck: [],
        queues: null,
        roundData: null,
      };
      broadcastState();
      return host;
    }

    function join(conn, data) {
      if (data.playerId && room.players.has(data.playerId)) {
        const player = room.players.get(data.playerId);
        if (player.conn && player.conn !== conn) {
          try { player.conn.close(); } catch (_) { /* ignore */ }
        }
        player.conn = conn;
        conn.__playerId = player.id;
        send(player, { t: 'hello', playerId: player.id, code: room.code, isHost: false });
        broadcastState();
        return;
      }

      if (room.phase !== 'lobby') {
        send({ conn, isHost: false }, { t: 'error', message: 'That game already started. Ask for a new room code.' });
        return;
      }
      if (room.players.size >= MAX_PLAYERS) {
        send({ conn, isHost: false }, { t: 'error', message: 'This room is full.' });
        return;
      }

      const used = new Set([...room.players.values()].map((p) => p.color));
      const color = COLORS.find((c) => !used.has(c)) || COLORS[room.players.size % COLORS.length];
      let team = 0;
      if (room.settings.mode === 'teams') {
        const counts = room.teams.map(() => 0);
        for (const p of room.players.values()) if (p.team >= 0 && p.team < counts.length) counts[p.team] += 1;
        team = counts.indexOf(Math.min(...counts));
      }
      const player = { id: nextId(), name: cleanName(data.name, 'Player ' + (room.players.size + 1)), color, score: 0, team, isHost: false, conn };
      room.players.set(player.id, player);
      conn.__playerId = player.id;
      send(player, { t: 'hello', playerId: player.id, code: room.code, isHost: false });
      broadcastState({ ops: true });
    }

    /* ------------------------------------------------------------- setup */

    function updateSettings(player, settings) {
      if (!player || player.id !== room.hostId) return;
      if (room.phase !== 'lobby') return;
      const prev = room.settings;
      const next = sanitizeSettings(settings, prev);
      const modeChanged = next.mode !== prev.mode;
      const countChanged = next.mode === 'teams' && next.teamCount !== room.teams.length;
      if (modeChanged || countChanged) {
        const fallback = (prev.teamNames && prev.teamNames.length ? prev.teamNames : ['Team 1', 'Team 2', 'Team 3', 'Team 4']);
        const names = (next.teamNames || fallback).slice(0, next.teamCount);
        while (names.length < next.teamCount) names.push('Team ' + (names.length + 1));
        room.teams = next.mode === 'teams' ? names.map((name) => ({ name, score: 0 })) : [];
        playersInGame().forEach((p, i) => {
          p.team = next.mode === 'teams' ? i % room.teams.length : 0;
        });
      } else if (next.mode === 'teams' && next.teamNames) {
        next.teamNames.forEach((name, i) => { if (room.teams[i]) room.teams[i].name = name; });
      }
      if (next.mode === 'teams') next.teamNames = room.teams.map((t) => t.name);
      room.settings = next;
      broadcastState();
    }

    function updateName(player, name) {
      if (!player || room.phase !== 'lobby') return;
      player.name = cleanName(name, player.name);
      broadcastState();
    }

    function setTeam(player, team) {
      if (!player || room.phase !== 'lobby' || room.settings.mode !== 'teams') return;
      const index = clampInt(team, 0, room.teams.length - 1, player.team);
      player.team = index;
      broadcastState();
    }

    function assignPlayerToTeam(hostPlayer, targetId, team) {
      if (!hostPlayer || hostPlayer.id !== room.hostId || room.phase !== 'lobby') return;
      const target = room.players.get(targetId);
      const host = room.hostId;
      if (target && room.settings.mode === 'teams') {
        target.team = clampInt(team, 0, room.teams.length - 1, target.team);
        broadcastState();
      }
    }

    function renameTeam(hostPlayer, index, name) {
      if (!hostPlayer || hostPlayer.id !== room.hostId || room.phase !== 'lobby') return;
      if (room.settings.mode !== 'teams') return;
      const t = room.teams[index];
      if (!t) return;
      t.name = cleanName(name, t.name);
      room.settings.teamNames = room.teams.map((x) => x.name);
      broadcastState();
    }

    /* ------------------------------------------------------------ rounds */

    function buildQueues() {
      const ffa = shuffle(playersInGame().map((p) => p.id));
      const teams = room.teams.map((_, ti) => shuffle(playersInGame().filter((p) => p.team === ti).map((p) => p.id)));
      return { ffa, teams };
    }

    function pickOne(queue, connectedIds) {
      for (let guard = 0; guard < queue.length + 2; guard++) {
        if (!queue.length) return null;
        const id = queue.shift();
        if (connectedIds.has(id)) return id;
      }
      return null;
    }

    function chooseDrawers() {
      const live = new Set(playersInGame().map((p) => p.id));
      if (!live.size) return [];
      if (room.settings.mode === 'teams') {
        const ids = [];
        room.teams.forEach((_, ti) => {
          const pool = [...live].filter((id) => (room.players.get(id) || {}).team === ti);
          if (!pool.length) return;
          if (room.settings.allowRepeat || !room.queues.teams[ti] || !room.queues.teams[ti].filter((id) => live.has(id)).length) {
            room.queues.teams[ti] = shuffle(pool);
          }
          const id = pickOne(room.queues.teams[ti], live) || pool[Math.floor(Math.random() * pool.length)];
          ids.push(id);
        });
        return ids;
      }
      if (room.settings.allowRepeat) {
        const pool = [...live];
        return [pool[Math.floor(Math.random() * pool.length)]];
      }
      if (!room.queues.ffa || !room.queues.ffa.filter((id) => live.has(id)).length) {
        room.queues.ffa = shuffle([...live]);
        if (room.queues.ffa.length > 1 && room.queues.ffa[0] === room.lastDrawerId) {
          room.queues.ffa.push(room.queues.ffa.shift());
        }
      }
      const id = pickOne(room.queues.ffa, live) || [...live][0];
      return [id];
    }

    function startGame(player) {
      if (!player || player.id !== room.hostId) return;
      if (room.phase !== 'lobby' && room.phase !== 'end') return;
      const live = playersInGame();
      if (!live.length) return;
      for (const p of room.players.values()) p.score = 0;
      for (const t of room.teams) t.score = 0;
      room.totalRounds = room.settings.rounds;
      room.round = 0;
      room.deck = shuffle(words.filter((w) => typeof w === 'string' && w.trim()));
      room.queues = buildQueues();
      room.lastDrawerId = null;
      nextRound();
    }

    function nextRound() {
      clearTimer();
      room.round += 1;
      if (room.round > room.totalRounds) return endGame();
      if (room.settings.mode === 'teams' && playersInGame().length < 1) return endGame();

      room.ops = [[], [], [], []];
      room.guessLog = [];
      room.results = null;
      if (!room.deck.length) room.deck = shuffle(words.slice());
      room.word = room.deck.pop();
      room.drawerIds = chooseDrawers();
      if (!room.drawerIds.length) return endGame();
      room.lastDrawerId = room.drawerIds[0];
      room.roundKey = 'r' + room.round + '-' + room.drawerIds.join('-');
      room.roundData = { results: [], teamAnswered: room.teams.map(() => false), correctIds: new Set(), drawerBonus: 0, german: false };
      setPhase('select', SELECT_MS, beginDraw);
      broadcastState({ ops: true });
    }

    function beginDraw() {
      setPhase('draw', room.settings.drawSeconds * 1000, beginGuess);
      broadcastState();
    }

    function beginGuess() {
      setPhase('guess', room.settings.guessSeconds * 1000, () => endGuess('time'));
      broadcastState();
    }

    function remainingSeconds() {
      if (!room.phaseEndsAt) return 0;
      return Math.max(0, Math.ceil((room.phaseEndsAt - Date.now()) / 1000));
    }

    function guessStatus(text) {
      const target = normalize(room.word);
      const guess = normalize(text);
      if (!guess) return 'wrong';
      if (guess === target) return 'correct';
      const dist = levenshtein(guess, target);
      if (dist <= 1 && target.length >= 4) return 'correct';
      if (dist <= 3) return 'close';
      if (target.length > 4 && (guess.indexOf(target) >= 0 || target.indexOf(guess) >= 0)) return 'close';
      return 'wrong';
    }

    function submitGuess(player, text) {
      if (!room || room.phase !== 'guess' || !player) return;
      if (room.drawerIds.indexOf(player.id) >= 0) return;
      const raw = String(text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80);
      if (!raw) return;
      const data = room.roundData;
      if (!data || data.correctIds.has(player.id)) return;

      const status = guessStatus(raw);
      const secs = Math.min(room.settings.guessSeconds, remainingSeconds());

      if (status === 'correct') {
        data.correctIds.add(player.id);
        room.guessLog.push({ id: player.id, name: player.name, color: player.color, team: player.team, text: '***', status: 'correct' });
        let delta = 0;
        if (room.settings.mode === 'teams') {
          if (!data.teamAnswered[player.team]) {
            data.teamAnswered[player.team] = true;
            room.teams[player.team].score += secs;
            data.results.push({ playerId: player.id, name: player.name, team: player.team, points: secs, seconds: room.settings.guessSeconds - secs, first: true });
            delta = secs;
          }
        } else {
          player.score += secs;
          data.results.push({ playerId: player.id, name: player.name, team: -1, points: secs, seconds: room.settings.guessSeconds - secs, first: data.results.length === 0 });
          const drawer = room.players.get(room.drawerIds[0]);
          if (drawer) {
            const bonus = Math.floor(secs / (data.german ? 4 : 2));
            drawer.score += bonus;
            data.drawerBonus += bonus;
          }
          delta = secs;
        }
        for (const p of room.players.values()) {
          if (p.id !== player.id) send(p, { t: 'guess', entry: room.guessLog[room.guessLog.length - 1] });
        }
        send(player, { t: 'guess', entry: room.guessLog[room.guessLog.length - 1], self: true });
        broadcastState();
        if (allGuessed()) endGuess('all');
        return;
      }

      const entry = { id: player.id, name: player.name, color: player.color, team: player.team, text: raw.slice(0, 60), status };
      room.guessLog.push(entry);
      if (room.guessLog.length > 240) room.guessLog.shift();
      for (const p of room.players.values()) send(p, { t: 'guess', entry });
    }

    function allGuessed() {
      const data = room.roundData;
      if (!data) return false;
      if (room.settings.mode === 'teams') {
        return data.teamAnswered.every((answered, i) => answered || !playersInGame().some((p) => p.team === i && room.drawerIds.indexOf(p.id) < 0));
      }
      const guessers = playersInGame().filter((p) => room.drawerIds.indexOf(p.id) < 0);
      return guessers.length > 0 && guessers.every((p) => data.correctIds.has(p.id));
    }

    function endGuess(reason) {
      if (room.phase !== 'guess') return;
      clearTimer();
      const data = room.roundData || { results: [], teamAnswered: [], correctIds: new Set(), drawerBonus: 0 };
      if (room.settings.mode === 'teams') {
        let best = 0;
        data.results.forEach((r) => { best = Math.max(best, r.points); });
        if (best > 0) {
          const bonus = Math.floor(best / (data.german ? 4 : 2));
          room.drawerIds.forEach((id) => {
            const drawer = room.players.get(id);
            if (drawer && room.teams[drawer.team]) room.teams[drawer.team].score += bonus;
          });
          data.drawerBonus = bonus;
        }
      }
      const teamTable = room.settings.mode === 'teams'
        ? room.teams.map((t, i) => {
            const hit = data.results.find((r) => r.team === i);
            return { name: t.name, points: hit ? hit.points : 0, guesser: hit ? hit.name : null, seconds: hit ? hit.seconds : null };
          })
        : [];
      room.results = {
        word: room.word,
        results: data.results,
        drawerBonus: data.drawerBonus,
        german: !!data.german,
        drawerIds: room.drawerIds.slice(),
        drawerNames: drawerNames(),
        teams: teamTable,
        mode: room.settings.mode,
      };
      room.phase = 'reveal';
      room.phaseMs = RESULT_MS;
      room.phaseEndsAt = Date.now() + RESULT_MS;
      room.timer = setTimeout(() => { room.timer = null; nextRound(); }, RESULT_MS);
      broadcastState();
    }

    function skip() {
      if (room.phase === 'reveal') {
        clearTimer();
        nextRound();
      }
    }

    function endGame() {
      clearTimer();
      room.phase = 'end';
      room.drawerIds = [];
      room.results = {
        word: room.word,
        mode: room.settings.mode,
        players: playerList(),
        teams: room.teams.map((t, i) => ({ name: t.name, score: t.score, index: i })),
      };
      broadcastState();
    }

    /* ----------------------------------------------------------- actions */

    function handle(msg, player) {
      if (!msg || !room || !player) return;
      switch (msg.t) {
        case 'settings':
          return updateSettings(player, msg.settings);
        case 'name':
          return updateName(player, msg.name);
        case 'team':
          return setTeam(player, msg.team);
        case 'assign':
          return assignPlayerToTeam(player, msg.playerId, msg.team);
        case 'renameTeam':
          return renameTeam(player, msg.index, msg.name);
        case 'start':
          return startGame(player);
        case 'next':
          if (player.id !== room.hostId) return;
          return skip();
        case 'again':
          if (player.id !== room.hostId) return;
          return resetForLobby();
        case 'op': {
          if (room.phase !== 'draw' && room.phase !== 'guess') return;
          if (room.drawerIds.indexOf(player.id) < 0) return;
          const op = msg.op;
          if (!op || typeof op !== 'object') return;
          if (op.kind === 'stroke') {
            const pts = Array.isArray(op.points) ? op.points.slice(0, 600) : [];
            if (!pts.length) return;
            const stroke = {
              kind: 'stroke',
              color: String(op.color || '#111111').slice(0, 9),
              width: Math.max(0.002, Math.min(0.2, Number(op.width) || 0.012)),
              mode: op.mode === 'erase' ? 'erase' : 'draw',
              points: pts.map((p) => [
                Math.round(Number(p[0]) * 10000) / 10000,
                Math.round(Number(p[1]) * 10000) / 10000,
              ]),
            };
            const teamOps = room.ops[player.team] || room.ops[0];
            if (teamOps.length > 3000) teamOps.shift();
            teamOps.push(stroke);
            for (const p of room.players.values()) if (p.id !== player.id) send(p, { t: 'op', team: player.team, op: stroke });
            return;
          }
          if (op.kind === 'snapshot') {
            const data = String(op.data || '');
            if (!data.startsWith('data:image/') || data.length > 900000) return;
            const teamOps = room.ops[player.team] || room.ops[0];
            if (teamOps.length > 3000) teamOps.shift();
            teamOps.push({ kind: 'snapshot', data });
            for (const p of room.players.values()) if (p.id !== player.id) send(p, { t: 'op', team: player.team, op: { kind: 'snapshot', data } });
            return;
          }
          if (op.kind === 'clear') {
            const teamOps = room.ops[player.team] || room.ops[0];
            teamOps.push({ kind: 'clear' });
            for (const p of room.players.values()) if (p.id !== player.id) send(p, { t: 'op', team: player.team, op: { kind: 'clear' } });
            return;
          }
          return;
        }
        case 'undo': {
          if (room.phase !== 'draw' && room.phase !== 'guess') return;
          if (room.drawerIds.indexOf(player.id) < 0) return;
          const teamOps = room.ops[player.team] || room.ops[0];
          teamOps.pop();
          broadcast({ t: 'redraw', team: player.team, ops: teamOps });
          return;
        }
        case 'redrawAll': {
          if (room.drawerIds.indexOf(player.id) < 0) return;
          broadcast({ t: 'redraw', team: player.team, ops: room.ops[player.team] || [] });
          return;
        }
        case 'german': {
          if (room.phase !== 'draw' && room.phase !== 'guess') return;
          if (room.drawerIds.indexOf(player.id) < 0) return;
          if (!room.roundData) return;
          room.roundData.german = !!msg.on;
          broadcastState();
          return;
        }
        case 'guess':
          return submitGuess(player, msg.text);
      }
    }

    function dropConnection(conn) {
      if (!room || !conn.__playerId) return;
      const player = room.players.get(conn.__playerId);
      if (!player || player.conn !== conn) return;
      player.conn = null;
      if (player.id === room.hostId) {
        const next = [...room.players.values()].find((p) => connected(p));
        if (next) room.hostId = next.id;
      }
      if (room.phase !== 'lobby' && room.drawerIds.indexOf(player.id) >= 0) {
        if (room.phase === 'draw') beginGuess();
        else if (room.phase === 'select') nextRound();
      }
      broadcastState();
    }

    return {
      create, join, handle, dropConnection,
      get room() { return room; },
    };
  }

  window.DoodleEngine = { createEngine, normalize, levenshtein, SELECT_MS, RESULT_MS };
})();
