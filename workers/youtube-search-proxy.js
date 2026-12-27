/**
 * No Algorithm — Cloudflare Worker: YouTube Data API 프록시 + 피드 릴레이
 * ---------------------------------------------------------------------------
 * 무료 Cloudflare 계정(Workers 무료 플랜: 하루 100,000 요청)에서 돌아가는
 * 단일 파일 Worker입니다. 앱의 "설정 → 검색·피드 프록시 URL"에 배포 주소
 * (예: https://nd-proxy.내아이디.workers.dev)를 넣으면:
 *
 *  1. 앱의 내장 검색이 API 키 없이 동작합니다.
 *     GET {worker}/search?part=snippet&type=video&q=...      → Google 응답 그대로 (24시간 캐시)
 *     GET {worker}/videos?part=contentDetails&id=...         → 길이(쇼츠 필터) 조회 (24시간 캐시)
 *     GET {worker}/playlistItems?... & /playlists?...        → 재생목록 일괄 가져오기
 *  2. 구독 채널 RSS/핸들 확인이 CORS 없이 동작합니다.
 *     GET {worker}/fetch?url=https://www.youtube.com/feeds/videos.xml?channel_id=UC...
 *     GET {worker}/fetch?url=https://www.youtube.com/@handle/videos
 *
 * 배포 방법 (무료):
 *   1) https://dash.cloudflare.com → Workers & Pages → Create → Worker
 *   2) 이 파일 내용을 붙여넣고 Deploy
 *   3) Worker → Settings → Variables and Secrets → Secret 추가
 *        이름: YT_API_KEY   값: Google Cloud Console에서 발급한 YouTube Data API v3 키
 *      (YouTube Data API v3는 사용 설정 + 키 제한에서 API만 허용 권장)
 *   4) 앱 설정에 https://<worker-name>.<subdomain>.workers.dev 를 붙여넣고 저장
 *
 * 이 파일은 정적 앱(no-distraction/)과 함께 배포되는 참고/배포용 코드이며,
 * 앱 자체는 이 Worker 없이도(내 API 키 직접 입력) 동작합니다.
 */

const GOOGLE_BASE = 'https://www.googleapis.com/youtube/v3';
const API_PATHS = new Set(['search', 'videos', 'playlistItems', 'channels', 'playlists']);
const FETCH_ALLOWED_HOSTS = new Set(['www.youtube.com', 'youtube.com', 'm.youtube.com', 'i.ytimg.com']);
const CACHE_24H = 60 * 60 * 24; // seconds
const CACHE_10M = 60 * 10;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Access-Control-Max-Age': '86400',
};

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

async function cachedFetch(request, url, ttlSeconds) {
  const cache = caches.default;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  const hit = await cache.match(cacheKey);
  if (hit) {
    const response = new Response(hit.body, hit);
    response.headers.set('X-ND-Cache', 'HIT');
    return response;
  }
  const upstream = await fetch(url.toString(), {
    cf: { cacheEverything: true, cacheTtl: ttlSeconds },
    headers: { Accept: 'application/json' },
  });
  const text = await upstream.text();
  const response = new Response(text, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      'Cache-Control': `public, max-age=${ttlSeconds}`,
      'X-ND-Cache': 'MISS',
    },
  });
  if (upstream.ok) {
    // Cache API는 request/response가 모두 GET이어야 저장됩니다.
    await cache.put(cacheKey, response.clone());
  }
  return response;
}

async function handleApi(request, url, env) {
  const path = url.pathname.replace(/^\/+/, '');
  if (!API_PATHS.has(path)) return json({ error: { message: 'unknown api path' } }, 404);

  const key = env.YT_API_KEY;
  if (!key) {
    return json(
      { error: { message: 'Worker secret YT_API_KEY is not configured.' } },
      500
    );
  }

  const allowed = new Set([
    'part', 'type', 'q', 'maxResults', 'order', 'regionCode', 'relevanceLanguage',
    'videoDuration', 'id', 'playlistId', 'pageToken', 'channelId', 'forUsername', 'forHandle', 'eventType',
  ]);
  const params = new URLSearchParams();
  for (const [k, v] of url.searchParams.entries()) {
    if (allowed.has(k)) params.set(k, v);
  }
  params.set('key', key);

  const target = new URL(`${GOOGLE_BASE}/${path}?${params.toString()}`);
  const response = await cachedFetch(request, target, CACHE_24H);
  return response;
}

async function handleFetch(request, url) {
  const raw = url.searchParams.get('url') || '';
  let target;
  try {
    target = new URL(raw);
  } catch (error) {
    return json({ error: { message: 'invalid url' } }, 400);
  }
  if (target.protocol !== 'https:' || !FETCH_ALLOWED_HOSTS.has(target.hostname)) {
    return json({ error: { message: 'host not allowed' } }, 403);
  }
  const upstream = await cachedFetch(request, target, CACHE_10M);
  const headers = new Headers(upstream.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  // Content-Type이 JSON으로 바뀌지 않도록 원본 유지 (XML/HTML 그대로 전달)
  return new Response(upstream.body, { status: upstream.status, headers });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== 'GET') {
      return json({ error: { message: 'method not allowed' } }, 405);
    }
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/+/, '');

    try {
      if (path === '' || path === 'health') {
        return json({ ok: true, hasKey: Boolean(env.YT_API_KEY), service: 'no-distraction-proxy' });
      }
      if (path === 'fetch') return await handleFetch(request, url);
      return await handleApi(request, url, env);
    } catch (error) {
      return json({ error: { message: String(error?.message || error) } }, 502);
    }
  },
};
