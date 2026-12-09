// Field-level edit restrictions (#421, decision 162): a plan's managers can lock groups of item fields so that people
// with edit access (not manage) can't change them. Pure, on plan JSON as stored, so the server (which enforces it on
// every save) and the page (which refuses the edit before it lands) agree.

/** Each lockable group: its key, its name, and the item fields it covers. "structure" covers adding, removing and
 * moving items. */
export const LOCKS = [
  ["dates", "Planned dates", ["startBy", "due", "earliest", "gate"]],
  ["status", "Status", ["status"]],
  ["owner", "Owner", ["owner", "ownerId", "team"]],
  ["release", "Release", ["rel"]],
  ["estimate", "Story points", ["sp"]],
  ["sprint", "PI and sprint", ["pi", "sprint"]],
  ["links", "Dependencies", ["deps"]],
  ["structure", "Adding, removing and moving items", ["parent"]],
] as const;
export type LockKey = (typeof LOCKS)[number][0];
export const LOCK_KEYS: readonly string[] = LOCKS.map(l => l[0]);

/** Stored locks made whole: known keys, once each, in LOCKS order. */
export const normLocks = (v: unknown): LockKey[] => Array.isArray(v) ? LOCKS.map(l => l[0]).filter(k => v.includes(k)) : [];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || (!a && !b);

/** The first locked group the change from `old` to `nw` touches (its name), or null when it touches none. */
export function lockedChange(old: unknown, nw: unknown, locks: readonly string[]): string | null {
  if (!locks.length) return null;
  const items = (p: unknown) => new Map((isObj(p) && Array.isArray(p.items) ? p.items : []).filter(isObj).map(i => [String(i.id), i]));
  const a = items(old), b = items(nw);
  for (const [key, name, fields] of LOCKS) {
    if (!locks.includes(key)) continue;
    if (key === "structure" && (a.size !== b.size || [...a.keys()].some(id => !b.has(id)))) return name;
    for (const [id, x] of b) { const y = a.get(id); if (y && fields.some(f => !same(x[f], y[f]))) return name }
  }
  return null;
}

/** The message a refused change gets. */
export const lockedSay = (name: string) => `${name} is locked on this plan: only its managers can change it`;
