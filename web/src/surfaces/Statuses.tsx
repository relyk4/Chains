// Custom statuses (#389): the dialog that renames, adds, orders and removes the plan's task statuses, each in a fixed
// category. Saved in one mutate(), so Undo, versions and History see it; a task whose status is removed takes the
// first status of its category.
import { useState } from 'react';
import { nid } from '../model/core';
import { DEF_ST, MAX_ST, setStatuses, ST_CATS, ST_NAME, statuses, type PStatus, type StCat } from '../model/statuses';
import type { Plan } from '../model/types';
import { cell } from '../state/cell';
import { mutate } from '../state/store';
import { IconButton } from '../ui/controls';
import { DragHandle, SortableList, useSortableItem } from '../ui/dnd';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';

const open = cell(false);
export const openStatuses = () => open.set(true);

interface Row extends PStatus { fresh?: boolean }

const label = (r: Row) => r.name.trim() || 'this status';

/** One status: drag it by its grip (or pick it up with Space) to reorder; the arrows move it one place without a drag. */
function StatusRow({ r, set, remove, used, move }: {
  r: Row; set: (p: Partial<Row>) => void; remove: () => void; used: number; move: { up?: () => void; down?: () => void };
}) {
  const { setNode, style, dragging, handle } = useSortableItem(r.id, `Reorder ${label(r)}`);
  return <li ref={setNode} style={style} className={'cf-row st-row' + (dragging ? ' drag-gap' : '')} data-str={r.id}>
    <DragHandle {...handle} />
    <label className="field">Name<input data-stn="" maxLength={ST_NAME} value={r.name} autoFocus={r.fresh} placeholder="e.g. In review" onChange={e => set({ name: e.target.value })} /></label>
    <label className="field">Category<Select data-stc="" value={r.cat} onChange={v => set({ cat: v as StCat })} options={ST_CATS.map(([v, l]) => ({ v, l }))} /></label>
    <span className="st-acts">
      <IconButton type="button" icon="arrow-up" className="sm" label={`Move ${label(r)} up`} disabled={!move.up} onClick={move.up} />
      <IconButton type="button" icon="arrow-down" className="sm" label={`Move ${label(r)} down`} disabled={!move.down} onClick={move.down} />
      <IconButton type="button" icon="trash" className="sm" label={`Remove ${label(r)}${used ? ` (${used} tasks)` : ''}`} onClick={remove} />
    </span>
  </li>;
}

function save(rows: readonly PStatus[]) {
  mutate(S => setStatuses(S, rows));
}

function StatusesDialog({ S, onClose }: { S: Plan; onClose: () => void }) {
  const was = statuses(S), [rows, setRows] = useState<Row[]>(() => was.map(s => ({ ...s }))), [err, setErr] = useState('');
  const dirty = JSON.stringify(rows.map(({ id, name, cat }) => ({ id, name, cat }))) !== JSON.stringify(was);
  const set = (i: number, p: Partial<Row>) => setRows(rs => rs.map((r, j) => j === i ? { ...r, ...p } : r));
  const mv = (id: string, to: number) => setRows(rs => { const o = rs.filter(r => r.id !== id); o.splice(to, 0, rs.find(r => r.id === id)!); return o });
  const used = (id: string) => S.items.filter(it => it.type === 'task' && (it.st ?? was.find(s => s.cat === it.status)?.id) === id).length;
  const submit = () => {
    const names = rows.map(r => r.name.replace(/\s+/g, ' ').trim());
    if (names.some(n => !n)) { setErr('Give every status a name.'); return }
    const dup = names.find((n, i) => names.findIndex(m => m.toLowerCase() === n.toLowerCase()) !== i);
    if (dup) { setErr(`Two statuses are named ${dup}.`); return }
    const miss = ST_CATS.find(([c]) => !rows.some(r => r.cat === c));
    if (miss) { setErr(`Keep at least one status in ${miss[1]}: every task needs somewhere to go.`); return }
    save(rows.map((r, i) => ({ id: r.id, name: names[i]!.slice(0, ST_NAME), cat: r.cat })));
    onClose();
  };
  return <DialogShell open onClose={onClose} className="cf-dlg" id="st-dlg" labelledBy="st-h" dismiss="form" dirty={dirty}
    onOpenAutoFocus={e => { e.preventDefault(); (e.currentTarget as HTMLElement).querySelector<HTMLInputElement>('[data-stn]')?.focus() }}>
    <h2 id="st-h">Statuses</h2>
    <form onSubmit={e => { e.preventDefault(); submit() }}>
      <p className="hint">The statuses a task can have in this plan, in Board column order; drag a status by its grip to reorder. Each belongs to a category, which decides what it means for dates, links and progress. Changing a status's category moves its tasks with it; a removed status's tasks take the first status of their category.</p>
      <SortableList ids={rows.map(r => r.id)} onMove={mv} name={id => rows.find(r => r.id === id)?.name.trim() || 'Status'}
        overlay={id => { const r = rows.find(x => x.id === id); return r ? <div className="drag-card"><Ico n="grip" />{`${label(r)} · ${ST_CATS.find(([c]) => c === r.cat)?.[1] ?? ''}`}</div> : null }}>
        <ul className="cf-rows">{rows.map((r, i) => <StatusRow key={r.id} r={r} used={used(r.id)} set={p => set(i, p)} remove={() => setRows(rs => rs.filter((_, j) => j !== i))}
          move={{ up: i ? () => mv(r.id, i - 1) : undefined, down: i < rows.length - 1 ? () => mv(r.id, i + 1) : undefined }} />)}</ul>
      </SortableList>
      <div className="btns">
        <button type="button" className="btn sm" id="st-add" disabled={rows.length >= MAX_ST} onClick={() => setRows(rs => [...rs, { id: nid(), name: '', cat: 'doing', fresh: true }])}><Ico n="plus" />Add status</button>
        <button type="button" className="btn sm quiet" id="st-reset" onClick={() => setRows(DEF_ST.map(s => ({ ...s })))}>Use the defaults</button>
      </div>
      {err ? <p className="ferr" id="st-err" role="alert">{err}</p> : null}
      <div className="btns">
        <span className="grow"></span>
        <button type="button" className="btn" id="st-cancel" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn pri" id="st-save">Save</button>
      </div>
    </form>
  </DialogShell>;
}

/** Mounted once (Main): the statuses dialog, opened from the Board or the Grid's Columns menu. */
export function StatusesHost({ S }: { S: Plan }) {
  return open.use() ? <StatusesDialog S={S} onClose={() => open.set(false)} /> : null;
}
