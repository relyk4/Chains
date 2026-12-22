// McpTest: the MCP endpoint (#711) at /ext/mcp with an access token: the 2026-07-28 revision's discovery, headers and
// errors, the 2025 handshake, and the time-off tools acting as the token's owner with the Calendar's own rules.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, http, inOrder, MO, PAT, SAM, type Json } from "./helpers";

const V = "2026-07-28";
/** The rest of the Calendar's tools a member is offered (#720); a PM's and an admin's aren't. */
const MEMBER_CALENDAR = ["calendar_holidays", "calendar_mark_holiday_worked", "calendar_holiday_bank", "calendar_check_pto", "calendar_sprints", "calendar_capacity",
  "calendar_velocity", "calendar_workload", "calendar_pis", "calendar_pi_capacity"];
/** The people and team tools a member is offered (#721: reading only), the team modules' that are on (#722; not the
 * Health check, off until an admin turns it on, nor the PM's changes to objectives), and reading the modules. */
const MEMBER_TEAM = ["team_people", "team_list", "team_settings",
  "team_standups", "team_write_standup", "team_delete_standup", "team_standup_history", "team_standup_blocker_to_issue", "team_objectives", "team_confidence_vote",
  "team_ideas", "team_add_idea", "team_change_idea", "team_vote_idea", "team_promote_idea", "team_retros", "team_retro", "team_add_retro_card", "team_retro_action_to_task",
  "team_poker", "team_poker_session", "team_poker_add_stories", "team_poker_remove_story", "team_poker_decks", "team_add_poker_deck", "team_delete_poker_deck",
  "team_dashboard", "admin_modules"];
/** The plan tools (#718, #719), offered to everyone: plans aren't a module, and each plan's access is checked per call. */
const PLAN_TOOLS = ["plan_list", "plan_search", "plan_history", "plan_versions", "plan_portfolio", "plan_outline", "plan_item", "plan_find", "plan_problems",
  "plan_critical_path", "plan_releases", "plan_progress", "plan_add_item", "plan_change_item", "plan_change_items", "plan_move_item", "plan_delete_items", "plan_link", "plan_unlink",
  "plan_add_release", "plan_change_release", "plan_delete_release", "plan_create", "plan_update", "plan_archive", "plan_delete", "plan_save_version",
  "plan_restore_version", "plan_get_access", "plan_set_access", "plan_set_owner", "plan_set_locks", "plan_scenarios", "plan_make_scenario", "plan_apply_scenario",
  "plan_discard_scenario",
  // #723: comments, watching, the inbox and files; the plan logs' tools while their modules are on (a member reads reports).
  "plan_comments", "plan_add_comment", "plan_change_comment", "plan_watch", "plan_inbox", "plan_inbox_read", "plan_files", "plan_decisions", "plan_add_decision",
  "plan_change_decision", "plan_risks", "plan_add_risk", "plan_change_risk", "plan_roadmap", "plan_add_roadmap_entry", "plan_change_roadmap_entry", "plan_delete_roadmap_entry",
  "plan_reports", "plan_report"];
const META = { "io.modelcontextprotocol/protocolVersion": V, "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };

describe("McpTest", () => {
  const d = demoServer();
  const { as, call } = d;
  const tok: Record<string, string> = {};
  let n = 0;

  /** One POST to /ext/mcp: [status, body]. */
  async function post(token: string | null, body: Json, headers: Record<string, string> = {}): Promise<[number, Json]> {
    const r = await http(d.port, "POST", "/ext/mcp", {
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    });
    return [r.status, r.raw.length ? r.body : null];
  }
  /** A 2026-07-28 request with the headers the spec asks for; `headers` overrides them. */
  function rpc(who: string, method: string, params: Json = {}, headers: Record<string, string> = {}) {
    return post(tok[who]!, { jsonrpc: "2.0", id: ++n, method, params: { ...params, _meta: META } },
      { "MCP-Protocol-Version": V, "Mcp-Method": method, ...(method === "tools/call" ? { "Mcp-Name": params.name } : {}), ...headers });
  }
  /** A tool's structured result, failing on a protocol error. */
  async function tool(who: string, name: string, args: Json = {}): Promise<Json> {
    const [code, r] = await rpc(who, "tools/call", { name, arguments: args });
    expect([code, r.error]).toEqual([200, undefined]);
    expect(r.result.content[0].text).toBe(JSON.stringify(r.result.structuredContent));
    return { ...r.result.structuredContent, isError: r.result.isError };
  }

  inOrder({
    async test_1_off_until_access_tokens_are_on() {
      expect((await post("rct_" + "a".repeat(32), {}))[0]).toBe(404);
      await as(ADA, "PATCH", "/api/modules/tokens", { on: true });
      for (const who of [ADA, PAT, MO]) tok[who] = (await as(who, "POST", "/api/tokens", { name: "AI", expires: null })).token;
      const r = await http(d.port, "POST", "/ext/mcp", { body: "{}", headers: { "Content-Type": "application/json" } });
      expect([r.status, r.headers.get("www-authenticate")]).toEqual([401, 'Bearer realm="Relyk Chains"']);
      const g = await http(d.port, "GET", "/ext/mcp", { headers: { Authorization: `Bearer ${tok[MO]}` } });
      expect([g.status, g.headers.get("allow")]).toEqual([405, "POST"]);
    },

    async test_2_discover_and_list() {
      const [code, r] = await rpc(MO, "server/discover");
      expect(code).toBe(200);
      expect(r.result).toMatchObject({ resultType: "complete", supportedVersions: [V, "2025-11-25", "2025-06-18", "2025-03-26"], capabilities: { tools: {} },
        ttlMs: expect.any(Number), cacheScope: "public", _meta: { "io.modelcontextprotocol/serverInfo": { name: "relyk-chains" } } });
      const [, l] = await rpc(MO, "tools/list");
      expect([l.result.resultType, l.result.cacheScope, l.result.ttlMs > 0]).toEqual(["complete", "private", true]);
      expect(l.result.tools.map((t: Json) => t.name)).toEqual(["whoami", "calendar_list_time_off", "calendar_whos_out", "calendar_add_time_off", "calendar_change_time_off", "calendar_delete_time_off",
        ...MEMBER_CALENDAR, ...PLAN_TOOLS, ...MEMBER_TEAM]);
      const hint = (name: string) => l.result.tools.find((t: Json) => t.name === name).annotations;
      expect([hint("calendar_list_time_off").readOnlyHint, hint("calendar_add_time_off").readOnlyHint, hint("calendar_delete_time_off").destructiveHint]).toEqual([true, false, true]);
    },

    async test_3_the_spec_s_errors() {
      const req = (method: string, params: Json = {}) => ({ jsonrpc: "2.0", id: 7, method, params: { ...params, _meta: META } });
      const err = async (p: Promise<[number, Json]>) => { const [c, r] = await p; return [c, r.error.code]; };
      expect(await err(post(tok[MO]!, req("tools/list"), { "Mcp-Method": "tools/list" }))).toEqual([400, -32020]);
      expect(await err(post(tok[MO]!, req("tools/list"), { "MCP-Protocol-Version": V, "Mcp-Method": "tools/call" }))).toEqual([400, -32020]);
      expect(await err(post(tok[MO]!, req("tools/call", { name: "whoami" }), { "MCP-Protocol-Version": V, "Mcp-Method": "tools/call", "Mcp-Name": "other" }))).toEqual([400, -32020]);
      expect(await err(post(tok[MO]!, req("tools/list"), { "MCP-Protocol-Version": "2025-06-18", "Mcp-Method": "tools/list" }))).toEqual([400, -32020]);
      const [c, r] = await post(tok[MO]!, { jsonrpc: "2.0", id: 8, method: "tools/list", params: { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": "2099-01-01" } } },
        { "MCP-Protocol-Version": "2099-01-01", "Mcp-Method": "tools/list" });
      expect([c, r.error.code, r.error.data]).toEqual([400, -32022, { supported: [V, "2025-11-25", "2025-06-18", "2025-03-26"], requested: "2099-01-01" }]);
      const noCaps = { "io.modelcontextprotocol/protocolVersion": V };
      expect(await err(post(tok[MO]!, { jsonrpc: "2.0", id: 9, method: "tools/list", params: { _meta: noCaps } }, { "MCP-Protocol-Version": V, "Mcp-Method": "tools/list" }))).toEqual([400, -32602]);
      expect(await err(rpc(MO, "prompts/list"))).toEqual([404, -32601]);
      expect(await err(post(tok[MO]!, "{nope", { "MCP-Protocol-Version": V }))).toEqual([400, -32700]);
      expect(await err(post(tok[MO]!, "[1]", { "MCP-Protocol-Version": V }))).toEqual([400, -32600]);
      expect(await post(tok[MO]!, { jsonrpc: "2.0", method: "notifications/whatever" })).toEqual([202, null]);
      // A tool name sent base64-encoded in Mcp-Name matches; an unknown tool is a protocol error.
      const b64 = `=?base64?${Buffer.from("whoami").toString("base64")}?=`;
      expect((await rpc(MO, "tools/call", { name: "whoami", arguments: {} }, { "Mcp-Name": b64 }))[1].result.isError).toBe(false);
      expect(await err(rpc(MO, "tools/call", { name: "plan_nope", arguments: {} }))).toEqual([200, -32602]);
      // Arguments that don't fit come back as a tool error the model can act on.
      expect(await tool(MO, "calendar_list_time_off", { from: "soon", to: "2030-01-01" })).toEqual({ summary: "from must be the first day, YYYY-MM-DD", isError: true });
      expect((await tool(MO, "calendar_list_time_off", { from: "2030-01-01" })).summary).toBe("to is required");
    },

    async test_4_whoami() {
      const w = await tool(MO, "whoami");
      expect(w).toMatchObject({ isError: false, person: { name: "Mo Member", login: MO, role: "member" }, token: "AI", today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), modules: expect.arrayContaining(["calendar"]) });
      expect(w.summary).toMatch(/^This token acts as person \d+, a member on team \d+\. Today is \d{4}-\d{2}-\d{2} /);
    },

    async test_5_time_off_as_the_page_does_it() {
      const id: Record<string, number> = {};
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      const seq = (await as(ADA, "GET", "/api/team/changes")).seq;
      const add = await tool(MO, "calendar_add_time_off", { start: "2030-12-23", end: "2030-12-24", note: "Trip" });
      expect([add.isError, add.summary]).toEqual([false, `Added time off ${add.entry.id} for person ${id[MO]}, 2030-12-23 to 2030-12-24: 2 PTO days.`]);
      // Moved through the token: the team's live updates and History see it, named with the token.
      const moved = await tool(MO, "calendar_change_time_off", { id: add.entry.id, start: "2030-12-30", end: "2030-12-31", rev: add.entry.rev });
      expect([moved.isError, moved.entry.start, moved.entry.end, moved.entry.rev]).toEqual([false, "2030-12-30", "2030-12-31", 2]);
      expect((await as(MO, "GET", `/api/team/changes?since=${seq}`)).changes.map((c: Json) => c.kind)).toEqual(["ooo", "ooo"]);
      expect((await as(ADA, "GET", "/api/team/history?limit=1"))[0].by).toBe('Mo Member (via token "AI")');
      // Someone changed it since: the current entry comes back.
      const stale = await tool(MO, "calendar_change_time_off", { id: add.entry.id, note: "Late", rev: 1 });
      expect([stale.isError, stale.current.rev, stale.summary.startsWith("Someone changed this entry")]).toEqual([true, 2, true]);
      // The page's own rules and words: overlaps, whose time off, half days, the Holiday bank.
      expect(await tool(MO, "calendar_add_time_off", { start: "2030-12-31", end: "2031-01-02" })).toMatchObject({ isError: true, summary: "That overlaps OOO already marked from 2030-12-30 to 2030-12-31" });
      expect(await tool(MO, "calendar_add_time_off", { person_id: id[SAM], start: "2031-03-03", end: "2031-03-03" })).toMatchObject({ isError: true, summary: "Only an admin, the team's PM or the person themselves can change their OOO" });
      expect(await tool(MO, "calendar_add_time_off", { start: "2031-03-03", end: "2031-03-03", half: "am" })).toMatchObject({ isError: true, summary: "Half-day PTO is turned off on this server. Book whole days, or ask an admin to allow half days." });
      const bank = await tool(MO, "calendar_add_time_off", { start: "2031-02-03", end: "2031-03-14", type: "holiday" });
      expect([bank.isError, bank.summary]).toEqual([true, expect.stringContaining("Holiday")]);
      // A PM books for their team; part-day OOO takes times on each working day.
      const sam = await tool(PAT, "calendar_add_time_off", { person_id: id[SAM], start: "2031-03-03", end: "2031-03-04", type: "ooo", from: "13:00", to: "15:00", note: "Dentist" });
      expect([sam.isError, sam.summary]).toEqual([false, `Added time off ${sam.entry.id} for person ${id[SAM]}, 2031-03-03 to 2031-03-04: 4 h of OOO.`]);
      const out = await tool(PAT, "calendar_whos_out", { from: "2030-12-01", to: "2031-03-31" });
      expect(out.people.map((p: Json) => [p.person, p.uses])).toEqual(expect.arrayContaining([["Mo Member", "2 PTO days"], ["Sam Member", "4 h of OOO"]]));
      const list = await tool(MO, "calendar_list_time_off", { from: "2030-12-01", to: "2031-03-31", person_id: id[MO] });
      expect(list.entries.map((e: Json) => [e.id, e.person, e.note, e.start])).toEqual([[add.entry.id, "Mo Member", "Trip", "2030-12-30"]]);
      expect(await tool(MO, "calendar_delete_time_off", { id: sam.entry.id })).toMatchObject({ isError: true, summary: "Only an admin, the team's PM or the person themselves can change their OOO" });
      expect(await tool(MO, "calendar_delete_time_off", { id: add.entry.id, rev: 2 })).toMatchObject({ isError: false, summary: `Deleted time off ${add.entry.id}.` });
    },

    async test_6_no_calendar_tools_while_the_calendar_is_off() {
      await as(ADA, "PATCH", "/api/modules/calendar", { on: false });
      try {
        // Objectives build on the Calendar, so they go with it.
        expect((await rpc(MO, "tools/list"))[1].result.tools.map((t: Json) => t.name)).toEqual(["whoami", ...PLAN_TOOLS, ...MEMBER_TEAM.filter(n => !["team_objectives", "team_confidence_vote"].includes(n))]);
        expect((await rpc(MO, "tools/call", { name: "calendar_whos_out", arguments: { from: "2030-01-01", to: "2030-01-02" } }))[1].error.code).toBe(-32602);
      } finally {
        await as(ADA, "PATCH", "/api/modules/calendar", { on: true });
      }
    },

    async test_7_older_apps_with_the_2025_handshake() {
      const old = (body: Json, h: Record<string, string> = {}) => post(tok[MO]!, { jsonrpc: "2.0", ...body }, h);
      const [, init] = await old({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "old", version: "1" } } });
      expect(init.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "relyk-chains" } });
      expect((await old({ id: 1, method: "initialize", params: { protocolVersion: "2024-01-01", capabilities: {} } }))[1].result.protocolVersion).toBe("2025-11-25");
      expect(await old({ method: "notifications/initialized" }, { "MCP-Protocol-Version": "2025-06-18" })).toEqual([202, null]);
      const [, l] = await old({ id: 2, method: "tools/list" }, { "MCP-Protocol-Version": "2025-06-18" });
      expect([l.result.resultType, l.result.tools.length]).toEqual([undefined, 6 + MEMBER_CALENDAR.length + PLAN_TOOLS.length + MEMBER_TEAM.length]);
      const [, w] = await old({ id: 3, method: "tools/call", params: { name: "whoami", arguments: {} } });
      expect([w.result.isError, w.result.structuredContent.person.login]).toEqual([false, MO]);
      expect((await old({ id: 4, method: "ping" }))[1].result).toEqual({});
    },

    async test_8_a_member_s_tools_reach_only_what_they_may() {
      // Mo's token can't see another team's calendar, in the API's own words; an admin's can.
      const r = await tool(MO, "calendar_list_time_off", { from: "2030-01-01", to: "2030-01-31", team_id: 999 });
      expect(r).toMatchObject({ isError: true, summary: "You can only see your own team's calendar" });
      const team = (await call(ADA, "POST", "/api/teams", { name: "Elsewhere" }))[1].id;
      expect(await tool(ADA, "calendar_list_time_off", { from: "2030-01-01", to: "2030-01-31", team_id: team })).toMatchObject({ isError: false, team_id: team, entries: [] });
    },
  }, test);
});
