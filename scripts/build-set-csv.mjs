// Builds a checklist CSV for one or more Magic sets, in the collection
// sheet's column layout, from Scryfall. Import it as a new tab in a sheet.
//
//   node scripts/build-set-csv.mjs <out.csv> <set code> [<set code> ...]
//   node scripts/build-set-csv.mjs exports/tmnt.csv tmt tmc pza atmt ttmt ttmc ftmc
//
// Sets are written in the order given; cards within a set by collector number.

import fs from 'node:fs';
import path from 'node:path';

const [out, ...codes] = process.argv.slice(2);
if (!out || codes.length === 0) {
  console.error('usage: node scripts/build-set-csv.mjs <out.csv> <set code> [<set code> ...]');
  process.exit(1);
}

const HEADERS = ['In Collection', 'from Collector Booster', 'Reg', 'Foil', 'Series', 'Card Number',
  'Name', 'Mana Cost', 'Rarity', 'Reg.', 'Foil', 'R', 'F'];
const NOT_AVAILABLE = '🚫';
const API = 'https://api.scryfall.com';
const HEADERS_HTTP = { 'User-Agent': 'mtg-collection-sheet-builder/0.1', Accept: 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: HEADERS_HTTP });
    if (res.status === 429 && attempt < 4) { await sleep(2000 * 2 ** attempt); continue; }
    if (!res.ok) throw new Error(`${res.status} for ${url}: ${await res.text()}`);
    return res.json();
  }
}

const RARITY = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', mythic: 'Mythic Rare', special: 'Special', bonus: 'Special' };

// Tokens are listed under their parent set with rarity "Token" (like the
// existing sheet), which is how the app knows to look them up in t<code>.
function seriesName(set, parent) {
  if (set.set_type === 'token' && parent) return seriesName(parent);
  const code = set.code.toUpperCase();
  if (set.set_type === 'memorabilia' && /Art Series$/.test(set.name)) {
    return `Art Series: ${set.name.replace(/ Art Series$/, '')} (${code})`;
  }
  return `${set.name} (${code})`;
}

function rarityOf(card, set) {
  if (set.set_type === 'token' || /\bToken\b/.test(card.type_line || '')) return 'Token';
  if (/Art Series$/.test(set.name)) return 'Special';
  if (/^Basic Land/.test(card.type_line || '')) return 'Basic Land';
  return RARITY[card.rarity] || card.rarity;
}

// "{3}{U}{U}" -> "3uu", "{R/G}{R/G}" -> "(r/g)(r/g)"
function manaCost(card) {
  const cost = card.mana_cost ?? card.card_faces?.[0]?.mana_cost ?? '';
  return cost
    .replace(/\{([^}]+)\}/g, (_, sym) => (sym.includes('/') ? `(${sym})` : sym))
    .toLowerCase();
}

// Treatment suffixes, like the existing sheet: "(Borderless)", "(Showcase)", ...
function treatment(card) {
  const tags = [];
  const fx = card.frame_effects || [];
  if (card.border_color === 'borderless') tags.push('Borderless');
  if (fx.includes('showcase')) tags.push('Showcase');
  if (fx.includes('extendedart')) tags.push('Extended Art');
  if (card.full_art && card.border_color !== 'borderless' && /^Basic Land/.test(card.type_line || '')) tags.push('Full Art');
  if ((card.promo_types || []).includes('surgefoil')) tags.push('Surge Foil');
  return tags.map((t) => ` (${t})`).join('');
}

function displayName(card, set) {
  let name = card.name;
  if (/Art Series$/.test(set.name)) return `${card.name.split(' // ')[0]} Art Card`; // all borderless
  else if (set.set_type === 'token' && card.card_faces?.length > 1) name = `${card.name} Double-Sided Token`;
  return name + treatment(card);
}

function price(v) {
  return v === null || v === undefined || v === '' ? '' : String(Number(v));
}

const csvCell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

const rows = [];
for (const code of codes) {
  const set = await getJson(`${API}/sets/${code}`);
  await sleep(150);
  let parent = null;
  if (set.set_type === 'token' && set.parent_set_code) {
    parent = await getJson(`${API}/sets/${set.parent_set_code}`);
    await sleep(150);
  }
  let url = `${API}/cards/search?${new URLSearchParams({
    q: `e:${code}`, unique: 'prints', order: 'set', include_extras: 'true', include_variations: 'true',
  })}`;
  const cards = [];
  while (url) {
    const page = await getJson(url);
    cards.push(...page.data);
    url = page.has_more ? page.next_page : null;
    await sleep(600);
  }
  cards.sort((a, b) => a.collector_number.localeCompare(b.collector_number, undefined, { numeric: true }));

  const setRows = cards.map((card) => {
    const finishes = card.finishes || [];
    const hasReg = finishes.includes('nonfoil');
    const hasFoil = finishes.includes('foil') || finishes.includes('etched');
    const p = card.prices || {};
    return {
      number: card.collector_number,
      cells: [
        'FALSE', 'FALSE', 'FALSE', 'FALSE',
        seriesName(set, parent),
        card.collector_number,
        displayName(card, set),
        manaCost(card),
        rarityOf(card, set),
        hasReg ? price(p.usd) : '',
        hasFoil ? price(p.usd_foil ?? p.usd_etched) : '',
        hasReg ? '' : NOT_AVAILABLE,
        hasFoil ? '' : NOT_AVAILABLE,
      ],
    };
  });

  // Same name twice in a set (e.g. alternate arts): add the number, as the existing sheet does.
  const counts = {};
  for (const r of setRows) counts[r.cells[6]] = (counts[r.cells[6]] || 0) + 1;
  for (const r of setRows) {
    if (counts[r.cells[6]] > 1) r.cells[6] = `${r.cells[6]} (${String(r.number).padStart(4, '0')})`;
  }

  console.log(`${code}: ${set.name} — ${setRows.length} cards`);
  rows.push(...setRows.map((r) => r.cells));
}

fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, [HEADERS, ...rows].map((r) => r.map((c) => csvCell(String(c))).join(',')).join('\n') + '\n');
console.log(`wrote ${rows.length} cards to ${out}`);
