// Retrospectives (#329): the boards and the one you're in, behind a sign-in and while the module is on. Live like
// Scrum poker (decision 92): on an open board the page asks GET /api/retros/<id>?rev=N every second and gets the board
// only when it changed; the list (and the sidebar's "N live" badge) is asked every few seconds while Retrospectives is
// shown and on the plans' timer otherwise. A finished board doesn't change, so it isn't polled. Nothing polls while the
// tab is hidden.
import { api, ApiError } from './api';
import { cell } from './cell';
import { pollChat } from './chat';
import { copyLink } from './clipboard';
import { planReady } from './serverEdit';
import { dragBusy, orToast, POLL_MS, setView, store, toast, whenShown } from './store';
import { moduleOn, people } from './team';
import type { RetroCol } from '../../../shared/retro';

/** A column's id: well, improve, actions, or one the facilitator added (#359). */
export type ColId = string;
/** The plan task an action became, as it is now: gone when its plan or task was deleted since. */
export interface TaskRef { plan: string; plan_name: string; item: string; feature: string; gone: boolean; status: string | null }
export interface Comment { id: string; by_name: string; text: string; at: number; mine: boolean; can_delete: boolean }
/** A card. text, by_name and comments are null for someone else's card before the reveal. votes: every dot on it;
 * voted: yours; downs and downed: the same for holes (#368: what were dislikes). */
export interface Card { id: string; col: ColId; text: string | null; by_name: string | null; mine: boolean; votes: number; voted: number; downs: number; downed: number; group: string | null; owner: string; task: TaskRef | null; comments: Comment[] | null }
/** An action from the team's last finished retro that isn't done yet. */
export interface Carried { id: string; text: string; from: string; owner: string; task: TaskRef | null }
export interface Board {
  id: string; name: string; rev: number; team_id: number | null; team: string | null; sprint_id: number | null; sprint: string | null;
  created: number; finished: number | null; facilitator: string; can_facilitate: boolean; columns: RetroCol[];
  hidden: boolean; revealed: boolean; ends_in: number | null; dots: number; dots_left: number; downs: number; downs_left: number; archived: number | null; here: number;
  people: { id: number; name: string; me: boolean }[]; cards: Card[]; carried: Carried[];
}
/** A column in the lobby's preview (#394): tone null keeps the column's default colour. */
export interface ColSum { id: string; name: string; tone: number | null; cards: number }
export interface Summary {
  id: string; name: string; team_id: number | null; team: string | null; sprint: string | null; created: number; finished: number | null; archived: number | null;
  cards: number; actions: number; columns: ColSum[]; can_facilitate: boolean; here?: number;
}
interface List { live: number; boards: Summary[]; finished: Summary[]; archived: Summary[] }

export const retroList = cell<List | null>(null);
/** Why the boards can't be listed, when they never loaded; '' otherwise. */
export const retroErr = cell('');
/** The board you're in, and when it arrived (performance.now()), so the timer counts on between changes. */
export const retroBoard = cell<{ b: Board; at: number } | null>(null);

const BOARD_MS = 1000, LIST_MS = 3000;
const on = () => moduleOn(people.get(), 'retros');
const base = (id: string) => '/api/retros/' + encodeURIComponent(id);
const HASH = /^#retro=([\w-]{1,64})$/;
const gone = () => { retroBoard.set(null); if (location.hash.startsWith('#retro=')) history.replaceState(history.state, '', location.pathname + location.search) };
const put = (b: Board) => retroBoard.set({ b, at: performance.now() });
/** A reply only lands when it is newer than the board shown, so a slow poll can't undo your own change on screen. */
const newer = (b: Board) => { const cur = retroBoard.get(); if (!cur || cur.b.id !== b.id || b.rev > cur.b.rev) put(b) };

let pollT: ReturnType<typeof setTimeout> | undefined, asked = 0, listAt = -Infinity;
function later() {
  clearTimeout(pollT);
  if (!on() || document.visibilityState === 'hidden') return;
  const open = retroBoard.get(), live = open && open.b.finished === null && store.get().v.retro;
  pollT = setTimeout(() => void poll(), live ? BOARD_MS : store.get().v.retro ? LIST_MS : POLL_MS);
}
async function poll() {
  clearTimeout(pollT);
  if (!on()) return;
  const n = ++asked, cur = retroBoard.get();
  try {
    if (cur && cur.b.finished === null && store.get().v.retro) {
      void pollChat();
      const r = await api<Board | { rev: number; unchanged: true }>('GET', `${base(cur.b.id)}?rev=${cur.b.rev}`);
      if (n === asked && retroBoard.get()?.b.id === cur.b.id && !('unchanged' in r) && !dragBusy()) newer(r); // under a drag the next poll brings it
    }
    if (!cur || !store.get().v.retro || performance.now() - listAt > POLL_MS) {
      const r = await api<List>('GET', '/api/retros');
      listAt = performance.now();
      if (n === asked) { retroList.set(r); retroErr.set('') }
    }
  } catch (e) {
    if (cur && e instanceof ApiError && e.status === 404 && retroBoard.get()?.b.id === cur.b.id) { gone(); toast('That retro is gone.') }
    // With no list to show the page says why. Else the plans' poll shows the connection state; the next tick tries again.
    else if (n === asked && !retroList.get()) retroErr.set((e as Error).message);
  }
  later();
}
export const retryRetros = () => { retroErr.set(''); void poll() };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clearTimeout(pollT); else void poll() });

/** A change on the board: the reply is the board as it is now. Throws why it failed, as the page says it. */
async function send(path: string, body: unknown = {}, method = 'POST') {
  const cur = retroBoard.get(); if (!cur) throw new Error('That retro isn\'t open any more.');
  try {
    const b = await api<Board>(method, base(cur.b.id) + path, body);
    if (retroBoard.get()?.b.id === cur.b.id) newer(b);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404 && e.body.error === 'Retro not found') { gone(); throw new Error('That retro is gone.', { cause: e }) }
    throw new Error('Couldn\'t update the retro: ' + (e as Error).message, { cause: e });
  }
}
/** send, with a failure in a toast; false when it failed. */
const act = (...a: Parameters<typeof send>) => orToast(send(...a));

export function showRetros() {
  setView({ retro: true, tool: null, poker: false, calendar: false, pio: false, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
}
whenShown(v => v.retro, () => void poll());
export async function openRetro(id: string) {
  try {
    put(await api<Board>('POST', base(id) + '/join', {}));
    history.replaceState(history.state, '', '#retro=' + id);
    if (!store.get().v.retro) showRetros();
  } catch (e) {
    // The server answers the same for a retro that's gone and one of another team (decisions 100, 219), so this names both.
    if (e instanceof ApiError && e.status === 404) toast('You can\'t open that retro: it\'s for a team you\'re not on, or it was deleted. Ask its facilitator to start one for Anyone signed in, or an admin to add you to the team.', { label: 'Your retros', run: showRetros });
    else toast.err('Couldn\'t open that retro: ' + (e as Error).message);
    void poll();
  }
  later();
}
export async function newRetro(f: ({ name: string; team_id: number | null } | { sprint_id: number }) & { template?: string } | { clone: string }) {
  const b = await api<Board>('POST', '/api/retros', f);
  put(b);
  history.replaceState(history.state, '', '#retro=' + b.id);
  later();
}
/** A new board with another's columns and colours, for the same team (#394); you land on it. */
export async function cloneRetro(id: string) {
  try { await newRetro({ clone: id }); toast('Board cloned. Copy the link to bring people in.') }
  catch (e) { toast.err('Couldn\'t clone the retro: ' + (e as Error).message) }
}
export async function leaveRetro() {
  const cur = retroBoard.get(); if (!cur) return;
  gone();
  if (cur.b.finished === null) {
    try { await api('POST', base(cur.b.id) + '/leave', {}) } catch { /* it's gone or the server is away: you've left either way */ }
  }
  void poll();
}
/** The toast says who the link works for (decision 219), since someone else who follows it is only told they can't. */
export function copyRetroLink(b: { id: string; team_id: number | null; team: string | null }) {
  const link = `${location.origin}${location.pathname}#retro=${b.id}`, who = b.team_id === null ? 'Anyone signed in can open it.' : `Only ${b.team ?? 'its team'} and admins can open it.`;
  void copyLink(link, 'Invite link copied. ' + who, 'Couldn\'t copy the invite link. Copy it by hand:');
}

const card = (id: string) => '/cards/' + encodeURIComponent(id);
export const addCard = (col: ColId, text: string) => act('/cards', { col, text });
export const editCard = (id: string, f: { text?: string; owner?: string; col?: ColId }) => act(card(id), f, 'PATCH');
export const removeCard = (id: string) => act(card(id), {}, 'DELETE');
/** Put a dot, or with down a hole. */
export const dot = (id: string, down = false) => act(card(id) + '/vote', down ? { on: true, down } : { on: true });
/** Take back every dot and hole you put on the board, no one else's. */
export const clearMyVotes = () => send('/votes', {}, 'DELETE');
export const addComment = (id: string, text: string) => act(card(id) + '/comments', { text });
export const removeComment = (id: string, cid: string) => act(card(id) + '/comments/' + encodeURIComponent(cid), {}, 'DELETE');
export const groupCard = (id: string, into: string | null) => act(card(id) + '/group', { into });
const column = (col: ColId) => '/columns/' + encodeURIComponent(col);
export const renameColumn = (col: ColId, name: string) => act(column(col), { name }, 'PUT');
export const addColumn = (name: string) => act('/columns', { name });
export const colourColumn = (col: ColId, tone: number) => act(column(col), { tone }, 'PUT');
/** Move a column in front of `before`, or to the end with null: by id, so it lands right when someone else moved one. */
export const moveColumn = (col: ColId, before: ColId | null) => act(column(col), { before }, 'PUT');
export const removeColumn = (col: ColId) => send(column(col), {}, 'DELETE');
export const reveal = () => act('/reveal');
export const setRetroOptions = (o: { hidden?: boolean; timer?: number }) => act('/options', o);
export async function finishRetro() {
  await send('/finish');
  toast('Retro finished. It\'s kept, read-only.');
  void poll();
}
/** Archive a finished retro (or bring it back), from the lobby or the board. */
export async function archiveRetro(id: string, on: boolean) {
  try {
    const b = await api<Board>('POST', base(id) + '/archive', { on });
    if (retroBoard.get()?.b.id === id) newer(b);
    toast(on ? 'Retro archived.' : 'Retro back under Finished.');
  } catch (e) { toast.err('Couldn\'t archive the retro: ' + (e as Error).message) }
  void poll();
}
/** Delete a finished retro for good. */
export async function deleteRetro(id: string) {
  try { await api('DELETE', base(id), {}) } catch (e) { throw new Error('Couldn\'t delete the retro: ' + (e as Error).message, { cause: e }) }
  if (retroBoard.get()?.b.id === id) gone();
  toast('Retro deleted.');
  void poll();
}
/** A template to start a retro from (#385): built in, or saved by a team. */
export interface Template { id: string; name: string; builtin: boolean; team?: string | null; columns: RetroCol[]; can_delete?: boolean }
export const retroTemplates = () => api<{ templates: Template[] }>('GET', '/api/retros/templates').then(r => r.templates);
/** Save the board's columns as a template for its team; true when it saved. */
export async function saveTemplate(name: string) {
  const cur = retroBoard.get(); if (!cur) return false;
  try { await api('POST', base(cur.b.id) + '/template', { name }); toast(`Saved as the template "${name}".`); return true }
  catch (e) { toast.err('Couldn\'t save the template: ' + (e as Error).message); return false }
}
export async function deleteTemplate(t: Template) {
  try { await api('DELETE', '/api/retros/templates/' + encodeURIComponent(t.id), {}); toast(`Template "${t.name}" deleted.`); return true }
  catch (e) { toast.err('Couldn\'t delete the template: ' + (e as Error).message); return false }
}
/** Make the action a task on the plan, with an Undo that takes it back out. */
export async function makeTask(id: string, f: { plan: string; feature: string; owner: string }, planName: string) {
  const board = retroBoard.get()?.b.id;
  if (!board || !await planReady(f.plan) || !await act(card(id) + '/task', f)) return false;
  // The retro it came from, which may not be the one open by then.
  toast(`Task added to ${planName}.`, { label: 'Undo', run: () => void api<Board>('DELETE', base(board) + card(id) + '/task', {}).then(b => {
    if (retroBoard.get()?.b.id === board) newer(b);
    toast('Task removed.');
  }, (e: Error) => toast.err('Couldn\'t take the task out again: ' + e.message)) });
  return true;
}

// Who is signed in and which modules are on decide what polls. An invite link (#retro=<id>) opens its board once the
// module is known to be on; turned off while open goes back to the plan.
let invite = HASH.exec(location.hash)?.[1] ?? null, opened = false;
people.subscribe(() => {
  if (!on()) {
    clearTimeout(pollT); retroList.set(null); retroBoard.set(null);
    if (store.get().v.retro) { setView({ retro: false }); if (people.get()) toast('Retrospectives were turned off.') }
    return;
  }
  if (invite && !opened) { opened = true; void openRetro(invite); return }
  void poll();
});
// The plan the page opens at start switches to the plan view; a board opened by then comes back.
store.subscribe(() => {
  const st = store.get();
  if (!invite || !st.cur) return;
  const id = invite;
  invite = null;
  queueMicrotask(() => { if (retroBoard.get()?.b.id === id && !store.get().v.retro) showRetros() });
});
addEventListener('hashchange', () => queueMicrotask(() => {
  const id = HASH.exec(location.hash)?.[1];
  if (!id || retroBoard.get()?.b.id === id) return;
  if (!on()) { invite = id; opened = false; return }
  void (retroBoard.get() ? leaveRetro() : Promise.resolve()).then(() => openRetro(id));
}));
