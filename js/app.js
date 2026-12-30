// No Algorithm — main application controller

import {
  $,
  $$,
  esc,
  clamp,
  formatTime,
  formatStopwatch,
  formatRelativeDate,
  formatDateCompact,
  parseTimeInput,
  uid,
  debounce,
  isEditableTarget,
} from './util.js';
import {
  extractVideoInfo,
  parseShareTarget,
  isValidVideoId,
  thumbnailUrl,
  parseTimeParam,
} from './parser.js';
import {
  APP_VERSION,
  STATUS_LABEL,
  FONT_SCALES,
  loadState,
  saveState,
  createDefaultState,
  buildExport,
  parseImport,
  applyImport,
  countStats,
  normalizeTags,
} from './storage.js';
import { FocusPlayer } from './player.js';
import { FocusTimer } from './timer.js';
import {
  searchYouTube,
  SearchError,
  clearSearchCache,
  fetchPlaylist,
  hasSearchAccess,
  normalizeProxyUrl,
  searchBackends,
} from './search.js';
import { NOISES, noiseById, NoiseEngine } from './noise.js';
import {
  POINT_RULES,
  BADGES,
  TITLES,
  addPoints,
  addSavedTime,
  markActivity,
  evaluateRewards,
  weekStats,
  unlockedNoises,
  nextNoise,
  titleName,
  formatSavedTime,
  localDateKey,
  pointRulesHTML,
  pomodoroPoints,
} from './rewards.js';
import {
  parseChannelReference,
  parseBulkChannelInput,
  resolveChannel,
  fetchChannelFeed,
  fetchChannelUploadsPage,
  uploadsPlaylistId,
  fetchPlaylistInvidious,
} from './feed.js';
import { CelebrationFX } from './confetti.js';
import { CERT_FORMATS, buildCertificate, certificateHeadline } from './certificate.js';
import {
  buildVideoMarkdown,
  buildArchiveMarkdown,
  heatmapData,
  archiveTotals,
  formatStamp,
} from './archive.js';
import { initI18n, tr, onLanguageChange, getLanguage } from './i18n.js';
import { initHall } from './hall.js';
import { initNavManager } from './nav.js';
import { pickExitQuote } from './exit-quotes.js';

// ---------------------------------------------------------------------------
// App state
// ---------------------------------------------------------------------------
let data = loadState();
let activeTab = 'watch';
let currentVideoId = null;
// v1.5.3: while a channel's uploads playlist (UU…) is playing, this holds
// { playlistId, channelId, title, count, index, errorStreak }; otherwise null.
let playlistState = null;

let player = null;
let timer = null;

let playerReady = false;
let playerLoading = false;
let playerHasError = false;
let playerEnded = false;
let hasStartedPlayback = false;
let adMode = false; // YouTube pre-roll / mid-roll ad is playing (state reports paused/cued)
let adTempUnlock = false; // user tapped “unlock for ad skip” while the focus lock is on
let hall = null;
let nav = null;
let exitDialogOpen = false;
let playerState = 'unstarted';
let playerLoadTimeout = null;
let playRate = 1;
let currentStartTime = 0;
let currentDuration = 0;
let isSeeking = false;
let lastPositionSavedAt = 0;
let lockChipTimer = null;
let audioCtx = null;
let noiseEngine = null;
let watchCredit = { lastAt: 0, seconds: 0 };
let sessionWatchSec = 0; // seconds of the current video actually watched (not an ad)
let endedRewarded = false;
let feedBusy = false;
let playlistBusy = false;

let celebration = null;
let celebrationOpen = false;
let noisePreview = null; // v1.6.0 — { id, until } while a locked sound is previewing
let noisePreviewTimer = null;
let certState = { videoId: null, format: 'story', canvas: null, dataUrl: '', blob: null, filename: '' };
let arFilter = { query: '', tag: null };
const arSelected = new Set();

let editingVideoId = null;
let sheetStatus = 'learning';
let addStatus = 'todo';
let editingNoteId = null;
let folderEditingId = null;
let libFilter = { status: 'all', folder: 'all', tag: null, query: '' };

let searchState = { loading: false, error: null, result: null, query: '', stale: false };
let searchAbort = null;

let importPreview = null;
let confirmResolver = null;
let installPrompt = null;
let swRegistration = null;
let swUpdateRequested = false;
let updateToastShown = false;
let saveErrorShown = false;

const metaRequests = new Map();
const els = {};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const icon = (name, cls = '') =>
  `<svg class="ic ${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;

const getVideo = (id) => data.videos.find((video) => video.id === id) || null;
const currentVideo = () => (currentVideoId ? getVideo(currentVideoId) : null);

function persistNow() {
  const result = saveState(data);
  if (!result.ok) notifySaveError();
  return result.ok;
}

const persistSoon = debounce(() => persistNow(), 350);

function notifySaveError() {
  if (saveErrorShown) return;
  saveErrorShown = true;
  toast('저장 공간이 부족하거나 브라우저가 저장을 막고 있어요. 설정에서 JSON 백업을 받아 두세요.', {
    type: 'error',
    duration: 6000,
  });
}

function formatRate(rate) {
  const num = Number(rate) || 1;
  const text = Number.isInteger(num) ? num.toFixed(1) : String(num);
  return `${text}×`;
}

function createVideoRecord(id, overrides = {}) {
  const now = Date.now();
  return {
    id,
    title: '',
    author: '',
    thumbnail: thumbnailUrl(id),
    status: 'learning',
    folder: null,
    tags: [],
    notes: [],
    addedAt: now,
    updatedAt: now,
    lastWatchedAt: 0,
    lastPosition: 0,
    duration: 0,
    embedBlocked: false,
    metaLoaded: false,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Toasts & dialogs
// ---------------------------------------------------------------------------
function toast(message, { type = 'info', duration = 3200, actionLabel = null, onAction = null } = {}) {
  if (!els.toasts) return () => {};
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const iconName =
    type === 'success' ? 'check-circle' : type === 'error' || type === 'warn' ? 'alert' : 'info';
  el.innerHTML = `<span class="toast-icon">${icon(iconName)}</span><span class="toast-msg">${esc(message)}</span>`;

  let closed = false;
  let timeoutId = null;
  const dismiss = () => {
    if (closed) return;
    closed = true;
    if (timeoutId) clearTimeout(timeoutId);
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 220);
  };

  if (actionLabel && typeof onAction === 'function') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-action';
    button.textContent = actionLabel;
    button.addEventListener('click', () => {
      dismiss();
      try {
        onAction();
      } catch (error) {
        /* ignore */
      }
    });
    el.appendChild(button);
  }

  els.toasts.appendChild(el);
  while (els.toasts.children.length > 3) {
    els.toasts.firstElementChild.remove();
  }
  if (duration > 0) timeoutId = setTimeout(dismiss, duration);
  return dismiss;
}

function resolveConfirm(value) {
  if (!confirmResolver) return;
  const resolver = confirmResolver;
  confirmResolver = null;
  resolver(Boolean(value));
}

function confirmDialog({ title, message, confirmLabel = '확인', cancelLabel = '취소', danger = false }) {
  return new Promise((resolve) => {
    if (els.dlgConfirm.open) els.dlgConfirm.close();
    confirmResolver = resolve;
    els.confirmTitle.textContent = title || '확인';
    els.confirmMessage.textContent = message || '';
    els.confirmOk.textContent = confirmLabel;
    els.confirmCancel.textContent = cancelLabel;
    els.confirmOk.className = `btn btn-grow ${danger ? 'btn-danger' : 'btn-primary'}`;
    els.dlgConfirm.showModal();
  });
}

function wireDialogs() {
  $$('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      if (!inside) dialog.close();
    });
    dialog.querySelectorAll('[data-close-dialog]').forEach((button) => {
      button.addEventListener('click', () => dialog.close());
    });
  });

  els.confirmOk.addEventListener('click', () => {
    resolveConfirm(true);
    els.dlgConfirm.close();
  });
  els.confirmCancel.addEventListener('click', () => {
    resolveConfirm(false);
    els.dlgConfirm.close();
  });
  els.dlgConfirm.addEventListener('close', () => {
    if (!els.dlgConfirm.open) resolveConfirm(false);
  });
  els.dlgImport.addEventListener('close', () => {
    importPreview = null;
  });
}

// ---------------------------------------------------------------------------
// Theme & font size (v1.6.0 — 보통 / 크게 / 아주 크게)
// ---------------------------------------------------------------------------
const FONT_SCALE_LABEL = { normal: '보통', large: '크게', xlarge: '아주 크게' };

function applyFontScale(scale, { persist = true } = {}) {
  const next = FONT_SCALES.includes(scale) ? scale : 'normal';
  document.documentElement.dataset.fontScale = next;
  if (els.fontScaleSeg) updateSegActive(els.fontScaleSeg, 'fontScale', next);
  if (persist) {
    data.settings.fontScale = next;
    persistNow();
  }
}

const THEME_ORDER = ['sketch', 'light', 'dark'];
const THEME_META = { dark: '#0d0d0f', light: '#ffffff', sketch: '#ffffff' };
const THEME_LABEL = { dark: '다크', light: '라이트', sketch: '스케치' };
const THEME_ICON = { dark: '#i-moon', light: '#i-sun', sketch: '#i-sun' };

function applyTheme(theme, { persist = true } = {}) {
  const t = THEME_ORDER.includes(theme) ? theme : 'light';
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_META[t]);
  const next = THEME_ORDER[(THEME_ORDER.indexOf(t) + 1) % THEME_ORDER.length];
  if (els.themeToggleUse) {
    // Icon shows what pressing the button switches to.
    const iconForNext = next === 'light' ? '#i-sun' : next === 'sketch' ? '#i-edit' : '#i-moon';
    els.themeToggleUse.setAttribute('href', iconForNext);
  }
  if (els.themeToggle) {
    els.themeToggle.setAttribute('aria-label', tr('{0} 모드로 전환', [tr(THEME_LABEL[next])]));
    els.themeToggle.setAttribute(
      'title',
      tr('{0} 모드로 전환 ({1} 사용 중)', [tr(THEME_LABEL[next]), tr(THEME_LABEL[t])])
    );
  }
  if (els.themeSeg) updateSegActive(els.themeSeg, 'themeChoice', t);
  if (persist) {
    data.settings.theme = t;
    data.settings.themeChosen = true;
    persistNow();
  }
}

// ---------------------------------------------------------------------------
// Tabs & navigation
// ---------------------------------------------------------------------------
function switchTab(tab, { fromNav = false, replace = false } = {}) {
  const target = ['watch', 'feed', 'library', 'archive', 'search', 'settings'].includes(tab) ? tab : 'watch';
  if (!fromNav && nav) {
    if (replace) nav.replaceTab(target);
    else nav.pushTab(target);
  }
  activeTab = target;

  els.views.forEach((view) => {
    const active = view.dataset.view === target;
    view.hidden = !active;
    view.classList.toggle('active', active);
  });
  els.tabBtns.forEach((button) => {
    const active = button.dataset.tab === target;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });

  if (target === 'library') renderLibrary();
  else if (target === 'archive') renderArchive();
  else if (target === 'feed') {
    renderFeed();
    autosizeFeedInput();
  } else if (target === 'search') renderSearchView();
  else if (target === 'settings') {
    renderSettings();
    updateNotifyUI();
  } else if (target === 'watch' && !currentVideoId) {
    renderRecent();
  }
  window.scrollTo(0, 0);
}

function cleanLaunchUrl() {
  try {
    // Keep the navigation state object intact while stripping launch query params.
    history.replaceState(history.state, '', location.pathname);
  } catch (error) {
    /* ignore */
  }
}

function handleLaunchParameters() {
  const params = new URLSearchParams(location.search);
  const share = parseShareTarget(location.search);

  if (share) {
    cleanLaunchUrl();
    if (share.videoId) {
      openVideo(share.videoId, { startTime: share.startTime, silent: true });
      toast('공유한 영상을 열었어요.', { type: 'success', duration: 2400 });
    } else {
      els.urlInput.value = share.sharedText.slice(0, 500);
      const isPlaylist = /youtube\.com\/playlist\?|list=/.test(share.sharedText);
      showUrlError(
        isPlaylist
          ? '재생목록 링크는 지원하지 않아요. 영상 하나의 링크를 공유해 주세요.'
          : '공유된 내용에서 유튜브 영상 링크를 찾지 못했어요. 링크를 확인해 주세요.'
      );
      toast(
        isPlaylist
          ? '재생목록은 아직 지원하지 않아요. 영상 하나만 공유해 주세요.'
          : '공유된 내용에서 유튜브 영상 링크를 찾지 못했어요.',
        { type: 'warn', duration: 3200 }
      );
    }
    return;
  }

  const v = params.get('v');
  if (v && isValidVideoId(v)) {
    const t = params.get('t');
    cleanLaunchUrl();
    openVideo(v, { startTime: t ? parseTimeParam(t) : null });
    return;
  }

  const tab = params.get('tab');
  if (tab && ['watch', 'feed', 'library', 'archive', 'search', 'settings'].includes(tab)) {
    cleanLaunchUrl();
    switchTab(tab, { replace: true });
  }
}

// ---------------------------------------------------------------------------
// Watch home
// ---------------------------------------------------------------------------
function showUrlError(message) {
  els.urlError.textContent = message;
  els.urlError.hidden = false;
  els.urlInput.setAttribute('aria-invalid', 'true');
  els.urlError.classList.remove('shake');
  // retrigger the shake animation
  void els.urlError.offsetWidth;
  els.urlError.classList.add('shake');
}

function hideUrlError() {
  els.urlError.hidden = true;
  els.urlInput.removeAttribute('aria-invalid');
}

function submitUrlInput() {
  const text = els.urlInput.value.trim();
  if (!text) {
    showUrlError('유튜브 링크를 붙여넣어 주세요.');
    els.urlInput.focus();
    return;
  }
  const info = extractVideoInfo(text);
  if (!info) {
    if (/playlist\?|list=/.test(text)) {
      showUrlError('재생목록 링크는 지원하지 않아요. 영상 하나의 링크를 붙여넣어 주세요.');
    } else {
      showUrlError('유튜브 영상 링크를 찾지 못했어요. watch, youtu.be, shorts, live 링크를 확인해 주세요.');
    }
    els.urlInput.focus();
    return;
  }
  hideUrlError();
  els.urlInput.value = '';
  openVideo(info.videoId, { startTime: info.startTime });
}

async function pasteFromClipboard() {
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      throw new Error('clipboard-unavailable');
    }
    const text = await navigator.clipboard.readText();
    if (!text || !text.trim()) {
      toast('클립보드가 비어 있어요.', { duration: 2200 });
      return;
    }
    els.urlInput.value = text.trim().slice(0, 1000);
    hideUrlError();
    const info = extractVideoInfo(text);
    if (info) {
      els.urlInput.value = '';
      openVideo(info.videoId, { startTime: info.startTime });
    } else {
      showUrlError('클립보드에서 유튜브 영상 링크를 찾지 못했어요.');
    }
  } catch (error) {
    toast('클립보드에서 읽을 수 없어요. 입력창을 길게 눌러 붙여넣어 주세요.', {
      type: 'warn',
      duration: 3200,
    });
    els.urlInput.focus();
  }
}

function renderRecent() {
  const list = data.videos
    .filter((video) => (video.lastWatchedAt || 0) > 0)
    .sort((a, b) => (b.lastWatchedAt || 0) - (a.lastWatchedAt || 0))
    .slice(0, 5);

  els.recentSection.hidden = list.length === 0;
  els.recentList.innerHTML = list
    .map((video) => {
      const title = video.title || `YouTube 영상 ${video.id}`;
      const parts = [];
      if (STATUS_LABEL[video.status]) parts.push(`<span>${esc(STATUS_LABEL[video.status])}</span>`);
      if (video.lastPosition > 5) parts.push(`<span>${esc(`${formatTime(video.lastPosition)}에서 멈춤`)}</span>`);
      else parts.push(`<span>${esc(formatRelativeDate(video.lastWatchedAt))}</span>`);
      return `<button type="button" class="recent-item" data-video-id="${esc(video.id)}">
        <span class="recent-thumb">
          <img src="${esc(video.thumbnail || thumbnailUrl(video.id))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">
        </span>
        <span class="recent-info">
          <span class="recent-title">${esc(title)}</span>
          <span class="recent-sub">${parts.join(' · ')}</span>
        </span>
        <span class="recent-play" aria-hidden="true">${icon('play')}</span>
      </button>`;
    })
    .join('');
}

// ---------------------------------------------------------------------------
// Metadata (YouTube oEmbed — no API key required)
// ---------------------------------------------------------------------------
async function fetchOEmbed(videoId) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`oembed-${response.status}`);
    const info = await response.json();
    return {
      title: String(info.title || '').slice(0, 300),
      author: String(info.author_name || '').slice(0, 120),
      thumbnail: String(info.thumbnail_url || thumbnailUrl(videoId, 'hqdefault')).slice(0, 500),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

function ensureMeta(videoId) {
  if (metaRequests.has(videoId)) return metaRequests.get(videoId);
  const request = fetchOEmbed(videoId)
    .then((meta) => {
      const video = getVideo(videoId);
      if (!video) return null;
      if (meta.title) video.title = meta.title;
      if (meta.author) video.author = meta.author;
      if (meta.thumbnail) video.thumbnail = meta.thumbnail;
      video.metaLoaded = true;
      video.updatedAt = Date.now();
      persistSoon();
      if (currentVideoId === videoId) renderPlayerMeta();
      renderRecent();
      if (activeTab === 'library') renderLibrary();
      return meta;
    })
    .catch(() => {
      const video = getVideo(videoId);
      if (video) {
        video.metaLoaded = true;
        if (!video.title) video.title = `YouTube 영상 ${videoId}`;
        video.updatedAt = Date.now();
        persistSoon();
        if (currentVideoId === videoId) renderPlayerMeta();
      }
      return null;
    })
    .finally(() => {
      metaRequests.delete(videoId);
    });
  metaRequests.set(videoId, request);
  return request;
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------
function initPlayer() {
  player = new FocusPlayer({
    mountEl: els.ytPlayer,
    onReady: handlePlayerReady,
    onStateChange: handlePlayerState,
    onError: handlePlayerError,
    onTime: handlePlayerTime,
    onRateChange: handleRateChange,
    onAutoplayBlocked: handleAutoplayBlocked,
  });
}

function clearPlayerLoadTimeout() {
  if (playerLoadTimeout) {
    clearTimeout(playerLoadTimeout);
    playerLoadTimeout = null;
  }
}

function updateSeekFill(percent) {
  els.seekSlider.style.setProperty('--fill', `${clamp(percent, 0, 100)}%`);
}

function setPlayToggleIcon(playing) {
  if (els.playToggleUse) els.playToggleUse.setAttribute('href', playing ? '#i-pause' : '#i-play');
  if (els.playToggle) els.playToggle.setAttribute('aria-label', playing ? '일시정지' : '재생');
}

function updateNoteTimeLabel(seconds) {
  const text = formatTime(seconds);
  if (els.noteTimeLabel.textContent !== text) els.noteTimeLabel.textContent = text;
}

function showLockChip(text, duration = 1800) {
  if (!els.playerLockChip) return;
  els.playerLockChipText.textContent = text;
  els.playerLockChip.hidden = false;
  if (lockChipTimer) clearTimeout(lockChipTimer);
  if (duration > 0) {
    lockChipTimer = setTimeout(() => {
      els.playerLockChip.hidden = true;
    }, duration);
  }
}

function updatePlayerOverlay() {
  const active = playerState === 'playing' || playerState === 'buffering';
  setPlayToggleIcon(active);

  // During a YouTube ad the IFrame API reports PAUSED (2) (or CUED) rather than
  // PLAYING, so our own overlays must stay out of the way: no spinner, no big
  // play button, and no scrim/guards — taps go straight to the ad so its
  // "Skip ad" button works.
  const adOpen = adMode && !playerHasError && !playerEnded;
  els.playerFrame.classList.toggle('ad-open', adOpen);

  const showSpinner = !playerHasError && !adOpen && (playerLoading || playerState === 'buffering');
  els.playerBuffering.hidden = !showSpinner;

  const waitingState =
    playerState === 'paused' || playerState === 'unstarted' || playerState === 'cued';
  const showBigPlay =
    playerReady && !playerHasError && !playerEnded && !active && waitingState && !adOpen;
  els.playerBigplay.hidden = !showBigPlay;

  // With the lock on and playback not running, the centre of the player must
  // stay tappable so the gesture reaches YouTube's own play button directly
  // (mobile browsers refuse scripted playVideo() without that in-frame tap).
  const locked = Boolean(data.settings.lockPlayer) && !playerHasError && !playerEnded;
  const tempUnlocked = locked && adTempUnlock;
  const tapToPlay =
    locked && !tempUnlocked && playerReady && !active && waitingState && !adOpen;
  els.playerFrame.classList.toggle('tap-to-play', tapToPlay);
  // Focus-lock overlays are CSS only — never touch the iframe/player here.
  // `lock-on` adds the bottom-right Skip-ad cutout to the scrim and guards;
  // `temp-unlocked` lets every tap reach the player until the lock is re-armed.
  els.playerFrame.classList.toggle('lock-on', locked);
  els.playerFrame.classList.toggle('temp-unlocked', tempUnlocked);
  if (els.playerGuardTop) els.playerGuardTop.hidden = !tapToPlay;
  if (els.playerGuardBottom) els.playerGuardBottom.hidden = !tapToPlay;
  if (els.playerAdUnlock) {
    const showAdUnlock = locked && playerReady;
    els.playerAdUnlock.hidden = !showAdUnlock;
    els.playerAdUnlock.setAttribute('aria-pressed', tempUnlocked ? 'true' : 'false');
    if (els.playerAdUnlockText) {
      const label = tempUnlocked ? '잠금 다시 켜기' : '잠시 화면 열기 (광고 건너뛰기)';
      if (els.playerAdUnlockText.dataset.label !== label) {
        els.playerAdUnlockText.dataset.label = label;
        els.playerAdUnlockText.textContent = label;
      }
    }
  }
  if (els.playerScrim) {
    els.playerScrim.setAttribute(
      'aria-label',
      adOpen
        ? '광고 재생 중 — 광고 화면을 직접 누를 수 있어요'
        : tapToPlay
        ? '플레이어 영역 — 가운데를 누르면 재생'
        : '플레이어 영역 — 누르면 재생 또는 일시정지'
    );
  }

  els.playerEnded.hidden = !playerEnded || playerHasError;
  // The poster sits *behind* the iframe (z-index 0) and is dropped as soon as
  // the player is ready — it can never cover the video or an ad again.
  els.playerPoster.hidden = playerHasError || hasStartedPlayback || playerReady;
}

function openVideo(videoId, { startTime = null, autoplay = true, silent = false } = {}) {
  if (!isValidVideoId(videoId)) {
    toast('올바른 유튜브 영상이 아니에요.', { type: 'error' });
    return;
  }
  playlistState = null;
  saveCurrentPosition();

  let video = getVideo(videoId);
  const now = Date.now();
  if (!video) {
    video = createVideoRecord(videoId, { status: 'learning', lastWatchedAt: now });
    data.videos.unshift(video);
  } else {
    video.lastWatchedAt = now;
    video.updatedAt = now;
  }
  data.lastVideoId = videoId;
  persistNow();

  currentVideoId = videoId;
  switchTab('watch');
  if (nav) nav.pushPlayer();
  els.watchHome.hidden = true;
  els.watchPlayer.hidden = false;
  window.scrollTo(0, 0);

  renderPlayerMeta();
  renderNotes();
  renderTimer(timer.getSnapshot());

  // Resume banner (saved position)
  const resumeAt = Math.floor(video.lastPosition || 0);
  const canResume =
    startTime == null &&
    data.settings.rememberPosition &&
    resumeAt >= 5 &&
    (!video.duration || resumeAt < video.duration - 8);
  if (canResume) {
    els.resumeBanner.hidden = false;
    els.resumeBanner.dataset.time = String(resumeAt);
    els.resumeText.textContent = `지난번 ${formatTime(resumeAt)}에서 멈췄어요. 이어서 볼까요?`;
  } else {
    els.resumeBanner.hidden = true;
    els.resumeBanner.dataset.time = '';
  }

  if (!video.metaLoaded || !video.title) ensureMeta(videoId);

  startPlayer(video, { startTime: startTime || 0, autoplay });
  if (!silent && startTime) {
    toast(`${formatTime(startTime)}부터 재생을 시작해요.`, { duration: 2200 });
  }
  renderRecent();
}

function startPlayer(video, { startTime = 0, autoplay = true } = {}) {
  if (!video || !player) return;
  clearPlayerLoadTimeout();

  playerReady = false;
  playerLoading = true;
  playerHasError = false;
  playerEnded = false;
  hasStartedPlayback = false;
  adMode = false;
  adTempUnlock = false;
  endedRewarded = false;
  watchCredit = { lastAt: 0, seconds: 0 };
  sessionWatchSec = 0;
  playerState = 'unstarted';
  playRate = Number(data.settings.defaultRate) || 1;
  currentStartTime = Math.max(0, Math.floor(startTime || 0));
  currentDuration = 0;

  els.playerFrame.classList.remove('has-error');
  els.playerFrame.classList.toggle('unlocked', !data.settings.lockPlayer);
  els.playerFrame.classList.toggle('lock-on', Boolean(data.settings.lockPlayer));
  els.playerFrame.classList.remove('temp-unlocked');
  els.playerError.hidden = true;
  els.playerEnded.hidden = true;
  els.playerPoster.hidden = false;
  els.playerPoster.src = video.thumbnail || thumbnailUrl(video.id);
  els.playerBuffering.hidden = false;
  els.playerBigplay.hidden = true;
  els.timeCurrent.textContent = '0:00';
  els.timeTotal.textContent = video.duration > 0 ? formatTime(video.duration) : '0:00';
  els.seekSlider.value = '0';
  updateSeekFill(0);
  updateNoteTimeLabel(0);
  setPlayToggleIcon(false);
  updateRateUI(playRate);
  showLockChip(
    data.settings.lockPlayer ? '집중 잠금 — 유튜브 앱으로 나가지 않아요' : '직접 조작 모드 — 유튜브로 이동할 수 있어요',
    data.settings.lockPlayer ? 2600 : 2400
  );

  playerLoadTimeout = setTimeout(() => {
    if (currentVideoId === video.id && !playerReady && !playerHasError) {
      showPlayerError('timeout');
    }
  }, 14000);

  player
    .load(video.id, {
      startTime: currentStartTime,
      autoplay,
      rate: playRate,
      nativeControls: !data.settings.lockPlayer,
    })
    .catch((error) => {
      if (currentVideoId !== video.id) return;
      const code = error?.message;
      if (code === 'yt-script-load-failed' || code === 'yt-api-timeout' || code === 'yt-api-unavailable') {
        showPlayerError('network');
      } else {
        showPlayerError('api');
      }
    });
}

function resetPlaylistMeta() {
  if (els.videoTitle) els.videoTitle.textContent = tr('전체 연속 재생을 준비하는 중…');
  if (els.videoAuthor) {
    els.videoAuthor.hidden = true;
    els.videoAuthor.textContent = '';
  }
  if (els.videoChips) {
    els.videoChips.innerHTML = `<span class="chip chip-playlist">${icon('list', 'ic-xs')}재생목록 …/…</span>`;
  }
  if (els.notesList) els.notesList.innerHTML = '';
  updateNotesBadge(0);
  if (els.notesEmpty) els.notesEmpty.hidden = false;
  if (els.resumeBanner) els.resumeBanner.hidden = true;
  renderEndedDoneState();
}

/** Start the channel's uploads playlist (UU…) in the focus player — no API key needed. */
function openChannelPlaylist(channel) {
  const playlistId = uploadsPlaylistId(channel?.channelId);
  if (!playlistId) {
    toast('채널 ID가 올바르지 않아 전체 재생목록을 만들 수 없어요.', { type: 'error', duration: 2600 });
    return;
  }
  saveCurrentPosition(true);
  playlistState = {
    playlistId,
    channelId: channel.channelId,
    title: channel.title || channel.handle || channel.channelId,
    count: 0,
    index: 0,
    errorStreak: 0,
  };
  currentVideoId = null;
  switchTab('watch');
  if (nav) nav.pushPlayer();
  els.watchHome.hidden = true;
  els.watchPlayer.hidden = false;
  window.scrollTo(0, 0);
  resetPlaylistMeta();
  renderNotes();
  startPlaylistPlayer();
}

function startPlaylistPlayer({ autoplay = true } = {}) {
  if (!playlistState || !player) return;
  clearPlayerLoadTimeout();

  playerReady = false;
  playerLoading = true;
  playerHasError = false;
  playerEnded = false;
  hasStartedPlayback = false;
  adMode = false;
  adTempUnlock = false;
  endedRewarded = false;
  watchCredit = { lastAt: 0, seconds: 0 };
  sessionWatchSec = 0;
  playerState = 'unstarted';
  playRate = Number(data.settings.defaultRate) || 1;
  currentStartTime = 0;
  currentDuration = 0;

  els.playerFrame.classList.remove('has-error');
  els.playerFrame.classList.toggle('unlocked', !data.settings.lockPlayer);
  els.playerFrame.classList.toggle('lock-on', Boolean(data.settings.lockPlayer));
  els.playerFrame.classList.remove('temp-unlocked');
  els.playerError.hidden = true;
  els.playerEnded.hidden = true;
  els.playerPoster.hidden = true;
  els.playerPoster.removeAttribute('src');
  els.playerBuffering.hidden = false;
  els.playerBigplay.hidden = true;
  els.timeCurrent.textContent = '0:00';
  els.timeTotal.textContent = '0:00';
  els.seekSlider.value = '0';
  updateSeekFill(0);
  updateNoteTimeLabel(0);
  setPlayToggleIcon(false);
  updateRateUI(playRate);
  showLockChip(
    data.settings.lockPlayer ? '집중 잠금 — 유튜브 앱으로 나가지 않아요' : '직접 조작 모드 — 유튜브로 이동할 수 있어요',
    data.settings.lockPlayer ? 2600 : 2400
  );

  playerLoadTimeout = setTimeout(() => {
    if (playlistState && !playerReady && !playerHasError) showPlayerError('timeout');
  }, 14000);

  player
    .loadPlaylist(playlistState.playlistId, {
      autoplay,
      rate: playRate,
      nativeControls: !data.settings.lockPlayer,
    })
    .catch((error) => {
      if (!playlistState) return;
      const code = error?.message;
      if (code === 'yt-script-load-failed' || code === 'yt-api-timeout' || code === 'yt-api-unavailable') {
        showPlayerError('network');
      } else {
        showPlayerError('api');
      }
    });
}

/**
 * Keep the app in sync with whichever upload the playlist player moved on to.
 * Returns true when it switched to a different video.
 */
function syncPlaylistVideo() {
  if (!playlistState || !player) return false;
  const list = typeof player.getPlaylist === 'function' ? player.getPlaylist() : [];
  if (list && list.length) playlistState.count = list.length;
  if (typeof player.getPlaylistIndex === 'function') {
    const idx = player.getPlaylistIndex();
    if (idx >= 0) playlistState.index = idx;
  }
  const info = typeof player.getVideoData === 'function' ? player.getVideoData() : null;
  const id = info && isValidVideoId(String(info.video_id || '')) ? String(info.video_id) : null;
  if (!id) {
    renderPlayerMeta();
    return false;
  }
  if (id === currentVideoId) {
    renderPlayerMeta();
    return false;
  }
  currentVideoId = id;
  const channel = (data.feed.channels || []).find((c) => c.channelId === playlistState.channelId);
  const known = (channel?.videos || []).find((v) => v.id === id);
  const title = String(info.title || known?.title || '').slice(0, 300);
  const author = String(info.author || known?.author || channel?.title || '').slice(0, 120);
  upsertLibraryItem(
    { id, title: title || `YouTube 영상 ${id}`, author, thumbnail: thumbnailUrl(id) },
    { status: 'learning', tags: [channel?.title || '전체 연속 재생'] }
  );
  persistSoon();
  renderLibrary();
  renderSettingsStats();
  renderPlayerMeta();
  renderNotes();
  if (player && Math.abs((Number(player.getPlaybackRate?.()) || 1) - playRate) > 0.001) {
    player.setRate(playRate);
  }
  const total = playlistState.count > 0 ? playlistState.count : 0;
  const label = tr('재생목록 {0}/{1}', [playlistState.index + 1, total > 0 ? total : '…']);
  showLockChip(title ? `${label} · ${title}` : label, 2400);
  return true;
}

function handlePlayerReady({ duration, rate }) {
  clearPlayerLoadTimeout();
  if (!currentVideoId && !playlistState) return;
  playerReady = true;
  playerLoading = false;
  playerHasError = false;
  if (playlistState) syncPlaylistVideo();

  // onReady can land while an ad is already on screen; trust the duration only
  // when it is not an ad-owned paused state.
  const trustDuration = !(player && player.state === 'paused' && !player.userPaused && !player.autoplayBlocked);
  const video = currentVideo();
  if (video) {
    if (duration > 0 && trustDuration) video.duration = Math.round(duration);
    if (video.embedBlocked) video.embedBlocked = false;
    video.updatedAt = Date.now();
    persistSoon();
  }
  if (duration > 0 && trustDuration) {
    currentDuration = duration;
    els.timeTotal.textContent = formatTime(duration);
  }

  if (currentStartTime > 0 && player && player.options?.autoplay) {
    // Only resume when this load actually asked for autoplay — toggling the
    // lock while paused must not start playback on its own (seeking a cued
    // YouTube player would also start it).
    player.seekTo(currentStartTime, true);
    if (!player.isActive()) player.play();
  }

  const targetRate = Number(data.settings.defaultRate) || 1;
  if (player && Math.abs((Number(rate) || 1) - targetRate) > 0.001) {
    player.setRate(targetRate);
  }
  updateRateUI(player ? player.getPlaybackRate() : targetRate);
  updatePlayerOverlay();
  if (activeTab === 'library') renderLibrary();
}

function handlePlayerState(state) {
  playerState = state;
  watchCredit.lastAt = 0;
  let playlistSwitched = false;
  if (playlistState) {
    if (state === 'playing') playlistState.errorStreak = 0;
    if (state === 'playing' || state === 'cued' || state === 'paused' || state === 'buffering') {
      playlistSwitched = syncPlaylistVideo();
    }
  }

  if (state === 'playing') {
    adMode = false;
    playerEnded = false;
    hasStartedPlayback = true;
    els.playerEnded.hidden = true;
    if (data.settings.lockPlayer && !playlistSwitched) {
      showLockChip('집중 잠금 — 유튜브 앱으로 나가지 않아요', 1600);
    }
  } else if (state === 'paused') {
    // YouTube reports an ad as -1 → 5 (cued) → 2 (paused) and ignores
    // playVideo()/pauseVideo() while it runs. Without a pause request from us
    // (or a blocked autoplay) a PAUSED state means an ad is on screen.
    const userPaused = Boolean(player && player.userPaused);
    const autoplayBlocked = Boolean(player && player.autoplayBlocked);
    adMode = playerReady && !playerEnded && !userPaused && !autoplayBlocked;
  } else if (state === 'ended' || state === 'cued' || state === 'unstarted') {
    adMode = false;
  }
  if (state === 'ended') {
    playerEnded = true;
    const video = currentVideo();
    if (video) {
      video.lastPosition = 0;
      video.updatedAt = Date.now();
      persistNow();
    }
    renderEndedDoneState();
    // Only count a completion when the real video (never an ad) was actually
    // watched for a meaningful stretch before the ENDED event.
    if (!endedRewarded && isVideoCompletionEligible()) {
      endedRewarded = true;
      onVideoCompleted();
    }
  }
  if (state === 'paused' && !adMode) {
    saveCurrentPosition();
  }
  updatePlayerOverlay();
}

function handleAutoplayBlocked() {
  if (!currentVideoId) return;
  adMode = false;
  updatePlayerOverlay();
  if (data.settings.lockPlayer) {
    showLockChip('플레이어 가운데를 탭하면 재생돼요', 2600);
  }
}

function handlePlayerTap() {
  if (!playerReady || playerHasError) {
    if (!playerHasError) showLockChip('플레이어를 준비하고 있어요…', 1200);
    return;
  }
  if (!player.togglePlay()) return;
  if (player.userPaused) adMode = false;
  if (player.autoplayBlocked) {
    showLockChip('플레이어 가운데를 탭하면 재생돼요', 2600);
    return;
  }
  showLockChip(
    data.settings.lockPlayer
      ? '집중 잠금 — 유튜브 앱으로 나가지 않아요'
      : '직접 조작 모드 — 유튜브로 이동할 수 있어요',
    1500
  );
}

function handlePlayerError(code) {
  clearPlayerLoadTimeout();
  // In a playlist, an embed-blocked / removed upload shouldn't stop the whole
  // channel: skip to the next one (up to 8 in a row before showing the error).
  if (playlistState && !playerHasError) {
    const hasMore = playlistState.count > 0 && playlistState.index + 1 < playlistState.count;
    if (hasMore && playlistState.errorStreak < 8) {
      playlistState.errorStreak += 1;
      const nextIndex = playlistState.index + 1;
      showLockChip(tr('재생할 수 없는 영상이에요. 다음 영상으로 넘어갑니다…'), 2200);
      if (typeof player?.nextVideo === 'function') player.nextVideo();
      else if (typeof player?.playVideoAt === 'function') player.playVideoAt(nextIndex);
      return;
    }
  }
  playerHasError = true;
  playerLoading = false;

  const video = currentVideo();
  if (video && (code === 101 || code === 150)) {
    video.embedBlocked = true;
    video.updatedAt = Date.now();
    persistNow();
  }
  showPlayerError(code);
}

const PLAYER_ERROR_COPY = {
  101: {
    title: '이 영상은 임베드가 금지되어 있어요',
    desc: '제작자가 외부 사이트에서 재생(퍼가기)을 막아 둔 영상이에요. 앱 안에서는 재생할 수 없어요. 임베드가 허용된 다른 영상으로 시청해 주세요.',
  },
  150: {
    title: '이 영상은 임베드가 금지되어 있어요',
    desc: '제작자가 외부 사이트에서 재생(퍼가기)을 막아 둔 영상이에요. 앱 안에서는 재생할 수 없어요. 임베드가 허용된 다른 영상으로 시청해 주세요.',
  },
  100: {
    title: '영상을 찾을 수 없어요',
    desc: '삭제되었거나 비공개로 바뀐 영상이에요. 링크를 다시 확인해 주세요.',
  },
  2: {
    title: '링크를 재생할 수 없어요',
    desc: '영상 주소가 올바르지 않아요. 링크를 다시 확인해 주세요.',
  },
  5: {
    title: '재생 중 문제가 생겼어요',
    desc: '이 기기에서 HTML5 플레이어로 재생할 수 없는 영상이에요. 다시 시도하거나 다른 영상을 열어 주세요.',
  },
  timeout: {
    title: '플레이어를 불러오는 데 시간이 오래 걸려요',
    desc: '네트워크 연결을 확인한 뒤 다시 시도해 주세요.',
  },
  network: {
    title: '유튜브 플레이어를 불러오지 못했어요',
    desc: '인터넷에 연결되어 있는지 확인한 뒤 다시 시도해 주세요. 보관함과 메모는 오프라인에서도 볼 수 있어요.',
  },
  api: {
    title: '유튜브 플레이어를 시작하지 못했어요',
    desc: '잠시 후 다시 시도해 주세요. 문제가 계속되면 페이지를 새로고침해 주세요.',
  },
};

function showPlayerError(codeOrKind) {
  const code = Number(codeOrKind);
  const copy = PLAYER_ERROR_COPY[code] || PLAYER_ERROR_COPY[codeOrKind] || PLAYER_ERROR_COPY.api;
  playerHasError = true;
  playerLoading = false;

  els.playerErrorTitle.textContent = copy.title;
  els.playerErrorDesc.textContent = copy.desc;
  els.playerError.hidden = false;
  els.playerFrame.classList.add('has-error');
  els.playerBuffering.hidden = true;
  els.playerBigplay.hidden = true;
  els.playerEnded.hidden = true;
  setPlayToggleIcon(false);

  const noRetry = codeOrKind === 101 || codeOrKind === 150 || codeOrKind === 100 || codeOrKind === '101' || codeOrKind === '150' || codeOrKind === '100';
  els.playerErrorRetry.hidden = noRetry;
  els.playerErrorRetry.textContent = '다시 시도';

  if (currentVideoId) renderPlayerMeta();
  renderRecent();
  if (activeTab === 'library') renderLibrary();
}

function handlePlayerTime(current, duration) {
  if (!currentVideoId || playerHasError) return;
  // A YouTube ad reports its own short clock/duration; never let it overwrite
  // the video's position or length. Before the real video has played (loading,
  // cued, or a pre-roll ad) the player's clock belongs to the ad/loader.
  if (adMode) return;
  if (!hasStartedPlayback && playerState !== 'playing') return;
  creditWatchTime();
  if (duration > 0) {
    currentDuration = duration;
    const video = currentVideo();
    if (video && Math.round(duration) !== (video.duration || 0)) {
      video.duration = Math.round(duration);
      persistSoon();
    }
  }
  if (!isSeeking) {
    const dur = duration > 0 ? duration : currentDuration;
    const value = dur > 0 ? clamp(Math.round((current / dur) * 1000), 0, 1000) : 0;
    els.seekSlider.value = String(value);
    updateSeekFill(value / 10);
    els.timeCurrent.textContent = formatTime(current);
    els.timeTotal.textContent = dur > 0 ? formatTime(dur) : '0:00';
    updateNoteTimeLabel(current);
  }
  const now = Date.now();
  if (now - lastPositionSavedAt > 4000) {
    lastPositionSavedAt = now;
    saveCurrentPosition();
  }
}

function handleRateChange(rate) {
  playRate = Number(rate) || 1;
  updateRateUI(playRate);
}

function updateRateUI(rate) {
  const value = Number(rate) || 1;
  els.speedBtn.textContent = formatRate(value);
  els.speedChips.forEach((chip) => {
    const chipRate = Number(chip.dataset.rate);
    chip.classList.toggle('active', Math.abs(chipRate - value) < 0.001);
  });
}

function saveCurrentPosition(force = false) {
  const video = currentVideo();
  if (!video || !player || !playerReady || playerHasError) return;
  if (adMode) return; // an ad's clock/duration is not the video's position
  try {
    const current = player.getCurrentTime();
    const duration = player.getDuration();
    if (!Number.isFinite(current) || current < 0) return;
    // If the user only peeked at the video and left before playback started,
    // keep the previous resume point instead of overwriting it with 0:00.
    if (!hasStartedPlayback && !playerEnded && current < 1 && (video.lastPosition || 0) > 0) return;
    video.lastPosition = playerEnded ? 0 : Math.max(0, Math.floor(current));
    if (duration > 0) video.duration = Math.round(duration);
    video.updatedAt = Date.now();
    if (force) persistNow();
    else persistSoon();
  } catch (error) {
    /* player was torn down mid-call */
  }
}

function backToHome({ fromNav = false } = {}) {
  if (!fromNav && nav) nav.removePlayer();
  saveCurrentPosition(true);
  clearPlayerLoadTimeout();
  if (player) player.destroy();
  currentVideoId = null;
  playlistState = null;
  playerReady = false;
  playerLoading = false;
  playerHasError = false;
  playerEnded = false;
  hasStartedPlayback = false;
  adMode = false;
  adTempUnlock = false;
  playerState = 'unstarted';
  els.watchPlayer.hidden = true;
  els.watchHome.hidden = false;
  renderRecent();
  window.scrollTo(0, 0);
}

function togglePlayback() {
  if (playerHasError) {
    toast('이 영상은 재생할 수 없어요. 다른 영상을 열어 주세요.', { duration: 2200 });
    return;
  }
  if (!playerReady) {
    toast('플레이어를 준비하고 있어요…', { duration: 1500 });
    return;
  }
  player.togglePlay();
}

function jumpToTime(seconds) {
  if (!playerReady || playerHasError || !player) {
    toast('플레이어가 준비된 뒤에 이동할 수 있어요.', { duration: 2000 });
    return;
  }
  const target = player.seekTo(seconds, true);
  if (!player.isActive()) player.play();
  els.playerFrame.scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast(`${formatTime(target)}로 이동했어요.`, { duration: 1600 });
}

function renderPlayerMeta() {
  const video = currentVideo();
  if (!video) return;
  const title = video.title || (video.metaLoaded ? `YouTube 영상 ${video.id}` : '영상 정보를 불러오는 중…');
  els.videoTitle.textContent = title;
  els.videoAuthor.hidden = !video.author;
  els.videoAuthor.textContent = video.author || '';

  const chips = [];
  chips.push(
    `<span class="chip chip-${esc(video.status)}">${esc(STATUS_LABEL[video.status] || video.status)}</span>`
  );
  if (video.folder) {
    chips.push(`<span class="chip chip-folder">${icon('folder', 'ic-xs')}${esc(video.folder)}</span>`);
  }
  (video.tags || []).forEach((tag) => {
    chips.push(`<span class="chip chip-tag">#${esc(tag)}</span>`);
  });
  if (video.notes?.length) {
    chips.push(`<span class="chip chip-note">${icon('note', 'ic-xs')}메모 ${video.notes.length}</span>`);
  }
  if (video.embedBlocked) {
    chips.push(`<span class="chip chip-danger">${icon('ban', 'ic-xs')}임베드 불가</span>`);
  }
  if (playlistState) {
    const total = playlistState.count > 0 ? playlistState.count : '…';
    chips.push(
      `<span class="chip chip-playlist">${icon('list', 'ic-xs')}재생목록 ${playlistState.index + 1}/${total}</span>`
    );
  }
  els.videoChips.innerHTML = chips.join('');
  renderEndedDoneState();
}

function renderEndedDoneState() {
  const video = currentVideo();
  const done = video?.status === 'done';
  els.endedDone.disabled = done;
  els.endedDone.textContent = done ? '완료됨 ✓' : '완료로 표시';
}

function setFullscreenUi() {
  const active = document.fullscreenElement === els.playerFrame || els.playerFrame.classList.contains('pseudo-fs');
  els.fsBtn.setAttribute('aria-label', active ? '전체 화면 종료' : '전체 화면');
}

function exitPseudoFs() {
  els.playerFrame.classList.remove('pseudo-fs');
  document.body.classList.remove('pseudo-fs-on');
  setFullscreenUi();
}

async function toggleFullscreen() {
  const frame = els.playerFrame;
  if (document.fullscreenElement === frame) {
    try {
      await document.exitFullscreen();
    } catch (error) {
      /* ignore */
    }
    return;
  }
  if (frame.classList.contains('pseudo-fs')) {
    exitPseudoFs();
    return;
  }
  try {
    if (typeof frame.requestFullscreen === 'function') {
      await frame.requestFullscreen();
      return;
    }
  } catch (error) {
    /* fall through to pseudo fullscreen */
  }
  frame.classList.add('pseudo-fs');
  document.body.classList.add('pseudo-fs-on');
  setFullscreenUi();
}

function applyPlaybackRate(rate) {
  const value = Number(rate) || 1;
  playRate = value;
  if (playerReady && player) player.setRate(value);
  updateRateUI(value);
  els.speedRow.hidden = true;
  els.speedBtn.setAttribute('aria-expanded', 'false');
}

function setLockPlayer(locked) {
  const value = Boolean(locked);
  const changed = data.settings.lockPlayer !== value;
  data.settings.lockPlayer = value;
  persistNow();
  if (els.lockToggle) els.lockToggle.checked = value;
  if (els.settingLock) els.settingLock.checked = value;
  els.playerFrame.classList.toggle('unlocked', !value);
  if (!value) adTempUnlock = false;
  // v1.5: toggling the focus lock NEVER reloads the player. Restarting the
  // iframe (player.load / startPlayer) made YouTube replay pre-roll ads (often
  // two in a row) and interrupted the video, so only the overlay CSS changes
  // here. The native YouTube controls (`controls` playerVar) are fixed at load
  // time and simply apply from the next video opened.
  if (changed && currentVideoId && playerReady && !playerHasError) {
    toast(
      value
        ? '집중 잠금을 켰어요. 영상은 그대로 이어져요. 오른쪽 아래 광고 스킵 영역은 열려 있어요.'
        : '집중 잠금을 껐어요. 영상은 다시 불러오지 않고 그대로 이어져요. 유튜브 기본 컨트롤은 다음 영상부터 표시돼요.',
      { type: value ? 'info' : 'warn', duration: 3200 }
    );
  }
  updatePlayerOverlay();
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------
function updateNotesBadge(count) {
  const n = Math.max(0, Number(count) || 0);
  if (els.notesCount) els.notesCount.textContent = String(n);
  if (els.ctrlMemoBadge) {
    els.ctrlMemoBadge.textContent = String(n);
    els.ctrlMemoBadge.hidden = n === 0;
  }
}

function renderNotes() {
  const video = currentVideo();
  const notes = video ? [...video.notes].sort((a, b) => a.time - b.time || a.createdAt - b.createdAt) : [];
  updateNotesBadge(notes.length);
  els.notesEmpty.hidden = notes.length > 0;
  els.notesList.innerHTML = notes
    .map(
      (note) => `<li class="note-item" data-note-id="${esc(note.id)}">
        <div class="note-head">
          <button type="button" class="note-time-btn" data-action="jump-note" data-note-id="${esc(note.id)}" aria-label="${formatTime(note.time)}로 이동">
            ${icon('play', 'ic-xs')}${formatTime(note.time)}
          </button>
          <div class="note-actions">
            <button type="button" class="icon-btn icon-btn-ghost" data-action="edit-note" data-note-id="${esc(note.id)}" aria-label="메모 수정">${icon('edit')}</button>
            <button type="button" class="icon-btn icon-btn-ghost" data-action="delete-note" data-note-id="${esc(note.id)}" aria-label="메모 삭제">${icon('trash')}</button>
          </div>
        </div>
        <p class="note-text">${esc(note.text)}</p>
      </li>`
    )
    .join('');
}

function addNote() {
  const video = currentVideo();
  if (!video) return;
  const text = els.noteInput.value.trim();
  if (!text) {
    els.noteInput.focus();
    toast('메모 내용을 입력해 주세요.', { duration: 2000 });
    return;
  }
  const now = Date.now();
  const time =
    playerReady && !playerHasError && player ? Math.max(0, Math.floor(player.getCurrentTime())) : 0;
  video.notes.push({
    id: uid('note'),
    time,
    text: text.slice(0, 2000),
    createdAt: now,
    updatedAt: now,
  });
  video.notes.sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);
  video.updatedAt = now;
  persistNow();
  const prevPoints = data.rewards.lifetimePoints || 0;
  data.rewards.notesAdded = (data.rewards.notesAdded || 0) + 1;
  addPoints(data.rewards, POINT_RULES.note);
  const noteBucket = data.rewards.daily[localDateKey()];
  if (noteBucket) noteBucket.notes = (noteBucket.notes || 0) + 1;
  const rewardResult = rewardChanged({ prevPoints, toastNew: false, persist: 'soon' });
  els.noteInput.value = '';
  renderNotes();
  renderPlayerMeta();
  toast(`${formatTime(time)}에 메모를 기록했어요. (+${POINT_RULES.note}점)`, { type: 'success', duration: 2200 });
  toastUnlocks(rewardResult, rewardResult.unlockedNoises);
}

function findCurrentNote(noteId) {
  const video = currentVideo();
  if (!video) return null;
  return video.notes.find((note) => note.id === noteId) || null;
}

function openNoteDialog(noteId) {
  const note = findCurrentNote(noteId);
  if (!note) return;
  editingNoteId = noteId;
  els.noteEditTime.value = formatTime(note.time);
  els.noteEditText.value = note.text;
  els.noteEditError.hidden = true;
  els.dlgNote.showModal();
  setTimeout(() => els.noteEditText.focus(), 40);
}

function saveNoteEdit() {
  const note = findCurrentNote(editingNoteId);
  const video = currentVideo();
  if (!note || !video) {
    els.dlgNote.close();
    return;
  }
  const seconds = parseTimeInput(els.noteEditTime.value);
  if (seconds == null) {
    els.noteEditError.textContent = '시간 형식이 올바르지 않아요. 예: 1:23 또는 83';
    els.noteEditError.hidden = false;
    els.noteEditTime.focus();
    return;
  }
  const text = els.noteEditText.value.trim();
  if (!text) {
    els.noteEditError.textContent = '메모 내용을 입력해 주세요.';
    els.noteEditError.hidden = false;
    els.noteEditText.focus();
    return;
  }
  note.time = seconds;
  note.text = text.slice(0, 2000);
  note.updatedAt = Date.now();
  video.updatedAt = Date.now();
  video.notes.sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);
  persistNow();
  els.dlgNote.close();
  renderNotes();
  toast('메모를 수정했어요.', { type: 'success', duration: 2000 });
}

function deleteNote(noteId) {
  const video = currentVideo();
  if (!video) return;
  const index = video.notes.findIndex((note) => note.id === noteId);
  if (index < 0) return;
  const snapshot = { ...video.notes[index] };
  const videoId = video.id;
  video.notes.splice(index, 1);
  video.updatedAt = Date.now();
  persistNow();
  renderNotes();
  renderPlayerMeta();
  toast('메모를 삭제했어요.', {
    duration: 6000,
    actionLabel: '되돌리기',
    onAction: () => {
      const target = getVideo(videoId);
      if (!target || target.notes.some((n) => n.id === snapshot.id)) return;
      target.notes.push(snapshot);
      target.notes.sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);
      target.updatedAt = Date.now();
      persistNow();
      if (currentVideoId === videoId) {
        renderNotes();
        renderPlayerMeta();
      }
      toast('메모 삭제를 되돌렸어요.', { type: 'success', duration: 2000 });
    },
  });
}

// ---------------------------------------------------------------------------
// Focus timer UI
// ---------------------------------------------------------------------------
function initTimer() {
  timer = new FocusTimer({
    getConfig: () => ({ focusMin: data.settings.focusMin, breakMin: data.settings.breakMin }),
    onUpdate: renderTimer,
    onComplete: handleTimerComplete,
  });
  renderTimer(timer.getSnapshot());
}

function updateTimerHint() {
  let text;
  const sound = data.settings.soundEnabled;
  const permission = 'Notification' in window ? Notification.permission : 'unsupported';
  if (permission === 'granted') {
    text = sound
      ? '집중이 끝나면 소리와 알림으로 알려 드려요.'
      : '집중이 끝나면 알림으로 알려 드려요.';
  } else if (permission === 'default') {
    text = sound
      ? '집중이 끝나면 소리와 진동으로 알려 드려요. 완료 알림은 설정에서 허용할 수 있어요.'
      : '집중이 끝나면 화면 안에서 알려 드려요. 완료 알림은 설정에서 허용할 수 있어요.';
  } else if (permission === 'denied') {
    text = '알림 권한이 꺼져 있어 화면 안에서만 알려 드려요.';
  } else {
    text = '집중이 끝나면 소리와 진동으로 알려 드려요.';
  }
  if (els.timerHint.textContent !== text) els.timerHint.textContent = text;
}

function renderTimer(snap) {
  if (!els.timerCard) return;
  updateSegActive(els.timerModeSeg, 'timerMode', snap.mode);
  const isStopwatch = snap.mode === 'stopwatch';
  const isBreak = snap.mode === 'pomodoro' && snap.phase === 'break';

  // Time-Timer dial: pomodoro eats the coloured (remaining) wedge away
  // clockwise as time runs; stopwatch grows its coloured wedge clockwise.
  const progress = clamp(snap.progress, 0, 1);
  const sweepDeg = progress * 360;
  els.timerDial.style.setProperty('--sweep-deg', `${sweepDeg.toFixed(2)}deg`);
  els.timerDial.dataset.progress = progress.toFixed(3);
  els.timerDial.dataset.sweepDeg = sweepDeg.toFixed(1);

  els.timerCard.classList.toggle('is-break', isBreak);
  els.timerCard.classList.toggle('is-running', snap.status === 'running');
  els.timerCard.classList.toggle('is-stopwatch', isStopwatch);

  const remainingPct = Math.round((1 - progress) * 100);
  const elapsedPct = Math.round(progress * 100);
  let liveLegend;
  let restLegend;
  let dialLabel;
  if (isStopwatch) {
    liveLegend = `경과 ${elapsedPct}%`;
    restLegend = '남은 1분 칸';
    dialLabel = `스톱워치 — 이번 분 ${elapsedPct}% 경과`;
  } else if (isBreak) {
    liveLegend = `휴식 잔여 ${remainingPct}%`;
    restLegend = `경과 ${elapsedPct}%`;
    dialLabel = `휴식 시간 — ${remainingPct}% 남음`;
  } else {
    liveLegend = `잔여 ${remainingPct}%`;
    restLegend = `경과 ${elapsedPct}%`;
    dialLabel = `집중 시간 — ${remainingPct}% 남음`;
  }
  if (els.timerLegendLive.textContent !== liveLegend) els.timerLegendLive.textContent = liveLegend;
  if (els.timerLegendRest.textContent !== restLegend) els.timerLegendRest.textContent = restLegend;
  if (els.timerDial.getAttribute('aria-label') !== dialLabel) {
    els.timerDial.setAttribute('aria-label', dialLabel);
  }

  let timeText;
  if (isStopwatch) {
    timeText = formatStopwatch(snap.timeMs);
  } else {
    timeText = formatTime(Math.ceil(snap.timeMs / 1000), { forceHours: snap.totalMs >= 3600000 });
  }
  if (els.timerTime.textContent !== timeText) els.timerTime.textContent = timeText;

  let phaseLabel;
  if (isStopwatch) {
    phaseLabel = snap.status === 'running' ? '기록 중' : snap.status === 'paused' ? '일시정지' : '스톱워치';
  } else if (snap.phase === 'break') {
    phaseLabel = snap.status === 'running' ? '휴식 중' : snap.status === 'paused' ? '휴식 일시정지' : '휴식 시간';
  } else {
    phaseLabel = snap.status === 'running' ? '집중 중' : snap.status === 'paused' ? '집중 일시정지' : '집중 시간';
  }
  if (els.timerPhase.textContent !== phaseLabel) els.timerPhase.textContent = phaseLabel;

  let startLabel;
  if (snap.status === 'running') startLabel = '일시정지';
  else if (snap.status === 'paused') startLabel = '계속하기';
  else if (isStopwatch) startLabel = '시작';
  else startLabel = snap.phase === 'break' ? '휴식 시작' : '집중 시작';
  if (els.timerStart.textContent !== startLabel) els.timerStart.textContent = startLabel;

  const idleAtStart =
    snap.status === 'idle' &&
    ((isStopwatch && snap.timeMs < 50) ||
      (!isStopwatch &&
        snap.phase === 'focus' &&
        Math.abs(snap.timeMs - Number(data.settings.focusMin) * 60000) < 50));
  els.timerReset.disabled = idleAtStart;
  els.timerSkip.hidden = !(snap.mode === 'pomodoro' && snap.phase === 'break');

  const showPresets = snap.mode === 'pomodoro' && snap.status === 'idle' && snap.phase === 'focus';
  els.timerPresets.hidden = !showPresets;
  els.timerPresetChips.forEach((chip) => {
    chip.classList.toggle('active', Number(chip.dataset.focus) === Number(data.settings.focusMin));
  });
  if (els.timerCustomInput && document.activeElement !== els.timerCustomInput) {
    const value = String(data.settings.focusMin);
    if (els.timerCustomInput.value !== value) els.timerCustomInput.value = value;
  }
  if (els.timerAdjust) els.timerAdjust.hidden = isStopwatch;
  if (els.timerMinus5) els.timerMinus5.disabled = isStopwatch || snap.timeMs <= 5 * 60000 + 500;
  if (els.timerPlus5) els.timerPlus5.disabled = isStopwatch;
  if (els.timerPlus10) els.timerPlus10.disabled = isStopwatch;
  if (els.timerAdjustHint) {
    const totalMin = Math.round((snap.totalMs || 0) / 60000);
    els.timerAdjustHint.textContent = isStopwatch
      ? ''
      : `현재 세션 ${totalMin}분 · 원하는 만큼 얹어 보세요`;
  }

  let chipText = '타이머';
  if (snap.status === 'running' || snap.status === 'paused') {
    if (isStopwatch) {
      chipText = formatStopwatch(snap.timeMs).slice(0, 5);
    } else {
      const timeStr = formatTime(Math.ceil(snap.timeMs / 1000));
      const sep = timeStr.lastIndexOf(':');
      const mm = timeStr.slice(0, sep);
      const ss = timeStr.slice(sep + 1);
      chipText = snap.phase === 'break' ? tr('휴식 {0}:{1}', [mm, ss]) : tr('집중 {0}:{1}', [mm, ss]);
    }
  }
  if (els.jumpTimerLabel.textContent !== chipText) els.jumpTimerLabel.textContent = chipText;
  els.jumpTimer.classList.toggle('is-active-timer', snap.status === 'running');

  // v1.5.5 — player-control mini buttons: live timer state + running highlight
  if (els.ctrlTimerBtn) {
    let miniState = '';
    if (snap.status === 'running' || snap.status === 'paused') {
      miniState = isStopwatch
        ? formatStopwatch(snap.timeMs).slice(0, 5)
        : formatTime(Math.ceil(snap.timeMs / 1000), { forceHours: snap.totalMs >= 3600000 });
    }
    if (els.ctrlTimerState && els.ctrlTimerState.textContent !== miniState) {
      els.ctrlTimerState.textContent = miniState;
    }
    els.ctrlTimerBtn.classList.toggle('is-active', snap.status === 'running');
    els.ctrlTimerBtn.classList.toggle('is-paused', snap.status === 'paused');
    els.ctrlTimerBtn.classList.toggle('is-break', isBreak);
  }

  updateTimerHint();
  updateDocumentTitle(snap);
}

function updateDocumentTitle(snap) {
  const base = tr('No Algorithm — 완전한 집중을 위한 유튜브 플레이어 & 공부 타이머');
  let title = base;
  if (snap.status === 'running' || snap.status === 'paused') {
    if (snap.mode === 'stopwatch') {
      title = `${formatStopwatch(snap.timeMs).slice(0, 5)} · No Algorithm`;
    } else {
      const phaseWord = snap.phase === 'break' ? tr('휴식') : tr('집중');
      title = tr('{0} {1} · No Algorithm', [phaseWord, formatTime(Math.ceil(snap.timeMs / 1000))]);
    }
  }
  if (document.title !== title) document.title = title;
}

function primeAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (error) {
    /* audio is optional */
  }
}

function playChime(kind) {
  if (!data.settings.soundEnabled) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    const notes = kind === 'focus' ? [659.25, 783.99, 987.77] : [783.99, 659.25];
    notes.forEach((frequency, index) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      const start = now + index * 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.5);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + 0.55);
    });
  } catch (error) {
    /* sound is optional */
  }
}

function vibrate(pattern) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch (error) {
    /* ignore */
  }
}

function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    new Notification(tr(title), {
      body: tr(body),
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'no-distraction-timer',
    });
  } catch (error) {
    /* some browsers only allow notifications from a service worker */
  }
}

function handleTimerComplete({ type, sessionMin, sessionSec }) {
  if (type === 'focus') {
    playChime('focus');
    vibrate([180, 90, 180]);
    // v1.5.6 — use the real focused seconds of this session (not rounded minutes)
    // and award 1점 per full 10 minutes. Under 10 min (e.g. a 30s or 1-min timer)
    // the session still completes and saves its time, but earns 0점.
    const fallbackSec = Math.max(1, Math.round(Number(sessionMin) || Number(data.settings.focusMin) || 25)) * 60;
    const sec = Number.isFinite(Number(sessionSec)) ? Math.max(0, Math.round(Number(sessionSec))) : fallbackSec;
    const minutes = Math.max(1, Math.round(sec / 60));
    const points = pomodoroPoints(sec);
    const prevPoints = data.rewards.lifetimePoints || 0;
    addSavedTime(data.rewards, sec, 'pomodoro');
    if (points > 0) addPoints(data.rewards, points);
    const rewardResult = rewardChanged({ prevPoints, toastNew: false, persist: 'now' });
    pushSession({
      kind: 'focus',
      sec,
      minutes,
      videoId: currentVideoId || null,
      title: `${minutes}분 집중 완주`,
      points,
    });
    const body = `${data.settings.breakMin}분 휴식 시간이에요. 잠시 눈을 쉬어 보세요.`;
    notify('집중 완료!', body);
    toast(
      points > 0
        ? tr('집중 완료! +{0}점 · {1} 되찾았어요. {2}분 휴식 시간이에요.', [
            points,
            tr(formatSavedTime(sec)),
            data.settings.breakMin,
          ])
        : tr('집중 완료! 10분 미만이라 점수는 적립되지 않아요. {0}분 휴식 시간이에요.', [data.settings.breakMin]),
      { type: 'success', duration: 5200 }
    );
    toastUnlocks(rewardResult, rewardResult.unlockedNoises);
    if (activeTab === 'archive') renderArchive();
    showRewardCelebration({
      kind: 'pomodoro',
      sessionSec: sec,
      pointsEarned: points,
      result: rewardResult,
      video: null,
    });
  } else {
    playChime('break');
    vibrate([120]);
    notify('휴식 완료', '다음 집중을 시작해 보세요.');
    toast('휴식 끝 — 다음 집중을 시작해 보세요.', { type: 'info', duration: 4500 });
  }
}

function setFocusMin(min) {
  const value = clamp(Math.round(Number(min) || 25), 1, 180);
  data.settings.focusMin = value;
  persistNow();
  timer.configure();
  renderSettings();
  renderTimer(timer.getSnapshot());
}

function applyCustomFocus(input) {
  if (!input) return;
  const raw = String(input.value ?? '').trim();
  const num = Number(raw);
  if (!raw || !Number.isFinite(num)) {
    toast('집중 시간은 1~180 사이의 숫자로 입력해 주세요.', { type: 'warn', duration: 2400 });
    input.focus();
    return;
  }
  const rounded = Math.round(num);
  const value = clamp(rounded, 1, 180);
  input.blur();
  setFocusMin(value);
  if (value !== num) {
    toast('집중 시간은 1분에서 180분 사이로 맞춰 주세요.', { type: 'warn', duration: 2600 });
  } else {
    toast(`집중 시간을 ${value}분으로 설정했어요.`, { type: 'success', duration: 2000 });
  }
}

// ---------------------------------------------------------------------------
// Focus rewards (saved time, streak, points, badges, white noise)
// ---------------------------------------------------------------------------
function noiseUnlockedIds() {
  return unlockedNoises(data.rewards).map((n) => n.id);
}

function toastUnlocks(result = {}, unlockedNoiseIds = []) {
  const earnedBadges = result.earnedBadges || [];
  const newTitles = result.newTitles || [];
  const parts = [];
  if (earnedBadges.length) {
    parts.push(tr('뱃지 획득: {0} {1}', [earnedBadges[0].emoji, tr(earnedBadges[0].name)]));
  }
  if (unlockedNoiseIds.length) {
    const n = NOISES.find((x) => x.id === unlockedNoiseIds[0]);
    if (n) parts.push(tr('새 소리 해금: {0} {1}', [n.emoji, tr(n.name)]));
  }
  if (newTitles.length) parts.push(tr('새 칭호: {0}', [tr(newTitles[0].name)]));
  if (parts.length) toast(parts.join(' · '), { type: 'success', duration: 4200 });
}

function rewardChanged({ prevPoints = null, toastNew = true, persist = 'soon' } = {}) {
  const beforeIds =
    prevPoints == null ? null : new Set(NOISES.filter((n) => prevPoints >= n.need).map((n) => n.id));
  const result = evaluateRewards(data.rewards);
  const unlocked = beforeIds
    ? unlockedNoises(data.rewards)
        .map((n) => n.id)
        .filter((id) => !beforeIds.has(id))
    : [];
  result.unlockedNoises = unlocked;
  if (persist === 'now') persistNow();
  else persistSoon();
  renderRewards();
  if (toastNew) toastUnlocks(result, unlocked);
  return result;
}

function creditWatchTime() {
  if (!playerReady || playerHasError) return;
  const now = Date.now();
  if (!watchCredit.lastAt) {
    watchCredit.lastAt = now;
    return;
  }
  const delta = Math.min(4000, Math.max(0, now - watchCredit.lastAt));
  watchCredit.lastAt = now;
  if (playerState !== 'playing') return;
  sessionWatchSec += delta / 1000;
  watchCredit.seconds += delta / 1000;
  if (watchCredit.seconds < 60) return;
  while (watchCredit.seconds >= 60) {
    watchCredit.seconds -= 60;
    const prevPoints = data.rewards.lifetimePoints || 0;
    data.rewards.watchSec = (data.rewards.watchSec || 0) + 60;
    addPoints(data.rewards, POINT_RULES.perMinuteWatch);
    const bucket = data.rewards.daily[localDateKey()];
    if (bucket) bucket.watchSec = (bucket.watchSec || 0) + 60;
    rewardChanged({ prevPoints, toastNew: true, persist: 'soon' });
  }
}

/** A video only counts as completed after a meaningful stretch of real playback. */
function isVideoCompletionEligible() {
  if (adMode || playerHasError) return false;
  const duration = Math.max(0, Number(currentDuration) || Number(currentVideo()?.duration) || 0);
  if (duration <= 0) return sessionWatchSec >= 3;
  const needed = Math.min(15, Math.max(3, duration * 0.2));
  return sessionWatchSec + 0.4 >= needed;
}

function pushSession({ kind = 'focus', sec = 0, minutes = 0, videoId = null, title = '', points = 0 } = {}) {
  const now = Date.now();
  const seconds = Math.max(0, Math.round(Number(sec) || 0));
  const session = {
    id: uid('ses'),
    kind: kind === 'video' ? 'video' : 'focus',
    at: now,
    dateKey: localDateKey(new Date(now)),
    sec: seconds,
    minutes: Math.max(1, Math.round(Number(minutes) || seconds / 60)),
    videoId: videoId && isValidVideoId(videoId) ? videoId : null,
    title: String(title || '').slice(0, 160),
    points: Math.max(0, Math.round(Number(points) || 0)),
  };
  if (!Array.isArray(data.sessions)) data.sessions = [];
  data.sessions.unshift(session);
  if (data.sessions.length > 500) data.sessions.length = 500;
  persistSoon();
  return session;
}

function onVideoCompleted() {
  const video = currentVideo();
  const sec = Math.max(0, Math.round(Number(video?.duration) || currentDuration || 0));
  const prevPoints = data.rewards.lifetimePoints || 0;
  addSavedTime(data.rewards, sec, 'video');
  addPoints(data.rewards, POINT_RULES.videoComplete);
  const result = rewardChanged({ prevPoints, toastNew: false, persist: 'now' });
  if (video) {
    pushSession({
      kind: 'video',
      sec,
      videoId: video.id,
      title: video.title || `YouTube 영상 ${video.id}`,
      points: POINT_RULES.videoComplete,
    });
  }
  toast(tr('영상 완주! +{0}점 · {1} 되찾았어요', [POINT_RULES.videoComplete, tr(formatSavedTime(sec))]), {
    type: 'success',
    duration: 4400,
  });
  toastUnlocks(result, result.unlockedNoises);
  renderRecent();
  if (activeTab === 'library') renderLibrary();
  if (activeTab === 'archive') renderArchive();
  showRewardCelebration({
    kind: 'video',
    sessionSec: sec,
    pointsEarned: POINT_RULES.videoComplete,
    result,
    video,
  });
}

// ---------------------------------------------------------------------------
// Completion celebration (themed Canvas confetti + saved time / streak)
// ---------------------------------------------------------------------------
function showRewardCelebration({ kind = 'video', sessionSec = 0, pointsEarned = 0, result = {}, video = null } = {}) {
  const overlay = els.rewardCelebration;
  if (!overlay) return;
  const todayKey = localDateKey();
  const todaySec = Number(data.rewards.daily?.[todayKey]?.savedSec) || 0;
  const todayMin = todaySec > 0 ? Math.max(1, Math.round(todaySec / 60)) : 0;
  const streak = Math.max(1, Number(data.rewards.streak) || 0);
  const sessionMin = Math.max(1, Math.round(Number(sessionSec) / 60));
  const sessionShort = formatSavedTime(sessionSec);
  const fallbackMin = video?.duration > 0 ? Math.max(1, Math.round(video.duration / 60)) : sessionMin;
  const displayMin = todayMin > 0 ? todayMin : fallbackMin;

  els.rcEyebrow.textContent = kind === 'pomodoro' ? '집중 타이머 완주' : '영상 완주';
  els.rcMedalText.textContent = kind === 'pomodoro' ? sessionShort : `${sessionMin}분`;
  els.rcTodayMin.textContent = `${displayMin}분`;
  els.rcStreak.textContent = `${streak}일`;
  els.rcSession.textContent =
    kind === 'pomodoro'
      ? tr('집중 완주 · {0}', [tr(sessionShort)])
      : tr('영상 완주 · {0}', [tr(formatSavedTime(sessionSec))]);
  els.rcStatSession.textContent = kind === 'pomodoro' ? sessionShort : formatSavedTime(sessionSec);
  els.rcStatToday.textContent = `${displayMin}분`;
  els.rcStatStreak.textContent = `${streak}일`;
  els.rcStatTotal.textContent = formatSavedTime(data.rewards.savedSec || 0);

  const chips = [];
  if (kind === 'pomodoro' && pointsEarned <= 0) {
    chips.push(`<span class="rc-chip rc-chip-points">${esc(tr('10분 미만 · 점수 미적립'))}</span>`);
  } else {
    chips.push(`<span class="rc-chip rc-chip-points">+${pointsEarned}점 · 총 ${data.rewards.lifetimePoints || 0}점</span>`);
  }
  for (const id of result?.unlockedNoises || []) {
    const n = noiseById(id);
    if (n) chips.push(`<span class="rc-chip">${n.emoji} ${esc(tr('새 소리 · {0}', [tr(n.name)]))}</span>`);
  }
  for (const badge of result?.earnedBadges || []) {
    chips.push(`<span class="rc-chip">${badge.emoji} ${esc(tr('새 뱃지 · {0}', [tr(badge.name)]))}</span>`);
  }
  for (const t of result?.newTitles || []) {
    chips.push(`<span class="rc-chip">${esc(tr('칭호 · {0}', [tr(t.name)]))}</span>`);
  }
  els.rcRewards.innerHTML = chips.join('');
  overlay.dataset.kind = kind;
  overlay.dataset.theme = data.settings.theme || 'light';
  overlay.hidden = false;
  document.body.classList.add('celebration-open');
  celebrationOpen = true;
  if (nav) nav.pushLayer('celebration', () => closeRewardCelebration({ fromNav: true }));

  if (!celebration && els.rewardFx) celebration = new CelebrationFX(els.rewardFx);
  const theme = data.settings.theme || 'light';
  requestAnimationFrame(() => {
    if (celebrationOpen && celebration) celebration.start(theme);
  });
  try {
    els.rcCloseBtn.focus({ preventScroll: true });
  } catch (error) {
    /* focus is optional */
  }
}

function closeRewardCelebration({ fromNav = false } = {}) {
  if (!celebrationOpen) return;
  celebrationOpen = false;
  if (celebration) celebration.stop();
  if (els.rewardCelebration) els.rewardCelebration.hidden = true;
  document.body.classList.remove('celebration-open');
  if (!fromNav && nav) nav.removeLayer('celebration');
}

function getNoiseEngine() {
  if (!noiseEngine) noiseEngine = new NoiseEngine();
  return noiseEngine;
}

async function toggleNoise(id) {
  const unlocked = new Set(noiseUnlockedIds());
  const info = noiseById(id);
  if (!info) return;
  if (!unlocked.has(id)) {
    toast(`아직 잠긴 소리예요. ${info.need}점를 모으면 열려요.`, { type: 'warn', duration: 2400 });
    return;
  }
  noisePreview = null;
  if (noisePreviewTimer) {
    clearTimeout(noisePreviewTimer);
    noisePreviewTimer = null;
  }
  const engine = getNoiseEngine();
  try {
    const result = await engine.toggle(id);
    renderRewards();
    if (result) toast(`${info.emoji} ${info.name} 재생 중`, { duration: 1800 });
  } catch (error) {
    renderRewards();
    toast(error?.message || '이 브라우저에서는 소리를 합성할 수 없어요.', { type: 'error', duration: 2600 });
  }
}

/** v1.6.0 — 10-second preview of a locked background sound. */
async function previewNoise(id) {
  const info = noiseById(id);
  if (!info) return;
  if (noisePreview && noisePreview.id === id && noisePreview.until > Date.now()) {
    stopNoise();
    return;
  }
  const engine = getNoiseEngine();
  noisePreview = { id, until: Date.now() + 10000 };
  if (noisePreviewTimer) clearTimeout(noisePreviewTimer);
  renderRewards();
  try {
    const ok = await engine.preview(id, 10);
    if (ok) toast(tr('{0} {1} 미리듣기 10초', [info.emoji, tr(info.name)]), { duration: 1800 });
  } catch (error) {
    toast(error?.message || '이 브라우저에서는 소리를 합성할 수 없어요.', { type: 'error', duration: 2600 });
  }
  renderRewards();
  noisePreviewTimer = setTimeout(() => {
    noisePreview = null;
    noisePreviewTimer = null;
    renderRewards();
  }, 10200);
}

function stopNoise() {
  noisePreview = null;
  if (noisePreviewTimer) {
    clearTimeout(noisePreviewTimer);
    noisePreviewTimer = null;
  }
  if (noiseEngine) noiseEngine.stop();
  renderRewards();
}

function renderRewards() {
  const r = data.rewards;
  if (!r) return;
  const week = weekStats(r);
  const savedText = formatSavedTime(r.savedSec);
  const streakText = `${r.streak || 0}일`;
  const pointsText = `${r.lifetimePoints || 0}점`;
  const title = titleName(r.activeTitle);
  const playing = noiseEngine?.current || null;

  if (els.rwSaved) els.rwSaved.textContent = savedText;
  if (els.rwStreak) els.rwStreak.textContent = streakText;
  if (els.rwPoints) els.rwPoints.textContent = pointsText;
  if (els.rwTitle) {
    els.rwTitle.hidden = !title;
    if (title) els.rwTitle.textContent = tr('칭호 · {0}', [tr(title)]);
  }
  const next = nextNoise(r);
  if (els.rwNext) {
    els.rwNext.textContent = next
      ? tr('다음 해금: {0} {1} — {2}점 더 모으면 열려요 ({3}/{4}점)', [
          next.emoji,
          tr(next.name),
          Math.max(0, next.need - (r.lifetimePoints || 0)),
          r.lifetimePoints || 0,
          next.need,
        ])
      : tr('모든 집중 배경음이 열렸어요. 오늘도 차분히 집중해 보세요!');
  }
  if (els.rwNoiseQuick) {
    const label = playing
      ? tr('{0} 끄기', [tr(noiseById(playing)?.name || '소리')])
      : tr('빗소리 켜기');
    els.rwNoiseQuick.innerHTML = `${icon(playing ? 'pause' : 'wave', 'ic-sm')}${esc(label)}`;
    els.rwNoiseQuick.setAttribute('aria-pressed', playing ? 'true' : 'false');
  }

  if (els.dlgRwSaved) {
    els.dlgRwSaved.textContent = savedText;
    els.dlgRwStreak.textContent = streakText;
    els.dlgRwBest.textContent = `최고 ${r.bestStreak || 0}일`;
    els.dlgRwPoints.textContent = pointsText;
    els.dlgRwWeek.textContent = `주간 +${week.points}점`;
    els.dlgRwCompletions.textContent = `${r.completions || 0}회`;
    els.dlgRwPomo.textContent = `집중 타이머 ${r.pomodoros || 0}회`;
  }
  if (els.dlgRwWeekbars) {
    const scores = week.days.map((d) => (d.completions || 0) * 2 + (d.pomodoros || 0));
    const maxScore = Math.max(1, ...scores);
    const todayKey = localDateKey();
    els.dlgRwWeekbars.innerHTML = week.days
      .map((d, index) => {
        const score = scores[index];
        const height = score > 0 ? Math.max(12, Math.round((score / maxScore) * 100)) : 5;
        return `<div class="rw-weekbar ${d.key === todayKey ? 'is-today' : ''}" title="${d.key} · 완주 ${d.completions || 0} · 집중 타이머 ${d.pomodoros || 0}">
          <i style="height:${height}%"></i><span>${d.weekday}</span>
        </div>`;
      })
      .join('');
  }
  if (els.dlgRwActiveTitle) {
    els.dlgRwActiveTitle.textContent = title
      ? tr('현재 칭호: {0}', [tr(title)])
      : tr('아직 칭호가 없어요 — 활동으로 칭호를 해금해 보세요.');
  }
  if (els.dlgRwTitles) {
    els.dlgRwTitles.innerHTML = TITLES.map((t) => {
      const has = (r.titles || []).includes(t.id);
      const name = tr(t.name);
      return `<button type="button" class="chip-btn chip-btn-sm ${
        has && r.activeTitle === t.id ? 'active' : ''
      }" data-title-id="${esc(t.id)}" ${has ? '' : 'disabled'} title="${esc(tr(t.desc))}">${
        has ? esc(name) : `🔒 ${esc(name)}`
      }</button>`;
    }).join('');
  }
  if (els.dlgRwNoises) {
    const pts = r.lifetimePoints || 0;
    const previewId = noisePreview && noisePreview.until > Date.now() ? noisePreview.id : null;
    els.dlgRwNoises.innerHTML = NOISES.map((n) => {
      const unlocked = pts >= n.need;
      const isPlaying = playing === n.id;
      const isPreviewing = previewId === n.id;
      const sub = unlocked
        ? esc(tr(n.desc))
        : n.need > 0
        ? esc(tr('{0}점에 해금 — {1}점 남음', [n.need, Math.max(0, n.need - pts)]))
        : esc(tr('무료'));
      const action = unlocked
        ? `<button type="button" class="mini-btn" data-noise-toggle="${n.id}" aria-pressed="${
            isPlaying ? 'true' : 'false'
          }">${isPlaying ? tr('정지') : tr('재생')}</button>`
        : `<button type="button" class="mini-btn noise-preview-btn" data-noise-preview="${n.id}"${
            previewId && !isPreviewing ? ' disabled' : ''
          }>${isPreviewing ? esc(tr('미리듣기 중…')) : esc(tr('미리듣기 10초'))}</button>`;
      return `<div class="noise-item ${unlocked ? '' : 'is-locked'} ${isPlaying ? 'is-playing' : ''}" data-noise-row="${n.id}">
        <span class="noise-emoji" aria-hidden="true">${n.emoji}</span>
        <div class="noise-info"><strong>${esc(tr(n.name))}</strong><small>${sub}</small></div>
        <div class="noise-actions">${action}</div>
      </div>`;
    }).join('');
  }
  if (els.noiseStop) els.noiseStop.hidden = !playing;

  const earnedIds = new Set((r.badges || []).map((b) => b.id));
  if (els.dlgRwBadgeCount) els.dlgRwBadgeCount.textContent = `${earnedIds.size}/${BADGES.length}`;
  if (els.dlgRwBadges) {
    els.dlgRwBadges.innerHTML = BADGES.map((b) => {
      const has = earnedIds.has(b.id);
      return `<div class="badge ${has ? 'is-earned' : 'is-locked'}" data-badge="${b.id}">
        <span class="badge-emoji" aria-hidden="true">${has ? b.emoji : '🔒'}</span>
        <div><strong>${esc(tr(b.name))}</strong><small>${esc(tr(b.desc))}</small></div>
      </div>`;
    }).join('');
  }
}

function openRewardsDialog() {
  evaluateRewards(data.rewards);
  renderRewards();
  if (els.dlgRewards && !els.dlgRewards.open) els.dlgRewards.showModal();
}

// ---------------------------------------------------------------------------
// Notes export — one-click certificate image (Canvas PNG) & markdown notebook
// ---------------------------------------------------------------------------
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function sortedNotes(video) {
  return [...(video?.notes || [])].sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);
}

function buildNotesMarkdown(video) {
  if (!video) return '';
  return buildVideoMarkdown(video, { rewards: data.rewards, date: new Date() });
}

async function copyTextToClipboard(text) {
  const value = String(text ?? '');
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (error) {
    /* fall through to execCommand */
  }
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    area.setSelectionRange(0, value.length);
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch (error) {
    return false;
  }
}

function dataUrlToBlob(dataUrl) {
  const parts = String(dataUrl).split(',');
  const meta = parts[0] || '';
  const mime = (/data:([^;]+)/.exec(meta) || [])[1] || 'image/png';
  const binary = atob(parts[1] || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function certFormat() {
  return CERT_FORMATS[data.settings.certFormat] ? data.settings.certFormat : 'story';
}

function certificateStatsFor(video) {
  const todayKey = localDateKey();
  const todaySec = Number(data.rewards.daily?.[todayKey]?.savedSec) || 0;
  const todayMin = todaySec > 0 ? Math.max(1, Math.round(todaySec / 60)) : 0;
  const videoMin =
    video?.duration > 0
      ? Math.max(1, Math.round(video.duration / 60))
      : sessionWatchSec > 0
      ? Math.max(1, Math.round(sessionWatchSec / 60))
      : 1;
  const streak = Math.max(1, Number(data.rewards.streak) || 0);
  return {
    bigMin: todayMin > 0 ? todayMin : videoMin,
    bigLabel: todayMin > 0 ? '오늘 지켜낸 시간' : '이 영상에서 지켜낸 시간',
    headline: certificateHeadline({ todayMin, streak, fallbackMin: videoMin }),
    streak,
    savedSec: data.rewards.savedSec || 0,
    points: data.rewards.lifetimePoints || 0,
    title: titleName(data.rewards.activeTitle),
  };
}

function buildCertState(video, format) {
  const fmt = CERT_FORMATS[format] || CERT_FORMATS.story;
  const canvas = buildCertificate({
    video,
    notes: sortedNotes(video),
    theme: data.settings.theme || 'light',
    format: fmt.id,
    date: new Date(),
    stats: certificateStatsFor(video),
  });
  let dataUrl = '';
  try {
    dataUrl = canvas.toDataURL('image/png');
  } catch (error) {
    dataUrl = '';
  }
  const blob = dataUrl ? dataUrlToBlob(dataUrl) : null;
  certState = {
    videoId: video.id,
    format: fmt.id,
    canvas,
    dataUrl,
    blob,
    filename: `no-algorithm-${fmt.id}-${video.id}.png`,
  };
  return certState;
}

function updateCertDialog(video, format) {
  const st = buildCertState(video, format);
  const fmt = CERT_FORMATS[format] || CERT_FORMATS.story;
  if (els.certPreviewImg) els.certPreviewImg.src = st.dataUrl;
  if (els.certFormatSeg) updateSegActive(els.certFormatSeg, 'certFormat', fmt.id);
  if (els.certPreviewNote) {
    const themeLabel = THEME_LABEL[data.settings.theme] || '라이트';
    const noteCount = sortedNotes(video).length;
    els.certPreviewNote.textContent = tr('{0} ({1}×{2}) · {3} 테마 · 시간 표시 메모 {4}개 발췌', [
      tr(fmt.name),
      fmt.w,
      fmt.h,
      tr(themeLabel),
      noteCount,
    ]);
  }
  if (els.certShareBtn) {
    const shareable = typeof navigator.share === 'function' && typeof File === 'function';
    els.certShareBtn.hidden = !shareable;
  }
}

function canShareCertFiles() {
  if (!certState.blob || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' || typeof File !== 'function') {
    return false;
  }
  try {
    const file = new File([certState.blob], certState.filename, { type: 'image/png' });
    return Boolean(navigator.canShare({ files: [file] }));
  } catch (error) {
    return false;
  }
}

/** Returns true when the native share sheet opened (or the user closed it). */
async function shareCertificateBlob() {
  if (!certState.blob) return false;
  let file = null;
  try {
    file = new File([certState.blob], certState.filename, { type: 'image/png' });
  } catch (error) {
    file = null;
  }
  if (!file || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
  let canShare = false;
  try {
    canShare = Boolean(navigator.canShare({ files: [file] }));
  } catch (error) {
    canShare = false;
  }
  if (!canShare) return false;
  try {
    await navigator.share({
      files: [file],
      title: tr('No Algorithm 학습 인증'),
      text: tr('오늘도 No Algorithm으로 집중 공부했어요.'),
    });
    toast('공유 시트를 열었어요.', { type: 'success', duration: 2200 });
    return true;
  } catch (error) {
    if (error && error.name === 'AbortError') return true; // the user closed the sheet
    return false;
  }
}

async function deliverCurrentCert({ preferShare = false } = {}) {
  if (!certState.blob) {
    toast('인증 이미지를 만들지 못했어요.', { type: 'error', duration: 2400 });
    return;
  }
  // One-click flow on mobile prefers the native share sheet (save to Photos /
  // Instagram / KakaoTalk) when file sharing is supported; everything else —
  // and the explicit "PNG로 저장" button — downloads the PNG directly.
  if (preferShare && canShareCertFiles()) {
    const shared = await shareCertificateBlob();
    if (shared) return;
  }
  downloadBlob(certState.blob, certState.filename);
  const fmt = CERT_FORMATS[certState.format] || CERT_FORMATS.story;
  toast(`인증 이미지(${fmt.name})를 PNG로 저장했어요.`, { type: 'success', duration: 2600 });
}

function openCertificatePreview(videoOrId, { deliver = true, preferShare = true } = {}) {
  const video = typeof videoOrId === 'string' ? getVideo(videoOrId) : videoOrId;
  if (!video) {
    toast('인증 이미지를 만들 영상이 없어요.', { type: 'warn', duration: 2400 });
    return;
  }
  const format = certState.videoId === video.id && CERT_FORMATS[certState.format] ? certState.format : certFormat();
  updateCertDialog(video, format);
  if (els.dlgCert && !els.dlgCert.open) els.dlgCert.showModal();
  if (deliver) deliverCurrentCert({ preferShare });
}

function exportNotesCard() {
  const video = currentVideo();
  if (!video) return;
  openCertificatePreview(video, { deliver: true });
}

async function exportVideoMarkdown(videoId) {
  const video = getVideo(videoId);
  if (!video) return false;
  const md = buildVideoMarkdown(video, { rewards: data.rewards, date: new Date() });
  const copied = await copyTextToClipboard(md);
  downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `no-algorithm-notes-${video.id}.md`);
  toast(copied ? '마크다운 노트를 복사하고 .md 파일로 저장했어요.' : '마크다운(.md) 노트를 저장했어요.', {
    type: 'success',
    duration: 2600,
  });
  return true;
}

function exportNotesMarkdown() {
  const video = currentVideo();
  if (!video) return;
  exportVideoMarkdown(video.id);
}

// ---------------------------------------------------------------------------
// Study archive (기록 tab): heatmap, session history, per-video notes & bulk export
// ---------------------------------------------------------------------------
function archiveVideoList() {
  const query = arFilter.query.trim().toLowerCase();
  return data.videos
    .filter((v) => (v.notes?.length || 0) > 0 || (v.lastWatchedAt || 0) > 0 || v.status === 'done')
    .filter((v) => {
      if (!query) return true;
      const haystack = [v.title, v.author, ...(v.tags || []), ...(v.notes || []).map((n) => n.text)]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    })
    .filter((v) => !arFilter.tag || (v.tags || []).includes(arFilter.tag))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

function sessionWhenLabel(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const now = new Date();
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  if (diffDays <= 0) return `오늘 ${hh}:${mm}`;
  if (diffDays === 1) return `어제 ${hh}:${mm}`;
  return `${date.getMonth() + 1}.${date.getDate()}. ${hh}:${mm}`;
}

function archiveCardHtml(video) {
  const notes = sortedNotes(video);
  const title = video.title || `YouTube 영상 ${video.id}`;
  const metaParts = [];
  if (video.author) metaParts.push(`<span data-no-i18n>${esc(video.author)}</span>`);
  if (video.lastWatchedAt) metaParts.push(`<span>${esc(formatRelativeDate(video.lastWatchedAt))}</span>`);
  metaParts.push(`<span>메모 ${notes.length}개</span>`);
  if (video.duration > 0) metaParts.push(`<span>길이 ${formatTime(video.duration)}</span>`);
  if (video.status === 'done') metaParts.push('<span>완료</span>');
  const previewNotes = notes.slice(0, 3);
  const moreCount = notes.length - previewNotes.length;
  return `<article class="ar-video-card" data-ar-video="${esc(video.id)}">
    <div class="ar-video-head">
      <label class="ar-check"><input type="checkbox" data-ar-select="${esc(video.id)}" ${
    arSelected.has(video.id) ? 'checked' : ''
  } aria-label="${esc(title)} 선택"></label>
      <div class="ar-video-titlewrap">
        <button type="button" class="ar-video-title" data-ar-open="${esc(video.id)}">${esc(title)}</button>
        <p class="ar-video-meta">${metaParts.join(' · ')}</p>
      </div>
    </div>
    ${
      video.tags?.length
        ? `<div class="ar-video-tags">${video.tags.map((t) => `<span class="ar-tag">#${esc(t)}</span>`).join('')}</div>`
        : ''
    }
    ${
      previewNotes.length
        ? `<ul class="ar-note-list">${previewNotes
            .map(
              (n) => `<li class="ar-note-row"><button type="button" class="ar-note-jump" data-ar-note="${esc(
                video.id
              )}" data-time="${Math.max(0, Math.floor(n.time))}" aria-label="${formatTime(n.time)}로 이동">${formatStamp(
                n.time
              )}</button><span class="ar-note-text">${esc(n.text)}</span></li>`
            )
            .join('')}</ul>${moreCount > 0 ? `<p class="ar-note-more">외 ${moreCount}개 메모 더</p>` : ''}`
        : `<p class="ar-note-more">아직 시간 표시 메모가 없어요.</p>`
    }
    <div class="ar-video-actions">
      <button type="button" class="mini-btn" data-ar-open="${esc(video.id)}"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-play"></use></svg>다시보기</button>
      <button type="button" class="mini-btn" data-ar-cert="${esc(video.id)}"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-card"></use></svg>인증 이미지</button>
      <button type="button" class="mini-btn" data-ar-md="${esc(video.id)}"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-clipboard"></use></svg>MD 복사·저장</button>
    </div>
  </article>`;
}

function updateArchiveBulkUI() {
  const ids = new Set(archiveVideoList().map((v) => v.id));
  for (const id of [...arSelected]) {
    if (!getVideo(id)) arSelected.delete(id);
  }
  if (els.arExportSelected) {
    els.arExportSelected.disabled = arSelected.size === 0;
    els.arExportSelected.textContent = `선택 내보내기 (${arSelected.size})`;
  }
  if (els.arSelectAll) {
    const allSelected = ids.size > 0 && [...ids].every((id) => arSelected.has(id));
    els.arSelectAll.textContent = allSelected ? '선택 해제' : '전체 선택';
  }
}

function renderArchive() {
  if (!els.viewArchive) return;
  const totals = archiveTotals(data);
  if (els.arStatSaved) els.arStatSaved.textContent = formatSavedTime(totals.savedSec);
  if (els.arStatSavedSub) {
    els.arStatSavedSub.textContent = tr('누적 시청 {0}', [tr(formatSavedTime(totals.watchSec))]);
  }
  if (els.arStatNotes) els.arStatNotes.textContent = `${totals.notes}개`;
  if (els.arStatNotesSub) els.arStatNotesSub.textContent = `메모한 영상 ${totals.videosWithNotes}편`;
  if (els.arStatSessions) els.arStatSessions.textContent = `${totals.completions}편 · ${totals.pomodoros}회`;
  if (els.arStatSessionsSub) els.arStatSessionsSub.textContent = `세션 ${totals.sessions}개`;
  if (els.arStatStreak) els.arStatStreak.textContent = `${totals.streak}일`;
  if (els.arStatStreakSub) els.arStatStreakSub.textContent = `최고 ${totals.bestStreak}일 · ${totals.points}점`;

  // Heatmap
  const heat = heatmapData(data.rewards, new Date(), 13);
  if (els.arHeatSummary) els.arHeatSummary.textContent = `최근 13주 · 활동 ${heat.activeDays}일`;
  if (els.arHeatMonths) {
    els.arHeatMonths.innerHTML = heat.monthLabels
      .map((l) => `<span style="grid-column:${l.col + 1}">${esc(l.label)}</span>`)
      .join('');
  }
  if (els.arHeatmap) {
    els.arHeatmap.innerHTML = heat.cells
      .map((c) => {
        const label = c.future
          ? ''
          : [
              c.key,
              tr('{0}분 지킴', [c.minutes]),
              c.notes ? tr('메모 {0}', [c.notes]) : '',
              c.completions ? tr('완주 {0}', [c.completions]) : '',
              c.pomodoros ? tr('집중 타이머 {0}', [c.pomodoros]) : '',
            ]
              .filter(Boolean)
              .join(' · ');
        return `<span class="ar-heat-cell lv-${c.level >= 0 ? c.level : 0} ${c.future ? 'is-future' : ''} ${
          c.isToday ? 'is-today' : ''
        }" title="${esc(label)}" aria-label="${esc(label)}"></span>`;
      })
      .join('');
  }

  // Session history
  const sessions = Array.isArray(data.sessions) ? data.sessions : [];
  if (els.arSessionCount) els.arSessionCount.textContent = String(sessions.length);
  if (els.arSessionsEmpty) els.arSessionsEmpty.hidden = sessions.length > 0;
  if (els.arSessions) {
    els.arSessions.innerHTML = sessions
      .slice(0, 30)
      .map(
        (s) => `<li class="ar-session-item">
          <span class="ar-session-icon" aria-hidden="true">${s.kind === 'video' ? '🎬' : '⏱️'}</span>
          <div class="ar-session-info">
            <strong${s.kind === 'video' ? ' data-no-i18n' : ''}>${esc(s.title || (s.kind === 'video' ? '영상 완주' : '집중 완주'))}</strong>
            <small><span>${esc(sessionWhenLabel(s.at))}</span> · <span>${Math.max(1, Math.round(s.minutes || 0))}분</span> · +${s.points || 0}점</small>
          </div>
          ${
            s.videoId && getVideo(s.videoId)
              ? `<button type="button" class="mini-btn" data-ar-note="${esc(s.videoId)}" data-time="0">다시보기</button>`
              : ''
          }
        </li>`
      )
      .join('');
  }
  if (els.arSessionsMore) {
    if (sessions.length > 30) {
      els.arSessionsMore.hidden = false;
      els.arSessionsMore.textContent = `최근 30개 표시 · 전체 ${sessions.length}개 세션이 기록되어 있어요.`;
    } else {
      els.arSessionsMore.hidden = true;
    }
  }

  // Tag chips (from every archive video, ignoring the current tag filter)
  if (els.arTags) {
    const base = data.videos.filter(
      (v) => (v.notes?.length || 0) > 0 || (v.lastWatchedAt || 0) > 0 || v.status === 'done'
    );
    const tagSet = new Set();
    base.forEach((v) => (v.tags || []).forEach((t) => tagSet.add(t)));
    const tags = [...tagSet].slice(0, 12);
    els.arTags.hidden = tags.length === 0;
    els.arTags.innerHTML = tags.length
      ? [`<button type="button" class="chip-btn chip-btn-sm ${arFilter.tag ? '' : 'active'}" data-ar-tag="__all__">전체</button>`]
          .concat(
            tags.map(
              (t) =>
                `<button type="button" class="chip-btn chip-btn-sm ${arFilter.tag === t ? 'active' : ''}" data-ar-tag="${esc(
                  t
                )}">#${esc(t)}</button>`
            )
          )
          .join('')
      : '';
  }

  // Video notes list
  const list = archiveVideoList();
  if (els.arVideoCount) els.arVideoCount.textContent = String(list.length);
  if (els.arVideos) els.arVideos.innerHTML = list.map(archiveCardHtml).join('');
  if (els.arEmpty) {
    const hasAny = data.videos.some(
      (v) => (v.notes?.length || 0) > 0 || (v.lastWatchedAt || 0) > 0 || v.status === 'done'
    );
    els.arEmpty.hidden = list.length > 0;
    if (!list.length && hasAny) {
      const h = els.arEmpty.querySelector('h3');
      const p = els.arEmpty.querySelector('p');
      if (h) h.textContent = '검색 결과가 없어요';
      if (p) p.textContent = '다른 검색어를 입력하거나 태그 필터를 해제해 보세요.';
    } else if (!list.length) {
      const h = els.arEmpty.querySelector('h3');
      const p = els.arEmpty.querySelector('p');
      if (h) h.textContent = '아직 쌓인 공부 기록이 없어요';
      if (p) p.textContent = '영상을 끝까지 보거나 집중 타이머를 완주하고 시간 표시 메모를 남기면, 여기에 학습 노트와 히트맵이 차곡차곡 쌓여요.';
    }
  }
  updateArchiveBulkUI();
}

async function exportArchiveMarkdown(videos, { title, filename, copy = false } = {}) {
  const list = (videos || []).filter(Boolean);
  if (!list.length) {
    toast('내보낼 영상 노트가 없어요.', { type: 'warn', duration: 2400 });
    return;
  }
  const md = buildArchiveMarkdown(list, { rewards: data.rewards, date: new Date(), title: title || '내 공부 아카이브' });
  const stamp = formatDateCompact();
  const name = filename || `no-algorithm-archive-${stamp}.md`;
  if (copy) {
    const copied = await copyTextToClipboard(md);
    toast(copied ? `전체 마크다운(${list.length}편)을 복사했어요.` : '클립보드에 복사하지 못했어요.', {
      type: copied ? 'success' : 'warn',
      duration: 2600,
    });
    return;
  }
  downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), name);
  toast(`마크다운 노트 ${list.length}편을 .md 파일로 저장했어요.`, { type: 'success', duration: 2600 });
}

// ---------------------------------------------------------------------------
// Subscription feed (channel RSS, no YouTube visit) & playlist import
// ---------------------------------------------------------------------------
function setFeedStatus(message, kind = '') {
  if (!els.feedStatus) return;
  if (!message) {
    els.feedStatus.hidden = true;
    els.feedStatus.textContent = '';
    els.feedStatus.className = 'feed-status';
    return;
  }
  els.feedStatus.hidden = false;
  els.feedStatus.textContent = message;
  els.feedStatus.className = `feed-status${kind ? ` is-${kind}` : ''}`;
}

function fmtPublished(publishedAt) {
  if (!publishedAt) return '';
  const t = Date.parse(publishedAt);
  if (Number.isNaN(t)) return publishedAt;
  return formatRelativeDate(t);
}

function upsertLibraryItem(item, { status = 'todo', folder = null, tags = [] } = {}) {
  const existing = getVideo(item.id);
  if (existing) {
    if (folder && !existing.folder) existing.folder = folder;
    existing.tags = normalizeTags([...(existing.tags || []), ...tags]);
    if (!existing.title && item.title) {
      existing.title = item.title;
      existing.metaLoaded = true;
    }
    if (!existing.duration && item.duration) existing.duration = item.duration;
    existing.updatedAt = Date.now();
    return { video: existing, created: false };
  }
  const now = Date.now();
  const video = createVideoRecord(item.id, {
    title: item.title || '',
    author: item.author || '',
    thumbnail: item.thumbnail || thumbnailUrl(item.id),
    status,
    folder,
    tags: normalizeTags(tags),
    duration: item.duration || 0,
    metaLoaded: Boolean(item.title),
    addedAt: now,
    updatedAt: now,
    lastWatchedAt: 0,
    lastPosition: 0,
  });
  data.videos.unshift(video);
  return { video, created: true };
}

function feedVideoCardHtml(channel, item) {
  const saved = Boolean(getVideo(item.id));
  const meta = `${item.isShort ? '<span class="feed-short-tag">Shorts</span> ' : ''}${esc(
    fmtPublished(item.publishedAt) || '새 영상'
  )}`;
  return `<article class="feed-video${item.isShort ? ' is-short' : ''}" data-feed-video="${esc(item.id)}">
    <div class="feed-video-thumb"><img src="${esc(item.thumbnail || thumbnailUrl(item.id))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"></div>
    <div class="feed-video-body">
      <p class="feed-video-title">${esc(item.title || '제목 없음')}</p>
      <p class="feed-video-meta">${meta}</p>
      <div class="feed-video-actions">
        <button type="button" class="mini-btn" data-feed-action="watch" data-video-id="${esc(item.id)}">▶ 시청</button>
        <button type="button" class="mini-btn" data-feed-action="save" data-video-id="${esc(item.id)}" ${
    saved ? 'disabled' : ''
  }>${saved ? '보관됨 ✓' : '+ 보관함'}</button>
      </div>
    </div>
  </article>`;
}

function renderFeed() {
  if (!els.feedChannels) return;
  const includeShorts = Boolean(data.settings.feedIncludeShorts);
  if (els.feedShortsSeg) updateSegActive(els.feedShortsSeg, 'feedShorts', includeShorts ? '1' : '0');
  const channels = data.feed?.channels || [];
  if (els.feedEmpty) els.feedEmpty.hidden = channels.length > 0;
  if (!channels.length) {
    els.feedChannels.innerHTML = '';
    return;
  }
  els.feedChannels.innerHTML = channels
    .map((channel) => {
      const initial = (channel.title || channel.handle || channel.channelId || '?')
        .replace('@', '')
        .slice(0, 1)
        .toUpperCase();
      const all = channel.videos || [];
      const visible = includeShorts ? all : all.filter((v) => !v.isShort);
      const hiddenShorts = all.filter((v) => v.isShort).length;
      const videos = visible
        .map((item) => feedVideoCardHtml(channel, { ...item, author: item.author || channel.title }))
        .join('');
      const updated = channel.lastFetchedAt
        ? ` · <span>${esc(tr('{0} 확인', [tr(formatRelativeDate(channel.lastFetchedAt))]))}</span>`
        : '';
      const notes = [];
      if (hiddenShorts > 0 && !includeShorts) {
        notes.push(`쇼츠 ${hiddenShorts}개는 '쇼츠 포함'을 켜면 보여요.`);
      }
      if (channel.apiLoaded) {
        notes.push(
          channel.apiNextPageToken
            ? `API 목록 ${all.length}개 불러옴 · 더 불러올 수 있어요`
            : `채널 전체 목록을 끝까지 불러왔어요 (${all.length}개)`
        );
      }
      const moreButton =
        channel.apiLoaded && channel.apiNextPageToken
          ? `<button type="button" class="btn btn-soft btn-sm feed-more-btn" data-feed-action="load-more" data-channel-id="${esc(
              channel.channelId
            )}">${icon('plus', 'ic-xs')}더 불러오기 (50개씩)</button>`
          : '';
      return `<section class="feed-channel" data-channel-id="${esc(channel.channelId)}">
        <div class="feed-channel-head">
          <div class="feed-channel-title">
            <span class="feed-avatar" aria-hidden="true">${esc(initial)}</span>
            <div><strong>${esc(channel.title || channel.handle || channel.channelId)}</strong><small><span data-no-i18n>${esc(
        channel.handle || channel.channelId
      )}</span>${updated}</small></div>
          </div>
          <div class="feed-channel-actions">
            <button type="button" class="icon-btn" data-feed-action="refresh" data-channel-id="${esc(
              channel.channelId
            )}" aria-label="채널 새로고침" title="새로고침">${icon('refresh')}</button>
            <button type="button" class="icon-btn" data-feed-action="remove" data-channel-id="${esc(
              channel.channelId
            )}" aria-label="채널 삭제" title="삭제">${icon('trash')}</button>
          </div>
        </div>
        <div class="feed-channel-tools">
          <button type="button" class="pill-btn feed-tool-btn" data-feed-action="play-all" data-channel-id="${esc(
            channel.channelId
          )}">${icon('play', 'ic-xs')}전체 연속 재생</button>
          <button type="button" class="pill-btn feed-tool-btn" data-feed-action="load-all" data-channel-id="${esc(
            channel.channelId
          )}">${icon('download', 'ic-xs')}${channel.apiLoaded ? '목록 새로고침' : '전체 목록 불러오기'}</button>
        </div>
        ${notes.length ? `<p class="feed-channel-note">${notes.map((n) => `<span>${esc(n)}</span>`).join(' · ')}</p>` : ''}
        <div class="feed-videos">${
          videos || '<p class="form-hint">아직 불러온 영상이 없어요. 새로고침을 눌러 보세요.</p>'
        }</div>
        ${moreButton}
      </section>`;
    })
    .join('');
}

function mapFeedItems(items) {
  return (items || []).map((it) => ({
    id: it.id,
    title: it.title || '',
    author: it.author || '',
    thumbnail: it.thumbnail || thumbnailUrl(it.id),
    publishedAt: it.publishedAt || '',
    isShort: Boolean(it.isShort),
  }));
}

/** Merge fresh RSS entries with videos already loaded (API pages) on the channel. */
function mergeChannelVideos(channel, rssItems) {
  const mapped = mapFeedItems(rssItems);
  const seen = new Set(mapped.map((v) => v.id));
  const kept = (channel.videos || []).filter((v) => !seen.has(v.id));
  channel.videos = [...mapped, ...kept].slice(0, 500);
}

async function fetchAndStoreChannel({ channelId, title = '', handle = '', input = '', apiKey = '', preferApi = false }) {
  const feed = await fetchChannelFeed(channelId, {
    proxyUrl: data.settings.searchProxyUrl,
    apiKey,
    preferApi,
  });
  const now = Date.now();
  let channel = data.feed.channels.find((c) => c.channelId === channelId);
  if (!channel) {
    channel = {
      id: uid('channel'),
      channelId,
      input,
      title: title || feed.title || '',
      handle,
      thumbnail: '',
      addedAt: now,
      lastFetchedAt: now,
      videos: [],
      apiLoaded: Boolean(feed.apiLoaded),
      apiNextPageToken: feed.nextPageToken || '',
    };
    data.feed.channels.unshift(channel);
  }
  if (!channel.title) channel.title = feed.title || title || channel.handle || channelId;
  if (handle && !channel.handle) channel.handle = handle;
  if (input) channel.input = input;
  if (feed.apiLoaded) {
    channel.apiLoaded = true;
    if (feed.nextPageToken) channel.apiNextPageToken = feed.nextPageToken;
  }
  if (channel.apiLoaded) mergeChannelVideos(channel, feed.items);
  else channel.videos = mapFeedItems(feed.items);
  channel.lastFetchedAt = now;
  persistNow();
  return { channel, feed };
}

function channelFeedCounts(feed) {
  const items = feed?.items || [];
  const shorts = items.filter((it) => it.isShort).length;
  return { total: items.length, shorts, regular: items.length - shorts };
}

async function refreshFeedChannel(channelId) {
  const channel = data.feed.channels.find((c) => c.channelId === channelId);
  if (!channel) return false;
  const apiKey = String(data.settings.apiKey || '').trim();
  const feed = await fetchChannelFeed(channelId, { proxyUrl: data.settings.searchProxyUrl, apiKey });
  const wasApi = Boolean(channel.apiLoaded);
  if (feed.apiLoaded) {
    channel.apiLoaded = true;
    if (feed.nextPageToken) channel.apiNextPageToken = feed.nextPageToken;
  }
  if (wasApi || feed.apiLoaded) mergeChannelVideos(channel, feed.items);
  else channel.videos = mapFeedItems(feed.items);
  if (!channel.title) channel.title = feed.title || channel.channelId;
  channel.lastFetchedAt = Date.now();
  persistNow();
  return true;
}

async function loadChannelAllVideos(channelId, { append = false } = {}) {
  const channel = data.feed.channels.find((c) => c.channelId === channelId);
  if (!channel) return;
  if (feedBusy) return;
  const apiKey = String(data.settings.apiKey || '').trim();
  if (!apiKey) {
    setFeedStatus(
      tr(
        'YouTube Data API 키가 없어요. 설정 탭의 YouTube Data API v3 키에 무료 키를 넣으면 채널 전체 목록을 50개씩 불러올 수 있어요. 지금은 [전체 연속 재생]으로 바로 이어 볼 수 있어요.'
      ),
      'error'
    );
    return;
  }
  const playlistId = uploadsPlaylistId(channel.channelId);
  if (!playlistId) {
    setFeedStatus(tr('채널의 업로드 재생목록을 찾지 못했어요.'), 'error');
    return;
  }
  feedBusy = true;
  setFeedStatus(tr(append ? '다음 50개를 불러오는 중…' : '채널 전체 목록을 불러오는 중…'));
  try {
    const pageToken = append ? channel.apiNextPageToken || '' : '';
    const page = await fetchChannelUploadsPage(playlistId, { apiKey, pageToken });
    const mapped = page.items.map((it) => ({ ...it, author: it.author || channel.title || '' }));
    if (append) {
      const seen = new Set((channel.videos || []).map((v) => v.id));
      const added = mapped.filter((it) => !seen.has(it.id));
      channel.videos = [...(channel.videos || []), ...added].slice(0, 500);
    } else {
      const previousShort = new Map((channel.videos || []).filter((v) => v.isShort).map((v) => [v.id, true]));
      channel.videos = mapped.map((it) => (previousShort.has(it.id) ? { ...it, isShort: true } : it)).slice(0, 500);
    }
    channel.apiLoaded = true;
    channel.apiNextPageToken = page.nextPageToken || '';
    channel.lastFetchedAt = Date.now();
    persistNow();
    renderFeed();
    const tail = channel.apiNextPageToken
      ? ` · ${tr('더 불러올 수 있어요')}`
      : ` · ${tr('전체 목록 끝')}`;
    setFeedStatus(tr('{0} · {1}개 불러왔어요{2}', [channel.title || channel.channelId, channel.videos.length, tail]), 'success');
  } catch (error) {
    setFeedStatus(error?.message || tr('전체 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'), 'error');
  } finally {
    feedBusy = false;
  }
}

function setFeedBusyUi(busy) {
  if (els.feedAddBtn) els.feedAddBtn.disabled = busy;
  if (els.feedImportBtn) els.feedImportBtn.disabled = busy;
}

function autosizeFeedInput() {
  const el = els.feedInput;
  if (!el) return;
  el.style.height = 'auto';
  const next = Math.min(Math.max(el.scrollHeight || 48, 48), 168);
  el.style.height = `${next}px`;
  el.style.overflowY = el.scrollHeight > 168 ? 'auto' : 'hidden';
}

/** One channel: resolve → fetch → store. Throws Error with the precise cause. */
async function registerChannelEntry(rawInput, { refreshDuplicate = true } = {}) {
  const raw = String(rawInput || '').trim();
  const apiKey = String(data.settings.apiKey || '').trim();
  const resolved = await resolveChannel(raw, { proxyUrl: data.settings.searchProxyUrl, apiKey });
  const existing = data.feed.channels.find((c) => c.channelId === resolved.channelId);
  if (existing) {
    if (refreshDuplicate) {
      await refreshFeedChannel(resolved.channelId);
      renderFeed();
    }
    return { status: 'duplicate', channel: existing, title: existing.title || existing.channelId };
  }
  const { channel, feed } = await fetchAndStoreChannel({
    channelId: resolved.channelId,
    title: resolved.title,
    handle: resolved.handle || parseChannelReference(raw)?.handle || '',
    input: raw,
    apiKey,
    preferApi: Boolean(apiKey),
  });
  renderFeed();
  return { status: 'added', channel, feed };
}

async function addChannelFromInput(rawInput) {
  if (feedBusy) return false;
  const raw = String(rawInput || '').trim();
  if (!raw) {
    toast('채널 주소나 @핸들을 입력해 주세요.', { duration: 2000 });
    return false;
  }
  feedBusy = true;
  setFeedBusyUi(true);
  setFeedStatus('채널을 확인하고 최신 영상을 불러오는 중…');
  try {
    const result = await registerChannelEntry(raw);
    if (result.status === 'duplicate') {
      setFeedStatus(
        tr('이미 등록된 채널이에요. 최신 영상으로 새로고침했어요. ({0})', [result.title]),
        'success'
      );
      return true;
    }
    const { channel, feed } = result;
    const counts = channelFeedCounts(feed);
    if (feed?.apiLoaded) {
      setFeedStatus(
        tr("'{0}' 채널을 등록했어요 · 내 YouTube API 키로 영상 {1}개를 불러왔어요.", [
          channel.title || channel.channelId,
          counts.total,
        ]),
        'success'
      );
    } else {
      const hidden = data.settings.feedIncludeShorts ? 0 : counts.shorts;
      const shown = data.settings.feedIncludeShorts ? counts.total : counts.regular;
      const suffix = hidden ? ` · ${tr('쇼츠 {0}개 숨김', [hidden])}` : '';
      setFeedStatus(
        `${tr("'{0}' 채널을 등록했어요 · 새 영상 {1}개{2}", [channel.title || channel.channelId, shown, suffix])} · ${tr(
          'RSS는 YouTube 정책상 최신 {0}개까지만 제공돼요. [전체 연속 재생]으로 채널 전체를 이어 볼 수 있어요.',
          [counts.total]
        )}`,
        'success'
      );
    }
    toast('구독 채널을 추가했어요.', { type: 'success', duration: 2400 });
    return true;
  } catch (error) {
    setFeedStatus(error?.message || tr('채널을 불러오지 못했어요.'), 'error');
    return false;
  } finally {
    feedBusy = false;
    setFeedBusyUi(false);
  }
}

/** Register several channels pasted at once (newline / comma / CSV / OPML). */
async function addChannelsFromInput(rawInput) {
  if (feedBusy) return false;
  const entries = parseBulkChannelInput(rawInput);
  if (!entries.length) {
    const raw = String(rawInput || '').trim();
    if (!raw) {
      toast('채널 주소나 @핸들을 입력해 주세요.', { duration: 2000 });
      return false;
    }
    setFeedStatus(
      tr('채널 주소를 알아보지 못했어요. @핸들, https://youtube.com/@핸들, 또는 UC로 시작하는 채널 ID를 넣어 주세요.'),
      'error'
    );
    return false;
  }
  if (entries.length === 1) return addChannelFromInput(entries[0].input);

  feedBusy = true;
  setFeedBusyUi(true);
  const out = { added: [], duplicate: [], failed: [] };
  try {
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const label = entry.input.length > 44 ? `${entry.input.slice(0, 44)}…` : entry.input;
      setFeedStatus(tr('{0}/{1} 등록 중… ({2})', [i + 1, entries.length, label]));
      try {
        const result = await registerChannelEntry(entry.input, { refreshDuplicate: false });
        if (result.status === 'duplicate') out.duplicate.push(result.title || entry.input);
        else out.added.push(result.channel.title || entry.input);
      } catch (error) {
        out.failed.push({ input: entry.input, reason: error?.message || tr('채널을 불러오지 못했어요.') });
      }
      if (i < entries.length - 1) await new Promise((resolve) => setTimeout(resolve, 250));
    }
  } finally {
    feedBusy = false;
    setFeedBusyUi(false);
  }
  renderFeed();
  const parts = [];
  if (out.added.length) parts.push(tr('{0}개 등록 성공', [out.added.length]));
  if (out.duplicate.length) parts.push(tr('{0}개 이미 등록됨', [out.duplicate.length]));
  if (out.failed.length) parts.push(tr('{0}개 실패', [out.failed.length]));
  const lines = [tr('일괄 등록 결과 · {0}', [parts.join(' · ')])];
  if (out.added.length) lines.push(`✅ ${out.added.join(', ')}`);
  if (out.duplicate.length) lines.push(`↻ ${out.duplicate.join(', ')}`);
  for (const f of out.failed) lines.push(`⚠️ ${f.input} — ${f.reason}`);
  setFeedStatus(lines.join('\n'), out.failed.length ? 'error' : 'success');
  toast(lines[0], { type: out.failed.length ? 'warn' : 'success', duration: 3400 });
  if (els.feedInput) {
    els.feedInput.value = out.failed.map((f) => f.input).join('\n');
    autosizeFeedInput();
  }
  return out.failed.length === 0;
}

/** Lightweight YouTube subscriptions.csv / OPML / TXT import → same bulk pipeline. */
async function importChannelListFile(file) {
  if (!file || feedBusy) return;
  let text = '';
  try {
    text = await file.text();
  } catch (error) {
    setFeedStatus(tr('파일을 읽지 못했어요.'), 'error');
    return;
  }
  const entries = parseBulkChannelInput(text);
  if (!entries.length) {
    setFeedStatus(
      tr('파일에서 채널 주소를 찾지 못했어요. YouTube 구독 CSV나 OPML 파일인지 확인해 주세요.'),
      'error'
    );
    return;
  }
  if (els.feedInput) els.feedInput.value = entries.map((e) => e.input).join('\n');
  autosizeFeedInput();
  toast(tr('파일에서 채널 {0}개를 찾았어요.', [entries.length]), { type: 'success', duration: 2600 });
  await addChannelsFromInput(els.feedInput.value);
}

async function refreshAllFeeds() {
  const channels = data.feed.channels || [];
  if (!channels.length) {
    toast('등록한 채널이 없어요. 먼저 채널을 추가해 주세요.', { duration: 2200 });
    return;
  }
  if (feedBusy) return;
  feedBusy = true;
  setFeedStatus('등록한 채널의 새 영상을 확인하는 중…');
  let okCount = 0;
  let failCount = 0;
  for (const channel of channels) {
    try {
      await refreshFeedChannel(channel.channelId);
      okCount += 1;
    } catch (error) {
      failCount += 1;
    }
  }
  renderFeed();
  feedBusy = false;
  setFeedStatus(
    failCount
      ? `${okCount}개 채널 업데이트 · ${failCount}개는 불러오지 못했어요.`
      : `${okCount}개 채널을 새로고침했어요.`,
    failCount ? 'error' : 'success'
  );
}

async function subscribeFromSearch(channelId, channelTitle) {
  if (!channelId) {
    toast('이 결과에는 채널 정보가 없어요.', { duration: 2200 });
    return;
  }
  if ((data.feed.channels || []).some((c) => c.channelId === channelId)) {
    switchTab('feed');
    return;
  }
  toast(`'${channelTitle || '채널'}' 구독 중…`, { duration: 1800 });
  try {
    const apiKey = String(data.settings.apiKey || '').trim();
    const { channel, feed } = await fetchAndStoreChannel({
      channelId,
      title: channelTitle,
      handle: '',
      input: channelTitle || channelId,
      apiKey,
      preferApi: Boolean(apiKey),
    });
    renderSearchResults();
    renderFeed();
    toast(`구독 채널에 추가했어요 · 새 영상 ${channelFeedCounts(feed).total}개`, {
      type: 'success',
      duration: 3200,
      actionLabel: '구독 채널 보기',
      onAction: () => switchTab('feed'),
    });
  } catch (error) {
    toast(error?.message || '채널 소식을 불러오지 못했어요.', { type: 'error', duration: 3200 });
  }
}

function findFeedItem(videoId) {
  for (const channel of data.feed.channels || []) {
    const item = (channel.videos || []).find((v) => v.id === videoId);
    if (item) return { channel, item };
  }
  return null;
}

function openFeedVideo(videoId, { play = true } = {}) {
  const found = findFeedItem(videoId);
  if (!found) return;
  const { channel, item } = found;
  const tag = channel.title || '구독 채널';
  if (play) {
    upsertLibraryItem({ ...item, author: item.author || channel.title }, { status: 'learning', tags: [tag] });
    persistNow();
    renderLibrary();
    renderSettingsStats();
    openVideo(videoId);
    return;
  }
  const { created } = upsertLibraryItem({ ...item, author: item.author || channel.title }, { status: 'todo', tags: [tag] });
  persistNow();
  renderFeed();
  renderLibrary();
  renderSettingsStats();
  toast(created ? '구독 채널에서 보관함(나중에 볼)에 저장했어요.' : '이미 보관함에 있어요.', {
    type: created ? 'success' : 'info',
    duration: 2400,
    actionLabel: '보관함',
    onAction: () => switchTab('library'),
  });
}

function openPlaylistDialog() {
  if (els.playlistStatus) {
    els.playlistStatus.textContent = '';
    els.playlistStatus.className = 'form-hint';
  }
  if (els.dlgPlaylist && !els.dlgPlaylist.open) els.dlgPlaylist.showModal();
  setTimeout(() => els.playlistUrl?.focus(), 40);
}

function parsePlaylistId(text) {
  const raw = String(text || '').trim();
  const m = raw.match(/[?&]list=([\w-]+)/) || raw.match(/^([\w-]{10,})$/);
  return m ? m[1] : '';
}

async function importPlaylist() {
  if (playlistBusy) return;
  const listId = parsePlaylistId(els.playlistUrl.value);
  const setStatus = (text, error = false) => {
    if (!els.playlistStatus) return;
    els.playlistStatus.textContent = text;
    els.playlistStatus.className = `form-hint${error ? ' is-error' : ''}`;
  };
  if (!listId) {
    setStatus('재생목록 주소에서 list= 값을 찾지 못했어요. 예: https://www.youtube.com/playlist?list=PL…', true);
    return;
  }
  playlistBusy = true;
  els.playlistImportBtn.disabled = true;
  setStatus('재생목록을 불러오는 중…');
  const settings = data.settings;
  let result = null;
  if (hasSearchAccess(settings)) {
    try {
      result = await fetchPlaylist(listId, {
        apiKey: settings.apiKey,
        proxyUrl: settings.searchProxyUrl,
        maxItems: 100,
      });
    } catch (error) {
      result = null;
    }
  }
  if (!result || !result.items?.length) {
    setStatus('YouTube API로 불러오지 못해 공개 Invidious 서버로 다시 시도 중…');
    try {
      result = await fetchPlaylistInvidious(listId);
    } catch (error) {
      const reason = hasSearchAccess(settings)
        ? '재생목록을 불러오지 못했어요. 잠시 후 다시 시도하거나 설정의 API 키·프록시를 확인해 주세요.'
        : '한 번에 불러오려면 설정에서 YouTube API 키 또는 검색 프록시 URL(workers/youtube-search-proxy.js)을 연결해 주세요. 공개 Invidious 서버도 지금은 응답하지 않아요.';
      setStatus(reason, true);
      els.playlistImportBtn.disabled = false;
      playlistBusy = false;
      return;
    }
  }
  const folderName = String(result.title || '재생목록').trim().slice(0, 24) || '재생목록';
  let folder = data.folders.find((f) => f.name.toLowerCase() === folderName.toLowerCase());
  if (!folder) {
    folder = { id: uid('folder'), name: folderName, createdAt: Date.now() };
    data.folders.push(folder);
  }
  let added = 0;
  let existed = 0;
  let shorts = 0;
  for (const item of result.items) {
    if (item.duration > 0 && item.duration <= 180) {
      shorts += 1;
      continue;
    }
    if (getVideo(item.id)) {
      existed += 1;
      continue;
    }
    upsertLibraryItem(item, { status: 'todo', folder: folder.name, tags: ['재생목록'] });
    added += 1;
  }
  persistNow();
  renderLibrary();
  renderSettings();
  renderSettingsStats();
  const parts = [`${added}개 영상을 보관함에 불러왔어요`];
  if (shorts) parts.push(`쇼츠 ${shorts}개 제외`);
  if (existed) parts.push(`이미 있던 영상 ${existed}개`);
  setStatus(`${parts.join(' · ')} — '${folderName}' 폴더에 담았어요.`, false);
  els.playlistImportBtn.disabled = false;
  playlistBusy = false;
  toast(`${added}개 영상을 보관함으로 가져왔어요.`, {
    type: 'success',
    duration: 3000,
    actionLabel: '보관함',
    onAction: () => switchTab('library'),
  });
  if (els.dlgPlaylist?.open) els.dlgPlaylist.close();
  switchTab('library');
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------
function getFilteredVideos() {
  let list = data.videos.slice();
  if (libFilter.status !== 'all') list = list.filter((video) => video.status === libFilter.status);
  if (libFilter.folder !== 'all') {
    if (libFilter.folder === '__none__') list = list.filter((video) => !video.folder);
    else list = list.filter((video) => video.folder === libFilter.folder);
  }
  if (libFilter.tag) list = list.filter((video) => (video.tags || []).includes(libFilter.tag));
  if (libFilter.query) {
    const query = libFilter.query.toLowerCase();
    list = list.filter((video) => {
      const haystack = [
        video.title,
        video.author,
        video.folder || '',
        ...(video.tags || []),
        ...(video.notes || []).map((note) => note.text),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }
  list.sort(
    (a, b) =>
      Math.max(b.lastWatchedAt || 0, b.updatedAt || 0) -
      Math.max(a.lastWatchedAt || 0, a.updatedAt || 0)
  );
  return list;
}

function videoCardHtml(video) {
  const title = video.title || `YouTube 영상 ${video.id}`;
  const progress =
    video.duration > 0 && video.lastPosition > 5
      ? clamp(Math.round((video.lastPosition / video.duration) * 100), 0, 100)
      : 0;
  const tags = video.tags || [];
  const noteCount = video.notes?.length || 0;
  return `<article class="lib-card" data-video-id="${esc(video.id)}" tabindex="0" role="button" aria-label="${esc(title)} 시청하기">
    <div class="lib-thumb">
      <img src="${esc(video.thumbnail || thumbnailUrl(video.id))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">
      ${progress ? `<div class="thumb-progress" aria-hidden="true"><span style="width:${progress}%"></span></div>` : ''}
      ${video.embedBlocked ? `<span class="thumb-badge">임베드 불가</span>` : ''}
    </div>
    <div class="lib-body">
      <h3 class="lib-title">${esc(title)}</h3>
      <p class="lib-author">${esc(video.author || '채널 정보 없음')}</p>
      <div class="lib-chips">
        <span class="chip chip-${esc(video.status)}">${esc(STATUS_LABEL[video.status] || video.status)}</span>
        ${video.folder ? `<span class="chip chip-folder">${icon('folder', 'ic-xs')}${esc(video.folder)}</span>` : ''}
        ${tags
          .slice(0, 2)
          .map((tag) => `<span class="chip chip-tag">#${esc(tag)}</span>`)
          .join('')}
        ${tags.length > 2 ? `<span class="chip chip-more">+${tags.length - 2}</span>` : ''}
      </div>
      <p class="lib-meta">${noteCount ? `${icon('note', 'ic-xs')} <span>${esc(tr('메모 {0}', [noteCount]))}</span>` : `<span>${esc(tr('메모 없음'))}</span>`}${
        video.lastWatchedAt
          ? ` · <span>${esc(tr('{0} 시청', [tr(formatRelativeDate(video.lastWatchedAt))]))}</span>`
          : ''
      }</p>
    </div>
    <button type="button" class="icon-btn icon-btn-ghost lib-more" data-action="edit-video" data-video-id="${esc(video.id)}" aria-label="${esc(title)} 관리">${icon('edit')}</button>
  </article>`;
}

function renderLibrary() {
  if (!els.viewLibrary) return;
  const stats = countStats(data);
  els.librarySummary.textContent = stats.videos
    ? `영상 ${stats.videos} · 메모 ${stats.notes} · 폴더 ${stats.folders}`
    : '저장한 영상과 메모를 한곳에서';

  const counts = { all: data.videos.length, todo: 0, learning: 0, done: 0 };
  for (const video of data.videos) counts[video.status] = (counts[video.status] || 0) + 1;
  $$('.seg-count', els.statusSeg).forEach((el) => {
    el.textContent = String(counts[el.dataset.count] ?? 0);
  });
  updateSegActive(els.statusSeg, 'status', libFilter.status);

  // Folder select
  const folderCounts = new Map();
  let unfiled = 0;
  for (const video of data.videos) {
    if (video.folder) folderCounts.set(video.folder, (folderCounts.get(video.folder) || 0) + 1);
    else unfiled += 1;
  }
  const folderOptions = ['<option value="all">모든 폴더</option>'];
  if (unfiled > 0) folderOptions.push(`<option value="__none__">폴더 없음 (${unfiled})</option>`);
  for (const folder of data.folders) {
    folderOptions.push(
      `<option value="${esc(folder.name)}">${esc(folder.name)} (${folderCounts.get(folder.name) || 0})</option>`
    );
  }
  if (
    libFilter.folder !== 'all' &&
    libFilter.folder !== '__none__' &&
    !data.folders.some((folder) => folder.name === libFilter.folder)
  ) {
    libFilter.folder = 'all';
  }
  els.libFolder.innerHTML = folderOptions.join('');
  els.libFolder.value = libFilter.folder;

  // Tag filter chips
  const tagCounts = new Map();
  for (const video of data.videos) {
    for (const tag of video.tags || []) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
  }
  let tags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'))
    .slice(0, 12)
    .map(([tag]) => tag);
  if (libFilter.tag && !tags.includes(libFilter.tag)) tags = [libFilter.tag, ...tags];
  els.libTags.hidden = tags.length === 0;
  els.libTags.innerHTML = tags.length
    ? [
        `<button type="button" class="chip-btn ${libFilter.tag === null ? 'active' : ''}" data-tag-filter="__all__">태그 전체</button>`,
        ...tags.map(
          (tag) =>
            `<button type="button" class="chip-btn ${
              libFilter.tag === tag ? 'active' : ''
            }" data-tag-filter="${esc(tag)}">#${esc(tag)} <span class="chip-count">${
              tagCounts.get(tag) || 0
            }</span></button>`
        ),
      ].join('')
    : '';

  // List
  const list = getFilteredVideos();
  els.libraryList.innerHTML = list.map(videoCardHtml).join('');
  els.libraryEmpty.hidden = list.length > 0;
  if (list.length === 0) {
    if (data.videos.length === 0) {
      els.libraryEmptyTitle.textContent = '보관함이 비어 있어요';
      els.libraryEmptyDesc.textContent =
        '유튜브 링크를 붙여넣거나 공유로 열어 영상을 추가해 보세요.';
      els.libraryEmptyAdd.hidden = false;
    } else {
      els.libraryEmptyTitle.textContent = '조건에 맞는 영상이 없어요';
      els.libraryEmptyDesc.textContent =
        '다른 상태나 폴더, 검색어로 찾아보거나 필터를 바꿔 보세요.';
      els.libraryEmptyAdd.hidden = true;
    }
  }
}

function populateFolderSelect(select, selectedName = '', includeNew = false) {
  if (!select) return;
  const options = ['<option value="">폴더 없음</option>'];
  for (const folder of data.folders) {
    options.push(`<option value="${esc(folder.name)}">${esc(folder.name)}</option>`);
  }
  if (includeNew) options.push('<option value="__new__">＋ 새 폴더 만들기…</option>');
  select.innerHTML = options.join('');
  const exists =
    selectedName &&
    (selectedName === '__new__' || data.folders.some((folder) => folder.name === selectedName));
  select.value = exists ? selectedName : '';
}

function openVideoSheet(videoId) {
  const video = getVideo(videoId);
  if (!video) return;
  editingVideoId = videoId;
  sheetStatus = video.status;

  els.videoSheetName.textContent = video.title || `YouTube 영상 ${video.id}`;
  updateSegActive(els.videoStatusSeg, 'vstatus', sheetStatus);
  populateFolderSelect(els.videoFolder, video.folder || '', true);
  els.videoFolderNew.value = '';
  els.videoFolderNew.hidden = true;
  els.videoTags.value = (video.tags || []).join(', ');
  renderTagSuggest(video);

  const noteCount = video.notes?.length || 0;
  const watched = video.lastWatchedAt
    ? tr('마지막 시청 {0}', [tr(formatRelativeDate(video.lastWatchedAt))])
    : tr('아직 시청 전');
  const duration = video.duration > 0 ? ` · ${tr('길이 {0}', [formatTime(video.duration)])}` : '';
  const paused = video.lastPosition > 5 ? ` · ${tr('{0}에서 멈춤', [formatTime(video.lastPosition)])}` : '';
  els.videoSheetMeta.textContent = `${tr('메모 {0}개', [noteCount])} · ${watched}${duration}${paused}`;

  els.dlgVideo.showModal();
}

function renderTagSuggest(video) {
  const current = new Set(normalizeTags(els.videoTags.value).map((tag) => tag.toLowerCase()));
  const counts = new Map();
  for (const other of data.videos) {
    for (const tag of other.tags || []) {
      if (current.has(tag.toLowerCase())) continue;
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  const suggestions = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([tag]) => tag);
  els.videoTagSuggest.innerHTML = suggestions.length
    ? [
        `<span class="suggest-label">자주 쓰는 태그</span>`,
        ...suggestions.map(
          (tag) =>
            `<button type="button" class="chip-btn chip-btn-sm" data-tag-suggest="${esc(tag)}">+ ${esc(
              tag
            )}</button>`
        ),
      ].join('')
    : '';
}

function saveVideoSheet() {
  const video = getVideo(editingVideoId);
  if (!video) {
    els.dlgVideo.close();
    return;
  }
  let folderValue = els.videoFolder.value;
  if (folderValue === '__new__') {
    const newName = els.videoFolderNew.value.trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!newName) {
      els.videoFolderNew.focus();
      toast('새 폴더 이름을 입력해 주세요.', { duration: 2000 });
      return;
    }
    let folder = data.folders.find(
      (item) => item.name.toLowerCase() === newName.toLowerCase()
    );
    if (!folder) {
      folder = { id: uid('folder'), name: newName, createdAt: Date.now() };
      data.folders.push(folder);
    }
    folderValue = folder.name;
  }
  video.status = sheetStatus;
  video.folder = folderValue || null;
  video.tags = normalizeTags(els.videoTags.value);
  video.updatedAt = Date.now();
  persistNow();
  els.dlgVideo.close();
  if (currentVideoId === video.id) renderPlayerMeta();
  renderLibrary();
  renderRecent();
  renderSettingsStats();
  toast('변경사항을 저장했어요.', { type: 'success', duration: 2000 });
}

async function deleteVideoFromLibrary(videoId) {
  const video = getVideo(videoId);
  if (!video) return;
  const noteCount = video.notes?.length || 0;
  const ok = await confirmDialog({
    title: '보관함에서 삭제할까요?',
    message: `'${video.title || `YouTube 영상 ${video.id}`}' 영상과 시간 표시 메모 ${noteCount}개가 이 기기에서 삭제돼요.`,
    confirmLabel: '삭제',
    danger: true,
  });
  if (!ok) return;

  const index = data.videos.findIndex((item) => item.id === videoId);
  if (index < 0) return;
  const snapshot = JSON.parse(JSON.stringify(video));
  data.videos.splice(index, 1);
  if (data.lastVideoId === videoId) data.lastVideoId = null;
  persistNow();
  if (els.dlgVideo.open) els.dlgVideo.close();

  const wasCurrent = currentVideoId === videoId;
  if (wasCurrent) backToHome();
  renderLibrary();
  renderRecent();
  renderSettingsStats();

  toast('보관함에서 삭제했어요.', {
    duration: 6000,
    actionLabel: '되돌리기',
    onAction: () => {
      if (getVideo(videoId)) return;
      data.videos.splice(Math.min(index, data.videos.length), 0, snapshot);
      persistNow();
      renderLibrary();
      renderRecent();
      renderSettingsStats();
      toast('삭제를 되돌렸어요.', { type: 'success', duration: 2000 });
    },
  });
}

// ---------------------------------------------------------------------------
// Add-by-link dialog
// ---------------------------------------------------------------------------
function updateAddUrlPreview() {
  const text = els.addUrl.value.trim();
  if (!text) {
    els.addUrlPreview.hidden = true;
    return;
  }
  const info = extractVideoInfo(text);
  els.addUrlPreview.hidden = false;
  if (info) {
    els.addUrlPreview.className = 'form-hint is-ok';
    els.addUrlPreview.textContent = `✓ 유튜브 영상 인식됨 · ID ${info.videoId}${
      info.startTime ? ` · ${formatTime(info.startTime)}부터` : ''
    }`;
  } else if (/playlist\?|list=/.test(text)) {
    els.addUrlPreview.className = 'form-hint is-error';
    els.addUrlPreview.textContent = '재생목록 링크는 지원하지 않아요. 영상 하나의 링크를 넣어 주세요.';
  } else {
    els.addUrlPreview.className = 'form-hint is-error';
    els.addUrlPreview.textContent = '유튜브 영상 링크를 찾지 못했어요.';
  }
}

function openAddDialog() {
  els.addUrl.value = '';
  els.addUrlPreview.hidden = true;
  addStatus = 'todo';
  updateSegActive(els.addStatusSeg, 'astatus', addStatus);
  populateFolderSelect(els.addFolder, '', false);
  els.addTags.value = '';
  setAddBusy(false);
  els.dlgAdd.showModal();
  setTimeout(() => els.addUrl.focus(), 50);
}

function setAddBusy(busy) {
  els.addSaveBtn.disabled = busy;
  els.addAndWatchBtn.disabled = busy;
  els.addSaveBtn.textContent = busy ? '불러오는 중…' : '보관함에 추가';
}

async function submitAdd(watchNow) {
  const text = els.addUrl.value.trim();
  const info = extractVideoInfo(text);
  if (!info) {
    els.addUrlPreview.hidden = false;
    els.addUrlPreview.className = 'form-hint is-error';
    els.addUrlPreview.textContent = '유튜브 영상 링크를 찾지 못했어요. watch, youtu.be, shorts, live 링크를 붙여넣어 주세요.';
    els.addUrl.focus();
    return;
  }
  const id = info.videoId;
  const existing = getVideo(id);
  if (existing) {
    els.dlgAdd.close();
    if (watchNow) openVideo(id, { startTime: info.startTime });
    else {
      toast('이미 보관함에 있는 영상이에요.', { duration: 2200 });
      openVideoSheet(id);
    }
    return;
  }

  setAddBusy(true);
  els.addUrlPreview.hidden = false;
  els.addUrlPreview.className = 'form-hint';
  els.addUrlPreview.textContent = '영상 정보를 불러오는 중…';

  let meta = null;
  try {
    meta = await fetchOEmbed(id);
  } catch (error) {
    meta = null;
  }
  setAddBusy(false);

  let video = getVideo(id);
  if (!video) {
    video = createVideoRecord(id, {
      title: meta?.title || `YouTube 영상 ${id}`,
      author: meta?.author || '',
      thumbnail: meta?.thumbnail || thumbnailUrl(id, 'hqdefault'),
      status: addStatus,
      folder: els.addFolder.value || null,
      tags: normalizeTags(els.addTags.value),
      metaLoaded: Boolean(meta),
    });
    data.videos.unshift(video);
    data.lastVideoId = id;
    persistNow();
  }
  els.dlgAdd.close();
  renderLibrary();
  renderRecent();
  renderSettingsStats();

  if (watchNow) {
    openVideo(id, { startTime: info.startTime });
  } else {
    toast('보관함에 추가했어요.', {
      type: 'success',
      duration: 2600,
      actionLabel: '바로 보기',
      onAction: () => openVideo(id),
    });
  }
}

// ---------------------------------------------------------------------------
// Folder manager
// ---------------------------------------------------------------------------
function renderFolderList() {
  const counts = new Map();
  for (const video of data.videos) {
    if (video.folder) counts.set(video.folder, (counts.get(video.folder) || 0) + 1);
  }
  if (data.folders.length === 0) {
    els.folderList.innerHTML = '<li class="folder-empty">아직 폴더가 없어요. 위에서 첫 폴더를 만들어 보세요.</li>';
    return;
  }
  els.folderList.innerHTML = data.folders
    .map((folder) => {
      const count = counts.get(folder.name) || 0;
      if (folderEditingId === folder.id) {
        return `<li class="folder-item" data-folder-id="${esc(folder.id)}">
          <input type="text" class="text-input folder-rename-input" value="${esc(
            folder.name
          )}" maxlength="24" aria-label="폴더 이름">
          <button type="button" class="icon-btn" data-folder-action="save-rename" aria-label="이름 저장">${icon('check')}</button>
          <button type="button" class="icon-btn" data-folder-action="cancel-rename" aria-label="취소">${icon('close')}</button>
        </li>`;
      }
      return `<li class="folder-item" data-folder-id="${esc(folder.id)}">
        <span class="folder-item-info">${icon('folder', 'ic-sm')}<strong>${esc(
        folder.name
      )}</strong><small>영상 ${count}개</small></span>
        <button type="button" class="icon-btn icon-btn-ghost" data-folder-action="rename" aria-label="${esc(
          folder.name
        )} 이름 변경">${icon('edit')}</button>
        <button type="button" class="icon-btn icon-btn-ghost" data-folder-action="delete" aria-label="${esc(
          folder.name
        )} 삭제">${icon('trash')}</button>
      </li>`;
    })
    .join('');
}

function openFolderDialog() {
  folderEditingId = null;
  els.folderNewName.value = '';
  renderFolderList();
  els.dlgFolder.showModal();
  setTimeout(() => els.folderNewName.focus(), 50);
}

function addFolderFromForm() {
  const name = els.folderNewName.value.trim().replace(/\s+/g, ' ').slice(0, 24);
  if (!name) {
    els.folderNewName.focus();
    toast('폴더 이름을 입력해 주세요.', { duration: 2000 });
    return;
  }
  if (data.folders.some((folder) => folder.name.toLowerCase() === name.toLowerCase())) {
    toast('같은 이름의 폴더가 이미 있어요.', { type: 'warn', duration: 2200 });
    els.folderNewName.select();
    return;
  }
  data.folders.push({ id: uid('folder'), name, createdAt: Date.now() });
  persistNow();
  els.folderNewName.value = '';
  renderFolderList();
  renderLibrary();
  renderSettingsStats();
  toast(`'${name}' 폴더를 만들었어요.`, { type: 'success', duration: 2000 });
}

async function handleFolderAction(action, folderId) {
  const folder = data.folders.find((item) => item.id === folderId);
  if (!folder) return;

  if (action === 'rename') {
    folderEditingId = folderId;
    renderFolderList();
    const input = els.folderList.querySelector('.folder-rename-input');
    if (input) {
      input.focus();
      input.select();
    }
    return;
  }
  if (action === 'cancel-rename') {
    folderEditingId = null;
    renderFolderList();
    return;
  }
  if (action === 'save-rename') {
    const input = els.folderList.querySelector('.folder-rename-input');
    const newName = (input?.value || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!newName) {
      toast('폴더 이름을 입력해 주세요.', { duration: 2000 });
      return;
    }
    if (
      newName.toLowerCase() !== folder.name.toLowerCase() &&
      data.folders.some((item) => item.name.toLowerCase() === newName.toLowerCase())
    ) {
      toast('같은 이름의 폴더가 이미 있어요.', { type: 'warn', duration: 2200 });
      return;
    }
    const oldName = folder.name;
    if (newName !== oldName) {
      folder.name = newName;
      for (const video of data.videos) {
        if (video.folder === oldName) {
          video.folder = newName;
          video.updatedAt = Date.now();
        }
      }
      if (libFilter.folder === oldName) libFilter.folder = newName;
      if (libFilter.tag === null) {
        /* no-op */
      }
      persistNow();
      if (currentVideoId) renderPlayerMeta();
      renderLibrary();
      renderRecent();
      toast('폴더 이름을 바꿨어요.', { type: 'success', duration: 2000 });
    }
    folderEditingId = null;
    renderFolderList();
    return;
  }
  if (action === 'delete') {
    const count = data.videos.filter((video) => video.folder === folder.name).length;
    const ok = await confirmDialog({
      title: `'${folder.name}' 폴더를 삭제할까요?`,
      message: `영상 ${count}개는 보관함에 그대로 남고, 폴더 지정만 해제돼요.`,
      confirmLabel: '폴더 삭제',
      danger: true,
    });
    if (!ok) return;
    data.folders = data.folders.filter((item) => item.id !== folder.id);
    for (const video of data.videos) {
      if (video.folder === folder.name) {
        video.folder = null;
        video.updatedAt = Date.now();
      }
    }
    if (libFilter.folder === folder.name) libFilter.folder = 'all';
    persistNow();
    renderFolderList();
    if (els.dlgVideo.open) {
      const edited = getVideo(editingVideoId);
      populateFolderSelect(els.videoFolder, edited?.folder || '', true);
    }
    if (currentVideoId) renderPlayerMeta();
    renderLibrary();
    renderRecent();
    renderSettingsStats();
    toast(`'${folder.name}' 폴더를 삭제했어요.`, { duration: 2200 });
  }
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------
function syncSearchLengthAvailability() {
  const shortOption = els.searchLength.querySelector('option[value="short"]');
  const excludeShorts = els.searchExcludeShorts.checked;
  if (shortOption) {
    shortOption.disabled = excludeShorts;
    shortOption.textContent = excludeShorts ? '4분 미만 (쇼츠 제외 중)' : '4분 미만';
  }
  if (excludeShorts && els.searchLength.value === 'short') {
    els.searchLength.value = 'any';
    data.settings.search.length = 'any';
  }
}

function saveSearchOptions() {
  data.settings.search = {
    excludeShorts: els.searchExcludeShorts.checked,
    length: els.searchLength.value,
    order: els.searchOrder.value,
  };
  persistNow();
}

function renderSearchView() {
  if (!els.viewSearch) return;
  const hasAccess = hasSearchAccess(data.settings);
  // The guide is informational; the search form is ALWAYS usable —
  // without a key/proxy the app still tries public Invidious / Piped instances.
  els.searchNoKey && (els.searchNoKey.hidden = true);
  els.searchReady.hidden = false;
  if (els.searchKeylessNote) els.searchKeylessNote.hidden = hasAccess;

  els.searchExcludeShorts.checked = data.settings.search.excludeShorts;
  els.searchLength.value = data.settings.search.length;
  els.searchOrder.value = data.settings.search.order;
  syncSearchLengthAvailability();
  renderSearchResults();
}

function resultCardHtml(item) {
  const saved = Boolean(getVideo(item.id));
  const subscribed = Boolean(item.channelId && (data.feed.channels || []).some((c) => c.channelId === item.channelId));
  return `<article class="result-card" data-video-id="${esc(item.id)}" tabindex="0" role="button" aria-label="${esc(
    item.title
  )} 열기">
    <div class="result-thumb">
      <img src="${esc(item.thumbnail || thumbnailUrl(item.id))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">
      ${item.duration > 0 ? `<span class="duration-badge">${esc(formatTime(item.duration))}</span>` : ''}
    </div>
    <div class="result-body">
      <h3 class="result-title">${esc(item.title)}</h3>
      <p class="result-author">${esc(item.author || '채널 정보 없음')}</p>
      ${
        item.channelId
          ? `<button type="button" class="result-sub ${subscribed ? 'is-saved' : ''}" data-action="subscribe-channel" data-channel-id="${esc(
              item.channelId
            )}" data-channel-title="${esc(item.author || '')}" aria-label="${esc(
              item.author || '채널'
            )} 구독">${subscribed ? '구독 중 ✓' : '+ 구독'}</button>`
          : ''
      }
    </div>
    <button type="button" class="icon-btn icon-btn-ghost result-save ${
      saved ? 'is-saved' : ''
    }" data-action="save-result" data-video-id="${esc(item.id)}" aria-label="${
    saved ? '보관함에서 관리' : '나중에 볼로 저장'
  }">${icon(saved ? 'bookmark-check' : 'bookmark-plus')}</button>
  </article>`;
}

function renderSearchResults() {
  if (!els.searchReady || els.searchReady.hidden) return;
  const { loading, error, result, query, stale } = searchState;

  els.searchEmpty.hidden = true;
  els.searchError.hidden = true;

  if (loading) {
    els.searchMeta.hidden = false;
    els.searchMeta.innerHTML = '<span class="search-meta-text">검색 중…</span>';
    els.searchResults.innerHTML = Array.from({ length: 4 })
      .map(
        () => `<div class="result-card skel-card" aria-hidden="true">
          <div class="skel skel-thumb"></div>
          <div class="result-body">
            <div class="skel skel-line w80"></div>
            <div class="skel skel-line w55"></div>
            <div class="skel skel-line w30"></div>
          </div>
        </div>`
      )
      .join('');
    return;
  }

  if (error) {
    els.searchMeta.hidden = true;
    els.searchResults.innerHTML = '';
    els.searchError.hidden = false;
    els.searchErrorTitle.textContent = '검색하지 못했어요';
    els.searchErrorDesc.textContent = error.message || '잠시 후 다시 시도해 주세요.';
    els.searchErrorRetry.hidden = !['network', 'timeout', 'http', 'rate', 'unknown', 'parse', 'fallback'].includes(
      error.code
    );
    els.searchErrorKey.hidden = ![
      'no-key',
      'bad-key',
      'api-disabled',
      'referer',
      'forbidden',
      'quota',
      'fallback',
      'http',
      'network',
      'rate',
    ].includes(error.code);
    return;
  }

  if (!result) {
    els.searchMeta.hidden = true;
    els.searchResults.innerHTML = '';
    return;
  }

  const items = result.items || [];
  const parts = [`'${query}' 검색 결과 ${items.length}개`];
  if (result.shortsExcluded > 0) parts.push(`쇼츠 ${result.shortsExcluded}개 제외`);
  if (result.unavailableExcluded > 0) parts.push(`재생 불가 ${result.unavailableExcluded}개 제외`);
  if (stale) parts.push('옵션이 바뀌었어요 · 다시 검색해 주세요');
  const backendLabel = result.backendLabel
    ? `${result.backendLabel} 사용 중`
    : data.settings.apiKey
    ? '내 API 키 사용 중'
    : 'Worker 프록시 사용 중';
  els.searchMeta.hidden = false;
  els.searchMeta.innerHTML = `<span class="search-meta-text">${esc(parts.join(' · '))}</span><span class="search-meta-key">${esc(backendLabel)}</span>`;

  if (items.length === 0) {
    els.searchResults.innerHTML = '';
    els.searchEmpty.hidden = false;
    els.searchEmptyTitle.textContent = '검색 결과가 없어요';
    els.searchEmptyDesc.textContent =
      result.shortsExcluded > 0
        ? `쇼츠 ${result.shortsExcluded}개를 제외하고 남은 결과가 없어요. 필터를 넓히거나 다른 키워드로 검색해 보세요.`
        : '다른 키워드로 검색하거나 길이 필터를 넓혀 보세요.';
    return;
  }

  els.searchResults.innerHTML = items.map(resultCardHtml).join('');
}

async function runSearch() {
  const query = els.searchInput.value.trim();
  if (!query) {
    toast('검색어를 입력해 주세요.', { duration: 2000 });
    els.searchInput.focus();
    return;
  }
  saveSearchOptions();
  syncSearchLengthAvailability();
  saveSearchOptions();

  if (searchAbort) searchAbort.abort();
  const controller = new AbortController();
  searchAbort = controller;

  searchState = { loading: true, error: null, result: null, query, stale: false };
  renderSearchResults();

  try {
    const result = await searchYouTube({
      apiKey: data.settings.apiKey,
      proxyUrl: data.settings.searchProxyUrl,
      query,
      excludeShorts: data.settings.search.excludeShorts,
      length: data.settings.search.length,
      order: data.settings.search.order,
      signal: controller.signal,
    });
    if (searchAbort !== controller) return;
    searchState = { loading: false, error: null, result, query, stale: false };
  } catch (error) {
    if (error?.name === 'AbortError') return;
    if (searchAbort !== controller) return;
    const searchError =
      error instanceof SearchError
        ? error
        : new SearchError('검색 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.', 'unknown');
    searchState = { loading: false, error: searchError, result: null, query, stale: false };
  }
  searchAbort = null;
  renderSearchResults();
}

function addSearchResultToLibrary(videoId) {
  const item = searchState.result?.items.find((entry) => entry.id === videoId);
  if (!item) return;
  const existing = getVideo(videoId);
  if (existing) {
    openVideoSheet(videoId);
    return;
  }
  const now = Date.now();
  data.videos.unshift({
    id: item.id,
    title: item.title || '',
    author: item.author || '',
    thumbnail: item.thumbnail || thumbnailUrl(item.id),
    status: 'todo',
    folder: null,
    tags: [],
    notes: [],
    addedAt: now,
    updatedAt: now,
    lastWatchedAt: 0,
    lastPosition: 0,
    duration: item.duration || 0,
    embedBlocked: false,
    metaLoaded: true,
  });
  persistNow();
  renderSearchResults();
  renderLibrary();
  renderRecent();
  renderSettingsStats();
  toast('나중에 볼 영상으로 저장했어요.', {
    type: 'success',
    duration: 2600,
    actionLabel: '보관함',
    onAction: () => switchTab('library'),
  });
}

// ---------------------------------------------------------------------------
// API key
// ---------------------------------------------------------------------------
function toggleKeyVisibility(input, button) {
  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';
  button.textContent = showing ? '보기' : '숨기기';
  button.setAttribute('aria-label', showing ? 'API 키 보기' : 'API 키 숨기기');
}

function saveApiKey(raw, { closeModal = false } = {}) {
  const key = String(raw || '').trim();
  if (!key) {
    toast('API 키를 입력해 주세요.', { type: 'warn', duration: 2200 });
    return false;
  }
  if (/\s/.test(key)) {
    toast('API 키에 공백이 있어요. 다시 확인해 주세요.', { type: 'warn', duration: 2600 });
    return false;
  }
  if (key.length < 20) {
    toast('API 키가 너무 짧아요. 발급받은 키 전체를 붙여넣어 주세요.', { type: 'warn', duration: 2600 });
    return false;
  }
  data.settings.apiKey = key.slice(0, 200);
  persistNow();
  clearSearchCache();
  searchState = { loading: false, error: null, result: null, query: '', stale: false };
  if (closeModal && els.dlgApi.open) els.dlgApi.close();
  renderSettings();
  renderSearchView();
  toast('API 키를 저장했어요. 검색 탭에서 바로 사용할 수 있어요.', {
    type: 'success',
    duration: 2800,
  });
  return true;
}

function clearApiKey() {
  data.settings.apiKey = '';
  persistNow();
  clearSearchCache();
  searchState = { loading: false, error: null, result: null, query: '', stale: false };
  renderSettings();
  renderSearchView();
  toast('API 키를 삭제했어요.', { duration: 2200 });
}

function saveSearchProxy(raw) {
  const value = String(raw || '').trim();
  if (!value) {
    toast('프록시 URL을 입력해 주세요.', { type: 'warn', duration: 2200 });
    return false;
  }
  const normalized = normalizeProxyUrl(value);
  if (!normalized) {
    toast('https:// 로 시작하는 Worker 주소를 입력해 주세요.', { type: 'warn', duration: 2600 });
    return false;
  }
  data.settings.searchProxyUrl = normalized;
  persistNow();
  clearSearchCache();
  searchState = { loading: false, error: null, result: null, query: '', stale: false };
  renderSettings();
  renderSearchView();
  toast('프록시 URL을 저장했어요. 이제 API 키 없이도 검색할 수 있어요.', {
    type: 'success',
    duration: 2800,
  });
  return true;
}

function clearSearchProxy() {
  data.settings.searchProxyUrl = '';
  persistNow();
  clearSearchCache();
  searchState = { loading: false, error: null, result: null, query: '', stale: false };
  renderSettings();
  renderSearchView();
  toast('프록시 URL을 삭제했어요.', { duration: 2200 });
}

async function testSearchProxy() {
  const url = normalizeProxyUrl(els.settingsProxyUrl.value || data.settings.searchProxyUrl);
  if (!url) {
    toast('먼저 프록시 URL을 입력해 주세요.', { duration: 2200 });
    return;
  }
  toast('프록시 연결을 확인하는 중…', { duration: 1600 });
  try {
    const res = await fetch(`${url}/health`, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const info = await res.json();
    if (info && info.ok) {
      toast(
        info.hasKey
          ? '프록시 연결 성공 · Worker에 YT_API_KEY가 설정되어 있어요.'
          : '프록시는 응답하지만 YT_API_KEY 시크릿이 없어요. Worker 설정을 확인해 주세요.',
        { type: info.hasKey ? 'success' : 'warn', duration: 3600 }
      );
    } else {
      throw new Error('unexpected response');
    }
  } catch (error) {
    toast('프록시에 연결하지 못했어요. Worker 주소와 배포 상태를 확인해 주세요.', {
      type: 'error',
      duration: 3200,
    });
  }
}

function openApiDialog() {
  els.apiModalKey.value = data.settings.apiKey || '';
  els.apiModalKey.type = 'password';
  els.apiModalEye.textContent = '보기';
  els.dlgApi.showModal();
  setTimeout(() => els.apiModalKey.focus(), 50);
}

// ---------------------------------------------------------------------------
// Plans & legal (privacy / terms / YouTube API Services notice)
// ---------------------------------------------------------------------------
let legalTab = 'privacy';

function openPlansDialog() {
  if (els.dlgPlans && !els.dlgPlans.open) els.dlgPlans.showModal();
}

function setLegalTab(tab) {
  legalTab = ['privacy', 'terms', 'youtube'].includes(tab) ? tab : 'privacy';
  if (els.legalSeg) updateSegActive(els.legalSeg, 'legalTab', legalTab);
  $$('.legal-panel').forEach((panel) => {
    panel.hidden = panel.dataset.legalPanel !== legalTab;
  });
}

function openLegalDialog(tab = 'privacy') {
  setLegalTab(tab);
  if (els.dlgLegal && !els.dlgLegal.open) els.dlgLegal.showModal();
}

// ---------------------------------------------------------------------------
// v1.5.5 — Point rules box, Tutorial sheet, Exit confirmation & mini jumps
// ---------------------------------------------------------------------------
function renderPointRules() {
  const html = pointRulesHTML();
  if (els.dlgRwRules) els.dlgRwRules.innerHTML = html;
  const hallRules = document.getElementById('hall-point-rules');
  if (hallRules) hallRules.innerHTML = html;
}

function scrollToCard(card) {
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  card.classList.remove('pulse');
  void card.offsetWidth;
  card.classList.add('pulse');
}

function jumpToNotesCard() {
  scrollToCard(els.notesCard);
  if (els.noteInput) {
    try {
      els.noteInput.focus({ preventScroll: true });
    } catch (error) {
      els.noteInput.focus();
    }
  }
}

function openTutorialDialog() {
  if (!els.dlgTutorial) return;
  if (!els.dlgTutorial.open) els.dlgTutorial.showModal();
}

/** v1.6.0 — 문의하기 (구글 폼). window.CONTACT_FORM_URL 이 비어 있으면 가짜 주소를 열지 않고 안내만 보여준다. */
function openContactDialog() {
  const url = typeof window !== 'undefined' ? String(window.CONTACT_FORM_URL || '').trim() : '';
  if (/^https?:\/\//i.test(url)) {
    try {
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      location.href = url;
    }
    return;
  }
  if (els.dlgContact && !els.dlgContact.open) els.dlgContact.showModal();
}

function openExitDialog() {
  if (!els.dlgExit) return;
  const quote = pickExitQuote(getLanguage());
  if (els.exitQuote) els.exitQuote.textContent = quote;
  if (els.dlgExit.open) return;
  exitDialogOpen = true;
  try {
    els.dlgExit.showModal(); // untracked in nav — lives on top of the guard entry
  } catch (error) {
    exitDialogOpen = false;
  }
}

function attemptWindowClose() {
  // Only call window.close() where browsers allow it (script-opened window or
  // installed standalone PWA); otherwise Chrome logs a console warning for nothing.
  try {
    let standalone = false;
    try {
      standalone = Boolean(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    } catch (error) {
      standalone = false;
    }
    if (window.opener || window.navigator.standalone || standalone) window.close();
  } catch (error) {
    /* ignore */
  }
}

function attemptLeaveApp() {
  attemptWindowClose();
  setTimeout(() => {
    if (window.closed) return;
    toast(
      tr('모바일 브라우저는 보안상 탭을 닫을 수 없어요. 탭을 직접 닫거나 홈으로 스와이프해 주세요.'),
      { duration: 4200 }
    );
    if (nav) {
      // Step over the guard entry (and ignore the guard popstate it causes) so
      // the exit dialog is not reopened while the browser leaves the page.
      nav.leaveApp();
    } else {
      try {
        history.back();
      } catch (error) {
        /* ignore */
      }
    }
    setTimeout(() => {
      if (window.closed) return;
      // If the browser stayed on the page (Back at the first history entry did
      // nothing), restore a live app entry so the app is usable and armed again.
      if (nav) nav.ensureAppEntry();
    }, 480);
  }, 140);
}

function dismissExitDialog({ leaving = false } = {}) {
  if (!els.dlgExit || !els.dlgExit.open) {
    if (!leaving && nav) nav.leaveExit();
    return;
  }
  exitDialogOpen = false;
  els.dlgExit.close();
  if (leaving) {
    attemptLeaveApp();
  } else if (nav) {
    nav.leaveExit();
  }
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
function updateSegActive(container, dataAttr, currentValue) {
  if (!container) return;
  $$('.seg-btn', container).forEach((button) => {
    const active = String(button.dataset[dataAttr]) === String(currentValue);
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}

function updateChipButtons(container, dataAttr, currentValue) {
  if (!container) return;
  $$('.chip-btn', container).forEach((button) => {
    const active = String(button.dataset[dataAttr]) === String(currentValue);
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function renderSettingsStats() {
  const stats = countStats(data);
  if (els.statsVideos) els.statsVideos.textContent = String(stats.videos);
  if (els.statNotes) els.statNotes.textContent = String(stats.notes);
  if (els.statFolders) els.statFolders.textContent = String(stats.folders);
}

function updateNotifyUI() {
  if (!els.notifyBtn) return;
  const supported = 'Notification' in window;
  if (!supported) {
    els.notifyBtn.hidden = true;
    els.notifyStatus.textContent = '이 브라우저는 완료 알림을 지원하지 않아요. 화면 안 알림과 소리로 알려 드려요.';
    return;
  }
  els.notifyBtn.hidden = false;
  const permission = Notification.permission;
  if (permission === 'granted') {
    els.notifyBtn.textContent = '허용됨';
    els.notifyBtn.disabled = true;
    els.notifyStatus.textContent = '집중이나 휴식이 끝나면 알림으로 알려 드려요.';
  } else if (permission === 'denied') {
    els.notifyBtn.textContent = '권한 차단됨';
    els.notifyBtn.disabled = true;
    els.notifyStatus.textContent = '브라우저 사이트 설정에서 이 사이트의 알림을 허용하면 받을 수 있어요.';
  } else {
    els.notifyBtn.textContent = '알림 허용';
    els.notifyBtn.disabled = false;
    els.notifyStatus.textContent = '앱을 나가 있어도 완료를 알려주는 알림이에요.';
  }
}

function renderSettings() {
  if (!els.viewSettings) return;
  updateSegActive(els.themeSeg, 'themeChoice', data.settings.theme);
  if (els.fontScaleSeg) updateSegActive(els.fontScaleSeg, 'fontScale', data.settings.fontScale || 'normal');
  updateChipButtons(els.settingSpeed, 'rate', data.settings.defaultRate);
  updateChipButtons(els.settingFocus, 'focus', data.settings.focusMin);
  updateChipButtons(els.settingBreak, 'break', data.settings.breakMin);
  if (els.settingFocusCustom && document.activeElement !== els.settingFocusCustom) {
    const value = String(data.settings.focusMin);
    if (els.settingFocusCustom.value !== value) els.settingFocusCustom.value = value;
  }

  els.settingLock.checked = data.settings.lockPlayer;
  els.settingResume.checked = data.settings.rememberPosition;
  els.settingSound.checked = data.settings.soundEnabled;
  if (els.lockToggle) els.lockToggle.checked = data.settings.lockPlayer;

  const hasKey = Boolean(data.settings.apiKey);
  if (document.activeElement !== els.settingsApiKey) {
    els.settingsApiKey.value = data.settings.apiKey;
    els.settingsApiKey.type = 'password';
    els.toggleSettingsKey.textContent = '보기';
    els.toggleSettingsKey.setAttribute('aria-label', 'API 키 보기');
  }
  els.apiStatus.textContent = hasKey ? '연결됨' : '키 없음';
  els.apiStatus.classList.toggle('is-connected', hasKey);
  els.clearApiKey.hidden = !hasKey;

  const proxy = normalizeProxyUrl(data.settings.searchProxyUrl);
  if (els.settingsProxyUrl && document.activeElement !== els.settingsProxyUrl) {
    els.settingsProxyUrl.value = data.settings.searchProxyUrl || '';
  }
  if (els.proxyStatus) {
    els.proxyStatus.textContent = proxy ? '연결됨' : '없음';
    els.proxyStatus.classList.toggle('is-connected', Boolean(proxy));
  }
  if (els.clearProxyUrl) els.clearProxyUrl.hidden = !proxy;

  els.appVersion.textContent = APP_VERSION;
  renderSettingsStats();
  updateInstallButtons();
  updateNotifyUI();
}

async function requestNotificationPermission() {
  if (!('Notification' in window)) return;
  let finished = false;
  const finish = (result) => {
    if (finished) return;
    finished = true;
    updateNotifyUI();
    updateTimerHint();
    if (result === 'granted') {
      toast('알림을 허용했어요. 이제 집중 완료를 알림으로도 알려 드려요.', {
        type: 'success',
        duration: 2600,
      });
    } else if (result === 'denied') {
      toast('알림이 차단되어 있어요. 브라우저 사이트 설정에서 변경할 수 있어요.', {
        type: 'warn',
        duration: 3400,
      });
    }
  };
  try {
    const maybe = Notification.requestPermission((result) => finish(result));
    if (maybe && typeof maybe.then === 'function') {
      maybe.then(finish).catch(() => finish('default'));
    }
  } catch (error) {
    finish('default');
  }
}

// ---------------------------------------------------------------------------
// Export / import / reset
// ---------------------------------------------------------------------------
function exportData() {
  try {
    const json = buildExport(data);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `no-algorithm-backup-${formatDateCompact()}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('백업 파일을 내려받았어요.', { type: 'success', duration: 2400 });
  } catch (error) {
    toast('백업 파일을 만들지 못했어요.', { type: 'error', duration: 2600 });
  }
}

async function handleImportFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const { imported, stats } = parseImport(text);
    importPreview = imported;
    els.importSummary.textContent = `영상 ${stats.videos}개 · 메모 ${stats.notes}개 · 폴더 ${stats.folders}개를 불러왔어요. 어떻게 적용할까요?`;
    els.dlgImport.showModal();
  } catch (error) {
    toast(error?.message || '백업 파일을 읽지 못했어요.', { type: 'error', duration: 4400 });
  }
}

function finalizeImport(mode) {
  if (!importPreview) return;
  const next = applyImport(data, importPreview, mode);
  importPreview = null;
  if (els.dlgImport.open) els.dlgImport.close();
  data = next;
  persistNow();
  applyTheme(data.settings.theme, { persist: false });
  timer.configure();

  if (currentVideoId) {
    if (!getVideo(currentVideoId)) backToHome();
    else {
      renderPlayerMeta();
      renderNotes();
    }
  }
  if (
    libFilter.folder !== 'all' &&
    libFilter.folder !== '__none__' &&
    !data.folders.some((folder) => folder.name === libFilter.folder)
  ) {
    libFilter.folder = 'all';
  }
  if (libFilter.tag && !data.videos.some((video) => (video.tags || []).includes(libFilter.tag))) {
    libFilter.tag = null;
  }
  renderSettings();
  renderLibrary();
  renderRecent();
  renderSearchView();
  renderTimer(timer.getSnapshot());
  toast(mode === 'replace' ? '백업 내용으로 교체했어요.' : '백업을 기존 보관함에 병합했어요.', {
    type: 'success',
    duration: 2800,
  });
}

async function resetAllData() {
  const stats = countStats(data);
  const ok = await confirmDialog({
    title: '모든 데이터를 초기화할까요?',
    message: `보관함의 영상 ${stats.videos}개와 메모 ${stats.notes}개, 폴더, 설정, API 키가 이 기기에서 모두 삭제돼요. 되돌릴 수 없어요.`,
    confirmLabel: '모두 삭제',
    danger: true,
  });
  if (!ok) return;
  if (currentVideoId) backToHome();
  data = createDefaultState();
  persistNow();
  clearSearchCache();
  searchState = { loading: false, error: null, result: null, query: '', stale: false };
  libFilter = { status: 'all', folder: 'all', tag: null, query: '' };
  els.libSearch.value = '';
  els.searchInput.value = '';
  folderEditingId = null;
  clearSearchCache();
  if (noiseEngine) noiseEngine.stop();
  applyTheme(data.settings.theme, { persist: false });
  timer.reset();
  if (timer.mode !== 'pomodoro') timer.setMode('pomodoro');
  timer.configure();
  renderSettings();
  renderLibrary();
  renderRecent();
  renderRewards();
  renderFeed();
  renderSearchView();
  renderSearchResults();
  renderTimer(timer.getSnapshot());
  toast('모든 데이터를 초기화했어요.', { duration: 2400 });
}

// ---------------------------------------------------------------------------
// Install prompt & offline
// ---------------------------------------------------------------------------
function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function updateInstallButtons() {
  if (!els.installBtn) return;
  const standalone = isStandalone();
  const canPrompt = Boolean(installPrompt);
  els.installBtn.hidden = !canPrompt || standalone;
  if (standalone) {
    els.installBtnSettings.hidden = true;
    els.installGuide.textContent = '이미 앱으로 설치되어 실행 중이에요.';
  } else {
    els.installBtnSettings.hidden = false;
    els.installBtnSettings.textContent = canPrompt ? '설치' : '방법 보기';
    els.installGuide.textContent =
      'Android Chrome은 메뉴 ⋮ → 앱 설치, iPhone은 Safari 공유 → 홈 화면에 추가로 설치할 수 있어요.';
  }
}

async function triggerInstall() {
  if (installPrompt) {
    try {
      installPrompt.prompt();
      await installPrompt.userChoice;
    } catch (error) {
      /* ignore */
    }
    installPrompt = null;
    updateInstallButtons();
    return;
  }
  toast('브라우저 메뉴에서 "홈 화면에 추가" 또는 "앱 설치"를 선택해 주세요. (iPhone: Safari 공유 → 홈 화면에 추가)', {
    duration: 4600,
  });
}

function updateOnlineStatus(showToast = false) {
  const offline = navigator.onLine === false;
  if (els.offlineBadge) els.offlineBadge.hidden = !offline;
  if (showToast) {
    toast(
      offline ? '오프라인 상태 — 보관함과 메모는 계속 사용할 수 있어요.' : '다시 연결됐어요.',
      { type: offline ? 'warn' : 'success', duration: 2600 }
    );
  }
}

// ---------------------------------------------------------------------------
// Service Worker
// ---------------------------------------------------------------------------
function applyServiceWorkerUpdate() {
  if (swRegistration?.waiting) {
    swUpdateRequested = true;
    swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    setTimeout(() => {
      if (swUpdateRequested) window.location.reload();
    }, 1600);
  } else {
    window.location.reload();
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const secure =
    location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if (!secure) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((registration) => {
        swRegistration = registration;
        const notifyWaiting = () => {
          if (!navigator.serviceWorker.controller) return; // first install, not an update
          if (updateToastShown) return;
          updateToastShown = true;
          if (els.updateAppBtn) els.updateAppBtn.hidden = false;
          toast('새 버전이 준비됐어요.', {
            duration: 8000,
            actionLabel: '새로고침',
            onAction: applyServiceWorkerUpdate,
          });
        };
        if (registration.waiting) notifyWaiting();
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) notifyWaiting();
          });
        });
      })
      .catch(() => {
        /* Service Worker is a progressive enhancement — the app still works without it. */
      });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!swUpdateRequested) return;
      window.location.reload();
    });
  });
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------
function wireEvents() {
  // Header & navigation
  els.brandHome.addEventListener('click', () => {
    if (currentVideoId) backToHome();
    switchTab('watch');
    window.scrollTo(0, 0);
  });
  if (els.themeToggle) {
    els.themeToggle.addEventListener('click', () => {
      const idx = THEME_ORDER.indexOf(data.settings.theme);
      const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
      applyTheme(next);
      toast(`테마: ${THEME_LABEL[next]}`, { duration: 1400 });
    });
  }
  els.installBtn.addEventListener('click', triggerInstall);
  els.installBtnSettings.addEventListener('click', triggerInstall);
  if (els.tutorialBtn) els.tutorialBtn.addEventListener('click', openTutorialDialog);
  if (els.tutorialCta) {
    els.tutorialCta.addEventListener('click', () => {
      if (els.dlgTutorial && els.dlgTutorial.open) els.dlgTutorial.close();
      switchTab('watch');
      if (currentVideoId) backToHome();
      setTimeout(() => {
        if (els.urlInput) {
          try {
            els.urlInput.focus({ preventScroll: true });
          } catch (error) {
            /* focus is optional */
          }
          els.urlInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 160);
    });
  }
  // v1.6.0 — letter size (보통 / 크게 / 아주 크게)
  if (els.fontScaleSeg) {
    els.fontScaleSeg.addEventListener('click', (event) => {
      const button = event.target.closest('.seg-btn[data-font-scale]');
      if (!button) return;
      const scale = button.dataset.fontScale;
      applyFontScale(scale);
      renderSettings();
      toast(`글자 크기: ${tr(FONT_SCALE_LABEL[scale] || '보통')}`, { duration: 1600 });
    });
  }
  if (els.settingsTutorialBtn) els.settingsTutorialBtn.addEventListener('click', openTutorialDialog);
  if (els.settingsNoiseBtn) els.settingsNoiseBtn.addEventListener('click', openRewardsDialog);
  if (els.contactBtn) els.contactBtn.addEventListener('click', openContactDialog);
  if (els.dlgContact) {
    // Nothing special — the dialog is closed by [data-close-dialog].
  }
  // Jump to a settings accordion from a link button elsewhere (e.g. search tab).
  document.addEventListener('click', (event) => {
    const jump = event.target.closest('[data-settings-target]');
    if (!jump) return;
    switchTab('settings');
    const target = document.getElementById(jump.dataset.settingsTarget);
    if (target && target.tagName === 'DETAILS') target.open = true;
    if (target) setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  });
  // Search tab — open the same query on YouTube in a new window
  if (els.openYoutubeSearch) {
    els.openYoutubeSearch.addEventListener('click', () => {
      const q = (els.searchInput?.value || '').trim();
      if (!q) {
        toast('먼저 검색어를 입력해 주세요.', { type: 'warn', duration: 2200 });
        try {
          els.searchInput.focus();
        } catch (error) {
          /* ignore */
        }
        return;
      }
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      try {
        window.open(url, '_blank', 'noopener,noreferrer');
      } catch (error) {
        location.href = url;
      }
    });
  }
  // Search tab — quick topic chips run an in-app search right away
  if (els.searchTopics) {
    els.searchTopics.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-search-topic]');
      if (!chip) return;
      els.searchInput.value = chip.dataset.searchTopic;
      runSearch();
    });
  }
  // Feed tab — one-click recommended channels
  if (els.feedSuggestList) {
    els.feedSuggestList.addEventListener('click', async (event) => {
      const chip = event.target.closest('[data-feed-suggest]');
      if (!chip || feedBusy) return;
      await addChannelFromInput(chip.dataset.feedSuggest);
    });
  }
  if (els.exitStay) els.exitStay.addEventListener('click', () => dismissExitDialog({ leaving: false }));
  if (els.exitLeave) els.exitLeave.addEventListener('click', () => dismissExitDialog({ leaving: true }));
  if (els.dlgExit) {
    els.dlgExit.addEventListener('close', () => {
      // Closed by the X/backdrop/Escape path (not via the two buttons above).
      if (!exitDialogOpen) return;
      exitDialogOpen = false;
      if (nav) nav.leaveExit();
    });
  }
  els.tabbar.addEventListener('click', (event) => {
    const button = event.target.closest('.tab-btn');
    if (button) switchTab(button.dataset.tab);
  });
  document.addEventListener('click', (event) => {
    const nav = event.target.closest('[data-nav]');
    if (nav) switchTab(nav.dataset.nav);
    const plansTrigger = event.target.closest('[data-open-plans]');
    if (plansTrigger) {
      openPlansDialog();
      return;
    }
    const legalTrigger = event.target.closest('[data-open-legal]');
    if (legalTrigger) {
      openLegalDialog(legalTrigger.dataset.openLegal);
      return;
    }
    const legalTabBtn = event.target.closest('[data-legal-tab]');
    if (legalTabBtn) setLegalTab(legalTabBtn.dataset.legalTab);
  });
  window.addEventListener(
    'scroll',
    () => {
      els.appHeader.classList.toggle('scrolled', window.scrollY > 4);
    },
    { passive: true }
  );
  window.addEventListener('online', () => updateOnlineStatus(true));
  window.addEventListener('offline', () => updateOnlineStatus(true));
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    updateInstallButtons();
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    updateInstallButtons();
    toast('홈 화면에 추가했어요. 이제 앱처럼 실행할 수 있어요.', { type: 'success', duration: 2600 });
  });

  // Watch home
  els.urlForm.addEventListener('submit', (event) => {
    event.preventDefault();
    submitUrlInput();
  });
  els.urlInput.addEventListener('input', hideUrlError);
  els.pasteBtn.addEventListener('click', pasteFromClipboard);
  els.recentList.addEventListener('click', (event) => {
    const item = event.target.closest('.recent-item');
    if (item) openVideo(item.dataset.videoId);
  });

  // Player controls
  els.playerBack.addEventListener('click', backToHome);
  els.videoInfoBtn.addEventListener('click', () => {
    if (currentVideoId) openVideoSheet(currentVideoId);
  });
  els.jumpTimer.addEventListener('click', () => scrollToCard(els.timerCard));
  if (els.ctrlTimerBtn) els.ctrlTimerBtn.addEventListener('click', () => scrollToCard(els.timerCard));
  if (els.ctrlMemoBtn) els.ctrlMemoBtn.addEventListener('click', jumpToNotesCard);

  els.playToggle.addEventListener('click', togglePlayback);
  els.skipBack.addEventListener('click', () => {
    if (playerReady) player.seekBy(-10);
  });
  els.skipFwd.addEventListener('click', () => {
    if (playerReady) player.seekBy(10);
  });
  els.playerScrim.addEventListener('click', handlePlayerTap);
  if (els.playerGuardTop) els.playerGuardTop.addEventListener('click', handlePlayerTap);
  if (els.playerGuardBottom) els.playerGuardBottom.addEventListener('click', handlePlayerTap);
  els.playerScrim.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      els.playerScrim.click();
    }
  });

  els.seekSlider.addEventListener('input', () => {
    isSeeking = true;
    const duration = playerReady ? player.getDuration() : currentDuration;
    const ratio = Number(els.seekSlider.value) / 1000;
    updateSeekFill(ratio * 100);
    if (duration > 0) {
      els.timeCurrent.textContent = formatTime(ratio * duration);
    }
  });
  els.seekSlider.addEventListener('change', () => {
    const duration = playerReady ? player.getDuration() : currentDuration;
    if (duration > 0 && playerReady) {
      player.seekTo((Number(els.seekSlider.value) / 1000) * duration, true);
    }
    isSeeking = false;
  });
  els.seekSlider.addEventListener('blur', () => {
    isSeeking = false;
  });

  els.speedBtn.addEventListener('click', () => {
    const willShow = els.speedRow.hidden;
    els.speedRow.hidden = !willShow;
    els.speedBtn.setAttribute('aria-expanded', willShow ? 'true' : 'false');
  });
  els.speedRow.addEventListener('click', (event) => {
    const chip = event.target.closest('.speed-chip');
    if (chip) applyPlaybackRate(Number(chip.dataset.rate));
  });
  els.fsBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', setFullscreenUi);
  const fsExit = document.getElementById('fs-exit');
  if (fsExit) {
    fsExit.addEventListener('click', () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else {
        exitPseudoFs();
      }
    });
  }
  els.lockToggle.addEventListener('change', () => setLockPlayer(els.lockToggle.checked));
  if (els.playerAdUnlock) {
    els.playerAdUnlock.addEventListener('click', () => {
      adTempUnlock = !adTempUnlock;
      updatePlayerOverlay();
      showLockChip(
        adTempUnlock
          ? '임시로 잠금을 해제했어요 — 광고 스킵 버튼을 누를 수 있어요'
          : '집중 잠금을 다시 켰어요',
        2200
      );
    });
  }

  els.resumeYes.addEventListener('click', () => {
    const time = Number(els.resumeBanner.dataset.time) || 0;
    els.resumeBanner.hidden = true;
    if (playerReady && player) {
      player.seekTo(time, true);
      if (!player.isActive()) player.play();
      toast(`${formatTime(time)}부터 이어서 볼게요.`, { duration: 2000 });
    }
  });
  els.resumeNo.addEventListener('click', () => {
    els.resumeBanner.hidden = true;
    if (playerReady && player && player.getCurrentTime() > 1) player.seekTo(0, true);
  });

  els.playerErrorRetry.addEventListener('click', () => {
    const video = currentVideo();
    if (video) startPlayer(video, { startTime: 0, autoplay: true });
  });
  els.playerErrorBack.addEventListener('click', backToHome);

  els.endedReplay.addEventListener('click', () => {
    if (!playerReady || !player) return;
    playerEnded = false;
    els.playerEnded.hidden = true;
    player.seekTo(0, true);
    player.play();
    updatePlayerOverlay();
  });
  els.endedDone.addEventListener('click', () => {
    const video = currentVideo();
    if (!video || video.status === 'done') return;
    video.status = 'done';
    video.updatedAt = Date.now();
    persistNow();
    if (!endedRewarded) {
      endedRewarded = true;
      onVideoCompleted();
    }
    renderPlayerMeta();
    renderLibrary();
    renderRecent();
    toast('완료로 표시했어요.', { type: 'success', duration: 2200 });
  });

  // Timer
  els.timerStart.addEventListener('click', () => {
    primeAudio();
    if (timer.status === 'running') timer.pause();
    else timer.start();
  });
  els.timerReset.addEventListener('click', () => timer.reset());
  els.timerSkip.addEventListener('click', () => timer.skip());
  els.timerModeSeg.addEventListener('click', (event) => {
    const button = event.target.closest('.seg-btn[data-timer-mode]');
    if (button) timer.setMode(button.dataset.timerMode);
  });
  els.timerPresets.addEventListener('click', (event) => {
    const chip = event.target.closest('.preset-chip[data-focus]');
    if (chip) setFocusMin(Number(chip.dataset.focus));
  });
  if (els.timerCustomForm) {
    els.timerCustomForm.addEventListener('submit', (event) => {
      event.preventDefault();
      applyCustomFocus(els.timerCustomInput);
    });
  }
  if (els.settingFocusCustomForm) {
    els.settingFocusCustomForm.addEventListener('submit', (event) => {
      event.preventDefault();
      applyCustomFocus(els.settingFocusCustom);
    });
  }

  // Notes
  els.noteForm.addEventListener('submit', (event) => {
    event.preventDefault();
    addNote();
  });
  els.noteInput.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      addNote();
    }
  });
  els.notesList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const noteId = button.dataset.noteId;
    if (button.dataset.action === 'jump-note') {
      const note = findCurrentNote(noteId);
      if (note) jumpToTime(note.time);
    } else if (button.dataset.action === 'edit-note') {
      openNoteDialog(noteId);
    } else if (button.dataset.action === 'delete-note') {
      deleteNote(noteId);
    }
  });

  // Library
  els.statusSeg.addEventListener('click', (event) => {
    const button = event.target.closest('.seg-btn[data-status]');
    if (!button) return;
    libFilter.status = button.dataset.status;
    renderLibrary();
  });
  const searchDebounced = debounce(() => {
    libFilter.query = els.libSearch.value.trim();
    renderLibrary();
  }, 140);
  els.libSearch.addEventListener('input', searchDebounced);
  els.libFolder.addEventListener('change', () => {
    libFilter.folder = els.libFolder.value;
    renderLibrary();
  });
  els.libTags.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tag-filter]');
    if (!button) return;
    const value = button.dataset.tagFilter;
    libFilter.tag = value === '__all__' ? null : value;
    renderLibrary();
  });
  els.libraryList.addEventListener('click', (event) => {
    const editButton = event.target.closest('[data-action="edit-video"]');
    if (editButton) {
      event.stopPropagation();
      openVideoSheet(editButton.dataset.videoId);
      return;
    }
    const card = event.target.closest('.lib-card');
    if (card) openVideo(card.dataset.videoId);
  });
  els.libraryList.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest('.lib-card');
    if (card && event.target === card) {
      event.preventDefault();
      openVideo(card.dataset.videoId);
    }
  });
  els.addLinkBtn.addEventListener('click', openAddDialog);
  els.libraryEmptyAdd.addEventListener('click', openAddDialog);
  els.folderManageBtn.addEventListener('click', openFolderDialog);

  // Search
  els.searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runSearch();
  });
  els.searchExcludeShorts.addEventListener('change', () => {
    if (els.searchExcludeShorts.checked && els.searchLength.value === 'short') {
      els.searchLength.value = 'any';
    }
    syncSearchLengthAvailability();
    saveSearchOptions();
    searchState.stale = Boolean(searchState.query && searchState.result);
    renderSearchResults();
  });
  els.searchLength.addEventListener('change', () => {
    saveSearchOptions();
    searchState.stale = Boolean(searchState.query && searchState.result);
    renderSearchResults();
  });
  els.searchOrder.addEventListener('change', () => {
    saveSearchOptions();
    searchState.stale = Boolean(searchState.query && searchState.result);
    renderSearchResults();
  });
  els.searchOpenApi.addEventListener('click', openApiDialog);
  els.searchErrorRetry.addEventListener('click', runSearch);
  els.searchErrorKey.addEventListener('click', openApiDialog);
  els.searchResults.addEventListener('click', (event) => {
    const saveButton = event.target.closest('[data-action="save-result"]');
    if (saveButton) {
      event.stopPropagation();
      addSearchResultToLibrary(saveButton.dataset.videoId);
      return;
    }
    const subButton = event.target.closest('[data-action="subscribe-channel"]');
    if (subButton) {
      event.stopPropagation();
      subscribeFromSearch(subButton.dataset.channelId, subButton.dataset.channelTitle);
      return;
    }
    const card = event.target.closest('.result-card');
    if (card) openVideo(card.dataset.videoId);
  });
  els.searchResults.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest('.result-card');
    if (card && event.target === card) {
      event.preventDefault();
      openVideo(card.dataset.videoId);
    }
  });

  // Settings
  els.themeSeg.addEventListener('click', (event) => {
    const button = event.target.closest('.seg-btn[data-theme-choice]');
    if (button) applyTheme(button.dataset.themeChoice);
  });
  els.settingSpeed.addEventListener('click', (event) => {
    const button = event.target.closest('.chip-btn[data-rate]');
    if (!button) return;
    data.settings.defaultRate = Number(button.dataset.rate) || 1;
    persistNow();
    updateChipButtons(els.settingSpeed, 'rate', data.settings.defaultRate);
  });
  els.settingLock.addEventListener('change', () => setLockPlayer(els.settingLock.checked));
  els.settingResume.addEventListener('change', () => {
    data.settings.rememberPosition = els.settingResume.checked;
    persistNow();
    if (!data.settings.rememberPosition) els.resumeBanner.hidden = true;
  });
  els.settingFocus.addEventListener('click', (event) => {
    const button = event.target.closest('.chip-btn[data-focus]');
    if (button) setFocusMin(Number(button.dataset.focus));
  });
  if (els.saveProxyUrl) {
    els.saveProxyUrl.addEventListener('click', () => saveSearchProxy(els.settingsProxyUrl.value));
  }
  if (els.clearProxyUrl) els.clearProxyUrl.addEventListener('click', clearSearchProxy);
  if (els.testProxyBtn) els.testProxyBtn.addEventListener('click', testSearchProxy);
  if (els.settingsProxyUrl) {
    els.settingsProxyUrl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        saveSearchProxy(els.settingsProxyUrl.value);
      }
    });
  }

  // Timer +5m / +10m / -5m
  $$('[data-adjust]').forEach((button) => {
    button.addEventListener('click', () => {
      const delta = Number(button.dataset.adjust);
      if (!timer.extend(delta)) {
        toast(delta < 0 ? '남은 시간이 5분 미만이라 더 줄일 수 없어요.' : '지금은 시간을 조절할 수 없어요.', {
          type: 'warn',
          duration: 2000,
        });
        return;
      }
      const snap = timer.getSnapshot();
      toast(`${delta > 0 ? '+' : ''}${delta}분 → ${formatTime(Math.ceil(snap.timeMs / 1000))} (세션 ${Math.round(snap.totalMs / 60000)}분)`, {
        duration: 1800,
      });
    });
  });

  // Rewards & white noise
  if (els.rewardsBtn) els.rewardsBtn.addEventListener('click', openRewardsDialog);
  if (els.rwOpenBtn) els.rwOpenBtn.addEventListener('click', openRewardsDialog);
  if (els.rwNoiseQuick) {
    els.rwNoiseQuick.addEventListener('click', () => {
      const engine = getNoiseEngine();
      if (engine.current) {
        engine.stop();
        renderRewards();
      } else {
        toggleNoise('rain');
      }
    });
  }
  if (els.dlgRwNoises) {
    els.dlgRwNoises.addEventListener('click', (event) => {
      const toggle = event.target.closest('[data-noise-toggle]');
      if (toggle) {
        toggleNoise(toggle.dataset.noiseToggle);
        return;
      }
      const preview = event.target.closest('[data-noise-preview]');
      if (preview && !preview.disabled) previewNoise(preview.dataset.noisePreview);
    });
  }
  if (els.dlgRwTitles) {
    els.dlgRwTitles.addEventListener('click', (event) => {
      const button = event.target.closest('[data-title-id]');
      if (!button || button.disabled) return;
      data.rewards.activeTitle = button.dataset.titleId;
      persistNow();
      renderRewards();
      toast(`칭호를 '${titleName(data.rewards.activeTitle)}'(으)로 설정했어요.`, { duration: 2000 });
    });
  }
  if (els.noiseVolume) {
    els.noiseVolume.addEventListener('input', () => {
      const engine = getNoiseEngine();
      engine.setVolume(Number(els.noiseVolume.value) / 100);
    });
  }
  if (els.noiseStop) {
    els.noiseStop.addEventListener('click', () => {
      stopNoise();
    });
  }

  // Notes export (one-click certificate image / markdown notebook)
  if (els.notesCardBtn) els.notesCardBtn.addEventListener('click', exportNotesCard);
  if (els.notesMdBtn) els.notesMdBtn.addEventListener('click', exportNotesMarkdown);
  if (els.certFormatSeg) {
    els.certFormatSeg.addEventListener('click', (event) => {
      const button = event.target.closest('.seg-btn[data-cert-format]');
      if (!button) return;
      const format = button.dataset.certFormat;
      data.settings.certFormat = CERT_FORMATS[format] ? format : 'story';
      persistNow();
      const video = getVideo(certState.videoId) || currentVideo();
      if (video) updateCertDialog(video, data.settings.certFormat);
    });
  }
  if (els.certDownloadBtn) {
    els.certDownloadBtn.addEventListener('click', () => deliverCurrentCert({ preferShare: false }));
  }
  if (els.certShareBtn) {
    els.certShareBtn.addEventListener('click', () => deliverCurrentCert({ preferShare: true }));
  }
  if (els.dlgCert) {
    els.dlgCert.addEventListener('close', () => {
      certState = { videoId: null, format: data.settings.certFormat || 'story', canvas: null, dataUrl: '', blob: null, filename: '' };
    });
  }

  // Completion celebration overlay
  if (els.rewardCelebration) {
    els.rewardCelebration.addEventListener('click', (event) => {
      if (event.target === els.rewardCelebration || event.target === els.rewardFx) closeRewardCelebration();
    });
  }
  if (els.rcCloseX) els.rcCloseX.addEventListener('click', closeRewardCelebration);
  if (els.rcCloseBtn) els.rcCloseBtn.addEventListener('click', closeRewardCelebration);
  if (els.rcArchiveBtn) {
    els.rcArchiveBtn.addEventListener('click', () => {
      closeRewardCelebration();
      switchTab('archive');
    });
  }
  if (els.rcExportBtn) {
    els.rcExportBtn.addEventListener('click', () => {
      const video = currentVideo() || (data.lastVideoId ? getVideo(data.lastVideoId) : null);
      closeRewardCelebration();
      if (video) {
        openCertificatePreview(video, { deliver: true });
      } else {
        switchTab('archive');
        toast('기록 탭에서 영상별 메모를 인증 이미지·마크다운으로 내보낼 수 있어요.', {
          type: 'info',
          duration: 3000,
        });
      }
    });
  }

  // Study archive (기록 tab)
  if (els.arSearch) {
    const arSearchDebounced = debounce(() => {
      arFilter.query = els.arSearch.value;
      renderArchive();
    }, 140);
    els.arSearch.addEventListener('input', arSearchDebounced);
  }
  if (els.arTags) {
    els.arTags.addEventListener('click', (event) => {
      const button = event.target.closest('[data-ar-tag]');
      if (!button) return;
      arFilter.tag = button.dataset.arTag === '__all__' ? null : button.dataset.arTag;
      renderArchive();
    });
  }
  if (els.arSelectAll) {
    els.arSelectAll.addEventListener('click', () => {
      const ids = archiveVideoList().map((v) => v.id);
      const allSelected = ids.length > 0 && ids.every((id) => arSelected.has(id));
      if (allSelected) ids.forEach((id) => arSelected.delete(id));
      else ids.forEach((id) => arSelected.add(id));
      renderArchive();
    });
  }
  if (els.arExportAll) {
    els.arExportAll.addEventListener('click', () => {
      const list = data.videos
        .filter((v) => (v.notes?.length || 0) > 0 || (v.lastWatchedAt || 0) > 0 || v.status === 'done')
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      exportArchiveMarkdown(list, {
        title: '내 공부 아카이브',
        filename: `no-algorithm-study-archive-${formatDateCompact()}.md`,
      });
    });
  }
  if (els.arExportSelected) {
    els.arExportSelected.addEventListener('click', () => {
      const list = [...arSelected].map((id) => getVideo(id)).filter(Boolean);
      exportArchiveMarkdown(list, {
        title: '내 공부 아카이브 — 선택한 노트',
        filename: `no-algorithm-archive-selected-${list.length}-${formatDateCompact()}.md`,
      });
    });
  }
  if (els.arCopyAll) {
    els.arCopyAll.addEventListener('click', () => {
      const list = archiveVideoList();
      exportArchiveMarkdown(list, { title: '내 공부 아카이브', copy: true });
    });
  }
  if (els.arVideos) {
    els.arVideos.addEventListener('click', (event) => {
      const openBtn = event.target.closest('[data-ar-open]');
      if (openBtn) {
        openVideo(openBtn.dataset.arOpen);
        return;
      }
      const noteBtn = event.target.closest('[data-ar-note]');
      if (noteBtn) {
        openVideo(noteBtn.dataset.arNote, { startTime: Number(noteBtn.dataset.time) || 0 });
        return;
      }
      const certBtn = event.target.closest('[data-ar-cert]');
      if (certBtn) {
        openCertificatePreview(certBtn.dataset.arCert, { deliver: true });
        return;
      }
      const mdBtn = event.target.closest('[data-ar-md]');
      if (mdBtn) exportVideoMarkdown(mdBtn.dataset.arMd);
    });
    els.arVideos.addEventListener('change', (event) => {
      const box = event.target.closest('[data-ar-select]');
      if (!box) return;
      if (box.checked) arSelected.add(box.dataset.arSelect);
      else arSelected.delete(box.dataset.arSelect);
      updateArchiveBulkUI();
    });
  }
  if (els.arSessions) {
    els.arSessions.addEventListener('click', (event) => {
      const button = event.target.closest('[data-ar-note]');
      if (button) openVideo(button.dataset.arNote, { startTime: Number(button.dataset.time) || 0 });
    });
  }

  // Feed (channel RSS)
  if (els.feedForm) {
    els.feedForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (feedBusy) return;
      const raw = els.feedInput.value;
      const entryCount = parseBulkChannelInput(raw).length;
      const ok = await addChannelsFromInput(raw);
      if (ok && entryCount <= 1 && els.feedInput.value.trim() === raw.trim()) {
        els.feedInput.value = '';
        autosizeFeedInput();
      }
    });
  }
  if (els.feedInput) {
    // Enter registers immediately (even in the bulk textarea); Shift+Enter adds a new line.
    els.feedInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (!els.feedForm) return;
        if (typeof els.feedForm.requestSubmit === 'function') els.feedForm.requestSubmit();
        else els.feedForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      }
    });
    els.feedInput.addEventListener('input', autosizeFeedInput);
  }
  if (els.feedImportBtn && els.feedImportFile) {
    els.feedImportBtn.addEventListener('click', () => {
      if (!feedBusy) els.feedImportFile.click();
    });
    els.feedImportFile.addEventListener('change', async () => {
      const file = els.feedImportFile.files && els.feedImportFile.files[0];
      els.feedImportFile.value = '';
      if (file) await importChannelListFile(file);
    });
  }
  if (els.feedRefreshAll) els.feedRefreshAll.addEventListener('click', refreshAllFeeds);
  if (els.feedShortsSeg) {
    els.feedShortsSeg.addEventListener('click', (event) => {
      const button = event.target.closest('[data-feed-shorts]');
      if (!button) return;
      const include = button.dataset.feedShorts === '1';
      if (Boolean(data.settings.feedIncludeShorts) === include) return;
      data.settings.feedIncludeShorts = include;
      persistNow();
      renderFeed();
    });
  }
  if (els.feedChannels) {
    els.feedChannels.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-feed-action]');
      if (!button) return;
      const action = button.dataset.feedAction;
      if (action === 'watch') {
        openFeedVideo(button.dataset.videoId, { play: true });
      } else if (action === 'save') {
        openFeedVideo(button.dataset.videoId, { play: false });
      } else if (action === 'play-all') {
        const channel = data.feed.channels.find((c) => c.channelId === button.dataset.channelId);
        if (channel) openChannelPlaylist(channel);
      } else if (action === 'load-all') {
        loadChannelAllVideos(button.dataset.channelId, { append: false });
      } else if (action === 'load-more') {
        loadChannelAllVideos(button.dataset.channelId, { append: true });
      } else if (action === 'refresh') {
        const channelId = button.dataset.channelId;
        setFeedStatus('채널의 새 영상을 확인하는 중…');
        try {
          await refreshFeedChannel(channelId);
          renderFeed();
          setFeedStatus('새 영상으로 업데이트했어요.', 'success');
        } catch (error) {
          setFeedStatus(error?.message || '채널을 새로고침하지 못했어요.', 'error');
        }
      } else if (action === 'remove') {
        const channelId = button.dataset.channelId;
        const channel = data.feed.channels.find((c) => c.channelId === channelId);
        const ok = await confirmDialog({
          title: '구독 채널을 삭제할까요?',
          message: `'${channel?.title || channelId}' 채널을 구독 채널에서 뺍니다. 보관함에 저장한 영상은 그대로 남아요.`,
          confirmLabel: '삭제',
          danger: true,
        });
        if (!ok) return;
        data.feed.channels = data.feed.channels.filter((c) => c.channelId !== channelId);
        persistNow();
        renderFeed();
        setFeedStatus('구독 채널을 삭제했어요.', '');
      }
    });
  }

  // Playlist bulk import
  if (els.playlistBtn) els.playlistBtn.addEventListener('click', openPlaylistDialog);
  if (els.playlistImportBtn) els.playlistImportBtn.addEventListener('click', importPlaylist);
  if (els.playlistUrl) {
    els.playlistUrl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        importPlaylist();
      }
    });
  }
  els.settingBreak.addEventListener('click', (event) => {
    const button = event.target.closest('.chip-btn[data-break]');
    if (!button) return;
    data.settings.breakMin = clamp(Math.round(Number(button.dataset.break) || 5), 1, 60);
    persistNow();
    timer.configure();
    renderSettings();
    renderTimer(timer.getSnapshot());
  });
  els.settingSound.addEventListener('change', () => {
    data.settings.soundEnabled = els.settingSound.checked;
    persistNow();
    updateTimerHint();
  });
  els.notifyBtn.addEventListener('click', requestNotificationPermission);
  els.saveApiKey.addEventListener('click', () => saveApiKey(els.settingsApiKey.value));
  els.clearApiKey.addEventListener('click', clearApiKey);
  els.toggleSettingsKey.addEventListener('click', () =>
    toggleKeyVisibility(els.settingsApiKey, els.toggleSettingsKey)
  );
  els.exportBtn.addEventListener('click', exportData);
  els.importBtn.addEventListener('click', () => els.importInput.click());
  els.importInput.addEventListener('change', () => {
    const file = els.importInput.files?.[0];
    els.importInput.value = '';
    handleImportFile(file);
  });
  els.resetAllBtn.addEventListener('click', resetAllData);
  if (els.updateAppBtn) els.updateAppBtn.addEventListener('click', applyServiceWorkerUpdate);

  // Video sheet
  els.videoStatusSeg.addEventListener('click', (event) => {
    const button = event.target.closest('.seg-btn[data-vstatus]');
    if (!button) return;
    sheetStatus = button.dataset.vstatus;
    updateSegActive(els.videoStatusSeg, 'vstatus', sheetStatus);
  });
  els.videoFolder.addEventListener('change', () => {
    const isNew = els.videoFolder.value === '__new__';
    els.videoFolderNew.hidden = !isNew;
    if (isNew) els.videoFolderNew.focus();
  });
  els.videoTags.addEventListener('input', () => {
    const video = getVideo(editingVideoId);
    renderTagSuggest(video);
  });
  els.videoTagSuggest.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tag-suggest]');
    if (!button) return;
    const tags = normalizeTags(els.videoTags.value);
    const next = normalizeTags([...tags, button.dataset.tagSuggest]);
    els.videoTags.value = next.join(', ');
    renderTagSuggest(getVideo(editingVideoId));
  });
  els.videoSaveBtn.addEventListener('click', saveVideoSheet);
  els.videoDeleteBtn.addEventListener('click', () => deleteVideoFromLibrary(editingVideoId));

  // Add dialog
  els.addUrl.addEventListener('input', updateAddUrlPreview);
  els.addStatusSeg.addEventListener('click', (event) => {
    const button = event.target.closest('.seg-btn[data-astatus]');
    if (!button) return;
    addStatus = button.dataset.astatus;
    updateSegActive(els.addStatusSeg, 'astatus', addStatus);
  });
  els.addSaveBtn.addEventListener('click', () => submitAdd(false));
  els.addAndWatchBtn.addEventListener('click', () => submitAdd(true));
  els.addUrl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submitAdd(false);
    }
  });

  // Folder dialog
  els.folderForm.addEventListener('submit', (event) => {
    event.preventDefault();
    addFolderFromForm();
  });
  els.folderList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-folder-action]');
    if (!button) return;
    const item = button.closest('.folder-item');
    if (!item) return;
    handleFolderAction(button.dataset.folderAction, item.dataset.folderId);
  });
  els.folderList.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    if (event.target.classList.contains('folder-rename-input')) {
      event.preventDefault();
      const item = event.target.closest('.folder-item');
      if (item) handleFolderAction('save-rename', item.dataset.folderId);
    }
  });

  // Note edit dialog
  els.noteEditSave.addEventListener('click', saveNoteEdit);
  els.noteEditTime.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveNoteEdit();
    }
  });

  // API dialog
  els.apiModalEye.addEventListener('click', () => toggleKeyVisibility(els.apiModalKey, els.apiModalEye));
  els.apiModalSave.addEventListener('click', () =>
    saveApiKey(els.apiModalKey.value, { closeModal: true })
  );
  els.apiModalKey.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveApiKey(els.apiModalKey.value, { closeModal: true });
    }
  });

  // Import dialog
  els.importMergeBtn.addEventListener('click', () => finalizeImport('merge'));
  els.importReplaceBtn.addEventListener('click', () => finalizeImport('replace'));

  // Global keyboard shortcuts
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented) return;
    if (celebrationOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRewardCelebration();
      }
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    if (isEditableTarget(event.target)) return;

    if (event.key === 'Escape' && els.playerFrame.classList.contains('pseudo-fs')) {
      exitPseudoFs();
      return;
    }
    if (activeTab !== 'watch' || !currentVideoId) return;
    const target = event.target instanceof Element ? event.target : null;
    const isControl = target
      ? ['button', 'a'].includes(target.tagName.toLowerCase()) || Boolean(target.closest('[role="button"]'))
      : false;
    if (isControl) return;

    if (event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      togglePlayback();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (playerReady) player.seekBy(-5);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (playerReady) player.seekBy(5);
    } else if (event.key === 'j' || event.key === 'J') {
      if (playerReady) player.seekBy(-10);
    } else if (event.key === 'l' || event.key === 'L') {
      if (playerReady) player.seekBy(10);
    } else if (event.key === 'k' || event.key === 'K') {
      togglePlayback();
    }
  });

  // Save position on leave
  window.addEventListener('pagehide', () => {
    saveCurrentPosition(true);
    persistSoon.cancel();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveCurrentPosition(true);
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
function cacheElements() {
  const map = {
    appHeader: 'app-header',
    offlineBadge: 'offline-badge',
    installBtn: 'install-btn',
    themeToggle: 'theme-toggle',
    brandHome: 'brand-home',

    viewWatch: 'view-watch',
    watchHome: 'watch-home',
    urlForm: 'url-form',
    urlInput: 'url-input',
    pasteBtn: 'paste-btn',
    urlError: 'url-error',
    recentSection: 'recent-section',
    recentList: 'recent-list',

    watchPlayer: 'watch-player-view',
    playerBack: 'player-back',
    jumpTimer: 'jump-timer',
    jumpTimerLabel: 'jump-timer-label',
    ctrlTimerBtn: 'ctrl-timer-btn',
    ctrlTimerState: 'ctrl-timer-state',
    ctrlMemoBtn: 'ctrl-memo-btn',
    ctrlMemoBadge: 'ctrl-memo-badge',
    tutorialBtn: 'tutorial-btn',
    videoInfoBtn: 'video-info-btn',
    playerFrame: 'player-frame',
    ytPlayer: 'yt-player',
    playerPoster: 'player-poster',
    playerScrim: 'player-scrim',
    playerGuardTop: 'player-guard-top',
    playerGuardBottom: 'player-guard-bottom',
    rewardsBtn: 'rewards-btn',
    playerBuffering: 'player-buffering',
    playerBigplay: 'player-bigplay',
    playerLockChip: 'player-lock-chip',
    playerLockChipText: 'player-lock-chip-text',
    playerAdUnlock: 'player-ad-unlock',
    playerAdUnlockText: 'player-ad-unlock-text',
    playerError: 'player-error',
    playerErrorTitle: 'player-error-title',
    playerErrorDesc: 'player-error-desc',
    playerErrorRetry: 'player-error-retry',
    playerErrorBack: 'player-error-back',
    playerEnded: 'player-ended',
    endedReplay: 'ended-replay',
    endedDone: 'ended-done',
    resumeBanner: 'resume-banner',
    resumeText: 'resume-text',
    resumeYes: 'resume-yes',
    resumeNo: 'resume-no',
    videoTitle: 'video-title',
    videoAuthor: 'video-author',
    videoChips: 'video-chips',
    timeCurrent: 'time-current',
    seekSlider: 'seek-slider',
    timeTotal: 'time-total',
    skipBack: 'skip-back',
    playToggle: 'play-toggle',
    playToggleUse: 'play-toggle-use',
    skipFwd: 'skip-fwd',
    speedBtn: 'speed-btn',
    fsBtn: 'fs-btn',
    speedRow: 'speed-row',
    lockToggle: 'lock-toggle',
    timerCard: 'focus-timer',
    notesCard: 'timestamp-notes',
    timerModeSeg: 'timer-mode-seg',
    timerDial: 'timer-dial',
    timerLegendLive: 'timer-legend-live',
    timerLegendRest: 'timer-legend-rest',
    timerPhase: 'timer-phase',
    timerTime: 'timer-time',
    timerPresets: 'timer-presets',
    timerCustomForm: 'timer-custom-form',
    timerCustomInput: 'timer-custom-min',
    timerAdjust: 'timer-adjust',
    timerMinus5: 'timer-minus5',
    timerPlus5: 'timer-plus5',
    timerPlus10: 'timer-plus10',
    timerAdjustHint: 'timer-adjust-hint',
    timerStart: 'timer-start',
    timerReset: 'timer-reset',
    timerSkip: 'timer-skip',
    timerHint: 'timer-hint',
    notesCardBtn: 'notes-card-btn',
    notesMdBtn: 'notes-md-btn',
    rwSaved: 'rw-saved',
    rwStreak: 'rw-streak',
    rwPoints: 'rw-points',
    rwTitle: 'rw-title',
    rwNext: 'rw-next',
    rwOpenBtn: 'rw-open-btn',
    rwNoiseQuick: 'rw-noise-quick',
    viewFeed: 'view-feed',
    feedForm: 'feed-form',
    feedInput: 'feed-input',
    feedAddBtn: 'feed-add-btn',
    feedImportBtn: 'feed-import-btn',
    feedImportFile: 'feed-import-file',
    feedRefreshAll: 'feed-refresh-all',
    feedShortsSeg: 'feed-shorts-seg',
    feedSuggestList: 'feed-suggest-list',
    feedStatus: 'feed-status',
    feedEmpty: 'feed-empty',
    feedChannels: 'feed-channels',
    playlistBtn: 'playlist-btn',
    dlgPlaylist: 'dlg-playlist',
    playlistUrl: 'playlist-url',
    playlistImportBtn: 'playlist-import-btn',
    playlistStatus: 'playlist-status',
    dlgRewards: 'dlg-rewards',
    dlgRwRules: 'dlg-rw-rules',
    dlgRwSaved: 'dlg-rw-saved',
    dlgRwStreak: 'dlg-rw-streak',
    dlgRwBest: 'dlg-rw-best',
    dlgRwPoints: 'dlg-rw-points',
    dlgRwWeek: 'dlg-rw-week',
    dlgRwCompletions: 'dlg-rw-completions',
    dlgRwPomo: 'dlg-rw-pomo',
    dlgRwWeekbars: 'dlg-rw-weekbars',
    dlgRwActiveTitle: 'dlg-rw-active-title',
    dlgRwTitles: 'dlg-rw-titles',
    dlgRwNoises: 'dlg-rw-noises',
    dlgRwBadgeCount: 'dlg-rw-badge-count',
    dlgRwBadges: 'dlg-rw-badges',
    noiseVolume: 'noise-volume',
    noiseStop: 'noise-stop',
    noteForm: 'note-form',
    noteInput: 'note-input',
    noteAddBtn: 'note-add-btn',
    noteTimeLabel: 'note-time-label',
    notesList: 'notes-list',
    notesCount: 'notes-count',
    notesEmpty: 'notes-empty',

    dlgCert: 'dlg-cert',
    certFormatSeg: 'cert-format-seg',
    certPreviewImg: 'cert-preview-img',
    certPreviewNote: 'cert-preview-note',
    certDownloadBtn: 'cert-download-btn',
    certShareBtn: 'cert-share-btn',

    rewardCelebration: 'reward-celebration',
    rewardFx: 'reward-fx',
    rcEyebrow: 'rc-eyebrow',
    rcMedalText: 'rc-medal-text',
    rcTodayMin: 'rc-today-min',
    rcStreak: 'rc-streak',
    rcSession: 'rc-session',
    rcStatSession: 'rc-stat-session',
    rcStatToday: 'rc-stat-today',
    rcStatStreak: 'rc-stat-streak',
    rcStatTotal: 'rc-stat-total',
    rcRewards: 'rc-rewards',
    rcExportBtn: 'rc-export-btn',
    rcArchiveBtn: 'rc-archive-btn',
    rcCloseBtn: 'rc-close-btn',
    rcCloseX: 'rc-close-x',

    viewArchive: 'view-archive',
    arStatSaved: 'ar-stat-saved',
    arStatSavedSub: 'ar-stat-saved-sub',
    arStatNotes: 'ar-stat-notes',
    arStatNotesSub: 'ar-stat-notes-sub',
    arStatSessions: 'ar-stat-sessions',
    arStatSessionsSub: 'ar-stat-sessions-sub',
    arStatStreak: 'ar-stat-streak',
    arStatStreakSub: 'ar-stat-streak-sub',
    arHeatSummary: 'ar-heat-summary',
    arHeatMonths: 'ar-heat-months',
    arHeatmap: 'ar-heatmap',
    arSessionCount: 'ar-session-count',
    arSessions: 'ar-sessions',
    arSessionsEmpty: 'ar-sessions-empty',
    arSessionsMore: 'ar-sessions-more',
    arSearch: 'ar-search',
    arSelectAll: 'ar-select-all',
    arTags: 'ar-tags',
    arExportAll: 'ar-export-all',
    arExportSelected: 'ar-export-selected',
    arCopyAll: 'ar-copy-all',
    arVideoCount: 'ar-video-count',
    arVideos: 'ar-videos',
    arEmpty: 'ar-empty',

    viewLibrary: 'view-library',
    librarySummary: 'library-summary',
    folderManageBtn: 'folder-manage-btn',
    addLinkBtn: 'add-link-btn',
    statusSeg: 'status-seg',
    libSearch: 'lib-search',
    libFolder: 'lib-folder',
    libTags: 'lib-tags',
    libraryList: 'library-list',
    libraryEmpty: 'library-empty',
    libraryEmptyTitle: 'library-empty-title',
    libraryEmptyDesc: 'library-empty-desc',
    libraryEmptyAdd: 'library-empty-add',

    viewSearch: 'view-search',
    openYoutubeSearch: 'open-youtube-search',
    searchTopics: 'search-topics',
    searchKeylessNote: 'search-keyless-note',
    searchOpenApi: 'search-open-api',
    searchReady: 'search-ready',
    searchForm: 'search-form',
    searchInput: 'search-input',
    searchSubmit: 'search-submit',
    searchExcludeShorts: 'search-exclude-shorts',
    searchLength: 'search-length',
    searchOrder: 'search-order',
    searchMeta: 'search-meta',
    searchResults: 'search-results',
    searchEmpty: 'search-empty',
    searchEmptyTitle: 'search-empty-title',
    searchEmptyDesc: 'search-empty-desc',
    searchError: 'search-error',
    searchErrorTitle: 'search-error-title',
    searchErrorDesc: 'search-error-desc',
    searchErrorRetry: 'search-error-retry',
    searchErrorKey: 'search-error-key',

    viewSettings: 'view-settings',
    themeSeg: 'theme-seg',
    fontScaleSeg: 'font-scale-seg',
    settingsTutorialBtn: 'settings-tutorial-btn',
    settingsNoiseBtn: 'settings-noise-btn',
    contactBtn: 'contact-btn',
    dlgContact: 'dlg-contact',
    settingSpeed: 'setting-speed',
    settingLock: 'setting-lock',
    settingResume: 'setting-resume',
    settingFocus: 'setting-focus',
    settingFocusCustomForm: 'setting-focus-custom-form',
    settingFocusCustom: 'setting-focus-custom',
    settingBreak: 'setting-break',
    settingSound: 'setting-sound',
    notifyStatus: 'notify-status',
    notifyBtn: 'notify-btn',
    apiStatus: 'api-status',
    settingsApiKey: 'settings-api-key',
    toggleSettingsKey: 'toggle-settings-key',
    saveApiKey: 'save-api-key',
    clearApiKey: 'clear-api-key',
    settingsProxyUrl: 'settings-proxy-url',
    proxyStatus: 'proxy-status',
    saveProxyUrl: 'save-proxy-url',
    clearProxyUrl: 'clear-proxy-url',
    testProxyBtn: 'test-proxy-btn',
    statsVideos: 'stat-videos',
    statNotes: 'stat-notes',
    statFolders: 'stat-folders',
    exportBtn: 'export-btn',
    importBtn: 'import-btn',
    importInput: 'import-input',
    resetAllBtn: 'reset-all-btn',
    installGuide: 'install-guide',
    installBtnSettings: 'install-btn-settings',
    appVersion: 'app-version',
    updateAppBtn: 'update-app-btn',

    dlgVideo: 'dlg-video',
    videoSheetName: 'video-sheet-name',
    videoStatusSeg: 'video-status-seg',
    videoFolder: 'video-folder',
    videoFolderNew: 'video-folder-new',
    videoTags: 'video-tags',
    videoTagSuggest: 'video-tag-suggest',
    videoSheetMeta: 'video-sheet-meta',
    videoDeleteBtn: 'video-delete-btn',
    videoSaveBtn: 'video-save-btn',

    dlgAdd: 'dlg-add',
    addUrl: 'add-url',
    addUrlPreview: 'add-url-preview',
    addStatusSeg: 'add-status-seg',
    addFolder: 'add-folder',
    addTags: 'add-tags',
    addAndWatchBtn: 'add-and-watch-btn',
    addSaveBtn: 'add-save-btn',

    dlgFolder: 'dlg-folder',
    folderForm: 'folder-form',
    folderNewName: 'folder-new-name',
    folderList: 'folder-list',

    dlgNote: 'dlg-note',
    noteEditTime: 'note-edit-time',
    noteEditText: 'note-edit-text',
    noteEditError: 'note-edit-error',
    noteEditSave: 'note-edit-save',

    dlgApi: 'dlg-api',
    apiModalKey: 'api-modal-key',
    apiModalEye: 'api-modal-eye',
    apiModalSave: 'api-modal-save',

    dlgPlans: 'dlg-plans',
    dlgLegal: 'dlg-legal',
    legalSeg: 'legal-seg',

    dlgConfirm: 'dlg-confirm',
    confirmTitle: 'confirm-title',
    confirmMessage: 'confirm-message',
    confirmCancel: 'confirm-cancel',
    confirmOk: 'confirm-ok',

    dlgImport: 'dlg-import',
    importSummary: 'import-summary',
    importMergeBtn: 'import-merge-btn',
    importReplaceBtn: 'import-replace-btn',

    dlgTutorial: 'dlg-tutorial',
    tutorialCta: 'tutorial-cta',
    dlgExit: 'dlg-exit',
    exitTitle: 'exit-title',
    exitQuote: 'exit-quote',
    exitStay: 'exit-stay',
    exitLeave: 'exit-leave',

    toasts: 'toasts',
  };
  for (const [key, id] of Object.entries(map)) {
    els[key] = document.getElementById(id);
  }
  els.tabbar = document.querySelector('.tabbar');
  els.views = $$('.view');
  els.tabBtns = $$('.tab-btn');
  els.themeToggleUse = els.themeToggle?.querySelector('use');
  els.timerPresetChips = $$('.preset-chip', els.timerPresets);
  els.speedChips = $$('.speed-chip', els.speedRow);
}

function init() {
  cacheElements();
  initI18n();
  applyTheme(data.settings.theme, { persist: false });
  applyFontScale(data.settings.fontScale || 'normal', { persist: false });
  wireDialogs();
  initPlayer();
  initTimer();
  wireEvents();
  hall = initHall({
    getStats: () => ({
      savedSec: data.rewards.savedSec || 0,
      streak: data.rewards.streak || 0,
      bestStreak: data.rewards.bestStreak || 0,
      points: data.rewards.lifetimePoints || 0,
    }),
  });
  // v1.5.5 — History API back stack: tabs, dialogs, player view & exit guard.
  nav = initNavManager({
    initialTab: activeTab,
    getActiveTab: () => activeTab,
    onTabApply: (tab) => switchTab(tab, { fromNav: true }),
    onPlayerExit: () => backToHome({ fromNav: true }),
    onExitRequest: () => openExitDialog(),
  });
  if (els.dlgExit) nav.markUntrackedDialog(els.dlgExit);
  renderPointRules();
  onLanguageChange(() => {
    try {
      updateDocumentTitle(timer.getSnapshot());
      renderPointRules();
      if (els.dlgExit && els.dlgExit.open && els.exitQuote) {
        els.exitQuote.textContent = pickExitQuote(getLanguage());
      }
      if (els.dlgCert && els.dlgCert.open) {
        const video = currentVideo();
        if (video) updateCertDialog(video, certFormat());
      }
    } catch (error) {
      /* best-effort refresh of non-DOM text */
    }
  });

  els.appVersion.textContent = APP_VERSION;
  updateOnlineStatus(false);
  evaluateRewards(data.rewards);
  renderRecent();
  renderLibrary();
  renderArchive();
  renderRewards();
  renderFeed();
  renderSettings();
  renderSearchView();
  renderSearchResults();
  autosizeFeedInput();
  handleLaunchParameters();
  registerServiceWorker();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
