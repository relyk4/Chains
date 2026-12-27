// Time off (#210, decision 79): each person's PTO as an hours balance and their Holiday bank (#208) for a year, for the
// Calendar's Time off tab, the booking check in Add time off and the CSV, all from ptoYear() (shared/pto.ts) over the
// same stored data, so the numbers agree with each other and with the calendar. Stored additively: each team's PTO
// settings in team_settings (`pto.<team id>`, JSON: default rate over time, carryover limit, the day starting balances
// apply from), a person's own rates over time (pto_rates), their start date (pto_people), and the ledger (pto_ledger):
// starting balances, balances set from HR, adjustments, and the year-end payout and carryover the server records once
// per person per year on first access after Dec 31. Accrual is computed from the pay days, never stored. PMs see and
// manage their team, admins any team; a member sees only their own row.
import type { Database } from "bun:sqlite";
import { dayNum, isoDay, payDays, today } from "../shared/dates";
import { balanceAt, DEFAULT_CARRY, DEFAULT_RATE, fmtH, ptoCheck, ptoYear, setOutright, type LedgerEntry, type LedgerKind, type PtoInput, type RateFrom } from "../shared/pto";
import { can, canSee, type Person } from "./access";
import { bank, joinedOf } from "./bank";
import { logTeamChange } from "./changes";
import { now, strip, head, type Dict } from "./compat";
import { CFG } from "./config";
import { setting } from "./groups";
import { addMonths, monthsOff, type MonthOff } from "../shared/timeoff";
import { daysOf, type OooRow } from "./ooo";
import { BY_NAME, display, personById } from "./people";
import { dateArg, err, type Reply } from "./routes";
import { nameKey, readUnanet, type UnanetRow } from "./unanet";

export const TIMEOFF_SCHEMA = `
CREATE TABLE IF NOT EXISTS pto_ledger(
  id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, day TEXT NOT NULL,
  kind TEXT NOT NULL, hours REAL NOT NULL, note TEXT NOT NULL DEFAULT '', by INTEGER, ts REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_pto_ledger ON pto_ledger(person_id, day);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pto_once ON pto_ledger(person_id, day, kind) WHERE kind IN ('start', 'set', 'carry', 'payout');
CREATE TABLE IF NOT EXISTS pto_rates(person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE, from_day TEXT NOT NULL,
  rate REAL, by INTEGER, ts REAL NOT NULL, PRIMARY KEY(person_id, from_day));
CREATE TABLE IF NOT EXISTS pto_people(person_id INTEGER PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE, joined TEXT);
CREATE TABLE IF NOT EXISTS pto_unanet(person_id INTEGER PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE, name TEXT NOT NULL);
`;

interface PtoSettings { rates: RateFrom[]; carry: number; start: string }
const key = (team: number | null) => `pto.${team ?? "none"}`;
const MAX_HOURS = 10_000;
export const hoursOk = (v: unknown, min = -MAX_HOURS): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= MAX_HOURS && Math.abs(Math.round(v * 100) - v * 100) < 1e-6;
/** A PTO rate: hours per pay day, 0 to 100, to 2 decimals. */
export const rateOk = (v: unknown): v is number => hoursOk(v, 0) && v <= 100;

/** A team's PTO settings; the first read records them, so the year tracking starts in stays put. */
function settingsOf(con: Database, team: number | null): PtoSettings {
  const v = setting(con, key(team));
  if (v !== undefined) { const s = JSON.parse(v) as Partial<PtoSettings>; return { rates: s.rates ?? [], carry: s.carry ?? DEFAULT_CARRY, start: s.start ?? `${today(CFG.timezone).slice(0, 4)}-01-01` } }
  const s: PtoSettings = { rates: [], carry: DEFAULT_CARRY, start: `${today(CFG.timezone).slice(0, 4)}-01-01` };
  con.query("INSERT INTO team_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").run(key(team), JSON.stringify(s));
  return s;
}
const saveSettings = (con: Database, team: number | null, s: PtoSettings) =>
  con.query("INSERT INTO team_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, rev=rev+1").run(key(team), JSON.stringify(s));
/** The default rate now. */
const rateNow = (s: PtoSettings, d: string) => [...s.rates].filter(x => x.from <= d).at(-1)?.rate ?? DEFAULT_RATE;

/** Everything ptoYear() needs for `p` in `year`. `skip`: an OOO entry to leave out. */
function inputFor(con: Database, p: Person, year: number, day = today(CFG.timezone)): PtoInput {
  const s = settingsOf(con, p.team_id), y0 = `${year}-01-01`, y1 = `${year}-12-31`;
  const rows = con.query('SELECT * FROM ooo WHERE person_id=? AND start<=? AND "end">=? ORDER BY start').all(p.id, y1, y0) as OooRow[];
  const pto = rows.map(r => { const ds = daysOf(con, r).filter(d => d.type === "pto"); return { id: r.id, start: r.start, end: r.end, note: r.note, days: ds.map(d => d.day), half: ds.filter(d => d.half).map(d => d.day) } })
    .filter(x => x.days.length);
  const ledger = con.query("SELECT id, day, kind, hours, note FROM pto_ledger WHERE person_id=? AND day BETWEEN ? AND ? ORDER BY day, id").all(p.id, y0, y1) as LedgerEntry[];
  // A year still to come starts from this year's projected carryover, until its own is recorded or entered.
  if (year > +day.slice(0, 4) && year - 1 >= +s.start.slice(0, 4) && !ledger.some(l => l.day === y0 && (l.kind === "carry" || l.kind === "start")))
    ledger.unshift({ id: 0, day: y0, kind: "carry", hours: ptoYear(inputFor(con, p, year - 1, day)).carries, note: "projected" });
  return {
    year, today: day, rates: s.rates, carry: s.carry, joined: joinedOf(con, p.id), pto, ledger,
    own: con.query("SELECT from_day AS 'from', rate FROM pto_rates WHERE person_id=? ORDER BY from_day").all(p.id) as RateFrom[],
  };
}

/** The first year tracked for `p`: the year of the team's "starting balances on" day. */
const firstYear = (con: Database, p: Person) => +settingsOf(con, p.team_id).start.slice(0, 4);
const ledgerHas = (con: Database, pid: number, day: string, kinds: string) =>
  !!con.query(`SELECT 1 FROM pto_ledger WHERE person_id=? AND day=? AND kind IN (${kinds})`).get(pid, day);

/** Record year `y`'s end for `p`: the payout over the carryover limit on Dec 31 and the rest (negative too) as the next
 * year's starting balance on Jan 1. */
function closeYear(con: Database, p: Person, y: number, day: string, ts: number) {
  const r = ptoYear(inputFor(con, p, y, day));
  if (r.payout > 0) con.query("INSERT INTO pto_ledger(person_id, day, kind, hours, note, by, ts) VALUES (?, ?, 'payout', ?, '', NULL, ?) ON CONFLICT DO NOTHING").run(p.id, `${y}-12-31`, r.payout, ts);
  con.query("INSERT INTO pto_ledger(person_id, day, kind, hours, note, by, ts) VALUES (?, ?, 'carry', ?, '', NULL, ?) ON CONFLICT DO NOTHING").run(p.id, `${y + 1}-01-01`, r.carries, ts);
}

/** Record each finished year's end for `p` once, oldest first, from the first tracked year. A year closes only when it
 * has a starting entry (a starting balance or a carryover) or the person joined that year, so a year nobody entered
 * isn't fixed from accrual alone; a later year waits for it. A starting balance HR entered for the next Jan 1 wins,
 * and nothing is recorded for that year. */
function closeYears(con: Database, p: Person, day = today(CFG.timezone)): void {
  const joined = joinedOf(con, p.id), ts = now();
  for (let y = firstYear(con, p); y < +day.slice(0, 4); y++) {
    if (ledgerHas(con, p.id, `${y + 1}-01-01`, "'carry', 'start'")) continue;
    const started = !!con.query("SELECT 1 FROM pto_ledger WHERE person_id=? AND day BETWEEN ? AND ? AND kind IN ('start', 'carry')").get(p.id, `${y}-01-01`, `${y}-12-31`);
    if (!started && joined?.slice(0, 4) !== String(y)) return;
    closeYear(con, p, y, day, ts);
  }
}

/** May `me` manage `p`'s PTO (adjust, set, rates)? Their team's PM or an admin; a PM can't touch an admin's. */
const mayManage = (me: Person, p: Person) => can(me, "team", { team_id: p.team_id }) && (p.role !== "admin" || me.role === "admin");

/** One person's Time off row. Reading this year or a later one records finished years' ends (`close`); a past year's
 * view and a change's reply don't, so past data can be entered before its year end is fixed. A closed year shows what
 * was recorded; when its data changed since, `changed` says so and `can_redo` whether its end may be recorded again
 * (while the next year has no starting balance from HR). A year before tracking began is `tracked: false`. */
function rowOf(con: Database, me: Person, p: Person, year: number, day: string, close = true): Dict {
  if (close && year >= +day.slice(0, 4)) closeYears(con, p, day);
  const r = ptoYear(inputFor(con, p, year, day)), b = bank(con, p, year), next = `${year + 1}-01-01`, months = monthsOf(con, p, year, b.federal, day);
  const carry = con.query("SELECT hours FROM pto_ledger WHERE person_id=? AND day=? AND kind='carry'").get(p.id, next) as { hours: number } | null;
  let closed: Dict = { closed: false, changed: false, can_redo: false };
  if (carry) {
    const paid = (con.query("SELECT hours FROM pto_ledger WHERE person_id=? AND day=? AND kind='payout'").get(p.id, `${year}-12-31`) as { hours: number } | null)?.hours ?? 0;
    const changed = Math.abs(paid - r.payout) > 0.005 || Math.abs(carry.hours - r.carries) > 0.005;
    r.lines = r.lines.filter(l => !(l.kind === "payout" && l.day === `${year}-12-31`) && !(l.kind === "carry" && l.day === next));
    if (paid > 0) r.lines.push({ day: `${year}-12-31`, kind: "payout", label: `Paid out: over the ${fmtH(inputCarry(con, p))} carryover limit`, hours: -paid });
    r.lines.push({ day: next, kind: "carry", label: `Starting balance ${year + 1} (carried over)`, hours: carry.hours });
    r.payout = paid; r.carries = carry.hours;
    closed = { closed: true, changed, can_redo: changed && mayManage(me, p) && !ledgerHas(con, p.id, next, "'start'") };
  }
  return {
    person_id: p.id, name: display(p), joined: joinedOf(con, p.id), can_edit: mayManage(me, p), tracked: year >= firstYear(con, p), ...closed, ...r,
    holiday: { size: b.size, used: b.used, left: b.left, federal: b.federal, floating: b.floating, federal_used: b.federal_used, other_used: b.other_used }, months,
  };
}

/** `p`'s days off in each month of `year` (#567), from their time off days (part-day OOO listed but not counted) and
 * the federal holidays `fed` in their bank (none before their start date, #585) they didn't work. */
function monthsOf(con: Database, p: Person, year: number, fed: readonly { date: string; worked: unknown }[], day: string) {
  const rows = con.query('SELECT * FROM ooo WHERE person_id=? AND start<=? AND "end">=? ORDER BY start').all(p.id, `${year}-12-31`, `${year}-01-01`) as OooRow[];
  return monthsOff(year, rows.flatMap(r => daysOf(con, r)), fed.filter(h => !h.worked).map(h => h.date), day);
}

const inputCarry = (con: Database, p: Person) => settingsOf(con, p.team_id).carry;
const sum = (rows: Dict[], k: string) => Math.round(rows.reduce((n, r) => n + (r[k] as number), 0) * 100) / 100;

/** /api/timeoff. null for any other path. */
export function routeTimeoff(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "timeoff") return null;
  if (!me) return err(404, "Time off needs a sign-in proxy (--trust-user-header)");
  const day = today(CFG.timezone);
  if (p.length === 1 && method === "GET") {
    // The Calendar's Time off tab is the PM's and admins' (#429); a member's booking check is /api/timeoff/check.
    if (me.role === "member") return err(403, "Only PMs and admins can see time off balances");
    const t = q.get("team");
    const team = t === undefined || t === "" ? me.team_id : Number(t);
    if (team !== null && !Number.isInteger(team)) return err(400, "team must be a team id");
    if (team !== me.team_id && !(team !== null && canSee(me, { team_id: team }) && me.role === "admin")) return err(403, "You can only see your own team's time off");
    const y = q.get("year") ?? day.slice(0, 4);
    if (!/^\d{4}$/.test(y)) return err(400, "year must be a four-digit year");
    if (Number(y) > +day.slice(0, 4) + 1) return err(400, `Time off goes up to ${+day.slice(0, 4) + 1}`);
    const year = Number(y), manage = can(me, "team", { team_id: team });
    // The PM sees their team, an admin any team; without a team, their own row.
    const people = team === null || !manage ? [me] : con.query(`SELECT * FROM people WHERE team_id=? ORDER BY ${BY_NAME}`).all(team) as Person[];
    const s = settingsOf(con, team), rows = people.map(x => rowOf(con, me, x, year, day)), tracked = rows.filter(r => r.tracked);
    const pays = payDays(year), done = pays.filter(x => x <= day).length;
    const over = tracked.filter(r => (r.payout as number) > 0);
    const dec = day.slice(0, 4) === y && day.slice(5, 7) === "12";
    return [{
      year, today: day, team_id: team, can_edit: manage,
      settings: { rate: rateNow(s, day), rates: s.rates, carry: s.carry, start: s.start, day_hours: 8 },
      paydays: { done, total: pays.length, next: pays.find(x => x > day) ?? null },
      rows,
      totals: manage ? Object.fromEntries(["start", "accrued", "taken", "balance", "booked", "projected", "payout", "carries"].map(k => [k, sum(tracked, k)])) : null,
      months: manage ? addMonths(rows.map(r => r.months as MonthOff[])) : null,
      banner: dec && manage && over.length ? { days_left: dayNum(`${y}-12-31`)! - dayNum(day)!, people: over.length, payout: sum(over, "payout") } : null,
    }, 200];
  }
  if (p.length === 2 && p[1] === "check" && method === "POST") return check(con, me, b);
  if (p.length === 2 && p[1] === "ledger" && method === "POST") return ledger(con, me, b);
  if (p.length === 2 && p[1] === "redo" && method === "POST") return redo(con, me, b, day);
  if (p.length === 2 && p[1] === "reconcile" && method === "POST") return reconcile(con, me, b, day);
  if (p.length === 2 && p[1] === "settings" && method === "PUT") return settings(con, me, b, day);
  if (p.length === 3 && p[1] === "people" && method === "PUT") return personSettings(con, me, Number(p[2]), b, day);
  return err(404, "Unknown endpoint");
}

/** POST /api/timeoff/check {person_id, days, half, id}: what booking PTO on those days (`half`: the ones that are half
 * days, #202) does to the balance (#210): the balance on the first day, the hours, what's left after and by how much
 * it's short. A warning only; anyone who may book for the person may ask. */
function check(con: Database, me: Person, b: Dict): Reply {
  const person = personById(con, Number(b.person_id ?? me.id));
  if (!person || !can(me, "self", { team_id: person.team_id, person_id: person.id })) return err(404, "Person not found");
  const dates = (v: unknown) => (Array.isArray(v) ? v.filter((d): d is string => typeof d === "string" && dayNum(d) !== null) : []);
  const days = dates(b.days);
  if (!days.length) return [{ check: null }, 200];
  const on = [...days].sort()[0]!;
  closeYears(con, person);
  const c = ptoCheck(inputFor(con, person, +on.slice(0, 4)), days, typeof b.id === "number" ? b.id : 0, dates(b.half));
  return [{ check: c, name: display(person) }, 200];
}

/** POST /api/timeoff/ledger {person_id, kind, day, hours, note}: an adjustment (hours added, negative to take) or a
 * balance set from HR as of a day. The person's PM or an admin; logged. */
function ledger(con: Database, me: Person, b: Dict): Reply {
  const person = personById(con, Number(b.person_id));
  if (!person || !canSee(me, { team_id: person.team_id, person_id: person.id })) return err(404, "Person not found");
  if (!mayManage(me, person)) return err(403, "Only the team's PM or an admin can change someone's PTO");
  const kind = b.kind as LedgerKind;
  if (kind !== "adjust" && kind !== "set") return err(400, 'kind must be "adjust" or "set"');
  const day = dateArg(b.day, "day");
  if (typeof day !== "string") return day;
  if (!hoursOk(b.hours) || (kind === "adjust" && b.hours === 0)) return err(400, kind === "adjust" ? "hours must be a number of hours other than 0, to 2 decimals" : "hours must be a number of hours, to 2 decimals");
  const note = typeof b.note === "string" ? head(strip(b.note), 120) : "";
  if (kind === "adjust" && !note) return err(400, "Say what the adjustment is for");
  // A starting balance, carryover or HR balance sets the day's balance outright, after anything else that day (decision 79).
  // A January 1 counts before its carryover is stored (#830): a year to come has it projected, and an
  // earlier one is recorded first, as opening this year does.
  if (kind === "adjust") {
    if (day.endsWith("-01-01") && day <= today(CFG.timezone)) closeYears(con, person);
    if (setOutright(inputFor(con, person, +day.slice(0, 4)).ledger, day)) return err(400, ADJUST_ON_SET);
  }
  const ts = now();
  let id: number;
  if (kind === "set") {
    con.query(SET_BALANCE).run(person.id, day, b.hours, note, me.id, ts);
    const row = con.query("SELECT id FROM pto_ledger WHERE person_id=? AND day=? AND kind='set'").get(person.id, day) as { id: number };
    id = row.id;
  } else id = Number(con.query("INSERT INTO pto_ledger(person_id, day, kind, hours, note, by, ts) VALUES (?, ?, 'adjust', ?, ?, ?, ?)").run(person.id, day, b.hours, note, me.id, ts).lastInsertRowid);
  logTeamChange(con, me, "pto", id, person.team_id, null, { person_id: person.id, name: display(person), kind, day, hours: b.hours, note }, ts);
  return [rowOf(con, me, person, +day.slice(0, 4), today(CFG.timezone), false), 200];
}

const ADJUST_ON_SET = "The balance is set outright that day (a starting balance, carryover or balance from HR), so an adjustment would change nothing; date it after that day";

const SET_BALANCE = "INSERT INTO pto_ledger(person_id, day, kind, hours, note, by, ts) VALUES (?, ?, 'set', ?, ?, ?, ?) ON CONFLICT(person_id, day, kind) WHERE kind IN ('start', 'set', 'carry', 'payout') DO UPDATE SET hours=excluded.hours, note=excluded.note, by=excluded.by, ts=excluded.ts";

const NOBODY = "No one on this team has that name";
const lastName = (key: string) => key.slice(key.lastIndexOf(" ") + 1);
type Match = { r: UnanetRow; p: Person; how: "name" | "last" | "link" } | { r: UnanetRow; p?: undefined; why: string };

/** Who each row of the report is on the team (#758). Names in Unanet rarely read as people's names here (Matt for
 * Matheus), so in order: the person the PM says it is (`given`, the report's name to a person id), the one said last
 * time (pto_unanet), the same name, then the same last name when one row and one person have it. Otherwise the row is
 * left alone, with why: the PM picks who it is, and that is remembered. `given` null leaves a row alone. */
function matchUnanet(con: Database, people: Person[], rows: UnanetRow[], given: Dict): Match[] {
  const keys = new Map(people.map(p => [p.id, nameKey(display(p))])), said = new Map<string, number>();
  for (const l of con.query("SELECT person_id, name FROM pto_unanet").all() as { person_id: number; name: string }[]) if (keys.has(l.person_id)) said.set(l.name, l.person_id);
  const out = rows.map((r): Match => {
    if (given[r.name] === null) return { r, why: "Left alone" };
    const linked = typeof given[r.name] === "number" ? given[r.name] as number : said.get(r.key);
    if (linked !== undefined) { const p = people.find(x => x.id === linked); return p ? { r, p, how: "link" } : { r, why: "That person isn't on this team" } }
    if (rows.filter(x => x.key === r.key).length > 1) return { r, why: "Listed more than once in the report" };
    const same = people.filter(p => keys.get(p.id) === r.key);
    if (same.length > 1) return { r, why: "Two people on this team have that name" };
    if (same[0]) return { r, p: same[0], how: "name" };
    const last = people.filter(p => lastName(keys.get(p.id)!) === lastName(r.key));
    return last.length === 1 && rows.filter(x => lastName(x.key) === lastName(r.key)).length === 1 ? { r, p: last[0]!, how: "last" } : { r, why: NOBODY };
  });
  // A person the PM linked, or who has their own row by name, isn't also someone else's last name.
  return out.map((m): Match => {
    const also = m.p ? out.filter(x => x !== m && x.p?.id === m.p.id) : [];
    if (!m.p || !also.length) return m;
    if (m.how === "last") return { r: m.r, why: NOBODY };
    return also.some(x => x.p && x.how !== "last") ? { r: m.r, why: `Two rows of the report are ${display(m.p)}` } : m;
  });
}

/** POST /api/timeoff/reconcile {csv, team, day, apply} (#758): Unanet's People Accrual Summary against a team's
 * balances. Unanet is the source of truth for hours: each person matched by name gets their AVAILABLE hours next to the
 * balance here at the end of the report's last day (today unless the file or `day` says); with `apply`, those that differ are set to Unanet's, as Set balance
 * from HR does, all in one go. Who each row is: matchUnanet(); `links` ({the report's name: person id}) says who a row
 * is, remembered on apply. A missing start date is filled from HIRE DATE. The team's PM or an admin; logged per person. */
function reconcile(con: Database, me: Person, b: Dict, today: string): Reply {
  const team = b.team === undefined || b.team === null ? me.team_id : Number(b.team);
  if (team === null || !Number.isInteger(team)) return err(400, "team must be a team id");
  if (team !== me.team_id && !(canSee(me, { team_id: team }) && me.role === "admin")) return err(403, "You can only see your own team's time off");
  if (!can(me, "team", { team_id: team })) return err(403, "Only the team's PM or an admin can change someone's PTO");
  if (typeof b.csv !== "string" || !b.csv.trim()) return err(400, "csv must be the report's text");
  if (b.csv.length > 1_000_000) return err(400, "That file is too big to be a People Accrual Summary");
  const rep = readUnanet(b.csv);
  if (typeof rep === "string") return err(400, rep);
  // Unanet's CSV export has no date in it: a report is taken as run today unless `day` says otherwise (`dated` tells
  // the page which). A range that runs past today (a report run "through tomorrow") holds today's hours too.
  let day = rep.day && rep.day < today ? rep.day : today, dated = !!rep.day;
  if (b.day !== undefined && b.day !== null && b.day !== "") { const d = dateArg(b.day, "day"); if (typeof d !== "string") return d; day = d; dated = true }
  if (day > today) return err(400, "The report's end date is after today");
  const first = +settingsOf(con, team).start.slice(0, 4), year = +day.slice(0, 4);
  if (year < first) return err(400, `Time off is tracked from ${first}`);
  const people = con.query(`SELECT * FROM people WHERE team_id=? ORDER BY ${BY_NAME}`).all(team) as Person[];
  const links = typeof b.links === "object" && b.links !== null && !Array.isArray(b.links) ? b.links as Dict : {};
  const rows: Dict[] = [], skipped: Dict[] = [], seen = new Set<number>(), ts = now(), note = `From Unanet, report of ${day}`;
  for (const m of matchUnanet(con, people, rep.rows, links)) {
    const r = m.r, why = !m.p ? m.why : !mayManage(me, m.p) ? "Only an admin can change an admin's PTO" : !hoursOk(r.hours) ? "The hours are out of range" : "";
    if (!m.p || why) { skipped.push({ name: r.name, hours: r.hours, why, pick: !m.p && (why === NOBODY || why === "Left alone") }); continue }
    const p = m.p;
    seen.add(p.id);
    closeYears(con, p, today);
    const chains = balanceAt(inputFor(con, p, year, today), day), diff = Math.round((r.hours - chains) * 100) / 100, hire = r.hire && !joinedOf(con, p.id) ? r.hire : null;
    rows.push({ person_id: p.id, name: display(p), as: r.name, how: m.how, unanet: r.hours, chains, diff, hire });
    if (b.apply !== true) continue;
    if (m.how !== "name") con.query("INSERT INTO pto_unanet(person_id, name) VALUES (?, ?) ON CONFLICT(person_id) DO UPDATE SET name=excluded.name").run(p.id, r.key);
    if (!diff && !hire) continue;
    if (diff) con.query(SET_BALANCE).run(p.id, day, r.hours, note, me.id, ts);
    if (hire) con.query("INSERT INTO pto_people(person_id, joined) VALUES (?, ?) ON CONFLICT(person_id) DO UPDATE SET joined=excluded.joined").run(p.id, hire);
    if (diff) logTeamChange(con, me, "pto", (con.query("SELECT id FROM pto_ledger WHERE person_id=? AND day=? AND kind='set'").get(p.id, day) as { id: number }).id, team, null, { person_id: p.id, name: display(p), kind: "set", day, hours: r.hours, note }, ts);
    if (hire) logTeamChange(con, me, "pto", `person:${p.id}`, team, null, { person_id: p.id, name: display(p), kind: "person", joined: hire }, ts);
  }
  return [{
    day, dated, team_id: team, applied: b.apply === true, rows, skipped, changes: rows.filter(r => r.diff !== 0).length,
    missing: people.filter(p => !seen.has(p.id)).map(p => ({ person_id: p.id, name: display(p) })),
  }, 200];
}

/** PUT /api/timeoff/settings {team, rate, carry, start}: a team's default rate (from the next pay day on; past accrual
 * is kept), carryover limit and the day starting balances apply from. The team's PM or an admin; logged. */
function settings(con: Database, me: Person, b: Dict, day: string): Reply {
  const team = b.team === undefined ? me.team_id : b.team === null ? null : Number(b.team);
  if (team !== null && !Number.isInteger(team)) return err(400, "team must be a team id");
  if (!can(me, "team", { team_id: team }) || (team === null && me.role !== "admin")) return err(403, "Only the team's PM or an admin can change its PTO settings");
  const s = settingsOf(con, team), was = { rate: rateNow(s, day), carry: s.carry, start: s.start };
  if (b.rate !== undefined) {
    if (!rateOk(b.rate)) return err(400, "rate must be hours per pay day, 0 to 100");
    if (b.rate !== rateNow(s, day)) s.rates = [...s.rates.filter(x => x.from <= day), { from: isoDay(dayNum(day)! + 1), rate: b.rate }];
  }
  if (b.carry !== undefined) {
    if (!hoursOk(b.carry, 0)) return err(400, "carry must be a number of hours, 0 or more");
    s.carry = b.carry;
  }
  if (b.start !== undefined) {
    const st = dateArg(b.start, "start");
    if (typeof st !== "string") return st;
    s.start = st;
  }
  saveSettings(con, team, s);
  const ts = now();
  logTeamChange(con, me, "pto_settings", `team:${team ?? "none"}`, team, was, { rate: b.rate ?? was.rate, carry: s.carry, start: s.start, from: isoDay(dayNum(day)! + 1) }, ts);
  return [{ rate: b.rate ?? was.rate, rates: s.rates, carry: s.carry, start: s.start }, 200];
}

/** PUT /api/timeoff/people/{id} {rate, joined, start_balance, year}: a person's own rate (null: the team's) from the
 * next pay day on, their start date (null: before tracking began), and their starting balance for a year (on the day
 * starting balances apply from, or Jan 1 after that year). The team's PM or an admin; logged. */
function personSettings(con: Database, me: Person, id: number, b: Dict, day: string): Reply {
  const person = Number.isInteger(id) ? personById(con, id) : null;
  if (!person || !canSee(me, { team_id: person.team_id, person_id: person.id })) return err(404, "Person not found");
  if (!mayManage(me, person)) return err(403, "Only the team's PM or an admin can change someone's PTO");
  const ts = now(), from = isoDay(dayNum(day)! + 1), changes: Dict = {};
  if (b.rate !== undefined) {
    if (b.rate !== null && !rateOk(b.rate)) return err(400, "rate must be hours per pay day, 0 to 100, or null for the team's");
    con.query("INSERT INTO pto_rates(person_id, from_day, rate, by, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(person_id, from_day) DO UPDATE SET rate=excluded.rate, by=excluded.by, ts=excluded.ts").run(person.id, from, b.rate, me.id, ts);
    changes.rate = b.rate; changes.from = from;
  }
  if (b.joined !== undefined) {
    const j = b.joined === null ? null : dateArg(b.joined, "joined");
    if (j !== null && typeof j !== "string") return j;
    con.query("INSERT INTO pto_people(person_id, joined) VALUES (?, ?) ON CONFLICT(person_id) DO UPDATE SET joined=excluded.joined").run(person.id, j);
    changes.joined = j;
  }
  const year = typeof b.year === "number" && Number.isInteger(b.year) ? b.year : +day.slice(0, 4);
  if (b.start_balance !== undefined) {
    if (!hoursOk(b.start_balance)) return err(400, "start_balance must be a number of hours, to 2 decimals");
    const s = settingsOf(con, person.team_id), at = +s.start.slice(0, 4) === year ? s.start : `${year}-01-01`;
    con.query("INSERT INTO pto_ledger(person_id, day, kind, hours, note, by, ts) VALUES (?, ?, 'start', ?, '', ?, ?) ON CONFLICT(person_id, day, kind) WHERE kind IN ('start', 'set', 'carry', 'payout') DO UPDATE SET hours=excluded.hours, by=excluded.by, ts=excluded.ts").run(person.id, at, b.start_balance, me.id, ts);
    changes.start_balance = b.start_balance; changes.day = at;
  }
  if (!Object.keys(changes).length) return err(400, "Nothing to change: send rate, joined or start_balance");
  logTeamChange(con, me, "pto", `person:${person.id}`, person.team_id, null, { person_id: person.id, name: display(person), kind: "person", ...changes }, ts);
  return [rowOf(con, me, person, year, day, false), 200];
}

/** POST /api/timeoff/redo {person_id, year}: record a closed year's end again after its data changed, while the next
 * year has no starting balance from HR (that one would win anyway). The person's PM or an admin; logged. */
function redo(con: Database, me: Person, b: Dict, day: string): Reply {
  const person = personById(con, Number(b.person_id));
  if (!person || !canSee(me, { team_id: person.team_id, person_id: person.id })) return err(404, "Person not found");
  if (!mayManage(me, person)) return err(403, "Only the team's PM or an admin can change someone's PTO");
  const year = Number(b.year), next = `${year + 1}-01-01`;
  if (!Number.isInteger(year) || !ledgerHas(con, person.id, next, "'carry'")) return err(400, "That year's end isn't recorded yet");
  if (ledgerHas(con, person.id, next, "'start'")) return err(400, `${display(person)}'s ${year + 1} starting balance came from HR, so ${year}'s end can't be redone`);
  const ts = now(), was = ptoYear(inputFor(con, person, year, day));
  con.query("DELETE FROM pto_ledger WHERE person_id=? AND ((day=? AND kind='payout') OR (day=? AND kind='carry'))").run(person.id, `${year}-12-31`, next);
  closeYear(con, person, year, day, ts);
  logTeamChange(con, me, "pto", `person:${person.id}`, person.team_id, null, { person_id: person.id, name: display(person), kind: "redo", year, payout: was.payout, carries: was.carries }, ts);
  return [rowOf(con, me, person, year, day, false), 200];
}
