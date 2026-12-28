// People & teams > Teams (#428): a table of teams with their size, PMs and sign-in group. A row its viewer may change
// opens the team's dialog: the rename, its members (#489), the sign-in group mapping (#212) and, for admins, Delete team. Admins add a
// team from the toolbar; a typed but not yet added name holds Settings once on closing (#211).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pl } from '../model/core';
import { api } from '../state/api';
import { toast } from '../state/store';
import { addTeam, deleteTeam, listedPeople, mapTeam, renameTeam, type People as P, type Person, type Team } from '../state/team';
import { IconButton, Segmented } from '../ui/controls';
import { DialogShell, focusCancel } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { CommitInput } from './edparts';
import { AddPeople, Members } from './TeamMembers';

/** Run a change; its error, if any, goes to a toast. */
const run = (p: Promise<void>) => { p.catch((e: Error) => toast(e.message)) };

/** An admin's group fields for a team (#212): its group, its PM group and whether its people follow them. */
function TeamGroups({ t }: { t: Team }) {
  const commit = (k: 'group' | 'pm_group', v: string) => { const g = v.trim() || null; if (g !== t[k]) run(mapTeam(t, { [k]: g })) };
  return <>
    <div className="field">People come from
      <Segmented aria-label={`How ${t.name} gets its people`} attr="data-src" value={t.source} onPick={v => { if (v !== t.source) run(mapTeam(t, { source: v })) }}
        choices={[{ v: 'chains', label: 'Managed in Chains', tip: 'Admins and the team\'s PM add and remove people here' }, { v: 'group', label: 'From Keycloak group', tip: 'Each sign-in puts people on this team from the group, and its PMs from the PM group' }]} />
      {t.source === 'group' ? <span className="hint" id={`pt-rule-${t.id}`}>People in no mapped group have no team.</span> : null}</div>
    {/* The groups matter only while the team takes its people from them. */}
    {t.source === 'group' ? <>
    <label className="field">Keycloak group<CommitInput className="pt-grp" aria-label={`Keycloak group for ${t.name}`} placeholder="e.g. /teams/data-platform" value={t.group ?? ''} onCommit={v => commit('group', v)} /></label>
    <label className="field">PM group<CommitInput className="pt-grp" aria-label={`PM group for ${t.name}`} placeholder="Optional" value={t.pm_group ?? ''} onCommit={v => commit('pm_group', v)} /></label>
    </> : null}
  </>;
}

/** A team's dialog; its fields save as each one is left, as before. */
function TeamDialog({ t, data, onClose }: { t: Team; data: P; onClose: () => void }) {
  const canRename = t.can.includes('rename'), canDelete = t.can.includes('delete'), map = (data.settings.groups || t.source === 'group') && t.can.includes('map');
  // adding: Add people shows in place of the team; back: it just closed, so focus returns to its button.
  // picked: people ticked in Add people, which Esc or a click outside would drop, so those nudge instead.
  const [adding, setAdding] = useState(false), [back, setBack] = useState(false), [picked, setPicked] = useState(false);
  // asking: the team as just read, while Delete team's question is open (#581); it closes once the team is gone.
  const [asking, setAsking] = useState<Team | null>(null), [busy, setBusy] = useState(false);
  const ask = () => {
    setBusy(true);
    void api<Team[]>('GET', '/api/teams').then(ts => setAsking(ts.find(x => x.id === t.id) ?? t), (e: Error) => toast(e.message)).finally(() => setBusy(false));
  };
  const del = (x: Team) => {
    setBusy(true);
    void deleteTeam(x).then(() => { onClose(); toast(`Team "${x.name}" deleted.`) }, (e: Error) => { setBusy(false); toast(e.message) });
  };
  const leave = () => { setAdding(false); setPicked(false); setBack(true) };
  return <DialogShell open onClose={onClose} className="pt-dlg" id="pt-team-dlg" labelledBy={adding ? 'pt-pick-h' : 'pt-team-h'} dismiss={adding ? 'form' : 'backdrop'} dirty={adding && picked}
    onEscape={adding ? () => { if (picked) return 'nudge'; leave(); return 'done' } : undefined}>
    {adding ? <AddPeople t={t} data={data} onClose={leave} onPicked={setPicked} /> : <>
    <h2 id="pt-team-h">{t.name}</h2>
    <div className="pt-form">
      {canRename ? <label className="field">Team name<CommitInput className="pt-tn" aria-label={`Team name, ${t.name}`} value={t.name} onCommit={v => { if (v.trim() && v.trim() !== t.name) run(renameTeam(t, v)) }} /></label> : null}
      {map ? <TeamGroups t={t} /> : null}
    </div>
    <Members t={t} data={data} onAdd={() => setAdding(true)} back={back} onLeft={onClose} />
    <div className="btns">
      {canDelete ? <button className="btn quiet danger" id="pt-del-ask" disabled={busy} onClick={ask}><Ico n="trash" />Delete team…</button> : null}
      <span className="grow"></span><button className="btn pri" id="pt-team-close" onClick={onClose}>Done</button>
    </div></>}
    <DialogShell open={!!asking} onClose={() => setAsking(null)} dismiss="backdrop" labelledBy="pt-del-h" onOpenAutoFocus={focusCancel} id="pt-del-dlg" className="sm">
      {asking ? <><h2 id="pt-del-h">{`Delete ${asking.name}?`}</h2>
        <p>{teamGoes(asking)}</p>
        <div className="btns"><button className="btn danger" data-del={t.id} aria-label={`Delete team ${t.name}`} disabled={busy} onClick={() => del(asking)}><Ico n="trash" />Delete team</button>
          <button className="btn" onClick={() => setAsking(null)}>Cancel</button></div></> : null}
    </DialogShell>
  </DialogShell>;
}

/** What deleting a team deletes and what it leaves with no team (#581): the sprints (their capacity, so the velocity
 * built from it), PIs and objectives go, with the cadence, retro templates and dashboard; people and plans stay. What
 * the team wrote elsewhere stays stored: an admin still opens its retros and decks, everyone their own standup notes. */
function teamGoes(t: Team) {
  const h = t.holds ?? { sprints: 0, pis: 0, objectives: 0, plans: 0 }, and = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0] ?? '');
  // "is" for one thing alone ("Its 1 PI is deleted"), "are" for more.
  const verb = (ns: number[]) => (ns.filter(Boolean).length === 1 && ns.some(n => n === 1) ? 'is' : 'are');
  const gone = [h.sprints && `${pl(h.sprints, 'sprint')} with ${h.sprints === 1 ? 'its' : 'their'} capacity and velocity history`, h.pis && pl(h.pis, 'PI'),
    h.objectives && `${pl(h.objectives, 'objective')} with ${h.objectives === 1 ? 'its' : 'their'} confidence votes`].filter(x => typeof x === 'string');
  const left = [t.size && pl(t.size, 'person', 'people'), h.plans && pl(h.plans, 'plan')].filter(x => typeof x === 'string');
  return (gone.length ? `Its ${and(gone)} ${verb([h.sprints, h.pis, h.objectives])} deleted, along with any sprint cadence, retro templates and dashboard it has.`
    : 'Any sprint cadence, retro templates and dashboard it has are deleted.')
    + ' Afterwards only admins can open its retrospectives and poker decks, nobody can open its health checks, and people see only their own standup notes.'
    + (left.length ? ` Its ${and(left)} ${verb([t.size, h.plans])} left with no team.` : '') + ' This can\'t be undone.';
}

function NewTeam({ onDraft, warn }: { onDraft: (name: string) => void; warn: boolean }) {
  const [name, setName] = useState(''), [open, setOpen] = useState(false);
  // Closing removes the focused field, so focus goes back to the New team button.
  const opener = useRef<HTMLButtonElement>(null), refocus = useRef(false);
  const close = () => { setName(''); setOpen(false); refocus.current = true };
  useLayoutEffect(() => { if (!open && refocus.current) { refocus.current = false; opener.current?.focus() } }, [open]);
  const add = () => { const n = name.trim(); if (n) run(addTeam(n).then(close)) };
  useEffect(() => { onDraft(name.trim()) }, [name, onDraft]);
  useEffect(() => () => onDraft(''), [onDraft]);
  if (!open && !name) return <button ref={opener} className="btn sm pri" id="pt-new-open" onClick={() => setOpen(true)}><Ico n="plus" />New team</button>;
  return <div className="pt-newt"><div className="pt-add"><input id="pt-new" placeholder="New team name" aria-label="New team name" autoFocus value={name} onChange={e => setName(e.target.value)}
    onKeyDown={e => { if (e.key === 'Enter') add(); else if (e.key === 'Escape') close() }} /><button className="btn" id="pt-new-add" disabled={!name.trim()} onClick={add}><Ico n="plus" />Add team</button>
    <button className="btn quiet" onClick={close}>Cancel</button></div>
    {warn && name.trim() ? <p className="ferr" id="pt-new-say" role="alert">Not added. Add the team, or close again to drop it.</p> : null}</div>;
}

export function TeamsTab({ data, onDraft, warn }: { data: P; onDraft: (name: string) => void; warn: boolean }) {
  const [open, setOpen] = useState<number | null>(null), [everyone, setEveryone] = useState<Person[] | null>(null);
  // Everyone listed, for each team's PMs; again whenever the lists change.
  useEffect(() => {
    let live = true;
    listedPeople().then(r => { if (live) setEveryone(r) }).catch((e: Error) => toast('Couldn\'t load the teams\' PMs: ' + e.message));
    return () => { live = false };
  }, [data]);
  const groups = data.settings.groups, cur = data.teams.find(t => t.id === open);
  const editable = (t: Team) => t.can.includes('rename') || t.can.includes('delete') || ((groups || t.source === 'group') && t.can.includes('map'));
  return <>
    <div className="pt-tools"><span className="pt-meta" id="pt-tcount">{`${data.teams.length} ${data.teams.length === 1 ? 'team' : 'teams'}`}</span><span className="grow"></span>{data.canCreateTeam ? <NewTeam onDraft={onDraft} warn={warn} /> : null}</div>
    {data.teams.length ? <table className="pt-tbl pt-teams" id="pt-teams">
      <thead><tr><th scope="col">Team</th><th scope="col">People</th><th scope="col">PMs</th><th scope="col">Sign-in group</th><th scope="col"><span className="vh">Actions</span></th></tr></thead>
      <tbody>{data.teams.map(t => {
        // Some of the team isn't listed for you (the admin's list settings): its PMs may be among them, so say nothing.
        const mine = everyone?.filter(p => p.team_id === t.id), partial = !!mine && mine.length < t.size;
        const pms = partial ? '—' : mine?.filter(p => p.role === 'pm').map(p => p.name || p.login).join(', ');
        return <tr key={t.id} data-team={t.id} className={editable(t) ? 'pt-click' : undefined} onClick={editable(t) ? () => setOpen(t.id) : undefined}>
          <td className="pt-who"><span className="pt-name">{t.name}</span></td>
          <td className="pt-c-size">{`${t.size} ${t.size === 1 ? 'person' : 'people'}`}</td>
          <td className={'pt-c-pms' + (pms ? '' : ' pt-ro')}>{pms || (everyone ? 'No PM' : '')}</td>
          <td className="pt-c-grp">{t.group ? <><code>{t.group}</code>{t.follows ? <span className="chip pt-follow">Follows group</span> : null}</> : <span className="pt-ro">None</span>}</td>
          <td className="pt-c-act">{editable(t) ? <IconButton icon="more" className="sm quiet pt-mo" label={`Details for team ${t.name}`} onClick={e => { e.stopPropagation(); setOpen(t.id) }} /> : null}</td>
        </tr>;
      })}</tbody>
    </table> : <p className="hint">No teams yet.</p>}
    {cur ? <TeamDialog key={cur.id} t={cur} data={data} onClose={() => setOpen(null)} /> : null}
  </>;
}
