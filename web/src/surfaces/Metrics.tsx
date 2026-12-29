// The Metrics view (#383): how work flows through the open plan's tasks over a range of weeks or sprints, for every
// team or one: cumulative flow by status, cycle time (In progress to Done) or lead time (created to Done) per finished
// task with its percentiles, and throughput per week. Computed from the change log (model/flow.ts) and drawn in plain
// SVG (no chart library, AGENTS.md rule 1).
import { useMemo, useState, type KeyboardEvent, type ReactNode, type SyntheticEvent } from 'react';
import { dayNum, dayPair, isoDay, monDay, today } from '../../../shared/dates';
import { stateOf } from '../../../shared/sprintstate';
import { BCOL_NAME, BCOLS, type BCat } from '../model/board';
import { localStart } from '../model/burndown';
import { pl } from '../model/core';
import { ownKey, planTeams } from '../model/compute';
import { cumulativeFlow, dayRange, daysBetween, flowTasks, percentile, perWeek, throughput, type FlowCounts, type FlowTask, type FlowWeek } from '../model/flow';
import type { Item } from '../model/types';
import { usePlanHistory, type PlanRef } from '../state/burndown';
import { cell } from '../state/cell';
import { usePlan, useStore } from '../state/hooks';
import { calNames } from '../state/planCal';
import { Axis, FRAME, scale } from '../ui/chartAxis';
import { useChartWidth } from '../ui/chartWidth';
import { Segmented } from '../ui/controls';
import { Select } from '../ui/fields';
import { Empty, LoadState, SectionHead, Toolbar } from '../ui/parts';

const { H, LEFT, RIGHT } = FRAME, W = 720;
const ALL = '*', NONE = '-';
const WEEKS = [4, 12, 26] as const;
const PCTS = [50, 85, 95] as const;
type Time = 'cycle' | 'lead';

export function Metrics() {
  const on = useStore(s => s.v.view) === 'metrics';
  return <div id="metv" className="metv" hidden={!on} role="tabpanel" aria-labelledby="tab-metrics">{on ? <Body /> : null}</div>;
}

/** The range's first and last day: the last `weeks` weeks to `day`, or from one sprint's start to another's end (no
 * later than `day`). */
function rangeOf(r: number | [{ start: string } | undefined, { end: string } | undefined], day: string): [string, string] {
  if (typeof r === 'number') return [isoDay(dayNum(day)! - r * 7 + 1), day];
  const [a, b] = r;
  return a && b ? [a.start, b.end < day ? b.end : day] : [isoDay(dayNum(day)! - 12 * 7 + 1), day];
}

/** What the page shows: the range (a number of weeks, or 'sprints' with the two sprints) and the team. Picked in the
 * toolbar's View menu (#1085), so it lives outside the page; it lasts while this browser tab does. */
const picked = cell({ range: '12', team: ALL, from: '', to: '' });
const pick = (p: Partial<ReturnType<typeof picked.get>>) => picked.set({ ...picked.get(), ...p });
/** The picks, made to fit the open plan: its sprints and its teams. */
function usePicked() {
  const { S } = usePlan(), cal = calNames.use(), day = today(), p = picked.use();
  const names = (cal?.list ?? []).filter(s => stateOf(s, day) !== 'planned').map(s => s.name), range = p.range === 'sprints' && !names.length ? '12' : p.range;
  const sf = names.includes(p.from) ? p.from : names[Math.max(0, names.length - 3)] ?? '', st = names.indexOf(p.to) >= Math.max(0, names.indexOf(sf)) ? p.to : names[names.length - 1] ?? '';
  const [start, end] = rangeOf(range === 'sprints' ? [cal?.spans[sf], cal?.spans[st]] : +range, day);
  const teams = useMemo(() => planTeams(S.items.filter(n => n.type === 'task')), [S.items]);
  const team = teams.length && (p.team === NONE || teams.some(t => t.key === p.team)) ? p.team : ALL;
  const rangeOpts = [...WEEKS.map(w => ({ v: String(w), l: `Last ${w} weeks` })), ...(names.length ? [{ v: 'sprints', l: 'Sprints…' }] : [])];
  const teamOpts = [{ v: ALL, l: 'All teams' }, ...teams.map(t => ({ v: t.key, l: t.name })), { v: NONE, l: 'No team' }];
  return { cal, day, names, range, sf, st, start, end, teams, team, rangeOpts, teamOpts };
}

/** The Metrics page's options, in the toolbar's View menu (#1085): the range and the team. */
export function MetricsOpts() {
  const { cal, names, range, sf, st, teams, team, rangeOpts, teamOpts } = usePicked(), sprintOpts = names.map(n => ({ v: n, l: cal?.titles[n] ?? n }));
  return <>
    <label className="kn-f"><span>Range</span><Select id="met-range" aria-label="Range" value={range} options={rangeOpts} onChange={v => pick({ range: v })} /></label>
    {range === 'sprints' ? <>
      <label className="kn-f"><span>From</span><Select id="met-from" aria-label="From sprint" value={sf} options={sprintOpts} onChange={v => pick({ from: v })} /></label>
      <label className="kn-f"><span>To</span><Select id="met-to" aria-label="To sprint" value={st} options={sprintOpts.filter(o => names.indexOf(o.v) >= names.indexOf(sf))} onChange={v => pick({ to: v })} /></label>
    </> : null}
    {teams.length ? <label className="kn-f"><span>Team</span><Select id="met-team" aria-label="Team" value={team} onChange={v => pick({ team: v })} options={teamOpts} /></label> : null}
  </>;
}

function Body() {
  const { S } = usePlan(), log = usePlanHistory(0), got = log.data, [time, setTime] = useState<Time>('cycle');
  const { cal, day, range, sf, st, start, end, team, rangeOpts, teamOpts } = usePicked();
  const keep = useMemo(() => (team === ALL ? () => true : (s: { team: string }) => ownKey(s.team) === (team === NONE ? '' : team)), [team]);
  const name = (opts: { v: string; l: string }[], v: string) => opts.find(o => o.v === v)?.l ?? '';
  // What View is set to, said on the page, since its pickers are a click away.
  const what = (range === 'sprints' ? sf === st ? cal?.titles[sf] ?? sf : `${cal?.titles[sf] ?? sf} to ${cal?.titles[st] ?? st}` : name(rangeOpts, range)) + (team === ALL ? '' : ' · ' + name(teamOpts, team));
  const m = useMemo(() => {
    if (!got) return null;
    const days = dayRange(start, end), cfd = cumulativeFlow(S.items, got.rows, days, localStart, keep, got.base);
    const done = flowTasks(S.items, got.rows).filter(t => { const d = localDay(t.done); return keep(t) && d >= start && d <= end });
    return { days, cfd, done };
  }, [got, S.items, start, end, keep]);
  return <section className="met" aria-label="Metrics">
    <Toolbar className="met-bar" label="Metrics range">
      <span className="hint" id="met-what">{what}</span>
      <span className="grow"></span>
      <span className="hint" id="met-span">{dayPair(start, end).join(' – ')}</span>
    </Toolbar>
    <LoadState of={log} what="the plan's history" />
    {m ? <>
      <Card id="cfd" title="Cumulative flow" note="Tasks in each status at the end of each day."><Cfd days={m.days} cfd={m.cfd} /></Card>
      <Card id="ct" title={time === 'cycle' ? 'Cycle time' : 'Lead time'} tools={<Segmented id="met-time" aria-label="Time" attr="data-time" value={time} onPick={setTime}
        choices={[{ v: 'cycle', label: 'Cycle time' }, { v: 'lead', label: 'Lead time' }]} />}
        note={time === 'cycle' ? 'Days from first In progress to Done, per task finished in the range.' : 'Days from created to Done, per task finished in the range.'}>
        <Scatter tasks={m.done} time={time} start={start} end={end} /></Card>
      <Card id="tp" title="Throughput" note="Tasks finished per week, from the first Monday in the range."><Bars weeks={throughput(m.done.map(t => localDay(t.done)), start, end, day)} /></Card>
    </> : null}
  </section>;
}

/** A plan's cumulative flow over the last `weeks` weeks, as pinned to a dashboard (#410, #486). */
export function PinnedFlow({ of, items, weeks = 4 }: { of: PlanRef; items: Item[]; weeks?: number }) {
  const log = usePlanHistory(0, of), got = log.data, [start, end] = rangeOf(weeks, today());
  const m = useMemo(() => {
    if (!got) return null;
    const days = dayRange(start, end);
    return { days, cfd: cumulativeFlow(items, got.rows, days, localStart, () => true, got.base) };
  }, [got, items, start, end]);
  return <><LoadState of={log} what="the plan's history" size="fill" />{m ? <Cfd days={m.days} cfd={m.cfd} /> : null}</>;
}

/** The page's own day of an epoch second. */
const localDay = (ts: number) => { const d = new Date(ts * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` };

function Card({ id, title, note, tools, children }: { id: string; title: string; note: string; tools?: ReactNode; children: ReactNode }) {
  return <section className="vel met-card" aria-labelledby={`met-${id}-h`} id={'met-' + id}>
    <SectionHead className="vel-hd" title={title} headingId={`met-${id}-h`}>{tools}</SectionHead>
    <p className="hint vel-sum">{note}</p>
    {children}
  </section>;
}

/** A chart's marks, one per key, are one Tab stop: the one last on, else the last. ← → walk them, each showing its
 * tooltip (#610). group goes on the element holding only the marks, mark(i, tip) on each. */
function useMarks(keys: readonly string[]) {
  const [at, setAt] = useState<string | null>(null), i = at === null ? -1 : keys.indexOf(at), stop = i < 0 ? keys.length - 1 : i;
  const place = (e: SyntheticEvent<SVGGElement>) => [...e.currentTarget.children].indexOf(e.target as Element);
  const onKeyDown = (e: KeyboardEvent<SVGGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    (e.currentTarget.children[place(e) + (e.key === 'ArrowLeft' ? -1 : 1)] as SVGElement | undefined)?.focus();
  };
  return {
    group: { 'data-rove': '', onKeyDown, onFocus: (e: SyntheticEvent<SVGGElement>) => setAt(keys[place(e)] ?? null) },
    mark: (k: number, tip: string) => ({ 'data-tip': tip, 'aria-label': tip, role: 'img', tabIndex: k === stop ? 0 : -1 }),
  };
}

const ORDER: BCat[] = ['done', 'blocked', 'doing', 'todo'];

function Cfd({ days, cfd }: { days: string[]; cfd: FlowCounts[] }) {
  const [fig, w] = useChartWidth(W, LEFT * 8), n = days.length, marks = useMarks(days);
  const { ticks, y } = scale(Math.max(0, ...cfd.map(c => BCOLS.reduce((s, k) => s + c[k], 0))));
  const x = (i: number) => LEFT + (w - LEFT - RIGHT) * (n > 1 ? i / (n - 1) : 0.5);
  // Stack bottom up: done, blocked, in progress, not started. Each band runs along its top and back along its bottom.
  const low = cfd.map(() => 0), bands = ORDER.map(k => {
    const lo = [...low], hi = cfd.map((c, i) => (low[i] = lo[i]! + c[k]));
    return { k, d: `M${hi.map((v, i) => `${x(i)},${y(v)}`).join('L')}L${lo.map((v, i) => `${x(i)},${y(v)}`).reverse().join('L')}Z` };
  });
  const last = cfd[cfd.length - 1], top = ticks[ticks.length - 1]!, day = (w - LEFT - RIGHT) / Math.max(1, n - 1);
  if (!cfd.some(c => BCOLS.some(k => c[k]))) return <Empty className="met-cfd-none" icon="clock">No tasks in this range while History was kept, so there is no flow to draw yet.</Empty>;
  return <figure className="vel-fig" ref={fig}>
    <svg className="vel-svg met-cfd-chart" width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="group"
      aria-label={last ? `Tasks by status at the end of each day; on the last day ${BCOLS.map(k => `${last[k]} ${BCOL_NAME[k].toLowerCase()}`).join(', ')}` : 'No days in the range'}>
      {/* Blocked is striped too, as red and grey look alike to some. */}
      <defs><pattern id="met-stripe" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect className="met-red" width="6" height="6" /><rect className="met-gap" width="1.5" height="6" /></pattern></defs>
      <Axis w={w} ticks={ticks} y={y} labels={days.map((d, i) => ({ x: x(i), t: monDay(d) }))} />
      {bands.map(b => <path key={b.k} className={'met-' + b.k} d={b.d} data-k={b.k} />)}
      <g {...marks.group}>{cfd.map((c, i) => <rect key={days[i]} className="met-day" x={x(i) - day / 2} y={y(top)} width={day} height={y(0) - y(top)}
        {...marks.mark(i, `${monDay(days[i]!)}: ${[...ORDER].reverse().map(k => `${c[k]} ${BCOL_NAME[k].toLowerCase()}`).join(', ')}`)} />)}</g>
    </svg>
    <figcaption className="vel-key">{[...ORDER].reverse().map(k => <span key={k}><svg className="vel-sw" viewBox="0 0 10 10" aria-hidden="true"><rect className={'met-' + k} width="10" height="10" rx="2" /></svg>{BCOL_NAME[k]}</span>)}</figcaption>
  </figure>;
}

function Scatter({ tasks, time, start, end }: { tasks: FlowTask[]; time: Time; start: string; end: string }) {
  const [fig, w] = useChartWidth(W, LEFT * 8);
  const pts = tasks.flatMap(t => { const from = time === 'cycle' ? t.started : t.created; return from === null ? [] : [{ t, d: daysBetween(from, t.done) }] }).sort((a, b) => a.t.done - b.t.done);
  const marks = useMarks(pts.map(p => p.t.id));
  if (!pts.length) return <Empty id="met-ct-none" icon="clock">{`No task finished in the range ${time === 'cycle' ? 'went through In progress' : 'was created'} while History was kept.`}</Empty>;
  const ps = PCTS.map(p => ({ p, v: percentile(pts.map(x => x.d), p)! })), { ticks, y } = scale(Math.max(...pts.map(p => p.d)));
  // One line per value: percentiles that land on the same day count share it ("50/85%").
  const lines = [...new Map(ps.map(p => [p.v, ps.filter(q => q.v === p.v).map(q => q.p).join('/') + '%'])).entries()];
  const a = localStart(start), b = localStart(isoDay(dayNum(end)! + 1)), x = (ts: number) => LEFT + (w - LEFT - RIGHT) * (ts - a) / (b - a);
  return <figure className="vel-fig" ref={fig}>
    <p className="vel-sum" id="met-ct-sum">{ps.map(p => `${p.p}% within ${pl(p.v, 'day')}`).join(' · ') + ` (${pts.length} ${pts.length === 1 ? 'task' : 'tasks'})`}</p>
    <svg className="vel-svg" id="met-ct-chart" width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="group" aria-label={`${time === 'cycle' ? 'Cycle' : 'Lead'} time in days per finished task`}>
      <Axis w={w} ticks={ticks} y={y} labels={[{ x: LEFT, t: monDay(start) }, { x: w - RIGHT, t: monDay(end) }]} />
      {lines.map(([v, l]) => <g key={v}><line className="met-pct" x1={LEFT} x2={w - RIGHT} y1={y(v)} y2={y(v)} /><text className="vel-ax" x={w - RIGHT} y={y(v) - 3} textAnchor="end">{l}</text></g>)}
      <g {...marks.group}>{pts.map((p, i) => <circle key={p.t.id} className="met-dot" cx={x(p.t.done)} cy={y(p.d)} r="4" data-id={p.t.id} {...marks.mark(i, `${p.t.name}: ${pl(p.d, 'day')}, done ${monDay(localDay(p.t.done))}`)} />)}</g>
    </svg>
  </figure>;
}

function Bars({ weeks }: { weeks: FlowWeek[] }) {
  const [fig, w] = useChartWidth(W, LEFT * 8), { ticks, y } = scale(Math.max(0, ...weeks.map(x => x.n))), marks = useMarks(weeks.map(x => x.week));
  const band = (w - LEFT - RIGHT) / Math.max(1, weeks.length), bar = Math.max(2, Math.min(24, band - 6));
  const total = weeks.reduce((s, x) => s + x.n, 0);
  const avg = perWeek(weeks), part = weeks.some(x => x.part);
  if (!total) return <Empty id="met-tp-none" icon="clock">No task finished in the range while History was kept.</Empty>;
  return <figure className="vel-fig" ref={fig}>
    <p className="vel-sum" id="met-tp-sum">{`${total} ${total === 1 ? 'task' : 'tasks'} finished${avg === null ? '. No whole week to average yet.' : `, about ${avg} a week${part ? '. The last week isn’t whole, so the average leaves it out.' : ''}`}`}</p>
    <svg className="vel-svg" id="met-tp-chart" width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="group" aria-label="Tasks finished per week">
      <Axis w={w} ticks={ticks} y={y} labels={weeks.map((x, i) => ({ x: LEFT + band * i + band / 2, t: monDay(x.week) }))} />
      <g {...marks.group}>{weeks.map((x, i) => <rect key={x.week} className={'vel-done' + (x.part ? ' part' : '')} x={LEFT + band * i + (band - bar) / 2} y={y(x.n)} width={bar} height={y(0) - y(x.n)} data-week={x.week} {...marks.mark(i, `Week of ${monDay(x.week)}${x.part ? ' (not whole)' : ''}: ${x.n}`)} />)}</g>
    </svg>
  </figure>;
}
