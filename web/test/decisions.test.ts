// The Decision log (#330): norm() on the plan's optional `decisions`.
import { describe, expect, test } from 'bun:test';
import { norm, replacedVia } from '../src/model/core';
import { planPool } from '../src/model/search';
import { recalc } from '../src/model/compute';
import type { ViewCtx } from '../src/model/types';
import { parseQuery, matches } from '../../shared/search';

const items = [{ id: 'o1', type: 'obj', name: 'O' }, { id: 't1', type: 'task', parent: 'o1', name: 'Load' }];
const dec = (o: Record<string, unknown> = {}) => ({ id: 'd1', title: 'Use the feed', date: '2030-01-10', by: 'Jo', decision: 'Take it', why: 'Cheaper', options: 'Build our own', status: 'decided', items: ['t1'], ...o });

describe('norm() decisions', () => {
  test('a plan without decisions has none, and gains no field', () => {
    expect('decisions' in norm({ items })!).toBe(false);
    expect('decisions' in norm({ items, decisions: [] })!).toBe(false);
    expect('decisions' in norm({ items, decisions: 'x' })!).toBe(false);
  });

  test('a whole decision comes through as it is', () => {
    expect(norm({ items, decisions: [dec()] })!.decisions as unknown[]).toEqual([dec()]);
  });

  test('missing fields default; unknown status is Proposed; bad dates and non-text drop', () => {
    expect(norm({ items, decisions: [{ id: 'd1', status: 'constructor', date: '10/01/2030', title: 5, items: 'x' }] })!.decisions)
      .toEqual([{ id: 'd1', title: '', date: '', by: '', decision: '', why: '', options: '', status: 'proposed', items: [] }]);
  });

  test('ids outside [\\w-]{1,64} get fresh ones, and references follow', () => {
    const S = norm({ items: [...items, { id: 'bad id', type: 'task', parent: 'o1', name: 'X' }], decisions: [dec({ id: 'a b', items: ['bad id'] }), dec({ id: 'd2', status: 'superseded', supersededBy: 'a b' })] })!;
    const [a, b] = S.decisions!, x = S.items.find(i => i.name === 'X')!;
    expect(a!.id).toMatch(/^[\w-]{1,64}$/);
    expect(a!.items).toEqual([x.id]);
    expect(b!.supersededBy).toBe(a!.id);
  });

  test('links only to items the plan holds; duplicates go; replacement must be another decision', () => {
    const S = norm({ items, decisions: [dec({ items: ['t1', 't1', 'gone', 'toString'] }), dec({ id: 'd2', status: 'superseded', supersededBy: 'd2' }), dec({ id: 'd3', status: 'superseded', supersededBy: 'nope' }), dec({ id: 'd4', status: 'superseded', supersededBy: 'd1' }), dec({ id: 'd5', supersededBy: 'd1' }), dec()] })!;
    expect(S.decisions!.map(d => [d.id, d.items, d.supersededBy])).toEqual([['d1', ['t1'], undefined], ['d2', ['t1'], undefined], ['d3', ['t1'], undefined], ['d4', ['t1'], 'd1'], ['d5', ['t1'], undefined]]);
  });

  test('text is capped', () => {
    expect(norm({ items, decisions: [dec({ title: 'x'.repeat(500) })] })!.decisions![0]!.title).toHaveLength(200);
  });
});

describe('Replaced by never closes a loop (#633)', () => {
  const sup = (id: string, by?: string) => dec({ id, status: by ? 'superseded' : 'decided', supersededBy: by });
  const ds = (...xs: Record<string, unknown>[]) => norm({ items, decisions: xs })!.decisions!;

  test('A replaced by B: B can\'t be replaced by A (A>B>A)', () => {
    const all = ds(sup('a', 'b'), sup('b'));
    expect([...replacedVia(all, 'b')]).toEqual(['a']);
    expect(replacedVia(all, 'a').size).toBe(0);
  });

  test('A>B>C: C can\'t be replaced by A or B (A>B>C>A); an unrelated D can be replaced by any', () => {
    const all = ds(sup('a', 'b'), sup('b', 'c'), sup('c'), sup('d'));
    expect([...replacedVia(all, 'c')].sort()).toEqual(['a', 'b']);
    expect([...replacedVia(all, 'b')]).toEqual(['a']);
    expect(replacedVia(all, 'd').size).toBe(0);
  });

  test('a stored loop loses only the link that closes it, and stays as it is on the next load (#881)', () => {
    const links = (xs: Record<string, unknown>[]) => { const S = norm({ items, decisions: xs })!; expect(norm(structuredClone(S))!.decisions).toEqual(S.decisions!); return S.decisions!.map(d => [d.id, d.status, d.supersededBy]) };
    expect(links([sup('a', 'b'), sup('b', 'c'), sup('c', 'a')])).toEqual([['a', 'superseded', 'b'], ['b', 'superseded', 'c'], ['c', 'superseded', undefined]]);
    // x leads into the loop a>b>a and keeps its link; the chain d>e has no loop.
    expect(links([sup('x', 'b'), sup('a', 'b'), sup('b', 'a'), sup('d', 'e'), sup('e')]).map(l => l[2])).toEqual(['b', undefined, 'a', 'e', undefined]);
  });
});

describe('search finds decisions', () => {
  test('by a word in the reason, only while the log is on', () => {
    const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'grid', relHide: null, relPage: null };
    const S = norm({ items, decisions: [dec({ why: 'The vendor feed is cheaper' })] })!, C = recalc(S, VC).C, q = parseQuery('vendor');
    expect(planPool(S, C, true).filter(h => matches(h.f, q)).map(h => [h.kind, h.id])).toEqual([['dec', 'd1']]);
    expect(planPool(S, C).filter(h => matches(h.f, q))).toEqual([]);
    expect(planPool(S, C, true).filter(h => matches(h.f, parseQuery('type:decision status:decided'))).map(h => h.id)).toEqual(['d1']);
  });
});
