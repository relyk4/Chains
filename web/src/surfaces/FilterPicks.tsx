// The filter's lists that more than one menu shows, each with how many tasks it has: what tasks are (the toolbar and the
// Grid), and labels, releases and features (the toolbar and the Backlog's quick filters, #744). They set the one shared
// filter (v.flt).
import { FST, taskState } from '../model/compute';
import { labKey, planLabels } from '../model/labels';
import type { Computed, Flt, Plan } from '../model/types';
import { flip, putFlt } from '../state/flt';
import { useStore } from '../state/hooks';
import { setFlt, setHide } from '../state/store';
import { CheckRow } from '../ui/controls';

interface P { C: Computed; flt: Flt }
const inner = (l: string, n: number) => <><span className="fl1">{l}</span><span className="fc">{n}</span></>;

/** What tasks are, in the toolbar's Filter and the Grid's Default view (decision 101); Owner out only while the plan flags
 * absent owners. */
export function StatusFilter({ C, flt }: P) {
  const ooOn = useStore(s => !!s.ownerOut?.on && s.plan.S.ownerOut !== false), oo = useStore(s => s.plan.oo), c: Record<string, number> = {};
  C.order.forEach(t => { const k = taskState(C, t); c[k] = (c[k] || 0) + 1 });
  return <><p className="fh">Show tasks that are</p>
    {FST.map(([k, l]) => <CheckRow key={k} cls="fo" data-fs={k} checked={!flt.hide.includes(k)} onChange={on => setHide(k, on)} inner={<><span className={'dot ' + k}></span>{inner(l, c[k] || 0)}</>} />)}
    {ooOn ? <CheckRow cls="fo" data-fs="owner" checked={!!flt.owner} onChange={on => setFlt({ ...flt, owner: on })} inner={inner('Owner out', oo.size)} /> : null}</>;
}

/** Labels on tasks, as the filter matches them; saved ones gone from the plan stay, at 0, so they can be unticked. */
export function LabelPicks({ C, flt }: P) {
  const lc = new Map(planLabels(C.order).map(x => [labKey(x.l), x])), on = new Set((flt.labels ?? []).map(labKey));
  for (const l of flt.labels ?? []) if (l && !lc.has(labKey(l))) lc.set(labKey(l), { l, n: 0 });
  const labs = [...lc.values()].sort((a, b) => a.l.localeCompare(b.l));
  if (!labs.length) return null;
  return <><p className="fh">Label</p>
    {[...labs, { l: '', n: C.order.filter(t => !t.labels?.length).length }].map(x => <CheckRow key={x.l || '-'} cls="fo" data-flb={x.l} checked={on.has(labKey(x.l))}
      onChange={v => putFlt({ ...flt, labels: flip(flt.labels, x.l, v, labKey) })} inner={inner(x.l || 'No label', x.n)} />)}</>;
}

/** The plan's releases; a task counts in its own, or its feature's. */
export function ReleasePicks({ S, C, flt }: P & { S: Plan }) {
  const n = (id: string) => C.order.filter(t => C.relOf[t.id] === id).length;
  return <><p className="fh">Release</p>
    {[...S.releases.map(r => [r.id, r.name || 'Untitled'] as const), ['', 'No release'] as const].map(([id, l]) => <CheckRow key={id || '-'} cls="fo" data-frl={id} checked={!!flt.rels?.includes(id)}
      onChange={v => putFlt({ ...flt, rels: flip(flt.rels, id, v) })} inner={inner(l, n(id))} />)}</>;
}

/** The features that have tasks, in outline order; picked ones left with none stay, at 0, so they can be unticked. */
export function FeaturePicks({ C, flt }: P) {
  const n = new Map<string, number>(); C.order.forEach(t => { if (t.parent) n.set(t.parent, (n.get(t.parent) || 0) + 1) });
  return <><p className="fh">Feature</p>
    {C.feats.filter(f => n.has(f.id) || flt.feats?.includes(f.id)).map(f => <CheckRow key={f.id} cls="fo" data-ffe={f.id} checked={!!flt.feats?.includes(f.id)}
      onChange={v => putFlt({ ...flt, feats: flip(flt.feats, f.id, v) })} inner={inner(`${C.lbl[f.id]} ${f.name || 'Untitled'}`, n.get(f.id) ?? 0)} />)}</>;
}
