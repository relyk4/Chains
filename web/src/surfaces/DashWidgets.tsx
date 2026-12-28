// The dashboard's widget bodies (#410, #486): each chart computed by the page from the plan or the team's sprints, as
// where it comes from (Capacity, Metrics, the plan summary), with one loading, empty and error look for all of them.
import { activeSprint, stateOf } from '../../../shared/sprintstate';
import { useMemo } from 'react';
import { today as todayOf } from '../../../shared/dates';
import { lateCount, planCalc, taskCounts } from '../model/compute';
import { norm, pl } from '../model/core';
import type { Item, Plan } from '../model/types';
import { api } from '../state/api';
import type { Kind, Widget } from '../state/dashboard';
import type { Sprints } from '../state/sprints';
import { moduleOn, people } from '../state/team';
import { useLoad } from '../state/useLoad';
import { Ico } from '../ui/Icon';
import { Empty, ErrorRetry, LoadState, Skeleton } from '../ui/parts';
import { BurnView, useBurn } from './Burndown';
import { PinnedFlow } from './Metrics';
import { Velocity } from './Velocity';

/** What each widget is, for its header, the Add gallery and the screen reader. */
export const KIND: Record<Kind, { name: string; icon: string; about: string }> = {
  progress: { name: 'Progress', icon: 'list-checks', about: 'A plan\'s tasks by status, with what is done, blocked and late.' },
  burndown: { name: 'Sprint burndown', icon: 'chart', about: 'Work left in the team\'s current sprint for one plan, day by day.' },
  flow: { name: 'Cumulative flow', icon: 'gantt', about: 'How a plan\'s tasks moved through each status over the last weeks.' },
  velocity: { name: 'Velocity', icon: 'bar-chart', about: 'Story points the team planned and finished, sprint by sprint.' },
};
/** Kinds that read the team's sprints, so need the Calendar module. */
export const SPRINTY: readonly Kind[] = ['velocity', 'burndown'];

export const titleOf = (w: Widget) => w.title ?? KIND[w.kind].name;

/** A team's sprints, for velocity and for which sprint a burndown shows. */
const useSprints = (team: number) => useLoad(String(team), () => api<Sprints>('GET', '/api/sprints?team=' + team));

/** The body of one widget. `fix` opens its settings, offered when its plan has gone (undefined: nothing can be changed yet). */
export function WidgetBody({ w, team, planName, fix }: { w: Widget; team: number; planName: string | null; fix: (() => void) | undefined }) {
  const calOn = moduleOn(people.use(), 'calendar');
  if (SPRINTY.includes(w.kind) && !calOn) return <Empty icon="calendar">{`${KIND[w.kind].name} needs sprints, and the Calendar is turned off. An admin can turn it on in Settings.`}</Empty>;
  if (w.kind === 'velocity') return <TeamVelocity team={team} />;
  if (planName === null) return <Empty role="alert" className="err" icon="alert" title="Plan not available" level={4} action={fix ? <button type="button" className="btn sm" onClick={fix}><Ico n="pencil" />Pick a plan</button> : undefined}>
    The plan for this widget was deleted, or you can't open it.</Empty>;
  return <PlanChart w={w} team={team} name={planName} />;
}

function TeamVelocity({ team }: { team: number }) {
  const s = useSprints(team);
  return s.data ? <Velocity list={s.data} today={todayOf()} /> : <LoadState of={s} what="the team's sprints" size="fill" />;
}

function PlanChart({ w, team, name }: { w: Widget; team: number; name: string }) {
  const pid = w.plan!, g = useLoad(pid, () => api<{ rev: number; data: unknown }>('GET', '/api/plans/' + encodeURIComponent(pid)).then(r => ({ rev: r.rev, S: norm(r.data) }))), S = g.data?.S;
  if (g.data && !S) return <ErrorRetry onRetry={g.retry}>{`Couldn't load ${name}.`}</ErrorRetry>;
  if (!g.data || !S) return <LoadState of={g} what={name} size="fill" />;
  if (w.kind === 'flow') return <PinnedFlow of={{ id: pid, rev: g.data.rev }} items={S.items} weeks={w.weeks ?? 4} />;
  if (w.kind === 'burndown') return <Burn id={pid} name={name} rev={g.data.rev} items={S.items} team={team} unit={w.unit ?? 'sp'} />;
  return <Progress S={S} />;
}

/** The team's active sprint (else its last started one), burned down in this plan. */
function Burn({ id, name, rev, items, team, unit }: { id: string; name: string; rev: number; items: Item[]; team: number; unit: 'sp' | 'count' }) {
  const sp = useSprints(team), l = sp.data, day = todayOf();
  const s = l ? activeSprint(l.sprints, day) ?? l.sprints.filter(x => stateOf(x, day) !== 'planned').at(-1) ?? null : null;
  const ref = useMemo(() => ({ id, rev, items }), [id, rev, items]);
  const b = useBurn(s, day, unit, ref);
  if (sp.err) return <LoadState of={sp} what="the team's sprints" />;
  if (l && !s) return <Empty icon="calendar">The team has no sprint that has started yet. Plan one in the Calendar.</Empty>;
  return b ? <BurnView b={b} mode="down" plan={name} /> : b === null ? <Empty icon="calendar">The burndown starts on the sprint's first day.</Empty> : <Skeleton size="fill" label="Loading the sprint" />;
}

/** The plan's tasks by status, as the plan summary's bar, with what's done, blocked and late. */
function Progress({ S }: { S: Plan }) {
  const C = useMemo(() => planCalc(S), [S]), c = taskCounts(C);
  const n = C.order.length, nd = c.done, late = lateCount(C);
  if (!n) return <Empty icon="list-checks">This plan has no tasks yet.</Empty>;
  const segs = (['done', 'doing', 'ready', 'waiting', 'blocked'] as const).filter(k => c[k]);
  return <div className="dash-prog">
    <div className="pb dash-pb" role="img" aria-label={segs.map(k => `${c[k]} ${k === 'doing' ? 'in progress' : k}`).join(', ')}>{segs.map(k => <span key={k} className={'pbs ' + k} style={{ flexGrow: c[k] }} />)}</div>
    <p className="vel-sum">{`${nd} of ${pl(n, 'task')} done · ${Math.min(nd < n ? 99 : 100, Math.round(nd / n * 100))}%`}{c.blocked ? ` · ${c.blocked} blocked` : ''}{late ? ` · ${late} late` : ''}</p>
  </div>;
}
