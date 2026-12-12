# MTG Collections

A React front end for Google Sheets that track Magic: The Gathering collections.
Each sheet is a database: the app reads it and writes changes back through a small
Google Apps Script web app bound to that sheet. Card images and details come from
[Scryfall](https://scryfall.com/docs/api). Hosted free on GitHub Pages.

Each collection has its own URL, listed in [`src/collections.js`](src/collections.js):

- `https://mtreanor.com/tom-mtg-trek/#/tom`
- `https://mtreanor.com/tom-mtg-trek/#/mike`
- `https://mtreanor.com/tom-mtg-trek/` lists them all

```
React app (GitHub Pages)
  ├─ GET  → Apps Script → all rows as JSON
  ├─ POST → Apps Script → writes one cell (needs the edit token)
  └─ GET  → Scryfall    → card image and details
```

A collection with a `sheetId` but no `appsScriptUrl` loads the sheet's public CSV export
and runs read-only.

## Adding a collection

1. Copy an existing sheet (**File → Make a copy**). This keeps the header row and the
   Apps Script. Replace the rows with your cards; keep the headers exactly as they are.
2. In the copy, do steps 3–7 below (set its own `TOKEN`, deploy, copy the `/exec` URL).
3. Add an entry to `COLLECTIONS` in `src/collections.js` with a `slug` (the URL name),
   `title`, `sheetId` (from the sheet's URL) and `appsScriptUrl`, then push.

### Several collections in one spreadsheet

A collection can also be a **tab** in an existing spreadsheet: give its entry a `tab`
(the tab's exact name) and reuse that spreadsheet's `sheetId` and `appsScriptUrl`.
This needs the current `apps-script/Code.gs`, which serves the tab named in the request.
(An older script ignores it; the app then refuses to load rather than show the wrong tab.)

### Building a checklist for a set

`scripts/build-set-csv.mjs` writes every card of one or more sets, from Scryfall, as a
CSV in the sheet's column layout:

```bash
node scripts/build-set-csv.mjs exports/tmnt.csv tmt tmc pza atmt ttmt ttmc ftmc
```

Import it with **File → Import → Upload → Insert new sheet(s)**, rename the tab, then
select the first four columns' data and choose **Insert → Checkbox**.

Each collection has its own `TOKEN`, stored separately in the browser, so one person's
password doesn't unlock another's sheet. The script runs as whoever deploys it, and they
need edit access to that sheet.

## 1. Set up the Apps Script (in Google Sheets)

1. Open the sheet → **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs) and save.
3. **Project Settings (gear) → Script properties → Add script property**:
   `TOKEN` = a password you choose.
4. **Deploy → New deployment → Web app**. Execute as **Me**, Who has access **Anyone**. Deploy.
5. Authorize when asked. On "Google hasn't verified this app", choose
   **Advanced → Go to (project) (unsafe) → Allow** (it's your own script).
6. Copy the **Web app URL** (ends in `/exec`) into that collection's `appsScriptUrl` in `src/collections.js`.
7. Check it: opening the URL in a browser should show JSON starting with `{"ok":true`.

After changing the script later: **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**
(keeps the same URL).

### Security

The `/exec` URL is visible in the public site's JavaScript, so anyone can *read* the sheet
through it (it's link-shared already). Writes need the `TOKEN`, which you type into the app's
**Unlock editing** box; it's stored only in that browser's localStorage, never in the repo.
To revoke access, change the `TOKEN` script property.

The script refuses to write if the column header or the card name in that row doesn't match
what the app expects (e.g. you re-sorted the sheet; just hit Refresh), and it won't overwrite
cells that contain formulas.

## 2. Run locally

```bash
npm install
npm run dev
```

## 3. Deploy to GitHub Pages

1. Push this folder to a GitHub repo on the `main` branch.
2. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Every push to `main` builds and deploys via `.github/workflows/deploy.yml`.
   The site is at `https://<user>.github.io/<repo>/`.

## Sheet columns

The app finds columns by header name (first row), so you can reorder columns freely,
but renaming a header requires updating `FIELDS` in `src/sheet.js`.

| Header | Used as |
|---|---|
| In Collection | Owned toggle |
| from Collector Booster | Checkbox |
| Reg / Foil (1st) | Owns regular / foil copy |
| Series, Card Number, Name, Mana Cost, Rarity | Card info |
| Reg. / Foil (2nd) | Regular / foil price |
| R / F | 🚫 means that version doesn't exist (disables its toggle and price) |

## Scryfall matching

The code in parentheses at the end of **Series** is the Scryfall set code, so
"Star Trek (TRK)" → `trk` and "Foundations (FDN)" → `fdn`. Tokens (rarity `Token`, or a
`//` number) use the set's token set: `ttrk`, `tfdn`. Card numbers are normalized
(`01 /54` → `1`, `M0001` → `1`, `08 // 26` → `8`). The Star Trek art series is the one
special case: ASTRK → `atrk`, with its unnumbered Commander art cards in `atrc`.
If a lookup misses, the app falls back to a fuzzy name search.
