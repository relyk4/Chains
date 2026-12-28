// A person's Edit dialog (#428), from their ⋯ menu in People & teams: display name, role, team, capacity %, whether they
// count toward the team's capacity (#556) and their privileges (#748), each only when it's in the person's `can`. Save sends what changed in
// one edit and closes once it's taken.
import { useState } from 'react';
import { NAME_MAX } from '../../../shared/plan';
import { editPerson, ROLE_LABEL, sameGrants, type Grant, type People as P, type Person, type Role } from '../state/team';
import { CheckRow } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { FieldErr, NumberField, Select } from '../ui/fields';
import { numIn } from '../model/numText';
import { Tip } from '../ui/Tip';
import { Privileges } from './Privileges';

/** Capacity % (#584): refused out of range, never changed to fit. */
const CAP_SAY = 'Capacity is a whole percent from 1 to 100.';
/** The server's refusals of a role (docs/API.md, PATCH /api/people/{id}): said under Role (#771), any other one above
 * the buttons. */
const ROLE_SAYS = /^This is the only admin|an admin from --admins|^Only an admin can make someone an admin|its PMs come from/;

export function PersonEdit({ p, data, onClose }: { p: Person; data: P; onClose: () => void }) {
  const may = (k: Person['can'][number]) => p.can.includes(k);
  const [name, setName] = useState(p.name), [role, setRole] = useState<Role>(p.role), [team, setTeam] = useState(String(p.team_id ?? ''));
  const [cap, setCap] = useState(String(p.capacity_pct ?? 100)), [err, setErr] = useState(''), [capErr, setCapErr] = useState(''), [busy, setBusy] = useState(false);
  const [counted, setCounted] = useState(p.cap_counted ?? true), [picked, setPicked] = useState<Grant[] | null>(null);
  const roles: Role[] = data.me.role === 'admin' ? ['admin', 'pm', 'member'] : ['pm', 'member'];
  // An admin puts people in any team, a PM only theirs; a team that follows its group takes no one by hand.
  const teams = (data.me.role === 'admin' ? data.teams : data.teams.filter(t => t.id === data.me.team_id || t.id === p.team_id)).filter(t => !t.follows || t.id === p.team_id);
  const patch: Parameters<typeof editPerson>[1] = {};
  if (may('name') && name.trim() !== p.name) patch.name = name.trim();
  if (may('role') && role !== p.role) patch.role = role;
  if (may('team') && team !== String(p.team_id ?? '')) patch.team_id = team ? +team : null;
  const n = numIn(cap, 1, 100);
  if (may('capacity') && n !== null && n !== (p.capacity_pct ?? 100)) patch.capacity_pct = n;
  if (may('capacity') && counted !== (p.cap_counted ?? true)) patch.cap_counted = counted;
  // Leaving a team ends what they may do there, so its privileges go from the list with it.
  const to = team ? +team : null, had = p.privs ?? [], base = to === p.team_id ? had : had.filter(g => g.team_id !== p.team_id), privs = picked ?? base;
  if (may('privs') && !sameGrants(privs, base)) patch.privs = privs;
  const dirty = Object.keys(patch).length > 0;
  const save = () => {
    if (may('capacity') && n === null) { setCapErr(CAP_SAY); return }
    if (!dirty) { onClose(); return }
    setBusy(true);
    editPerson(p, patch).then(onClose, (e: Error) => { setErr(e.message); setBusy(false) });
  };
  const who = p.name || p.login, roleErr = may('role') && ROLE_SAYS.test(err) ? err : '';
  return <DialogShell open onClose={onClose} className="pt-dlg" id="pt-edit" labelledBy="pt-edit-h" dismiss="form" dirty={dirty}>
    <h2 id="pt-edit-h">{`Edit ${who}`}</h2>
    <p className="hint">{`Username: ${p.login}`}</p>
    <form className="pt-form" onSubmit={e => { e.preventDefault(); save() }}>
      {may('name') ? <label className="field">Display name<input aria-label={`Display name for ${p.login}`} value={name} maxLength={NAME_MAX} placeholder={p.login} autoComplete="off" onChange={e => { setName(e.target.value); setErr('') }} /></label> : null}
      {may('role') ? <div className="field">Role<Select aria-label={`Role for ${p.name}`} value={role} onChange={v => { setRole(v as Role); setErr('') }} options={roles.map(r => ({ v: r, l: ROLE_LABEL[r] }))}
        aria-invalid={roleErr ? true : undefined} aria-describedby={roleErr ? 'pt-role-err' : undefined} /><FieldErr id="pt-role-err" msg={roleErr} /></div> : null}
      {may('team') ? <div className="field">Team<Select aria-label={`Team for ${p.name}`} value={team} onChange={v => { setTeam(v); setPicked(null) }}
        options={[{ v: '', l: 'No team' }, ...teams.map(t => ({ v: String(t.id), l: t.name }))]} /></div> : null}
      {may('capacity') ? <div className="field"><Tip tip="The share of each working day this person spends on the team's sprints"><span>Capacity %</span></Tip>
        <NumberField value={cap} min={1} max={100} step={5} aria-label={`Capacity % for ${p.name}`} data-cap={p.id} id={'pt-cap-' + p.id}
          check={v => numIn(v, 1, 100) === null ? CAP_SAY : ''} err={capErr} onInput={v => { setCap(v); setErr(''); setCapErr('') }} /></div> : null}
      {may('capacity') ? <CheckRow cls="ckf" data-capcount={p.id} checked={counted} onChange={setCounted}
        inner={<span>Counts toward capacity<span className="hint">Off: still shown with their numbers, but left out of the team's totals, flags count, velocity and suggestions. Ended sprints keep what they counted.</span></span>} /> : null}
      {may('privs') ? <Privileges p={p} data={data} role={role} team={to} value={privs} onChange={l => { setPicked(l); setErr('') }} /> : null}
      {err && !roleErr ? <p className="ferr" role="alert">{err}</p> : null}
      <div className="btns"><span className="grow"></span><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn pri" id="pt-edit-save" disabled={busy}>Save</button></div>
    </form>
  </DialogShell>;
}
