// A uniform grid over points, so the map's tag placement looks only at what is near a place instead of at every
// tag and line end on the map (#319).

/** Points binned into cw × ch cells. near() lists a superset of the points within reach, in the order they were
 * added, so a sum over them adds up exactly like a scan over every point that skips the ones out of reach. */
export class PtGrid {
  readonly xs: number[] = [];
  readonly ys: number[] = [];
  private cells = new Map<number, number[]>();
  constructor(private cw: number, private ch: number) {}
  private key(i: number, j: number) { return i * 1048576 + j }
  /** Adds a point; returns its index. */
  add(x: number, y: number) {
    const n = this.xs.length; this.xs.push(x); this.ys.push(y);
    const k = this.key(Math.floor(x / this.cw), Math.floor(y / this.ch)), c = this.cells.get(k);
    if (c) c.push(n); else this.cells.set(k, [n]);
    return n;
  }
  /** Indices, ascending, of every point within rx across and ry up or down of x, y (and some a little further). */
  near(x: number, y: number, rx: number, ry: number): number[] {
    const i0 = Math.floor((x - rx) / this.cw), i1 = Math.floor((x + rx) / this.cw), j0 = Math.floor((y - ry) / this.ch), j1 = Math.floor((y + ry) / this.ch);
    const ls: number[][] = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const c = this.cells.get(this.key(i, j)); if (c) ls.push(c) }
    if (ls.length < 2) return ls[0] ?? [];
    // Each cell's list is ascending already: merge them, taking the smallest head each time.
    const at = ls.map(() => 0), out: number[] = [];
    for (;;) {
      let b = -1;
      for (let k = 0; k < ls.length; k++) if (at[k]! < ls[k]!.length && (b < 0 || ls[k]![at[k]!]! < ls[b]![at[b]!]!)) b = k;
      if (b < 0) return out;
      out.push(ls[b]![at[b]!++]!);
    }
  }
}
