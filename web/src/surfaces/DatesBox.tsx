// The editor's Dates box (#562): Target and Actual columns by Start and End rows, each actual date's offset from its
// target as a chip, then the dates' summary. A task's four dates are fields; an objective's or feature's Actual is
// worked out from its tasks and only shown. Under 900px it stacks, each field labelled in full (editor.css, .dts).
import type { ReactNode } from 'react';
import { dn, fd } from '../model/core';
import { GRP_ORDER, grpEnd, isGrp, setGrpDate } from '../model/grpDates';
import { itemDateWhy, offBy, offTxt } from '../model/taskDates';
import { today } from '../../../shared/dates';
import type { Computed, Item, Plan } from '../model/types';
import { DateIn, DateSay } from './edparts';

type Df = 'startBy' | 'due' | 'startedOn' | 'doneOn';
const WORD: Record<Df, string> = { startBy: 'Target start', due: 'Target end', startedOn: 'Actual start', doneOn: 'Actual end' };

/** How far an actual date is off its target, as a chip under it: late in the late colour, early or on time in the done
 * one; nothing when either date is missing. */
const off = (d: number | null, k: 'start' | 'end') => d === null ? null : <i className={'chip dts-off ' + (d > 0 ? 'late' : 'ok')} data-off={k}>{offTxt(d)}</i>;

export function DatesBox({ C, it }: { C: Computed; it: Item }) {
  const g = isGrp(it) ? C.gd[it.id] : undefined, id = it.id;
  const set = (f: Df) => (S: Plan, v: string) => { const o = S.items.find(x => x.id === id); if (!o) return; if (g && (f === 'startBy' || f === 'due')) setGrpDate(o, f, v); else o[f] = v };
  const field = (f: Df, cls: string, x: { min?: string; max?: string; placeholder?: string } = {}, chip: ReactNode = null) => <div className={'dts-f ' + cls}>
    <DateIn label={<span className="vh">{WORD[f]}</span>} id={'f-' + f} data-f={f} value={it[f]} set={set(f)} outside={g ? GRP_ORDER : undefined}
      check={g ? undefined : v => itemDateWhy(it, f, v, today())} {...x} />{chip}</div>;
  const shown = (f: 'startedOn' | 'doneOn', cls: string, v: ReactNode, chip: ReactNode) => <div className={'dts-f field ' + cls}>
    <label className="vh" htmlFor={'f-' + f}>{WORD[f]}</label><output id={'f-' + f} className="dts-ro">{v}</output>{chip}</div>;
  const sb = dn(it.startBy), due = dn(it.due), as = g ? g.afrom : dn(it.startedOn), ae = g ? g.ato : dn(it.doneOn);
  const os = off(offBy(as, sb), 'start'), oe = off(offBy(ae, due), 'end');
  return <>
    <div className="dts" role="group" aria-labelledby="f-dates">
      <span className="dts-c" id="f-dates">Dates</span><span className="dts-h dts-th" aria-hidden="true">Target</span><span className="dts-h dts-ah" aria-hidden="true">Actual</span>
      <span className="dts-r dts-rs" aria-hidden="true">Start</span><span className="dts-r dts-re" aria-hidden="true">End</span>
      {field('startBy', 'dts-ts', g ? { max: it.due || undefined } : {})}
      {field('due', 'dts-te', g ? { min: it.startBy || undefined } : {})}
      {g ? shown('startedOn', 'dts-as', g.afrom !== null ? fd(g.afrom) : <span className="muted">Not started</span>, os) : field('startedOn', 'dts-as', { placeholder: 'Not started' }, os)}
      {g ? shown('doneOn', 'dts-ae', grpEnd(g) || <span className="muted">{g.afrom !== null ? 'Not done yet' : 'Not started'}</span>, oe) : field('doneOn', 'dts-ae', { placeholder: 'Not done yet' }, oe)}
    </div>
    <p className="hint">{g ? 'Target: when you plan to start and finish. Actual: worked out from its tasks, from the first one started to the last one done.'
      : 'Target: when you plan to start and finish. Actual: filled in when the status moves to In progress and Done; you can correct it.'}</p>
    <DateSay C={C} it={it} />
  </>;
}
