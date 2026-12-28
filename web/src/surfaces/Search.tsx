// Search (#242): the app bar's search box, the search dialog it opens (also Ctrl/Cmd+K, / and View > Find an item,
// state/shortcuts.ts), and Find on map. The dialog lists groups (searchGroups.tsx); arrows move, Enter opens, Page Down
// and Page Up go between groups, Ctrl/Cmd+Enter shows every match in this plan on the map, Grid or Gantt.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { isEmpty, parseQuery, tooLong } from '../../../shared/search';
import { drawable, freshPicks, planPool, type Recent } from '../model/search';
import { clearHits, hits, recent, searchRemote, showHits, stepHit, type Remote } from '../state/search';
import { useGridView } from '../state/gridViews';
import { usePlan, useStore, useView } from '../state/hooks';
import { sprints } from '../state/sprints';
import { people } from '../state/team';
import { useDecOn } from '../state/decisions';
import { useRaidOn } from '../state/raid';
import type { Computed, Plan } from '../model/types';
import { today } from '../../../shared/dates';
import { isMac } from '../state/platform';
import { KEY } from '../state/shortcuts';
import { setView } from '../state/store';
import { IconButton } from '../ui/controls';
import { useBack } from '../ui/back';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { Empty } from '../ui/parts';
import { openFind } from './Find';
import { buildGroups, type Ctx, type Group, type Opt } from './searchGroups';

/** Where focus was when the dialog opened: an action run from it starts there, so a dialog it opens returns there. */
let findFrom: HTMLElement | null = null;
const WAIT_MS = 120;

/** Text with each matched word in a <mark>. */
function hi(s: string | undefined, ws: string[]): ReactNode {
  if (!ws.length || !s) return s;
  const lo = s.toLowerCase(), on = new Uint8Array(s.length), out: ReactNode[] = [];
  for (const w of ws) for (let i = lo.indexOf(w); i >= 0; i = lo.indexOf(w, i + 1)) on.fill(1, i, i + w.length);
  let i = 0; while (i < s.length) { let j = i; while (j < s.length && on[j] === on[i]) j++; out.push(on[i] ? <mark key={i}>{s.slice(i, j)}</mark> : s.slice(i, j)); i = j }
  return out;
}

/** The filters the box can add, as chips; a chip already in the query shows with × to take it out. */
const CHIPS: [string, string, RegExp][] = [
  ['type:', 'Type', /(^|\s)type:("[^"]*"?|\S*)/i], ['status:', 'Status', /(^|\s)status:("[^"]*"?|\S*)/i], ['owner:', 'Owner', /(^|\s)owner:("[^"]*"?|\S*)/i],
  ['release:', 'Release', /(^|\s)release:("[^"]*"?|\S*)/i], ['plan:', 'Plan', /(^|\s)plan:("[^"]*"?|\S*)/i], ['label:', 'Label', /(^|\s)label:("[^"]*"?|\S*)/i], ['late', 'Late', /(^|\s)late(?=\s|$)/i], ['at-risk', 'At risk', /(^|\s)at-?risk(?=\s|$)/i],
];
function Chips({ q, setQ }: { q: string; setQ: (s: string) => void }) {
  return <div className="qf-chips" role="group" aria-label="Filters" onMouseDown={e => e.preventDefault()}>{CHIPS.map(([add, label, re]) => {
    const m = re.exec(q);
    return m ? <button key={add} type="button" className="chip qf-chip on" aria-label={`Remove filter ${m[0].trim()}`} onClick={() => setQ((q.slice(0, m.index) + q.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trimStart())}>{m[0].trim()}<Ico n="x" /></button>
      : <button key={add} type="button" className="chip qf-chip" onClick={() => setQ(`${q.trimEnd()}${q.trim() ? ' ' : ''}${add}${add.endsWith(':') ? '' : ' '}`)}>{label}</button>;
  })}</div>;
}

/** What a recent pick of the open plan is called now; null once it is gone. */
function nameIn(S: Plan, C: Computed, p: Recent): string | null {
  const x = p.kind === 'rel' ? S.releases.find(r => r.id === p.id) : p.kind === 'item' ? C.map[p.id] : undefined;
  if (x) return x.name || 'Untitled';
  const e = p.kind === 'dec' ? S.decisions?.find(d => d.id === p.id) : p.kind === 'raid' ? S.raid?.find(r => r.id === p.id) : undefined;
  return e ? e.title || 'Untitled' : null;
}

/** The server's answer for the query, debounced; dropped when a newer query replaced it. */
function useRemote(open: boolean, q: string, cur: string | null): [Remote | null, string] {
  const [st, setSt] = useState<{ q: string; r: Remote | null; err: string }>({ q: '', r: null, err: '' });
  const pq = parseQuery(q), live = open && !isEmpty(pq) && !tooLong(q, pq);
  useEffect(() => {
    if (!live) return;
    let gone = false;
    const ac = new AbortController();
    const t = setTimeout(() => {
      searchRemote(q, cur ?? '', ac.signal).then(r => { if (!gone) setSt({ q, r, err: '' }) },
        (e: Error) => { if (!gone) setSt({ q, r: null, err: 'Couldn\'t search other plans: ' + e.message }) });
    }, WAIT_MS);
    return () => { gone = true; clearTimeout(t); ac.abort() };
  }, [live, q, cur]);
  return live && st.q === q ? [st.r, st.err] : [null, ''];
}

export function QuickFind() {
  const open = useView().findOpen, { S, C } = usePlan(), cur = useStore(s => s.cur?.id ?? null), rec = recent.use(), sp = sprints.use(), ppl = people.use(), plans = useStore(s => s.plans);
  const decOn = useDecOn(), raidOn = useRaidOn(), pool = useMemo(() => (open && cur ? planPool(S, C, decOn, raidOn, today()) : []), [open, cur, S, C, decOn, raidOn]);
  const planNames = useMemo(() => plans.map(p => p.name), [plans]);
  const [q, setQRaw] = useState(''), [at, setAt] = useState(0), [more, setMoreS] = useState<Set<string>>(new Set()), qref = useRef<HTMLInputElement>(null), back = useBack(() => qref.current);
  // Opening starts a fresh search: adjust state while rendering rather than in an effect.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) { setWasOpen(open); if (open) { setQRaw(''); setAt(0); setMoreS(new Set()) } }
  const setQ = (s: string) => { setQRaw(s); setAt(0); setMoreS(new Set()) };
  const query = useMemo(() => parseQuery(q), [q]), [remote, remoteErr] = useRemote(open, q, cur);
  const close = () => { back.stay(); setView({ findOpen: false }) };
  const runCmd = (run: () => void) => { const from = findFrom; close(); setTimeout(() => { if (from?.isConnected) from.focus(); run() }) };
  const ctx: Ctx = { pool, sprints: sp, teams: ppl?.teams ?? [], planNames, q, query, S, cur, remote, remoteErr, more, close, setQ, setMore: k => setMoreS(new Set(more).add(k)), runCmd };
  const { groups, planHits } = open ? buildGroups(ctx, { ...rec, picks: freshPicks(rec.picks, plans, cur, p => nameIn(S, C, p)) }) : { groups: [], planHits: [] };
  const flat: { o: Opt; g: Group }[] = groups.flatMap(g => [...g.rows, ...(g.more ? [g.more] : [])].map(o => ({ o, g })));
  const sel = Math.min(at, Math.max(0, flat.length - 1));
  useEffect(() => { document.getElementById('qf-o' + sel)?.scrollIntoView?.({ block: 'nearest' }) }, [sel, flat.length]);
  const onMap = () => { if (!planHits.length) return; close(); showHits(q, planHits.map(h => h.id)) };
  const pick = (i: number) => { const x = flat[i]; if (x) x.o.run() };
  const key = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return }
    // The list keys belong to the search field; Tab moves on to the chips and buttons as usual.
    if (e.target !== qref.current) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (flat.length) setAt((sel + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length); return }
    if (e.key === 'Enter') { e.preventDefault(); if (e.ctrlKey || e.metaKey) onMap(); else pick(sel); return }
    if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault(); if (!flat.length) return;
      // The first row of the next (Page Up: previous) group.
      const gi = groups.indexOf(flat[sel]!.g), n = groups.length, step = e.key === 'PageUp' ? -1 : 1;
      for (let k = 1; k <= n; k++) { const g = groups[(gi + step * k + n) % n]!, j = flat.findIndex(x => x.g === g); if (j >= 0) { setAt(j); return } }
    }
  };
  let idx = 0;
  return <DialogShell open={open} onClose={() => setView({ findOpen: false })} top className="flush qf-dlg" id="qf" label="Search" dismiss="any" onKeyDown={key}
    // A pick moves focus to the editor; only a plain close goes back to where it was.
    onOpenAutoFocus={e => { findFrom = document.activeElement as HTMLElement | null; back.onOpenAutoFocus(e) }} onCloseAutoFocus={back.onCloseAutoFocus}>
    <input id="qf-q" ref={qref} className="qf-q" type="text" role="combobox" aria-expanded="true" aria-controls="qf-list" aria-autocomplete="list" autoComplete="off" spellCheck={false}
      aria-label="Search items, releases, plans, people and sprints, or run an action. Filters: type:, status:, owner:, release:, plan:, label:, late, at-risk" placeholder="Search, or type a filter like owner:"
      aria-activedescendant={flat.length ? 'qf-o' + sel : undefined} value={q} onChange={e => { setQRaw(e.target.value); setAt(0) }} />
    <Chips q={q} setQ={setQ} />
    <div id="qf-list" className="qf-list" role="listbox" aria-label="Results" onMouseDown={e => e.preventDefault()}>
      {groups.map(g => <div key={g.key} role="group" className="qf-g" aria-labelledby={'qf-g-' + g.key}>
        <div className="qf-gh" role="presentation"><span id={'qf-g-' + g.key}>{g.total ? `${g.title} · ${g.total}` : g.title}</span>
          {g.key === 'tp' && planHits.length ? <button type="button" className="btn quiet qf-onmap" id="qf-onmap" onClick={onMap}><Ico n="map" />{`Show ${planHits.length} on the map`}<kbd>{KEY.onMap}</kbd></button> : null}</div>
        {g.note ? <Empty className="qf-none" role="presentation">{g.note}</Empty> : null}
        {[...g.rows, ...(g.more ? [g.more] : [])].map(o => { const i = idx++; return <div key={o.key} id={'qf-o' + i} className={'qf-o' + (i === sel ? ' on' : '') + (o === g.more ? ' qf-more' : '')} role="option" aria-selected={i === sel} aria-label={o.label}
          onClick={() => pick(i)} onMouseMove={() => { if (i !== sel) setAt(i) }}>
          {o.icon}{o.code !== undefined ? <span className="qf-cd">{o.code}</span> : null}
          <span className="qf-tx"><span className="qf-nm">{hi(o.name, query.words)}</span>{o.snip ? <span className="qf-sn">{hi(o.snip, query.words)}</span> : null}</span>
          {o.sub ? <span className="qf-ow">{hi(o.sub, query.words)}</span> : null}{o.kbd ? <kbd className="vkb">{o.kbd}</kbd> : o.st ? <span className="qf-st">{o.st}</span> : null}</div> })}
      </div>)}
      {!groups.length ? <Empty className="qf-none" role="presentation" icon="search">{cur || q.trim() ? 'Nothing matches.' : 'Open a plan first.'}</Empty> : null}
    </div>
    <p className="qf-foot"><span className="qf-fk"><kbd>↑</kbd><kbd>↓</kbd>{' choose · '}<kbd>PgDn</kbd>{' next group · '}</span><kbd>Enter</kbd>{' open · '}<span className="qf-fk"><kbd>{KEY.onMap}</kbd>{' show on map · '}</span><kbd>Esc</kbd>{' close'}</p>
  </DialogShell>;
}

/** The app bar's search box: a button that looks like a field and opens the dialog. Just the icon on narrow windows. */
export function SearchBox() {
  return <Tip tip={`Search (${KEY.find} or /)`}><button type="button" className="btn srch-box" id="srch-box" aria-keyshortcuts={isMac ? 'Meta+K Control+K /' : 'Control+K /'} onClick={openFind}>
    <Ico n="search" /><span className="srch-ph">Search…</span><kbd className="vkb" aria-hidden="true">{KEY.find}</kbd></button></Tip>;
}

const VIEW_NAME: Record<string, string> = { map: 'map', grid: 'Grid', gantt: 'Gantt' };
const SEL = (id: string) => `#grid :is(.b,.mk,.xk,.xb,.lr)[data-id="${id}"],#ganttv :is(.tll,.tk,.tko,.tmk,.tsum)[data-id="${id}"]`;
// Grid cells take a tint rather than a ring each, so a matching row reads as one band.
const CELL = (id: string) => `#gridv td[data-id="${id}"]`;
// Everything else fades (--hit-dim) while the bar is up; the Gantt's pinned label column stays opaque over the bars, so
// its contents dim, not the cell. Kept in the bar's own <style> (lists.css says why).
const HIT_CSS = '#app [data-id]{scroll-margin-bottom:var(--hit-clear)}'
  + '#grid :is(.b,.mk,.xk,.xb,.lr),#gridv td[data-id],#ganttv :is(.tll>*,.tk,.tko,.tmk,.tsum){opacity:var(--hit-o,var(--hit-dim))}';
/** Find on map: every match stands out and the rest dims (lists.css, while the bar is up), on the Map, Grid and Gantt;
 * ‹ › step through them, Esc or × clears it. Ids are [\w-] by norm(), so they are safe in a selector. */
export function HitBar() {
  const h = hits.use(), cur = useStore(s => s.cur?.id), { view, calendar, poker, retro, decisions, raid, report, roadmap, prioRows } = useView(), { S, C } = usePlan(), { V } = useGridView();
  const can = useMemo(() => drawable(S, C, view, prioRows, V), [S, C, view, prioRows, V]);
  if (!h || h.plan !== cur || view === 'rel' || calendar || poker || retro || decisions || raid || report || roadmap) return null;
  const cur1 = h.ids[h.at]!, n = h.ids.length, off = h.ids.filter(id => !can.has(id)).length, where = VIEW_NAME[view] ?? 'view';
  const css = `${HIT_CSS}${h.ids.map(SEL).join(',')}{--hit-o:1;outline:var(--hit-ring);outline-offset:2px}${SEL(cur1)}{outline:var(--hit-ring-at)}`
    + `${h.ids.map(CELL).join(',')}{--hit-o:1;background:var(--hit-bg)}${CELL(cur1)}{background:var(--hit-bg-at)}`;
  return <><style>{css}</style><div id="hitbar" className="bulk hitbar" role="toolbar" aria-label="Matches on the map">
    {off === n ? <span className="bulk-n" id="hit-n" aria-live="polite">{`None of ${n} on the ${where}`}</span>
      : <span className="bulk-n" id="hit-n" aria-live="polite">{`${h.at + 1} of ${n}`}{off ? <><span className="hitbar-off">{` · ${off} not on the ${where}`}</span><span className="hitbar-off2">{` · ${off} hidden`}</span></> : null}</span>}
    <span className="hitbar-q">{h.q}</span>
    <IconButton icon="chev-left" id="hit-prev" label="Previous match" disabled={off === n} onClick={() => stepHit(-1)} />
    <IconButton icon="chev-right" id="hit-next" label="Next match" disabled={off === n} onClick={() => stepHit(1)} />
    <IconButton icon="x" id="hit-x" label="Clear matches (Esc)" onClick={clearHits} />
  </div></>;
}
