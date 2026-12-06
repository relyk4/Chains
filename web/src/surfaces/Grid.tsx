// The Grid view (grid.js): the plan as a spreadsheet. Arrow keys and Tab move the selected cell (Tab leaves the Grid
// past either end), Enter, F2, a double click or a second click edits it. Each cell editor keeps its own local value
// while it's open (web/ARCHITECTURE.md, Reading state), and commits once on Enter, Tab, change (selects) or blur.
import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent as RPointerEvent } from 'react';
import { clampLag, dn, fd, KIND, lagTxt, link, mk, nid, okd, XS, XSL } from '../model/core';
import { today } from '../../../shared/dates';
import { downOf, held, idk, lateHeld, lvlOf, prioPut, rowsVisible, tasksUnder } from '../model/compute';
import type { Computed, Item, ItemType, Link, LinkType, Plan, Row } from '../model/types';
import { usePlan, useStore, useView } from '../state/hooks';
import { Hsb, hsBusyWhen, hsFit, hsReveal, useHScroll } from '../state/hscroll';
import { GNMIN, gnMax, gnWidth, setGnW, sizes, useSizes } from '../state/sizes';
import { editView, mutate, pollBusyWhen, store, toast } from '../state/store';
import { openItem } from './QuickEdit';
import { mselRange } from './Bulk';
import { DateField, readDate } from '../ui/DateField';
import { OwnerOut } from '../ui/controls';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Fcs, KindGlyph, Tk } from './rowbits';
import { K, LS } from '../state/prefs';
import { inFlow, usePopClass } from '../ui/menus';
import * as PO from '@radix-ui/react-popover';
import { setSp } from './ItemEditor';

interface Col { k: string; l: string; w: number; d?: 1 }
const GCOLS: Col[] = [
  { k: 'name', l: 'Name', w: 0 }, { k: 'key', l: 'Ticket', w: 110 }, { k: 'kind', l: 'Type', w: 120 }, { k: 'owner', l: 'Owner', w: 130 },
  { k: 'status', l: 'Status', w: 150 }, { k: 'startBy', l: 'Start by', w: 112, d: 1 }, { k: 'due', l: 'Due', w: 112, d: 1 }, { k: 'startedOn', l: 'Started', w: 112, d: 1 }, { k: 'doneOn', l: 'Done', w: 112, d: 1 },
  { k: 'rel', l: 'Release', w: 150 }, { k: 'deps', l: 'Depends on', w: 230 }, { k: 'step', l: 'Step', w: 64 }, { k: 'prio', l: 'Priority', w: 84 }, { k: 'sp', l: 'Story points', w: 96 }, { k: 'flags', l: 'Flags', w: 190 }, { k: 'notes', l: 'Notes', w: 280 }];
const GEDIT: Record<string, string[]> = { obj: ['name', 'key', 'owner', 'notes'], feat: ['name', 'key', 'owner', 'rel', 'deps', 'notes'], task: ['name', 'key', 'owner', 'status', 'startBy', 'due', 'startedOn', 'doneOn', 'rel', 'deps', 'prio', 'sp', 'notes'], ms: ['name', 'owner', 'status', 'due', 'deps', 'notes'], ext: ['name', 'key', 'owner', 'status', 'due', 'doneOn', 'deps', 'notes'] };
// The Name column's width is --gnw on #gridv (#91); its header's right edge drags to resize it, Left/Right (Shift: 50px)
// step it and a second press within 500ms resets it. A press there is stopped, so it selects no cell.
let gn: { x0: number; w0: number; w: number; prev: number | null; on: boolean } | null = null, gnRaf = 0, gnTap: { ts: number; x: number } | null = null;
const gnW = () => gridEl()?.clientWidth || 0;
function gnEnd(cancel: boolean) {
  if (!gn) return; const g = gn; gn = null; cancelAnimationFrame(gnRaf); gnRaf = 0;
  if (!g.on) return; gnTap = null; document.documentElement.classList.remove('gndrag');
  if (cancel) setGnW(g.prev, gnW(), true); else setGnW(g.w, gnW());
}
addEventListener('pointermove', (e: PointerEvent) => {
  if (!gn) return;
  if (!gn.on) { if (Math.abs(e.clientX - gn.x0) < 3) return; gn.on = true; document.documentElement.classList.add('gndrag') }
  e.preventDefault(); gn.w = gn.w0 + e.clientX - gn.x0;
  if (!gnRaf) gnRaf = requestAnimationFrame(() => { gnRaf = 0; if (gn) setGnW(gn.w, gnW()) });
}, { passive: false });
addEventListener('pointerup', () => gnEnd(false));
addEventListener('pointercancel', () => gnEnd(true));
// Capture, like the other drags: Esc cancels the drag before the page's Esc.
document.addEventListener('keydown', e => { if (e.key === 'Escape' && gn) { e.preventDefault(); e.stopImmediatePropagation(); gnEnd(true) } }, { capture: true });
hsBusyWhen(() => !!gn); pollBusyWhen(() => !!gn);
// Pressing a cell and dragging (#192) keeps the plus cursor until release: html.gtdrag sets it on every element with
// !important, so the cursor no longer follows whatever is under the pointer (read-only cells, the row number, links,
// borders, selected text, or past the Grid). Text still selects for copying; dragstart is blocked on #gridv.
const gtEnd = () => document.documentElement.classList.remove('gtdrag');
addEventListener('pointerup', gtEnd); addEventListener('pointercancel', gtEnd); addEventListener('blur', gtEnd);
function gtDown(e: RPointerEvent) {
  if (e.button !== 0 || e.pointerType === 'touch') return;
  const tg = e.target as HTMLElement, td = tg.closest('td[data-k]');
  if (!td || td.classList.contains('editing') || tg.closest('a[href],input,select,textarea,button')) return;
  document.documentElement.classList.add('gtdrag');
}
function NameEdge({ w, W }: { w: number; W: number }) {
  const down = (e: RPointerEvent) => {
    e.stopPropagation(); if (e.button !== 0) return; e.preventDefault();
    const t = gnTap, dbl = t && e.timeStamp - t.ts < 500 && Math.abs(e.clientX - t.x) < 6; gnTap = dbl ? null : { ts: e.timeStamp, x: e.clientX };
    if (dbl) setGnW(null, W);
    const w0 = gnWidth(W); gn = { x0: e.clientX, w0, w: w0, prev: sizes().gnW, on: false };
  };
  const key = (e: KeyboardEvent) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); e.stopPropagation(); setGnW(gnWidth(gnW()) + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 50 : 10), gnW()) };
  return <div data-tip="Drag to resize the Name column. Double-click to reset it" className="gnw sep sep-v" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Name column width" aria-valuemin={GNMIN} aria-valuemax={gnMax(W)} aria-valuenow={w} onPointerDown={down} onKeyDown={key} onClick={e => e.stopPropagation()}></div>;
}
const canEdit = (it: Item | undefined, k: string) => !!(it && GEDIT[it.type]?.includes(k));
const DATES: Record<string, true> = { startBy: true, due: true, startedOn: true, doneOn: true };
type Fld = Record<string, string>;
const fld = (it: Item) => it as unknown as Fld;

const findRef = (C: Computed, tok: string) => { const t = tok.toLowerCase(); return C.refC.get(t) || C.refK.get(t) || null };
// The shown ID, unless typing it back would not find this item (duplicate key, or a key that reads as an outline number).
const refTxt = (C: Computed, id: string) => findRef(C, C.lbl[id]!) === C.map[id] ? C.lbl[id] : C.code[id];
const depsText = (C: Computed, it: Item) => C.own(it).map(l => `${refTxt(C, l.id)} ${l.type}${lagTxt(l).replace('−', '-')}${l.st === 'blocked' ? ' (blocked)' : ''}`).join(', ');
/** A cell's text for editing. Priority is the task's rank, blank when it has none. */
const cellVal = (C: Computed, it: Item, k: string) => k === 'deps' ? depsText(C, it) : k === 'key' ? (it.type === 'ext' ? it.ref : it.key) || '' : k === 'prio' ? String(C.rank[it.id] || '') : k === 'sp' ? (it.sp === undefined ? '' : String(it.sp)) : fld(it)[k] || '';

function statusLabel(C: Computed, it: Item) {
  if (it.type === 'task') return ({ todo: 'Not started', doing: 'In progress', done: 'Done', blocked: 'Blocked' } as Fld)[it.status];
  if (it.type === 'ms') return C.done(it.id) ? 'Reached' : 'Open';
  if (it.type === 'ext') return XSL[it.status];
  return '';
}
export function StatusCell({ C, it }: { C: Computed; it: Item }) {
  const s = statusLabel(C, it);
  return s ? <span className="gst"><KindGlyph C={C} n={it} />{s}</span> : null;
}
/** The date and link flags of a task, milestone or external item, as chips. */
export function Flags({ C, it }: { C: Computed; it: Item }) {
  const oot = useStore(s => s.plan.oo.get(it.id));
  if (!['task', 'ms', 'ext'].includes(it.type)) return null;
  const f = C.df[it.id] || {}, o: [string, string][] = [];
  if (it.type === 'task' && C.eff[it.id] === 'blocked') o.push(['chip late bad', 'Blocked']);
  else if (held(C, it.id)) o.push(['chip late bad', 'Held by blocker']);
  if (f.od) o.push(['chip late', `Overdue ${f.od}d`]); else if (f.ls) o.push(['chip late', `Late start ${f.ls}d`]);
  if (f.rk && !f.od) o.push(['chip late rk', 'At risk']);
  if (lateHeld(C, it.id) && !f.od) o.push(['chip late rk', 'Held by overdue']);
  if (C.warn[it.id]) o.push(['chip late bad', 'Link conflict']);
  return <>{o.map(([c, t], i) => <Fragment key={c + t}>{i ? ' ' : null}<i className={c}>{t}</i></Fragment>)}{oot ? <>{o.length ? ' ' : null}<OwnerOut tip={oot} /></> : null}</>;
}

function Cell({ S, C, it, k, wrap }: { S: Plan; C: Computed; it: Item; k: string; wrap: boolean }) {
  const dv = (v?: string) => v ? <span data-tip={v}>{fd(dn(v)!)}</span> : null;
  const rn = (id?: string) => S.releases.find(r => r.id === id)?.name;
  switch (k) {
    case 'key': return <Tk S={S} it={it}>{(it.type === 'ext' ? it.ref : it.key) || ''}</Tk>;
    case 'kind': return <>{KIND[it.type] + (it.type === 'ext' && it.team ? ' · ' + it.team : '')}</>;
    case 'owner': return <>{it.owner}</>;
    case 'status': return <StatusCell C={C} it={it} />;
    case 'startBy': case 'startedOn': return it.type === 'task' ? dv(fld(it)[k]) : null;
    case 'due': return ['task', 'ms', 'ext'].includes(it.type) ? dv(it.due) : null;
    case 'doneOn': return it.type === 'task' || it.type === 'ext' ? dv(it.doneOn) : null;
    case 'rel': {
      if (it.type === 'feat') return <>{rn(it.rel) || ''}</>;
      if (it.type !== 'task') return null;
      const own = it.rel === '-' ? 'None' : rn(it.rel), inh = rn(C.relOf[it.id]);
      return own ? <>{own}</> : inh ? <span className="muted">{inh}</span> : null;
    }
    case 'deps': return ['task', 'feat', 'ms', 'ext'].includes(it.type) ? <>{depsText(C, it)}</> : null;
    case 'step': return <>{it.type === 'task' ? String(C.step[it.id]) : it.type === 'ms' || it.type === 'ext' ? 'after ' + C.step[it.id] : ''}</>;
    case 'prio': return <>{it.type === 'task' ? String(C.rank[it.id] || '') : ''}</>;
    case 'sp': return <>{it.type === 'task' && it.sp !== undefined ? String(it.sp) : ''}</>;
    case 'flags': return <Flags C={C} it={it} />;
    case 'notes': {
      // Wrapped, the whole note shows; otherwise its first line, and a marker counts the lines it hides.
      const t = it.notes || '', ls = t.split('\n'), more = ls.length - 1;
      return wrap || !more ? <>{t}</> : <span className="gnl"><span>{ls[0]}</span><span className="gnm">{`+${more} line${more > 1 ? 's' : ''}`}</span></span>;
    }
  }
  return null;
}

type GRow = Row | { add: ItemType; parent?: string; lvl: number };
function gridRows(S: Plan, C: Computed, sort: boolean): GRow[] {
  // Sorted by priority there are no objective or feature rows to add under.
  if (sort) return rowsVisible(S, C, { prio: true });
  const vis = rowsVisible(S, C), res: GRow[] = [];
  // A milestone or external shown under a feature or objective counts as part of that group, so the "+ Add" rows come after it.
  const featOf = (x?: Row) => x && 'parent' in x ? (x.type === 'feat' ? x : x.parent && C.map[x.parent]?.type === 'feat' ? C.map[x.parent]! : null) : null;
  const objOf = (x?: Row): Item | null => x && 'parent' in x ? (x.type === 'obj' ? x : x.parent && C.map[x.parent] ? objOf(C.map[x.parent]) : null) : null;
  vis.forEach((r, i) => {
    res.push(r); const nx = vis[i + 1];
    const f = featOf(r); if (f && !f.collapsed && featOf(nx) !== f) res.push({ add: 'task', parent: f.id, lvl: 2 });
    const o = objOf(r); if (o && !o.collapsed && objOf(nx) !== o) res.push({ add: 'feat', parent: o.id, lvl: 1 });
  });
  res.push({ add: 'obj', lvl: 0 });
  return res;
}
const isItem = (r: GRow): r is Item => !('add' in r) && r.type !== 'msh' && r.type !== 'exth' && r.type !== 'nph';

function applyStatus(it: Item, v: string) {
  const t = today(); it.status = v; if (v === 'done') it.blocker = '';
  if (it.type === 'ext') { if (v === 'delivered') { if (!it.doneOn) it.doneOn = t } else it.doneOn = '' }
  if (it.type === 'task') { if (v === 'doing') { if (!it.startedOn) it.startedOn = t; it.doneOn = '' } else if (v === 'done') { if (!it.startedOn) it.startedOn = t; if (!it.doneOn) it.doneOn = t } else if (v === 'todo') { it.startedOn = ''; it.doneOn = '' } else it.doneOn = '' }
}
function parseDeps(C: Computed, it: Item, text: string) {
  const out: Link[] = [], errs: string[] = [], base = it.type === 'feat' ? tasksUnder(C, it).map(t => t.id) : [it.id], bad = new Set([...base, ...downOf(C, base)]);
  // "REF [type][±lag] [(blocked)]". Try the longest reference first, so a key like UDM-1031 isn't read as UDM with a lag of -1031.
  const tail = /^(?:\s*\b(FS|SS|FF|SF)\b)?\s*(?:([+\-−])\s*(\d+)\s*[a-z]*)?\s*(\(?\s*blocked\s*\)?)?$/i;
  for (const raw of String(text || '').split(/[,;\n]+/)) {
    const s = raw.trim(); if (!s) continue;
    let ref: Item | null = null, m: RegExpMatchArray | null = null;
    for (let i = s.length; i > 0 && !ref; i--) { m = s.slice(i).match(tail); if (m) ref = findRef(C, s.slice(0, i).trim()) }
    if (!ref || !m) { errs.push(s); continue }
    if (bad.has(ref.id)) { errs.push(s + ' (would loop)'); continue }
    if (!C.isN(ref.id)) { errs.push(s + ' (link its tasks, not the ' + (ref.type === 'feat' ? 'feature' : ref.type) + ')'); continue }
    if (out.some(l => l.id === ref.id)) continue;
    const old = it.deps.find(l => l.id === ref.id), lag = m[3] ? (m[2] === '+' ? 1 : -1) * +m[3] : 0;
    // A link already there keeps its note and where its line was nudged on the map.
    const l = link(ref.id, (m[1] || old?.type || 'FS').toUpperCase() as LinkType, clampLag(lag), m[4] ? 'blocked' : 'auto', old?.note || ''); if (old?.nudge) l.nudge = old.nudge; out.push(l);
  }
  return { out, errs };
}
/** Writes a typed cell value; false when it couldn't be used (a toast says why). */
function setCell(id: string, k: string, v: string) {
  const C = store.get().plan.C, it = C.map[id]!;
  if (k === 'deps') {
    const { out, errs } = parseDeps(C, it, v);
    if (errs.length) { toast(`Could not use: ${errs.join(', ')}. Use codes like 1.2.2, ticket keys or X3, with an optional type such as SS+1.`); return false }
    mutate((_S, C) => { const keep = it.deps.filter(l => !C.isN(l.id)); it.deps = [...out, ...keep] }); return true;
  }
  if (k === 'sp') return setSp(id, v);
  // Priority (#73): n puts the task nth and shifts the rest down; blank takes it off the list.
  if (k === 'prio') {
    const s = String(v).trim(), n = Math.floor(+s);
    if (s && !(n > 0)) { toast('Priority is a whole number from 1 (first), or blank for not prioritized.'); return false }
    if ((s ? String(n) : '') === String(C.rank[id] || '')) return true;
    mutate((S, C) => prioPut(S, C, id, s ? n - 1 : null)); return true;
  }
  mutate(() => {
    if (k === 'status') applyStatus(it, v);
    else if (k === 'key') { if (it.type === 'ext') it.ref = v; else it.key = v }
    else if (DATES[k]) fld(it)[k] = okd(v);
    else fld(it)[k] = v;
    // Typed owner text matches people by name (#200); a person picked before no longer applies.
    if (k === 'owner') delete it.ownerId;
  });
  return true;
}

interface Sel { id: string; k: string }
interface Ed extends Sel { initial?: string }
const gridEl = () => document.getElementById('gridv');

/** The open cell editor: its own value until it commits. */
function Editor({ S, C, it, ed, done }: { S: Plan; C: Computed; it: Item; ed: Ed; done: (mv: [number, number] | null) => void }) {
  const k = ed.k, col = GCOLS.find(c => c.k === k)!, sel = k === 'status' || k === 'rel';
  const [val, setVal] = useState(() => sel ? (k === 'status' ? it.status || '' : it.rel || '') : col.d ? fld(it)[k] || '' : ed.initial ?? cellVal(C, it, k));
  const fin = useRef(false), mv = useRef<[number, number] | null>(null), ref = useRef<HTMLInputElement & HTMLButtonElement>(null), cur = useRef(val);
  useLayoutEffect(() => { cur.current = val });
  const commit = (mv: [number, number] | null, v = cur.current) => {
    if (fin.current) return; fin.current = true;
    if (String(v) !== String(cellVal(C, it, k))) setCell(it.id, k, v);
    done(mv);
  };
  useLayoutEffect(() => {
    // A long value shows from its start; React's select() would scroll to the end.
    // NotesBox focuses its own text area.
    const e = ref.current as HTMLInputElement | null; if (!e) return; e.focus();
    if (e.type === 'text') { if (ed.initial === undefined) { e.select(); e.scrollLeft = 0 } else { const n = e.value.length; e.setSelectionRange(n, n) } }
  // Once, as the editor opens: later keystrokes change ed.initial's meaning, not where the caret starts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); commit([1, 0]) }
    else if (e.key === 'Tab') { e.preventDefault(); commit([0, e.shiftKey ? -1 : 1]) }
    else if (e.key === 'Escape') { e.preventDefault(); fin.current = true; done(null) }
    e.stopPropagation();
  };
  const p = { ref, 'aria-label': `${col.l}, ${C.lbl[it.id]} ${it.name || 'Untitled'}`, onKeyDown: key, onBlur: () => commit(null) };
  if (sel) {
    const opts: [string, string][] = k === 'rel' ? [...(it.type === 'task' ? [['', 'Same as feature'], ['-', 'No release']] as [string, string][] : [['', 'No release']] as [string, string][]), ...S.releases.map(r => [r.id, r.name] as [string, string])]
      : it.type === 'task' ? [['todo', 'Not started'], ['doing', 'In progress'], ['done', 'Done'], ['blocked', 'Blocked']] : it.type === 'ms' ? [['todo', 'When links are met'], ['done', 'Mark as reached']] : XS;
    // The list opens with the editor, and focus moving into it isn't leaving the cell. Closing it ends the edit: a pick
    // has already committed (Radix reports the change first), Esc or a click away leave the value as it was. Enter picks
    // and moves down a row, Tab moves across, as in the other cells. Focus goes back to the Grid once the list has closed: while it's open, its
    // focus trap pulls focus back in, and its own default would focus the gone button.
    return <Select {...p} defaultOpen focusOnClose={() => gridEl()?.focus({ preventScroll: true })} onOpenChange={o => { if (!o) commit(mv.current) }} onBlur={e => { if (e.currentTarget.dataset.state !== 'open') commit(null) }}
      onListKeyDown={e => { if (e.key === 'Enter') mv.current = [1, 0]; else if (e.key === 'Tab') { e.preventDefault(); commit([0, e.shiftKey ? -1 : 1]) } }}
      value={val} onChange={v => { setVal(v); commit(mv.current, v) }} options={opts.map(([v, l]) => ({ v, l }))} />;
  }
  // Opening the calendar moves focus out of the input but not out of the cell; a picked day commits at once. Enter and
  // Tab take the text as the drawer would (12/5/26, Dec 9); text that isn't a date leaves the cell as it was.
  if (col.d) return <DateField {...p} value={val} onChange={setVal} onCommit={v => commit(null, v)} clearable={false}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Tab') { const v = readDate(e.currentTarget.value, false); if (v !== null) cur.current = v } key(e) }}
    onBlur={e => { if (!e.currentTarget.parentElement!.contains(e.relatedTarget)) commit(null) }} />;
  if (k === 'notes') return <NotesBox p={p} val={val} setVal={setVal} commit={commit} cancel={() => { fin.current = true; done(null) }} />;
  return <input {...p} type="text" value={val} onChange={e => setVal(e.target.value)} {...(k === 'prio' ? { inputMode: 'numeric' as const, placeholder: 'Not prioritized' } : k === 'sp' ? { inputMode: 'decimal' as const, placeholder: 'Not estimated' } : k === 'deps' ? { placeholder: 'e.g. 1.2.2, X3 SS+1, UDM-1031' } : {})} />;
}

type EdProps = { 'aria-label': string; onBlur: () => void };
/** The Notes editor: a text area in a pop-up anchored under the cell, growing with the text up to half the window. Enter
 * adds a line; Ctrl/Cmd+Enter commits and moves down, Tab across, Esc cancels, and leaving it (a click away) commits. */
function NotesBox({ p, val, setVal, commit, cancel }: { p: EdProps; val: string; setVal: (v: string) => void; commit: (mv: [number, number] | null) => void; cancel: () => void }) {
  const ta = useRef<HTMLTextAreaElement | null>(null), cls = usePopClass('menu gnote');
  // Grown to fit after each change. The pop-up's portal mounts a render after the editor, so the box focuses itself as it
  // attaches, with the caret at the end.
  useLayoutEffect(() => { const e = ta.current; if (e) { e.style.height = 'auto'; e.style.height = e.scrollHeight + 'px' } }, [val]);
  const attach = (el: HTMLTextAreaElement | null) => { if (el && !ta.current) { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length) } ta.current = el };
  const key = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit([1, 0]) }
    else if (e.key === 'Tab') { e.preventDefault(); commit([0, e.shiftKey ? -1 : 1]) }
    else if (e.key === 'Escape') { e.preventDefault(); cancel() }
  };
  // Radix's own dismissal is ignored: blur commits, Esc cancels, both through the handlers above. The anchor covers the
  // cell, and a press on it (the second click of a double click) keeps focus in the box rather than moving it to the Grid.
  return <PO.Root open modal={false}>
    <PO.Anchor asChild><span className="gnote-a" onMouseDown={e => e.preventDefault()}>{val.split('\n')[0]}</span></PO.Anchor>
    <PO.Portal><PO.Content className={cls} side="bottom" align="start" sideOffset={2} collisionPadding={8} style={inFlow('popover')} onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()}>
      <textarea ref={attach} aria-label={p['aria-label']} value={val} rows={3} onChange={e => setVal(e.target.value)} onKeyDown={key} onBlur={p.onBlur} />
    </PO.Content></PO.Portal>
  </PO.Root>;
}

function gridHead(gsort: boolean, nw: number, W: number, gwrap: boolean) {
  return <thead><tr><th className="rn">#</th>{GCOLS.map(c => c.k === 'prio'
    ? <th key={c.k} style={{ minWidth: c.w + 'px' }} aria-sort={gsort ? 'ascending' : 'none'}><button data-tip={gsort ? 'Back to the work breakdown order' : 'Sort by priority'} className="lnk bare" data-gsort="" aria-pressed={gsort}>{c.l + (gsort ? ' ▲' : '')}</button></th>
    : c.k === 'name' ? <th key={c.k} className="nmc">{c.l}<NameEdge w={nw} W={W} /></th>
    : c.k === 'notes' ? <th key={c.k} style={{ minWidth: c.w + 'px' }}>{c.l + ' '}<button data-tip={gwrap ? 'Show the first line of each note' : 'Show every note in full'} className="lnk bare gwrapb" data-gwrap="" aria-pressed={gwrap}>Wrap</button></th>
    : <th key={c.k} style={{ minWidth: c.w + 'px' }}>{c.l}</th>)}</tr></thead>;
}

type BodyArgs = { S: Plan; C: Computed; rows: GRow[]; gsort: boolean; gsel: Sel | null; ed: Ed | null; msel: string[]; gwrap: boolean; done: (s: Sel) => (mv: [number, number] | null) => void };
function gridBody({ S, C, rows, gsort, gsel, ed, msel, gwrap, done }: BodyArgs) {
  let n = 0;
  // Rows without values still get a cell per column, so the column lines (#176) run through them; a lane's Add link
  // takes Ticket and Type, wide enough for it.
  const blank = (from: number) => GCOLS.slice(from).map(c => <td key={c.k}></td>);
  return rows.map(r => {
    if ('add' in r) { const lab = { task: 'Add task', feat: 'Add feature', obj: 'Add objective' }[r.add as 'task']; return <tr key={`a${r.add}:${r.parent || ''}`} className="addr"><td className="rn"></td><td className="nmc" data-add={r.add} data-p={r.parent || ''} style={{ paddingLeft: 12 + r.lvl * 20 + 'px' }}><Ico n="plus" />{' ' + lab}</td>{blank(1)}</tr> }
    if (r.type === 'msh' || r.type === 'exth') { const ms = r.type === 'msh'; return <tr key={r.id} className="lane"><td className="rn"></td><td className="nmc" data-tog={r.id}><span className="gcar"><Ico n={(ms ? S.msCollapsed : S.extCollapsed) ? 'chev-right' : 'chev-down'} /></span>{ms ? 'Milestones' : 'External dependencies'}</td><td colSpan={2}><button className="lnk bare accent" data-gadd={ms ? 'ms' : 'ext'}><Ico n="plus" />{`Add ${ms ? 'milestone' : 'external dependency'}`}</button></td>{blank(3)}</tr> }
    if (r.type === 'nph') return <tr key={r.id} className="lane np"><td className="rn"></td><td className="nmc"><span className="gcar"></span>Not prioritized</td>{blank(1)}</tr>;
    n++; const it = r as Item, lvl = gsort ? 0 : lvlOf(C, it);
    return <tr key={it.id} className={it.type + (msel.includes(it.id) ? ' msel' : '')}><td data-tip="Open in editor" className="rn" data-open={it.id}>{n}</td>{GCOLS.map((c, ci) => {
      const can = canEdit(it, c.k), isSel = gsel?.id === it.id && gsel.k === c.k, editing = !!ed && ed.id === it.id && ed.k === c.k;
      const body = editing ? <Editor S={S} C={C} it={it} ed={ed} done={done(ed)} /> : null;
      if (ci === 0) return <td key={c.k} className={'nmc ed' + (isSel ? ' sel' : '') + (editing ? ' editing' : '')} data-id={it.id} data-k="name" style={{ paddingLeft: 8 + lvl * 20 + 'px' }}>{body ?? <>
        <Fcs C={C} n={it} />{it.type === 'obj' || it.type === 'feat' ? <span className="gcar" data-tog={it.id}><Ico n={it.collapsed ? 'chev-right' : 'chev-down'} /></span> : <span className="gcar"></span>}<KindGlyph C={C} n={it} /><span className={'gcd' + idk(C, it.id)}>{C.lbl[it.id] || ''}</span>{it.name || <span className="muted">Untitled</span>}</>}</td>;
      return <td key={c.k} className={(can ? 'ed' : 'ro') + (isSel ? ' sel' : '') + (editing ? ' editing' : '')} data-id={it.id} data-k={c.k} data-tip={c.k === 'notes' && !gwrap && !editing && it.notes ? it.notes : undefined} data-tipcut={c.k === 'notes' ? '' : undefined}>{body ?? <Cell S={S} C={C} it={it} k={c.k} wrap={gwrap} />}</td>;
    })}</tr>;
  });
}

export function Grid() {
  const { S, C } = usePlan(), v = useView(), on = v.view === 'grid';
  const [gsel, setGsel] = useState<Sel | null>(null), [ed, setEd] = useState<Ed | null>(null), [gsort, setGsort] = useState(false);
  const [gwrap, setGwrap] = useState(() => LS.get(K.gnotes) === '1');
  const selR = useRef(gsel);
  useLayoutEffect(() => { selR.current = gsel });
  useHScroll('grid'); useSizes();
  // The Name column's limit follows the Grid's visible width, known only once it shows: measured before paint, after
  // every draw, and set only when it changed.
  const [W, setW] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect -- measuring needs the laid-out Grid
  useLayoutEffect(() => { const w = gnW(); if (w !== W) setW(w) });
  // Switching views or opening a release clears the selected cell.
  const [wasOn, setWasOn] = useState(on);
  if (on !== wasOn) { setWasOn(on); if (!on) { setGsel(null); setEd(null) } }
  const rows = on ? gridRows(S, C, gsort) : [], items = rows.filter(isItem);
  useLayoutEffect(() => { if (on) hsFit('grid') });
  const revealSel = useRef(false);
  useLayoutEffect(() => {
    if (!revealSel.current) return; revealSel.current = false;
    const n = gridEl()?.querySelector('td.sel'); if (n) { n.scrollIntoView({ block: 'nearest' }); hsReveal('grid', n) }
  });
  const focusGrid = () => gridEl()?.focus({ preventScroll: true });
  const goTo = (ri: number, ci: number) => { const it = items[ri]; if (!it) return; setGsel({ id: it.id, k: GCOLS[ci]!.k }); revealSel.current = true };
  const at = (s: Sel) => [Math.max(0, items.findIndex(i => i.id === s.id)), GCOLS.findIndex(c => c.k === s.k)] as const;
  const move = (dr: number, dc: number, s = selR.current) => {
    if (!s) { if (items[0]) setGsel({ id: items[0].id, k: 'name' }); return }
    const [ri, ci] = at(s); goTo(Math.max(0, Math.min(items.length - 1, ri + dr)), Math.max(0, Math.min(GCOLS.length - 1, ci + dc)));
  };
  // Tab reads along a row and on to the next; past the last cell (Shift+Tab: before the first) it leaves the Grid.
  const tab = (d: number) => {
    if (!items.length) return false;
    const s = selR.current;
    if (!s) { if (d < 0) return false; move(0, 0); return true }
    let [ri, ci] = at(s) as [number, number]; ci += d;
    if (ci < 0 || ci >= GCOLS.length) { ri += d; ci = d > 0 ? 0 : GCOLS.length - 1 }
    if (ri < 0 || ri >= items.length) return false;
    goTo(ri, ci); return true;
  };
  const edit = (s: Sel | null, initial?: string) => { if (s && canEdit(C.map[s.id], s.k)) setEd({ ...s, initial }) };
  const done = (s: Sel) => (mv: [number, number] | null) => { setEd(null); if (mv) move(mv[0], mv[1], s); focusGrid() };
  const add = (type: ItemType, parent?: string) => {
    const it = mk(nid(), type, parent || null, { obj: 'New objective', feat: 'New feature', task: 'New task', ms: 'New milestone', ext: 'New external dependency' }[type]);
    if (type === 'ext') it.status = 'pending';
    mutate((S, C) => { S.items.push(it); if (parent) C.map[parent]!.collapsed = false; if (type === 'ms') S.msCollapsed = false; if (type === 'ext') S.extCollapsed = false });
    const s = { id: it.id, k: 'name' }; setGsel(s); setEd(s);
  };

  const onClick = (e: MouseEvent) => {
    if (ed) return;
    const tg = e.target as HTMLElement, c = (s: string) => tg.closest<HTMLElement>(s);
    if (c('[data-gsort]')) { setGsort(!gsort); return }
    if (c('[data-gwrap]')) { setGwrap(!gwrap); LS.set(K.gnotes, gwrap ? '0' : '1'); return }
    const ad = c('[data-add]'); if (ad) { add(ad.dataset.add as ItemType, ad.dataset.p || undefined); return }
    const ga = c('[data-gadd]'); if (ga) { add(ga.dataset.gadd as ItemType); return }
    const tg2 = c('[data-tog]'); if (tg2) { const id = tg2.dataset.tog!; editView((S, C) => { if (id === '__ms') S.msCollapsed = !S.msCollapsed; else if (id === '__ext') S.extCollapsed = !S.extCollapsed; else C.map[id]!.collapsed = !C.map[id]!.collapsed }); return }
    const op = c('[data-open]');
    if (op && e.shiftKey) { mselRange([...gridEl()!.querySelectorAll<HTMLElement>('[data-open]')].map(r => r.dataset.open!), op.dataset.open!); return }
    if (op) { openItem(op.dataset.open!, { full: e.metaKey || e.ctrlKey, el: op }); return }
    const td = c('td[data-k]'); if (!td) return;
    // A ticket link opens in a new tab on its own, without selecting the cell.
    if (c('a[href]')) return;
    const s = { id: td.dataset.id!, k: td.dataset.k! }, was = gsel && gsel.id === s.id && gsel.k === s.k;
    setGsel(s); focusGrid();
    if (was) edit(s);
  };
  const onDbl = (e: MouseEvent) => {
    const tg = e.target as HTMLElement, td = tg.closest<HTMLElement>('td[data-k]');
    if (!td || ed || tg.closest('a[href]')) return;
    const s = { id: td.dataset.id!, k: td.dataset.k! }; setGsel(s); edit(s);
  };
  const onKey = (e: KeyboardEvent) => {
    if (ed || e.target !== gridEl()) return;
    const k = e.key;
    if (k === 'ArrowDown') { e.preventDefault(); move(1, 0) } else if (k === 'ArrowUp') { e.preventDefault(); move(-1, 0) }
    else if (k === 'ArrowRight') { e.preventDefault(); move(0, 1) } else if (k === 'ArrowLeft') { e.preventDefault(); move(0, -1) }
    else if (k === 'Tab') { if (tab(e.shiftKey ? -1 : 1)) e.preventDefault() }
    else if (k === 'Enter' || k === 'F2') { e.preventDefault(); edit(gsel) }
    else if (k === 'Escape') setGsel(null);
    else if ((k === 'Delete' || k === 'Backspace') && gsel) { if (canEdit(C.map[gsel.id], gsel.k) && !['name', 'status', 'rel'].includes(gsel.k)) { e.preventDefault(); setCell(gsel.id, gsel.k, '') } }
    else if (k.length === 1 && !e.ctrlKey && !e.metaKey && gsel) { const col = GCOLS.find(c => c.k === gsel.k); if (col && !col.d && !['status', 'rel'].includes(gsel.k) && canEdit(C.map[gsel.id], gsel.k)) { e.preventDefault(); edit(gsel, k) } }
  };

  const nw = gnWidth(W);
  return <div id="gridv" className="gridv" tabIndex={0} style={{ '--gnw': nw + 'px' } as CSSProperties} hidden={!on} role="tabpanel" aria-labelledby="tab-grid" onClick={onClick} onDoubleClick={onDbl} onKeyDown={onKey} onPointerDown={gtDown} onDragStart={e => e.preventDefault()}>
    {on ? <table className={'gt' + (gwrap ? ' gwrap' : '')}>{gridHead(gsort, nw, W, gwrap)}
      <tbody>{gridBody({ S, C, rows, gsort, gsel, ed, msel: v.msel, gwrap, done })}</tbody></table> : null}
    <Hsb />
  </div>;
}
