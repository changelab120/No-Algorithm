// No Algorithm — focus rewards: saved time, streak, points, badges, titles

import { NOISES } from './noise.js';
import { tr } from './i18n.js';
import { esc } from './util.js';

export const POINT_RULES = {
  perMinuteWatch: 1,
  videoComplete: 10,
  // v1.5.6 — Pomodoro pays 1점 per full 10 focused minutes, not a flat bonus.
  pomodoroPointsPerUnit: 1,
  pomodoroUnitMin: 10,
  note: 2,
};

/**
 * v1.5.6 — Pomodoro points from the actual focused seconds of the session.
 * 1점 per full 10 minutes (floor): 30s → 0점, 9m59s → 0점, 10m → 1점, 25m → 2점, 50m → 5점.
 */
export function pomodoroPoints(elapsedSec) {
  const sec = Math.max(0, Number(elapsedSec) || 0);
  const unitSec = POINT_RULES.pomodoroUnitMin * 60;
  return Math.floor(sec / unitSec) * POINT_RULES.pomodoroPointsPerUnit;
}

// v1.5.5 — one transparent list of how points are earned. The Hall of Fame and
// the Rewards sheet both render from this array, and every value comes from
// POINT_RULES so the UI can never drift from the actual point logic.
export const POINT_RULE_ITEMS = [
  { id: 'watch', emoji: '▶️', key: '집중 시청 1분당 +{0}점', value: POINT_RULES.perMinuteWatch },
  { id: 'note', emoji: '📝', key: '시간 표시 메모 1개당 +{0}점', value: POINT_RULES.note },
  { id: 'complete', emoji: '🎬', key: '영상 완주 +{0}점', value: POINT_RULES.videoComplete },
  { id: 'pomodoro', emoji: '⏱️', key: '집중 타이머 10분당 +{0}점', value: POINT_RULES.pomodoroPointsPerUnit },
];

/** Renders the point-rule chips as translated HTML (already localized via tr()). */
export function pointRulesHTML() {
  return POINT_RULE_ITEMS.map(
    (item) =>
      `<span class="point-chip" role="listitem" data-point-rule="${esc(item.id)}"><span class="point-chip-emoji" aria-hidden="true">${item.emoji}</span><span class="point-chip-text">${esc(
        tr(item.key, [item.value])
      )}</span></span>`
  ).join('');
}

export const TITLES = [
  { id: 'starter', name: '첫 걸음', desc: '첫 보상 점수를 모았어요', test: (r) => r.lifetimePoints > 0 },
  { id: 'deep-worker', name: '딥 워커', desc: '집중 타이머 10회 완주', test: (r) => r.pomodoros >= 10 },
  { id: 'time-keeper', name: '시간 도둑', desc: '되찾은 시간 5시간 돌파', test: (r) => r.savedSec >= 5 * 3600 },
  { id: 'note-master', name: '노트 마스터', desc: '시간 표시 메모 50개', test: (r) => r.notesAdded >= 50 },
  { id: 'algorithm-slayer', name: '알고리즘 킬러', desc: '되찾은 시간 20시간 돌파', test: (r) => r.savedSec >= 20 * 3600 },
];

export const BADGES = [
  { id: 'first-note', group: '메모', name: '첫 메모', emoji: '📝', desc: '첫 시간 표시 메모를 남겼어요', test: (r) => r.notesAdded >= 1 },
  { id: 'notes-10', group: '메모', name: '메모 수집가', emoji: '🗂️', desc: '메모 10개를 모았어요', test: (r) => r.notesAdded >= 10 },
  { id: 'first-video', group: '완주', name: '첫 완주', emoji: '🎬', desc: '첫 영상을 끝까지 봤어요', test: (r) => r.completions >= 1 },
  { id: 'weekly-3', group: '주간', name: '주간 3회 완주', emoji: '📅', desc: '최근 7일 동안 3번 완주했어요', test: (r, extra) => extra.weekCompletions >= 3 },
  { id: 'total-10', group: '누적', name: '완주 10회', emoji: '🏆', desc: '누적 10번 완주했어요', test: (r) => r.completions >= 10 },
  { id: 'first-pomodoro', group: '집중 타이머', name: '첫 집중 타이머', emoji: '⏱️', desc: '첫 집중 타이머 세션을 마쳤어요', test: (r) => r.pomodoros >= 1 },
  { id: 'pomodoro-10', group: '집중 타이머', name: '집중 타이머 10회', emoji: '🔥', desc: '집중 타이머 10회 완주', test: (r) => r.pomodoros >= 10 },
  { id: 'streak-3', group: '연속', name: '3일 연속', emoji: '🌱', desc: '3일 연속으로 집중했어요', test: (r) => r.streak >= 3 || r.bestStreak >= 3 },
  { id: 'streak-7', group: '연속', name: '7일 연속', emoji: '🌟', desc: '7일 연속으로 집중했어요', test: (r) => r.streak >= 7 || r.bestStreak >= 7 },
  { id: 'saved-1h', group: '되찾은 시간', name: '1시간 되찾기', emoji: '⏳', desc: '되찾은 시간이 1시간을 넘었어요', test: (r) => r.savedSec >= 3600 },
  { id: 'saved-10h', group: '되찾은 시간', name: '10시간 되찾기', emoji: '🧭', desc: '되찾은 시간이 10시간을 넘었어요', test: (r) => r.savedSec >= 10 * 3600 },
  { id: 'points-100', group: '점수', name: '점수 100', emoji: '💎', desc: '보상 점수 100점을 모았어요', test: (r) => r.lifetimePoints >= 100 },
  { id: 'points-300', group: '점수', name: '점수 300', emoji: '👑', desc: '보상 점수 300점을 모았어요', test: (r) => r.lifetimePoints >= 300 },
];

export function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function yesterdayKey(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - 1);
  return localDateKey(d);
}

function emptyDay() {
  return { points: 0, savedSec: 0, pomodoros: 0, completions: 0, notes: 0, watchSec: 0 };
}

function dayBucket(rewards, key = localDateKey()) {
  if (!rewards.daily || typeof rewards.daily !== 'object') rewards.daily = {};
  if (!rewards.daily[key] || typeof rewards.daily[key] !== 'object') rewards.daily[key] = emptyDay();
  const bucket = rewards.daily[key];
  for (const k of Object.keys(emptyDay())) {
    if (!Number.isFinite(Number(bucket[k]))) bucket[k] = 0;
  }
  return bucket;
}

/** Marks today as an active day and advances (or restarts) the daily streak. */
export function markActivity(rewards, date = new Date()) {
  const today = localDateKey(date);
  if (rewards.lastActiveDate === today) return false;
  if (rewards.lastActiveDate === yesterdayKey(date)) rewards.streak = (rewards.streak || 0) + 1;
  else rewards.streak = 1;
  rewards.lastActiveDate = today;
  rewards.bestStreak = Math.max(rewards.bestStreak || 0, rewards.streak);
  dayBucket(rewards, today);
  return true;
}

export function addPoints(rewards, amount, { date = new Date() } = {}) {
  const n = Math.max(0, Math.round(Number(amount) || 0));
  if (!n) return 0;
  rewards.points = (rewards.points || 0) + n;
  rewards.lifetimePoints = Math.max(rewards.lifetimePoints || 0, rewards.points);
  dayBucket(rewards, localDateKey(date)).points += n;
  markActivity(rewards, date);
  return n;
}

/** kind: 'video' (완주) | 'pomodoro' (집중 세션 완료) */
export function addSavedTime(rewards, seconds, kind = 'video', { date = new Date() } = {}) {
  const sec = Math.max(0, Math.round(Number(seconds) || 0));
  if (!sec) return 0;
  rewards.savedSec = (rewards.savedSec || 0) + sec;
  const bucket = dayBucket(rewards, localDateKey(date));
  bucket.savedSec += sec;
  if (kind === 'video') {
    rewards.completions = (rewards.completions || 0) + 1;
    bucket.completions += 1;
  } else if (kind === 'pomodoro') {
    rewards.pomodoros = (rewards.pomodoros || 0) + 1;
    bucket.pomodoros += 1;
  }
  markActivity(rewards, date);
  return sec;
}

export function weekStats(rewards, date = new Date()) {
  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() - i);
    const key = localDateKey(d);
    days.push({ key, weekday: ['일', '월', '화', '수', '목', '금', '토'][d.getDay()], ...(rewards.daily?.[key] || emptyDay()) });
  }
  const sum = days.reduce(
    (acc, d) => ({
      completions: acc.completions + (d.completions || 0),
      pomodoros: acc.pomodoros + (d.pomodoros || 0),
      savedSec: acc.savedSec + (d.savedSec || 0),
      points: acc.points + (d.points || 0),
      notes: acc.notes + (d.notes || 0),
    }),
    { completions: 0, pomodoros: 0, savedSec: 0, points: 0, notes: 0 }
  );
  return { days, ...sum };
}

/** Re-evaluates badges & titles against current stats. Returns what was newly earned. */
export function evaluateRewards(rewards, { date = new Date() } = {}) {
  const week = weekStats(rewards, date);
  if (!Array.isArray(rewards.badges)) rewards.badges = [];
  if (!Array.isArray(rewards.titles)) rewards.titles = [];
  const now = Date.now();
  const have = new Set(rewards.badges.map((b) => b.id));
  const earnedBadges = [];
  for (const badge of BADGES) {
    if (have.has(badge.id)) continue;
    if (badge.test(rewards, { week, weekCompletions: week.completions })) {
      rewards.badges.push({ id: badge.id, earnedAt: now });
      earnedBadges.push(badge);
    }
  }
  const newTitles = [];
  for (const title of TITLES) {
    if (rewards.titles.includes(title.id)) continue;
    if (title.test(rewards)) {
      rewards.titles.push(title.id);
      newTitles.push(title);
    }
  }
  if ((!rewards.activeTitle || !rewards.titles.includes(rewards.activeTitle)) && rewards.titles.length) {
    rewards.activeTitle = rewards.titles[0];
  }
  return { earnedBadges, newTitles, week };
}

export function unlockedNoises(rewards) {
  const pts = rewards?.lifetimePoints || 0;
  return NOISES.filter((n) => pts >= n.need);
}

export function nextNoise(rewards) {
  const pts = rewards?.lifetimePoints || 0;
  return NOISES.find((n) => pts < n.need) || null;
}

export function titleName(id) {
  return TITLES.find((t) => t.id === id)?.name || '';
}

export function formatSavedTime(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}시간 ${m}분`;
  if (m > 0) return `${m}분`;
  return `${s}초`;
}
