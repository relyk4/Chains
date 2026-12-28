// Where an arrow key sends a carried item (#610): the next place in its list, or the next container that way. Worked out
// from the lists and where the containers are on screen, never from what the lifted copy overlaps: by overlap an empty
// container lost to the cards around it, and a wide or tall item skipped places (#684). Pure, so it is tested without a page.
type Id = string;
export type Groups = Readonly<Record<Id, readonly Id[]>>;
/** A place: the container and the index in it. */
export interface Place { group: Id; at: number }
export type Axis = 'x' | 'y' | 'grid';
export interface Box { left: number; top: number; right: number; bottom: number }

const DIR: Record<string, readonly [x: number, y: number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
export const isArrow = (code: string) => Object.hasOwn(DIR, code);

/** Places to move in one list: 1 later, -1 earlier, 0 for a key that isn't along it. A wrapping grid takes all four. */
export function listStep(code: string, axis: Axis): number {
  const [x, y] = DIR[code] ?? [0, 0];
  return axis === 'x' ? x : axis === 'y' ? y : x + y;
}

/** The nearest container that way: past this one's edge and level with it, the best aligned when two are as near. */
function beside(boxes: ReadonlyMap<Id, Box>, from: Id, [dx, dy]: readonly [number, number]): Id | null {
  const a = boxes.get(from);
  if (!a) return null;
  let best: { id: Id; far: number; shared: number } | null = null;
  for (const [id, b] of boxes) {
    if (id === from) continue;
    const far = dx > 0 ? b.left - a.right : dx < 0 ? a.left - b.right : dy > 0 ? b.top - a.bottom : a.top - b.bottom;
    const shared = dx ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : Math.min(a.right, b.right) - Math.max(a.left, b.left);
    // Edges that touch may come out a fraction of a pixel over each other.
    if (far < -1 || shared <= 1) continue;
    if (!best || far < best.far - 1 || (far < best.far + 1 && shared > best.shared)) best = { id, far, shared };
  }
  return best?.id ?? null;
}

/** The place an arrow moves the item at `p` to (`groups` holds it there), or null with none that way. Up and down go
 * through the container, then into the next; left and right go to the container beside it, as far down as fits. Without
 * `ordered`, every arrow goes to another container, at its end: there are no places in one to choose from. */
export function nextPlace(groups: Groups, p: Place, code: string, boxes: ReadonlyMap<Id, Box>, ordered = true): Place | null {
  const d = DIR[code];
  if (!d) return null;
  const to = p.at + d[1];
  if (ordered && d[1] && to >= 0 && to < (groups[p.group]?.length ?? 0)) return { group: p.group, at: to };
  const group = beside(boxes, p.group, d), n = group === null ? 0 : groups[group]?.length ?? 0;
  return group === null ? null : { group, at: !ordered ? n : d[0] ? Math.min(p.at, n) : d[1] > 0 ? 0 : n };
}

/** The groups with item `id` moved to `p`. */
export function placed(groups: Groups, id: Id, p: Place): Groups {
  const out: Record<Id, readonly Id[]> = {};
  for (const [k, l] of Object.entries(groups)) out[k] = l.includes(id) ? l.filter(x => x !== id) : l;
  const l = out[p.group] ?? [];
  out[p.group] = [...l.slice(0, p.at), id, ...l.slice(p.at)];
  return out;
}
