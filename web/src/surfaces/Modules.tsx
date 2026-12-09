// Settings, Modules (#181): one row per module with its switch, and under it the module's options while it is on (#250).
// Admins switch them; everyone else sees them read only. Modules are about people, so Settings shows them only behind a
// sign-in. The Calendar's options: half-day PTO (#202) and Owner out (#200). Who may use it (#429): a choice among the
// levels the server enforces for that module, shown whether the module is on or off so it can be set first.
import { useState } from 'react';
import { people, setModule, setModuleAccess, setModuleOption, type Access, type Module } from '../state/team';
import { SetRow } from '../ui/controls';
import { Checkbox, Select } from '../ui/fields';

const OFF_SAY = 'Turning a module off hides it for everyone. Its data is kept, and is back as it was when you turn it on again.';
const OPT_HINT: Record<string, string> = {
  half_day_pto: 'A PTO day can be a morning or an afternoon: 4 h of PTO and half a day (0.5 SP) off capacity. Holidays stay whole days.',
  owner_out: 'Tasks due or in progress while their owner has PTO or a Holiday show Owner out on the map, the grid and the Gantt. Each plan can turn it off in Plan settings.',
};
const ACCESS_SAY: Record<Access, string> = { all: 'Everyone', view: 'Everyone views, PMs and admins change', pm: 'PMs and admins only' };
// What each module's levels mean there; plan data travels in the plan, so hiding it is all the page can do.
const PLAN_DATA = 'PMs and admins only hides it from members in the page and in Search. It is still part of the plan, so a plan backup or export includes it.';
const ACCESS_HINT: Record<string, string> = {
  calendar: 'Everyone uses the Calendar. Members see the Team, Week, Month and Year tabs; Time off and Capacity are for PMs and admins.',
  objectives: 'Members always see their team\'s objectives and cast their confidence vote. Only PMs and admins change objectives.',
  decisions: PLAN_DATA, raid: PLAN_DATA,
  reports: 'With "Everyone views", members can build and print a report; only PMs and admins save, archive or delete one.',
};

function Row({ m, admin, onSay, all }: { m: Module; admin: boolean; onSay: (s: string) => void; all: Module[] }) {
  // A module that builds on another (#331) is off while that one is, and says so.
  const base = m.needs ? all.find(x => x.id === m.needs) : undefined, blocked = !!base && !base.on;
  const flip = (on: boolean) => { onSay(''); setModule(m.id, on).catch((e: Error) => onSay(`Couldn't turn ${on ? 'on' : 'off'} the ${m.name}: ${e.message}`)) };
  return <div className={'apmod' + (m.on ? '' : ' off')} data-mod={m.id}>
    <SetRow label={m.name} htmlFor={'ap-mon-' + m.id} help={<>{m.description} {admin ? OFF_SAY : 'Only an admin can turn modules on or off.'}</>}>
      <Checkbox role="switch" className="tgl" id={'ap-mon-' + m.id} data-mon="" checked={m.on} disabled={!admin || m.locked || blocked} onChange={flip} />
      {m.locked ? <span className="hint">Turned off on this server</span> : blocked ? <span className="hint" data-needs={base.id}>{`Needs the ${base.name}, which is off`}</span> : null}</SetRow>
    {m.levels.length > 1 ? <SetRow label="Who can use it" htmlFor={'ap-macc-' + m.id} help={ACCESS_HINT[m.id]} data-macc-row={m.id}>
      <Select id={'ap-macc-' + m.id} data-macc={m.id} value={m.access} disabled={!admin} options={m.levels.map(v => ({ v, l: ACCESS_SAY[v] }))}
        onChange={v => { onSay(''); setModuleAccess(m.id, v as Access).catch((e: Error) => onSay(`Couldn't change who can use the ${m.name}: ${e.message}`)) }} /></SetRow>
      : ACCESS_HINT[m.id] ? <p className="hint" data-macc-hint={m.id}>{ACCESS_HINT[m.id]}</p> : null}
    {/* A module's own settings show only while it is on (#250). */}
    {m.on ? m.options.map(o => <SetRow key={o.id} label={o.name} htmlFor={'ap-mopt-' + o.id} help={OPT_HINT[o.id]} data-mrow={o.id}>
      <Checkbox id={'ap-mopt-' + o.id} data-mopt={o.id} checked={o.on} disabled={!admin}
        onChange={on => { onSay(''); setModuleOption(m.id, o.id, on).catch((e: Error) => onSay(`Couldn't change "${o.name}": ${e.message}`)) }} /></SetRow>) : null}
  </div>;
}

export function Modules() {
  const ps = people.use(), [say, setSay] = useState('');
  let body;
  if (!ps) body = <p className="hint">Loading…</p>;
  else {
    const admin = ps.me.role === 'admin';
    body = <>
      {ps.modules.map(m => <Row key={m.id} m={m} all={ps.modules} admin={admin} onSay={setSay} />)}
      {say ? <p className="hint ferr" role="alert">{say}</p> : null}
    </>;
  }
  return <div id="ap-modb">{body}</div>;
}
