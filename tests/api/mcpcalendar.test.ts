// McpCalendarTest: the Calendar's AI tools beyond time off (#720): holidays, Holiday banks, PTO, sprints, capacity,
// velocity, workload and PIs at /ext/mcp. Answers match the Calendar's own endpoints; a member isn't offered a PM's
// tools nor a PM an admin's; none is offered while the Calendar is off, and marking a holiday worked not while
// Holiday banking is.
import { describe, expect, test } from "bun:test";
import { velocity } from "../../web/src/model/velocity";
import { ADA, demoServer, http, inOrder, MO, PAT, today, type Json } from "./helpers";

describe("McpCalendarTest", () => {
  const d = demoServer();
  const { as } = d;
  const tok: Record<string, string> = {};
  let mo = 0;

  async function rpc(who: string, method: string, params: Json = {}): Promise<Json> {
    const r = await http(d.port, "POST", "/ext/mcp", {
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25", Authorization: `Bearer ${tok[who]}` },
    });
    expect(r.status).toBe(200);
    return r.body;
  }
  const names = async (who: string) => ((await rpc(who, "tools/list")).result.tools as Json[]).map(t => t.name).filter(n => n.startsWith("calendar_"));
  const tool = async (who: string, name: string, args: Json = {}) => {
    const r = await rpc(who, "tools/call", { name, arguments: args });
    expect(r.error).toBeUndefined();
    return { ...r.result.structuredContent, isError: r.result.isError };
  };

  inOrder({
    async test_1_offered_by_role_module_and_option() {
      await as(ADA, "PATCH", "/api/modules/tokens", { on: true });
      for (const who of [ADA, PAT, MO]) tok[who] = (await as(who, "POST", "/api/tokens", { name: "AI", expires: null })).token;
      mo = (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === MO).id;
      const [a, p, m] = [await names(ADA), await names(PAT), await names(MO)];
      expect([a.includes("calendar_add_holiday"), p.includes("calendar_add_holiday"), p.includes("calendar_add_sprint"), m.includes("calendar_add_sprint"), m.includes("calendar_time_off_balances")])
        .toEqual([true, false, true, false, false]);
      expect(m).toEqual(expect.arrayContaining(["calendar_sprints", "calendar_capacity", "calendar_velocity", "calendar_workload", "calendar_pis", "calendar_holidays", "calendar_holiday_bank", "calendar_mark_holiday_worked"]));
      // Unknown to a member, as any tool not offered.
      expect((await rpc(MO, "tools/call", { name: "calendar_add_sprint", arguments: { name: "x", start: "2030-01-01", end: "2030-01-10" } })).error.code).toBe(-32602);
      await as(ADA, "PUT", "/api/floating/banking", { mode: "off" });
      expect((await names(MO)).includes("calendar_mark_holiday_worked")).toBe(false);
      await as(ADA, "PUT", "/api/floating/banking", { mode: "any" });
      await as(ADA, "PATCH", "/api/modules/calendar", { on: false });
      expect(await names(ADA)).toEqual([]);
      await as(ADA, "PATCH", "/api/modules/calendar", { on: true });
    },

    async test_2_sprints_and_their_cadence() {
      const list = await as(PAT, "GET", "/api/sprints");
      const r = await tool(MO, "calendar_sprints");
      expect(r.sprints.map((s: Json) => [s.name, s.start, s.end, s.completed_sp])).toEqual(list.sprints.map((s: Json) => [s.name, s.start, s.end, s.totals.completed_sp]));
      expect(r.pis.map((x: Json) => x.name)).toEqual(["PI 1"]);
      const last = list.sprints.at(-1), start = new Date(Date.parse(last.end) + 3 * 864e5).toISOString().slice(0, 10), end = new Date(Date.parse(start) + 11 * 864e5).toISOString().slice(0, 10);
      const add = await tool(PAT, "calendar_add_sprint", { name: "Sprint 11", start, end, goal: "Ship the importer" });
      expect(add.sprint).toMatchObject({ name: "Sprint 11", start, end, goal: "Ship the importer" });
      expect((await tool(PAT, "calendar_add_sprint", { name: "Overlap", start, end })).isError).toBe(true);
      expect((await tool(PAT, "calendar_change_sprint", { sprint: "sprint 11", label: "Importer" })).sprint.name).toBe("Sprint 11 · Importer");
      expect((await tool(PAT, "calendar_delete_sprint", { sprint: "Sprint 11 · Importer" })).summary).toBe("Sprint deleted.");
      const after = new Date(Date.parse(end) + 30 * 864e5).toISOString().slice(0, 10);
      const c = await tool(PAT, "calendar_sprint_cadence", { weeks: 2, first: after, pattern: "R{n}", first_n: 1, ahead: 2 });
      expect([c.summary, c.sprints.filter((s: Json) => s.repeats).length]).toEqual(["Sprints repeat every 2 weeks.", 2]);
      expect((await tool(PAT, "calendar_sprint_cadence", { stop: true })).summary).toBe("Sprints no longer repeat; the ones made stay.");
    },

    async test_3_capacity_as_the_capacity_tab_has_it() {
      const cur = (await tool(MO, "calendar_capacity")).sprint;
      expect(cur.name).toBe("Sprint 9");
      const api = await as(PAT, "GET", `/api/capacity?sprint=${cur.id}`), t = await tool(PAT, "calendar_capacity", { sprint: "Sprint 9" });
      expect([t.totals, t.rows.map((r: Json) => [r.person_id, r.planned_sp, r.available_sp])]).toEqual([api.totals, api.rows.map((r: Json) => [r.person_id, r.planned_sp, r.available_sp])]);
      // Mo's typed 10 SP with time off next week: over capacity, as the tab flags it.
      expect(t.rows.find((r: Json) => r.person_id === mo).flag).toBe("over capacity");
      expect(t.summary).toBe(`${api.rows.length} people; 1 person is over capacity.`);
      expect((await tool(PAT, "calendar_keep_over_capacity", { person_id: mo })).isError).toBe(false);
      expect((await tool(PAT, "calendar_capacity")).rows.find((r: Json) => r.person_id === mo).flag).toBe("kept anyway");
      await tool(PAT, "calendar_keep_over_capacity", { person_id: mo, undo: true });
      const set = await tool(PAT, "calendar_set_capacity", { person_id: mo, auto: true });
      expect([set.summary, set.row.planned_auto]).toEqual(["Saved.", true]);
      const next = await tool(PAT, "calendar_set_capacity", { sprint: "Sprint 10", person_id: mo, planned_sp: 99 });
      expect(next.summary).toBe("Saved; they are now over capacity.");
      expect((await tool(PAT, "calendar_copy_capacity", { sprint: "Sprint 10" })).isError).toBe(false);
    },

    async test_4_velocity_workload_and_pis() {
      const list = await as(PAT, "GET", "/api/sprints"), v = velocity(list.sprints, today());
      const r = await tool(MO, "calendar_velocity", { last: 5 });
      expect([r.average, r.sprints.map((s: Json) => s.name)]).toEqual([v.average, v.shown.slice(-5).map((s: Json) => s.name)]);
      expect(r.people).toBeUndefined();
      expect((await tool(PAT, "calendar_velocity")).people.length).toBeGreaterThan(0);
      const w = await as(MO, "GET", "/api/workload"), tw = await tool(MO, "calendar_workload");
      expect([tw.people.length, tw.sprints.length]).toEqual([w.people.length, w.sprints.length]);
      const pi = await tool(PAT, "calendar_add_pi", { name: "PI 2", sprints: "Sprint 5, Sprint 6", ip_sprint: "Sprint 6" });
      expect(pi.pi.sprint_ids.length).toBe(2);
      expect((await tool(PAT, "calendar_change_pi", { pi: "PI 2", name: "PI zero" })).pi.name).toBe("PI zero");
      expect((await tool(MO, "calendar_pi_capacity", { pi: "PI zero" })).tables.map((t: Json) => t.sprint.name)).toEqual(["Sprint 5", "Sprint 6"]);
      expect((await tool(PAT, "calendar_delete_pi", { pi: "PI zero" })).summary).toBe("PI deleted; its sprints stay.");
      expect((await tool(MO, "calendar_pis")).pis.map((x: Json) => x.name)).toEqual(["PI 1"]);
    },

    async test_5_holidays_banks_and_pto() {
      const y = +today().slice(0, 4) + 1;
      expect((await tool(ADA, "calendar_add_holiday", { date: `${y}-08-14`, name: "Company day" })).isError).toBe(false);
      expect((await tool(MO, "calendar_holidays", { year: y })).holidays).toContainEqual({ date: `${y}-08-14`, name: "Company day" });
      expect((await tool(ADA, "calendar_undo_holiday_change", { date: `${y}-08-14` })).summary).toBe("The added holiday is gone.");
      const fed = (await as(MO, "GET", `/api/holidays?year=${y}`)).federal[0].date;
      await tool(ADA, "calendar_turn_off_holiday", { date: fed });
      expect((await tool(MO, "calendar_holidays", { year: y })).turned_off.map((h: Json) => h.date)).toEqual([fed]);
      await tool(ADA, "calendar_undo_holiday_change", { date: fed });
      const bank = await tool(MO, "calendar_holiday_bank", { year: y });
      const api = (await as(MO, "GET", `/api/ooo?from=${y}-01-01&to=${y}-12-31`)).bank.people.find((p: Json) => p.person_id === mo);
      expect(bank.banks.find((b: Json) => b.person_id === mo)).toMatchObject({ size: api.size, used: api.used, left: api.left });
      await tool(PAT, "calendar_set_holiday_allowance", { person_id: mo, allowance: 3 });
      expect((await tool(MO, "calendar_holiday_bank", { year: y })).banks.find((b: Json) => b.person_id === mo).floating).toBe(3);
      expect((await tool(PAT, "calendar_set_holiday_allowance", { allowance: 2 })).summary).toContain("admin");
      const bal = await tool(PAT, "calendar_time_off_balances");
      const tab = await as(PAT, "GET", "/api/timeoff");
      expect(bal.rows.map((r: Json) => [r.person_id, r.balance_h])).toEqual(tab.rows.map((r: Json) => [r.person_id, r.balance]));
      const adj = await tool(PAT, "calendar_adjust_pto", { person_id: mo, kind: "adjust", day: today(), hours: 8, note: "Comp day" });
      // January 1 is the starting balance's own day, which takes no adjustment.
      expect(adj.isError).toBe(today().endsWith("-01-01"));
      const rec = await tool(PAT, "calendar_reconcile_pto", { csv: 'PERSON,AVAILABLE\n"Member, Mo (MM)",12.50', day: today() });
      expect([rec.isError, rec.summary, rec.rows.map((r: Json) => [r.name, r.unanet_h])]).toEqual([false, `1 of 1 balances differ from Unanet as of ${today()}; nothing changed yet.`, [["Mo Member", 12.5]]]);
      // A Monday to Friday in March, which has no federal holiday.
      const mon = [...Array(7).keys()].map(i => `${y}-03-0${i + 1}`).find(s => new Date(`${s}T00:00:00Z`).getUTCDay() === 1)!, fri = `${y}-03-${String(+mon.slice(8) + 4).padStart(2, "0")}`;
      const chk = await tool(MO, "calendar_check_pto", { start: mon, end: fri });
      expect([chk.isError, chk.days.length, chk.hours]).toEqual([false, 5, 40]);
      expect((await tool(PAT, "calendar_set_pto_settings", { carry: 40 })).isError).toBe(false);
      expect((await tool(PAT, "calendar_set_person_pto", { person_id: mo, rate: 5 })).isError).toBe(false);
      const fed0 = (await as(MO, "GET", `/api/holidays?year=${+today().slice(0, 4) - 1}`)).federal[0].date;
      const w = await tool(MO, "calendar_mark_holiday_worked", { day: fed0 });
      expect([w.isError, w.bank.worked]).toEqual([false, [fed0]]);
      expect((await tool(MO, "calendar_mark_holiday_worked", { day: fed0, undo: true })).bank.worked).toEqual([]);
    },
  }, test);
});
