// The sprint report (#381), under the Capacity tab's burndown: the open plan's tasks and milestones in the picked
// sprint, done and not done at its end, and those added after it started or removed, from versions
// (model/sprintReport.ts). Complete sprint is the Backlog's dialog (CompleteDlg.tsx).
import { useEffect, useMemo, useState } from 'react';
import { localStart } from '../model/burndown';
import { planCalc } from '../model/compute';
import { sprintNow } from '../model/history';
import { sprintReport, underNow, type SprintRow } from '../model/sprintReport';
import type { Plan } from '../model/types';
import { round1 } from '../model/velocity';
import { dayNum, isoDay } from '../../../shared/dates';
import { hasEnded } from '../../../shared/sprintstate';
import { historySince, versionBefore } from '../state/burndown';
import { usePlan, useStore } from '../state/hooks';
import type { Sprint } from '../state/sprints';
import { toast } from '../state/store';
import { Empty, SectionHead, Skeleton } from '../ui/parts';
import { CompleteButton, type SprintCtx } from './SprintActs';

const sum = (rows: SprintRow[]) => round1(rows.reduce((n, r) => n + r.sp, 0));

/** The report of `sprint` (started by `today`); x: the team's sprints and who may change them, for Complete sprint. */
export function SprintReportView({ sprint, x, today }: { sprint: Sprint; x: SprintCtx; today: string }) {
  const plan = useStore(s => s.cur?.id), { S, C } = usePlan();
  // Its end: when someone closed it (#745), else the end of its last day.
  const ended = hasEnded(sprint, today), over = !ended ? null : sprint.closed_by && sprint.closed ? sprint.closed : localStart(isoDay(dayNum(sprint.end)! + 1)), at = `${plan ?? ''}:${sprint.id}:`, key = at + `${over ?? 'running'}:${sprint.name}`;
  const [got, setGot] = useState<{ key: string; B: Plan | null; E: Plan | null } | null>(null);
  useEffect(() => {
    if (!plan) return;
    let live = true;
    const from = localStart(sprint.start);
    // The log since the start says which sprints were renamed since (#746).
    Promise.all([versionBefore(plan, from), over !== null ? versionBefore(plan, over) : null, historySince(plan, from)])
      .then(([B, E, { rows }]) => { if (live) setGot({ key, B: B && underNow(B, sprintNow(rows, from)), E: E && over !== null ? underNow(E, sprintNow(rows, over)) : null }) })
      .catch((e: Error) => { if (live) toast.err('Couldn\'t load the versions for the sprint report: ' + e.message) });
    return () => { live = false };
  }, [plan, key, over, sprint.start, sprint.name]);
  const fresh = got?.key.startsWith(at) ? got : null;
  // The versions don't change, so neither do their computed plans: only the plan now recomputes as it's edited.
  const fB = fresh?.B ?? null, fE = fresh?.E ?? null;
  const calcs = useMemo(() => ({ B: fB && planCalc(fB), E: fE && planCalc(fE) }), [fB, fE]);
  const r = useMemo(() => (fresh ? sprintReport(sprint.name, fresh.B, fresh.E ?? S, calcs.B ?? undefined, calcs.E ?? C) : null), [fresh, calcs, sprint.name, S, C]);
  if (!plan) return null;
  return <section className="vel sprep" aria-labelledby="sprep-h">
    <SectionHead className="vel-hd" title="Sprint report" headingId="sprep-h">
      <CompleteButton s={sprint} x={x} id="sprep-complete" />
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
  </section>;
}

function Part({ id, title, rows, none }: { id: string; title: string; rows: SprintRow[]; none: string }) {
  return <>
    <h4 className="vel-h4" id={`sprep-${id}-h`}>{`${title} · ${rows.length}`}</h4>
    {rows.length ? <div className="cap-scroll"><table className="cap-t sprep-t cal-stack" id={'sprep-' + id} aria-labelledby={`sprep-${id}-h`}>
      <thead><tr><th scope="col" className="cap-who">Item</th><th scope="col" data-tip="Story points">SP</th><th scope="col">Note</th></tr></thead>
      <tbody>{rows.map(x => <tr key={x.id} data-id={x.id}><th scope="row" className="cap-who">{x.name}</th><td data-l="SP">{x.sp || '–'}</td><td data-l="Note">{x.note}</td></tr>)}</tbody>
    </table></div> : <Empty>{none}</Empty>}
  </>;
}
