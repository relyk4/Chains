// Team dashboards (#410, server/dashboard.ts): a page of charts pinned per team, the ones the page already draws:
// the team's velocity (Capacity), and a plan's sprint burndown (Capacity), cumulative flow (Metrics) or progress (the
// plan summary). Each is computed here from the plan or the team's sprints, as where it comes from; only the pins are
// stored. Whoever sees the team reads it; its PM or an admin pins, orders and unpins. Behind a sign-in only.
import { useEffect, useMemo, useState } from 'react';
import { today as todayOf } from '../../../shared/dates';
import { planCalc } from '../model/compute';
import { norm, pl } from '../model/core';
import type { Item, Plan } from '../model/types';
import { api } from '../state/api';
import { useStore } from '../state/hooks';
import type { Sprints } from '../state/sprints';
import { setView, store, toast } from '../state/store';
import { moduleOn, people } from '../state/team';
import { IconButton } from '../ui/controls';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Pop } from '../ui/menus';
import { Tip } from '../ui/Tip';
import { BurnView, useBurn } from './Burndown';
import { AppBarStart } from './Main';
import { PinnedFlow } from './Metrics';
import { SearchBox } from './Search';
import { Velocity } from './Velocity';

type Kind = 'velocity' | 'burndown' | 'flow' | 'progress';
interface Pin { id: string; kind: Kind; plan: string | null; plan_name: string | null }
interface Board { team_id: number; team: string; can_edit: boolean; max: number; pins: Pin[] }
/** A pinned plan as read: its data and the rev it was read at. */
interface Got { rev: number; S: Plan }

const KIND: Record<Kind, string> = { velocity: 'Velocity', burndown: 'Sprint burndown', flow: 'Cumulative flow', progress: 'Progress' };

export function showDashboard() {
  setView({ tool: 'dashboard', portfolio: false, retro: false, poker: false, calendar: false, pio: false, decisions: false, raid: false, report: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
}

/** The sidebar's Dashboard button, behind a sign-in. */
export function DashboardButton({ on }: { on: boolean }) {
  return <Tip tip="Your team's pinned charts" side="right"><button className={'rli rail-cal rail-pk' + (on ? ' on' : '')} id="db-btn" aria-current={on ? 'page' : undefined} onClick={showDashboard}>
    <Ico n="chart" /><span className="rln">Dashboard</span><span className="rlt"></span>
  </button></Tip>;
}

export function Dashboard() {
  const p = people.use(), [team, setTeam] = useState<number | null>(null), tid = team ?? p?.me.team_id ?? (p?.me.role === 'admin' ? p.teams[0]?.id : null) ?? null;
  const [got, setGot] = useState<{ team: number; b: Board } | null>(null);
  useEffect(() => {
    if (tid === null) return;
    let live = true;
    api<Board>('GET', '/api/dashboard?team=' + tid).then(b => { if (live) setGot({ team: tid, b }) }, (e: Error) => { if (live) toast('Couldn\'t load the dashboard: ' + e.message) });
    return () => { live = false };
  }, [tid]);
  const b = got?.team === tid ? got.b : null;
  const save = (pins: Pin[]) => {
    if (!b) return;
    api<Board>('PUT', '/api/dashboard?team=' + b.team_id, { pins: pins.map(x => ({ id: x.id, kind: x.kind, plan: x.plan })) })
      .then(n => { if (store.get().v.tool === 'dashboard') setGot(g => (g?.team === n.team_id ? { team: n.team_id, b: n } : g)) }, (e: Error) => toast('Couldn\'t change the dashboard: ' + e.message));
  };
  // Only the teams this person sees (the server's canSee): all for an admin, else their own.
  const teams = (p?.teams ?? []).filter(t => p?.me.role === 'admin' || t.id === p?.me.team_id);
  return <main className="main dash" id="dash">
    <header className="appbar"><AppBarStart /><h2 className="cal-ttl"><Ico n="chart" />Dashboard</h2><span className="grow"></span><SearchBox /></header>
    <div className="content dash-page">
      <div className="kn-bar" role="toolbar" aria-label="Dashboard">
        {teams.length > 1 ? <label className="kn-f"><span>Team</span><Select id="db-team" aria-label="Team" value={String(tid ?? '')} onChange={v => setTeam(+v)}
          options={teams.map(t => ({ v: String(t.id), l: t.name }))} /></label> : <span className="dash-team">{b?.team}</span>}
        <span className="grow"></span>
        {b?.can_edit ? <AddPin b={b} onAdd={pin => save([...b.pins, pin])} /> : null}
      </div>
      {tid === null ? <p className="pk-none" id="db-noteam"><Ico n="chart" />You are not on a team yet, so there is no dashboard to show.</p>
        : !b ? <div className="pk-wait" aria-busy="true" />
        : !b.pins.length ? <p className="pk-none" id="db-none"><Ico n="chart" />{b.can_edit ? 'Nothing pinned yet. Pin a chart to put it here for the whole team.' : 'Nothing pinned yet. The team\'s PM pins charts here.'}</p>
        : <ul className="dash-grid" id="db-pins">{b.pins.map((x, i) => <li key={x.id}><PinCard pin={x} team={b.team_id} edit={b.can_edit}
          move={i ? () => save([...b.pins.slice(0, i - 1), x, b.pins[i - 1]!, ...b.pins.slice(i + 1)]) : null} unpin={() => save(b.pins.filter(y => y.id !== x.id))} /></li>)}</ul>}
    </div>
  </main>;
}

/** Pin a chart: its kind and, but for velocity, its plan. */
function AddPin({ b, onAdd }: { b: Board; onAdd: (p: Pin) => void }) {
  const plans = useStore(s => s.plans), hasVel = b.pins.some(x => x.kind === 'velocity'), calOn = moduleOn(people.use(), 'calendar');
  const kinds = (['burndown', 'flow', 'progress', 'velocity'] as Kind[]).filter(k => (k !== 'velocity' || !hasVel) && (calOn || (k !== 'velocity' && k !== 'burndown')));
  const [kind, setKind] = useState<Kind>('progress'), [plan, setPlan] = useState(''), k = kinds.includes(kind) ? kind : kinds[0]!, pid = plans.some(x => x.id === plan) ? plan : plans[0]?.id ?? '';
  const full = b.pins.length >= b.max, ok = k === 'velocity' || !!pid;
  return <Pop id="db-add-pop" className="menu dash-add" label="Pin a chart"
    trigger={<button className="btn pri" id="db-add" disabled={full} title={full ? `A dashboard holds ${b.max} charts` : undefined}><Ico n="plus" /><span className="bl">Pin a chart</span></button>}>
    <label className="field">Chart<Select id="db-kind" value={k} onChange={v => setKind(v as Kind)} options={kinds.map(x => ({ v: x, l: KIND[x] }))} /></label>
    {k !== 'velocity' ? <label className="field">Plan<Select id="db-plan" value={pid} onChange={setPlan} options={plans.map(x => ({ v: x.id, l: x.name }))} /></label> : null}
    <div className="btns"><button className="btn pri" id="db-pin" disabled={!ok} onClick={() => onAdd({ id: '', kind: k, plan: k === 'velocity' ? null : pid, plan_name: null })}><Ico n="plus" />Pin</button></div>
  </Pop>;
}

function PinCard({ pin, team, edit, move, unpin }: { pin: Pin; team: number; edit: boolean; move: (() => void) | null; unpin: () => void }) {
  return <section className="vel dash-card" data-kind={pin.kind} aria-label={`${KIND[pin.kind]}${pin.plan_name ? ', ' + pin.plan_name : ''}`}>
    <div className="vel-hd">{pin.kind === 'velocity' ? null : <h3 className="vel-h">{KIND[pin.kind]}</h3>}{pin.plan_name ? <span className="hint dash-plan">{pin.plan_name}</span> : null}<span className="grow"></span>
      {edit && move ? <IconButton icon="chev-left" className="sm quiet" label="Move earlier" onClick={move} /> : null}
      {edit ? <IconButton icon="x" className="sm quiet db-unpin" label="Unpin" onClick={unpin} /> : null}</div>
    {pin.kind === 'velocity' ? <TeamVelocity team={team} /> : <PlanChart pin={pin} team={team} />}
  </section>;
}

/** A team's sprints, for velocity and for which sprint a burndown shows; null while loading or with the Calendar off. */
function useSprints(team: number): Sprints | null {
  const on = moduleOn(people.use(), 'calendar'), [got, setGot] = useState<Sprints | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    api<Sprints>('GET', '/api/sprints?team=' + team).then(l => { if (live) setGot(l) }, (e: Error) => { if (live) toast('Couldn\'t load the team\'s sprints: ' + e.message) });
    return () => { live = false };
  }, [team, on]);
  return got?.team_id === team ? got : null;
}

function TeamVelocity({ team }: { team: number }) {
  const l = useSprints(team);
  return l ? <Velocity list={l} today={todayOf()} /> : <div className="pk-wait" aria-busy="true" />;
}

function PlanChart({ pin, team }: { pin: Pin; team: number }) {
  const pid = pin.plan!, [got, setGot] = useState<{ id: string; g: Got } | null>(null);
  useEffect(() => {
    let live = true;
    api<{ rev: number; data: unknown }>('GET', '/api/plans/' + encodeURIComponent(pid)).then(r => {
      const S = norm(r.data);
      if (live && S) setGot({ id: pid, g: { rev: r.rev, S } });
    }, (e: Error) => { if (live) toast(`Couldn't load ${pin.plan_name ?? 'the plan'}: ` + e.message) });
    return () => { live = false };
  }, [pid, pin.plan_name]);
  const g = got?.id === pid ? got.g : null;
  if (!g) return <div className="pk-wait" aria-busy="true" />;
  const of = { id: pid, rev: g.rev };
  return pin.kind === 'flow' ? <PinnedFlow of={of} items={g.S.items} /> : pin.kind === 'burndown' ? <Burn id={pid} rev={g.rev} items={g.S.items} team={team} /> : <Progress S={g.S} />;
}

/** The team's sprint running today (else its last started one), burned down in this plan. */
function Burn({ id, rev, items, team }: { id: string; rev: number; items: Item[]; team: number }) {
  const l = useSprints(team), day = todayOf();
  const s = l ? l.sprints.find(x => x.start <= day && day <= x.end) ?? l.sprints.filter(x => x.start <= day).at(-1) ?? null : null;
  const ref = useMemo(() => ({ id, rev, items }), [id, rev, items]);
  const b = useBurn(s, day, 'sp', ref);
  if (l && !s) return <p className="hint">The team has no sprint that has started yet.</p>;
  return b ? <BurnView b={b} mode="down" /> : b === null ? <p className="hint">The burndown starts on the sprint's first day.</p> : <div className="pk-wait" aria-busy="true" />;
}

/** The plan's tasks by status, as the plan summary's bar, with what's done, blocked and late. */
function Progress({ S }: { S: Plan }) {
  const C = useMemo(() => planCalc(S), [S]), c: Record<string, number> = {};
  for (const t of C.order) c[C.eff[t.id]!] = (c[C.eff[t.id]!] ?? 0) + 1;
  const n = C.order.length, nd = c.done ?? 0, late = C.order.filter(t => C.df[t.id]?.ls || C.df[t.id]?.od).length;
  if (!n) return <p className="hint">No tasks yet.</p>;
  const segs = (['done', 'doing', 'ready', 'waiting', 'blocked'] as const).filter(k => c[k]);
  return <div className="dash-prog">
    <div className="pb dash-pb" role="img" aria-label={segs.map(k => `${c[k]} ${k === 'doing' ? 'in progress' : k}`).join(', ')}>{segs.map(k => <span key={k} className={'pbs ' + k} style={{ flexGrow: c[k] }} />)}</div>
    <p className="vel-sum">{`${nd} of ${pl(n, 'task')} done · ${Math.min(nd < n ? 99 : 100, Math.round(nd / n * 100))}%`}{c.blocked ? ` · ${c.blocked} blocked` : ''}{late ? ` · ${late} late` : ''}</p>
  </div>;
}
