// McpTrackerTest: the tracker tools (#721) at /ext/mcp against a fake Jira: syncing a linked plan applies the pull as
// the page does and saves it under the token, sending writes what the page's Send would, and a team's sprints import
// from its board. Offered only with --integrations; no tool takes or shows a tracker token.
import { describe, expect, test } from "bun:test";
import { ADM, ARGS, Base, linkedPlan, TOKEN } from "./fakes";
import { http, inOrder, type Json } from "./helpers";

describe("McpTrackerTest", () => {
  const b = new Base({ args: [...ARGS, "--trust-user-header", "Remote-User", "--admins", "admin"], headers: { "Remote-User": "admin" } });
  let tok = "", pid = "";
  const ok = async (method: string, path: string, body?: Json): Promise<Json> => {
    const [code, j] = await b.call(method, path, body);
    expect([code < 300, j?.error]).toEqual([true, undefined]);
    return j;
  };
  const tool = async (name: string, args: Json = {}): Promise<Json> => {
    const r = await http(b.port, "POST", "/ext/mcp", {
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25", Authorization: `Bearer ${tok}` },
    });
    expect(r.body.error).toBeUndefined();
    return { ...r.body.result.structuredContent, isError: r.body.result.isError };
  };

  inOrder({
    async test_1_connected_trackers_without_their_tokens() {
      await ok("PATCH", "/api/modules/tokens", { on: true });
      tok = (await ok("POST", "/api/tokens", { name: "AI", expires: null })).token;
      await b.setupJira({ can_write: true });
      const r = await tool("admin_integrations");
      expect(r.trackers.find((t: Json) => t.kind === "jira")).toMatchObject({ enabled: true, can_write: true, has_token: true });
      expect(JSON.stringify(r)).not.toContain(TOKEN);
      expect(JSON.stringify(r)).not.toContain(ADM);
    },

    async test_2_sync_applies_the_pull_as_the_page_does() {
      pid = (await ok("POST", "/api/plans", { name: "Synced", data: linkedPlan() })).id;
      const r = await tool("plan_sync", { plan: "Synced" });
      expect([r.isError, r.issues]).toEqual([false, 5]);
      expect(r.added + r.updated).toBeGreaterThan(0);
      const p = await ok("GET", `/api/plans/${pid}`), t1 = p.data.items.find((i: Json) => i.key === "PLAT-11");
      // Jira owns the status and assignee: the pull's values are in the plan, saved under the token.
      expect([t1.status, t1.owner, p.updated_by]).toEqual(["done", "Priya Shah", 'admin (via token "AI")']);
      expect((await tool("plan_sync", { plan: pid })).summary).toBe("Already up to date with the tracker.");
    },

    async test_3_send_writes_what_the_page_would() {
      const p = await ok("GET", `/api/plans/${pid}`);
      await ok("POST", `/api/plans/${pid}/edits`, { base_rev: p.rev, edits: [{ op: "set", id: "t3", set: { due: "2027-05-05" } }] });
      b.fake.reqs.length = 0;
      const r = await tool("plan_push", { plan: pid });
      expect([r.isError, r.sent]).toEqual([false, expect.arrayContaining([expect.stringMatching(/^PLAT-13: .*due 2027-05-05/)])]);
      expect(b.fake.writes().some(w => w.path.includes("PLAT-13"))).toBe(true);
      await b.setupJira({ can_write: false });
      expect((await tool("plan_push", { plan: pid })).summary).toBe("This tracker is read only; an admin can allow writing in Settings > Integrations.");
    },

    // #667: Blocked set in a linked plan is the plan's own state. PLAT-12 is In Progress in the fake Jira.
    async test_3b_blocked_set_in_the_plan_survives_a_sync() {
      await b.setupJira({ can_write: true });
      // The fake starts each test afresh: take its values and send the plan's link again before the status changes.
      await tool("plan_sync", { plan: pid }); await tool("plan_push", { plan: pid });
      const item = async () => (await ok("GET", `/api/plans/${pid}`)).data.items.find((i: Json) => i.key === "PLAT-12");
      expect((await item()).status).toBe("doing");
      await ok("POST", `/api/plans/${pid}/edits`, { base_rev: (await ok("GET", `/api/plans/${pid}`)).rev, edits: [{ op: "set", id: "t2", set: { status: "blocked" } }] });
      // Nothing changed in Jira: the sync leaves Blocked and says why.
      const r = await tool("plan_sync", { plan: pid });
      expect([r.isError, r.summary, r.notes, (await item()).status]).toEqual([false, "Already up to date with the tracker.",
        ["Blocked was set in this plan for PLAT-12 and stays, whatever Jira says, until you change the status here or the issue is done."], "blocked"]);
      // Send writes nothing to Jira for it, and says so.
      b.fake.reqs.length = 0;
      expect((await tool("plan_push", { plan: pid })).summary).toBe("Nothing to send: the tracker already matches this plan. Blocked is not sent: it is this plan's own mark, and Jira keeps its status for PLAT-12.");
      expect(b.fake.writes()).toEqual([]);
      // Sent with another change, the answer still names it.
      await ok("POST", `/api/plans/${pid}/edits`, { base_rev: (await ok("GET", `/api/plans/${pid}`)).rev, edits: [{ op: "set", id: "t3", set: { due: "2027-06-07" } }] });
      expect((await tool("plan_push", { plan: pid })).summary).toBe("Sent 1 change. Blocked is not sent: it is this plan's own mark, and Jira keeps its status for PLAT-12.");
      // Jira moves it to In Review (still in progress): Blocked stays. Jira says Done: the plan follows.
      b.fake.issues["PLAT-12"]!.status = "In Review";
      await tool("plan_sync", { plan: pid }); expect((await item()).status).toBe("blocked");
      b.fake.issues["PLAT-12"]!.status = "Done";
      const d = await tool("plan_sync", { plan: pid });
      expect([d.notes, d.updated, (await item()).status]).toEqual([[], 1, "done"]);
      // A Blocked that Jira brought, on an issue with a description, is not an update at every sync.
      Object.assign(b.fake.issues["PLAT-12"]!, { status: "Blocked", desc: "What the page shows" });
      await tool("plan_sync", { plan: pid });
      expect([(await item()).synced, (await tool("plan_sync", { plan: pid })).summary]).toEqual([{ notes: expect.any(String), blocked: true }, "Already up to date with the tracker."]);
    },

    async test_4_a_team_s_sprints_from_its_board() {
      const team = (await ok("POST", "/api/teams", { name: "Platform" })).id;
      await b.call("PUT", "/api/integrations/jira", { boards: { [team]: "7" } });
      const me = (await ok("GET", "/api/me")).person.id;
      await ok("PATCH", `/api/people/${me}`, { team_id: team });
      const s = await tool("calendar_sync_tracker_sprints", { source: "jira" });
      expect(s.isError).toBe(false);
      expect((await ok("GET", "/api/sprints")).sprints.length).toBeGreaterThan(0);
      const st = await tool("calendar_tracker_sprints", { source: "jira" });
      expect([st.isError, st.board_id]).toEqual([false, "7"]);
    },
  }, test);
});
