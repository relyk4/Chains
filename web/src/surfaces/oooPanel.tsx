// The Calendar's people panel (#191, #209, #223), shared by its Month, Week and Year views: each person's colour and time
// off in the days shown, with a button hiding or showing them, then the types shown.
import { useState, type ReactNode } from 'react';
import type { DayType } from '../../../shared/timeoff';
import { whoColor } from '../model/compute';
import type { CalData } from '../state/ooo';
import { K, LS } from '../state/prefs';
import { CheckRow } from '../ui/controls';
import { TYPE_NAME } from './oooTypes';

export type Show = Record<'hol' | DayType, boolean>;

/** A choice kept as JSON in this browser, or `d` when it's missing or damaged. */
export const stored = <T,>(k: string, d: T): T => { try { return (JSON.parse(LS.get(k) ?? 'null') as T | null) ?? d } catch { return d } };

/** Who is hidden, and whether holidays and each type show; remembered per person in this browser. */
export function usePanel(meId: number) {
  const [hidden, setHidden] = useState<number[]>(() => stored(K.oooHide(meId), []));
  const [show, setShow] = useState<Show>(() => ({ hol: true, pto: true, holiday: true, ooo: true, ...stored(K.oooShow(meId), {}) }));
  const hide = (ids: number[]) => { setHidden(ids); LS.set(K.oooHide(meId), JSON.stringify(ids)) };
  const setShown = (s: Show) => { setShow(s); LS.set(K.oooShow(meId), JSON.stringify(s)) };
  return { hidden, show, hide, setShown };
}

/** sum: a person's time off as the panel shows it, and as it's read out ("3 days off this month"); pre: the ids' prefix;
 * children: the view's own choices, below. */
export function PeoplePanel({ data, meId, panel: { hidden, show, hide, setShown }, heading, sum, pre, children }: {
  data: CalData; meId: number; panel: ReturnType<typeof usePanel>; heading: string; sum: (pid: number) => { text: string; say: string }; pre: 'om' | 'wk'; children?: ReactNode;
}) {
  return <aside className="om-side" aria-label="People and what to show">
    <h4 className="om-h">{heading}</h4>
    <ul className="om-people" id={pre + '-people'}>{data.people.map(p => {
      const off = hidden.includes(p.id), { text, say } = sum(p.id);
      return <li key={p.id}><button className={'om-p' + (off ? ' off' : '')} data-person={p.id} aria-pressed={!off}
        aria-label={`${p.name}${p.id === meId ? ' (you)' : ''}, ${say}, ${off ? 'hidden' : 'shown'}`}
        onClick={() => hide(off ? hidden.filter(x => x !== p.id) : [...hidden, p.id])}>
        <span className="who-dot" style={{ background: whoColor(p.id) }}></span>
        <span className="om-pn">{p.name}{p.id === meId ? <span className="ooo-you"> (you)</span> : null}</span>
        <span className="om-pd">{text}</span>
      </button></li>;
    })}</ul>
    <h4 className="om-h">Show</h4>
    <div className="om-shows">
      {(['pto', 'holiday', 'ooo'] as const).map(t => <CheckRow key={t} cls="om-show" id={`${pre}-${t}`} checked={show[t]} onChange={v => setShown({ ...show, [t]: v })} inner={<><i className={'tt-sw ' + t}></i>{t === 'ooo' ? 'OOO (part day)' : TYPE_NAME[t]}</>} />)}
      <CheckRow cls="om-show" id={pre + '-hol'} checked={show.hol} onChange={v => setShown({ ...show, hol: v })} inner={<><i className="tt-sw fed"></i>Federal holidays</>} />
    </div>
    {children}
  </aside>;
}
