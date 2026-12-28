// The AI tools (#711, epic #706): one registry that every area adds its tools to. Each tool shapes its input, calls the
// same /api routes the page does as the token's owner (so permissions, checks, History and live updates are the
// routes' own), and words the result. tools/list offers only the tools the owner may use now; the coverage test
// (mcp.test.ts) reads `covers` to tie every endpoint in docs/API.md to a tool, a later ticket or a reason.
import type { Database } from "bun:sqlite";
import type { Person, Role } from "../access";
import type { Dict } from "../compat";
import { mayChange, mayView, moduleOn } from "../modules";
import { ADMIN_TOOLS } from "./admin";
import { CALENDAR } from "./calendar";
import { DASHBOARD } from "./dashboard";
import { HEALTH } from "./health";
import { IDEAS } from "./ideas";
import { OBJECTIVES } from "./objectives";
import { POKER } from "./poker";
import { RETROS } from "./retros";
import { STANDUP } from "./standup";
import { HOLIDAYS } from "./holidays";
import { SPRINTS } from "./sprints";
import type { Tool } from "./kit";
import { PLAN_ADMIN } from "./planadmin";
import { PLAN_EDIT } from "./planedit";
import { PLAN_LOGS } from "./planlogs";
import { PLAN_NOTES } from "./plannotes";
import { grantsOf } from "../privs";
import { PLANS } from "./plans";
import { PLAN_VIEWS } from "./planviews";
import { TEAM_TOOLS } from "./team";
import { TRACKER_TOOLS } from "./tracker";
import { WHOAMI } from "./whoami";

const RANK: Record<Role, number> = { member: 0, pm: 1, admin: 2 };

/** Every tool, in the order tools/list gives them. */
export const TOOLS: readonly Tool[] = [WHOAMI, ...CALENDAR, ...HOLIDAYS, ...SPRINTS, ...PLANS, ...PLAN_VIEWS, ...PLAN_EDIT, ...PLAN_ADMIN, ...PLAN_NOTES, ...PLAN_LOGS, ...TRACKER_TOOLS, ...TEAM_TOOLS,
  ...STANDUP, ...OBJECTIVES, ...HEALTH, ...IDEAS, ...RETROS, ...POKER, ...DASHBOARD, ...ADMIN_TOOLS];

/** The tools `me` may use now: their role, and the modules that are on and open to them. */
export function toolsFor(con: Database, me: Person): Tool[] {
  const grants = grantsOf(con, me.id), allowed = (t: Tool) => !!t.priv && grants.some(g => g.priv === t.priv);
  return TOOLS.filter(t => (RANK[me.role] >= RANK[t.role ?? "member"] || allowed(t))
    && (!t.module || (moduleOn(con, t.module) && mayView(con, me, t.module) && (!t.writes || t.viewerWrites || allowed(t) || mayChange(con, me, t.module))))
    && (!t.offered || t.offered(con)));
}

/** A tool's definition as MCP lists it. */
export const toolJson = (t: Tool) => ({
  name: t.name, title: t.title, description: t.description, inputSchema: t.input,
  annotations: { title: t.title, readOnlyHint: !t.writes, ...(t.writes ? { destructiveHint: !!t.destructive, idempotentHint: false } : {}), openWorldHint: false },
});

/** The arguments' problem, in words the model can act on, or null when they fit the schema. */
export function badArgs(t: Tool, a: Dict): string | null {
  const props = t.input.properties;
  for (const k of Object.keys(a)) if (!Object.hasOwn(props, k)) return `${t.name} has no argument ${k}`;
  for (const k of t.input.required ?? []) if (a[k] === undefined || a[k] === null) return `${k} is required`;
  for (const [k, s] of Object.entries(props)) {
    const v = a[k];
    if (v === undefined || v === null) continue;
    if (Array.isArray(s.enum) && !s.enum.includes(v)) return `${k} must be one of: ${s.enum.join(", ")}`;
    if (s.type === "integer" && !Number.isInteger(v)) return `${k} must be a whole number`;
    if (s.type === "string" && typeof v !== "string") return `${k} must be text`;
    if (s.type === "boolean" && typeof v !== "boolean") return `${k} must be true or false`;
    if (typeof s.pattern === "string" && typeof v === "string" && !new RegExp(s.pattern).test(v)) return `${k} must be ${String(s.description ?? s.pattern)}`;
  }
  return null;
}

