// Per-plan access (#375, decision 120). A plan is open (plans.access NULL: every signed-in person can view, edit,
// rename and delete it, as before) or restricted (plans.access holds its grant list). Restricted, a person's level is
// the highest of: manage for admins and the plan's creator, and each grant naming them or their team. Without a
// sign-in there is nobody to grant anything to, so every request gets manage. Every route that reads or writes a plan
// asks planLevel(); a plan someone can't view answers 404 "Plan not found", as if it didn't exist.
import type { Database } from "bun:sqlite";
import { can, type Person } from "./access";
import { isDict, loads, type Dict } from "./compat";
import { signinOn } from "./config";
import { lockedChange, lockedSay, normLocks, dupIds } from "../shared/locks";
import { err, type Reply } from "./routes";
import { listedFilter } from "./groups";

export type Level = "none" | "view" | "edit" | "manage";
export const LEVELS: readonly Level[] = ["none", "view", "edit", "manage"];
const GRANT_LEVELS = ["view", "edit", "manage"] as const;
const MAX_GRANTS = 200;

export interface Grant { person?: number; team?: number; level: Exclude<Level, "none"> }
/** The columns planLevel() reads; a full PlanRow has them. */
export interface AccessRow { access: string | null; creator_id: number | null; team_id: number | null }
/** A plan row with its field locks (#421). */
export type LockRow = AccessRow & { locks: string | null };

export const VIEW_ONLY = "You can only view this plan; ask one of its managers for edit access";
export const NOT_FOUND = "Plan not found";

export function grantsOf(r: Pick<AccessRow, "access">): Grant[] | null {
  if (r.access === null) return null;
  const v = loads(r.access);
  return Array.isArray(v) ? v.filter((g: unknown): g is Grant => isDict(g)) : [];
}

const rank = (l: Level) => LEVELS.indexOf(l);
const max = (a: Level, b: Level) => (rank(a) >= rank(b) ? a : b);

/** What `me` may do with the plan. */
export function planLevel(me: Person | null, r: AccessRow): Level {
  if (!signinOn()) return "manage";
  // Signed in but no person row (removed mid-request): nobody to grant anything to.
  if (!me) return "none";
  if (me.role === "admin") return "manage";
  const grants = grantsOf(r);
  if (grants === null) return "manage";
  if (r.creator_id === me.id) return "manage";
  let l: Level = "none";
  for (const g of grants) {
    if (g.person === me.id || (g.team !== undefined && me.team_id !== null && g.team === me.team_id)) l = max(l, g.level);
  }
  return l;
}

/** Who may change a plan's access: its managers once restricted; while open, an admin, its creator or the PM of its
 * team (anyone else could lock the rest out of a plan they all share). */
export function canChangeAccess(me: Person | null, r: AccessRow): boolean {
  if (!signinOn() || !me) return false;
  if (r.access !== null) return planLevel(me, r) === "manage";
  return me.role === "admin" || r.creator_id === me.id || (r.team_id !== null && can(me, "team", { team_id: r.team_id }));
}

/** Who may hand the plan to another owner (#419): an admin or its current owner; with no owner recorded (a plan from
 * before #375), anyone who may change its access. */
export function canTransfer(me: Person | null, r: AccessRow): boolean {
  return signinOn() && !!me && (me.role === "admin" || r.creator_id === me.id || (r.creator_id === null && canChangeAccess(me, r)));
}

/** PUT /api/plans/<id>/owner {person}: the new owner's id and their name and the old one's, for the change log, or an
 * error reply. The owner always manages the plan; the old owner keeps only what a grant or their role gives them. */
export function ownerArg(con: Database, me: Person | null, r: AccessRow, b: Dict): Reply | { id: number; name: string; old: string } {
  if (!signinOn() || !me) return err(400, "Plan owners need a sign-in proxy (--trust-user-header)");
  if (!canTransfer(me, r)) return err(403, "Only an admin or the plan's owner can transfer it");
  const id = b.person;
  if (typeof id !== "number" || !Number.isInteger(id)) return err(400, "person must be an id");
  // The same people the grant picker offers: an existing person the admin's list settings don't hide.
  const p = con.query("SELECT * FROM people WHERE id=?").get(id) as Person | null;
  const name = p && listedFilter(con, me)(p) ? nameOf(con, "people", id) : null;
  if (name === null) return err(404, "Person not found");
  return { id, name, old: r.creator_id === null ? "" : nameOf(con, "people", r.creator_id) ?? "" };
}

/** At least `need`, else the reply to send: 404 for a plan they can't see, 403 for one they see but can't change. */
export function needLevel(me: Person | null, r: AccessRow, need: Exclude<Level, "none">): Reply | null {
  const l = planLevel(me, r);
  if (l === "none") return err(404, NOT_FOUND);
  if (rank(l) >= rank(need)) return null;
  return err(403, need === "manage" ? "Only the plan's managers can do that" : VIEW_ONLY);
}

/** Field locks (#421): the 403 for a save from `old` to `nw` that changes a locked field group, unless `me` manages the
 * plan; null when it may. Every route that saves plan data for an editor asks it. */
export function needFields(me: Person | null, r: LockRow, old: unknown, nw: unknown): Reply | null {
  if (planLevel(me, r) === "manage") return null;
  const locks = normLocks(loads(r.locks ?? "[]"));
  if (locks.length && dupIds(nw)) return err(400, "Each item needs its own id");
  const n = lockedChange(old, nw, locks);
  return n ? err(403, lockedSay(n)) : null;
}

/** needLevel() for a plan named by id (cross-plan features); a missing plan is 404 too. */
export function needPlan(con: Database, me: Person | null, pid: string, need: Exclude<Level, "none">): Reply | null {
  // A scenario (#409) is only reached through its own plan's paths: to every other lookup it isn't there.
  const r = con.query("SELECT access, creator_id, team_id FROM plans WHERE id=? AND scenario_of IS NULL").get(pid) as AccessRow | null;
  return r ? needLevel(me, r, need) : err(404, NOT_FOUND);
}

const nameOf = (con: Database, table: "people" | "teams", id: number): string | null => {
  const r = con.query(table === "people" ? "SELECT COALESCE(NULLIF(name,''), NULLIF(proxy_name,''), login) n FROM people WHERE id=?"
    : "SELECT name n FROM teams WHERE id=?").get(id) as { n: string } | null;
  return r?.n ?? null;
};

/** POST /api/plans {copy_from} (#624): a copy of a restricted plan is restricted the same way, so its contents stay
 * among the people listed. Whoever copies it owns the copy; the original's owner keeps managing it through a grant,
 * as whoever restricts a plan they didn't create does. The copier's own grant goes: they manage what they own. An open
 * plan's copy is open. */
export function copiedAccess(src: AccessRow, copier: number | null): string | null {
  const grants = grantsOf(src);
  if (grants === null) return null;
  const owner = src.creator_id, out: Grant[] = grants.filter(g => g.person === undefined || (g.person !== copier && g.person !== owner));
  if (owner !== null && owner !== copier) out.push({ person: owner, level: "manage" });
  return JSON.stringify(out);
}

/** GET /api/plans/<id>/access. */
export function accessJson(con: Database, me: Person | null, r: AccessRow): Dict {
  const grants = grantsOf(r) ?? [];
  return {
    restricted: r.access !== null,
    creator: r.creator_id === null ? null : { id: r.creator_id, name: nameOf(con, "people", r.creator_id) },
    grants: grants.map(g => (g.person !== undefined ? { person: g.person, name: nameOf(con, "people", g.person), level: g.level }
      : { team: g.team, name: nameOf(con, "teams", g.team!), level: g.level })),
    my_access: planLevel(me, r),
    can_change: canChangeAccess(me, r),
    can_transfer: canTransfer(me, r),
  };
}

const CAN: Record<Grant["level"], string> = { view: "can view", edit: "can edit", manage: "can manage" };
/** Who can open the plan, in the Access dialog's words, for the audit log and the plan's History (#693): "Everyone", or
 * "Only those listed: Mo Member (can view), Data platform (can edit)", the first 10 by name. */
function accessSay(con: Database, r: AccessRow): string {
  if (r.access === null) return "Everyone";
  const gs = grantsOf(r) ?? [], more = gs.length - 10;
  const who = gs.slice(0, 10).map(g => `${nameOf(con, g.person !== undefined ? "people" : "teams", (g.person ?? g.team)!) ?? "(removed)"} (${CAN[g.level]})`);
  return `Only those listed: ${who.join(", ") || "nobody"}${more > 0 ? ` and ${more} more` : ""}`;
}

/** PUT /api/plans/<id>/access {restricted, grants}. Returns an error reply, or the new stored value and what it was and
 * is now, for the change log. */
export function accessArg(con: Database, me: Person | null, r: AccessRow, b: Dict): Reply | { access: string | null; was: string; summary: string } {
  if (!signinOn() || !me) return err(400, "Plan access needs a sign-in proxy (--trust-user-header)");
  if (!canChangeAccess(me, r)) return err(403, "Only the plan's managers can change who has access");
  if (typeof b.restricted !== "boolean") return err(400, "restricted must be true or false");
  if (!b.restricted) return { access: null, was: accessSay(con, r), summary: accessSay(con, { ...r, access: null }) };
  const raw = b.grants ?? [];
  if (!Array.isArray(raw)) return err(400, "grants must be a list");
  if (raw.length > MAX_GRANTS) return err(400, `A plan holds up to ${MAX_GRANTS} grants`);
  const out: Grant[] = [], seen = new Set<string>();
  for (const g of raw) {
    if (!isDict(g) || !(GRANT_LEVELS as readonly unknown[]).includes(g.level)) return err(400, "Each grant needs a level: view, edit or manage");
    const level = g.level as Grant["level"];
    const isP = g.person !== undefined, isT = g.team !== undefined;
    if (isP === isT) return err(400, "Each grant names one person or one team");
    const id = isP ? g.person : g.team;
    if (typeof id !== "number" || !Number.isInteger(id)) return err(400, "A grant's person or team must be an id");
    if (nameOf(con, isP ? "people" : "teams", id) === null) return err(404, isP ? "Person not found" : "Team not found");
    const key = (isP ? "p" : "t") + id;
    if (seen.has(key)) return err(400, "Each person or team can be granted once");
    seen.add(key);
    out.push(isP ? { person: id, level } : { team: id, level });
  }
  const next: AccessRow = { ...r, access: JSON.stringify(out) };
  // Whoever restricts a plan they didn't create keeps managing it (an older plan has no creator recorded).
  if (r.access === null && planLevel(me, next) !== "manage") {
    const mine = out.find(g => g.person === me.id);
    if (mine) mine.level = "manage";
    else out.push({ person: me.id, level: "manage" });
    next.access = JSON.stringify(out);
  }
  if (planLevel(me, next) !== "manage") return err(400, "You can't take away your own manage access");
  return { access: next.access, was: accessSay(con, r), summary: accessSay(con, next) };
}
