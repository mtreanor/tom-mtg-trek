// Deck numbers for the star analysis window: curve, types, colors, roles and
// land count, for a list of cards with a number of copies each. The targets
// follow common deck-building guides; they're starting points, not rules.
import ROLE_DATA from './data/roles.json';
import { cardCost, cardInfo, cardType } from './colors.js';
import { scryfallId } from './scryfall.js';

// Letter in src/data/roles.json (see scripts/build-roles.mjs): label.
export const ROLES = { R: 'Ramp', D: 'Card draw', X: 'Removal', W: 'Board wipes', C: 'Counterspells' };
const SHORT_ROLES = { R: 'Ramp', D: 'Draw', X: 'Removal', W: 'Wipe', C: 'Counter' };

// Targets at each format's own size; other sizes scale them.
export const FORMATS = {
  commander: { label: 'Commander', size: 100, targets: { R: 10, D: 10, X: 8, W: 3 }, singleton: true },
  constructed: { label: '60-card', size: 60, targets: { D: 4, X: 6 } },
  limited: { label: 'Limited', size: 40, targets: { D: 2, X: 3 } },
};

export const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G'];
export const CURVE = ['0', '1', '2', '3', '4', '5', '6', '7+'];

// "Spock, Science Officer (Borderless)" -> "Spock, Science Officer"
export const deckName = (name) => String(name).replace(/(\s*\([^)]*\))+$/, '').trim();

export function cardRoles(card) {
  const { set, number } = scryfallId(card);
  const [roles = '', mana = ''] = ROLE_DATA[`${set}/${String(number).toLowerCase()}`] || [];
  return { roles, mana };
}

export const roleLabels = (roles) => [...roles].map((r) => SHORT_ROLES[r]).filter(Boolean);

// Cards that go in a deck: not art cards or tokens.
export function playable(card) {
  const t = cardType(card);
  return Boolean(t) && t.main !== 'Art card' && t.main !== 'Token' && !/\bToken\b/.test(t.line);
}

// Colored symbols in a cost: "{1}{W}{W/U}" -> { W: 2, U: 1 }. Hybrid counts
// for both colors; {2/W} and {W/P} count for theirs.
export function pips(cost) {
  const out = {};
  for (const [, sym] of String(cost || '').matchAll(/\{([^}]+)\}/g)) {
    for (const c of new Set(sym.toUpperCase().split('/'))) if (COLOR_ORDER.includes(c)) out[c] = (out[c] || 0) + 1;
  }
  return out;
}

// Mana sources a color needs, by the most symbols of it in one card's cost:
// about 14, 18 or 21 in a 60-card deck (Frank Karsten's figures, rounded),
// scaled to the deck's size.
function neededSources(maxPips, size) {
  const base = maxPips >= 3 ? 21 : maxPips === 2 ? 18 : 14;
  return Math.round((base * Math.min(size, 99)) / 60);
}

// entries: [{ name, card (one printing), copies, owned }]
export function analyze(entries, { format, size }) {
  const f = FORMATS[format] || FORMATS.commander;
  const scale = size / f.size;
  const total = entries.reduce((n, e) => n + e.copies, 0);
  const curve = CURVE.map(() => ({ creature: 0, other: 0 }));
  const types = {};
  const roles = Object.fromEntries(Object.keys(ROLES).map((r) => [r, 0]));
  const pipTotals = {};
  const maxPips = {};
  const sources = {};
  let lands = 0;
  let mvSum = 0;
  let spells = 0;
  let ownedCards = 0;
  const singletonBreaks = [];

  for (const e of entries) {
    const { card, copies } = e;
    if (!copies) continue;
    const info = cardInfo(card);
    const type = cardType(card);
    const cost = cardCost(card);
    const { roles: r, mana } = cardRoles(card);
    types[type.main] = (types[type.main] || 0) + copies;
    for (const letter of r) if (letter in roles) roles[letter] += copies;
    if (e.owned) ownedCards += 1;
    if (f.singleton && copies > 1 && !/\bBasic\b/.test(type.line)) singletonBreaks.push(e.name);
    if (info.land) {
      lands += copies;
      for (const c of info.mana) sources[c] = (sources[c] || 0) + copies;
      continue;
    }
    for (const c of mana) sources[c] = (sources[c] || 0) + copies;
    const mv = cost?.value ?? 0;
    spells += copies;
    mvSum += mv * copies;
    curve[Math.min(Math.floor(mv), 7)][type.main === 'Creature' ? 'creature' : 'other'] += copies;
    for (const [c, n] of Object.entries(pips(cost?.cost))) {
      pipTotals[c] = (pipTotals[c] || 0) + n * copies;
      maxPips[c] = Math.max(maxPips[c] || 0, n);
    }
  }

  const avg = spells ? mvSum / spells : 0;
  // Commander: about 37 for an average deck, a little more when it's costly,
  // a little less with lots of ramp. Others: Frank Karsten's 60-card formula,
  // 19.59 + 1.90 × average mana value, scaled to the deck's size.
  const suggestedLands = f.singleton
    ? Math.max(33, Math.min(40, Math.round((31 + 2 * avg - Math.max(0, roles.R - 10) / 3) * scale)))
    : Math.round(((19.59 + 1.9 * avg) * size) / 60);

  const colors = COLOR_ORDER.filter((c) => pipTotals[c]).map((c) => ({
    color: c,
    pips: pipTotals[c],
    sources: sources[c] || 0,
    needed: neededSources(maxPips[c], size),
  }));

  const targets = Object.fromEntries(Object.entries(f.targets).map(([r, n]) => [r, Math.max(1, Math.round(n * scale))]));

  return {
    total, size, lands, spells, avg, suggestedLands, curve, types, roles, targets, colors,
    ownedCards, uniqueCards: entries.filter((e) => e.copies).length, singletonBreaks,
    format: f,
  };
}
