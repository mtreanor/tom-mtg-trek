// Color themes. Each is a block of CSS variables in styles.css under
// html[data-theme="<id>"]; this file lists them and remembers the choice.
//
// To add a theme: add it here, add its block to styles.css, and list it in
// a set's `themes` (src/collections.js) if it belongs to that set.
import { createContext, useContext, useEffect, useRef, useState } from 'react';

export const THEMES = {
  light: { label: 'Light' },
  dark: { label: 'Dark' },
  tng: { label: 'The Next Generation', font: 'Antonio:wght@400;600;700' },
  ds9: { label: 'Deep Space Nine', font: 'Oxanium:wght@400;600;700' },
  tmnt87: { label: '1987 Cartoon', font: 'Bangers' },
  mirage: { label: 'Mirage Comics', font: 'Special Elite' },
};

// Themes offered for a set: its own first (the first is its default), then light and
// dark. Pages without a set (the home pages) default to dark.
export function themesFor(set) {
  const own = (set?.themes || []).filter((id) => THEMES[id]);
  return own.length ? [...own, 'light', 'dark'] : ['dark', 'light'];
}

const storageKey = (set) => `mtg-theme:${set?.key || 'home'}`;

function storedTheme(set) {
  try {
    const id = localStorage.getItem(storageKey(set));
    return themesFor(set).includes(id) ? id : null;
  } catch {
    return null;
  }
}

const loadedFonts = new Set();
function loadFont(family) {
  if (!family || loadedFonts.has(family)) return;
  loadedFonts.add(family);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, '+')}&display=swap`;
  document.head.appendChild(link);
}

// The theme for a set (or the home pages when there's none), remembered per set.
export function useTheme(set) {
  const [choice, setChoice] = useState(() => storedTheme(set));
  useEffect(() => setChoice(storedTheme(set)), [set]);
  const theme = choice || themesFor(set)[0];

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    loadFont(THEMES[theme]?.font);
  }, [theme]);

  const choose = (id) => {
    setChoice(id);
    try { localStorage.setItem(storageKey(set), id); } catch { /* private mode */ }
  };
  return { theme, options: themesFor(set), choose };
}

export const ThemeContext = createContext(null);

// A small "Theme" button; the menu lists the themes, the current one checked.
export function ThemePicker() {
  const ctx = useContext(ThemeContext);
  const ref = useRef(null);
  useEffect(() => {
    const closeOutside = (e) => {
      if (ref.current?.open && !ref.current.contains(e.target)) ref.current.open = false;
    };
    document.addEventListener('click', closeOutside);
    return () => document.removeEventListener('click', closeOutside);
  }, []);
  if (!ctx) return null;
  return (
    <details className="theme-picker" ref={ref}>
      <summary title={`Theme: ${THEMES[ctx.theme].label}`}>Theme</summary>
      <div className="theme-menu" role="menu">
        {ctx.options.map((id) => (
          <button
            key={id}
            type="button"
            role="menuitemradio"
            aria-checked={id === ctx.theme}
            className={id === ctx.theme ? 'current' : ''}
            onClick={() => { ctx.choose(id); ref.current.open = false; }}
          >
            <span className="check" aria-hidden="true">{id === ctx.theme ? '✓' : ''}</span>
            {THEMES[id].label}
          </button>
        ))}
      </div>
    </details>
  );
}
