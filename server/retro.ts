// Retrospectives (#329): a live board per team and sprint, for whoever can see the team (one with no team: anyone signed
// in), like Scrum poker (decision 100).
// Unlike poker sessions, retros are records: each board is a row in the retros table, written on every change, so a
// board survives a restart and a finished one is kept, read-only. Who is here lives only in this process's memory.
// Live updates are polling (decision 92): GET /api/retros/<id>?rev=N answers {rev, unchanged: true} until something
// changed. The revision is the stored one plus a count of comings and goings, so both only grow.
// Cards can be hidden until the facilitator (who started the board, or an admin) reveals them: until then everyone sees
// only their own cards' text. An action card can become a plan task through the normal plan save (a new revision, a
// version and the change log), and that can be undone while the board is open. A new board for a team starts with the
// open actions of the team's last finished retro.
import type { Database } from "bun:sqlite";
import { canSee, type Person } from "./access";
import { endRoom } from "./chat";
import { head, loads, now, type Dict } from "./compat";
import { moduleOn } from "./modules";
import { display, signed } from "./people";
import { err, type Reply } from "./routes";
import { cardAct, clearVotes, colArg, columnAct, COLS, DOTS, DOWNS, MAX_CARDS, fromRow, newId, taskNow, txt, used, type Board, type Carried, type Card, type ColId, type Data, type Row, type TaskRef } from "./retroCards";
import { needPlan } from "./planaccess";
import { sprintById, sprintTitle } from "./sprints";
import { PROMPT_LEN, RETRO_TEMPLATES, type RetroCol } from "../shared/retro";

/** Seen in the last 20 seconds is here. */
const HERE_S = 20;
/** Most cards on a board, boards listed of each kind, open boards one person may have started, actions carried over. */
const LIST_MAX = 100, OPEN_MAX = 20, CARRY_MAX = 50;
/** Added to every revision pollers see: a restart starts the comings-and-goings count over, and this keeps the
 * revision higher than any the page saw before (it only takes a newer one). */
const START = Math.floor(now() * 1000);
const TIMER_MIN = 10, TIMER_MAX = 3600;
const READ_ONLY = "This retro is finished; it's read-only";

interface Seat { id: number; name: string; seen: number }

export const RETRO_SCHEMA = `
CREATE TABLE IF NOT EXISTS retros(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, team_id INTEGER, sprint_id INTEGER, created REAL NOT NULL,
  created_by INTEGER NOT NULL, finished REAL, rev INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_retros_team ON retros(team_id, finished);
CREATE TABLE IF NOT EXISTS retro_templates(
  id TEXT PRIMARY KEY, team_id INTEGER, name TEXT NOT NULL, cols TEXT NOT NULL, created REAL NOT NULL, created_by INTEGER NOT NULL);
`;
/** Team templates (#385): most per team, and a name's length. */
const TPL_MAX = 30, TPL_NAME = 60;
interface TplRow { id: string; team_id: number | null; name: string; cols: string; created: number; created_by: number }

/** Who is at each board, and how often that changed: part of the revision pollers see. */
const here = new Map<string, { seats: Map<number, Seat>; key: string; moves: number }>();

const load = (con: Database, id: string) => {
  const r = con.query("SELECT * FROM retros WHERE id=?").get(id) as Row | null;
  return r ? fromRow(r) : null;
};
function store(con: Database, b: Board) {
  const data: Data = { by_name: b.by_name, cols: b.cols, hidden: b.hidden, revealed: b.revealed, ends: b.ends, cards: b.cards, carried: b.carried };
  b.rev++;
  con.query("UPDATE retros SET name=?, finished=?, archived=?, rev=?, data=? WHERE id=?").run(b.name, b.finished, b.archived, b.rev, JSON.stringify(data), b.id);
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
const revOf = (b: Board) => START + b.rev + (here.get(b.id)?.moves ?? 0);
/** Retros are team data (like the Calendar): a team's board is for whoever can see the team; one with no team is for
 * anyone signed in. */
const sees = (me: Person, team: number | null) => team === null || canSee(me, { team_id: team });

const teamName = (con: Database, id: number | null) =>
  id === null ? null : (con.query("SELECT name FROM teams WHERE id=?").get(id) as { name: string } | null)?.name ?? null;
const sprintName = (con: Database, id: number | null) => { const s = id === null ? null : sprintById(con, id); return s ? sprintTitle(s) : null };

const taskJson = (con: Database, ref: TaskRef | null, me: Person) => {
  if (!ref) return null;
  // A plan `me` can't view (#375): only that the action became a task somewhere, nothing of the plan's.
  if (needPlan(con, me, ref.plan, "view")) return { plan: ref.plan, plan_name: null, item: ref.item, feature: "", gone: false, status: null };
  const it = taskNow(con, ref);
  return { plan: ref.plan, plan_name: ref.plan_name, item: ref.item, feature: ref.feature, gone: !it, status: it ? txt(it.status, 20) || "todo" : null };
};

const commentsJson = (c: Card, me: Person, fac: boolean) =>
  (c.comments ?? []).map(x => ({ id: x.id, by_name: x.by_name, text: x.text, at: x.at, mine: x.by === me.id, can_delete: x.by === me.id || fac }));

/** The board as `me` sees it: a hidden card (someone else's, before the reveal) is only where it is and its dots. */
function view(con: Database, b: Board, me: Person, t: number): Dict {
  const hide = b.hidden && !b.revealed && b.finished === null;
  const fac = b.by === me.id || me.role === "admin";
  return {
    id: b.id, name: b.name, rev: revOf(b), team_id: b.team_id, team: teamName(con, b.team_id), sprint_id: b.sprint_id, sprint: sprintName(con, b.sprint_id),
    created: b.created, finished: b.finished, facilitator: b.by_name, can_facilitate: fac, columns: b.cols, hidden: b.hidden, revealed: b.revealed,
    ends_in: b.ends === null ? null : Math.max(0, Math.round((b.ends - t) * 10) / 10), dots: DOTS,
    dots_left: DOTS - used(b, me.id, false), downs: DOWNS, downs_left: DOWNS - used(b, me.id, true), archived: b.archived,
    here: present(b.id, t).length,
    people: present(b.id, t).sort((x, y) => x.name.localeCompare(y.name) || x.id - y.id).map(p => ({ id: p.id, name: p.name, me: p.id === me.id })),
    cards: b.cards.map(c => {
      const mine = c.by === me.id, shown = !hide || mine;
      const downs = c.downs ?? [];
      return { id: c.id, col: c.col, text: shown ? c.text : null, by_name: shown ? c.by_name : null, mine, votes: c.votes.length,
        voted: c.votes.filter(v => v === me.id).length, downs: downs.length, downed: downs.filter(v => v === me.id).length,
        group: shown ? c.group : null, owner: shown ? c.owner : "", task: shown ? taskJson(con, c.task, me) : null,
        // A hidden card's thread stays hidden with it: no words, no count.
        comments: shown ? commentsJson(c, me, fac) : null };
    }),
    // Carried actions done on their plan since are left out; the rest stay until the board is finished.
    carried: b.carried.map(c => ({ ...c, task: taskJson(con, c.task, me) })).filter(c => c.task?.status !== "done"),
  };
}

/** A board in the list: its facts, and its columns with their card counts for the lobby's preview (#394). A column with no
 * tone of its own has tone null and takes the page's default. */
const summary = (con: Database, r: Row, me: Person) => {
  const b = fromRow(r);
  return { id: b.id, name: b.name, team_id: b.team_id, team: teamName(con, b.team_id), sprint_id: b.sprint_id, sprint: sprintName(con, b.sprint_id),
    created: b.created, finished: b.finished, archived: b.archived, cards: b.cards.length, actions: b.cards.filter(c => c.col === "actions").length,
    columns: b.cols.map(c => ({ id: c.id, name: c.name, tone: c.tone ?? null, cards: b.cards.filter(x => x.col === c.id).length })),
    can_facilitate: b.by === me.id || me.role === "admin" };
};
function listJson(con: Database, me: Person, team: string | undefined, t: number) {
  // Boards of teams `me` can see, and boards with no team; ?team= (an id, or none) narrows it.
  const where = ["(team_id IS NULL" + (me.role === "admin" ? " OR 1)" : me.team_id === null ? ")" : " OR team_id=?)")], args: (number | null)[] = me.role !== "admin" && me.team_id !== null ? [me.team_id] : [];
  if (team === "none") where.push("team_id IS NULL");
  else if (team) { where.push("team_id=?"); args.push(Number(team)) }
  const rows = (cond: string, order: string) => con.query(`SELECT * FROM retros WHERE ${[...where, cond].join(" AND ")} ORDER BY ${order} DESC LIMIT ?`).all(...args, LIST_MAX) as Row[];
  const open = rows("finished IS NULL", "created");
  return {
    live: open.filter(r => present(r.id, t).length).length,
    boards: open.map(r => ({ ...summary(con, r, me), here: present(r.id, t).length })),
    finished: rows("finished IS NOT NULL AND archived IS NULL", "finished").map(r => summary(con, r, me)),
    archived: rows("archived IS NOT NULL", "archived").map(r => summary(con, r, me)),
  };
}

/** The team's last finished retro's actions, to carry into a new one. */
function lastActions(con: Database, team: number | null): Carried[] {
  const r = con.query("SELECT * FROM retros WHERE team_id IS ? AND finished IS NOT NULL ORDER BY finished DESC LIMIT 1").get(team) as Row | null;
  if (!r) return [];
  const b = fromRow(r);
  const left = b.carried.filter(c => !c.task || taskNow(con, c.task)?.status !== "done");
  return [...left, ...b.cards.filter(c => c.col === "actions").map(c => ({ id: c.id, text: c.text, from: b.name, owner: c.owner, task: c.task }))]
    .filter(c => !c.task || taskNow(con, c.task)?.status !== "done").slice(0, CARRY_MAX);
}

function create(con: Database, b: Dict, me: Person, t: number): Reply {
  let team: number | null = me.team_id, sprint: number | null = null, name = txt(b.name, 120), src: Board | null = null;
  // Clone (#394): a new board with another's columns (names, colours, prompts) for the same team; no cards, no sprint.
  if (b.clone !== undefined) {
    src = typeof b.clone === "string" ? load(con, b.clone) : null;
    if (!src || !sees(me, src.team_id)) return err(404, "Retro not found");
    team = src.team_id; name ||= txt(`${src.name} (copy)`, 120);
  } else if (b.sprint_id !== undefined && b.sprint_id !== null) {
    if (!moduleOn(con, "calendar")) return err(400, "Sprints come from the Calendar, which is off; name the retro instead");
    const s = typeof b.sprint_id === "number" ? sprintById(con, b.sprint_id) : null;
    if (!s) return err(404, "Sprint not found");
    sprint = s.id; team = s.team_id; name ||= sprintTitle(s);
  } else if (b.team_id !== undefined) {
    if (b.team_id !== null && (typeof b.team_id !== "number" || !teamName(con, b.team_id))) return err(404, "Team not found");
    team = b.team_id;
  }
  if (!sees(me, team)) return err(403, "You can only start a retro for a team you can see");
  if (!name) return err(400, "Name the retro");
  if ((con.query("SELECT COUNT(*) n FROM retros WHERE created_by=? AND finished IS NULL").get(me.id) as { n: number }).n >= OPEN_MAX) {
    return err(409, `You have ${OPEN_MAX} open retros; finish one first`);
  }
  let cols: RetroCol[] = src ? src.cols.map(c => ({ ...c })) : COLS.map(([cid, n]) => ({ id: cid, name: n }));
  if (!src && b.template !== undefined && b.template !== "default") {
    const builtin = RETRO_TEMPLATES.find(x => x.id === b.template);
    const own = builtin || typeof b.template !== "string" ? null : con.query("SELECT * FROM retro_templates WHERE id=?").get(b.template) as TplRow | null;
    if (builtin) cols = builtin.cols.map(c => ({ ...c }));
    else if (own && sees(me, own.team_id)) cols = loads(own.cols) as RetroCol[];
    else return err(404, "Template not found");
  }
  const id = newId();
  const data = { by_name: signed(me), cols, hidden: b.hidden !== false, revealed: false, ends: null,
    cards: [], carried: lastActions(con, team) };
  con.query("INSERT INTO retros(id, name, team_id, sprint_id, created, created_by, finished, rev, data) VALUES (?, ?, ?, ?, ?, ?, NULL, 1, ?)")
    .run(id, name, team, sprint, t, me.id, JSON.stringify(data));
  const nb = load(con, id)!;
  touch(nb, me, t);
  return [view(con, nb, me, t), 201];
}
const tplJson = (con: Database, r: TplRow, me: Person) => ({ id: r.id, name: r.name, builtin: false, team_id: r.team_id, team: teamName(con, r.team_id),
  columns: loads(r.cols) as RetroCol[], can_delete: r.created_by === me.id || me.role === "admin" });

/** /api/retros/templates[/<id>]: the built-in templates and the team ones `me` can see (GET); DELETE removes a team one. */
function templateAct(con: Database, method: string, id: string | undefined, me: Person): Reply {
  if (id === undefined && method === "GET") {
    const rows = (con.query("SELECT * FROM retro_templates ORDER BY name COLLATE NOCASE, id").all() as TplRow[]).filter(r => sees(me, r.team_id));
    return [{ templates: [...RETRO_TEMPLATES.map(x => ({ id: x.id, name: x.name, builtin: true, columns: x.cols })), ...rows.map(r => tplJson(con, r, me))] }, 200];
  }
  if (id === undefined || method !== "DELETE") return err(404, "Unknown endpoint");
  const r = con.query("SELECT * FROM retro_templates WHERE id=?").get(id) as TplRow | null;
  if (!r || !sees(me, r.team_id)) return err(404, "Template not found");
  if (!tplJson(con, r, me).can_delete) return err(403, "Only who saved a template or an admin can delete it");
  con.query("DELETE FROM retro_templates WHERE id=?").run(id);
  return [{ deleted: id }, 200];
}

/** POST /api/retros/<id>/template {name}: the facilitator saves the board's columns (names, colours, prompts) as a
 * template for the board's team; the same name for that team replaces it. */
function saveTemplate(con: Database, bd: Board, b: Dict, me: Person, fac: boolean, t: number): Reply {
  if (!fac) return err(403, "Only the facilitator can do that");
  const name = txt(b.name, TPL_NAME);
  if (!name) return err(400, "Name the template");
  const same = con.query("SELECT id FROM retro_templates WHERE team_id IS ? AND name=?").get(bd.team_id, name) as { id: string } | null;
  if (!same && (con.query("SELECT COUNT(*) n FROM retro_templates WHERE team_id IS ?").get(bd.team_id) as { n: number }).n >= TPL_MAX) {
    return err(409, `A team holds up to ${TPL_MAX} templates`);
  }
  const cols = JSON.stringify(bd.cols.map(c => ({ id: c.id, name: c.name, ...(c.tone ? { tone: c.tone } : {}), ...(c.prompt ? { prompt: head(c.prompt, PROMPT_LEN) } : {}) })));
  const id = same?.id ?? newId();
  if (same) con.query("UPDATE retro_templates SET cols=? WHERE id=?").run(cols, id);
  else con.query("INSERT INTO retro_templates(id, team_id, name, cols, created, created_by) VALUES (?, ?, ?, ?, ?, ?)").run(id, bd.team_id, name, cols, t, me.id);
  return [tplJson(con, con.query("SELECT * FROM retro_templates WHERE id=?").get(id) as TplRow, me), same ? 200 : 201];
}

/** The board `id` for someone who may see its team; anyone else gets what a wrong link gets, invite link included. */
export function openRetro(con: Database, me: Person, id: string): Board | Reply {
  const bd = load(con, id);
  return bd && sees(me, bd.team_id) ? bd : err(404, "Retro not found");
}

/** /api/retros…: null for other paths. The caller has checked the module is on. */
export function routeRetros(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null, user: string): Reply | null {
  if (p[0] !== "retros") return null;
  if (!me) return err(404, "Retrospectives need a sign-in proxy (--trust-user-header)");
  const t = now();
  if (p.length === 1 && method === "GET") return [listJson(con, me, q.get("team"), t), 200];
  if (p.length === 1 && method === "POST") return create(con, b, me, t);
  if (p[1] === "templates") return templateAct(con, method, p[2], me);
  const bd = openRetro(con, me, p[1] ?? "");
  if (Array.isArray(bd)) return bd;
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
  const fac = bd.by === me.id || me.role === "admin";
  // A finished board can be archived (and back) or deleted by its facilitator or an admin (#359).
  if (act === "" && method === "DELETE") {
    if (!fac) return err(403, "Only the facilitator or an admin can delete a retro");
    if (bd.finished === null) return err(409, "Finish the retro before deleting it");
    con.query("DELETE FROM retros WHERE id=?").run(bd.id);
    here.delete(bd.id);
    return [{ deleted: bd.id }, 200];
  }
  if (act === "archive" && method === "POST") {
    if (!fac) return err(403, "Only the facilitator or an admin can archive a retro");
    if (bd.finished === null) return err(409, "Finish the retro before archiving it");
    if (typeof b.on !== "boolean") return err(400, "on must be true or false");
    bd.archived = b.on ? t : null;
    store(con, bd);
    return [view(con, bd, me, t), 200];
  }
  if (act === "template" && method === "POST") return saveTemplate(con, bd, b, me, fac, t);
  if (bd.finished !== null) return method === "GET" ? err(404, "Unknown endpoint") : err(409, READ_ONLY);
  touch(bd, me, t);
  const done = (): Reply => { store(con, bd); return [view(con, bd, me, t), 200] };
  if (act === "cards" && method === "POST") {
    const bad = colArg(bd, b.col);
    if (bad) return bad;
    const text = txt(b.text, 500);
    if (!text) return err(400, "A card needs some words");
    if (bd.cards.length >= MAX_CARDS) return err(409, `A retro holds up to ${MAX_CARDS} cards`);
    bd.cards.push({ id: newId(), col: b.col as ColId, text, by: me.id, by_name: signed(me), votes: [], group: null, task: null, owner: "" });
    return done();
  }
  if (p[2] === "cards" && p.length >= 4) {
    const bad = cardAct(con, user, bd, me, method, p.slice(3), b);
    return bad ?? done();
  }
  if (act === "votes" && method === "DELETE") { clearVotes(bd, me.id); return done() }
  if (p[2] === "columns" && p.length <= 4) return columnAct(con, bd, fac, method, p[3], b) ?? done();
  if (method !== "POST") return err(404, "Unknown endpoint");
  if (!["reveal", "options", "finish"].includes(act)) return err(404, "Unknown endpoint");
  if (!fac) return err(403, "Only the facilitator can do that");
  if (act === "reveal") { bd.revealed = true; return done() }
  if (act === "finish") {
    bd.finished = t;
    bd.revealed = true;
    bd.ends = null;
    // The seats go, but not the count of comings and goings: the revision must keep growing.
    seatsOf(bd.id).seats.clear();
    endRoom(`retro:${bd.id}`);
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
