// Card lookups against the Scryfall API (https://scryfall.com/docs/api).
// Scryfall allows about 10 requests/second, and fewer for name searches, so
// calls are spaced out and results are cached for the browser session.

const API = 'https://api.scryfall.com';
const CACHE_PREFIX = 'scryfall:';
const memory = new Map();
let nextSlot = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function throttledFetch(url, attempt = 0) {
  const gap = url.includes('/cards/named') || url.includes('/cards/search') ? 600 : 150;
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + gap;
  if (wait) await sleep(wait);
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch (err) {
    // Rate-limit (429) responses can surface as network errors; back off and retry.
    if (attempt < 3) {
      await sleep(1000 * 2 ** attempt);
      return throttledFetch(url, attempt + 1);
    }
    throw err;
  }
  if (res.status === 429 && attempt < 3) {
    await sleep(1000 * 2 ** attempt);
    return throttledFetch(url, attempt + 1);
  }
  return res;
}

// Commander Art Series cards have "no number" in the sheet; Scryfall numbers them.
const ATRC_NUMBERS = {
  'Kirk, Man of Action': '1',
  'Spock, Voice of Reason': '2',
  'Uhura, Xenolinguist': '3',
  'Chekov and McCoy': '4',
  'Scotty, Chief Engineer': '5',
  'Sulu, Heroic Helmsman': '6',
  'Worf, Still Not Merry': '7',
  'Q, Your Illustrious Host': '8',
  'La Forge, Thoughtful as Ever': '9',
  'Data, Professor of Humanities': '10',
  'Jean-Luc, Mon Capitaine': '11',
  'Troi, Winging It': '12',
};

// "Star Trek (TRK)" -> "TRK"
function seriesCode(series) {
  const m = /\(([A-Za-z0-9]+)\)\s*$/.exec(series || '');
  return m ? m[1].toUpperCase() : '';
}

// Work out the Scryfall set code and collector number for a sheet row.
export function scryfallId(card) {
  const code = seriesCode(card.series);
  const raw = String(card.number || '').trim();
  const firstInt = (s) => {
    const m = /\d+/.exec(s);
    return m ? String(parseInt(m[0], 10)) : '';
  };
  // Star Trek's art series is split across two Scryfall sets.
  if (code === 'ASTRK') {
    // Numbered art cards are the main set's (atrk); the unnumbered ones in the
    // sheet are from the Commander art series (atrc).
    if (/\d/.test(raw)) return { set: 'atrk', number: firstInt(raw) };
    return { set: 'atrc', number: ATRC_NUMBERS[cleanName(card.name)] || '' };
  }

  // Any other set: the code in parentheses is the Scryfall set code, and a
  // set's tokens live in "t" + code (e.g. FDN -> fdn, tokens -> tfdn).
  const set = code.toLowerCase();
  if (card.rarity === 'Token' || raw.includes('//')) return { set: `t${set}`, number: firstInt(raw) };
  return { set, number: normalizeNumber(raw) };
}

// "01 /54" -> "1", "M0001" -> "1", "007" -> "7", "1701D" -> "1701D", "12a" -> "12a"
function normalizeNumber(raw) {
  if (raw.includes('/') || /^[A-Za-z]+\d+$/.test(raw)) {
    const m = /\d+/.exec(raw);
    return m ? String(parseInt(m[0], 10)) : '';
  }
  return raw.replace(/^0+(?=\d)/, '');
}

// "Officer (0008) // Treasure Double-Sided Token" -> "Officer"
export function cleanName(name) {
  return String(name || '')
    .split(' // ')[0]
    .replace(/\b(Art Card|Double-Sided Token)\b.*$/i, '')
    .replace(/\([^)]*\)?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function getJson(url) {
  const res = await throttledFetch(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Scryfall returned HTTP ${res.status}`);
  return res.json();
}

export async function fetchCard(card) {
  const { set, number } = scryfallId(card);
  const key = `${CACHE_PREFIX}${set}/${number}/${card.name}`;
  if (memory.has(key)) return memory.get(key);
  const stored = sessionStorage.getItem(key);
  if (stored) {
    const parsed = JSON.parse(stored);
    memory.set(key, parsed);
    return parsed;
  }

  let data = null;
  if (set && number) {
    data = await getJson(`${API}/cards/${encodeURIComponent(set)}/${encodeURIComponent(number)}`);
  }
  const name = cleanName(card.name);
  if (!data && name) {
    const q = new URLSearchParams({ fuzzy: name });
    if (set) q.set('set', set);
    data = await getJson(`${API}/cards/named?${q}`);
    if (!data) data = await getJson(`${API}/cards/named?${new URLSearchParams({ fuzzy: name })}`);
  }
  if (!data) throw new Error('Card not found on Scryfall');

  memory.set(key, data);
  try { sessionStorage.setItem(key, JSON.stringify(data)); } catch { /* storage full */ }
  return data;
}

// Image URLs for each face of a card.
export function cardImages(data, size = 'normal') {
  if (!data) return [];
  if (data.image_uris) return [data.image_uris[size] || data.image_uris.normal];
  return (data.card_faces || [])
    .map((f) => f.image_uris && (f.image_uris[size] || f.image_uris.normal))
    .filter(Boolean);
}

// Faces with text (single-faced cards return one face built from the card).
export function cardFaces(data) {
  if (!data) return [];
  if (data.card_faces?.length) {
    const seen = new Set();
    return data.card_faces.filter((f) => {
      // Art Series cards repeat the same face on both sides.
      const key = `${f.name}|${f.type_line}|${f.oracle_text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map((f) => ({
      name: f.name,
      mana_cost: f.mana_cost ?? '',
      type_line: f.type_line ?? '',
      oracle_text: f.oracle_text ?? '',
      flavor_text: f.flavor_text ?? '',
      power: f.power,
      toughness: f.toughness,
      loyalty: f.loyalty,
    }));
  }
  return [data];
}
