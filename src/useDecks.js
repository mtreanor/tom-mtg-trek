import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collectionFor, setsInTabs } from './collections.js';
import { loadSheet, saveField } from './sheet.js';
import { deckName } from './analysis.js';
import {
  LEGACY_DECK, cleanDeckName, deckSettings, formatDecks, inDeck, loadDeckPrefs, sameName, saveDeckPrefs, withDeck,
} from './decks.js';

// At most this many saves at once, so renaming a big deck doesn't flood the script.
const MAX_SAVES = 4;

// A person's decks across all of their tabs. The current tab comes from the
// page; the others are loaded here in the background.
export function useDecks({ person, set, tabs, sheet, setSheet, token, canEdit, refreshKey, onLocked, onTokenRejected, toast }) {
  const [prefs, setPrefs] = useState(() => loadDeckPrefs(person.slug));
  useEffect(() => saveDeckPrefs(person.slug, prefs), [person.slug, prefs]);

  // The other tabs.
  const otherKeys = setsInTabs(tabs || []).filter((s) => s.key !== set.key).map((s) => s.key).join(',');
  const otherSets = useMemo(() => setsInTabs(tabs || []).filter((s) => otherKeys.split(',').includes(s.key)), [otherKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  const [others, setOthers] = useState({ status: 'loading', sheets: [], errors: [] });
  useEffect(() => {
    let cancelled = false;
    setOthers((o) => ({ ...o, status: 'loading' }));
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
  }, [person, otherSets, refreshKey]);

  const hasColumn = (columns) => (columns?.decks ?? -1) >= 0 || (columns?.starred ?? -1) >= 0;
  const current = { set, cards: sheet.cards, columns: sheet.columns, headers: sheet.headers };
  const sheets = useMemo(
    () => [current, ...others.sheets].filter((s) => hasColumn(s.columns)).map((s) => ({ ...s, legacy: s.columns.decks < 0 })),
    [sheet.cards, sheet.columns, others.sheets], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const hasDecks = hasColumn(sheet.columns);
  const legacyHere = hasDecks && sheet.columns.decks < 0;

  // Deck names, each with how many different cards it has.
  const list = useMemo(() => {
    const byName = [];
    const add = (name) => {
      let d = byName.find((x) => sameName(x.name, name));
      if (!d) byName.push((d = { name, cards: new Set() }));
      return d;
    };
    for (const sh of sheets) for (const card of sh.cards) for (const d of card.decks) add(d.name).cards.add(deckName(card.name));
    for (const name of prefs.empty) add(name);
    if (sheets.some((s) => s.legacy)) add(LEGACY_DECK);
    if (others.status === 'loading' && prefs.active) add(prefs.active);
    if (!byName.length) add('Deck 1');
    return byName
      .map((d) => ({ name: d.name, count: d.cards.size }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }, [sheets, prefs.empty, prefs.active, others.status]);
  const active = list.find((d) => sameName(d.name, prefs.active))?.name || list[0].name;

  const setActive = (name) => setPrefs((p) => ({ ...p, active: name }));
  const settings = deckSettings(prefs, active);
  const setSettings = (patch) => setPrefs((p) => ({ ...p, decks: { ...p.decks, [active]: { ...deckSettings(p, active), ...patch } } }));
  const setLegacyCopies = (name, n) => setPrefs((p) => ({ ...p, legacyCopies: { ...p.legacyCopies, [name]: n } }));

  // Saving. Each cell's saves run in order and send the newest value, so
  // quick clicks can't land out of order; a failed save goes back to the last
  // value the sheet took.
  const latest = useRef({ sheets, token });
  latest.current = { sheets, token };
  const wanted = useRef(new Map()); // cell -> decks shown on the page
  const saved = useRef(new Map()); // cell -> decks the sheet has
  const queues = useRef(new Map());
  const [pending, setPending] = useState(() => new Set());
  useEffect(() => { wanted.current.clear(); saved.current.clear(); }, [refreshKey]);

  const running = useRef(0);
  const waiting = useRef([]);
  const slot = () => new Promise((resolve) => {
    if (running.current < MAX_SAVES) { running.current++; resolve(); } else waiting.current.push(resolve);
  });
  const release = () => {
    const next = waiting.current.shift();
    if (next) next(); else running.current--;
  };

  const patch = useCallback((setKey, id, decks) => {
    const update = (cards) => cards.map((c) => (c.id === id ? { ...c, decks } : c));
    if (setKey === set.key) setSheet((s) => ({ ...s, cards: update(s.cards) }));
    else setOthers((o) => ({ ...o, sheets: o.sheets.map((sh) => (sh.set.key === setKey ? { ...sh, cards: update(sh.cards) } : sh)) }));
  }, [set.key, setSheet]);

  const save = useCallback((setKey, card, decks) => {
    const cell = `${setKey}:${card.id}`;
    if (!saved.current.has(cell)) saved.current.set(cell, card.decks);
    wanted.current.set(cell, decks);
    patch(setKey, card.id, decks);
    setPending((p) => new Set(p).add(cell));
    const run = (queues.current.get(cell) || Promise.resolve()).then(async () => {
      const value = wanted.current.get(cell);
      const sh = latest.current.sheets.find((s) => s.set.key === setKey);
      if (sameDecks(value, saved.current.get(cell))) return;
      await slot();
      try {
        await saveField({
          collection: collectionFor(person, sh.set),
          card,
          key: sh.legacy ? 'starred' : 'decks',
          value: sh.legacy ? value.length > 0 : formatDecks(value),
          token: latest.current.token,
          columns: sh.columns,
          headers: sh.headers,
        });
        saved.current.set(cell, value);
      } finally {
        release();
      }
    }).catch((err) => {
      const back = saved.current.get(cell);
      wanted.current.set(cell, back);
      patch(setKey, card.id, back);
      if (/invalid token/i.test(err.message)) onTokenRejected();
      else toast(`Couldn't save ${card.name}'s decks: ${err.message}`);
    });
    queues.current.set(cell, run);
    run.finally(() => {
      if (queues.current.get(cell) !== run) return;
      queues.current.delete(cell);
      setPending((p) => { const next = new Set(p); next.delete(cell); return next; });
    });
  }, [person, patch, onTokenRejected, toast]); // eslint-disable-line react-hooks/exhaustive-deps

  const decksOf = (setKey, card) => wanted.current.get(`${setKey}:${card.id}`) || card.decks;
  const sheetOf = (setKey) => latest.current.sheets.find((s) => s.set.key === setKey);
  const legacyNote = (label) => `${label} has a Starred column, which holds one deck. Rename it to Decks (and remove its checkboxes) to use more decks.`;

  // Put a card in a deck (copies), take it out (null), or change its copies.
  const setCardDeck = useCallback((setKey, given, deck, copies) => {
    if (!canEdit) { onLocked(); return false; }
    const sh = sheetOf(setKey);
    if (!sh) return false;
    const card = sh.cards.find((c) => c.id === given.id) || given;
    if (sh.legacy && !sameName(deck, LEGACY_DECK)) { toast(legacyNote(sh.set.label), 'info'); return false; }
    const decks = withDeck(decksOf(setKey, card), deck, sh.legacy && copies !== null ? 1 : copies);
    save(setKey, card, decks);
    return true;
  }, [canEdit, onLocked, save, toast]); // eslint-disable-line react-hooks/exhaustive-deps

  const has = (setKey, card, deck) => inDeck({ decks: decksOf(setKey, card) }, deck);
  const toggle = (setKey, card, deck) => setCardDeck(setKey, card, deck, has(setKey, card, deck) ? null : 1);

  const createDeck = (raw) => {
    const name = cleanDeckName(raw);
    if (!name) { toast('Deck names need a letter, and no commas or braces.', 'info'); return ''; }
    const existing = list.find((d) => sameName(d.name, name));
    if (existing) { setActive(existing.name); return existing.name; }
    setPrefs((p) => ({ ...p, active: name, empty: [...p.empty, name] }));
    return name;
  };

  // Every card in a deck, in every tab.
  const members = (deck) => latest.current.sheets.flatMap((sh) =>
    sh.cards.filter((c) => has(sh.set.key, c, deck)).map((card) => ({ sh, card })));

  // Renaming and deleting change every card in the deck, so they wait until
  // all of the person's tabs have loaded, and refuse if one couldn't load.
  const [queued, setQueued] = useState(null); // { kind, deck, raw }
  const whenLoaded = (action) => {
    if (others.status === 'ready') return runAction(action);
    setQueued(action);
    return true;
  };
  useEffect(() => {
    if (!queued || others.status !== 'ready') return;
    setQueued(null);
    runAction(queued);
  }, [queued, others.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const runAction = ({ kind, deck, raw }) => {
    if (others.errors.length) {
      toast(`Couldn't load ${others.errors.map((e) => e.split(':')[0]).join(' and ')}, so ${deck} wasn't ${kind === 'rename' ? 'renamed' : 'deleted'}. Try ↻ Refresh.`);
      return false;
    }
    return kind === 'rename' ? renameNow(deck, raw) : deleteNow(deck);
  };

  const renameNow = (from, raw) => {
    const to = cleanDeckName(raw);
    if (!to) { toast('Deck names need a letter, and no commas or braces.', 'info'); return false; }
    if (sameName(from, to) && from === to) return true;
    if (list.some((d) => sameName(d.name, to) && !sameName(d.name, from))) { toast(`There's already a deck called ${to}.`, 'info'); return false; }
    const cards = members(from);
    if (cards.length && !canEdit) { onLocked(); return false; }
    const legacy = cards.find(({ sh }) => sh.legacy);
    if (legacy) { toast(legacyNote(legacy.sh.set.label), 'info'); return false; }
    for (const { sh, card } of cards) {
      const decks = decksOf(sh.set.key, card).map((d) => (sameName(d.name, from) ? { ...d, name: to } : d));
      save(sh.set.key, card, decks);
    }
    setPrefs((p) => {
      const decks = { ...p.decks, [to]: deckSettings(p, from) };
      delete decks[from];
      // The renamed deck is remembered here even with no cards (an empty
      // deck exists only in this browser), and it stays the one picked.
      return {
        ...p,
        active: to,
        decks,
        empty: [...p.empty.filter((n) => !sameName(n, from) && !sameName(n, to)), to],
      };
    });
    return true;
  };

  const deleteNow = (deck) => {
    const cards = members(deck);
    if (cards.length && !canEdit) { onLocked(); return false; }
    for (const { sh, card } of cards) save(sh.set.key, card, withDeck(decksOf(sh.set.key, card), deck, null));
    setPrefs((p) => {
      const decks = { ...p.decks };
      delete decks[deck];
      return { ...p, active: sameName(p.active, deck) ? '' : p.active, decks, empty: p.empty.filter((n) => !sameName(n, deck)) };
    });
    return true;
  };

  return {
    hasDecks, legacyHere, others, sheets, list, active, setActive, settings, setSettings,
    legacyCopies: prefs.legacyCopies, setLegacyCopies, pending, setCardDeck, toggle,
    createDeck, members, busy: Boolean(queued),
    renameDeck: (deck, raw) => whenLoaded({ kind: 'rename', deck, raw }),
    deleteDeck: (deck) => whenLoaded({ kind: 'delete', deck }),
  };
}

function sameDecks(a, b) {
  return Boolean(a && b) && formatDecks(a) === formatDecks(b);
}
