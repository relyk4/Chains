// TimeOffTest: the Time off tab's server (#210) with demo sign-in's sample people: who sees which rows, PTO settings
// and a starting balance, past years' ends recorded once (payout over 80 h, the rest carried, a negative balance
// carried and flagged), adjustments and balances set from HR, the booking check, and PTO in the export file. The
// arithmetic over a sample year (pay days, rate changes, mid-year starts) is in shared/pto.test.ts.
import { describe, expect, test } from "bun:test";
import { dayNum, isoDay, observed, weekday } from "../../shared/dates";
import { ADA, demoServer, inOrder, MO, NIA, PAT, SAM, today, type Json } from "./helpers";

describe("TimeOffTest", () => {
  const id: Record<string, number> = {};
  const { call, as } = demoServer();
  const Y = +today().slice(0, 4), P = Y - 1;
  // January 1 is the starting balance's own day: it takes no adjustment, and a balance set then shows as the starting one.
  const onStart = today() === `${Y}-01-01`;
  const row = async (who: string, login: string, year: number) => (await as(who, "GET", `/api/timeoff?year=${year}`)).rows.find((r: Json) => r.person_id === id[login]);
  const refused = async (who: string, method: string, path: string, body: Json, code: number) => {
    const [c, r] = await call(who, method, path, body);
    expect([c, typeof r.error]).toEqual([code, "string"]);
    return r.error as string;
  };

  inOrder({
    async test_1_who_sees_which_rows() {
      for (const p of await as(ADA, "GET", "/api/people")) id[p.login] = p.id;
      const pm = await as(PAT, "GET", "/api/timeoff");
      expect(pm.rows.map((r: Json) => r.person_id).sort()).toEqual([id[ADA], id[MO], id[PAT], id[SAM]].sort());
      expect([pm.can_edit, pm.settings.rate, pm.settings.carry, pm.paydays.total, typeof pm.totals.balance]).toEqual([true, 6.67, 80, 24, "number"]);
      expect(pm.rows.find((r: Json) => r.person_id === id[MO]).holiday).toMatchObject({ size: expect.any(Number), left: expect.any(Number) });
      // The Time off tab is the PM's and admins' (#429).
      expect(await refused(MO, "GET", "/api/timeoff", undefined, 403)).toBe("Only PMs and admins can see time off balances");
      // Only an admin may name another team.
      const web = id.web = (await as(ADA, "POST", "/api/teams", { name: "Web" })).id;
      expect(await refused(PAT, "GET", `/api/timeoff?team=${web}`, undefined, 403)).toContain("your own team");
      expect((await as(ADA, "GET", `/api/timeoff?team=${web}`)).rows).toEqual([]);
    },

    async test_2_settings_and_starting_balances() {
      expect(await refused(MO, "PUT", "/api/timeoff/settings", { carry: 100 }, 403)).toContain("PM");
      await refused(PAT, "PUT", "/api/timeoff/settings", { rate: -1 }, 400);
      expect(await as(PAT, "PUT", "/api/timeoff/settings", { carry: 80 })).toMatchObject({ carry: 80 });
      expect(await refused(MO, "PUT", `/api/timeoff/people/${id[MO]}`, { start_balance: 24 }, 403)).toContain("PM");
      expect(await refused(PAT, "PUT", `/api/timeoff/people/${id[ADA]}`, { start_balance: 24 }, 403)).toContain("PM");
      // Nia has no team and no sample balances: an admin tracks her from two years back, so both year ends get recorded.
      await as(ADA, "PUT", "/api/timeoff/settings", { team: null, start: `${P - 1}-01-01` });
      await as(ADA, "PUT", `/api/timeoff/people/${id[NIA]}`, { start_balance: 24, year: P - 1 });
      // A week of PTO that February (the first Monday from Feb 9), and in the year after an adjustment far below zero.
      const mon = [...Array(7)].map((_, i) => `${P - 1}-02-${String(9 + i).padStart(2, "0")}`).find(d => new Date(d + "T00:00:00Z").getUTCDay() === 1)!;
      await as(NIA, "POST", "/api/ooo", { start: mon, end: `${P - 1}-02-${String(+mon.slice(8) + 4).padStart(2, "0")}`, note: "Ski week" });
      await as(ADA, "POST", "/api/timeoff/ledger", { person_id: id[NIA], kind: "adjust", day: `${P}-06-01`, hours: -300, note: "payroll fix" });
    },

    async test_3_year_end_pays_out_over_80_and_carries_the_rest_once() {
      // Time off is the PM's and admins' (#429): Nia, made a PM without a team, sees her own row.
      const n = (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === NIA);
      await as(ADA, "PATCH", `/api/people/${n.id}`, { role: "pm", rev: n.rev });
      const nia = async (year: number) => (await as(NIA, "GET", `/api/timeoff?year=${year}`)).rows[0];
      // Viewing a past year never closes it.
      expect((await nia(P - 1)).closed).toBe(false);
      expect((await nia(P)).closed).toBe(false);
      // This year's view closes the finished years in order.
      const now = await nia(Y);
      const first = await nia(P - 1);
      // 24 h + 24 pay days × 6.67 h − 40 h taken = 144.08 h: 64.08 h paid out on Dec 31, 80 h carried.
      expect([first.closed, first.changed, first.start, first.accrued, first.taken, first.projected, first.payout, first.carries]).toEqual([true, false, 24, 160.08, 40, 144.08, 64.08, 80]);
      expect(first.lines.find((l: Json) => l.kind === "pto")).toMatchObject({ label: "PTO · 5 days", hours: -40, note: "Ski week" });
      const second = await nia(P);
      // 80 h carried + 160.08 h − 300 h = −59.92 h: nothing paid out, carried as is.
      expect([second.start, second.neg_carry, second.lines[0].label, second.projected, second.payout, second.carries]).toEqual([80, false, `Starting balance (carried over from ${P - 1})`, -59.92, 0, -59.92]);
      expect([now.start, now.neg_carry]).toEqual([-59.92, true]);
      // Read again: nothing is recorded twice.
      await nia(Y);
      expect((await nia(P - 1)).lines.filter((l: Json) => l.kind === "payout").length).toBe(1);
      // Before tracking began a year isn't tracked; years past next one are refused.
      expect((await nia(P - 2)).tracked).toBe(false);
      expect(await refused(NIA, "GET", `/api/timeoff?year=${Y + 2}`, undefined, 400)).toContain(`up to ${Y + 1}`);
    },

    async test_3a_a_year_without_a_starting_entry_stays_open() {
      // The team tracks from last year, but nobody entered Mo's starting balance for it: it isn't closed from accrual.
      await as(PAT, "PUT", "/api/timeoff/settings", { start: `${P}-01-01` });
      await as(PAT, "GET", `/api/timeoff?year=${Y}`);
      expect((await row(PAT, MO, P)).closed).toBe(false);
    },

    async test_3b_a_closed_year_keeps_its_figures_until_its_end_is_redone() {
      const nia = async (year: number) => (await as(ADA, "PUT", `/api/timeoff/people/${id[NIA]}`, { joined: null, year })); // a no-op change that returns the row
      // A late PTO day in a closed year: the recorded figures stay, flagged as changed.
      await as(ADA, "POST", "/api/timeoff/ledger", { person_id: id[NIA], kind: "adjust", day: `${P - 1}-11-02`, hours: -8, note: "late day" });
      let r = await nia(P - 1);
      expect([r.closed, r.changed, r.can_redo, r.payout, r.carries]).toEqual([true, true, true, 64.08, 80]);
      expect((await call(NIA, "POST", "/api/timeoff/redo", { person_id: id[NIA], year: P - 1 }))[0]).toBe(403);
      r = await as(ADA, "POST", "/api/timeoff/redo", { person_id: id[NIA], year: P - 1 });
      expect([r.changed, r.payout, r.carries]).toEqual([false, 56.08, 80]);
      // Once HR set the next year's start, a redo is refused.
      await as(ADA, "PUT", `/api/timeoff/people/${id[NIA]}`, { start_balance: 10, year: P });
      await as(ADA, "POST", "/api/timeoff/ledger", { person_id: id[NIA], kind: "adjust", day: `${P - 1}-11-03`, hours: -8, note: "another" });
      r = await nia(P - 1);
      expect([r.changed, r.can_redo]).toEqual([true, false]);
      expect(await refused(ADA, "POST", "/api/timeoff/redo", { person_id: id[NIA], year: P - 1 }, 400)).toContain("came from HR");
    },

    async test_4_adjustments_and_balances_from_hr() {
      const before = (await row(PAT, MO, Y)).balance, day = today();
      expect(await refused(MO, "POST", "/api/timeoff/ledger", { person_id: id[MO], kind: "adjust", day, hours: 4, note: "x" }, 403)).toContain("PM");
      expect(await refused(PAT, "POST", "/api/timeoff/ledger", { person_id: id[MO], kind: "adjust", day, hours: 4 }, 400)).toContain("what the adjustment is for");
      await refused(PAT, "POST", "/api/timeoff/ledger", { person_id: id[MO], kind: "adjust", day, hours: 4.333, note: "x" }, 400);
      const fix = { person_id: id[MO], kind: "adjust", day, hours: 4, note: "payroll fix" };
      if (onStart) expect(await refused(PAT, "POST", "/api/timeoff/ledger", fix, 400)).toContain("set outright that day");
      else {
        const r = await as(PAT, "POST", "/api/timeoff/ledger", fix);
        expect([r.balance, r.adjusted]).toEqual([Math.round((before + 4) * 100) / 100, 4]);
      }
      const set = await as(PAT, "POST", "/api/timeoff/ledger", { person_id: id[MO], kind: "set", day, hours: 50, note: "HR export" });
      expect(set.balance).toBe(50);
      if (onStart) expect(set.lines[0]).toMatchObject({ kind: "start", hours: 50 });
      else expect(set.lines.find((l: Json) => l.kind === "set")).toMatchObject({ label: "Balance set from HR", hours: 50, note: "HR export" });
      const hist = (await as(ADA, "GET", "/api/team/history?limit=5")).map((c: Json) => c.summary);
      expect(hist.some((s: string) => /adjusted Mo .*'s PTO by \+4 h \(payroll fix\)$/.test(s))).toBe(!onStart);
      expect(hist.some((s: string) => /set Mo .*'s PTO balance to 50 h as of /.test(s))).toBe(true);
    },

    async test_4b_reconcile_with_unanet_s_people_accrual_summary() {
      const day = today(), y = Y, [, m, d] = day.split("-").map(Number), sam = (await row(PAT, SAM, Y)).balance, names = Object.fromEntries((await as(ADA, "GET", "/api/people")).map((p: Json) => [p.login, p.name]));
      const last = (n: string) => `"${n.split(" ").slice(1).join(" ")}, ${n.split(" ")[0]} (X)"`;
      const table = ["PERSON,BUS WEEK HOURS,HIRE DATE,BEGINNING BALANCE,ACCRUED,TOTAL BALANCE,USED,AVAILABLE",
        `${last(names[MO])},40.00,7/13/2020,0.00,68.00,68.00,0.00,61.25`, `${last(names[SAM])},40.00,7/14/2021,0,0,0,0,${sam}`, '"Nobody, Nick (NNOBODY)",40.00,1/1/2020,0,0,0,0,10.00',
        "Totals for 160 PTO Plan:,,,,,,,\"1,071.25\""].join("\r\n");
      const csv = `People Accrual Summary,Date Range: 1/1/${y} - ${m}/${d}/${y}\r\n${table}`;
      expect(await refused(MO, "POST", "/api/timeoff/reconcile", { csv }, 403)).toContain("PM");
      expect(await refused(PAT, "POST", "/api/timeoff/reconcile", { csv, team: id.web }, 403)).toContain("your own team");
      expect(await refused(PAT, "POST", "/api/timeoff/reconcile", { csv: "a,b\n1,2" }, 400)).toContain("People Accrual Summary");
      // Unanet's CSV export has no date: it is taken as run today, and says so; `day` gives another.
      const undated = await as(PAT, "POST", "/api/timeoff/reconcile", { csv: table }), y1 = isoDay(dayNum(day)! - 1);
      expect([undated.day, undated.dated]).toEqual([day, false]);
      const given = await as(PAT, "POST", "/api/timeoff/reconcile", { csv: table, day: y1 });
      expect([given.day, given.dated]).toEqual([y1, true]);
      // A report run through a later day holds today's hours; a day given by hand can't be after today.
      expect((await as(PAT, "POST", "/api/timeoff/reconcile", { csv: `Date Range: 1/1/${y} - 12/31/${y + 1}\r\n${table}` })).day).toBe(day);
      expect(await refused(PAT, "POST", "/api/timeoff/reconcile", { csv: table, day: `${y + 1}-12-31` }, 400)).toBe("The report's end date is after today");
      // The preview changes nothing.
      const pre = await as(PAT, "POST", "/api/timeoff/reconcile", { csv });
      expect([pre.day, pre.dated, pre.applied, pre.changes, pre.rows.map((r: Json) => [r.person_id, r.unanet, r.chains, r.diff])]).toEqual([day, true, false, 1, [[id[MO], 61.25, 50, 11.25], [id[SAM], sam, sam, 0]]]);
      expect(pre.skipped).toEqual([{ name: "Nobody, Nick (NNOBODY)", hours: 10, why: "No one on this team has that name", pick: true }]);
      expect(pre.missing.map((p: Json) => p.person_id).sort()).toEqual([id[ADA], id[PAT]].sort());
      expect((await row(PAT, MO, Y)).balance).toBe(50);
      // Applying sets the ones that differ, with where the number came from.
      expect((await as(PAT, "POST", "/api/timeoff/reconcile", { csv, apply: true })).applied).toBe(true);
      const mo = await row(PAT, MO, Y);
      expect([mo.balance, onStart ? mo.lines[0].hours : mo.lines.find((l: Json) => l.kind === "set").note, (await row(PAT, SAM, Y)).lines.some((l: Json) => l.kind === "set")]).toEqual([61.25, onStart ? 61.25 : `From Unanet, report of ${day}`, false]);
      expect((await as(PAT, "POST", "/api/timeoff/reconcile", { csv })).changes).toBe(0);
      expect((await as(ADA, "GET", "/api/team/history?limit=5")).some((c: Json) => /set Mo .*'s PTO balance to 61.25 h as of /.test(c.summary))).toBe(true);
    },

    async test_4c_unanet_s_names_needn_t_read_as_ours() {
      const day = today(), sam = (await row(PAT, SAM, Y)).balance, pat = (await row(PAT, PAT, Y)).balance, names = Object.fromEntries((await as(ADA, "GET", "/api/people")).map((p: Json) => [p.login, p.name]));
      const lastOf = (n: string) => n.split(" ").at(-1)!, head = "Person,Hire Date,Period Hours Available";
      // Pat's last name is theirs alone on the team: a formal first name still finds them. Mo and Sam share one here, so "Samuel" finds nobody.
      expect([lastOf(names[MO]), lastOf(names[SAM]) === lastOf(names[MO]), lastOf(names[PAT]) === lastOf(names[MO])]).toEqual([lastOf(names[SAM]), true, false]);
      const csv = [head, `"${lastOf(names[PAT])}, Patricia Q. (PQ)",,${pat}`, `"${lastOf(names[SAM])}, Samuel (SS)",,${sam + 2}`].join("\n");
      const pre = await as(PAT, "POST", "/api/timeoff/reconcile", { csv, day });
      expect(pre.rows.map((r: Json) => [r.person_id, r.how, r.as])).toEqual([[id[PAT], "last", `${lastOf(names[PAT])}, Patricia Q. (PQ)`]]);
      const samRow = `${lastOf(names[SAM])}, Samuel (SS)`;
      expect(pre.skipped).toEqual([{ name: samRow, hours: sam + 2, why: "No one on this team has that name", pick: true }]);
      expect(pre.missing.map((p: Json) => p.person_id)).toContain(id[SAM]);
      // The PM says who it is; applying remembers it for the next report.
      const said = await as(PAT, "POST", "/api/timeoff/reconcile", { csv, day, links: { [samRow]: id[SAM] } });
      expect([said.skipped, said.rows.find((r: Json) => r.person_id === id[SAM])]).toEqual([[], expect.objectContaining({ how: "link", diff: 2 })]);
      expect((await as(PAT, "POST", "/api/timeoff/reconcile", { csv, day })).skipped.length).toBe(1);
      await as(PAT, "POST", "/api/timeoff/reconcile", { csv, day, links: { [samRow]: id[SAM] }, apply: true });
      expect((await row(PAT, SAM, Y)).balance).toBe(Math.round((sam + 2) * 100) / 100);
      const next = await as(PAT, "POST", "/api/timeoff/reconcile", { csv, day });
      expect([next.changes, next.skipped, next.rows.map((r: Json) => r.how)]).toEqual([0, [], ["link", "link"]]);
      // null leaves a row alone; someone on another team can't be linked.
      expect((await as(PAT, "POST", "/api/timeoff/reconcile", { csv, day, links: { [samRow]: null } })).skipped[0].why).toBe("Left alone");
      expect((await as(PAT, "POST", "/api/timeoff/reconcile", { csv, day, links: { [samRow]: id[NIA] } })).skipped[0].why).toBe("That person isn't on this team");
    },

    async test_5_the_booking_check_warns_without_blocking() {
      // Late December: what's left after the days asked about.
      const c = (await as(MO, "POST", "/api/timeoff/check", { person_id: id[MO], days: [`${Y}-12-28`, `${Y}-12-29`] })).check;
      expect(c).toMatchObject({ on: `${Y}-12-28`, hours: 16 });
      expect(c.after).toBe(Math.round((c.before - 16) * 100) / 100);
      const big = (await as(SAM, "POST", "/api/timeoff/check", { days: Array.from({ length: 31 }, (_, i) => `${Y}-12-${String(i + 1).padStart(2, "0")}`) })).check;
      expect(big.short).toBeGreaterThan(0);
      expect(await refused(SAM, "POST", "/api/timeoff/check", { person_id: 999, days: [`${Y}-12-28`] }, 404)).toBe("Person not found");
    },

    async test_6_pto_travels_in_the_export_file() {
      const td = (await as(ADA, "GET", "/api/export")).team_data;
      expect(td.pto_ledger.filter((l: Json) => l.login === NIA).map((l: Json) => l.kind)).toEqual(expect.arrayContaining(["start", "payout", "carry", "adjust"]));
      expect(td.pto_ledger.filter((l: Json) => l.login === MO).map((l: Json) => l.kind)).toEqual(expect.arrayContaining(onStart ? ["start", "set"] : ["start", "adjust", "set"]));
      expect(td.pto_settings.find((s: Json) => s.team === "")).toMatchObject({ start: `${P - 1}-01-01`, carry: 80 });
    },

    async test_7_days_off_by_month() {
      // Nia joins the Web team, so its months add up to hers; half days need an admin's yes (#202).
      const n = (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === NIA);
      await as(ADA, "PATCH", `/api/people/${n.id}`, { team_id: id.web, rev: n.rev });
      await as(ADA, "PATCH", "/api/modules/calendar", { options: { half_day_pto: true } });
      // Last year, from March's first Monday: PTO Mon to Wed, a half day Thu, a Holiday day Fri, part-day OOO the Monday after.
      let m = dayNum(`${P}-03-02`)!;
      while (weekday(m) !== 0) m++;
      const d = (k: number) => isoDay(m + k);
      await as(NIA, "POST", "/api/ooo", { start: d(0), end: d(2), note: "Trip" });
      await as(NIA, "POST", "/api/ooo", { start: d(3), end: d(3), days: [{ day: d(3), type: "pto", half: "pm" }] });
      await as(NIA, "POST", "/api/ooo", { start: d(4), end: d(4), type: "holiday" });
      await as(NIA, "POST", "/api/ooo", { start: d(7), end: d(7), days: [{ day: d(7), type: "ooo", from: "13:00", to: "15:00" }] });
      // She worked last year's Independence Day; Memorial Day she didn't.
      const fed = observed(P).filter(h => h.date.startsWith(`${P}-`)), july4 = fed.find(h => h.name.startsWith("Independence"))!.date;
      await as(ADA, "POST", "/api/ooo/worked", { person_id: id[NIA], day: july4 });
      // Two days of PTO next March, all still to come.
      let f = dayNum(`${Y + 1}-03-02`)!;
      while (weekday(f) !== 0) f++;
      await as(NIA, "POST", "/api/ooo", { start: isoDay(f), end: isoDay(f + 1) });

      const past = await as(ADA, "GET", `/api/timeoff?team=${id.web}&year=${P}`), nia = past.rows[0];
      expect(past.rows.map((r: Json) => r.person_id)).toEqual([id[NIA]]);
      expect(nia.months).toHaveLength(12);
      // March: 3 + 0.5 PTO days, 1 Holiday day; part-day OOO is listed but not counted. A past year has nothing booked.
      expect(nia.months[2]).toEqual({ pto: 3.5, holiday: 1, federal: 0, booked: 0, days: [
        { day: d(0), type: "pto" }, { day: d(1), type: "pto" }, { day: d(2), type: "pto" }, { day: d(3), type: "pto", half: "pm" }, { day: d(4), type: "holiday" }, { day: d(7), type: "ooo" }] });
      // Federal holidays: each month's not worked; July's was.
      const perMonth = (ds: string[]) => Array.from({ length: 12 }, (_, i) => ds.filter(x => +x.slice(5, 7) === i + 1).length);
      expect(nia.months.map((x: Json) => x.federal)).toEqual(perMonth(fed.map(h => h.date).filter(x => x !== july4)));
      expect([nia.months[4].federal, nia.months[6].federal, nia.months[6].days]).toEqual([1, 0, []]);
      expect(nia.months.every((x: Json) => x.booked === 0)).toBe(true);
      expect(nia.months.reduce((a: number, x: Json) => a + x.pto + x.holiday + x.federal, 0)).toBe(4.5 + fed.length - 1);
      // The team's months add up the rows.
      expect(past.months).toEqual(nia.months.map((x: Json) => ({ pto: x.pto, holiday: x.holiday, federal: x.federal, booked: x.booked })));
      // Next year: March's PTO is all booked; a federal holiday is never booked.
      const next = (await as(ADA, "GET", `/api/timeoff?team=${id.web}&year=${Y + 1}`)).rows[0];
      expect(next.months[2]).toMatchObject({ pto: 2, holiday: 0, booked: 2 });
      expect(next.months.reduce((a: number, x: Json) => a + x.booked, 0)).toBe(2);
      expect(next.months.reduce((a: number, x: Json) => a + x.federal, 0)).toBeGreaterThanOrEqual(10);
      // Members can't see it, as with the rest of the tab (#429).
      expect(await refused(MO, "GET", `/api/timeoff?year=${P}`, undefined, 403)).toBe("Only PMs and admins can see time off balances");
    },

    async test_8_an_adjustment_on_a_starting_balance_day_is_refused() {
      // #573: a balance set that day replaces it after anything else that day (decision 79), so +8 h would count for nothing.
      await as(PAT, "POST", "/api/timeoff/ledger", { person_id: id[MO], kind: "set", day: "2026-01-01", hours: 40, note: "HR" });
      const ledger = async () => (await as(ADA, "GET", "/api/export")).team_data.pto_ledger.filter((l: Json) => l.login === MO && l.day === "2026-01-01");
      const before = await ledger();
      expect(await refused(PAT, "POST", "/api/timeoff/ledger", { person_id: id[MO], kind: "adjust", day: "2026-01-01", hours: 8, note: "comp time" }, 400)).toContain("set outright");
      expect(await ledger()).toEqual(before);
      // The day after is fine.
      await as(PAT, "POST", "/api/timeoff/ledger", { person_id: id[MO], kind: "adjust", day: "2026-01-02", hours: 8, note: "comp time" });
    },

    async test_8b_nor_on_a_january_1_whose_carryover_is_still_projected() {
      // #830: next year's carryover is stored only at year end, but its January 1 is already spoken for.
      const next = await row(PAT, PAT, Y + 1), adjust = (day: string) => ({ person_id: id[PAT], kind: "adjust", day, hours: 8, note: "comp time" });
      expect(next.lines[0]).toMatchObject({ day: `${Y + 1}-01-01`, kind: "carry", note: "projected" });
      expect(await refused(ADA, "POST", "/api/timeoff/ledger", adjust(`${Y + 1}-01-01`), 400)).toContain("set outright");
      expect((await as(ADA, "GET", "/api/export")).team_data.pto_ledger.filter((l: Json) => l.login === PAT && l.day === `${Y + 1}-01-01`)).toEqual([]);
      // The day after counts.
      expect((await as(ADA, "POST", "/api/timeoff/ledger", adjust(`${Y + 1}-01-02`))).projected).toBe(Math.round((next.projected + 8) * 100) / 100);
    },

    async test_9_no_federal_holidays_before_the_start_date() {
      // Sam started on 2026-03-01 (#585): New Year's Day, MLK Day and Presidents' Day that year aren't his, nor any before.
      await as(PAT, "PUT", `/api/timeoff/people/${id[SAM]}`, { joined: "2026-03-01" });
      const sam = await row(PAT, SAM, 2026), fed = observed(2026).filter(h => h.date.startsWith("2026-") && h.date >= "2026-03-01");
      expect([sam.months[0], sam.months[1]].map((x: Json) => [x.federal, x.days])).toEqual([[0, []], [0, []]]);
      expect(sam.months.reduce((a: number, x: Json) => a + x.federal, 0)).toBe(fed.length);
      expect(sam.holiday.federal.map((h: Json) => h.date)).toEqual(fed.map(h => h.date));
      expect([sam.holiday.size, sam.holiday.federal_used]).toEqual([fed.length + sam.holiday.floating, fed.length]);
      // The Calendar's Holiday bank agrees.
      const bank = (await as(PAT, "GET", "/api/ooo?from=2026-01-01&to=2026-01-31")).bank.people.find((b: Json) => b.person_id === id[SAM]);
      expect([bank.size, bank.federal.length]).toEqual([sam.holiday.size, fed.length]);
      // Nor do its days (#828): each federal holiday before the start date is named, for Sam only, and can't be marked worked.
      const cal = await as(MO, "GET", "/api/ooo?from=2025-12-01&to=2026-05-31");
      expect(cal.before_start).toEqual(["2025-12-25", "2026-01-01", "2026-01-19", "2026-02-16"].map(day => ({ person_id: id[SAM], day })));
      expect(await refused(SAM, "POST", "/api/ooo/worked", { day: "2026-02-16" }, 400)).toMatch(/^Washington's Birthday is before Sam Member's start date/);
      expect((await as(SAM, "POST", "/api/ooo/worked", { day: "2026-05-25" })).worked).toBe(true);
      await as(SAM, "DELETE", "/api/ooo/worked", { day: "2026-05-25" });
      const before = await row(PAT, SAM, 2025);
      expect([before.months.every((x: Json) => x.federal === 0 && !x.days.length), before.holiday.federal]).toEqual([true, []]);
    },
  }, test);
});

describe("TimeOffYearEndTest", () => {
  const { call, as } = demoServer(), Y = +today().slice(0, 4), P = Y - 1;
  test("an adjustment on this January 1 is refused before last year's end is recorded (#830)", async () => {
    // Nia is tracked since last year, and nobody has opened Time off this year: the carryover isn't stored yet.
    const nia = (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === NIA).id;
    await as(ADA, "PUT", "/api/timeoff/settings", { team: null, start: `${P}-01-01` });
    await as(ADA, "PUT", `/api/timeoff/people/${nia}`, { start_balance: 24, year: P });
    const adjust = (day: string) => call(ADA, "POST", "/api/timeoff/ledger", { person_id: nia, kind: "adjust", day, hours: 8, note: "comp time" });
    const [code, r] = await adjust(`${Y}-01-01`);
    expect([code, r.error]).toEqual([400, expect.stringContaining("set outright")]);
    expect((await adjust(`${Y}-01-02`))[0]).toBe(200);
  });

  test("so is one on an earlier January 1 whose year end isn't recorded yet (#830)", async () => {
    const sam = (await as(ADA, "GET", "/api/people")).find((p: Json) => p.login === "sam@demo.example");
    await as(ADA, "PUT", "/api/timeoff/settings", { team: sam.team_id, start: `${P - 1}-01-01` });
    await as(ADA, "PUT", `/api/timeoff/people/${sam.id}`, { start_balance: 24, year: P - 1 });
    const [code, r] = await call(ADA, "POST", "/api/timeoff/ledger", { person_id: sam.id, kind: "adjust", day: `${P}-01-01`, hours: 8, note: "comp time" });
    expect([code, r.error]).toEqual([400, expect.stringContaining("set outright")]);
  });
});
