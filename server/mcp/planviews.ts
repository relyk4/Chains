// Tools that read one plan (#718): its outline, one item in full, items by the page's filter language, and what the
// page works out (problems, the critical path, releases, progress). Each opens the plan through /api as the token's
// owner and answers from the page's own compute (planread.ts); all are read-only.
import { focusSet, heldBy, lateHeld, linkState } from "../../web/src/model/compute";
import { KIND, LBL, RST } from "../../web/src/model/core";
import { grpSay } from "../../web/src/model/grpDates";
import { queryKeep } from "../../web/src/model/query";
import { planSummary } from "../../web/src/model/summary";
import { statuses, stOf } from "../../web/src/model/statuses";
import { parseQuery } from "../../shared/search";
import type { Item, Link } from "../../web/src/model/types";
import type { Dict, JsonVal } from "../compat";
import type { Out, Tool } from "./kit";
import { findItem, ITEM, more, openPlan, outline, page, PAGE, PLAN, planHead, row, VERSION, type Opened, at } from "./planread";

const ARGS = { plan: PLAN, version: VERSION };
const isOut = (x: unknown): x is Out => !!x && typeof x === "object" && "summary" in x;
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

/** An item's links in words, as the editor shows them. */
const linkOut = (o: Opened, l: Link) => ({ no: o.C.lbl[l.id], name: o.C.map[l.id]?.name ?? "", type: l.type, ...(l.lag ? { lag: l.lag } : {}), state: linkState(o.C, l), ...(l.note ? { note: l.note } : {}) });

/** Why an item is where it is: its step, what it waits on, what holds it up, its link conflicts and date flag. */
function why(o: Opened, n: Item): string[] {
  const { C } = o, out: string[] = [], id = n.id, eff = C.eff[id] ?? "";
  if (C.step[id] !== undefined) out.push(`${n.type === "task" ? "Step" : "Gate after step"} ${C.step[id]} of ${C.N}${C.whyMin(id) ? `: ${C.whyMin(id)}` : ""}.`);
  if (eff === "blocked") out.push(n.blocker.trim() ? "Blocked, with a blocker noted (see blocker)." : "Blocked.");
  const ls = C.links(n), wait = (side: "S" | "F") => ls.filter(l => l.type[1] === side && !C.sat(l)).map(l => `${C.lbl[l.id]} ${C.isX(l.id) ? "is delivered" : l.type[0] === "S" ? "starts" : "finishes"}`);
  if (!C.done(id)) {
    const s = wait("S"), f = wait("F");
    if (s.length) out.push(`Can't start until ${s.join(", ")}.`);
    if (f.length) out.push(`Can't finish until ${f.join(", ")}.`);
    const by = heldBy(C, id); if (by.length) out.push(`Held up by blocked work: ${by.map(d => C.lbl[d]).join(", ")}.`);
    if (lateHeld(C, id)) out.push(`Held up by overdue work: ${C.lateUp[id]!.map(d => C.lbl[d]).join(", ")}.`);
  }
  const bl = ls.filter(l => l.st === "blocked"); if (bl.length) out.push(`Blocked ${bl.length === 1 ? "link" : "links"}: ${bl.map(l => C.lbl[l.id]).join(", ")}.`);
  const w = C.warn[id] ?? [];
  if (w.length) out.push(`Status breaks ${w.length === 1 ? "a link" : `${w.length} links`}: ${w.map(l => `this is ${l.type[1] === "S" ? "started" : "done"} but ${C.lbl[l.id]} has not ${l.type[0] === "S" ? "started" : "finished"} (${l.type})`).join("; ")}.`);
  if (C.crit.has(id)) out.push("On the critical path.");
  return out;
}

/** One item in full: its fields, links both ways, why it is where it is, and its newest comments. */
function item(o: Opened, n: Item, comments: JsonVal[] | null): Dict {
  const { S, C } = o, d: Dict = { ...row(o, n) };
  for (const k of ["team", "key", "url", "blocker", "notes", "pi", "sprint", "repeat", "est", "logged", "left"] as const) if (n[k] !== undefined && n[k] !== "") d[k] = n[k];
  if (n.labels?.length) d.labels = n.labels;
  if (C.rank[n.id]) d.priority = C.rank[n.id];
  if (n.custom) d.custom = Object.fromEntries((S.fields ?? []).filter(f => n.custom![f.id] !== undefined).map(f => [f.name, n.custom![f.id]]));
  if (n.type === "obj" || n.type === "feat") {
    const g = C.gd[n.id]; if (g) d.dates = grpSay(g);
    d.under = (C.kids[n.id] ?? []).map(k => row(o, k));
  }
  if (n.parent && C.map[n.parent]) d.parent = { no: C.lbl[n.parent], name: C.map[n.parent]!.name };
  d.waits_on = C.links(n).map(l => linkOut(o, l));
  d.waited_on_by = (C.succL[n.id] ?? []).map(({ n: s, l }) => ({ ...linkOut(o, l), no: C.lbl[s.id], name: s.name }));
  d.why = why(o, n);
  if (comments) d.comments = comments.slice(-20).map(c => ({ by: c.by_name, at: at(c.created), body: c.body }));
  return d;
}

export const PLAN_VIEWS: Tool[] = [
  {
    name: "plan_outline", title: "Plan outline",
    description: "A plan's items in the page's order: top milestones and externals, then each objective, its features and their tasks. Each has its number, name, status, owner, step, dates, release and any late or at-risk flag. Long plans come in pages.",
    input: { type: "object", properties: { ...ARGS, under: { ...ITEM, description: "only this objective or feature and what's under it" }, ...PAGE }, required: ["plan"], additionalProperties: false },
    covers: ["GET /api/plans/{id}", "GET /api/plans/{id}/versions/{vid}"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      let list = outline(o);
      if (a.under !== undefined) {
        const top = findItem(o, a.under); if (isOut(top)) return top;
        const inside = (n: Item) => { for (let p: string | null = n.id; p; p = o.C.map[p]?.parent ?? null) if (p === top.id) return true; return false };
        list = list.filter(inside);
      }
      const p = page(list, a);
      return { summary: `${plural(p.total, "item")} in the outline.${more(p)}`, data: { plan: planHead(o), steps: o.C.N, items: p.rows.map(n => row(o, n)), ...(p.next_offset === undefined ? {} : { next_offset: p.next_offset }) } };
    },
  },
  {
    name: "plan_item", title: "Plan item",
    description: "One item of a plan in full: its fields, the links it waits on and the ones waiting on it, why it is blocked, held up or late, and its newest comments.",
    input: { type: "object", properties: { plan: PLAN, item: ITEM }, required: ["plan", "item"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const n = findItem(o, a.item); if (isOut(n)) return n;
      const c = await ctx.api("GET", `/api/plans/${o.id}/items/${n.id}/comments`);
      const d = item(o, n, c.status === 200 ? (c.body).comments as JsonVal[] : null);
      return { summary: `${KIND[n.type]}: ${d.status ? `${String(d.status)}` : `${String(d.tasks_done)} tasks done`}.`, data: { plan: planHead(o), item: d } };
    },
  },
  {
    name: "plan_find", title: "Find plan items",
    description: "Items of a plan that match the page's filter language: words; type:task|feat|obj|ms|ext; status:todo|doing|blocked|done|ready|waiting; owner:NAME; release:NAME; label:NAME; sprint:NAME; pi:NAME; late; at-risk; due<2026-03-01, start>=…, done=…, sp>3; combined with AND, OR, NOT and brackets (owner:sam NOT status:done).",
    input: { type: "object", properties: { ...ARGS, query: { type: "string", description: "the filter, as typed in the page's filter box" }, ...PAGE }, required: ["plan", "query"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const q = String(a.query), pq = parseQuery(q);
      if (pq.err) return { summary: pq.err, error: true };
      const keep = queryKeep(o.S, o.C, q);
      if (!keep) return { summary: "The query is empty.", error: true };
      const p = page(outline(o).filter(keep), a);
      return { summary: `${plural(p.total, "item")} match.${more(p)}`, data: { plan: planHead(o), items: p.rows.map(n => row(o, n)), ...(p.next_offset === undefined ? {} : { next_offset: p.next_offset }) } };
    },
  },
  {
    name: "plan_problems", title: "Plan problems",
    description: "What needs attention in a plan, as its summary shows it: blocked and held-up work, late and overdue work, items at risk, link conflicts, blocked links and undelivered externals, each with its items.",
    input: { type: "object", properties: ARGS, required: ["plan"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      // The summary's own problems and words; each one's items are the ones its chip highlights.
      const order = outline(o), out: Dict[] = [];
      for (const [focus, , n, , words, about, shown] of planSummary(o.C).probs) {
        if (!shown) continue;
        const set = focusSet(o.C, { sel: null, selRel: null, focus }) ?? new Set<string>(), items = order.filter(x => set.has(x.id));
        out.push({ problem: `${n} ${words}`, about, items: items.slice(0, 100).map(x => row(o, x)), ...(items.length > 100 ? { items_total: items.length } : {}) });
      }
      return { summary: out.length ? `Needs attention: ${out.map(p => String(p.problem)).join("; ")}.` : "Nothing needs attention.", data: { plan: planHead(o), problems: out } };
    },
  },
  {
    name: "plan_critical_path", title: "Critical path",
    description: "A plan's critical path: the chain of work that sets how many steps the plan takes, from the first step to the last.",
    input: { type: "object", properties: ARGS, required: ["plan"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      // compute() walks the path from its end back; reversed, it reads from the first step on.
      const list = [...o.C.crit].reverse().map(id => o.C.map[id]!);
      return { summary: `${plural(list.length, "item")} on the critical path, over ${plural(o.C.N, "step")}.`, data: { plan: planHead(o), steps: o.C.N, path: list.map(n => row(o, n)) } };
    },
  },
  {
    name: "plan_releases", title: "Plan releases",
    description: "Each release of a plan: its status and due date, how far along it is, what it still needs (its own tasks, and the work, milestones and externals outside it that they wait on), the step it lands in, and whether it is overdue or at risk.",
    input: { type: "object", properties: ARGS, required: ["plan"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const { C } = o, lb = (ids: Iterable<string>) => [...ids].map(id => C.lbl[id]);
      const rels = C.rel.map(x => ({
        id: x.r.id, name: x.r.name, status: RST[x.r.status] ?? x.r.status, ...(x.r.due ? { due: x.r.due } : {}), ...(x.r.target ? { target: x.r.target } : {}),
        tasks_done: `${x.done} of ${x.ts.length}`, pct: x.ts.length ? Math.round(x.done * 100 / x.ts.length) : 0, lands_in_step: x.land || null,
        blocked_or_held_up: x.blk, open_tasks: lb(x.todo), needs_outside: { tasks: lb(x.up), milestones: lb(x.ms), externals: lb(x.xt) },
        ...(x.od ? { overdue_days: x.od } : {}), ...(x.rk ? { at_risk: `${plural(x.rk, "item")} due after the release`, late_items: [...lb((x.after ?? []).map(t => t.id)), ...lb(x.xlate ?? [])] } : {}),
      }));
      const risky = rels.filter(r => r.overdue_days || r.at_risk).length;
      return { summary: `${plural(rels.length, "release")}${risky ? `, ${risky} overdue or at risk` : ""}.`, data: { plan: planHead(o), releases: rels } };
    },
  },
  {
    name: "plan_progress", title: "Plan progress",
    description: "A plan's progress: tasks done of the total, tasks by status, story points done, milestones reached and externals delivered.",
    input: { type: "object", properties: ARGS, required: ["plan"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const { S, C } = o, ts = C.order, { c, n, nd, pct, mr, xd } = planSummary(C), own: Dict = {};
      if (S.statuses) for (const t of ts) { const k = stOf(statuses(S), t).name; own[k] = ((own[k] as number | undefined) ?? 0) + 1 }
      const sp = ts.reduce((s, t) => s + (t.sp ?? 0), 0), spDone = ts.filter(t => C.done(t.id)).reduce((s, t) => s + (t.sp ?? 0), 0);
      return {
        summary: n ? `${nd} of ${n} tasks done (${pct}%).` : "No tasks yet.",
        data: { plan: planHead(o), tasks_done: nd, tasks: n, pct, by_status: Object.fromEntries(Object.entries(c).map(([k, v]) => [LBL[k] ?? k, v])), ...(S.statuses ? { by_plan_status: own } : {}),
          ...(sp ? { sp_done: spDone, sp } : {}), milestones_reached: `${mr} of ${C.mss.length}`, externals_delivered: `${xd} of ${C.exts.length}`, steps: C.N },
      };
    },
  },
];
