import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CFG } from "../config";
import { closeDb, initDb, setSecretToken, tx } from "../db";
import { intPull } from "./sync";

// A tracker that answers an error status and then never stops sending the body, or sends a huge one.
const enc = new TextEncoder();
let mode: "endless" | "huge" = "endless";
const tracker = Bun.serve({
  port: 0,
  fetch() {
    if (mode === "huge") return new Response(new Uint8Array(64 << 20).fill(120), { status: 500 });
    const body = new ReadableStream({
      pull(c) {
        c.enqueue(enc.encode("x".repeat(1000)));
      },
    });
    return new Response(body, { status: 500 });
  },
});

const data = mkdtempSync(join(tmpdir(), "planner-pull-"));
beforeAll(() => {
  Object.assign(CFG, { data, integrations: true, pull_timeout: 5 });
  initDb();
  tx(con => con.query("INSERT INTO integrations(id,enabled,cfg) VALUES('jira',1,?)").run(JSON.stringify({
    deployment: "server", base_url: `http://127.0.0.1:${tracker.port}`, allow_http: true, allow: "P" })));
  setSecretToken("jira", "T");
}, 60_000);
afterAll(() => {
  void tracker.stop(true);
  closeDb();
  rmSync(data, { recursive: true, force: true });
});

for (const m of ["endless", "huge"] as const) {
  test(`an error reply with a ${m} body ends the pull with the status, and frees its slot`, async () => {
    mode = m;
    const t = performance.now();
    const err = await intPull("jira", "", false).catch(e => e as Error);
    expect(performance.now() - t).toBeLessThan(3000);
    expect(String(err)).toContain("answered 500");
    expect(String(err).length).toBeLessThan(4300);
    // A second pull would get "running" if the first had left its (kind, scope) marked.
    expect(await intPull("jira", "", false).catch(e => (e as Error).message)).not.toBe("running");
  }, 60_000);
}
