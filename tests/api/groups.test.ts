// GroupsTest: teams from sign-in groups (#212), with 300 people signed in. The group-to-team and PM-group mapping, the
// per-team mode (from group or managed in Chains), the role from a group, the people list's search, filters and
// pages, the inactive and mapped-only filters, and who may change what. Also demo sign-in's sample groups.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ADA, demoServer, freePort, inOrder, NIA, removeDir, request, runServer, startServer, stopServer, tempDir, type Json, type Server } from "./helpers";

const ROOT = "root@agency.mil", DP = "/teams/data-platform", DP_PM = "/teams/data-platform/pms";
const user = (i: number) => `user${String(i).padStart(3, "0")}@agency.mil`;

describe("GroupsTest", () => {
  let tmp: string;
  let srv: Server;
  let port: number;
  const teams: Record<string, number> = {};
  const ids: Record<string, number> = {};

  beforeAll(async () => {
    tmp = tempDir();
    srv = await startServer(tmp, ["--trust-user-header", "Remote-User", "--groups-header", "X-Groups", "--admins", ROOT]);
    port = srv.port;
  });
  afterAll(async () => {
    await stopServer(srv);
    removeDir(tmp);
  });

  // Each person's groups as the proxy last sent them: every request carries them, as through a real proxy.
  const has = new Map<string, string[]>();
  const call = (who: string, method: string, path: string, body?: Json, groups?: string[]) => {
    if (groups) has.set(who, groups);
    const g = has.get(who);
    return request(port, method, path, body, { "Remote-User": who, ...(g ? { "X-Groups": g.join(",") } : {}) });
  };
  async function as(who: string, method: string, path: string, body?: Json, groups?: string[]): Promise<Json> {
    const [code, r] = await call(who, method, path, body, groups);
    expect([code < 300, r]).toEqual([true, r]);
    return r;
  }
  async function refused(who: string, method: string, path: string, body: Json, code = 403): Promise<string> {
    const [c, r] = await call(who, method, path, body);
    expect([c, typeof r.error]).toEqual([code, "string"]);
    return r.error as string;
  }
  /** user000-007 are in the team's group, user008 in its PM group too, the rest in none. */
  const groupsOf = (i: number) => (i < 8 ? [DP, "/chains-users"] : i === 8 ? [DP, DP_PM] : ["/chains-users"]);
  async function signInAll() {
    for (let i = 0; i < 300; i += 50) {
      await Promise.all(Array.from({ length: 50 }, (_, j) => as(user(i + j), "GET", "/api/me", undefined, groupsOf(i + j))));
    }
  }
  const me = async (i: number, groups = groupsOf(i)) => (await as(user(i), "GET", "/api/me", undefined, groups)).person;

  inOrder({
    async test_01_three_hundred_sign_ins_and_no_mapping_yet() {
      teams.dp = (await as(ROOT, "POST", "/api/teams", { name: "Data platform" })).id;
      teams.web = (await as(ROOT, "POST", "/api/teams", { name: "Web" })).id;
      await signInAll();
      for (const i of [0, 8, 9]) ids[i] = (await me(i)).id;
      // Nobody is on a team until a team follows its group.
      const t = (await as(ROOT, "GET", "/api/teams")).find((x: Json) => x.id === teams.dp);
      expect([t.size, t.group, t.pm_group, t.source, t.follows]).toEqual([0, null, null, "chains", false]);
      expect((await as(ROOT, "GET", "/api/teams/settings"))).toEqual({ inactive_days: 0, mapped_only: false, groups: true });
    },

    async test_02_only_an_admin_maps_groups() {
      await as(ROOT, "PATCH", `/api/people/${ids[9]}`, { team_id: teams.web, role: "pm" });
      await refused(user(9), "PATCH", `/api/teams/${teams.web}`, { group: "/teams/web" });
      expect(await refused(ROOT, "PATCH", `/api/teams/${teams.dp}`, { source: "group" }, 400)).toBe("Name the team's group before it can follow it");
      await refused(ROOT, "PATCH", `/api/teams/${teams.dp}`, { group: "a,b" }, 400);
      await refused(ROOT, "PATCH", `/api/teams/${teams.dp}`, { source: "ldap" }, 400);
      await refused(ROOT, "PATCH", `/api/teams/${teams.dp}`, { group: DP, pm_group: DP }, 400);
      const t = await as(ROOT, "PATCH", `/api/teams/${teams.dp}`, { group: DP, pm_group: DP_PM });
      expect([t.group, t.pm_group, t.source, t.follows]).toEqual([DP, DP_PM, "chains", false]);
      // A group maps to one team.
      expect(await refused(ROOT, "PATCH", `/api/teams/${teams.web}`, { group: DP_PM }, 400)).toBe(`${DP_PM} is already mapped to Data platform`);
      // Mapped but managed in Chains: a sign-in moves nobody.
      expect((await me(0)).team_id).toBeNull();
    },

    async test_03_a_team_that_follows_its_group_fills_at_sign_in() {
      const t = await as(ROOT, "PATCH", `/api/teams/${teams.dp}`, { source: "group" });
      expect([t.source, t.follows]).toEqual(["group", true]);
      await signInAll();
      const p0 = await me(0), p8 = await me(8), p20 = await me(20);
      expect([p0.team_id, p0.role, p8.team_id, p8.role, p20.team_id, p20.role]).toEqual([teams.dp, "member", teams.dp, "pm", null, "member"]);
      expect((await as(ROOT, "GET", "/api/teams")).find((x: Json) => x.id === teams.dp).size).toBe(9);
      // Team tools see only the team: the Calendar lists its nine people, and no one with no team.
      const cal = await as(user(8), "GET", "/api/ooo");
      expect([cal.team_id, cal.people.length]).toEqual([teams.dp, 9]);
      // The move is the server's, in History.
      const h = await as(ROOT, "GET", `/api/team/history?team=${teams.dp}&limit=500`);
      expect(h.some((c: Json) => c.summary === `The server added ${user(8)} to Data platform and made them a PM`)).toBe(true);
      expect(h.some((c: Json) => c.summary === "root@agency.mil made Data platform follow its group")).toBe(true);
    },

    async test_04_changing_groups_moves_people_at_their_next_sign_in() {
      // Leaves the PM group: still on the team, now a member. Leaves the team's group: no team.
      expect([(await me(8, [DP])).role, (await me(8, [DP])).team_id]).toEqual(["member", teams.dp]);
      expect((await me(0, ["/chains-users"])).team_id).toBeNull();
      // No header at all: no groups.
      expect((await request(port, "GET", "/api/me", undefined, { "Remote-User": user(1) }))[1].person.team_id).toBeNull();
      // Joins the groups: on the team, as its PM.
      const p = await me(20, [DP_PM]);
      expect([p.team_id, p.role]).toEqual([teams.dp, "pm"]);
      await me(0); await me(1); await me(8); await me(20, ["/chains-users"]);
      // Leaving by a group ends what they were let do on the team (#748), and the audit log says so.
      await as(ROOT, "PATCH", `/api/people/${ids[0]}`, { privs: [{ team_id: teams.dp, priv: "sprints" }] });
      expect((await me(0, ["/chains-users"])).privs).toEqual([]);
      expect((await as(ROOT, "GET", "/api/audit?action=privs")).entries[0]).toMatchObject({ who: "Sign-in groups", before: "Manage sprints (Data platform)", after: "None" });
      await me(0, groupsOf(0));
    },

    async test_05_manual_teams_are_untouched() {
      // On a team managed in Chains, groups don't move them, nor change their role.
      const p = await me(9, [DP, DP_PM]);
      expect([p.team_id, p.role]).toEqual([teams.web, "pm"]);
    },

    async test_06_a_following_team_cant_be_edited_by_hand() {
      expect(await refused(ROOT, "PATCH", `/api/people/${ids[0]}`, { team_id: teams.web })).toBe("Data platform follows its sign-in group: change the group instead");
      await refused(ROOT, "PATCH", `/api/people/${ids[0]}`, { team_id: null });
      await refused(ROOT, "PATCH", `/api/people/${ids[0]}`, { role: "pm" });
      // An admin can still make someone on it an admin, and take that back.
      expect((await as(ROOT, "PATCH", `/api/people/${ids[0]}`, { role: "admin" })).role).toBe("admin");
      expect((await as(ROOT, "PATCH", `/api/people/${ids[0]}`, { role: "member" })).role).toBe("member");
      const someone = (await as(ROOT, "GET", "/api/people?filter=none&q=user2&limit=1")).people[0];
      await refused(ROOT, "PATCH", `/api/people/${someone.id}`, { team_id: teams.dp });
      // The PM of a following team can't add anyone by hand either; names and capacity still change.
      const page = await as(user(8), "GET", "/api/people?filter=team&limit=50");
      expect(page.people.find((x: Json) => x.id === ids[0]).can).toEqual(["name", "capacity", "privs"]);
      expect((await as(user(8), "GET", `/api/people?filter=none&q=${encodeURIComponent(someone.login)}&limit=5`)).people[0].can).toEqual(["name"]);
      await as(user(8), "PATCH", `/api/people/${ids[0]}`, { name: "Zero" });
    },

    async test_07_the_list_searches_filters_and_pages() {
      const t0 = performance.now();
      const all = await as(user(9), "GET", "/api/people?filter=all&limit=25");
      expect([all.total, all.people.length, all.counts]).toEqual([301, 25, { team: 1, none: 291, all: 301 }]);
      const p2 = await as(user(9), "GET", "/api/people?filter=all&limit=25&offset=25");
      expect(p2.people[0].id).not.toBe(all.people[0].id);
      const last = await as(user(9), "GET", "/api/people?filter=all&limit=25&offset=300");
      expect(last.people.length).toBe(1);
      const hit = await as(user(9), "GET", "/api/people?filter=none&q=USER123&limit=25");
      expect([hit.total, hit.people[0].login]).toEqual([1, user(123)]);
      // An admin looks at any team.
      expect((await as(ROOT, "GET", `/api/people?filter=team&team=${teams.dp}&limit=25`)).total).toBe(9);
      await refused(ROOT, "GET", "/api/people?filter=mine&limit=5", undefined, 400);
      // Quick enough to type into: five pages of 300 people well under a second.
      expect(performance.now() - t0).toBeLessThan(1000);
      // Without limit, the list as before: everyone, as an array.
      expect((await as(user(9), "GET", "/api/people")).length).toBe(301);
    },

    async test_08_a_pm_finds_and_adds_someone() {
      const found = (await as(user(9), "GET", "/api/people?filter=none&q=user250&limit=25")).people[0];
      expect(found.can).toEqual(["name", "team"]);
      await as(user(9), "PATCH", `/api/people/${found.id}`, { team_id: teams.web, rev: found.rev });
      const page = await as(user(9), "GET", "/api/people?filter=team&limit=25");
      expect(page.people.map((x: Json) => x.login).sort()).toEqual([user(9), user(250)]);
      // Their groups don't take them off a team managed in Chains.
      expect((await me(250)).team_id).toBe(teams.web);
    },

    async test_09_only_an_admin_changes_who_is_listed() {
      await refused(user(9), "PATCH", "/api/teams/settings", { inactive_days: 30 });
      await refused(ROOT, "PATCH", "/api/teams/settings", { inactive_days: -1 }, 400);
      await refused(ROOT, "PATCH", "/api/teams/settings", { mapped_only: "yes" }, 400);
      expect((await as(user(0), "GET", "/api/teams/settings")).inactive_days).toBe(0);
    },

    async test_10_inactive_people_are_hidden_but_stay_in_history() {
      // user100-149 last signed in 40 days ago.
      const con = new Database(tmp + "/planner.db");
      con.run("PRAGMA busy_timeout=5000");
      con.query("UPDATE people SET last_seen=last_seen-40*86400 WHERE login BETWEEN ? AND ?").run(user(100), user(149));
      con.query("UPDATE people SET last_seen=last_seen-40*86400 WHERE login=?").run(user(250));
      con.close();
      await as(ROOT, "PATCH", "/api/teams/settings", { inactive_days: 30 });
      const all = await as(user(9), "GET", "/api/people?filter=all&limit=25");
      expect([all.total, all.counts.none]).toEqual([251, 240]);
      expect((await as(user(9), "GET", "/api/people?q=user120&limit=5")).total).toBe(0);
      // Never hidden from their own team: Web's PM still sees user250, the admin (on no team) doesn't.
      expect((await as(user(9), "GET", "/api/people?q=user250&limit=5")).total).toBe(1);
      expect((await as(ROOT, "GET", "/api/people?filter=all&limit=1")).total).toBe(250);
      // History still names them, and they're back as soon as they sign in.
      const h = await as(ROOT, "GET", "/api/team/history?limit=500");
      expect(h.some((c: Json) => c.summary === `${user(120)} signed in for the first time`)).toBe(true);
      await me(120);
      expect((await as(user(9), "GET", "/api/people?q=user120&limit=5")).total).toBe(1);
      await as(ROOT, "PATCH", "/api/teams/settings", { inactive_days: 0 });
      expect((await as(user(9), "GET", "/api/people?filter=all&limit=1")).total).toBe(301);
    },

    async test_11_mapped_only_lists_people_on_a_team_or_in_a_mapped_group() {
      await as(ROOT, "PATCH", "/api/teams/settings", { mapped_only: true });
      // Data platform's 9 and Web's 2; the 289 in no mapped group (the admin too) aren't listed.
      const all = await as(user(9), "GET", "/api/people?filter=all&limit=25");
      expect([all.total, all.counts.none]).toEqual([11, 0]);
      // Someone in a mapped group but not on its team (it's managed in Chains now) is still listed.
      await as(ROOT, "PATCH", `/api/teams/${teams.dp}`, { source: "chains" });
      await me(30, [DP]);
      expect((await as(user(9), "GET", "/api/people?filter=none&limit=25")).people.map((x: Json) => x.login)).toContain(user(30));
      await as(ROOT, "PATCH", "/api/teams/settings", { mapped_only: false });
      const h = await as(ROOT, "GET", "/api/team/history?limit=5");
      expect(h.map((c: Json) => c.summary)).toContain("root@agency.mil listed everyone who signs in");
    },

    async test_12_groups_travel_in_an_admin_export() {
      const ex = await as(ROOT, "GET", "/api/export");
      const t = ex.team_data.teams.find((x: Json) => x.name === "Data platform");
      expect([t.group, t.pm_group, t.source]).toEqual([DP, DP_PM, "chains"]);
    },
  }, test);
});

describe("GroupsSettingsTest", () => {
  test("test_groups_header_needs_the_sign_in_header", async () => {
    const tmp = tempDir();
    try {
      let r = await runServer(["--port", String(freePort()), "--data", tmp, "--groups-header", "X-Groups"]);
      expect([r.code !== 0, r.stderr.includes("--groups-header is set by the sign-in proxy")]).toEqual([true, true]);
      r = await runServer(["--port", String(freePort()), "--data", tmp, "--trust-user-header", "Remote-User", "--groups-header", "remote-user"]);
      expect([r.code !== 0, r.stderr.includes("--groups-header must be another header")]).toEqual([true, true]);
    } finally {
      removeDir(tmp);
    }
  });

  test("test_a_team_left_in_group_mode_stays_editable_without_the_header", async () => {
    const tmp = tempDir();
    const h = { "Remote-User": ROOT };
    let s = await startServer(tmp, ["--trust-user-header", "Remote-User", "--groups-header", "X-Groups", "--admins", ROOT]);
    let id: number;
    try {
      id = (await request(s.port, "POST", "/api/teams", { name: "Data platform" }, h))[1].id;
      expect((await request(s.port, "PATCH", `/api/teams/${id}`, { group: DP, source: "group" }, h))[0]).toBe(200);
    } finally {
      await stopServer(s);
    }
    s = await startServer(tmp, ["--trust-user-header", "Remote-User", "--admins", ROOT]);
    try {
      const [c1, t1] = await request(s.port, "PATCH", `/api/teams/${id}`, { name: "Data" }, h);
      expect([c1, t1.name, t1.source, t1.follows]).toEqual([200, "Data", "group", false]);
      const [c2, t2] = await request(s.port, "PATCH", `/api/teams/${id}`, { source: "chains" }, h);
      expect([c2, t2.source]).toEqual([200, "chains"]);
    } finally {
      await stopServer(s);
      removeDir(tmp);
    }
  });

  test("test_without_groups_header_teams_cant_follow_groups", async () => {
    const tmp = tempDir();
    const s = await startServer(tmp, ["--trust-user-header", "Remote-User", "--admins", ROOT]);
    try {
      const h = { "Remote-User": ROOT };
      const [, t] = await request(s.port, "POST", "/api/teams", { name: "Data platform" }, h);
      const [code, r] = await request(s.port, "PATCH", `/api/teams/${t.id}`, { group: DP, source: "group" }, h);
      expect([code, r.error]).toEqual([400, "Teams from sign-in groups need the server's --groups-header setting"]);
      // A groups header sent anyway is ignored.
      const [, m] = await request(s.port, "GET", "/api/me", undefined, { "Remote-User": "kim@agency.mil", "X-Forwarded-Groups": DP });
      expect(m.person.team_id).toBeNull();
      expect((await request(s.port, "GET", "/api/teams/settings", undefined, h))[1].groups).toBe(false);
    } finally {
      await stopServer(s);
      removeDir(tmp);
    }
  });
});

describe("DemoGroupsTest", () => {
  const d = demoServer();
  test("test_sample_people_bring_their_groups", async () => {
    const team = (await d.as(ADA, "GET", "/api/me")).team;
    expect([team.group, team.pm_group, team.source]).toEqual([DP, DP_PM, "chains"]);
    // Nia is in the team's group: she joins once the team follows it.
    expect((await d.as(NIA, "GET", "/api/me")).person.team_id).toBeNull();
    await d.as(ADA, "PATCH", `/api/teams/${team.id}`, { source: "group" });
    expect((await d.as(NIA, "GET", "/api/me")).person.team_id).toBe(team.id);
    // A request may send its own groups, as a proxy would.
    const [, r] = await d.call(NIA, "GET", "/api/me", undefined);
    expect(r.person.team_id).toBe(team.id);
    const [, out] = await request(d.port, "GET", "/api/me", undefined, { "X-Demo-User": NIA, "X-Demo-Groups": "/somewhere-else" });
    expect(out.person.team_id).toBeNull();
  });
});
