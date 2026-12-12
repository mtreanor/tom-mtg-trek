// Each collection is one Google Sheet with its own Apps Script web app.
// The site shows a collection at #/<slug>, e.g. https://mtreanor.com/tom-mtg-trek/#/tom
//
// To add one: copy an existing sheet (File -> Make a copy, keeps the headers
// and the Apps Script), set its TOKEN script property, deploy it as a web app,
// then add an entry here.
//
//   slug          URL name: lowercase letters, digits and dashes
//   title         Shown in the header and the browser tab
//   sheetId       The long ID in the sheet's URL (/spreadsheets/d/<sheetId>/edit)
//   appsScriptUrl The web app URL ending in /exec ('' = read-only via CSV export)
//   tab           Optional: the tab's name, when one spreadsheet holds several
//                 collections (default: the first tab)
//   icon          Optional: emoji shown in the header

export const COLLECTIONS = [
  {
    slug: 'tom',
    title: "Tom's Star Trek Collection",
    icon: '🖖',
    sheetId: '1WNMWYYkpKgaTyFj_AzI5Kn_Byc4pqxTy066rnqmuSy4',
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbzxsSnd-8HLSZqLHqMZoTuSzARRC27MmgKouc9OXgezga9NSj9RDnQSHGFe52-Lljw/exec',
  },
  {
    slug: 'mike',
    title: "Mike's Star Trek Collection",
    icon: '🖖',
    sheetId: '1mYV1PcKnsvyF24qsbmNS71oksAT8k8koae_vGPCdzJY',
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbwxGWnTT1e9UMLNPBmWWI3ZY-Iy6r0VtnVoiUBq2S6lpEbPX4SrbBWCO3Qjk2G8MMPOAw/exec',
  },
  {
    slug: 'mike-tmnt',
    title: "Mike's TMNT Collection",
    icon: '🐢',
    sheetId: '1mYV1PcKnsvyF24qsbmNS71oksAT8k8koae_vGPCdzJY',
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbwxGWnTT1e9UMLNPBmWWI3ZY-Iy6r0VtnVoiUBq2S6lpEbPX4SrbBWCO3Qjk2G8MMPOAw/exec',
    tab: 'TMNT',
  },
];

export function findCollection(slug) {
  return COLLECTIONS.find((c) => c.slug === slug) || null;
}

export function isConfigured(collection) {
  return Boolean(collection.sheetId || collection.appsScriptUrl);
}
