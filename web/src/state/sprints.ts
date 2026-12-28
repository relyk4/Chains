// The Calendar's sprints and story point capacity (#105), shared team data behind a sign-in only. Loaded whenever the
// people lists load (on sign-in, on a demo switch, and when the team change counter moves, #135), so they are live the
// same way; null without a sign-in. Who may change them comes from the server (`can_edit`), which enforces it.
import type { Cadence } from '../../../shared/cadence';
import { today } from '../../../shared/dates';
import { currentSprint, type SprintState } from '../../../shared/sprintstate';
import { api, ApiError } from './api';
import { cell } from './cell';
import { calendar, calPick } from './ooo';
import { toast } from './store';
import { moduleOn, people } from './team';
import { useLoad } from './useLoad';

/** workdays: Mon–Fri from start to end, minus the team's holidays. ext_id and board_id: a tracker's ids, for later.
 * pi_id: the PI it belongs to (#227), or null. goal: the sprint goal (#381), one sentence, or null. objectives: how many
 * objectives the team set for it (#582). state (#745): planned, active or closed, the server's answer; started and
 * closed (Unix seconds) and who, for one started and closed by hand or by its tracker; planned_end: the end it had before
 * it closed early. */
export interface Sprint { id: number; team_id: number; name: string; label: string | null; goal: string | null; start: string; end: string; ext_id: string | null; board_id: string | null; rev: number; workdays: number; repeats: boolean; pi_id: number | null; objectives: number;
  state: SprintState; started: number | null; closed: number | null; started_by: string | null; closed_by: string | null; planned_end: string | null; tracker: 'jira' | 'gitlab' | null }
/** "Sprint 4 · Payments": the name, then the optional label (#359). */
export const sprintTitle = (s: { name: string; label?: string | null }) => (s.label ? `${s.name} · ${s.label}` : s.name);
/** A PI (#227): a name for consecutive sprints (sprint_ids, in date order), one of them maybe its IP sprint; start, end
 * and workdays span them (null and 0 with none). ext_id: a tracker's id, for later. */
export interface Pi { id: number; team_id: number; name: string; ext_id: string | null; rev: number; sprint_ids: number[]; ip_sprint_id: number | null; start: string | null; end: string | null; workdays: number; objectives: number; votes: number }
/** A sprint's totals, over the people counted toward capacity only (#556); flagged: people whose planned SP is above
 * what's available and not kept (#106); completed_n: how many people have completed SP entered (#107); not_counted:
 * how many rows are left out. */
export interface Totals { planned_sp: number; available_sp: number; completed_sp: number; flagged: number; completed_n: number; not_counted: number }
/** The team's sprint cadence (#203): the server keeps the running sprint and the next `ahead` made. */
export interface SprintCadence extends Cadence { team_id: number; rev: number }
/** can_edit: change the sprints, by role or privilege (#748); can_setup: also capacity, PIs, the cadence and how sprints
 * start, by role alone. */
export interface Sprints { team_id: number | null; can_edit: boolean; can_setup: boolean; cadence: SprintCadence | null;
  /** The team starts and closes its sprints by hand (#745); missing with no team. */
  by_hand?: boolean; sprints: (Sprint & { totals: Totals })[]; pis: Pi[] }
/** One person's SP in a sprint; rev 0 until anything is set. ooo_days: their OOO working days in the sprint. From the
 * server's one rule (#106, #493): available_sp (1 SP per working day less days off, never below 0); planned_auto when
 * planned_sp follows available because nothing was typed; and flag, on a typed plan only: 'open' when planned is above
 * available, 'ack' when the PM kept it anyway. */
export interface CapRow { person_id: number; name: string; in_team: boolean; planned_sp: number | null; planned_auto: boolean; base_sp: number | null; completed_sp: number | null; ext_id: string | null; rev: number; ooo_days: number; worked_days: number; available_sp: number | null; flag: '' | 'open' | 'ack';
  /** Working days in the sprint less days off, and default capacity % (#204; capacity_pct for the PM and admins only). */
  days: number; capacity_pct?: number;
  /** Counted toward the team's totals in this sprint (#556), and the person's default (cap_counted, the PM and admins only). */
  counted: boolean; cap_counted?: boolean }
/** ended: the sprint is over, so it shows the numbers but no flags. */
/** sp_per_day (#204, the PM and admins only): the team's SP per available day at full capacity, recently; null with
 * no completed SP to go on. */
export interface CapTable { sprint: Sprint; ended: boolean; can_edit: boolean; rows: CapRow[]; totals: Totals; sp_per_day?: number | null }

export const sprints = cell<Sprints | null>(null);
/** The sprint picked on the Capacity tab; null: the current one. */
export const capPick = cell<number | null>(null);
export const capTable = cell<CapTable | null>(null);
/** Per-person velocity (#107): each person's planned and completed SP over the team's last ended sprints. Only for the
 * team's PM and admins; null for everyone else. */
export interface PersonVelocity { person_id: number; name: string; in_team: boolean; sprints: { planned_sp: number | null; completed_sp: number | null; counted: boolean }[] }
export interface TeamVelocity { sprints: { id: number; name: string; start: string; end: string }[]; people: PersonVelocity[] }
export const perPerson = cell<TeamVelocity | null>(null);

/** One tracker value that differs from what's in Chains now (#201, #539): a sprint's name, start or end, or a person's
 * completed SP. The PM accepts it, or leaves the hand-typed value. jira holds GitLab's value too. */
export interface JiraPending { sprint_id: number; sprint: string; field: 'name' | 'start' | 'end' | 'state' | 'completed_sp'; person_id?: number; name?: string; have: string | number | null; jira: string | number }
/** The team's sprint sync from a Jira board (#201) or GitLab iterations (#539, board_id holding the group): null when
 * integrations are off or the team has neither. unmatched and skipped are only for the PM. note: why GitLab sent none. */
export interface JiraSync { source: 'jira' | 'gitlab'; note?: string; team_id: number; enabled: boolean; board_id: string | null; can_sync: boolean; ts: number | null; error: string | null;
  error_ts: number | null; unmatched: { sprint: string; who: string; sp: number }[]; skipped: { sprint: string; why: string }[]; trimmed?: { sprint: string; end: string }[]; pending: JiraPending[] }
export const jiraSync = cell<JiraSync | null>(null);

/** The team's sprint sync, asked only when integrations are on (#255), so a server without them logs no 403; null then,
 * or with neither a Jira board nor a GitLab group. A Jira board wins over a GitLab group. With the tracker itself turned
 * off the line still shows, saying so. */
async function jiraFor(team: number): Promise<JiraSync | null> {
  let from = 'Jira';
  try {
    const on = await api<{ enabled: boolean }>('GET', '/api/integrations');
    if (!on.enabled) return null;
    const j = await api<Omit<JiraSync, 'source'>>('GET', '/api/integrations/jira/sprints?team=' + team);
    if (j.board_id) return { ...j, source: 'jira' };
    from = 'GitLab';
    type GlPending = Omit<JiraPending, 'jira'> & { gitlab: string | number };
    const g = await api<Omit<JiraSync, 'source' | 'board_id' | 'pending'> & { scope: string | null; pending: GlPending[] }>('GET', '/api/integrations/gitlab/sprints?team=' + team);
    return g.scope ? { ...g, source: 'gitlab', board_id: g.scope, pending: g.pending.map(({ gitlab, ...p }) => ({ ...p, jira: gitlab })) } : null;
  } catch (e) { if (!(e instanceof ApiError && e.status === 0)) toast.err(`Couldn't load the ${from} sprint sync: ` + (e as Error).message); return null }
}

let asked = 0;
/** Load the team's sprints and the picked sprint's table; a reply to an older request is dropped. */
async function loadSprints(): Promise<void> {
  const n = ++asked, me = people.get(), { team } = calPick.get();
  if (!moduleOn(me, 'calendar')) { sprints.set(null); capTable.set(null); perPerson.set(null); jiraSync.set(null); return }
  const list = await api<Sprints>('GET', '/api/sprints' + (team === undefined || team === null ? '' : '?team=' + team));
  if (n !== asked) return;
  sprints.set(list);
  const pick = capPick.get(), s = list.sprints.find(x => x.id === pick) ?? currentSprint(list.sprints, today());
  const [t, v, j] = await Promise.all([s ? api<CapTable>('GET', '/api/capacity?sprint=' + s.id) : null,
    list.can_setup && list.team_id !== null ? api<TeamVelocity>('GET', '/api/velocity?team=' + list.team_id) : null,
    list.team_id !== null ? jiraFor(list.team_id) : null]);
  if (n === asked) { capTable.set(t); perPerson.set(v); jiraSync.set(j?.board_id ? j : null) }
}
const reload = () => { loadSprints().catch((e: Error) => toast.err('Couldn\'t load the sprints: ' + e.message)) };
people.subscribe(reload);
calPick.subscribe(reload);
// An OOO change moves OOO days and flags (#106).
calendar.subscribe(reload);
capPick.subscribe(reload);

/** Make a change, then load again. A 409 means someone saved first: say who, and show theirs; null then. Other errors
 * reach the caller, which shows them by the form. */
async function send<T>(method: string, url: string, body: unknown, what: string): Promise<T | null> {
  let out: T | null = null;
  try { out = await api<T>(method, url, body) } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409 || e.body.error !== 'conflict') throw e;
    const by = typeof e.body.updated_by === 'string' ? e.body.updated_by : 'Someone';
    toast.err(`${by} changed ${what} just now, so your change wasn't saved. Showing theirs.`);
  }
  await loadSprints();
  return out;
}
/** send(), as whether it saved. */
const change = async (method: string, url: string, body: unknown, what: string) => await send(method, url, body, what) !== null;
/** A team's sprints as they are now, for a dialog that has been open a while. */
export const sprintsNow = async (team: number) => (await api<Sprints>('GET', '/api/sprints?team=' + team)).sprints;
/** The same, kept while it shows: null reads nothing. */
export const useTeamSprints = (team: number | null) => useLoad(team === null ? null : String(team), () => api<Sprints>('GET', '/api/sprints?team=' + team));
/** What a dialog left open after a 409 says. */
export const CHANGED_SAY = 'Someone changed this sprint just now, so nothing was saved. Check it and try again.';
/** One sprint as it is now, to try again after a 409. */
export const sprintNow = (id: number) => api<Sprint>('GET', '/api/sprints/' + id);
interface SprintFields { name: string; label: string | null; goal: string | null; start: string; end: string }
export async function addSprint(team: number, f: SprintFields) {
  const s = await api<Sprint>('POST', '/api/sprints', { team_id: team, ...f });
  capPick.set(s.id);
}
export const editSprint = (s: Sprint, f: SprintFields) => change('PATCH', '/api/sprints/' + s.id, { ...f, rev: s.rev }, s.name);
export async function deleteSprint(s: Sprint) {
  const gone = await change('DELETE', '/api/sprints/' + s.id, { rev: s.rev }, s.name);
  if (capPick.get() === s.id) capPick.set(null);
  return gone;
}
/** Start a planned sprint with the dialog's edits, close the active one, or open a closed one again (#745). Errors reach
 * the caller; reopenSprint gives the server's note when the planned end no longer fits, null when a 409 refused it. */
export const startSprint = (s: Sprint, f: Omit<SprintFields, 'label'>) => change('POST', `/api/sprints/${s.id}/start`, { ...f, rev: s.rev }, s.name);
export const closeSprint = (s: Sprint) => change('POST', `/api/sprints/${s.id}/close`, { rev: s.rev }, s.name);
export async function reopenSprint(s: Sprint): Promise<string | null> {
  const r = await send<{ note?: string }>('POST', `/api/sprints/${s.id}/reopen`, { rev: s.rev }, s.name);
  return r && (r.note ?? '');
}
/** Whether the team starts and closes its sprints by hand, or they go by their dates. */
export const setByHand = (team: number, on: boolean) => change('PUT', '/api/sprints/mode', { team_id: team, by_hand: on }, 'how sprints start and close');
/** Set the team's cadence (a new one, or a change: the repeating sprints that haven't started are made again). */
export const setCadence = (team: number, c: Cadence, was: SprintCadence | null) =>
  change('PUT', '/api/sprints/cadence', { team_id: team, ...c, rev: was?.rev ?? 0 }, 'the sprint cadence');
/** Stop repeating; every sprint stays. */
export const stopCadence = (c: SprintCadence) => change('DELETE', '/api/sprints/cadence', { team_id: c.team_id, rev: c.rev }, 'the sprint cadence');
// One edit per row at a time: each waits for the one before and sends the rev that one's reply returned, so quick
// edits (three ArrowUps) don't conflict with each other.
const rowRev = new Map<string, number>(), rowQueue = new Map<string, Promise<void>>();
function patchRow(s: Sprint, r: CapRow, body: Partial<Record<'planned_sp' | 'completed_sp', number | null> & { counted: boolean | null }>): Promise<void> {
  const key = `${s.id}:${r.person_id}`;
  const run = async () => {
    const rev = Math.max(rowRev.get(key) ?? 0, r.rev);
    try {
      const row = await api<CapRow>('PATCH', `/api/capacity/${key.replace(':', '/')}`, { ...body, rev });
      rowRev.set(key, row.rev);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e;
      const by = typeof e.body.updated_by === 'string' ? e.body.updated_by : 'Someone';
      toast.err(`${by} changed ${r.name}'s SP just now, so your change wasn't saved. Showing theirs.`);
    }
  };
  const p = (rowQueue.get(key) ?? Promise.resolve()).then(run, run);
  rowQueue.set(key, p.catch(() => {}));
  return p.then(() => loadSprints());
}
/** Set one person's planned or completed SP (null clears it; for planned SP, back to auto). */
export const setSp = (s: Sprint, r: CapRow, k: 'planned_sp' | 'completed_sp', v: number | null) => patchRow(s, r, { [k]: v });
/** Count one person toward this sprint's totals or not (#556); null follows their default again. */
export const setCounted = (s: Sprint, r: CapRow, v: boolean | null) => patchRow(s, r, { counted: v });
/** Keep anyway (on), or take it back. */
export const keepAnyway = (s: Sprint, r: CapRow, on: boolean) => change(on ? 'POST' : 'DELETE', `/api/capacity/${s.id}/${r.person_id}/ack`, {}, `${r.name}'s SP`);

interface PiFields { name?: string; ext_id?: string | null; sprint_ids?: number[]; ip_sprint_id?: number | null }
/** Add a PI (#227); errors reach the form. */
export async function addPi(team: number, f: PiFields) { await api('POST', '/api/pis', { team_id: team, ...f }); await loadSprints() }
export const editPi = (p: Pi, f: PiFields) => change('PATCH', '/api/pis/' + p.id, { ...f, rev: p.rev }, p.name);
export const deletePi = (p: Pi) => change('DELETE', '/api/pis/' + p.id, { rev: p.rev }, p.name);
/** Copy the planned SP set by hand in the sprint before `s`. from: that sprint; n: how many people's changed here; undo:
 * puts each back (auto rows to auto), unless someone has changed it since. */
export async function copyForward(s: Sprint): Promise<{ from: string; n: number; undo: () => Promise<number> }> {
  const url = '/api/capacity?sprint=' + s.id, was = await api<CapTable>('GET', url), now = await api<CapTable & { copied_from: number }>('POST', `/api/capacity/${s.id}/copy`, {});
  const same = (a: CapRow, b: CapRow) => a.planned_sp === b.planned_sp && a.planned_auto === b.planned_auto;
  const moved = now.rows.flatMap(r => { const w = was.rows.find(x => x.person_id === r.person_id); return w && !same(w, r) ? [{ w, r }] : [] });
  await loadSprints();
  return {
    from: sprints.get()?.sprints.find(x => x.id === now.copied_from)?.name ?? 'the sprint before', n: moved.length,
    undo: async () => {
      const cur = (await api<CapTable>('GET', url)).rows;
      const mine = moved.flatMap(({ w, r }) => { const c = cur.find(x => x.person_id === r.person_id); return c && same(c, r) ? [{ w, c }] : [] });
      await Promise.all(mine.map(({ w, c }) => setSp(s, c, 'planned_sp', w.planned_auto ? null : w.planned_sp)));
      return moved.length - mine.length;
    },
  };
}

/** Sync the team's sprints from Jira now (#201). A failed sync still loads, so its error shows on the line. */
export async function syncJira(team: number, src: JiraSync['source']) {
  try { await api('POST', `/api/integrations/${src}/sprints`, { team_id: team }) } finally { await loadSprints() }
}
/** Take Jira's value for one pending difference. */
export async function acceptJira(team: number, src: JiraSync['source'], p: JiraPending) {
  await api('POST', `/api/integrations/${src}/sprints/accept`, { team_id: team, sprint_id: p.sprint_id, field: p.field, ...(p.person_id === undefined ? {} : { person_id: p.person_id }) });
  await loadSprints();
}
