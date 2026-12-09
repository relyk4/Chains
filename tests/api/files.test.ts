// FilesTest: files attached to plan items (#417): kept apart from the plan (no rev), size caps, served only as a
// download, and gated by per-plan access like everything else under a plan.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, http, inOrder, MO, NIA, plan, SAM, type Json } from "./helpers";

const b64 = (s: string | Uint8Array) => Buffer.from(s).toString("base64");

describe("FilesTest", () => {
  const d = demoServer(), { call, as } = d;
  const id: Record<string, number> = {};
  let pid = "", rev = 0, fid = 0;
  const list = (item = "t1") => `/api/plans/${pid}/items/${item}/files`;

  inOrder({
    async test_1_upload_list_and_download_without_a_plan_rev() {
      const p = await as(MO, "POST", "/api/plans", { name: "Filed", data: plan() });
      pid = p.id; rev = p.rev;
      expect(await as(SAM, "GET", list())).toMatchObject({ files: [], used: 0, cap: 50 * 1024 * 1024, max: 5 * 1024 * 1024 });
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
      for (const [item, body, c, msg] of [["t1", { name: "", data: b64("x") }, 400, "A file needs a name"], ["t1", { name: "..", data: b64("x") }, 400, "A file needs a name"],
        ["t1", { name: "a", data: "not base64!" }, 400, "data must be the file in base64"], ["t1", { name: "a", data: "" }, 400, "The file is empty"],
        ["nope", { name: "a", data: b64("x") }, 404, "Item not found"], ["t1", { name: "big", data: b64(new Uint8Array(5 * 1024 * 1024 + 1)) }, 413, "A file is up to 5 MB"]] as [string, Json, number, string][]) {
        const [code, r] = await call(MO, "POST", list(item), body);
        expect([code, r.error]).toEqual([c, msg]);
      }
      const big = b64(new Uint8Array(5 * 1024 * 1024));
      for (let i = 0; i < 9; i++) await as(MO, "POST", list("f1"), { name: `part${i}`, data: big });
      const [code, r] = await call(MO, "POST", list("o1"), { name: "one more", data: big });
      expect([code, r.error]).toEqual([413, "This plan's files are up to 50 MB in all; delete some first"]);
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
