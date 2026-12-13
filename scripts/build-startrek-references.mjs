// Builds src/data/startrek-references.json: what each Star Trek card refers to.
//
//   node scripts/build-startrek-references.mjs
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

import { SETS, subjectName } from '../src/collections.js';
import {
  everyWord, fandomWiki, lastLower, quotePhrase, readJson, scryfallCards, sentence, singular, splitQuote, writeReferences,
} from './lib/references-common.mjs';

const OUT = new URL('../src/data/startrek-references.json', import.meta.url);
const SERIES = readJson(new URL('./data/startrek-series.json', import.meta.url), {});
const OVERRIDES = readJson(new URL('./data/startrek-overrides.json', import.meta.url), {});
const SET_CODES = ['trk', 'trc', 'ttrk', 'ttrc', 'atrk', 'atrc', 'sds'];
const TREK = SETS.find((s) => s.key === 'startrek');
const wiki = fandomWiki('https://memory-alpha.fandom.com/api.php');
const pageCache = wiki.pages;
const lookUp = wiki.lookUp;

// ---- Series, from the Wizards gallery (by set/number, then by subject) ----
const seriesByKey = {};
for (const [series, keys] of Object.entries(SERIES)) for (const k of keys.split(',')) seriesByKey[k] = series;

// ---- Memory Alpha ----
const isEpisode = (t) => /\((episode|film)\)$/.test(t) || /^Star Trek( [IVX]+)?:/.test(t) || /^Star Trek( Beyond| Into Darkness)?$/.test(t);

// The show an episode or film page belongs to, from its Memory Alpha category.
const KELVIN_FILMS = ['Star Trek', 'Star Trek Into Darkness', 'Star Trek Beyond'];
const TNG_FILMS = ['Star Trek Generations', 'Star Trek: First Contact', 'Star Trek: Insurrection', 'Star Trek Nemesis'];
async function showsOf(titles) {
  const cats = await wiki.categoriesOf(titles);
  return titles.map((t, i) => {
    const ep = cats[i].map((c) => /^(\w+) episodes$/.exec(c)?.[1]).find(Boolean);
    if (ep) return ep;
    if (!cats[i].includes('Star Trek films')) return '';
    return KELVIN_FILMS.includes(t) ? 'KEL' : TNG_FILMS.includes(t) ? 'TNG' : 'TOS';
  });
}

// Search Memory Alpha for the quote. The first episode or film it turns up
// from one of the card's shows wins; with none of those, there's no answer.
async function quoteSource(quote, shows) {
  const phrase = quotePhrase(quote);
  if (!phrase) return null;
  const hits = (await wiki.search(`"${phrase}"`)).filter(isEpisode);
  if (!hits.length) return null;
  if (!shows.length) return hits[0];
  const hitShows = await showsOf(hits);
  return hits.find((t, i) => shows.includes(hitShows[i])) || null;
}

// ---- Build ----
const cards = await scryfallCards(SET_CODES);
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
  const hit = (await wiki.search(subject)).find((t) => fold(t) === fold(subject));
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

writeReferences(OUT, { cards: cardsOut, subjects: subjectsOut });
console.log(`Wrote ${Object.keys(cardsOut).length} cards and ${Object.keys(subjectsOut).length} subjects to src/data/startrek-references.json`);
console.log(`\nNo Memory Alpha page for ${unplaced.length} subjects (add them to scripts/data/startrek-overrides.json):`);
console.log(unplaced.sort().join('\n'));
