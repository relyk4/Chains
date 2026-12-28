// Team health check (#405): the team's rounds, behind a sign-in and while the module is on (off until an admin turns
// it on), kept up to date by livePage.
import { cell } from './cell';
import { livePage } from './livePage';
import { people } from './team';

/** A round: scores are the averages per question, only once closed; mine your own answer. */
export interface Round { id: string; name: string; sprint_id: number | null; sprint: string | null; created: number; closed: number | null; by_name: string;
  questions: string[]; answers: number; mine: number[] | null; scores: (number | null)[] | null; can_close: boolean }
/** team_size: how many people are on the team, who can answer (#680). */
export interface Pulse { rev: number; team_id: number; team: string; team_size: number; questions: string[]; can_manage: boolean; open: Round | null; rounds: Round[] }

/** The team shown: '' your own. */
export const pulseTeam = cell('');
const page = livePage<Pulse>({ tool: 'health', path: '/api/pulse', what: 'the health check', off: 'Health check was turned off.',
  // Someone on no team has no health check of their own; an admin picks a team.
  query: () => { const team = pulseTeam.get(); return team ? new URLSearchParams({ team }) : people.get()?.me.team_id === null ? null : new URLSearchParams() } }), { act, send } = page;
export const pulse = page.data, pulseErr = page.err, retryPulse = page.reload, showHealth = page.show;
export function pickPulseTeam(team: string) { pulseTeam.set(team); page.reload() }

const round = (id: string) => '/api/pulse/' + encodeURIComponent(id);
export const startRound = (b: { name: string; team_id: number } | { sprint_id: number }) => act('POST', '/api/pulse', b, 'start the round');
export const answerRound = (id: string, scores: number[]) => act('PUT', round(id) + '/answer', { scores }, 'save your answer');
export const closeRound = (id: string) => send('POST', round(id) + '/close', {}, 'close the round');
export const reopenRound = (id: string) => act('POST', round(id) + '/reopen', {}, 'reopen the round');
export const deleteRound = (id: string) => send('DELETE', round(id), {}, 'delete the round');
export const saveQuestions = (team: number, questions: string[]) => act('PUT', '/api/pulse/questions', { team_id: team, questions }, 'save the questions');

// The team picked was deleted, or you no longer are an admin: back to your own.
people.subscribe(() => {
  const p = people.get(), team = pulseTeam.get();
  if (team && !(p?.me.role === 'admin' && p.teams.some(t => String(t.id) === team))) pickPulseTeam('');
});
