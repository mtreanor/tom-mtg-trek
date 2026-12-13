// What a card refers to: the show(s) it comes from and the wiki pages for it,
// built by scripts/build-<set>-references.mjs. Loaded only when a set has them.
import { scryfallId } from './scryfall.js';
import { subjectName } from './collections.js';

export const SHOWS = {
  TOS: 'The Original Series',
  TAS: 'The Animated Series',
  TNG: 'The Next Generation',
  DS9: 'Deep Space Nine',
  VOY: 'Voyager',
  ENT: 'Enterprise',
  KEL: 'Kelvin Timeline films',
  DIS: 'Discovery',
  PIC: 'Picard',
  LD: 'Lower Decks',
  PRO: 'Prodigy',
  SNW: 'Strange New Worlds',
};

const LOADERS = {
  startrek: () => import('./data/startrek-references.json'),
  tmnt: () => import('./data/tmnt-references.json'),
};


const loaded = new Map();

export function loadReferences(name) {
  if (!LOADERS[name]) return Promise.resolve(null);
  if (!loaded.has(name)) {
    loaded.set(name, LOADERS[name]().then((m) => {
      const data = m.default;
      // A printing the file doesn't know takes its subject's shows.
      data.seriesBySubject = {};
      for (const [subject, series] of Object.values(data.cards)) {
        if (subject && series) data.seriesBySubject[subject] = series;
      }
      return data;
    }));
  }
  return loaded.get(name);
}

const pageUrl = (wiki, title) => `${wiki.url}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

// { shows: [{ code, name }], page: { title, url, summary }, quote: { speaker,
// speakerUrl, episode, episodeUrl }, also: [{ title, url }], versions: { title, url } }
export function cardReferences(data, set, card) {
  if (!data || !set?.wiki || card.rarity === 'Basic Land') return null;
  const { set: code, number } = scryfallId(card);
  const [known, knownSeries, cardQuote] = data.cards[`${code}/${String(number).toLowerCase()}`] || [];
  const subject = known || subjectName(set, card.name);
  const series = knownSeries || data.seriesBySubject[subject] || '';
  const s = data.subjects[subject] || {};
  const wiki = set.wiki;
  const [speaker, speakerPage, episode] = cardQuote || s.q || [];
  const shows = series.split(' ').filter(Boolean);
  // A page chosen for one of the card's shows (e.g. the Kelvin Timeline Kirk) wins.
  const showPage = shows.map((x) => s.s?.[x]).find(Boolean);
  const [title, summary] = showPage || [s.p, s.d];
  return {
    subject,
    shows: shows.map((c) => ({ code: c, name: data.shows?.[c] || SHOWS[c] || c })),
    versions: s.v ? { title: s.v, url: pageUrl(wiki, s.v) } : null,
    page: title ? { title, url: pageUrl(wiki, title), summary: summary || '' } : null,
    quote: speaker ? {
      speaker,
      speakerUrl: speakerPage ? pageUrl(wiki, speakerPage) : '',
      episode: episode ? episode.replace(/ \((episode|film|\d{4} film)\)$/, '') : '',
      episodeUrl: episode ? pageUrl(wiki, episode) : '',
    } : null,
    also: (s.a || []).map((title) => ({ title, url: pageUrl(wiki, title) })),
  };
}
