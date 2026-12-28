// Shared team data (#135): one change log and one change counter for every record people share in a team (people and
// teams now; OOO, holidays, sprints and capacity later). Each change is one row in team_changes, written by the
// endpoint in the same transaction as the change itself, so the two can never disagree. seq is the counter the page
// polls: "anything new since N?".
import type { Database } from "bun:sqlite";
import { byline, can, canSee, type Person, type Grant } from "./access";
import { dumps, loads, toInt, type Dict } from "./compat";
import { offKinds } from "./modules";
import { grantsOf } from "./privs";
import type { Reply } from "./routes";
import { tally, type DaySpec } from "../shared/timeoff";

// No foreign keys: the history of a deleted team or person stays readable.
export const CHANGES_SCHEMA = `
CREATE TABLE IF NOT EXISTS team_changes(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, team_id INTEGER, at REAL NOT NULL, person_id INTEGER, kind TEXT NOT NULL,
  record_id TEXT NOT NULL, before TEXT, after TEXT);
CREATE INDEX IF NOT EXISTS ix_team_changes_team ON team_changes(team_id, seq);
CREATE INDEX IF NOT EXISTS ix_team_changes_record ON team_changes(kind, record_id, seq);
`;

const ROLE_AS: Record<string, string> = { admin: "an admin", pm: "a PM", member: "a member" };
/** A module's access level (#429) as the change log says it. */
const ACCESS_SAY: Record<string, string> = { all: "everyone", view: "everyone views, PMs and admins change", pm: "PMs and admins only" };
const BANKING_LABEL: Record<string, string> = { off: "off", any: "any time", after: "full days, after the date passes" };

/** A kind of shared record. Directory kinds (the people and teams lists) are seen by everyone signed in; the rest only
 * by the record's team (canSee). describe() words one change for History. */
interface Kind { directory: boolean; describe: (who: string, before: Dict | null, after: Dict | null, team: (id: unknown) => string, self: boolean) => string }

// ": 2 PTO days, 1 Holiday, 2.5 h OOO", or '' for a record without days.
function types(x: Dict): string {
  if (!Array.isArray(x.days)) return "";
  const t = tally(x.days as DaySpec[]), parts: string[] = [];
  if (t.pto) parts.push(`${t.pto} PTO ${t.pto === 1 ? "day" : "days"}`);
  if (t.holiday) parts.push(`${t.holiday} Holiday`);
  if (t.oooHours) parts.push(`${t.oooHours} h OOO`);
  return parts.length ? ": " + parts.join(", ") : "";
}
const KINDS: Record<string, Kind> = {
  person: { directory: true, describe: (who, b, a, team, self) => {
    if (!b) return self ? `${String(a!.name)} signed in for the first time` : `${who} added ${String(a!.name)}`;
    if (!a) return `${who} removed ${String(b.name)}`;
    // Each part names the person; only the first says who, the rest "them": "moved Sam from A to B and made them a PM".
    const out: ((n: string) => string)[] = [];
    if (a.name !== b.name) out.push(() => `renamed ${String(b.name)} to ${String(a.name)}`);
    if (a.team_id !== b.team_id) {
      out.push(n => (b.team_id == null ? `added ${n} to ${team(a.team_id)}` : a.team_id == null ? `removed ${n} from ${team(b.team_id)}`
        : `moved ${n} from ${team(b.team_id)} to ${team(a.team_id)}`));
    }
    if (a.role !== b.role) out.push(n => `made ${n} ${ROLE_AS[String(a.role)] ?? String(a.role)}`);
    // Records from before #204 have no capacity_pct: 100.
    if ((a.capacity_pct ?? 100) !== (b.capacity_pct ?? 100)) out.push(n => `set ${n === "them" ? "their" : n + "'s"} capacity to ${Number(a.capacity_pct ?? 100)}%`);
    // Records from before #556 have no cap_counted: counted.
    if ((a.cap_counted ?? true) !== (b.cap_counted ?? true)) out.push(n => (a.cap_counted === false ? `left ${n} out of the team's capacity totals` : `counted ${n} toward the team's capacity again`));
    // Privileges (#748): "let Mo manage Atlas's sprints". Records of other changes have no privs.
    const privs = (x: Dict) => (Array.isArray(x.privs) ? x.privs as Grant[] : []), has = (l: Grant[], g: Grant) => l.some(y => y.team_id === g.team_id && y.priv === g.priv);
    for (const g of privs(a)) if (!has(privs(b), g)) out.push(n => `let ${n} manage ${team(g.team_id)}'s sprints`);
    for (const g of privs(b)) if (!has(privs(a), g)) out.push(n => `stopped ${n} managing ${team(g.team_id)}'s sprints`);
    const parts = out.map((f, i) => f(i === 0 ? String(a.name) : "them"));
    return `${who} ${parts.join(" and ") || `changed ${String(a.name)}`}`;
  } },
  team: { directory: true, describe: (who, b, a) => {
    if (!b) return `${who} added team ${String(a!.name)}`;
    if (!a) return `${who} deleted team ${String(b.name)}`;
    // Groups (#212): older rows have no group fields, so only a real change of them is worded.
    const parts: string[] = [];
    if (a.name !== b.name) parts.push(`renamed team ${String(b.name)} to ${String(a.name)}`);
    if ((a.group ?? null) !== (b.group ?? null) || (a.pm_group ?? null) !== (b.pm_group ?? null)) {
      const g = (v: unknown) => (typeof v === "string" ? v : "");
      parts.push(`mapped ${String(a.name)} to ${g(a.group) ? `group ${g(a.group)}` : "no group"}${g(a.pm_group) ? ` (PMs: ${g(a.pm_group)})` : ""}`);
    }
    if ((a.source ?? "chains") !== (b.source ?? "chains")) parts.push(a.source === "group" ? `made ${String(a.name)} follow its group` : `made ${String(a.name)} managed in Chains`);
    return `${who} ${parts.join(" and ") || `changed team ${String(a.name)}`}`;
  } },
  // Who People & teams lists (#212): "Ada hid people who haven't signed in for 90 days".
  people_list: { directory: true, describe: (who, b, a) => {
    const parts: string[] = [];
    if (a?.inactive_days !== b?.inactive_days) parts.push(a?.inactive_days ? `hid people who haven't signed in for ${Number(a.inactive_days)} days` : "showed inactive people again");
    if (a?.mapped_only !== b?.mapped_only) parts.push(a?.mapped_only ? "listed only people in a mapped group" : "listed everyone who signs in");
    return `${who} ${parts.join(" and ") || "changed who People & teams lists"}`;
  } },
  // "Pat marked Mo out Dec 1 to Dec 5, 2026 (Vacation)"; your own OOO reads "their".
  ooo: { directory: false, describe: (who, b, a, _team, self) => {
    const r = (a ?? b)!, whose = (x: Dict) => (self ? "their" : `${String(x.name)}'s`);
    // Records from before types per day (#207) have a kind instead of days.
    const fl = (x: Dict) => (x.kind === "floating" ? "floating holiday" : x.days ? "time off" : "OOO");
    if (!b) return `${who} marked ${self ? "themselves" : String(r.name)} out ${span(r)}` + (r.kind === "floating" ? " on a floating holiday" : types(r));
    if (!a) return `${who} removed ${whose(b)} ${fl(b)} ${span(b)}`;
    if (span(a) === span(b) && a.kind !== b.kind) return `${who} marked ${whose(a)} OOO ${span(a)} as ${a.kind === "floating" ? "a floating holiday" : "out of office"}`;
    if (span(a) === span(b) && types(a) !== types(b)) return `${who} changed ${whose(a)} time off ${span(a)} to${types(a).slice(1)}`;
    return `${who} changed ${whose(a)} ${fl(a)} from ${span(b)} to ${span(a)}`;
  } },
  // "Pat marked Sam as working Thanksgiving Day (Nov 26, 2026)"; "Sam took Thanksgiving Day off after all (…)" (#208)
  holiday_worked: { directory: false, describe: (who, b, a, _team, self) => {
    const r = (a ?? b)!, when = span({ start: r.day, end: r.day }), whom = self ? "themselves" : String(r.name);
    return a ? `${who} marked ${whom} as working ${String(r.holiday)} (${when})` : `${who} booked ${String(r.holiday)} (${when}) for ${whom} again`;
  } },
  // PTO (#210): "Pat adjusted Mo's PTO by -4 h (payroll fix)"; "Pat set Mo's PTO balance to 40 h as of Mar 15, 2026";
  // "Pat changed Mo's PTO: 8 h per pay day from Dec 5, 2026"
  pto: { directory: false, describe: (who, _b, a, _team, self) => {
    const r = a!, whose = self ? "their" : `${String(r.name)}'s`, h = (v: unknown) => `${Math.round(Number(v) * 100) / 100} h`;
    const on = (d: unknown) => span({ start: d, end: d });
    if (r.kind === "adjust") return `${who} adjusted ${whose} PTO by ${Number(r.hours) > 0 ? "+" : ""}${h(r.hours)}${typeof r.note === "string" && r.note ? ` (${r.note})` : ""}`;
    if (r.kind === "set") return `${who} set ${whose} PTO balance to ${h(r.hours)} as of ${on(r.day)}`;
    if (r.kind === "redo") return `${who} redid ${whose} ${String(r.year)} year end: ${h(r.payout)} paid out, ${h(r.carries)} carried over`;
    const parts = [
      r.rate === undefined ? "" : r.rate === null ? `the team's rate from ${on(r.from)}` : `${h(r.rate)} per pay day from ${on(r.from)}`,
      r.joined === undefined ? "" : r.joined === null ? "no start date" : `start date ${on(r.joined)}`,
      r.start_balance === undefined ? "" : `starting balance ${h(r.start_balance)} on ${on(r.day)}`,
    ].filter(Boolean);
    return `${who} changed ${whose} PTO: ${parts.join(", ")}`;
  } },
  // "Pat changed the team's PTO settings: 7 h per pay day from Dec 5, 2026, carryover limit 80 h, starting balances on Jan 1, 2026"
  pto_settings: { directory: false, describe: (who, b, a) => {
    const parts = [
      b?.rate !== a?.rate ? `${String(a?.rate)} h per pay day from ${span({ start: a?.from, end: a?.from })}` : "",
      b?.carry !== a?.carry ? `carryover limit ${String(a?.carry)} h` : "",
      b?.start !== a?.start ? `starting balances on ${span({ start: a?.start, end: a?.start })}` : "",
    ].filter(Boolean);
    return `${who} changed the team's PTO settings${parts.length ? ": " + parts.join(", ") : ""}`;
  } },
  // "Ada set Holiday banking to full days, after the date passes" (#222);
  // "Ada set everyone's floating holidays to 2 a year"; "Pat gave Mo 3 floating holidays a year"
  floating: { directory: true, describe: (who, _b, a) => {
    const n = (x: Dict | null) => Number(x?.allowance ?? 0);
    if (typeof a?.banking === "string") return `${who} set Holiday banking to ${BANKING_LABEL[a.banking] ?? a.banking}`;
    const name = typeof a?.name === "string" ? a.name : "";
    if (!name) return `${who} set everyone's floating holidays to ${n(a)} a year`;
    if (a?.allowance === null) return `${who} put ${name} back on everyone's floating holidays`;
    return `${who} gave ${name} ${n(a)} floating ${n(a) === 1 ? "holiday" : "holidays"} a year`;
  } },
  // "Pat added Sprint 14 (Jan 5 to Jan 16, 2027)"
  sprint: { directory: false, describe: (who, b, a) => {
    if (!b) return `${who} added ${String(a!.name)} (${span({ start: a!.start, end: a!.end })})`;
    if (!a) return `${who} deleted ${String(b.name)} (${span({ start: b.start, end: b.end })})`;
    const parts: string[] = [];
    if (a.name !== b.name) parts.push(`renamed ${String(b.name)} to ${String(a.name)}`);
    // Started, closed and reopened by hand or by a tracker (#745); older rows have none of these.
    const on = (x: Dict, k: string) => (x[k] ?? null) !== null;
    if (on(a, "closed") && !on(b, "closed")) parts.push(`closed ${String(a.name)}${a.end === b.end ? "" : ` early, on ${span({ start: a.end, end: a.end })}`}`);
    else if (!on(a, "closed") && on(b, "closed")) parts.push(`reopened ${String(a.name)}${a.end === b.end ? "" : `, to end ${span({ start: a.end, end: a.end })}`}`);
    else if (on(a, "started") && !on(b, "started")) parts.push(`started ${String(a.name)}`);
    if (on(a, "closed") === on(b, "closed") && (a.start !== b.start || a.end !== b.end)) parts.push(`moved ${String(a.name)} to ${span({ start: a.start, end: a.end })}`);
    // Goals (#381): older rows have none.
    if ((a.goal ?? null) !== (b.goal ?? null)) parts.push(a.goal ? `set ${String(a.name)}'s goal to "${typeof a.goal === "string" ? a.goal : ""}"` : `cleared ${String(a.name)}'s goal`);
    return `${who} ${parts.join(" and ") || `changed ${String(a.name)}`}`;
  } },
  // "Pat set the team's sprints to start and close by hand" (#745)
  sprint_mode: { directory: false, describe: (who, _b, a) => `${who} set the team's sprints to start and close ${a?.by_hand ? "by hand" : "by their dates"}` },
  // "Pat set 2-week sprints from Jan 5, 2027, named Sprint {n}, 3 ahead"; "Pat stopped repeating sprints"
  cadence: { directory: false, describe: (who, _b, a) => {
    if (!a) return `${who} stopped repeating sprints`;
    return `${who} set ${String(a.weeks)}-week sprints from ${span({ start: a.first, end: a.first })}, named ${String(a.pattern)}, ${String(a.ahead)} ahead`;
  } },
  // "Pat added PI 2027.1"; "Pat renamed PI 1 to PI 2027.1"; "Pat changed PI 2027.1's sprints"
  pi: { directory: false, describe: (who, b, a) => {
    if (!b) return `${who} added ${String(a!.name)}`;
    if (!a) return `${who} deleted ${String(b.name)}`;
    const parts: string[] = [];
    if (a.name !== b.name) parts.push(`renamed ${String(b.name)} to ${String(a.name)}`);
    if (JSON.stringify(a.sprint_ids) !== JSON.stringify(b.sprint_ids) || a.ip_sprint_id !== b.ip_sprint_id) parts.push(`changed ${String(a.name)}'s sprints`);
    return `${who} ${parts.join(" and ") || `changed ${String(a.name)}`}`;
  } },
  // "Pat set the team's objectives level to Quarter"
  objective_level: { directory: false, describe: (who, _b, a) => `${who} set the team's objectives level to ${LEVEL_NAME[String(a?.level)] ?? String(a?.level)}` },
  // "Pat added the objective Ship search to PI 1"; "Pat set the actual BV of Ship search (PI 1) to 7"
  objective: { directory: false, describe: (who, b, a) => {
    if (!b) return `${who} added the objective ${String(a!.title)} to ${String(a!.pi)}`;
    if (!a) return `${who} deleted the objective ${String(b.title)} from ${String(b.pi)}`;
    const parts: string[] = [];
    if (a.title !== b.title) parts.push(`renamed the objective ${String(b.title)} to ${String(a.title)}`);
    if (a.actual_bv !== b.actual_bv) parts.push(a.actual_bv === null ? `cleared the actual BV of ${String(a.title)}` : `set the actual BV of ${String(a.title)} to ${Number(a.actual_bv)}`);
    return `${who} ${parts.join(" and ") || `changed the objective ${String(a.title)}`} (${String(a.pi)})`;
  } },
  // "Pat closed the confidence vote on PI 1"
  objective_vote: { directory: false, describe: (who, _b, a) => `${who} ${a!.open ? "reopened" : "closed"} the confidence vote on ${String(a!.pi)}` },
  // "Pat set Mo's planned SP in Sprint 14 from 8 to 10"; "Pat left Mo out of Sprint 14's capacity totals" (#556)
  capacity: { directory: false, describe: (who, b, a) => {
    const r = (a ?? b)!, sp = (v: unknown) => (typeof v === "number" ? String(v) : "none");
    const parts: string[] = [];
    for (const [k, l] of [["planned_sp", "planned"], ["completed_sp", "completed"]] as const) {
      if ((b?.[k] ?? null) !== (a?.[k] ?? null)) parts.push(`${l} SP in ${String(r.sprint)} ${b?.[k] == null ? "to" : `from ${sp(b[k])} to`} ${sp(a?.[k])}`);
    }
    const said = parts.length ? [`set ${String(r.name)}'s ${parts.join(" and ")}`] : [];
    // Records from before #556 have no counted: the person's default.
    const c = a?.counted ?? null, totals = `${String(r.sprint)}'s capacity totals`;
    if ((b?.counted ?? null) !== c) said.push(c === false ? `left ${String(r.name)} out of ${totals}` : c === true ? `counted ${String(r.name)} in ${totals}` : `set ${String(r.name)} back to their default in ${totals}`);
    return `${who} ${said.join(" and ") || `set ${String(r.name)}'s SP in ${String(r.sprint)}`}`;
  } },
  // "Pat kept Mo's 10 SP in Sprint 9 with 3 days OOO"
  capacity_ack: { directory: false, describe: (who, b, a) => {
    const r = (a ?? b)!, sp = typeof r.planned_sp === "number" ? r.planned_sp : 0;
    if (!a) return `${who} took back keeping ${String(r.name)}'s ${sp} SP in ${String(r.sprint)}`;
    return `${who} kept ${String(r.name)}'s ${sp} SP in ${String(r.sprint)} with ${String(a.ack_ooo_days)} days OOO`;
  } },
  // A restore from an export file (#136): everyone's team data may have changed. "Ada restored 12 people, 2 teams, …"
  restore: { directory: true, describe: (who, _b, a) => {
    if (a?.changed === false) return `${who} restored an export file with nothing new` + (typeof a.skipped === "number" && a.skipped ? ` (${a.skipped} skipped)` : "");
    return `${who} restored ${typeof a?.summary === "string" ? a.summary : "team data"} from an export file`;
  } },
  // A module turned on or off (#181): "Ada turned off the Calendar".
  // A module's option switched (#200, #202): 'Ada turned on "Allow half-day PTO" in the Calendar'.
  module_option: { directory: true, describe: (who, _b, a) => `${who} ${a?.on ? "turned on" : "turned off"} "${String(a?.name)}" in the ${String(a?.module)}` },
  // Who may use a module set (#429): "Ada set the Status report to PMs and admins only".
  module_access: { directory: true, describe: (who, _b, a) => `${who} set the ${String(a?.name)} to ${ACCESS_SAY[String(a?.access)] ?? String(a?.access)}` },
  module: { directory: true, describe: (who, _b, a) => `${who} ${a?.on ? "turned on" : "turned off"} the ${String(a?.name)}` },
  // Holidays apply to everyone, so everyone signed in sees their changes. "Ada turned off Columbus Day (Oct 12, 2026)"
  holiday: { directory: true, describe: (who, b, a) => {
    const r = (a ?? b)!, day = DAY.format(new Date(String(r.date) + "T00:00:00Z")), name = String(r.name);
    if (r.kind === "off") return a ? `${who} turned off ${name} (${day})` : `${who} turned ${name} back on (${day})`;
    return a ? `${who} added a day off: ${name} (${day})` : `${who} removed the day off ${name} (${day})`;
  } },
};

const LEVEL_NAME: Record<string, string> = { pi: "PI", sprint: "Sprint", quarter: "Quarter", year: "Year" };
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
/** An OOO record's days and note as History words them: "Dec 1 to Dec 5, 2026 (Vacation)". */
function span(r: Dict): string {
  const s = String(r.start), e = String(r.end), d = (x: string) => new Date(x + "T00:00:00Z");
  const days = s === e ? DAY.format(d(s)) : DAY.formatRange(d(s), d(e)).replace(/\s*[–-]\s*/, " to ");
  return days + (typeof r.note === "string" && r.note ? ` (${r.note})` : "");
}

/** via_token (#708): the name of the access token the change came in with, copied so it outlives the token. */
interface ChangeRow { seq: number; team_id: number | null; at: number; person_id: number | null; kind: string; record_id: string; before: string | null; after: string | null; via_token: string | null }

/** Write one change. team_id is the record's team after the change (before it, for a deletion or a move out of a
 * team); history for a team also finds changes whose before was in it. by is who made it, null for the server. */
export function logTeamChange(con: Database, by: Person | null, kind: string, recordId: number | string, teamId: number | null,
  before: Dict | null, after: Dict | null, at: number): void {
  con.query("INSERT INTO team_changes(team_id, at, person_id, kind, record_id, before, after, via_token) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
    teamId, at, by?.id ?? null, kind, String(recordId), before && dumps(before, { compact: true }), after && dumps(after, { compact: true }), by?.via_token ?? null);
}

/** Who last changed a record, for a 409's "someone changed this". */
export function lastChangedBy(con: Database, kind: string, recordId: number | string, name: (id: number) => string): string | null {
  const r = con.query("SELECT person_id, via_token FROM team_changes WHERE kind=? AND record_id=? ORDER BY seq DESC LIMIT 1").get(kind, String(recordId)) as Pick<ChangeRow, "person_id" | "via_token"> | null;
  return r?.person_id == null ? null : byline(name(r.person_id), r.via_token);
}

/** The counter: moved on by every logged change to the people, the teams and what they share. */
export const latest = (con: Database) => (con.query("SELECT COALESCE(MAX(seq), 0) n FROM team_changes").get() as { n: number }).n;

/** What of the calendar someone who manages another team's sprints (#748) hears of there. */
const SPRINT_KINDS = new Set(["sprint", "sprint_mode", "cadence"]);
function visible(me: Person, r: ChangeRow, grants: readonly Grant[]): boolean {
  if (KINDS[r.kind]?.directory) return true;
  if (SPRINT_KINDS.has(r.kind) && grants.some(g => g.priv === "sprints" && g.team_id === r.team_id)) return true;
  const before = r.before === null ? null : loads(r.before) as Dict, after = r.after === null ? null : loads(r.after) as Dict;
  // A record that belongs to someone (their OOO) is theirs to see changed, whoever changed it.
  if ((after ?? before)?.person_id === me.id) return true;
  return canSee(me, { team_id: r.team_id, person_id: r.person_id }) || (before !== null && canSee(me, { team_id: before.team_id as number | null }));
}

/** /api/team/changes and /api/team/history. null for any other path. names: person id to display name. */
export function routeChanges(method: string, p: string[], q: Map<string, string>, con: Database, me: Person, names: (id: number) => string): Reply | null {
  if (p[0] !== "team" || p.length !== 2 || method !== "GET") return null;
  if (p[1] === "changes") {
    // Without since: just the counter, for a page that has only loaded. With it: what this person may see since then.
    const seq = latest(con);
    if (!q.has("since")) return [{ seq, changes: [] }, 200];
    const rows = con.query("SELECT * FROM team_changes WHERE seq>? ORDER BY seq LIMIT 1000").all(toInt(q.get("since"))) as ChangeRow[];
    // A module that is off leaves the feed, so nobody's page reloads its data (#181).
    const off = offKinds(con), grants = grantsOf(con, me.id);
    const changes = rows.filter(r => !off.has(r.kind) && visible(me, r, grants)).map(r => ({ seq: r.seq, at: r.at, kind: r.kind, record_id: r.record_id, team_id: r.team_id }));
    return [{ seq, changes }, 200];
  }
  if (p[1] === "history") {
    // A team's PM sees its changes, an admin any team's or all; members and people with no team see none.
    const t = q.get("team");
    const team = t === undefined || t === "" ? null : toInt(t);
    if (team === null ? me.role !== "admin" : !can(me, "team", { team_id: team })) {
      return [{ error: "Only an admin or the team's PM can see its changes" }, 403];
    }
    const lim = Math.max(1, Math.min(toInt(q.get("limit") ?? 100), 500));
    let sql = "SELECT * FROM team_changes WHERE 1=1";
    const args: (number | string)[] = [];
    if (team !== null) {
      sql += " AND (team_id=? OR json_extract(before, '$.team_id')=?)";
      args.push(team, team);
    }
    if (q.get("before")) {
      sql += " AND seq<?";
      args.push(toInt(q.get("before")));
    }
    const rows = con.query(sql + " ORDER BY seq DESC LIMIT ?").all(...args, lim) as ChangeRow[];
    const teamName = (id: unknown) => (typeof id === "number" ? (con.query("SELECT name FROM teams WHERE id=?").get(id) as { name: string } | null)?.name ?? "a deleted team" : "no team");
    return [rows.map(r => {
      const before = r.before === null ? null : loads(r.before) as Dict, after = r.after === null ? null : loads(r.after) as Dict;
      const who = r.person_id === null ? "The server" : byline(names(r.person_id), r.via_token);
      return { seq: r.seq, at: r.at, by: r.person_id === null ? null : who, via_token: r.via_token === null ? null : { name: r.via_token },
        kind: r.kind, record_id: r.record_id, team_id: r.team_id, before, after,
        // self: the change was to the changer's own record (a person's own row, or their own OOO).
        summary: KINDS[r.kind]?.describe(who, before, after, teamName, r.person_id !== null && (r.kind === "person" ? String(r.person_id) === r.record_id : (after ?? before)?.person_id === r.person_id)) ?? `${who} changed a ${r.kind}` };
    }), 200];
  }
  return null;
}
