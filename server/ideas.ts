// Ideas (#390, decision 139): a team's list of ideas, each with who asked, votes from people signed in and a status
// (new, considering, planned, declined). *Promote* makes it a task (under a feature) or a feature (under an objective)
// in a plan the person can edit (#375), through the normal plan save, with the idea named in its notes; the idea links
// to it and turns planned. A team's ideas are for whoever can see the team, one with no team for anyone signed in, like
// Retrospectives. Live by polling like Standup: GET /api/ideas?rev=N answers {rev, unchanged: true} until any
// changed, or the people or teams did.
import type { Database } from "bun:sqlite";
import { can, canSee, type Person } from "./access";
import { latest } from "./changes";
import { get, head, isDict, loads, now, strip, type Dict } from "./compat";
import { display, signed } from "./people";
import { needFields, needPlan } from "./planaccess";
import { planById, savePlan } from "./plans";
import { err, type Reply } from "./routes";
import { SCORE_KEYS, scoreFrom, type FactorModel } from "../shared/score";

export const IDEAS_SCHEMA = `
CREATE TABLE IF NOT EXISTS ideas(
  id TEXT PRIMARY KEY, team_id INTEGER, title TEXT NOT NULL, created REAL NOT NULL, created_by INTEGER NOT NULL,
  updated REAL NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_ideas_team ON ideas(team_id, status);
`;

export const STATUSES = ["new", "considering", "planned", "declined"] as const;
type Status = (typeof STATUSES)[number];
export const TITLE_LEN = 200, DESC_LEN = 5000, IDEAS_MAX = 1000;
/** Product discovery (#422): when an idea is meant for (now, next, later, or not sorted yet: null), and its value and
 * effort, each 1 (low) to 5 (high) or null, for the value/effort matrix. */
export const HORIZONS = ["now", "next", "later"] as const;
type Horizon = (typeof HORIZONS)[number];
const score = (v: unknown): number | null | undefined => (v === null ? null : typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5 ? v : undefined);
const ID = /^[\w-]{1,64}$/;

/** What the plan item it became was, when made: a task under a feature or a feature under an objective. */
export interface Promoted { plan: string; plan_name: string; item: string; type: "task" | "feat" }
/** An idea's optional score (#388): a model and the factor values set so far, by SCORE_KEYS key. */
export interface Score { model: FactorModel; v: Record<string, number> }
/** The data column: the parts that change besides title and status. by_name: who added it, as shown then. */
export interface Data { description: string; asked_by: string; by_name: string; votes: number[]; promoted: Promoted | null;
  /** #422; absent on ideas added before. */
  horizon?: Horizon | null; value?: number | null; effort?: number | null; score?: Score | null }

/** Largest factor value. */
const FACTOR_MAX = 1e9;
/** A score as sent or stored, made whole: null for none, undefined when it doesn't look like one. */
function scoreArg(v: unknown): Score | null | undefined {
  if (v === null) return null;
  if (!isDict(v) || (v.model !== "rice" && v.model !== "wsjf") || (v.v !== undefined && !isDict(v.v))) return undefined;
  const model: FactorModel = v.model, out: Record<string, number> = {}, src = (v.v ?? {});
  for (const k of SCORE_KEYS[model]) {
    const n = src[k];
    if (n === undefined || n === null) continue;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > FACTOR_MAX) return undefined;
    out[k] = n;
  }
  return { model, v: out };
}
const scoreJson = (s: Score | null | undefined) =>
  s ? { model: s.model, v: s.v, value: scoreFrom(s.model, SCORE_KEYS[s.model].map(k => s.v[k])) } : null;
interface Row { id: string; team_id: number | null; title: string; created: number; created_by: number; updated: number; status: Status; data: string }

const START = Math.floor(now() * 1000);
let bumps = 0;
const rev = (con: Database) => START + bumps + latest(con);

const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
const txt = (v: unknown, n: number) => (typeof v === "string" ? head(strip(v), n) : "");
const isStatus = (v: unknown): v is Status => STATUSES.includes(v as Status);
const teamName = (con: Database, id: number | null) =>
  id === null ? null : (con.query("SELECT name FROM teams WHERE id=?").get(id) as { name: string } | null)?.name ?? null;
const sees = (me: Person, team: number | null) => team === null || canSee(me, { team_id: team });
/** Who may change or delete an idea: who added it, the PM of its team, or an admin. */
const mayEdit = (me: Person, r: Row) => r.created_by === me.id || (r.team_id === null ? me.role === "admin" : can(me, "team", { team_id: r.team_id }));

/** Each plan one request reads, once: null when it was deleted; seen false when `me` can't view it (#375). */
type PlanCache = Map<string, { seen: boolean; name: string; items: Set<unknown> } | null>;
function planOf(con: Database, me: Person, pid: string, cache: PlanCache) {
  if (!cache.has(pid)) {
    const r = planById(con, pid);
    cache.set(pid, r ? { seen: !needPlan(con, me, pid, "view"), name: r.name, items: new Set((get(loads(r.data), "items", []) as Dict[]).filter(isDict).map(x => x.id)) } : null);
  }
  return cache.get(pid) ?? null;
}

function promotedJson(con: Database, ref: Promoted | null, me: Person, cache: PlanCache): Dict | null {
  if (!ref) return null;
  const p = planOf(con, me, ref.plan, cache), gone = !p || !p.items.has(ref.item);
  // A plan `me` can't view: only whether the item is still there, nothing of the plan.
  if (!p?.seen) return { plan: null, plan_name: null, item: ref.item, type: ref.type, gone };
  return { plan: ref.plan, plan_name: p.name, item: ref.item, type: ref.type, gone };
}

function json(con: Database, r: Row, me: Person, cache: PlanCache = new Map()): Dict {
  const d = loads(r.data) as Data;
  return { id: r.id, team_id: r.team_id, team: teamName(con, r.team_id), title: r.title, description: d.description, asked_by: d.asked_by, by_name: d.by_name,
    created: r.created, updated: r.updated, status: r.status, votes: d.votes.length, voted: d.votes.includes(me.id), can_edit: mayEdit(me, r),
    promoted: promotedJson(con, d.promoted, me, cache), horizon: d.horizon ?? null, value: d.value ?? null, effort: d.effort ?? null, score: scoreJson(d.score) };
}

function listJson(con: Database, me: Person, team: string | undefined): Dict {
  // Ideas of teams `me` can see, and those with no team; ?team= (an id, or none) narrows them.
  const where = ["(team_id IS NULL" + (me.role === "admin" ? " OR 1)" : me.team_id === null ? ")" : " OR team_id=?)")], args: (number | null)[] = me.role !== "admin" && me.team_id !== null ? [me.team_id] : [];
  if (team === "none") where.push("team_id IS NULL");
  else if (team) { where.push("team_id=?"); args.push(Number(team)) }
  const rows = con.query(`SELECT * FROM ideas WHERE ${where.join(" AND ")} ORDER BY json_array_length(data, '$.votes') DESC, created DESC LIMIT ?`).all(...args, IDEAS_MAX) as Row[];
  // Most votes first, then newest (sorted in SQL, so the limit keeps the most voted).
  const cache: PlanCache = new Map(), ideas = rows.map(r => json(con, r, me, cache));
  return { rev: rev(con), statuses: STATUSES, ideas };
}

const store = (con: Database, r: Row, d: Data, t: number) => {
  r.updated = t;
  r.data = JSON.stringify(d);
  con.query("UPDATE ideas SET title=?, status=?, updated=?, data=? WHERE id=?").run(r.title, r.status, t, r.data, r.id);
  bumps++;
};

function create(con: Database, me: Person, b: Dict, t: number): Reply {
  const title = txt(b.title, TITLE_LEN);
  if (!title) return err(400, "Give the idea a title");
  let team = me.team_id;
  if (b.team_id !== undefined) {
    if (b.team_id !== null && (typeof b.team_id !== "number" || !teamName(con, b.team_id))) return err(404, "Team not found");
    team = b.team_id;
  }
  if (!sees(me, team)) return err(403, "You can only add an idea for a team you can see");
  const id = newId(), data: Data = { description: txt(b.description, DESC_LEN), asked_by: txt(b.asked_by, 200) || display(me), by_name: signed(me), votes: [], promoted: null };
  con.query("INSERT INTO ideas(id, team_id, title, created, created_by, updated, status, data) VALUES (?, ?, ?, ?, ?, ?, 'new', ?)").run(id, team, title, t, me.id, t, JSON.stringify(data));
  bumps++;
  return [json(con, con.query("SELECT * FROM ideas WHERE id=?").get(id) as Row, me), 201];
}

function edit(con: Database, me: Person, r: Row, d: Data, b: Dict, t: number): Reply {
  if (!mayEdit(me, r)) return err(403, "Only who added the idea, the team's PM or an admin can change it");
  if (b.title !== undefined) { const v = txt(b.title, TITLE_LEN); if (!v) return err(400, "Give the idea a title"); r.title = v }
  if (b.status !== undefined) { if (!isStatus(b.status)) return err(400, `status must be one of ${STATUSES.join(", ")}`); r.status = b.status }
  if (b.description !== undefined) d.description = txt(b.description, DESC_LEN);
  if (b.asked_by !== undefined) d.asked_by = txt(b.asked_by, 200);
  if (b.horizon !== undefined) { if (b.horizon !== null && !HORIZONS.includes(b.horizon as Horizon)) return err(400, "horizon must be now, next, later or null"); d.horizon = b.horizon as Horizon | null }
  for (const k of ["value", "effort"] as const) {
    if (b[k] === undefined) continue;
    const v = score(b[k]);
    if (v === undefined) return err(400, `${k} must be a whole number from 1 to 5, or null`);
    d[k] = v;
  }
  if (b.score !== undefined) {
    const s = scoreArg(b.score);
    if (s === undefined) return err(400, "score must be null or {model: rice or wsjf, v: {factor: number from 0}}");
    d.score = s;
  }
  store(con, r, d, t);
  return [json(con, r, me), 200];
}

/** POST /api/ideas/<id>/promote {plan, type, parent}: a task under the feature `parent`, or a feature under the
 * objective `parent`, named after the idea. */
function promote(con: Database, me: Person, user: string, r: Row, d: Data, b: Dict, t: number): Reply {
  if (!mayEdit(me, r)) return err(403, "Only who added the idea, the team's PM or an admin can promote it");
  if (d.promoted && promotedJson(con, d.promoted, me, new Map())?.gone === false) return err(409, "That idea is already in a plan");
  const type = b.type === "feat" ? "feat" : b.type === "task" ? "task" : null;
  if (!type) return err(400, "type must be task or feat");
  const pid = typeof b.plan === "string" ? b.plan : "";
  const no = needPlan(con, me, pid, "edit");
  if (no) return no;
  const p = planById(con, pid)!;
  if (p.archived) return err(409, "That plan is archived");
  const data = loads(p.data) as Dict, items = get(data, "items", []) as Dict[];
  const want = type === "task" ? "feat" : "obj";
  const parent = items.find(x => isDict(x) && x.id === b.parent && x.type === want);
  if (!parent) return err(404, type === "task" ? "Feature not found in that plan" : "Objective not found in that plan");
  const item = "idea-" + newId(), notes = `From the idea "${r.title}" (Ideas), asked by ${d.asked_by || d.by_name}.${d.description ? "\n\n" + d.description : ""}`;
  items.push({ id: item, type, parent: parent.id, name: head(r.title, 200), notes: head(notes, 10000), deps: [], ...(type === "task" ? { status: "todo" } : {}) });
  data.items = items;
  // Field locks (#421, #625): a new item is a structure change, as in a plain save.
  const lk = needFields(me, p, loads(p.data), data);
  if (lk) return lk;
  savePlan(con, pid, data, head(`${user} via Ideas`, 200), `Ideas: ${r.title}`, false, me);
  d.promoted = { plan: pid, plan_name: p.name, item, type };
  if (r.status !== "planned") r.status = "planned";
  store(con, r, d, t);
  return [json(con, r, me), 200];
}

/** /api/ideas…: null for other paths. The caller has checked the module is on. */
export function routeIdeas(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null, user: string): Reply | null {
  if (p[0] !== "ideas") return null;
  if (!me) return err(404, "Ideas need a sign-in proxy (--trust-user-header)");
  const t = now();
  if (p.length === 1 && method === "GET") return q.get("rev") === String(rev(con)) ? [{ rev: rev(con), unchanged: true }, 200] : [listJson(con, me, q.get("team")), 200];
  if (p.length === 1 && method === "POST") return create(con, me, b, t);
  const r = con.query("SELECT * FROM ideas WHERE id=?").get(p[1] ?? "") as Row | null;
  if (!r || !sees(me, r.team_id)) return err(404, "Idea not found");
  const d = loads(r.data) as Data, act = p.slice(2).join("/");
  if (act === "" && method === "PATCH") return edit(con, me, r, d, b, t);
  if (act === "" && method === "DELETE") {
    if (!mayEdit(me, r)) return err(403, "Only who added the idea, the team's PM or an admin can delete it");
    con.query("DELETE FROM ideas WHERE id=?").run(r.id);
    bumps++;
    return [{ deleted: r.id }, 200];
  }
  if (act === "vote" && method === "POST") {
    if (typeof b.on !== "boolean") return err(400, "on must be true or false");
    d.votes = b.on ? [...new Set([...d.votes, me.id])] : d.votes.filter(v => v !== me.id);
    store(con, r, d, t);
    return [json(con, r, me), 200];
  }
  if (act === "promote" && method === "POST") return promote(con, me, user, r, d, b, t);
  return err(404, "Unknown endpoint");
}

/** Every idea for the admin's team-data backup: its team by name, people (who added it, who voted) by sign-in id. */
export function exportIdeas(con: Database): Dict[] {
  const login = new Map((con.query("SELECT id, login FROM people").all() as { id: number; login: string }[]).map(x => [x.id, x.login]));
  return (con.query("SELECT i.*, t.name team FROM ideas i LEFT JOIN teams t ON t.id=i.team_id ORDER BY i.created").all() as (Row & { team: string | null })[]).map(r => {
    const d = loads(r.data) as Data;
    return { id: r.id, team: r.team, title: r.title, created: r.created, created_by: login.get(r.created_by) ?? null, updated: r.updated, status: r.status,
      description: d.description, asked_by: d.asked_by, by_name: d.by_name, votes: d.votes.map(v => login.get(v)).filter(v => v !== undefined), promoted: d.promoted,
      horizon: d.horizon ?? null, value: d.value ?? null, effort: d.effort ?? null, score: d.score ?? null };
  });
}

/** Add the file's ideas that aren't here; returns how many. One whose team or adder isn't here is skipped. */
export function restoreIdeas(con: Database, items: unknown, ctx: { teamId(name: unknown): number | null; personId(login: unknown): number | null; skip(): void }): number {
  let added = 0;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  for (const x of Array.isArray(items) ? items.filter(isDict) : []) {
    const team = x.team === null ? null : ctx.teamId(x.team), by = ctx.personId(x.created_by), title = txt(x.title, TITLE_LEN), created = num(x.created);
    if (typeof x.id !== "string" || !ID.test(x.id) || (x.team !== null && team === null) || by === null || !title || created === null) { ctx.skip(); continue }
    if (con.query("SELECT 1 FROM ideas WHERE id=?").get(x.id)) continue;
    const pr = x.promoted;
    const promoted: Promoted | null = isDict(pr) && typeof pr.plan === "string" && ID.test(pr.plan) && typeof pr.item === "string" && ID.test(pr.item)
      ? { plan: pr.plan, plan_name: txt(pr.plan_name, 200), item: pr.item, type: pr.type === "feat" ? "feat" : "task" } : null;
    const votes = [...new Set((Array.isArray(x.votes) ? x.votes : []).map(v => ctx.personId(v)).filter((v): v is number => v !== null))];
    const data: Data = { description: txt(x.description, DESC_LEN), asked_by: txt(x.asked_by, 200), by_name: txt(x.by_name, 200), votes, promoted,
      horizon: HORIZONS.includes(x.horizon as Horizon) ? x.horizon as Horizon : null, value: score(x.value) ?? null, effort: score(x.effort) ?? null, score: scoreArg(x.score) ?? null };
    con.query("INSERT INTO ideas(id, team_id, title, created, created_by, updated, status, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(x.id, team, title, created, by, num(x.updated) ?? created, isStatus(x.status) ? x.status : "new", JSON.stringify(data));
    added++;
  }
  if (added) bumps++;
  return added;
}
