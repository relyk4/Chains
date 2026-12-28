// McpEditTest: the AI tools that change plans (#719) at /ext/mcp. Item, link and release changes go through the edits
// endpoint (#717) and show in the plan and its History under the token; refusals are the page's; plan-level tools call
// the plan's own routes; deleting, archiving and restoring are marked destructive, and a restore undoes a mistake.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, http, inOrder, MO, PAT, SAM, type Json } from "./helpers";

describe("McpEditTest", () => {
  const d = demoServer();
  const { as } = d;
  const tok: Record<string, string> = {};
  let pid = "";

  async function rpc(who: string, method: string, params: Json = {}): Promise<Json> {
    const r = await http(d.port, "POST", "/ext/mcp", {
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25", Authorization: `Bearer ${tok[who]}` },
    });
    expect([r.status, r.body.error]).toEqual([200, undefined]);
    return r.body.result;
  }
  const tool = async (who: string, name: string, args: Json = {}) => { const r = await rpc(who, "tools/call", { name, arguments: args }); return { ...r.structuredContent, isError: r.isError } };
  const plan = async () => (await as(PAT, "GET", `/api/plans/${pid}`)).data;
  const byName = async (n: string) => (await plan()).items.find((i: Json) => i.name === n);

  inOrder({
    async test_1_change_tools_and_their_hints() {
      await as(ADA, "PATCH", "/api/modules/tokens", { on: true });
      for (const who of [PAT, MO, SAM]) tok[who] = (await as(who, "POST", "/api/tokens", { name: "AI", expires: null })).token;
      const tools = (await rpc(SAM, "tools/list")).tools as Json[], hint = (n: string) => tools.find(t => t.name === n).annotations;
      const destructive = tools.filter(t => t.name.startsWith("plan_") && t.annotations.destructiveHint).map(t => t.name);
      expect(destructive).toEqual(expect.arrayContaining(["plan_delete_items", "plan_unlink", "plan_delete_release", "plan_archive", "plan_delete", "plan_restore_version", "plan_apply_scenario", "plan_discard_scenario"]));
      expect(destructive.filter(n => /^plan_(change|add|move|link|create|update|save|set|make|get)/.test(n) && n !== "plan_change_comment")).toEqual([]);
      expect([hint("plan_change_items").readOnlyHint, hint("plan_change_items").destructiveHint, hint("plan_get_access").readOnlyHint]).toEqual([false, false, true]);
    },

    async test_2_build_a_plan_from_sentences() {
      const made = await tool(PAT, "plan_create", { name: "Ingest" });
      pid = made.plan.id;
      const add = (args: Json) => tool(PAT, "plan_add_item", { plan: "Ingest", ...args });
      expect((await add({ type: "objective", name: "Data in" })).added).toEqual(["1"]);
      await add({ type: "feature", under: "1", name: "Ingest" });
      await add({ type: "task", under: "1.1", name: "Parse files", owner: "Mo", due: "2031-01-10", sp: 3 });
      const r = await add({ type: "task", under: "Ingest", name: "Schema review", owner: "Sam", status: "doing" });
      expect(r).toMatchObject({ summary: "Saved as rev 5: 1 item changed.", added: ["1.1.2"], changed: [{ no: "1.1.2", name: "Schema review", status: "In progress", owner: "Sam", started: expect.any(String) }] });
      const l = await tool(PAT, "plan_link", { plan: pid, item: "1.1.1", waits_on: "Schema review", note: "after the review" });
      expect(l.caused.map((c: Json) => c.text)).toContain("1.1.1 now lands in step 2 (was 1)");
      expect((await byName("Parse files")).deps).toEqual([expect.objectContaining({ id: (await byName("Schema review")).id, type: "FS", note: "after the review" })]);
      // The page's own refusal, and nothing saved.
      const loop = await tool(PAT, "plan_link", { plan: pid, item: "1.1.2", waits_on: "1.1.1" });
      expect([loop.isError, loop.summary]).toEqual([true, "Edit 1: That link would create a loop"]);
    },

    async test_3_change_several_and_say_what_it_caused() {
      await tool(PAT, "plan_change_item", { plan: pid, item: "1.1.2", status: "blocked", blocker: "Waiting on the data owners" });
      const r = await tool(PAT, "plan_change_items", { plan: pid, items: "1.1.1, 1.1.2", owner: "Pat", shift_days: 7 });
      expect(r.changed.map((c: Json) => [c.no, c.owner])).toEqual([["1.1.1", "Pat"], ["1.1.2", "Pat"]]);
      expect((await byName("Parse files")).due).toBe("2031-01-17");
      const done = await tool(PAT, "plan_change_item", { plan: pid, item: "1.1.2", status: "done" });
      expect(done.caused.map((c: Json) => c.text)).toEqual(expect.arrayContaining(["1.1.2 is now done", "1.1.1 is no longer held up"]));
      // An external blocker holds a task up; it isn't Blocked (#816).
      const held = await tool(PAT, "plan_change_item", { plan: pid, item: "1.1.1", blocker: "Waiting on the vendor" });
      expect([held.caused.map((c: Json) => c.text), held.changed[0].status, held.changed[0].held_up]).toEqual([["1.1.1 is now to do, held up"], "To do, held up", true]);
      expect((await tool(PAT, "plan_change_item", { plan: pid, item: "1.1.1", blocker: "" })).caused.map((c: Json) => c.text)).toEqual(["1.1.1 is now ready to start", "1.1.1 is no longer held up"]);
      // History shows the change under the person, with the token.
      const h = await as(PAT, "GET", `/api/plans/${pid}/changes?limit=5`);
      expect(h[0].user).toBe('Pat Manager (via token "AI")');
      // A name that matches several items: the matches come back and nothing changes.
      await tool(PAT, "plan_add_item", { plan: pid, type: "task", under: "1.1", name: "Parse files again" });
      const two = await tool(PAT, "plan_change_items", { plan: pid, items: "parse", status: "done" });
      expect([two.isError, two.matches.map((m: Json) => m.no)]).toEqual([true, ["1.1.1", "1.1.3"]]);
      const gone = await tool(PAT, "plan_delete_items", { plan: pid, items: "Parse files again" });
      expect(gone.changed).toEqual([expect.objectContaining({ no: "1.1.3", deleted: true })]);
    },

    async test_4_milestones_and_releases() {
      await tool(PAT, "plan_add_item", { plan: pid, type: "milestone", name: "Go live", due: "2031-02-01" });
      expect((await tool(PAT, "plan_change_items", { plan: pid, items: "M1", status: "reached" })).changed[0].status).toBe("Reached");
      expect((await tool(PAT, "plan_add_release", { plan: pid, name: "R1 Ingest", due: "2031-02-01" })).added).toEqual(["R1 Ingest"]);
      await tool(PAT, "plan_change_items", { plan: pid, items: "1.1", release: "r1" });
      await tool(PAT, "plan_change_release", { plan: pid, release: "R1", status: "active" });
      expect((await plan()).releases.map((r: Json) => [r.name, r.status])).toEqual([["R1 Ingest", "active"]]);
      await tool(PAT, "plan_delete_release", { plan: pid, release: "R1 Ingest" });
      const p = await plan();
      expect([p.releases, p.items.find((i: Json) => i.type === "feat").rel]).toEqual([[], ""]);
    },

    async test_5_access_and_locks_follow_the_owner() {
      const team = (await as(ADA, "GET", "/api/teams"))[0];
      const set = await tool(PAT, "plan_set_access", { plan: pid, open: false, grants: "Mo Member: edit, sam@demo.example: view" });
      expect([set.restricted, set.grants]).toEqual([true, [{ person: "Mo Member", level: "edit" }, { person: "Sam Member", level: "view" }]]);
      expect((await tool(PAT, "plan_set_locks", { plan: pid, locks: "status, dates" })).locks).toEqual(["dates", "status"]);
      const sam = await tool(SAM, "plan_change_item", { plan: pid, item: "1.1.1", name: "x" });
      expect([sam.isError, sam.summary]).toEqual([true, "You can only view this plan; ask one of its managers for edit access"]);
      const mo = await tool(MO, "plan_change_items", { plan: pid, items: "1.1.1", status: "doing" });
      expect(mo.summary).toBe("Edit 1: Status is locked on this plan: only its managers can change it");
      expect((await tool(MO, "plan_change_item", { plan: pid, item: "1.1.1", notes: "Mo was here" })).isError).toBe(false);
      expect((await tool(MO, "plan_set_locks", { plan: pid, locks: "none" })).summary).toBe("Only the plan's managers can lock fields");
      expect((await tool(MO, "plan_get_access", { plan: pid })).your_access).toBe("edit");
      const owner = await tool(PAT, "plan_set_owner", { plan: pid, person: "Mo Member" });
      expect([owner.summary, owner.owner]).toEqual(["Owner changed; you can no longer open this plan.", "Mo Member"]);
      await tool(MO, "plan_set_access", { plan: pid, open: true });
      // A member may rename it, but moving it to a team is a PM's or an admin's: the page's refusal.
      expect((await tool(MO, "plan_update", { plan: pid, team: team.name })).summary).toBe("Only an admin, or the PM of both teams, can move a plan to another team");
      expect((await tool(MO, "plan_update", { plan: pid, name: "Ingest plan" })).summary).toBe("Plan updated.");
      expect((await as(MO, "GET", `/api/plans/${pid}`)).name).toBe("Ingest plan");
    },

    async test_6_a_mistake_is_undone_by_restoring_the_version_before() {
      await tool(MO, "plan_save_version", { plan: pid, note: "Before the cleanup" });
      const v = (await as(MO, "GET", `/api/plans/${pid}/versions`))[0];
      expect(v.note).toBe("Before the cleanup");
      await tool(MO, "plan_delete_items", { plan: pid, items: "1" });
      expect((await plan()).items.filter((i: Json) => i.type !== "ms")).toEqual([]);
      const back = await tool(MO, "plan_restore_version", { plan: pid, version: v.id });
      expect(back.isError).toBe(false);
      expect((await plan()).items.map((i: Json) => i.name)).toContain("Schema review");
    },

    async test_7_scenarios_and_the_plan_itself() {
      const s = await tool(MO, "plan_make_scenario", { plan: pid, name: "Faster" });
      await tool(MO, "plan_change_item", { plan: s.scenario.id, item: "1.1.1", sp: 5 });
      expect((await tool(MO, "plan_scenarios", { plan: pid })).scenarios.map((x: Json) => x.name)).toEqual(["Faster"]);
      expect((await tool(MO, "plan_apply_scenario", { plan: pid, scenario: "faster" })).isError).toBe(false);
      expect((await byName("Parse files")).sp).toBe(5);
      await tool(MO, "plan_make_scenario", { plan: pid, name: "Slower" });
      expect((await tool(MO, "plan_discard_scenario", { plan: pid, scenario: "Slower" })).summary).toBe("Scenario discarded.");
      const copy = await tool(SAM, "plan_create", { copy_of: "Ingest plan" });
      expect(copy.plan.name).toBe("Copy of Ingest plan");
      expect((await tool(SAM, "plan_delete", { plan: copy.plan.id })).isError).toBe(true);
      await tool(SAM, "plan_archive", { plan: copy.plan.id });
      expect((await tool(SAM, "plan_delete", { plan: copy.plan.id })).summary).toBe("Plan deleted.");
      expect((await tool(SAM, "plan_list")).plans.map((p: Json) => p.name)).toEqual(["Ingest plan"]);
    },
  }, test);
});
