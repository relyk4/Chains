// What one person may do on a team beyond their role (#748): the Privileges section of their Edit dialog, the same check
// in a member's ⋯, and the chip that says so. The server decides who may give one ('privs' in the person's can).
import { grant, roleLeads, type Grant, type People as P, type Person, type Role } from '../state/team';
import { CheckRow } from '../ui/controls';
import { Select } from '../ui/fields';
import { Tip } from '../ui/Tip';

const nameOf = (data: P, id: number) => data.teams.find(t => t.id === id)?.name ?? 'a team';
/** The list with "Manage sprints" on team `id` on or off. */
export const withGrant = (l: readonly Grant[], id: number, on: boolean): Grant[] => [...l.filter(g => g.team_id !== id || g.priv !== 'sprints'), ...(on ? [grant(id)] : [])];

/** "Sprints", on someone who manages a team's sprints without leading it. */
export function PrivChip({ p, data }: { p: Person; data: P }) {
  const l = p.privs?.filter(g => !roleLeads(p.role, p.team_id, g.team_id)) ?? [];
  return l.length ? <Tip tip={`Can manage the sprints of ${l.map(g => nameOf(data, g.team_id)).join(', ')}`}><span className="chip pt-priv" data-priv={p.id}>Sprints</span></Tip> : null;
}

/** role, team: as picked in the dialog. value: every privilege they would have. */
export function Privileges({ p, data, role, team, value, onChange }: { p: Person; data: P; role: Role; team: number | null; value: Grant[]; onChange: (l: Grant[]) => void }) {
  const admin = data.me.role === 'admin', has = (id: number) => value.some(g => g.team_id === id), lead = roleLeads(role, team, team);
  const others = value.filter(g => g.team_id !== team), more = admin && role !== 'admin' ? data.teams.filter(t => t.id !== team && !has(t.id)) : [];
  return <fieldset className="pt-privs" id="pt-privs">
    <legend className="pt-h">Privileges</legend>
    {team !== null ? <CheckRow cls="ckf" data-priv-team={team} checked={lead || has(team)} disabled={lead} onChange={on => onChange(withGrant(value, team, on))}
      inner={<span>Manage sprints<span className="hint">{lead ? 'Comes with their role.' : `Create, edit, delete, start and close ${nameOf(data, team)}'s sprints. Capacity stays with the PM.`}</span></span>} /> : null}
    {role === 'admin' ? null : others.map(g => <CheckRow key={g.team_id} cls="ckf" data-priv-team={g.team_id} checked disabled={!admin} onChange={() => onChange(withGrant(value, g.team_id, false))}
      inner={<span>{`Manage ${nameOf(data, g.team_id)}'s sprints`}</span>} />)}
    {more.length ? <div className="field">{team === null ? 'Manage a team\'s sprints' : 'Also manage another team\'s sprints'}<Select id="pt-priv-add" aria-label={`Let ${p.name} manage another team's sprints`} value="" onChange={v => { if (v) onChange(withGrant(value, +v, true)) }}
      options={[{ v: '', l: 'Pick a team' }, ...more.map(t => ({ v: String(t.id), l: t.name }))]} /></div>
      : team === null && !others.length ? <p className="hint">{role === 'admin' ? 'Admins can manage every team\'s sprints.' : 'Put them on a team first.'}</p> : null}
  </fieldset>;
}
