// Milestone and external lines on the timeline (#564, model/tlLinks.ts): where each runs, when it's a conflict, the stubs
// for ends that aren't drawn, and the link edits the timeline's pickers and drags make.
import { describe, expect, test } from 'bun:test';
import { dn, norm } from '../src/model/core';
import { recalc, rowsVisible } from '../src/model/compute';
import { tlGeometry } from '../src/model/timeline';
import { setHold, setNeeds, tlLinks, type TlLine } from '../src/model/tlLinks';
import type { Plan, ViewCtx } from '../src/model/types';

const V: ViewCtx = { sel: null, selRel: null, focus: null, flt: { hide: [], compact: true }, view: 'gantt', relHide: null, relPage: null };
const plan = (): Plan => norm({ title: 'P', cal: { asof: '2026-12-10' }, tl: { zoom: 'weeks', only: false },
  items: [
    { id: 'm', type: 'ms', name: 'M', due: '2027-01-20', deps: ['a', 'b', 'g'] },
    { id: 'x', type: 'ext', name: 'X', status: 'committed', due: '2027-01-10' },
    { id: 'o', type: 'obj', name: 'O' }, { id: 'f', type: 'feat', name: 'F', parent: 'o' },
    { id: 'a', type: 'task', name: 'A', parent: 'f', startBy: '2027-01-04', due: '2027-01-12' },
    { id: 'b', type: 'task', name: 'B', parent: 'f', startBy: '2027-01-15', due: '2027-01-25' },
    { id: 'c', type: 'task', name: 'C', parent: 'f', startBy: '2027-01-14', due: '2027-01-20', deps: [{ id: 'x', type: 'FS' }] },
    { id: 'd', type: 'task', name: 'D', parent: 'f', startBy: '2027-01-05', due: '2027-01-15', deps: [{ id: 'x', type: 'FS' }] },
    { id: 'e', type: 'task', name: 'E', parent: 'f', startBy: '2026-12-28', due: '2027-01-06', deps: [{ id: 'x', type: 'FF' }] },
    { id: 'k', type: 'task', name: 'K', parent: 'f', startBy: '2027-01-02', due: '2027-01-30', deps: [{ id: 'x', type: 'FF' }] },
    { id: 'g', type: 'task', name: 'G', parent: 'f' },
    { id: 'f2', type: 'feat', name: 'F2', parent: 'o' },
    { id: 'h', type: 'task', name: 'H', parent: 'f2', startBy: '2027-01-12', due: '2027-01-14', deps: [{ id: 'x', type: 'FS' }] },
  ] })!;

describe('the lines (#564)', () => {
  const S = plan(), C = recalc(S, V).C, L = tlGeometry(S, C, rowsVisible(S, C, { col: new Set(['f2']) }), 1400, 300, true, 42);
  const X = (d: number) => (d - L.lo) * L.ppd, RH = L.RH2, { lines, stubs } = tlLinks(C, L.list, X, L.ppd, RH);
  const at = (id: string) => L.ids.indexOf(id), yc = (id: string) => at(id) * RH + RH / 2, line = (k: string): TlLine => lines.find(l => l.key === k)!;
  const start = (id: string) => X(dn(C.map[id]!.startBy)!), end = (id: string) => X(dn(C.map[id]!.due)!) + L.ppd;
  const xm = (id: string) => X(dn(C.map[id]!.due)!) + L.ppd / 2 - 0.5;

  test('a milestone\'s input that ends before its date runs along its row to the upright', () => {
    expect(line('m>a').pts).toEqual([[end('a'), yc('a')], [xm('m'), yc('a')]]);
    expect(line('m>a').late).toBe(false);
  });
  test('one that ends after it steps out past its end and back along the gap above its row, in the late colour', () => {
    const l = line('m>b'), gy = at('b') * RH;
    expect(l.pts).toEqual([[end('b'), yc('b')], [end('b') + 8, yc('b')], [end('b') + 8, gy], [xm('m'), gy]]);
    expect(l.late).toBe(true);
    expect(l.tip).toStartWith('Conflict: 1.1.2 B is planned to finish Jan 25');
  });
  test('the inputs share one upright, ending in an arrowhead at the diamond\'s bottom point', () => {
    const t = line('m:down');
    expect(t.arrow).toBe(true);
    expect(t.pts).toEqual([[xm('m'), Math.max(yc('a'), at('b') * RH)], [xm('m'), at('m') * RH + 24]]);
    expect(t.tip).toBe('M1 M is achieved when 1.1.1, 1.1.2 and 1.1.7 are done · 0 of 3 done');
  });
  test('an external\'s task that starts after it is expected: straight into the bar\'s start', () => {
    const l = line('x>c');
    expect(l.pts).toEqual([[xm('x'), yc('c')], [start('c'), yc('c')]]);
    expect([l.at, l.late, l.arrow]).toEqual(['s', false, true]);
    expect(l.tip).toBe('1.1.3 C can\'t start until X1 X is delivered (expected Jan 10)');
  });
  test('one planned to start before it: back along the gap and into the start, a conflict', () => {
    const l = line('x>d'), gy = at('d') * RH;
    expect(l.pts).toEqual([[xm('x'), gy], [start('d') - 8, gy], [start('d') - 8, yc('d')], [start('d'), yc('d')]]);
    expect(l.late).toBe(true);
    expect(l.tip).toBe('Conflict: 1.1.4 D is planned to start Jan 5, but X1 X is expected Jan 10');
  });
  test('can\'t finish until delivered, bar ending before it: in from the right to the end, a conflict', () => {
    const l = line('x>e');
    expect(l.pts).toEqual([[xm('x'), yc('e')], [end('e'), yc('e')]]);
    expect([l.at, l.late]).toEqual(['f', true]);
  });
  test('bar ending after it: along the gap past the end and back into it from the right', () => {
    const l = line('x>k'), gy = at('k') * RH;
    expect(l.pts).toEqual([[xm('x'), gy], [end('k') + 8, gy], [end('k') + 8, yc('k')], [end('k'), yc('k')]]);
    expect([l.at, l.late]).toEqual(['f', false]);
  });
  test('an end with no dates, or hidden in a collapsed feature, is a stub beside the marker', () => {
    expect(stubs.find(s => s.id === 'm')!.ends).toEqual([{ id: 'g', txt: '1.1.7 (no dates)' }]);
    expect(stubs.find(s => s.id === 'x')!.ends).toEqual([{ id: 'h', txt: '1.2.1 (hidden)' }]);
    expect(lines.some(l => l.key === 'x>h' || l.key === 'm>g')).toBe(false);
  });
  test('conflicts are drawn last, over the muted lines', () => {
    const k = lines.findIndex(l => l.late);
    expect(lines.slice(k).every(l => l.late)).toBe(true);
  });
  test('a delivered external has no conflicts', () => {
    const S2 = plan(); S2.items.find(i => i.id === 'x')!.status = 'delivered';
    const C2 = recalc(S2, V).C, L2 = tlGeometry(S2, C2, rowsVisible(S2, C2), 1400, 300, true, 42);
    expect(tlLinks(C2, L2.list, d => (d - L2.lo) * L2.ppd, L2.ppd, L2.RH2).lines.filter(l => l.key.startsWith('x>') && l.late)).toEqual([]);
  });
});

describe('the picker\'s and drag\'s edits', () => {
  const deps = (S: Plan, id: string) => S.items.find(i => i.id === id)!.deps.map(l => `${l.id} ${l.type}`);
  test('ticking a task adds it to the milestone\'s Requires, unticking removes it, each once', () => {
    const S = plan();
    setNeeds(S, 'm', 'c', true); setNeeds(S, 'm', 'c', true);
    expect(deps(S, 'm')).toEqual(['a FS', 'b FS', 'g FS', 'c FS']);
    setNeeds(S, 'm', 'a', false);
    expect(deps(S, 'm')).toEqual(['b FS', 'g FS', 'c FS']);
  });
  test('an external holds a task up from its start (FS) or its end (FF), or not at all', () => {
    const S = plan();
    setHold(S, 'x', 'a', 's');
    expect(deps(S, 'a')).toEqual(['x FS']);
    setHold(S, 'x', 'a', 'f');
    expect(deps(S, 'a')).toEqual(['x FF']);
    setHold(S, 'x', 'a', null);
    expect(deps(S, 'a')).toEqual([]);
  });
  test('switching Start and Finish changes only the type: a blocked link stays blocked, with its lag and note', () => {
    const S = plan(), k = S.items.find(i => i.id === 'k')!;
    Object.assign(k.deps[0]!, { st: 'blocked', lag: 1, note: 'Waiting on the vendor' });
    setHold(S, 'x', 'k', 's');
    expect(k.deps).toEqual([{ id: 'x', type: 'FS', lag: 1, st: 'blocked', note: 'Waiting on the vendor' }]);
    setHold(S, 'x', 'k', 's');
    expect(k.deps[0]!.type).toBe('FS');
  });
});
