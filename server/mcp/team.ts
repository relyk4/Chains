// People and team tools (#721): find people, change their name, team, capacity or role, add someone (built-in sign-in,
// without a password: an admin or their PM sets a temporary one in the page), teams and their settings, and a team's
// change history. Each calls the /api route the page does as the token's owner, so a PM reaches only their own team,
// and every change is in History and the audit log under the person with the token named (#708).
import type { Dict, JsonVal } from "../compat";
import { CFG } from "../config";
import { refusal, type Ctx, type Out, type Tool } from "./kit";
import { at, isOut, more, page, PAGE, plural } from "./planread";

const PERSON = { type: "string", description: "the person, by name, sign-in id or id" };
const TEAM = { type: "string", description: "the team, by name or id" };

async function get(ctx: Ctx, method: string, path: string, body?: Dict): Promise<JsonVal> {
  const r = await ctx.api(method, path, body);
  return r.status >= 400 ? refusal(r) : r.body;
}
/** The one entry of `list` that `ref` names: its id, a key exactly (any case), else the one that contains it. */
function one(list: JsonVal[], ref: unknown, keys: string[], what: string): JsonVal {
  const low = String(ref).trim().toLowerCase(), has = (x: JsonVal, f: (s: string) => boolean) => keys.some(k => f(String(x[k] ?? "").toLowerCase()));
  const hit = list.filter(x => String(x.id) === low || has(x, s => s === low)), near = hit.length ? hit : list.filter(x => has(x, s => s.includes(low)));
  if (near.length === 1) return near[0];
  return { summary: near.length ? `${near.length} ${what}s match that; name one exactly.` : `No ${what} by that name.`, data: { matches: near.slice(0, 20).map(x => ({ id: x.id, name: x.name })) }, error: true };
}
const personOf = async (ctx: Ctx, ref: unknown) => { const l = await get(ctx, "GET", "/api/people"); return isOut(l) ? l : one(l as JsonVal[], ref, ["name", "login"], "person") };
const teamOf = async (ctx: Ctx, ref: unknown) => { const l = await get(ctx, "GET", "/api/teams"); return isOut(l) ? l : one(l as JsonVal[], ref, ["name"], "team") };
const personOut = (p: JsonVal, teams: Map<number, string>) => ({ id: p.id, login: p.login, name: p.name, team: p.team_id === null ? null : teams.get(p.team_id) ?? p.team_id, role: p.role,
  ...(p.capacity_pct !== undefined ? { capacity_pct: p.capacity_pct } : {}), ...(p.has_password === false ? { can_sign_in: false } : {}), ...(p.last_seen ? { last_seen: at(p.last_seen) } : {}) });
const teamNames = async (ctx: Ctx) => { const t = await ctx.api("GET", "/api/teams"); return new Map<number, string>(t.status === 200 ? (t.body as JsonVal[]).map(x => [x.id, x.name]) : []) };

/** PATCH a person with their current rev; the reply in short. */
async function patchPerson(ctx: Ctx, ref: unknown, body: Dict, said: string): Promise<Out> {
  const p = await personOf(ctx, ref); if (isOut(p)) return p;
  const r = await get(ctx, "PATCH", `/api/people/${String(p.id)}`, { ...body, rev: p.rev }); if (isOut(r)) return r;
  return { summary: said, data: { person: personOut(r, await teamNames(ctx)) } };
}

export const TEAM_TOOLS: Tool[] = [
  {
    name: "team_people", title: "Find people", description: "The people you may see: sign-in id, name, team, role and capacity; narrowed by words in their name or sign-in id, or a team.",
    input: { type: "object", properties: { query: { type: "string" }, team: TEAM, ...PAGE }, additionalProperties: false },
    covers: ["GET /api/people"],
    async run(ctx, a) {
      const l = await get(ctx, "GET", "/api/people"); if (isOut(l)) return l;
      const teams = await teamNames(ctx), low = typeof a.query === "string" ? a.query.toLowerCase() : null;
      let team: number | null | undefined;
      if (a.team !== undefined) { const t = await teamOf(ctx, a.team); if (isOut(t)) return t; team = t.id as number }
      const list = (l as JsonVal[]).filter(p => (low === null || `${String(p.name)} ${String(p.login)}`.toLowerCase().includes(low)) && (team === undefined || p.team_id === team));
      const pg = page(list, a);
      return { summary: `${plural(pg.total, "person", "people")}.${more(pg)}`, data: { people: pg.rows.map(p => personOut(p, teams)), ...(pg.next_offset === undefined ? {} : { next_offset: pg.next_offset }) } };
    },
  },
  {
    name: "team_change_person", title: "Change a person", role: "pm", writes: true,
    description: "Change someone's name, team (\"none\" for no team), capacity percentage, or whether they count toward the team's capacity totals. A PM may change only their own team's people.",
    input: { type: "object", properties: { person: PERSON, name: { type: "string" }, team: TEAM, capacity_pct: { type: "integer", description: "1 to 100" },
      counted: { type: "boolean", description: "counts toward the team's sprint capacity totals" } }, required: ["person"], additionalProperties: false },
    covers: ["PATCH /api/people/{id}"],
    async run(ctx, a) {
      const body: Dict = {};
      if (a.name !== undefined) body.name = a.name;
      if (a.capacity_pct !== undefined) body.capacity_pct = a.capacity_pct;
      if (a.counted !== undefined) body.cap_counted = a.counted;
      if (a.team !== undefined) {
        if (String(a.team).trim().toLowerCase() === "none") body.team_id = null;
        else { const t = await teamOf(ctx, a.team); if (isOut(t)) return t; body.team_id = t.id }
      }
      return Object.keys(body).length ? patchPerson(ctx, a.person, body, "Saved.") : { summary: "Nothing to change.", error: true };
    },
  },
  {
    name: "team_set_role", title: "Change someone's role", role: "pm", writes: true, destructive: true,
    description: "Make someone a member, a PM or an admin, as your own role allows.",
    input: { type: "object", properties: { person: PERSON, role: { type: "string", enum: ["member", "pm", "admin"] } }, required: ["person", "role"], additionalProperties: false },
    covers: [],
    run: (ctx, a) => patchPerson(ctx, a.person, { role: a.role }, `They are now ${a.role === "admin" ? "an admin" : a.role === "pm" ? "a PM" : "a member"}.`),
  },
  {
    name: "team_add_person", title: "Add someone", role: "pm", writes: true,
    description: "Add someone who signs in with a username and password. They can't sign in until an admin or their PM sets a temporary password for them in People & teams: a token never sets passwords.",
    input: { type: "object", properties: { login: { type: "string", description: "their username" }, name: { type: "string" }, team: { ...TEAM, description: "their team (admins; a PM's new person joins the PM's team)" },
      role: { type: "string", enum: ["member", "pm", "admin"], description: "admins only; default member" } }, required: ["login"], additionalProperties: false },
    covers: ["POST /api/people"],
    offered: () => CFG.local,
    async run(ctx, a) {
      const body: Dict = { login: a.login, ...(a.name === undefined ? {} : { name: a.name }), ...(a.role === undefined ? {} : { role: a.role }) };
      if (a.team !== undefined) { const t = await teamOf(ctx, a.team); if (isOut(t)) return t; body.team_id = t.id }
      const r = await get(ctx, "POST", "/api/people", body); if (isOut(r)) return r;
      return { summary: "Added. They can sign in once an admin or their PM sets a temporary password in People & teams.", data: { person: personOut(r, await teamNames(ctx)) } };
    },
  },
  {
    name: "team_list", title: "Teams", description: "The teams, with how many people each has and whether its members come from a sign-in group.",
    input: { type: "object", properties: {}, additionalProperties: false },
    covers: ["GET / POST /api/teams"],
    async run(ctx) {
      const l = await get(ctx, "GET", "/api/teams"); if (isOut(l)) return l;
      return { summary: `${plural((l as unknown[]).length, "team")}.`, data: { teams: (l as JsonVal[]).map(t => ({ id: t.id, name: t.name, size: t.size, ...(t.follows ? { follows_group: t.group } : {}) })) } };
    },
  },
  {
    name: "team_add", title: "Add a team", role: "admin", writes: true, description: "Add a team.",
    input: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false },
    covers: [],
    async run(ctx, a) { const r = await get(ctx, "POST", "/api/teams", { name: a.name }); return isOut(r) ? r : { summary: "Team added.", data: { team: { id: r.id, name: r.name } } } },
  },
  {
    name: "team_rename", title: "Rename a team", role: "pm", writes: true, description: "Rename a team (its PM or an admin).",
    input: { type: "object", properties: { team: TEAM, name: { type: "string" } }, required: ["team", "name"], additionalProperties: false },
    covers: ["PATCH / DELETE /api/teams/{id}"],
    async run(ctx, a) {
      const t = await teamOf(ctx, a.team); if (isOut(t)) return t;
      const r = await get(ctx, "PATCH", `/api/teams/${String(t.id)}`, { name: a.name, rev: t.rev }); return isOut(r) ? r : { summary: "Team renamed." };
    },
  },
  {
    name: "team_delete", title: "Delete a team", role: "admin", writes: true, destructive: true, description: "Delete a team; its people and plans are left with no team.",
    input: { type: "object", properties: { team: TEAM }, required: ["team"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const t = await teamOf(ctx, a.team); if (isOut(t)) return t;
      const r = await get(ctx, "DELETE", `/api/teams/${String(t.id)}`, { rev: t.rev }); return isOut(r) ? r : { summary: "Team deleted; its people and plans have no team now." };
    },
  },
  {
    name: "team_settings", title: "People & teams settings", description: "Who People & teams lists: people inactive for how many days are hidden, and whether only people mapped to a team show.",
    input: { type: "object", properties: {}, additionalProperties: false },
    covers: ["GET / PATCH /api/teams/settings"],
    async run(ctx) { const r = await get(ctx, "GET", "/api/teams/settings"); return isOut(r) ? r : { summary: "People & teams settings.", data: { inactive_days: r.inactive_days, mapped_only: r.mapped_only } } },
  },
  {
    name: "team_change_settings", title: "Change People & teams settings", role: "admin", writes: true,
    description: "Hide people inactive for this many days (0: never), or show only people mapped to a team.",
    input: { type: "object", properties: { inactive_days: { type: "integer", description: "0 to 3650" }, mapped_only: { type: "boolean" } }, additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const body = Object.fromEntries(["inactive_days", "mapped_only"].filter(k => a[k] !== undefined).map(k => [k, a[k]]));
      const r = await get(ctx, "PATCH", "/api/teams/settings", body); return isOut(r) ? r : { summary: "Saved.", data: { inactive_days: r.inactive_days, mapped_only: r.mapped_only } };
    },
  },
  {
    name: "team_history", title: "Team history", role: "pm",
    description: "What changed in a team (people, sprints, capacity, time off, holidays and more), newest first, with who made each change; a PM sees their own team's.",
    input: { type: "object", properties: { team: { ...TEAM, description: "the team (default every team you may see)" }, since: { type: "string", description: "only changes on or after this day, YYYY-MM-DD" },
      by: { type: "string", description: "only changes by this person (part of their name)" }, limit: { type: "integer", description: "how many at most (default 50, at most 500)" } }, additionalProperties: false },
    covers: ["GET /api/team/history"],
    async run(ctx, a) {
      // A PM's own team unless named; an admin's left out is every team's.
      let team = ctx.me.role === "admin" || ctx.me.team_id === null ? "" : `&team=${ctx.me.team_id}`;
      if (a.team !== undefined) { const t = await teamOf(ctx, a.team); if (isOut(t)) return t; team = `&team=${String(t.id)}` }
      const lim = Math.min(500, Math.max(1, (a.limit as number | undefined) ?? 50));
      const r = await get(ctx, "GET", `/api/team/history?limit=500${team}`); if (isOut(r)) return r;
      const since = typeof a.since === "string" ? Date.parse(`${a.since}T00:00:00Z`) / 1000 : null, by = typeof a.by === "string" ? a.by.toLowerCase() : null;
      const list = (r as JsonVal[]).filter(c => (since === null || c.at >= since) && (by === null || String(c.by).toLowerCase().includes(by))).slice(0, lim);
      return { summary: `${plural(list.length, "change")}.`, data: { changes: list.map(c => ({ at: at(c.at), by: c.by, kind: c.kind, summary: c.summary })) } };
    },
  },
];
