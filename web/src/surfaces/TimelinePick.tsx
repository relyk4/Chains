// The timeline's task pickers (#564): a click on a milestone or external there lists the plan's tasks by feature, to
// tick the ones a milestone requires or an external holds up. Every tick is one plan edit on the real link.
import * as PO from '@radix-ui/react-popover';
import { Fragment, useMemo, useState } from 'react';
import { pl } from '../model/core';
import { markLocked, markTasks, markWhy, setMark, type MarkTask } from '../model/tlPick';
import type { Computed, Item, View } from '../model/types';
import { cell } from '../state/cell';
import { useCanEdit, usePlan, useStore } from '../state/hooks';
import { mutate, store, VIEW_ONLY } from '../state/store';
import { CheckRow, IconButton, Segmented } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { inFlow, POP_PAD } from '../ui/menus';
import { openItem } from './QuickEdit';

/** The open picker: its milestone or external, the plan and view it was opened in (leaving either closes it). */
const picking = cell<{ id: string; plan: string | undefined; view: View } | null>(null);
/** Opens the picker of a milestone or external on the timeline, or closes it when it is the open one. */
export function pickMark(id: string) {
  const s = store.get(); picking.set(picking.get()?.id === id ? null : { id, plan: s.cur?.id, view: s.v.view });
}
const markEl = (id: string) => [...document.querySelectorAll<HTMLElement>(`.tlp .tmk[data-id="${id}"]`)].find(e => !e.closest('[hidden]'));

/** Scrolls the list to its first connected task when that is out of sight. */
function showFirst(list: HTMLElement) {
  const on = list.querySelector('[data-ptask][aria-checked=true]'), b = list.getBoundingClientRect(), r = on?.getBoundingClientRect();
  if (r && r.bottom > b.bottom) list.scrollTop += r.top - b.top - b.height / 3;
}

/** Tasks listed at once, connected ones always among them, and how many there are before a search box helps. */
const SHOW = 200, SEARCH = 12;
const ENDS = [{ v: 'FS', label: 'Start', tip: 'The task can\'t start until it\'s delivered' }, { v: 'FF', label: 'Finish', tip: 'The task can\'t finish until it\'s delivered' }] as const;

export function TimelinePick() {
  const at = picking.use(), { C } = usePlan(), view = useStore(s => s.v.view), plan = useStore(s => s.cur?.id);
  const m = at && at.view === view && at.plan === plan ? C.map[at.id] : undefined, id = m?.id;
  const vref = useMemo(() => ({ current: { getBoundingClientRect: () => (id && markEl(id)?.getBoundingClientRect()) || new DOMRect() } }), [id]);
  return <PO.Root open={!!m} onOpenChange={o => { if (!o) picking.set(null) }}>
    <PO.Anchor virtualRef={vref} />
    <PO.Portal>
      {m ? <PO.Content key={m.id} id="tlpk" className="menu qe tlpk" aria-labelledby="tlpk-h" tabIndex={-1} side="bottom" align="start" sideOffset={6} collisionPadding={POP_PAD} sticky="always" style={inFlow('popover')}
        onOpenAutoFocus={e => { e.preventDefault(); const b = e.currentTarget as HTMLElement; b.focus(); requestAnimationFrame(() => showFirst(b.querySelector('.pick')!)) }}
        // A press on its own marker is that marker's click, which closes it.
        onPointerDownOutside={e => { if ((e.target as Element).closest<HTMLElement>('.tmk')?.dataset.id === m.id) e.preventDefault() }}
        onCloseAutoFocus={e => { e.preventDefault(); const a = document.activeElement; if (!a || a === document.body) markEl(m.id)?.focus({ preventScroll: true }) }}>
        <Body C={C} m={m} />
      </PO.Content> : null}
    </PO.Portal>
  </PO.Root>;
}

function Body({ C, m }: { C: Computed; m: Item }) {
  const [q, setQ] = useState(''), edit = useCanEdit(), ms = m.type === 'ms', name = `${C.lbl[m.id]} ${m.name || 'Untitled'}`;
  const all = useMemo(() => C.order.map(markTasks(C, m)), [C, m]), on = all.filter(x => x.l), done = on.filter(x => C.sat(x.l!)).length;
  const ql = q.trim().toLowerCase(), hits = ql ? all.filter(x => `${C.lbl[x.t.id]} ${x.t.name}`.toLowerCase().includes(ql)) : all;
  let room = SHOW - hits.filter(x => x.l).length;
  const shown = hits.length <= SHOW ? hits : hits.filter(x => x.l || room-- > 0), by = Map.groupBy(shown, x => x.t.parent!);
  const why = edit ? markLocked(m) : VIEW_ONLY;
  return <>
    <div className="panel-hd"><h2 id="tlpk-h">{ms ? 'Achieved when these tasks are done' : 'Tasks held up until it\'s delivered'}</h2>
      <IconButton icon="panel" id="tlpk-open" label={`Open ${name}`} tip="Open in the side panel" onClick={() => { picking.set(null); openItem(m.id, { full: true, key: true }) }} />
      <IconButton icon="x" id="tlpk-x" label="Close" onClick={() => picking.set(null)} /></div>
    <p className="tlpk-s"><span className="nm">{name}</span><span id="tlpk-n" aria-live="polite">{ms ? `${done} of ${on.length} done` : pl(on.length, 'task')}</span></p>
    {why ? <p className="hint" id="tlpk-why">{why}</p> : null}
    {all.length > SEARCH ? <span className="srch"><Ico n="search" /><input id="tlpk-q" type="search" aria-label="Find a task" placeholder="Search tasks" autoComplete="off" value={q} onChange={e => setQ(e.target.value)} /></span> : null}
    <div className="pick">
      {[...by].map(([f, xs]) => <Fragment key={f}><p className="fh">{`${C.lbl[f]} ${C.map[f]!.name || 'Untitled'}`}</p>{xs.map(x => <TaskRow key={x.t.id} C={C} m={m} x={x} off={!!why} />)}</Fragment>)}
      {shown.length ? null : <p className="empty">{all.length ? 'Nothing matches.' : 'This plan has no tasks yet.'}</p>}
      {shown.length < hits.length ? <p className="hint">{`${hits.length - shown.length} more. Search to find them.`}</p> : null}
    </div>
  </>;
}
function TaskRow({ C, m, x, off }: { C: Computed; m: Item; x: MarkTask; off: boolean }) {
  const { t, l } = x, why = markWhy(C, x), no = off || !!why, end = l?.type[1] === 'F' ? 'FF' : 'FS', set = (type: 'FS' | 'FF' | null) => mutate(S => setMark(S, m, t.id, type));
  return <div className="tlpk-r">
    <CheckRow cls={'pk' + (no ? ' off' : '')} data-ptask={t.id} checked={!!l} disabled={no} onChange={v => set(v ? 'FS' : null)}
      inner={<><span className="cd">{C.lbl[t.id]}</span><span className="nm">{t.name || 'Untitled'}</span>{why ? <em>{why}</em> : null}</>} />
    {!l || m.type === 'ms' ? null : no ? <em>{end === 'FF' ? 'Finish' : 'Start'}</em>
      : <Segmented aria-label={`What ${C.lbl[t.id]} can't do until ${C.lbl[m.id]} is delivered`} attr="data-pend" value={end} choices={ENDS} onPick={v => { if (v !== end) set(v) }} />}
  </div>;
}
