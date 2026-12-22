// McpTeamModulesTest: the team modules' AI tools (#722) at /ext/mcp: Standup, Ideas, Retrospectives, Scrum poker, the
// Health check, Objectives and the dashboard. A module that is off has no tools, one kept to PMs and admins none for a
// member, and what a tool writes "as me" is the token's owner's.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, http, inOrder, MO, PAT, plan, SAM, today, type Json } from "./helpers";

describe("McpTeamModulesTest", () => {
  const d = demoServer();
  const { as } = d;
  const tok: Record<string, string> = {};

  async function rpc(who: string, method: string, params: Json = {}): Promise<Json> {
    const r = await http(d.port, "POST", "/ext/mcp", {
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25", Authorization: `Bearer ${tok[who]}` },
    });
    expect(r.status).toBe(200);
    return r.body;
  }
  const names = async (who: string, prefix: string) => ((await rpc(who, "tools/list")).result.tools as Json[]).map(t => t.name as string).filter(n => n.startsWith(prefix));
  const tool = async (who: string, name: string, args: Json = {}) => {
    const r = await rpc(who, "tools/call", { name, arguments: args });
    expect(r.error).toBeUndefined();
    return { ...r.result.structuredContent, isError: r.result.isError };
  };

  inOrder({
    async test_1_off_and_kept_to_pms_means_no_tools() {
      await as(ADA, "PATCH", "/api/modules/tokens", { on: true });
      for (const who of [ADA, PAT, MO, SAM]) tok[who] = (await as(who, "POST", "/api/tokens", { name: "AI", expires: null })).token;
      // The Health check is off until an admin turns it on.
      const health = ["team_health", "team_open_health_round", "team_close_health_round", "team_answer_health"];
      expect((await names(MO, "team_")).filter(n => health.includes(n))).toEqual([]);
      await as(ADA, "PATCH", "/api/modules/health", { on: true });
      expect((await names(MO, "team_")).filter(n => n.includes("health"))).toEqual(health);
      await as(ADA, "PATCH", "/api/modules/ideas", { access: "pm" });
      expect([await names(MO, "team_ideas"), (await names(PAT, "team_ideas")).length]).toEqual([[], 1]);
      await as(ADA, "PATCH", "/api/modules/ideas", { access: "all" });
      await as(ADA, "PATCH", "/api/modules/standup", { on: false });
      expect(await names(MO, "team_standup")).toEqual([]);
      await as(ADA, "PATCH", "/api/modules/standup", { on: true });
    },

    async test_2_standup_as_me() {
      const w = await tool(MO, "team_write_standup", { yesterday: "Finished the importer", today: "Starting on sync", blockers: "none" });
      expect([w.summary, w.entry.name]).toEqual([`Posted your check-in for ${today()}.`, "Mo Member"]);
      // Always the token's owner's own: there is no argument for whose.
      expect((await rpc(MO, "tools/call", { name: "team_write_standup", arguments: { person_id: 1, today: "x" } })).result.isError).toBe(true);
      // Changing one field keeps the rest.
      const c = await tool(MO, "team_write_standup", { mood: 4, blockers: "Waiting on schema access" });
      expect([c.entry.yesterday, c.entry.mood, c.entry.blockers]).toEqual(["Finished the importer", 4, [{ text: "Waiting on schema access" }]]);
      const day = await tool(SAM, "team_standups");
      expect(day.entries.map((e: Json) => [e.name, e.today])).toEqual([["Mo Member", "Starting on sync"]]);
      expect(day.waiting.length).toBeGreaterThan(0);
      const p = await as(PAT, "POST", "/api/plans", { name: "Ingest", data: plan() });
      const x = await tool(MO, "team_standup_blocker_to_issue", { plan: "Ingest", blocker: "schema" });
      expect(x.isError).toBe(false);
      expect((await as(PAT, "GET", `/api/plans/${p.id}`)).data.raid.map((r: Json) => [r.type, r.title])).toEqual([["issue", "Waiting on schema access"]]);
      expect((await tool(MO, "team_standup_history", { days: 7 })).entries.length).toBe(1);
      expect((await tool(MO, "team_delete_standup", {})).isError).toBe(false);
    },

    async test_3_ideas() {
      const a = await tool(SAM, "team_add_idea", { title: "Export the map as PDF" });
      expect([a.idea.title, a.idea.by, a.idea.status]).toEqual(["Export the map as PDF", 'Sam Member (via token "AI")', "new"]);
      expect((await tool(MO, "team_vote_idea", { idea: "pdf" })).idea.votes).toBe(1);
      expect((await tool(MO, "team_change_idea", { idea: "pdf", status: "planned" })).isError).toBe(true);
      expect((await tool(PAT, "team_change_idea", { idea: "pdf", status: "considering" })).idea.status).toBe("considering");
      const pr = await tool(PAT, "team_promote_idea", { idea: "pdf", plan: "Ingest", under: "f1" });
      expect([pr.isError, pr.idea.in_plan, pr.idea.status]).toEqual([false, "Ingest", "planned"]);
      expect((await tool(MO, "team_ideas", { status: "planned" })).ideas.map((i: Json) => i.title)).toEqual(["Export the map as PDF"]);
    },

    async test_4_retros() {
      const b = await as(PAT, "POST", "/api/retros", { name: "Sprint 9 retro" });
      const c = await tool(MO, "team_add_retro_card", { board: "sprint 9", column: "actions", text: "Write a runbook", owner: "Mo" });
      expect([c.isError, c.card.text, c.card.by, c.card.owner]).toEqual([false, "Write a runbook", 'Mo Member (via token "AI")', "Mo"]);
      await as(PAT, "POST", `/api/retros/${b.id}/reveal`);
      const t = await tool(PAT, "team_retro_action_to_task", { board: b.id, card: "runbook", plan: "Ingest", feature: "f1" });
      expect(t.isError).toBe(false);
      const r = await tool(SAM, "team_retro", { board: "Sprint 9 retro" });
      expect(r.columns.find((x: Json) => x.id === "actions").cards).toEqual([expect.objectContaining({ text: "Write a runbook", task: { plan: "Ingest", status: expect.any(String) } })]);
      expect((await tool(SAM, "team_retros")).open.map((x: Json) => x.name)).toEqual(["Sprint 9 retro"]);
    },

    async test_5_poker() {
      const s = await as(PAT, "POST", "/api/poker", { name: "Refinement" });
      const a = await tool(PAT, "team_poker_add_stories", { session: "refine", titles: "Login page\nAudit log", plan: "Ingest", items: "t1" });
      expect([a.isError, a.summary]).toEqual([false, "3 stories added."]);
      expect((await tool(MO, "team_poker_session", { session: s.id })).stories.map((x: Json) => x.title)).toEqual(expect.arrayContaining(["Login page", "Audit log"]));
      expect((await tool(PAT, "team_poker_remove_story", { session: "Refinement", story: "audit" })).isError).toBe(false);
      expect((await tool(MO, "team_poker")).live.map((x: Json) => [x.name, x.stories])).toEqual([["Refinement", 2]]);
      expect((await tool(PAT, "team_add_poker_deck", { name: "Hours", cards: "1, 2, 4, 8" })).isError).toBe(false);
      expect((await tool(MO, "team_poker_decks")).decks.map((x: Json) => x.name)).toEqual(["Hours"]);
      expect((await tool(PAT, "team_delete_poker_deck", { deck: "Hours" })).isError).toBe(false);
    },

    async test_6_health_check() {
      await tool(PAT, "team_set_health_questions", { questions: "We ship often\nWe help each other" });
      expect((await tool(PAT, "team_open_health_round", { name: "December" })).isError).toBe(false);
      for (const who of [PAT, MO, SAM]) expect((await tool(who, "team_answer_health", { scores: "4, 5" })).isError).toBe(false);
      expect((await tool(MO, "team_answer_health", { scores: "9, 1" })).isError).toBe(true);
      const c = await tool(PAT, "team_close_health_round");
      expect(c.round).toMatchObject({ name: "December", answers: 3, scores: [4, 5] });
      expect((await tool(SAM, "team_health")).rounds.length).toBe(1);
    },

    async test_7_objectives_and_the_dashboard() {
      const add = await tool(PAT, "team_add_objective", { title: "Ship ingest", planned_bv: 8, key_results: "Sources live: 1/3", links: "Ingest: t1" });
      expect([add.isError, add.objective.key_results, add.objective.items]).toEqual([false, [{ name: "Sources live", current: 1, target: 3 }], [{ plan: "Ingest", item: "Task" }]]);
      // A member reads objectives and votes, but isn't offered the PM's changes.
      expect((await rpc(MO, "tools/call", { name: "team_add_objective", arguments: { title: "x", planned_bv: 1 } })).error.code).toBe(-32602);
      expect((await tool(PAT, "team_change_objective", { objective: "ingest", actual_bv: 6 })).objective.actual_bv).toBe(6);
      const v = await tool(MO, "team_confidence_vote", { value: 4 });
      expect([v.isError, v.vote.mine]).toEqual([false, { value: 4, reason: null }]);
      const list = await tool(SAM, "team_objectives");
      expect([list.objectives.map((o: Json) => o.title), list.vote.count]).toEqual([["Ship ingest"], 1]);
      expect((await tool(PAT, "team_delete_objective", { objective: "Ship ingest" })).isError).toBe(false);
      const dash = await tool(MO, "team_dashboard");
      expect(Array.isArray(dash.widgets)).toBe(true);
    },
  }, test);
});
