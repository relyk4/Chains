// Sprints for the Calendar from a tracker (#201 Jira boards, #539 GitLab iterations): an admin picks, per team, where
// its sprints come from; a sync reads them (name, start, end) and, per current or closed one, the done story points
// summed per assignee and matched to the team's people by email or sign-in id, or by display name. Read only toward
// the tracker, on the integration's own site, token and project allow-list. Each tracker brings its own table, its
// settings and its fetch; this file is what they share.
//
// Nothing typed by hand is silently replaced: each sprint and capacity row keeps the values the tracker last sent
// (synced, synced_sp). A sync changes a value only while it is still what the tracker sent before (or empty);
// otherwise the difference is listed as pending and the PM accepts it, or not.
import type { Database } from "bun:sqlite";
import { renameSprints, sprintNames } from "../sprintrename";
import { can, canSee, type Person } from "../access";
import { logTeamChange } from "../changes";
import { CFG } from "../config";
import { tx } from "../db";
import { display, personById } from "../people";
import { capRow, overlap, ownSprint, setCap, sprintById, sprintRec, taken, type SprintRow } from "../sprints";
import { sameName } from "../../web/src/model/core";
import { dayTs, handState } from "../sprintstate";
import { err, type Reply } from "../routes";
import { dayNum, isoDay, weekday } from "../../shared/dates";
import { MAX_SP } from "../../shared/plan";
import type { SprintState } from "../../shared/sprintstate";
import { dumps, loads, lower, now, type Dict } from "../compat";
import { recentSay } from "./common";
import { IntError, type IntCfg } from "./http";
import { intCfg, intRow } from "./registry";

/** The newest sprints a sync looks at. */
export const KEEP = 20;
const FIELDS = ["name", "start", "end"] as const;

/** A tracker assignee's done SP in one sprint; email may be a user name, matched against sign-in ids too. */
export interface Done { email: string; name: string; sp: number }
/** One sprint as the tracker sends it; done is null for one that hasn't started. */
export interface ExtSprint { id: string; name: string; start: string; end: string; done: Map<string, Done> | null;
  /** The tracker's own state (#745), missing when it sends none known; closed: the day it was completed, when it says;
   * planned_end: the end it was planned to have, when it closed before it. */
  state?: SprintState; closed?: string | null; planned_end?: string | null }
/** What a sync keeps per sprint, to compare with later: the sprint's fields and, for current and closed sprints, each
 * matched person's completed SP. */
interface Kept { sprint_id: number; ext_id: string; name: string; start: string; end: string; sp: Record<string, number> | null; state?: SprintState; closed?: string | null; planned_end?: string | null }
interface Result { created: number; updated: number; filled: number; unmatched: { sprint: string; who: string; sp: number }[];
  skipped: { sprint: string; why: string }[]; trimmed: { sprint: string; end: string }[]; jira: Kept[]; note?: string }

/** One tracker's sprint source. */
export interface SprintSrc {
  kind: "jira" | "gitlab"; label: string;
  /** The per-team table (team_id, <col>, ts, result, error, error_ts) and the column naming where sprints come from;
   * replies name it the same. */
  table: "jira_boards" | "gitlab_iterations"; col: "board_id" | "scope";
  /** The tracker's value in each pending difference. */
  key: "jira" | "gitlab";
  /** The 409 when the team has no source set. */
  none: string;
  /** The sprints, oldest first, at most KEEP; a string says why there are none (no error: nothing to fix by syncing
   * again). Throws IntError when it fails. */
  fetch(cfg: IntCfg, link: string): Promise<ExtSprint[] | string>;
}

interface LinkRow { team_id: number; link: string; ts: number | null; result: string | null; error: string | null; error_ts: number | null }

const linkRow = (con: Database, src: SprintSrc, team: number) =>
  con.query(`SELECT team_id, ${src.col} link, ts, result, error, error_ts FROM ${src.table} WHERE team_id=?`).get(team) as LinkRow | null;

/** Every team and its link ("" for none), for the tracker's card in Settings. */
export function teamLinks(con: Database, src: SprintSrc): Dict[] {
  return (con.query(`SELECT t.id team_id, t.name team, b.${src.col} FROM teams t LEFT JOIN ${src.table} b ON b.team_id=t.id ORDER BY t.name COLLATE NOCASE`)
    .all() as Dict[]).map(r => ({ ...r, [src.col]: r[src.col] ?? "" }));
}

/** Set one team's link from the admin's PUT ("" for none). A changed link forgets its last sync. */
export function setTeamLink(con: Database, src: SprintSrc, team: number, link: string): void {
  if (!link) con.query(`DELETE FROM ${src.table} WHERE team_id=?`).run(team);
  else if (linkRow(con, src, team)?.link !== link) con.query(`INSERT OR REPLACE INTO ${src.table}(team_id, ${src.col}) VALUES (?, ?)`).run(team, link);
}

export const halves = (v: number) => Math.min(MAX_SP, Math.round(v * 2) / 2);

/** Give a sprint the tracker's state and dates for it; closed_by stays empty, as nobody here closed it. */
function setState(con: Database, id: number, j: Pick<ExtSprint, "start" | "end" | "state" | "closed" | "planned_end">): void {
  con.query("UPDATE sprints SET started=?, closed=?, planned_end=?, started_by=NULL, closed_by=NULL WHERE id=?")
    .run(j.state === "planned" ? null : dayTs(j.start), j.state === "closed" ? dayTs(j.closed ?? j.end) : null, j.planned_end ?? null, id);
}
/** What a sync remembers of a sprint, to tell later what nobody changed by hand. */
const sent = (j: ExtSprint) => dumps({ name: j.name, start: j.start, end: j.end, ...(j.state ? { state: j.state } : {}) }, { compact: true });
/** The day number of the last weekday on or before `d`: a sprint to Friday and one to that Sunday end on the same one. */
const lastWeekday = (d: string) => { const n = dayNum(d)!; return n - Math.max(0, weekday(n) - 4) };

/** A tracker sprint's last day of its own. One of whole weeks (Monday to Monday) ends the day the next one starts, also
 * when it is the last in the list, with no next one to show it. */
const lastDay = (j: { start: string; end: string }) => { const a = dayNum(j.start)!, z = dayNum(j.end)!; return z > a && (z - a) % 7 === 0 ? isoDay(z - 1) : j.end };

/** The names a sync may give the team's sprints: each one's name once it is through, and the sprints that take the
 * tracker's. One another sprint would then have too is left as it is, for the PM: tasks name their sprint (#746). */
function follows(con: Database, team: number, list: ExtSprint[]): { names: Map<number, string>; take: Map<number, string> } {
  const names = new Map(sprintNames(con, team).map(s => [s.id, s.name])), was = new Map(names), take = new Map<number, string>();
  for (const j of list) {
    const s = con.query("SELECT * FROM sprints WHERE team_id=? AND ext_id=?").get(team, j.id) as SprintRow | null;
    if (s?.synced && s.name !== j.name && (loads(s.synced) as Dict).name === s.name) { take.set(s.id, j.name); names.set(s.id, j.name) }
  }
  for (let more = true; more;) {
    more = false;
    for (const [id, name] of take) if ([...names].some(([x, n]) => x !== id && sameName(n, name))) { take.delete(id); names.set(id, was.get(id)!); more = true }
  }
  return { names, take };
}
/** A new sprint's name: the tracker's, numbered when another of the team's sprints has it. */
function freeName(names: Map<number, string>, name: string): string {
  const has = (n: string) => [...names.values()].some(x => sameName(x, n));
  let out = name;
  for (let k = 2; has(out); k++) { const end = ` (${k})`; out = Array.from(name).slice(0, 80 - end.length).join("") + end }
  return out;
}

/** Write a sync into the team's sprints and capacity, in one transaction; `by` is who asked (null: the background poll). */
function apply(con: Database, src: SprintSrc, team: number, board: string, list: ExtSprint[], by: Person | null): Result {
  const ts = now(), out: Result = { created: 0, updated: 0, filled: 0, unmatched: [], skipped: [], trimmed: [], jira: [] };
  // Back-to-back sprints may share a day (one ends Wednesday, the next starts that Wednesday); Chains sprints can't
  // overlap, so the earlier one ends the day before.
  list.forEach((j, i) => {
    const nx = list[i + 1];
    if (nx && nx.start === j.end && j.start < j.end) {
      j.end = isoDay(dayNum(j.end)! - 1);
      out.trimmed.push({ sprint: j.name, end: j.end });
    }
  });
  const people = con.query("SELECT * FROM people WHERE team_id=?").all(team) as Person[], before = sprintNames(con, team), { names, take } = follows(con, team, list);
  const match = (d: Done) => people.find(p => (d.email && lower(p.login) === lower(d.email)) || (d.name && lower(display(p)) === lower(d.name)));
  for (const j of list) {
    let s = con.query("SELECT * FROM sprints WHERE team_id=? AND ext_id=?").get(team, j.id) as SprintRow | null;
    if (!s) {
      const hit = con.query('SELECT * FROM sprints WHERE team_id=? AND start<=? AND "end">=? ORDER BY start').all(team, j.end, j.start) as SprintRow[];
      // Only a sprint typed by hand for the same working days is the tracker's sprint (decision 88): trackers often run
      // to Sunday, or to the Monday trimmed above, where a team's own ends on Friday. One that merely overlaps is another
      // sprint (a one-week iteration inside a two-week sprint, #665), and one already tied stays as it is. A tracker
      // sprint on exactly the hand-made one's dates comes before one that differs by the weekend.
      const last = lastDay(j), near = hit.filter(h => h.start <= last), own = near.length === 1 && near[0]!.ext_id === null && near[0]!.start === j.start ? near[0]! : null;
      const same = own && (own.end === j.end || lastWeekday(own.end) === lastWeekday(last) && !list.some(k => k !== j && k.start === own.start && k.end === own.end));
      if (hit.length && !same) {
        out.skipped.push({ sprint: j.name, why: `${j.start} to ${j.end} overlaps ${hit[0]!.name}, ${hit[0]!.start} to ${hit[0]!.end}` });
        continue;
      }
      let id: number;
      if (hit.length) { // link it, and let the PM accept its name and last day
        id = hit[0]!.id;
        // A repeating sprint linked to a tracker is the tracker's now: a cadence change must not replace it.
        ownSprint(con, hit[0]!, ts);
        con.query("UPDATE sprints SET ext_id=?, board_id=?, updated=?, rev=rev+1 WHERE id=?").run(j.id, board, ts, id);
        logTeamChange(con, by, "sprint", id, team, sprintRec(hit[0]!), sprintRec(sprintById(con, id)!), ts);
      } else {
        id = Number(con.query('INSERT INTO sprints(team_id, name, start, "end", ext_id, board_id, created, updated, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(team, freeName(names, j.name), j.start, j.end, j.id, board, ts, ts, sent(j)).lastInsertRowid);
        names.set(id, sprintById(con, id)!.name);
        if (j.state) setState(con, id, j);
        out.created++;
        logTeamChange(con, by, "sprint", id, team, null, sprintRec(sprintById(con, id)!), ts);
      }
      s = con.query("SELECT * FROM sprints WHERE id=?").get(id) as SprintRow;
    }
    // Each field follows the tracker while it still holds what the tracker sent last time; a hand-typed one waits for the PM.
    const was: Dict = s.synced ? (loads(s.synced) as Dict) : {};
    const next = { name: s.name, start: s.start, end: s.end };
    for (const f of FIELDS) if (s[f] !== j[f] && was[f] === s[f] && (f !== "name" || take.has(s.id))) next[f] = j[f];
    if ((next.start !== s.start || next.end !== s.end) && overlap(con, team, next.start, next.end, s.id)) [next.start, next.end] = [s.start, s.end];
    // Its state too (#745): followed while nobody here started or closed it since the tracker last said.
    const have = handState(s), follow = j.state !== undefined && j.state !== have && (was.state === undefined ? s.started === null && s.closed === null : was.state === have);
    if (follow) setState(con, s.id, j);
    if (FIELDS.some(f => next[f] !== s[f]) || s.board_id !== board || follow) {
      con.query('UPDATE sprints SET name=?, start=?, "end"=?, board_id=?, updated=?, rev=rev+1 WHERE id=?').run(next.name, next.start, next.end, board, ts, s.id);
      if (FIELDS.some(f => next[f] !== s[f]) || follow) out.updated++;
      logTeamChange(con, by, "sprint", s.id, team, sprintRec(s), sprintRec(sprintById(con, s.id)!), ts);
    }
    con.query("UPDATE sprints SET synced=? WHERE id=?").run(sent(j), s.id);
    const row = sprintById(con, s.id)!, kept: Kept = { sprint_id: s.id, ext_id: j.id, name: j.name, start: j.start, end: j.end, sp: null, ...(j.state ? { state: j.state, closed: j.closed ?? null, planned_end: j.planned_end ?? null } : {}) };
    out.jira.push(kept);
    if (!j.done) continue;
    // Completed SP: every member's done SP (0 with none); tracker people who match nobody are listed for the PM.
    const sp = new Map<number, number>(people.map(p => [p.id, 0]));
    for (const d of j.done.values()) {
      const p = match(d);
      if (p) sp.set(p.id, sp.get(p.id)! + d.sp);
      else out.unmatched.push({ sprint: j.name, who: d.name, sp: halves(d.sp) });
    }
    kept.sp = {};
    for (const p of people) {
      const v = halves(sp.get(p.id)!), c = capRow(con, s.id, p.id), cur = c?.completed_sp ?? null;
      kept.sp[p.id] = v;
      if (cur === v || (cur !== null && cur !== (c?.synced_sp ?? null))) setCap(con, by, row, p, { synced_sp: v }, ts);
      else {
        setCap(con, by, row, p, { completed_sp: v, synced_sp: v }, ts);
        out.filled++;
      }
    }
  }
  // Together, once every sprint has its name: in a renumbering each new name was still the next sprint's.
  renameSprints(con, by, team, before, src.label);
  return out;
}

const RUNNING = new Set<string>();    // kind:team whose sync is under way: one at a time each
const MANUAL = new Map<string, number>(); // kind:team -> time of the last Sync now

/** Sync one team's sprints now and keep the result or the error. Throws IntError when it fails. */
async function syncTeam(src: SprintSrc, team: number, by: Person | null, manual = false): Promise<"done" | "running" | "recent"> {
  const k = `${src.kind}:${team}`;
  if (RUNNING.has(k)) return "running";
  if (manual && now() - (MANUAL.get(k) ?? 0) < CFG.sync_gap) return "recent";
  RUNNING.add(k);
  if (manual) MANUAL.set(k, now());
  let error: string | null = null;
  try {
    const [r, b] = tx(con => [intRow(con, src.kind), linkRow(con, src, team)] as const);
    if (!b) return "done";
    let list: ExtSprint[] | string | null = null;
    if (!r || !r.enabled) error = `${src.label} is turned off in Settings > Integrations`;
    else {
      const cfg = intCfg(r);
      cfg._deadline = now() + CFG.pull_timeout;
      try {
        list = await src.fetch(cfg, b.link);
      } catch (e) {
        if (e instanceof IntError) error = e.message;
        else {
          process.stderr.write(`integration ${src.kind} sprints: unexpected reply (${(e as Error)?.constructor?.name ?? "Error"})\n`);
          error = `${src.label} sent a reply the server could not read`;
        }
      }
    }
    tx(con => {
      // The admin may have changed or removed the link while the tracker answered: then this sync is moot.
      if (linkRow(con, src, team)?.link !== b.link) return;
      const at = now();
      if (list) {
        const res = typeof list === "string" ? { ...apply(con, src, team, b.link, [], null), note: list } : apply(con, src, team, b.link, list, by && personById(con, by.id));
        con.query(`UPDATE ${src.table} SET ts=?, result=?, error=NULL, error_ts=NULL WHERE team_id=?`).run(at, dumps(res, { compact: true }), team);
      } else con.query(`UPDATE ${src.table} SET error=?, error_ts=? WHERE team_id=?`).run(error, at, team);
    });
  } finally {
    RUNNING.delete(k);
  }
  if (error) throw new IntError(error);
  return "done";
}

/** Background sync for every team with a link (the poll calls it on the tracker's interval). */
export async function syncAll(src: SprintSrc): Promise<void> {
  for (const { team_id } of tx(con => con.query(`SELECT team_id FROM ${src.table}`).all() as { team_id: number }[])) {
    try {
      await syncTeam(src, team_id, null);
    } catch (e) {
      process.stderr.write(`integration ${src.kind} sprints: ${e instanceof IntError ? e.message : (e as Error)?.constructor?.name}\n`);
    }
  }
}

/** What the Capacity tab shows: the team's link, when it last synced, what didn't match, and, for the PM, the tracker's
 * values that differ from what's in Chains now (pending), each with what to accept. */
function state(con: Database, src: SprintSrc, team: number, me: Person): Dict {
  const b = linkRow(con, src, team), r = intRow(con, src.kind), edit = can(me, "team", { team_id: team });
  const res = b?.result ? (loads(b.result) as Result) : null;
  const pending: Dict[] = [];
  for (const k of edit && res ? res.jira : []) {
    const s = sprintById(con, k.sprint_id);
    if (!s || s.team_id !== team || s.ext_id !== k.ext_id) continue;
    // A whole-weeks sprint's end is the next one's first day: not offered over a last day that already matches it.
    const ends = s.start === k.start && lastDay(k) !== k.end && lastWeekday(s.end) === lastWeekday(lastDay(k));
    for (const f of FIELDS) if (s[f] !== k[f] && !(f === "end" && ends)) pending.push({ sprint_id: s.id, sprint: s.name, field: f, have: s[f], [src.key]: k[f] });
    if (k.state && k.state !== handState(s)) pending.push({ sprint_id: s.id, sprint: s.name, field: "state", have: handState(s), [src.key]: k.state });
    for (const [pid, v] of Object.entries(k.sp ?? {})) {
      const p = personById(con, Number(pid)), have = capRow(con, s.id, Number(pid))?.completed_sp ?? null;
      if (p && have !== v) pending.push({ sprint_id: s.id, sprint: s.name, field: "completed_sp", person_id: p.id, name: display(p), have, [src.key]: v });
    }
  }
  return { team_id: team, enabled: !!r?.enabled, [src.col]: b?.link ?? null, can_sync: edit, ts: b?.ts ?? null,
    error: b?.error ?? null, error_ts: b?.error_ts ?? null, created: res?.created ?? 0, updated: res?.updated ?? 0, filled: res?.filled ?? 0,
    unmatched: edit ? res?.unmatched ?? [] : [], skipped: edit ? res?.skipped ?? [] : [], trimmed: edit ? res?.trimmed ?? [] : [], pending,
    ...(res?.note ? { note: res.note } : {}) };
}

/** Accept one pending value: a sprint's name, start, end or state, or a person's completed SP. */
function accept(con: Database, src: SprintSrc, team: number, me: Person, b: Dict): Reply | null {
  const res = loads(linkRow(con, src, team)?.result ?? "null") as Result | null;
  const k = res?.jira.find(x => x.sprint_id === b.sprint_id);
  const s = k ? sprintById(con, k.sprint_id) : null;
  if (!k || !s || s.team_id !== team || s.ext_id !== k.ext_id) return err(404, `That sprint isn't in the last ${src.label} sync`);
  const ts = now();
  if (b.field === "completed_sp") {
    const p = typeof b.person_id === "number" ? personById(con, b.person_id) : null;
    const v = p ? k.sp?.[p.id] : undefined;
    if (!p || v === undefined) return err(404, `That person has no completed SP from ${src.label} in this sprint`);
    setCap(con, me, s, p, { completed_sp: v, synced_sp: v }, ts);
    return null;
  }
  if (b.field === "state" && k.state) {
    if (k.state === handState(s)) return null;
    setState(con, s.id, k);
    con.query("UPDATE sprints SET updated=?, rev=rev+1 WHERE id=?").run(ts, s.id);
    logTeamChange(con, me, "sprint", s.id, team, sprintRec(s), sprintRec(sprintById(con, s.id)!), ts);
    return null;
  }
  const f = FIELDS.find(x => x === b.field);
  if (!f) return err(400, "field must be name, start, end, state or completed_sp");
  const next = { name: s.name, start: s.start, end: s.end, [f]: k[f] };
  if (next.end < next.start) return err(400, "end can't be before start");
  const clash = overlap(con, team, next.start, next.end, s.id);
  if (clash) return clash;
  if (next[f] === s[f]) return null;
  const dup = f === "name" ? taken(con, team, next.name, s.id) : null;
  if (dup) return dup;
  const names = sprintNames(con, team);
  con.query('UPDATE sprints SET name=?, start=?, "end"=?, updated=?, rev=rev+1 WHERE id=?').run(next.name, next.start, next.end, ts, s.id);
  renameSprints(con, me, team, names);
  logTeamChange(con, me, "sprint", s.id, team, sprintRec(s), sprintRec(sprintById(con, s.id)!), ts);
  return null;
}

/** /api/integrations/<kind>/sprints?team=N: GET the sync's state, POST to sync now; …/sprints/accept takes one value. */
export async function routeSprintSync(src: SprintSrc, method: string, p: string[], q: Map<string, string>, b: Dict, me: Person | null): Promise<Reply> {
  if (!me) return err(404, "Sprints need a sign-in proxy (--trust-user-header)");
  const raw = method === "GET" ? q.get("team") : b.team_id;
  const team = raw === undefined || raw === "" ? me.team_id : Number(raw);
  if (team === null || !Number.isInteger(team)) return err(400, "team must be a team id");
  const who = tx(con => personById(con, me.id))!;
  if (!canSee(who, { team_id: team })) return err(404, "Team not found");
  if (p.length === 3 && method === "GET") return [tx(con => state(con, src, team, who)), 200];
  if (!can(who, "team", { team_id: team })) return err(403, `Only an admin or the team's PM can sync sprints from ${src.label}`);
  if (p.length === 4 && p[3] === "accept" && method === "POST") {
    const bad = tx(con => accept(con, src, team, who, b));
    return bad ?? [tx(con => state(con, src, team, who)), 200];
  }
  if (p.length !== 3 || method !== "POST") return err(404, "Unknown endpoint");
  if (!tx(con => linkRow(con, src, team))) return err(409, src.none);
  let how: string;
  try {
    how = await syncTeam(src, team, who, true);
  } catch (e) {
    if (!(e instanceof IntError)) throw e;
    return [{ ...tx(con => state(con, src, team, who)), error: e.message }, 502];
  }
  const st = tx(con => state(con, src, team, who));
  if (how === "running") return [{ ...st, running: true }, 202];
  if (how === "recent") return [{ ...st, error: recentSay() }, 429];
  return [st, 200];
}
