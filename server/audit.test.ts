import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audit, AUDIT_MAX } from "./audit";
import { CFG } from "./config";
import { closeDb, initDb, tx } from "./db";

const dir = mkdtempSync(join(tmpdir(), "relyk-audit-"));
const header = CFG.user_header;
beforeAll(() => { CFG.data = dir; CFG.user_header = "X-Forwarded-User"; initDb() }, 60_000);
afterAll(() => { CFG.user_header = header; closeDb(); rmSync(dir, { recursive: true, force: true }) });

test("the audit log keeps only the newest entries", () => {
  tx(con => { for (let i = 0; i < AUDIT_MAX + 7; i++) audit(con, "ops", "module", "M" + i, "", "") });
  const n = tx(con => (con.query("SELECT COUNT(*) n FROM audit_log").get() as { n: number }).n);
  expect(n).toBe(AUDIT_MAX);
  expect(tx(con => con.query("SELECT 1 FROM audit_log WHERE target='M6'").get())).toBeNull();
  expect(tx(con => con.query("SELECT 1 FROM audit_log WHERE target='M7'").get())).not.toBeNull();
});

test("without a sign-in nothing is recorded", () => {
  CFG.user_header = "";
  try {
    const last = () => tx(con => (con.query("SELECT MAX(id) m FROM audit_log").get() as { m: number }).m);
    const before = last();
    tx(con => audit(con, "ops", "module", "Off-server", "", ""));
    expect(last()).toBe(before);
  } finally { CFG.user_header = "X-Forwarded-User" }
});
