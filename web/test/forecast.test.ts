// Release forecast (#412): remaining work per week from the change log, the pace over the last whole weeks, and the
// projected finish.
import { describe, expect, test } from 'bun:test';
import { burnUnit, charted, forecast } from '../src/model/forecast';
import type { LogRow } from '../src/model/history';
import type { Item } from '../src/model/types';

const utc = (d: string) => Date.parse(d + 'T00:00:00Z') / 1000;
const task = (id: string, x: Partial<Item> = {}) => ({ id, type: 'task', name: id, status: 'todo', team: '', ...x }) as Item;
let n = 100;
const done = (d: string, id: string): LogRow => ({ id: n--, ts: utc(d) + 43200, item_id: id, item_type: 'task', item_name: id, field: 'Status', old: 'Not started', new: 'Done' });

const items = [task('a', { status: 'done', sp: 3 }), task('b', { status: 'done', sp: 2 }), task('c', { status: 'done' }), task('d', { sp: 5 }), task('e'), task('x', { status: 'done' })];
const rows = [done('2027-03-16', 'c'), done('2027-03-01', 'b'), done('2027-02-10', 'a'), done('2027-02-10', 'x')];
const ids = new Set(['a', 'b', 'c', 'd', 'e']);

describe('forecast', () => {
  test('projects the finish from the work done over the last 6 whole weeks', () => {
    const f = forecast(ids, items, rows, '2027-03-17', 'count', utc);
    expect(f.points).toHaveLength(13);
    expect(f.points[0]).toEqual({ week: '2026-12-21', at: '2026-12-27', remaining: 5, done: 0 });
    expect(f.points.at(-2)).toEqual({ week: '2027-03-08', at: '2027-03-14', remaining: 3, done: 2 });
    expect(f.points.at(-1)).toEqual({ week: '2027-03-15', at: '2027-03-17', remaining: 2, done: 3 });
    // 2 tasks in 6 weeks; 2 left take 6 more weeks
    expect([Math.round(f.pace * 1000) / 1000, f.finish]).toEqual([0.333, '2027-04-28']);
  });

  test('counts story points, finishes today with nothing left, and gives no date without a pace', () => {
    expect(forecast(ids, items, rows, '2027-03-17', 'sp', utc).points.at(-1)).toEqual({ week: '2027-03-15', at: '2027-03-17', remaining: 5, done: 5 });
    expect(forecast(new Set(['a']), items, rows, '2027-03-17', 'count', utc).finish).toBe('2027-03-17');
    expect(forecast(new Set(['e']), items, rows, '2027-03-17', 'count', utc).finish).toBeNull();
    expect([burnUnit([items[3]!]), burnUnit([items[4]!])]).toEqual(['sp', 'count']);
  });
});

describe('charted', () => {
  const created = (d: string, id: string): LogRow => ({ id: n--, ts: utc(d) + 43200, item_id: id, item_type: 'task', item_name: id, field: 'Created', old: '', new: '' });
  const fc = (rs: LogRow[]) => forecast(new Set(['e']), [task('e')], rs, '2027-03-17', 'count', utc);
  test('no work in any week charts nothing', () => {
    expect(charted(forecast(new Set(['zz']), items, rows, '2027-03-17', 'count', utc))).toEqual([]);
  });
  test('work only this week charts nothing: one point is not a line', () => {
    expect(charted(fc([created('2027-03-16', 'e')]))).toEqual([]);
  });
  test('work starting partway through charts from its first week on', () => {
    const c = charted(fc([created('2027-02-17', 'e')]));
    expect([c.length, c[0]!.week, c[0]!.remaining]).toEqual([5, '2027-02-15', 1]);
  });
});
