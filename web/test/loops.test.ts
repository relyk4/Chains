// The loop check over many links (#861) gives what a search per link gives, whatever order the links come in.
import { expect, test } from 'bun:test';
import { loopGuard, type Edge } from '../src/model/loops';

/** add() as a plain search: whether a already waits on b. */
function plain() {
  const next = new Map<string, string[]>();
  return (a: string, b: string) => {
    const seen = new Set([b]), stk = [b];
    while (stk.length) { const x = stk.pop()!; if (x === a) return false; for (const y of next.get(x) ?? []) if (!seen.has(y)) { seen.add(y); stk.push(y) } }
    next.set(a, [...next.get(a) ?? [], b]); return true;
  };
}

test('loopGuard() takes and refuses the same links as a search per link', () => {
  // A small fixed generator, so the graphs are the same on every run.
  let s = 7; const rnd = (n: number) => { s = (s * 48271) % 2147483647; return s % n };
  let no = 0;
  for (let g = 0; g < 300; g++) {
    const n = 3 + rnd(12), es: Edge[] = Array.from({ length: rnd(3 * n) }, () => [`n${rnd(n)}`, `n${rnd(n)}`]);
    const guard = loopGuard(es), want = plain(), got = es.map(([a, b]) => guard.add(a, b));
    expect(got).toEqual(es.map(([a, b]) => want(a, b)));
    no += got.filter(x => !x).length;
  }
  expect(no).toBeGreaterThan(100);
});
