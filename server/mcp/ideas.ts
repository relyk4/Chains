// Ideas tools (#722): list ideas, add one, change its status or fields, vote for it as yourself, and promote it to a
// plan's task or feature, through /api/ideas as the token's owner. Offered while Ideas is on and open to them (#429).
import type { Dict, JsonVal } from "../compat";
import { call, pick, type Ctx, type Tool } from "./kit";
import { findItem, isOut, openPlan, PLAN, plural } from "./planread";

const M = "ideas";
const IDEA = { type: "string", description: "the idea, by title (or part of it) or id" };
const idea = (i: JsonVal) => ({ id: i.id, title: i.title, ...(i.description ? { description: i.description } : {}), status: i.status, votes: i.votes, voted: i.voted,
  ...(i.team ? { team: i.team } : {}), by: i.by_name, ...(i.asked_by ? { asked_by: i.asked_by } : {}), ...(i.horizon ? { horizon: i.horizon } : {}),
  ...(i.value ? { value: i.value } : {}), ...(i.effort ? { effort: i.effort } : {}), ...(i.promoted ? { in_plan: i.promoted.plan_name } : {}) });
async function ideaOf(ctx: Ctx, ref: unknown): Promise<JsonVal> {
  const r = await call(ctx, "GET", "/api/ideas"); if (isOut(r)) return r;
  return pick(r.ideas as JsonVal[], ref, ["title"], "idea");
}
const STATUS = { type: "string", enum: ["new", "considering", "planned", "declined"] };

export const IDEAS: Tool[] = [
  {
    name: "team_ideas", title: "Ideas", module: M,
    description: "The ideas of your teams and everyone's, most votes first: title, status, votes, who asked, and the plan it went into.",
    input: { type: "object", properties: { status: STATUS, team_id: { type: "integer" } }, additionalProperties: false },
    covers: ["GET / POST /api/ideas"],
    async run(ctx, a) {
      const r = await call(ctx, "GET", `/api/ideas${a.team_id === undefined ? "" : `?team=${String(a.team_id)}`}`); if (isOut(r)) return r;
      const list = (r.ideas as JsonVal[]).filter(i => a.status === undefined || i.status === a.status);
      return { summary: `${plural(list.length, "idea")}.`, data: { ideas: list.map(idea) } };
    },
  },
  {
    name: "team_add_idea", title: "Add an idea", module: M, writes: true, description: "Add an idea for your team, as yourself.",
    input: { type: "object", properties: { title: { type: "string" }, description: { type: "string" }, asked_by: { type: "string", description: "who asked for it, if not you" } },
      required: ["title"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const r = await call(ctx, "POST", "/api/ideas", { ...a }); if (isOut(r)) return r;
      return { summary: "Idea added.", data: { idea: idea(r) } };
    },
  },
  {
    name: "team_change_idea", title: "Change an idea", module: M, writes: true,
    description: "Change an idea's status (new, considering, planned, declined), title, description, horizon (now, next, later), value or effort (1 to 5). Who added it, the team's PM or an admin.",
    input: { type: "object", properties: { idea: IDEA, status: STATUS, title: { type: "string" }, description: { type: "string" }, horizon: { type: "string", enum: ["now", "next", "later"] },
      value: { type: "integer" }, effort: { type: "integer" } }, required: ["idea"], additionalProperties: false },
    covers: ["PATCH / DELETE /api/ideas/{id}"],
    async run(ctx, a) {
      const i = await ideaOf(ctx, a.idea); if (isOut(i)) return i;
      const body: Dict = Object.fromEntries(["status", "title", "description", "horizon", "value", "effort"].filter(k => a[k] !== undefined).map(k => [k, a[k]]));
      const r = await call(ctx, "PATCH", `/api/ideas/${String(i.id)}`, body); if (isOut(r)) return r;
      return { summary: "Idea changed.", data: { idea: idea(r) } };
    },
  },
  {
    name: "team_vote_idea", title: "Vote for an idea", module: M, writes: true, description: "Vote for an idea as yourself, or take your vote back.",
    input: { type: "object", properties: { idea: IDEA, on: { type: "boolean", description: "false takes your vote back (default true)" } }, required: ["idea"], additionalProperties: false },
    covers: ["POST /api/ideas/{id}/vote"],
    async run(ctx, a) {
      const i = await ideaOf(ctx, a.idea); if (isOut(i)) return i;
      const r = await call(ctx, "POST", `/api/ideas/${String(i.id)}/vote`, { on: a.on !== false }); if (isOut(r)) return r;
      return { summary: `${a.on === false ? "Vote taken back" : "Voted"}; ${plural(r.votes as number, "vote")} now.`, data: { idea: idea(r) } };
    },
  },
  {
    name: "team_promote_idea", title: "Put an idea in a plan", module: M, writes: true,
    description: "Add an idea to a plan as a task under a feature, or a feature under an objective, named after the idea; the idea becomes planned.",
    input: { type: "object", properties: { idea: IDEA, plan: PLAN, under: { type: "string", description: "the feature (for a task) or objective (for a feature), by number or name" },
      type: { type: "string", enum: ["task", "feature"], description: "default task" } }, required: ["idea", "plan", "under"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const i = await ideaOf(ctx, a.idea); if (isOut(i)) return i;
      const o = await openPlan(ctx, { plan: a.plan }); if (isOut(o)) return o;
      const p = findItem(o, a.under); if (isOut(p)) return p;
      const r = await call(ctx, "POST", `/api/ideas/${String(i.id)}/promote`, { plan: o.id, type: a.type === "feature" ? "feat" : "task", parent: p.id }); if (isOut(r)) return r;
      return { summary: "The idea is in the plan now, and planned.", data: { idea: idea(r) } };
    },
  },
];
