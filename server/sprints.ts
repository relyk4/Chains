// Sprints and story point capacity (#105): a team's sprints (no two overlap) and, per sprint, the story points (SP) the
// PM plans for each person and, later, the SP they completed. Each sprint's working days and each person's OOO days in
// it come from shared/dates.ts with the team's holidays (#104), as everywhere else. Shared team data (#135): each row
// has a rev, a stale change gets 409 with the row as it is now, and every change is logged in team_changes in the
// request's transaction. ext_id and board_id hold a tracker's ids (a Jira sprint and board), so a later sync can
// update these rows instead of adding its own. Only behind a sign-in, like people and teams.
import type { Database } from "bun:sqlite";
import { dayNum, today, workdays } from "../shared/dates";
import { MAX_SP } from "../shared/plan";
import { can, canSee, type Person } from "./access";
import { endRoom } from "./chat";
import { logTeamChange } from "./changes";
import { CFG } from "./config";
import { BY_NAME, display, personById, stale } from "./people";
import { head, now, strip, type Dict } from "./compat";
import { personHolidays, teamHolidays, workedDays } from "./holidays";
import { daysOf, type OooRow } from "./ooo";
import { dayWeight } from "../shared/timeoff";
import { perDay } from "../shared/capacity";
import { CADENCE_WEEKS, MAX_AHEAD, slotsFor, type Cadence } from "../shared/cadence";
import { mayPriv, seesSprints } from "./privs";
import { dateArg, err, type Reply } from "./routes";
import { teamPis } from "./pis";
import { renameSprints, sprintNames } from "./sprintrename";
import { sameName } from "../web/src/model/core";
import { byHand, ended, sprintState, stated, tracker } from "./sprintstate";

// "end" is an SQL keyword, so it is quoted wherever it is named.
export const SPRINTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS sprints(
  id INTEGER PRIMARY KEY AUTOINCREMENT, team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name TEXT NOT NULL, start TEXT NOT NULL, "end" TEXT NOT NULL, ext_id TEXT, board_id TEXT, created REAL NOT NULL,
  updated REAL NOT NULL, rev INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS ix_sprints_team ON sprints(team_id, start);
CREATE TABLE IF NOT EXISTS capacity(
  sprint_id INTEGER NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  planned_sp REAL, completed_sp REAL, ext_id TEXT, updated_by INTEGER, updated REAL NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(sprint_id, person_id));
CREATE TABLE IF NOT EXISTS capacity_ack(
  sprint_id INTEGER NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  ack_ooo_days INTEGER NOT NULL, PRIMARY KEY(sprint_id, person_id));
CREATE TABLE IF NOT EXISTS sprint_cadence(
  team_id INTEGER PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  weeks INTEGER NOT NULL, first TEXT NOT NULL, pattern TEXT NOT NULL, first_n INTEGER NOT NULL, ahead INTEGER NOT NULL,
  updated_by INTEGER, updated REAL NOT NULL, rev INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sprint_cadence_skip(
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE, start TEXT NOT NULL, PRIMARY KEY(team_id, start));
-- A skipped slot is its start and end (#255); sprint_cadence_skip, written before, blocks every end on its start.
CREATE TABLE IF NOT EXISTS sprint_cadence_skip_slot(
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE, start TEXT NOT NULL, "end" TEXT NOT NULL, PRIMARY KEY(team_id, start, "end"));
`;

export interface SprintRow { id: number; team_id: number; name: string; label: string | null; goal: string | null; start: string; end: string; ext_id: string | null; board_id: string | null; created: number; updated: number; rev: number; cadence_start: string | null; pi_id: number | null;
  /** By hand (#745): when it was started and closed (Unix seconds), by whom, and the end planned before it closed early;
   * synced: what a tracker last sent. sprintstate.ts says what they mean. */
  started: number | null; started_by: number | null; closed: number | null; closed_by: number | null; planned_end: string | null; synced: string | null }
/** "Sprint 4 · Payments": the name, then the optional label (#359). */
export const sprintTitle = (s: Pick<SprintRow, "name" | "label">) => (s.label ? `${s.name} · ${s.label}` : s.name);
interface CadenceRow extends Cadence { team_id: number; updated_by: number | null; updated: number; rev: number }
/** counted (#556): whether this sprint counts the person toward the team's totals; null: their default (cap_counted). */
interface CapRow { sprint_id: number; person_id: number; planned_sp: number | null; base_sp: number | null; completed_sp: number | null; synced_sp: number | null; ext_id: string | null; counted: number | null; updated_by: number | null; updated: number; rev: number }

export const NOT_ALLOWED = "Only an admin or the team's PM can change sprints and story points";
/** For what the Manage sprints privilege (#748) allows too. */
export const NOT_SPRINTS = "Only an admin, the team's PM or someone they let manage sprints can change sprints";
/** The longest a sprint may run. */
export const MAX_DAYS = 120;
/** The most SP one person may be given in one sprint. */

export const sprintById = (con: Database, id: number) => con.query("SELECT * FROM sprints WHERE id=?").get(id) as SprintRow | null;
export const capRow = (con: Database, s: number, p: number) => con.query("SELECT * FROM capacity WHERE sprint_id=? AND person_id=?").get(s, p) as CapRow | null;

/** The sprint's working days: Mon–Fri minus the team's holidays. */
const sprintDays = (con: Database, s: SprintRow) => workdays(s.start, s.end, teamHolidays(con, s.start, s.end));
/** The sprint's objectives (a team setting them per sprint, #370), which deleting the sprint deletes too (#582). */
const sprintObjectives = (con: Database, s: SprintRow) =>
  (con.query("SELECT COUNT(*) n FROM period_objectives WHERE team_id=? AND period=?").get(s.team_id, `sprint:${s.id}`) as { n: number }).n;
const nameOf = (con: Database, id: number | null) => { const p = id === null ? null : personById(con, id); return p && display(p); };
/** state (#745) says whether it is planned, active or closed; started and closed are only for one started and closed by
 * hand or by a tracker (tracker: which), as a sprint going by its dates has nothing to add to them. */
export const sprintJson = (con: Database, s: SprintRow): Dict => {
  const own = stated(con, s);
  return { id: s.id, team_id: s.team_id, name: s.name, label: s.label ?? null, goal: s.goal ?? null, start: s.start, end: s.end, ext_id: s.ext_id, board_id: s.board_id, rev: s.rev, workdays: sprintDays(con, s), repeats: s.cadence_start !== null, pi_id: s.pi_id,
    objectives: sprintObjectives(con, s), state: sprintState(con, s), started: own ? s.started : null, closed: own ? s.closed : null,
    started_by: own ? nameOf(con, s.started_by) : null, closed_by: own ? nameOf(con, s.closed_by) : null, planned_end: s.planned_end, tracker: tracker(con, s) };
};
// What the change log keeps.
export const sprintRec = (s: SprintRow): Dict => ({ id: s.id, team_id: s.team_id, name: s.name, label: s.label ?? null, goal: s.goal ?? null, start: s.start, end: s.end, ext_id: s.ext_id, board_id: s.board_id, rev: s.rev,
  ...(s.started !== null || s.closed !== null ? { started: s.started, closed: s.closed, planned_end: s.planned_end } : {}) });
const capRec = (s: SprintRow, p: Person, c: CapRow | null): Dict =>
  ({ sprint_id: s.id, sprint: s.name, person_id: p.id, name: display(p), team_id: s.team_id, planned_sp: c?.planned_sp ?? null, base_sp: c?.base_sp ?? null, completed_sp: c?.completed_sp ?? null, ext_id: c?.ext_id ?? null,
    counted: c?.counted == null ? null : c.counted === 1, rev: c?.rev ?? 0 });

/** A team's sprints in date order. */
export const teamSprints = (con: Database, team: number) => con.query("SELECT * FROM sprints WHERE team_id=? ORDER BY start, id").all(team) as SprintRow[];

/** SP from the body: null when absent and allowed, else a number from 0 to MAX_SP in halves. */
export function spArg(v: unknown, what: string, nullable: boolean): number | null | Reply {
  if (v === null && nullable) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > MAX_SP || !Number.isInteger(v * 2)) {
    return err(400, `${what} must be a number of story points from 0 to ${MAX_SP}, in halves`);
  }
  return v;
}

/** An optional tracker id: text up to 64 characters, or null. */
function extArg(v: unknown, what: string): string | null | Reply {
  if (v === null || v === "") return null;
  return typeof v === "string" && v.length <= 64 ? strip(v) || null : err(400, `${what} must be text, at most 64 characters`);
}

export interface SprintFields { name: string; label: string | null; goal: string | null; start: string; end: string; ext_id: string | null; board_id: string | null }

/** The sprint's fields from the body, each falling back to `was` (an edit sends only what changed). */
export function sprintFields(b: Dict, was: SprintRow | null): SprintFields | Reply {
  let name = was?.name ?? "";
  if (Object.hasOwn(b, "name") || !was) {
    if (typeof b.name !== "string" || !strip(b.name)) return err(400, "A sprint needs a name");
    name = head(strip(b.name), 80);
  }
  let label = was?.label ?? null;
  if (Object.hasOwn(b, "label") && b.label !== null) {
    if (typeof b.label !== "string") return err(400, "label must be text or null");
    label = head(strip(b.label), 60) || null;
  } else if (Object.hasOwn(b, "label")) label = null;
  let goal = was?.goal ?? null;
  if (Object.hasOwn(b, "goal") && b.goal !== null) {
    if (typeof b.goal !== "string") return err(400, "goal must be text or null");
    goal = head(strip(b.goal), 200) || null;
  } else if (Object.hasOwn(b, "goal")) goal = null;
  const start = Object.hasOwn(b, "start") || !was ? dateArg(b.start, "start") : was.start;
  if (typeof start !== "string") return start;
  const end = Object.hasOwn(b, "end") || !was ? dateArg(b.end, "end") : was.end;
  if (typeof end !== "string") return end;
  if (end < start) return err(400, "end can't be before start");
  if (dayNum(end)! - dayNum(start)! >= MAX_DAYS) return err(400, `A sprint can run at most ${MAX_DAYS} days`);
  const ext = Object.hasOwn(b, "ext_id") ? extArg(b.ext_id, "ext_id") : was?.ext_id ?? null;
  if (Array.isArray(ext)) return ext;
  const board = Object.hasOwn(b, "board_id") ? extArg(b.board_id, "board_id") : was?.board_id ?? null;
  if (Array.isArray(board)) return board;
  return { name, label, goal, start, end, ext_id: ext, board_id: board };
}

/** 400 when another of the team's sprints shares a day with this one. */
export function overlap(con: Database, team: number, start: string, end: string, skip: number): Reply | null {
  const r = con.query('SELECT name, start, "end" FROM sprints WHERE team_id=? AND start<=? AND "end">=? AND id!=? LIMIT 1').get(team, end, start, skip) as SprintRow | null;
  return r ? err(400, `That overlaps ${r.name}, ${r.start} to ${r.end}`) : null;
}

/** The people a sprint's table lists: the team's members now, and anyone else who has SP in it (they moved team). */
function sprintPeople(con: Database, s: SprintRow): Person[] {
  return con.query(`SELECT * FROM people WHERE team_id=? OR id IN (SELECT person_id FROM capacity WHERE sprint_id=?)
    ORDER BY ${BY_NAME}`).all(s.team_id, s.id) as Person[];
}

/** One person's planned and available SP and flag in a sprint (#106, #493), the one rule every page shows:
 * - available = 1 SP per working day: their working days in the sprint (weekends and team holidays left out, but a
 *   federal holiday they worked counts, #208) − their days off in it (PTO and Holiday days, a half-day PTO as half,
 *   #202/#207), never below 0; null when nothing is planned (an ended sprint's empty row). An ended sprint keeps the
 *   old rule (#106): its full SP (base_sp, else planned) less days off plus federal holidays worked. One someone closed
 *   (#745, byHand) keeps the working days, so closing early lowers it;
 * - planned is auto (follows available) for a team member in a sprint that hasn't ended with no stored planned SP;
 *   a stored value is pinned and kept as typed. Ended sprints show what is stored, never auto;
 * - only a pinned row is flagged: "open" when planned > available, "ack" while a PM's *Keep anyway* still holds (it
 *   recorded this many OOO days and this available SP; a change to either re-raises it, #587; one kept before the
 *   available SP was recorded holds on the days alone), "" otherwise. Ended sprints are never flagged. */
function capacityFlag(stored: number | null, base: number | null, days: number, canAuto: boolean, ooo: number, ack: Ack | null, ended: boolean, byHand: boolean):
  { planned_sp: number | null; planned_auto: boolean; available_sp: number | null; flag: "" | "open" | "ack" } {
  // An ended sprint keeps the rule it was planned under (full SP less net days off), so velocity history doesn't move.
  const available = Math.max(0, ended && stored !== null && !byHand ? (base ?? stored) - ooo : days);
  if (stored === null) return canAuto ? { planned_sp: available, planned_auto: true, available_sp: available, flag: "" } : { planned_sp: null, planned_auto: false, available_sp: null, flag: "" };
  const kept = ack !== null && ack.ack_ooo_days === ooo && (ack.ack_available_sp === null || ack.ack_available_sp === available);
  return { planned_sp: stored, planned_auto: false, available_sp: available, flag: ended || available >= stored ? "" : kept ? "ack" : "open" };
}

/** A kept flag (#106) as stored: the OOO days and (#587; null when kept before it was recorded) available SP it holds at. */
interface Ack { ack_ooo_days: number; ack_available_sp: number | null }

/** One sprint's capacity table: a row per person with their SP, their OOO working days in it and the flag from
 * capacityFlag(), and the totals. */
export function sprintTable(con: Database, s: SprintRow): Dict {
  const ps = sprintPeople(con, s), over = ended(con, s);
  const caps = new Map((con.query("SELECT * FROM capacity WHERE sprint_id=?").all(s.id) as CapRow[]).map(c => [c.person_id, c]));
  const acks = new Map((con.query("SELECT person_id, ack_ooo_days, ack_available_sp FROM capacity_ack WHERE sprint_id=?").all(s.id) as (Ack & { person_id: number })[]).map(a => [a.person_id, a]));
  // Only days off count (#207): PTO and Holiday days, a half-day PTO as half (#202); part-day OOO doesn't change
  // capacity. daysOf gives each person's own working days, so their holidays are already left out.
  const blocks = (con.query('SELECT * FROM ooo WHERE start<=? AND "end">=?').all(s.end, s.start) as OooRow[])
    .flatMap(o => daysOf(con, o).filter(d => d.day >= s.start && d.day <= s.end).map(d => ({ person_id: o.person_id, w: dayWeight(d) })));
  const rows = ps.map(p => {
    const c = caps.get(p.id) ?? null;
    // A federal holiday the person worked (#208) is a working day for them (personHolidays leaves it out).
    const hol = personHolidays(con, p.id, s.start, s.end);
    const off = blocks.reduce((n, o) => n + (o.person_id === p.id ? o.w : 0), 0);
    const worked = workedDays(con, p.id, s.start, s.end).size, net = off - worked;
    const days = workdays(s.start, s.end, hol) - off;
    return { person_id: p.id, name: display(p), in_team: p.team_id === s.team_id, base_sp: c?.base_sp ?? null, completed_sp: c?.completed_sp ?? null,
      ext_id: c?.ext_id ?? null, rev: c?.rev ?? 0, ooo_days: off, worked_days: worked,
      // Their working days in the sprint less days off, and their default capacity (#204): what a suggestion uses.
      days, capacity_pct: p.capacity_pct ?? 100,
      // Counted toward the team's totals (#556): the sprint's own say, else the person's default (cap_counted).
      counted: (c?.counted ?? p.cap_counted) === 1, cap_counted: p.cap_counted === 1,
      ...capacityFlag(c?.planned_sp ?? null, c?.base_sp ?? null, days, !over && p.team_id === s.team_id, net, acks.get(p.id) ?? null, over, s.closed_by !== null) };
  });
  // The one rule every page's team numbers follow (#556): only counted people are summed; the rest keep their own row.
  const inc = rows.filter(r => r.counted);
  const sum = (k: "planned_sp" | "completed_sp" | "available_sp") => inc.reduce((n, r) => n + (r[k] ?? 0), 0);
  return { sprint: sprintJson(con, s), ended: over, rows,
    totals: { planned_sp: sum("planned_sp"), available_sp: sum("available_sp"), completed_sp: sum("completed_sp"), flagged: inc.filter(r => r.flag === "open").length,
      completed_n: inc.filter(r => r.completed_sp !== null).length, not_counted: rows.length - inc.length } };
}

/** A capacity table as a member sees it: no one's default capacity or counted default (#204, #556), and only their own
 * completed SP (the team's total stays). */
export function memberView(t: { rows: Dict[] }, me: Person): void {
  for (const r of t.rows) { delete r.capacity_pct; delete r.cap_counted; if (r.person_id !== me.id) r.completed_sp = null }
}

/** Before a person's counted default (#556) changes from `was`: each ended sprint's row that follows it keeps `was`, so
 * past totals and velocity don't move. Not a change anyone sees, so no revision or log entry. */
export function keepEndedCounted(con: Database, person: number, was: boolean): void {
  for (const s of con.query("SELECT s.* FROM sprints s JOIN capacity c ON c.sprint_id=s.id WHERE c.person_id=? AND c.counted IS NULL").all(person) as SprintRow[]) {
    if (ended(con, s)) con.query("UPDATE capacity SET counted=? WHERE person_id=? AND sprint_id=?").run(was ? 1 : 0, person, s.id);
  }
}

/** Each of the sprints' totals, for the sprint list: what the picker, the Calendar button's badge and velocity show. */
const withTotals = (con: Database, s: SprintRow): Dict => ({ ...sprintJson(con, s), totals: (sprintTable(con, s) as { totals: Dict }).totals });

/** What one person's OOO does to their capacity: for each of their team's sprints from `from` to `to` that hasn't
 * ended and has SP planned for them, the available SP. Taken before and after an OOO change, so the OOO tab can say
 * "This reduces Sprint 14 capacity from 10 to 7 SP". */
export function availableIn(con: Database, person: Person, from: string, to: string): Map<number, { sprint: string; planned_sp: number; available_sp: number; auto: boolean }> {
  const out = new Map<number, { sprint: string; planned_sp: number; available_sp: number; auto: boolean }>();
  if (person.team_id === null) return out;
  const list = con.query('SELECT * FROM sprints WHERE team_id=? AND start<=? AND "end">=? ORDER BY start').all(person.team_id, to, from) as SprintRow[];
  for (const s of list) {
    if (ended(con, s)) continue;
    const r = (sprintTable(con, s) as { rows: { person_id: number; planned_sp: number | null; planned_auto: boolean; available_sp: number | null }[] }).rows.find(x => x.person_id === person.id);
    if (r?.planned_sp != null) out.set(s.id, { sprint: s.name, planned_sp: r.planned_sp, available_sp: r.available_sp!, auto: r.planned_auto });
  }
  return out;
}

/** The team a request names (?team= or team_id), else the asker's own. */
export function teamArg(v: unknown, me: Person): number | null | Reply {
  if (v === undefined || v === "") return me.team_id;
  const t = Number(v);
  return Number.isInteger(t) ? t : err(400, "team must be a team id");
}

/** Set one person's SP in a sprint and log it. `f` holds only the fields being changed. True when a change someone
 * made was recorded (a new revision), false when nothing moved or only the value Jira last sent did. */
export function setCap(con: Database, me: Person | null, s: SprintRow, p: Person, f: Partial<Pick<CapRow, "planned_sp" | "base_sp" | "completed_sp" | "synced_sp" | "ext_id" | "counted">>, ts: number): boolean {
  const was = capRow(con, s.id, p.id);
  const next = { planned_sp: was?.planned_sp ?? null, base_sp: was?.base_sp ?? null, completed_sp: was?.completed_sp ?? null, synced_sp: was?.synced_sp ?? null, ext_id: was?.ext_id ?? null, counted: was?.counted ?? null, ...f };
  if (was && next.planned_sp === was.planned_sp && next.base_sp === was.base_sp && next.completed_sp === was.completed_sp && next.ext_id === was.ext_id && next.counted === was.counted) {
    // Only the value Jira last sent moved (#201): not a change anyone made, so no new revision or log entry.
    if (next.synced_sp !== was.synced_sp) con.query("UPDATE capacity SET synced_sp=? WHERE sprint_id=? AND person_id=?").run(next.synced_sp, s.id, p.id);
    return false;
  }
  if (!was && next.planned_sp === null && next.completed_sp === null && next.ext_id === null && next.counted === null) return false;
  con.query(`INSERT INTO capacity(sprint_id, person_id, planned_sp, base_sp, completed_sp, synced_sp, ext_id, counted, updated_by, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sprint_id, person_id) DO UPDATE SET planned_sp=excluded.planned_sp, base_sp=excluded.base_sp, completed_sp=excluded.completed_sp, synced_sp=excluded.synced_sp, ext_id=excluded.ext_id,
    counted=excluded.counted, updated_by=excluded.updated_by, updated=excluded.updated, rev=rev+1`).run(s.id, p.id, next.planned_sp, next.base_sp, next.completed_sp, next.synced_sp, next.ext_id, next.counted, me?.id ?? null, ts);
  const now_ = capRow(con, s.id, p.id)!;
  logTeamChange(con, me, "capacity", `${s.id}:${p.id}`, s.team_id, was && capRec(s, p, was), capRec(s, p, now_), ts);
  return true;
}

/** The 400 when another of the team's sprints has the name: items name their sprint, so the two couldn't be told apart (#746). */
export const taken = (con: Database, team: number, name: string, except: number): Reply | null =>
  sprintNames(con, team).some(x => x.id !== except && sameName(x.name, name)) ? err(400, `${name} is already a sprint's name. Give this one its own: tasks keep their sprint by name.`) : null;

/** Write a sprint's edited fields, with a new revision when any changed; the caller logs it. A Reply is why not. */
export function saveSprint(con: Database, me: Person, s: SprintRow, f: SprintFields, ts: number): Reply | null {
  if (f.name !== s.name || f.start !== s.start || f.end !== s.end || f.ext_id !== s.ext_id || f.board_id !== s.board_id) {
    const clash = overlap(con, s.team_id, f.start, f.end, s.id);
    if (clash) return clash;
    const was = sprintNames(con, s.team_id), dup = f.name !== s.name ? taken(con, s.team_id, f.name, s.id) : null;
    if (dup) return dup;
    // An edited repeating sprint is the PM's now: the cadence neither changes it nor makes its slot again.
    skipSlot(con, s);
    con.query('UPDATE sprints SET name=?, label=?, goal=?, start=?, "end"=?, ext_id=?, board_id=?, planned_end=?, cadence_start=NULL, updated=?, rev=rev+1 WHERE id=?')
      .run(f.name, f.label, f.goal, f.start, f.end, f.ext_id, f.board_id, f.end === s.end ? s.planned_end : null, ts, s.id);
    renameSprints(con, me, s.team_id, was);
  } else if (f.label !== (s.label ?? null) || f.goal !== (s.goal ?? null)) {
    // Only the label or goal: a repeating sprint stays the cadence's, so a cadence change keeps the label on its slot.
    con.query("UPDATE sprints SET label=?, goal=?, updated=?, rev=rev+1 WHERE id=?").run(f.label, f.goal, ts, s.id);
  }
  return null;
}

/** /api/sprints and /api/capacity. null for any other path. */
export function routeSprints(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "sprints" && p[0] !== "capacity" && p[0] !== "velocity") return null;
  if (!me) return err(404, "Sprints need a sign-in proxy (--trust-user-header)");
  if (p[0] === "velocity") {
    if (p.length !== 1 || method !== "GET") return err(404, "Unknown endpoint");
    const team = teamArg(q.get("team"), me);
    if (Array.isArray(team)) return team;
    if (team === null || !can(me, "team", { team_id: team })) return err(403, "Only an admin or the team's PM can see velocity per person");
    return [velocity(con, team), 200];
  }
  if (p[0] === "sprints") {
    if (p.length === 1 && method === "GET") {
      const team = teamArg(q.get("team"), me);
      if (Array.isArray(team)) return team;
      if (team !== null && team !== me.team_id && !seesSprints(con, me, team)) return err(403, "You can only see your own team's sprints");
      if (team !== null) fillCadence(con, team, me);
      return [sprintList(con, me, team), 200];
    }
    if (p.length === 2 && p[1] === "cadence") return cadenceRoute(method, b, con, me);
    if (p.length === 1 && method === "POST") {
      const team = teamArg(b.team_id, me);
      if (Array.isArray(team)) return team;
      if (team === null) return err(400, "You are not on a team, so there is nowhere to add a sprint");
      if (!con.query("SELECT 1 FROM teams WHERE id=?").get(team)) return err(404, "Team not found");
      if (!mayPriv(con, me, "sprints", team)) return err(403, NOT_SPRINTS);
      const f = sprintFields(b, null);
      if (Array.isArray(f)) return f;
      const clash = overlap(con, team, f.start, f.end, 0) ?? taken(con, team, f.name, 0);
      if (clash) return clash;
      const ts = now();
      const id = Number(con.query('INSERT INTO sprints(team_id, name, label, goal, start, "end", ext_id, board_id, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(team, f.name, f.label, f.goal, f.start, f.end, f.ext_id, f.board_id, ts, ts).lastInsertRowid);
      const s = sprintById(con, id)!;
      logTeamChange(con, me, "sprint", id, team, null, sprintRec(s), ts);
      return [sprintJson(con, s), 201];
    }
    if (p.length !== 2) return err(404, "Unknown endpoint");
    const s = Number.isInteger(Number(p[1])) ? sprintById(con, Number(p[1])) : null;
    if (!s || !seesSprints(con, me, s.team_id)) return err(404, "Sprint not found");
    if (method === "GET") return [sprintJson(con, s), 200];
    if (method !== "PATCH" && method !== "DELETE") return err(404, "Unknown endpoint");
    if (!mayPriv(con, me, "sprints", s.team_id)) return err(403, NOT_SPRINTS);
    const conflict = stale(con, b, "sprint", s.rev, s.id, () => sprintJson(con, s));
    if (conflict) return conflict;
    const ts = now();
    if (method === "DELETE") {
      skipSlot(con, s);
      con.query("DELETE FROM sprints WHERE id=?").run(s.id);
      endRoom(`objectives:${s.team_id}:sprint:${s.id}`);
      logTeamChange(con, me, "sprint", s.id, s.team_id, sprintRec(s), null, ts);
      return [{ deleted: s.id }, 200];
    }
    const f = sprintFields(b, s);
    if (Array.isArray(f)) return f;
    const bad = saveSprint(con, me, s, f, ts);
    if (bad) return bad;
    const next = sprintById(con, s.id)!;
    if (next.rev !== s.rev) logTeamChange(con, me, "sprint", s.id, s.team_id, sprintRec(s), sprintRec(next), ts);
    return [sprintJson(con, sprintById(con, s.id)!), 200];
  }
  // /api/capacity?sprint=N, /api/capacity/N/copy, /api/capacity/N/<person>
  const sid = p.length === 1 ? Number(q.get("sprint")) : Number(p[1]);
  const s = Number.isInteger(sid) ? sprintById(con, sid) : null;
  if (!s || !canSee(me, { team_id: s.team_id })) return err(404, "Sprint not found");
  const edit = can(me, "team", { team_id: s.team_id });
  if (p.length === 1 && method === "GET") {
    // Members see everyone's planned SP and OOO days, but only their own completed SP (and the team's total).
    const t = sprintTable(con, s) as { rows: Dict[] };
    if (!edit) memberView(t, me);
    return [{ ...t, can_edit: edit, ...(edit ? { sp_per_day: spPerDay(con, s) } : {}) }, 200];
  }
  const ack = p.length === 4 && p[3] === "ack";
  if (ack ? method !== "POST" && method !== "DELETE" : p.length !== 3 || (p[2] === "copy" ? method !== "POST" : method !== "PATCH")) return err(404, "Unknown endpoint");
  if (!edit) return err(403, NOT_ALLOWED);
  const ts = now();
  if (p[2] === "copy") {
    const r = copyPlanned(con, me, s, ts);
    if (!r) return err(400, "There is no earlier sprint to copy from");
    if (r.changed) ownSprint(con, s, ts);
    return [{ ...sprintTable(con, sprintById(con, s.id)!), can_edit: edit, copied_from: r.prev.id }, 200];
  }
  const person = Number.isInteger(Number(p[2])) ? personById(con, Number(p[2])) : null;
  if (!person || (person.team_id !== s.team_id && !capRow(con, s.id, person.id))) return err(404, "That person is not in the sprint's team");
  if (ack) return keepAnyway(con, me, s, person, method === "POST");
  const was = capRow(con, s.id, person.id);
  const conflict = stale(con, b, "capacity", was?.rev ?? 0, `${s.id}:${person.id}`, () => capRec(s, person, was));
  if (conflict) return conflict;
  const f: Partial<Pick<CapRow, "planned_sp" | "base_sp" | "completed_sp" | "ext_id" | "counted">> = {};
  for (const k of ["planned_sp", "completed_sp"] as const) {
    if (!Object.hasOwn(b, k)) continue;
    const v = spArg(b[k], k, true);
    if (Array.isArray(v)) return v;
    f[k] = v;
  }
  // resolve (Accept or Edit on a flag) is still accepted; since #493 available no longer depends on planned SP, so it
  // changes nothing. planned_sp null resets the row to auto (no stored value).
  if (Object.hasOwn(b, "resolve") && typeof b.resolve !== "boolean") return err(400, "resolve must be true or false");
  if (Object.hasOwn(f, "planned_sp")) f.base_sp = null;
  if (Object.hasOwn(b, "ext_id")) {
    const v = extArg(b.ext_id, "ext_id");
    if (Array.isArray(v)) return v;
    f.ext_id = v;
  }
  // Counted in this sprint (#556): true or false overrides the person's default here; null follows it again.
  if (Object.hasOwn(b, "counted")) {
    if (b.counted !== null && typeof b.counted !== "boolean") return err(400, "counted must be true, false or null");
    f.counted = b.counted === null ? null : b.counted ? 1 : 0;
  }
  if (setCap(con, me, s, person, f, ts)) ownSprint(con, s, ts);
  const t = sprintTable(con, s) as { rows: Dict[] };
  if (!edit) memberView(t, me);
  return [t.rows.find(r => r.person_id === person.id), 200];
}

/** Copy the pinned planned SP from the sprint before `s` for the team's members now; its auto rows (nothing stored)
 * stay auto here. Returns that sprint and whether any row changed, or null when there is none. */
function copyPlanned(con: Database, me: Person, s: SprintRow, ts: number): { prev: SprintRow; changed: boolean } | null {
  const prev = con.query("SELECT * FROM sprints WHERE team_id=? AND start<? ORDER BY start DESC LIMIT 1").get(s.team_id, s.start) as SprintRow | null;
  if (!prev) return null;
  const from = con.query("SELECT c.person_id, c.planned_sp FROM capacity c JOIN people p ON p.id=c.person_id WHERE c.sprint_id=? AND p.team_id=? AND c.planned_sp IS NOT NULL")
    .all(prev.id, s.team_id) as { person_id: number; planned_sp: number }[];
  let changed = false;
  for (const c of from) changed = setCap(con, me, s, personById(con, c.person_id)!, { planned_sp: c.planned_sp, base_sp: null }, ts) || changed;
  return { prev, changed };
}

const cadenceRow = (con: Database, team: number) => con.query("SELECT * FROM sprint_cadence WHERE team_id=?").get(team) as CadenceRow | null;
const cadenceRec = (c: CadenceRow): Dict => ({ team_id: c.team_id, weeks: c.weeks, first: c.first, pattern: c.pattern, first_n: c.first_n, ahead: c.ahead, rev: c.rev });

/** The sprint list GET /api/sprints and the cadence endpoints reply with. can_edit: change the sprints, by role or
 * privilege (#748); can_setup: the rest too (capacity, PIs, the cadence, how sprints start), by role alone. */
export function sprintList(con: Database, me: Person, team: number | null): Dict {
  const c = team === null ? null : cadenceRow(con, team);
  return { team_id: team, can_edit: team !== null && mayPriv(con, me, "sprints", team), can_setup: team !== null && can(me, "team", { team_id: team }), cadence: c && cadenceRec(c), ...(team === null ? {} : { by_hand: byHand(con, team) }),
    sprints: (team === null ? [] : teamSprints(con, team)).map(s => withTotals(con, s)), pis: team === null ? [] : teamPis(con, team) };
}

/** Remember that a repeating sprint's slot is taken (it was deleted or edited), so the cadence doesn't make it again.
 * The slot is its start and end: a changed cadence's slot on the same start but another end is new (#255). */
function skipSlot(con: Database, s: SprintRow): void {
  if (s.cadence_start !== null) con.query('INSERT OR IGNORE INTO sprint_cadence_skip_slot(team_id, start, "end") VALUES (?, ?, ?)').run(s.team_id, s.cadence_start, s.end);
}

/** A PM changed a repeating sprint's SP: it is theirs now, like an edited one, so a cadence change keeps it. */
export function ownSprint(con: Database, s: SprintRow, ts: number): void {
  if (s.cadence_start === null) return;
  skipSlot(con, s);
  con.query("UPDATE sprints SET cadence_start=NULL, updated=?, rev=rev+1 WHERE id=?").run(ts, s.id);
}

/** Make the sprints the team's cadence wants today and doesn't have (#203): the running one and the next few, each
 * with the planned SP of the sprint before. A slot is left out when it was deleted or edited, or when another sprint
 * already has one of its days. Logged as whoever set the cadence (else `me`). `replaced`: the not-yet-started sprints
 * a cadence change removed, in date order; a new sprint takes the label of the one that started the same day, else
 * of the next unused one by position (#359). */
function fillCadence(con: Database, team: number, me: Person, replaced: Pick<SprintRow, "start" | "label">[] = []): void {
  const c = cadenceRow(con, team);
  // A team whose sprints come from a Jira board (#201) or GitLab iterations (#539) gets them from there: the cadence
  // makes none meanwhile.
  if (!c || con.query("SELECT 1 FROM jira_boards WHERE team_id=?1 UNION ALL SELECT 1 FROM gitlab_iterations WHERE team_id=?1").get(team)) return;
  const by = (c.updated_by === null ? null : personById(con, c.updated_by)) ?? me, ts = now(), day = today(CFG.timezone);
  const slots = slotsFor(c, day), used = new Set(replaced.filter(r => slots.some(s => s.start === r.start)));
  let k = 0;
  const labelFor = (start: string) => {
    if (start <= day) return null;
    const same = replaced.find(r => r.start === start);
    if (same) return same.label;
    while (k < replaced.length && used.has(replaced[k]!)) k++;
    const r = replaced[k];
    if (r) used.add(r);
    return r?.label ?? null;
  };
  for (const slot of slots) {
    if (con.query(`SELECT 1 FROM sprints WHERE team_id=? AND cadence_start=?
      UNION ALL SELECT 1 FROM sprint_cadence_skip WHERE team_id=? AND start=?
      UNION ALL SELECT 1 FROM sprint_cadence_skip_slot WHERE team_id=? AND start=? AND "end"=?`).get(team, slot.start, team, slot.start, team, slot.start, slot.end)) continue;
    if (overlap(con, team, slot.start, slot.end, 0)) continue;
    const id = Number(con.query('INSERT INTO sprints(team_id, name, label, start, "end", cadence_start, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(team, slot.name, labelFor(slot.start), slot.start, slot.end, slot.start, ts, ts).lastInsertRowid);
    const s = sprintById(con, id)!;
    logTeamChange(con, by, "sprint", id, team, null, sprintRec(s), ts);
    copyPlanned(con, by, s, ts);
  }
}

/** A whole number from lo to hi, else a 400 naming it. */
function intArg(v: unknown, what: string, lo: number, hi: number): number | Reply {
  return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : err(400, `${what} must be a whole number from ${lo} to ${hi}`);
}

/** PUT /api/sprints/cadence sets a team's cadence, DELETE stops it; both reply with the sprint list. A new or changed
 * cadence replaces the repeating sprints that haven't started (edited ones are the PM's and stay), then makes the
 * ones it wants. Stopping keeps every sprint as it is. */
function cadenceRoute(method: string, b: Dict, con: Database, me: Person): Reply {
  if (method !== "PUT" && method !== "DELETE") return err(404, "Unknown endpoint");
  const team = teamArg(b.team_id, me);
  if (Array.isArray(team)) return team;
  if (team === null) return err(400, "You are not on a team, so there is nowhere to repeat sprints");
  if (!con.query("SELECT 1 FROM teams WHERE id=?").get(team)) return err(404, "Team not found");
  if (!can(me, "team", { team_id: team })) return err(403, NOT_ALLOWED);
  const was = cadenceRow(con, team);
  const conflict = stale(con, b, "cadence", was?.rev ?? 0, team, () => (was ? cadenceRec(was) : {}));
  if (conflict) return conflict;
  const ts = now(), day = today(CFG.timezone);
  if (method === "DELETE") {
    if (was) {
      con.query("DELETE FROM sprint_cadence WHERE team_id=?").run(team);
      con.query("DELETE FROM sprint_cadence_skip WHERE team_id=?").run(team);
      con.query("DELETE FROM sprint_cadence_skip_slot WHERE team_id=?").run(team);
      con.query("UPDATE sprints SET cadence_start=NULL WHERE team_id=?").run(team);
      logTeamChange(con, me, "cadence", team, team, cadenceRec(was), null, ts);
    }
    return [sprintList(con, me, team), 200];
  }
  const weeks = b.weeks;
  if (!CADENCE_WEEKS.includes(weeks as 1)) return err(400, "weeks must be 1, 2, 3 or 4");
  const first = dateArg(b.first, "first");
  if (typeof first !== "string") return first;
  const pattern = typeof b.pattern === "string" ? head(strip(b.pattern), 80) : "";
  if (!pattern.includes("{n}")) return err(400, "The name pattern needs {n} where the sprint number goes, like Sprint {n}");
  const firstN = Object.hasOwn(b, "first_n") ? intArg(b.first_n, "first_n", 0, 99999) : 1;
  if (typeof firstN !== "number") return firstN;
  const ahead = Object.hasOwn(b, "ahead") ? intArg(b.ahead, "ahead", 1, MAX_AHEAD) : 3;
  if (typeof ahead !== "number") return ahead;
  const same = was && was.weeks === weeks && was.first === first && was.pattern === pattern && was.first_n === firstN;
  if (was && same && was.ahead === ahead) return [sprintList(con, me, team), 200];
  // The not-yet-started repeating sprints a change replaces: the new ones take their labels (fillCadence).
  const replaced: SprintRow[] = [];
  if (was && !same) {
    // Only sprints that haven't started change: the future repeating ones the PM never touched go. Deleted slots stay
    // skipped, so a deleted sprint never comes back.
    for (const s of con.query("SELECT * FROM sprints WHERE team_id=? AND cadence_start IS NOT NULL AND start>? AND started IS NULL ORDER BY start").all(team, day) as SprintRow[]) {
      replaced.push(s);
      con.query("DELETE FROM sprints WHERE id=?").run(s.id);
      endRoom(`objectives:${s.team_id}:sprint:${s.id}`);
      logTeamChange(con, me, "sprint", s.id, team, sprintRec(s), null, ts);
    }
  }
  con.query(`INSERT INTO sprint_cadence(team_id, weeks, first, pattern, first_n, ahead, updated_by, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(team_id) DO UPDATE SET weeks=excluded.weeks, first=excluded.first, pattern=excluded.pattern, first_n=excluded.first_n, ahead=excluded.ahead,
    updated_by=excluded.updated_by, updated=excluded.updated, rev=rev+1`).run(team, weeks as number, first, pattern, firstN, ahead, me.id, ts);
  logTeamChange(con, me, "cadence", team, team, was && cadenceRec(was), cadenceRec(cadenceRow(con, team)!), ts);
  fillCadence(con, team, me, replaced);
  return [sprintList(con, me, team), 200];
}

/** Keep anyway (#106): acknowledge a person's flag at today's OOO days and available SP (#587) (POST), or take that
 * back (DELETE). */
function keepAnyway(con: Database, me: Person, s: SprintRow, p: Person, on: boolean): Reply {
  const row = () => (sprintTable(con, s) as { rows: Dict[] }).rows.find(r => r.person_id === p.id)!;
  const r = row(), was = con.query("SELECT ack_ooo_days, ack_available_sp FROM capacity_ack WHERE sprint_id=? AND person_id=?").get(s.id, p.id) as Ack | null;
  if (on && r.flag === "") return err(400, "There is nothing to keep: the planned SP fits");
  const rec = (a: Ack | null): Dict | null => (a === null ? null : { sprint_id: s.id, sprint: s.name, person_id: p.id, name: display(p), team_id: s.team_id, planned_sp: r.planned_sp, ...a });
  const next: Ack | null = on ? { ack_ooo_days: (r.ooo_days as number) - (r.worked_days as number), ack_available_sp: r.available_sp as number } : null;
  if (was?.ack_ooo_days !== next?.ack_ooo_days || was?.ack_available_sp !== next?.ack_available_sp) {
    if (next) setAck(con, s.id, p.id, next);
    else con.query("DELETE FROM capacity_ack WHERE sprint_id=? AND person_id=?").run(s.id, p.id);
    logTeamChange(con, me, "capacity_ack", `${s.id}:${p.id}`, s.team_id, rec(was), rec(next), now());
  }
  return [row(), 200];
}

/** Store a person's kept flag in a sprint (#106, #587). */
export function setAck(con: Database, sprint: number, person: number, a: Ack): void {
  con.query("INSERT INTO capacity_ack(sprint_id, person_id, ack_ooo_days, ack_available_sp) VALUES (?, ?, ?, ?) ON CONFLICT(sprint_id, person_id) DO UPDATE SET ack_ooo_days=excluded.ack_ooo_days, ack_available_sp=excluded.ack_available_sp")
    .run(sprint, person, a.ack_ooo_days, a.ack_available_sp);
}

/** How many ended sprints a suggestion's rate looks back over (#204), as the velocity average does (#107). */
const RATE_SPRINTS = 3;

/** The team's SP completed per available person-day at full capacity (#204), over its last RATE_SPRINTS ended sprints
 * before `s` with completed SP entered; null with none. Uses each person's capacity % today, and only counted people
 * (#556). */
function spPerDay(con: Database, s: SprintRow): number | null {
  const rows: { completed_sp: number | null; days: number; capacity_pct: number; counted: boolean }[] = [];
  const list = (con.query(`SELECT * FROM sprints s WHERE team_id=? AND start<? AND EXISTS (SELECT 1 FROM capacity c WHERE c.sprint_id=s.id AND c.completed_sp IS NOT NULL)
    ORDER BY start DESC`).all(s.team_id, s.start) as SprintRow[]).filter(x => ended(con, x)).slice(0, RATE_SPRINTS);
  for (const p of list) {
    rows.push(...(sprintTable(con, p) as { rows: typeof rows }).rows.filter(r => r.counted));
  }
  return perDay(rows);
}

/** How many ended sprints velocity looks back over (#107). */
const VELOCITY_SPRINTS = 8;

/** Per-person velocity (#107): each person's planned and completed SP over the team's last VELOCITY_SPRINTS ended
 * sprints, oldest first. Only the team's PM and admins see it. */
function velocity(con: Database, team: number): Dict {
  const list = teamSprints(con, team).filter(s => ended(con, s)).slice(-VELOCITY_SPRINTS);
  type Cell = { planned_sp: number | null; completed_sp: number | null; counted: boolean };
  const tables = list.map(s => sprintTable(con, s) as { rows: ({ person_id: number; name: string; in_team: boolean } & Cell)[] });
  const people = new Map<number, { person_id: number; name: string; in_team: boolean; sprints: Cell[] }>();
  tables.forEach((t, i) => {
    for (const r of t.rows) {
      if (r.planned_sp === null && r.completed_sp === null && !r.in_team) continue;
      const p = people.get(r.person_id) ?? { person_id: r.person_id, name: r.name, in_team: r.in_team, sprints: list.map((): Cell => ({ planned_sp: null, completed_sp: null, counted: true })) };
      // counted (#556): whether the sprint's team totals (the velocity chart's) include them.
      p.sprints[i] = { planned_sp: r.planned_sp, completed_sp: r.completed_sp, counted: r.counted };
      people.set(r.person_id, p);
    }
  });
  return { sprints: list.map(s => ({ id: s.id, name: s.name, start: s.start, end: s.end })),
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })) };
}
