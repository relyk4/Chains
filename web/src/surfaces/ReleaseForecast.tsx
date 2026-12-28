// Release forecast (#412), on a release's page: its remaining work at the end of each of the last 12 weeks, from the
// change log (model/forecast.ts), and a dashed projection to the day it finishes at the pace of its last 6 whole weeks,
// against the release's due date, and the features due after it (#557). Plain SVG (no chart library, AGENTS.md rule 1).
import { useId, useMemo, useState } from 'react';
import { dayNum, isoDay, labelRoom, monDay, weekday } from '../../../shared/dates';
import { localStart } from '../model/burndown';
import { fd } from '../model/core';
import { grpFlagT, grpLate } from '../model/grpDates';
import { UNIT_NAME, type BurnUnit } from '../model/burndown';
import { FC_WEEKS, PACE_WEEKS, burnUnit, forecast, charted, type FcPoint, type Forecast } from '../model/forecast';
import type { Computed, RelStat } from '../model/types';
import { round1 } from '../model/velocity';
import { usePlanHistory } from '../state/burndown';
import { usePlan } from '../state/hooks';
import { Axis, FRAME, scale } from '../ui/chartAxis';
import { useChartWidth } from '../ui/chartWidth';
import { Segmented } from '../ui/controls';
import { Empty, SectionHead, Skeleton } from '../ui/parts';

const { H, LEFT, RIGHT, TOP, BOTTOM } = FRAME, W = 720;

/** Is a feature, not done, due after its release's date (#557)? */
const dueAfter = (C: Computed, x: RelStat, d: string) => { const g = C.gd[d]; return x.due != null && !!g && !g.done && g.due !== null && g.due > x.due };

/** A feature's own Due beside its release (#557): "Due Mar 31", late when it falls after the release's date ("Due Apr 14,
 * after the release") or the feature is late by its own dates; nothing without a Due. */
export function FeatDue({ C, x, d }: { C: Computed; x: RelStat; d: string }) {
  const g = C.gd[d]; if (!g || g.due === null) return null;
  const after = dueAfter(C, x, d), flag = grpFlagT(C, g);
  const tip = [after ? `The release is due ${fd(x.due!)}` : '', flag].filter(Boolean).join('. ');
  return <span className={'chip relp-fd' + (after || grpLate(g) ? ' late' : '')} data-tip={tip || undefined}>{`Target end ${fd(g.due)}${after ? ', after the release' : ''}`}</span>;
}

export function ReleaseForecast({ C, x }: { C: Computed; x: RelStat }) {
  const { S } = usePlan(), T = C.T, today = isoDay(T);
  const [pick, setPick] = useState<BurnUnit | null>(null), unit = pick ?? burnUnit(x.ts);
  const from = localStart(isoDay(T - weekday(T) - FC_WEEKS * 7)), log = usePlanHistory(from, 'the release forecast');
  const f = useMemo(() => (log ? forecast(x.ids, S.items, log.rows, today, unit, localStart, log.base) : null), [log, x.ids, S.items, today, unit]);
  const due = x.due ?? null, u = UNIT_NAME[unit];
  const shown = f ? charted(f) : [];
  return <section className="vel relfc" aria-labelledby="relfc-h">
    <SectionHead className="vel-hd" title="Forecast" headingId="relfc-h">
      <Segmented id="relfc-unit" aria-label="Count" attr="data-unit" value={unit} onPick={setPick} choices={[{ v: 'sp', label: 'Story points' }, { v: 'count', label: 'Tasks' }]} />
    </SectionHead>
    {!f ? <Skeleton label="Loading the plan's history" /> : !x.ts.length ? <p className="hint">Assign tasks to this release to forecast it.</p>
      : f.finish === null || !shown.length ? <Empty icon="chart" id="relfc-sum">{say(f.points.at(-1)!.remaining, f.pace, null, due, u)}</Empty> : <>
      <p className="vel-sum" id="relfc-sum">{say(f.points.at(-1)!.remaining, f.pace, f.finish, due, u)}</p>
      <FcChart f={f} shown={shown} fin={dayNum(f.finish)!} due={due !== null && due >= dayNum(shown[0]!.at)! ? due : null} T={T} />
      <p className="hint vel-note">{`The pace is the ${u} this release finished over the last ${PACE_WEEKS} whole weeks; work added or removed since counts as it is now.`}</p>
    </>}
    <LateFeats C={C} x={x} />
  </section>;
}

/** The release's features due after its date (#557), each with its Due: work planned to land too late for it. */
function LateFeats({ C, x }: { C: Computed; x: RelStat }) {
  const late = x.feats.filter(d => dueAfter(C, x, d));
  if (!late.length) return null;
  const when = fd(x.due!);
  return <p className="dsay relfc-fd" id="relfc-fd"><b className="ltc">{late.length === 1 ? `A feature's target end is after the release date, ${when}:` : `${late.length} features have a target end after the release date, ${when}:`}</b>
    {late.map(d => <span key={d} className="relfc-f">{`${C.lbl[d] ?? ''} ${C.map[d]?.name || 'Untitled'}`.trim()}<FeatDue C={C} x={x} d={d} /></span>)}</p>;
}

/** "12 SP left, about 3 SP a week: finishing around Apr 28, 9 days after the due date." */
function say(left: number, pace: number, finish: string | null, due: number | null, u: string): string {
  if (!left) return 'Nothing left: every task in this release is done.';
  const p = `${round1(left)} ${u} left, about ${round1(pace)} ${u} a week`;
  if (!finish) return `${round1(left)} ${u} left. Not enough finished in the last ${PACE_WEEKS} weeks to forecast a date.`;
  const fin = dayNum(finish)!, d = due === null ? null : fin - due;
  return `${p}: finishing around ${fd(fin)}` + (d === null ? '.' : d > 0 ? `, ${d} ${d === 1 ? 'day' : 'days'} after the due date.` : ', by the due date.');
}

/** The chart of `shown`, the weeks of f with work in the release (at least two), and the projection to `fin`. */
function FcChart({ f, shown, fin, due, T }: { f: Forecast; shown: readonly FcPoint[]; fin: number; due: number | null; T: number }) {
  const id = useId(), [fig, w] = useChartWidth(W, LEFT * 8), skip = f.points.length - shown.length;
  const a = dayNum(shown[0]!.at)!, b = Math.max(T, fin, due ?? T) + 3;
  const { ticks, y } = scale(Math.max(...shown.map(p => p.remaining))), x = (d: number) => LEFT + (w - LEFT - RIGHT) * (d - a) / (b - a);
  const pts = shown.map(p => [dayNum(p.at)!, p.remaining] as const), now = pts[pts.length - 1]!;
  const every = Math.max(1, Math.ceil(labelRoom(64, ...shown.map(p => p.at)) / ((w - LEFT - RIGHT) * 7 / (b - a))));
  const labels = shown.slice(0, -1).filter((_, i) => (FC_WEEKS - 1 - i - skip) % every === 0);
  return <figure className="vel-fig" ref={fig}>
    <svg className="vel-svg" id={id} width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`Remaining ${UNIT_NAME[f.unit]} per week, with the projected finish`}>
      <Axis w={w} ticks={ticks} y={y} labels={labels.map(p => ({ x: x(dayNum(p.at)!), t: monDay(p.at) }))} />
      {due !== null ? <g><line className="relfc-due" x1={x(due)} x2={x(due)} y1={TOP} y2={H - BOTTOM} /><text className="vel-ax" x={x(due) + (x(due) < LEFT * 4 ? 4 : -4)} y={TOP - 4} textAnchor={x(due) < LEFT * 4 ? 'start' : 'end'}>{`Due ${monDay(isoDay(due))}`}</text></g> : null}
      <path className="burn-left" d={pts.map(([d, v], k) => `${k ? 'L' : 'M'}${x(d)},${y(v)}`).join('')} data-tip="Remaining" data-tipat="" />
      {now[1] ? <g><path className="burn-ideal" d={`M${x(now[0])},${y(now[1])}L${x(fin)},${y(0)}`} data-tip="Projection" data-tipat="" />
        <circle className="relfc-fin" cx={x(fin)} cy={y(0)} r="4" />
        {/* Near the right edge the finish date moves down to the date row and reads leftwards, clear of the projection. */}
        {x(fin) > w - LEFT * 2 ? <text className="vel-ax" x={x(fin) + 4} y={H - 8} textAnchor="end">{monDay(isoDay(fin))}</text>
          : <text className="vel-ax" x={x(fin) + 4} y={y(0) - 6}>{monDay(isoDay(fin))}</text>}</g> : null}
    </svg>
    <figcaption className="vel-key"><span><svg className="vel-sw" viewBox="0 0 10 10" aria-hidden="true"><line className="burn-left" x1="0" y1="5" x2="10" y2="5" /></svg>Remaining</span>
      <span><svg className="vel-sw" viewBox="0 0 10 10" aria-hidden="true"><line className="burn-ideal" x1="0" y1="5" x2="10" y2="5" /></svg>Projected at the recent pace</span>
      {due !== null ? <span><svg className="vel-sw" viewBox="0 0 10 10" aria-hidden="true"><line className="relfc-due" x1="5" y1="0" x2="5" y2="10" /></svg>Due date</span> : null}</figcaption>
  </figure>;
}
