/* All sound is synthesised at runtime: original chiptune loop plus effects. */
(function (root) {
  'use strict';
  let ctx = null, master, musicBus, sfxBus, noiseBuf;
  let musicOn = true, sfxOn = true;
  let timer = null, step = 0, nextTime = 0, tempo = 140, playing = false;

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createDynamicsCompressor();
    master.connect(ctx.destination);
    musicBus = ctx.createGain();
    musicBus.gain.value = musicOn ? 0.22 : 0;
    musicBus.connect(master);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = sfxOn ? 0.5 : 0;
    sfxBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  function tone(freq, dur, opts = {}) {
    if (!ctx) return;
    const { type = 'square', vol = 0.2, at = 0, slide = 0, bus = sfxBus, time } = opts;
    const t = time !== undefined ? time : ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur, opts = {}) {
    if (!ctx) return;
    const { vol = 0.3, freq = 1200, at = 0, bus = sfxBus, time, filter = 'lowpass', slide = 0 } = opts;
    const t = time !== undefined ? time : ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, t);
    if (slide) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(bus);
    src.start(t, Math.random() * 0.5, dur);
  }

  const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
  const arp = (notes, gap, opts) => notes.forEach((n, i) => tone(midi(n), 0.16, Object.assign({ at: i * gap }, opts)));

  const SFX = {
    move: () => tone(220, 0.035, { vol: 0.07 }),
    rotate: () => tone(330, 0.06, { type: 'triangle', vol: 0.18, slide: 1.4 }),
    spin: () => arp([76, 83], 0.04, { type: 'sawtooth', vol: 0.12 }),
    hold: () => arp([64, 71], 0.05, { type: 'triangle', vol: 0.18 }),
    drop: () => { noise(0.09, { vol: 0.35, freq: 700 }); tone(110, 0.1, { type: 'sine', vol: 0.4, slide: 0.5 }); },
    lock: () => tone(160, 0.05, { type: 'triangle', vol: 0.15 }),
    clear: (combo = 0) => {
      const base = 64 + Math.min(combo, 10) * 2;
      arp([base, base + 4, base + 7], 0.045, { vol: 0.14 });
      noise(0.2, { vol: 0.15, freq: 5000, filter: 'highpass' });
    },
    tetris: () => {
      arp([60, 64, 67, 72, 76, 79, 84], 0.04, { vol: 0.15 });
      noise(0.5, { vol: 0.3, freq: 3000, slide: 0.1 });
    },
    tspin: () => {
      arp([67, 72, 74, 79, 86], 0.05, { type: 'sawtooth', vol: 0.13 });
      noise(0.35, { vol: 0.2, freq: 6000, filter: 'highpass' });
    },
    attack: () => tone(500, 0.25, { type: 'sawtooth', vol: 0.1, slide: 3 }),
    incoming: () => { tone(98, 0.14, { vol: 0.2 }); tone(98, 0.14, { vol: 0.2, at: 0.17 }); },
    garbage: () => { noise(0.25, { vol: 0.4, freq: 350 }); tone(70, 0.25, { type: 'sine', vol: 0.5, slide: 0.6 }); },
    bomb: () => { noise(0.45, { vol: 0.55, freq: 2200, slide: 0.08 }); tone(140, 0.4, { type: 'sine', vol: 0.6, slide: 0.25 }); },
    shield: () => arp([88, 84, 88], 0.04, { type: 'triangle', vol: 0.15 }),
    ko: () => {
      noise(0.9, { vol: 0.6, freq: 1800, slide: 0.05 });
      tone(330, 0.8, { type: 'sawtooth', vol: 0.25, slide: 0.15 });
    },
    count: () => tone(520, 0.18, { type: 'triangle', vol: 0.35 }),
    go: () => arp([72, 76, 79, 84], 0.03, { vol: 0.2 }),
    tick: () => tone(1000, 0.05, { vol: 0.12 }),
    win: () => arp([60, 64, 67, 72, 67, 72, 76, 84], 0.11, { vol: 0.18 }),
    lose: () => arp([67, 63, 60, 55, 48], 0.17, { type: 'triangle', vol: 0.3 }),
    click: () => tone(600, 0.06, { type: 'triangle', vol: 0.2, slide: 1.3 }),
  };

  // Original 8-bar loop in A minor: chord roots plus a lead phrase.
  const ROOTS = [45, 45, 41, 41, 48, 48, 43, 40];
  const THIRDS = [3, 3, 4, 4, 4, 4, 4, 4];
  const LEAD = [
    [81, 0, 76, 0, 84, 83, 0, 76], [81, 0, 84, 0, 88, 0, 86, 84],
    [81, 0, 77, 0, 84, 81, 0, 77], [84, 0, 81, 77, 0, 79, 81, 0],
    [79, 0, 76, 0, 84, 83, 0, 79], [88, 0, 86, 84, 0, 83, 79, 0],
    [83, 0, 79, 0, 86, 83, 0, 79], [80, 0, 83, 0, 88, 86, 83, 80],
  ];

  function schedule() {
    if (!ctx || !playing) return;
    const eighth = 60 / tempo / 2;
    while (nextTime < ctx.currentTime + 0.2) {
      const bar = Math.floor(step / 8) % 8;
      const beat = step % 8;
      const t = nextTime;
      const root = ROOTS[bar];
      tone(midi(root + (beat % 2 ? 12 : 0)), eighth * 0.9, { type: 'triangle', vol: 0.55, bus: musicBus, time: t });
      const chord = [0, THIRDS[bar], 7, 12];
      tone(midi(root + 24 + chord[beat % 4]), eighth * 0.5, { vol: 0.09, bus: musicBus, time: t + eighth / 2 });
      const note = LEAD[bar][beat];
      if (note && Math.floor(step / 64) % 3 !== 0) {
        tone(midi(note), eighth * 1.4, { vol: 0.15, bus: musicBus, time: t });
      }
      if (beat % 4 === 0) tone(130, 0.14, { type: 'sine', vol: 0.9, slide: 0.35, bus: musicBus, time: t });
      if (beat % 4 === 2) noise(0.12, { vol: 0.4, freq: 1800, filter: 'highpass', bus: musicBus, time: t });
      noise(0.03, { vol: 0.16, freq: 8000, filter: 'highpass', bus: musicBus, time: t + eighth / 2 });
      nextTime += eighth;
      step++;
    }
  }

  const Sound = {
    init,
    play(name, arg) {
      if (ctx && sfxOn && SFX[name]) SFX[name](arg);
    },
    startMusic() {
      init();
      if (!ctx) return;
      this.stopMusic();
      playing = true;
      step = 0;
      tempo = 140;
      nextTime = ctx.currentTime + 0.05;
      timer = setInterval(schedule, 40);
    },
    stopMusic() {
      playing = false;
      if (timer) clearInterval(timer);
      timer = null;
    },
    pauseMusic(p) {
      if (!ctx) return;
      if (p) {
        playing = false;
      } else if (timer) {
        playing = true;
        nextTime = ctx.currentTime + 0.05;
      }
    },
    setTempo(t) { tempo = t; },
    setMusic(on) {
      musicOn = on;
      if (musicBus) musicBus.gain.value = on ? 0.22 : 0;
    },
    setSfx(on) {
      sfxOn = on;
      if (sfxBus) sfxBus.gain.value = on ? 0.5 : 0;
    },
  };
  root.Sound = Sound;
})(window);
