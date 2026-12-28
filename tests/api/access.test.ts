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
      expect([p.access, p.my_access, p.manage_access, p.owner]).toEqual(["open", "manage", true, true]);
      // open: everyone signed in sees, edits and may rename it, as before
      const nia = (await as(NIA, "GET", "/api/plans")).find((x: Json) => x.id === pid);
      expect([nia.access, nia.my_access, nia.manage_access, nia.owner]).toEqual(["open", "manage", false, false]);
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
      expect([log[0].field, log[0].old, log[0].new]).toEqual(["Access", "Open to everyone", "Restricted"]);
      // Who was let in is for the admins' audit log only.
      expect((await as(ADA, "GET", "/api/audit?action=plan_access")).entries[0]).toMatchObject({ before: "Everyone", after: "Only those listed: Sam Member (can view), Pat Manager (can edit)" });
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
      // an external following an item in it shows only that it is unavailable: no name, no dates (#380)
      const h = await as(MO, "GET", `/api/plans/${pid}`), hd = data("Hush");
      hd.items[2].due = "2031-01-15"; hd.items[2].status = "doing";
      await as(MO, "PUT", `/api/plans/${pid}`, { data: hd, base_rev: h.rev });
      const fd = { ...plan(), items: [...plan().items, { id: "x1", type: "ext", parent: null, name: "Their work", status: "committed", due: "2030-01-01", deps: [], xref: { plan: pid, item: "t1" } }] };
      const mine = await as(NIA, "POST", "/api/plans", { name: "Follower", data: fd });
      const seen = await as(NIA, "GET", `/api/plans/${mine.id}`);
      // the same state as a plan that doesn't exist, so it tells nothing of which plan ids do
      expect(seen.xrefs).toEqual({ x1: { state: "unavailable" } });
      expect([seen.data.items[3].status, seen.data.items[3].due]).toEqual(["pending", ""]);
      expect(JSON.stringify(seen).includes("Hush") || JSON.stringify(seen).includes("2031-01-15")).toBe(false);
      const sam = await as(SAM, "GET", `/api/plans/${mine.id}`);
      expect([sam.xrefs, sam.data.items[3].status, sam.data.items[3].due]).toEqual([{ x1: { state: "ok", plan_name: "Hush", name: "Task" } }, "committed", "2031-01-15"]);
      // the Portfolio neither lists nor counts it, asked for by id or not (#379)
      expect(await as(NIA, "GET", `/api/portfolio?plans=${pid}`)).toEqual({ plans: [] });
      expect((await as(NIA, "GET", "/api/portfolio")).plans.some((x: Json) => x.id === pid)).toBe(false);
      expect((await as(SAM, "GET", `/api/portfolio?plans=${pid}`)).plans.map((x: Json) => x.name)).toEqual(["Hush"]);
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
      expect([c, r.error]).toEqual([403, "Only the plan's managers can change who has access"]);      expect(await call(SAM, "POST", `/api/plans/${pid}/reports`, { rag: "green", data: {} })).toEqual([403, { error: VIEW_ONLY }]);
      await as(SAM, "GET", `/api/plans/${pid}/reports`);
      expect(await call(NIA, "GET", `/api/plans/${pid}/reports`)).toEqual([404, { error: "Plan not found" }]);
      // a viewer may read and post item comments (decision 120); someone who can't view the plan gets 404
      const posted = await as(SAM, "POST", `/api/plans/${pid}/items/t1/comments`, { body: "Looks good" });
      expect((await as(SAM, "GET", `/api/plans/${pid}/items/t1/comments`)).comments.some((x: Json) => x.body === "Looks good")).toBe(true);
      await as(SAM, "GET", `/api/plans/${pid}/comments`);
      // and watch it (#627), which changes nothing in the plan
      expect((await call(SAM, "PUT", `/api/plans/${pid}/watch`, { on: true, item: "t1" }))[0]).toBe(200);
      expect((await as(SAM, "GET", `/api/plans/${pid}`)).rev).toBe(p.rev);
      expect((await call(NIA, "PUT", `/api/plans/${pid}/watch`, { on: true, item: "t1" }))[0]).toBe(404);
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
      const p2 = await as(PAT, "GET", `/api/plans/${pid}`);
      expect(await call(PAT, "PUT", `/api/plans/${pid}`, { data: { ...p2.data, title: "Renamed" }, base_rev: p2.rev })).toEqual([403, { error: "Only a manager can rename this plan" }]);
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

    async test_8_only_an_admin_or_the_owner_transfers_a_plan_and_ownership_moves_manage() {
      const q = (await as(MO, "POST", "/api/plans", { name: "Handover" })).id;
      await as(MO, "PUT", `/api/plans/${q}/access`, { restricted: true, grants: [{ person: id[SAM], level: "view" }] });
      expect((await as(MO, "GET", `/api/plans/${q}/access`)).can_transfer).toBe(true);
      // a viewer, or someone who can't see it, can't
      expect(await call(SAM, "PUT", `/api/plans/${q}/owner`, { person: id[SAM] })).toEqual([403, { error: "Only an admin or the plan's owner can transfer it" }]);
      expect(await call(NIA, "PUT", `/api/plans/${q}/owner`, { person: id[NIA] })).toEqual([404, { error: "Plan not found" }]);
      expect(await call(MO, "PUT", `/api/plans/${q}/owner`, { person: "x" })).toEqual([400, { error: "person must be an id" }]);
      expect(await call(MO, "PUT", `/api/plans/${q}/owner`, { person: 99999 })).toEqual([404, { error: "Person not found" }]);
      // the owner hands it to Sam: Sam manages it, Mo keeps nothing on a restricted plan
      const r = await as(MO, "PUT", `/api/plans/${q}/owner`, { person: id[SAM] });
      // left with no access, the reply says only who owns it now
      expect(r).toEqual({ creator: { id: id[SAM], name: "Sam Member" }, my_access: "none", can_transfer: false, can_change: false });
      expect((await as(SAM, "GET", `/api/plans/${q}`)).my_access).toBe("manage");
      expect((await call(MO, "GET", `/api/plans/${q}`))[0]).toBe(404);
      const log = await as(SAM, "GET", `/api/plans/${q}/changes`);
      expect([log[0].field, log[0].old, log[0].new]).toEqual(["Owner", "Mo Member", "Sam Member"]);
      const au = (await as(ADA, "GET", "/api/audit?action=plan_owner")).entries[0];
      expect([au.who, au.target, au.before, au.after, au.plan.id]).toEqual(["Mo Member", "Handover", "Mo Member", "Sam Member", q]);
      // an admin can move any plan
      expect((await as(ADA, "PUT", `/api/plans/${q}/owner`, { person: id[PAT] })).creator.name).toBe("Pat Manager");
    },

    async test_9_field_locks_bind_editors_not_managers() {
      const p = await as(MO, "POST", "/api/plans", { name: "Locked", data: data("Locked") });
      await as(MO, "PUT", `/api/plans/${p.id}/access`, { restricted: true, grants: [{ person: id[NIA], level: "edit" }] });
      expect(await call(NIA, "PUT", `/api/plans/${p.id}/locks`, { locks: ["dates"] })).toEqual([403, { error: "Only the plan's managers can lock fields" }]);
      expect((await call(MO, "PUT", `/api/plans/${p.id}/locks`, { locks: ["nope"] }))[0]).toBe(400);
      expect(await as(MO, "PUT", `/api/plans/${p.id}/locks`, { locks: ["status", "dates"] })).toEqual({ locks: ["dates", "status"] });
      const cur = await as(NIA, "GET", `/api/plans/${p.id}`);
      expect(cur.locks).toEqual(["dates", "status"]);
      const edit = (f: Json) => ({ ...cur.data, items: cur.data.items.map((i: Json) => i.id === "t1" ? { ...i, ...f } : i) });
      expect(await call(NIA, "PUT", `/api/plans/${p.id}`, { data: edit({ due: "2030-01-01" }), base_rev: cur.rev }))
        .toEqual([403, { error: "Planned dates are locked on this plan: only its managers can change them" }]);
      // A removed task added back with a new date is still a locked change; two items sharing an id can't be checked.
      const readd = { ...cur.data, items: [...cur.data.items.filter((i: Json) => i.id !== "t1"), { ...cur.data.items.find((i: Json) => i.id === "t1"), due: "2030-01-01" }] };
      expect((await call(NIA, "PUT", `/api/plans/${p.id}`, { data: readd, base_rev: cur.rev }))[0]).toBe(403);
      expect(await call(NIA, "PUT", `/api/plans/${p.id}`, { data: { ...cur.data, items: [...cur.data.items, cur.data.items[2]] }, base_rev: cur.rev }))
        .toEqual([400, { error: "Each item needs its own id" }]);
      // A stale save gets the conflict, not the lock.
      expect((await call(NIA, "PUT", `/api/plans/${p.id}`, { data: edit({ due: "2030-01-01" }), base_rev: cur.rev - 1 }))[0]).toBe(409);
      expect((await as(NIA, "GET", "/api/plans")).find((x: Json) => x.id === p.id).locks).toEqual(["dates", "status"]);
      // A scenario (#409) may try a locked change out, but an editor can't apply it.
      const sc = await as(NIA, "POST", `/api/plans/${p.id}/scenarios`, { name: "Later" });
      const scd = await as(NIA, "GET", `/api/plans/${sc.id}`);
      await as(NIA, "PUT", `/api/plans/${sc.id}`, { data: { ...scd.data, items: scd.data.items.map((i: Json) => i.id === "t1" ? { ...i, due: "2030-01-01" } : i) }, base_rev: scd.rev });
      expect(await call(NIA, "POST", `/api/plans/${sc.id}/apply`, { base_rev: cur.rev }))
        .toEqual([403, { error: "Planned dates are locked on this plan: only its managers can change them" }]);
      const ok = await as(NIA, "PUT", `/api/plans/${p.id}`, { data: edit({ name: "Renamed task" }), base_rev: cur.rev });
      expect((await as(MO, "PUT", `/api/plans/${p.id}`, { data: edit({ status: "done" }), base_rev: ok.rev })).rev).toBe(ok.rev + 1);
    },
  }, test);

  test("presence: the plan list names who else has a plan open, only on plans you can view", async () => {
    const q = (await as(MO, "POST", "/api/plans", { name: "Busy" })).id;
    await as(MO, "GET", `/api/plans?open=${q}`);
    await as(SAM, "GET", `/api/plans?open=${q}`);
    const row = async (who: string) => (await as(who, "GET", "/api/plans")).find((x: Json) => x.id === q);
    // each sees the others, never themselves
    expect((await row(MO)).viewers).toEqual([{ id: id[SAM], name: "Sam Member" }]);
    expect((await row(SAM)).viewers).toEqual([{ id: id[MO], name: "Mo Member" }]);
    expect((await row(PAT)).viewers.map((v: Json) => v.name)).toEqual(["Mo Member", "Sam Member"]);
    // once restricted, someone who can't view it neither sees it nor shows up on it
    await as(MO, "PUT", `/api/plans/${q}/access`, { restricted: true, grants: [{ person: id[SAM], level: "view" }] });
    expect(await row(NIA)).toBeUndefined();
    await as(NIA, "GET", `/api/plans?open=${q}`);
    expect((await row(MO)).viewers).toEqual([{ id: id[SAM], name: "Sam Member" }]);
  });

  test("a copy of a restricted plan stays restricted (#624)", async () => {
    const src = (await as(MO, "POST", "/api/plans", { name: "Kept close", data: { ...plan("Kept objective"), title: "Kept close" } })).id;
    await as(MO, "PUT", `/api/plans/${src}/access`, { restricted: true, grants: [{ person: id[SAM], level: "view" }, { person: id[PAT], level: "edit" }] });
    await as(MO, "PUT", `/api/plans/${src}/locks`, { locks: ["status"] });
    // a viewer's copy: the copier owns it, the original's owner still manages it, the others keep their grants
    const c = await as(SAM, "POST", "/api/plans", { copy_from: src });
    expect([c.access, c.my_access, c.locks]).toEqual(["restricted", "manage", ["status"]]);
    expect(await as(SAM, "GET", `/api/plans/${c.id}/access`)).toMatchObject({ restricted: true, creator: { id: id[SAM], name: "Sam Member" },
      grants: [{ person: id[PAT], level: "edit" }, { person: id[MO], name: "Mo Member", level: "manage" }] });
    expect((await call(NIA, "GET", `/api/plans/${c.id}`))[0]).toBe(404);
    expect((await as(NIA, "GET", "/api/plans")).some((x: Json) => x.id === c.id)).toBe(false);
    expect((await as(PAT, "GET", `/api/plans/${c.id}`)).my_access).toBe("edit");
    // the owner's own copy has the same list; an open plan's copy is open
    expect((await as(MO, "GET", `/api/plans/${(await as(MO, "POST", "/api/plans", { copy_from: src })).id}/access`)).grants.map((g: Json) => g.person))
      .toEqual([id[SAM], id[PAT]]);
    const open = (await as(MO, "POST", "/api/plans", { name: "Open" })).id;
    expect((await as(SAM, "POST", "/api/plans", { copy_from: open })).access).toBe("open");
  });

  test("with only Dependencies locked, an editor adds items but can't link them (#628)", async () => {
    const p = await as(MO, "POST", "/api/plans", { name: "Links locked", data: { ...plan("Linked objective"), title: "Links locked" } });
    await as(MO, "PUT", `/api/plans/${p.id}/access`, { restricted: true, grants: [{ person: id[SAM], level: "edit" }] });
    await as(MO, "PUT", `/api/plans/${p.id}/locks`, { locks: ["links"] });
    const cur = await as(SAM, "GET", `/api/plans/${p.id}`);
    const add = (deps: Json[]) => ({ ...cur.data, items: [...cur.data.items, { id: "new1", type: "task", parent: cur.data.items[1].id, name: "New", status: "todo", deps }] });
    expect(await call(SAM, "PUT", `/api/plans/${p.id}`, { data: add([{ id: "t1" }]), base_rev: cur.rev }))
      .toEqual([403, { error: "Dependencies are locked on this plan: only its managers can change them" }]);
    expect((await as(SAM, "PUT", `/api/plans/${p.id}`, { data: add([]), base_rev: cur.rev })).rev).toBe(cur.rev + 1);
  });

  test("under a lock, a field the stored plan leaves out is its default; a real change is still refused (#769)", async () => {
    const FULL = { id: "t1", type: "FS", lag: 0, st: "auto", note: "" }, no = (what: string): [number, Json] => [403, { error: what === "Status" ? "Status is locked on this plan: only its managers can change it" : `${what} are locked on this plan: only its managers can change them` }];
    const SHAPES: Json[] = [{ id: "t1" }, { id: "t1", type: "FS" }, { id: "t1", type: "FS", lag: 0 }, { id: "t1", type: "FS", lag: 0, st: "auto" }, { id: "t1", type: "FS", lag: 0, note: "" }];
    const CHANGES: Json[] = [{ type: "SS" }, { lag: 2 }, { st: "blocked" }, { note: "waits on the vendor" }];
    const p = await as(MO, "POST", "/api/plans", { name: "Short links", data: { ...plan("Stored objective"), title: "Short links" } }), url = `/api/plans/${p.id}`;
    await as(MO, "PUT", `${url}/access`, { restricted: true, grants: [{ person: id[SAM], level: "edit" }, { person: id[PAT], level: "view" }] });
    await as(MO, "PUT", `${url}/locks`, { locks: ["links", "status"] });
    /** One save by `who`: the plan as they get it, changed by `edit`. */
    const save = async (who: string, edit: (item: Record<string, Json>) => void) => {
      const cur = await as(who, "GET", url), data = structuredClone(cur.data);
      edit(Object.fromEntries(data.items.map((i: Json) => [i.id, i])));
      return call(who, "PUT", url, { data, base_rev: cur.rev });
    };
    const stored = async (item: string) => (await as(SAM, "GET", url)).data.items.find((i: Json) => i.id === item);
    let n = 0;
    for (const shape of SHAPES) {
      // A manager writes the link in its short shape (locks don't bind managers); it is stored as sent.
      expect((await save(MO, i => { i.f1.deps = [shape] }))[0]).toBe(200);
      expect((await stored("f1")).deps).toEqual([shape]);
      // The editor's page fills the link in when it saves anything else: saved. And back in the short shape: saved.
      expect([shape, (await save(SAM, i => { i.f1.deps = [FULL]; i.t1.name = `Renamed ${++n}` }))[0]]).toEqual([shape, 200]);
      expect([(await stored("f1")).deps, (await stored("t1")).name]).toEqual([[FULL], `Renamed ${n}`]);
      expect([shape, (await save(SAM, i => { i.f1.deps = [shape]; i.t1.name = `Renamed ${++n}` }))[0]]).toEqual([shape, 200]);
      for (const change of CHANGES) {
        // From a field left out (or at its default) to another value: refused, and nothing is stored.
        expect([shape, change, await save(SAM, i => { i.f1.deps = [{ ...FULL, ...change }]; i.t1.name = "Sneaked in" })]).toEqual([shape, change, no("Dependencies")]);
        // From another value to the field left out: refused too. The manager, and an admin, may do both.
        expect((await save(n % 2 ? MO : ADA, i => { i.f1.deps = [{ ...shape, ...change }] }))[0]).toBe(200);
        expect([shape, change, await save(SAM, i => { i.f1.deps = [shape] })]).toEqual([shape, change, no("Dependencies")]);
        expect([shape, change, await save(SAM, i => { i.f1.deps = [FULL] })]).toEqual([shape, change, no("Dependencies")]);
        expect((await save(MO, i => { i.f1.deps = [shape] }))[0]).toBe(200);
      }
      expect([(await stored("f1")).deps, (await stored("t1")).name]).toEqual([[shape], `Renamed ${n}`]);
    }
    // Status: plan() stores the objective and the feature with none, and the manager takes the task's away.
    expect((await save(MO, i => { delete i.t1.status }))[0]).toBe(200);
    expect([(await stored("o1")).status, (await stored("f1")).status, (await stored("t1")).status]).toEqual([undefined, undefined, undefined]);
    expect((await save(SAM, i => { for (const x of Object.values(i)) x.status = "todo"; i.t1.name = "Statuses filled in" }))[0]).toBe(200);
    expect((await save(SAM, i => { for (const x of Object.values(i)) delete x.status; i.t1.name = "Statuses left out" }))[0]).toBe(200);
    expect(await save(SAM, i => { i.t1.status = "done" })).toEqual(no("Status"));
    expect((await save(MO, i => { i.t1.status = "done" }))[0]).toBe(200);
    expect(await save(SAM, i => { delete i.t1.status })).toEqual(no("Status"));
    expect(await save(SAM, i => { i.t1.status = "todo" })).toEqual(no("Status"));
    expect((await save(SAM, i => { i.t1.name = "Still editable" }))[0]).toBe(200);
    // A viewer still can't save, and someone the plan isn't shared with doesn't see it.
    const cur = await as(PAT, "GET", url);
    expect(await call(PAT, "PUT", url, { data: cur.data, base_rev: cur.rev })).toEqual([403, { error: VIEW_ONLY }]);
    expect((await call(NIA, "GET", url))[0]).toBe(404);
  });
});

describe("StarterPlanTest", () => {
  const { call, as } = demoServer();
  const starter = (who: string, name: string) => call(who, "POST", "/api/plans", { name, data: { ...plan("Learn the basics"), starter: true }, starter: true });
  const had = async (who: string) => (await as(who, "GET", "/api/me")).had_starter;

  test("behind a sign-in a starter plan is its person's alone, and each person gets one (#836)", async () => {
    expect([await had(NIA), await had(PAT)]).toEqual([false, false]);
    const [code, p] = await starter(NIA, "Nia Newcomer's starter plan");
    expect([code, p.name, p.access, p.my_access, p.manage_access, p.data.starter, p.updated_by]).toEqual([201, "Nia Newcomer's starter plan", "restricted", "manage", true, true, "Nia Newcomer"]);
    expect(await as(NIA, "GET", `/api/plans/${p.id}/access`)).toMatchObject({ restricted: true, creator: { name: "Nia Newcomer" }, grants: [] });
    // nobody else's list grows (#770): a PM and a member don't see it; an admin opens every plan
    for (const who of [PAT, MO, SAM]) {
      expect([who, (await call(who, "GET", `/api/plans/${p.id}`))[0], (await as(who, "GET", "/api/plans")).some((x: Json) => x.id === p.id)]).toEqual([who, 404, false]);
    }
    expect((await as(ADA, "GET", "/api/plans")).find((x: Json) => x.id === p.id).my_access).toBe("manage");
    // once: the second is refused and nothing is made, also after the first is archived and deleted
    expect([await had(NIA), await had(PAT)]).toEqual([true, false]);
    const again: [number, Json] = [409, { error: "You have already had your starter plan" }];
    expect(await starter(NIA, "Another")).toEqual(again);
    await as(NIA, "PATCH", `/api/plans/${p.id}`, { archived: true });
    await as(NIA, "DELETE", `/api/plans/${p.id}`);
    expect([await starter(NIA, "Another"), await had(NIA), (await as(NIA, "GET", "/api/plans")).length]).toEqual([again, true, 0]);
    // she shares hers like any plan she manages; someone else's first is still theirs
    const [, q] = await starter(PAT, "Pat Manager's starter plan");
    expect([q.access, (await call(NIA, "GET", `/api/plans/${q.id}`))[0]]).toEqual(["restricted", 404]);
    const nia = (await as(ADA, "GET", "/api/people")).find((x: Json) => x.login === NIA).id;
    await as(PAT, "PUT", `/api/plans/${q.id}/access`, { restricted: true, grants: [{ person: nia, level: "view" }] });
    expect((await as(NIA, "GET", `/api/plans/${q.id}`)).my_access).toBe("view");
    // an ordinary new plan is open to everyone, as before, and doesn't count as the starter
    const [, o] = await call(SAM, "POST", "/api/plans", { name: "Ordinary", data: plan() });
    expect([o.access, await had(SAM), (await call(NIA, "GET", `/api/plans/${o.id}`))[0]]).toEqual(["open", false, 200]);
  });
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

  test("without a sign-in a starter plan is an ordinary plan, as often as asked (#836)", async () => {
    for (const name of ["Starter plan", "Starter plan"]) {
      const [c, p] = await request(srv.port, "POST", "/api/plans", { name, data: { ...plan(), starter: true }, starter: true });
      expect([c, p.name, p.access, p.data.starter]).toEqual([201, name, undefined, true]);
    }
    expect((await api(srv.port, "GET", "/api/me")).had_starter).toBeUndefined();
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

describe("PlanAccessCrossPlanTest", () => {
  const { call, as } = demoServer();
  let pid = "", sam = 0;

  inOrder({
    async test_1_a_plan_only_mo_can_view() {
      sam = (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === SAM).id;
      pid = (await as(MO, "POST", "/api/plans", { name: "Private", data: plan("Secret objective") })).id;
      await as(MO, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [] });
    },

    async test_2_objectives_hide_its_item_names_and_refuse_new_links() {
      const { pis } = await as(MO, "GET", "/api/pis");
      const pi = pis[0].id;
      // Mo links it (Mo can view it); Sam, on the same team, sees the link but not its names
      const o = await as(ADA, "POST", "/api/objectives", { pi_id: pi, title: "Ship", planned_bv: 5, items: [{ plan: pid, item: "t1" }] });
      expect(o.items[0]).toMatchObject({ plan: pid, item: "t1", name: "Task" });
      const seen = (await as(SAM, "GET", `/api/objectives?pi=${pi}`)).objectives.find((x: Json) => x.id === o.id);
      expect(seen.items).toEqual([{ plan: pid, item: "t1", plan_name: null, name: null, type: null }]);
      // Pat, the PM, can't link a plan Pat can't view: it reads as not found
      expect(await call(PAT, "POST", "/api/objectives", { pi_id: pi, title: "X", planned_bv: 5, items: [{ plan: pid, item: "t1" }] }))
        .toEqual([400, { error: `Plan ${pid} not found` }]);
    },

    async test_3_retro_tasks_from_it_are_blank_to_others_and_cant_be_made_by_them() {
      const rid = (await as(MO, "POST", "/api/retros", { name: "Retro" })).id;
      const card = async () => {
        const b = await as(MO, "POST", `/api/retros/${rid}/cards`, { col: "actions", text: "Write a runbook" });
        return b.cards[b.cards.length - 1].id;
      };
      const c1 = await card(), c2 = await card();
      for (const who of [MO, SAM]) await as(who, "POST", `/api/retros/${rid}/join`);
      const board = await as(MO, "GET", `/api/retros/${rid}`);
      if (board.hidden && !board.revealed) await as(MO, "POST", `/api/retros/${rid}/reveal`);
      await as(MO, "POST", `/api/retros/${rid}/cards/${c1}/task`, { plan: pid, feature: "f1" });
      const mine = (await as(MO, "GET", `/api/retros/${rid}`)).cards.find((c: Json) => c.id === c1).task;
      expect([mine.plan_name, mine.status]).toEqual(["Private", "todo"]);
      const theirs = (await as(SAM, "GET", `/api/retros/${rid}`)).cards.find((c: Json) => c.id === c1).task;
      expect([theirs.plan_name, theirs.status, theirs.feature]).toEqual([null, null, ""]);
      expect(await call(SAM, "POST", `/api/retros/${rid}/cards/${c2}/task`, { plan: pid, feature: "f1" })).toEqual([404, { error: "Plan not found" }]);
    },

    async test_4_poker_stories_from_it_are_blank_to_others() {
      const sid = (await as(MO, "POST", "/api/poker", { name: "Refine" })).id;
      await as(MO, "POST", `/api/poker/${sid}/stories`, { stories: [{ plan: pid, item: "t1" }] });
      const st = (await as(SAM, "POST", `/api/poker/${sid}/join`)).stories[0];
      expect([st.title, st.key, st.desc, st.plan]).toEqual(["A task in a plan you can't view", "", "", null]);
      expect((await as(MO, "GET", `/api/poker/${sid}`)).stories[0].plan.name).toBe("Private");
      // a viewer of the plan sees it, and Undo/Save of points need edit
      await as(MO, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [{ person: sam, level: "view" }] });
      expect((await as(SAM, "GET", `/api/poker/${sid}`)).stories[0].plan.name).toBe("Private");
    },
  }, test);
});
