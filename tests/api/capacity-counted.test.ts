// CapacityCountedTest (#556) with demo sign-in's sample people: who counts toward the team's capacity. A person's
// default (People PATCH cap_counted) and a sprint's own say (capacity PATCH counted) leave them out of the totals, the
// team's flag count, velocity and the suggestion rate, while their own row keeps its numbers and flag. Ended sprints
// keep the totals they had when a default changes later; only the PM and admins change either.
import { describe, expect, test } from "bun:test";
import { perDay } from "../../shared/capacity";
import { ADA, demoServer, inOrder, MO, PAT, SAM, today, type Json } from "./helpers";

describe("CapacityCountedTest", () => {
  const id: Record<string, number> = {};
  let s40 = 0, next = 0, rate0 = 0;
  let endedTotals: Json[] = [];

  const { call, as } = demoServer();
  const table = (sid = s40, who = PAT) => as(who, "GET", `/api/capacity?sprint=${sid}`);
  const row = async (who: string, sid = s40) => (await table(sid)).rows.find((r: Json) => r.person_id === id[who]);
  const person = async (login: string, who = PAT) => (await as(who, "GET", "/api/people")).find((p: Json) => p.login === login);
  const counted = (login: string, on: boolean) => as(PAT, "PATCH", `/api/people/${id[login]}`, { cap_counted: on });
  const history = async () => (await as(PAT, "GET", `/api/team/history?team=${(await as(PAT, "GET", "/api/me")).team.id}&limit=1`))[0].summary;
  const ended = async () => (await as(PAT, "GET", "/api/sprints")).sprints.filter((s: Json) => s.end < today());

  inOrder({
    async test_1_everyone_counts_until_the_pm_switches_someone_off() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      endedTotals = (await ended()).map((s: Json) => s.totals);
      expect(endedTotals.every(t => t.not_counted === 0)).toBe(true);
      next = (await as(PAT, "GET", "/api/sprints")).sprints.find((s: Json) => s.start > today()).id;
      rate0 = (await table(next)).sp_per_day;
      // Mon Mar 3 to Fri Mar 14, 2031: 10 working days each
      s40 = (await as(PAT, "POST", "/api/sprints", { name: "Sprint 40", start: "2031-03-03", end: "2031-03-14" })).id;
      const t = await table();
      expect(t.totals).toEqual({ planned_sp: 40, available_sp: 40, completed_sp: 0, flagged: 0, completed_n: 0, not_counted: 0 });
      expect(t.rows.every((r: Json) => r.counted && r.cap_counted)).toBe(true);
      expect((await person(MO)).cap_counted).toBe(true);
      expect((await counted(MO, false)).cap_counted).toBe(false);
      const mo = await row(MO);
      expect([mo.counted, mo.cap_counted, mo.planned_sp, mo.available_sp]).toEqual([false, false, 10, 10]);
      expect((await table()).totals).toEqual({ planned_sp: 30, available_sp: 30, completed_sp: 0, flagged: 0, completed_n: 0, not_counted: 1 });
      expect(await history()).toBe("Pat Manager left Mo Member out of the team's capacity totals");
      // ended sprints keep what they counted, and so do velocity and the suggestion rate
      expect((await ended()).map((s: Json) => s.totals)).toEqual(endedTotals);
      expect((await table(next)).sp_per_day).toBe(rate0);
      const v = await as(PAT, "GET", "/api/velocity");
      expect(v.people.find((p: Json) => p.person_id === id[MO]).sprints.every((x: Json) => x.counted)).toBe(true);
    },

    async test_2_their_own_flag_stays_but_the_teams_count_leaves_them_out() {
      await as(PAT, "PATCH", `/api/capacity/${s40}/${id[MO]}`, { planned_sp: 12 });
      expect((await row(MO)).flag).toBe("open");
      expect((await table()).totals).toMatchObject({ planned_sp: 30, flagged: 0, not_counted: 1 });
      expect((await as(PAT, "GET", "/api/sprints")).sprints.find((s: Json) => s.id === s40).totals.flagged).toBe(0);
      await as(PAT, "PATCH", `/api/capacity/${s40}/${id[SAM]}`, { planned_sp: 12 });
      expect((await table()).totals).toMatchObject({ planned_sp: 32, flagged: 1 });
    },

    async test_3_a_sprint_can_say_otherwise() {
      const r = await as(PAT, "PATCH", `/api/capacity/${s40}/${id[MO]}`, { counted: true });
      expect([r.counted, r.cap_counted]).toEqual([true, false]);
      expect((await table()).totals).toMatchObject({ planned_sp: 44, available_sp: 40, flagged: 2, not_counted: 0 });
      expect(await history()).toBe("Pat Manager counted Mo Member in Sprint 40's capacity totals");
      expect((await as(PAT, "PATCH", `/api/capacity/${s40}/${id[MO]}`, { counted: null })).counted).toBe(false);
      expect(await history()).toBe("Pat Manager set Mo Member back to their default in Sprint 40's capacity totals");
      const [c, e] = await call(PAT, "PATCH", `/api/capacity/${s40}/${id[MO]}`, { counted: "yes" });
      expect([c, e.error]).toEqual([400, "counted must be true, false or null"]);
      const [c2, e2] = await call(PAT, "PATCH", `/api/people/${id[MO]}`, { cap_counted: 0 });
      expect([c2, e2.error]).toEqual([400, "cap_counted must be true or false"]);
      await counted(MO, true);
      expect(await history()).toBe("Pat Manager counted Mo Member toward the team's capacity again");
      await as(PAT, "PATCH", `/api/capacity/${s40}/${id[SAM]}`, { counted: false });
      expect(await history()).toBe("Pat Manager left Sam Member out of Sprint 40's capacity totals");
      const sam = await row(SAM);
      expect([sam.counted, sam.cap_counted, sam.planned_sp, sam.flag]).toEqual([false, true, 12, "open"]);
      expect((await table()).totals).toMatchObject({ planned_sp: 32, flagged: 1, not_counted: 1 });
    },

    async test_4_members_see_the_mark_but_cannot_change_it() {
      const [c, e] = await call(MO, "PATCH", `/api/people/${id[MO]}`, { cap_counted: false });
      expect([c, e.error]).toEqual([403, "Only an admin or the team's PM can change someone's capacity"]);
      const [c2, e2] = await call(MO, "PATCH", `/api/capacity/${s40}/${id[SAM]}`, { counted: true });
      expect([c2, e2.error]).toEqual([403, "Only an admin or the team's PM can change sprints and story points"]);
      const sam = (await table(s40, MO)).rows.find((r: Json) => r.person_id === id[SAM]);
      expect([sam.counted, "cap_counted" in sam]).toEqual([false, false]);
      expect("cap_counted" in (await person(SAM, MO))).toBe(false);
      expect((await person(SAM)).cap_counted).toBe(true);
    },

    async test_5_ended_sprints_keep_their_totals_unless_changed_there() {
      const before = (await ended()).map((s: Json) => s.totals);
      await counted(SAM, false);
      expect((await ended()).map((s: Json) => s.totals)).toEqual(before);
      const done = (await ended()).filter((s: Json) => s.totals.completed_n > 0), last = done[done.length - 1];
      const t0 = await table(last.id), r = t0.rows.find((x: Json) => x.person_id === id[SAM]);
      expect(r.counted).toBe(true);
      await as(PAT, "PATCH", `/api/capacity/${last.id}/${id[SAM]}`, { counted: false });
      expect((await table(last.id)).totals).toEqual({ ...t0.totals, planned_sp: t0.totals.planned_sp - r.planned_sp, available_sp: t0.totals.available_sp - r.available_sp,
        completed_sp: t0.totals.completed_sp - r.completed_sp, completed_n: t0.totals.completed_n - 1, not_counted: 1 });
      const v = await as(PAT, "GET", "/api/velocity"), i = v.sprints.findIndex((s: Json) => s.id === last.id);
      expect(v.people.find((p: Json) => p.person_id === id[SAM]).sprints.map((x: Json) => x.counted)).toEqual(v.sprints.map((_: Json, k: number) => k !== i));
      // the suggestion rate leaves them out of that sprint too
      const rows = (await Promise.all(done.slice(-3).map((s: Json) => table(s.id)))).flatMap((x: Json) => x.rows.filter((y: Json) => y.counted));
      const rate = (await table(next)).sp_per_day;
      expect(rate).toBeCloseTo(perDay(rows)!);
      // Changed at all: how far depends on the sample sprints' dates, so some days it moves by less than 0.005.
      expect(rate).not.toBe(rate0);
    },

    async test_6_workload_and_copy_keep_their_numbers() {
      const w = await as(PAT, "GET", "/api/workload"), sam = w.people.find((p: Json) => p.person_id === id[SAM]);
      expect(sam.sprints.every((c: Json) => !c.counted && c.available_sp !== null)).toBe(true);
      expect(w.people.find((p: Json) => p.person_id === id[MO]).sprints.every((c: Json) => c.counted)).toBe(true);
      // Copy last sprint still copies an uncounted person's planned SP
      const s41 = (await as(PAT, "POST", "/api/sprints", { name: "Sprint 41", start: "2031-03-17", end: "2031-03-28" })).id;
      const t = await as(PAT, "POST", `/api/capacity/${s41}/copy`, {});
      const r = t.rows.find((x: Json) => x.person_id === id[SAM]);
      expect([r.planned_sp, r.counted]).toEqual([12, false]);
      expect(t.totals).toMatchObject({ planned_sp: 32, not_counted: 1 });
    },
  }, test);
});
