// SharedTeamDataTest: live updates, revisions and change history for shared team data (#135), on people and teams,
// with demo sign-in's sample people.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, SAM, type Json } from "./helpers";

describe("SharedTeamDataTest", () => {
  const id: Record<string, number> = {};
  let dp = 0, web = 0;

  const { call, as, seq } = demoServer();
  const person = async (login: string) => (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === login);
  const team = async (tid: number) => (await as(ADA, "GET", "/api/teams")).find((t: Json) => t.id === tid);

  inOrder({
    async test_1_set_up_a_pm_of_another_team() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      dp = (await as(ADA, "GET", "/api/me")).team.id;
      web = (await as(ADA, "POST", "/api/teams", { name: "Web" })).id;
      await as(ADA, "PATCH", `/api/people/${id[SAM]}`, { team_id: web, role: "pm" });
      expect(await person(SAM)).toMatchObject({ team_id: web, role: "pm", rev: 2 });
    },

    async test_2_one_counter_polled_for_anything_new() {
      const s0 = await seq();
      expect((await as(MO, "GET", `/api/team/changes?since=${s0}`))).toEqual({ seq: s0, changes: [] });
      await as(PAT, "PATCH", `/api/teams/${dp}`, { name: "Data" });
      const r = await as(MO, "GET", `/api/team/changes?since=${s0}`);
      expect(r.seq).toBe(s0 + 1);
      expect(r.changes.map((c: Json) => [c.seq, c.kind, c.record_id, c.team_id])).toEqual([[s0 + 1, "team", String(dp), dp]]);
      // everyone signed in sees the people and teams lists change, whatever their team
      expect((await as(NIA, "GET", `/api/team/changes?since=${s0}`)).changes.length).toBe(1);
    },

    async test_3_stale_revision_gets_409_with_the_current_record() {
      const mo = await person(MO);
      const ok = await as(PAT, "PATCH", `/api/people/${mo.id}`, { name: "Mo A", rev: mo.rev });
      expect(ok.rev).toBe(mo.rev + 1);
      const s = await seq();
      const [code, r] = await call(ADA, "PATCH", `/api/people/${mo.id}`, { name: "Mo B", rev: mo.rev });
      expect([code, r.error, r.rev, r.updated_by, r.current.name, r.current.rev]).toEqual([409, "conflict", mo.rev + 1, "Pat Manager", "Mo A", mo.rev + 1]);
      expect((await person(MO)).name).toBe("Mo A");
      const t = await team(dp);
      const [tc, tr] = await call(ADA, "PATCH", `/api/teams/${dp}`, { name: "Platform", rev: t.rev - 1 });
      expect([tc, tr.current.name, tr.updated_by]).toEqual([409, "Data", "Pat Manager"]);
      const [dc] = await call(ADA, "DELETE", `/api/teams/${dp}`, { rev: t.rev - 1 });
      expect(dc).toBe(409);
      // someone who may not change the record gets 403 even with a stale rev, never the record behind a 409
      for (const [who, method, path, body] of [[SAM, "PATCH", `/api/people/${mo.id}`, { name: "X", rev: mo.rev }],
        [MO, "PATCH", `/api/people/${id[PAT]}`, { rev: 0 }], [SAM, "PATCH", `/api/teams/${dp}`, { name: "X", rev: t.rev - 1 }],
        [PAT, "DELETE", `/api/teams/${dp}`, { rev: t.rev - 1 }]] as [string, string, string, Json][]) {
        const [c, r] = await call(who, method, path, body);
        expect([who, path, c, r.current]).toEqual([who, path, 403, undefined]);
      }
      expect(await seq()).toBe(s); // nothing logged for refused saves
      // the current rev saves; no rev at all saves too (scripts)
      await as(ADA, "PATCH", `/api/people/${mo.id}`, { name: "Mo B", rev: mo.rev + 1 });
      await as(ADA, "PATCH", `/api/people/${mo.id}`, { name: "Mo Member" });
    },

    async test_4_every_change_is_logged_with_before_and_after() {
      const s = await seq();
      await as(PAT, "PATCH", `/api/people/${id[NIA]}`, { team_id: dp });
      await as(PAT, "PATCH", `/api/people/${id[NIA]}`, { role: "pm" });
      expect(await seq()).toBe(s + 2);
      const h = await as(PAT, "GET", `/api/team/history?team=${dp}&limit=2`);
      expect(h.map((c: Json) => c.summary)).toEqual(["Pat Manager made Nia Newcomer a PM", "Pat Manager added Nia Newcomer to Data"]);
      expect([h[1].by, h[1].kind, h[1].record_id, h[1].before.team_id, h[1].after.team_id]).toEqual(["Pat Manager", "person", String(id[NIA]), null, dp]);
      expect(typeof h[1].at).toBe("number");
      // a change that changes nothing is not logged
      await as(PAT, "PATCH", `/api/people/${id[NIA]}`, { role: "pm" });
      expect(await seq()).toBe(s + 2);
    },

    async test_5_role_matrix_on_every_shared_data_endpoint() {
      // [who, person record to rename (needs "self"), expected; team rename (needs "team"), expected]
      const matrix: [string, string, number, number][] = [
        ["admin", ADA, 200, 200],
        ["PM of the team", PAT, 200, 200],
        ["PM of another team", SAM, 403, 403],
        ["member, own record", MO, 200, 403],
      ];
      for (const [label, who, self, teamCode] of matrix) {
        // Mo is a member of Data platform; for the member row it is their own record
        const [c1] = await call(who, "PATCH", `/api/people/${id[MO]}`, { name: "Mo Member" });
        const [c2] = await call(who, "PATCH", `/api/teams/${dp}`, { name: "Data" });
        expect([label, c1, c2]).toEqual([label, self, teamCode]);
      }
      // a member on someone else's record, and someone with no team on a team's record and their own
      expect((await call(MO, "PATCH", `/api/people/${id[PAT]}`, { name: "Pat" }))[0]).toBe(403);
      await as(ADA, "PATCH", `/api/people/${id[NIA]}`, { team_id: null, role: "member" });
      expect((await call(NIA, "PATCH", `/api/people/${id[MO]}`, { name: "Mo" }))[0]).toBe(403);
      expect((await call(NIA, "PATCH", `/api/teams/${dp}`, { name: "Mine" }))[0]).toBe(403);
      expect((await call(NIA, "PATCH", `/api/people/${id[NIA]}`, { name: "Nia" }))[0]).toBe(200);
    },

    async test_6_history_for_pms_of_their_team_and_admins_of_all() {
      expect((await as(ADA, "GET", "/api/team/history")).length).toBeGreaterThan(5);
      expect((await as(ADA, "GET", `/api/team/history?team=${web}`))[0].summary).toBe("Ada Admin moved Sam Member from Data to Web and made them a PM");
      expect((await as(PAT, "GET", `/api/team/history?team=${dp}`)).length).toBeGreaterThan(0);
      for (const [who, q] of [[PAT, `?team=${web}`], [PAT, ""], [SAM, `?team=${dp}`], [MO, `?team=${dp}`], [NIA, ""]]) {
        const [code, r] = await call(who!, "GET", "/api/team/history" + q);
        expect([who, q, code, typeof r.error]).toEqual([who, q, 403, "string"]);
      }
      // someone moved out of a team still shows in that team's history; their later changes don't
      const h = await as(PAT, "GET", `/api/team/history?team=${dp}`);
      expect(h[0].summary).toBe("Ada Admin removed Nia Newcomer from Data and made them a member");
      expect((await as(ADA, "GET", "/api/team/history"))[0].summary).toBe("Nia renamed Nia Newcomer to Nia");
    },

    async test_7_deleting_a_team_logs_each_person_it_leaves() {
      const s = await seq();
      await as(ADA, "DELETE", `/api/teams/${web}`);
      const h = await as(ADA, "GET", `/api/team/history?team=${web}&limit=2`);
      expect(h.map((c: Json) => c.summary)).toEqual(["Ada Admin deleted team Web", "Ada Admin removed Sam Member from a deleted team"]);
      expect(await seq()).toBe(s + 2);
    },
  }, test);

  test("a team tells whoever may delete it what deleting it deletes (#581)", async () => {
    const t = (await as(ADA, "POST", "/api/teams", { name: "Holds" })).id;
    expect((await team(t)).holds).toEqual({ sprints: 0, pis: 0, objectives: 0, plans: 0 });
    const s = (await as(ADA, "POST", "/api/sprints", { team_id: t, name: "H1", start: "2031-05-05", end: "2031-05-16" })).id;
    const pi = (await as(ADA, "POST", "/api/pis", { team_id: t, name: "HP", sprint_ids: [s] })).id;
    await as(ADA, "POST", "/api/objectives", { pi_id: pi, title: "One", planned_bv: 3 });
    await as(ADA, "PUT", "/api/objectives/level", { team_id: t, level: "sprint" });
    await as(ADA, "POST", "/api/objectives", { team_id: t, period: `sprint:${s}`, title: "Two", planned_bv: 3 });
    const plan = (await as(ADA, "POST", "/api/plans", { name: "Held" })).id;
    await as(ADA, "PATCH", `/api/plans/${plan}`, { team: t });
    expect((await team(t)).holds).toEqual({ sprints: 1, pis: 1, objectives: 2, plans: 1 });
    // A PM sees their team without it: only an admin may delete a team.
    expect((await as(PAT, "GET", "/api/teams")).every((x: Json) => !("holds" in x))).toBe(true);
    await as(ADA, "DELETE", `/api/teams/${t}`);
    expect((await call(ADA, "GET", `/api/sprints/${s}`))[0]).toBe(404);
    expect((await call(ADA, "GET", `/api/pis/${pi}`))[0]).toBe(404);
  });
});
