// Right-click menus (decision 55): one Radix ContextMenu for the whole page. A capture-phase listener works out what
// was right-clicked (an item, the multi-selection, a dependency line, a step header, a plan or release in the sidebar,
// empty map space, an OOO block you may change) and opens the menu there through a hidden trigger; anything else, and every text field, keeps the
// browser's own menu. The ContextMenu key and Shift+F10 open it on the focused element, a long press on touch.
// Each entry runs an action the page already has.
import { KEY } from '../state/shortcuts';
import * as CM from '@radix-ui/react-context-menu';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addPreview, addSpot, type AddPut } from '../model/addAt';
import { withTasks } from '../model/convert';
import { viewTree } from '../model/gridView';
import { parentNow, parentsOf } from '../model/items';
import { useGridView } from '../state/gridViews';
import { askType, duplicateAll, moveUnder, nameNext } from '../state/rowEdits';
import { exportText } from '../model/export';
import { tasksUnder } from '../model/compute';
import { KIND, TYPES, XS } from '../model/core';
import type { Item, ItemType, LinkType } from '../model/types';
import { download } from '../state/api';
import { fileSafe } from '../model/fileName';
import { addAt, addHome, addItem, collapseFeatures, expandAll, openRel, zoomBy, zoomTo } from '../state/actions';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { del, go, reveal } from '../state/items';
import { addRaid, useRaidOn } from '../state/raid';
import { calendar, editOoo } from '../state/ooo';
import type { DayType, Half } from '../../../shared/timeoff';
import { delRel, relShow } from '../state/releases';
import { archivePlan, canEdit, duplicatePlan, editView, mutate, openPlan, restorePlan, setView, store, toast } from '../state/store';
import { Ico } from '../ui/Icon';
import { CtxItem as I, CtxSep as Sep, CtxSub as Sub, inFlow, POP_PAD } from '../ui/menus';
import { bulkStatus, chainAll, clearGrpAll, deleteAll, mselClear, setRelAll } from './Bulk';
import { isGrp } from '../model/grpDates';
import { statuses, stOf } from '../model/statuses';
import { planDelAsk } from './DeletePlan';
import { mayDelete } from '../model/mayDelete';
import { people } from '../state/team';
import { openCal } from './Editor';
import { setStatus } from './ItemEditor';
import { addLine, lineLink } from './mapDrag';
import { openItemPage } from '../state/itemRoute';
import { openItem } from './QuickEdit';
import { moveCard } from './Board';
import { current as storyNow, move as storyMove } from './Story';

type Tgt = { k: 'item'; id: string } | { k: 'multi' } | { k: 'line'; id: string; from: string } | { k: 'step'; s: number }
  | { k: 'plan'; id: string } | { k: 'rel'; id: string } | { k: 'map' } | { k: 'ooo'; id: number };

/** What a right-click on t is for, or null to leave the browser's menu (text fields, anything without actions). */
function resolve(t: Element): Tgt | null {
  if (t.closest('input,textarea,select,a[href],[contenteditable]:not([contenteditable=false]),.menu,[role=dialog]')) return null;
  const { v, plan: { C } } = store.get(), d = (s: string) => t.closest<HTMLElement>(s)?.dataset;
  let x;
  if ((x = d('#ooo-grid button[data-ooo], #ooo-month button[data-ooo]'))) return { k: 'ooo', id: +x.ooo! };
  if ((x = d('#plans [data-plan]'))) return { k: 'plan', id: x.plan! };
  // A viewer's plan (#375): no menu that only changes it.
  const ro = !canEdit(store.get());
  if ((x = d('[data-rp]')) && x.rp) return { k: 'rel', id: x.rp };
  if ((x = d('#grid [data-rmk]'))) return { k: 'rel', id: x.rmk! };
  if ((x = d('#relv .rr[data-rel]'))) return { k: 'rel', id: x.rel! };
  if (ro && t.closest('#grid .lk[data-lk],#grid .lnh[data-li],#grid .ch[data-step]')) return null;
  if ((x = d('#grid .lk[data-lk]'))) return { k: 'line', id: x.lk!, from: x.from! };
  if ((x = d('#grid .lnh[data-li]'))) { const l = lineLink(+x.li!); return l ? { k: 'line', ...l } : null }
  if ((x = d('#grid .ch[data-step]'))) return { k: 'step', s: +x.step! };
  if ((x = d('#grid [data-id],#ganttv [data-id],#kanv [data-id],#smv .sm-card[data-id],#gridv [data-open],#gridv td[data-id]'))) {
    const id = x.id ?? x.open!; if (!C.map[id]) return null;
    return v.msel.length > 1 && v.msel.includes(id) && !ro ? { k: 'multi' } : { k: 'item', id };
  }
  if (t.closest('#grid .chart,#grid .labels')) return { k: 'map' };
  return null;
}

/** Where focus goes when the menu closes: what was right-clicked, else (it was deleted) the row after it, the row
 * before it, or its view. */
interface Back { el: HTMLElement | null; box: HTMLElement | null; near: string[] }
function backOf(el: Element, t: Tgt): Back {
  const box = el.closest<HTMLElement>('#grid,#ganttv,#gridv'), rows = box && t.k === 'item' ? [...box.querySelectorAll<HTMLElement>('[data-id][tabindex]')] : [];
  const i = t.k === 'item' ? rows.findIndex(r => r.dataset.id === t.id) : -1;
  return { el: el instanceof HTMLElement ? el : null, box, near: i < 0 ? [] : [rows[i + 1]?.dataset.id, rows[i - 1]?.dataset.id].filter((x): x is string => !!x) };
}
function backTo(b: Back | null) {
  if (!b) return;
  const o = { preventScroll: true }, box = b.box?.isConnected ? b.box : null;
  if (b.el?.isConnected) { b.el.focus(o); if (document.activeElement === b.el) return }
  if (!box) return;
  const r = b.near.map(id => box.querySelector<HTMLElement>(`[data-id="${id}"][tabindex]`)).find(Boolean);
  if (r) r.focus(o); else (box.querySelector<HTMLElement>(':scope > .gt') ?? box.closest<HTMLElement>('[tabindex]') ?? box).focus(o);
}

/** Long press on touch: how long, and how far the finger may drift. */
const HOLD = 550, DRIFT = 10;

export function ContextMenus() {
  const [tgt, setTgt] = useState<Tgt | null>(null), trig = useRef<HTMLSpanElement>(null), from = useRef<Back | null>(null);
  useEffect(() => {
    const open = (el: Element, t: Tgt, x: number, y: number) => {
      from.current = backOf(el, t); setTgt(t);
      trig.current!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    };
    const at = (el: Element) => { const r = el.getBoundingClientRect(); return [r.left + Math.min(16, r.width / 2), r.bottom] as const };
    // A long press: where it started (null when none is pending), its timer, and whether it fired in this touch, so the
    // browser's own long-press menu and the click as the finger lifts are skipped.
    let hold: { x: number; y: number } | null = null, tm: number | undefined, held = false;
    const cancel = () => { clearTimeout(tm); hold = null };
    const menu = (e: MouseEvent) => {
      if (e.target === trig.current) return;
      if (held) { e.preventDefault(); return }
      cancel();
      const el = e.target as Element, t = resolve(el); if (!t) return;
      e.preventDefault(); e.stopPropagation();
      const [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : at(el); open(el, t, x, y);
    };
    const key = (e: KeyboardEvent) => {
      if (!(e.key === 'ContextMenu' || e.shiftKey && e.key === 'F10')) return;
      let el = document.activeElement; if (!el || el === document.body) return;
      if (el.matches('.gt')) el = el.querySelector('td.gsel') ?? el;
      const t = resolve(el); if (!t) return;
      e.preventDefault(); e.stopPropagation(); open(el, t, ...at(el));
    };
    const down = (e: PointerEvent) => {
      cancel(); held = false; if (e.pointerType !== 'touch') return;
      const el = e.target as Element, t = resolve(el); if (!t) return;
      hold = { x: e.clientX, y: e.clientY }; tm = window.setTimeout(() => { hold = null; held = true; open(el, t, e.clientX, e.clientY) }, HOLD);
    };
    const move = (e: PointerEvent) => { if (hold && Math.abs(e.clientX - hold.x) + Math.abs(e.clientY - hold.y) > DRIFT) cancel() };
    const click = (e: MouseEvent) => { if (held) { held = false; e.preventDefault(); e.stopPropagation() } };
    document.addEventListener('contextmenu', menu, true); document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', down, true); document.addEventListener('pointermove', move, true);
    // Lifting the finger after a long press would end the touch on the page and close the menu just opened.
    const lift = (e: TouchEvent) => { if (held) e.preventDefault() };
    document.addEventListener('pointerup', cancel, true); document.addEventListener('pointercancel', cancel, true); document.addEventListener('click', click, true);
    document.addEventListener('touchend', lift, { capture: true, passive: false });
    return () => {
      clearTimeout(tm);
      document.removeEventListener('contextmenu', menu, true); document.removeEventListener('keydown', key, true);
      document.removeEventListener('pointerdown', down, true); document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', cancel, true); document.removeEventListener('pointercancel', cancel, true); document.removeEventListener('click', click, true);
      document.removeEventListener('touchend', lift, true);
    };
  }, []);
  return <CM.Root modal={false} onOpenChange={o => { if (!o) setTgt(null) }}>
    <CM.Trigger asChild><span ref={trig} className="cm-anchor" aria-hidden="true"></span></CM.Trigger>
    <CM.Portal>
      <CM.Content id="cm" className="menu" aria-label="Actions" collisionPadding={POP_PAD} loop style={inFlow('context-menu')}
        // Focus goes back to what was right-clicked when it can hold focus; an action that moved focus keeps it.
        onCloseAutoFocus={e => { e.preventDefault(); const a = document.activeElement; if (!a || a === document.body || a === trig.current) backTo(from.current) }}>
        {tgt ? <Body t={tgt} /> : null}
      </CM.Content>
    </CM.Portal>
  </CM.Root>;
}

function Body({ t }: { t: Tgt }) {
  switch (t.k) {
    case 'item': return <ItemMenu id={t.id} />;
    case 'multi': return <MultiMenu />;
    case 'line': return <LineMenu id={t.id} from={t.from} />;
    case 'step': return <StepMenu s={t.s} />;
    case 'plan': return <PlanMenu id={t.id} />;
    case 'rel': return <RelMenu id={t.id} />;
    case 'map': return <MapMenu />;
    case 'ooo': return <OooMenu id={t.id} />;
  }
}

const later = (f: () => void) => requestAnimationFrame(f);
/** Opens an objective's or feature's panel on its Start (startBy) or Due field. */
const fieldAt = (id: string, f: 'startBy' | 'due') => later(() => { openItem(id, { full: true, key: true }); later(() => document.querySelector<HTMLElement>(`#dr [data-f="${f}"]`)?.focus()) });
/** A status mark (docs/DESIGN.md, Status glyphs) in a menu item's icon column. */
const Mk = ({ c }: { c: string }) => <span className="cm-mk"><span className={c}></span></span>;
const STMK: Record<string, (v: string) => string> = { ms: v => v === 'done' ? 'dia reached' : 'dia', ext: v => 'xq ' + v };
/** Kind marks as Find draws them: objectives and features take icons, the rest their map glyph. */
const KMK: Record<string, string> = { task: 'dot', ms: 'dia', ext: 'xq' };
/** The kind's marker in Add menus: the map's own shape where it has one, else an icon. */
export const KindMark = ({ k }: { k: string }) => KMK[k] ? <Mk c={KMK[k]} /> : <Ico n={k === 'obj' ? 'tree' : k === 'rel' ? 'flag' : 'gantt'} />;
/** A submenu whose one entry does it: a second, deliberate step before deleting. */
const Confirm = ({ label, sure, onFire }: { label: string; sure: string; onFire: () => void }) =>
  <Sub id="del" label={label} icon="trash" className="danger"><I data-cm="del-yes" className="danger" onSelect={onFire}><Ico n="trash" />{sure}</I></Sub>;
function RelSub({ ids, feat }: { ids: string[]; feat?: boolean }) {
  const { S } = usePlan(), set = (r: string) => feat ? mutate((_, C) => { C.map[ids[0]!]!.rel = r }) : setRelAll(ids, r);
  return <Sub id="rel" label="Move to release" icon="flag">
    {feat ? null : <I data-rel="" onSelect={() => set('')}><Ico n="gantt" />Same as feature</I>}<I data-rel="-" onSelect={() => set(feat ? '' : '-')}><Ico n="x" />No release</I>
    {S.releases.length ? <Sep /> : null}{S.releases.map(r => <I key={r.id} data-rel={r.id} onSelect={() => set(r.id)}><Ico n="flag" />{r.name || 'Untitled release'}</I>)}
  </Sub>;
}

function ItemMenu({ id }: { id: string }) {
  // The menu stays mounted through its close animation, after Delete has removed the item.
  const { S, C } = usePlan(), view = useStore(s => s.v.view), gv = useGridView().V, tree = view === 'grid' && viewTree(gv), grid = view === 'grid', map = view === 'map', raidOn = useRaidOn(), edit = useCanEdit(), n = C.map[id]; if (!n) return null;
  const leaf = n.type === 'task' || n.type === 'ms' || n.type === 'ext', grp = n.type === 'obj' || n.type === 'feat';
  const L = statuses(S), opts: [string, string][] = n.type === 'ms' ? [['todo', 'When links are met'], ['done', 'Reached']] : n.type === 'ext' ? XS : L.map(s => [s.id, s.name]);
  const cur = n.type === 'ms' && n.status !== 'done' ? 'todo' : n.type === 'task' ? stOf(L, n).id : n.status, under = grp ? tasksUnder(C, n).length : 0;
  const fold = grp ? <I data-cm="fold" onSelect={() => editView((_, C) => { C.map[id]!.collapsed = !C.map[id]!.collapsed })}><Ico n={n.collapsed ? 'unfold' : 'fold'} />{n.collapsed ? 'Expand' : 'Collapse'}</I> : null;
  if (!edit) return <>
    <p className="cm-hd">{`${KIND[n.type]} ${C.lbl[id] || ''}`}</p>
    <I data-cm="panel" onSelect={() => later(() => openItem(id, { full: true, key: true }))}><Ico n="panel" />Open in panel<kbd className="vkb">{KEY.edit}</kbd></I>
    <I data-cm="page" onSelect={() => later(() => openItemPage(id))}><Ico n="maximize" />Open page</I>
    {fold}
  </>;
  return <>
    <p className="cm-hd">{`${KIND[n.type]} ${C.lbl[id] || ''}`}</p>
    {leaf ? <I data-cm="quick" onSelect={() => later(() => openItem(id, { el: document.querySelector(`[data-id="${id}"]`) }))}><Ico n="pencil" />Quick edit<kbd className="vkb">Enter</kbd></I> : null}
    <I data-cm="panel" onSelect={() => later(() => openItem(id, { full: true, key: true }))}><Ico n="panel" />Open in panel<kbd className="vkb">{KEY.edit}</kbd></I>
    <I data-cm="page" onSelect={() => later(() => openItemPage(id))}><Ico n="maximize" />Open page</I>
    {view === 'board' && n.type === 'task' ? <Sub id="move" label="Move to" icon="board">{L.filter(s => s.id !== cur).map(s => <I key={s.id} data-mv={s.id} onSelect={() => moveCard(id, s.id)}><Mk c={'dot ' + s.cat} />{s.name}</I>)}</Sub>
      : view === 'story' && n.type === 'task' ? <StoryMove id={id} />
      : leaf && !n.xref ? <Sub id="status" label="Status" icon="status">{opts.map(([v, l]) => <I key={v} data-st={v} onSelect={() => setStatus(id, v)}><Mk c={STMK[n.type]?.(v) ?? 'dot ' + (L.find(s => s.id === v)?.cat ?? v)} />{l}{v === cur ? <Ico n="check" c="cm-on" /> : null}</I>)}</Sub> : null}
    <Sep />
    <I data-cm="dep" onSelect={() => later(() => { openItem(id, { full: true }); later(() => document.getElementById('f-pick')?.click()) })}><Ico n="link" />Add dependency<kbd className="vkb">{KEY.link}</kbd></I>
    {raidOn ? <I data-cm="raid" onSelect={() => later(() => addRaid([id]))}><Ico n="alert" />New risk or issue</I> : null}
    {map || tree ? <Sub id="ins" label={map ? 'Add' : 'Insert row'} icon="plus"><AddSub id={id} grid={tree ? { prio: gv.sort.length > 0 } : undefined} /></Sub> : null}
    {n.type === 'task' ? <I data-cm="after" onSelect={() => addItem('task', n.parent, n.id)}><Ico n="plus" />Add a task after it</I> : null}
    {grp ? <I data-cm="add" onSelect={() => addItem(n.type === 'obj' ? 'feat' : 'task', id)}><Ico n="plus" />{n.type === 'obj' ? 'Add a feature' : 'Add a task'}</I> : null}
    {fold}
    {grp ? <Sub id="gd" label="Target dates" icon="calendar">
      <I data-cm="gd-sb" onSelect={() => fieldAt(id, 'startBy')}><Ico n="calendar" />Set target start…</I>
      <I data-cm="gd-due" onSelect={() => fieldAt(id, 'due')}><Ico n="calendar" />Set target end…</I>
      {n.startBy || n.due ? <I data-cm="gd-clear" onSelect={() => clearGrpAll([id])}><Ico n="x" />Clear dates</I> : null}
    </Sub> : null}
    {grid ? <><I data-cm="dup" onSelect={() => duplicateAll([id])}><Ico n="copy" />{`Duplicate${withTasks(C, n)}`}</I><UnderSub ids={[id]} /><TypeSub ids={[id]} /></> : null}
    {n.type === 'task' || n.type === 'feat' ? <RelSub ids={[id]} feat={n.type === 'feat'} /> : null}
    <Sep />
    <Confirm label="Delete" sure={grp ? `Delete ${C.lbl[id]} with ${under} ${under === 1 ? 'task' : 'tasks'}` : `Delete ${C.lbl[id]}`} onFire={() => del(id)} />
  </>;
}

/** Move to…: the parents every one of ids can go in (#565). */
export function UnderSub({ ids }: { ids: string[] }) {
  const { C } = usePlan(), its = ids.map(id => C.map[id]).filter((n): n is Item => !!n), t = its[0]?.type;
  const marks = its.every(n => n.type === 'ms' || n.type === 'ext'); if (!t || t === 'obj' || !marks && its.some(n => n.type !== t)) return null;
  const cur = its.length === 1 ? parentNow(its[0]!) : null, ps = parentsOf(C, t).map(p => p.id === '' && its.some(n => n.type !== t) ? { ...p, name: 'Their sections (top)' } : p);
  return <Sub id="under" label="Move to" icon="tree">{ps.map(p => <I key={p.id} data-under={p.id} onSelect={() => moveUnder(ids, p.id)}><span className="cm-nm" style={{ paddingLeft: `calc(${p.lvl}*var(--s4))` }}>{p.name}</span>{p.id === cur ? <Ico n="check" c="cm-on" /> : null}</I>)}</Sub>;
}
/** Change type: what it drops is asked first (TypeDialog). */
export function TypeSub({ ids }: { ids: string[] }) {
  const { C } = usePlan(), ts = new Set(ids.map(id => C.map[id]?.type)), cur = ts.size === 1 ? [...ts][0] : null;
  return <Sub id="type" label="Change type" icon="swap">{ADDS.map(t => <I key={t} data-type={t} disabled={t === cur} onSelect={() => later(() => askType(ids, t))}><KindMark k={t} />{KIND[t]}{t === cur ? <Ico n="check" c="cm-on" /> : null}</I>)}</Sub>;
}

/** Add › Above or Below (#219), remembered for the session. */
let addBelow = true;
const ADDS: ItemType[] = ['task', 'feat', 'obj', 'ms', 'ext'];
/** Add › on a map row (#219): Above or Below it, then a new task, feature, objective, milestone or external there, each
 * saying where it lands or why it can't. The one highlighted draws the insertion line on the map. */
/** grid: in the Grid's outline (#565), or its priority order; the new row's Name opens there instead of quick edit. */
function AddSub({ id, grid }: { id: string; grid?: { prio: boolean } | undefined }) {
  const { S, C } = usePlan(), mapPrio = useStore(s => s.v.prioRows), prioRows = grid ? grid.prio : mapPrio, [below, setBelow] = useState(addBelow), [hi, setHi] = useState<ItemType | null>(null);
  const spots = useMemo(() => C.map[id] ? ADDS.map(t => [t, addSpot(C, id, t, below, prioRows)] as const) : [], [C, id, below, prioRows]);
  const on = spots.find(([t]) => t === hi)?.[1];
  useLayoutEffect(() => {
    if (!hi || !on || 'no' in on) return;
    const p = addPreview(S, store.get().v, hi, on.put, prioRows);
    return p ? addLine(p.prev, p.next, p.lv, `New ${KIND[hi].toLowerCase()} ${on.ph}`) : undefined;
  }, [S, prioRows, hi, on]);
  const n = C.map[id]; if (!n) return null;
  const add = (t: ItemType, put: AddPut) => {
    setHi(null); const nw = addAt(t, put);
    if (grid) { later(() => nameNext.set(nw)); return }
    later(() => { openItem(nw, { key: true }); reveal(nw); setTimeout(() => { const f = document.querySelector<HTMLInputElement>('#q-name,#f-name'); f?.focus(); f?.select() }) });
  };
  const dir = (b: boolean) => (e: Event) => { e.preventDefault(); addBelow = b; setBelow(b) };
  return <>
    <CM.RadioGroup className="seg cm-seg" value={below ? 'below' : 'above'} aria-label="Where">
      <CM.RadioItem asChild value="above" onSelect={dir(false)}><button data-ins="above"><Ico n="arrow-up" />Above</button></CM.RadioItem>
      <CM.RadioItem asChild value="below" onSelect={dir(true)}><button data-ins="below"><Ico n="arrow-down" />Below</button></CM.RadioItem>
    </CM.RadioGroup>
    <p className="cm-hd">{`${below ? 'Below' : 'Above'} ${C.lbl[id] || ''} ${n.name}`}</p>
    {spots.map(([t, s]) => <I key={t} data-add={t} disabled={'no' in s} onSelect={'no' in s ? undefined : () => add(t, s.put)} onFocus={() => setHi(t)} onBlur={() => setHi(null)}>
      <KindMark k={t} />{KIND[t]}<span className="msub cm-at">{'no' in s ? s.no : s.ph}</span>
    </I>)}
  </>;
}

function MultiMenu() {
  const { S, C } = usePlan(), ids = store.get().v.msel.filter(id => C.map[id]), n = ids.length, bar = (b: string) => later(() => document.getElementById(b)?.click());
  const grps = ids.filter(id => isGrp(C.map[id]!));
  return <>
    <p className="cm-hd">{`${n} selected`}</p>
    <Sub id="status" label="Status" icon="status">{statuses(S).map(s => <I key={s.id} data-st={s.id} onSelect={() => bulkStatus(ids, s.id)}><Mk c={'dot ' + s.cat} />{s.name}</I>)}</Sub>
    <I data-cm="owner" onSelect={() => bar('bulk-ow-btn')}><Ico n="user" />Set owner…</I>
    <RelSub ids={ids} />
    <I data-cm="dates" onSelect={() => bar('bulk-dt-btn')}><Ico n="calendar" />Shift dates…</I>
    {grps.length ? <>
      <I data-cm="gd-sb" onSelect={() => bar('bulk-gd-btn')}><Ico n="calendar" />Set start…</I>
      <I data-cm="gd-due" onSelect={() => bar('bulk-gd-btn')}><Ico n="calendar" />Set target end…</I>
      <I data-cm="gd-clear" onSelect={() => clearGrpAll(grps)}><Ico n="x" />Clear dates</I>
    </> : null}
    <I data-cm="chain" onSelect={() => chainAll(ids)}><Ico n="link" />Link in order</I>
    <Sep />
    <Confirm label="Delete" sure={`Delete ${n} items`} onFire={() => deleteAll(ids)} />
    <I data-cm="clear" onSelect={mselClear}><Ico n="x" />Clear selection</I>
  </>;
}

function LineMenu({ id, from }: { id: string; from: string }) {
  const { C } = usePlan(), l = C.map[id]?.deps.find(x => x.id === from); if (!l) return null;
  const edit = (f: (S: Item['deps'][number] | undefined) => void) => mutate((_, C) => f(C.map[id]?.deps.find(x => x.id === from)));
  return <>
    <p className="cm-hd">{`${C.lbl[from]} → ${C.lbl[id]}`}</p>
    <Sub id="type" label="Link type" icon="swap">{(Object.keys(TYPES) as LinkType[]).map(k => <I key={k} data-lt={k} onSelect={() => edit(x => { if (x) x.type = k })}>{`${k}: ${TYPES[k]}`}{k === l.type ? <Ico n="check" c="cm-on" /> : null}</I>)}</Sub>
    <I data-cm="lag" onSelect={() => later(() => go(id, from))}><Ico n="clock" />{`Lag${l.lag ? ` (${l.lag})` : ''}…`}</I>
    <Sep />
    <I data-cm="unlink" className="danger" onSelect={() => mutate((_, C) => { const o = C.map[id]; if (o) o.deps = o.deps.filter(x => x.id !== from) })}><Ico n="unlink" />Delete link</I>
  </>;
}

function StepMenu({ s }: { s: number }) {
  const { S } = usePlan(), own = !!S.stepW?.[s];
  return <>
    <p className="cm-hd">{`Step ${s}`}</p>
    <I data-cm="st-reset" disabled={!own} onSelect={() => mutate(S => { if (S.stepW) delete S.stepW[s] })}><Ico n="reset" />Reset step width</I>
    <I data-cm="st-all" onSelect={() => later(() => openCal())}><Ico n="settings" />Change step widths in Plan settings</I>
  </>;
}

/** Plan actions act on the open plan, so a plan that isn't open is opened first. */
const onPlan = (id: string, f: () => void | Promise<void>) => async () => { if (store.get().cur?.id !== id && !await openPlan(id)) return; await f() };
function PlanMenu({ id }: { id: string }) {
  const arch = store.get().archList.find(p => p.id === id), p = store.get().plans.find(p => p.id === id) ?? arch, name = p?.name || 'Untitled plan', manage = !p?.my_access || p.my_access === 'manage';
  const rename = () => { later(() => { const t = document.getElementById('ttl') as HTMLInputElement | null; t?.focus(); t?.select() }) };
  const json = () => { const S = store.get().plan.S; download('relyk-chains-' + fileSafe(S.title) + '.json', exportText(S)) };
  return <>
    <p className="cm-hd">{name}</p>
    <I data-cm="p-open" onSelect={() => void onPlan(id, () => {})()}><Ico n="folder-open" />Open</I>
    {manage ? <I data-cm="p-rename" onSelect={() => void onPlan(id, rename)()}><Ico n="rename" />Rename</I> : null}
    <I data-cm="p-dup" onSelect={() => void onPlan(id, duplicatePlan)()}><Ico n="copy" />Duplicate</I>
    <I data-cm="p-json" onSelect={() => void onPlan(id, json)()}><Ico n="download" />Export plan file (JSON)</I>
    {!manage ? null : arch === p && arch ? <><Sep />
      <I data-cm="p-unarch" onSelect={() => void restorePlan(id)}><Ico n="undo" />Restore</I>
      {mayDelete({ ...arch, my: arch.my_access }, people.get()?.me) ? <I data-cm="p-del" onSelect={() => later(() => planDelAsk.set({ id, name }))}><Ico n="trash" />Delete for good…</I> : null}</>
      : <><Sep /><I data-cm="p-arch" onSelect={() => void onPlan(id, archivePlan)()}><Ico n="archive" />Archive</I></>}
  </>;
}

function RelMenu({ id }: { id: string }) {
  const { C } = usePlan(), edit = useCanEdit(), x = C.rel.find(r => r.r.id === id); if (!x) return null;
  return <>
    <p className="cm-hd">{x.r.name || 'Untitled release'}</p>
    <I data-cm="r-page" onSelect={() => openRel(id)}><Ico n="flag" />Open release page</I>
    {edit ? <I data-cm="r-edit" onSelect={() => later(() => { setView({ selRel: id, sel: null }); later(() => document.getElementById('f-name')?.focus()) })}><Ico n="pencil" />Edit</I> : null}
    <I data-cm="r-map" onSelect={() => { relShow(id); setView({ view: 'map', selRel: id, sel: null }) }}><Ico n="map" />Show on the map</I>
    {edit ? <><Sep /><Confirm label="Delete" sure={`Delete ${x.r.name || 'the release'}. Its tasks stay where they are`} onFire={() => delRel(id)} /></> : null}
  </>;
}

function MapMenu() {
  const { C } = usePlan(), edit = useCanEdit(), sel = store.get().v.sel, home = (k: 'feat' | 'task') => addHome(C, sel, k);
  const add: [string, ReactNode, (() => void) | null][] = [
    ['obj', 'Objective', () => addItem('obj')], ['feat', 'Feature', home('feat') && (() => addItem('feat', home('feat')!.id))],
    ['task', 'Task', home('task') && (() => addItem('task', home('task')!.id))], ['ms', 'Milestone', () => addItem('ms')], ['ext', 'External dependency', () => addItem('ext')],
  ];
  return <>
    {edit ? <><Sub id="add" label="Add" icon="plus">{add.map(([k, l, f]) => <I key={k} data-add={k} disabled={!f} onSelect={f ?? undefined}><KindMark k={k} />{l}</I>)}</Sub>
    <Sep /></> : null}
    <I data-cm="zin" onSelect={() => zoomBy(1)}><Ico n="zoom-in" />Zoom in</I>
    <I data-cm="zout" onSelect={() => zoomBy(-1)}><Ico n="zoom-out" />Zoom out</I>
    <I data-cm="zfit" onSelect={() => zoomTo(1)}><Ico n="reset" />Reset zoom to 100%</I>
    <Sep />
    <I data-cm="exp" onSelect={expandAll}><Ico n="unfold" />Expand all</I>
    <I data-cm="col" onSelect={collapseFeatures}><Ico n="fold" />Collapse features</I>
  </>;
}

/** A time off block (#207): set every working day to PTO or Holiday, a one-day PTO entry to a full day, a morning or
 * an afternoon when half days are allowed (#202), and the form (where OOO's times are set). The server refuses Holiday
 * days past what's left; that shows as a toast. */
function OooMenu({ id }: { id: number }) {
  const data = calendar.use(), o = data?.ooo.find(x => x.id === id); if (!o) return null;
  const all = (t: DayType) => o.days.length > 0 && o.days.every(d => d.type === t);
  const set = (t: DayType) => { if (!all(t)) editOoo(o, { days: [], type: t }).catch((e: Error) => toast(e.message)) };
  const types: [DayType, string][] = [['pto', 'All PTO'], ['holiday', 'All Holiday']];
  const one = o.days.length === 1 && o.days[0]!.type === 'pto' && (data!.half_days || o.days[0]!.half) ? o.days[0]! : null;
  const halves: [Half | '', string][] = [['', 'Full day'], ['am', 'Morning'], ['pm', 'Afternoon']];
  const setHalf = (h: Half | '') => { if (one && (one.half ?? '') !== h) editOoo(o, { days: [h ? { day: one.day, type: 'pto', half: h } : { day: one.day, type: 'pto' }] }).catch((e: Error) => toast(e.message)) };
  return <>
    <p className="cm-hd">{data!.people.find(p => p.id === o.person_id)?.name ?? 'Time off'}</p>
    {o.days.length ? <>{types.map(([t, l]) => <I key={t} data-type={t} onSelect={() => set(t)}><span className={'cm-mk tt-sw ' + t} aria-hidden="true"></span>{l}{all(t) ? <Ico n="check" c="cm-on" /> : null}</I>)}<Sep /></> : null}
    {one ? <>{halves.map(([h, l]) => <I key={h} data-half={h} onSelect={() => setHalf(h)}>{l}{(one.half ?? '') === h ? <Ico n="check" c="cm-on" /> : null}</I>)}<Sep /></> : null}
    <I data-cm="ooo-open" onSelect={() => later(() => document.querySelector<HTMLElement>(`#ooo-grid button[data-ooo="${id}"]`)?.click())}><Ico n="pencil" />Change or delete…</I>
  </>;
}

/** The Story map's Move to (#484): a feature, then a slice; the single-pointer way to do what dragging a card does. */
function StoryMove({ id }: { id: string }) {
  const { M } = storyNow();
  return <Sub id="move" label="Move to" icon="storymap">{M.cols.map(c => <Sub key={c.feat.id} id={'mvf-' + c.feat.id} label={c.feat.name || 'Untitled'}>
    {M.rows.map(r => {
      const here = M.cell(c.feat.id, r.id).some(x => x.id === id);
      return <I key={r.id} data-mv={c.feat.id + ':' + r.id} disabled={here} onSelect={() => storyMove(id, c.feat.id, r.id)}>{r.name}{here ? <Ico n="check" c="cm-on" /> : null}</I>;
    })}
  </Sub>)}</Sub>;
}
