// Field-level edit restrictions (#421, decision 162): a plan's managers can lock groups of item fields so that people
// with edit access (not manage) can't change them. Pure, on plan JSON as stored, so the server (which enforces it on
// every save) and the page (which refuses the edit before it lands) agree.
import { LINK_DEF, statusDef } from "./plan";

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
const blank = (i: Obj): Obj => ({ status: i.type === "ext" || i.type === "task" || i.type === "ms" ? statusDef(i.type) : i.status, type: i.type });

/** A stored link as the page reads it (#769): a field left out is its default, as norm() fills it in; the old short
 * form (only the id) is a link with every default; `st` is blocked or it is auto; and the five fields come in one
 * order, whatever order they were written in. Anything else on the link (its nudge) is compared as stored. */
function linkOf(l: unknown): unknown {
  const o = typeof l === "string" ? { id: l } : l;
  if (!isObj(o)) return l;
  const { id, type, lag, st, note, ...rest } = o;
  return { id: String(id), type: type || LINK_DEF.type, lag: lag || LINK_DEF.lag, st: st === "blocked" ? st : LINK_DEF.st, note: note ?? LINK_DEF.note, ...rest };
}
/** A locked field as the page reads it. Where norm() fills in a default for a field the stored item leaves out (its
 * status, each link's type, lag, st and note), the default counts as there (#769): filling it in is not a change, and
 * going from it to another value, or from another value to leaving it out, is one. Every other locked field is blank
 * when left out, which same() covers. */
const read = (i: Obj, f: string): unknown => f === "status" ? (unset(i.status) ? statusDef(i.type) : i.status) : f === "deps" && Array.isArray(i.deps) ? i.deps.map(linkOf) : i[f];

/** The groups in the order a change is named by: adding, removing or moving an item first, since it takes the item's
 * links, dates and the rest along (#630). */
const BY = [...LOCKS].sort((a, b) => +(b[0] === "structure") - +(a[0] === "structure"));

/** The locked groups the change from `old` to `nw` touches, by name, in BY order. A new item is compared with a blank
 * one, so removing an item and adding it back can't carry a locked value in. */
export function lockedChanges(old: unknown, nw: unknown, locks: readonly string[]): string[] {
  if (!locks.length) return [];
  const al = list(old), bl = list(nw), a = new Map(al.map(i => [String(i.id), i])), b = new Map(bl.map(i => [String(i.id), i]));
  return BY.filter(([key, , fields]) => locks.includes(key)
    // Structure: the same items, in the same order.
    && (key === "structure" && (al.length !== bl.length || al.some((x, n) => String(x.id) !== String(bl[n]!.id)))
      || [...b].some(([id, x]) => { const y = a.get(id) ?? blank(x); return fields.some(f => !same(read(x, f), read(y, f))) }))).map(l => l[1]);
}
/** The first of them, or null when it touches none. */
export const lockedChange = (old: unknown, nw: unknown, locks: readonly string[]): string | null => lockedChanges(old, nw, locks)[0] ?? null;

const ONE = ["Status", "Owner", "Release"], STRUCTURE = LOCKS.find(l => l[0] === "structure")![1];
/** "Planned dates are locked on this plan", for the groups' names. */
export const lockedIs = (...names: string[]) =>
  `${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]} ${names.length === 1 && ONE.includes(names[0]!) ? "is" : "are"} locked on this plan`;
/** The message a refused change gets, naming the locked groups it touched. */
export const lockedSay = (...names: string[]) =>
  `${lockedIs(...names)}: only its managers can ${names.includes(STRUCTURE) ? "do that" : names.length === 1 && ONE.includes(names[0]!) ? "change it" : "change them"}`;
