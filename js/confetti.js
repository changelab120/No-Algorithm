// No Distraction — themed confetti & fireworks Canvas animation for completion rewards
// Each theme gets its own palette so the celebration belongs to the active look:
//   sketch : ink / charcoal / silver ink with warm ivory-gold accents on white paper
//   light  : clean monochrome with gentle pastel points
//   dark   : silver white monochrome with soft neon-like points

export const FX_PALETTES = {
  sketch: {
    confetti: ['#111111', '#2b2b2b', '#4c4c4c', '#7a7a7a', '#a1a1aa', '#c9a227', '#e8d9a8', '#f3efe6'],
    sparks: ['#111111', '#4c4c4c', '#7a7a7a', '#c9a227', '#d4b24a', '#8a8a8a'],
    rings: ['rgba(17,17,17,0.55)', 'rgba(201,162,39,0.6)', 'rgba(122,122,122,0.5)'],
    glow: false,
  },
  light: {
    confetti: ['#111111', '#3f3f46', '#71717a', '#a1a1aa', '#d4d4d8', '#f4d7d3', '#d9def5', '#f3e6c8'],
    sparks: ['#111111', '#71717a', '#d9def5', '#f4d7d3', '#c9a227'],
    rings: ['rgba(17,17,17,0.45)', 'rgba(129,140,248,0.42)', 'rgba(201,162,39,0.5)'],
    glow: false,
  },
  dark: {
    confetti: ['#f4f4f5', '#d4d4d8', '#a1a1aa', '#71717a', '#93c5fd', '#c4b5fd', '#f9a8d4', '#fde68a'],
    sparks: ['#ffffff', '#93c5fd', '#c4b5fd', '#f9a8d4', '#fde68a'],
    rings: ['rgba(244,244,245,0.5)', 'rgba(147,197,253,0.55)', 'rgba(196,181,253,0.55)'],
    glow: true,
  },
};

function fxRand(min, max) {
  return min + Math.random() * (max - min);
}

function fxPick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

export class CelebrationFX {
  constructor(canvas) {
    this.canvas = canvas || null;
    this.ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    this.particles = [];
    this.rings = [];
    this.running = false;
    this.raf = 0;
    this.theme = 'sketch';
    this.palette = FX_PALETTES.sketch;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.lastTime = 0;
    this.startedAt = 0;
    this.reduced = false;
    this._timers = [];
    this._onResize = () => this.resize();
  }

  get count() {
    return this.particles.length + this.rings.length;
  }

  resize() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, Math.round(rect.width || window.innerWidth || 390));
    this.h = Math.max(1, Math.round(rect.height || window.innerHeight || 844));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  start(theme = 'sketch') {
    if (!this.canvas || !this.ctx) return false;
    this.stop();
    const key = FX_PALETTES[theme] ? theme : 'sketch';
    this.theme = key;
    this.palette = FX_PALETTES[key];
    this.resize();
    this.running = true;
    this.lastTime = performance.now();
    this.startedAt = this.lastTime;
    this.reduced =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.addEventListener('resize', this._onResize);

    this._openingBursts();
    if (!this.reduced) {
      this._schedule(560, () => this._popper(0.1 * this.w, this.h + 4, -Math.PI / 2 + 0.42, 42));
      this._schedule(880, () => this._popper(0.9 * this.w, this.h + 4, -Math.PI / 2 - 0.42, 42));
      this._schedule(1350, () => this._firework(0.5 * this.w, 0.3 * this.h, 1));
      this._schedule(2050, () => this._firework(0.2 * this.w, 0.38 * this.h, 0.8));
      this._schedule(2650, () => this._firework(0.8 * this.w, 0.36 * this.h, 0.8));
      this._schedule(3500, () => this._finale());
      this._schedule(4800, () => this._confettiRain(22));
    }
    this.raf = requestAnimationFrame((t) => this._loop(t));
    return true;
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const id of this._timers) clearTimeout(id);
    this._timers = [];
    window.removeEventListener('resize', this._onResize);
    if (this.ctx && this.canvas) {
      this.ctx.save();
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.restore();
    }
    this.particles = [];
    this.rings = [];
  }

  _schedule(delay, fn) {
    const id = setTimeout(() => {
      if (this.running) fn();
    }, delay);
    this._timers.push(id);
  }

  _openingBursts() {
    const { w, h } = this;
    // Two party poppers from the bottom corners + an opening firework overhead.
    this._popper(0.16 * w, h + 4, -Math.PI / 2 + 0.36, this.reduced ? 14 : 46);
    this._popper(0.84 * w, h + 4, -Math.PI / 2 - 0.36, this.reduced ? 14 : 46);
    this._firework(0.5 * w, 0.24 * h, this.reduced ? 0.5 : 1.05);
    this._confettiRain(this.reduced ? 10 : 30);
  }

  _finale() {
    const { w, h } = this;
    this._firework(0.28 * w, 0.3 * h, 0.9);
    this._firework(0.72 * w, 0.28 * h, 0.9);
    this._firework(0.5 * w, 0.42 * h, 1);
    this._confettiRain(26);
  }

  _confettiRain(count) {
    const { w, palette } = this;
    for (let i = 0; i < count; i += 1) {
      const x = fxRand(0.04, 0.96) * w;
      const shape = fxPick(['rect', 'rect', 'rect', 'ribbon', 'dot']);
      this.particles.push({
        type: 'confetti',
        shape,
        x,
        y: fxRand(-120, -12),
        vx: fxRand(-36, 36),
        vy: fxRand(70, 190),
        g: fxRand(180, 320),
        drag: 0.992,
        rot: fxRand(0, Math.PI * 2),
        vr: fxRand(-4.5, 4.5),
        w: fxRand(6, 12),
        h: fxRand(9, 18),
        color: fxPick(palette.confetti),
        alpha: fxRand(0.78, 1),
        sway: fxRand(16, 54),
        swayFreq: fxRand(2.2, 4.6),
        phase: fxRand(0, Math.PI * 2),
        flipFreq: fxRand(4, 9),
        age: 0,
        life: fxRand(4.4, 7.4),
      });
    }
  }

  _popper(x, y, angle, count) {
    const { palette } = this;
    for (let i = 0; i < count; i += 1) {
      const spread = fxRand(-0.42, 0.42);
      const speed = fxRand(520, 1040);
      const shape = fxPick(['rect', 'rect', 'ribbon', 'ribbon', 'dot']);
      const color = fxPick(palette.confetti);
      const a = angle + spread;
      this.particles.push({
        type: 'confetti',
        shape,
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        g: fxRand(880, 1180),
        drag: 0.988,
        rot: fxRand(0, Math.PI * 2),
        vr: fxRand(-13, 13),
        w: fxRand(6, 13),
        h: fxRand(9, 20),
        color,
        alpha: fxRand(0.85, 1),
        sway: fxRand(10, 36),
        swayFreq: fxRand(3, 6),
        phase: fxRand(0, Math.PI * 2),
        flipFreq: fxRand(5, 11),
        age: 0,
        life: fxRand(2.2, 4.2),
      });
      if (i % 5 === 0) {
        this.particles.push({
          type: 'spark',
          shape: 'dot',
          x,
          y,
          vx: Math.cos(a) * speed * fxRand(0.7, 1.15),
          vy: Math.sin(a) * speed * fxRand(0.7, 1.15),
          g: 620,
          drag: 0.975,
          rot: 0,
          vr: 0,
          w: fxRand(2.5, 4.5),
          h: fxRand(2.5, 4.5),
          color: fxPick(palette.sparks),
          alpha: 1,
          sway: 0,
          swayFreq: 0,
          phase: 0,
          flipFreq: 0,
          age: 0,
          life: fxRand(0.8, 1.5),
        });
      }
    }
  }

  _firework(x, y, power = 1) {
    const { palette } = this;
    this.rings.push({
      x,
      y,
      r: 10 * power,
      vr: 300 * power,
      life: 0.85,
      age: 0,
      color: fxPick(palette.rings),
      lineWidth: 3.5 * power,
    });
    const sparkCount = Math.round(30 * power);
    for (let i = 0; i < sparkCount; i += 1) {
      const a = (Math.PI * 2 * i) / sparkCount + fxRand(-0.12, 0.12);
      const speed = fxRand(150, 420) * power;
      this.particles.push({
        type: 'spark',
        shape: 'dot',
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        g: 320,
        drag: 0.955,
        rot: 0,
        vr: 0,
        w: fxRand(2.4, 5.2),
        h: fxRand(2.4, 5.2),
        color: fxPick(palette.sparks),
        alpha: 1,
        sway: 0,
        swayFreq: 0,
        phase: 0,
        flipFreq: 0,
        age: 0,
        life: fxRand(0.8, 1.6),
      });
    }
    const confettiCount = Math.round(16 * power);
    for (let i = 0; i < confettiCount; i += 1) {
      const a = (Math.PI * 2 * i) / confettiCount + fxRand(-0.2, 0.2);
      const speed = fxRand(90, 300) * power;
      this.particles.push({
        type: 'confetti',
        shape: fxPick(['rect', 'rect', 'ribbon', 'dot']),
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        g: fxRand(520, 900),
        drag: 0.975,
        rot: fxRand(0, Math.PI * 2),
        vr: fxRand(-8, 8),
        w: fxRand(6, 11),
        h: fxRand(8, 17),
        color: fxPick(palette.confetti),
        alpha: fxRand(0.85, 1),
        sway: fxRand(8, 30),
        swayFreq: fxRand(2.4, 5),
        phase: fxRand(0, Math.PI * 2),
        flipFreq: fxRand(4, 9),
        age: 0,
        life: fxRand(1.8, 3.6),
      });
    }
  }

  _loop(now) {
    if (!this.running) return;
    const ts = Number.isFinite(now) ? now : performance.now();
    const dt = Math.min(0.045, Math.max(0.001, (ts - this.lastTime) / 1000));
    this.lastTime = ts;
    const elapsed = (ts - this.startedAt) / 1000;
    const { ctx, w, h, palette } = this;

    // Update particles
    const dragPow = (p) => Math.pow(p.drag, dt * 60);
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life || p.y > h + 70 || p.x < -90 || p.x > w + 90) {
        this.particles.splice(i, 1);
        continue;
      }
      const d = dragPow(p);
      p.vx *= d;
      p.vy = p.vy * d + p.g * dt;
      p.x += (p.vx + (p.sway ? Math.sin(p.age * p.swayFreq + p.phase) * p.sway : 0)) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    for (let i = this.rings.length - 1; i >= 0; i -= 1) {
      const r = this.rings[i];
      r.age += dt;
      r.r += r.vr * dt;
      if (r.age >= r.life) this.rings.splice(i, 1);
    }

    // Draw
    ctx.clearRect(0, 0, w, h);
    for (const r of this.rings) {
      const k = Math.max(0, 1 - r.age / r.life);
      ctx.save();
      ctx.globalAlpha = k * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(0.8, r.lineWidth * k);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    for (const p of this.particles) {
      const fade = Math.max(0, Math.min(1, (p.life - p.age) / 0.5));
      const alpha = p.alpha * fade;
      if (alpha <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      if (p.type === 'spark') {
        if (palette.glow) {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 12;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.8, p.w * 0.9), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.shape === 'dot') {
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1.6, p.w * 0.55), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'ribbon') {
        ctx.lineWidth = Math.max(1.6, p.w * 0.4);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-p.w * 1.4, 0);
        ctx.quadraticCurveTo(-p.w * 0.4, -p.h * 0.5, 0, 0);
        ctx.quadraticCurveTo(p.w * 0.4, p.h * 0.5, p.w * 1.4, 0);
        ctx.stroke();
      } else {
        // flutter: squash vertically as the paper turns in the air
        const flip = Math.cos(p.age * p.flipFreq + p.phase);
        ctx.scale(1, Math.max(0.18, Math.abs(flip)));
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    }

    if (elapsed > 11 && this.particles.length === 0 && this.rings.length === 0) {
      this.running = false;
      this.raf = 0;
      ctx.clearRect(0, 0, w, h);
      return;
    }
    this.raf = requestAnimationFrame((t) => this._loop(t));
  }
}
