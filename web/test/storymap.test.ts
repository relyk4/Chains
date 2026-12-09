// The Story map (#406): features across, releases down, and a move writing the feature and release back.
import { expect, test } from 'bun:test';
import { mk, norm } from '../src/model/core';
import { planCalc } from '../src/model/compute';
import { smMove, storyMap } from '../src/model/storymap';

const S = () => norm({ title: 'T', releases: [{ id: 'r1', name: 'R1', status: 'planned' }, { id: 'r2', name: 'R2', status: 'planned' }], items: [
  mk('o', 'obj', null, 'Sign up'), mk('f1', 'feat', 'o', 'Create account', { rel: 'r1' }), mk('f2', 'feat', 'o', 'Verify email'),
  mk('a', 'task', 'f1', 'Form'), mk('b', 'task', 'f1', 'Captcha', { rel: 'r2' }), mk('c', 'task', 'f2', 'Send mail'),
  mk('o2', 'obj', null, 'Empty'),
] })!;

test('features across under their objective, releases down, tasks in their cell', () => {
  const P = S(), M = storyMap(P, planCalc(P));
  expect(M.cols.map(c => c.feat.id)).toEqual(['f1', 'f2']);
  expect(M.groups.map(g => [g.obj?.id, g.n])).toEqual([['o', 2]]);
  expect(M.rows.map(r => r.id)).toEqual(['r1', 'r2', '']);
  expect([M.cell('f1', 'r1'), M.cell('f1', 'r2'), M.cell('f2', '')].map(l => l.map(t => t.id))).toEqual([['a'], ['b'], ['c']]);
});

test('features with no objective above them go under Other features, after the objectives', () => {
  const B = S(), P = norm({ ...B, items: [...B.items, mk('f3', 'feat', null, 'Loose'), mk('d', 'task', 'f3', 'Orphan')] })!;
  const C = planCalc(P), M = storyMap(P, C);
  expect(M.cols.map(c => [c.feat.id, c.obj?.id ?? null])).toEqual([['f1', 'o'], ['f2', 'o'], ['f3', null]]);
  expect(M.groups.map(g => [g.obj?.id ?? null, g.n])).toEqual([['o', 2], [null, 1]]);
  expect(M.cell('f3', '').map(t => t.id)).toEqual(['d']);
});

test('a move sets the feature and writes the release only where it differs from the feature\'s', () => {
  const P = S(), it = (id: string) => P.items.find(i => i.id === id)!;
  smMove(P, it('c'), 'f1', 'r1'); expect([it('c').parent, it('c').rel]).toEqual(['f1', '']);
  smMove(P, it('a'), 'f1', ''); expect(it('a').rel).toBe('-');
  smMove(P, it('b'), 'f2', 'r2'); expect([it('b').parent, it('b').rel]).toEqual(['f2', 'r2']);
  smMove(P, it('b'), 'f2', ''); expect(it('b').rel).toBe('');
  const M = storyMap(P, planCalc(P));
  expect([M.cell('f1', 'r1'), M.cell('f1', ''), M.cell('f2', '')].map(l => l.map(t => t.id))).toEqual([['c'], ['a'], ['b']]);
});
