// Custom fields (#360): an item's values in the editor's Custom fields section, and the dialog that adds, renames,
// retypes and removes the plan's fields. Values change through mutate() (soft() while typing), the fields list in one
// mutate() on Save, so Undo, versions and History see both.
import { normScore } from '../model/score';
import { useState } from 'react';
import { CF_NAME, CF_TYPES, cfOpts, cfParse, cfText, MAX_FIELDS, setCustom } from '../model/fields';
import { nid } from '../model/core';
import type { CField, CFieldType, Item, Plan } from '../model/types';
import { cell } from '../state/cell';
import { beginEdit, mutate, soft, toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { DateIn } from './edparts';

const fieldsOpen = cell(false);
export const openFields = () => fieldsOpen.set(true);

function Value({ f, it }: { f: CField; it: Item }) {
  const id = 'f-cf-' + f.id, v = cfText(it, f);
  const put = (S: Plan, x: string) => { const p = cfParse(f, x), t = S.items.find(i => i.id === it.id); if (p !== null && t) setCustom(t, f.id, p) };
  if (f.type === 'date') return <DateIn label={f.name} id={id} data-cf={f.id} value={v} set={put} />;
  if (f.type === 'select') {
    return <label className="field">{f.name}<Select id={id} data-cf={f.id} value={v} onChange={x => mutate(S => put(S, x))}
      options={[{ v: '', l: 'None' }, ...(f.options ?? []).map(o => ({ v: o, l: o }))]} /></label>;
  }
  if (f.type === 'number') {
    return <label className="field">{f.name}<NumberField id={id} data-cf={f.id} value={v} placeholder="Not set" onCommit={x => {
      if (cfParse(f, x) === null) { toast(`${f.name} takes a number.`); return }
      if (x.trim() !== v) mutate(S => put(S, x));
    }} /></label>;
  }
  return <label className="field">{f.name}<textarea id={id} data-cf={f.id} rows={3} value={v} onFocus={beginEdit} onChange={e => { const x = e.target.value; soft(S => put(S, x)) }} /></label>;
}

/** The editor's Custom fields section: one control per plan field, and the button that edits the fields. */
export function ItemFields({ S, it }: { S: Plan; it: Item }) {
  const fs = S.fields ?? [];
  return <>
    {fs.length ? fs.map(f => <Value key={f.id} f={f} it={it} />) : <p className="hint">No custom fields yet. Add fields such as Acceptance criteria or Risk level to every item of this plan.</p>}
    <div className="btns"><button className="btn sm" id="cf-edit" onClick={openFields}><Ico n="list-checks" />{fs.length ? 'Edit fields…' : 'Add fields…'}</button></div>
  </>;
}
/** What the editor's section summary says: how many fields this item has a value in. */
export const fieldsSay = (S: Plan, it: Item) => { const n = S.fields?.filter(f => it.custom?.[f.id] !== undefined).length ?? 0; return n ? `${n} of ${S.fields!.length} set` : '' };

interface Row { id: string; name: string; type: CFieldType; opts: string; fresh?: boolean }
const toRows = (fs: readonly CField[]): Row[] => fs.map(f => ({ id: f.id, name: f.name, type: f.type, opts: (f.options ?? []).join(', ') }));

/** Saves the edited list: values follow their field's new type (those that no longer fit are cleared), and removed
 * fields' values go. A new list, never an edit of the old one (gridCols.defaultView() keys on it). */
function saveFields(next: CField[]) {
  mutate(S => {
    const by = new Map(next.map(f => [f.id, f]));
    for (const it of S.items) {
      if (!it.custom) continue;
      for (const [id, v] of Object.entries(it.custom)) { const f = by.get(id), x = f ? cfParse(f, v) : ''; setCustom(it, id, x === null ? '' : x) }
    }
    if (next.length) S.fields = next; else delete S.fields;
    // A score source or weight whose field went or stopped being a number goes with it (#388).
    if (S.score) { const sc = normScore(S.score, next, String); if (sc) S.score = sc; else delete S.score }
  });
}

function FieldsDialog({ S, onClose }: { S: Plan; onClose: () => void }) {
  const [rows, setRows] = useState(() => toRows(S.fields ?? [])), [err, setErr] = useState('');
  const dirty = JSON.stringify(rows) !== JSON.stringify(toRows(S.fields ?? []));
  const set = (i: number, p: Partial<Row>) => setRows(rs => rs.map((r, j) => j === i ? { ...r, ...p } : r));
  const save = () => {
    const names = rows.map(r => r.name.replace(/\s+/g, ' ').trim());
    if (names.some(n => !n)) { setErr('Give every field a name.'); return }
    const dup = names.find((n, i) => names.findIndex(m => m.toLowerCase() === n.toLowerCase()) !== i);
    if (dup) { setErr(`Two fields are named ${dup}.`); return }
    const next: CField[] = rows.map((r, i) => ({ id: r.id, name: names[i]!.slice(0, CF_NAME), type: r.type, ...(r.type === 'select' ? { options: cfOpts(r.opts.split(',')) } : {}) }));
    saveFields(next); onClose();
  };
  return <DialogShell open onClose={onClose} className="cf-dlg" id="cf-dlg" labelledBy="cf-h" dismiss="form" dirty={dirty}>
    <h2 id="cf-h">Custom fields</h2>
    <form onSubmit={e => { e.preventDefault(); save() }}>
      <p className="hint">Every item in this plan can have these fields. They show in the editor and as Grid columns, and travel with exports. Values that don't fit a changed type are cleared.</p>
      {rows.length ? <ul className="cf-rows">{rows.map((r, i) => <li key={r.id} className="cf-row" data-cfr={r.id}>
        <label className="field">Name<input data-cfn="" maxLength={CF_NAME} value={r.name} placeholder="e.g. Acceptance criteria" autoFocus={r.fresh} onChange={e => set(i, { name: e.target.value })} /></label>
        <label className="field">Type<Select data-cft="" value={r.type} onChange={v => set(i, { type: v as CFieldType })} options={CF_TYPES.map(([v, l]) => ({ v, l }))} /></label>
        <IconButton icon="trash" className="cf-del" label={`Remove ${r.name.trim() || 'this field'}`} onClick={() => setRows(rs => rs.filter((_, j) => j !== i))} />
        {r.type === 'select' ? <label className="field cf-opts">Choices, separated by commas<input data-cfo="" value={r.opts} placeholder="Low, Medium, High" onChange={e => set(i, { opts: e.target.value })} /></label> : null}
      </li>)}</ul> : <p className="hint" id="cf-none">No fields yet.</p>}
      <div><button type="button" className="btn sm" id="cf-add" disabled={rows.length >= MAX_FIELDS} onClick={() => setRows(rs => [...rs, { id: nid(), name: '', type: 'text', opts: '', fresh: true }])}><Ico n="plus" />Add field</button></div>
      {err ? <p className="ferr" id="cf-err" role="alert">{err}</p> : null}
      <div className="btns">
        <span className="grow"></span>
        <button type="button" className="btn" id="cf-cancel" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn pri" id="cf-save">Save</button>
      </div>
    </form>
  </DialogShell>;
}

/** Mounted once (Main): the fields dialog, opened from the editor or the Grid's Columns menu. */
export function FieldsHost({ S }: { S: Plan }) {
  return fieldsOpen.use() ? <FieldsDialog S={S} onClose={() => fieldsOpen.set(false)} /> : null;
}
