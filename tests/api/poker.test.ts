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
      // #809: a task's notes become the story's description with each link written out, as a round has no plan to look them up in.
      const linked = "See [[item:f1]] and [[item:t1]], not [[item:zz]]. [[dec:d1]]; [[raid:r1]]; [[dec:zz]]; [[raid:zz]]. " + "x".repeat(2000);
      const p2 = (await as(ADA, "POST", "/api/plans", { name: "Links", data: { ...plan(), items: plan().items.map((i: Json) => (i.id === "t1" ? { ...i, key: "UDM-1077", notes: linked } : i)),
        decisions: [{ id: "d1", title: "Use CSV" }], raid: [{ id: "r1", type: "risk", title: "Vendor slips" }] } })).id;
      const extra = (await as(PAT, "POST", url("/stories"), { stories: [{ plan: p2, item: "t1" }] })).stories[3];
      expect(extra.desc.slice(0, 135)).toBe("See Feature and UDM-1077 Task, not (item gone). Decision: Use CSV; Risk: Vendor slips; (decision gone); (risk or issue gone). xxxxxxxxx");
      expect(extra.desc.length).toBe(2000);
      // #812: a plan story follows its task. The plan saved with a new name and notes shows in the session on the next read;
      // the numbering the page sent stays, and a task deleted from the plan keeps the story as it last was.
      const linksPlan = await as(ADA, "GET", `/api/plans/${p2}`), rev0 = (await as(PAT, "GET", url())).rev;
      const edit = (f: (i: Json) => Json) => ({ ...linksPlan.data, items: linksPlan.data.items.flatMap((i: Json) => { const x = f(i); return x ? [x] : [] }) });
      const saved = await as(ADA, "PUT", `/api/plans/${p2}`, { data: edit(i => (i.id === "t1" ? { ...i, name: "Task, renamed", notes: "New *words*", owner: "Jo" } : i.id === "f1" ? { ...i, name: "Feature two" } : i)), base_rev: linksPlan.rev });
      const now = await as(PAT, "GET", url()), st = now.stories[3];
      expect([st.title, st.key, st.desc, st.plan]).toEqual(["Task, renamed", "UDM-1077", "New *words*", { ...extra.plan, feature: "Feature two", owner: "Jo" }]);
      expect(now.rev).toBeGreaterThan(rev0);
      expect(await as(PAT, "GET", url() + "?rev=" + now.rev)).toEqual({ rev: now.rev, unchanged: true });
      await as(ADA, "PUT", `/api/plans/${p2}`, { data: edit(i => (i.id === "t1" ? null : i)), base_rev: saved.rev });
      expect((await as(PAT, "GET", url())).stories[3].title).toBe("Task, renamed");
      expect((await as(PAT, "DELETE", url(`/stories/${extra.id}`))).stories.map((x: Json) => x.id)).toEqual(s.stories.map((x: Json) => x.id));
      const ids = s.stories.map((x: Json) => x.id);
      expect(await call(PAT, "PUT", url("/stories"), { order: [ids[0]] })).toEqual([400, { error: "order must list every story id once" }]);
      s = await as(PAT, "PUT", url("/stories"), { order: [ids[0], ids[2], ids[1]] });
      expect(s.stories.map((x: Json) => x.title)).toEqual(["Task", "Spike", "UDM-2000"]);
    },

    async test_3_votes_stay_hidden_until_the_reveal() {
      expect(await call(MO, "POST", url("/vote"), { card: "4", story: s.current })).toEqual([400, { error: "card must be one of 0, 0.5, 1, 2, 3, 5, 8, 13, 21, ?, or null" }]);
      // #822: the need-a-break card is gone, so a vote for it is refused like any card off the deck.
      expect((await call(MO, "POST", url("/vote"), { card: "coffee", story: s.current }))[0]).toBe(400);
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
      // Only Mo, who started the session, or an admin reveals by hand (#781); Nia gets the session back, still hidden.
      expect([s.lead, s.can_reveal, (await as(NIA, "GET", url())).can_reveal]).toEqual(["Mo Member", true, false]);
      expect(await call(NIA, "POST", url("/reveal"), { story: s.current })).toEqual([403, { error: "Only Mo Member or an admin can reveal the cards", session: expect.objectContaining({ revealed: false }) }]);
      // #819: anyone starts the 3, 2, 1 countdown; the cards are still hidden while it counts, and it names its story like a vote.
      expect(await call(NIA, "POST", url("/countdown"), { story: "gone" })).toEqual([409, { error: "Someone moved on; here's the current story", session: expect.objectContaining({ revealed: false }) }]);
      const counting = await as(NIA, "POST", url("/countdown"), { story: s.current });
      expect([counting.revealed, counting.ends_in > 2 && counting.ends_in <= 3]).toEqual([false, true]);
      s = await as(MO, "POST", url("/reveal"), { story: s.current });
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
      expect(r.options).toEqual({ timer: 0, auto_reveal: false, deck: "fib", auto_point: "off", size_points: true, reveal_at: null, clock: false });
      expect(await call(MO, "POST", url("/options"), { clock: "on" })).toEqual([400, { error: "clock must be true or false" }]);
      expect((await as(NIA, "POST", url("/options"), { clock: true })).options.clock).toBe(true);
      await as(NIA, "POST", url("/options"), { clock: false });
      expect(await call(MO, "POST", url("/options"), { timer: 5 })).toEqual([400, { error: "timer must be 0 (off) or whole seconds from 10 to 3600" }]);
      expect(await call(MO, "POST", url("/options"), { deck: "tarot" })).toEqual([400, { error: "deck must be one of fib, modfib, pow2, tshirt, or a team deck's id" }]);
      expect(await call(MO, "POST", url("/options"), { size_points: "yes" })).toEqual([400, { error: "size_points must be true or false" }]);
      // A name every object has is not a deck.
      expect((await call(MO, "POST", url("/options"), { deck: "toString" }))[0]).toBe(400);
      expect(await call(MO, "POST", url("/options"), { auto_point: "most" })).toEqual([400, { error: "auto_point must be one of off, same, near" }]);
      const p2 = (await as(ADA, "POST", "/api/plans", { name: "P2", data: plan() })).id;
      await as(NIA, "POST", url("/join"));
      // Anyone in the session may change the options.
      s = await as(NIA, "POST", url("/options"), { auto_reveal: true, auto_point: "same" });
      expect(s.options).toEqual({ timer: 0, auto_reveal: true, deck: "fib", auto_point: "same", size_points: true, reveal_at: null, clock: false });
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
      expect([s.deck, s.people.some((x: Json) => x.voted)]).toEqual([["0", "1", "2", "4", "8", "16", "32", "?"], false]);
      expect((await call(MO, "POST", url("/vote"), { card: "5", story: s.current }))[0]).toBe(400);
      // T-shirt sizes (#402): the cards are sizes, each worth its mapped points; with size_points off, none.
      s = await as(MO, "POST", url("/options"), { deck: "tshirt" });
      expect([s.deck, s.deck_sp]).toEqual([["XS", "S", "M", "L", "XL", "XXL", "?"], [1, 2, 3, 5, 8, 13, null]]);
      expect((await as(MO, "POST", url("/options"), { size_points: false })).deck_sp).toEqual([null, null, null, null, null, null, null]);
      s = await as(MO, "POST", url("/options"), { deck: "pow2", size_points: true });
      // Several stories go at once.
      const n = s.stories.length;
      s = await as(MO, "POST", url("/stories"), { stories: [{ title: "A" }, { title: "B" }] });
      expect(await call(MO, "POST", url("/stories/remove"), { ids: ["nope"] })).toEqual([400, { error: "ids must list story ids in this session" }]);
      s = await as(MO, "POST", url("/stories/remove"), { ids: s.stories.slice(-2).map((x: Json) => x.id) });
      expect(s.stories.length).toBe(n);
      expect(await as(MO, "POST", url("/end"))).toEqual({ ended: sid });
    },
  }, test);

  test("a_team_defines_its_own_deck_and_a_session_keeps_a_copy", async () => {
    expect(await call(MO, "POST", "/api/poker/decks", { name: "X", cards: ["1"] })).toEqual([400, { error: "cards must list 2 to 20 values" }]);
    expect(await call(MO, "POST", "/api/poker/decks", { name: "X", cards: ["1", "1"] })).toEqual([400, { error: "Each card appears once" }]);
    expect(await call(MO, "POST", "/api/poker/decks", { name: "X", cards: ["1", "?"] })).toEqual([400, { error: "? is on every deck already" }]);
    expect(await call(MO, "POST", "/api/poker/decks", { name: " ", cards: ["1", "2"] })).toEqual([400, { error: "Name the deck" }]);
    // A number card stands for itself; another card for nothing unless sp says so.
    const [code, d] = await call(MO, "POST", "/api/poker/decks", { name: "Hours", cards: ["1", "4", "Day", "Week"] });
    expect([code, d.cards, d.sp, d.team]).toEqual([201, ["1", "4", "Day", "Week"], [1, 4, null, null], "Data platform"]);
    expect((await as(NIA, "GET", "/api/poker/decks")).decks).toEqual([]);
    expect((await as(PAT, "GET", "/api/poker/decks")).decks.map((x: Json) => x.id)).toContain(d.id);
    const sid = (await as(MO, "POST", "/api/poker", { name: "Own deck" })).id, u = (r: string) => `/api/poker/${sid}${r}`;
    // Someone who can't see the team can't pick its deck.
    await as(NIA, "POST", u("/join"));
    expect((await call(NIA, "POST", u("/options"), { deck: d.id }))[0]).toBe(400);
    let s = await as(MO, "POST", u("/options"), { deck: d.id, auto_point: "same" });
    expect([s.options.deck, s.deck_name, s.deck, s.deck_sp]).toEqual([d.id, "Hours", ["1", "4", "Day", "Week", "?"], [1, 4, null, null, null]]);
    // Edited later: the session keeps its copy until the deck is picked again; deleted, it keeps it too.
    const e = await as(MO, "PUT", `/api/poker/decks/${d.id}`, { cards: ["S", "M", "L"], sp: [1, 3, 5] });
    expect([e.cards, e.sp]).toEqual([["S", "M", "L"], [1, 3, 5]]);
    expect(await call(MO, "PUT", `/api/poker/decks/${d.id}`, { cards: ["S", "M"], sp: [1] })).toEqual([400, { error: "sp must list one value (or null) per card" }]);
    s = await as(MO, "POST", u("/stories"), { stories: [{ title: "Story" }] });
    expect(s.deck).toEqual(["1", "4", "Day", "Week", "?"]);
    s = await as(MO, "POST", u("/options"), { deck: d.id });
    expect(s.deck).toEqual(["S", "M", "L", "?"]);
    // Auto-point saves the agreed card's points.
    await as(MO, "POST", u("/vote"), { card: "M", story: s.current });
    s = await as(NIA, "POST", u("/vote"), { card: "M", story: s.current });
    s = await as(MO, "POST", u("/reveal"), { story: s.current });
    expect(s.auto).toEqual({ sp: 3 });
    expect(await call(NIA, "DELETE", `/api/poker/decks/${d.id}`)).toEqual([404, { error: "Deck not found" }]);
    expect(await as(PAT, "DELETE", `/api/poker/decks/${d.id}`)).toEqual({ deleted: d.id });
    expect((await as(MO, "GET", u(""))).deck_name).toBe("Hours");
    await as(MO, "POST", u("/end"));
  });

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
