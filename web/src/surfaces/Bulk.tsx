// Multi-select and the bulk bar (decision 54). Shift+click on a task, milestone, external, objective or feature (#557) (map, Gantt) adds or removes
// it; on the Grid's row numbers it extends a range from the last one picked, as in a spreadsheet. Ctrl/Cmd+A picks every
// item shown in the view, Esc clears. The selection is view state (v.msel), never saved. Each bulk action is one
// mutate(), so one Undo takes it back.
import { useState } from 'react';
import { KIND, link, stampStatus } from '../model/core';
import { wouldLoop } from '../model/compute';
import { delApply, delPlan, parentsOfAll, shiftItem } from '../model/items';
import type { Item } from '../model/types';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { mutate, setView, store, toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { NumberField } from '../ui/fields';
import { DateField } from '../ui/DateField';
import { GRP_ORDER, grpOrderOk, isGrp, setGrpDate } from '../model/grpDates';
import { Ico } from '../ui/Icon';
import { Item as MItem, Menu, Pop, Sep } from '../ui/menus';
import { Arm } from './edparts';
import { asKind, putOwner } from '../model/cells';
import { usePeopleList } from './ItemEditor';
import { TYPE_KEYS } from '../model/gridCols';
import { askType, copyRows, moveUnder } from '../state/rowEdits';
import { statuses } from '../model/statuses';
import { shownRows } from '../state/shownRows';
import { Tip } from '../ui/Tip';

const PICK: Record<string, true> = { task: true, ms: true, ext: true, obj: true, feat: true };
const pickable = (id: string) => !!PICK[store.get().plan.C.map[id]?.type ?? ''];
/** Where a Grid range starts: the last row picked. */
let rangeFrom: string | null = null;

export function mselToggle(id: string) {
  if (!pickable(id)) return;
  const m = store.get().v.msel; rangeFrom = id;
  setView({ msel: m.includes(id) ? m.filter(x => x !== id) : [...m, id] });
}
/** Shift+click on a Grid row: every pickable row from the last one picked to this one, in the order shown, of the
 * clicked row's kind: objectives and features (#557), or tasks, milestones and externals. */
export function mselRange(order: string[], id: string) {
  const a = rangeFrom ? order.indexOf(rangeFrom) : -1, b = order.indexOf(id);
  if (a < 0 || b < 0) { mselToggle(id); return }
  const C = store.get().plan.C, g = isGrp(C.map[id]!), m = store.get().v.msel;
  const add = order.slice(Math.min(a, b), Math.max(a, b) + 1).filter(x => pickable(x) && isGrp(C.map[x]!) === g && !m.includes(x));
  setView({ msel: [...m, ...(a > b ? add.reverse() : add)] });
}
/** Shift+Up and Down in the Grid: `base` and every pickable row from `from` to `to`, of from's kind. Returns what it
 * selected, so the next key can tell whether it carries on from here. */
export function mselSpan(order: string[], from: string, to: string, base: readonly string[]): string[] {
  const C = store.get().plan.C, g = isGrp(C.map[from]!), a = order.indexOf(from), b = order.indexOf(to), ids = order.slice(Math.min(a, b), Math.max(a, b) + 1);
  const msel = [...new Set([...base, ...(a > b ? ids.reverse() : ids).filter(x => pickable(x) && isGrp(C.map[x]!) === g)])];
  rangeFrom = from; setView({ msel }); return msel;
}
export function mselClear() { rangeFrom = null; if (store.get().v.msel.length) setView({ msel: [] }) }
/** Ctrl/Cmd+A: every task, milestone and external the open view shows, top to bottom. Objectives and features are
 * picked only one by one (#557), so select-all then Delete never takes whole branches. */
export function mselAll() {
  const v = store.get().v, sel = ({ map: '#grid .lr[data-id]', grid: '#gridv td[data-id]', gantt: '#ganttv .tll[data-id]', backlog: '#bkv .bk-row[data-id]' } as Record<string, string>)[v.view];
  if (!sel) return false;
  const C = store.get().plan.C, drawn = () => [...document.querySelectorAll<HTMLElement>(sel)].map(e => e.dataset.id!);
  const ids = [...new Set(shownRows[v.view]?.ids ?? drawn())].filter(id => C.map[id] && pickable(id) && !isGrp(C.map[id]));
  setView({ msel: ids }); return true;
}

// ------------------------------------------------------------------ the actions, each one plan edit
const each = (ids: string[], f: (it: Item) => void) => mutate((_, C) => { for (const id of ids) { const it = C.map[id]; if (it) f(it) } });
/** v: one of the plan's statuses (#389) or a category; milestones and externals take its category as their own. */
export const bulkStatus = (ids: string[], v: string) => mutate((S, C) => {
  const L = statuses(S), cat = L.find(s => s.id === v)?.cat ?? v;
  for (const id of ids) { const it = C.map[id]; if (it && !isGrp(it)) stampStatus(it, it.type === 'task' ? v : asKind(it, cat), L) }
});
/** Sets the target start (startBy) or target end (due) of every objective and feature in ids to v ('' clears it), as
 * one edit; refuses them all, changing none, when any would end with its target end before its target start. */
export function setGrpAll(ids: string[], f: 'startBy' | 'due', v: string) {
  const C = store.get().plan.C, gs = ids.map(id => C.map[id]).filter((it): it is Item => !!it && isGrp(it));
  if (!gs.length) return;
  if (gs.some(it => !grpOrderOk(f === 'startBy' ? v : it.startBy, f === 'due' ? v : it.due))) { toast(GRP_ORDER); return }
  mutate((_, C2) => { for (const g of gs) { const it = C2.map[g.id]; if (it) setGrpDate(it, f, v) } });
}
/** Clears the target start and end of every objective and feature in ids, as one edit. */
export const clearGrpAll = (ids: string[]) => each(ids, it => { if (isGrp(it)) { it.startBy = ''; it.due = '' } });
/** Sets the actual start (startedOn) or actual end (doneOn) of every task in ids to v ('' clears it), as one edit (#562). */
export const setActAll = (ids: string[], f: 'startedOn' | 'doneOn', v: string) => each(ids, it => { if (it.type === 'task') it[f] = v });
/** Clears the actual start and end of every task in ids, as one edit. */
export const clearActAll = (ids: string[]) => each(ids, it => { if (it.type === 'task') { it.startedOn = ''; it.doneOn = '' } });
export const setRelAll = (ids: string[], r: string) => each(ids, it => { if (it.type === 'task') it.rel = r });
const shiftAll = (ids: string[], n: number) => each(ids, it => shiftItem(it, n));
/** Links each picked task, milestone or external to the one before it (finish to start), in the order picked; a link
 * that would close a loop is skipped. Objectives and features can't be linked to, so they are left out. */
export function chainAll(all: string[]) {
  // added: the links this pass has made, since C is from before the edit.
  const C = store.get().plan.C, ids = all.filter(id => C.isN(id)), added = new Map<string, string[]>(); let made = 0, loop = 0;
  mutate((_, C2) => {
    for (let i = 1; i < ids.length; i++) {
      const a = ids[i - 1]!, b = C2.map[ids[i]!]; if (!b || !C2.map[a] || b.deps.some(l => l.id === a)) continue;
      if (wouldLoop(C, added, b, a)) { loop++; continue }
      b.deps.push(link(a, 'FS')); added.set(a, [...added.get(a) ?? [], b.id]); made++;
    }
  });
  toast(`${made} ${made === 1 ? 'link' : 'links'} added${loop ? `; ${loop} skipped, ${loop === 1 ? 'it' : 'they'} would make a loop` : ''}.`);
}
export function deleteAll(ids: string[]) {
  mutate(S => { for (const id of ids) { if (!S.items.some(i => i.id === id)) continue; const { gone, back } = delPlan(S, id); delApply(S, gone, back) } });
  setView({ msel: [], sel: null });
}

/** A date and the button that sets it, as a form: a date the field refuses can't be set (#826). */
function SetDate({ id, label, go, value, onChange, onSet }: { id: string; label: string; go: string; value: string; onChange: (v: string) => void; onSet: () => void }) {
  return <form className="bulk-set" onSubmit={e => { e.preventDefault(); onSet() }}>
    <DateField id={id} label={label} value={value} onChange={onChange} />
    <button className="btn sm" id={id + '-go'} disabled={!value}>{go}</button>
  </form>;
}

/** The bar's height for the toast, which sits above it (.toast in components.css). */
function barHeight(el: HTMLElement | null) {
  if (!el) return;
  const root = document.documentElement.style, ro = new ResizeObserver(() => root.setProperty('--bulk-h', el.offsetHeight + 'px'));
  ro.observe(el);
  return () => { ro.disconnect(); root.removeProperty('--bulk-h') };
}

export function BulkBar() {
  const msel = useStore(s => s.v.msel), { S, C } = usePlan(), [owner, setOwner] = useState(''), [days, setDays] = useState('7'), [sb, setSb] = useState(''), [due, setDue] = useState('');
  const [asb, setAsb] = useState(''), [aend, setAend] = useState(''), people = usePeopleList('bulk-ow');
  const ids = msel.filter(id => C.map[id]), n = ids.length, edit = useCanEdit();
  if (!n || !edit) return null;
  const tasks = ids.filter(id => C.map[id]!.type === 'task').length, dated = ids.some(id => C.map[id]!.startBy || C.map[id]!.due);
  const grps = ids.filter(id => isGrp(C.map[id]!)), leaves = n - grps.length;
  const under = parentsOfAll(C, ids), sh = (sign: number) => { const d = Math.floor(+days); if (d > 0) shiftAll(ids, sign * d) };
  return <div id="bulk" ref={barHeight} className="bulk" role="toolbar" aria-label="Bulk actions">
    <b className="bulk-n">{`${n} selected`}</b>
    <Menu id="bulk-st" label="Set status" trigger={<Tip tip={leaves ? undefined : 'Objectives and features take their status from their tasks'} wrap={!leaves}><button className="btn sm" id="bulk-st-btn" disabled={!leaves}>Status<Ico n="chev-down" /></button></Tip>}>
      {statuses(S).map(s => <MItem key={s.id} data-st={s.id} onSelect={() => bulkStatus(ids, s.id)}>{s.name}</MItem>)}
    </Menu>
    <Pop id="bulk-ow" label="Set owner" trigger={<button className="btn sm" id="bulk-ow-btn">Owner<Ico n="chev-down" /></button>}>
      <form className="bulk-f" onSubmit={e => { e.preventDefault(); const o = owner.trim(); each(ids, it => putOwner(it, o, people.ps)) }}>
        <label className="field">Owner<input id="bulk-ow-in" value={owner} list={people.list} autoComplete="off" placeholder="Leave blank to clear the owner" onChange={e => setOwner(e.target.value)} /></label>{people.el}
        <button className="btn sm pri" id="bulk-ow-go">{`Set for ${n}`}</button></form>
    </Pop>
    <Menu id="bulk-rel" label="Move to release" trigger={<Tip tip={tasks ? undefined : 'Only tasks have a release'} wrap={!tasks}><button className="btn sm" id="bulk-rel-btn" disabled={!tasks}>Release<Ico n="chev-down" /></button></Tip>}>
      <MItem data-rel="" onSelect={() => setRelAll(ids, '')}>Same as feature</MItem><MItem data-rel="-" onSelect={() => setRelAll(ids, '-')}>No release</MItem><Sep />
      {S.releases.map(r => <MItem key={r.id} data-rel={r.id} onSelect={() => setRelAll(ids, r.id)}>{r.name || 'Untitled release'}</MItem>)}
    </Menu>
    <Menu id="bulk-under" label="Move to" trigger={<Tip tip={under.length ? undefined : grps.length === n && !C.map[ids[0]!]!.parent ? 'Objectives are the top level' : 'Pick items of one type to move them together'} wrap={!under.length}><button className="btn sm" id="bulk-under-btn" disabled={!under.length}>Move to<Ico n="chev-down" /></button></Tip>}>
      {under.map(p => <MItem key={p.id} data-under={p.id} onSelect={() => moveUnder(ids, p.id)}><span style={{ paddingLeft: `calc(${p.lvl}*var(--s4))` }}>{p.name}</span></MItem>)}
    </Menu>
    <Menu id="bulk-type" label="Change type" trigger={<button className="btn sm" id="bulk-type-btn">Type<Ico n="chev-down" /></button>}>
      {TYPE_KEYS.map(t => <MItem key={t} data-type={t} onSelect={() => askType(ids, t)}>{KIND[t]}</MItem>)}
    </Menu>
    <button className="btn sm" id="bulk-dup" onClick={() => copyRows(ids)}><Ico n="copy" />Duplicate</button>
    <Pop id="bulk-dt" label="Dates" trigger={<Tip tip={dated || tasks ? undefined : 'None of them has a target start or end date'} wrap={!dated && !tasks}><button className="btn sm" id="bulk-dt-btn" disabled={!dated && !tasks}>Dates<Ico n="chev-down" /></button></Tip>}>
      {dated ? <div className="bulk-f"><label className="field">Shift target start and end dates by<NumberField id="bulk-dt-in" min={1} value={days} onInput={setDays} /></label>
        <div className="btns"><button className="btn sm" id="bulk-dt-early" onClick={() => sh(-1)}><Ico n="chev-left" />Earlier</button><button className="btn sm" id="bulk-dt-late" onClick={() => sh(1)}>Later<Ico n="chev-right" /></button></div></div> : null}
      {tasks ? <div className="bulk-f">
        <SetDate id="bulk-act-sb" label={`Set actual start for ${tasks} ${tasks === 1 ? 'task' : 'tasks'}`} go="Set actual start" value={asb} onChange={setAsb} onSet={() => setActAll(ids, 'startedOn', asb)} />
        <SetDate id="bulk-act-end" label={`Set actual end for ${tasks} ${tasks === 1 ? 'task' : 'tasks'}`} go="Set actual end" value={aend} onChange={setAend} onSet={() => setActAll(ids, 'doneOn', aend)} />
        <button className="btn sm" id="bulk-act-clear" onClick={() => clearActAll(ids)}><Ico n="x" />Clear actual dates</button>
      </div> : null}
    </Pop>
    {grps.length ? <Pop id="bulk-gd" label="Target start and end of objectives and features" trigger={<button className="btn sm" id="bulk-gd-btn">Target dates<Ico n="chev-down" /></button>}>
      <div className="bulk-f">
        <SetDate id="bulk-gd-sb" label={`Set target start for ${grps.length}`} go="Set target start" value={sb} onChange={setSb} onSet={() => setGrpAll(grps, 'startBy', sb)} />
        <SetDate id="bulk-gd-due" label={`Set target end for ${grps.length}`} go="Set target end" value={due} onChange={setDue} onSet={() => setGrpAll(grps, 'due', due)} />
        <button className="btn sm" id="bulk-gd-clear" onClick={() => clearGrpAll(grps)}><Ico n="x" />Clear target dates</button>
      </div>
    </Pop> : null}
    <Tip tip="Each one waits on the one picked before it (finish to start)"><button className="btn sm" id="bulk-chain" disabled={n < 2} onClick={() => chainAll(ids)}><Ico n="link" />Link in order</button></Tip>
    <Arm className="btn sm danger" id="bulk-del" icon="trash" label="Delete" armed={grps.length ? `Delete ${n}, with what's under them?` : `Delete ${n}?`} onFire={() => deleteAll(ids)} />
    <IconButton icon="x" id="bulk-x" label="Clear selection" tip="Clear selection (Esc)" onClick={mselClear} />
  </div>;
}
