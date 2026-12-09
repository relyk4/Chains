// Sprint burndown (#378): the item history replayed from the change log, scope added after the start, deleted items
// brought back from the baseline version, and the ideal line.
import { describe, expect, test } from 'bun:test';
import { burndown, idealLine } from '../src/model/burndown';
import type { LogRow } from '../src/model/history';
import type { Item } from '../src/model/types';

const utc = (d: string) => Date.parse(d + 'T00:00:00Z') / 1000;
const at = (d: string, h: number) => utc(d) + h * 3600;
const task = (id: string, x: Partial<Item>) => ({ id, type: 'task', name: id.toUpperCase(), status: 'todo', ...x }) as Item;
let n = 100;
const row = (ts: number, item_id: string, field: string, old = '', nw = ''): LogRow => ({ id: n--, ts, item_id, item_type: 'task', item_name: item_id.toUpperCase(), field, old, new: nw });

const S1 = { name: 'S1', start: '2027-03-01', end: '2027-03-05' };
const items = [task('a', { sprint: 'S1', sp: 3, status: 'done' }), task('b', { sprint: 'S1', sp: 5, status: 'doing' }), task('c', { sprint: 'S1', sp: 2 }), task('e', { sprint: 'S2', sp: 8 })];
const rows = [
  row(at('2027-03-03', 10), 'd', 'Deleted', 'D', ''),
  row(at('2027-03-02', 15), 'a', 'Status', 'In progress', 'Done'),
  row(at('2027-03-02', 9), 'c', 'Created', '', 'C'),
  row(at('2027-03-01', 12), 'b', 'Sprint', '', 'S1'),
  row(at('2027-02-26', 12), 'a', 'Story points', '2', '3'),
];
const base = [task('a', { sprint: 'S1', sp: 2, status: 'doing' }), task('d', { sprint: 'S1', sp: 1 })];

describe('burndown', () => {
  test('replays the change log day by day, marking scope added after the start', () => {
    const b = burndown(S1, items, rows, '2027-03-03', 'sp', base, utc);
    expect(b.days).toEqual(['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05']);
    // The first morning: A (3 SP, in progress) and D (deleted later, from the baseline); B joins on day one, C is
    // created on day two as A gets done, D is deleted on day three.
    expect(b.points).toEqual([
      { day: '2027-03-01', scope: 4, done: 0, remaining: 4 },
      { day: '2027-03-01', scope: 9, done: 0, remaining: 9 },
      { day: '2027-03-02', scope: 11, done: 3, remaining: 8 },
      { day: '2027-03-03', scope: 10, done: 3, remaining: 7 },
    ]);
    expect(b.added).toEqual([{ id: 'b', name: 'B', day: '2027-03-01', sp: 5 }, { id: 'c', name: 'C', day: '2027-03-02', sp: 2 }]);
    expect(idealLine(b).map(v => Math.round(v * 10) / 10)).toEqual([3.2, 2.4, 1.6, 0.8, 0]);
  });

  test('counts tasks instead of SP, skips weekends and waits for the sprint to start', () => {
    const b = burndown({ ...S1, end: '2027-03-09' }, items, rows, '2027-03-08', 'count', base, utc);
    expect(b.days).toHaveLength(7);
    expect(b.points.at(-1)).toEqual({ day: '2027-03-08', scope: 3, done: 1, remaining: 2 });
    expect(burndown(S1, items, rows, '2027-02-28', 'sp', base, utc).points).toEqual([]);
  });
});
