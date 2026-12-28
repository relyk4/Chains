// What the plan tools share (#718): opening a plan the way the page does (through /api as the token's owner, so a plan
// they can't open stays unlisted, unfound and unreadable), naming plans and items the way a person would, and an item
// as a reader sees it. Every computed answer comes from the page's model (server/planmodel.ts); nothing is worked out
// again here. The raw plan document never goes out: items carry their number and name as the page shows them, short
// field names and no view state.
import { flagT, groupRows, heldUp, itemState, lateHeld, stateSay, tasksUnder } from "../../web/src/model/compute";
import { KIND, tkKey } from "../../web/src/model/core";
import { grpFlagT, isGrp } from "../../web/src/model/grpDates";
import { statuses, stOf } from "../../web/src/model/statuses";
import type { Computed, Item, Plan } from "../../web/src/model/types";
import type { Dict, JsonVal } from "../compat";
import { computePlan, storedPlan } from "../planmodel";
import { refusal, type Ctx, type Out } from "./kit";

/** A plan as the tools read it. */
export interface Opened { id: string; name: string; rev: number; updated: number; updated_by: string; version: number | null; S: Plan; C: Computed }

export const PLAN = { type: "string", description: "the plan's id, or its name as plan_list shows it" };
export const VERSION = { type: "integer", description: "read a saved version instead of the latest (its id, from plan_versions)" };
export const ITEM = { type: "string", description: "the item's number as the page shows it (1.2.3, M1, X2), its ticket key, or its id" };
export const PAGE = {
  offset: { type: "integer", description: "where to continue from: the next_offset of the previous answer (default 0)" },
  limit: { type: "integer", description: "how many at most (default 50, at most 200)" },
};

/** Whether a helper answered with a tool result (a refusal) rather than what was asked for. */
export const isOut = (x: unknown): x is Out => !!x && typeof x === "object" && "summary" in x;
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

/** One page of a list: items, and next_offset when there are more. */
export function page<T>(list: readonly T[], a: Dict): { rows: T[]; total: number; next_offset?: number } {
  const off = Math.max(0, (a.offset as number | undefined) ?? 0), lim = Math.min(200, Math.max(1, (a.limit as number | undefined) ?? 50));
  const rows = list.slice(off, off + lim);
  return { rows, total: list.length, ...(off + lim < list.length ? { next_offset: off + lim } : {}) };
}
/** "12 of 40 shown; continue with offset 12" when a page is partial. */
export const more = (p: { rows: unknown[]; total: number; next_offset?: number }) =>
  p.next_offset === undefined ? "" : ` ${p.rows.length} shown; call again with offset ${p.next_offset} for more.`;

/** ISO time of an epoch-seconds stamp. */
export const at = (ts: number) => new Date(ts * 1000).toISOString().replace(/\.\d+Z$/, "Z");

/** The plan named by `a.plan` (an id, else a name, exact or the one that contains it), at `a.version` when given. */
export async function openPlan(ctx: Ctx, a: Dict): Promise<Opened | Out> {
  const want = String(a.plan).trim();
  let r = /^[\w-]{1,64}$/.test(want) ? await ctx.api("GET", `/api/plans/${want}`) : null;
  if (!r || r.status === 404) {
    const live = await ctx.api("GET", "/api/plans");
    if (live.status >= 400) return refusal(live);
    const old = await ctx.api("GET", "/api/plans?archived=1");
    const low = want.toLowerCase(), plans = [...live.body as JsonVal[], ...old.status === 200 ? old.body as JsonVal[] : []];
    const hit = plans.filter(p => String(p.name).toLowerCase() === low), near = hit.length ? hit : plans.filter(p => String(p.name).toLowerCase().includes(low));
    if (near.length !== 1) {
      return { summary: near.length ? `${near.length} plans you can open match that name; name one by its id.` : "No plan you can open has that id or name; plan_list lists them.",
        data: { matches: near.map(p => ({ id: p.id, name: p.name })) }, error: true };
    }
    r = await ctx.api("GET", `/api/plans/${String(near[0].id)}`);
  }
  if (r.status >= 400) return refusal(r);
  const p = r.body;
  let data: unknown = p.data, version: number | null = null;
  if (a.version !== undefined) {
    const v = await ctx.api("GET", `/api/plans/${String(p.id)}/versions/${String(a.version)}`);
    if (v.status >= 400) return refusal(v);
    data = (v.body).data; version = a.version as number;
  }
  const S = storedPlan(data);
  return { id: p.id, name: p.name, rev: p.rev, updated: p.updated, updated_by: p.updated_by, version, S, C: computePlan(S) };
}

/** The plan's header in an answer. */
export const planHead = (o: Opened) => ({ id: o.id, name: o.name, rev: o.rev, updated: at(o.updated), ...(o.version === null ? {} : { version: o.version }), as_of: isoOf(o.C.T) });
const isoOf = (n: number) => new Date(n * 864e5).toISOString().slice(0, 10);

/** The item `ref` names: its id, its number as shown (1.2.3, M1), its ticket key, or its name (exactly, any case,
 * else the one name that contains it). Several matches are returned to choose from, never guessed between. */
export function findItem(o: Opened, ref: unknown): Item | Out {
  const s = String(ref).trim(), low = s.toLowerCase(), { S, C } = o;
  if (C.map[s]) return C.map[s];
  const tiers = [
    (i: Item) => C.lbl[i.id] === s || C.code[i.id] === s,
    (i: Item) => tkKey(i) !== "" && tkKey(i).toLowerCase() === low,
    (i: Item) => i.name.trim().toLowerCase() === low,
    (i: Item) => low.length > 2 && i.name.toLowerCase().includes(low),
  ];
  for (const t of tiers) {
    const hit = S.items.filter(t);
    if (hit.length === 1) return hit[0]!;
    if (hit.length > 1) {
      return { summary: `${hit.length} items match that; name one by its number.`, data: { matches: hit.slice(0, 20).map(i => ({ no: C.lbl[i.id], type: KIND[i.type], name: i.name })) }, error: true };
    }
  }
  return { summary: "There's no item with that number, key, name or id in this plan; plan_outline or plan_find lists them.", error: true };
}

/** The release `ref` names: its id or its name (exactly, any case, else the one that contains it). */
export function findRelease(o: Opened, ref: unknown): string | Out {
  const s = String(ref).trim(), low = s.toLowerCase(), rs = o.S.releases;
  const hit = rs.filter(r => r.id === s || r.name.toLowerCase() === low), near = hit.length ? hit : rs.filter(r => r.name.toLowerCase().includes(low));
  if (near.length === 1) return near[0]!.id;
  return { summary: near.length ? `${near.length} releases match that; name one exactly.` : "There's no release by that name in this plan; plan_releases lists them.",
    data: { matches: near.map(r => ({ id: r.id, name: r.name })) }, error: true };
}

/** An item in a line, as a reader sees it in the page: number, kind, name, state, owner, step, dates, release, flag.
 * Empty fields are left out. */
export function row(o: Opened, n: Item): Dict {
  const { S, C } = o, out: Dict = { id: n.id, no: C.lbl[n.id] ?? "", type: KIND[n.type], name: n.name };
  if (isGrp(n)) {
    const ts = tasksUnder(C, n), done = ts.filter(t => C.done(t.id)).length, g = C.gd[n.id];
    out.tasks_done = `${done} of ${ts.length}`;
    if (n.owner) out.owner = n.owner;
    if (g?.sb !== null && g?.sb !== undefined) out.start = isoOf(g.sb);
    if (g?.due !== null && g?.due !== undefined) out.due = isoOf(g.due);
    const f = grpFlagT(C, g); if (f) out.flag = f;
    const rel = S.releases.find(r => r.id === n.rel); if (rel) out.release = rel.name;
    return out;
  }
  const eff = itemState(C, n);
  out.status = stateSay(C, n);
  if (n.type === "task" && S.statuses) { const own = stOf(statuses(S), n).name; if (own !== out.status) out.plan_status = own }
  if (n.owner) out.owner = n.owner;
  if (C.step[n.id] !== undefined) out.step = C.step[n.id];
  for (const [k, f] of [["start", "startBy"], ["due", "due"], ["started", "startedOn"], ["done_on", "doneOn"]] as const) if (n[f]) out[k] = n[f];
  // relOf covers tasks, which take their feature's; a milestone's or external's is its own (#565).
  const rel = S.releases.find(r => r.id === (n.type === "task" ? C.relOf[n.id] : n.rel)); if (rel) out.release = rel.name;
  const flag = C.done(n.id) ? "" : flagT(C, C.df[n.id] ?? {}); if (flag) out.flag = flag;
  if (heldUp(C, n) && eff !== "blocked") out.held_up = true;
  if (lateHeld(C, n.id)) out.held_up_by_overdue = true;
  if (C.warn[n.id]) out.link_conflict = true;
  if (n.sp !== undefined) out.sp = n.sp;
  return out;
}

/** Every item in the order the page lists them: the top milestones and externals, then each objective with its
 * features, their tasks and the milestones and externals placed among them. */
export function outline(o: Opened): Item[] {
  const { S, C } = o, out: Item[] = [], seen = new Set<string>();
  const walk = (g: string) => { for (const n of groupRows(C, g)) { if (seen.has(n.id)) continue; seen.add(n.id); out.push(n); if (n.type === "obj" || n.type === "feat") walk(n.id) } };
  for (const n of S.items) if ((n.type === "ms" || n.type === "ext") && !n.parent && n.after === undefined) { seen.add(n.id); out.push(n) }
  walk("root");
  for (const n of S.items) if (!seen.has(n.id)) out.push(n);
  return out;
}
