// The Board's columns (#482): each is one of the plan's statuses (#389), so its name, order and category are the
// status's, changed in one mutate() through setStatuses as the Statuses dialog does. Its colour, WIP limit and whether
// it is hidden or collapsed are Board settings (S.board, a view field). A column header is dragged by its grip to
// reorder; its menu collapses, hides, moves, adds and deletes columns and opens Column settings.
import { useState } from 'react';
import { MAX_WIP, normBoard, type BCol, type BLanes, type BoardCfg } from '../model/board';
import { nid } from '../model/core';
import { MAX_ST, setStatuses, ST_CATS, ST_NAME, statuses, stDupName, stMissingCat, stUsed, type PStatus, type StCat } from '../model/statuses';
import type { Plan } from '../model/types';
import { cell } from '../state/cell';
import { useCanEdit } from '../state/hooks';
import { EditOnly } from './edparts';
import { editView, mutate, store } from '../state/store';
import { PAL, palCss, palNow } from '../styles/palette';
import { Count, IconButton } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { DragHandle, useSortableItem } from '../ui/dnd';
import { NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Sep } from '../ui/menus';
import { RowMenu } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { openStatuses } from './Statuses';

const LANES: { v: BLanes; l: string }[] = [
  { v: 'none', l: 'No swimlanes' }, { v: 'owner', l: 'By owner' }, { v: 'feat', l: 'By feature' }, { v: 'obj', l: 'By objective' }, { v: 'label', l: 'By first label' },
];

/** Changes the Board settings (a view field: no Undo step, as the WIP limits always were). */
function setCfg(fn: (b: BoardCfg) => BoardCfg) { editView(S => { const b = normBoard(fn({ ...S.board })); if (b) S.board = b; else delete S.board }) }
const toggle = (xs: readonly BCol[] | undefined, c: BCol, on: boolean) => on ? [...new Set([...xs ?? [], c])] : (xs ?? []).filter(x => x !== c);
export const setLanes = (v: BLanes) => setCfg(b => ({ ...b, lanes: v === 'none' ? undefined : v }));
const setHidden = (c: BCol, on: boolean) => setCfg(b => ({ ...b, hidden: toggle(b.hidden, c, on) }));
export const setCollapsed = (c: BCol, on: boolean) => setCfg(b => ({ ...b, collapsed: toggle(b.collapsed, c, on) }));

/** Moves column id to sit where `to` is in the plan's statuses (one Undo step). */
export function moveCol(id: BCol, to: BCol) {
  mutate(S => {
    const L = statuses(S), from = L.findIndex(s => s.id === id), at = L.findIndex(s => s.id === to);
    if (from < 0 || at < 0 || from === at) return;
    const rows = L.filter(s => s.id !== id);
    rows.splice(at, 0, L[from]!);
    setStatuses(S, rows);
  });
}
/** Why column st can't be deleted, or '' when it can: it still has tasks (in the whole plan, not just the filter's),
 * or it is the last of its category. */
export function noDelete(S: Plan, L: readonly PStatus[], st: PStatus) {
  const n = stUsed(S, L, st.id), miss = stMissingCat(L.filter(s => s.id !== st.id));
  if (n) return `Move its ${n === 1 ? 'task' : `${n} tasks`} out first`;
  return miss ? `The only ${miss[1]} column: every task needs somewhere to go` : '';
}
function delCol(id: BCol) { mutate(S => setStatuses(S, statuses(S).filter(s => s.id !== id))) }

/** The Column settings dialog: an existing column (`col`), or a new one after `after` (null: at the end). */
const dlg = cell<{ col: BCol } | { after: BCol | null } | null>(null);
export const addCol = (after: BCol | null) => dlg.set({ after });

export function ColHead({ st, n, b, i, last, collapsed, why }: { st: PStatus; n: number; b: BoardCfg | undefined; i: number; last: boolean; collapsed: boolean; why: string }) {
  const col = st.id, nm = st.name, wip = b?.wip?.[col], over = !!wip && n > wip, edit = useCanEdit(), color = b?.color?.[col];
  const { setNode, style, dragging, handle } = useSortableItem(col, `Reorder column ${nm}`);
  const cnt = <Count n={n} tone={over ? 'late' : undefined} label={`${n} ${n === 1 ? 'task' : 'tasks'}${wip ? `, WIP limit ${wip}${over ? ', over the limit' : ''}` : ''}`} />;
  return <div ref={setNode} style={style} className={'kn-ch' + (collapsed ? ' shut' : '') + (dragging ? ' drag-gap' : '')} data-col={col} role="group" aria-label={`${nm} column`}>
    {color ? <i className="kn-tint" style={{ background: palCss(palNow(color)) }} aria-hidden="true"></i> : null}
    {edit && !collapsed ? <DragHandle {...handle} /> : null}
    {collapsed ? <Tip tip={`${nm}: expand`}><button type="button" className="kn-open" data-expand={col} aria-label={`Expand ${nm}`} aria-expanded="false" onClick={() => setCollapsed(col, false)}><Ico n="unfold" /></button></Tip>
      : <><span className={'dot ' + st.cat} aria-hidden="true"></span><h3>{nm}</h3></>}
    {cnt}
    {wip && !collapsed ? <Tip tip={over ? `Over its WIP limit of ${wip}` : `WIP limit ${wip}`}><span className={'kn-wip' + (over ? ' over' : '')} aria-hidden="true">{`/ ${wip}`}</span></Tip> : null}
    {collapsed ? null : <ColMenu st={st} i={i} last={last} why={why} />}
  </div>;
}

/** why: the reason Delete column is off, or ''. */
function ColMenu({ st, i, last, why }: { st: PStatus; i: number; last: boolean; why: string }) {
  const col = st.id, nm = st.name, edit = useCanEdit();
  const mv = (d: -1 | 1) => { const S = store.get().plan.S, L = statuses(S), shown = L.filter(s => !S.board?.hidden?.includes(s.id)), to = shown[i + d]; if (to) moveCol(col, to.id) };
  return <RowMenu id={'kn-cm-' + col} data-colm={col} label={`${nm} column options`} tip="Column options">
    <Item data-act="settings" onSelect={() => dlg.set({ col })}><Ico n="settings" />Column settings…</Item>
    <Item data-act="collapse" onSelect={() => setCollapsed(col, true)}><Ico n="fold" />Collapse</Item>
    <Item data-act="hide" onSelect={() => setHidden(col, true)}><Ico n="eye-off" />Hide</Item>
    {edit ? <>
      <Sep />
      <Item data-act="left" disabled={i === 0} onSelect={() => mv(-1)}><Ico n="chev-left" />Move left</Item>
      <Item data-act="right" disabled={last} onSelect={() => mv(1)}><Ico n="chev-right" />Move right</Item>
      <Item data-act="add" onSelect={() => addCol(col)}><Ico n="plus" />Add column after</Item>
      <Item data-act="delete" className="danger" disabled={!!why} tip={why || undefined} onSelect={() => delCol(col)}><Ico n="trash" />Delete column</Item>
    </> : null}
  </RowMenu>;
}

/** The Board options menu in the bar: swimlanes, hidden columns to show again, adding a column, the statuses. */
export function BoardMenu({ S, by }: { S: Plan; by: BLanes }) {
  const edit = useCanEdit(), hid = statuses(S).filter(s => S.board?.hidden?.includes(s.id));
  return <Menu id="kn-opts" label="Board options" trigger={<IconButton icon="settings" id="kn-opts-btn" className="quiet" label="Board options" tip="Swimlanes and columns" />}>
    <p className="fh" role="presentation">Swimlanes</p>
    {LANES.map(o => <Check key={o.v} id={'kn-ln-' + o.v} checked={by === o.v} onSelect={() => setLanes(o.v)}>{o.l}</Check>)}
    {hid.length ? <><Sep /><p className="fh" role="presentation">Hidden columns</p>
      {hid.map(s => <Item key={s.id} data-show={s.id} onSelect={() => setHidden(s.id, false)}><Ico n="eye" />{`Show ${s.name}`}</Item>)}</> : null}
    {edit ? <><Sep />
      <Item id="kn-add" disabled={statuses(S).length >= MAX_ST} onSelect={() => addCol(null)}><Ico n="plus" />Add column…</Item>
      <Item data-act="statuses" onSelect={openStatuses}><Ico n="list-checks" />Edit statuses…</Item></> : null}
  </Menu>;
}

/** Mounted with the Board: the Column settings dialog while open. */
export function ColDialogHost({ S }: { S: Plan }) {
  const d = dlg.use();
  if (!d) return null;
  const L = statuses(S), st = 'col' in d ? L.find(s => s.id === d.col) : undefined;
  if ('col' in d && !st) return null;
  return <ColDialog key={'col' in d ? d.col : 'new'} S={S} st={st} after={'after' in d ? d.after : null} onClose={() => dlg.set(null)} />;
}

function ColDialog({ S, st, after, onClose }: { S: Plan; st: PStatus | undefined; after: BCol | null; onClose: () => void }) {
  const edit = useCanEdit(), was = { name: st?.name ?? '', cat: st?.cat ?? 'doing', color: st ? S.board?.color?.[st.id] ?? '' : '', wip: st ? String(S.board?.wip?.[st.id] ?? '') : '' };
  const [f, setF] = useState(was), [err, setErr] = useState(''), set = (p: Partial<typeof was>) => setF(x => ({ ...x, ...p }));
  const dirty = JSON.stringify(f) !== JSON.stringify(was);
  const submit = () => {
    const L = statuses(S), name = f.name.replace(/\s+/g, ' ').trim().slice(0, ST_NAME), wip = f.wip.trim() === '' ? 0 : Math.floor(Number(f.wip));
    if (!name) { setErr('Give the column a name.'); return }
    if (stDupName([...L.filter(s => s.id !== st?.id).map(s => s.name), name])) { setErr(`There is already a column named ${name}.`); return }
    const miss = st ? stMissingCat(L.map(s => s.id === st.id ? { cat: f.cat } : s)) : undefined;
    if (miss) { setErr(`Keep at least one ${miss[1]} column: every task needs somewhere to go.`); return }
    if (!Number.isFinite(wip) || wip < 0) { setErr('The WIP limit is a whole number, or blank for none.'); return }
    const id = st?.id ?? nid();
    if (!st || name !== st.name || f.cat !== st.cat) {
      const rows = st ? L.map(s => s.id === id ? { id, name, cat: f.cat } : s) : [...L];
      if (!st) rows.splice(after ? L.findIndex(s => s.id === after) + 1 : L.length, 0, { id, name, cat: f.cat });
      mutate(S => setStatuses(S, rows));
    }
    if (f.color !== was.color || f.wip !== was.wip) setCfg(b => ({ ...b, color: { ...b.color, [id]: f.color }, wip: { ...b.wip, [id]: wip } }));
    onClose();
  };
  // No colour of its own: the column shows its category's dot, so that swatch shows the same dot.
  const sw = (c: string, label: string) => <Tip key={c || 'none'} tip={label}><button type="button" className={'sw2' + (c ? '' : ' none') + (f.color === c ? ' on' : '')} data-col={c}
    style={c ? { background: palCss(c) } : undefined} aria-label={label} aria-pressed={f.color === c} onClick={() => set({ color: c })}>{c ? null : <span className={'dot ' + f.cat} />}</button></Tip>;
  return <DialogShell open onClose={onClose} className="kn-dlg" id="kn-dlg" labelledBy="kn-dlg-h" dismiss="form" dirty={dirty}>
    <h2 id="kn-dlg-h">{st ? 'Column settings' : 'Add column'}</h2>
    <form onSubmit={e => { e.preventDefault(); submit() }}>
      <EditOnly>
      <label className="field">Name<input id="kn-dlg-name" maxLength={ST_NAME} value={f.name} autoFocus placeholder="e.g. In review" onChange={e => set({ name: e.target.value })} /></label>
      <label className="field">Category<Select id="kn-dlg-cat" value={f.cat} onChange={v => set({ cat: v as StCat })} options={ST_CATS.map(([v, l]) => ({ v, l }))} /></label>
      <p className="hint">Each column is one of the plan&apos;s task statuses; its category decides what it means for dates, links and progress. Renaming it renames the status everywhere.</p>
      <div className="field"><span id="kn-dlg-cl">Colour</span>
        <div className="sws" role="group" aria-labelledby="kn-dlg-cl">{PAL.map(c => sw(c, 'Colour ' + c))}{sw('', 'Category colour')}</div></div>
      <label className="field">WIP limit<NumberField id="kn-dlg-wip" className="kn-wipf" value={f.wip} min={0} max={MAX_WIP} onInput={v => set({ wip: v })} onCommit={v => set({ wip: v })} /></label>
      <p className="hint">Its count turns orange past this many tasks. Blank or 0: no limit.</p>
      </EditOnly>
      {err ? <p className="ferr" id="kn-dlg-err" role="alert">{err}</p> : null}
      <div className="btns">
        <span className="grow"></span>
        <button type="button" className="btn" onClick={onClose}>{edit ? 'Cancel' : 'Close'}</button>
        {edit ? <button type="submit" className="btn pri" id="kn-dlg-save">{st ? 'Save' : 'Add column'}</button> : null}
      </div>
    </form>
  </DialogShell>;
}
