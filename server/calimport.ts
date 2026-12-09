// Calendar sync (#358), the local half: each person's filters and the events their last good sync kept (cal_feeds), and
// turning those events into their OOO entries. Imported entries have ooo.source "calendar" and the event's UID; they
// fill only days nobody typed in by hand (and that are no holiday worked), so a day is never counted twice and an
// entry typed in by hand is never touched. applyCal() runs after each sync and after every hand-typed change.
import type { Database } from "bun:sqlite";
import { dayNum, isoDay } from "../shared/dates";
import { fullDay, minTime, timeMin, workingDays, type DaySpec } from "../shared/timeoff";
import { logTeamChange } from "./changes";
import { personHolidays, workedDays } from "./holidays";
import { display, personById } from "./people";
import { now, type Dict } from "./compat";
import type { IcsEvent } from "./ics";

export const CAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS cal_feeds(
  person_id INTEGER PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  filters TEXT, events TEXT, ts REAL, error TEXT, error_ts REAL, warnings TEXT);
`;

export const CAL_SOURCE = "calendar";
/** The most days one event may fill: the sync window is 30 days back and a year ahead. */
const MAX_EVENT_DAYS = 400;

export interface CalFilters { keywords: string; all_day_only: boolean; include_free: boolean }
export const CAL_DEFAULTS: CalFilters = { keywords: "OOO, PTO, vacation, out of office, leave", all_day_only: false, include_free: true };

export interface CalRow { person_id: number; filters: string | null; events: string | null; ts: number | null; error: string | null; error_ts: number | null; warnings: string | null }

export const calRow = (con: Database, person: number) => con.query("SELECT * FROM cal_feeds WHERE person_id=?").get(person) as CalRow | null;

export function filtersOf(r: CalRow | null): CalFilters {
  const f = r?.filters ? JSON.parse(r.filters) as Partial<CalFilters> : {};
  return { ...CAL_DEFAULTS, ...f };
}

/** The keywords as a list: commas separate them, case and surrounding spaces don't matter. */
export const keywordList = (s: string) => s.split(",").map(k => k.trim()).filter(k => k);

/** Whether an event passes the filters. A keyword matches whole words of the title, so "PTO" doesn't match "laptop";
 * no keywords keeps every event. */
export function keep(ev: IcsEvent, f: CalFilters): boolean {
  if (f.all_day_only && !ev.allDay) return false;
  if (!f.include_free && ev.free) return false;
  const kws = keywordList(f.keywords.toLowerCase());
  if (!kws.length) return true;
  const title = ev.summary.toLowerCase();
  return kws.some(k => new RegExp(`(?<![\\p{L}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(title));
}

interface Want { uid: string; start: string; end: string; note: string; days: DaySpec[] }
interface Imported { id: number; uid: string; start: string; end: string; note: string; days: string | null; rev: number }

/** An event's days, as OOO on one day when it is a part of one, else PTO on each working day. */
function daysFor(ev: IcsEvent, work: string[]): DaySpec[] {
  if (ev.from && ev.to && !fullDay(ev.from, ev.to) && work.length === 1) {
    // Times in 15-minute steps, widened to cover the event.
    const a = Math.floor(timeMin(ev.from)! / 15) * 15, b = Math.min(24 * 60, Math.ceil((timeMin(ev.to) ?? 24 * 60) / 15) * 15);
    if (a < b && a < 24 * 60) return [{ day: work[0]!, type: "ooo", from: minTime(a), to: minTime(b) }];
  }
  return work.map(day => ({ day, type: "pto" }));
}

/** The entries `events` should make for `person`: each event's days that are still free, in runs. */
function wanted(con: Database, person: number, events: IcsEvent[]): Want[] {
  if (!events.length) return [];
  const lo = events.reduce((m, e) => (e.start < m ? e.start : m), events[0]!.start);
  const hi = isoDay(events.reduce((m, e) => Math.max(m, Math.min(dayNum(e.end)!, dayNum(e.start)! + MAX_EVENT_DAYS)), 0));
  const taken = new Set<number>(), hol = personHolidays(con, person, lo, hi);
  const hand = con.query('SELECT start, "end" FROM ooo WHERE person_id=? AND source IS NULL AND start<=? AND "end">=?').all(person, hi, lo) as { start: string; end: string }[];
  for (const h of hand) for (let d = dayNum(h.start)!; d <= dayNum(h.end)!; d++) taken.add(d);
  for (const d of workedDays(con, person, lo, hi)) taken.add(dayNum(d)!);
  const out: Want[] = [];
  const sorted = [...events].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.uid < b.uid ? -1 : 1));
  for (const ev of sorted) {
    // A backstop for events stored before the parser clipped them to its window.
    const a = dayNum(ev.start)!, b = Math.min(dayNum(ev.end)!, a + MAX_EVENT_DAYS);
    let run: number[] = [];
    const flush = () => {
      if (!run.length) return;
      const work = workingDays(isoDay(run[0]!), isoDay(run[run.length - 1]!), hol);
      run = [];
      if (!work.length) return;
      out.push({ uid: ev.uid, start: work[0]!, end: work[work.length - 1]!, note: ev.summary, days: daysFor(ev, work) });
      for (let d = dayNum(work[0]!)!; d <= dayNum(work[work.length - 1]!)!; d++) taken.add(d);
    };
    for (let d = a; d <= b; d++) {
      if (taken.has(d)) flush();
      else run.push(d);
    }
    flush();
  }
  return out;
}

/** Make `person`'s imported entries match their last synced events: unchanged ones stay, changed ones are updated,
 * the rest added or deleted, each logged as the server's change. */
export function applyCal(con: Database, person: number): void {
  const p = personById(con, person);
  if (!p) return;
  const r = calRow(con, person);
  // The whole feed is stored, so a filter change applies at once, without a sync.
  const f = filtersOf(r), events = (r?.events ? JSON.parse(r.events) as IcsEvent[] : []).filter(e => keep(e, f));
  const want = wanted(con, person, events);
  const have = con.query('SELECT id, uid, start, "end", note, days, rev FROM ooo WHERE person_id=? AND source=?').all(person, CAL_SOURCE) as Imported[];
  const key = (x: { uid: string; start: string; end: string }) => `${x.uid}\n${x.start}\n${x.end}`;
  const byKey = new Map(have.map(h => [key(h), h]));
  const ts = now();
  const rec = (x: { id: number; start: string; end: string; note: string; days: DaySpec[]; rev: number }): Dict =>
    ({ id: x.id, person_id: p.id, name: display(p), team_id: p.team_id, start: x.start, end: x.end, note: x.note, days: x.days, rev: x.rev, source: CAL_SOURCE });
  const parse = (h: Imported) => (h.days ? JSON.parse(h.days) as DaySpec[] : []);
  for (const w of want) {
    const h = byKey.get(key(w)), days = JSON.stringify(w.days);
    if (h) {
      byKey.delete(key(w));
      if (h.note === w.note && h.days === days) continue;
      con.query("UPDATE ooo SET note=?, days=?, updated=?, rev=rev+1 WHERE id=?").run(w.note, days, ts, h.id);
      logTeamChange(con, null, "ooo", h.id, p.team_id, rec({ ...h, days: parse(h) }), rec({ ...w, id: h.id, rev: h.rev + 1 }), ts);
      continue;
    }
    const id = Number(con.query('INSERT INTO ooo(person_id, start, "end", note, days, source, uid, created_by, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)')
      .run(person, w.start, w.end, w.note, days, CAL_SOURCE, w.uid, ts, ts).lastInsertRowid);
    logTeamChange(con, null, "ooo", id, p.team_id, null, rec({ ...w, id, rev: 1 }), ts);
  }
  for (const h of byKey.values()) {
    con.query("DELETE FROM ooo WHERE id=?").run(h.id);
    logTeamChange(con, null, "ooo", h.id, p.team_id, rec({ ...h, days: parse(h) }), null, ts);
  }
}
