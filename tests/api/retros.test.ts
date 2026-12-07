// RetrosTest: Retrospectives (#329) with demo sign-in's sample people: anyone signed in joins a board, cards stay
// hidden until the facilitator reveals them, dots and groups, an action becomes a plan task (and back), a finished
// retro is read-only, survives a restart and hands its open actions to the team's next retro, and the module can be
// turned off.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, NIA, PAT, plan, SAM, removeDir, request, startServer, stopServer, tempDir, type Json } from "./helpers";

describe("RetrosTest", () => {
  const { call, as } = demoServer();
  let rid = "", pid = "", r: Json;
  const url = (rest = "") => `/api/retros/${rid}${rest}`;

  inOrder({
    async test_1_create_from_a_sprint_or_a_name() {
      expect(await as(MO, "GET", "/api/retros")).toEqual({ live: 0, boards: [], finished: [] });
      expect(await call(MO, "POST", "/api/retros", { name: " " })).toEqual([400, { error: "Name the retro" }]);
      expect(await call(MO, "POST", "/api/retros", { sprint_id: 99999 })).toEqual([404, { error: "Sprint not found" }]);
      const sprints = (await as(MO, "GET", "/api/sprints"));
      const sp = (Array.isArray(sprints) ? sprints : sprints.sprints)?.[0];
      if (sp) {
        const [code, s] = await call(MO, "POST", "/api/retros", { sprint_id: sp.id });
        expect([code, s.name, s.sprint, s.team_id]).toEqual([201, sp.name, sp.name, sp.team_id]);
        await as(MO, "POST", `/api/retros/${s.id}/finish`);
      }
      const [code, s] = await call(MO, "POST", "/api/retros", { name: "Sprint 15 retro" });
      expect(code).toBe(201);
      rid = s.id;
      expect(s).toMatchObject({ name: "Sprint 15 retro", here: 1, hidden: true, revealed: false, finished: null, can_facilitate: true, dots: 5, dots_left: 5, cards: [] });
      expect(s.columns).toEqual([{ id: "well", name: "Went well" }, { id: "improve", name: "To improve" }, { id: "actions", name: "Actions" }]);
      expect((await as(SAM, "POST", url("/join"))).here).toBe(2);
      expect((await as(SAM, "GET", "/api/retros")).boards.map((x: Json) => [x.id, x.here])).toEqual([[rid, 2]]);
      // A team's retro is team data: someone on no team doesn't see it, by the list or its link.
      expect((await as(NIA, "GET", "/api/retros")).boards).toEqual([]);
      expect(await call(NIA, "POST", url("/join"))).toEqual([404, { error: "Retro not found" }]);
      expect(await call(NIA, "POST", "/api/retros", { name: "Theirs", team_id: (await as(MO, "GET", url())).team_id })).toEqual([403, { error: "You can only start a retro for a team you can see" }]);
      // One with no team is for anyone signed in.
      const open = await as(NIA, "POST", "/api/retros", { name: "Open retro" });
      expect(open.team_id).toBeNull();
      expect((await as(MO, "GET", "/api/retros?team=none")).boards.map((x: Json) => x.id)).toEqual([open.id]);
      expect((await as(MO, "POST", `/api/retros/${open.id}/join`)).here).toBe(2);
      expect(await call(MO, "GET", "/api/retros/nope")).toEqual([404, { error: "Retro not found" }]);
    },

    async test_2_cards_stay_hidden_until_the_reveal() {
      expect(await call(MO, "POST", url("/cards"), { col: "nope", text: "x" })).toEqual([400, { error: "col must be one of well, improve, actions" }]);
      expect(await call(MO, "POST", url("/cards"), { col: "well", text: "" })).toEqual([400, { error: "A card needs some words" }]);
      await as(MO, "POST", url("/cards"), { col: "well", text: "Fast reviews" });
      r = await as(SAM, "POST", url("/cards"), { col: "actions", text: "Write a runbook" });
      expect(await call(MO, "PATCH", url(`/cards/${r.cards[1].id}`), { col: "well" })).toEqual([409, { error: "Reveal the cards first" }]);
      expect(await call(SAM, "POST", url(`/cards/${r.cards[1].id}/task`), { plan: "x", feature: "f1" })).toEqual([409, { error: "Reveal the cards first" }]);
      await as(SAM, "PATCH", url(`/cards/${r.cards[1].id}`), { owner: "Sam" });
      const seen = await as(MO, "GET", url());
      expect(seen.cards[1]).toMatchObject({ text: null, by_name: null, owner: "", task: null, group: null });
      expect(seen.cards.map((c: Json) => [c.col, c.text, c.mine])).toEqual([["well", "Fast reviews", true], ["actions", null, false]]);
      expect(await as(MO, "GET", url(`?rev=${seen.rev}`))).toEqual({ rev: seen.rev, unchanged: true });
      expect(await call(MO, "POST", url(`/cards/${r.cards[1].id}/vote`), { on: true })).toEqual([409, { error: "Reveal the cards first" }]);
      expect(await call(SAM, "POST", url("/reveal"))).toEqual([403, { error: "Only the facilitator can do that" }]);
      r = await as(MO, "POST", url("/reveal"));
      expect(r.cards.map((c: Json) => c.text)).toEqual(["Fast reviews", "Write a runbook"]);
      expect((await as(SAM, "GET", url(`?rev=${seen.rev}`))).revealed).toBe(true);
    },

    async test_3_columns_dots_groups_and_timer() {
      expect(await call(PAT, "PUT", url("/columns/well"), { name: "" })).toEqual([400, { error: "Name the column" }]);
      r = await as(PAT, "PUT", url("/columns/well"), { name: "Keep" });
      expect(r.columns[0].name).toBe("Keep");
      const [a, b] = r.cards.map((c: Json) => c.id);
      for (let i = 0; i < 5; i++) r = await as(PAT, "POST", url(`/cards/${a}/vote`), { on: true });
      expect([r.cards[0].votes, r.dots_left]).toEqual([5, 0]);
      expect(await call(PAT, "POST", url(`/cards/${b}/vote`), { on: true })).toEqual([409, { error: "You've used all 5 dots" }]);
      r = await as(PAT, "POST", url(`/cards/${a}/vote`), { on: false });
      expect(r.dots_left).toBe(1);
      expect(await call(MO, "PATCH", url(`/cards/${b}`), { text: "Mine now" })).toEqual([403, { error: "Only who wrote a card can change its words" }]);
      const c = (await as(MO, "POST", url("/cards"), { col: "improve", text: "Slow CI" })).cards.at(-1).id;
      r = await as(MO, "POST", url(`/cards/${c}/group`), { into: a });
      expect(r.cards.find((x: Json) => x.id === c)).toMatchObject({ group: a, col: "well" });
      r = await as(MO, "POST", url(`/cards/${c}/group`), { into: null });
      expect(r.cards.find((x: Json) => x.id === c).group).toBeNull();
      expect((await call(MO, "POST", url("/options"), { timer: 5 }))[0]).toBe(400);
      r = await as(MO, "POST", url("/options"), { timer: 300 });
      expect(r.ends_in).toBeGreaterThan(299);
      r = await as(MO, "POST", url("/options"), { timer: 0 });
      expect(r.ends_in).toBeNull();
    },

    async test_4_an_action_becomes_a_task_and_back() {
      pid = (await as(ADA, "POST", "/api/plans", { name: "P", data: plan() })).id;
      const act = r.cards.find((x: Json) => x.col === "actions").id, well = r.cards[0].id;
      expect(await call(MO, "POST", url(`/cards/${well}/task`), { plan: pid, feature: "f1" })).toEqual([400, { error: "Only an action can become a task" }]);
      expect(await call(MO, "POST", url(`/cards/${act}/task`), { plan: pid, feature: "t1" })).toEqual([404, { error: "Feature not found in that plan" }]);
      r = await as(MO, "POST", url(`/cards/${act}/task`), { plan: pid, feature: "f1", owner: "Nia" });
      const task = r.cards.find((x: Json) => x.id === act).task;
      expect(task).toMatchObject({ plan: pid, plan_name: "P", feature: "Feature", status: "todo", gone: false });
      const saved = await as(MO, "GET", `/api/plans/${pid}`);
      expect(saved.data.items.find((i: Json) => i.id === task.item)).toMatchObject({ type: "task", parent: "f1", name: "Write a runbook", owner: "Nia" });
      expect(saved.updated_by).toBe("Mo Member via Retrospectives");
      expect(await call(MO, "POST", url(`/cards/${act}/task`), { plan: pid, feature: "f1" })).toEqual([409, { error: "That action is already a task" }]);
      expect(await call(PAT, "DELETE", url(`/cards/${act}/task`))).toEqual([403, { error: "Only who wrote the action or the facilitator can undo its task" }]);
      // A task someone changed since stays.
      const p = await as(MO, "GET", `/api/plans/${pid}`);
      const renamed = { ...p.data, items: p.data.items.map((i: Json) => (i.id === task.item ? { ...i, name: "Runbook v2" } : i)) };
      await as(MO, "PUT", `/api/plans/${pid}`, { data: renamed, base_rev: p.rev });
      expect(await call(MO, "DELETE", url(`/cards/${act}/task`))).toEqual([409, { error: "That task has changed since; remove it in the plan" }]);
      const p2 = await as(MO, "GET", `/api/plans/${pid}`);
      await as(MO, "PUT", `/api/plans/${pid}`, { data: { ...p2.data, items: p2.data.items.map((i: Json) => (i.id === task.item ? { ...i, name: "Write a runbook" } : i)) }, base_rev: p2.rev });
      r = await as(SAM, "DELETE", url(`/cards/${act}/task`));
      expect(r.cards.find((x: Json) => x.id === act).task).toBeNull();
      expect((await as(MO, "GET", `/api/plans/${pid}`)).data.items.some((i: Json) => i.id === task.item)).toBe(false);
      r = await as(MO, "POST", url(`/cards/${act}/task`), { plan: pid, feature: "f1" });
    },

    async test_5_finished_is_read_only_and_carries_its_actions() {
      expect(await call(SAM, "POST", url("/finish"))).toEqual([403, { error: "Only the facilitator can do that" }]);
      r = await as(MO, "POST", url("/finish"));
      expect(r.finished).toEqual(expect.any(Number));
      for (const [m, path, body] of [["POST", "/cards", { col: "well", text: "late" }], ["PUT", "/columns/well", { name: "X" }], ["POST", "/reveal", {}],
        ["POST", `/cards/${r.cards[0].id}/vote`, { on: true }]] as const) {
        expect(await call(MO, m, url(path), body)).toEqual([409, { error: "This retro is finished; it's read-only" }]);
      }
      const list = await as(MO, "GET", "/api/retros");
      expect(list.finished[0]).toMatchObject({ id: rid, name: "Sprint 15 retro", cards: 3, actions: 1 });
      // Mo's next retro for the same team opens with the open action on top.
      const next = await as(MO, "POST", "/api/retros", { name: "Sprint 16 retro" });
      expect(next.carried.map((c: Json) => [c.text, c.from, c.task?.plan])).toEqual([["Write a runbook", "Sprint 15 retro", pid]]);
    },
  }, test);

  test("a_finished_retro_survives_a_restart", async () => {
    const dir = tempDir();
    let srv = await startServer(dir, ["--demo-users"]);
    const as = async (method: string, path: string, body?: Json) => (await request(srv.port, method, path, body, { "X-Demo-User": MO }))[1];
    try {
      const id = (await as("POST", "/api/retros", { name: "Kept" })).id;
      await as("POST", `/api/retros/${id}/cards`, { col: "well", text: "Pairing" });
      await as("POST", `/api/retros/${id}/finish`);
      const before = await as("GET", `/api/retros/${id}`);
      await stopServer(srv);
      srv = await startServer(dir, ["--demo-users"]);
      expect((await as("GET", "/api/retros")).finished.map((x: Json) => x.id)).toEqual([id]);
      expect(await as("GET", `/api/retros/${id}`)).toEqual({ ...before, rev: expect.any(Number) });
    } finally {
      await stopServer(srv);
      removeDir(dir);
    }
  });

  test("retros_go_in_the_team_data_backup_and_restore_only_adds", async () => {
    const a = tempDir(), b = tempDir();
    const one = await startServer(a, ["--demo-users"]), two = await startServer(b, ["--demo-users"]);
    const on = (s: Json, who: string) => async (m: string, path: string, body?: Json) => (await request(s.port, m, path, body, { "X-Demo-User": who }))[1];
    try {
      const mo = on(one, MO), ada = on(one, ADA);
      const id = (await mo("POST", "/api/retros", { name: "Backed up" })).id;
      const c = (await mo("POST", `/api/retros/${id}/cards`, { col: "well", text: "Pairing" })).cards[0].id;
      await mo("POST", `/api/retros/${id}/reveal`);
      await mo("POST", `/api/retros/${id}/cards/${c}/vote`, { on: true });
      await mo("POST", `/api/retros/${id}/finish`);
      const td = (await ada("GET", "/api/export")).team_data;
      expect(td.retros).toEqual([expect.objectContaining({ id, name: "Backed up", team: "Data platform", sprint: null, created_by: MO,
        cards: [expect.objectContaining({ text: "Pairing", by: MO, votes: [MO] })] })]);
      const bad = { ...td, retros: [...td.retros, { id: "bad id!", name: "x" }, { ...td.retros[0], id: "noteam", team: "Gone team" }] };
      const r = await on(two, ADA)("POST", "/api/team/restore", { team_data: bad });
      expect(r.retros).toEqual({ added: 1, updated: 0 });
      expect(r.summary).toContain("1 retro");
      expect(r.skipped).toBeGreaterThanOrEqual(2);
      const there = await on(two, MO)("GET", `/api/retros/${id}`);
      expect(there).toMatchObject({ name: "Backed up", team: "Data platform", finished: expect.any(Number) });
      expect(there.cards[0]).toMatchObject({ text: "Pairing", mine: true, voted: 1 });
      // Again: nothing new, never overwritten.
      expect((await on(two, ADA)("POST", "/api/team/restore", { team_data: td })).retros).toEqual({ added: 0, updated: 0 });
    } finally {
      await stopServer(one);
      await stopServer(two);
      removeDir(a);
      removeDir(b);
    }
  });

  test("retros_need_a_sign_in_and_404_when_off", async () => {
    const plain = tempDir(), off = tempDir();
    const a = await startServer(plain), b = await startServer(off, ["--demo-users"]);
    const ada = { "X-Demo-User": ADA };
    try {
      expect(await request(a.port, "GET", "/api/retros", undefined, { "X-User": "kim" })).toEqual([404, { error: "Retrospectives need a sign-in proxy (--trust-user-header)" }]);
      expect((await request(b.port, "PATCH", "/api/modules/retros", { on: false }, ada))[1]).toMatchObject({ id: "retros", on: false });
      for (const [m, path] of [["GET", "/api/retros"], ["POST", "/api/retros"], ["GET", "/api/retros/x"]] as const) {
        expect(await request(b.port, m, path, m === "GET" ? undefined : {}, ada)).toEqual([404, { error: "Unknown endpoint" }]);
      }
    } finally {
      await stopServer(a);
      await stopServer(b);
      removeDir(plain);
      removeDir(off);
    }
  });
});
