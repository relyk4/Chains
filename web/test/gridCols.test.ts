// Grid views (#187): whether a view counts as changed, and the Filter button's count (model/gridCols.ts).
import { describe, expect, test } from 'bun:test';
import { DEFAULT_VIEW, filtCount, sameView } from '../src/model/gridCols';
import type { GridView } from '../src/model/types';

const v = (p: Partial<GridView> = {}): GridView => ({ ...structuredClone(DEFAULT_VIEW), ...p });

describe('sameView', () => {
  test('a view\'s id and name don\'t make it a different view', () => {
    expect(sameView(DEFAULT_VIEW, v({ id: 'x', name: 'Mine' }))).toBe(true);
  });
  test('columns, their order and widths, sort, filters and grouping each make it different', () => {
    const cols = DEFAULT_VIEW.cols;
    expect(sameView(DEFAULT_VIEW, v({ cols: cols.slice(0, -1) }))).toBe(false);
    expect(sameView(DEFAULT_VIEW, v({ cols: [cols[0]!, cols[2]!, cols[1]!, ...cols.slice(3)] }))).toBe(false);
    expect(sameView(DEFAULT_VIEW, v({ cols: cols.map(c => c.k === 'owner' ? { ...c, w: 200 } : c) }))).toBe(false);
    expect(sameView(DEFAULT_VIEW, v({ sort: [{ k: 'due', dir: 'asc' }] }))).toBe(false);
    expect(sameView(v({ sort: [{ k: 'due', dir: 'asc' }] }), v({ sort: [{ k: 'due', dir: 'desc' }] }))).toBe(false);
    expect(sameView(DEFAULT_VIEW, v({ filt: { owner: ['amy'] } }))).toBe(false);
    expect(sameView(DEFAULT_VIEW, v({ group: 'owner' }))).toBe(false);
  });
  test('wrap and dense left out read the same as their defaults; set, they differ', () => {
    expect(sameView(DEFAULT_VIEW, v({ dense: false }))).toBe(true);
    expect(sameView(DEFAULT_VIEW, v({ dense: true }))).toBe(false);
    expect(sameView(v({ wrap: true }), v({ wrap: true }))).toBe(true);
    expect(sameView(DEFAULT_VIEW, v({ wrap: true }))).toBe(false);
  });
});

describe('filtCount', () => {
  test('counts each kind of filter once, however many values it holds', () => {
    expect(filtCount({})).toBe(0);
    expect(filtCount({ owner: ['amy', 'zed'], status: ['done'] })).toBe(2);
    expect(filtCount({ status: ['a'], type: ['task'], owner: ['a'], rel: ['r'], under: ['o'], due: 'week', flags: ['late'], text: 'x' })).toBe(8);
  });
  test('the due range\'s dates count with Due, not on their own; an empty text is no filter', () => {
    expect(filtCount({ due: 'range', from: '2026-01-01', to: '2026-02-01' })).toBe(1);
    expect(filtCount({ from: '2026-01-01' })).toBe(0);
    expect(filtCount({ text: '' })).toBe(0);
  });
});
