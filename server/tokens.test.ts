import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dayNum, isoDay, today } from "../shared/dates";
import { byline } from "./access";
import { now } from "./compat";
import { CFG } from "./config";
import { closeDb, initDb, tx } from "./db";
import { signIn } from "./people";
import { IDLE, routeTokens, tokenAuth } from "./tokens";

const dir = mkdtempSync(join(tmpdir(), "relyk-tokens-"));
const header = CFG.user_header;
let secret = "", id = 0;
const auth = () => tx(con => tokenAuth(con, `Bearer ${secret}`, "10.0.0.1"));

beforeAll(() => {
  CFG.data = dir;
  CFG.user_header = "X-Forwarded-User";
  initDb();
  tx(con => {
    con.query("INSERT INTO team_settings(key, value) VALUES ('module.tokens', 'on')").run();
    const me = signIn(con, "kim@agency.mil");
    const [body] = routeTokens("POST", ["tokens"], new Map(), { name: "Claude", expires: null }, con, me)!;
    ({ token: secret, id } = body as { token: string; id: number });
  });
}, 60_000);
afterAll(() => { CFG.user_header = header; closeDb(); rmSync(dir, { recursive: true, force: true }) });

test("only the secret's SHA-256 is stored", () => {
  const row = tx(con => con.query("SELECT * FROM access_tokens WHERE id=?").get(id)) as Record<string, unknown>;
  expect(row.hash).toBe(createHash("sha256").update(secret).digest("hex"));
  expect(Object.values(row)).not.toContain(secret);
  expect(auth()).toMatchObject({ id, name: "Claude" });
});

test("a token works through its expiry day and not after", () => {
  const day = today(CFG.timezone), set = (d: string) => tx(con => con.query("UPDATE access_tokens SET expires=? WHERE id=?").run(d, id));
  set(day);
  expect(auth()).toMatchObject({ id });
  set(isoDay(dayNum(day)! - 1));
  expect(auth()).toEqual([401, "This access token has expired", 'Bearer realm="Relyk Chains", error="invalid_token"']);
  tx(con => con.query("UPDATE access_tokens SET expires=NULL WHERE id=?").run(id));
});

test("a token stops once its owner hasn't signed in for 30 days, and using it doesn't count as signing in", () => {
  const seen = (s: number) => tx(con => con.query("UPDATE people SET last_seen=?").run(s));
  seen(now() - IDLE + 60);
  expect(auth()).toMatchObject({ id });
  const after = tx(con => con.query("SELECT last_seen FROM people").get()) as { last_seen: number };
  expect(after.last_seen).toBeLessThan(now() - IDLE + 120);
  seen(now() - IDLE - 60);
  expect(auth()).toEqual([401, "This access token's owner hasn't signed in to Relyk Chains for 30 days: sign in to the page to use it again", 'Bearer realm="Relyk Chains", error="invalid_token"']);
  seen(now());
});

test("last_used moves forward at most once an hour", () => {
  const used = () => (tx(con => con.query("SELECT last_used FROM access_tokens WHERE id=?").get(id)) as { last_used: number }).last_used;
  tx(con => con.query("UPDATE access_tokens SET last_used=? WHERE id=?").run(now() - 600, id));
  const before = used();
  auth();
  expect(used()).toBe(before);
  tx(con => con.query("UPDATE access_tokens SET last_used=? WHERE id=?").run(now() - 3700, id));
  auth();
  expect(used()).toBeGreaterThan(now() - 5);
});

test("a token's byline keeps the token's part whole within 80 characters", () => {
  expect(byline("Kyler Smith", "Claude")).toBe('Kyler Smith (via token "Claude")');
  expect(byline("Kyler Smith", undefined)).toBe("Kyler Smith");
  const long = byline("K".repeat(80), "T".repeat(80));
  expect([long.length, long.endsWith(` (via token "${"T".repeat(30)}")`)]).toEqual([80, true]);
});

test("removing the person removes their tokens", () => {
  tx(con => con.query("DELETE FROM people").run());
  expect(tx(con => con.query("SELECT COUNT(*) n FROM access_tokens").get())).toEqual({ n: 0 });
  expect(auth()).toEqual([401, "Unknown access token", 'Bearer realm="Relyk Chains", error="invalid_token"']);
});
