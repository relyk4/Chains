// WebhookTest (#415): chat and webhook posts against a fake receiver: the admin's address (a secret, never echoed),
// the test message, a plan's changes posted after a save, and a failing receiver named only by its host.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { unposted } from "../../server/integrations/webhook";
import { ARGS, Base } from "./fakes";
import { ADA, inOrder, plan, type Json } from "./helpers";

const SECRET = "T000/B000/secret-xyz";

describe("WebhookTest", () => {
  // Signed in (demo) as an admin, so a plan can be restricted.
  const b = new Base({ args: [...ARGS, "--demo-users"], headers: { "X-Demo-User": ADA } });
  const got: Json[] = [];
  let fake: ReturnType<typeof Bun.serve>, status = 200;
  beforeAll(() => {
    fake = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(r) { got.push(await r.json() as Json); return new Response("ok", { status }) } });
  });
  afterAll(() => fake.stop(true));
  const url = () => `http://127.0.0.1:${fake.port}/services/${SECRET}`;
  const until = async (n: number) => { for (let i = 0; i < 250 && got.length < n; i++) await Bun.sleep(20); return got };

  inOrder({
    async test_1_the_admin_sets_the_address_and_it_is_never_echoed() {
      const [, g] = await b.call("GET", "/api/integrations");
      expect(g.webhook).toEqual({ enabled: false, allow_http: false, host: "" });
      expect((await b.call("PUT", "/api/integrations/webhook", { url: url() }, { "X-Admin-Token": "" }))[0]).toBe(403);
      expect(await b.call("PUT", "/api/integrations/webhook", { enabled: true })).toEqual([400, { error: "Enter the webhook address before turning posts on", field: "url" }, expect.anything()]);
      expect((await b.call("PUT", "/api/integrations/webhook", { url: "ftp://x/y" }))[0]).toBe(400);
      expect((await b.call("PUT", "/api/integrations/webhook", { enabled: true, url: url() }))[1].error).toContain("Only https://");
      const [c, r, raw] = await b.call("PUT", "/api/integrations/webhook", { enabled: true, url: url(), allow_http: true });
      expect([c, r]).toEqual([200, { enabled: true, allow_http: true, host: `127.0.0.1:${fake.port}` }]);
      expect(raw + (await b.call("GET", "/api/integrations"))[2]).not.toContain(SECRET);
    },

    async test_2_a_test_message_and_a_saved_change_are_posted() {
      const [, t] = await b.call("POST", "/api/integrations/webhook/test");
      expect([t.ok, got[0]!.event, got[0]!.text]).toEqual([true, "test", expect.stringContaining("Relyk Chains can post here")]);
      // A restricted plan is never posted: its change would come first, so the next post shows it didn't.
      const [, q] = await b.call("POST", "/api/plans", { name: "Hidden", data: plan() });
      await b.call("PUT", `/api/plans/${q.id}/access`, { restricted: true, grants: [] });
      const [, qc] = await b.call("GET", `/api/plans/${q.id}`);
      qc.data.items[2].status = "done";
      await b.call("PUT", `/api/plans/${q.id}`, { data: qc.data, base_rev: qc.rev });
      const [, p] = await b.call("POST", "/api/plans", { name: "Launch & <Go>", data: plan() });
      const [, cur] = await b.call("GET", `/api/plans/${p.id}`);
      cur.data.items[2].status = "done";
      await b.call("PUT", `/api/plans/${p.id}`, { data: cur.data, base_rev: cur.rev });
      const m = (await until(2))[1]!;
      expect([got.length, m.event, m.plan]).toEqual([2, "plan_changed", { id: p.id, name: "Launch & <Go>" }]);
      expect(m.text).toContain("changed Launch &amp; &lt;Go&gt;\n• Task: Status: Not started → Done");
    },

    async test_3_a_failing_receiver_is_named_by_host_only() {
      status = 500;
      const [, t] = await b.call("POST", "/api/integrations/webhook/test");
      expect(t).toEqual({ ok: false, message: `127.0.0.1 answered 500` });
      status = 200;
      expect((await b.call("PUT", "/api/integrations/webhook", { enabled: false }))[1].host).toBe(`127.0.0.1:${fake.port}`);
      expect((await b.call("POST", "/api/integrations/webhook/test"))[1].ok).toBe(false);
    },
  }, test);
});

test("what_changed_while_a_plan_was_restricted_is_never_posted (#935)", () => {
  const con = new Database(":memory:");
  con.run("CREATE TABLE plans(id TEXT, rev INTEGER)");
  con.run("CREATE TABLE changes(id INTEGER PRIMARY KEY, plan_id TEXT, rev INTEGER, user TEXT, item_id TEXT, item_type TEXT, item_name TEXT, field TEXT, old TEXT, new TEXT)");
  con.run("INSERT INTO plans VALUES('p', 4)");
  const log = (rev: number, type: string, field: string, now: string) => con.query("INSERT INTO changes(plan_id, rev, user, item_id, item_type, item_name, field, old, new) VALUES('p', ?, 'Mo', 't1', ?, 'x', ?, 'before', ?)").run(rev, type, field, now);
  log(1, "task", "Name", "posted");
  log(2, "task", "Name", "waiting");
  const names = (last?: number) => unposted(con, "p", last).map(r => r.new);
  expect(names(1)).toEqual(["waiting"]);
  log(2, "plan", "Access", "Restricted");
  log(3, "task", "Name", "secret");
  log(3, "plan", "Access", "Open to everyone");
  log(4, "task", "Name", "public");
  expect([names(1), names(5), names()]).toEqual([["Open to everyone", "public"], ["public"], ["public"]]);
  // Nor the value it had then; from the next change on, both.
  log(5, "task", "Name", "later");
  expect(unposted(con, "p", 1).map(r => r.old)).toEqual(["before", null, "before"]);
  expect(unposted(con, "p", 6).map(r => r.old)).toEqual(["before"]);
});
