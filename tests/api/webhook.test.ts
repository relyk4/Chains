// WebhookTest (#415): chat and webhook posts against a fake receiver: the admin's address (a secret, never echoed),
// the test message, a plan's changes posted after a save, and a failing receiver named only by its host.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Base } from "./fakes";
import { inOrder, plan, type Json } from "./helpers";

const SECRET = "T000/B000/secret-xyz";

describe("WebhookTest", () => {
  const b = new Base();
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
      expect(g.webhook).toEqual({ enabled: false, allow_http: false, ca_file: "", host: "" });
      expect((await b.call("PUT", "/api/integrations/webhook", { url: url() }, { "X-Admin-Token": "" }))[0]).toBe(403);
      expect(await b.call("PUT", "/api/integrations/webhook", { enabled: true })).toEqual([400, { error: "Enter the webhook address before turning posts on" }, expect.anything()]);
      expect((await b.call("PUT", "/api/integrations/webhook", { url: "ftp://x/y" }))[0]).toBe(400);
      expect((await b.call("PUT", "/api/integrations/webhook", { enabled: true, url: url() }))[1].error).toContain("Only https://");
      const [c, r, raw] = await b.call("PUT", "/api/integrations/webhook", { enabled: true, url: url(), allow_http: true });
      expect([c, r]).toEqual([200, { enabled: true, allow_http: true, ca_file: "", host: `127.0.0.1:${fake.port}` }]);
      expect(raw + (await b.call("GET", "/api/integrations"))[2]).not.toContain(SECRET);
    },

    async test_2_a_test_message_and_a_saved_change_are_posted() {
      const [, t] = await b.call("POST", "/api/integrations/webhook/test");
      expect([t.ok, got[0]!.event, got[0]!.text]).toEqual([true, "test", expect.stringContaining("Relyk Chains can post here")]);
      const [, p] = await b.call("POST", "/api/plans", { name: "Launch", data: plan() });
      const [, cur] = await b.call("GET", `/api/plans/${p.id}`);
      cur.data.items[2].status = "done";
      await b.call("PUT", `/api/plans/${p.id}`, { data: cur.data, base_rev: cur.rev });
      const m = (await until(2))[1]!;
      expect([m.event, m.plan, m.by]).toEqual(["plan_changed", { id: p.id, name: "Launch" }, "Tester"]);
      expect(m.text).toContain("Task: Status: Not started → Done");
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
