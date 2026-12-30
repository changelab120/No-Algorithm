// No Algorithm — seamless real-time focus ambience with the WebAudio API
// (no audio files, no external streams — every sound is synthesised in the browser)
//
// v1.4: the old engine looped a 2.5 s buffer with a 20 ms fade at both ends,
// which produced a dip/click and a noticeable "repeat" roughly every 3 seconds.
// Noise is now generated continuously:
//   1) AudioWorklet (primary) — a single processor keeps its random-walk state
//      across every render quantum and never resets, so there is no seam at all.
//   2) Fallback (no AudioWorklet) — a 24 s buffer whose first 2.5 s is an
//      equal-power crossfade with the material that follows the loop end, so
//      the wrap point is sample-continuous and the loop is far too long to feel
//      periodic.

// v1.6.0 — 3 copyright-free background music/sound tracks (campfire, Lo-fi,
// ambient pad) are synthesised procedurally with the WebAudio API: no audio
// files, no external streams, 0 KB download. They are unlocked with reward
// points (기본 소리 무료 · 모닥불 10점 · Lo-fi 20점 · 엠비언트 30점).
export const NOISES = [
  { id: 'rain', name: '빗소리', emoji: '🌧️', need: 0, desc: '창밖에 잔잔히 내리는 비' },
  { id: 'white', name: '화이트 노이즈', emoji: '🌫️', need: 0, desc: '집중을 덮는 균일한 소리' },
  { id: 'campfire', name: '모닥불', emoji: '🔥', need: 10, desc: '타닥타닥 장작 타는 소리' },
  { id: 'lofi', name: 'Lo-fi 음악', emoji: '🎧', need: 20, desc: '부드러운 코드 진행과 잔잔한 박자' },
  { id: 'ambient', name: '엠비언트 음악', emoji: '🌌', need: 30, desc: '느리게 변하는 따뜻한 패드 소리' },
  { id: 'brown', name: '브라운 노이즈', emoji: '🪵', need: 60, desc: '낮고 묵직한 파도 같은 소리' },
  { id: 'cafe', name: '카페 톤', emoji: '☕', need: 100, desc: '잔잔한 카페의 웅성거림' },
];

export function noiseById(id) {
  return NOISES.find((n) => n.id === id) || null;
}

const BASE_GAIN = {
  white: 0.5,
  brown: 0.95,
  rain: 0.85,
  cafe: 0.8,
  campfire: 0.9,
  lofi: 0.8,
  ambient: 0.8,
};
const BUFFER_SECONDS = 24;
const CROSSFADE_SECONDS = 2.5;

const WORKLET_SOURCE = `
class NDNoiseProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.lastBrown = 0;
  }
  process(inputs, outputs, parameters) {
    const output = outputs[0];
    if (!output || !output.length) return true;
    const channel = output[0];
    const kindParam = parameters && parameters.kind ? parameters.kind[0] : 0;
    const brown = Number(kindParam) === 1;
    let lastBrown = this.lastBrown;
    for (let i = 0; i < channel.length; i += 1) {
      const white = Math.random() * 2 - 1;
      if (brown) {
        // Leaky random walk continued across every render quantum — no reset.
        lastBrown = (lastBrown + 0.02 * white) / 1.02;
        channel[i] = lastBrown * 3.2;
      } else {
        channel[i] = white * 0.32;
      }
    }
    this.lastBrown = lastBrown;
    for (let ch = 1; ch < output.length; ch += 1) {
      output[ch].set(channel);
    }
    return true;
  }
}
registerProcessor('nd-noise', NDNoiseProcessor);
`;

/**
 * Builds a long, non-periodic noise buffer whose loop seam is sample-continuous.
 * The first `fadeLen` samples crossfade (equal-power) the material that follows
 * the loop end (`raw[loopLen .. loopLen + fadeLen]`) into the loop start, so
 * the last sample flows straight into the first one.
 */
function buildSeamlessBuffer(ctx, noiseType) {
  const sr = ctx.sampleRate || 48000;
  const loopLen = Math.floor(sr * BUFFER_SECONDS);
  const fadeLen = Math.min(Math.floor(sr * CROSSFADE_SECONDS), Math.floor(loopLen / 3));
  const total = loopLen + fadeLen;
  const raw = new Float32Array(total);
  const brown = noiseType !== 'white';
  let last = 0;
  for (let i = 0; i < total; i += 1) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      raw[i] = last * 3.2;
    } else {
      raw[i] = white * 0.32;
    }
  }
  const buffer = ctx.createBuffer(1, loopLen, sr);
  const data = buffer.getChannelData(0);
  data.set(raw.subarray(0, loopLen));
  const halfPi = Math.PI / 2;
  for (let i = 0; i < fadeLen; i += 1) {
    const t = i / fadeLen;
    const fadeIn = Math.sin(t * halfPi); // incoming: raw[0..fadeLen]
    const fadeOut = Math.cos(t * halfPi); // outgoing: raw[loopLen..loopLen+fadeLen]
    data[i] = raw[i] * fadeIn + raw[loopLen + i] * fadeOut;
  }
  return buffer;
}

export class NoiseEngine {
  constructor() {
    this.ctx = null;
    this.voice = null;
    this.current = null;
    this.volume = 0.55;
    this.mode = null; // 'worklet' | 'buffer'
    this._token = 0;
    this._buffers = new Map();
    this._workletPromise = null;
    this._workletState = 'idle'; // idle | ready | failed
  }

  _ensureContext() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) throw new Error('이 브라우저는 실시간 소리 합성을 지원하지 않아요.');
    if (!this.ctx) this.ctx = new Ctx();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  async _ensureWorklet(ctx) {
    if (this._workletState === 'ready') return true;
    if (this._workletState === 'failed') return false;
    if (!ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function' || typeof AudioWorkletNode === 'undefined') {
      this._workletState = 'failed';
      return false;
    }
    if (!this._workletPromise) {
      let url = '';
      this._workletPromise = (async () => {
        try {
          const blob = new Blob([WORKLET_SOURCE], { type: 'application/javascript' });
          url = URL.createObjectURL(blob);
          await ctx.audioWorklet.addModule(url);
          this._workletState = 'ready';
          return true;
        } catch (error) {
          this._workletState = 'failed';
          return false;
        } finally {
          if (url) {
            try {
              URL.revokeObjectURL(url);
            } catch (error) {
              /* ignore */
            }
          }
        }
      })();
    }
    return this._workletPromise;
  }

  _bufferFor(ctx, noiseType) {
    if (!this._buffers.has(noiseType)) {
      this._buffers.set(noiseType, buildSeamlessBuffer(ctx, noiseType));
    }
    return this._buffers.get(noiseType);
  }

  _makeSource(ctx, voice, noiseType, useWorklet) {
    if (useWorklet) {
      const node = new AudioWorkletNode(ctx, 'nd-noise', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        parameterData: { kind: noiseType === 'white' ? 0 : 1 },
      });
      voice.nodes.push(node);
      return node;
    }
    const source = ctx.createBufferSource();
    source.buffer = this._bufferFor(ctx, noiseType);
    source.loop = true;
    voice.nodes.push(source);
    voice.stoppables.push(source);
    // Start at a random spot inside the seamless loop so repeated plays vary.
    source.start(0, Math.random() * (BUFFER_SECONDS - CROSSFADE_SECONDS));
    return source;
  }

  _buildVoice(ctx, kind, useWorklet) {
    const V = this.volume;
    const out = ctx.createGain();
    out.gain.value = 0.0001;
    out.connect(ctx.destination);
    const voice = { out, nodes: [], stoppables: [], timers: [], disposed: false, usedWorklet: useWorklet };
    const add = (node) => {
      voice.nodes.push(node);
      return node;
    };
    const addOsc = (osc) => {
      voice.nodes.push(osc);
      voice.stoppables.push(osc);
      return osc;
    };
    const sourceType = kind === 'white' || kind === 'brown' ? kind : 'brown';

    if (kind === 'white') {
      const source = this._makeSource(ctx, voice, 'white', useWorklet);
      const hp = add(ctx.createBiquadFilter());
      hp.type = 'highpass';
      hp.frequency.value = 120;
      source.connect(hp);
      hp.connect(out);
      out.gain.setTargetAtTime(V * BASE_GAIN.white, ctx.currentTime, 0.4);
    } else if (kind === 'brown') {
      const source = this._makeSource(ctx, voice, 'brown', useWorklet);
      const lp = add(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 520;
      source.connect(lp);
      lp.connect(out);
      out.gain.setTargetAtTime(V * BASE_GAIN.brown, ctx.currentTime, 0.4);
    } else if (kind === 'rain') {
      const source = this._makeSource(ctx, voice, 'brown', useWorklet);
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
      const lfo = addOsc(ctx.createOscillator());
      lfo.frequency.value = 0.11;
      const lfoGain = add(ctx.createGain());
      lfoGain.gain.value = V * 0.25;
      lfo.connect(lfoGain);
      lfoGain.connect(out.gain);
      lfo.start();

      // sparse droplets: a second continuous noise layer gated by random ticks
      const drops = this._makeSource(ctx, voice, 'white', useWorklet);
      const bp = add(ctx.createBiquadFilter());
      bp.type = 'bandpass';
      bp.frequency.value = 2400;
      bp.Q.value = 1.6;
      const dropGain = add(ctx.createGain());
      dropGain.gain.value = 0.0001;
      drops.connect(bp);
      bp.connect(dropGain);
      dropGain.connect(out);

      const scheduleDrop = () => {
        if (voice.disposed || this.voice !== voice) return;
        const t = ctx.currentTime;
        const peak = this.volume * (0.12 + Math.random() * 0.3);
        dropGain.gain.setTargetAtTime(peak, t, 0.02);
        dropGain.gain.setTargetAtTime(0.0001, t + 0.09, 0.06);
        voice.dropTimer = setTimeout(scheduleDrop, 480 + Math.random() * 1150);
      };
      voice.dropTimer = setTimeout(scheduleDrop, 650);
      out.gain.setTargetAtTime(V * BASE_GAIN.rain, ctx.currentTime, 0.5);
    } else if (kind === 'campfire') {
      // campfire: low warm rumble + airy hiss + sparse crackling pops
      const bus = add(ctx.createGain());
      bus.gain.value = 1;
      bus.connect(out);
      const rumble = this._makeSource(ctx, voice, 'brown', useWorklet);
      const lp = add(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      const rumbleGain = add(ctx.createGain());
      rumbleGain.gain.value = 0.5;
      rumble.connect(lp);
      lp.connect(rumbleGain);
      rumbleGain.connect(bus);

      const hiss = this._makeSource(ctx, voice, 'white', useWorklet);
      const hissBp = add(ctx.createBiquadFilter());
      hissBp.type = 'bandpass';
      hissBp.frequency.value = 1600;
      hissBp.Q.value = 0.6;
      const hissGain = add(ctx.createGain());
      hissGain.gain.value = 0.07;
      hiss.connect(hissBp);
      hissBp.connect(hissGain);
      hissGain.connect(bus);

      // crackles: short bursts of high-passed noise gated by random ticks
      const crackle = this._makeSource(ctx, voice, 'white', useWorklet);
      const hp = add(ctx.createBiquadFilter());
      hp.type = 'bandpass';
      hp.frequency.value = 3400;
      hp.Q.value = 0.9;
      const crackleGain = add(ctx.createGain());
      crackleGain.gain.value = 0.0001;
      crackle.connect(hp);
      hp.connect(crackleGain);
      crackleGain.connect(bus);

      const scheduleCrackle = () => {
        if (voice.disposed || this.voice !== voice) return;
        const t = ctx.currentTime;
        const peak = 0.05 + Math.random() * 0.24;
        crackleGain.gain.setTargetAtTime(peak, t, 0.004);
        crackleGain.gain.setTargetAtTime(0.0001, t + 0.012 + Math.random() * 0.03, 0.01);
        const next = 70 + Math.random() * 420;
        voice.dropTimer = setTimeout(scheduleCrackle, next);
      };
      voice.dropTimer = setTimeout(scheduleCrackle, 300);

      // slow breathing of the flame
      const lfo = addOsc(ctx.createOscillator());
      lfo.frequency.value = 0.23;
      const lfoGain = add(ctx.createGain());
      lfoGain.gain.value = 0.1;
      lfo.connect(lfoGain);
      lfoGain.connect(bus.gain);
      lfo.start();
      out.gain.setTargetAtTime(V * BASE_GAIN.campfire, ctx.currentTime, 0.5);
    } else if (kind === 'lofi') {
      // Lo-fi: soft seventh chords, vinyl crackle and a gentle pulse
      const bus = add(ctx.createGain());
      bus.gain.value = 1;
      bus.connect(out);

      // vinyl crackle bed
      const vinyl = this._makeSource(ctx, voice, 'white', useWorklet);
      const vHp = add(ctx.createBiquadFilter());
      vHp.type = 'highpass';
      vHp.frequency.value = 2200;
      const vGain = add(ctx.createGain());
      vGain.gain.value = 0.045;
      vinyl.connect(vHp);
      vHp.connect(vGain);
      vGain.connect(bus);

      const chordGain = add(ctx.createGain());
      chordGain.gain.value = 0.0001;
      const lp = add(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 1150;
      lp.Q.value = 0.4;
      chordGain.connect(lp);
      lp.connect(bus);

      const chords = [
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [164.81, 196.0, 246.94, 293.66], // Em7
        [146.83, 174.61, 220.0, 261.63], // Dm7
        [130.81, 164.81, 196.0, 246.94], // Cmaj7
      ];
      const beat = 60 / 72; // 72 BPM
      const chordLen = beat * 4;
      let chordIndex = 0;
      let nextChordAt = ctx.currentTime + 0.15;
      let nextBeatAt = ctx.currentTime + 0.15;

      const playChord = (startAt) => {
        if (voice.disposed || this.voice !== voice) return;
        const notes = chords[chordIndex % chords.length];
        chordIndex += 1;
        chordGain.gain.cancelScheduledValues(startAt);
        chordGain.gain.setTargetAtTime(0.0001, startAt, 0.05);
        chordGain.gain.setTargetAtTime(0.22, startAt + 0.08, 0.5);
        chordGain.gain.setTargetAtTime(0.0001, startAt + chordLen - 0.5, 0.35);
        for (const f of notes) {
          for (const det of [-4, 4]) {
            const osc = ctx.createOscillator();
            osc.type = 'triangle';
            osc.frequency.value = f;
            osc.detune.value = det;
            const g = ctx.createGain();
            g.gain.value = 0.25;
            osc.connect(g);
            g.connect(chordGain);
            osc.start(startAt);
            osc.stop(startAt + chordLen + 0.6);
            voice.stoppables.push(osc);
            voice.nodes.push(osc, g);
          }
        }
      };

      const tickBeat = (at) => {
        if (voice.disposed || this.voice !== voice) return;
        // soft kick-like pulse
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(95, at);
        osc.frequency.exponentialRampToValueAtTime(48, at + 0.16);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.32, at + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
        osc.connect(g);
        g.connect(bus);
        osc.start(at);
        osc.stop(at + 0.3);
        voice.stoppables.push(osc);
        voice.nodes.push(osc, g);
      };

      const scheduleLofi = () => {
        if (voice.disposed || this.voice !== voice) return;
        const now = ctx.currentTime;
        while (nextChordAt < now + 0.4) {
          playChord(nextChordAt);
          nextChordAt += chordLen;
        }
        while (nextBeatAt < now + 0.4) {
          tickBeat(nextBeatAt);
          nextBeatAt += beat;
        }
        voice.dropTimer = setTimeout(scheduleLofi, 150);
      };
      scheduleLofi();
      out.gain.setTargetAtTime(V * BASE_GAIN.lofi, ctx.currentTime, 0.5);
    } else if (kind === 'ambient') {
      // ambient: slow, warm pad that glides between gentle voicings
      const bus = add(ctx.createGain());
      bus.gain.value = 1;
      bus.connect(out);
      const lp = add(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 850;
      lp.Q.value = 0.5;
      const padGain = add(ctx.createGain());
      padGain.gain.value = 0.0001;
      lp.connect(padGain);
      padGain.connect(bus);

      const voices = [
        [130.81, 110.0, 87.31, 98.0], // C3 / A2 / F2 / G2
        [196.0, 164.81, 130.81, 146.83], // G3 / E3 / C3 / D3
        [329.63, 261.63, 220.0, 246.94], // E4 / C4 / A3 / B3
        [293.66, 246.94, 196.0, 220.0], // D4 / B3 / G3 / A3
      ];
      const oscs = voices.map((seq, index) => {
        const osc = addOsc(ctx.createOscillator());
        osc.type = index % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = seq[0];
        osc.detune.value = index % 2 === 0 ? -5 : 5;
        const g = add(ctx.createGain());
        g.gain.value = index === 0 ? 0.42 : 0.26;
        osc.connect(g);
        g.connect(lp);
        osc.start();
        return osc;
      });

      // filter slowly opens and closes for a breathing pad
      const filtLfo = addOsc(ctx.createOscillator());
      filtLfo.frequency.value = 0.045;
      const filtLfoGain = add(ctx.createGain());
      filtLfoGain.gain.value = 320;
      filtLfo.connect(filtLfoGain);
      filtLfoGain.connect(lp.frequency);
      filtLfo.start();

      const swell = addOsc(ctx.createOscillator());
      swell.frequency.value = 0.03;
      const swellGain = add(ctx.createGain());
      swellGain.gain.value = 0.07;
      swell.connect(swellGain);
      swellGain.connect(padGain.gain);
      swell.start();

      padGain.gain.setTargetAtTime(0.5, ctx.currentTime, 2.2);

      let chordIndex = 0;
      const advance = () => {
        if (voice.disposed || this.voice !== voice) return;
        chordIndex = (chordIndex + 1) % 4;
        const t = ctx.currentTime;
        oscs.forEach((osc, i) => {
          osc.frequency.setTargetAtTime(voices[i][chordIndex], t, 1.8);
        });
        voice.dropTimer = setTimeout(advance, 11000);
      };
      voice.dropTimer = setTimeout(advance, 9000);
      out.gain.setTargetAtTime(V * BASE_GAIN.ambient, ctx.currentTime, 0.8);
    } else {
      // cafe: warm murmur + soft hiss
      const source = this._makeSource(ctx, voice, sourceType, useWorklet);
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
      const lfo = addOsc(ctx.createOscillator());
      lfo.frequency.value = 0.07;
      const lfoGain = add(ctx.createGain());
      lfoGain.gain.value = V * 0.3;
      lfo.connect(lfoGain);
      lfoGain.connect(out.gain);
      lfo.start();
      out.gain.setTargetAtTime(V * BASE_GAIN.cafe, ctx.currentTime, 0.5);
    }

    return voice;
  }

  _disposeVoice(voice, fade = 0.05) {
    if (!voice || voice.disposed) return;
    voice.disposed = true;
    if (voice.dropTimer) clearTimeout(voice.dropTimer);
    for (const id of voice.timers) clearTimeout(id);
    const finish = () => {
      for (const node of voice.stoppables) {
        try {
          node.stop();
        } catch (error) {
          /* already stopped */
        }
      }
      for (const node of [...voice.nodes, voice.out]) {
        try {
          node.disconnect();
        } catch (error) {
          /* ignore */
        }
        try {
          if (node && node.port && typeof node.port.close === 'function') node.port.close();
        } catch (error) {
          /* ignore */
        }
      }
    };
    if (!this.ctx || fade <= 0.001) {
      finish();
      return;
    }
    try {
      voice.out.gain.cancelScheduledValues(this.ctx.currentTime);
      voice.out.gain.setTargetAtTime(0.0001, this.ctx.currentTime, Math.max(0.01, fade));
    } catch (error) {
      /* ignore */
    }
    setTimeout(finish, 160 + fade * 2000);
  }

  async play(kind) {
    if (!noiseById(kind)) return false;
    if (this._previewTimer) {
      clearTimeout(this._previewTimer);
      this._previewTimer = null;
    }
    this.previewing = null;
    const ctx = this._ensureContext();
    const token = ++this._token;
    this._disposeVoice(this.voice, 0.04);
    this.voice = null;
    this.current = null;

    const canWorklet = await this._ensureWorklet(ctx);
    if (token !== this._token) return false;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch (error) {
        /* resume needs a gesture on some browsers; the voice still connects */
      }
    }
    if (token !== this._token) return false;

    let voice = null;
    if (canWorklet) {
      try {
        voice = this._buildVoice(ctx, kind, true);
        this.mode = 'worklet';
      } catch (error) {
        voice = null;
      }
    }
    if (!voice) {
      voice = this._buildVoice(ctx, kind, false);
      this.mode = 'buffer';
    }
    this.voice = voice;
    this.current = kind;
    try {
      document.documentElement.dataset.noiseEngine = this.mode;
      document.documentElement.dataset.noiseKind = kind;
    } catch (error) {
      /* ignore */
    }
    return true;
  }

  /** v1.6.0 — 10-second preview for locked sounds (stops itself automatically). */
  async preview(kind, seconds = 10) {
    if (!noiseById(kind)) return false;
    const ok = await this.play(kind);
    if (!ok) return false;
    if (this._previewTimer) clearTimeout(this._previewTimer);
    this.previewing = kind;
    this._previewTimer = setTimeout(() => {
      this._previewTimer = null;
      if (this.current === kind) this.stop();
    }, Math.max(1, Number(seconds) || 10) * 1000);
    return true;
  }

  stop() {
    this._token += 1;
    if (this._previewTimer) {
      clearTimeout(this._previewTimer);
      this._previewTimer = null;
    }
    this.previewing = null;
    this._disposeVoice(this.voice, 0.05);
    this.voice = null;
    this.current = null;
    try {
      delete document.documentElement.dataset.noiseKind;
    } catch (error) {
      /* ignore */
    }
  }

  toggle(kind) {
    if (this.current === kind) {
      this.stop();
      return Promise.resolve(null);
    }
    return this.play(kind).then((ok) => (ok ? this.current : null));
  }

  setVolume(value) {
    const v = Math.min(1, Math.max(0, Number(value)));
    if (!Number.isFinite(v)) return;
    this.volume = v;
    if (this.voice && this.ctx && !this.voice.disposed) {
      const base = BASE_GAIN[this.current] || 0.85;
      this.voice.out.gain.setTargetAtTime(Math.max(0.0001, v * base), this.ctx.currentTime, 0.12);
    }
  }
}
