// PisTest: PIs (#227) with demo sign-in's sample team: the seeded PI, creating, renaming and deleting PIs, which
// sprints belong (consecutive, one PI each), the IP sprint, who may change what, the change log and revisions, and
// the PI's capacity tables matching the Capacity tab's.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, type Json } from "./helpers";

describe("PisTest", () => {
  const { call, as, seq } = demoServer();
  const refused = async (who: string, method: string, path: string, body: Json, code: number, error: string) => {
    const [c, r] = await call(who, method, path, body);
    expect([c, r.error]).toEqual([code, error]);
  };
  let team = 0, ids: number[] = [], pi = 0, seeded = 0;

  inOrder({
    async test_1_the_sample_team_has_a_pi_over_four_sprints() {
      const list = await as(MO, "GET", "/api/sprints");
      team = list.team_id;
      ids = list.sprints.map((s: Json) => s.id);
      expect(list.pis.length).toBe(1);
      const p = list.pis[0];
      seeded = p.id;
      expect(p).toMatchObject({ name: "PI 1", team_id: team, ext_id: null, ip_sprint_id: null, rev: 1, sprint_ids: ids.slice(6, 10) });
      expect([p.start, p.end]).toEqual([list.sprints[6].start, list.sprints[9].end]);
      expect(p.workdays).toBeGreaterThan(30);
      expect(list.sprints.map((s: Json) => s.pi_id)).toEqual([null, null, null, null, null, null, seeded, seeded, seeded, seeded]);
      expect(await as(MO, "GET", "/api/pis")).toEqual({ team_id: team, can_edit: false, pis: list.pis });
      expect((await as(PAT, "GET", "/api/pis")).can_edit).toBe(true);
      expect(await as(NIA, "GET", "/api/pis")).toEqual({ team_id: null, can_edit: false, pis: [] });
    },

    async test_2_a_pm_creates_a_pi_and_takes_sprints_from_another() {
      const before = await seq();
      const p = await as(PAT, "POST", "/api/pis", { team_id: team, name: "  PI 0 ", ext_id: "77", sprint_ids: [ids[2], ids[0], ids[1]] });
      expect(p).toMatchObject({ name: "PI 0", ext_id: "77", sprint_ids: ids.slice(0, 3), ip_sprint_id: null, rev: 1 });
      pi = p.id;
      // Sprint 7 moves from PI 1 to the new PI, and PI 1's rev moves with it
      const moved = await as(PAT, "PATCH", `/api/pis/${pi}`, { rev: 1, sprint_ids: ids.slice(0, 7), ip_sprint_id: ids[6] });
      expect(moved).toMatchObject({ sprint_ids: ids.slice(0, 7), ip_sprint_id: ids[6], rev: 2 });
      expect(await as(MO, "GET", `/api/pis/${seeded}`)).toMatchObject({ sprint_ids: ids.slice(7, 10), rev: 2 });
      expect(await seq()).toBe(before + 3);
      const h = await as(PAT, "GET", `/api/team/history?team=${team}&limit=3`);
      expect(h.map((x: Json) => x.summary)).toEqual(["Pat Manager changed PI 0's sprints", "Pat Manager changed PI 1's sprints", "Pat Manager added PI 0"]);
    },

    async test_3_bad_pis_are_refused() {
      await refused(PAT, "POST", "/api/pis", { team_id: team, name: " " }, 400, "A PI needs a name");
      await refused(PAT, "POST", "/api/pis", { team_id: team, name: "X", sprint_ids: "1" }, 400, "sprint_ids must be a list of sprint ids");
      await refused(PAT, "POST", "/api/pis", { team_id: team, name: "X", sprint_ids: [999999] }, 400, "Sprint 999999 is not one of the team's sprints");
      await refused(PAT, "POST", "/api/pis", { team_id: team, name: "X", sprint_ids: [ids[7], ids[9]] }, 400, "A PI's sprints must follow each other: Sprint 9 is between them");
      await refused(PAT, "PATCH", `/api/pis/${seeded}`, { ip_sprint_id: ids[0] }, 400, "ip_sprint_id must be one of the PI's sprints");
      await refused(PAT, "PATCH", `/api/pis/${seeded}`, { ext_id: "x".repeat(65) }, 400, "ext_id must be text, at most 64 characters");
      // taking a sprint from the middle of another PI would split it
      await refused(PAT, "POST", "/api/pis", { team_id: team, name: "X", sprint_ids: [ids[8]] }, 400, "That would split PI 1: Sprint 9 would be between its sprints");
      expect((await as(MO, "GET", `/api/pis/${seeded}`)).sprint_ids).toEqual(ids.slice(7, 10));
      // a stale rev gets the PI as it is now
      const [c, r] = await call(PAT, "PATCH", `/api/pis/${pi}`, { rev: 1, name: "Old" });
      expect([c, r.error, r.rev, r.updated_by, r.current.name]).toEqual([409, "conflict", 2, "Pat Manager", "PI 0"]);
    },

    async test_4_members_see_but_cannot_change_and_other_teams_see_nothing() {
      const msg = "Only an admin or the team's PM can change PIs";
      await refused(MO, "POST", "/api/pis", { name: "Mine" }, 403, msg);
      await refused(MO, "PATCH", `/api/pis/${pi}`, { name: "Mine" }, 403, msg);
      await refused(MO, "DELETE", `/api/pis/${pi}`, {}, 403, msg);
      expect((await as(MO, "GET", `/api/pis/${pi}/capacity`)).can_edit).toBe(false);
      const t = (await as(ADA, "POST", "/api/teams", { name: "Mobile" })).id;
      const other = (await as(ADA, "POST", "/api/pis", { team_id: t, name: "M PI" })).id;
      await refused(PAT, "GET", `/api/pis/${other}`, undefined, 404, "PI not found");
      await refused(PAT, "PATCH", `/api/pis/${other}`, { name: "Ours" }, 404, "PI not found");
      await refused(PAT, "GET", `/api/pis?team=${t}`, undefined, 403, "You can only see your own team's PIs");
      await refused(ADA, "POST", "/api/pis", { team_id: t, name: "X", sprint_ids: [ids[0]] }, 400, `Sprint ${ids[0]} is not one of the team's sprints`);
    },

    async test_5_the_pi_capacity_is_the_capacity_tabs_per_sprint() {
      const c = await as(PAT, "GET", `/api/pis/${seeded}/capacity`);
      expect(c.tables.map((t: Json) => t.sprint.id)).toEqual(ids.slice(7, 10));
      for (const t of c.tables) {
        const one = await as(PAT, "GET", `/api/capacity?sprint=${t.sprint.id}`);
        expect([t.rows, t.totals, t.ended]).toEqual([one.rows, one.totals, one.ended]);
      }
      // members see only their own completed SP, as on the Capacity tab
      const m = await as(MO, "GET", `/api/pis/${seeded}/capacity`), mine = await as(MO, "GET", `/api/capacity?sprint=${ids[7]}`);
      expect(m.tables[0].rows).toEqual(mine.rows);
    },

    async test_6_renaming_and_deleting_keep_the_sprints() {
      expect(await as(ADA, "PATCH", `/api/pis/${pi}`, { rev: 2, name: "PI 2026.4", ext_id: "" })).toMatchObject({ name: "PI 2026.4", ext_id: null, rev: 3 });
      expect(await as(PAT, "DELETE", `/api/pis/${pi}`, { rev: 3 })).toEqual({ deleted: pi });
      await refused(PAT, "GET", `/api/pis/${pi}`, undefined, 404, "PI not found");
      const list = await as(PAT, "GET", "/api/sprints");
      expect(list.sprints.length).toBe(10);
      expect(list.sprints.slice(0, 7).every((s: Json) => s.pi_id === null)).toBe(true);
      const h = await as(PAT, "GET", `/api/team/history?team=${team}&limit=2`);
      expect(h.map((x: Json) => x.summary)).toEqual(["Pat Manager deleted PI 2026.4", "Ada Admin renamed PI 0 to PI 2026.4"]);
    },

    async test_7_a_pi_spans_at_most_a_year_and_keeps_repeating_sprints() {
      const t = (await as(ADA, "POST", "/api/teams", { name: "Web" })).id;
      const a = (await as(ADA, "POST", "/api/sprints", { team_id: t, name: "W1", start: "2032-01-05", end: "2032-01-16" })).id;
      const b = (await as(ADA, "POST", "/api/sprints", { team_id: t, name: "W2", start: "2033-01-03", end: "2033-01-14" })).id;
      await refused(ADA, "POST", "/api/pis", { team_id: t, name: "Long", sprint_ids: [a, b] }, 400, "A PI can span at most 365 days");
      await as(ADA, "DELETE", `/api/sprints/${a}`, {}); await as(ADA, "DELETE", `/api/sprints/${b}`, {});
      // a cadence change replaces repeating sprints that haven't started, but not those in a PI
      const r = await as(ADA, "PUT", "/api/sprints/cadence", { team_id: t, weeks: 2, first: "2031-12-15", pattern: "W {n}", first_n: 1, ahead: 3 });
      const made = r.sprints.map((s: Json) => s.id);
      const p = await as(ADA, "POST", "/api/pis", { team_id: t, name: "PI W", sprint_ids: made, ip_sprint_id: made[made.length - 1] });
      await as(ADA, "PUT", "/api/sprints/cadence", { team_id: t, weeks: 2, first: "2031-12-15", pattern: "Web {n}", first_n: 1, ahead: 3, rev: r.cadence.rev });
      expect(await as(ADA, "GET", `/api/pis/${p.id}`)).toMatchObject({ sprint_ids: made, ip_sprint_id: made[made.length - 1] });
    },
  }, test);

  test("a PI's sprints travel in the export", async () => {
    const r = await as(ADA, "GET", "/api/export");
    const td = r.team_data;
    expect(td.pis.find((x: Json) => x.name === "PI 1")).toMatchObject({ team: "Data platform", ip_start: null });
    expect(td.sprints.filter((s: Json) => s.pi === "PI 1").map((s: Json) => s.name)).toEqual(["Sprint 8", "Sprint 9", "Sprint 10"]);
  });

  test("a PI counts the objectives and votes that deleting it takes along (#580)", async () => {
    const p = await as(PAT, "POST", "/api/pis", { name: "PI temp" });
    expect([p.objectives, p.votes]).toEqual([0, 0]);
    await as(PAT, "POST", "/api/objectives", { pi_id: p.id, title: "Must survive", planned_bv: 5 });
    await as(MO, "PUT", "/api/objectives/vote", { pi_id: p.id, value: 4 });
    const list = await as(MO, "GET", "/api/sprints");
    expect(list.pis.find((x: Json) => x.id === p.id)).toMatchObject({ objectives: 1, votes: 1 });
    expect(await as(PAT, "GET", `/api/pis/${p.id}`)).toMatchObject({ objectives: 1, votes: 1 });
    await as(PAT, "DELETE", `/api/pis/${p.id}`, {});
    await refused(PAT, "GET", `/api/objectives?pi=${p.id}`, undefined, 404, "PI not found");
  });
});
