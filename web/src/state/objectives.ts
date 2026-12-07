// PI objectives (#331): the PI the PI objectives page (#357) or the Team tab's summary shows, its objectives and its
// confidence vote. Live like Scrum poker
// (decision 92): while a PI is shown the page asks GET /api/objectives?pi=N&rev=R every second and gets the section
// only when it changed. Nothing polls while the tab is hidden. Who may change what comes from the server.
import { api, ApiError } from './api';
import { cell } from './cell';
import { setView, toast } from './store';
import { people } from './team';

/** A linked plan item; plan_name and name are null when the plan or the item is gone. */
export interface ItemLink { plan: string; item: string; plan_name: string | null; name: string | null; type: string | null }
export interface Objective { id: number; pi_id: number; team_id: number; title: string; stretch: boolean; planned_bv: number; actual_bv: number | null; items: ItemLink[]; rev: number }
/** counts[0]: how many voted 1. reasons: a low vote's why, for the PM and admins only. */
export interface Vote { open: boolean; count: number; average: number | null; counts: number[]; mine: { value: number; reason: string | null } | null; reasons: { person_id: number; name: string; value: number; reason: string }[] }
export interface PiSection {
  /** Who the section was built for (person, role, team); the server reuses a revision only for the same. */
  pi_id: number; team_id: number; rev: number; viewer: string; can_edit: boolean; can_vote: boolean; objectives: Objective[];
  predictability: { planned: number; actual: number; pct: number | null }; vote: Vote;
}
export interface ObjectiveFields { title?: string; stretch?: boolean; planned_bv?: number; actual_bv?: number | null; items?: { plan: string; item: string }[] }

export const piSection = cell<PiSection | null>(null);

/** The PI objectives page's team and PI (#357); null: your team (an admin's first), its current PI. */
export const objPick = cell<{ team: number | null; pi: number | null }>({ team: null, pi: null });

/** The PI objectives page in the main area; at a team and PI when given (the Team tab's link), else where it was. */
export function showObjectives(at?: { team: number; pi: number }) {
  if (at) objPick.set(at);
  setView({ pio: true, calendar: false, poker: false, retro: false, decisions: false, raid: false, report: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
}

const POLL_MS = 1000;
let watched: number | null = null, timer: ReturnType<typeof setTimeout> | undefined, asked = 0, failing = false;

async function poll(): Promise<void> {
  clearTimeout(timer);
  const pi = watched;
  if (pi === null) return;
  if (document.visibilityState !== 'hidden') {
    const n = ++asked, cur = piSection.get();
    try {
      const r = await api<PiSection | { rev: number; unchanged: true }>('GET', `/api/objectives?pi=${pi}${cur?.pi_id === pi ? `&rev=${cur.rev}&viewer=${encodeURIComponent(cur.viewer)}` : ''}`);
      if (n === asked && watched === pi && !('unchanged' in r)) piSection.set(r);
      failing = false;
    } catch (e) {
      // Once per outage, not every second.
      if (!failing && !(e instanceof ApiError && e.status === 0)) toast('Couldn\'t load the PI objectives: ' + (e as Error).message);
      failing = true;
    }
  }
  if (watched === pi) timer = setTimeout(() => void poll(), POLL_MS);
}
// The section is per viewer (what they may change, their vote, the reasons): a demo switch or a new role drops it.
let viewer = '';
people.subscribe(() => {
  const me = people.get()?.me, k = me ? `${me.id}:${me.role}:${me.team_id ?? ''}` : '';
  if (k === viewer) return;
  viewer = k; piSection.set(null);
  if (watched !== null) void poll();
});
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && watched !== null) void poll() });

/** Show PI `pi`'s section and keep it live; the returned function stops. */
export function watchObjectives(pi: number): () => void {
  watched = pi;
  if (piSection.get()?.pi_id !== pi) piSection.set(null);
  void poll();
  return () => { if (watched === pi) { watched = null; clearTimeout(timer) } };
}

/** A reply that is the whole section lands at once; anything else asks again. */
function landed(r: unknown) {
  if (r && typeof r === 'object' && 'objectives' in r && (r as PiSection).pi_id === watched) { asked++; piSection.set(r as PiSection) } else void poll();
}

export async function addObjective(pi: number, f: ObjectiveFields) {
  const o = await api<Objective>('POST', '/api/objectives', { pi_id: pi, ...f });
  void poll();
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
export const castVote = async (pi: number, value: number | null, reason?: string) => landed(await api('PUT', '/api/objectives/vote', { pi_id: pi, value, reason: reason ?? null }));
export const setVoteOpen = async (pi: number, open: boolean) => landed(await api('PATCH', '/api/objectives/vote', { pi_id: pi, open }));
