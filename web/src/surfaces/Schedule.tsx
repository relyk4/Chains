// Suggest dates (#408), from the Gantt's header: a preview of target start and end dates for the open tasks
// (model/schedule.ts). Nothing changes until Apply, which is one mutate(), so one Undo step.
import { useMemo, useState } from 'react';
import { fdy, pl } from '../model/core';
import type { OwnerOutData } from '../model/ownerout';
import { applySchedule, suggestSchedule } from '../model/schedule';
import type { Item } from '../model/types';
import { dayNum } from '../../../shared/dates';
import { ownerOf } from '../../../shared/ownerout';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { holidayYears, overridesOf } from '../state/holidays';
import { mutate, toast } from '../state/store';
import { DialogShell } from '../ui/Dialog';
import { NumberField } from '../ui/fields';
import { Ico } from '../ui/Icon';

/** Each person's days out from `from` to `to`, as day numbers, for the task's owner. */
function outDays(d: OwnerOutData, from: number, to: number): (t: Item) => ReadonlySet<number> {
  const by = new Map<number, Set<number>>();
  for (const r of d.out) {
    const s = by.get(r.person_id) ?? new Set<number>();
    for (let x = Math.max(from, dayNum(r.start)!); x <= Math.min(to, dayNum(r.end)!); x++) s.add(x);
    by.set(r.person_id, s);
  }
  return t => by.get(ownerOf(t, d.people)?.id ?? -1) ?? new Set();
}

export function SuggestDates() {
  const [open, setOpen] = useState(false);
  if (!useCanEdit()) return null;
  return <>
    <button type="button" className="btn sm" id="sched-open" onClick={() => setOpen(true)}><Ico n="calendar" />Suggest<span className="tl-w">{' dates'}</span></button>
    {open ? <ScheduleDlg onClose={() => setOpen(false)} /> : null}
  </>;
}

function ScheduleDlg({ onClose }: { onClose: () => void }) {
  const { S, C } = usePlan(), d = useStore(s => s.ownerOut), years = holidayYears.use(), [rate, setRate] = useState('1');
  const spPerDay = Math.max(0.1, Number(rate) || 1), outs = S.ownerOut !== false && d?.on ? d : null;
  const holidayChanges = useMemo(() => overridesOf(years), [years]);
  // Days out are read up to two years ahead, past any finish a plan is likely to have.
  const r = useMemo(() => suggestSchedule(C, { today: C.T, spPerDay, holidayChanges, outFor: outs ? outDays(outs, C.T, C.T + 730) : undefined }), [C, spPerDay, holidayChanges, outs]);
  const apply = () => {
    mutate(P => applySchedule(P, r.changes));
    toast(`New dates on ${pl(r.changes.length, 'task')}. Undo puts them back.`);
    onClose();
  };
  const day = (s: string) => (s ? fdy(dayNum(s)!, C.T) : '–');
  const cell = ([a, b]: [string, string]) => (a === b ? <td>{day(b)}</td> : <td><s className="muted">{day(a)}</s>{' → '}<b>{day(b)}</b></td>);
  return <DialogShell open onClose={onClose} className="sched-dlg" id="sched-dlg" labelledBy="sched-h" dismiss="form" dirty={false}>
    <h2 id="sched-h">Suggest dates</h2>
    <p>Dates for the open tasks from their story points, their owners' time and their dependencies. Each owner does one task at a time, in priority order, skipping weekends and days out. Nothing changes until you apply.</p>
    <label className="field">Story points a person finishes in a working day<NumberField id="sched-rate" value={rate} min={0.1} max={20} step={0.5} onCommit={setRate} /></label>
    {outs ? null : <p className="hint" id="sched-noout"><Ico n="info" />{S.ownerOut === false
      ? 'Days out are left out: this plan doesn\'t check whether owners are out (Plan settings).'
      : 'Days out aren\'t known here (they need a sign-in with the Calendar on), so only weekends and holidays are skipped.'}</p>}
    <p className="hint" id="sched-sum" role="status">{r.changes.length
      ? `${pl(r.changes.length, 'task')} would get new dates. The last open task would finish ${r.finish === null ? '' : fdy(r.finish, C.T)}${r.was === null ? '' : `; the latest target end now is ${fdy(r.was, C.T)}`}.`
      : 'Every open task already has these dates.'}{r.guessed ? ` ${pl(r.guessed, 'task')} without story points or dates ${r.guessed === 1 ? 'is' : 'are'} given one day.` : ''}</p>
    {r.changes.length ? <div className="sched-tw"><table className="relp-t sched-t" id="sched-t"><thead><tr><th>Code</th><th>Task</th><th>Owner</th><th>Target start</th><th>Target end</th></tr></thead><tbody>
      {r.changes.map(c => { const t = C.map[c.id]!; return <tr key={c.id}><td className="gcd">{C.lbl[c.id]}</td><td>{t.name}</td><td>{t.owner}</td>{cell(c.startBy)}{cell(c.due)}</tr> })}
    </tbody></table></div> : null}
    <div className="btns"><span className="grow"></span>
      <button type="button" className="btn" id="sched-discard" onClick={onClose}>Discard</button>
      <button type="button" className="btn pri" id="sched-apply" disabled={!r.changes.length} onClick={apply}>{`Apply to ${pl(r.changes.length, 'task')}`}</button>
    </div>
  </DialogShell>;
}
