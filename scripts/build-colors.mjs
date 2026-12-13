// Saves every card's colors, mana cost and type line, from Scryfall, to
// src/data/colors.json, src/data/costs.json and src/data/types.json, so the
// site can show, filter and sort by them without looking anything up. They never change: run this
// once when a new set is added.
//
//   node scripts/build-colors.mjs <set code> [<set code> ...]
//   node scripts/build-colors.mjs trk trc ttrk ttrc atrk atrc sds
//
// Entries are keyed "<set code>/<collector number>", as the site looks cards
// up (see scryfallId in src/scryfall.js). Values are color letters in WUBRG
// order ("" is colorless). Lands are colorless; their value is "L" plus the
// mana they can make, in WUBRGC order: "LR" for a Mountain, "L" for a land that
// makes none. Costs are [mana cost, mana value]: ["{2}{R/G}{R/G}", 4]; cards
// without a cost (lands, tokens, art cards) are left out. Types are the front
// face's type line: "Legendary Creature — Human Soldier". Existing entries for
// other sets are kept.

import fs from 'node:fs';

const OUT = new URL('../src/data/colors.json', import.meta.url);
const COSTS_OUT = new URL('../src/data/costs.json', import.meta.url);
const TYPES_OUT = new URL('../src/data/types.json', import.meta.url);
const API = 'https://api.scryfall.com';
const HEADERS = { 'User-Agent': 'mtg-collection-colors/0.1', Accept: 'application/json' };
const ORDER = 'WUBRG';
const MANA_ORDER = 'WUBRGC';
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

const inOrder = (list, order) =>
  [...new Set(list)].filter((c) => order.includes(c)).sort((a, b) => order.indexOf(a) - order.indexOf(b)).join('');

// A land (judged by its front face) records the mana it makes; any other card
// its colors. A double-faced card has no top-level colors: use both faces'.
function colorsOf(card) {
  const front = (card.card_faces?.[0]?.type_line ?? card.type_line ?? '').split(' // ')[0];
  if (/\bLand\b/.test(front)) return `L${inOrder(card.produced_mana || [], MANA_ORDER)}`;
  return inOrder(card.colors ?? (card.card_faces || []).flatMap((f) => f.colors || []), ORDER);
}

// The front face's cost for a double-faced card; both halves for a split card.
const costOf = (card) => card.mana_cost || card.card_faces?.[0]?.mana_cost || '';

const colors = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
const costs = fs.existsSync(COSTS_OUT) ? JSON.parse(fs.readFileSync(COSTS_OUT, 'utf8')) : {};
const types = fs.existsSync(TYPES_OUT) ? JSON.parse(fs.readFileSync(TYPES_OUT, 'utf8')) : {};
const typeOf = (card) => card.card_faces?.[0]?.type_line || (card.type_line || '').split(' // ')[0];
for (const code of codes) {
  for (const key of Object.keys(colors)) if (key.startsWith(`${code}/`)) delete colors[key];
  for (const key of Object.keys(costs)) if (key.startsWith(`${code}/`)) delete costs[key];
  for (const key of Object.keys(types)) if (key.startsWith(`${code}/`)) delete types[key];
  let url = `${API}/cards/search?${new URLSearchParams({
    q: `e:${code}`, unique: 'prints', order: 'set', include_extras: 'true', include_variations: 'true',
  })}`;
  let count = 0;
  while (url) {
    const page = await getJson(url);
    for (const card of page.data) {
      const key = `${code}/${card.collector_number.toLowerCase()}`;
      colors[key] = colorsOf(card);
      const cost = costOf(card);
      if (cost) costs[key] = [cost, card.cmc ?? 0];
      if (typeOf(card)) types[key] = typeOf(card);
      count++;
    }
    url = page.has_more ? page.next_page : null;
    await sleep(600);
  }
  await sleep(600);
  console.log(`${code}: ${count} cards`);
}

const write = (url, data, name) => {
  const sorted = Object.fromEntries(Object.entries(data).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
  fs.mkdirSync(new URL('.', url), { recursive: true });
  fs.writeFileSync(url, `${JSON.stringify(sorted, null, 0).replace(/,"(?=[a-z0-9]+\/)/g, ',\n"')}\n`);
  console.log(`Wrote ${Object.keys(sorted).length} entries to src/data/${name}`);
};
write(OUT, colors, 'colors.json');
write(COSTS_OUT, costs, 'costs.json');
write(TYPES_OUT, types, 'types.json');
