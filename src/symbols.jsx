// Renders Scryfall-style mana/cost symbols like "{2}{U}{U}" as icons.

const SYMBOL_URL = 'https://svgs.scryfall.io/card-symbols/';

export function Symbols({ text }) {
  if (!text) return null;
  const parts = String(text).split(/(\{[^}]+\})/g);
  return parts.map((part, i) => {
    const m = /^\{([^}]+)\}$/.exec(part);
    if (!m) return part ? <span key={i}>{part}</span> : null;
    const sym = m[1].replace(/\//g, '').toUpperCase();
    return (
      <img
        key={i}
        className="symbol"
        src={`${SYMBOL_URL}${encodeURIComponent(sym)}.svg`}
        alt={`{${m[1]}}`}
        title={`{${m[1]}}`}
      />
    );
  });
}

// Oracle text with line breaks preserved.
export function RulesText({ text }) {
  if (!text) return null;
  return String(text)
    .split('\n')
    .map((line, i) => (
      <p key={i}>
        <Symbols text={line} />
      </p>
    ));
}
