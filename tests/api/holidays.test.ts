// HolidaysTest: team-wide holidays (#104) with demo sign-in's sample people: the built-in observed federal holidays,
// an admin's changes (a holiday off for a year, extra days off), who may make them, the change log and working days.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, removeDir, request, startServer, stopServer, tempDir, type Json } from "./helpers";

describe("HolidaysTest", () => {
  let off = 0, add = 0;

  const { call, as } = demoServer();
  const dates = async (year: number) => (await as(MO, "GET", `/api/holidays?year=${year}`)).holidays.map((h: Json) => h.date);

  inOrder({
    async test_1_the_federal_holidays_are_built_in() {
      const r = await as(MO, "GET", "/api/holidays?year=2027");
      expect(r.year).toBe(2027);
      expect(r.can_edit).toBe(false);
      expect(r.overrides).toEqual([]);
      expect(r.holidays.map((h: Json) => `${h.date} ${h.name}`)).toEqual([
        "2027-01-01 New Year's Day", "2027-01-18 Martin Luther King Jr. Day", "2027-02-15 Washington's Birthday", "2027-05-31 Memorial Day",
        "2027-06-18 Juneteenth", "2027-07-05 Independence Day", "2027-09-06 Labor Day", "2027-10-11 Columbus Day", "2027-11-11 Veterans Day",
        "2027-11-25 Thanksgiving Day", "2027-12-24 Christmas Day", "2027-12-31 New Year's Day",
      ]);
      expect(r.federal.every((h: Json) => h.off === null)).toBe(true);
      expect((await as(ADA, "GET", "/api/holidays?year=2027")).can_edit).toBe(true);
    },

    async test_2_an_admin_turns_one_off_for_a_year_and_adds_a_day_off() {
      off = (await as(ADA, "POST", "/api/holidays", { kind: "off", date: "2026-10-12" })).id;
      const a = await as(ADA, "POST", "/api/holidays", { kind: "add", date: "2026-12-24", name: "  Office closure " });
      expect(a).toMatchObject({ kind: "add", date: "2026-12-24", name: "Office closure", rev: 1 });
      add = a.id;
      const d = await dates(2026);
      expect([d.includes("2026-10-12"), d.includes("2026-12-24")]).toEqual([false, true]);
      // only that year
      expect(await dates(2027)).toContain("2027-10-11");
      const r = await as(MO, "GET", "/api/holidays?year=2026");
      expect(r.federal.find((h: Json) => h.date === "2026-10-12").off).toBe(off);
      expect(r.holidays.find((h: Json) => h.date === "2026-12-24").name).toBe("Office closure");
    },

    async test_3_holidays_are_not_working_days() {
      // Nia, who has no sample OOO: the others' is seeded around today, so fixed dates would overlap it some weeks.
      // Mon Dec 21 to Fri Dec 25, 2026: Dec 24 is the added day off, Dec 25 Christmas
      const o = await as(NIA, "POST", "/api/ooo", { start: "2026-12-21", end: "2026-12-25" });
      const r = await as(NIA, "GET", "/api/ooo?from=2026-12-01&to=2026-12-31");
      expect(r.ooo.find((x: Json) => x.id === o.id).workdays).toBe(3);
      // Oct 12 is turned off, so it counts again
      const c = await as(NIA, "POST", "/api/ooo", { start: "2026-10-12", end: "2026-10-12" });
      expect((await as(NIA, "GET", "/api/ooo?from=2026-10-01&to=2026-10-31")).ooo.find((x: Json) => x.id === c.id).workdays).toBe(1);
    },

    async test_4_only_an_admin_changes_holidays() {
      for (const who of [PAT, MO]) {
        const [code, r] = await call(who, "POST", "/api/holidays", { kind: "add", date: "2026-12-31", name: "x" });
        expect([code, r.error]).toEqual([403, "Only an admin can change holidays"]);
        expect((await call(who, "DELETE", `/api/holidays/${add}`, {}))[0]).toBe(403);
      }
    },

    async test_5_every_change_is_logged_and_counted() {
      const s = (await as(MO, "GET", "/api/team/changes")).seq;
      await as(ADA, "DELETE", `/api/holidays/${off}`, { rev: 1 });
      // everyone sees holiday changes, whatever their team
      expect((await as(MO, "GET", `/api/team/changes?since=${s}`)).changes.map((c: Json) => c.kind)).toEqual(["holiday"]);
      expect(await dates(2026)).toContain("2026-10-12");
      const h = (await as(ADA, "GET", "/api/team/history?limit=20")).filter((c: Json) => c.kind === "holiday");
      expect(h.map((c: Json) => c.summary)).toEqual([
        "Ada Admin turned Columbus Day back on (Oct 12, 2026)",
        "Ada Admin added a day off: Office closure (Dec 24, 2026)",
        "Ada Admin turned off Columbus Day (Oct 12, 2026)",
      ]);
      const [code, r] = await call(ADA, "DELETE", `/api/holidays/${add}`, { rev: 0 });
      expect([code, r.error, r.updated_by]).toEqual([409, "conflict", "Ada Admin"]);
    },

    async test_6_bad_input() {
      const bad = async (b: Json, msg: string) => expect(await call(ADA, "POST", "/api/holidays", b)).toEqual([400, { error: msg }]);
      await bad({ kind: "off", date: "2026-10-13" }, "That day is not a federal holiday");
      await bad({ kind: "add", date: "2026-12-25", name: "Again" }, "That day is already a holiday: Christmas Day");
      await bad({ kind: "add", date: "2026-12-24", name: "Again" }, "That day is already a day off");
      await bad({ kind: "add", date: "2026-12-30", name: " " }, "A day off needs a name");
      await bad({ kind: "maybe", date: "2026-12-30" }, "kind must be off or add");
      await bad({ kind: "add", date: "2026-02-30", name: "x" }, "date must be a date, YYYY-MM-DD");
      expect(await call(MO, "GET", "/api/holidays?year=26")).toEqual([400, { error: "year must be a year, 1900 to 2200" }]);
    },
  }, test);

  test("without a sign-in there are no holiday endpoints", async () => {
    const t = tempDir();
    const s = await startServer(t);
    try {
      expect((await request(s.port, "GET", "/api/holidays?year=2026"))[0]).toBe(404);
    } finally {
      await stopServer(s);
      removeDir(t);
    }
  });
});
