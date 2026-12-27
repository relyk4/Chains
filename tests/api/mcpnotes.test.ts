// McpNotesTest: the AI tools for what hangs off a plan (#723) at /ext/mcp: comments, watching and the inbox, the
// Decision log, Risks & issues, the High-level roadmap, status reports and files. Each follows plan access and its
// module; a comment or report written through a token shows the token's name (#708).
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, http, inOrder, MO, PAT, plan, SAM, type Json } from "./helpers";

describe("McpNotesTest", () => {
  const d = demoServer();
  const { as } = d;
  const tok: Record<string, string> = {};
  let pid = "";

  async function rpc(who: string, method: string, params: Json = {}): Promise<Json> {
    const r = await http(d.port, "POST", "/ext/mcp", {
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25", Authorization: `Bearer ${tok[who]}` },
    });
    expect(r.status).toBe(200);
    return r.body;
  }
  const names = async (who: string) => ((await rpc(who, "tools/list")).result.tools as Json[]).map(t => t.name as string);
  const tool = async (who: string, name: string, args: Json = {}) => {
    const r = await rpc(who, "tools/call", { name, arguments: args });
    expect(r.error).toBeUndefined();
    return { ...r.result.structuredContent, isError: r.result.isError };
  };
  const data = async () => (await as(PAT, "GET", `/api/plans/${pid}`)).data;

  inOrder({
    async test_1_comments_under_the_token_s_name() {
      await as(ADA, "PATCH", "/api/modules/tokens", { on: true });
      for (const who of [ADA, PAT, MO, SAM]) tok[who] = (await as(who, "POST", "/api/tokens", { name: "AI", expires: null })).token;
      pid = (await as(PAT, "POST", "/api/plans", { name: "Q1", data: plan() })).id;
      const c = await tool(MO, "plan_add_comment", { plan: "Q1", item: "t1", body: "Blocked on schema access" });
      expect([c.isError, c.comment.by]).toEqual([false, 'Mo Member (via token "AI")']);
      expect((await tool(SAM, "plan_comments", { plan: "Q1" })).items).toEqual([{ no: "1.1.1", name: "Task", comments: 1 }]);
      expect((await tool(MO, "plan_change_comment", { plan: "Q1", item: "t1", comment: "schema", body: "Waiting on schema access" })).summary).toBe("Comment changed.");
      expect((await tool(SAM, "plan_change_comment", { plan: "Q1", item: "t1", comment: "schema", body: "x" })).isError).toBe(true);
      expect((await tool(SAM, "plan_comments", { plan: "Q1", item: "1.1.1" })).comments.map((x: Json) => x.body)).toEqual(["Waiting on schema access"]);
    },

    async test_2_watching_and_the_inbox() {
      expect((await tool(SAM, "plan_watch", { plan: "Q1", on: true })).plan).toBe(true);
      await tool(MO, "plan_add_comment", { plan: "Q1", item: "t1", body: "@Sam Member can you look?" });
      const inbox = await tool(SAM, "plan_inbox", { unread: true });
      expect(inbox.unread).toBeGreaterThan(0);
      expect(inbox.entries.some((e: Json) => e.kind === "mention" && e.plan === "Q1")).toBe(true);
      expect((await tool(SAM, "plan_inbox_read", { all: true })).summary).toBe("0 unread entries left.");
      expect((await tool(SAM, "plan_watch", { plan: "Q1" })).plan).toBe(true);
    },

    async test_3_decisions_and_risks_through_edits() {
      const dec = await tool(PAT, "plan_add_decision", { plan: "Q1", title: "Drop the legacy importer", status: "decided", why: "Unmaintained", items: "1.1.1" });
      expect(dec.isError).toBe(false);
      expect((await data()).decisions).toEqual([expect.objectContaining({ title: "Drop the legacy importer", status: "decided", items: ["t1"] })]);
      // One replaced by another (#827).
      await tool(PAT, "plan_add_decision", { plan: "Q1", title: "Rewrite it", status: "decided" });
      expect((await tool(PAT, "plan_change_decision", { plan: "Q1", decision_ref: "legacy", replaced_by: "Rewrite" })).isError).toBe(false);
      const [old, by] = (await tool(SAM, "plan_decisions", { plan: "Q1" })).decisions;
      expect([old.status, old.replaced_by]).toEqual(["superseded", by.id]);
      // An empty name matches no decision: it clears what replaced one, and adding with it names none.
      expect((await tool(PAT, "plan_change_decision", { plan: "Q1", decision_ref: "legacy", replaced_by: "" })).isError).toBe(false);
      expect((await data()).decisions[0]).not.toHaveProperty("supersededBy");
      const pid2 = (await as(PAT, "POST", "/api/plans", { name: "Solo log", data: plan() })).id;
      await tool(PAT, "plan_add_decision", { plan: "Solo log", title: "First" });
      await tool(PAT, "plan_add_decision", { plan: "Solo log", title: "Second", replaced_by: "" });
      expect((await as(PAT, "GET", `/api/plans/${pid2}`)).data.decisions.map((d: Json) => [d.title, d.status, d.supersededBy])).toEqual([["First", "proposed", undefined], ["Second", "proposed", undefined]]);
      expect((await tool(PAT, "plan_change_decision", { plan: "Q1", decision_ref: "Rewrite it", archived: true })).isError).toBe(false);
      expect((await tool(PAT, "plan_change_decision", { plan: "Q1", decision_ref: "legacy", archived: true })).isError).toBe(false);
      expect((await tool(SAM, "plan_decisions", { plan: "Q1" })).decisions).toEqual([]);
      expect((await tool(SAM, "plan_decisions", { plan: "Q1", archived: true })).decisions.map((x: Json) => x.title)).toEqual(["Drop the legacy importer", "Rewrite it"]);
      await tool(PAT, "plan_add_risk", { plan: "Q1", type: "risk", title: "Vendor slips", impact: "high", likelihood: "medium", items: "t1" });
      const ch = await tool(PAT, "plan_change_risk", { plan: "Q1", entry: "vendor", owner: "Mo", due: "2031-01-01", status: "closed" });
      expect(ch.isError).toBe(false);
      expect((await tool(SAM, "plan_risks", { plan: "Q1" })).entries).toEqual([expect.objectContaining({ title: "Vendor slips", owner: "Mo", status: "closed", items: ["1.1.1 Task"] })]);
      // A view-only person is refused by the plan, as in the page.
      await as(PAT, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [{ person: (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === SAM).id, level: "view" }] });
      expect((await tool(SAM, "plan_add_risk", { plan: pid, type: "issue", title: "x" })).summary).toBe("You can only view this plan; ask one of its managers for edit access");
      await as(PAT, "PUT", `/api/plans/${pid}/access`, { restricted: false });
      // Off: no tools.
      await as(ADA, "PATCH", "/api/modules/decisions", { on: false });
      expect((await names(SAM)).filter(n => n.includes("decision"))).toEqual([]);
      await as(ADA, "PATCH", "/api/modules/decisions", { on: true });
    },

    async test_4_the_roadmap() {
      const a = await tool(PAT, "plan_add_roadmap_entry", { plan: "Q1", lane: "Delivery", kind: "bar", label: "Build", start: "2031-01-05", end: "2031-02-20", links: "f1" });
      expect(a.isError).toBe(false);
      const r = (await data()).roadmap;
      expect([r.lanes.map((l: Json) => l.name), r.entries.map((e: Json) => [e.label, e.kind, e.start, e.end, e.links])]).toEqual([["Delivery"], [["Build", "bar", "2031-01-05", "2031-02-20", ["f1"]]]]);
      expect((await tool(PAT, "plan_change_roadmap_entry", { plan: "Q1", entry: "build", end: "2031-03-01", rag: "amber" })).isError).toBe(false);
      const read = await tool(SAM, "plan_roadmap", { plan: "Q1" });
      expect(read.lanes).toEqual([expect.objectContaining({ name: "Delivery", entries: [expect.objectContaining({ label: "Build", end: "2031-03-01", rag: "amber", follows: ["1.1 Feature"] })] })]);
      expect((await tool(PAT, "plan_add_roadmap_entry", { plan: "Q1", kind: "bar", label: "Bad", start: "soon" })).summary).toContain("start");
      expect((await tool(PAT, "plan_delete_roadmap_entry", { plan: "Q1", entry: "Build" })).isError).toBe(false);
      expect((await data()).roadmap.entries).toEqual([]);
    },

    async test_5_status_reports_as_the_page_builds_them() {
      await as(PAT, "POST", `/api/plans/${pid}/edits`, { edits: [{ op: "set", id: "t1", set: { status: "done" } }] });
      const m = await tool(PAT, "plan_make_report", { plan: "Q1", summary: "Task done; legacy importer dropped." });
      expect([m.isError, m.progress.done, m.progress.tasks]).toEqual([false, 1, 1]);
      const list = await tool(SAM, "plan_reports", { plan: "Q1" });
      expect(list.reports[0]).toMatchObject({ by: 'Pat Manager (via token "AI")' });
      const r = await tool(SAM, "plan_report", { plan: "Q1" });
      expect([r.summary, r.report.finished.map((x: Json) => x.name)]).toEqual(["Task done; legacy importer dropped.", ["Task"]]);
      expect((await tool(PAT, "plan_archive_report", { plan: "Q1", report: m.id })).summary).toBe("Report archived.");
      expect((await tool(PAT, "plan_delete_report", { plan: "Q1", report: m.id })).summary).toBe("Report deleted.");
      // Members don't change reports while the Status report is view-only for them (its default).
      expect((await names(MO)).filter(n => n.includes("report"))).toEqual(["plan_reports", "plan_report"]);
    },

    async test_6_files_are_listed_only() {
      await as(PAT, "POST", `/api/plans/${pid}/items/t1/files`, { name: "spec.txt", data: Buffer.from("hello").toString("base64") });
      const f = await tool(SAM, "plan_files", { plan: "Q1" });
      expect(f.files).toEqual([expect.objectContaining({ name: "spec.txt", size: 5, item: "1.1.1 Task" })]);
      expect((await tool(SAM, "plan_files", { plan: "Q1", item: "t1" })).files.length).toBe(1);
    },
  }, test);
});
