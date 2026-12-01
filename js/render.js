/* Canvas drawing for boards, pieces and the match HUD (1600 x 900 stage). */
(function (root) {
  'use strict';
  const { W, VIS, TOP, ROT } = root.Engine;
  const FONT = root.FONT;
  const HEADROOM = 2;

  const COLORS = {
    I: '#21d4fd', O: '#ffd21f', T: '#b44dff', S: '#45e05a', Z: '#ff3d5a', J: '#3d6bff', L: '#ff8a1f',
    G: '#6d7390', B: '#2b2f45',
  };

  const cache = new Map();
  function sprite(type, size) {
    const key = type + size;
    if (cache.has(key)) return cache.get(key);
    const c = document.createElement('canvas');
    c.width = c.height = size * 2;
    const g = c.getContext('2d');
    g.scale(2, 2);
    const s = size, b = Math.max(2, s * 0.16);
    const color = COLORS[type];
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(0.5, 0.5, s - 1, s - 1, s * 0.16);
    g.fill();
    const shade = (pts, fill) => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };
    shade([[1, 1], [s - 1, 1], [s - b, b], [b, b]], 'rgba(255,255,255,.6)');
    shade([[1, 1], [b, b], [b, s - b], [1, s - 1]], 'rgba(255,255,255,.3)');
    shade([[s - 1, 1], [s - 1, s - 1], [s - b, s - b], [s - b, b]], 'rgba(0,0,0,.22)');
    shade([[1, s - 1], [b, s - b], [s - b, s - b], [s - 1, s - 1]], 'rgba(0,0,0,.42)');
    const gloss = g.createLinearGradient(0, b, 0, s - b);
    gloss.addColorStop(0, 'rgba(255,255,255,.35)');
    gloss.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.fillStyle = gloss;
    g.fillRect(b, b, s - b * 2, s - b * 2);
    if (type === 'B') {
      g.fillStyle = '#0c0c16';
      g.beginPath();
      g.arc(s * 0.47, s * 0.56, s * 0.29, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(s * 0.38, s * 0.47, s * 0.07, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#d9b06a';
      g.lineWidth = Math.max(1.5, s * 0.07);
      g.beginPath();
      g.moveTo(s * 0.62, s * 0.34);
      g.quadraticCurveTo(s * 0.72, s * 0.14, s * 0.84, s * 0.22);
      g.stroke();
    }
    cache.set(key, c);
    return c;
  }

  function block(g, type, x, y, size) {
    g.drawImage(sprite(type, size), x, y, size, size);
  }

  /* A piece centred in a box, for the hold and next panels. */
  function mini(g, type, cx, cy, size, dim) {
    const cells = ROT[type][0];
    const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
    const w = Math.max(...xs) - Math.min(...xs) + 1, h = Math.max(...ys) - Math.min(...ys) + 1;
    g.save();
    if (dim) g.globalAlpha = 0.35;
    for (const [x, y] of cells) {
      block(g, type, cx - (w * size) / 2 + (x - Math.min(...xs)) * size,
        cy - (h * size) / 2 + (y - Math.min(...ys)) * size, size);
    }
    g.restore();
  }

  function panel(g, x, y, w, h, color = '#6f5cff') {
    g.fillStyle = 'rgba(10,8,34,.72)';
    g.beginPath();
    g.roundRect(x, y, w, h, 12);
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
  }

  function label(g, str, x, y, size = 18, color = '#b9b4ee', align = 'center') {
    g.font = `700 ${size}px ${FONT}`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(str, x, y);
  }

  function board(g, game, view, time) {
    const { x, y, cell, color } = view;
    const w = W * cell, h = VIS * cell;
    // The frame covers the spawn rows too, so no block ever straddles its edge.
    const top = y - HEADROOM * cell, full = h + HEADROOM * cell;
    const [sx, sy] = root.FX.offset(view.key);
    g.save();
    g.translate(sx, sy);

    const danger = game.height() >= 15;
    const edge = danger ? `hsl(350, 100%, ${55 + Math.sin(time * 10) * 14}%)` : color;
    g.save();
    g.shadowColor = edge;
    g.shadowBlur = danger ? 38 : 20;
    g.fillStyle = 'rgba(7,5,24,.86)';
    g.fillRect(x - 4, top - 4, w + 8, full + 8);
    g.strokeStyle = edge;
    g.lineWidth = 4;
    g.strokeRect(x - 4, top - 4, w + 8, full + 8);
    g.restore();

    g.strokeStyle = 'rgba(150,140,255,.11)';
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 1; i < W; i++) { g.moveTo(x + i * cell + 0.5, top); g.lineTo(x + i * cell + 0.5, y + h); }
    for (let i = 1 - HEADROOM; i < VIS; i++) { g.moveTo(x, y + i * cell + 0.5); g.lineTo(x + w, y + i * cell + 0.5); }
    g.stroke();

    // Two rows above the field are drawn too; layouts leave room for them.
    for (let row = TOP - HEADROOM; row < TOP + VIS; row++) {
      for (let col = 0; col < W; col++) {
        const c = game.grid[row][col];
        if (!c) continue;
        const px = x + col * cell, py = y + (row - TOP) * cell;
        block(g, c, px, py, cell);
        if (c === 'B') {
          g.fillStyle = `rgba(255,${120 + Math.floor(100 * Math.sin(time * 12 + col))},40,.9)`;
          const r = cell * (0.09 + 0.04 * Math.sin(time * 17 + row));
          g.beginPath();
          g.arc(px + cell * 0.84, py + cell * 0.22, r, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    const p = game.piece;
    if (p && !view.hidePiece) {
      const gy = game.ghostY();
      g.lineWidth = Math.max(2, cell * 0.08);
      for (const [cx, cy] of ROT[p.type][p.rot]) {
        const row = gy + cy - TOP;
        if (row < -HEADROOM) continue;
        g.fillStyle = COLORS[p.type] + '33';
        g.strokeStyle = COLORS[p.type] + 'cc';
        g.fillRect(x + (p.x + cx) * cell + 2, y + row * cell + 2, cell - 4, cell - 4);
        g.strokeRect(x + (p.x + cx) * cell + 2, y + row * cell + 2, cell - 4, cell - 4);
      }
      const flash = game.grounded() ? Math.min(1, game.lockAcc / game.opts.lockDelay) : 0;
      for (const [cx, cy] of ROT[p.type][p.rot]) {
        const row = p.y + cy - TOP;
        if (row < -HEADROOM) continue;
        const px = x + (p.x + cx) * cell, py = y + row * cell;
        block(g, p.type, px, py, cell);
        if (flash) {
          g.fillStyle = `rgba(255,255,255,${flash * 0.45})`;
          g.fillRect(px, py, cell, cell);
        }
      }
    }

    if (danger) {
      const a = 0.16 + 0.1 * Math.sin(time * 10);
      const grad = g.createLinearGradient(0, top, 0, top + full * 0.4);
      grad.addColorStop(0, `rgba(255,30,70,${a * 2})`);
      grad.addColorStop(1, 'rgba(255,30,70,0)');
      g.fillStyle = grad;
      g.fillRect(x, top, w, full * 0.4);
    }
    if (view.grey) {
      g.fillStyle = `rgba(15,10,30,${view.grey * 0.7})`;
      g.fillRect(x, top, w, full);
    }
    meter(g, game, view, time);
    g.restore();
  }

  /* Incoming garbage: yellow while fresh, red once it is about to rise. */
  function meter(g, game, view, time) {
    const { x, y, cell } = view;
    const h = VIS * cell, mx = x - 22;
    g.fillStyle = 'rgba(7,5,24,.85)';
    g.fillRect(mx, y - 4, 14, h + 8);
    let at = 0;
    for (const item of game.pending) {
      for (let i = 0; i < item.n && at < VIS; i++, at++) {
        const ready = item.age >= 900;
        g.fillStyle = ready ? `hsl(350,100%,${56 + Math.sin(time * 14) * 10}%)` : '#ffc933';
        g.fillRect(mx + 2, y + h - (at + 1) * cell + 2, 10, cell - 3);
      }
    }
    if (game.shield > 0) {
      g.fillStyle = '#5cf4ff';
      g.fillRect(mx - 7, y + h - (game.shield / 15) * h, 4, (game.shield / 15) * h);
    }
  }

  root.Render = { COLORS, block, mini, panel, label, board };
})(window);
