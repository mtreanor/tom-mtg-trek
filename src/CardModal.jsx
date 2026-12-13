import { useEffect, useRef, useState } from 'react';
import { cardFaces, cardImages, fetchCard } from './scryfall.js';
import { RulesText, Symbols } from './symbols.jsx';
import { PriceInput, Toggle, formatPrice } from './controls.jsx';

const NOT_AVAILABLE = '🚫';

export default function CardModal({ card, wiki, canEdit, pending, onUpdate, onClose, toasts }) {
  const dialogRef = useRef(null);
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const [face, setFace] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // Add a history entry while the card is open, so the phone's back
  // gesture/button closes the card instead of leaving the site.
  useEffect(() => {
    if (!window.history.state?.cardModal) window.history.pushState({ cardModal: true }, '');
    const onPop = () => { if (dialogRef.current?.open) dialogRef.current.close(); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const close = () => dialogRef.current?.close();
  const handleClose = () => {
    // Closed by a button, Escape or backdrop: drop the history entry we added.
    if (window.history.state?.cardModal) window.history.back();
    onClose();
  };

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading', data: null, error: '' });
    setFace(0);
    fetchCard(card)
      .then((data) => !cancelled && setState({ status: 'ready', data, error: '' }))
      .catch((err) => !cancelled && setState({ status: 'error', data: null, error: err.message }));
    return () => { cancelled = true; };
    // Re-fetch only when the identity of the card changes, not on edits.
  }, [card.id, card.name, card.number, card.series]);

  const { data } = state;
  const images = cardImages(data, 'large');
  const faces = cardFaces(data);
  const regMissing = card.regNote === NOT_AVAILABLE;
  const foilMissing = card.foilNote === NOT_AVAILABLE;
  const isPending = (key) => pending.has(`${card.id}:${key}`);

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      onClose={handleClose}
      onCancel={(e) => {
        // Let Escape in a price field revert the field instead of closing.
        if (document.activeElement?.tagName === 'INPUT') e.preventDefault();
      }}
      onClick={(e) => { if (e.target === dialogRef.current) close(); }}
    >
      <div className="modal-body">
        <button className="close" aria-label="Close" onClick={close}>×</button>

        <div className="modal-image">
          {state.status === 'loading' && <div className="image-placeholder">Loading…</div>}
          {state.status === 'error' && (
            <div className="image-placeholder error">No image: {state.error}</div>
          )}
          {images.length > 0 && (
            <>
              <img
                src={images[Math.min(face, images.length - 1)]}
                alt={faces[face]?.name || card.name}
                className="card-image"
              />
              {images.length > 1 && (
                <button className="flip" onClick={() => setFace((f) => (f + 1) % images.length)}>
                  ↻ Flip ({face + 1}/{images.length})
                </button>
              )}
            </>
          )}
        </div>

        <div className="modal-details">
          <p className="eyebrow">{card.series} · #{card.number}</p>
          <h2>{card.name}</h2>
          <p className={`rarity-badge r-${slug(card.rarity)}`}>{card.rarity}</p>

          <section className="panel">
            <h3>My collection</h3>
            {!canEdit && <p className="hint">Unlock editing (top right) to change these.</p>}
            <div className="toggle-grid">
              <ToggleRow label="In collection" field="owned" {...{ card, canEdit, isPending, onUpdate }} />
              <ToggleRow label="Regular" field="reg" disabled={regMissing} note={regMissing ? 'No regular version' : ''} {...{ card, canEdit, isPending, onUpdate }} />
              <ToggleRow label="Foil" field="foil" disabled={foilMissing} note={foilMissing ? 'No foil version' : ''} {...{ card, canEdit, isPending, onUpdate }} />
              <ToggleRow label="From Collector Booster" field="collectorBooster" {...{ card, canEdit, isPending, onUpdate }} />
            </div>
            <div className="price-grid">
              <PriceInput label="Regular" value={card.regPrice} disabled={!canEdit || regMissing} onSave={(v) => onUpdate(card, 'regPrice', v)} />
              <PriceInput label="Foil" value={card.foilPrice} disabled={!canEdit || foilMissing} onSave={(v) => onUpdate(card, 'foilPrice', v)} />
            </div>
          </section>

          {data && (
            <section className="panel">
              <h3>Card</h3>
              {faces.map((f, i) => (
                <div key={i} className="face">
                  <div className="face-head">
                    <strong>{f.name}</strong>
                    <span className="mana"><Symbols text={f.mana_cost} /></span>
                  </div>
                  {f.type_line && <p className="type-line">{f.type_line}</p>}
                  <div className="oracle"><RulesText text={f.oracle_text} /></div>
                  {f.flavor_text && <p className="flavor">{f.flavor_text}</p>}
                  {(f.power || f.toughness) && <p className="pt">{f.power}/{f.toughness}</p>}
                  {f.loyalty && <p className="pt">Loyalty {f.loyalty}</p>}
                </div>
              ))}
              <dl className="facts">
                {data.artist && (<><dt>Artist</dt><dd>{data.artist}</dd></>)}
                {data.set_name && (<><dt>Set</dt><dd>{data.set_name} ({data.set?.toUpperCase()} #{data.collector_number})</dd></>)}
                {data.released_at && (<><dt>Released</dt><dd>{data.released_at}</dd></>)}
                <dt>Scryfall price</dt>
                <dd>
                  {formatPrice(data.prices?.usd ? Number(data.prices.usd) : '')} regular ·{' '}
                  {formatPrice(data.prices?.usd_foil ? Number(data.prices.usd_foil) : '')} foil
                </dd>
              </dl>
              <div className="external-links">
                {data.scryfall_uri && (
                  <a className="external" href={data.scryfall_uri} target="_blank" rel="noreferrer">
                    View on Scryfall ↗
                  </a>
                )}
                {wiki && (
                  <a className="external" href={wiki.href} target="_blank" rel="noreferrer"
                    title={`Search ${wiki.name} for “${wiki.query}”`}>
                    Look up on {wiki.name} ↗
                  </a>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
      <div className="modal-footer">
        <button className="close-bar" onClick={close}>Close</button>
      </div>
      {toasts}
    </dialog>
  );
}

function ToggleRow({ label, field, card, canEdit, isPending, onUpdate, disabled, note }) {
  return (
    <div className={`toggle-row${disabled ? ' muted' : ''}`}>
      <Toggle
        checked={card[field]}
        label={label}
        disabled={!canEdit || disabled}
        pending={isPending(field)}
        onChange={(v) => onUpdate(card, field, v)}
      />
      <span>{label}{note && <small> · {note}</small>}</span>
    </div>
  );
}

export function slug(s) {
  return String(s || '').toLowerCase().replace(/[^a-z]+/g, '-');
}
