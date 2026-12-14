// IntegrationsOffTest and JiraTest: the server against a fake Jira.
import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Base, linkedPlan, TOKEN } from "./fakes";
import { inOrder, type Json } from "./helpers";

const jqlOf = (path: string) => new URL(path, "http://fake").searchParams.get("jql");

describe("IntegrationsOffTest", () => {
  const b = new Base({ args: [] });

  inOrder({
    async test_flag_off_means_no_outbound_call() {
      let [code, j] = await b.call("GET", "/api/integrations");
      expect([code, j.enabled, j.items]).toEqual([200, false, []]);
      [code] = await b.call("PUT", "/api/integrations/jira", { enabled: true, base_url: b.fake.url, token: TOKEN });
      expect(code).toBe(403);
      const pid = await b.newPlan();
      for (const [method, path] of [["POST", "sync"], ["GET", "sync"], ["POST", "push"]]) {
        [code, j] = await b.call(method!, `/api/plans/${pid}/${path}`, method === "POST" ? {} : undefined);
        expect([path, code]).toEqual([path, 403]);
        expect(j.error).toContain("--integrations");
      }
      expect(b.fake.reqs).toEqual([]);
    },
  }, test);
});

describe("JiraTest", () => {
  const b = new Base();

  function checkRecords(recs: Json[]): void {
    const by: Record<string, Json> = Object.fromEntries(recs.map((r) => [r.key, r]));
    expect(Object.keys(by).sort()).toEqual(["INI-1", "PLAT-10", "PLAT-11", "PLAT-12", "PLAT-13"]);
    const r = by["PLAT-11"];
    expect([r.title, r.type, r.status_category, r.assignee, r.due, r.start, r.done, r.parent_key, r.blocks, r.labels, r.url])
      .toEqual(["Login page", "Story", "done", "Priya Shah", "2027-01-15", "2027-01-05", "2027-01-14",
        "PLAT-10", ["PLAT-12"], ["web"], b.fake.url + "/browse/PLAT-11"]);
    expect([by["PLAT-10"].release, by["PLAT-10"].parent_key, by["PLAT-12"].status_category]).toEqual(["R1", "INI-1", "doing"]);
    // The active sprint, else the last; old Data Center sends strings (#336).
    // The story points field (#538), in halves; none is null.
    expect([r.sp, by["PLAT-12"].sp]).toEqual([2.5, null]);
    expect([r.sprint, by["PLAT-12"].sprint, by["PLAT-10"].sprint]).toEqual(["Sprint 2", "Sprint 3, hardening", ""]);
  }

  inOrder({
    async test_story_points_follow_jira_only_with_a_story_points_field_set() {
      // Opt-in (#538): without the admin's field, Jira neither owns story points nor is asked for them, so typed SP stay.
      await b.setupJira({ sp_field: "" });
      try {
        const pid = await b.newPlan(linkedPlan("project = PLAT"));
        b.fake.reqs.length = 0;
        const [code, st] = await b.call("POST", `/api/plans/${pid}/sync`);
        expect([code, st.owns.includes("sp"), st.records.map((r: Json) => r.sp).filter((v: unknown) => v !== null)]).toEqual([200, false, []]);
        expect(b.fake.reqs.some((q) => q.path.includes("customfield_10016"))).toBe(false);
      } finally {
        await b.setupJira();
      }
    },

    async test_token_is_stored_but_never_echoed() {
      let j = await b.setupJira();
      expect(j.has_token).toBe(true);
      expect(j).not.toHaveProperty("token");
      for (const path of ["/api/integrations", "/api/export"]) {
        const [code, , raw] = await b.call("GET", path);
        expect(code).toBe(200);
        expect(raw).not.toContain(TOKEN);
      }
      // Saving other settings keeps the token; a blank token field doesn't wipe it.
      j = await b.setupJira({ token: "", interval: 15 });
      expect(j.has_token).toBe(true);
      expect(j.interval).toBe(15);
      // It lives in the owner-only secrets file, not in planner.db (whose copies and backups travel further).
      const con = new Database(join(b.tmp, "planner.db"));
      expect(con.query("SELECT token FROM integrations WHERE id='jira'").get()).toEqual({ token: "" });
      con.close();
      expect(JSON.parse(readFileSync(join(b.tmp, "secrets.json"), "utf-8")).tokens.jira).toBe(TOKEN);
      if (process.platform !== "win32") expect(statSync(join(b.tmp, "secrets.json")).mode & 0o777).toBe(0o600);
      // A failing call's message doesn't carry it either.
      await b.setupJira({ token: "wrong" });
      const [, r, raw] = await b.call("POST", "/api/integrations/jira/test");
      expect(r.ok).toBe(false);
      expect(r.message).toContain("401");
      expect(raw).not.toContain("wrong");
      await b.setupJira();
    },

    async test_settings_are_validated() {
      for (const bad of [{ base_url: "ftp://jira" }, { base_url: "jira.example" }, { interval: 7 },
        { deployment: "moon" }, { ca_file: "/nope/ca.pem" }, { enabled: true, base_url: "" },
        { base_url: "http://jira.example", allow_http: false },
        { token: "abc\r\nX-Evil: 1" }, { email: "pm@exa\nmple.mil" }]) {
        const [code] = await b.call("PUT", "/api/integrations/jira", bad);
        expect([bad, code]).toEqual([bad, 400]);
      }
      const [code] = await b.call("PUT", "/api/integrations/nope", {});
      expect(code).toBe(404);
    },

    async test_data_center_sends_a_bearer_token_and_ignores_an_email() {
      await b.setupJira({ email: "pm@example.mil" });
      const [code, j] = await b.call("POST", "/api/integrations/jira/test");
      expect([code, j.ok, j.message]).toEqual([200, true, "Connected as Fake Admin"]);
      expect(b.fake.reqs.at(-1)!.headers.get("authorization")).toBe("Bearer " + TOKEN);
      expect(b.fake.reqs.at(-1)!.path).toBe("/rest/api/2/myself");
      const [, list] = await b.call("GET", "/api/integrations");
      expect(list.items[0].tested.ok).toBeTruthy();
    },

    async test_moving_the_base_url_drops_the_token() {
      await b.setupJira();
      // Same host, new path: the token stays.
      const j = await b.setupJira({ token: "", base_url: b.fake.url + "/jira" });
      expect(j.has_token).toBe(true);
      // Another host (or scheme) without a new token: the stored one is gone, so it can't be sent there.
      const [code, moved] = await b.call("PUT", "/api/integrations/jira", { base_url: "https://evil.example" });
      expect([code, moved.has_token]).toEqual([200, false]);
      expect((await b.call("POST", "/api/integrations/jira/test"))[1].ok).toBe(false);
      expect(b.fake.reqs.filter((r) => r.path.includes("evil"))).toEqual([]);
      // Another host with a new token in the same request keeps that one.
      expect((await b.setupJira()).has_token).toBe(true);
    },

    async test_scope_is_held_to_the_allow_list() {
      await b.setupJira({ allow: "" });
      let pid = await b.newPlan(linkedPlan("project = PLAT AND allow = 1"));
      let [code, st] = await b.call("POST", `/api/plans/${pid}/sync`);
      expect(code).toBe(502);
      expect(st.error).toContain("No projects are allowed");
      expect(b.fake.reqs).toEqual([]);
      await b.setupJira();
      [code, st] = await b.call("POST", `/api/plans/${pid}/sync`);
      expect([code, st]).toEqual([200, st]);
      expect(jqlOf(b.fake.reqs[0]!.path)).toBe("project in (PLAT, INI) AND (project = PLAT AND allow = 1)");
      expect(st.records.map((r: Json) => r.key)).not.toContain("SECRET-1");
      // ORDER BY stays at the end; a bracket that would close the wrapper is refused before anything goes out.
      pid = await b.newPlan(linkedPlan("status = Done ORDER BY rank"));
      await b.call("POST", `/api/plans/${pid}/sync`);
      expect(jqlOf(b.fake.reqs.at(-3)!.path)).toBe("project in (PLAT, INI) AND (status = Done) ORDER BY rank");
      b.fake.reqs.length = 0;
      for (const bad of ["x) OR (project = SECRET", "summary ~ \"a) OR (b"]) {
        [code] = await b.call("POST", `/api/plans/${await b.newPlan(linkedPlan(bad))}/sync`);
        expect([bad, code]).toEqual([bad, 502]);
      }
      expect(b.fake.reqs).toEqual([]);
    },

    async test_push_only_reaches_issues_the_plans_scope_returned() {
      await b.setupJira({ can_write: true });
      const data = linkedPlan("push = 1");
      data.items.push({ id: "t9", type: "task", parent: "f1", name: "Elsewhere", key: "SECRET-1", deps: [] });
      const pid = await b.newPlan(data);
      expect((await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t1", due: "2027-01-01" }] }))[0]).toBe(409);
      await b.call("POST", `/api/plans/${pid}/sync`);
      b.fake.reqs.length = 0;
      for (const bad of [{ changes: [{ item_id: "t9", due: "2027-01-01" }] },
        { changes: [{ item_id: "t1", blocks: ["SECRET-1"] }] },
        { changes: [{ item_id: "t1", due: "2027-01-01" }, { item_id: "t9", due: "2027-01-01" }] }]) {
        const [code] = await b.call("POST", `/api/plans/${pid}/push`, bad);
        expect([bad, code]).toEqual([bad, 400]);
      }
      expect(b.fake.writes()).toEqual([]);
      // A key in the request is ignored: the plan item's own key decides where the write goes.
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t1", key: "SECRET-1", due: "2027-01-02" }] });
      expect([code, j]).toEqual([200, j]);
      expect(b.fake.writes().map((r) => r.path)).toEqual(["/rest/api/2/issue/PLAT-11"]);
      expect(b.fake.issues["SECRET-1"]).not.toHaveProperty("due");
      await b.setupJira({ can_write: false });
    },

    async test_scopes_are_capped_and_stale_cache_is_pruned() {
      await b.setupJira();
      const pid = await b.newPlan(linkedPlan("prune = 1"));
      expect((await b.call("POST", `/api/plans/${pid}/sync`))[0]).toBe(200);
      const [, p] = await b.call("GET", `/api/plans/${pid}`);
      p.data.sync.scope = "prune = 2";
      await b.call("PUT", `/api/plans/${pid}`, { data: p.data, base_rev: p.rev });
      expect((await b.call("POST", `/api/plans/${pid}/sync`))[0]).toBe(200);
      const scopes = () => {
        const con = new Database(join(b.tmp, "planner.db"));
        const out = new Set(con.query<{ scope: string }, []>("SELECT scope FROM int_pulls").all().map((r) => r.scope));
        con.close();
        return out;
      };
      let s = scopes();
      expect(s.has("prune = 2")).toBe(true);
      expect(s.has("prune = 1")).toBe(false);
      // More than 50 different scopes: the ones sorting past the 50th are never pulled.
      for (let n = 0; n < 55; n++) await b.newPlan(linkedPlan(`zz cap ${String(n).padStart(2, "0")}`));
      b.fake.reqs.length = 0;
      const [code, j] = await b.call("POST", `/api/plans/${await b.newPlan(linkedPlan("zz cap 99"))}/sync`);
      expect(code).toBe(409);
      expect(j.error).toContain("50");
      expect(b.fake.reqs).toEqual([]);
      // First come, first served: a scope sorting first but linked last doesn't push out one already followed.
      expect((await b.call("POST", `/api/plans/${await b.newPlan(linkedPlan("aaa late"))}/sync`))[0]).toBe(409);
      expect((await b.call("POST", `/api/plans/${pid}/sync`))[0]).toBe(200);
      s = scopes();
      expect(s.has("prune = 2")).toBe(true);
    },

    async test_an_empty_scope_asks_which_issues_before_the_cap() {
      await b.setupJira();
      const [code, j] = await b.call("POST", `/api/plans/${await b.newPlan(linkedPlan("   "))}/sync`);
      expect(code).toBe(400);
      expect(j.error).toContain("Enter which issues to follow");
    },

    async test_push_rechecks_the_current_allow_list() {
      await b.setupJira({ can_write: true });
      const pid = await b.newPlan(linkedPlan("project = PLAT"));
      expect((await b.call("POST", `/api/plans/${pid}/sync`))[0]).toBe(200);
      await b.setupJira({ can_write: true, allow: "INI" });
      b.fake.reqs.length = 0;
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t1", status: "done" }] });
      expect([code, j]).toEqual([400, j]);
      expect(j.error).toContain("allows now");
      expect(b.fake.writes()).toEqual([]);
      await b.setupJira({ can_write: false });
    },

    async test_pull_maps_issues_and_pages_v2() {
      await b.setupJira();
      const pid = await b.newPlan(linkedPlan("project = PLAT AND fresh = 1"));
      let [code, st] = await b.call("GET", `/api/plans/${pid}/sync`);
      expect([code, st.records, st.ts]).toEqual([200, null, null]);
      b.fake.reqs.length = 0;
      [code, st] = await b.call("POST", `/api/plans/${pid}/sync`);
      expect([code, st]).toEqual([200, st]);
      checkRecords(st.records);
      expect(b.fake.reqs.length).toBe(3); // five issues, two a page
      expect(b.fake.reqs[0]!.path).toContain("/rest/api/2/search?jql=project");
      expect(st.owns).toEqual(["name", "status", "owner", "due", "labels", "sp", "startBy", "sprint"]);
      expect(st.can_write).toBeFalsy();
      // The cached pull is what every browser reads, without another call out.
      b.fake.reqs.length = 0;
      [, st] = await b.call("GET", `/api/plans/${pid}/sync`);
      checkRecords(st.records);
      expect(b.fake.reqs).toEqual([]);
    },

    async test_pull_error_is_reported_and_keeps_the_last_good_pull() {
      await b.setupJira();
      const pid = await b.newPlan();
      expect((await b.call("POST", `/api/plans/${pid}/sync`))[0]).toBe(200);
      await b.setupJira({ token: "wrong" });
      const [code, st] = await b.call("POST", `/api/plans/${pid}/sync`);
      expect(code).toBe(502);
      expect(st.error).toContain("401");
      checkRecords(st.records);
      await b.setupJira();
    },

    async test_read_only_blocks_push() {
      await b.setupJira({ can_write: false });
      const pid = await b.newPlan();
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t1", key: "PLAT-11", due: "2027-02-01" }] });
      expect(code).toBe(403);
      expect(j.error).toContain("read only");
      expect(b.fake.writes()).toEqual([]);
      // Create needs its own switch on top of writing.
      await b.setupJira({ can_write: true, can_create: false });
      const [createCode] = await b.call("POST", `/api/plans/${pid}/push`, { create: [{ item_id: "t4" }] });
      expect(createCode).toBe(403);
      expect(b.fake.writes()).toEqual([]);
      await b.setupJira({ can_write: false });
    },

    async test_epic_start_and_due_pull_and_send_back() {
      await b.setupJira({ can_write: true });
      const pid = await b.newPlan();
      const [, st] = await b.call("POST", `/api/plans/${pid}/sync`);
      const ep = st.records.find((r: Json) => r.key === "PLAT-10");
      expect([ep.type, ep.start, ep.due]).toEqual(["Epic", "2027-01-04", "2027-02-26"]);
      const [, p] = await b.call("GET", `/api/plans/${pid}`);
      p.data.items.find((i: Json) => i.id === "f1").key = "PLAT-10";
      expect((await b.call("PUT", `/api/plans/${pid}`, { data: p.data, base_rev: p.rev }))[0]).toBe(200);
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "f1", due: "2027-03-12", start: "2027-01-11" }] });
      expect([code, j.results.map((r: Json) => [r.field, r.ok])]).toEqual([200, [["due", true], ["start", true]]]);
      expect([b.fake.issues["PLAT-10"]!.start, b.fake.issues["PLAT-10"]!.due]).toEqual(["2027-01-11", "2027-03-12"]);
      const [, log] = await b.call("GET", `/api/plans/${pid}/changes`);
      expect(log.map((c: Json) => [c.item_id, c.field, c.old, c.new])).toContainEqual(["f1", "Sent to Jira: Start", "2027-01-04", "2027-01-11"]);
      await b.setupJira({ can_write: false });
    },

    async test_write_path_pushes_and_logs_who_did_it() {
      await b.setupJira({ can_write: true, can_create: true, project: "PLAT" });
      const pid = await b.newPlan();
      await b.call("POST", `/api/plans/${pid}/sync`);
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, {
        changes: [{ item_id: "t1", key: "PLAT-11", status: "doing", assignee: "Ana", due: "2027-02-01" },
          { item_id: "t3", key: "PLAT-13", blocks: ["PLAT-12"] },
          { item_id: "t2", key: "PLAT-12", status: "blocked" },
          { item_id: "t3", key: "PLAT-13", status: "doing", status_name: "In review" }],
        create: [{ item_id: "t4" }] });
      expect([code, j]).toEqual([200, j]);
      const i = b.fake.issues;
      // Data Center assigns by user name (the fake's is the lower-cased display name).
      expect([i["PLAT-11"]!.status, i["PLAT-11"]!.assignee, i["PLAT-11"]!.due, i["PLAT-13"]!.blocks, i["PLAT-13"]!.status])
        .toEqual(["In Progress", "ana", "2027-02-01", ["PLAT-12"], "In Review"]);
      expect(j.created).toEqual([{ item_id: "t4", key: "PLAT-101", url: b.fake.url + "/browse/PLAT-101" }]);
      expect([i["PLAT-101"]!.summary, i["PLAT-101"]!.due]).toEqual(["New work", "2027-03-03"]);
      const bad = j.results.filter((r: Json) => !r.ok);
      expect(bad.map((r: Json) => [r.key, r.field])).toEqual([["PLAT-12", "status"]]);
      expect(j.sent).toBe(6);
      const [, log] = await b.call("GET", `/api/plans/${pid}/changes`);
      const sent = new Set(log.filter((c: Json) => c.field.startsWith("Sent") || c.field.startsWith("Created in"))
        .map((c: Json) => JSON.stringify([c.item_id, c.field, c.old, c.new, c.user])));
      expect(sent).toEqual(new Set([
        ["t1", "Sent to Jira: Status", "Done", "In progress", "Tester"],
        ["t1", "Sent to Jira: Assignee", "Priya Shah", "Ana", "Tester"],
        ["t1", "Sent to Jira: Due", "2027-01-15", "2027-02-01", "Tester"],
        ["t3", "Sent to Jira: Blocks", "", "blocks PLAT-12", "Tester"],
        ["t3", "Sent to Jira: Status", "To Do", "In review", "Tester"],
        ["t4", "Created in Jira", "", "PLAT-101", "Tester"]].map((x) => JSON.stringify(x))));
      await b.setupJira({ can_write: false });
    },

    async test_push_status_name_jira_has_not_in_the_same_category_moves_nothing() {
      await b.setupJira({ can_write: true });
      const pid = await b.newPlan();
      await b.call("POST", `/api/plans/${pid}/sync`);
      b.fake.issues["PLAT-12"]!.status = "In Progress";
      b.fake.reqs.length = 0;
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t2", status: "doing", status_name: "Nowhere" }] });
      expect([code, j.results.map((r: Json) => r.ok)]).toEqual([200, [true]]);
      expect([b.fake.writes(), b.fake.issues["PLAT-12"]!.status]).toEqual([[], "In Progress"]);
      await b.setupJira({ can_write: false });
    },

    async test_push_refuses_items_not_in_the_plan() {
      await b.setupJira({ can_write: true });
      const pid = await b.newPlan();
      const [code] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "zz", key: "PLAT-11", due: "" }] });
      expect(code).toBe(400);
      expect(b.fake.writes()).toEqual([]);
      await b.setupJira({ can_write: false });
    },

    async test_unlinked_plan_is_400() {
      const [, p] = await b.call("POST", "/api/plans", { name: "Plain", data: { title: "Plain", items: [] } });
      expect((await b.call("POST", `/api/plans/${p.id}/sync`, {}))[0]).toBe(400);
    },

    async test_sync_link_is_in_the_change_log() {
      const pid = await b.newPlan();
      const [, p] = await b.call("GET", `/api/plans/${pid}`);
      const d = p.data;
      d.sync = { int: "jira", scope: "project = OPS" };
      await b.call("PUT", `/api/plans/${pid}`, { data: d, base_rev: p.rev });
      const [, log] = await b.call("GET", `/api/plans/${pid}/changes`);
      expect([log[0].field, log[0].old, log[0].new]).toEqual(["Live sync", "jira: project = PLAT", "jira: project = OPS"]);
    },

    async test_archived_plan_sync_says_so() {
      await b.setupJira();
      const pid = await b.newPlan();
      await b.call("PATCH", "/api/plans/" + pid, { archived: true });
      const [code, j] = await b.call("POST", `/api/plans/${pid}/sync`);
      expect(code).toBe(409);
      expect(j.error).toContain("archived");
      expect(b.fake.reqs).toEqual([]);
    },

    async test_field_mappings_are_validated() {
      const bad: [Json, string][] = [["customfield_1", "must be a list"], [[{ jira: "customfield_10042" }], "needs a Jira field and a plan field name"],
        [[{ jira: "x", name: "AC", type: "colour" }], "text, number, date or select"],
        [[{ jira: "a", name: "Risk" }, { jira: "b", name: "risk" }], "Two mappings fill the plan field risk"]];
      for (const [field_map, msg] of bad) {
        const [code, j] = await b.call("PUT", "/api/integrations/jira", { field_map });
        expect([code, j.error]).toEqual([400, expect.stringContaining(msg)]);
      }
      const [code, j] = await b.call("PUT", "/api/integrations/github", { field_map: [] });
      expect([code, j.error]).toEqual([400, "GitHub has no field mappings"]);
      const s = await b.setupJira({ field_map: [{ jira: " Acceptance criteria ", name: "Acceptance criteria" }] });
      expect(s.field_map).toEqual([{ jira: "Acceptance criteria", name: "Acceptance criteria", type: "text", write: false }]);
      await b.setupJira({ field_map: [] });
    },

    async test_pull_fills_the_description_and_mapped_fields_and_push_writes_them_back() {
      await b.setupJira({ field_map: [{ jira: "Acceptance criteria", name: "Acceptance criteria", type: "text" }] });
      const pid = await b.newPlan();
      let [code, st] = await b.call("POST", `/api/plans/${pid}/sync`);
      expect(code).toBe(200);
      // A mapping by name looks the field up; the search then asks for it and the description.
      expect(b.fake.reqs.some((r) => r.path === "/rest/api/2/field")).toBe(true);
      expect(new URL(b.fake.reqs.find((r) => r.path.includes("/search?"))!.path, "http://f").searchParams.get("fields"))
        .toEqual(expect.stringContaining("description"));
      const r = st.records.find((x: Json) => x.key === "PLAT-11");
      expect([r.title, r.notes, r.custom]).toEqual(["Login page", "## Goal\n- Sign in with [SSO](https://sso.example.mil)",
        { "Acceptance criteria": "Given a user\nwhen they sign in" }]);
      expect(st.records.find((x: Json) => x.key === "PLAT-13").custom).toEqual({});
      expect([st.fields, st.warnings]).toEqual([[{ name: "Acceptance criteria", type: "text", write: false }], []]);
      // A mapping Jira doesn't know is skipped with a warning; the rest of the pull lands.
      await b.setupJira({ field_map: [{ jira: "Acceptance criteria", name: "Acceptance criteria", type: "text" }, { jira: "No such field", name: "Gone", type: "text" }] });
      [code, st] = await b.call("POST", `/api/plans/${pid}/sync`);
      expect([code, st.records.length > 0, st.warnings]).toEqual([200, true, ['No Jira field is named "No such field", so Gone was not synced. Check the field mappings in Settings > Modules & Integrations.']]);
      // Not writable: refused before any call out.
      b.fake.reqs.length = 0;
      await b.setupJira({ can_write: true });
      let j: Json;
      [code, j] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t1", custom: { "Acceptance criteria": "x" } }] });
      expect([code, j.error]).toEqual([400, "Acceptance criteria is not a field an admin lets plans send to Jira"]);
      expect(b.fake.writes()).toEqual([]);
      await b.setupJira({ can_write: true, field_map: [{ jira: "customfield_10042", name: "Acceptance criteria", write: true }] });
      [, st] = await b.call("GET", `/api/plans/${pid}/sync`);
      expect(st.fields).toEqual([{ name: "Acceptance criteria", type: "text", write: true }]);
      [code, j] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t1", custom: { "Acceptance criteria": "Done when tested" } }] });
      expect([code, j.sent, b.fake.issues["PLAT-11"]!.ac]).toEqual([200, 1, "Done when tested"]);
      const [, log] = await b.call("GET", `/api/plans/${pid}/changes`);
      expect([log[0].field, log[0].old, log[0].new]).toEqual(["Sent to Jira: Acceptance criteria", "Given a user\nwhen they sign in", "Done when tested"]);
      await b.setupJira({ can_write: false, field_map: [] });
    },
  }, test);
});
