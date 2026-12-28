// No Algorithm — Hall of Fame data adapter
//
// No Algorithm is a static site (GitHub Pages has no server or database), so
// there is no real cross-user ranking yet. This module keeps the leaderboard
// behind a tiny adapter interface:
//
//   adapter.fetchBoard({ world, limit }) -> Promise<{ source, entries }>
//
// Right now the only adapter is `createDemoAdapter()`, which serves a fixed,
// clearly-labelled demo dataset. When a backend is ready (Supabase, Firebase,
// Cloudflare D1, …) implement the same two-method object and pass it to
// `setLeaderboardAdapter()` — the Hall of Fame UI in js/hall.js does not change.

export const HALL_STORAGE_KEY = 'no-distraction:hall:v1';
// v1.5.5: remembers whether the visitor hid the demo rows in the Hall of Fame.
export const HALL_DEMO_HIDDEN_KEY = 'no-distraction:hall:demo-hidden';

export const GLOBAL_WORLD = { id: 'global', flag: '🌍', label: 'Global' };

// 1:1 with the nine UI languages.
export const HALL_WORLDS = [
  { id: 'ko', flag: '🇰🇷', label: '한국 월드' },
  { id: 'en', flag: '🇬🇧', label: 'English' },
  { id: 'zh', flag: '🇨🇳', label: '中文' },
  { id: 'hi', flag: '🇮🇳', label: 'India' },
  { id: 'es', flag: '🇪🇸', label: 'Español' },
  { id: 'fr', flag: '🇫🇷', label: 'Français' },
  { id: 'pt', flag: '🇧🇷', label: 'Brasil' },
  { id: 'ja', flag: '🇯🇵', label: '日本' },
  { id: 'id', flag: '🇮🇩', label: 'Indonesia' },
];

export function worldById(id) {
  if (id === 'global') return GLOBAL_WORLD;
  return HALL_WORLDS.find((w) => w.id === id) || null;
}

export function isWorldId(id) {
  return id === 'global' || HALL_WORLDS.some((w) => w.id === id);
}

// Deterministic sample dataset — NOT real users. Points drive the order.
export const DEMO_ENTRIES = [
  // 🇰🇷 한국 월드
  { id: 'd-ko-1', world: 'ko', name: '공부하는 고양이', points: 1420, minutes: 980, streak: 21 },
  { id: 'd-ko-2', world: 'ko', name: '새벽 세시', points: 1160, minutes: 810, streak: 14 },
  { id: 'd-ko-3', world: 'ko', name: '집중이 답이다', points: 890, minutes: 620, streak: 9 },
  { id: 'd-ko-4', world: 'ko', name: '말차 라떼', points: 610, minutes: 430, streak: 6 },
  // 🇬🇧 English
  { id: 'd-en-1', world: 'en', name: 'FocusFox', points: 1510, minutes: 1040, streak: 24 },
  { id: 'd-en-2', world: 'en', name: 'Maya Reads', points: 1220, minutes: 860, streak: 16 },
  { id: 'd-en-3', world: 'en', name: 'DeepWorkDan', points: 940, minutes: 660, streak: 11 },
  { id: 'd-en-4', world: 'en', name: 'QuietOwl', points: 560, minutes: 395, streak: 5 },
  // 🇨🇳 中文
  { id: 'd-zh-1', world: 'zh', name: '早起的猫', points: 1330, minutes: 920, streak: 19 },
  { id: 'd-zh-2', world: 'zh', name: '专注小王', points: 1050, minutes: 730, streak: 13 },
  { id: 'd-zh-3', world: 'zh', name: '今天也要努力', points: 780, minutes: 545, streak: 8 },
  { id: 'd-zh-4', world: 'zh', name: '一杯热茶', points: 520, minutes: 365, streak: 4 },
  // 🇮🇳 India
  { id: 'd-hi-1', world: 'hi', name: 'Aarav', points: 1260, minutes: 875, streak: 17 },
  { id: 'd-hi-2', world: 'hi', name: 'Priya', points: 980, minutes: 690, streak: 12 },
  { id: 'd-hi-3', world: 'hi', name: 'Rohan', points: 720, minutes: 505, streak: 7 },
  { id: 'd-hi-4', world: 'hi', name: 'Ananya', points: 480, minutes: 335, streak: 4 },
  // 🇪🇸 Español
  { id: 'd-es-1', world: 'es', name: 'Lucía', points: 1380, minutes: 955, streak: 20 },
  { id: 'd-es-2', world: 'es', name: 'Mateo', points: 1010, minutes: 710, streak: 12 },
  { id: 'd-es-3', world: 'es', name: 'Sofía', points: 760, minutes: 530, streak: 8 },
  { id: 'd-es-4', world: 'es', name: 'Diego', points: 540, minutes: 380, streak: 5 },
  // 🇫🇷 Français
  { id: 'd-fr-1', world: 'fr', name: 'Camille', points: 1290, minutes: 900, streak: 18 },
  { id: 'd-fr-2', world: 'fr', name: 'Léa', points: 970, minutes: 675, streak: 11 },
  { id: 'd-fr-3', world: 'fr', name: 'Hugo', points: 700, minutes: 490, streak: 7 },
  { id: 'd-fr-4', world: 'fr', name: 'Manon', points: 510, minutes: 355, streak: 4 },
  // 🇧🇷 Brasil
  { id: 'd-pt-1', world: 'pt', name: 'Ana Clara', points: 1350, minutes: 940, streak: 19 },
  { id: 'd-pt-2', world: 'pt', name: 'Pedro', points: 1040, minutes: 725, streak: 12 },
  { id: 'd-pt-3', world: 'pt', name: 'Juliana', points: 745, minutes: 520, streak: 8 },
  { id: 'd-pt-4', world: 'pt', name: 'Rafael', points: 500, minutes: 350, streak: 4 },
  // 🇯🇵 日本
  { id: 'd-ja-1', world: 'ja', name: 'まなぶ', points: 1440, minutes: 1000, streak: 22 },
  { id: 'd-ja-2', world: 'ja', name: 'さくら', points: 1110, minutes: 775, streak: 14 },
  { id: 'd-ja-3', world: 'ja', name: 'コーヒー党', points: 830, minutes: 580, streak: 9 },
  { id: 'd-ja-4', world: 'ja', name: '夜ふかし', points: 590, minutes: 410, streak: 5 },
  // 🇮🇩 Indonesia
  { id: 'd-id-1', world: 'id', name: 'Budi', points: 1250, minutes: 870, streak: 17 },
  { id: 'd-id-2', world: 'id', name: 'Sari', points: 960, minutes: 670, streak: 11 },
  { id: 'd-id-3', world: 'id', name: 'Andi', points: 730, minutes: 510, streak: 7 },
  { id: 'd-id-4', world: 'id', name: 'Dewi', points: 470, minutes: 330, streak: 4 },
];

export function compareEntries(a, b) {
  return (
    (Number(b.points) || 0) - (Number(a.points) || 0) ||
    (Number(b.minutes) || 0) - (Number(a.minutes) || 0) ||
    (Number(b.streak) || 0) - (Number(a.streak) || 0) ||
    String(a.name || '').localeCompare(String(b.name || ''))
  );
}

/**
 * Demo adapter: fixed sample data, no network. Clearly flagged as `source: 'demo'`.
 */
export function createDemoAdapter() {
  return {
    id: 'demo',
    kind: 'demo',
    async fetchBoard({ world = 'global', limit = 12 } = {}) {
      const all = DEMO_ENTRIES.filter((e) => world === 'global' || e.world === world);
      const entries = [...all].sort(compareEntries).slice(0, limit);
      return { source: 'demo', world, entries, total: all.length };
    },
  };
}

let activeAdapter = createDemoAdapter();

export function getLeaderboardAdapter() {
  return activeAdapter;
}

/**
 * Swaps the data source at runtime. A live adapter only has to provide:
 *   fetchBoard({ world, limit }) -> Promise<{ source, entries: [{id,name,world,points,minutes,streak}] }>
 * e.g. Supabase:
 *   setLeaderboardAdapter({
 *     id: 'supabase', kind: 'live',
 *     fetchBoard: ({ world, limit }) => supabase.rpc('hall_top', { world, limit_count: limit }),
 *   });
 */
export function setLeaderboardAdapter(adapter) {
  activeAdapter = adapter && typeof adapter.fetchBoard === 'function' ? adapter : createDemoAdapter();
  return activeAdapter;
}

export async function fetchHallBoard({ world = 'global', limit = 12 } = {}) {
  const safeWorld = isWorldId(world) ? world : 'global';
  try {
    const result = await activeAdapter.fetchBoard({ world: safeWorld, limit });
    const entries = Array.isArray(result?.entries) ? result.entries : [];
    return { source: result?.source || activeAdapter.kind || 'unknown', entries, total: result?.total ?? entries.length, world: safeWorld };
  } catch (error) {
    // Fall back to demo data so the hall never appears broken.
    const fallback = await createDemoAdapter().fetchBoard({ world: safeWorld, limit });
    return { ...fallback, error: true };
  }
}

/** Builds "my card" from the local rewards record. */
export function buildMyEntry({ nickname = '', world = 'en', savedSec = 0, streak = 0, points = 0 } = {}) {
  return {
    id: 'me',
    isMe: true,
    name: String(nickname || '').trim(),
    world: isWorldId(world) && world !== 'global' ? world : 'en',
    minutes: Math.max(0, Math.round((Number(savedSec) || 0) / 60)),
    streak: Math.max(0, Math.round(Number(streak) || 0)),
    points: Math.max(0, Math.round(Number(points) || 0)),
  };
}

/**
 * Merges my card into a board: my card joins the Global board and its own
 * world's board. Returns rows flagged `isMe` with 1-based `rank`.
 *
 * v1.5.5 rank fix: the previous version replaced the last top-N row with my
 * pinned card (`slice(0, limit - 1)` + me), which dropped rank N and made the
 * list jump e.g. 11 → 13. Now the full top-N list stays sequential (1..N) and
 * my card is pinned below it with its real rank across the whole list. When the
 * gap is larger than one rank (e.g. 27th), `gapBefore` marks a “⋯” divider.
 */
export function mergeMyEntry(entries, myEntry, world, limit = 12) {
  const rows = (Array.isArray(entries) ? entries : []).map((e) => ({ ...e, isMe: false }));
  const hasMe = Boolean(myEntry && myEntry.name);
  const belongs = hasMe && (world === 'global' || world === myEntry.world);
  if (belongs) {
    rows.push({ ...myEntry, isMe: true });
  }
  rows.sort(compareEntries);
  const ranked = rows.map((row, i) => ({ ...row, rank: i + 1 }));
  const out = ranked.slice(0, limit);
  // Make sure my card is visible when it belongs on this board: pin it below
  // the complete top-N list, keeping its accurately computed rank.
  if (belongs && !out.some((r) => r.isMe)) {
    const meRow = ranked.find((r) => r.isMe);
    if (meRow) {
      out.push({
        ...meRow,
        pinned: true,
        gapBefore: meRow.rank > out.length + 1,
      });
    }
  }
  return out;
}
