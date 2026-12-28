// Modules that are plan data, not team tools (the Decision log #330, Risks & issues #328, the roadmap #397): they own no server paths, so
// they apply without a sign-in too, where only the server's --modules-off can turn them off (`/api/me`'s `locked`).
import { api } from './api';
import { cell } from './cell';
import { useStore } from './hooks';
import { store, toast } from './store';
import { moduleCan, moduleOn, people } from './team';

export type PlanModule = 'decisions' | 'raid' | 'reports' | 'roadmap';

/** Without a sign-in, the modules the server locked off; asked once the server is up. */
const locked = cell<readonly string[]>([]);
let asked = false;
store.subscribe(() => {
  const s = store.get();
  // While built-in sign-in's form stands in for the app (#395), the server answers nothing but health.
  if (asked || !s.server.up || s.signin !== null || s.gate !== null) return;
  asked = true;
  api<{ locked?: string[] }>('GET', '/api/me').then(me => { locked.set(me.locked ?? []) })
    .catch((e: Error) => toast.err('Couldn\'t ask the server which modules are on: ' + e.message));
});

/** Is the module on? Behind a sign-in as Settings says; without one unless the server locked it off. */
export function usePlanModOn(id: PlanModule) {
  useStore(s => s.signin); people.use(); locked.use();
  return planModOn(id);
}
/** The same, asked once. */
export const planModOn = (id: PlanModule) => store.get().signin !== null ? moduleOn(people.get(), id) : !locked.get().includes(id);

/** May you change the module's data (#429)? Always without a sign-in, where roles don't apply. */
export function usePlanModCan(id: PlanModule) {
  const si = useStore(s => s.signin) !== null, p = people.use();
  return !si || moduleCan(p, id);
}
