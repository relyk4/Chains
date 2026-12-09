// What the sprint burndown (#378) and sprint report (#381) read: the plan's change log back to a moment, and the
// newest version saved before a moment. Both come from the server's History; nothing new is stored.
import { norm } from '../model/core';
import type { LogRow } from '../model/history';
import type { Plan } from '../model/types';
import { api } from './api';

const PAGE = 5000;
const url = (plan: string) => `/api/plans/${encodeURIComponent(plan)}`;

/** The plan as saved in the newest version before epoch second `at`; null when none is that old. */
export async function versionBefore(plan: string, at: number): Promise<Plan | null> {
  const vs = await api<{ id: number; ts: number }[]>('GET', `${url(plan)}/versions?limit=2000`), v = vs.find(x => x.ts < at);
  return v ? norm((await api<{ data: unknown }>('GET', `${url(plan)}/versions/${v.id}`)).data) : null;
}

/** The change log of `plan` back to epoch second `from` (newest first), and the items of the version saved before it. */
export async function historySince(plan: string, from: number): Promise<{ rows: LogRow[]; base: Plan['items'] }> {
  const rows: LogRow[] = [];
  for (;;) {
    const page = await api<LogRow[]>('GET', `${url(plan)}/changes?limit=${PAGE}${rows.length ? '&before=' + rows[rows.length - 1]!.id : ''}`);
    rows.push(...page);
    if (page.length < PAGE || page[page.length - 1]!.ts < from) break;
  }
  return { rows, base: (await versionBefore(plan, from))?.items ?? [] };
}
