/* CPU opponent: searches every reachable placement, then "plays" it key by key. */
(function (root) {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.Engine;
  const { W, H, collides, tryRotate, tspinType, resolvePlacement, attackFor, comboBonus } = E;

  /* Breadth-first search over (x, y, rotation) so tucks and spins are found. */
  function placements(grid, type) {
    const start = { type, rot: 0, x: type === 'O' ? 4 : 3, y: E.TOP - 2 };
    if (collides(grid, type, 0, start.x, start.y)) return [];
    if (!collides(grid, type, 0, start.x, start.y + 1)) start.y++; // same as Game.spawn
    const key = (s) => s.rot * 10000 + (s.y + 4) * 20 + (s.x + 4);
    const seen = new Map([[key(start), { s: start, prev: null, op: null }]]);
    const queue = [seen.get(key(start))];
    const found = new Map();

    const record = (node, rotated, kick) => {
      const s = node.s;
      if (!collides(grid, type, s.rot, s.x, s.y + 1)) return;
      const spin = tspinType(grid, s, rotated, kick);
      const id = E.ROT[type][s.rot]
        .map(([cx, cy]) => (s.y + cy) * W + s.x + cx)
        .sort((a, b) => a - b)
        .join(',') + (spin || '');
      if (!found.has(id)) found.set(id, { state: s, spin, node });
    };

    for (let head = 0; head < queue.length; head++) {
      const node = queue[head];
      const s = node.s;
      record(node, node.op === 'CW' || node.op === 'CCW', s.kick || 0);
      const next = [];
      if (!collides(grid, type, s.rot, s.x - 1, s.y)) next.push(['L', { type, rot: s.rot, x: s.x - 1, y: s.y }]);
      if (!collides(grid, type, s.rot, s.x + 1, s.y)) next.push(['R', { type, rot: s.rot, x: s.x + 1, y: s.y }]);
      const cw = tryRotate(grid, s, 1);
      if (cw) next.push(['CW', cw]);
      const ccw = tryRotate(grid, s, -1);
      if (ccw) next.push(['CCW', ccw]);
      if (!collides(grid, type, s.rot, s.x, s.y + 1)) next.push(['D', { type, rot: s.rot, x: s.x, y: s.y + 1 }]);
      for (const [op, ns] of next) {
        const k = key(ns);
        const child = { s: ns, prev: node, op };
        if (!seen.has(k)) {
          seen.set(k, child);
          queue.push(child);
        } else if (type === 'T' && (op === 'CW' || op === 'CCW')) {
          record(child, true, ns.kick); // a spin into an already visited spot
        }
      }
    }

    return [...found.values()].map(({ state, spin, node }) => {
      const path = [];
      for (let n = node; n.prev; n = n.prev) path.push(n.op);
      path.reverse();
      return { state, spin, path };
    });
  }

  function evaluate(grid, res, spin, ctx, style) {
    let aggregate = 0, holes = 0, cover = 0, bumps = 0, maxH = 0, buried = 0;
    const heights = [];
    for (let x = 0; x < W; x++) {
      let top = H;
      for (let y = 0; y < H; y++) {
        if (grid[y][x]) { top = y; break; }
      }
      let h = H - top;
      let blocks = 0;
      for (let y = top; y < H; y++) {
        const c = grid[y][x];
        if (!c) { holes++; cover += blocks; }
        else if (c === 'B') { buried += blocks; break; } // loose blocks over a bomb
        else if (c !== 'G') blocks++;
      }
      heights.push(h);
      aggregate += h;
      maxH = Math.max(maxH, h);
    }
    for (let x = 0; x < W - 1; x++) {
      if (style.well && x === W - 2) continue;
      bumps += Math.abs(heights[x] - heights[x + 1]);
    }

    const attack = res.lines
      ? attackFor(res.lines, spin, ctx.b2b && (res.lines === 4 || !!spin)) + comboBonus(ctx.combo + 1)
      : 0;

    let score =
      -aggregate * 0.45 - holes * 8 - cover * 0.7 - bumps * 0.4 - buried * 1.6
      - Math.max(0, maxH - 11) * 5 + attack * style.aggression + res.det * 9 + res.lines * 1.2;

    const calm = maxH < 10 && ctx.pending < 4;
    if (style.well && calm) {
      // Save the right column for Tetrises while there is room to be patient.
      if (res.lines > 0 && res.lines < 4 && !spin) score -= 7;
      score -= (heights[W - 1] > Math.min(...heights.slice(0, W - 1)) ? 3 : 0);
    }
    if (res.lines && grid.every((r) => r.every((c) => !c))) score += 60;
    return score;
  }

  function plan(game, style, rand = Math.random) {
    const options = [{ type: game.piece.type, swap: false }];
    if (!game.holdUsed) {
      const alt = game.holdType || game.queue[0];
      if (alt !== game.piece.type) options.push({ type: alt, swap: true });
    }
    const ctx = { b2b: game.b2b, combo: game.combo, pending: game.pendingLines() };
    const all = [];
    for (const opt of options) {
      for (const pl of placements(game.grid, opt.type)) {
        const grid = game.grid.map((r) => r.slice());
        const res = resolvePlacement(grid, pl.state);
        let score = evaluate(grid, res, pl.spin, ctx, style);
        if (res.cells.every(([, y]) => y < E.TOP)) score -= 1000;
        score += (rand() - 0.5) * style.noise;
        all.push({ score, grid, res, swap: opt.swap, type: opt.type, path: pl.path });
      }
    }
    all.sort((a, b) => b.score - a.score);
    if (!all.length) return ['H'];

    // One piece of look-ahead for the stronger characters.
    if (style.lookahead) {
      for (const c of all.slice(0, 8)) {
        let nextType;
        if (c.swap && !game.holdType) nextType = game.queue[1];
        else nextType = game.queue[0];
        const nctx = { b2b: ctx.b2b, combo: c.res.lines ? ctx.combo + 1 : -1, pending: ctx.pending };
        let best = -Infinity;
        for (const pl of placements(c.grid, nextType)) {
          const g2 = c.grid.map((r) => r.slice());
          const r2 = resolvePlacement(g2, pl.state);
          best = Math.max(best, evaluate(g2, r2, pl.spin, nctx, style));
        }
        const immediate = c.res.lines * 1.5 + c.res.det * 6;
        c.deep = best === -Infinity ? -1e6 : best + immediate + c.score * 0.25;
      }
      const top = all.slice(0, 8).sort((a, b) => b.deep - a.deep);
      all.splice(0, top.length, ...top);
    }

    let pick = all[0];
    if (rand() < style.blunder) pick = all[Math.min(all.length - 1, 1 + Math.floor(rand() * 4))];
    return (pick.swap ? ['S'] : []).concat(pick.path, 'H');
  }

  class Bot {
    constructor(style) {
      this.style = style;
      this.reset();
    }

    reset() {
      this.path = null;
      this.wait = 350;
      this.piecesSeen = -1;
    }

    update(game, dt) {
      if (game.dead || !game.piece) {
        this.path = null;
        return;
      }
      if (this.piecesSeen !== game.pieces) {
        this.piecesSeen = game.pieces;
        this.path = null;
        // Thinking time sets the overall pieces-per-second of this character.
        this.wait = (1000 / this.style.pps) * (0.5 + Math.random() * 0.4);
      }
      this.wait -= dt;
      while (this.wait <= 0 && game.piece && this.piecesSeen === game.pieces) {
        if (!this.path) this.path = plan(game, this.style);
        const op = this.path.shift();
        // Trailing soft drops collapse into one hard drop.
        const restIsDown = op === 'D' && this.path.every((o) => o === 'D' || o === 'H');
        if (op === 'H' || op === undefined || restIsDown) {
          game.hardDrop();
          break;
        }
        let ok = true;
        if (op === 'L') ok = game.move(-1);
        else if (op === 'R') ok = game.move(1);
        else if (op === 'CW') ok = game.rotate(1);
        else if (op === 'CCW') ok = game.rotate(-1);
        else if (op === 'D') ok = game.stepDown();
        else if (op === 'S') ok = game.hold();
        if (!ok) this.path = null;
        const keyTime = Math.min(110, 140 / this.style.pps);
        this.wait += op === 'D' ? 18 : keyTime;
      }
    }
  }

  const api = { Bot, plan, placements };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AI = api;
})(typeof window !== 'undefined' ? window : globalThis);
