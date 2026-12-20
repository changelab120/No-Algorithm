// No Distraction — real-time focus ambience generated with the WebAudio API
// (no audio files, no external streams — every sound is synthesised in the browser)

export const NOISES = [
  { id: 'rain', name: '빗소리', emoji: '🌧️', need: 0, desc: '창밖에 잔잔히 내리는 비' },
  { id: 'white', name: '화이트 노이즈', emoji: '🌫️', need: 30, desc: '집중을 덮는 균일한 소리' },
  { id: 'brown', name: '브라운 노이즈', emoji: '🪵', need: 60, desc: '낮고 묵직한 파도 같은 소리' },
  { id: 'cafe', name: '카페 톤', emoji: '☕', need: 100, desc: '잔잔한 카페의 웅성거림' },
];

export function noiseById(id) {
  return NOISES.find((n) => n.id === id) || null;
}

function makeNoiseBuffer(ctx, kind) {
  const length = Math.floor(ctx.sampleRate * 2.5);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    if (kind === 'white') {
      data[i] = white * 0.32;
    } else {
      // brown-ish random walk; the filters below shape rain / cafe from it
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
  }
  // Avoid a click at the loop seam by fading the last few ms.
  const fade = Math.floor(ctx.sampleRate * 0.02);
  for (let i = 0; i < fade; i += 1) {
    const k = i / fade;
    data[length - 1 - i] *= k;
    data[i] *= 1 - k;
  }
  return buffer;
}

export class NoiseEngine {
  constructor() {
    this.ctx = null;
    this.nodes = [];
    this.sources = [];
    this.gain = null;
    this.current = null;
    this.volume = 0.55;
  }

  _ensureContext() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) throw new Error('이 브라우저는 실시간 소리 합성을 지원하지 않아요.');
    if (!this.ctx) this.ctx = new Ctx();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  _track(node) {
    this.nodes.push(node);
    return node;
  }

  _build(kind) {
    const ctx = this._ensureContext();
    const source = ctx.createBufferSource();
    source.buffer = makeNoiseBuffer(ctx, kind === 'white' || kind === 'brown' ? kind : 'brown');
    source.loop = true;

    const out = ctx.createGain();
    out.gain.value = 0.0001;
    const volume = this.volume;

    const chain = [source];
    const add = (node) => {
      this._track(node);
      chain.push(node);
      return node;
    };

    if (kind === 'white') {
      const hp = add(ctx.createBiquadFilter());
      hp.type = 'highpass';
      hp.frequency.value = 120;
      source.connect(hp);
      hp.connect(out);
      out.gain.setTargetAtTime(volume * 0.5, ctx.currentTime, 0.4);
    } else if (kind === 'brown') {
      const lp = add(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 520;
      source.connect(lp);
      lp.connect(out);
      out.gain.setTargetAtTime(volume * 0.95, ctx.currentTime, 0.4);
    } else if (kind === 'rain') {
      const hp = add(ctx.createBiquadFilter());
      hp.type = 'highpass';
      hp.frequency.value = 700;
      const lp = add(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 5200;
      source.connect(hp);
      hp.connect(lp);
      lp.connect(out);
      // slow swell so the rain breathes
      const lfo = add(ctx.createOscillator());
      lfo.frequency.value = 0.11;
      const lfoGain = add(ctx.createGain());
      lfoGain.gain.value = volume * 0.25;
      lfo.connect(lfoGain);
      lfoGain.connect(out.gain);
      lfo.start();
      // sparse droplets: a second, brighter noise layer gated by random ticks
      const drops = ctx.createBufferSource();
      drops.buffer = makeNoiseBuffer(ctx, 'white');
      drops.loop = true;
      const bp = add(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.value = 2400;
      bp.Q.value = 1.6;
      const dropGain = add(ctx.createGain());
      dropGain.gain.value = 0.0001;
      drops.connect(bp);
      bp.connect(dropGain);
      dropGain.connect(out);
      drops.start();
      this.sources.push(drops);
      const dropTimer = setInterval(() => {
        if (!this.ctx) return;
        const t = this.ctx.currentTime;
        const peak = volume * (0.12 + Math.random() * 0.3);
        dropGain.gain.setTargetAtTime(peak, t, 0.02);
        dropGain.gain.setTargetAtTime(0.0001, t + 0.09, 0.06);
      }, 900);
      this.dropTimer = dropTimer;
      out.gain.setTargetAtTime(volume * 0.85, ctx.currentTime, 0.5);
    } else {
      // cafe: warm murmur + soft hiss
      const bp = add(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.value = 640;
      bp.Q.value = 0.55;
      const lp = add(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 1700;
      source.connect(bp);
      bp.connect(lp);
      lp.connect(out);
      const lfo = add(ctx.createOscillator());
      lfo.frequency.value = 0.07;
      const lfoGain = add(ctx.createGain());
      lfoGain.gain.value = volume * 0.3;
      lfo.connect(lfoGain);
      lfoGain.connect(out.gain);
      lfo.start();
      out.gain.setTargetAtTime(volume * 0.8, ctx.currentTime, 0.5);
    }

    source.start();
    this.sources.push(source);
    this.gain = out;
    out.connect(ctx.destination);
    return out;
  }

  play(kind) {
    if (!noiseById(kind)) return false;
    this.stop();
    this._build(kind);
    this.current = kind;
    return true;
  }

  stop() {
    if (this.dropTimer) {
      clearInterval(this.dropTimer);
      this.dropTimer = null;
    }
    for (const src of this.sources) {
      try {
        src.stop();
      } catch (error) {
        /* already stopped */
      }
    }
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch (error) {
        /* ignore */
      }
    }
    if (this.gain) {
      try {
        this.gain.disconnect();
      } catch (error) {
        /* ignore */
      }
    }
    this.sources = [];
    this.nodes = [];
    this.gain = null;
    this.current = null;
  }

  toggle(kind) {
    if (this.current === kind) {
      this.stop();
      return null;
    }
    this.play(kind);
    return this.current;
  }

  setVolume(value) {
    const v = Math.min(1, Math.max(0, Number(value)));
    if (!Number.isFinite(v)) return;
    this.volume = v;
    if (this.gain && this.ctx) {
      const base = this.current === 'white' ? 0.5 : this.current === 'brown' ? 0.95 : this.current === 'cafe' ? 0.8 : 0.85;
      this.gain.gain.setTargetAtTime(Math.max(0.0001, v * base), this.ctx.currentTime, 0.12);
    }
  }
}
