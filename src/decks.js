// Decks. Each tab's "Decks" column holds the decks a card is in, with copy
// counts in curly braces: "Borg {2}, Klingon" (no braces means 1). A tab that still has the older
// "Starred" checkbox column has one deck, Starred, with copy counts kept in
// this browser.
import { FORMATS } from './analysis.js';

export const LEGACY_DECK = 'Starred';

// "Borg {2}"; the older "Borg ×2" still reads.
const COUNT = /^(.+?)\s*\{\s*(\d+)\s*\}$|^(.+?)\s*×\s*(\d+)$/;

// "Borg {2}, Klingon" -> [{ name: 'Borg', copies: 2 }, { name: 'Klingon', copies: 1 }]
// A checkbox's TRUE, left over from the Starred column, means Starred.
export function parseDecks(raw) {
  const text = String(raw ?? '').trim();
  if (!text || /^false$/i.test(text)) return [];
  if (/^true$/i.test(text)) return [{ name: LEGACY_DECK, copies: 1 }];
  const decks = [];
  for (const part of text.split(',')) {
    const t = part.trim();
    if (!t) continue;
    const m = COUNT.exec(t);
    const name = (m ? m[1] || m[3] : t).trim();
    const copies = m ? Number(m[2] || m[4]) : 1;
    const same = decks.find((d) => sameName(d.name, name));
    if (same) same.copies = Math.max(same.copies, copies);
    else decks.push({ name, copies });
  }
  return decks;
}

export function formatDecks(decks) {
  return decks.map((d) => (d.copies === 1 ? d.name : `${d.name} {${d.copies}}`)).join(', ');
}

export const sameName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

export function inDeck(card, deck) {
  return Boolean(deck && card.decks?.some((d) => sameName(d.name, deck)));
}

export function copiesIn(card, deck) {
  return card.decks?.find((d) => sameName(d.name, deck))?.copies ?? 0;
}

// A card's decks with one deck added, removed, or given a new copy count.
export function withDeck(decks, deck, copies) {
  const rest = decks.filter((d) => !sameName(d.name, deck));
  if (copies === null) return rest;
  const at = decks.findIndex((d) => sameName(d.name, deck));
  const entry = { name: at >= 0 ? decks[at].name : deck, copies };
  return at >= 0 ? [...decks.slice(0, at), entry, ...decks.slice(at + 1)] : [...decks, entry];
}

// A name that reads back the same from the sheet: no commas, braces or ×, no leading
// "=" (a formula), and at least one letter (so it isn't taken for a number or date).
export function cleanDeckName(raw) {
  const name = String(raw ?? '').replace(/[,×{}]/g, ' ').replace(/^[=+\-@\s]+/, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!/\p{L}/u.test(name) || /^(true|false)$/i.test(name) || COUNT.test(name)) return '';
  return name;
}

// Per person, in this browser: the active deck, each deck's format and size,
// decks made but not used yet, and copy counts for tabs with a Starred column.
const prefsKey = (slug) => `mtg-deck:${slug}`;

export function loadDeckPrefs(slug) {
  let d = {};
  try { d = JSON.parse(localStorage.getItem(prefsKey(slug))) || {}; } catch { /* use defaults */ }
  // Before decks: { format, size, copies } for the starred cards.
  if (!d.decks && (d.format || d.copies)) {
    d = { active: LEGACY_DECK, decks: { [LEGACY_DECK]: { format: d.format, size: d.size } }, legacyCopies: d.copies };
  }
  const decks = {};
  for (const [name, s] of Object.entries(d.decks && typeof d.decks === 'object' ? d.decks : {})) {
    const format = Object.hasOwn(FORMATS, s?.format) ? s.format : 'commander';
    const size = Number.isInteger(s?.size) && s.size > 0 ? s.size : FORMATS[format].size;
    decks[name] = { format, size };
  }
  return {
    active: typeof d.active === 'string' ? d.active : '',
    decks,
    empty: Array.isArray(d.empty) ? d.empty.filter((n) => typeof n === 'string') : [],
    legacyCopies: d.legacyCopies && typeof d.legacyCopies === 'object' ? d.legacyCopies : {},
  };
}

export function saveDeckPrefs(slug, prefs) {
  try { localStorage.setItem(prefsKey(slug), JSON.stringify(prefs)); } catch { /* private mode */ }
}

export function deckSettings(prefs, deck) {
  return prefs.decks[deck] || { format: 'commander', size: FORMATS.commander.size };
}
