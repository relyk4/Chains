// Cross-plan dependencies (#380): an external that follows an item in another plan. Its status and dates come from
// that item, read on the server when the plan opens (shared/xref.ts); a link into a plan you can't view, or to an item
// that's gone, shows as broken without anything of that plan.
import { useState, type ReactNode } from 'react';
import { FOLLOWED_HINT, FOLLOWS, followed } from '../../../shared/xref';
import { dn, fd, norm, XSL } from '../model/core';
import { compute } from '../model/compute';
import type { Item } from '../model/types';
import { db, type XrefInfo } from '../state/api';
import { useCanEdit, useStore } from '../state/hooks';
import { mutate, setXref } from '../state/store';
import { Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';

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
    <div className="two">{ro('Status', 'f-xref-st', XSL[it.status] ?? it.status)}{ro('Expected date', 'f-xref-due', day(it.due))}</div>
    {it.doneOn ? <div className="two">{ro('Delivered on', 'f-xref-done', day(it.doneOn))}</div> : null}
    <p className={'hint' + (x && !ok ? ' ferr' : '')} id="f-xref-say" data-xref={x?.state ?? 'new'}>
      <Ico n={ok || !x ? 'link' : 'unlink'} />{say(x) + ' Its status and dates come from there, so they can\'t be changed here.'}</p>
  </>;
}

interface Pick { id: string; label: string; it: Item }

/** Link to an item in another plan, or unlink. */
export function XrefPicker({ it }: { it: Item }) {
  const plans = useStore(s => s.plans), cur = useStore(s => s.cur?.id), edit = useCanEdit();
  const [pid, setPid] = useState(''), [got, setGot] = useState<Pick[] | null>(null), [err, setErr] = useState('');
  if (!edit) return null;
  if (it.xref) return <button className="btn sm" id="f-xref-off" onClick={() => { const id = it.id; mutate(S => { const i = S.items.find(n => n.id === id); if (i) delete i.xref }); setXref(id, null) }}><Ico n="unlink" />Stop following</button>;
  const pick = (id: string) => {
    setPid(id); setGot(null); setErr('');
    if (!id) return;
    db.get(id).then(p => {
      const S = norm(p.data); if (!S) throw new Error('that plan could not be read');
      const C = compute(S);
      setGot([...C.order, ...C.mss, ...C.exts].filter(n => (FOLLOWS as readonly string[]).includes(n.type) && !(id === cur && n.id === it.id))
        .map(n => ({ id: n.id, label: `${C.code[n.id] ? C.code[n.id] + ' ' : ''}${n.name || 'Untitled'}`, it: n })));
    }).catch((e: Error) => setErr('Couldn\'t open that plan: ' + e.message));
  };
  const link = (item: string) => {
    const t = got?.find(x => x.id === item), plan = plans.find(p => p.id === pid);
    if (!t || !plan) return;
    const id = it.id, f = followed(t.it);
    mutate(S => { const i = S.items.find(n => n.id === id); if (i) Object.assign(i, { xref: { plan: pid, item }, ...f }) });
    setXref(id, { state: 'ok', plan_name: plan.name, name: t.it.name });
    setPid(''); setGot(null);
  };
  return <div className="xref-pick" role="group" aria-label="Follow an item in another plan">
    <Select id="f-xref-plan" aria-label="Plan" value={pid} options={[{ v: '', l: 'Follow an item in a plan…' }, ...plans.map(p => ({ v: p.id, l: p.name || 'Untitled plan' }))]} onChange={pick} />
    {got ? <Select id="f-xref-item" aria-label="Item" value="" options={[{ v: '', l: got.length ? 'Pick an item' : 'That plan has nothing to follow' }, ...got.map(x => ({ v: x.id, l: x.label }))]} onChange={v => { if (v) link(v) }} /> : null}
    {err ? <p className="ferr" role="alert">{err}</p> : null}
  </div>;
}
