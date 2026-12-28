// Team membership from the team itself (#489): the Members section of a team's dialog with its Add people picker, and
// the People tab's bulk Move to team… and Remove from team. Each change is the person's own PATCH (setTeams), so the
// server's rules, Recent changes and the conflict check stay as they are. A team that follows its sign-in group is
// read-only here: its people come from the group.
import { useEffect, useState, type CSSProperties } from 'react';
import { initials } from '../model/compute';
import { ago, toast } from '../state/store';
import { editPerson, peopleAll, peoplePage, ROLE_LABEL, roleLeads, setTeams, type People as P, type Person, type Team } from '../state/team';
import { Count, IconButton } from '../ui/controls';
import { DialogShell } from '../ui/Dialog';
import { Checkbox, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Check } from '../ui/menus';
import { RowMenu, Skeleton } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { whoColor } from './OooMonth';
import { PrivChip, withGrant } from './Privileges';

/** People the picker shows at first; Show more adds as many, up to the server's page limit. */
const STEP = 25, MAX = 200;
const nameOf = (p: Person) => p.name || p.login;
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** A person's initials on their Calendar colour. */
export const Avatar = ({ p }: { p: Person }) => <span className="pt-av" aria-hidden="true" style={{ '--who': whoColor(p.id) } as CSSProperties}>{initials(nameOf(p))}</span>;
const RoleChip = ({ p }: { p: Person }) => <span className={'chip pt-role ' + p.role}>{ROLE_LABEL[p.role]}</span>;

/** You, a PM, would lose your PM access by leaving your team (the server makes you a member). */
const losesPm = (p: Person, me: Person) => p.id === me.id && p.role === 'pm';

/** Who may add people to t from its dialog: an admin, or its PM; nobody while it follows its group. */
export const canAddTo = (t: Team, me: Person) => !t.follows && (me.role === 'admin' || (me.role === 'pm' && me.team_id === t.id));

/** The Members section of a team's dialog. onAdd: open Add people in its place; back: just come back from it (focus
 * returns to Add people). onLeft: you took yourself off the team. */
export function Members({ t, data, onAdd, back, onLeft }: { t: Team; data: P; onAdd: () => void; back: boolean; onLeft: () => void }) {
  const { me } = data;
  const [list, setList] = useState<Person[] | null>(null), [err, setErr] = useState(''), [ask, setAsk] = useState(false);
  // Again whenever the lists change, here or on someone else's screen.
  useEffect(() => {
    let live = true;
    peopleAll('team', '', t.id).then(r => { if (live) { setList(r); setErr('') } }, (e: Error) => { if (live) setErr('Couldn\'t load the members: ' + e.message) });
    return () => { live = false };
  }, [t, data]);
  const remove = (p: Person) => {
    setTeams([p], null, me.id).then(f => { if (f.length) toast(f.join('. ')); else if (p.id === me.id) onLeft() }, (e: Error) => toast.err(e.message));
  };
  return <section className="pt-sec pt-mem" id="pt-members" aria-labelledby="pt-mem-h">
    <div className="pt-mem-top"><h3 className="pt-h" id="pt-mem-h">Members{list ? <Count n={list.length} /> : null}</h3>
      {canAddTo(t, me) ? <button className="btn sm" id="pt-add-people" autoFocus={back} onClick={onAdd}><Ico n="plus" />Add people</button> : null}</div>
    {t.follows ? <p className="hint" id="pt-mem-ro">{`Membership comes from the sign-in group ${t.group ?? ''}.`}</p> : null}
    {err ? <p className="ferr" role="alert">{err}</p> : !list ? <Skeleton label="Loading" /> : !list.length ? <p className="hint" id="pt-mem-none">No one on this team yet.</p>
      : <ul className="pt-list" id="pt-mem-list">{list.map(p => <li key={p.id} className="pt-row" data-member={p.id}>
        <span className="pt-who"><Avatar p={p} /><span className="pt-nm"><span className="pt-name">{nameOf(p)}{p.id === me.id ? <span className="pt-self"> (you)</span> : null}</span>
          <span className="pt-mm-2"><PrivChip p={p} data={data} /><span className="pt-meta">{p.last_seen ? `Seen ${ago(p.last_seen)}` : 'Never signed in'}</span></span></span><RoleChip p={p} /></span>
        <span className="pt-mem-act">{p.can.includes('privs') ? <RowMenu id={'pt-mm-' + p.id} className="pt-mo" label={`Privileges of ${nameOf(p)}`} tip="Privileges">
          <Check id={'pt-mm-sp-' + p.id} checked={roleLeads(p.role, p.team_id, t.id) || !!p.privs?.some(g => g.team_id === t.id)} disabled={roleLeads(p.role, p.team_id, t.id)} tip={roleLeads(p.role, p.team_id, t.id) ? 'Comes with their role' : `Create, edit, delete, start and close ${t.name}'s sprints`}
            onSelect={() => { editPerson(p, { privs: withGrant(p.privs ?? [], t.id, !p.privs?.some(g => g.team_id === t.id)) }).catch((e: Error) => toast.err(e.message)) }}>Manage sprints</Check></RowMenu> : null}
        {!t.follows && p.can.includes('team') ? <IconButton icon="x" className="sm quiet" data-rm={p.id} label={`Remove ${nameOf(p)} from ${t.name}`} tip="Remove from team"
          onClick={() => { if (losesPm(p, me)) setAsk(true); else remove(p) }} /> : null}</span>
        {ask && p.id === me.id ? <div className="pt-ask" role="alert"><span className="hint">{`You'll lose PM access to ${t.name}.`}</span><span className="grow"></span>
          <button className="btn sm quiet" onClick={() => setAsk(false)}>Cancel</button>
          <button className="btn sm danger" id="pt-rm-me" onClick={() => { setAsk(false); remove(p) }}>Remove me</button></div> : null}
      </li>)}</ul>}
  </section>;
}

/** Why someone can't be added to t, or '' when they can. */
function blockedFrom(p: Person, data: P) {
  const from = data.teams.find(x => x.id === p.team_id);
  if (from?.follows) return `${from.name} follows its sign-in group`;
  return p.can.includes('team') ? '' : 'You can\'t change their team';
}

/** Add people, in the team's dialog in place of its members (no dialog over a dialog): search the people list a page at
 * a time, pick several, add them in one step. An admin sees everyone (people on another team are moved); a PM only
 * people with no team, as the server allows. onClose goes back to the members. */
export function AddPeople({ t, data, onClose, onPicked }: { t: Team; data: P; onClose: () => void; onPicked: (any: boolean) => void }) {
  const admin = data.me.role === 'admin';
  const [q, setQ] = useState(''), [limit, setLimit] = useState(STEP), [got, setGot] = useState<{ people: Person[]; total: number } | null>(null);
  const [sel, setSel] = useState<Map<number, Person>>(() => new Map()), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    peoplePage(admin ? 'all' : 'none', q, 0, limit).then(r => { if (live) setGot(r) }, (e: Error) => { if (live) setErr('Couldn\'t load people: ' + e.message) });
    return () => { live = false };
  }, [admin, q, limit, data]);
  const rows = got?.people.filter(p => p.team_id !== t.id) ?? [];
  const pick = (p: Person, on: boolean) => { const m = new Map(sel); if (on) m.set(p.id, p); else m.delete(p.id); setSel(m); onPicked(m.size > 0); setErr('') };
  const n = sel.size, moving = [...sel.values()].filter(p => p.team_id !== null).length;
  const add = () => {
    setBusy(true);
    setTeams([...sel.values()], t.id, data.me.id).then(f => { if (!f.length) { onClose(); return } setErr(f.join('. ')); setSel(new Map()); onPicked(false); setBusy(false) },
      (e: Error) => { setErr(e.message); setBusy(false) });
  };
  return <div className="pt-pick" id="pt-pick" role="group" aria-labelledby="pt-pick-h">
    <h2 className="pt-pick-h"><IconButton icon="chev-left" className="sm quiet" id="pt-pick-back" label={`Back to ${t.name}`} tip={`Back to ${t.name}`} onClick={onClose} />
      <span id="pt-pick-h">{`Add people to ${t.name}`}</span></h2>
    <p className="hint">{admin ? 'Pick anyone. People on another team move to this one.' : 'You can add people who are on no team yet.'}</p>
    <label className="srch pt-q pt-pick-q"><Ico n="search" /><input id="pt-pick-q" type="search" placeholder="Search by name or username" aria-label="Search people to add" autoComplete="off" autoFocus
      value={q} onChange={e => { setQ(e.target.value); setLimit(STEP) }} /></label>
    {!got ? <p className="hint">{err || 'Loading…'}</p> : rows.length ? <ul className="pt-list pt-picks" id="pt-pick-list">{rows.map(p => {
      const why = blockedFrom(p, data), on = data.teams.find(x => x.id === p.team_id)?.name;
      return <li key={p.id} className="pt-row" data-pick={p.id}><label className="pt-who pt-pick-row">
        <Checkbox checked={sel.has(p.id)} disabled={!!why} aria-label={`Add ${nameOf(p)}`} onChange={v => pick(p, v)} /><Avatar p={p} />
        <span className="pt-nm"><span className="pt-name">{nameOf(p)}</span><span className="pt-meta">{why || p.login}</span></span></label>
        {on ? <span className="chip pt-on">{on}</span> : <span className="pt-meta pt-none">No team</span>}</li>;
    })}</ul> : <p className="hint" id="pt-pick-none">{q.trim() ? 'Nobody matches.' : 'Nobody to add.'}</p>}
    {got && got.total > got.people.length ? limit < MAX ? <button className="btn sm quiet pt-more" id="pt-pick-more" onClick={() => setLimit(Math.min(MAX, limit + STEP))}>Show more</button>
      : <p className="hint">Search to find more people.</p> : null}
    {err && got ? <p className="ferr" role="alert">{err}</p> : null}
    <div className="btns">{moving ? <span className="hint" id="pt-pick-move">{`${moving === n ? (n === 1 ? 'They' : 'All of them') : `${moving} of them`} will be moved from their current team.`}</span> : null}
      <span className="grow"></span><button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn pri" id="pt-pick-add" disabled={!n || busy} onClick={add}>{n ? `Add ${people(n)}` : 'Add people'}</button></div>
  </div>;
}

/** Why the bulk actions can't run on these people, or '' when they can. */
function bulkBlock(sel: Person[], data: P, remove: boolean) {
  for (const p of sel) {
    const from = data.teams.find(x => x.id === p.team_id);
    if (!p.can.includes('team')) return `You can't change ${nameOf(p)}'s team`;
    if (from?.follows) return `${nameOf(p)} is on ${from.name}, which follows its sign-in group`;
    if (remove && p.team_id === null) return `${nameOf(p)} is on no team`;
  }
  return '';
}

/** The People tab's toolbar for the people ticked in the list, in place of the table's header row. An action that
 * can't run stays focusable (aria-disabled), so its tooltip says why by keyboard too. */
export function BulkBar({ sel, data, onClear }: { sel: Person[]; data: P; onClear: () => void }) {
  const [dlg, setDlg] = useState<'' | 'move' | 'remove'>('');
  const admin = data.me.role === 'admin', move = bulkBlock(sel, data, false), rm = bulkBlock(sel, data, true);
  return <div className="pt-bulk" id="pt-bulk" role="toolbar" aria-label="Selected people">
    <span className="pt-meta" id="pt-bulk-n">{`${sel.length} selected`}</span>
    {admin ? <Tip tip={move}><button className="btn sm" id="pt-bulk-move" aria-disabled={!!move} onClick={() => { if (!move) setDlg('move') }}><Ico n="users" />Move to team…</button></Tip> : null}
    <Tip tip={rm}><button className="btn sm" id="pt-bulk-rm" aria-disabled={!!rm} onClick={() => { if (!rm) setDlg('remove') }}><Ico n="x" />Remove from team…</button></Tip>
    <button className="btn sm quiet" id="pt-bulk-clear" onClick={onClear}>Clear selection</button>
    {dlg ? <BulkDialog sel={sel} data={data} move={dlg === 'move'} onClose={() => setDlg('')} onDone={() => { setDlg(''); onClear() }} /> : null}
  </div>;
}

function BulkDialog({ sel, data, move, onClose, onDone }: { sel: Person[]; data: P; move: boolean; onClose: () => void; onDone: () => void }) {
  const into = data.teams.filter(t => !t.follows), [team, setTeam] = useState(String(into[0]?.id ?? ''));
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const name = data.teams.find(t => String(t.id) === team)?.name ?? '', n = sel.length;
  const mine = sel.find(p => losesPm(p, data.me)) && data.team;
  const go = () => {
    setBusy(true);
    setTeams(sel, move ? +team : null, data.me.id).then(f => { if (f.length) { setErr(f.join('. ')); setBusy(false) } else onDone() }, (e: Error) => { setErr(e.message); setBusy(false) });
  };
  return <DialogShell open onClose={onClose} className="pt-dlg" id="pt-bulk-dlg" labelledBy="pt-bulk-h" dismiss="any">
    <h2 id="pt-bulk-h">{move ? `Move ${people(n)} to a team` : `Remove ${people(n)} from their team`}</h2>
    <div className="pt-form">
      {move ? into.length ? <div className="field">Team<Select id="pt-bulk-team" aria-label="Team to move them to" value={team} onChange={setTeam} options={into.map(t => ({ v: String(t.id), l: t.name }))} /></div>
        : <p className="hint">No team takes people by hand: every team follows its sign-in group.</p>
        : <p className="hint">They keep their time off and past sprint capacity; future sprints stop counting them.</p>}
      {mine ? <p className="hint" id="pt-bulk-self">{`You're one of them: you'll lose PM access to ${mine.name}.`}</p> : null}
      {err ? <p className="ferr" role="alert">{err}</p> : null}
    </div>
    <div className="btns"><span className="grow"></span><button className="btn" onClick={onClose}>Cancel</button>
      <button className={'btn ' + (move ? 'pri' : 'danger')} id="pt-bulk-go" disabled={busy || (move && !team)} onClick={go}>{move ? `Move ${people(n)} to ${name}` : `Remove ${people(n)}`}</button></div>
  </DialogShell>;
}
