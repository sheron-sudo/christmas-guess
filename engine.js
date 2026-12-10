'use strict';

/**
 * Host-side game engine. Runs in the browser of the player who created the room;
 * every other player is a WebRTC data connection to this tab.
 */
(function () {
  const DRAW_SECONDS = 10;
  const REVEAL_SECONDS = 5;
  const MAX_PLAYERS = 30;
  const COLORS = ['#ff5d5d', '#ffa63d', '#ffe14d', '#7ce07c', '#4dd6c1', '#4db8ff', '#a58cff', '#ff7bd0', '#ff9c73', '#9be36b'];

  function shuffle(list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function normalize(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  }

  function cleanName(raw) {
    const name = String(raw || '').replace(/[\u0000-\u001f<>&"]/g, '').trim().slice(0, 18);
    return name || 'Player';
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
        try { player.conn.send(JSON.stringify(payload)); } catch (e) { /* ignore */ }
      }
    }

    function broadcast(payload) {
      for (const p of room.players.values()) send(p, payload);
    }

    function playerList() {
      return [...room.players.values()]
        .map((p) => ({ id: p.id, name: p.name, color: p.color, score: p.score, connected: p.isHost || (p.conn && p.conn.open), isHost: p.id === room.hostId }))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    }

    function stateFor(player) {
      const drawer = room.players.get(room.drawerId);
      return {
        t: 'state',
        code: room.code,
        state: room.state,
        hostId: room.hostId,
        players: playerList(),
        round: room.round,
        totalRounds: room.totalRounds,
        drawerId: room.drawerId,
        drawerName: drawer ? drawer.name : null,
        deadline: room.deadline,
        seconds: room.state === 'drawing' ? DRAW_SECONDS : REVEAL_SECONDS,
        strokes: room.strokes,
        chat: room.chat,
        word: player && drawer && player.id === room.drawerId ? room.word : null,
        lastWord: room.state === 'reveal' || room.state === 'end' ? room.word : null,
        winnerName: room.winnerName,
      };
    }

    function broadcastState() {
      for (const p of room.players.values()) send(p, stateFor(p));
    }

    /* ------------------------------------------------------------ rounds */

    function resetRoom() {
      room.state = 'lobby';
      room.round = 0;
      room.totalRounds = 0;
      room.order = [];
      room.drawerId = null;
      room.word = null;
      room.winnerName = null;
      room.strokes = [];
      room.chat = [];
      room.deck = [];
      room.deadline = null;
      clearTimeout(room.timer);
      room.timer = null;
    }

    function startGame() {
      const present = [...room.players.values()].filter((p) => p.isHost || (p.conn && p.conn.open));
      if (present.length < 1) return;
      for (const p of room.players.values()) p.score = 0;
      room.deck = shuffle(words);
      room.order = shuffle(present.map((p) => p.id));
      room.totalRounds = room.order.length;
      room.round = 0;
      room.strokes = [];
      room.chat = [];
      room.winnerName = null;
      nextRound();
    }

    function nextRound() {
      clearTimeout(room.timer);
      room.strokes = [];
      room.winnerName = null;
      room.chat = [];

      let guard = 0;
      while (room.round < room.totalRounds && room.order.length) {
        room.drawerId = room.order[room.round % room.order.length];
        const d = room.players.get(room.drawerId);
        if (d && (d.isHost || (d.conn && d.conn.open))) break;
        room.round += 1;
        guard += 1;
        if (guard > 500) break;
      }

      if (room.round >= room.totalRounds || !room.drawerId) return endGame();

      room.round += 1;
      if (!room.deck.length) room.deck = shuffle(words);
      room.word = room.deck.pop();
      room.state = 'drawing';
      room.deadline = Date.now() + DRAW_SECONDS * 1000;
      broadcastState();
      room.timer = setTimeout(() => reveal(null), DRAW_SECONDS * 1000);
    }

    function reveal(winner) {
      if (room.state !== 'drawing') return;
      clearTimeout(room.timer);
      room.state = 'reveal';
      room.winnerName = winner ? winner.name : null;
      room.deadline = Date.now() + REVEAL_SECONDS * 1000;

      if (winner) {
        winner.score += 100;
        const drawer = room.players.get(room.drawerId);
        if (drawer) drawer.score += 25;
        room.chat.push({ system: true, text: winner.name + ' got it!' });
      } else {
        room.chat.push({ system: true, text: 'Nobody got it in time.' });
      }

      broadcastState();
      room.timer = setTimeout(nextRound, REVEAL_SECONDS * 1000);
    }

    function endGame() {
      clearTimeout(room.timer);
      room.state = 'end';
      room.deadline = null;
      room.drawerId = null;
      broadcastState();
    }

    /* ----------------------------------------------------------- actions */

    function create(code, hostName) {
      const host = { id: nextId(), name: cleanName(hostName), color: COLORS[0], score: 0, isHost: true, conn: null };
      room = {
        code, hostId: host.id, players: new Map([[host.id, host]]),
        state: 'lobby', round: 0, totalRounds: 0, order: [], drawerId: null,
        word: null, winnerName: null, strokes: [], chat: [], deck: [], deadline: null, timer: null,
      };
      broadcastState();
      return host;
    }

    function join(conn, data) {
      const name = cleanName(data.name);
      let player = null;

      if (data.playerId && room.players.has(data.playerId)) {
        player = room.players.get(data.playerId);
        if (player.conn && player.conn !== conn) { try { player.conn.close(); } catch (_) {} }
        player.conn = conn;
        conn.__playerId = player.id;
      } else {
        if (room.state !== 'lobby') return send({ conn, isHost: false }, { t: 'error', message: 'That game already started. Ask for a new room.' });
        if (room.players.size >= MAX_PLAYERS) return send({ conn, isHost: false }, { t: 'error', message: 'This room is full.' });
        const used = new Set([...room.players.values()].map((p) => p.color));
        const color = COLORS.find((c) => !used.has(c)) || COLORS[room.players.size % COLORS.length];
        player = { id: nextId(), name, color, score: 0, isHost: false, conn };
        room.players.set(player.id, player);
        conn.__playerId = player.id;
      }

      send(player, { t: 'hello', playerId: player.id, code: room.code, isHost: false });
      broadcastState();
    }

    function handle(msg, player) {
      if (!msg || !room || !player) return;
      switch (msg.t) {
        case 'start':
          if (player.id !== room.hostId) return;
          if (room.state === 'lobby' || room.state === 'end') startGame();
          return;
        case 'again':
          if (player.id !== room.hostId) return;
          resetRoom();
          broadcastState();
          return;
        case 'stroke': {
          if (room.state !== 'drawing' || player.id !== room.drawerId) return;
          const pts = Array.isArray(msg.points) ? msg.points.slice(0, 400) : [];
          if (!pts.length) return;
          const stroke = {
            sid: String(msg.sid || '').slice(0, 24),
            color: String(msg.color || '#ffffff').slice(0, 9),
            width: Math.max(1, Math.min(60, Number(msg.width) || 6)),
            eraser: !!msg.eraser,
            points: pts.map((p) => [Math.round(Number(p[0]) * 1000) / 1000, Math.round(Number(p[1]) * 1000) / 1000]),
          };
          if (room.strokes.length > 4000) room.strokes.shift();
          room.strokes.push(stroke);
          for (const p of room.players.values()) {
            if (p.id !== player.id) send(p, { t: 'stroke', stroke });
          }
          return;
        }
        case 'undo':
          if (room.state !== 'drawing' || player.id !== room.drawerId) return;
          room.strokes.pop();
          broadcast({ t: 'strokes', strokes: room.strokes });
          return;
        case 'chat': {
          const text = String(msg.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120);
          if (!text) return;
          if (room.state === 'drawing' && player.id !== room.drawerId && normalize(text) === normalize(room.word)) {
            room.chat.push({ name: player.name, color: player.color, text: '***', correct: true });
            reveal(player);
            return;
          }
          room.chat.push({ name: player.name, color: player.color, text });
          if (room.chat.length > 200) room.chat.shift();
          broadcast({ t: 'chat', name: player.name, color: player.color, text });
          return;
        }
      }
    }

    function dropConnection(conn) {
      if (!room || !conn.__playerId) return;
      const player = room.players.get(conn.__playerId);
      if (!player || player.conn !== conn) return;
      player.conn = null;
      if (player.id === room.hostId) {
        const next = [...room.players.values()].find((p) => p.conn && p.conn.open);
        if (next) room.hostId = next.id;
      }
      broadcastState();
    }

    return { create, join, handle, dropConnection, get room() { return room; } };
  }

  window.DoodleEngine = { createEngine, DRAW_SECONDS, REVEAL_SECONDS };
})();
