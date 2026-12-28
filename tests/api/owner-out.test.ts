// OwnerOutTest: GET /api/ooo/out (#200) with demo sign-in's sample people: who is out (PTO and Holiday days, not
// part-day OOO), the people to match owners against, and the Calendar's "Flag tasks whose owner is out" option.
import { describe, expect, test } from "bun:test";
import { dayNum, holidays, isoDay, isWorkday, weekday } from "../../shared/dates";
import { ADA, demoServer, inOrder, MO, PAT, type Json } from "./helpers";

describe("OwnerOutTest", () => {
  const { call, as } = demoServer();
  let mon = "", fri = "";

  inOrder({
    async test_1_runs_of_days_out_and_the_people() {
      const h = await as(MO, "GET", "/api/health");
      // A week from about two months out with five working days (no holiday), whatever today is; Tuesday is part-day
      // OOO, so Mo is in that day.
      const work = (k: number) => isWorkday(isoDay(k), holidays(+isoDay(k).slice(0, 4)).map(x => x.date));
      let m = dayNum(h.today)! + 60;
      m -= weekday(m);
      while (![0, 1, 2, 3, 4].every(i => work(m + i))) m += 7;
      mon = isoDay(m); fri = isoDay(m + 4);
      const me = await as(MO, "GET", "/api/me");
      await as(MO, "POST", "/api/ooo", { start: mon, end: fri, note: "Trip", days: [
        { day: mon, type: "pto" }, { day: isoDay(m + 1), type: "ooo", from: "13:00", to: "15:00" },
        { day: isoDay(m + 2), type: "holiday" }, { day: isoDay(m + 3), type: "pto" }, { day: fri, type: "pto" }] });
      const r = await as(MO, "GET", "/api/ooo/out");
      expect([r.on, r.today]).toEqual([true, h.today]);
      // Mo sees their team, not Nia (no team yet).
      expect(r.people.map((p: Json) => p.name)).toEqual(["Ada Admin", "Mo Member", "Pat Manager", "Sam Member"]);
      expect(r.people.find((p: Json) => p.name === "Mo Member").login).toBe("mo@demo.example");
      const mine = r.out.filter((x: Json) => x.person_id === me.person.id && x.start >= mon);
      expect(mine).toEqual([{ person_id: me.person.id, start: mon, end: mon }, { person_id: me.person.id, start: isoDay(m + 2), end: fri }]);
      // The sample team's current sprint, for tasks without dates.
      expect(r.sprint).toMatchObject({ name: expect.any(String) });
      expect(r.sprint.start <= h.today && r.sprint.end >= h.today).toBe(true);
    },

    async test_1b_the_current_sprint_is_the_active_one_whatever_its_dates() {
      await as(PAT, "PUT", "/api/sprints/mode", { by_hand: true });
      const l = (await as(PAT, "GET", "/api/sprints")).sprints as Json[], i = l.findIndex(s => s.state === "active"), cur = l[i], next = l[i + 1];
      await as(PAT, "POST", `/api/sprints/${cur.id}/close`, {});
      expect((await as(MO, "GET", "/api/ooo/out")).sprint).toBeNull();
      await as(PAT, "POST", `/api/sprints/${next.id}/start`, {});
      expect((await as(MO, "GET", "/api/ooo/out")).sprint).toMatchObject({ name: next.name, end: next.end });
      await as(PAT, "POST", `/api/sprints/${next.id}/close`, {});
      await as(PAT, "PATCH", `/api/sprints/${next.id}`, { start: next.start, end: next.end });
      // Past its last day and still active: it runs to today.
      const old = l[i - 1], { today } = await as(MO, "GET", "/api/health");
      await as(PAT, "POST", `/api/sprints/${old.id}/reopen`, {});
      expect((await as(MO, "GET", "/api/ooo/out")).sprint).toEqual({ name: old.name, start: old.start, end: today });
      await as(PAT, "POST", `/api/sprints/${old.id}/close`, {});
      await as(PAT, "PUT", "/api/sprints/mode", { by_hand: false });
    },

    async test_2_an_admin_turns_the_option_off() {
      expect((await call(PAT, "PATCH", "/api/modules/calendar", { options: { owner_out: false } }))[0]).toBe(403);
      expect(await call(ADA, "PATCH", "/api/modules/calendar", { options: { owner_out: "no" } })).toEqual([400, { error: "owner_out must be true or false" }]);
      expect(await call(ADA, "PATCH", "/api/modules/calendar", { options: { poker: true } })).toEqual([400, { error: "Calendar has no option poker" }]);
      const m = await as(ADA, "PATCH", "/api/modules/calendar", { options: { owner_out: false } });
      expect(m.options.find((o: Json) => o.id === "owner_out")).toEqual({ id: "owner_out", name: "Flag tasks whose owner is out", on: false });
      expect(await as(MO, "GET", "/api/ooo/out")).toMatchObject({ on: false, people: [], out: [] });
      const log = (await as(ADA, "GET", "/api/team/history?limit=1")).map((c: Json) => c.summary);
      expect(log).toEqual(['Ada Admin turned off "Flag tasks whose owner is out" in the Calendar']);
      await as(ADA, "PATCH", "/api/modules/calendar", { options: { owner_out: true } });
      expect((await as(MO, "GET", "/api/ooo/out")).on).toBe(true);
    },

    async test_3_gone_with_the_calendar() {
      await as(ADA, "PATCH", "/api/modules/calendar", { on: false });
      expect(await call(MO, "GET", "/api/ooo/out")).toEqual([404, { error: "Unknown endpoint" }]);
      await as(ADA, "PATCH", "/api/modules/calendar", { on: true });
      expect((await as(MO, "GET", "/api/ooo/out")).out.some((x: Json) => x.start === mon)).toBe(true);
    },
  }, test);
});
