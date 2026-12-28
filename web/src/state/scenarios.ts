// Scenarios (#409): what-if drafts of the open plan. A scenario is a plan of its own on the server (so it autosaves,
// keeps versions and follows the live plan's access), opened like any plan; these calls fork, apply and discard one.
import { api, ApiError, type PlanMeta } from './api';
import { compared, compareWith } from './baseline';
import { leavePlan, openPlan, store, toast, toastWithBack } from './store';

const url = (id: string, p = '') => `/api/plans/${encodeURIComponent(id)}${p}`;

export const listScenarios = (id: string) => api<PlanMeta[]>('GET', url(id, '/scenarios'));

/** Fork the open plan into a scenario named `name` and open it, comparing it with the live plan. */
export async function forkScenario(name: string): Promise<void> {
  const live = store.get().cur!.id;
  if (!await leavePlan()) return;
  const s = await api<PlanMeta>('POST', url(live, '/scenarios'), { name });
  if (await openPlan(s.id)) await compareLive();
}

/** Compare the open scenario with its live plan as it is now (the baseline compare, decision 109). */
export async function compareLive(): Promise<void> {
  const sc = store.get().cur?.scenario;
  if (sc) await compareWith({ vid: 0, note: 'Live plan', ts: 0, plan: sc.of });
}

/** Save the open scenario onto its live plan and open that. Offered only while comparing with the live plan, and
 * refused (409) when the live plan moved since: the user compares again and sees what they would overwrite. */
export async function applyScenario(): Promise<void> {
  const cur = store.get().cur!, sc = cur.scenario!;
  if (!await leavePlan()) return;
  const name = store.get().plan.S.title;
  try { await api('POST', url(cur.id, '/apply'), { base_rev: compared.get()?.meta.rev }) }
  catch (e) {
    if (!(e instanceof ApiError && e.status === 409)) throw e;
    await compareLive();
    toast('The live plan has changed since you compared. Check the comparison again, then apply.');
    return;
  }
  await openPlan(sc.of);
  toastWithBack(`Applied "${name}". Its edits are now one version in the live plan's History.`);
}

/** Delete the open scenario and go back to its live plan. */
export async function discardScenario(): Promise<void> {
  const cur = store.get().cur!, sc = cur.scenario!, name = store.get().plan.S.title;
  if (!await leavePlan()) return;
  await api('POST', url(cur.id, '/discard'));
  await openPlan(sc.of);
  toast(`Discarded "${name}".`);
}
