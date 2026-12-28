import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Person } from "./access";
import { CFG } from "./config";
import { closeDb, initDb, tx } from "./db";
import { INBOX_MAX, notifyComment } from "./inbox";
import { createPlan, planById } from "./plans";

const dir = mkdtempSync(join(tmpdir(), "relyk-inbox-"));
beforeAll(() => { CFG.data = dir; initDb() }, 60_000);
afterAll(() => { closeDb(); rmSync(dir, { recursive: true, force: true }) });

test("each person's inbox keeps only the newest entries", () => {
  tx(con => {
    const add = (login: string) => Number(con.query("INSERT INTO people(login, name, created) VALUES (?, ?, 0)").run(login, login).lastInsertRowid);
    const a = add("ana"), b = add("bo");
    const pid = createPlan(con, "P", { title: "P", items: [{ id: "t1", type: "task", name: "T", deps: [] }] }, "ana", a);
    con.query("INSERT INTO watches(person_id, plan_id, item_id) VALUES (?, ?, '')").run(b, pid);
    const me = con.query("SELECT * FROM people WHERE id=?").get(a) as Person, plan = planById(con, pid)!;
    for (let i = 0; i < INBOX_MAX + 5; i++) notifyComment(con, plan, "t1", i + 1, "hi", me, "ana");
    const r = con.query("SELECT COUNT(*) n, MIN(comment_id) lo FROM inbox WHERE person_id=?").get(b) as { n: number; lo: number };
    expect([r.n, r.lo]).toEqual([INBOX_MAX, 6]);
  });
});
