// The calendar feed (#205): an iCalendar (RFC 5545) file of the team's time off and holidays that Outlook or another
// calendar app subscribes to. Calendar apps can't sign in through the proxy, so the feed at /feed/<token>.ics is the one
// path that authenticates by a secret in its address instead of the proxy's header (docs/HOSTING.md has the proxy
// rule). Each person has at most one token; making a new one revokes the old. The feed shows what that person's
// Calendar shows: their own team, or just themselves without one. PTO and Holiday days are all-day events, part-day
// OOO timed events at its times in the server's time zone, written in UTC so every app reads them the same way.
import type { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { dayNum, holidays, isoDay, today } from "../shared/dates";
import { hoursOf, type DaySpec } from "../shared/timeoff";
import type { Person } from "./access";
import { CFG, signinOn } from "./config";
import { moduleOn } from "./modules";
import { overrides } from "./holidays";
import { daysOf, type OooRow } from "./ooo";
import { BY_NAME, display } from "./people";
import { now } from "./compat";
import { err, type Reply } from "./routes";

// `token` holds the token's SHA-256 (hex), so a copy of the database doesn't give anyone a working feed address.
export const FEED_SCHEMA = `
CREATE TABLE IF NOT EXISTS feed_tokens(
  person_id INTEGER PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE, created REAL NOT NULL);
`;

const sha = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");

/** Tokens stored as they were before they were hashed become their hash, so their addresses keep working. */
export function hashOldTokens(con: Database): void {
  const old = con.query("SELECT person_id, token FROM feed_tokens WHERE length(token)=32").all() as { person_id: number; token: string }[];
  for (const r of old) con.query("UPDATE feed_tokens SET token=? WHERE person_id=?").run(sha(r.token), r.person_id);
}

/** How far back and ahead the feed reaches, in days. */
const BACK = 90, AHEAD = 366;
const TOKEN = /^[A-Za-z0-9_-]{32}$/;

const createdOf = (con: Database, person: number) =>
  (con.query("SELECT created FROM feed_tokens WHERE person_id=?").get(person) as { created: number } | null)?.created ?? null;

/** /api/feed: GET whether you have a feed address `{on, created, path: null}` (only its hash is kept, so it can't be
 * shown again), POST a new one, the only time `path` is given (the old one stops working), DELETE turns it off. Only
 * your own. null for any other path. */
export function routeFeed(method: string, p: string[], con: Database, me: Person | null): Reply | null {
  if (p[0] !== "feed") return null;
  if (!me) return err(404, "The calendar feed needs a sign-in proxy (--trust-user-header)");
  if (p.length !== 1) return err(404, "Unknown endpoint");
  if (method === "GET") { const c = createdOf(con, me.id); return [{ on: c !== null, created: c, path: null }, 200] }
  if (method === "POST") {
    const token = randomBytes(24).toString("base64url");
    con.query("INSERT INTO feed_tokens(person_id, token, created) VALUES (?, ?, ?) ON CONFLICT(person_id) DO UPDATE SET token=excluded.token, created=excluded.created")
      .run(me.id, sha(token), now());
    return [{ on: true, created: createdOf(con, me.id), path: `/feed/${token}.ics` }, 200];
  }
  if (method === "DELETE") {
    con.query("DELETE FROM feed_tokens WHERE person_id=?").run(me.id);
    return [{ on: false, created: null, path: null }, 200];
  }
  return err(404, "Unknown endpoint");
}

/** The feed's text for GET /feed/<file>, or null for 404: no sign-in proxy, a token nobody has, or the Calendar off. */
export function feedFor(con: Database, file: string): string | null {
  if (!signinOn() || !file.endsWith(".ics")) return null;
  const token = file.slice(0, -4);
  if (!TOKEN.test(token) || !moduleOn(con, "calendar")) return null;
  const me = con.query("SELECT people.* FROM feed_tokens JOIN people ON people.id=feed_tokens.person_id WHERE token=?").get(sha(token)) as Person | null;
  return me ? ics(con, me, today(CFG.timezone)) : null;
}

/** Minutes the zone is ahead of UTC at instant `ms`. */
export function zoneOffset(ms: number, tz: string): number {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(ms));
  const n = (t: string) => +p.find(x => x.type === t)!.value;
  return (Date.UTC(n("year"), n("month") - 1, n("day"), n("hour") % 24, n("minute")) - ms) / 60000;
}

/** Wall-clock `hhmm` on `day` in `tz` as an instant (ms). Twice round, so a time next to a clock change lands right. */
export function wallToUtc(day: string, hhmm: string, tz: string): number {
  const wall = dayNum(day)! * 86400000 + (+hhmm.slice(0, 2) * 60 + +hhmm.slice(3)) * 60000;
  let ms = wall - zoneOffset(wall, tz) * 60000;
  ms = wall - zoneOffset(ms, tz) * 60000;
  return ms;
}

const utcStamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateVal = (day: string) => day.replace(/-/g, "");
const next = (day: string) => isoDay(dayNum(day)! + 1);
/** TEXT escaping (RFC 5545 3.3.11). A lone CR is a line break too, and other control characters aren't allowed in
 * TEXT, so they go: left raw, a CR ends the content line early and Outlook rejects the whole feed. */
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n?|\n/g, "\\n").replace(/[\x00-\x08\x0a-\x1f\x7f]/g, "");

/** A content line folded at 75 octets (3.1), never inside a UTF-8 sequence. */
function fold(line: string): string {
  const enc = new TextEncoder(), out: string[] = [];
  let cur = "", size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; size = 0 }
    cur += ch; size += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** The runs of one entry's days to show as one event each: consecutive working days of the same whole-day type join
 * (a weekend between them included); each part-day OOO is its own. */
function runs(days: readonly DaySpec[]): DaySpec[][] {
  const out: DaySpec[][] = [];
  for (const d of days) {
    const last = out[out.length - 1], prev = last?.[last.length - 1];
    if (prev && d.type !== "ooo" && prev.type === d.type) last.push(d);
    else out.push([d]);
  }
  return out;
}

const TYPE = { pto: "PTO", holiday: "Holiday", ooo: "OOO" } as const;

/** `me`'s feed: their team's time off from BACK days ago to AHEAD days on, and the team's holidays. */
function ics(con: Database, me: Person, day: string): string {
  const from = isoDay(dayNum(day)! - BACK), to = isoDay(dayNum(day)! + AHEAD);
  const ps = me.team_id === null ? [me] : con.query(`SELECT * FROM people WHERE team_id=? ORDER BY ${BY_NAME}`).all(me.team_id) as Person[];
  const names = new Map(ps.map(x => [x.id, display(x)])), ids = [...names.keys()];
  const list = con.query(`SELECT * FROM ooo WHERE person_id IN (${ids.map(() => "?").join(",")}) AND start<=? AND "end">=? ORDER BY start, id`).all(...ids, to, from) as OooRow[];
  const stamp = utcStamp(Date.now());
  const L: string[] = ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//Relyk Chains//Calendar feed//EN`, "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(me.team_id === null ? `${display(me)}: time off` : `${(con.query("SELECT name FROM teams WHERE id=?").get(me.team_id) as { name: string } | null)?.name ?? "Team"}: time off`)}`, `X-WR-TIMEZONE:${CFG.timezone}`,
    // Ask apps to look again every hour; Outlook decides for itself, but most honour one of these.
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  const event = (uid: string, when: string[], summary: string, note: string, updated: number | null) => {
    L.push("BEGIN:VEVENT", `UID:${uid}@relyk-chains`, `DTSTAMP:${stamp}`, ...when, `SUMMARY:${esc(summary)}`);
    if (note) L.push(`DESCRIPTION:${esc(note)}`);
    if (updated !== null) L.push(`LAST-MODIFIED:${utcStamp(updated * 1000)}`);
    L.push("TRANSP:TRANSPARENT", "END:VEVENT");
  };
  for (const o of list) {
    const who = names.get(o.person_id) ?? "", days = daysOf(con, o).filter(d => d.day >= from && d.day <= to);
    for (const r of runs(days)) {
      const a = r[0]!, z = r[r.length - 1]!;
      if (a.type === "ooo") {
        const h = hoursOf(a.from!, a.to!);
        event(`ooo-${o.id}-${a.day}`, [`DTSTART:${utcStamp(wallToUtc(a.day, a.from!, CFG.timezone))}`, `DTEND:${utcStamp(wallToUtc(a.day, a.to!, CFG.timezone))}`],
          `${who} · OOO (${h} h)`, o.note, o.updated);
      } else {
        event(`ooo-${o.id}-${a.day}`, [`DTSTART;VALUE=DATE:${dateVal(a.day)}`, `DTEND;VALUE=DATE:${dateVal(next(z.day))}`],
          `${who} · ${TYPE[a.type]}${o.note ? ` · ${o.note}` : ""}`, o.note, o.updated);
      }
    }
  }
  for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) {
    for (const h of holidays(y, overrides(con, `${y}-01-01`, `${y}-12-31`))) {
      if (h.date < from || h.date > to) continue;
      event(`holiday-${h.date}`, [`DTSTART;VALUE=DATE:${dateVal(h.date)}`, `DTEND;VALUE=DATE:${dateVal(next(h.date))}`], `Holiday · ${h.name}`, "", null);
    }
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
