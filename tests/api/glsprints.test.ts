// GitLabSprintsTest (#539): a team's sprints and completed SP from a fake GitLab group's iterations, the way Jira
// boards fill them (jirasprints.test.ts): the admin's group per team, untitled iterations named by their dates, the
// weight of closed issues per assignee, hand edits kept until the PM accepts GitLab's, and GitLab Free answering 403.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ARGS, Base, FakeGit, TOKEN } from "./fakes";
import { inOrder, type Json } from "./helpers";

describe("GitLabSprintsTest", () => {
  const b = new Base({ args: [...ARGS, "--trust-user-header", "Remote-User", "--admins", "admin"], headers: { "Remote-User": "admin" } });
  let git: FakeGit, team = 0, other = 0;
  const id: Record<string, number> = {};
  beforeAll(() => { git = new FakeGit() });
  afterAll(() => git.close());
  const as = (who: string, method: string, path: string, body?: Json) => b.call(method, path, body, { "Remote-User": who });
  const ok = async (who: string, method: string, path: string, body?: Json): Promise<Json> => {
    const [code, j] = await as(who, method, path, body);
    expect([code < 300, j.error]).toEqual([true, j.error]);
    return j;
  };
  const setup = async (kw: Json = {}) => {
    const [code, j] = await b.call("PUT", "/api/integrations/gitlab", { enabled: true, deployment: "server", base_url: git.url, token: TOKEN,
      allow_http: true, allow: "acme/shop", ...kw });
    expect([code, j.error]).toEqual([200, undefined]);
    return j;
  };
  const sprints = async (t = team) => (await ok("admin", "GET", `/api/sprints?team=${t}`)).sprints as Json[];
  const cap = async (name: string) => {
    const s = (await sprints()).find((x) => x.name === name);
    const t = await ok("pat", "GET", `/api/capacity?sprint=${s.id}`);
    return Object.fromEntries(t.rows.map((r: Json) => [r.name, r.completed_sp]));
  };
  const sync = () => ok("pat", "POST", "/api/integrations/gitlab/sprints", { team_id: team });

  inOrder({
    async test_1_admin_sets_a_group_per_team() {
      team = (await ok("admin", "POST", "/api/teams", { name: "Web" })).id;
      other = (await ok("admin", "POST", "/api/teams", { name: "Apps" })).id;
      for (const login of ["pat", "kim", "lee"]) id[login] = (await ok(login, "GET", "/api/me")).person.id;
      await ok("admin", "PATCH", `/api/people/${id.pat}`, { team_id: team, role: "pm" });
      await ok("admin", "PATCH", `/api/people/${id.kim}`, { team_id: team });
      await ok("admin", "PATCH", `/api/people/${id.lee}`, { team_id: team, name: "Lee Park" });
      const [code, r] = await b.call("PUT", "/api/integrations/gitlab", { iterations: { [team]: "../acme" } });
      expect([code, r.error]).toEqual([400, "Enter a GitLab group path, like acme/web, optionally followed by cadence:12"]);
      const j = await setup({ iterations: { [team]: "acme  cadence:4", [other]: "acme" } });
      expect(j.iterations).toEqual([{ team_id: other, team: "Apps", scope: "acme" }, { team_id: team, team: "Web", scope: "acme cadence:4" }]);
      expect(git.reqs).toEqual([]);
      // One tracker per team: a team with a GitLab group can't also take a Jira board, nor the other way round.
      const [c2, r2] = await b.call("PUT", "/api/integrations/jira", { boards: { [team]: "7" } });
      expect([c2, r2.error]).toEqual([400, "This team's sprints come from GitLab iterations. Clear its group on the GitLab card first."]);
    },

    async test_2_sync_fills_sprints_and_completed_sp_from_weight() {
      const st = await sync();
      expect([st.scope, st.error, st.created, st.note]).toEqual(["acme cadence:4", null, 3, undefined]);
      // An untitled iteration is named by its dates; the other cadence's iteration is left out.
      expect((await sprints()).map((s) => [s.name, s.start, s.end, s.ext_id, s.board_id]))
        .toEqual([["2026-11-02 to 2026-11-13", "2026-11-02", "2026-11-13", "gl:501", "acme cadence:4"],
          ["Iteration 2", "2026-11-16", "2026-11-27", "gl:502", "acme cadence:4"], ["Iteration 3", "2026-11-30", "2026-12-11", "gl:503", "acme cadence:4"]]);
      // GitLab's own state, past its dates or not (#745).
      expect((await sprints()).map((s) => [s.state, s.tracker])).toEqual([["closed", "gitlab"], ["active", "gitlab"], ["planned", "gitlab"]]);
      // By user name (kim) or display name (Lee Park); a project the admin doesn't allow doesn't count, nor no weight.
      expect(await cap("2026-11-02 to 2026-11-13")).toEqual({ pat: 0, kim: 5, "Lee Park": 3 });
      expect(await cap("Iteration 2")).toEqual({ pat: 0, kim: 1, "Lee Park": 0 });
      expect(st.unmatched).toEqual([{ sprint: "2026-11-02 to 2026-11-13", who: "Zoe Park", sp: 2 }]);
      expect(git.writes()).toEqual([]);
      // With a team linked, a pull fills each issue's Sprint from its iteration, named as the Calendar names it.
      const [, p] = await b.call("POST", "/api/plans", { name: "gl", data: { title: "gl", sync: { int: "gitlab", scope: "acme/shop" }, items: [] } });
      const [, pull] = await b.call("POST", `/api/plans/${p.id}/sync`);
      expect([pull.owns.includes("sprint"), pull.records.find((r: Json) => r.key === "acme/shop#7").sprint]).toEqual([true, "2026-11-02 to 2026-11-13"]);
    },

    async test_3_hand_edits_wait_for_the_pm() {
      const s2 = (await sprints())[1];
      await ok("pat", "PATCH", `/api/sprints/${s2.id}`, { name: "Polish", rev: s2.rev });
      git.glIters[1].title = "Iteration 2b";
      const st = await sync();
      expect(st.pending).toEqual([{ sprint_id: s2.id, sprint: "Polish", field: "name", have: "Polish", gitlab: "Iteration 2b" }]);
      await ok("pat", "POST", "/api/integrations/gitlab/sprints/accept", { team_id: team, sprint_id: s2.id, field: "name" });
      expect((await sprints())[1].name).toBe("Iteration 2b");
    },

    async test_4_gitlab_free_means_no_iterations() {
      git.glFree = true;
      const [code, st] = await as("admin", "POST", "/api/integrations/gitlab/sprints", { team_id: other });
      expect([code, st.error, st.ts > 0, st.created]).toEqual([200, null, true, 0]);
      expect(st.note).toBe("GitLab has no iterations for acme. Iterations need GitLab Premium or Ultimate.");
      // The same 403 or 404 from a token that can't see the group, or lacks read_api, is an error, not "no iterations".
      git.glFree = false;
      git.glNoGroup = true;
      let [c, r] = await as("admin", "POST", "/api/integrations/gitlab/sprints", { team_id: other });
      expect([c, r.error]).toEqual([502, "GitLab can't see the group acme with this token. Check the group path and the token's access."]);
      git.glNoGroup = false;
      git.glNoScope = true;
      [c, r] = await as("admin", "POST", "/api/integrations/gitlab/sprints", { team_id: other });
      expect([c, r.error]).toEqual([502, "The GitLab token needs the read_api scope to read iterations."]);

      expect(await sprints(other)).toEqual([]);
      // No group: nothing to sync.
      await setup({ iterations: { [other]: "" } });
      const [c2, r2] = await as("admin", "POST", "/api/integrations/gitlab/sprints", { team_id: other });
      expect([c2, r2.error]).toEqual([409, "No GitLab group is set for this team's iterations. An admin sets one in Settings > Modules & Integrations > GitLab."]);
      // A team with a Jira board can't also take a GitLab group.
      await b.setupJira({ boards: { [other]: "7" } });
      const [c3, r3] = await b.call("PUT", "/api/integrations/gitlab", { iterations: { [other]: "acme" } });
      expect([c3, r3.error]).toEqual([400, "This team's sprints come from a Jira board. Clear its board on the Jira card first."]);
    },

    // #665: team "Data platform" has hand-made two-week sprints; the group's iteration "Other cadence" is the second
    // week of Sprint 7 only (2026-11-30 to 2026-12-04).
    async test_5_an_iteration_that_only_overlaps_a_hand_made_sprint_is_not_tied_to_it() {
      git.glNoScope = false;
      const dp = (await ok("admin", "POST", "/api/teams", { name: "Data platform" })).id;
      const made: Json[] = [];
      for (const [name, start, end] of [["Sprint 5", "2026-10-26", "2026-11-06"], ["Sprint 6", "2026-11-09", "2026-11-20"], ["Sprint 7", "2026-11-23", "2026-12-04"], ["Sprint 8", "2026-12-07", "2026-12-18"]]) {
        made.push(await ok("admin", "POST", "/api/sprints", { team_id: dp, name, start, end }));
      }
      await setup({ iterations: { [dp]: "acme" } });
      const run = () => ok("admin", "POST", "/api/integrations/gitlab/sprints", { team_id: dp });
      const rows = async () => (await sprints(dp)).map((s) => [s.name, s.start, s.end, s.ext_id]);
      const before = await rows();
      let st = await run();
      // All four iterations overlap a sprint without being it: none is tied, nothing is offered, each is listed with why.
      expect([await rows(), st.created, st.pending]).toEqual([before, 0, []]);
      expect(st.skipped).toEqual([
        { sprint: "2026-11-02 to 2026-11-13", why: "2026-11-02 to 2026-11-13 overlaps Sprint 5, 2026-10-26 to 2026-11-06" },
        { sprint: "Iteration 2b", why: "2026-11-16 to 2026-11-27 overlaps Sprint 6, 2026-11-09 to 2026-11-20" },
        { sprint: "Iteration 3", why: "2026-11-30 to 2026-12-11 overlaps Sprint 7, 2026-11-23 to 2026-12-04" },
        { sprint: "Other cadence", why: "2026-11-30 to 2026-12-04 overlaps Sprint 7, 2026-11-23 to 2026-12-04" },
      ]);
      // The PM makes Sprint 7 that week exactly: now it is the same sprint, so it is tied, and only its name is offered.
      const s7 = (await sprints(dp)).find((s) => s.name === "Sprint 7");
      await ok("admin", "PATCH", `/api/sprints/${s7.id}`, { start: "2026-11-30", rev: s7.rev });
      st = await run();
      expect((await rows())[2]).toEqual(["Sprint 7", "2026-11-30", "2026-12-04", "gl:601"]);
      expect(st.pending).toEqual([{ sprint_id: s7.id, sprint: "Sprint 7", field: "name", have: "Sprint 7", gitlab: "Other cadence" }]);
      // A sprint already tied is left alone: Iteration 3 overlaps it and is still only listed.
      expect(st.skipped.map((x: Json) => x.sprint)).toEqual(["2026-11-02 to 2026-11-13", "Iteration 2b", "Iteration 3"]);
      expect(st.skipped[2].why).toBe("2026-11-30 to 2026-12-11 overlaps Sprint 7, 2026-11-30 to 2026-12-04");
      expect([(await run()).skipped.length, (await rows())[2]]).toEqual([3, ["Sprint 7", "2026-11-30", "2026-12-04", "gl:601"]]);
      expect(git.writes()).toEqual([]);
    },

    // A team's own sprints end on Friday; the tracker's run to Sunday, or to the Monday the next one starts.
    async test_6_a_weekend_at_the_end_makes_no_difference() {
      const t = (await ok("admin", "POST", "/api/teams", { name: "Weekends" })).id;
      await ok("admin", "PATCH", `/api/people/${id.kim}`, { team_id: t });
      const ids: number[] = [];
      for (const [name, start, end] of [["S1", "2026-11-02", "2026-11-13"], ["S2", "2026-11-16", "2026-11-27"], ["S3", "2026-11-30", "2026-12-11"]]) {
        ids.push((await ok("admin", "POST", "/api/sprints", { team_id: t, name, start, end })).id);
      }
      const [a, two, three] = git.glIters;
      git.glIters = [{ ...a, title: "To Monday", due_date: "2026-11-16" }, { ...two, title: "To Sunday", due_date: "2026-11-29" }, { ...three, title: "To Thursday", due_date: "2026-12-10" }];
      await setup({ iterations: { [t]: "acme" } });
      const st = await ok("admin", "POST", "/api/integrations/gitlab/sprints", { team_id: t });
      // Tied, still on the team's own dates, with completed SP filled; the last day is offered, not taken.
      expect((await sprints(t)).map((s) => [s.id, s.name, s.end, s.ext_id])).toEqual([[ids[0], "S1", "2026-11-13", "gl:501"], [ids[1], "S2", "2026-11-27", "gl:502"], [ids[2], "S3", "2026-12-11", null]]);
      expect(st.pending.filter((p: Json) => p.field === "end").map((p: Json) => [p.sprint, p.have, p.gitlab])).toEqual([["S1", "2026-11-13", "2026-11-15"], ["S2", "2026-11-27", "2026-11-29"]]);
      const rows = (await ok("admin", "GET", `/api/capacity?sprint=${ids[0]}`)).rows;
      expect(rows.map((r: Json) => [r.name, r.completed_sp])).toEqual([["kim", 5]]);
      // A working day's difference is another sprint.
      expect(st.skipped).toEqual([{ sprint: "To Thursday", why: "2026-11-30 to 2026-12-10 overlaps S3, 2026-11-30 to 2026-12-11" }]);
    },

    // The running sprint is often the last one with dates, so nothing shows that its Monday is the next one's first day.
    async test_7_the_last_sprint_may_end_on_the_monday_after() {
      const t = (await ok("admin", "POST", "/api/teams", { name: "Mondays" })).id;
      for (const [name, start, end] of [["S1", "2026-11-02", "2026-11-13"], ["S2", "2026-11-16", "2026-11-27"], ["S3", "2026-11-30", "2026-12-11"]]) {
        await ok("admin", "POST", "/api/sprints", { team_id: t, name, start, end });
      }
      const at = git.glIters[0];
      git.glIters = [{ ...at, id: 701, title: "One", start_date: "2026-11-02", due_date: "2026-11-16" }, { ...at, id: 702, title: "Two", start_date: "2026-11-16", due_date: "2026-11-30" }];
      await setup({ iterations: { [t]: "acme" } });
      const st = await ok("admin", "POST", "/api/integrations/gitlab/sprints", { team_id: t });
      expect([(await sprints(t)).map((s) => [s.name, s.end, s.ext_id]), st.skipped, st.created]).toEqual([[["S1", "2026-11-13", "gl:701"], ["S2", "2026-11-27", "gl:702"], ["S3", "2026-12-11", null]], [], 0]);
      // Two's Monday is S3's first day, so it is not offered; One's end, trimmed to the Sunday, is.
      expect(st.pending.filter((p: Json) => p.field === "end").map((p: Json) => [p.sprint, p.gitlab])).toEqual([["S1", "2026-11-15"]]);
      // A last day that differs by a working day still is.
      const s2 = (await sprints(t))[1];
      await ok("admin", "PATCH", `/api/sprints/${s2.id}`, { end: "2026-11-26", rev: s2.rev });
      const after = await ok("admin", "GET", `/api/integrations/gitlab/sprints?team=${t}`);
      expect(after.pending.filter((p: Json) => p.sprint === "S2" && p.field === "end").map((p: Json) => [p.have, p.gitlab])).toEqual([["2026-11-26", "2026-11-30"]]);
    },

    async test_8_exactly_the_same_dates_come_before_a_weekend_match() {
      const t = (await ok("admin", "POST", "/api/teams", { name: "Twins" })).id;
      await ok("admin", "POST", "/api/sprints", { team_id: t, name: "S1", start: "2026-11-02", end: "2026-11-13" });
      const at = git.glIters[0];
      git.glIters = [{ ...at, id: 801, title: "A", start_date: "2026-11-02", due_date: "2026-11-15" }, { ...at, id: 802, title: "B", start_date: "2026-11-02", due_date: "2026-11-13" }];
      await setup({ iterations: { [t]: "acme" } });
      const st = await ok("admin", "POST", "/api/integrations/gitlab/sprints", { team_id: t });
      expect([(await sprints(t)).map((s) => [s.name, s.ext_id]), st.skipped]).toEqual([[["S1", "gl:802"]], [{ sprint: "A", why: "2026-11-02 to 2026-11-15 overlaps S1, 2026-11-02 to 2026-11-13" }]]);
    },
  }, test);
});
