// The Backlog's quick filters (#744): a search box and one-click chips above the list. They set the filter every view
// shares (v.flt), so the toolbar's Filter count, the other views and a reload agree with them.
import { useMemo, type ReactNode } from 'react';
import { liveFlt, ownKey, planOwners } from '../model/compute';
import { parseQuery } from '../../../shared/search';
import type { Computed, Flt, Item, Plan } from '../model/types';
import { SF_Q } from '../model/query';
import { flip, putFlt } from '../state/flt';
import { useStore } from '../state/hooks';
import { clearFlt } from '../state/store';
import { useTyped } from '../state/typed';
import { Count } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Pop } from '../ui/menus';
import { FeaturePicks, LabelPicks, ReleasePicks } from './FilterPicks';

/** all: the tasks the Backlog would list with no filter, whose owners get a chip each. */
export function QuickFilters({ S, C, all }: { S: Plan; C: Computed; all: readonly Item[] }) {
  const flt = liveFlt(S, useStore(s => s.v.flt)), on = !!C.fs;
  // People the filter names stay, so they can be turned off.
  const owners = useMemo(() => planOwners({ order: all }, flt.owners), [all, flt.owners]);
  const picked = new Set((flt.owners ?? []).map(ownKey)), active = flt.hide.includes('done');
  return <div className="bk-qf" role="group" aria-label="Quick filters">
    <Search flt={flt} />
    {[...owners, ''].map(o => <Chip key={o || '-'} on={picked.has(ownKey(o))} data={{ 'data-qf-own': o }} onClick={v => putFlt({ ...flt, owners: flip(flt.owners, o, v, ownKey) })}>{o || 'Unassigned'}</Chip>)}
    <Chip on={active} data={{ 'data-qf': 'active' }} tip="Hides the tasks already done" onClick={v => putFlt({ ...flt, hide: v ? [...flt.hide, 'done'] : flt.hide.filter(x => x !== 'done') })}>Active work</Chip>
    {S.releases.length ? <PickMenu id="qf-rel" label="Release" n={flt.rels?.length}><ReleasePicks S={S} C={C} flt={flt} /></PickMenu> : null}
    {C.feats.length ? <PickMenu id="qf-feat" label="Feature" n={flt.feats?.length}><FeaturePicks C={C} flt={flt} /></PickMenu> : null}
    {flt.labels?.length || C.order.some(t => t.labels?.length) ? <PickMenu id="qf-lab" label="Label" n={flt.labels?.length}><LabelPicks C={C} flt={flt} /></PickMenu> : null}
    {on ? <button type="button" className="btn sm quiet" id="qf-clear" onClick={clearFlt}><Ico n="x" />Clear filters</button> : null}
  </div>;
}

function Search({ flt }: { flt: Flt }) {
  const { txt, type, now } = useTyped(flt.q ?? '', q => putFlt({ ...flt, q })), err = txt ? parseQuery(txt).err : '';
  // The query language of the Filter menu, so what it can't read is said here too.
  return <><input id="qf-q" aria-invalid={err ? true : undefined} aria-describedby={err ? 'qf-q-err' : undefined} type="search" value={txt} maxLength={SF_Q} autoComplete="off" spellCheck={false} aria-label="Search the backlog" placeholder="Search by ID or name"
    onChange={e => type(e.target.value)} onBlur={now} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); now() } }} />
    {err ? <span className="ferr" id="qf-q-err" role="alert">{err}</span> : null}</>;
}

function Chip({ on, data, tip, onClick, children }: { on: boolean; data: Partial<Record<`data-${string}`, string>>; tip?: string; onClick: (on: boolean) => void; children: ReactNode }) {
  return <button type="button" className="chip bk-qc" aria-pressed={on} data-tip={tip} {...data} onClick={() => onClick(!on)}>{children}</button>;
}

function PickMenu({ id, label, n = 0, children }: { id: string; label: string; n?: number; children: ReactNode }) {
  return <Pop id={id} className="menu fl" label={`Filter by ${label.toLowerCase()}`}
    trigger={<button type="button" className="chip bk-qc" id={id + '-btn'} aria-haspopup="true" aria-pressed={n > 0}>{label}{n ? <Count n={n} /> : null}<Ico n="chev-down" /></button>}>{children}</Pop>;
}
