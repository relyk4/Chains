// Jira field mappings (#360) in the Jira card: each maps a Jira field, by id or name, to a plan custom field of that name,
// which a pull fills and makes when a plan lacks it. The card's Save reads the rows ([data-ifm]) with its other fields.
import { useState } from 'react';
import { nid } from '../model/core';
import { CF_TYPES } from '../model/fields';
import type { CFieldType } from '../model/types';
import { CheckRow, IconButton } from '../ui/controls';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Info } from '../ui/Info';

export interface FieldMapRow { jira: string; name: string; type: CFieldType; write: boolean }
type Row = FieldMapRow & { k: string };
const AC = 'Acceptance criteria';

/** What the card's Save sends as field_map: the rows as shown. */
export const readFieldMap = (card: HTMLElement): FieldMapRow[] => [...card.querySelectorAll<HTMLElement>('[data-ifm]')].map(r => ({
  jira: r.querySelector<HTMLInputElement>('[data-ifm-j]')!.value.trim(), name: r.querySelector<HTMLInputElement>('[data-ifm-n]')!.value.trim(),
  type: r.querySelector<HTMLButtonElement>('[data-ifm-t]')!.value as CFieldType, write: r.querySelector('[data-ifm-w]')!.getAttribute('aria-checked') === 'true',
}));

export function FieldMap({ map, locked, dirty }: { map: readonly FieldMapRow[]; locked: boolean; dirty: () => void }) {
  const [rows, setRows] = useState<Row[]>(() => map.map(m => ({ ...m, k: nid() })));
  const add = (r: FieldMapRow) => { dirty(); setRows(rs => [...rs, { ...r, k: nid() }]) };
  const set = (k: string, p: Partial<Row>) => { dirty(); setRows(rs => rs.map(r => r.k === k ? { ...r, ...p } : r)) };
  const hasAc = rows.some(r => r.name.trim().toLowerCase() === AC.toLowerCase());
  return <>
    <h5 className="ifm-h">Custom fields<Info id="ifm-info" label="About custom field mappings"><p className="infot">Name the Jira field by its id (customfield_10042) or as Jira shows it. A sync makes a plan field of that name where a plan lacks one and remembers it, so renaming it in the plan keeps it linked. Jira never overwrites text written in the plan, and a choice field&apos;s choices only grow. With <i>Write back</i>, Send changes also updates the field in Jira.</p></Info></h5>
    <p className="hint">Each Jira field fills a custom field on the items of every synced plan.</p>
    {rows.length ? <ul className="stack ifm-rows">{rows.map(r => <li key={r.k} className="ifm-row" data-ifm="">
      <label className="field">Jira field<input data-ifm-j="" value={r.jira} placeholder="customfield_10042" autoComplete="off" disabled={locked} onChange={e => set(r.k, { jira: e.target.value })} /></label>
      <label className="field">Plan field<input data-ifm-n="" value={r.name} maxLength={80} placeholder={AC} autoComplete="off" disabled={locked} onChange={e => set(r.k, { name: e.target.value })} /></label>
      <label className="field">Type<Select data-ifm-t="" value={r.type} disabled={locked} onChange={v => set(r.k, { type: v as CFieldType })} options={CF_TYPES.map(([v, l]) => ({ v, l }))} /></label>
      <CheckRow cls="ckf ifm-w" data-ifm-w="" checked={r.write} disabled={locked} onChange={v => set(r.k, { write: v })} inner={<span>Write back</span>} />
      <IconButton icon="trash" className="sm" label={`Remove the mapping for ${r.name.trim() || r.jira.trim() || 'this field'}`} disabled={locked} onClick={() => { dirty(); setRows(rs => rs.filter(x => x.k !== r.k)) }} />
    </li>)}</ul> : null}
    <div className="ifm-add">
      <button type="button" className="btn sm" data-ifm-add="" disabled={locked} onClick={() => add({ jira: '', name: '', type: 'text', write: false })}><Ico n="plus" />Add a field</button>
      <button type="button" className="btn sm" data-ifm-ac="" disabled={locked || hasAc} onClick={() => add({ jira: AC, name: AC, type: 'text', write: false })}><Ico n="plus" />{AC}</button>
    </div>
  </>;
}
