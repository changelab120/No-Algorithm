// No Distraction — study archive helpers: markdown notes, daily heatmap, totals
// (pure functions shared by the player export sheet and the 기록 / archive tab)

import { formatTime } from './util.js';
import { formatSavedTime, localDateKey, titleName } from './rewards.js';
import { tr } from './i18n.js';

/** 192 -> "03:12", 3723 -> "1:02:03" (zero-padded MM:SS for timestamps) */
export function formatStamp(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function archiveDateKey(date = new Date()) {
  return localDateKey(date instanceof Date ? date : new Date(date));
}

function safeRewards(rewards) {
  return rewards && typeof rewards === 'object' ? rewards : {};
}

/** Full markdown document for one video's timestamp notes. */
export function buildVideoMarkdown(
  video,
  { rewards = {}, date = new Date(), headingLevel = 1, includeFooter = true } = {}
) {
  const r = safeRewards(rewards);
  const h = (level) => '#'.repeat(Math.max(1, Math.min(6, level)));
  const notes = [...(video.notes || [])].sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);
  const lines = [];
  lines.push(`${h(headingLevel)} ${video.title || video.id}`);
  lines.push('');
  if (video.author) lines.push(tr('- 채널: {0}', [video.author]));
  lines.push(tr('- 영상 링크: {0}', [`https://www.youtube.com/watch?v=${video.id}`]));
  if (video.duration > 0) lines.push(tr('- 영상 길이: {0}', [formatTime(video.duration)]));
  const watchedAt = video.lastWatchedAt || video.updatedAt || Date.now();
  lines.push(tr('- 시청일: {0}', [archiveDateKey(new Date(watchedAt))]));
  lines.push(tr('- 내보낸 날짜: {0}', [archiveDateKey(date)]));
  if (Array.isArray(video.tags) && video.tags.length) {
    lines.push(tr('- 태그: {0}', [video.tags.map((t) => `#${t}`).join(' ')]));
  }
  lines.push('');
  lines.push(tr('{0} 타임스탬프 메모 ({1})', [h(headingLevel + 1), notes.length]));
  lines.push('');
  if (!notes.length) {
    lines.push(tr('_아직 타임스탬프 메모가 없어요._'));
  }
  for (const note of notes) {
    const text = String(note.text || '').replace(/\r/g, '').replace(/\n/g, '\n  ');
    const t = Math.max(0, Math.floor(note.time));
    lines.push(
      `- **[${formatStamp(note.time)}](https://www.youtube.com/watch?v=${video.id}&t=${t}s)** — ${text}`
    );
  }
  if (includeFooter) {
    const streak = r.streak || 0;
    const best = r.bestStreak || 0;
    const tName = titleName(r.activeTitle);
    lines.push('');
    lines.push('---');
    lines.push('');
    lines.push(
      '> ' +
        tr('No Distraction · 되찾은 시간 {0} · 집중 포인트 {1}P · 연속 {2}일{3}{4}', [
          tr(formatSavedTime(r.savedSec || 0)),
          r.lifetimePoints || 0,
          streak,
          best > streak ? tr(' (최고 {0}일)', [best]) : '',
          tName ? tr(' · 칭호 {0}', [tr(tName)]) : '',
        ])
    );
  }
  return lines.join('\n');
}

/** One combined markdown notebook for several videos (whole archive or a selection). */
export function buildArchiveMarkdown(videos, { rewards = {}, date = new Date(), title = tr('내 공부 아카이브') } = {}) {
  const r = safeRewards(rewards);
  const list = (Array.isArray(videos) ? videos : []).filter(Boolean);
  const totalNotes = list.reduce((sum, v) => sum + (v.notes?.length || 0), 0);
  const lines = [];
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(tr('- 내보낸 날짜: {0}', [archiveDateKey(date)]));
  lines.push(tr('- 수록 영상: {0}편 · 타임스탬프 메모 {1}개', [list.length, totalNotes]));
  lines.push(
    tr('- 누적 지켜낸 시간: {0} · 집중 포인트 {1}P · 연속 기록 {2}일 (최고 {3}일)', [
      tr(formatSavedTime(r.savedSec || 0)),
      r.lifetimePoints || 0,
      r.streak || 0,
      r.bestStreak || 0,
    ])
  );
  lines.push(tr('- 영상 완주 {0}편 · 포모도로 {1}회', [r.completions || 0, r.pomodoros || 0]));
  lines.push('');
  lines.push('---');
  for (const video of list) {
    lines.push('');
    lines.push(buildVideoMarkdown(video, { rewards: r, date, headingLevel: 2, includeFooter: false }));
    lines.push('');
  }
  lines.push('---');
  lines.push('');
  lines.push('> ' + tr('No Distraction — 보고 싶은 영상만, 집중해서 보기.'));
  return lines.join('\n');
}

/** Column-major 7-day cells for the last `weeks` weeks (Sunday-first), ending this week. */
export function heatmapData(rewards = {}, date = new Date(), weeks = 13) {
  const r = safeRewards(rewards);
  const daily = r.daily && typeof r.daily === 'object' ? r.daily : {};
  const base = date instanceof Date ? date : new Date(date);
  const today = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const weekStart = new Date(today);
  weekStart.setDate(today.getDate() - today.getDay());
  const start = new Date(weekStart);
  start.setDate(weekStart.getDate() - (weeks - 1) * 7);
  const todayKey = localDateKey(today);

  const cells = [];
  const monthLabels = [];
  let activeDays = 0;
  let totalMin = 0;
  let lastLabelledMonth = -1;

  for (let col = 0; col < weeks; col += 1) {
    for (let row = 0; row < 7; row += 1) {
      const d = new Date(start);
      d.setDate(start.getDate() + col * 7 + row);
      const key = localDateKey(d);
      const future = d.getTime() > today.getTime();
      const bucket = daily[key] && typeof daily[key] === 'object' ? daily[key] : {};
      const savedSec = Math.max(0, Number(bucket.savedSec) || 0);
      const watchSec = Math.max(0, Number(bucket.watchSec) || 0);
      const notes = Math.max(0, Number(bucket.notes) || 0);
      const completions = Math.max(0, Number(bucket.completions) || 0);
      const pomodoros = Math.max(0, Number(bucket.pomodoros) || 0);
      const minutes = Math.round(savedSec / 60);
      let level = 0;
      if (future) level = -1;
      else if (savedSec >= 3600) level = 4;
      else if (minutes >= 30) level = 3;
      else if (minutes >= 15) level = 2;
      else if (minutes >= 1 || watchSec >= 60 || notes > 0 || completions > 0 || pomodoros > 0) level = 1;
      if (level > 0) activeDays += 1;
      totalMin += minutes;
      cells.push({
        key,
        col,
        row,
        day: d.getDate(),
        month: d.getMonth() + 1,
        future,
        isToday: key === todayKey,
        level,
        minutes,
        savedSec,
        watchSec,
        notes,
        completions,
        pomodoros,
      });
      if (row === 0 && !future && d.getMonth() !== lastLabelledMonth) {
        monthLabels.push({ col, label: `${d.getMonth() + 1}월` });
        lastLabelledMonth = d.getMonth();
      }
    }
  }
  // Drop a label that sits right next to the following one (e.g. a partial first
  // month followed by the new month in the very next column) so labels never overlap.
  const spacedLabels = monthLabels.filter((item, i) => {
    const next = monthLabels[i + 1];
    return !next || next.col - item.col >= 3;
  });
  return { cells, columns: weeks, monthLabels: spacedLabels, activeDays, totalMin, todayKey };
}

export function archiveTotals(state = {}) {
  const videos = Array.isArray(state.videos) ? state.videos : [];
  const r = safeRewards(state.rewards);
  const notes = videos.reduce((sum, v) => sum + (v.notes?.length || 0), 0);
  const videosWithNotes = videos.filter((v) => (v.notes?.length || 0) > 0).length;
  return {
    notes,
    videosWithNotes,
    videos: videos.length,
    savedSec: r.savedSec || 0,
    watchSec: r.watchSec || 0,
    points: r.lifetimePoints || 0,
    streak: r.streak || 0,
    bestStreak: r.bestStreak || 0,
    completions: r.completions || 0,
    pomodoros: r.pomodoros || 0,
    sessions: Array.isArray(state.sessions) ? state.sessions.length : 0,
  };
}
