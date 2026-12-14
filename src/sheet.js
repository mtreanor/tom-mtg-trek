import { LEGACY_DECK, parseDecks } from './decks.js';

// Maps app fields to sheet headers. `occurrence` picks between duplicate
// header names (the sheet has two "Foil" columns: checkbox, then price).
export const FIELDS = {
  owned: { header: 'In Collection', type: 'bool' },
  collectorBooster: { header: 'from Collector Booster', type: 'bool' },
  reg: { header: 'Reg', type: 'bool' },
  foil: { header: 'Foil', occurrence: 0, type: 'bool' },
  series: { header: 'Series', type: 'text' },
  number: { header: 'Card Number', type: 'text' },
  name: { header: 'Name', type: 'text' },
  manaCost: { header: 'Mana Cost', type: 'text' },
  rarity: { header: 'Rarity', type: 'text' },
  regPrice: { header: 'Reg.', type: 'price' },
  foilPrice: { header: 'Foil', occurrence: 1, type: 'price' },
  regNote: { header: 'R', type: 'text', optional: true },
  foilNote: { header: 'F', type: 'text', optional: true },
  // A "Decks" column (plain text, header in row 1) holds the decks a card is
  // in; see src/decks.js. Tabs with the older "Starred" checkbox column have
  // one deck, Starred.
  decks: { header: 'Decks', type: 'decks', optional: true },
  starred: { header: 'Starred', type: 'bool', optional: true },
};

function resolveColumns(headers) {
  const trimmed = headers.map((h) => String(h).trim());
  const columns = {};
  for (const [key, spec] of Object.entries(FIELDS)) {
    let seen = 0;
    let index = -1;
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === spec.header) {
        if (seen === (spec.occurrence ?? 0)) { index = i; break; }
        seen++;
      }
    }
    if (index === -1 && !spec.optional) {
      throw new Error(`Column "${spec.header}" not found in the sheet header row.`);
    }
    columns[key] = index;
  }
  return columns;
}

function toBool(v) {
  return v === true || String(v).trim().toUpperCase() === 'TRUE';
}

function toPrice(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (typeof v === 'number') return v;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && String(v).trim() !== '' ? n : String(v);
}

function toCards(headers, rows, firstRow) {
  const columns = resolveColumns(headers);
  const cards = rows.map((values, i) => {
    const card = { id: firstRow + i, row: firstRow + i };
    for (const [key, spec] of Object.entries(FIELDS)) {
      const idx = columns[key];
      const raw = idx >= 0 ? values[idx] : '';
      card[key] =
        spec.type === 'bool' ? toBool(raw)
        : spec.type === 'decks' ? parseDecks(raw)
        : spec.type === 'price' ? toPrice(raw)
        : String(raw ?? '').trim();
    }
    if (columns.decks < 0) card.decks = card.starred ? [{ name: LEGACY_DECK, copies: 1 }] : [];
    return card;
  });
  return { cards: cards.filter((c) => c.name), columns, headers };
}

// Minimal RFC 4180 CSV parser (quotes, escaped quotes, newlines in quotes).
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Names of a spreadsheet's tabs. An Apps Script from before tab listing
// ignores ?list=1 and returns its first tab, so that tab is all we can see.
export async function listTabs({ appsScriptUrl }) {
  if (!appsScriptUrl) return null;
  const res = await fetch(`${appsScriptUrl}?list=1`);
  if (!res.ok) throw new Error(`Apps Script returned HTTP ${res.status}`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Apps Script error');
  return data.tabs || (data.sheet ? [data.sheet] : []);
}

export async function loadSheet({ appsScriptUrl, sheetId, tab }) {
  if (appsScriptUrl) {
    const url = tab ? `${appsScriptUrl}?${new URLSearchParams({ sheet: tab })}` : appsScriptUrl;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Apps Script returned HTTP ${res.status}`);
    const data = await res.json();
    if (!data.ok) {
      const err = new Error(data.error || 'Apps Script error');
      err.tabs = data.tabs || null;
      throw err;
    }
    // An Apps Script from before tabs were supported ignores ?sheet= and returns
    // the first tab; refuse it rather than show (and edit) the wrong list.
    // (Tab names are matched case-insensitively, as Google Sheets does.)
    if (tab && String(data.sheet).toLowerCase() !== tab.toLowerCase()) {
      const err = new Error(`This spreadsheet's first tab is "${data.sheet}", not "${tab}", and its Apps Script is too old to open other tabs. Update it to the latest apps-script/Code.gs and deploy a new version.`);
      err.tabs = [data.sheet];
      throw err;
    }
    // tabsComplete: false when an older script only told us this tab's name.
    return {
      ...toCards(data.headers, data.rows, data.firstRow),
      readOnly: false,
      tabs: data.tabs || [data.sheet],
      tabsComplete: Boolean(data.tabs),
    };
  }
  // Fallback: public CSV export of the first tab (read-only).
  if (!sheetId) throw new Error('This collection has no sheet configured yet.');
  const url = tab
    ? `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?${new URLSearchParams({ tqx: 'out:csv', sheet: tab })}`
    : `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load the sheet (HTTP ${res.status})`);
  const [headers, ...rows] = parseCsv(await res.text());
  return { ...toCards(headers, rows, 2), readOnly: true, tabs: tab ? [tab] : null, tabsComplete: false };
}

// A tab's rows as they are (for tabs that aren't card lists, like decks).
export async function loadRows({ appsScriptUrl }, tab) {
  const res = await fetch(`${appsScriptUrl}?${new URLSearchParams({ sheet: tab })}`);
  if (!res.ok) throw new Error(`Apps Script returned HTTP ${res.status}`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Apps Script error');
  if (String(data.sheet).toLowerCase() !== tab.toLowerCase()) throw new Error(`The Apps Script is too old to open the "${tab}" tab.`);
  return { headers: data.headers.map(String), firstRow: data.firstRow, rows: data.rows };
}

// Adds a row, each value under the header at the same place. Scripts from
// before this ignore `append` and answer "Bad row".
export async function appendRow({ appsScriptUrl }, { tab, token, headers, values }) {
  const res = await fetch(appsScriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ token, sheet: tab, append: true, headers, values }),
  });
  if (!res.ok) throw new Error(`Save failed (HTTP ${res.status})`);
  const data = await res.json();
  if (!data.ok) {
    const err = new Error(/bad row/i.test(data.error || '') ? 'OLD_SCRIPT' : data.error || 'Save failed');
    throw err;
  }
  return data;
}

export async function saveField({ collection, card, key, value, token, columns, headers }) {
  const url = collection.appsScriptUrl;
  if (!url) throw new Error('Editing needs this collection\'s Apps Script URL in src/collections.js.');
  const index = columns[key];
  if (index === undefined || index < 0) throw new Error(`No column for ${key}`);
  // text/plain avoids a CORS preflight, which Apps Script can't answer.
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      token,
      sheet: collection.tab || undefined,
      row: card.row,
      column: index + 1,
      header: String(headers[index]),
      name: card.name,
      value,
    }),
  });
  if (!res.ok) throw new Error(`Save failed (HTTP ${res.status})`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Save failed');
  return data;
}
