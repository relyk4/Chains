// Renaming a sprint renames it everywhere in its team's plans (#746): plans keep a sprint as its name (decision 110), so
// each plan of the team that names it is saved with the new one, in the transaction that renames the sprint. Other teams'
// plans and plans with no team keep their text, and versions and baselines keep what they said.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { dumps, loads, type Dict } from "./compat";
import { signed } from "./people";
import { savePlan } from "./plans";
import { renameInPlan, type Names } from "../web/src/model/sprintNames";
import { RENAMED } from "../web/src/model/history";

interface Named { id: number; name: string }
/** The team's sprints and their names: taken before a change, for renameSprints after it. */
export const sprintNames = (con: Database, team: number) => con.query("SELECT id, name FROM sprints WHERE team_id=?").all(team) as Named[];

/** Old name to new for the sprints renamed since `was`, all at once: in a renumbering each new name was another's. A name
 * two sprints had, or have now, is left out, since which of them an item means can't be told, and so is one whose new
 * name items may still use for a sprint left out. */
function renames(was: Named[], now: Named[]): Names {
  const names = new Map(now.map(s => [s.id, s.name])), n = (l: Named[], name: string) => l.filter(s => s.name === name).length;
  const all = was.flatMap(s => { const to = names.get(s.id); return to === undefined || to === s.name ? [] : [[s.name, to] as const] });
  const out = new Map(all.filter(([from, to]) => n(was, from) === 1 && n(now, to) === 1));
  const left = new Set(all.map(([from]) => from).filter(from => !out.has(from)));
  for (let more = true; more;) {
    more = false;
    for (const [from, to] of out) if (left.has(to)) { out.delete(from); left.add(from); more = true }
  }
  return out;
}

/** Whether a plan's change log or versions name the sprint, though the plan itself may not any more. */
const recalled = (con: Database, plan: string, name: string): boolean =>
  con.query("SELECT 1 FROM changes WHERE plan_id=?1 AND (field='Sprint' AND (old=?2 OR new=?2) OR field=?3 AND new=?2) LIMIT 1").get(plan, name, RENAMED) !== null
  || con.query("SELECT 1 FROM versions WHERE plan_id=? AND instr(data, ?) LIMIT 1").get(plan, `"sprint":${dumps(name, { compact: true })}`) !== null;

/** Follow the team's sprints renamed since `was` in its plans. `as`: who a plan's History names when nobody is behind it
 * (a tracker's sync). */
export function renameSprints(con: Database, me: Person | null, team: number, was: Named[], as = "The server"): void {
  const map = renames(was, sprintNames(con, team));
  if (!map.size) return;
  // A scenario is its live plan's team's.
  const plans = con.query("SELECT p.id, p.data FROM plans p LEFT JOIN plans l ON l.id=p.scenario_of WHERE CASE WHEN l.id IS NULL THEN p.team_id ELSE l.team_id END=?").all(team) as { id: string; data: string }[];
  for (const p of plans) {
    const data = loads(p.data) as Dict, hit = renameInPlan(data, map);
    // One line per sprint in the plan's History, not one per item. The burndown and sprint report read it to know the old
    // name, so a plan whose tasks have all left the sprint gets it too.
    const said = [...map].filter(([from]) => hit.has(from) || recalled(con, p.id, from));
    if (said.length) savePlan(con, p.id, data, me ? signed(me) : as, `Renamed sprint ${said.map(([from, to]) => `${from} to ${to}`).join(", ")}`, false, me, said.map(([from, to]) => ["plan", "plan", data.title, RENAMED, from, to]));
  }
}
