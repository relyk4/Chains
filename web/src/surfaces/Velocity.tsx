// Velocity (#107), under the Capacity tab's table: the team's planned, available (after time off, #106) and completed SP for
// its last ended sprints as a bar chart drawn in plain SVG (no chart library, AGENTS.md rule 1), the same numbers as a
// table for keyboards and screen readers, the average of the last 3 and what that means for the next sprint. The
// team's PM and admins also see each person's completed against planned SP.
import { useState } from 'react';
import { AVG_OF, entered, round1, velocity } from '../model/velocity';
import { perPerson, type Sprints, type TeamVelocity } from '../state/sprints';
import { sp } from './Capacity';
import { Axis, Bands, scale, type Frame } from '../ui/chartAxis';
import { useChartWidth } from '../ui/chartWidth';
import { Ico } from '../ui/Icon';
import { Empty, SectionHead } from '../ui/parts';

const SERIES = [['planned_sp', 'Planned', 'vel-planned'], ['available_sp', 'Available', 'vel-avail'], ['completed_sp', 'Completed', 'vel-done']] as const;
// The chart is drawn at its box's width in pixels, so its text stays the small-text size on a phone: margins for the
// scale and the sprint names. W is the width before the first measure.
const W = 640, FRAME: Frame = { H: 220, LEFT: 36, RIGHT: 0, TOP: 8, BOTTOM: 28 }, { H, LEFT } = FRAME;

export function Velocity({ list, today }: { list: Sprints; today: string }) {
  const v = velocity(list.sprints, today), people = perPerson.use(), [asTable, setAsTable] = useState(false);
  if (v.average === null) return <section className="vel" aria-labelledby="vel-h"><SectionHead className="vel-hd" title="Velocity" headingId="vel-h" />
    <Empty id="vel-none" icon="chart">Velocity shows once a sprint has ended and its completed SP are in.</Empty></section>;
  const next = v.next, over = v.over === 1 ? 'sprint' : `${v.over} sprints`;
  return <section className="vel" aria-labelledby="vel-h">
    <SectionHead className="vel-hd" title="Velocity" headingId="vel-h">
      <div className="seg" role="group" aria-label="Show velocity as">
        <button className="btn sm" id="vel-chart-btn" aria-pressed={!asTable} onClick={() => setAsTable(false)}><Ico n="gantt" />Chart</button>
        <button className="btn sm" id="vel-table-btn" aria-pressed={asTable} onClick={() => setAsTable(true)}><Ico n="grid" />Table</button>
      </div>
    </SectionHead>
    <p className="vel-sum" id="vel-avg">Average velocity: <b>{v.average} SP</b> a sprint over the last {over}{v.ratio !== null ? `, ${Math.round(v.ratio * 100)}% of the SP available after time off` : ''}.</p>
    {next ? <p className="vel-sum vel-next" id="vel-next">Based on the last {over}, the team completes about {v.average} SP. {next.name}, {v.current ? 'the sprint in progress' : 'the next sprint'}, has {next.totals.available_sp} SP available after time off
      {next.totals.planned_sp > v.average ? <>, and <b className="vel-over">{next.totals.planned_sp} SP planned</b></> : null}.</p> : null}
    {asTable ? <VelTable shown={v.shown} /> : <Chart shown={v.shown} />}
    <p className="hint vel-note">The last {v.shown.length} ended {v.shown.length === 1 ? 'sprint' : 'sprints'}; the average is over the last {AVG_OF} with completed SP entered.</p>
    {people ? <PerPerson data={people} /> : null}
  </section>;
}

type Shown = Sprints['sprints'];

function Chart({ shown }: { shown: Shown }) {
  const [fig, w] = useChartWidth(W, LEFT * 8);
  const { ticks, y } = scale(Math.max(...shown.flatMap(s => SERIES.map(([k]) => s.totals[k]))), FRAME);
  return <figure className="vel-fig" ref={fig}>
    <svg className="vel-svg" id="vel-chart" width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`Planned, available and completed SP for the last ${shown.length} sprints. Use Table for the numbers.`}>
      <Axis w={w} ticks={ticks} y={y} labels={[]} f={FRAME} />
      <Bands w={w} f={FRAME} items={shown.map(s => ({ key: s.start, name: s.name, s }))} draw={({ s }, mid, band) => {
        const bar = Math.max(2, Math.min(18, (band - 12) / 3)), x0 = mid - bar * 1.5, done = entered(s);
        return <g data-sprint={s.name} data-entered={done ? undefined : 'no'}>
          {SERIES.map(([k, l, c], j) => k === 'completed_sp' && !done
            ? <text key={k} className="vel-ax vel-na" x={x0 + j * bar + bar / 2} y={y(0) - 4} textAnchor="middle" data-tip={`${s.name}: completed SP not entered yet`}>?</text>
            : <rect key={k} className={c} x={x0 + j * bar} y={y(s.totals[k])} width={Math.max(0, bar - 2)} height={y(0) - y(s.totals[k])} data-k={k} data-tip={`${s.name}: ${l} ${s.totals[k]} SP`} />)}
        </g>;
      }} />
    </svg>
    <figcaption className="vel-key">{SERIES.map(([k, l, c]) => <span key={k}><svg className="vel-sw" viewBox="0 0 10 10" aria-hidden="true"><rect className={c} width="10" height="10" rx="2" /></svg>{l}</span>)}
      {shown.some(s => !entered(s)) ? <span><b className="vel-na">?</b> Completed SP not entered yet</span> : null}</figcaption>
  </figure>;
}

function VelTable({ shown }: { shown: Shown }) {
  return <div className="cap-scroll"><table className="cap-t vel-t cal-stack" id="vel-table" aria-label="Planned, available and completed SP per sprint">
    <thead><tr><th scope="col" className="cap-who">Sprint</th>{SERIES.map(([k, l]) => <th key={k} scope="col">{l} SP</th>)}</tr></thead>
    <tbody>{shown.map(s => <tr key={s.start}><th scope="row" className="cap-who">{s.name}</th>{SERIES.map(([k, l]) => <td key={k} data-l={l} data-tip={`${l} SP`}>{k === 'completed_sp' && !entered(s) ? <span className="muted">Not entered yet</span> : s.totals[k]}</td>)}</tr>)}</tbody>
  </table></div>;
}

/** Each person's completed of planned SP per sprint, and their totals. PMs and admins only (the server checks). */
function PerPerson({ data }: { data: TeamVelocity }) {
  return <>
    <h4 className="vel-h4" id="vel-pp-h">Per person</h4>
    <p className="hint">Completed of planned SP. Only the team's PM and admins see this.</p>
    <div className="cap-scroll"><table className="cap-t vel-pp cal-stack" id="vel-people" aria-labelledby="vel-pp-h">
      <thead><tr><th scope="col" className="cap-who">Person</th>{data.sprints.map(s => <th key={s.id} scope="col">{s.name}</th>)}<th scope="col">Total</th></tr></thead>
      <tbody>{data.people.map(p => {
        const done = p.sprints.reduce((n, x) => n + (x.completed_sp ?? 0), 0), plan = p.sprints.reduce((n, x) => n + (x.planned_sp ?? 0), 0);
        return <tr key={p.person_id} data-person={p.person_id}>
          <th scope="row" className="cap-who"><span className="cap-nm" data-tip={p.name} data-tipcut>{p.name}</span></th>
          {p.sprints.map((x, i) => <td key={data.sprints[i]!.id} data-l={data.sprints[i]!.name} data-tip={x.counted ? undefined : 'Not counted in the team\'s velocity'}
            className={[x.completed_sp !== null && x.planned_sp !== null && x.completed_sp < x.planned_sp && 'vel-under', !x.counted && 'cap-nc'].filter(Boolean).join(' ') || undefined}>{sp(x.completed_sp)} / {sp(x.planned_sp)}</td>)}
          <td data-l="Total">{round1(done)} / {round1(plan)}</td>
        </tr>;
      })}</tbody>
    </table></div>
  </>;
}
