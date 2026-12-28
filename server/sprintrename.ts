// Renaming a sprint renames it everywhere in its team's plans (#746): plans keep a sprint as its name (decision 110), so
// each plan of the team that names it is saved with the new one, in the transaction that renames the sprint. Other teams'
// plans and plans with no team keep their text, and versions and baselines keep what they said.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { loads, type Dict } from "./compat";
import { signed } from "./people";
import { savePlan } from "./plans";
import { renameInPlan } from "../web/src/model/sprintNames";
import { RENAMED } from "../web/src/model/history";

/** `as`: who a plan's History names when nobody is behind it (a tracker's sync). */
export function renameSprint(con: Database, me: Person | null, team: number, from: string, to: string, as = "The server"): void {
  if (from === to) return;
  // While another of the team's sprints has either name, which of them an item means can't be told.
  if (con.query("SELECT 1 FROM sprints WHERE team_id=? AND name=?").get(team, from) || (con.query("SELECT count(*) n FROM sprints WHERE team_id=? AND name=?").get(team, to) as { n: number }).n > 1) return;
  // A scenario is its live plan's team's.
  const plans = con.query("SELECT p.id, p.data FROM plans p LEFT JOIN plans l ON l.id=p.scenario_of WHERE CASE WHEN l.id IS NULL THEN p.team_id ELSE l.team_id END=?").all(team) as { id: string; data: string }[];
  for (const p of plans) {
    const data = loads(p.data) as Dict;
    // One line in the plan's History, not one per item; the burndown and sprint report read it to know the old name.
    if (renameInPlan(data, from, to)) savePlan(con, p.id, data, me ? signed(me) : as, `Renamed sprint ${from} to ${to}`, false, me, [["plan", "plan", data.title, RENAMED, from, to]]);
  }
}
