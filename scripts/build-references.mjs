// Builds src/data/startrek-references.json: what each Star Trek card refers to.
//
//   node scripts/build-references.mjs
//
// For every card in the Star Trek sets on Scryfall it records:
//   - the show(s) it comes from, as Wizards tags it in its card image gallery
//     (saved in scripts/data/startrek-series.json);
//   - the Memory Alpha page for what it depicts, when one has exactly that
//     title ("Year of Hell (episode)", "Brad Boimler"), with its short summary;
//   - for flavor text quoting someone, the speaker's page and the episode the
//     quote comes from (found by searching Memory Alpha for the quote).
// scripts/data/startrek-overrides.json fixes or fills in pages by card subject.
// Cards it couldn't place are listed at the end.

import fs from 'node:fs';
import { SETS, subjectName } from '../src/collections.js';

const OUT = new URL('../src/data/startrek-references.json', import.meta.url);
const SERIES = JSON.parse(fs.readFileSync(new URL('./data/startrek-series.json', import.meta.url), 'utf8'));
const OVERRIDES_FILE = new URL('./data/startrek-overrides.json', import.meta.url);
const OVERRIDES = fs.existsSync(OVERRIDES_FILE) ? JSON.parse(fs.readFileSync(OVERRIDES_FILE, 'utf8')) : {};
const SET_CODES = ['trk', 'trc', 'ttrk', 'ttrc', 'atrk', 'atrc', 'sds'];
const TREK = SETS.find((s) => s.key === 'startrek');
const MA = 'https://memory-alpha.fandom.com/api.php';
const UA = 'mtg-collection-references/0.1 (personal collection site)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, headers = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
    if (res.status === 429 && attempt < 3) { await sleep(61_000); continue; }
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    return res.json();
  }
}

// ---- Cards, from Scryfall ----
async function scryfallCards() {
  const cards = [];
  for (const code of SET_CODES) {
    let url = `https://api.scryfall.com/cards/search?${new URLSearchParams({
      q: `e:${code}`, unique: 'prints', order: 'set', include_extras: 'true', include_variations: 'true',
    })}`;
    while (url) {
      const page = await getJson(url);
      for (const c of page.data) {
        const faces = c.card_faces || [c];
        cards.push({
          key: `${code}/${c.collector_number.toLowerCase()}`,
          name: faces[0].name || c.name,
          token: c.layout === 'token' || c.layout === 'double_faced_token' || code.startsWith('tt'),
          land: /\bBasic Land\b/.test(c.type_line || ''),
          flavor: c.flavor_text || faces.map((f) => f.flavor_text).filter(Boolean).join('\n'),
        });
      }
      url = page.has_more ? page.next_page : null;
      await sleep(600);
    }
    console.log(`scryfall ${code}: done`);
  }
  return cards;
}

// ---- Series, from the Wizards gallery (by set/number, then by subject) ----
const seriesByKey = {};
for (const [series, keys] of Object.entries(SERIES)) for (const k of keys.split(',')) seriesByKey[k] = series;

// ---- Memory Alpha ----
// Looks titles up 50 at a time. Returns title -> { title, summary } for pages
// that exist and aren't disambiguation pages (following redirects).
const pageCache = new Map();
async function lookUp(titles) {
  const todo = [...new Set(titles)].filter((t) => t && !pageCache.has(t));
  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    const params = new URLSearchParams({
      action: 'query', titles: batch.join('|'), redirects: '1', prop: 'pageprops',
      ppprop: 'disambiguation|fandomdescription', format: 'json', formatversion: '2',
    });
    const { query } = await getJson(`${MA}?${params}`);
    const target = new Map(batch.map((t) => [t, t]));
    for (const n of query.normalized || []) for (const [k, v] of target) if (v === n.from) target.set(k, n.to);
    for (const r of query.redirects || []) for (const [k, v] of target) if (v === r.from) target.set(k, r.to);
    const pages = new Map((query.pages || []).map((p) => [p.title, p]));
    for (const [asked, title] of target) {
      const p = pages.get(title);
      const ok = p && !p.missing && !p.invalid && !(p.pageprops && 'disambiguation' in p.pageprops);
      pageCache.set(asked, ok ? { title: p.title, summary: firstSentence(p.pageprops?.fandomdescription) } : null);
    }
    await sleep(1000);
  }
}

function firstSentence(text) {
  if (!text) return '';
  const clean = text.replace(/\s*\([^)]*"[^)]*\)/g, '').replace(/\s+/g, ' ').trim(); // drop (TNG: "...") citations
  const m = /^(.{40,240}?[.!?])(\s|$)/.exec(clean);
  if (m) return m[1].trim();
  return clean.length <= 240 ? clean : `${clean.slice(0, 240).replace(/\s+\S*$/, '')}…`;
}

const isEpisode = (t) => /\((episode|film)\)$/.test(t) || /^Star Trek( [IVX]+)?:/.test(t) || /^Star Trek( Beyond| Into Darkness)?$/.test(t);

// The show an episode or film page belongs to, from its Memory Alpha category.
const showCache = new Map();
const KELVIN_FILMS = ['Star Trek', 'Star Trek Into Darkness', 'Star Trek Beyond'];
const TNG_FILMS = ['Star Trek Generations', 'Star Trek: First Contact', 'Star Trek: Insurrection', 'Star Trek Nemesis'];
async function showsOf(titles) {
  const todo = titles.filter((t) => !showCache.has(t));
  if (todo.length) {
    const params = new URLSearchParams({
      action: 'query', titles: todo.join('|'), prop: 'categories', cllimit: 'max', format: 'json', formatversion: '2',
    });
    const { query } = await getJson(`${MA}?${params}`);
    await sleep(1000);
    for (const p of query.pages || []) {
      const cats = (p.categories || []).map((c) => c.title.replace(/^Category:/, ''));
      const ep = cats.map((c) => /^(\w+) episodes$/.exec(c)?.[1]).find(Boolean);
      let show = ep || '';
      if (!show && cats.includes('Star Trek films')) {
        show = KELVIN_FILMS.includes(p.title) ? 'KEL' : TNG_FILMS.includes(p.title) ? 'TNG' : 'TOS';
      }
      showCache.set(p.title, show);
    }
    for (const t of todo) if (!showCache.has(t)) showCache.set(t, '');
  }
  return titles.map((t) => showCache.get(t));
}

// Search Memory Alpha for the quote. The first episode or film it turns up
// from one of the card's shows wins; with none of those, there's no answer.
async function quoteSource(quote, shows) {
  const words = quote.replace(/[“”"]/g, '').replace(/\s+/g, ' ').trim();
  if (words.split(' ').length < 4) return null;
  const phrase = words.split(' ').slice(0, 12).join(' ').replace(/[.,!?;:…]+$/, '');
  const params = new URLSearchParams({ action: 'query', list: 'search', srsearch: `"${phrase}"`, srlimit: '10', format: 'json' });
  const result = await getJson(`${MA}?${params}`);
  await sleep(1000);
  const hits = (result.query?.search || []).map((r) => r.title).filter(isEpisode);
  if (!hits.length) return null;
  if (!shows.length) return hits[0];
  const hitShows = await showsOf(hits);
  return hits.find((t, i) => shows.includes(hitShows[i])) || null;
}

// "“Logic is...” —Mr. Spock" -> { quote, speaker }
function splitQuote(flavor) {
  const m = /^[“"](.+?)[”"]\s*[—–-]\s*(.+)$/s.exec((flavor || '').trim());
  return m ? { quote: m[1], speaker: m[2].trim() } : null;
}

// ---- Build ----
const cards = await scryfallCards();
const subjects = new Map(); // subject -> { cards: [], flavor }
for (const c of cards) {
  if (c.land) continue;
  const subject = subjectName(TREK, c.name);
  if (!subject) continue;
  c.subject = subject;
  const entry = subjects.get(subject) || { cards: [], flavors: new Set() };
  entry.cards.push(c);
  if (c.flavor) entry.flavors.add(c.flavor);
  subjects.set(subject, entry);
}
console.log(`${cards.length} cards, ${subjects.size} subjects`);

// Candidate titles: an episode or film named like the card, then the subject,
// in the forms Memory Alpha uses: episodes capitalize every word ("Sins Of The
// Father"), other pages use sentence case ("Borg cube") and drop "The".
const everyWord = (t) => t.replace(/(^|[\s-])(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
const sentence = (t) => t.charAt(0) + t.slice(1).replace(/(\s)(\p{Lu})(\p{Ll})/gu, (_, a, b, c) => a + b.toLowerCase() + c);
const lastLower = (t) => t.replace(/(\s)(\p{Lu})(\p{Ll}+)$/u, (_, a, b, c) => a + b.toLowerCase() + c);
const singular = (t) => (/[^s]s$/.test(t) ? t.slice(0, -1) : null);
const candidates = (subject, fullName) => {
  const bare = subject.replace(/^The\s+/, '');
  return [...new Set([
    `${subject} (episode)`, `${everyWord(subject)} (episode)`, `${subject} (film)`,
    subject, sentence(subject), lastLower(subject), bare, sentence(bare), lastLower(bare), singular(sentence(bare)),
    fullName !== subject ? fullName : null,
  ].filter(Boolean))];
};

const fullNames = new Map();
for (const [subject, { cards: list }] of subjects) {
  const full = list[0].name.split(',')[0].replace(/\s*\([^)]*\)/g, '').replace(/\s+Art Card\b.*$/i, '').trim();
  fullNames.set(subject, full);
}
await lookUp([...subjects.keys()].flatMap((s) => candidates(s, fullNames.get(s))));
console.log('pages looked up');

// Still nothing: search, and take a result whose title is the name itself,
// ignoring capitalization and an "(episode)"/"(film)" suffix.
const fold = (t) => t.toLowerCase().replace(/\s*\((episode|film)\)$/, '').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const searched = new Map();
for (const subject of subjects.keys()) {
  if (OVERRIDES[subject] || candidates(subject, fullNames.get(subject)).some((t) => pageCache.get(t))) continue;
  const params = new URLSearchParams({ action: 'query', list: 'search', srsearch: subject, srlimit: '10', format: 'json' });
  const result = await getJson(`${MA}?${params}`);
  await sleep(1000);
  if (result.error) { console.log(`search failed for ${subject}: ${result.error.info}`); continue; }
  const hit = (result.query?.search || []).map((r) => r.title).find((t) => fold(t) === fold(subject));
  if (hit) searched.set(subject, hit);
}
await lookUp([...searched.values()]);
console.log(`matched ${[...searched.values()].filter((t) => pageCache.get(t)).length} more by search`);

// Shows per subject, from the Wizards tags of its printings.
const showsBySubject = new Map();
for (const c of cards) {
  const s = seriesByKey[c.key];
  if (!s || !c.subject) continue;
  const set = showsBySubject.get(c.subject) || new Set();
  s.split(' ').forEach((x) => set.add(x));
  showsBySubject.set(c.subject, set);
}

const quotes = new Map(); // flavor -> { speaker, speakerPage, episode, shows }
const speakerTitles = [];
for (const [subject, { flavors }] of subjects) for (const f of flavors) {
  const q = quotes.get(f) || splitQuote(f);
  if (!q) continue;
  q.shows = [...new Set([...(q.shows || []), ...(showsBySubject.get(subject) || [])])];
  quotes.set(f, q);
  speakerTitles.push(subjectName(TREK, q.speaker));
}
await lookUp(speakerTitles);
let n = 0;
for (const [f, q] of quotes) {
  q.speakerPage = pageCache.get(subjectName(TREK, q.speaker))?.title || null;
  q.episode = await quoteSource(q.quote, q.shows);
  if (++n % 25 === 0) console.log(`quotes: ${n}/${quotes.size}`);
}

// Overrides: { "Kirk": { "page": "James T. Kirk", "KEL": "James T. Kirk (alternate reality)" } }
// "page" for every card of that subject, a show code for that show's cards
// (stored as per-show pages), "also" for extra links, "page": "" for none.
const overrideTitles = Object.values(OVERRIDES).flatMap((o) =>
  Object.entries(o).filter(([k]) => k !== 'also').map(([, v]) => v).concat(o.also || [])).filter(Boolean);
await lookUp(overrideTitles);
const badOverrides = overrideTitles.filter((t) => !pageCache.get(t));
if (badOverrides.length) console.log(`Overrides that aren't Memory Alpha pages: ${badOverrides.join(', ')}`);

const subjectsOut = {};
const unplaced = [];
for (const [subject, { cards: list, flavors }] of subjects) {
  const o = OVERRIDES[subject] || {};
  const found = [...candidates(subject, fullNames.get(subject)), searched.get(subject)].map((t) => t && pageCache.get(t)).filter(Boolean);
  const page = 'page' in o ? (o.page ? pageCache.get(o.page) : null) : found[0] || null;
  const byShow = Object.fromEntries(Object.entries(o)
    .filter(([k, v]) => /^[A-Z0-9]+$/.test(k) && pageCache.get(v))
    .map(([k, v]) => [k, [pageCache.get(v).title, pageCache.get(v).summary]]));
  const quote = [...flavors].map((f) => quotes.get(f)).find(Boolean);
  const entry = {};
  if (page) { entry.p = page.title; if (page.summary) entry.d = page.summary; }
  if (Object.keys(byShow).length) entry.s = byShow;
  if (quote) {
    entry.q = [quote.speaker, quote.speakerPage || '', quote.episode || ''];
  }
  if (o.also) entry.a = o.also;
  if (Object.keys(entry).length) subjectsOut[subject] = entry;
  if (!page && !Object.keys(byShow).length && !list.every((c) => c.token)) unplaced.push(subject);
}

// Series per card; a card Wizards didn't tag takes its subject's other printings' tags.
const seriesBySubject = new Map();
for (const c of cards) {
  const s = seriesByKey[c.key];
  if (s && c.subject) seriesBySubject.set(c.subject, s);
}
const cardsOut = {};
for (const c of cards) {
  const series = seriesByKey[c.key] || (c.subject && seriesBySubject.get(c.subject)) || '';
  if (!series && !c.subject) continue;
  cardsOut[c.key] = [c.subject || '', series];
}

const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
fs.writeFileSync(OUT, `${JSON.stringify({ cards: sortKeys(cardsOut), subjects: sortKeys(subjectsOut) }, null, 0)
  .replace(/\],"/g, '],\n"').replace(/\},"/g, '},\n"')}\n`);
console.log(`Wrote ${Object.keys(cardsOut).length} cards and ${Object.keys(subjectsOut).length} subjects to src/data/startrek-references.json`);
console.log(`\nNo Memory Alpha page for ${unplaced.length} subjects (add them to scripts/data/startrek-overrides.json):`);
console.log(unplaced.sort().join('\n'));
