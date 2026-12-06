# Star Trek MTG Collection

A React front end for a Google Sheet that tracks a Magic: The Gathering Star Trek collection.
The sheet is the database: the app reads it and writes changes back through a small
Google Apps Script web app. Card images and details come from [Scryfall](https://scryfall.com/docs/api).
Hosted free on GitHub Pages.

```
React app (GitHub Pages)
  ├─ GET  → Apps Script → all rows as JSON
  ├─ POST → Apps Script → writes one cell (needs the edit token)
  └─ GET  → Scryfall    → card image and details
```

Until the Apps Script URL is set in `src/config.js`, the app loads the sheet's public CSV
export and runs read-only.

## 1. Set up the Apps Script (in Google Sheets)

1. Open the sheet → **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs) and save.
3. **Project Settings (gear) → Script properties → Add script property**:
   `TOKEN` = a password you choose.
4. **Deploy → New deployment → Web app**. Execute as **Me**, Who has access **Anyone**. Deploy.
5. Authorize when asked. On "Google hasn't verified this app", choose
   **Advanced → Go to (project) (unsafe) → Allow** (it's your own script).
6. Copy the **Web app URL** (ends in `/exec`) into `APPS_SCRIPT_URL` in `src/config.js`.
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

Series codes map to Scryfall sets: TRK → `trk` (tokens → `ttrk`), ASTRK → `atrk`,
SDS → `sds`, TRC → `trc`. Card numbers are normalized (`01 /54` → `1`, `M0001` → `1`,
`08 // 26` → `8`). If a lookup misses, the app falls back to a fuzzy name search.
