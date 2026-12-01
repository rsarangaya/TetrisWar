/* Original mascot fighters, drawn with canvas paths so there are no image files. */
(function (root) {
  'use strict';

  // pps = pieces per second; noise/blunder make the weaker ones sloppy.
  const ROSTER = [
    { id: 'pip', name: 'PIP', tag: 'Just sprouted', color: '#7ddc5a', rank: 1,
      style: { pps: 0.55, noise: 14, blunder: 0.22, aggression: 0.6, lookahead: false, well: false } },
    { id: 'mochi', name: 'MOCHI', tag: 'Naps between drops', color: '#ffb35c', rank: 6,
      style: { pps: 0.8, noise: 7, blunder: 0.12, aggression: 1, lookahead: false, well: false } },
    { id: 'bolt', name: 'BOLT-9', tag: 'Fast, not careful', color: '#4fd8ff', rank: 14,
      style: { pps: 1.5, noise: 5, blunder: 0.09, aggression: 1.2, lookahead: false, well: false } },
    { id: 'inka', name: 'INKA', tag: 'Eight arms, all combos', color: '#ff6fb5', rank: 24,
      style: { pps: 1.35, noise: 2, blunder: 0.04, aggression: 2, lookahead: true, well: false } },
    { id: 'grum', name: 'GRUM', tag: 'Builds the well, waits', color: '#b9a7ff', rank: 40,
      style: { pps: 1.7, noise: 1, blunder: 0.02, aggression: 2.4, lookahead: true, well: true } },
    { id: 'vexa', name: 'VEXA', tag: 'Queen of the stack', color: '#ff4d5e', rank: 70,
      style: { pps: 2.5, noise: 0, blunder: 0, aggression: 2.8, lookahead: true, well: true } },
  ];
  const YOU = { id: 'ace', name: 'YOU', tag: '', color: '#ffe14d' };

  function ellipse(g, x, y, rx, ry, fill) {
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  }

  function poly(g, pts, fill) {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  }

  function face(g, mood, y, gap) {
    g.strokeStyle = '#201235';
    g.fillStyle = '#201235';
    g.lineWidth = 4;
    g.lineCap = 'round';
    for (const side of [-1, 1]) {
      const x = side * gap;
      g.beginPath();
      if (mood === 'happy') {
        g.arc(x, y + 3, 7, Math.PI * 1.1, Math.PI * 1.9);
        g.stroke();
      } else if (mood === 'hurt') {
        g.moveTo(x - 6 * side, y - 6);
        g.lineTo(x + 5 * side, y);
        g.lineTo(x - 6 * side, y + 6);
        g.stroke();
      } else {
        g.ellipse(x, y, 5, 7, 0, 0, Math.PI * 2);
        g.fill();
        ellipse(g, x + 2, y - 3, 2, 2, '#fff');
        g.fillStyle = '#201235';
      }
    }
    g.beginPath();
    if (mood === 'happy') {
      g.arc(0, y + 11, 9, 0, Math.PI);
      g.fill();
    } else if (mood === 'hurt') {
      g.arc(0, y + 24, 8, Math.PI * 1.15, Math.PI * 1.85);
      g.stroke();
    } else {
      g.arc(0, y + 12, 6, Math.PI * 0.15, Math.PI * 0.85);
      g.stroke();
    }
  }

  const BODY = {
    ace(g, c) {
      ellipse(g, 0, 6, 38, 38, '#ffd9b0');
      poly(g, [[-42, -6], [-34, -44], [-12, -30], [-2, -52], [14, -32], [36, -42], [42, -4], [14, -20], [-18, -18]], '#3b2b6b');
      g.fillStyle = c;
      g.fillRect(-40, -18, 80, 9);
    },
    pip(g, c) {
      ellipse(g, 0, 8, 36, 36, c);
      g.strokeStyle = '#3f9c3a';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(0, -26);
      g.lineTo(0, -40);
      g.stroke();
      ellipse(g, -13, -42, 14, 7, '#b8f26b');
      ellipse(g, 13, -45, 14, 7, '#9be554');
    },
    mochi(g, c) {
      poly(g, [[-40, -2], [-34, -46], [-8, -26]], c);
      poly(g, [[40, -2], [34, -46], [8, -26]], c);
      ellipse(g, 0, 8, 42, 34, c);
      ellipse(g, 0, 22, 20, 13, '#fff1dc');
      g.fillStyle = '#e8892f';
      for (const x of [-8, 0, 8]) g.fillRect(x - 2, -24, 4, 13);
    },
    bolt(g, c) {
      g.fillStyle = '#8aa4c8';
      g.fillRect(-3, -46, 6, 16);
      ellipse(g, 0, -47, 7, 7, '#ffe14d');
      g.fillRect(-46, -4, 10, 24);
      g.fillRect(36, -4, 10, 24);
      g.fillStyle = c;
      g.beginPath();
      g.roundRect(-38, -30, 76, 70, 14);
      g.fill();
      g.fillStyle = '#e9fbff';
      g.beginPath();
      g.roundRect(-29, -17, 58, 44, 9);
      g.fill();
    },
    inka(g, c) {
      for (let i = -3; i <= 3; i += 2) ellipse(g, i * 11, 34 + Math.abs(i), 8, 15, c);
      ellipse(g, 0, -2, 38, 40, c);
      ellipse(g, -18, -26, 6, 6, '#ffc2e0');
      ellipse(g, -6, -33, 4, 4, '#ffc2e0');
    },
    grum(g, c) {
      poly(g, [[-44, 40], [-40, -18], [-20, -38], [22, -36], [44, -10], [40, 40]], c);
      poly(g, [[-20, -38], [-6, -52], [4, -37]], '#7fe9d8');
      poly(g, [[8, -36], [22, -48], [26, -33]], '#7fe9d8');
      g.fillStyle = '#8f7ce0';
      g.fillRect(-30, -18, 60, 8);
    },
    vexa(g, c) {
      ellipse(g, 0, 8, 44, 44, '#571a52');
      ellipse(g, 0, 8, 34, 34, '#ffd0c4');
      poly(g, [[-30, -14], [-34, -50], [-15, -34], [0, -55], [15, -34], [34, -50], [30, -14]], '#ffd34d');
      ellipse(g, 0, -26, 5, 5, c);
    },
  };

  function drawCharacter(g, char, x, y, scale, mood, t) {
    g.save();
    g.translate(x, y);
    const hop = mood === 'happy' ? -Math.abs(Math.sin(t * 9)) * 9 : Math.sin(t * 2.4) * 2;
    const jitter = mood === 'hurt' ? Math.sin(t * 55) * 3 : 0;
    g.translate(jitter * scale, hop * scale);
    g.scale(scale, scale);
    (BODY[char.id] || BODY.ace)(g, char.color);
    face(g, mood, char.id === 'vexa' || char.id === 'ace' ? 6 : 2, 14);
    if (mood === 'hurt') ellipse(g, 30, -14 + ((t * 40) % 12), 4, 7, '#7fd4ff');
    g.restore();
  }

  root.Characters = { ROSTER, YOU, draw: drawCharacter };
})(window);
