// No Distraction — YouTube-free feeds: channel RSS (videos.xml) without visiting YouTube,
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

/** Latest uploads of a channel from its public RSS feed (videos.xml), Shorts excluded. */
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
  let shortsExcluded = 0;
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
    if (looksLikeShort(item)) {
      shortsExcluded += 1;
      continue;
    }
    delete item.link;
    items.push(item);
  }
  return { title: feedTitle, items: items.slice(0, 20), shortsExcluded, via };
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
