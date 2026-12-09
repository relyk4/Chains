// The Portfolio (#379): portfolio() over two small plans: rows, rollups, late flags and the shared span.
import { describe, expect, test } from 'bun:test';
import { mk, norm } from '../src/model/core';
import { portfolio } from '../src/model/portfolio';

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
  });
});
