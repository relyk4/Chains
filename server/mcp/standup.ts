// Standup tools (#722): a day's check-ins, writing or changing your own (always the token's owner: the route writes the
// caller's row), past check-ins, and a blocker turned into an issue in a plan's Risks & issues. Offered while Standup
// is on and open to the token's owner (#429).
import { today } from "../../shared/dates";
import type { Dict, JsonVal } from "../compat";
import { CFG } from "../config";
import { call, DAY, type Ctx, type Tool } from "./kit";
import { isOut, openPlan, PLAN, plural } from "./planread";

const M = "standup";
const TEAM = { team_id: { type: "integer", description: "another team's id you can see; default yours" } };
const entry = (e: JsonVal) => ({ name: e.name, day: e.day, yesterday: e.yesterday, today: e.today, ...(e.mood ? { mood: e.mood } : {}),
  blockers: (e.blockers as JsonVal[]).map(b => ({ text: b.text, ...(b.raid ? { issue_in: b.raid.plan_name } : {}) })) });
/** Your own check-in for `day`, if any. */
async function mine(ctx: Ctx, day: string): Promise<JsonVal> {
  const r = await call(ctx, "GET", `/api/standups?day=${day}`); if (isOut(r)) return r;
  return (r.entries as JsonVal[]).find(e => e.mine) ?? null;
}

export const STANDUP: Tool[] = [
  {
    name: "team_standups", title: "Standup check-ins", module: M,
    description: "A day's standup check-ins of your team: what each person did, will do, their mood and blockers; and who hasn't checked in yet.",
    input: { type: "object", properties: { day: { ...DAY, description: "the day (default today)" }, ...TEAM }, additionalProperties: false },
    covers: ["GET /api/standups"],
    async run(ctx, a) {
      const qs = [a.day === undefined ? "" : `day=${String(a.day)}`, a.team_id === undefined ? "" : `team=${String(a.team_id)}`].filter(Boolean).join("&");
      const r = await call(ctx, "GET", `/api/standups${qs ? `?${qs}` : ""}`); if (isOut(r)) return r;
      const es = r.entries as JsonVal[];
      return { summary: `${plural(es.length, "check-in")} on ${String(r.day)}; ${plural((r.waiting as unknown[]).length, "person", "people")} still to check in.`,
        data: { day: r.day, team: r.team, entries: es.map(entry), waiting: (r.waiting as JsonVal[]).map(w => w.name ?? w) } };
    },
  },
  {
    name: "team_write_standup", title: "Post my standup", module: M, writes: true,
    description: "Write or change your own standup check-in: what you did, what you'll do, your mood (1 to 5) and blockers. Fields left out keep what you posted that day.",
    input: { type: "object", properties: { yesterday: { type: "string", description: "what you did" }, today: { type: "string", description: "what you'll do" },
      mood: { type: "integer", description: "1 (rough) to 5 (great)" }, blockers: { type: "string", description: "your blockers, one per line (\"none\" or \"\" clears them)" },
      day: { ...DAY, description: "the day (default today; up to 7 days back)" } }, additionalProperties: false },
    covers: ["PUT / DELETE /api/standups/{day}"],
    async run(ctx, a) {
      const day = (a.day as string | undefined) ?? today(CFG.timezone), was = await mine(ctx, day); if (isOut(was)) return was;
      let blockers = ((was?.blockers ?? []) as JsonVal[]).map(b => ({ id: b.id, text: b.text, plan: b.plan, links: b.links ?? [] })) as Dict[];
      if (typeof a.blockers === "string") {
        const lines = a.blockers.split("\n").map(s => s.trim()).filter(s => s && s.toLowerCase() !== "none");
        // A blocker kept word for word keeps its id, so an issue made from it stays linked.
        blockers = lines.map(text => blockers.find(b => b.text === text) ?? { text, plan: null, links: [] });
      }
      const body = { yesterday: a.yesterday ?? was?.yesterday ?? "", today: a.today ?? was?.today ?? "", mood: a.mood ?? was?.mood ?? null, blockers };
      const r = await call(ctx, "PUT", `/api/standups/${day}`, body); if (isOut(r)) return r;
      return { summary: `${was ? "Changed" : "Posted"} your check-in for ${day}.`, data: { entry: entry(r) } };
    },
  },
  {
    name: "team_delete_standup", title: "Delete my standup", module: M, writes: true, destructive: true,
    description: "Delete your own check-in for a day.",
    input: { type: "object", properties: { day: { ...DAY, description: "the day (default today)" } }, additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const day = (a.day as string | undefined) ?? today(CFG.timezone), r = await call(ctx, "DELETE", `/api/standups/${day}`); if (isOut(r)) return r;
      return { summary: `Deleted your check-in for ${day}.` };
    },
  },
  {
    name: "team_standup_history", title: "Past check-ins", module: M,
    description: "Past standup check-ins, newest first: one person's or the team's, over the last days (default 30, at most 90).",
    input: { type: "object", properties: { person_id: { type: "integer", description: "one person (default the whole team)" }, days: { type: "integer" }, ...TEAM }, additionalProperties: false },
    covers: ["GET /api/standups/history"],
    async run(ctx, a) {
      const qs = [a.person_id === undefined ? "" : `person=${String(a.person_id)}`, a.team_id === undefined ? "" : `team=${String(a.team_id)}`, a.days === undefined ? "" : `days=${String(a.days)}`].filter(Boolean).join("&");
      const r = await call(ctx, "GET", `/api/standups/history${qs ? `?${qs}` : ""}`); if (isOut(r)) return r;
      const es = r.entries as JsonVal[];
      return { summary: `${plural(es.length, "check-in")} since ${String(r.from)}.`, data: { from: r.from, entries: es.map(entry) } };
    },
  },
  {
    name: "team_standup_blocker_to_issue", title: "Make a blocker an issue", module: M, writes: true,
    description: "Turn a blocker from a check-in into an open issue in a plan's Risks & issues.",
    input: { type: "object", properties: { plan: PLAN, blocker: { type: "string", description: "the blocker's words (or part of them)" }, day: { ...DAY, description: "the check-in's day (default today)" },
      person_id: { type: "integer", description: "whose check-in (default yours)" } }, required: ["plan", "blocker"], additionalProperties: false },
    covers: ["POST /api/standups/{id}/blockers/{blocker}/raid"],
    async run(ctx, a) {
      const day = (a.day as string | undefined) ?? today(CFG.timezone), r = await call(ctx, "GET", `/api/standups?day=${day}`); if (isOut(r)) return r;
      const who = (a.person_id as number | undefined) ?? ctx.me.id, e = (r.entries as JsonVal[]).find(x => x.person_id === who);
      if (!e) return { summary: "No check-in that day.", error: true };
      const low = String(a.blocker).toLowerCase(), bs = (e.blockers as JsonVal[]).filter(b => String(b.text).toLowerCase().includes(low));
      if (bs.length !== 1) return { summary: bs.length ? "Several blockers match; give more of its words." : "No blocker with those words.", error: true };
      const o = await openPlan(ctx, { plan: a.plan }); if (isOut(o)) return o;
      const x = await call(ctx, "POST", `/api/standups/${String(e.id)}/blockers/${String(bs[0].id)}/raid`, { plan: o.id }); if (isOut(x)) return x;
      return { summary: "The blocker is an open issue in the plan's Risks & issues now." };
    },
  },
];
