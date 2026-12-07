// PI objectives and confidence votes in a team-data restore (#331, decision 105): add only what is missing. An
// objective already on the PI (same title) and a person's vote already cast stay as they are, and so does whether the
// vote is open: a restore must never overwrite what the team did on this server since the backup.
import type { Database } from "bun:sqlite";
import { BV_MAX, BV_MIN } from "../shared/objectives";
import { logTeamChange } from "./changes";
import { head, strip, type Dict } from "./compat";
import { bumpPi, itemRefs, MAX_OBJECTIVES, objRec, type ObjectiveRow } from "./objectives";
import type { PiRow } from "./pis";
import type { Restore } from "./teamdata";

const list = (v: unknown): Dict[] => (Array.isArray(v) ? v.filter((x): x is Dict => !!x && typeof x === "object" && !Array.isArray(x)) : []);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && strip(v) ? head(strip(v), max) : null);
const piOf = (con: Database, team: number | null, name: unknown) => (team === null || typeof name !== "string" ? null
  : con.query("SELECT * FROM pis WHERE team_id=? AND name=? ORDER BY id LIMIT 1").get(team, name) as PiRow | null);
const whole = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** Objectives missing from their PI, after the PIs. Links to plans that aren't here are dropped; one with a bad title
 * or business value, or past the PI's limit, is skipped. Each added one is logged, like the API's. */
export function restoreObjectives(ctx: Restore): void {
  const { con, me, td, ts, bump, teamId } = ctx;
  for (const x of list(td.pi_objectives)) {
    const pi = piOf(con, teamId(x.team), x.pi), title = text(x.title, 200), planned = whole(x.planned_bv, BV_MIN, BV_MAX);
    const actual = x.actual_bv == null ? null : whole(x.actual_bv, 0, BV_MAX);
    if (!pi || !title || planned === null || (actual === null && x.actual_bv != null)) { ctx.skip(); continue }
    if (con.query("SELECT 1 FROM pi_objectives WHERE pi_id=? AND title=?").get(pi.id, title)) continue;
    if ((con.query("SELECT COUNT(*) n FROM pi_objectives WHERE pi_id=?").get(pi.id) as { n: number }).n >= MAX_OBJECTIVES) { ctx.skip(); continue }
    const items = itemRefs(con, list(x.items).filter(r => typeof r.plan === "string" && con.query("SELECT 1 FROM plans WHERE id=?").get(r.plan)));
    if (!Array.isArray(items)) { ctx.skip(); continue }
    const id = Number(con.query("INSERT INTO pi_objectives(team_id, pi_id, title, stretch, planned_bv, actual_bv, items, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(pi.team_id, pi.id, title, x.stretch === true ? 1 : 0, planned, actual, JSON.stringify(items), ts, ts).lastInsertRowid);
    bumpPi(con, pi.id);
    logTeamChange(con, me, "objective", id, pi.team_id, null, objRec(con.query("SELECT * FROM pi_objectives WHERE id=?").get(id) as ObjectiveRow, pi.name), ts);
    bump("objectives", true);
  }
}

/** Votes of people who haven't voted on that PI here (1 to 5, a reason only on a 1 or 2). */
export function restoreVotes(ctx: Restore): void {
  const { con, td, ts, bump, teamId, personId } = ctx;
  for (const x of list(td.pi_votes)) {
    const pi = piOf(con, teamId(x.team), x.pi);
    if (!pi) { ctx.skip(); continue }
    let added = false;
    for (const b of list(x.ballots)) {
      const who = personId(b.login), value = whole(b.value, 1, 5);
      if (who === null || value === null) { ctx.skip(); continue }
      const r = con.query("INSERT INTO pi_ballots(pi_id, person_id, value, reason, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(pi_id, person_id) DO NOTHING")
        .run(pi.id, who, value, value <= 2 ? text(b.reason, 500) : null, ts);
      if (r.changes) { bump("votes", true); added = true }
    }
    if (added) bumpPi(con, pi.id);
  }
}
