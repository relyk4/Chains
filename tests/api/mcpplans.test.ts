// McpPlansTest: the AI tools that read plans (#718) at /ext/mcp: they answer with what the page works out for the
// sample plan (its own model run here for the comparison), keep plans someone can't open unlisted, unfound and
// unreadable (#375), come in pages, and are all read-only.
import { describe, expect, test } from "bun:test";
import { appSample } from "../../web/src/model/appSample";
import { planCalc } from "../../web/src/model/compute";
import { norm } from "../../web/src/model/core";
import { queryKeep } from "../../web/src/model/query";
import { planSummary } from "../../web/src/model/summary";
import { ADA, demoServer, http, inOrder, MO, PAT, SAM, today, type Json } from "./helpers";

describe("McpPlansTest", () => {
  const d = demoServer();
  const { as } = d;
  const tok: Record<string, string> = {};
  // The sample, as of today, so the server and this test work out the same flags.
  const sample = appSample(), data = { ...sample, cal: { ...sample.cal, asof: today() } }; sample.items.find((i: Json) => i.type === "ext")!.rel = sample.releases[0]!.id;
  const S = norm(structuredClone(data))!, C = planCalc(S);
  let q1 = "", other = "";

  /** A tool's answer (a 2025-11-25 client, the simplest): its structured content, with isError. */
  async function tool(who: string, name: string, args: Json = {}): Promise<Json> {
    const r = await http(d.port, "POST", "/ext/mcp", {
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25", Authorization: `Bearer ${tok[who]}` },
    });
    expect([r.status, r.body.error]).toEqual([200, undefined]);
    return { ...r.body.result.structuredContent, isError: r.body.result.isError };
  }

  inOrder({
    async test_1_plan_tools_are_listed_and_read_only() {
      await as(ADA, "PATCH", "/api/modules/tokens", { on: true });
      for (const who of [PAT, MO, SAM]) tok[who] = (await as(who, "POST", "/api/tokens", { name: "AI", expires: null })).token;
      q1 = (await as(PAT, "POST", "/api/plans", { name: "Q1 plan", data })).id;
      other = (await as(PAT, "POST", "/api/plans", { name: "Private plan", data })).id;
      await as(PAT, "PUT", `/api/plans/${other}/access`, { restricted: true, grants: [] });
      const r = await http(d.port, "POST", "/ext/mcp", { body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25", Authorization: `Bearer ${tok[SAM]}` } });
      const read = ["plan_list", "plan_search", "plan_history", "plan_versions", "plan_portfolio", "plan_outline", "plan_item", "plan_find", "plan_problems",
        "plan_critical_path", "plan_releases", "plan_progress"];
      const plans = r.body.result.tools.filter((t: Json) => read.includes(t.name));
      expect(plans.map((t: Json) => t.name)).toEqual(read);
      expect(plans.every((t: Json) => t.annotations.readOnlyHint === true && t.annotations.destructiveHint === undefined)).toBe(true);
    },

    async test_2_a_plan_you_cannot_open_stays_out_of_sight() {
      expect((await tool(PAT, "plan_list")).plans.map((p: Json) => p.name)).toEqual(["Private plan", "Q1 plan"]);
      const sam = await tool(SAM, "plan_list");
      expect([sam.summary, sam.plans.map((p: Json) => [p.id, p.name, p.updated_by, p.access])]).toEqual(["1 plan you can open.", [[q1, "Q1 plan", "Pat Manager", "manage"]]]);
      for (const plan of ["Private plan", "private", other]) expect((await tool(SAM, "plan_outline", { plan })).isError).toBe(true);
      expect((await tool(SAM, "plan_search", { query: "plan:private" })).items_total).toBe(0);
      expect((await tool(SAM, "plan_portfolio")).plans.map((p: Json) => p.name)).toEqual(["Q1 plan"]);
      // Named the way a person would: the name, any case, or a part of it when only one plan has it.
      expect((await tool(SAM, "plan_progress", { plan: "q1" })).plan.id).toBe(q1);
      expect((await tool(PAT, "plan_progress", { plan: "plan" })).summary).toBe("2 plans you can open match that name; name one by its id.");
    },

    async test_3_the_outline_comes_in_pages() {
      const first = await tool(SAM, "plan_outline", { plan: q1, limit: 10 });
      expect([first.items.length, first.next_offset, first.steps]).toEqual([10, 10, C.N]);
      let all = first.items, at = first.next_offset;
      while (at !== undefined) { const p = await tool(SAM, "plan_outline", { plan: q1, offset: at, limit: 10 }); all = [...all, ...p.items]; at = p.next_offset }
      expect(all.length).toBe(S.items.length);
      expect(new Set(all.map((i: Json) => i.id)).size).toBe(S.items.length);
      const t = all.find((i: Json) => i.no === "2.1.2"), it = C.map[t.id]!;
      expect(t).toMatchObject({ type: "Task", name: it.name, owner: it.owner, step: C.step[it.id] });
      expect(all.some((i: Json) => "data" in i || "deps" in i || "collapsed" in i)).toBe(false);
      const under = await tool(SAM, "plan_outline", { plan: q1, under: "2.1" });
      expect([under.items[0].no, under.items.slice(1).map((i: Json) => i.id).sort()]).toEqual(["2.1", (C.kids[it.parent!] ?? []).map(k => k.id).sort()]);
    },

    async test_4_what_the_page_works_out() {
      const sum = planSummary(C);
      const progress = await tool(SAM, "plan_progress", { plan: q1 });
      expect([progress.tasks_done, progress.tasks, progress.pct]).toEqual([sum.nd, sum.n, sum.pct]);
      const problems = await tool(SAM, "plan_problems", { plan: q1 });
      expect(problems.problems.map((p: Json) => p.problem)).toEqual(sum.probs.filter(p => p[6]).map(p => `${p[2]} ${p[4]}`));
      const blocked = problems.problems[0].items.filter((i: Json) => i.status === "Blocked").map((i: Json) => i.id);
      expect(blocked.sort()).toEqual(C.order.filter(t => t.status === "blocked").map(t => t.id).sort());
      const path = await tool(SAM, "plan_critical_path", { plan: q1 });
      expect(path.path.map((i: Json) => i.id)).toEqual([...C.crit].reverse());
      const rel = await tool(SAM, "plan_releases", { plan: q1 });
      expect(rel.releases.map((r: Json) => [r.name, r.tasks_done, r.lands_in_step || 0])).toEqual(C.rel.map(x => [x.r.name, `${x.done} of ${x.ts.length}`, x.land]));
    },

    async test_5_one_item_in_full_and_finding_items() {
      // Behind a blocked link: held up, not Blocked itself (#816).
      const it = C.order.find(t => t.status === "todo" && C.links(t).some(l => l.st === "blocked"))!;
      const r = await tool(SAM, "plan_item", { plan: "Q1 plan", item: C.lbl[it.id] });
      expect(r.item).toMatchObject({ id: it.id, no: C.lbl[it.id], status: "To do, waiting on a link", held_up: true, waits_on: C.links(it).map(l => expect.objectContaining({ no: C.lbl[l.id], type: l.type })) });
      expect(r.item.why.some((w: string) => w.startsWith("Blocked link"))).toBe(true);
      expect((await tool(SAM, "plan_item", { plan: q1, item: it.id })).item.no).toBe(C.lbl[it.id]);
      expect((await tool(SAM, "plan_item", { plan: q1, item: "9.9.9" })).isError).toBe(true);
      // An external's own release (#565): it has none through a feature.
      const x = C.exts.find(x => x.rel)!, name = S.releases.find(r => r.id === x.rel)!.name;
      expect((await tool(SAM, "plan_item", { plan: q1, item: x.id })).item.release).toBe(name);
      const q = "owner:lee NOT status:done", keep = queryKeep(S, C, q)!;
      const f = await tool(SAM, "plan_find", { plan: q1, query: q });
      expect(f.items.map((i: Json) => i.id).sort()).toEqual(S.items.filter(keep).map(i => i.id).sort());
      expect(await tool(SAM, "plan_find", { plan: q1, query: "due<soon" })).toMatchObject({ isError: true, summary: expect.stringContaining("Not understood") });
    },

    async test_6_history_versions_and_an_old_version() {
      const t = C.order[0]!;
      await as(PAT, "POST", `/api/plans/${q1}/edits`, { note: "Renamed", edits: [{ op: "set", id: t.id, set: { name: "Renamed by Pat" } }] });
      const h = await tool(SAM, "plan_history", { plan: q1, since: today(), by: "pat" });
      expect(h.changes).toEqual([expect.objectContaining({ by: "Pat Manager", no: C.lbl[t.id], item: "Renamed by Pat", field: "Name", old: t.name, new: "Renamed by Pat" })]);
      expect((await tool(SAM, "plan_history", { plan: q1, item: C.lbl[t.id] })).changes.length).toBeGreaterThan(0);
      const v = await tool(SAM, "plan_versions", { plan: q1 });
      expect(v.versions[0]).toMatchObject({ by: "Pat Manager", note: "Renamed" });
      const old = v.versions[v.versions.length - 1].id;
      const then = await tool(SAM, "plan_outline", { plan: q1, version: old, limit: 200 });
      expect([then.plan.version, then.items.find((i: Json) => i.id === t.id).name]).toEqual([old, t.name]);
    },
  }, test);
});
