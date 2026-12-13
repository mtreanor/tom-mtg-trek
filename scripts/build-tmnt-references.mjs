// Builds src/data/tmnt-references.json: what each TMNT card refers to.
//
//   node scripts/build-tmnt-references.mjs
//
// Wizards doesn't tag the TMNT cards by series, and TMNTPedia has a page per
// version of most characters ("Donatello (1987 TV series)"), so the series
// comes from the flavor text: a quote is searched for on TMNTPedia, which
// finds the transcript of the episode or film it's from, and that episode's
// category names its series. For each card it records:
//   - the series of its quote's episode or film;
//   - the speaker's page for that series, and the episode or film;
//   - the TMNTPedia page for what it depicts: the one page with that name,
//     or the version for the card's series, or the list of versions.
// scripts/data/tmnt-overrides.json fixes or fills in pages by card subject.

import { SETS, subjectName } from '../src/collections.js';
import {
  fandomWiki, lastLower, quotePhrases, readJson, scryfallCards, sentence, splitQuote, writeReferences,
} from './lib/references-common.mjs';

const OUT = new URL('../src/data/tmnt-references.json', import.meta.url);
const OVERRIDES = readJson(new URL('./data/tmnt-overrides.json', import.meta.url), {});
const SET_CODES = ['tmt', 'tmc', 'pza', 'atmt', 'ttmt', 'ttmc', 'ftmc'];
const TMNT = SETS.find((s) => s.key === 'tmnt');
const wiki = fandomWiki('https://turtlepedia.fandom.com/api.php');

// Films aren't in an episode category; their series by title.
const FILMS = [
  [/^Teenage Mutant Ninja Turtles( II| III)?(:.*)?$/, '1990 film series'],
  [/^TMNT( \(film\))?$/, '2007 film'],
  [/^Teenage Mutant Ninja Turtles( \(2014 film\)|: Out of the Shadows)$/, '2014 film series'],
  [/Mutant Mayhem/, 'Mutant Mayhem'],
  [/^Rise of the Teenage Mutant Ninja Turtles: The Movie$/, 'Rise of the Teenage Mutant Ninja Turtles'],
];
// The suffix TMNTPedia gives a character's version from that series, when it differs.
const VERSION_SUFFIX = {
  'Rise of the Teenage Mutant Ninja Turtles': ['Rise of the TMNT'],
  'Tales of the Teenage Mutant Ninja Turtles': ['Tales of the TMNT'],
  'Ninja Turtles: The Next Mutation': ['The Next Mutation'],
  'Fast Forward': ['2003 TV series'],
  'Back to the Sewer': ['2003 TV series'],
  '1990 film series': ['1990 film series'],
  '2014 film series': ['2014 film series', 'Paramount'],
};
const suffixes = (label) => [label, ...(VERSION_SUFFIX[label] || [])];
const code = (label) => label.replace(/[^A-Za-z0-9]+/g, '');

function seriesOf(title, cats) {
  for (const c of cats) {
    const m = /^(.+?)(?: Season \d+)? episodes$/.exec(c);
    if (m) return m[1];
  }
  if (cats.includes('Films')) return FILMS.find(([re]) => re.test(title))?.[1] || '';
  return '';
}

// Where a quote is from: { episode, series } or null. Card pages for the
// Magic set itself, and other trading cards, are skipped.
async function quoteSource(quote) {
  for (const phrase of quotePhrases(quote)) {
    const found = await sourceOf(phrase);
    if (found) return found;
  }
  return null;
}

async function sourceOf(phrase) {
  const hits = [...new Set((await wiki.search(`"${phrase}"`))
    .filter((t) => !/\(([A-Z]\d{4}|\d+\/\d+)\)$/.test(t))
    .map((t) => t.replace(/\/Transcript$/, '')))];
  if (!hits.length) return null;
  const cats = await wiki.categoriesOf(hits);
  for (let i = 0; i < hits.length; i++) {
    const series = seriesOf(hits[i], cats[i]);
    if (series) return { episode: hits[i], series };
  }
  return null;
}

// ---- Build ----
const cards = await scryfallCards(SET_CODES);
const subjects = new Map(); // subject -> { cards: [], fullName }
for (const c of cards) {
  if (c.land) continue;
  const subject = subjectName(TMNT, c.name);
  if (!subject) continue;
  c.subject = subject;
  const entry = subjects.get(subject) || {
    cards: [], fullName: c.name.split(/,\s/)[0].replace(/\s*\([^)]*\)/g, '').replace(/\s+Art Card\b.*$/i, '').trim(),
  };
  entry.cards.push(c);
  subjects.set(subject, entry);
}
console.log(`${cards.length} cards, ${subjects.size} subjects`);

// Quotes: where each is from, and so the series of the cards that carry it.
const quotes = new Map(); // flavor -> { quote, speaker, episode, series }
for (const c of cards) {
  const q = splitQuote(c.flavor);
  if (q && !quotes.has(c.flavor)) quotes.set(c.flavor, q);
}
let n = 0;
for (const q of quotes.values()) {
  Object.assign(q, await quoteSource(q.quote));
  if (++n % 25 === 0) console.log(`quotes: ${n}/${quotes.size}`);
}
console.log(`${[...quotes.values()].filter((q) => q.series).length} of ${quotes.size} quotes placed`);

const seriesBySubject = new Map();
for (const c of cards) {
  const series = quotes.get(c.flavor)?.series;
  if (!series || !c.subject) continue;
  seriesBySubject.set(c.subject, new Set([...(seriesBySubject.get(c.subject) || []), series]));
}

// Pages: the subject itself, its versions for its series, and quote speakers' versions.
const plain = (name) => [...new Set([name, sentence(name), lastLower(name)])];
const versions = (name, labels) => [...labels].flatMap((l) => suffixes(l).map((s) => `${name} (${s})`));
// "Raph & Leo" -> ["Raphael", "Leonardo"]
const NICKNAMES = { Leo: 'Leonardo', Raph: 'Raphael', Don: 'Donatello', Donnie: 'Donatello', Mikey: 'Michelangelo' };
const pair = (subject) => (subject.includes(' & ') && !/Pizza$/.test(subject)
  ? subject.split(' & ').map((n) => NICKNAMES[n.trim()] || n.trim()) : null);
const titles = [];
for (const [subject, { fullName }] of subjects) {
  const labels = seriesBySubject.get(subject) || [];
  titles.push(...plain(subject), fullName, ...versions(subject, labels), ...versions(fullName, labels));
  for (const name of pair(subject) || []) titles.push(name, ...versions(name, labels));
}
for (const q of quotes.values()) {
  const speaker = subjectName(TMNT, q.speaker);
  titles.push(speaker, ...versions(speaker, q.series ? [q.series] : []));
}
const overrideTitles = Object.values(OVERRIDES).flatMap((o) =>
  Object.entries(o).filter(([k]) => k !== 'also').map(([, v]) => v).concat(o.also || [])).filter(Boolean);
await wiki.lookUp([...titles, ...overrideTitles]);
const page = (t) => wiki.pages.get(t);
const badOverrides = overrideTitles.filter((t) => !page(t) && !wiki.disambiguation.has(t));
// A name's page for these series, else its one page, else its list of versions.
const best = (name, labels) => [...versions(name, labels), name].map(page).find(Boolean)?.title
  || (wiki.disambiguation.has(name) ? name : '');

// Still nothing: search, and keep pages named exactly like it ("Madame Null"
// or a version of it, "Madame Null (IDW)").
const fold = (t) => t.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const searched = new Map();
for (const [subject, { fullName, cards: list }] of subjects) {
  if (OVERRIDES[subject] || pair(subject) || list.every((c) => c.token)) continue;
  if ([...plain(subject), fullName].some((t) => page(t) || wiki.disambiguation.has(t))) continue;
  const hits = (await wiki.search(subject))
    .filter((t) => !/\(([A-Z]\d{4}|\d+\/\d+)\)$/.test(t) && !/(action figure|toy|trading card|figure|Heroclix)/i.test(t))
    .filter((t) => fold(t.replace(/\s*\([^)]*\)$/, '')) === fold(subject));
  if (hits.length) searched.set(subject, hits.slice(0, 4));
}
await wiki.lookUp([...searched.values()].flat());
console.log(`matched ${[...searched.values()].filter((h) => h.some(page)).length} more by search`);
if (badOverrides.length) console.log(`Overrides that aren't TMNTPedia pages: ${badOverrides.join(', ')}`);

const speakerPage = (q) => {
  const speaker = subjectName(TMNT, q.speaker);
  return best(speaker, q.series ? [q.series] : []);
};

const shows = {};
const subjectsOut = {};
const unplaced = [];
for (const [subject, { cards: list, fullName }] of subjects) {
  const o = OVERRIDES[subject] || {};
  const labels = [...(seriesBySubject.get(subject) || [])];
  const found = (searched.get(subject) || []).map(page).filter(Boolean);
  const one = [...plain(subject), fullName].map(page).find(Boolean) || (found.length === 1 ? found[0] : null);
  const parts = (pair(subject) || []).map((name) => best(name, labels)).filter(Boolean);
  const more = found.length > 1 ? found.map((p) => p.title) : [];
  const main = 'page' in o ? (o.page ? page(o.page) : null) : one;
  const byShow = {};
  for (const l of labels) {
    const p = (o[code(l)] && page(o[code(l)])) || [...versions(subject, [l]), ...versions(fullName, [l])].map(page).find(Boolean);
    if (p && p.title !== main?.title) byShow[code(l)] = [p.title, p.summary];
  }
  for (const [k, v] of Object.entries(o)) if (/^[A-Z0-9]/.test(k) && page(v) && !byShow[k]) byShow[k] = [page(v).title, page(v).summary];
  const allVersions = [subject, fullName].find((t) => wiki.disambiguation.has(t));
  const entry = {};
  if (main) { entry.p = main.title; if (main.summary) entry.d = main.summary; }
  if (Object.keys(byShow).length) entry.s = byShow;
  if (allVersions && !main) entry.v = allVersions;
  const also = [...new Set([...(o.also || []), ...parts, ...more])];
  if (also.length) entry.a = also;
  if (Object.keys(entry).length) subjectsOut[subject] = entry;
  if (!main && !Object.keys(byShow).length && !allVersions && !also.length && !list.every((c) => c.token)) unplaced.push(subject);
}

// Per card: subject, series (from its own quote, else its subject's), and its quote.
const cardsOut = {};
for (const c of cards) {
  const q = quotes.get(c.flavor);
  const labels = q?.series ? [q.series] : [...(seriesBySubject.get(c.subject) || [])];
  for (const l of labels) shows[code(l)] = l;
  const row = [c.subject || '', labels.map(code).join(' ')];
  if (q) row.push([q.speaker, speakerPage(q), q.episode || '']);
  if (row[0] || row[1] || row[2]) cardsOut[c.key] = row;
}

writeReferences(OUT, { shows, cards: cardsOut, subjects: subjectsOut });
console.log(`Wrote ${Object.keys(cardsOut).length} cards and ${Object.keys(subjectsOut).length} subjects to src/data/tmnt-references.json`);
console.log(`Series: ${Object.values(shows).join(', ')}`);
console.log(`\nNo TMNTPedia page for ${unplaced.length} subjects (add them to scripts/data/tmnt-overrides.json):`);
console.log(unplaced.sort().join('\n'));
