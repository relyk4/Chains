// Plans and their versions: validation, storage, autosave coalescing and view-only saves.
import { hookChanged } from "./integrations/webhook";
import type { Database } from "bun:sqlite";
import { CFG, signinOn } from "./config";
import type { Person } from "./access";
import { canChangeAccess, planLevel } from "./planaccess";
import { xrefStrip } from "./xref";
import { PLAN_NAME_MAX, VIEW_KEYS } from "../shared/plan";
import { normLocks } from "../shared/locks";
import { clip, diff, type Change } from "./diff";
import { notifySave } from "./inbox";
import { dumps, get, head, isDict, loads, now, or, BadValue, type Dict } from "./compat";

const scalar = (v: unknown) => v === null || v === undefined || typeof v === "string" || typeof v === "number";

/** Throw BadValue unless d has the shape diff() and storage rely on. */
export function checkPlan(d: unknown): Dict {
  if (!isDict(d)) throw new BadValue("Plan data must be an object");
  const title = get(d, "title", "");
  if (!(typeof title === "string" || title === null)) throw new BadValue("Plan title must be text");
  for (const key of ["items", "releases", "decisions", "raid"]) {
    if (Object.hasOwn(d, key) && !Array.isArray(d[key])) throw new BadValue(`Plan ${key} must be a list`);
  }
  for (const i of get(d, "items", []) as unknown[]) {
    if (!isDict(i)) throw new BadValue("Each item must be an object");
    for (const f of ["id", "type", "parent", "rel", "status"]) {
      if (!scalar(get(i, f))) throw new BadValue(`Item ${f} must be text`);
    }
    const deps = get(i, "deps", []);
    if (!Array.isArray(deps)) throw new BadValue("Item links must be a list");
    for (const dep of deps) {
      if (!isDict(dep) || !scalar(get(dep, "id"))) throw new BadValue("Each link must be an object with an id");
      const lag = get(dep, "lag");
      if (lag !== null && typeof lag !== "number") throw new BadValue("Link lag must be a number");
    }
  }
  for (const r of get(d, "releases", []) as unknown[]) {
    if (!isDict(r) || !scalar(get(r, "id"))) throw new BadValue("Each release must be an object with an id");
  }
  const decs = get(d, "decisions", []) as unknown[];
  if (decs.length > 1000) throw new BadValue("A plan can hold at most 1000 decisions");
  for (const x of decs) {
    const id = isDict(x) ? get(x, "id") : null;
    if (!((typeof id === "string" && id) || typeof id === "number")) throw new BadValue("Each decision must be an object with an id");
  }
  const raid = get(d, "raid", []) as unknown[];
  if (raid.length > 1000) throw new BadValue("A plan can hold at most 1000 RAID entries");
  for (const x of raid) {
    const id = isDict(x) ? get(x, "id") : null;
    if (!((typeof id === "string" && id) || typeof id === "number")) throw new BadValue("Each RAID entry must be an object with an id");
  }
  return d;
}

export function text<T>(v: T, what: string): T {
  if (v !== null && v !== undefined && typeof v !== "string") throw new BadValue(`${what} must be text`);
  return v;
}

export function rev(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v)) throw new BadValue("base_rev must be a whole number");
  return v;
}

export interface PlanRow { id: string; name: string; created: number; updated: number; updated_by: string; rev: number; archived: number; data: string; team_id: number | null; access: string | null; creator_id: number | null; locks: string | null;
  scenario_of?: string | null; scenario_rev?: number | null; live_archived?: number }

export function planRow(r: PlanRow, withData = false, me: Person | null = null): Dict {
  const p: Dict = { id: r.id, name: r.name, created: r.created, updated: r.updated, updated_by: r.updated_by, rev: r.rev,
    archived: !!r.archived };
  // A plan's optional team (#102, decision 63) only exists behind a sign-in.
  if (signinOn()) {
    p.team = r.team_id;
    // Per-plan access (#375): the page turns to read-only below edit and offers Access… on manage_access.
    p.access = r.access === null ? "open" : "restricted";
    p.my_access = planLevel(me, r);
    p.manage_access = canChangeAccess(me, r);
    p.owner = me !== null && r.creator_id === me.id;
    p.locks = normLocks(loads(r.locks ?? "[]"));
  }
  // A scenario (#409): the plan it was forked from and that plan's rev then.
  if (r.scenario_of) { p.scenario_of = r.scenario_of; p.scenario_rev = r.scenario_rev ?? 0 }
  if (withData) p.data = loads(r.data);
  return p;
}

/** A plan's row. A scenario (#409) takes its access, team, creator and field locks (#421) from its live plan, here only, so every gate
 * that reads them sees the live plan's; live_archived says whether that plan is archived. */
export const planById = (con: Database, pid: string) => con.query(`SELECT
  p.id, p.name, p.created, p.updated, p.updated_by, p.rev, p.archived, p.data, p.scenario_of, p.scenario_rev,
  CASE WHEN l.id IS NULL THEN p.access ELSE l.access END AS access, CASE WHEN l.id IS NULL THEN p.team_id ELSE l.team_id END AS team_id,
  CASE WHEN l.id IS NULL THEN p.creator_id ELSE l.creator_id END AS creator_id, CASE WHEN l.id IS NULL THEN p.locks ELSE l.locks END AS locks,
  COALESCE(l.archived, 0) AS live_archived
  FROM plans p LEFT JOIN plans l ON l.id = p.scenario_of WHERE p.id=?`).get(pid) as PlanRow | null;

const CHANGE_SQL = "INSERT INTO changes(plan_id,rev,ts,user,item_id,item_type,item_name,field,old,new) VALUES(?,?,?,?,?,?,?,?,?,?)";

export function logChange(con: Database, row: unknown[]): void {
  con.query(CHANGE_SQL).run(...(row as never[]));
}

/** Who the made-up history of a sample plan is by: never a real person, so nobody seems to have done it back then. */
const SAMPLE_AUTHOR = "Sample data";
const DATED = /^\d{4}-\d{2}-\d{2}$/;
/** A day's moment for a made-up log row: midday UTC, which is that day from UTC-11 to UTC+11. */
const noon = (day: string, h: number) => Date.parse(`${day}T${String(h).padStart(2, "0")}:00:00Z`) / 1000;

/** The change log a sample plan (#517) would have had: each task's start and finish on its Started and Done dates, so
 * the burndown, cumulative flow and sprint report read real history from the start. The plan is dated a week before
 * the first of them. Only for a plan made with `sample: true` (the page's New sample plan). */
function sampleLog(data: Dict): { t0: number; rows: [number, Dict, string, string][] } | null {
  if (data.sample !== true || !Array.isArray(data.items)) return null;
  const rows: [number, Dict, string, string][] = [];
  for (const n of data.items as Dict[]) {
    if (!isDict(n) || n.type !== "task") continue;
    const start = typeof n.startedOn === "string" && DATED.test(n.startedOn) ? n.startedOn : null;
    const done = n.status === "done" && typeof n.doneOn === "string" && DATED.test(n.doneOn) ? n.doneOn : null;
    if (start && (n.status === "doing" || n.status === "done")) rows.push([noon(start, 12), n, "Not started", "In progress"]);
    if (done) rows.push([noon(done, 14), n, start ? "In progress" : "Not started", "Done"]);
  }
  if (!rows.length) return null;
  rows.sort((a, b) => a[0] - b[0]);
  return { t0: Math.min(rows[0]![0] - 7 * 86400, now()), rows: rows.filter(r => r[0] < now()) };
}

export function createPlan(con: Database, name: string | null, dataIn: unknown, user: string, creator: number | null = null): string {
  const pid = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const ts = now();
  const data: Dict = isDict(dataIn) ? dataIn : {};
  data.title = head(or(name, or(get(data, "title"), "Untitled plan")), PLAN_NAME_MAX);
  xrefStrip(data);
  const blob = dumps(data, { compact: true });
  con.query("INSERT INTO plans(id,name,created,updated,updated_by,rev,archived,data,creator_id) VALUES(?,?,?,?,?,1,0,?,?)")
    .run(pid, data.title as string, ts, ts, user, blob, creator);
  // A sample plan's first version and log start back when its history does, so a sprint's report finds it.
  const log = sampleLog(data), t0 = log?.t0 ?? ts;
  con.query("INSERT INTO versions(plan_id,rev,ts,user,note,nchanges,data,created) VALUES(?,?,?,?,?,?,?,?)")
    .run(pid, 1, t0, log ? SAMPLE_AUTHOR : user, "Created", 0, blob, t0);
  logChange(con, [pid, 1, t0, user, "plan", "plan", data.title, "Plan created", "", data.title]);
  for (const [at, n, from, to] of log?.rows ?? []) logChange(con, [pid, 1, at, SAMPLE_AUTHOR, n.id, "task", clip(String(n.name ?? ""), 200), "Status", from, to]);
  return pid;
}

interface VersionRow { id: number; user: string; note: string | null; created: number | null; ts: number }

/** log: the History lines for this save, instead of one per field that changed (a sprint renamed in every item, #746). */
export function savePlan(con: Database, pid: string, data: Dict, user: string, note: string | null = null,
  forceVersion = false, by: Person | null = null, log?: Change[]): [number, number, number] {
  const r = planById(con, pid)!;
  const old = loads(r.data) as Dict;
  const nrev = r.rev + 1;
  const ts = now();
  const changes = log ?? diff(old, data);
  const blob = dumps(data, { compact: true });
  const name = head(or(get(data, "title"), or(r.name, "Untitled plan")), PLAN_NAME_MAX);
  con.query("UPDATE plans SET name=?,updated=?,updated_by=?,rev=?,data=? WHERE id=?").run(name, ts, user, nrev, blob, pid);
  const ins = con.query(CHANGE_SQL);
  for (const c of changes) {
    ins.run(...([pid, nrev, ts, user, c[0], c[1], clip(c[2], 200), c[3], clip(c[4]), clip(c[5])] as never[]));
  }
  const last = con.query("SELECT * FROM versions WHERE plan_id=? ORDER BY id DESC LIMIT 1").get(pid) as VersionRow | null;
  // A sprint closed since the last version keeps that version: its report ends on it (#747). A tracker's close is stamped
  // noon of its day, so until then it isn't one yet.
  const sealed = last !== null && r.team_id !== null && con.query("SELECT 1 FROM sprints WHERE team_id=? AND closed>=? AND closed<=?").get(r.team_id, last.ts, ts) !== null;
  // The window runs from when the merged version was created (rows from before the column fall back to ts),
  // so a long session still leaves a restore point every `coalesce` seconds.
  if (!forceVersion && !note && !sealed && last !== null && !last.note && last.user === user && ts - (last.created || last.ts) < CFG.coalesce) {
    con.query("UPDATE versions SET rev=?,ts=?,nchanges=nchanges+?,data=?,created=COALESCE(created,ts) WHERE id=?")
      .run(nrev, ts, changes.length, blob, last.id);
  } else {
    con.query("INSERT INTO versions(plan_id,rev,ts,user,note,nchanges,data,created) VALUES(?,?,?,?,?,?,?,?)")
      .run(pid, nrev, ts, user, note, changes.length, blob, ts);
  }
  // Watchers and new owners hear of it (#384), in the same transaction.
  const items = new Set([old, data].flatMap(d => (Array.isArray(d.items) ? d.items : []).filter(isDict).map(i => String(i.id))));
  const ids = changes.map(c => String(c[0])).filter(id => items.has(id));
  // A scenario is a draft: its saves notify nobody (#409).
  if (!r.scenario_of) notifySave(con, { ...r, name }, ids, changes.some(c => !items.has(String(c[0]))), old, data, user, by?.id ?? null);
  // Chat and webhook posts (#415): every writer of plan data saves here, so every saved change is posted; a scenario's
  // draft isn't.
  if (CFG.integrations && changes.length && !r.scenario_of) hookChanged(pid);
  return [nrev, ts, changes.length];
}

export function viewStrip(d: Dict): Dict {
  const out: Dict = Object.fromEntries(Object.entries(d).filter(([k]) => !(VIEW_KEYS as readonly string[]).includes(k)));
  if (Array.isArray(out.items)) {
    out.items = out.items.map(i => (isDict(i) ? Object.fromEntries(Object.entries(i).filter(([k]) => k !== "collapsed")) : i));
  }
  return out;
}

/** The stored plan with only the view state taken from new. */
export function viewMerge(stored: Dict, nw: Dict): Dict {
  for (const k of VIEW_KEYS) {
    if (Object.hasOwn(nw, k)) stored[k] = nw[k];
    else delete stored[k];
  }
  const col = new Map<unknown, unknown>();
  for (const i of get(nw, "items", []) as Dict[]) if (Object.hasOwn(i, "collapsed")) col.set(get(i, "id"), i.collapsed);
  for (const i of get(stored, "items", []) as unknown[]) {
    if (isDict(i)) {
      if (col.has(get(i, "id"))) i.collapsed = col.get(get(i, "id"));
      else delete i.collapsed;
    }
  }
  return stored;
}
