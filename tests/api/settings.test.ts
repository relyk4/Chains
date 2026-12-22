// OffTest, DeploymentTest and CloudTest: integration settings, Cloud vs Data Center, and Jira Cloud over https.
import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Base, linkedPlan } from "./fakes";
import { dumps, inOrder, TLS_DIR, type Json } from "./helpers";

describe("OffTest", () => {
  const b = new Base();

  inOrder({
    async test_off_keeps_every_value_and_makes_no_calls() {
      const on = await b.setupJira({ can_write: true, interval: 15, insecure: true, epic_field: "customfield_10014" });
      const pid = await b.newPlan(linkedPlan("off = 1"));
      expect((await b.call("POST", `/api/plans/${pid}/sync`))[0]).toBe(200);
      b.fake.reqs.length = 0;
      const [code, off] = await b.call("PUT", "/api/integrations/jira", { enabled: false });
      expect([code, off]).toEqual([200, off]);
      const keep = (j: Json) => Object.fromEntries(Object.entries(j).filter(([k]) => !["enabled", "updated", "updated_by"].includes(k)));
      expect(keep(off)).toEqual(keep(on));
      expect(off.has_token).toBe(true);
      // Off: no sync, send or test goes out; a cached pull stays readable.
      expect((await b.call("POST", `/api/plans/${pid}/sync`))[0]).toBe(502);
      expect((await b.call("POST", `/api/plans/${pid}/push`, { changes: [{ item_id: "t1", status: "done" }] }))[0]).toBe(409);
      const [testCode, j] = await b.call("POST", "/api/integrations/jira/test");
      expect(testCode).toBe(409);
      expect(j.error).toContain("Turn Jira on first");
      expect((await b.call("GET", `/api/plans/${pid}/sync`))[1].records).not.toBeNull();
      expect(b.fake.reqs).toEqual([]);
      // On again: the same settings and token, and calls work.
      const [, back] = await b.call("PUT", "/api/integrations/jira", { enabled: true });
      expect(keep(back)).toEqual(keep(on));
      expect((await b.call("POST", "/api/integrations/jira/test"))[1].ok).toBe(true);
    },

    async test_test_connection_needs_the_admin_token() {
      // #668: a test calls Jira with the saved token, so without the admin token it is refused and nothing goes out.
      for (const tok of ["", "wrong-token"]) {
        expect(await b.call("POST", "/api/integrations/jira/test", {}, { "X-Admin-Token": tok }))
          .toEqual([403, { error: "Changing integrations needs the admin token", admin: true }, expect.anything()]);
      }
      expect(b.fake.reqs).toEqual([]);
      expect((await b.call("POST", "/api/integrations/jira/test"))[1].ok).toBe(true);
    },
  }, test);
});

describe("DeploymentTest", () => {
  const b = new Base();

  inOrder({
    async test_deployment_is_kept_and_guessed_for_older_settings() {
      await b.setupJira();
      const con = new Database(join(b.tmp, "planner.db"));
      try {
        for (const [base, want] of [["", "cloud"], ["https://acme.atlassian.net", "cloud"], ["https://jira.example.mil", "server"]]) {
          con.run("UPDATE integrations SET cfg=? WHERE id='jira'", [dumps({ base_url: base })]);
          const j = (await b.call("GET", "/api/integrations"))[1].items[0];
          expect([base, j.deployment, j.deployments[0]]).toEqual([base, want, ["cloud", "Cloud"]]);
        }
      } finally {
        con.close();
      }
    },

    async test_cloud_refuses_on_premises_options_but_keeps_them_for_switching_back() {
      await b.setupJira({ insecure: true, ca_file: join(TLS_DIR, "ca.pem") });
      for (const bad of [{ deployment: "cloud", insecure: true }, { deployment: "cloud", allow_http: true },
        { deployment: "cloud", ca_file: join(TLS_DIR, "ca.pem") }]) {
        const [code, j] = await b.call("PUT", "/api/integrations/jira", bad);
        expect([bad, code]).toEqual([bad, 400]);
        expect(j.error).toContain("only for Data Center/Server");
      }
      // The stored allow_http doesn't carry over: the fake's http:// address is refused for Cloud.
      let [code, j] = await b.call("PUT", "/api/integrations/jira", { deployment: "cloud", email: "pm@example.mil" });
      expect(code).toBe(400);
      expect(j.error).toContain("https://");
      [code, j] = await b.call("PUT", "/api/integrations/jira", { deployment: "cloud", base_url: "https://acme.atlassian.net",
        email: "pm@example.mil" });
      expect([code, j.deployment, j.insecure, j.allow_http, j]).toEqual([200, "cloud", true, true, j]);
      [code, j] = await b.call("PUT", "/api/integrations/jira", { deployment: "cloud", email: "" });
      expect(code).toBe(400);
      expect(j.error).toContain("email");
      j = await b.setupJira();
      expect([j.deployment, j.insecure, j.email]).toEqual(["server", true, "pm@example.mil"]);
    },
  }, test);
});

describe("CloudTest", () => {
  // Jira Cloud against a fake on https, trusted through SSL_CERT_FILE like any system CA.
  const b = new Base({ tls: true, env: () => ({ SSL_CERT_FILE: join(TLS_DIR, "ca.pem") }) });

  inOrder({
    async test_cloud_sends_basic_auth_and_pages_v3() {
      let j = await b.setupJira({ deployment: "cloud", email: "pm@example.mil", allow_http: false });
      expect(j.deployment).toBe("cloud");
      let code: number;
      [code, j] = await b.call("POST", "/api/integrations/jira/test");
      expect([code, j.ok, j]).toEqual([200, true, j]);
      expect(b.fake.reqs.at(-1)!.headers.get("authorization")!.startsWith("Basic ")).toBe(true);
      expect(b.fake.reqs.at(-1)!.path).toBe("/rest/api/3/myself");
      const pid = await b.newPlan(linkedPlan("project = PLAT"));
      b.fake.reqs.length = 0;
      [code, j] = await b.call("POST", `/api/plans/${pid}/sync`);
      expect([code, j]).toEqual([200, j]);
      expect(b.fake.reqs.length).toBe(3); // five issues, two a page
      expect(b.fake.reqs.every((r) => r.path.includes("/rest/api/3/search/jql"))).toBe(true);
    },
  }, test);
});
