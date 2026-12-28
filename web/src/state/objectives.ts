// Objectives (#331, #370): the set (a team's objectives for one period: a PI, sprint, quarter or year, decision 117) the
// Objectives page (#357) or the Team tab's summary shows, its objectives and its confidence vote. Every set is asked for
// by team and period key. Live like Scrum poker (decision 92): while a set is shown the page asks GET
// /api/objectives?team=T&period=K&rev=R every second and gets the section only when it changed. Nothing polls while the
// tab is hidden. Who may change what comes from the server.
import type { KeyResult, Level } from '../../../shared/objectives';
import { api, ApiError } from './api';
import { cell } from './cell';
import { pollChat } from './chat';
import { setView, toast } from './store';
import { people } from './team';

/** A linked plan item; plan_name and name are null when the plan or the item is gone. */
export interface ItemLink { plan: string; item: string; plan_name: string | null; name: string | null; type: string | null }
export interface Objective { id: number; team_id: number; title: string; stretch: boolean; planned_bv: number; actual_bv: number | null; items: ItemLink[];
  /** Measurable key results (#407); [] with none. */
  key_results: KeyResult[]; rev: number }
/** counts[0]: how many voted 1. ballots: who voted what, lowest first; reasons: a low vote's why. Everyone sees both. */
export interface Vote {
  open: boolean; count: number; average: number | null; counts: number[]; mine: { value: number; reason: string | null } | null;
  ballots: { person_id: number; name: string; value: number }[]; reasons: { person_id: number; name: string; value: number; reason: string }[];
}
/** Which set: a team and a period key ("pi:4", "sprint:12", "quarter:2026-Q3", "year:2026"). */
export interface SetKey { team: number; period: string }
export interface PiSection {
  /** Who the section was built for (person, role, team); the server reuses a revision only for the same. name: the
   * period's ("PI 4", "Q3 2026"). */
  period: string; level: Level; name: string; team_id: number; rev: number; viewer: string; can_edit: boolean; can_vote: boolean; objectives: Objective[];
  predictability: { planned: number; actual: number; pct: number | null }; vote: Vote;
}
export interface ObjectiveFields { title?: string; stretch?: boolean; planned_bv?: number; actual_bv?: number | null; items?: { plan: string; item: string }[]; key_results?: KeyResult[] }

export const piSection = cell<PiSection | null>(null);
/** Why the set watched can't be shown, when it never loaded; '' otherwise. */
export const piErr = cell('');

/** The Objectives page's team and period (#357); null: your team (an admin's first), the period today falls in. */
export const objPick = cell<{ team: number | null; period: string | null }>({ team: null, period: null });

/** The Objectives page in the main area; at a team and period when given (the Team tab's link), else where it was. */
export function showObjectives(at?: SetKey) {
  if (at) objPick.set(at);
  setView({ pio: true, calendar: false, poker: false, retro: false, tool: null, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
}

const POLL_MS = 1000;
const same = (s: PiSection | null, k: SetKey | null) => !!s && !!k && s.team_id === k.team && s.period === k.period;
const q = (k: SetKey) => `team=${k.team}&period=${encodeURIComponent(k.period)}`;
let watched: SetKey | null = null, timer: ReturnType<typeof setTimeout> | undefined, asked = 0, failing = false;

async function poll(): Promise<void> {
  clearTimeout(timer);
  const k = watched;
  if (k === null) return;
  if (document.visibilityState !== 'hidden') {
    void pollChat();
    const n = ++asked, cur = piSection.get();
    try {
      const r = await api<PiSection | { rev: number; unchanged: true }>('GET', `/api/objectives?${q(k)}${same(cur, k) ? `&rev=${cur!.rev}&viewer=${encodeURIComponent(cur!.viewer)}` : ''}`);
      if (n === asked && watched === k) { piErr.set(''); if (!('unchanged' in r)) piSection.set(r) }
      failing = false;
    } catch (e) {
      // With no set on screen the page itself says so; over one, a message once per outage, not every second.
      if (!same(piSection.get(), k)) { if (n === asked && watched === k) piErr.set((e as Error).message) }
      else if (!failing && !(e instanceof ApiError && e.status === 0)) toast.err('Couldn\'t load the objectives: ' + (e as Error).message);
      failing = true;
    }
  }
  if (watched === k) timer = setTimeout(() => void poll(), POLL_MS);
}
// The section is per viewer (what they may change, their vote, the reasons): a demo switch or a new role drops it.
let viewer = '';
people.subscribe(() => {
  const me = people.get()?.me, k = me ? `${me.id}:${me.role}:${me.team_id ?? ''}` : '';
  if (k === viewer) return;
  viewer = k; piSection.set(null); piErr.set('');
  if (watched !== null) void poll();
});
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && watched !== null) void poll() });

export function retryObjectives() { piErr.set(''); void poll() }

/** Show team `team`'s set for `period` and keep it live; the returned function stops. */
export function watchObjectives(team: number, period: string): () => void {
  const k = { team, period };
  watched = k;
  if (!same(piSection.get(), k)) piSection.set(null);
  retryObjectives();
  return () => { if (watched === k) { watched = null; clearTimeout(timer) } };
}

/** A reply that is the whole section lands at once; anything else asks again. */
function landed(r: unknown) {
  if (r && typeof r === 'object' && 'objectives' in r && same(r as PiSection, watched)) { asked++; piSection.set(r as PiSection) } else void poll();
}

const body = (s: PiSection) => ({ team_id: s.team_id, period: s.period });

export async function addObjective(s: PiSection, f: ObjectiveFields) {
  const o = await api<Objective>('POST', '/api/objectives', { ...body(s), ...f });
  // The list first: the page's first objective moves Add objective, where focus goes back as the form closes (#648).
  await poll();
  return o;
}
/** Change an objective. Every error reaches the form, which stays open; a 409 (someone saved first) says who, and the
 * section loads theirs. */
export async function editObjective(o: Objective, f: ObjectiveFields) {
  try { await api('PATCH', '/api/objectives/' + o.id, { ...f, rev: o.rev }) } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409) throw e;
    void poll();
    const by = typeof e.body.updated_by === 'string' ? e.body.updated_by : 'Someone';
    throw new Error(`${by} changed this objective just now, so your change wasn't saved. Close and open it again to see theirs.`, { cause: e });
  }
  void poll();
}
export async function deleteObjective(o: Objective) {
  await api('DELETE', '/api/objectives/' + o.id, { rev: o.rev });
  void poll();
}
/** Vote 1 to 5 (null takes it back); a 1 or 2 may say why. */
export const castVote = async (s: PiSection, value: number | null, reason?: string) => landed(await api('PUT', '/api/objectives/vote', { ...body(s), value, reason: reason ?? null }));
export const setVoteOpen = async (s: PiSection, open: boolean) => landed(await api('PATCH', '/api/objectives/vote', { ...body(s), open }));

/** A team's objectives level and whether you may change it. */
export interface TeamLevel { team_id: number; level: Level; can_edit: boolean }
export const getLevel = (team: number) => api<TeamLevel>('GET', '/api/objectives/level?team=' + team);
/** Moves whenever this page changes a team's level, so the Team tab's line asks again. */
export const levelSeq = cell(0);
export async function putLevel(team: number, level: Level) {
  const r = await api<TeamLevel>('PUT', '/api/objectives/level', { team_id: team, level });
  levelSeq.set(levelSeq.get() + 1);
  return r;
}
