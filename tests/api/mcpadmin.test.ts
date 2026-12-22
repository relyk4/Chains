// McpAdminTest: the people, team and administration tools (#721) at /ext/mcp. A member's token is offered none of a
// PM's or an admin's tools; a PM reaches only their own team; deleting a team, changing a role and turning a module off
// are destructive; every change is in the audit log and History under the person with the token named (#708).
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, http, inOrder, MO, PAT, SAM, type Json } from "./helpers";

describe("McpAdminTest", () => {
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
  const tools = async (who: string) => ((await rpc(who, "tools/list")).result.tools as Json[]);
  const tool = async (who: string, name: string, args: Json = {}) => {
    const r = await rpc(who, "tools/call", { name, arguments: args });
    expect(r.error).toBeUndefined();
    return { ...r.result.structuredContent, isError: r.result.isError };
  };

  inOrder({
    async test_1_offered_by_role_and_marked() {
      await as(ADA, "PATCH", "/api/modules/tokens", { on: true });
      for (const who of [ADA, PAT, MO]) tok[who] = (await as(who, "POST", "/api/tokens", { name: "AI", expires: null })).token;
      const mine = ["team_people", "team_change_person", "team_set_role", "team_add_person", "team_list", "team_add", "team_rename", "team_delete", "team_settings", "team_change_settings",
        "team_history", "admin_modules", "admin_turn_on_module", "admin_turn_off_module", "admin_module_settings", "admin_audit", "admin_integrations"];
      const names = async (who: string) => (await tools(who)).map(t => t.name).filter(n => mine.includes(n));
      expect(await names(MO)).toEqual(["team_people", "team_list", "team_settings", "admin_modules"]);
      expect(await names(PAT)).toEqual(["team_people", "team_change_person", "team_set_role", "team_list", "team_rename", "team_settings", "team_history", "admin_modules"]);
      const all = await tools(ADA), destructive = all.filter(t => mine.includes(t.name) && t.annotations.destructiveHint).map(t => t.name);
      expect(destructive).toEqual(["team_set_role", "team_delete", "admin_turn_off_module"]);
      // Adding someone is for servers with built-in sign-in only, the tracker tools for servers with --integrations.
      expect(all.filter(t => ["team_add_person", "admin_integrations", "plan_sync", "plan_push", "calendar_tracker_sprints"].includes(t.name))).toEqual([]);
    },

    async test_2_people_and_a_pm_s_own_team() {
      const ppl = await tool(MO, "team_people", { query: "sam" });
      expect(ppl.people.map((p: Json) => [p.login, p.name, p.team, p.role])).toEqual([[SAM, "Sam Member", "Data platform", "member"]]);
      const t = await tool(PAT, "team_change_person", { person: "Sam Member", capacity_pct: 80 });
      expect([t.isError, t.person.capacity_pct]).toEqual([false, 80]);
      // Beyond a PM's role: the page's refusal.
      expect(await tool(PAT, "team_set_role", { person: "Sam Member", role: "admin" })).toMatchObject({ isError: true, summary: expect.stringContaining("admin") });
      const role = await tool(ADA, "team_set_role", { person: "mo@demo.example", role: "pm" });
      expect([role.summary, role.person.role]).toEqual(["They are now a PM.", "pm"]);
      await tool(ADA, "team_set_role", { person: "mo@demo.example", role: "member" });
      expect((await tool(PAT, "team_people", { query: "zzz" })).people).toEqual([]);
    },

    async test_3_teams_settings_and_history() {
      expect((await tool(ADA, "team_add", { name: "Mobile" })).team.name).toBe("Mobile");
      expect((await tool(PAT, "team_rename", { team: "Mobile", name: "Apps" })).isError).toBe(true);
      expect((await tool(ADA, "team_rename", { team: "Mobile", name: "Apps" })).summary).toBe("Team renamed.");
      expect((await tool(MO, "team_list")).teams.map((t: Json) => t.name).sort()).toEqual(["Apps", "Data platform"]);
      expect((await tool(ADA, "team_delete", { team: "Apps" })).isError).toBe(false);
      expect((await tool(ADA, "team_change_settings", { inactive_days: 90 })).inactive_days).toBe(90);
      expect((await tool(MO, "team_settings")).inactive_days).toBe(90);
      const h = await tool(PAT, "team_history", { by: "via token" });
      expect(h.changes.some((c: Json) => c.by === 'Pat Manager (via token "AI")' && c.kind === "person")).toBe(true);
    },

    async test_4_modules_audit_and_integrations() {
      const m = await tool(MO, "admin_modules");
      expect(m.modules.find((x: Json) => x.id === "calendar")).toMatchObject({ on: true, access: "all", options: expect.any(Object) });
      expect((await tool(ADA, "admin_turn_off_module", { module: "Scrum poker" })).module).toMatchObject({ id: "poker", on: false });
      expect((await tool(ADA, "admin_turn_on_module", { module: "poker" })).module.on).toBe(true);
      expect((await tool(ADA, "admin_module_settings", { module: "poker", access: "pm" })).module.access).toBe("pm");
      expect((await tool(ADA, "admin_module_settings", { module: "calendar", half_day_pto: true })).module.options.find((o: Json) => o.id === "half_day_pto").on).toBe(true);
      expect((await tool(ADA, "admin_turn_off_module", { module: "Access tokens" })).summary).toBe("Access tokens can't be changed from a token; sign in to the page.");
      const a = await tool(ADA, "admin_audit", { action: "module" });
      expect(a.entries.slice(0, 2).map((e: Json) => [e.who, e.target, e.after])).toEqual([['Ada Admin (via token "AI")', "Scrum poker", "On"], ['Ada Admin (via token "AI")', "Scrum poker", "Off"]]);
      expect((await tool(ADA, "admin_audit", { action: "role" })).entries[0].who).toBe('Ada Admin (via token "AI")');
    },
  }, test);
});
