import { useEffect, useState } from 'react';

export function Toggle({ checked, onChange, disabled, label, pending }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      className={`toggle${checked ? ' on' : ''}${pending ? ' pending' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="knob" />
    </button>
  );
}

// A star to mark a card; filled when starred.
export function Star({ card, onChange, disabled, pending }) {
  const label = card.starred ? `Unstar ${card.name}` : `Star ${card.name}`;
  return (
    <button
      type="button"
      aria-pressed={card.starred}
      aria-label={label}
      title={label}
      disabled={disabled}
      className={`star${card.starred ? ' on' : ''}${pending ? ' pending' : ''}`}
      onClick={() => onChange(!card.starred)}
    >
      {card.starred ? '★' : '☆'}
    </button>
  );
}

export function formatPrice(v) {
  if (v === '' || v === null || v === undefined) return '—';
  if (typeof v === 'number') return `$${v.toFixed(2)}`;
  return String(v);
}

// Price field that saves on Enter or blur; Escape reverts.
export function PriceInput({ value, onSave, disabled, label }) {
  const toText = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v ?? ''));
  const [text, setText] = useState(toText(value));
  useEffect(() => setText(toText(value)), [value]);

  const commit = () => {
    const trimmed = text.trim().replace(/^\$/, '');
    if (trimmed === toText(value)) return;
    if (trimmed === '') return onSave('');
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n < 0) {
      setText(toText(value));
      return;
    }
    onSave(Math.round(n * 100) / 100);
  };

  return (
    <label className="price-input">
      <span>{label}</span>
      <span className="price-field">
        <span className="currency">$</span>
        <input
          inputMode="decimal"
          value={text}
          disabled={disabled}
          aria-label={`${label} price`}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              setText(toText(value));
              e.stopPropagation();
            }
          }}
        />
      </span>
    </label>
  );
}
