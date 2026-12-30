// No Algorithm — Hall of Fame view (명예의 전당)
//
// Static-site honest design:
//  • The board shown is the demo dataset from js/leaderboard.js and is labelled
//    "Preview / Demo data — live sync coming soon" in the UI.
//  • "My card" is built only from this browser's localStorage rewards record.
//  • Swapping in a live backend later = setLeaderboardAdapter() in leaderboard.js.
//  • v1.5.5: point rules box, demo-data show/hide toggle (persisted), and the
//    sequential-rank fix when my card is pinned below the top-N list.

import { esc } from './util.js';
import { getLanguage, onLanguageChange, tr } from './i18n.js';
import { pointRulesHTML } from './rewards.js';
import {
  GLOBAL_WORLD,
  HALL_WORLDS,
  HALL_STORAGE_KEY,
  HALL_DEMO_HIDDEN_KEY,
  worldById,
  isWorldId,
  fetchHallBoard,
  buildMyEntry,
  mergeMyEntry,
} from './leaderboard.js';

const BOARD_LIMIT = 12;
// Fetch enough rows to compute my card's true rank across the whole list even
// when it is pinned below the visible top-12 (v1.5.5 rank fix).
const BOARD_FETCH_LIMIT = 200;

function loadProfile() {
  try {
    const raw = localStorage.getItem(HALL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          nickname: typeof parsed.nickname === 'string' ? parsed.nickname.slice(0, 18) : '',
          world: isWorldId(parsed.world) && parsed.world !== 'global' ? parsed.world : null,
        };
      }
    }
  } catch (error) {
    /* ignore */
  }
  return { nickname: '', world: null };
}

function saveProfile(profile) {
  try {
    localStorage.setItem(HALL_STORAGE_KEY, JSON.stringify(profile));
  } catch (error) {
    /* ignore */
  }
}

function loadDemoHidden() {
  try {
    return localStorage.getItem(HALL_DEMO_HIDDEN_KEY) === '1';
  } catch (error) {
    return false;
  }
}

function saveDemoHidden(hidden) {
  try {
    localStorage.setItem(HALL_DEMO_HIDDEN_KEY, hidden ? '1' : '0');
  } catch (error) {
    /* ignore */
  }
}

function defaultWorld() {
  const lang = getLanguage();
  return HALL_WORLDS.some((w) => w.id === lang) ? lang : 'en';
}

export function initHall({ getStats } = {}) {
  const dlg = document.getElementById('dlg-hall');
  if (!dlg) return { open() {}, refresh() {} };

  const els = {
    meWorldBadge: dlg.querySelector('#hall-me-world-badge'),
    meMinutes: dlg.querySelector('#hall-me-minutes'),
    meStreak: dlg.querySelector('#hall-me-streak'),
    mePoints: dlg.querySelector('#hall-me-points'),
    nickname: dlg.querySelector('#hall-nickname'),
    world: dlg.querySelector('#hall-world'),
    save: dlg.querySelector('#hall-save'),
    hint: dlg.querySelector('#hall-me-hint'),
    filters: dlg.querySelector('#hall-filters'),
    meta: dlg.querySelector('#hall-board-meta'),
    list: dlg.querySelector('#hall-list'),
    pointRules: dlg.querySelector('#hall-point-rules'),
    demoToggle: dlg.querySelector('#hall-demo-toggle'),
  };

  let profile = loadProfile();
  let activeWorld = 'global';
  let boardToken = 0;
  let boardRows = [];
  let lastBoard = { source: 'demo', entries: [], total: 0, world: 'global' };
  let demoHidden = loadDemoHidden();
  let savedFlash = false;

  const stats = () => {
    try {
      const s = getStats ? getStats() : {};
      return {
        savedSec: Number(s.savedSec) || 0,
        streak: Number(s.streak) || 0,
        bestStreak: Number(s.bestStreak) || 0,
        points: Number(s.points) || 0,
      };
    } catch (error) {
      return { savedSec: 0, streak: 0, bestStreak: 0, points: 0 };
    }
  };

  const myWorld = () => profile.world || defaultWorld();

  const myEntry = () => {
    const s = stats();
    return buildMyEntry({
      nickname: profile.nickname,
      world: myWorld(),
      savedSec: s.savedSec,
      streak: s.streak,
      points: s.points,
    });
  };

  function fillWorldSelect() {
    els.world.innerHTML = HALL_WORLDS.map(
      (w) => `<option value="${esc(w.id)}">${w.flag} ${esc(tr(w.label))}</option>`
    ).join('');
    els.world.value = myWorld();
  }

  function renderPointRules() {
    if (!els.pointRules) return;
    els.pointRules.innerHTML = pointRulesHTML();
  }

  function renderDemoToggle() {
    if (!els.demoToggle) return;
    els.demoToggle.textContent = tr(demoHidden ? '예시 데이터 보기' : '예시 데이터 숨기기');
    els.demoToggle.setAttribute('aria-pressed', demoHidden ? 'true' : 'false');
  }

  function renderMe() {
    const s = stats();
    const entry = myEntry();
    const world = worldById(entry.world) || worldById('en');
    els.meWorldBadge.innerHTML = `<span>${world.flag}</span> <span>${esc(tr(world.label))}</span>`;
    els.meMinutes.textContent = `${entry.minutes}분`;
    els.meStreak.textContent = `${entry.streak}일`;
    els.mePoints.textContent = `${entry.points}점`;
    if (els.nickname.value !== profile.nickname) els.nickname.value = profile.nickname;
    if (els.world.value !== entry.world) els.world.value = entry.world;

    if (savedFlash) {
      els.hint.textContent = profile.nickname
        ? `저장했어요. 이제 ${tr(world.label)} 명예의 전당에 내 카드가 보여요.`
        : '닉네임과 월드를 정하면 명예의 전당에 내 카드가 표시돼요.';
    } else if (!profile.nickname) {
      els.hint.textContent = s.points > 0
        ? '닉네임과 월드를 정하면 명예의 전당에 내 카드가 표시돼요.'
        : '아직 내 기록이 없어요. 영상을 보거나 집중 타이머를 완주하면 내 카드가 쌓여요.';
    } else {
      els.hint.textContent = '내 카드는 이 기기의 기록으로 만들어지며 서버로 전송되지 않아요.';
    }
  }

  function renderFilters() {
    const worlds = [GLOBAL_WORLD, ...HALL_WORLDS];
    els.filters.innerHTML = worlds
      .map((w) => {
        const active = w.id === activeWorld;
        return `<button type="button" class="chip-btn hall-filter${active ? ' active' : ''}" role="tab" aria-selected="${active}" data-hall-world="${esc(w.id)}"><span>${w.flag}</span> <span>${esc(tr(w.label))}</span>${w.id === myWorld() && profile.nickname ? ' · YOU' : ''}</button>`;
      })
      .join('');
  }

  function renderBoard() {
    const token = ++boardToken;
    const world = activeWorld;
    const entry = myEntry();
    fetchHallBoard({ world, limit: BOARD_FETCH_LIMIT }).then((board) => {
      if (token !== boardToken) return;
      lastBoard = board;
      boardRows = mergeMyEntry(board.entries, entry, world, BOARD_LIMIT);
      renderRows(world, board);
    });
  }

  function renderRows(world, board) {
    const allRows = boardRows;
    const myRow = allRows.find((r) => r.isMe) || null;
    const demoCount = allRows.filter((r) => !r.isMe).length;
    const visible = demoHidden ? allRows.filter((r) => r.isMe) : allRows;

    if (board.source === 'demo') {
      if (demoHidden) {
        els.meta.textContent = tr('예시 데이터 숨김 · 내 카드만 표시');
      } else {
        els.meta.textContent = `데모 데이터 ${demoCount}명${myRow ? ' · 내 카드 포함' : ''}`;
      }
    } else if (demoHidden) {
      els.meta.textContent = tr('예시 데이터 숨김 · 내 카드만 표시');
    } else {
      els.meta.textContent = `${demoCount}명의 기록${myRow ? ' · 내 카드 포함' : ''}`;
    }

    if (!visible.length) {
      els.list.innerHTML = demoHidden
        ? `<li class="hall-empty">${esc(
            tr('예시 데이터를 숨겼어요. 닉네임을 정하면 내 카드가 여기 보여요.')
          )}</li>`
        : `<li class="hall-empty">${esc(tr('아직 이 월드에는 기록이 없어요. 첫 번째 주인이 되어 보세요!'))}</li>`;
      return;
    }

    els.list.innerHTML = visible
      .map((row) => {
        const w = worldById(row.world) || worldById('en');
        const gap = row.pinned && row.gapBefore
          ? '<li class="hall-gap" aria-hidden="true">⋯</li>'
          : '';
        return `${gap}<li class="hall-row${row.isMe ? ' is-me' : ''}${row.rank <= 3 ? ' is-top' : ''}${row.pinned ? ' is-pinned' : ''}">
          <span class="hall-rank" aria-label="${row.rank}">${row.rank}</span>
          <span class="hall-flag" aria-hidden="true">${w.flag}</span>
          <span class="hall-who">
            <strong data-no-i18n>${esc(row.name)}</strong>
            <small><span>${w.flag}</span> <span>${esc(tr(w.label))}</span></small>
          </span>
          <span class="hall-score">
            <strong>${row.points}점</strong>
            <small><span>${row.minutes}분</span> · <span>${row.streak}일</span></small>
          </span>
          ${row.isMe ? '<span class="hall-you">YOU</span>' : ''}
        </li>`;
      })
      .join('');
  }

  function renderAll() {
    fillWorldSelect();
    renderPointRules();
    renderDemoToggle();
    renderMe();
    renderFilters();
    renderBoard();
  }

  els.filters.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-hall-world]');
    if (!chip) return;
    const next = chip.dataset.hallWorld;
    if (!isWorldId(next) || next === activeWorld) return;
    activeWorld = next;
    renderFilters();
    renderBoard();
  });

  if (els.demoToggle) {
    els.demoToggle.addEventListener('click', () => {
      demoHidden = !demoHidden;
      saveDemoHidden(demoHidden);
      renderDemoToggle();
      renderRows(activeWorld, lastBoard);
    });
  }

  els.save.addEventListener('click', () => {
    const nickname = els.nickname.value.trim().slice(0, 18);
    const world = isWorldId(els.world.value) && els.world.value !== 'global' ? els.world.value : myWorld();
    profile = { nickname, world };
    saveProfile(profile);
    savedFlash = true;
    renderAll();
  });

  els.nickname.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      els.save.click();
    }
  });

  document.querySelectorAll('[data-open-hall]').forEach((button) => {
    button.addEventListener('click', () => open());
  });

  dlg.addEventListener('close', () => {
    savedFlash = false;
  });

  function open() {
    savedFlash = false;
    activeWorld = 'global';
    renderAll();
    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
  }

  function refresh() {
    if (dlg.open) renderAll();
  }

  onLanguageChange(() => {
    if (dlg.open) renderAll();
    else {
      // keep selects/renderers fresh for the next open
      fillWorldSelect();
      renderPointRules();
      renderDemoToggle();
    }
  });

  return { open, refresh };
}
