// Large files (#655): the import's work grows with the file, not with its square. The page side (only the rows on
// screen are drawn) is in tests/ui/smoke-more.mjs; the timings in a real browser are in the PR.
import { describe, expect, test } from 'bun:test';
import { blank } from '../src/model/core';
import { buildImport, impApply, impDry, impSize, impSummary, MAX_PLAN, parseCSV, SLOW_PLAN, type ImportSrc } from '../src/model/import';
import { impTree, setTicks } from '../src/model/importPick';
import { fromFile } from '../src/model/importTools';
import type { Plan } from '../src/model/types';
import { bigCsv } from './bigCsv';

const src = (n: number): ImportSrc => ({ ...fromFile(parseCSV(bigCsv(n))), place: { feat: { name: 'Ungrouped' }, obj: { name: 'X' } } });
/** The least processor time of three runs of what make() hands back, in ms. Processor time, not the clock: a run on a
 *  busy machine waits its turn for much longer than it works. */
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
const quickest = (make: () => () => unknown) => Math.min(...[0, 1, 2].map(() => { const f = make(), t = cpu(); f(); return cpu() - t; }));

describe('large files (#655)', () => {
  test('a file of 5,000 rows builds, imports and matches as a small one does', () => {
    const s = src(5000), b = buildImport(s), P: Plan = { ...blank(), items: [] };
    expect(impSummary(b, null)).toBe('Found 1 objective, 50 features, 4949 tasks, 4899 links and 4 releases.');
    impApply(P, buildImport(s));
    expect([P.items.length, P.items.reduce((n, i) => n + i.deps.length, 0), P.releases.length]).toEqual([5000, 4899, 4]);
    // The same file again matches every item by its key and changes nothing.
    const x = impDry(P, buildImport(s));
    expect([x.add.length, x.upd.length, x.ch.size, impSummary(buildImport(s), P)]).toEqual([0, 5000, 0, 'Nothing to add, nothing to update.']);
  });
  test('eight times the rows take about eight times as long, not sixty-four', () => {
    const run = (n: number) => {
      const s = src(n), P: Plan = { ...blank(), items: [] }; impApply(P, buildImport(s));
      const b = buildImport(s), nodes = impTree(b, s), rows = nodes.flatMap((x, i) => x.rows.length ? [i] : []);
      return {
        'import into a new plan': quickest(() => () => impApply({ ...blank(), items: [] }, buildImport(s))),
        'import into the plan that has it': quickest(() => () => impDry(P, b)),
        // Every row ticked anew each time: a second Select none would have nothing to do.
        'Select none': quickest(() => { const T = { on: new Set(s.rows.map((_, i) => i)), own: new Set<number>() }; return () => setTicks(nodes, T, rows, false, () => true) }),
      };
    };
    const small = run(5000), large = run(40000);
    // Eight times the rows: about 8 times as long when the work grows with the file, 64 when with its square. Under
    // QUICK ms the reading is too coarse to compare, and nothing that quick at 40,000 rows is a problem.
    const QUICK = 50, say = (k: keyof typeof small) => large[k] < QUICK || large[k] / small[k] < 24 ? 'grows with the file' : `${(large[k] / small[k]).toFixed(1)} times slower for 8 times the rows`;
    expect(Object.fromEntries((Object.keys(small) as (keyof typeof small)[]).map(k => [k, say(k)]))).toEqual({ 'import into a new plan': 'grows with the file', 'import into the plan that has it': 'grows with the file', 'Select none': 'grows with the file' });
  }, 180000);
  test('one chain of 40,000 tasks, each waiting on the one before or after, takes no longer than its rows (#861)', () => {
    const chain = (n: number, dep: (i: number) => number, last = '') => { const f = fromFile(parseCSV('Name,Key,Depends on\n' + Array.from({ length: n }, (_, i) => `T${i},K-${i},${i === 0 && last ? last : dep(i) >= 0 && dep(i) < n ? `K-${dep(i)}` : ''}`).join('\n'))); return { ...f, place: { feat: { name: 'Ungrouped' }, obj: { name: 'X' } } } };
    const n = 40000, t = performance.now();
    // Waiting on the row above, on the row below, and above with the first waiting on the last: one link too many.
    for (const [s, loops] of [[chain(n, i => i - 1), []], [chain(n, i => i + 1), []], [chain(n, i => i - 1, `K-${n - 1}`), 1]] as const) {
      const b = buildImport(s); expect([b.nl, b.loops.length]).toEqual([n - 1, loops === 1 ? 1 : 0]);
    }
    // Under 1 s here; one search per link took minutes.
    expect(performance.now() - t).toBeLessThan(20000);
  }, 60000);
  test('a Depends on cell of 60,000 letters is read at once, not letter by letter to its end (#861)', () => {
    const f = fromFile(parseCSV(`Name,Key,Depends on\nA,K-1,${'x'.repeat(60000)}\nB,K-2,"${'x'.repeat(60000)} K-1"\n`)), t = performance.now(), b = buildImport({ ...f, place: { feat: { name: 'U' }, obj: { name: 'X' } } });
    expect([b.nl, b.miss]).toEqual([1, 1]);
    // A few ms here; it took over 10 s.
    expect(performance.now() - t).toBeLessThan(2000);
  });
  test('a plan too large to open is stopped before Import, and a slow one is said first', () => {
    expect([impSize(SLOW_PLAN), impSize(SLOW_PLAN + 1)?.stop, impSize(MAX_PLAN)?.stop, impSize(MAX_PLAN + 1)?.stop]).toEqual([null, false, false, true]);
    expect(impSize(19999)!.say).toBe('This will make a plan of 19,999 items. A plan that large is slow to open and to work in. To bring in less, uncheck rows you do not need (Hide done, a type, or Find and then Unselect shown).');
    expect(impSize(49999)!.say).toBe('This would make a plan of 49,999 items, and a plan cannot open with more than 40,000. To import, uncheck rows you do not need (Hide done, a type, or Find and then Unselect shown) until fewer are selected.');
  });
});
