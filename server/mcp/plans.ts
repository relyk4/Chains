// Tools that find plans and read across them (#718): the plans you can open, search over them, a plan's history and
// versions, and the Portfolio's view of several plans. All read through /api as the token's owner, so a plan they
// can't open is neither listed nor found, exactly as in the page (#375); all are read-only.
import { pfPlan } from "../../web/src/model/portfolio";
import type { JsonVal } from "../compat";
import { today } from "../../shared/dates";
import { CFG } from "../config";
import { loadPlan } from "../planmodel";
import { refusal, DAY, type Out, type Tool } from "./kit";
import { at, findItem, ITEM, more, openPlan, page, PAGE, PLAN, planHead } from "./planread";

const isOut = (x: unknown): x is Out => !!x && typeof x === "object" && "summary" in x;
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const isoOf = (n: number | null | undefined) => n === null || n === undefined ? undefined : new Date(n * 864e5).toISOString().slice(0, 10);

export const PLANS: Tool[] = [
  {
    name: "plan_list", title: "List plans",
    description: "The plans you can open: id, name, team, when last saved and by whom, and your access. Archived plans only when asked.",
    input: { type: "object", properties: { archived: { type: "boolean", description: "list the archived plans instead of the live ones" }, ...PAGE }, additionalProperties: false },
    covers: ["GET /api/plans"],
    async run(ctx, a) {
      const r = await ctx.api("GET", `/api/plans${a.archived ? "?archived=1" : ""}`);
      if (r.status >= 400) return refusal(r);
      const teams = ctx.read(con => new Map((con.query("SELECT id, name FROM teams").all() as { id: number; name: string }[]).map(t => [t.id, t.name])));
      const p = page(r.body as JsonVal[], a);
      return {
        summary: `${plural(p.total, "plan")} you can open.${more(p)}`,
        data: { plans: p.rows.map(x => ({ id: x.id, name: x.name, ...(x.team ? { team: teams.get(x.team) ?? x.team } : {}), updated: at(x.updated), updated_by: x.updated_by,
          ...(x.archived ? { archived: true } : {}), ...(x.my_access ? { access: x.my_access } : {}) })), ...(p.next_offset === undefined ? {} : { next_offset: p.next_offset }) },
      };
    },
  },
  {
    name: "plan_search", title: "Search plans",
    description: "Search every plan you can open, as the page's search does: plans by name, and items, releases, decisions and risks that match. The query takes words and the filter language of plan_find (owner:sam status:blocked, late, due<2026-03-01, plan:NAME…).",
    input: { type: "object", properties: { query: { type: "string", description: "what to look for" }, limit: { type: "integer", description: "how many items at most (default 50, at most 500)" } }, required: ["query"], additionalProperties: false },
    covers: ["GET /api/search"],
    async run(ctx, a) {
      const r = await ctx.api("GET", `/api/search?q=${encodeURIComponent(String(a.query))}&limit=${String(a.limit ?? 50)}`);
      if (r.status >= 400) return refusal(r);
      const b = r.body, items = b.items as JsonVal[];
      return {
        summary: `${plural((b.plans as unknown[]).length, "plan")} and ${plural(b.items_total as number, "item")} match${items.length < (b.items_total as number) ? `; ${items.length} shown` : ""}.`,
        data: { plans: (b.plans as JsonVal[]).map(p => ({ id: p.id, name: p.name })), items: items.map(i => ({ plan: i.plan, plan_name: i.plan_name, id: i.id, type: i.type, name: i.name,
          ...(i.owner ? { owner: i.owner } : {}), ...(i.status ? { status: i.status } : {}), ...(i.key ? { key: i.key } : {}), ...(i.snippet ? { snippet: i.snippet } : {}) })), items_total: b.items_total },
      };
    },
  },
  {
    name: "plan_history", title: "Plan history",
    description: "What changed in a plan, newest first: each change's item, field, old and new value, who made it and when. Narrow it to one item, a person, or changes since a date.",
    input: {
      type: "object", properties: {
        plan: PLAN, item: { ...ITEM, description: "only this item's changes" }, since: { ...DAY, description: "only changes on or after this day, YYYY-MM-DD" },
        by: { type: "string", description: "only changes by this person (part of their name)" }, ...PAGE,
      }, required: ["plan"], additionalProperties: false,
    },
    covers: ["GET /api/plans/{id}/changes"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      let item = "";
      if (a.item !== undefined) { const n = findItem(o, a.item); if (isOut(n)) return n; item = `&item=${n.id}` }
      const r = await ctx.api("GET", `/api/plans/${o.id}/changes?limit=5000${item}`);
      if (r.status >= 400) return refusal(r);
      const since = a.since === undefined ? null : Date.parse(`${String(a.since)}T00:00:00Z`) / 1000, by = typeof a.by === "string" ? a.by.toLowerCase() : null;
      const list = (r.body as JsonVal[]).filter(c => (since === null || c.ts >= since) && (by === null || String(c.user).toLowerCase().includes(by)));
      const p = page(list, a);
      return {
        summary: `${plural(p.total, "change")}.${more(p)}`,
        data: { plan: planHead(o), changes: p.rows.map(c => ({ at: at(c.ts), by: c.user, ...(o.C.lbl[c.item_id] ? { no: o.C.lbl[c.item_id] } : {}), item: c.item_name, field: c.field, old: c.old, new: c.new })),
          ...(p.next_offset === undefined ? {} : { next_offset: p.next_offset }) },
      };
    },
  },
  {
    name: "plan_versions", title: "Plan versions",
    description: "A plan's saved versions, newest first: id, when, who, its note and how many changes. Read one with plan_outline's version.",
    input: { type: "object", properties: { plan: PLAN, ...PAGE }, required: ["plan"], additionalProperties: false },
    covers: ["GET /api/plans/{id}/versions"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const r = await ctx.api("GET", `/api/plans/${o.id}/versions?limit=2000`);
      if (r.status >= 400) return refusal(r);
      const p = page(r.body as JsonVal[], a);
      return { summary: `${plural(p.total, "version")}.${more(p)}`, data: { plan: planHead(o), versions: p.rows.map(v => ({ id: v.id, at: at(v.ts), by: v.user, ...(v.note ? { note: v.note } : {}), changes: v.nchanges })),
        ...(p.next_offset === undefined ? {} : { next_offset: p.next_offset }) } };
    },
  },
  {
    name: "plan_portfolio", title: "Portfolio",
    description: "Several plans at once, as the Portfolio page shows them: each plan's progress and worst late or at-risk flag, and its objectives, features and releases with their dates and progress. Without plans: every live plan you can open (at most 50).",
    input: { type: "object", properties: { plans: { type: "string", description: "plan ids, comma-separated (default: all you can open)" } }, additionalProperties: false },
    covers: ["GET /api/portfolio"],
    async run(ctx, a) {
      const r = await ctx.api("GET", `/api/portfolio${a.plans ? `?plans=${encodeURIComponent(String(a.plans))}` : ""}`);
      if (r.status >= 400) return refusal(r);
      const plans = ((r.body).plans as JsonVal[]).flatMap(p => {
        const S = loadPlan(p.data); if (!S) return [];
        // As of the server's today, as every other answer.
        const pf = pfPlan(p.id, p.name, S.cal.asof ? S : { ...S, cal: { ...S.cal, asof: today(CFG.timezone) } });
        return [{ id: pf.id, name: pf.name, tasks_done: `${pf.done} of ${pf.total}`, pct: pf.pct, ...flags(pf), rows: pf.rows.map(x => ({
          kind: x.kind === "obj" ? "Objective" : x.kind === "feat" ? "Feature" : "Release", name: x.name, ...(x.a !== null ? { from: isoOf(x.a) } : {}), ...(x.b !== null ? { to: isoOf(x.b) } : {}),
          tasks_done: `${x.done} of ${x.total}`, ...flags(x), ...(x.own?.flag ? { own_dates_flag: x.own.flag } : {}),
        })) }];
      });
      const bad = plans.filter(p => p.overdue_days || p.late_start_days || p.at_risk_days).length;
      return { summary: `${plural(plans.length, "plan")}${bad ? `, ${bad} with late or at-risk work` : ""}.`, data: { plans } };
    },
  },
];

/** A portfolio row's flags in words a reader keeps: days overdue, days late to start, days at risk. */
const flags = (f: { od?: number; ls?: number; rk?: number }): { overdue_days?: number; late_start_days?: number; at_risk_days?: number } => ({ ...(f.od ? { overdue_days: f.od } : {}), ...(f.ls ? { late_start_days: f.ls } : {}), ...(f.rk ? { at_risk_days: f.rk } : {}) });
