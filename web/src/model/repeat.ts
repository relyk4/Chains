// Recurring tasks (#413, decision 147): a task that repeats gets its next copy when it is marked done. Pure; the store
// runs spawnRepeats() after every plan edit, so a task done from the editor, Grid, Board, menu or bulk bar all repeat.
import { isoDay, ymdNum } from '../../../shared/dates';
import { dn, nid } from './core';
import type { Item, Plan, Repeat } from './types';

export const REPEATS: [Repeat, string][] = [['week', 'Every week'], ['2weeks', 'Every 2 weeks'], ['month', 'Every month'], ['sprint', 'Every sprint']];
export const repeatTxt = (r: Repeat) => REPEATS.find(x => x[0] === r)![1].toLowerCase();

/** A date moved on by one period; a month keeps the day, or the month's last day when it has fewer. */
export function nextDate(d: string, r: Repeat): string {
  const n = dn(d); if (n === null) return d;
  if (r !== 'month') return isoDay(n + (r === 'week' ? 7 : 14));
  const [y, m, day] = d.split('-').map(Number) as [number, number, number], last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return isoDay(ymdNum(y, m + 1, Math.min(day, last)));
}
/** The sprint after s: the next on the team's Calendar, else the same name with its last number one up ("Sprint 4"
 * to "Sprint 5"); '' when neither works. */
export function nextSprint(s: string, names: readonly string[] | null): string {
  if (!s) return '';
  if (names) { const i = names.indexOf(s); if (i >= 0) return names[i + 1] ?? '' }
  const m = /^(.*?)(\d+)(\D*)$/.exec(s);
  return m ? m[1]! + (+m[2]! + 1) + m[3]! : '';
}

/** For each done task that repeats, adds its next copy right after it: not started, dates moved on one period, no
 * ticket, and the repeat moved to the copy so the done one never repeats twice. Returns the copies. */
export function spawnRepeats(S: Plan, sprints: readonly string[] | null): Item[] {
  const out: Item[] = [];
  for (let i = 0; i < S.items.length; i++) {
    const it = S.items[i]!; if (it.type !== 'task' || !it.repeat || it.status !== 'done') continue;
    const r = it.repeat, c: Item = { ...structuredClone(it), id: nid(), status: 'todo', startedOn: '', doneOn: '', blocker: '', key: '', url: '', earliest: null, collapsed: false };
    delete c.synced;
    c.startBy = it.startBy && nextDate(it.startBy, r); c.due = it.due && nextDate(it.due, r);
    if (r === 'sprint' && it.sprint) { const n = nextSprint(it.sprint, sprints); if (n) c.sprint = n; else delete c.sprint }
    delete it.repeat;
    S.items.splice(i + 1, 0, c); out.push(c); i++;
  }
  return out;
}
