// Sprints for the Calendar from Jira (#201): an admin picks the Jira board each team's sprints come from; a sync reads
// the board's sprints (name, start, end) and, per active or closed sprint, the story points of its done issues, summed
// per assignee and matched to the team's people by Jira email (their sign-in id) or display name. Read only toward Jira,
// on the integration's own site, token and project allow-list.
//
// Nothing typed by hand is silently replaced: each sprint and capacity row keeps the values Jira last sent (synced,
// synced_sp). A sync changes a value only while it is still what Jira sent before (or empty); otherwise the difference
// is listed as pending and the PM accepts it, or not.
import type { Database } from "bun:sqlite";
import { can, canSee, type Person } from "../access";
import { logTeamChange } from "../changes";
import { CFG } from "../config";
import { tx } from "../db";
import { display, personById } from "../people";
import { capRow, MAX_DAYS, overlap, ownSprint, setCap, sprintById, sprintRec, type SprintRow } from "../sprints";
import { err, type Reply } from "../routes";
import { dayNum, isoDay } from "../../shared/dates";
import { MAX_SP } from "../../shared/plan";
import { dumps, isDict, loads, lower, now, urlencode, BadValue, type Dict } from "../compat";
import { allow, day, INT_PAGES, needAllow } from "./common";
import { IntError, type IntCfg } from "./http";
import { agile } from "./jira";
import { intCfg, intRow } from "./registry";

/** The newest sprints of a board a sync looks at. */
const KEEP = 20;
/** Story points as Capacity keeps them: halves, at most 999. */
const BOARD_RE = /^\d{1,18}$/;
const FIELD_RE = /^[A-Za-z0-9_]{1,60}$/;
/** The story points field when the admin leaves it blank: Jira Cloud's "Story point estimate". */
const SP_FIELD = "customfield_10016";
const FIELDS = ["name", "start", "end"] as const;

interface BoardRow { team_id: number; board_id: string; ts: number | null; result: string | null; error: string | null; error_ts: number | null }
/** A Jira assignee's done SP in one sprint. */
interface Done { email: string; name: string; sp: number }
interface JSprint { id: string; name: string; start: string; end: string; state: string; done: Map<string, Done> | null }
/** What a sync keeps per sprint, to compare with later: the sprint's fields and, for active and closed sprints, each
 * matched person's completed SP. */
interface Kept { sprint_id: number; ext_id: string; name: string; start: string; end: string; sp: Record<string, number> | null }
interface Result { created: number; updated: number; filled: number; unmatched: { sprint: string; who: string; sp: number }[];
  skipped: { sprint: string; why: string }[]; trimmed: { sprint: string; end: string }[]; jira: Kept[] }

const boardRow = (con: Database, team: number) => con.query("SELECT * FROM jira_boards WHERE team_id=?").get(team) as BoardRow | null;

/** Every team and its board, for the Jira card in Settings. */
export function jiraBoards(con: Database): Dict[] {
  return (con.query("SELECT t.id team_id, t.name team, b.board_id FROM teams t LEFT JOIN jira_boards b ON b.team_id=t.id ORDER BY t.name COLLATE NOCASE")
    .all() as Dict[]).map(r => ({ ...r, board_id: r.board_id ?? "" }));
}

/** Set boards from the admin's PUT: {team_id: board id, or "" for none}. A changed board forgets its last sync. */
export function setJiraBoards(con: Database, v: unknown): void {
  if (!isDict(v)) throw new BadValue("boards must map team ids to Jira board ids");
  for (const [k, raw] of Object.entries(v)) {
    const team = Number(k), board = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : null;
    if (!Number.isInteger(team) || !con.query("SELECT 1 FROM teams WHERE id=?").get(team)) throw new BadValue(`No team ${k}`);
    if (board === null || (board && !BOARD_RE.test(board))) throw new BadValue("A Jira board id is a number, like 12");
    if (!board) con.query("DELETE FROM jira_boards WHERE team_id=?").run(team);
    else if (boardRow(con, team)?.board_id !== board) {
      con.query("INSERT OR REPLACE INTO jira_boards(team_id, board_id) VALUES (?, ?)").run(team, board);
    }
  }
}

const halves = (v: number) => Math.min(MAX_SP, Math.round(v * 2) / 2);
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The board's newest sprints from Jira, each active or closed one with its done SP per assignee. The board must be in
 * a project the admin allows, and only issues from allowed projects count. */
async function fetchBoard(cfg: IntCfg, board: string): Promise<JSprint[]> {
  needAllow(cfg, "Jira");
  const keys = new Set(allow(cfg).map(a => a.toUpperCase()));
  const field = text(cfg.sp_field).trim() || SP_FIELD;
  if (!FIELD_RE.test(field)) throw new IntError("The story points field must be a field id, like customfield_10016");
  const b = await agile(cfg, `board/${board}`);
  const loc = isDict(b) && isDict(b.location) ? b.location : null;
  if (!keys.has(text(loc?.projectKey).toUpperCase())) throw new IntError(`Board ${board} is not in a project an admin allows for Jira`);
  const raw: Dict[] = [];
  for (let p = 0; p < INT_PAGES; p++) {
    const page = await agile(cfg, `board/${board}/sprint?` + urlencode([["startAt", raw.length], ["maxResults", 50]]));
    if (!isDict(page) || !Array.isArray(page.values)) throw new IntError("Jira answered the sprint list with something other than a page");
    raw.push(...page.values.filter(isDict));
    if (page.isLast !== false || !page.values.length) break;
  }
  const list: JSprint[] = raw.map(s => ({ id: String(s.id), name: Array.from(text(s.name).trim()).slice(0, 80).join(""), state: text(s.state),
    start: day(s.startDate), end: day(s.endDate), done: null }))
    .filter(s => BOARD_RE.test(s.id) && s.name && s.start && s.end && s.end >= s.start && dayNum(s.end)! - dayNum(s.start)! < MAX_DAYS)
    .sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : 0)).slice(-KEEP);
  for (const s of list) {
    if (s.state !== "active" && s.state !== "closed") continue;
    const done = new Map<string, Done>();
    let seen = 0;
    for (let p = 0; p < INT_PAGES; p++) {
      const page = await agile(cfg, `board/${board}/sprint/${s.id}/issue?` + urlencode([["fields", `assignee,status,${field}`], ["startAt", seen], ["maxResults", 100]]));
      if (!isDict(page) || !Array.isArray(page.issues)) throw new IntError("Jira answered a sprint's issues with something other than a page");
      for (const i of page.issues) {
        if (!isDict(i) || !keys.has(text(i.key).split("-")[0]!.toUpperCase())) continue;
        const f = isDict(i.fields) ? i.fields : {};
        const cat = isDict(f.status) && isDict(f.status.statusCategory) ? f.status.statusCategory.key : null;
        const v = f[field];
        if (cat !== "done" || typeof v !== "number" || !(v > 0)) continue;
        const a = isDict(f.assignee) ? f.assignee : {};
        const email = text(a.emailAddress), name = text(a.displayName), k = lower(email || name);
        const d = done.get(k) ?? { email, name: name || email || "Unassigned", sp: 0 };
        d.sp += v;
        done.set(k, d);
      }
      seen += page.issues.length;
      if (!page.issues.length || seen >= (typeof page.total === "number" ? page.total : 0)) break;
    }
    s.done = done;
  }
  return list;
}

/** Write a sync into the team's sprints and capacity, in one transaction; `by` is who asked (null: the background poll). */
function apply(con: Database, team: number, board: string, list: JSprint[], by: Person | null): Result {
  const ts = now(), out: Result = { created: 0, updated: 0, filled: 0, unmatched: [], skipped: [], trimmed: [], jira: [] };
  // Jira's back-to-back sprints share a day (one ends Wednesday, the next starts that Wednesday); Chains sprints can't
  // overlap, so the earlier one ends the day before.
  list.forEach((j, i) => {
    const nx = list[i + 1];
    if (nx && nx.start === j.end && j.start < j.end) {
      j.end = isoDay(dayNum(j.end)! - 1);
      out.trimmed.push({ sprint: j.name, end: j.end });
    }
  });
  const people = con.query("SELECT * FROM people WHERE team_id=?").all(team) as Person[];
  const match = (d: Done) => people.find(p => (d.email && lower(p.login) === lower(d.email)) || (d.name && lower(display(p)) === lower(d.name)));
  for (const j of list) {
    let s = con.query("SELECT * FROM sprints WHERE team_id=? AND ext_id=?").get(team, j.id) as (SprintRow & { synced: string | null }) | null;
    if (!s) {
      const hit = con.query('SELECT * FROM sprints WHERE team_id=? AND start<=? AND "end">=? ORDER BY start').all(team, j.end, j.start) as SprintRow[];
      if (hit.length > 1 || (hit.length === 1 && hit[0]!.ext_id !== null)) {
        out.skipped.push({ sprint: j.name, why: `It overlaps ${hit[0]!.name}, ${hit[0]!.start} to ${hit[0]!.end}` });
        continue;
      }
      let id: number;
      if (hit.length) { // a sprint typed by hand for the same dates: link it, and let the PM accept any differences
        id = hit[0]!.id;
        // A repeating sprint linked to Jira is Jira's now: a cadence change must not replace it.
        ownSprint(con, hit[0]!, ts);
        con.query("UPDATE sprints SET ext_id=?, board_id=?, updated=?, rev=rev+1 WHERE id=?").run(j.id, board, ts, id);
        logTeamChange(con, by, "sprint", id, team, sprintRec(hit[0]!), sprintRec(sprintById(con, id)!), ts);
      } else {
        id = Number(con.query('INSERT INTO sprints(team_id, name, start, "end", ext_id, board_id, created, updated, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(team, j.name, j.start, j.end, j.id, board, ts, ts, dumps({ name: j.name, start: j.start, end: j.end }, { compact: true })).lastInsertRowid);
        out.created++;
        logTeamChange(con, by, "sprint", id, team, null, sprintRec(sprintById(con, id)!), ts);
      }
      s = con.query("SELECT * FROM sprints WHERE id=?").get(id) as SprintRow & { synced: string | null };
    }
    // Each field follows Jira while it still holds what Jira sent last time; a hand-typed one waits for the PM.
    const was: Dict = s.synced ? (loads(s.synced) as Dict) : {};
    const next = { name: s.name, start: s.start, end: s.end };
    for (const f of FIELDS) if (s[f] !== j[f] && was[f] === s[f]) next[f] = j[f];
    if ((next.start !== s.start || next.end !== s.end) && overlap(con, team, next.start, next.end, s.id)) [next.start, next.end] = [s.start, s.end];
    if (FIELDS.some(f => next[f] !== s[f]) || s.board_id !== board) {
      con.query('UPDATE sprints SET name=?, start=?, "end"=?, board_id=?, updated=?, rev=rev+1 WHERE id=?').run(next.name, next.start, next.end, board, ts, s.id);
      if (FIELDS.some(f => next[f] !== s[f])) out.updated++;
      logTeamChange(con, by, "sprint", s.id, team, sprintRec(s), sprintRec(sprintById(con, s.id)!), ts);
    }
    con.query("UPDATE sprints SET synced=? WHERE id=?").run(dumps({ name: j.name, start: j.start, end: j.end }, { compact: true }), s.id);
    const row = sprintById(con, s.id)!, kept: Kept = { sprint_id: s.id, ext_id: j.id, name: j.name, start: j.start, end: j.end, sp: null };
    out.jira.push(kept);
    if (!j.done) continue;
    // Completed SP: every member's done SP (0 with none); Jira people who match nobody are listed for the PM.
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
  return out;
}

const RUNNING = new Set<number>();    // teams whose sync is under way: one at a time each
const MANUAL = new Map<number, number>(); // team -> time of the last Sync now

/** Sync one team's sprints from its board now and keep the result or the error. Throws IntError when it fails. */
async function syncTeam(team: number, by: Person | null, manual = false): Promise<"done" | "running" | "recent"> {
  if (RUNNING.has(team)) return "running";
  if (manual && now() - (MANUAL.get(team) ?? 0) < CFG.sync_gap) return "recent";
  RUNNING.add(team);
  if (manual) MANUAL.set(team, now());
  let error: string | null = null;
  try {
    const [r, b] = tx(con => [intRow(con, "jira"), boardRow(con, team)] as const);
    if (!b) return "done";
    let list: JSprint[] | null = null;
    if (!r || !r.enabled) error = "Jira is turned off in Settings > Modules & Integrations";
    else {
      const cfg = intCfg(r);
      cfg._deadline = now() + CFG.pull_timeout;
      try {
        list = await fetchBoard(cfg, b.board_id);
      } catch (e) {
        if (e instanceof IntError) error = e.message;
        else {
          process.stderr.write(`integration jira sprints: unexpected reply (${(e as Error)?.constructor?.name ?? "Error"})\n`);
          error = "Jira sent a reply the server could not read";
        }
      }
    }
    tx(con => {
      // The admin may have changed or removed the board while Jira answered: then this sync is moot.
      if (boardRow(con, team)?.board_id !== b.board_id) return;
      const at = now();
      if (list) {
        const res = apply(con, team, b.board_id, list, by && personById(con, by.id));
        con.query("UPDATE jira_boards SET ts=?, result=?, error=NULL, error_ts=NULL WHERE team_id=?").run(at, dumps(res, { compact: true }), team);
      } else con.query("UPDATE jira_boards SET error=?, error_ts=? WHERE team_id=?").run(error, at, team);
    });
  } finally {
    RUNNING.delete(team);
  }
  if (error) throw new IntError(error);
  return "done";
}

/** Background sync for every team with a board (the poll calls it on Jira's interval). */
export async function syncAllTeams(): Promise<void> {
  for (const { team_id } of tx(con => con.query("SELECT team_id FROM jira_boards").all() as { team_id: number }[])) {
    try {
      await syncTeam(team_id, null);
    } catch (e) {
      process.stderr.write(`integration jira sprints: ${e instanceof IntError ? e.message : (e as Error)?.constructor?.name}\n`);
    }
  }
}

/** What the Capacity tab shows: the team's board, when it last synced, what didn't match, and, for the PM, the Jira
 * values that differ from what's in Chains now (pending), each with what to accept. */
function state(con: Database, team: number, me: Person): Dict {
  const b = boardRow(con, team), r = intRow(con, "jira"), edit = can(me, "team", { team_id: team });
  const res = b?.result ? (loads(b.result) as Result) : null;
  const pending: Dict[] = [];
  for (const k of edit && res ? res.jira : []) {
    const s = sprintById(con, k.sprint_id);
    if (!s || s.team_id !== team || s.ext_id !== k.ext_id) continue;
    for (const f of FIELDS) if (s[f] !== k[f]) pending.push({ sprint_id: s.id, sprint: s.name, field: f, have: s[f], jira: k[f] });
    for (const [pid, v] of Object.entries(k.sp ?? {})) {
      const p = personById(con, Number(pid)), have = capRow(con, s.id, Number(pid))?.completed_sp ?? null;
      if (p && have !== v) pending.push({ sprint_id: s.id, sprint: s.name, field: "completed_sp", person_id: p.id, name: display(p), have, jira: v });
    }
  }
  return { team_id: team, enabled: !!r?.enabled, board_id: b?.board_id ?? null, can_sync: edit, ts: b?.ts ?? null,
    error: b?.error ?? null, error_ts: b?.error_ts ?? null, created: res?.created ?? 0, updated: res?.updated ?? 0, filled: res?.filled ?? 0,
    unmatched: edit ? res?.unmatched ?? [] : [], skipped: edit ? res?.skipped ?? [] : [], trimmed: edit ? res?.trimmed ?? [] : [], pending };
}

/** Accept one pending Jira value: a sprint's name, start or end, or a person's completed SP. */
function accept(con: Database, team: number, me: Person, b: Dict): Reply | null {
  const res = loads(boardRow(con, team)?.result ?? "null") as Result | null;
  const k = res?.jira.find(x => x.sprint_id === b.sprint_id);
  const s = k ? sprintById(con, k.sprint_id) : null;
  if (!k || !s || s.team_id !== team || s.ext_id !== k.ext_id) return err(404, "That sprint isn't in the last Jira sync");
  const ts = now();
  if (b.field === "completed_sp") {
    const p = typeof b.person_id === "number" ? personById(con, b.person_id) : null;
    const v = p ? k.sp?.[p.id] : undefined;
    if (!p || v === undefined) return err(404, "That person has no completed SP from Jira in this sprint");
    setCap(con, me, s, p, { completed_sp: v, synced_sp: v }, ts);
    return null;
  }
  const f = FIELDS.find(x => x === b.field);
  if (!f) return err(400, "field must be name, start, end or completed_sp");
  const next = { name: s.name, start: s.start, end: s.end, [f]: k[f] };
  if (next.end < next.start) return err(400, "end can't be before start");
  const clash = overlap(con, team, next.start, next.end, s.id);
  if (clash) return clash;
  if (next[f] === s[f]) return null;
  con.query('UPDATE sprints SET name=?, start=?, "end"=?, updated=?, rev=rev+1 WHERE id=?').run(next.name, next.start, next.end, ts, s.id);
  logTeamChange(con, me, "sprint", s.id, team, sprintRec(s), sprintRec(sprintById(con, s.id)!), ts);
  return null;
}

/** /api/integrations/jira/sprints?team=N: GET the sync's state, POST to sync now; …/sprints/accept takes one value. */
export async function routeJiraSprints(method: string, p: string[], q: Map<string, string>, b: Dict, me: Person | null): Promise<Reply> {
  if (!me) return err(404, "Sprints need a sign-in proxy (--trust-user-header)");
  const raw = method === "GET" ? q.get("team") : b.team_id;
  const team = raw === undefined || raw === "" ? me.team_id : Number(raw);
  if (team === null || !Number.isInteger(team)) return err(400, "team must be a team id");
  const who = tx(con => personById(con, me.id))!;
  if (!canSee(who, { team_id: team })) return err(404, "Team not found");
  if (p.length === 3 && method === "GET") return [tx(con => state(con, team, who)), 200];
  if (!can(who, "team", { team_id: team })) return err(403, "Only an admin or the team's PM can sync sprints from Jira");
  if (p.length === 4 && p[3] === "accept" && method === "POST") {
    const bad = tx(con => accept(con, team, who, b));
    return bad ?? [tx(con => state(con, team, who)), 200];
  }
  if (p.length !== 3 || method !== "POST") return err(404, "Unknown endpoint");
  if (!tx(con => boardRow(con, team))) return err(409, "No Jira board is set for this team. An admin sets one in Settings > Modules & Integrations > Jira.");
  let how: string;
  try {
    how = await syncTeam(team, who, true);
  } catch (e) {
    if (!(e instanceof IntError)) throw e;
    return [{ ...tx(con => state(con, team, who)), error: e.message }, 502];
  }
  const st = tx(con => state(con, team, who));
  if (how === "running") return [{ ...st, running: true }, 202];
  if (how === "recent") return [{ ...st, error: "Synced moments ago. Try again in half a minute." }, 429];
  return [st, 200];
}
