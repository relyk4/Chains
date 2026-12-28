// Which of many links can be added without making a loop (#659), in one pass over them (#861). Import checks every link of
// a file; a search per link (compute.ts wouldLoop, right for one link) takes time with the square of a long chain.

/** Edge [a, b]: b waits on a. */
export type Edge = readonly [string, string];

/**
 * Adds edges one at a time: add(a, b) is false, and adds nothing, when a already waits on b, directly or through the
 * edges added before. `hint` is every edge that may come. It gives the nodes a starting order, each after what it waits
 * on; an edge that agrees with the order needs no search, and one that doesn't looks only at the nodes between its two
 * ends and puts those right (Pearce and Kelly's online topological order).
 */
export function loopGuard(hint: readonly Edge[]) {
  const all = new Map<string, string[]>(), ord = new Map<string, number>(), next = new Map<string, string[]>(), prev = new Map<string, string[]>();
  const put = (m: Map<string, string[]>, k: string, v: string) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]) };
  for (const [a, b] of hint) { put(all, a, b); if (!all.has(b)) all.set(b, []) }
  // Depth first, a node numbered once everything that waits on it is: numbers go down from the end. No recursion: a
  // chain can be as long as the file.
  let n = all.size; const seen = new Set<string>();
  for (const s of all.keys()) {
    if (seen.has(s)) continue; seen.add(s);
    const stk: [string, number][] = [[s, 0]];
    while (stk.length) {
      const top = stk.at(-1)!, to = all.get(top[0])![top[1]++];
      if (to === undefined) { ord.set(top[0], --n); stk.pop() } else if (!seen.has(to)) { seen.add(to); stk.push([to, 0]) }
    }
  }
  /** The nodes reached from s over m whose place is between lo and hi, in order; null as soon as `stop` is one. */
  const reach = (m: Map<string, string[]>, s: string, lo: number, hi: number, stop = '') => {
    const got = new Set([s]), stk = [s];
    while (stk.length) for (const x of m.get(stk.pop()!) ?? []) { const o = ord.get(x)!; if (x === stop) return null; if (!got.has(x) && o >= lo && o <= hi) { got.add(x); stk.push(x) } }
    return [...got].sort((a, b) => ord.get(a)! - ord.get(b)!);
  };
  return {
    add(a: string, b: string): boolean {
      if (a === b) return false;
      const oa = ord.get(a)!, ob = ord.get(b)!;
      if (oa > ob) {
        const after = reach(next, b, ob, oa, a); if (!after) return false;
        const both = [...reach(prev, a, ob, oa)!, ...after], places = both.map(x => ord.get(x)!).sort((x, y) => x - y);
        both.forEach((x, i) => ord.set(x, places[i]!));
      }
      put(next, a, b); put(prev, b, a); return true;
    },
  };
}
