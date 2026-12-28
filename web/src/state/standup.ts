// Standup (#386): the day's check-ins of a team, behind a sign-in and while the module is on. Live like
// Retrospectives (decision 92): while Standup is shown the page asks GET /api/standups?rev=N every few seconds and
// gets the day only when a check-in changed. Nothing polls while it isn't shown or the tab is hidden.
import { api } from './api';
import { cell } from './cell';
import { chat, pollChat } from './chat';
import { flush, openPlan, setView, store, toast } from './store';
import { moduleOn, onSwitch, people, type People } from './team';

/** The issue a blocker became: plan and plan_name null when it's in a plan you can't view; gone when it was deleted since. */
export interface RaidRef { plan: string | null; plan_name: string | null; id: string; gone: boolean; status: string | null }
/** plan: the plan its `#` links point into; links: their chip texts when saved. */
export interface Blocker { id: string; text: string; plan: string | null; links: Record<string, string>; raid: RaidRef | null }
export interface Entry { id: string; day: string; person_id: number; name: string; team_id: number | null; mine: boolean; updated: number; yesterday: string; today: string; mood: number | null; blockers: Blocker[] }
export interface Day { rev: number; day: string; today: string; team_id: number | null; team: string | null; entries: Entry[]; waiting: { id: number; name: string }[] }
/** What a check-in sends: a blocker keeps its id so it keeps its issue. */
export interface CheckIn { yesterday: string; today: string; mood: number | null; blockers: { id?: string; text: string; plan: string | null; links: Record<string, string> }[] }

export const MOODS = ['Rough', 'Meh', 'Okay', 'Good', 'Great'] as const;

export const standupDay = cell<Day | null>(null);
/** Which day and team are shown: team '' is your own, 'none' people on no team; day null is today. */
export const standupAt = cell<{ team: string; day: string | null }>({ team: '', day: null });
/** Why the day can't be shown, when it never loaded; '' otherwise. */
export const standupErr = cell('');
/** The teams whose standup you may open, as the server decides (docs/API.md): your own, or people on no team when you
 * are on none; an admin every team and no team. */
export const standupTeams = (p: People | null): { v: string; l: string }[] => {
  if (!p) return [];
  const admin = p.me.role === 'admin', none = admin || p.me.team_id === null;
  return [...(admin ? p.teams : p.team ? [p.team] : []).map(t => ({ v: String(t.id), l: t.name })), ...(none ? [{ v: 'none', l: 'No team' }] : [])];
};

/** Every second while the day's chat is on the page (#863), so a message shows about as soon as in the other meetings. */
const POLL = 3000, CHAT_POLL = 1000;
const on = () => moduleOn(people.get(), 'standup');
const shown = () => store.get().v.tool === 'standup';
const query = () => { const a = standupAt.get(); return new URLSearchParams({ ...(a.team ? { team: a.team } : {}), ...(a.day ? { day: a.day } : {}) }) };

let pollT: ReturnType<typeof setTimeout> | undefined, asked = 0;
async function poll(fresh = false) {
  clearTimeout(pollT);
  if (!on() || !shown() || document.visibilityState === 'hidden') return;
  void pollChat();
  const n = ++asked, at = standupAt.get(), cur = standupDay.get(), q = query();
  if (cur && !fresh) q.set('rev', String(cur.rev));
  try {
    const r = await api<Day | { rev: number; unchanged: true }>('GET', '/api/standups?' + q.toString());
    if (n === asked && standupAt.get() === at) { standupErr.set(''); if (!('unchanged' in r)) standupDay.set(r) }
  } catch (e) {
    // With no day on screen the page itself says so, in place of the placeholder; the next poll tries again.
    if (n === asked) { if (standupDay.get()) toast('Couldn\'t load the standup: ' + (e as Error).message); else standupErr.set((e as Error).message) }
  }
  if (n === asked) pollT = setTimeout(() => void poll(), chat.get() ? CHAT_POLL : POLL);
}

export function showStandup() {
  setView({ tool: 'standup', retro: false, poker: false, calendar: false, pio: false, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
  void poll(true);
}
export function pickStandup(team: string, day: string | null) {
  standupAt.set({ team, day });
  standupDay.set(null); standupErr.set('');
  void poll(true);
}

export const retryStandup = () => { standupErr.set(''); void poll(true) };

const dayUrl = (day: string) => '/api/standups/' + encodeURIComponent(day);
/** Write your check-in for the day shown; true when it saved. */
export async function saveCheckIn(day: string, c: CheckIn): Promise<boolean> {
  try { await api('PUT', dayUrl(day), c); void poll(true); return true }
  catch (e) { toast('Couldn\'t save your check-in: ' + (e as Error).message); return false }
}
/** Delete your check-in for the day; true when it did. */
export async function deleteCheckIn(day: string): Promise<boolean> {
  try { await api('DELETE', dayUrl(day)); void poll(true); toast('Check-in deleted.'); return true }
  catch (e) { toast('Couldn\'t delete your check-in: ' + (e as Error).message); return false }
}
/** Raise a blocker as an issue in the plan's Risks & issues; true when it did. */
export async function raiseBlocker(entry: string, blocker: string, plan: string, planName: string): Promise<boolean> {
  // Your unsaved edits to that plan go first, so the server's save of the issue doesn't conflict with them.
  const open = store.get().cur?.id === plan;
  if (open) await flush();
  try {
    await api('POST', `/api/standups/${encodeURIComponent(entry)}/blockers/${encodeURIComponent(blocker)}/raid`, { plan });
    void poll(true);
    // The server saved the plan: the copy open here reloads at once (its Undo starts over) and Standup stays shown.
    if (open && await openPlan(plan)) showStandup();
    toast(`Issue added to ${planName}'s Risks & issues.${open ? ' The plan was reloaded, so Undo starts over.' : ''}`);
    return true;
  } catch (e) { toast('Couldn\'t raise the issue: ' + (e as Error).message); return false }
}
/** A person's (or, with no person, the team shown's) check-ins over the last 30 days, newest first. */
export const standupHistory = (person: number | null) =>
  api<{ from: string; entries: Entry[] }>('GET', '/api/standups/history?' + (person !== null ? 'person=' + person : new URLSearchParams(standupAt.get().team ? { team: standupAt.get().team } : {}).toString()));

addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void poll() });
onSwitch(() => { clearTimeout(pollT); asked++; standupAt.set({ team: '', day: standupAt.get().day }); standupDay.set(null); standupErr.set('') });
people.subscribe(() => {
  if (on()) {
    // Moved off the team shown, or no longer an admin: back to your own rather than one that can't open.
    const { team, day } = standupAt.get();
    if (team && !standupTeams(people.get()).some(t => t.v === team)) pickStandup('', day);
    else if (!standupDay.get()) void poll(true);
    return;
  }
  clearTimeout(pollT); standupDay.set(null);
  if (shown()) { setView({ tool: null }); if (people.get()) toast('Standup was turned off.') }
});
