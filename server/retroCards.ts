// Retrospectives (#329): a board's shape and what happens to its cards: edits, dots, groups, and an action becoming a
// plan task (and back). retro.ts owns the routes, the list and who is here.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { get, head, isDict, loads, now, strip, type Dict } from "./compat";
import { display } from "./people";
import { planById, savePlan } from "./plans";
import { needLevel, needFields } from "./planaccess";
import { err, type Reply } from "./routes";

export const COLS = [["well", "Went well"], ["improve", "To improve"], ["actions", "Actions"]] as const;
/** A column's id: one of COLS's, or one the facilitator added (#359). "actions" is the one whose cards become tasks. */
export type ColId = string;
/** Dots (up-votes) and holes (down-votes, stored as `downs`) each person has per board: two allowances, so a hole
 * never costs a dot (decisions 111, 116). */
export const DOTS = 5, DOWNS = 3;
/** Column colours to pick from (#368): 1 to TONES, the page's --rt-tone-N. A column without one takes its default. */
export const TONES = 6;
/** Most cards on a board; columns on a board; comments on a card and their length. */
export const MAX_CARDS = 300, MAX_COLS = 8, MAX_COMMENTS = 50, COMMENT_LEN = 500;
const HIDDEN = "Reveal the cards first";

/** made: the task's fields as the retro created it, so Undo leaves alone a task someone changed since. */
export interface TaskRef { plan: string; plan_name: string; item: string; feature: string; made?: Dict }
export interface Comment { id: string; by: number; by_name: string; text: string; at: number }
/** downs and comments are absent on a board stored before #359. */
export interface Card { id: string; col: ColId; text: string; by: number; by_name: string; votes: number[]; downs?: number[]; comments?: Comment[]; group: string | null; task: TaskRef | null; owner: string }
/** An action from the team's last finished retro, shown at the top of this one while it is open. */
export interface Carried { id: string; text: string; from: string; owner: string; task: TaskRef | null }
export interface Board {
  id: string; name: string; team_id: number | null; sprint_id: number | null; created: number; by: number; by_name: string;
  finished: number | null; archived: number | null; cols: Col[]; hidden: boolean; revealed: boolean; ends: number | null;
  cards: Card[]; carried: Carried[]; rev: number;
}
/** tone is absent until someone picks a colour (#368). */
/** prompt: a line under the name, from a template (#385). */
export interface Col { id: ColId; name: string; tone?: number; prompt?: string }
export interface Row { id: string; name: string; team_id: number | null; sprint_id: number | null; created: number; created_by: number; finished: number | null; archived: number | null; rev: number; data: string }
/** What the data column holds: the board's parts that change. */
export type Data = Pick<Board, "by_name" | "cols" | "hidden" | "revealed" | "ends" | "cards" | "carried">;

export const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
export const txt = (v: unknown, n: number) => (typeof v === "string" ? head(strip(v), n) : "");
export const colArg = (b: Pick<Board, "cols">, v: unknown) => b.cols.some(c => c.id === v) ? null : err(400, `col must be one of ${b.cols.map(x => x.id).join(", ")}`);
/** How many dots (or holes) `me` has put on the board's cards. */
export const used = (b: Board, me: number, down: boolean) => b.cards.reduce((n, c) => n + (down ? c.downs ?? [] : c.votes).filter(v => v === me).length, 0);

/** Take back every dot and hole `me` put on the board (#368): no one else's. */
export function clearVotes(b: Board, me: number) {
  for (const c of b.cards) {
    c.votes = c.votes.filter(v => v !== me);
    if (c.downs) c.downs = c.downs.filter(v => v !== me);
  }
}

export function fromRow(r: Row): Board {
  const d = loads(r.data) as Data;
  return { by_name: d.by_name, cols: d.cols, hidden: d.hidden, revealed: d.revealed, ends: d.ends, cards: d.cards, carried: d.carried,
    id: r.id, name: r.name, team_id: r.team_id, sprint_id: r.sprint_id, created: r.created, by: r.created_by, finished: r.finished, archived: r.archived ?? null, rev: r.rev };
}

/** The plan task a card or carried action became, as it is now: undefined when the plan or task is gone. */
export function taskNow(con: Database, ref: TaskRef): Dict | undefined {
  const r = planById(con, ref.plan);
  return r ? (get(loads(r.data), "items", []) as Dict[]).find(x => isDict(x) && x.id === ref.item && x.type === "task") : undefined;
}

/** Make the action card a task under the feature, through the normal plan save. */
function toTask(con: Database, user: string, b: Board, c: Card, body: Dict, me: Person): Reply | null {
  if (c.col !== "actions") return err(400, "Only an action can become a task");
  if (c.task && taskNow(con, c.task)) return err(409, "That action is already a task");
  const r = typeof body.plan === "string" ? planById(con, body.plan) : null;
  if (!r) return err(404, "Plan not found");
  const no = needLevel(me, r, "edit");
  if (no) return no;
  const data = loads(r.data) as Dict, items = get(data, "items", []) as Dict[];
  const feat = items.find(x => isDict(x) && x.id === body.feature && x.type === "feat");
  if (!feat) return err(404, "Feature not found in that plan");
  const owner = body.owner === undefined ? c.owner : txt(body.owner, 80);
  const item = "retro-" + newId();
  const made = { parent: feat.id, name: head(c.text, 200), owner, status: "todo", notes: `From the retro "${b.name}" (Retrospectives).` };
  items.push({ id: item, type: "task", ...made, deps: [] });
  data.items = items;
  const lk = needFields(me, r, loads(r.data), data);
  if (lk) return lk;
  savePlan(con, r.id, data, head(`${user} via Retrospectives`, 200), `Retrospectives: ${b.name}`, false, me);
  c.task = { plan: r.id, plan_name: r.name, item, feature: txt(feat.name, 200), made };
  c.owner = owner;
  return null;
}

/** Take the task back out of its plan (Undo), with any links to it; a task changed since stays. */
function untask(con: Database, user: string, b: Board, c: Card, me: Person): Reply | null {
  const ref = c.task;
  if (!ref) return err(409, "That action isn't a task");
  const r = planById(con, ref.plan);
  if (r) {
    const no = needLevel(me, r, "edit");
    if (no) return no;
    const data = loads(r.data) as Dict, items = get(data, "items", []) as Dict[];
    const it = items.find(x => isDict(x) && x.id === ref.item);
    if (it) {
      // Fields the page adds when it normalises the plan don't count; only what the retro wrote, and no links.
      const same = ref.made && Object.entries(ref.made).every(([k, v]) => (it[k] ?? (k === "status" ? "todo" : "")) === v)
        && !(Array.isArray(it.deps) && it.deps.length) && !items.some(x => isDict(x) && (x.parent === ref.item || (Array.isArray(x.deps) && x.deps.some(d => isDict(d) && d.id === ref.item))));
      if (!same) return err(409, "That task has changed since; remove it in the plan");
      data.items = items.filter(x => x !== it);
      const lk = needFields(me, r, loads(r.data), data);
      if (lk) return lk;
      savePlan(con, r.id, data, head(`${user} via Retrospectives`, 200), `Retrospectives: ${b.name} (undo)`, false, me);
    }
  }
  c.task = null;
  return null;
}

/** The root of a card's group: the card it was dropped onto, or itself. */
const rootOf = (b: Board, c: Card) => (c.group ? b.cards.find(x => x.id === c.group) ?? c : c);

/** 409 naming the first of `cards` that is a live plan task, when they would leave Actions (`to`) or go (null): the
 * task would lose its card, and Undo with it. */
function taskBlock(con: Database, cards: Card[], to: ColId | null): Reply | null {
  if (to === "actions") return null;
  const c = cards.find(k => k.task && taskNow(con, k.task));
  return c ? err(409, `"${head(c.text, 60)}" is a task in ${c.task!.plan_name}; undo the task first`) : null;
}

function patch(con: Database, b: Board, c: Card, me: Person, body: Dict, hiddenToMe: boolean): Reply | null {
  if (hiddenToMe && (body.owner !== undefined || body.col !== undefined)) return err(409, HIDDEN);
  if (body.col !== undefined) {
    const bad = colArg(b, body.col) ?? taskBlock(con, b.cards.filter(k => k.id === c.id || k.group === c.id), body.col as ColId);
    if (bad) return bad;
  }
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
    c.col = body.col as ColId;
    c.group = null;
    for (const k of b.cards) if (k.group === c.id) k.col = c.col;
  }
  return null;
}

/** /api/retros/<id>/columns[/<col>] (#359): anyone renames (PUT with name); the facilitator adds (POST), moves (PUT
 * with index), colours (PUT with tone, #368) and removes (DELETE, with the column's cards) columns. Actions stays: its cards become tasks and carry. */
export function columnAct(con: Database, b: Board, fac: boolean, method: string, col: string | undefined, body: Dict): Reply | null {
  if (col === undefined) {
    if (method !== "POST") return err(404, "Unknown endpoint");
    if (!fac) return err(403, "Only the facilitator can do that");
    const name = txt(body.name, 60);
    if (!name) return err(400, "Name the column");
    if (b.cols.length >= MAX_COLS) return err(409, `A retro holds up to ${MAX_COLS} columns`);
    b.cols.push({ id: newId(), name });
    return null;
  }
  const c = b.cols.find(x => x.id === col);
  if (!c) return err(404, "Column not found");
  if (method === "DELETE") {
    if (!fac) return err(403, "Only the facilitator can do that");
    if (c.id === "actions") return err(409, "The Actions column stays: its cards become tasks");
    const gone = new Set(b.cards.filter(k => k.col === c.id).map(k => k.id));
    const blocked = taskBlock(con, b.cards.filter(k => gone.has(k.id)), null);
    if (blocked) return blocked;
    b.cards = b.cards.filter(k => !gone.has(k.id));
    for (const k of b.cards) if (k.group && gone.has(k.group)) k.group = null;
    b.cols = b.cols.filter(x => x !== c);
    return null;
  }
  if (method !== "PUT") return err(404, "Unknown endpoint");
  if (body.name === undefined && body.index === undefined && body.before === undefined && body.tone === undefined) return err(400, "Name the column");
  if ((body.index !== undefined || body.before !== undefined || body.tone !== undefined) && !fac) return err(403, "Only the facilitator can do that");
  if (body.tone !== undefined) {
    const n = body.tone;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > TONES) return err(400, `tone must be a whole number from 1 to ${TONES}`);
  }
  if (body.index !== undefined) {
    const i = body.index;
    if (typeof i !== "number" || !Number.isInteger(i) || i < 0 || i >= b.cols.length) return err(400, `index must be a whole number from 0 to ${b.cols.length - 1}`);
  }
  // before (#368): the column this one goes in front of, or null for the end; it holds when others moved columns since.
  if (body.before !== undefined && body.before !== null && !b.cols.some(x => x.id === body.before)) return err(400, "before must be a column id or null");
  if (body.name !== undefined) {
    const name = txt(body.name, 60);
    if (!name) return err(400, "Name the column");
    // A template's prompt asks about the old name: a new name drops it.
    if (name !== c.name) delete c.prompt;
    c.name = name;
  }
  if (body.tone !== undefined) c.tone = body.tone as number;
  if (body.index !== undefined) {
    b.cols = b.cols.filter(x => x !== c);
    b.cols.splice(body.index as number, 0, c);
  } else if (body.before !== undefined && body.before !== c.id) {
    b.cols = b.cols.filter(x => x !== c);
    const at = body.before === null ? -1 : b.cols.findIndex(x => x.id === body.before);
    b.cols.splice(at < 0 ? b.cols.length : at, 0, c);
  }
  return null;
}

function group(con: Database, b: Board, c: Card, me: Person, into: unknown, hiddenToMe: boolean): Reply | null {
  if (hiddenToMe) return err(409, "Reveal the cards before grouping them");
  if (into === null) { c.group = null; return null }
  const to = b.cards.find(x => x.id === into);
  if (!to) return err(404, "Card not found");
  const root = rootOf(b, to);
  if (root.id === c.id) return err(400, "A card can't go into its own group");
  if (b.hidden && !b.revealed && root.by !== me.id) return err(409, "Reveal the cards before grouping them");
  const blocked = taskBlock(con, b.cards.filter(k => k.id === c.id || k.group === c.id), root.col);
  if (blocked) return blocked;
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
  if (act === "" && method === "PATCH") return patch(con, b, c, me, body, hiddenToMe);
  if (act === "" && method === "DELETE") {
    if (c.by !== me.id && !fac) return err(403, "Only who wrote a card or the facilitator can remove it");
    b.cards = b.cards.filter(x => x.id !== c.id);
    for (const k of b.cards) if (k.group === c.id) k.group = null;
    return null;
  }
  if (act === "task" && method === "DELETE") {
    if (c.by !== me.id && !fac) return err(403, "Only who wrote the action or the facilitator can undo its task");
    return untask(con, user, b, c, me);
  }
  if (rest[1] === "comments" && rest.length === 3 && method === "DELETE") {
    const cm = c.comments?.find(x => x.id === rest[2]);
    if (!cm || hiddenToMe) return err(404, "Comment not found");
    if (cm.by !== me.id && !fac) return err(403, "Only who wrote a comment or the facilitator can delete it");
    c.comments = c.comments!.filter(x => x !== cm);
    return null;
  }
  if (method !== "POST") return err(404, "Unknown endpoint");
  if (act === "vote") {
    if (typeof body.on !== "boolean") return err(400, "on must be true or false");
    if (body.down !== undefined && typeof body.down !== "boolean") return err(400, "down must be true or false");
    if (hiddenToMe) return err(409, HIDDEN);
    const down = body.down === true, list = down ? (c.downs ??= []) : c.votes;
    if (body.on) {
      if (used(b, me.id, down) >= (down ? DOWNS : DOTS)) return err(409, down ? `You've used all ${DOWNS} holes` : `You've used all ${DOTS} dots`);
      list.push(me.id);
    } else {
      const i = list.indexOf(me.id);
      if (i < 0) return err(409, down ? "You have no hole on that card" : "You have no dot on that card");
      list.splice(i, 1);
    }
    return null;
  }
  if (act === "comments") {
    // A hidden card's thread is as hidden as its words.
    if (hiddenToMe) return err(409, HIDDEN);
    const text = txt(body.text, COMMENT_LEN);
    if (!text) return err(400, "A comment needs some words");
    if ((c.comments?.length ?? 0) >= MAX_COMMENTS) return err(409, `A card holds up to ${MAX_COMMENTS} comments`);
    (c.comments ??= []).push({ id: newId(), by: me.id, by_name: display(me), text, at: now() });
    return null;
  }
  if (act === "group") return group(con, b, c, me, body.into, hiddenToMe);
  // No task while any card is hidden: the dialog would show what the reveal hasn't.
  if (act === "task") return waiting ? err(409, HIDDEN) : toTask(con, user, b, c, body, me);
  return err(404, "Unknown endpoint");
}
