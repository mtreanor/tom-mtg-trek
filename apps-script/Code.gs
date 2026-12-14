/**
 * Web app API for the collection sheet.
 *
 * GET  <exec url>[?sheet=<tab>] -> { ok, sheet, headers, firstRow, rows, tabs }
 * GET  <exec url>?list=1         -> { ok, tabs }   (names of all tabs)
 * POST <exec url>  (body is JSON sent as text/plain)
 *      { token, sheet?, row, column, header, name, value }
 *                               -> { ok, row, column, value }
 * POST { token, sheet, append: true, headers: [...], values: [...] }
 *                               -> { ok, row, existing? }
 *      Adds a row (the decks tab uses this): each value goes under the
 *      header at the same place. It only fills a completely empty row (or
 *      the one after the last), and if a row with the same Name is already
 *      there it changes nothing and returns that row.
 *
 * `sheet` picks a tab by name, so one spreadsheet can hold several
 * collections (one per tab). Without it, the default tab below is used.
 *
 * Setup:
 *   1. Project Settings -> Script properties -> add TOKEN = <a password you choose>
 *   2. Deploy -> New deployment -> Web app
 *        Execute as: Me    Who has access: Anyone
 *   3. Copy the /exec URL into the person's appsScriptUrl in src/collections.js.
 */

// Default tab when a request names none. Leave empty to use the first tab.
const SHEET_NAME = '';
const HEADER_ROW = 1;
const NAME_HEADER = 'Name';

function getSheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const wanted = name || SHEET_NAME;
  const sheet = wanted ? ss.getSheetByName(wanted) : ss.getSheets()[0];
  if (!sheet) throw new Error('No tab named "' + wanted + '" in this spreadsheet');
  return sheet;
}

function tabNames_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheets().map(function (s) { return s.getName(); });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  try {
    if (params.list) return json_({ ok: true, tabs: tabNames_() });
    const sheet = getSheet_(params.sheet);
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    const headers = sheet.getRange(HEADER_ROW, 1, 1, lastCol).getValues()[0];
    const firstRow = HEADER_ROW + 1;
    const rows = lastRow >= firstRow
      ? sheet.getRange(firstRow, 1, lastRow - HEADER_ROW, lastCol).getValues()
      : [];
    return json_({ ok: true, sheet: sheet.getName(), headers, firstRow, rows, tabs: tabNames_() });
  } catch (err) {
    let tabs = null;
    try { tabs = tabNames_(); } catch (_) {}
    return json_({ ok: false, error: String(err && err.message || err), tabs });
  }
}

function append_(body, lock) {
  if (!Array.isArray(body.headers) || !Array.isArray(body.values) || body.headers.length !== body.values.length) {
    throw new Error('Bad append');
  }
  lock.waitLock(10000);
  const sheet = getSheet_(body.sheet);
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) throw new Error('The tab has no header row');
  const headers = sheet.getRange(HEADER_ROW, 1, 1, lastCol).getValues()[0].map(String);
  const nameCol = headers.indexOf(NAME_HEADER);
  if (nameCol < 0) throw new Error('No "' + NAME_HEADER + '" column');

  const row = headers.map(function () { return ''; });
  body.headers.forEach(function (h, i) {
    const c = headers.indexOf(String(h));
    if (c < 0) throw new Error('No "' + h + '" column');
    row[c] = body.values[i] === null || body.values[i] === undefined ? '' : body.values[i];
  });
  const name = String(row[nameCol]).trim();
  if (!name) throw new Error('The name is empty');

  // Never a second row with the same name; reuse a completely empty row.
  const lastRow = sheet.getLastRow();
  let at = lastRow + 1;
  if (lastRow > HEADER_ROW) {
    const values = sheet.getRange(HEADER_ROW + 1, 1, lastRow - HEADER_ROW, lastCol).getValues();
    for (let i = 0; i < values.length; i++) {
      if (String(values[i][nameCol]).trim().toLowerCase() === name.toLowerCase()) {
        return json_({ ok: true, row: HEADER_ROW + 1 + i, existing: true });
      }
    }
    for (let i = 0; i < values.length; i++) {
      if (values[i].every(function (v) { return v === '' || v === null; })) { at = HEADER_ROW + 1 + i; break; }
    }
  }
  sheet.getRange(at, 1, 1, row.length).setValues([row]);
  SpreadsheetApp.flush();
  return json_({ ok: true, row: at });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse(e.postData.contents);

    const expected = PropertiesService.getScriptProperties().getProperty('TOKEN');
    if (!expected) throw new Error('TOKEN script property is not set');
    if (body.token !== expected) return json_({ ok: false, error: 'Invalid token' });
    if (body.append) return append_(body, lock);

    const row = Number(body.row);
    const column = Number(body.column);
    if (!Number.isInteger(row) || row <= HEADER_ROW) throw new Error('Bad row');
    if (!Number.isInteger(column) || column < 1) throw new Error('Bad column');

    lock.waitLock(10000);
    const sheet = getSheet_(body.sheet);
    const lastCol = sheet.getLastColumn();
    if (row > sheet.getLastRow() || column > lastCol) throw new Error('Out of range');

    const headers = sheet.getRange(HEADER_ROW, 1, 1, lastCol).getValues()[0];

    // Make sure the column is the one the app thinks it is.
    if (String(headers[column - 1]) !== String(body.header)) {
      throw new Error('Column mismatch: expected "' + body.header +
        '", found "' + headers[column - 1] + '". Reload the app.');
    }

    // Make sure the row still holds the same card (guards against re-sorting).
    const nameCol = headers.indexOf(NAME_HEADER) + 1;
    if (nameCol < 1) throw new Error('No "' + NAME_HEADER + '" column');
    const actualName = String(sheet.getRange(row, nameCol).getValue());
    if (actualName !== String(body.name)) {
      throw new Error('Row mismatch: row ' + row + ' is "' + actualName +
        '", not "' + body.name + '". Reload the app.');
    }

    const cell = sheet.getRange(row, column);
    if (cell.getFormula()) {
      throw new Error('That cell holds a formula; edit it in the sheet instead.');
    }

    let value = body.value;
    if (value === null || value === undefined) value = '';
    cell.setValue(value);
    SpreadsheetApp.flush();

    return json_({ ok: true, row, column, value: cell.getValue() });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}
