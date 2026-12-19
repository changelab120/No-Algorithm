// No Distraction — optional keyword-only YouTube search using the user's own Data API v3 key

import { parseIsoDuration, thumbnailUrl } from './parser.js';

const API_BASE = 'https://www.googleapis.com/youtube/v3';
const SHORTS_MAX_SECONDS = 180; // YouTube counts Shorts up to 3 minutes

export class SearchError extends Error {
  constructor(message, code = 'unknown') {
    super(message);
    this.name = 'SearchError';
    this.code = code;
  }
}

const resultCache = new Map();
const CACHE_LIMIT = 20;

export function clearSearchCache() {
  resultCache.clear();
}

function cacheSet(key, value) {
  if (resultCache.size >= CACHE_LIMIT) {
    const firstKey = resultCache.keys().next().value;
    resultCache.delete(firstKey);
  }
  resultCache.set(key, value);
}

function mapApiError(status, payload) {
  const reason = payload?.error?.errors?.[0]?.reason || payload?.error?.status || '';
  const apiMessage = String(payload?.error?.message || '');
  const haystack = `${reason} ${apiMessage}`;

  if (status === 400) {
    if (/API key|keyInvalid|badRequest/i.test(haystack)) {
      return new SearchError('API 키가 올바르지 않아요. 키를 다시 확인해 주세요.', 'bad-key');
    }
    return new SearchError('검색 요청이 올바르지 않아요. 검색어를 바꿔 다시 시도해 주세요.', 'bad-request');
  }
  if (status === 403) {
    if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded|quota/i.test(haystack)) {
      return new SearchError(
        '오늘의 YouTube API 할당량을 모두 사용했어요. 내일 다시 시도하거나 다른 API 키를 사용해 주세요.',
        'quota'
      );
    }
    if (/accessNotConfigured|SERVICE_DISABLED/i.test(haystack)) {
      return new SearchError(
        '이 API 키에 YouTube Data API v3가 사용 설정되지 않았어요. Google Cloud Console에서 API를 사용 설정해 주세요.',
        'api-disabled'
      );
    }
    if (/keyInvalid|API key/i.test(haystack)) {
      return new SearchError('API 키가 올바르지 않아요. 키를 다시 확인해 주세요.', 'bad-key');
    }
    if (/ipRefererBlocked|referer/i.test(haystack)) {
      return new SearchError(
        '이 웹사이트 주소에서는 API 키를 사용할 수 없어요. 키의 웹사이트 제한 설정에 현재 주소를 추가해 주세요.',
        'referer'
      );
    }
    return new SearchError('검색 권한이 거부됐어요. API 키와 제한 설정을 확인해 주세요.', 'forbidden');
  }
  if (status === 429) {
    return new SearchError('요청이 너무 많아요. 잠시 후 다시 시도해 주세요.', 'rate');
  }
  return new SearchError(`검색 중 문제가 생겼어요. (오류 ${status}) 잠시 후 다시 시도해 주세요.`, 'http');
}

async function apiGet(url, signal) {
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
      'network'
    );
  }

  if (response.ok) {
    try {
      return await response.json();
    } catch (error) {
      throw new SearchError('검색 응답을 읽을 수 없어요. 잠시 후 다시 시도해 주세요.', 'parse');
    }
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    payload = null;
  }
  throw mapApiError(response.status, payload);
}

/**
 * Keyword search with no recommendation feed. Returns plain keyword matches only.
 */
export async function searchYouTube({
  apiKey,
  query,
  excludeShorts = true,
  length = 'any',
  order = 'relevance',
  maxResults = 30,
  signal,
}) {
  const key = String(apiKey || '').trim();
  if (!key) {
    throw new SearchError('API 키가 없어요. 설정에서 YouTube Data API v3 키를 입력해 주세요.', 'no-key');
  }
  const q = String(query || '').trim();
  if (!q) {
    throw new SearchError('검색어를 입력해 주세요.', 'empty');
  }

  const cacheKey = JSON.stringify([q, Boolean(excludeShorts), length, order]);
  if (resultCache.has(cacheKey)) {
    return resultCache.get(cacheKey);
  }

  const searchParams = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    q,
    maxResults: String(maxResults),
    order,
    regionCode: 'KR',
    relevanceLanguage: 'ko',
    key,
  });
  if (length === 'short' || length === 'medium' || length === 'long') {
    searchParams.set('videoDuration', length);
  }

  const searchData = await apiGet(`${API_BASE}/search?${searchParams.toString()}`, signal);
  const rawItems = (Array.isArray(searchData.items) ? searchData.items : []).filter(
    (item) => item && item.id && item.id.videoId && item.snippet
  );

  if (rawItems.length === 0) {
    const emptyResult = {
      items: [],
      rawCount: 0,
      shortsExcluded: 0,
      unavailableExcluded: 0,
      query: q,
    };
    cacheSet(cacheKey, emptyResult);
    return emptyResult;
  }

  const ids = rawItems.map((item) => item.id.videoId);

  // Second cheap call (1 quota unit) for exact durations: needed for the
  // Shorts filter and length badges. Also drops videos that were removed.
  const videoParams = new URLSearchParams({
    part: 'contentDetails',
    id: ids.join(','),
    key,
  });
  const videoData = await apiGet(`${API_BASE}/videos?${videoParams.toString()}`, signal);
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

  const result = {
    items,
    rawCount: rawItems.length,
    shortsExcluded,
    unavailableExcluded,
    query: q,
  };
  cacheSet(cacheKey, result);
  return result;
}
