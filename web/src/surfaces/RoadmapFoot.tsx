// Under the High-level roadmap's chart (#571), inside the sheet that is exported and printed: the legend of what the
// chart shows, then the key dates not yet met (the decisions still needed, the releases to cut, milestones and
// external dependencies), each with its day and how far off it is. Worked out from what the chart draws
// (model/roadmapKeys.ts), so a saved Status report lists what it showed when it was made.
import { useMemo, type ReactNode } from 'react';
import { symDefault } from '../model/roadmap';
import { keyDates, legendOf, type RmKeyDate } from '../model/roadmapKeys';
import type { RmShownAll } from '../model/roadmapView';
import type { RmSymShape } from '../model/types';
import { Count } from '../ui/controls';
import { symPoints } from './RoadmapShapes';

/** A legend swatch's size in pixels: chart geometry, like the symbols it repeats. */
const SW = 14;

/** A marker's symbol in a look of the chart's (.rm-mk and its state). */
function Sym({ shape, cls }: { shape: RmSymShape; cls: string }) {
  return <svg className="rm-lgs" width={SW + 4} height={SW + 4} aria-hidden="true"><g className={'rm-mk ' + cls} transform={`translate(${SW / 2 + 2},2)`}>{symPoints(shape, SW)}</g></svg>;
}
/** A bar's status dot with its letter. */
function Dot({ rag }: { rag: 'green' | 'amber' | 'red' }) {
  const m = SW / 2 + 2;
  return <svg className="rm-lgs" width={SW + 4} height={SW + 4} aria-hidden="true"><circle className={'rm-rag ' + rag} cx={m} cy={m} r={SW / 2} /><text className="rm-ragl" x={m} y={m}>{rag[0]!.toUpperCase()}</text></svg>;
}

function Legend({ v }: { v: RmShownAll }) {
  const lg = useMemo(() => legendOf(v), [v]), items: [string, ReactNode, string][] = [];
  const NAMES = { rel: 'Release', ms: 'Milestone', ext: 'External dependency' } as const;
  for (const k of lg.kinds) items.push([k, <Sym shape={symDefault(k)} cls={'k-' + k} />, NAMES[k]]);
  if (lg.open) items.push(['dec', <Sym shape="star" cls="k-dec open" />, 'Decision needed']);
  if (lg.met) items.push(['met', <Sym shape="diamond" cls="reached" />, 'Done']);
  if (lg.late) items.push(['late', <Sym shape="diamond" cls="late" />, 'Late']);
  if (lg.rag) items.push(['g', <Dot rag="green" />, 'On track'], ['a', <Dot rag="amber" />, 'At risk'], ['r', <Dot rag="red" />, 'Late or blocked']);
  if (lg.pct) items.push(['pct', <svg className="rm-lgs rm-lgp" width={2 * SW} height={SW + 4} aria-hidden="true"><rect className="rm-lgb" y={3} width={2 * SW} height={SW - 2} /><rect className="rm-pgt" y={SW - 3} width={2 * SW} height={4} /><rect className="rm-pgd" y={SW - 3} width={SW} height={4} /></svg>, 'Work done']);
  if (lg.now) items.push(['now', <svg className="rm-lgs rm-now" width={SW + 4} height={SW + 4} aria-hidden="true"><line x1={SW / 2 + 2} x2={SW / 2 + 2} y1={0} y2={SW + 4} /></svg>, 'Time now']);
  if (!items.length) return null;
  return <ul className="rm-leg" aria-label="Legend">{items.map(([k, sw, name]) => <li key={k} data-rm-lg={k}>{sw}{name}</li>)}</ul>;
}

function KeyCol({ id, title, rows }: { id: string; title: string; rows: RmKeyDate[] }) {
  if (!rows.length) return null;
  return <section className="rm-kc" id={id} aria-labelledby={id + '-h'}>
    <h3 className="rm-kh" id={id + '-h'}>{title}<Count n={rows.length} /></h3>
    <ul className="rm-kl">{rows.map(r => <li key={r.id} className="rm-kd" data-rm-kd={r.id}>
      <span className="rm-kday">{r.day}</span>
      <span className="rm-kn">{r.label}{r.note ? <span className="rm-ks">{r.note}</span> : null}</span>
      <i className={'chip' + (r.flag === 'late' ? ' late' : r.flag === 'risk' ? ' late rk' : '')}>{r.away.charAt(0).toUpperCase() + r.away.slice(1)}</i>
    </li>)}</ul>
  </section>;
}

/** The legend and the key dates, as wide as the chart's box so they stay put while the chart scrolls sideways. */
export function RoadmapFoot({ v, width }: { v: RmShownAll; width: number }) {
  const k = useMemo(() => keyDates(v), [v]);
  return <div className="rm-foot rm-stick" style={{ width }}>
    <Legend v={v} />
    {k.decs.length || k.rels.length || k.rest.length ? <div className="rm-keys" id="rm-keys">
      <KeyCol id="rm-k-dec" title="Decisions needed" rows={k.decs} />
      <KeyCol id="rm-k-rel" title="Releases" rows={k.rels} />
      <KeyCol id="rm-k-rest" title="Milestones and dependencies" rows={k.rest} />
    </div> : null}
  </div>;
}
