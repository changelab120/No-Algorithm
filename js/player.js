// No Algorithm — focused YouTube player (privacy-enhanced youtube-nocookie embed via IFrame API)

const YT_SCRIPT_URL = 'https://www.youtube.com/iframe_api';
let apiPromise = null;

export function loadYouTubeApi() {
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (apiPromise) return apiPromise;

  apiPromise = new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (error) {
        apiPromise = null;
        reject(error);
      } else if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT);
      } else {
        apiPromise = null;
        reject(new Error('yt-api-unavailable'));
      }
    };

    const timeoutId = setTimeout(() => finish(new Error('yt-api-timeout')), 15000);

    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function onReadyBridge() {
      if (typeof previousReady === 'function') {
        try {
          previousReady();
        } catch (error) {
          /* ignore a foreign handler's error */
        }
      }
      finish();
    };

    let tag = document.querySelector(`script[src="${YT_SCRIPT_URL}"]`);
    if (!tag) {
      tag = document.createElement('script');
      tag.src = YT_SCRIPT_URL;
      tag.async = true;
      tag.setAttribute('data-nd-yt-api', 'true');
      document.head.appendChild(tag);
    }
    tag.addEventListener('error', () => {
      // Allow a later retry to inject a fresh script tag.
      if (tag && tag.parentNode) tag.parentNode.removeChild(tag);
      finish(new Error('yt-script-load-failed'));
    });
  });

  return apiPromise;
}

const STATE_NAMES = {
  [-1]: 'unstarted',
  0: 'ended',
  1: 'playing',
  2: 'paused',
  3: 'buffering',
  5: 'cued',
};

export class FocusPlayer {
  constructor({ mountEl, onReady, onStateChange, onError, onTime, onRateChange, onAutoplayBlocked } = {}) {
    this.mountEl = mountEl;
    this.onReady = onReady || (() => {});
    this.onStateChange = onStateChange || (() => {});
    this.onError = onError || (() => {});
    this.onTime = onTime || (() => {});
    this.onRateChange = onRateChange || (() => {});
    this.onAutoplayBlocked = onAutoplayBlocked || (() => {});

    this.player = null;
    this.videoId = null;
    this.playlistId = null;
    this.options = {};
    this.ready = false;
    this.state = 'unstarted';
    this.lastError = null;
    this.autoplayBlocked = false;
    this.userPaused = false;
    this.rate = 1;
    this._ticker = null;
    this._loadId = 0;
    this._pendingSeek = null;
  }

  async load(videoId, options = {}) {
    return this._load({ videoId }, options);
  }

  /** Play a whole playlist (e.g. a channel's uploads playlist UU…) without any API key. */
  async loadPlaylist(playlistId, options = {}) {
    return this._load({ playlistId: String(playlistId || '') }, options);
  }

  async _load(target, options = {}) {
    this.destroy();
    const playlistId = target.playlistId || null;
    this.videoId = target.videoId || null;
    this.playlistId = playlistId;
    this.ready = false;
    this.state = 'unstarted';
    this.lastError = null;
    this.autoplayBlocked = false;
    this.userPaused = false;
    this.options = {
      playlist: Boolean(playlistId),
      startTime: playlistId ? 0 : Math.max(0, Math.floor(Number(options.startTime) || 0)),
      autoplay: options.autoplay !== false,
      rate: Number(options.rate) || 1,
      nativeControls: Boolean(options.nativeControls),
    };
    this.rate = this.options.rate;
    this._pendingSeek = this.options.startTime > 1 ? this.options.startTime : null;
    const loadId = ++this._loadId;

    let YT;
    try {
      YT = await loadYouTubeApi();
    } catch (error) {
      if (loadId === this._loadId) throw error;
      return;
    }
    if (loadId !== this._loadId || !this.mountEl) return;

    this.mountEl.innerHTML = '';
    const hostEl = document.createElement('div');
    hostEl.id = `nd-yt-host-${Date.now()}`;
    this.mountEl.appendChild(hostEl);

    const playerVars = {
      rel: 0,
      modestbranding: 1,
      playsinline: 1,
      iv_load_policy: 3,
      cc_load_policy: 0,
      controls: this.options.nativeControls ? 1 : 0,
      fs: this.options.nativeControls ? 1 : 0,
      disablekb: this.options.nativeControls ? 0 : 1,
      autoplay: this.options.autoplay ? 1 : 0,
      enablejsapi: 1,
      start: this.options.startTime,
    };
    if (playlistId) {
      playerVars.listType = 'playlist';
      playerVars.list = playlistId;
    }
    // `origin` must be a real web origin; file:// previews report "null" and
    // would make YouTube ignore every API message instead of loading the player.
    const origin = window.location.origin;
    if (origin && origin !== 'null') playerVars.origin = origin;

    const playerOptions = {
      host: 'https://www.youtube-nocookie.com',
      playerVars,
      events: {
        onReady: (event) => this._handleReady(event, loadId),
        onStateChange: (event) => this._handleStateChange(event, loadId),
        onError: (event) => this._handleError(event, loadId),
        onAutoplayBlocked: (event) => this._handleAutoplayBlocked(event, loadId),
        onPlaybackRateChange: (event) => {
          if (loadId !== this._loadId) return;
          this.rate = Number(event.data) || 1;
          this.onRateChange(this.rate);
        },
      },
    };
    if (!playlistId) playerOptions.videoId = target.videoId;

    try {
      this.player = new YT.Player(hostEl, playerOptions);
    } catch (error) {
      this.player = null;
      throw new Error('player-init-failed');
    }

    // Harden the generated iframe against keyboard focus / accidental popups.
    setTimeout(() => this._hardenIframe(), 350);
  }

  _hardenIframe() {
    if (!this.mountEl) return;
    const iframe = this.mountEl.querySelector('iframe');
    if (!iframe) return;
    iframe.setAttribute('tabindex', '-1');
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    iframe.setAttribute(
      'allow',
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture'
    );
  }

  _handleReady(event, loadId) {
    if (loadId !== this._loadId) return;
    this.ready = true;
    this._hardenIframe();
    const player = this.player;
    if (!player) return;

    if (this.options.rate !== 1) {
      try {
        player.setPlaybackRate(this.options.rate);
      } catch (error) {
        /* rate is best-effort */
      }
    }

    // Seeking a cued (never started) YouTube player makes it start playing,
    // so only nudge the position when this load is meant to autoplay. When
    // autoplay is off (e.g. the lock was toggled while paused) re-cue the
    // video at the saved spot instead, which keeps it paused.
    if (this.options.autoplay) {
      if (this._pendingSeek != null) {
        try {
          player.seekTo(this._pendingSeek, true);
        } catch (error) {
          /* ignore */
        }
      }
    } else if (this.options.startTime > 0 && typeof player.cueVideoById === 'function') {
      try {
        player.cueVideoById({ videoId: this.videoId, startSeconds: this.options.startTime });
      } catch (error) {
        /* ignore */
      }
    }

    let duration = 0;
    let rate = this.options.rate;
    try {
      duration = Number(player.getDuration()) || 0;
    } catch (error) {
      duration = 0;
    }
    try {
      rate = Number(player.getPlaybackRate()) || this.options.rate;
    } catch (error) {
      rate = this.options.rate;
    }
    this.rate = rate;
    this.onReady({ duration, rate });
  }

  _handleStateChange(event, loadId) {
    if (loadId !== this._loadId) return;
    const code = Number(event.data);
    const state = STATE_NAMES[code] || 'unstarted';
    this.state = state;
    if (state === 'playing') this.autoplayBlocked = false;

    if (state === 'playing') {
      this._startTicker();
      this._hardenIframe();
    } else if (state === 'ended' || state === 'paused' || state === 'cued') {
      this._stopTicker();
      if (state === 'ended') this._pendingSeek = null;
    }
    // Notify the app of the new state first so it can flag ad playback before
    // the time/duration snapshot is emitted (an ad reports its own 0:15 clock).
    this.onStateChange(state);
    if (state === 'ended' || state === 'paused' || state === 'cued') {
      this._emitTime();
    }
  }

  _handleError(event, loadId) {
    if (loadId !== this._loadId) return;
    const code = Number(event.data);
    this.lastError = code;
    this._stopTicker();
    this.onError(code);
  }

  _handleAutoplayBlocked(event, loadId) {
    if (loadId !== this._loadId) return;
    // The browser refused autoplay / scripted playVideo() (typical on mobile).
    // Only a tap that reaches the YouTube iframe itself can start playback now.
    this.autoplayBlocked = true;
    this.onAutoplayBlocked();
  }

  _startTicker() {
    if (this._ticker) return;
    this._ticker = setInterval(() => this._emitTime(), 250);
  }

  _stopTicker() {
    if (this._ticker) {
      clearInterval(this._ticker);
      this._ticker = null;
    }
  }

  _emitTime() {
    if (!this.player || !this.ready) return;
    let current = 0;
    let duration = 0;
    try {
      current = Number(this.player.getCurrentTime()) || 0;
      duration = Number(this.player.getDuration()) || 0;
    } catch (error) {
      return;
    }
    this.onTime(current, duration);
  }

  _call(method, ...args) {
    if (!this.player || !this.ready) return undefined;
    try {
      if (typeof this.player[method] === 'function') {
        return this.player[method](...args);
      }
    } catch (error) {
      /* player not ready yet */
    }
    return undefined;
  }

  play() {
    this.userPaused = false;
    this._call('playVideo');
  }

  pause() {
    this.userPaused = true;
    this._call('pauseVideo');
  }

  isActive() {
    return this.state === 'playing' || this.state === 'buffering';
  }

  togglePlay() {
    if (!this.ready) return false;
    if (this.isActive()) this.pause();
    else this.play();
    return true;
  }

  seekTo(seconds, allowSeekAhead = true) {
    let target = Math.max(0, Number(seconds) || 0);
    const duration = this.getDuration();
    if (duration > 0 && target > duration - 0.5) {
      target = Math.max(0, duration - 0.5);
    }
    this._call('seekTo', target, allowSeekAhead);
    setTimeout(() => this._emitTime(), 250);
    return target;
  }

  seekBy(delta) {
    const duration = this.getDuration();
    const current = this.getCurrentTime();
    let target = current + delta;
    target = Math.max(0, target);
    if (duration > 0) target = Math.min(target, Math.max(0, duration - 0.5));
    this._call('seekTo', target, true);
    setTimeout(() => this._emitTime(), 250);
    return target;
  }

  setRate(rate) {
    const value = Number(rate) || 1;
    this.rate = value;
    this._call('setPlaybackRate', value);
    setTimeout(() => {
      const actual = this.getPlaybackRate();
      this.onRateChange(actual);
    }, 250);
  }

  getPlaybackRate() {
    const value = this._call('getPlaybackRate');
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : this.rate;
  }

  getCurrentTime() {
    const value = Number(this._call('getCurrentTime'));
    return Number.isFinite(value) ? value : 0;
  }

  getDuration() {
    const value = Number(this._call('getDuration'));
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  isReady() {
    return Boolean(this.ready && this.player);
  }

  isPlaying() {
    return this.state === 'playing';
  }

  getState() {
    return this.state;
  }

  /** Current video's data from the IFrame API (playlist mode changes video by itself). */
  getVideoData() {
    try {
      const data = this.player && typeof this.player.getVideoData === 'function' ? this.player.getVideoData() : null;
      return data && typeof data === 'object' ? data : null;
    } catch (error) {
      return null;
    }
  }

  getPlaylist() {
    try {
      const list = this.player && typeof this.player.getPlaylist === 'function' ? this.player.getPlaylist() : null;
      return Array.isArray(list) ? list : [];
    } catch (error) {
      return [];
    }
  }

  getPlaylistIndex() {
    try {
      const idx = this.player && typeof this.player.getPlaylistIndex === 'function' ? this.player.getPlaylistIndex() : -1;
      const num = Number(idx);
      return Number.isFinite(num) ? num : -1;
    } catch (error) {
      return -1;
    }
  }

  nextVideo() {
    this._call('nextVideo');
  }

  previousVideo() {
    this._call('previousVideo');
  }

  playVideoAt(index) {
    this._call('playVideoAt', index);
  }

  destroy() {
    this._loadId++;
    this._stopTicker();
    this.ready = false;
    this.userPaused = false;
    this.autoplayBlocked = false;
    this.state = 'unstarted';
    this._pendingSeek = null;
    if (this.player) {
      try {
        this.player.destroy();
      } catch (error) {
        /* ignore */
      }
      this.player = null;
    }
    if (this.mountEl) this.mountEl.innerHTML = '';
    this.videoId = null;
    this.playlistId = null;
  }
}
