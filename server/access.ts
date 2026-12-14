// Who may see and change what (#102, #135). Every endpoint that reads or changes shared team data asks can() or
// canSee(), so the rule lives in one place and the page's controls follow the same answers (the server sends them
// along with each record).
import { CFG } from "./config";
import { lower } from "./compat";

export type Role = "admin" | "pm" | "member";
export const ROLES: readonly Role[] = ["admin", "pm", "member"];

/** A signed-in person, as stored in people. last_seen: their last sign-in (#212), null before it was kept; groups: the
 * JSON list of groups their last sign-in sent, null without --groups-header. pw_hash: their built-in password's hash
 * (#395), null without one; pw_temp: 1 while it is a temporary one they must change. Neither ever leaves the server. */
export interface Person { id: number; login: string; name: string; proxy_name: string; team_id: number | null; role: Role; ext_id: string | null; created: number; rev: number; floating_allowance: number | null; capacity_pct: number | null; cap_counted: number; last_seen: number | null; groups: string | null; pw_hash: string | null; pw_temp: number; signin_via?: "proxy" | "local" | null }

/** What a change needs:
 * - "self": the person the record belongs to, their team's PM, or an admin;
 * - "team": the PM of the record's team, or an admin;
 * - "admin": an admin. */
export type Need = "self" | "team" | "admin";

/** The record being changed: the team it belongs to and, for a person's own records, whose it is. */
export interface Scope { team_id: number | null; person_id?: number | null }

/** Can `me` make a change needing `need` to a record in `rec`? A PM with no team manages nothing. */
export function can(me: Person, need: Need, rec: Scope): boolean {
  if (me.role === "admin") return true;
  if (need === "admin") return false;
  if (me.role === "pm" && me.team_id !== null && rec.team_id === me.team_id) return true;
  return need === "self" && rec.person_id != null && rec.person_id === me.id;
}

/** Can `me` see a record in `rec`? Admins see everything; others their own team's records and their own. */
export function canSee(me: Person, rec: Scope): boolean {
  if (me.role === "admin") return true;
  if (me.team_id !== null && rec.team_id === me.team_id) return true;
  return rec.person_id != null && rec.person_id === me.id;
}

/** Moving a plan between teams (#102): an admin, or a PM of both the team it leaves and the team it joins (either may
 * be none). Members can't. */
export function canSetPlanTeam(me: Person, from: number | null, to: number | null): boolean {
  if (me.role === "member") return false;
  return (from === null || can(me, "team", { team_id: from })) && (to === null || can(me, "team", { team_id: to }));
}

/** --admins: these sign-in ids are admins whatever their stored role. */
export const isListedAdmin = (login: string) => CFG.admins.has(lower(login));
