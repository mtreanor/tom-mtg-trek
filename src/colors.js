// Card colors, saved once from Scryfall by scripts/build-colors.mjs.
import COLORS from './data/colors.json';
import COSTS from './data/costs.json';
import TYPES from './data/types.json';
import { scryfallId } from './scryfall.js';

// W U B R G, C for colorless cards, L for lands (which are colorless too).
export const COLOR_KEYS = ['W', 'U', 'B', 'R', 'G', 'C', 'L'];
export const COLOR_NAMES = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless', L: 'Land' };
const MANA_NAMES = { ...COLOR_NAMES, C: 'colorless' };

const cache = new WeakMap();

// { cost: "{2}{R/G}{R/G}", value: 4 }, or null for a card without a mana cost
// (lands, tokens, art cards) or missing from src/data/costs.json.
export function cardCost(card) {
  const { set, number } = scryfallId(card);
  const entry = COSTS[`${set}/${String(number).toLowerCase()}`];
  return entry ? { cost: entry[0], value: entry[1] } : null;
}

// A card's main type, for the Type column: Creature wins over Artifact or
// Enchantment, and so on down this list. Art series cards are "Card".
const MAIN_TYPES = ['Creature', 'Planeswalker', 'Battle', 'Land', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Boss', 'Event'];

// { main: "Creature", line: "Legendary Creature — Human Soldier", rank } or
// null for a card missing from src/data/types.json.
export function cardType(card) {
  const { set, number } = scryfallId(card);
  const line = TYPES[`${set}/${String(number).toLowerCase()}`];
  if (!line) return null;
  const words = line.split(' — ')[0].split(' ');
  const rank = MAIN_TYPES.findIndex((t) => words.includes(t));
  const main = rank >= 0 ? MAIN_TYPES[rank] : words.includes('Card') ? 'Art card' : words.includes('Token') ? 'Token' : words.at(-1);
  return { main, line, rank: rank >= 0 ? rank : MAIN_TYPES.length };
}

// Cheapest first; cards without a cost after the rest, lands last.
export function costRank(card) {
  const c = cardCost(card);
  if (c) return c.value;
  return cardInfo(card).land ? 2000 : 1000;
}

// { colors: "UR" | "" (colorless), land, mana: what a land makes, e.g. "RW" }
// A card missing from the file counts as colorless.
export function cardInfo(card) {
  if (cache.has(card)) return cache.get(card);
  const { set, number } = scryfallId(card);
  const value = COLORS[`${set}/${String(number).toLowerCase()}`] ?? '';
  const info = value.startsWith('L')
    ? { colors: '', land: true, mana: value.slice(1) }
    : { colors: value, land: false, mana: '' };
  cache.set(card, info);
  return info;
}

// Lands show when Land is checked or they make a checked color's mana; other
// cards when they have any checked color, or (colorless ones) when C is.
export function matchesColors(card, selected) {
  const { colors, land, mana } = cardInfo(card);
  if (land) return selected.includes('L') || [...mana].some((c) => c !== 'C' && selected.includes(c));
  if (!colors) return selected.includes('C');
  return [...colors].some((c) => selected.includes(c));
}

// White, blue, black, red, green, multicolor (pairs first, in WUBRG order),
// colorless, then lands (ordered the same way by the mana they make).
export function colorRank(card) {
  const { colors, land, mana } = cardInfo(card);
  const rank = (letters) => {
    const wubrg = letters.replace('C', '');
    if (!wubrg) return 10_000_000 + (letters ? 0 : 1);
    if (wubrg.length === 1) return 'WUBRG'.indexOf(wubrg);
    return 100 + wubrg.length * 100_000 + Number([...wubrg].map((c) => 'WUBRG'.indexOf(c)).join(''));
  };
  return (land ? 100_000_000 : 0) + rank(land ? mana : colors);
}

// Text for a tooltip: "Red, White" or "Land: makes red and white mana".
export function colorLabel(card) {
  const { colors, land, mana } = cardInfo(card);
  if (!land) return colors ? [...colors].map((c) => COLOR_NAMES[c]).join(', ') : COLOR_NAMES.C;
  if (!mana) return 'Land: makes no mana';
  const names = [...mana].map((c) => MANA_NAMES[c].toLowerCase());
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `Land: makes ${list} mana`;
}
