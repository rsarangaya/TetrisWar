/* Match flow, input, HUD, menus and saved progress. */
(function () {
  'use strict';
  const { Engine, AI, FX, Backdrop, Render, Characters, Sound, Net, FONT } = window;
  const { TOP } = Engine;
  const { COLORS, mini, panel, label } = Render;
  const $ = (s) => document.querySelector(s);

  const canvas = $('#stage');
  const g = canvas.getContext('2d');
  const overlay = $('#overlay');

  const MATCH_MS = 120000;
  const VS_STEP_MS = 20000; // VS speeds up one level this often
  const VS_HEAD_START = 3; // VS runs this many speed levels ahead of Classic
  const BOT_HEAD_START = 1.3; // and its CPU rivals start this much quicker
  const TRIPLE_SHARE = 0.5; // 1v1v1: the part of an attack each rival receives (rounded up)
  const LINES_PER_LEVEL = 10;
  const RANKS = [
    'Newbie', 'Novice', 'Rookie', 'Trainee', 'Hobbyist', 'Practitioner', 'Contender', 'Achiever',
    'Apprentice', 'Journeyman', 'Intermediate', 'Hotshot', 'Captain', 'Leader', 'Pioneer', 'Whiz',
    'Professional', 'Expert', 'Veteran', 'Elite', 'Artist', 'Star', 'Superstar', 'Maven', 'Virtuoso',
  ];
  const HIGH_RANKS = [
    'Genius', 'Untouchable', 'Prodigy', 'Ace', 'Hero', 'King', 'Beast', 'Champion', 'Guru', 'Sage',
    'Master', 'Grand Master', 'Legendary', 'Phenomenon', 'Superhuman', 'Immortal', 'Demi-God',
  ];
  const rankName = (r) =>
    r <= 25 ? RANKS[r - 1] : r >= 110 ? 'God of Blocks' : HIGH_RANKS[Math.floor((r - 26) / 5)];

  const BOOSTS = [
    { id: 'shield', name: 'Shield', cost: 100, desc: 'Randomly blocks up to 15 incoming lines' },
    { id: 'rush', name: 'Final Rush', cost: 100, desc: 'Up to 15 bonus lines in the last 30s' },
    { id: 'twin', name: 'Twin Bomb', cost: 80, desc: 'Your garbage carries 2 bombs per line' },
  ];

  /* ---------- saved progress ---------- */
  const DEFAULTS = {
    rank: 1, stars: 0, coins: 1000, wins: 0, losses: 0, bestScore: 0,
    das: 130, arr: 20, sdf: 25, music: true, sfx: true, shake: true, bombs: true, foe: 'pip', avatar: 'ace',
  };
  let save = Object.assign({}, DEFAULTS);
  try {
    Object.assign(save, JSON.parse(localStorage.getItem('blockbattle') || '{}'));
  } catch (e) { /* storage unavailable: play without saving */ }
  const persist = () => {
    try { localStorage.setItem('blockbattle', JSON.stringify(save)); } catch (e) { /* ignore */ }
  };
  const applySettings = () => {
    Sound.setMusic(save.music);
    Sound.setSfx(save.sfx);
    FX.reduced = !save.shake;
  };
  applySettings();

  /* ---------- state ---------- */
  let state = 'menu'; // menu | countdown | play | paused | over
  let match = null;
  let chosenBoosts = new Set();
  let clock = 0;

  // Where each board and its side panels sit on the 1600 x 900 stage.
  const spot = (key, color, x, y, cell, plate, hold, next) => ({ key, color, x, y, cell, plate, hold, next });
  const LAYOUT = {
    me: spot('me', '#35c8ff', 262, 176, 34, [262, 36, 340], [92, 176, 136, 26], [640, 176, 116, 24]),
    foe: spot('foe', '#ff5c8a', 1058, 228, 28, [1058, 100, 280], [1464, 228, 96, 19], [1356, 228, 96, 19]),
    solo: spot('me', '#35c8ff', 630, 176, 34, [630, 36, 340], [450, 176, 136, 26], [998, 176, 116, 24]),
    // Two humans get equal boards.
    p1: spot('me', '#35c8ff', 178, 176, 34, [178, 36, 340], [24, 176, 120, 24], [552, 176, 104, 22]),
    // 1v1v1: you in the middle (the solo spot), a CPU on each side.
    triA: spot('foe', '#ff5c8a', 130, 280, 24, [130, 168, 240], null, null),
    triB: spot('foe2', '#ffb35c', 1230, 280, 24, [1230, 168, 240], null, null),
    p2: spot('foe', '#ff5c8a', 1098, 176, 34, [1098, 36, 340], [944, 176, 120, 24], [1472, 176, 104, 22]),
  };

  const PLAYER_ONE = Object.assign({}, Characters.YOU, { name: 'PLAYER 1', color: '#35c8ff' });
  const PLAYER_TWO = Object.assign({}, Characters.YOU, { name: 'PLAYER 2', color: '#ff5c8a' });
  const RIVAL = Object.assign({}, Characters.YOU, { name: 'RIVAL', color: '#ff5c8a' });
  const LOSS_TAUNT = 'YOU LOSE NERD! LOSER HAHAHA'; // shown to whoever loses online
  const wearing = (char, id) => Object.assign({}, char, { id: Characters.avatarId(id) });
  let rivalAvatar = 'ace';

  function makeSide(view, game, char, extra) {
    return Object.assign({
      view, game, char, human: false, remote: false, bot: null, kos: 0, sent: 0, down: false,
      mood: 'idle', moodFor: 0, inbox: [],
      stats: { attack: 0, tetris: 0, tspin: 0, maxCombo: 0, bombs: 0 },
    }, extra);
  }

  /* kind: 'cpu' (or solo), 'local' (two on one keyboard) or 'online'. */
  function newMatch(mode, opts) {
    const kind = opts.kind || 'cpu';
    const seed = opts.seed !== undefined ? opts.seed : (Math.random() * 1e9) | 0;
    const bombs = opts.bombs !== undefined ? opts.bombs : save.bombs;
    const garbageMode = bombs ? 'bomb' : 'hole';
    const start = Engine.gravityFor(mode === 'battle' ? 1 + VS_HEAD_START : 1);
    const makeGame = (gravity) => {
      const game = new Engine.Game({ seed, gravity, garbageMode });
      game.softDropMs = save.sdf;
      return game;
    };
    const m = {
      mode, kind, mine: null, theirs: null, time: 0, countdown: 3200, lastCount: 4, over: null, endFor: 0,
      score: 0, level: 1, boosts: new Set(), rushLeft: 15, rushShown: false, lastTick: 0,
      netAcc: 0, lastSnap: '', menuOpen: false, foe: null, triple: !!opts.triple && (kind === 'cpu' || kind === 'online') && mode === 'battle',
      slot: Math.min(2, Math.max(0, Math.floor(Number(opts.slot) || 0))),
      cx: kind === 'cpu' ? 900 : 800,
    };
    const meView = mode !== 'battle' || m.triple ? LAYOUT.solo : kind === 'cpu' ? LAYOUT.me : LAYOUT.p1;
    const meChar = kind === 'local' ? PLAYER_ONE : kind === 'online' ? wearing(Characters.YOU, save.avatar) : Characters.YOU;
    m.me = makeSide(meView, makeGame(start), meChar, { human: true });

    if (m.triple && kind === 'online') {
      // The other two players, in slot order: left board, then right board.
      m.me.slot = m.slot;
      m.reports = [null, null, null];
      m.foes = [0, 1, 2].filter((slot) => slot !== m.slot).map((slot, i) => makeSide(
        i ? LAYOUT.triB : LAYOUT.triA, makeGame(start),
        wearing(Object.assign({}, RIVAL, { name: `PLAYER ${slot + 1}` }), (opts.avatars || [])[slot]),
        { remote: true, slot },
      ));
      m.foe = m.foes[0];
    } else if (m.triple) {
      // The two rivals closest to your rank. Boosts are not used in this mode.
      const rivals = Characters.ROSTER.slice()
        .sort((a, b) => Math.abs(a.rank - save.rank) - Math.abs(b.rank - save.rank)).slice(0, 2);
      m.foes = rivals.map((c, i) => makeSide(i ? LAYOUT.triB : LAYOUT.triA, makeGame(0), c, {
        bot: new AI.Bot(Object.assign({}, c.style, { pps: c.style.pps * BOT_HEAD_START })),
      }));
      m.foe = m.foes[0];
    } else if (mode === 'battle' && kind === 'cpu') {
      const foe = Characters.ROSTER.find((c) => c.id === save.foe) || Characters.ROSTER[0];
      // The bot gets its own copy of the style because its speed rises during the match.
      m.foe = makeSide(LAYOUT.foe, makeGame(0), foe, { bot: new AI.Bot(Object.assign({}, foe.style, { pps: foe.style.pps * BOT_HEAD_START })) });
      for (const b of BOOSTS) {
        if (chosenBoosts.has(b.id) && save.coins >= b.cost) {
          save.coins -= b.cost;
          m.boosts.add(b.id);
        }
      }
      if (m.boosts.has('shield')) m.me.game.shield = 15;
      persist();
    } else if (mode === 'battle') {
      const online = kind === 'online';
      m.foe = makeSide(LAYOUT.p2, makeGame(start), online ? wearing(RIVAL, rivalAvatar) : PLAYER_TWO, { human: !online, remote: online });
    }

    m.foes = m.foes || (m.foe ? [m.foe] : []);
    m.sides = [m.me, ...m.foes];
    const sides = kind === 'local' ? [[m.me, KEYS_P1], [m.foe, KEYS_P2]] : [[m.me, KEYS_SOLO]];
    m.ctrls = sides.map(([side, map]) => ({ side, map, left: false, right: false, down: false, das: { dir: 0, t: 0, acc: 0 } }));
    return m;
  }

  function startMatch(mode, opts = {}) {
    if (opts.kind !== 'online') Net.close();
    Sound.init();
    Sound.stopMusic();
    FX.reset();
    match = newMatch(mode, opts);
    state = 'countdown';
    overlay.className = 'hidden';
    overlay.innerHTML = '';
    document.activeElement && document.activeElement.blur();
  }

  /* ---------- events ---------- */
  const cellCenter = (view, x, y) => [view.x + (x + 0.5) * view.cell, view.y + (y - TOP + 0.5) * view.cell];
  const boardCenter = (view) => [view.x + view.cell * 5, view.y + view.cell * 8];

  function setMood(side, mood, ms) {
    side.mood = mood;
    side.moodFor = ms;
  }

  function handleEvents(side) {
    const mine = side.human;
    const other = match.sides.find((s) => s !== side && !s.down);
    const view = side.view;
    const events = side.remote ? side.inbox.splice(0) : side.game.drainEvents();
    if (match.kind === 'online' && !side.remote) {
      const shared = events.filter((e) => ['harddrop', 'clear', 'garbage', 'shield', 'ko'].includes(e.type));
      if (shared.length) Net.send({ t: 'ev', list: shared });
    }
    for (const e of events) {
      switch (e.type) {
        case 'move': if (mine) Sound.play('move'); break;
        case 'rotate': if (mine) Sound.play(e.tspin ? 'spin' : 'rotate'); break;
        case 'hold': if (mine) Sound.play('hold'); break;
        case 'softstep': if (mine && match.mode === 'classic') match.score += 1; break;
        case 'lock': if (mine) Sound.play('lock'); break;
        case 'harddrop': onHardDrop(side, e); break;
        case 'clear': onClear(side, other, e); break;
        case 'incoming':
          if (mine) Sound.play('incoming');
          break;
        case 'shield': {
          const [cx] = boardCenter(view);
          FX.text(cx, view.y + view.cell * 17, `SHIELD  -${e.n}`, { size: 28, color: '#bff9ff', glow: '#22d3ee' });
          Sound.play('shield');
          break;
        }
        case 'garbage':
          FX.shake(view.key, 4 + e.n * 2.4);
          FX.flash(view.x, view.y + view.cell * (20 - e.n), view.cell * 10, view.cell * e.n, '#ff3355', 0.3);
          if (mine) Sound.play('garbage');
          if (e.n >= 4) setMood(side, 'hurt', 1100);
          break;
        case 'ko': onKO(side, other); break;
      }
    }
  }

  function onHardDrop(side, e) {
    const { view } = side;
    if (match.mode === 'classic') match.score += e.dist * 2;
    const color = COLORS[e.piece];
    const columns = new Map();
    for (const [x, y] of e.cells) if (!columns.has(x) || y < columns.get(x)) columns.set(x, y);
    for (const [x, y] of columns) {
      const top = Math.max(view.y - 2 * view.cell, view.y + (y - e.dist - TOP) * view.cell);
      const bottom = view.y + (y - TOP) * view.cell;
      if (bottom > top) FX.trail(view.x + x * view.cell + 2, top, view.cell - 4, bottom - top, color);
    }
    for (const [x, y] of e.cells) {
      const [px, py] = cellCenter(view, x, y);
      if (e.dist > 2) FX.burst(px, py + view.cell / 2, color, 2, 130, 5);
    }
    FX.shake(view.key, Math.min(5, 1.5 + e.dist * 0.2));
    if (side.human) Sound.play('drop');
  }

  const LINE_NAMES = ['', 'SINGLE', 'DOUBLE', 'TRIPLE', 'TETRIS!'];

  function onClear(side, other, e) {
    const { view, stats } = side;
    const mine = side.human;
    const isMe = side === match.me;
    const [cx, cy] = boardCenter(view);
    const w = view.cell * 10;
    const big = e.lines === 4 || (e.tspin && e.lines) || e.perfect;

    for (const row of e.removed) {
      const py = view.y + (row.y - TOP) * view.cell;
      if (row.y >= TOP - 2) FX.flash(view.x, py, w, view.cell, row.bomb ? '#ff9a2e' : '#ffffff', 0.26);
      row.cells.forEach((c, x) => {
        if (c) FX.burst(view.x + (x + 0.5) * view.cell, py + view.cell / 2, COLORS[c], big ? 5 : 3, big ? 440 : 280);
      });
    }
    if (e.det) {
      stats.bombs += e.det;
      for (const [x, y] of e.bombCells) {
        const [px, py] = cellCenter(view, x, y);
        FX.ring(px, py, '#ffb02e', view.cell * 4, 12);
        FX.burst(px, py, '#ffd24a', 26, 520, 9);
        FX.burst(px, py, '#ff5a1f', 18, 380, 11);
      }
      FX.shake(view.key, 9 + e.det * 3);
      Sound.play('bomb');
      if (e.det > 1) FX.text(cx, cy + 120, `CHAIN BOMB x${e.det}`, { size: 32, color: '#ffe08a', glow: '#ff7a00' });
    }

    let title = '';
    if (e.tspin) {
      stats.tspin += e.lines ? 1 : 0;
      if (e.tspin === 'mini') title = e.lines === 2 ? 'T-SPIN MINI DOUBLE' : e.lines ? 'T-SPIN MINI' : 'T-SPIN';
      else title = e.lines ? `T-SPIN ${LINE_NAMES[e.lines]}` : 'T-SPIN';
    } else if (e.lines > 1) {
      title = LINE_NAMES[e.lines];
    }
    if (e.lines === 4) stats.tetris++;
    const scale = view.cell / 36;
    if (title) {
      FX.text(cx, cy, title, {
        size: (title.length > 12 ? 34 : e.lines === 4 ? 66 : 46) * scale,
        color: e.tspin ? '#f3c6ff' : e.lines === 4 ? '#fff36b' : '#fff',
        glow: e.tspin ? '#c026ff' : e.lines === 4 ? '#ff7a00' : '#35c8ff',
      });
    }
    if (e.b2b) FX.text(cx, cy - 52 * scale, 'BACK-TO-BACK', { size: 28 * scale, color: '#9ffcff', glow: '#00b7ff' });
    if (e.combo > 0 && e.lines) {
      stats.maxCombo = Math.max(stats.maxCombo, e.combo);
      FX.text(cx, cy + 56 * scale, `${e.combo} COMBO`, {
        size: (30 + Math.min(e.combo, 8) * 4) * scale, color: '#ffd1e8', glow: '#ff2d92',
      });
    }
    if (e.perfect) {
      FX.text(cx, cy - 120 * scale, 'PERFECT CLEAR!', { size: 54 * scale, color: '#fff', glow: '#ffd000', max: 1.8 });
      for (let i = 0; i < 5; i++) FX.ring(cx, cy, ['#ffd21f', '#21d4fd', '#b44dff'][i % 3], 140 + i * 90, 14);
    }

    if (e.lines) {
      Sound.play(e.tspin ? 'tspin' : e.lines === 4 ? 'tetris' : 'clear', e.combo);
      if (big) {
        FX.shake(view.key, 14);
        FX.shake('screen', e.perfect ? 14 : 6);
        Backdrop.pulse = 1;
        setMood(side, 'happy', 1400);
      }
    }

    if (match.mode === 'classic') scoreClassic(e);
    if (!other) return;

    let sent = e.sent;
    if (isMe && match.boosts.has('rush') && match.time >= MATCH_MS - 30000 && sent > 0) {
      const bonus = Math.min(sent, match.rushLeft);
      match.rushLeft -= bonus;
      sent += bonus;
    }
    stats.attack += e.attack;
    if (e.cancelled) {
      const mx = view.x - 15;
      FX.burst(mx, view.y + view.cell * 17, '#9ffcff', 10 + e.cancelled * 3, 260);
      if (mine) Sound.play('shield');
    }
    if (sent > 0) {
      side.sent += sent;
      const twin = isMe && match.boosts.has('twin');
      FX.text(cx, cy + 108 * scale, `+${sent}`, { size: (34 + sent * 3) * scale, color: '#fff', glow: isMe ? '#00c8ff' : '#ff2d6a' });
      if (match.kind === 'online') Net.send({ t: 'attack', n: sent });
      // Every rival still in the match gets the full amount.
      for (const target of match.sides) if (target !== side && !target.down) launchAttack(side, target, sent, twin);
    }
  }

  function launchAttack(from, to, sentLines, twin) {
    const m = match;
    // In 1v1v1 an attack is split between the two rivals, so each takes about half.
    const n = m.triple ? Math.max(1, Math.ceil(sentLines * TRIPLE_SHARE)) : sentLines;
    const target = [to.view.x - 15, to.view.y + to.view.cell * 17];
    FX.comet(boardCenter(from.view), target, from === m.me ? '#4fe3ff' : from.view.color, Math.min(n, 10), () => {
      if (m !== match || m.over || to.down) return;
      // A remote board receives its garbage on its own computer.
      if (!to.remote) to.game.queueGarbage(n, { twin });
      FX.shake(to.view.key, 3 + n);
      if (n >= 4) setMood(to, 'hurt', 900);
    });
    Sound.play('attack');
  }

  function scoreClassic(e) {
    const T = { full: [400, 800, 1200, 1600], mini: [100, 200, 400] };
    let pts = e.tspin ? T[e.tspin][e.lines] || 0 : [0, 100, 300, 500, 800][e.lines];
    if (e.b2b) pts *= 1.5;
    if (e.combo > 0 && e.lines) pts += 50 * e.combo;
    match.score += Math.round(pts * match.level);
    const level = 1 + Math.floor(match.me.game.totalLines / LINES_PER_LEVEL);
    if (level > match.level) {
      match.level = level;
      match.me.game.opts.gravity = Engine.gravityFor(level);
      FX.banner(`LEVEL ${level}`, '#7dffb0', 0.9);
      Sound.setTempo(Math.min(188, 137 + level * 3));
      Sound.play('go');
    }
  }

  /* VS gets faster on a clock, so both players are always on the same level. */
  function speedUpVersus() {
    const m = match;
    const level = Math.min(MATCH_MS / VS_STEP_MS, 1 + Math.floor(m.time / VS_STEP_MS));
    if (level === m.level) return;
    m.level = level;
    for (const side of m.sides) {
      if (side.bot) side.bot.style.pps = side.char.style.pps * (BOT_HEAD_START + 0.1 * (level - 1));
      else if (!side.remote) side.game.opts.gravity = Engine.gravityFor(level + VS_HEAD_START);
    }
    FX.text(m.cx, 352, 'SPEED UP!', { size: 44, color: '#7dffb0', glow: '#00c46a' });
    if (!m.rushShown) Sound.setTempo(136 + level * 4);
    Sound.play('go');
  }

  function onKO(side, other) {
    const [cx, cy] = boardCenter(side.view);
    Sound.play('ko');
    FX.shake(side.view.key, 28);
    FX.shake('screen', 12);
    FX.burst(cx, cy, '#ff3355', 90, 700, 12);
    FX.ring(cx, cy, '#fff', 340, 22);
    Backdrop.pulse = 1;
    setMood(side, 'hurt', 2000);
    if (!match.foe) return finish('topout');
    side.down = true;
    side.outAt = match.time;
    const rest = match.sides.filter((s) => !s.down);
    for (const s of rest) setMood(s, 'happy', 2000);
    FX.text(cx, cy, 'K.O.!', { size: 130 * (side.view.cell / 36), color: '#fff', glow: '#ff1744', max: 2 });
    if (match.triple && match.kind !== 'online') {
      if (rest.length <= 1) finish('ko');
    } else if (match.kind !== 'online') {
      other.kos++;
      finish('ko');
    } else if (!side.remote) {
      report(match.time < MATCH_MS ? match.time : null);
    }
  }

  /* ---------- online judging ---------- */
  /* My side of the match is over: freeze my board and tell the other player. */
  function report(ko) {
    const m = match;
    if (m.mine) return;
    m.mine = { ko, sent: m.me.sent, height: m.me.game.height(), stats: m.me.stats };
    if (m.triple) m.reports[m.me.slot] = m.mine;
    Net.send(Object.assign({ t: 'done' }, m.mine));
    judge();
  }

  /* Both computers run this on the same two reports, so neither one is referee. */
  function judge() {
    const m = match;
    if (m.triple) return judge3();
    if (!m.mine || !m.theirs || m.over) return;
    const { result, reason } = Engine.verdict(m.mine, m.theirs);
    for (const [side, own, won] of [[m.me, m.mine, result > 0], [m.foe, m.theirs, result < 0]]) {
      side.sent = own.sent;
      Object.assign(side.stats, own.stats);
      side.kos = reason === 'ko' && won ? 1 : 0;
    }
    finish(reason, result);
  }

  /* Three players: wait for all three reports, then rank them the same way everywhere. */
  function judge3() {
    const m = match;
    if (m.over || m.reports.some((r) => !r)) return;
    const slots = Engine.placements(m.reports);
    const side = (slot) => m.sides.find((s) => s.slot === slot);
    for (const slot of slots) {
      side(slot).sent = m.reports[slot].sent;
      Object.assign(side(slot).stats, m.reports[slot].stats);
    }
    m.order = slots.map(side);
    const place = m.order.indexOf(m.me);
    const out = m.reports.filter((r) => r.ko !== null).length;
    finish(out >= 2 ? 'ko' : 'time', place === 0 ? 1 : place === 2 ? -1 : 0);
  }

  /* How long my board plays: to the full time, or until the match is settled. */
  function playLimit(m) {
    if (m.triple) {
      const kos = m.reports.filter((r, slot) => r && slot !== m.me.slot && r.ko !== null).map((r) => r.ko);
      return kos.length >= 2 ? Math.min(MATCH_MS, Math.max(...kos)) : MATCH_MS;
    }
    return m.theirs && m.theirs.ko !== null ? Math.min(MATCH_MS, m.theirs.ko) : MATCH_MS;
  }

  function readReport(msg) {
    const num = (v) => Math.max(0, Number(v) || 0);
    const stats = {};
    for (const key in match.me.stats) stats[key] = num(msg.stats && msg.stats[key]);
    return { ko: msg.ko === null ? null : num(msg.ko), sent: num(msg.sent), height: num(msg.height), stats };
  }

  /* ---------- end of match ---------- */
  /* Best first: players still standing (most lines sent, then lowest stack), then
   * the knocked-out ones, latest first. */
  function standings() {
    const by = (a, b) => b.sent - a.sent || a.game.height() - b.game.height();
    const alive = match.sides.filter((s) => !s.down).sort(by);
    const out = match.sides.filter((s) => s.down).sort((a, b) => b.outAt - a.outAt);
    return [...alive, ...out];
  }

  function decide() {
    if (match.triple) {
      const place = standings().indexOf(match.me);
      return place === 0 ? 1 : place === 2 ? -1 : 0;
    }
    const { me, foe } = match;
    // Most KOs, then most lines sent, then the lower stack.
    const order = [me.kos - foe.kos, me.sent - foe.sent, foe.game.height() - me.game.height()];
    const first = order.find((d) => d !== 0);
    return first === undefined ? 0 : Math.sign(first);
  }

  function awardStars(result) {
    const notes = [];
    if (result > 0) {
      save.wins++;
      const top = Math.max(...match.foes.map((f) => Characters.ROSTER.find((c) => c.id === f.char.id).rank));
      save.stars += top > save.rank ? 2 : 1;
    } else if (result < 0) {
      save.losses++;
      save.stars -= 1;
    }
    if (save.stars >= 5 && save.rank < 110) {
      save.rank++;
      save.stars = 2;
      save.coins += 200;
      notes.push(`RANK UP! ${rankName(save.rank)}  (+200 coins)`);
    } else if (save.stars < 0) {
      if (save.rank > 1) {
        save.rank--;
        save.stars = 2;
        notes.push(`Rank down: ${rankName(save.rank)}`);
      } else {
        save.stars = 0;
      }
    }
    save.stars = Math.min(5, save.stars);
    return notes;
  }

  function finish(reason, forced) {
    if (match.over) return;
    const m = match;
    m.over = { reason, notes: [] };
    Sound.stopMusic();
    if (m.mode === 'battle') {
      const result = forced !== undefined ? forced : decide();
      m.over.result = result;
      if (m.kind === 'cpu') {
        const coins = result > 0 ? 30 : result === 0 ? 15 : 10;
        save.coins += coins;
        m.over.coins = coins;
        m.over.notes = awardStars(result);
      }
      if (m.triple) {
        m.over.order = m.order || standings();
        m.over.order.forEach((s, i) => setMood(s, i === 0 ? 'happy' : i === 2 ? 'hurt' : 'idle', 1e9));
      } else {
        setMood(m.me, result > 0 ? 'happy' : result < 0 ? 'hurt' : 'idle', 1e9);
        setMood(m.foe, result < 0 ? 'happy' : result > 0 ? 'hurt' : 'idle', 1e9);
      }
      const win = m.kind === 'local' ? (result > 0 ? 'P1 WINS!' : 'P2 WINS!')
        : result > 0 ? 'YOU WIN!' : m.triple && result === 0 ? '2ND PLACE' : m.kind === 'online' ? LOSS_TAUNT : 'YOU LOSE';
      FX.banner(result === 0 && !m.triple ? 'DRAW' : win, result > 0 ? '#ffe14d' : result < 0 ? '#ff4d6d' : '#9ffcff', 2.2,
        reason === 'ko' ? 'K.O.' : "TIME'S UP");
      Sound.play(result < 0 && m.kind !== 'local' ? 'lose' : 'win');
    } else {
      if (m.score > save.bestScore) {
        save.bestScore = m.score;
        m.over.notes.push('NEW HIGH SCORE!');
      }
      FX.banner('GAME OVER', '#ff4d6d', 2);
      Sound.play('lose');
    }
    persist();
    m.endFor = 2200;
  }

  const fmt = (ms, precise) => {
    const s = Math.max(0, ms) / 1000;
    const m = Math.floor(s / 60);
    const rest = precise ? (s % 60).toFixed(2).padStart(5, '0') : String(Math.floor(s % 60)).padStart(2, '0');
    return `${m}:${rest}`;
  };

  /* ---------- update ---------- */
  function update(dt) {
    const m = match;
    if (!m) return;
    for (const side of [m.me, m.foe]) {
      if (side && side.moodFor > 0 && (side.moodFor -= dt) <= 0) side.mood = 'idle';
    }

    if (state === 'countdown') {
      m.countdown -= dt;
      const n = Math.ceil((m.countdown - 200) / 1000);
      if (n !== m.lastCount && n >= 1 && n <= 3) {
        m.lastCount = n;
        FX.text(800, 430, String(n), { size: 200, color: '#fff', glow: '#7c5cff', max: 0.95 });
        Sound.play('count');
      }
      if (m.countdown <= 200) {
        state = 'play';
        FX.text(800, 430, 'GO!', { size: 190, color: '#fff36b', glow: '#ff7a00', max: 0.8 });
        Sound.play('go');
        Sound.startMusic();
        m.me.game.start();
        for (const f of m.foes) if (!f.remote) f.game.start();
        // Keys held through the countdown take effect on the first frame.
        for (const c of m.ctrls) {
          if (c.das.dir) c.das.t = save.das;
          c.side.game.softDropping = c.down;
        }
      }
      return;
    }

    if (state === 'over') {
      if (m.endFor > 0 && (m.endFor -= dt) <= 0) showResults();
      return;
    }
    if (state !== 'play') return;

    // Once you are out, the other two play on at triple speed.
    if (m.triple && m.kind === 'cpu' && m.me.down) dt *= 3;
    m.time += dt;
    for (const c of m.ctrls) repeatKeys(c, dt);

    for (const side of m.sides) {
      if (side.remote) {
        for (const item of side.game.pending) item.age += dt;
      } else if (!m.mine && !side.down) {
        if (side.bot) side.bot.update(side.game, dt);
        side.game.tick(dt);
      }
      handleEvents(side);
      if (m.over) break;
    }

    if (m.kind === 'online' && (m.netAcc += dt) >= 50) {
      m.netAcc = 0;
      const snap = Net.pack(m.me.game);
      const text = JSON.stringify(snap);
      if (text !== m.lastSnap) {
        m.lastSnap = text;
        Net.send({ t: 'snap', s: snap });
      }
    }

    if (!m.over && m.mode === 'battle') {
      speedUpVersus();
      const left = MATCH_MS - m.time;
      if (left <= 30000 && !m.rushShown) {
        m.rushShown = true;
        FX.banner('HURRY UP!', '#ff4d6d', 1.3, m.boosts.has('rush') ? 'FINAL RUSH ACTIVE' : '30 SECONDS LEFT');
        Sound.setTempo(168);
      }
      const sec = Math.ceil(left / 1000);
      if (sec <= 10 && sec !== m.lastTick && left > 0) {
        m.lastTick = sec;
        Sound.play('tick');
      }
      if (m.kind !== 'online') {
        if (left <= 0) finish('time');
      } else {
        // Play to the full time, or only as long as a knocked-out rival lasted.
        if (m.time >= playLimit(m)) report(null);
      }
    }
    if (m.over) state = 'over';
  }

  /* ---------- drawing ---------- */
  function drawQueue(side, count) {
    const game = side.game;
    const [x, y, w, size] = side.view.next;
    const first = size * 3.6, each = size * 2.9;
    panel(g, x, y, w, 36 + first + (count - 1) * each);
    label(g, 'NEXT', x + w / 2, y + 20, 18);
    for (let i = 0; i < count; i++) {
      const cy = y + 36 + (i === 0 ? first / 2 : first + (i - 0.5) * each);
      mini(g, game.queue[i], x + w / 2, cy, i === 0 ? size : size * 0.8);
    }
  }

  function drawHold(side) {
    const [x, y, w, size] = side.view.hold;
    panel(g, x, y, w, size * 4.6);
    label(g, 'HOLD', x + w / 2, y + 20, 18);
    if (side.game.holdType) mini(g, side.game.holdType, x + w / 2, y + size * 2.7, size, side.game.holdUsed);
  }

  function nameplate(side, sub) {
    const [x, y, w] = side.view.plate;
    panel(g, x, y, w, 62, side.view.color);
    Characters.draw(g, side.char, x + 36, y + 33, 0.5, side.mood, clock);
    label(g, side.char.name, x + 74, y + 22, 26, '#fff', 'left');
    label(g, sub, x + 74, y + 46, 16, side.view.color, 'left');
  }

  function stat(x, y, name, value, size = 40, color = '#fff') {
    label(g, name, x, y, 17);
    label(g, value, x, y + size * 0.72, size, color);
  }

  function drawBattle() {
    const m = match, { me, foe } = m;
    const rank = `Rank ${save.rank} · ${rankName(save.rank)}`;
    nameplate(me, m.kind === 'local' ? 'WASD side' : rank);
    nameplate(foe, m.kind === 'cpu' ? foe.char.tag : m.kind === 'local' ? 'Arrow key side' : 'Online');

    for (const side of [me, foe]) {
      side.view.grey = side.down ? 1 : 0;
      Render.board(g, side.game, side.view, clock);
    }
    for (const side of [me, foe]) {
      drawHold(side);
      drawQueue(side, 5);
    }

    const left = MATCH_MS - m.time;
    const hurry = left <= 30000;
    const c = m.cx;
    panel(g, c - 100, 120, 200, 104, hurry ? '#ff4d6d' : '#6f5cff');
    const beat = hurry && left > 0 ? 1 + Math.max(0, (left % 1000) / 1000 - 0.8) * 0.8 : 1;
    label(g, 'TIME', c, 142, 17);
    label(g, fmt(Math.ceil(left / 1000) * 1000), c, 187, 60 * beat, hurry ? '#ff7089' : '#fff');
    label(g, `SPEED ${m.level} / ${MATCH_MS / VS_STEP_MS}`, c, 233, 15, '#7dffb0');

    for (const [side, y] of [[me, 242], [foe, 516]]) {
      panel(g, c - 100, y, 200, 256, side.view.color);
      Characters.draw(g, side.char, c, y + 78, 1.15, side.mood, clock);
      label(g, 'LINES SENT', c, y + 170, 17);
      label(g, String(side.sent), c, y + 212, 56, side.view.color);
    }
    label(g, 'VS', c, 508, 24, '#fff');

    const active = BOOSTS.filter((b) => m.boosts.has(b.id));
    active.forEach((b, i) => {
      panel(g, 92, 270 + i * 46, 136, 36, '#ffd21f');
      label(g, b.name.toUpperCase(), 160, 289 + i * 46, 17, '#ffe98a');
    });
  }

  function drawTriple() {
    const m = match, { me } = m;
    nameplate(me, `Rank ${save.rank} · ${rankName(save.rank)}`);
    for (const f of m.foes) nameplate(f, f.char.rank ? `Rank ${f.char.rank}` : 'Online');
    for (const side of m.sides) {
      side.view.grey = side.down ? 1 : 0;
      Render.board(g, side.game, side.view, clock);
    }
    drawHold(me);
    drawQueue(me, 5);

    const left = MATCH_MS - m.time;
    const hurry = left <= 30000;
    const beat = hurry && left > 0 ? 1 + Math.max(0, (left % 1000) / 1000 - 0.8) * 0.8 : 1;
    panel(g, 450, 36, 136, 112, hurry ? '#ff4d6d' : '#6f5cff');
    label(g, 'TIME', 518, 58, 16);
    label(g, fmt(Math.ceil(left / 1000) * 1000), 518, 103, 48 * beat, hurry ? '#ff7089' : '#fff');
    label(g, `SPEED ${m.level} / ${MATCH_MS / VS_STEP_MS}`, 518, 137, 14, '#7dffb0');

    panel(g, 450, 320, 136, 96, me.view.color);
    label(g, 'LINES SENT', 518, 342, 15);
    label(g, String(me.sent), 518, 390, 48, me.view.color);
    for (const f of m.foes) {
      const [x] = f.view.plate;
      panel(g, x, 790, 240, 74, f.view.color);
      label(g, 'LINES SENT', x + 120, 810, 15);
      label(g, String(f.sent), x + 120, 848, 40, f.view.color);
    }
    for (const side of m.sides) {
      if (!side.down) continue;
      const [cx, cy] = boardCenter(side.view);
      label(g, 'OUT', cx, cy, side === me ? 84 : 60, '#ff6f8a');
    }
    if (me.down && !m.over) label(g, m.kind === 'cpu' ? 'FAST FORWARD ▶▶' : 'SPECTATING', 800, 120, 26, '#ffe14d');
  }

  function drawSolo() {
    const m = match, side = m.me, game = side.game;
    side.view.grey = 0;
    nameplate(side, 'Classic');
    Render.board(g, game, side.view, clock);
    drawHold(side);
    drawQueue(side, 5);

    panel(g, 390, 270, 196, 360);
    stat(488, 296, 'SCORE', String(m.score), 44, '#ffe14d');
    stat(488, 386, 'LEVEL', String(m.level), 56, '#7dffb0');
    stat(488, 486, 'LINES', String(game.totalLines), 40);
    const into = game.totalLines % LINES_PER_LEVEL;
    label(g, `${LINES_PER_LEVEL - into} lines to speed up`, 488, 576, 16);
    g.fillStyle = 'rgba(255,255,255,.14)';
    g.fillRect(410, 596, 156, 12);
    g.fillStyle = '#7dffb0';
    g.fillRect(410, 596, (156 * into) / LINES_PER_LEVEL, 12);
    Characters.draw(g, side.char, 488, 720, 1.4, side.mood, clock);
  }

  let view = { scale: 1, ox: 0, oy: 0, dpr: 1 };
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth, h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const scale = Math.min(w / 1600, h / 900);
    view = { scale, ox: (w - 1600 * scale) / 2, oy: (h - 900 * scale) / 2, dpr, w, h };
    document.documentElement.style.setProperty('--ui', Math.min(1.4, Math.max(0.55, scale)));
  }
  window.addEventListener('resize', resize);

  function heat() {
    if (!match || state === 'menu') return 0;
    let h = Math.max(0, (match.me.game.height() - 9) / 9);
    if (match.mode === 'battle' && MATCH_MS - match.time <= 30000) h = Math.max(h, 0.7);
    h = Math.max(h, Math.min(0.5, (match.level - 1) / 20));
    return Math.min(1, h);
  }

  function draw(dt) {
    g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    Backdrop.draw(g, view.w, view.h, dt, heat());
    g.translate(view.ox, view.oy);
    g.scale(view.scale, view.scale);
    if (!match || state === 'menu') return;
    const [sx, sy] = FX.offset('screen');
    g.save();
    g.translate(sx, sy);
    if (match.mode === 'battle') (match.triple ? drawTriple : drawBattle)();
    else drawSolo();
    FX.draw(g);
    g.restore();
    g.font = `600 15px ${FONT}`;
    const hint = match.kind === 'local'
      ? 'P1: A D move · S soft · W rotate · Q counter · SPACE drop · E / L-SHIFT hold      P2: ← → ↓ · ↑ rotate · , counter · ENTER drop · . / R-SHIFT hold'
      : '← → move · ↓ soft · SPACE hard drop · ↑/X rotate · Z counter · C/SHIFT hold · ESC menu';
    label(g, hint, 800, 878, 16, 'rgba(220,215,255,.65)');
  }

  /* ---------- input ---------- */
  const KEYS_SOLO = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down', ArrowUp: 'cw', KeyX: 'cw',
    KeyZ: 'ccw', ControlLeft: 'ccw', ControlRight: 'ccw', Space: 'hard', KeyC: 'hold',
    ShiftLeft: 'hold', ShiftRight: 'hold',
  };
  const KEYS_P1 = {
    KeyA: 'left', KeyD: 'right', KeyS: 'down', KeyW: 'cw', KeyQ: 'ccw', Space: 'hard',
    KeyE: 'hold', ShiftLeft: 'hold',
  };
  const KEYS_P2 = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down', ArrowUp: 'cw', Comma: 'ccw',
    Enter: 'hard', NumpadEnter: 'hard', Period: 'hold', ShiftRight: 'hold',
  };

  function resetKeys() {
    if (!match) return;
    for (const c of match.ctrls) {
      c.left = c.right = c.down = false;
      c.das = { dir: 0, t: 0, acc: 0 };
      c.side.game.softDropping = false;
    }
  }

  const canAct = (side) => state === 'play' && !!side.game.piece && !match.mine;

  function press(c, action) {
    const { side } = c;
    const game = side.game;
    if (action === 'left' || action === 'right') {
      const dir = action === 'left' ? -1 : 1;
      c[action] = true;
      c.das = { dir, t: 0, acc: 0 };
      if (canAct(side)) game.move(dir);
    } else if (action === 'down') {
      c.down = true;
      if (state === 'play') {
        game.softDropping = true;
        if (canAct(side) && game.stepDown() && match.mode === 'classic') match.score += 1;
        game.fallAcc = 0;
      }
    } else if (canAct(side)) {
      if (action === 'cw') game.rotate(1);
      else if (action === 'ccw') game.rotate(-1);
      else if (action === 'hard') game.hardDrop();
      else if (action === 'hold') game.hold();
      handleEvents(side);
      if (match.over) state = 'over';
    }
  }

  function release(c, action) {
    if (action === 'down') {
      c.down = false;
      c.side.game.softDropping = false;
    } else if (action === 'left' || action === 'right') {
      c[action] = false;
      const other = action === 'left' ? 'right' : 'left';
      c.das = { dir: c[other] ? (other === 'left' ? -1 : 1) : 0, t: 0, acc: 0 };
    }
  }

  function repeatKeys(c, dt) {
    const das = c.das;
    if (!das.dir || !canAct(c.side)) return;
    das.t += dt;
    if (das.t < save.das) return;
    const game = c.side.game;
    if (save.arr <= 0) {
      while (game.move(das.dir));
      return;
    }
    das.acc += dt;
    while (das.acc >= save.arr) {
      das.acc -= save.arr;
      if (!game.move(das.dir)) break;
    }
  }

  window.addEventListener('keydown', (e) => {
    if (state === 'menu' || !match) return;
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (!e.repeat) togglePause();
      e.preventDefault();
      return;
    }
    if ((state !== 'play' && state !== 'countdown') || match.menuOpen) return;
    for (const c of match.ctrls) {
      const action = c.map[e.code];
      if (!action) continue;
      e.preventDefault();
      if (e.repeat) continue;
      if (state === 'play') press(c, action);
      else if (action === 'left' || action === 'right') {
        c[action] = true;
        c.das = { dir: action === 'left' ? -1 : 1, t: 0, acc: 0 };
      } else if (action === 'down') c.down = true;
    }
  });
  window.addEventListener('keyup', (e) => {
    if (!match) return;
    for (const c of match.ctrls) if (c.map[e.code]) release(c, c.map[e.code]);
  });

  function hideOverlay() {
    overlay.className = 'hidden';
    overlay.innerHTML = '';
  }

  let resumeState = 'play';
  function togglePause() {
    if (match.kind === 'online') {
      // The other player keeps playing, so this is a menu and not a pause.
      if (state !== 'play' && state !== 'countdown') return;
      match.menuOpen = !match.menuOpen;
      resetKeys();
      if (match.menuOpen) showLeave();
      else hideOverlay();
    } else if (state === 'play' || state === 'countdown') {
      resumeState = state;
      state = 'paused';
      resetKeys();
      Sound.pauseMusic(true);
      showPause();
    } else if (state === 'paused') {
      state = resumeState;
      hideOverlay();
      Sound.pauseMusic(false);
    }
  }
  window.addEventListener('blur', () => {
    resetKeys();
    if (state === 'play' && match.kind !== 'online') togglePause();
  });

  /* ---------- online ---------- */
  let wantRematch = false;
  let roomCode = '';

  function onNetMessage(msg) {
    if (msg.t === 'hello') {
      rivalAvatar = Characters.avatarId(msg.avatar);
      return;
    }
    if (msg.t === 'room') {
      roomCode = String(msg.code).replace(/[^A-Z]/g, '');
      return showWaiting(roomCode);
    }
    if (msg.t === 'lobby') {
      if (!match) showWaiting(roomCode, Number(msg.have) || 1, Number(msg.need) || 2);
      return;
    }
    if (msg.t === 'error') return showLobby(msg.msg); // always one of our own strings
    if (msg.t === 'start') {
      wantRematch = false;
      return startMatch('battle', {
        kind: 'online', seed: Number(msg.seed) || 0, bombs: !!msg.bombs,
        triple: msg.players === 3, slot: msg.slot,
        avatars: Array.isArray(msg.avatars) ? msg.avatars.slice(0, 3).map(String) : [],
      });
    }
    if (msg.t === 'left') {
      Sound.stopMusic();
      FX.reset();
      return showLobby(match && match.triple ? 'A player left the match' : 'Your rival left the match');
    }
    if (!match || match.kind !== 'online') return;
    if (msg.t === 'rematch') {
      wantRematch = true;
      const button = overlay.querySelector('[data-act="again"]');
      if (button && !button.disabled) button.textContent = 'Rival wants a rematch!';
      return;
    }
    if (match.over) return;
    const foe = (match.triple && match.foes.find((f) => f.slot === Number(msg.from))) || match.foe;
    if (msg.t === 'snap') {
      Net.unpack(foe.game, msg.s);
    } else if (msg.t === 'ev' && Array.isArray(msg.list)) {
      foe.inbox.push(...msg.list.slice(0, 20).map(Net.cleanEvent).filter(Boolean));
    } else if (msg.t === 'attack') {
      const n = Math.min(40, Math.max(0, Math.floor(Number(msg.n) || 0)));
      if (n) {
        foe.sent += n;
        // It lands on every other player; only my own board takes real garbage.
        for (const target of match.sides) if (target !== foe && !target.down) launchAttack(foe, target, n, false);
      }
    } else if (msg.t === 'done') {
      handleEvents(foe); // show their K.O. before any result
      if (match.triple) match.reports[foe.slot] = readReport(msg);
      else match.theirs = readReport(msg);
      judge();
      if (match.over) {
        match.menuOpen = false;
        hideOverlay();
        state = 'over';
      }
    }
  }

  async function online(message) {
    const note = overlay.querySelector('.note');
    if (note) note.textContent = 'Connecting…';
    try {
      rivalAvatar = 'ace';
      roomCode = message.code ? String(message.code).toUpperCase() : '';
      await Net.connect(onNetMessage);
      Net.send(Object.assign({ avatar: save.avatar }, message));
    } catch (err) {
      showLobby(err.message);
    }
  }

  function showLobby(note = '') {
    Net.close();
    state = 'menu';
    match = null;
    show(`
      <h2>Online battle</h2>
      <p class="note" role="status">${note}</p>
      <h3>Your avatar</h3>
      <div class="avatars">${Characters.AVATARS.map((a) => `
        <button class="card" data-avatar="${a.id}">
          <canvas width="130" height="120" data-char="${a.id}"></canvas>
          <i>${a.label}</i>
        </button>`).join('')}
      </div>
      <div class="sheet center">
        <p>One player creates a room, the others type its code. A 1v1v1 room starts once two friends have joined.</p>
        <div class="row">
          <button class="go" data-act="create">Create 1v1 room</button>
          <button class="go" data-act="create3">Create 1v1v1 room</button>
        </div>
        <div class="row">
          <input class="code" maxlength="4" placeholder="CODE" aria-label="Room code" autocomplete="off" spellcheck="false">
          <button data-act="join">Join</button>
        </div>
        <p class="small">Your friend opens this same page. The two browsers connect directly, so each can see the other's IP address: play with people you know.</p>
      </div>
      <div class="row"><button data-act="back">Back</button></div>`);
    portraits();
    const mark = () => overlay.querySelectorAll('[data-avatar]').forEach((el) => {
      const picked = el.dataset.avatar === Characters.avatarId(save.avatar);
      el.classList.toggle('on', picked);
      el.setAttribute('aria-pressed', picked);
    });
    mark();
    on('[data-avatar]', (el) => {
      save.avatar = el.dataset.avatar;
      persist();
      mark();
    });
    const input = overlay.querySelector('.code');
    const join = () => {
      if (input.value.length === 4) online({ t: 'join', code: input.value });
    };
    on('.code', () => { input.value = input.value.toUpperCase().replace(/[^A-Z]/g, ''); }, 'input');
    on('.code', (el, ev) => ev.key === 'Enter' && join(), 'keydown');
    on('[data-act="join"]', join);
    on('[data-act="create"]', () => online({ t: 'create', bombs: save.bombs }));
    on('[data-act="create3"]', () => online({ t: 'create', bombs: save.bombs, triple: true }));
    on('[data-act="back"]', showVersus);
  }

  function showWaiting(code, have = 1, need = 2) {
    show(`
      <h2>Room code</h2>
      <p class="roomcode">${code}</p>
      <p class="sub">${need > 2 || have > 1 ? `Players ${have} / ${need}. Waiting for the rest…` : 'Waiting for your rival to join…'}</p>
      <div class="row"><button data-act="back">Cancel</button></div>`);
    on('[data-act="back"]', () => showLobby());
  }

  function showLeave() {
    show(`
      <h2>Leave match?</h2>
      <p class="sub">The match is still running.</p>
      <div class="row column">
        <button class="go" data-act="resume">Keep playing</button>
        <button data-act="quit">Leave</button>
      </div>`);
    on('[data-act="resume"]', togglePause);
    on('[data-act="quit"]', showMenu);
  }

  /* ---------- menus ---------- */
  function show(html) {
    overlay.innerHTML = html;
    overlay.className = '';
    overlay.scrollTop = 0;
  }

  function on(selector, fn, event = 'click') {
    overlay.querySelectorAll(selector).forEach((el) => el.addEventListener(event, (ev) => {
      Sound.init();
      if (event === 'click') Sound.play('click');
      fn(el, ev);
    }));
  }

  function portraits() {
    overlay.querySelectorAll('canvas[data-char]').forEach((c) => {
      const char = Characters.ROSTER.find((r) => r.id === c.dataset.char) || wearing(Characters.YOU, c.dataset.char);
      const cg = c.getContext('2d');
      cg.clearRect(0, 0, c.width, c.height);
      Characters.draw(cg, char, c.width / 2, c.height / 2 + 6, 1.1, c.dataset.mood || 'idle', 0);
    });
  }

  const stars = (n) => '★'.repeat(Math.max(0, n)) + '☆'.repeat(Math.max(0, 5 - n));

  function showMenu() {
    Net.close();
    state = 'menu';
    match = null;
    Sound.stopMusic();
    FX.reset();
    show(`
      <h1 class="logo"><span>TETRIS</span><span>WAR</span></h1>
      <p class="sub">Stack it solo, or take someone on</p>
      <div class="modes">
        <button class="big" data-go="classic"><b>CLASSIC</b><i>Endless, speeds up every 10 lines · best ${save.bestScore}</i></button>
        <button class="big hot" data-go="vs"><b>VS</b><i>Head-to-head: CPU, same keyboard or online</i></button>
      </div>
      <div class="row">
        <button data-act="help">How to play</button>
        <button data-act="settings">Settings</button>
      </div>
      <p class="small">Unofficial fan project. Not affiliated with or endorsed by The Tetris Company. Tetris is its trademark.</p>`);
    on('[data-go]', (el) => (el.dataset.go === 'vs' ? showVersus() : startMatch('classic')));
    on('[data-act="help"]', showHelp);
    on('[data-act="settings"]', () => showSettings(showMenu));
  }

  function showVersus() {
    Net.close();
    state = 'menu';
    match = null;
    show(`
      <h2>VS</h2>
      <div class="profile">
        <b>Rank ${save.rank} · ${rankName(save.rank)}</b>
        <span class="stars">${stars(save.stars)}</span>
        <span>🪙 ${save.coins}</span>
        <span>${save.wins}W / ${save.losses}L</span>
      </div>
      <div class="modes">
        <button class="big hot" data-go="cpu"><b>VS CPU</b><i>Rank up against six rivals</i></button>
        <button class="big hot" data-go="triple"><b>1v1v1</b><i>You against two CPUs. Attacks hit both, halved</i></button>
        <button class="big hot" data-go="local"><b>2 PLAYERS</b><i>Share one keyboard</i></button>
        <button class="big hot" data-go="online"><b>ONLINE</b><i>Battle friends: 1v1 or 1v1v1</i></button>
      </div>
      <div class="row"><button data-act="back">Back</button></div>`);
    on('[data-go]', (el) => {
      const go = el.dataset.go;
      if (go === 'cpu') showSelect();
      else if (go === 'triple') startMatch('battle', { kind: 'cpu', triple: true });
      else if (go === 'local') startMatch('battle', { kind: 'local' });
      else showLobby();
    });
    on('[data-act="back"]', showMenu);
  }

  function showSelect() {
    let total = 0;
    chosenBoosts = new Set([...chosenBoosts].filter((id) => {
      total += BOOSTS.find((b) => b.id === id).cost;
      return total <= save.coins;
    }));
    const spent = [...chosenBoosts].reduce((s, id) => s + BOOSTS.find((b) => b.id === id).cost, 0);
    show(`
      <h2>Pick your rival</h2>
      <div class="roster">${Characters.ROSTER.map((c) => `
        <button class="card ${save.foe === c.id ? 'on' : ''}" data-foe="${c.id}" style="--c:${c.color}">
          <canvas width="130" height="120" data-char="${c.id}"></canvas>
          <b>${c.name}</b><i>${c.tag}</i><em>Rank ${c.rank}${c.rank > save.rank ? ' · ★★ on win' : ''}</em>
        </button>`).join('')}
      </div>
      <h3>Boosts <small>🪙 ${save.coins - spent} left after purchase</small></h3>
      <div class="row">${BOOSTS.map((b) => `
        <button class="boost ${chosenBoosts.has(b.id) ? 'on' : ''}" data-boost="${b.id}"
          ${!chosenBoosts.has(b.id) && save.coins - spent < b.cost ? 'disabled' : ''}>
          <b>${b.name} · 🪙${b.cost}</b><i>${b.desc}</i>
        </button>`).join('')}
      </div>
      <div class="row">
        <button data-act="back">Back</button>
        <button class="go" data-act="fight">FIGHT!</button>
      </div>`);
    portraits();
    on('[data-foe]', (el) => {
      save.foe = el.dataset.foe;
      persist();
      showSelect();
    });
    on('[data-boost]', (el) => {
      const id = el.dataset.boost;
      if (chosenBoosts.has(id)) chosenBoosts.delete(id);
      else chosenBoosts.add(id);
      showSelect();
    });
    on('[data-act="back"]', showVersus);
    on('[data-act="fight"]', () => startMatch('battle'));
  }

  function showHelp() {
    show(`
      <h2>How to play</h2>
      <div class="sheet">
        <p><b>Classic:</b> play as long as you can. Every 10 lines the pieces fall faster.</p>
        <p><b>VS</b> starts much faster than Classic and speeds up every 20 seconds.</p>
        <p><b>Win a VS match</b> by knocking out your rival. If both survive 2:00, the most lines sent wins, then the lower stack.</p>
        <p><b>1v1v1:</b> you against two CPUs, or two friends online. Every attack is sent to both rivals, but each one only gets half of it (rounded up). Last one standing wins. If you get knocked out, the others play on at triple speed to settle the places.</p>
        <p><b>Bombs:</b> garbage rows can't be filled. Land a piece directly on a bomb to blow its row up. Stacked bombs chain and send extra lines.</p>
        <p><b>Attack:</b> your attacks cancel the meter beside your board first. Whatever is left in it rises after your next drop.</p>
        <table>
          <tr><th>Clear</th><th>Lines sent</th><th>Back-to-back</th></tr>
          <tr><td>Single / Double / Triple</td><td>0 / 1 / 2</td><td>—</td></tr>
          <tr><td>Tetris</td><td>4</td><td>6</td></tr>
          <tr><td>T-Spin Single / Double / Triple</td><td>2 / 4 / 6</td><td>3 / 6 / 9</td></tr>
          <tr><td>Perfect clear</td><td>+10</td><td>—</td></tr>
          <tr><td>Combo bonus</td><td>+1 rising to +4</td><td>—</td></tr>
        </table>
        <p><b>Keys:</b> ← → move, ↓ soft drop, Space hard drop, ↑ or X rotate, Z or Ctrl counter-rotate, C or Shift hold, Esc pause.</p>
      </div>
      <div class="row"><button class="go" data-act="back">Got it</button></div>`);
    on('[data-act="back"]', showMenu);
  }

  function showSettings(back) {
    const slider = (key, name, min, max, hint) => `
      <label><span>${name}<i>${hint}</i></span>
        <input type="range" min="${min}" max="${max}" value="${save[key]}" data-range="${key}">
        <output>${save[key]} ms</output></label>`;
    const toggle = (key, name) => `
      <label><span>${name}</span><input type="checkbox" data-check="${key}" ${save[key] ? 'checked' : ''}></label>`;
    show(`
      <h2>Settings</h2>
      <div class="sheet">
        ${slider('das', 'DAS', 60, 300, 'delay before a held direction repeats')}
        ${slider('arr', 'ARR', 0, 80, 'repeat interval, 0 is instant')}
        ${slider('sdf', 'Soft drop', 5, 80, 'time per row, lower is faster')}
        ${toggle('music', 'Music')}
        ${toggle('sfx', 'Sound effects')}
        ${toggle('shake', 'Screen shake')}
        ${toggle('bombs', 'Bomb garbage (off: rows with holes)')}
      </div>
      <div class="row">
        <button data-act="reset">Reset progress</button>
        <button class="go" data-act="back">Done</button>
      </div>`);
    on('[data-range]', (el) => {
      save[el.dataset.range] = Number(el.value);
      el.nextElementSibling.textContent = `${el.value} ms`;
      if (match) for (const c of match.ctrls) c.side.game.softDropMs = save.sdf;
      persist();
    }, 'input');
    on('[data-check]', (el) => {
      save[el.dataset.check] = el.checked;
      applySettings();
      persist();
    }, 'change');
    on('[data-act="back"]', back);
    let armed = false;
    on('[data-act="reset"]', (el) => {
      if (!armed) {
        armed = true;
        el.textContent = 'Click again to erase rank and records';
        return;
      }
      const keep = { das: save.das, arr: save.arr, sdf: save.sdf, music: save.music, sfx: save.sfx, shake: save.shake, bombs: save.bombs, avatar: save.avatar };
      save = Object.assign({}, DEFAULTS, keep);
      persist();
      showSettings(back);
    });
  }

  function showPause() {
    show(`
      <h2>Paused</h2>
      <div class="row column">
        <button class="go" data-act="resume">Resume</button>
        <button data-act="restart">Restart</button>
        <button data-act="settings">Settings</button>
        <button data-act="quit">Quit to menu</button>
      </div>`);
    on('[data-act="resume"]', togglePause);
    on('[data-act="restart"]', () => startMatch(match.mode, { kind: match.kind, triple: match.triple }));
    on('[data-act="settings"]', () => showSettings(showPause));
    on('[data-act="quit"]', showMenu);
  }

  function showResults() {
    const m = match, o = m.over, s = m.me.stats;
    let head, body;
    if (m.mode === 'battle') {
      head = m.triple ? ['Victory!', '2nd place', m.kind === 'online' ? LOSS_TAUNT : 'Defeat'][o.order.indexOf(m.me)] : o.result === 0 ? 'Draw' : m.kind === 'local' ? `Player ${o.result > 0 ? 1 : 2} wins!`
        : o.result > 0 ? 'Victory!' : m.kind === 'online' ? LOSS_TAUNT : 'Defeat';
      const f = m.foe ? m.foe.stats : null;
      const row = (name, a, b) => `<tr><td>${a}</td><th>${name}</th><td>${b}</td></tr>`;
      const place = (s) => ['1st', '2nd', '3rd'][o.order.indexOf(s)];
      const faces = m.kind !== 'cpu' ? '' : `<div class="row">${m.foes.map((c) => `<canvas width="130" height="120" data-char="${c.char.id}"
        data-mood="${(m.triple ? o.order[0] !== c : o.result > 0) ? 'hurt' : 'happy'}"></canvas>`).join('')}</div>`;
      const triple = () => {
        const cols = (f) => m.sides.map((s) => `<td>${f(s)}</td>`).join('');
        const line = (name, f) => `<tr><th>${name}</th>${cols(f)}</tr>`;
        return `<table class="vs"><tr><th></th>${m.sides.map((s) => `<th>${s.char.name}</th>`).join('')}</tr>
          ${line('Place', place)}
          ${line('Lines sent', (s) => s.sent)}
          ${line('Tetrises', (s) => s.stats.tetris)}
          ${line('T-Spins', (s) => s.stats.tspin)}
          ${line('Max combo', (s) => s.stats.maxCombo)}
          ${line('Bombs blown', (s) => s.stats.bombs)}
        </table>`;
      };
      body = `
        ${faces}
        ${m.triple ? triple() : `<table class="vs">
          <tr><th>${m.me.char.name}</th><th></th><th>${m.foe.char.name}</th></tr>
          ${row('K.O.', m.me.kos, m.foe.kos)}
          ${row('Lines sent', m.me.sent, m.foe.sent)}
          ${row('Tetrises', s.tetris, f.tetris)}
          ${row('T-Spins', s.tspin, f.tspin)}
          ${row('Max combo', s.maxCombo, f.maxCombo)}
          ${row('Bombs blown', s.bombs, f.bombs)}
        </table>`}
        ${m.kind === 'cpu' ? `<p>+${o.coins} coins · Rank ${save.rank} ${rankName(save.rank)} <span class="stars">${stars(save.stars)}</span></p>` : ''}`;
    } else {
      head = `${m.score}`;
      body = `<p>Level ${m.level} · ${m.me.game.totalLines} lines</p>`;
    }
    show(`
      <h2 class="${m.mode === 'battle' && o.result < 0 && m.kind !== 'local' ? 'bad' : ''}">${head}</h2>
      <div class="sheet center">${o.notes.map((n) => `<p class="note">${n}</p>`).join('')}${body}</div>
      <div class="row">
        <button data-act="menu">Menu</button>
        ${m.mode === 'battle' && m.kind === 'cpu' && !m.triple ? '<button data-act="select">Change rival</button>' : ''}
        <button class="go" data-act="again">${m.mode === 'battle' ? 'Rematch' : 'Again'}</button>
      </div>`);
    portraits();
    on('[data-act="menu"]', showMenu);
    on('[data-act="select"]', () => {
      match = null;
      state = 'menu';
      showSelect();
    });
    on('[data-act="again"]', (el) => {
      if (m.kind !== 'online') return startMatch(m.mode, { kind: m.kind, triple: m.triple });
      el.disabled = true;
      el.textContent = 'Waiting for rival…';
      Net.send({ t: 'rematch' });
    });
    if (m.kind === 'online' && wantRematch) overlay.querySelector('[data-act="again"]').textContent = 'Rival wants a rematch!';
  }

  /* ---------- loop ---------- */
  let last = performance.now();
  function step(now) {
    // Online matches run on real time, so catch up after a stall.
    const online = match && match.kind === 'online';
    let left = Math.min(online ? 3000 : 50, Math.max(0, now - last));
    last = now;
    const total = left;
    if (state !== 'paused') {
      do {
        const dt = Math.min(50, left);
        left -= dt;
        clock += dt / 1000;
        update(dt);
        FX.update(dt);
      } while (left > 0);
    }
    return Math.min(50, total);
  }

  function frame(now) {
    draw(step(now));
    requestAnimationFrame(frame);
  }

  // Background windows can stop animation frames; keep an online match alive.
  setInterval(() => {
    const now = performance.now();
    if (match && match.kind === 'online' && now - last > 90) step(now);
  }, 100);

  resize();
  showMenu();
  requestAnimationFrame(frame);

  // Console handle for debugging and automated checks.
  window.__bb = { get state() { return state; }, get match() { return match; }, startMatch };
})();
