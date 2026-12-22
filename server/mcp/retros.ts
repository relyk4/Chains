// Retrospective tools (#722): list boards, read one (a finished one whole: cards, votes, actions), add a card or an
// action as yourself, and turn an action into a plan task, through /api/retros as the token's owner. Voting, grouping,
// revealing and finishing are the live meeting's, left to the people in the room (epic decision 12). Offered while
// Retrospectives is on and open to the token's owner (#429).
import type { JsonVal } from "../compat";
import { call, pick, type Ctx, type Tool } from "./kit";
import { findItem, isOut, openPlan, PLAN, plural } from "./planread";

const M = "retros";
const BOARD = { type: "string", description: "the retro board, by name (or part of it) or id" };
const boardRow = (b: JsonVal) => ({ id: b.id, name: b.name, ...(b.sprint ? { sprint: b.sprint } : {}), ...(b.team ? { team: b.team } : {}), cards: b.cards, actions: b.actions,
  ...(b.finished ? { finished: new Date((b.finished as number) * 1000).toISOString().slice(0, 10) } : {}), ...(b.archived ? { archived: true } : {}) });
async function boardOf(ctx: Ctx, ref: unknown): Promise<JsonVal> {
  const r = await call(ctx, "GET", "/api/retros"); if (isOut(r)) return r;
  const b = pick([...r.boards as JsonVal[], ...r.finished as JsonVal[], ...r.archived as JsonVal[]], ref, ["name", "sprint"], "retro board"); if (isOut(b)) return b;
  return call(ctx, "GET", `/api/retros/${String(b.id)}`);
}
const cardOut = (c: JsonVal) => ({ id: c.id, text: c.text, by: c.by_name, votes: c.votes, ...(c.downs ? { holes: c.downs } : {}), ...(c.owner ? { owner: c.owner } : {}),
  ...(c.task ? { task: { plan: c.task.plan_name, status: c.task.status } } : {}), ...((c.comments ?? []).length ? { comments: (c.comments as JsonVal[]).map(x => ({ by: x.by_name, text: x.text })) } : {}) });

export const RETROS: Tool[] = [
  {
    name: "team_retros", title: "Retro boards", module: M, description: "Retrospective boards: the open ones, the finished ones and the archived ones, with their sprint and how many cards and actions each has.",
    input: { type: "object", properties: { team_id: { type: "integer" } }, additionalProperties: false },
    covers: ["GET / POST /api/retros"],
    async run(ctx, a) {
      const r = await call(ctx, "GET", `/api/retros${a.team_id === undefined ? "" : `?team=${String(a.team_id)}`}`); if (isOut(r)) return r;
      return { summary: `${plural((r.boards as unknown[]).length, "open board")}, ${plural((r.finished as unknown[]).length, "finished board")}.`,
        data: { open: (r.boards as JsonVal[]).map(boardRow), finished: (r.finished as JsonVal[]).map(boardRow), archived: (r.archived as JsonVal[]).map(boardRow) } };
    },
  },
  {
    name: "team_retro", title: "A retro board", module: M,
    description: "One retro board as you may see it: its columns with their cards, votes, owners and comments, the actions and the tasks they became, and last retro's actions not done yet.",
    input: { type: "object", properties: { board: BOARD }, required: ["board"], additionalProperties: false },
    covers: ["GET / DELETE /api/retros/{id}"],
    async run(ctx, a) {
      const b = await boardOf(ctx, a.board); if (isOut(b)) return b;
      const cards = b.cards as JsonVal[];
      const columns = (b.columns as JsonVal[]).map(c => ({ id: c.id, name: c.name, cards: cards.filter(x => x.col === c.id && x.text !== null).map(cardOut) }));
      return { summary: `${plural(cards.length, "card")}${b.hidden && !b.revealed ? "; others' cards stay hidden until the reveal" : ""}${b.finished ? "; finished" : ""}.`,
        data: { board: boardRow(b), columns, carried: b.carried } };
    },
  },
  {
    name: "team_add_retro_card", title: "Add a retro card", module: M, writes: true,
    description: "Add a card to an open retro board as yourself, in a column (\"actions\" for an action, with an owner if you like).",
    input: { type: "object", properties: { board: BOARD, column: { type: "string", description: "the column, by name or id (well, improve, actions to start with)" },
      text: { type: "string" }, owner: { type: "string", description: "for an action: who does it" } }, required: ["board", "column", "text"], additionalProperties: false },
    covers: ["POST / PATCH / PUT / DELETE /api/retros/{id}/join"],
    async run(ctx, a) {
      const b = await boardOf(ctx, a.board); if (isOut(b)) return b;
      const col = pick(b.columns as JsonVal[], a.column, ["name"], "column"); if (isOut(col)) return col;
      const r = await call(ctx, "POST", `/api/retros/${String(b.id)}/cards`, { col: col.id, text: a.text }); if (isOut(r)) return r;
      const card = (r.cards as JsonVal[]).filter(c => c.mine && c.col === col.id).at(-1);
      if (typeof a.owner === "string" && card) { const o = await call(ctx, "PATCH", `/api/retros/${String(b.id)}/cards/${String(card.id)}`, { owner: a.owner }); if (isOut(o)) return o }
      return { summary: "Card added.", data: { card: card ? cardOut({ ...card, owner: a.owner ?? card.owner }) : null } };
    },
  },
  {
    name: "team_retro_action_to_task", title: "Make a retro action a task", module: M, writes: true,
    description: "Turn an action card into a task under a feature of a plan (once the cards are revealed).",
    input: { type: "object", properties: { board: BOARD, card: { type: "string", description: "the action, by its words (or part of them)" }, plan: PLAN,
      feature: { type: "string", description: "the feature, by number or name" }, owner: { type: "string", description: "the task's owner (default the action's)" } },
    required: ["board", "card", "plan", "feature"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const b = await boardOf(ctx, a.board); if (isOut(b)) return b;
      const c = pick((b.cards as JsonVal[]).filter(x => x.text !== null), a.card, ["text"], "card"); if (isOut(c)) return c;
      const o = await openPlan(ctx, { plan: a.plan }); if (isOut(o)) return o;
      const f = findItem(o, a.feature); if (isOut(f)) return f;
      const r = await call(ctx, "POST", `/api/retros/${String(b.id)}/cards/${String(c.id)}/task`, { plan: o.id, feature: f.id, ...(a.owner === undefined ? {} : { owner: a.owner }) }); if (isOut(r)) return r;
      return { summary: "The action is a task in the plan now." };
    },
  },
];
