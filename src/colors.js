// Card colors, saved once from Scryfall by scripts/build-colors.mjs.
import COLORS from './data/colors.json';
import { scryfallId } from './scryfall.js';

// W U B R G, then C for colorless (no color at all).
export const COLOR_KEYS = ['W', 'U', 'B', 'R', 'G', 'C'];
export const COLOR_NAMES = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless' };

const cache = new WeakMap();

// A card's colors as letters in WUBRG order: "UR", "W", or "" for colorless.
// A card missing from the file counts as colorless.
export function cardColors(card) {
  if (cache.has(card)) return cache.get(card);
  const { set, number } = scryfallId(card);
  const colors = COLORS[`${set}/${String(number).toLowerCase()}`] ?? '';
  cache.set(card, colors);
  return colors;
}

// Shown when it has any checked color; colorless cards when C is checked.
export function matchesColors(card, selected) {
  const colors = cardColors(card);
  if (!colors) return selected.includes('C');
  return [...colors].some((c) => selected.includes(c));
}

// White, blue, black, red, green, then multicolor (by its colors), then colorless.
export function colorRank(card) {
  const colors = cardColors(card);
  if (!colors) return Infinity;
  if (colors.length === 1) return 'WUBRG'.indexOf(colors);
  // Multicolor: two-color pairs first, then by colors in WUBRG order (WU before WB).
  return 100 + colors.length * 100_000 + Number([...colors].map((c) => 'WUBRG'.indexOf(c)).join(''));
}
