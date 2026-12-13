// Saves what each card does in a deck, for the star analysis window, to
// src/data/roles.json. Roles come from Scryfall's community card tags
// (otag:ramp and so on); the mana a nonland card makes comes from its
// produced_mana. They rarely change: run this when a new set is added.
//
//   node scripts/build-roles.mjs <set code> [<set code> ...]
//   node scripts/build-roles.mjs trk trc ttrk ttrc atrk atrc sds tmt tmc pza atmt ttmt ttmc ftmc
//
// Entries are keyed "<set code>/<collector number>", as in colors.json. Values
// are [roles, mana]: roles are letters from ROLES below ("RD" is ramp and card
// draw), mana the colors a nonland card makes in WUBRGC order. Cards with
// neither are left out. Existing entries for other sets are kept.

import fs from 'node:fs';
import { getJson, readJson, sleep } from './lib/references-common.mjs';

const OUT = new URL('../src/data/roles.json', import.meta.url);
// Letter: Scryfall tag. Keep in step with ROLES in src/analysis.js.
const ROLES = { R: 'ramp', D: 'draw', X: 'removal', W: 'board-wipe', C: 'counterspell' };
const MANA_ORDER = 'WUBRGC';

const codes = process.argv.slice(2).map((c) => c.toLowerCase());
if (codes.length === 0) {
  console.error('usage: node scripts/build-roles.mjs <set code> [<set code> ...]');
  process.exit(1);
}

async function search(q, onCard) {
  let url = `https://api.scryfall.com/cards/search?${new URLSearchParams({
    q, unique: 'prints', include_extras: 'true', include_variations: 'true',
  })}`;
  while (url) {
    let page;
    try {
      page = await getJson(url);
    } catch (e) {
      if (String(e.message).startsWith('404')) return; // no cards match
      throw e;
    }
    page.data.forEach(onCard);
    url = page.has_more ? page.next_page : null;
    await sleep(600);
  }
}

const roles = readJson(OUT, {});
for (const code of codes) {
  for (const key of Object.keys(roles)) if (key.startsWith(`${code}/`)) delete roles[key];
  const found = {};
  const entry = (card) => (found[`${code}/${card.collector_number.toLowerCase()}`] ??= ['', '']);
  await search(`e:${code} -t:land produces>0`, (card) => {
    const mana = [...new Set(card.produced_mana || [])].filter((c) => MANA_ORDER.includes(c));
    entry(card)[1] = mana.sort((a, b) => MANA_ORDER.indexOf(a) - MANA_ORDER.indexOf(b)).join('');
  });
  for (const [letter, tag] of Object.entries(ROLES)) {
    await search(`e:${code} otag:${tag}`, (card) => { entry(card)[0] += letter; });
  }
  Object.assign(roles, found);
  console.log(`${code}: ${Object.keys(found).length} cards`);
}

const sorted = Object.fromEntries(Object.entries(roles).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
fs.writeFileSync(OUT, `${JSON.stringify(sorted, null, 0).replace(/,"(?=[a-z0-9]+\/)/g, ',\n"')}\n`);
console.log(`Wrote ${Object.keys(sorted).length} entries to src/data/roles.json`);
