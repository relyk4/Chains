// A record that belongs to a team, or to none: its team's name, who sees it, and the team a new one is for.
import type { Database } from "bun:sqlite";
import { canSee, type Person } from "./access";
import { err, type Reply } from "./routes";

export const teamName = (con: Database, id: number | null) =>
  id === null ? null : (con.query("SELECT name FROM teams WHERE id=?").get(id) as { name: string } | null)?.name ?? null;

/** A team's record is for whoever can see the team; one with no team is for anyone signed in. */
export const sees = (me: Person, team: number | null) => team === null || canSee(me, { team_id: team });

/** sees() as an SQL condition on team_id, narrowed by ?team= (an id, or none), and its arguments. */
export function scopeSql(me: Person, team: string | undefined): [string, number[]] {
  const where = ["(team_id IS NULL" + (me.role === "admin" ? " OR 1)" : me.team_id === null ? ")" : " OR team_id=?)")], args = me.role !== "admin" && me.team_id !== null ? [me.team_id] : [];
  if (team === "none") where.push("team_id IS NULL");
  else if (team) { where.push("team_id=?"); args.push(Number(team)) }
  return [where.join(" AND "), args];
}

/** The team a request names (?team= or team_id), else the asker's own. */
export function teamArg(v: unknown, me: Person): number | null | Reply {
  if (v === undefined || v === "") return me.team_id;
  const t = Number(v);
  return Number.isInteger(t) ? t : err(400, "team must be a team id");
}

/** teamArg for a change, which needs a team that exists; `none` says why someone on no team can't. Whether they may
 * make the change is the caller's to check. */
export function teamForChange(con: Database, me: Person, v: unknown, none: string): number | Reply {
  const team = teamArg(v, me);
  if (team === null) return err(400, `You are not on a team, so ${none}`);
  if (typeof team !== "number") return team;
  return con.query("SELECT 1 FROM teams WHERE id=?").get(team) ? team : err(404, "Team not found");
}
