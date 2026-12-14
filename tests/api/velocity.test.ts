// VelocityTest: per-person velocity (#107) with demo sign-in's sample people: each person's planned and completed SP
// over the team's last 8 ended sprints, for the team's PM and admins only.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, type Json } from "./helpers";

describe("VelocityTest", () => {

  const { call, as } = demoServer();

  inOrder({
    async test_1_the_pm_sees_each_persons_last_8_ended_sprints() {
      const r = await as(PAT, "GET", "/api/velocity");
      const all = (await as(PAT, "GET", "/api/sprints")).sprints, today = (await as(PAT, "GET", "/api/health")).today;
      expect(r.sprints.map((s: Json) => s.id)).toEqual(all.filter((s: Json) => s.end < today).slice(-8).map((s: Json) => s.id));
      expect(r.people.map((p: Json) => p.name)).toEqual(["Ada Admin", "Mo Member", "Pat Manager", "Sam Member"]);
      // the same numbers as each sprint's table
      const first = await as(PAT, "GET", `/api/capacity?sprint=${r.sprints[0].id}`);
      for (const p of r.people) {
        const row = first.rows.find((x: Json) => x.person_id === p.person_id);
        expect(p.sprints[0]).toEqual({ planned_sp: row.planned_sp, completed_sp: row.completed_sp, counted: true });
        expect(p.sprints.length).toBe(8);
      }
      // the sample history has OOO in past sprints, so available is below planned in some of them: ended sprints keep
      // the old rule (planned less days off, #106), so velocity history doesn't change under #493
      expect(all.some((s: Json) => s.end < today && s.totals.available_sp < s.totals.planned_sp)).toBe(true);
      for (const s of all.filter((x: Json) => x.end < today)) {
        const t = await as(PAT, "GET", `/api/capacity?sprint=${s.id}`);
        for (const r of t.rows) if (r.planned_sp !== null) expect(r.available_sp).toBe(Math.max(0, (r.base_sp ?? r.planned_sp) - r.ooo_days + r.worked_days));
      }
    },

    async test_2_only_the_teams_pm_and_admins_see_it() {
      const msg = "Only an admin or the team's PM can see velocity per person";
      for (const [who, path] of [[MO, "/api/velocity"], [NIA, "/api/velocity"]] as const) {
        const [c, r] = await call(who, "GET", path);
        expect([c, r.error]).toEqual([403, msg]);
      }
      const team = (await as(ADA, "GET", "/api/me")).team.id;
      expect((await as(ADA, "GET", `/api/velocity?team=${team}`)).people.length).toBe(4);
      const other = (await as(ADA, "POST", "/api/teams", { name: "Mobile" })).id;
      const [c, r] = await call(PAT, "GET", `/api/velocity?team=${other}`);
      expect([c, r.error]).toEqual([403, msg]);
      expect(await as(ADA, "GET", `/api/velocity?team=${other}`)).toEqual({ sprints: [], people: [] });
    },
  }, test);
});
