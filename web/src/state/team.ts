// Shared team data (#102, #135), behind a sign-in only: who you are, the people list and the teams. Loaded when the
// store learns who is signed in (and again when demo sign-in switches person); null without a sign-in, so nothing
// shows. What each person may change comes from the server (`can`), which also enforces it.
// Live: on the plans' timer, the page asks the server's change counter "anything new since N?" and loads the lists
// again only when something changed. Edits send each record's rev; a stale one gets 409 and the record as it is now.
import { api, ApiError } from './api';
import { cell } from './cell';
import { POLL_MS, setView, store, toast } from './store';

export type Role = 'admin' | 'pm' | 'member';
/** A privilege on one team; sprints: manage its sprints. */
export interface Grant { team_id: number; priv: 'sprints' }
export const grant = (team_id: number): Grant => ({ team_id, priv: 'sprints' });
export const sameGrants = (a: readonly Grant[], b: readonly Grant[]) => a.length === b.length && a.every(x => b.some(y => x.team_id === y.team_id && x.priv === y.priv));
/** Someone with this role, on team `on`, leads `team` anyway: a privilege there adds nothing. */
export const roleLeads = (role: Role, on: number | null, team: number | null) => role === 'admin' || role === 'pm' && team !== null && on === team;
export interface Person { id: number; login: string; name: string; team_id: number | null; role: Role; rev: number; can: ('name' | 'team' | 'role' | 'capacity' | 'privs' | 'password')[];
  /** What they may do on a team beyond their role (#748); only for themselves and with 'privs' in can. */
  privs?: Grant[];
  /** Built-in sign-in (#395): they can sign in with a password. */
  has_password?: boolean;
  /** The only admin who can sign in, so their password can't be turned off (#691); on the people page's rows. */
  only_admin?: boolean;
  /** Default capacity in percent (#204); only for the team's PM and admins (with 'capacity' in can). */
  capacity_pct?: number;
  /** Counted toward the team's capacity totals (#556); likewise only with 'capacity' in can. */
  cap_counted?: boolean;
  /** Their last sign-in, in seconds; null: never. */
  last_seen?: number | null }
/** A team; group and pm_group: its sign-in groups (#212); follows: its people come from its group at each sign-in;
 * holds: for whoever may delete the team, what deleting it deletes and the plans it leaves with no team (#581). */
export interface Team { id: number; name: string; size: number; rev: number; group: string | null; pm_group: string | null; source: 'chains' | 'group'; follows: boolean; can: ('rename' | 'delete' | 'map')[];
  holds?: { sprints: number; pis: number; objectives: number; plans: number } }
/** Who People & teams lists (#212); groups: the server reads sign-in groups, so teams can follow them. */
export interface ListSettings { inactive_days: number; mapped_only: boolean; groups: boolean }
/** A module (#181) and whether it is in use; locked: the server turned it off, so Settings can't turn it on; options:
 * settings within it an admin switches (#200, #202). */
/** needs (#331): the module this one builds on; it's off while that one is. access (#429): who may use it, among the
 * levels an admin may pick; can: what you may do with it. */
export interface Module { id: string; name: string; description: string; on: boolean; locked: boolean; options: { id: string; name: string; on: boolean }[]; needs?: string;
  access: Access; levels: Access[]; can: ('view' | 'change')[] }
/** all: everyone; view: everyone sees it, PMs and admins change it; pm: PMs and admins only. */
export type Access = 'all' | 'view' | 'pm';
export interface People { me: Person; team: Team | null; canCreateTeam: boolean; canAddPerson: boolean; teams: Team[]; modules: Module[]; settings: ListSettings }
/** One page of GET /api/people?limit= (#212). counts are before the search. */
export interface PeoplePage { people: Person[]; total: number; offset: number; limit: number; counts: { team: number; none: number; all: number } }
export type PeopleFilter = 'team' | 'none' | 'all';
/** One line of a team's history (GET /api/team/history). */
export interface Change { seq: number; at: number; by: string | null; kind: string; summary: string }
interface Me { signin: boolean; person: Person | null; team: Team | null; can_create_team?: boolean; can_add_person?: boolean; modules: Module[] }

export const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', pm: 'PM', member: 'Member' };
export const people = cell<People | null>(null);
/** Is the module on, for you? Off while its access level (#429) keeps it from you; never without a sign-in, where
 * modules don't apply. */
export const moduleOn = (p: People | null, id: string) => { const m = p?.modules.find(x => x.id === id); return !!m?.on && m.can.includes('view') };
/** May you see this team's sprints and PIs? Yours, any for an admin, and one whose sprints you may manage (#748): the
 * server's seesSprints(), so a page needn't ask only to be refused. */
export const seesSprints = (p: People | null, team: number) => !!p && (p.me.role === 'admin' || p.me.team_id === team || !!p.me.privs?.some(g => g.priv === 'sprints' && g.team_id === team));
/** May you change the module's data (#429)? */
export const moduleCan = (p: People | null, id: string) => !!p?.modules.find(m => m.id === id)?.can.includes('change');

/** Why an open module left: its access level (#429) now keeps it from you, or it was turned off (`off`). */
function gone(p: People, id: string, off: string) {
  const m = p.modules.find(x => x.id === id);
  return m?.on && !m.can.includes('view') ? `${m.name} is for PMs and admins now.` : off;
}

let asked = 0;
/** Fetch everything again; a reply to an older request (someone else signed in since) is dropped. */
export async function loadPeople(): Promise<void> {
  const n = ++asked;
  if (store.get().signin === null) { people.set(null); return }
  const [me, ts, st] = await Promise.all([api<Me>('GET', '/api/me'), api<Team[]>('GET', '/api/teams'), api<ListSettings>('GET', '/api/teams/settings')]);
  if (n !== asked || !me.person) return;
  const next = { me: me.person, team: me.team, canCreateTeam: !!me.can_create_team, canAddPerson: !!me.can_add_person, teams: ts, modules: me.modules, settings: st };
  people.set(next);
  // The Calendar was turned off while open here: back to the plan.
  if (store.get().v.calendar && !moduleOn(next, 'calendar')) { setView({ calendar: false }); toast('The Calendar was turned off.') }
  if (store.get().v.decisions && !moduleOn(next, 'decisions')) { setView({ decisions: false }); toast(gone(next, 'decisions', 'The Decision log was turned off.')) }
  if (store.get().v.raid && !moduleOn(next, 'raid')) { setView({ raid: false }); toast(gone(next, 'raid', 'Risks & issues was turned off.')) }
  if (store.get().v.roadmap && !moduleOn(next, 'roadmap')) { setView({ roadmap: false }); toast(gone(next, 'roadmap', 'The High-level roadmap was turned off.')) }
  if (store.get().v.report && !moduleOn(next, 'reports')) { setView({ report: false }); toast(gone(next, 'reports', 'The Status report was turned off.')) }
  if (store.get().v.pio && !(moduleOn(next, 'objectives') && moduleOn(next, 'calendar'))) {
    setView({ pio: false }); toast(moduleOn(next, 'calendar') ? gone(next, 'objectives', 'Objectives were turned off.') : 'Objectives need the Calendar, which was turned off.');
  }
}

/** Make a change, then load the lists again; whether it was made. A 409 means someone saved first: say who, and show
 * theirs. Other errors reach the caller, which shows them. */
const change = (method: string, url: string, body: unknown, what: string) => make(() => api(method, url, body), what);
async function make(send: () => Promise<unknown>, what: string) {
  let made = true;
  try { await send() } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409) throw e;
    const by = typeof e.body.updated_by === 'string' ? e.body.updated_by : 'Someone';
    toast.err(`${by} changed ${what} just now, so your change wasn't saved. Showing theirs.`);
    made = false;
  }
  await loadPeople();
  return made;
}
export const addTeam = (name: string) => change('POST', '/api/teams', { name }, 'the teams');
export const renameTeam = (t: Team, name: string) => change('PATCH', '/api/teams/' + t.id, { name, rev: t.rev }, t.name);
export const deleteTeam = (t: Team) => change('DELETE', '/api/teams/' + t.id, { rev: t.rev }, t.name);
type PersonPatch = { name?: string; team_id?: number | null; role?: Role; capacity_pct?: number; cap_counted?: boolean; privs?: Grant[] };
/** Each person's rev after this page's own last change to them: the People list, read again after a change, still has the
 * one before for a moment, and a second change by then isn't someone else's. */
const mine = new Map<number, number>();
async function patchPerson(p: Person, patch: PersonPatch) {
  // privs is the whole list as it was shown, so it goes with the rev it was shown at.
  const rev = patch.privs ? p.rev : Math.max(p.rev, mine.get(p.id) ?? 0);
  try { mine.set(p.id, (await api<Person>('PATCH', '/api/people/' + p.id, { ...patch, rev })).rev) } catch (e) { mine.delete(p.id); throw e }
}
export const editPerson = (p: Person, patch: PersonPatch) => make(() => patchPerson(p, patch), p.name);
/** Count someone toward the team's capacity or not (#556), from a Capacity row, which has no person rev: a switch, so
 * the last one wins. */
export const setCapCounted = (id: number, name: string, on: boolean) => change('PATCH', '/api/people/' + id, { cap_counted: on }, name);
/** Put several people on a team, or on none (#489): one PATCH each, so each is its own logged change, then the lists
 * once. You go last, since taking yourself off your team ends your say over the rest. Says who wasn't changed and why. */
export async function setTeams(list: Person[], team: number | null, me: number): Promise<string[]> {
  const failed: string[] = [];
  for (const p of [...list].sort((a, b) => Number(a.id === me) - Number(b.id === me))) {
    try { await patchPerson(p, { team_id: team }) } catch (e) {
      failed.push(`${p.name || p.login}: ${e instanceof ApiError && e.status === 409 ? 'someone else changed them just now' : (e as Error).message}`);
    }
  }
  await loadPeople();
  return failed;
}
/** Built-in sign-in (#395): an admin or PM adds someone with a temporary password; a PM's join the PM's team. */
export const addPerson = (b: { login: string; name: string; password: string; team_id: number | null; role?: Role }) => change('POST', '/api/people', b, 'the people');
/** A temporary password they must change at their next sign-in; their sessions end. */
export const setTempPassword = (p: Person, password: string) => change('PUT', `/api/people/${p.id}/password`, { password }, p.name);
/** Password sign-in off for them; their sessions end. */
export const dropPassword = (p: Person) => change('DELETE', `/api/people/${p.id}/password`, {}, p.name);
/** An admin maps a team to its sign-in groups, or switches whether it follows them (#212). */
export const mapTeam = (t: Team, patch: { group?: string | null; pm_group?: string | null; source?: Team['source'] }) => change('PATCH', '/api/teams/' + t.id, { ...patch, rev: t.rev }, t.name);
/** An admin changes who People & teams lists (#212). */
export async function setListSettings(patch: Partial<Omit<ListSettings, 'groups'>>): Promise<void> {
  await api('PATCH', '/api/teams/settings', patch);
  await loadPeople();
}
/** One page of the people list: a filter, a search and where the page starts. byName: the search looks at names only, for
 * lists that don't show the sign-in id. */
export function peoplePage(filter: PeopleFilter, q: string, offset: number, limit: number, team?: number, byName = false): Promise<PeoplePage> {
  const s = new URLSearchParams({ filter, q, offset: String(offset), limit: String(limit), ...team === undefined ? {} : { team: String(team) }, ...byName ? { by: 'name' } : {} });
  return api<PeoplePage>('GET', '/api/people?' + s.toString());
}
/** Every page of a filter and search, for filters and grouping the server doesn't do (#428). */
export async function peopleAll(filter: PeopleFilter, q: string, team?: number): Promise<Person[]> {
  const out: Person[] = [];
  for (let total = 1; out.length < total;) { const r = await peoplePage(filter, q, out.length, 200, team); out.push(...r.people); total = r.people.length ? r.total : 0 }
  return out;
}
/** Everyone listed (GET /api/people without a limit), for the Teams tab's PMs. */
export const listedPeople = () => api<Person[]>('GET', '/api/people');
/** An admin turns a module on or off; everyone's page follows on its next poll. */
export async function setModule(id: string, on: boolean): Promise<void> {
  await api('PATCH', '/api/modules/' + id, { on });
  await loadPeople();
}
/** An admin sets who may use a module (#429). */
export async function setModuleAccess(id: string, access: Access): Promise<void> {
  await api('PATCH', '/api/modules/' + id, { access });
  await loadPeople();
}
/** An admin switches one of a module's options (#200). */
export async function setModuleOption(id: string, opt: string, on: boolean): Promise<void> {
  await api('PATCH', '/api/modules/' + id, { options: { [opt]: on } });
  await loadPeople();
}
export const teamHistory = (team: number | null) => api<Change[]>('GET', '/api/team/history?limit=30' + (team === null ? '' : '&team=' + team));

// ------------------------------------------------------------------ live updates
// While the tab is visible and someone is signed in, ask the counter every POLL_MS, and at once when the tab shows again.
let pollT: ReturnType<typeof setTimeout> | undefined, since: number | null = null;
function pollLater() { clearTimeout(pollT); if (people.get() && document.visibilityState !== 'hidden') pollT = setTimeout(() => void poll(), POLL_MS) }
async function poll() {
  clearTimeout(pollT);
  try {
    const r = await api<{ seq: number; changes: unknown[] }>('GET', '/api/team/changes' + (since === null ? '' : '?since=' + since));
    const moved = since !== null && r.changes.length > 0;
    since = r.seq;
    if (moved) await loadPeople();
  } catch { /* the plans' poll shows the connection state; try again on the next tick */ }
  pollLater();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clearTimeout(pollT); else if (people.get()) void poll() });

// Whoever is signed in decides what loads: on boot, and on every demo switch.
let seen: string | null = null;
store.subscribe(() => {
  const s = store.get().signin;
  if (s === seen) return;
  seen = s; since = null; clearTimeout(pollT);
  loadPeople().then(() => poll()).catch((e: Error) => { people.set(null); toast.err('Couldn\'t load people and teams: ' + e.message) });
});
