// FeedTest: the calendar feed (#205) with demo sign-in's sample people: the feed address and its token, an RFC 5545
// check of the file, what it carries (PTO and Holiday all day, part-day OOO at its times, the team's holidays), whose
// time off it shows, and when it is not there (token revoked or wrong, Calendar off, no sign-in proxy).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { dayNum, holidays, isoDay, weekday } from "../../shared/dates";
import { ADA, http, MO, NIA, PAT, removeDir, request, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

interface Comp { name: string; props: [name: string, params: string, value: string][]; kids: Comp[] }

/** Parse an iCalendar file, failing on what RFC 5545 forbids: lines not ended by CRLF, lines over 75 octets, a property
 * line that isn't name[;params]:value, unbalanced BEGIN/END, a component without its required properties, a
 * DATE or DATE-TIME value in the wrong form, an event ending before it starts. */
function parseIcs(text: string): Comp {
  expect(text.endsWith("\r\n")).toBe(true);
  const raw = text.slice(0, -2).split("\r\n");
  for (const l of raw) {
    expect(l.includes("\n") || l.includes("\r")).toBe(false);
    expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
  }
  const lines: string[] = [];
  for (const l of raw) if (l.startsWith(" ") || l.startsWith("\t")) lines[lines.length - 1] += l.slice(1); else lines.push(l);
  const stack: Comp[] = [{ name: "", props: [], kids: [] }];
  for (const l of lines) {
    const m = /^([A-Za-z0-9-]+)((?:;[A-Za-z0-9-]+=(?:"[^"]*"|[^";:,]*)(?:,(?:"[^"]*"|[^";:,]*))*)*):(.*)$/.exec(l);
    expect(m, `content line: ${l}`).not.toBeNull();
    const [, name, params, value] = m!;
    if (name === "BEGIN") { const c = { name: value!, props: [], kids: [] }; stack[stack.length - 1]!.kids.push(c); stack.push(c) }
    else if (name === "END") expect(stack.pop()!.name).toBe(value!);
    else stack[stack.length - 1]!.props.push([name!, params!, value!]);
  }
  expect(stack.length).toBe(1);
  const cal = stack[0]!.kids;
  expect(cal.map(c => c.name)).toEqual(["VCALENDAR"]);
  const vc = cal[0]!, one = (c: Comp, n: string) => c.props.filter(p => p[0] === n);
  for (const n of ["VERSION", "PRODID", "METHOD", "CALSCALE"]) expect(one(vc, n).length).toBe(1);
  expect([one(vc, "VERSION")[0]![2], one(vc, "METHOD")[0]![2], one(vc, "CALSCALE")[0]![2]]).toEqual(["2.0", "PUBLISH", "GREGORIAN"]);
  expect(one(vc, "PRODID")[0]![2]).toMatch(/^-\/\/[^/]+\/\/[^/]+\/\/[A-Z]{2}$/);
  // Times are UTC (Z) or name a zone the file defines (3.3.5): Outlook drops events whose TZID it can't resolve.
  const zones = new Set(vc.kids.filter(c => c.name === "VTIMEZONE").map(c => one(c, "TZID")[0]![2]));
  const all = [vc, ...vc.kids].flatMap(c => c.props);
  for (const [, params] of all) { const tz = /;TZID=([^;:]+)/.exec(params); if (tz) expect(zones.has(tz[1]!)).toBe(true) }
  // TEXT values (3.3.11): no control characters, ; and , escaped, a backslash only before \\ ; , n or N.
  for (const [n, , v] of all.filter(p => ["SUMMARY", "DESCRIPTION", "LOCATION", "X-WR-CALNAME"].includes(p[0]))) {
    expect(v, n).not.toMatch(/[\x00-\x08\x0a-\x1f\x7f]/);
    expect(v.replace(/\\[\\;,nN]/g, ""), n).not.toMatch(/[\\;,]/);
  }
  const uids = new Set<string>();
  for (const e of vc.kids) {
    expect(e.name).toBe("VEVENT");
    for (const n of ["UID", "DTSTAMP", "DTSTART", "DTEND", "SUMMARY"]) expect(one(e, n).length, `${n} once`).toBe(1);
    const uid = one(e, "UID")[0]![2];
    expect(uids.has(uid)).toBe(false);
    uids.add(uid);
    expect(one(e, "DTSTAMP")[0]![2]).toMatch(/^\d{8}T\d{6}Z$/);
    for (const p of one(e, "LAST-MODIFIED")) expect(p[2]).toMatch(/^\d{8}T\d{6}Z$/);
    expect(e.kids.filter(k => k.name !== "VALARM")).toEqual([]);
    const [s, z] = [one(e, "DTSTART")[0]!, one(e, "DTEND")[0]!];
    expect(s[1]).toBe(z[1]);
    expect(s[2]).toMatch(s[1] === ";VALUE=DATE" ? /^\d{8}$/ : /^\d{8}T\d{6}Z$/);
    expect(z[2]).toMatch(s[1] === ";VALUE=DATE" ? /^\d{8}$/ : /^\d{8}T\d{6}Z$/);
    expect(z[2] > s[2]).toBe(true);
  }
  return vc;
}

/** The events as [summary, start, end]. */
const events = (vc: Comp) => vc.kids.map(e => ["SUMMARY", "DTSTART", "DTEND"].map(n => e.props.find(p => p[0] === n)![2]));
const compact = (d: string) => d.replace(/-/g, "");

describe("FeedTest", () => {
  let tmp = "", srv: Server;
  const call = (who: string, method: string, path: string, body?: Json) => request(srv.port, method, path, body, { "X-Demo-User": who });
  const as = async (who: string, method: string, path: string, body?: Json) => {
    const [code, r] = await call(who, method, path, body);
    expect([code < 300, r]).toEqual([true, r]);
    return r;
  };
  const feed = async (path: string) => { const r = await http(srv.port, "GET", path); return { status: r.status, type: r.headers.get("content-type"), text: new TextDecoder().decode(r.raw) } };

  beforeAll(async () => {
    tmp = tempDir();
    srv = await startServer(tmp, ["--demo-users", "--timezone", "America/New_York"]);
  });
  afterAll(async () => {
    await stopServer(srv);
    removeDir(tmp);
  });

  // Mo's entry: a Tuesday to Thursday about ten weeks on, in a week with no holiday, so every day is a working day.
  let tue = "", moPath = "";
  const days = () => [0, 1, 2].map(k => isoDay(dayNum(tue)! + k)) as [string, string, string];

  test("an address per person, and a valid feed with the team's time off and holidays", async () => {
    const t = (await as(MO, "GET", "/api/health")).today as string;
    let n = dayNum(t)! + 70;
    n += (8 - weekday(n)) % 7;
    const hol = (y: number) => new Set(holidays(y).map(h => h.date));
    while ([0, 1, 2, 3, 4].some(k => hol(+isoDay(n + k).slice(0, 4)).has(isoDay(n + k)))) n += 7;
    tue = isoDay(n);
    const [a, b, c] = days();
    await as(MO, "POST", "/api/ooo", { start: a, end: c, note: "Ski, trip", days: [{ day: a, type: "pto" }, { day: b, type: "ooo", from: "13:00", to: "15:30" }, { day: c, type: "holiday" }] });

    expect(await as(MO, "GET", "/api/feed")).toEqual({ on: false, created: null, path: null });
    const f = await as(MO, "POST", "/api/feed");
    expect(f.path).toMatch(/^\/feed\/[A-Za-z0-9_-]{32}\.ics$/);
    moPath = f.path;
    // Only the hash is kept: the address is in this reply and nowhere after.
    expect(await as(MO, "GET", "/api/feed")).toEqual({ ...f, path: null });

    const r = await feed(f.path);
    expect([r.status, r.type]).toEqual([200, "text/calendar; charset=utf-8"]);
    const ev = events(parseIcs(r.text));
    // PTO and Holiday all day (DTEND the day after), the OOO at 1 PM to 3:30 PM New York time, in UTC.
    const off = new Date(`${b}T12:00:00Z`).toLocaleString("en-US", { timeZone: "America/New_York", timeZoneName: "short" }).endsWith("EDT") ? 4 : 5;
    expect(ev.filter(e => e[0]!.startsWith("Mo Member") && e[1]! >= compact(a))).toEqual([
      ["Mo Member · PTO · Ski\\, trip", compact(a), compact(b)],
      ["Mo Member · OOO (2.5 h)", `${compact(b)}T${String(13 + off).padStart(2, "0")}0000Z`, `${compact(b)}T${String(15 + off).padStart(2, "0")}3000Z`],
      ["Mo Member · Holiday · Ski\\, trip", compact(c), compact(isoDay(dayNum(c)! + 1))],
    ]);
    // The team's holidays in the window, once each: the next one, at most a few months on (the window is a year).
    const next = [...holidays(+t.slice(0, 4)), ...holidays(+t.slice(0, 4) + 1)].find(h => h.date > t)!;
    expect(ev.filter(e => e[1] === compact(next.date) && e[0]!.startsWith("Holiday · "))).toEqual([[`Holiday · ${next.name}`, compact(next.date), compact(isoDay(dayNum(next.date)! + 1))]]);
  });

  test("awkward text is escaped and long lines fold between whole UTF-8 characters, as Outlook needs", async () => {
    // A working Tuesday a week after Mo's entry, so it doesn't overlap it.
    let n = dayNum(tue)! + 7;
    while (holidays(+isoDay(n).slice(0, 4)).some(h => h.date === isoDay(n))) n += 7;
    const day = isoDay(n), note = "Off;site, a\\b\r\nback\rlater\u0007 " + "日本語é".repeat(12);
    await as(MO, "POST", "/api/ooo", { start: day, end: day, note, days: [{ day, type: "pto" }] });
    const p = (await as(MO, "POST", "/api/feed")).path as string, raw = (await http(srv.port, "GET", p)).raw;
    // Every physical line is whole UTF-8 on its own: a fold never splits a character.
    const strict = new TextDecoder("utf-8", { fatal: true }), lines: Uint8Array[] = [];
    for (let a = 0, i = 0; i < raw.length - 1; i++) if (raw[i] === 13 && raw[i + 1] === 10) { lines.push(raw.subarray(a, i)); a = i + 2 }
    for (const l of lines) expect(() => strict.decode(l)).not.toThrow();
    const vc = parseIcs(new TextDecoder().decode(raw));
    const e = vc.kids.find(k => k.props.some(x => x[0] === "DTSTART" && x[2] === compact(day)) && k.props.some(x => x[0] === "SUMMARY" && x[2].startsWith("Mo Member")))!;
    const get = (name: string) => e.props.find(x => x[0] === name)![2];
    expect([get("DTSTART"), get("DTEND")]).toEqual([compact(day), compact(isoDay(n + 1))]);
    const unesc = (v: string) => v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
    const want = "Off;site, a\\b\nback\nlater " + "日本語é".repeat(12);
    expect(unesc(get("DESCRIPTION"))).toBe(want);
    expect(unesc(get("SUMMARY"))).toBe(`Mo Member · PTO · ${want}`);
    expect(new TextEncoder().encode(`SUMMARY:${get("SUMMARY")}`).length).toBeGreaterThan(150);
  });

  test("the feed follows team visibility", async () => {
    const pat = await as(PAT, "POST", "/api/feed"), nia = await as(NIA, "POST", "/api/feed");
    expect((await feed(pat.path)).text).toContain("Mo Member · PTO");
    // Nia has no team: only her own time off, which is none.
    const r = await feed(nia.path);
    expect(r.status).toBe(200);
    expect(events(parseIcs(r.text)).filter(e => !e[0]!.startsWith("Holiday · "))).toEqual([]);
  });

  test("a new address revokes the old; turned off, wrong or malformed tokens are 404", async () => {
    const old = moPath;
    const now = (await as(MO, "POST", "/api/feed")).path as string;
    expect(now).not.toBe(old);
    expect((await feed(old)).status).toBe(404);
    expect((await feed(now)).status).toBe(200);
    expect((await feed("/feed/" + "A".repeat(32) + ".ics")).status).toBe(404);
    expect((await feed("/feed/short.ics")).status).toBe(404);
    expect((await feed(now.replace(".ics", ""))).status).toBe(404);
    expect(await as(MO, "DELETE", "/api/feed")).toEqual({ on: false, created: null, path: null });
    expect((await feed(now)).status).toBe(404);
  });

  test("with the Calendar off the feed and its address are not there", async () => {
    const p = (await as(ADA, "POST", "/api/feed")).path as string;
    await as(ADA, "PATCH", "/api/modules/calendar", { on: false });
    expect((await feed(p)).status).toBe(404);
    expect((await call(ADA, "GET", "/api/feed"))[0]).toBe(404);
    await as(ADA, "PATCH", "/api/modules/calendar", { on: true });
    expect((await feed(p)).status).toBe(200);
  });
});

test("without a sign-in proxy there is no feed", async () => {
  const tmp = tempDir(), srv = await startServer(tmp);
  try {
    expect((await http(srv.port, "GET", "/feed/" + "A".repeat(32) + ".ics")).status).toBe(404);
    expect((await request(srv.port, "GET", "/api/feed"))[0]).toBe(404);
  } finally {
    await stopServer(srv);
    removeDir(tmp);
  }
});

test("tokens are stored as their hash; one stored plain before keeps working; addresses stay out of the log", async () => {
  const tmp = tempDir(), sha = (t: string) => createHash("sha256").update(t).digest("hex");
  const start = () => startServer(tmp, ["--demo-users"], { PLANNER_QUIET: "" });
  let srv = await start();
  try {
    const [, f] = await request(srv.port, "POST", "/api/feed", undefined, { "X-Demo-User": MO });
    const token = (f.path as string).slice(6, -4);
    expect((await http(srv.port, "GET", f.path)).status).toBe(200);
    await stopServer(srv);
    const log = await new Response(srv.proc.stderr).text();
    expect([log.includes(token), log.includes('"GET /feed/… HTTP/1.1" 200')]).toEqual([false, true]);
    const db = new Database(join(tmp, "planner.db"));
    expect(db.query("SELECT token FROM feed_tokens").all()).toEqual([{ token: sha(token) }]);
    // As an older build stored it: the token itself.
    const plain = "B".repeat(32);
    db.query("UPDATE feed_tokens SET token=?").run(plain);
    db.close();
    srv = await start();
    expect((await http(srv.port, "GET", `/feed/${plain}.ics`)).status).toBe(200);
    const db2 = new Database(join(tmp, "planner.db"), { readonly: true });
    expect(db2.query("SELECT token FROM feed_tokens").all()).toEqual([{ token: sha(plain) }]);
    db2.close();
  } finally {
    await stopServer(srv);
    removeDir(tmp);
  }
});
