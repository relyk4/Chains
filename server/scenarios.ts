// Scenarios (#409): what-if drafts of a plan. A scenario is a plan of its own (its own rev, autosave, versions and
// change log) with `scenario_of` naming the live plan it was forked from and `scenario_rev` that plan's rev then. It
// takes the live plan's team and access, so whoever may see the plan may see its drafts. Scenarios stay out of the
// plan list and cross-plan reads; the live plan lists its own. Applying one saves its items onto the live plan as one
// version (the live plan keeps its title) and deletes the scenario; discarding deletes it.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { needLevel, planLevel } from "./planaccess";
import { createPlan, planById, planRow, rev, savePlan, text, type PlanRow } from "./plans";
import { get, head, loads, strip, type Dict } from "./compat";
import { err, type Reply } from "./routes";

/** /api/plans/{id}/scenarios, /apply and /discard; null for any other path. r: the plan in the path, which the
 * caller's gate has already let the user view (and, for anything but GET, edit). */
export function routeScenarios(method: string, rest: string[], r: PlanRow, b: Dict, con: Database, me: Person | null, user: string): Reply | null {
  if (rest.length !== 1) return null;
  if (rest[0] === "scenarios" && method === "GET") {
    if (r.scenario_of) return [[], 200];
    const rows = con.query("SELECT * FROM plans WHERE scenario_of=? ORDER BY updated DESC").all(r.id) as PlanRow[];
    return [rows.filter(s => planLevel(me, s) !== "none").map(s => planRow(s, false, me)), 200];
  }
  if (rest[0] === "scenarios" && method === "POST") {
    if (r.scenario_of) return err(400, "A scenario can't have scenarios of its own");
    const name = head(strip((text(get(b, "name"), "Scenario name") as string | null) || ""), 200);
    if (!name) return err(400, "Give the scenario a name");
    const data = loads(r.data) as Dict;
    data.title = name;
    const sid = createPlan(con, name, data, user, me?.id ?? null);
    con.query("UPDATE plans SET team_id=?, access=?, scenario_of=?, scenario_rev=? WHERE id=?").run(r.team_id, r.access, r.id, r.rev, sid);
    return [planRow(planById(con, sid)!, true, me), 201];
  }
  if (rest[0] !== "apply" && rest[0] !== "discard") return null;
  if (method !== "POST") return null;
  if (!r.scenario_of) return err(400, "This plan is not a scenario");
  if (rest[0] === "apply") {
    const live = planById(con, r.scenario_of)!, no = needLevel(me, live, "edit");
    if (no) return no;
    // The live plan's rev the user compared with: if it moved since, they apply over edits they haven't seen.
    if (Object.hasOwn(b, "base_rev") && rev(b.base_rev) !== live.rev) return err(409, "conflict", { rev: live.rev, updated: live.updated, updated_by: live.updated_by });
    const data = loads(r.data) as Dict;
    data.title = (loads(live.data) as Dict).title ?? live.name;
    const [nrev, ts, n] = savePlan(con, live.id, data, user, `Applied scenario "${r.name}"`, true);
    con.query("DELETE FROM plans WHERE id=?").run(r.id);
    return [{ plan: live.id, rev: nrev, updated: ts, changes: n }, 200];
  }
  con.query("DELETE FROM plans WHERE id=?").run(r.id);
  return [{ deleted: r.id }, 200];
}
