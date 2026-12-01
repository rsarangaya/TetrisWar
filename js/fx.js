/* Particles, popups, attack comets, screen shake and the reactive backdrop. */
(function (root) {
  'use strict';
  const rnd = (a, b) => a + Math.random() * (b - a);
  const FONT = '"Bahnschrift", "Arial Narrow", Impact, sans-serif';

  const FX = {
    particles: [], rings: [], texts: [], comets: [], trails: [], flashes: [], banners: [],
    shakes: {},
    reduced: false,

    reset() {
      this.particles = [];
      this.rings = [];
      this.texts = [];
      this.comets = [];
      this.trails = [];
      this.flashes = [];
      this.banners = [];
      this.shakes = {};
    },

    shake(key, power) {
      if (this.reduced) return;
      this.shakes[key] = Math.min(30, Math.max(this.shakes[key] || 0, power));
    },

    offset(key) {
      const p = this.shakes[key] || 0;
      return p > 0.3 ? [rnd(-p, p), rnd(-p, p)] : [0, 0];
    },

    burst(x, y, color, n, speed = 320, size = 7) {
      if (this.particles.length > 900) return;
      for (let i = 0; i < n; i++) {
        const a = rnd(0, Math.PI * 2), v = rnd(speed * 0.25, speed);
        this.particles.push({
          x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3,
          life: 0, max: rnd(0.4, 0.95), color, size: rnd(size * 0.5, size * 1.3),
          spin: rnd(-9, 9), rot: rnd(0, 6),
        });
      }
    },

    ring(x, y, color, radius = 160, width = 10) {
      this.rings.push({ x, y, color, radius, width, life: 0, max: 0.5 });
    },

    text(x, y, str, opts = {}) {
      const t = Object.assign({ size: 36, color: '#fff', glow: '#4cf', max: 1.2, delay: 0 }, opts);
      this.texts.push(Object.assign(t, { x, y, str, life: -t.delay }));
    },

    banner(str, color, max = 1.1, sub = '') {
      this.banners = [{ str, color, max, sub, life: 0 }];
    },

    trail(x, y, w, h, color) {
      this.trails.push({ x, y, w, h, color, life: 0, max: 0.22 });
    },

    flash(x, y, w, h, color = '#fff', max = 0.22) {
      this.flashes.push({ x, y, w, h, color, life: 0, max });
    },

    comet(from, to, color, power, done) {
      const lift = rnd(140, 280);
      this.comets.push({
        from, to, color, power, done, life: 0, max: 0.42,
        mid: [(from[0] + to[0]) / 2 + rnd(-60, 60), Math.min(from[1], to[1]) - lift],
        tail: [],
      });
    },

    update(dt) {
      const s = dt / 1000;
      const age = (list) => list.filter((o) => (o.life += s) < o.max);
      for (const k in this.shakes) this.shakes[k] *= Math.pow(0.0015, s);
      for (const p of this.particles) {
        p.vy += 900 * s;
        p.x += p.vx * s;
        p.y += p.vy * s;
        p.rot += p.spin * s;
      }
      this.particles = age(this.particles);
      this.rings = age(this.rings);
      this.texts = age(this.texts);
      this.trails = age(this.trails);
      this.flashes = age(this.flashes);
      this.banners = age(this.banners);
      const landed = [];
      for (const c of this.comets) {
        c.life += s;
        const t = Math.min(1, c.life / c.max), e = t * t * (3 - 2 * t), u = 1 - e;
        c.x = u * u * c.from[0] + 2 * u * e * c.mid[0] + e * e * c.to[0];
        c.y = u * u * c.from[1] + 2 * u * e * c.mid[1] + e * e * c.to[1];
        c.tail.push([c.x, c.y]);
        if (c.tail.length > 12) c.tail.shift();
        if (c.life >= c.max) landed.push(c);
      }
      this.comets = this.comets.filter((c) => c.life < c.max);
      for (const c of landed) {
        this.burst(c.to[0], c.to[1], c.color, 14 + c.power * 3, 280);
        this.ring(c.to[0], c.to[1], c.color, 50 + c.power * 10, 6);
        if (c.done) c.done();
      }
    },

    draw(g) {
      g.save();
      for (const t of this.trails) {
        const a = 1 - t.life / t.max;
        const grad = g.createLinearGradient(0, t.y, 0, t.y + t.h);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(1, t.color);
        g.globalAlpha = a * 0.55;
        g.fillStyle = grad;
        g.fillRect(t.x, t.y, t.w, t.h);
      }
      g.globalCompositeOperation = 'lighter';
      for (const f of this.flashes) {
        const k = f.life / f.max;
        g.globalAlpha = (1 - k) * 0.85;
        g.fillStyle = f.color;
        g.fillRect(f.x - k * 30, f.y + (f.h * k) / 2, f.w + k * 60, f.h * (1 - k));
      }
      for (const r of this.rings) {
        const k = r.life / r.max;
        g.globalAlpha = 1 - k;
        g.strokeStyle = r.color;
        g.lineWidth = r.width * (1 - k) + 1;
        g.beginPath();
        g.arc(r.x, r.y, r.radius * (1 - Math.pow(1 - k, 3)), 0, Math.PI * 2);
        g.stroke();
      }
      for (const c of this.comets) {
        c.tail.forEach(([x, y], i) => {
          const k = (i + 1) / c.tail.length;
          g.globalAlpha = k * 0.8;
          g.fillStyle = c.color;
          g.beginPath();
          g.arc(x, y, (4 + c.power * 1.2) * k, 0, Math.PI * 2);
          g.fill();
        });
        g.globalAlpha = 1;
        g.fillStyle = '#fff';
        g.beginPath();
        g.arc(c.x, c.y, 4 + c.power * 0.6, 0, Math.PI * 2);
        g.fill();
      }
      for (const p of this.particles) {
        g.globalAlpha = 1 - p.life / p.max;
        g.fillStyle = p.color;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        g.restore();
      }
      g.restore();
      for (const t of this.texts) this.drawText(g, t);
      for (const b of this.banners) this.drawBanner(g, b);
    },

    drawText(g, t) {
      if (t.life < 0) return;
      const k = t.life / t.max;
      const pop = k < 0.14 ? 0.4 + (k / 0.14) * 0.75 : k < 0.24 ? 1.15 - ((k - 0.14) / 0.1) * 0.15 : 1;
      g.save();
      g.translate(t.x, t.y - k * 34);
      g.scale(pop, pop);
      g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      g.font = `italic 900 ${t.size}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = t.size * 0.22;
      g.strokeStyle = 'rgba(8,6,28,.9)';
      g.strokeText(t.str, 0, 0);
      g.shadowColor = t.glow;
      g.shadowBlur = 22;
      g.fillStyle = t.color;
      g.fillText(t.str, 0, 0);
      g.restore();
    },

    drawBanner(g, b) {
      const k = b.life / b.max;
      const slide = k < 0.15 ? 1 - k / 0.15 : k > 0.85 ? -(k - 0.85) / 0.15 : 0;
      g.save();
      g.globalAlpha = k > 0.85 ? (1 - k) / 0.15 : 1;
      g.fillStyle = 'rgba(8,6,28,.72)';
      g.fillRect(0, 380, 1600, 150);
      g.fillStyle = b.color;
      g.fillRect(0, 376, 1600, 5);
      g.fillRect(0, 529, 1600, 5);
      g.translate(800 + slide * 1100, b.sub ? 438 : 456);
      g.font = `italic 900 108px ${FONT}`;
      // Long messages shrink to stay on screen.
      const size = Math.min(108, (108 * 1480) / g.measureText(b.str).width);
      g.font = `italic 900 ${size}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = b.color;
      g.shadowBlur = 34;
      g.fillStyle = '#fff';
      g.fillText(b.str, 0, 0);
      if (b.sub) {
        g.shadowBlur = 0;
        g.font = `700 30px ${FONT}`;
        g.fillStyle = b.color;
        g.fillText(b.sub, 0, 66);
      }
      g.restore();
    },
  };

  /* Full-window backdrop: neon horizon grid, stars and drifting outlines. */
  const Backdrop = {
    t: 0, heat: 0, pulse: 0,
    stars: Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), z: rnd(0.2, 1) })),
    shards: Array.from({ length: 16 }, (_, i) => ({
      x: Math.random(), y: Math.random(), s: rnd(14, 38), v: rnd(0.012, 0.04), r: rnd(0, 6),
      w: rnd(-0.5, 0.5), type: 'IOTSZJL'[i % 7],
    })),

    draw(g, w, h, dt, heatTarget) {
      const s = dt / 1000;
      this.heat += (heatTarget - this.heat) * Math.min(1, s * 2.5);
      this.t += s * (1 + this.heat * 2.4);
      this.pulse *= Math.pow(0.02, s);
      const heat = this.heat;
      const hue = 250 + heat * 95; // violet when calm, red under pressure

      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, `hsl(${hue - 20}, 60%, 6%)`);
      sky.addColorStop(0.6, `hsl(${hue}, 65%, ${13 + this.pulse * 14}%)`);
      sky.addColorStop(1, `hsl(${hue + 40}, 70%, 8%)`);
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);

      g.fillStyle = '#fff';
      for (const st of this.stars) {
        const y = ((st.y + this.t * 0.008 * st.z) % 1) * h * 0.65;
        g.globalAlpha = 0.25 + st.z * 0.5 * Math.abs(Math.sin(this.t * st.z * 2 + st.x * 9));
        g.fillRect(st.x * w, y, st.z * 2.4, st.z * 2.4);
      }

      const horizon = h * 0.64;
      g.globalAlpha = 1;
      const sunR = Math.min(w, h) * 0.24 * (1 + this.pulse * 0.15);
      const sun = g.createLinearGradient(0, horizon - sunR, 0, horizon);
      sun.addColorStop(0, `hsla(${hue + 80}, 100%, 65%, .5)`);
      sun.addColorStop(1, `hsla(${hue + 40}, 100%, 55%, .04)`);
      g.fillStyle = sun;
      g.beginPath();
      g.arc(w / 2, horizon, sunR, Math.PI, 0);
      g.fill();

      g.strokeStyle = `hsl(${hue + 60}, 100%, 62%)`;
      g.lineWidth = 1.4;
      for (let i = 0; i < 14; i++) {
        const k = ((i + this.t * 0.7) % 14) / 14;
        g.globalAlpha = k * 0.45;
        const y = horizon + Math.pow(k, 2.2) * (h - horizon);
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(w, y);
        g.stroke();
      }
      g.globalAlpha = 0.22;
      for (let i = -12; i <= 12; i++) {
        g.beginPath();
        g.moveTo(w / 2 + i * w * 0.025, horizon);
        g.lineTo(w / 2 + i * w * 0.16, h);
        g.stroke();
      }

      const shapes = (root.Engine || {}).ROT;
      if (shapes) {
        g.lineWidth = 2;
        for (const sh of this.shards) {
          sh.y -= sh.v * s * (1 + heat * 3);
          sh.r += sh.w * s;
          if (sh.y < -0.1) { sh.y = 1.1; sh.x = Math.random(); }
          g.save();
          g.translate(sh.x * w, sh.y * h);
          g.rotate(sh.r);
          g.globalAlpha = 0.16 + this.pulse * 0.3;
          g.strokeStyle = `hsl(${hue + sh.s * 4}, 100%, 70%)`;
          for (const [cx, cy] of shapes[sh.type][0]) {
            g.strokeRect((cx - 1.5) * sh.s, (cy - 1) * sh.s, sh.s - 3, sh.s - 3);
          }
          g.restore();
        }
      }
      g.globalAlpha = 1;
    },
  };

  root.FX = FX;
  root.Backdrop = Backdrop;
  root.FONT = FONT;
})(window);
