// HalfDayTest: half-day PTO (#202) with demo sign-in's sample people: off by default and refused then, an admin turns
// it on, a half day counts 4 h of PTO and 0.5 SP off capacity, a resize keeps the half on its own day, and turning it
// off again leaves existing halves alone.
import { describe, expect, test } from "bun:test";
import { dayNum, isoDay, weekday } from "../../shared/dates";
import { ADA, demoServer, inOrder, MO, PAT, today, type Json } from "./helpers";

describe("HalfDayTest", () => {
  const id: Record<string, number> = {};
  const { call, as } = demoServer();
  let sprint = 0, entry: Json;
  // Mo's days off: next March, from its first Tuesday. March has no federal holiday, and the sample OOO sits within a
  // few weeks of today, so every day is a working day free for him (#574). Time off shows next year at most.
  const Y = +today().slice(0, 4) + 1;
  let tue = dayNum(`${Y}-03-02`)!;
  while (weekday(tue) !== 1) tue++;
  const d = (k: number) => isoDay(tue + k);
  const half = (day: string, h: string) => ({ start: day, end: day, days: [{ day, type: "pto", half: h }] });
  const cap = async () => (await as(PAT, "GET", `/api/capacity?sprint=${sprint}`)).rows.find((r: Json) => r.person_id === id[MO]);
  /** Mo's PTO hours next year, taken and booked. */
  const ptoHours = async () => { const r = (await as(PAT, "GET", `/api/timeoff?year=${Y}`)).rows.find((x: Json) => x.person_id === id[MO]); return [r.taken + r.booked, r.taken_days + r.booked_days] };

  inOrder({
    async test_1_off_by_default_and_refused() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      expect((await as(MO, "GET", `/api/ooo?from=${d(0)}&to=${d(9)}`)).half_days).toBe(false);
      expect((await as(MO, "GET", "/api/modules"))[0].options.find((o: Json) => o.id === "half_day_pto").on).toBe(false);
      expect(await call(MO, "POST", "/api/ooo", half(d(0), "am")))
        .toEqual([400, { error: "Half-day PTO is turned off on this server. Book whole days, or ask an admin to allow half days." }]);
      expect(await call(PAT, "PATCH", "/api/modules/calendar", { options: { half_day_pto: true } })).toEqual([403, { error: "Only an admin can change modules" }]);
      expect((await call(ADA, "PATCH", "/api/modules/calendar", { options: { half_day_pto: "yes" } }))[0]).toBe(400);
    },

    async test_2_a_half_day_counts_as_half() {
      expect((await as(ADA, "PATCH", "/api/modules/calendar", { options: { half_day_pto: true } })).options.find((o: Json) => o.id === "half_day_pto").on).toBe(true);
      expect((await as(ADA, "GET", "/api/team/history?limit=1"))[0].summary).toBe('Ada Admin turned on "Allow half-day PTO" in the Calendar');
      // Only PTO halves, as a morning or an afternoon.
      expect((await call(MO, "POST", "/api/ooo", { start: d(0), end: d(0), days: [{ day: d(0), type: "holiday", half: "am" }] }))[1]).toEqual({ error: "Only PTO can be a half day" });
      expect((await call(MO, "POST", "/api/ooo", half(d(0), "noon")))[1]).toEqual({ error: 'half must be "am" or "pm"' });
      const team = (await as(ADA, "GET", "/api/me")).team.id;
      sprint = (await as(PAT, "POST", "/api/sprints", { team_id: team, name: "Half sprint", start: "2032-03-01", end: "2032-03-12" })).id;
      const before = await ptoHours();
      entry = await as(MO, "POST", "/api/ooo", half(d(0), "pm"));
      expect(entry.days).toEqual([{ day: d(0), type: "pto", half: "pm" }]);
      expect(await ptoHours()).toEqual([before[0] + 4, before[1] + 0.5]);
      // The booking check counts 4 h too.
      expect((await as(MO, "POST", "/api/timeoff/check", { days: [d(14)], half: [d(14)] })).check.hours).toBe(4);
      // Capacity: half a day off is half an SP.
      const c = await as(MO, "POST", "/api/ooo", half("2032-03-03", "am"));
      // Mo's planned SP is auto (#493), so it follows; pinned at 10, it no longer fits.
      expect(c.capacity.map((x: Json) => [x.from, x.to, x.planned_sp, x.auto])).toEqual([[10, 9.5, 9.5, true]]);
      expect([(await cap()).ooo_days, (await cap()).available_sp, (await cap()).planned_sp, (await cap()).flag]).toEqual([0.5, 9.5, 9.5, ""]);
      await as(PAT, "PATCH", `/api/capacity/${sprint}/${id[MO]}`, { planned_sp: 10 });
      expect([(await cap()).available_sp, (await cap()).planned_auto, (await cap()).flag]).toEqual([9.5, false, "open"]);
      // A full day next to it adds a whole day.
      await as(MO, "POST", "/api/ooo", { start: "2032-03-04", end: "2032-03-04" });
      expect((await cap()).ooo_days).toBe(1.5);
    },

    async test_3_a_resize_keeps_the_half_on_its_day() {
      // Stretched to Thursday, the new day is a whole PTO day: the half stays on Tuesday.
      const r = await as(MO, "PATCH", `/api/ooo/${entry.id}`, { end: d(2), rev: entry.rev });
      expect(r.days).toEqual([{ day: d(0), type: "pto", half: "pm" }, { day: d(1), type: "pto" }, { day: d(2), type: "pto" }]);
      entry = r;
    },

    async test_4_turned_off_existing_halves_stay() {
      await as(ADA, "PATCH", "/api/modules/calendar", { options: { half_day_pto: false } });
      // Editing the note of an entry with a half keeps it; a new half is refused.
      const r = await as(MO, "PATCH", `/api/ooo/${entry.id}`, { note: "Dentist", days: entry.days, rev: entry.rev });
      expect(r.days[0]).toEqual({ day: d(0), type: "pto", half: "pm" });
      expect((await call(MO, "PATCH", `/api/ooo/${entry.id}`, { days: [{ ...entry.days[0] }, { day: d(1), type: "pto", half: "am" }, entry.days[2]], rev: r.rev }))[0]).toBe(400);
      expect((await cap()).ooo_days).toBe(1.5);
      // A move and its Undo keep the same number of halves, so both go through.
      const shift = (ds: Json[], to: string[]) => ds.map((x, i) => ({ ...x, day: to[i] }));
      const m = await as(MO, "PATCH", `/api/ooo/${entry.id}`, { start: d(7), end: d(9), days: shift(r.days, [d(7), d(8), d(9)]), rev: r.rev });
      expect(m.days[0]).toEqual({ day: d(7), type: "pto", half: "pm" });
      const u = await as(MO, "PATCH", `/api/ooo/${entry.id}`, { start: d(0), end: d(2), days: r.days, rev: m.rev });
      expect(u.days).toEqual(r.days);
      // A resize that drops the half, and its Undo, which puts the half back (#255).
      const cut = await as(MO, "PATCH", `/api/ooo/${entry.id}`, { start: d(1), end: d(2), rev: u.rev });
      expect(cut.days.some((x: Json) => x.half)).toBe(false);
      expect((await as(MO, "PATCH", `/api/ooo/${entry.id}`, { start: d(0), end: d(2), days: r.days, rev: cut.rev })).days).toEqual(r.days);
    },

    async test_5_restore_keeps_a_half_day_keep_anyway() {
      // Mo's sprint is flagged at 1.5 days off; a file that kept it anyway at 1.5 restores as kept.
      const td = (await as(ADA, "GET", "/api/export")).team_data;
      for (const c of td.capacity) if (c.login === MO && c.start === "2032-03-01") c.ack_ooo_days = 1.5;
      expect((await cap()).flag).toBe("open");
      await as(ADA, "POST", "/api/team/restore", { team_data: td });
      expect((await cap()).flag).toBe("ack");
    },
  }, test);
});
