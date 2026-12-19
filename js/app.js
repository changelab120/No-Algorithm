// No Distraction — main application controller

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
import { searchYouTube, SearchError, clearSearchCache } from './search.js';

// ---------------------------------------------------------------------------
// App state
// ---------------------------------------------------------------------------
let data = loadState();
let activeTab = 'watch';
let currentVideoId = null;

let player = null;
let timer = null;

let playerReady = false;
let playerLoading = false;
let playerHasError = false;
let playerEnded = false;
let hasStartedPlayback = false;
let playerState = 'unstarted';
let playerLoadTimeout = null;
let playRate = 1;
let currentStartTime = 0;
let currentDuration = 0;
let isSeeking = false;
let lastPositionSavedAt = 0;
let lockChipTimer = null;
let audioCtx = null;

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
// Theme
// ---------------------------------------------------------------------------
function applyTheme(theme, { persist = true } = {}) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'light' ? '#f3f5f8' : '#0b0e13');
  if (els.themeToggleUse) els.themeToggleUse.setAttribute('href', t === 'dark' ? '#i-sun' : '#i-moon');
  if (els.themeToggle) {
    els.themeToggle.setAttribute('aria-label', t === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
  }
  if (els.themeSeg) updateSegActive(els.themeSeg, 'themeChoice', t);
  if (persist) {
    data.settings.theme = t;
    persistNow();
  }
}

// ---------------------------------------------------------------------------
// Tabs & navigation
// ---------------------------------------------------------------------------
function switchTab(tab) {
  const target = ['watch', 'library', 'search', 'settings'].includes(tab) ? tab : 'watch';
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
  else if (target === 'search') renderSearchView();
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
    history.replaceState(null, '', location.pathname);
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
  if (tab && ['watch', 'library', 'search', 'settings'].includes(tab)) {
    cleanLaunchUrl();
    switchTab(tab);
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
      const parts = [STATUS_LABEL[video.status] || ''];
      if (video.lastPosition > 5) parts.push(`${formatTime(video.lastPosition)}에서 멈춤`);
      else parts.push(formatRelativeDate(video.lastWatchedAt));
      return `<button type="button" class="recent-item" data-video-id="${esc(video.id)}">
        <span class="recent-thumb">
          <img src="${esc(video.thumbnail || thumbnailUrl(video.id))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">
        </span>
        <span class="recent-info">
          <span class="recent-title">${esc(title)}</span>
          <span class="recent-sub">${esc(parts.filter(Boolean).join(' · '))}</span>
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

  const showSpinner = !playerHasError && (playerLoading || playerState === 'buffering');
  els.playerBuffering.hidden = !showSpinner;

  const showBigPlay =
    playerReady &&
    !playerHasError &&
    !playerEnded &&
    !active &&
    (playerState === 'paused' || playerState === 'unstarted' || playerState === 'cued');
  els.playerBigplay.hidden = !showBigPlay;

  els.playerEnded.hidden = !playerEnded || playerHasError;
  // Keep the thumbnail poster visible above the iframe until playback actually starts.
  els.playerPoster.hidden = playerHasError || hasStartedPlayback;
}

function openVideo(videoId, { startTime = null, autoplay = true, silent = false } = {}) {
  if (!isValidVideoId(videoId)) {
    toast('올바른 유튜브 영상이 아니에요.', { type: 'error' });
    return;
  }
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
  playerState = 'unstarted';
  playRate = Number(data.settings.defaultRate) || 1;
  currentStartTime = Math.max(0, Math.floor(startTime || 0));
  currentDuration = 0;

  els.playerFrame.classList.remove('has-error');
  els.playerFrame.classList.toggle('unlocked', !data.settings.lockPlayer);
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

function handlePlayerReady({ duration, rate }) {
  clearPlayerLoadTimeout();
  if (!currentVideoId) return;
  playerReady = true;
  playerLoading = false;
  playerHasError = false;

  const video = currentVideo();
  if (video) {
    if (duration > 0) video.duration = Math.round(duration);
    if (video.embedBlocked) video.embedBlocked = false;
    video.updatedAt = Date.now();
    persistSoon();
  }
  if (duration > 0) {
    currentDuration = duration;
    els.timeTotal.textContent = formatTime(duration);
  }

  if (currentStartTime > 0 && player) {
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

  if (state === 'playing') {
    playerEnded = false;
    hasStartedPlayback = true;
    els.playerEnded.hidden = true;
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
  }
  if (state === 'paused') {
    saveCurrentPosition();
  }
  updatePlayerOverlay();
}

function handlePlayerError(code) {
  clearPlayerLoadTimeout();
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

function backToHome() {
  saveCurrentPosition(true);
  clearPlayerLoadTimeout();
  if (player) player.destroy();
  currentVideoId = null;
  playerReady = false;
  playerLoading = false;
  playerHasError = false;
  playerEnded = false;
  hasStartedPlayback = false;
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
  if (changed && currentVideoId && playerReady && !playerHasError && player) {
    const current = player.getCurrentTime();
    const playing = player.isActive();
    const video = currentVideo();
    if (video) startPlayer(video, { startTime: current, autoplay: playing });
    toast(
      value
        ? '집중 잠금을 켰어요. 플레이어를 눌러도 유튜브 앱으로 나가지 않아요.'
        : '직접 조작 모드 — 유튜브 로고를 누르면 외부로 이동할 수 있어요.',
      { type: value ? 'info' : 'warn', duration: 2800 }
    );
  }
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------
function renderNotes() {
  const video = currentVideo();
  const notes = video ? [...video.notes].sort((a, b) => a.time - b.time || a.createdAt - b.createdAt) : [];
  els.notesCount.textContent = String(notes.length);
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
  els.noteInput.value = '';
  renderNotes();
  renderPlayerMeta();
  toast(`${formatTime(time)}에 메모를 기록했어요.`, { type: 'success', duration: 2200 });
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
const RING_CIRCUMFERENCE = 2 * Math.PI * 34;

function initTimer() {
  els.timerRingFg.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
  els.timerRingFg.style.strokeDashoffset = `${RING_CIRCUMFERENCE}`;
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

  const offset = RING_CIRCUMFERENCE * (1 - clamp(snap.progress, 0, 1));
  els.timerRingFg.style.strokeDashoffset = `${offset}`;

  els.timerCard.classList.toggle('is-break', isBreak);
  els.timerCard.classList.toggle('is-running', snap.status === 'running');
  els.timerCard.classList.toggle('is-stopwatch', isStopwatch);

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
      (!isStopwatch && snap.phase === 'focus' && Math.abs(snap.timeMs - snap.totalMs) < 50));
  els.timerReset.disabled = idleAtStart;
  els.timerSkip.hidden = !(snap.mode === 'pomodoro' && snap.phase === 'break');

  const showPresets = snap.mode === 'pomodoro' && snap.status === 'idle' && snap.phase === 'focus';
  els.timerPresets.hidden = !showPresets;
  els.timerPresetChips.forEach((chip) => {
    chip.classList.toggle('active', Number(chip.dataset.focus) === Number(data.settings.focusMin));
  });

  let chipText = '타이머';
  if (snap.status === 'running' || snap.status === 'paused') {
    if (isStopwatch) {
      chipText = formatStopwatch(snap.timeMs).slice(0, 5);
    } else {
      chipText = `${snap.phase === 'break' ? '휴식' : '집중'} ${formatTime(Math.ceil(snap.timeMs / 1000))}`;
    }
  }
  if (els.jumpTimerLabel.textContent !== chipText) els.jumpTimerLabel.textContent = chipText;
  els.jumpTimer.classList.toggle('is-active-timer', snap.status === 'running');

  updateTimerHint();
  updateDocumentTitle(snap);
}

function updateDocumentTitle(snap) {
  const base = 'No Distraction — 보고 싶은 영상만, 집중해서 보기';
  let title = base;
  if (snap.status === 'running' || snap.status === 'paused') {
    if (snap.mode === 'stopwatch') {
      title = `${formatStopwatch(snap.timeMs).slice(0, 5)} · No Distraction`;
    } else {
      title = `${snap.phase === 'break' ? '휴식' : '집중'} ${formatTime(
        Math.ceil(snap.timeMs / 1000)
      )} · No Distraction`;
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
    new Notification(title, {
      body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'no-distraction-timer',
    });
  } catch (error) {
    /* some browsers only allow notifications from a service worker */
  }
}

function handleTimerComplete({ type }) {
  if (type === 'focus') {
    playChime('focus');
    vibrate([180, 90, 180]);
    const body = `${data.settings.breakMin}분 휴식 시간이에요. 잠시 눈을 쉬어 보세요.`;
    notify('집중 완료!', body);
    toast(`집중 완료! ${data.settings.breakMin}분 휴식 시간이에요.`, { type: 'success', duration: 5000 });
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
      <p class="lib-meta">${noteCount ? `${icon('note', 'ic-xs')} 메모 ${noteCount}` : '메모 없음'}${
        video.lastWatchedAt ? ` · ${formatRelativeDate(video.lastWatchedAt)} 시청` : ''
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
    ? `마지막 시청 ${formatRelativeDate(video.lastWatchedAt)}`
    : '아직 시청 전';
  const duration = video.duration > 0 ? ` · 길이 ${formatTime(video.duration)}` : '';
  const paused = video.lastPosition > 5 ? ` · ${formatTime(video.lastPosition)}에서 멈춤` : '';
  els.videoSheetMeta.textContent = `메모 ${noteCount}개 · ${watched}${duration}${paused}`;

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
    message: `'${video.title || `YouTube 영상 ${video.id}`}' 영상과 타임스탬프 메모 ${noteCount}개가 이 기기에서 삭제돼요.`,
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
  const hasKey = Boolean(data.settings.apiKey);
  els.searchNoKey.hidden = hasKey;
  els.searchReady.hidden = !hasKey;
  if (!hasKey) return;

  els.searchExcludeShorts.checked = data.settings.search.excludeShorts;
  els.searchLength.value = data.settings.search.length;
  els.searchOrder.value = data.settings.search.order;
  syncSearchLengthAvailability();
  renderSearchResults();
}

function resultCardHtml(item) {
  const saved = Boolean(getVideo(item.id));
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
    els.searchErrorRetry.hidden = !['network', 'timeout', 'http', 'rate', 'unknown', 'parse'].includes(
      error.code
    );
    els.searchErrorKey.hidden = ![
      'no-key',
      'bad-key',
      'api-disabled',
      'referer',
      'forbidden',
      'quota',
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
  els.searchMeta.hidden = false;
  els.searchMeta.innerHTML = `<span class="search-meta-text">${esc(parts.join(' · '))}</span><span class="search-meta-key">내 API 키 사용 중</span>`;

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
  const apiKey = data.settings.apiKey;
  if (!apiKey) {
    renderSearchView();
    return;
  }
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
      apiKey,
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

function openApiDialog() {
  els.apiModalKey.value = data.settings.apiKey || '';
  els.apiModalKey.type = 'password';
  els.apiModalEye.textContent = '보기';
  els.dlgApi.showModal();
  setTimeout(() => els.apiModalKey.focus(), 50);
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
  updateChipButtons(els.settingSpeed, 'rate', data.settings.defaultRate);
  updateChipButtons(els.settingFocus, 'focus', data.settings.focusMin);
  updateChipButtons(els.settingBreak, 'break', data.settings.breakMin);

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
    anchor.download = `no-distraction-backup-${formatDateCompact()}.json`;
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
  applyTheme('dark', { persist: false });
  timer.reset();
  if (timer.mode !== 'pomodoro') timer.setMode('pomodoro');
  timer.configure();
  renderSettings();
  renderLibrary();
  renderRecent();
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
  els.themeToggle.addEventListener('click', () => {
    const next = data.settings.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });
  els.installBtn.addEventListener('click', triggerInstall);
  els.installBtnSettings.addEventListener('click', triggerInstall);
  els.tabbar.addEventListener('click', (event) => {
    const button = event.target.closest('.tab-btn');
    if (button) switchTab(button.dataset.tab);
  });
  document.addEventListener('click', (event) => {
    const nav = event.target.closest('[data-nav]');
    if (nav) switchTab(nav.dataset.nav);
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
  els.jumpTimer.addEventListener('click', () => {
    els.timerCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
    els.timerCard.classList.remove('pulse');
    void els.timerCard.offsetWidth;
    els.timerCard.classList.add('pulse');
  });

  els.playToggle.addEventListener('click', togglePlayback);
  els.skipBack.addEventListener('click', () => {
    if (playerReady) player.seekBy(-10);
  });
  els.skipFwd.addEventListener('click', () => {
    if (playerReady) player.seekBy(10);
  });
  els.playerScrim.addEventListener('click', () => {
    if (!playerReady || playerHasError) return;
    player.togglePlay();
    showLockChip(
      data.settings.lockPlayer
        ? '집중 잠금 — 유튜브 앱으로 나가지 않아요'
        : '직접 조작 모드 — 유튜브로 이동할 수 있어요',
      1500
    );
  });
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
    videoInfoBtn: 'video-info-btn',
    playerFrame: 'player-frame',
    ytPlayer: 'yt-player',
    playerPoster: 'player-poster',
    playerScrim: 'player-scrim',
    playerBuffering: 'player-buffering',
    playerBigplay: 'player-bigplay',
    playerLockChip: 'player-lock-chip',
    playerLockChipText: 'player-lock-chip-text',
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
    timerCard: 'timer-card',
    timerModeSeg: 'timer-mode-seg',
    timerRingFg: 'timer-ring-fg',
    timerPhase: 'timer-phase',
    timerTime: 'timer-time',
    timerPresets: 'timer-presets',
    timerStart: 'timer-start',
    timerReset: 'timer-reset',
    timerSkip: 'timer-skip',
    timerHint: 'timer-hint',
    noteForm: 'note-form',
    noteInput: 'note-input',
    noteAddBtn: 'note-add-btn',
    noteTimeLabel: 'note-time-label',
    notesList: 'notes-list',
    notesCount: 'notes-count',
    notesEmpty: 'notes-empty',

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
    searchNoKey: 'search-no-key',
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
    settingSpeed: 'setting-speed',
    settingLock: 'setting-lock',
    settingResume: 'setting-resume',
    settingFocus: 'setting-focus',
    settingBreak: 'setting-break',
    settingSound: 'setting-sound',
    notifyStatus: 'notify-status',
    notifyBtn: 'notify-btn',
    apiStatus: 'api-status',
    settingsApiKey: 'settings-api-key',
    toggleSettingsKey: 'toggle-settings-key',
    saveApiKey: 'save-api-key',
    clearApiKey: 'clear-api-key',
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

    dlgConfirm: 'dlg-confirm',
    confirmTitle: 'confirm-title',
    confirmMessage: 'confirm-message',
    confirmCancel: 'confirm-cancel',
    confirmOk: 'confirm-ok',

    dlgImport: 'dlg-import',
    importSummary: 'import-summary',
    importMergeBtn: 'import-merge-btn',
    importReplaceBtn: 'import-replace-btn',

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
  applyTheme(data.settings.theme, { persist: false });
  wireDialogs();
  initPlayer();
  initTimer();
  wireEvents();

  els.appVersion.textContent = APP_VERSION;
  updateOnlineStatus(false);
  renderRecent();
  renderLibrary();
  renderSettings();
  renderSearchView();
  renderSearchResults();
  handleLaunchParameters();
  registerServiceWorker();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
