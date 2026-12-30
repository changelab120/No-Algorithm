// No Algorithm — localStorage state, sanitization, backup export/import

import { isValidVideoId } from './parser.js';
import { clamp, uid } from './util.js';

export const STORAGE_KEY = 'no-distraction:v1';
export const APP_VERSION = '1.6.0';

export const STATUSES = ['todo', 'learning', 'done'];
export const STATUS_LABEL = {
  todo: '나중에 볼',
  learning: '학습 중',
  done: '완료',
};
export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
export const FOCUS_OPTIONS = [5, 10, 15, 25, 35, 45, 60, 90];
export const BREAK_OPTIONS = [5, 10];
export const LENGTH_OPTIONS = ['any', 'short', 'medium', 'long'];
export const ORDER_OPTIONS = ['relevance', 'viewCount', 'date'];
export const THEMES = ['dark', 'light', 'sketch'];
export const CERT_FORMATS_STORED = ['story', 'feed', 'square'];
// v1.6.0 — all-age font size: normal / large / xlarge (CSS zoom on <html>)
export const FONT_SCALES = ['normal', 'large', 'xlarge'];

export function defaultSettings() {
  return {
    theme: 'light',
    monoTheme: true, // v1.3: one-time switch of pre-v1.3 (dark-default) saves to the white monochrome default
    themeChosen: false, // v1.5.7: true once the user picks a theme in settings / header toggle
    fontScale: 'normal', // v1.6.0: 'normal' | 'large' | 'xlarge'
    lightDefault: true, // v1.5.7: one-time marker — earlier saves defaulted to 'sketch'
    defaultRate: 1,
    lockPlayer: true,
    rememberPosition: true,
    focusMin: 25,
    breakMin: 5,
    soundEnabled: true,
    certFormat: 'story',
    apiKey: '',
    searchProxyUrl: '',
    feedIncludeShorts: false,
    search: {
      excludeShorts: true,
      length: 'any',
      order: 'relevance',
    },
  };
}

export function defaultRewards() {
  return {
    points: 0,
    lifetimePoints: 0,
    savedSec: 0,
    watchSec: 0,
    streak: 0,
    bestStreak: 0,
    lastActiveDate: '',
    pomodoros: 0,
    completions: 0,
    notesAdded: 0,
    badges: [],
    titles: [],
    activeTitle: '',
    daily: {},
  };
}

export function defaultFeed() {
  return { channels: [] };
}

export function createDefaultState() {
  return {
    version: 1,
    settings: defaultSettings(),
    videos: [],
    folders: [],
    rewards: defaultRewards(),
    feed: defaultFeed(),
    sessions: [],
    lastVideoId: null,
    updatedAt: Date.now(),
  };
}

/** Completed study sessions: video completions and focus-timer runs. */
export function sanitizeSessions(raw) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== 'object') continue;
    let id = asString(item.id, 60) || uid('ses');
    if (seen.has(id)) id = uid('ses');
    const at = Math.round(asNumber(item.at, 0));
    if (!at) continue;
    seen.add(id);
    const kind = item.kind === 'video' ? 'video' : 'focus';
    const sec = toNonNegInt(item.sec, 86400);
    out.push({
      id,
      kind,
      at,
      dateKey: /^\d{4}-\d{2}-\d{2}$/.test(item.dateKey) ? item.dateKey : '',
      sec,
      minutes: clamp(Math.round(asNumber(item.minutes, Math.round(sec / 60))), 0, 1440),
      videoId: isValidVideoId(asString(item.videoId, 20).trim()) ? asString(item.videoId, 20).trim() : null,
      title: asString(item.title, 160).trim(),
      points: toNonNegInt(item.points, 10000),
    });
  }
  out.sort((a, b) => b.at - a.at);
  return out.slice(0, 500);
}

function asString(value, max = 500) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function asNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeProxyUrl(raw) {
  const value = asString(raw, 300).trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(value) ? value : '';
}

export function sanitizeSettings(raw) {
  const defaults = defaultSettings();
  if (!raw || typeof raw !== 'object') return defaults;
  const search = raw.search && typeof raw.search === 'object' ? raw.search : {};
  return {
    theme: THEMES.includes(raw.theme) ? raw.theme : 'light',
    monoTheme: raw.monoTheme === true,
    themeChosen: raw.themeChosen === true,
    lightDefault: raw.lightDefault === true,
    fontScale: FONT_SCALES.includes(raw.fontScale) ? raw.fontScale : 'normal',
    defaultRate: PLAYBACK_RATES.includes(Number(raw.defaultRate))
      ? Number(raw.defaultRate)
      : defaults.defaultRate,
    lockPlayer: raw.lockPlayer !== false,
    rememberPosition: raw.rememberPosition !== false,
    focusMin: clamp(Math.round(asNumber(raw.focusMin, defaults.focusMin)), 1, 180),
    breakMin: clamp(Math.round(asNumber(raw.breakMin, defaults.breakMin)), 1, 60),
    soundEnabled: raw.soundEnabled !== false,
    certFormat: CERT_FORMATS_STORED.includes(raw.certFormat) ? raw.certFormat : 'story',
    apiKey: asString(raw.apiKey, 200).trim(),
    searchProxyUrl: sanitizeProxyUrl(raw.searchProxyUrl),
    feedIncludeShorts: raw.feedIncludeShorts === true,
    search: {
      excludeShorts: search.excludeShorts !== false,
      length: LENGTH_OPTIONS.includes(search.length) ? search.length : 'any',
      order: ORDER_OPTIONS.includes(search.order) ? search.order : 'relevance',
    },
  };
}

export function normalizeTags(input) {
  let list = [];
  if (Array.isArray(input)) list = input;
  else if (typeof input === 'string') list = input.split(',');
  const seen = new Set();
  const out = [];
  for (const item of list) {
    let tag = asString(String(item ?? ''), 40)
      .trim()
      .replace(/^#+/, '')
      .trim()
      .replace(/\s+/g, ' ');
    if (!tag) continue;
    tag = tag.slice(0, 24);
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 10) break;
  }
  return out;
}

export function sanitizeVideo(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = asString(raw.id, 20).trim();
  if (!isValidVideoId(id)) return null;

  const now = Date.now();
  const notes = [];
  const seenNotes = new Set();
  if (Array.isArray(raw.notes)) {
    for (const note of raw.notes) {
      if (!note || typeof note !== 'object') continue;
      const text = asString(note.text, 2000).trim();
      if (!text) continue;
      let noteId = asString(note.id, 40) || uid('note');
      if (seenNotes.has(noteId)) noteId = uid('note');
      seenNotes.add(noteId);
      notes.push({
        id: noteId,
        time: Math.max(0, Math.floor(asNumber(note.time, 0))),
        text,
        createdAt: asNumber(note.createdAt, now),
        updatedAt: asNumber(note.updatedAt, asNumber(note.createdAt, now)),
      });
    }
  }
  notes.sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);

  return {
    id,
    title: asString(raw.title, 300).trim(),
    author: asString(raw.author, 120).trim(),
    thumbnail: asString(raw.thumbnail, 500).trim(),
    status: STATUSES.includes(raw.status) ? raw.status : 'learning',
    folder: asString(raw.folder, 24).trim() || null,
    tags: normalizeTags(raw.tags),
    notes,
    addedAt: asNumber(raw.addedAt, now),
    updatedAt: asNumber(raw.updatedAt, now),
    lastWatchedAt: Math.max(0, asNumber(raw.lastWatchedAt, 0)),
    lastPosition: Math.max(0, Math.floor(asNumber(raw.lastPosition, 0))),
    duration: Math.max(0, Math.round(asNumber(raw.duration, 0))),
    embedBlocked: raw.embedBlocked === true,
    metaLoaded: raw.metaLoaded === true,
  };
}

function sanitizeFolder(raw) {
  let source = raw;
  if (typeof source === 'string') source = { name: source };
  if (!source || typeof source !== 'object') return null;
  const name = asString(source.name, 24).replace(/\s+/g, ' ').trim();
  if (!name) return null;
  return {
    id: asString(source.id, 40) || uid('folder'),
    name,
    createdAt: asNumber(source.createdAt, Date.now()),
  };
}

function toNonNegInt(value, max = Number.MAX_SAFE_INTEGER) {
  return clamp(Math.round(asNumber(value, 0)), 0, max);
}

export function sanitizeRewards(raw) {
  const base = defaultRewards();
  if (!raw || typeof raw !== 'object') return base;
  const badges = [];
  const seen = new Set();
  for (const item of Array.isArray(raw.badges) ? raw.badges : []) {
    const id = typeof item === 'string' ? item : asString(item?.id, 60);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    badges.push({ id, earnedAt: asNumber(item?.earnedAt, Date.now()) });
  }
  const titles = [...new Set((Array.isArray(raw.titles) ? raw.titles : []).map((t) => asString(t, 60)).filter(Boolean))];
  const daily = {};
  const sourceDaily = raw.daily && typeof raw.daily === 'object' ? raw.daily : {};
  const keys = Object.keys(sourceDaily).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort().slice(-90);
  for (const key of keys) {
    const d = sourceDaily[key] && typeof sourceDaily[key] === 'object' ? sourceDaily[key] : {};
    daily[key] = {
      points: toNonNegInt(d.points, 1e7),
      savedSec: toNonNegInt(d.savedSec, 1e9),
      pomodoros: toNonNegInt(d.pomodoros, 1e6),
      completions: toNonNegInt(d.completions, 1e6),
      notes: toNonNegInt(d.notes, 1e6),
      watchSec: toNonNegInt(d.watchSec, 1e9),
    };
  }
  const activeTitle = asString(raw.activeTitle, 60);
  return {
    points: toNonNegInt(raw.points, 1e7),
    lifetimePoints: Math.max(toNonNegInt(raw.lifetimePoints, 1e7), toNonNegInt(raw.points, 1e7)),
    savedSec: toNonNegInt(raw.savedSec, 1e9),
    watchSec: toNonNegInt(raw.watchSec, 1e9),
    streak: toNonNegInt(raw.streak, 100000),
    bestStreak: Math.max(toNonNegInt(raw.bestStreak, 100000), toNonNegInt(raw.streak, 100000)),
    lastActiveDate: /^\d{4}-\d{2}-\d{2}$/.test(raw.lastActiveDate) ? raw.lastActiveDate : '',
    pomodoros: toNonNegInt(raw.pomodoros, 1e6),
    completions: toNonNegInt(raw.completions, 1e6),
    notesAdded: toNonNegInt(raw.notesAdded, 1e6),
    badges,
    titles,
    activeTitle: titles.includes(activeTitle) ? activeTitle : '',
    daily,
  };
}

export function sanitizeFeed(raw) {
  const channels = [];
  const seen = new Set();
  for (const item of Array.isArray(raw?.channels) ? raw.channels : []) {
    if (!item || typeof item !== 'object') continue;
    const channelId = asString(item.channelId, 40).trim();
    if (!/^UC[\w-]{20,}$/.test(channelId) || seen.has(channelId)) continue;
    seen.add(channelId);
    const videos = [];
    const seenVideos = new Set();
    for (const v of Array.isArray(item.videos) ? item.videos : []) {
      if (!v || typeof v !== 'object') continue;
      const id = asString(v.id, 20).trim();
      if (!isValidVideoId(id) || seenVideos.has(id)) continue;
      seenVideos.add(id);
      videos.push({
        id,
        title: asString(v.title, 300).trim(),
        author: asString(v.author, 120).trim(),
        thumbnail: asString(v.thumbnail, 500).trim(),
        publishedAt: asString(v.publishedAt, 40).trim(),
        isShort: v.isShort === true,
      });
    }
    channels.push({
      id: asString(item.id, 60) || uid('channel'),
      channelId,
      input: asString(item.input, 300).trim(),
      title: asString(item.title, 200).trim(),
      handle: asString(item.handle, 80).trim(),
      thumbnail: asString(item.thumbnail, 500).trim(),
      addedAt: asNumber(item.addedAt, Date.now()),
      lastFetchedAt: asNumber(item.lastFetchedAt, 0),
      apiLoaded: item.apiLoaded === true,
      apiNextPageToken: asString(item.apiNextPageToken, 400).trim(),
      videos: videos.slice(0, 500),
    });
    if (channels.length >= 30) break;
  }
  return { channels };
}

export function normalizeState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object') return base;

  const settings = sanitizeSettings(raw.settings);

  const folders = [];
  const folderKeys = new Set();
  for (const item of Array.isArray(raw.folders) ? raw.folders : []) {
    const folder = sanitizeFolder(item);
    if (!folder) continue;
    const key = folder.name.toLowerCase();
    if (folderKeys.has(key)) continue;
    folderKeys.add(key);
    folders.push(folder);
  }

  const videoMap = new Map();
  for (const item of Array.isArray(raw.videos) ? raw.videos : []) {
    const video = sanitizeVideo(item);
    if (!video) continue;

    if (video.folder) {
      const existing = folders.find((f) => f.name.toLowerCase() === video.folder.toLowerCase());
      if (existing) {
        video.folder = existing.name;
      } else {
        const created = { id: uid('folder'), name: video.folder.slice(0, 24), createdAt: Date.now() };
        folders.push(created);
        folderKeys.add(created.name.toLowerCase());
        video.folder = created.name;
      }
    }

    const previous = videoMap.get(video.id);
    if (!previous) {
      videoMap.set(video.id, video);
      continue;
    }
    const newer = (video.updatedAt || 0) >= (previous.updatedAt || 0) ? video : previous;
    const noteIds = new Set(newer.notes.map((n) => n.id));
    for (const note of [...previous.notes, ...video.notes]) {
      if (!noteIds.has(note.id)) {
        newer.notes.push(note);
        noteIds.add(note.id);
      }
    }
    newer.notes.sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);
    videoMap.set(video.id, newer);
  }

  const lastVideoId =
    typeof raw.lastVideoId === 'string' && videoMap.has(raw.lastVideoId) ? raw.lastVideoId : null;

  return {
    version: 1,
    settings,
    videos: [...videoMap.values()],
    folders,
    rewards: sanitizeRewards(raw.rewards),
    feed: sanitizeFeed(raw.feed),
    sessions: sanitizeSessions(raw.sessions),
    lastVideoId,
    updatedAt: asNumber(raw.updatedAt, Date.now()),
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    const state = normalizeState(parsed);
    // v1.3 (monochrome white default): saves created before this release had
    // theme 'dark' only because it was the old default. Move them once to the
    // default of this release ('light', was 'sketch' until v1.5.6), then
    // remember the user's own later theme choice.
    let dirty = false;
    if (!state.settings.monoTheme) {
      state.settings.theme = 'light';
      state.settings.monoTheme = true;
      dirty = true;
    }
    // v1.5.7: the first-visit default is now 'light' (was 'sketch'). Saves from
    // the sketch-default era that never had an explicit pick move to 'light'
    // once; a theme the user chose (themeChosen) is kept as it is.
    if (!state.settings.lightDefault) {
      if (!state.settings.themeChosen && state.settings.theme === 'sketch') {
        state.settings.theme = 'light';
      }
      state.settings.lightDefault = true;
      dirty = true;
    }
    if (dirty) saveState(state);
    return state;
  } catch (error) {
    return createDefaultState();
  }
}

export function saveState(state) {
  try {
    state.updatedAt = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

export function countStats(state) {
  const notes = state.videos.reduce((sum, v) => sum + (v.notes?.length || 0), 0);
  return { videos: state.videos.length, notes, folders: state.folders.length };
}

export function buildExport(state) {
  const payload = {
    app: 'no-distraction',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      version: 1,
      settings: { ...state.settings, apiKey: '' },
      videos: state.videos,
      folders: state.folders,
      rewards: state.rewards,
      feed: state.feed,
      sessions: state.sessions || [],
    },
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImport(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('파일이 비어 있어요.');
  }
  if (text.length > 5 * 1024 * 1024) {
    throw new Error('파일이 너무 커요. 5MB 이하의 백업 파일만 가져올 수 있어요.');
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error('JSON 파일을 읽을 수 없어요. No Algorithm에서 내보낸 백업 파일인지 확인해 주세요.');
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('백업 파일 형식이 올바르지 않아요.');
  }
  const source = raw.app === 'no-distraction' && raw.data ? raw.data : raw;
  if (!source || !Array.isArray(source.videos)) {
    throw new Error('No Algorithm 백업 파일이 아니에요. (영상 목록이 없어요)');
  }
  const imported = normalizeState(source);
  imported.settings.apiKey = ''; // never import API keys from a backup file
  return { imported, stats: countStats(imported) };
}

export function applyImport(current, imported, mode = 'merge') {
  const currentKey = current.settings.apiKey;

  if (mode === 'replace') {
    const next = normalizeState(imported);
    next.settings.apiKey = currentKey;
    next.lastVideoId = null;
    return next;
  }

  const merged = normalizeState(current);
  merged.updatedAt = Date.now();

  for (const folder of imported.folders) {
    if (!merged.folders.some((f) => f.name.toLowerCase() === folder.name.toLowerCase())) {
      merged.folders.push(folder);
    }
  }

  const byId = new Map(merged.videos.map((v) => [v.id, v]));
  for (const incoming of imported.videos) {
    const existing = byId.get(incoming.id);
    if (!existing) {
      if (
        incoming.folder &&
        !merged.folders.some((f) => f.name.toLowerCase() === incoming.folder.toLowerCase())
      ) {
        merged.folders.push({ id: uid('folder'), name: incoming.folder, createdAt: Date.now() });
      }
      merged.videos.push(incoming);
      byId.set(incoming.id, incoming);
      continue;
    }
    const noteIds = new Set(existing.notes.map((n) => n.id));
    for (const note of incoming.notes) {
      if (!noteIds.has(note.id)) {
        existing.notes.push(note);
        noteIds.add(note.id);
      }
    }
    existing.notes.sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);
    if (!existing.title && incoming.title) existing.title = incoming.title;
    if (!existing.author && incoming.author) existing.author = incoming.author;
    if (!existing.thumbnail && incoming.thumbnail) existing.thumbnail = incoming.thumbnail;
    if (!existing.tags.length && incoming.tags.length) existing.tags = incoming.tags;
    existing.updatedAt = Math.max(existing.updatedAt || 0, incoming.updatedAt || 0);
  }

  const currentFeedIds = new Set(merged.feed.channels.map((c) => c.channelId));
  for (const channel of imported.feed?.channels || []) {
    if (!currentFeedIds.has(channel.channelId)) merged.feed.channels.push(channel);
  }

  const sessionIds = new Set((merged.sessions || []).map((s) => s.id));
  for (const session of imported.sessions || []) {
    if (!sessionIds.has(session.id)) {
      merged.sessions.push(session);
      sessionIds.add(session.id);
    }
  }
  merged.sessions.sort((a, b) => b.at - a.at);
  merged.sessions = merged.sessions.slice(0, 500);

  merged.settings.apiKey = currentKey;
  return normalizeState(merged);
}
