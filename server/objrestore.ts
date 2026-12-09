// Objectives and confidence votes in a team-data restore (#331, decision 105; other levels #370, decision 117): add
// only what is missing. An objective already in its set (same title) and a person's vote already cast stay as they
// are, and so does whether the vote is open: a restore must never overwrite what the team did on this server since the
// backup. Both the PI sets (pi_objectives, pi_votes) and the others (period_objectives, period_votes) go through the
// same set code as the API.
import type { Database } from "bun:sqlite";
import { BV_MAX, BV_MIN } from "../shared/objectives";
import { head, strip, type Dict } from "./compat";
import { bumpSet, insertObjective, itemRefs, keyResults, MAX_OBJECTIVES, putBallot, setObjectives, setOf, type ObjSet } from "./objectives";
import type { Restore } from "./teamdata";

const list = (v: unknown): Dict[] => (Array.isArray(v) ? v.filter((x): x is Dict => !!x && typeof x === "object" && !Array.isArray(x)) : []);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && strip(v) ? head(strip(v), max) : null);
const whole = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** The set a file's row names here: a PI by its name (pi_objectives, pi_votes), a sprint by its start date, a quarter
 * or year by its key. */
function setFor(con: Database, team: number | null, x: Dict, byPi: boolean): ObjSet | null {
  if (team === null) return null;
  let key: unknown = x.period;
  if (byPi) {
    const pi = typeof x.pi === "string" ? con.query("SELECT id FROM pis WHERE team_id=? AND name=? ORDER BY id LIMIT 1").get(team, x.pi) as { id: number } | null : null;
    if (!pi) return null;
    key = `pi:${pi.id}`;
  } else if (typeof key === "string" && key.startsWith("sprint:")) {
    const sp = typeof x.sprint_start === "string" ? con.query("SELECT id FROM sprints WHERE team_id=? AND start=? ORDER BY id LIMIT 1").get(team, x.sprint_start) as { id: number } | null : null;
    if (!sp) return null;
    key = `sprint:${sp.id}`;
  }
  const s = setOf(con, team, key);
  return Array.isArray(s) ? null : s;
}

/** Objectives missing from their set, after the PIs and sprints. Links to plans that aren't here are dropped; one with
 * a bad title or business value, or past the set's limit, is skipped. Each added one is logged, like the API's. */
export function restoreObjectives(ctx: Restore): void {
  const { con, me, td, ts, bump, teamId } = ctx;
  for (const [rows, byPi] of [[td.pi_objectives, true], [td.period_objectives, false]] as const) {
    for (const x of list(rows)) {
      const s = setFor(con, teamId(x.team), x, byPi), title = text(x.title, 200), planned = whole(x.planned_bv, BV_MIN, BV_MAX);
      const actual = x.actual_bv == null ? null : whole(x.actual_bv, 0, BV_MAX);
      if (!s || !title || planned === null || (actual === null && x.actual_bv != null)) { ctx.skip(); continue }
      const have = setObjectives(con, s);
      if (have.some(o => o.title === title)) continue;
      if (have.length >= MAX_OBJECTIVES) { ctx.skip(); continue }
      const items = itemRefs(con, list(x.items).filter(r => typeof r.plan === "string" && con.query("SELECT 1 FROM plans WHERE id=?").get(r.plan)));
      if (!Array.isArray(items)) { ctx.skip(); continue }
      // An older file has no key results; a bad list is dropped, not the objective.
      const krs = x.key_results === undefined ? [] : keyResults(x.key_results);
      insertObjective(con, me, s, { title, stretch: x.stretch === true, planned_bv: planned, actual_bv: actual, items, key_results: typeof krs === "string" ? [] : krs }, ts);
      bump("objectives", true);
    }
  }
}

/** Votes of people who haven't voted on that set here (1 to 5, a reason only on a 1 or 2). */
export function restoreVotes(ctx: Restore): void {
  const { con, td, ts, bump, teamId, personId } = ctx;
  for (const [rows, byPi] of [[td.pi_votes, true], [td.period_votes, false]] as const) {
    for (const x of list(rows)) {
      const s = setFor(con, teamId(x.team), x, byPi);
      if (!s) { ctx.skip(); continue }
      let added = false;
      for (const b of list(x.ballots)) {
        const who = personId(b.login), value = whole(b.value, 1, 5);
        if (who === null || value === null) { ctx.skip(); continue }
        if (putBallot(con, s, who, value, value <= 2 ? text(b.reason, 500) : null, ts, true)) { bump("votes", true); added = true }
      }
      if (added) bumpSet(con, s);
    }
  }
}
