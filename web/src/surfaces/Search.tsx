// Search (#242): the app bar's search box, the search dialog it opens (also Ctrl/Cmd+K, / and View > Find an item,
// state/shortcuts.ts), and Find on map. The dialog lists groups (searchGroups.tsx) in a cmdk list (ui/cmd.tsx); arrows
// move, Enter opens, Page Down and Page Up go between groups, Ctrl/Cmd+Enter shows every match in this plan on the map,
// Grid or Gantt.
import { footBar } from '../ui/foot';
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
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
import { loadArchived, setView } from '../state/store';
import { IconButton } from '../ui/controls';
import { useBack } from '../ui/back';
import { Cmd, CmdAside, CmdGroup, CmdInput, CmdItem, CmdList, useMarked } from '../ui/cmd';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { Empty } from '../ui/parts';
import { openFind } from './Find';
import { itemGroups, itemName, selRows, STEP_HINT, stepTitle, type At } from './searchItem';
import { findItem } from './commands';
import { buildGroups, PAGE, type Ctx, type Opt } from './searchGroups';

const WAIT_MS = 120;
const LABEL = 'Search items, releases, plans, people and sprints, or run an action. Filters: type:, status:, owner:, release:, plan:, label:, late, at-risk';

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
  return <CmdAside className="qf-chips" role="group" aria-label="Filters" onMouseDown={e => e.preventDefault()}>{CHIPS.map(([add, label, re]) => {
    const m = re.exec(q);
    return m ? <button key={add} type="button" className="chip qf-chip on" aria-label={`Remove filter ${m[0].trim()}`} onClick={() => setQ((q.slice(0, m.index) + q.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trimStart())}>{m[0].trim()}<Ico n="x" /></button>
      : <button key={add} type="button" className="chip qf-chip" onClick={() => setQ(`${q.trimEnd()}${q.trim() ? ' ' : ''}${add}${add.endsWith(':') ? '' : ' '}`)}>{label}</button>;
  })}</CmdAside>;
}

/** What a recent pick of the open plan is called now; null once it is gone. */
function nameIn(S: Plan, C: Computed, p: Recent): string | null {
  const x = p.kind === 'rel' ? S.releases.find(r => r.id === p.id) : p.kind === 'item' ? C.map[p.id] : undefined;
  if (x) return x.name || 'Untitled';
  const e = p.kind === 'dec' ? S.decisions?.find(d => d.id === p.id) : p.kind === 'raid' ? S.raid?.find(r => r.id === p.id) : undefined;
  return e ? e.title || 'Untitled' : null;
}

/** The server's answer for the query, debounced; dropped when a newer query replaced it. */
function useRemote(q: string, cur: string | null): [Remote | null, string] {
  const [st, setSt] = useState<{ q: string; r: Remote | null; err: string }>({ q: '', r: null, err: '' });
  const pq = parseQuery(q), live = !isEmpty(pq) && !tooLong(q, pq);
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

/** How close to the end of a long group the list is scrolled before it draws more of it. */
const NEAR = 400;
function Row({ o, words, more }: { o: Opt; words: string[]; more?: boolean }) {
  return <CmdItem k={o.key} className={'qf-o' + (more ? ' qf-more' : '')} aria-label={o.label} onPick={o.run}>
    {o.icon}{o.code !== undefined ? <span className="qf-cd">{o.code}</span> : null}
    <span className="qf-tx"><span className="qf-nm">{hi(o.name, words)}</span>{o.snip ? <span className="qf-sn">{hi(o.snip, words)}</span> : null}</span>
    {o.sub ? <span className="qf-ow">{hi(o.sub, words)}</span> : null}{o.st ? <span className="qf-st">{o.st}</span> : null}{o.kbd ? <kbd className="vkb">{o.kbd}</kbd> : null}{o.next ? <Ico n="chev-right" c="qf-nx" /> : o.on ? <Ico n="check" c="qf-now" /> : null}
  </CmdItem>;
}

/** The marked item's actions, as a button for people who don't know the key. */
function ItemActs({ has, open }: { has: (k: string) => boolean; open: (k: string) => void }) {
  const k = useMarked();
  return has(k) ? <button type="button" className="btn quiet qf-onmap" id="qf-acts" onClick={() => open(k)}><Ico n="more" />Actions<kbd>{KEY.find}</kbd></button> : null;
}

const shut = () => setView({ findOpen: false });
export function QuickFind() {
  const open = useStore(s => s.v.findOpen), input = useRef<HTMLInputElement>(null), back = useBack(() => input.current);
  // A pick moves focus to the editor; only a plain close goes back to where it was.
  return <DialogShell open={open} onClose={shut} top className="flush qf-dlg" id="qf" label="Search" dismiss="any" onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') e.preventDefault() }}
    onOpenAutoFocus={back.onOpenAutoFocus} onCloseAutoFocus={back.onCloseAutoFocus}>
    <Palette input={input} close={() => { const give = back.stay(); shut(); return give }} />
  </DialogShell>;
}

/** The dialog's inside, drawn only while it is open, so each opening is a fresh search. */
function Palette({ input, close }: { input: RefObject<HTMLInputElement | null>; close: () => () => void }) {
  const { S, C } = usePlan(), cur = useStore(s => s.cur?.id ?? null), rec = recent.use(), sp = sprints.use(), ppl = people.use(), plans = useStore(s => s.plans), arch = useStore(s => s.archList);
  useEffect(() => { void loadArchived() }, []);
  const decOn = useDecOn(), raidOn = useRaidOn(), pool = useMemo(() => (cur ? planPool(S, C, decOn, raidOn, today()) : []), [cur, S, C, decOn, raidOn]);
  const planNames = useMemo(() => plans.map(p => p.name), [plans]);
  const [q, setQRaw] = useState(''), [more, setMore] = useState<ReadonlyMap<string, number>>(new Map()), list = useRef<HTMLDivElement>(null);
  const setQ = (s: string) => { setQRaw(s); setMore(new Map()) };
  // The item whose actions are up, and which of its values is being picked; null: the search itself.
  const [step, setStep] = useState<At | null>(null), n = step ? C.map[step.id] : undefined, to = (at: At | null) => { setStep(at); setQ('') };
  const target = findItem.use(), T = target ? C.map[target] : undefined;
  const query = useMemo(() => parseQuery(q), [q]), [remote, remoteErr] = useRemote(step ? '' : q, cur);
  // An action starts from where search was opened, so a dialog it opens returns there.
  const runCmd = (run: () => void) => { const give = close(); setTimeout(() => { give(); run() }) };
  // Someone else deleted the item search was opened on: nothing is marked, so Enter doesn't take the row that moved up.
  const [had] = useState(!!T), lost = had && !T && !q;
  const grow = (k: string) => setMore(m => new Map(m).set(k, (m.get(k) ?? 0) + PAGE));
  const ctx: Ctx = { pool, sprints: sp, teams: ppl?.teams ?? [], planNames, plans, arch, q, query, S, cur, remote, remoteErr, more, close, done: shut, setQ, grow, runCmd,
    sel: T ? { name: itemName(C, T), rows: selRows(runCmd, C, T, s => to({ id: T.id, step: s, direct: true })) } : null };
  const { groups, planHits } = step ? { groups: itemGroups(ctx, C, S, step, to), planHits: [] } : buildGroups(ctx, { ...rec, picks: freshPicks(rec.picks, plans, cur, p => nameIn(S, C, p)) });
  const onMap = () => { if (!planHits.length) return; close(); showHits(q, planHits.map(h => h.id)) };
  const title = !step ? '' : n ? stepTitle(C, n, step.step) : 'This item was deleted';
  const back = () => to(n && step?.step && !step.direct ? { id: step.id } : null);
  const rows = new Map(groups.flatMap(g => g.rows.map(o => [o.key, o.item] as const))), acts = (k: string | undefined) => { const id = k === undefined ? undefined : rows.get(k); if (id && C.map[id]) to({ id }) };
  // A long group is drawn a part at a time: the next part as the list nears the end of this one.
  const scrolled = () => {
    const box = list.current, end = box?.querySelector<HTMLElement>('[data-grow]'); if (!box || !end) return;
    if (end.getBoundingClientRect().top < box.getBoundingClientRect().bottom + NEAR) grow(end.dataset.grow!);
  };
  return <Cmd label={title || LABEL} groups={groups.map(g => [...g.rows, ...(g.more ? [g.more] : [])].map(o => o.key))} start={lost ? null : step?.step && !q ? groups[0]?.rows.find(o => o.on)?.key ?? null : undefined} reset={`${step?.id ?? ''}/${step?.step ?? ''}/${q}/${lost}`} className="qf-cmd"
    onKeyDown={(e, marked) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Enter' && mod) { e.preventDefault(); onMap() }
      else if (e.key.toLowerCase() === 'k' && mod) { e.preventDefault(); acts(marked) }
      else if (e.key === 'Backspace' && step && !q && !e.repeat) { e.preventDefault(); back() }
    }}>
    {step ? <CmdAside className="qf-step"><IconButton icon="chev-left" id="qf-back" className="sm quiet" label="Back" tip="Back (Backspace)" onClick={() => { back(); input.current?.focus() }} /><span className="qf-step-n">{title}</span></CmdAside> : null}
    {/* Focus stays in the box from step to step, so where it leads is said. */}
    <p className="vh" role="status">{step ? `${title}. Backspace goes back.` : ''}</p>
    <CmdInput ref={input} className="qf-q" placeholder={!step ? 'Search, or type a filter like owner:' : !n ? 'Backspace goes back to search' : step.step ? STEP_HINT[step.step] : 'What do you want to do?'} value={q} onValueChange={setQ} />
    {step ? null : <Chips q={q} setQ={setQ} />}
    <div id="qf-list" className="qf-list" ref={list} onMouseDown={e => e.preventDefault()} onScroll={scrolled}>
      <CmdList label="Results">
        {groups.map(g => <CmdGroup key={g.key} data-g={g.key} id={'qf-g-' + g.key} title={g.total && !step ? `${g.title} · ${g.total}` : g.title}>
          {g.note ? <Empty className="qf-none" role="presentation">{g.note}</Empty> : null}
          {g.rows.map(o => <Row key={o.key} o={o} words={query.words} />)}
          {g.more ? <Row o={g.more} words={[]} more /> : null}
          {g.grow ? <p className="qf-grow" role="presentation" data-grow={g.key}>{`${g.rows.length} of ${g.total} shown. Scroll for more.`}</p> : null}
        </CmdGroup>)}
        {!groups.length ? <Empty className="qf-none" role="presentation" icon="search">{cur || q.trim() ? 'Nothing matches.' : 'Open a plan first.'}</Empty> : null}
      </CmdList>
    </div>
    <CmdAside className="qf-foot"><span className="qf-hint"><span className="qf-fk"><kbd>↑</kbd><kbd>↓</kbd>{' choose · '}<kbd>PgDn</kbd>{' group · '}</span><kbd>Enter</kbd>{step ? ' pick · ' : ' open · '}{step ? <><kbd>Backspace</kbd>{' back'}</> : <><kbd>Esc</kbd>{' close'}</>}</span>
      {step ? null : <ItemActs has={k => rows.get(k) !== undefined} open={k => { acts(k); input.current?.focus() }} />}
      {planHits.length ? <button type="button" className="btn quiet qf-onmap" id="qf-onmap" onClick={onMap}><Ico n="map" />{`Show ${planHits.length} on the map`}<kbd>{KEY.onMap}</kbd></button> : null}</CmdAside>
  </Cmd>;
}

/** The search box in the app bar and, with rail, at the top of the sidebar: a button that looks like a field and opens the
 * dialog. In the app bar it is just the icon on narrow windows. From the drawer, the drawer closes first. */
export function SearchBox({ rail }: { rail?: boolean }) {
  return <Tip tip={`Search (${KEY.find} or /)`}><button type="button" className={rail ? 'btn rail-srch' : 'btn srch-box'} id={rail ? 'rail-srch' : 'srch-box'} aria-keyshortcuts={isMac ? 'Meta+K Control+K /' : 'Control+K /'} onClick={() => { if (rail) setView({ railOpen: false }); openFind() }}>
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
  return <><style>{css}</style><div id="hitbar" ref={footBar} className="bulk hitbar" role="toolbar" aria-label="Matches on the map">
    {off === n ? <span className="bulk-n" id="hit-n" aria-live="polite">{`None of ${n} on the ${where}`}</span>
      : <span className="bulk-n" id="hit-n" aria-live="polite">{`${h.at + 1} of ${n}`}{off ? <><span className="hitbar-off">{` · ${off} not on the ${where}`}</span><span className="hitbar-off2">{` · ${off} hidden`}</span></> : null}</span>}
    <span className="hitbar-q">{h.q}</span>
    <IconButton icon="chev-left" id="hit-prev" label="Previous match" disabled={off === n} onClick={() => stepHit(-1)} />
    <IconButton icon="chev-right" id="hit-next" label="Next match" disabled={off === n} onClick={() => stepHit(1)} />
    <IconButton icon="x" id="hit-x" label="Clear matches (Esc)" onClick={clearHits} />
  </div></>;
}
