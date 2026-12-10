// WeekStartTest: the Calendar's "Start weeks on Monday" option (#530) with demo sign-in's sample people: off (Sunday)
// by default, only an admin changes it, and everyone signed in reads it with the modules, as the page does.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, PAT, type Json } from "./helpers";

describe("WeekStartTest", () => {
  const { call, as } = demoServer();
  const opt = (mods: Json[]) => mods.find((m: Json) => m.id === "calendar").options.find((o: Json) => o.id === "week_monday");

  inOrder({
    async test_1_sunday_by_default() {
      expect(opt(await as(MO, "GET", "/api/modules"))).toEqual({ id: "week_monday", name: "Start weeks on Monday", on: false });
      expect(opt((await as(MO, "GET", "/api/me")).modules).on).toBe(false);
    },

    async test_2_only_an_admin_sets_it() {
      expect(await call(PAT, "PATCH", "/api/modules/calendar", { options: { week_monday: true } })).toEqual([403, { error: "Only an admin can change modules" }]);
      expect(await call(ADA, "PATCH", "/api/modules/calendar", { options: { week_monday: "mon" } })).toEqual([400, { error: "week_monday must be true or false" }]);
      expect((await as(ADA, "PATCH", "/api/modules/calendar", { options: { week_monday: true } })).options.find((o: Json) => o.id === "week_monday").on).toBe(true);
    },

    async test_3_everyone_reads_it() {
      expect(opt((await as(MO, "GET", "/api/me")).modules).on).toBe(true);
      expect((await as(ADA, "GET", "/api/team/history?limit=1"))[0].summary).toBe('Ada Admin turned on "Start weeks on Monday" in the Calendar');
      await as(ADA, "PATCH", "/api/modules/calendar", { options: { week_monday: false } });
      expect(opt(await as(MO, "GET", "/api/modules")).on).toBe(false);
    },
  }, test);
});
