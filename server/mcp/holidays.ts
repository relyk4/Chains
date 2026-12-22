// Holiday and PTO tools (#720): the year's holidays and an admin's changes to them, marking a federal holiday worked,
// Holiday banks, PTO balances (the Time off tab), the PTO check before booking, and the settings a PM or admin
// controls. Each calls the Calendar's /api route as the token's owner, so roles, the bank and the PTO rules are the
// routes'. Marking a holiday worked isn't offered while an admin has Holiday banking off.
import { personHolidays } from "../holidays";
import { banking } from "../bank";
import { workingDays } from "../../shared/timeoff";
import { today } from "../../shared/dates";
import { CFG } from "../config";
import type { Dict, JsonVal } from "../compat";
import { call, DAY, type Tool } from "./kit";
import { isOut, plural } from "./planread";

const YEAR = { year: { type: "integer", description: "the year (default this one)" } };
const PERSON = { person_id: { type: "integer", description: "whose; default you" } };

/** A Holiday bank in short: its size, used and left, and the federal holidays marked worked. */
const bankOut = (b: JsonVal) => ({ person_id: b.person_id, name: b.name, year: b.year, size: b.size, federal: (b.federal as unknown[]).length, floating: b.floating,
  used: b.used, left: b.left, worked: (b.federal as JsonVal[]).filter(h => h.worked).map(h => h.date) });

export const HOLIDAYS: Tool[] = [
  {
    name: "calendar_holidays", title: "Holidays", module: "calendar",
    description: "A year's holidays: the days off for everyone (the federal holidays on their observed dates and any a team added), and which federal ones an admin turned off.",
    input: { type: "object", properties: YEAR, additionalProperties: false },
    covers: ["GET /api/holidays"],
    async run(ctx, a) {
      const r = await call(ctx, "GET", `/api/holidays${a.year === undefined ? "" : `?year=${String(a.year)}`}`); if (isOut(r)) return r;
      return { summary: `${plural((r.holidays as unknown[]).length, "holiday")} in ${String(r.year)}.`,
        data: { year: r.year, holidays: r.holidays, turned_off: (r.federal as JsonVal[]).filter(f => f.off).map(f => ({ date: f.date, name: f.name })),
          added: (r.overrides as JsonVal[]).filter(o => o.kind === "add").map(o => ({ date: o.date, name: o.name })) } };
    },
  },
  {
    name: "calendar_add_holiday", title: "Add a holiday", module: "calendar", role: "admin", writes: true,
    description: "Add a day off for everyone (a company holiday).",
    input: { type: "object", properties: { date: DAY, name: { type: "string" } }, required: ["date", "name"], additionalProperties: false },
    covers: ["POST /api/holidays"],
    async run(ctx, a) {
      const r = await call(ctx, "POST", "/api/holidays", { kind: "add", date: a.date, name: a.name }); if (isOut(r)) return r;
      return { summary: `Holiday added on ${String(a.date)}.` };
    },
  },
  {
    name: "calendar_turn_off_holiday", title: "Turn off a federal holiday", module: "calendar", role: "admin", writes: true,
    description: "Make a federal holiday a working day for everyone that year (its observed date).",
    input: { type: "object", properties: { date: DAY }, required: ["date"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const r = await call(ctx, "POST", "/api/holidays", { kind: "off", date: a.date }); if (isOut(r)) return r;
      return { summary: `The holiday on ${String(a.date)} is a working day now.` };
    },
  },
  {
    name: "calendar_undo_holiday_change", title: "Undo a holiday change", module: "calendar", role: "admin", writes: true, destructive: true,
    description: "Undo an admin's holiday change on a date: remove an added holiday, or turn a federal holiday back on.",
    input: { type: "object", properties: { date: DAY }, required: ["date"], additionalProperties: false },
    covers: ["DELETE /api/holidays/{id}"],
    async run(ctx, a) {
      const r = await call(ctx, "GET", `/api/holidays?year=${String(a.date).slice(0, 4)}`); if (isOut(r)) return r;
      const o = (r.overrides as JsonVal[]).find(x => x.date === a.date);
      if (!o) return { summary: "No holiday change on that date.", error: true };
      const d = await call(ctx, "DELETE", `/api/holidays/${String(o.id)}`, { rev: o.rev }); if (isOut(d)) return d;
      return { summary: o.kind === "add" ? "The added holiday is gone." : "The federal holiday is back on." };
    },
  },
  {
    name: "calendar_mark_holiday_worked", title: "Mark a federal holiday worked", module: "calendar", writes: true,
    description: "Mark a federal holiday someone worked: it becomes a working day for them and goes back into their Holiday bank. undo takes that back.",
    input: { type: "object", properties: { day: DAY, ...PERSON, undo: { type: "boolean" } }, required: ["day"], additionalProperties: false },
    covers: ["POST / DELETE /api/ooo/worked"],
    offered: con => banking(con) !== "off",
    async run(ctx, a) {
      const r = await call(ctx, a.undo === true ? "DELETE" : "POST", "/api/ooo/worked", { person_id: a.person_id ?? ctx.me.id, day: a.day }); if (isOut(r)) return r;
      return { summary: a.undo === true ? "Unmarked: it's a holiday for them again." : "Marked worked; the day is back in their Holiday bank.", data: { bank: bankOut(r), capacity: r.capacity } };
    },
  },
  {
    name: "calendar_holiday_bank", title: "Holiday bank", module: "calendar",
    description: "Holiday banks for a year: each person's Holiday days (federal plus floating), how many are used and left, and the federal holidays they worked.",
    input: { type: "object", properties: { ...YEAR, ...PERSON }, additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const y = (a.year as number | undefined) ?? +today(CFG.timezone).slice(0, 4);
      const r = await call(ctx, "GET", `/api/ooo?from=${y}-01-01&to=${y}-12-31`); if (isOut(r)) return r;
      const banks = (r.bank.people as JsonVal[]).filter(b => a.person_id === undefined || b.person_id === a.person_id).map(bankOut);
      return { summary: `${plural(banks.length, "Holiday bank")} for ${y}.`, data: { year: y, default_floating: r.bank.default, banking: r.bank.banking, banks } };
    },
  },
  {
    name: "calendar_time_off_balances", title: "PTO balances", module: "calendar", role: "pm",
    description: "The Time off tab for a year: each person's PTO balance in hours (accrued, taken, booked, projected), their rate, and their Holiday bank; with the team's settings.",
    input: { type: "object", properties: { ...YEAR, team_id: { type: "integer", description: "another team's id (admins)" } }, additionalProperties: false },
    covers: ["GET /api/timeoff"],
    async run(ctx, a) {
      const qs = [a.team_id === undefined ? "" : `team=${String(a.team_id)}`, a.year === undefined ? "" : `year=${String(a.year)}`].filter(Boolean).join("&");
      const r = await call(ctx, "GET", `/api/timeoff${qs ? `?${qs}` : ""}`); if (isOut(r)) return r;
      const rows = (r.rows as JsonVal[]).map(x => ({ person_id: x.person_id, name: x.name, balance_h: x.balance, accrued_h: x.accrued, taken_h: x.taken, taken_days: x.taken_days, booked_h: x.booked,
        projected_h: x.projected, rate_h_per_payday: x.rate, ...(x.custom ? { own_rate: true } : {}), holiday: x.holiday ? bankOut(x.holiday) : null }));
      return { summary: `${plural(rows.length, "person", "people")} in ${String(r.year)}.`, data: { year: r.year, team_id: r.team_id, settings: r.settings, paydays: r.paydays, rows, totals: r.totals } };
    },
  },
  {
    name: "calendar_check_pto", title: "Check PTO before booking", module: "calendar",
    description: "What booking PTO from start to end would do to someone's balance: hours, the balance before and after, and how short it would be. Books nothing.",
    input: { type: "object", properties: { start: DAY, end: DAY, ...PERSON, half: { type: "boolean", description: "a half day (start and end the same day)" } }, required: ["start", "end"], additionalProperties: false },
    covers: ["POST /api/timeoff/check"],
    async run(ctx, a) {
      const person = (a.person_id as number | undefined) ?? ctx.me.id, start = String(a.start), end = String(a.end);
      const days = ctx.read(con => workingDays(start, end, personHolidays(con, person, start, end)));
      if (!days.length) return { summary: "There are no working days from start to end.", error: true };
      const r = await call(ctx, "POST", "/api/timeoff/check", { person_id: person, days, half: a.half === true ? days : [] }); if (isOut(r)) return r;
      const c = r.check;
      return { summary: c.short > 0 ? `That would leave them ${String(c.short)} h short.` : `That uses ${String(c.hours)} h; ${String(c.after)} h left after.`, data: { person: r.name, days, ...c } };
    },
  },
  {
    name: "calendar_set_holiday_allowance", title: "Set floating holidays", module: "calendar", role: "pm", writes: true,
    description: "Set how many floating holidays a person gets per year (or back to everyone's with reset), or, as an admin, everyone's default.",
    input: { type: "object", properties: { allowance: { type: "integer", description: "floating holidays per year, 0 to 50" }, person_id: { type: "integer", description: "one person (their PM or an admin); left out: everyone's default (admins)" },
      reset: { type: "boolean", description: "the person goes back to everyone's default" } }, additionalProperties: false },
    covers: ["PUT /api/floating/default", "PUT /api/floating/people/{id}"],
    async run(ctx, a) {
      if (a.person_id === undefined) {
        if (a.allowance === undefined) return { summary: "allowance is required", error: true };
        const r = await call(ctx, "PUT", "/api/floating/default", { allowance: a.allowance }); if (isOut(r)) return r;
        return { summary: `Everyone's default is ${plural(a.allowance as number, "floating holiday")} a year.` };
      }
      if (a.allowance === undefined && a.reset !== true) return { summary: "Give allowance, or reset to go back to everyone's default.", error: true };
      const r = await call(ctx, "PUT", `/api/floating/people/${String(a.person_id)}`, { allowance: a.reset === true ? null : a.allowance }); if (isOut(r)) return r;
      return { summary: "Allowance set.", data: { bank: r.size === undefined ? r : bankOut(r) } };
    },
  },
  {
    name: "calendar_set_holiday_banking", title: "Holiday banking", module: "calendar", role: "admin", writes: true,
    description: "Whether a worked federal holiday goes back into the Holiday bank: off, any (any day marked worked) or after (only once the day has passed).",
    input: { type: "object", properties: { mode: { type: "string", enum: ["off", "any", "after"] } }, required: ["mode"], additionalProperties: false },
    covers: ["PUT /api/floating/banking"],
    async run(ctx, a) {
      const r = await call(ctx, "PUT", "/api/floating/banking", { mode: a.mode }); if (isOut(r)) return r;
      return { summary: `Holiday banking is ${String(a.mode)}.` };
    },
  },
  {
    name: "calendar_set_pto_settings", title: "Team PTO settings", module: "calendar", role: "pm", writes: true,
    description: "A team's PTO settings: the default accrual in hours per pay day (from the next pay day), the carryover limit in hours, and the day starting balances apply from.",
    input: { type: "object", properties: { rate: { type: "number" }, carry: { type: "number" }, start: DAY, team_id: { type: "integer", description: "another team (admins); default yours" } }, additionalProperties: false },
    covers: ["PUT /api/timeoff/settings"],
    async run(ctx, a) {
      const body: Dict = Object.fromEntries(["rate", "carry", "start"].filter(k => a[k] !== undefined).map(k => [k, a[k]]));
      if (a.team_id !== undefined) body.team = a.team_id;
      const r = await call(ctx, "PUT", "/api/timeoff/settings", body); if (isOut(r)) return r;
      return { summary: "PTO settings saved.", data: { settings: r.settings ?? r } };
    },
  },
  {
    name: "calendar_set_person_pto", title: "A person's PTO settings", module: "calendar", role: "pm", writes: true,
    description: "A person's own PTO accrual rate (hours per pay day; reset_rate for the team's), the day they joined, or their starting balance for a year.",
    input: { type: "object", properties: { person_id: { type: "integer" }, rate: { type: "number" }, reset_rate: { type: "boolean" }, joined: DAY,
      start_balance: { type: "number", description: "hours at the start of year" }, year: { type: "integer" } }, required: ["person_id"], additionalProperties: false },
    covers: ["PUT /api/timeoff/people/{id}"],
    async run(ctx, a) {
      const body: Dict = Object.fromEntries(["rate", "joined", "start_balance", "year"].filter(k => a[k] !== undefined).map(k => [k, a[k]]));
      if (a.reset_rate === true) body.rate = null;
      const r = await call(ctx, "PUT", `/api/timeoff/people/${String(a.person_id)}`, body); if (isOut(r)) return r;
      return { summary: "Saved.", data: { balance_h: r.balance, rate_h_per_payday: r.rate } };
    },
  },
  {
    name: "calendar_reconcile_pto", title: "Reconcile PTO with Unanet", module: "calendar", role: "pm", writes: true,
    description: "Compare a team's PTO balances with Unanet's People Accrual Summary (its CSV text) and, with apply, set those that differ to Unanet's. Call it without apply first and show the person what would change.",
    input: { type: "object", properties: { csv: { type: "string", description: "the report's CSV text, whole" }, day: { ...DAY, description: "the day the report was run, when not today" },
      team_id: { type: "integer", description: "default your team" }, apply: { type: "boolean", description: "true to set the balances; left out only previews" },
      links: { type: "object", description: "who a skipped row is: the name as the report gives it, to the person's id (from not_in_report); remembered once applied", additionalProperties: { type: ["integer", "null"] } } },
    required: ["csv"], additionalProperties: false },
    covers: ["POST /api/timeoff/reconcile"],
    async run(ctx, a) {
      const r = await call(ctx, "POST", "/api/timeoff/reconcile", { csv: a.csv, day: a.day, team: a.team_id, apply: a.apply === true, links: a.links }); if (isOut(r)) return r;
      const n = r.changes as number, rows = (r.rows as Dict[]).map(x => ({ name: x.name, ...(x.how === "name" ? {} : { in_report_as: x.as, matched_by: x.how }), unanet_h: x.unanet, here_h: x.chains, change_h: x.diff }));
      return { summary: r.applied ? `Set ${String(n)} PTO balances from Unanet as of ${String(r.day)}.` : `${String(n)} of ${String(rows.length)} balances differ from Unanet as of ${String(r.day)}; nothing changed yet.`,
        data: { day: r.day, rows, skipped: r.skipped, not_in_report: r.missing } };
    },
  },
  {
    name: "calendar_adjust_pto", title: "Adjust a PTO balance", module: "calendar", role: "pm", writes: true,
    description: "Add or take PTO hours from someone's balance with a note (adjust), or set their balance as of a day from HR's records (set).",
    input: { type: "object", properties: { person_id: { type: "integer" }, kind: { type: "string", enum: ["adjust", "set"] }, day: DAY,
      hours: { type: "number", description: "adjust: hours to add (negative to take); set: the balance" }, note: { type: "string", description: "what it's for (needed to adjust)" } },
    required: ["person_id", "kind", "day", "hours"], additionalProperties: false },
    covers: ["POST /api/timeoff/ledger"],
    async run(ctx, a) {
      const r = await call(ctx, "POST", "/api/timeoff/ledger", { ...a }); if (isOut(r)) return r;
      return { summary: `Saved; the balance is ${String(r.balance)} h.`, data: { balance_h: r.balance } };
    },
  },
];
