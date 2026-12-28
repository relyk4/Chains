// Standup (#386): the day's check-ins of a team, behind a sign-in and while the module is on, kept up to date by livePage.
import { api } from './api';
import { cell } from './cell';
import { livePage } from './livePage';
import { planChanged, planReady } from './serverEdit';
import { toast } from './store';
import { people, type People } from './team';

/** The issue a blocker became: plan and plan_name null when it's in a plan you can't view; gone when it was deleted since. */
export interface RaidRef { plan: string | null; plan_name: string | null; id: string; gone: boolean; status: string | null }
/** plan: the plan its `#` links point into; links: their chip texts when saved. */
export interface Blocker { id: string; text: string; plan: string | null; links: Record<string, string>; raid: RaidRef | null }
export interface Entry { id: string; day: string; person_id: number; name: string; team_id: number | null; mine: boolean; updated: number; yesterday: string; today: string; mood: number | null; blockers: Blocker[] }
export interface Day { rev: number; day: string; today: string; team_id: number | null; team: string | null; entries: Entry[]; waiting: { id: number; name: string }[] }
/** What a check-in sends: a blocker keeps its id so it keeps its issue. */
export interface CheckIn { yesterday: string; today: string; mood: number | null; blockers: { id?: string; text: string; plan: string | null; links: Record<string, string> }[] }

export const MOODS = ['Rough', 'Meh', 'Okay', 'Good', 'Great'] as const;

/** Which day and team are shown: team '' is your own, 'none' people on no team; day null is today. */
export const standupAt = cell<{ team: string; day: string | null }>({ team: '', day: null });
/** The teams whose standup you may open, as the server decides (docs/API.md): your own, or people on no team when you
 * are on none; an admin every team and no team. */
export const standupTeams = (p: People | null): { v: string; l: string }[] => {
  if (!p) return [];
  const admin = p.me.role === 'admin', none = admin || p.me.team_id === null;
  return [...(admin ? p.teams : p.team ? [p.team] : []).map(t => ({ v: String(t.id), l: t.name })), ...(none ? [{ v: 'none', l: 'No team' }] : [])];
};

const page = livePage<Day>({ tool: 'standup', path: '/api/standups', what: 'the standup', off: 'Standup was turned off.',
  query: () => { const a = standupAt.get(); return new URLSearchParams({ ...(a.team ? { team: a.team } : {}), ...(a.day ? { day: a.day } : {}) }) } }), { act } = page;
export const standupDay = page.data, standupErr = page.err, retryStandup = page.reload, showStandup = page.show;
export function pickStandup(team: string, day: string | null) { standupAt.set({ team, day }); page.reload() }

const dayUrl = (day: string) => '/api/standups/' + encodeURIComponent(day);
/** Write your check-in for the day shown; true when it saved. */
export const saveCheckIn = (day: string, c: CheckIn) => act('PUT', dayUrl(day), c, 'save your check-in');
/** Delete your check-in for the day; true when it did. */
export async function deleteCheckIn(day: string): Promise<boolean> {
  const ok = await act('DELETE', dayUrl(day), undefined, 'delete your check-in');
  if (ok) toast('Check-in deleted.');
  return ok;
}
/** Raise a blocker as an issue in the plan's Risks & issues; true when it did. */
export async function raiseBlocker(entry: string, blocker: string, plan: string, planName: string): Promise<boolean> {
  if (!await planReady(plan) || !await act('POST', `/api/standups/${encodeURIComponent(entry)}/blockers/${encodeURIComponent(blocker)}/raid`, { plan }, 'raise the issue')) return false;
  await planChanged(plan, showStandup, `Issue added to ${planName}'s Risks & issues.`);
  return true;
}
/** A person's (or, with no person, the team shown's) check-ins over the last 30 days, newest first. */
export const standupHistory = (person: number | null) =>
  api<{ from: string; entries: Entry[] }>('GET', '/api/standups/history?' + (person !== null ? 'person=' + person : new URLSearchParams(standupAt.get().team ? { team: standupAt.get().team } : {}).toString()));

people.subscribe(() => {
  // Moved off the team shown, or no longer an admin: back to your own rather than one that can't open.
  const { team, day } = standupAt.get();
  if (team && !standupTeams(people.get()).some(t => t.v === team)) pickStandup('', day);
});
