// Picking a plan, then something in it: promote an idea, a retro action's task, raise a blocker (plans you can edit), and
// following or linking an item of another plan (any plan you can see).
import { useEffect, useMemo, useState } from 'react';
import { norm } from '../model/core';
import type { Plan } from '../model/types';
import { db, type PlanMeta } from '../state/api';
import { useStore } from '../state/hooks';
import { Select } from '../ui/fields';

/** Said when the plan picked was archived or deleted meanwhile, or you lost the access it takes. */
const Gone = () => <p className="ferr" role="alert">That plan is no longer available. Pick another one.</p>;

export interface EditPlan { plans: PlanMeta[]; plan: string; gone: boolean; name: string; setPlan: (id: string) => void }
/** The plans you can edit and the one picked: `first`, else the open plan, else the first, until you pick another. When it
 * goes, plan is '' until you pick: never one you didn't. */
export function useEditPlan(first?: string | null): EditPlan {
  const plans = useStore(s => s.plans).filter(p => p.my_access !== 'view'), cur = useStore(s => s.cur?.id);
  const has = (id: string | null | undefined) => plans.some(p => p.id === id), start = (has(first) ? first : has(cur) ? cur : plans[0]?.id) ?? '';
  const [own, setPlan] = useState(start), picked = own || start, gone = !!picked && !has(picked), plan = gone ? '' : picked;
  return { plans, plan, gone, name: plans.find(p => p.id === plan)?.name ?? 'the plan', setPlan };
}
export function PlanField({ id, pick }: { id: string; pick: EditPlan }) {
  return <>
    <label className="field">Plan
      {pick.plans.length ? <Select id={id} value={pick.plan} options={pick.plans.map(p => ({ v: p.id, l: p.name }))} onChange={pick.setPlan} /> : <span className="hint">There's no plan you can edit.</span>}
    </label>
    {pick.gone ? <Gone /> : null}
  </>;
}

/** Plan `id` as it is now: S null until it is read, or err why it can't be. Never another plan's, however late its reply. */
export function usePickedPlan(id: string): { S: Plan | null; err: string } {
  const [got, setGot] = useState<{ id: string; S: Plan | null; err: string }>({ id: '', S: null, err: '' });
  useEffect(() => {
    if (!id) return;
    let live = true;
    db.get(id).then(p => {
      const S = norm(p.data); if (!S) throw new Error('that plan could not be read');
      if (live) setGot({ id, S, err: '' });
    }).catch((e: Error) => { if (live) setGot({ id, S: null, err: e.message }) });
    return () => { live = false };
  }, [id]);
  return got.id === id ? got : { S: null, err: '' };
}

/** A plan, then one of what `list` finds in it. list keeps its identity, or the plan is worked out on every render. */
export function PlanItemPick<T extends { id: string; label: string }>({ id, lead, none, list, onPick }: {
  id: string; lead: string; none: string; list: (S: Plan, plan: string) => T[]; onPick: (plan: PlanMeta, item: T) => void;
}) {
  const plans = useStore(s => s.plans), [pid, setPid] = useState(''), gone = !!pid && !plans.some(p => p.id === pid);
  const { S, err } = usePickedPlan(gone ? '' : pid), got = useMemo(() => S && list(S, pid), [S, list, pid]);
  const pick = (v: string) => { const plan = plans.find(p => p.id === pid), item = got?.find(x => x.id === v); if (plan && item) onPick(plan, item) };
  return <>
    <Select id={id + '-plan'} aria-label="Plan" value={gone ? '' : pid} options={[{ v: '', l: lead }, ...plans.map(p => ({ v: p.id, l: p.name || 'Untitled plan' }))]} onChange={setPid} />
    {got ? <Select id={id + '-item'} aria-label="Item" value="" options={[{ v: '', l: got.length ? 'Pick an item' : none }, ...got.map(x => ({ v: x.id, l: x.label }))]} onChange={pick} /> : null}
    {gone ? <Gone /> : err ? <p className="ferr" role="alert">{`Couldn't open that plan: ${err}`}</p> : null}
  </>;
}
