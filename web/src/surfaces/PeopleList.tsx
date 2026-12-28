// People & teams > People (#428): one toolbar (search, filter chips, Group by, Add person) over one table of people.
// The team filter and the search run on the server a page at a time (#212); role, password sign-in, last seen and
// grouping aren't server filters, so while one is on the page loads every page of the team filter and search, then
// filters, groups and pages here. A row its viewer may change opens Edit; its ⋯ menu holds the rest.
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { ago, toast } from '../state/store';
import { editPerson, peopleAll, peoplePage, ROLE_LABEL, type People as P, type PeopleFilter, type Person, type Role } from '../state/team';
import { Count, IconButton } from '../ui/controls';
import { Checkbox, Select } from '../ui/fields';
import { Ico } from '../ui/Icon';
import { Check, Item, Menu, Sep } from '../ui/menus';
import { RowMenu, Skeleton } from '../ui/parts';
import { Tip } from '../ui/Tip';
import { Avatar } from '../ui/Avatar';
import { SearchField } from '../ui/SearchField';
import { NOT_COUNTED_TIP } from './Capacity';
import { AddPerson, PasswordDialog } from './PeopleAuth';
import { PersonEdit } from './PersonEdit';
import { PrivChip } from './Privileges';
import { BulkBar } from './TeamMembers';

/** People per page of the list. */
const PAGE = 25;
type Seen = 'today' | 'week' | 'old' | 'never';
type Group = 'none' | 'team' | 'role';
interface Filters { team: '' | 'none' | number; role: '' | Role; pwd: '' | 'on' | 'off'; seen: '' | Seen }
const NONE: Filters = { team: '', role: '', pwd: '', seen: '' };
const SEEN: Record<Seen, string> = { today: 'Today', week: 'This week', old: '30+ days ago', never: 'Never' };
const ROLES: Role[] = ['admin', 'pm', 'member'];
const DAY = 86400;

/** Which Last seen choices a sign-in time falls in: today is since midnight, this week the last 7 days. */
function seenIn(ts: number | null | undefined, s: Seen) {
  if (ts == null) return s === 'never';
  const now = Date.now() / 1000, midnight = new Date().setHours(0, 0, 0, 0) / 1000;
  return s === 'today' ? ts >= midnight : s === 'week' ? ts >= now - 7 * DAY : s === 'old' ? ts < now - 30 * DAY : false;
}

/** One filter chip: a button naming the filter (and its pick) that opens its choices; once picked, an × beside it
 * removes it. Picking the current choice again also clears it. */
function Chip<K extends string>({ id, label, value, choices, onPick }: { id: string; label: string; value: K | ''; choices: { v: K; l: string; n?: number | null }[]; onPick: (v: K | '') => void }) {
  const on = choices.find(c => c.v === value);
  return <span className={'pt-chip' + (on ? ' on' : '')}>
    <Menu id={'pt-f-' + id} label={label} trigger={<button className="pt-chip-b" id={'pt-fb-' + id} aria-haspopup="menu">{on ? `${label}: ${on.l}` : label}<Ico n="chev-down" /></button>}>
      {choices.map(c => <Check key={c.v} id={`pt-fo-${id}-${c.v}`} checked={c.v === value} onSelect={() => onPick(c.v === value ? '' : c.v)}>{c.l}{c.n != null ? <Count n={c.n} /> : null}</Check>)}
    </Menu>
    {on ? <IconButton icon="x" className="pt-chip-x" data-clear={id} label={`Remove filter ${label}: ${on.l}`} onClick={() => onPick('')} /> : null}
  </span>;
}

function PersonRow({ p, data, picked, onPick }: { p: Person; data: P; picked: boolean | null; onPick: (p: Person, on: boolean) => void }) {
  const [dlg, setDlg] = useState<'' | 'edit' | 'set' | 'off'>('');
  const may = (k: Person['can'][number]) => p.can.includes(k), { me } = data;
  // A PM adds someone with no team to their own team in one click.
  const join = me.role === 'pm' && me.team_id !== null && p.team_id === null && may('team');
  const edit = may('name') || may('role') || may('capacity') || may('team'), pwd = may('password');
  const team = data.teams.find(t => t.id === p.team_id)?.name, who = p.name || p.login;
  // The row opens Edit, as a team's row opens its dialog. Its own buttons keep their clicks, and so do the menu and
  // dialogs: React passes their clicks up through the portal, but they aren't inside the row's DOM.
  const open = (e: MouseEvent<HTMLTableRowElement>) => { const t = e.target as Element; if (!dlg && e.currentTarget.contains(t) && !t.closest('button')) setDlg('edit') };
  return <tr className={'pt-person' + (edit ? ' pt-click' : '')} data-person={p.id} onClick={edit ? open : undefined}>
    {picked === null ? null : <td className="pt-c-sel"><Checkbox checked={picked} aria-label={`Select ${who}`} onChange={v => onPick(p, v)} /></td>}
    <td className="pt-who"><Avatar name={p.name || p.login} who={p.id} size="lg" />
      <span className="pt-nm"><span className="pt-name" data-tip={who} data-tipcut>{who}{p.id === me.id ? <span className="pt-self"> (you)</span> : null}</span><span className="pt-meta">{p.login}</span></span></td>
    <td className="pt-c-role"><span className={'chip pt-role ' + p.role}>{ROLE_LABEL[p.role]}</span>
      {may('capacity') && (p.capacity_pct ?? 100) !== 100 ? <span className="pt-capchip" data-capchip={p.id}>{`${p.capacity_pct}%`}</span> : null}
      {may('capacity') && p.cap_counted === false ? <Tip tip={NOT_COUNTED_TIP}><span className="pt-capchip" data-capcount={p.id}>Not counted</span></Tip> : null}
      <PrivChip p={p} data={data} /></td>
    <td className={'pt-c-team' + (team ? '' : ' pt-ro')}>{team ?? 'No team'}</td>
    <td className="pt-c-seen pt-ro">{p.last_seen ? ago(p.last_seen) : 'Never signed in'}</td>
    <td className="pt-c-act">{edit || pwd || join ? <RowMenu id={'pt-pm-' + p.id} className="pt-mo" label={`Actions for ${who}`}>
      {edit ? <Item data-pe="edit" onSelect={() => setDlg('edit')}><Ico n="pencil" />Edit…</Item> : null}
      {join ? <Item data-add={String(p.id)} onSelect={() => { editPerson(p, { team_id: me.team_id }).catch((e: Error) => toast.err(e.message)) }}><Ico n="plus" />{`Add to ${data.team?.name ?? 'your team'}`}</Item> : null}
      {pwd && (edit || join) ? <Sep /> : null}
      {pwd ? <Item data-pwd-set={String(p.id)} onSelect={() => setDlg('set')}><Ico n="lock" />Set temporary password…</Item> : null}
      {pwd && p.has_password ? <Item data-pwd-off={String(p.id)} onSelect={() => setDlg('off')}><Ico n="unlock" />Turn off password sign-in…</Item> : null}
    </RowMenu> : null}
      {dlg === 'edit' ? <PersonEdit p={p} data={data} onClose={() => setDlg('')} /> : dlg ? <PasswordDialog p={p} mode={dlg} self={p.id === me.id} onClose={() => setDlg('')} /> : null}</td>
  </tr>;
}

/** Rows, under a header per group (with its count across every page) when grouped. */
function Rows({ list, data, group, counts, sel, onPick }: { list: Person[]; data: P; group: Group; counts: Map<string, number>; sel: Map<number, Person> | null; onPick: (p: Person, on: boolean) => void }) {
  const out: ReactNode[] = [];
  let last: string | null = null;
  for (const p of list) {
    const k = groupKey(p, group, data);
    if (group !== 'none' && k !== last) out.push(<tr key={'g' + k} className="pt-gh" data-group={k}><th colSpan={sel ? 6 : 5} scope="colgroup">{groupLabel(k, group, data)}<span className="cnt">{counts.get(k) ?? 0}</span></th></tr>);
    last = k;
    out.push(<PersonRow key={p.id} p={p} data={data} picked={sel ? sel.has(p.id) : null} onPick={onPick} />);
  }
  return <>{out}</>;
}
/** A team the list doesn't know (one you can't see) groups under No team, with those on none. */
const groupKey = (p: Person, g: Group, data: P) => g === 'team' ? (data.teams.some(t => t.id === p.team_id) ? String(p.team_id) : '') : g === 'role' ? p.role : '';
const groupLabel = (k: string, g: Group, data: P) => g === 'role' ? ROLE_LABEL[k as Role] : data.teams.find(t => String(t.id) === k)?.name ?? 'No team';

export function PeopleList({ data }: { data: P }) {
  const [f, setF] = useState<Filters>(NONE), [group, setGroup] = useState<Group>('none'), [q, setQ] = useState(''), [offset, setOffset] = useState(0);
  const [got, setGot] = useState<{ people: Person[]; total: number; all: boolean; none: number | null } | null>(null);
  const local = !!(f.role || f.pwd || f.seen || group !== 'none');
  const filter: PeopleFilter = f.team === '' ? 'all' : f.team === 'none' ? 'none' : 'team', team = typeof f.team === 'number' ? f.team : undefined;
  // Reloads when the lists change (data is a new object then).
  useEffect(() => {
    let live = true;
    (local ? peopleAll(filter, q, team).then(people => ({ people, total: people.length, all: true, none: null }))
      : peoplePage(filter, q, offset, PAGE, team).then(r => ({ people: r.people, total: r.total, all: false, none: r.counts.none })))
      .then(r => { if (live) setGot(r) }).catch((e: Error) => toast.err('Couldn\'t load people: ' + e.message));
    return () => { live = false };
  }, [filter, team, q, offset, local, data]);
  const set = (patch: Partial<Filters>) => { setF({ ...f, ...patch }); setOffset(0) };
  // Ticked people (#489), kept across pages and searches; admins and PMs only. Each one as the list now has them.
  const [ticked, setTicked] = useState<Map<number, Person>>(() => new Map()), bulk = data.me.role === 'admin' || data.me.role === 'pm';
  const pick = (p: Person, on: boolean) => setTicked(t => { const m = new Map(t); if (on) m.set(p.id, p); else m.delete(p.id); return m });
  const picked = [...ticked.values()].map(p => got?.people.find(x => x.id === p.id) ?? p);
  // Filtered, then sorted by group (stable, so names stay in order inside each), then this page of it.
  const rows = got?.all ? got.people.filter(p => (!f.role || p.role === f.role) && (!f.pwd || !!p.has_password === (f.pwd === 'on')) && (!f.seen || seenIn(p.last_seen, f.seen))) : got?.people ?? [];
  const order = group === 'team' ? data.teams.map(t => String(t.id)).concat('') : ROLES as string[];
  const sorted = group === 'none' ? rows : [...rows].sort((a, b) => order.indexOf(groupKey(a, group, data)) - order.indexOf(groupKey(b, group, data)));
  const counts = new Map<string, number>(); for (const p of sorted) { const k = groupKey(p, group, data); counts.set(k, (counts.get(k) ?? 0) + 1) }
  const total = got ? (got.all ? sorted.length : got.total) : 0, shown = got?.all ? sorted.slice(offset, offset + PAGE) : sorted;
  // The list shrank below this page (someone was moved or hidden): back to the last page there is.
  if (got && total > 0 && offset >= total && (got.all || got.people.length === 0)) setOffset(Math.floor((total - 1) / PAGE) * PAGE);
  const end = Math.min(offset + shown.length, total), pwd = data.me.has_password !== undefined;
  const filtered = !!(f.team !== '' || f.role || f.pwd || f.seen);
  return <>
    <div className="pt-tools">
      {/* Finding on the left wraps within itself, so Group by and Add person keep their place on the right. */}
      <div className="pt-find">
        <SearchField className="pt-q" id="pt-q" placeholder="Search by name or username" label="Search people" value={q} onChange={v => { setQ(v); setOffset(0) }} />
        <div className="pt-chips" role="group" aria-label="Filters">
          <Chip id="team" label="Team" value={f.team === '' ? '' : String(f.team)} onPick={v => set({ team: v === '' || v === 'none' ? v : +v })}
            choices={[...data.teams.map(t => ({ v: String(t.id), l: t.name })), { v: 'none', l: 'No team', n: got?.none }]} />
          <Chip id="role" label="Role" value={f.role} onPick={v => set({ role: v })} choices={ROLES.map(r => ({ v: r, l: ROLE_LABEL[r] }))} />
          {pwd ? <Chip id="pwd" label="Password sign-in" value={f.pwd} onPick={v => set({ pwd: v })} choices={[{ v: 'on', l: 'On' }, { v: 'off', l: 'Off' }]} /> : null}
          <Chip id="seen" label="Last seen" value={f.seen} onPick={v => set({ seen: v })} choices={(Object.keys(SEEN) as Seen[]).map(s => ({ v: s, l: SEEN[s] }))} />
          {filtered ? <button className="btn sm quiet" id="pt-clear" onClick={() => set(NONE)}>Clear filters</button> : null}
        </div>
      </div>
      <div className="pt-act">
        <label className="pt-grp-by">Group by<Select id="pt-group" aria-label="Group by" value={group} onChange={v => { setGroup(v as Group); setOffset(0) }} options={[{ v: 'none', l: 'None' }, { v: 'team', l: 'Team' }, { v: 'role', l: 'Role' }]} /></label>
        {data.canAddPerson ? <AddPerson data={data} /> : null}
      </div>
    </div>
    {/* With people ticked, their toolbar takes the header row's place, so the list doesn't move. */}
    {bulk && ticked.size && !(got && shown.length) ? <BulkBar sel={picked} data={data} onClear={() => setTicked(new Map())} /> : null}
    {!got ? <Skeleton label="Loading" /> : shown.length ? <table className="pt-tbl" id="pt-people">
      <thead><tr>{bulk ? <th scope="col" className="pt-c-sel"><Checkbox aria-label="Select everyone on this page" checked={shown.every(p => ticked.has(p.id)) ? true : shown.some(p => ticked.has(p.id)) ? 'indeterminate' : false}
        onChange={v => { const m = new Map(ticked); for (const p of shown) { if (v) m.set(p.id, p); else m.delete(p.id) } setTicked(m) }} /></th> : null}{bulk && ticked.size
        ? <td colSpan={5} className="pt-bulk-cell"><BulkBar sel={picked} data={data} onClear={() => setTicked(new Map())} /></td>
        : <><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Team</th><th scope="col">Last seen</th><th scope="col"><span className="vh">Actions</span></th></>}</tr></thead>
      <tbody><Rows list={shown} data={data} group={group} counts={counts} sel={bulk ? ticked : null} onPick={pick} /></tbody>
    </table> : <p className="hint" id="pt-none">{q.trim() || filtered ? 'Nobody matches.' : 'Nobody here.'}</p>}
    {got && total > PAGE ? <div className="pt-pager" id="pt-pager">
      <span className="pt-meta">{`${offset + 1}–${end} of ${total}`}</span>
      <button className="btn sm" id="pt-prev" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}><Ico n="chev-left" />Previous</button>
      <button className="btn sm" id="pt-next" disabled={end >= total} onClick={() => setOffset(offset + PAGE)}>Next<Ico n="chev-right" /></button>
    </div> : null}
  </>;
}
