// Who may see and change what (#102, #135). Every endpoint that reads or changes shared team data asks can() or
// canSee(), so the rule lives in one place and the page's controls follow the same answers (the server sends them
// along with each record).
import { CFG } from "./config";
import { head, len, lower } from "./compat";

export type Role = "admin" | "pm" | "member";
export const ROLES: readonly Role[] = ["admin", "pm", "member"];

/** A signed-in person, as stored in people. last_seen: their last sign-in (#212), null before it was kept; groups: the
 * JSON list of groups their last sign-in sent, null without --groups-header. pw_hash: their built-in password's hash
 * (#395), null without one; pw_temp: 1 while it is a temporary one they must change. Neither ever leaves the server.
 * via_token: not stored; the name of the access token this request came in with (#708), so what it records says so. */
export interface Person { id: number; login: string; name: string; proxy_name: string; team_id: number | null; role: Role; ext_id: string | null; created: number; rev: number; floating_allowance: number | null; capacity_pct: number | null; cap_counted: number; last_seen: number | null; groups: string | null; pw_hash: string | null; pw_temp: number; signin_via?: "proxy" | "local" | null; via_token?: string }

/** The name a change is recorded under (#708): `name`, or with a token `Kyler Smith (via token "Claude")`, at most 80
 * characters with the token's part kept whole (its name cut to 30). */
export function byline(name: string, token: string | null | undefined): string {
  if (!token) return name;
  const tail = ` (via token "${head(token, 30)}")`;
  return head(name, 80 - len(tail)) + tail;
}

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

/** What one person can be let do on a team beyond their role (#748). sprints: add, change, delete, start, close, reopen
 * and complete its sprints; not its capacity, PIs, cadence or settings. */
export const PRIVS = ["sprints"] as const;
export type Priv = (typeof PRIVS)[number];
export interface Grant { team_id: number; priv: Priv }

/** May `me` do `priv` on `team`: as its PM or an admin, or by one of `grants`, theirs (server/privs.ts)? */
export const canPriv = (me: Person, priv: Priv, team: number | null, grants: readonly Grant[]): boolean =>
  can(me, "team", { team_id: team }) || grants.some(g => g.priv === priv && g.team_id === team);

/** Moving a plan between teams (#102): an admin, or a PM of both the team it leaves and the team it joins (either may
 * be none). Members can't. */
export function canSetPlanTeam(me: Person, from: number | null, to: number | null): boolean {
  if (me.role === "member") return false;
  return (from === null || can(me, "team", { team_id: from })) && (to === null || can(me, "team", { team_id: to }));
}

/** --admins: these sign-in ids are admins whatever their stored role. */
export const isListedAdmin = (login: string) => CFG.admins.has(lower(login));
