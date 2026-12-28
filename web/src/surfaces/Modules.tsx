// Settings, Modules (#181): a small table, one row per module: its name, who may use it (#429) and its switch; under it
// the module's options while it is on (#250). Admins change them; everyone else sees them read only. Modules are about
// people, so Settings shows them only behind a sign-in. The Calendar's options: half-day PTO (#202), Owner out (#200) and the week start (#530).
// Who may use it is a choice among the levels the server enforces for that module, set whether it is on or off.
import { useState } from 'react';
import { people, setModule, setModuleAccess, setModuleOption, type Access, type Module } from '../state/team';
import { SetRow } from '../ui/controls';
import { Checkbox, Select } from '../ui/fields';
import { Skeleton } from '../ui/parts';

const OFF_SAY = 'Turning a module off hides it for everyone. Its data is kept, and is back as it was when you turn it on again.';
const OPT_HINT: Record<string, string> = {
  half_day_pto: 'A PTO day can be a morning or an afternoon: 4 h of PTO and half a day (0.5 SP) off capacity. Holidays stay whole days.',
  week_monday: 'The Week, Month and Year views start each week on Monday instead of Sunday. Sprints, the Team grid and the PI plan always run on Monday-to-Friday work weeks.',
  chat: 'A Chat button in the live meeting: short messages between the people in it. Messages last as long as the meeting and are never saved.',
  owner_out: 'Tasks due or in progress while their owner has PTO or a Holiday show Owner out on the map, the grid and the Gantt. Each plan can turn it off in Plan settings.',
};
const ACCESS_SAY: Record<Access, string> = { all: 'Everyone', view: 'Members view only', pm: 'PMs and admins only' };
// What each module's levels mean there; plan data travels in the plan, so hiding it is all the page can do.
const PLAN_DATA = 'PMs and admins only hides it from members in the page and in Search. It is still part of the plan, so members who download or export the plan still get it.';
const ACCESS_HINT: Record<string, string> = {
  calendar: 'Everyone uses the Calendar. Members see the Team, Week, Month, Year and Workload tabs. Time off is for PMs and admins; Capacity is hidden from members.',
  objectives: 'Members always see their team\'s objectives and cast their confidence vote. Only PMs and admins change objectives.',
  decisions: PLAN_DATA, raid: PLAN_DATA, roadmap: PLAN_DATA,
  reports: 'With "Members view only", members can build and print a report; only PMs and admins save, archive or delete one.',
  tokens: 'A token can do what the person who made it can. With "PMs and admins only", members can\'t make tokens and the ones they have stop working. A token never makes or revokes tokens, sets passwords or turns this module on or off.',
};

/** The sidebar's order: the team tools, then the plan's pages. A module not listed goes last, as the server lists it. */
const ORDER = ['calendar', 'objectives', 'poker', 'retros', 'standup', 'ideas', 'health', 'decisions', 'raid', 'reports', 'roadmap', 'tokens'];
const rank = (m: Module) => { const i = ORDER.indexOf(m.id); return i < 0 ? ORDER.length : i };

function Row({ m, admin, onSay, all }: { m: Module; admin: boolean; onSay: (s: string) => void; all: Module[] }) {
  // A module that builds on another (#331) is off while that one is, and says so.
  const base = m.needs ? all.find(x => x.id === m.needs) : undefined, blocked = !!base && !base.on;
  const flip = (on: boolean) => { onSay(''); setModule(m.id, on).catch((e: Error) => onSay(`Couldn't turn ${on ? 'on' : 'off'} the ${m.name}: ${e.message}`)) };
  const help = <>{m.description} {ACCESS_HINT[m.id] ? ACCESS_HINT[m.id] + ' ' : ''}{admin ? OFF_SAY : 'Only an admin can change modules.'}</>;
  return <div className={'apmod' + (m.on ? '' : ' off')} data-mod={m.id}>
    <SetRow label={m.name} htmlFor={'ap-mon-' + m.id} help={help}>
      {m.levels.length > 1 ? <Select id={'ap-macc-' + m.id} className="apmod-acc" data-macc={m.id} aria-label={`Who can use the ${m.name}`} value={m.access} disabled={!admin || !m.on}
        options={m.levels.map(v => ({ v, l: ACCESS_SAY[v] }))}
        onChange={v => { onSay(''); setModuleAccess(m.id, v as Access).catch((e: Error) => onSay(`Couldn't change who can use the ${m.name}: ${e.message}`)) }} />
        : <span className="apmod-acc apmod-fixed" data-macc-hint={ACCESS_HINT[m.id] ? m.id : undefined}>{ACCESS_HINT[m.id] ? 'Everyone, by tab' : 'Everyone'}</span>}
      <Checkbox role="switch" className="tgl" id={'ap-mon-' + m.id} data-mon="" checked={m.on} disabled={!admin || m.locked || blocked} onChange={flip} /></SetRow>
    {m.locked ? <p className="hint apmod-note">Turned off on this server.</p> : blocked ? <p className="hint apmod-note" data-needs={base.id}>{`Needs the ${base.name}, which is off.`}</p> : null}
    {/* A module's own settings show only while it is on (#250). */}
    {m.on ? m.options.map(o => <SetRow key={o.id} label={o.name} htmlFor={`ap-mopt-${m.id}-${o.id}`} help={OPT_HINT[o.id]} data-mrow={o.id}>
      <Checkbox role="switch" className="tgl" id={`ap-mopt-${m.id}-${o.id}`} data-mopt={o.id} checked={o.on} disabled={!admin}
        onChange={on => { onSay(''); setModuleOption(m.id, o.id, on).catch((e: Error) => onSay(`Couldn't change "${o.name}": ${e.message}`)) }} /></SetRow>) : null}
  </div>;
}

export function Modules() {
  const ps = people.use(), [say, setSay] = useState('');
  let body;
  if (!ps) body = <Skeleton label="Loading" />;
  else {
    const admin = ps.me.role === 'admin';
    body = <>
      <div className="apmod-hd" aria-hidden="true"><span>Module</span><span className="grow"></span><span className="apmod-acc">Who can use it</span><span>On</span></div>
      {[...ps.modules].sort((a, b) => rank(a) - rank(b)).map(m => <Row key={m.id} m={m} all={ps.modules} admin={admin} onSay={setSay} />)}
      {say ? <p className="hint ferr" role="alert">{say}</p> : null}
    </>;
  }
  return <div id="ap-modb">{body}</div>;
}
