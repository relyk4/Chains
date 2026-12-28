// Request checks in server/http.ts that a client can trip (unknown methods, writes to static paths, bad or oversized
// bodies) and the plan endpoints the History panel pages through: one version, changes?before, copy_from.
import { connect } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { api, dumps, http, plan, rawExchange, removeDir, request, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

/** Status and JSON body of a raw HTTP/1.1 reply (the server always answers these with Content-Length). */
function parse(reply: string): [number, Json] {
  const [head, body = ""] = reply.split("\r\n\r\n");
  const status = Number(head!.split(" ")[1]);
  return [status, body ? JSON.parse(body) : null];
}

const JSON_HEAD = "Host: 127.0.0.1\r\nContent-Type: application/json\r\nX-User: Tester\r\nConnection: close\r\n";

describe("TransportTest", () => {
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

  const post = (path: string, body: string | Uint8Array) =>
    http(port, "POST", path, { body, headers: { "Content-Type": "application/json", "X-User": "Tester" } });

  test("an unknown method is 501 with http.server's HTML page, and HEAD gets no body", async () => {
    const r = await http(port, "OPTIONS", "/api/plans");
    expect(r.status).toBe(501);
    expect(r.headers.get("content-type")).toBe("text/html;charset=utf-8");
    expect(new TextDecoder().decode(r.raw)).toContain("Unsupported method (&#x27;OPTIONS&#x27;).");
    const h = await http(port, "HEAD", "/");
    expect(h.status).toBe(501);
    expect(h.raw.length).toBe(0);
  });

  test("a write to a static path is 405", async () => {
    for (const m of ["POST", "PUT", "DELETE"]) {
      const r = await http(port, m, "/index.html", { body: "{}", headers: { "Content-Type": "application/json" } });
      expect(r.status).toBe(405);
      expect(r.body).toEqual({ error: "Method not allowed" });
    }
  });

  test("a Content-Length that isn't a whole number is refused", async () => {
    // Bun's HTTP parser refuses every one of these itself with a bare 400 and no body, before readBody() runs, which
    // is why readBody() has no check of its own.
    for (const cl of ["abc", "1.5", "-1", "+5", "0x10", "1e3", "1_0", "2, 2", "99999999999999999999"]) {
      expect(parse(await rawExchange(port, `POST /api/plans HTTP/1.1\r\n${JSON_HEAD}Content-Length: ${cl}\r\n\r\n`))).toEqual([400, null]);
    }
  });

  test("a body over 25 MB is refused from its Content-Length, before it is read", async () => {
    const [code, body] = parse(await rawExchange(port, `POST /api/plans HTTP/1.1\r\n${JSON_HEAD}Content-Length: ${25 * 1024 * 1024 + 1}\r\n\r\n{}`));
    expect(code).toBe(400);
    expect(body).toEqual({ error: "Request is too large" });
  });

  // Closing with a body still arriving resets the connection, which throws the reply away before the client reads it.
  for (const [how, head, wrap] of [
    ["with a Content-Length", `Content-Length: ${26 << 20}`, (s: string) => s],
    ["chunked", "Transfer-Encoding: chunked", (s: string) => `${s.length.toString(16)}\r\n${s}\r\n`],
  ] as const) {
    for (const [what, path, code, error] of [["too large", "/api/plans", 400, "Request is too large"], ["to nowhere", "/ext/nope", 404, "Not found"]] as const) {
      test(`a client that sends its whole body before reading gets the refusal: ${what}, ${how}`, async () => {
        const mb = wrap("x".repeat(1 << 20)), { promise, resolve, reject } = Promise.withResolvers<string>();
        const s = connect(port, "127.0.0.1");
        s.pause(); s.on("error", reject); s.once("data", d => { s.destroy(); resolve(d.toString("latin1")) });
        s.write(`POST ${path} HTTP/1.1\r\n${JSON_HEAD}${head}\r\n\r\n`);
        for (let i = 0; i < 26; i++) await new Promise<void>((ok, no) => { s.write(mb, e => { if (e) no(e); else ok() }) }).catch(reject);
        await Bun.sleep(50);
        if (head.startsWith("T")) s.write("0\r\n\r\n");
        s.resume();
        expect(parse(await promise)).toEqual([code, { error }]);
      });
    }
  }

  test("a body that is valid JSON but not an object is 400", async () => {
    for (const b of ["[]", "1", '"x"', "null"]) {
      const r = await post("/api/plans", b);
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ error: "Body must be a JSON object" });
    }
  });

  test("a body that isn't UTF-8 is 400 and creates nothing", async () => {
    const before = (await api(port, "GET", "/api/plans")).length;
    const r = await post("/api/plans", new Uint8Array([0x7b, 0x22, 0x6e, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]));
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ error: "'utf-8' codec can't decode byte 0xff in position 6: invalid start byte" });
    expect((await api(port, "GET", "/api/plans")).length).toBe(before);
  });

  test("one version comes back whole with its plan data; an unknown one is 404", async () => {
    const p = await api(port, "POST", "/api/plans", { name: "Versions", data: plan("First") });
    await api(port, "POST", `/api/plans/${p.id}/versions`, { note: "kept" });
    const [v] = await api(port, "GET", `/api/plans/${p.id}/versions`);
    const one = await api(port, "GET", `/api/plans/${p.id}/versions/${v.id}`);
    expect(one).toMatchObject({ id: v.id, rev: v.rev, ts: v.ts, user: v.user, note: "kept", nchanges: v.nchanges });
    expect(one.created).toBeUndefined();
    expect(one.data.items[0].name).toBe("First");
    expect(await request(port, "GET", `/api/plans/${p.id}/versions/999999`, undefined, { "X-User": "Tester" }))
      .toEqual([404, { error: "Version not found" }]);
  });

  test("changes?before pages back through the log, newest first", async () => {
    const p = await api(port, "POST", "/api/plans", { name: "Paging", data: plan("A") });
    let { rev } = p;
    for (const name of ["B", "C", "D"]) ({ rev } = await api(port, "PUT", `/api/plans/${p.id}`, { data: plan(name), base_rev: rev }));
    const all: Json[] = await api(port, "GET", `/api/plans/${p.id}/changes`);
    expect(all.length).toBeGreaterThanOrEqual(3);
    const ids = all.map(c => c.id);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    const page = await api(port, "GET", `/api/plans/${p.id}/changes?before=${ids[1]}`);
    expect(page.map((c: Json) => c.id)).toEqual(ids.slice(2));
    const two = await api(port, "GET", `/api/plans/${p.id}/changes?before=${ids[0]}&limit=1`);
    expect(two.map((c: Json) => c.id)).toEqual([ids[1]]);
  });

  test("copying a plan that doesn't exist is 404 and creates nothing", async () => {
    const before = (await api(port, "GET", "/api/plans")).length;
    const r = await post("/api/plans", dumps({ copy_from: "nope" }));
    expect([r.status, r.body]).toEqual([404, { error: "Plan to copy not found" }]);
    expect((await api(port, "GET", "/api/plans")).length).toBe(before);
  });
});
