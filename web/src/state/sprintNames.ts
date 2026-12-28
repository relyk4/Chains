// A sprint renamed on the Calendar, in what only this browser keeps for a plan (#746): its filter, its own saved filters
// and Grid views, and the Board's picked sprint. The server renames the plan itself; the page can't be told about a
// rename it wasn't open for, so per plan it remembers the team's sprints by id and compares when it next sees them.
import { renameInFilter, renameInQueries, renameInViews, type Names } from '../model/sprintNames';
import type { Flt } from '../model/types';
import { calNames, type CalNames } from './planCal';
import { renameViews } from './gridViews';
import { K, LS } from './prefs';
import { renameSaved } from './savedFilters';
import { setFlt, setView, store } from './store';

function known(pid: string): Record<string, string> {
  try { const v = JSON.parse(LS.get(K.spn(pid)) || '{}') as unknown; return v && typeof v === 'object' ? v as Record<string, string> : {} } catch { return {} }
}
function rename(names: Names) {
  const { flt, bdSprint } = store.get().v, f: Flt & Record<string, unknown> = { ...flt };
  if (renameInFilter(f, names)) setFlt(f);
  renameSaved(l => renameInQueries(l, names));
  renameViews(l => renameInViews(l, names));
  const to = bdSprint && names.get(bdSprint);
  if (to) setView({ bdSprint: to });
}

let seen: { pid: string; cal: CalNames } | null = null;
function check() {
  const s = store.get(), pid = s.cur?.id, cal = calNames.get();
  if (!pid || !cal || cal.team !== s.plans.find(p => p.id === pid)?.team || (seen?.pid === pid && seen.cal === cal)) return;
  seen = { pid, cal };
  const was = known(pid), now = Object.fromEntries(cal.list.map(x => [String(x.id), x.name]));
  LS.set(K.spn(pid), JSON.stringify(now));
  // One that two sprints had could mean either.
  const had = Object.values(was), names = new Map(Object.entries(now).flatMap(([id, to]) => { const old = was[id]; return old && old !== to && had.filter(x => x === old).length === 1 ? [[old, to] as const] : [] }));
  if (names.size) rename(names);
}
store.subscribe(check);
calNames.subscribe(check);
