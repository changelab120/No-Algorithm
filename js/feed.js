// No Algorithm — YouTube-free feeds: channel RSS (videos.xml) without visiting YouTube,
// channel handle/URL resolution, and fallbacks (cors.dev relay, rss2json, Piped, Data API).

import { thumbnailUrl } from './parser.js';
import { normalizeProxyUrl } from './search.js';
import { tr } from './i18n.js';

const YOUTUBE_ORIGIN = 'https://www.youtube.com';
const GOOGLE_API_BASE = 'https://www.googleapis.com/youtube/v3';

// Public keyless relays — every endpoint below answered 200 OK with
// Access-Control-Allow-Origin in a live probe on 2026-12-28 (v1.5.4):
//  - cors.dev  : keyless prefix proxy (600 req/min/IP, 6 MiB cap, 30 s upstream cap).
//                Returns YouTube's videos.xml / channel HTML untouched.
//  - rss2json  : converts a YouTube RSS or channel page URL to JSON; `feed.link`
//                contains the /channel/UC… ID, so it also resolves @handles.
// The v1.5.3 list (allorigins 500/520/timeout, codetabs 521, corsproxy.io 401
// "API key required") was dead, so it was removed instead of kept as a fallback.
const CORS_DEV_PREFIX = 'https://proxy.cors.dev/';
const RSS2JSON_ENDPOINT = 'https://api.rss2json.com/v1/api.json';
const PIPED_API_BASES = ['https://pipedapi.ducks.party'];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
  'https://iv.melmac.space',
];

/** Error with a machine-readable code so callers can show the exact cause. */
export class FeedError extends Error {
  constructor(message, code = 'unknown', { detail = '', attempts = [] } = {}) {
    super(message);
    this.name = 'FeedError';
    this.code = code;
    this.detail = detail;
    this.attempts = attempts;
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function describeError(error) {
  if (error?.name === 'AbortError') return 'timeout';
  if (error?.status) return `HTTP ${error.status}`;
  if (error?.message === 'empty response') return 'empty response';
  if (error instanceof TypeError) return 'network error';
  return error?.message || String(error);
}

async function httpError(res) {
  const err = new Error(`HTTP ${res.status}`);
  err.status = res.status;
  return err;
}

/**
 * Fetch text from a YouTube URL without CORS trouble:
 * 1) personal Cloudflare Worker proxy (/fetch?url=…), 2) cors.dev (keyless public relay).
 */
export async function fetchTextSmart(url, { proxyUrl = '', timeoutMs = 14000 } = {}) {
  const proxy = normalizeProxyUrl(proxyUrl);
  const attempts = [];
  if (proxy) {
    attempts.push({
      name: 'worker',
      label: 'Cloudflare Worker',
      url: `${proxy}/fetch?url=${encodeURIComponent(url)}`,
      timeout: 9000,
    });
  }
  attempts.push({ name: 'corsdev', label: 'cors.dev', url: `${CORS_DEV_PREFIX}${url}`, timeout: timeoutMs });

  const failures = [];
  for (const attempt of attempts) {
    try {
      const res = await fetchWithTimeout(attempt.url, { headers: { Accept: '*/*' } }, attempt.timeout);
      if (!res.ok) throw await httpError(res);
      const text = await res.text();
      if (!text || text.length < 40) throw new Error('empty response');
      return { text, via: attempt.name === 'worker' ? 'worker' : 'corsdev' };
    } catch (error) {
      failures.push({
        name: attempt.name,
        label: attempt.label,
        status: Number(error?.status) || 0,
        reason: describeError(error),
      });
    }
  }
  const detail = failures.map((f) => `${f.label}: ${f.reason}`).join(' · ');
  if (failures.length && failures.every((f) => f.status === 404)) {
    throw new FeedError(tr('채널을 찾지 못했어요. @핸들 철자나 채널 주소를 다시 확인해 주세요.'), 'notFound', {
      detail,
      attempts: failures,
    });
  }
  throw new FeedError(
    tr(
      '공개 릴레이 서버가 지금 응답하지 않아요 ({0}). 잠시 후 다시 시도하거나, 설정 탭의 내 YouTube API 키를 넣으면 릴레이 없이 바로 동작해요.',
      [detail]
    ),
    'relay',
    { detail, attempts: failures }
  );
}

function decodeHtml(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

function cleanTitle(text) {
  return decodeHtml(text).replace(/\s*-\s*YouTube\s*$/i, '').trim();
}

function localName(node, name) {
  if (!node) return null;
  const list = node.getElementsByTagName('*');
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].localName === name) return list[i];
  }
  for (let i = 0; i < node.childNodes.length; i += 1) {
    const child = node.childNodes[i];
    if (child.nodeType === 1 && child.localName === name) return child;
  }
  return null;
}

const UC_IN_TEXT = /(?:^|[^A-Za-z0-9_-])(UC[\w-]{22})(?![A-Za-z0-9_-])/;
const YOUTUBE_URL_IN_TEXT = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:youtube\.com|youtube-nocookie\.com)\/[^\s<>"']+/i;
const YOUTUBE_URL_GLOBAL = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:youtube\.com|youtube-nocookie\.com)\/[^\s<>"',]+/gi;
const UC_GLOBAL = /UC[\w-]{22}/g;

function cleanHandleToken(raw) {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[.,;:!?)\]'"`]+$/g, '');
}

/**
 * Accepts every common channel reference:
 *  - https://youtube.com/@handle?si=…  (no www, query kept or dropped, /videos /shorts /streams…)
 *  - https://www.youtube.com/@handle  · https://m.youtube.com/@handle/videos
 *  - @handle · bare handle
 *  - UCxxxxxxxxxxxxxxxxxxxxxx (24 chars) · …/channel/UC… · feed URL with channel_id=UC…
 *  - legacy /c/NAME and /user/NAME URLs
 * Video / playlist URLs are rejected (returns null) because they are not channels.
 */
export function parseChannelReference(input) {
  const raw = String(input || '')
    .trim()
    .replace(/^["'<]+|["'>]+$/g, '')
    .trim();
  if (!raw) return null;

  const idMatch = raw.match(UC_IN_TEXT);
  if (idMatch) return { channelId: idMatch[1], handle: '', url: '', kind: 'channel' };

  const urlMatch = raw.match(YOUTUBE_URL_IN_TEXT);
  if (urlMatch) {
    let full = urlMatch[0].replace(/[.,;:!?)\]]+$/, '');
    if (!/^https?:\/\//i.test(full)) full = `https://${full}`;
    let parsed;
    try {
      parsed = new URL(full);
    } catch (error) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (!/(^|\.)youtube\.com$/.test(host)) return null;
    let path = parsed.pathname;
    try {
      path = decodeURIComponent(path);
    } catch (error) {
      /* keep raw path */
    }
    const at = path.match(/^\/@([^/]+)(?:\/|$)/);
    if (at) {
      const handle = cleanHandleToken(at[1]);
      return handle ? { channelId: '', handle: `@${handle}`, url: '', kind: 'handle' } : null;
    }
    const custom = path.match(/^\/(c|user)\/([^/]+)/i);
    if (custom) {
      return {
        channelId: '',
        handle: '',
        url: `${YOUTUBE_ORIGIN}/${custom[1].toLowerCase()}/${custom[2]}`,
        kind: custom[1].toLowerCase(),
      };
    }
    // Watch / shorts / live / embed / playlist / results are not channel addresses.
    return null;
  }

  const at = raw.match(/(?:^|[\s,(])@([^\s/?&#,]+)/);
  if (at) {
    const handle = cleanHandleToken(at[1]);
    if (handle) return { channelId: '', handle: `@${handle}`, url: '', kind: 'handle' };
  }
  if (/^[\w.\-가-힣]+$/.test(raw)) return { channelId: '', handle: `@${raw}`, url: '', kind: 'handle' };
  return null;
}

/** Canonical page URL used to resolve a handle / legacy URL to its UC… ID. */
export function channelPageUrl(ref) {
  if (!ref) return '';
  if (ref.channelId) return `${YOUTUBE_ORIGIN}/channel/${ref.channelId}/videos`;
  if (ref.handle) return `${YOUTUBE_ORIGIN}/@${encodeURIComponent(ref.handle.slice(1))}/videos`;
  if (ref.url) {
    let parsed;
    try {
      parsed = new URL(ref.url);
    } catch (error) {
      return '';
    }
    const path = parsed.pathname
      .replace(/\/+$/, '')
      .replace(/\/(videos|shorts|streams|playlists|about|featured|community|channels)$/i, '');
    return `${YOUTUBE_ORIGIN}${path}/videos`;
  }
  return '';
}

function extractChannelId(text) {
  const patterns = [
    /"(?:externalId|channelId)":"(UC[\w-]{22})"/,
    /<meta[^>]+itemprop="identifier"[^>]+content="(UC[\w-]{22})"/i,
    /<link[^>]+rel="canonical"[^>]+href="https?:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/i,
    /\/channel\/(UC[\w-]{22})/,
  ];
  for (const pattern of patterns) {
    const m = String(text || '').match(pattern);
    if (m) return m[1];
  }
  return '';
}

function extractChannelTitle(text) {
  const source = String(text || '');
  const meta =
    source.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i) ||
    source.match(/<meta[^>]+content="([^"]+)"[^>]+property="og:title"/i) ||
    source.match(/<meta[^>]+name="title"[^>]+content="([^"]+)"/i);
  if (meta) return cleanTitle(meta[1]);
  const title = source.match(/<title>([^<]+)<\/title>/i);
  return title ? cleanTitle(title[1]) : '';
}

// ---------------------------------------------------------------------------
// Channel resolution: @handle / URL → { channelId, title, handle, via }
// ---------------------------------------------------------------------------

function channelsApiError(reason, status) {
  if (reason === 'keyInvalid' || reason === 'keyExpired' || status === 400) {
    return { code: 'apiKey', message: 'API 키가 올바르지 않아요. 설정 탭에서 키를 확인해 주세요.' };
  }
  if (reason === 'accessNotConfigured' || reason === 'SERVICE_DISABLED') {
    return {
      code: 'apiDisabled',
      message:
        '이 API 키에 YouTube Data API v3가 사용 설정되지 않았어요. Google Cloud Console에서 API를 사용 설정해 주세요.',
    };
  }
  if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded' || reason === 'rateLimitExceeded') {
    return {
      code: 'quota',
      message: 'YouTube API 사용 한도를 초과했어요. 잠시 후 또는 내일 다시 시도해 주세요.',
    };
  }
  if (reason === 'ipRefererBlocked') {
    return {
      code: 'apiReferer',
      message:
        '이 API 키는 이 사이트 주소에서 사용할 수 없어요. 키 제한의 웹사이트에 배포 주소를 추가해 주세요.',
    };
  }
  if (reason === 'channelNotFound' || status === 404) {
    return { code: 'notFound', message: '채널을 찾지 못했어요. @핸들 철자나 채널 주소를 다시 확인해 주세요.' };
  }
  if (status === 403) {
    return {
      code: 'apiForbidden',
      message: '이 API 키로는 채널 목록을 불러올 수 없어요. 키 제한과 YouTube Data API v3 사용 설정을 확인해 주세요.',
    };
  }
  return { code: 'api', message: '채널 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' };
}

/**
 * Official route for users who saved their own YouTube Data API v3 key:
 * channels.list(forHandle=@handle) → UC… ID + title, no CORS relay involved.
 */
async function resolveChannelViaApi(ref, apiKey) {
  const params = new URLSearchParams({ part: 'snippet', key: apiKey });
  if (ref.channelId) params.set('id', ref.channelId);
  else if (ref.handle) params.set('forHandle', ref.handle);
  else if (ref.kind === 'user') params.set('forUsername', ref.url.split('/').pop());
  else return null; // /c/NAME custom URLs have no direct channels.list filter

  let res;
  try {
    res = await fetchWithTimeout(
      `${GOOGLE_API_BASE}/channels?${params.toString()}`,
      { headers: { Accept: 'application/json' } },
      12000
    );
  } catch (error) {
    throw new FeedError(tr('채널 정보를 불러오지 못했어요 ({0}). 잠시 후 다시 시도해 주세요.', [describeError(error)]), 'network', {
      detail: describeError(error),
    });
  }
  let payload = null;
  try {
    payload = await res.json();
  } catch (error) {
    payload = null;
  }
  if (!res.ok || payload?.error) {
    const reason = payload?.error?.errors?.[0]?.reason || payload?.error?.status || '';
    const mapped = channelsApiError(reason, res.status);
    throw new FeedError(tr(mapped.message), mapped.code, { detail: reason || `HTTP ${res.status}` });
  }
  const item = Array.isArray(payload?.items) ? payload.items[0] : null;
  if (!item) {
    throw new FeedError(tr('채널을 찾지 못했어요. @핸들 철자나 채널 주소를 다시 확인해 주세요.'), 'notFound', {
      detail: 'channels.list: 0 items',
    });
  }
  return {
    channelId: item.id,
    title: String(item.snippet?.title || ''),
    handle: ref.handle || item.snippet?.customUrl || '',
    via: 'api',
  };
}

async function resolveChannelViaPage(pageUrl, proxyUrl) {
  const { text, via } = await fetchTextSmart(pageUrl, { proxyUrl, timeoutMs: 15000 });
  const channelId = extractChannelId(text);
  if (!channelId) {
    throw new FeedError(tr('채널을 찾지 못했어요. @핸들 철자나 채널 주소를 다시 확인해 주세요.'), 'notFound', {
      detail: `${via}: channel ID not found`,
    });
  }
  return { channelId, title: extractChannelTitle(text), via };
}

async function fetchRss2Json(rssUrl, timeoutMs = 10000) {
  const endpoint = `${RSS2JSON_ENDPOINT}?rss_url=${encodeURIComponent(rssUrl)}`;
  const res = await fetchWithTimeout(endpoint, { headers: { Accept: 'application/json' } }, timeoutMs);
  let payload = null;
  try {
    payload = await res.json();
  } catch (error) {
    payload = null;
  }
  const message = String(payload?.message || '');
  if (!res.ok || !payload || payload.status !== 'ok') {
    const err = new Error(message || `HTTP ${res.status}`);
    err.status = res.status;
    err.throttled = res.status === 429 || /very short period/i.test(message);
    throw err;
  }
  return payload;
}

/** rss2json handles YouTube channel pages too: feed.link = https://www.youtube.com/channel/UC… */
async function resolveChannelViaRss2Json(pageUrl) {
  let payload;
  try {
    payload = await fetchRss2Json(pageUrl);
  } catch (error) {
    throw new FeedError(
      tr('채널 정보를 불러오지 못했어요 ({0}). 잠시 후 다시 시도해 주세요.', [describeError(error)]),
      error?.throttled ? 'throttled' : 'rss2json',
      { detail: `rss2json: ${describeError(error)}` }
    );
  }
  const link = String(payload?.feed?.link || '');
  const m = link.match(/\/channel\/(UC[\w-]{22})/);
  if (!m) {
    throw new FeedError(tr('채널을 찾지 못했어요. @핸들 철자나 채널 주소를 다시 확인해 주세요.'), 'notFound', {
      detail: 'rss2json: no channel link',
    });
  }
  return { channelId: m[1], title: cleanTitle(payload.feed?.title || ''), via: 'rss2json' };
}

function composeResolveError(errors) {
  const relay = errors.find((e) => e?.code === 'relay');
  if (relay) return relay;
  const notFound = errors.find((e) => e?.code === 'notFound');
  if (notFound) return notFound;
  const quota = errors.find((e) => e?.code === 'quota');
  if (quota) return quota;
  const detail = errors
    .map((e) => e?.detail || e?.message)
    .filter(Boolean)
    .slice(0, 3)
    .join(' / ');
  return new FeedError(tr('채널 정보를 불러오지 못했어요 ({0}). 잠시 후 다시 시도해 주세요.', [detail || 'unknown']), 'unknown', {
    detail,
  });
}

/** Resolve @handle / channel URL → { channelId, title, handle, via } */
export async function resolveChannel(input, { proxyUrl = '', apiKey = '' } = {}) {
  const ref = parseChannelReference(input);
  if (!ref) {
    throw new FeedError(
      tr('채널 주소를 알아보지 못했어요. @핸들, https://youtube.com/@핸들, 또는 UC로 시작하는 채널 ID를 넣어 주세요.'),
      'badInput'
    );
  }
  if (ref.channelId) {
    return { channelId: ref.channelId, handle: ref.handle, title: '', via: 'id' };
  }

  const errors = [];
  const key = String(apiKey || '').trim();
  if (key) {
    try {
      const viaApi = await resolveChannelViaApi(ref, key);
      if (viaApi) return { ...viaApi, handle: ref.handle || viaApi.handle || '' };
    } catch (error) {
      // A bad / disabled key must be reported exactly instead of being hidden behind reloads.
      if (['apiKey', 'apiDisabled', 'apiReferer'].includes(error?.code)) throw error;
      errors.push(error);
      if (error?.code === 'notFound') throw error;
    }
  }

  const pageUrl = channelPageUrl(ref);
  if (!pageUrl) {
    throw new FeedError(
      tr('채널 주소를 알아보지 못했어요. @핸들, https://youtube.com/@핸들, 또는 UC로 시작하는 채널 ID를 넣어 주세요.'),
      'badInput'
    );
  }

  // Primary: page HTML through the personal Worker proxy → cors.dev (fast, not throttled).
  try {
    const found = await resolveChannelViaPage(pageUrl, proxyUrl);
    return { ...found, handle: ref.handle || '' };
  } catch (error) {
    // An unambiguous HTTP 404 from the relay means the channel really does not exist.
    if (error?.code === 'notFound') throw error;
    errors.push(error);
  }
  // Cross-support: rss2json converts the channel page URL into feed JSON with feed.link = /channel/UC…
  try {
    const found = await resolveChannelViaRss2Json(pageUrl);
    return { ...found, handle: ref.handle || '' };
  } catch (error) {
    errors.push(error);
  }
  throw composeResolveError(errors);
}

// ---------------------------------------------------------------------------
// Channel RSS (videos.xml)
// ---------------------------------------------------------------------------

function looksLikeShort(entry) {
  const title = String(entry.title || '');
  const link = String(entry.link || '');
  return /#shorts?\b|#쇼츠/i.test(title) || /\/shorts\//i.test(link);
}

function parseVideosXml(text) {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (!doc || doc.getElementsByTagName('parsererror').length > 0) {
    throw new FeedError(tr('피드 응답을 해석하지 못했어요. 잠시 후 다시 시도해 주세요.'), 'parse');
  }
  const feed = doc.documentElement;
  const feedTitleNode = feed ? localName(feed, 'title') : null;
  const feedTitle = decodeHtml(feedTitleNode?.textContent || '');
  const entries = Array.from(doc.getElementsByTagName('entry'));
  const seen = new Set();
  const items = [];
  let shortsCount = 0;
  for (const entry of entries) {
    const idNode = localName(entry, 'videoId');
    const id = (idNode?.textContent || '').trim();
    if (!/^[\w-]{11}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    const titleNode = localName(entry, 'title');
    const publishedNode = localName(entry, 'published');
    const linkNode = localName(entry, 'link');
    const thumbNode = localName(entry, 'thumbnail');
    const authorNode = localName(entry, 'name');
    const item = {
      id,
      title: decodeHtml(titleNode?.textContent || ''),
      author: decodeHtml(authorNode?.textContent || feedTitle || ''),
      thumbnail: thumbNode?.getAttribute('url') || thumbnailUrl(id),
      publishedAt: (publishedNode?.textContent || '').trim(),
      link: linkNode?.getAttribute('href') || `https://www.youtube.com/watch?v=${id}`,
    };
    item.isShort = looksLikeShort(item);
    if (item.isShort) shortsCount += 1;
    delete item.link;
    items.push(item);
  }
  return { title: feedTitle, items: items.slice(0, 30), shortsCount };
}

function rss2JsonTime(pubDate) {
  const raw = String(pubDate || '').trim();
  if (!raw) return '';
  const candidate = /T/.test(raw) ? raw : `${raw.replace(' ', 'T')}Z`;
  const t = Date.parse(candidate);
  return Number.isNaN(t) ? raw : new Date(t).toISOString();
}

async function fetchChannelFeedViaRss2Json(channelId) {
  const feedUrl = `${YOUTUBE_ORIGIN}/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  let payload;
  try {
    payload = await fetchRss2Json(feedUrl);
  } catch (error) {
    throw new FeedError(
      tr('채널 정보를 불러오지 못했어요 ({0}). 잠시 후 다시 시도해 주세요.', [describeError(error)]),
      error?.throttled ? 'throttled' : 'rss2json',
      { detail: `rss2json: ${describeError(error)}` }
    );
  }
  const feedTitle = cleanTitle(payload?.feed?.title || '');
  const seen = new Set();
  const items = [];
  let shortsCount = 0;
  for (const raw of Array.isArray(payload?.items) ? payload.items : []) {
    const guid = String(raw?.guid || '');
    const link = String(raw?.link || '');
    const idMatch =
      guid.match(/yt:video:([\w-]{11})/) ||
      link.match(/(?:v=|\/shorts\/|\/embed\/|youtu\.be\/)([\w-]{11})/);
    const id = idMatch ? idMatch[1] : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const title = cleanTitle(raw?.title || '');
    const item = {
      id,
      title,
      author: cleanTitle(raw?.author || feedTitle || ''),
      thumbnail: raw?.thumbnail || thumbnailUrl(id),
      publishedAt: rss2JsonTime(raw?.pubDate),
    };
    item.isShort = looksLikeShort({ title, link });
    if (item.isShort) shortsCount += 1;
    items.push(item);
  }
  return { title: feedTitle, items: items.slice(0, 30), shortsCount, via: 'rss2json' };
}

async function fetchChannelFeedViaPiped(channelId) {
  let lastError = null;
  for (const base of PIPED_API_BASES) {
    try {
      const res = await fetchWithTimeout(
        `${base}/channel/${encodeURIComponent(channelId)}`,
        { headers: { Accept: 'application/json' } },
        9000
      );
      if (!res.ok) throw await httpError(res);
      const payload = await res.json();
      const streams = Array.isArray(payload?.relatedStreams) ? payload.relatedStreams : [];
      const seen = new Set();
      const items = [];
      let shortsCount = 0;
      for (const raw of streams) {
        if (raw?.type && raw.type !== 'stream') continue;
        const url = String(raw?.url || '');
        const idMatch = url.match(/(?:v=|\/shorts\/)([\w-]{11})/);
        const id = idMatch ? idMatch[1] : '';
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const item = {
          id,
          title: String(raw?.title || '').trim(),
          author: String(raw?.uploaderName || payload?.name || '').trim(),
          thumbnail: thumbnailUrl(id),
          publishedAt: raw?.uploaded ? new Date(Number(raw.uploaded)).toISOString() : '',
        };
        item.isShort = Boolean(raw?.isShort) || /\/shorts\//i.test(url) || looksLikeShort({ title: item.title, link: url });
        if (item.isShort) shortsCount += 1;
        items.push(item);
      }
      if (items.length) {
        return {
          title: String(payload?.name || '').trim(),
          items: items.slice(0, 30),
          shortsCount,
          via: 'piped',
        };
      }
      throw new Error('no streams');
    } catch (error) {
      lastError = error;
    }
  }
  throw new FeedError(
    tr('채널 정보를 불러오지 못했어요 ({0}). 잠시 후 다시 시도해 주세요.', [describeError(lastError)]),
    'piped',
    { detail: `piped: ${describeError(lastError)}` }
  );
}

/** Official route when the user saved their own API key: uploads playlist, 50 per page. */
async function fetchChannelFeedViaApi(channelId, apiKey) {
  const playlistId = uploadsPlaylistId(channelId);
  const page = await fetchChannelUploadsPage(playlistId, { apiKey });
  if (!page.items.length) {
    throw new FeedError(tr('채널 업로드 영상을 찾지 못했어요.'), 'notFound', { detail: 'playlistItems: 0 items' });
  }
  return {
    title: page.items[0].author || '',
    items: page.items.map((it) => ({ ...it, isShort: Boolean(it.isShort) })),
    shortsCount: page.items.filter((it) => it.isShort).length,
    via: 'api',
    apiLoaded: true,
    nextPageToken: page.nextPageToken || '',
    totalResults: page.totalResults || 0,
  };
}

/**
 * Latest uploads of a channel from its public RSS feed (videos.xml).
 * Order: personal Worker → cors.dev → rss2json → Piped API → own YouTube Data API key.
 * YouTube caps the RSS feed at the latest 15 entries (rss2json returns 15 too),
 * every item is returned with `isShort` flagged (the UI lets the user include / exclude Shorts).
 */
export async function fetchChannelFeed(channelId, { proxyUrl = '', apiKey = '', preferApi = false } = {}) {
  const id = String(channelId || '').trim();
  if (!/^UC[\w-]{22}$/.test(id)) {
    throw new FeedError(tr('채널 ID 형식이 올바르지 않아요.'), 'badInput');
  }
  const key = String(apiKey || '').trim();
  const errors = [];
  let triedApi = false;

  if (preferApi && key) {
    triedApi = true;
    try {
      return await fetchChannelFeedViaApi(id, key);
    } catch (error) {
      errors.push(error);
    }
  }

  const feedUrl = `${YOUTUBE_ORIGIN}/feeds/videos.xml?channel_id=${encodeURIComponent(id)}`;
  try {
    const { text, via } = await fetchTextSmart(feedUrl, { proxyUrl, timeoutMs: 12000 });
    const parsed = parseVideosXml(text);
    if (parsed.title || parsed.items.length) return { ...parsed, via: via === 'worker' ? 'worker' : 'corsdev' };
    throw new FeedError(tr('피드 응답을 해석하지 못했어요. 잠시 후 다시 시도해 주세요.'), 'parse');
  } catch (error) {
    errors.push(error);
  }

  try {
    return await fetchChannelFeedViaRss2Json(id);
  } catch (error) {
    errors.push(error);
  }

  try {
    return await fetchChannelFeedViaPiped(id);
  } catch (error) {
    errors.push(error);
  }

  if (key && !triedApi) {
    triedApi = true;
    try {
      return await fetchChannelFeedViaApi(id, key);
    } catch (error) {
      errors.push(error);
    }
  }

  const relay = errors.find((e) => e?.code === 'relay');
  const notFound = errors.find((e) => e?.code === 'notFound');
  if (relay) throw relay;
  if (notFound) throw notFound;
  const detail = errors
    .map((e) => e?.detail || e?.message)
    .filter(Boolean)
    .slice(0, 3)
    .join(' / ');
  throw new FeedError(tr('채널 정보를 불러오지 못했어요 ({0}). 잠시 후 다시 시도해 주세요.', [detail || 'unknown']), 'unknown', {
    detail,
  });
}

/**
 * A channel's "uploads" playlist uses the same ID as the channel, with UC… → UU….
 * The YouTube IFrame Player can play it without any API key
 * (`listType=playlist&list=UU…`), so a whole channel can be watched in order.
 */
export function uploadsPlaylistId(channelId) {
  const id = String(channelId || '').trim();
  return /^UC[\w-]{20,}$/.test(id) ? `UU${id.slice(2)}` : '';
}

function uploadsApiErrorMessage(reason, status) {
  if (reason === 'keyInvalid' || reason === 'keyExpired' || reason === 'badRequest' || status === 400) {
    return 'API 키가 올바르지 않아요. 설정 탭에서 키를 확인해 주세요.';
  }
  if (reason === 'accessNotConfigured' || reason === 'SERVICE_DISABLED') {
    return '이 API 키에 YouTube Data API v3가 사용 설정되지 않았어요. Google Cloud Console에서 API를 사용 설정해 주세요.';
  }
  if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded' || reason === 'rateLimitExceeded') {
    return 'YouTube API 사용 한도를 초과했어요. 잠시 후 또는 내일 다시 시도해 주세요.';
  }
  if (reason === 'ipRefererBlocked') {
    return '이 API 키는 이 사이트 주소에서 사용할 수 없어요. 키 제한의 웹사이트에 배포 주소를 추가해 주세요.';
  }
  if (reason === 'playlistNotFound' || status === 404) {
    return '채널의 업로드 재생목록을 찾지 못했어요.';
  }
  if (status === 403) {
    return '이 API 키로는 채널 목록을 불러올 수 없어요. 키 제한과 YouTube Data API v3 사용 설정을 확인해 주세요.';
  }
  return '전체 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
}

/**
 * One page (up to 50 videos) of a channel's full uploads playlist through the
 * user's own YouTube Data API v3 key (stored only in this browser's localStorage).
 * The key is sent straight to googleapis.com — never to any server of this app.
 */
export async function fetchChannelUploadsPage(playlistId, { apiKey = '', pageToken = '' } = {}) {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('YouTube Data API 키가 없어요. 설정 탭에서 키를 먼저 넣어 주세요.');
  if (!/^UU[\w-]{20,}$/.test(String(playlistId || ''))) {
    throw new Error('채널의 업로드 재생목록을 찾지 못했어요.');
  }
  const params = new URLSearchParams({
    part: 'snippet',
    playlistId,
    maxResults: '50',
    key,
  });
  if (pageToken) params.set('pageToken', pageToken);
  const res = await fetchWithTimeout(
    `${GOOGLE_API_BASE}/playlistItems?${params.toString()}`,
    { headers: { Accept: 'application/json' } },
    12000
  );
  let payload = null;
  try {
    payload = await res.json();
  } catch (error) {
    payload = null;
  }
  if (!res.ok || payload?.error) {
    const reason = payload?.error?.errors?.[0]?.reason || payload?.error?.status || '';
    throw new Error(uploadsApiErrorMessage(reason, res.status));
  }
  const items = [];
  for (const raw of Array.isArray(payload?.items) ? payload.items : []) {
    const snippet = raw?.snippet || {};
    const id = String(snippet?.resourceId?.videoId || '').trim();
    if (!/^[\w-]{11}$/.test(id)) continue;
    const title = decodeHtml(snippet.title || '').trim();
    if (!title) continue;
    if (/^(Private video|Deleted video|비공개 동영상|삭제된 동영상)$/i.test(title)) continue;
    const thumbs = snippet.thumbnails || {};
    const thumb =
      thumbs.medium?.url || thumbs.high?.url || thumbs.standard?.url || thumbs.default?.url || thumbnailUrl(id);
    const author = decodeHtml(snippet.videoOwnerChannelTitle || snippet.channelTitle || '')
      .replace(/\s*-\s*YouTube\s*$/i, '')
      .trim();
    items.push({
      id,
      title,
      author,
      thumbnail: thumb,
      publishedAt: String(snippet.publishedAt || '').trim(),
      isShort: false,
    });
  }
  return {
    items,
    nextPageToken: String(payload?.nextPageToken || ''),
    totalResults: Number(payload?.pageInfo?.totalResults) || 0,
    via: 'api',
  };
}

/** Playlist fallback without any API key: public Invidious-compatible JSON endpoints. */
export async function fetchPlaylistInvidious(listId) {
  const id = String(listId || '').trim();
  let lastError = null;
  for (const base of INVIDIOUS_INSTANCES) {
    try {
      const res = await fetchWithTimeout(
        `${base}/api/v1/playlists/${encodeURIComponent(id)}`,
        { headers: { Accept: 'application/json' } },
        7000
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const videos = Array.isArray(data?.videos) ? data.videos : [];
      const items = videos
        .filter((v) => v && /^[\w-]{11}$/.test(String(v.videoId || '')))
        .map((v) => ({
          id: v.videoId,
          title: v.title || '',
          author: v.author || data.author || '',
          thumbnail: thumbnailUrl(v.videoId),
          duration: Number(v.lengthSeconds) || 0,
          publishedAt: v.publishedText || '',
        }));
      if (items.length) return { id, title: data.title || '', items, via: `invidious:${base}` };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(
    `Invidious 대체 서버에서도 재생목록을 불러오지 못했어요.${lastError ? ` (${lastError.message})` : ''}`
  );
}

// ---------------------------------------------------------------------------
// Bulk channel input parsing (v1.5.4)
// ---------------------------------------------------------------------------

const CSV_HEADER_RE = /^(channel\s*id|channel\s*url|channel\s*title)\b/i;

/**
 * Splits a textarea / file content into individual channel references.
 * Accepts newline or comma separated lists, YouTube subscriptions.csv rows
 * ("UC…,http://…,Title"), OPML <outline xmlUrl="…channel_id=UC…"> lines, and plain text.
 * Duplicate references (same channel ID / @handle) are collapsed.
 */
export function parseBulkChannelInput(raw) {
  const out = [];
  const seen = new Set();
  const add = (text, ref) => {
    if (!ref) return;
    const key = ref.channelId
      ? `id:${ref.channelId}`
      : ref.handle
        ? `h:${ref.handle.toLowerCase()}`
        : `u:${String(ref.url || '').toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ input: text, ref });
  };

  const lines = String(raw || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.replace(/^\ufeff/, '').trim();
    if (!line) continue;
    // CSV header row ("Channel Id,Channel Url,Channel Title")
    if (CSV_HEADER_RE.test(line) && /channel/i.test(line)) continue;

    // Channel IDs win over everything else on the same line (CSV rows, OPML xmlUrl, feed URLs).
    const ids = line.match(UC_GLOBAL);
    if (ids) {
      for (const id of ids) add(id, { channelId: id, handle: '', url: '', kind: 'channel' });
      continue;
    }

    const tokens = line
      .split(/[,\t;]+/)
      .map((t) => t.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
    for (const token of tokens) {
      const urls = token.match(YOUTUBE_URL_GLOBAL) || [];
      if (urls.length) {
        for (const url of urls) {
          const ref = parseChannelReference(url);
          if (ref) add(url.replace(/[.,;:!?)\]]+$/, ''), ref);
        }
        continue;
      }
      const ref = parseChannelReference(token);
      if (ref) add(ref.handle || ref.channelId || ref.url, ref);
    }
  }
  return out;
}
