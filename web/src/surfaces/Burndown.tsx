// Sprint burndown and burnup (#378), under the Capacity tab's table and as an optional Status report section: the open
// plan's tasks in the sprint, day by day from the change log (model/burndown.ts), drawn in plain SVG (no chart library,
// AGENTS.md rule 1). Burndown: what's left against the ideal line; burnup: the scope and what's done. Scope added after
// the sprint started is marked on the day it joined.
import { useEffect, useId, useMemo, useState } from 'react';
import { burndown, idealLine, localStart, type Burn, type BurnUnit } from '../model/burndown';
import type { LogRow } from '../model/history';
import type { Item } from '../model/types';
import { niceStep, round1 } from '../model/velocity';
import { monDay } from '../../../shared/dates';
import { historySince, type PlanRef } from '../state/burndown';
import { usePlan, useStore } from '../state/hooks';
import { toast } from '../state/store';
import { Segmented } from '../ui/controls';
import { useChartWidth } from '../ui/chartWidth';

export type BurnMode = 'down' | 'up';
const W = 640, H = 200, LEFT = 36, BOTTOM = 28, TOP = 8, RIGHT = 8;
const UNIT: Record<BurnUnit, string> = { sp: 'SP', count: 'tasks' };

type SprintSpan = { name: string; start: string; end: string };

/** The open plan's burndown of `sprint` (null: none), loaded again whenever the plan is saved: undefined while the
 * history loads, null with no plan open or a sprint not started. */
export function useBurn(sprint: SprintSpan | null, today: string, unit: BurnUnit, of?: PlanRef & { items: Item[] }): Burn | null | undefined {
  const curId = useStore(s => s.cur?.id), curRev = useStore(s => s.cur?.rev), open = usePlan().S.items;
  const plan = of ? of.id : curId, rev = of ? of.rev : curRev, items = of ? of.items : open;
  const [got, setGot] = useState<{ key: string; rows: LogRow[]; base: Item[] } | null>(null);
  const start = sprint && sprint.start <= today ? sprint.start : null, at = `${plan ?? ''}:${start ?? ''}:`, key = at + String(rev ?? 0);
  useEffect(() => {
    if (!plan || !start) return;
    let live = true;
    historySince(plan, localStart(start)).then(r => { if (live) setGot({ key, ...r }) })
      .catch((e: Error) => { if (live) toast('Couldn\'t load the plan\'s history for the burndown: ' + e.message) });
    return () => { live = false };
  }, [plan, key, start]);
  const fresh = got?.key.startsWith(at) ? got : null;
  const b = useMemo(() => (fresh && sprint ? burndown(sprint, items, fresh.rows, today, unit, fresh.base) : null), [fresh, sprint, items, today, unit]);
  return !plan || !start ? null : b ?? undefined;
}

/** The Capacity tab's burndown of the picked sprint. */
export function SprintBurn({ sprint, today }: { sprint: SprintSpan; today: string }) {
  const [mode, setMode] = useState<BurnMode>('down'), [unit, setUnit] = useState<BurnUnit>('sp');
  const b = useBurn(sprint, today, unit), open = useStore(s => !!s.cur);
  if (!open) return null;
  return <section className="vel burn" aria-labelledby="burn-h">
    <div className="vel-hd">
      <h3 id="burn-h" className="vel-h">{mode === 'down' ? 'Burndown' : 'Burnup'}</h3>
      <span className="grow"></span>
      <Segmented id="burn-mode" aria-label="Chart" attr="data-mode" value={mode} onPick={setMode} choices={[{ v: 'down', label: 'Burndown' }, { v: 'up', label: 'Burnup' }]} />
      <Segmented id="burn-unit" aria-label="Count" attr="data-unit" value={unit} onPick={setUnit} choices={[{ v: 'sp', label: 'Story points' }, { v: 'count', label: 'Tasks' }]} />
    </div>
    {b === null ? <p className="hint" id="burn-none">The burndown starts on the sprint's first day.</p>
      : b === undefined ? <p className="muted">Loading the plan's history…</p>
      : <BurnView b={b} mode={mode} />}
  </section>;
}

/** The chart, its summary and the scope added, for a computed burndown; the Status report shows a frozen one. */
export function BurnView({ b, mode }: { b: Burn; mode: BurnMode }) {
  // The Capacity tab and a Status report can both show one: ids per instance.
  const id = useId(), last = b.points[b.points.length - 1], u = UNIT[b.unit];
  if (!last || !b.points[0]!.scope && !last.scope) return <p className="hint burn-empty">{`No tasks in this plan are in ${b.sprint}. Set a task's sprint to see it here.`}</p>;
  const added = round1(b.added.reduce((n, a) => n + (b.unit === 'sp' ? a.sp : 1), 0));
  return <>
    <p className="vel-sum burn-sum" id={id + 'sum'}>{`${round1(last.remaining)} of ${round1(last.scope)} ${u} left in ${b.sprint}, ${round1(last.done)} done`}
      {b.added.length ? `; ${added} ${u} added after the first day` : ''}.</p>
    <BurnChart b={b} mode={mode} id={id + 'chart'} />
    {b.added.length ? <p className="hint vel-note burn-added">{'Added after the first day: ' + b.added.map(a => `${a.name} (${monDay(a.day)})`).join(', ') + '.'}</p> : null}
  </>;
}

function BurnChart({ b, mode, id }: { b: Burn; mode: BurnMode; id: string }) {
  const [fig, w] = useChartWidth(W, LEFT * 8);
  // Point k is the end of working day k, from the first day's end at the left to the last day's at the right.
  const n = b.days.length, max = Math.max(1, ...b.points.map(p => p.scope)), step = niceStep(max), top = Math.ceil(max / step) * step;
  const x = (k: number) => LEFT + (w - LEFT - RIGHT) * (n > 1 ? k / (n - 1) : 0.5), y = (v: number) => TOP + (H - TOP - BOTTOM) * (1 - v / top);
  const line = (vs: number[]) => vs.map((v, k) => `${k ? 'L' : 'M'}${x(k)},${y(v)}`).join('');
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);
  const every = Math.max(1, Math.ceil(56 / ((w - LEFT - RIGHT) / Math.max(1, n - 1)))), u = UNIT[b.unit];
  const series = mode === 'down'
    ? [{ c: 'burn-ideal', l: 'Ideal', d: line(idealLine(b)) }, { c: 'burn-left', l: 'Remaining', d: line(b.points.map(p => p.remaining)) }]
    : [{ c: 'burn-scope', l: 'Scope', d: line(b.points.map(p => p.scope)) }, { c: 'burn-done', l: 'Done', d: line(b.points.map(p => p.done)) }];
  const addedAt = new Map<string, number>();
  for (const a of b.added) addedAt.set(a.day, (addedAt.get(a.day) ?? 0) + (b.unit === 'sp' ? a.sp : 1));
  return <figure className="vel-fig" ref={fig}>
    <svg className="vel-svg burn-chart" id={id} width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img"
      aria-label={`${mode === 'down' ? 'Remaining' : 'Scope and done'} ${u} per working day of ${b.sprint}`}>
      {ticks.map(t => <g key={t}><line className="vel-grid" x1={LEFT} x2={w - RIGHT} y1={y(t)} y2={y(t)} /><text className="vel-ax" x={LEFT - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}</text></g>)}
      {b.days.map((d, i) => (n - 1 - i) % every === 0 ? <text key={d} className="vel-ax" x={x(i)} y={H - 8} textAnchor={i === n - 1 ? 'end' : i === 0 ? 'start' : 'middle'}>{monDay(d)}</text> : null)}
      {series.map(s => <path key={s.c} className={s.c} d={s.d} data-k={s.c}><title>{s.l}</title></path>)}
      {b.points.map((p, k) => addedAt.has(p.day) ? <circle key={p.day} className="burn-add" cx={x(k)} cy={y(mode === 'down' ? p.remaining : p.scope)} r="4" data-day={p.day}>
        <title>{`${monDay(p.day)}: ${round1(addedAt.get(p.day)!)} ${u} added`}</title></circle> : null)}
    </svg>
    <figcaption className="vel-key">{series.map(s => <span key={s.c}><svg className="vel-sw" viewBox="0 0 10 10" aria-hidden="true"><line className={s.c} x1="0" y1="5" x2="10" y2="5" /></svg>{s.l}</span>)}
      {b.added.length ? <span><svg className="vel-sw" viewBox="0 0 10 10" aria-hidden="true"><circle className="burn-add" cx="5" cy="5" r="4" /></svg>Scope added</span> : null}</figcaption>
  </figure>;
}
