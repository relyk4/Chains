// The starter plan (#836): a small plan whose tasks are lessons. It must load as it was made (a new plan is stored as
// norm() leaves it), teach with real examples (one task done, one late, one waiting on two), and say it is private only
// when it is.
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { lateCount, recalc, taskCounts } from '../src/model/compute';
import { starter } from '../src/model/starter';
import type { ViewCtx } from '../src/model/types';

const VC: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'map', relHide: null, relPage: null };

describe('starter plan (#836)', () => {
  test('norm() keeps every item, link and lesson, and the mark that shows its note', () => {
    const S = starter('Nia Newcomer'), n = norm(JSON.parse(JSON.stringify(S)))!;
    expect(n.items.map(i => [i.id, i.type, i.parent, i.name, i.notes, i.status, i.deps])).toEqual(S.items.map(i => [i.id, i.type, i.parent, i.name, i.notes, i.status, i.deps]));
    expect([n.title, n.starter, n.sample, n.releases.length]).toEqual(["Nia Newcomer's starter plan", true, false, 1]);
    // every link, parent and release names something in the plan
    const ids = new Set(S.items.map(i => i.id));
    expect(S.items.flatMap(i => [...i.deps.map(d => d.id), ...(i.parent ? [i.parent] : [])]).every(id => ids.has(id))).toBe(true);
    expect(S.items.filter(i => i.rel).every(i => i.rel === S.releases[0]!.id)).toBe(true);
  });

  test('it is small, every task is a lesson, and it shows done, late and waiting work', () => {
    const S = starter(null), C = recalc(S, VC).C, tasks = S.items.filter(i => i.type === 'task'), c = taskCounts(C);
    expect([S.items.length <= 12, tasks.length, tasks.every(t => t.notes.length > 40 && t.name.length <= 26)]).toEqual([true, 8, true]);
    expect([c.done, lateCount(C), tasks.filter(t => t.deps.length).map(t => t.deps.length)]).toEqual([1, 1, [2]]);
    // the task that waits on two sits a step after them
    const waits = tasks.find(t => t.deps.length)!;
    expect(waits.deps.every(d => C.step[d.id]! < C.step[waits.id]!)).toBe(true);
  });

  test('only a signed-in person\'s plan is named after them and says it is theirs alone', () => {
    const text = (who: string | null) => starter(who).items.map(i => i.notes).join('\n');
    expect(starter(null).title).toBe('Starter plan');
    expect([/Only you can see/.test(text('Mo Member')), /Only you can see/.test(text(null)), /More > Access/.test(text(null))]).toEqual([true, false, false]);
  });
});
