// The Calendar (#101): shown in the main area instead of the plan when the sidebar's Calendar button is picked
// (view state `calendar`, never plan data); picking a plan switches back. Behind a sign-in only. Tabs (#209): Team
// (#103), Week, Month (#191), Year (#223), Time off (#210), Capacity (#105) and Workload (#411); the last one used is remembered per person in this browser.
// Time off and Capacity are PMs' and admins' (#429): members get the rest, and the server refuses them those two.
import type { KeyboardEvent } from 'react';
import { calendar, calPick, showView } from '../state/ooo';
import { sprints } from '../state/sprints';
import { people } from '../state/team';
import { setView } from '../state/store';
import { Count } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { Capacity } from './Capacity';
import { AppBarStart } from './Main';
import { Ooo } from './Ooo';
import { TimeOff } from './TimeOff';
import { Workload } from './Workload';
import { EMPTY, outLines } from './WhosOut';
import { SearchBox } from './Search';

const ALL_TABS = [['team', 'Team'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['timeoff', 'Time off'], ['cap', 'Capacity'], ['work', 'Workload']] as const;
const MEMBER_TABS = ALL_TABS.filter(t => t[0] !== 'timeoff' && t[0] !== 'cap');

export function Calendar() {
  const tab = calPick.use().view, TABS = people.use()?.me.role === 'member' ? MEMBER_TABS : ALL_TABS;
  // Left and Right move between the tabs, as in the plan's view tabs.
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = TABS.findIndex(([k]) => k === tab), next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]![0];
    showView(next);
    document.getElementById('cal-tab-' + next)?.focus();
  };
  return <main className="main cal" id="calendar">
    <header className="appbar">
      <AppBarStart />
      <h2 className="cal-ttl"><Ico n="calendar" />Calendar</h2>
      <span className="grow"></span>
      <SearchBox />
    </header>
    <div className="content">
      <div className="seg tabs cal-tabs" role="tablist" aria-label="Calendar" onKeyDown={key}>
        {TABS.map(([k, l]) => <button key={k} role="tab" id={'cal-tab-' + k} aria-controls={'cal-p-' + k} aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => showView(k)}>{l}</button>)}
      </div>
      <div role="tabpanel" id={'cal-p-' + tab} aria-labelledby={'cal-tab-' + tab}>{tab === 'cap' ? <Capacity /> : tab === 'work' ? <Workload /> : tab === 'timeoff' ? <TimeOff /> : <Ooo />}</div>
    </div>
  </main>;
}

/** The sidebar's Calendar button, directly above your name; its tooltip says how many of your team are out today.
 * A PM also gets a badge with the number of people flagged in their team's sprints (#106). */
export function CalendarButton({ on }: { on: boolean }) {
  const cal = calendar.use(), n = cal?.out_today ?? 0, list = sprints.use(), me = people.use()?.me;
  const flags = me?.role === 'pm' && list?.team_id === me.team_id ? list.sprints.reduce((k, s) => k + s.totals.flagged, 0) : 0;
  const tip = `${n} out today` + (flags ? `, ${flags} capacity ${flags === 1 ? 'flag' : 'flags'}` : '');
  // Who's out in the next two weeks (#206) under the count.
  const soon = cal ? outLines(cal.out_soon, cal.today) : [];
  const full = cal ? <>{tip}<span className="cal-tip-out" id="cal-tip-out">{soon.length ? soon.map(l => <span key={l.key} className="cal-tip-out">{l.text}</span>) : EMPTY}</span></> : tip;
  return <Tip tip={full} side="right"><button className={'rli rail-cal' + (on ? ' on' : '')} id="cal-btn" aria-current={on ? 'page' : undefined}
    onClick={() => setView({ calendar: true, poker: false, retro: false, tool: null, pio: false, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false })}>
    <Ico n="calendar" /><span className="rln">Calendar</span><span className="vh">, </span><span className="rlt">{n ? `${n} out` : ''}<span className="vh">{n ? ' today' : 'no one out today'}</span>{flags ? <Count n={flags} tone="late" id="cal-flags" label={flags === 1 ? '1 capacity flag' : `${flags} capacity flags`} /> : null}</span>
  </button></Tip>;
}
