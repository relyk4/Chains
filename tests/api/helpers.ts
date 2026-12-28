// Shared plumbing for the API contract suite: black-box HTTP against the server run as a subprocess, from source with
// bun (or $BUN) by default, or PLANNER_SERVER_CMD (for example dist/relyk-chains-linux-x64).
import { mkdtempSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, setDefaultTimeout } from "bun:test";
export { today } from "../../shared/dates";

setDefaultTimeout(30_000);

const ROOT = dirname(dirname(import.meta.dir));
/** The test process's time zone (UTC under `bun test` unless TZ is set). Every server runs in it too, so the tests'
 * today() and the server's "today" (and its backup file names, which follow the machine's zone) are the same day at
 * any hour (#574). A test's own env can still name another zone. */
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const TLS_DIR = join(ROOT, "tests", "tls");

/** Shell-style split of PLANNER_SERVER_CMD: whitespace separates, single and double quotes group. */
function shellSplit(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) out.push(m[1] ?? m[2] ?? m[3]!);
  return out;
}

function serverCmd(): string[] {
  const cmd = process.env.PLANNER_SERVER_CMD;
  return cmd ? shellSplit(cmd) : [process.env.BUN || process.execPath, "run", "server/main.ts"];
}

export function tempDir(prefix = "planner-test-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export function freePort(): number {
  const s = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = s.port;
  s.stop(true);
  return port;
}

/** json.dumps with its default separators and ensure_ascii, so stored blobs and request bodies are byte-identical. */
export function dumps(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") return JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  if (typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(dumps).join(", ") + "]";
  return "{" + Object.entries(v).map(([k, x]) => dumps(k) + ": " + dumps(x)).join(", ") + "}";
}

export type Json = any;

export interface Server { proc: Bun.Subprocess<"ignore", "pipe", "pipe">; port: number }

/** Whether proc printed its "running at http://…:<port>" line (written once it holds the port, even with PLANNER_QUIET)
 * before it exited or timeout passed. Keeps draining stdout afterwards so the pipe never fills. */
async function announced(proc: Server["proc"], port: number, timeout = 20_000): Promise<boolean> {
  const want = new RegExp(`running at http://\\S+:${port}\\b`), dec = new TextDecoder();
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const timer = setTimeout(() => resolve(false), timeout);
  void (async () => {
    let seen = "", found = false;
    for await (const chunk of proc.stdout) {
      if (found) continue;
      seen += dec.decode(chunk, { stream: true });
      if (want.test(seen)) { found = true; resolve(true); }
    }
    resolve(false);
  })().catch(() => resolve(false));
  const ok = await promise;
  clearTimeout(timer);
  return ok;
}

/** Start the server on a free port with its own data folder. env adds variables. freePort() releases the port before the
 * server binds it, so under `bun test --parallel` another test can take it first: then try again on a fresh one. The
 * server's own startup line, not a health reply (another test's server could give that), says it is ours and ready. */
export async function startServer(data: string, args: string[] = [], env: Record<string, string> = {}): Promise<Server> {
  for (let attempt = 0; ; attempt++) {
    const port = freePort();
    const proc = Bun.spawn([...serverCmd(), "--port", String(port), "--data", data, ...args], {
      cwd: ROOT, env: { ...process.env, TZ: ZONE, PLANNER_QUIET: "1", ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (await announced(proc, port)) return { proc, port };
    proc.kill();
    const err = await new Response(proc.stderr).text();
    if (attempt < 4 && err.includes("EADDRINUSE")) continue;
    throw new Error("server did not start: " + err);
  }
}

export async function stopServer(s: Server): Promise<void> {
  s.proc.kill("SIGTERM");
  await s.proc.exited;
}

/** Run the server to completion (for start-up refusals): exit code and stderr. Throws if it is still running at timeout. */
export async function runServer(args: string[], env: Record<string, string> = {}, timeout = 10_000): Promise<{ code: number; stderr: string }> {
  const proc = Bun.spawn([...serverCmd(), ...args], {
    cwd: ROOT, env: { ...process.env, TZ: ZONE, ...env }, stdin: "ignore", stdout: "ignore", stderr: "pipe", timeout,
  });
  const stderr = await new Response(proc.stderr).text();
  await proc.exited;
  if (proc.signalCode !== null || proc.exitCode === null) {
    throw new Error(`server still running after ${timeout} ms (killed by ${proc.signalCode}): ${args.join(" ")}\n${stderr}`);
  }
  return { code: proc.exitCode, stderr };
}

interface Reply { status: number; body: Json; raw: Uint8Array; headers: Headers }

/** One HTTP request with these headers (and no X-User unless given). JSON replies are parsed; others come back raw. */
export async function http(port: number, method: string, path: string, opts: { body?: string | Uint8Array | null; headers?: Record<string, string>; timeout?: number } = {}): Promise<Reply> {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, {
    method, headers: opts.headers ?? {}, body: opts.body ?? null, signal: AbortSignal.timeout(opts.timeout ?? 5000),
  });
  const raw = new Uint8Array(await r.arrayBuffer());
  let body: Json = raw;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    // not JSON: the raw bytes
  }
  return { status: r.status, body, raw, headers: r.headers };
}

/** (status, JSON reply) with exactly the given headers besides Content-Type. */
export async function request(port: number, method: string, path: string, body?: Json, headers: Record<string, string> = {}): Promise<[number, Json]> {
  const r = await http(port, method, path, { body: body !== undefined ? dumps(body) : null, headers: { "Content-Type": "application/json", ...headers } });
  return [r.status, r.body];
}

/** A request as user "Tester" (X-User), failing on an error status. */
export async function api(port: number, method: string, path: string, body?: Json): Promise<Json> {
  const [code, r] = await request(port, method, path, body, { "X-User": "Tester" });
  if (code >= 400) throw new Error(`${method} ${path}: ${code} ${dumps(r)}`);
  return r;
}

/** Send bytes on a fresh connection and return the first chunk of the reply. */
export function rawExchange(port: number, bytes: string): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const s = connect(port, "127.0.0.1", () => s.write(bytes));
  s.setTimeout(5000, () => { s.destroy(); reject(new Error("timeout")); });
  s.once("data", (d) => { s.destroy(); resolve(d.toString("latin1")); });
  s.once("error", reject);
  return promise;
}

export function plan(name = "Obj", status = "todo"): Json {
  return {
    title: "Test plan",
    releases: [],
    items: [
      { id: "o1", type: "obj", parent: null, name, deps: [] },
      { id: "f1", type: "feat", parent: "o1", name: "Feature", deps: [] },
      { id: "t1", type: "task", parent: "f1", name: "Task", status, deps: [] },
    ],
  };
}

/** One request to the MCP endpoint with an access token, as a 2025-11-25 client (the simplest): the JSON-RPC reply. */
export async function mcpRpc(port: number, token: string, method: string, params: Json = {}): Promise<Json> {
  const r = await http(port, "POST", "/ext/mcp", {
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25", Authorization: `Bearer ${token}` },
  });
  expect(r.status).toBe(200);
  return r.body;
}

/** A tool's answer: its structured content, with isError; fails on a protocol error. */
export async function mcpTool(port: number, token: string, name: string, args: Json = {}): Promise<Json> {
  const r = await mcpRpc(port, token, "tools/call", { name, arguments: args });
  expect(r.error).toBeUndefined();
  return { ...r.result.structuredContent, isError: r.result.isError };
}

/** The MCP endpoint as demoServer()'s people: signIn() turns access tokens on and gives each of `people` one, named AI. */
export function mcpClient(d: ReturnType<typeof demoServer>) {
  const tok: Record<string, string> = {};
  const rpc = (who: string, method: string, params?: Json) => mcpRpc(d.port, tok[who]!, method, params);
  return {
    rpc,
    async signIn(...people: string[]) {
      await d.as(ADA, "PATCH", "/api/modules/tokens", { on: true });
      for (const who of people) tok[who] = (await d.as(who, "POST", "/api/tokens", { name: "AI", expires: null })).token;
    },
    tools: async (who: string) => (await rpc(who, "tools/list")).result.tools as Json[],
    tool: (who: string, name: string, args?: Json) => mcpTool(d.port, tok[who]!, name, args),
  };
}

/** Tests in a group share one server's state, and the contract was written for running them in name order: keep it. */
export function inOrder(cases: Record<string, () => Promise<void>>, register: (name: string, fn: () => Promise<void>) => void): void {
  for (const name of Object.keys(cases).sort()) register(name, cases[name]!);
}

/** The demo sign-in's sample people (--demo-users), by login. */
export const ADA = "ada@demo.example", PAT = "pat@demo.example", MO = "mo@demo.example", SAM = "sam@demo.example", NIA = "new@demo.example";

/**
 * One server with --demo-users and its own data folder for the calling describe(): started in beforeAll, stopped in
 * afterAll. call() sends a request as a sample person; as() also fails on an error status; seq() is the change counter.
 */
export function demoServer() {
  let tmp: string;
  let srv: Server;
  const d = {
    port: 0,
    call: (who: string, method: string, path: string, body?: Json) => request(d.port, method, path, body, { "X-Demo-User": who }),
    async as(who: string, method: string, path: string, body?: Json): Promise<Json> {
      const [code, r] = await d.call(who, method, path, body);
      expect([code < 300, r]).toEqual([true, r]);
      return r;
    },
    seq: async () => (await d.as(ADA, "GET", "/api/team/changes")).seq as number,
  };
  beforeAll(async () => {
    tmp = tempDir();
    srv = await startServer(tmp, ["--demo-users"]);
    d.port = srv.port;
  });
  afterAll(async () => {
    await stopServer(srv);
    removeDir(tmp);
  });
  return d;
}
