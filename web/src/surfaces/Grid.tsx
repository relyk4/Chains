// The Grid view (grid.js): the plan as a spreadsheet. Arrow keys and Tab move the selected cell (Tab leaves the Grid
// past either end), Enter, F2, a double click or a second click edits it. Each cell editor keeps its own local value
// while it's open (web/ARCHITECTURE.md, Reading state), and commits once on Enter, Tab, change (selects) or blur.
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent as RPointerEvent } from 'react';
import { checkTxt, dn, fd, KIND, tkUrl, XS, XSL } from '../model/core';
import { linksText } from '../model/textLinks';
import { scoreOf } from '../model/score';
import { FOLLOWED_KEYS } from '../../../shared/xref';
import { spSum } from '../model/sp';
import { groupOf, idk, lvlOf, ROOT, tasksUnder } from '../model/compute';
import type { Computed, Item, ItemType, Plan, Row } from '../model/types';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { Hsb, hsBusyWhen, hsFit, useHScroll } from '../state/hscroll';
import { GNMIN, gnMax, gnWidth, gridPad, setGnW, sizes, useSizes } from '../state/sizes';
import { editView, pollBusyWhen, store, toast } from '../state/store';
import { openItem } from './QuickEdit';
import { mselRange, mselSpan, mselToggle } from './Bulk';
import { DateField } from '../ui/DateField';
import { dateWhy, readDate } from '../model/dateText';
import { itemDateWhy, type DateKey } from '../model/taskDates';
import { today } from '../../../shared/dates';
import { IconButton, OwnerOut } from '../ui/controls';
import { useRaidFlag } from '../state/raid';
import { RaidFlag } from './raidparts';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Fcs, KindGlyph, Tk } from './rowbits';
import { FollowedCell, XrefFlag } from './Xref';
import { K, LS } from '../state/prefs';
import { kl } from '../state/platform';
import { PopAt } from '../ui/menus';
import { blockText, cellVal, DATES, depsText, fld, parseBlock, toText, type Put } from '../model/cells';
import { alsoSay, clearCells, putBlock, putCell, putMany, setStep } from '../state/cells';
import { usePeopleList } from './ItemEditor';
import { DEF_ST, statuses, stOf, type PStatus } from '../model/statuses';
import { hrs, isTime, rollup, timeOf } from '../model/time';
import { CWMAX, CWMIN, DEFAULT_ID, gcol, TYPE_KEYS } from '../model/gridCols';
import { cellEditable, cellOpens, srcTip, whyNone } from '../model/gridEdit';
import { groupSteps, prioMove } from '../state/items';
import { parentsOf } from '../model/items';
import { askType, nameNext, stepRow } from '../state/rowEdits';
import { useRowDrag } from './gridDrag';
import { SourcePop } from './GridSource';
import { cfOfKey } from '../model/fields';
import { flagChips, rowLook, widest } from '../model/gridText';
import { viewRows, type GHead, type ViewRows } from '../model/gridView';
import { shownRows } from '../state/shownRows';
import { useRows, type RowList } from '../ui/useRows';
import { WHOLE } from '../ui/useWindow';
import { clearGridFilters, editGridView, gridViewNow, useGridView } from '../state/gridViews';
import { addRow } from '../state/items';
import { pinOf } from '../model/items';
import { calNames, psNames, psOpts } from '../state/planCal';
import { gridEl, gridTable, sortBy, useGridMove, useHeaderDrag, type Col, type Rng, type Sel } from './gridNav';
import { textMeter } from '../state/textMeter';
import { compared } from '../state/baseline';
import { ChangeCell, changeParts } from './Baseline';
import { CommentBadge } from './ItemComments';
import { LabelChips } from './Labels';
import { GRP_ORDER, grpActTxt, grpEnd, grpFlagT, grpLate, grpRisk, grpSay, isGrp } from '../model/grpDates';

/** Baseline compare's Change column (#335): shown second, only while comparing; not part of any Grid view. */
const CHG: Col = { k: 'chg', l: 'Change', w: 160 };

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
/** The Type cell's text: an external's team follows its kind. */
const kindTxt = (it: Item) => KIND[it.type] + (it.type === 'ext' && it.team ? ' · ' + it.team : '');


function statusLabel(C: Computed, it: Item, L: readonly PStatus[]) {
  if (it.type === 'task') return stOf(L, it).name;
  if (it.type === 'ms') return C.done(it.id) ? 'Reached' : 'Open';
  if (it.type === 'ext') return XSL[it.status];
  return '';
}
export function StatusCell({ C, it }: { C: Computed; it: Item }) {
  const L = useStore(s => s.plan.S.statuses) ?? DEF_ST, s = statusLabel(C, it, L);
  return s ? <span className="gst"><KindGlyph C={C} n={it} />{s}</span> : null;
}
/** The date and link flags of a task, milestone or external item, as chips; any item's RAID flag (#328) first. */
export function Flags({ C, it }: { C: Computed; it: Item }) {
  const oot = useStore(s => s.plan.oo.get(it.id)), rf = useRaidFlag(it.id);
  if (isGrp(it)) {
    // An objective's or feature's own target end (#557) makes it late or at risk.
    const g = C.gd[it.id], tip = grpFlagT(C, g), fl = grpLate(g) ? <i className="chip late" data-tip={tip}>Late</i> : grpRisk(g) ? <i className="chip late rk" data-tip={tip}>At risk</i> : null;
    return <>{rf ? <RaidFlag f={rf} /> : null}{rf && fl ? ' ' : null}{fl}</>;
  }
  if (!['task', 'ms', 'ext'].includes(it.type)) return rf ? <RaidFlag f={rf} /> : null;
  const o = flagChips(C, it);
  return <>{rf ? <><RaidFlag f={rf} />{o.length || oot ? ' ' : null}</> : null}{o.map(([c, t], i) => <Fragment key={c + t}>{i ? ' ' : null}<i className={c}>{t}</i></Fragment>)}{oot ? <>{o.length ? ' ' : null}<OwnerOut tip={oot} /></> : null}</>;
}

function Cell({ S, C, it, k, wrap }: { S: Plan; C: Computed; it: Item; k: string; wrap: boolean }) {
  const dv = (v?: string) => v ? <span data-tip={v}>{fd(dn(v)!)}</span> : null;
  const rn = (id?: string) => S.releases.find(r => r.id === id)?.name;
  const cf = cfOfKey(S, k);
  if (cf) { const v = cellVal(C, statuses(S), it, k); return cf.type === 'date' ? dv(v) : !wrap && cf.type === 'text' && v.includes('\n') ? <span data-tip={v}>{v.split('\n')[0]}</span> : <>{v}</> }
  const no = whyNone(it.type, k); if (no) return <span className="gna" data-tip={no}>—<span className="vh">{`, doesn't apply. ${no}`}</span></span>;
  if (it.xref && FOLLOWED_KEYS.includes(k)) return <FollowedCell id={it.id}><Ico n="link" />{k === 'status' ? <XrefFlag id={it.id}><StatusCell C={C} it={it} /></XrefFlag> : dv(fld(it)[k])}</FollowedCell>;
  switch (k) {
    case 'key': return <Tk S={S} it={it}>{(it.type === 'ext' ? it.ref : it.key) || ''}</Tk>;
    case 'kind': return <>{kindTxt(it)}</>;
    case 'parent': { const p = C.map[it.parent!]; return p ? <>{`${C.lbl[p.id]} ${p.name || 'Untitled'}`}</> : groupOf(it) === ROOT ? <span className="muted">Between objectives</span> : null }
    case 'owner': return <>{it.owner}</>;
    case 'status': return isGrp(it) ? <GrpStatus C={C} it={it} /> : <StatusCell C={C} it={it} />;
    case 'startBy': case 'due': return isGrp(it) ? <GrpDate C={C} it={it} k={k} /> : dv(it[k]);
    case 'startedOn': case 'doneOn': {
      // An objective's or feature's Actual dates are worked out from its tasks (#562), muted, labelled as the editor's Dates box.
      if (isGrp(it)) {
        const g = C.gd[it.id]; if (!g) return null;
        const t = k === 'startedOn' ? g.afrom !== null ? fd(g.afrom) : '' : grpEnd(g);
        return t ? <span className="muted" data-tip={grpActTxt(g)}>{t}</span> : null;
      }
      return dv(it[k]);
    }
    case 'rel': {
      if (it.type !== 'task') return <>{rn(it.rel) || ''}</>;
      const own = it.rel === '-' ? 'None' : rn(it.rel), inh = rn(C.relOf[it.id]);
      return own ? <>{own}</> : inh ? <span className="muted">{inh}</span> : null;
    }
    case 'pi': case 'sprint': return <>{it[k] || ''}</>;
    case 'labels': return <LabelChips ls={it.labels} />;
    case 'deps': return <>{depsText(C, it)}</>;
    case 'step': {
      // A pinned step (#506) is marked, so the Grid shows which steps are fixed.
      if (isGrp(it)) { const g = groupSteps(C, it); return g ? <span className="muted">{g[0] === g[1] ? String(g[0]) : `${g[0]} to ${g[1]}`}</span> : null }
      const t = (it.type === 'task' ? '' : 'after ') + C.step[it.id];
      return pinOf(C, it) ? <span className="gpin" data-tip="Pinned. Delete to go back to auto"><Ico n="lock" />{t}<span className="vh">, pinned</span></span> : <>{t}</>;
    }
    case 'prio': return <>{it.type === 'task' ? String(C.rank[it.id] || '') : ''}</>;
    case 'sp': return isGrp(it) ? <span className="muted">{spSum(C, it)}</span> : <>{it.sp !== undefined ? String(it.sp) : ''}</>;
    case 'score': return <>{String(scoreOf(S, it) ?? '')}</>;
    case 'check': return <>{checkTxt(it)}</>;
    case 'est': case 'logged': case 'left': {
      // Features and objectives show their tasks' totals (#401), muted as a worked-out value.
      if (it.type === 'task') { const n = timeOf(it, k); return n === undefined ? null : it[k] === undefined ? <span className="muted">{hrs(n)}</span> : <>{hrs(n)}</> }
      if (it.type !== 'feat' && it.type !== 'obj') return null;
      const s = rollup(C, it); return s.n ? <span className="muted">{hrs(s[k])}</span> : null;
    }
    case 'flags': return <Flags C={C} it={it} />;
    case 'notes': {
      // Wrapped, the whole note shows; otherwise its first line, and a marker counts the lines it hides.
      const t = linksText(it.notes || '', S, C), ls = t.split('\n'), more = ls.length - 1;
      return wrap || !more ? <>{t}</> : <span className="gnl"><span>{ls[0]}</span><span className="gnm">{`+${more} line${more > 1 ? 's' : ''}`}</span></span>;
    }
  }
  return null;
}

/** How far an objective's or feature's tasks are (#565), worked out. */
function GrpStatus({ C, it }: { C: Computed; it: Item }) {
  const ts = tasksUnder(C, it); return ts.length ? <span className="muted">{`${ts.filter(t => t.status === 'done').length} of ${ts.length} done`}</span> : null;
}

/** An objective's or feature's target start or end (#557): its own, late-flagged when it's late; unset, the date its tasks roll up
 * to, muted. The tip says both. */
function GrpDate({ C, it, k }: { C: Computed; it: Item; k: 'startBy' | 'due' }) {
  const g = C.gd[it.id]; if (!g) return null;
  // Blank until it has its own date, so a plan without them reads as before; the tasks' span is in the tip.
  const own = k === 'startBy' ? g.sb : g.due, tip = grpSay(g);
  if (own === null) return null;
  return k === 'due' && grpLate(g) ? <i className="chip late" data-tip={[tip, grpFlagT(C, g)].join('. ')}>{fd(own)}</i> : <span data-tip={tip}>{fd(own)}</span>;
}
type GRow = Row | GHead | { add: ItemType; parent?: string; lvl: number };
function gridRows(C: Computed, vr: ViewRows): GRow[] {
  // Sorted or grouped there are no objective or feature rows to add under.
  if (vr.mode !== 'tree') return vr.rows;
  const vis = vr.rows as Row[], res: GRow[] = [];
  // A milestone or external shown under a feature or objective counts as part of that group, so the "+ Add" rows come after it.
  const featOf = (x?: Row) => x && 'parent' in x ? (x.type === 'feat' ? x : x.parent && C.map[x.parent]?.type === 'feat' ? C.map[x.parent]! : null) : null;
  const objOf = (x?: Row): Item | null => x && 'parent' in x ? (x.type === 'obj' ? x : x.parent && C.map[x.parent] ? objOf(C.map[x.parent]) : null) : null;
  vis.forEach((r, i) => {
    res.push(r); const nx = vis[i + 1];
    const f = featOf(r); if (f && !f.collapsed && featOf(nx) !== f) res.push({ add: 'task', parent: f.id, lvl: 2 });
    const o = objOf(r); if (o && !o.collapsed && objOf(nx) !== o) res.push({ add: 'feat', parent: o.id, lvl: 1 });
  });
  res.push({ add: 'obj', lvl: 0 }, { add: 'ms', lvl: 0 }, { add: 'ext', lvl: 0 });
  return res;
}
const isItem = (r: GRow): r is Item => !('add' in r) && !('gh' in r) && r.type !== 'msh' && r.type !== 'exth' && r.type !== 'nph' && r.type !== 'lane';

/** Whether id is one of several selected rows. */
const manySel = (id: string) => { const m = store.get().v.msel; return m.length > 1 && m.includes(id) };
/** The selected rows the Grid shows: an edit to several leaves the ones collapsed or filtered away alone, and says so. */
const shownSel = () => { const on = new Set(shownRows.grid?.ids); return store.get().v.msel.filter(id => on.has(id)) };
const hiddenSay = () => { const n = store.get().v.msel.length - shownSel().length; return n ? [n === 1 ? '1 selected row isn\'t shown, so it stays as it is.' : `${n} selected rows aren't shown, so they stay as they are.`] : [] };
/** Columns that say which item a row is: an edit to them stays on its own row, however many are selected. */
const OWN = new Set(['name', 'key']);
/** Writes an edited cell; false when it couldn't be used (a toast says why). With several rows selected, one of them the
 * edited one, every selected row that has the field takes it, in one edit (#565). */
function setCell(id: string, k: string, v: string) {
  const many = manySel(id) && !OWN.has(k), ids = many ? shownSel() : [id], more = many ? hiddenSay() : [];
  // A change that drops anything asks first, so the cell keeps the type it has until then.
  if (k === 'kind') { alsoSay(more, () => askType(ids, v as ItemType, more.join(' '))); return true }
  if (k === 'step') return alsoSay(more, () => setStep(ids, v));
  return many ? putMany(ids, id, k, v, more) : putCell(id, k, v);
}

/** initial: the key typed on the cell, which starts the edit: a text's or date's first character, a list's typeahead. */
interface Ed extends Sel { initial?: string }

/** The open cell editor: its own value until it commits. */
function Editor({ S, C, it, ed, done }: { S: Plan; C: Computed; it: Item; ed: Ed; done: (mv: [number, number] | null) => void }) {
  const k = ed.k, col = gcol(S, k)!, cf = cfOfKey(S, k), cal = calNames.use(), names = psNames(cal, k === 'pi' ? 'pi' : 'sprint'), ps = k === 'pi' || k === 'sprint', sel = k === 'status' || k === 'rel' || k === 'kind' || k === 'parent' || ps && !!names || cf?.type === 'select';
  const [val, setVal] = useState(() => sel ? (k === 'status' ? (it.type === 'task' ? stOf(statuses(S), it).id : it.status || '') : k === 'rel' ? it.rel || '' : cellVal(C, statuses(S), it, k)) : col.d ? cellVal(C, statuses(S), it, k) : ed.initial ?? cellVal(C, statuses(S), it, k));
  const fin = useRef(false), mv = useRef<[number, number] | null>(null), ref = useRef<HTMLInputElement & HTMLButtonElement>(null), cur = useRef(val), typed = useRef(ed.initial !== undefined);
  // A date cell's text refused on Enter or Tab: marked until the next key.
  const [bad, setBad] = useState(false);
  // The Owner cell offers the people the item editor's Owner box does.
  const people = usePeopleList('gcell');
  useLayoutEffect(() => { cur.current = val });
  const commit = (mv: [number, number] | null, v = cur.current) => {
    if (fin.current) return; fin.current = true;
    // Several rows selected, a step typed or taken with Enter is for all of them, even if this one already has it.
    // Leaving the cell with nothing typed changes nothing (#832).
    if (String(v) !== String(cellVal(C, statuses(S), it, k)) || k === 'step' && manySel(it.id) && (typed.current || mv?.[0] === 1)) setCell(it.id, k, v);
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
  // A list opened by typing jumps to that letter, as typing in the open list does. Space would pick, so it only opens.
  useEffect(() => {
    if (!sel || !ed.initial?.trim()) return;
    const t = setTimeout(() => { const o = document.activeElement; if (o?.getAttribute('role') === 'option') o.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key: ed.initial, bubbles: true })) });
    return () => clearTimeout(t);
  }, [sel, ed.initial]);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); commit([1, 0]) }
    else if (e.key === 'Tab') { e.preventDefault(); commit([0, e.shiftKey ? -1 : 1]) }
    else if (e.key === 'Escape') { e.preventDefault(); fin.current = true; done(null) }
    e.stopPropagation();
  };
  const p = { ref, 'aria-label': `${col.l}, ${C.lbl[it.id]} ${it.name || 'Untitled'}`, onKeyDown: key, onBlur: () => commit(null) };
  if (sel) {
    const opts: [string, string][] = k === 'kind' ? TYPE_KEYS.map(t => [t, KIND[t]]) : k === 'parent' ? parentsOf(C, it.type).map(p => [p.id, '\u00a0'.repeat(3 * p.lvl) + p.name]) : cf ? [['', 'None'], ...(cf.options ?? []).map(o => [o, o] as [string, string])] : ps ? psOpts(names!, fld(it)[k] || '', k === 'sprint' ? cal?.titles : undefined).map(o => [o.v, o.l]) : k === 'rel' ? [...(it.type === 'task' ? [['', 'Same as feature'], ['-', 'No release']] as [string, string][] : [['', 'No release']] as [string, string][]), ...S.releases.map(r => [r.id, r.name] as [string, string])]
      : it.type === 'task' ? statuses(S).map(s => [s.id, s.name] as [string, string]) : it.type === 'ms' ? [['todo', 'When links are met'], ['done', 'Marked by hand']] : XS;
    // The list opens with the editor, and focus moving into it isn't leaving the cell. Closing it ends the edit: a pick
    // has already committed (Radix reports the change first), Esc or a click away leave the value as it was. Enter picks
    // and moves down a row, Tab moves across, as in the other cells. Focus goes back to the Grid once the list has closed: while it's open, its
    // focus trap pulls focus back in, and its own default would focus the gone button.
    return <Select {...p} defaultOpen focusOnClose={() => gridTable()?.focus({ preventScroll: true })} onOpenChange={o => { if (!o) commit(mv.current) }} onBlur={e => { if (e.currentTarget.dataset.state !== 'open') commit(null) }}
      onListKeyDown={e => { if (e.key === 'Enter') mv.current = [1, 0]; else if (e.key === 'Tab') { e.preventDefault(); commit([0, e.shiftKey ? -1 : 1]) } }}
      value={val} onChange={v => { setVal(v); commit(mv.current, v) }} options={opts.map(([v, l]) => ({ v, l }))} />;
  }
  // Opening the calendar moves focus out of the input but not out of the cell; a picked day commits at once. Enter and
  // Tab take the text as the drawer would (12/5/26, Dec 9). Text that isn't a date (#613) or a date that can't be (Feb
  // 31, #578) is refused: Enter and Tab keep the editor open on the text, marked, and a toast says why; leaving the
  // cell keeps the date it had.
  // An objective's or feature's target start and end (#557) keep each other's side: the calendar greys out the wrong days.
  const grp = isGrp(it) ? (k === 'startBy' ? { max: it.due || undefined } : k === 'due' ? { min: it.startBy || undefined } : null) : null;
  const outside = grp ? GRP_ORDER : undefined;
  // A task's or external's dates keep their order and follow its status (#612).
  const rule = DATES[k] ? (v: string) => itemDateWhy(it, k as DateKey, v, today()) : undefined;
  if (col.d) return <DateField {...p} {...grp} outside={outside} check={rule} onRefuse={toast} aria-invalid={bad || undefined} value={val} typed={ed.initial} onCommit={v => commit(null, v)} clearable={false}
    onKeyDown={e => {
      if (e.key === 'Enter' || e.key === 'Tab') {
        const t = e.currentTarget.value, v = readDate(t, false, grp?.min, grp?.max), why = v === null ? dateWhy(t, grp?.min, grp?.max, outside) : v && rule ? rule(v) : '';
        if (why) { e.preventDefault(); e.stopPropagation(); setBad(true); toast(why); return }
        if (v !== null) cur.current = v;
      }
      setBad(false); key(e);
    }}
    onBlur={e => {
      if (e.currentTarget.parentElement!.contains(e.relatedTarget)) return;
      // Said here too: a cell opened by typing one character has had no change event to say it (#594).
      const t = e.currentTarget.value, v = readDate(t, false, grp?.min, grp?.max), why = v === null ? dateWhy(t, grp?.min, grp?.max, outside) : v && rule ? rule(v) : '';
      if (v === null || why) { if (why) toast(why); fin.current = true; done(null) } else commit(null, v);
    }} />;
  if (k === 'notes' || cf?.type === 'text') return <NotesBox p={p} val={val} setVal={setVal} commit={commit} cancel={() => { fin.current = true; done(null) }} />;
  if (k === 'owner') return <><input {...p} type="text" value={val} list={people.list} autoComplete="off" onChange={e => setVal(e.target.value)} />{people.el}</>;
  return <input {...p} type="text" value={val} onChange={e => { typed.current = true; setVal(e.target.value) }} {...(k === 'prio' ? { inputMode: 'numeric' as const, placeholder: 'Not prioritised' } : k === 'sp' ? { inputMode: 'decimal' as const, placeholder: 'Not estimated' } : k === 'step' ? { inputMode: 'numeric' as const, placeholder: 'Auto' } : isTime(k) ? { inputMode: 'decimal' as const, placeholder: 'Hours' } : k === 'deps' ? { placeholder: 'e.g. 1.2.2, X3 SS+1, UDM-1031' } : ps ? { maxLength: 120 } : cf?.type === 'number' ? { inputMode: 'decimal' as const } : {})} />;
}

// Every other column's header: a button sorting by it (Shift+click: another sort key), dragged to move the column, and a
// right edge dragged to resize it (Left/Right on the focused edge: 10px, Shift 50px; a double-click resets it). The
// drag sets the header's width directly while it moves; the view gets the width once, on release.
const cwStyle = (w?: number) => w ? { width: w + 'px', minWidth: w + 'px', maxWidth: w + 'px' } : undefined;
const setCw = (k: string, w: number | null) => editGridView(v => { const c = v.cols.find(c => c.k === k); if (!c) return; if (w === null) delete c.w; else c.w = Math.max(CWMIN, Math.min(CWMAX, Math.round(w))) });
/** Drag column `k`'s right edge from the grip pressed: `th`, its header, takes the width directly, the view once on release. */
function dragCw(e: RPointerEvent<HTMLElement>, k: string, th: HTMLElement) {
  e.stopPropagation(); if (e.button !== 0) return; e.preventDefault();
  const el = e.currentTarget, x0 = e.clientX, w0 = th.offsetWidth; let w = w0;
  el.setPointerCapture(e.pointerId);
  const mv = (ev: PointerEvent) => { w = Math.max(CWMIN, Math.min(CWMAX, w0 + ev.clientX - x0)); Object.assign(th.style, cwStyle(w)) };
  const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); if (w !== w0) setCw(k, w) };
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}
const edgeTip = (c: Col) => `Drag to resize ${c.l}. Double-click to reset it`;
/** The half of the previous column's edge that lies in the next header, `cols[i]`'s: pointer only, as the edge itself has the keys. */
function EdgeTwin({ cols, i }: { cols: Col[]; i: number }) {
  const c = cols[i - 1];
  if (!c || c.k === 'name' || c.k === CHG.k) return null;
  return <div data-tip={edgeTip(c)} className="gcw nx" aria-hidden="true" onPointerDown={e => dragCw(e, c.k, e.currentTarget.parentElement!.previousElementSibling as HTMLElement)} onDoubleClick={e => { e.stopPropagation(); setCw(c.k, null) }} onClick={e => e.stopPropagation()}></div>;
}
function ColEdge({ c }: { c: Col }) {
  // The drawn width, for keyboard steps and aria-valuenow when the view sets none.
  const [drawn, setDrawn] = useState(0), ref = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- measuring the laid-out header
  useLayoutEffect(() => { const w = ref.current?.parentElement?.offsetWidth || 0; if (w !== drawn) setDrawn(w) });
  const now = c.cw ?? (drawn || c.w);
  const key = (e: KeyboardEvent) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); e.stopPropagation(); setCw(c.k, now + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 50 : 10)) };
  return <div data-tip={edgeTip(c)} className="gcw sep sep-v" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={`${c.l} column width`} aria-valuemin={CWMIN} aria-valuemax={CWMAX} aria-valuenow={now} ref={ref} onPointerDown={e => dragCw(e, c.k, e.currentTarget.parentElement!)} onKeyDown={key} onDoubleClick={e => { e.stopPropagation(); setCw(c.k, null) }} onClick={e => e.stopPropagation()}></div>;
}
type Sort = { k: string; dir: 'asc' | 'desc' }[];
function SortBtn({ c, sort }: { c: Col; sort: Sort }) {
  const i = sort.findIndex(s => s.k === c.k), s = sort[i], next = !s ? 'ascending' : s.dir === 'asc' ? 'descending' : 'off';
  return <button className="lnk bare gsb" data-sort={c.k} data-tip={`Sort by ${c.l}: ${next}. ${kl('Shift click')} adds it as another sort`}>{c.l}{s ? <><Ico n={s.dir === 'asc' ? 'arrow-up' : 'arrow-down'} />{sort.length > 1 ? <sup>{i + 1}</sup> : null}</> : null}</button>;
}
const ariaSort = (sort: Sort, k: string) => sort[0]?.k === k ? (sort[0].dir === 'asc' ? 'ascending' : 'descending') : undefined;
function gridHead(cols: Col[], sort: Sort, nw: number, W: number, wrap: boolean) {
  return <thead><tr aria-rowindex={1}><th className="rn">#</th>{cols.map((c, i) => c.k === 'name'
    ? <th key={c.k} className="nmc" aria-sort={ariaSort(sort, c.k)}><SortBtn c={c} sort={sort} /><NameEdge w={nw} W={W} /></th>
    : c.k === 'notes' ? <th key={c.k} data-col={c.k} style={cwStyle(c.cw) ?? { minWidth: c.w + 'px' }} aria-sort={ariaSort(sort, c.k)}><SortBtn c={c} sort={sort} />{' '}<button data-tip={wrap ? 'Show the first line of each note' : 'Show every note in full'} className="lnk bare gwrapb" data-gwrap="" aria-pressed={wrap}>Wrap</button><EdgeTwin cols={cols} i={i} /><ColEdge c={c} /></th>
    : c.k === CHG.k ? <th key={c.k} className="gchg" style={{ minWidth: c.w + 'px' }}>{c.l}<EdgeTwin cols={cols} i={i} /></th>
    : <th key={c.k} data-col={c.k} style={cwStyle(c.cw) ?? { minWidth: c.w + 'px' }} aria-sort={ariaSort(sort, c.k)}><SortBtn c={c} sort={sort} /><EdgeTwin cols={cols} i={i} /><ColEdge c={c} /></th>)}</tr></thead>;
}

type EdProps = { 'aria-label': string; onBlur: () => void };
/** The Notes editor: a text area in a pop-up anchored under the cell, growing with the text up to half the window. Enter
 * adds a line; Ctrl/Cmd+Enter commits and moves down, Tab across, Esc cancels, and leaving it (a click away) commits. */
function NotesBox({ p, val, setVal, commit, cancel }: { p: EdProps; val: string; setVal: (v: string) => void; commit: (mv: [number, number] | null) => void; cancel: () => void }) {
  const ta = useRef<HTMLTextAreaElement | null>(null);
  // Grown to fit as it opens and after each change. The box focuses itself as it attaches, with the caret at the end.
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
  return <PopAt at={<span className="gnote-a" onMouseDown={e => e.preventDefault()}>{val.split('\n')[0]}</span>} className="menu gnote" aria-label={p['aria-label']} sideOffset={2} collisionPadding={8}
    onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()}>
    <textarea ref={attach} aria-label={p['aria-label']} value={val} rows={3} onChange={e => setVal(e.target.value)} onKeyDown={key} onBlur={p.onBlur} />
  </PopAt>;
}

/** The selected cell's id: the table keeps focus and names it, so a screen reader reads the cell as arrows move (#610). */
const cellId = (s: Sel) => `gc-${s.id}-${s.k}`;
const cellAria = (id: string, k: string, sel: boolean, can: boolean, inr: boolean) => ({ id: sel ? cellId({ id, k }) : undefined, 'aria-selected': sel || inr || undefined, 'aria-readonly': can ? undefined : true });

type RowArgs = { S: Plan; C: Computed; cols: Col[]; flat: boolean; shut: ReadonlySet<string>; msel: string[]; gwrap: boolean; ro: boolean; drag: boolean };
/** The selected cell and the open editor, on the rows that have them. */
type Hot = { gsel: Sel | null; ed: Ed | null; done: (s: Sel) => (mv: [number, number] | null) => void; rng: Rng | null };
/** One row, the list's i-th; n is an item's row number. hot: only on a row the selection or the editor is on, so that the
 * others aren't drawn again as these move. */
const GridRow = memo(function GridRow({ args: { S, C, cols, flat, shut, msel, gwrap, ro, drag }, r, i, n, hot, measure }: { args: RowArgs; r: GRow; i: number; n: number; hot?: Hot; measure?: (el: HTMLElement | null) => void }) {
  const tr = { 'aria-rowindex': i + 2, 'data-index': i, ref: measure };
  // Rows without values still get a cell per column, so the column lines (#176) run through them; a lane's Add link
  // takes Ticket and Type, wide enough for it.
  const blank = (from: number) => cols.slice(from).map(c => <td key={c.k}></td>);
  if ('add' in r) { const lab = { task: 'Add task', feat: 'Add feature', obj: 'Add objective', ms: 'Add milestone', ext: 'Add external item' }[r.add]; return <tr {...tr} className="addr"><td className="rn"></td><td className="nmc" data-add={r.add} data-p={r.parent || ''} style={{ paddingLeft: gridPad(r.lvl, true) + 'px' }}><button type="button" className="lnk bare gaddb"><Ico n="plus" />{' ' + lab}</button></td>{blank(1)}</tr> }
  if ('gh' in r) { const open = !shut.has(r.gh); return <tr {...tr} className="lane gh"><td className="rn"></td><td className="nmc"><button className="lnk bare ghb" data-gh={r.gh} aria-expanded={open}><span className="gcar"><Ico n={open ? 'chev-down' : 'chev-right'} /></span>{r.label}</button><span className="ghn">{String(r.n)}</span></td>{blank(1)}</tr> }
  if (r.type === 'msh' || r.type === 'exth') { const ms = r.type === 'msh', off = cols[1]?.k === CHG.k ? 1 : 0; return <tr {...tr} data-row={r.id} className="lane"><td className="rn"></td><td className="nmc" data-tog={r.id}><button type="button" className="lnk bare ghb" aria-expanded={!(ms ? S.msCollapsed : S.extCollapsed)}><span className="gcar"><Ico n={(ms ? S.msCollapsed : S.extCollapsed) ? 'chev-right' : 'chev-down'} /></span>{ms ? 'Milestones' : 'External items'}</button></td>{off ? <td></td> : null}<td colSpan={2}>{ro ? null : <button className="lnk bare accent" data-gadd={ms ? 'ms' : 'ext'}><Ico n="plus" />{`Add ${ms ? 'milestone' : 'external item'}`}</button>}</td>{blank(3 + off)}</tr> }
  if (r.type === 'nph') return <tr {...tr} data-row={r.id} className="lane np"><td className="rn"></td><td className="nmc"><span className="gcar"></span>Not prioritised</td>{blank(1)}</tr>;
  const { gsel = null, ed = null, rng = null } = hot ?? {}, it = r as Item, lvl = flat ? 0 : lvlOf(C, it), inRow = !!rng?.rows.includes(it.id);
  return <tr {...tr} data-row={it.id} className={it.type + (msel.includes(it.id) ? ' msel' : '')}><td data-tip={drag ? 'Open in side panel. Drag to move the row' : 'Open in side panel'} className="rn" data-open={it.id}>{drag ? <span className="ggrip"><Ico n="grip" /></span> : null}{n}</td>{cols.map((c, ci) => {
    const can = cellEditable(it, c.k, ro), src = cellOpens(it, c.k, ro), isSel = gsel?.id === it.id && gsel.k === c.k, editing = !!ed && ed.id === it.id && ed.k === c.k, inr = inRow && rng!.cols.includes(c.k);
    const body = editing && !src ? <Editor S={S} C={C} it={it} ed={ed} done={hot!.done(ed)} /> : null;
    if (ci === 0) return <td key={c.k} className={'nmc' + (ro ? '' : ' ed') + (isSel ? ' gsel' : '') + (inr ? ' grng' : '') + (editing ? ' editing' : '')} {...cellAria(it.id, c.k, isSel, can, inr)} data-id={it.id} data-k="name" data-tip={editing ? undefined : it.name} data-tipcut="" style={{ paddingLeft: gridPad(lvl) + 'px' }}>{body ?? <>
      <Fcs C={C} n={it} />{!flat && (it.type === 'obj' || it.type === 'feat') ? <button type="button" className="lnk bare gcar" data-tog={it.id} aria-expanded={!it.collapsed} aria-label={`${it.collapsed ? 'Expand' : 'Collapse'} ${C.lbl[it.id] ?? ''} ${it.name}`}><Ico n={it.collapsed ? 'chev-right' : 'chev-down'} /></button> : <span className="gcar"></span>}<KindGlyph C={C} n={it} /><span className={'gcd' + idk(C, it.id)}>{C.lbl[it.id] || ''}</span><CommentBadge id={it.id} />{it.name || <span className="muted">Untitled</span>}{ro ? null : <IconButton icon="more" className="quiet sm gmore" data-gmore="" tabIndex={-1} label={`Actions for ${C.lbl[it.id]} ${it.name}`} tip="Row actions" />}</>}</td>;
    return <td key={c.k} className={(can ? 'ed' : src ? 'ro src' : 'ro') + (isSel ? ' gsel' : '') + (inr ? ' grng' : '') + (editing && !src ? ' editing' : '')} {...cellAria(it.id, c.k, isSel, can, inr)} aria-haspopup={src ? 'dialog' : undefined} data-id={it.id} data-k={c.k} style={c.cw ? { maxWidth: c.cw + 'px' } : undefined} data-tip={c.k === 'notes' && !gwrap && !editing && it.notes ? linksText(it.notes, S, C) : c.k === 'kind' ? kindTxt(it) : src ? srcTip(it.type, c.k) || undefined : undefined} data-tipcut={c.k === 'notes' || c.k === 'kind' ? '' : undefined}>{body ?? (c.k === CHG.k ? <ChangeCell id={it.id} /> : <Cell S={S} C={C} it={it} k={c.k} wrap={gwrap} />)}{editing && src ? <SourcePop S={S} C={C} it={it} k={c.k} close={() => hot!.done(ed)(null)} /> : null}</td>;
  })}</tr>;
});

const rowKey = (r: GRow) => 'add' in r ? `a${r.add}:${r.parent || ''}` : 'gh' in r ? 'g:' + r.gh : r.id;
/** A row's height before one like it is drawn (lists.css). */
const guess = (kind: string) => { const n = +kind.slice(1); return kind[0] === 'L' ? Math.max(36, 22 * n) : kind[0] === 'N' ? Math.max(36, 20 * n + 5) : 32 };
/** How wide text is in a cell, in px; an objective's or feature's is in --w-medium. */
let meters: ReturnType<typeof textMeter>[] | null = null;
const px = (t: string, bold: boolean) => (meters ??= [textMeter(document.body, 400), textMeter(document.body, 600)])[bold ? 1 : 0]?.(t) ?? 0;
/** The table's rows, the ones near the window when there are many. pins: rows to keep drawn wherever the page is. */
function Rows({ args, rows, hot, pins, look }: { args: RowArgs; rows: GRow[]; hot: Hot; pins: readonly (string | undefined)[]; look: string }) {
  const box = useRef<HTMLTableSectionElement>(null), { S, C, cols, flat, gwrap } = args;
  // Each item's row number, and the list as useRows() takes it.
  const nos = useMemo(() => { let n = 0; return rows.map(r => isItem(r) ? ++n : 0) }, [rows]);
  const list = useMemo((): RowList => ({
    ids: rows.map(rowKey),
    kind: i => { const r = rows[i]!; return 'add' in r ? 'add' : 'gh' in r ? 'group' : !isItem(r) ? r.type : rowLook(r, cols, gwrap) },
    // A heading's arrow, an Add button or a ticket's link.
    stop: i => { const r = rows[i]!; return !isItem(r) || !flat && (r.type === 'obj' || r.type === 'feat') || !!tkUrl(S, r) },
  }), [rows, cols, gwrap, flat, S]);
  const chg = compared.use(), big = rows.length > WHOLE;
  const wide = useMemo(() => big ? widest(S, C, rows.filter(isItem), cols, px, id => { const d = chg?.byId[id]; return d ? changeParts(d).map(p => p.short) : [] }) : [], [big, S, C, rows, cols, chg]);
  const { on, parts, measure, shown } = useRows(list, box, { look, pins: [...pins, ...wide], guess });
  useLayoutEffect(() => { shownRows.grid = shown; return () => { delete shownRows.grid } }, [shown]);
  // Rows drawn while the view is scrolled sideways: their pinned cells follow.
  useLayoutEffect(() => { if (on) hsFit('grid') });
  const ids = new Set([hot.gsel?.id, hot.ed?.id, ...hot.rng?.rows ?? []]);
  return <tbody ref={box} className={on ? 'win' : undefined}>{parts.map(p => {
    if ('gap' in p) return <tr key={p.k} aria-hidden="true" className="gap"><td colSpan={cols.length + 1} style={{ height: p.gap + 'px' }}></td></tr>;
    const r = rows[p.row]!;
    return <GridRow key={rowKey(r)} args={args} r={r} i={p.row} n={nos[p.row]!} measure={measure} hot={isItem(r) && ids.has(r.id) ? hot : undefined} />;
  })}</tbody>;
}

export function Grid() {
  const P = usePlan(), { S, C } = P, on = useStore(s => s.v.view) === 'grid', msel = useStore(s => s.v.msel), qe = useStore(s => s.v.qe), ro = !useCanEdit();
  const [picked, setGsel] = useState<Sel | null>(null), [opened, setEd] = useState<Ed | null>(null), [shut, setShut] = useState<ReadonlySet<string>>(() => new Set());
  // A view may still list a custom field the plan has since removed: its column is skipped.
  const { V } = useGridView(), cmpOn = !!compared.use();
  const cols = useMemo(() => { const cs: Col[] = V.cols.flatMap(c => { const g = gcol(P.S, c.k); return g ? [{ ...g, cw: c.w }] : [] }); return cmpOn ? [cs[0]!, CHG, ...cs.slice(1)] : cs }, [V, P, cmpOn]);
  // The global status filter applies in Default (edited or not); any other view's own filters replace it (decision 101).
  const base = V.id === DEFAULT_ID ? C.fs : null;
  // Wrap (#184): a saved view that set it keeps its own; otherwise the per-browser setting, which Default always uses.
  const [gnotes, setGnotes] = useState(() => LS.get(K.gnotes) === '1'), gwrap = V.wrap ?? gnotes;
  useHScroll('grid'); useSizes();
  // The Name column's limit follows the Grid's visible width, known only once it shows: measured before paint, after
  // every draw, and set only when it changed.
  const [W, setW] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect -- measuring needs the laid-out Grid
  useLayoutEffect(() => { const w = gnW(); if (w !== W) setW(w) });
  // Switching views or opening a release clears the selected cell.
  const [wasOn, setWasOn] = useState(on);
  if (on !== wasOn) { setWasOn(on); if (!on) { setGsel(null); setEd(null) } }
  // P, not S: S changes in place, and P is new after every edit (typing included).
  const cal = calNames.use(), vr = useMemo(() => on ? viewRows(P.S, P.C, V, base, shut, cal) : null, [on, P, V, base, shut, cal]);
  const rows = useMemo(() => vr ? gridRows(P.C, vr).filter(r => !(ro && 'add' in r)) : [], [P, vr, ro]), items = rows.filter(isItem), flat = vr?.mode !== 'tree';
  // A cell whose row or column is hidden (collapsed, filtered) isn't selected while it is.
  const gsel = picked && items.some(i => i.id === picked.id) && cols.some(c => c.k === picked.k) ? picked : null;
  // Rows Shift+Up and Down selected: where they started, what was selected before, and where the last key left it.
  const span = useRef<{ from: string; base: string[]; at: string; msel: string[] } | null>(null);
  useLayoutEffect(() => { if (on) hsFit('grid') });
  const focusGrid = () => gridTable()?.focus({ preventScroll: true });
  // A block of cells (#565) runs from the selected cell to far, its other corner; it goes once the selected cell moves.
  const [far, setFar] = useState<{ from: Sel; to: Sel } | null>(null), corner = far && gsel && far.from.id === gsel.id && far.from.k === gsel.k ? far.to : null;
  const { move, tab, block, grow } = useGridMove(items, cols, gsel, setGsel, corner, to => { if (gsel) setFar({ from: gsel, to }) });
  const rng = block();
  // An editor or popover goes with its row or column (its status filtered out, the item's adding undone), or the Grid would
  // keep waiting for it to close. Focus went with it, so it comes back to the Grid.
  const gone = !!opened && !(items.some(i => i.id === opened.id) && cols.some(c => c.k === opened.k)), ed = gone ? null : opened, lost = useRef(false);
  // Focus leaving a box for something else, which gets it only after the box has closed: a press on the plan's title.
  const going = useRef(false);
  if (gone) setEd(null);
  useLayoutEffect(() => { if (ed) lost.current = true; else if (lost.current) { lost.current = false; if (on && !going.current && (!document.activeElement || document.activeElement === document.body)) focusGrid() } });
  /** The rows and columns an action on cells takes: the block, else the selected cell's column in every shown row selected
   * with it, else that cell. many: selected rows, which may have others between them. */
  const target = (): (Rng & { many?: boolean }) | null => {
    if (rng || !gsel) return rng;
    const many = msel.length > 1 && msel.includes(gsel.id) && !OWN.has(gsel.k);
    return { rows: many ? items.filter(i => msel.includes(i.id)).map(i => i.id) : [gsel.id], cols: [gsel.k], many };
  };
  const cellsOf = (t: Rng) => t.rows.flatMap(id => t.cols.filter(k => k !== CHG.k).map(k => ({ id, k })));
  // The Grid's own copy and paste, while no text is selected and no editor is open.
  const mine = () => !ed && (document.activeElement === gridEl() || document.activeElement === gridTable());
  const onCopy = (e: ClipboardEvent) => {
    const t = target(); if (!mine() || !t || String(getSelection() ?? '')) return;
    e.preventDefault(); e.clipboardData.setData('text/plain', blockText(t.rows.map(id => t.cols.map(k => k === CHG.k ? '' : toText(S, C, C.map[id]!, k)))));
  };
  const onPaste = (e: ClipboardEvent) => {
    if (!mine() || ro) return;
    e.preventDefault(); const text = e.clipboardData.getData('text/plain'), t = target();
    if (!text) { toast('Nothing pasted: the clipboard has no text.'); return }
    // A cell or corner that was selected and is hidden or gone now is no place to paste, and neither is the row beside it.
    if (!t || corner && !rng && !items.some(i => i.id === corner.id)) { toast(picked ? 'Nothing pasted: the selected cells aren\'t shown any more. Select a cell first.' : 'Nothing pasted: select a cell first.'); return }
    const b = parseBlock(text), bw = Math.max(...b.map(r => r.length));
    // A block pastes from the selection's corner, repeated when the selection is a whole number of blocks.
    const r0 = items.findIndex(i => i.id === t.rows[0]), c0 = cols.findIndex(c => c.k === t.cols[0]); if (r0 < 0 || c0 < 0) return;
    const nr = t.rows.length % b.length ? b.length : t.rows.length, nc = t.cols.length % bw ? bw : t.cols.length, put: Put[] = []; let over = 0;
    for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) {
      const x = b[i % b.length]![j % bw]; if (x === undefined) continue;
      const id = t.many ? t.rows[i] : items[r0 + i]?.id, k = cols[c0 + j]?.k; if (!id || !k) over++; else if (k !== CHG.k) put.push({ id, k, t: x });
    }
    putBlock(put, 'pasted', [...over ? [`${over} past the ${t.many ? 'selected rows' : 'Grid\'s edge'} left out.`] : [], ...t.many ? hiddenSay() : []]);
  };
  /** Ctrl+D: the top row's cells into the rows below them; a cell on its own takes the one above it. */
  const fillDown = () => {
    const t = target(); if (!t || ro) return; let { rows } = t;
    if (rows.length === 1) { const i = items.findIndex(x => x.id === rows[0]); if (i < 1) return; rows = [items[i - 1]!.id, rows[0]!] }
    const top = C.map[rows[0]!]!; putBlock(cellsOf({ rows: rows.slice(1), cols: t.cols }).map(c => ({ ...c, t: toText(S, C, top, c.k) })), 'filled', t.many ? hiddenSay() : []);
  };
  const edit = (s: Sel | null, initial?: string) => { if (s && (cellEditable(C.map[s.id], s.k, ro) || cellOpens(C.map[s.id], s.k, ro))) setEd({ ...s, initial }) };
  // Focus comes back in the layout effect above, if nothing else took it: Filter or More, opened by the click that closed this.
  const done = (s: Sel) => (mv: [number, number] | null) => { setEd(null); if (mv) move(mv[0], mv[1], s) };
  const add = (type: ItemType, parent?: string) => {
    const it = addRow(type, parent);
    if (!store.get().plan.C.map[it.id]) return; // refused (view only, or a field lock), and said so
    // A view's filters or grouping may hide the new row: say so, with a way to show it.
    const P = store.get().plan, gv = gridViewNow(), shown = viewRows(P.S, P.C, gv, gv.id === DEFAULT_ID ? P.C.fs : null, shut, calNames.get()).rows.some(r => 'id' in r && r.id === it.id);
    if (!shown) { toast(`Added ${P.C.lbl[it.id] || it.name}, hidden by this view's filters`, { label: 'Show', run: () => { setShut(new Set()); clearGridFilters() } }); return }
    const s = { id: it.id, k: 'name' }; setGsel(s); setEd(s);
  };
  const head = useHeaderDrag();
  // Rows drag where they stand in the outline or the priority list (#565); sorted or grouped another way, they don't.
  const dragRows = !ro && vr && vr.mode !== 'flat' ? vr.rows as Row[] : null, rowDrag = useRowDrag(dragRows, vr?.mode === 'prio');
  const nameId = nameNext.use();
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a row just added elsewhere (its menu) opens its Name here
  useEffect(() => { if (nameId && on) { nameNext.set(null); const s = { id: nameId, k: 'name' }; setGsel(s); setEd(s) } }, [nameId, on]);
  /** The row's menu (surfaces/ContextMenus.tsx), opened at el. */
  const rowMenu = (el: Element) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new globalThis.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left, clientY: r.bottom })) };

  const onClick = (e: MouseEvent) => {
    if (ed) return;
    const tg = e.target as HTMLElement, c = (s: string) => tg.closest<HTMLElement>(s);
    const sb = c('[data-sort]'); if (sb) { if (!head.dragged()) sortBy(sb.dataset.sort!, e.shiftKey); return }
    const gh = c('[data-gh]'); if (gh) { const k = gh.dataset.gh!, n = new Set(shut); if (!n.delete(k)) n.add(k); setShut(n); return }
    if (c('[data-gwrap]')) { if (V.id === DEFAULT_ID) { setGnotes(!gwrap); LS.set(K.gnotes, gwrap ? '0' : '1') } else editGridView(x => { x.wrap = !gwrap }); return }
    const ad = c('[data-add]'); if (ad) { add(ad.dataset.add as ItemType, ad.dataset.p || undefined); return }
    const ga = c('[data-gadd]'); if (ga) { add(ga.dataset.gadd as ItemType); return }
    const tg2 = c('[data-tog]'); if (tg2) { const id = tg2.dataset.tog!; editView((S, C) => { if (id === '__ms') S.msCollapsed = !S.msCollapsed; else if (id === '__ext') S.extCollapsed = !S.extCollapsed; else C.map[id]!.collapsed = !C.map[id]!.collapsed }); if (e.detail) focusGrid(); return }
    if (rowDrag.dragged()) return;
    const gm = c('[data-gmore]'); if (gm) { rowMenu(gm); return }
    const op = c('[data-open]');
    if (op && e.shiftKey) { mselRange(items.map(i => i.id), op.dataset.open!); return }
    if (op) { openItem(op.dataset.open!, { full: e.metaKey || e.ctrlKey, el: op }); return }
    const td = c('td[data-k]'); if (!td) return;
    // A ticket link opens in a new tab on its own, without selecting the cell.
    if (c('a[href]')) return;
    if (e.shiftKey && gsel) { setFar({ from: gsel, to: { id: td.dataset.id!, k: td.dataset.k! } }); focusGrid(); return }
    const s = { id: td.dataset.id!, k: td.dataset.k! }, was = gsel && gsel.id === s.id && gsel.k === s.k;
    setGsel(s); focusGrid();
    if (was) edit(s);
  };
  const onDbl = (e: MouseEvent) => {
    const tg = e.target as HTMLElement, td = tg.closest<HTMLElement>('td[data-k]');
    if (!td || ed || tg.closest('a[href],[data-gmore]')) return;
    const s = { id: td.dataset.id!, k: td.dataset.k! }; setGsel(s); edit(s);
  };
  const onKey = (e: KeyboardEvent) => {
    if (ed || e.target !== gridEl() && e.target !== gridTable()) return;
    const k = e.key;
    if (gsel && (k === 'ContextMenu' || e.shiftKey && k === 'F10')) { const td = gridEl()!.querySelector('td.gsel'); if (td) { e.preventDefault(); rowMenu(td) } return }
    if (gsel && !ro && e.altKey && (k === 'ArrowDown' || k === 'ArrowUp')) { e.preventDefault(); if (dragRows) (vr?.mode === 'prio' ? prioMove : stepRow)(gsel.id, k === 'ArrowUp' ? -1 : 1); else toast('Rows move only in the breakdown\'s own order. Clear the sort and grouping first.'); return }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && !e.shiftKey && k.toLowerCase() === 'd' && gsel) { e.preventDefault(); fillDown(); return }
    if (gsel && e.shiftKey && k === ' ' && !mod) { e.preventDefault(); mselToggle(gsel.id); return }
    // The row number's two uses by key: Shift+Enter opens the row's panel, Shift+Space selects the row for bulk
    // changes, and once it's selected Shift+Up and Down add rows. Otherwise Shift and an arrow select a block of cells.
    if (gsel && e.shiftKey && k === 'Enter') { e.preventDefault(); openItem(gsel.id, { full: true, key: true }); return }
    if (gsel && e.shiftKey && !mod && !rng && msel.includes(gsel.id) && (k === 'ArrowDown' || k === 'ArrowUp')) {
      e.preventDefault(); const d = k === 'ArrowDown' ? 1 : -1, to = items[items.findIndex(i => i.id === gsel.id) + d]; if (!to) return;
      const p = span.current, { from, base } = p && p.at === gsel.id && p.msel === msel ? p : { from: gsel.id, base: msel };
      span.current = { from, base, at: to.id, msel: mselSpan(items.map(i => i.id), from, to.id, base) }; move(d, 0); return;
    }
    if (e.shiftKey && gsel && !mod && k.startsWith('Arrow')) { e.preventDefault(); grow(k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0, k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0); return }
    if (k === 'ArrowDown') { e.preventDefault(); move(1, 0) } else if (k === 'ArrowUp') { e.preventDefault(); move(-1, 0) }
    else if (k === 'ArrowRight') { e.preventDefault(); move(0, 1) } else if (k === 'ArrowLeft') { e.preventDefault(); move(0, -1) }
    else if (k === 'Tab') { if (tab(e.shiftKey ? -1 : 1)) e.preventDefault() }
    else if (k === 'Enter' || k === 'F2') { e.preventDefault(); edit(gsel) }
    // One Esc does one thing: leaving the cell keeps the rows and the item selected.
    else if (k === 'Escape') { if (gsel) { e.preventDefault(); if (rng) setFar(null); else setGsel(null) } }
    else if ((k === 'Delete' || k === 'Backspace') && gsel) {
      // A block clears what can be cleared; on one cell that can't be, the key is the page's, which asks to delete the item (#610).
      if (rng && !ro) { e.preventDefault(); clearCells(cellsOf(rng)) }
      else if (cellEditable(C.map[gsel.id], gsel.k, ro) && !['name', 'status', 'rel'].includes(gsel.k)) { e.preventDefault(); setCell(gsel.id, gsel.k, '') }
    }
    else if (k.length === 1 && !e.ctrlKey && !e.metaKey && gsel) { if (cellEditable(C.map[gsel.id], gsel.k, ro) || cellOpens(C.map[gsel.id], gsel.k, ro)) { e.preventDefault(); edit(gsel, k === ' ' && cols.find(c => c.k === gsel.k)?.d ? undefined : k) } }
  };

  const args = useMemo(() => ({ S: P.S, C: P.C, cols, flat, shut, msel, gwrap, ro, drag: !!dragRows }), [P, cols, flat, shut, msel, gwrap, ro, dragRows]);
  const nw = gnWidth(W);
  return <div id="gridv" className="gridv" style={{ '--gnw': nw + 'px' } as CSSProperties} hidden={!on} role="tabpanel" aria-labelledby="tab-grid" onClick={onClick} onDoubleClick={onDbl} onKeyDown={onKey} onCopy={onCopy} onPaste={onPaste}
<<<<<<< HEAD
      onMouseDown={e => { if (e.shiftKey && (e.target as HTMLElement).closest('td[data-k],td.rn')) e.preventDefault() }} onPointerDown={e => { gtDown(e); rowDrag.down(e) }} onDragStart={e => e.preventDefault()}>
    {on ? <table role="grid" tabIndex={0} aria-label="Plan items" aria-multiselectable="true" aria-rowcount={rows.length + 1} aria-activedescendant={gsel && !ed ? cellId(gsel) : undefined} className={'gt' + (V.dense ? ' dense' : '') + (gwrap ? ' gwrap' : '')} {...head.props}>{gridHead(cols, V.sort, nw, W, gwrap)}<Rows args={args} rows={rows} hot={{ gsel, ed, done, rng }} pins={[gsel?.id, corner?.id, ed?.id, qe ?? undefined]} look={(V.dense ? 'dense' : '') + (gwrap ? 'wrap' : '')} /></table> : null}
=======
      onMouseDown={e => { if (e.shiftKey && (e.target as HTMLElement).closest('td[data-k],td.rn')) e.preventDefault() }} onPointerDown={e => { gtDown(e); rowDrag.down(e) }} onDragStart={e => e.preventDefault()}
      onFocusCapture={() => { going.current = false }} onBlurCapture={e => { going.current = !!e.relatedTarget }}>
    {on ? <table role="grid" tabIndex={0} aria-label="Plan items" aria-multiselectable="true" aria-activedescendant={gsel && !ed ? cellId(gsel) : undefined} className={'gt' + (V.dense ? ' dense' : '') + (gwrap ? ' gwrap' : '')} {...head.props}>{gridHead(cols, V.sort, nw, W, gwrap)}
      <tbody><Rows args={args} rows={rows} hot={{ gsel, ed, done, rng }} /></tbody></table> : null}
>>>>>>> origin/main
    <Hsb />
  </div>;
}
