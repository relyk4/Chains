// PIs (#227): a program increment is a named group of a team's consecutive sprints (e.g. "PI 2027.1" = Sprints 13–17
// and an IP sprint), what the Calendar's Team tab plans against. Shared team data like sprints (#135): PMs and admins
// change them, the team sees them, each has a rev and every change is logged. A sprint belongs to at most one PI
// (sprints.pi_id); deleting a PI keeps its sprints. ext_id holds a tracker's id, so Jira can fill PIs later.
import type { Database } from "bun:sqlite";
import { dayNum, workdays } from "../shared/dates";
import { can, canSee, type Person } from "./access";
import { logTeamChange } from "./changes";
import { head, now, strip, type Dict } from "./compat";
import { teamHolidays } from "./holidays";
import { stale } from "./people";
import { err, type Reply } from "./routes";
import { memberView, ownSprint, sprintById, sprintTable, teamArg, type SprintRow } from "./sprints";

export const PIS_SCHEMA = `
CREATE TABLE IF NOT EXISTS pis(
  id INTEGER PRIMARY KEY AUTOINCREMENT, team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL, ext_id TEXT, ip_sprint_id INTEGER, created REAL NOT NULL, updated REAL NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS ix_pis_team ON pis(team_id);
`;

export interface PiRow { id: number; team_id: number; name: string; ext_id: string | null; ip_sprint_id: number | null; created: number; updated: number; rev: number }

const NOT_ALLOWED = "Only an admin or the team's PM can change PIs";

export const piById = (con: Database, id: number) => con.query("SELECT * FROM pis WHERE id=?").get(id) as PiRow | null;
const piSprints = (con: Database, pi: number) => con.query("SELECT * FROM sprints WHERE pi_id=? ORDER BY start, id").all(pi) as SprintRow[];

const count = (con: Database, table: string, pi: number) => (con.query(`SELECT COUNT(*) AS n FROM ${table} WHERE pi_id=?`).get(pi) as { n: number }).n;

/** A PI as the API sends it: its sprints in date order, the IP sprint (null when none of them is), its first and last
 * day and working days (null with no sprints), and how many objectives and confidence votes it holds, which deleting
 * it deletes too (#580). */
function piJson(con: Database, p: PiRow): Dict {
  const ss = piSprints(con, p.id), start = ss[0]?.start ?? null, end = ss.length ? ss.reduce((m, s) => (s.end > m ? s.end : m), ss[0]!.end) : null;
  return { id: p.id, team_id: p.team_id, name: p.name, ext_id: p.ext_id, rev: p.rev, sprint_ids: ss.map(s => s.id),
    ip_sprint_id: ss.some(s => s.id === p.ip_sprint_id) ? p.ip_sprint_id : null, start, end,
    workdays: start && end ? workdays(start, end, teamHolidays(con, start, end)) : 0,
    objectives: count(con, "pi_objectives", p.id), votes: count(con, "pi_ballots", p.id) };
}
export const piRec = (con: Database, p: PiRow): Dict => {
  const j = piJson(con, p);
  return { id: p.id, team_id: p.team_id, name: p.name, ext_id: p.ext_id, sprint_ids: j.sprint_ids, ip_sprint_id: j.ip_sprint_id, rev: p.rev };
};

/** A team's PIs in date order (those with no sprints last). */
export function teamPis(con: Database, team: number): Dict[] {
  return (con.query("SELECT * FROM pis WHERE team_id=? ORDER BY id").all(team) as PiRow[]).map(p => piJson(con, p))
    .sort((a, b) => ((a.start as string | null) ?? "\uffff").localeCompare((b.start as string | null) ?? "\uffff") || (a.id as number) - (b.id as number));
}

interface PiFields { name: string; ext_id: string | null; sprints: SprintRow[] | null; ip: number | null | undefined }

/** The PI's fields from the body, each falling back to `was`. sprints: null when not sent; ip undefined when not sent. */
function piFields(con: Database, b: Dict, team: number, was: PiRow | null): PiFields | Reply {
  let name = was?.name ?? "";
  if (Object.hasOwn(b, "name") || !was) {
    if (typeof b.name !== "string" || !strip(b.name)) return err(400, "A PI needs a name");
    name = head(strip(b.name), 80);
  }
  let ext = was?.ext_id ?? null;
  if (Object.hasOwn(b, "ext_id")) {
    if (b.ext_id === null || b.ext_id === "") ext = null;
    else if (typeof b.ext_id === "string" && b.ext_id.length <= 64) ext = strip(b.ext_id) || null;
    else return err(400, "ext_id must be text, at most 64 characters");
  }
  let sprints: SprintRow[] | null = null;
  if (Object.hasOwn(b, "sprint_ids")) {
    const ids = b.sprint_ids;
    if (!Array.isArray(ids) || !ids.every(x => Number.isInteger(x))) return err(400, "sprint_ids must be a list of sprint ids");
    sprints = [];
    for (const id of new Set(ids as number[])) {
      const s = sprintById(con, id);
      if (!s || s.team_id !== team) return err(400, `Sprint ${id} is not one of the team's sprints`);
      sprints.push(s);
    }
    sprints.sort((x, y) => x.start.localeCompare(y.start));
    const bad = brokenBy(con, team, sprints, was?.id ?? 0);
    if (bad) return err(400, bad);
  }
  let ip: number | null | undefined;
  if (Object.hasOwn(b, "ip_sprint_id")) {
    if (b.ip_sprint_id !== null && !Number.isInteger(b.ip_sprint_id)) return err(400, "ip_sprint_id must be a sprint id or null");
    ip = b.ip_sprint_id as number | null;
    const member = sprints ? sprints.some(s => s.id === ip) : was ? piSprints(con, was.id).some(s => s.id === ip) : false;
    if (ip !== null && !member) return err(400, "ip_sprint_id must be one of the PI's sprints");
  }
  return { name, ext_id: ext, sprints, ip };
}

/** The days a PI may span at most: the calendar loads at most this many at once. */
const MAX_PI_DAYS = 365;

/** Why `sprints` can't be PI `self`'s, or null: another sprint of the team falls between them, they span more than
 * MAX_PI_DAYS, or taking them would leave another PI with a gap. */
export function brokenBy(con: Database, team: number, sprints: SprintRow[], self: number): string | null {
  if (!sprints.length) return null;
  const ids = new Set(sprints.map(s => s.id)), gap = (inside: Set<number>, first: string, last: string) =>
    (con.query("SELECT * FROM sprints WHERE team_id=? AND start>=? AND start<=? ORDER BY start").all(team, first, last) as SprintRow[]).find(s => !inside.has(s.id));
  const g = gap(ids, sprints[0]!.start, sprints[sprints.length - 1]!.start);
  if (g) return `A PI's sprints must follow each other: ${g.name} is between them`;
  const end = sprints.reduce((m, s) => (s.end > m ? s.end : m), sprints[0]!.end);
  if (dayNum(end)! - dayNum(sprints[0]!.start)! + 1 > MAX_PI_DAYS) return `A PI can span at most ${MAX_PI_DAYS} days`;
  for (const other of new Set(sprints.filter(s => s.pi_id !== null && s.pi_id !== self).map(s => s.pi_id!))) {
    const left = piSprints(con, other).filter(s => !ids.has(s.id));
    const og = left.length ? gap(new Set(left.map(s => s.id)), left[0]!.start, left[left.length - 1]!.start) : undefined;
    if (og) return `That would split ${piById(con, other)!.name}: ${og.name} would be between its sprints`;
  }
  return null;
}

/** Put `sprints` in PI `p` (and only them), taking any from another PI, which is logged too. A repeating sprint
 * becomes the PM's, so a cadence change can't delete it from under the PI. */
export function setMembers(con: Database, me: Person, p: PiRow, sprints: SprintRow[], ts: number): void {
  const others = new Set(sprints.filter(s => s.pi_id !== null && s.pi_id !== p.id).map(s => s.pi_id!));
  const before = new Map([...others].map(id => [id, piRec(con, piById(con, id)!)]));
  con.query("UPDATE sprints SET pi_id=NULL WHERE pi_id=?").run(p.id);
  for (const s of sprints) { con.query("UPDATE sprints SET pi_id=? WHERE id=?").run(p.id, s.id); ownSprint(con, s, ts) }
  for (const id of others) {
    con.query("UPDATE pis SET updated=?, rev=rev+1 WHERE id=?").run(ts, id);
    logTeamChange(con, me, "pi", id, p.team_id, before.get(id)!, piRec(con, piById(con, id)!), ts);
  }
}

/** /api/pis, /api/pis/N and /api/pis/N/capacity. null for any other path. */
export function routePis(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "pis") return null;
  if (!me) return err(404, "PIs need a sign-in proxy (--trust-user-header)");
  if (p.length === 1 && method === "GET") {
    const team = teamArg(q.get("team"), me);
    if (Array.isArray(team)) return team;
    if (team !== null && team !== me.team_id && !canSee(me, { team_id: team })) return err(403, "You can only see your own team's PIs");
    return [{ team_id: team, can_edit: team !== null && can(me, "team", { team_id: team }), pis: team === null ? [] : teamPis(con, team) }, 200];
  }
  if (p.length === 1 && method === "POST") {
    const team = teamArg(b.team_id, me);
    if (Array.isArray(team)) return team;
    if (team === null) return err(400, "You are not on a team, so there is nowhere to add a PI");
    if (!con.query("SELECT 1 FROM teams WHERE id=?").get(team)) return err(404, "Team not found");
    if (!can(me, "team", { team_id: team })) return err(403, NOT_ALLOWED);
    const f = piFields(con, b, team, null);
    if (Array.isArray(f)) return f;
    const ts = now();
    const id = Number(con.query("INSERT INTO pis(team_id, name, ext_id, ip_sprint_id, created, updated) VALUES (?, ?, ?, ?, ?, ?)")
      .run(team, f.name, f.ext_id, f.ip ?? null, ts, ts).lastInsertRowid);
    const pi = piById(con, id)!;
    if (f.sprints) setMembers(con, me, pi, f.sprints, ts);
    logTeamChange(con, me, "pi", id, team, null, piRec(con, pi), ts);
    return [piJson(con, pi), 201];
  }
  if (p.length < 2 || p.length > 3) return err(404, "Unknown endpoint");
  const pi = Number.isInteger(Number(p[1])) ? piById(con, Number(p[1])) : null;
  if (!pi || !canSee(me, { team_id: pi.team_id })) return err(404, "PI not found");
  const edit = can(me, "team", { team_id: pi.team_id });
  if (p.length === 3) {
    if (p[2] !== "capacity" || method !== "GET") return err(404, "Unknown endpoint");
    // Each of the PI's sprints' capacity table, the same one the Capacity tab shows, with the same filter for members.
    const tables = piSprints(con, pi.id).map(s => {
      const t = sprintTable(con, s) as { rows: Dict[] };
      if (!edit) memberView(t, me);
      return t;
    });
    return [{ pi: piJson(con, pi), can_edit: edit, tables }, 200];
  }
  if (method === "GET") return [piJson(con, pi), 200];
  if (method !== "PATCH" && method !== "DELETE") return err(404, "Unknown endpoint");
  if (!edit) return err(403, NOT_ALLOWED);
  const conflict = stale(con, b, "pi", pi.rev, pi.id, () => piJson(con, pi));
  if (conflict) return conflict;
  const ts = now(), was = piRec(con, pi);
  if (method === "DELETE") {
    con.query("UPDATE sprints SET pi_id=NULL WHERE pi_id=?").run(pi.id);
    con.query("DELETE FROM pis WHERE id=?").run(pi.id);
    logTeamChange(con, me, "pi", pi.id, pi.team_id, was, null, ts);
    return [{ deleted: pi.id }, 200];
  }
  const f = piFields(con, b, pi.team_id, pi);
  if (Array.isArray(f)) return f;
  if (f.sprints) setMembers(con, me, pi, f.sprints, ts);
  const ip = f.ip === undefined ? pi.ip_sprint_id : f.ip;
  con.query("UPDATE pis SET name=?, ext_id=?, ip_sprint_id=?, updated=? WHERE id=?").run(f.name, f.ext_id, ip, ts, pi.id);
  const next = piRec(con, piById(con, pi.id)!);
  if (JSON.stringify({ ...next, rev: 0 }) !== JSON.stringify({ ...was, rev: 0 })) {
    con.query("UPDATE pis SET rev=rev+1 WHERE id=?").run(pi.id);
    logTeamChange(con, me, "pi", pi.id, pi.team_id, was, piRec(con, piById(con, pi.id)!), ts);
  }
  return [piJson(con, piById(con, pi.id)!), 200];
}
