// WhosOutTest: "who's out" in the next ten working days (#206), sent with the calendar as out_soon.
import { describe, expect, test } from "bun:test";
import { holidayDates, holidays } from "../../shared/dates";
import { workWindow } from "../../shared/whosout";
import { ADA, demoServer, inOrder, MO, NIA, PAT, SAM, type Json } from "./helpers";

describe("WhosOutTest", () => {
  const { as } = demoServer();
  inOrder({
    async test_1_whole_days_off_in_the_window_as_stretches() {
      const t = (await as(MO, "GET", "/api/health")).today as string;
      const w = workWindow(t, holidayDates(t, `${+t.slice(0, 4) + 1}-12-31`));
      // Clear the sample, then: Mo two PTO days, Pat only part of a day (not out), Sam a PTO day.
      for (const o of (await as(ADA, "GET", `/api/ooo?from=${t}&to=${w[9]}`)).ooo) await as(ADA, "DELETE", `/api/ooo/${o.id}`, {});
      await as(MO, "POST", "/api/ooo", { start: w[2], end: w[3], type: "pto" });
      await as(PAT, "POST", "/api/ooo", { start: w[0], end: w[0], days: [{ day: w[0], type: "ooo", from: "13:00", to: "15:00" }] });
      await as(SAM, "POST", "/api/ooo", { start: w[9], end: w[9], type: "pto" });
      const r = (await as(MO, "GET", "/api/ooo")).out_soon;
      expect([r.from, r.to]).toEqual([w[0], w[9]]);
      expect(r.people.map((p: Json) => [p.name, p.spans])).toEqual([
        ["Mo Member", [{ start: w[2], end: w[3], days: 2 }]],
        ["Sam Member", [{ start: w[9], end: w[9], days: 1 }]],
      ]);
      const y = new Set([t.slice(0, 4), w[9]!.slice(0, 4)]);
      // From today on: on a holiday (New Year's Day) that is today's, before the window's first working day.
      expect(r.holidays).toEqual([...y].flatMap(x => holidays(+x)).filter(h => h.date >= t && h.date <= w[9]!));
    },

    async test_2_your_own_team_only() {
      expect((await as(NIA, "GET", "/api/ooo")).out_soon.people).toEqual([]);
      // An admin looking at no team in particular still gets their own.
      expect((await as(ADA, "GET", "/api/ooo")).out_soon.people.length).toBe(2);
    },
  }, test);
});
