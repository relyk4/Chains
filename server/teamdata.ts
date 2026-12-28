// Team data in export and restore (#136): people, teams, OOO, holiday changes, sprints and capacity travel in the
// export file under `team_data`, next to the plans, so the Calendar can move to another server with them. Records name
// each other by what stays the same across servers (a team's name, a person's sign-in id, a sprint's team and dates),
// never by row ids. Restoring matches on those and updates instead of adding a second copy. Admins only: anyone else's
// export is as before, and older readers ignore the key.
import { applyCal } from "./calimport";
import type { Database } from "bun:sqlite";
import { dayNum, today } from "../shared/dates";
import { DEFAULT_CARRY } from "../shared/pto";
import { badDays, cleanDays, workingDays, type DaySpec } from "../shared/timeoff";
import { PRIVS, ROLES, type Person } from "./access";
import { banking, BANKINGS, defaultAllowance, setBanking, setDefaultAllowance } from "./bank";
import { logTeamChange } from "./changes";
import { head, now, strip, type Dict } from "./compat";
import { CFG } from "./config";
import { setting } from "./groups";
import { optionValue, setOption } from "./modules";
import { LEVELS, type Level } from "../shared/objectives";
import { restoreObjectives, restoreVotes } from "./objrestore";
import { brokenBy, piById, piRec, setMembers, type PiRow } from "./pis";
import { dropGrants, grantsOf, sameGrants, setGrants } from "./privs";
import { dateOrNull as day, err, type Reply } from "./routes";
import { keepEndedCounted, setAck, sprintById } from "./sprints";
import { byHand, fromDates, takeOver } from "./sprintstate";
import { exportRetros, restoreRetros } from "./retroBackup";
import { exportStandups, restoreStandups } from "./standup";
import { audit } from "./audit";
import { exportPulse, restorePulse } from "./pulse";
import { exportIdeas, restoreIdeas } from "./ideas";
import { hoursOk, rateOk } from "./timeoff";

/** The format of `team_data`; a later change adds fields, so a reader takes what it knows. */
const FORMAT = 1;


/** Everything shared, or null when there is none (a server without a sign-in, or before anyone signed in). */
export function exportTeamData(con: Database): Dict | null {
  const all = <T>(sql: string) => con.query(sql).all() as T[];
  const ballots = con.query("SELECT x.login, b.value, b.reason FROM pi_ballots b JOIN people x ON x.id=b.person_id WHERE b.pi_id=? ORDER BY x.id");
  const periodBallots = con.query("SELECT x.login, b.value, b.reason FROM period_ballots b JOIN people x ON x.id=b.person_id WHERE b.team_id=? AND b.period=? ORDER BY x.id");
  // cap_counted (#556): an older reader ignores it, an older file has none.
  const people = all<Dict>("SELECT p.login, p.name, t.name team, p.role, p.ext_id, p.floating_allowance, p.cap_counted FROM people p LEFT JOIN teams t ON t.id=p.team_id ORDER BY p.id")
    .map(p => ({ ...p, cap_counted: p.cap_counted === 1 }));
  // group, pm_group and source (#212): an older reader ignores them, an older file has none.
  // sprint_mode (#745) only for a team that starts and closes its sprints by hand.
  const teams = all<Dict>("SELECT name, ext_id, grp AS \"group\", pm_grp AS pm_group, source, obj_level AS objectives_level, sprint_mode FROM teams ORDER BY id")
    .map(({ sprint_mode, ...t }) => (sprint_mode === null ? t : { ...t, sprint_mode }));
  if (!people.length && !teams.length) return null;
  return {
    format: FORMAT, teams, people, floating_default: defaultAllowance(con), holiday_banking: banking(con), half_day_pto: optionValue(con, "calendar", "half_day_pto"),
    ooo: all<Dict>('SELECT p.login, o.start, o."end", o.note, o.kind, o.days FROM ooo o JOIN people p ON p.id=o.person_id WHERE o.source IS NULL ORDER BY o.id')
      .map(o => ({ ...o, days: o.days === null ? null : JSON.parse(o.days as string) as unknown })),
    holidays: all("SELECT date, name, kind FROM holiday_overrides ORDER BY date, kind"),
    holiday_worked: all("SELECT p.login, w.day, b.login by_login, w.ts FROM holiday_worked w JOIN people p ON p.id=w.person_id LEFT JOIN people b ON b.id=w.by ORDER BY w.day, p.id"),
    // PTO (#210): each team's settings (by team name; "" for people without a team), people's rates and start dates,
    // and the ledger.
    pto_settings: all<{ k: string; value: string; team: string | null }>("SELECT s.key k, s.value, t.name team FROM team_settings s LEFT JOIN teams t ON s.key='pto.' || t.id WHERE s.key LIKE 'pto.%'")
      .filter(s => s.team !== null || s.k === "pto.none").map(s => ({ team: s.team ?? "", ...JSON.parse(s.value) as Dict })),
    pto_rates: all("SELECT p.login, r.from_day AS 'from', r.rate FROM pto_rates r JOIN people p ON p.id=r.person_id ORDER BY p.id, r.from_day"),
    // Privileges (#748): likewise.
    privs: all("SELECT p.login, t.name team, v.priv FROM person_privs v JOIN people p ON p.id=v.person_id JOIN teams t ON t.id=v.team_id ORDER BY p.id, t.id, v.priv"),
    pto_people: all("SELECT p.login, x.joined FROM pto_people x JOIN people p ON p.id=x.person_id ORDER BY p.id"),
    pto_ledger: all("SELECT p.login, l.day, l.kind, l.hours, l.note FROM pto_ledger l JOIN people p ON p.id=l.person_id ORDER BY p.id, l.day, l.id"),
    // pi (#227): the PI's name; an older reader ignores it, an older file has none.
    sprints: all('SELECT t.name team, s.name, s.label, s.goal, s.start, s."end", s.ext_id, s.board_id, p.name pi, s.started, s.closed, s.planned_end, sb.login started_by, cb.login closed_by FROM sprints s JOIN teams t ON t.id=s.team_id LEFT JOIN pis p ON p.id=s.pi_id LEFT JOIN people sb ON sb.id=s.started_by LEFT JOIN people cb ON cb.id=s.closed_by ORDER BY s.team_id, s.start'),
    pis: all(`SELECT t.name team, p.name, p.ext_id, s.start ip_start FROM pis p JOIN teams t ON t.id=p.team_id
      LEFT JOIN sprints s ON s.id=p.ip_sprint_id AND s.pi_id=p.id ORDER BY p.team_id, p.id`),
    // counted (#556): true or false, null following the person's default; an older reader ignores it.
    // ack_available_sp (#587): the available SP a kept flag holds at; null kept before it was recorded, or none.
    capacity: all<Dict>(`SELECT t.name team, s.start, s."end", p.login, c.planned_sp, c.base_sp, c.completed_sp, c.ext_id, a.ack_ooo_days, a.ack_available_sp, c.counted
      FROM capacity c JOIN sprints s ON s.id=c.sprint_id JOIN teams t ON t.id=s.team_id JOIN people p ON p.id=c.person_id
      LEFT JOIN capacity_ack a ON a.sprint_id=c.sprint_id AND a.person_id=c.person_id ORDER BY s.team_id, s.start, p.id`)
      .map(c => ({ ...c, counted: c.counted === null ? null : c.counted === 1 })),
    // PI-level objectives and confidence votes (#331), by team and PI name; an older reader ignores them, an older file has none.
    pi_objectives: all<Dict>(`SELECT t.name team, p.name pi, o.title, o.stretch, o.planned_bv, o.actual_bv, o.items, o.key_results FROM pi_objectives o
      JOIN pis p ON p.id=o.pi_id JOIN teams t ON t.id=o.team_id ORDER BY o.team_id, o.pi_id, o.id`)
      .map(o => ({ ...o, stretch: !!o.stretch, items: JSON.parse(o.items as string) as unknown, key_results: JSON.parse(o.key_results as string) as unknown })),
    // Votes by person: an admin's backup holds who voted what, which the page never shows the team (decision 105).
    pi_votes: all<{ pi_id: number; team: string; pi: string; closed: number }>("SELECT v.pi_id, t.name team, p.name pi, v.closed FROM pi_votes v JOIN pis p ON p.id=v.pi_id JOIN teams t ON t.id=p.team_id ORDER BY p.team_id, p.id")
      .map(v => ({ team: v.team, pi: v.pi, closed: !!v.closed,
        ballots: ballots.all(v.pi_id) })),
    // Objectives at another level than a PI (#370), by team and period key; a sprint's is matched by its start date
    // (sprint_start), since ids differ between servers. An older reader ignores them, an older file has none.
    period_objectives: all<Dict>(`SELECT t.name team, o.period, s.start sprint_start, o.title, o.stretch, o.planned_bv, o.actual_bv, o.items, o.key_results FROM period_objectives o
      JOIN teams t ON t.id=o.team_id LEFT JOIN sprints s ON o.period='sprint:' || s.id ORDER BY o.team_id, o.period, o.id`)
      .map(o => ({ ...o, stretch: !!o.stretch, items: JSON.parse(o.items as string) as unknown, key_results: JSON.parse(o.key_results as string) as unknown })),
    period_votes: all<{ team_id: number; team: string; period: string; sprint_start: string | null; closed: number }>(`SELECT v.team_id, t.name team, v.period, s.start sprint_start, v.closed
      FROM period_votes v JOIN teams t ON t.id=v.team_id LEFT JOIN sprints s ON v.period='sprint:' || s.id ORDER BY v.team_id, v.period`)
      .map(v => ({ team: v.team, period: v.period, sprint_start: v.sprint_start, closed: !!v.closed, ballots: periodBallots.all(v.team_id, v.period) })),
    // Retrospectives (#329); an older reader ignores them, an older file has none.
    retros: exportRetros(con),
    // Standup check-ins (#386); likewise.
    standups: exportStandups(con),
    // Health check questions and rounds (#405); likewise.
    pulse: exportPulse(con),
    // Ideas (#390); likewise.
    ideas: exportIdeas(con),
  };
}

type Count = Record<"teams" | "people" | "ooo" | "holidays" | "sprints" | "pis" | "objectives" | "votes" | "capacity" | "acks" | "floating" | "worked" | "pto" | "retros" | "standups" | "pulse" | "ideas", { added: number; updated: number }>;
const LABELS: [keyof Count, string, string][] = [
  ["people", "person", "people"], ["teams", "team", "teams"], ["ooo", "OOO entry", "OOO entries"], ["holidays", "holiday change", "holiday changes"],
  ["sprints", "sprint", "sprints"], ["pis", "PI", "PIs"], ["objectives", "objective", "objectives"], ["votes", "confidence vote", "confidence votes"], ["capacity", "capacity row", "capacity rows"], ["acks", "kept flag", "kept flags"],
  ["floating", "floating holiday allowance", "floating holiday allowances"], ["worked", "federal holiday worked", "federal holidays worked"],
  ["pto", "PTO record", "PTO records"], ["retros", "retro", "retros"], ["standups", "check-in", "check-ins"], ["pulse", "health check round", "health check rounds"], ["ideas", "idea", "ideas"],
];

const list = (v: unknown): Dict[] => (Array.isArray(v) ? v.filter((x): x is Dict => !!x && typeof x === "object" && !Array.isArray(x)) : []);
const text = (v: unknown, max = 200): string | null => (typeof v === "string" && strip(v) ? head(strip(v), max) : null);
const opt = (v: unknown): string | null => (typeof v === "string" && v ? head(v, 64) : null);
const sp = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 999 && Number.isInteger(v * 2) ? v : null);

const allowance = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 50 ? v : null);
const hrs = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 10_000 ? v : null);

/** One restore in progress: what it reads and writes, the counts so far, and lookups by what stays the same across
 * servers. */
export interface Restore {
  con: Database;
  me: Person;
  td: Dict;
  ts: number;
  n: Count;
  skipped: number;
  skip(): void;
  bump(k: keyof Count, added: boolean): void;
  teamId(name: unknown): number | null;
  personId(login: unknown): number | null;
  sprintId(team: number | null, start: string | null, end: string | null): number | null;
}

function newRestore(con: Database, me: Person, td: Dict): Restore {
  const n = Object.fromEntries(LABELS.map(([k]) => [k, { added: 0, updated: 0 }])) as Count;
  const r: Restore = {
    con, me, td, ts: now(), n, skipped: 0,
    skip: () => { r.skipped++ },
    bump: (k, added) => { n[k][added ? "added" : "updated"]++ },
    teamId: name => (typeof name === "string" ? (con.query("SELECT id FROM teams WHERE name=?").get(name) as { id: number } | null)?.id ?? null : null),
    personId: login => (typeof login === "string" ? (con.query("SELECT id FROM people WHERE login=?").get(login) as { id: number } | null)?.id ?? null : null),
    sprintId: (team, start, end) => (team === null || !start || !end ? null
      : (con.query('SELECT id FROM sprints WHERE team_id=? AND start=? AND "end"=?').get(team, start, end) as { id: number } | null)?.id ?? null),
  };
  return r;
}

/** The server-wide calendar settings: floating holiday default, holiday banking, half-day PTO. */
function restoreSettings(ctx: Restore): void {
  const { con, me, td, ts, bump } = ctx;
  // A file from before the Holiday bank (#208; it has no holiday_worked) wrote 0 for "never set", which meant the
  // feature was off; the bank's default is 1 then, so only a number someone set (above 0) is taken from it.
  const fd = allowance(td.floating_default), bankFile = Array.isArray(td.holiday_worked);
  if (fd !== null && (bankFile || fd > 0) && setDefaultAllowance(con, me, fd, ts)) bump("floating", false);
  // Holiday banking (#222): a file from before it has none, and the rule here stays.
  const bk = BANKINGS.find(m => m === td.holiday_banking);
  if (bk && setBanking(con, me, bk, ts)) bump("floating", false);
  // Half-day PTO (#202): likewise; restored before the entries, which may have halves.
  if (typeof td.half_day_pto === "boolean") setOption(con, me, "calendar", "half_day_pto", td.half_day_pto, ts);
}

/** Teams, matched by name. */
function restoreTeams(ctx: Restore): void {
  const { con, td, ts, bump, teamId } = ctx;
  for (const t of list(td.teams)) {
    const name = text(t.name, 80);
    if (!name) { ctx.skip(); continue }
    const id = teamId(name);
    if (id === null) { con.query("INSERT INTO teams(name, created, ext_id) VALUES (?, ?, ?)").run(name, ts, opt(t.ext_id)); bump("teams", true) }
    else if (con.query("UPDATE teams SET ext_id=?, rev=rev+1 WHERE id=? AND ext_id IS NOT ?").run(opt(t.ext_id), id, opt(t.ext_id)).changes) bump("teams", false);
    // A file from before #212 has no groups: the team keeps the ones it has here.
    if (Object.hasOwn(t, "source")) {
      const g = text(t.group), pg = text(t.pm_group), src = t.source === "group" && g ? "group" : "chains";
      if (con.query("UPDATE teams SET grp=?, pm_grp=?, source=?, rev=rev+1 WHERE name=? AND (grp IS NOT ? OR pm_grp IS NOT ? OR source IS NOT ?)")
        .run(g, pg, src, name, g, pg, src).changes && id !== null) bump("teams", false);
    }
    // By hand (#745) is only in the file for a team set to it: one made from the file without it goes by dates.
    // Switched here by the file, its own sprints begin where their dates have them, as when a PM switches it.
    if (t.sprint_mode === "hand" && con.query("UPDATE teams SET sprint_mode='hand' WHERE name=? AND sprint_mode IS NULL").run(name).changes && id !== null) { takeOver(con, id); bump("teams", false) }
    // A file from before #370 has no level: the team keeps the one it has here.
    if (LEVELS.includes(t.objectives_level as Level)
      && con.query("UPDATE teams SET obj_level=?, rev=rev+1 WHERE name=? AND obj_level IS NOT ?").run(t.objectives_level as string, name, t.objectives_level as string).changes && id !== null) bump("teams", false);
  }
}

/** People, matched by sign-in id. */
function restorePeople(ctx: Restore): void {
  const { con, me, td, ts, bump, teamId, personId } = ctx;
  for (const p of list(td.people)) {
    const login = text(p.login, 200), role = ROLES.includes(p.role as never) ? p.role as string : "member";
    if (!login) { ctx.skip(); continue }
    const name = typeof p.name === "string" ? head(strip(p.name), 80) : "", team = teamId(p.team), id = personId(login);
    // An older file has no allowances: a person's own stays as it is here.
    const own = Object.hasOwn(p, "floating_allowance") ? allowance(p.floating_allowance) : undefined;
    if (id === null) {
      con.query("INSERT INTO people(login, name, team_id, role, created, ext_id, floating_allowance) VALUES (?, ?, ?, ?, ?, ?, ?)").run(login, name, team, role, ts, opt(p.ext_id), own ?? null);
      bump("people", true);
    } else {
      if (own !== undefined && con.query("UPDATE people SET floating_allowance=?, rev=rev+1 WHERE id=? AND floating_allowance IS NOT ?").run(own, id, own).changes) bump("floating", false);
      const from = (con.query("SELECT team_id FROM people WHERE id=?").get(id) as { team_id: number | null }).team_id;
      if (from !== team) dropGrants(con, id, from);
      // The admin restoring keeps their own role, so a restore can't lock them out halfway.
      const r = id === me.id ? me.role : role;
      if (con.query("UPDATE people SET name=?, team_id=?, role=?, ext_id=?, rev=rev+1 WHERE id=? AND (name IS NOT ? OR team_id IS NOT ? OR role IS NOT ? OR ext_id IS NOT ?)")
        .run(name, team, r, opt(p.ext_id), id, name, team, r, opt(p.ext_id)).changes) bump("people", false);
    }
    // Privileges (#748), as the file has them on its teams; an older file has none, so they keep theirs.
    if (Array.isArray(td.privs)) {
      const who = personId(login)!, here = grantsOf(con, who), named = new Set(list(td.teams).map(t => teamId(t.name)));
      const privs = [...here.filter(g => !named.has(g.team_id)), ...list(td.privs).filter(g => personId(g.login) === who).flatMap(g => { const t = teamId(g.team), priv = PRIVS.find(k => k === g.priv); return t === null || !priv ? [] : [{ team_id: t, priv }] }).filter(g => named.has(g.team_id))];
      if (!sameGrants(here, privs)) { setGrants(con, who, privs, me.id, ts); if (id !== null) bump("people", false) }
    }
    // Counted toward capacity (#556); an older file has none, so they keep what they have here. Ended sprints keep
    // counting them as before, as on an edit (the file's capacity rows, restored next, say their own).
    if (typeof p.cap_counted !== "boolean") continue;
    const pid = personId(login)!, was = (con.query("SELECT cap_counted FROM people WHERE id=?").get(pid) as { cap_counted: number }).cap_counted;
    if (was === (p.cap_counted ? 1 : 0)) continue;
    keepEndedCounted(con, pid, was === 1);
    con.query("UPDATE people SET cap_counted=?, rev=rev+1 WHERE id=?").run(p.cap_counted ? 1 : 0, pid);
    if (id !== null) bump("people", false);
  }
}

/** OOO entries, matched by person and dates; one overlapping a different entry here is skipped. */
function restoreOoo(ctx: Restore): void {
  const { con, me, td, ts, bump, personId } = ctx;
  for (const o of list(td.ooo)) {
    const pid = personId(o.login), start = day(o.start), end = day(o.end), note = typeof o.note === "string" ? head(strip(o.note), 80) : "";
    if (pid === null || !start || !end || end < start) { ctx.skip(); continue }
    const same = con.query('SELECT id, note, kind, days FROM ooo WHERE person_id=? AND start=? AND "end"=? AND source IS NULL').get(pid, start, end) as { id: number; note: string; kind: string; days: string | null } | null;
    // An older file has no kind or no days: an entry here keeps its own, a new one is plain OOO (PTO days, #207).
    const kind = o.kind === "floating" || o.kind === "ooo" ? o.kind : same?.kind ?? "ooo";
    const days = Array.isArray(o.days) ? fileDays(o.days, start, end) : o.days === null ? null : same?.days ?? null;
    if (days === undefined) { ctx.skip(); continue }
    if (same) {
      if (same.note !== note || same.kind !== kind || same.days !== days) { con.query("UPDATE ooo SET note=?, kind=?, days=?, updated=?, rev=rev+1 WHERE id=?").run(note, kind, days, ts, same.id); bump("ooo", false) }
      continue;
    }
    if (con.query('SELECT 1 FROM ooo WHERE person_id=? AND start<=? AND "end">=? AND source IS NULL').get(pid, end, start)) { ctx.skip(); continue }
    con.query('INSERT INTO ooo(person_id, start, "end", note, kind, days, created_by, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(pid, start, end, note, kind, days, me.id, ts, ts);
    applyCal(con, pid);
    bump("ooo", true);
  }
}

/** Federal holidays people worked. */
function restoreWorked(ctx: Restore): void {
  const { con, me, td, ts, bump, personId } = ctx;
  // Federal holidays people worked (#208): added when missing; one only here stays.
  for (const w of list(td.holiday_worked)) {
    const pid = personId(w.login), d = day(w.day);
    if (pid === null || !d) { ctx.skip(); continue }
    // Who marked it and when travel too; a file without them (or someone not here) records the restorer, now.
    const by = personId(w.by_login) ?? me.id, at = typeof w.ts === "number" && Number.isFinite(w.ts) ? w.ts : ts;
    if (con.query("INSERT INTO holiday_worked(person_id, day, by, ts) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING").run(pid, d, by, at).changes) bump("worked", true);
  }
}

/** PTO (#210): settings by team name, rates and start dates by person. */
function restorePto(ctx: Restore): void {
  const { con, me, td, ts, bump, teamId, personId } = ctx;
  for (const s of list(td.pto_settings)) {
    const team = s.team === "" ? null : teamId(s.team);
    if (team === null && s.team !== "") { ctx.skip(); continue }
    // The API's bounds (timeoff.ts): a bad rate is dropped, a bad carry skips the row.
    if (s.carry != null && !hoursOk(s.carry, 0)) { ctx.skip(); continue }
    const rates = list(s.rates).flatMap(r => (day(r.from) && rateOk(r.rate) ? [{ from: day(r.from)!, rate: r.rate }] : []));
    const value = JSON.stringify({ rates, carry: s.carry ?? DEFAULT_CARRY, start: day(s.start) ?? `${today(CFG.timezone).slice(0, 4)}-01-01` });
    const k = `pto.${team ?? "none"}`, was = setting(con, k);
    if (was === value) continue;
    con.query("INSERT INTO team_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, rev=rev+1").run(k, value);
    bump("pto", was === undefined);
  }
  for (const r of list(td.pto_rates)) {
    const pid = personId(r.login), from = day(r.from), rate = r.rate;
    if (pid === null || !from || (rate !== null && !rateOk(rate))) { ctx.skip(); continue }
    const was = con.query("SELECT rate FROM pto_rates WHERE person_id=? AND from_day=?").get(pid, from) as { rate: number | null } | null;
    if (was && was.rate === rate) continue;
    con.query("INSERT INTO pto_rates(person_id, from_day, rate, by, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(person_id, from_day) DO UPDATE SET rate=excluded.rate").run(pid, from, rate, me.id, ts);
    bump("pto", !was);
  }
  for (const x of list(td.pto_people)) {
    const pid = personId(x.login), joined = x.joined === null ? null : day(x.joined);
    if (pid === null || (x.joined !== null && !joined)) { ctx.skip(); continue }
    const was = con.query("SELECT joined FROM pto_people WHERE person_id=?").get(pid) as { joined: string | null } | null;
    if (was && was.joined === joined) continue;
    con.query("INSERT INTO pto_people(person_id, joined) VALUES (?, ?) ON CONFLICT(person_id) DO UPDATE SET joined=excluded.joined").run(pid, joined);
    bump("pto", !was);
  }
}

/** PTO ledger entries, matched on what they are. */
function restorePtoLedger(ctx: Restore): void {
  const { con, me, td, ts, bump, personId } = ctx;
  for (const l of list(td.pto_ledger)) {
    const pid = personId(l.login), d = day(l.day), h = hrs(l.hours), note = typeof l.note === "string" ? head(strip(l.note), 120) : "", kind = String(l.kind);
    if (pid === null || !d || h === null || !["start", "set", "carry", "adjust", "payout"].includes(kind)) { ctx.skip(); continue }
    if (kind === "adjust") {
      if (con.query("SELECT 1 FROM pto_ledger WHERE person_id=? AND day=? AND kind='adjust' AND hours=? AND note=?").get(pid, d, h, note)) continue;
      con.query("INSERT INTO pto_ledger(person_id, day, kind, hours, note, by, ts) VALUES (?, ?, 'adjust', ?, ?, ?, ?)").run(pid, d, h, note, me.id, ts);
      bump("pto", true);
      continue;
    }
    const was = con.query("SELECT hours, note FROM pto_ledger WHERE person_id=? AND day=? AND kind=?").get(pid, d, kind) as { hours: number; note: string } | null;
    if (was && was.hours === h && was.note === note) continue;
    con.query("INSERT INTO pto_ledger(person_id, day, kind, hours, note, by, ts) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(person_id, day, kind) WHERE kind IN ('start', 'set', 'carry', 'payout') DO UPDATE SET hours=excluded.hours, note=excluded.note")
      .run(pid, d, kind, h, note, me.id, ts);
    bump("pto", !was);
  }
}

/** Holiday changes, matched by date and kind. */
function restoreHolidays(ctx: Restore): void {
  const { con, me, td, ts, bump } = ctx;
  for (const h of list(td.holidays)) {
    const date = day(h.date), name = text(h.name, 80) ?? "";
    if (!date || (h.kind !== "off" && h.kind !== "add")) { ctx.skip(); continue }
    const was = con.query("SELECT id, name FROM holiday_overrides WHERE date=? AND kind=?").get(date, h.kind) as { id: number; name: string } | null;
    if (!was) { con.query("INSERT INTO holiday_overrides(date, name, kind, created_by, created) VALUES (?, ?, ?, ?, ?)").run(date, name, h.kind, me.id, ts); bump("holidays", true) }
    else if (was.name !== name) { con.query("UPDATE holiday_overrides SET name=?, rev=rev+1 WHERE id=?").run(name, was.id); bump("holidays", false) }
  }
}

/** Sprints, matched by team and dates; one overlapping a different sprint here is skipped. */
function restoreSprints(ctx: Restore): void {
  const { con, td, ts, bump, teamId, sprintId } = ctx;
  for (const s of list(td.sprints)) {
    const team = teamId(s.team), start = day(s.start), end = day(s.end), name = text(s.name, 80);
    // A file from before labels (#359) has none: an existing sprint keeps its own.
    const hasLabel = Object.hasOwn(s, "label"), label = text(s.label, 60);
    const hasGoal = Object.hasOwn(s, "goal"), goal = text(s.goal, 200);
    if (team === null || !start || !end || end < start || !name) { ctx.skip(); continue }
    // One closed early in the file (#745) may still have its planned end here.
    const pe = day(s.planned_end), early = sprintId(team, start, end) === null && pe !== null && pe > end ? sprintId(team, start, pe) : null;
    if (early !== null) con.query('UPDATE sprints SET "end"=? WHERE id=?').run(end, early);
    const id = sprintId(team, start, end);
    // A team that goes by dates in the file says nothing of a sprint's state (#745), so one here keeps its own.
    const said = list(td.teams).some(t => t.name === s.team && t.sprint_mode === "hand");
    if (said) restoreState(ctx, s, id);
    if (id !== null) {
      const was = sprintById(con, id)!, lb = hasLabel ? label : was.label, gl = hasGoal ? goal : was.goal;
      if (con.query("UPDATE sprints SET name=?, label=?, goal=?, ext_id=?, board_id=?, updated=?, rev=rev+1 WHERE id=? AND (name IS NOT ? OR label IS NOT ? OR goal IS NOT ? OR ext_id IS NOT ? OR board_id IS NOT ?)")
        .run(name, lb, gl, opt(s.ext_id), opt(s.board_id), ts, id, name, lb, gl, opt(s.ext_id), opt(s.board_id)).changes) bump("sprints", false);
      continue;
    }
    if (con.query('SELECT 1 FROM sprints WHERE team_id=? AND start<=? AND "end">=?').get(team, end, start)) { ctx.skip(); continue }
    con.query('INSERT INTO sprints(team_id, name, label, goal, start, "end", ext_id, board_id, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(team, name, label, goal, start, end, opt(s.ext_id), opt(s.board_id), ts, ts);
    bump("sprints", true);
    const made = sprintId(team, start, end)!;
    restoreState(ctx, s, made);
    if (!said && byHand(con, team)) fromDates(con, sprintById(con, made)!);
  }
}

/** When a sprint was started and closed, and by whom (#745). A file from before has none: a sprint here keeps its own. */
function restoreState(ctx: Restore, s: Dict, id: number | null): void {
  if (id === null || !Object.hasOwn(s, "started")) return;
  const at = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null), who = (v: unknown) => { const l = text(v, 200); return l === null ? null : ctx.personId(l) };
  ctx.con.query("UPDATE sprints SET started=?, closed=?, planned_end=?, started_by=?, closed_by=? WHERE id=?").run(at(s.started), at(s.closed), day(s.planned_end), who(s.started_by), who(s.closed_by), id);
}

/** PIs, after the sprints they hold. */
function restorePis(ctx: Restore): void {
  const { con, me, td, ts, bump, teamId, sprintId } = ctx;
  // PIs (#227), matched by team and name, with the sprints the file puts in each, under the API's rules: a PI whose
  // sprints wouldn't follow each other (or would split another PI) is skipped. A change bumps its rev and is logged.
  for (const x of list(td.pis)) {
    const team = teamId(x.team), name = text(x.name, 80);
    if (team === null || !name) { ctx.skip(); continue }
    const rows = list(td.sprints).filter(s => s.team === x.team && text(s.pi, 80) === name)
      .map(s => sprintId(team, day(s.start), day(s.end))).filter(id => id !== null).map(id => sprintById(con, id)!).sort((a, b) => a.start.localeCompare(b.start));
    const ip = typeof x.ip_start === "string" ? rows.find(s => s.start === x.ip_start)?.id ?? null : null;
    const found = con.query("SELECT * FROM pis WHERE team_id=? AND name=? ORDER BY id LIMIT 1").get(team, name) as PiRow | null;
    if (brokenBy(con, team, rows, found?.id ?? 0)) { ctx.skip(); continue }
    let pi = found;
    if (!pi) pi = piById(con, Number(con.query("INSERT INTO pis(team_id, name, ext_id, created, updated) VALUES (?, ?, ?, ?, ?)").run(team, name, opt(x.ext_id), ts, ts).lastInsertRowid))!;
    const before = found && piRec(con, found);
    setMembers(con, me, pi, rows, ts);
    con.query("UPDATE pis SET ext_id=?, ip_sprint_id=? WHERE id=?").run(opt(x.ext_id), ip, pi.id);
    const after = piRec(con, piById(con, pi.id)!);
    if (before && JSON.stringify(before) === JSON.stringify(after)) continue;
    if (before) con.query("UPDATE pis SET updated=?, rev=rev+1 WHERE id=?").run(ts, pi.id);
    logTeamChange(con, me, "pi", pi.id, team, before, piRec(con, piById(con, pi.id)!), ts);
    bump("pis", !before);
  }
}

/** Capacity rows and kept flags, matched by sprint and person. */
function restoreCapacity(ctx: Restore): void {
  const { con, me, td, ts, bump, teamId, personId, sprintId } = ctx;
  for (const c of list(td.capacity)) {
    const sid = sprintId(teamId(c.team), day(c.start), day(c.end)), pid = personId(c.login);
    if (sid === null || pid === null) { ctx.skip(); continue }
    // Half days (#202) make it a multiple of 0.5, from 0 to the sprint's length in days; anything else counts as none.
    const sr = sprintById(con, sid)!, a = c.ack_ooo_days;
    const len = dayNum(sr.end)! - dayNum(sr.start)! + 1, half = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v * 2) && v >= 0 && v <= len;
    // The available SP it was kept at (#587), checked the same way; an older file has none, which holds on the days alone.
    const ack = half(a) ? { ack_ooo_days: a, ack_available_sp: half(c.ack_available_sp) ? c.ack_available_sp : null } : null;
    const was = con.query("SELECT planned_sp, base_sp, completed_sp, ext_id, counted FROM capacity WHERE sprint_id=? AND person_id=?").get(sid, pid) as Dict | null;
    // Counted in this sprint (#556): an older file has none, so a row here keeps its own.
    const counted = typeof c.counted === "boolean" ? (c.counted ? 1 : 0) : c.counted === null ? null : (was?.counted as number | null | undefined) ?? null;
    const v = [sp(c.planned_sp), sp(c.base_sp), sp(c.completed_sp), opt(c.ext_id), counted] as const;
    if (!was) {
      con.query("INSERT INTO capacity(sprint_id, person_id, planned_sp, base_sp, completed_sp, ext_id, counted, updated_by, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(sid, pid, ...v, me.id, ts);
      bump("capacity", true);
    } else if (was.planned_sp !== v[0] || was.base_sp !== v[1] || was.completed_sp !== v[2] || was.ext_id !== v[3] || was.counted !== v[4]) {
      con.query("UPDATE capacity SET planned_sp=?, base_sp=?, completed_sp=?, ext_id=?, counted=?, updated_by=?, updated=?, rev=rev+1 WHERE sprint_id=? AND person_id=?").run(...v, me.id, ts, sid, pid);
      bump("capacity", false);
    }
    // Keep anyway (#106) as the file has it: set, changed, or (none in the file) taken back.
    const had = con.query("SELECT ack_ooo_days, ack_available_sp FROM capacity_ack WHERE sprint_id=? AND person_id=?").get(sid, pid) as { ack_ooo_days: number; ack_available_sp: number | null } | null;
    if (ack?.ack_ooo_days !== had?.ack_ooo_days || ack?.ack_available_sp !== had?.ack_available_sp) {
      if (ack === null) con.query("DELETE FROM capacity_ack WHERE sprint_id=? AND person_id=?").run(sid, pid);
      else setAck(con, sid, pid, ack);
      bump("acks", had === null);
    }
  }
}

/** Retrospectives (#329), after the teams, people and sprints they name: only boards not here yet. */
function restoreRetroBoards(ctx: Restore): void {
  ctx.n.retros.added += restoreRetros(ctx.con, ctx.td.retros, ctx);
  ctx.n.standups.added += restoreStandups(ctx.con, ctx.td.standups, ctx);
  ctx.n.pulse.added += restorePulse(ctx.con, ctx.td.pulse, ctx);
  ctx.n.ideas.added += restoreIdeas(ctx.con, ctx.td.ideas, ctx);
}

/** Restore `td` (an export's team_data) into this server, matching instead of duplicating. Records that can't be
 * placed (a bad date, OOO or a sprint overlapping a different one already here) are skipped and counted. */
function restoreTeamData(con: Database, me: Person, td: Dict): Dict & { summary: string } {
  const ctx = newRestore(con, me, td);
  for (const step of [restoreSettings, restoreTeams, restorePeople, restoreOoo, restoreWorked, restorePto, restorePtoLedger, restoreHolidays, restoreSprints, restorePis, restoreObjectives, restoreVotes, restoreCapacity, restoreRetroBoards]) step(ctx);
  const { n, skipped, ts } = ctx;
  const parts = LABELS.flatMap(([k, one, many]) => { const t = n[k].added + n[k].updated; return t ? [`${t} ${t === 1 ? one : many}`] : [] });
  const summary = (parts.join(", ") || "Nothing new") + (skipped ? `; ${skipped} skipped` : "");
  // One change for the lot: every page reloads its team data, and History says who restored what.
  logTeamChange(con, me, "restore", "team_data", null, null, { summary, changed: parts.length > 0, skipped }, ts);
  return { ...n, skipped, summary };
}

/** POST /api/team/restore {team_data}: admins only. null for any other path. */
export function routeTeamRestore(method: string, p: string[], b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "team" || p[1] !== "restore" || p.length !== 2) return null;
  if (!me) return err(404, "People and teams need a sign-in proxy (--trust-user-header)");
  if (method !== "POST") return err(404, "Unknown endpoint");
  if (me.role !== "admin") return err(403, "Only an admin can restore people, teams and calendar data");
  const td = b.team_data;
  if (!td || typeof td !== "object" || Array.isArray(td)) return err(400, "team_data must be the team_data from an export");
  const out = restoreTeamData(con, me, td as Dict);
  audit(con, me, "team_restore", "People, teams and calendar", "", out.summary);
  return [out, 200];
}

/** An entry's days from a file (#207), as stored; undefined when they aren't valid for `start` to `end` (checked
 * against weekdays only: the holidays in the file being restored may not be here yet). */
function fileDays(days: unknown[], start: string, end: string): string | undefined {
  return badDays(days, workingDays(start, end, new Set())) ? undefined : JSON.stringify(cleanDays(days as DaySpec[]));
}
