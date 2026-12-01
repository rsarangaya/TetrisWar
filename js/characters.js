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
  // Looks a player can pick for online matches.
  const AVATARS = [
    { id: 'ace', label: 'The Guy' },
    { id: 'scottish', label: 'Scottish Fold' },
    { id: 'tabby', label: 'Orange Tabby' },
    { id: 'british', label: 'British Shorthair' },
    { id: 'siamese', label: 'White Siamese' },
  ];
  // Anything unknown, including junk from the other computer, becomes the default.
  const avatarId = (id) => (AVATARS.some((a) => a.id === id) ? id : YOU.id);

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

  function line(g, pts, color, width) {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.stroke();
  }

  /* ---------- cats ---------- */
  // A path from a start point through [controlX, controlY, x, y] curves.
  function shape(g, start, curves, fill) {
    g.beginPath();
    g.moveTo(start[0], start[1]);
    for (const c of curves) g.quadraticCurveTo(c[0], c[1], c[2], c[3]);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  }

  // Run a drawing once for each side of the face, mirrored.
  function both(g, draw) {
    for (const s of [-1, 1]) {
      g.save();
      g.scale(s, 1);
      draw();
      g.restore();
    }
  }

  // Wide head with pointed tufts of fur on the cheeks.
  function catHead(g, fill) {
    shape(g, [0, -31], [
      [30, -31, 38, -6], [42, 5, 41, 11], [44, 14, 50, 19], [44, 20, 40, 21], [42, 25, 44, 29],
      [37, 28, 33, 29], [22, 43, 0, 43], [-22, 43, -33, 29], [-37, 28, -44, 29], [-42, 25, -40, 21],
      [-44, 20, -50, 19], [-44, 14, -41, 11], [-42, 5, -38, -6], [-30, -31, 0, -31],
    ], fill);
  }

  function pointedEars(g, fur, inner) {
    both(g, () => {
      shape(g, [8, -27], [[22, -44, 36, -52], [43, -34, 39, -4]], fur);
      shape(g, [17, -25], [[25, -37, 33, -43], [36, -30, 33, -15]], inner);
    });
  }

  // Small ears whose tips flop forward and down.
  function foldedEars(g, fur, flap) {
    both(g, () => {
      shape(g, [10, -27], [[24, -45, 40, -37], [44, -24, 39, -6]], fur);
      shape(g, [14, -30], [[27, -42, 40, -36], [39, -24, 31, -13], [24, -24, 14, -30]], flap);
    });
  }

  function catEyes(g, mood, iris, ink) {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    both(g, () => {
      if (mood === 'happy') {
        g.beginPath();
        g.moveTo(8, 4);
        g.quadraticCurveTo(17, -8, 27, 2);
        g.strokeStyle = ink;
        g.lineWidth = 4;
        g.stroke();
      } else if (mood === 'hurt') {
        line(g, [[26, -6], [10, 1], [26, 8]], ink, 4);
      } else {
        // Almond eyes tipped up at the outer corner, with a slit pupil.
        const almond = () => shape(g, [5, 4], [[12, -14, 30, -7], [27, 13, 5, 4]], iris);
        almond();
        g.save();
        g.clip();
        ellipse(g, 17, -0.5, 2.5, 7.5, '#120a1c');
        g.restore();
        g.strokeStyle = '#1c1024';
        g.lineWidth = 2;
        g.stroke();
        ellipse(g, 20, -3, 2.2, 2.2, '#fff');
      }
    });
  }

  function catMuzzle(g, mood, nose, ink) {
    shape(g, [-6, 12], [[0, 9, 6, 12], [4, 17, 0, 19], [-4, 17, -6, 12]], nose);
    g.strokeStyle = ink;
    g.lineWidth = 2.6;
    g.lineCap = 'round';
    g.beginPath();
    if (mood === 'hurt') {
      g.moveTo(-10, 31);
      g.quadraticCurveTo(0, 19, 10, 31);
    } else {
      // The split upper lip that makes it a cat's mouth.
      g.moveTo(0, 19);
      g.lineTo(0, 22);
      g.quadraticCurveTo(-4, 29, -11, 24);
      g.moveTo(0, 22);
      g.quadraticCurveTo(4, 29, 11, 24);
    }
    g.stroke();
    if (mood === 'happy') {
      shape(g, [-7, 27], [[0, 24, 7, 27], [6, 38, 0, 38], [-6, 38, -7, 27]], '#e8657f');
    }
  }

  function whiskers(g, color) {
    both(g, () => {
      line(g, [[22, 15], [54, 8]], color, 1.6);
      line(g, [[23, 19], [56, 19]], color, 1.6);
      line(g, [[22, 23], [53, 30]], color, 1.6);
    });
  }

  const CATS = {
    // White and grey.
    scottish(g, mood) {
      foldedEars(g, '#8d95a5', '#6d7586');
      catHead(g, '#a4acbb');
      // White blaze, muzzle and chin.
      shape(g, [0, -24], [[4, -4, 12, 8], [36, 14, 33, 29], [22, 43, 0, 43], [-22, 43, -33, 29], [-36, 14, -12, 8], [-4, -4, 0, -24]], '#fbfbfd');
      both(g, () => line(g, [[13, -22], [18, -13]], '#7b8394', 3));
      catEyes(g, mood, '#f6a623', '#2a2233');
      catMuzzle(g, mood, '#ee8da0', '#4a3b4f');
      whiskers(g, '#e6e9f2');
    },
    // Orange and white.
    tabby(g, mood) {
      pointedEars(g, '#f28c28', '#ffc2b0');
      catHead(g, '#f28c28');
      for (const x of [-11, 11]) line(g, [[x * 1.2, -27], [x, -15]], '#bb590b', 4.5);
      both(g, () => {
        line(g, [[39, 0], [29, 3]], '#bb590b', 4);
        line(g, [[41, 9], [32, 10]], '#bb590b', 4);
      });
      shape(g, [0, -22], [[3, -2, 9, 9], [34, 11, 33, 29], [22, 43, 0, 43], [-22, 43, -33, 29], [-34, 11, -9, 9], [-3, -2, 0, -22]], '#fff8ee');
      catEyes(g, mood, '#8ed04a', '#3a1c08');
      catMuzzle(g, mood, '#ee7d92', '#7a4326');
      whiskers(g, '#fff');
    },
    british(g, mood) {
      // Shorter ears set wide apart, with round tips.
      both(g, () => {
        shape(g, [14, -27], [[29, -48, 39, -42], [47, -30, 40, -5]], '#835232');
        shape(g, [21, -26], [[31, -40, 36, -35], [40, -27, 35, -17]], '#c58b78');
      });
      catHead(g, '#8a5a3b');
      both(g, () => ellipse(g, 12, 24, 14, 11, '#b98a66'));
      ellipse(g, 0, 34, 10, 7, '#b98a66');
      catEyes(g, mood, '#ff9d1f', '#22110a');
      catMuzzle(g, mood, '#5b3526', '#3d2116');
      whiskers(g, '#f6e2cf');
    },
    // White coat, black face.
    siamese(g, mood) {
      pointedEars(g, '#2a201f', '#74504f');
      catHead(g, '#fbf6ee');
      shape(g, [0, -17], [[9, -6, 22, -11], [37, -6, 30, 11], [24, 38, 0, 40], [-24, 38, -30, 11], [-37, -6, -22, -11], [-9, -6, 0, -17]], '#2a201f');
      catEyes(g, mood, '#4fc8ff', '#f8efe6');
      catMuzzle(g, mood, '#0f0a0a', '#d9c8bd');
      whiskers(g, '#c9bdb6');
    },
  };

  const BODY = {
    ace(g, c) {
      ellipse(g, 0, 6, 38, 38, '#ffd9b0');
      poly(g, [[-42, -6], [-34, -44], [-12, -30], [-2, -52], [14, -32], [36, -42], [42, -4], [14, -20], [-18, -18]], '#8a4b2a');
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
    if (CATS[char.id]) {
      CATS[char.id](g, mood);
    } else {
      (BODY[char.id] || BODY.ace)(g, char.color);
      face(g, mood, char.id === 'vexa' || char.id === 'ace' ? 6 : 2, 14);
    }
    if (mood === 'hurt') ellipse(g, 30, -14 + ((t * 40) % 12), 4, 7, '#7fd4ff');
    g.restore();
  }

  root.Characters = { ROSTER, YOU, AVATARS, avatarId, draw: drawCharacter };
})(window);
