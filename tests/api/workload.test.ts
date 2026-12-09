// WorkloadTest (#411): each person's available SP per sprint from the capacity table, next to the SP and tasks assigned
// to them in the team's plans, counting only plans the asker may view.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, PAT, type Json } from "./helpers";

describe("WorkloadTest", () => {

  const { call, as } = demoServer();
  let team = 0, sprint = "", pid = "";

  inOrder({
    async test_1_assigned_work_sits_next_to_capacity() {
      const list = await as(PAT, "GET", "/api/sprints"), today = (await as(PAT, "GET", "/api/health")).today;
      team = list.team_id;
      const running = list.sprints.filter((s: Json) => s.end >= today);
      sprint = running[0].name;
      const mo = (await as(MO, "GET", "/api/me")).person.id;
      const items = [
        { id: "a", type: "task", name: "A", sprint, sp: 3, owner: "Someone else", ownerId: mo },
        { id: "b", type: "task", name: "B", sprint, sp: 2, owner: "mo member", status: "done" },
        { id: "c", type: "task", name: "C", sprint, sp: 5 },
        { id: "d", type: "task", name: "D", sprint: "Not a sprint", sp: 8, ownerId: mo },
      ];
      pid = (await as(PAT, "POST", "/api/plans", { name: "Work", data: { title: "Work", items } })).id;
      await as(PAT, "PATCH", `/api/plans/${pid}`, { team });
      const w = await as(MO, "GET", "/api/workload");
      expect(w.sprints.map((s: Json) => s.name)).toEqual(running.slice(0, 6).map((s: Json) => s.name));
      expect(w.plans).toBeGreaterThanOrEqual(1);
      const row = w.people.find((p: Json) => p.person_id === mo), cap = (await as(PAT, "GET", `/api/capacity?sprint=${running[0].id}`)).rows.find((r: Json) => r.person_id === mo);
      // by person id, then by name (any case); a task without an owner is unassigned
      expect(row.sprints[0]).toEqual({ available_sp: cap.available_sp, planned_sp: cap.planned_sp, assigned_sp: 5, tasks: 2, done: 1 });
      expect(w.unassigned[0]).toEqual({ assigned_sp: 5, tasks: 1, done: 0 });
    },

    async test_2_only_plans_you_may_view_count() {
      await as(PAT, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [] });
      const w = await as(MO, "GET", "/api/workload"), mo = (await as(MO, "GET", "/api/me")).person.id;
      expect(w.people.find((p: Json) => p.person_id === mo).sprints[0].tasks).toBe(0);
      expect((await as(PAT, "GET", "/api/workload")).unassigned[0].tasks).toBe(1);
      const other = (await as(ADA, "POST", "/api/teams", { name: "Workload elsewhere" })).id;
      const [c, r] = await call(MO, "GET", `/api/workload?team=${other}`);
      expect([c, r.error]).toEqual([403, "You can only see your own team's workload"]);
      expect(sprint).not.toBe("");
    },
  }, test);
});
