// Ideas (#390): the ideas of the teams you see, behind a sign-in and while the module is on. Live like Standup: while
// Ideas is shown the page asks GET /api/ideas?rev=N every few seconds and gets the list only when an idea changed.
import type { Horizon } from '../model/discovery';
import { api } from './api';
import { cell } from './cell';
import { dragBusy, flush, openPlan, orToast, setView, store, toast } from './store';
import { moduleOn, people } from './team';

export type IdeaStatus = 'new' | 'considering' | 'planned' | 'declined';
export const STATUS_LABEL: Record<IdeaStatus, string> = { new: 'New', considering: 'Considering', planned: 'Planned', declined: 'Declined' };
/** Where a promoted idea went: plan and plan_name null for a plan you can't view; gone when its item was deleted since. */
export interface Promoted { plan: string | null; plan_name: string | null; item: string; type: 'task' | 'feat'; gone: boolean }
export interface Idea { id: string; team_id: number | null; team: string | null; title: string; description: string; asked_by: string; by_name: string; created: number; updated: number;
  status: IdeaStatus; votes: number; voted: boolean; can_edit: boolean; promoted: Promoted | null;
  /** Product discovery (#422): now/next/later (null: not sorted) and value and effort, 1 to 5 or null. */
  horizon: Horizon | null; value: number | null; effort: number | null; score: IdeaScore | null }
/** An idea's optional score (#388): the model, the factor values set so far, and the score once all are. */
export interface IdeaScore { model: 'rice' | 'wsjf'; v: Record<string, number>; value: number | null }
interface List { rev: number; ideas: Idea[] }

export const ideas = cell<List | null>(null);
/** Why the ideas can't be shown, when they never loaded; '' otherwise. */
export const ideasErr = cell('');

const POLL = 3000;
const on = () => moduleOn(people.get(), 'ideas');
const shown = () => store.get().v.tool === 'ideas';

let pollT: ReturnType<typeof setTimeout> | undefined, asked = 0;
async function poll(fresh = false) {
  clearTimeout(pollT);
  if (!on() || !shown() || document.visibilityState === 'hidden') return;
  const n = ++asked, cur = ideas.get();
  try {
    const r = await api<List | { rev: number; unchanged: true }>('GET', '/api/ideas' + (cur && !fresh ? '?rev=' + cur.rev : ''));
    if (n === asked) { ideasErr.set(''); if (!('unchanged' in r) && !dragBusy()) ideas.set(r) } // under a drag the next poll brings it
  } catch (e) {
    // With nothing on screen the page itself says so, in place of the placeholder; the next poll tries again.
    if (n === asked) { if (ideas.get()) toast('Couldn\'t load the ideas: ' + (e as Error).message); else ideasErr.set((e as Error).message) }
  }
  if (n === asked) pollT = setTimeout(() => void poll(), POLL);
}

export function showIdeas() {
  setView({ tool: 'ideas', retro: false, poker: false, calendar: false, pio: false, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
  void poll(true);
}

export const retryIdeas = () => { ideasErr.set(''); void poll(true) };

/** Every change refreshes the list. Throws why it failed, as the page says it. */
async function send(method: string, url: string, body: unknown, what: string) {
  try { await api(method, url, body); void poll(true) }
  catch (e) { throw new Error(`Couldn't ${what}: ${(e as Error).message}`, { cause: e }) }
}
/** send, with a failure in a toast; true when it went through. */
const act = (...a: Parameters<typeof send>) => orToast(send(...a));
const one = (id: string) => '/api/ideas/' + encodeURIComponent(id);
export const addIdea = (b: { title: string; description: string; asked_by: string; team_id: number | null }) => act('POST', '/api/ideas', b, 'add the idea');
export const editIdea = (id: string, b: Partial<Pick<Idea, 'title' | 'description' | 'asked_by' | 'status' | 'horizon' | 'value' | 'effort'>> & { score?: Omit<IdeaScore, 'value'> | null }) => act('PATCH', one(id), b, 'change the idea');
export const voteIdea = (id: string, v: boolean) => act('POST', one(id) + '/vote', { on: v }, 'vote');
export const deleteIdea = (id: string) => send('DELETE', one(id), {}, 'delete the idea');
/** Make the idea a task (under a feature) or a feature (under an objective) in the plan. */
export async function promoteIdea(id: string, b: { plan: string; type: 'task' | 'feat'; parent: string }, planName: string): Promise<boolean> {
  // Your unsaved edits to that plan go first, so the server's save doesn't conflict with them.
  const open = store.get().cur?.id === b.plan;
  // A tab in conflict over that plan settles it first (Load or Keep); the server's save would only deepen it.
  if (open && store.get().conflict) { toast('That plan has a save conflict here; choose Load or Keep first.'); return false }
  if (open) await flush();
  const ok = await act('POST', one(id) + '/promote', b, 'promote the idea');
  if (!ok) return false;
  // The server saved the plan: the copy open here reloads at once (its Undo starts over) and Ideas stays shown.
  if (open && await openPlan(b.plan)) showIdeas();
  toast(`${b.type === 'task' ? 'Task' : 'Feature'} added to ${planName}.${open ? ' The plan was reloaded, so Undo starts over.' : ''}`);
  return ok;
}

addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void poll() });
people.subscribe(() => {
  if (on()) return;
  clearTimeout(pollT); ideas.set(null);
  if (shown()) { setView({ tool: null }); if (people.get()) toast('Ideas were turned off.') }
});
