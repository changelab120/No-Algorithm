// No Distraction — theme-aware study certificate image renderer (Canvas → PNG)
// Formats: Instagram story 9:16 (1080×1920), feed 4:5 (1080×1350), Kakao square 1:1 (1080×1080)

import { formatTime } from './util.js';
import { formatSavedTime, localDateKey } from './rewards.js';
import { formatStamp } from './archive.js';
import { tr } from './i18n.js';

export const CERT_FORMATS = {
  story: { id: 'story', name: '스토리 9:16', w: 1080, h: 1920, maxNotes: 5 },
  feed: { id: 'feed', name: '피드 4:5', w: 1080, h: 1350, maxNotes: 4 },
  square: { id: 'square', name: '카톡 1:1', w: 1080, h: 1080, maxNotes: 3 },
};

const CERT_THEMES = {
  sketch: {
    dark: false,
    bg: '#ffffff',
    panel: '#ffffff',
    ink: '#111111',
    sub: '#4c4c4c',
    faint: '#f4f4f5',
    line: '#111111',
    lineW: 8,
    cardLine: '#111111',
    cardLineW: 4.5,
    badgeBg: '#e4e4e7',
    badgeInk: '#111111',
    mid: '#a1a1aa',
  },
  light: {
    dark: false,
    bg: '#ffffff',
    panel: '#fafafa',
    ink: '#111111',
    sub: '#52525b',
    faint: '#f4f4f5',
    line: '#18181b',
    lineW: 4,
    cardLine: '#a1a1aa',
    cardLineW: 2.5,
    badgeBg: '#f4f4f5',
    badgeInk: '#111111',
    mid: '#a1a1aa',
  },
  dark: {
    dark: true,
    bg: '#0d0d0f',
    panel: '#18181b',
    ink: '#f4f4f5',
    sub: '#a1a1aa',
    faint: '#18181b',
    line: '#3f3f46',
    lineW: 3,
    cardLine: '#3f3f46',
    cardLineW: 2.5,
    badgeBg: '#27272a',
    badgeInk: '#f4f4f5',
    mid: '#52525b',
  },
};

const CERT_LAYOUTS = {
  story: {
    pad: 84,
    frame: 24,
    headY: 220,
    logo: 80,
    ruleTop: 34,
    ruleGap: 58,
    eyebrow: 30,
    eyebrowGap: 16,
    big: 200,
    unitRatio: 0.36,
    bigGap: 48,
    head: 34,
    headLine: 48,
    headGap: 38,
    boxH: 120,
    boxGap: 40,
    boxLabel: 24,
    boxValue: 36,
    chipH: 42,
    chipText: 24,
    title: 50,
    titleLine: 66,
    meta: 27,
    notesHeaderH: 66,
    notesHeaderText: 30,
    noteItemH: 72,
    noteTime: 30,
    noteText: 28,
    timeCol: 150,
    boxPad: 28,
    footerH: 300,
    footerLogo: 52,
    footTitle: 34,
    footSub: 23,
    stampRatio: 0.45,
  },
  feed: {
    pad: 78,
    frame: 22,
    headY: 66,
    logo: 66,
    ruleTop: 22,
    ruleGap: 40,
    eyebrow: 26,
    eyebrowGap: 12,
    big: 152,
    unitRatio: 0.35,
    bigGap: 40,
    head: 32,
    headLine: 44,
    headGap: 28,
    boxH: 104,
    boxGap: 32,
    boxLabel: 21,
    boxValue: 32,
    chipH: 38,
    chipText: 21,
    title: 44,
    titleLine: 58,
    meta: 24,
    notesHeaderH: 56,
    notesHeaderText: 26,
    noteItemH: 62,
    noteTime: 26,
    noteText: 25,
    timeCol: 128,
    boxPad: 24,
    footerH: 118,
    footerLogo: 42,
    footTitle: 30,
    footSub: 20,
    stampRatio: 0.47,
  },
  square: {
    pad: 72,
    frame: 18,
    headY: 50,
    logo: 54,
    ruleTop: 16,
    ruleGap: 28,
    eyebrow: 22,
    eyebrowGap: 8,
    big: 124,
    unitRatio: 0.34,
    bigGap: 30,
    head: 25,
    headLine: 34,
    headGap: 22,
    boxH: 92,
    boxGap: 24,
    boxLabel: 18,
    boxValue: 26,
    chipH: 32,
    chipText: 18,
    title: 38,
    titleLine: 48,
    meta: 20,
    notesHeaderH: 48,
    notesHeaderText: 22,
    noteItemH: 56,
    noteTime: 22,
    noteText: 21,
    timeCol: 108,
    boxPad: 20,
    footerH: 96,
    footerLogo: 36,
    footTitle: 26,
    footSub: 18,
    stampRatio: 0.42,
  },
};

function certFont(weight, size) {
  return `${weight} ${size}px "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", system-ui, sans-serif`;
}

function certRoundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function certWrap(ctx, text, maxWidth, maxLines) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  const out = [];
  let line = '';
  let truncated = false;
  const widthOf = (s) => ctx.measureText(s).width;
  const words = clean ? clean.split(' ') : [];
  const pushLongWord = (word) => {
    for (const ch of Array.from(word)) {
      const next = line + ch;
      if (line && widthOf(next) > maxWidth) {
        out.push(line);
        if (out.length >= maxLines) {
          truncated = true;
          return false;
        }
        line = ch;
      } else {
        line = next;
      }
    }
    return true;
  };
  for (let w = 0; w < words.length; w += 1) {
    const word = words[w];
    const candidate = line ? `${line} ${word}` : word;
    if (widthOf(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) {
      out.push(line);
      if (out.length >= maxLines) {
        truncated = true;
        line = '';
        break;
      }
      line = '';
    }
    if (widthOf(word) <= maxWidth) {
      line = word;
    } else if (!pushLongWord(word)) {
      line = '';
      break;
    }
  }
  if (!truncated && line) out.push(line);
  if (out.length > maxLines) {
    out.length = maxLines;
    truncated = true;
  }
  if (truncated && out.length) {
    let last = out[out.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    out[out.length - 1] = `${last}…`;
  }
  return out;
}

function drawCertLogo(ctx, x, y, size, theme) {
  certRoundRect(ctx, x, y, size, size, size * 0.27);
  ctx.fillStyle = theme.ink;
  ctx.fill();
  ctx.fillStyle = theme.bg;
  const cx = x + size * 0.54;
  const cy = y + size * 0.5;
  const r = size * 0.24;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy - r);
  ctx.lineTo(cx + r * 0.95, cy);
  ctx.lineTo(cx - r * 0.62, cy + r);
  ctx.closePath();
  ctx.fill();
}

function drawCertStamp(ctx, cx, cy, radius, line1, line2, theme) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.13);
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = Math.max(3, radius * 0.055);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = Math.max(1.5, radius * 0.022);
  ctx.beginPath();
  ctx.arc(0, 0, radius - radius * 0.14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'center';
  ctx.font = certFont(900, Math.round(radius * 0.52));
  ctx.fillText(line1, 0, radius * 0.1);
  ctx.fillStyle = theme.sub;
  ctx.font = certFont(800, Math.round(radius * 0.27));
  ctx.fillText(line2, 0, radius * 0.5);
  ctx.textAlign = 'left';
  ctx.restore();
}

function fitFontSize(ctx, text, weight, size, maxWidth) {
  let s = size;
  while (s > 12) {
    ctx.font = certFont(weight, s);
    if (ctx.measureText(text).width <= maxWidth) break;
    s -= 2;
  }
  return s;
}

/**
 * Renders the certificate and returns the canvas (1080-wide PNG-ready).
 * stats: { bigMin, bigLabel, headline, streak, savedSec, points, title }
 */
export function buildCertificate({
  video = null,
  notes = [],
  theme = 'sketch',
  format = 'story',
  date = new Date(),
  stats = {},
} = {}) {
  const fmt = CERT_FORMATS[format] || CERT_FORMATS.story;
  const t = CERT_THEMES[theme] || CERT_THEMES.sketch;
  const L = CERT_LAYOUTS[fmt.id] || CERT_LAYOUTS.story;
  const W = fmt.w;
  const H = fmt.h;
  const pad = L.pad;
  const contentW = W - pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const d = date instanceof Date ? date : new Date(date);
  const dateLabel = `${d.getFullYear()}. ${String(d.getMonth() + 1).padStart(2, '0')}. ${String(d.getDate()).padStart(2, '0')}`;

  // ---- background ----
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, W, H);
  if (t.dark) {
    const glow = ctx.createRadialGradient(W * 0.5, 120, 20, W * 0.5, 120, H * 0.7);
    glow.addColorStop(0, 'rgba(255,255,255,0.07)');
    glow.addColorStop(0.55, 'rgba(255,255,255,0.015)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }

  // ---- outer frame ----
  certRoundRect(ctx, L.frame, L.frame, W - L.frame * 2, H - L.frame * 2, 46);
  ctx.strokeStyle = t.line;
  ctx.lineWidth = t.lineW;
  ctx.stroke();

  // ---- header ----
  const headY = L.headY;
  drawCertLogo(ctx, pad, headY, L.logo, t);
  const tx = pad + L.logo + 22;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = t.ink;
  ctx.font = certFont(900, Math.round(L.logo * (fmt.id === 'story' ? 0.5 : 0.52)));
  ctx.fillText('NO DISTRACTION', tx, headY + L.logo * 0.5);
  ctx.fillStyle = t.sub;
  ctx.font = certFont(700, Math.round(L.logo * (fmt.id === 'story' ? 0.31 : 0.32)));
  ctx.fillText(tr('집중 학습 인증 카드'), tx, headY + L.logo * 0.93);

  ctx.textAlign = 'right';
  ctx.fillStyle = t.sub;
  ctx.font = certFont(700, Math.round(L.logo * (fmt.id === 'story' ? 0.32 : 0.34)));
  ctx.fillText(dateLabel, W - pad, headY + L.logo * 0.6);
  ctx.textAlign = 'left';

  let y = headY + L.logo + L.ruleTop;
  ctx.strokeStyle = t.line;
  ctx.lineWidth = fmt.id === 'story' ? 3 : 2.4;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(W - pad, y);
  ctx.stroke();
  y += L.ruleGap;

  // ---- big saved-time number + streak stamp ----
  ctx.fillStyle = t.sub;
  ctx.font = certFont(800, L.eyebrow);
  ctx.fillText(tr(stats.bigLabel || '오늘 지켜낸 시간'), pad, y);
  y += L.eyebrowGap;
  const bigSize = L.big;
  const baseline = y + bigSize * 0.82;
  const numText = String(Math.max(0, Math.round(Number(stats.bigMin) || 0)));
  ctx.fillStyle = t.ink;
  ctx.font = certFont(900, bigSize);
  const numW = ctx.measureText(numText).width;
  ctx.fillText(numText, pad - 6, baseline);
  ctx.font = certFont(800, Math.round(bigSize * L.unitRatio));
  ctx.fillText(tr('분'), pad + numW + 8, baseline);

  const stampR = Math.round(bigSize * L.stampRatio);
  const stampCx = W - pad - stampR;
  const stampCy = Math.max(y - stampR * 0.2, baseline - bigSize * 0.58);
  drawCertStamp(ctx, stampCx, stampCy, stampR, tr('{0}일', [Math.max(0, Number(stats.streak) || 0)]), tr('연속 성공'), t);

  y = baseline + L.bigGap;
  ctx.fillStyle = t.ink;
  ctx.font = certFont(700, L.head);
  const headLines = certWrap(ctx, tr(stats.headline || ''), contentW, 2);
  for (const line of headLines) {
    ctx.fillText(line, pad, y);
    y += L.headLine;
  }
  y = y - L.headLine + L.headGap;

  // ---- stat boxes ----
  const gap = 16;
  const boxW = Math.floor((contentW - gap * 2) / 3);
  const boxes = [
    { label: tr('연속 기록'), value: tr('{0}일', [Math.max(0, Number(stats.streak) || 0)]) },
    { label: tr('누적 지켜냄'), value: tr(formatSavedTime(stats.savedSec || 0)) },
    { label: tr('집중 포인트'), value: `${Math.round(Number(stats.points) || 0)}P` },
  ];
  boxes.forEach((b, i) => {
    const bx = pad + i * (boxW + gap);
    certRoundRect(ctx, bx, y, boxW, L.boxH, 20);
    ctx.fillStyle = t.panel;
    ctx.fill();
    ctx.strokeStyle = t.cardLine;
    ctx.lineWidth = t.cardLineW;
    ctx.stroke();
    ctx.fillStyle = t.sub;
    ctx.font = certFont(700, L.boxLabel);
    ctx.fillText(b.label, bx + 20, y + L.boxLabel * 1.85);
    ctx.fillStyle = t.ink;
    const size = fitFontSize(ctx, b.value, 800, L.boxValue, boxW - 36);
    ctx.font = certFont(800, size);
    ctx.fillText(b.value, bx + 20, y + L.boxH - Math.round(L.boxH * 0.2));
  });
  y += L.boxH + L.boxGap;

  // ---- video title & meta ----
  const chipName = tr('오늘의 학습');
  ctx.font = certFont(800, L.chipText);
  const chipW = ctx.measureText(chipName).width + 32;
  certRoundRect(ctx, pad, y, chipW, L.chipH, 12);
  ctx.fillStyle = t.badgeBg;
  ctx.fill();
  ctx.strokeStyle = t.cardLine;
  ctx.lineWidth = t.cardLineW;
  ctx.stroke();
  ctx.fillStyle = t.badgeInk;
  ctx.fillText(chipName, pad + 16, y + L.chipH * 0.69);
  y += L.chipH + Math.round(L.chipH * 0.34);

  ctx.fillStyle = t.ink;
  ctx.font = certFont(800, L.title);
  const titleLines = certWrap(ctx, video?.title || tr('오늘의 집중 세션'), contentW, 2);
  for (const line of titleLines) {
    ctx.fillText(line, pad, y + L.title * 0.84);
    y += L.titleLine;
  }
  y += Math.round(L.title * 0.22);
  const metaParts = [];
  if (video?.author) metaParts.push(video.author);
  if (video?.duration > 0) metaParts.push(tr('길이 {0}', [formatTime(video.duration)]));
  metaParts.push(dateLabel);
  ctx.fillStyle = t.sub;
  ctx.font = certFont(600, L.meta);
  const metaLine = certWrap(ctx, metaParts.join(' · '), contentW, 1)[0] || '';
  ctx.fillText(metaLine, pad, y);
  y += Math.round(L.meta * 0.9);

  // ---- timestamp notes excerpt ----
  const footerTop = H - L.footerH;
  const bottomLimit = footerTop - (fmt.id === 'story' ? 36 : fmt.id === 'feed' ? 20 : 14);
  const noteList = (Array.isArray(notes) ? notes : [])
    .filter((n) => n && String(n.text || '').trim())
    .sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);
  let boxY = y + Math.round(L.noteItemH * 0.12);

  if (noteList.length) {
    const avail = bottomLimit - boxY;
    const fit = Math.floor((avail - L.notesHeaderH - L.boxPad) / L.noteItemH);
    const maxItems = Math.max(0, Math.min(fmt.maxNotes, fit));
    if (maxItems > 0) {
      const shown = noteList.slice(0, maxItems);
      const extra = noteList.length - shown.length;
      const extraH = extra > 0 ? Math.round(L.noteItemH * 0.72) : 0;
      const boxH = L.notesHeaderH + shown.length * L.noteItemH + extraH + L.boxPad;
      certRoundRect(ctx, pad, boxY, contentW, boxH, 22);
      ctx.fillStyle = t.panel;
      ctx.fill();
      ctx.strokeStyle = t.cardLine;
      ctx.lineWidth = t.cardLineW;
      ctx.stroke();

      const innerX = pad + L.boxPad;
      ctx.fillStyle = t.ink;
      ctx.font = certFont(800, L.notesHeaderText);
      ctx.fillText(tr('타임스탬프 메모'), innerX, boxY + L.notesHeaderH * 0.62);
      ctx.fillStyle = t.sub;
      ctx.font = certFont(700, Math.round(L.notesHeaderText * 0.82));
      ctx.textAlign = 'right';
      ctx.fillText(tr('{0}개', [noteList.length]), W - pad - L.boxPad, boxY + L.notesHeaderH * 0.62);
      ctx.textAlign = 'left';

      let rowY = boxY + L.notesHeaderH;
      shown.forEach((note) => {
        const baseY = rowY + L.noteItemH * 0.64;
        ctx.fillStyle = t.ink;
        ctx.font = certFont(800, L.noteTime);
        ctx.fillText(formatStamp(note.time), innerX, baseY);
        ctx.fillStyle = t.sub;
        ctx.font = certFont(600, L.noteText);
        const textLines = certWrap(ctx, String(note.text).replace(/\s+/g, ' '), contentW - L.boxPad * 2 - L.timeCol, 1);
        ctx.fillText(textLines[0] || '', innerX + L.timeCol, baseY);
        rowY += L.noteItemH;
      });
      if (extra > 0) {
        ctx.fillStyle = t.sub;
        ctx.font = certFont(600, Math.round(L.noteText * 0.82));
        ctx.fillText(tr('외 {0}개 메모 — 기록 탭에서 모두 볼 수 있어요', [extra]), innerX, rowY + extraH * 0.68);
      }
    }
  } else {
    ctx.fillStyle = t.sub;
    ctx.font = certFont(600, L.noteText);
    ctx.fillText(tr('메모 없이도 오늘의 집중을 지켜냈어요.'), pad, boxY + L.noteText);
  }

  // ---- footer ----
  ctx.strokeStyle = t.line;
  ctx.lineWidth = fmt.id === 'story' ? 3 : 2.4;
  ctx.beginPath();
  ctx.moveTo(pad, footerTop);
  ctx.lineTo(W - pad, footerTop);
  ctx.stroke();

  const fLogo = L.footerLogo;
  const fTop = footerTop + (fmt.id === 'story' ? 26 : 16);
  drawCertLogo(ctx, pad, fTop, fLogo, t);
  ctx.fillStyle = t.ink;
  ctx.font = certFont(900, L.footTitle);
  ctx.fillText('No Distraction', pad + fLogo + 16, fTop + fLogo * 0.52);
  ctx.fillStyle = t.sub;
  ctx.font = certFont(600, L.footSub);
  ctx.fillText(tr('보고 싶은 영상만, 집중해서 보기.'), pad + fLogo + 16, fTop + fLogo * 0.96);

  ctx.textAlign = 'right';
  ctx.fillStyle = t.sub;
  ctx.font = certFont(700, Math.round(L.footSub * 1.02));
  const rightLabel = stats.title ? tr('칭호 · {0}', [tr(stats.title)]) : tr('집중 학습 인증');
  ctx.fillText(rightLabel, W - pad, fTop + fLogo * 0.58);
  ctx.textAlign = 'left';

  return canvas;
}

/** The copy shared by the certificate and the celebration overlay. */
export function certificateHeadline({ todayMin, streak, fallbackMin = 0 }) {
  const streakText = tr('{0}일 연속 성공', [Math.max(1, Number(streak) || 1)]);
  if (todayMin > 0) {
    return tr('오늘 알고리즘에 뺏길 뻔한 {0}분을 지켜냈어요 · {1}', [todayMin, streakText]);
  }
  return tr('알고리즘에 뺏길 뻔한 {0}분을 지켜냈어요 · {1}', [
    Math.max(1, Number(fallbackMin) || 1),
    streakText,
  ]);
}

/** Local date key helper kept here so callers can build stats without extra imports. */
export function certDateKey(date = new Date()) {
  return localDateKey(date);
}
