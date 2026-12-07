// Baseline compare (#335): comparePlans() over two small plans, one edit at a time.
import { describe, expect, test } from 'bun:test';
import { mk, norm, sample } from '../src/model/core';
import { comparePlans, stepTxt } from '../src/model/compare';
import type { Item, Plan } from '../src/model/types';

function plan(): Plan {
  const items: Item[] = [
    mk('o', 'obj', null, 'Objective'), mk('f', 'feat', 'o', 'Feature'),
    mk('a', 'task', 'f', 'A', { owner: 'Ann', due: '2026-03-02' }),
    mk('b', 'task', 'f', 'B', { deps: [{ id: 'a', type: 'FS', lag: 0, st: 'auto', note: '' }] }),
    mk('m', 'ms', null, 'Gate', { deps: [{ id: 'b', type: 'FS', lag: 0, st: 'auto', note: '' }] }),
  ];
  return norm({ title: 'T', items })!;
}
const clone = (S: Plan) => norm(JSON.parse(JSON.stringify(S)))!;
const it = (S: Plan, id: string) => S.items.find(i => i.id === id)!;

describe('comparePlans (#335)', () => {
  test('the same plan has no changes', () => {
    const S = plan(), r = comparePlans(S, clone(S));
    expect(r.items).toEqual([]);
    expect(r.totals).toEqual({ later: 0, earlier: 0, added: 0, removed: 0, dates: 0, owner: 0, status: 0, linksAdded: 0, linksRemoved: 0, changed: 0 });
  });

  test('a new link moves its task and what follows later, with the step before and after', () => {
    const B = plan(), N = clone(B);
    N.items.push(mk('c', 'task', 'f', 'C'));
    it(N, 'a').deps.push({ id: 'c', type: 'FS', lag: 1, st: 'auto', note: '' });
    const r = comparePlans(B, N);
    expect(r.byId.a!.step).toEqual({ from: 1, to: 3, delta: 2 });
    expect(r.byId.b!.step).toEqual({ from: 2, to: 4, delta: 2 });
    expect(r.byId.m!.step).toEqual({ from: 2, to: 4, delta: 2 });
    expect(r.byId.a!.linksAdded).toEqual([{ id: 'c', label: '1.1.3', type: 'FS', lag: 1 }]);
    expect(r.byId.c!.kind).toBe('added');
    expect(r.totals).toMatchObject({ later: 3, earlier: 0, added: 1, linksAdded: 1, changed: 3 });
  });

  test('removing a link moves work earlier', () => {
    const B = plan(), N = clone(B); it(N, 'b').deps = [];
    const r = comparePlans(B, N);
    expect(r.byId.b!.step).toEqual({ from: 2, to: 1, delta: -1 });
    expect(r.byId.b!.linksRemoved.map(l => l.id)).toEqual(['a']);
    expect(r.totals).toMatchObject({ earlier: 2, linksRemoved: 1 });
  });

  test('dates, owner and status changes, with the values before and after', () => {
    const B = plan(), N = clone(B);
    Object.assign(it(N, 'a'), { owner: 'Bo', status: 'doing', due: '2026-03-09', startBy: '2026-03-01' });
    const d = comparePlans(B, N).byId.a!;
    expect(d.kind).toBe('changed');
    expect(d.owner).toEqual({ from: 'Ann', to: 'Bo' });
    expect(d.status).toEqual({ from: 'todo', to: 'doing' });
    expect(d.dates).toEqual({ due: { from: '2026-03-02', to: '2026-03-09' }, startBy: { from: '', to: '2026-03-01' } });
    expect(d.step).toBeUndefined();
  });

  test('removed items come last, with their baseline label and links', () => {
    const B = plan(), N = clone(B); N.items = N.items.filter(i => i.id !== 'b'); it(N, 'm').deps = [];
    const r = comparePlans(B, N), last = r.items[r.items.length - 1]!;
    expect(last).toMatchObject({ id: 'b', kind: 'removed', label: '1.1.2', name: 'B' });
    expect(last.linksRemoved.map(l => l.id)).toEqual(['a']);
    expect(r.totals.removed).toBe(1);
  });

  test('baseline spans cover every dated item, groups from their tasks', () => {
    const S = plan(), r = comparePlans(S, clone(S));
    expect(r.spans.a).toBeDefined();
    expect(r.spans.f).toEqual(r.spans.a!);
    expect(r.spans.b).toBeUndefined();
  });

  test('the sample plan against itself with only a new title has no changes', () => {
    const B = norm(sample())!, N = clone(B); N.title = 'Other';
    expect(comparePlans(B, N).items).toEqual([]);
  });

  test('stepTxt signs the move', () => { expect(stepTxt(2)).toBe('+2'); expect(stepTxt(-1)).toBe('−1') });
});
