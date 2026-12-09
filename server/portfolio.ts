// GET /api/portfolio (#379): several plans at once, for the Portfolio page's shared timeline. The page computes each
// plan's dates and rollups itself (the model lives in the page), so this hands it the plans' data in one reply. Only
// live plans you can view (#375): one you can't, an archived or an unknown id is left out without a word, so the reply
// never names or counts a plan you can't see.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { loads } from "./compat";
import { planLevel } from "./planaccess";
import type { PlanRow } from "./plans";
import type { Reply } from "./routes";

const MAX_PLANS = 50;

export function routePortfolio(method: string, p: string[], q: Map<string, string>, con: Database, me: Person | null): Reply | null {
  if (method !== "GET" || p.length !== 1 || p[0] !== "portfolio") return null;
  const rows = (con.query("SELECT id,name,updated,rev,data,access,creator_id,team_id FROM plans WHERE archived=0 ORDER BY updated DESC").all() as PlanRow[])
    .filter(r => planLevel(me, r) !== "none");
  const want = q.get("plans");
  // ?plans=a,b keeps that order (the person's own); without it, every plan they can view, latest first.
  const ids = want === undefined ? null : [...new Set(want.split(",").map(s => s.trim()).filter(Boolean))].slice(0, MAX_PLANS);
  const byId = new Map(rows.map(r => [r.id, r]));
  const pick = ids ? ids.flatMap(id => byId.get(id) ?? []) : rows.slice(0, MAX_PLANS);
  return [{ plans: pick.map(r => ({ id: r.id, name: r.name, updated: r.updated, rev: r.rev, data: loads(r.data) })) }, 200];
}
