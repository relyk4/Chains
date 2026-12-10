// Scenarios (#409): what-if drafts of a plan. A scenario is a plan of its own (its own rev, autosave, versions and
// change log) with `scenario_of` naming the live plan it was forked from and `scenario_rev` that plan's rev then. Its
// access, team and owner are the live plan's, read through planById() (nothing is copied), so whoever may see the
// plan may see its drafts. Scenarios stay out of the plan list, cross-plan reads and tracker sync; the live plan lists
// its own. Applying one saves its items onto the live plan as one version (the live plan keeps its title and tracker
// link) and deletes the scenario; discarding, which any editor may do, deletes it.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { audit } from "./audit";
import { needFields, needLevel } from "./planaccess";
import { createPlan, planById, planRow, rev, savePlan, text, type PlanRow } from "./plans";
import { forget } from "./presence";
import { get, head, loads, strip, type Dict } from "./compat";
import { err, type Reply } from "./routes";

/** What only a live plan has: refused on a scenario with 400, null otherwise. */
export function liveOnly(r: PlanRow, what: string): Reply | null {
  return r.scenario_of ? err(400, `A scenario has no ${what} of its own; change it on the live plan`) : null;
}

/** /api/plans/{id}/scenarios, /apply and /discard; null for any other path. r: the plan in the path, which the
 * caller's gate has already let the user view (and, for anything but GET, edit). */
export function routeScenarios(method: string, rest: string[], r: PlanRow, b: Dict, con: Database, me: Person | null, user: string): Reply | null {
  if (rest.length !== 1) return null;
  if (rest[0] === "scenarios" && method === "GET") {
    if (r.scenario_of) return [[], 200];
    const ids = con.query("SELECT id FROM plans WHERE scenario_of=? ORDER BY updated DESC").all(r.id) as { id: string }[];
    return [ids.map(x => planRow(planById(con, x.id)!, false, me)), 200];
  }
  if (rest[0] === "scenarios" && method === "POST") {
    if (r.scenario_of) return err(400, "A scenario can't have scenarios of its own");
    const name = head(strip((text(get(b, "name"), "Scenario name") as string | null) || ""), 200);
    if (!name) return err(400, "Give the scenario a name");
    const data = loads(r.data) as Dict;
    data.title = name;
    // A draft never talks to a tracker: the link stays on the live plan and comes back on Apply.
    delete data.sync;
    // Nor is it a sample: a sample's made-up history is for the plan made from New sample plan only.
    delete data.sample;
    const sid = createPlan(con, name, data, user, me?.id ?? null);
    con.query("UPDATE plans SET scenario_of=?, scenario_rev=? WHERE id=?").run(r.id, r.rev, sid);
    return [planRow(planById(con, sid)!, true, me), 201];
  }
  if ((rest[0] !== "apply" && rest[0] !== "discard") || method !== "POST") return null;
  if (!r.scenario_of) return err(400, "This plan is not a scenario");
  if (rest[0] === "apply") {
    const live = planById(con, r.scenario_of)!, no = needLevel(me, live, "edit");
    if (no) return no;
    // The live plan's rev the user compared with: if it moved since, they'd apply over edits they haven't seen.
    if (!Object.hasOwn(b, "base_rev")) return err(400, "base_rev is required: the live plan's rev you compared with");
    if (rev(b.base_rev) !== live.rev) return err(409, "conflict", { rev: live.rev, updated: live.updated, updated_by: live.updated_by });
    const data = loads(r.data) as Dict, was = loads(live.data) as Dict;
    data.title = was.title ?? live.name;
    if (was.sync === undefined) delete data.sync; else data.sync = was.sync;
    // Field locks (#421): applying is saving the live plan, so an editor can't bring in a change to a locked field.
    const lk = needFields(me, live, was, data);
    if (lk) return lk;
    const [nrev, ts, n] = savePlan(con, live.id, data, user, `Applied scenario "${r.name}"`, false, me);
    con.query("DELETE FROM plans WHERE id=?").run(r.id);
    forget(r.id);
    audit(con, me ?? user, "scenario_apply", live.name, r.name, `${n} changes`, live.id);
    return [{ plan: live.id, rev: nrev, updated: ts, changes: n }, 200];
  }
  con.query("DELETE FROM plans WHERE id=?").run(r.id);
  forget(r.id);
  audit(con, me ?? user, "scenario_discard", r.name, "", "Discarded", r.scenario_of);
  return [{ deleted: r.id }, 200];
}
