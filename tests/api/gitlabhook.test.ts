// GitLabHookTest: POST /api/integrations/gitlab/hook (#541), GitLab's webhook. No sign-in: its own token, a body cap,
// a rate limit, and a matching event pulls the plans that follow that project once, through the normal pull.
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Base, FakeGit, TOKEN } from "./fakes";
import { http, inOrder, type Json } from "./helpers";

const HOOK = "/api/integrations/gitlab/hook";
const SECRET = "hook-s3cret-541-long-enough";
const EVENT = { object_kind: "issue", project: { path_with_namespace: "acme/shop" }, object_attributes: { title: "x" } };

const hook = (port: number, body: string | Uint8Array, headers: Record<string, string> = { "X-Gitlab-Token": SECRET }) =>
  http(port, "POST", HOOK, { body, headers: { "Content-Type": "application/json", ...headers } });

describe("GitLabHookTest", () => {
  const b = new Base();
  let git: FakeGit;

  beforeAll(() => {
    git = new FakeGit();
  });

  afterAll(() => {
    git.close();
  });

  const setup = (kw: Json = {}) => b.call("PUT", "/api/integrations/gitlab",
    { enabled: true, deployment: "server", base_url: git.url, token: TOKEN, allow_http: true, allow: "acme", ...kw });

  async function planFor(scope: string): Promise<string> {
    const [, p] = await b.call("POST", "/api/plans", { name: scope, data: { title: scope, sync: { int: "gitlab", scope }, items: [] } });
    return p.id;
  }

  const lists = (project: string) => git.reqs.filter((r) => r.method === "GET" && r.path.startsWith(`/api/v4/projects/${project}/issues?`)).length;

  inOrder({
    async test_1_off_until_a_hook_token_is_set_then_never_shown() {
      let [code, j] = await setup();
      expect([code, j.has_hook]).toEqual([200, false]);
      expect((await hook(b.port, JSON.stringify(EVENT))).status).toBe(404);
      [code, j] = await setup({ hook_token: "too-short" });
      expect([code, j.error]).toEqual([400, "The webhook token must be at least 16 characters"]);
      [code, j] = await setup({ hook_token: SECRET });
      expect([code, j.has_hook]).toEqual([200, true]);
      const [, , raw] = await b.call("GET", "/api/integrations");
      expect(raw).not.toContain(SECRET);
      expect(raw).toContain('"has_hook": true');
      // A save without hook_token keeps it.
      [, j] = await setup({ interval: 0 });
      expect(j.has_hook).toBe(true);
    },

    async test_2_wrong_or_missing_token_is_401_without_a_sign_in() {
      expect((await hook(b.port, JSON.stringify(EVENT), { "X-Gitlab-Token": "nope" })).status).toBe(401);
      expect((await hook(b.port, JSON.stringify(EVENT), {})).status).toBe(401);
      // The Host and Origin gate still applies.
      expect((await hook(b.port, JSON.stringify(EVENT), { "X-Gitlab-Token": SECRET, Origin: "https://evil.example" })).status).toBe(403);
    },

    async test_3_a_body_over_the_cap_is_413() {
      const r = await hook(b.port, new Uint8Array(2 * 1024 * 1024 + 1).fill(32));
      expect(r.status).toBe(413);
    },

    async test_4_signed_form_with_a_replay_window() {
      const body = JSON.stringify({ object_kind: "note" });
      const sign = (ts: number, secret = SECRET) => ({ "webhook-id": "msg_1", "webhook-timestamp": String(ts),
        "webhook-signature": "v1,AAAA v1," + createHmac("sha256", secret).update(`msg_1.${ts}.${body}`).digest("base64") });
      const now = Math.floor(Date.now() / 1000);
      expect((await hook(b.port, body, sign(now))).status).toBe(204);
      expect((await hook(b.port, body, sign(now - 3600))).status).toBe(401);
      expect((await hook(b.port, body, sign(now, "other"))).status).toBe(401);
    },

    async test_5_an_event_pulls_each_matching_plan_once() {
      await planFor("acme/shop");
      await planFor("acme/other");
      git.reqs.length = 0;
      // Another project's event in the same burst pulls nothing.
      expect((await hook(b.port, JSON.stringify({ ...EVENT, project: { path_with_namespace: "acme/elsewhere" } }))).status).toBe(204);
      for (let i = 0; i < 3; i++) expect((await hook(b.port, JSON.stringify(EVENT))).status).toBe(204);
      // A burst becomes one pull after the server's 2 s debounce: real time, since the server runs as its own process.
      const until = Date.now() + 10_000;
      while (!lists("acme%2Fshop") && Date.now() < until) await Bun.sleep(100);
      await Bun.sleep(2500);
      expect([lists("acme%2Fshop"), git.reqs.filter((r) => /acme%2F(other|elsewhere)/.test(r.path)).length]).toEqual([1, 0]);
    },

    async test_6_clearing_the_token_turns_the_hook_off() {
      const [, j] = await setup({ hook_token: "" });
      expect(j.has_hook).toBe(false);
      expect((await hook(b.port, JSON.stringify(EVENT))).status).toBe(404);
    },
  }, test);
});

describe("GitLabHookRateTest", () => {
  const b = new Base();

  test("a flood of bad calls is limited per address and never blocks GitLab's own", async () => {
    const [code] = await b.call("PUT", "/api/integrations/gitlab", { deployment: "server", base_url: "https://gl.example", hook_token: SECRET });
    expect(code).toBe(200);
    // A properly signed GitLab gets every try back, so it is never throttled.
    const body = "{}", ts = String(Math.floor(Date.now() / 1000));
    const sig = { "webhook-id": "m", "webhook-timestamp": ts, "webhook-signature": "v1," + createHmac("sha256", SECRET).update(`m.${ts}.${body}`).digest("base64") };
    const signedRun: number[] = [];
    for (let i = 0; i < 15; i++) signedRun.push((await hook(b.port, body, sig)).status);
    expect(signedRun).toEqual(Array(15).fill(204));
    const got: number[] = [];
    for (let i = 0; i < 30; i++) got.push((await hook(b.port, "{}", { "X-Gitlab-Token": "nope" })).status);
    expect(got.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(got).toContain(429);
    expect((await hook(b.port, "{}")).status).toBe(204);
  });
});

describe("GitLabHookOffTest", () => {
  const b = new Base({ args: [] });

  test("with integrations off the hook is 404", async () => {
    expect((await hook(b.port, JSON.stringify(EVENT))).status).toBe(404);
  });
});
