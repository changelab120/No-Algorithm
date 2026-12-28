// No Algorithm — Pomodoro / Stopwatch focus timer

import { clamp } from './util.js';

export class FocusTimer {
  constructor({ getConfig, onUpdate, onComplete } = {}) {
    this.getConfig = getConfig || (() => ({ focusMin: 25, breakMin: 5 }));
    this.onUpdate = onUpdate || (() => {});
    this.onComplete = onComplete || (() => {});

    this.mode = 'pomodoro'; // 'pomodoro' | 'stopwatch'
    this.phase = 'focus'; // pomodoro: 'focus' | 'break'
    this.status = 'idle'; // 'idle' | 'running' | 'paused'
    this.remainingMs = this._focusMs();
    this.totalMs = this.remainingMs; // current phase length (may include +5m/+10m extras)
    this.endAt = 0;
    this.elapsedMs = 0; // stopwatch accumulated time while paused
    this.startedAt = 0; // stopwatch start timestamp
    this._interval = null;

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this._tick();
    });
  }

  _focusMs() {
    const { focusMin } = this.getConfig();
    return Math.max(1, Math.round(Number(focusMin) || 25)) * 60000;
  }

  _breakMs() {
    const { breakMin } = this.getConfig();
    return Math.max(1, Math.round(Number(breakMin) || 5)) * 60000;
  }

  _phaseMs() {
    return this.phase === 'break' ? this._breakMs() : this._focusMs();
  }

  /** Call after settings changed. Keeps a running timer untouched. */
  configure() {
    if (this.mode === 'pomodoro' && this.status === 'idle') {
      this.remainingMs = this._phaseMs();
      this.totalMs = this.remainingMs;
    }
    this._emit();
  }

  setMode(mode) {
    if (mode !== 'pomodoro' && mode !== 'stopwatch') return;
    if (mode === this.mode) return;
    this._stopInterval();
    this.mode = mode;
    this.phase = 'focus';
    this.status = 'idle';
    this.remainingMs = this._focusMs();
    this.totalMs = this.remainingMs;
    this.endAt = 0;
    this.elapsedMs = 0;
    this.startedAt = 0;
    this._emit();
  }

  start() {
    if (this.status === 'running') return;
    const now = Date.now();
    if (this.mode === 'stopwatch') {
      this.startedAt = now - this.elapsedMs;
    } else {
      if (this.remainingMs <= 0) {
        this.remainingMs = this._phaseMs();
        this.totalMs = this.remainingMs;
      }
      this.endAt = now + this.remainingMs;
    }
    this.status = 'running';
    this._startInterval();
    this._emit();
  }

  pause() {
    if (this.status !== 'running') return;
    const now = Date.now();
    if (this.mode === 'stopwatch') {
      this.elapsedMs = Math.max(0, now - this.startedAt);
    } else {
      this.remainingMs = Math.max(0, this.endAt - now);
    }
    this._stopInterval();
    this.status = 'paused';
    this._emit();
  }

  reset() {
    this._stopInterval();
    this.status = 'idle';
    this.phase = 'focus';
    this.remainingMs = this._focusMs();
    this.totalMs = this.remainingMs;
    this.endAt = 0;
    this.elapsedMs = 0;
    this.startedAt = 0;
    this._emit();
  }

  /** Skip the current break and get ready for the next focus block. */
  skip() {
    if (this.mode !== 'pomodoro') return;
    this._stopInterval();
    this.phase = 'focus';
    this.status = 'idle';
    this.remainingMs = this._focusMs();
    this.totalMs = this.remainingMs;
    this.endAt = 0;
    this._emit();
  }

  /**
   * Stretch (or trim) the current pomodoro phase by whole minutes, on the fly.
   * Works while idle, paused or running — the dial's total grows with it.
   */
  extend(minutes) {
    if (this.mode !== 'pomodoro') return false;
    const deltaMin = Math.round(Number(minutes) || 0);
    if (!deltaMin) return false;
    const delta = deltaMin * 60000;
    const now = Date.now();

    if (this.status === 'running') {
      const left = Math.max(0, this.endAt - now) + delta;
      if (left <= 0) return false;
      this.endAt = now + left;
      this.remainingMs = left;
      this.totalMs = Math.max(left, this.totalMs + delta);
    } else {
      const base = Math.max(0, this.remainingMs);
      const next = base + delta;
      if (next < 60000) return false; // never leave less than a minute on the dial
      this.remainingMs = next;
      this.totalMs = Math.max(next, Math.max(this.totalMs || 0, base) + delta);
    }
    this._emit();
    return true;
  }

  _startInterval() {
    if (this._interval) return;
    this._interval = setInterval(() => this._tick(), 200);
  }

  _stopInterval() {
    if (this._interval) {
      clearInterval(this._interval);
      this._interval = null;
    }
  }

  _tick() {
    if (this.status !== 'running') return;
    const now = Date.now();

    if (this.mode === 'pomodoro' && now >= this.endAt) {
      if (this.phase === 'focus') {
        const config = this.getConfig();
        // v1.5.6 — pass the actual focused seconds (this.totalMs is the real
        // running length, including extensions/trims, excluding pauses) so the
        // reward can be 1P per full 10 minutes instead of a flat completion bonus.
        const sessionSec = Math.max(0, Math.round(this.totalMs / 1000));
        const sessionMin = Math.max(1, Math.round(sessionSec / 60));
        // Focus finished: automatically start the break.
        this.phase = 'break';
        this.remainingMs = this._breakMs();
        this.totalMs = this.remainingMs;
        this.endAt = now + this.remainingMs;
        this.status = 'running';
        this._emit();
        this.onComplete({
          type: 'focus',
          focusMin: config.focusMin,
          breakMin: config.breakMin,
          sessionMin,
          sessionSec,
        });
      } else {
        // Break finished: ready for the next focus, paused on the start line.
        this._stopInterval();
        this.phase = 'focus';
        this.status = 'idle';
        this.remainingMs = this._focusMs();
        this.totalMs = this.remainingMs;
        this.endAt = 0;
        this._emit();
        this.onComplete({ type: 'break' });
      }
      return;
    }

    this._emit();
  }

  getSnapshot() {
    const now = Date.now();
    const config = this.getConfig();
    let timeMs = 0;
    let totalMs = 0;
    let progress = 0;

    if (this.mode === 'stopwatch') {
      timeMs = this.status === 'running' ? Math.max(0, now - this.startedAt) : this.elapsedMs;
      totalMs = 0;
      progress = (timeMs % 60000) / 60000;
    } else {
      totalMs = this.totalMs > 0 ? this.totalMs : this._phaseMs();
      if (this.status === 'running') timeMs = Math.max(0, this.endAt - now);
      else if (this.status === 'paused') timeMs = Math.max(0, this.remainingMs);
      else timeMs = totalMs;
      progress = totalMs > 0 ? clamp(1 - timeMs / totalMs, 0, 1) : 0;
    }

    return {
      mode: this.mode,
      phase: this.phase,
      status: this.status,
      timeMs,
      totalMs,
      progress: clamp(progress, 0, 1),
      focusMin: config.focusMin,
      breakMin: config.breakMin,
    };
  }

  _emit() {
    this.onUpdate(this.getSnapshot());
  }
}
