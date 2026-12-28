// What a worked-out Grid cell opens (#565, decision 253): the items or fields its value comes from, each changed the way the item
// editor changes it, so the cell itself stays worked out. Every change shows in the Grid behind while this stays open.
import { useRef, type ReactNode } from 'react';
import * as PO from '@radix-ui/react-popover';
import { pl, spWhy, XS } from '../model/core';
import { MAX_SP } from '../../../shared/plan';
import { heldBy, isBlocked, tasksUnder } from '../model/compute';
import { cfText, cfParse, cfWhy, setCustom } from '../model/fields';
import { gcol } from '../model/gridCols';
import { grpActTxt } from '../model/grpDates';
import { scoreOf, SP_SRC } from '../model/score';
import { spSum } from '../model/sp';
import { statuses, stOf } from '../model/statuses';
import { itemDateWhy } from '../model/taskDates';
import { hrsWhy, isTime, leftOf, MAX_HRS, rollup, sumTxt, TIME_LBL } from '../model/time';
import type { Computed, Item, Plan } from '../model/types';
import { FACTORS } from '../../../shared/score';
import { today } from '../../../shared/dates';
import { groupSteps, shiftSteps } from '../state/items';
import { useRaidFlag } from '../state/raid';
import { mutate, store, toast } from '../state/store';
import { NumberField, Select } from '../ui/fields';
import { inFlow, usePopClass } from '../ui/menus';
import { bulkStatus } from './Bulk';
import { Checklist } from './Checklist';
import { openCal } from './Editor';
import { DateIn, DateSay, heldTxt, J, lateTxt, linkWarn, nameOf } from './edparts';
import { putCell } from '../state/cells';
import { F, itm, setStatus } from './ItemEditor';

type P = { S: Plan; C: Computed; it: Item; k: string; close: () => void };

/** One source: its ID and name, and its field. */
function Src({ C, it, children }: { C: Computed; it: Item; children: ReactNode }) {
  return <div className="gsp-r"><span className="gsp-n" data-tip={it.name} data-tipcut=""><span className="gcd">{C.lbl[it.id]}</span>{it.name || 'Untitled'}</span>{children}</div>;
}
const taskOpts = (S: Plan) => statuses(S).map(s => ({ v: s.id, l: s.name }));
function StatusSel({ S, C, it }: { S: Plan; C: Computed; it: Item }) {
  return <Select className="sm" data-src={it.id} aria-label={`Status of ${nameOf(C, it.id)}`} value={it.type === 'task' ? stOf(statuses(S), it).id : it.status} onChange={v => setStatus(it.id, v)}
    options={it.type === 'task' ? taskOpts(S) : it.type === 'ext' ? XS.map(([v, l]) => ({ v, l })) : [{ v: 'todo', l: 'Automatic' }, { v: 'done', l: 'Reached' }]} />;
}

function StatusSrc({ S, C, ts }: P & { ts: Item[] }) {
  const open = ts.filter(t => t.status !== 'done');
  return <>
    <label className="field">Set all open tasks to…<Select id="gs-all" value="" options={[{ v: '', l: open.length ? 'Pick a status' : 'No open tasks' }, ...open.length ? taskOpts(S) : []]} onChange={v => { if (v) bulkStatus(open.map(t => t.id), v) }} /></label>
    <div className="gsp-l">{ts.map(t => <Src key={t.id} C={C} it={t}><StatusSel S={S} C={C} it={t} /></Src>)}</div>
  </>;
}
function DateSrc({ C, it, ts, k }: P & { ts: Item[] }) {
  const f = k as 'startedOn' | 'doneOn', g = C.gd[it.id];
  return <>{g ? <p className="hint">{grpActTxt(g)}</p> : null}
    <div className="gsp-l">{ts.map(t => <Src key={t.id} C={C} it={t}><DateIn label={<span className="vh">{`${gcol(store.get().plan.S, f)!.l} of ${nameOf(C, t.id)}`}</span>} id={`gs-${f}-${t.id}`} value={t[f]} set={(S, v) => { itm(S, t.id)![f] = v }} check={v => itemDateWhy(t, f, v, today())} onRefuse={toast} /></Src>)}</div>
  </>;
}
function NumSrc({ C, it, ts, k }: P & { ts: Item[] }) {
  const sp = k === 'sp', word = isTime(k) ? TIME_LBL[k] : 'Story points';
  return <>
    <div className="gsp-l">{ts.map(t => { const v = isTime(k) ? t[k] : t.sp, l = k === 'left' ? leftOf(t) : undefined;
      return <Src key={t.id} C={C} it={t}><NumberField data-src={t.id} aria-label={`${word} of ${nameOf(C, t.id)}`} min={0} max={sp ? MAX_SP : MAX_HRS} check={x => isTime(k) ? hrsWhy(k, x) : spWhy(x)} onRefuse={toast} step={0.5} value={v === undefined ? '' : String(v)} placeholder={l === undefined ? 'None' : String(l)} onCommit={x => putCell(t.id, k, x)} /></Src> })}</div>
    <p className="gsp-t" role="status">{sp ? `Total ${pl(spSum(C, it) ?? 0, 'story point')}` : sumTxt(rollup(C, it)) || 'No hours yet'}</p>
  </>;
}
function StepSrc({ C, it, ts }: P & { ts: Item[] }) {
  const [a, b] = groupSteps(C, it)!, ids = ts.map(t => t.id);
  return <>
    <p className="hint">{`Its ${ts.length === 1 ? 'task runs' : `${ts.length} tasks run`} ${a === b ? `at step ${a}` : `steps ${a} to ${b}`}. Moving it moves them together; one that waits on something else stops at its earliest step.`}</p>
    <div className="btns"><button className="btn sm" data-shift="-1" disabled={a <= 1} onClick={() => shiftSteps(ids, -1)}>1 step earlier</button><button className="btn sm" data-shift="1" onClick={() => shiftSteps(ids, 1)}>1 step later</button></div>
  </>;
}

/** A score's inputs: each factor's or weight's field on this task. */
function ScoreSrc({ S, it, close }: P) {
  const c = S.score, name = (src: string) => src === SP_SRC ? 'Story points' : S.fields?.find(f => f.id === src)?.name;
  const setup = <button className="lnk inl" onClick={() => { close(); openCal(null) }}>Plan settings</button>;
  if (!c) return <p className="hint">{'Pick how tasks are scored in '}{setup}{'.'}</p>;
  const ins = c.model === 'custom' ? Object.entries(c.w ?? {}).map(([src, w]) => ({ src, l: name(src) ?? '', say: `× ${w}` })) : FACTORS[c.model].map(f => ({ src: c.f?.[f.k] ?? '', l: f.l, say: f.hint }));
  const n = scoreOf(S, it), lost = ins.filter(x => !x.src || !name(x.src));
  return <>
    {ins.filter(x => !lost.includes(x)).map(x => { const f = S.fields?.find(f => f.id === x.src), v = f ? cfText(it, f) : it.sp === undefined ? '' : String(it.sp);
      return <label key={x.src + x.l} className="field">{x.l}<NumberField data-src={x.src} value={v} placeholder="Not set" min={f ? undefined : 0} max={f ? undefined : MAX_SP} check={t => f ? (cfParse(f, t) === null ? cfWhy(f) : '') : spWhy(t)} onRefuse={toast} step={f ? 1 : 0.5} onCommit={t => { if (!f) { putCell(it.id, 'sp', t); return } const p = cfParse(f, t); if (p !== null) mutate(S => { setCustom(itm(S, it.id)!, f.id, p) }) }} /><span className="hint">{f && name(x.src) !== x.l ? `${x.say}. From the field ${f.name}` : !f && x.l !== 'Story points' ? `${x.say}. From its story points` : x.say}</span></label> })}
    {lost.length || !ins.length ? <p className="hint">{lost.length ? `${lost.map(x => x.l).join(', ')}: no field picked. ` : 'No field counts yet. '}{'Pick '}{lost.length === 1 ? 'one' : 'them'}{' in '}{setup}{'.'}</p> : null}
    <p className="gsp-t" role="status">{n === null ? 'No score yet: it needs a number in each field' : `Score ${n}`}</p>
  </>;
}

/** Why an item is flagged, and what clears it: its status and blocker, its dates, or the items that hold it up. */
function FlagSrc({ S, C, it, close }: P) {
  const id = it.id, rf = useRaidFlag(id), oot = store.get().plan.oo.get(id), done = C.done(id), task = it.type === 'task', grp = it.type === 'obj' || it.type === 'feat';
  const held = done ? [] : heldBy(C, id).filter(d => d !== id), late = lateTxt(C, id), why = [...heldTxt(C, held), ...late], warn = linkWarn(C, id);
  const f = C.df[id] ?? {}, g = C.gd[id], flagged = isBlocked(it) || why.length || warn || oot || rf || f.od || f.ls || f.rk || g?.od || g?.run || g?.rk?.length;
  const due = <DateIn label="Target end" id="gs-due" value={it.due} set={(S, v) => { itm(S, id)!.due = v }} check={v => itemDateWhy(it, 'due', v, today())} onRefuse={toast} />;
  return <>
    {flagged ? null : <p className="hint">Nothing is flagged on this item.</p>}
    <DateSay C={C} it={it} />
    {/* A name opens that item, so this closes first. */}
    {why.length ? <p className="dsay" onClickCapture={e => { if ((e.target as Element).closest('[data-go]')) close() }}>{J(why.slice(1))}</p> : null}
    {warn ? <p className="dsay">{warn}</p> : null}
    {oot ? <p className="dsay">{oot}</p> : null}{rf ? <p className="dsay">On the Risks &amp; issues list.</p> : null}
    {grp || it.xref ? null : <label className="field">Status<StatusSel S={S} C={C} it={it} /></label>}
    {task && it.status === 'blocked' ? <label className="field">External blocker<F it={it} f="blocker" id="gs-blocker" placeholder="Outside this plan" /></label> : null}
    {!grp && !it.xref ? due : null}
  </>;
}

function Body(p: P) {
  const { C, it, k } = p;
  if (k === 'check') return <Checklist it={it} add="gs-ckadd" />;
  if (k === 'flags') return <FlagSrc {...p} />;
  if (k === 'score') return <ScoreSrc {...p} />;
  const ts = tasksUnder(C, it);
  if (!ts.length) return <p className="hint">It has no tasks yet. This comes from them once it does.</p>;
  return k === 'status' ? <StatusSrc {...p} ts={ts} /> : k === 'step' ? <StepSrc {...p} ts={ts} /> : k === 'startedOn' || k === 'doneOn' ? <DateSrc {...p} ts={ts} /> : <NumSrc {...p} ts={ts} />;
}

/** The popover under the cell. Esc closes it and gives focus back to the Grid, as a press outside does. */
export function SourcePop({ close, ...p }: P) {
  const cls = usePopClass('menu gsp'), cell = useRef<HTMLSpanElement>(null);
  return <PO.Root open onOpenChange={o => { if (!o) close() }}>
    {/* It covers the cell: a press on it, such as a double click's second, leaves this open. */}
    <PO.Anchor asChild><span ref={cell} className="gsp-a" onMouseDown={e => e.preventDefault()} /></PO.Anchor>
    <PO.Portal><PO.Content id="gsp" className={cls} side="bottom" align="start" sideOffset={2} collisionPadding={8} style={inFlow('popover')} aria-labelledby="gsp-h" onCloseAutoFocus={e => e.preventDefault()} onPointerDownOutside={e => {
      if (cell.current?.contains(e.target as Node)) { e.preventDefault(); return }
      // A field takes what was typed, or says why not, as it loses focus: before it goes with the popover.
      if (document.activeElement?.closest('#gsp')) (document.activeElement as HTMLElement).blur();
    }}>
      <h2 id="gsp-h">{`${gcol(p.S, p.k)?.l}: ${nameOf(p.C, p.it.id)}`}</h2>
      <Body {...p} close={close} />
    </PO.Content></PO.Portal>
  </PO.Root>;
}
