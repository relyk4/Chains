// A sprint renamed on the Calendar, in what only this browser keeps for a plan (#746): its filter, its own saved filters
// and Grid views, and the Board's picked sprint. The server renames the plan itself; the page can't be told about a
// rename it wasn't open for, so per plan it remembers the team's sprints by id and compares when it next sees them.
import { renameInFilter, renameInQueries, renameInViews } from '../model/sprintNames';
import type { Flt } from '../model/types';
import { calNames, type CalNames } from './planCal';
import { renameViews } from './gridViews';
import { K, LS } from './prefs';
import { renameSaved } from './savedFilters';
import { setFlt, setView, store } from './store';

function known(pid: string): Record<string, string> {
  try { const v = JSON.parse(LS.get(K.spn(pid)) || '{}') as unknown; return v && typeof v === 'object' ? v as Record<string, string> : {} } catch { return {} }
}
function rename(from: string, to: string) {
  const { flt, bdSprint } = store.get().v, f: Flt & Record<string, unknown> = { ...flt };
  if (renameInFilter(f, from, to)) setFlt(f);
  renameSaved(l => renameInQueries(l, from, to));
  renameViews(l => renameInViews(l, from, to));
  if (bdSprint === from) setView({ bdSprint: to });
}

let seen: { pid: string; cal: CalNames } | null = null;
function check() {
  const s = store.get(), pid = s.cur?.id, cal = calNames.get();
  if (!pid || !cal || cal.team !== s.plans.find(p => p.id === pid)?.team || (seen?.pid === pid && seen.cal === cal)) return;
  seen = { pid, cal };
  const was = known(pid), now = Object.fromEntries(cal.list.map(x => [String(x.id), x.name]));
  LS.set(K.spn(pid), JSON.stringify(now));
  // A name another sprint has taken since is that sprint's.
  for (const [id, name] of Object.entries(now)) { const old = was[id]; if (old && old !== name && !cal.sprints.includes(old)) rename(old, name) }
}
store.subscribe(check);
calNames.subscribe(check);
