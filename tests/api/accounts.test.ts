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

  test("a page loaded as someone else is refused, reads and saves alike, and every reply says who is signed in (#679)", async () => {
    const id = (await call(srv.port, "GET", "/api/me", undefined, admin))[1].person.id as number;
    const as = (p: number, method: string, path: string, body?: Json) => http(srv.port, method, path, {
      body: body === undefined ? null : JSON.stringify(body), headers: { "Content-Type": "application/json", Cookie: admin, "X-Chains-Person": String(p) } });
    const ok = await as(id, "GET", "/api/plans");
    expect([ok.status, ok.headers.get("x-chains-person")]).toEqual([200, String(id)]);
    const no = await as(id + 1, "POST", "/api/plans", { name: "Not mine", data: null });
    expect([no.status, no.headers.get("x-chains-person")]).toEqual([412, String(id)]);
    expect((await as(id + 1, "GET", "/api/plans")).status).toBe(412);
    expect((await as(id, "GET", "/api/plans")).body).toEqual(ok.body);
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

  test("a new temporary password from an admin ends the wait after too many wrong ones (#688)", async () => {
    const bo = (await call(srv.port, "GET", "/api/people", undefined, admin))[1].find((p: Json) => p.login === "bo@agency.mil");
    expect((await call(srv.port, "POST", "/api/auth/login", { login: "bo@agency.mil", password: "bos password" }))[0]).toBe(429);
    expect((await call(srv.port, "PUT", `/api/people/${bo.id}/password`, { password: "bos new temp" }, admin))[0]).toBe(200);
    const [code, r] = await call(srv.port, "POST", "/api/auth/login", { login: "BO@agency.mil", password: "bos new temp" });
    expect([code, r]).toEqual([200, { user: "bo@agency.mil", must_change: true }]);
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

  test("the only admin who can sign in can't stop being an admin (#771)", async () => {
    const [, me] = await call(srv.port, "GET", "/api/me", undefined, admin);
    const id = me.person.id, patch = (who: string, body: Json) => call(srv.port, "PATCH", `/api/people/${id}`, body, who);
    const no: [number, Json, string] = [400, { error: "This is the only admin who can sign in. Make another admin first: without one, nobody can manage people, modules or access" }, ""];
    expect(await patch(admin, { role: "member", rev: me.person.rev })).toEqual(no);
    expect(await patch(admin, { role: "pm", name: "Demoted" })).toEqual(no);
    // an admin with no password can't sign in, so doesn't count
    const [, ed] = await call(srv.port, "POST", "/api/people", { login: "ed@agency.mil", password: "temporary5", role: "admin" }, admin);
    expect((await call(srv.port, "DELETE", `/api/people/${ed.id}/password`, {}, admin))[1].has_password).toBe(false);
    expect(await patch(admin, { role: "member" })).toEqual(no);
    // nothing was changed by the refused requests, and a team move keeps the role (#489 drops only a PM's)
    const [, t] = await call(srv.port, "POST", "/api/teams", { name: "Front office" }, admin);
    expect((await patch(admin, { team_id: t.id }))[1]).toMatchObject({ role: "admin", name: "Root Admin", team_id: t.id });
    expect((await patch(admin, { team_id: null, role: "admin" }))[1]).toMatchObject({ role: "admin", team_id: null });
    // once another admin has a password, it goes through: now a member, who can't take the role back
    await call(srv.port, "PUT", `/api/people/${ed.id}/password`, { password: "temporary6" }, admin);
    expect((await patch(admin, { role: "member" }))[1]).toMatchObject({ role: "member", can: ["name"] });
    expect((await patch(admin, { role: "admin" }))[0]).toBe(403);
    // the other admin gives it back, and can be demoted in turn while the first can sign in
    const [, , eds] = await call(srv.port, "POST", "/api/auth/login", { login: "ed@agency.mil", password: "temporary6" });
    await call(srv.port, "POST", "/api/auth/password", { current: "", password: "eds own pass" }, eds);
    expect((await patch(eds, { role: "admin" }))[1].role).toBe("admin");
    expect((await call(srv.port, "PATCH", `/api/people/${ed.id}`, { role: "member" }, admin))[1].role).toBe("member");
  });

  test("the only admin who can sign in can't turn off their own password (#691)", async () => {
    const [, me] = await call(srv.port, "GET", "/api/me", undefined, admin);
    const off = () => call(srv.port, "DELETE", `/api/people/${me.person.id}/password`, {}, admin);
    expect(await off()).toEqual([400, { error: "This is the only admin who can sign in. Give another admin a password first: without one, nobody can manage people, modules or access" }, ""]);
    expect((await call(srv.port, "GET", "/api/plans", undefined, admin))[0]).toBe(200);
    // the people page is told, so it says so before asking (#772)
    const only = async (who = admin) => (await call(srv.port, "GET", "/api/people?limit=50", undefined, who))[1].people.filter((p: Json) => p.only_admin).map((p: Json) => p.id);
    expect(await only()).toEqual([me.person.id]);
    // and nobody who couldn't change that password
    const [, , eds] = await call(srv.port, "POST", "/api/auth/login", { login: "ed@agency.mil", password: "eds own pass" });
    expect((await call(srv.port, "GET", "/api/people?limit=50", undefined, eds))[1].people.map((p: Json) => p.id)).toContain(me.person.id);
    expect(await only(eds)).toEqual([]);
    // with a second admin who has a password, it may
    await call(srv.port, "POST", "/api/people", { login: "di@agency.mil", password: "temporary4", role: "admin" }, admin);
    expect(await only()).toEqual([]);
    expect((await off())[1].has_password).toBe(false);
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

describe("AccountsTakeoverTest", () => {
  let tmp = "", srv: Server, admin = "";
  const H = {};
  beforeAll(async () => {
    tmp = tempDir();
    srv = await startServer(tmp, ["--local-accounts", "--admins", "boss@agency.mil", "--trust-user-header", "Remote-User", "--trusted-proxies", "127.0.0.1"]);
    const code = readFileSync(join(tmp, "setup-code.txt"), "utf8").trim();
    admin = (await call(srv.port, "POST", "/api/auth/setup", { code, login: "root@agency.mil", name: "Root", password: "correct horse" }, "", H))[2];
  });
  afterAll(async () => { await stopServer(srv); removeDir(tmp) });

  test("a PM sets passwords only for members, and can't create an --admins account", async () => {
    const [, t] = await call(srv.port, "POST", "/api/teams", { name: "Ops" }, admin, H);
    const add = async (login: string, role: string) => (await call(srv.port, "POST", "/api/people", { login, password: "temporary1", role, team_id: t.id }, admin, H))[1];
    const pm = await add("pm@agency.mil", "pm"), pm2 = await add("pm2@agency.mil", "pm"), mem = await add("mem@agency.mil", "member");
    await add("adm@agency.mil", "admin");
    const adm = (await call(srv.port, "GET", "/api/people", undefined, admin, H))[1].find((p: Json) => p.login === "adm@agency.mil");
    const [, , pmc] = await call(srv.port, "POST", "/api/auth/login", { login: "pm@agency.mil", password: "temporary1" }, "", H);
    await call(srv.port, "POST", "/api/auth/password", { current: "", password: "pms own pass" }, pmc, H);
    const [, , s] = await call(srv.port, "POST", "/api/auth/login", { login: "pm@agency.mil", password: "pms own pass" }, "", H);
    expect((await call(srv.port, "PUT", `/api/people/${mem.id}/password`, { password: "temporary2" }, s, H))[0]).toBe(200);
    for (const id of [pm2.id, adm.id]) {
      expect((await call(srv.port, "PUT", `/api/people/${id}/password`, { password: "temporary2" }, s, H))[1])
        .toEqual({ error: "Only an admin or the person's PM can set their password" });
    }
    expect(pm.role).toBe("pm");
    expect((await call(srv.port, "POST", "/api/people", { login: "BOSS@agency.mil", password: "temporary1" }, s, H))[1])
      .toEqual({ error: "Only an admin can add someone --admins lists" });
    // Usernames are matched without case: a second MEM@ would be a second way into one name.
    expect((await call(srv.port, "POST", "/api/people", { login: "MEM@agency.mil", password: "temporary1" }, admin, H))[1])
      .toEqual({ error: "Someone with that username already exists" });
  });

  test("when the proxy first signs someone in, the password made for that name stops working", async () => {
    await call(srv.port, "POST", "/api/people", { login: "dee@agency.mil", password: "temporary1" }, admin, H);
    const [, , dee] = await call(srv.port, "POST", "/api/auth/login", { login: "dee@agency.mil", password: "temporary1" }, "", H);
    await call(srv.port, "POST", "/api/auth/password", { current: "", password: "dees own pass" }, dee, H);
    expect((await call(srv.port, "GET", "/api/me", undefined, dee, H))[0]).toBe(200);
    expect((await call(srv.port, "GET", "/api/me", undefined, "", { "Remote-User": "dee@agency.mil" }))[0]).toBe(200);
    expect((await call(srv.port, "GET", "/api/me", undefined, dee, H))[0]).toBe(401);
    expect((await call(srv.port, "POST", "/api/auth/login", { login: "dee@agency.mil", password: "dees own pass" }, "", H))[0]).toBe(401);
    const d = (await call(srv.port, "GET", "/api/people", undefined, admin, H))[1].find((p: Json) => p.login === "dee@agency.mil");
    expect(d.has_password).toBe(false);
  });
});
