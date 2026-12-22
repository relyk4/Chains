// TokensTest: access tokens (#707): the Access tokens module, making, listing and revoking tokens, and /ext/api/… run
// as the token's owner, with demo sign-in's sample people and with built-in sign-in alone.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ADA, demoServer, http, inOrder, MO, PAT, plan, removeDir, startServer, stopServer, tempDir, today, type Json, type Server } from "./helpers";

const REFUSED = { error: "A token can't do that; sign in to the page" };
const ASK = 'Bearer realm="Relyk Chains"', BAD = `${ASK}, error="invalid_token"`;
const SECRET = /^rct_[A-Za-z0-9_-]{32}$/;

/** [status, body, WWW-Authenticate] for a request to `path` with `token` as its bearer and any other headers. */
async function ext(port: number, token: string | null, method: string, path: string, body?: Json, headers: Record<string, string> = {}): Promise<[number, Json, string | null]> {
  const r = await http(port, method, path, {
    body: body === undefined ? null : JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(token === null ? {} : { Authorization: `Bearer ${token}` }), ...headers },
  });
  return [r.status, r.body, r.headers.get("www-authenticate")];
}

describe("TokensTest", () => {
  const d = demoServer();
  const { call, as } = d;
  const tok: Record<string, Json> = {};
  const x = (who: string, method: string, path: string, body?: Json, headers?: Record<string, string>) => ext(d.port, tok[who].token, method, path, body, headers);

  inOrder({
    async test_1_off_until_an_admin_turns_it_on() {
      expect(await call(MO, "GET", "/api/tokens")).toEqual([404, { error: "Unknown endpoint" }]);
      expect(await ext(d.port, "rct_" + "a".repeat(32), "GET", "/ext/api/plans")).toEqual([404, { error: "Not found" }, null]);
      expect(await call(PAT, "PATCH", "/api/modules/tokens", { on: true })).toEqual([403, { error: "Only an admin can change modules" }]);
      expect((await as(ADA, "PATCH", "/api/modules/tokens", { on: true })).on).toBe(true);
      const a = await as(ADA, "GET", "/api/audit?limit=1");
      expect(a.entries.map((e: Json) => [e.action, e.target, e.before, e.after])).toEqual([["module", "Access tokens", "Off", "On"]]);
    },

    async test_2_make_a_token_and_see_it_once() {
      for (const [body, msg] of [[{ name: " ", expires: null }, "Token name can't be blank"], [{ name: 3, expires: null }, "Token name must be text"],
        [{ name: "x" }, "expires must be a date, YYYY-MM-DD, or null for never"], [{ name: "x", expires: "soon" }, "expires must be a date, YYYY-MM-DD, or null for never"],
        [{ name: "x", expires: "2001-01-01" }, "The expiry date has passed"]] as const) {
        expect(await call(MO, "POST", "/api/tokens", body)).toEqual([400, { error: msg }]);
      }
      tok[MO] = await as(MO, "POST", "/api/tokens", { name: "  Claude ", expires: null });
      expect(tok[MO]).toEqual({ id: expect.any(Number), name: "Claude", created: expect.any(Number), expires: null, last_used: null, expired: false, token: expect.stringMatching(SECRET) });
      // An expiry of today works through the end of the day.
      tok[ADA] = await as(ADA, "POST", "/api/tokens", { name: "Script", expires: today() });
      tok[PAT] = await as(PAT, "POST", "/api/tokens", { name: "Pat's", expires: "2099-12-31" });
      expect(await as(MO, "GET", "/api/tokens")).toEqual([{ id: tok[MO].id, name: "Claude", created: tok[MO].created, expires: null, last_used: null, expired: false }]);
      const a = await as(ADA, "GET", "/api/audit?limit=3&action=token_add");
      expect(a.entries.map((e: Json) => [e.who, e.target, e.before, e.after])).toEqual([
        ["Pat Manager", "Pat Manager", "", "\"Pat's\", expires 2099-12-31"],
        ["Ada Admin", "Ada Admin", "", `"Script", expires ${today()}`],
        ["Mo Member", "Mo Member", "", "\"Claude\", never expires"]]);
    },

    async test_3_a_token_acts_as_its_owner_and_nobody_else() {
      expect((await x(MO, "GET", "/ext/api/me"))[1].person.login).toBe(MO);
      // The page's ways of saying who are ignored on /ext/.
      expect((await x(MO, "GET", "/ext/api/me", undefined, { "X-Demo-User": ADA, "X-User": "Ada" }))[1].person.login).toBe(MO);
      expect((await ext(d.port, null, "GET", "/ext/api/me", undefined, { "X-Demo-User": ADA }))[0]).toBe(401);
      // A token on /api/ counts for nothing.
      expect((await ext(d.port, tok[MO].token, "GET", "/api/me"))[0]).toBe(401);
      // The member's own limits, in the API's own words.
      expect(await x(MO, "PATCH", "/ext/api/modules/calendar", { on: false })).toEqual([403, { error: "Only an admin can change modules" }, null]);
      expect((await x(ADA, "GET", "/ext/api/audit?limit=1"))[0]).toBe(200);
      expect((await x(MO, "GET", "/ext/api/audit"))[0]).toBe(403);
      // Time off, as the epic's first example: made and moved through the token, recorded as the owner's.
      const o = (await x(MO, "POST", "/ext/api/ooo", { start: "2030-12-22", end: "2030-12-22", note: "PTO" }))[1];
      const [code, moved] = await x(MO, "PATCH", `/ext/api/ooo/${o.id}`, { start: "2030-12-29", end: "2030-12-29", rev: o.rev });
      expect([code, moved.start, moved.person_id]).toEqual([200, "2030-12-29", o.person_id]);
      // Plans: made and read through the token.
      const pl = (await x(PAT, "POST", "/ext/api/plans", { name: "Via token" }))[1];
      expect((await x(PAT, "GET", `/ext/api/plans/${pl.id}`))[1].name).toBe("Via token");
      // Unknown paths answer as under /api/; anything outside /ext/api/ is not there.
      expect(await x(MO, "GET", "/ext/api/nope")).toEqual([404, { error: "Unknown endpoint" }, null]);
      expect((await x(MO, "GET", "/ext/index.html"))[0]).toBe(404);
      expect((await x(MO, "GET", "/ext/api/tokens"))[1]).toEqual(REFUSED);
      expect((await as(MO, "GET", "/api/tokens"))[0].last_used).toEqual(expect.any(Number));
    },

    async test_4_what_a_token_can_never_do() {
      for (const [m, path] of [["GET", "/ext/api/tokens"], ["POST", "/ext/api/tokens"], ["DELETE", `/ext/api/tokens/${tok[ADA].id}`],
        ["POST", "/ext/api/auth/login"], ["POST", "/ext/api/auth/password"], ["PUT", "/ext/api/people/1/password"], ["DELETE", "/ext/api/people/1/password"],
        ["PATCH", "/ext/api/modules/tokens"]] as const) {
        expect([m, path, await x(ADA, m, path, m === "GET" ? undefined : { on: false })]).toEqual([m, path, [403, REFUSED, null]]);
      }
      expect((await x(ADA, "GET", "/ext/api/modules"))[0]).toBe(200);
      expect((await as(ADA, "GET", "/api/modules")).find((m: Json) => m.id === "tokens").on).toBe(true);
    },

    async test_5_missing_or_wrong_tokens_get_401() {
      expect(await ext(d.port, null, "GET", "/ext/api/plans")).toEqual([401, { error: "Send an access token: Authorization: Bearer <token>" }, ASK]);
      expect(await ext(d.port, null, "GET", "/ext/api/plans", undefined, { Authorization: "Basic abc" })).toEqual([401, { error: "Send an access token: Authorization: Bearer <token>" }, ASK]);
      expect(await ext(d.port, "rct_" + "b".repeat(32), "GET", "/ext/api/plans")).toEqual([401, { error: "Unknown access token" }, BAD]);
      expect(await ext(d.port, tok[MO].token + "x", "GET", "/ext/api/plans")).toEqual([401, { error: "Unknown access token" }, BAD]);
    },

    async test_6_revoke_yours_and_admins_revoke_anyones() {
      expect(await call(MO, "DELETE", `/api/tokens/${tok[PAT].id}`)).toEqual([404, { error: "Token not found" }]);
      expect(await call(MO, "GET", "/api/tokens?all=1")).toEqual([403, { error: "Only an admin can see everyone's tokens" }]);
      const all = await as(ADA, "GET", "/api/tokens?all=1");
      expect(all.map((t: Json) => [t.name, t.person.name, t.person.role])).toEqual([["Pat's", "Pat Manager", "pm"], ["Script", "Ada Admin", "admin"], ["Claude", "Mo Member", "member"]]);
      expect(await as(ADA, "DELETE", `/api/tokens/${tok[PAT].id}`)).toEqual({ ok: true });
      expect(await x(PAT, "GET", "/ext/api/plans")).toEqual([401, { error: "This access token was revoked" }, BAD]);
      expect(await call(ADA, "DELETE", `/api/tokens/${tok[PAT].id}`)).toEqual([404, { error: "Token not found" }]);
      expect(await as(PAT, "GET", "/api/tokens")).toEqual([]);
      const a = await as(ADA, "GET", "/api/audit?limit=1");
      expect(a.entries.map((e: Json) => [e.who, e.action, e.target, e.before, e.after])).toEqual([["Ada Admin", "token_revoke", "Pat Manager", "\"Pat's\", expires 2099-12-31", "Revoked"]]);
    },

    async test_7_off_stops_every_token_and_on_brings_them_back() {
      await as(ADA, "PATCH", "/api/modules/tokens", { on: false });
      expect(await x(MO, "GET", "/ext/api/plans")).toEqual([404, { error: "Not found" }, null]);
      expect(await call(MO, "GET", "/api/tokens")).toEqual([404, { error: "Unknown endpoint" }]);
      await as(ADA, "PATCH", "/api/modules/tokens", { on: true });
      expect((await x(MO, "GET", "/ext/api/plans"))[0]).toBe(200);
    },

    async test_8_kept_to_pms_and_admins_stops_members_tokens() {
      await as(ADA, "PATCH", "/api/modules/tokens", { access: "pm" });
      expect(await x(MO, "GET", "/ext/api/plans")).toEqual([403, { error: "Only PMs and admins can use Access tokens" }, null]);
      expect(await call(MO, "GET", "/api/tokens")).toEqual([403, { error: "Only PMs and admins can use Access tokens" }]);
      expect((await x(ADA, "GET", "/ext/api/plans"))[0]).toBe(200);
      await as(ADA, "PATCH", "/api/modules/tokens", { access: "all" });
      expect((await x(MO, "GET", "/ext/api/plans"))[0]).toBe(200);
    },

    async test_9_a_token_never_shows_its_owner_on_a_plan() {
      const pid = (await as(ADA, "POST", "/api/plans", { name: "Seen" })).id;
      await x(ADA, "GET", `/ext/api/plans?open=${pid}`);
      await as(MO, "GET", `/api/plans?open=${pid}`);
      const row = (await as(PAT, "GET", `/api/plans?open=${pid}`)).find((p: Json) => p.id === pid);
      expect(row.viewers.map((v: Json) => v.name)).toEqual(["Mo Member"]);
    },

    async test_a_history_says_a_token_made_the_change() {
      const MO_VIA = 'Mo Member (via token "Claude")', ADA_VIA = 'Ada Admin (via token "Script")';
      // The Calendar's history (test_3's time off): by, the summary and via_token. Changes made in the page don't have it.
      const h = await as(ADA, "GET", "/api/team/history?limit=20");
      const ooo = h.find((c: Json) => c.kind === "ooo");
      expect([ooo.by, ooo.via_token, ooo.summary.startsWith(MO_VIA + " ")]).toEqual([MO_VIA, { name: "Claude" }, true]);
      expect(h.find((c: Json) => c.kind === "module").via_token).toBeNull();
      // A plan: its versions, its change log and its saved-by, and the 409 someone else gets.
      const made = await as(ADA, "POST", "/api/plans", { name: "Logged", data: plan() });
      const [, saved] = await x(ADA, "PUT", `/ext/api/plans/${made.id}`, { data: plan("Renamed obj"), base_rev: made.rev });
      expect((await as(ADA, "GET", `/api/plans/${made.id}/versions`))[0].user).toBe(ADA_VIA);
      expect((await as(ADA, "GET", `/api/plans/${made.id}/changes`))[0].user).toBe(ADA_VIA);
      const [code, conflict] = await call(ADA, "PUT", `/api/plans/${made.id}`, { data: plan("Mine"), base_rev: made.rev });
      expect([code, conflict.updated_by, conflict.rev]).toEqual([409, ADA_VIA, saved.rev]);
      // A comment, beside its author, and the audit log.
      const [, c] = await x(MO, "POST", `/ext/api/plans/${made.id}/items/t1/comments`, { body: "Looks late" });
      expect(c.by_name).toBe(MO_VIA);
      await x(ADA, "PATCH", "/ext/api/modules/calendar", { options: { week_monday: true } });
      await as(ADA, "PATCH", "/api/modules/calendar", { options: { week_monday: false } });
      const a = (await as(ADA, "GET", "/api/audit?limit=2")).entries.map((e: Json) => [e.who, e.action]);
      expect(a).toEqual([["Ada Admin", "module_option"], [ADA_VIA, "module_option"]]);
      // Revoked, the token's name stays where it was recorded.
      await as(MO, "DELETE", `/api/tokens/${tok[MO].id}`);
      expect((await as(ADA, "GET", "/api/team/history?limit=50")).find((x: Json) => x.kind === "ooo").by).toBe(MO_VIA);
      expect((await as(ADA, "GET", `/api/plans/${made.id}/items/t1/comments`)).comments[0].by_name).toBe(MO_VIA);
      tok[MO] = await as(MO, "POST", "/api/tokens", { name: "Claude", expires: null });
    },

    async test_z_guessing_is_locked_out() {
      // test_5 sent two unknown tokens already: 30 in all lock the address out, the right token included.
      const codes = [];
      for (let i = 0; i < 29; i++) codes.push((await ext(d.port, `rct_${String(i).padStart(32, "g")}`, "GET", "/ext/api/plans"))[0]);
      expect([codes.filter(c => c === 401).length, codes.at(-1)]).toEqual([28, 429]);
      expect(await x(MO, "GET", "/ext/api/plans")).toEqual([429, { error: "Too many tries: wait 15 minutes and try again" }, null]);
      // The page itself is unaffected.
      expect((await call(MO, "GET", "/api/plans"))[0]).toBe(200);
    },
  }, test);
});

// Built-in sign-in beside a sign-in proxy (#712): a token works whichever way its owner signs in, and on /ext/ the
// proxy's header names nobody, even from a trusted proxy's address.
describe("TokensBesideProxyTest", () => {
  let tmp: string, srv: Server;
  const H = { "X-Forwarded-Email": "pat@corp.example" };

  beforeAll(async () => {
    tmp = tempDir();
    srv = await startServer(tmp, ["--local-accounts", "--trust-user-header", "X-Forwarded-Email", "--trusted-proxies", "127.0.0.1"]);
  });

  afterAll(async () => {
    await stopServer(srv);
    removeDir(tmp);
  });

  test("a token works for a password account and for a proxy sign-in", async () => {
    const code = readFileSync(join(tmp, "setup-code.txt"), "utf8").trim();
    const root = (await page(srv.port, "POST", "/api/auth/setup", { code, login: "root", name: "Root", password: "correct horse" }))[2];
    await page(srv.port, "PATCH", "/api/modules/tokens", { on: true }, root);
    const mine = (await page(srv.port, "POST", "/api/tokens", { name: "Local", expires: null }, root))[1].token;
    const viaProxy = (await http(srv.port, "POST", "/api/tokens", { body: JSON.stringify({ name: "Proxy", expires: null }), headers: { "Content-Type": "application/json", ...H } })).body.token;
    expect((await ext(srv.port, mine, "GET", "/ext/api/me"))[1].person.login).toBe("root");
    expect((await ext(srv.port, viaProxy, "GET", "/ext/api/me", undefined, { "X-Forwarded-Email": "root" }))[1].person.login).toBe("pat@corp.example");
    expect((await ext(srv.port, null, "GET", "/ext/api/me", undefined, H))[0]).toBe(401);
  });
});

/** [status, body, session cookie "planner_session=…" or ""] with built-in sign-in. */
async function page(port: number, method: string, path: string, body?: Json, cookie = ""): Promise<[number, Json, string]> {
  const r = await http(port, method, path, {
    body: body === undefined ? null : JSON.stringify(body), headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
  });
  return [r.status, r.body, (r.headers.get("set-cookie") ?? "").split(";")[0] ?? ""];
}

describe("TokensLocalTest", () => {
  let tmp: string, srv: Server, admin = "", ana = "", anaId = 0;
  const anaTok: Json = {};

  beforeAll(async () => {
    tmp = tempDir();
    srv = await startServer(tmp, ["--local-accounts"]);
    const code = readFileSync(join(tmp, "setup-code.txt"), "utf8").trim();
    admin = (await page(srv.port, "POST", "/api/auth/setup", { code, login: "root", name: "Root", password: "correct horse" }))[2];
    await page(srv.port, "PATCH", "/api/modules/tokens", { on: true }, admin);
    anaId = (await page(srv.port, "POST", "/api/people", { login: "ana", name: "Ana", password: "temporary1" }, admin))[1].id;
    ana = (await page(srv.port, "POST", "/api/auth/login", { login: "ana", password: "temporary1" }))[2];
    await page(srv.port, "POST", "/api/auth/password", { current: "", password: "anas own pass" }, ana);
    Object.assign(anaTok, (await page(srv.port, "POST", "/api/tokens", { name: "Claude", expires: null }, ana))[1]);
  });

  afterAll(async () => {
    await stopServer(srv);
    removeDir(tmp);
  });

  test("built-in sign-in alone is enough: a token works, a cookie doesn't count on /ext/", async () => {
    expect(anaTok.token).toMatch(SECRET);
    const [code, me] = await ext(srv.port, anaTok.token, "GET", "/ext/api/me");
    expect([code, me.person.login]).toEqual([200, "ana"]);
    expect((await ext(srv.port, anaTok.token, "GET", "/ext/api/health"))[1].local).toEqual({ setup: false, via: "token", must_change: false });
    expect((await ext(srv.port, null, "GET", "/ext/api/plans", undefined, { Cookie: ana }))[0]).toBe(401);
    expect(await ext(srv.port, anaTok.token, "GET", "/api/plans")).toEqual([401, { error: "Not signed in" }, null]);
  });

  test("a token adds someone only without a password: they can't sign in until one is set in the page (#721)", async () => {
    const root = (await page(srv.port, "POST", "/api/tokens", { name: "Script", expires: null }, admin))[1].token as string;
    expect(await ext(srv.port, root, "POST", "/ext/api/people", { login: "eve", password: "temporary9" })).toEqual([403, REFUSED, null]);
    const [code, eve] = await ext(srv.port, root, "POST", "/ext/api/people", { login: "eve", name: "Eve" });
    expect([code, eve.login, eve.has_password]).toEqual([201, "eve", false]);
    expect((await page(srv.port, "POST", "/api/auth/login", { login: "eve", password: "temporary9" }))[0]).toBe(401);
    const audit = (await page(srv.port, "GET", "/api/audit?action=person_add", undefined, admin))[1].entries[0];
    expect([audit.who, audit.target]).toEqual(['Root (via token "Script")', "Eve"]);
    // The AI tool does the same, and is offered only here, with built-in sign-in.
    const mcp = async (method: string, params: Json) => (await http(srv.port, "POST", "/ext/mcp", { body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25", Authorization: `Bearer ${root}` } })).body.result;
    expect((await mcp("tools/list", {})).tools.some((t: Json) => t.name === "team_add_person")).toBe(true);
    const r = await mcp("tools/call", { name: "team_add_person", arguments: { login: "fay", name: "Fay" } });
    expect([r.isError, r.structuredContent.person.can_sign_in]).toEqual([false, false]);
    // A member can't add anyone; sign-in stays the person's.
    expect((await ext(srv.port, anaTok.token, "POST", "/ext/api/people", { login: "gus" }))[0]).toBe(403);
    expect(await ext(srv.port, anaTok.token, "POST", "/ext/api/auth/logout", {})).toEqual([403, REFUSED, null]);
  });

  test("the page itself still needs the password sign-in", async () => {
    const r = await http(srv.port, "GET", "/api/plans", { headers: { Authorization: `Bearer ${anaTok.token}` } });
    expect([r.status, r.body]).toEqual([401, { error: "Not signed in" }]);
  });

  test("a temporary password stops the token until a new one is picked; password sign-in off stops it", async () => {
    await page(srv.port, "PUT", `/api/people/${anaId}/password`, { password: "temporary2" }, admin);
    expect(await ext(srv.port, anaTok.token, "GET", "/ext/api/plans")).toEqual([403, { error: "Change your temporary password first", must_change: true }, null]);
    ana = (await page(srv.port, "POST", "/api/auth/login", { login: "ana", password: "temporary2" }))[2];
    await page(srv.port, "POST", "/api/auth/password", { current: "", password: "anas newer pass" }, ana);
    expect((await ext(srv.port, anaTok.token, "GET", "/ext/api/plans"))[0]).toBe(200);
    await page(srv.port, "DELETE", `/api/people/${anaId}/password`, {}, admin);
    expect(await ext(srv.port, anaTok.token, "GET", "/ext/api/plans")).toEqual([401, { error: "This access token's owner can't sign in any more" }, BAD]);
  });
});
