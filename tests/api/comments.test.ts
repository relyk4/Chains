// CommentsTest: comments on plan items (#376): kept apart from the plan (no rev), counts per plan, edit and delete only
// your own (a PM or admin deletes any), caps on length and number, and a sign-in needed.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, plan, SAM, removeDir, request, startServer, stopServer, tempDir, type Json } from "./helpers";

describe("CommentsTest", () => {
  const { call, as } = demoServer();
  let pid = "", rev = 0, first: Json;
  const thread = (item = "t1") => `/api/plans/${pid}/items/${item}/comments`;

  inOrder({
    async test_1_add_list_and_count_without_a_plan_rev() {
      const p = await as(MO, "POST", "/api/plans", { name: "Commented", data: plan() });
      pid = p.id; rev = p.rev;
      expect(await as(MO, "GET", thread())).toMatchObject({ comments: [] });
      const [code, c] = await call(MO, "POST", thread(), { body: "  Waiting on [[item:f1]]  " });
      expect(code).toBe(201);
      first = c;
      expect(c).toMatchObject({ item: "t1", by_name: "Mo Member", body: "Waiting on [[item:f1]]", edited: null, mine: true, can_delete: true });
      await as(SAM, "POST", thread(), { body: "Second" });
      const t = await as(SAM, "GET", thread());
      expect(t.comments.map((x: Json) => [x.body, x.mine, x.can_delete])).toEqual([["Waiting on [[item:f1]]", false, false], ["Second", true, true]]);
      expect(await as(SAM, "GET", `${thread()}?rev=${t.rev}`)).toEqual({ rev: t.rev, unchanged: true });
      const n = await as(MO, "GET", `/api/plans/${pid}/comments`);
      expect(n.counts).toEqual({ t1: 2 });
      expect(await as(MO, "GET", `/api/plans/${pid}/comments?rev=${n.rev}`)).toEqual({ rev: n.rev, unchanged: true });
      // Not plan data: no new rev, no change-log row.
      expect((await as(MO, "GET", `/api/plans/${pid}`)).rev).toBe(rev);
      expect((await as(MO, "GET", `/api/plans/${pid}/changes?item=t1`)).filter((x: Json) => x.field !== "Created")).toEqual([]);
    },

    async test_2_only_your_own_are_edited_a_pm_or_admin_deletes_any() {
      const url = `/api/plans/${pid}/comments/${first.id}`;
      expect(await call(SAM, "PATCH", url, { body: "Hijack" })).toEqual([403, { error: "You can only edit your own comments" }]);
      expect(await call(ADA, "PATCH", url, { body: "Hijack" })).toEqual([403, { error: "You can only edit your own comments" }]);
      expect(await call(SAM, "DELETE", url)).toEqual([403, { error: "Only who wrote a comment, the plan team's PM or an admin can delete it" }]);
      const ed = await as(MO, "PATCH", url, { body: "Edited" });
      expect([ed.body, typeof ed.edited]).toEqual(["Edited", "number"]);
      expect((await as(ADA, "GET", thread())).comments.map((x: Json) => x.can_delete)).toEqual([true, true]);
      expect(await as(ADA, "DELETE", url)).toEqual({ deleted: first.id });
      expect(await call(MO, "PATCH", url, { body: "Back" })).toEqual([404, { error: "Comment not found" }]);
      const t = await as(ADA, "GET", thread());
      expect(t.comments.map((x: Json) => x.body)).toEqual(["Second"]);
      expect(await as(ADA, "DELETE", `/api/plans/${pid}/comments/${t.comments[0].id}`)).toEqual({ deleted: t.comments[0].id });
      expect((await as(MO, "GET", `/api/plans/${pid}/comments`)).counts).toEqual({});
    },

    async test_3_limits() {
      expect(await call(MO, "POST", thread(), { body: " " })).toEqual([400, { error: "A comment needs some words" }]);
      expect(await call(MO, "POST", thread(), { body: 5 })).toEqual([400, { error: "A comment needs some words" }]);
      expect(await call(MO, "POST", thread(), { body: "x".repeat(2001) })).toEqual([400, { error: "A comment is up to 2000 characters" }]);
      expect((await call(MO, "POST", thread(), { body: "x".repeat(2000) }))[0]).toBe(201);
      expect(await call(MO, "POST", thread("bad id!"), { body: "x" })).toEqual([400, { error: "Item id must be 1 to 64 letters, digits, - or _" }]);
      expect(await call(MO, "POST", "/api/plans/nope/items/t1/comments", { body: "x" })).toEqual([404, { error: "Plan not found" }]);
      // Only items the plan has: no storage for made-up ids.
      expect(await call(MO, "POST", thread("ghost"), { body: "x" })).toEqual([404, { error: "Item not found" }]);
      expect(await call(MO, "PUT", `/api/plans/${pid}/comments/1`, { body: "x" })).toEqual([404, { error: "Unknown endpoint" }]);
      for (let i = 1; i < 500; i++) await as(MO, "POST", thread("f1"), { body: `c${i}` });
      expect((await call(MO, "POST", thread("f1"), { body: "c500" }))[0]).toBe(201);
      expect(await call(MO, "POST", thread("f1"), { body: "one more" })).toEqual([409, { error: "An item holds up to 500 comments" }]);
    },

    async test_4_watchers_mentions_and_new_owners_get_inbox_entries_while_they_can_view_the_plan() {
      const id: Record<string, number> = {};
      for (const x of await as(ADA, "GET", "/api/people")) id[x.login] = x.id;
      const q = (await as(MO, "POST", "/api/plans", { name: "Watched", data: plan() })).id;
      expect(await call(SAM, "PUT", `/api/plans/${q}/watch`, {})).toEqual([400, { error: "on must be true or false" }]);
      expect(await as(SAM, "PUT", `/api/plans/${q}/watch`, { on: true })).toEqual({ plan: true, items: [] });
      expect(await as(PAT, "PUT", `/api/plans/${q}/watch`, { item: "t1", on: true })).toEqual({ plan: false, items: ["t1"] });
      expect(await call(PAT, "PUT", `/api/plans/${q}/watch`, { item: "nope", on: true })).toEqual([404, { error: "Item not found" }]);
      const save = async (f: (d: Json) => void) => { const p = await as(MO, "GET", `/api/plans/${q}`); f(p.data); await as(MO, "PUT", `/api/plans/${q}`, { data: p.data, base_rev: p.rev }) };
      await save(d => { d.items[2].name = "Renamed" });
      // the next save by the same person adds to the same unread entry
      await save(d => { d.items[1].name = "Feature 2" });
      const sam = await as(SAM, "GET", "/api/inbox");
      expect(sam.entries.map((e: Json) => [e.kind, e.by, e.plan.name, e.items.map((i: Json) => i.name).sort(), e.read])).toEqual([["change", "Mo Member", "Watched", ["Feature 2", "Renamed"], false]]);
      // PAT watches t1 only; Mo hears nothing of his own changes
      expect((await as(PAT, "GET", "/api/inbox")).entries.map((e: Json) => e.items.map((i: Json) => i.id))).toEqual([["t1"]]);
      expect((await as(MO, "GET", "/api/inbox")).entries).toEqual([]);
      // a mention reaches who is named, as a mention; other watchers get the comment
      // "@Pat Managers" is no one; the longest name wins, so Sam (also watching) gets a comment, not a mention
      await as(MO, "POST", `/api/plans/${q}/items/t1/comments`, { body: "@Pat Managers?" });
      expect((await as(PAT, "GET", "/api/inbox")).entries[0].kind).toBe("comment");
      await as(MO, "POST", `/api/plans/${q}/items/t1/comments`, { body: "@Pat Manager can you check?" });
      expect((await as(PAT, "GET", "/api/inbox")).entries[0]).toMatchObject({ kind: "mention", comment: "@Pat Manager can you check?", items: [{ id: "t1", name: "Renamed" }] });
      expect((await as(SAM, "GET", "/api/inbox")).entries[0].kind).toBe("comment");
      // a task made Sam's
      await save(d => { d.items[2].ownerId = id[SAM]; d.items[2].owner = "Sam Member" });
      expect((await as(SAM, "GET", "/api/inbox")).entries[0]).toMatchObject({ kind: "assign", items: [{ id: "t1" }] });
      expect(await as(SAM, "GET", "/api/inbox/count")).toEqual({ unread: 4 });
      expect(await as(SAM, "POST", "/api/inbox/read", { all: true })).toEqual({ unread: 0 });
      // losing view hides the plan's entries
      await as(MO, "PUT", `/api/plans/${q}/access`, { restricted: true, grants: [{ person: id[PAT], level: "view" }] });
      expect((await as(SAM, "GET", "/api/inbox")).entries).toEqual([]);
      // Mo's later save adds to his earlier unread change entry, past the comments in between
      expect(await as(PAT, "GET", "/api/inbox/count")).toEqual({ unread: 3 });
    },
  }, test);

  test("mentions_offer_reach_and_mark_who_can_open_the_plan", async () => {
    const id: Record<string, number> = {};
    for (const x of await as(ADA, "GET", "/api/people")) id[x.login] = x.id;
    const q = (await as(MO, "POST", "/api/plans", { name: "Mentions", data: plan() })).id, at = `/api/plans/${q}/mentions?q=`;
    await as(MO, "PUT", `/api/plans/${q}/access`, { restricted: true, grants: [{ person: id[PAT], level: "view" }] });
    const names = async (s: string) => (await as(MO, "GET", at + s)).people.map((p: Json) => p.mention);
    // Sam can't open it, so isn't offered; the sign-in id isn't searched.
    expect([await names("pat"), await names("sam"), await names("example.com")]).toEqual([["Pat Manager"], [], []]);
    expect((await call(SAM, "GET", at))[0]).toBe(404);
    const c = await as(MO, "POST", `/api/plans/${q}/items/t1/comments`, { body: "@Sam Member hi" });
    expect(c.mentions).toEqual([]);
    const mine = async () => (await as(PAT, "GET", "/api/inbox")).entries.filter((e: Json) => e.plan.id === q).map((e: Json) => [e.kind, e.comment]);
    expect(await mine()).toEqual([]);
    // An edit that adds a mention tells them, once; the excerpt names what a link points at.
    const edit = (body: string) => as(MO, "PATCH", `/api/plans/${q}/comments/${c.id}`, { body });
    expect((await edit("@Pat Manager see [[item:f1]]")).mentions).toEqual(["pat manager"]);
    expect(await mine()).toEqual([["mention", "@Pat Manager see Feature"]]);
    await edit("@Pat Manager see [[item:gone]]");
    expect(await mine()).toEqual([["mention", "@Pat Manager see (item gone)"]]);
    // Someone else with the same name who can't open it doesn't take the mention (Nia, renamed); once both can, the list
    // gives the sign-in id.
    const nia = (await as(ADA, "GET", "/api/people")).find((p: Json) => p.id === id[NIA]);
    const r1 = await as(ADA, "PATCH", `/api/people/${nia.id}`, { name: "Pat Manager", rev: nia.rev });
    const two = await as(MO, "POST", `/api/plans/${q}/items/t1/comments`, { body: "@Pat Manager one of two" });
    expect([two.mentions, (await mine())[0]]).toEqual([["pat manager"], ["mention", "@Pat Manager one of two"]]);
    await as(MO, "PUT", `/api/plans/${q}/access`, { restricted: true, grants: [{ person: id[PAT], level: "view" }, { person: id[NIA], level: "view" }] });
    expect((await names("pat")).sort()).toEqual([NIA, PAT].sort());
    await as(ADA, "PATCH", `/api/people/${nia.id}`, { name: nia.name, rev: r1.rev });
  });

  test("a_pm_deletes_only_on_their_teams_plans", async () => {
    // pid has no team: Pat (a PM) can't delete Sam's comment there; in Pat's team's plan Pat can; Ada (admin) anywhere.
    const c = await as(SAM, "POST", thread(), { body: "Sam's" });
    expect((await call(PAT, "DELETE", `/api/plans/${pid}/comments/${c.id}`))[0]).toBe(403);
    expect((await as(PAT, "GET", thread())).comments.find((x: Json) => x.id === c.id).can_delete).toBe(false);
    const team = (await as(PAT, "GET", "/api/people")).find((p: Json) => p.login === PAT).team_id;
    const tp = await as(PAT, "POST", "/api/plans", { name: "Team plan", data: plan() });
    await as(PAT, "PATCH", `/api/plans/${tp.id}`, { team });
    const c2 = await as(SAM, "POST", `/api/plans/${tp.id}/items/t1/comments`, { body: "In the team" });
    expect(await as(PAT, "DELETE", `/api/plans/${tp.id}/comments/${c2.id}`)).toEqual({ deleted: c2.id });
    expect(await as(ADA, "DELETE", `/api/plans/${pid}/comments/${c.id}`)).toEqual({ deleted: c.id });
  });

  test("comments_need_a_sign_in", async () => {
    const plain = tempDir();
    const a = await startServer(plain);
    try {
      const [, p] = await request(a.port, "POST", "/api/plans", { name: "P", data: plan() }, { "X-User": "kim" });
      expect(await request(a.port, "GET", `/api/plans/${p.id}/comments`, undefined, { "X-User": "kim" })).toEqual([404, { error: "Comments need a sign-in proxy (--trust-user-header)" }]);
      expect(await request(a.port, "POST", `/api/plans/${p.id}/items/t1/comments`, { body: "x" }, { "X-User": "kim" })).toEqual([404, { error: "Comments need a sign-in proxy (--trust-user-header)" }]);
    } finally {
      await stopServer(a);
      removeDir(plain);
    }
  });
});
