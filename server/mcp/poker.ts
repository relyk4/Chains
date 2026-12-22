// Scrum poker tools (#722): list sessions, read one's stories and results (a live one or an ended one), add and remove
// stories, and the team's card decks, through /api/poker as the token's owner. Joining, voting, revealing and moving
// on are the live meeting's, for the people in the room (epic decision 12). Offered while Scrum poker is on and open to
// the token's owner (#429).
import type { Dict, JsonVal } from "../compat";
import { call, pick, type Ctx, type Out, type Tool } from "./kit";
import { findItem, isOut, openPlan, PLAN, plural } from "./planread";

const M = "poker";
const SESSION = { type: "string", description: "the session, by name (or part of it) or id" };
const story = (s: JsonVal) => ({ id: s.id, title: s.title ?? s.name, ...(s.key ? { key: s.key } : {}), ...(s.sp !== undefined && s.sp !== null ? { sp: s.sp } : {}),
  ...(s.skipped ? { skipped: true } : {}), ...(s.votes ? { votes: s.votes } : {}) });
/** A live or ended session by `ref`, and which. */
async function sessionOf(ctx: Ctx, ref: unknown): Promise<{ s: JsonVal; live: boolean } | Out> {
  const r = await call(ctx, "GET", "/api/poker"); if (isOut(r)) return r;
  const live = r.sessions as JsonVal[], all = [...live, ...r.archived as JsonVal[]];
  const p = pick(all, ref, ["name"], "session"); if (isOut(p)) return p;
  const isLive = live.some(x => x.id === p.id);
  const s = await call(ctx, "GET", isLive ? `/api/poker/${String(p.id)}` : `/api/poker/archive/${String(p.id)}`); if (isOut(s)) return s;
  return { s, live: isLive };
}
const deckOf = async (ctx: Ctx, ref: unknown) => { const d = await call(ctx, "GET", "/api/poker/decks"); return isOut(d) ? d : pick(d.decks as JsonVal[], ref, ["name"], "deck") };

export const POKER: Tool[] = [
  {
    name: "team_poker", title: "Scrum poker sessions", module: M, description: "Scrum poker sessions: the live ones with how many stories are done, and the last ended ones with the points agreed.",
    input: { type: "object", properties: {}, additionalProperties: false },
    covers: ["GET / POST /api/poker"],
    async run(ctx) {
      const r = await call(ctx, "GET", "/api/poker"); if (isOut(r)) return r;
      return { summary: `${plural((r.sessions as unknown[]).length, "live session")}, ${plural((r.archived as unknown[]).length, "ended session")}.`,
        data: { live: (r.sessions as JsonVal[]).map(s => ({ id: s.id, name: s.name, stories: s.stories, done: s.done })),
          ended: (r.archived as JsonVal[]).map(s => ({ id: s.id, name: s.name, ended: new Date((s.ended as number) * 1000).toISOString().slice(0, 10), stories: s.stories, done: s.done, points: s.points })) } };
    },
  },
  {
    name: "team_poker_session", title: "A poker session's stories", module: M, description: "A session's stories and the points agreed for each, live or ended.",
    input: { type: "object", properties: { session: SESSION }, required: ["session"], additionalProperties: false },
    covers: ["GET /api/poker/{id}", "GET /api/poker/archive/{id}"],
    async run(ctx, a) {
      const x = await sessionOf(ctx, a.session); if (isOut(x)) return x;
      const ss = x.s.stories as JsonVal[];
      return { summary: `${plural(ss.length, "story", "stories")}${x.live ? " in a live session" : ""}.`, data: { session: { id: x.s.id, name: x.s.name, live: x.live, deck: x.s.deck_name }, stories: ss.map(story) } };
    },
  },
  {
    name: "team_poker_add_stories", title: "Add stories to a session", module: M, writes: true,
    description: "Add stories to a live session: titles (one per line), or tasks of a plan by number.",
    input: { type: "object", properties: { session: SESSION, titles: { type: "string", description: "one story per line" }, plan: PLAN,
      items: { type: "string", description: "with plan: tasks by number, comma-separated" } }, required: ["session"], additionalProperties: false },
    covers: ["POST / PUT / DELETE /api/poker/{id}/stories"],
    async run(ctx, a) {
      const x = await sessionOf(ctx, a.session); if (isOut(x)) return x;
      if (!x.live) return { summary: "That session has ended.", error: true };
      const stories: Dict[] = typeof a.titles === "string" ? a.titles.split("\n").map(t => t.trim()).filter(Boolean).map(title => ({ title, desc: "" })) : [];
      if (a.plan !== undefined && typeof a.items === "string") {
        const o = await openPlan(ctx, { plan: a.plan }); if (isOut(o)) return o;
        for (const ref of a.items.split(",").map(s => s.trim()).filter(Boolean)) {
          const it = findItem(o, ref); if (isOut(it)) return it;
          stories.push({ plan: o.id, item: it.id, code: o.C.lbl[it.id], step: o.C.step[it.id] ?? null });
        }
      }
      if (!stories.length) return { summary: "Give titles, or plan and items.", error: true };
      const r = await call(ctx, "POST", `/api/poker/${String(x.s.id)}/stories`, { stories }); if (isOut(r)) return r;
      return { summary: `${plural(stories.length, "story", "stories")} added.`, data: { stories: ((r.stories ?? []) as JsonVal[]).map(story) } };
    },
  },
  {
    name: "team_poker_remove_story", title: "Remove a story", module: M, writes: true, destructive: true, description: "Remove a story from a live session.",
    input: { type: "object", properties: { session: SESSION, story: { type: "string", description: "the story, by title (or part of it)" } }, required: ["session", "story"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const x = await sessionOf(ctx, a.session); if (isOut(x)) return x;
      const s = pick(x.s.stories as JsonVal[], a.story, ["title", "name"], "story"); if (isOut(s)) return s;
      const r = await call(ctx, "DELETE", `/api/poker/${String(x.s.id)}/stories/${String(s.id)}`); if (isOut(r)) return r;
      return { summary: "Story removed." };
    },
  },
  {
    name: "team_poker_decks", title: "Poker decks", module: M, description: "The card decks your teams use besides the built-in ones, with their cards and points.",
    input: { type: "object", properties: {}, additionalProperties: false },
    covers: ["GET / POST / PUT / DELETE /api/poker/decks"],
    async run(ctx) {
      const r = await call(ctx, "GET", "/api/poker/decks"); if (isOut(r)) return r;
      return { summary: `${plural((r.decks as unknown[]).length, "deck")}.`, data: { decks: (r.decks as JsonVal[]).map(d => ({ id: d.id, name: d.name, cards: d.cards, sp: d.sp, team: d.team })) } };
    },
  },
  {
    name: "team_add_poker_deck", title: "Add a poker deck", module: M, writes: true,
    description: "Add a card deck for your team: 2 to 20 cards (comma-separated, up to 8 characters each), with points per card if not their numbers.",
    input: { type: "object", properties: { name: { type: "string" }, cards: { type: "string", description: "comma-separated" }, sp: { type: "string", description: "points per card, comma-separated (empty for none)" } },
      required: ["name", "cards"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const cards = String(a.cards).split(",").map(s => s.trim()).filter(Boolean);
      const body: Dict = { name: a.name, cards };
      if (typeof a.sp === "string") body.sp = a.sp.split(",").map(s => s.trim() === "" ? null : Number(s));
      const r = await call(ctx, "POST", "/api/poker/decks", body); if (isOut(r)) return r;
      return { summary: "Deck added.", data: { deck: { id: r.id, name: r.name, cards: r.cards } } };
    },
  },
  {
    name: "team_delete_poker_deck", title: "Delete a poker deck", module: M, writes: true, destructive: true, description: "Delete one of your teams' card decks.",
    input: { type: "object", properties: { deck: { type: "string", description: "the deck, by name or id" } }, required: ["deck"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const d = await deckOf(ctx, a.deck); if (isOut(d)) return d;
      const r = await call(ctx, "DELETE", `/api/poker/decks/${String(d.id)}`); if (isOut(r)) return r;
      return { summary: "Deck deleted." };
    },
  },
];
