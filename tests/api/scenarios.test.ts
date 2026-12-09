// ScenarioTest (#409): a scenario is a draft plan forked from a live one, edited on its own revs, then applied onto the
// live plan as one version, or discarded. It shares the live plan's access and stays out of the plan list.
import { describe, expect, test } from "bun:test";
import { demoServer, inOrder, MO, NIA, PAT, plan, type Json } from "./helpers";

describe("ScenarioTest", () => {
  const { call, as } = demoServer();
  let live = "", sid = "";

  inOrder({
    async test_1_fork_a_scenario_and_edit_it_on_its_own() {
      live = (await as(MO, "POST", "/api/plans", { name: "Live", data: { ...plan("Goal"), title: "Live" } })).id;
      const s = await as(MO, "POST", `/api/plans/${live}/scenarios`, { name: "  Hire two more  " });
      sid = s.id;
      expect([s.name, s.data.title, s.rev, s.scenario_of, s.scenario_rev, s.data.items.length]).toEqual(["Hire two more", "Hire two more", 1, live, 1, 3]);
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

    async test_2_it_shares_the_live_plans_access() {
      await as(MO, "PUT", `/api/plans/${live}/access`, { restricted: true, grants: [] });
      const other = (await as(MO, "POST", `/api/plans/${live}/scenarios`, { name: "Private" })).id;
      for (const path of [`/api/plans/${other}`, `/api/plans/${live}/scenarios`]) {
        const [c, r] = await call(NIA, "GET", path);
        expect([c, r.error]).toEqual([404, "Plan not found"]);
      }
      expect((await as(MO, "POST", `/api/plans/${other}/discard`)).deleted).toBe(other);
      expect((await call(MO, "GET", `/api/plans/${other}`))[0]).toBe(404);
      await as(MO, "PUT", `/api/plans/${live}/access`, { restricted: false });
    },

    async test_3_apply_writes_it_onto_the_live_plan_as_one_version() {
      const [c, r] = await call(MO, "POST", `/api/plans/${live}/apply`);
      expect([c, r.error]).toEqual([400, "This plan is not a scenario"]);
      const now = (await as(MO, "GET", `/api/plans/${live}`)).rev;
      const [c2, r2] = await call(MO, "POST", `/api/plans/${sid}/apply`, { base_rev: now - 1 });
      expect([c2, r2.error, r2.rev]).toEqual([409, "conflict", now]);
      const a = await as(PAT, "POST", `/api/plans/${sid}/apply`, { base_rev: now });
      expect([a.plan, a.rev, a.changes]).toEqual([live, now + 1, 1]);
      const p = await as(MO, "GET", `/api/plans/${live}`);
      expect([p.data.title, p.data.items[2].name]).toEqual(["Live", "Faster task"]);
      expect((await as(MO, "GET", `/api/plans/${live}/versions`))[0].note).toBe('Applied scenario "Hire two more"');
      expect((await call(MO, "GET", `/api/plans/${sid}`))[0]).toBe(404);
    },
  }, test);
});
