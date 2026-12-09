// FilesTest: files attached to plan items (#417): kept apart from the plan (no rev), size caps, served only as a
// download, and gated by per-plan access like everything else under a plan.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ADA, http, inOrder, MO, NIA, plan, removeDir, request, SAM, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

// Tiny caps (attachments.ts reads these), so reaching one takes bytes, not megabytes.
const ENV = { PLANNER_TEST_FILE_MAX: "64", PLANNER_TEST_PLAN_FILES_MAX: "200" };

const b64 = (s: string | Uint8Array) => Buffer.from(s).toString("base64");

describe("FilesTest", () => {
  const d = { port: 0 };
  let tmp = "", srv: Server;
  beforeAll(async () => { tmp = tempDir(); srv = await startServer(tmp, ["--demo-users"], ENV); d.port = srv.port });
  afterAll(async () => { await stopServer(srv); removeDir(tmp) });
  const call = (who: string, method: string, path: string, body?: Json) => request(d.port, method, path, body, { "X-Demo-User": who });
  const as = async (who: string, method: string, path: string, body?: Json): Promise<Json> => { const [c, r] = await call(who, method, path, body); expect([c < 300, r]).toEqual([true, r]); return r };
  const id: Record<string, number> = {};
  let pid = "", rev = 0, fid = 0;
  const list = (item = "t1") => `/api/plans/${pid}/items/${item}/files`;

  inOrder({
    async test_1_upload_list_and_download_without_a_plan_rev() {
      const p = await as(MO, "POST", "/api/plans", { name: "Filed", data: plan() });
      pid = p.id; rev = p.rev;
      expect(await as(SAM, "GET", list())).toMatchObject({ files: [], used: 0, cap: 200, max: 64 });
      const [code, f] = await call(MO, "POST", list(), { name: "C:\\temp\\Spec <v2> é.html", data: b64("<script>alert(1)</script>") });
      expect(code).toBe(201);
      fid = f.id;
      expect(f).toMatchObject({ item: "t1", name: "Spec <v2> é.html", size: 25, by_name: "Mo Member" });
      expect((await as(SAM, "GET", list())).files.map((x: Json) => x.name)).toEqual(["Spec <v2> é.html"]);
      const r = await http(d.port, "GET", `/api/plans/${pid}/files/${fid}`, { headers: { "X-Demo-User": SAM } });
      expect([r.status, new TextDecoder().decode(r.raw)]).toEqual([200, "<script>alert(1)</script>"]);
      expect([r.headers.get("content-type"), r.headers.get("x-content-type-options")]).toEqual(["application/octet-stream", "nosniff"]);
      expect(r.headers.get("content-disposition")).toBe("attachment; filename=\"Spec <v2> _.html\"; filename*=UTF-8''Spec%20%3Cv2%3E%20%C3%A9.html");
      // Not plan data: no new rev.
      expect((await as(MO, "GET", `/api/plans/${pid}`)).rev).toBe(rev);
    },

    async test_2_bad_uploads_and_caps() {
      // Names are unit-tested in server/attachments.test.ts; one row shows the API refuses a bad one.
      for (const [item, body, c, msg] of [["t1", { name: "..", data: b64("x") }, 400, "A file needs a name"],
        ["t1", { name: "a", data: "not base64!" }, 400, "data must be the file in base64"], ["t1", { name: "a", data: "" }, 400, "The file is empty"],
        ["nope", { name: "a", data: b64("x") }, 404, "Item not found"], ["t1", { name: "big", data: b64(new Uint8Array(65)) }, 413, "A file is up to 64 bytes"]] as [string, Json, number, string][]) {
        const [code, r] = await call(MO, "POST", list(item), body);
        expect([code, r.error]).toEqual([c, msg]);
      }
      for (let i = 0; i < 2; i++) await as(MO, "POST", list("f1"), { name: `part${i}`, data: b64(new Uint8Array(64)) });
      const [code, r] = await call(MO, "POST", list("o1"), { name: "one more", data: b64(new Uint8Array(64)) });
      expect([code, r.error]).toEqual([413, "This plan's files are up to 200 bytes in all; delete some first"]);
    },

    async test_2b_files_on_removed_items_are_listed_for_the_plan() {
      const p = await as(MO, "GET", `/api/plans/${pid}`), data = p.data;
      // The feature goes; its task moves up, so only f1's files are left on a removed item.
      await as(MO, "PUT", `/api/plans/${pid}`, { data: { ...data, items: data.items.filter((i: Json) => i.id !== "f1").map((i: Json) => i.id === "t1" ? { ...i, parent: "o1" } : i) }, base_rev: p.rev });
      const all = await as(SAM, "GET", `/api/plans/${pid}/files`);
      expect(all.files.map((f: Json) => [f.item, f.name])).toEqual([["t1", "Spec <v2> é.html"], ["f1", "part0"], ["f1", "part1"]]);
      for (const f of all.files.filter((x: Json) => x.item === "f1")) await as(MO, "DELETE", `/api/plans/${pid}/files/${f.id}`);
      expect((await as(MO, "GET", `/api/plans/${pid}/files`)).used).toBe(25);
    },

    async test_3_access_viewers_read_editors_write_others_see_nothing() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      await as(MO, "PUT", `/api/plans/${pid}/access`, { restricted: true, grants: [{ person: id[SAM], level: "view" }] });
      expect((await as(SAM, "GET", list())).files.length).toBe(1);
      expect((await call(SAM, "POST", list(), { name: "a", data: b64("x") }))[0]).toBe(403);
      expect((await call(SAM, "DELETE", `/api/plans/${pid}/files/${fid}`))[0]).toBe(403);
      for (const [m, path] of [["GET", list()], ["GET", `/api/plans/${pid}/files/${fid}`], ["DELETE", `/api/plans/${pid}/files/${fid}`]]) {
        const [c, r] = await call(NIA, m!, path!);
        expect([m, c, r.error]).toEqual([m, 404, "Plan not found"]);
      }
      expect(await as(MO, "DELETE", `/api/plans/${pid}/files/${fid}`)).toEqual({ deleted: fid });
      expect((await call(MO, "GET", `/api/plans/${pid}/files/${fid}`))[1]).toEqual({ error: "File not found" });
    },
  }, (name, fn) => test(name, fn, 30_000));
});

describe("FilesServerCapTest", () => {
  test("a server at its --files-max-mb refuses uploads", async () => {
    const tmp = tempDir(), srv = await startServer(tmp, ["--files-max-mb", "0"]);
    try {
      const h = { "X-User": "Tester" };
      const [, p] = await request(srv.port, "POST", "/api/plans", { name: "P", data: plan() }, h);
      const [c, r] = await request(srv.port, "POST", `/api/plans/${p.id}/items/t1/files`, { name: "a", data: b64("x") }, h);
      expect([c, r.error]).toEqual([413, "The server has no room for more files; ask its admin"]);
    } finally { await stopServer(srv); removeDir(tmp) }
  });
});
