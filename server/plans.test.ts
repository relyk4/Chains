import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CFG } from "./config";
import { closeDb, initDb, tx } from "./db";
import { createPlan, savePlan, viewMerge, viewStrip } from "./plans";
import { eq } from "../shared/eq";
import { dumps, loads, type Dict } from "./compat";

const dir = mkdtempSync(join(tmpdir(), "relyk-plans-"));
beforeAll(() => {
  CFG.data = dir;
  CFG.coalesce = 120;
  initDb();
}, 60_000);
afterAll(() => { closeDb(); rmSync(dir, { recursive: true, force: true }) });

const plan = (name = "Obj"): Dict => ({ title: "T", items: [{ id: "o1", type: "obj", name, deps: [] }] });
const versions = (pid: string) =>
  tx(con => con.query("SELECT id,rev,user,note,nchanges FROM versions WHERE plan_id=? ORDER BY id").all(pid)) as
    { id: number; rev: number; user: string; note: string | null; nchanges: number }[];

describe("autosave coalescing", () => {
  test("one person's saves inside the window merge into one version; another person, a note or a forced save start a new one", () => {
    const pid = tx(con => createPlan(con, "C", plan(), "ana"));
    tx(con => savePlan(con, pid, plan("a1"), "ana"));
    tx(con => savePlan(con, pid, plan("a2"), "ana"));
    expect(versions(pid).map(v => [v.rev, v.user, v.note])).toEqual([[1, "ana", "Created"], [3, "ana", null]]);
    tx(con => savePlan(con, pid, plan("a3"), "ana"));
    expect(versions(pid).at(-1)).toMatchObject({ rev: 4, nchanges: 4 });
    tx(con => savePlan(con, pid, plan("b1"), "ben"));
    tx(con => savePlan(con, pid, plan("b1"), "ben", "Baseline"));
    tx(con => savePlan(con, pid, plan("b2"), "ben"));
    tx(con => savePlan(con, pid, plan("b3"), "ben", null, true));
    expect(versions(pid).map(v => [v.user, v.note])).toEqual([["ana", "Created"], ["ana", null], ["ben", null], ["ben", "Baseline"],
      ["ben", null], ["ben", null]]);
  });

  test("the window runs from when the merged version was created, not its last save", () => {
    const pid = tx(con => createPlan(con, "W", plan(), "ana"));
    tx(con => savePlan(con, pid, plan("a1"), "ana"));
    // The version was made longer ago than the window, though it was saved into a moment ago.
    tx(con => con.query("UPDATE versions SET created=created-121 WHERE plan_id=? AND note IS NULL").run(pid));
    tx(con => savePlan(con, pid, plan("a2"), "ana"));
    expect(versions(pid).length).toBe(3);
    // Rows from before the created column merge by their ts.
    tx(con => con.query("UPDATE versions SET created=NULL WHERE plan_id=?").run(pid));
    tx(con => savePlan(con, pid, plan("a3"), "ana"));
    expect(versions(pid).length).toBe(3);
  });
});

describe("view-only saves", () => {
  test("view keys and collapsed rows are not an edit; merging takes only them", () => {
    const stored = loads('{"title":"T","view":"map","items":[{"id":"a","name":"A","collapsed":true},{"id":"b","name":"B"}]}') as Dict;
    const next = loads('{"title":"T","tl":{"open":true},"items":[{"id":"a","name":"A"},{"id":"b","name":"B","collapsed":true}]}') as Dict;
    expect(eq(viewStrip(stored), viewStrip(next))).toBe(true);
    expect(dumps(viewMerge(stored, next), { compact: true }))
      .toBe('{"title":"T","items":[{"id":"a","name":"A"},{"id":"b","name":"B","collapsed":true}],"tl":{"open":true}}');
    const reordered = { ...next, items: [...(next.items as Dict[])].reverse() };
    expect(eq(viewStrip(stored), viewStrip(reordered))).toBe(false);
  });
});
