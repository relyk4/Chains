// What the sprint burndown (#378) replays: the plan's change log back to a moment, and the items of the newest version
// saved before it (for items deleted since). Both come from the server's History; nothing new is stored.
import { norm } from '../model/core';
import type { LogRow } from '../model/history';
import type { Item } from '../model/types';
import { api } from './api';

const PAGE = 5000;

/** The change log of `plan` back to epoch second `from` (newest first), and the items of the version saved before it. */
export async function historySince(plan: string, from: number): Promise<{ rows: LogRow[]; base: Item[] }> {
  const url = `/api/plans/${encodeURIComponent(plan)}`, rows: LogRow[] = [];
  for (;;) {
    const page = await api<LogRow[]>('GET', `${url}/changes?limit=${PAGE}${rows.length ? '&before=' + rows[rows.length - 1]!.id : ''}`);
    rows.push(...page);
    if (page.length < PAGE || page[page.length - 1]!.ts < from) break;
  }
  const vs = await api<{ id: number; ts: number }[]>('GET', `${url}/versions?limit=2000`), v = vs.find(x => x.ts < from);
  const base = v ? norm((await api<{ data: unknown }>('GET', `${url}/versions/${v.id}`)).data)?.items ?? [] : [];
  return { rows, base };
}
