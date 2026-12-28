// The sprint report (#381), under the Capacity tab's burndown: the open plan's tasks and milestones in the picked
// sprint, done and not done at its end, and those added after it started or removed, from versions
// (model/sprintReport.ts). Complete sprint moves the unfinished ones to a later sprint or out of any, as one Undo step.
import { useEffect, useMemo, useState } from 'react';
import { inSprint, localStart } from '../model/burndown';
import { planCalc } from '../model/compute';
import { pl } from '../model/core';
import { sprintNow } from '../model/history';
import { completeSprint, sprintReport, underNow, type SprintRow } from '../model/sprintReport';
import type { Plan } from '../model/types';
import { round1 } from '../model/velocity';
import { dayNum, isoDay } from '../../../shared/dates';
import { hasEnded } from '../../../shared/sprintstate';
import { historySince, versionBefore } from '../state/burndown';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { sprintTitle, type Sprint } from '../state/sprints';
import { mutate, toast } from '../state/store';
import { DialogShell } from '../ui/Dialog';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Empty, SectionHead, Skeleton } from '../ui/parts';

const sum = (rows: SprintRow[]) => round1(rows.reduce((n, r) => n + r.sp, 0));

/** The report of `sprint` (started by `today`); later: the team's sprints after it, for Complete sprint. */
export function SprintReportView({ sprint, later, today }: { sprint: Sprint; later: Sprint[]; today: string }) {
  const plan = useStore(s => s.cur?.id), { S, C } = usePlan(), edit = useCanEdit();
  // Its end: when someone closed it (#745), else the end of its last day.
  const ended = hasEnded(sprint, today), over = !ended ? null : sprint.closed_by && sprint.closed ? sprint.closed : localStart(isoDay(dayNum(sprint.end)! + 1)), at = `${plan ?? ''}:${sprint.id}:`, key = at + `${over ?? 'running'}:${sprint.name}`;
  const [got, setGot] = useState<{ key: string; B: Plan | null; E: Plan | null } | null>(null), [done, setDone] = useState(false);
  useEffect(() => {
    if (!plan) return;
    let live = true;
    const from = localStart(sprint.start);
    // The log since the start says which sprints were renamed since (#746).
    Promise.all([versionBefore(plan, from), over !== null ? versionBefore(plan, over) : null, historySince(plan, from)])
      .then(([B, E, { rows }]) => { if (live) setGot({ key, B: B && underNow(B, sprintNow(rows, from)), E: E && over !== null ? underNow(E, sprintNow(rows, over)) : null }) })
      .catch((e: Error) => { if (live) toast('Couldn\'t load the versions for the sprint report: ' + e.message) });
    return () => { live = false };
  }, [plan, key, over, sprint.start, sprint.name]);
  const fresh = got?.key.startsWith(at) ? got : null;
  // The versions don't change, so neither do their computed plans: only the plan now recomputes as it's edited.
  const fB = fresh?.B ?? null, fE = fresh?.E ?? null;
  const calcs = useMemo(() => ({ B: fB && planCalc(fB), E: fE && planCalc(fE) }), [fB, fE]);
  const r = useMemo(() => (fresh ? sprintReport(sprint.name, fresh.B, fresh.E ?? S, calcs.B ?? undefined, calcs.E ?? C) : null), [fresh, calcs, sprint.name, S, C]);
  // What Complete sprint moves is what's unfinished in the plan now, whatever the report's end version says.
  const open = S.items.filter(n => inSprint(n, sprint.name) && !C.done(n.id)).length;
  if (!plan) return null;
  return <section className="vel sprep" aria-labelledby="sprep-h">
    <SectionHead className="vel-hd" title="Sprint report" headingId="sprep-h">
      {edit && open ? <button className="btn sm" id="sprep-complete" onClick={() => setDone(true)}><Ico n="check" />Complete sprint…</button> : null}
    </SectionHead>
    {!r ? <Skeleton label="Loading the sprint report" />
      : !r.done.length && !r.notDone.length && !r.added.length && !r.removed.length ? <Empty id="sprep-none" icon="clock">{`No tasks in ${S.title} are in ${sprint.name}, so there is nothing to report.`}</Empty> : <>
      <p className="vel-sum" id="sprep-sum">{`${ended ? 'At its end' : 'So far'}: ${r.done.length} done (${sum(r.done)} SP), ${r.notDone.length} not done (${sum(r.notDone)} SP)`
        + (fresh?.B ? `; ${r.added.length} added after the start, ${r.removed.length} removed.` : '. No version is older than the sprint, so what was added or removed is unknown.')}</p>
      <Part id="done" title="Done" rows={r.done} none="Nothing done yet." />
      <Part id="notdone" title="Not done" rows={r.notDone} none="Everything is done." />
      {fresh?.B ? <><Part id="added" title="Added after the start" rows={r.added} none="Nothing was added." />
        <Part id="removed" title="Removed" rows={r.removed} none="Nothing was removed." /></> : null}
    </>}
    {done ? <CompleteDlg sprint={sprint} later={later} open={open} onClose={() => setDone(false)} /> : null}
  </section>;
}

function Part({ id, title, rows, none }: { id: string; title: string; rows: SprintRow[]; none: string }) {
  return <>
    <h4 className="vel-h4" id={`sprep-${id}-h`}>{`${title} · ${rows.length}`}</h4>
    {rows.length ? <div className="cap-scroll"><table className="cap-t sprep-t cal-stack" id={'sprep-' + id} aria-labelledby={`sprep-${id}-h`}>
      <thead><tr><th scope="col" className="cap-who">Item</th><th scope="col">SP</th><th scope="col">Note</th></tr></thead>
      <tbody>{rows.map(x => <tr key={x.id} data-id={x.id}><th scope="row" className="cap-who">{x.name}</th><td data-l="SP">{x.sp || '–'}</td><td data-l="Note">{x.note}</td></tr>)}</tbody>
    </table></div> : <Empty>{none}</Empty>}
  </>;
}

/** Complete sprint: where the unfinished items go. One mutate(), so one Undo puts them back. */
function CompleteDlg({ sprint, later, open, onClose }: { sprint: Sprint; later: Sprint[]; open: number; onClose: () => void }) {
  const [to, setTo] = useState(later[0]?.name ?? '');
  const go = () => {
    const n = mutate((S, C) => completeSprint(S, C, sprint.name, to || null));
    if (n === undefined) return;
    toast(`${pl(n, 'unfinished item')} moved ${to ? 'to ' + to : 'out of any sprint'}.`);
    onClose();
  };
  return <DialogShell open onClose={onClose} className="ooo-dlg" id="sprep-dlg" labelledBy="sprep-dlg-h" dismiss="form">
    <h2 id="sprep-dlg-h">{`Complete ${sprintTitle(sprint)}`}</h2>
    <p>{`${pl(open, 'task or milestone', 'tasks and milestones')} in this plan ${open === 1 ? "isn't" : "aren't"} done. Move ${open === 1 ? 'it' : 'them'} to:`}</p>
    <label className="field" id="sprep-to-l">Move to
      <Select id="sprep-to" aria-labelledby="sprep-to-l" value={to} onChange={setTo}
        options={[...later.map(s => ({ v: s.name, l: sprintTitle(s) })), { v: '', l: 'No sprint (unplanned)' }]} /></label>
    <p className="hint">Done items stay in the sprint. Undo puts everything back.</p>
    <div className="btns">
      <span className="grow"></span>
      <button type="button" className="btn" id="sprep-cancel" onClick={onClose}>Cancel</button>
      <button type="button" className="btn pri" id="sprep-go" onClick={go}><Ico n="check" />{`Move ${open}`}</button>
    </div>
  </DialogShell>;
}
