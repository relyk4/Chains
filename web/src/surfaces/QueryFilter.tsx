// The query part of every view's Filter (#387): a query in the shared language (shared/search.ts) and saved filters,
// private to this browser or shared with everyone who opens the plan.
import { useEffect, useRef, useState } from 'react';
import { parseQuery } from '../../../shared/search';
import { SF_NAME, SF_Q } from '../model/query';
import type { SFilter } from '../model/types';
import { useCanEdit, useStore } from '../state/hooks';
import { dropFilter, saveFilter, useMyFilters } from '../state/savedFilters';
import { CheckRow, IconButton } from '../ui/controls';
import { Ico } from '../ui/Icon';

/** value: the query in force; onChange sets it ('' clears it). */
export function QueryFilter({ id, value, onChange }: { id: string; value: string; onChange: (q: string) => void }) {
  const shared = useStore(s => s.plan.S.filters), mine = useMyFilters(), edit = useCanEdit();
  const [name, setName] = useState(''), [share, setShare] = useState(false);
  // What's typed applies after a pause, on Enter or on leaving the box, so each key doesn't refilter every view; a
  // query set from outside (a saved filter, Clear) replaces it.
  const [txt, setTxt] = useState(value), [was, setWas] = useState(value), tm = useRef<ReturnType<typeof setTimeout>>(undefined);
  if (value !== was) { setWas(value); setTxt(value) }
  useEffect(() => () => clearTimeout(tm.current), []);
  const apply = (v: string) => { clearTimeout(tm.current); if (v !== value) onChange(v) };
  const err = txt ? parseQuery(txt).err : '';
  const row = (f: SFilter, sh: boolean) => <li key={f.id} className="sfl-row">
    <button className={'lnk bare sfl-pick' + (f.q === value ? ' on' : '')} data-sf={f.id} aria-pressed={f.q === value} data-tip={f.q} onClick={() => onChange(f.q === value ? '' : f.q)}>
      <Ico n={f.q === value ? 'check' : 'filter'} />{f.name}{sh ? <span className="muted">Shared</span> : null}</button>
    {!sh || edit ? <IconButton icon="x" className="sm quiet" label={`Delete saved filter ${f.name}`} onClick={() => dropFilter(f.id, sh)} /> : null}
  </li>;
  return <div className="sfl">
    <label className="field">Query<input id={id} type="search" value={txt} maxLength={SF_Q} autoComplete="off" spellCheck={false} aria-invalid={err ? true : undefined} aria-describedby={id + '-h'}
      placeholder="label:backend AND (owner:jo OR due<2027-01-15)" onChange={e => { const v = e.target.value; setTxt(v); clearTimeout(tm.current); tm.current = setTimeout(() => onChange(v), 250) }}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); apply(txt) } }} onBlur={() => apply(txt)} /></label>
    <p className="fn" id={id + '-h'}>{err || 'Words, filters (type:, status:, owner:, label:, sprint:, pi:, release:), due, start, done and sp with < > =, late, at-risk; join with AND, OR, NOT and ( ).'}</p>
    {shared?.length || mine.length ? <ul className="sfl-saved" aria-label="Saved filters">{(shared ?? []).map(f => row(f, true))}{mine.map(f => row(f, false))}</ul> : null}
    {value.trim() ? <form className="sfl-save" onSubmit={e => { e.preventDefault(); saveFilter(name, value, share && edit); setName('') }}>
      <input aria-label="Name for this filter" value={name} maxLength={SF_NAME} placeholder="Save as…" onChange={e => setName(e.target.value)} />
      {edit ? <CheckRow cls="fo" checked={share} onChange={setShare} inner={<span className="fl1">Share</span>} /> : null}
      <button className="btn sm" disabled={!name.trim()}>Save</button>
    </form> : null}
  </div>;
}
