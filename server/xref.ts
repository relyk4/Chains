// Cross-plan dependencies (#380, shared/xref.ts). A save drops the followed values from each following external, so
// the stored plan never holds another plan's dates; opening the plan fills them back in from the followed item, for
// whoever may view its plan. A plan you can't view, a deleted plan or item: the external shows one "unavailable"
// state, with nothing of the other plan in the reply, so the reply doesn't tell which plan ids exist (#375).
import type { Database } from "bun:sqlite";
import { FOLLOWS, followed, UNFOLLOWED, xrefOf } from "../shared/xref";
import type { Person } from "./access";
import { isDict, loads, type Dict } from "./compat";
import { planLevel, type AccessRow } from "./planaccess";

const items = (d: Dict): Dict[] => (Array.isArray(d.items) ? d.items.filter(isDict) : []);

/** Clears the followed values of each following external in data, in place, before it is compared or stored. */
export function xrefStrip(data: Dict): void {
  for (const i of items(data)) if (xrefOf(i)) Object.assign(i, UNFOLLOWED);
}

/** Fills each following external in data (a plan being sent) with its followed item's values, and returns what the
 * page shows of each link by item id: `{state: "ok", plan_name, name}` or `{state: "unavailable"}`.
 * null when the plan follows nothing, so the reply keeps its old shape. */
export function xrefFollow(con: Database, data: Dict, me: Person | null): Dict | null {
  const out: Dict = {}, plans = new Map<string, { name: string; byId: Map<string, Dict> } | null>();
  const plan = (id: string) => {
    if (!plans.has(id)) {
      const r = con.query("SELECT name, data, access, creator_id, team_id FROM plans WHERE id=? AND scenario_of IS NULL").get(id) as ({ name: string; data: string } & AccessRow) | null;
      plans.set(id, !r || planLevel(me, r) === "none" ? null : { name: r.name, byId: new Map(items(loads(r.data) as Dict).map(i => [String(i.id), i])) });
    }
    return plans.get(id)!;
  };
  for (const i of items(data)) {
    const x = xrefOf(i);
    if (!x) continue;
    const p = plan(x.plan), t = p?.byId.get(x.item);
    if (!p || !t || !(FOLLOWS as readonly unknown[]).includes(t.type)) { Object.assign(i, UNFOLLOWED); out[String(i.id)] = { state: "unavailable" }; continue }
    Object.assign(i, followed(t));
    out[String(i.id)] = { state: "ok", plan_name: p.name, name: typeof t.name === "string" ? t.name : "" };
  }
  return Object.keys(out).length ? out : null;
}
