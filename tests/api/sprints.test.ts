// SprintsTest: sprints and story point capacity (#105) with demo sign-in's sample people: sprints that can't overlap,
// their working days, planned SP per person with the OOO days beside it, copying forward, who may change what, the
// change log and revisions (#135), and the tracker ids kept for a later Jira sync.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { dayNum, isoDay } from "../../shared/dates";
import { ADA, demoServer, inOrder, MO, NIA, PAT, removeDir, request, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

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
      expect(await as(NIA, "GET", "/api/sprints")).toEqual({ team_id: null, can_edit: false, can_setup: false, cadence: null, sprints: [], pis: [] });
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
      const msg = "Only an admin or the team's PM can change sprints and story points", own = "Only an admin, the team's PM or someone they let manage sprints can change sprints";
      await refused(MO, "POST", "/api/sprints", { name: "X", start: "2031-03-03", end: "2031-03-14" }, 403, own);
      await refused(MO, "PATCH", `/api/sprints/${s1}`, { name: "Mine" }, 403, own);
      await refused(MO, "DELETE", `/api/sprints/${s1}`, {}, 403, own);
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

// Starting and closing by hand (#745), on its own server: these change the sample team's sprints.
describe("SprintsByHandTest", () => {
  const { call, as } = demoServer();
  const list = async (): Promise<Json[]> => (await as(PAT, "GET", "/api/sprints")).sprints;
  const at = async (name: string): Promise<Json> => (await list()).find(s => s.name === name);
  const act = async (name: string, what: string, body: Json = {}, who = PAT) => { const s = await at(name); return call(who, "POST", `/api/sprints/${s.id}/${what}`, { rev: s.rev, ...body }); };
  const ended = async () => (await as(PAT, "GET", "/api/velocity")).sprints.map((s: Json) => s.name);
  let day = "", planned = "", team = 0;

  inOrder({
    async test_1_the_sample_team_goes_by_dates_and_a_new_one_by_hand() {
      day = (await as(PAT, "GET", "/api/health")).today;
      const r = await as(PAT, "GET", "/api/sprints");
      team = r.team_id;
      expect([r.by_hand, r.sprints.map((s: Json) => s.state).join()]).toEqual([false, [...Array(8).fill("closed"), "active", "planned"].join()]);
      expect((await act("Sprint 9", "close"))[1].error).toMatch(/^This team's sprints start and close by their dates/);
      const t = await as(ADA, "POST", "/api/teams", { name: "Newcomers" });
      expect((await as(ADA, "GET", `/api/sprints?team=${t.id}`)).by_hand).toBe(true);
    },

    async test_2_only_a_pm_switches_and_nothing_moves_when_they_do() {
      const before = await list(), was = await ended();
      expect((await call(MO, "PUT", "/api/sprints/mode", { by_hand: true }))[0]).toBe(403);
      expect((await call(PAT, "PUT", "/api/sprints/mode", { by_hand: "yes" }))[0]).toBe(400);
      const r = await as(PAT, "PUT", "/api/sprints/mode", { by_hand: true });
      expect(r.by_hand).toBe(true);
      expect(r.sprints.map((s: Json) => [s.name, s.state, s.totals])).toEqual(before.map(s => [s.name, s.state, s.totals]));
      expect(await ended()).toEqual(was);
      expect((await as(PAT, "GET", `/api/team/history?team=${team}&limit=1`))[0].summary).toBe("Pat Manager set the team's sprints to start and close by hand");
    },

    async test_3_one_active_sprint_and_who_may_start_and_close() {
      for (const what of ["start", "close", "reopen"]) expect((await act("Sprint 9", what, {}, MO))[0]).toBe(403);
      expect(await act("Sprint 10", "start")).toEqual([409, { error: "Close Sprint 9 first" }]);
      expect((await act("Sprint 10", "close"))[0]).toBe(409);
      expect(await act("Sprint 9", "close", { rev: 99 })).toMatchObject([409, { error: "conflict" }]);
    },

    async test_4_closing_early_ends_it_today_and_reopening_puts_the_end_back() {
      const s = await at("Sprint 9"), next = await at("Sprint 10");
      planned = s.end;
      const mo = (await as(PAT, "GET", "/api/me")).person.id, avail = async () => (await as(PAT, "GET", `/api/capacity?sprint=${s.id}`)).rows.find((r: Json) => r.person_id === mo).available_sp;
      await as(PAT, "PATCH", `/api/capacity/${s.id}/${mo}`, { planned_sp: 9 });
      const [c, r] = await act("Sprint 9", "close");
      expect([c, r.state, r.closed_by]).toEqual([200, "closed", "Pat Manager"]);
      if (day < planned) {
        expect([r.end, r.planned_end, r.workdays < s.workdays]).toEqual([day, planned, true]);
        expect(await avail()).toBeLessThanOrEqual(r.workdays);
      }
      expect(await at("Sprint 10")).toMatchObject({ start: next.start, end: next.end, state: "planned" });
      expect((await ended()).at(-1)).toBe("Sprint 9");
      const [, o] = await act("Sprint 9", "reopen");
      expect(o).toMatchObject({ state: "active", end: planned, planned_end: null, closed: null, closed_by: null });
      const h = (await as(PAT, "GET", `/api/team/history?team=${team}&limit=2`)).map((x: Json) => x.summary);
      expect(h[0]).toMatch(/^Pat Manager reopened Sprint 9/);
      expect(h[1]).toMatch(/^Pat Manager closed Sprint 9/);
    },

    async test_5_past_its_end_it_stays_active_until_closed() {
      // Its days moved into the past, as if its end had come and gone, over the one before, which is made room for.
      const s8 = await at("Sprint 8"), s9 = await at("Sprint 9");
      await as(PAT, "DELETE", `/api/sprints/${s8.id}`, {});
      const r = await as(PAT, "PATCH", `/api/sprints/${s9.id}`, { start: s8.start, end: s8.end });
      expect([r.end < day, r.state]).toEqual([true, "active"]);
      expect((await as(PAT, "GET", `/api/capacity?sprint=${s9.id}`)).ended).toBe(false);
      expect(await ended()).not.toContain("Sprint 9");
      expect((await as(PAT, "GET", "/api/workload")).sprints[0].name).toBe("Sprint 9");
      // Closed after its end, the end stays: the days since may be another sprint's.
      const [, c] = await act("Sprint 9", "close");
      expect([c.end, c.planned_end, c.closed > 0]).toEqual([s8.end, null, true]);
      expect(await ended()).toContain("Sprint 9");
    },

    async test_6_starting_takes_the_dialogs_edits_and_a_planned_end_that_no_longer_fits_stays() {
      const [c, r] = await act("Sprint 10", "start", { name: "Sprint 10b", goal: "Ship it", start: day, end: planned > day ? planned : day });
      expect([c, r.state, r.name, r.goal, r.started_by]).toEqual([200, "active", "Sprint 10b", "Ship it", "Pat Manager"]);
      expect((await act("Sprint 10b", "start"))[0]).toBe(409);
      expect((await act("Sprint 9", "reopen"))[1].error).toBe("Close Sprint 10b first");
    },
  }, test);

  test("a planned end another sprint has taken since stays where the closing put it", async () => {
    const t = (await as(ADA, "POST", "/api/teams", { name: "Early" })).id, on = (d: number) => isoDay(dayNum(day)! + d);
    const a = await as(ADA, "POST", "/api/sprints", { team_id: t, name: "A", start: on(-5), end: on(5) });
    await as(ADA, "POST", `/api/sprints/${a.id}/start`, {});
    await as(ADA, "POST", `/api/sprints/${a.id}/close`, {});
    await as(ADA, "POST", "/api/sprints", { team_id: t, name: "B", start: on(1), end: on(9) });
    const r = await as(ADA, "POST", `/api/sprints/${a.id}/reopen`, {});
    expect([r.state, r.end]).toEqual(["active", day]);
    expect(r.note).toContain("no longer fits. That overlaps B");
  });

  test("a save after a sprint is closed leaves the version it ended on", async () => {
    const t = (await as(ADA, "POST", "/api/teams", { name: "Sealed" })).id, on = (d: number) => isoDay(dayNum(day)! + d);
    const a = await as(ADA, "POST", "/api/sprints", { team_id: t, name: "A", start: on(-5), end: on(5) });
    await as(ADA, "POST", `/api/sprints/${a.id}/start`, {});
    const p = await as(ADA, "POST", "/api/plans", { name: "P", data: { title: "P", items: [] } });
    await as(ADA, "PATCH", `/api/plans/${p.id}`, { team: t });
    let rev = (await as(ADA, "GET", `/api/plans/${p.id}`)).rev;
    const save = async (sprint?: string) => { rev = (await as(ADA, "PUT", `/api/plans/${p.id}`, { base_rev: rev, data: { title: "P", items: [{ id: "o", type: "obj", name: "O" }, { id: "f", type: "feat", parent: "o", name: "F" }, { id: "t", type: "task", parent: "f", name: "T", ...(sprint ? { sprint } : {}) }] } })).rev };
    await save("A");
    const { closed } = await as(ADA, "POST", `/api/sprints/${a.id}/close`, {});
    await save();
    const [v] = await as(ADA, "GET", `/api/plans/${p.id}/versions?limit=1&before_ts=${closed}`);
    expect((await as(ADA, "GET", `/api/plans/${p.id}/versions/${v.id}`)).data.items.at(-1).sprint).toBe("A");
  });
});

// A renamed sprint goes by its new name in every plan of its team (#746), or in none.
describe("SprintRenameTest", () => {
  let tmp = "", srv: Server;
  beforeAll(async () => { tmp = tempDir(); srv = await startServer(tmp, ["--demo-users"]) });
  afterAll(async () => { await stopServer(srv); removeDir(tmp) });
  const call = (who: string, method: string, path: string, body?: Json) => request(srv.port, method, path, body, { "X-Demo-User": who });
  const as = async (who: string, method: string, path: string, body?: Json): Promise<Json> => { const [c, r] = await call(who, method, path, body); expect([c < 300, r]).toEqual([true, r]); return r };
  const sprint = async (name: string): Promise<Json> => (await as(PAT, "GET", "/api/sprints")).sprints.find((s: Json) => s.name === name);
  const items = (n: string) => [{ id: "o", type: "obj", name: "O" }, { id: "f", type: "feat", parent: "o", name: "F", sprint: n }, { id: "t", type: "task", parent: "f", name: "T", sprint: n }, { id: "m", type: "ms", name: "M", sprint: n }, { id: "x", type: "task", parent: "f", name: "X", sprint: "Sprint 1" }];
  const make = async (name: string, team: number | null) => {
    const p = await as(ADA, "POST", "/api/plans", { name, data: { title: name, items: items("Sprint 9"),
      filters: [{ id: "q1", name: "Mine", q: 'sprint:"Sprint 9" OR sprint:"Sprint 1"' }], gridViews: [{ id: "v1", name: "Now", cols: [{ k: "name" }], sort: [], filt: { sprint: ["Sprint 9", "Sprint 1"] }, group: "none" }],
      roadmap: { lanes: [{ id: "l", name: "L" }], entries: [{ id: "e", lane: "l", kind: "bar", label: "Sprint 9", start: "2027-01-01", end: "2027-01-10" }] } } });
    await as(ADA, "PATCH", `/api/plans/${p.id}`, { team });
    return p.id as string;
  };
  const get = (id: string) => as(ADA, "GET", `/api/plans/${id}`);
  const names = (p: Json) => p.data.items.map((i: Json) => i.sprint);
  let a = "", b = "", other = "", none = "", team = 0;

  inOrder({
    async test_1_every_plan_of_the_team_follows_and_no_other() {
      team = (await as(PAT, "GET", "/api/sprints")).team_id;
      const t2 = (await as(ADA, "POST", "/api/teams", { name: "Others" })).id;
      [a, b, other, none] = [await make("A", team), await make("B", team), await make("C", t2), await make("D", null)];
      const was = Object.fromEntries(await Promise.all([a, b, other, none].map(async i => [i, await get(i)]))) as Record<string, Json>;
      const s = await sprint("Sprint 9");
      await as(PAT, "PATCH", `/api/sprints/${s.id}`, { name: "27.3.1", rev: s.rev });
      for (const id of [a, b]) {
        const p = await get(id), log = await as(ADA, "GET", `/api/plans/${id}/changes?limit=2`), vs = await as(ADA, "GET", `/api/plans/${id}/versions?limit=2`);
        expect([p.rev, p.updated_by, names(p)]).toEqual([was[id]!.rev + 1, "Pat Manager", [undefined, "27.3.1", "27.3.1", "27.3.1", "Sprint 1"]]);
        expect([p.data.filters[0].q, p.data.gridViews[0].filt.sprint, p.data.roadmap.entries[0].label]).toEqual(['sprint:"27.3.1" OR sprint:"Sprint 1"', ["27.3.1", "Sprint 1"], "27.3.1"]);
        // One History line for the plan, not one per item, and a version that says so.
        expect([log[0].field, log[0].old, log[0].new, log[0].user, log[1].rev < p.rev]).toEqual(["Sprint renamed", "Sprint 9", "27.3.1", "Pat Manager", true]);
        expect([vs[0].rev, vs[0].note, vs[0].nchanges]).toEqual([p.rev, "Renamed sprint Sprint 9 to 27.3.1", 1]);
        // What was saved before keeps the old name.
        expect(names(await as(ADA, "GET", `/api/plans/${id}/versions/${vs[1].id}`))[2]).toBe("Sprint 9");
      }
      for (const id of [other, none]) expect(await get(id)).toEqual(was[id]);
    },

    async test_2_a_name_another_sprint_has_is_refused_and_nothing_moves() {
      const s = await sprint("27.3.1"), was = await get(a);
      expect((await call(PAT, "PATCH", `/api/sprints/${s.id}`, { name: "sprint 1", rev: s.rev }))).toMatchObject([400, { error: expect.stringMatching(/^sprint 1 is already a sprint's name/) }]);
      expect((await call(MO, "PATCH", `/api/sprints/${s.id}`, { name: "Mine", rev: s.rev }))[0]).toBe(403);
      expect(await get(a)).toEqual(was);
      // Dates and goal alone save no plan.
      await as(PAT, "PATCH", `/api/sprints/${s.id}`, { goal: "Ship" });
      expect((await get(a)).rev).toBe(was.rev);
    },

    async test_2b_a_new_sprint_cant_take_a_name_either() {
      const body = { name: "SPRINT 1", start: "2039-01-03", end: "2039-01-14" };
      expect(await call(PAT, "POST", "/api/sprints", body)).toMatchObject([400, { error: expect.stringMatching(/^SPRINT 1 is already a sprint's name/) }]);
    },

    async test_2c_a_plan_whose_tasks_have_left_the_sprint_still_notes_its_new_name() {
      const p = await as(ADA, "POST", "/api/plans", { name: "Left", data: { title: "Left", items: items("Sprint 2") } });
      await as(ADA, "PATCH", `/api/plans/${p.id}`, { team });
      const was = await get(p.id);
      await as(ADA, "PUT", `/api/plans/${p.id}`, { data: { ...was.data, items: items("Sprint 3") }, base_rev: was.rev });
      const s = await sprint("Sprint 2");
      const r = await as(PAT, "PATCH", `/api/sprints/${s.id}`, { name: "Old two", rev: s.rev });
      const [top] = await as(ADA, "GET", `/api/plans/${p.id}/changes?limit=1`);
      expect([top.field, top.old, top.new]).toEqual(["Sprint renamed", "Sprint 2", "Old two"]);
      expect(names(await get(p.id))[2]).toBe("Sprint 3");
      await as(PAT, "PATCH", `/api/sprints/${s.id}`, { name: "Sprint 2", rev: r.rev });
      await as(ADA, "PATCH", `/api/plans/${p.id}`, { archived: true });
      await as(ADA, "DELETE", `/api/plans/${p.id}`);
    },

    async test_2d_a_close_stamped_later_today_leaves_saves_merging() {
      const t = (await as(ADA, "POST", "/api/teams", { name: "Morning" })).id, s = await as(ADA, "POST", "/api/sprints", { team_id: t, name: "M", start: "2027-01-04", end: "2027-01-15" });
      const p = await as(ADA, "POST", "/api/plans", { name: "M", data: { title: "M", items: [] } });
      await as(ADA, "PATCH", `/api/plans/${p.id}`, { team: t });
      // As a tracker's sync writes it: noon of the day, which is still to come.
      const con = new Database(join(tmp, "planner.db"));
      con.query("UPDATE sprints SET started=1, closed=? WHERE id=?").run(Date.now() / 1000 + 3600, s.id);
      con.close();
      const count = async () => (await as(ADA, "GET", `/api/plans/${p.id}/versions?limit=50`)).length;
      let rev = (await get(p.id)).rev;
      const save = async (n: number) => { rev = (await as(ADA, "PUT", `/api/plans/${p.id}`, { base_rev: rev, data: { title: `M${n}`, items: [] } })).rev };
      await save(0);
      const was = await count();
      for (const n of [1, 2, 3]) await save(n);
      expect(await count()).toBe(was);
    },

    async test_3_one_plan_that_cant_be_saved_rolls_everything_back() {
      const s = await sprint("27.3.1"), was = [await get(a), await get(b)];
      const con = new Database(join(tmp, "planner.db"));
      con.run(`CREATE TRIGGER no_b BEFORE UPDATE ON plans WHEN NEW.id='${b}' BEGIN SELECT RAISE(ABORT, 'no'); END`);
      expect((await call(PAT, "PATCH", `/api/sprints/${s.id}`, { name: "Later", rev: s.rev }))[0]).toBe(500);
      con.run("DROP TRIGGER no_b");
      con.close();
      expect([await get(a), await get(b)]).toEqual(was);
      expect((await sprint("27.3.1")).rev).toBe(s.rev);
      expect(await sprint("Later")).toBeUndefined();
    },

    async test_4_a_save_from_a_page_open_since_before_conflicts_rather_than_undoing_it() {
      const p = await get(a), s = await sprint("27.3.1");
      await as(PAT, "PATCH", `/api/sprints/${s.id}`, { name: "27.3.2", rev: s.rev });
      expect((await call(ADA, "PUT", `/api/plans/${a}`, { base_rev: p.rev, data: { ...p.data, title: "A2" } }))[0]).toBe(409);
      expect(names(await get(a))[2]).toBe("27.3.2");
    },
  }, test);
});
