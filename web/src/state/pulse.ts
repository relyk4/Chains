// Team health check (#405): the team's rounds, behind a sign-in and while the module is on (off until an admin turns
// it on). Live like Standup: while Health check is shown the page asks GET /api/pulse?rev=N every few seconds and
// gets the list only when something changed. Nothing polls while it isn't shown or the tab is hidden.
import { api } from './api';
import { cell } from './cell';
import { orToast, setView, store, toast } from './store';
import { moduleOn, people } from './team';

/** A round: scores are the averages per question, only once closed; mine your own answer. */
export interface Round { id: string; name: string; sprint_id: number | null; sprint: string | null; created: number; closed: number | null; by_name: string;
  questions: string[]; answers: number; mine: number[] | null; scores: (number | null)[] | null; can_close: boolean }
/** team_size: how many people are on the team, who can answer (#680). */
export interface Pulse { rev: number; team_id: number; team: string; team_size: number; questions: string[]; can_manage: boolean; open: Round | null; rounds: Round[] }

export const pulse = cell<Pulse | null>(null);
/** The team shown: '' your own. */
export const pulseTeam = cell('');
/** Why the rounds can't be shown, when they never loaded; '' otherwise. */
export const pulseErr = cell('');

const POLL = 3000;
const on = () => moduleOn(people.get(), 'health');
const shown = () => store.get().v.tool === 'health';

let pollT: ReturnType<typeof setTimeout> | undefined, asked = 0;
async function poll(fresh = false) {
  clearTimeout(pollT);
  // Someone on no team has no health check of their own; an admin picks a team.
  if (!on() || !shown() || document.visibilityState === 'hidden' || (!pulseTeam.get() && people.get()?.me.team_id === null)) return;
  const n = ++asked, team = pulseTeam.get(), cur = pulse.get(), q = new URLSearchParams(team ? { team } : {});
  if (cur && !fresh) q.set('rev', String(cur.rev));
  try {
    const r = await api<Pulse | { rev: number; unchanged: true }>('GET', '/api/pulse?' + q.toString());
    if (n === asked && pulseTeam.get() === team) { pulseErr.set(''); if (!('unchanged' in r)) pulse.set(r) }
  } catch (e) {
    // With nothing on screen the page itself says so, in place of the placeholder; the next poll tries again.
    if (n === asked) { if (pulse.get()) toast('Couldn\'t load the health check: ' + (e as Error).message); else pulseErr.set((e as Error).message) }
  }
  if (n === asked) pollT = setTimeout(() => void poll(), POLL);
}

export function showHealth() {
  setView({ tool: 'health', retro: false, poker: false, calendar: false, pio: false, decisions: false, raid: false, report: false, roadmap: false, railOpen: false, sel: null, selRel: null, qe: null, msel: [], histOpen: false, calOpen: false });
  void poll(true);
}
export function pickPulseTeam(team: string) { pulseTeam.set(team); pulse.set(null); retryPulse() }
export function retryPulse() { pulseErr.set(''); void poll(true) }

/** Every change answers with the whole list. Throws why it failed, as the page says it. */
async function send(method: string, url: string, body: unknown, what: string) {
  try {
    const r = await api<Pulse>(method, url, body);
    if (pulseTeam.get() === '' || String(r.team_id) === pulseTeam.get()) { asked++; pulse.set(r); void poll() }
  } catch (e) { throw new Error(`Couldn't ${what}: ${(e as Error).message}`, { cause: e }) }
}
/** send, with a failure in a toast; true when it went through. */
const act = (...a: Parameters<typeof send>) => orToast(send(...a));
const round = (id: string) => '/api/pulse/' + encodeURIComponent(id);
export const startRound = (b: { name: string; team_id: number } | { sprint_id: number }) => act('POST', '/api/pulse', b, 'start the round');
export const answerRound = (id: string, scores: number[]) => act('PUT', round(id) + '/answer', { scores }, 'save your answer');
export const closeRound = (id: string) => send('POST', round(id) + '/close', {}, 'close the round');
export const reopenRound = (id: string) => act('POST', round(id) + '/reopen', {}, 'reopen the round');
export const deleteRound = (id: string) => send('DELETE', round(id), {}, 'delete the round');
export const saveQuestions = (team: number, questions: string[]) => act('PUT', '/api/pulse/questions', { team_id: team, questions }, 'save the questions');

addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void poll() });
// Someone else signed in (a demo switch): the list, with its picked scores, is theirs to load (#816).
let whose: number | undefined;
people.subscribe(() => {
  const me = people.get()?.me.id;
  if (me !== whose) { whose = me; pulseTeam.set(''); if (pulse.get()) { pulse.set(null); if (shown()) void poll(true) } }
  if (on()) return;
  clearTimeout(pollT); pulse.set(null);
  if (shown()) { setView({ tool: null }); if (people.get()) toast('Health check was turned off.') }
});
