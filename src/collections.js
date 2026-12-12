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
  { key: 'startrek', tab: 'startrek', label: 'Star Trek', icon: '🖖' },
  { key: 'tmnt', tab: 'tmnt', label: 'TMNT', icon: '🐢' },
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
