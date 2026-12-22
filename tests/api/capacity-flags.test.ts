// CapacityFlagsTest: capacity and its flags (#106, #493) with demo sign-in's sample people. Available SP is 1 per
// working day less days off in the sprint (weekends and holidays never count), never below 0. Planned SP follows it
// (auto) until the PM types one, which pins it; only a pinned plan above available is flagged, until the PM accepts
// (back to auto), edits or keeps it, and a later change to their days off or available SP re-raises a kept flag.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, PAT, SAM, type Json } from "./helpers";

describe("CapacityFlagsTest", () => {
  const id: Record<string, number> = {};
  let sp = 0, moOoo = 0;

  const { call, as } = demoServer();
  const table = (id_ = sp) => as(MO, "GET", `/api/capacity?sprint=${id_}`);
  /** [ooo_days, planned_sp, planned_auto, available_sp, flag] for one person. */
  const row = async (who: string, id_ = sp) => { const r = (await table(id_)).rows.find((x: Json) => x.person_id === id[who]); return [r.ooo_days, r.planned_sp, r.planned_auto, r.available_sp, r.flag] };
  const plan = (who: string, v: Json, id_ = sp) => as(PAT, "PATCH", `/api/capacity/${id_}/${id[who]}`, v);

  inOrder({
    async test_1_a_new_sprint_fills_planned_sp_from_working_days() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      // Mon Mar 3 to Fri Mar 14, 2031; an admin's day off on Wed Mar 12 leaves 9 working days
      await as(ADA, "POST", "/api/holidays", { kind: "add", date: "2031-03-12", name: "Office closure" });
      sp = (await as(PAT, "POST", "/api/sprints", { name: "Sprint 40", start: "2031-03-03", end: "2031-03-14" })).id;
      const t = await table();
      expect(t.sprint.workdays).toBe(9);
      expect(t.totals).toEqual({ planned_sp: 36, available_sp: 36, completed_sp: 0, flagged: 0, completed_n: 0, not_counted: 0 });
      for (const who of [ADA, MO, SAM, PAT]) expect(await row(who)).toEqual([0, 9, true, 9, ""]);
      for (const [who, n] of [[SAM, 5], [PAT, 2]] as const) await plan(who, { planned_sp: n });
      expect(await row(SAM)).toEqual([0, 5, false, 9, ""]);
    },

    async test_2_ooo_on_an_auto_row_moves_planned_with_no_flag() {
      // Fri Mar 7 to Mon Mar 10: Friday and Monday
      const r = await as(MO, "POST", "/api/ooo", { start: "2031-03-07", end: "2031-03-10" });
      moOoo = r.id;
      expect(r.capacity).toEqual([{ sprint_id: sp, sprint: "Sprint 40", planned_sp: 7, auto: true, from: 9, to: 7 }]);
      expect(await row(MO)).toEqual([2, 7, true, 7, ""]);
      expect((await table()).totals).toMatchObject({ planned_sp: 23, available_sp: 34, flagged: 0 });
    },

    async test_3_a_pinned_plan_above_available_is_flagged_and_can_be_kept() {
      await plan(MO, { planned_sp: 8 });
      expect(await row(MO)).toEqual([2, 8, false, 7, "open"]);
      const list = (await as(PAT, "GET", "/api/sprints")).sprints;
      expect(list.find((s: Json) => s.id === sp).totals.flagged).toBe(1);
      await as(PAT, "POST", `/api/capacity/${sp}/${id[MO]}/ack`, {});
      expect(await row(MO)).toEqual([2, 8, false, 7, "ack"]);
      expect((await table()).totals.flagged).toBe(0);
      const h = await as(PAT, "GET", `/api/team/history?team=${(await table()).sprint.team_id}&limit=1`);
      expect(h[0].summary).toBe("Pat Manager kept Mo Member's 8 SP in Sprint 40 with 2 days OOO");
      // one more day: the acknowledgement no longer matches, so the flag is back
      const r = await as(MO, "PATCH", `/api/ooo/${moOoo}`, { end: "2031-03-11" });
      expect(r.capacity).toEqual([{ sprint_id: sp, sprint: "Sprint 40", planned_sp: 8, auto: false, from: 7, to: 6 }]);
      expect(await row(MO)).toEqual([3, 8, false, 6, "open"]);
      // and back to two days: it is the count that was kept, so it is quiet again
      await as(MO, "PATCH", `/api/ooo/${moOoo}`, { end: "2031-03-10" });
      expect(await row(MO)).toEqual([2, 8, false, 7, "ack"]);
      await as(PAT, "DELETE", `/api/capacity/${sp}/${id[MO]}/ack`, {});
      expect(await row(MO)).toEqual([2, 8, false, 7, "open"]);
    },

    async test_4_ooo_on_a_holiday_never_reduces_capacity() {
      const r = await as(MO, "POST", "/api/ooo", { start: "2031-03-12", end: "2031-03-12" });
      expect(r.capacity).toEqual([]);
      expect(await row(MO)).toEqual([2, 8, false, 7, "open"]);
    },

    async test_5_a_pinned_plan_stays_as_typed_while_it_fits() {
      // Wed Feb 26 to Tue Mar 4: only Mon Mar 3 and Tue Mar 4 are in the sprint
      await as(SAM, "POST", "/api/ooo", { start: "2031-02-26", end: "2031-03-04" });
      expect(await row(SAM)).toEqual([2, 5, false, 7, ""]);
      await as(SAM, "POST", "/api/ooo", { start: "2031-03-13", end: "2031-03-14" });
      expect(await row(SAM)).toEqual([4, 5, false, 5, ""]);
      // one more day and 5 no longer fits
      await as(SAM, "POST", "/api/ooo", { start: "2031-03-05", end: "2031-03-05" });
      expect(await row(SAM)).toEqual([5, 5, false, 4, "open"]);
    },

    async test_6_available_never_goes_below_0() {
      await as(PAT, "POST", "/api/ooo", { start: "2031-03-03", end: "2031-03-14" });
      expect(await row(PAT)).toEqual([9, 2, false, 0, "open"]);
      expect((await table()).totals).toMatchObject({ planned_sp: 24, available_sp: 20, flagged: 3 });
    },

    async test_7_accept_resets_to_auto_and_edit_pins() {
      // Accept: back to auto, so planned is the available number
      await plan(SAM, { planned_sp: null });
      expect(await row(SAM)).toEqual([5, 4, true, 4, ""]);
      // a pinned 0 (not on this sprint) counts as 0
      await plan(PAT, { planned_sp: 0 });
      expect(await row(PAT)).toEqual([9, 0, false, 0, ""]);
      // Edit: a number still above available keeps the flag, one at or below clears it; resolve changes nothing now
      await plan(MO, { planned_sp: 7.5, resolve: true });
      expect(await row(MO)).toEqual([2, 7.5, false, 7, "open"]);
      await plan(MO, { planned_sp: 6 });
      expect(await row(MO)).toEqual([2, 6, false, 7, ""]);
      const [c, e] = await call(PAT, "PATCH", `/api/capacity/${sp}/${id[MO]}`, { resolve: "yes" });
      expect([c, e.error]).toEqual([400, "resolve must be true or false"]);
      // Reset to auto
      await plan(MO, { planned_sp: null });
      expect(await row(MO)).toEqual([2, 7, true, 7, ""]);
      expect((await table()).totals).toEqual({ planned_sp: 20, available_sp: 20, completed_sp: 0, flagged: 0, completed_n: 0, not_counted: 0 });
    },

    async test_8_removing_the_ooo_moves_an_auto_row_back() {
      const r = await as(MO, "DELETE", `/api/ooo/${moOoo}`, {});
      expect(r.capacity).toEqual([{ sprint_id: sp, sprint: "Sprint 40", planned_sp: 9, auto: true, from: 7, to: 9 }]);
      expect(await row(MO)).toEqual([0, 9, true, 9, ""]);
    },

    async test_9_who_may_keep_a_flag_and_when() {
      const [c, r] = await call(MO, "POST", `/api/capacity/${sp}/${id[PAT]}/ack`, {});
      expect([c, r.error]).toEqual([403, "Only an admin or the team's PM can change sprints and story points"]);
      const [c2, r2] = await call(PAT, "POST", `/api/capacity/${sp}/${id[MO]}/ack`, {});
      expect([c2, r2.error]).toEqual([400, "There is nothing to keep: the planned SP fits"]);
    },

    async test_9b_a_past_sprint_shows_what_is_stored_never_auto_or_flagged() {
      const past = (await as(PAT, "POST", "/api/sprints", { name: "Old", start: "2020-01-06", end: "2020-01-17" })).id;
      await plan(MO, { planned_sp: 9 }, past);
      const r = await as(MO, "POST", "/api/ooo", { start: "2020-01-06", end: "2020-01-07" });
      expect(r.capacity).toEqual([]);
      const t = await table(past);
      expect(t.ended).toBe(true);
      expect(await row(MO, past)).toEqual([2, 9, false, 7, ""]); // the old rule: 9 planned less 2 days off
      expect(await row(ADA, past)).toEqual([0, null, false, null, ""]);
      expect(t.totals).toMatchObject({ planned_sp: 9, available_sp: 7, flagged: 0 });
    },

    async test_9c_dans_case_ten_days_four_off() {
      // Mon Apr 7 to Fri Apr 18, 2031: 10 working days; Mo is off Tue to Fri of the first week
      const apr = (await as(PAT, "POST", "/api/sprints", { name: "Sprint 41", start: "2031-04-07", end: "2031-04-18" })).id;
      await as(MO, "POST", "/api/ooo", { start: "2031-04-08", end: "2031-04-11" });
      expect(await row(MO, apr)).toEqual([4, 6, true, 6, ""]);
      await plan(MO, { planned_sp: 5 }, apr);
      expect(await row(MO, apr)).toEqual([4, 5, false, 6, ""]);
      await plan(MO, { planned_sp: 8 }, apr);
      expect(await row(MO, apr)).toEqual([4, 8, false, 6, "open"]);
      await plan(MO, { planned_sp: null }, apr);
      expect(await row(MO, apr)).toEqual([4, 6, true, 6, ""]);
      // Copy last sprint copies pinned values only (Pat's 0); auto rows stay auto
      await plan(SAM, { planned_sp: 3 }, apr);
      await as(PAT, "POST", `/api/capacity/${apr}/copy`, {});
      expect(await row(PAT, apr)).toEqual([0, 0, false, 10, ""]);
      expect(await row(SAM, apr)).toEqual([0, 3, false, 10, ""]);
      expect(await row(MO, apr)).toEqual([4, 6, true, 6, ""]);
    },

    async test_9d_a_company_day_off_re_raises_a_kept_flag() {
      // Mon Dec 15 to Fri Dec 26, 2036: 10 weekdays less Christmas (Thu) is 9; Ada's 10 is kept anyway (#587)
      const dec = (await as(PAT, "POST", "/api/sprints", { name: "Sprint 42", start: "2036-12-15", end: "2036-12-26" })).id;
      await plan(ADA, { planned_sp: 10 }, dec);
      await as(PAT, "POST", `/api/capacity/${dec}/${id[ADA]}/ack`, {});
      expect(await row(ADA, dec)).toEqual([0, 10, false, 9, "ack"]);
      // a company day off on Dec 24 leaves her 8, with no change to her own days off: the flag is back
      const h = await as(ADA, "POST", "/api/holidays", { kind: "add", date: "2036-12-24", name: "Company day" });
      expect(await row(ADA, dec)).toEqual([0, 10, false, 8, "open"]);
      expect((await table(dec)).totals.flagged).toBe(1);
      // taking the day off back gives her the 9 that was kept, so it is quiet again
      await as(ADA, "DELETE", `/api/holidays/${h.id}`, { rev: h.rev });
      expect(await row(ADA, dec)).toEqual([0, 10, false, 9, "ack"]);
    },
  }, test);
});
