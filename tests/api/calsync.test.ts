// CalSyncTest (#358): each person's secret iCal address against a fake calendar server: the admin's allowed hosts,
// filters, imported entries beside hand-typed ones, updates as the feed changes, and the address never echoed.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { dayNum, holidayDates, isoDay, weekday } from "../../shared/dates";
import { ADM, ARGS } from "./fakes";
import { http, inOrder, MO, removeDir, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

const SECRET = "private-a1b2c3d4e5";

describe("CalSyncTest", () => {
  let tmp: string, srv: Server, fake: ReturnType<typeof Bun.serve>;
  let ics = "", status = 200, hits = 0;
  const raw: string[] = [];
  beforeAll(async () => {
    fake = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => { hits++; return new Response(ics, { status, headers: { "Content-Type": "text/calendar" } }) } });
    tmp = tempDir("planner-cal-");
    srv = await startServer(tmp, ["--demo-users", ...ARGS]);
  });
  afterAll(async () => {
    await stopServer(srv);
    void fake.stop(true);
    removeDir(tmp);
  });
  const call = async (method: string, path: string, body?: Json, admin = false): Promise<[number, Json]> => {
    const r = await http(srv.port, method, path, { body: body === undefined ? null : JSON.stringify(body), timeout: 20_000,
      headers: { "Content-Type": "application/json", "X-Demo-User": MO, ...(admin ? { "X-Admin-Token": ADM } : {}) } });
    const text = new TextDecoder().decode(r.raw);
    raw.push(text);
    return [r.status, text ? JSON.parse(text) : null];
  };
  const url = () => `http://127.0.0.1:${fake.port}/calendar/ical/${SECRET}/basic.ics`;
  // A Monday three weeks out with no federal holiday in the two weeks the test uses (days 0 to 9), so every weekday is
  // a working day.
  let mon = "";
  const d = (k: number) => isoDay(dayNum(mon)! + k), v = (k: number) => d(k).replace(/-/g, "");
  const feed = (...evs: string[][]) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...evs.flatMap(e => ["BEGIN:VEVENT", ...e, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
  const mine = async () => {
    const [, r] = await call("GET", `/api/ooo?from=${d(0)}&to=${d(13)}`);
    return (r.ooo as Json[]).map(o => [o.start, o.end, o.note, o.source ?? "hand"]);
  };

  inOrder({
    async test_1_admin_sets_the_allowed_hosts() {
      const [, h] = await call("GET", "/api/health");
      let n = dayNum(h.today)! + 21;
      n += (7 - weekday(n)) % 7;
      const hol = (k: number) => holidayDates(isoDay(k), isoDay(k + 9)).size > 0;
      while (hol(n)) n += 7;
      mon = isoDay(n);
      const [, g] = await call("GET", "/api/integrations");
      expect(g.calendar).toEqual({ enabled: false, hosts: [], ca_file: "", allow_http: false });
      // Before any host is allowed, nobody can add an address.
      expect(await call("PUT", "/api/integrations/calendar/me", { url: url() })).toEqual([400, expect.objectContaining({ error: expect.stringContaining("hasn't allowed any calendar hosts") })]);
      expect((await call("PUT", "/api/integrations/calendar", { hosts: "127.0.0.1" }))[0]).toBe(403);
      expect(await call("PUT", "/api/integrations/calendar", { hosts: "bad host!" }, true)).toEqual([400, { error: expect.stringContaining("isn't a host name"), field: "hosts" }]);
      // An IP address only with plain http allowed (a test setup).
      expect(await call("PUT", "/api/integrations/calendar", { hosts: "127.0.0.1" }, true)).toEqual([400, { error: expect.stringContaining("is an IP address"), field: "hosts" }]);
      // The switch needs a host to turn on; listing the first host turns it on, as before the switch.
      expect(await call("PUT", "/api/integrations/calendar", { enabled: true }, true)).toEqual([400, { error: expect.stringContaining("at least one calendar host"), field: "hosts" }]);
      expect(await call("PUT", "/api/integrations/calendar", { hosts: "127.0.0.1, Calendar.Google.com", allow_http: true }, true))
        .toEqual([200, { enabled: true, hosts: ["127.0.0.1", "calendar.google.com"], ca_file: "", allow_http: true }]);
    },

    async test_2_a_person_saves_their_address_masked() {
      expect(await call("PUT", "/api/integrations/calendar/me", { url: "https://evil.example/x.ics" }))
        .toEqual([400, { error: expect.stringContaining("evil.example aren't allowed") }]);
      // Checked with the parser fetch() uses: a backslash or user name can't smuggle in another host.
      for (const bad of [`https://evil.example\\@calendar.google.com/x.ics`, `https://evil.example%5C@calendar.google.com/x.ics`]) {
        expect(await call("PUT", "/api/integrations/calendar/me", { url: bad })).toEqual([400, { error: expect.any(String) }]);
      }
      expect(await call("PUT", "/api/integrations/calendar/me", { url: "https://me:pw@calendar.google.com/x.ics" })).toEqual([400, { error: expect.stringContaining("secret address") }]);
      // Case and a trailing dot don't matter.
      expect((await call("PUT", "/api/integrations/calendar/me", { url: "https://CALENDAR.Google.COM./calendar/ical/x/basic.ics" }))[1].url).toBe("https://calendar.google.com./…");
      // The trackers' base URL takes the same parser.
      expect(await call("PUT", "/api/integrations/jira", { deployment: "server", base_url: "https://u:p@jira.example" }, true))
        .toEqual([400, { error: expect.stringContaining("base URL"), field: "base_url" }]);
      const [code, r] = await call("PUT", "/api/integrations/calendar/me", { url: url() });
      expect([code, r.has_url, r.url, r.filters.keywords]).toEqual([200, true, `http://127.0.0.1:${fake.port}/…`, "OOO, PTO, vacation, out of office, leave"]);
      // Saving doesn't fetch; Sync now does.
      expect(hits).toBe(0);
    },

    async test_3_sync_imports_around_hand_typed_days() {
      const [c0] = await call("POST", "/api/ooo", { start: d(2), end: d(2), note: "Dentist" });
      expect(c0).toBe(201);
      ics = feed(
        ["UID:pto-1", "SUMMARY:PTO skiing", `DTSTART;VALUE=DATE:${v(0)}`, `DTEND;VALUE=DATE:${v(5)}`, "TRANSP:TRANSPARENT"],
        ["UID:lunch", "SUMMARY:Team lunch", `DTSTART;VALUE=DATE:${v(7)}`],
        ["UID:month", "SUMMARY:Monthly OOO", `DTSTART;VALUE=DATE:${v(8)}`, "RRULE:FREQ=MONTHLY;COUNT=2"],
        ["UID:dr", "SUMMARY:OOO doctor", `DTSTART:${v(9)}T130000`, `DTEND:${v(9)}T150000`]);
      const [code, r] = await call("POST", "/api/integrations/calendar/me/sync", {});
      expect([code, r.error, r.imported]).toEqual([200, null, 3]);
      expect(r.ts).toBeGreaterThan(0);
      expect(r.warnings).toEqual([expect.stringContaining('"Monthly OOO"')]);
      // Both kept, never on the same day: the hand-typed Wednesday splits the imported week.
      expect(await mine()).toEqual([[d(0), d(1), "PTO skiing", "calendar"], [d(2), d(2), "Dentist", "hand"], [d(3), d(4), "PTO skiing", "calendar"], [d(9), d(9), "OOO doctor", "calendar"]]);
      const [, cal] = await call("GET", `/api/ooo?from=${d(9)}&to=${d(9)}`);
      expect(cal.ooo[0].days).toEqual([{ day: d(9), type: "ooo", from: "13:00", to: "15:00" }]);
    },

    async test_4_imported_entries_are_read_only() {
      const [, r] = await call("GET", `/api/ooo?from=${d(0)}&to=${d(0)}`);
      const o = r.ooo.find((x: Json) => x.source === "calendar");
      expect(await call("PATCH", `/api/ooo/${o.id}`, { note: "x", rev: o.rev })).toEqual([400, { error: expect.stringContaining("synced calendar") }]);
      expect((await call("DELETE", `/api/ooo/${o.id}`, { rev: o.rev }))[0]).toBe(400);
      // Deleting the hand-typed day lets the calendar's fill it.
      const hand = (await call("GET", `/api/ooo?from=${d(2)}&to=${d(2)}`))[1].ooo.find((x: Json) => !x.source);
      expect((await call("DELETE", `/api/ooo/${hand.id}`, { rev: hand.rev }))[0]).toBe(200);
      expect((await mine()).slice(0, 1)).toEqual([[d(0), d(4), "PTO skiing", "calendar"]]);
    },

    async test_5_filters_apply_at_once_and_the_feed_changes_follow() {
      let [, r] = await call("PUT", "/api/integrations/calendar/me", { filters: { keywords: "lunch", include_free: false } });
      expect([r.filters.keywords, r.filters.include_free, r.imported]).toEqual(["lunch", false, 1]);
      expect(await mine()).toEqual([[d(7), d(7), "Team lunch", "calendar"]]);
      await call("PUT", "/api/integrations/calendar/me", { filters: { keywords: "PTO, OOO", include_free: true } });
      ics = feed(["UID:pto-1", "SUMMARY:PTO", `DTSTART;VALUE=DATE:${v(1)}`, `DTEND;VALUE=DATE:${v(2)}`]);
      [, r] = await call("POST", "/api/integrations/calendar/me/sync", {});
      expect([r.imported, r.warnings]).toEqual([1, []]);
      expect(await mine()).toEqual([[d(1), d(1), "PTO", "calendar"]]);
    },

    async test_6_failures_are_kept_and_never_show_the_address() {
      status = 404;
      const [code, r] = await call("POST", "/api/integrations/calendar/me/sync", {});
      expect([code, r.error]).toEqual([502, expect.stringContaining("127.0.0.1")]);
      expect(r.error_ts).toBeGreaterThan(0);
      // A failed sync keeps what the last good one brought in.
      expect(await mine()).toEqual([[d(1), d(1), "PTO", "calendar"]]);
      status = 200;
      ics = "<html>Sign in</html>";
      expect((await call("POST", "/api/integrations/calendar/me/sync", {}))[1].error).toContain("didn't send a calendar");
      expect(raw.some(t => t.includes(SECRET))).toBe(false);
    },

    async test_6b_a_corrected_address_syncs_at_once_after_a_failed_try() {
      const was = ics, dir = tempDir("planner-calgap-"), gap = await startServer(dir, ["--demo-users", ...ARGS, "--integrations-sync-gap", "60"]);
      try {
        const as = async (method: string, path: string, body: Json) => { const r = await http(gap.port, method, "/api/integrations/calendar" + path, { body: JSON.stringify(body), timeout: 20_000, headers: { "Content-Type": "application/json", "X-Demo-User": MO, "X-Admin-Token": ADM } }); return [r.status, JSON.parse(new TextDecoder().decode(r.raw))] as [number, Json] };
        await as("PUT", "", { hosts: "127.0.0.1", allow_http: true });
        await as("PUT", "/me", { url: url() }); status = 404;
        expect((await as("POST", "/me/sync", {}))[0]).toBe(502);
        status = 200; ics = feed();
        const [again, st] = await as("POST", "/me/sync", {});
        expect([again, st.error]).toEqual([429, "Synced moments ago. Try again in a minute."]);
        await as("PUT", "/me", { url: url() + "?v=2" });
        expect((await as("POST", "/me/sync", {}))[0]).toBe(200);
        // After a try that worked, another address waits like the same one would.
        await as("PUT", "/me", { url: url() + "?v=3" });
        expect((await as("POST", "/me/sync", {}))[0]).toBe(429);
      } finally {
        status = 200; ics = was;
        await stopServer(gap);
        removeDir(dir);
      }
    },

    async test_7_switching_sync_off_keeps_the_settings() {
      const [code, a] = await call("PUT", "/api/integrations/calendar", { enabled: false }, true);
      expect([code, a.enabled, a.hosts]).toEqual([200, false, ["127.0.0.1", "calendar.google.com"]]);
      const [c, r] = await call("POST", "/api/integrations/calendar/me/sync", {});
      expect([c, r.enabled, r.has_url, r.error]).toEqual([502, false, true, expect.stringContaining("off on this server")]);
      expect((await call("PUT", "/api/integrations/calendar", { enabled: true }, true))[1].enabled).toBe(true);
    },

    async test_8_removing_the_address_removes_what_it_brought() {
      const [, r] = await call("PUT", "/api/integrations/calendar/me", { clear_url: true });
      expect([r.has_url, r.url, r.imported, r.ts]).toEqual([false, "", 0, null]);
      expect(await mine()).toEqual([]);
    },
  }, (name, fn) => test(name, fn));
});
