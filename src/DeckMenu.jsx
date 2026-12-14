import { useEffect, useRef, useState } from 'react';
import { sameName } from './decks.js';

// The deck the stars add to: a menu of decks, plus new, rename and delete.
export function DeckPicker({ decks }) {
  const ref = useRef(null);
  const [mode, setMode] = useState(null); // 'new' | 'rename' | null
  const [text, setText] = useState('');
  useEffect(() => {
    const closeOutside = (e) => {
      // composedPath: the clicked button may already be gone (swapped for the name box).
      if (ref.current?.open && !e.composedPath().includes(ref.current)) { ref.current.open = false; setMode(null); }
    };
    document.addEventListener('click', closeOutside);
    return () => document.removeEventListener('click', closeOutside);
  }, []);
  const close = () => { if (ref.current) ref.current.open = false; setMode(null); };
  const activeCount = decks.list.find((d) => d.name === decks.active)?.count ?? 0;

  const submit = (e) => {
    e.preventDefault();
    const ok = mode === 'new' ? decks.createDeck(text) : decks.renameDeck(decks.active, text);
    if (ok) close();
  };
  const remove = () => {
    const n = activeCount;
    // Until the other tabs load, the count may be short.
    const what = decks.others.status !== 'ready' ? `Delete ${decks.active}? Its name comes off every card that has it; the cards stay in your list.` : n ? `Take ${n === 1 ? 'its 1 card' : `all ${n} cards`} out of ${decks.active}? The cards stay in your list; only the deck goes.` : `Delete ${decks.active}?`;
    if (window.confirm(what) && decks.deleteDeck(decks.active)) close();
  };

  return (
    <details className={`deck-picker${decks.busy ? ' busy' : ''}`} ref={ref} onToggle={(e) => { if (!e.currentTarget.open) setMode(null); }}>
      <summary title={`Stars add cards to ${decks.active}`}>
        <span className="deck-star" aria-hidden="true">★</span>
        <span className="deck-picker-name">{decks.active}</span>
        <span className="deck-count">{activeCount}</span>
      </summary>
      <div className="theme-menu deck-menu" role="menu">
        {decks.list.map((d) => (
          <button
            key={d.name}
            type="button"
            role="menuitemradio"
            aria-checked={d.name === decks.active}
            className={d.name === decks.active ? 'current' : ''}
            onClick={() => { decks.setActive(d.name); close(); }}
          >
            <span className="check" aria-hidden="true">{d.name === decks.active ? '✓' : ''}</span>
            <span className="deck-menu-name">{d.name}</span>
            <span className="deck-count">{d.count}</span>
          </button>
        ))}
        <hr />
        {mode ? (
          <form className="deck-form" onSubmit={submit}>
            <input
              autoFocus value={text} maxLength={40} aria-label={mode === 'new' ? 'New deck name' : 'Deck name'}
              placeholder={mode === 'new' ? 'New deck name' : ''}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setMode(null); } }}
            />
            <button type="submit" className="primary">{mode === 'new' ? 'Add' : 'Rename'}</button>
          </form>
        ) : (
          <>
            <button type="button" onClick={() => { setText(''); setMode('new'); }}><span className="check" aria-hidden="true">+</span>New deck…</button>
            <button type="button" onClick={() => { setText(decks.active); setMode('rename'); }}><span className="check" aria-hidden="true" />Rename {decks.active}…</button>
            <button type="button" onClick={remove}><span className="check" aria-hidden="true" />Delete {decks.active}…</button>
          </>
        )}
        {decks.legacyHere && (
          <p className="hint">This tab has a Starred column, which holds one deck. For more, rename it to Decks and remove its checkboxes.</p>
        )}
      </div>
    </details>
  );
}

// The row's star: filled when the card is in the active deck, outlined in
// the accent color when it's only in other decks.
export function DeckStar({ card, deck, onToggle, pending, disabled }) {
  const on = card.decks.some((d) => sameName(d.name, deck));
  const elsewhere = card.decks.filter((d) => !sameName(d.name, deck)).map((d) => d.name);
  const label = `${on ? `Take ${card.name} out of` : `Add ${card.name} to`} ${deck}`;
  const title = elsewhere.length ? `${label}. Also in ${elsewhere.join(', ')}.` : label;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={title}
      title={title}
      disabled={disabled}
      className={`star${on ? ' on' : elsewhere.length ? ' elsewhere' : ''}${pending ? ' pending' : ''}`}
      onClick={onToggle}
    >
      {on ? '★' : '☆'}
    </button>
  );
}

// In the card window: one chip per deck, on when the card is in it.
export function DeckChips({ card, decks, onToggle, pending }) {
  return (
    <div className="deck-chips" role="group" aria-label="Decks">
      {decks.list.map((d) => {
        const entry = card.decks.find((x) => sameName(x.name, d.name));
        return (
          <button
            key={d.name}
            type="button"
            aria-pressed={Boolean(entry)}
            className={`chip${entry ? ' on' : ''}${pending ? ' pending' : ''}`}
            onClick={() => onToggle(d.name)}
          >
            {entry ? '★' : '☆'} {d.name}{entry && entry.copies !== 1 ? ` {${entry.copies}}` : ''}
          </button>
        );
      })}
    </div>
  );
}
