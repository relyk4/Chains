// Release forecast (#412), on a release's page: its remaining work at the end of each of the last 12 weeks, from the
// change log (model/forecast.ts), and a dashed projection to the day it finishes at the pace of its last 6 whole weeks,
// against the release's due date. Plain SVG (no chart library, AGENTS.md rule 1).
import { useId, useMemo, useState } from 'react';
import { dayNum, isoDay, monDay, weekday } from '../../../shared/dates';
import { localStart } from '../model/burndown';
import { fd } from '../model/core';
import { FC_WEEKS, PACE_WEEKS, fcUnit, forecast, type FcUnit, type Forecast } from '../model/forecast';
import type { Computed, RelStat } from '../model/types';
import { niceStep, round1 } from '../model/velocity';
import { usePlanHistory } from '../state/burndown';
import { usePlan } from '../state/hooks';
import { useChartWidth } from '../ui/chartWidth';
import { Segmented } from '../ui/controls';

const W = 720, H = 200, LEFT = 36, BOTTOM = 28, TOP = 16, RIGHT = 12;
const UNIT: Record<FcUnit, string> = { sp: 'SP', count: 'tasks' };

export function ReleaseForecast({ C, x }: { C: Computed; x: RelStat }) {
  const { S } = usePlan(), T = C.T, today = isoDay(T);
  const [pick, setPick] = useState<FcUnit | null>(null), unit = pick ?? fcUnit(x.ts);
  const from = localStart(isoDay(T - weekday(T) - FC_WEEKS * 7)), log = usePlanHistory(from, 'the release forecast');
  const f = useMemo(() => (log ? forecast(x.ids, S.items, log.rows, today, unit, localStart, log.base) : null), [log, x.ids, S.items, today, unit]);
  const due = x.due ?? null, u = UNIT[unit];
  return <section className="vel relfc" aria-labelledby="relfc-h">
    <div className="vel-hd">
      <h3 id="relfc-h" className="vel-h">Forecast</h3>
      <span className="grow"></span>
      <Segmented id="relfc-unit" aria-label="Count" attr="data-unit" value={unit} onPick={setPick} choices={[{ v: 'sp', label: 'Story points' }, { v: 'count', label: 'Tasks' }]} />
    </div>
    {!f ? <p className="muted">Loading the plan's history…</p> : !x.ts.length ? <p className="hint">Assign tasks to this release to forecast it.</p> : <>
      <p className="vel-sum" id="relfc-sum">{say(f.points.at(-1)!.remaining, f.pace, f.finish, due, u)}</p>
      <FcChart f={f} due={due} T={T} />
      <p className="hint vel-note">{`The pace is the ${u} this release finished over the last ${PACE_WEEKS} whole weeks; work added or removed since counts as it is now.`}</p>
    </>}
  </section>;
}

/** "12 SP left, about 3 SP a week: finishing around Apr 28, 9 days after the due date." */
function say(left: number, pace: number, finish: string | null, due: number | null, u: string): string {
  if (!left) return 'Nothing left: every task in this release is done.';
  const p = `${round1(left)} ${u} left, about ${round1(pace)} ${u} a week`;
  if (!finish) return `${round1(left)} ${u} left. Not enough finished in the last ${PACE_WEEKS} weeks to forecast a date.`;
  const fin = dayNum(finish)!, d = due === null ? null : fin - due;
  return `${p}: finishing around ${fd(fin)}` + (d === null ? '.' : d > 0 ? `, ${d} ${d === 1 ? 'day' : 'days'} after the due date.` : ', by the due date.');
}

function FcChart({ f, due, T }: { f: Forecast; due: number | null; T: number }) {
  const id = useId(), [fig, w] = useChartWidth(W, LEFT * 8);
  const a = dayNum(f.points[0]!.at)!, fin = f.finish === null ? null : dayNum(f.finish)!, b = Math.max(T, fin ?? T, due ?? T) + 3;
  const max = Math.max(1, ...f.points.map(p => p.remaining)), step = niceStep(max), top = Math.ceil(max / step) * step;
  const x = (d: number) => LEFT + (w - LEFT - RIGHT) * (d - a) / (b - a), y = (v: number) => TOP + (H - TOP - BOTTOM) * (1 - v / top);
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);
  const pts = f.points.map(p => [dayNum(p.at)!, p.remaining] as const), now = pts[pts.length - 1]!;
  const every = Math.max(1, Math.ceil(64 / ((w - LEFT - RIGHT) * 7 / (b - a))));
  const labels = f.points.slice(0, -1).filter((_, i) => (FC_WEEKS - 1 - i) % every === 0);
  return <figure className="vel-fig" ref={fig}>
    <svg className="vel-svg" id={id} width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`Remaining ${UNIT[f.unit]} per week, with the projected finish`}>
      {ticks.map(t => <g key={t}><line className="vel-grid" x1={LEFT} x2={w - RIGHT} y1={y(t)} y2={y(t)} /><text className="vel-ax" x={LEFT - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}</text></g>)}
      {labels.map(p => <text key={p.at} className="vel-ax" x={x(dayNum(p.at)!)} y={H - 8} textAnchor="middle">{monDay(p.at)}</text>)}
      {due !== null ? <g><line className="relfc-due" x1={x(due)} x2={x(due)} y1={TOP} y2={H - BOTTOM} /><text className="vel-ax" x={x(due) - 4} y={TOP - 4} textAnchor="end">{`Due ${monDay(isoDay(due))}`}</text></g> : null}
      <path className="burn-left" d={pts.map(([d, v], k) => `${k ? 'L' : 'M'}${x(d)},${y(v)}`).join('')}><title>Remaining</title></path>
      {fin !== null && now[1] ? <g><path className="burn-ideal" d={`M${x(now[0])},${y(now[1])}L${x(fin)},${y(0)}`}><title>Projection</title></path>
        <circle className="relfc-fin" cx={x(fin)} cy={y(0)} r="4" /><text className="vel-ax" x={x(fin) + 4} y={y(0) - 6}>{monDay(isoDay(fin))}</text></g> : null}
    </svg>
    <figcaption className="vel-key"><span><svg className="vel-sw" viewBox="0 0 10 10" aria-hidden="true"><line className="burn-left" x1="0" y1="5" x2="10" y2="5" /></svg>Remaining</span>
      <span><svg className="vel-sw" viewBox="0 0 10 10" aria-hidden="true"><line className="burn-ideal" x1="0" y1="5" x2="10" y2="5" /></svg>Projected at the recent pace</span>
      {due !== null ? <span><svg className="vel-sw" viewBox="0 0 10 10" aria-hidden="true"><line className="relfc-due" x1="5" y1="0" x2="5" y2="10" /></svg>Due date</span> : null}</figcaption>
  </figure>;
}
