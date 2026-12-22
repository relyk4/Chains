// Administration tools (#721): the modules (which are on, their options and who may use them; turning one on or off),
// the audit log, and what integrations are connected. Each calls the /api route the page does as the token's owner,
// so only an admin changes a module or reads the audit log. Access tokens itself can't be switched from a token, and
// integration settings need the integrations admin token, which no tool takes (epic decision 12).
import type { Dict, JsonVal } from "../compat";
import { CFG } from "../config";
import { refusal, type Ctx, type Out, type Tool } from "./kit";
import { at, isOut, plural } from "./planread";

const MODULE = { type: "string", description: "the module, by name or id (calendar, poker, retros, objectives, decisions, raid, reports, roadmap, standup, health, ideas)" };

async function get(ctx: Ctx, method: string, path: string, body?: Dict): Promise<JsonVal> {
  const r = await ctx.api(method, path, body);
  return r.status >= 400 ? refusal(r) : r.body;
}
/** The module `ref` names; Access tokens is refused here, before the API refuses it. */
async function moduleOf(ctx: Ctx, ref: unknown): Promise<JsonVal> {
  const l = await get(ctx, "GET", "/api/modules"); if (isOut(l)) return l;
  const low = String(ref).trim().toLowerCase(), ms = l as JsonVal[];
  const m = ms.find(x => x.id === low || String(x.name).toLowerCase() === low) ?? (ms.filter(x => String(x.name).toLowerCase().includes(low)).length === 1 ? ms.find(x => String(x.name).toLowerCase().includes(low)) : undefined);
  if (!m) return { summary: "No module by that name; admin_modules lists them.", error: true };
  if (m.id === "tokens") return { summary: "Access tokens can't be changed from a token; sign in to the page.", error: true };
  return m;
}
const moduleOut = (m: JsonVal) => ({ id: m.id, name: m.name, on: m.on, access: m.access, ...(m.needs ? { needs: m.needs } : {}), ...(m.options ? { options: m.options } : {}) });
async function patch(ctx: Ctx, m: JsonVal, body: Dict, said: string): Promise<Out> {
  const r = await get(ctx, "PATCH", `/api/modules/${String(m.id)}`, body); if (isOut(r)) return r;
  return { summary: said, data: { module: moduleOut(r) } };
}

export const ADMIN_TOOLS: Tool[] = [
  {
    name: "admin_modules", title: "Modules", description: "The server's modules: which are on, who may use each (everyone, everyone reads and PMs change, or PMs only), and the Calendar's options.",
    input: { type: "object", properties: {}, additionalProperties: false },
    covers: ["GET / PATCH /api/modules"],
    async run(ctx) {
      const l = await get(ctx, "GET", "/api/modules"); if (isOut(l)) return l;
      const ms = (l as JsonVal[]).map(moduleOut);
      return { summary: `${ms.filter(m => m.on).length} of ${ms.length} modules are on.`, data: { modules: ms } };
    },
  },
  {
    name: "admin_turn_on_module", title: "Turn a module on", role: "admin", writes: true, description: "Turn a module on for everyone it is open to.",
    input: { type: "object", properties: { module: MODULE }, required: ["module"], additionalProperties: false },
    covers: [],
    async run(ctx, a) { const m = await moduleOf(ctx, a.module); return isOut(m) ? m : patch(ctx, m, { on: true }, "Module on.") },
  },
  {
    name: "admin_turn_off_module", title: "Turn a module off", role: "admin", writes: true, destructive: true,
    description: "Turn a module off: it leaves everyone's page (its data stays, and comes back when it is turned on).",
    input: { type: "object", properties: { module: MODULE }, required: ["module"], additionalProperties: false },
    covers: [],
    async run(ctx, a) { const m = await moduleOf(ctx, a.module); return isOut(m) ? m : patch(ctx, m, { on: false }, "Module off.") },
  },
  {
    name: "admin_module_settings", title: "Module access and options", role: "admin", writes: true,
    description: "Who may use a module (all: everyone; view: everyone reads, PMs and admins change; pm: PMs and admins only), and the Calendar's options: half-day PTO, owner-out flags, weeks starting on Monday.",
    input: { type: "object", properties: { module: MODULE, access: { type: "string", enum: ["all", "view", "pm"] }, half_day_pto: { type: "boolean" }, owner_out: { type: "boolean" },
      week_monday: { type: "boolean" } }, required: ["module"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const m = await moduleOf(ctx, a.module); if (isOut(m)) return m;
      let last: Out | null = null;
      if (a.access !== undefined) { last = await patch(ctx, m, { access: a.access }, "Saved."); if (last.error) return last }
      const options = Object.fromEntries(["half_day_pto", "owner_out", "week_monday"].filter(k => a[k] !== undefined).map(k => [k, a[k]]));
      if (Object.keys(options).length) last = await patch(ctx, m, { options }, "Saved.");
      return last ?? { summary: "Nothing to change.", error: true };
    },
  },
  {
    name: "admin_audit", title: "Audit log", role: "admin",
    description: "The admin audit log, newest first: module, role, team, plan access, owner and token changes, with who made each (and through which token). Narrow it by kind (module, role, person_team, team_add, team_delete, plan_access, plan_owner, token_add…).",
    input: { type: "object", properties: { action: { type: "string", description: "only this kind of change" }, since: { type: "string", description: "only on or after this day, YYYY-MM-DD" },
      limit: { type: "integer", description: "how many at most (default 50, at most 200)" }, offset: { type: "integer" } }, additionalProperties: false },
    covers: ["GET /api/audit"],
    async run(ctx, a) {
      const qs = [`limit=${String(Math.min(200, Math.max(1, (a.limit as number | undefined) ?? 50)))}`, a.offset === undefined ? "" : `offset=${String(a.offset)}`,
        a.action === undefined ? "" : `action=${encodeURIComponent(String(a.action))}`].filter(Boolean).join("&");
      const r = await get(ctx, "GET", `/api/audit?${qs}`); if (isOut(r)) return r;
      const since = typeof a.since === "string" ? Date.parse(`${a.since}T00:00:00Z`) / 1000 : null;
      const list = (r.entries as JsonVal[]).filter(e => since === null || e.at >= since);
      return { summary: `${plural(list.length, "entry", "entries")} of ${String(r.total)}.`,
        data: { entries: list.map(e => ({ at: at(e.at), who: e.who, action: e.action, target: e.target, before: e.before, after: e.after, ...(e.plan ? { plan: e.plan.name } : {}) })), total: r.total } };
    },
  },
  {
    name: "admin_integrations", title: "Integrations", offered: () => CFG.integrations, description: "Which trackers (Jira, GitLab, GitHub) are connected and on, whether they may write and create issues, and calendar sync and chat posts. Never a token.",
    input: { type: "object", properties: {}, additionalProperties: false },
    covers: ["GET /api/integrations"],
    async run(ctx) {
      const r = await get(ctx, "GET", "/api/integrations"); if (isOut(r)) return r;
      const items = ((r.items ?? []) as JsonVal[]).map(i => ({ kind: i.kind, enabled: i.enabled, base_url: i.base_url, can_write: i.can_write, can_create: i.can_create, has_token: i.has_token }));
      return { summary: `${items.filter(i => i.enabled).length} of ${items.length} trackers on.`,
        data: { enabled: r.enabled, trackers: items, ...(r.calendar ? { calendar_sync: { enabled: r.calendar.enabled, hosts: r.calendar.hosts } } : {}), ...(r.webhook ? { chat_posts: { enabled: r.webhook.enabled, host: r.webhook.host } } : {}) } };
    },
  },
];
