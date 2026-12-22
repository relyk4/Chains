// Field-level edit restrictions (#421, decision 162): a plan's managers can lock groups of item fields so that people
// with edit access (not manage) can't change them. Pure, on plan JSON as stored, so the server (which enforces it on
// every save) and the page (which refuses the edit before it lands) agree.

/** Each lockable group: its key, its name, and the item fields it covers. "structure" covers adding, removing and
 * moving items. */
export const LOCKS = [
  ["dates", "Planned dates", ["startBy", "due", "earliest", "gate", "target", "repeat", "repeatDay", "repeatStartDay"]],
  ["status", "Status", ["status"]],
  ["owner", "Owner", ["owner", "ownerId", "team"]],
  ["release", "Release", ["rel"]],
  ["estimate", "Estimates", ["sp", "est", "left"]],
  ["sprint", "PI and sprint", ["pi", "sprint"]],
  ["links", "Dependencies", ["deps"]],
  ["structure", "Adding, removing and moving items", ["parent", "type", "after"]],
] as const;
export type LockKey = (typeof LOCKS)[number][0];
export const LOCK_KEYS: readonly string[] = LOCKS.map(l => l[0]);

/** Stored locks made whole: known keys, once each, in LOCKS order. */
export const normLocks = (v: unknown): LockKey[] => Array.isArray(v) ? LOCKS.map(l => l[0]).filter(k => v.includes(k)) : [];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
/** Nothing set: missing, blank, or an empty list (a new item's `deps: []`, #628). */
const unset = (v: unknown) => !v || (Array.isArray(v) && !v.length);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || (unset(a) && unset(b));

const list = (p: unknown) => (isObj(p) && Array.isArray(p.items) ? p.items : []).filter(isObj);
/** Whether a plan names one item id twice: a lock compares items by id, so such a save can't be checked. */
export const dupIds = (p: unknown) => { const ids = list(p).map(i => String(i.id)); return new Set(ids).size !== ids.length };
/** What a new item counts as having: nothing, and the status it starts in. */
const blank = (i: Obj): Obj => ({ status: i.type === "ext" ? "pending" : i.type === "task" || i.type === "ms" ? "todo" : i.status, type: i.type });

/** The first locked group the change from `old` to `nw` touches (its name), or null when it touches none. A new item is
 * compared with a blank one, so removing an item and adding it back can't carry a locked value in. */
export function lockedChange(old: unknown, nw: unknown, locks: readonly string[]): string | null {
  if (!locks.length) return null;
  const al = list(old), bl = list(nw), a = new Map(al.map(i => [String(i.id), i])), b = new Map(bl.map(i => [String(i.id), i]));
  for (const [key, name, fields] of LOCKS) {
    if (!locks.includes(key)) continue;
    // Structure: the same items, in the same order.
    if (key === "structure" && (al.length !== bl.length || al.some((x, n) => String(x.id) !== String(bl[n]!.id)))) return name;
    for (const [id, x] of b) { const y = a.get(id) ?? blank(x); if (fields.some(f => !same(x[f], y[f]))) return name }
  }
  return null;
}

/** The message a refused change gets. */
export const lockedSay = (name: string) => `${name} is locked on this plan: only its managers can change it`;
