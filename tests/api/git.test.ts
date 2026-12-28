// GitTest: the GitHub and GitLab integrations against FakeGit.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Base, FakeGit, TOKEN } from "./fakes";
import { dumps, inOrder, type Json } from "./helpers";

describe("GitTest", () => {
  const b = new Base();
  let git: FakeGit;

  beforeAll(() => {
    git = new FakeGit();
  });

  afterAll(() => {
    git.close();
  });

  beforeEach(() => {
    git.reset();
    git.reqs.length = 0;
  });

  async function setupGit(kind: string, kw: Json = {}): Promise<Json> {
    const body = { enabled: true, deployment: "server", base_url: git.url, token: TOKEN, allow_http: true, allow: "acme", ...kw };
    const [code, j] = await b.call("PUT", "/api/integrations/" + kind, body);
    expect([code, j]).toEqual([200, j]);
    expect(j).not.toHaveProperty("token");
    return j;
  }

  /** Settings as an older server left them, put in the row past the checks. */
  function store(kind: string, kw: Json): void {
    const con = new Database(join(b.tmp, "planner.db"));
    try {
      const { cfg } = con.query("SELECT cfg FROM integrations WHERE id=?").get(kind) as { cfg: string };
      con.query("UPDATE integrations SET cfg=? WHERE id=?").run(JSON.stringify({ ...JSON.parse(cfg), ...kw }), kind);
    } finally {
      con.close();
    }
  }

  async function planFor(kind: string, scope: string): Promise<string> {
    const [, p] = await b.call("POST", "/api/plans", { name: kind, data: { title: kind, sync: { int: kind, scope }, items: [
      { id: "o1", type: "obj", parent: null, name: "O", deps: [] },
      { id: "f1", type: "feat", parent: "o1", name: "F", deps: [] },
      { id: "t1", type: "task", parent: "f1", name: "Cart", key: "acme/shop#2", status: "done", owner: "", deps: [] },
      { id: "t7", type: "task", parent: "f1", name: "Search", key: "acme/shop#7", status: "done", owner: "Ana Ruiz",
        due: "2027-04-04", deps: [] },
      { id: "t9", type: "task", parent: "f1", name: "Brand new", key: "", status: "todo", deps: [] }] } });
    return p.id;
  }

  const byKey = (recs: Json[]): Record<string, Json> => Object.fromEntries(recs.map((r) => [r.key, r]));

  inOrder({
    async test_github_test_and_pull_maps_milestone_sub_issues_and_skips_pull_requests() {
      await setupGit("github");
      const [, j] = await b.call("POST", "/api/integrations/github/test");
      expect([j.ok, j.message]).toEqual([true, "Connected as octo-admin"]);
      const pid = await planFor("github", "acme/shop milestone:v1.0");
      let [code, st] = await b.call("POST", `/api/plans/${pid}/sync`);
      expect([code, st]).toEqual([200, st]);
      const by = byKey(st.records);
      expect(Object.keys(by).sort()).toEqual(["acme/shop#1", "acme/shop#2", "acme/shop#3"]);
      expect([by["acme/shop#1"].type, by["acme/shop#2"].parent_key, by["acme/shop#3"].parent_key])
        .toEqual(["Epic", "acme/shop#1", "acme/shop#1"]);
      expect([by["acme/shop#2"].status_category, by["acme/shop#2"].assignee, by["acme/shop#3"].status_category,
        by["acme/shop#3"].done, by["acme/shop#2"].release, by["acme/shop#2"].url])
        .toEqual(["doing", "kim", "done", "2027-02-02", "v1.0", "https://gh.example/acme/shop/issues/2"]);
      expect(git.reqs.filter((r) => r.path.includes("/issues?")).map((r) => r.path)[0]).toContain("milestone=3");
      [code, st] = await b.call("POST", `/api/plans/${await planFor("github", "acme/shop milestone:nope")}/sync`);
      expect(code).toBe(502);
      expect(st.error).toContain("No milestone called nope");
    },

    async test_github_read_only_then_write() {
      await setupGit("github", { can_write: false });
      const pid = await planFor("github", "acme/shop");
      await b.call("POST", `/api/plans/${pid}/sync`);
      expect((await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t1", key: "acme/shop#2", status: "done" }] }))[0]).toBe(403);
      expect(git.writes()).toEqual([]);
      await setupGit("github", { can_write: true, can_create: true, project: "acme/shop" });
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, {
        changes: [{ item_id: "t1", key: "acme/shop#2", status: "done", assignee: "", due: "2027-01-01" }], create: [{ item_id: "t9" }] });
      expect([code, j]).toEqual([200, j]);
      expect([git.gh.get(2)!.state, git.gh.get(2)!.assignee]).toEqual(["closed", null]);
      expect(j.created[0].key).toBe("acme/shop#6");
      expect(j.results.map((r: Json) => [r.field, r.ok])).toEqual([["status", true], ["assignee", true], ["due", false]]);
      await setupGit("github", { can_write: false });
    },

    async test_gitlab_pull_maps_epics_links_and_due() {
      await setupGit("gitlab");
      const [, j] = await b.call("POST", "/api/integrations/gitlab/test");
      expect([j.ok, j.message]).toEqual([true, "Connected as GL Admin"]);
      const pid = await planFor("gitlab", "acme/shop");
      const [code, st] = await b.call("POST", `/api/plans/${pid}/sync`);
      expect([code, st]).toEqual([200, st]);
      const by = byKey(st.records);
      expect(Object.keys(by).sort()).toEqual(["acme&2", "acme/shop#7", "acme/shop#8"]);
      const r = by["acme/shop#7"];
      expect([r.status_category, r.assignee, r.due, r.release, r.parent_key, r.blocks])
        .toEqual(["doing", "Lee Park", "2027-03-01", "M1", "acme&2", ["acme/shop#8"]]);
      expect([r.labels, by["acme/shop#8"].labels]).toEqual([["Doing", "needs, review"], []]);
      // Weight is story points (#538); none (an unestimated issue, or GitLab Free) is null.
      expect([r.sp, by["acme/shop#8"].sp]).toEqual([3, null]);
      expect([by["acme&2"].type, by["acme&2"].title, by["acme/shop#8"].status_category]).toEqual(["Epic", "Discovery", "done"]);
      expect(git.reqs.every((q) => q.headers.get("private-token") === TOKEN)).toBe(true);
      expect(st.owns).toEqual(["name", "status", "owner", "due", "labels", "sp"]);
    },

    async test_gitlab_merge_requests_only_for_the_plans_own_keys() {
      await setupGit("gitlab");
      const pid = await planFor("gitlab", "acme/shop");
      const url = (k: string) => `/api/plans/${pid}/sync/mrs?key=${encodeURIComponent(k)}`;
      expect((await b.call("GET", url("acme/shop#7")))[0]).toBe(404); // not pulled yet
      await b.call("POST", `/api/plans/${pid}/sync`);
      const [code, j] = await b.call("GET", url("acme/shop#7"));
      expect([code, j]).toEqual([200, { mrs: [
        { ref: "acme/shop!11", title: "MR 11", state: "opened", url: `${git.url}/acme/shop/-/merge_requests/11`, merged_at: null },
        { ref: "acme/shop!12", title: "MR 12", state: "merged", url: `${git.url}/acme/shop/-/merge_requests/12`, merged_at: "2027-03-04T10:00:00Z" },
      ], more: 0 }]);
      for (const k of ["acme/other#7", "acme/shop#99", "acme&2"]) expect((await b.call("GET", url(k)))[0]).toBe(404);
      const other = await planFor("gitlab", "acme/shop milestone:M1"); // its pull returns #7 only
      expect((await b.call("POST", `/api/plans/${other}/sync`))[0]).toBe(200);
      expect((await b.call("GET", `/api/plans/${other}/sync/mrs?key=acme/shop%238`))[0]).toBe(404);
      expect(git.reqs.filter((r) => r.path.includes("issues/8/related") || r.path.includes("issues/8/closed_by"))).toEqual([]);
    },

    async test_gitlab_write_path() {
      await setupGit("gitlab", { can_write: true, can_create: true, project: "acme/shop" });
      const pid = await planFor("gitlab", "acme/shop");
      await b.call("POST", `/api/plans/${pid}/sync`);
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, {
        changes: [{ item_id: "t7", key: "acme/shop#7", status: "done", assignee: "Ana Ruiz", due: "2027-04-04",
          blocks: ["acme/shop#8"] }], create: [{ item_id: "t9" }] });
      expect([code, j]).toEqual([200, j]);
      expect([j.results.every((r: Json) => r.ok), j.results]).toEqual([true, j.results]);
      const i = git.gl.get(7);
      expect([i.state, i.assignee_ids, i.due_date]).toEqual(["closed", [31], "2027-04-04"]);
      expect(git.glLinks.get(7)!.at(-1).iid).toBe(8);
      expect(j.created[0].key).toBe("acme/shop#9");
      const [, log] = await b.call("GET", `/api/plans/${pid}/changes`);
      expect(log.map((c: Json) => [c.item_id, c.field, c.user])).toContainEqual(["t7", "Sent to GitLab: Status", "Tester"]);
      await setupGit("gitlab", { can_write: false });
    },

    async test_gitlab_write_path_epic_start_and_due() {
      await setupGit("gitlab", { can_write: true });
      const pid = await planFor("gitlab", "acme/shop");
      const ep = byKey((await b.call("POST", `/api/plans/${pid}/sync`))[1].records)["acme&2"];
      expect([ep.start, ep.due]).toEqual(["2027-03-02", "2027-04-20"]);
      const [, p] = await b.call("GET", `/api/plans/${pid}`);
      p.data.items.find((i: Json) => i.id === "f1").key = "acme&2";
      expect((await b.call("PUT", `/api/plans/${pid}`, { data: p.data, base_rev: p.rev }))[0]).toBe(200);
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "f1", start: "", due: "2027-05-01" }] });
      expect([code, j.results.map((r: Json) => [r.field, r.ok])]).toEqual([200, [["start", true], ["due", true]]]);
      expect([git.glEpic.start_date, git.glEpic.due_date]).toEqual([null, "2027-05-01"]);
      await setupGit("gitlab", { can_write: false });
    },

    async test_malformed_push_reply_fails_one_field_and_keeps_the_rest() {
      await setupGit("gitlab", { can_write: true, project: "acme/shop" });
      const pid = await planFor("gitlab", "acme/shop");
      await b.call("POST", `/api/plans/${pid}/sync`);
      git.badUsers = true;
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, {
        changes: [{ item_id: "t7", assignee: "Ana Ruiz", due: "2027-04-04" }] });
      expect([code, j]).toEqual([200, j]);
      const res: Record<string, Json> = Object.fromEntries(j.results.map((r: Json) => [r.field, r]));
      expect([res.assignee.ok, res.due.ok]).toEqual([false, true]);
      expect(res.assignee.error).toContain("could not read");
      expect(git.gl.get(7).due_date).toBe("2027-04-04");
      const [, log] = await b.call("GET", `/api/plans/${pid}/changes`);
      const fields = log.filter((c: Json) => c.item_id === "t7").map((c: Json) => c.field);
      expect(fields).toContain("Sent to GitLab: Due");
      expect(fields).not.toContain("Sent to GitLab: Assignee");
      await setupGit("gitlab", { can_write: false });
    },

    async test_gitlab_epics_fall_back_to_work_items_only_when_rest_epics_are_gone() {
      await setupGit("gitlab");
      const pid = await planFor("gitlab", "acme/shop milestone:M1"); // its own scope: pulls are cached per scope, and tests run by name
      const epic = async () => byKey((await b.call("POST", `/api/plans/${pid}/sync`))[1].records)["acme&2"];
      const gql = () => git.reqs.filter((q) => q.path.endsWith("/api/graphql")).length;
      // REST epics first: GraphQL isn't asked while they answer.
      expect([(await epic()).title, gql()]).toEqual(["Discovery", 0]);
      try {
        for (const gone of [404, 410]) {
          git.epicsGone = gone;
          const e = await epic();
          expect([e.title, e.status_category, e.due, e.url]).toEqual(["Discovery (work item)", "done", "2027-04-30",
            "https://gl.example/groups/acme/-/work_items/2"]);
        }
        expect(git.reqs.filter((q) => q.path.endsWith("/api/graphql")).every((q) => q.headers.get("private-token") === TOKEN)).toBe(true);
      } finally {
        git.epicsGone = 0;
      }
    },

    async test_gitlab_under_a_sub_path_keeps_its_keys() {
      for (const i of [...git.gl.values(), ...[...git.glLinks.values()].flat()]) i.web_url = i.web_url.replace("gl.example/", "gl.example/gitlab/");
      await setupGit("gitlab", { base_url: git.url + "/gitlab", can_write: true });
      try {
        const pid = await planFor("gitlab", "acme/shop");
        const [code, st] = await b.call("POST", `/api/plans/${pid}/sync`);
        expect([code, st]).toEqual([200, st]);
        const by = byKey(st.records);
        expect(Object.keys(by).sort()).toEqual(["acme&2", "acme/shop#7", "acme/shop#8"]);
        expect(by["acme/shop#7"].blocks).toEqual(["acme/shop#8"]);
        const [code2, j] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t7", due: "2027-05-05" }] });
        expect([code2, j.results.map((r: Json) => r.ok)]).toEqual([200, [true]]);
        expect(git.gl.get(7).due_date).toBe("2027-05-05");
      } finally {
        await setupGit("gitlab", { base_url: git.url, can_write: false });
      }
    },

    async test_github_pages_issues_milestones_and_sub_issues_past_100() {
      const far = { number: 500, title: "Far" };
      git.milestones = [...Array.from({ length: 120 }, (_, n) => ({ number: n + 1, title: `m${n + 1}` })), far];
      git.gh = new Map(Array.from({ length: 151 }, (_, n) => [n + 1, { number: n + 1, title: `I${n + 1}`, state: "open", labels: [], milestone: far }]));
      git.gh.get(1)!.sub_issues_summary = { total: 150 };
      git.subs = new Map([[1, Array.from({ length: 150 }, (_, n) => n + 2)]]);
      await setupGit("github");
      const [code, st] = await b.call("POST", `/api/plans/${await planFor("github", "acme/shop milestone:Far")}/sync`);
      expect([code, st]).toEqual([200, st]);
      expect(st.records.length).toBe(151);
      expect(st.records.filter((r: Json) => r.key !== "acme/shop#1").every((r: Json) => r.parent_key === "acme/shop#1")).toBe(true);
      const pages = (what: string) => git.reqs.map((r) => new URL(r.path, "http://fake"))
        .filter((u) => u.pathname.endsWith(what)).map((u) => u.searchParams.get("page")!).sort();
      expect([pages("/milestones"), pages("/issues"), pages("/sub_issues")]).toEqual([["1", "2"], ["1", "2"], ["1", "2"]]);
    },

    async test_repositories_are_held_to_the_allow_list_and_paths_stay_inside() {
      await setupGit("github", { allow: "acme/web, other" });
      for (const scope of ["acme/shop", "acme/web/../shop", "acme/./web", "acme/web?x=1", "acme/web#1", "acme%2Fshop/x"]) {
        const [code, st] = await b.call("POST", `/api/plans/${await planFor("github", scope)}/sync`);
        expect([scope, st, [400, 502].includes(code)]).toEqual([scope, st, true]);
      }
      await setupGit("github", { allow: "ACME" });
      expect((await b.call("POST", `/api/plans/${await planFor("github", "acme/shop")}/sync`))[0]).toBe(200);
      await setupGit("github", { allow: "acm" });
      expect((await b.call("POST", `/api/plans/${await planFor("github", "acme/shop")}/sync`))[0]).not.toBe(200);
      expect(git.reqs.filter((r) => r.path.includes("..") || r.path.includes("/acme/web"))).toEqual([]);
    },

    async test_merge_requests_past_the_limit_are_counted() {
      await setupGit("gitlab", { base_url: git.url + "/" }); // its own cache entry, apart from the test above
      const pid = await planFor("gitlab", "acme/shop milestone:M1");
      await b.call("POST", `/api/plans/${pid}/sync`);
      git.glMany = 120;
      const [, j] = await b.call("GET", `/api/plans/${pid}/sync/mrs?key=${encodeURIComponent("ACME/shop#7")}`);
      expect([j.mrs.length, j.more]).toEqual([50, 72]);
    },

    async test_a_mistyped_project_is_named_not_the_base_url() {
      for (const [kind, want] of [["gitlab", "GitLab has no project acme/nope, or its token can't see it. Check the path."], ["github", "GitHub has no repository acme/nope, or its token can't see it. Check the path."]] as const) {
        await setupGit(kind);
        expect((await b.call("POST", `/api/plans/${await planFor(kind, "acme/nope")}/sync`))[1].error).toBe(want);
      }
    },

    async test_settings_are_checked_and_the_field_named() {
      await setupGit("gitlab");
      const bad = async (kind: string, body: Json) => { const [c, j] = await b.call("PUT", "/api/integrations/" + kind, body); return [c, j.field, j.error] };
      const write = { can_write: true, can_create: true };
      expect(await bad("gitlab", { ...write, project: "" })).toEqual([400, "project", "Say where new GitLab issues go, like group/project, before allowing them to be created"]);
      expect(await bad("gitlab", { ...write, project: "acme" })).toEqual([400, "project", "New GitLab issues need a full path, like group/project"]);
      expect(await bad("gitlab", { ...write, project: "other/x" })).toEqual([400, "project", "New issues can't go to other/x: it isn't among the projects plans may follow"]);
      expect(await bad("github", { allow: "acme", project: "acme/a/b" })).toEqual([400, "project", "New GitHub issues need a full path, like owner/repo"]);
      expect((await bad("gitlab", { allow: "a?b" }))[1]).toBe("allow");
      for (const [url, why] of [["https://gl.example/?a=1", "can't have a ? part"], ["https://gl.example/#x", "can't have a # part"], ["https://me:pw@gl.example", "can't have a user name or password in it"], ["gl.example", "must be a full https:// address"]] as const) {
        expect(await bad("gitlab", { base_url: url })).toEqual([400, "base_url", `The base URL ${why}. Enter it like https://gitlab.example.mil.`]);
      }
      // Each entry once, separated the way the field says.
      const [code, j] = await b.call("PUT", "/api/integrations/gitlab", { allow: "acme/shop acme/shop,  other ACME/shop", can_write: true, can_create: true, project: "/acme/shop/" });
      expect([code, j.allow, j.project, j.can_create]).toEqual([200, "acme/shop, other", "acme/shop", true]);
      await setupGit("gitlab", { can_write: false });
    },

    async test_an_allow_list_entry_that_can_match_nothing_is_refused_at_save() {
      await setupGit("gitlab");
      const put = async (kind: string, allow: string) => { const [c, j] = await b.call("PUT", "/api/integrations/" + kind, { allow }); return [c, j.error ?? j.allow] };
      expect(await put("gitlab", "acme, acme/shop?x")).toEqual([400, 'Projects plans may follow: "acme/shop?x" can\'t match anything. Use group/project entries, or a group to allow all its projects, separated by commas.']);
      expect((await put("gitlab", "acme/../x"))[0]).toBe(400);
      expect(await put("github", "acme/shop/x")).toEqual([400, 'Repositories plans may follow: "acme/shop/x" can\'t match anything. Use owner/repo entries, or an owner to allow all its repositories, separated by commas.']);
      expect(await put("jira", "acme/shop")).toEqual([400, 'Projects plans may follow: "acme/shop" can\'t match anything. Use project keys, separated by commas.']);
      // Nothing was saved, and good entries still are.
      const [, all] = await b.call("GET", "/api/integrations");
      expect(all.items.find((x: Json) => x.kind === "gitlab").allow).toBe("acme");
      expect((await put("gitlab", "acme/tools/cli"))[0]).toBe(200);
    },

    async test_a_bad_entry_stored_before_the_check_does_not_block_a_save() {
      await setupGit("github", { can_write: true });
      store("github", { allow: "acme/shop acme/*" });
      const save = async (body: Json) => b.call("PUT", "/api/integrations/github", { allow: "acme/shop acme/*", ...body });
      const [code, j] = await save({ interval: 60, can_write: false });
      expect([code, j.interval, j.can_write, j.allow.split(/[ ,]+/)]).toEqual([200, 60, false, ["acme/shop", "acme/*"]]);
      // A new bad entry is still refused, and the old one can be taken out.
      expect((await save({ allow: "acme/shop acme/* octo/*" }))[1].error).toContain('"octo/*" can\'t match anything');
      expect((await save({ allow: "acme/shop" }))[1].allow).toBe("acme/shop");
      expect((await save({}))[0]).toBe(400);
      await setupGit("github", { interval: 0 });
    },

    async test_a_long_allow_list_is_kept_whole_or_refused_never_cut() {
      const save = async (body: Json) => b.call("PUT", "/api/integrations/github", body);
      const entries = Array.from({ length: 131 }, (_, i) => `acme/repo-${String(1000 + i)}`); // 1,964 characters with spaces, over 2,000 with commas
      await setupGit("github", { allow: entries.join(" ") });
      const [, first] = await b.call("GET", "/api/integrations"), shown = first.items.find((x: Json) => x.kind === "github").allow;
      expect([entries.join(" ").length <= 2000, shown.length > 2000]).toEqual([true, true]);
      const [code, j] = await save({ allow: shown, interval: 60 });
      expect([code, j.interval, j.allow.split(", ")]).toEqual([200, 60, entries]);
      // Cut at 2,000 characters, this list would end in "acme": every repository of the owner.
      const pad = Array.from({ length: 130 }, (_, i) => `octo/repo-${1000 + i}`), fill = `octo/${"x".repeat(1995 - pad.join(" ").length - 6)}`;
      const long = [...pad, fill, "acme/tools"].join(" ");
      expect(long.slice(0, 2000).split(" ").pop()).toBe("acme");
      const [c, no] = await save({ allow: long });
      expect([c, no.field, no.error]).toEqual([400, "allow", "Repositories plans may follow: the list is too long, at most 2000 characters. Allow an owner instead of its repositories one by one."]);
      const [, all] = await b.call("GET", "/api/integrations");
      expect(all.items.find((x: Json) => x.kind === "github").allow).toBe(shown);
      await setupGit("github", { interval: 0 });
    },

    async test_an_old_project_for_new_issues_does_not_block_other_changes() {
      const save = async (kind: string, body: Json) => { const [c, j] = await b.call("PUT", "/api/integrations/" + kind, body); return [c, j.field ?? j.interval] };
      for (const [kind, project] of [["github", "octo"], ["gitlab", "other/x"]] as const) {
        await setupGit(kind, { can_write: true, can_create: false, project: "" });
        store(kind, { project });
        expect(await save(kind, { project, interval: 60, can_write: true, can_create: false })).toEqual([200, 60]);
        expect(await save(kind, { project, interval: 0, can_write: false })).toEqual([200, 0]);
        // Turning creating on checks it, sent along or not; so does changing it.
        expect(await save(kind, { can_write: true, can_create: true })).toEqual([400, "project"]);
        expect(await save(kind, { project: "elsewhere/y" })).toEqual([400, "project"]);
      }
      // Creating already on with nowhere to go.
      await setupGit("gitlab", { can_write: true, can_create: true, project: "acme/shop" });
      store("gitlab", { project: "" });
      expect(await save("gitlab", { project: "", interval: 60, can_write: true, can_create: true })).toEqual([200, 60]);
      await setupGit("gitlab", { can_write: false, interval: 0, project: "" });
      await setupGit("github", { can_write: false, project: "" });
    },

    async test_gitlab_push_rechecks_the_current_allow_list() {
      await setupGit("gitlab", { can_write: true });
      const pid = await planFor("gitlab", "acme/shop");
      expect((await b.call("POST", `/api/plans/${pid}/sync`))[0]).toBe(200);
      await setupGit("gitlab", { can_write: true, allow: "acme/other" });
      const [code, j] = await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t7", status: "done" }] });
      expect([code, j]).toEqual([400, j]);
      expect(j.error).toContain("allows now");
      expect(git.writes()).toEqual([]);
      await setupGit("gitlab", { can_write: false });
    },

    async test_github_com_and_gitlab_com_use_their_fixed_address_and_refuse_on_premises_options() {
      for (const [kind, base, label] of [["github", "https://api.github.com", "GitHub.com"], ["gitlab", "https://gitlab.com", "GitLab.com"]] as const) {
        await setupGit(kind, { insecure: true });
        let [code, j] = await b.call("PUT", "/api/integrations/" + kind, { deployment: "cloud", allow_http: true });
        expect(code).toBe(400);
        expect(j.error).toContain(`${label} always uses checked https`);
        // The fixed address isn't the saved one, so the saved token stays behind; the on-premises values are kept.
        [code, j] = await b.call("PUT", "/api/integrations/" + kind, { deployment: "cloud", base_url: "https://elsewhere.example" });
        expect([code, j.deployment, j.cloud_base, j.has_token, j]).toEqual([200, "cloud", base, false, j]);
        expect([j.base_url, j.insecure, j.allow_http]).toEqual(["https://elsewhere.example", true, true]);
        expect(j.deployments.map((d: Json) => d[1])[0]).toBe(label);
        // Older settings pointing at the cloud address pick the cloud tab.
        const con = new Database(join(b.tmp, "planner.db"));
        con.run("UPDATE integrations SET cfg=? WHERE id=?", [dumps({ base_url: base + "/" }), kind]);
        con.close();
        const items: Record<string, Json> = Object.fromEntries((await b.call("GET", "/api/integrations"))[1].items.map((i: Json) => [i.kind, i]));
        expect(items[kind].deployment).toBe("cloud");
        expect((await setupGit(kind)).deployment).toBe("server");
      }
      expect(git.reqs).toEqual([]);
    },
  }, test);
});
