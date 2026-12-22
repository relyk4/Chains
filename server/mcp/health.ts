// Health check tools (#722): a team's pulse rounds and their trend, opening and closing a round, the questions, and
// answering as yourself, through /api/pulse as the token's owner. Offered while Health check is on (it is off until an
// admin turns it on) and open to the token's owner (#429).
import type { Dict, JsonVal } from "../compat";
import { call, type Ctx, type Tool } from "./kit";
import { isOut, plural } from "./planread";

const M = "health";
const TEAM = { team_id: { type: "integer", description: "another team's id you can see; default yours" } };
const q = (a: Dict) => a.team_id === undefined ? "" : `?team=${String(a.team_id)}`;
const round = (r: JsonVal) => ({ id: r.id, name: r.name, ...(r.sprint ? { sprint: r.sprint } : {}), opened: new Date((r.created as number) * 1000).toISOString().slice(0, 10),
  ...(r.closed ? { closed: new Date((r.closed as number) * 1000).toISOString().slice(0, 10) } : {}), questions: r.questions, answers: r.answers, ...(r.mine ? { mine: r.mine } : {}),
  ...(r.scores ? { scores: r.scores } : {}) });
const pulse = (ctx: Ctx, a: Dict) => call(ctx, "GET", `/api/pulse${q(a)}`);

export const HEALTH: Tool[] = [
  {
    name: "team_health", title: "Health check", module: M,
    description: "Your team's health check: its questions, the open round (how many answered, your own answers) and the closed rounds with each question's average, newest first.",
    input: { type: "object", properties: TEAM, additionalProperties: false },
    covers: ["GET / POST /api/pulse"],
    async run(ctx, a) {
      const r = await pulse(ctx, a); if (isOut(r)) return r;
      return { summary: `${r.open ? "A round is open" : "No round is open"}; ${plural((r.rounds as unknown[]).length, "closed round")}.`,
        data: { team: r.team, questions: r.questions, open: r.open ? round(r.open) : null, rounds: (r.rounds as JsonVal[]).map(round) } };
    },
  },
  {
    name: "team_open_health_round", title: "Open a health round", module: M, writes: true, description: "Open a health-check round for your team, named or for a sprint.",
    input: { type: "object", properties: { name: { type: "string" }, sprint_id: { type: "integer", description: "a sprint's id (calendar_sprints), naming the round after it" }, ...TEAM },
      additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const team = a.team_id ?? ctx.me.team_id;
      const r = await call(ctx, "POST", "/api/pulse", a.sprint_id === undefined ? { name: a.name ?? "", team_id: team } : { sprint_id: a.sprint_id }); if (isOut(r)) return r;
      return { summary: "Round opened.", data: { open: r.open ? round(r.open) : null } };
    },
  },
  {
    name: "team_close_health_round", title: "Close the health round", module: M, writes: true, description: "Close your team's open health-check round (who opened it, the team's PM or an admin).",
    input: { type: "object", properties: TEAM, additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const p = await pulse(ctx, a); if (isOut(p)) return p;
      if (!p.open) return { summary: "No round is open.", error: true };
      const r = await call(ctx, "POST", `/api/pulse/${String(p.open.id)}/close`); if (isOut(r)) return r;
      const done = (r.rounds as JsonVal[])[0];
      return { summary: "Round closed.", data: { round: done ? round(done) : null } };
    },
  },
  {
    name: "team_set_health_questions", title: "Health check questions", module: M, role: "pm", writes: true,
    description: "Set your team's health-check questions (1 to 8, up to 120 characters each); later rounds ask them.",
    input: { type: "object", properties: { questions: { type: "string", description: "one question per line" }, ...TEAM }, required: ["questions"], additionalProperties: false },
    covers: ["PUT /api/pulse/questions"],
    async run(ctx, a) {
      const questions = String(a.questions).split("\n").map(s => s.trim()).filter(Boolean);
      const r = await call(ctx, "PUT", "/api/pulse/questions", { team_id: a.team_id ?? ctx.me.team_id, questions }); if (isOut(r)) return r;
      return { summary: `${plural(questions.length, "question")} set.`, data: { questions: r.questions } };
    },
  },
  {
    name: "team_answer_health", title: "Answer the health check", module: M, writes: true,
    description: "Answer the open health-check round as yourself: one score from 1 to 5 per question, in the questions' order.",
    input: { type: "object", properties: { scores: { type: "string", description: "comma-separated, one per question: \"4, 3, 5\"" }, ...TEAM }, required: ["scores"], additionalProperties: false },
    covers: ["PUT / POST / DELETE /api/pulse/{id}/answer"],
    async run(ctx, a) {
      const p = await pulse(ctx, a); if (isOut(p)) return p;
      if (!p.open) return { summary: "No round is open.", error: true };
      const scores = String(a.scores).split(",").map(s => Number(s.trim()));
      const r = await call(ctx, "PUT", `/api/pulse/${String(p.open.id)}/answer`, { scores }); if (isOut(r)) return r;
      return { summary: "Answered.", data: { mine: r.open?.mine ?? scores } };
    },
  },
];
