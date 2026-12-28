// Scrum poker (#157): the live sessions and the one you're in, behind a sign-in and while the module is on.
// Live (decision 92): in a session the page asks GET /api/poker/<id>?rev=N every second and gets the session only
// when it changed; the sessions list (and the sidebar's "N live" badge) is asked every few seconds while poker is
// shown and on the plans' timer otherwise. Nothing polls while the tab is hidden.
import { api, ApiError } from './api';
import { cell } from './cell';
import { POLL_MS, setView, store, toast } from './store';
import { moduleOn, onSwitch, people } from './team';

export interface PlanRef { id: string; name: string; item: string; code: string; feature: string; owner: string; step: string; deps: string[] }
export interface Story { id: string; title: string; key: string; desc: string; sp: number | null; skipped: boolean; plan: PlanRef | null }
/** A seat at the table. card: only your own before the reveal, everyone's after. */
export interface Seat { id: number; name: string; watching: boolean; voted: boolean; me: boolean; card?: string }
/** Session options (decision 96): timer in seconds (0 off), auto_point off, same (unanimous) or near (one card apart). */
/** size_points (#402): T-shirt sizes count as story points. reveal_at (#404): Unix seconds the open round reveals at,
 * null for a live round. */
export interface Options { timer: number; auto_reveal: boolean; deck: string; auto_point: 'off' | 'same' | 'near'; size_points: boolean; reveal_at: number | null; clock: boolean }
/** ends_in: seconds left on the vote timer by the server's clock, null with no timer running. auto: the estimate
 * auto-point saved this round (decision 97). deck: the cards of the session's deck, as votes are stored; deck_sp: each
 * card's story points, null for one that carries none. lead: who started the session while they're in it (#781), the
 * one who reveals by hand with the admins; can_reveal: whether you may (anyone may with them gone). */
export interface Session {
  id: string; name: string; rev: number; here: number; revealed: boolean; current: string | null; started_ago: number; ends_in: number | null;
  lead: string | null; can_reveal: boolean;
  options: Options; deck: string[]; deck_name: string; deck_sp: (number | null)[]; auto: { sp: number } | null; stories: Story[]; people: Seat[];
}
/** An ended session in the archive (decision 98): created and ended are Unix seconds; points sums the agreed ones. */
export interface ArchivedSummary { id: string; name: string; created: number; ended: number; stories: number; done: number; points: number }
export interface Archived { id: string; name: string; created: number; ended: number; stories: Story[] }
interface Live { live: number; sessions: { id: string; name: string; here: number; stories: number; done: number; reveal_at: number | null }[]; archived: ArchivedSummary[] }
/** A story to add: typed, a Jira key, or a task from a plan (with its number and step to show). */
export type NewStory = { title: string; desc?: string } | { key: string } | { plan: string; item: string; code: string; step: string };

export const pokerList = cell<Live | null>(null);
/** Why the sessions can't be listed, when they never loaded; '' otherwise. */
export const pokerErr = cell('');
/** The session you're in, and when it arrived (performance.now()), so the timer counts on between changes. */
export const pokerSession = cell<{ s: Session; at: number } | null>(null);

const SESSION_MS = 1000, LIST_MS = 3000;
const on = () => moduleOn(people.get(), 'poker');
const base = (id: string) => '/api/poker/' + encodeURIComponent(id);
const gone = () => { pokerSession.set(null); if (location.hash.startsWith('#poker=')) history.replaceState(null, '', location.pathname + location.search) };

let pollT: ReturnType<typeof setTimeout> | undefined, asked = 0, listAt = -Infinity;
function later() {
  clearTimeout(pollT);
  if (!on() || document.visibilityState === 'hidden') return;
  pollT = setTimeout(() => void poll(), pokerSession.get() ? SESSION_MS : store.get().v.poker ? LIST_MS : POLL_MS);
}
async function poll() {
  clearTimeout(pollT);
  const n = ++asked, cur = pokerSession.get();
  try {
    if (cur && store.get().v.poker) {
      const r = await api<Session | { rev: number; unchanged: true }>('GET', `${base(cur.s.id)}?rev=${cur.s.rev}`);
      if (n === asked && pokerSession.get()?.s.id === cur.s.id && !('unchanged' in r)) pokerSession.set({ s: r, at: performance.now() });
    }
    // The list feeds the sidebar's badge too, so it stays fresh on the plans' timer while you're in a session.
    if (!cur || !store.get().v.poker || performance.now() - listAt > POLL_MS) {
      const r = await api<Live>('GET', '/api/poker');
      listAt = performance.now();
      if (n === asked) { pokerList.set(r); pokerErr.set('') }
    }
  } catch (e) {
    if (cur && e instanceof ApiError && e.status === 404 && pokerSession.get()?.s.id === cur.s.id) { gone(); toast('That Scrum poker session has ended.') }
    // With no list to show the page says why. Else the plans' poll shows the connection state; the next tick tries again.
    else if (n === asked && !pokerList.get()) pokerErr.set((e as Error).message);
  }
  later();
}
export const retryPoker = () => { pokerErr.set(''); void poll() };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clearTimeout(pollT); else void poll() });

/** A change in the session: the reply is the session as it is now. Errors are shown here; false when it failed. */
async function act(path: string, body?: unknown, method = 'POST'): Promise<boolean> {
  const cur = pokerSession.get(); if (!cur) return false;
  try {
    const s = await api<Session>(method, base(cur.s.id) + path, body ?? {});
    if (pokerSession.get()?.s.id === cur.s.id) pokerSession.set({ s, at: performance.now() });
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404 && e.body.error === 'Session not found') { gone(); toast('That Scrum poker session has ended.') }
    else if (e instanceof ApiError && e.body.session) { pokerSession.set({ s: e.body.session as Session, at: performance.now() }); toast(e.message) }
    else toast('Couldn\'t update the session: ' + (e as Error).message);
    return false;
  }
}

export function showPoker() {
  setView({ poker: true, calendar: false, retro: false, tool: null, pio: false, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
  void poll();
}
export async function joinSession(id: string) {
  try {
    const s = await api<Session>('POST', base(id) + '/join', {});
    pokerSession.set({ s, at: performance.now() });
    history.replaceState(null, '', '#poker=' + s.id);
    if (!store.get().v.poker) showPoker();
  } catch (e) { toast('Couldn\'t join that session: ' + (e as Error).message); void poll() }
  later();
}
export async function newSession(name: string) {
  const s = await api<Session>('POST', '/api/poker', { name });
  pokerSession.set({ s, at: performance.now() });
  history.replaceState(null, '', '#poker=' + s.id);
  later();
}
export async function leaveSession() {
  const cur = pokerSession.get(); if (!cur) return;
  gone();
  try { await api('POST', base(cur.s.id) + '/leave', {}) } catch { /* it ended or the server is away: you've left either way */ }
  void poll();
}
export async function endSession() {
  const cur = pokerSession.get(); if (!cur) return;
  try { await api('POST', base(cur.s.id) + '/end', {}); gone(); toast('Session ended. It\'s in the archive.') } catch (e) { toast('Couldn\'t end the session: ' + (e as Error).message) }
  void poll();
}
const inviteLink = (id: string) => `${location.origin}${location.pathname}#poker=${id}`;
export function copyInvite(id: string) {
  const link = inviteLink(id);
  // No clipboard (a plain-http page, or permission refused): say so, with the link to copy by hand.
  Promise.resolve().then(() => navigator.clipboard.writeText(link)).then(() => toast('Invite link copied.'), () => toast('Couldn\'t copy the invite link. Copy it by hand: ' + link));
}

/** The story the page shows, which a vote or a move is for. */
const current = () => pokerSession.get()?.s.current ?? null;
export const addStories = (stories: NewStory[]) => act('/stories', { stories });
export const moveStories = (order: string[]) => act('/stories', { order }, 'PUT');
export const removeStories = (ids: string[]) => act('/stories/remove', { ids });
export const getArchived = (id: string) => api<Archived>('GET', '/api/poker/archive/' + encodeURIComponent(id));
export const pickStory = (story: string) => act('/current', { story });
export const vote = (card: string | null) => act('/vote', { card, story: current() });
export const setWatching = (onOff: boolean) => act('/watch', { on: onOff });
export const reveal = () => act('/reveal', { story: current() });
/** 3, 2, 1 on everyone's page, then the cards turn over (#819). */
export const countdown = () => act('/countdown', { story: current() });
export const revote = () => act('/revote', { story: current() });
export const skip = () => act('/skip', { story: current() });
export const saveEstimate = (sp: number) => act('/save', { sp, story: current() });
export const nextStory = () => act('/next', { story: current() });
export const undoAuto = () => act('/undo', { story: current() });
export const setOptions = (o: Partial<Options>) => act('/options', o);

// Who is signed in and which modules are on decide what polls. An invite link (#poker=<id>) joins its session once
// poker is known to be on; poker turned off while open goes back to the plan.
let invite = /^#poker=([\w-]{1,64})$/.exec(location.hash)?.[1] ?? null, opened = false;
// Someone else signed in here: what was on screen was the last person's to see. The session open then opens again as them.
let again: string | null = null;
onSwitch(() => {
  const cur = pokerSession.get();
  clearTimeout(pollT); asked++; listAt = -Infinity; pokerList.set(null); pokerErr.set(''); pokerDecks.set(null);
  if (cur) { again = store.get().v.poker ? cur.s.id : null; gone() }
});
people.subscribe(() => {
  if (!on()) {
    again = null; clearTimeout(pollT); pokerList.set(null); pokerSession.set(null);
    if (store.get().v.poker) { setView({ poker: false }); if (people.get()) toast('Scrum poker was turned off.') }
    return;
  }
  if (invite && !opened) { opened = true; void joinSession(invite); return }
  if (again) { const id = again; again = null; void joinSession(id); return }
  void poll();
});
// The plan the page opens at start switches to the plan view; an invited session that has joined by then comes back.
store.subscribe(() => {
  const st = store.get();
  if (!invite || !st.cur) return;
  const id = invite;
  invite = null;
  // After the rest of openPlan, which sets the view once it has set the plan.
  queueMicrotask(() => { if (pokerSession.get()?.s.id === id && !store.get().v.poker) showPoker() });
});
// An invite followed in a page already open (pasted in the address bar, or clicked from Settings) changes only the hash.
// It waits a turn so Settings' unsaved-edits hold can put its hash back first; another session is left before joining.
addEventListener('hashchange', () => queueMicrotask(() => {
  const id = /^#poker=([\w-]{1,64})$/.exec(location.hash)?.[1];
  if (!id || pokerSession.get()?.s.id === id) return;
  if (!on()) { invite = id; opened = false; return }
  void (pokerSession.get() ? leaveSession() : Promise.resolve()).then(() => joinSession(id));
}));

/** A team's own deck (#403): its cards in order and the points each stands for (null: none). */
export interface TeamDeck { id: string; name: string; cards: string[]; sp: (number | null)[]; team_id: number | null; team: string | null }
/** The team decks you can see, loaded when the session options or the decks dialog open. */
export const pokerDecks = cell<TeamDeck[] | null>(null);
export async function loadDecks() {
  try { pokerDecks.set((await api<{ decks: TeamDeck[] }>('GET', '/api/poker/decks')).decks) } catch (e) { toast('Couldn\'t load the team decks: ' + (e as Error).message) }
}
/** Add a deck (id null) or change one; true when it saved. */
export async function saveDeck(id: string | null, d: { name: string; cards: string[]; sp: (number | null)[] }) {
  try {
    await api(id ? 'PUT' : 'POST', '/api/poker/decks' + (id ? '/' + encodeURIComponent(id) : ''), d);
    toast(id ? `Deck "${d.name}" saved.` : `Deck "${d.name}" added. Pick it under Deck.`);
    await loadDecks();
    return true;
  } catch (e) { toast('Couldn\'t save the deck: ' + (e as Error).message); return false }
}
/** Delete a deck; true when it's gone. */
export async function deleteDeck(d: TeamDeck) {
  try { await api('DELETE', '/api/poker/decks/' + encodeURIComponent(d.id), {}); toast(`Deck "${d.name}" deleted. Sessions using it keep its cards.`); await loadDecks(); return true }
  catch (e) { toast('Couldn\'t delete the deck: ' + (e as Error).message); return false }
}
