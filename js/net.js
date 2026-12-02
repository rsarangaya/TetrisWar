/* Online play: the connection plus (un)packing of the opponent's board.
 * Each computer runs its own board; the other side is only a mirror of it. */
(function (root) {
  'use strict';
  const { W, H, TOP, TYPES, ROT } = root.Engine;
  const FIRST_ROW = TOP - 4; // rows above this are never drawn
  const CELLS = [...TYPES, 'G', 'B'];

  const num = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
  const int = (v, lo, hi) => Math.floor(num(v, lo, hi));
  const isType = (t) => TYPES.includes(t);
  const point = (p) => [int(p && p[0], 0, W - 1), int(p && p[1], 0, H - 1)];
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

  /* The two browsers talk directly over WebRTC, so this works on static hosting.
   * PeerJS's free public service is only used to introduce them by room code.
   * The player who creates the room picks seeds and starts rounds. Judging is not
   * theirs alone: both computers apply the same rule (see Engine.verdict). */
  const LIBRARY = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js';
  const LIBRARY_HASH = 'sha384-x0YgkOr/3UOZP2CRDxGW9e0Q+2Qjyr3uJrm4xU32Y7ZCNAo7Cc7bjhrZMi/dwczu';
  const PREFIX = 'tetriswar-v1-';
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const NO_ROOM = 'No open room with that code';
  const SILENCE_MS = 10000;

  let session = null; // { peer, guests: [{ conn, ... }], host, capacity, bombs, ready, timers }
  let loading = null;

  function loadLibrary() {
    if (root.Peer) return Promise.resolve();
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const tag = document.createElement('script');
        tag.src = LIBRARY;
        tag.integrity = LIBRARY_HASH;
        tag.crossOrigin = 'anonymous';
        tag.onload = resolve;
        tag.onerror = () => {
          loading = null;
          tag.remove();
          reject(new Error('Could not load the online library. Check your connection.'));
        };
        document.head.appendChild(tag);
      });
    }
    return loading;
  }

  /* The room creator is the hub: every other player connects to them, and they pass
   * each player's messages on to the rest. They also start the rounds. Each message
   * carries `from`, the sender's slot (0 is the room creator). */
  function startRound(s) {
    s.started = true;
    s.ready = Array(s.guests.length + 1).fill(false);
    // Time a few round trips to every guest so all clocks can start together.
    for (const g of s.guests) {
      g.trips = [];
      g.timed = false;
      probe(g);
    }
  }

  function probe(g) {
    g.probedAt = performance.now();
    g.conn.send({ t: 'probe' });
  }

  function launch(s) {
    // A start message takes about half a round trip to arrive: the farthest guest
    // gets it at once and nearer ones a little later, so everyone starts together.
    const halves = s.guests.map((g) => Math.min(...g.trips) / 2);
    const wait = Math.min(1000, Math.max(...halves));
    const start = {
      t: 'start', seed: Math.floor(Math.random() * 1e9), bombs: s.bombs, players: s.guests.length + 1,
      avatars: [s.avatar, ...s.guests.map((g) => g.avatar)],
    };
    s.guests.forEach((g, i) => setTimeout(() => {
      if (session === s && g.conn.open) g.conn.send(Object.assign({ host: false, slot: i + 1 }, start));
    }, Math.max(0, wait - halves[i])));
    setTimeout(() => {
      if (session === s) s.onMessage(Object.assign({ host: true, slot: 0 }, start));
    }, wait);
  }

  function end(s, message) {
    if (session !== s) return;
    Net.close();
    s.onMessage(message);
  }

  const sendAll = (s, msg) => {
    for (const g of s.guests) if (g.conn.open) g.conn.send(msg);
  };

  function announce(s) {
    const msg = { t: 'lobby', have: s.guests.filter((g) => g.conn.open).length + 1, need: s.capacity + 1 };
    s.onMessage(msg);
    sendAll(s, msg);
  }

  const GAME_MESSAGES = ['snap', 'ev', 'attack', 'done'];

  // The room creator hears from a player.
  function fromGuest(s, g, slot, msg) {
    if (msg.t === 'hello') {
      g.avatar = typeof msg.avatar === 'string' ? msg.avatar.slice(0, 20) : '';
      return s.onMessage({ t: 'hello', avatar: g.avatar });
    }
    if (msg.t === 'probed') {
      if (g.timed) return undefined;
      g.trips.push(performance.now() - g.probedAt);
      if (g.trips.length < 5) return probe(g);
      g.timed = true;
      return s.guests.every((p) => p.timed) ? launch(s) : undefined;
    }
    if (msg.t === 'rematch') {
      s.ready[slot] = true;
      if (s.ready.every(Boolean)) return startRound(s);
      for (const p of s.guests) if (p !== g && p.conn.open) p.conn.send({ t: 'rematch' });
      return s.onMessage({ t: 'rematch' });
    }
    if (GAME_MESSAGES.includes(msg.t)) {
      msg.from = slot; // set here, so nobody can pose as someone else
      s.onMessage(msg);
      for (const p of s.guests) if (p !== g && p.conn.open) p.conn.send(msg);
    }
    return undefined;
  }

  // A player hears from the room creator.
  function fromHost(s, g, msg) {
    if (msg.t === 'probe') return g.conn.send({ t: 'probed' });
    if (['hello', 'lobby', 'start', 'rematch', ...GAME_MESSAGES].includes(msg.t)) s.onMessage(msg);
    return undefined;
  }

  /* Hook up the data channel to another player. */
  function attach(s, conn) {
    const g = { conn, avatar: '', heard: Date.now(), trips: [], timed: false, probedAt: 0 };
    s.guests.push(g);
    g.lost = () => {
      const i = s.guests.indexOf(g);
      if (session !== s || i < 0) return undefined;
      if (s.host && !s.started) { // someone changed their mind in the lobby
        s.guests.splice(i, 1);
        return announce(s);
      }
      return end(s, { t: 'left' });
    };
    conn.on('open', () => {
      if (session !== s) return;
      clearTimeout(s.deadline);
      g.heard = Date.now();
      conn.send({ t: 'hello', avatar: s.avatar }); // goes out before any round starts
      // A closed tab is not always reported, so everyone keeps saying hello.
      if (!s.pulse) {
        s.pulse = setInterval(() => {
          for (const p of s.guests.slice()) {
            if (Date.now() - p.heard > SILENCE_MS) return p.lost();
            if (p.conn.open) p.conn.send({ t: 'ping' });
          }
          return undefined;
        }, 1000);
      }
      if (s.host) {
        announce(s);
        if (!s.started && s.guests.length === s.capacity && s.guests.every((p) => p.conn.open)) startRound(s);
      }
    });
    conn.on('data', (msg) => {
      if (session !== s || !msg || typeof msg.t !== 'string') return;
      g.heard = Date.now();
      try {
        if (msg.t === 'bye') return g.lost();
        return s.host ? fromGuest(s, g, s.guests.indexOf(g) + 1, msg) : fromHost(s, g, msg);
      } catch (err) {
        console.error(err);
        return undefined;
      }
    });
    conn.on('close', g.lost);
    conn.on('error', g.lost);
  }

  function create(s) {
    const code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
    s.host = true;
    s.peer = new root.Peer(PREFIX + code);
    s.peer.on('open', () => {
      if (session === s && !s.guests.length) s.onMessage({ t: 'room', code });
    });
    s.peer.on('connection', (conn) => {
      if (session !== s || s.guests.length >= s.capacity) return conn.on('open', () => conn.close()); // room is full
      return attach(s, conn);
    });
    s.peer.on('disconnected', () => {
      if (session === s && !s.started && !s.peer.destroyed) s.peer.reconnect();
    });
    s.peer.on('error', (err) => {
      if (session !== s) return;
      if (err.type === 'unavailable-id') { // code already taken, try another
        s.peer.destroy();
        return create(s);
      }
      if (!s.guests.length) end(s, { t: 'error', msg: 'Could not reach the matchmaking service' });
      return undefined;
    });
  }

  function join(s, code) {
    s.peer = new root.Peer();
    s.deadline = setTimeout(() => end(s, { t: 'error', msg: 'Could not connect to that room' }), 20000);
    s.peer.on('open', () => {
      if (session === s && !s.guests.length) {
        attach(s, s.peer.connect(PREFIX + code, { reliable: true, serialization: 'json' }));
      }
    });
    s.peer.on('error', (err) => {
      if (session !== s) return;
      if (err.type === 'peer-unavailable') end(s, { t: 'error', msg: NO_ROOM });
      else if (!s.guests.length || !s.guests[0].conn.open) end(s, { t: 'error', msg: 'Could not reach the matchmaking service' });
    });
  }

  const Net = {
    /* Load the library and get ready; send({t:'create'|'join'}) then opens the room. */
    async connect(onMessage) {
      this.close();
      const s = {
        onMessage, peer: null, guests: [], host: false, bombs: true, capacity: 1, avatar: '',
        started: false, ready: [], pulse: null,
      };
      session = s;
      await loadLibrary();
    },

    send(msg) {
      const s = session;
      if (!s || !root.Peer) return;
      if (msg.t === 'create' || msg.t === 'join') s.avatar = String(msg.avatar || '').slice(0, 20);
      if (msg.t === 'create') {
        s.bombs = msg.bombs !== false;
        s.capacity = msg.triple ? 2 : 1; // players besides the creator
        create(s);
      } else if (msg.t === 'join') {
        join(s, String(msg.code).toUpperCase());
      } else if (s.host) {
        if (msg.t === 'rematch') {
          s.ready[0] = true;
          if (s.ready.every(Boolean)) startRound(s);
          else sendAll(s, msg);
        } else {
          sendAll(s, Object.assign({ from: 0 }, msg));
        }
      } else if (s.guests[0] && s.guests[0].conn.open) {
        s.guests[0].conn.send(msg);
      }
    },

    close() {
      const s = session;
      session = null;
      if (!s) return;
      clearInterval(s.pulse);
      clearTimeout(s.deadline);
      sendAll(s, { t: 'bye' });
      // Give the goodbye a moment to leave before tearing the connection down.
      if (s.peer) setTimeout(() => s.peer.destroy(), 200);
    },

    pack(game) {
      let grid = '';
      for (let y = FIRST_ROW; y < H; y++) for (let x = 0; x < W; x++) grid += game.grid[y][x] || '.';
      const p = game.piece;
      return {
        grid,
        piece: p ? [p.type, p.rot, p.x, p.y] : null,
        hold: game.holdType,
        held: game.holdUsed,
        next: game.queue.slice(0, 5),
        pending: game.pending.map((g) => [g.n, Math.round(g.age)]),
        shield: game.shield,
        lock: Math.round(game.lockAcc || 0),
      };
    },

    unpack(mirror, s) {
      if (!s || typeof s.grid !== 'string' || s.grid.length !== (H - FIRST_ROW) * W) return;
      for (let i = 0; i < s.grid.length; i++) {
        const c = s.grid[i];
        mirror.grid[FIRST_ROW + Math.floor(i / W)][i % W] = CELLS.includes(c) ? c : 0;
      }
      const p = s.piece;
      mirror.piece = null;
      if (Array.isArray(p) && isType(p[0])) {
        const piece = { type: p[0], rot: int(p[1], 0, 3), x: int(p[2], -3, W), y: int(p[3], 0, H - 1) };
        const inside = ROT[piece.type][piece.rot].every(([cx, cy]) =>
          piece.x + cx >= 0 && piece.x + cx < W && piece.y + cy < H);
        if (inside) mirror.piece = piece;
      }
      mirror.holdType = isType(s.hold) ? s.hold : null;
      mirror.holdUsed = !!s.held;
      const next = list(s.next, 5).filter(isType);
      if (next.length === 5) mirror.queue = next;
      mirror.pending = list(s.pending, 40).map((g) => ({ n: int(g[0], 0, 40), age: num(g[1], 0, 1e7) }));
      mirror.shield = int(s.shield, 0, 15);
      mirror.lockAcc = num(s.lock, 0, 1000);
    },

    /* Events from the other computer only drive effects; clamp what they carry. */
    cleanEvent(e) {
      if (!e) return null;
      switch (e.type) {
        case 'harddrop':
          if (!isType(e.piece)) return null;
          return { type: e.type, piece: e.piece, dist: int(e.dist, 0, H), cells: list(e.cells, 4).map(point) };
        case 'clear':
          return {
            type: e.type,
            lines: int(e.lines, 0, 4), det: int(e.det, 0, 20), b2b: !!e.b2b, perfect: !!e.perfect,
            tspin: e.tspin === 'full' || e.tspin === 'mini' ? e.tspin : null,
            combo: int(e.combo, -1, 40), attack: int(e.attack, 0, 60), sent: 0, cancelled: int(e.cancelled, 0, 60),
            bombCells: list(e.bombCells, 20).map(point),
            removed: list(e.removed, 20).map((r) => ({
              y: int(r.y, 0, H - 1), bomb: !!r.bomb,
              cells: list(r.cells, W).map((c) => (CELLS.includes(c) ? c : 0)),
            })),
          };
        case 'garbage':
        case 'shield':
          return { type: e.type, n: int(e.n, 0, 20) };
        case 'ko':
          return { type: e.type };
        default:
          return null;
      }
    },
  };

  root.Net = Net;
})(window);
