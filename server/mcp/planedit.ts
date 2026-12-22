// Tools that change a plan's items, links and releases (#719), each through POST /api/plans/{id}/edits (#717) as the
// token's owner, so per-plan access, field locks, the page's rules and History are the endpoint's own. Items and
// releases are named the way people see them (planread.ts); a name that matches several is answered with the matches.
// Every answer gives what changed and what the change caused.
import { XS } from "../../web/src/model/core";
import { shiftItem } from "../../web/src/model/items";
import { statuses } from "../../web/src/model/statuses";
import type { Item, ItemType } from "../../web/src/model/types";
import type { Dict, JsonVal } from "../compat";
import { DAY, refusal, type Ctx, type Out, type Tool } from "./kit";
import { findItem, findRelease, isOut, ITEM, openPlan, PLAN, planHead, plural, row, type Opened } from "./planread";

const TYPES: Record<string, ItemType> = { task: "task", feature: "feat", objective: "obj", milestone: "ms", external: "ext" };
const ITEMS = { type: "string", description: "one or more items, separated by commas: numbers as the page shows them (2.3.1, M1), ticket keys or names" };
/** The item fields a tool sets, in people's words. */
const FIELDS: Record<string, Dict> = {
  name: { type: "string", description: "its name" },
  status: { type: "string", description: "a task: todo, doing, blocked, done or one of the plan's own statuses; a milestone: open or reached; an external: pending, committed, atrisk, blocked or delivered" },
  owner: { type: "string", description: "who owns it (\"\" for nobody)" },
  // Dates without DAY's pattern: "" clears one.
  start: { type: "string", description: "its target start, YYYY-MM-DD (\"\" clears it)" },
  due: { type: "string", description: "its target end or due date, YYYY-MM-DD (\"\" clears it)" },
  started: { type: "string", description: "a task's actual start, YYYY-MM-DD (\"\" clears it)" },
  done_on: { type: "string", description: "a task's actual end, YYYY-MM-DD (\"\" clears it)" },
  sp: { type: "number", description: "a task's story points (halves allowed)" },
  release: { type: "string", description: "a task's or feature's release, by name (\"none\" takes it out)" },
  notes: { type: "string", description: "its notes (replaces them)" },
  blocker: { type: "string", description: "what blocks it from outside the plan" },
  labels: { type: "string", description: "its labels, separated by commas (replaces them; \"\" clears them)" },
  team: { type: "string", description: "the team doing it" },
  custom_field: { type: "string", description: "the name of one of the plan's custom fields, to set to custom_value" },
  custom_value: { type: "string", description: "the value for custom_field (\"\" clears it)" },
};

/** The status id `v` means for `it`: one of the plan's statuses or categories by id or name, or a common word. */
function statusOf(o: Opened, it: Item, v: string): string {
  const low = v.trim().toLowerCase();
  if (it.type === "task") {
    const m = statuses(o.S).find(s => s.id.toLowerCase() === low || s.name.toLowerCase() === low);
    return m?.id ?? ({ "not started": "todo", "to do": "todo", "in progress": "doing", started: "doing", finished: "done", complete: "done", completed: "done" } as Dict)[low] as string | undefined ?? low;
  }
  if (it.type === "ms") return ({ reached: "done", "not reached": "todo", open: "todo" } as Dict)[low] as string | undefined ?? low;
  if (it.type === "ext") return XS.find(([k, l]) => k === low || l.toLowerCase() === low)?.[0] ?? ({ "not delivered": "pending", "at risk": "atrisk", done: "delivered" } as Dict)[low] as string | undefined ?? low;
  return low;
}

/** The edit's `set` from the tool's arguments for item `it` (null for a new one); an Out when a name doesn't resolve. */
function fieldsFor(o: Opened, a: Dict, it: Item | null, type: ItemType): Dict | Out {
  const set: Dict = {}, probe = it ?? ({ type } as Item);
  for (const k of ["name", "owner", "notes", "blocker", "team"]) if (typeof a[k] === "string") set[k] = a[k];
  for (const [k, f] of [["start", "startBy"], ["due", "due"], ["started", "startedOn"], ["done_on", "doneOn"]] as const) if (typeof a[k] === "string") set[f] = a[k];
  if (typeof a.status === "string") set.status = statusOf(o, probe, a.status);
  if (a.sp !== undefined) set.sp = a.sp;
  if (typeof a.labels === "string") set.labels = a.labels.split(",").map(s => s.trim()).filter(Boolean);
  if (typeof a.release === "string") {
    const low = a.release.trim().toLowerCase();
    if (low === "none" || low === "") set.rel = "";
    else { const r = findRelease(o, a.release); if (isOut(r)) return r; set.rel = r }
  }
  if (a.custom_field !== undefined) {
    const f = (o.S.fields ?? []).find(x => x.name.toLowerCase() === String(a.custom_field).trim().toLowerCase() || x.id === a.custom_field);
    if (!f) return { summary: "This plan has no custom field by that name.", data: { fields: (o.S.fields ?? []).map(x => x.name) }, error: true };
    set.custom = { [f.id]: a.custom_value === undefined || a.custom_value === "" ? null : a.custom_value };
  }
  return set;
}

/** The comma-separated items of `a.items`, each resolved; the first that doesn't resolve answers instead. */
function itemsOf(o: Opened, refs: unknown): Item[] | Out {
  const out: Item[] = [];
  for (const ref of String(refs).split(",").map(s => s.trim()).filter(Boolean)) {
    const it = findItem(o, ref);
    if (isOut(it)) return { ...it, summary: `${it.summary} (${out.length + 1}. in items)` };
    out.push(it);
  }
  return out.length ? out : { summary: "items is empty", error: true };
}

/** Sends `edits` against the rev the tool read, and answers with what changed and what it caused. */
export async function saveEdits(ctx: Ctx, o: Opened, edits: Dict[]): Promise<Out> {
  const r = await ctx.api("POST", `/api/plans/${o.id}/edits`, { edits, base_rev: o.rev });
  if (r.status === 409) return { summary: "Someone saved this plan after it was read, so nothing was changed; try again.", error: true };
  if (r.status >= 400) return refusal(r);
  const b = r.body, after = await openPlan(ctx, { plan: o.id });
  if (isOut(after)) return after;
  const changed = (b.items as string[]).map(id => after.C.map[id] ? row(after, after.C.map[id]) : o.C.map[id] ? { ...row(o, o.C.map[id]), deleted: true } : { id, deleted: true });
  const caused = b.caused as JsonVal[];
  return {
    summary: `Saved as rev ${String(b.rev)}${changed.length ? `: ${plural(changed.length, "item")} changed` : ""}${caused.length ? `, and ${plural(caused.length, "knock-on effect")} (see caused)` : ""}.`,
    data: { plan: planHead(after), changed, ...(b.added.length ? { added: (b.added as string[]).map(id => after.C.lbl[id] ?? after.S.releases.find(r => r.id === id)?.name ?? id) } : {}), caused },
  };
}

const SHIFT = { type: "integer", description: "move the target start and end by this many days (7: a week later; negative: earlier)" };
/** One set edit per item with the fields of `a`, and shift_days applied as the bulk bar's Shift does. */
function changes(o: Opened, its: Item[], a: Dict): Dict[] | Out {
  const edits: Dict[] = [];
  for (const it of its) {
    const set = fieldsFor(o, a, it, it.type); if (isOut(set)) return set;
    if (typeof a.shift_days === "number" && a.shift_days) {
      const moved = { ...it }; shiftItem(moved, a.shift_days);
      if (set.startBy === undefined && moved.startBy !== it.startBy) set.startBy = moved.startBy;
      if (set.due === undefined && moved.due !== it.due) set.due = moved.due;
    }
    if (Object.keys(set).length) edits.push({ op: "set", id: it.id, set });
  }
  return edits.length ? edits : { summary: "Nothing to change: give a field to set, or shift_days for items with dates.", error: true };
}

/** A tool's run: open a.plan, build its edits (or answer instead), send them. */
export const editRun = (f: (o: Opened, a: Dict) => Dict[] | Out) => async (ctx: Ctx, a: Dict): Promise<Out> => {
  const o = await openPlan(ctx, a); if (isOut(o)) return o;
  const edits = f(o, a);
  return isOut(edits) ? edits : saveEdits(ctx, o, edits);
};
/** The parent named by `under`, or null for the top level ("top" or left out). */
const parentOf = (o: Opened, under: unknown): Item | null | Out => under === undefined || String(under).trim().toLowerCase() === "top" ? null : findItem(o, under);

const LINK_TYPE = { type: "string", enum: ["FS", "SS", "FF", "SF"], description: "FS: starts after the other finishes (default); SS: starts after it starts; FF: finishes after it finishes; SF: finishes after it starts" };
const RELEASE = { name: { type: "string" }, due: { ...DAY, description: "its due date, YYYY-MM-DD" }, target: { type: "string", description: "its target, in words (\"End of sprint 3\")" },
  status: { type: "string", enum: ["planned", "active", "released"] }, notes: { type: "string" } };
const relSet = (a: Dict) => Object.fromEntries(["name", "due", "target", "status", "notes"].filter(k => a[k] !== undefined).map(k => [k, a[k]]));

export const PLAN_EDIT: Tool[] = [
  {
    name: "plan_add_item", title: "Add a plan item", writes: true,
    description: "Add a task, feature, objective, milestone or external to a plan: a task goes under a feature, a feature under an objective; a milestone or external at the top or under an objective or feature.",
    input: { type: "object", properties: {
      plan: PLAN, type: { type: "string", enum: Object.keys(TYPES) }, under: { ...ITEM, description: "its parent (a feature for a task, an objective for a feature)" },
      after: { ...ITEM, description: "the item beside it to put it after (default: last)" }, ...FIELDS,
    }, required: ["plan", "type", "name"], additionalProperties: false },
    covers: ["POST /api/plans/{id}/edits"],
    run: editRun((o, a) => {
      const type = TYPES[String(a.type)]!, p = parentOf(o, a.under); if (isOut(p)) return p;
      const after = a.after === undefined ? undefined : findItem(o, a.after); if (isOut(after)) return after;
      const set = fieldsFor(o, a, null, type); if (isOut(set)) return set;
      return [{ op: "add", type, parent: p?.id ?? null, ...(after ? { after: after.id } : {}), set }];
    }),
  },
  {
    name: "plan_change_item", title: "Change a plan item", writes: true,
    description: "Change one item of a plan: name, status (marks a milestone reached or an external delivered too), owner, dates, story points, release, notes, labels, blocker, team or a custom field; shift_days moves its target start and end (\"push it a week\": 7). For a different change to another item, call this again.",
    input: { type: "object", properties: { plan: PLAN, item: ITEM, ...FIELDS, shift_days: SHIFT }, required: ["plan", "item"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => { const it = findItem(o, a.item); return isOut(it) ? it : changes(o, [it], a) }),
  },
  {
    name: "plan_change_items", title: "Change several plan items the same way", writes: true,
    description: "Make the same change to several items at once: their status, owner, release or labels, or shift_days to move their target start and end. Only for one change shared by all of them; otherwise use plan_change_item per item.",
    input: { type: "object", properties: { plan: PLAN, items: ITEMS, status: FIELDS.status!, owner: FIELDS.owner!, release: FIELDS.release!, labels: FIELDS.labels!, shift_days: SHIFT },
      required: ["plan", "items"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => { const its = itemsOf(o, a.items); return isOut(its) ? its : changes(o, its, a) }),
  },
  {
    name: "plan_move_item", title: "Move a plan item", writes: true,
    description: "Move an item under another parent, or to another place among the items beside it.",
    input: { type: "object", properties: { plan: PLAN, item: ITEM, under: { ...ITEM, description: "its new parent, or \"top\" for the top level (default: where it is)" },
      after: { ...ITEM, description: "the item to put it right after" }, first: { type: "boolean", description: "put it first instead" } }, required: ["plan", "item"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => {
      const it = findItem(o, a.item); if (isOut(it)) return it;
      const p = a.under === undefined ? (it.parent ? o.C.map[it.parent] ?? null : null) : parentOf(o, a.under); if (isOut(p)) return p;
      const after = a.after === undefined ? undefined : findItem(o, a.after); if (isOut(after)) return after;
      return [{ op: "move", id: it.id, parent: p?.id ?? null, ...(after ? { after: after.id } : a.first ? { after: null } : {}) }];
    }),
  },
  {
    name: "plan_delete_items", title: "Delete plan items", writes: true, destructive: true,
    description: "Delete one or more items, with everything under them, as the page does. Restoring the version before brings them back.",
    input: { type: "object", properties: { plan: PLAN, items: ITEMS }, required: ["plan", "items"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => { const its = itemsOf(o, a.items); return isOut(its) ? its : its.map(it => ({ op: "delete", id: it.id })) }),
  },
  {
    name: "plan_link", title: "Link plan items", writes: true,
    description: "Make an item wait on another (a task, milestone or external), or change that link: its type, lag in steps, whether it is blocked, and a note.",
    input: { type: "object", properties: {
      plan: PLAN, item: { ...ITEM, description: "the item that waits" }, waits_on: { ...ITEM, description: "what it waits on" }, type: LINK_TYPE,
      lag: { type: "integer", description: "steps between them, -9 to 9" }, blocked: { type: "boolean", description: "mark the handoff blocked" }, note: { type: "string", description: "the handoff note" },
    }, required: ["plan", "item", "waits_on"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => {
      const it = findItem(o, a.item); if (isOut(it)) return it;
      const on = findItem(o, a.waits_on); if (isOut(on)) return on;
      return [{ op: "link", id: it.id, on: on.id, ...Object.fromEntries(["type", "lag", "blocked", "note"].filter(k => a[k] !== undefined).map(k => [k, a[k]])) }];
    }),
  },
  {
    name: "plan_unlink", title: "Remove a link", writes: true, destructive: true,
    description: "Remove the link that makes an item wait on another.",
    input: { type: "object", properties: { plan: PLAN, item: { ...ITEM, description: "the item that waits" }, waits_on: { ...ITEM, description: "what it waits on" } }, required: ["plan", "item", "waits_on"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => {
      const it = findItem(o, a.item); if (isOut(it)) return it;
      const on = findItem(o, a.waits_on); if (isOut(on)) return on;
      return [{ op: "unlink", id: it.id, on: on.id }];
    }),
  },
  {
    name: "plan_add_release", title: "Add a release", writes: true,
    description: "Add a release to a plan. Put tasks or features in it with plan_change_items' release.",
    input: { type: "object", properties: { plan: PLAN, ...RELEASE }, required: ["plan", "name"], additionalProperties: false },
    covers: [],
    run: editRun((_, a) => [{ op: "add", kind: "release", set: relSet(a) }]),
  },
  {
    name: "plan_change_release", title: "Change a release", writes: true,
    description: "Change a release's name, due date, target, status (planned, active, released) or notes.",
    input: { type: "object", properties: { plan: PLAN, release: { type: "string", description: "the release, by name" }, ...RELEASE }, required: ["plan", "release"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => { const id = findRelease(o, a.release); return isOut(id) ? id : [{ op: "set", kind: "release", id, set: relSet(a) }] }),
  },
  {
    name: "plan_delete_release", title: "Delete a release", writes: true, destructive: true,
    description: "Delete a release; its tasks and features stay, out of any release.",
    input: { type: "object", properties: { plan: PLAN, release: { type: "string", description: "the release, by name" } }, required: ["plan", "release"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => { const id = findRelease(o, a.release); return isOut(id) ? id : [{ op: "delete", kind: "release", id }] }),
  },
];
