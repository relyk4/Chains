// The Team tab's PI and sprint planning (#227): the zoom and the PI or sprint picked, the range the calendar loads
// for it, and each of its sprints' capacity tables. Follows the sprints (which reload on every team change, #135), so
// teammates' changes show without a reload.
import { today } from '../../../shared/dates';
import { planOf, type Zoom } from '../model/plan';
import { api } from './api';
import { cell } from './cell';
import { calendar, calPick } from './ooo';
import { sprints, type CapTable, type Pi, type Sprint } from './sprints';
import { toast } from './store';

/** weekends: the planning grid shows Saturday and Sunday too. */
export interface PlanPick { zoom: Zoom; pi: number | null; sprint: number | null; weekends: boolean }
export const planPick = cell<PlanPick>({ zoom: 'pi', pi: null, sprint: null, weekends: false });
/** The capacity tables of the sprints planned, in date order (the Capacity tab's, from the same server rule). */
export const planCap = cell<{ key: string; can_edit: boolean; tables: CapTable[] } | null>(null);

/** What the Team tab plans now; null shows the month. */
export function currentPlan() {
  const list = sprints.get();
  return list ? planOf<Sprint, Pi>(list.sprints, list.pis, planPick.get(), calendar.get()?.today ?? today()) : null;
}

let asked = 0;
async function sync(): Promise<void> {
  const pick = calPick.get(), plan = pick.view === 'team' ? currentPlan() : null;
  if (pick.view === 'team' && (pick.span?.from !== plan?.from || pick.span?.to !== plan?.to)) {
    calPick.set({ ...pick, span: plan ? { from: plan.from, to: plan.to } : undefined });
  }
  const n = ++asked;
  if (!plan) { planCap.set(null); return }
  const key = plan.zoom === 'pi' ? 'pi:' + plan.pi!.id : 'sprint:' + plan.sprints[0]!.id;
  const r = plan.zoom === 'pi' ? await api<{ can_edit: boolean; tables: CapTable[] }>('GET', `/api/pis/${plan.pi!.id}/capacity`)
    : await api<CapTable>('GET', '/api/capacity?sprint=' + plan.sprints[0]!.id).then(t => ({ can_edit: t.can_edit, tables: [t] }));
  if (n === asked) planCap.set({ key, ...r });
}
const run = () => { sync().catch((e: Error) => toast('Couldn\'t load the PI: ' + e.message)) };
sprints.subscribe(run);
planPick.subscribe(run);

/** Pick a zoom, PI or sprint. */
export const showPlan = (p: Partial<PlanPick>) => planPick.set({ ...planPick.get(), ...p });
