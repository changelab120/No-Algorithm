// No Distraction — Pomodoro / Stopwatch focus timer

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

  /** Call after settings changed. Keeps a running timer untouched. */
  configure() {
    if (this.mode === 'pomodoro' && this.status === 'idle') {
      this.remainingMs = this.phase === 'break' ? this._breakMs() : this._focusMs();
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
      if (this.status === 'idle' || this.remainingMs <= 0) {
        this.remainingMs = this.phase === 'break' ? this._breakMs() : this._focusMs();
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
    this.endAt = 0;
    this._emit();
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
        // Focus finished: automatically start the break.
        this.phase = 'break';
        this.remainingMs = this._breakMs();
        this.endAt = now + this.remainingMs;
        this.status = 'running';
        this._emit();
        this.onComplete({ type: 'focus', focusMin: config.focusMin, breakMin: config.breakMin });
      } else {
        // Break finished: ready for the next focus, paused on the start line.
        this._stopInterval();
        this.phase = 'focus';
        this.status = 'idle';
        this.remainingMs = this._focusMs();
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
      totalMs = this.phase === 'break' ? this._breakMs() : this._focusMs();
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
