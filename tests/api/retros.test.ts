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
      expect(await as(MO, "GET", "/api/retros")).toEqual({ live: 0, boards: [], finished: [], archived: [] });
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

    // #671, decisions 100 and 219: a team board's link is for the team's people and admins, whoever started it; anyone
    // else, a PM of another team included, gets on every path what a link to no board at all gets.
    async test_1a_a_team_boards_link_is_for_the_team_and_admins() {
      const gone: [number, Json] = [404, { error: "Retro not found" }], nia = (await as(ADA, "GET", "/api/people")).find((x: Json) => x.login === NIA);
      const card = (await as(MO, "POST", url("/cards"), { col: "well", text: "Team words" })).cards[0].id;
      const shut = async () => {
        for (const [m, path, body] of [["GET", ""], ["POST", "/join"], ["POST", "/leave"], ["POST", "/cards", { col: "well", text: "x" }], ["PATCH", `/cards/${card}`, { col: "improve" }],
          ["POST", `/cards/${card}/vote`, { on: true }], ["PUT", "/columns/well", { name: "x" }], ["POST", "/reveal"], ["POST", "/finish"], ["POST", "/template", { name: "x" }], ["DELETE", ""]] as [string, string, Json?][]) {
          expect([m, path, await call(NIA, m, url(path), body)]).toEqual([m, path, gone]);
        }
        expect(await call(NIA, "POST", "/api/retros", { clone: rid })).toEqual(gone);
        expect((await as(NIA, "GET", "/api/retros")).boards.map((x: Json) => x.id)).not.toContain(rid);
      };
      await shut();
      const other = await as(ADA, "POST", "/api/teams", { name: "Elsewhere" });
      await as(ADA, "PATCH", `/api/people/${nia.id}`, { team_id: other.id, role: "pm" });
      await shut();
      // The team's PM, a member and an admin (on whatever team) get in by the same link.
      for (const who of [PAT, SAM, ADA]) expect([who, (await call(who, "POST", url("/join")))[0]]).toEqual([who, 200]);
      for (const who of [PAT, ADA]) await as(who, "POST", url("/leave"));
      // Added to the team, Nia gets in as a member, not as its facilitator.
      await as(ADA, "PATCH", `/api/people/${nia.id}`, { team_id: (await as(MO, "GET", url())).team_id, role: "member" });
      expect(await call(NIA, "POST", url("/join"))).toMatchObject([200, { id: rid, can_facilitate: false }]);
      expect(await call(NIA, "POST", url("/reveal"))).toEqual([403, { error: "Only the facilitator can do that" }]);
      await as(NIA, "POST", url("/leave"));
      await as(ADA, "PATCH", `/api/people/${nia.id}`, { team_id: null });
      await shut();
      await as(ADA, "DELETE", `/api/teams/${other.id}`);
      await as(MO, "DELETE", url(`/cards/${card}`));
      // A board for anyone signed in lets the same person in by its link, but only its facilitator or an admin runs it.
      const open = await as(MO, "POST", "/api/retros", { name: "Open to all", team_id: null });
      expect((await call(NIA, "POST", `/api/retros/${open.id}/join`))[0]).toBe(200);
      expect(await call(NIA, "POST", `/api/retros/${open.id}/finish`)).toEqual([403, { error: "Only the facilitator can do that" }]);
      await as(MO, "POST", `/api/retros/${open.id}/finish`);
      await as(MO, "DELETE", `/api/retros/${open.id}`);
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

    async test_3a_holes_and_taking_votes_back() {
      const [a, b] = r.cards.map((c: Json) => c.id);
      expect(r).toMatchObject({ downs: 3, downs_left: 3 });
      expect(await call(PAT, "POST", url(`/cards/${b}/vote`), { on: true, down: "yes" })).toEqual([400, { error: "down must be true or false" }]);
      expect(await call(PAT, "POST", url(`/cards/${b}/vote`), { on: false, down: true })).toEqual([409, { error: "You have no hole on that card" }]);
      for (let i = 0; i < 3; i++) r = await as(PAT, "POST", url(`/cards/${b}/vote`), { on: true, down: true });
      // Holes are their own allowance: Pat's last dot is still there.
      expect([r.cards[1].downs, r.cards[1].downed, r.downs_left, r.dots_left]).toEqual([3, 3, 0, 1]);
      expect(await call(PAT, "POST", url(`/cards/${a}/vote`), { on: true, down: true })).toEqual([409, { error: "You've used all 3 holes" }]);
      r = await as(PAT, "POST", url(`/cards/${b}/vote`), { on: false, down: true });
      expect([r.cards[1].downs, r.downs_left, r.cards[0].votes]).toEqual([2, 1, 4]);
      // Someone else sees the count, not as theirs.
      expect((await as(MO, "GET", url())).cards[1]).toMatchObject({ downs: 2, downed: 0 });
    },

    async test_3aa_clear_my_votes_leaves_everyone_elses() {
      const [a, b] = r.cards.map((c: Json) => c.id);
      await as(MO, "POST", url(`/cards/${a}/vote`), { on: true });
      await as(MO, "POST", url(`/cards/${b}/vote`), { on: true, down: true });
      r = await as(PAT, "DELETE", url("/votes"));
      expect([r.dots_left, r.downs_left, r.cards[0].votes, r.cards[0].voted, r.cards[1].downs, r.cards[1].downed]).toEqual([5, 3, 1, 0, 1, 0]);
      const mo = await as(MO, "GET", url());
      expect([mo.dots_left, mo.downs_left, mo.cards[0].voted, mo.cards[1].downed]).toEqual([4, 2, 1, 1]);
      // Put Pat's back as the tests after this one expect them, and Mo's away.
      await as(MO, "DELETE", url("/votes"));
      for (let i = 0; i < 4; i++) await as(PAT, "POST", url(`/cards/${a}/vote`), { on: true });
      for (let i = 0; i < 2; i++) r = await as(PAT, "POST", url(`/cards/${b}/vote`), { on: true, down: true });
      expect([r.cards[0].votes, r.cards[1].downs, r.dots_left]).toEqual([4, 2, 1]);
    },

    async test_3b_the_facilitator_shapes_the_columns() {
      for (const [m, path, body] of [["POST", "/columns", { name: "Kudos" }], ["PUT", "/columns/well", { index: 1 }], ["PUT", "/columns/well", { tone: 2 }], ["DELETE", "/columns/well", {}]] as const) {
        expect(await call(SAM, m, url(path), body)).toEqual([403, { error: "Only the facilitator can do that" }]);
      }
      expect(await call(MO, "POST", url("/columns"), { name: "" })).toEqual([400, { error: "Name the column" }]);
      r = await as(MO, "POST", url("/columns"), { name: "Kudos" });
      const k = r.columns.at(-1).id;
      expect(r.columns.map((c: Json) => c.name)).toEqual(["Keep", "To improve", "Actions", "Kudos"]);
      expect(await call(MO, "PUT", url(`/columns/${k}`), { index: 9 })).toEqual([400, { error: "index must be a whole number from 0 to 3" }]);
      r = await as(MO, "PUT", url(`/columns/${k}`), { index: 0, name: "Thanks" });
      expect(r.columns.map((c: Json) => c.name)).toEqual(["Thanks", "Keep", "To improve", "Actions"]);
      // before: in front of a column by id, or null for the end (#368); the index form above stays.
      expect(await call(SAM, "PUT", url(`/columns/${k}`), { before: null })).toEqual([403, { error: "Only the facilitator can do that" }]);
      expect(await call(MO, "PUT", url(`/columns/${k}`), { before: "nope" })).toEqual([400, { error: "before must be a column id or null" }]);
      r = await as(MO, "PUT", url(`/columns/${k}`), { before: null });
      expect(r.columns.map((c: Json) => c.id)).toEqual(["well", "improve", "actions", k]);
      r = await as(MO, "PUT", url(`/columns/${k}`), { before: "improve" });
      expect(r.columns.map((c: Json) => c.id)).toEqual(["well", k, "improve", "actions"]);
      r = await as(MO, "PUT", url(`/columns/${k}`), { before: "well" });
      expect(r.columns.map((c: Json) => c.id)).toEqual([k, "well", "improve", "actions"]);
      expect(await call(MO, "PUT", url(`/columns/${k}`), { tone: 7 })).toEqual([400, { error: "tone must be a whole number from 1 to 6" }]);
      r = await as(MO, "PUT", url(`/columns/${k}`), { tone: 5 });
      expect(r.columns[0]).toEqual({ id: k, name: "Thanks", tone: 5 });
      // A card goes in the new column, then goes with it.
      r = await as(SAM, "POST", url("/cards"), { col: k, text: "Thanks Pat" });
      const n = r.cards.length;
      expect(await call(MO, "DELETE", url("/columns/actions"))).toEqual([409, { error: "The Actions column stays: its cards become tasks" }]);
      r = await as(MO, "DELETE", url(`/columns/${k}`));
      expect([r.columns.length, r.cards.length]).toEqual([3, n - 1]);
      expect(await call(MO, "DELETE", url(`/columns/${k}`))).toEqual([404, { error: "Column not found" }]);
    },

    async test_3c_comments() {
      const a = r.cards[0].id;
      expect(await call(SAM, "POST", url(`/cards/${a}/comments`), { text: " " })).toEqual([400, { error: "A comment needs some words" }]);
      r = await as(SAM, "POST", url(`/cards/${a}/comments`), { text: "Agreed" });
      r = await as(PAT, "POST", url(`/cards/${a}/comments`), { text: "x".repeat(600) });
      const [s, p] = r.cards[0].comments;
      expect(s).toMatchObject({ text: "Agreed", mine: false, can_delete: false, at: expect.any(Number) });
      expect(s.by_name).toStartWith("Sam");
      expect([p.text.length, p.mine, p.can_delete]).toEqual([500, true, true]);
      expect((await as(MO, "GET", url())).cards[0].comments.map((c: Json) => c.can_delete)).toEqual([true, true]);
      expect(await call(PAT, "DELETE", url(`/cards/${a}/comments/${s.id}`))).toEqual([403, { error: "Only who wrote a comment or the facilitator can delete it" }]);
      r = await as(PAT, "DELETE", url(`/cards/${a}/comments/${p.id}`));
      r = await as(MO, "DELETE", url(`/cards/${a}/comments/${s.id}`));
      expect(r.cards[0].comments).toEqual([]);
      for (let i = 0; i < 50; i++) await as(SAM, "POST", url(`/cards/${a}/comments`), { text: `c${i}` });
      expect(await call(SAM, "POST", url(`/cards/${a}/comments`), { text: "one more" })).toEqual([409, { error: "A card holds up to 50 comments" }]);
      r = await as(MO, "GET", url());
    },

    async test_3d_a_hidden_cards_comments_stay_hidden() {
      const h = await as(MO, "POST", "/api/retros", { name: "Hidden talk" }), hu = (rest: string) => `/api/retros/${h.id}${rest}`;
      const c = (await as(SAM, "POST", hu("/cards"), { col: "well", text: "Secret" })).cards[0].id;
      const cm = (await as(SAM, "POST", hu(`/cards/${c}/comments`), { text: "Only mine" })).cards[0].comments[0];
      const seen = await as(MO, "GET", hu(""));
      expect(seen.cards[0]).toMatchObject({ text: null, comments: null });
      expect(JSON.stringify(seen)).not.toContain("Only mine");
      expect(await call(MO, "POST", hu(`/cards/${c}/comments`), { text: "peek" })).toEqual([409, { error: "Reveal the cards first" }]);
      expect(await call(MO, "DELETE", hu(`/cards/${c}/comments/${cm.id}`))).toEqual([404, { error: "Comment not found" }]);
      expect((await as(MO, "POST", hu("/reveal"))).cards[0].comments.map((x: Json) => x.text)).toEqual(["Only mine"]);
      await as(MO, "POST", hu("/finish"));
      await as(MO, "DELETE", hu(""));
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
      // A card that is a task stays in Actions, so its task keeps its card (and Undo).
      const held: [number, Json] = [409, { error: "\"Write a runbook\" is a task in P; undo the task first" }];
      expect(await call(MO, "PATCH", url(`/cards/${act}`), { col: "well" })).toEqual(held);
      expect(await call(MO, "POST", url(`/cards/${act}/group`), { into: well })).toEqual(held);
      expect(r.cards.find((x: Json) => x.id === act).col).toBe("actions");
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
      expect(list.finished[0]).toMatchObject({ id: rid, name: "Sprint 15 retro", cards: 3, actions: 1, archived: null });
      // The facilitator (or an admin) archives a finished retro, and can bring it back.
      expect(await call(SAM, "POST", url("/archive"), { on: true })).toEqual([403, { error: "Only the facilitator or an admin can archive a retro" }]);
      expect((await as(MO, "POST", url("/archive"), { on: true })).archived).toEqual(expect.any(Number));
      const arch = await as(MO, "GET", "/api/retros");
      expect([arch.finished.some((x: Json) => x.id === rid), arch.archived.map((x: Json) => x.id)]).toEqual([false, [rid]]);
      expect((await as(ADA, "POST", url("/archive"), { on: false })).archived).toBeNull();
      // Mo's next retro for the same team opens with the open action on top.
      const next = await as(MO, "POST", "/api/retros", { name: "Sprint 16 retro" });
      expect(next.carried.map((c: Json) => [c.text, c.from, c.task?.plan])).toEqual([["Write a runbook", "Sprint 15 retro", pid]]);
      // Only a finished retro can be deleted, by its facilitator or an admin.
      expect(await call(MO, "DELETE", `/api/retros/${next.id}`)).toEqual([409, { error: "Finish the retro before deleting it" }]);
      await as(MO, "POST", `/api/retros/${next.id}/finish`);
      expect(await call(SAM, "DELETE", `/api/retros/${next.id}`)).toEqual([403, { error: "Only the facilitator or an admin can delete a retro" }]);
      expect(await as(MO, "DELETE", `/api/retros/${next.id}`)).toEqual({ deleted: next.id });
      expect(await call(MO, "GET", `/api/retros/${next.id}`)).toEqual([404, { error: "Retro not found" }]);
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
      await mo("POST", `/api/retros/${id}/cards/${c}/vote`, { on: true, down: true });
      await mo("POST", `/api/retros/${id}/cards/${c}/comments`, { text: "Keep it" });
      await mo("POST", `/api/retros/${id}/finish`);
      await mo("POST", `/api/retros/${id}/archive`, { on: true });
      const td = (await ada("GET", "/api/export")).team_data;
      expect(td.retros).toEqual([expect.objectContaining({ id, name: "Backed up", team: "Data platform", sprint: null, created_by: MO, archived: expect.any(Number),
        cards: [expect.objectContaining({ text: "Pairing", by: MO, votes: [MO], downs: [MO], comments: [expect.objectContaining({ text: "Keep it", by: MO })] })] })]);
      const bad = { ...td, retros: [...td.retros, { id: "bad id!", name: "x" }, { ...td.retros[0], id: "noteam", team: "Gone team" }] };
      const r = await on(two, ADA)("POST", "/api/team/restore", { team_data: bad });
      expect(r.retros).toEqual({ added: 1, updated: 0 });
      expect(r.summary).toContain("1 retro");
      expect(r.skipped).toBeGreaterThanOrEqual(2);
      const there = await on(two, MO)("GET", `/api/retros/${id}`);
      expect(there).toMatchObject({ name: "Backed up", team: "Data platform", finished: expect.any(Number) });
      expect(there.cards[0]).toMatchObject({ text: "Pairing", mine: true, voted: 1, downed: 1, comments: [expect.objectContaining({ text: "Keep it", mine: true })] });
      expect(there.archived).toEqual(expect.any(Number));
      // Again: nothing new, never overwritten.
      expect((await on(two, ADA)("POST", "/api/team/restore", { team_data: td })).retros).toEqual({ added: 0, updated: 0 });
    } finally {
      await stopServer(one);
      await stopServer(two);
      removeDir(a);
      removeDir(b);
    }
  });

  test("a_retro_starts_from_a_template_and_a_team_saves_its_own", async () => {
    const list = (await as(SAM, "GET", "/api/retros/templates")).templates;
    expect(list.map((x: Json) => x.id)).toEqual(["default", "start-stop-continue", "4ls", "mad-sad-glad", "sailboat"]);
    expect(await call(SAM, "POST", "/api/retros", { name: "X", template: "nope" })).toEqual([404, { error: "Template not found" }]);
    const ssc = await as(SAM, "POST", "/api/retros", { name: "SSC", template: "start-stop-continue" });
    expect(ssc.columns.map((c: Json) => c.id)).toEqual(["start", "stop", "continue", "actions"]);
    expect(ssc.columns[0]).toEqual({ id: "start", name: "Start", tone: 1, prompt: "What should we begin doing?" });
    await as(SAM, "POST", `/api/retros/${ssc.id}/columns`, { name: "Kudos" });
    // A new name drops the template's prompt, which asked about the old one.
    expect((await as(SAM, "PUT", `/api/retros/${ssc.id}/columns/stop`, { name: "Quit" })).columns[1]).toEqual({ id: "stop", name: "Quit", tone: 2 });
    expect(await call(MO, "POST", `/api/retros/${ssc.id}/template`, { name: "Ours" })).toEqual([403, { error: "Only the facilitator can do that" }]);
    expect(await call(SAM, "POST", `/api/retros/${ssc.id}/template`, { name: " " })).toEqual([400, { error: "Name the template" }]);
    const [code, tpl] = await call(SAM, "POST", `/api/retros/${ssc.id}/template`, { name: "Ours" });
    expect([code, tpl.builtin, tpl.team, tpl.columns.length, tpl.columns[4].name]).toEqual([201, false, "Data platform", 5, "Kudos"]);
    // The same name again replaces it; a teammate sees it and starts from it; someone on no team doesn't.
    expect((await call(SAM, "POST", `/api/retros/${ssc.id}/template`, { name: "Ours" }))[0]).toBe(200);
    expect((await as(MO, "GET", "/api/retros/templates")).templates.filter((x: Json) => !x.builtin).map((x: Json) => [x.name, x.can_delete])).toEqual([["Ours", false]]);
    expect((await as(NIA, "GET", "/api/retros/templates")).templates.filter((x: Json) => !x.builtin)).toEqual([]);
    expect(await call(NIA, "POST", "/api/retros", { name: "X", template: tpl.id })).toEqual([404, { error: "Template not found" }]);
    const from = await as(MO, "POST", "/api/retros", { name: "From ours", template: tpl.id });
    expect(from.columns).toEqual(tpl.columns);
    expect(await call(MO, "DELETE", `/api/retros/templates/${tpl.id}`)).toEqual([403, { error: "Only who saved a template or an admin can delete it" }]);
    expect(await as(SAM, "DELETE", `/api/retros/templates/${tpl.id}`)).toEqual({ deleted: tpl.id });
    for (const id of [ssc.id, from.id]) await as(id === ssc.id ? SAM : MO, "POST", `/api/retros/${id}/finish`);
  });

  test("a_column_holding_a_live_task_stays", async () => {
    // Only a board from before #359 could have a task outside Actions: restore one, open, with its task in Went well.
    const pid = (await as(ADA, "POST", "/api/plans", { name: "Legacy", data: plan() })).id;
    const card = { id: "legacyc1", col: "well", text: "Old task", by: MO, by_name: "Mo", votes: [], group: null, owner: "",
      task: { plan: pid, plan_name: "Legacy", item: "t1", feature: "Feature" } };
    const board = { id: "legacyb1", name: "Legacy retro", team: null, sprint: null, created: 1, created_by: MO, finished: null, by_name: "Mo",
      cols: [{ id: "well", name: "Went well" }, { id: "improve", name: "To improve" }, { id: "well", name: "Twice" }, { id: "actions", name: "Actions" }],
      hidden: false, revealed: true, cards: [card], carried: [] };
    expect((await as(ADA, "POST", "/api/team/restore", { team_data: { retros: [board] } })).retros).toEqual({ added: 1, updated: 0 });
    // A column id twice keeps the first.
    expect((await as(MO, "GET", "/api/retros/legacyb1")).columns.map((c: Json) => c.name)).toEqual(["Went well", "To improve", "Actions"]);
    expect(await call(MO, "DELETE", "/api/retros/legacyb1/columns/well")).toEqual([409, { error: "\"Old task\" is a task in Legacy; undo the task first" }]);
  });

  test("the_list_previews_columns_and_a_board_clones_for_its_team", async () => {
    const src = await as(SAM, "POST", "/api/retros", { name: "Cloned from", template: "mad-sad-glad" });
    await as(SAM, "POST", `/api/retros/${src.id}/cards`, { col: "glad", text: "Shipped" });
    const row = (await as(MO, "GET", "/api/retros")).boards.find((x: Json) => x.id === src.id);
    expect(row.columns).toEqual([{ id: "mad", name: "Mad", tone: 2, cards: 0 }, { id: "sad", name: "Sad", tone: 5, cards: 0 },
      { id: "glad", name: "Glad", tone: 1, cards: 1 }, { id: "actions", name: "Actions", tone: 3, cards: 0 }]);
    expect([row.can_facilitate, (await as(SAM, "GET", "/api/retros")).boards.find((x: Json) => x.id === src.id).can_facilitate]).toEqual([false, true]);
    // A clone takes the columns (colours and prompts too) and the team, not the cards; MO facilitates it.
    const [code, c] = await call(MO, "POST", "/api/retros", { clone: src.id });
    expect([code, c.name, c.team_id, c.cards, c.can_facilitate, c.sprint_id]).toEqual([201, "Cloned from (copy)", src.team_id, [], true, null]);
    expect(c.columns).toEqual(src.columns);
    const again = await as(MO, "POST", "/api/retros", { clone: src.id, name: "Again" });
    expect(again.name).toBe("Again");
    expect(await call(MO, "POST", "/api/retros", { clone: "nope" })).toEqual([404, { error: "Retro not found" }]);
    expect(await call(NIA, "POST", "/api/retros", { clone: src.id })).toEqual([404, { error: "Retro not found" }]);
    // A default board's columns have no tone of their own: tone null, so the page keeps their default colours.
    const plain = await as(MO, "POST", "/api/retros", { name: "Plain" });
    expect((await as(MO, "GET", "/api/retros")).boards.find((x: Json) => x.id === plain.id).columns.map((k: Json) => k.tone)).toEqual([null, null, null]);
    for (const [who, id] of [[SAM, src.id], [MO, c.id], [MO, again.id], [MO, plain.id]]) await as(who, "POST", `/api/retros/${id}/finish`);
  });

  test("two_teams_see_only_their_own_retros", async () => {
    const [, pay] = await call(ADA, "POST", "/api/teams", { name: "Payments" });
    const nia = (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === NIA);
    expect((await as(ADA, "PATCH", `/api/people/${nia.id}`, { team_id: pay.id, rev: nia.rev })).team_id).toBe(pay.id);
    try {
      const theirs = await as(NIA, "POST", "/api/retros", { name: "Payments retro" });
      const ours = await as(MO, "POST", "/api/retros", { name: "Data retro" });
      expect(theirs.team_id).toBe(pay.id);
      const ids = async (who: string, q = "") => (await as(who, "GET", "/api/retros" + q)).boards.map((x: Json) => x.id);
      expect(await ids(NIA)).toContain(theirs.id);
      expect(await ids(NIA)).not.toContain(ours.id);
      expect(await ids(MO)).not.toContain(theirs.id);
      expect(await ids(ADA)).toEqual(expect.arrayContaining([theirs.id, ours.id]));
      expect(await ids(ADA, `?team=${pay.id}`)).toEqual([theirs.id]);
      expect(await call(MO, "POST", `/api/retros/${theirs.id}/join`)).toEqual([404, { error: "Retro not found" }]);
      expect(await call(NIA, "GET", `/api/retros/${ours.id}`)).toEqual([404, { error: "Retro not found" }]);
      expect(await call(MO, "POST", "/api/retros", { clone: theirs.id })).toEqual([404, { error: "Retro not found" }]);
      expect(await call(MO, "POST", "/api/retros", { name: "X", team_id: pay.id })).toEqual([403, { error: "You can only start a retro for a team you can see" }]);
      const admin = await as(ADA, "POST", "/api/retros", { name: "For Payments", team_id: pay.id });
      expect(admin.team_id).toBe(pay.id);
      for (const [who, id] of [[NIA, theirs.id], [MO, ours.id], [ADA, admin.id]]) await as(who, "POST", `/api/retros/${id}/finish`);
    } finally {
      const now = (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === NIA);
      await as(ADA, "PATCH", `/api/people/${nia.id}`, { team_id: null, rev: now.rev });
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
