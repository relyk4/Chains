// Ideas (#390): the ideas of the teams you see, behind a sign-in and while the module is on, kept up to date by livePage.
import type { Horizon } from '../model/discovery';
import { livePage } from './livePage';
import { planChanged, planReady } from './serverEdit';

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

const page = livePage<List>({ tool: 'ideas', path: '/api/ideas', what: 'the ideas', off: 'Ideas were turned off.' }), { act, send } = page;
export const ideas = page.data, ideasErr = page.err, retryIdeas = page.reload, showIdeas = page.show;
const one = (id: string) => '/api/ideas/' + encodeURIComponent(id);
export const addIdea = (b: { title: string; description: string; asked_by: string; team_id: number | null }) => act('POST', '/api/ideas', b, 'add the idea');
export const editIdea = (id: string, b: Partial<Pick<Idea, 'title' | 'description' | 'asked_by' | 'status' | 'horizon' | 'value' | 'effort'>> & { score?: Omit<IdeaScore, 'value'> | null }) => act('PATCH', one(id), b, 'change the idea');
export const voteIdea = (id: string, v: boolean) => act('POST', one(id) + '/vote', { on: v }, 'vote');
export const deleteIdea = (id: string) => send('DELETE', one(id), {}, 'delete the idea');
/** Make the idea a task (under a feature) or a feature (under an objective) in the plan. */
export async function promoteIdea(id: string, b: { plan: string; type: 'task' | 'feat'; parent: string }, planName: string): Promise<boolean> {
  if (!await planReady(b.plan) || !await act('POST', one(id) + '/promote', b, 'promote the idea')) return false;
  await planChanged(b.plan, showIdeas, `${b.type === 'task' ? 'Task' : 'Feature'} added to ${planName}.`);
  return true;
}
