// Retrospectives (#329): a live board per team and sprint anyone signed in can join, like Scrum poker (decision 100).
// Unlike poker sessions, retros are records: each board is a row in the retros table, written on every change, so a
// board survives a restart and a finished one is kept, read-only. Who is here lives only in this process's memory.
// Live updates are polling (decision 92): GET /api/retros/<id>?rev=N answers {rev, unchanged: true} until something
// changed. The revision is the stored one plus a count of comings and goings, so both only grow.
// Cards can be hidden until the facilitator (who started the board, or an admin) reveals them: until then everyone sees
// only their own cards' text. An action card can become a plan task through the normal plan save (a new revision, a
// version and the change log), and that can be undone while the board is open. A new board for a team starts with the
// open actions of the team's last finished retro.
import type { Database } from "bun:sqlite";
import type { Person } from "./access";
import { get, head, isDict, loads, now, strip, type Dict } from "./compat";
import { moduleOn } from "./modules";
import { display } from "./people";
import { planById, savePlan } from "./plans";
import { err, type Reply } from "./routes";
import { sprintById } from "./sprints";

const COLS = [["well", "Went well"], ["improve", "To improve"], ["actions", "Actions"]] as const;
type ColId = typeof COLS[number][0];
/** Seen in the last 20 seconds is here. */
const HERE_S = 20;
/** Dots each person has per board. */
export const DOTS = 5;
const MAX_CARDS = 300, LIST_MAX = 100;
const TIMER_MIN = 10, TIMER_MAX = 3600;
const READ_ONLY = "This retro is finished; it's read-only";

interface TaskRef { plan: string; plan_name: string; item: string; feature: string }
interface Card { id: string; col: ColId; text: string; by: number; by_name: string; votes: number[]; group: string | null; task: TaskRef | null; owner: string }
/** An action from the team's last finished retro, shown at the top of this one while it is open. */
interface Carried { id: string; text: string; from: string; owner: string; task: TaskRef | null }
interface Board {
  id: string; name: string; team_id: number | null; sprint_id: number | null; created: number; by: number; by_name: string;
  finished: number | null; cols: { id: ColId; name: string }[]; hidden: boolean; revealed: boolean; ends: number | null;
  cards: Card[]; carried: Carried[]; rev: number;
}
interface Row { id: string; name: string; team_id: number | null; sprint_id: number | null; created: number; created_by: number; finished: number | null; rev: number; data: string }
interface Seat { id: number; name: string; seen: number }

export const RETRO_SCHEMA = `
CREATE TABLE IF NOT EXISTS retros(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, team_id INTEGER, sprint_id INTEGER, created REAL NOT NULL,
  created_by INTEGER NOT NULL, finished REAL, rev INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_retros_team ON retros(team_id, finished);
`;

/** Who is at each board, and how often that changed: part of the revision pollers see. */
const here = new Map<string, { seats: Map<number, Seat>; key: string; moves: number }>();
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
const txt = (v: unknown, n: number) => (typeof v === "string" ? head(strip(v), n) : "");

/** What the data column holds: the board's parts that change. */
type Data = Pick<Board, "by_name" | "cols" | "hidden" | "revealed" | "ends" | "cards" | "carried">;
function fromRow(r: Row): Board {
  const d = loads(r.data) as Data;
  return { by_name: d.by_name, cols: d.cols, hidden: d.hidden, revealed: d.revealed, ends: d.ends, cards: d.cards, carried: d.carried,
    id: r.id, name: r.name, team_id: r.team_id, sprint_id: r.sprint_id, created: r.created, by: r.created_by, finished: r.finished, rev: r.rev };
}
const load = (con: Database, id: string) => {
  const r = con.query("SELECT * FROM retros WHERE id=?").get(id) as Row | null;
  return r ? fromRow(r) : null;
};
function store(con: Database, b: Board) {
  const data: Data = { by_name: b.by_name, cols: b.cols, hidden: b.hidden, revealed: b.revealed, ends: b.ends, cards: b.cards, carried: b.carried };
  b.rev++;
  con.query("UPDATE retros SET name=?, finished=?, rev=?, data=? WHERE id=?").run(b.name, b.finished, b.rev, JSON.stringify(data), b.id);
}

const seatsOf = (id: string) => {
  let h = here.get(id);
  if (!h) { h = { seats: new Map(), key: "", moves: 0 }; here.set(id, h) }
  return h;
};
const present = (id: string, t: number) => [...seatsOf(id).seats.values()].filter(p => t - p.seen <= HERE_S);
/** Someone came or went (by the 20-second rule): pollers see the change. */
function checkHere(id: string, t: number) {
  const h = seatsOf(id), k = present(id, t).map(p => p.id).sort((a, b) => a - b).join(",");
  if (k !== h.key) { h.key = k; h.moves++ }
}
function touch(b: Board, me: Person, t: number) {
  if (b.finished !== null) return;
  seatsOf(b.id).seats.set(me.id, { id: me.id, name: display(me), seen: t });
  checkHere(b.id, t);
}
const revOf = (b: Board) => b.rev + (here.get(b.id)?.moves ?? 0);

const teamName = (con: Database, id: number | null) =>
  id === null ? null : (con.query("SELECT name FROM teams WHERE id=?").get(id) as { name: string } | null)?.name ?? null;
const sprintName = (con: Database, id: number | null) => (id === null ? null : sprintById(con, id)?.name ?? null);

/** The plan task a card or carried action became, as it is now: undefined when the plan or task is gone. */
function taskNow(con: Database, ref: TaskRef): Dict | undefined {
  const r = planById(con, ref.plan);
  return r ? (get(loads(r.data), "items", []) as Dict[]).find(x => isDict(x) && x.id === ref.item && x.type === "task") : undefined;
}
const taskJson = (con: Database, ref: TaskRef | null) => {
  if (!ref) return null;
  const it = taskNow(con, ref);
  return { ...ref, gone: !it, status: it ? txt(it.status, 20) || "todo" : null };
};

/** The board as `me` sees it: hidden cards (before the reveal) are only someone else's card, without its text. */
function view(con: Database, b: Board, me: Person, t: number): Dict {
  const hide = b.hidden && !b.revealed && b.finished === null;
  const fac = b.by === me.id || me.role === "admin";
  return {
    id: b.id, name: b.name, rev: revOf(b), team_id: b.team_id, team: teamName(con, b.team_id), sprint_id: b.sprint_id, sprint: sprintName(con, b.sprint_id),
    created: b.created, finished: b.finished, facilitator: b.by_name, can_facilitate: fac, columns: b.cols, hidden: b.hidden, revealed: b.revealed,
    ends_in: b.ends === null ? null : Math.max(0, Math.round((b.ends - t) * 10) / 10), dots: DOTS,
    dots_left: DOTS - b.cards.reduce((n, c) => n + c.votes.filter(v => v === me.id).length, 0),
    here: present(b.id, t).length,
    people: present(b.id, t).sort((x, y) => x.name.localeCompare(y.name) || x.id - y.id).map(p => ({ id: p.id, name: p.name, me: p.id === me.id })),
    cards: b.cards.map(c => {
      const mine = c.by === me.id, shown = !hide || mine;
      return { id: c.id, col: c.col, text: shown ? c.text : null, by_name: shown ? c.by_name : null, mine, votes: c.votes.length,
        voted: c.votes.filter(v => v === me.id).length, group: c.group, owner: c.owner, task: taskJson(con, c.task) };
    }),
    // Carried actions done on their plan since are left out; the rest stay until the board is finished.
    carried: b.carried.map(c => ({ ...c, task: taskJson(con, c.task) })).filter(c => c.task?.status !== "done"),
  };
}

const summary = (con: Database, r: Row) => {
  const b = fromRow(r);
  return { id: b.id, name: b.name, team_id: b.team_id, team: teamName(con, b.team_id), sprint_id: b.sprint_id, sprint: sprintName(con, b.sprint_id),
    created: b.created, finished: b.finished, cards: b.cards.length, actions: b.cards.filter(c => c.col === "actions").length };
};
function listJson(con: Database, team: string | undefined, t: number) {
  const rows = con.query("SELECT * FROM retros ORDER BY created DESC LIMIT ?").all(LIST_MAX * 2) as Row[];
  const want = team === undefined || team === "" ? null : team === "none" ? "none" : Number(team);
  const keep = rows.filter(r => want === null || (want === "none" ? r.team_id === null : r.team_id === want));
  const open = keep.filter(r => r.finished === null);
  return {
    live: open.filter(r => present(r.id, t).length).length,
    boards: open.slice(0, LIST_MAX).map(r => ({ ...summary(con, r), here: present(r.id, t).length })),
    finished: keep.filter(r => r.finished !== null).sort((a, b) => (b.finished ?? 0) - (a.finished ?? 0)).slice(0, LIST_MAX).map(r => summary(con, r)),
  };
}

/** The team's last finished retro's actions, to carry into a new one. */
function lastActions(con: Database, team: number | null): Carried[] {
  const r = con.query("SELECT * FROM retros WHERE team_id IS ? AND finished IS NOT NULL ORDER BY finished DESC LIMIT 1").get(team) as Row | null;
  if (!r) return [];
  const b = fromRow(r);
  const left = b.carried.filter(c => !c.task || taskNow(con, c.task)?.status !== "done");
  return [...left, ...b.cards.filter(c => c.col === "actions").map(c => ({ id: c.id, text: c.text, from: b.name, owner: c.owner, task: c.task }))]
    .filter(c => !c.task || taskNow(con, c.task)?.status !== "done");
}

function create(con: Database, b: Dict, me: Person, t: number): Reply {
  let team: number | null = me.team_id, sprint: number | null = null, name = txt(b.name, 120);
  if (b.sprint_id !== undefined && b.sprint_id !== null) {
    if (!moduleOn(con, "calendar")) return err(400, "Sprints come from the Calendar, which is off; name the retro instead");
    const s = typeof b.sprint_id === "number" ? sprintById(con, b.sprint_id) : null;
    if (!s) return err(404, "Sprint not found");
    sprint = s.id; team = s.team_id; name ||= s.name;
  } else if (b.team_id !== undefined) {
    if (b.team_id !== null && (typeof b.team_id !== "number" || !teamName(con, b.team_id))) return err(404, "Team not found");
    team = b.team_id;
  }
  if (!name) return err(400, "Name the retro");
  const id = newId();
  const data = { by_name: display(me), cols: COLS.map(([cid, n]) => ({ id: cid, name: n })), hidden: b.hidden !== false, revealed: false, ends: null,
    cards: [], carried: lastActions(con, team) };
  con.query("INSERT INTO retros(id, name, team_id, sprint_id, created, created_by, finished, rev, data) VALUES (?, ?, ?, ?, ?, ?, NULL, 1, ?)")
    .run(id, name, team, sprint, t, me.id, JSON.stringify(data));
  const nb = load(con, id)!;
  touch(nb, me, t);
  return [view(con, nb, me, t), 201];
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
  items.push({ id: item, type: "task", parent: feat.id, name: head(c.text, 200), owner, status: "todo", deps: [],
    notes: `From the retro "${b.name}" (Retrospectives).` });
  data.items = items;
  savePlan(con, r.id, data, head(`${user} via Retrospectives`, 200), `Retrospectives: ${b.name}`);
  c.task = { plan: r.id, plan_name: r.name, item, feature: txt(feat.name, 200) };
  c.owner = owner;
  return null;
}
/** Take the task back out of its plan (Undo), with any links to it. */
function untask(con: Database, user: string, b: Board, c: Card): Reply | null {
  if (!c.task) return err(409, "That action isn't a task");
  const r = planById(con, c.task.plan);
  if (r) {
    const data = loads(r.data) as Dict, items = (get(data, "items", []) as Dict[]);
    if (items.some(x => isDict(x) && x.id === c.task!.item)) {
      data.items = items.filter(x => !isDict(x) || x.id !== c.task!.item).map(x => isDict(x) && Array.isArray(x.deps)
        ? { ...x, deps: x.deps.filter(d => !isDict(d) || d.id !== c.task!.item) } : x);
      savePlan(con, r.id, data, head(`${user} via Retrospectives`, 200), `Retrospectives: ${b.name} (undo)`);
    }
  }
  c.task = null;
  return null;
}

/** The root of a card's group: the card it was dropped onto, or itself. */
const rootOf = (b: Board, c: Card) => (c.group ? b.cards.find(x => x.id === c.group) ?? c : c);

function cardAct(con: Database, user: string, b: Board, me: Person, method: string, rest: string[], body: Dict): Reply | null {
  const c = b.cards.find(x => x.id === rest[0]);
  if (!c) return err(404, "Card not found");
  const act = rest.slice(1).join("/");
  const hiddenToMe = b.hidden && !b.revealed && c.by !== me.id;
  if (act === "" && method === "PATCH") {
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
      if (!COLS.some(([id]) => id === body.col)) return err(400, `col must be one of ${COLS.map(x => x[0]).join(", ")}`);
      c.col = body.col as ColId;
      c.group = null;
      for (const k of b.cards) if (k.group === c.id) k.col = c.col;
    }
    return null;
  }
  if (act === "" && method === "DELETE") {
    if (c.by !== me.id && b.by !== me.id && me.role !== "admin") return err(403, "Only who wrote a card or the facilitator can remove it");
    b.cards = b.cards.filter(x => x.id !== c.id);
    for (const k of b.cards) if (k.group === c.id) k.group = null;
    return null;
  }
  if (method !== "POST" && !(act === "task" && method === "DELETE")) return err(404, "Unknown endpoint");
  if (act === "vote") {
    if (typeof body.on !== "boolean") return err(400, "on must be true or false");
    if (hiddenToMe) return err(409, "Reveal the cards first");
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
  if (act === "group") {
    if (hiddenToMe) return err(409, "Reveal the cards before grouping them");
    if (body.into === null) { c.group = null; return null }
    const into = b.cards.find(x => x.id === body.into);
    if (!into) return err(404, "Card not found");
    const root = rootOf(b, into);
    if (root.id === c.id) return err(400, "A card can't go into its own group");
    if (b.hidden && !b.revealed && root.by !== me.id) return err(409, "Reveal the cards before grouping them");
    // The card's own group comes along.
    for (const k of b.cards) if (k.group === c.id) k.group = root.id;
    c.group = root.id;
    c.col = root.col;
    for (const k of b.cards) if (k.group === root.id) k.col = root.col;
    return null;
  }
  if (act === "task" && method === "POST") return hiddenToMe ? err(409, "Reveal the cards first") : toTask(con, user, b, c, body);
  if (act === "task" && method === "DELETE") return untask(con, user, b, c);
  return err(404, "Unknown endpoint");
}

/** /api/retros…: null for other paths. The caller has checked the module is on. */
export function routeRetros(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null, user: string): Reply | null {
  if (p[0] !== "retros") return null;
  if (!me) return err(404, "Retrospectives need a sign-in proxy (--trust-user-header)");
  const t = now();
  if (p.length === 1 && method === "GET") return [listJson(con, q.get("team"), t), 200];
  if (p.length === 1 && method === "POST") return create(con, b, me, t);
  const bd = load(con, p[1] ?? "");
  if (!bd) return err(404, "Retro not found");
  const act = p.slice(2).join("/");
  if (act === "" && method === "GET") {
    touch(bd, me, t);
    if (q.get("rev") === String(revOf(bd))) return [{ rev: revOf(bd), unchanged: true }, 200];
    return [view(con, bd, me, t), 200];
  }
  if (act === "join" && method === "POST") { touch(bd, me, t); return [view(con, bd, me, t), 200] }
  if (act === "leave" && method === "POST") {
    seatsOf(bd.id).seats.delete(me.id);
    checkHere(bd.id, t);
    return [{ left: bd.id }, 200];
  }
  if (bd.finished !== null) return method === "GET" ? err(404, "Unknown endpoint") : err(409, READ_ONLY);
  touch(bd, me, t);
  const fac = bd.by === me.id || me.role === "admin";
  const done = (): Reply => { store(con, bd); return [view(con, bd, me, t), 200] };
  if (act === "cards" && method === "POST") {
    if (!COLS.some(([id]) => id === b.col)) return err(400, `col must be one of ${COLS.map(x => x[0]).join(", ")}`);
    const text = txt(b.text, 500);
    if (!text) return err(400, "A card needs some words");
    if (bd.cards.length >= MAX_CARDS) return err(409, `A retro holds up to ${MAX_CARDS} cards`);
    bd.cards.push({ id: newId(), col: b.col as ColId, text, by: me.id, by_name: display(me), votes: [], group: null, task: null, owner: "" });
    return done();
  }
  if (p[2] === "cards" && p.length >= 4) {
    const bad = cardAct(con, user, bd, me, method, p.slice(3), b);
    return bad ?? done();
  }
  if (p[2] === "columns" && p.length === 4 && method === "PUT") {
    const col = bd.cols.find(x => x.id === p[3]);
    if (!col) return err(404, "Column not found");
    const name = txt(b.name, 60);
    if (!name) return err(400, "Name the column");
    col.name = name;
    return done();
  }
  if (method !== "POST") return err(404, "Unknown endpoint");
  if (!["reveal", "options", "finish"].includes(act)) return err(404, "Unknown endpoint");
  if (!fac) return err(403, "Only the facilitator can do that");
  if (act === "reveal") { bd.revealed = true; return done() }
  if (act === "finish") {
    bd.finished = t;
    bd.revealed = true;
    bd.ends = null;
    here.delete(bd.id);
    return done();
  }
  // options
  if (b.hidden !== undefined) {
    if (typeof b.hidden !== "boolean") return err(400, "hidden must be true or false");
    bd.hidden = b.hidden;
    if (b.hidden) bd.revealed = false;
  }
  if (b.timer !== undefined) {
    if (b.timer !== 0 && (typeof b.timer !== "number" || !Number.isInteger(b.timer) || b.timer < TIMER_MIN || b.timer > TIMER_MAX)) {
      return err(400, `timer must be 0 (off) or whole seconds from ${TIMER_MIN} to ${TIMER_MAX}`);
    }
    bd.ends = b.timer ? t + b.timer : null;
  }
  return done();
}
