// ServerTest: the plans API, static files and request checks, against one server with default flags.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { dumps, http, inOrder, plan, rawExchange, removeDir, request, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

const ctype = (h: Headers) => (h.get("content-type") ?? "text/plain").split(";")[0]!.trim().toLowerCase();
const byTuple = (a: unknown[], b: unknown[]) => { const x = dumps(a), y = dumps(b); return x < y ? -1 : x > y ? 1 : 0; };

describe("ServerTest", () => {
  let tmp: string;
  let srv: Server;
  let port: number;

  beforeAll(async () => {
    tmp = tempDir();
    srv = await startServer(tmp);
    port = srv.port;
  });

  afterAll(async () => {
    await stopServer(srv);
    removeDir(tmp);
  });

  async function call(method: string, path: string, body?: Json, user = "Tester"): Promise<[number, Json]> {
    const r = await http(port, method, path, {
      body: body !== undefined ? dumps(body) : null, headers: { "Content-Type": "application/json", "X-User": user },
    });
    return [r.status, r.body];
  }

  async function newPlan(name = "Plan"): Promise<Json> {
    const [code, p] = await call("POST", "/api/plans", { name, data: plan() });
    expect(code).toBe(201);
    return p;
  }

  /** Send a request with exactly these headers; return [status, body bytes, headers]. */
  async function raw(method: string, path: string, body: string | null = "{}", headers: Record<string, string> = {}): Promise<[number, Uint8Array, Headers]> {
    const r = await http(port, method, path, { body, headers });
    return [r.status, r.raw, r.headers];
  }

  inOrder({
    async test_health() {
      const [code, h] = await call("GET", "/api/health");
      expect(code).toBe(200);
      expect(h.ok).toBeTruthy();
      expect(h).not.toHaveProperty("data"); // health must not reveal the data folder
      expect(h).not.toHaveProperty("signin"); // without --trust-user-header the page keeps its typed name
    },

    async test_sign_in_header_is_ignored_by_default() {
      const [created, p] = await request(port, "POST", "/api/plans", { name: "Default", data: plan() },
        { "X-User": "Tester", "Remote-User": "alex@agency.mil" });
      expect(created).toBe(201);
      expect(p.updated_by).toBe("Tester");
      const [code] = await request(port, "GET", "/api/plans");
      expect(code).toBe(200); // a request without any name is still served
    },

    async test_page_is_served() {
      const [code, body] = await call("GET", "/");
      expect(code).toBe(200);
      expect(new TextDecoder().decode((body as Uint8Array).slice(0, 200))).toContain("<!DOCTYPE html>");
    },

    async test_assets_are_served_with_types() {
      for (const [path, type] of [["/app.css", "text/css"], ["/app.js", "application/javascript"]] as const) {
        const r = await http(port, "GET", path);
        expect(r.status).toBe(200);
        expect(ctype(r.headers)).toBe(type);
      }
      const [code] = await call("GET", "/missing.js");
      expect(code).toBe(404);
    },

    async test_no_path_traversal() {
      let [code] = await call("GET", "/../package.json");
      expect(code).toBe(404);
      [code] = await call("GET", "/%2e%2e/package.json");
      expect(code).toBe(404);
    },

    async test_create_get_list() {
      const p = await newPlan("Listed");
      const [code, got] = await call("GET", "/api/plans/" + p.id);
      expect(code).toBe(200);
      expect(got.data.items[0].name).toBe("Obj");
      const [, lst] = await call("GET", "/api/plans");
      expect(lst.map((x: Json) => x.id)).toContain(p.id);
    },

    async test_save_bumps_rev_and_logs_change() {
      const p = await newPlan();
      const rev = p.rev;
      let [code, r] = await call("PUT", "/api/plans/" + p.id, { data: plan("Obj", "done"), base_rev: rev });
      expect(code).toBe(200);
      expect(r.rev).toBe(rev + 1);
      expect(r.changes).toBeGreaterThanOrEqual(1);
      [code, r] = await call("GET", `/api/plans/${p.id}/changes?item=t1`);
      expect(code).toBe(200);
      expect(r.length).toBeGreaterThan(0); // expected a change row for t1
      expect(r[0].user).toBe("Tester");
    },

    async test_line_nudge_is_kept_and_logged_as_line_position() {
      const withLink = (nudge?: Json) => {
        const d = plan();
        d.items.push({ id: "t2", type: "task", parent: "f1", name: "Next", deps: [
          { id: "t1", type: "FS", lag: 0, st: "auto", note: "", ...(nudge ? { nudge } : {}) }] });
        return d;
      };
      const [created, p] = await call("POST", "/api/plans", { name: "Nudge", data: withLink() });
      expect(created).toBe(201);
      const [code] = await call("PUT", "/api/plans/" + p.id, { data: withLink({ x: 8 }), base_rev: p.rev });
      expect(code).toBe(200);
      const [, got] = await call("GET", "/api/plans/" + p.id);
      expect(got.data.items[3].deps[0].nudge).toEqual({ x: 8 });
      const [, ch] = await call("GET", `/api/plans/${p.id}/changes?item=t2`);
      expect(ch.map((c: Json) => [c.field, c.old, c.new])).toEqual([["Line position", "Task FS, automatic", "Task FS, adjusted"]]);
    },

    async test_map_layout_settings_are_kept_and_logged() {
      const p = await newPlan("Layout");
      const d = { ...plan(), title: "Layout", stepW: { "3": 420, "12": 200 }, taskW: 140, taskLabel: "key" };
      const [code, r] = await call("PUT", "/api/plans/" + p.id, { data: d, base_rev: p.rev });
      expect(code).toBe(200);
      const [, got] = await call("GET", "/api/plans/" + p.id);
      expect([got.data.stepW, got.data.taskW, got.data.taskLabel]).toEqual([{ "3": 420, "12": 200 }, 140, "key"]);
      const [, ch] = await call("GET", `/api/plans/${p.id}/changes?item=plan`);
      expect(ch.filter((c: Json) => c.rev === r.rev).map((c: Json) => [c.field, c.old, c.new]).sort(byTuple)).toEqual([
        ["Step 12 width", "default", "200px"], ["Step 3 width", "default", "420px"],
        ["Task box shows", "ID and name", "Ticket key only"], ["Task box width", "Fill the step", "140px"]]);
    },

    async test_priority_order_is_kept_and_logged_once_per_save() {
      const p = await newPlan("Prio");
      const d = plan();
      d.items.push({ id: "t2", type: "task", parent: "f1", name: "Two", key: "UDM-2", deps: [] },
        { id: "t3", type: "task", parent: "f1", name: "Three", deps: [] });
      let rev = p.rev;

      const save = async (prio: string[], items?: Json[]) => {
        const [code, r] = await call("PUT", "/api/plans/" + p.id, { data: { ...d, prio, items: items ?? d.items }, base_rev: rev });
        expect(code).toBe(200);
        rev = r.rev;
        const [, ch] = await call("GET", `/api/plans/${p.id}/changes`);
        return ch.filter((c: Json) => c.rev === rev && c.field.includes("Prio")).map((c: Json) => [c.item_id, c.field, c.old, c.new]);
      };

      expect(await save(["t1", "t2", "t3"])).toEqual([["plan", "Priority order", "None", "1 Task, 2 UDM-2, 3 Three"]]);
      // One task moved: the line is on that task. Two neighbours swapping log the one that went up.
      expect(await save(["t1", "t3", "t2"])).toEqual([["t3", "Priority", "3", "2"]]);
      expect(await save(["t1", "t3"])).toEqual([["t2", "Priority", "3", "Not prioritized"]]);
      const [, got] = await call("GET", "/api/plans/" + p.id);
      expect(got.data.prio).toEqual(["t1", "t3"]);
      // Deleting a ranked task logs the deletion only.
      expect(await save(["t3"], d.items.filter((i: Json) => i.id !== "t1"))).toEqual([]);
    },

    async test_conflict_on_stale_rev() {
      const p = await newPlan();
      await call("PUT", "/api/plans/" + p.id, { data: plan("A"), base_rev: p.rev });
      let [code] = await call("PUT", "/api/plans/" + p.id, { data: plan("B"), base_rev: p.rev });
      expect(code).toBe(409);
      [code] = await call("PUT", "/api/plans/" + p.id, { data: plan("B"), base_rev: p.rev, force: true });
      expect(code).toBe(200);
    },

    async test_named_version_and_restore() {
      const p = await newPlan();
      let [code] = await call("POST", `/api/plans/${p.id}/versions`, { note: "Baseline" });
      expect(code).toBe(200);
      const [, vs] = await call("GET", `/api/plans/${p.id}/versions`);
      const base = vs.find((v: Json) => v.note === "Baseline");
      const [, cur] = await call("GET", "/api/plans/" + p.id);
      await call("PUT", "/api/plans/" + p.id, { data: plan("Changed"), base_rev: cur.rev });
      [code] = await call("POST", `/api/plans/${p.id}/restore`, { version_id: base.id });
      expect(code).toBe(200);
      const [, got] = await call("GET", "/api/plans/" + p.id);
      expect(got.data.items[0].name).toBe("Obj");
      for (const bad of [null, "1", [base.id], { id: 1 }, true, 1.5]) {
        [code] = await call("POST", `/api/plans/${p.id}/restore`, { version_id: bad });
        expect(code).toBe(400);
      }
      [code] = await call("POST", `/api/plans/${p.id}/restore`, { version_id: 10 ** 9 });
      expect(code).toBe(404);
    },

    async test_archive_then_delete() {
      const p = await newPlan();
      let [code] = await call("DELETE", "/api/plans/" + p.id);
      expect(code).toBe(400); // unarchived plans must not be deletable
      await call("PATCH", "/api/plans/" + p.id, { archived: true });
      const [, arch] = await call("GET", "/api/plans?archived=1");
      expect(arch.map((x: Json) => x.id)).toContain(p.id);
      [code] = await call("DELETE", "/api/plans/" + p.id);
      expect(code).toBe(200);
      [code] = await call("GET", "/api/plans/" + p.id);
      expect(code).toBe(404);
    },

    async test_patch_name_renames_the_plan() {
      const p = await newPlan("Before");
      const [code, after] = await call("PATCH", "/api/plans/" + p.id, { name: "After" });
      expect(code).toBe(200);
      let r = after;
      expect([r.id, r.name, r.rev, r.updated_by]).toEqual([p.id, "After", p.rev + 1, "Tester"]);
      [, r] = await call("GET", "/api/plans/" + p.id);
      expect([r.name, r.data.title, r.data.items[0].name]).toEqual(["After", "After", "Obj"]);
      // an empty name is ignored, and a long one is cut to 200 characters
      [, r] = await call("PATCH", "/api/plans/" + p.id, { name: "" });
      expect([r.name, r.rev]).toEqual(["After", p.rev + 1]);
      [, r] = await call("PATCH", "/api/plans/" + p.id, { name: "x".repeat(250) });
      expect([r.name, r.rev]).toEqual(["x".repeat(200), p.rev + 2]);
      // the same name again is no change: no new rev, so other open tabs don't conflict
      [, r] = await call("PATCH", "/api/plans/" + p.id, { name: "x".repeat(250) });
      expect([r.name, r.rev]).toEqual(["x".repeat(200), p.rev + 2]);
    },

    async test_archived_must_be_a_bool() {
      const p = await newPlan();
      for (const bad of ["false", 0, 1, null]) {
        const [code] = await call("PATCH", "/api/plans/" + p.id, { archived: bad });
        expect(code).toBe(400);
      }
      const [, live] = await call("GET", "/api/plans");
      expect(live.map((x: Json) => x.id)).toContain(p.id);
    },

    async test_copy_and_export() {
      const p = await newPlan("Source");
      const [code, c] = await call("POST", "/api/plans", { copy_from: p.id });
      expect(code).toBe(201);
      expect(c.name).toBe("Copy of Source");
      const [, ex] = await call("GET", "/api/export");
      expect(ex.plans.map((x: Json) => x.id)).toContain(c.id);
    },

    async test_an_external_follows_an_item_in_another_plan() {
      const target = await newPlan("Their plan");
      const td = { ...plan(), title: "Their plan" }; td.items[2].due = "2030-05-01";
      td.items.push({ id: "e1", type: "ext", parent: null, name: "Their external", status: "committed", due: "2030-06-01", deps: [] });
      await call("PUT", "/api/plans/" + target.id, { data: td, base_rev: target.rev });
      const ext = (id: string, xref: Json) => ({ id, type: "ext", parent: null, name: id, status: "atrisk", due: "2029-01-01", doneOn: "2029-01-02", deps: [], xref });
      const [, f] = await call("POST", "/api/plans", { name: "Follower", data: { ...plan(), items: [...plan().items,
        ext("x1", { plan: target.id, item: "t1" }), ext("x2", { plan: target.id, item: "gone" }), ext("x3", { plan: "nope", item: "t1" }), ext("x4", { plan: target.id }), ext("x5", { plan: target.id, item: "e1" })] } });
      let [, r] = await call("GET", "/api/plans/" + f.id);
      expect(r.xrefs).toEqual({ x1: { state: "ok", plan_name: "Their plan", name: "Task" }, x2: { state: "unavailable" }, x3: { state: "unavailable" }, x5: { state: "unavailable" } });
      const at = (id: string) => r.data.items.find((i: Json) => i.id === id);
      expect([at("x1").status, at("x1").due, at("x1").doneOn]).toEqual(["pending", "2030-05-01", ""]);
      expect([at("x2").status, at("x2").due]).toEqual(["pending", ""]);
      // another plan's external isn't followed: chains aren't resolved
      expect([at("x5").status, at("x5").due]).toEqual(["pending", ""]);
      // a malformed link is an old-style external: its own values stay
      expect([at("x4").status, at("x4").due]).toEqual(["atrisk", "2029-01-01"]);
      // the followed values are never stored, so a save of them is view-only and the next open reads the item again
      const [, saved] = await call("PUT", "/api/plans/" + f.id, { data: r.data, base_rev: r.rev });
      expect(saved.unchanged).toBe(true);
      td.items[2].status = "done"; td.items[2].doneOn = "2030-04-28";
      const [, t2] = await call("GET", "/api/plans/" + target.id);
      await call("PUT", "/api/plans/" + target.id, { data: td, base_rev: t2.rev });
      [, r] = await call("GET", "/api/plans/" + f.id);
      expect([at("x1").status, at("x1").due, at("x1").doneOn]).toEqual(["delivered", "2030-05-01", "2030-04-28"]);
      const [, v] = await call("GET", "/api/plans/" + target.id);
      expect(Object.hasOwn(v, "xrefs")).toBe(false);
    },

    async test_portfolio_returns_live_plans_in_the_asked_order() {
      const a = await newPlan("Port A"), b = await newPlan("Port B"), gone = await newPlan("Port gone");
      await call("PATCH", "/api/plans/" + gone.id, { archived: true });
      const [code, r] = await call("GET", `/api/portfolio?plans=${b.id},nope,${gone.id},${a.id},${b.id}`);
      expect(code).toBe(200);
      expect(r.plans.map((x: Json) => [x.id, x.name, x.data.items[0].name])).toEqual([[b.id, "Port B", "Obj"], [a.id, "Port A", "Obj"]]);
      expect(Object.keys(r.plans[0]).sort()).toEqual(["data", "id", "name", "rev", "updated"]);
      // an external following another plan's item shows that item's status and date there too (#380)
      const td = { ...plan(), title: "Port A" }; td.items[2].due = "2030-07-01"; td.items[2].status = "doing";
      await call("PUT", "/api/plans/" + a.id, { data: td, base_rev: a.rev });
      const [, f] = await call("POST", "/api/plans", { name: "Port F", data: { ...plan(), items: [...plan().items, { id: "x1", type: "ext", parent: null, name: "X", deps: [], xref: { plan: a.id, item: "t1" } }] } });
      const [, pf] = await call("GET", `/api/portfolio?plans=${f.id}`);
      const x = pf.plans[0].data.items.find((i: Json) => i.id === "x1");
      expect([x.status, x.due]).toEqual(["committed", "2030-07-01"]);
      const [, all] = await call("GET", "/api/portfolio");
      expect(all.plans.map((x: Json) => x.id)).toEqual(expect.arrayContaining([a.id, b.id]));
      expect(all.plans.some((x: Json) => x.id === gone.id)).toBe(false);
    },

    async test_bad_json_is_400() {
      const r = await http(port, "POST", "/api/plans", { body: "{nope", headers: { "Content-Type": "application/json" } });
      expect(r.status).toBe(400);
    },

    async test_writes_need_json_content_type() {
      let [code] = await raw("POST", "/api/plans", '{"name":"x"}', { "Content-Type": "text/plain" });
      expect(code).toBe(415);
      [code] = await raw("POST", "/api/plans", '{"name":"x"}', { "Content-Type": "application/json" });
      expect(code).toBe(201);
    },

    async test_cross_site_origin_is_refused() {
      const js = { "Content-Type": "application/json" };
      for (const origin of ["http://evil.example", "null"]) {
        const [code] = await raw("POST", "/api/plans", '{"name":"x"}', { ...js, Origin: origin });
        expect(code).toBe(403);
      }
      const [code] = await raw("POST", "/api/plans", '{"name":"x"}', { ...js, Origin: `http://127.0.0.1:${port}` });
      expect(code).toBe(201);
      // Any IP passes the Host check (it can't be rebound), but a page on another address is another site.
      for (const origin of [`http://100.64.0.5:${port}`, "http://10.0.0.9"]) {
        const [c] = await raw("POST", "/api/plans", '{"name":"x"}', { ...js, Origin: origin });
        expect(c).toBe(403);
      }
      for (const [origin, host] of [[`http://localhost:${port}`, null], ["http://[::1]:9", null],
        [`http://100.64.0.5:${port}`, `100.64.0.5:${port}`]] as const) {
        const h = { ...js, Origin: origin, ...(host ? { Host: host } : {}) };
        const [c] = await raw("POST", "/api/plans", '{"name":"x"}', h);
        expect(c).toBe(201);
      }
    },

    async test_rebinding_host_is_refused() {
      const [code] = await raw("GET", "/api/export", null, { Host: `evil.example:${port}` });
      expect(code).toBe(403);
      // IP literals (loopback, a tailnet address) can't be rebound, so they are always fine.
      for (const host of [`localhost:${port}`, `[::1]:${port}`, `100.64.0.5:${port}`]) {
        const [c] = await raw("GET", "/api/health", null, { Host: host });
        expect(c).toBe(200);
      }
    },

    async test_bad_base_rev_is_400() {
      const p = await newPlan();
      for (const bad of [null, "1", 1.5, true]) {
        let [code] = await call("PUT", "/api/plans/" + p.id, { data: plan("X"), base_rev: bad });
        expect(code).toBe(400);
        [code] = await call("POST", `/api/plans/${p.id}/versions`, { note: "v", base_rev: bad });
        expect(code).toBe(400);
      }
    },

    async test_negative_content_length_is_400() {
      const reply = await rawExchange(port, "POST /api/plans HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n"
        + "Content-Length: -1\r\n\r\n");
      expect(reply.split("\r\n")[0] + " ").toContain(" 400 ");
    },

    async test_chunked_body_is_read() {
      const body = dumps({ name: "Chunked", data: plan() }), half = Math.floor(body.length / 2);
      const chunks = [body.slice(0, half), body.slice(half)].map(c => `${Buffer.byteLength(c).toString(16)}\r\n${c}\r\n`).join("");
      const reply = await rawExchange(port, "POST /api/plans HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n"
        + "Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n" + chunks + "0\r\n\r\n");
      expect(reply.split("\r\n")[0]).toMatch(/ 20[01] /);
      expect(reply).toContain('"Chunked"');
    },

    async test_oversized_chunked_body_is_too_large() {
      const chunk = "x".repeat(1 << 20), n = 26; // the server caps bodies at 25 MiB
      const reply = await rawExchange(port, "POST /api/plans HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n"
        + "Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n" + `${chunk.length.toString(16)}\r\n${chunk}\r\n`.repeat(n) + "0\r\n\r\n");
      expect(reply.split("\r\n")[0] + " ").toContain(" 400 ");
      expect(reply).toContain("Request is too large");
    },

    async test_security_headers() {
      const [code, , h] = await raw("GET", "/", null);
      expect(code).toBe(200);
      expect(h.get("X-Content-Type-Options")).toBe("nosniff");
      expect(h.get("X-Frame-Options")).toBe("DENY");
      expect(h.get("Referrer-Policy")).toBe("no-referrer");
      const csp = h.get("Content-Security-Policy")!;
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("'sha256-"); // the inline theme script must stay allowed
    },

    async test_negative_limit_is_clamped() {
      const p = await newPlan();
      for (let i = 0; i < 3; i++) await call("POST", `/api/plans/${p.id}/versions`, { note: "v" });
      const [code, vs] = await call("GET", `/api/plans/${p.id}/versions?limit=-1`);
      expect([code, vs.length]).toEqual([200, 1]);
      const [code2, ch] = await call("GET", `/api/plans/${p.id}/changes?limit=-1`);
      expect([code2, ch.length]).toEqual([200, 1]);
    },

    async test_versions_before_a_time() {
      // #378: the newest version saved before a moment, however many came after it.
      const p = await newPlan();
      const [, all] = await call("GET", `/api/plans/${p.id}/versions`);
      const first = all[all.length - 1];
      await call("POST", `/api/plans/${p.id}/versions`, { note: "later" });
      const [code, vs] = await call("GET", `/api/plans/${p.id}/versions?before_ts=${first.ts + 0.0001}&limit=1`);
      expect([code, vs.map((v: Json) => v.id)]).toEqual([200, [first.id]]);
      expect(await call("GET", `/api/plans/${p.id}/versions?before_ts=soon`)).toEqual([400, { error: "before_ts must be a number" }]);
    },

    async test_duplicate_with_null_name_gets_copy_of() {
      const p = await newPlan("Original");
      const [code, c] = await call("POST", "/api/plans", { copy_from: p.id, name: null });
      expect([code, c.name]).toEqual([201, "Copy of Original"]);
    },

    async test_put_to_missing_plan_is_404() {
      const [code] = await call("PUT", "/api/plans/nope", { data: plan(), base_rev: 1 });
      expect(code).toBe(404);
    },

    async test_view_only_put_by_stale_client() {
      const p = await newPlan();
      let [, r] = await call("PUT", "/api/plans/" + p.id, { data: plan("Theirs"), base_rev: p.rev }, "Other");
      let code: number;
      const cur = r.rev;
      const [, vs] = await call("GET", `/api/plans/${p.id}/versions`);
      const d = { ...plan("Theirs"), view: "grid" };
      d.items[0].collapsed = true;
      [code, r] = await call("PUT", "/api/plans/" + p.id, { data: d, base_rev: p.rev });
      expect([code, r.rev, r.unchanged]).toEqual([200, p.rev, true]); // stale client gets its own rev back
      expect(r).toHaveProperty("updated");
      const [, got] = await call("GET", "/api/plans/" + p.id);
      expect([got.rev, got.data.view, got.data.items[0].name, got.data.items[0].collapsed]).toEqual([cur, "grid", "Theirs", true]);
      const [, vs2] = await call("GET", `/api/plans/${p.id}/versions`);
      expect(vs2.length).toBe(vs.length);
      // Its next real save still conflicts.
      [code] = await call("PUT", "/api/plans/" + p.id, { data: plan("Mine"), base_rev: r.rev });
      expect(code).toBe(409);
    },

    async test_view_only_put_by_fresh_client_keeps_rev() {
      const p = await newPlan("Test plan");
      const [code, r] = await call("PUT", "/api/plans/" + p.id, { data: { ...plan(), tl: { open: true } }, base_rev: p.rev });
      expect([code, r.rev, r.unchanged]).toEqual([200, p.rev, true]);
      expect(r).toHaveProperty("updated");
    },

    async test_reorder_is_a_real_change() {
      const p = await newPlan();
      await call("PUT", "/api/plans/" + p.id, { data: plan("Theirs"), base_rev: p.rev }, "Other");
      const d = plan("Theirs");
      d.items.reverse();
      const [stale] = await call("PUT", "/api/plans/" + p.id, { data: d, base_rev: p.rev });
      expect(stale).toBe(409); // a reorder by a stale client is not view-only
      const [, cur] = await call("GET", "/api/plans/" + p.id);
      const [code, r] = await call("PUT", "/api/plans/" + p.id, { data: d, base_rev: cur.rev });
      expect([code, r.rev]).toEqual([200, cur.rev + 1]);
      expect(r).not.toHaveProperty("unchanged");
      const [, got] = await call("GET", "/api/plans/" + p.id);
      expect(got.data.items[0].id).toBe("t1");
    },

    async test_stale_base_rev_on_save_version_conflicts() {
      const p = await newPlan();
      await call("PUT", "/api/plans/" + p.id, { data: plan("Theirs"), base_rev: p.rev });
      let [code, r] = await call("POST", `/api/plans/${p.id}/versions`, { note: "Mine", base_rev: p.rev });
      expect([code, r.error, r.rev, r.updated_by]).toEqual([409, "conflict", p.rev + 1, "Tester"]);
      expect(r).toHaveProperty("updated");
      [code, r] = await call("POST", `/api/plans/${p.id}/versions`, { note: "Mine", base_rev: p.rev + 1 });
      expect([code, r.rev]).toEqual([200, p.rev + 2]);
    },

    async test_bad_plan_shape_is_400() {
      const bad = [{ items: null }, { items: "x" }, { items: [{ id: ["a"] }] }, { title: 5, items: [] },
        { items: [{ id: "a", deps: [{ id: "b", lag: "2" }] }] }, { releases: [{ id: {} }] }];
      for (const d of bad) {
        const [code] = await call("POST", "/api/plans", { name: "Bad", data: d });
        expect(code).toBe(400);
      }
      const p = await newPlan();
      for (const d of bad) {
        const [code] = await call("PUT", "/api/plans/" + p.id, { data: d, base_rev: p.rev });
        expect(code).toBe(400);
      }
      const [code] = await call("PUT", "/api/plans/" + p.id, { data: plan("Still saves"), base_rev: p.rev });
      expect(code).toBe(200);
    },

    async test_plan_settings_are_logged() {
      const p = await newPlan("Test plan");
      const d = { ...plan(), ticketUrl: "https://jira.example/browse/", itemIds: "key", cal: { asof: "2026-01-05" } };
      const [, r] = await call("PUT", "/api/plans/" + p.id, { data: d, base_rev: p.rev });
      const [, ch] = await call("GET", `/api/plans/${p.id}/changes?item=plan`);
      expect(ch.filter((c: Json) => c.rev === r.rev).map((c: Json) => c.field).sort())
        .toEqual(["As-of date", "Item IDs", "Ticket link address"]);
    },
  }, test);
});
