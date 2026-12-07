// Saved status reports (#332): saved per plan with the newest version, listed newest first, read back unchanged after
// the plan changes; off (an admin's switch or --modules-off) they answer 404 and are kept.
import { describe, expect, test } from "bun:test";
import { ADA, demoServer, inOrder, MO, plan, removeDir, request, startServer, stopServer, tempDir, type Json } from "./helpers";

const DATA = { report: { title: "Test plan", asof: "2030-01-10", finished: [{ id: "t1", name: "Task" }] }, since: null };
const META = { id: expect.any(Number), ts: expect.any(Number), user: expect.any(String), rag: "amber", since_vid: null, at_vid: expect.any(Number), archived: false };

describe("ReportsTest", () => {
  const { call, as } = demoServer();
  let pid = "", rid = 0, vid = 0;

  inOrder({
    async test_1_save_list_and_read_back() {
      const p = await as(MO, "POST", "/api/plans", { name: "Reported", data: plan() });
      pid = p.id;
      expect(await as(MO, "GET", `/api/plans/${pid}/reports`)).toEqual([]);
      vid = (await as(MO, "GET", `/api/plans/${pid}/versions`))[0].id;
      const m = await as(MO, "POST", `/api/plans/${pid}/reports`, { rag: "amber", summary: "  On track, one slip.  ", data: DATA });
      expect(m).toEqual({ ...META, user: "Mo Member" });
      expect(m.at_vid).toBeGreaterThan(vid);
      // The report's version is a named one at the plan's rev, without a new rev.
      expect((await as(MO, "GET", `/api/plans/${pid}/versions`))[0]).toMatchObject({ id: m.at_vid, rev: p.rev, note: "Status report" });
      expect((await as(MO, "GET", `/api/plans/${pid}`)).rev).toBe(p.rev);
      rid = m.id;
      expect(await as(MO, "GET", `/api/plans/${pid}/reports`)).toEqual([m]);
      expect(await as(MO, "GET", `/api/plans/${pid}/reports/${rid}`)).toEqual({ ...m, summary: "On track, one slip.", data: DATA });
    },

    async test_2_unchanged_after_the_plan_changes() {
      const p = await as(MO, "GET", `/api/plans/${pid}`), first = (await as(MO, "GET", `/api/plans/${pid}/reports/${rid}`)).at_vid;
      await as(MO, "PUT", `/api/plans/${pid}`, { data: plan("Renamed", "done"), base_rev: p.rev });
      expect((await as(MO, "GET", `/api/plans/${pid}/reports/${rid}`)).data).toEqual(DATA);
      // Autosave doesn't fold later edits into the report's version.
      const v = await as(MO, "GET", `/api/plans/${pid}/versions/${first}`);
      expect([v.rev, v.data.items[0].name]).toEqual([p.rev, "Obj"]);
      const next = await as(MO, "POST", `/api/plans/${pid}/reports`, { rag: "green", since_vid: vid, data: DATA });
      expect(next.at_vid).toBeGreaterThan(first);
      expect((await as(MO, "GET", `/api/plans/${pid}/reports`)).map((r: Json) => r.id)).toEqual([next.id, rid]);
    },

    async test_3_bad_bodies_and_missing_ones() {
      const url = `/api/plans/${pid}/reports`;
      expect(await call(MO, "POST", url, { rag: "blue", data: DATA })).toEqual([400, { error: "rag must be red, amber or green" }]);
      expect(await call(MO, "POST", url, { rag: "red", data: [] })).toEqual([400, { error: "data must be an object" }]);
      expect(await call(MO, "POST", url, { rag: "red", summary: 3, data: DATA })).toEqual([400, { error: "summary must be text" }]);
      expect(await call(MO, "POST", url, { rag: "red", since_vid: "x", data: DATA })).toEqual([400, { error: "since_vid must be a whole number" }]);
      expect(await call(MO, "POST", url, { rag: "red", data: { pad: "x".repeat(1024 * 1024) } })).toEqual([400, { error: "Report is too large" }]);
      expect(await call(MO, "GET", url + "/99999")).toEqual([404, { error: "Report not found" }]);
      expect(await call(MO, "GET", "/api/plans/nope/reports")).toEqual([404, { error: "Plan not found" }]);
    },

    async test_3a_archive_restore_and_delete() {
      const url = `/api/plans/${pid}/reports`, m = await as(MO, "POST", url, { rag: "red", data: DATA });
      expect(await as(MO, "PATCH", `${url}/${m.id}`, { archived: true })).toEqual({ ...m, archived: true });
      expect((await as(MO, "GET", url)).find((r: Json) => r.id === m.id).archived).toBe(true);
      expect((await as(MO, "GET", `${url}/${m.id}`)).archived).toBe(true);
      expect(await as(MO, "PATCH", `${url}/${m.id}`, { archived: false })).toEqual(m);
      expect(await call(MO, "PATCH", `${url}/${m.id}`, { archived: "yes" })).toEqual([400, { error: "archived must be true or false" }]);
      expect(await as(MO, "DELETE", `${url}/${m.id}`)).toEqual({ deleted: m.id });
      expect(await call(MO, "GET", `${url}/${m.id}`)).toEqual([404, { error: "Report not found" }]);
      expect(await call(MO, "DELETE", `${url}/${m.id}`)).toEqual([404, { error: "Report not found" }]);
      expect(await call(MO, "PATCH", `${url}/${rid}`.replace(pid, "nope"), { archived: true })).toEqual([404, { error: "Plan not found" }]);
      expect((await as(MO, "GET", url)).some((r: Json) => r.id === rid)).toBe(true);
    },

    async test_3b_a_plan_keeps_its_newest_200() {
      const q = await as(MO, "POST", "/api/plans", { name: "Busy", data: plan() }), url = `/api/plans/${q.id}/reports`;
      const ids: number[] = [];
      for (let i = 0; i < 201; i++) ids.push((await as(MO, "POST", url, { rag: "green", data: DATA })).id);
      const kept = (await as(MO, "GET", url)).map((r: Json) => r.id);
      expect([kept.length, kept[0], kept.at(-1)]).toEqual([200, ids[200], ids[1]]);
      expect(await call(MO, "GET", `${url}/${ids[0]}`)).toEqual([404, { error: "Report not found" }]);
    },

    async test_4_off_answers_404_and_keeps_them() {
      await as(ADA, "PATCH", "/api/modules/reports", { on: false });
      try {
        expect(await call(MO, "GET", `/api/plans/${pid}/reports`)).toEqual([404, { error: "Unknown endpoint" }]);
        expect(await call(MO, "GET", `/api/plans/${pid}/reports/${rid}`)).toEqual([404, { error: "Unknown endpoint" }]);
        expect(await call(MO, "POST", `/api/plans/${pid}/reports`, { rag: "red", data: DATA })).toEqual([404, { error: "Unknown endpoint" }]);
        expect(await call(MO, "DELETE", `/api/plans/${pid}/reports/${rid}`)).toEqual([404, { error: "Unknown endpoint" }]);
        expect(await call(MO, "PATCH", `/api/plans/${pid}/reports/${rid}`, { archived: true })).toEqual([404, { error: "Unknown endpoint" }]);
      } finally { await as(ADA, "PATCH", "/api/modules/reports", { on: true }) }
      expect((await as(MO, "GET", `/api/plans/${pid}/reports/${rid}`)).data).toEqual(DATA);
    },
  }, test);

  test("modules_off_locks_reports_without_a_sign_in", async () => {
    const tmp = tempDir();
    const srv = await startServer(tmp, [], { PLANNER_MODULES_OFF: "reports" });
    try {
      expect((await request(srv.port, "GET", "/api/me"))[1].locked).toEqual(["reports"]);
      const [, p] = await request(srv.port, "POST", "/api/plans", { name: "Locked", data: plan() });
      expect(await request(srv.port, "GET", `/api/plans/${p.id}/reports`)).toEqual([404, { error: "Unknown endpoint" }]);
    } finally {
      await stopServer(srv);
      removeDir(tmp);
    }
  });
});
