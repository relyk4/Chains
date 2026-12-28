// JiraSprintsTest (#201): a team's sprints and completed SP from a fake Jira board: the admin's board per team, dates
// and renames, closed and future sprints, people matched by email or display name and the rest listed, hand-typed
// values kept until the PM accepts Jira's, and velocity from the synced numbers.
import { describe, expect, test } from "bun:test";
import { dateState } from "../../shared/sprintstate";
import { norm } from "../../web/src/model/core";
import { syncApply } from "../../web/src/model/sync";
import type { Plan } from "../../web/src/model/types";
import { ARGS, Base, sday } from "./fakes";
import { inOrder, type Json } from "./helpers";

describe("JiraSprintsTest", () => {
  const b = new Base({ args: [...ARGS, "--trust-user-header", "Remote-User", "--admins", "admin"], headers: { "Remote-User": "admin" } });
  let team = 0, other = 0;
  const id: Record<string, number> = {};
  const as = async (who: string, method: string, path: string, body?: Json): Promise<[number, Json]> => {
    const [code, j] = await b.call(method, path, body, { "Remote-User": who });
    return [code, j];
  };
  const ok = async (who: string, method: string, path: string, body?: Json): Promise<Json> => {
    const [code, j] = await as(who, method, path, body);
    expect([code < 300, j.error]).toEqual([true, j.error]);
    return j;
  };
  const sprints = async () => (await ok("pat", "GET", `/api/sprints?team=${team}`)).sprints as Json[];
  const cap = async (name: string) => {
    const s = (await sprints()).find((x) => x.name === name);
    const t = await ok("pat", "GET", `/api/capacity?sprint=${s.id}`);
    return Object.fromEntries(t.rows.map((r: Json) => [r.name, r.completed_sp]));
  };
  const sync = () => ok("pat", "POST", "/api/integrations/jira/sprints", { team_id: team });

  inOrder({
    async test_1_admin_sets_a_board_per_team() {
      await b.setupJira();
      team = (await ok("admin", "POST", "/api/teams", { name: "Platform" })).id;
      other = (await ok("admin", "POST", "/api/teams", { name: "Mobile" })).id;
      for (const login of ["pat", "priya@example.mil", "sam", "mo"]) id[login] = (await ok(login, "GET", "/api/me")).person.id;
      await ok("admin", "PATCH", `/api/people/${id.pat}`, { team_id: team, role: "pm" });
      await ok("admin", "PATCH", `/api/people/${id["priya@example.mil"]}`, { team_id: team, name: "Priya" });
      await ok("admin", "PATCH", `/api/people/${id.sam}`, { team_id: team, name: "Sam Lee" });
      await ok("admin", "PATCH", `/api/people/${id.mo}`, { team_id: other });
      // Only with the admin token, and only numbers.
      let [code] = await b.call("PUT", "/api/integrations/jira", { boards: { [team]: "7" } }, { "Remote-User": "admin", "X-Admin-Token": "nope" });
      expect(code).toBe(403);
      // A bad board refuses the whole save: a new token in it isn't kept either.
      [code] = await b.call("PUT", "/api/integrations/jira", { token: "other-token", boards: { [team]: "7; DROP" } }, { "Remote-User": "admin" });
      expect(code).toBe(400);
      expect((await b.call("POST", "/api/integrations/jira/test", {}))[1].ok).toBe(true);
      const j = await b.setupJira({ boards: { [team]: "7", [other]: 9 } });
      expect(j.boards).toEqual([{ team_id: other, team: "Mobile", board_id: "9" }, { team_id: team, team: "Platform", board_id: "7" }]);
      // Only the connection test above called Jira.
      expect(b.fake.reqs.map((r) => r.path)).toEqual(["/rest/api/2/myself"]);
    },

    async test_2_sync_fills_sprints_and_completed_sp() {
      const [code, r] = await as("priya@example.mil", "POST", "/api/integrations/jira/sprints", { team_id: team });
      expect([code, r.error]).toEqual([403, "Only an admin or the team's PM can sync sprints from Jira"]);
      const st = await sync();
      expect([st.board_id, st.error, st.created, st.ts > 0]).toEqual(["7", null, 5, true]);
      expect((await sprints()).map((s) => [s.name, s.start, s.end, s.ext_id, s.board_id]))
        .toEqual([["PLAT 1", sday("2026-11-02"), sday("2026-11-13"), "101", "7"], ["PLAT 2", sday("2026-11-16"), sday("2026-11-27"), "102", "7"],
          ["PLAT 3", sday("2026-11-30"), sday("2026-12-11"), "103", "7"], ["PLAT 5", sday("2026-12-16"), sday("2026-12-22"), "105", "7"],
          ["PLAT 6", sday("2026-12-23"), sday("2026-12-30"), "106", "7"]]);
      // Jira's Wednesday-to-Wednesday sprints share a day: the earlier one ends the day before, and the report says so.
      expect(st.trimmed).toEqual([{ sprint: "PLAT 5", end: sday("2026-12-22") }]);
      // Done issues only, by email (Priya) or display name (Sam); another project's issue doesn't count.
      expect(await cap("PLAT 1")).toEqual({ pat: 0, Priya: 8, "Sam Lee": 2 });
      expect(await cap("PLAT 2")).toEqual({ pat: 0, Priya: 0, "Sam Lee": 1.5 });
      expect(await cap("PLAT 3")).toEqual({ pat: null, Priya: null, "Sam Lee": null });
      expect(st.unmatched).toEqual([{ sprint: "PLAT 1", who: "Zoe Park", sp: 4 }]);
      expect(st.pending).toEqual([]);
      // Read only toward Jira.
      expect(b.fake.writes()).toEqual([]);
      // Velocity counts the synced numbers.
      const v = await ok("pat", "GET", `/api/velocity?team=${team}`);
      const priya = v.people.find((p: Json) => p.name === "Priya");
      // PLAT 2 is past its end but still active in Jira, so it hasn't ended (#745).
      expect(priya.sprints.map((s: Json) => s.completed_sp)).toEqual([8]);
      expect((await sprints()).map((s) => [s.name, s.state, s.tracker])).toEqual([["PLAT 1", "closed", "jira"], ["PLAT 2", "active", "jira"], ["PLAT 3", "planned", "jira"],
        ["PLAT 5", "planned", "jira"], ["PLAT 6", "planned", "jira"]]);
      // With a Jira board the team's cadence makes no sprints of its own (DECISIONS 88).
      const before = (await sprints()).length;
      await ok("pat", "PUT", "/api/sprints/cadence", { team_id: team, weeks: 2, first: sday("2026-11-02"), pattern: "Sprint {n}", first_n: 1, ahead: 3 });
      expect((await sprints()).length).toBe(before);
      // Members see when it last synced, but not the PM's lists.
      const m = await ok("priya@example.mil", "GET", `/api/integrations/jira/sprints?team=${team}`);
      expect([m.ts, m.unmatched, m.can_sync]).toEqual([st.ts, [], false]);
    },

    async test_3_renames_and_dates_follow_jira_but_hand_edits_wait() {
      const p1 = (await sprints())[0];
      const t = await ok("pat", "GET", `/api/capacity?sprint=${p1.id}`);
      const sam = t.rows.find((r: Json) => r.name === "Sam Lee");
      await ok("pat", "PATCH", `/api/capacity/${p1.id}/${id.sam}`, { completed_sp: 6, rev: sam.rev });
      b.fake.agile.sprints[1].name = "PLAT 2 (renamed)";
      b.fake.agile.sprints[1].endDate = sday("2026-11-26T17:00:00.000Z");
      b.fake.agile.sprints[0].state = "closed";
      b.fake.agile.issues[101]!.push({ key: "PLAT-8", status: "Done", sp: 1, who: { displayName: "Sam Lee" } },
        { key: "PLAT-9", status: "Done", sp: 2, who: { emailAddress: "priya@example.mil", displayName: "P. Shah" } });
      const st = await sync();
      expect([st.created, st.updated]).toEqual([0, 1]);
      const s2 = (await sprints())[1];
      expect([s2.name, s2.end]).toEqual(["PLAT 2 (renamed)", sday("2026-11-26")]);
      // Priya still had Jira's last number, so hers follows; Sam's was typed by hand, so it waits for the PM.
      expect(await cap("PLAT 1")).toEqual({ pat: 0, Priya: 10, "Sam Lee": 6 });
      expect(st.pending).toEqual([{ sprint_id: p1.id, sprint: "PLAT 1", field: "completed_sp", person_id: id.sam, name: "Sam Lee", have: 6, jira: 3 }]);
      const after = await ok("pat", "POST", "/api/integrations/jira/sprints/accept", { team_id: team, sprint_id: p1.id, field: "completed_sp", person_id: id.sam });
      expect(after.pending).toEqual([]);
      expect((await cap("PLAT 1"))["Sam Lee"]).toBe(3);
    },

    async test_4_a_renamed_sprint_in_chains_is_kept() {
      const s3 = (await sprints())[2];
      await ok("pat", "PATCH", `/api/sprints/${s3.id}`, { name: "Hardening", rev: s3.rev });
      b.fake.agile.sprints[2].name = "PLAT 3 (Jira)";
      const st = await sync();
      expect((await sprints())[2].name).toBe("Hardening");
      expect(st.pending).toEqual([{ sprint_id: s3.id, sprint: "Hardening", field: "name", have: "Hardening", jira: "PLAT 3 (Jira)" }]);
      await ok("pat", "POST", "/api/integrations/jira/sprints/accept", { team_id: team, sprint_id: s3.id, field: "name" });
      const taken = (await sprints())[2];
      expect(taken.name).toBe("PLAT 3 (Jira)");
      // accepting again (a double click) changes nothing: same rev
      await ok("pat", "POST", "/api/integrations/jira/sprints/accept", { team_id: team, sprint_id: s3.id, field: "name" });
      expect((await sprints())[2].rev).toBe(taken.rev);
      // Every synced change is in the team's history.
      const h = await ok("pat", "GET", `/api/team/history?team=${team}&limit=50`);
      expect(JSON.stringify(h)).toContain("PLAT 3 (Jira)");
    },

    async test_4b_its_state_follows_jira_until_someone_changes_it_here() {
      const at = async (n: number) => (await sprints())[n]!, state = async (n: number) => (await at(n)).state;
      // Completed early in Jira: closed here, ending that day, with its planned end kept. Nobody here closed it.
      Object.assign(b.fake.agile.sprints[1], { state: "closed", completeDate: sday("2026-11-24T10:00:00.000Z") });
      expect((await sync()).pending).toEqual([]);
      expect(await at(1)).toMatchObject({ state: "closed", end: sday("2026-11-24"), planned_end: sday("2026-11-27"), closed_by: null });
      // Started here first: that stays, and Jira's differs until the PM takes it.
      const s3 = await at(2);
      await ok("pat", "POST", `/api/sprints/${s3.id}/start`, { rev: s3.rev });
      const st = await sync();
      expect([await state(2), st.pending]).toEqual(["active", [{ sprint_id: s3.id, sprint: s3.name, field: "state", have: "active", jira: "planned" }]]);
      await ok("pat", "POST", "/api/integrations/jira/sprints/accept", { team_id: team, sprint_id: s3.id, field: "state" });
      expect(await state(2)).toBe("planned");
      // Its state is Jira's whatever the team's setting, and nothing here ever writes to Jira.
      await ok("pat", "PUT", "/api/sprints/mode", { team_id: team, by_hand: false });
      expect(await state(1)).toBe("closed");
      b.fake.agile.sprints[2]!.state = "active";
      await sync();
      expect(await state(2)).toBe("active");
      expect(b.fake.writes()).toEqual([]);
    },

    async test_4c_a_sprint_jira_no_longer_updates_goes_by_the_teams_own_setting() {
      const { today } = await ok("pat", "GET", "/api/health");
      const plat1 = b.fake.agile.sprints[0]!, st1 = plat1.state;
      plat1.state = "active";
      await sync();
      const said = async () => (await sprints()).map(s => [s.state, s.tracker]), was = await said(), dates = (await sprints()).map(s => [dateState(s as { start: string; end: string }, today), null]);
      expect([was[0], dates[0]]).toEqual([["active", "jira"], ["closed", null]]);
      await b.setupJira({ enabled: false });
      expect(await said()).toEqual(dates);
      await b.setupJira({ boards: { [team]: "9" } });
      expect(await said()).toEqual(dates);
      await b.setupJira({ boards: { [team]: "7" } });
      expect(await said()).toEqual(was);
      plat1.state = st1;
      await sync();
    },

    async test_4d_sprints_renumbered_in_jira_keep_their_tasks() {
      const [p5, p6] = [b.fake.agile.sprints.find(s => s.name === "PLAT 5")!, b.fake.agile.sprints.find(s => s.name === "PLAT 6")!];
      const pid = (await ok("admin", "POST", "/api/plans", { name: "Shift", data: { title: "Shift", items: [{ id: "o", type: "obj", name: "O" }, { id: "f", type: "feat", parent: "o", name: "F" },
        { id: "a", type: "task", parent: "f", name: "A", sprint: "PLAT 5" }, { id: "b", type: "task", parent: "f", name: "B", sprint: "PLAT 6" }] } })).id;
      await ok("admin", "PATCH", `/api/plans/${pid}`, { team });
      const at = async () => (await ok("admin", "GET", `/api/plans/${pid}`)).data.items.slice(2).map((i: Json) => i.sprint);
      [p5.name, p6.name] = ["PLAT 6", "PLAT 7"];
      await sync();
      expect(await at()).toEqual(["PLAT 6", "PLAT 7"]);
      // Two that swap names, and one save with a History line for each.
      [p5.name, p6.name] = ["PLAT 7", "PLAT 6"];
      await sync();
      expect(await at()).toEqual(["PLAT 7", "PLAT 6"]);
      const log = await ok("admin", "GET", `/api/plans/${pid}/changes?limit=2`);
      expect(log.map((r: Json) => [r.field, r.old, r.new, r.rev === log[0].rev]).sort()).toEqual([["Sprint renamed", "PLAT 6", "PLAT 7", true], ["Sprint renamed", "PLAT 7", "PLAT 6", true]]);
      [p5.name, p6.name] = ["PLAT 5", "PLAT 6"];
      await sync();
      expect(await at()).toEqual(["PLAT 5", "PLAT 6"]);
    },

    async test_4e_a_pull_keeps_the_name_given_here() {
      const pid = await b.newPlan(), s5 = (await sprints()).find(s => s.name === "PLAT 5")!, issue = b.fake.issues["PLAT-11"]!, was = issue.sprints;
      await ok("admin", "PATCH", `/api/plans/${pid}`, { team });
      const pull = async () => {
        const st = await ok("admin", "POST", `/api/plans/${pid}/sync`, {}), S = norm((await ok("admin", "GET", `/api/plans/${pid}`)).data) as Plan;
        syncApply(S, st as Parameters<typeof syncApply>[1]);
        return S.items.find(i => i.key === "PLAT-11")!.sprint;
      };
      issue.sprints = [{ id: 105, name: "PLAT 5", state: "active" }];
      expect(await pull()).toBe("PLAT 5");
      const named = await ok("pat", "PATCH", `/api/sprints/${s5.id}`, { name: "Hardening 2", rev: s5.rev });
      expect(await pull()).toBe("Hardening 2");
      // Older pulls have no sprint id: the name Jira last sent finds it.
      issue.sprints = [{ name: "PLAT 5", state: "active" }];
      expect(await pull()).toBe("Hardening 2");
      // A plan of no team keeps Jira's name.
      await ok("admin", "PATCH", `/api/plans/${pid}`, { team: null });
      expect(await pull()).toBe("PLAT 5");
      await ok("pat", "PATCH", `/api/sprints/${s5.id}`, { name: "PLAT 5", rev: named.rev });
      issue.sprints = was;
    },

    async test_4f_jira_cant_give_a_sprint_a_name_another_has() {
      const at = (n: string) => b.fake.agile.sprints.find(s => s.name === n)!, p2 = at("PLAT 2"), s2 = (await sprints())[1]!, s5 = (await sprints()).find(s => s.name === "PLAT 5")!;
      const named = await ok("pat", "PATCH", `/api/sprints/${s5.id}`, { name: "Hardening", rev: s5.rev });
      p2.name = "Hardening";
      // Still so on the next sync, not only the first.
      for (const st of [await sync(), await sync()]) {
        expect((await sprints())[1]!.name).toBe("PLAT 2");
        expect(st.pending.filter((p: Json) => p.sprint_id === s2.id)).toEqual([{ sprint_id: s2.id, sprint: "PLAT 2", field: "name", have: "PLAT 2", jira: "Hardening" }]);
      }
      const take = () => as("pat", "POST", "/api/integrations/jira/sprints/accept", { team_id: team, sprint_id: s2.id, field: "name" });
      expect(await take()).toMatchObject([400, { error: expect.stringMatching(/^Hardening is already a sprint's name/) }]);
      expect((await sprints())[1]!.name).toBe("PLAT 2");
      // Free again, it can be taken.
      await ok("pat", "PATCH", `/api/sprints/${s5.id}`, { name: "PLAT 5", rev: named.rev });
      expect((await take())[0]).toBe(200);
      expect((await sprints())[1]!.name).toBe("Hardening");
      p2.name = "PLAT 2";
      await sync();
      // A new one of a name in use comes in numbered.
      const t = (await ok("admin", "POST", "/api/teams", { name: "Twice" })).id;
      await ok("admin", "POST", "/api/sprints", { team_id: t, name: "plat 1", start: "2039-01-03", end: "2039-01-14" });
      await b.setupJira({ boards: { [t]: "7" } });
      await ok("admin", "POST", "/api/integrations/jira/sprints", { team_id: t });
      expect((await ok("admin", "GET", `/api/sprints?team=${t}`)).sprints.map((s: Json) => s.name)).toEqual(["PLAT 1 (2)", "PLAT 2", expect.any(String), "PLAT 5", "PLAT 6", "plat 1"]);
      await b.setupJira({ boards: { [t]: "" } });
    },

    async test_5_hand_made_sprint_on_the_same_dates_is_linked() {
      // Board 9 is in a project the admin doesn't allow.
      const [code, r] = await as("admin", "POST", "/api/integrations/jira/sprints", { team_id: other });
      expect([code, r.error]).toEqual([502, "Board 9 is not in a project an admin allows for Jira"]);
      expect(r.error_ts).toBeGreaterThan(0);
      // Moved to board 7, a sprint typed for PLAT 1's dates is linked, not doubled.
      const typed = (await ok("admin", "POST", "/api/sprints", { team_id: other, name: "M1", start: sday("2026-11-02"), end: sday("2026-11-13") }));
      await b.setupJira({ boards: { [other]: "7" } });
      const st = await ok("admin", "POST", "/api/integrations/jira/sprints", { team_id: other });
      const list = (await ok("admin", "GET", `/api/sprints?team=${other}`)).sprints;
      expect(list.map((s: Json) => [s.id === typed.id, s.name, s.ext_id])).toEqual([[true, "M1", "101"], [false, "PLAT 2", "102"], [false, "PLAT 3", "103"], [false, "PLAT 5", "105"], [false, "PLAT 6", "106"]]);
      expect(st.pending.filter((p: Json) => p.field === "name")).toEqual([{ sprint_id: typed.id, sprint: "M1", field: "name", have: "M1", jira: "PLAT 1" }]);
      // No board: nothing to sync.
      await b.setupJira({ boards: { [other]: "" } });
      const [c2] = await as("admin", "POST", "/api/integrations/jira/sprints", { team_id: other });
      expect(c2).toBe(409);
    },
  }, test);
});
