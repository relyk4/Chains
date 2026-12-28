// Privileges (#748, decision 238): what one person may do on one team beyond their role, given by an admin or the
// team's PM. Rows, not a column, so a later privilege is an entry in PRIVS and a check where it applies.
import type { Database } from "bun:sqlite";
import { can, canPriv, canSee, PRIVS, type Grant, type Person, type Priv } from "./access";
import { err, type Reply } from "./routes";

export const PRIVS_SCHEMA = `
CREATE TABLE IF NOT EXISTS person_privs(
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  priv TEXT NOT NULL, by INTEGER, at REAL NOT NULL, PRIMARY KEY(person_id, team_id, priv));
`;
/** How a privilege reads in the audit log. */
const LABEL: Record<Priv, string> = { sprints: "Manage sprints" };

export const grantsOf = (con: Database, person: number) => con.query("SELECT team_id, priv FROM person_privs WHERE person_id=? ORDER BY team_id, priv").all(person) as Grant[];
/** May `me` do `priv` on `team`: by their role, or because someone let them? */
export const mayPriv = (con: Database, me: Person, priv: Priv, team: number | null) => can(me, "team", { team_id: team }) || canPriv(me, priv, team, grantsOf(con, me.id));
/** Managing a team's sprints comes with seeing them, on another team too. */
export const seesSprints = (con: Database, me: Person, team: number | null) => canSee(me, { team_id: team }) || mayPriv(con, me, "sprints", team);

const same = (a: Grant, b: Grant) => a.team_id === b.team_id && a.priv === b.priv;
export const sameGrants = (a: readonly Grant[], b: readonly Grant[]) => a.length === b.length && a.every(x => b.some(y => same(x, y)));

/** Someone's privileges are now exactly `next`; ones they keep stay as they were given. */
export function setGrants(con: Database, person: number, next: readonly Grant[], by: number, at: number): void {
  for (const g of grantsOf(con, person)) if (!next.some(x => same(x, g))) con.query("DELETE FROM person_privs WHERE person_id=? AND team_id=? AND priv=?").run(person, g.team_id, g.priv);
  for (const g of next) con.query("INSERT INTO person_privs(person_id, team_id, priv, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING").run(person, g.team_id, g.priv, by, at);
}
/** Leaving a team ends what they were let do on it. */
export const dropGrants = (con: Database, person: number, team: number | null) => { con.query("DELETE FROM person_privs WHERE person_id=? AND team_id=?").run(person, team) };

/** privs from a PATCH body: every privilege the person is to have. `me` may add one on any team as an admin, or as a PM
 * on their own team to someone on it (team: where the person is after this PATCH), and take back what they could give.
 * Nobody adds one to themselves: it would outlast the role it was given with. */
export function privsArg(con: Database, v: unknown, me: Person, person: number, team: number | null, had: readonly Grant[]): { privs: Grant[] } | Reply {
  if (!Array.isArray(v)) return err(400, "privs must be a list of {team_id, priv}");
  const privs: Grant[] = [];
  for (const x of v as unknown[]) {
    const g = (x && typeof x === "object" ? x : {}) as Partial<Grant>;
    if (!Number.isInteger(g.team_id) || !PRIVS.includes(g.priv!)) return err(400, `each of privs needs a team_id and a priv: ${PRIVS.join(", ")}`);
    if (!con.query("SELECT 1 FROM teams WHERE id=?").get(g.team_id!)) return err(404, "Team not found");
    const one = { team_id: g.team_id!, priv: g.priv! };
    if (!privs.some(y => same(y, one))) privs.push(one);
  }
  const added = privs.filter(x => !had.some(y => same(x, y))), gone = had.filter(x => !privs.some(y => same(x, y)));
  if (added.length && person === me.id) return err(403, "You can't give yourself a privilege; another admin or PM can");
  if (me.role !== "admin" && (added.some(g => !can(me, "team", g) || g.team_id !== team) || gone.some(g => !can(me, "team", g)))) return err(403, "Only an admin or that team's PM can change what someone may do on a team");
  return { privs };
}

/** "Manage sprints (Atlas)", for the audit log. */
export const grantsText = (con: Database, l: readonly Grant[]) => l.map(g => `${LABEL[g.priv]} (${(con.query("SELECT name FROM teams WHERE id=?").get(g.team_id) as { name: string } | null)?.name ?? "Deleted team"})`).join(", ") || "None";
