// No Algorithm — YouTube-free feeds: channel RSS (videos.xml) without visiting YouTube,
// channel handle/URL resolution, playlist fallback via Invidious.

import { thumbnailUrl } from './parser.js';
import { normalizeProxyUrl } from './search.js';

// Public CORS relays used only as a fallback when no personal worker proxy is set.
const PUBLIC_CORS_PROXIES = [
  (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  (url) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
  (url) => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
  'https://iv.melmac.space',
];

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch text from a YouTube URL without CORS trouble:
 * 1) personal Cloudflare Worker proxy (/fetch?url=...), 2) direct, 3) public CORS relays.
 */
export async function fetchTextSmart(url, { proxyUrl = '' } = {}) {
  const proxy = normalizeProxyUrl(proxyUrl);
  const attempts = [];
  if (proxy) attempts.push({ name: 'worker', url: `${proxy}/fetch?url=${encodeURIComponent(url)}` });
  // YouTube sends no CORS headers, so a direct cross-origin fetch only produces
  // a blocked-request error in the console. Try it only for same-origin URLs.
  try {
    if (new URL(url, location.href).origin === location.origin) attempts.push({ name: 'direct', url });
  } catch (error) {
    /* ignore malformed url */
  }
  for (const wrap of PUBLIC_CORS_PROXIES) attempts.push({ name: 'relay', url: wrap(url) });

  const errors = [];
  for (const attempt of attempts) {
    try {
      const res = await fetchWithTimeout(attempt.url, { headers: { Accept: '*/*' } }, attempt.name === 'relay' ? 7000 : 9000);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text || text.length < 40) throw new Error('빈 응답');
      return { text, via: attempt.name };
    } catch (error) {
      errors.push(`${attempt.name}: ${error?.name === 'AbortError' ? '시간 초과' : error?.message || error}`);
    }
  }
  const hint = proxy
    ? 'Worker 프록시가 응답하는지 확인해 주세요.'
    : '설정에서 Cloudflare Worker 프록시 URL을 넣으면 훨씬 안정적으로 불러와요.';
  throw new Error(`피드를 불러오지 못했어요. ${hint}`);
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

/** Accepts a channel URL, @handle, or UC… channel ID. */
export function parseChannelReference(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const idMatch = raw.match(/UC[\w-]{22}/);
  if (idMatch) return { channelId: idMatch[0], handle: '', url: '' };
  const atMatch = raw.match(/@([\w.\-가-힣]+)/);
  if (atMatch) return { channelId: '', handle: `@${atMatch[1]}`, url: '' };
  if (/youtube\.com|youtu\.be/i.test(raw)) {
    return { channelId: '', handle: '', url: raw.startsWith('http') ? raw : `https://${raw}` };
  }
  if (/^[\w.\-가-힣]+$/.test(raw)) return { channelId: '', handle: `@${raw}`, url: '' };
  return null;
}

/** Resolve @handle / channel URL → { channelId, title, handle } */
export async function resolveChannel(input, { proxyUrl = '' } = {}) {
  const ref = parseChannelReference(input);
  if (!ref) {
    throw new Error('채널 주소(channel/UC…), @핸들, 또는 UC로 시작하는 채널 ID를 입력해 주세요.');
  }
  if (ref.channelId) {
    return { channelId: ref.channelId, handle: ref.handle, title: '', via: 'id' };
  }
  let pageUrl;
  if (ref.url) {
    pageUrl = ref.url.split('?')[0].replace(/\/+$/, '');
    if (/\/(videos|shorts|streams|playlists|about|featured)$/i.test(pageUrl)) {
      pageUrl = pageUrl.replace(/\/[^/]+$/, '');
    }
    pageUrl += '/videos';
  } else {
    pageUrl = `https://www.youtube.com/${ref.handle}/videos`;
  }
  const { text, via } = await fetchTextSmart(pageUrl, { proxyUrl });
  const idMatch =
    text.match(/"(?:externalId|channelId)":"(UC[\w-]{22})"/) || text.match(/\/channel\/(UC[\w-]{22})/);
  if (!idMatch) {
    throw new Error('채널 ID를 찾지 못했어요. 채널 페이지 주소나 @핸들을 다시 확인해 주세요.');
  }
  const titleMatch =
    text.match(/<meta property="og:title" content="([^"]+)"/) || text.match(/<title>([^<]+)<\/title>/);
  const title = decodeHtml(titleMatch?.[1] || '').replace(/\s*-\s*YouTube\s*$/i, '').trim();
  return { channelId: idMatch[1], handle: ref.handle, title, via };
}

function looksLikeShort(entry) {
  const title = String(entry.title || '');
  const link = String(entry.link || '');
  return /#shorts?\b|#쇼츠/i.test(title) || /\/shorts\//i.test(link);
}

/**
 * Latest uploads of a channel from its public RSS feed (videos.xml).
 * YouTube caps this feed at the latest 15 entries, so every item is returned
 * with `isShort` flagged (the UI lets the user include / exclude Shorts).
 */
export async function fetchChannelFeed(channelId, { proxyUrl = '' } = {}) {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const { text, via } = await fetchTextSmart(url, { proxyUrl });
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (!doc || doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('피드 응답을 해석하지 못했어요. 잠시 후 다시 시도해 주세요.');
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
  return { title: feedTitle, items: items.slice(0, 30), shortsCount, via };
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
    `https://www.googleapis.com/youtube/v3/playlistItems?${params.toString()}`,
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
