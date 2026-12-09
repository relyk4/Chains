// PokerTest: Scrum poker (#157) with demo sign-in's sample people: anyone signed in joins any session, votes stay
// hidden until the reveal (from the API too), a saved estimate lands on the plan task through the normal save, and
// --modules-off poker takes the whole API away.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, plan, removeDir, request, startServer, stopServer, tempDir, type Json } from "./helpers";

describe("PokerTest", () => {
  const { call, as } = demoServer();
  let sid = "", pid = "", s: Json;
  const url = (rest = "") => `/api/poker/${sid}${rest}`;

  inOrder({
    async test_1_create_and_list() {
      expect(await as(MO, "GET", "/api/poker")).toEqual({ live: 0, sessions: [], archived: [] });
      expect(await call(MO, "POST", "/api/poker", { name: "  " })).toEqual([400, { error: "Name the session" }]);
      const [code, r] = await call(MO, "POST", "/api/poker", { name: "Sprint 15 refinement" });
      expect(code).toBe(201);
      sid = r.id;
      expect(r).toMatchObject({ name: "Sprint 15 refinement", here: 1, revealed: false, current: null, stories: [] });
      expect(r.people).toEqual([{ id: expect.any(Number), name: "Mo Member", watching: false, voted: false, me: true }]);
      // Someone on no team sees and joins it too.
      expect(await as(NIA, "GET", "/api/poker")).toEqual({ live: 1, sessions: [{ id: sid, name: "Sprint 15 refinement", here: 1, stories: 0, done: 0, reveal_at: null }], archived: [] });
      expect((await as(NIA, "POST", url("/join"))).here).toBe(2);
      expect(await call(MO, "GET", "/api/poker/nope")).toEqual([404, { error: "Session not found" }]);
    },

    async test_2_stories_typed_pasted_and_from_a_plan() {
      pid = (await as(ADA, "POST", "/api/plans", { name: "P", data: { ...plan(), items: plan().items.map((i: Json) => (i.id === "t1" ? { ...i, key: "UDM-1077", notes: "Pull extracts" } : i)) } })).id;
      expect(await call(PAT, "POST", url("/stories"), { stories: [{ title: "" }] })).toEqual([400, { error: "A story needs a title or a Jira key" }]);
      expect(await call(PAT, "POST", url("/stories"), { stories: [{ plan: pid, item: "f1" }] })).toEqual([404, { error: "Task not found in that plan" }]);
      s = await as(PAT, "POST", url("/stories"), { stories: [{ plan: pid, item: "t1", code: "1.1.1", step: "2" }, { key: "UDM-2000" }, { title: "Spike", desc: "Retry" }] });
      expect(s.stories.map((x: Json) => [x.title, x.key, x.desc, x.sp])).toEqual([["Task", "UDM-1077", "Pull extracts", null], ["UDM-2000", "UDM-2000", "", null], ["Spike", "", "Retry", null]]);
      expect(s.stories[0].plan).toEqual({ id: pid, name: "P", item: "t1", code: "1.1.1", feature: "Feature", owner: "", step: "2", deps: [] });
      expect(s.current).toBe(s.stories[0].id);
      const ids = s.stories.map((x: Json) => x.id);
      expect(await call(PAT, "PUT", url("/stories"), { order: [ids[0]] })).toEqual([400, { error: "order must list every story id once" }]);
      s = await as(PAT, "PUT", url("/stories"), { order: [ids[0], ids[2], ids[1]] });
      expect(s.stories.map((x: Json) => x.title)).toEqual(["Task", "Spike", "UDM-2000"]);
    },

    async test_3_votes_stay_hidden_until_the_reveal() {
      expect(await call(MO, "POST", url("/vote"), { card: "4", story: s.current })).toEqual([400, { error: "card must be one of 0, 0.5, 1, 2, 3, 5, 8, 13, 21, ?, coffee, or null" }]);
      await as(MO, "POST", url("/vote"), { card: "3", story: s.current });
      s = await as(MO, "POST", url("/vote"), { card: "5", story: s.current });
      expect(s.people.find((x: Json) => x.me)).toMatchObject({ voted: true, card: "5" });
      await as(NIA, "POST", url("/vote"), { card: "13", story: s.current });
      await as(PAT, "POST", url("/watch"), { on: true });
      const seen = await as(MO, "GET", url());
      const nia = seen.people.find((x: Json) => x.name !== "Mo Member" && !x.watching);
      expect(nia).toEqual({ id: expect.any(Number), name: expect.any(String), watching: false, voted: true, me: false });
      expect(seen.people.filter((x: Json) => x.watching).length).toBe(1);
      // Nothing changed since: the poll gets only the revision.
      expect(await as(MO, "GET", url(`?rev=${seen.rev}`))).toEqual({ rev: seen.rev, unchanged: true });
    },

    async test_4_reveal_revote_and_save_to_the_plan() {
      expect(await call(MO, "POST", url("/save"), { sp: 5, story: s.current })).toEqual([409, { error: "Reveal the cards first" }]);
      s = await as(NIA, "POST", url("/reveal"), { story: s.current });
      expect(s.people.filter((x: Json) => !x.watching).map((x: Json) => x.card).sort()).toEqual(["13", "5"]);
      // A late vote (a timer may have revealed under it) gets the session back, so the page shows the reveal.
      expect(await call(MO, "POST", url("/vote"), { card: "8", story: s.current })).toEqual([409, { error: "The cards are already revealed", session: expect.objectContaining({ revealed: true }) }]);
      s = await as(NIA, "POST", url("/revote"), { story: s.current });
      expect([s.revealed, s.people.some((x: Json) => x.voted)]).toEqual([false, false]);
      await as(MO, "POST", url("/vote"), { card: "5", story: s.current });
      await as(MO, "POST", url("/reveal"), { story: s.current });
      expect(await call(MO, "POST", url("/save"), { sp: 2.25, story: s.current })).toEqual([400, { error: "sp must be a number of story points from 0 to 999, in halves" }]);
      s = await as(NIA, "POST", url("/save"), { sp: 5, story: s.current });
      expect([s.stories[0].sp, s.current, s.revealed]).toEqual([5, s.stories[1].id, false]);
      const doc = await as(ADA, "GET", `/api/plans/${pid}`);
      expect(doc.data.items.find((i: Json) => i.id === "t1").sp).toBe(5);
      const ch = (await as(ADA, "GET", `/api/plans/${pid}/changes`))[0];
      expect([ch.field, ch.new, ch.user]).toEqual(["Story points", "5", expect.stringMatching(/ via Scrum poker$/)]);
      expect((await as(ADA, "GET", `/api/plans/${pid}/versions`))[0].note).toBe("Scrum poker: Sprint 15 refinement");
    },

    async test_5_skip_remove_leave_and_end() {
      // Two people press Skip at once: one story is skipped, and the other is told someone moved on.
      const both = await Promise.all([call(PAT, "POST", url("/skip"), { story: s.current }), call(MO, "POST", url("/skip"), { story: s.current })]);
      expect(both.map(r => r[0]).sort()).toEqual([200, 409]);
      const stale = both.find(r => r[0] === 409)![1];
      expect([stale.error, stale.session.current]).toEqual(["Someone moved on; here's the current story", stale.session.stories[2].id]);
      s = await as(PAT, "GET", url());
      expect([s.current, s.stories[1].skipped]).toEqual([s.stories[2].id, true]);
      s = await as(PAT, "DELETE", url(`/stories/${s.stories[2].id}`));
      expect([s.stories.length, s.current]).toEqual([2, null]);
      expect(await call(PAT, "POST", url("/reveal"), { story: s.current })).toEqual([409, { error: "No story to estimate; add one first" }]);
      expect(await as(PAT, "POST", url("/leave"))).toEqual({ left: sid });
      expect(await as(MO, "POST", url("/end"))).toEqual({ ended: sid });
      expect(await call(NIA, "GET", url())).toEqual([404, { error: "Session not found" }]);
      const list = await as(MO, "GET", "/api/poker");
      expect(list.live).toBe(0);
      // Ending moves it to the archive, read-only, for anyone signed in.
      const sps = s.stories.map((x: Json) => x.sp).filter((x: number | null) => x !== null);
      expect(list.archived[0]).toEqual({ id: sid, name: "Sprint 15 refinement", created: expect.any(Number), ended: expect.any(Number), stories: 2, done: sps.length, points: sps.reduce((a: number, b: number) => a + b, 0) });
      const arch = await as(NIA, "GET", `/api/poker/archive/${sid}`);
      expect([arch.name, arch.stories.map((x: Json) => [x.id, x.sp])]).toEqual(["Sprint 15 refinement", s.stories.map((x: Json) => [x.id, x.sp])]);
      expect(await call(NIA, "GET", "/api/poker/archive/nope")).toEqual([404, { error: "Session not found" }]);
    },

    async test_6_options_auto_reveal_and_auto_point_with_undo() {
      const [, r] = await call(MO, "POST", "/api/poker", { name: "Options" });
      sid = r.id;
      expect(r.options).toEqual({ timer: 0, auto_reveal: false, deck: "fib", auto_point: "off", reveal_at: null });
      expect(await call(MO, "POST", url("/options"), { timer: 5 })).toEqual([400, { error: "timer must be 0 (off) or whole seconds from 10 to 3600" }]);
      expect(await call(MO, "POST", url("/options"), { deck: "tshirt" })).toEqual([400, { error: "deck must be one of fib, modfib, pow2" }]);
      // A name every object has is not a deck.
      expect((await call(MO, "POST", url("/options"), { deck: "toString" }))[0]).toBe(400);
      expect(await call(MO, "POST", url("/options"), { auto_point: "most" })).toEqual([400, { error: "auto_point must be one of off, same, near" }]);
      const p2 = (await as(ADA, "POST", "/api/plans", { name: "P2", data: plan() })).id;
      await as(NIA, "POST", url("/join"));
      // Anyone in the session may change the options.
      s = await as(NIA, "POST", url("/options"), { auto_reveal: true, auto_point: "same" });
      expect(s.options).toEqual({ timer: 0, auto_reveal: true, deck: "fib", auto_point: "same", reveal_at: null });
      s = await as(MO, "POST", url("/stories"), { stories: [{ plan: p2, item: "t1", code: "1.1.1" }, { title: "Near" }] });
      await as(MO, "POST", url("/vote"), { card: "5", story: s.current });
      // Everyone present has voted: the cards turn over, and the unanimous 5 is saved to the task.
      s = await as(NIA, "POST", url("/vote"), { card: "5", story: s.current });
      expect([s.revealed, s.auto, s.stories[0].sp, s.current]).toEqual([true, { sp: 5 }, 5, s.stories[0].id]);
      const task = async () => (await as(ADA, "GET", `/api/plans/${p2}`)).data.items.find((i: Json) => i.id === "t1").sp;
      expect(await task()).toBe(5);
      expect((await as(ADA, "GET", `/api/plans/${p2}/changes`))[0].user).toMatch(/ via Scrum poker auto-point$/);
      expect(await call(MO, "POST", url("/revote"), { story: s.current })).toEqual([409, { error: "Undo the saved estimate first" }]);
      // Undo puts the task back as it was (no points), in History too, and leaves the pick to the room.
      s = await as(MO, "POST", url("/undo"), { story: s.current });
      expect([s.revealed, s.auto, s.stories[0].sp, await task()]).toEqual([true, null, null, undefined]);
      const ch = (await as(ADA, "GET", `/api/plans/${p2}/changes`))[0];
      expect([ch.field, ch.old, ch.user]).toEqual(["Story points", "5", expect.stringMatching(/ via Scrum poker undo$/)]);
      expect(await call(MO, "POST", url("/undo"), { story: s.current })).toEqual([409, { error: "Nothing to undo" }]);
      // Saved again, then someone edits the task: Undo keeps their newer points.
      s = await as(MO, "POST", url("/revote"), { story: s.current });
      await as(MO, "POST", url("/vote"), { card: "3", story: s.current });
      s = await as(NIA, "POST", url("/vote"), { card: "3", story: s.current });
      expect([s.auto, await task()]).toEqual([{ sp: 3 }, 3]);
      const doc = await as(ADA, "GET", `/api/plans/${p2}`);
      doc.data.items.find((i: Json) => i.id === "t1").sp = 8;
      await as(ADA, "PUT", `/api/plans/${p2}`, { data: doc.data, base_rev: doc.rev });
      const [code, stale] = await call(MO, "POST", url("/undo"), { story: s.current });
      expect([code, stale.error, stale.session.auto, await task()]).toEqual([409, "The task changed since; nothing undone", null, 8]);
      s = await as(MO, "POST", url("/next"), { story: s.current });
      expect([s.current, s.revealed]).toEqual([s.stories[1].id, false]);
    },

    async test_7_consensus_rules_and_the_manual_fallback() {
      const round = async (cards: [string, string], rule: string) => {
        s = await as(MO, "POST", url("/options"), { auto_point: rule });
        if (s.revealed) s = await as(MO, "POST", url("/revote"), { story: s.current });
        await as(MO, "POST", url("/vote"), { card: cards[0], story: s.current });
        s = await as(NIA, "POST", url("/vote"), { card: cards[1], story: s.current });
        const out = [s.revealed, s.auto?.sp ?? null];
        if (s.auto) s = await as(MO, "POST", url("/undo"), { story: s.current });
        return out;
      };
      // Unanimous only: 5 and 8 fall back to picking by hand.
      expect(await round(["5", "8"], "same")).toEqual([true, null]);
      // Within one card: neighbours on the deck agree, a tie on the higher card; two cards apart or a "not sure" don't.
      expect(await round(["5", "8"], "near")).toEqual([true, 8]);
      expect(await round(["3", "8"], "near")).toEqual([true, null]);
      expect(await round(["?", "5"], "near")).toEqual([true, null]);
      expect(await round(["8", "8"], "off")).toEqual([true, null]);
      // The story stays typed-only: nothing to write anywhere, and the session keeps its points.
      expect(s.stories[1].sp).toBeNull();
      // Another deck starts the round over, with its own cards, after a reveal too.
      expect(s.revealed).toBe(true);
      s = await as(MO, "POST", url("/options"), { deck: "modfib" });
      expect([s.revealed, s.people.some((x: Json) => x.voted)]).toEqual([false, false]);
      await as(MO, "POST", url("/vote"), { card: "8", story: s.current });
      s = await as(MO, "POST", url("/options"), { deck: "pow2", auto_reveal: false });
      expect([s.deck, s.people.some((x: Json) => x.voted)]).toEqual([["0", "1", "2", "4", "8", "16", "32", "?", "coffee"], false]);
      expect((await call(MO, "POST", url("/vote"), { card: "5", story: s.current }))[0]).toBe(400);
      // Several stories go at once.
      const n = s.stories.length;
      s = await as(MO, "POST", url("/stories"), { stories: [{ title: "A" }, { title: "B" }] });
      expect(await call(MO, "POST", url("/stories/remove"), { ids: ["nope"] })).toEqual([400, { error: "ids must list story ids in this session" }]);
      s = await as(MO, "POST", url("/stories/remove"), { ids: s.stories.slice(-2).map((x: Json) => x.id) });
      expect(s.stories.length).toBe(n);
      expect(await as(MO, "POST", url("/end"))).toEqual({ ended: sid });
    },
  }, test);

  test("the_archive_survives_a_restart_and_an_empty_session_is_not_archived", async () => {
    const dir = tempDir();
    let srv = await startServer(dir, ["--demo-users"]);
    const as = async (method: string, path: string, body?: Json) => (await request(srv.port, method, path, body, { "X-Demo-User": MO }))[1];
    try {
      const empty = (await as("POST", "/api/poker", { name: "Nothing yet" })).id;
      expect(await as("POST", `/api/poker/${empty}/end`)).toEqual({ ended: empty });
      expect((await as("GET", "/api/poker")).archived).toEqual([]);
      const id = (await as("POST", "/api/poker", { name: "Kept" })).id;
      await as("POST", `/api/poker/${id}/stories`, { stories: [{ title: "Spike" }] });
      await as("POST", `/api/poker/${id}/end`);
      const before = await as("GET", `/api/poker/archive/${id}`);
      // A round left open (#404) survives a restart with its votes; no auto-reveal while it waits for everyone.
      const open = (await as("POST", "/api/poker", { name: "Async" })).id;
      const cur = (await as("POST", `/api/poker/${open}/stories`, { stories: [{ title: "Later" }] })).current;
      expect((await request(srv.port, "POST", `/api/poker/${open}/options`, { reveal_at: 1 }, { "X-Demo-User": MO }))[0]).toBe(400);
      const at = Math.floor(Date.now() / 1000) + 3 * 86400;
      expect((await as("POST", `/api/poker/${open}/options`, { reveal_at: at, auto_reveal: true })).options.reveal_at).toBe(at);
      expect((await as("POST", `/api/poker/${open}/vote`, { card: "5", story: cur })).revealed).toBe(false);
      await stopServer(srv);
      srv = await startServer(dir, ["--demo-users"]);
      const list = await as("GET", "/api/poker");
      // The open session is back, with Mo, who was in it seconds ago, still counted here.
      expect([list.live, list.archived.map((a: Json) => [a.id, a.name, a.stories])]).toEqual([1, [[id, "Kept", 1]]]);
      expect(await as("GET", `/api/poker/archive/${id}`)).toEqual(before);
      expect(list.sessions.map((x: Json) => [x.id, x.reveal_at])).toEqual([[open, at]]);
      const back = await as("POST", `/api/poker/${open}/reveal`, { story: cur });
      expect([back.revealed, back.options.reveal_at, back.people.find((x: Json) => x.me).card]).toEqual([true, null, "5"]);
    } finally {
      await stopServer(srv);
      removeDir(dir);
    }
  });

  test("poker_needs_a_sign_in_and_can_be_locked_off", async () => {
    const plain = tempDir(), off = tempDir();
    const a = await startServer(plain), b = await startServer(off, ["--demo-users", "--modules-off", "poker"]);
    try {
      expect(await request(a.port, "GET", "/api/poker", undefined, { "X-User": "kim" })).toEqual([404, { error: "Scrum poker needs a sign-in proxy (--trust-user-header)" }]);
      expect(await request(b.port, "GET", "/api/poker", undefined, { "X-Demo-User": ADA })).toEqual([404, { error: "Unknown endpoint" }]);
    } finally {
      await stopServer(a);
      await stopServer(b);
      removeDir(plain);
      removeDir(off);
    }
  });
});
