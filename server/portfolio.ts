// GET /api/portfolio (#379): several plans at once, for the Portfolio page's shared timeline. The page computes each
// plan's dates and rollups itself (the model lives in the page), so this hands it the plans' data in one reply. Only
// live plans you can view (#375): one you can't, an archived or an unknown id is left out without a word, so the reply
// never names or counts a plan you can't see.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { loads, type Dict } from "./compat";
import { planLevel, type AccessRow } from "./planaccess";
import type { Reply } from "./routes";
import { xrefFollow } from "./xref";

const MAX_PLANS = 50;

export function routePortfolio(method: string, p: string[], q: Map<string, string>, con: Database, me: Person | null): Reply | null {
  if (method !== "GET" || p.length !== 1 || p[0] !== "portfolio") return null;
  // Access first, from the small columns; plan data is read only for the plans picked.
  const rows = (con.query("SELECT id, name, updated, rev, access, creator_id, team_id FROM plans WHERE archived=0 AND scenario_of IS NULL ORDER BY updated DESC").all() as
    ({ id: string; name: string; updated: number; rev: number } & AccessRow)[]).filter(r => planLevel(me, r) !== "none");
  const want = q.get("plans");
  // ?plans=a,b keeps that order (the person's own); without it, every plan they can view, latest first.
  const ids = want === undefined ? null : [...new Set(want.split(",").map(s => s.trim()).filter(Boolean))].slice(0, MAX_PLANS);
  const byId = new Map(rows.map(r => [r.id, r]));
  const pick = ids ? ids.flatMap(id => byId.get(id) ?? []) : rows.slice(0, MAX_PLANS);
  const dataOf = con.query("SELECT data FROM plans WHERE id=?");
  return [{ plans: pick.map(r => {
    const data = loads((dataOf.get(r.id) as { data: string }).data) as Dict;
    // Externals that follow another plan's item show its status and dates, as when the plan opens (#380).
    xrefFollow(con, data, me);
    return { id: r.id, name: r.name, updated: r.updated, rev: r.rev, data };
  }) }, 200];
}
