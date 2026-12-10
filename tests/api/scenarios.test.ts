// ScenarioTest (#409): a scenario is a draft plan forked from a live one, edited on its own revs, then applied onto the
// live plan as one version, or discarded. It shares the live plan's access and stays out of the plan list.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, plan, SAM, type Json } from "./helpers";

describe("ScenarioTest", () => {
  const { call, as } = demoServer();
  let live = "", sid = "";

  inOrder({
    async test_1_fork_a_scenario_and_edit_it_on_its_own() {
      live = (await as(MO, "POST", "/api/plans", { name: "Live", data: { ...plan("Goal"), title: "Live", sync: { int: "jira", scope: "ABC" } } })).id;
      const s = await as(MO, "POST", `/api/plans/${live}/scenarios`, { name: "  Hire two more  " });
      sid = s.id;
      expect([s.name, s.data.title, s.rev, s.scenario_of, s.scenario_rev, s.data.items.length, s.data.sync]).toEqual(["Hire two more", "Hire two more", 1, live, 1, 3, undefined]);
      const [c, r] = await call(MO, "POST", `/api/plans/${live}/scenarios`, { name: " " });
      expect([c, r.error]).toEqual([400, "Give the scenario a name"]);
      const [c2, r2] = await call(MO, "POST", `/api/plans/${sid}/scenarios`, { name: "Deeper" });
      expect([c2, r2.error]).toEqual([400, "A scenario can't have scenarios of its own"]);
      // edits to the scenario leave the live plan alone
      const d = (await as(MO, "GET", `/api/plans/${sid}`)).data;
      d.items[2].name = "Faster task";
      expect((await as(MO, "PUT", `/api/plans/${sid}`, { data: d, base_rev: 1 })).rev).toBe(2);
      expect((await as(MO, "GET", `/api/plans/${live}`)).data.items[2].name).toBe("Task");
      // listed under the live plan only, not with the plans
      expect((await as(MO, "GET", `/api/plans/${live}/scenarios`)).map((x: Json) => [x.id, x.scenario_of])).toEqual([[sid, live]]);
      expect((await as(MO, "GET", "/api/plans")).some((x: Json) => x.id === sid)).toBe(false);
      expect((await as(MO, "GET", "/api/search?q=faster")).items).toEqual([]);
    },

    async test_2_access_team_and_owner_are_the_live_plans() {
      const sam = (await as(SAM, "GET", "/api/me")).person.id;
      await as(MO, "PUT", `/api/plans/${live}/access`, { restricted: true, grants: [{ person: sam, level: "edit" }] });
      // an editor who forks doesn't own the draft: losing the live plan loses it too
      const mine = (await as(SAM, "POST", `/api/plans/${live}/scenarios`, { name: "Sam's" })).id;
      expect((await as(SAM, "GET", `/api/plans/${mine}`)).my_access).toBe("edit");
      await as(MO, "PUT", `/api/plans/${live}/access`, { restricted: true, grants: [] });
      for (const [who, path] of [[SAM, `/api/plans/${mine}`], [NIA, `/api/plans/${sid}`], [NIA, `/api/plans/${live}/scenarios`]] as const) {
        const [c, r] = await call(who, "GET", path);
        expect([c, r.error]).toEqual([404, "Plan not found"]);
      }
      for (const [method, path, body, msg] of [["PUT", "access", { restricted: false }, "access"], ["PUT", "owner", { person: sam }, "owner"], ["PATCH", "", { team: null }, "team"]] as const) {
        const [c, r] = await call(MO, method, `/api/plans/${mine}${path ? "/" + path : ""}`, body);
        expect([c, r.error]).toEqual([400, `A scenario has no ${msg} of its own; change it on the live plan`]);
      }
      // nor is it reachable from other plans' lookups
      const [c, r] = await call(MO, "POST", "/api/plans", { copy_from: mine });
      expect(c).toBe(201);
      expect(r.scenario_of).toBeUndefined();
      expect((await as(MO, "POST", `/api/plans/${mine}/discard`)).deleted).toBe(mine);
      expect((await call(MO, "GET", `/api/plans/${mine}`))[0]).toBe(404);
      await as(MO, "PUT", `/api/plans/${live}/access`, { restricted: false });
    },

    async test_3_an_archived_live_plan_closes_its_scenarios() {
      await as(MO, "PATCH", `/api/plans/${live}`, { archived: true });
      const [c, r] = await call(MO, "GET", `/api/plans/${sid}`);
      expect([c, r.error]).toEqual([400, "This scenario's plan is archived; restore it to open its scenarios"]);
      await as(MO, "PATCH", `/api/plans/${live}`, { archived: false });
      const audit = (await as(ADA, "GET", "/api/audit?action=scenario_discard")).entries;
      expect(audit[0]).toMatchObject({ who: "Mo Member", target: "Sam's", after: "Discarded" });
    },

    async test_4_apply_writes_it_onto_the_live_plan_as_one_version() {
      const [c, r] = await call(MO, "POST", `/api/plans/${live}/apply`);
      expect([c, r.error]).toEqual([400, "This plan is not a scenario"]);
      const now = (await as(MO, "GET", `/api/plans/${live}`)).rev;
      const [c1, r1] = await call(MO, "POST", `/api/plans/${sid}/apply`, {});
      expect([c1, r1.error]).toEqual([400, "base_rev is required: the live plan's rev you compared with"]);
      const [c2, r2] = await call(MO, "POST", `/api/plans/${sid}/apply`, { base_rev: now - 1 });
      expect([c2, r2.error, r2.rev]).toEqual([409, "conflict", now]);
      const a = await as(PAT, "POST", `/api/plans/${sid}/apply`, { base_rev: now });
      expect([a.plan, a.rev, a.changes]).toEqual([live, now + 1, 1]);
      const p = await as(MO, "GET", `/api/plans/${live}`);
      // the live plan keeps its title and tracker link
      expect([p.data.title, p.data.items[2].name, p.data.sync]).toEqual(["Live", "Faster task", { int: "jira", scope: "ABC" }]);
      expect((await as(MO, "GET", `/api/plans/${live}/versions`))[0].note).toBe('Applied scenario "Hire two more"');
      expect((await call(MO, "GET", `/api/plans/${sid}`))[0]).toBe(404);
    },

    async test_5_a_sample_plans_history_is_by_sample_data_and_its_scenarios_get_none() {
      const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
      const data = { ...plan("Goal"), sample: true };
      Object.assign(data.items.find((i: Json) => i.type === "task"), { status: "done", startedOn: day(-9), doneOn: day(-3) });
      const id = (await as(MO, "POST", "/api/plans", { name: "Sample", data })).id;
      const rows = (await as(MO, "GET", `/api/plans/${id}/changes`)) as Json[];
      expect(rows.filter(r => r.field === "Status").map(r => [r.user, r.new])).toEqual([["Sample data", "Done"], ["Sample data", "In progress"]]);
      expect(rows.find(r => r.field === "Plan created").user).toBe("Mo Member");
      expect((await as(MO, "GET", `/api/plans/${id}/versions`)).map((v: Json) => v.user)).toEqual(["Sample data"]);
      const sc = await as(MO, "POST", `/api/plans/${id}/scenarios`, { name: "Try" });
      expect([sc.data.sample, ((await as(MO, "GET", `/api/plans/${sc.id}/changes`)) as Json[]).map(r => r.field)]).toEqual([undefined, ["Plan created"]]);
    },
  }, test);
});
