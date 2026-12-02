/* Rules engine. No DOM, so it runs in the browser and in Node tests. */
(function (root) {
  'use strict';

  const W = 10, H = 40, VIS = 20, TOP = H - VIS; // rows >= TOP are visible

  const SHAPES = {
    I: { size: 4, cells: [[0, 1], [1, 1], [2, 1], [3, 1]] },
    O: { size: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
    T: { size: 3, cells: [[1, 0], [0, 1], [1, 1], [2, 1]] },
    S: { size: 3, cells: [[1, 0], [2, 0], [0, 1], [1, 1]] },
    Z: { size: 3, cells: [[0, 0], [1, 0], [1, 1], [2, 1]] },
    J: { size: 3, cells: [[0, 0], [0, 1], [1, 1], [2, 1]] },
    L: { size: 3, cells: [[2, 0], [0, 1], [1, 1], [2, 1]] },
  };
  const TYPES = Object.keys(SHAPES);

  const ROT = {};
  for (const t of TYPES) {
    const { size, cells } = SHAPES[t];
    ROT[t] = [cells];
    for (let r = 1; r < 4; r++) {
      ROT[t].push(t === 'O' ? cells : ROT[t][r - 1].map(([x, y]) => [size - 1 - y, x]));
    }
  }

  // SRS kick data, written with +y = up (as usually published); flipped on use.
  const KICK_JLSTZ = {
    '01': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '10': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '12': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '21': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '23': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '32': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '30': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '03': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  };
  const KICK_I = {
    '01': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '10': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '12': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
    '21': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '23': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '32': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '30': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '03': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  };

  /* Lines-sent values follow the community wiki tables for Tetris Battle. */
  const ATTACK = {
    none: [0, 0, 1, 2, 4],
    full: [0, 2, 4, 6],
    mini: [0, 1, 2],
    b2bTetris: 6,
    b2bFull: [0, 3, 6, 9],
    b2bMini: [0, 2, 3],
    perfect: 10,
  };
  const comboBonus = (c) => (c <= 0 ? 0 : Math.min(4, Math.ceil(c / 2)));

  function attackFor(lines, tspin, b2b) {
    if (!lines) return 0;
    if (tspin === 'full') return (b2b ? ATTACK.b2bFull : ATTACK.full)[lines] || 0;
    if (tspin === 'mini') return (b2b ? ATTACK.b2bMini : ATTACK.mini)[lines] || 0;
    if (lines === 4 && b2b) return ATTACK.b2bTetris;
    return ATTACK.none[lines];
  }

  /* Milliseconds per row at a speed level: the standard guideline curve. */
  function gravityFor(level) {
    const n = Math.min(20, Math.max(1, level)) - 1;
    return Math.pow(0.8 - n * 0.007, n) * 1000;
  }

  /* Who won a VS match, from two reports of { ko, sent, height }. ko is the match
   * time at which that player topped out, or null if they never did. Swapping the
   * arguments always negates the result, so neither side is favoured. */
  function verdict(a, b) {
    const lasted = (r) => (r.ko === null ? Infinity : r.ko);
    if (lasted(a) !== lasted(b)) return { result: lasted(a) > lasted(b) ? 1 : -1, reason: 'ko' };
    if (a.ko !== null) return { result: 0, reason: 'ko' };
    // Time ran out: most lines sent, then the lower stack.
    return { result: Math.sign(a.sent - b.sent || b.height - a.height), reason: 'time' };
  }

  /* Finishing order of any number of players, best first, as indexes into the list
   * of { ko, sent, height } reports. Whoever topped out latest places higher; if
   * nobody topped out, most lines sent, then the lower stack. */
  function placements(reports) {
    const lasted = (r) => (r.ko === null ? Infinity : r.ko);
    return reports.map((r, i) => i).sort((i, j) => {
      const a = reports[i], b = reports[j];
      if (lasted(a) !== lasted(b)) return lasted(a) > lasted(b) ? -1 : 1;
      if (a.ko !== null) return i - j;
      return (b.sent - a.sent) || (a.height - b.height) || (i - j);
    });
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const emptyRow = () => new Array(W).fill(0);
  const emptyGrid = () => Array.from({ length: H }, emptyRow);

  function collides(grid, type, rot, x, y) {
    for (const [cx, cy] of ROT[type][rot]) {
      const px = x + cx, py = y + cy;
      if (px < 0 || px >= W || py >= H || py < 0 || grid[py][px]) return true;
    }
    return false;
  }

  /* Returns the rotated state, or null if every kick fails. */
  function tryRotate(grid, p, dir) {
    if (p.type === 'O') return null;
    const to = (p.rot + dir + 4) % 4;
    const table = (p.type === 'I' ? KICK_I : KICK_JLSTZ)['' + p.rot + to];
    for (let i = 0; i < table.length; i++) {
      const x = p.x + table[i][0], y = p.y - table[i][1];
      if (!collides(grid, p.type, to, x, y)) return { type: p.type, rot: to, x, y, kick: i };
    }
    return null;
  }

  function tspinType(grid, p, rotated, kick) {
    if (p.type !== 'T' || !rotated) return null;
    const filled = ([dx, dy]) => {
      const x = p.x + dx, y = p.y + dy;
      return x < 0 || x >= W || y >= H || y < 0 || !!grid[y][x];
    };
    const corners = [[0, 0], [2, 0], [2, 2], [0, 2]]; // clockwise from top-left
    if (corners.filter(filled).length < 3) return null;
    const front = [corners[p.rot], corners[(p.rot + 1) % 4]];
    return front.every(filled) || kick === 4 ? 'full' : 'mini';
  }

  /* Places a piece into grid (mutating it) and resolves clears and bombs. */
  function resolvePlacement(grid, p) {
    const cells = ROT[p.type][p.rot].map(([cx, cy]) => [p.x + cx, p.y + cy]);
    for (const [x, y] of cells) grid[y][x] = p.type;

    const detRows = new Set();
    const bombCells = [];
    for (const [x, y] of cells) {
      // A mino resting on a bomb sets it off, along with any bombs stacked below.
      let by = y + 1;
      while (by < H && grid[by][x] === 'B') {
        if (!detRows.has(by)) bombCells.push([x, by]);
        detRows.add(by);
        by++;
      }
    }

    const fullRows = [];
    for (let y = 0; y < H; y++) {
      if (!detRows.has(y) && grid[y].every((c) => c && c !== 'B')) fullRows.push(y);
    }

    const removed = [...detRows, ...fullRows].sort((a, b) => a - b);
    const removedData = removed.map((y) => ({ y, cells: grid[y].slice(), bomb: detRows.has(y) }));
    for (const y of removed) {
      grid.splice(y, 1);
      grid.unshift(emptyRow());
    }
    return { cells, lines: fullRows.length, det: detRows.size, bombCells, removed: removedData };
  }

  class Game {
    constructor(opts = {}) {
      this.opts = Object.assign(
        { seed: Date.now(), gravity: 800, lockDelay: 500, lockResets: 15, garbageMode: 'bomb' },
        opts
      );
      this.rand = mulberry32(this.opts.seed);
      this.garbageRand = mulberry32((this.opts.seed ^ 0x9e3779b9) >>> 0);
      this.grid = emptyGrid();
      this.queue = [];
      this.holdType = null;
      this.holdUsed = false;
      this.piece = null;
      this.combo = -1;
      this.b2b = false;
      this.pending = []; // incoming garbage: { n, age, twin }
      this.shield = 0;
      this.events = [];
      this.dead = false;
      this.totalLines = 0;
      this.pieces = 0;
      this.time = 0;
      this.softDropping = false;
      this.softDropMs = 25;
      this.bombCol = 0;
      this.bombLeft = 0;
      this.fillQueue();
    }

    emit(type, data) {
      this.events.push(Object.assign({ type }, data));
    }

    drainEvents() {
      const e = this.events;
      this.events = [];
      return e;
    }

    fillQueue() {
      while (this.queue.length < 8) {
        const bag = TYPES.slice();
        for (let i = bag.length - 1; i > 0; i--) {
          const j = Math.floor(this.rand() * (i + 1));
          [bag[i], bag[j]] = [bag[j], bag[i]];
        }
        this.queue.push(...bag);
      }
    }

    start() {
      this.spawn();
    }

    spawn(type) {
      if (!type) {
        type = this.queue.shift();
        this.fillQueue();
      }
      const p = { type, rot: 0, x: type === 'O' ? 4 : 3, y: TOP - 2 };
      this.piece = p;
      this.fallAcc = 0;
      this.lockAcc = 0;
      this.resets = 0;
      this.lowest = p.y;
      this.rotated = false;
      this.kick = 0;
      if (collides(this.grid, p.type, p.rot, p.x, p.y)) {
        this.topOut();
        return;
      }
      if (!collides(this.grid, p.type, p.rot, p.x, p.y + 1)) p.y++;
    }

    topOut() {
      this.dead = true;
      this.piece = null;
      this.emit('ko');
    }

    height() {
      for (let y = 0; y < H; y++) if (this.grid[y].some(Boolean)) return H - y;
      return 0;
    }

    grounded() {
      const p = this.piece;
      return !!p && collides(this.grid, p.type, p.rot, p.x, p.y + 1);
    }

    ghostY() {
      const p = this.piece;
      let y = p.y;
      while (!collides(this.grid, p.type, p.rot, p.x, y + 1)) y++;
      return y;
    }

    afterShift(wasGrounded) {
      if ((wasGrounded || this.grounded()) && this.resets < this.opts.lockResets) {
        this.resets++;
        this.lockAcc = 0;
      }
    }

    move(dx) {
      const p = this.piece;
      if (!p || collides(this.grid, p.type, p.rot, p.x + dx, p.y)) return false;
      const g = this.grounded();
      p.x += dx;
      this.rotated = false;
      this.afterShift(g);
      this.emit('move');
      return true;
    }

    rotate(dir) {
      if (!this.piece) return false;
      const next = tryRotate(this.grid, this.piece, dir);
      if (!next) return false;
      const g = this.grounded();
      this.piece = { type: next.type, rot: next.rot, x: next.x, y: next.y };
      this.rotated = true;
      this.kick = next.kick;
      this.afterShift(g);
      this.emit('rotate', { tspin: !!tspinType(this.grid, this.piece, true, next.kick) });
      return true;
    }

    stepDown() {
      const p = this.piece;
      if (!p || collides(this.grid, p.type, p.rot, p.x, p.y + 1)) return false;
      p.y++;
      this.rotated = false;
      if (p.y > this.lowest) {
        this.lowest = p.y;
        this.resets = 0;
        this.lockAcc = 0;
      }
      return true;
    }

    hardDrop() {
      const p = this.piece;
      if (!p) return false;
      const from = p.y;
      const to = this.ghostY();
      if (to !== from) this.rotated = false;
      p.y = to;
      const cells = ROT[p.type][p.rot].map(([cx, cy]) => [p.x + cx, p.y + cy]);
      this.emit('harddrop', { cells, dist: to - from, piece: p.type });
      this.lock();
      return true;
    }

    hold() {
      if (!this.piece || this.holdUsed) return false;
      const cur = this.piece.type;
      const swap = this.holdType;
      this.holdType = cur;
      this.holdUsed = true;
      this.emit('hold');
      this.spawn(swap);
      return true;
    }

    tick(dt) {
      if (this.dead) return;
      this.time += dt;
      for (const g of this.pending) g.age += dt;
      if (!this.piece) return;

      let interval = this.opts.gravity;
      if (this.softDropping) interval = interval ? Math.min(interval, this.softDropMs) : this.softDropMs;
      if (interval !== 0 || this.softDropping) {
        this.fallAcc += dt;
        const step = Math.max(interval, 0.5);
        while (this.fallAcc >= step) {
          this.fallAcc -= step;
          if (!this.stepDown()) {
            this.fallAcc = 0;
            break;
          }
          if (this.softDropping) this.emit('softstep');
        }
      }
      // Gravity 0 is used by the bot, which always finishes with a hard drop.
      if (this.opts.gravity && this.grounded()) {
        this.lockAcc += dt;
        if (this.lockAcc >= this.opts.lockDelay) this.lock();
      } else {
        this.lockAcc = 0;
      }
    }

    lock() {
      const p = this.piece;
      const tspin = tspinType(this.grid, p, this.rotated, this.kick);
      const res = resolvePlacement(this.grid, p);
      this.piece = null;
      this.pieces++;
      this.holdUsed = false;
      this.emit('lock', { cells: res.cells, piece: p.type });

      const cleared = res.lines + res.det;
      let attack = 0;
      let b2bUsed = false;
      let perfect = false;
      if (res.lines) {
        this.combo++;
        const difficult = res.lines === 4 || !!tspin;
        b2bUsed = difficult && this.b2b;
        attack = attackFor(res.lines, tspin, b2bUsed) + comboBonus(this.combo);
        this.b2b = difficult;
      } else if (!res.det) {
        this.combo = -1;
      }
      if (res.det > 1) attack += res.det - 1;
      if (cleared && this.grid.every((row) => row.every((c) => !c))) {
        perfect = true;
        attack += ATTACK.perfect;
      }
      this.totalLines += res.lines;

      let sent = attack;
      let cancelled = 0;
      while (sent > 0 && this.pending.length) {
        const g = this.pending[0];
        const k = Math.min(sent, g.n);
        g.n -= k;
        sent -= k;
        cancelled += k;
        if (!g.n) this.pending.shift();
      }

      if (cleared || tspin) {
        this.emit('clear', {
          lines: res.lines, det: res.det, bombCells: res.bombCells, removed: res.removed,
          cells: res.cells, tspin, b2b: b2bUsed, combo: this.combo, perfect,
          attack, sent, cancelled,
        });
      }

      // Lock out: the whole piece ended above the visible field.
      if (!cleared && res.cells.every(([, y]) => y < TOP)) {
        this.topOut();
        return;
      }
      this.applyGarbage();
      this.spawn();
    }

    queueGarbage(n, opts = {}) {
      let blocked = 0;
      let left = n;
      if (this.shield > 0) {
        for (let i = 0; i < n && this.shield > 0; i++) {
          if (this.garbageRand() < 0.6) {
            this.shield--;
            blocked++;
          }
        }
        left -= blocked;
        if (blocked) this.emit('shield', { n: blocked });
      }
      if (left > 0) {
        this.pending.push({ n: left, age: 0, twin: !!opts.twin });
        this.emit('incoming', { n: left });
      }
      return left;
    }

    pendingLines() {
      return this.pending.reduce((s, g) => s + g.n, 0);
    }

    /* Anything that has been visible on the meter for a moment rises now. */
    applyGarbage() {
      let total = 0;
      const rows = [];
      while (this.pending.length && this.pending[0].age >= 300 && total < 12) {
        const g = this.pending[0];
        const k = Math.min(g.n, 12 - total);
        for (let i = 0; i < k; i++) rows.push(this.garbageRow(g.twin));
        g.n -= k;
        total += k;
        if (!g.n) {
          this.pending.shift();
          this.bombLeft = 0; // a new attack moves the bomb column
        }
      }
      if (!total) return 0;
      this.grid.splice(0, total);
      this.grid.push(...rows);
      this.emit('garbage', { n: total });
      return total;
    }

    garbageRow(twin) {
      if (this.bombLeft <= 0) {
        let col;
        do col = Math.floor(this.garbageRand() * W);
        while (col === this.bombCol);
        this.bombCol = col;
        this.bombLeft = 2;
      }
      this.bombLeft--;
      const row = new Array(W).fill('G');
      if (this.opts.garbageMode === 'hole') {
        row[this.bombCol] = 0;
      } else {
        row[this.bombCol] = 'B';
        if (twin) row[(this.bombCol + 3 + Math.floor(this.garbageRand() * 5)) % W] = 'B';
      }
      return row;
    }
  }

  const api = {
    W, H, VIS, TOP, ROT, TYPES, Game,
    collides, tryRotate, tspinType, resolvePlacement, attackFor, comboBonus, emptyGrid, gravityFor, verdict, placements,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof window !== 'undefined' ? window : globalThis);
