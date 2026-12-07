// Retrospectives (#329): a board's shape and what happens to its cards: edits, dots, groups, and an action becoming a
// plan task (and back). retro.ts owns the routes, the list and who is here.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { get, head, isDict, loads, strip, type Dict } from "./compat";
import { planById, savePlan } from "./plans";
import { err, type Reply } from "./routes";

export const COLS = [["well", "Went well"], ["improve", "To improve"], ["actions", "Actions"]] as const;
export type ColId = typeof COLS[number][0];
/** Dots each person has per board. */
export const DOTS = 5;
/** Most cards on a board. */
export const MAX_CARDS = 300;
const HIDDEN = "Reveal the cards first";

/** made: the task's fields as the retro created it, so Undo leaves alone a task someone changed since. */
export interface TaskRef { plan: string; plan_name: string; item: string; feature: string; made?: Dict }
export interface Card { id: string; col: ColId; text: string; by: number; by_name: string; votes: number[]; group: string | null; task: TaskRef | null; owner: string }
/** An action from the team's last finished retro, shown at the top of this one while it is open. */
export interface Carried { id: string; text: string; from: string; owner: string; task: TaskRef | null }
export interface Board {
  id: string; name: string; team_id: number | null; sprint_id: number | null; created: number; by: number; by_name: string;
  finished: number | null; cols: { id: ColId; name: string }[]; hidden: boolean; revealed: boolean; ends: number | null;
  cards: Card[]; carried: Carried[]; rev: number;
}
export interface Row { id: string; name: string; team_id: number | null; sprint_id: number | null; created: number; created_by: number; finished: number | null; rev: number; data: string }
/** What the data column holds: the board's parts that change. */
export type Data = Pick<Board, "by_name" | "cols" | "hidden" | "revealed" | "ends" | "cards" | "carried">;

export const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
export const txt = (v: unknown, n: number) => (typeof v === "string" ? head(strip(v), n) : "");
export const colArg = (v: unknown) => COLS.some(([id]) => id === v) ? null : err(400, `col must be one of ${COLS.map(x => x[0]).join(", ")}`);

export function fromRow(r: Row): Board {
  const d = loads(r.data) as Data;
  return { by_name: d.by_name, cols: d.cols, hidden: d.hidden, revealed: d.revealed, ends: d.ends, cards: d.cards, carried: d.carried,
    id: r.id, name: r.name, team_id: r.team_id, sprint_id: r.sprint_id, created: r.created, by: r.created_by, finished: r.finished, rev: r.rev };
}

/** The plan task a card or carried action became, as it is now: undefined when the plan or task is gone. */
export function taskNow(con: Database, ref: TaskRef): Dict | undefined {
  const r = planById(con, ref.plan);
  return r ? (get(loads(r.data), "items", []) as Dict[]).find(x => isDict(x) && x.id === ref.item && x.type === "task") : undefined;
}

/** Make the action card a task under the feature, through the normal plan save. */
function toTask(con: Database, user: string, b: Board, c: Card, body: Dict): Reply | null {
  if (c.col !== "actions") return err(400, "Only an action can become a task");
  if (c.task && taskNow(con, c.task)) return err(409, "That action is already a task");
  const r = typeof body.plan === "string" ? planById(con, body.plan) : null;
  if (!r) return err(404, "Plan not found");
  const data = loads(r.data) as Dict, items = get(data, "items", []) as Dict[];
  const feat = items.find(x => isDict(x) && x.id === body.feature && x.type === "feat");
  if (!feat) return err(404, "Feature not found in that plan");
  const owner = body.owner === undefined ? c.owner : txt(body.owner, 80);
  const item = "retro-" + newId();
  const made = { parent: feat.id, name: head(c.text, 200), owner, status: "todo", notes: `From the retro "${b.name}" (Retrospectives).` };
  items.push({ id: item, type: "task", ...made, deps: [] });
  data.items = items;
  savePlan(con, r.id, data, head(`${user} via Retrospectives`, 200), `Retrospectives: ${b.name}`);
  c.task = { plan: r.id, plan_name: r.name, item, feature: txt(feat.name, 200), made };
  c.owner = owner;
  return null;
}

/** Take the task back out of its plan (Undo), with any links to it; a task changed since stays. */
function untask(con: Database, user: string, b: Board, c: Card): Reply | null {
  const ref = c.task;
  if (!ref) return err(409, "That action isn't a task");
  const r = planById(con, ref.plan);
  if (r) {
    const data = loads(r.data) as Dict, items = get(data, "items", []) as Dict[];
    const it = items.find(x => isDict(x) && x.id === ref.item);
    if (it) {
      // Fields the page adds when it normalises the plan don't count; only what the retro wrote, and no links.
      const same = ref.made && Object.entries(ref.made).every(([k, v]) => (it[k] ?? (k === "status" ? "todo" : "")) === v)
        && !(Array.isArray(it.deps) && it.deps.length) && !items.some(x => isDict(x) && (x.parent === ref.item || (Array.isArray(x.deps) && x.deps.some(d => isDict(d) && d.id === ref.item))));
      if (!same) return err(409, "That task has changed since; remove it in the plan");
      data.items = items.filter(x => x !== it);
      savePlan(con, r.id, data, head(`${user} via Retrospectives`, 200), `Retrospectives: ${b.name} (undo)`);
    }
  }
  c.task = null;
  return null;
}

/** The root of a card's group: the card it was dropped onto, or itself. */
const rootOf = (b: Board, c: Card) => (c.group ? b.cards.find(x => x.id === c.group) ?? c : c);

function patch(b: Board, c: Card, me: Person, body: Dict, hiddenToMe: boolean): Reply | null {
  if (hiddenToMe && (body.owner !== undefined || body.col !== undefined)) return err(409, HIDDEN);
  if (body.text !== undefined) {
    if (c.by !== me.id) return err(403, "Only who wrote a card can change its words");
    const text = txt(body.text, 500);
    if (!text) return err(400, "A card needs some words");
    c.text = text;
  }
  if (body.owner !== undefined) {
    if (c.col !== "actions") return err(400, "Only an action has an owner");
    c.owner = txt(body.owner, 80);
  }
  if (body.col !== undefined) {
    const bad = colArg(body.col);
    if (bad) return bad;
    c.col = body.col as ColId;
    c.group = null;
    for (const k of b.cards) if (k.group === c.id) k.col = c.col;
  }
  return null;
}

function group(b: Board, c: Card, me: Person, into: unknown, hiddenToMe: boolean): Reply | null {
  if (hiddenToMe) return err(409, "Reveal the cards before grouping them");
  if (into === null) { c.group = null; return null }
  const to = b.cards.find(x => x.id === into);
  if (!to) return err(404, "Card not found");
  const root = rootOf(b, to);
  if (root.id === c.id) return err(400, "A card can't go into its own group");
  if (b.hidden && !b.revealed && root.by !== me.id) return err(409, "Reveal the cards before grouping them");
  // The card's own group comes along.
  for (const k of b.cards) if (k.group === c.id) k.group = root.id;
  c.group = root.id;
  for (const k of b.cards) if (k.group === root.id || k.id === c.id) k.col = root.col;
  return null;
}

/** /api/retros/<id>/cards/<card>[/…] on an open board; null when it changed the board. */
export function cardAct(con: Database, user: string, b: Board, me: Person, method: string, rest: string[], body: Dict): Reply | null {
  const c = b.cards.find(x => x.id === rest[0]);
  if (!c) return err(404, "Card not found");
  const act = rest.slice(1).join("/"), fac = b.by === me.id || me.role === "admin";
  const waiting = b.hidden && !b.revealed, hiddenToMe = waiting && c.by !== me.id;
  if (act === "" && method === "PATCH") return patch(b, c, me, body, hiddenToMe);
  if (act === "" && method === "DELETE") {
    if (c.by !== me.id && !fac) return err(403, "Only who wrote a card or the facilitator can remove it");
    b.cards = b.cards.filter(x => x.id !== c.id);
    for (const k of b.cards) if (k.group === c.id) k.group = null;
    return null;
  }
  if (act === "task" && method === "DELETE") {
    if (c.by !== me.id && !fac) return err(403, "Only who wrote the action or the facilitator can undo its task");
    return untask(con, user, b, c);
  }
  if (method !== "POST") return err(404, "Unknown endpoint");
  if (act === "vote") {
    if (typeof body.on !== "boolean") return err(400, "on must be true or false");
    if (hiddenToMe) return err(409, HIDDEN);
    if (body.on) {
      if (DOTS - b.cards.reduce((n, k) => n + k.votes.filter(v => v === me.id).length, 0) <= 0) return err(409, `You've used all ${DOTS} dots`);
      c.votes.push(me.id);
    } else {
      const i = c.votes.indexOf(me.id);
      if (i < 0) return err(409, "You have no dot on that card");
      c.votes.splice(i, 1);
    }
    return null;
  }
  if (act === "group") return group(b, c, me, body.into, hiddenToMe);
  // No task while any card is hidden: the dialog would show what the reveal hasn't.
  if (act === "task") return waiting ? err(409, HIDDEN) : toTask(con, user, b, c, body);
  return err(404, "Unknown endpoint");
}
