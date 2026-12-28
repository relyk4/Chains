// The admin audit log (#420, decision 150): who changed a server-wide setting, an integration, someone's role or team, a
// team, or a plan's access, and when. Server-side only, for admins. It names what changed (a setting, a person, a
// team, a plan by id) but copies no plan data, and keeps only the newest AUDIT_MAX entries.
import type { Database } from "bun:sqlite";
import { byline, type Person } from "./access";
import { now, type Dict } from "./compat";
import { err, type Reply } from "./routes";
import { signinOn } from "./config";

/** The most entries kept; older ones are dropped as new ones arrive. */
export const AUDIT_MAX = 5000;
const PAGE_MAX = 200;

/** What an entry is about. */
export type AuditAction = "module" | "module_option" | "integration" | "role" | "privs" | "person_team" | "team_add" | "team_rename"
  | "team_map" | "team_delete" | "plan_access" | "plan_team" | "plan_delete" | "team_restore" | "list_settings" | "plan_owner"
  | "scenario_apply" | "scenario_discard" | "person_add" | "password" | "setup" | "module_access" | "token_add" | "token_revoke";

/** Records one change. who: the signed-in person, or the name a request came in under (an integration change made with
 * the admin token and no sign-in). plan: the plan's id, for changes to a plan; its name is looked up when read. */
export function audit(con: Database, who: Person | string | null, action: AuditAction, target: string, before: string, after: string, plan: string | null = null) {
  // Without a sign-in there is nobody to name and nothing only admins may do: nothing to audit.
  if (!signinOn()) return;
  const person = typeof who === "string" ? null : who;
  const name = typeof who === "string" ? who : who ? byline(who.name || who.login, who.via_token) : "";
  con.query("INSERT INTO audit_log(at, person_id, who, action, target, plan_id, before, after) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(now(), person?.id ?? null, name.slice(0, 200), action, target.slice(0, 200), plan, before.slice(0, 500), after.slice(0, 500));
  con.query("DELETE FROM audit_log WHERE id <= (SELECT MAX(id) FROM audit_log) - ?").run(AUDIT_MAX);
}

interface Row { id: number; at: number; person_id: number | null; who: string; action: string; target: string; plan_id: string | null; before: string; after: string; plan: string | null }

/** GET /api/audit?limit=&offset=&action=: newest first, admins only. null for any other path. */
export function routeAudit(method: string, p: string[], q: Map<string, string>, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "audit") return null;
  if (!me) return err(404, "The audit log needs a sign-in proxy (--trust-user-header)");
  if (p.length !== 1 || method !== "GET") return err(404, "Unknown endpoint");
  if (me.role !== "admin") return err(403, "Only an admin can see the audit log");
  const limit = Math.min(PAGE_MAX, Math.max(1, Number.parseInt(q.get("limit") ?? "50", 10) || 50));
  const offset = Math.max(0, Number.parseInt(q.get("offset") ?? "0", 10) || 0);
  const action = q.get("action") ?? "";
  const where = action ? "WHERE a.action=?" : "", args = action ? [action] : [];
  const total = (con.query(`SELECT COUNT(*) n FROM audit_log a ${where}`).get(...args) as { n: number }).n;
  const rows = con.query(`SELECT a.*, pl.name plan FROM audit_log a LEFT JOIN plans pl ON pl.id=a.plan_id ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`)
    .all(...args, limit, offset) as Row[];
  const entries: Dict[] = rows.map(r => ({ id: r.id, at: r.at, person_id: r.person_id, who: r.who, action: r.action, target: r.target,
    ...(r.plan_id === null ? {} : { plan: { id: r.plan_id, name: r.plan } }), before: r.before, after: r.after }));
  return [{ entries, total, offset, limit }, 200];
}
