// PI objectives (#331): what a team means to deliver in a PI, each a title, committed or stretch, a planned business
// value (BV) of 1 to 10, the actual BV the PM enters at the PI's end and the plan items behind it; and the team's
// fist-of-five confidence vote on the PI. Shared team data with the PI's permissions (pis.ts): the PM and admins
// change objectives and close the vote, the team sees them and votes. Live like Scrum poker (decision 92): each PI's
// objectives and vote share one revision (pi_votes.rev), and GET /api/objectives?pi=N&rev=R answers
// {rev, unchanged: true} until something changed (and while `viewer` is the same person, role and team). The module needs the Calendar, which holds the PIs.
import type { Database } from "bun:sqlite";
import { BV_MAX, BV_MIN, predictability, voteSummary } from "../shared/objectives";
import { can, canSee, type Person } from "./access";
import { logTeamChange } from "./changes";
import { head, loads, now, strip, type Dict } from "./compat";
import { display, stale } from "./people";
import { piById, type PiRow } from "./pis";
import { err, type Reply } from "./routes";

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
`;

export interface ObjectiveRow { id: number; team_id: number; pi_id: number; title: string; stretch: number; planned_bv: number; actual_bv: number | null; items: string; created: number; updated: number; rev: number }
export interface ItemRef { plan: string; item: string }

const NOT_ALLOWED = "Only an admin or the team's PM can change PI objectives";
/** The most plan items one objective links, and the longest reason a low vote gives. */
const MAX_ITEMS = 50, MAX_REASON = 500;
/** The most objectives one PI holds. */
export const MAX_OBJECTIVES = 50;
const ID = /^[\w-]{1,64}$/;

const objById = (con: Database, id: number) => con.query("SELECT * FROM pi_objectives WHERE id=?").get(id) as ObjectiveRow | null;
const piObjectives = (con: Database, pi: number) => con.query("SELECT * FROM pi_objectives WHERE pi_id=? ORDER BY stretch, id").all(pi) as ObjectiveRow[];
export const refs = (o: ObjectiveRow) => loads(o.items) as ItemRef[];

/** The PI section's revision, moved by any change to its objectives or vote. */
export const bumpPi = (con: Database, pi: number) =>
  con.query("INSERT INTO pi_votes(pi_id, rev) VALUES (?, 1) ON CONFLICT(pi_id) DO UPDATE SET rev=rev+1").run(pi);
const voteRow = (con: Database, pi: number) =>
  (con.query("SELECT closed, rev FROM pi_votes WHERE pi_id=?").get(pi) as { closed: number; rev: number } | null) ?? { closed: 0, rev: 0 };

/** What the change log keeps of an objective. */
export const objRec = (o: ObjectiveRow, pi: string): Dict =>
  ({ id: o.id, pi, title: o.title, stretch: !!o.stretch, planned_bv: o.planned_bv, actual_bv: o.actual_bv, items: refs(o), rev: o.rev });

/** Each linked item with its plan's and its own name, looked up once per plan; null names when either is gone. */
function itemsJson(con: Database, objs: ObjectiveRow[]): Map<number, Dict[]> {
  const plans = new Map<string, { name: string; items: Map<string, Dict> } | null>();
  const plan = (id: string) => {
    if (!plans.has(id)) {
      const r = con.query("SELECT name, data FROM plans WHERE id=?").get(id) as { name: string; data: string } | null;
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

const objJson = (o: ObjectiveRow, items: Dict[]): Dict =>
  ({ id: o.id, pi_id: o.pi_id, team_id: o.team_id, title: o.title, stretch: !!o.stretch, planned_bv: o.planned_bv, actual_bv: o.actual_bv, items, rev: o.rev });

const canVote = (me: Person, pi: PiRow) => me.team_id === pi.team_id;
/** Who the section was built for: it differs per person, role and team, so a cached one is only reused by the same. */
const viewer = (me: Person) => `${me.id}:${me.role}:${me.team_id ?? ""}`;

/** The PI's objectives, predictability and vote as `me` sees them: reasons for a low vote go to the PM and admins
 * only (anyone else sees their own). */
export function piSection(con: Database, me: Person, pi: PiRow): Dict {
  const objs = piObjectives(con, pi.id), items = itemsJson(con, objs), v = voteRow(con, pi.id), edit = can(me, "team", { team_id: pi.team_id });
  const ballots = con.query("SELECT b.person_id, b.value, b.reason, p.login, p.name, p.proxy_name FROM pi_ballots b JOIN people p ON p.id=b.person_id WHERE b.pi_id=? ORDER BY b.value, p.id")
    .all(pi.id) as { person_id: number; value: number; reason: string | null; login: string; name: string | null; proxy_name: string | null }[];
  const mine = ballots.find(b => b.person_id === me.id);
  return {
    pi_id: pi.id, team_id: pi.team_id, rev: v.rev, viewer: viewer(me), can_edit: edit, can_vote: canVote(me, pi),
    objectives: objs.map(o => objJson(o, items.get(o.id)!)),
    predictability: predictability(objs.map(o => ({ stretch: !!o.stretch, planned_bv: o.planned_bv, actual_bv: o.actual_bv }))),
    vote: {
      open: !v.closed, ...voteSummary(ballots.map(b => b.value)), mine: mine ? { value: mine.value, reason: mine.reason } : null,
      reasons: edit ? ballots.filter(b => b.reason).map(b => ({ person_id: b.person_id, name: display(b), value: b.value, reason: b.reason })) : [],
    },
  };
}

const intIn = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

interface Fields { title: string; stretch: boolean; planned_bv: number; actual_bv: number | null; items: ItemRef[] }

/** The objective's fields from the body, each falling back to `was`. */
function fields(con: Database, b: Dict, was: ObjectiveRow | null): Fields | Reply {
  const f: Fields = { title: was?.title ?? "", stretch: !!was?.stretch, planned_bv: was?.planned_bv ?? 0, actual_bv: was?.actual_bv ?? null, items: was ? refs(was) : [] };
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
    const r = itemRefs(con, b.items, f.items);
    if (!Array.isArray(r)) return err(400, r);
    f.items = r;
  }
  return f;
}

/** Linked items from a body or a restore file: each {plan, item} once, in a plan that exists unless it is one of
 * `kept` (already stored: a link whose plan was deleted since stays until someone unlinks it); or why not. */
export function itemRefs(con: Database, v: unknown, kept: ItemRef[] = []): ItemRef[] | string {
  if (!Array.isArray(v) || v.length > MAX_ITEMS) return `items must be a list of at most ${MAX_ITEMS} {plan, item}`;
  const out: ItemRef[] = [], seen = new Set<string>();
  for (const x of v as unknown[]) {
    const r = x && typeof x === "object" ? x as Dict : {};
    if (typeof r.plan !== "string" || typeof r.item !== "string" || !ID.test(r.item)) return "Each item needs a plan id and an item id";
    if (!kept.some(k => k.plan === r.plan && k.item === r.item) && !con.query("SELECT 1 FROM plans WHERE id=?").get(r.plan)) return `Plan ${head(r.plan, 64)} not found`;
    const k = r.plan + "\n" + r.item;
    if (!seen.has(k)) { seen.add(k); out.push({ plan: r.plan, item: r.item }) }
  }
  return out;
}

/** The PI from ?pi= or the body's pi_id that `me` can see; or a reply. */
function piArg(con: Database, me: Person, v: unknown): PiRow | Reply {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n)) return err(400, "pi must be a PI id");
  const pi = piById(con, n as number);
  return pi && canSee(me, { team_id: pi.team_id }) ? pi : err(404, "PI not found");
}

/** /api/objectives, /api/objectives/N and /api/objectives/vote. null for any other path. */
export function routeObjectives(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "objectives") return null;
  if (!me) return err(404, "PI objectives need a sign-in proxy (--trust-user-header)");
  if (p.length === 1 && method === "GET") {
    const pi = piArg(con, me, q.get("pi"));
    if (Array.isArray(pi)) return pi;
    const rev = voteRow(con, pi.id).rev;
    if (q.get("rev") === String(rev) && q.get("viewer") === viewer(me)) return [{ rev, unchanged: true }, 200];
    return [piSection(con, me, pi), 200];
  }
  if (p.length === 1 && method === "POST") {
    const pi = piArg(con, me, b.pi_id);
    if (Array.isArray(pi)) return pi;
    if (!can(me, "team", { team_id: pi.team_id })) return err(403, NOT_ALLOWED);
    if (piObjectives(con, pi.id).length >= MAX_OBJECTIVES) return err(400, `A PI has at most ${MAX_OBJECTIVES} objectives`);
    const f = fields(con, b, null);
    if (Array.isArray(f)) return f;
    const ts = now(), id = Number(con.query("INSERT INTO pi_objectives(team_id, pi_id, title, stretch, planned_bv, actual_bv, items, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(pi.team_id, pi.id, f.title, f.stretch ? 1 : 0, f.planned_bv, f.actual_bv, JSON.stringify(f.items), ts, ts).lastInsertRowid);
    const o = objById(con, id)!;
    bumpPi(con, pi.id);
    logTeamChange(con, me, "objective", id, pi.team_id, null, objRec(o, pi.name), ts);
    return [objJson(o, itemsJson(con, [o]).get(id)!), 201];
  }
  if (p.length === 2 && p[1] === "vote") return routeVote(method, b, con, me);
  if (p.length !== 2) return err(404, "Unknown endpoint");
  const o = /^\d+$/.test(p[1]!) ? objById(con, Number(p[1])) : null;
  if (!o || !canSee(me, { team_id: o.team_id })) return err(404, "Objective not found");
  const json = () => objJson(objById(con, o.id)!, itemsJson(con, [objById(con, o.id)!]).get(o.id)!);
  if (method === "GET") return [json(), 200];
  if (method !== "PATCH" && method !== "DELETE") return err(404, "Unknown endpoint");
  if (!can(me, "team", { team_id: o.team_id })) return err(403, NOT_ALLOWED);
  const conflict = stale(con, b, "objective", o.rev, o.id, json);
  if (conflict) return conflict;
  const ts = now(), piName = piById(con, o.pi_id)!.name, was = objRec(o, piName);
  if (method === "DELETE") {
    con.query("DELETE FROM pi_objectives WHERE id=?").run(o.id);
    bumpPi(con, o.pi_id);
    logTeamChange(con, me, "objective", o.id, o.team_id, was, null, ts);
    return [{ deleted: o.id }, 200];
  }
  const f = fields(con, b, o);
  if (Array.isArray(f)) return f;
  con.query("UPDATE pi_objectives SET title=?, stretch=?, planned_bv=?, actual_bv=?, items=? WHERE id=?")
    .run(f.title, f.stretch ? 1 : 0, f.planned_bv, f.actual_bv, JSON.stringify(f.items), o.id);
  const next = objRec(objById(con, o.id)!, piName);
  if (JSON.stringify({ ...next, rev: 0 }) !== JSON.stringify({ ...was, rev: 0 })) {
    con.query("UPDATE pi_objectives SET updated=?, rev=rev+1 WHERE id=?").run(ts, o.id);
    bumpPi(con, o.pi_id);
    logTeamChange(con, me, "objective", o.id, o.team_id, was, objRec(objById(con, o.id)!, piName), ts);
  }
  return [json(), 200];
}

/** PUT /api/objectives/vote {pi_id, value, reason}: anyone on the PI's team votes 1 to 5 (null takes it back) while
 * the vote is open; a 1 or 2 may say why. PATCH {pi_id, open}: the PM or an admin closes or reopens it. Both answer
 * the PI's section. Votes aren't logged (the live section is their record); closing and reopening are. */
function routeVote(method: string, b: Dict, con: Database, me: Person): Reply {
  const pi = piArg(con, me, b.pi_id);
  if (Array.isArray(pi)) return pi;
  if (method === "PATCH") {
    if (!can(me, "team", { team_id: pi.team_id })) return err(403, "Only an admin or the team's PM can close the vote");
    if (typeof b.open !== "boolean") return err(400, "open must be true or false");
    if (!!voteRow(con, pi.id).closed === b.open) {
      bumpPi(con, pi.id);
      con.query("UPDATE pi_votes SET closed=? WHERE pi_id=?").run(b.open ? 0 : 1, pi.id);
      logTeamChange(con, me, "objective_vote", pi.id, pi.team_id, { pi: pi.name, open: !b.open }, { pi: pi.name, open: b.open }, now());
    }
    return [piSection(con, me, pi), 200];
  }
  if (method !== "PUT") return err(404, "Unknown endpoint");
  if (!canVote(me, pi)) return err(403, "Only the PI's team can vote");
  if (voteRow(con, pi.id).closed) return err(409, "The vote is closed");
  if (b.value !== null && !intIn(b.value, 1, 5)) return err(400, "value must be a whole number from 1 to 5, or null");
  if (Object.hasOwn(b, "reason") && b.reason !== null && typeof b.reason !== "string") return err(400, "reason must be text");
  if (b.value === null) con.query("DELETE FROM pi_ballots WHERE pi_id=? AND person_id=?").run(pi.id, me.id);
  else {
    const reason = (b.value as number) <= 2 && typeof b.reason === "string" ? head(strip(b.reason), MAX_REASON) || null : null;
    con.query("INSERT INTO pi_ballots(pi_id, person_id, value, reason, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(pi_id, person_id) DO UPDATE SET value=excluded.value, reason=excluded.reason, ts=excluded.ts")
      .run(pi.id, me.id, b.value as number, reason, now());
  }
  bumpPi(con, pi.id);
  return [piSection(con, me, pi), 200];
}
