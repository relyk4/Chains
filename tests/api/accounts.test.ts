// AccountsTest: built-in sign-in (#395, --local-accounts): the first admin from the setup code, sessions in a cookie,
// temporary passwords that must be changed, throttled guessing, and a sign-in proxy beside it trusted only from its
// --trusted-proxies addresses.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { http, removeDir, runServer, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

/** [status, body, session cookie "planner_session=…" or "" when none was set] */
async function call(port: number, method: string, path: string, body?: Json, cookie = "", extra: Record<string, string> = {}): Promise<[number, Json, string]> {
  const r = await http(port, method, path, {
    body: body === undefined ? null : JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...extra },
  });
  const set = r.headers.get("set-cookie") ?? "";
  return [r.status, r.body, set.split(";")[0] ?? ""];
}

describe("AccountsTest", () => {
  let tmp: string;
  let srv: Server;
  let admin = "";

  beforeAll(async () => {
    tmp = tempDir();
    srv = await startServer(tmp, ["--local-accounts"]);
  });

  afterAll(async () => {
    await stopServer(srv);
    removeDir(tmp);
  });

  test("a new server asks for setup and refuses everything else", async () => {
    const [, h] = await call(srv.port, "GET", "/api/health");
    expect([h.signin, h.user, h.local]).toEqual([true, null, { setup: true, via: null, must_change: false }]);
    expect(await call(srv.port, "GET", "/api/plans")).toEqual([401, { error: "Not signed in" }, ""]);
    // The typed name of a page without a sign-in counts for nothing here.
    expect((await call(srv.port, "GET", "/api/plans", undefined, "", { "X-User": "Mallory" }))[0]).toBe(401);
    expect(readFileSync(join(tmp, "setup-code.txt"), "utf8")).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}\n$/);
  });

  test("a restart before setup keeps the setup code already handed out", async () => {
    const before = readFileSync(join(tmp, "setup-code.txt"), "utf8");
    await stopServer(srv);
    srv = await startServer(tmp, ["--local-accounts"]);
    expect(readFileSync(join(tmp, "setup-code.txt"), "utf8")).toBe(before);
  });

  test("the setup code makes the first admin, once", async () => {
    const code = readFileSync(join(tmp, "setup-code.txt"), "utf8").trim();
    const body = { code: "AAAA-AAAA", login: "root@agency.mil", name: "Root Admin", password: "correct horse" };
    expect((await call(srv.port, "POST", "/api/auth/setup", body))[0]).toBe(403);
    expect((await call(srv.port, "POST", "/api/auth/setup", { ...body, code, password: "short" }))[1]).toEqual({ error: "Password must be at least 8 characters" });
    const [code2, r, c] = await call(srv.port, "POST", "/api/auth/setup", { ...body, code: code.toLowerCase().replace("-", "") });
    expect([code2, r]).toEqual([201, { user: "Root Admin" }]);
    expect(c).toMatch(/^planner_session=\S{40,}$/);
    admin = c;
    expect(existsSync(join(tmp, "setup-code.txt"))).toBe(false);
    expect((await call(srv.port, "POST", "/api/auth/setup", { ...body, code }))[0]).toBe(409);
    const [, me] = await call(srv.port, "GET", "/api/me", undefined, admin);
    expect([me.person.role, me.person.has_password, me.can_add_person]).toEqual(["admin", true, true]);
    const [, h] = await call(srv.port, "GET", "/api/health", undefined, admin);
    expect([h.user, h.local]).toEqual(["Root Admin", { setup: false, via: "local", must_change: false }]);
  });

  test("a person added with a temporary password must change it before anything else", async () => {
    const [code, p] = await call(srv.port, "POST", "/api/people", { login: "ana@agency.mil", name: "Ana", password: "temporary1" }, admin);
    expect([code, p.login, p.has_password, p.role]).toEqual([201, "ana@agency.mil", true, "member"]);
    expect((await call(srv.port, "POST", "/api/people", { login: "ANA@agency.mil", password: "temporary1" }, admin))[1])
      .toEqual({ error: "Someone with that username already exists" });
    const [lc, l, ana] = await call(srv.port, "POST", "/api/auth/login", { login: "ana@agency.mil", password: "temporary1" });
    expect([lc, l]).toEqual([200, { user: "Ana", must_change: true }]);
    expect(await call(srv.port, "GET", "/api/plans", undefined, ana)).toEqual([403, { error: "Change your temporary password first", must_change: true }, ""]);
    expect((await call(srv.port, "GET", "/api/health", undefined, ana))[1].local.must_change).toBe(true);
    expect((await call(srv.port, "POST", "/api/auth/password", { current: "", password: "temporary1" }, ana))[0]).toBe(400);
    expect(await call(srv.port, "POST", "/api/auth/password", { current: "", password: "anas own pass" }, ana)).toEqual([200, { ok: true }, ""]);
    expect((await call(srv.port, "GET", "/api/plans", undefined, ana))[0]).toBe(200);
    // From now on the current password is asked for.
    expect((await call(srv.port, "POST", "/api/auth/password", { current: "nope", password: "another one" }, ana))[0]).toBe(401);
    // A member can't add people or reset passwords.
    expect((await call(srv.port, "POST", "/api/people", { login: "x@y", password: "temporary1" }, ana))[0]).toBe(403);
    expect((await call(srv.port, "PUT", `/api/people/${p.id}/password`, { password: "temporary2" }, ana))[0]).toBe(403);
  });

  test("an admin's reset ends the person's sessions; turning it off stops sign-in; sign out ends a session", async () => {
    const [, , ana] = await call(srv.port, "POST", "/api/auth/login", { login: "Ana@Agency.mil", password: "anas own pass" });
    expect((await call(srv.port, "GET", "/api/plans", undefined, ana))[0]).toBe(200);
    const [, me] = await call(srv.port, "GET", "/api/me", undefined, ana);
    expect((await call(srv.port, "PUT", `/api/people/${me.person.id}/password`, { password: "temporary2" }, admin))[0]).toBe(200);
    expect((await call(srv.port, "GET", "/api/plans", undefined, ana))[0]).toBe(401);
    expect((await call(srv.port, "POST", "/api/auth/login", { login: "ana@agency.mil", password: "temporary2" }))[1].must_change).toBe(true);
    const [, off] = await call(srv.port, "DELETE", `/api/people/${me.person.id}/password`, {}, admin);
    expect(off.has_password).toBe(false);
    expect((await call(srv.port, "POST", "/api/auth/login", { login: "ana@agency.mil", password: "temporary2" }))[0]).toBe(401);
    // admins see these in the audit log, never the password itself
    const au = (await call(srv.port, "GET", "/api/audit", undefined, admin))[1].entries.map((e: Json) => [e.action, e.after]);
    expect(au.slice(0, 2)).toEqual([["password", "Password sign-in off"], ["password", "Temporary password set"]]);
    expect(au.some(([a]: string[]) => a === "person_add") && au.some(([a]: string[]) => a === "setup")).toBe(true);
    expect(JSON.stringify(au)).not.toContain("temporary2");
    const [, , mine] = await call(srv.port, "POST", "/api/auth/login", { login: "root@agency.mil", password: "correct horse" });
    const [oc, , cleared] = await call(srv.port, "POST", "/api/auth/logout", {}, mine);
    expect([oc, cleared]).toEqual([200, "planner_session="]);
    expect((await call(srv.port, "GET", "/api/plans", undefined, mine))[0]).toBe(401);
    expect((await call(srv.port, "GET", "/api/plans", undefined, admin))[0]).toBe(200);
  });

  test("guessing an account's password is stopped after 10 wrong tries, even with the right one", async () => {
    await call(srv.port, "POST", "/api/people", { login: "bo@agency.mil", password: "bos password" }, admin);
    for (let i = 0; i < 10; i++) {
      expect((await call(srv.port, "POST", "/api/auth/login", { login: "bo@agency.mil", password: `guess ${i}` }))[1]).toEqual({ error: "Wrong username or password" });
    }
    expect(await call(srv.port, "POST", "/api/auth/login", { login: "bo@agency.mil", password: "bos password" }))
      .toEqual([429, { error: "Too many tries: wait 15 minutes and try again" }, ""]);
    // An unknown name answers like a wrong password.
    expect((await call(srv.port, "POST", "/api/auth/login", { login: "nobody", password: "whatever1" }))[0]).toBe(401);
  });

  test("per-plan access works for password sign-ins: a restricted plan is hidden from others, a PM too", async () => {
    // An admin picks the role as they add someone.
    expect((await call(srv.port, "POST", "/api/people", { login: "cy@agency.mil", password: "temporary3", role: "pm" }, admin))[1].role).toBe("pm");
    const [, , cy] = await call(srv.port, "POST", "/api/auth/login", { login: "cy@agency.mil", password: "temporary3" });
    await call(srv.port, "POST", "/api/auth/password", { current: "", password: "cys own pass" }, cy);
    const [, pl] = await call(srv.port, "POST", "/api/plans", { name: "Secret", data: {} }, admin);
    expect((await call(srv.port, "GET", `/api/plans/${pl.id}`, undefined, cy))[0]).toBe(200);
    expect((await call(srv.port, "PUT", `/api/plans/${pl.id}/access`, { restricted: true, grants: [] }, admin))[0]).toBe(200);
    expect((await call(srv.port, "GET", `/api/plans/${pl.id}`, undefined, cy))[0]).toBe(404);
  });
});

describe("AccountsProxyTest", () => {
  test("beside a sign-in proxy, --trusted-proxies is required", async () => {
    const r = await runServer(["--local-accounts", "--trust-user-header", "Remote-User", "--data", tempDir()]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("give --trusted-proxies");
  });

  test("the proxy's header counts only from its address; anyone else signs in with a password", async () => {
    const tmp = tempDir();
    const far = await startServer(tmp, ["--local-accounts", "--trust-user-header", "Remote-User", "--trusted-proxies", "10.9.9.9"]);
    try {
      expect((await call(far.port, "GET", "/api/plans", undefined, "", { "Remote-User": "root@agency.mil" }))[0]).toBe(401);
    } finally {
      await stopServer(far);
    }
    const near = await startServer(tmp, ["--local-accounts", "--trust-user-header", "Remote-User", "--trusted-proxies", "127.0.0.1"]);
    try {
      const [, h] = await call(near.port, "GET", "/api/health", undefined, "", { "Remote-User": "root@agency.mil" });
      expect([h.user, h.local.via]).toEqual(["root@agency.mil", "proxy"]);
      expect((await call(near.port, "POST", "/api/auth/password", { current: "", password: "whatever1" }, "", { "Remote-User": "root@agency.mil" }))[0]).toBe(400);
    } finally {
      await stopServer(near);
      removeDir(tmp);
    }
  });
});
