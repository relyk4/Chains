import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { putIn, replacements, restoreDecision, trail, type Replaced } from '../src/model/trail';

const orders = <T>(xs: readonly T[]): T[][] => xs.length < 2 ? [[...xs]] : xs.flatMap((x, i) => orders(xs.filter((_, j) => j !== i)).map(r => [x, ...r]));
const start = () => norm({ items: [{ id: 'o1', type: 'obj', name: 'O' }], decisions: ['a', 'b', 'c', 'd'].map((id, i, all) => ({ id, title: id, status: i < 3 ? 'superseded' : 'decided', ...(i < 3 ? { supersededBy: all[i + 1] } : {}), items: [] })) })!;

describe('undoing deletions', () => {
  for (const ids of [['a', 'b'], ['b', 'c'], ['a', 'b', 'c'], ['b', 'c', 'd']]) test(`${ids.join(', ')}: any order out and back gives the same log, links and all`, () => {
    for (const out of orders(ids)) for (const back of orders(ids)) {
      const S = start(), drop = trail<Replaced>(l => [l.from, l.by]), undo = new Map<string, () => void>();
      for (const id of out) {
        const all = S.decisions!, was = all.find(d => d.id === id)!, cut = drop('p', all.map(d => d.id), [id], replacements(all, id));
        S.decisions = all.filter(d => d.id !== id).map(d => { const x = { ...d }; if (x.supersededBy === id) delete x.supersededBy; return x });
        undo.set(id, () => restoreDecision(S, was, cut));
      }
      for (const id of back) undo.get(id)!();
      expect({ out, back, log: S.decisions }).toEqual({ out, back, log: start().decisions });
    }
  });
  test('a replacement picked since stays, and one that would make a loop is left out', () => {
    const S = start(), drop = trail<Replaced>(l => [l.from, l.by]), was = S.decisions![1]!, cut = drop('p', ['a', 'b', 'c', 'd'], ['b'], replacements(S.decisions!, 'b'));
    S.decisions = S.decisions!.filter(d => d.id !== 'b');
    S.decisions[0]!.supersededBy = 'd'; S.decisions[1]!.supersededBy = 'a';
    restoreDecision(S, was, cut);
    expect(S.decisions.map(d => [d.id, d.supersededBy])).toEqual([['a', 'd'], ['b', 'c'], ['c', 'a'], ['d', undefined]]);
  });
  test('a link cut on purpose once both are back does not return with a later Undo', () => {
    const drop = trail<Replaced>(l => [l.from, l.by]);
    drop('p', ['a', 'b'], ['b'], [{ from: 'a', by: 'b' }]);
    expect(drop('p', ['a', 'b'], ['a']).links).toEqual([]);
  });
  test('the last one goes back after its neighbour, before what was added since', () => {
    const xs = [{ id: 'a' }, { id: 'b' }, { id: 'new' }];
    putIn(xs, { id: 'c' }, ['a', 'b', 'c']);
    expect(xs.map(x => x.id)).toEqual(['a', 'b', 'c', 'new']);
  });
});
