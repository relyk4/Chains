// IdeasTest: Ideas (#390) with demo sign-in's sample people: a team's ideas with who asked, votes from people signed in
// and a status; only who added one, the team's PM or an admin changes it; promoting one makes a task or feature in a
// plan the person can edit, named in its notes, and links back; and the module can be turned off.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, plan, SAM, type Json } from "./helpers";

describe("IdeasTest", () => {
  const { call, as } = demoServer();
  let iid = "", pid = "";

  inOrder({
    async test_1_add_and_list() {
      expect((await as(MO, "GET", "/api/ideas")).ideas).toEqual([]);
      expect(await call(MO, "POST", "/api/ideas", { title: " " })).toEqual([400, { error: "Give the idea a title" }]);
      const [code, i] = await call(MO, "POST", "/api/ideas", { title: "Dark mode export", description: "PDF in dark", asked_by: "Support" });
      expect(code).toBe(201);
      expect(i).toMatchObject({ title: "Dark mode export", description: "PDF in dark", asked_by: "Support", by_name: "Mo Member", status: "new", votes: 0, voted: false, can_edit: true, promoted: null });
      iid = i.id;
      await as(SAM, "POST", "/api/ideas", { title: "Keyboard map" });
      // Nia, on no team, doesn't see the team's ideas; one with no team is for everyone.
      expect((await as(NIA, "GET", "/api/ideas")).ideas).toEqual([]);
      expect(await call(NIA, "POST", `/api/ideas/${iid}/vote`, { on: true })).toEqual([404, { error: "Idea not found" }]);
      await as(NIA, "POST", "/api/ideas", { title: "Open to all", team_id: null });
      expect((await as(SAM, "GET", "/api/ideas")).ideas.map((x: Json) => x.title)).toContain("Open to all");
    },

    async test_2_votes_order_the_list() {
      for (const who of [SAM, PAT]) await as(who, "POST", `/api/ideas/${iid}/vote`, { on: true });
      await as(PAT, "POST", `/api/ideas/${iid}/vote`, { on: true });
      const l = await as(SAM, "GET", "/api/ideas");
      expect([l.ideas[0].id, l.ideas[0].votes, l.ideas[0].voted]).toEqual([iid, 2, true]);
      expect((await as(SAM, "POST", `/api/ideas/${iid}/vote`, { on: false })).votes).toBe(1);
      expect(await as(SAM, "GET", `/api/ideas?rev=${l.rev}`)).not.toHaveProperty("unchanged");
    },

    async test_3_who_changes_it() {
      expect(await call(SAM, "PATCH", `/api/ideas/${iid}`, { status: "declined" })).toEqual([403, { error: "Only who added the idea, the team's PM or an admin can change it" }]);
      expect((await call(PAT, "PATCH", `/api/ideas/${iid}`, { status: "maybe" }))[0]).toBe(400);
      expect((await as(PAT, "PATCH", `/api/ideas/${iid}`, { status: "considering" })).status).toBe("considering");
      // now/next/later and value/effort (#422): unsorted and unscored until set; null clears
      expect((await as(SAM, "GET", "/api/ideas")).ideas.find((x: Json) => x.id === iid)).toMatchObject({ horizon: null, value: null, effort: null });
      for (const [body, msg] of [[{ horizon: "soon" }, "horizon must be now, next, later or null"], [{ value: 6 }, "value must be a whole number from 1 to 5, or null"],
        [{ effort: 2.5 }, "effort must be a whole number from 1 to 5, or null"]] as [Json, string][])
        expect(await call(PAT, "PATCH", `/api/ideas/${iid}`, body)).toEqual([400, { error: msg }]);
      expect(await call(SAM, "PATCH", `/api/ideas/${iid}`, { horizon: "now" })).toEqual([403, { error: "Only who added the idea, the team's PM or an admin can change it" }]);
      expect(await as(PAT, "PATCH", `/api/ideas/${iid}`, { horizon: "next", value: 5, effort: 2 })).toMatchObject({ horizon: "next", value: 5, effort: 2 });
      expect(await as(PAT, "PATCH", `/api/ideas/${iid}`, { effort: null })).toMatchObject({ horizon: "next", value: 5, effort: null });
    },

    async test_4_promote_into_a_plan_you_can_edit() {
      pid = (await as(MO, "POST", "/api/plans", { name: "Ideas plan", data: plan() })).id;
      const url = `/api/ideas/${iid}/promote`;
      expect((await call(MO, "POST", url, { plan: pid, type: "epic", parent: "f1" }))[0]).toBe(400);
      expect(await call(MO, "POST", url, { plan: pid, type: "task", parent: "o1" })).toEqual([404, { error: "Feature not found in that plan" }]);
      await as(MO, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [{ person: (await as(SAM, "GET", "/api/me")).person.id, level: "view" }] });
      expect(await call(SAM, "POST", url, { plan: pid, type: "task", parent: "f1" })).toEqual([403, { error: "Only who added the idea, the team's PM or an admin can promote it" }]);
      // Pat (the PM) may promote it, but not into a plan Pat can only view.
      expect(await call(PAT, "POST", url, { plan: pid, type: "task", parent: "f1" })).toEqual([404, { error: "Plan not found" }]);
      const i = await as(MO, "POST", url, { plan: pid, type: "feat", parent: "o1" });
      expect([i.status, i.promoted]).toEqual(["planned", { plan: pid, plan_name: "Ideas plan", item: expect.stringMatching(/^idea-/), type: "feat", gone: false }]);
      const it = (await as(MO, "GET", `/api/plans/${pid}`)).data.items.find((x: Json) => x.id === i.promoted.item);
      expect([it.type, it.parent, it.name, it.notes]).toEqual(["feat", "o1", "Dark mode export", 'From the idea "Dark mode export" (Ideas), asked by Support.\n\nPDF in dark']);
      expect(await call(MO, "POST", url, { plan: pid, type: "task", parent: "f1" })).toEqual([409, { error: "That idea is already in a plan" }]);
      // Sam can view the plan, so sees where it went; after Sam loses access only that it went somewhere.
      expect((await as(SAM, "GET", "/api/ideas")).ideas.find((x: Json) => x.id === iid).promoted.plan_name).toBe("Ideas plan");
      await as(MO, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [] });
      expect((await as(SAM, "GET", "/api/ideas")).ideas.find((x: Json) => x.id === iid).promoted).toEqual({ plan: null, plan_name: null, item: i.promoted.item, type: "feat", gone: false });
    },

    async test_5_delete_and_module_off() {
      const sams = (await as(SAM, "GET", "/api/ideas")).ideas.find((x: Json) => x.title === "Keyboard map");
      expect(await call(MO, "DELETE", `/api/ideas/${sams.id}`)).toEqual([403, { error: "Only who added the idea, the team's PM or an admin can delete it" }]);
      await as(SAM, "DELETE", `/api/ideas/${sams.id}`);
      await as(ADA, "PATCH", "/api/modules/ideas", { on: false });
      expect(await call(MO, "GET", "/api/ideas")).toEqual([404, { error: "Unknown endpoint" }]);
      await as(ADA, "PATCH", "/api/modules/ideas", { on: true });
    },
    async test_6_a_deleted_plan_frees_the_idea_and_archived_plans_are_refused() {
      const i = await as(MO, "POST", "/api/ideas", { title: "Retry me" }), url = `/api/ideas/${i.id}/promote`;
      const a = (await as(MO, "POST", "/api/plans", { name: "Gone soon", data: plan() })).id;
      await as(MO, "POST", url, { plan: a, type: "task", parent: "f1" });
      await as(MO, "PATCH", `/api/plans/${a}`, { archived: true });
      const b = (await as(MO, "POST", "/api/plans", { name: "Archived", data: plan() })).id;
      await as(MO, "PATCH", `/api/plans/${b}`, { archived: true });
      await as(MO, "DELETE", `/api/plans/${a}`);
      expect((await as(MO, "GET", "/api/ideas")).ideas.find((x: Json) => x.id === i.id).promoted.gone).toBe(true);
      expect(await call(MO, "POST", url, { plan: b, type: "task", parent: "f1" })).toEqual([409, { error: "That plan is archived" }]);
      const c = (await as(MO, "POST", "/api/plans", { name: "Again", data: plan() })).id;
      expect((await as(MO, "POST", url, { plan: c, type: "task", parent: "f1" })).promoted.plan).toBe(c);
    },
    async test_7_an_optional_rice_or_wsjf_score() {
      const i = await as(MO, "POST", "/api/ideas", { title: "Scored" }), url = `/api/ideas/${i.id}`;
      expect(i.score).toBe(null);
      expect((await call(MO, "PATCH", url, { score: { model: "moscow" } }))[0]).toBe(400);
      expect((await call(MO, "PATCH", url, { score: { model: "rice", v: { reach: -1 } } }))[0]).toBe(400);
      expect(await call(SAM, "PATCH", url, { score: null })).toEqual([403, { error: "Only who added the idea, the team's PM or an admin can change it" }]);
      // A factor unset: no value yet; all set: reach × impact × confidence % ÷ effort.
      expect((await as(MO, "PATCH", url, { score: { model: "rice", v: { reach: 100, impact: 2 } } })).score).toEqual({ model: "rice", v: { reach: 100, impact: 2 }, value: null });
      expect((await as(MO, "PATCH", url, { score: { model: "rice", v: { reach: 100, impact: 2, confidence: 50, effort: 4 } } })).score.value).toBe(25);
      expect((await as(MO, "PATCH", url, { score: { model: "wsjf", v: { value: 8, time: 5, risk: 2, size: 3 } } })).score.value).toBe(5);
      expect((await as(MO, "PATCH", url, { score: null })).score).toBe(null);
    },
  }, test);

  test("promoting into a plan obeys its field locks (#625)", async () => {
    const pl = (await as(MO, "POST", "/api/plans", { name: "Structure locked", data: plan() })).id;
    await as(MO, "PUT", `/api/plans/${pl}/access`, { restricted: true, grants: [{ person: (await as(SAM, "GET", "/api/me")).person.id, level: "edit" }] });
    await as(MO, "PUT", `/api/plans/${pl}/locks`, { locks: ["structure"] });
    const before = await as(SAM, "GET", `/api/plans/${pl}`), i = await as(SAM, "POST", "/api/ideas", { title: "Under the lock" });
    expect(await call(SAM, "POST", `/api/ideas/${i.id}/promote`, { plan: pl, type: "task", parent: "f1" }))
      .toEqual([403, { error: "Adding, removing and moving items is locked on this plan: only its managers can change it" }]);
    const after = await as(SAM, "GET", `/api/plans/${pl}`);
    expect([after.rev, after.data.items.length]).toEqual([before.rev, before.data.items.length]);
    expect((await as(SAM, "GET", "/api/ideas")).ideas.find((x: Json) => x.id === i.id)).toMatchObject({ status: "new", promoted: null });
    // with another group locked instead, the new task carries nothing locked and goes in
    await as(MO, "PUT", `/api/plans/${pl}/locks`, { locks: ["dates", "links"] });
    expect((await as(SAM, "POST", `/api/ideas/${i.id}/promote`, { plan: pl, type: "task", parent: "f1" })).promoted.plan).toBe(pl);
  });
});
