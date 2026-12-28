// The dashboard's widget bodies (#410, #486): each chart computed by the page from the plan or the team's sprints, as
// where it comes from (Capacity, Metrics, the plan summary), with one loading, empty and error look for all of them.
import { activeSprint, stateOf } from '../../../shared/sprintstate';
import { useEffect, useMemo, useState } from 'react';
import { today as todayOf } from '../../../shared/dates';
import { lateCount, planCalc, taskCounts } from '../model/compute';
import { norm, pl } from '../model/core';
import type { Item, Plan } from '../model/types';
import { api } from '../state/api';
import type { Kind, Widget } from '../state/dashboard';
import type { Sprints } from '../state/sprints';
import { moduleOn, people } from '../state/team';
import { Ico } from '../ui/Icon';
import { Empty, ErrorRetry, Skeleton } from '../ui/parts';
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
function useSprints(team: number) {
  const [got, setGot] = useState<{ team: number; l: Sprints | null; err: string | null } | null>(null), [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    api<Sprints>('GET', '/api/sprints?team=' + team)
      .then(l => { if (live) setGot({ team, l, err: null }) }, (e: Error) => { if (live) setGot({ team, l: null, err: e.message }) });
    return () => { live = false };
  }, [team, n]);
  const g = got?.team === team ? got : null;
  return { l: g?.l ?? null, err: g?.err ?? null, retry: () => { setGot(null); setN(x => x + 1) } };
}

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
  if (s.err) return <ErrorRetry onRetry={s.retry}>{`Couldn't load the team's sprints: ${s.err}`}</ErrorRetry>;
  return s.l ? <Velocity list={s.l} today={todayOf()} /> : <Skeleton size="fill" label="Loading the team's sprints" />;
}

function PlanChart({ w, team, name }: { w: Widget; team: number; name: string }) {
  const pid = w.plan!, [got, setGot] = useState<{ id: string; rev: number; S: Plan | null; err: string | null } | null>(null), [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    api<{ rev: number; data: unknown }>('GET', '/api/plans/' + encodeURIComponent(pid)).then(r => {
      if (live) setGot({ id: pid, rev: r.rev, S: norm(r.data), err: null });
    }, (e: Error) => { if (live) setGot({ id: pid, rev: 0, S: null, err: e.message }) });
    return () => { live = false };
  }, [pid, n]);
  const g = got?.id === pid ? got : null;
  if (g?.err || (g && !g.S)) return <ErrorRetry onRetry={() => { setGot(null); setN(x => x + 1) }}>{`Couldn't load ${name}${g.err ? ': ' + g.err : '.'}`}</ErrorRetry>;
  if (!g?.S) return <Skeleton size="fill" label={`Loading ${name}`} />;
  if (w.kind === 'flow') return <PinnedFlow of={{ id: pid, rev: g.rev }} items={g.S.items} weeks={w.weeks ?? 4} />;
  if (w.kind === 'burndown') return <Burn id={pid} name={name} rev={g.rev} items={g.S.items} team={team} unit={w.unit ?? 'sp'} />;
  return <Progress S={g.S} />;
}

/** The team's active sprint (else its last started one), burned down in this plan. */
function Burn({ id, name, rev, items, team, unit }: { id: string; name: string; rev: number; items: Item[]; team: number; unit: 'sp' | 'count' }) {
  const sp = useSprints(team), l = sp.l, day = todayOf();
  const s = l ? activeSprint(l.sprints, day) ?? l.sprints.filter(x => stateOf(x, day) !== 'planned').at(-1) ?? null : null;
  const ref = useMemo(() => ({ id, rev, items }), [id, rev, items]);
  const b = useBurn(s, day, unit, ref);
  if (sp.err) return <ErrorRetry onRetry={sp.retry}>{`Couldn't load the team's sprints: ${sp.err}`}</ErrorRetry>;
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
