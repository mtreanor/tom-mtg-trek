// Saves every card's colors, from Scryfall, to src/data/colors.json so the
// site can filter and sort by color without looking anything up. Card colors
// never change: run this once when a new set is added.
//
//   node scripts/build-colors.mjs <set code> [<set code> ...]
//   node scripts/build-colors.mjs trk trc ttrk ttrc atrk atrc sds
//
// Entries are keyed "<set code>/<collector number>", as the site looks cards
// up (see scryfallId in src/scryfall.js). Values are color letters in WUBRG
// order; "" is colorless. Existing entries for other sets are kept.

import fs from 'node:fs';

const OUT = new URL('../src/data/colors.json', import.meta.url);
const API = 'https://api.scryfall.com';
const HEADERS = { 'User-Agent': 'mtg-collection-colors/0.1', Accept: 'application/json' };
const ORDER = 'WUBRG';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const codes = process.argv.slice(2).map((c) => c.toLowerCase());
if (codes.length === 0) {
  console.error('usage: node scripts/build-colors.mjs <set code> [<set code> ...]');
  process.exit(1);
}

async function getJson(url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: HEADERS });
    // Searches are limited to about 2 a second; on a 429 Scryfall asks for a minute's pause.
    if (res.status === 429 && attempt < 3) { await sleep(61_000); continue; }
    if (!res.ok) throw new Error(`${res.status} for ${url}: ${await res.text()}`);
    return res.json();
  }
}

// A double-faced card has no top-level colors: use both faces'.
function colorsOf(card) {
  const list = card.colors ?? (card.card_faces || []).flatMap((f) => f.colors || []);
  return [...new Set(list)].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).join('');
}

const colors = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
for (const code of codes) {
  for (const key of Object.keys(colors)) if (key.startsWith(`${code}/`)) delete colors[key];
  let url = `${API}/cards/search?${new URLSearchParams({
    q: `e:${code}`, unique: 'prints', order: 'set', include_extras: 'true', include_variations: 'true',
  })}`;
  let count = 0;
  while (url) {
    const page = await getJson(url);
    for (const card of page.data) {
      colors[`${code}/${card.collector_number.toLowerCase()}`] = colorsOf(card);
      count++;
    }
    url = page.has_more ? page.next_page : null;
    await sleep(600);
  }
  await sleep(600);
  console.log(`${code}: ${count} cards`);
}

const sorted = Object.fromEntries(Object.entries(colors).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
fs.mkdirSync(new URL('.', OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(sorted, null, 0).replace(/,"/g, ',\n"')}\n`);
console.log(`Wrote ${Object.keys(sorted).length} entries to src/data/colors.json`);
