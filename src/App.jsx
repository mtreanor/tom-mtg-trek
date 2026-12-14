import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listTabs, loadSheet, saveField } from './sheet.js';
import { PEOPLE, SETS, collectionFor, findPerson, findSet, setsInTabs, wikiLink } from './collections.js';
import { Toggle } from './controls.jsx';
import { DeckPicker, DeckStar } from './DeckMenu.jsx';
import { useDecks } from './useDecks.js';
import { inDeck } from './decks.js';
import CardModal, { slug } from './CardModal.jsx';
import DeckAnalysis from './DeckAnalysis.jsx';
import { COLOR_KEYS, COLOR_NAMES, cardCost, cardInfo, cardType, colorLabel, colorRank, costRank, matchesColors } from './colors.js';
import { Symbols } from './symbols.jsx';
import { ThemeContext, ThemePicker, useTheme } from './themes.jsx';

// Edit tokens are stored per person (one spreadsheet, one password).
const tokenKey = (slug) => `mtg-token:${slug}`;

// Before collections existed, the single (Tom's) sheet stored its token here.
const LEGACY_TOKEN_KEY = 'mtg-trek-token';
const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
if (legacy !== null) {
  if (!localStorage.getItem(tokenKey('tom'))) localStorage.setItem(tokenKey('tom'), legacy);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
}
const RARITY_ORDER = ['Common', 'Uncommon', 'Rare', 'Mythic Rare', 'Special', 'Basic Land', 'Token'];

const naturalCompare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;

const SORTS = {
  sheet: (a, b) => a.row - b.row,
  owned: (a, b) => Number(b.owned) - Number(a.owned) || a.row - b.row,
  name: (a, b) => naturalCompare(a.name, b.name),
  rarity: (a, b) => rarityRank(a.rarity) - rarityRank(b.rarity) || naturalCompare(a.name, b.name),
  number: (a, b) => numberKey(a.number) - numberKey(b.number) || naturalCompare(a.number, b.number) || naturalCompare(a.series, b.series),
  series: (a, b) => naturalCompare(a.series, b.series) || a.row - b.row,
  color: (a, b) => (colorRank(a) - colorRank(b) || 0) || naturalCompare(a.name, b.name),
  // starred: the active deck first; see CollectionView.
  cost: (a, b) => costRank(a) - costRank(b) || colorRank(a) - colorRank(b) || naturalCompare(a.name, b.name),
  type: (a, b) => (cardType(a)?.rank ?? 99) - (cardType(b)?.rank ?? 99) || naturalCompare(cardType(a)?.main || '', cardType(b)?.main || '') || naturalCompare(a.name, b.name),
};

// Numeric part of a card number: "01 /54" -> 1, "M0001" -> 1, "1701D" -> 1701.
// Cards without a number sort last.
function numberKey(n) {
  const m = /\d+/.exec(n || '');
  return m ? parseInt(m[0], 10) : Number.MAX_SAFE_INTEGER;
}

const SORT_LABELS = {
  sheet: 'Sheet order',
  number: 'Card #',
  name: 'Name',
  rarity: 'Rarity',
  series: 'Series',
  cost: 'Cost',
  type: 'Type',
  color: 'Color',
  owned: 'Owned first',
  starred: 'In deck first',
};

function rarityRank(r) {
  const i = RARITY_ORDER.indexOf(r);
  return i === -1 ? RARITY_ORDER.length : i;
}

function routeFromHash() {
  const [person = '', set = ''] = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''))
    .toLowerCase().split('/');
  return { personSlug: person, setKey: set };
}

// Tab names seen per person, so the set buttons stay put while switching sets.
const tabsCache = new Map();

const DEFAULT_FILTERS = { series: '', rarity: '', colors: COLOR_KEYS, ownership: 'all', starred: false, sort: { key: 'sheet', dir: 1 } };

// Saved before Land existed, every box checked meant everything: keep it so.
function savedColors(list) {
  const all = list.length === COLOR_KEYS.length - 1 && !list.includes('L');
  return all ? COLOR_KEYS : COLOR_KEYS.filter((c) => list.includes(c));
}

function loadFilters(key) {
  try {
    const f = JSON.parse(localStorage.getItem(key)) || {};
    return {
      series: typeof f.series === 'string' ? f.series : DEFAULT_FILTERS.series,
      rarity: typeof f.rarity === 'string' ? f.rarity : DEFAULT_FILTERS.rarity,
      colors: Array.isArray(f.colors) ? savedColors(f.colors) : DEFAULT_FILTERS.colors,
      ownership: ['all', 'owned', 'missing'].includes(f.ownership) ? f.ownership : DEFAULT_FILTERS.ownership,
      starred: f.starred === true, // only the active deck's cards
      sort: f.sort && Object.hasOwn(SORTS, f.sort.key) && (f.sort.dir === 1 || f.sort.dir === -1) ? f.sort : DEFAULT_FILTERS.sort,
    };
  } catch {
    return DEFAULT_FILTERS;
  }
}

export default function App() {
  const [route, setRoute] = useState(routeFromHash);
  const routeSet = route.setKey ? findSet(route.setKey) : null;
  const theme = useTheme(routeSet);
  return (
    <ThemeContext.Provider value={theme}>
      <Routes route={route} setRoute={setRoute} />
    </ThemeContext.Provider>
  );
}

function Routes({ route, setRoute }) {

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const { personSlug, setKey } = route;
  const person = findPerson(personSlug);
  const set = setKey ? findSet(setKey) : null;

  // Old links like #/mike-tmnt -> #/mike/tmnt
  const legacy = !person && /^([a-z0-9]+)-([a-z0-9]+)$/.exec(personSlug);
  const legacyTarget = legacy && findPerson(legacy[1]) && findSet(legacy[2]) ? `#/${legacy[1]}/${legacy[2]}` : null;
  useEffect(() => {
    if (legacyTarget) window.location.replace(legacyTarget);
  }, [legacyTarget]);

  const collection = useMemo(() => (person && set ? collectionFor(person, set) : null), [person, set]);

  useEffect(() => {
    document.title = collection ? collection.title : person ? `${person.name}'s Collections` : 'MTG Collections';
  }, [collection, person]);

  if (legacyTarget) return null;
  if (!person) return <Home unknownSlug={personSlug} />;
  if (!setKey) return <PersonLanding person={person} />;
  if (!set) {
    return (
      <PersonShell person={person} title={`${person.name}'s Collections`}>
        <div className="notice error">The site doesn't support a set called “{setKey}”.</div>
      </PersonShell>
    );
  }
  // key: switching sets starts from a fresh view (filters, data).
  return <CollectionView key={collection.slug} collection={collection} />;
}

function Home({ unknownSlug }) {
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden="true">🃏</span>
          <h1>MTG Collections</h1>
        </div>
        <div className="actions"><ThemePicker /></div>
      </header>
      {unknownSlug && <div className="notice error">No one called “{unknownSlug}” here.</div>}
      <ul className="collection-list">
        {PEOPLE.map((p) => (
          <li key={p.slug}>
            <a href={`#/${p.slug}`}>
              <strong>{p.name}'s Collections</strong>
              <span>#/{p.slug}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Buttons for the person's sets that have a tab in their spreadsheet.
function SetButtons({ person, tabs, current }) {
  const sets = setsInTabs(tabs);
  if (!sets.length) return null;
  return (
    <nav className="set-buttons" aria-label="Card sets">
      {sets.map((s) => (
        <a
          key={s.key}
          href={`#/${person.slug}/${s.key}`}
          className={s.key === current ? 'active' : ''}
          aria-current={s.key === current ? 'page' : undefined}
        >
          <span aria-hidden="true">{s.icon}</span> {s.label}
        </a>
      ))}
    </nav>
  );
}

function PersonShell({ person, title, tabs, children }) {
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <a className="logo" href="#/" aria-label="Everyone's collections" title="Everyone's collections">🃏</a>
          <h1>{title}</h1>
        </div>
        <div className="actions"><ThemePicker /></div>
      </header>
      <SetButtons person={person} tabs={tabs ?? tabsCache.get(person.slug)} />
      {children}
    </div>
  );
}

// #/<person>: find which sets their spreadsheet has and open the first.
function PersonLanding({ person }) {
  const [state, setState] = useState({ status: 'loading', tabs: tabsCache.get(person.slug) || null, error: '' });

  useEffect(() => {
    let cancelled = false;
    listTabs(person)
      .then((tabs) => {
        if (cancelled) return;
        tabsCache.set(person.slug, tabs);
        const first = setsInTabs(tabs)[0];
        if (first) window.location.replace(`#/${person.slug}/${first.key}`);
        else setState({ status: 'ready', tabs, error: '' });
      })
      .catch((err) => !cancelled && setState({ status: 'error', tabs: null, error: err.message }));
    return () => { cancelled = true; };
  }, [person]);

  return (
    <PersonShell person={person} title={`${person.name}'s Collections`} tabs={state.tabs}>
      {state.status === 'loading' && <div className="notice">Loading…</div>}
      {state.status === 'error' && <div className="notice error">Couldn't reach {person.name}'s spreadsheet: {state.error}</div>}
      {state.status === 'ready' && (
        <div className="notice">
          {person.name}'s spreadsheet has no tab for a supported set. Name a tab{' '}
          {SETS.map((s, i) => (
            <span key={s.key}>{i ? ' or ' : ''}<code>{s.tab}</code></span>
          ))}
          {state.tabs?.length ? <> (it has: {state.tabs.map((t) => `“${t}”`).join(', ')})</> : null}.
        </div>
      )}
    </PersonShell>
  );
}

function CollectionView({ collection }) {
  const { person, set } = collection;
  const TOKEN_KEY = tokenKey(person.slug);
  const [tabs, setTabs] = useState(() => tabsCache.get(person.slug) || null);
  // complete: the script listed every tab. Otherwise (older script) add what we saw.
  const rememberTabs = useCallback((t, complete) => {
    if (!t) return;
    const known = complete ? t : [...new Set([...(tabsCache.get(person.slug) || []), ...t])];
    tabsCache.set(person.slug, known);
    setTabs(known);
  }, [person.slug]);
  const [sheet, setSheet] = useState({ status: 'loading', cards: [], columns: null, headers: [], readOnly: true, error: '' });
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || '');
  const [showUnlock, setShowUnlock] = useState(false);
  const [search, setSearch] = useState('');
  // Filters and sort are remembered per collection, in this browser.
  const FILTERS_KEY = `mtg-filters:${collection.slug}`;
  const [saved] = useState(() => loadFilters(FILTERS_KEY));
  const [series, setSeries] = useState(saved.series);
  const [rarity, setRarity] = useState(saved.rarity);
  const [colors, setColors] = useState(saved.colors);
  const [ownership, setOwnership] = useState(saved.ownership);
  const [starredOnly, setStarredOnly] = useState(saved.starred);
  const [sort, setSort] = useState(saved.sort);
  useEffect(() => {
    localStorage.setItem(FILTERS_KEY, JSON.stringify({ series, rarity, colors, ownership, starred: starredOnly, sort }));
  }, [FILTERS_KEY, series, rarity, colors, ownership, starredOnly, sort]);
  const [selectedId, setSelectedId] = useState(null);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [pending, setPending] = useState(() => new Set());
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);

  const toast = useCallback((message, kind = 'error') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const reload = useCallback(async () => {
    setSheet((s) => ({ ...s, status: s.cards.length ? 'refreshing' : 'loading', error: '' }));
    try {
      const result = await loadSheet(collection);
      rememberTabs(result.tabs, result.tabsComplete);
      setSheet({ status: 'ready', error: '', ...result });
    } catch (err) {
      rememberTabs(err.tabs, Boolean(err.tabs && err.tabs.length > 1));
      const missing = err.tabs && !setsInTabs(err.tabs).includes(set);
      const message = missing
        ? `${person.name}'s spreadsheet has no “${set.tab}” tab. Rename or add a tab called “${set.tab}”.`
        : err.message;
      setSheet((s) => ({ ...s, status: 'error', error: message }));
    }
  }, [collection, person, set, rememberTabs]);

  useEffect(() => { reload(); }, [reload]);

  const canEdit = !sheet.readOnly && Boolean(token);
  const [refreshKey, setRefreshKey] = useState(0);
  const askUnlock = useCallback(() => {
    if (sheet.readOnly) toast('Read-only: add this person\'s Apps Script URL in src/collections.js to enable editing.');
    else { setShowUnlock(true); toast('Unlock editing (top right) to change decks.', 'info'); }
  }, [sheet.readOnly, toast]);
  const tokenRejected = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken('');
    setShowUnlock(true);
    toast('That token was rejected. Enter it again.');
  }, [TOKEN_KEY, toast]);
  // Decks show on tabs with a "Decks" (or older "Starred") column.
  const decks = useDecks({
    person, set, tabs, sheet, setSheet, token, canEdit, refreshKey, toast,
    onLocked: askUnlock, onTokenRejected: tokenRejected,
  });
  const hasStars = decks.hasDecks;
  const deck = decks.active;

  const setCardField = (id, key, value) =>
    setSheet((s) => ({ ...s, cards: s.cards.map((c) => (c.id === id ? { ...c, [key]: value } : c)) }));

  const updateCard = useCallback(async (card, key, value) => {
    if (sheet.readOnly) {
      toast('Read-only: add this person\'s Apps Script URL in src/collections.js to enable editing.');
      return;
    }
    if (!token) {
      setShowUnlock(true);
      return;
    }
    const pendingKey = `${card.id}:${key}`;
    const previous = card[key];
    setCardField(card.id, key, value);
    setPending((p) => new Set(p).add(pendingKey));
    try {
      await saveField({ collection, card, key, value, token, columns: sheet.columns, headers: sheet.headers });
    } catch (err) {
      setCardField(card.id, key, previous);
      if (/invalid token/i.test(err.message)) {
        localStorage.removeItem(TOKEN_KEY);
        setToken('');
        setShowUnlock(true);
        toast('That token was rejected. Enter it again.');
      } else {
        toast(`Couldn't save ${card.name}: ${err.message}`);
      }
    } finally {
      setPending((p) => {
        const next = new Set(p);
        next.delete(pendingKey);
        return next;
      });
    }
  }, [collection, TOKEN_KEY, sheet.readOnly, sheet.columns, sheet.headers, token, toast]);

  const seriesOptions = useMemo(
    () => [...new Set(sheet.cards.map((c) => c.series))].filter(Boolean).sort(naturalCompare),
    [sheet.cards],
  );
  const rarityOptions = useMemo(
    () => [...new Set(sheet.cards.map((c) => c.rarity))].filter(Boolean).sort((a, b) => rarityRank(a) - rarityRank(b)),
    [sheet.cards],
  );
  // A remembered series or rarity the sheet no longer has would hide every card.
  useEffect(() => {
    if (sheet.status !== 'ready') return;
    if (series && !seriesOptions.includes(series)) setSeries('');
    if (rarity && !rarityOptions.includes(rarity)) setRarity('');
  }, [sheet.status, seriesOptions, rarityOptions, series, rarity]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = sheet.cards.filter((c) =>
      (!q || c.name.toLowerCase().includes(q) || c.number.toLowerCase().includes(q)) &&
      (!series || c.series === series) &&
      (!rarity || c.rarity === rarity) &&
      (colors.length === COLOR_KEYS.length || matchesColors(c, colors)) &&
      (ownership === 'all' || (ownership === 'owned' ? c.owned : !c.owned)) &&
      (!starredOnly || !hasStars || inDeck(c, deck)),
    );
    const cmp = sort.key === 'starred'
      ? (a, b) => Number(inDeck(b, deck)) - Number(inDeck(a, deck)) || a.row - b.row
      : SORTS[sort.key];
    return list.sort((a, b) => cmp(a, b) * sort.dir);
  }, [sheet.cards, search, series, rarity, colors, ownership, starredOnly, hasStars, sort, deck]);

  const ownedCount = sheet.cards.filter((c) => c.owned).length;
  const total = sheet.cards.length;
  const selected = sheet.cards.find((c) => c.id === selectedId) || null;

  const toastList = (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.message}</div>)}
    </div>
  );

  const sortBy = (key) =>
    setSort((s) => (s.key === key ? { key, dir: -s.dir } : { key, dir: 1 }));

  const SortHeader = ({ k, children, className }) => (
    <th className={className} aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button className="sort" onClick={() => sortBy(k)}>
        {children}
        <span className="sort-arrow">{sort.key === k ? (sort.dir === 1 ? '▲' : '▼') : ''}</span>
      </button>
    </th>
  );

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <a className="logo" href="#/" aria-label="All collections" title="All collections">{collection.icon || '🃏'}</a>
          <div>
            <h1>{collection.title}</h1>
            <p className="subtitle">
              {sheet.status === 'loading' ? 'Loading sheet…' : `${ownedCount} of ${total} owned`}
              {total > 0 && <span className="progress"><span style={{ width: `${(ownedCount / total) * 100}%` }} /></span>}
            </p>
          </div>
        </div>
        <div className="actions">
          <ThemePicker />
          <button className="ghost" onClick={() => { reload(); setRefreshKey((n) => n + 1); }} disabled={sheet.status === 'loading' || sheet.status === 'refreshing'}>
            {sheet.status === 'refreshing' ? 'Refreshing…' : '↻ Refresh'}
          </button>
          {sheet.status === 'loading' || (sheet.status === 'error' && !total) ? null : sheet.readOnly ? (
            <span className="badge" title="Add this person's Apps Script URL in src/collections.js to enable editing">Read-only</span>
          ) : token ? (
            <button className="ghost" onClick={() => { localStorage.removeItem(TOKEN_KEY); setToken(''); }}>🔓 Lock</button>
          ) : (
            <button className="primary" onClick={() => setShowUnlock((v) => !v)}>🔒 Unlock editing</button>
          )}
          {showUnlock && !token && !sheet.readOnly && (
            <UnlockForm
              onCancel={() => setShowUnlock(false)}
              onSave={(t) => { localStorage.setItem(TOKEN_KEY, t); setToken(t); setShowUnlock(false); }}
            />
          )}
        </div>
      </header>

      <SetButtons person={person} tabs={tabs} current={set.key} />

      <section className="filters">
        <input
          type="search"
          placeholder="Search name or number…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search"
        />
        <select value={series} onChange={(e) => setSeries(e.target.value)} aria-label="Series">
          <option value="">All series</option>
          {seriesOptions.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select value={rarity} onChange={(e) => setRarity(e.target.value)} aria-label="Rarity">
          <option value="">All rarities</option>
          {rarityOptions.map((r) => <option key={r}>{r}</option>)}
        </select>
        <ColorFilter selected={colors} onChange={setColors} />
        <div className="segmented" role="group" aria-label="Ownership">
          {['all', 'owned', 'missing'].map((o) => (
            <button key={o} className={ownership === o ? 'active' : ''} onClick={() => setOwnership(o)}>
              {o[0].toUpperCase() + o.slice(1)}
            </button>
          ))}
        </div>
        {hasStars && sheet.status !== 'loading' && (
          <div className="deck-controls">
            <DeckPicker decks={decks} />
            <div className="segmented" role="group" aria-label={`Only ${deck}`}>
              <button className={starredOnly ? 'active' : ''} aria-pressed={starredOnly} onClick={() => setStarredOnly((v) => !v)} title={`Show only the cards in ${deck}`}>
                Deck only
              </button>
            </div>
            <button className="ghost analyze-button" onClick={() => setShowAnalysis(true)}>Deck Details</button>
          </div>
        )}
        <div className="sort-control">
          <select
            value={sort.key}
            onChange={(e) => setSort({ key: e.target.value, dir: 1 })}
            aria-label="Sort by"
          >
            {Object.entries(SORT_LABELS).filter(([k]) => k !== 'starred' || hasStars).map(([k, label]) => (
              <option key={k} value={k}>Sort: {label}</option>
            ))}
          </select>
          <button
            className="dir"
            onClick={() => setSort((s) => ({ ...s, dir: -s.dir }))}
            aria-label={sort.dir === 1 ? 'Ascending; switch to descending' : 'Descending; switch to ascending'}
            title={sort.dir === 1 ? 'Ascending' : 'Descending'}
          >
            {sort.dir === 1 ? '↑' : '↓'}
          </button>
        </div>
        <span className="count">{visible.length} shown</span>
      </section>

      {sheet.status === 'error' && (
        <div className="notice error">
          Couldn't load the sheet: {sheet.error} <button className="ghost" onClick={reload}>Try again</button>
        </div>
      )}

      {sheet.status === 'loading' ? (
        <div className="notice">Loading cards…</div>
      ) : sheet.status === 'error' && !total ? null : (
        <div className="table-wrap">
          <table className="cards">
            <thead>
              <tr>
                <SortHeader k="owned" className="col-owned">Have</SortHeader>
                <SortHeader k="name">Name</SortHeader>
                <SortHeader k="cost" className="col-cost">Cost</SortHeader>
                <SortHeader k="type" className="col-type">Type</SortHeader>
                <SortHeader k="rarity" className="col-rarity">Rarity</SortHeader>
                <SortHeader k="number" className="col-number">Card #</SortHeader>
                <SortHeader k="series" className="col-series">Series</SortHeader>
                {hasStars && <SortHeader k="starred" className="col-star"><span className="star-head" title={`Add cards to ${deck}`}>Add to Deck</span></SortHeader>}
              </tr>
            </thead>
            <tbody>
              {visible.map((card) => (
                <tr key={card.id} className={card.owned ? 'owned' : ''}>
                  <td className="col-owned">
                    <Toggle
                      checked={card.owned}
                      label={`${card.owned ? 'Owned' : 'Not owned'}: ${card.name}`}
                      pending={pending.has(`${card.id}:owned`)}
                      onChange={(v) => updateCard(card, 'owned', v)}
                    />
                  </td>
                  <td className="col-name">
                    <button className="card-name" onClick={() => setSelectedId(card.id)}>{card.name}</button>
                    <span className="mobile-meta">
                      {cardType(card) && <><span className="mobile-type">{cardType(card).main}</span><span className="meta-sep" aria-hidden="true">·</span></>}
                      <span className="mono">#{card.number}</span>
                      {card.series && <span className="meta-series">{card.series}</span>}
                    </span>
                  </td>
                  <td className="col-cost"><CardCost card={card} /></td>
                  <td className="col-type"><CardType card={card} /></td>
                  <td className="col-rarity"><span className={`rarity-badge r-${slug(card.rarity)}`}>{card.rarity}</span></td>
                  <td className="col-number mono">{card.number}</td>
                  <td className="col-series">{card.series}</td>
                  {hasStars && (
                    <td className="col-star">
                      <DeckStar card={card} deck={deck} pending={decks.pending.has(`${set.key}:${card.id}`)} onToggle={() => decks.toggle(set.key, card, deck)} />
                    </td>
                  )}
                </tr>
              ))}
              {visible.length === 0 && (
                <tr><td colSpan={hasStars ? 8 : 7} className="empty">No cards match these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <CardModal
          toasts={toastList}
          key={selected.id}
          card={selected}
          set={set}
          wiki={wikiLink(set, selected)}
          canEdit={canEdit}
          decks={hasStars ? decks : null}
          pending={pending}
          onUpdate={updateCard}
          onClose={() => setSelectedId(null)}
        />
      )}

      {showAnalysis && (
        <DeckAnalysis
          person={person}
          set={set}
          decks={decks}
          canEdit={canEdit}
          pending={pending}
          onUpdate={updateCard}
          onUnlock={() => { setShowAnalysis(false); askUnlock(); }}
          onClose={() => setShowAnalysis(false)}
          toasts={toastList}
        />
      )}

      {/* A modal dialog sits above everything, so toasts render inside it while it's open. */}
      {!selected && !showAnalysis && toastList}
    </div>
  );
}

function UnlockForm({ onSave, onCancel }) {
  const [value, setValue] = useState('');
  return (
    <form
      className="unlock"
      onSubmit={(e) => { e.preventDefault(); if (value.trim()) onSave(value.trim()); }}
    >
      <label htmlFor="token">Edit token</label>
      <input id="token" type="password" autoFocus value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" />
      <p className="hint">The TOKEN script property. Saved in this browser only.</p>
      <div className="row">
        <button type="button" className="ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary">Unlock</button>
      </div>
    </form>
  );
}

// A dropdown of color checkboxes. A card shows when it has any checked color,
// so a red-green card shows when either red or green is checked.
function ColorFilter({ selected, onChange }) {
  const ref = useRef(null);
  useEffect(() => {
    const closeOutside = (e) => {
      if (ref.current?.open && !ref.current.contains(e.target)) ref.current.open = false;
    };
    document.addEventListener('click', closeOutside);
    return () => document.removeEventListener('click', closeOutside);
  }, []);
  const toggle = (c) =>
    onChange(selected.includes(c) ? selected.filter((x) => x !== c) : COLOR_KEYS.filter((x) => x === c || selected.includes(x)));
  const summary = selected.length === COLOR_KEYS.length ? 'All colors'
    : selected.length === 0 ? 'No colors'
    : selected.map((c) => <ColorIcon key={c} c={c} />);
  return (
    <details className="color-filter" ref={ref}>
      <summary aria-label="Colors">{summary}</summary>
      <div className="color-menu">
        <div className="color-all">
          <button type="button" className="ghost" onClick={() => onChange(COLOR_KEYS)}>All</button>
          <button type="button" className="ghost" onClick={() => onChange([])}>None</button>
        </div>
        {COLOR_KEYS.map((c) => (
          <label key={c}>
            <input type="checkbox" checked={selected.includes(c)} onChange={() => toggle(c)} />
            <ColorIcon c={c} /> {COLOR_NAMES[c]}
          </label>
        ))}
        <p className="hint">Multicolor cards show when any of their colors is checked, and lands when they make that color's mana.</p>
      </div>
    </details>
  );
}

// A color's mana symbol; lands, which have none, get a landscape icon.
function ColorIcon({ c }) {
  return c === 'L' ? <span className="land-icon" aria-hidden="true">🏞️</span> : <Symbols text={`{${c}}`} />;
}

// Mana symbols for a card's colors (the colorless symbol when it has none).
// Lands show the mana they make, muted, since that isn't their color.
function CardType({ card }) {
  const t = cardType(card);
  return t ? <span className="card-type" title={t.line}>{t.main}</span> : null;
}

// The mana cost; a land, which has none, shows the mana it makes instead.
function CardCost({ card }) {
  const c = cardCost(card);
  if (!c) return cardInfo(card).land ? <CardColors card={card} /> : null;
  const label = `Mana cost ${c.cost} (mana value ${c.value})`;
  return <span className="card-cost" title={label} aria-label={label}><Symbols text={c.cost} /></span>;
}

function CardColors({ card }) {
  const { colors, land, mana } = cardInfo(card);
  const label = colorLabel(card);
  return (
    <span className={`card-colors${land ? ' land' : ''}`} title={label} aria-label={label}>
      {land && <span className="land-icon" aria-hidden="true">🏞️</span>}
      <Symbols text={[...(land ? mana : colors || 'C')].map((c) => `{${c}}`).join('')} />
    </span>
  );
}
