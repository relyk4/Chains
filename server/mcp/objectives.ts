// Objectives tools (#722): a team's objectives for a PI, sprint, quarter or year (its time level), adding, changing and
// deleting them with key results and links to plan items, confidence votes as yourself, opening and closing the vote,
// and the team's level, through /api/objectives as the token's owner. Offered while Objectives is on and open to the
// token's owner (#429); a member may vote while it is view-only for them, as in the page.
import { stateOf, type Stated } from "../../shared/sprintstate";
import { today } from "../../shared/dates";
import type { Dict, JsonVal } from "../compat";
import { CFG } from "../config";
import { call, pick, type Ctx, type Out, type Tool } from "./kit";
import { findItem, isOut, openPlan, plural } from "./planread";

const M = "objectives";
const PERIOD = { type: "string", description: "which: a PI or sprint by name, a quarter (2026-Q3) or a year (2026); default the current one at your team's level" };
const TEAM = { team_id: { type: "integer", description: "another team's id; default yours" } };
const OBJ = { type: "string", description: "the objective, by title (or part of it) or id" };
const FIELDS = {
  title: { type: "string" }, planned_bv: { type: "integer", description: "planned business value, 1 to 10" }, actual_bv: { type: "integer", description: "actual business value, 0 to 10" },
  stretch: { type: "boolean", description: "a stretch objective (not committed)" },
  key_results: { type: "string", description: "key results, \"name: current/target\" separated by semicolons (replaces them)" },
  links: { type: "string", description: "plan items it covers, \"plan name: item number\" separated by semicolons (replaces them)" },
};

/** The period key the API takes for a's team and a.period: pi:<id>, sprint:<id>, quarter:YYYY-Qn or year:YYYY. */
async function periodOf(ctx: Ctx, a: Dict): Promise<{ team: number; key: string } | Out> {
  const team = (a.team_id as number | undefined) ?? ctx.me.team_id;
  if (team === null) return { summary: "You're on no team; give team_id.", error: true };
  const p = typeof a.period === "string" ? a.period.trim() : "", day = today(CFG.timezone);
  if (/^\d{4}-Q[1-4]$/i.test(p)) return { team, key: `quarter:${p.toUpperCase()}` };
  if (/^\d{4}$/.test(p)) return { team, key: `year:${p}` };
  if (/^(pi|sprint|quarter|year):/.test(p)) return { team, key: p };
  const sp = await call(ctx, "GET", `/api/sprints?team=${team}`); if (isOut(sp)) return sp;
  const pis = (sp.pis ?? []) as JsonVal[], sprints = sp.sprints as JsonVal[];
  if (p) {
    const hit = [...pis.map(x => ({ ...x, k: `pi:${String(x.id)}` })), ...sprints.map(x => ({ ...x, k: `sprint:${String(x.id)}` }))];
    const x = pick(hit, p, ["name"], "PI or sprint"); return isOut(x) ? x : { team, key: x.k as string };
  }
  const lv = await call(ctx, "GET", `/api/objectives/level?team=${team}`); if (isOut(lv)) return lv;
  const level = lv.level as string, now = (xs: JsonVal[]) => xs.find(x => x.start && stateOf(x as Stated, day) === "active") ?? xs.find(x => x.start && stateOf(x as Stated, day) === "planned");
  if (level === "quarter") return { team, key: `quarter:${day.slice(0, 4)}-Q${Math.ceil(+day.slice(5, 7) / 3)}` };
  if (level === "year") return { team, key: `year:${day.slice(0, 4)}` };
  const cur = now(level === "sprint" ? sprints : pis);
  return cur ? { team, key: `${level}:${String(cur.id)}` } : { summary: `Your team has no ${level === "sprint" ? "sprint" : "PI"} now or to come; name a period.`, error: true };
}
async function section(ctx: Ctx, a: Dict): Promise<JsonVal> {
  const p = await periodOf(ctx, a); if (isOut(p)) return p;
  const s = await call(ctx, "GET", `/api/objectives?team=${p.team}&period=${encodeURIComponent(p.key)}`); if (isOut(s)) return s;
  return { ...s, team_id: p.team, period: p.key };
}
const objOut = (o: JsonVal) => ({ id: o.id, title: o.title, ...(o.stretch ? { stretch: true } : {}), planned_bv: o.planned_bv, ...(o.actual_bv !== null ? { actual_bv: o.actual_bv } : {}),
  key_results: o.key_results, items: (o.items as JsonVal[]).map(i => ({ plan: i.plan_name, item: i.name })) });

/** key_results and links from the tool's words. */
async function bodyOf(ctx: Ctx, a: Dict): Promise<Dict | Out> {
  const b: Dict = Object.fromEntries(["title", "planned_bv", "actual_bv", "stretch"].filter(k => a[k] !== undefined).map(k => [k, a[k]]));
  if (typeof a.key_results === "string") {
    const krs: Dict[] = [];
    for (const part of a.key_results.split(";").map(s => s.trim()).filter(Boolean)) {
      const m = /^(.+?):\s*([\d.]+)\s*\/\s*([\d.]+)$/.exec(part);
      if (!m) return { summary: "Each key result is \"name: current/target\".", error: true };
      krs.push({ name: m[1]!.trim(), current: Number(m[2]), target: Number(m[3]) });
    }
    b.key_results = krs;
  }
  if (typeof a.links === "string") {
    const items: Dict[] = [];
    for (const part of a.links.split(";").map(s => s.trim()).filter(Boolean)) {
      const i = part.lastIndexOf(":");
      if (i < 0) return { summary: "Each link is \"plan name: item number\".", error: true };
      const o = await openPlan(ctx, { plan: part.slice(0, i).trim() }); if (isOut(o)) return o;
      const it = findItem(o, part.slice(i + 1).trim()); if (isOut(it)) return it;
      items.push({ plan: o.id, item: it.id });
    }
    b.items = items;
  }
  return b;
}

export const OBJECTIVES: Tool[] = [
  {
    name: "team_objectives", title: "Objectives", module: M,
    description: "Your team's objectives for a period: title, committed or stretch, planned and actual business value, key results and linked plan items; the predictability and the confidence vote.",
    input: { type: "object", properties: { period: PERIOD, ...TEAM }, additionalProperties: false },
    covers: ["GET /api/objectives", "GET / PUT /api/objectives/level"],
    async run(ctx, a) {
      const s = await section(ctx, a); if (isOut(s)) return s;
      const os = s.objectives as JsonVal[], v = s.vote;
      return { summary: `${plural(os.length, "objective")} for ${String(s.name ?? s.period)}.`,
        data: { period: s.name ?? s.period, objectives: os.map(objOut), predictability: s.predictability, vote: v && { open: v.open, count: v.count, average: v.average, mine: v.mine } } };
    },
  },
  {
    name: "team_add_objective", title: "Add an objective", module: M, role: "pm", writes: true,
    description: "Add an objective to your team's period (the team's PM or an admin), with key results and links to plan items if you like.",
    input: { type: "object", properties: { ...FIELDS, period: PERIOD, ...TEAM }, required: ["title", "planned_bv"], additionalProperties: false },
    covers: ["POST /api/objectives"],
    async run(ctx, a) {
      const p = await periodOf(ctx, a); if (isOut(p)) return p;
      const b = await bodyOf(ctx, a); if (isOut(b)) return b;
      const r = await call(ctx, "POST", "/api/objectives", p.key.startsWith("pi:") ? { ...b, pi_id: Number(p.key.slice(3)) } : { ...b, team_id: p.team, period: p.key }); if (isOut(r)) return r;
      return { summary: "Objective added.", data: { objective: objOut(r) } };
    },
  },
  {
    name: "team_change_objective", title: "Change an objective", module: M, role: "pm", writes: true,
    description: "Change an objective's title, business value, stretch, key results or linked plan items (the team's PM or an admin).",
    input: { type: "object", properties: { objective: OBJ, ...FIELDS, period: PERIOD, ...TEAM }, required: ["objective"], additionalProperties: false },
    covers: ["GET / PATCH / DELETE /api/objectives/{id}"],
    async run(ctx, a) {
      const s = await section(ctx, a); if (isOut(s)) return s;
      const o = pick(s.objectives as JsonVal[], a.objective, ["title"], "objective"); if (isOut(o)) return o;
      const b = await bodyOf(ctx, a); if (isOut(b)) return b;
      const r = await call(ctx, "PATCH", `/api/objectives/${String(o.id)}`, { ...b, rev: o.rev }); if (isOut(r)) return r;
      return { summary: "Objective changed.", data: { objective: objOut(r) } };
    },
  },
  {
    name: "team_delete_objective", title: "Delete an objective", module: M, role: "pm", writes: true, destructive: true, description: "Delete an objective (the team's PM or an admin).",
    input: { type: "object", properties: { objective: OBJ, period: PERIOD, ...TEAM }, required: ["objective"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const s = await section(ctx, a); if (isOut(s)) return s;
      const o = pick(s.objectives as JsonVal[], a.objective, ["title"], "objective"); if (isOut(o)) return o;
      const r = await call(ctx, "DELETE", `/api/objectives/${String(o.id)}`, { rev: o.rev }); if (isOut(r)) return r;
      return { summary: "Objective deleted." };
    },
  },
  {
    name: "team_confidence_vote", title: "Confidence vote", module: M, writes: true, viewerWrites: true,
    description: "Your confidence vote on your team's objectives for a period: 1 (no confidence) to 5, with a reason kept for a 1 or 2; 0 takes your vote back.",
    input: { type: "object", properties: { value: { type: "integer", description: "1 to 5, or 0 to take it back" }, reason: { type: "string" }, period: PERIOD, ...TEAM }, required: ["value"], additionalProperties: false },
    covers: ["PUT / PATCH /api/objectives/vote"],
    async run(ctx, a) {
      const p = await periodOf(ctx, a); if (isOut(p)) return p;
      const at = p.key.startsWith("pi:") ? { pi_id: Number(p.key.slice(3)) } : { team_id: p.team, period: p.key };
      const r = await call(ctx, "PUT", "/api/objectives/vote", { ...at, value: a.value === 0 ? null : a.value, ...(a.reason === undefined ? {} : { reason: a.reason }) }); if (isOut(r)) return r;
      return { summary: a.value === 0 ? "Vote taken back." : "Voted.", data: { vote: { count: r.vote.count, average: r.vote.average, mine: r.vote.mine } } };
    },
  },
  {
    name: "team_confidence_voting", title: "Open or close the confidence vote", module: M, writes: true, role: "pm",
    description: "Close the confidence vote on a period's objectives, or open it again.",
    input: { type: "object", properties: { open: { type: "boolean" }, period: PERIOD, ...TEAM }, required: ["open"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const p = await periodOf(ctx, a); if (isOut(p)) return p;
      const at = p.key.startsWith("pi:") ? { pi_id: Number(p.key.slice(3)) } : { team_id: p.team, period: p.key };
      const r = await call(ctx, "PATCH", "/api/objectives/vote", { ...at, open: a.open }); if (isOut(r)) return r;
      return { summary: a.open ? "The vote is open." : "The vote is closed." };
    },
  },
  {
    name: "team_objective_level", title: "Objectives' time level", module: M, writes: true, role: "pm",
    description: "Set the time level your team sets objectives at: pi, sprint, quarter or year (objectives at other levels stay, hidden).",
    input: { type: "object", properties: { level: { type: "string", enum: ["pi", "sprint", "quarter", "year"] }, ...TEAM }, required: ["level"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const r = await call(ctx, "PUT", "/api/objectives/level", { team_id: a.team_id ?? ctx.me.team_id, level: a.level }); if (isOut(r)) return r;
      return { summary: `Objectives are set per ${String(a.level)} now.` };
    },
  },
];
