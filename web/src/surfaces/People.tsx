// Settings > People & teams (#102), shown only behind a sign-in. Everyone sees the lists; the controls each person
// may use follow the server's `can` answers (admins: everything; PMs: their own team; members: their own name).
// Admins and PMs also see recent changes (#135): all teams for an admin, their own for a PM. The people list is a
// search with filters and pages (#212), so it stays usable with hundreds of sign-ins; an admin maps teams to sign-in
// groups and decides who is listed. Rows show names and teams; roles, capacity, renames, group mapping and removal sit
// in each row's details panel (#251).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ago, toast } from '../state/store';
import { addTeam, deleteTeam, editPerson, mapTeam, people, peoplePage, renameTeam, ROLE_LABEL, setListSettings, teamHistory, teamSeq, type Change, type People as P, type PeopleFilter, type PeoplePage, type Person, type Role, type Team } from '../state/team';
import { CheckRow, Count, IconButton, Segmented } from '../ui/controls';
import { NumberField, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';
import { CommitInput } from './edparts';
import { AddPerson, PasswordActions } from './PeopleAuth';

/** Run a change; its error, if any, goes to a toast. */
const run = (p: Promise<void>) => { p.catch((e: Error) => toast(e.message)) };
const teamSize = (t: Team) => `${t.name} · ${t.size} ${t.size === 1 ? 'person' : 'people'}`;
/** People per page of the list. */
const PAGE = 25;

/** A row's edit toggle: rare actions unfold in a panel under the row, so the list shows only names and teams. */
function More({ label, open, panel, onToggle }: { label: string; open: boolean; panel: string; onToggle: () => void }) {
  return <IconButton icon="pencil" className="sm quiet pt-mo" label={label} aria-expanded={open} aria-controls={open ? panel : undefined} onClick={onToggle} />;
}

/** An admin's group fields for a team (#212): its group, its PM group and whether its people follow them. */
function TeamGroups({ t }: { t: Team }) {
  const commit = (k: 'group' | 'pm_group', v: string) => { const g = v.trim() || null; if (g !== t[k]) run(mapTeam(t, { [k]: g })) };
  return <>
    <label className="field">Keycloak group<CommitInput className="pt-grp" aria-label={`Keycloak group for ${t.name}`} placeholder="e.g. /teams/data-platform" value={t.group ?? ''} onCommit={v => commit('group', v)} /></label>
    <label className="field">PM group<CommitInput className="pt-grp" aria-label={`PM group for ${t.name}`} placeholder="Optional" value={t.pm_group ?? ''} onCommit={v => commit('pm_group', v)} /></label>
    <div className="field pt-wide">People come from
      <Segmented aria-label={`How ${t.name} gets its people`} attr="data-src" value={t.source} onPick={v => { if (v !== t.source) run(mapTeam(t, { source: v })) }}
        choices={[{ v: 'chains', label: 'Managed in Chains', tip: 'Admins and the team\'s PM add and remove people here' }, { v: 'group', label: 'From Keycloak group', tip: 'Each sign-in puts people on this team from the group, and its PMs from the PM group' }]} />
      {t.source === 'group' ? <span className="hint" id={`pt-rule-${t.id}`}>People in no mapped group have no team.</span> : null}</div>
  </>;
}

function TeamRow({ t, groups }: { t: Team; groups: boolean }) {
  const [open, setOpen] = useState(false);
  const canRename = t.can.includes('rename'), canDelete = t.can.includes('delete'), map = (groups || t.source === 'group') && t.can.includes('map');
  const size = `${t.size} ${t.size === 1 ? 'person' : 'people'}`, panel = `pt-tm-${t.id}`;
  return <li className="pt-row pt-team" data-team={t.id}>
    <span className="pt-who">{open && canRename ? <CommitInput className="pt-name" aria-label={`Team name, ${t.name}`} value={t.name} onCommit={v => { if (v.trim() && v.trim() !== t.name) run(renameTeam(t, v)) }} /> : <span className="pt-name">{t.name}</span>}<span className="pt-meta">{t.follows ? `${size} · from ${t.group ?? ''}` : size}</span></span>
    {canRename || canDelete || map ? <More label={`Details for team ${t.name}`} open={open} panel={panel} onToggle={() => setOpen(!open)} /> : null}
    {open ? <div className="pt-more" id={panel}>
      {map ? <TeamGroups t={t} /> : null}
      {canDelete ? <div className="pt-wide"><Tip tip="Its people and plans are left with no team."><button className="btn sm danger" data-del={t.id} aria-label={`Delete team ${t.name}`} onClick={() => run(deleteTeam(t))}><Ico n="trash" />Delete team</button></Tip></div> : null}
    </div> : null}
  </li>;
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
  if (!open && !name) return <button ref={opener} className="btn sm quiet pt-new-open" id="pt-new-open" onClick={() => setOpen(true)}><Ico n="plus" />New team</button>;
  return <><div className="pt-add"><input id="pt-new" className="pt-name" placeholder="New team name" aria-label="New team name" autoFocus value={name} onChange={e => setName(e.target.value)}
    onKeyDown={e => { if (e.key === 'Enter') add() }} /><button className="btn" id="pt-new-add" disabled={!name.trim()} onClick={add}><Ico n="plus" />Add team</button>
    <button className="btn quiet" onClick={close}>Cancel</button></div>
    {warn && name.trim() ? <p className="ferr" id="pt-new-say" role="alert">Not added. Add the team, or close again to drop it.</p> : null}</>;
}

function PersonRow({ p, data }: { p: Person; data: P }) {
  const [open, setOpen] = useState(false);
  const may = (k: Person['can'][number]) => p.can.includes(k), { me } = data;
  // A PM can only put people in their own team; an admin in any. A team that follows its group takes no one by hand.
  const teams = (me.role === 'admin' ? data.teams : data.teams.filter(t => t.id === me.team_id || t.id === p.team_id)).filter(t => !t.follows || t.id === p.team_id);
  const teamName = data.teams.find(t => t.id === p.team_id)?.name ?? 'No team';
  const roles: Role[] = me.role === 'admin' ? ['admin', 'pm', 'member'] : ['pm', 'member'];
  // A PM adds someone with no team to their own team in one click.
  const add = me.role === 'pm' && me.team_id !== null && p.team_id === null && may('team');
  const panel = `pt-pd-${p.id}`;
  return <li className="pt-row pt-person" data-person={p.id}>
    <span className="pt-who">
      <span className="pt-name">{p.name || p.login}</span>
      <span className="pt-meta">{`${p.login} · ${ROLE_LABEL[p.role]}${p.id === me.id ? ' (you)' : ''}${p.has_password ? ' · Password' : ''}`}{may('capacity') && (p.capacity_pct ?? 100) !== 100 ? <Tip tip={`Works ${p.capacity_pct}% of a full week, which scales their capacity`}><span className="pt-capchip" data-capchip={p.id}>{`${p.capacity_pct}%`}</span></Tip> : null}</span>
    </span>
    {add ? <button className="btn sm pt-join" data-add={p.id} aria-label={`Add ${p.name} to ${data.team?.name ?? 'your team'}`} onClick={() => run(editPerson(p, { team_id: me.team_id }))}><Ico n="plus" />Add to team</button>
      : may('team') ? <Select className="pt-sel" aria-label={`Team for ${p.name}`} value={String(p.team_id ?? '')} onChange={v => run(editPerson(p, { team_id: v ? +v : null }))}
        options={[{ v: '', l: 'No team' }, ...teams.map(t => ({ v: String(t.id), l: t.name }))]} /> : <span className="pt-sel pt-ro">{teamName}</span>}
    {may('name') || may('role') || may('capacity') || may('password') ? <More label={`Details for ${p.name}`} open={open} panel={panel} onToggle={() => setOpen(!open)} /> : <span />}
    {open ? <div className="pt-more" id={panel}>
      {may('name') ? <label className="field">Display name<CommitInput aria-label={`Display name for ${p.login}`} value={p.name} placeholder={p.login} onCommit={v => { if (v.trim() !== p.name) run(editPerson(p, { name: v })) }} /></label> : null}
      {may('role') ? <div className="field">Role<Select className="pt-sel" aria-label={`Role for ${p.name}`} value={p.role} onChange={v => run(editPerson(p, { role: v as Role }))}
        options={roles.map(r => ({ v: r, l: ROLE_LABEL[r] }))} /></div> : null}
      {may('capacity') ? <div className="field"><Tip tip="The share of each working day this person spends on the team's sprints"><span>Capacity %</span></Tip><NumberField className="pt-cap" value={String(p.capacity_pct ?? 100)} min={1} max={100} step={5} aria-label={`Capacity % for ${p.name}`} data-cap={p.id}
        onCommit={v => { const n = Number(v); if (Number.isInteger(n) && n >= 1 && n <= 100 && n !== p.capacity_pct) run(editPerson(p, { capacity_pct: n })); else if (!(Number.isInteger(n) && n >= 1 && n <= 100)) toast('Capacity is a whole percent from 1 to 100.') }} /></div> : null}
      {may('password') ? <PasswordActions p={p} /> : null}
    </div> : null}
  </li>;
}

/** Everyone listed, a page at a time: a search, This team / No team / All, and Previous / Next. Reloads when the
 * lists change (data is a new object then). */
function PeopleList({ data }: { data: P }) {
  const mine = data.me.team_id !== null;
  const [filter, setFilter] = useState<PeopleFilter>(mine ? 'team' : 'all'), [q, setQ] = useState(''), [offset, setOffset] = useState(0);
  const [page, setPage] = useState<PeoplePage | null>(null);
  useEffect(() => {
    let live = true;
    peoplePage(filter, q, offset, PAGE).then(r => { if (live) setPage(r) }).catch((e: Error) => toast('Couldn\'t load people: ' + e.message));
    return () => { live = false };
  }, [filter, q, offset, data]);
  // The list shrank below this page (someone was moved or hidden): back to the last page there is.
  if (page && page.total > 0 && page.offset === offset && offset >= page.total) setOffset(Math.floor((page.total - 1) / PAGE) * PAGE);
  const n = page?.counts, count = (k: keyof NonNullable<typeof n>) => (n ? <Count n={n[k]} /> : null);
  const choices = [...(mine ? [{ v: 'team' as const, label: <>This team{count('team')}</> }] : []), { v: 'none' as const, label: <>No team{count('none')}</> }, { v: 'all' as const, label: <>All{count('all')}</> }];
  const end = page ? Math.min(page.offset + page.people.length, page.total) : 0;
  return <>
    <div className="pt-tools">
      <label className="srch pt-q"><Ico n="search" /><input id="pt-q" type="search" placeholder="Search people by name or sign-in" aria-label="Search people" autoComplete="off" value={q} onChange={e => { setQ(e.target.value); setOffset(0) }} /></label>
      <Segmented id="pt-filter" aria-label="Show" attr="data-pf" value={filter} onPick={v => { setFilter(v); setOffset(0) }} choices={choices} />
    </div>
    {!page ? <p className="hint">Loading…</p> : page.people.length ? <ul className="pt-list" id="pt-people">{page.people.map(p => <PersonRow key={p.id} p={p} data={data} />)}</ul>
      : <p className="hint" id="pt-none">{q.trim() ? 'Nobody matches that search.' : 'Nobody here.'}</p>}
    {page && page.total > PAGE ? <div className="pt-pager" id="pt-pager">
      <span className="pt-meta">{`${page.offset + 1}–${end} of ${page.total}`}</span>
      <button className="btn sm" id="pt-prev" disabled={page.offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}><Ico n="chev-left" />Previous</button>
      <button className="btn sm" id="pt-next" disabled={end >= page.total} onClick={() => setOffset(offset + PAGE)}>Next<Ico n="chev-right" /></button>
    </div> : null}
  </>;
}

/** An admin decides who People & teams lists (#212): people inactive for a while, and people in no mapped group. */
function Listed({ data }: { data: P }) {
  const s = data.settings;
  return <details className="more" id="pt-listed"><summary><Ico n="chev-right" c="cv" />Who is listed</summary>
    <label className="field pt-inact">Hide people who haven't signed in for this many days
      <NumberField id="pt-inactive" min={0} max={3650} value={String(s.inactive_days)} onCommit={v => { const d = Math.round(Number(v)) || 0; if (d !== s.inactive_days) run(setListSettings({ inactive_days: d })) }} /></label>
    <p className="hint">0 lists everyone. Hidden people stay in History and come back when they sign in again.</p>
    {s.groups ? <CheckRow cls="ckf" id="pt-mapped" checked={s.mapped_only} onChange={v => run(setListSettings({ mapped_only: v }))}
      inner={<span>Only list people on a team or in a mapped group<span className="hint">Everyone can still sign in and use plans; the others just aren't listed for team tools.</span></span>} /> : null}
  </details>;
}

/** Recent changes: every team's for an admin, their own team's for a PM; nothing for anyone else. Reloads when the
 * lists change, here or on someone else's screen. */
function Recent({ data }: { data: P }) {
  const { me } = data, scope = me.role === 'admin' ? null : me.role === 'pm' && me.team_id !== null ? me.team_id : undefined;
  const seq = teamSeq.use(), [list, setList] = useState<Change[] | null>(null);
  useEffect(() => {
    if (scope === undefined) return;
    let live = true;
    teamHistory(scope).then(r => { if (live) setList(r) }).catch((e: Error) => toast('Couldn\'t load recent changes: ' + e.message));
    return () => { live = false };
  }, [scope, seq, data]);
  if (scope === undefined) return null;
  return <details className="more" id="pt-recent"><summary><Ico n="chev-right" c="cv" />{scope === null ? 'Recent changes, all teams' : 'Recent changes in your team'}</summary>
    {!list ? <p className="hint">Loading…</p> : list.length ? <ul className="pt-list pt-log" id="pt-log">{list.map(c => <li key={c.seq} className="pt-row"><span className="pt-say">{c.summary}</span><span className="pt-meta">{ago(c.at)}</span></li>)}</ul> : <p className="hint">No changes yet.</p>}
  </details>;
}

const YOU: Record<Role, string> = { admin: 'an admin', pm: 'the PM', member: 'a member' };
export const NO_TEAM = 'You are not on a team yet. Ask your PM to add you to a team.';

/** onDraft and warn: a typed but not yet added team name holds Settings once on closing (#211). */
export function PeopleTeams({ onDraft, warn }: { onDraft: (name: string) => void; warn: boolean }) {
  const data = people.use();
  if (!data) return <p className="muted">Loading people and teams…</p>;
  const { me, team } = data, admin = me.role === 'admin', groups = data.settings.groups;
  return <>
    <p className="hint" id="pt-you">{team ? `You are ${YOU[me.role]} in ${teamSize(team)}.` : admin ? 'You are an admin and not on a team.' : NO_TEAM}</p>
    <h4 className="pt-h">Teams</h4>
    {data.teams.length ? <ul className="pt-list" id="pt-teams">{data.teams.map(t => <TeamRow key={t.id} t={t} groups={groups} />)}</ul> : <p className="hint">No teams yet.</p>}
    {data.canCreateTeam ? <NewTeam onDraft={onDraft} warn={warn} /> : null}
    <h4 className="pt-h">People</h4>
    <PeopleList data={data} />
    {data.canAddPerson ? <AddPerson data={data} /> : null}
    {admin ? <Listed data={data} /> : null}
    <Recent data={data} />
  </>;
}
