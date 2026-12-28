// Cross-plan dependencies (#380): an external that follows an item in another plan. Its status and dates come from
// that item, read on the server when the plan opens (shared/xref.ts); a link into a plan you can't view, or to an item
// that's gone, shows as broken without anything of that plan.
import { useCallback, type ReactNode } from 'react';
import { FOLLOWED_HINT, FOLLOWS, followed } from '../../../shared/xref';
import { dn, fd, XSL } from '../model/core';
import { compute } from '../model/compute';
import type { Item, Plan } from '../model/types';
import type { XrefInfo } from '../state/api';
import { useCanEdit, useStore } from '../state/hooks';
import { mutate, setXref } from '../state/store';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { PlanItemPick } from './planPick';

/** What a following external whose item is gone, or in a plan you can't view, says (#621). */
export const BROKEN = 'Broken link: the item it followed is gone, or in a plan you can\'t view.';
const say = (x: XrefInfo | undefined) => !x ? 'Linked here; it follows the item once the plan is opened again.'
  : x.state === 'ok' ? `Follows ${x.name || 'Untitled'} in ${x.plan_name}.` : BROKEN;

const useBroken = (id: string) => useStore(s => s.cur?.xrefs?.[id]?.state === 'unavailable');

/** The mark of a broken follow link (#621), in place of the external's status wherever its row shows. */
export function BrokenFlag() {
  return <Tip tip={BROKEN}><i className="chip bad xbrk"><Ico n="unlink" /><span>Broken link</span></i></Tip>;
}
/** The same mark for item id when its follow link is broken, else children (what shows of it otherwise). */
export function XrefFlag({ id, children }: { id: string; children?: ReactNode }) {
  return useBroken(id) ? <BrokenFlag /> : children;
}
/** A Grid cell the item follows from another plan, with why it can't be typed in, or that the link is broken. */
export function FollowedCell({ id, children }: { id: string; children: ReactNode }) {
  return <span className="gxref" data-tip={useBroken(id) ? BROKEN : FOLLOWED_HINT}>{children}</span>;
}


/** The followed status and dates, read only, with what it follows (in place of their fields). */
export function XrefFacts({ it }: { it: Item }) {
  const x = useStore(s => s.cur?.xrefs?.[it.id]), ok = x?.state === 'ok', day = (v: string) => (v ? fd(dn(v)!) : '–');
  const ro = (label: string, id: string, v: string) => <label className="field">{label}<input id={id} readOnly aria-readonly="true" aria-describedby="f-xref-say" value={v} /></label>;
  return <>
    <div className="two">{ro('Status', 'f-xref-st', XSL[it.status] ?? it.status)}{ro('Due date', 'f-xref-due', day(it.due))}</div>
    {it.doneOn ? <div className="two">{ro('Delivered on', 'f-xref-done', day(it.doneOn))}</div> : null}
    <p className={'hint' + (x && !ok ? ' ferr' : '')} id="f-xref-say" data-xref={x?.state ?? 'new'}>
      <Ico n={ok || !x ? 'link' : 'unlink'} />{say(x) + ' Its status and dates come from there, so they can\'t be changed here.'}</p>
  </>;
}

/** Link to an item in another plan, or unlink. */
export function XrefPicker({ it }: { it: Item }) {
  const cur = useStore(s => s.cur?.id), edit = useCanEdit(), id = it.id;
  const list = useCallback((S: Plan, plan: string) => {
    const C = compute(S);
    return [...C.order, ...C.mss, ...C.exts].filter(n => (FOLLOWS as readonly string[]).includes(n.type) && !(plan === cur && n.id === id))
      .map(n => ({ id: n.id, label: `${C.code[n.id] ? C.code[n.id] + ' ' : ''}${n.name || 'Untitled'}`, it: n }));
  }, [cur, id]);
  if (!edit) return null;
  if (it.xref) return <button className="btn sm" id="f-xref-off" onClick={() => { mutate(S => { const i = S.items.find(n => n.id === id); if (i) delete i.xref }); setXref(id, null) }}><Ico n="unlink" />Stop following</button>;
  return <div className="xref-pick" role="group" aria-label="Follow an item in another plan">
    <PlanItemPick id="f-xref" lead="Follow an item in a plan…" none="That plan has nothing to follow" list={list} onPick={(plan, x) => {
      mutate(S => { const i = S.items.find(n => n.id === id); if (i) Object.assign(i, { xref: { plan: plan.id, item: x.id }, ...followed(x.it) }) });
      setXref(id, { state: 'ok', plan_name: plan.name, name: x.it.name });
    }} />
  </div>;
}
