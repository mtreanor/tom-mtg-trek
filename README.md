# MTG Collections

A React front end for Google Sheets that track Magic: The Gathering collections.
Each sheet is a database: the app reads it and writes changes back through a small
Google Apps Script web app bound to that sheet. Card images and details come from
[Scryfall](https://scryfall.com/docs/api). Hosted free on GitHub Pages.

Each person has one spreadsheet, and each card set is a tab in it. People and the
supported sets are listed in [`src/collections.js`](src/collections.js):

- `https://mtreanor.com/tom-mtg-trek/#/mike` opens Mike's first available set
- `https://mtreanor.com/tom-mtg-trek/#/mike/startrek` and `#/mike/tmnt` open a set directly
- `https://mtreanor.com/tom-mtg-trek/` lists everyone

A row of buttons at the top switches between the person's sets. A set's button only
appears if the spreadsheet has a tab with that set's exact name (case doesn't matter):

| Set | Tab name |
|---|---|
| Star Trek | `startrek` |
| TMNT | `tmnt` |

```
React app (GitHub Pages)
  ├─ GET  → Apps Script → all rows as JSON
  ├─ POST → Apps Script → writes one cell (needs the edit token)
  └─ GET  → Scryfall    → card image and details
```

## Adding a person

1. Copy an existing spreadsheet (**File → Make a copy**). This keeps the header rows and
   the Apps Script. Keep the tab names (`startrek`, `tmnt`) and the header row exactly
   as they are; delete tabs for sets the person doesn't collect.
2. In the copy, do steps 3–7 below (set its own `TOKEN`, deploy, copy the `/exec` URL).
3. Add an entry to `PEOPLE` in `src/collections.js` with a `slug` (the URL name),
   `name`, `sheetId` (from the sheet's URL) and `appsScriptUrl`, then push.

Each person has their own `TOKEN`, stored separately in the browser, so one person's
password doesn't unlock another's spreadsheet. The script runs as whoever deploys it, and
they need edit access to that spreadsheet.

## Adding a set

1. Add an entry to `SETS` in `src/collections.js`: a `key` (used in the URL), the `tab`
   name, a `label` and an `icon`.
   Optionally add a `wiki` (`name` and `url` of a MediaWiki/Fandom wiki) to show a
   "Look up on …" link in the card window; a `title` function can adjust the search
   term (Star Trek's drops ranks like "Captain").
2. Build the card list. `scripts/build-set-csv.mjs` writes every card of one or more
   Scryfall sets as a CSV in the sheet's column layout:

   ```bash
   node scripts/build-set-csv.mjs exports/tmnt.csv tmt tmc pza atmt ttmt ttmc ftmc
   ```

3. Save the set's card colors, mana costs, types, and the mana each land makes,
   for the Cost and Type columns and the color filter (once; they never change):

   ```bash
   node scripts/build-colors.mjs tmt tmc pza atmt ttmt ttmc ftmc
   ```

   This adds them to `src/data/colors.json`, `src/data/costs.json` and
   `src/data/types.json`; commit all three. Cards missing from them count as colorless and show no cost.

   Then save what each card does (ramp, card draw, removal…) for the deck analysis:

   ```bash
   node scripts/build-roles.mjs tmt tmc pza atmt ttmt ttmc ftmc
   ```

   This adds them to `src/data/roles.json`; commit it.
4. In each spreadsheet that should have the set: **File → Import → Upload → Insert new
   sheet(s)**, rename the new tab to the set's `tab` name, then select the first four
   columns' data and choose **Insert → Checkbox**.

The spreadsheet's Apps Script must be the current `apps-script/Code.gs`, which lists the
tabs and serves the one named in each request. An older script only exposes its first
tab: the site then shows just that tab's set (if it's named like one), and refuses to
load any other rather than show the wrong list.

## Decks and analysis

Each person can keep any number of decks. The deck menu in the filter bar (★ and the
deck's name) picks the **active deck**; a row's star adds the card to it or takes it
out. A filled star means the card is in the active deck, and an outlined colored star
means it's only in others. The menu also makes, renames and deletes decks (deleting
takes the deck's name off its cards; the cards stay). **Deck only** shows only the active
deck's cards, and the card window has a chip for each deck.

Decks live in each tab's `Decks` column as plain text: the names of the decks a card
is in, with copy counts in curly braces, like `Borg {2}, Klingon` (no braces means
1 copy). Deck names need a letter and can't contain commas or braces. A tab that still has the older `Starred` checkbox column
holds one deck, Starred, with copy counts kept in the browser. To move a tab to
decks, rename its `Starred` header to `Decks` and remove the checkboxes (select the
column, then Data → Data validation → Remove all); checked boxes become the Starred
deck.

**Deck settings tab (optional).** A tab named `decks` with the headers `Name`,
`Format` and `Size` in row 1 keeps each deck's format and size, and decks with no
cards yet, in the spreadsheet, so they're the same on every device. The site adds a
row per deck (it needs the latest `apps-script/Code.gs`, which can add rows), fills
in a deck's row when its format or size changes, renames it with the deck, and
clears it when the deck is deleted. When editing is unlocked, decks without a row
get one with that browser's format and size; rows already there aren't changed.
Format is `Commander`, `60-card` or `Limited`. Without the tab, settings and empty
decks stay in the browser.

**Deck Details** opens a window for the active deck that gathers its cards from all of the
person's tabs and shows what matters for balancing it: card count against the deck
size, lands against a suggested count, average mana value, the mana curve, card types,
roles (ramp, card draw, removal, board wipes, counterspells) against typical targets,
and colored mana symbols against the sources that make them. Printings of the same
card share one entry. Pick a deck, a format (Commander, 60-card, Limited) and a deck
size, set how many copies of each card at the bottom (saved to the sheet), then click
**Update**. A card's **×** takes it out of the deck (in every tab) and analyzes
again right away. Changing decks or copies needs editing unlocked. Each deck's format
and size are kept in the `decks` tab if there is one, otherwise in the browser. Roles come from Scryfall's community
card tags (`scripts/build-roles.mjs`); the targets are in `src/analysis.js`.

## Themes

The **Theme** menu at the top right switches the color theme. Each set remembers its own
choice in the browser (Star Trek and TMNT separately; the home pages too):

- **Star Trek:** Deep Space Nine (default), The Next Generation (LCARS)
- **TMNT:** 1987 Cartoon (default), Mirage Comics
- **Every page:** Light, Dark

A theme is a block of CSS variables in `src/themes.css` plus an entry in
`src/themes.jsx`. A set lists its own themes in `src/collections.js` (`themes`, the
first being its default); a new set without any gets Dark and Light.

## Card references

The card window's **References** section links what a card depicts on the set's wiki,
with a one-line summary, and says where its flavor-text quote is from. The website
reads it from a file per set, built once by a script (the site makes no wiki calls):

| Set | Script | Builds |
| --- | --- | --- |
| Star Trek | `scripts/build-startrek-references.mjs` | `src/data/startrek-references.json` |
| TMNT | `scripts/build-tmnt-references.mjs` | `src/data/tmnt-references.json` |

```bash
node scripts/build-startrek-references.mjs
node scripts/build-tmnt-references.mjs
```

Each reads the cards from Scryfall and looks pages up on the wiki at about one
request a second, so a run takes 10 to 15 minutes. It ends by listing the names it
couldn't place.

- **Star Trek:** the shows come from Wizards' card image gallery, saved in
  `scripts/data/startrek-series.json`. Pages come from Memory Alpha.
- **TMNT:** Wizards doesn't tag these cards by series, and TMNTPedia has a page per
  version of most characters. So a card's series comes from its quote: the script
  searches TMNTPedia for the quote, finds the episode or film transcript, and uses
  that episode's series to pick the speaker's and the subject's version
  ("Raphael (1987 TV series)"). Cards without a placed quote link to the list of
  versions.

Corrections go in `scripts/data/startrek-overrides.json` and
`scripts/data/tmnt-overrides.json`, keyed by the name the card shows (`"Kirk"`):
- `page` is the page for every card with that name (`""` for none).
- A show code (`"KEL"`) is the page for that show's cards.
- `also` lists extra pages.

Rerun the script after changing them. Cards without a page fall back to a wiki
search link.

## 1. Set up the Apps Script (in Google Sheets)

1. Open the sheet → **Extensions → Apps Script**.
2. Replace the contents of `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs) and save.
3. **Project Settings (gear) → Script properties → Add script property**:
   `TOKEN` = a password you choose.
4. **Deploy → New deployment → Web app**. Execute as **Me**, Who has access **Anyone**. Deploy.
5. Authorize when asked. On "Google hasn't verified this app", choose
   **Advanced → Go to (project) (unsafe) → Allow** (it's your own script).
6. Copy the **Web app URL** (ends in `/exec`) into that person's `appsScriptUrl` in `src/collections.js`.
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
| Decks (optional) | Plain text: the decks a card is in (see [Decks and analysis](#decks-and-analysis)). Add a `Decks` header in the first empty column on the right of a tab to turn decks on for it; tabs without one (or an older `Starred` checkbox column) show no stars |

## Scryfall matching

The code in parentheses at the end of **Series** is the Scryfall set code, so
"Star Trek (TRK)" → `trk` and "Foundations (FDN)" → `fdn`. Tokens (rarity `Token`, or a
`//` number) use the set's token set: `ttrk`, `tfdn`. Card numbers are normalized
(`01 /54` → `1`, `M0001` → `1`, `08 // 26` → `8`). The Star Trek art series is the one
special case: ASTRK → `atrk`, with its unnumbered Commander art cards in `atrc`.
If a lookup misses, the app falls back to a fuzzy name search.
