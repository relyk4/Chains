// Scenarios (#409): the dialog that lists the open plan's what-if drafts and forks a new one (More > Scenarios…), and
// the bar shown while a scenario is open: whose draft it is, compare with the live plan, apply, discard, go back.
import { useEffect, useState, type FormEvent } from 'react';
import { pl } from '../model/core';
import type { PlanMeta } from '../state/api';
import { compared } from '../state/baseline';
import { useCanEdit, useStore } from '../state/hooks';
import { applyScenario, compareLive, discardScenario, forkScenario, listScenarios } from '../state/scenarios';
import { dtFmt, openPlan, toast } from '../state/store';
import { DialogShell } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Empty, Skeleton } from '../ui/parts';
import { BaselineBar } from './Baseline';

export function ScenariosDialog({ onClose }: { onClose: () => void }) {
  const id = useStore(s => s.cur?.id), edit = useCanEdit();
  const [list, setList] = useState<{ id: string; rows: PlanMeta[] } | null>(null), [name, setName] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  useEffect(() => {
    if (!id) return;
    let live = true;
    listScenarios(id).then(rows => { if (live) setList({ id, rows }) }).catch((e: Error) => { if (live) setErr(e.message) });
    return () => { live = false };
  }, [id]);
  const rows = list && list.id === id ? list.rows : null;
  const fork = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    forkScenario(name.trim()).then(onClose, (x: Error) => { setErr(x.message); setBusy(false) });
  };
  const open = (sid: string) => { void openPlan(sid).then(ok => { if (ok) onClose() }) };
  return <DialogShell open onClose={onClose} className="sc-dlg" id="sc-dlg" labelledBy="sc-h" dismiss="form" dirty={!!name.trim()}>
    <h2 id="sc-h">Scenarios</h2>
    <p>A scenario is a draft copy of this plan for trying a what-if: move dates, change owners, add work. The live plan doesn't change until you apply it.</p>
    {rows === null ? (err ? null : <Skeleton label="Loading scenarios" />) : rows.length
      ? <ul className="sc-list" id="sc-list">{rows.map(s => <li key={s.id}><button type="button" className="lnk" data-sc={s.id} onClick={() => open(s.id)}>{s.name}</button><span className="muted">{` · edited ${dtFmt(s.updated)}${s.updated_by ? ' by ' + s.updated_by : ''}`}</span></li>)}</ul>
      : <Empty id="sc-none" icon="copy">No scenarios yet.</Empty>}
    {edit ? <form onSubmit={fork}>
      <label className="field">New scenario<input id="sc-name" value={name} maxLength={200} autoComplete="off" placeholder="For example: Hire two more" onChange={e => setName(e.target.value)} /></label>
      {err ? <p className="ferr" role="alert">{err}</p> : null}
      <div className="btns"><span className="grow"></span><button type="button" className="btn" onClick={onClose}>Close</button>
        <button type="submit" className="btn pri" id="sc-fork" disabled={busy || !name.trim()}><Ico n="copy" />Create and open</button></div>
    </form> : <div className="btns"><span className="grow"></span><button type="button" className="btn pri" onClick={onClose}>Close</button></div>}
  </DialogShell>;
}

/** Shown while the open plan is a scenario. */
export function ScenarioBar() {
  const sc = useStore(s => s.cur?.scenario), name = useStore(s => s.cur?.name), plans = useStore(s => s.plans), edit = useCanEdit();
  const c = compared.use(), on = !!sc && c?.meta.plan === sc.of;
  const [ask, setAsk] = useState<'apply' | 'discard' | null>(null), [busy, setBusy] = useState(false);
  if (!sc) return null;
  const live = plans.find(p => p.id === sc.of)?.name ?? 'the live plan';
  const run = (fn: () => Promise<void>) => { setBusy(true); fn().then(() => { setBusy(false); setAsk(null) }, (e: Error) => { setBusy(false); toast(e.message) }) };
  return <div className="sc-bar" id="sc-bar" role="region" aria-label="Scenario">
    <Ico n="copy" />
    <p><b>{`Scenario: ${name ?? ''}`}</b><span className="muted">{` · a draft of ${live}. Edits here don't change it until you apply.`}</span></p>
    <span className="grow"></span>
    {on ? null : <button type="button" className="btn sm pri" id="sc-compare" onClick={() => void compareLive()}>Compare with live plan</button>}
    <button type="button" className="btn sm" id="sc-back" onClick={() => void openPlan(sc.of)}><Ico n="chev-left" />Back to live plan</button>
    {edit ? <>
      <button type="button" className="btn sm" id="sc-discard" onClick={() => setAsk('discard')}>Discard</button>
      {on ? <button type="button" className="btn sm pri" id="sc-apply" onClick={() => setAsk('apply')}>Apply to live plan</button> : null}
    </> : null}
    <BaselineBar hidden={false} nested />
    {ask ? <DialogShell open onClose={() => setAsk(null)} className="sc-dlg" id="sc-confirm" labelledBy="sc-ch" dismiss="form" dirty={false}>
      <h2 id="sc-ch">{ask === 'apply' ? `Apply to ${live}?` : 'Discard this scenario?'}</h2>
      <p>{ask === 'apply'
        ? `${live} takes this scenario's items, links and releases${on && c ? ` (${pl(c.items.length, 'item')} differ)` : ''}, saved as one version you can restore from its History. Then the scenario is deleted.`
        : 'The scenario and its edits are deleted. The live plan stays as it is.'}</p>
      <div className="btns"><span className="grow"></span><button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button>
        <button type="button" className={'btn ' + (ask === 'apply' ? 'pri' : 'danger')} id="sc-confirm-ok" disabled={busy} onClick={() => run(ask === 'apply' ? applyScenario : discardScenario)}>{ask === 'apply' ? 'Apply' : 'Discard'}</button></div>
    </DialogShell> : null}
  </div>;
}
