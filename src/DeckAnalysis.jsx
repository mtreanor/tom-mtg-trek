import { useEffect, useMemo, useRef, useState } from 'react';
import { collectionFor, setsInTabs, wikiLink } from './collections.js';
import { loadSheet, saveField } from './sheet.js';
import { COLOR_NAMES, cardCost, cardType } from './colors.js';
import { CURVE, FORMATS, ROLES, analyze, cardRoles, deckName, playable, roleLabels } from './analysis.js';
import { Symbols } from './symbols.jsx';
import CardModal from './CardModal.jsx';

// Copy counts, format and deck size, per person, in this browser.
const deckKey = (slug) => `mtg-deck:${slug}`;
function loadDeck(slug) {
  try {
    const d = JSON.parse(localStorage.getItem(deckKey(slug))) || {};
    const format = Object.hasOwn(FORMATS, d.format) ? d.format : 'commander';
    const size = Number.isInteger(d.size) && d.size > 0 ? d.size : FORMATS[format].size;
    return { format, size, copies: d.copies && typeof d.copies === 'object' ? d.copies : {} };
  } catch {
    return { format: 'commander', size: 100, copies: {} };
  }
}

// Every starred card from all of a person's tabs, one entry per card name
// (printings of a card share an entry). The current tab's cards come from the
// page, so its newest stars count; the other tabs are loaded here.
function gather(sheets, copies) {
  const byName = new Map();
  const left = [];
  for (const { set, cards } of sheets) {
    for (const card of cards) {
      const name = deckName(card.name);
      if (card.starred) {
        if (!playable(card)) { left.push(card.name); continue; }
        const e = byName.get(name) || { name, card, set, printings: [], owned: false, copies: 1 };
        e.printings.push({ card, set });
        byName.set(name, e);
      }
    }
  }
  // Owned in any printing, starred or not.
  for (const { cards } of sheets) for (const card of cards) {
    const e = byName.get(deckName(card.name));
    if (e && card.owned) e.owned = true;
  }
  const entries = [...byName.values()].map((e) => ({ ...e, copies: copies[e.name] ?? 1 }));
  return { entries, left };
}

export default function DeckAnalysis({ person, tabs, set, cards, canEdit, token, pending, onUpdate, onUnlock, toast, onClose, toasts }) {
  const dialogRef = useRef(null);
  const [deck, setDeck] = useState(() => loadDeck(person.slug));
  useEffect(() => { localStorage.setItem(deckKey(person.slug), JSON.stringify(deck)); }, [person.slug, deck]);

  // The other tabs, loaded once when the window opens.
  const otherSets = useMemo(() => setsInTabs(tabs).filter((s) => s.key !== set.key), [tabs, set.key]);
  const [others, setOthers] = useState({ status: otherSets.length ? 'loading' : 'ready', sheets: [], errors: [] });
  useEffect(() => {
    let cancelled = false;
    Promise.allSettled(otherSets.map((s) => loadSheet(collectionFor(person, s)))).then((results) => {
      if (cancelled) return;
      const sheets = [];
      const errors = [];
      results.forEach((r, i) => (r.status === 'fulfilled'
        ? sheets.push({ set: otherSets[i], cards: r.value.cards, columns: r.value.columns, headers: r.value.headers })
        : errors.push(`${otherSets[i].label}: ${r.reason?.message || 'could not load'}`)));
      setOthers({ status: 'ready', sheets, errors });
    });
    return () => { cancelled = true; };
  }, [person, otherSets]);

  // What the numbers show: taken when the other tabs arrive and on Analyze.
  const [applied, setApplied] = useState(null);
  const starKey = cards.filter((c) => c.starred).map((c) => c.id).join(',');
  const run = () => setApplied({
    ...gather([{ set, cards }, ...others.sheets], deck.copies),
    starKey,
    format: deck.format,
    size: deck.size,
  });
  useEffect(() => { if (others.status === 'ready') run(); }, [others.status]); // eslint-disable-line react-hooks/exhaustive-deps
  // After a card is unstarred, analyze again once the new stars are in.
  const [rerun, setRerun] = useState(0);
  useEffect(() => { if (rerun) run(); }, [rerun, starKey, others.sheets]); // eslint-disable-line react-hooks/exhaustive-deps

  // Unstar every starred printing of a card, in whichever tab it's in.
  const setOtherStar = (setKey, id, value) => setOthers((o) => ({
    ...o,
    sheets: o.sheets.map((sh) => (sh.set.key !== setKey ? sh
      : { ...sh, cards: sh.cards.map((c) => (c.id === id ? { ...c, starred: value } : c)) })),
  }));
  const remove = (entry) => {
    if (!canEdit) { onUnlock(); return; }
    for (const { card, set: s } of entry.printings) {
      if (s.key === set.key) {
        const current = cards.find((c) => c.id === card.id);
        if (current?.starred) onUpdate(current, 'starred', false);
        continue;
      }
      const sheet = others.sheets.find((sh) => sh.set.key === s.key);
      setOtherStar(s.key, card.id, false);
      saveField({ collection: collectionFor(person, s), card, key: 'starred', value: false, token, columns: sheet.columns, headers: sheet.headers })
        .catch((err) => {
          setOtherStar(s.key, card.id, true);
          setRerun((n) => n + 1);
          toast(`Couldn't unstar ${card.name}: ${err.message}`);
        });
    }
    setRerun((n) => n + 1);
  };

  const stats = useMemo(() => applied && analyze(applied.entries, applied), [applied]);
  const stale = applied && (applied.format !== deck.format || applied.size !== deck.size
    || applied.entries.some((e) => (deck.copies[e.name] ?? 1) !== e.copies)
    || applied.starKey !== starKey);

  // Open like the card window: on top of the page, closed by the phone's back gesture.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    if (!window.history.state?.analysis) window.history.pushState({ analysis: true }, '');
    const onPop = () => {
      if (!window.history.state?.analysis && !window.history.state?.cardModal && dialogRef.current?.open) dialogRef.current.close();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const close = () => dialogRef.current?.close();
  // A card window opened from here sits inside this one, and its close and
  // cancel events reach these handlers too: act only on this window's own.
  const handleClose = (e) => {
    if (e.target !== dialogRef.current) return;
    if (window.history.state?.analysis) window.history.back();
    onClose();
  };

  const [open, setOpen] = useState(null); // { card, set } for the card window
  const live = open && open.set.key === set.key ? cards.find((c) => c.id === open.card.id) || open.card : open?.card;

  const setCopies = (name, n) => setDeck((d) => ({ ...d, copies: { ...d.copies, [name]: n } }));
  const setFormat = (format) => setDeck((d) => ({ ...d, format, size: FORMATS[format].size }));
  const multiSet = otherSets.length > 0;

  return (
    <dialog
      ref={dialogRef}
      className="modal analysis"
      onClose={handleClose}
      onCancel={(e) => { if (e.target === dialogRef.current && document.activeElement?.tagName === 'INPUT') e.preventDefault(); }}
      onClick={(e) => { if (e.target === dialogRef.current) close(); }}
    >
      <div className="analysis-body">
        <button className="close" aria-label="Close" onClick={close}>×</button>
        <h2>★ {person.name}'s starred cards</h2>
        <p className="eyebrow">
          From {multiSet ? `all of ${person.name}'s sets` : set.label}. Set how many copies of each card at the bottom, then Analyze.
        </p>

        <div className="analysis-controls">
          <label>
            <span>Format</span>
            <select value={deck.format} onChange={(e) => setFormat(e.target.value)}>
              {Object.entries(FORMATS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
            </select>
          </label>
          <label>
            <span>Deck size</span>
            <input
              type="number" min="1" max="250" inputMode="numeric" value={deck.size}
              onChange={(e) => {
                const n = Math.max(1, Math.min(250, Math.round(Number(e.target.value)) || 1));
                setDeck((d) => ({ ...d, size: n }));
              }}
            />
          </label>
          <button className={`primary${stale ? ' attention' : ''}`} onClick={run} disabled={others.status !== 'ready'}>
            Analyze
          </button>
          {stale && <span className="hint">Changes not analyzed yet</span>}
        </div>

        {others.errors.map((e) => <div key={e} className="notice error">Couldn't load {e}</div>)}
        {!stats && <div className="notice">Loading {otherSets.map((s) => s.label).join(' and ')}…</div>}
        {stats && stats.uniqueCards === 0 && (
          <div className="notice">No starred cards yet. Star cards with ☆ in the list, then come back.</div>
        )}
        {stats && stats.uniqueCards > 0 && <Report stats={stats} left={applied.left} />}

        {applied && applied.entries.length > 0 && (
          <CardList
            entries={applied.entries}
            copies={deck.copies}
            setCopies={setCopies}
            multiSet={multiSet}
            onOpen={(p) => setOpen(p)}
            onRemove={remove}
            canEdit={canEdit}
          />
        )}
      </div>
      <div className="modal-footer">
        <button className="close-bar" onClick={close}>Close</button>
      </div>

      {live && (
        <CardModal
          toasts={toasts}
          key={`${open.set.key}:${live.id}`}
          card={live}
          set={open.set}
          wiki={wikiLink(open.set, live)}
          canEdit={open.set.key === set.key && canEdit}
          hasStars={open.set.key === set.key}
          pending={pending}
          onUpdate={onUpdate}
          onClose={() => setOpen(null)}
        />
      )}
    </dialog>
  );
}

function Stat({ label, value, note, warn }) {
  return (
    <div className={`stat${warn ? ' warn' : ''}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}

function Report({ stats, left }) {
  const s = stats;
  const open = s.size - s.total;
  const maxBar = Math.max(1, ...s.curve.map((b) => b.creature + b.other));
  const typeRows = Object.entries(s.types).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <div className="stats">
        <Stat
          label={`of ${s.size} cards`} value={s.total}
          note={open > 0 ? `${open} to go` : open < 0 ? `${-open} too many` : 'Full deck'}
          warn={open < 0}
        />
        <Stat
          label="lands" value={s.lands}
          note={`About ${s.suggestedLands} suggested`}
          warn={Math.abs(s.lands - s.suggestedLands) > Math.max(2, s.size / 25) && s.total >= s.size * 0.75}
        />
        <Stat label="average mana value" value={s.avg.toFixed(2)} note="Spells only" warn={s.avg > 3.6} />
        <Stat label="owned" value={`${s.ownedCards}/${s.uniqueCards}`} note="Different cards" />
      </div>

      {s.singletonBreaks.length > 0 && (
        <div className="notice error">
          Commander decks allow one copy of each card except basic lands: {s.singletonBreaks.map((n) => `“${n}”`).join(', ')}.
        </div>
      )}
      {left.length > 0 && (
        <p className="eyebrow">{left.length === 1 ? '1 starred art card or token' : `${left.length} starred art cards and tokens`} left out.</p>
      )}

      <div className="analysis-grid">
        <section className="panel">
          <h3>Mana curve</h3>
          <div className="curve" role="img" aria-label={`Spells by mana value: ${s.curve.map((b, i) => `${CURVE[i]}: ${b.creature + b.other}`).join(', ')}`}>
            {s.curve.map((b, i) => (
              <div className="curve-col" key={CURVE[i]}>
                <div className="curve-count">{b.creature + b.other || ''}</div>
                <div className="curve-bar">
                  <div className="bar-other" style={{ height: `${(b.other / maxBar) * 100}%` }} />
                  <div className="bar-creature" style={{ height: `${(b.creature / maxBar) * 100}%` }} />
                </div>
                <div className="curve-label">{CURVE[i]}</div>
              </div>
            ))}
          </div>
          <div className="legend"><span className="key creature" />Creatures <span className="key other" />Other spells</div>
          <p className="eyebrow">Most decks peak at 2 or 3 mana.</p>
        </section>

        <section className="panel">
          <h3>Card types</h3>
          <table className="mini">
            <tbody>
              {typeRows.map(([t, n]) => <tr key={t}><td>{t}</td><td className="num">{n}</td></tr>)}
            </tbody>
          </table>
        </section>

        <section className="panel">
          <h3>Roles</h3>
          <table className="mini">
            <thead><tr><th /><th className="num">Have</th><th className="num">Aim for</th></tr></thead>
            <tbody>
              {Object.entries(ROLES).map(([r, label]) => {
                const target = s.targets[r];
                const low = target && s.roles[r] < target;
                return (
                  <tr key={r} className={low ? 'low' : ''}>
                    <td>{label}</td>
                    <td className="num">{s.roles[r]}</td>
                    <td className="num">{target ? `${target}+` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="eyebrow">Roles come from Scryfall's community card tags, so a few cards may be missed.</p>
        </section>

        <section className="panel">
          <h3>Colors</h3>
          {s.colors.length === 0 ? <p className="eyebrow">No colored costs.</p> : (
            <table className="mini">
              <thead><tr><th /><th className="num">Symbols</th><th className="num">Sources</th><th className="num">Aim for</th></tr></thead>
              <tbody>
                {s.colors.map((c) => (
                  <tr key={c.color} className={c.sources < c.needed ? 'low' : ''}>
                    <td><Symbols text={`{${c.color}}`} /> {COLOR_NAMES[c.color]}</td>
                    <td className="num">{c.pips}</td>
                    <td className="num">{c.sources}</td>
                    <td className="num">{c.needed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="eyebrow">Sources are lands and other cards that make that color's mana. Colors with heavier costs need more.</p>
        </section>
      </div>
    </>
  );
}

function CardList({ entries, copies, setCopies, multiSet, onOpen, onRemove, canEdit }) {
  const groups = useMemo(() => {
    const g = new Map();
    for (const e of entries) {
      const t = cardType(e.card).main;
      if (!g.has(t)) g.set(t, []);
      g.get(t).push(e);
    }
    const order = ['Creature', 'Planeswalker', 'Battle', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land'];
    return [...g.entries()]
      .sort(([a], [b]) => ((order.indexOf(a) + 1) || 99) - ((order.indexOf(b) + 1) || 99))
      .map(([t, list]) => [t, list.sort((a, b) => (cardCost(a.card)?.value ?? 0) - (cardCost(b.card)?.value ?? 0) || a.name.localeCompare(b.name))]);
  }, [entries]);

  return (
    <section className="panel deck-list">
      <h3>Cards</h3>
      {groups.map(([type, list]) => (
        <div key={type} className="deck-group">
          <h4>{type} <span className="muted">({list.reduce((n, e) => n + (copies[e.name] ?? 1), 0)})</span></h4>
          <ul>
            {list.map((e) => {
              const cost = cardCost(e.card);
              const n = copies[e.name] ?? 1;
              return (
                <li key={e.name} className={n === 0 ? 'out' : ''}>
                  <input
                    type="number" min="0" max="99" inputMode="numeric" className="copies"
                    aria-label={`Copies of ${e.name}`} value={n}
                    onChange={(ev) => setCopies(e.name, Math.max(0, Math.min(99, Math.round(Number(ev.target.value)) || 0)))}
                  />
                  <button className="link deck-name" onClick={() => onOpen(e.printings[0])}>{e.name}</button>
                  <span className="deck-cost">{cost && <Symbols text={cost.cost} />}</span>
                  <button
                    className="unstar"
                    aria-label={`Unstar ${e.name}`}
                    title={canEdit ? `Unstar ${e.name} and take it out` : 'Unlock editing to unstar cards'}
                    onClick={() => onRemove(e)}
                  >×</button>
                  <span className="deck-tags">
                    {roleLabels(cardRoles(e.card).roles).map((r) => <span key={r} className="tag">{r}</span>)}
                    {multiSet && <span className="tag set">{e.set.label}</span>}
                    {!e.owned && <span className="tag missing">Missing</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
