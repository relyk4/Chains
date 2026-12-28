// What the sprint burndown (#378) replays: the plan's change log back to a moment, and the newest version saved before
// a moment. Both come from the server's History; nothing new is stored. The log is kept per plan for the page's life:
// a later call fetches only the rows newer than the newest held, and older ones only when asked further back. Every
// view of the plan (Capacity, the Status report draft) shares it.
import { useEffect, useState } from 'react';
import { norm } from '../model/core';
import type { LogRow } from '../model/history';
import type { Plan } from '../model/types';
import { api } from './api';
import { useStore } from './hooks';
import { toast } from './store';

const PAGE = 5000;
const url = (plan: string) => `/api/plans/${encodeURIComponent(plan)}`;
const page = (plan: string, before?: number) => api<LogRow[]>('GET', `${url(plan)}/changes?limit=${PAGE}${before === undefined ? '' : '&before=' + before}`);

/** A plan's log as held: newest first; all: nothing older is left on the server. */
interface Held { rows: LogRow[]; all: boolean }
const logs = new Map<string, Held>(), bases = new Map<string, Promise<Plan | null>>();
// One fetch at a time per plan, so two views asking at once don't fetch the same rows twice.
const queue = new Map<string, Promise<unknown>>();

/** The plan as saved in the newest version before epoch second `at`; null when none is that old. A version from
 * before a moment doesn't change, so each is fetched once. */
export function versionBefore(plan: string, at: number): Promise<Plan | null> {
  const k = `${plan}:${at}`;
  let p = bases.get(k);
  if (!p) {
    p = api<{ id: number }[]>('GET', `${url(plan)}/versions?limit=1&before_ts=${at}`)
      .then(async ([v]) => (v ? norm((await api<{ data: unknown }>('GET', `${url(plan)}/versions/${v.id}`)).data) : null));
    p.catch(() => bases.delete(k));
    bases.set(k, p);
  }
  return p;
}

async function fetchLog(plan: string, from: number): Promise<LogRow[]> {
  const h = logs.get(plan) ?? { rows: [], all: false };
  if (h.rows.length) {
    // Newer rows: pages from the newest until one reaches what's held.
    const top = h.rows[0]!.id, fresh: LogRow[] = [];
    for (;;) {
      const p = await page(plan, fresh.length ? fresh[fresh.length - 1]!.id : undefined), nw = p.filter(r => r.id > top);
      fresh.push(...nw);
      if (nw.length < p.length || p.length < PAGE) break;
    }
    if (fresh.length) h.rows = [...fresh, ...h.rows];
  }
  // Older rows, until they reach back to `from`.
  while (!h.all && (!h.rows.length || h.rows[h.rows.length - 1]!.ts >= from)) {
    const p = await page(plan, h.rows.length ? h.rows[h.rows.length - 1]!.id : undefined);
    h.rows = [...h.rows, ...p];
    if (p.length < PAGE) h.all = true;
  }
  logs.set(plan, h);
  return h.rows;
}

/** The change log of `plan` back to epoch second `from` at least (newest first), and the items of the version saved
 * before `from` (none for 0: the whole log). */
export async function historySince(plan: string, from: number): Promise<{ rows: LogRow[]; base: Plan['items'] }> {
  const run = (queue.get(plan) ?? Promise.resolve()).catch(() => undefined).then(() => fetchLog(plan, from));
  queue.set(plan, run);
  const [rows, base] = await Promise.all([run, from ? versionBefore(plan, from) : null]);
  return { rows, base: base?.items ?? [] };
}

/** A plan other than the open one, by id and the rev it was read at (a dashboard's pin, #410). */
export interface PlanRef { id: string; rev: number }

/** The open plan's (or `of`'s) change log back to epoch second `from` (0: all of it), loaded again whenever the plan is
 * saved; null while it loads. what: the view asking, for the error. */
export function usePlanHistory(from: number, what: string, of?: PlanRef): { rows: LogRow[]; base: Plan['items'] } | null {
  const curId = useStore(s => s.cur?.id), curRev = useStore(s => s.cur?.rev), plan = of ? of.id : curId, rev = of ? of.rev : curRev;
  const [got, setGot] = useState<{ key: string; rows: LogRow[]; base: Plan['items'] } | null>(null), at = `${plan ?? ''}:${from}:`, key = at + String(rev ?? 0);
  useEffect(() => {
    if (!plan) return;
    let live = true;
    historySince(plan, from).then(r => { if (live) setGot({ key, ...r }) })
      .catch((e: Error) => { if (live) toast.err(`Couldn't load the plan's history for ${what}: ${e.message}`) });
    return () => { live = false };
  }, [plan, key, from, what]);
  return got?.key.startsWith(at) ? got : null;
}
