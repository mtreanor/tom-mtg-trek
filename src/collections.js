// People and the card sets the site supports.
//
// Each person has one Google Spreadsheet (with the Apps Script from
// apps-script/Code.gs deployed as a web app). Each supported set is a tab in
// that spreadsheet, named exactly as the set's `tab` below (case doesn't
// matter). The site shows a button for each supported set whose tab exists:
//
//   #/mike            -> Mike's first available set
//   #/mike/startrek   -> the "startrek" tab of Mike's spreadsheet
//   #/mike/tmnt       -> the "tmnt" tab
//
// To add a person: give them a copy of a spreadsheet, set its TOKEN script
// property, deploy the script, and add an entry to PEOPLE.
// To add a set: add an entry to SETS, then add a tab with that name to a
// spreadsheet (scripts/build-set-csv.mjs builds the card list).

export const SETS = [
  {
    key: 'startrek', tab: 'startrek', label: 'Star Trek', icon: '🖖',
    themes: ['ds9', 'tng'], // src/themes.jsx; the first is the default
    references: 'startrek', // src/data/startrek-references.json, from scripts/build-startrek-references.mjs
    wiki: {
      name: 'Memory Alpha',
      url: 'https://memory-alpha.fandom.com',
      // "Captain Benjamin Sisko" -> "Benjamin Sisko", "U.S.S. Enterprise" -> "USS Enterprise"
      title: (name) => name
        .replace(/^(Lieutenant junior grade|Lieutenant Commander|Lt\. Commander|Lt\. Cmdr\.|Fleet Captain|Grand Nagus|Captain|Commander|Cmdr\.|Lieutenant|Lt\.|Ensign|Admiral|Commodore|Chief|Dr\.|Doctor|Mr\.|Subcommander|Constable|Ambassador|Chancellor|General|Kai|Gul|Legate|Professor)\s+/i, '')
        .replace(/\bU\.S\.S\./g, 'USS'),
    },
  },
  {
    key: 'tmnt', tab: 'tmnt', label: 'TMNT', icon: '🐢',
    themes: ['tmnt87', 'mirage'],
    references: 'tmnt', // src/data/tmnt-references.json, from scripts/build-tmnt-references.mjs
    wiki: { name: 'TMNTPedia', url: 'https://turtlepedia.fandom.com' },
  },
];

//   slug          URL name: lowercase letters, digits and dashes
//   name          Shown in titles ("Tom's Star Trek Collection")
//   sheetId       The long ID in the sheet's URL (/spreadsheets/d/<sheetId>/edit)
//   appsScriptUrl The web app URL ending in /exec
export const PEOPLE = [
  {
    slug: 'tom',
    name: 'Tom',
    sheetId: '1WNMWYYkpKgaTyFj_AzI5Kn_Byc4pqxTy066rnqmuSy4',
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbzxsSnd-8HLSZqLHqMZoTuSzARRC27MmgKouc9OXgezga9NSj9RDnQSHGFe52-Lljw/exec',
  },
  {
    slug: 'mike',
    name: 'Mike',
    sheetId: '1mYV1PcKnsvyF24qsbmNS71oksAT8k8koae_vGPCdzJY',
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbwxGWnTT1e9UMLNPBmWWI3ZY-Iy6r0VtnVoiUBq2S6lpEbPX4SrbBWCO3Qjk2G8MMPOAw/exec',
  },
];

export const findPerson = (slug) => PEOPLE.find((p) => p.slug === slug) || null;
export const findSet = (key) => SETS.find((s) => s.key === key) || null;

// Supported sets that have a tab in this list of tab names, in SETS order.
export function setsInTabs(tabs) {
  const names = new Set((tabs || []).map((t) => String(t).toLowerCase()));
  return SETS.filter((s) => names.has(s.tab.toLowerCase()));
}

// What the collection view needs for one person's set.
export function collectionFor(person, set) {
  return {
    slug: `${person.slug}/${set.key}`,
    person,
    set,
    title: `${person.name}'s ${set.label} Collection`,
    icon: set.icon,
    sheetId: person.sheetId,
    appsScriptUrl: person.appsScriptUrl,
    tab: set.tab,
  };
}

// What a card depicts, for looking it up: "Brad Boimler, Eager Ensign" ->
// "Brad Boimler"; "Dr. Leonard "Bones" McCoy (Showcase)" -> "Leonard McCoy"
// (with the set's own title rule, which drops ranks for Star Trek).
export function subjectName(set, name) {
  let subject = String(name || '')
    .split(' // ')[0]
    .replace(/\s+Art Card\b.*$/i, '')
    .replace(/\s*\([^)]*\)/g, '') // (Showcase), (0320)
    .replace(/\s*"[^"]*"/g, '') // Leonard "Bones" McCoy -> Leonard McCoy
    .split(/,\s/)[0] // drop the epithet: "Spock, Science Officer" (not "70,000")
    .split(' - ')[0] // drop a Commander card's alternate name
    .replace(/\s+/g, ' ')
    .trim();
  if (set?.wiki?.title) subject = set.wiki.title(subject).trim();
  return subject;
}

// A link that searches the set's wiki for what a card depicts. The wiki opens
// the page directly when one has exactly that title, and lists results when
// not. Basic lands and tokens ("Island", "Treasure") get no link.
export function wikiLink(set, card) {
  const wiki = set?.wiki;
  if (!wiki || /^(Basic Land|Token)$/i.test(card.rarity || '')) return null;
  const name = subjectName(set, card.name);
  if (!name) return null;
  const search = new URLSearchParams({ search: name, go: 'Go' });
  return { name: wiki.name, query: name, href: `${wiki.url}/wiki/Special:Search?${search}` };
}
