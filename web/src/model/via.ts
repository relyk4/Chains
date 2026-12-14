// Chains through hidden work (#552): with the filter hiding some items, the shown items that still wait on each other
// through hidden ones, so the map can keep their order visible with one "via" connector per pair.

/** a waits on nothing shown between it and b; via: the hidden items between them, in the order a reaches them. */
export interface Via { a: string; b: string; via: string[] }

/** For each shown item in `from`, the shown items it reaches through hidden items only (succ: each item's direct
 * successors), with the hidden items on those paths. A pair linked directly as well gets none: its own line shows the
 * order. */
export function viaPairs(succ: Readonly<Record<string, readonly string[]>>, from: Iterable<string>, shown: (id: string) => boolean): Via[] {
  const out: Via[] = [];
  for (const a of from) {
    if (!shown(a)) continue;
    const direct = new Set(succ[a]), at = new Map<string, number>(), pre = new Map<string, string[]>(), ends = new Set<string>(), q: string[] = [];
    // by: the hidden item x was reached through; none for a's own successors.
    const reach = (x: string, by?: string) => {
      if (by !== undefined) { let p = pre.get(x); if (!p) pre.set(x, p = []); p.push(by) }
      if (shown(x)) { if (by !== undefined) ends.add(x) } else if (!at.has(x)) { at.set(x, at.size); q.push(x) }
    };
    for (const x of direct) if (!shown(x)) reach(x);
    // Forward through hidden items only; pre records which hidden items reached each.
    for (let i = 0; i < q.length; i++) for (const x of succ[q[i]!] ?? []) if (x !== a && !direct.has(x) || !shown(x)) reach(x, q[i]);
    for (const b of ends) {
      // The hidden items between: back from b through those that reached it.
      const mid = new Set<string>(), st = [...pre.get(b)!];
      while (st.length) { const h = st.pop()!; if (!mid.has(h)) { mid.add(h); st.push(...pre.get(h) ?? []) } }
      out.push({ a, b, via: [...mid].sort((x, y) => at.get(x)! - at.get(y)!) });
    }
  }
  return out;
}
