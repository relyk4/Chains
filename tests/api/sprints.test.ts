// SprintsTest: sprints and story point capacity (#105) with demo sign-in's sample people: sprints that can't overlap,
// their working days, planned SP per person with the OOO days beside it, copying forward, who may change what, the
// change log and revisions (#135), and the tracker ids kept for a later Jira sync.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, type Json } from "./helpers";

describe("SprintsTest", () => {
  const id: Record<string, number> = {};
  let s1 = 0, s2 = 0, other = 0;

  const { call, as, seq } = demoServer();
  const refused = async (who: string, method: string, path: string, body: Json, code: number, error: string | RegExp) => {
    const [c, r] = await call(who, method, path, body);
    expect([c, r.error]).toEqual([code, typeof error === "string" ? error : expect.stringMatching(error)]);
  };
  const row = (t: Json, who: string) => t.rows.find((r: Json) => r.person_id === id[who]);

  inOrder({
    async test_1_the_sample_team_has_sprints_with_sp() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      const r = await as(MO, "GET", "/api/sprints");
      expect(r.can_edit).toBe(false);
      expect(r.sprints.map((s: Json) => s.name)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `Sprint ${n}`));
      const t = await as(PAT, "GET", `/api/capacity?sprint=${r.sprints[0].id}`);
      expect(t.rows.length).toBe(4);
      expect(t.rows.every((x: Json) => x.planned_sp > 0 && x.completed_sp !== null)).toBe(true);
      expect((await as(PAT, "GET", "/api/sprints")).can_edit).toBe(true);
      // someone with no team has no sprints
      expect(await as(NIA, "GET", "/api/sprints")).toEqual({ team_id: null, can_edit: false, cadence: null, sprints: [], pis: [] });
    },

    async test_2_a_pm_adds_sprints_that_show_their_working_days() {
      const before = await seq();
      // Martin Luther King Jr. Day, Jan 20 2031, falls inside: 10 weekdays, 9 working days
      const a = await as(PAT, "POST", "/api/sprints", { name: "  Sprint 31 ", start: "2031-01-13", end: "2031-01-24", ext_id: "1031", board_id: "7" });
      expect(a).toMatchObject({ name: "Sprint 31", start: "2031-01-13", end: "2031-01-24", workdays: 9, ext_id: "1031", board_id: "7", rev: 1 });
      s1 = a.id;
      s2 = (await as(PAT, "POST", "/api/sprints", { name: "Sprint 32", start: "2031-01-27", end: "2031-02-07" })).id;
      // added out of order, listed in date order
      const early = (await as(ADA, "POST", "/api/sprints", { name: "Sprint 30", start: "2030-12-30", end: "2031-01-10" })).id;
      const list = (await as(MO, "GET", "/api/sprints")).sprints.slice(-3);
      expect(list.map((s: Json) => [s.name, s.workdays])).toEqual([["Sprint 30", 9], ["Sprint 31", 9], ["Sprint 32", 10]]);
      expect(await seq()).toBe(before + 3);
      const h = await as(PAT, "GET", `/api/team/history?team=${list[0].team_id}&limit=3`);
      expect(h.map((x: Json) => x.summary)).toEqual([
        "Ada Admin added Sprint 30 (Dec 30, 2030 to Jan 10, 2031)", "Pat Manager added Sprint 32 (Jan 27 to Feb 7, 2031)", "Pat Manager added Sprint 31 (Jan 13 to 24, 2031)",
      ]);
      await as(PAT, "DELETE", `/api/sprints/${early}`, {});
    },

    async test_3_overlapping_and_bad_sprints_are_refused() {
      await refused(PAT, "POST", "/api/sprints", { name: "X", start: "2031-01-24", end: "2031-01-30" }, 400, "That overlaps Sprint 31, 2031-01-13 to 2031-01-24");
      await refused(PAT, "PATCH", `/api/sprints/${s2}`, { end: "2031-02-10", start: "2031-01-20" }, 400, /^That overlaps Sprint 31/);
      await refused(PAT, "POST", "/api/sprints", { name: "", start: "2031-03-01", end: "2031-03-05" }, 400, "A sprint needs a name");
      await refused(PAT, "POST", "/api/sprints", { name: "X", start: "2031-03-05", end: "2031-03-01" }, 400, "end can't be before start");
      await refused(PAT, "POST", "/api/sprints", { name: "X", start: "2031-3-1", end: "2031-03-05" }, 400, "start must be a date, YYYY-MM-DD");
      await refused(PAT, "POST", "/api/sprints", { name: "X", start: "2031-03-01", end: "2031-12-05" }, 400, "A sprint can run at most 120 days");
    },

    async test_4_members_can_look_but_not_change() {
      const msg = "Only an admin or the team's PM can change sprints and story points";
      await refused(MO, "POST", "/api/sprints", { name: "X", start: "2031-03-03", end: "2031-03-14" }, 403, msg);
      await refused(MO, "PATCH", `/api/sprints/${s1}`, { name: "Mine" }, 403, msg);
      await refused(MO, "DELETE", `/api/sprints/${s1}`, {}, 403, msg);
      await refused(MO, "PATCH", `/api/capacity/${s1}/${id[MO]}`, { planned_sp: 20 }, 403, msg);
      await refused(MO, "POST", `/api/capacity/${s2}/copy`, {}, 403, msg);
      expect((await as(MO, "GET", `/api/capacity?sprint=${s1}`)).can_edit).toBe(false);
      // another team's sprint isn't there, as far as they can tell
      const t = (await as(ADA, "POST", "/api/teams", { name: "Mobile" })).id;
      other = (await as(ADA, "POST", "/api/sprints", { team_id: t, name: "M1", start: "2031-01-13", end: "2031-01-24" })).id;
      await refused(PAT, "GET", `/api/capacity?sprint=${other}`, undefined, 404, "Sprint not found");
      await refused(PAT, "PATCH", `/api/sprints/${other}`, { name: "Ours" }, 404, "Sprint not found");
      await refused(PAT, "GET", `/api/sprints?team=${t}`, undefined, 403, "You can only see your own team's sprints");
      await refused(NIA, "POST", "/api/sprints", { name: "X", start: "2031-03-03", end: "2031-03-14" }, 400, "You are not on a team, so there is nowhere to add a sprint");
    },

    async test_5_planned_sp_per_person_with_their_ooo_days() {
      // Mo out Fri Jan 17 to Tue Jan 21: Fri, Mon (a holiday) and Tue, so 2 OOO working days
      await as(MO, "POST", "/api/ooo", { start: "2031-01-17", end: "2031-01-21" });
      const r = await as(PAT, "PATCH", `/api/capacity/${s1}/${id[MO]}`, { planned_sp: 10, ext_id: "J-9" });
      expect(r).toMatchObject({ person_id: id[MO], name: "Mo Member", planned_sp: 10, completed_sp: null, ext_id: "J-9", rev: 1, ooo_days: 2 });
      await as(PAT, "PATCH", `/api/capacity/${s1}/${id[PAT]}`, { planned_sp: 7.5 });
      await as(ADA, "PATCH", `/api/capacity/${s1}/${id[ADA]}`, { planned_sp: 0 });
      const t = await as(MO, "GET", `/api/capacity?sprint=${s1}`);
      expect(t.sprint).toMatchObject({ id: s1, workdays: 9 });
      expect(t.rows.map((x: Json) => [x.name, x.planned_sp, x.planned_auto, x.ooo_days])).toEqual([["Ada Admin", 0, false, 0], ["Mo Member", 10, false, 2], ["Pat Manager", 7.5, false, 0], ["Sam Member", 9, true, 0]]);
      expect(t.totals).toEqual({ planned_sp: 26.5, available_sp: 34, completed_sp: 0, flagged: 1, completed_n: 0, not_counted: 0 });
      for (const v of [-1, 2.25, "3", 1000]) {
        await refused(PAT, "PATCH", `/api/capacity/${s1}/${id[MO]}`, { planned_sp: v }, 400, "planned_sp must be a number of story points from 0 to 999, in halves");
      }
      await refused(PAT, "PATCH", `/api/capacity/${s1}/${id[NIA]}`, { planned_sp: 1 }, 404, "That person is not in the sprint's team");
      const h = await as(PAT, "GET", `/api/team/history?team=${t.sprint.team_id}&limit=1`);
      expect(h[0].summary).toBe("Ada Admin set Ada Admin's planned SP in Sprint 31 to 0");
    },

    async test_6_a_stale_change_gets_409_with_the_row() {
      await as(PAT, "PATCH", `/api/capacity/${s1}/${id[MO]}`, { planned_sp: 9, rev: 1 });
      const [c, r] = await call(ADA, "PATCH", `/api/capacity/${s1}/${id[MO]}`, { planned_sp: 3, rev: 1 });
      expect([c, r.error, r.rev, r.updated_by, r.current.planned_sp]).toEqual([409, "conflict", 2, "Pat Manager", 9]);
      const h = await as(PAT, "GET", `/api/team/history?team=${(await as(PAT, "GET", "/api/me")).team.id}&limit=1`);
      expect(h[0].summary).toBe("Pat Manager set Mo Member's planned SP in Sprint 31 from 10 to 9");
      const [c2, r2] = await call(ADA, "PATCH", `/api/sprints/${s1}`, { name: "Old", rev: 7 });
      expect([c2, r2.current.name]).toEqual([409, "Sprint 31"]);
    },

    async test_7_copy_planned_sp_from_the_previous_sprint() {
      await as(PAT, "PATCH", `/api/capacity/${s2}/${id[PAT]}`, { planned_sp: 4, completed_sp: 1 });
      const r = await as(PAT, "POST", `/api/capacity/${s2}/copy`, {});
      expect(r.copied_from).toBe(s1);
      expect(r.rows.map((x: Json) => [x.name, x.planned_sp])).toEqual([["Ada Admin", 0], ["Mo Member", 9], ["Pat Manager", 7.5], ["Sam Member", 10]]);
      // completed SP is left alone
      expect(row(r, PAT).completed_sp).toBe(1);
      await refused(ADA, "POST", `/api/capacity/${other}/copy`, {}, 400, "There is no earlier sprint to copy from");
    },

    async test_7b_members_see_only_their_own_completed_sp() {
      await as(PAT, "PATCH", `/api/capacity/${s1}/${id[MO]}`, { completed_sp: 6 });
      await as(PAT, "PATCH", `/api/capacity/${s1}/${id[PAT]}`, { completed_sp: 5.5 });
      const mine = await as(MO, "GET", `/api/capacity?sprint=${s1}`);
      expect([row(mine, MO).completed_sp, row(mine, PAT).completed_sp, row(mine, PAT).planned_sp, mine.totals.completed_sp]).toEqual([6, null, 7.5, 11.5]);
      const pm = await as(PAT, "GET", `/api/capacity?sprint=${s1}`);
      expect([row(pm, MO).completed_sp, row(pm, PAT).completed_sp]).toEqual([6, 5.5]);
    },

    async test_7c_one_sprint_by_id() {
      // the list entry without its SP totals
      const { totals, ...listed } = (await as(PAT, "GET", "/api/sprints")).sprints.find((s: Json) => s.id === s2);
      expect(totals).toBeDefined();
      expect(await as(PAT, "GET", `/api/sprints/${s2}`)).toEqual(listed);
      expect(await as(MO, "GET", `/api/sprints/${s2}`)).toEqual(listed);
      expect((await as(ADA, "GET", `/api/sprints/${other}`)).name).toBe("M1");
      await refused(PAT, "GET", `/api/sprints/${other}`, undefined, 404, "Sprint not found");
      await refused(NIA, "GET", `/api/sprints/${s2}`, undefined, 404, "Sprint not found");
      await refused(PAT, "GET", "/api/sprints/x", undefined, 404, "Sprint not found");
    },

    async test_8_editing_and_deleting_sprints() {
      const r = await as(PAT, "PATCH", `/api/sprints/${s2}`, { name: "Sprint 32b", end: "2031-02-06", rev: 1, ext_id: "" });
      expect(r).toMatchObject({ name: "Sprint 32b", end: "2031-02-06", workdays: 9, rev: 2, ext_id: null });
      const h = await as(PAT, "GET", `/api/team/history?team=${r.team_id}&limit=1`);
      expect(h[0].summary).toBe("Pat Manager renamed Sprint 32 to Sprint 32b and moved Sprint 32b to Jan 27 to Feb 6, 2031");
      await as(PAT, "DELETE", `/api/sprints/${s2}`, { rev: 2 });
      await refused(PAT, "GET", `/api/capacity?sprint=${s2}`, undefined, 404, "Sprint not found");
      expect((await as(MO, "GET", "/api/sprints")).sprints.some((s: Json) => s.id === s2)).toBe(false);
    },
  }, test);

  test("a sprint counts the objectives that deleting it takes along (#582)", async () => {
    const s = await as(PAT, "POST", "/api/sprints", { name: "Counted", start: "2032-06-07", end: "2032-06-18" });
    expect(s.objectives).toBe(0);
    await as(PAT, "POST", "/api/objectives", { team_id: s.team_id, period: `sprint:${s.id}`, title: "One", planned_bv: 3 });
    expect((await as(PAT, "GET", `/api/sprints/${s.id}`)).objectives).toBe(1);
    expect((await as(MO, "GET", "/api/sprints")).sprints.find((x: Json) => x.id === s.id).objectives).toBe(1);
    expect((await as(PAT, "GET", `/api/capacity?sprint=${s.id}`)).sprint.objectives).toBe(1);
    await as(PAT, "DELETE", `/api/sprints/${s.id}`, {});
    await refused(PAT, "GET", `/api/objectives?team=${s.team_id}&period=sprint:${s.id}`, undefined, 400, "That sprint isn't this team's");
  });
});
