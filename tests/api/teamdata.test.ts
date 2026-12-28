// TeamDataTest: people, teams, OOO, holiday changes, sprints and capacity in export and restore (#136). The demo
// server's export (as an admin) restores into a fresh server behind a sign-in proxy, then again into one that already
// has it, where records match and update instead of doubling; only admins export or restore team data.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { dayNum, isoDay } from "../../shared/dates";
import { inOrder, removeDir, request, startServer, stopServer, tempDir, today, type Json, type Server } from "./helpers";

const ADA = "ada@demo.example", MO = "mo@demo.example", PAT = "pat@demo.example", ROOT = "root@corp.example";

describe("TeamDataTest", () => {
  let tmp: string, tmp2: string;
  let demo: Server, fresh: Server;
  let file: Json;

  beforeAll(async () => {
    tmp = tempDir();
    tmp2 = tempDir();
    demo = await startServer(tmp, ["--demo-users"]);
    fresh = await startServer(tmp2, ["--trust-user-header", "Remote-User", "--admins", ROOT]);
  });

  afterAll(async () => {
    await stopServer(demo);
    await stopServer(fresh);
    removeDir(tmp);
    removeDir(tmp2);
  });

  const onDemo = (who: string, method: string, path: string, body?: Json) => request(demo.port, method, path, body, { "X-Demo-User": who });
  const onFresh = (who: string, method: string, path: string, body?: Json) => request(fresh.port, method, path, body, { "Remote-User": who });
  async function ok(p: Promise<[number, Json]>): Promise<Json> {
    const [code, r] = await p;
    expect([code < 300, r]).toEqual([true, r]);
    return r;
  }
  /** Everything a restore should bring back, by names rather than ids. */
  async function snapshot(call: typeof onDemo, who: string): Promise<Json> {
    const team = (await ok(call(who, "GET", "/api/teams"))).find((t: Json) => t.name === "Data platform").id;
    const sprints = (await ok(call(who, "GET", `/api/sprints?team=${team}`))).sprints;
    const caps = await Promise.all(sprints.map((s: Json) => ok(call(who, "GET", `/api/capacity?sprint=${s.id}`))));
    const ooo = (await ok(call(who, "GET", `/api/ooo?team=${team}&from=2000-01-01&to=2000-12-31`)));
    return {
      people: (await ok(call(who, "GET", "/api/people"))).filter((p: Json) => p.login !== ROOT).map((p: Json) => [p.login, p.name, p.role, p.team_id === team, p.cap_counted]),
      sprints: sprints.map((s: Json) => [s.name, s.start, s.end, s.workdays, s.totals]),
      capacity: caps.map((c: Json) => c.rows.map((r: Json) => [r.name, r.planned_sp, r.completed_sp, r.ooo_days, r.available_sp, r.flag, r.counted])),
      ooo_people: ooo.people.length,
    };
  }

  inOrder({
    async test_1_only_an_admins_export_has_team_data() {
      expect(Object.keys(await ok(onDemo(MO, "GET", "/api/export")))).toEqual(["exported", "version", "plans"]);
      // The days below are in 2031, years clear of the sample OOO, which the demo puts around today (#574).
      await ok(onDemo(ADA, "POST", "/api/holidays", { kind: "add", date: "2031-03-03", name: "Office closure" }));
      // Floating holidays (#149): Mo's own allowance and a floating day travel too.
      const mo = (await ok(onDemo(ADA, "GET", "/api/people"))).find((p: Json) => p.login === MO).id;
      await ok(onDemo(PAT, "PUT", `/api/floating/people/${mo}`, { allowance: 3 }));
      await ok(onDemo(MO, "POST", "/api/ooo", { start: "2031-03-04", end: "2031-03-05", type: "holiday" }));
      // The Holiday bank (#208): a federal holiday Mo worked travels too.
      await ok(onDemo(MO, "POST", "/api/ooo/worked", { day: "2031-07-04" }));
      // Who counts toward capacity (#556): Mo left out by default, Sam in the first sprint only.
      const sam = (await ok(onDemo(ADA, "GET", "/api/people"))).find((p: Json) => p.login === "sam@demo.example").id;
      const first = (await ok(onDemo(PAT, "GET", "/api/sprints"))).sprints[0];
      await ok(onDemo(PAT, "PATCH", `/api/people/${mo}`, { cap_counted: false }));
      await ok(onDemo(PAT, "PATCH", `/api/capacity/${first.id}/${sam}`, { counted: false }));
      file = await ok(onDemo(ADA, "GET", "/api/export"));
      const td = file.team_data;
      expect(td.format).toBe(1);
      expect(td.teams).toEqual([{ name: "Data platform", ext_id: null, group: "/teams/data-platform", pm_group: "/teams/data-platform/pms", source: "chains", objectives_level: null }]);
      expect(td.people.map((p: Json) => p.login).sort()).toEqual(["ada@demo.example", "mo@demo.example", "new@demo.example", "pat@demo.example", "sam@demo.example"]);
      expect(td.people.find((p: Json) => p.login === MO)).toEqual({ login: MO, name: "Mo Member", team: "Data platform", role: "member", ext_id: null, floating_allowance: 3, cap_counted: false });
      // an ended sprint keeps counting Mo, as before the switch; the first sprint leaves Sam out
      expect(td.capacity.filter((c: Json) => c.start === first.start).map((c: Json) => [c.login, c.counted]).sort())
        .toEqual([[ADA, null], [MO, first.end < today() ? true : null], ["pat@demo.example", null], ["sam@demo.example", false]]);
      expect(td.floating_default).toBe(2);
      expect(td.ooo.filter((o: Json) => o.login === MO && o.days?.[0]?.type === "holiday").map((o: Json) => [o.start, o.days])).toEqual([["2031-03-04", [{ day: "2031-03-04", type: "holiday" }, { day: "2031-03-05", type: "holiday" }]]]);
      expect([td.sprints.length, td.capacity.length, td.holidays.length]).toEqual([10, 33, 1]);
      expect([td.holiday_worked, td.holiday_banking]).toEqual([[{ login: MO, day: "2031-07-04", by_login: MO, ts: expect.any(Number) }], "any"]);
      expect(td.ooo.length).toBeGreaterThan(3);
    },

    async test_2_restoring_into_an_empty_server_recreates_it() {
      // only the admin who just signed in is here yet
      expect((await ok(onFresh(ROOT, "GET", "/api/export"))).team_data).toMatchObject({ teams: [], people: [{ login: ROOT, role: "admin" }], sprints: [] });
      const r = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: file.team_data }));
      const ooo = file.team_data.ooo.length;
      expect(r.summary).toBe(`5 people, 1 team, ${ooo} OOO entries, 1 holiday change, 10 sprints, 1 PI, 33 capacity rows, 1 floating holiday allowance, 1 federal holiday worked, 5 PTO records`);
      // 11 federal dates in 2031 + Mo's 3 floating; 10 booked (one worked) + 2 Holiday days.
      const bk = (await ok(onFresh(MO, "GET", "/api/ooo?from=2031-03-01&to=2031-03-31"))).bank;
      expect([bk.default, bk.people.map((b: Json) => [b.floating, b.used, b.left, b.own])]).toEqual([2, [[3, 12, 2, true]]]);
      expect([r.people, r.teams, r.skipped]).toEqual([{ added: 5, updated: 0 }, { added: 1, updated: 0 }, 0]);
      expect(await snapshot(onFresh, ROOT)).toEqual(await snapshot(onDemo, ADA));
      const h = await ok(onFresh(ROOT, "GET", "/api/team/history?limit=1"));
      expect(h[0].summary).toBe(`root@corp.example restored ${r.summary} from an export file`);
    },

    async test_3_restoring_again_matches_instead_of_duplicating() {
      const again = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: file.team_data }));
      expect(again.summary).toBe("Nothing new");
      expect((await ok(onFresh(ROOT, "GET", "/api/team/history?limit=1")))[0].summary).toBe("root@corp.example restored an export file with nothing new");
      // a changed note, a renamed person and a new completed number update those records only
      const td = structuredClone(file.team_data);
      td.ooo[0].note = "Changed";
      td.people.find((p: Json) => p.login === MO).name = "Mo M";
      td.capacity[0].completed_sp = 1.5;
      const r = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: td }));
      expect(r.summary).toBe("1 person, 1 OOO entry, 1 capacity row");
      expect([r.people, r.ooo, r.capacity]).toEqual([{ added: 0, updated: 1 }, { added: 0, updated: 1 }, { added: 0, updated: 1 }]);
      expect((await ok(onFresh(ROOT, "GET", "/api/people"))).length).toBe(6);
      // OOO or a sprint overlapping a different one here is skipped, not doubled
      td.ooo[0].end = td.ooo[0].start;
      td.sprints[0].end = td.sprints[0].start;
      const s = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { ooo: [td.ooo[0]], sprints: [td.sprints[0]] } }));
      expect([s.summary, s.skipped]).toEqual(["Nothing new; 2 skipped", 2]);
    },

    async test_3_1_sprints_started_and_closed_by_hand_come_back() {
      const td = (sprint: Json, team: Json = {}) => ({ teams: [{ name: "Hands", ext_id: null, ...team }], sprints: [{ team: "Hands", name: "H1", start: "2031-05-05", end: "2031-05-16", ...sprint }] });
      const back = async () => { const t = (await ok(onFresh(ROOT, "GET", "/api/teams"))).find((x: Json) => x.name === "Hands"), r = await ok(onFresh(ROOT, "GET", `/api/sprints?team=${t.id}`)); return [r.by_hand, r.sprints.map((s: Json) => [s.name, s.end, s.state, s.closed_by, s.planned_end])] };
      // A file from before #745 says neither: by dates, as it was.
      await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: td({}) }));
      expect(await back()).toEqual([false, [["H1", "2031-05-16", "planned", null, null]]]);
      // One closed early in the file is the same sprint here, by the end it was planned to have.
      const closed = { end: "2031-05-09", planned_end: "2031-05-16", started: 1935748800, started_by: ROOT, closed: 1936094400, closed_by: ROOT };
      await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: td(closed, { sprint_mode: "hand" }) }));
      expect(await back()).toEqual([true, [["H1", "2031-05-09", "closed", expect.stringMatching(/^root/), "2031-05-16"]]]);
      const out = (await ok(onFresh(ROOT, "GET", "/api/export"))).team_data;
      expect(out.teams.find((t: Json) => t.name === "Hands").sprint_mode).toBe("hand");
      expect(out.sprints.find((x: Json) => x.name === "H1")).toMatchObject(closed);
    },

    async test_3_2_a_by_hand_team_keeps_its_past_sprints_closed() {
      const day = today(), on = (n: number) => isoDay(dayNum(day)! + n);
      const sp = (name: string, start: number, extra: Json = {}) => ({ team: "Past", name, start: on(start), end: on(start + 11), ...extra });
      const none = { started: null, closed: null, planned_end: null, started_by: null, closed_by: null };
      const put = (sprints: Json[], team: Json = {}) => ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { teams: [{ name: "Past", ext_id: null, ...team }], sprints } }));
      const id = (await ok(onFresh(ROOT, "POST", "/api/teams", { name: "Past" }))).id;
      const states = async () => (await ok(onFresh(ROOT, "GET", `/api/sprints?team=${id}`))).sprints.map((s: Json) => s.state);
      // A backup from before #745, into a team that starts them by hand because it is new.
      await put([sp("P1", -40), sp("P2", -5), sp("P3", 20)]);
      expect(await states()).toEqual(["closed", "active", "planned"]);
      // One made while the team went by dates says nothing of its sprints: they stay as they are here.
      const s2 = (await ok(onFresh(ROOT, "GET", `/api/sprints?team=${id}`))).sprints[1];
      await ok(onFresh(ROOT, "POST", `/api/sprints/${s2.id}/close`, { rev: s2.rev }));
      await put([sp("P1", -40, none), sp("P3", 20, none), sp("P0", -60, none)]);
      expect(await states()).toEqual(["closed", "closed", "closed", "planned"]);
      // One from a by-hand team switches a team that goes by dates here; its sprints the file hasn't got stay closed.
      await ok(onFresh(ROOT, "PUT", "/api/sprints/mode", { team_id: id, by_hand: false }));
      await ok(onFresh(ROOT, "POST", "/api/sprints", { team_id: id, name: "P00", start: on(-80), end: on(-69) }));
      await put([sp("P3", 20, none)], { sprint_mode: "hand" });
      expect(await states()).toEqual(["closed", "closed", "closed", "closed", "planned"]);
    },

    async test_3a_an_older_file_keeps_types() {
      // A file from before #149 has no `kind` and one from before #207 no `days`: entries here keep theirs; new ones
      // are PTO (Out of office) or Holiday (Floating holiday) on each working day.
      const old = structuredClone(file.team_data);
      for (const o of old.ooo) { delete o.kind; delete o.days }
      old.ooo.push({ login: MO, start: "2031-04-07", end: "2031-04-07", note: "" }, { login: MO, start: "2031-04-09", end: "2031-04-10", note: "", kind: "floating" });
      const r = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { ooo: old.ooo } }));
      expect(r.ooo.added).toBe(2);
      const types = (await ok(onFresh(MO, "GET", "/api/ooo?from=2031-03-01&to=2031-04-30"))).ooo.map((o: Json) => [o.start, o.days.map((d: Json) => d.type).join()]);
      expect(types).toEqual([["2031-03-04", "holiday,holiday"], ["2031-04-07", "pto"], ["2031-04-09", "holiday,holiday"]]);
    },

    async test_3c_an_older_file_keeps_the_floating_default_and_worked_days_keep_who() {
      // Before the Holiday bank (#208) a file said 0 for "never set"; restoring it must not empty everyone's bank.
      const fd = async () => (await ok(onFresh(ROOT, "GET", "/api/ooo?from=2030-01-01&to=2030-01-01"))).bank.default;
      const was = await fd();
      expect(was).toBeGreaterThan(0);
      await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { floating_default: 0 } }));
      expect(await fd()).toBe(was);
      // A bank-era file (it has holiday_worked) means what it says, 0 included.
      await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { floating_default: 0, holiday_worked: [] } }));
      expect(await fd()).toBe(0);
      await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { floating_default: was, holiday_worked: [] } }));
      // Who marked a federal day worked, and when, come back as they were.
      const w = file.team_data.holiday_worked[0];
      expect([w.login, w.by_login, typeof w.ts]).toEqual([MO, MO, "number"]);
      const mine = (await ok(onFresh(MO, "GET", `/api/ooo?from=${w.day.slice(0, 4)}-01-01&to=${w.day.slice(0, 4)}-01-01&year=${w.day.slice(0, 4)}`))).bank.people[0].federal.find((h: Json) => h.date === w.day);
      expect(mine.worked.at).toBeCloseTo(w.ts, 3);
      expect(mine.worked.by.startsWith("Mo")).toBe(true);
      // Holiday banking (#222) comes back; a file from before it leaves the rule here as it is.
      const bk = async () => (await ok(onFresh(ROOT, "GET", "/api/ooo?from=2030-01-01&to=2030-01-01"))).bank.banking;
      await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { holiday_banking: "after" } }));
      expect(await bk()).toBe("after");
      await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { floating_default: was } }));
      expect(await bk()).toBe("after");
      await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { holiday_banking: "any" } }));
    },

    async test_3d_pis_restore_under_the_apis_rules() {
      // #227's PIs: test_2 brought PI 1 back over Sprints 7 to 10. Here, by team and name: its IP sprint and tracker
      // id, a sprint moving to a new PI, and a PI the file can't place.
      const team = (await ok(onFresh(ROOT, "GET", "/api/teams"))).find((t: Json) => t.name === "Data platform").id;
      const list = async () => (await ok(onFresh(ROOT, "GET", `/api/sprints?team=${team}`)));
      const l0 = await list(), ids = l0.sprints.map((s: Json) => s.id), byName = (n: string) => l0.pis.find((p: Json) => p.name === n);
      expect(byName("PI 1")).toMatchObject({ sprint_ids: ids.slice(6, 10), ip_sprint_id: null, ext_id: null, rev: 1 });

      // only sprints and PIs: earlier tests changed other records here
      const td = structuredClone({ sprints: file.team_data.sprints, pis: file.team_data.pis });
      const pi1 = td.pis.find((p: Json) => p.name === "PI 1");
      Object.assign(pi1, { ext_id: "PI-77", ip_start: td.sprints[9].start });
      let r = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: td }));
      expect([r.summary, r.pis]).toEqual(["1 PI", { added: 0, updated: 1 }]);
      expect((await list()).pis.find((p: Json) => p.name === "PI 1")).toMatchObject({ sprint_ids: ids.slice(6, 10), ip_sprint_id: ids[9], ext_id: "PI-77", rev: 2 });
      expect((await ok(onFresh(ROOT, "GET", `/api/team/history?team=${team}&limit=1`)))[0].summary).toBe("root@corp.example changed PI 1's sprints");
      // the same file again changes nothing, and the rev stays
      expect((await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: td }))).summary).toBe("Nothing new");
      expect((await list()).pis.find((p: Json) => p.name === "PI 1").rev).toBe(2);

      // Sprints 1 to 7 in a new PI 0: Sprint 7 leaves PI 1, whose rev moves with it.
      for (const s of td.sprints.slice(0, 7)) s.pi = "PI 0";
      td.pis.push({ team: "Data platform", name: "PI 0", ext_id: null, ip_start: null });
      r = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: td }));
      expect([r.summary, r.pis, r.skipped]).toEqual(["2 PIs", { added: 1, updated: 1 }, 0]);
      const l1 = await list();
      expect(l1.pis.map((p: Json) => [p.name, p.sprint_ids, p.rev])).toEqual([["PI 0", ids.slice(0, 7), 1], ["PI 1", ids.slice(7, 10), 3]]);
      expect(l1.sprints.map((s: Json) => s.pi_id)).toEqual([...Array(7).fill(l1.pis[0].id), ...Array(3).fill(l1.pis[1].id)]);

      // A PI whose sprints wouldn't follow each other, one that would split another PI, and one for a team that isn't
      // here are skipped; nothing changes.
      const s = (i: number, pi: string) => ({ ...td.sprints[i], pi });
      r = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: {
        sprints: [s(0, "Gap"), s(2, "Gap"), s(8, "Split")],
        pis: [{ team: "Data platform", name: "Gap" }, { team: "Data platform", name: "Split" }, { team: "Nobody", name: "PI 9" }],
      } }));
      expect([r.summary, r.skipped]).toEqual(["Nothing new; 3 skipped", 3]);
      expect((await list()).pis).toEqual(l1.pis);
    },

    async test_3b_kept_flags_follow_the_file() {
      // Keep anyway on a flagged row here, then a file without it takes it back; one with it sets it again
      const team = (await ok(onFresh(ROOT, "GET", "/api/teams")))[0].id;
      const flagged = await (async () => {
        for (const s of (await ok(onFresh(ROOT, "GET", `/api/sprints?team=${team}`))).sprints) {
          const r = (await ok(onFresh(ROOT, "GET", `/api/capacity?sprint=${s.id}`))).rows.find((x: Json) => x.flag === "open");
          if (r) return { s, r };
        }
        throw new Error("no flagged row in the sample data");
      })();
      await ok(onFresh(ROOT, "POST", `/api/capacity/${flagged.s.id}/${flagged.r.person_id}/ack`, {}));
      const td = (await ok(onFresh(ROOT, "GET", "/api/export"))).team_data;
      const row = td.capacity.find((c: Json) => c.start === flagged.s.start && c.ack_ooo_days !== null);
      expect([row.ack_ooo_days, row.ack_available_sp]).toEqual([flagged.r.ooo_days, flagged.r.available_sp]);
      row.ack_ooo_days = null;
      const off = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { capacity: [row] } }));
      expect([off.summary, off.acks]).toEqual(["1 kept flag", { added: 0, updated: 1 }]);
      const flag = async () => (await ok(onFresh(ROOT, "GET", `/api/capacity?sprint=${flagged.s.id}`))).rows.find((x: Json) => x.person_id === flagged.r.person_id).flag;
      expect(await flag()).toBe("open");
      row.ack_ooo_days = flagged.r.ooo_days;
      const on = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { capacity: [row] } }));
      expect([on.summary, on.acks]).toEqual(["1 kept flag", { added: 1, updated: 0 }]);
      expect(await flag()).toBe("ack");
      // a kept flag outside 0 to the sprint's length counts as none; the row's SP is still restored
      for (const bad of [999, -1]) await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { capacity: [{ ...row, ack_ooo_days: bad, planned_sp: 98 }] } }));
      expect(await flag()).toBe("open");
      expect((await ok(onFresh(ROOT, "GET", `/api/capacity?sprint=${flagged.s.id}`))).rows.find((x: Json) => x.person_id === flagged.r.person_id).planned_sp).toBe(98);
    },

    async test_3c_pto_settings_are_checked_like_the_api() {
      // the API's bounds: a rate of 0 to 100 (2 decimals) and a carry of 0 or more; a bad carry skips the row,
      // a bad rate is dropped and the rest is kept
      const pto = async () => (await ok(onFresh(ROOT, "GET", "/api/export"))).team_data.pto_settings.find((s: Json) => s.team === "");
      const before = await pto();
      const r = await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { pto_settings: [{ team: "", carry: -5 }] } }));
      expect([r.summary, r.skipped]).toEqual(["Nothing new; 1 skipped", 1]);
      expect(await pto()).toEqual(before);
      const rates = [{ from: "2030-01-01", rate: 150 }, { from: "2030-02-01", rate: 1.234 }, { from: "2030-03-01", rate: 5 }];
      await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: { pto_settings: [{ team: "", rates, carry: 10, start: "2030-01-01" }] } }));
      expect(await pto()).toEqual({ team: "", rates: [{ from: "2030-03-01", rate: 5 }], carry: 10, start: "2030-01-01" });
    },

    async test_3d_the_default_pto_year_is_the_servers_today() {
      // Kiritimati is UTC+14: on Dec 31 there it's already the new year, as the API's own default has it. The zones
      // only give different years from 10:00 UTC on Dec 31, so on other days this passes either way.
      const dir = tempDir(), tz = "Pacific/Kiritimati", s = await startServer(dir, ["--trust-user-header", "Remote-User", "--admins", ROOT, "--timezone", tz]);
      try {
        const call = (method: string, path: string, body?: Json) => ok(request(s.port, method, path, body, { "Remote-User": ROOT }));
        await call("POST", "/api/team/restore", { team_data: { pto_settings: [{ team: "", rates: [], carry: 40 }] } });
        const row = (await call("GET", "/api/export")).team_data.pto_settings[0];
        expect(row).toEqual({ team: "", rates: [], carry: 40, start: `${today(tz).slice(0, 4)}-01-01` });
      } finally {
        await stopServer(s);
        removeDir(dir);
      }
    },

    async test_4_the_admin_restoring_keeps_their_role() {
      const td = { people: [{ login: ROOT, name: "Root", role: "member" }] };
      await ok(onFresh(ROOT, "POST", "/api/team/restore", { team_data: td }));
      expect((await ok(onFresh(ROOT, "GET", "/api/me"))).person).toMatchObject({ name: "Root", role: "admin" });
    },

    async test_5_only_admins_restore_and_the_body_is_checked() {
      const [c, r] = await onDemo(MO, "POST", "/api/team/restore", { team_data: file.team_data });
      expect([c, r.error]).toEqual([403, "Only an admin can restore people, teams and calendar data"]);
      const [c2, r2] = await onDemo(ADA, "POST", "/api/team/restore", { team_data: [] });
      expect([c2, r2.error]).toEqual([400, "team_data must be the team_data from an export"]);
    },
  }, test);
});
