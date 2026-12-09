// PlanAccessTest: per-plan access (#375, decision 120). An open plan behaves as before; a restricted one answers 404
// to whoever can't view it (lists and search leave it out), 403 to a viewer's writes and to anyone but its managers
// changing access.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ARGS } from "./fakes";
import { ADA, api, demoServer, inOrder, MO, NIA, PAT, plan, removeDir, request, SAM, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

const VIEW_ONLY = "You can only view this plan; ask one of its managers for edit access";

describe("PlanAccessTest", () => {
  const { call, as } = demoServer();
  const id: Record<string, number> = {};
  let pid = "", team = 0;
  const data = (title: string) => ({ ...plan("Secret objective"), title });

  inOrder({
    async test_1_a_new_plan_is_open_and_records_its_creator() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      team = (await as(ADA, "GET", "/api/me")).team.id;
      const p = await as(MO, "POST", "/api/plans", { name: "Hush", data: data("Hush") });
      pid = p.id;
      expect([p.access, p.my_access, p.manage_access]).toEqual(["open", "manage", true]);
      // open: everyone signed in sees, edits and may rename it, as before
      const nia = (await as(NIA, "GET", "/api/plans")).find((x: Json) => x.id === pid);
      expect([nia.access, nia.my_access, nia.manage_access]).toEqual(["open", "manage", false]);
      const a = await as(NIA, "GET", `/api/plans/${pid}/access`);
      expect(a).toMatchObject({ restricted: false, creator: { id: id[MO], name: "Mo Member" }, grants: [], can_change: false });
    },

    async test_2_only_its_creator_an_admin_or_its_teams_pm_may_restrict_an_open_plan() {
      for (const who of [NIA, PAT, SAM]) {
        const [c, r] = await call(who, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [] });
        expect([who, c, r.error]).toEqual([who, 403, "Only the plan's managers can change who has access"]);
      }
      for (const [body, msg] of [[{}, "restricted must be true or false"], [{ restricted: true, grants: {} }, "grants must be a list"],
        [{ restricted: true, grants: [{ person: 1 }] }, "Each grant needs a level: view, edit or manage"],
        [{ restricted: true, grants: [{ person: 1, team: 1, level: "view" }] }, "Each grant names one person or one team"],
        [{ restricted: true, grants: [{ person: 99999, level: "view" }] }, "Person not found"],
        [{ restricted: true, grants: [{ team: 1, level: "view" }, { team: 1, level: "edit" }] }, "Each person or team can be granted once"]] as [Json, string][]) {
        const [c, r] = await call(MO, "PUT", `/api/plans/${pid}/access`, body);
        expect([c >= 400, r.error]).toEqual([true, msg]);
      }
      const r = await as(MO, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [{ person: id[SAM], level: "view" }, { person: id[PAT], level: "edit" }] });
      expect(r).toMatchObject({ restricted: true, my_access: "manage", can_change: true,
        grants: [{ person: id[SAM], name: "Sam Member", level: "view" }, { person: id[PAT], name: "Pat Manager", level: "edit" }] });
      const log = await as(MO, "GET", `/api/plans/${pid}/changes`);
      expect([log[0].field, log[0].old, log[0].new]).toEqual(["Access", "Open to everyone", "Restricted to 2 grants"]);
    },

    async test_3_a_plan_you_cant_view_is_not_found_anywhere() {
      expect((await as(NIA, "GET", "/api/plans")).some((x: Json) => x.id === pid)).toBe(false);
      for (const [method, path, body] of [["GET", `/api/plans/${pid}`], ["PUT", `/api/plans/${pid}`, { data: data("Hush") }],
        ["PATCH", `/api/plans/${pid}`, { name: "X" }], ["GET", `/api/plans/${pid}/versions`], ["GET", `/api/plans/${pid}/changes`],
        ["GET", `/api/plans/${pid}/access`], ["POST", `/api/plans/${pid}/restore`, { version_id: 1 }]] as [string, string, Json?][]) {
        const [c, r] = await call(NIA, method, path, body);
        expect([method, path, c, r.error]).toEqual([method, path, 404, "Plan not found"]);
      }
      const [cc, cr] = await call(NIA, "POST", "/api/plans", { copy_from: pid });
      expect([cc, cr.error]).toEqual([404, "Plan to copy not found"]);
      const s = await as(NIA, "GET", "/api/search?q=hush");
      expect(s.plans).toEqual([]);
      expect((await as(NIA, "GET", "/api/search?q=secret")).items).toEqual([]);
      expect((await as(SAM, "GET", "/api/search?q=hush")).plans).toEqual([{ id: pid, name: "Hush" }]);
      expect((await as(NIA, "GET", "/api/export")).plans.some((x: Json) => x.id === pid)).toBe(false);
      expect((await as(ADA, "GET", "/api/export")).plans.some((x: Json) => x.id === pid)).toBe(true);
    },

    async test_4_a_viewer_reads_but_every_write_is_refused() {
      const p = await as(SAM, "GET", `/api/plans/${pid}`);
      expect([p.my_access, p.manage_access, p.data.title]).toEqual(["view", false, "Hush"]);
      await as(SAM, "GET", `/api/plans/${pid}/versions`);
      await as(SAM, "GET", `/api/plans/${pid}/changes`);
      for (const [method, path, body] of [["PUT", `/api/plans/${pid}`, { data: data("Hush"), base_rev: p.rev }],
        ["POST", `/api/plans/${pid}/versions`, { note: "x" }], ["POST", `/api/plans/${pid}/restore`, { version_id: 1 }]] as [string, string, Json][]) {
        const [c, r] = await call(SAM, method, path, body);
        expect([method, path, c, r.error]).toEqual([method, path, 403, VIEW_ONLY]);
      }
      const [c, r] = await call(SAM, "PUT", `/api/plans/${pid}/access`, { restricted: false });
      expect([c, r.error]).toEqual([403, "Only the plan's managers can change who has access"]);      // a viewer may read and post item comments (decision 120); someone who can't view the plan gets 404
      const posted = await as(SAM, "POST", `/api/plans/${pid}/items/t1/comments`, { body: "Looks good" });
      expect((await as(SAM, "GET", `/api/plans/${pid}/items/t1/comments`)).comments.some((x: Json) => x.body === "Looks good")).toBe(true);
      await as(SAM, "GET", `/api/plans/${pid}/comments`);
      for (const [method, path, body] of [["GET", `/api/plans/${pid}/comments`], ["GET", `/api/plans/${pid}/items/t1/comments`],
        ["POST", `/api/plans/${pid}/items/t1/comments`, { body: "x" }], ["DELETE", `/api/plans/${pid}/comments/${posted.id}`]] as [string, string, Json?][]) {
        const [c, r] = await call(NIA, method, path, body);
        expect([method, path, c, r.error]).toEqual([method, path, 404, "Plan not found"]);
      }
      // Scrum poker saves points back to the plan, so a story from it needs edit access; a hidden plan isn't found
      const sid = (await as(SAM, "POST", "/api/poker", { name: "Refinement" })).id;
      expect(await call(SAM, "POST", `/api/poker/${sid}/stories`, { stories: [{ plan: pid, item: "t1" }] })).toEqual([403, { error: VIEW_ONLY }]);
      expect(await call(NIA, "POST", `/api/poker/${sid}/stories`, { stories: [{ plan: pid, item: "t1" }] })).toEqual([404, { error: "Plan not found" }]);
    },

    async test_5_an_editor_saves_but_only_managers_rename_delete_or_change_access() {
      const p = await as(PAT, "GET", `/api/plans/${pid}`);
      expect(p.my_access).toBe("edit");
      await as(PAT, "PUT", `/api/plans/${pid}`, { data: { ...p.data, items: [] }, base_rev: p.rev });
      for (const [method, body] of [["PATCH", { name: "Renamed" }], ["PATCH", { archived: true }], ["DELETE", undefined]] as [string, Json][]) {
        const [c, r] = await call(PAT, method, `/api/plans/${pid}`, body);
        expect([method, c, r.error]).toEqual([method, 403, "Only the plan's managers can do that"]);
      }
      // an admin always manages
      expect((await as(ADA, "GET", `/api/plans/${pid}`)).my_access).toBe("manage");
      await as(ADA, "PATCH", `/api/plans/${pid}`, { name: "Hush" });
    },

    async test_6_a_team_grant_counts_for_its_members_and_managers_cant_lock_themselves_out() {
      await as(MO, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [{ team, level: "view" }, { person: id[PAT], level: "manage" }] });
      expect((await as(SAM, "GET", `/api/plans/${pid}`)).my_access).toBe("view");
      const [nc] = await call(NIA, "GET", `/api/plans/${pid}`);
      expect(nc).toBe(404);
      const [c, r] = await call(PAT, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [{ team, level: "edit" }] });
      expect([c, r.error]).toEqual([400, "You can't take away your own manage access"]);
      // opening it again lets everyone back in
      await as(PAT, "PUT", `/api/plans/${pid}/access`, { restricted: false });
      expect((await as(NIA, "GET", `/api/plans/${pid}`)).my_access).toBe("manage");
    },

    async test_7_the_teams_pm_who_restricts_a_plan_keeps_managing_it() {
      const q = await as(ADA, "POST", "/api/plans", { name: "Team plan" });
      await as(ADA, "PATCH", `/api/plans/${q.id}`, { team });
      const r = await as(PAT, "PUT", `/api/plans/${q.id}/access`, { restricted: true, grants: [] });
      expect(r.grants).toEqual([{ person: id[PAT], name: "Pat Manager", level: "manage" }]);
      const [c] = await call(MO, "GET", `/api/plans/${q.id}`);
      expect(c).toBe(404);
    },
  }, test);
});

describe("PlanAccessWithoutSignInTest", () => {
  let tmp = "", srv: Server;
  beforeAll(async () => { tmp = tempDir(); srv = await startServer(tmp) });
  afterAll(async () => { await stopServer(srv); removeDir(tmp) });

  test("access control is off and can't be turned on", async () => {
    const p = await api(srv.port, "POST", "/api/plans", { name: "P" });
    expect([p.access, p.my_access]).toEqual([undefined, undefined]);
    const [c, r] = await request(srv.port, "PUT", `/api/plans/${p.id}/access`, { restricted: true, grants: [] });
    expect([c, r.error]).toEqual([400, "Plan access needs a sign-in proxy (--trust-user-header)"]);
  });
});

describe("PlanAccessIntegrationsTest", () => {
  let tmp = "", srv: Server;
  const call = (who: string, method: string, path: string, body?: Json) => request(srv.port, method, path, body, { "X-Demo-User": who });
  beforeAll(async () => { tmp = tempDir(); srv = await startServer(tmp, ["--demo-users", ...ARGS]) });
  afterAll(async () => { await stopServer(srv); removeDir(tmp) });

  test("a viewer can't pull or push, and a hidden plan isn't found", async () => {
    const sam = (await call(ADA, "GET", "/api/people"))[1].find((p: Json) => p.login === SAM).id;
    const pid = (await call(MO, "POST", "/api/plans", { name: "Linked" }))[1].id;
    expect((await call(MO, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [{ person: sam, level: "view" }] }))[0]).toBe(200);
    for (const path of ["sync", "push"]) {
      expect(await call(SAM, "POST", `/api/plans/${pid}/${path}`, {})).toEqual([403, { error: VIEW_ONLY }]);
    }
    expect(await call(NIA, "GET", `/api/plans/${pid}/sync`)).toEqual([404, { error: "Plan not found" }]);
    // past the access check: a viewer reads the sync state (this plan has no link)
    expect((await call(SAM, "GET", `/api/plans/${pid}/sync`))[0]).toBe(400);
  });
});
