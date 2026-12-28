// Objectives (#331, #370): what a team means to deliver in a period, each a title, committed or stretch, a planned
// business value (BV) of 1 to 10, the actual BV the PM enters at the period's end and the plan items behind it; and the
// team's fist-of-five confidence vote on that set. A team sets its objectives at one time level (decision 117): a PI
// (the default), a sprint, a calendar quarter or a year. Every set is addressed by a period key ("pi:4", "sprint:12",
// "quarter:2026-Q3", "year:2026"); PI sets keep their original tables (pi_objectives, pi_votes, pi_ballots) and the
// others live in parallel period_* tables, both behind one store adapter, so every route below has one code path.
// Shared team data with the team's permissions: the PM and admins change objectives and close the vote, the team sees
// them and votes. Live like Scrum poker (decision 92): a set's objectives and vote share one revision, and GET
// /api/objectives?…&rev=R answers {rev, unchanged: true} until something changed (and while `viewer` is the same person,
// role and team). The module needs the Calendar, which holds the PIs and sprints.
import type { Database } from "bun:sqlite";
import { ID } from "../shared/dashboard";
import { today } from "../shared/dates";
import { BV_MAX, BV_MIN, LEVELS, MAX_KRS, predictability, voteSummary, type KeyResult, type Level } from "../shared/objectives";
import { can, canSee, type Person } from "./access";
import { logTeamChange } from "./changes";
import { head, loads, now, strip, type Dict } from "./compat";
import { CFG } from "./config";
import { display, stale } from "./people";
import { piById } from "./pis";
import { err, type Reply } from "./routes";
import { needPlan, planLevel, type AccessRow } from "./planaccess";
import { sprintById, sprintTitle } from "./sprints";
import { periodsFor } from "../web/src/model/periods";

export const OBJECTIVES_SCHEMA = `
CREATE TABLE IF NOT EXISTS pi_objectives(
  id INTEGER PRIMARY KEY AUTOINCREMENT, team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  pi_id INTEGER NOT NULL REFERENCES pis(id) ON DELETE CASCADE, title TEXT NOT NULL, stretch INTEGER NOT NULL DEFAULT 0,
  planned_bv INTEGER NOT NULL, actual_bv INTEGER, items TEXT NOT NULL DEFAULT '[]', created REAL NOT NULL, updated REAL NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS ix_pi_objectives_pi ON pi_objectives(pi_id);
CREATE TABLE IF NOT EXISTS pi_votes(
  pi_id INTEGER PRIMARY KEY REFERENCES pis(id) ON DELETE CASCADE, closed INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS pi_ballots(
  pi_id INTEGER NOT NULL REFERENCES pis(id) ON DELETE CASCADE, person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  value INTEGER NOT NULL, reason TEXT, ts REAL NOT NULL, PRIMARY KEY(pi_id, person_id));
CREATE TABLE IF NOT EXISTS period_objectives(
  id INTEGER PRIMARY KEY AUTOINCREMENT, team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  period TEXT NOT NULL, title TEXT NOT NULL, stretch INTEGER NOT NULL DEFAULT 0,
  planned_bv INTEGER NOT NULL, actual_bv INTEGER, items TEXT NOT NULL DEFAULT '[]', created REAL NOT NULL, updated REAL NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS ix_period_objectives ON period_objectives(team_id, period);
CREATE TABLE IF NOT EXISTS period_votes(
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE, period TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(team_id, period));
CREATE TABLE IF NOT EXISTS period_ballots(
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE, period TEXT NOT NULL,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, value INTEGER NOT NULL, reason TEXT, ts REAL NOT NULL,
  PRIMARY KEY(team_id, period, person_id));
CREATE TRIGGER IF NOT EXISTS tr_sprint_objectives AFTER DELETE ON sprints BEGIN
  DELETE FROM period_objectives WHERE team_id=old.team_id AND period='sprint:' || old.id;
  DELETE FROM period_votes WHERE team_id=old.team_id AND period='sprint:' || old.id;
  DELETE FROM period_ballots WHERE team_id=old.team_id AND period='sprint:' || old.id;
END;
`;

export interface ObjectiveRow { id: number; team_id: number; pi_id?: number; period?: string; title: string; stretch: number; planned_bv: number; actual_bv: number | null; items: string; key_results: string; created: number; updated: number; rev: number }
export interface ItemRef { plan: string; item: string }

/** Where a set's rows live: PI sets in the original pi_* tables keyed by pi_id, the others in period_* keyed by team
 * and period. Everything else goes through the adapter. */
interface Store { obj: string; votes: string; ballots: string; key: string[]; objKey: string }
const PI_STORE: Store = { obj: "pi_objectives", votes: "pi_votes", ballots: "pi_ballots", key: ["pi_id"], objKey: "pi_id" };
const PERIOD_STORE: Store = { obj: "period_objectives", votes: "period_votes", ballots: "period_ballots", key: ["team_id", "period"], objKey: "period" };

/** One team's objectives and vote for one period. name: how History and the page call it ("PI 4", "Q3 2026"). */
export interface ObjSet { team_id: number; level: Level; period: string; name: string; pi_id: number | null; store: Store; keyVals: (number | string)[]; objVal: number | string }

const where = (s: ObjSet) => s.store.key.map(k => `${k}=?`).join(" AND ");

const QUARTER = /^quarter:(\d{4})-Q([1-4])$/, YEAR = /^year:(\d{4})$/, REF = /^(pi|sprint):(\d{1,15})$/;
/** The years a quarter or year key may name. */
export const YEAR_MIN = 2000, YEAR_MAX = 2100;
const BAD_PERIOD = "period must be pi:<id>, sprint:<id>, quarter:YYYY-Q1 to Q4 or year:YYYY";

const piSet = (team: number, pi: number, name: string): ObjSet =>
  ({ team_id: team, level: "pi", period: `pi:${pi}`, name, pi_id: pi, store: PI_STORE, keyVals: [pi], objVal: pi });
const periodSet = (team: number, level: Level, period: string, name: string): ObjSet =>
  ({ team_id: team, level, period, name, pi_id: null, store: PERIOD_STORE, keyVals: [team, period], objVal: period });

/** Team `team`'s set for period key `v`, or a 400 for a key that is malformed, out of range or names another team's
 * PI or sprint. */
export function setOf(con: Database, team: number, v: unknown): ObjSet | Reply {
  if (typeof v !== "string") return err(400, BAD_PERIOD);
  const r = REF.exec(v);
  if (r) {
    const id = Number(r[2]);
    if (r[1] === "pi") {
      const pi = piById(con, id);
      return pi && pi.team_id === team ? piSet(team, id, pi.name) : err(400, "That PI isn't this team's");
    }
    const sp = sprintById(con, id);
    return sp && sp.team_id === team ? periodSet(team, "sprint", `sprint:${id}`, sprintTitle(sp)) : err(400, "That sprint isn't this team's");
  }
  const q = QUARTER.exec(v), y = q ? null : YEAR.exec(v), year = Number((q ?? y)?.[1]);
  if (!(q || y) || year < YEAR_MIN || year > YEAR_MAX) return err(400, BAD_PERIOD);
  return q ? periodSet(team, "quarter", v, `Q${q[2]} ${year}`) : periodSet(team, "year", v, String(year));
}

/** The set an objective row belongs to (it was valid when stored; a sprint deleted since keeps its key as the name). */
function rowSet(con: Database, o: ObjectiveRow): ObjSet {
  if (o.pi_id !== undefined) return piSet(o.team_id, o.pi_id, piById(con, o.pi_id)?.name ?? `PI ${o.pi_id}`);
  const s = setOf(con, o.team_id, o.period);
  return Array.isArray(s) ? periodSet(o.team_id, (o.period!.split(":")[0] as Level), o.period!, o.period!) : s;
}

const NOT_ALLOWED = "Only an admin or the team's PM can change objectives";
/** The most plan items one objective links, and the longest reason a low vote gives. */
const MAX_ITEMS = 50, MAX_REASON = 500;
/** The most objectives one set holds. */
export const MAX_OBJECTIVES = 50;

/** An objective by id, from either store: ids are unique across both (newId). */
function objById(con: Database, id: number): ObjectiveRow | null {
  return con.query("SELECT * FROM pi_objectives WHERE id=?").get(id) as ObjectiveRow | null
    ?? con.query("SELECT * FROM period_objectives WHERE id=?").get(id) as ObjectiveRow | null;
}
export const setObjectives = (con: Database, s: ObjSet) =>
  con.query(`SELECT * FROM ${s.store.obj} WHERE ${where(s)} ORDER BY stretch, id`).all(...s.keyVals) as ObjectiveRow[];
export const refs = (o: ObjectiveRow) => loads(o.items) as ItemRef[];
export const krsOf = (o: ObjectiveRow) => loads(o.key_results) as KeyResult[];

/** The set's revision, moved by any change to its objectives or vote. */
export function bumpSet(con: Database, s: ObjSet) {
  const k = s.store.key.join(", ");
  con.query(`INSERT INTO ${s.store.votes}(${k}, rev) VALUES (${s.store.key.map(() => "?").join(", ")}, 1) ON CONFLICT(${k}) DO UPDATE SET rev=rev+1`).run(...s.keyVals);
}
const voteRow = (con: Database, s: ObjSet) =>
  (con.query(`SELECT closed, rev FROM ${s.store.votes} WHERE ${where(s)}`).get(...s.keyVals) as { closed: number; rev: number } | null) ?? { closed: 0, rev: 0 };

/** The next objective id, above every id either store has used, so /api/objectives/N names one objective. */
function newId(con: Database): number {
  const r = con.query(`SELECT MAX(n) n FROM (SELECT seq n FROM sqlite_sequence WHERE name IN ('pi_objectives', 'period_objectives')
    UNION ALL SELECT MAX(id) FROM pi_objectives UNION ALL SELECT MAX(id) FROM period_objectives)`).get() as { n: number | null };
  return (r.n ?? 0) + 1;
}

interface Fields { title: string; stretch: boolean; planned_bv: number; actual_bv: number | null; items: ItemRef[]; key_results: KeyResult[] }

/** Store a new objective in its set, bump the set and log it; the new row. */
export function insertObjective(con: Database, me: Person | null, s: ObjSet, f: Fields, ts: number): ObjectiveRow {
  const id = newId(con);
  con.query(`INSERT INTO ${s.store.obj}(id, team_id, ${s.store.objKey}, title, stretch, planned_bv, actual_bv, items, key_results, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, s.team_id, s.objVal, f.title, f.stretch ? 1 : 0, f.planned_bv, f.actual_bv, JSON.stringify(f.items), JSON.stringify(f.key_results), ts, ts);
  const o = objById(con, id)!;
  bumpSet(con, s);
  logTeamChange(con, me, "objective", id, s.team_id, null, objRec(o, s), ts);
  return o;
}

/** What the change log keeps of an objective; `pi` is the set's name at any level (History reads it). */
export const objRec = (o: ObjectiveRow, s: ObjSet): Dict =>
  ({ id: o.id, pi: s.name, ...(s.pi_id === null ? { period: s.period } : {}), title: o.title, stretch: !!o.stretch, planned_bv: o.planned_bv, actual_bv: o.actual_bv, items: refs(o), key_results: krsOf(o), rev: o.rev });

/** Each linked item with its plan's and its own name, looked up once per plan; null names when either is gone, or the
 * plan is one `me` can't view (#375). */
function itemsJson(con: Database, objs: ObjectiveRow[], me: Person): Map<number, Dict[]> {
  const plans = new Map<string, { name: string; items: Map<string, Dict> } | null>();
  const plan = (id: string) => {
    if (!plans.has(id)) {
      const row = con.query("SELECT name, data, access, creator_id, team_id FROM plans WHERE id=? AND scenario_of IS NULL").get(id) as ({ name: string; data: string } & AccessRow) | null;
      const r = row && planLevel(me, row) !== "none" ? row : null;
      const d = r ? loads(r.data) as Dict : null, list = Array.isArray(d?.items) ? (d.items as Dict[]) : [];
      plans.set(id, r ? { name: r.name, items: new Map(list.filter(i => i && typeof i === "object").map(i => [String(i.id), i])) } : null);
    }
    return plans.get(id)!;
  };
  return new Map(objs.map(o => [o.id, refs(o).map(r => {
    const p = plan(r.plan), it = p?.items.get(r.item);
    return { plan: r.plan, item: r.item, plan_name: p?.name ?? null, name: it ? (typeof it.name === "string" ? it.name : "") : null, type: it ? (typeof it.type === "string" ? it.type : "") : null };
  })]));
}

/** A PI objective keeps its original shape (pi_id); one at another level names its period instead. */
const objJson = (o: ObjectiveRow, items: Dict[]): Dict =>
  ({ id: o.id, ...(o.pi_id !== undefined ? { pi_id: o.pi_id } : { period: o.period }), team_id: o.team_id, title: o.title, stretch: !!o.stretch, planned_bv: o.planned_bv, actual_bv: o.actual_bv, items, key_results: krsOf(o), rev: o.rev });
const oneJson = (con: Database, id: number, me: Person) => { const o = objById(con, id)!; return objJson(o, itemsJson(con, [o], me).get(id)!) };

const canVote = (me: Person, s: ObjSet) => me.team_id === s.team_id;
/** Who the section was built for: it differs per person, role and team, so a cached one is only reused by the same. */
const viewer = (me: Person) => `${me.id}:${me.role}:${me.team_id ?? ""}`;

/** The set's objectives, predictability and vote as `me` sees them: the vote isn't anonymous, so everyone who sees the
 * set sees who voted what and why (#773). Asked by period key (`keyed`), it also names the period and its level; asked
 * by ?pi= it keeps its original shape. */
export function setSection(con: Database, me: Person, s: ObjSet, keyed: boolean): Dict {
  const objs = setObjectives(con, s), items = itemsJson(con, objs, me), v = voteRow(con, s), edit = can(me, "team", { team_id: s.team_id });
  const k = s.store.key.map(c => `b.${c}=?`).join(" AND ");
  const ballots = con.query(`SELECT b.person_id, b.value, b.reason, p.login, p.name, p.proxy_name FROM ${s.store.ballots} b JOIN people p ON p.id=b.person_id WHERE ${k} ORDER BY b.value, p.id`)
    .all(...s.keyVals) as { person_id: number; value: number; reason: string | null; login: string; name: string | null; proxy_name: string | null }[];
  const mine = ballots.find(b => b.person_id === me.id);
  return {
    ...(s.pi_id !== null ? { pi_id: s.pi_id } : {}), ...(keyed ? { period: s.period, level: s.level, name: s.name } : {}),
    team_id: s.team_id, rev: v.rev, viewer: viewer(me), can_edit: edit, can_vote: canVote(me, s),
    objectives: objs.map(o => objJson(o, items.get(o.id)!)),
    predictability: predictability(objs.map(o => ({ stretch: !!o.stretch, planned_bv: o.planned_bv, actual_bv: o.actual_bv }))),
    vote: {
      open: !v.closed, ...voteSummary(ballots.map(b => b.value)), mine: mine ? { value: mine.value, reason: mine.reason } : null,
      ballots: ballots.map(b => ({ person_id: b.person_id, name: display(b), value: b.value })),
      reasons: ballots.filter(b => b.reason).map(b => ({ person_id: b.person_id, name: display(b), value: b.value, reason: b.reason })),
    },
  };
}

const intIn = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/** The objective's fields from the body, each falling back to `was`. */
function fields(con: Database, b: Dict, was: ObjectiveRow | null, me: Person | null): Fields | Reply {
  const f: Fields = { title: was?.title ?? "", stretch: !!was?.stretch, planned_bv: was?.planned_bv ?? 0, actual_bv: was?.actual_bv ?? null, items: was ? refs(was) : [], key_results: was ? krsOf(was) : [] };
  if (Object.hasOwn(b, "title") || !was) {
    if (typeof b.title !== "string" || !strip(b.title)) return err(400, "An objective needs a title");
    f.title = head(strip(b.title), 200);
  }
  if (Object.hasOwn(b, "stretch")) {
    if (typeof b.stretch !== "boolean") return err(400, "stretch must be true or false");
    f.stretch = b.stretch;
  }
  if (Object.hasOwn(b, "planned_bv") || !was) {
    if (!intIn(b.planned_bv, BV_MIN, BV_MAX)) return err(400, `planned_bv must be a whole number from ${BV_MIN} to ${BV_MAX}`);
    f.planned_bv = b.planned_bv as number;
  }
  if (Object.hasOwn(b, "actual_bv")) {
    if (b.actual_bv !== null && !intIn(b.actual_bv, 0, BV_MAX)) return err(400, `actual_bv must be a whole number from 0 to ${BV_MAX}, or null`);
    f.actual_bv = b.actual_bv as number | null;
  }
  if (Object.hasOwn(b, "items")) {
    const r = itemRefs(con, b.items, f.items, me);
    if (!Array.isArray(r)) return err(400, r);
    f.items = r;
  }
  if (Object.hasOwn(b, "key_results")) {
    const k = keyResults(b.key_results);
    if (typeof k === "string") return err(400, k);
    f.key_results = k;
  }
  return f;
}

const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e9;
/** Key results from a body or a restore file (#407): each a name, a target above 0 and a current value from 0; or why not. */
export function keyResults(v: unknown): KeyResult[] | string {
  const bad = `key_results must be a list of at most ${MAX_KRS} {name, target, current}`;
  if (!Array.isArray(v) || v.length > MAX_KRS) return bad;
  const out: KeyResult[] = [];
  for (const x of v as unknown[]) {
    const r = x && typeof x === "object" ? x as Dict : {};
    if (typeof r.name !== "string" || !strip(r.name)) return "Each key result needs a name";
    if (!num(r.target) || (r.target as number) <= 0 || !num(r.current)) return "A key result's target is a number above 0 and its current value a number from 0";
    out.push({ name: head(strip(r.name), 200), target: r.target as number, current: r.current as number });
  }
  return out;
}

/** Linked items from a body or a restore file: each {plan, item} once, in a plan that exists unless it is one of
 * `kept` (already stored: a link whose plan was deleted since stays until someone unlinks it); or why not. */
/** me: a plan they can't view reads as not found (#375); null for a restore, which keeps whatever exists. */
export function itemRefs(con: Database, v: unknown, kept: ItemRef[] = [], me: Person | null = null): ItemRef[] | string {
  if (!Array.isArray(v) || v.length > MAX_ITEMS) return `items must be a list of at most ${MAX_ITEMS} {plan, item}`;
  const out: ItemRef[] = [], seen = new Set<string>();
  for (const x of v as unknown[]) {
    const r = x && typeof x === "object" ? x as Dict : {};
    if (typeof r.plan !== "string" || typeof r.item !== "string" || !ID.test(r.item)) return "Each item needs a plan id and an item id";
    if (!kept.some(k => k.plan === r.plan && k.item === r.item) && (me ? needPlan(con, me, r.plan, "view") !== null : !con.query("SELECT 1 FROM plans WHERE id=?").get(r.plan))) return `Plan ${head(r.plan, 64)} not found`;
    const k = r.plan + "\n" + r.item;
    if (!seen.has(k)) { seen.add(k); out.push({ plan: r.plan, item: r.item }) }
  }
  return out;
}

/** The set `me` asked for and may see, from ?pi= / pi_id (the original PI path) or ?team= & ?period= / team_id &
 * period; keyed: asked by period. Or a reply. */
export function setArg(con: Database, me: Person, pi: unknown, team: unknown, period: unknown): { set: ObjSet; keyed: boolean } | Reply {
  if ((pi === undefined || pi === null) && team !== undefined) {
    const t = typeof team === "string" && /^\d+$/.test(team) ? Number(team) : team;
    if (!Number.isInteger(t)) return err(400, "team must be a team id");
    if (!con.query("SELECT 1 FROM teams WHERE id=?").get(t as number) || !canSee(me, { team_id: t as number })) return err(404, "Team not found");
    const s = setOf(con, t as number, period);
    return Array.isArray(s) ? s : { set: s, keyed: true };
  }
  const n = typeof pi === "string" && /^\d+$/.test(pi) ? Number(pi) : pi;
  if (!Number.isInteger(n)) return err(400, "pi must be a PI id");
  const row = piById(con, n as number);
  return row && canSee(me, { team_id: row.team_id }) ? { set: piSet(row.team_id, row.id, row.name), keyed: false } : err(404, "PI not found");
}

/** A team's objectives level (null: never set, which is a PI). */
export const teamLevel = (con: Database, team: number): Level =>
  ((con.query("SELECT obj_level FROM teams WHERE id=?").get(team) as { obj_level: string | null } | null)?.obj_level as Level | null) ?? "pi";

/** Does the Objectives page show this set: at its team's level, and among the periods it lists there? */
export function onPage(con: Database, s: ObjSet): boolean {
  if (s.level !== teamLevel(con, s.team_id)) return false;
  // A PI or a sprint was found among the team's own.
  if (s.level === "pi" || s.level === "sprint") return true;
  const sprints = con.query('SELECT id, name, start, "end" FROM sprints WHERE team_id=?').all(s.team_id) as { id: number; name: string; start: string; end: string }[];
  return periodsFor(s.level, [], sprints, today(CFG.timezone)).some(p => p.key === s.period);
}

/** GET /api/objectives/level?team=: the team's level; PUT {team_id, level}: the PM or an admin changes it. Only which
 * sets the page shows moves: every set at every level stays stored. */
function routeLevel(method: string, q: Map<string, string>, b: Dict, con: Database, me: Person): Reply {
  const raw = method === "GET" ? q.get("team") : b.team_id, t = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (!Number.isInteger(t)) return err(400, "team must be a team id");
  const team = t as number;
  if (!con.query("SELECT 1 FROM teams WHERE id=?").get(team) || !canSee(me, { team_id: team })) return err(404, "Team not found");
  const edit = can(me, "team", { team_id: team });
  if (method === "PUT") {
    if (!edit) return err(403, NOT_ALLOWED);
    if (!LEVELS.includes(b.level as Level)) return err(400, `level must be one of ${LEVELS.join(", ")}`);
    const was = teamLevel(con, team);
    if (was !== b.level) {
      con.query("UPDATE teams SET obj_level=?, rev=rev+1 WHERE id=?").run(b.level as string, team);
      logTeamChange(con, me, "objective_level", team, team, { level: was }, { level: b.level }, now());
    }
  } else if (method !== "GET") return err(404, "Unknown endpoint");
  return [{ team_id: team, level: teamLevel(con, team), can_edit: edit }, 200];
}

/** /api/objectives, /api/objectives/N, /api/objectives/vote and /api/objectives/level. null for any other path. */
export function routeObjectives(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "objectives") return null;
  if (!me) return err(404, "PI objectives need a sign-in proxy (--trust-user-header)");
  if (p.length === 1 && method === "GET") {
    const a = setArg(con, me, q.get("pi"), q.get("team"), q.get("period"));
    if (Array.isArray(a)) return a;
    const rev = voteRow(con, a.set).rev;
    if (q.get("rev") === String(rev) && q.get("viewer") === viewer(me)) return [{ rev, unchanged: true }, 200];
    return [setSection(con, me, a.set, a.keyed), 200];
  }
  if (p.length === 1 && method === "POST") {
    const a = setArg(con, me, b.pi_id, b.team_id, b.period);
    if (Array.isArray(a)) return a;
    const s = a.set;
    if (!can(me, "team", { team_id: s.team_id })) return err(403, NOT_ALLOWED);
    if (setObjectives(con, s).length >= MAX_OBJECTIVES) return err(400, s.pi_id !== null ? `A PI has at most ${MAX_OBJECTIVES} objectives` : `A period has at most ${MAX_OBJECTIVES} objectives`);
    const f = fields(con, b, null, me);
    if (Array.isArray(f)) return f;
    const o = insertObjective(con, me, s, f, now());
    return [objJson(o, itemsJson(con, [o], me).get(o.id)!), 201];
  }
  if (p.length === 2 && p[1] === "vote") return routeVote(method, b, con, me);
  if (p.length === 2 && p[1] === "level") return routeLevel(method, q, b, con, me);
  if (p.length !== 2) return err(404, "Unknown endpoint");
  const o = /^\d+$/.test(p[1]!) ? objById(con, Number(p[1])) : null;
  if (!o || !canSee(me, { team_id: o.team_id })) return err(404, "Objective not found");
  if (method === "GET") return [oneJson(con, o.id, me), 200];
  if (method !== "PATCH" && method !== "DELETE") return err(404, "Unknown endpoint");
  if (!can(me, "team", { team_id: o.team_id })) return err(403, NOT_ALLOWED);
  const conflict = stale(con, b, "objective", o.rev, o.id, () => oneJson(con, o.id, me));
  if (conflict) return conflict;
  const s = rowSet(con, o), ts = now(), was = objRec(o, s);
  if (method === "DELETE") {
    con.query(`DELETE FROM ${s.store.obj} WHERE id=?`).run(o.id);
    bumpSet(con, s);
    logTeamChange(con, me, "objective", o.id, o.team_id, was, null, ts);
    return [{ deleted: o.id }, 200];
  }
  const f = fields(con, b, o, me);
  if (Array.isArray(f)) return f;
  con.query(`UPDATE ${s.store.obj} SET title=?, stretch=?, planned_bv=?, actual_bv=?, items=?, key_results=? WHERE id=?`)
    .run(f.title, f.stretch ? 1 : 0, f.planned_bv, f.actual_bv, JSON.stringify(f.items), JSON.stringify(f.key_results), o.id);
  const next = objRec(objById(con, o.id)!, s);
  if (JSON.stringify({ ...next, rev: 0 }) !== JSON.stringify({ ...was, rev: 0 })) {
    con.query(`UPDATE ${s.store.obj} SET updated=?, rev=rev+1 WHERE id=?`).run(ts, o.id);
    bumpSet(con, s);
    logTeamChange(con, me, "objective", o.id, o.team_id, was, objRec(objById(con, o.id)!, s), ts);
  }
  return [oneJson(con, o.id, me), 200];
}

/** Record a vote: `value` 1 to 5 by `who`, a reason only on a 1 or 2; `keep` leaves an existing ballot alone (a
 * restore). True when it was written. */
export function putBallot(con: Database, s: ObjSet, who: number, value: number | null, reason: string | null, ts: number, keep = false): boolean {
  const k = s.store.key.join(", "), ph = s.store.key.map(() => "?").join(", ");
  if (value === null) return !!con.query(`DELETE FROM ${s.store.ballots} WHERE ${where(s)} AND person_id=?`).run(...s.keyVals, who).changes;
  const r = value <= 2 && reason ? head(strip(reason), MAX_REASON) || null : null;
  return !!con.query(`INSERT INTO ${s.store.ballots}(${k}, person_id, value, reason, ts) VALUES (${ph}, ?, ?, ?, ?) ON CONFLICT(${k}, person_id) DO `
    + (keep ? "NOTHING" : "UPDATE SET value=excluded.value, reason=excluded.reason, ts=excluded.ts")).run(...s.keyVals, who, value, r, ts).changes;
}

/** PUT /api/objectives/vote {pi_id | team_id + period, value, reason}: anyone on the team votes 1 to 5 (null takes it
 * back) while the vote is open; a 1 or 2 may say why. PATCH {…, open}: the PM or an admin closes or reopens it. Both
 * answer the set's section. Votes aren't logged (the live section is their record); closing and reopening are. */
function routeVote(method: string, b: Dict, con: Database, me: Person): Reply {
  const a = setArg(con, me, b.pi_id, b.team_id, b.period);
  if (Array.isArray(a)) return a;
  const s = a.set;
  if (method === "PATCH") {
    if (!can(me, "team", { team_id: s.team_id })) return err(403, "Only an admin or the team's PM can close the vote");
    if (typeof b.open !== "boolean") return err(400, "open must be true or false");
    if (!!voteRow(con, s).closed === b.open) {
      bumpSet(con, s);
      con.query(`UPDATE ${s.store.votes} SET closed=? WHERE ${where(s)}`).run(b.open ? 0 : 1, ...s.keyVals);
      logTeamChange(con, me, "objective_vote", s.pi_id ?? s.period, s.team_id, { pi: s.name, open: !b.open }, { pi: s.name, open: b.open }, now());
    }
    return [setSection(con, me, s, a.keyed), 200];
  }
  if (method !== "PUT") return err(404, "Unknown endpoint");
  if (!canVote(me, s)) return err(403, s.pi_id !== null ? "Only the PI's team can vote" : "Only the team can vote");
  if (voteRow(con, s).closed) return err(409, "The vote is closed");
  if (b.value !== null && !intIn(b.value, 1, 5)) return err(400, "value must be a whole number from 1 to 5, or null");
  if (Object.hasOwn(b, "reason") && b.reason !== null && typeof b.reason !== "string") return err(400, "reason must be text");
  putBallot(con, s, me.id, b.value as number | null, typeof b.reason === "string" ? b.reason : null, now());
  bumpSet(con, s);
  return [setSection(con, me, s, a.keyed), 200];
}
