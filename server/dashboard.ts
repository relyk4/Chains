// Team dashboards (#410, decision 160): each team's page of pinned charts, the ones the page already draws: the team's
// velocity, and a plan's sprint burndown, cumulative flow or progress. Only the pins are stored; every chart is computed
// by the page from the plan or team data, as where it was pinned from. Whoever sees the team reads it; its PM or an
// admin changes it. A pin of a plan someone can't view (#375) is left out of what they get, neither named nor counted,
// and kept when they save while the plan exists. Edits are last write wins: a save replaces the whole list.
import type { Database } from "bun:sqlite";
import { can, canSee, type Person } from "./access";
import { isDict, loads, now, type Dict } from "./compat";
import { needPlan } from "./planaccess";
import { layoutOf, MAX_WIDGETS } from "../shared/dashboard";
import { err, type Reply } from "./routes";

export const DASHBOARD_SCHEMA = `
CREATE TABLE IF NOT EXISTS dashboards(team_id INTEGER PRIMARY KEY, pins TEXT NOT NULL, updated REAL NOT NULL, updated_by INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS person_prefs(person_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated REAL NOT NULL, PRIMARY KEY(person_id, key));
`;

/** The most a stored preference's JSON may take: twelve widgets with long titles fit several times over. */
export const MAX_PREF_BYTES = 16384;

export const KINDS = ["velocity", "burndown", "flow", "progress"] as const;
type Kind = (typeof KINDS)[number];
export const MAX_PINS = 12;
interface Pin { id: string; kind: Kind; plan: string | null }

const ID = /^[\w-]{1,64}$/;
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

function pinsOf(con: Database, team: number): Pin[] {
  const r = con.query("SELECT pins FROM dashboards WHERE team_id=?").get(team) as { pins: string } | null;
  return r ? (loads(r.pins) as Pin[]) : [];
}

/** The plan's name when `me` may view it, else null (deleted or hidden: the pin isn't theirs to see). */
function seen(con: Database, me: Person, pid: string): string | null {
  if (needPlan(con, me, pid, "view")) return null;
  return (con.query("SELECT name FROM plans WHERE id=?").get(pid) as { name: string } | null)?.name ?? null;
}

function json(con: Database, me: Person, team: { id: number; name: string }): Dict {
  const pins = pinsOf(con, team.id).flatMap((p): { id: string; kind: Kind; plan: string | null; plan_name: string | null }[] => {
    if (!p.plan) return [{ id: p.id, kind: p.kind, plan: null, plan_name: null }];
    const name = seen(con, me, p.plan);
    return name === null ? [] : [{ id: p.id, kind: p.kind, plan: p.plan, plan_name: name }];
  });
  return { team_id: team.id, team: team.name, can_edit: can(me, "team", { team_id: team.id }), kinds: KINDS, max: MAX_PINS, pins };
}

function save(con: Database, me: Person, team: { id: number; name: string }, b: Dict): Reply {
  if (!can(me, "team", { team_id: team.id })) return err(403, "Only the team's PM or an admin can change its dashboard");
  const list = b.pins;
  if (!Array.isArray(list) || list.length > MAX_PINS) return err(400, `pins must be a list of at most ${MAX_PINS} {kind, plan}`);
  const out: Pin[] = [], ids = new Set<string>();
  for (const x of list) {
    if (!isDict(x) || !KINDS.includes(x.kind as Kind)) return err(400, `Each pin's kind is one of ${KINDS.join(", ")}`);
    const kind = x.kind as Kind, plan = kind === "velocity" ? null : x.plan;
    if (plan !== null && (typeof plan !== "string" || !ID.test(plan) || seen(con, me, plan) === null)) return err(404, "Plan not found");
    const id = typeof x.id === "string" && ID.test(x.id) && !ids.has(x.id) ? x.id : newId();
    ids.add(id);
    out.push({ id, kind, plan });
  }
  // Pins of plans this person can't view stay, after theirs: someone else pinned them.
  // Only while the plan still exists and this person is refused it: a deleted plan's pin goes.
  const kept = pinsOf(con, team.id).filter(p => p.plan && !ids.has(p.id) && con.query("SELECT 1 FROM plans WHERE id=?").get(p.plan) && needPlan(con, me, p.plan, "view"));
  if (out.length + kept.length > MAX_PINS) return err(400, `pins must be a list of at most ${MAX_PINS} {kind, plan}`);
  con.query("INSERT INTO dashboards(team_id, pins, updated, updated_by) VALUES(?,?,?,?) ON CONFLICT(team_id) DO UPDATE SET pins=excluded.pins, updated=excluded.updated, updated_by=excluded.updated_by")
    .run(team.id, JSON.stringify([...out, ...kept]), now(), me.id);
  return [json(con, me, team), 200];
}

/** One person's own layout of a team's dashboard (#517): `{widgets}`, null while they use the team's pins. Only ever
 * their own row; checked by the page's own check (shared/dashboard.ts), so what's stored is what the page keeps. */
function layout(method: string, con: Database, me: Person, team: number, b: Dict): Reply {
  const key = `dash:${team}`;
  if (method === "GET") {
    const r = con.query("SELECT value FROM person_prefs WHERE person_id=? AND key=?").get(me.id, key) as { value: string } | null;
    return [{ team_id: team, widgets: r ? layoutOf(loads(r.value)) : null }, 200];
  }
  if (method !== "PUT") return err(404, "Unknown endpoint");
  if (b.widgets === null) {
    con.query("DELETE FROM person_prefs WHERE person_id=? AND key=?").run(me.id, key);
    return [{ team_id: team, widgets: null }, 200];
  }
  if (new TextEncoder().encode(JSON.stringify(b.widgets)).length > MAX_PREF_BYTES) return err(413, "That layout is too large");
  const w = Array.isArray(b.widgets) && b.widgets.length <= MAX_WIDGETS ? layoutOf(b.widgets) : null;
  if (!w) return err(400, `widgets must be null or a list of at most ${MAX_WIDGETS} widgets with different ids`);
  con.query("INSERT INTO person_prefs(person_id, key, value, updated) VALUES(?,?,?,?) ON CONFLICT(person_id, key) DO UPDATE SET value=excluded.value, updated=excluded.updated")
    .run(me.id, key, JSON.stringify(w), now());
  return [{ team_id: team, widgets: w }, 200];
}

/** GET / PUT /api/dashboard?team=<id>: the team's dashboard (your own team without one). /api/dashboard/layout: your own layout of it. */
export function routeDashboard(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "dashboard") return null;
  if (!me) return err(404, "Dashboards need a sign-in proxy (--trust-user-header)");
  if (p.length > 2 || (p.length === 2 && p[1] !== "layout")) return err(404, "Unknown endpoint");
  const tid = q.has("team") ? Number(q.get("team")) : me.team_id;
  if (tid === null || !Number.isInteger(tid)) return err(400, "Pick a team");
  const t = con.query("SELECT id, name FROM teams WHERE id=?").get(tid) as { id: number; name: string } | null;
  if (!t || !canSee(me, { team_id: t.id })) return err(404, "Team not found");
  if (p.length === 2) return layout(method, con, me, t.id, b);
  if (method === "GET") return [json(con, me, t), 200];
  if (method === "PUT") return save(con, me, t, b);
  return err(404, "Unknown endpoint");
}
