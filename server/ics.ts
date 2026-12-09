// A small iCalendar (RFC 5545) reader for calendar sync (#358): just enough of an .ics feed to find someone's days
// away. Events become days in the server's time zone: an all-day event its dates, a timed one the days it touches,
// with its times when it starts and ends on one day. Repeats: DAILY and WEEKLY (INTERVAL, COUNT, UNTIL, BYDAY of plain
// weekdays) with EXDATE and moved or cancelled single occurrences (RECURRENCE-ID); any other rule skips the event
// with a warning. Only occurrences that touch the window [from, to] come back.
import { dayNum, isoDay, isTimeZone, weekday } from "../shared/dates";
import { zoneOffset } from "./feed";

export interface IcsEvent {
  /** The event's UID; an occurrence of a repeating event adds "/" and its date. */
  uid: string;
  summary: string;
  /** First and last day, both included, in the server's time zone. */
  start: string;
  end: string;
  allDay: boolean;
  /** Free time (TRANSP:TRANSPARENT). */
  free: boolean;
  /** A timed event that starts and ends on one day: its times there (HH:MM). */
  from?: string;
  to?: string;
}

export interface IcsResult { events: IcsEvent[]; warnings: string[] }

/** Most occurrences one feed may give, and most a single repeat rule is walked for. */
const MAX_EVENTS = 5000, MAX_STEPS = 20000;
const UID_MAX = 200, SUMMARY_MAX = 200;

// Windows zone names Outlook and Exchange write in TZID, for the zones people use most.
const WINDOWS_TZ: Record<string, string> = {
  "Eastern Standard Time": "America/New_York", "Central Standard Time": "America/Chicago",
  "Mountain Standard Time": "America/Denver", "US Mountain Standard Time": "America/Phoenix",
  "Pacific Standard Time": "America/Los_Angeles", "Alaskan Standard Time": "America/Anchorage",
  "Hawaiian Standard Time": "Pacific/Honolulu", "GMT Standard Time": "Europe/London",
  "W. Europe Standard Time": "Europe/Berlin", "Romance Standard Time": "Europe/Paris",
  "Central Europe Standard Time": "Europe/Budapest", "Central European Standard Time": "Europe/Warsaw",
  "India Standard Time": "Asia/Kolkata", "Tokyo Standard Time": "Asia/Tokyo",
  "AUS Eastern Standard Time": "Australia/Sydney", "UTC": "UTC", "Coordinated Universal Time": "UTC",
};

interface Prop { name: string; params: Record<string, string>; value: string }

/** Unfold (a line break followed by a space or tab continues the line) and split into content lines. */
export function unfold(text: string): string[] {
  return text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n").filter(l => l.length);
}

/** NAME;P=V;P2="a:b":value. Parameter values may be quoted; the value starts at the first colon outside quotes. */
export function prop(line: string): Prop | null {
  let i = 0, q = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') q = !q;
    else if (c === ":" && !q) break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i), value = line.slice(i + 1);
  const parts: string[] = [];
  let cur = "";
  q = false;
  for (const c of head) {
    if (c === '"') q = !q;
    if (c === ";" && !q) { parts.push(cur); cur = "" } else cur += c;
  }
  parts.push(cur);
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: parts[0]!.toUpperCase(), params, value };
}

/** TEXT values: \n, \N, \\, \; and \, unescaped. */
const text = (v: string) => v.replace(/\\([nN\\;,])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));

/** A DATE or DATE-TIME as its wall-clock parts and zone: "utc", an IANA name, or "" (floating: the server's). */
interface Stamp { day: string; time: string | null; sec: number; zone: string }

const DATE_RE = /^(\d{4})(\d{2})(\d{2})$/, DT_RE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/;

function stamp(v: string, params: Record<string, string>, warn: (s: string) => void): Stamp | null {
  v = v.trim();
  let m = DATE_RE.exec(v);
  if (m) {
    const day = `${m[1]}-${m[2]}-${m[3]}`;
    return dayNum(day) === null ? null : { day, time: null, sec: 0, zone: "" };
  }
  m = DT_RE.exec(v);
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  if (dayNum(day) === null || +m[4]! > 23 || +m[5]! > 59) return null;
  let zone = m[7] ? "utc" : "";
  const tzid = params.TZID?.replace(/^\/+/, "");
  if (!zone && tzid) {
    const z = WINDOWS_TZ[tzid] ?? tzid;
    if (isTimeZone(z)) zone = z;
    else warn(`The time zone "${tzid.slice(0, 60)}" isn't known here; its times were read in the server's time zone`);
  }
  return { day, time: `${m[4]}:${m[5]}`, sec: +m[6]!, zone };
}

/** The instant of a timed stamp, in ms. */
function instant(s: Stamp, tz: string): number {
  const wall = dayNum(s.day)! * 86400000 + (+s.time!.slice(0, 2) * 60 + +s.time!.slice(3)) * 60000 + s.sec * 1000;
  if (s.zone === "utc") return wall;
  const z = s.zone || tz;
  let ms = wall - zoneOffset(wall, z) * 60000;
  ms = wall - zoneOffset(ms, z) * 60000;
  return ms;
}

/** An instant as day and HH:MM in `tz`. */
function wall(ms: number, tz: string): { day: string; time: string } {
  const local = new Date(ms + zoneOffset(ms, tz) * 60000).toISOString();
  return { day: local.slice(0, 10), time: local.slice(11, 16) };
}

const DUR_RE = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

/** A DURATION in ms, or null. */
function duration(v: string): number | null {
  const m = DUR_RE.exec(v.trim());
  if (!m || v.trim() === "P" || v.trim().endsWith("T")) return null;
  const n = (i: number) => +(m[i] ?? 0);
  const ms = ((n(2) * 7 + n(3)) * 86400 + n(4) * 3600 + n(5) * 60 + n(6)) * 1000;
  return m[1] === "-" ? -ms : ms;
}

interface Raw {
  uid: string; summary: string; start: Stamp | null; end: Stamp | null; dur: number | null; free: boolean;
  cancelled: boolean; rrule: string | null; exdates: Stamp[]; recurId: Stamp | null; rdate: boolean;
}

const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

interface Rule { freq: "DAILY" | "WEEKLY"; interval: number; count: number | null; until: Stamp | null; byday: number[] | null }

/** The repeat rule, or why it isn't supported. */
function rule(v: string, warn: (s: string) => void): Rule | string {
  const parts = new Map<string, string>();
  for (const kv of v.split(";")) {
    const eq = kv.indexOf("=");
    if (eq > 0) parts.set(kv.slice(0, eq).toUpperCase(), kv.slice(eq + 1).toUpperCase());
  }
  const freq = parts.get("FREQ");
  if (freq !== "DAILY" && freq !== "WEEKLY") return `it repeats ${freq ? freq.toLowerCase() : "by a rule with no frequency"}`;
  for (const k of parts.keys()) {
    if (!["FREQ", "INTERVAL", "COUNT", "UNTIL", "WKST", "BYDAY"].includes(k)) return `its repeat rule uses ${k}`;
  }
  const interval = parts.has("INTERVAL") ? Number(parts.get("INTERVAL")) : 1;
  if (!Number.isInteger(interval) || interval < 1) return "its repeat rule has a bad INTERVAL";
  const count = parts.has("COUNT") ? Number(parts.get("COUNT")) : null;
  if (count !== null && (!Number.isInteger(count) || count < 1)) return "its repeat rule has a bad COUNT";
  let until: Stamp | null = null;
  if (parts.has("UNTIL")) {
    until = stamp(parts.get("UNTIL")!, {}, warn);
    if (!until) return "its repeat rule has a bad UNTIL";
  }
  let byday: number[] | null = null;
  if (parts.has("BYDAY")) {
    const ds = parts.get("BYDAY")!.split(",").map(d => DAYS.indexOf(d));
    if (freq !== "WEEKLY" || ds.some(d => d < 0)) return "its repeat rule picks days a way that isn't supported";
    byday = [...new Set(ds)].sort((a, b) => a - b);
  }
  return { freq, interval, count, until, byday };
}

/** Read the VEVENTs of `textIn` and return their occurrences that touch [from, to], in time zone `tz`. */
export function parseIcs(textIn: string, opts: { tz: string; from: string; to: string }): IcsResult {
  const warnings: string[] = [], seenWarn = new Set<string>();
  const warn = (s: string) => { if (!seenWarn.has(s) && warnings.length < 50) { seenWarn.add(s); warnings.push(s) } };
  const raws: Raw[] = [];
  let cur: Raw | null = null, depth = 0;
  let sawCalendar = false;
  for (const line of unfold(textIn)) {
    const p = prop(line);
    if (!p) continue;
    if (p.name === "BEGIN") {
      const what = p.value.trim().toUpperCase();
      if (what === "VCALENDAR") sawCalendar = true;
      if (cur) depth++;
      else if (what === "VEVENT") {
        cur = { uid: "", summary: "", start: null, end: null, dur: null, free: false, cancelled: false, rrule: null, exdates: [], recurId: null, rdate: false };
        depth = 0;
      }
      continue;
    }
    if (p.name === "END") {
      if (cur && depth > 0) depth--;
      else if (cur && p.value.trim().toUpperCase() === "VEVENT") { raws.push(cur); cur = null }
      continue;
    }
    if (!cur || depth > 0) continue; // VALARM and the like inside an event
    switch (p.name) {
      case "UID": cur.uid = p.value.trim().slice(0, UID_MAX); break;
      case "SUMMARY": cur.summary = text(p.value).trim().slice(0, SUMMARY_MAX); break;
      case "DTSTART": cur.start = stamp(p.value, p.params, warn); break;
      case "DTEND": cur.end = stamp(p.value, p.params, warn); break;
      case "DURATION": cur.dur = duration(p.value); break;
      case "TRANSP": cur.free = p.value.trim().toUpperCase() === "TRANSPARENT"; break;
      case "STATUS": cur.cancelled = p.value.trim().toUpperCase() === "CANCELLED"; break;
      case "RRULE": cur.rrule = p.value.trim(); break;
      case "RDATE": cur.rdate = true; break;
      case "EXDATE":
        for (const v of p.value.split(",")) { const s = stamp(v, p.params, warn); if (s) cur.exdates.push(s) }
        break;
      case "RECURRENCE-ID": cur.recurId = stamp(p.value, p.params, warn); break;
    }
  }
  if (!sawCalendar) throw new Error("not a calendar");
  // Moved or cancelled occurrences: their original dates leave the series, by its own UID.
  const moved = new Map<string, Set<string>>();
  for (const r of raws) {
    if (!r.recurId || !r.uid) continue;
    if (!moved.has(r.uid)) moved.set(r.uid, new Set());
    moved.get(r.uid)!.add(dayIn(r.recurId, r.start, opts.tz));
  }
  const out: IcsEvent[] = [];
  const name = (r: Raw) => (r.summary ? `"${r.summary.slice(0, 60)}"` : "An event with no title");
  for (const r of raws) {
    if (r.cancelled || !r.start) continue;
    if (out.length >= MAX_EVENTS) { warn(`The calendar has more than ${MAX_EVENTS} events in range; the rest were left out`); break }
    const uid = r.uid || `${r.start.day}:${r.summary}`.slice(0, UID_MAX);
    const span = spanOf(r, opts.tz);
    if (span === null) { warn(`Skipped ${name(r)}: its end is before its start`); continue }
    if (r.recurId) {
      add(out, r, `${uid}/${dayIn(r.recurId, r.start, opts.tz)}`, r.start, span, opts);
      continue;
    }
    if (!r.rrule) { add(out, r, uid, r.start, span, opts); continue }
    const ru = rule(r.rrule, warn);
    if (typeof ru === "string") { warn(`Skipped ${name(r)}: ${ru}, which calendar sync doesn't read`); continue }
    if (r.rdate) warn(`${name(r)} has extra dates (RDATE); only its repeat rule was read`);
    const skip = new Set([...r.exdates.map(x => dayIn(x, r.start, opts.tz)), ...(moved.get(r.uid) ?? [])]);
    // Days one occurrence can reach back from its start, so the walk may begin just before the window.
    const back = r.start.time === null ? span : Math.ceil(span / 86400000) + 1;
    for (const d of occurrences(r.start, ru, opts.tz, dayNum(opts.from)! - back, opts.to)) {
      if (skip.has(d)) continue;
      if (out.length >= MAX_EVENTS) break;
      add(out, r, `${uid}/${d}`.slice(0, UID_MAX + 11), { ...r.start, day: d }, span, opts);
    }
  }
  return { events: out, warnings };
}

/** The date of a stamp as the event's own start reads it: a timed EXDATE in UTC lands on the start's wall date. */
function dayIn(s: Stamp, start: Stamp | null, tz: string): string {
  if (s.time === null || !start || start.time === null) return s.day;
  const target = start.zone === "utc" ? "UTC" : start.zone || tz;
  return s.zone === (start.zone || "") ? s.day : wall(instant(s, tz), target).day;
}

/** How long each occurrence lasts: days for an all-day event, ms for a timed one; null when it ends before it starts. */
function spanOf(r: Raw, tz: string): number | null {
  const s = r.start!;
  if (s.time === null) {
    if (r.end) {
      const n = dayNum(r.end.day)! - dayNum(s.day)!;
      return n < 0 ? null : Math.max(1, n);
    }
    if (r.dur !== null) return r.dur < 0 ? null : Math.max(1, Math.round(r.dur / 86400000));
    return 1;
  }
  if (r.end) {
    if (r.end.time === null) return null;
    const ms = instant(r.end, tz) - instant(s, tz);
    return ms < 0 ? null : ms;
  }
  if (r.dur !== null) return r.dur < 0 ? null : r.dur;
  return 0;
}

/** The start dates (wall dates in the event's zone) of a repeating event from about day `lo` up to `to` plus a little.
 * A series that began long before `lo` jumps there, counting the occurrences it skips against COUNT. */
function* occurrences(start: Stamp, ru: Rule, tz: string, lo: number, to: string): Generator<string> {
  const first = dayNum(start.day)!, last = dayNum(to)! + 1;
  // UNTIL: a date includes that day; a date-time includes occurrences that start by then.
  const u = ru.until, untilDay = u && u.time === null ? dayNum(u.day)! : null, untilMs = u && u.time !== null ? instant(u, tz) : null;
  const past = (d: number) => untilDay !== null ? d > untilDay
    : untilMs === null ? false
    : start.time === null ? d > dayNum(wall(untilMs, tz).day)! : instant({ ...start, day: isoDay(d) }, tz) > untilMs;
  let n = 0;
  const emit = (d: number) => (ru.count !== null && n >= ru.count) || past(d) || d > last ? false : (n++, true);
  if (ru.freq === "DAILY" || !ru.byday) {
    const step = ru.freq === "DAILY" ? ru.interval : ru.interval * 7;
    const k = lo > first ? Math.floor((lo - first) / step) : 0;
    n += k;
    for (let d = first + k * step, i = 0; i < MAX_STEPS; d += step, i++) {
      if (!emit(d)) return;
      yield isoDay(d);
    }
    return;
  }
  // WEEKLY with BYDAY: weeks start on Monday (WKST is MO in practice; another WKST only matters with INTERVAL > 1).
  const monday = first - weekday(first), weekStep = 7 * ru.interval;
  const w0 = lo > monday ? Math.floor((lo - monday) / weekStep) : 0;
  if (w0 > 0) n += ru.byday.filter(wd => monday + wd >= first).length + (w0 - 1) * ru.byday.length;
  for (let w = w0; w < w0 + MAX_STEPS; w++) {
    const base = monday + w * weekStep;
    for (const wd of ru.byday) {
      const d = base + wd;
      if (d < first) continue;
      if (!emit(d)) return;
      yield isoDay(d);
    }
  }
}

/** Push one occurrence starting at `s` if it touches the window. */
function add(out: IcsEvent[], r: Raw, uid: string, s: Stamp, span: number, opts: { tz: string; from: string; to: string }): void {
  let ev: IcsEvent;
  if (s.time === null) {
    ev = { uid, summary: r.summary, start: s.day, end: isoDay(dayNum(s.day)! + span - 1), allDay: true, free: r.free };
  } else {
    const a = instant(s, opts.tz), b = a + span;
    const wa = wall(a, opts.tz), wb = wall(b, opts.tz);
    // An end at midnight belongs to the day before; a zero-length event stays on its day.
    let endDay = wb.day;
    if (span > 0 && wb.time === "00:00") endDay = isoDay(dayNum(wb.day)! - 1);
    ev = { uid, summary: r.summary, start: wa.day, end: endDay < wa.day ? wa.day : endDay, allDay: false, free: r.free };
    if (ev.start === ev.end) { ev.from = wa.time; ev.to = wb.day === wa.day ? wb.time : "24:00" }
  }
  if (ev.end < opts.from || ev.start > opts.to) return;
  // Clipped to the window, so an event that runs for years (an end in 9999) stays a year at most.
  if (ev.start < opts.from || ev.end > opts.to) {
    ev = { uid, summary: ev.summary, start: ev.start < opts.from ? opts.from : ev.start, end: ev.end > opts.to ? opts.to : ev.end, allDay: ev.allDay, free: ev.free };
  }
  out.push(ev);
}
