// PI objectives (#331): the team's objectives with their business value (BV), the live fist-of-five confidence vote and
// the objective's details, used by the PI objectives page (#357, ObjectivesPage.tsx); and the one-line summary under the
// PI on the Calendar's Team tab, which links there. Clicking an objective opens its details: the PM and admins edit it
// there (and enter the actual BV at the PI's end); everyone opens its linked plan items.
import { useEffect, useState } from 'react';
import { BV_MAX, BV_MIN } from '../../../shared/objectives';
import { compute } from '../model/compute';
import { norm, pl } from '../model/core';
import { db } from '../state/api';
import { useStore } from '../state/hooks';
import { go } from '../state/items';
import { addObjective, castVote, deleteObjective, editObjective, piSection, setVoteOpen, showObjectives, watchObjectives, type ItemLink, type Objective, type PiSection } from '../state/objectives';
import { openPlan, setView, store, toast } from '../state/store';
import { IconButton, Segmented } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Info } from '../ui/Info';
import { Arm } from './edparts';

const FIST = [1, 2, 3, 4, 5] as const;
const FIST_SAY = ['No confidence', 'Low', 'Some', 'High', 'Very high'];

/** Open a linked item in its plan, leaving the PI objectives page. */
function openItem(l: ItemLink) {
  if (store.get().cur?.id === l.plan) { setView({ calendar: false, pio: false }); go(l.item); return }
  void openPlan(l.plan).then(ok => { if (ok) go(l.item) });
}

/** "80%", or "–" before any actual BV is in. */
export const predPct = (s: PiSection) => (s.predictability.pct === null ? '–' : s.predictability.pct + '%');

/** Under the PI on the Team tab: one line of how its objectives stand, and the way to the page. */
export function PiSummary({ pi, team }: { pi: number; team: number }) {
  const sec = piSection.use();
  useEffect(() => watchObjectives(pi), [pi]);
  const s = sec?.pi_id === pi ? sec : null, v = s?.vote;
  const line = !s || !v ? 'Loading objectives…' : s.objectives.length
    ? `${pl(s.objectives.length, 'objective')} · Predictability ${predPct(s)} · ${v.count ? `Confidence ${v.average} from ${pl(v.count, 'vote')}` : 'No confidence votes yet'}`
    : 'No objectives for this PI yet';
  return <p className="pio-sum" id="pio-sum"><Ico n="flag" /><span id="pio-sum-t">{line}</span>
    <button className="btn sm" id="pio-go" onClick={() => showObjectives({ team, pi })}>Open PI objectives<Ico n="chev-right" /></button></p>;
}

export function ObjectiveList({ s, onOpen }: { s: PiSection; onOpen: (id: number) => void }) {
  return <div className="pio-scroll"><table className="pio-t" id="pio-list" aria-label="Objectives">
    <thead><tr><th scope="col">Objective</th><th scope="col">Type</th><th scope="col" className="num">Planned BV</th><th scope="col" className="num">Actual BV</th><th scope="col" className="num">Items</th></tr></thead>
    <tbody>{s.objectives.map(o => <tr key={o.id} data-obj={o.id}>
      <th scope="row"><button className="lnk pio-open" onClick={() => onOpen(o.id)}>{o.title}</button></th>
      <td><span className={'chip' + (o.stretch ? ' pio-st' : '')}>{o.stretch ? 'Stretch' : 'Committed'}</span></td>
      <td className="num">{o.planned_bv}</td>
      <td className="num" data-k="actual">{o.actual_bv ?? '–'}</td>
      <td className="num">{o.items.length}</td>
    </tr>)}</tbody>
  </table></div>;
}

/** The fist-of-five, in its own card: your vote (and, at 1 or 2, why), the average and the spread; the PM closes it
 * and reads the whys. */
export function VotePanel({ s }: { s: PiSection }) {
  const v = s.vote, [reason, setReason] = useState(v.mine?.reason ?? ''), [was, setWas] = useState(v.mine?.reason ?? null);
  if ((v.mine?.reason ?? null) !== was) { setWas(v.mine?.reason ?? null); setReason(v.mine?.reason ?? '') }
  const fail = (e: Error) => toast('Couldn\'t save your vote: ' + e.message);
  const max = Math.max(1, ...v.counts);
  return <section className="pio-card pio-vote" id="pio-vote" aria-labelledby="pio-vh">
    <div className="pio-head"><h3 id="pio-vh">Confidence vote</h3>
      <Info id="pio-vinfo" label="About the confidence vote"><p className="cal-info-t">At the end of PI planning, everyone on the team shows how confident they are (1 to 5) that the team will meet these PI objectives. A low average, or any 1s and 2s, means the plan needs another look before you commit.</p></Info>
      <span className={'chip' + (v.open ? ' pio-live' : '')} id="pio-vstate">{v.open ? 'Open' : 'Closed'}</span>
      <span className="grow"></span>
      {s.can_edit ? <button className="btn sm" id="pio-close" onClick={() => setVoteOpen(s.pi_id, !v.open).catch((e: Error) => toast('Couldn\'t change the vote: ' + e.message))}>{v.open ? 'Close vote' : 'Reopen vote'}</button> : null}
    </div>
    {s.can_vote && v.open ? <div className="seg pio-fist" id="pio-fist" role="group" aria-label="Your confidence, 1 to 5">
      {FIST.map(n => <button key={n} type="button" data-fist={n} aria-pressed={v.mine?.value === n} aria-label={`${n}, ${FIST_SAY[n - 1]}`}
        onClick={() => castVote(s.pi_id, v.mine?.value === n ? null : n, n <= 2 ? reason : undefined).catch(fail)}>{n}</button>)}
    </div> : null}
    {s.can_vote && v.open && v.mine && v.mine.value <= 2 ? <form className="pio-why" onSubmit={e => { e.preventDefault(); castVote(s.pi_id, v.mine!.value, reason).then(() => toast('Thanks, your PM will see why.'), fail) }}>
      <label className="field">What would raise your confidence?<input id="pio-reason" maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <button className="btn sm" id="pio-reason-ok" type="submit">Send</button>
    </form> : null}
    <p className="pio-avg" id="pio-avg">{v.count ? `Average ${v.average} · ${v.count} ${v.count === 1 ? 'vote' : 'votes'}` : 'No votes yet'}</p>
    <div className="pio-spread" aria-label="Votes per value">
      {FIST.map(n => <div key={n} className="pio-bar" data-n={n} aria-label={`${n}: ${v.counts[n - 1]}`}>
        <span className="pio-bn">{n}</span><span className="pio-bt"><i style={{ width: `${(v.counts[n - 1]! / max) * 100}%` }}></i></span><span className="pio-bc">{v.counts[n - 1]}</span>
      </div>)}
    </div>
    {s.can_edit && v.reasons.length ? <ul className="pio-reasons" id="pio-reasons" aria-label="Why some voted low">
      {v.reasons.map(r => <li key={r.person_id}><b>{`${r.name} · ${r.value}`}</b>{r.reason}</li>)}
    </ul> : null}
  </section>;
}

interface PlanItem { id: string; label: string }

/** The tasks, features and other items of a plan, numbered as the plan shows them. */
function planItems(data: unknown): PlanItem[] {
  const S = norm(data); if (!S) throw new Error('that plan could not be read');
  const C = compute(S);
  return C.order.map(it => ({ id: it.id, label: `${C.code[it.id] ? C.code[it.id] + ' ' : ''}${it.name || 'Untitled'}` }));
}

/** An objective's details: read by everyone, edited by the PM and admins. */
export function ObjectiveDialog({ pi, s, o, onClose }: { pi: number; s: PiSection; o: Objective | null; onClose: () => void }) {
  const edit = s.can_edit, plans = useStore(st => st.plans);
  const [title, setTitle] = useState(o?.title ?? ''), [stretch, setStretch] = useState(o?.stretch ?? false);
  const [planned, setPlanned] = useState(String(o?.planned_bv ?? '')), [actual, setActual] = useState(o?.actual_bv === null || !o ? '' : String(o.actual_bv));
  const [items, setItems] = useState<ItemLink[]>(o?.items ?? []), [pid, setPid] = useState(''), [got, setGot] = useState<PlanItem[] | null>(null);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const pick = (id: string) => {
    setPid(id); setGot(null);
    if (!id) return;
    db.get(id).then(p => { setGot(planItems(p.data)) }).catch((e: Error) => setErr('Couldn\'t open that plan: ' + e.message));
  };
  const link = (item: string) => {
    const it = got?.find(x => x.id === item), plan = plans.find(p => p.id === pid);
    if (it && !items.some(x => x.plan === pid && x.item === item)) setItems([...items, { plan: pid, item, plan_name: plan?.name ?? '', name: it.label, type: null }]);
  };
  const save = async () => {
    const p = Number(planned), a = actual.trim() === '' ? null : Number(actual);
    if (!title.trim()) { setErr('Give the objective a title.'); return }
    if (!Number.isInteger(p) || p < BV_MIN || p > BV_MAX) { setErr(`Planned BV is a whole number from ${BV_MIN} to ${BV_MAX}.`); return }
    if (a !== null && (!Number.isInteger(a) || a < 0 || a > BV_MAX)) { setErr(`Actual BV is a whole number from 0 to ${BV_MAX}, or empty.`); return }
    const f = { title: title.trim(), stretch, planned_bv: p, actual_bv: a, items: items.map(x => ({ plan: x.plan, item: x.item })) };
    setBusy(true); setErr('');
    try { if (o) await editObjective(o, f); else await addObjective(pi, f); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  const remove = async () => {
    setBusy(true);
    try { await deleteObjective(o!); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  };
  return <DialogShell open onClose={onClose} className="pio-dlg" id="pio-dlg" labelledBy="pio-dh" dismiss={edit ? 'form' : 'any'}>
    <h2 id="pio-dh">{o ? (edit ? 'Objective' : o.title) : 'New objective'}</h2>
    <form onSubmit={e => { e.preventDefault(); void save() }}>
      {edit ? <>
        <label className="field">Title<input id="pio-title" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} autoFocus /></label>
        <div className="ooo-dates">
          <div className="field pio-type"><span>Type</span><Segmented id="pio-type" attr="data-type" aria-label="Type" value={stretch ? 'stretch' : 'committed'} onPick={v => setStretch(v === 'stretch')}
            choices={[{ v: 'committed', label: 'Committed', tip: 'Counts toward predictability' }, { v: 'stretch', label: 'Stretch', tip: 'Adds to actual BV only' }]} /></div>
          <label className="field">{`Planned BV (${BV_MIN}–${BV_MAX})`}<NumberField id="pio-planned" min={BV_MIN} max={BV_MAX} value={planned} onInput={setPlanned} onCommit={setPlanned} /></label>
          <label className="field">Actual BV (at the PI's end)<NumberField id="pio-actual" min={0} max={BV_MAX} value={actual} onInput={setActual} onCommit={setActual} /></label>
        </div>
      </> : o ? <p className="pio-facts">{`${o.stretch ? 'Stretch' : 'Committed'} · planned BV ${o.planned_bv} · actual BV ${o.actual_bv ?? 'not yet'}`}</p> : null}
      <div className="pio-items" id="pio-items" role="group" aria-labelledby="pio-il"><p className="pi-sl" id="pio-il">Linked plan items</p>
        {items.length ? items.map(l => <div key={l.plan + ':' + l.item} className="pio-item" data-item={l.item}>
          {l.plan_name === null ? <span className="muted">{`${l.item} · Plan deleted`}</span>
            : l.name === null ? <span className="muted">{`${l.item} · no longer in ${l.plan_name}`}</span>
            : <><button type="button" className="lnk" onClick={() => { onClose(); openItem(l) }}>{l.name || 'Untitled'}</button><span className="muted">{l.plan_name}</span></>}
          {edit ? <IconButton type="button" icon="x" className="quiet" label={`Unlink ${l.name ?? l.item}`} onClick={() => setItems(items.filter(x => x !== l))} /> : null}
        </div>) : <p className="hint">None linked.</p>}
        {edit ? <div className="pio-link">
          <Select id="pio-plan" aria-label="Plan" value={pid} options={[{ v: '', l: 'Link from a plan…' }, ...plans.map(p => ({ v: p.id, l: p.name || 'Untitled plan' }))]} onChange={pick} />
          {got ? <Select id="pio-item" aria-label="Item" value="" options={[{ v: '', l: got.length ? 'Pick an item' : 'That plan has no items' }, ...got.map(x => ({ v: x.id, l: x.label }))]} onChange={v => { if (v) link(v) }} /> : null}
        </div> : null}
      </div>
      {err ? <p className="ferr" id="pio-err" role="alert">{err}</p> : null}
      <div className="btns">
        {edit && o ? <Arm type="button" className="btn danger" id="pio-del" disabled={busy} icon="trash" label="Delete" armed="Click again to delete" onFire={() => void remove()} /> : null}
        <span className="grow"></span>
        <button type="button" className="btn" id="pio-cancel" onClick={onClose}>{edit ? 'Cancel' : 'Close'}</button>
        {edit ? <button type="submit" className="btn pri" id="pio-save" disabled={busy}>{o ? 'Save' : 'Add objective'}</button> : null}
      </div>
    </form>
  </DialogShell>;
}
