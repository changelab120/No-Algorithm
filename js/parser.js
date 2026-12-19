// No Distraction — YouTube URL parsing (watch / youtu.be / shorts / live / embed)

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

// ASCII URL-ish characters only, so Korean text stuck right after a shared link
// (e.g. "https://youtu.be/ID이거봐") doesn't get swallowed into the URL.
const URL_CANDIDATE_RE =
  /(?:https?:\/\/)?(?:[A-Za-z0-9-]+\.)*(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/[A-Za-z0-9\-._~:/?#[\]@!$&()*+,;=%]*/gi;

const TRAILING_PUNCTUATION_RE = /[).,;!?'"\]}&]+$/;

export function isValidVideoId(id) {
  return typeof id === 'string' && VIDEO_ID_RE.test(id);
}

export function thumbnailUrl(videoId, quality = 'mqdefault') {
  return `https://i.ytimg.com/vi/${videoId}/${quality}.jpg`;
}

/** "90", "90s", "1m30s", "1h2m3s", "1:30" -> seconds (or null) */
export function parseTimeParam(value) {
  if (value == null) return null;
  const raw = String(value).trim().toLowerCase();
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    return Math.max(0, Math.floor(Number(raw)));
  }
  if (/^\d{1,2}(?::\d{1,2}){1,2}$/.test(raw)) {
    return raw.split(':').map(Number).reduce((acc, n) => acc * 60 + n, 0);
  }
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
  if (match && (match[1] || match[2] || match[3])) {
    return (+match[1] || 0) * 3600 + (+match[2] || 0) * 60 + (+match[3] || 0);
  }
  return null;
}

/** ISO-8601 duration from YouTube Data API ("PT1H2M3S") -> seconds */
export function parseIsoDuration(iso) {
  if (!iso) return 0;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(iso));
  if (!match) return 0;
  const [, d, h, m, s] = match;
  return (+d || 0) * 86400 + (+h || 0) * 3600 + (+m || 0) * 60 + Math.floor(+s || 0);
}

function extractFromUrl(rawCandidate) {
  let candidate = rawCandidate.trim().replace(TRAILING_PUNCTUATION_RE, '');
  if (!candidate) return null;
  if (!/^https?:\/\//i.test(candidate)) candidate = `https://${candidate}`;

  let url;
  try {
    url = new URL(candidate);
  } catch (error) {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const segments = url.pathname.split('/').filter(Boolean);
  let videoId = null;

  if (host === 'youtu.be') {
    videoId = segments[0] || null;
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const head = (segments[0] || '').toLowerCase();
    if (head === 'watch') {
      videoId = url.searchParams.get('v');
    } else if (head === 'shorts' || head === 'live' || head === 'embed' || head === 'v') {
      videoId = segments[1] || null;
    }
  }

  if (!videoId) return null;
  videoId = videoId.split(/[?&#/]/)[0];
  if (!isValidVideoId(videoId)) return null;

  const rawTime = url.searchParams.get('t') ?? url.searchParams.get('start');
  const startTime = parseTimeParam(rawTime);

  return { videoId, startTime };
}

/**
 * Extract { videoId, startTime } from any pasted/shared text.
 * Supports watch?v=, youtu.be/, shorts/, live/, embed/, m./music. subdomains,
 * timestamp params (t= / start=), and a bare 11-character video ID.
 */
export function extractVideoInfo(input) {
  if (input == null) return null;
  const text = String(input)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!text) return null;

  URL_CANDIDATE_RE.lastIndex = 0;
  let match;
  while ((match = URL_CANDIDATE_RE.exec(text)) !== null) {
    const info = extractFromUrl(match[0]);
    if (info) return info;
  }

  if (isValidVideoId(text)) {
    return { videoId: text, startTime: null };
  }
  return null;
}

export function extractVideoId(input) {
  return extractVideoInfo(input)?.videoId ?? null;
}

/**
 * Android Web Share Target puts shared content into ?title=&text=&url=.
 * Returns null when the URL has none of those parameters.
 */
export function parseShareTarget(search) {
  let params;
  try {
    params = new URLSearchParams(search || '');
  } catch (error) {
    return null;
  }
  const title = params.get('title') || '';
  const text = params.get('text') || '';
  const url = params.get('url') || '';
  if (!title && !text && !url) return null;

  const sharedText = [url, text, title].filter(Boolean).join('\n').trim();
  const info = extractVideoInfo(sharedText);
  return {
    found: Boolean(info),
    videoId: info?.videoId ?? null,
    startTime: info?.startTime ?? null,
    sharedText,
  };
}
