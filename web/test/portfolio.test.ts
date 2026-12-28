// The Portfolio (#379): portfolio() over two small plans: rows, rollups, late flags and the shared span.
import { describe, expect, test } from 'bun:test';
import { dn, mk, norm } from '../src/model/core';
import { pfMonths, portfolio } from '../src/model/portfolio';

const A = norm({ title: 'A', cal: { asof: '2030-03-10' }, releases: [{ id: 'r', name: 'R1', due: '2030-03-05', status: 'planned' }], items: [
  mk('o', 'obj', null, 'Objective'), mk('f', 'feat', 'o', 'Feature', { rel: 'r' }),
  mk('a', 'task', 'f', 'A', { status: 'done', startBy: '2030-02-01', doneOn: '2030-02-10' }),
  mk('b', 'task', 'f', 'B', { due: '2030-03-01' }),
] })!;
const B = norm({ title: 'B', items: [mk('o2', 'obj', null, 'Lone', {})] })!;

describe('portfolio (#379)', () => {
  test('rows roll up their tasks, carry the late flags and share one span', () => {
    const P = portfolio([{ id: 'pa', name: 'Plan A', S: A }, { id: 'pb', name: '', S: B }]);
    expect(P.plans.map(p => [p.id, p.name, p.done, p.total, p.pct])).toEqual([['pa', 'Plan A', 1, 2, 50], ['pb', 'B', 0, 0, 0]]);
    const [o, f, r] = P.plans[0]!.rows;
    expect([o!.kind, o!.done, o!.total, f!.kind, f!.name]).toEqual(['obj', 1, 2, 'feat', 'Feature']);
    // B is due Mar 1 and open on the as-of day, Mar 10: nine days overdue, on its feature, objective and plan
    expect([o!.od, f!.od, P.plans[0]!.od]).toEqual([9, 9, 9]);
    expect([r!.kind, r!.name, r!.done, r!.total, r!.od]).toEqual(['rel', 'R1', 1, 2, 5]);
    expect(r!.a).toBe(r!.b);
    expect([P.lo, P.hi]).toEqual([o!.a, r!.b === null ? null : Math.max(r!.b, o!.b!)]);
    expect(P.plans[1]!.rows).toEqual([{ id: 'o2', kind: 'obj', name: 'Lone', a: null, b: null, done: 0, total: 0 }]);
    // Without dates of their own, rows carry nothing more (#557).
    expect(P.plans[0]!.rows.some(r => 'own' in r)).toBe(false);
  });

  test('objectives and features carry their own Start and Due with the late flag, and widen the span (#557)', () => {
    const S = norm(JSON.parse(JSON.stringify(A)))!;
    Object.assign(S.items.find(i => i.id === 'f')!, { startBy: '2030-01-15', due: '2030-02-20' });
    Object.assign(S.items.find(i => i.id === 'o')!, { due: '2030-06-30' });
    const P = portfolio([{ id: 'pa', name: 'Plan A', S }]), [o, f] = P.plans[0]!.rows;
    // f: past its Due on Mar 10 with B still open, and B runs to Mar 1, past Feb 20.
    expect(f!.own).toEqual({ sb: dn('2030-01-15'), due: dn('2030-02-20'), late: true, risk: false, flag: 'Overdue 18 days' });
    expect(o!.own).toMatchObject({ sb: null, due: dn('2030-06-30'), late: false });
    expect([P.lo, P.hi]).toEqual([dn('2030-01-15'), dn('2030-06-30')]);
  });

  test('the axis names the year first and at each January, and fewer months on a very long timeline (#638)', () => {
    const ax = (a: string, b: string) => pfMonths(dn(a)!, dn(b)!);
    expect(ax('2030-11-20', '2031-02-10').map(m => [m.month, m.year])).toEqual([[11, 2030], [0, 2031], [1, null]]);
    expect(ax('2030-01-01', '2036-01-01')).toHaveLength(73);
    const far = ax('2030-01-01', '2206-01-01');
    expect(far.length).toBeLessThanOrEqual(121);
    expect(far.every(m => m.month === 0 && m.year !== null)).toBe(true);
  });
});
