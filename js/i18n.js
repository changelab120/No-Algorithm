// No Algorithm — i18n engine
// 9 languages (all LTR): ko, en, zh, hi, es, fr, pt, ja, id
//
// Korean (ko) is the source language: every piece of UI text is written in Korean
// in the markup and in the app code, and this module swaps it in place for the
// active language. Two layers work together:
//
//   1. DOM layer — text nodes and the placeholder / aria-label / title attributes
//      are translated as they appear (initial DOM, innerHTML renders, toasts,
//      dialogs…). A MutationObserver keeps dynamic renders translated in real time,
//      and the original Korean of every node is remembered so switching languages
//      is instant and lossless.
//   2. Direct helpers — t(key, vars) / tr(text) for strings that never reach the
//      DOM as Korean text: canvas drawing (certificate PNG), markdown export,
//      document.title, notifications, share sheets.
//
// Dictionaries live in js/locales/<lang>.js and are keyed by the Korean source
// string. A key may contain {0}, {1}… placeholders. In the DOM layer those keys
// also act as patterns, so a rendered "35분" matches the key "{0}분".

import en from './locales/en.js';
import zh from './locales/zh.js';
import hi from './locales/hi.js';
import es from './locales/es.js';
import fr from './locales/fr.js';
import pt from './locales/pt.js';
import ja from './locales/ja.js';
import id from './locales/id.js';

export const LOCALES = [
  { code: 'ko', short: 'KO', label: '한국어', htmlLang: 'ko', flag: '🇰🇷' },
  { code: 'en', short: 'EN', label: 'English', htmlLang: 'en', flag: '🇬🇧' },
  { code: 'zh', short: 'ZH', label: '简体中文', htmlLang: 'zh-CN', flag: '🇨🇳' },
  { code: 'hi', short: 'HI', label: 'हिन्दी', htmlLang: 'hi', flag: '🇮🇳' },
  { code: 'es', short: 'ES', label: 'Español', htmlLang: 'es', flag: '🇪🇸' },
  { code: 'fr', short: 'FR', label: 'Français', htmlLang: 'fr', flag: '🇫🇷' },
  { code: 'pt', short: 'PT', label: 'Português (Brasil)', htmlLang: 'pt', flag: '🇧🇷' },
  { code: 'ja', short: 'JA', label: '日本語', htmlLang: 'ja', flag: '🇯🇵' },
  { code: 'id', short: 'ID', label: 'Bahasa Indonesia', htmlLang: 'id', flag: '🇮🇩' },
];

export const LANG_STORAGE_KEY = 'no-distraction:lang';

const MESSAGES = { en, zh, hi, es, fr, pt, ja, id };

const HANGUL = /[\uac00-\ud7a3\u3130-\u318f]/;

// Text inside these containers is user / YouTube content and must never be
// rewritten by the translator.
const SKIP_SELECTOR = [
  '[data-no-i18n]',
  'script',
  'style',
  'noscript',
  'textarea',
  'code',
  'pre',
  '[contenteditable="true"]',
  '.note-text',
  '.ar-note-text',
  '.lib-title',
  '.lib-author',
  '.recent-title',
  '.feed-video-title',
  '.result-title',
  '.result-author',
  '#video-title',
  '#video-author',
  '#video-sheet-name',
  '.ar-video-title',
  '.sheet-subtitle',
  '.ar-session-title',
].join(',');

const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];

let currentLang = 'en';
let observer = null;
let patternCache = new Map();
const listeners = new Set();

// node -> { orig, shown }
const textRecords = new WeakMap();
// element -> { attr: { orig, shown } }
const attrRecords = new WeakMap();

// ---------------------------------------------------------------------------
// Language detection
// ---------------------------------------------------------------------------
export function matchNavigatorLanguage(tag) {
  const t = String(tag || '').toLowerCase().trim();
  if (t.startsWith('ko')) return 'ko';
  if (t.startsWith('zh')) return 'zh';
  if (t.startsWith('hi')) return 'hi';
  if (t.startsWith('es')) return 'es';
  if (t.startsWith('fr')) return 'fr';
  if (t.startsWith('pt')) return 'pt';
  if (t.startsWith('ja')) return 'ja';
  if (t.startsWith('id')) return 'id';
  return 'en';
}

export function detectLanguage() {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved && LOCALES.some((l) => l.code === saved)) return saved;
  } catch (error) {
    /* storage can be blocked */
  }
  const nav =
    (Array.isArray(navigator.languages) && navigator.languages[0]) || navigator.language || 'en';
  return matchNavigatorLanguage(nav);
}

export function getLanguage() {
  return currentLang;
}

export function localeInfo(code = currentLang) {
  return LOCALES.find((l) => l.code === code) || LOCALES[1];
}

export function t(key, vars) {
  const src = String(key ?? '');
  let out = src;
  if (currentLang !== 'ko') {
    const dict = MESSAGES[currentLang];
    const hit = dict && Object.prototype.hasOwnProperty.call(dict, src) ? dict[src] : null;
    out = typeof hit === 'string' ? hit : src;
  }
  return interpolate(out, vars);
}

/** Interpolates {0}, {1}… (array) or {name} (object) placeholders. */
export function interpolate(template, vars) {
  if (vars == null) return template;
  if (Array.isArray(vars)) {
    return template.replace(/\{(\d+)\}/g, (m, n) => (vars[Number(n)] != null ? String(vars[Number(n)]) : m));
  }
  if (typeof vars === 'object') {
    return template.replace(/\{(\w+)\}/g, (m, name) => (vars[name] != null ? String(vars[name]) : m));
  }
  return template.replace(/\{0\}/g, String(vars));
}

// ---------------------------------------------------------------------------
// Pattern matching for keys with placeholders (e.g. "{0}분" → "35분")
// ---------------------------------------------------------------------------
function compilePatterns(lang) {
  if (patternCache.has(lang)) return patternCache.get(lang);
  const dict = MESSAGES[lang] || {};
  const list = [];
  for (const key of Object.keys(dict)) {
    if (!key.includes('{')) continue;
    const tokens = [];
    let ok = true;
    const source = key
      .replace(/[.*+?^$()|[\]\\]/g, '\\$&')
      .replace(/\{(\d+)\}/g, (m, n) => {
        tokens.push(n);
        return '(.+?)';
      });
    if (!ok || !tokens.length) continue;
    try {
      list.push({ re: new RegExp(`^${source}$`, 's'), tokens, value: dict[key], key });
    } catch (error) {
      /* skip malformed pattern */
    }
  }
  // Most specific (longest literal text) first.
  list.sort((a, b) => b.key.replace(/\{\d+\}/g, '').length - a.key.replace(/\{\d+\}/g, '').length);
  patternCache.set(lang, list);
  return list;
}

function matchPattern(lang, text) {
  const patterns = compilePatterns(lang);
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (m) {
      const fills = {};
      p.tokens.forEach((tok, i) => {
        fills[tok] = m[i + 1];
      });
      return p.value.replace(/\{(\d+)\}/g, (mm, n) => (fills[n] != null ? fills[n] : mm));
    }
  }
  return null;
}

function lookup(lang, core) {
  if (lang === 'ko') return core;
  const dict = MESSAGES[lang];
  if (dict && Object.prototype.hasOwnProperty.call(dict, core)) return dict[core];
  const pat = matchPattern(lang, core);
  if (pat != null) return pat;
  // v1.6.0 — a string that has no translation in this language yet falls back
  // to English (instead of Korean), so new UI never appears untranslated.
  if (lang !== 'en') {
    const enDict = MESSAGES.en;
    if (enDict && Object.prototype.hasOwnProperty.call(enDict, core)) return enDict[core];
    const enPat = matchPattern('en', core);
    if (enPat != null) return enPat;
  }
  return null;
}

/**
 * Translates a piece of already-rendered Korean text (not a DOM node).
 * Returns the original string when no translation exists (or in Korean).
 */
export function tr(raw, vars) {
  const text = String(raw ?? '');
  if (currentLang === 'ko' || !HANGUL.test(text)) return interpolate(text, vars);
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  const lead = m[1];
  const core = m[2];
  const trail = m[3];
  const hit = lookup(currentLang, core);
  if (hit == null) return interpolate(text, vars);
  return lead + interpolate(hit, vars) + trail;
}

// ---------------------------------------------------------------------------
// DOM translation
// ---------------------------------------------------------------------------
// Elements whose *text* is user content (never rewritten).
const SKIP_TEXT_SELECTOR = [
  'script',
  'style',
  'noscript',
  'textarea',
  'code',
  'pre',
  '[contenteditable="true"]',
].join(',');

function isSkipped(node) {
  const parent = node.nodeType === 1 ? node : node.parentElement;
  if (!parent || typeof parent.closest !== 'function') return false;
  try {
    return Boolean(parent.closest(SKIP_SELECTOR));
  } catch (error) {
    return false;
  }
}

// Attributes such as a textarea's placeholder are UI text, so only the
// content containers are excluded there.
function isSkippedAttr(el) {
  if (!el || typeof el.closest !== 'function') return false;
  try {
    if (el.closest('[data-no-i18n]')) return true;
    if (el.closest(SKIP_TEXT_SELECTOR) && el.tagName !== 'TEXTAREA') return true;
    return false;
  } catch (error) {
    return false;
  }
}

function processTextNode(node) {
  if (!node || node.nodeType !== 3) return;
  const current = node.nodeValue;
  if (current == null) return;
  let rec = textRecords.get(node);
  if (!rec) {
    if (!HANGUL.test(current)) return;
    if (isSkipped(node)) return;
    rec = { orig: current, shown: current };
    textRecords.set(node, rec);
    if (currentLang === 'ko') return;
  } else if (current !== rec.shown) {
    // The app wrote new text into this node.
    rec.orig = current;
    rec.shown = current;
    if (!HANGUL.test(current)) return;
  }
  const next = currentLang === 'ko' ? rec.orig : tr(rec.orig);
  rec.shown = next;
  if (next !== node.nodeValue) node.nodeValue = next;
}

function processAttr(el, name) {
  if (!el || el.nodeType !== 1) return;
  const current = el.getAttribute(name);
  if (current == null) return;
  let recs = attrRecords.get(el);
  if (!recs) {
    if (!HANGUL.test(current)) return;
    if (isSkippedAttr(el)) return;
    recs = {};
    attrRecords.set(el, recs);
  }
  let rec = recs[name];
  if (!rec) {
    if (!HANGUL.test(current)) return;
    rec = { orig: current, shown: current };
    recs[name] = rec;
    if (currentLang === 'ko') return;
  } else if (current !== rec.shown) {
    rec.orig = current;
    rec.shown = current;
    if (!HANGUL.test(current)) return;
  }
  const next = currentLang === 'ko' ? rec.orig : tr(rec.orig);
  rec.shown = next;
  if (next !== current) el.setAttribute(name, next);
}

function processElementAttrs(el) {
  for (const name of ATTRS) {
    if (el.hasAttribute && el.hasAttribute(name)) processAttr(el, name);
  }
}

function processTree(root) {
  if (!root) return;
  if (root.nodeType === 3) {
    processTextNode(root);
    return;
  }
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (node.tagName === 'SCRIPT' || node.tagName === 'STYLE' || node.tagName === 'NOSCRIPT') {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    }
  );
  let node = walker.currentNode;
  while (node) {
    if (node.nodeType === 3) processTextNode(node);
    else if (node.nodeType === 1) processElementAttrs(node);
    node = walker.nextNode();
  }
}

function handleMutations(mutations) {
  for (const mutation of mutations) {
    if (mutation.type === 'childList') {
      for (const added of mutation.addedNodes) {
        if (added.nodeType === 3) processTextNode(added);
        else if (added.nodeType === 1) processTree(added);
      }
    } else if (mutation.type === 'characterData') {
      processTextNode(mutation.target);
    } else if (mutation.type === 'attributes') {
      processAttr(mutation.target, mutation.attributeName);
    }
  }
}

function retranslateAll() {
  processTree(document.documentElement);
}

export function onLanguageChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function syncSelects() {
  document.querySelectorAll('select[data-lang-select]').forEach((select) => {
    if (select.value !== currentLang) select.value = currentLang;
  });
}

export function setLanguage(code) {
  const next = LOCALES.some((l) => l.code === code) ? code : 'en';
  const changed = next !== currentLang;
  currentLang = next;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, currentLang);
  } catch (error) {
    /* ignore blocked storage */
  }
  document.documentElement.lang = localeInfo().htmlLang;
  document.documentElement.dataset.lang = currentLang;
  retranslateAll();
  syncSelects();
  for (const cb of listeners) {
    try {
      cb(currentLang);
    } catch (error) {
      console.error('[i18n] listener failed', error);
    }
  }
  if (changed) {
    try {
      window.dispatchEvent(new CustomEvent('nd:languagechange', { detail: { lang: currentLang } }));
    } catch (error) {
      /* ignore */
    }
  }
}

function fillLangSelects() {
  document.querySelectorAll('select[data-lang-select]').forEach((select) => {
    const mode = select.dataset.langSelect || 'full';
    select.innerHTML = LOCALES.map((l) => {
      const text = mode === 'short' ? `${l.short}` : `${l.flag} ${l.label} (${l.short})`;
      return `<option value="${l.code}">${text}</option>`;
    }).join('');
    select.value = currentLang;
  });
}

let initialized = false;

export function initI18n() {
  if (initialized) return currentLang;
  initialized = true;
  currentLang = detectLanguage();
  document.documentElement.lang = localeInfo().htmlLang;
  document.documentElement.dataset.lang = currentLang;
  fillLangSelects();

  document.addEventListener('change', (event) => {
    const target = event.target;
    if (target && target.matches && target.matches('select[data-lang-select]')) {
      setLanguage(target.value);
    }
  });

  retranslateAll();
  syncSelects();

  observer = new MutationObserver(handleMutations);
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  });
  return currentLang;
}
