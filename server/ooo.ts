// Time off (#103, #207): the days each person is away, shared with their team. An entry is a range of days, stored as
// YYYY-MM-DD in the server's time zone, both ends included, and each working day in it has a type (shared/timeoff.ts):
// part-day OOO with a from and a to time, or a whole day of PTO or Holiday. The types are kept in `ooo.days` (JSON,
// one item per working day); an entry saved before types has none, and reads as PTO (Out of office) or Holiday
// (Floating holiday) on every working day (decision 76). Shared team data (#135): each row has a rev, a stale change gets 409 with
// the row as it is now, and every change is logged in team_changes in the request's transaction. Only behind a
// sign-in, like people and teams.
import type { Database } from "bun:sqlite";
import { dayNum, holidays, isoDay, monDay, today, workdays } from "../shared/dates";
import { spans, workWindow } from "../shared/whosout";
import { can, canSee, type Person } from "./access";
import { logTeamChange } from "./changes";
import { CFG } from "./config";
import { federal, overrides, personHolidays, teamHolidays, workedDays } from "./holidays";
import { BY_NAME, display, personById, stale } from "./people";
import { availableIn } from "./sprints";
import { bank, banking, defaultAllowance, joinedOf, overBank } from "./bank";
import { halfDays, optionOn } from "./modules";
import { outRuns } from "../shared/ownerout";
import { badDays, cleanDays, entryDays, shiftDays, workingDays, type DaySpec, type DayType } from "../shared/timeoff";
import { head, now, strip, type Dict } from "./compat";
import { dateArg, err, type Reply } from "./routes";
import type { SprintRow } from "./sprints";
import { sprintState } from "./sprintstate";
import { applyCal } from "./calimport";

// "end" is an SQL keyword, so it is quoted wherever it is named.
export const OOO_SCHEMA = `
CREATE TABLE IF NOT EXISTS ooo(
  id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  start TEXT NOT NULL, "end" TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by INTEGER, created REAL NOT NULL,
  updated REAL NOT NULL, rev INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS ix_ooo_person ON ooo(person_id, start);
`;

export interface OooRow { id: number; person_id: number; start: string; end: string; note: string; kind: "ooo" | "floating"; days: string | null; halves: string | null; created_by: number | null; created: number; updated: number; rev: number;
  /** Calendar sync (#358): "calendar" for an entry it brought in, with the event's UID; null for one typed in. */
  source: string | null; uid: string | null }

const NOT_ALLOWED = "Only an admin, the team's PM or the person themselves can change their OOO";
/** The longest span one OOO entry, or one calendar request, may cover. */
const MAX_DAYS = 366;

const oooById = (con: Database, id: number) => con.query("SELECT * FROM ooo WHERE id=?").get(id) as OooRow | null;
/** The type an entry saved before types (#207) has on every working day. */
const legacy = (r: Pick<OooRow, "kind">): DayType => (r.kind === "floating" ? "holiday" : "pto");
/** Each working day of `r` with its type. Working days are the person's own (#208): a federal holiday they worked is one. */
export const daysOf = (con: Database, r: OooRow): DaySpec[] =>
  entryDays(r.start, r.end, r.days === null ? null : JSON.parse(r.days) as DaySpec[], legacy(r), personHolidays(con, r.person_id, r.start, r.end));
/** Every half day `r` has now or had before (#255), as "day:half". */
function halvesOf(con: Database, r: OooRow): Set<string> {
  const now = daysOf(con, r).filter(d => d.half).map(d => `${d.day}:${d.half}`);
  return new Set([...now, ...(r.halves === null ? [] : JSON.parse(r.halves) as string[])]);
}
const oooJson = (con: Database, r: OooRow): Dict => ({ id: r.id, person_id: r.person_id, start: r.start, end: r.end, note: r.note, days: daysOf(con, r), rev: r.rev, updated: r.updated, ...(r.source ? { source: r.source } : {}) });
// What the change log keeps: whose it is, by name and team as they were then.
const oooRec = (con: Database, r: OooRow, p: Person): Dict => ({ id: r.id, person_id: p.id, name: display(p), team_id: p.team_id, start: r.start, end: r.end, note: r.note, days: daysOf(con, r), rev: r.rev });

/** May `me` change `p`'s OOO? Their own, their team's PM, or an admin. */
const mayEdit = (me: Person, p: Person) => can(me, "self", { team_id: p.team_id, person_id: p.id });

type Fields = { start: string; end: string; note: string; days: DaySpec[] };

/** start, end, note and the days' types from the body, each falling back to `was` (an edit sends only what changed).
 * `days` lists working days with their types; a working day it leaves out, or every one when there is no `days`,
 * takes `type` (PTO when not given). An edit that sends new dates without days keeps each day's type: a move
 * shifts them with the entry, a resize gives the new days the type of the nearest one. */
function fields(con: Database, b: Dict, was: OooRow | null, person: number): Fields | Reply {
  const start = Object.hasOwn(b, "start") || !was ? dateArg(b.start, "start") : was.start;
  if (typeof start !== "string") return start;
  const end = Object.hasOwn(b, "end") || !was ? dateArg(b.end, "end") : was.end;
  if (typeof end !== "string") return end;
  if (end < start) return err(400, "end can't be before start");
  if (dayNum(end)! - dayNum(start)! >= MAX_DAYS) return err(400, `OOO can cover at most ${MAX_DAYS} days`);
  let note = was?.note ?? "";
  if (Object.hasOwn(b, "note")) {
    if (typeof b.note !== "string") return err(400, "note must be text");
    note = head(strip(b.note), 80);
  }
  const type = b.type ?? "pto";
  if (type !== "pto" && type !== "holiday") return err(400, 'type must be "pto" or "holiday" (OOO is given per day, with times)');
  const hol = personHolidays(con, person, start, end);
  let days: DaySpec[];
  if (Object.hasOwn(b, "days")) {
    const bad = badDays(b.days, workingDays(start, end, hol));
    if (bad) return err(400, bad);
    // Half-day PTO (#202) only while an admin allows it. Then a change may keep or drop halves but not add more; a
    // half the entry had before may come back (Undo puts an entry back as it was, #255).
    const ask = (b.days as DaySpec[]).filter(d => d.half), had = was ? halvesOf(con, was) : new Set<string>();
    if (!halfDays(con) && ask.length > (was ? daysOf(con, was).filter(d => d.half).length : 0) && !ask.every(d => had.has(`${d.day}:${d.half}`))) return err(400, "Half-day PTO is turned off on this server. Book whole days, or ask an admin to allow half days.");
    const given = new Map((b.days as DaySpec[]).map(d => [d.day, d]));
    days = workingDays(start, end, hol).map(day => given.get(day) ?? { day, type });
  } else if (!was || Object.hasOwn(b, "type")) {
    days = entryDays(start, end, null, type, hol);
  } else {
    // An entry parked on days with no working day keeps its types as stored (see below).
    const own = daysOf(con, was), prev = own.length || was.days === null ? own : JSON.parse(was.days) as DaySpec[], k = dayNum(start)! - dayNum(was.start)!;
    const moved = k !== 0 && dayNum(end)! - dayNum(was.end)! === k;
    days = entryDays(start, end, prev.length ? (moved ? shiftDays(prev, k) : prev) : null, legacy(was), hol);
    // Moved onto days with no working day (a weekend, a holiday): keep the shifted days as they are, so the next move
    // still has their types.
    if (moved && !days.length && prev.length) days = shiftDays(prev, k);
  }
  return { start, end, note, days: cleanDays(days) };
}

/** 400 when the person already has OOO on one of these days: one entry per day keeps the calendar readable. Entries
 * from their calendar (#358) don't count: they give way to what is typed in (applyCal). */
function overlap(con: Database, person: number, start: string, end: string, skip: number): Reply | null {
  const r = con.query('SELECT start, "end" FROM ooo WHERE person_id=? AND start<=? AND "end">=? AND id!=? AND source IS NULL LIMIT 1').get(person, end, start, skip) as { start: string; end: string } | null;
  return r ? err(400, `That overlaps time off already booked, ${r.start === r.end ? "" : `${monDay(r.start)} to `}${monDay(r.end)}, ${r.end.slice(0, 4)}`) : null;
}

/** 400 when, under "after" banking (#222), the entry would cover a federal holiday the person banked as worked: a
 * banked day was a full day worked, so time off on it would count twice. */
function overBanked(con: Database, person: number, start: string, end: string): Reply | null {
  return banking(con) === "after" && workedDays(con, person, start, end).size ? err(400, "Day was banked as worked; unmark it first") : null;
}

/** The sprints whose available SP an OOO change moved (#106), for the OOO tab's note: `before` taken with
 * availableIn() over the days the change touches, before it was made. */
function capacityMoved(con: Database, p: Person, from: string, to: string, before: ReturnType<typeof availableIn>): Dict[] {
  return [...availableIn(con, p, from, to)].flatMap(([id, a]) => {
    const was = before.get(id);
    return was && was.available_sp !== a.available_sp ? [{ sprint_id: id, sprint: a.sprint, planned_sp: a.planned_sp, auto: a.auto, from: was.available_sp, to: a.available_sp }] : [];
  });
}

/** The Holiday bank (#208) for the calendar: the banks in `year` that `me` may see (their own; a PM's or admin's, the
 * team shown), and from 1 November of this year, who still has Holiday days left to use by 31 December. */
function bankView(con: Database, me: Person, ps: Person[], year: number, day: string): Dict {
  const mine = ps.filter(x => x.id === me.id || can(me, "team", { team_id: x.team_id }));
  const thisYear = +day.slice(0, 4);
  const left = day.slice(5) >= "11-01" ? mine.map(x => bank(con, x, thisYear)).filter(x => x.left > 0) : [];
  return {
    year, default: defaultAllowance(con), banking: banking(con), can_set_default: me.role === "admin",
    people: mine.map(x => ({ ...bank(con, x, year), can_set: can(me, "team", { team_id: x.team_id }) && (x.role !== "admin" || me.role === "admin") })),
    reminder: left.length ? { year: thisYear, by: `${thisYear}-12-31`, people: left.map(x => ({ person_id: x.person_id, name: x.name, left: x.left })) } : null,
  };
}

/** The people whose rows the calendar shows: a team's members, or just `me` for someone with no team. */
function rows(con: Database, me: Person, team: number | null): Person[] {
  if (team === null) return [me];
  return con.query(`SELECT * FROM people WHERE team_id=? ORDER BY ${BY_NAME}`).all(team) as Person[];
}

/** Who's out (#206) in `ps` over the next ten working days from `day`: each person with whole days off (PTO and Holiday)
 * as stretches, today's absentees first, and the team's holidays in the window. Working days are the team's: a
 * federal holiday someone works isn't in the window. */
function outSoon(con: Database, ps: Person[], day: string): Dict {
  const work = workWindow(day, teamHolidays(con, day, isoDay(dayNum(day)! + 30))), to = work[work.length - 1]!;
  const ids = ps.map(x => x.id), rows = con.query(`SELECT * FROM ooo WHERE person_id IN (${ids.map(() => "?").join(",")}) AND start<=? AND "end">=?`).all(...ids, to, day) as OooRow[];
  const off = new Map<number, string[]>();
  for (const o of rows) for (const d of daysOf(con, o)) if (d.type !== "ooo") off.set(o.person_id, [...off.get(o.person_id) ?? [], d.day]);
  const people = ps.flatMap(x => { const s = spans(off.get(x.id) ?? [], work); return s.length ? [{ person_id: x.id, name: display(x), spans: s }] : [] });
  // Out today first, then by when they're next out, then by name (the order ps came in).
  people.sort((a, b) => Number(b.spans[0]!.start === day) - Number(a.spans[0]!.start === day) || a.spans[0]!.start.localeCompare(b.spans[0]!.start));
  const hol = [...new Set([day.slice(0, 4), to.slice(0, 4)])].flatMap(y => holidays(+y, overrides(con, `${y}-01-01`, `${y}-12-31`))).filter(h => h.date >= day && h.date <= to);
  return { from: work[0], to, people, holidays: hol };
}

/** /api/ooo. null for any other path. */
export function routeOoo(method: string, p: string[], q: Map<string, string>, b: Dict, con: Database, me: Person | null): Reply | null {
  if (p[0] !== "ooo") return null;
  if (!me) return err(404, "OOO needs a sign-in proxy (--trust-user-header)");
  if (p.length === 1 && method === "GET") {
    // Everyone sees their own team; an admin may ask for any team.
    const t = q.get("team");
    const team = t === undefined || t === "" ? me.team_id : Number(t);
    if (team !== null && !Number.isInteger(team)) return err(400, "team must be a team id");
    if (team !== me.team_id && !(team !== null && canSee(me, { team_id: team }))) return err(403, "You can only see your own team's calendar");
    const day = today(CFG.timezone);
    const from = dateArg(q.get("from") ?? day, "from"), to = dateArg(q.get("to") ?? q.get("from") ?? day, "to");
    if (typeof from !== "string") return from;
    if (typeof to !== "string") return to;
    if (to < from || dayNum(to)! - dayNum(from)! >= MAX_DAYS) return err(400, `from and to must be in order and at most ${MAX_DAYS} days apart`);
    // The Month view (#191) asks from the Sunday before the 1st, which can be in the year before: it names the year.
    const y = q.get("year") ?? from.slice(0, 4);
    if (!/^\d{4}$/.test(y)) return err(400, "year must be a four-digit year");
    const year = Number(y);
    const ps = rows(con, me, team), ids = ps.map(x => x.id), marks = ids.map(() => "?").join(",");
    const list = con.query(`SELECT * FROM ooo WHERE person_id IN (${marks}) AND start<=? AND "end">=? ORDER BY start, id`).all(...ids, to, from) as OooRow[];
    // "Out today" is about your own team, whichever team an admin is looking at.
    const own = team === me.team_id ? ids : rows(con, me, me.team_id).map(x => x.id), ownMarks = own.map(() => "?").join(",");
    // Out means a PTO or Holiday day today (#207): someone away for part of the day is still in.
    const out = new Set((con.query(`SELECT * FROM ooo WHERE person_id IN (${ownMarks}) AND start<=? AND "end">=?`).all(...own, day, day) as OooRow[])
      .filter(o => daysOf(con, o).some(d => d.day === day && d.type !== "ooo")).map(o => o.person_id)).size;
    // Who worked which federal holidays in the range (#208): working days for them, a plain cell on their row.
    const worked = ps.flatMap(x => [...workedDays(con, x.id, from, to)].map(d => ({ person_id: x.id, day: d })));
    // The federal holidays in the range from before someone started (#828): not booked as Holiday for them.
    const feds = [...new Set([from.slice(0, 4), to.slice(0, 4)])].flatMap(x => federal(con, +x)).map(h => h.date).filter(d => d >= from && d <= to);
    const before = ps.flatMap(x => { const j = joinedOf(con, x.id); return j ? feds.filter(d => d < j).map(d => ({ person_id: x.id, day: d })) : [] });
    return [{
      team_id: team, today: day, tz: CFG.timezone, from, to, out_today: out, out_soon: outSoon(con, own === ids ? ps : rows(con, me, me.team_id), day),
      people: ps.map(x => ({ id: x.id, name: display(x), role: x.role, can_edit: mayEdit(me, x) })),
      // Each entry's working days: weekends and the person's holidays (#104, #208) don't count.
      ooo: list.map(o => ({ ...oooJson(con, o), workdays: workdays(o.start, o.end, personHolidays(con, o.person_id, o.start, o.end)) })),
      worked, before_start: before, bank: bankView(con, me, ps, year, day), half_days: halfDays(con),
    }, 200];
  }
  if (p.length === 1 && method === "POST") {
    const pid = b.person_id ?? me.id;
    const person = typeof pid === "number" && Number.isInteger(pid) ? personById(con, pid) : null;
    if (!person) return err(404, "Person not found");
    if (!mayEdit(me, person)) return err(403, NOT_ALLOWED);
    const f = fields(con, b, null, person.id);
    if (Array.isArray(f)) return f;
    const clash = overlap(con, person.id, f.start, f.end, 0) ?? overBanked(con, person.id, f.start, f.end) ?? overBank(con, person, f.days, 0);
    if (clash) return clash;
    const ts = now(), before = availableIn(con, person, f.start, f.end);
    const id = Number(con.query('INSERT INTO ooo(person_id, start, "end", note, days, created_by, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(person.id, f.start, f.end, f.note, JSON.stringify(f.days), me.id, ts, ts).lastInsertRowid);
    const r = oooById(con, id)!;
    logTeamChange(con, me, "ooo", id, person.team_id, null, oooRec(con, r, person), ts);
    applyCal(con, person.id);
    return [{ ...oooJson(con, r), capacity: capacityMoved(con, person, f.start, f.end, before) }, 201];
  }
  if (p.length === 2 && p[1] === "out" && method === "GET") return ownersOut(con, me);
  if (p.length === 2 && p[1] === "worked" && (method === "POST" || method === "DELETE")) return worked(con, me, b, method === "POST");
  if (p.length !== 2) return err(404, "Unknown endpoint");
  const id = Number(p[1]);
  const r = Number.isInteger(id) ? oooById(con, id) : null;
  const person = r && personById(con, r.person_id);
  // Someone else's team's OOO is not there, as far as they can tell.
  if (!r || !person || !canSee(me, { team_id: person.team_id, person_id: person.id })) return err(404, "OOO not found");
  if (method !== "PATCH" && method !== "DELETE") return err(404, "Unknown endpoint");
  if (!mayEdit(me, person)) return err(403, NOT_ALLOWED);
  if (r.source) return err(400, "This came from a synced calendar: change it in that calendar, or its filters in Calendar sync");
  const conflict = stale(con, b, "ooo", r.rev, r.id, () => oooJson(con, r));
  if (conflict) return conflict;
  const ts = now();
  if (method === "DELETE") {
    const before = availableIn(con, person, r.start, r.end);
    con.query("DELETE FROM ooo WHERE id=?").run(r.id);
    logTeamChange(con, me, "ooo", r.id, person.team_id, oooRec(con, r, person), null, ts);
    applyCal(con, person.id);
    return [{ deleted: r.id, capacity: capacityMoved(con, person, r.start, r.end, before) }, 200];
  }
  const f = fields(con, b, r, person.id);
  if (Array.isArray(f)) return f;
  const lo = f.start < r.start ? f.start : r.start, hi = f.end > r.end ? f.end : r.end, before = availableIn(con, person, lo, hi);
  const was = daysOf(con, r), days = JSON.stringify(f.days);
  if (f.start !== r.start || f.end !== r.end || f.note !== r.note || days !== JSON.stringify(was)) {
    // Only Holiday days the entry didn't have already can run out the allowance.
    const had = new Set(was.filter(d => d.type === "holiday").map(d => d.day));
    const clash = overlap(con, person.id, f.start, f.end, r.id) ?? overBanked(con, person.id, f.start, f.end)
      ?? (f.days.some(d => d.type === "holiday" && !had.has(d.day)) ? overBank(con, person, f.days, r.id) : null);
    if (clash) return clash;
    con.query('UPDATE ooo SET start=?, "end"=?, note=?, days=?, halves=?, updated=?, rev=rev+1 WHERE id=?').run(f.start, f.end, f.note, days, JSON.stringify([...halvesOf(con, r)]), ts, r.id);
    logTeamChange(con, me, "ooo", r.id, person.team_id, oooRec(con, r, person), oooRec(con, oooById(con, r.id)!, person), ts);
    applyCal(con, person.id);
  }
  return [{ ...oooJson(con, oooById(con, r.id)!), capacity: capacityMoved(con, person, lo, hi, before) }, 200];
}

/** POST /api/ooo/worked {person_id, day}: the person worked that federal holiday (#208); it becomes a working day for
 * them and goes back in their bank. DELETE takes it back ("took this day off after all"), which books it again, refused
 * when their bank has no room. The person, their PM or an admin; logged with who and when. */
function worked(con: Database, me: Person, b: Dict, on: boolean): Reply {
  const pid = b.person_id ?? me.id;
  const person = typeof pid === "number" && Number.isInteger(pid) ? personById(con, pid) : null;
  if (!person) return err(404, "Person not found");
  if (!mayEdit(me, person)) return err(403, NOT_ALLOWED);
  const day = dateArg(b.day, "day");
  if (typeof day !== "string") return day;
  const h = federal(con, +day.slice(0, 4)).find(x => x.date === day);
  if (!h) return err(400, "That day isn't a federal holiday");
  // A day before their start date isn't in their bank (#585), so there is nothing to put back (#828).
  if (on && day < (joinedOf(con, person.id) ?? "")) return err(400, `${h.name} is before ${display(person)}'s start date, so it isn't one of their Holiday days`);
  // The banking rule (#222) limits marking a day worked; taking one back is always allowed.
  const mode = banking(con);
  if (on && mode === "off") return err(400, `Federal holidays can't be banked on this server, so ${h.name} can't be marked worked.`);
  if (on && mode === "after" && day >= today(CFG.timezone)) return err(400, `${h.name} can be marked worked once it has passed: only a full day worked goes back in the bank.`);
  if (on && mode === "after" && con.query('SELECT 1 FROM ooo WHERE person_id=? AND start<=? AND "end">=?').get(person.id, day, day))
    return err(400, `${display(person)} had time off on ${h.name}, so it wasn't a full day worked and can't go back in the bank.`);
  // Inside an entry the day takes the entry's types; marking it either way would quietly change them.
  if (con.query('SELECT 1 FROM ooo WHERE person_id=? AND start<=? AND "end">=?').get(person.id, day, day)) return err(400, `${display(person)} has time off covering ${h.name}. Change the time off first.`);
  const was = !!con.query("SELECT 1 FROM holiday_worked WHERE person_id=? AND day=?").get(person.id, day);
  if (was === on) return err(400, on ? `${display(person)} already worked ${h.name}` : `${display(person)} has ${h.name} off already`);
  // With banking off the day already counts as booked, so taking the mark back uses nothing.
  if (!on && mode !== "off") {
    const bk = bank(con, person, +day.slice(0, 4));
    if (!bk.left) return err(400, `${bk.name} has no Holiday days left in ${bk.year} (${bk.federal.length} federal + ${bk.floating} floating used), so ${h.name} can't be booked again. Take a Holiday off another day first.`);
  }
  const ts = now(), before = availableIn(con, person, day, day);
  if (on) con.query("INSERT INTO holiday_worked(person_id, day, by, ts) VALUES (?, ?, ?, ?)").run(person.id, day, me.id, ts);
  else con.query("DELETE FROM holiday_worked WHERE person_id=? AND day=?").run(person.id, day);
  const rec = { person_id: person.id, name: display(person), team_id: person.team_id, day, holiday: h.name };
  logTeamChange(con, me, "holiday_worked", `${person.id}:${day}`, person.team_id, on ? null : rec, on ? rec : null, ts);
  return [{ ...bank(con, person, +day.slice(0, 4)), worked: on, capacity: capacityMoved(con, person, day, day, before) }, 200];
}

/** GET /api/ooo/out (#200): what the page needs to flag tasks whose owner is out. on: the Calendar's "Flag tasks whose
 * owner is out" option; the people `me` may see, by name and sign-in id, for matching owners; each one's runs of days
 * out (PTO or Holiday) from today for a year; and the current sprint of `me`'s team, for tasks without dates. */
function ownersOut(con: Database, me: Person): Reply {
  const day = today(CFG.timezone), on = optionOn(con, "calendar", "owner_out");
  if (!on) return [{ on, today: day, sprint: null, people: [], out: [] }, 200];
  const ps = (con.query(`SELECT * FROM people ORDER BY ${BY_NAME}`).all() as Person[]).filter(x => canSee(me, { team_id: x.team_id, person_id: x.id }));
  const ids = ps.map(x => x.id), to = isoDay(dayNum(day)! + MAX_DAYS - 1);
  const list = ids.length ? con.query(`SELECT * FROM ooo WHERE person_id IN (${ids.map(() => "?").join(",")}) AND start<=? AND "end">=? ORDER BY start, id`).all(...ids, to, day) as OooRow[] : [];
  const cur = me.team_id === null ? undefined : (con.query("SELECT * FROM sprints WHERE team_id=? ORDER BY start").all(me.team_id) as SprintRow[]).find(s => sprintState(con, s) === "active");
  // Active past its end (#745), it runs until today at least: its undated tasks are still being worked on.
  const sprint = cur ? { name: cur.name, start: cur.start, end: cur.end < day ? day : cur.end } : null;
  return [{
    on, today: day, sprint,
    people: ps.map(x => ({ id: x.id, name: display(x), login: x.login })),
    out: list.flatMap(o => outRuns(o.person_id, daysOf(con, o))).filter(r => r.end >= day),
  }, 200];
}
