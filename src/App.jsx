import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadSheet, saveField } from './sheet.js';
import { COLLECTIONS, findCollection, isConfigured } from './collections.js';
import { Toggle } from './controls.jsx';
import CardModal, { slug } from './CardModal.jsx';

// Edit tokens are stored per collection, so each sheet keeps its own password.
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
  owned: 'Owned first',
};

function rarityRank(r) {
  const i = RARITY_ORDER.indexOf(r);
  return i === -1 ? RARITY_ORDER.length : i;
}

function slugFromHash() {
  return decodeURIComponent(window.location.hash.replace(/^#\/?/, '').split('/')[0] || '').toLowerCase();
}

export default function App() {
  const [slugInUrl, setSlugInUrl] = useState(slugFromHash);

  useEffect(() => {
    const onHash = () => setSlugInUrl(slugFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const collection = slugInUrl ? findCollection(slugInUrl) : null;

  useEffect(() => {
    document.title = collection ? collection.title : 'MTG Collections';
  }, [collection]);

  if (!collection) return <Home unknownSlug={slugInUrl} />;
  if (!isConfigured(collection)) return <NotSetUp collection={collection} />;
  // key: switching collections starts from a fresh view (filters, token, data).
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
      </header>
      {unknownSlug && <div className="notice error">No collection called “{unknownSlug}”.</div>}
      <ul className="collection-list">
        {COLLECTIONS.map((c) => (
          <li key={c.slug}>
            <a href={`#/${c.slug}`}>
              <strong>{c.icon ? `${c.icon} ` : ''}{c.title}</strong>
              <span>{isConfigured(c) ? `#/${c.slug}` : 'Not set up yet'}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NotSetUp({ collection }) {
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <a className="logo" href="#/" aria-label="All collections">{collection.icon || '🃏'}</a>
          <h1>{collection.title}</h1>
        </div>
      </header>
      <div className="notice">
        This collection isn't connected to a sheet yet. Add its <code>sheetId</code> and{' '}
        <code>appsScriptUrl</code> in <code>src/collections.js</code>.
      </div>
    </div>
  );
}

function CollectionView({ collection }) {
  const TOKEN_KEY = tokenKey(collection.slug);
  const [sheet, setSheet] = useState({ status: 'loading', cards: [], columns: null, headers: [], readOnly: true, error: '' });
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || '');
  const [showUnlock, setShowUnlock] = useState(false);
  const [search, setSearch] = useState('');
  const [series, setSeries] = useState('');
  const [rarity, setRarity] = useState('');
  const [ownership, setOwnership] = useState('all');
  const [sort, setSort] = useState({ key: 'sheet', dir: 1 });
  const [selectedId, setSelectedId] = useState(null);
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
      setSheet({ status: 'ready', error: '', ...result });
    } catch (err) {
      setSheet((s) => ({ ...s, status: 'error', error: err.message }));
    }
  }, [collection]);

  useEffect(() => { reload(); }, [reload]);

  const canEdit = !sheet.readOnly && Boolean(token);

  const setCardField = (id, key, value) =>
    setSheet((s) => ({ ...s, cards: s.cards.map((c) => (c.id === id ? { ...c, [key]: value } : c)) }));

  const updateCard = useCallback(async (card, key, value) => {
    if (sheet.readOnly) {
      toast('Read-only: add this collection\'s Apps Script URL in src/collections.js to enable editing.');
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

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = sheet.cards.filter((c) =>
      (!q || c.name.toLowerCase().includes(q) || c.number.toLowerCase().includes(q)) &&
      (!series || c.series === series) &&
      (!rarity || c.rarity === rarity) &&
      (ownership === 'all' || (ownership === 'owned' ? c.owned : !c.owned)),
    );
    const cmp = SORTS[sort.key];
    return list.sort((a, b) => cmp(a, b) * sort.dir);
  }, [sheet.cards, search, series, rarity, ownership, sort]);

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
          <button className="ghost" onClick={reload} disabled={sheet.status === 'loading' || sheet.status === 'refreshing'}>
            {sheet.status === 'refreshing' ? 'Refreshing…' : '↻ Refresh'}
          </button>
          {sheet.status === 'loading' || (sheet.status === 'error' && !total) ? null : sheet.readOnly ? (
            <span className="badge" title="Add this collection's Apps Script URL in src/collections.js to enable editing">Read-only</span>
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
        <div className="segmented" role="group" aria-label="Ownership">
          {['all', 'owned', 'missing'].map((o) => (
            <button key={o} className={ownership === o ? 'active' : ''} onClick={() => setOwnership(o)}>
              {o[0].toUpperCase() + o.slice(1)}
            </button>
          ))}
        </div>
        <div className="sort-control">
          <select
            value={sort.key}
            onChange={(e) => setSort({ key: e.target.value, dir: 1 })}
            aria-label="Sort by"
          >
            {Object.entries(SORT_LABELS).map(([k, label]) => (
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
                <SortHeader k="rarity" className="col-rarity">Rarity</SortHeader>
                <SortHeader k="number" className="col-number">Card #</SortHeader>
                <SortHeader k="series" className="col-series">Series</SortHeader>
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
                  <td>
                    <button className="card-name" onClick={() => setSelectedId(card.id)}>{card.name}</button>
                    <span className="mobile-meta">
                      <span className="mono">#{card.number}</span>
                      {card.series && <span className="meta-sep" aria-hidden="true">·</span>}
                      {card.series}
                    </span>
                  </td>
                  <td className="col-rarity"><span className={`rarity-badge r-${slug(card.rarity)}`}>{card.rarity}</span></td>
                  <td className="col-number mono">{card.number}</td>
                  <td className="col-series">{card.series}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr><td colSpan={5} className="empty">No cards match these filters.</td></tr>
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
          canEdit={canEdit}
          pending={pending}
          onUpdate={updateCard}
          onClose={() => setSelectedId(null)}
        />
      )}

      {/* A modal dialog sits above everything, so toasts render inside it while it's open. */}
      {!selected && toastList}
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
