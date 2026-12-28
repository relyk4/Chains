// Flow metrics (#383): task times from the change log, cumulative flow by status, percentiles and weekly throughput.
import { describe, expect, test } from 'bun:test';
import { cumulativeFlow, dayRange, daysBetween, flowTasks, percentile, perWeek, throughput } from '../src/model/flow';
import type { LogRow } from '../src/model/history';
import type { Item } from '../src/model/types';

const utc = (d: string) => Date.parse(d + 'T00:00:00Z') / 1000;
const at = (d: string, h = 12) => utc(d) + h * 3600;
const task = (id: string, x: Partial<Item> = {}) => ({ id, type: 'task', name: id.toUpperCase(), status: 'todo', team: '', ...x }) as Item;
let n = 100;
const row = (ts: number, item_id: string, field: string, old = '', nw = ''): LogRow => ({ id: n--, ts, item_id, item_type: 'task', item_name: item_id, field, old, new: nw });

const items = [task('a', { status: 'done', team: 'Web' }), task('b', { status: 'done', team: 'Data' }), task('c', { status: 'doing', team: 'Web' }), task('d', { status: 'done' })];
const rows = [
  row(at('2027-03-10'), 'a', 'Status', 'Blocked', 'Done'),
  row(at('2027-03-09'), 'c', 'Status', 'Not started', 'In progress'),
  row(at('2027-03-08'), 'a', 'Status', 'In progress', 'Blocked'),
  row(at('2027-03-05'), 'b', 'Status', 'Not started', 'Done'),
  row(at('2027-03-04'), 'a', 'Status', 'Not started', 'In progress'),
  row(at('2027-03-02'), 'c', 'Created', '', 'C'),
  row(at('2027-03-01'), 'a', 'Created', '', 'A'),
  row(at('2027-02-28'), 'plan', 'Plan created', '', 'P'),
];

describe('flow metrics', () => {
  test('times each done task from the log; one done before the log is left out', () => {
    expect(flowTasks(items, rows)).toEqual([
      { id: 'a', name: 'A', team: 'Web', created: at('2027-03-01'), started: at('2027-03-04'), done: at('2027-03-10') },
      { id: 'b', name: 'B', team: 'Data', created: null, started: null, done: at('2027-03-05') },
    ]);
    expect(daysBetween(at('2027-03-04'), at('2027-03-10'))).toBe(6);
  });

  test('counts tasks per status at the end of each day, for a team', () => {
    const days = dayRange('2027-03-03', '2027-03-10');
    const all = cumulativeFlow(items, rows, days, utc), web = cumulativeFlow(items, rows, days, utc, s => s.team === 'Web');
    expect(all[0]).toEqual({ todo: 3, doing: 0, blocked: 0, done: 1 });
    expect(all.at(-1)).toEqual({ todo: 0, doing: 1, blocked: 0, done: 3 });
    // Before the plan was made, none of its tasks existed, even those it was made with.
    expect(cumulativeFlow(items, rows, ['2027-02-27', '2027-02-28'], utc)).toEqual([{ todo: 0, doing: 0, blocked: 0, done: 0 }, { todo: 1, doing: 0, blocked: 0, done: 1 }]);
    expect(web.map(c => `${c.todo}${c.doing}${c.blocked}${c.done}`)).toEqual(['2000', '1100', '1100', '1100', '1100', '1010', '0110', '0101']);
  });

  test('percentiles by nearest rank, and throughput per whole Monday-first week', () => {
    expect([percentile([5, 1, 3, 2, 4], 50), percentile([5, 1, 3, 2, 4], 85), percentile([], 50)]).toEqual([3, 5, null]);
    expect(throughput(['2027-03-05', '2027-03-10', '2027-03-11', '2027-02-01'], '2027-03-03', '2027-03-16', '2027-03-16'))
      .toEqual([{ week: '2027-03-08', n: 2 }, { week: '2027-03-15', n: 0, part: true }]);
  });

  test('a week counts as whole once its Friday is over and in the range; the average leaves the rest out (#609)', () => {
    const w = (to: string, day: string) => throughput(['2027-03-08', '2027-03-09', '2027-03-15'], '2027-03-08', to, day);
    expect(w('2027-03-19', '2027-03-19').map(x => !!x.part)).toEqual([false, true]);
    expect(w('2027-03-19', '2027-03-20').map(x => !!x.part)).toEqual([false, false]);
    expect(w('2027-03-16', '2027-04-30').map(x => !!x.part)).toEqual([false, true]);
    expect([perWeek(w('2027-03-16', '2027-03-16')), perWeek(w('2027-03-19', '2027-04-30')), perWeek(w('2027-03-09', '2027-03-09'))]).toEqual([2, 1.5, null]);
  });
});
