const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/engine.js');
const AI = require('../js/ai.js');

const BOTTOM = E.H - 1;
const fillRow = (grid, y, gaps = [], fill = 'J') => {
  for (let x = 0; x < E.W; x++) grid[y][x] = gaps.includes(x) ? 0 : fill;
};
const newGame = (opts) => {
  const g = new E.Game(Object.assign({ seed: 7 }, opts));
  g.start();
  g.drainEvents();
  return g;
};
const lastClear = (g) => g.drainEvents().find((e) => e.type === 'clear');

test('seven-bag deals each piece once per bag', () => {
  const g = new E.Game({ seed: 3 });
  assert.strictEqual(new Set(g.queue.slice(0, 7)).size, 7);
});

test('speed curve starts at one second per row and only gets faster', () => {
  assert.strictEqual(E.gravityFor(1), 1000);
  for (let level = 2; level <= 20; level++) assert.ok(E.gravityFor(level) < E.gravityFor(level - 1));
  assert.strictEqual(E.gravityFor(99), E.gravityFor(20));
});

test('VS verdict is the same whichever side asks', () => {
  const r = (ko, sent = 0, height = 0) => ({ ko, sent, height });
  const cases = [
    [r(50000), r(50100), -1], // topped out sooner, loses
    [r(null), r(80000), 1],
    [r(70000), r(70000), 0],
    [r(null, 9, 5), r(null, 4, 1), 1], // time: lines sent first
    [r(null, 4, 3), r(null, 4, 8), 1], // then the lower stack
    [r(null, 4, 3), r(null, 4, 3), 0],
  ];
  for (const [a, b, expected] of cases) {
    assert.strictEqual(E.verdict(a, b).result, expected);
    assert.strictEqual(E.verdict(b, a).result + expected, 0);
  }
});

test('three-player placements', () => {
  const r = (ko, sent = 0, height = 0) => ({ ko, sent, height });
  assert.deepStrictEqual(E.placements([r(30000), r(null), r(50000)]), [1, 2, 0]);
  assert.deepStrictEqual(E.placements([r(null, 2, 5), r(null, 9, 8), r(null, 2, 3)]), [1, 2, 0]);
  assert.deepStrictEqual(E.placements([r(40000), r(null, 5), r(null, 5)]), [1, 2, 0]);
});

test('attack table', () => {
  assert.deepStrictEqual([1, 2, 3, 4].map((n) => E.attackFor(n, null, false)), [0, 1, 2, 4]);
  assert.strictEqual(E.attackFor(4, null, true), 6);
  assert.strictEqual(E.attackFor(2, 'full', false), 4);
  assert.strictEqual(E.attackFor(3, 'full', true), 9);
  assert.deepStrictEqual([0, 1, 2, 3, 6, 7, 20].map(E.comboBonus), [0, 1, 1, 2, 3, 4, 4]);
});

test('a Tetris sends 4 and cancels pending garbage first', () => {
  const g = newGame();
  for (let y = BOTTOM - 3; y <= BOTTOM; y++) fillRow(g.grid, y, [0]);
  fillRow(g.grid, BOTTOM - 4, [0, 1, 2, 3, 4]); // stops a perfect clear
  g.queueGarbage(3);
  g.piece = { type: 'I', rot: 1, x: -2, y: E.TOP };
  g.hardDrop();
  const e = lastClear(g);
  assert.strictEqual(e.lines, 4);
  assert.strictEqual(e.attack, 4);
  assert.strictEqual(e.cancelled, 3);
  assert.strictEqual(e.sent, 1);
  assert.strictEqual(g.pendingLines(), 0);
});

test('T-spin double is detected after a kickless rotation into the slot', () => {
  const g = newGame();
  fillRow(g.grid, BOTTOM, [4]);
  fillRow(g.grid, BOTTOM - 1, [3, 4, 5]);
  g.grid[BOTTOM - 2][3] = 'J';
  fillRow(g.grid, BOTTOM - 3, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  g.piece = { type: 'T', rot: 1, x: 3, y: BOTTOM - 2 };
  assert.ok(g.rotate(1));
  g.hardDrop();
  const e = lastClear(g);
  assert.strictEqual(e.tspin, 'full');
  assert.strictEqual(e.lines, 2);
  assert.strictEqual(e.attack, 4);
});

test('landing on a bomb detonates the row; stacked bombs chain', () => {
  const g = newGame();
  for (const y of [BOTTOM, BOTTOM - 1]) {
    fillRow(g.grid, y, [], 'G');
    g.grid[y][4] = 'B';
  }
  g.piece = { type: 'O', rot: 0, x: 4, y: E.TOP };
  g.hardDrop();
  const e = lastClear(g);
  assert.strictEqual(e.det, 2);
  assert.strictEqual(e.attack, 1);
  assert.ok(g.grid[BOTTOM].every((c) => c !== 'G' && c !== 'B'));
});

test('bomb rows never clear as ordinary lines', () => {
  const g = newGame();
  fillRow(g.grid, BOTTOM, [], 'G');
  g.grid[BOTTOM][9] = 'B';
  g.piece = { type: 'O', rot: 0, x: 0, y: E.TOP };
  g.hardDrop();
  assert.strictEqual(g.grid[BOTTOM][9], 'B');
});

test('queued garbage rises after a drop', () => {
  const g = newGame();
  g.queueGarbage(4);
  g.tick(400);
  g.hardDrop();
  assert.strictEqual(g.grid.filter((r) => r.includes('B')).length, 4);
});

test('shield blocks at most 15 lines', () => {
  const g = newGame();
  g.shield = 15;
  let through = 0;
  for (let i = 0; i < 40; i++) through += g.queueGarbage(2);
  assert.strictEqual(through, 80 - 15);
});

test('stacking to the ceiling is a KO', () => {
  const g = newGame();
  let n = 0;
  while (!g.dead && n++ < 200) g.hardDrop();
  assert.ok(g.dead);
  assert.ok(g.drainEvents().some((e) => e.type === 'ko'));
});

test('bot plays 150 pieces without topping out, and its key paths are valid', () => {
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const g = newGame({ gravity: 0 });
  const style = { noise: 0, blunder: 0, aggression: 2, lookahead: false, well: false };
  for (let i = 0; i < 150 && !g.dead; i++) {
    for (const op of AI.plan(g, style, rand)) {
      let ok = true;
      if (op === 'L') ok = g.move(-1);
      else if (op === 'R') ok = g.move(1);
      else if (op === 'CW') ok = g.rotate(1);
      else if (op === 'CCW') ok = g.rotate(-1);
      else if (op === 'D') ok = g.stepDown();
      else if (op === 'S') ok = g.hold();
      else ok = g.hardDrop();
      assert.ok(ok, `piece ${i}: ${op} failed`);
    }
  }
  assert.ok(!g.dead);
  assert.ok(g.totalLines > 40, `only ${g.totalLines} lines`);
});
