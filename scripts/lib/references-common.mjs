// Shared by the scripts that build src/data/*-references.json: Scryfall card
// lists and lookups on a Fandom wiki (Memory Alpha, TMNTPedia).
import fs from 'node:fs';

export const UA = 'mtg-collection-references/0.1 (personal collection site)';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function getJson(url, headers = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
    if (res.status === 429 && attempt < 3) { await sleep(61_000); continue; }
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    return res.json();
  }
}

export const readJson = (url, fallback) => (fs.existsSync(url) ? JSON.parse(fs.readFileSync(url, 'utf8')) : fallback);

// Every printing in the given Scryfall sets: { key: "set/number", name, token, land, flavor }.
export async function scryfallCards(codes) {
  const cards = [];
  for (const code of codes) {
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

export function firstSentence(text) {
  if (!text) return '';
  const clean = text.replace(/\s*\([^)]*"[^)]*\)/g, '').replace(/\s+/g, ' ').trim(); // drop (TNG: "...") citations
  const m = /^(.{40,240}?[.!?])(\s|$)/.exec(clean);
  if (m) return m[1].trim();
  return clean.length <= 240 ? clean : `${clean.slice(0, 240).replace(/\s+\S*$/, '')}…`;
}

// "“Logic is...” —Mr. Spock" -> { quote, speaker }
export function splitQuote(flavor) {
  const m = /^[“"](.+?)[”"]\s*[—–-]\s*(.+)$/s.exec((flavor || '').trim());
  return m ? { quote: m[1], speaker: m[2].trim() } : null;
}

// The first dozen words of a quote, for an exact-phrase search; null if too short.
export function quotePhrase(quote) {
  const words = quote.replace(/[“”"]/g, '').replace(/\s+/g, ' ').trim();
  if (words.split(' ').length < 4) return null;
  return words.split(' ').slice(0, 12).join(' ').replace(/[.,!?;:…]+$/, '');
}

// Phrases to search for, best first: the opening dozen words, then each
// sentence or clause of five words or more, longest first (at most four).
export function quotePhrases(quote) {
  const first = quotePhrase(quote);
  const words = quote.replace(/[“”"]/g, '').replace(/\s+/g, ' ').trim();
  const parts = words.split(/(?<=[.!?…])\s+|\s*[—–]\s*|,\s+/)
    .map((p) => p.replace(/[.,!?;:…]+$/, '').trim())
    .filter((p) => p.split(' ').length >= 5)
    .sort((a, b) => b.length - a.length);
  return [...new Set([first, ...parts].filter(Boolean))].slice(0, 4);
}

// Title forms wikis use: every word capitalized, sentence case, last word lower.
export const everyWord = (t) => t.replace(/(^|[\s-])(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
export const sentence = (t) => t.charAt(0) + t.slice(1).replace(/(\s)(\p{Lu})(\p{Ll})/gu, (_, a, b, c) => a + b.toLowerCase() + c);
export const lastLower = (t) => t.replace(/(\s)(\p{Lu})(\p{Ll}+)$/u, (_, a, b, c) => a + b.toLowerCase() + c);
export const singular = (t) => (/[^s]s$/.test(t) ? t.slice(0, -1) : null);

// A Fandom wiki's api.php, about one request a second.
export function fandomWiki(api) {
  const pages = new Map(); // asked title -> { title, summary } | null
  const disambiguation = new Set(); // asked titles that are disambiguation pages
  const categories = new Map(); // page title -> [category names]

  // Looks titles up 50 at a time, following redirects. Disambiguation pages count as missing.
  async function lookUp(titles) {
    const todo = [...new Set(titles)].filter((t) => t && !pages.has(t));
    for (let i = 0; i < todo.length; i += 50) {
      const batch = todo.slice(i, i + 50);
      const params = new URLSearchParams({
        action: 'query', titles: batch.join('|'), redirects: '1', prop: 'pageprops|categories',
        ppprop: 'disambiguation|fandomdescription', clcategories: 'Category:Disambiguation pages',
        format: 'json', formatversion: '2',
      });
      const { query } = await getJson(`${api}?${params}`);
      const target = new Map(batch.map((t) => [t, t]));
      for (const n of query.normalized || []) for (const [k, v] of target) if (v === n.from) target.set(k, n.to);
      for (const r of query.redirects || []) for (const [k, v] of target) if (v === r.from) target.set(k, r.to);
      const found = new Map((query.pages || []).map((p) => [p.title, p]));
      for (const [asked, title] of target) {
        const p = found.get(title);
        const exists = p && !p.missing && !p.invalid;
        // Memory Alpha marks them with a page property, TMNTPedia with a category.
        const disamb = exists && (('disambiguation' in (p.pageprops || {})) || (p.categories || []).length > 0);
        if (disamb) disambiguation.add(asked);
        pages.set(asked, exists && !disamb ? { title: p.title, summary: firstSentence(p.pageprops?.fandomdescription) } : null);
      }
      await sleep(1000);
    }
  }

  async function categoriesOf(titles) {
    const todo = [...new Set(titles)].filter((t) => t && !categories.has(t));
    for (let i = 0; i < todo.length; i += 50) {
      const params = new URLSearchParams({
        action: 'query', titles: todo.slice(i, i + 50).join('|'), prop: 'categories', cllimit: 'max',
        format: 'json', formatversion: '2',
      });
      const { query } = await getJson(`${api}?${params}`);
      await sleep(1000);
      for (const p of query?.pages || []) categories.set(p.title, (p.categories || []).map((c) => c.title.replace(/^Category:/, '')));
    }
    return titles.map((t) => categories.get(t) || []);
  }

  // Titles of search results; [] when the search fails.
  async function search(text, limit = 10) {
    const params = new URLSearchParams({ action: 'query', list: 'search', srsearch: text, srlimit: String(limit), format: 'json' });
    const result = await getJson(`${api}?${params}`);
    await sleep(1000);
    if (result.error) { console.log(`search failed for ${text}: ${result.error.info}`); return []; }
    return (result.query?.search || []).map((r) => r.title);
  }

  return { pages, disambiguation, lookUp, categoriesOf, search };
}

// Writes { cards, subjects, ... } one entry per line, keys sorted.
export function writeReferences(url, data) {
  const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
  const out = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, k === 'cards' || k === 'subjects' ? sortKeys(v) : v]));
  fs.writeFileSync(url, `${JSON.stringify(out, null, 0).replace(/\],"/g, '],\n"').replace(/\},"/g, '},\n"')}\n`);
}
