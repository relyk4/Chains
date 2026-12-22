// BankTest: the Holiday bank (#208) with demo sign-in's sample people: the bank's size (federal holidays plus floating
// ones, per year), who sets the floating count, booking Holiday days and the refusal when the bank is empty, marking a
// federal holiday worked and taking it back, an admin turning a federal holiday off, closure days, the year boundary
// and capacity with a worked day.
import { describe, expect, test } from "bun:test";
import { observed } from "../../shared/dates";
import { ADA, demoServer, inOrder, MO, PAT, SAM, today, type Json } from "./helpers";

describe("BankTest", () => {
  const id: Record<string, number> = {};
  const { call, as } = demoServer();
  async function refused(who: string, method: string, path: string, body: Json, code: number): Promise<string> {
    const [c, r] = await call(who, method, path, body);
    expect([c, r]).toEqual([code, { error: expect.any(String) }]);
    return r.error as string;
  }
  /** [size, used, left] per person in `year`, as `who` sees them, by login. */
  async function bal(who: string, year: number): Promise<Record<string, number[]>> {
    const f = (await as(who, "GET", `/api/ooo?from=${year}-01-01&to=${year}-01-31`)).bank;
    const login = (pid: number) => Object.keys(id).find(k => id[k] === pid)!;
    return Object.fromEntries(f.people.map((b: Json) => [login(b.person_id), [b.size, b.used, b.left]]));
  }
  const mine = async (who: string, year: number) => (await as(who, "GET", `/api/ooo?from=${year}-01-01&to=${year}-01-31`)).bank.people.find((b: Json) => b.person_id === id[who]);
  const history = async (n: number) => (await as(ADA, "GET", `/api/team/history?limit=${n}`)).map((c: Json) => c.summary);

  inOrder({
    async test_1_bank_maths_and_the_floating_count() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      // The demo gives everyone 2 floating holidays; 2030 has 11 federal holidays, all counted as booked, future ones too.
      const b = await mine(MO, 2030);
      expect([b.size, b.federal.length, b.floating, b.federal_used, b.other_used, b.left]).toEqual([13, 11, 2, 11, 0, 2]);
      expect(b.federal.map((h: Json) => h.date).slice(-2)).toEqual(["2030-11-28", "2030-12-25"]);
      expect(await refused(PAT, "PUT", "/api/floating/default", { allowance: 3 }, 403)).toContain("admin");
      await refused(ADA, "PUT", "/api/floating/default", { allowance: 2.5 }, 400);
      await as(ADA, "PUT", "/api/floating/default", { allowance: 1 });
      // Members see only their own bank; a PM their team's.
      expect(await bal(MO, 2030)).toEqual({ [MO]: [12, 11, 1] });
      expect(Object.keys(await bal(PAT, 2030)).sort()).toEqual([ADA, MO, PAT, SAM]);
      // A PM gives one person their own count; null goes back to everyone's.
      expect(await refused(MO, "PUT", `/api/floating/people/${id[MO]}`, { allowance: 9 }, 403)).toContain("PM");
      expect(await refused(PAT, "PUT", `/api/floating/people/${id[ADA]}`, { allowance: 9 }, 403)).toBe("Only an admin can change an admin's floating holidays");
      // The reply is Mo's bank this year: its federal holidays (11 or 12) and his 2.
      expect((await as(PAT, "PUT", `/api/floating/people/${id[MO]}`, { allowance: 2 })).size).toBe(observed(+today().slice(0, 4)).length + 2);
      await as(ADA, "PUT", `/api/floating/people/${id[MO]}`, { allowance: null });
      expect((await bal(PAT, 2030))[MO]).toEqual([12, 11, 1]);
      expect(await history(2)).toEqual(["Ada Admin put Mo Member back on everyone's floating holidays", "Pat Manager gave Mo Member 2 floating holidays a year"]);
    },

    async test_2_booking_uses_the_bank_and_an_empty_one_refuses() {
      const h = await as(MO, "POST", "/api/ooo", { start: "2030-03-05", end: "2030-03-05", type: "holiday" });
      expect((await mine(MO, 2030)).left).toBe(0);
      expect(await refused(MO, "POST", "/api/ooo", { start: "2030-03-07", end: "2030-03-07", type: "holiday" }, 400))
        .toBe("Mo Member has no Holiday days left in 2030 (11 federal + 1 floating used). Pick PTO instead, or a PM can free one by marking a federal day as worked.");
      // PTO is never limited by the bank.
      const p = await as(MO, "POST", "/api/ooo", { start: "2030-03-07", end: "2030-03-07" });
      await refused(MO, "PATCH", `/api/ooo/${p.id}`, { type: "holiday", rev: p.rev }, 400);
      await as(MO, "DELETE", `/api/ooo/${p.id}`, {});
      await as(MO, "DELETE", `/api/ooo/${h.id}`, {});
      // More than is left: says how many.
      expect(await refused(MO, "POST", "/api/ooo", { start: "2030-03-05", end: "2030-03-06", type: "holiday" }, 400))
        .toBe("That would use 2 Holiday days in 2030, but Mo Member has 1 left (11 federal + 1 floating). Pick PTO for the rest.");
    },

    async test_3_worked_this_day_and_undo() {
      expect(await refused(SAM, "POST", "/api/ooo/worked", { person_id: id[MO], day: "2030-07-04" }, 403)).toContain("Only an admin");
      expect(await refused(MO, "POST", "/api/ooo/worked", { day: "2030-07-05" }, 400)).toBe("That day isn't a federal holiday");
      const w = await as(MO, "POST", "/api/ooo/worked", { day: "2030-07-04" });
      expect([w.worked, w.federal_used, w.left, w.federal.find((x: Json) => x.date === "2030-07-04").worked.by]).toEqual([true, 10, 2, "Mo Member"]);
      expect(await refused(MO, "POST", "/api/ooo/worked", { day: "2030-07-04" }, 400)).toBe("Mo Member already worked Independence Day");
      expect(await history(1)).toEqual(["Mo Member marked themselves as working Independence Day (Jul 4, 2030)"]);
      // The worked day is a working day for Mo, not for Sam; the calendar lists it.
      const r = await as(PAT, "GET", "/api/ooo?from=2030-07-01&to=2030-07-31");
      expect(r.worked).toEqual([{ person_id: id[MO], day: "2030-07-04" }]);
      const wk = await as(MO, "POST", "/api/ooo", { start: "2030-07-03", end: "2030-07-05" });
      expect(wk.days.map((d: Json) => d.day)).toEqual(["2030-07-03", "2030-07-04", "2030-07-05"]);
      expect((await as(SAM, "POST", "/api/ooo", { start: "2030-07-03", end: "2030-07-05" })).days.length).toBe(2);
      await as(MO, "DELETE", `/api/ooo/${wk.id}`, {});
      // Use both freed days elsewhere: taking the federal day back is refused until one is free again.
      const h = await as(MO, "POST", "/api/ooo", { start: "2030-07-08", end: "2030-07-09", type: "holiday" });
      expect(await refused(MO, "DELETE", "/api/ooo/worked", { day: "2030-07-04" }, 400)).toContain("Mo Member has no Holiday days left in 2030");
      await as(MO, "DELETE", `/api/ooo/${h.id}`, {});
      const u = await as(PAT, "DELETE", "/api/ooo/worked", { person_id: id[MO], day: "2030-07-04" });
      expect([u.worked, u.federal_used, u.left]).toEqual([false, 11, 1]);
      expect(await history(1)).toEqual(["Pat Manager booked Independence Day (Jul 4, 2030) for Mo Member again"]);
    },

    async test_4_an_admin_disabled_holiday_leaves_the_bank() {
      const off = await as(ADA, "POST", "/api/holidays", { kind: "off", date: "2030-10-14" }); // Columbus Day
      const b = await mine(MO, 2030);
      expect([b.size, b.federal.length, b.used, b.left]).toEqual([11, 10, 10, 1]);
      await refused(MO, "POST", "/api/ooo/worked", { day: "2030-10-14" }, 400);
      await as(ADA, "DELETE", `/api/holidays/${off.id}`, {});
      expect((await mine(MO, 2030)).size).toBe(12);
    },

    async test_5_closure_days_are_off_for_everyone_outside_the_bank() {
      await as(ADA, "POST", "/api/holidays", { kind: "add", date: "2030-08-14", name: "Office closure" });
      expect((await mine(MO, 2030)).size).toBe(12);
      expect(await refused(MO, "POST", "/api/ooo/worked", { day: "2030-08-14" }, 400)).toBe("That day isn't a federal holiday");
      const o = await as(MO, "POST", "/api/ooo", { start: "2030-08-14", end: "2030-08-15", type: "holiday" });
      expect(o.days.map((d: Json) => d.day)).toEqual(["2030-08-15"]);
      expect(await refused(MO, "POST", "/api/ooo", { start: "2030-08-16", end: "2030-08-16", type: "holiday" }, 400)).toContain("no Holiday days left in 2030");
      await as(MO, "DELETE", `/api/ooo/${o.id}`, {});
    },

    async test_6_the_bank_starts_again_each_year() {
      await as(MO, "POST", "/api/ooo/worked", { day: "2030-12-25" });
      // 2031: New Year's Day to Christmas, nothing carried over from 2030's worked Christmas.
      const [a, b] = [await mine(MO, 2030), await mine(MO, 2031)];
      expect([a.used, a.left, b.size, b.used, b.left]).toEqual([10, 2, 12, 11, 1]);
      // An entry across New Year uses each year's bank: Dec 30 from 2030's, Jan 2 from 2031's.
      const o = await as(MO, "POST", "/api/ooo", { start: "2030-12-30", end: "2031-01-02", type: "holiday", days: [{ day: "2030-12-31", type: "pto" }] });
      expect(o.days.map((d: Json) => d.type).join()).toBe("holiday,pto,holiday");
      expect([(await mine(MO, 2030)).left, (await mine(MO, 2031)).left]).toEqual([1, 0]);
      expect(await refused(MO, "POST", "/api/ooo", { start: "2031-01-03", end: "2031-01-03", type: "holiday" }, 400)).toContain("in 2031");
    },

    async test_7_capacity_counts_a_worked_federal_day() {
      const team = (await as(ADA, "GET", "/api/me")).team.id;
      // Thanksgiving 2032 is Nov 25: booked for everyone, so the sprint has 9 working days.
      const s = await as(PAT, "POST", "/api/sprints", { team_id: team, name: "Thanksgiving sprint", start: "2032-11-22", end: "2032-12-03" });
      expect(s.workdays).toBe(9);
      // Sam's planned SP is auto (#493): it follows the worked day.
      const row = async () => (await as(PAT, "GET", `/api/capacity?sprint=${s.id}`)).rows.find((r: Json) => r.person_id === id[SAM]);
      expect([(await row()).available_sp, (await row()).planned_sp, (await row()).worked_days]).toEqual([9, 9, 0]);
      const w = await as(SAM, "POST", "/api/ooo/worked", { day: "2032-11-25" });
      expect(w.capacity.map((c: Json) => [c.from, c.to, c.planned_sp, c.auto])).toEqual([[9, 10, 10, true]]);
      expect([(await row()).available_sp, (await row()).planned_sp, (await row()).worked_days]).toEqual([10, 10, 1]);
      // A day off on another day takes it back.
      await as(SAM, "POST", "/api/ooo", { start: "2032-11-26", end: "2032-11-26", type: "holiday" });
      expect([(await row()).available_sp, (await row()).planned_sp]).toEqual([9, 9]);
    },
    async test_8_a_federal_day_inside_time_off_cant_be_marked_either_way() {
      // Jul 4, 2033 is a Monday inside Mo's week of PTO: the entry decides that day's type, so worked is refused both ways.
      await as(MO, "POST", "/api/ooo", { start: "2033-07-01", end: "2033-07-08", note: "Summer" });
      expect(await refused(MO, "POST", "/api/ooo/worked", { day: "2033-07-04" }, 400)).toBe("Mo Member has time off covering Independence Day. Change the time off first.");
      expect(await refused(PAT, "DELETE", "/api/ooo/worked", { person_id: id[MO], day: "2033-07-04" }, 400)).toContain("Change the time off first");
    },
    async test_9_the_banking_rule() {
      // Any time is what a server that never chose keeps (#208's rule); only an admin changes it.
      expect((await as(MO, "GET", "/api/ooo?from=2030-01-01&to=2030-01-31")).bank.banking).toBe("any");
      expect(await refused(PAT, "PUT", "/api/floating/banking", { mode: "off" }, 403)).toContain("admin");
      await refused(ADA, "PUT", "/api/floating/banking", { mode: "sometimes" }, 400);
      // Off: nothing can be marked worked; a mark made before stays but the day counts as booked again, and it can
      // still be taken back (using nothing).
      expect((await as(MO, "POST", "/api/ooo/worked", { day: "2034-07-04" })).federal_used).toBe(10);
      await as(ADA, "PUT", "/api/floating/banking", { mode: "off" });
      const off = await mine(MO, 2034);
      expect([off.federal_used, off.federal.find((h: Json) => h.date === "2034-07-04").worked.by]).toEqual([11, "Mo Member"]);
      expect(await refused(MO, "POST", "/api/ooo/worked", { day: "2034-12-25" }, 400)).toBe("Federal holidays can't be banked on this server, so Christmas Day can't be marked worked.");
      expect((await as(MO, "DELETE", "/api/ooo/worked", { day: "2034-07-04" })).federal_used).toBe(11);
      // Full days after the date: a day not yet past is refused, one that has passed with time off that day is
      // refused, one that has passed without any is banked.
      await as(ADA, "PUT", "/api/floating/banking", { mode: "after" });
      expect((await as(MO, "GET", "/api/ooo?from=2030-01-01&to=2030-01-31")).bank.banking).toBe("after");
      expect(await refused(MO, "POST", "/api/ooo/worked", { day: "2034-12-25" }, 400)).toBe("Christmas Day can be marked worked once it has passed: only a full day worked goes back in the bank.");
      await as(MO, "POST", "/api/ooo", { start: "2020-07-01", end: "2020-07-06", type: "pto" });
      expect(await refused(MO, "POST", "/api/ooo/worked", { day: "2020-07-03" }, 400)).toBe("Mo Member had time off on Independence Day, so it wasn't a full day worked and can't go back in the bank.");
      expect((await as(MO, "POST", "/api/ooo/worked", { day: "2020-12-25" })).worked).toBe(true);
      // Time off can't then cover the banked day.
      expect(await refused(MO, "POST", "/api/ooo", { start: "2020-12-21", end: "2020-12-28" }, 400)).toBe("Day was banked as worked; unmark it first");
      expect(await history(5)).toContain("Ada Admin set Holiday banking to full days, after the date passes");
      await as(ADA, "PUT", "/api/floating/banking", { mode: "any" });
    },
  }, test);
});
