/* Online play: socket plus (un)packing of the opponent's board.
 * Each computer runs its own board; the other side is only a mirror of it. */
(function (root) {
  'use strict';
  const { W, H, TOP, TYPES, ROT } = root.Engine;
  const FIRST_ROW = TOP - 4; // rows above this are never drawn
  const CELLS = [...TYPES, 'G', 'B'];

  let socket = null;

  const num = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
  const int = (v, lo, hi) => Math.floor(num(v, lo, hi));
  const isType = (t) => TYPES.includes(t);
  const point = (p) => [int(p && p[0], 0, W - 1), int(p && p[1], 0, H - 1)];
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

  const Net = {
    // Static hosts such as GitHub Pages cannot run the relay server.
    available: () => /^https?:$/.test(location.protocol) && !location.hostname.endsWith('.github.io'),

    connect(onMessage, onClose) {
      this.close();
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
        let opened = false;
        ws.onopen = () => { opened = true; socket = ws; resolve(); };
        ws.onmessage = (e) => {
          try { onMessage(JSON.parse(e.data)); } catch (err) { console.error(err); }
        };
        ws.onclose = () => {
          if (!opened) return reject(new Error('Could not reach the game server'));
          if (socket === ws) {
            socket = null;
            onClose();
          }
        };
      });
    },

    send(msg) {
      if (socket && socket.readyState === 1) socket.send(JSON.stringify(msg));
    },

    close() {
      const ws = socket;
      socket = null;
      if (ws) ws.close();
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
