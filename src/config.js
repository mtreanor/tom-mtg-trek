// The Google Sheet that holds the collection.
export const SHEET_ID = '1WNMWYYkpKgaTyFj_AzI5Kn_Byc4pqxTy066rnqmuSy4';

// Paste the Apps Script web app URL (ends in /exec) here after deploying
// apps-script/Code.gs. Until then the app loads the sheet read-only.
// (VITE_APPS_SCRIPT_URL, if set at build time, takes precedence.)
export const APPS_SCRIPT_URL = import.meta.env.VITE_APPS_SCRIPT_URL || 'https://script.google.com/macros/s/AKfycbzxsSnd-8HLSZqLHqMZoTuSzARRC27MmgKouc9OXgezga9NSj9RDnQSHGFe52-Lljw/exec';
