// No Distraction — keyword-only YouTube search with multiple keyless-friendly backends:
//   1) personal Cloudflare Worker proxy (workers/youtube-search-proxy.js, 24h cache) — preferred
//   2) the user's own YouTube Data API v3 key
//   3) automatic fallback to public Invidious / Piped instances when neither is set
//      or the quota/keys are exhausted (403/429).

import { parseIsoDuration, thumbnailUrl } from './parser.js';

export const API_BASE = 'https://www.googleapis.com/youtube/v3';
export const SHORTS_MAX_SECONDS = 180; // YouTube counts Shorts up to 3 minutes

export const PUBLIC_INVIDIOUS = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
  'https://iv.melmac.space',
  'https://invidious.privacyredirect.com',
];

export const PUBLIC_PIPED = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.yt',
];

export class SearchError extends Error {
  constructor(message, code = 'unknown', { backend = '', cause = null, fallbackMessage = '' } = {}) {
    super(message);
    this.name = 'SearchError';
    this.code = code;
    this.backend = backend;
    this.fallbackMessage = fallbackMessage;
    if (cause) this.cause = cause;
  }
}

/** Accepts e.g. https://my-proxy.workers.dev (trailing slash / spaces stripped). */
export function normalizeProxyUrl(value) {
  const v = String(value || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(v) ? v : '';
}

/** True when either a worker proxy URL or an API key allows search. */
export function hasSearchAccess(settings) {
  return Boolean(String(settings?.apiKey || '').trim() || normalizeProxyUrl(settings?.searchProxyUrl));
}

/** Which backends are configured, in priority order. (Invidious/Piped is always the last resort.) */
export function searchBackends(settings) {
  const list = [];
  const proxy = normalizeProxyUrl(settings?.searchProxyUrl);
  const key = String(settings?.apiKey || '').trim();
  if (proxy) list.push({ type: 'proxy', label: 'Worker 프록시', proxyUrl: proxy, apiKey: '' });
  if (key) list.push({ type: 'key', label: '내 API 키', proxyUrl: '', apiKey: key });
  return list;
}

function buildApiUrl(auth, path, params) {
  const key = String(auth?.apiKey || '').trim();
  const proxy = normalizeProxyUrl(auth?.proxyUrl);
  const search = new URLSearchParams(params);
  if (proxy) {
    // Priority 1: the Cloudflare Worker proxy (it holds the real API key + 24h cache).
    return `${proxy}/${path}?${search.toString()}`;
  }
  if (key) {
    search.set('key', key);
    return `${API_BASE}/${path}?${search.toString()}`;
  }
  throw new SearchError(
    'API 키나 검색 프록시 URL이 없어요. 설정에서 YouTube Data API v3 키 또는 Cloudflare Worker 프록시 URL을 입력해 주세요.',
    'no-key'
  );
}

const resultCache = new Map();
const CACHE_LIMIT = 20;

export function clearSearchCache() {
  resultCache.clear();
}

function cacheGet(key) {
  if (!resultCache.has(key)) return null;
  const value = resultCache.get(key);
  // keep the Map ordered by recency
  resultCache.delete(key);
  resultCache.set(key, value);
  return value;
}

function cacheSet(key, value) {
  if (resultCache.size >= CACHE_LIMIT) {
    const firstKey = resultCache.keys().next().value;
    resultCache.delete(firstKey);
  }
  resultCache.set(key, value);
}

function mapApiError(status, payload, backend = '') {
  const reason = payload?.error?.errors?.[0]?.reason || payload?.error?.status || '';
  const apiMessage = String(payload?.error?.message || '');
  const haystack = `${reason} ${apiMessage}`;
  const opts = { backend };

  if (status === 400) {
    if (/API key|keyInvalid|badRequest/i.test(haystack)) {
      return new SearchError('API 키가 올바르지 않아요. 키를 다시 확인해 주세요.', 'bad-key', opts);
    }
    return new SearchError('검색 요청이 올바르지 않아요. 검색어를 바꿔 다시 시도해 주세요.', 'bad-request', opts);
  }
  if (status === 403) {
    if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded|quota/i.test(haystack)) {
      return new SearchError(
        '오늘의 YouTube API 할당량을 모두 사용했어요. 내일 다시 시도하거나 다른 API 키를 사용해 주세요.',
        'quota',
        opts
      );
    }
    if (/accessNotConfigured|SERVICE_DISABLED/i.test(haystack)) {
      return new SearchError(
        '이 API 키에 YouTube Data API v3가 사용 설정되지 않았어요. Google Cloud Console에서 API를 사용 설정해 주세요.',
        'api-disabled',
        opts
      );
    }
    if (/keyInvalid|API key/i.test(haystack)) {
      return new SearchError('API 키가 올바르지 않아요. 키를 다시 확인해 주세요.', 'bad-key', opts);
    }
    if (/ipRefererBlocked|referer/i.test(haystack)) {
      return new SearchError(
        '이 웹사이트 주소에서는 API 키를 사용할 수 없어요. 키의 웹사이트 제한 설정에 현재 주소를 추가해 주세요.',
        'referer',
        opts
      );
    }
    return new SearchError('검색 권한이 거부됐어요. API 키와 제한 설정을 확인해 주세요.', 'forbidden', opts);
  }
  if (status === 429) {
    return new SearchError('요청이 너무 많아요. 잠시 후 다시 시도해 주세요.', 'rate', opts);
  }
  if (status === 404) {
    return new SearchError(
      backend === 'proxy'
        ? '프록시 주소에서 검색 API를 찾지 못했어요. Cloudflare Worker 주소를 다시 확인해 주세요.'
        : '검색 API를 찾지 못했어요. 잠시 후 다시 시도해 주세요.',
      'http',
      opts
    );
  }
  return new SearchError(`검색 중 문제가 생겼어요. (오류 ${status}) 잠시 후 다시 시도해 주세요.`, 'http', opts);
}

async function apiGet(url, signal, backend = '') {
  let response;
  try {
    response = await fetch(url, {
      signal,
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new SearchError(
      '인터넷 연결을 확인해 주세요. 검색 결과를 불러오지 못했어요.',
      'network',
      { backend }
    );
  }

  if (response.ok) {
    try {
      return await response.json();
    } catch (error) {
      throw new SearchError('검색 응답을 읽을 수 없어요. 잠시 후 다시 시도해 주세요.', 'parse', { backend });
    }
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    payload = null;
  }
  throw mapApiError(response.status, payload, backend);
}

function filterAndShape(items, { excludeShorts, query, rawCount }) {
  let list = items.filter((v) => v && v.id && v.title !== undefined);
  let shortsExcluded = 0;
  if (excludeShorts) {
    const before = list.length;
    list = list.filter((video) => !(video.duration > 0 && video.duration <= SHORTS_MAX_SECONDS));
    shortsExcluded = before - list.length;
  }
  return { items: list, rawCount, shortsExcluded, unavailableExcluded: 0, query };
}

async function searchViaDataApi(auth, { query, excludeShorts, length, order, maxResults, signal, backend }) {
  const searchParams = {
    part: 'snippet',
    type: 'video',
    q: query,
    maxResults: String(maxResults),
    order,
    regionCode: 'KR',
    relevanceLanguage: 'ko',
  };
  if (length === 'short' || length === 'medium' || length === 'long') {
    searchParams.videoDuration = length;
  }

  const searchData = await apiGet(buildApiUrl(auth, 'search', searchParams), signal, backend);
  const rawItems = (Array.isArray(searchData.items) ? searchData.items : []).filter(
    (item) => item && item.id && item.id.videoId && item.snippet
  );

  if (rawItems.length === 0) {
    return { items: [], rawCount: 0, shortsExcluded: 0, unavailableExcluded: 0, query, backend };
  }

  const ids = rawItems.map((item) => item.id.videoId);
  const videoData = await apiGet(
    buildApiUrl(auth, 'videos', { part: 'contentDetails', id: ids.join(',') }),
    signal,
    backend
  );
  const durationById = new Map();
  for (const item of Array.isArray(videoData.items) ? videoData.items : []) {
    if (!item || !item.id) continue;
    durationById.set(item.id, parseIsoDuration(item.contentDetails?.duration));
  }

  let unavailableExcluded = 0;
  let items = [];
  for (const item of rawItems) {
    const id = item.id.videoId;
    if (!durationById.has(id)) {
      unavailableExcluded += 1;
      continue;
    }
    const snippet = item.snippet;
    const thumbs = snippet.thumbnails || {};
    items.push({
      id,
      title: snippet.title || '',
      author: snippet.channelTitle || '',
      channelId: snippet.channelId || '',
      thumbnail:
        thumbs.medium?.url ||
        thumbs.high?.url ||
        thumbs.default?.url ||
        thumbnailUrl(id, 'mqdefault'),
      duration: durationById.get(id) || 0,
      publishedAt: snippet.publishedAt || '',
    });
  }

  let shortsExcluded = 0;
  if (excludeShorts) {
    const before = items.length;
    items = items.filter((video) => !(video.duration > 0 && video.duration <= SHORTS_MAX_SECONDS));
    shortsExcluded = before - items.length;
  }

  return { items, rawCount: rawItems.length, shortsExcluded, unavailableExcluded, query, backend };
}

async function fetchJsonWithTimeout(url, timeoutMs, signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

async function searchViaInvidious(query, { excludeShorts, signal, maxResults }) {
  let lastError = null;
  for (const base of PUBLIC_INVIDIOUS) {
    try {
      const data = await fetchJsonWithTimeout(
        `${base}/api/v1/search?q=${encodeURIComponent(query)}&type=video&region=KR&sort_by=relevance`,
        4000,
        signal
      );
      const raw = (Array.isArray(data) ? data : []).filter((v) => v && v.videoId && (v.type === 'video' || v.title));
      if (!raw.length) continue;
      const items = raw.slice(0, maxResults).map((v) => ({
        id: v.videoId,
        title: v.title || '',
        author: v.author || '',
        channelId: v.authorId || '',
        thumbnail:
          (Array.isArray(v.videoThumbnails)
            ? v.videoThumbnails.find((t) => t.quality === 'medium')?.url ||
              v.videoThumbnails.find((t) => t.quality === 'high')?.url
            : '') || thumbnailUrl(v.videoId, 'mqdefault'),
        duration: Number(v.lengthSeconds) || 0,
        publishedAt: v.publishedText || v.published || '',
      }));
      const shaped = filterAndShape(items, { excludeShorts, query, rawCount: raw.length });
      return { ...shaped, backend: `invidious:${base}` };
    } catch (error) {
      if (error?.name === 'AbortError' && signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw new SearchError(
    `대체 검색 서버(Invidious)가 응답하지 않아요.${lastError ? ` (${String(lastError.message || lastError).slice(0, 60)})` : ''}`,
    'fallback',
    { backend: 'invidious' }
  );
}

async function searchViaPiped(query, { excludeShorts, signal, maxResults }) {
  let lastError = null;
  for (const base of PUBLIC_PIPED) {
    try {
      const data = await fetchJsonWithTimeout(
        `${base}/search?q=${encodeURIComponent(query)}&filter=videos`,
        4000,
        signal
      );
      const raw = (Array.isArray(data?.items) ? data.items : []).filter(
        (it) => it && it.url && /[?&]v=([\w-]{11})/.test(it.url)
      );
      if (!raw.length) continue;
      const items = raw.slice(0, maxResults).map((it) => {
        const id = it.url.match(/[?&]v=([\w-]{11})/)[1];
        return {
          id,
          title: it.title || '',
          author: it.uploaderName || '',
          channelId: String(it.uploaderUrl || '').replace(/^\/channel\//, ''),
          thumbnail: it.thumbnail || thumbnailUrl(id, 'mqdefault'),
          duration: Number(it.duration) || 0,
          publishedAt: it.uploadedDate || '',
        };
      });
      const shaped = filterAndShape(items, { excludeShorts, query, rawCount: raw.length });
      return { ...shaped, backend: `piped:${base}` };
    } catch (error) {
      if (error?.name === 'AbortError' && signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw new SearchError(
    `대체 검색 서버(Piped)도 응답하지 않아요.${lastError ? ` (${String(lastError.message || lastError).slice(0, 60)})` : ''}`,
    'fallback',
    { backend: 'piped' }
  );
}

/**
 * Keyword search with no recommendation feed.
 * Tries the configured backends in order: Worker proxy → own API key → public Invidious/Piped.
 */
export async function searchYouTube({
  apiKey,
  proxyUrl,
  query,
  excludeShorts = true,
  length = 'any',
  order = 'relevance',
  maxResults = 30,
  signal,
}) {
  const key = String(apiKey || '').trim();
  const proxy = normalizeProxyUrl(proxyUrl);
  const q = String(query || '').trim();
  if (!q) {
    throw new SearchError('검색어를 입력해 주세요.', 'empty');
  }

  const backends = searchBackends({ apiKey: key, searchProxyUrl: proxy });
  const cacheKey = JSON.stringify([q, Boolean(excludeShorts), length, order, backends.map((b) => b.type + (b.proxyUrl || '')).join(',')]);
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const errors = [];
  for (const backend of backends) {
    try {
      const result = await searchViaDataApi(
        { apiKey: backend.apiKey, proxyUrl: backend.proxyUrl },
        { query: q, excludeShorts, length, order, maxResults, signal, backend: backend.type, }
      );
      result.backendLabel = backend.label;
      cacheSet(cacheKey, result);
      return result;
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      errors.push({ backend: backend.type, error });
    }
  }

  // Priority 3: automatic keyless fallback to public Invidious / Piped instances.
  const fallbackErrors = [];
  for (const runner of [searchViaInvidious, searchViaPiped]) {
    try {
      const result = await runner(q, { excludeShorts, signal, maxResults });
      result.backendLabel = result.backend.startsWith('invidious') ? 'Invidious 대체' : 'Piped 대체';
      cacheSet(cacheKey, result);
      return result;
    } catch (error) {
      if (error?.name === 'AbortError' && signal?.aborted) throw error;
      fallbackErrors.push(error);
    }
  }

  const primary = errors[0]?.error || null;
  if (primary instanceof SearchError) {
    const primaryMsg = primary.message;
    throw new SearchError(
      `${primaryMsg} 공개 Invidious·Piped 대체 검색 서버도 모두 응답하지 않았어요. 설정에서 Worker 프록시 URL이나 내 API 키를 연결하면 안정적으로 검색할 수 있어요.`,
      primary.code === 'no-key' ? 'no-key' : primary.code,
      { backend: primary.backend, cause: primary }
    );
  }
  throw new SearchError(
    '검색 서버가 모두 응답하지 않았어요. 네트워크를 확인하거나 설정에서 Cloudflare Worker 프록시 URL·YouTube API 키를 연결해 주세요.',
    'fallback'
  );
}

/**
 * Pull every video of a YouTube playlist (up to maxItems) with durations.
 * Uses the Worker proxy first, then the user's API key.
 */
export async function fetchPlaylist(playlistId, { apiKey, proxyUrl, signal, maxItems = 100 } = {}) {
  const id = String(playlistId || '').trim();
  if (!/^[\w-]{10,}$/.test(id)) {
    throw new SearchError('재생목록 주소에서 list 값을 찾지 못했어요.', 'bad-playlist');
  }
  const key = String(apiKey || '').trim();
  const proxy = normalizeProxyUrl(proxyUrl);
  if (!key && !proxy) {
    throw new SearchError(
      '재생목록을 한 번에 불러오려면 설정에서 YouTube API 키 또는 검색 프록시 URL이 필요해요.',
      'no-key'
    );
  }
  const auth = { apiKey: key, proxyUrl: proxy };

  let title = '';
  try {
    const pl = await apiGet(buildApiUrl(auth, 'playlists', { part: 'snippet', id, maxResults: '1' }), signal);
    title = pl?.items?.[0]?.snippet?.title || '';
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    // Title is optional; the item list below is what matters.
  }

  const found = [];
  let pageToken = '';
  for (let page = 0; page < 4 && found.length < maxItems; page += 1) {
    const params = { part: 'snippet', playlistId: id, maxResults: '50' };
    if (pageToken) params.pageToken = pageToken;
    const data = await apiGet(buildApiUrl(auth, 'playlistItems', params), signal);
    for (const item of Array.isArray(data.items) ? data.items : []) {
      const vid = item?.snippet?.resourceId?.videoId || item?.contentDetails?.videoId || item?.snippet?.videoId;
      if (!vid) continue;
      const thumbs = item.snippet?.thumbnails || {};
      found.push({
        id: vid,
        title: item.snippet?.title || '',
        author: item.snippet?.videoOwnerChannelTitle || item.snippet?.channelTitle || '',
        thumbnail: thumbs.medium?.url || thumbs.high?.url || thumbs.default?.url || thumbnailUrl(vid),
        publishedAt: item.snippet?.publishedAt || '',
      });
    }
    pageToken = data.nextPageToken || '';
    if (!pageToken) break;
  }

  // Exact durations (for shorts filtering + length badges).
  const durationById = new Map();
  for (let i = 0; i < found.length; i += 50) {
    const chunk = found.slice(i, i + 50).map((v) => v.id);
    const vd = await apiGet(buildApiUrl(auth, 'videos', { part: 'contentDetails', id: chunk.join(',') }), signal);
    for (const item of Array.isArray(vd.items) ? vd.items : []) {
      if (item && item.id) durationById.set(item.id, parseIsoDuration(item.contentDetails?.duration));
    }
  }

  const items = found
    .filter((v) => durationById.has(v.id))
    .map((v) => ({ ...v, duration: durationById.get(v.id) || 0 }));

  return { id, title, items };
}
