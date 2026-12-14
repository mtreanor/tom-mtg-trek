import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collectionFor, setsInTabs } from './collections.js';
import { appendRow, loadRows, loadSheet, saveField } from './sheet.js';
import { FORMATS, deckName } from './analysis.js';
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
  // The decks tab (see readDeckTab), loaded with the other tabs. Its rows live
  // in a ref so queued saves see changes at once; tabVersion re-renders.
  const deckTabName = (tabs || []).find((t) => String(t).trim().toLowerCase() === DECK_TAB) || '';
  const deckTab = useRef(null);
  const [tabVersion, setTabVersion] = useState(0);
  const bump = () => setTabVersion((n) => n + 1);
  useEffect(() => {
    let cancelled = false;
    setOthers((o) => ({ ...o, status: 'loading' }));
    const tabLoad = deckTabName ? loadRows(person, deckTabName).then((d) => readDeckTab(deckTabName, d)) : Promise.resolve(null);
    Promise.allSettled([tabLoad, ...otherSets.map((s) => loadSheet(collectionFor(person, s)))]).then(([tabResult, ...results]) => {
      if (cancelled) return;
      const t = tabResult.status === 'fulfilled' ? tabResult.value : { error: tabResult.reason?.message || 'could not load' };
      if (t?.error) toast(`Deck settings stay in this browser: ${t.error}`, 'info');
      deckTab.current = t && !t.error ? t : null;
      synced.current.clear();
      bump();
      const sheets = [];
      const errors = [];
      results.forEach((r, i) => (r.status === 'fulfilled'
        ? sheets.push({ set: otherSets[i], cards: r.value.cards, columns: r.value.columns, headers: r.value.headers })
        : errors.push(`${otherSets[i].label}: ${r.reason?.message || 'could not load'}`)));
      setOthers({ status: 'ready', sheets, errors });
    });
    return () => { cancelled = true; };
  }, [person, otherSets, refreshKey, deckTabName]); // eslint-disable-line react-hooks/exhaustive-deps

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
    for (const r of deckTab.current?.rows.values() || []) add(r.name);
    if (sheets.some((s) => s.legacy)) add(LEGACY_DECK);
    if (others.status === 'loading' && prefs.active) add(prefs.active);
    if (!byName.length) add('Deck 1');
    return byName
      .map((d) => ({ name: d.name, count: d.cards.size }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }, [sheets, prefs.empty, prefs.active, others.status, tabVersion]);
  const active = list.find((d) => sameName(d.name, prefs.active))?.name || list[0].name;

  const setActive = (name) => setPrefs((p) => ({ ...p, active: name }));
  const rowOf = (name) => deckTab.current?.rows.get(name.toLowerCase()) || null;
  // The decks tab's format and size win; this browser's are the fallback.
  const settingsOf = (name) => {
    const local = deckSettings(prefs, name);
    const r = rowOf(name);
    if (!r?.format) return r?.size ? { ...local, size: r.size } : local;
    return { format: r.format, size: r.size || FORMATS[r.format].size };
  };
  const settings = settingsOf(active);
  const timers = useRef({});
  const setSettings = (patch) => {
    const name = active;
    const next = { ...settingsOf(name), ...patch };
    setPrefs((p) => ({ ...p, decks: { ...p.decks, [name]: next } }));
    const r = rowOf(name);
    if (r) { r.format = next.format; r.size = next.size; bump(); }
    // Saved to the decks tab a moment after the last change.
    if (!deckTab.current || !canEdit) return;
    clearTimeout(timers.current[name]);
    timers.current[name] = setTimeout(() => tabOp(() => putSettings(name, next)), 700);
  };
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

  // Saves to the decks tab run one at a time, in order.
  const chain = useRef(Promise.resolve());
  const synced = useRef(new Set()); // names already sent to the tab this load
  const oldScript = useRef(false);
  const tabOp = (fn) => {
    chain.current = chain.current.then(fn).catch((err) => {
      if (err.message === 'OLD_SCRIPT') {
        if (!oldScript.current) toast('To keep deck settings in the decks tab, update the Apps Script (see the README).', 'info');
        oldScript.current = true;
      } else if (/invalid token/i.test(err.message)) onTokenRejected();
      else toast(`Couldn't save to the decks tab: ${err.message}`);
    });
  };
  const writeCell = (r, key, value) => {
    const t = deckTab.current;
    return saveField({
      collection: { appsScriptUrl: person.appsScriptUrl, tab: t.tab },
      card: { row: r.row, name: r.raw ?? r.name },
      key, value, token: latest.current.token, columns: t.columns, headers: t.headers,
    });
  };
  const forgetEmpty = (name) => setPrefs((p) => ({ ...p, empty: p.empty.filter((n) => !sameName(n, name)) }));
  // A row for a deck that has none (the script won't make a second one).
  const addRow = async (name, s) => {
    const t = deckTab.current;
    if (!t || oldScript.current) return null;
    const data = await appendRow(person, {
      tab: t.tab, token: latest.current.token,
      headers: [t.headers[t.columns.name], t.headers[t.columns.format], t.headers[t.columns.size]],
      values: [name, FORMATS[s.format].label, s.size],
    });
    const r = { row: data.row, name, format: s.format, size: s.size };
    t.rows.set(name.toLowerCase(), r);
    bump();
    forgetEmpty(name);
    if (data.existing) await putSettings(name, s);
    return r;
  };
  const putSettings = async (name, s) => {
    const r = rowOf(name);
    if (!r) { await addRow(name, s); return; }
    await writeCell(r, 'format', FORMATS[s.format].label);
    await writeCell(r, 'size', s.size);
  };

  // Decks without a row get one, with this browser's settings, once editing
  // is unlocked. Nothing already in the tab is changed.
  useEffect(() => {
    if (others.status !== 'ready' || !deckTab.current || !canEdit || oldScript.current) return;
    for (const d of list) {
      const key = d.name.toLowerCase();
      if (rowOf(d.name) || synced.current.has(key)) continue;
      if (d.count === 0 && !prefs.empty.some((n) => sameName(n, d.name))) continue; // the unused default
      synced.current.add(key);
      const s = settingsOf(d.name);
      tabOp(() => (rowOf(d.name) ? null : addRow(d.name, s)));
    }
  }, [others.status, canEdit, list, tabVersion]); // eslint-disable-line react-hooks/exhaustive-deps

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
    if ((cards.length || rowOf(from)) && !canEdit) { onLocked(); return false; }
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
    if (deckTab.current && canEdit) {
      const s = settingsOf(from);
      synced.current.add(to.toLowerCase());
      tabOp(async () => {
        const r = rowOf(from);
        if (!r) { await addRow(to, s); return; }
        await writeCell(r, 'name', to);
        deckTab.current.rows.delete(from.toLowerCase());
        deckTab.current.rows.set(to.toLowerCase(), { ...r, name: to, raw: to });
        bump();
        forgetEmpty(to);
      });
    }
    return true;
  };

  const deleteNow = (deck) => {
    const cards = members(deck);
    if ((cards.length || rowOf(deck)) && !canEdit) { onLocked(); return false; }
    if (deckTab.current) {
      // Clear the deck's row (the name last: saves check the row by its name).
      tabOp(async () => {
        const r = rowOf(deck);
        if (!r) return;
        await writeCell(r, 'format', '');
        await writeCell(r, 'size', '');
        await writeCell(r, 'name', '');
        deckTab.current.rows.delete(deck.toLowerCase());
        bump();
      });
    }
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
    settingsSync: deckTab.current ? (canEdit ? 'saved' : 'locked') : 'browser',
    renameDeck: (deck, raw) => whenLoaded({ kind: 'rename', deck, raw }),
    deleteDeck: (deck) => whenLoaded({ kind: 'delete', deck }),
  };
}

// The decks tab: Name, Format and Size in row 1, one deck per row.
const DECK_TAB = 'decks';
function readDeckTab(tab, data) {
  const find = (h) => data.headers.findIndex((x) => x.trim().toLowerCase() === h);
  // The script finds rows by a column headed exactly "Name".
  const columns = { name: data.headers.indexOf('Name'), format: find('format'), size: find('size') };
  if (Object.values(columns).some((i) => i < 0)) return { error: `the ${tab} tab needs the headers Name, Format and Size in row 1.` };
  const rows = new Map();
  data.rows.forEach((r, i) => {
    const name = String(r[columns.name] ?? '').trim();
    if (!name || rows.has(name.toLowerCase())) return;
    rows.set(name.toLowerCase(), { row: data.firstRow + i, name, raw: String(r[columns.name]), format: parseFormat(r[columns.format]), size: parseSize(r[columns.size]) });
  });
  return { tab, headers: data.headers, columns, rows };
}
function parseFormat(v) {
  const s = String(v ?? '').trim().toLowerCase();
  return Object.keys(FORMATS).find((k) => k === s || FORMATS[k].label.toLowerCase() === s) || null;
}
function parseSize(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 250 ? n : null;
}

function sameDecks(a, b) {
  return Boolean(a && b) && formatDecks(a) === formatDecks(b);
}
