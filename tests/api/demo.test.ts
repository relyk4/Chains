// DemoUsersTest: demo sign-in (--demo-users), where the page picks a sample person through X-Demo-User.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { freePort, inOrder, plan, removeDir, request, runServer, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

const ADMIN = "ada@demo.example", PM = "pat@demo.example", MEMBER = "mo@demo.example";

describe("DemoUsersTest", () => {
  let tmp: string;
  let srv: Server;
  let port: number;

  beforeAll(async () => {
    tmp = tempDir();
    srv = await startServer(tmp, [], { PLANNER_DEMO_USERS: "1" });
    port = srv.port;
  });

  afterAll(async () => {
    await stopServer(srv);
    removeDir(tmp);
  });

  /** A request acting as one sample person; X-User claims someone else and must be ignored. */
  async function as(id: string, method: string, path: string, body?: Json): Promise<Json> {
    const [code, r] = await request(port, method, path, body, { "X-Demo-User": id, "X-User": "Mallory" });
    expect([code < 300, r]).toEqual([true, r]);
    return r;
  }

  inOrder({
    async test_health_lists_the_sample_people_and_who_you_are() {
      const h = await as(PM, "GET", "/api/health");
      expect([h.signin, h.user, h.demo.team]).toEqual([true, "Pat Manager", "Data platform"]);
      const roles = h.demo.people.map((p: Json) => p.role);
      expect(roles.filter((r: string) => r === "admin").length).toBe(1);
      expect(roles.filter((r: string) => r === "pm").length).toBe(1);
      expect(h.demo.people.filter((p: Json) => p.team === "Data platform" && p.role === "member").length).toBe(2);
      expect(h.demo.people.filter((p: Json) => p.team === null).length).toBe(1);
      expect(h.demo.seeded.map((s: Json) => s.step)).toEqual(["team", "people", "ooo", "sprints", "velocity", "floating", "types", "groups", "pto", "pis"]);
    },

    async test_each_person_is_recorded_under_their_own_name() {
      const p = await as(ADMIN, "POST", "/api/plans", { name: "Shared", data: plan() });
      expect(p.updated_by).toBe("Ada Admin");
      await as(MEMBER, "PUT", "/api/plans/" + p.id, { data: plan("Renamed"), base_rev: p.rev });
      const vs = await as(PM, "GET", `/api/plans/${p.id}/versions`);
      expect(vs.map((v: Json) => v.user)).toEqual(["Mo Member", "Ada Admin"]);
      const list = await as(PM, "GET", "/api/plans");
      expect(list.find((x: Json) => x.id === p.id).updated_by).toBe("Mo Member");
    },

    async test_unknown_or_missing_person_is_refused() {
      for (const headers of [{}, { "X-User": "Mallory" }, { "X-Demo-User": "mallory@demo.example" }, { "Remote-User": ADMIN }] as Record<string, string>[]) {
        const [code, r] = await request(port, "GET", "/api/plans", undefined, headers);
        expect([headers, code]).toEqual([headers, 401]);
        expect(r.error).toContain("X-Demo-User");
      }
    },

    // The sample admin is the only one (#771): the role stays until another sample person is an admin, who counts
    // without having made a request yet, since demo sign-in lets anyone act as them.
    async test_the_only_admin_keeps_the_role() {
      const people = await as(ADMIN, "GET", "/api/people"), id = (login: string) => people.find((p: Json) => p.login === login).id;
      const [code, r] = await request(port, "PATCH", `/api/people/${id(ADMIN)}`, { role: "member" }, { "X-Demo-User": ADMIN });
      expect([code, r.error]).toEqual([400, "This is the only admin who can sign in. Make another admin first: without one, nobody can manage people, modules or access"]);
      expect((await as(ADMIN, "PATCH", `/api/people/${id("sam@demo.example")}`, { role: "admin" })).role).toBe("admin");
      expect((await as(ADMIN, "PATCH", `/api/people/${id(ADMIN)}`, { role: "member" })).role).toBe("member");
      await as("sam@demo.example", "PATCH", `/api/people/${id(ADMIN)}`, { role: "admin" });
      expect((await as(ADMIN, "PATCH", `/api/people/${id("sam@demo.example")}`, { role: "member" })).role).toBe("member");
    },

    async test_restart_does_not_seed_again() {
      const before = (await as(ADMIN, "GET", "/api/health")).demo.seeded;
      await stopServer(srv);
      srv = await startServer(tmp, ["--demo-users"]);
      port = srv.port;
      expect((await as(ADMIN, "GET", "/api/health")).demo.seeded).toEqual(before);
    },
  }, test);
});

describe("DemoUsersOffTest", () => {
  test("without the setting the demo header is ignored and nothing is seeded", async () => {
    const tmp = tempDir();
    const srv = await startServer(tmp);
    try {
      const [, h] = await request(srv.port, "GET", "/api/health", undefined, { "X-Demo-User": ADMIN });
      expect([h.signin, h.user, h.demo]).toEqual([undefined, undefined, undefined]);
      const [code, p] = await request(srv.port, "POST", "/api/plans", { name: "P", data: plan() }, { "X-Demo-User": ADMIN, "X-User": "Typed" });
      expect([code, p.updated_by]).toEqual([201, "Typed"]);
    } finally {
      await stopServer(srv);
    }
    const con = new Database(tmp + "/planner.db", { readonly: true });
    expect(con.query("SELECT name FROM sqlite_master WHERE name='demo_seed'").get()).toBeNull();
    con.close();
    removeDir(tmp);
  });

  test("refuses to start alongside a real sign-in proxy", async () => {
    const tmp = tempDir();
    try {
      for (const [args, env] of [[["--demo-users", "--trust-user-header", "Remote-User"], {}],
        [["--trust-user-header", "Remote-User"], { PLANNER_DEMO_USERS: "1" }],
        [["--demo-users"], { PLANNER_USER_HEADER: "Remote-User" }]] as [string[], Record<string, string>][]) {
        const r = await runServer(["--port", String(freePort()), "--data", tmp, ...args], env);
        expect(r.code).not.toBe(0);
        expect(r.stderr).toContain("--demo-users can't be used with --trust-user-header");
      }
    } finally {
      removeDir(tmp);
    }
  });
});
