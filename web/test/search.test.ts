// The open plan's search (#242): ranking hits and which items a view can draw (model/search.ts).
import { describe, expect, test } from 'bun:test';
import { parseQuery, type Fields } from '../../shared/search';
import { norm } from '../src/model/core';
import { initials, recalc } from '../src/model/compute';
import { DEFAULT_VIEW } from '../src/model/gridCols';
import { drawable, freshPicks, planPool, rankHits, type Recent } from '../src/model/search';
import type { ViewCtx } from '../src/model/types';

const f = (name: string, code: string, type = 'task'): Fields => ({ type, status: [], owner: '', release: '', plan: '', hay: `${name}\n${code}`.toLowerCase(), notes: '' });
interface Hit { name: string; code: string; f: Fields }
const hit = (name: string, code: string, type?: string): Hit => ({ name, code, f: f(name, code, type) });
const names = (q: string, all: Hit[]) => rankHits(all, parseQuery(q)).map(h => h.name);

test('recent picks: current names, and nothing of a plan that is archived or gone (#687)', () => {
  const pick = (kind: Recent['kind'], id: string, plan?: string): Recent => ({ kind, id, plan, name: 'old', sub: 'old plan' });
  const picks = [pick('plan', 'p1'), pick('plan', 'gone'), pick('item', 'a', 'p1'), pick('item', 'b', 'p1'), pick('item', 'c', 'p2'), pick('item', 'd', 'gone'), pick('person', '7')];
  expect(freshPicks(picks, [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }], 'p1', p => (p.id === 'a' ? 'Now' : null)).map(p => [p.id, p.name, p.sub]))
    .toEqual([['p1', 'One', 'old plan'], ['a', 'Now', 'old plan'], ['c', 'old', 'Two'], ['7', 'old', 'old plan']]);
});

test('initials are letters or digits, whole ones (#687)', () => {
  expect(['Mo Member', '🚀 Rocket', '"Quote" & O\'Brien', '𝒜da', 'mo@demo.example', '🚀', ''].map(initials)).toEqual(['MM', 'R', 'QO', '𝒜', 'MD', '', '']);
});

describe('rankHits', () => {
  test('an exact ID first, then names starting with the first word, then names holding every word, then the rest', () => {
    const all = [hit('Login retries', '1.3'), hit('Fix login page', '1.2'), hit('Page for login', '2.1'), hit('Docs', 'login')];
    expect(names('login', all)).toEqual(['Docs', 'Login retries', 'Fix login page', 'Page for login']);
    expect(names('page login', all)).toEqual(['Page for login', 'Fix login page']);
  });
  test('equal ranks keep their outline order', () => {
    expect(names('task', [hit('Task B', '2'), hit('Task A', '1'), hit('Task C', '3')])).toEqual(['Task B', 'Task A', 'Task C']);
  });
  test('filters drop hits; filters alone keep the outline order', () => {
    const all = [hit('Ship it', '1', 'ms'), hit('Ship docs', '2'), hit('Plan', '3', 'ms')];
    expect(names('type:milestone', all)).toEqual(['Ship it', 'Plan']);
    expect(names('ship type:task', all)).toEqual(['Ship docs']);
  });
});

describe('planPool and drawable', () => {
  const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'grid', relHide: null, relPage: null };
  const S = norm({
    title: 'P', tl: { only: true }, items: [
      { id: 'o', type: 'obj', name: 'Objective' },
      { id: 'f', type: 'feat', name: 'Feature', parent: 'o' },
      { id: 'a', type: 'task', name: 'Dated', parent: 'f', owner: 'amy', due: '2026-12-20' },
      { id: 'b', type: 'task', name: 'Undated', parent: 'f', owner: 'bo' },
    ],
  })!;
  const C = recalc(S, VC).C;
  test('the pool lists items in outline order and a feature shows its tasks done', () => {
    const pool = planPool(S, C);
    expect(pool.map(h => h.id)).toEqual(['o', 'f', 'a', 'b']);
    expect(pool[1]!.st).toBe('0/2 done');
  });
  test('the Grid draws what its view\'s filters keep', () => {
    expect([...drawable(S, C, 'grid', false, { ...DEFAULT_VIEW, id: 'v', group: 'none', filt: { owner: ['amy'] } })]).toEqual(['a']);
  });
  test('the Gantt with Dated items only leaves out undated tasks; the map draws them', () => {
    const g = drawable(S, C, 'gantt', false, DEFAULT_VIEW), m = drawable(S, C, 'map', false, DEFAULT_VIEW);
    expect([g.has('a'), g.has('b'), m.has('b')]).toEqual([true, false, true]);
  });
});
