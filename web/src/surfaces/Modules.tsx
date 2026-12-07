// Settings, Modules (#181): one row per module with its switch, and under it the module's options while it is on (#250).
// Admins switch them; everyone else sees them read only. Modules are about people, so Settings shows them only behind a
// sign-in. The Calendar's options: half-day PTO (#202) and Owner out (#200).
import { useState } from 'react';
import { people, setModule, setModuleOption, type Module } from '../state/team';
import { SetRow } from '../ui/controls';
import { Checkbox } from '../ui/fields';

const OFF_SAY = 'Turning a module off hides it for everyone. Its data is kept, and is back as it was when you turn it on again.';
const OPT_HINT: Record<string, string> = {
  half_day_pto: 'A PTO day can be a morning or an afternoon: 4 h of PTO and half a day (0.5 SP) off capacity. Holidays stay whole days.',
  owner_out: 'Tasks due or in progress while their owner has PTO or a Holiday show Owner out on the map, the grid and the Gantt. Each plan can turn it off in Plan settings.',
};

function Row({ m, admin, onSay, all }: { m: Module; admin: boolean; onSay: (s: string) => void; all: Module[] }) {
  // A module that builds on another (#331) is off while that one is, and says so.
  const base = m.needs ? all.find(x => x.id === m.needs) : undefined, blocked = !!base && !base.on;
  const flip = (on: boolean) => { onSay(''); setModule(m.id, on).catch((e: Error) => onSay(`Couldn't turn ${on ? 'on' : 'off'} the ${m.name}: ${e.message}`)) };
  return <div className={'apmod' + (m.on ? '' : ' off')} data-mod={m.id}>
    <SetRow label={m.name} htmlFor={'ap-mon-' + m.id} help={<>{m.description} {admin ? OFF_SAY : 'Only an admin can turn modules on or off.'}</>}>
      <Checkbox role="switch" className="tgl" id={'ap-mon-' + m.id} data-mon="" checked={m.on} disabled={!admin || m.locked || blocked} onChange={flip} />
      {m.locked ? <span className="hint">Turned off on this server</span> : blocked ? <span className="hint" data-needs={base.id}>{`Needs the ${base.name}, which is off`}</span> : null}</SetRow>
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
