import { useEffect, useMemo, useRef, useState } from 'react';
import { wikiLink } from './collections.js';
import { COLOR_NAMES, cardCost, cardType } from './colors.js';
import { CURVE, FORMATS, ROLES, analyze, cardRoles, deckName, playable, roleLabels } from './analysis.js';
import { copiesIn, inDeck } from './decks.js';
import { Symbols } from './symbols.jsx';
import CardModal from './CardModal.jsx';

// A deck's cards from all of a person's tabs, one entry per card name
// (printings of a card share an entry, with the most copies any of them has).
function gather(sheets, deck, legacyCopies) {
  const byName = new Map();
  const left = [];
  for (const { set, cards, legacy } of sheets) {
    for (const card of cards) {
      if (!inDeck(card, deck)) continue;
      if (!playable(card)) { left.push(card.name); continue; }
      const name = deckName(card.name);
      const e = byName.get(name) || { name, card, set, printings: [], owned: false, copies: -1 };
      e.printings.push({ card, set, legacy });
      e.copies = Math.max(e.copies, legacy ? legacyCopies[name] ?? 1 : copiesIn(card, deck));
      byName.set(name, e);
    }
  }
  // Owned in any printing, in the deck or not.
  for (const { cards } of sheets) for (const card of cards) {
    const e = byName.get(deckName(card.name));
    if (e && card.owned) e.owned = true;
  }
  return { entries: [...byName.values()], left };
}

const keyOf = (deck, g, format, size) => JSON.stringify([deck, format, size, g.entries.map((e) => [e.name, e.copies])]);

export default function DeckAnalysis({ person, set, decks, canEdit, pending, onUpdate, onUnlock, onClose, toasts }) {
  const dialogRef = useRef(null);
  const deck = decks.active;
  const { format, size } = decks.settings;
  const { others } = decks;
  const multiSet = new Set(decks.sheets.map((s) => s.set.key)).size > 1;

  // What the numbers show: taken when the window opens, on Update, on
  // switching decks and right after a card is taken out.
  const current = useMemo(() => gather(decks.sheets, deck, decks.legacyCopies), [decks.sheets, deck, decks.legacyCopies]);
  const [applied, setApplied] = useState(null);
  const run = () => setApplied({ ...current, format, size, key: keyOf(deck, current, format, size) });
  useEffect(() => { if (others.status === 'ready') run(); }, [others.status, deck]); // eslint-disable-line react-hooks/exhaustive-deps
  const [rerun, setRerun] = useState(0);
  useEffect(() => { if (rerun) run(); }, [rerun]); // eslint-disable-line react-hooks/exhaustive-deps
  const stats = useMemo(() => applied && analyze(applied.entries, applied), [applied]);
  const stale = applied && applied.key !== keyOf(deck, current, format, size);

  // Take a card out of the deck, in every printing and tab.
  const remove = (entry) => {
    if (!canEdit) { onUnlock(); return; }
    for (const p of entry.printings) decks.setCardDeck(p.set.key, p.card, deck, null);
    setRerun((n) => n + 1);
  };

  // Copy counts save to the sheet a moment after the last change.
  const [drafts, setDrafts] = useState({});
  const timers = useRef({});
  const commit = (entry, n) => {
    clearTimeout(timers.current[entry.name]);
    delete timers.current[entry.name];
    for (const p of entry.printings) {
      if (p.legacy) decks.setLegacyCopies(entry.name, n);
      else decks.setCardDeck(p.set.key, p.card, deck, n);
    }
    setDrafts((d) => { const next = { ...d }; delete next[entry.name]; return next; });
  };
  const setCopies = (entry, n) => {
    setDrafts((d) => ({ ...d, [entry.name]: n }));
    clearTimeout(timers.current[entry.name]);
    timers.current[entry.name] = setTimeout(() => commit(entry, n), 700);
  };
  const flush = (entry) => { if (Object.hasOwn(drafts, entry.name)) commit(entry, drafts[entry.name]); };
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);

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
    for (const entry of current.entries) flush(entry);
    if (window.history.state?.analysis) window.history.back();
    onClose();
  };

  const [open, setOpen] = useState(null); // { card, set } for the card window
  const live = open && (decks.sheets.find((s) => s.set.key === open.set.key)?.cards.find((c) => c.id === open.card.id) || open.card);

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
        <h2>★ {deck}</h2>
        <p className="eyebrow">
          {person.name}'s deck, from {multiSet ? `all of ${person.name}'s sets` : set.label}. Set how many copies of each card at the bottom, then Update.
        </p>

        <div className="analysis-controls">
          {decks.list.length > 1 && (
            <label>
              <span>Deck</span>
              <select value={deck} onChange={(e) => decks.setActive(e.target.value)}>
                {decks.list.map((d) => <option key={d.name} value={d.name}>{d.name} ({d.count})</option>)}
              </select>
            </label>
          )}
          <label>
            <span>Format</span>
            <select value={format} onChange={(e) => decks.setSettings({ format: e.target.value, size: FORMATS[e.target.value].size })}>
              {Object.entries(FORMATS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
            </select>
          </label>
          <label>
            <span>Deck size</span>
            <input
              type="number" min="1" max="250" inputMode="numeric" value={size}
              onChange={(e) => decks.setSettings({ size: Math.max(1, Math.min(250, Math.round(Number(e.target.value)) || 1)) })}
            />
          </label>
          <button className={`primary${stale ? ' attention' : ''}`} onClick={run} disabled={others.status !== 'ready'}>
            Update
          </button>
          {stale && <span className="hint">Click Update to include changes</span>}
        </div>
        {decks.settingsSync === 'locked' && (
          <p className="hint">Unlock editing to save format and size changes to the spreadsheet.</p>
        )}

        {others.errors.map((e) => <div key={e} className="notice error">Couldn't load {e}</div>)}
        {!stats && <div className="notice">Loading {person.name}'s other sets…</div>}
        {stats && stats.uniqueCards === 0 && (
          <div className="notice">No cards in {deck} yet. With {deck} picked, add cards with ☆ in the list, then come back.</div>
        )}
        {stats && stats.uniqueCards > 0 && <Report stats={stats} left={applied.left} />}

        {stats && current.entries.length > 0 && (
          <CardList
            entries={current.entries}
            drafts={drafts}
            setCopies={setCopies}
            flush={flush}
            multiSet={multiSet}
            onOpen={(p) => setOpen(p)}
            onRemove={remove}
            canEdit={canEdit}
            deck={deck}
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
          decks={decks}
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
        <p className="eyebrow">{left.length === 1 ? '1 art card or token in the deck' : `${left.length} art cards and tokens in the deck`} left out.</p>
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

function CardList({ entries, drafts, setCopies, flush, multiSet, onOpen, onRemove, canEdit, deck }) {
  const count = (e) => drafts[e.name] ?? e.copies;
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
      {!canEdit && <p className="hint">Unlock editing (top right) to change copies or take cards out.</p>}
      {groups.map(([type, list]) => (
        <div key={type} className="deck-group">
          <h4>{type} <span className="muted">({list.reduce((n, e) => n + count(e), 0)})</span></h4>
          <ul>
            {list.map((e) => {
              const cost = cardCost(e.card);
              const n = count(e);
              return (
                <li key={e.name} className={n === 0 ? 'out' : ''}>
                  <input
                    type="number" min="0" max="99" inputMode="numeric" className="copies"
                    aria-label={`Copies of ${e.name}`} value={n} disabled={!canEdit}
                    title={canEdit ? undefined : 'Unlock editing to change copies'}
                    onChange={(ev) => setCopies(e, Math.max(0, Math.min(99, Math.round(Number(ev.target.value)) || 0)))}
                    onBlur={() => flush(e)}
                  />
                  <button className="link deck-name" onClick={() => onOpen(e.printings[0])}>{e.name}</button>
                  <span className="deck-cost">{cost && <Symbols text={cost.cost} />}</span>
                  <button
                    className="unstar"
                    aria-label={`Take ${e.name} out of ${deck}`}
                    title={canEdit ? `Take ${e.name} out of ${deck}` : 'Unlock editing to change decks'}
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
