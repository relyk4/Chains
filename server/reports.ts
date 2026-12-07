// Saved status reports (#332, decision 106): each a frozen copy of what the page rendered, with the PM's summary and
// RAG, in a table keyed by plan id rather than in the plan JSON, so they don't ride along in every version. Plan data
// like the Decision log: the module owns no top-level path, so while it is off these answer as if they weren't there,
// and the reports stay.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { dumps, head, loads, now, strip, type Dict } from "./compat";
import { CFG } from "./config";
import { moduleOn } from "./modules";
import { err, type Reply } from "./routes";

export const REPORTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS reports(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  ts REAL NOT NULL, user TEXT, rag TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '',
  since_vid INTEGER, at_vid INTEGER, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_reports_plan ON reports(plan_id, id);
`;

const RAG = ["red", "amber", "green"];
const LIST = "SELECT id,ts,user,rag,since_vid,at_vid FROM reports";

/** /api/plans/<pid>/reports[/<id>] once the plan is found; null for any other path. */
export function routeReports(method: string, rest: string[], pid: string, b: Dict, con: Database, me: Person | null, user: string): Reply | null {
  if (rest[0] !== "reports" || rest.length > 2) return null;
  if (!(me ? moduleOn(con, "reports") : !CFG.modules_off.has("reports"))) return err(404, "Unknown endpoint");
  if (rest.length === 2) {
    if (method !== "GET") return null;
    const r = con.query("SELECT * FROM reports WHERE plan_id=? AND id=?").get(pid, rest[1]!) as Dict | null;
    if (!r) return err(404, "Report not found");
    const d: Dict = { ...r, data: loads(r.data as string) };
    delete d.plan_id;
    return [d, 200];
  }
  if (method === "GET") return [con.query(LIST + " WHERE plan_id=? ORDER BY id DESC").all(pid), 200];
  if (method !== "POST") return null;
  if (!RAG.includes(b.rag as string)) return err(400, "rag must be red, amber or green");
  if (b.summary !== undefined && typeof b.summary !== "string") return err(400, "summary must be text");
  if (b.since_vid !== undefined && b.since_vid !== null && !Number.isInteger(b.since_vid)) return err(400, "since_vid must be a whole number");
  if (!b.data || typeof b.data !== "object" || Array.isArray(b.data)) return err(400, "data must be an object");
  // The newest version is the plan as the report describes it: the next report's default starting point.
  const at = (con.query("SELECT id FROM versions WHERE plan_id=? ORDER BY id DESC LIMIT 1").get(pid) as { id: number } | null)?.id ?? null;
  const id = con.query("INSERT INTO reports(plan_id,ts,user,rag,summary,since_vid,at_vid,data) VALUES(?,?,?,?,?,?,?,?)")
    .run(pid, now(), user, b.rag as string, head(strip(b.summary ?? ""), 5000), (b.since_vid as number | null | undefined) ?? null, at, dumps(b.data, { compact: true })).lastInsertRowid;
  return [con.query(LIST + " WHERE id=?").get(id), 201];
}
