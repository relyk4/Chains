// The field-level change log: what one save changed, as rows people read in History.
import { dumps, get, hkey, isDict, len, head, str, strip, truthy, type Dict, type JsonVal } from "./compat";
import { DATE_LABELS } from "../shared/plan.ts";
import { FACTORS } from "../shared/score.ts";
import { CF_TYPES } from "../web/src/model/fields.ts";
import { RULE_THEN, RULE_WHEN } from "../web/src/model/rules.ts";
import { MODELS, SP_SRC } from "../web/src/model/score.ts";

export type Change = [item_id: unknown, item_type: string, item_name: unknown, field: string, old: unknown, new: unknown];

const ITEM_FIELDS: [string, string][] = [
  ["name", "Name"], ["key", "Ticket key"], ["url", "Link override"], ["parent", "Parent"],
  ["owner", "Owner"], ["team", "Team"], ["status", "Status"], ["st", "Plan status"],
  ["startBy", DATE_LABELS.startBy], ["due", DATE_LABELS.due], ["startedOn", DATE_LABELS.startedOn],
  ["doneOn", DATE_LABELS.doneOn], ["blocker", "External blocker"], ["rel", "Release"],
  ["earliest", "Pinned step"], ["gate", "Pinned gate"], ["target", "Target"], ["ref", "Their ticket"],
  ["color", "Color"], ["sp", "Story points"], ["check", "Checklist"], ["est", "Estimate (hours)"], ["logged", "Logged (hours)"], ["left", "Remaining (hours)"], ["pi", "PI"], ["sprint", "Sprint"], ["repeat", "Repeats"], ["labels", "Labels"], ["notes", "Notes"],
];
/** Milestones' and externals' dates keep their own words (#562). */
const TYPE_LABEL: Record<string, Record<string, string>> = { ms: { due: "Due" }, ext: { due: "Expected", doneOn: "Delivered" } };
const REL_FIELDS: [string, string][] = [["name", "Name"], ["target", "Target"], ["status", "Status"],
  ["due", "Due"], ["gate", "Pinned gate"], ["notes", "Notes"]];
export const STATUS: Record<string, string> = {
  todo: "Not started", doing: "In progress", done: "Done", blocked: "Blocked",
  pending: "Not delivered", committed: "Committed", atrisk: "At risk", delivered: "Delivered",
  planned: "Planned", active: "In progress", released: "Released",
};
const REPEAT: Record<string, string> = { week: "Every week", "2weeks": "Every 2 weeks", month: "Every month", sprint: "Every sprint" };
export const KIND: Record<string, string> = { obj: "objective", feat: "feature", task: "task", ms: "milestone", ext: "external" };

/** dict.get on a plain lookup table: the key must be hashable, and only own string keys match. */
export function lookup<T>(table: Record<string, T>, k: unknown, def: unknown): JsonVal {
  hkey(k);
  return typeof k === "string" && Object.hasOwn(table, k) ? table[k] : def;
}

export function s(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return dumps(v, { sortKeys: true });
  return str(v);
}

export function clip(v: unknown, n = 600): string {
  const t = s(v);
  return len(t) <= n ? t : head(t, n - 1) + "…";
}

/** {id: item} for the dict entries of a list that have an "id", like {i["id"]: i for i in …}. */
function byId(list: JsonVal, needId: boolean): Map<unknown, Dict> {
  const m = new Map<unknown, Dict>();
  for (const i of list) if (isDict(i) && (!needId || Object.hasOwn(i, "id"))) m.set(hkey(needId ? i.id : get(i, "id")), i);
  return m;
}

const blank = (v: unknown) => v === null || v === undefined || v === "";
const px = (v: unknown) => (truthy(v) ? `${str(v)}px` : "default");

/** The change rows for old becoming new: (item_id, item_type, item_name, field, old, new). */
export function diff(oldIn: Dict | null, nw: Dict): Change[] {
  const old: Dict = oldIn && truthy(oldIn) ? oldIn : {};
  const out: Change[] = [];
  const oi = byId(get(old, "items", []), true);
  const ni = byId(get(nw, "items", []), true);
  const names = new Map<unknown, unknown>();
  for (const [k, v] of oi) names.set(k, get(v, "name", ""));
  for (const [k, v] of ni) names.set(k, get(v, "name", ""));
  const rels = new Map<unknown, unknown>();
  for (const r of [...get(old, "releases", []), ...get(nw, "releases", [])]) {
    if (isDict(r)) rels.set(hkey(get(r, "id")), get(r, "name", ""));
  }

  const stName = new Map<unknown, unknown>();
  for (const x of [old, nw].flatMap(p => { const l = get(p, "statuses", []); return Array.isArray(l) ? l : [] })) if (isDict(x)) stName.set(hkey(get(x, "id")), get(x, "name", ""));
  // An absent st is the first of the task's category in the new list.
  const first = new Map<unknown, unknown>();
  for (const x of (Array.isArray(get(nw, "statuses", [])) ? get(nw, "statuses", []) as unknown[] : [])) if (isDict(x) && !first.has(x.cat)) first.set(x.cat, x.name);
  const stShow = (item: Dict, v: unknown): string => truthy(v) ? show("st", v) : str(first.get(get(item, "status")) ?? "");
  const show = (field: string, v: unknown): string => {
    if (field === "status") return lookup(STATUS, v, s(v));
    if (field === "parent") return truthy(v) ? (names.has(hkey(v)) ? (names.get(v) as string) : "") : "";
    // A plan's own status (#389) by its name in the new plan, else the old one (absent: stShow()).
    if (field === "st") return truthy(v) ? str(stName.get(hkey(v)) ?? v) : "";
    if (field === "labels") return Array.isArray(v) ? v.map(str).join(", ") : "";
    if (field === "repeat") return lookup(REPEAT, v, s(v));
    // A checklist (#400) reads as its progress and steps, not its JSON.
    if (field === "check") return Array.isArray(v) && v.length ? `${v.filter(x => (x as Dict | null)?.done === true).length} of ${v.length} done: ${v.map(x => str((x as Dict | null)?.t ?? "")).join(", ")}` : "";
    if (field === "rel") return v === "-" ? "None" : truthy(v) ? (rels.has(hkey(v)) ? (rels.get(v) as string) : "") : "";
    return s(v);
  };

  const depTxt = (d: Dict): string => {
    const lag = truthy(get(d, "lag")) ? (d.lag as number) : 0;
    const lagS = truthy(lag) ? (lag > 0 ? "+" : "-") + str(Math.abs(lag)) : "";
    const id = hkey(get(d, "id"));
    return `${str(names.has(id) ? names.get(id) : "?")} ${str(get(d, "type", "FS"))}${lagS}${get(d, "st") === "blocked" ? " blocked" : ""}`;
  };

  if (s(get(old, "title")) !== s(get(nw, "title")) && truthy(old)) {
    out.push(["plan", "plan", get(nw, "title", ""), "Plan name", get(old, "title", ""), get(nw, "title", "")]);
  }
  // Map layout settings (planner issue #53): each step's own width, the task box width and what task boxes show.
  const ttl = get(nw, "title", "");
  let ow = get(old, "stepW"), nwW = get(nw, "stepW");
  ow = isDict(ow) ? ow : {};
  nwW = isDict(nwW) ? nwW : {};
  const stepKeys = [...new Set([...Object.keys(ow), ...Object.keys(nwW)])]
    .sort((a, b) => len(a) - len(b) || (a < b ? -1 : a > b ? 1 : 0));
  for (const k of stepKeys) {
    if (s(get(ow, k)) !== s(get(nwW, k))) out.push(["plan", "plan", ttl, `Step ${k} width`, px(get(ow, k)), px(get(nwW, k))]);
  }
  if (s(get(old, "taskW")) !== s(get(nw, "taskW"))) {
    const tw = (v: unknown) => (truthy(v) ? `${str(v)}px` : "Fill the step");
    out.push(["plan", "plan", ttl, "Task box width", tw(get(old, "taskW")), tw(get(nw, "taskW"))]);
  }
  if ((get(old, "taskLabel") === "key") !== (get(nw, "taskLabel") === "key")) {
    const tl = (v: unknown) => (v === "key" ? "Ticket key only" : "ID and name");
    out.push(["plan", "plan", ttl, "Task box shows", tl(get(old, "taskLabel")), tl(get(nw, "taskLabel"))]);
  }
  // Live sync link (optional `sync`: {int, scope}): which integration and which issues the plan follows.
  const link = (d: unknown) => (isDict(d) && truthy(get(d, "int")) ? `${str(d.int)}: ${str(get(d, "scope", ""))}` : "");
  if (link(get(old, "sync")) !== link(get(nw, "sync"))) {
    out.push(["plan", "plan", ttl, "Live sync", link(get(old, "sync")), link(get(nw, "sync"))]);
  }
  // Plan settings that change what every reader sees: where ticket links point, how ids show, the as-of date.
  if (s(get(old, "ticketUrl")) !== s(get(nw, "ticketUrl"))) {
    out.push(["plan", "plan", ttl, "Ticket link address", s(get(old, "ticketUrl")), s(get(nw, "ticketUrl"))]);
  }
  if ((get(old, "itemIds") === "key") !== (get(nw, "itemIds") === "key")) {
    const ids = (v: unknown) => (v === "key" ? "Ticket keys" : "Outline numbers");
    out.push(["plan", "plan", ttl, "Item IDs", ids(get(old, "itemIds")), ids(get(nw, "itemIds"))]);
  }
  const oc = get(old, "cal"), nc = get(nw, "cal");
  const oa = s(get(isDict(oc) ? oc : {}, "asof"));
  const na = s(get(isDict(nc) ? nc : {}, "asof"));
  if (oa !== na) out.push(["plan", "plan", ttl, "As-of date", oa, na]);
  // Priority order (planner issue #73): at most one line per save. One task moved, ranked or taken off the list
  // shows on that task ("Priority 3 → 2"); anything more is one plan line with the old and new order.
  const pc = prioChange(prio(old, oi, ni), prio(nw, ni, ni), ni, ttl);
  if (pc) out.push(pc);
  // Shared Grid views (#187): one line per view added, removed, renamed or changed.
  const ov = byId(get(old, "gridViews", []), true), nv = byId(get(nw, "gridViews", []), true);
  const vname = (d: Dict) => s(get(d, "name"));
  for (const [vid, d] of nv) {
    const o = ov.get(vid);
    if (!o) out.push(["plan", "plan", ttl, "Shared Grid view added", "", vname(d)]);
    else if (vname(o) !== vname(d)) out.push(["plan", "plan", ttl, "Shared Grid view renamed", vname(o), vname(d)]);
    else if (s(o) !== s(d)) out.push(["plan", "plan", ttl, "Shared Grid view changed", vname(d), vname(d)]);
  }
  for (const [vid, o] of ov) if (!nv.has(vid)) out.push(["plan", "plan", ttl, "Shared Grid view removed", vname(o), ""]);
  // Custom fields (#360), automation rules (#414) and scoring (#622): one line per field or rule added, removed or changed.
  const of = byId(get(old, "fields", []), true), nf = byId(get(nw, "fields", []), true);
  const fname = (id: unknown) => s(get(nf.get(id) ?? of.get(id) ?? {}, "name"));
  const ftxt = (d: Dict) => {
    const opts = get(d, "options");
    return `${s(get(d, "name"))} (${lookup(Object.fromEntries(CF_TYPES), get(d, "type"), s(get(d, "type")))}${Array.isArray(opts) && opts.length ? `: ${opts.map(str).join(", ")}` : ""})`;
  };
  for (const [fid, d] of nf) {
    const o = of.get(fid);
    if (!o) out.push(["plan", "plan", ttl, "Custom field added", "", ftxt(d)]);
    else if (ftxt(o) !== ftxt(d)) out.push(["plan", "plan", ttl, "Custom field changed", ftxt(o), ftxt(d)]);
  }
  // A removed field takes every item's value with it: the line says how many.
  for (const [fid, o] of of) {
    if (nf.has(fid)) continue;
    const n = [...oi.values()].filter(i => { const c = get(i, "custom"); return isDict(c) && !blank(get(c, fid as string)) }).length;
    out.push(["plan", "plan", ttl, "Custom field removed", n ? `${ftxt(o)}, ${n} value${n === 1 ? "" : "s"}` : ftxt(o), ""]);
  }
  const ru = (d: Dict) => {
    const w = lookup(Object.fromEntries(RULE_WHEN), get(d, "when"), s(get(d, "when")));
    const t = lookup(Object.fromEntries(RULE_THEN), get(d, "then"), s(get(d, "then")));
    const v = (f: string, x: unknown) => (f === "status" ? lookup(STATUS, x, s(x)) : s(x));
    const tv = get(d, "then") === "unsprint" ? "" : ` ${v(get(d, "then") === "status" ? "status" : "", get(d, "tv"))}`;
    return `When ${w} ${v(get(d, "when") === "status" ? "status" : "", get(d, "wv"))}, ${t}${tv}${get(d, "off") === true ? " (off)" : ""}`;
  };
  const orr = byId(get(old, "rules", []), true), nrr = byId(get(nw, "rules", []), true);
  for (const [rid, d] of nrr) {
    const o = orr.get(rid);
    if (!o) out.push(["plan", "plan", ttl, "Automation rule added", "", ru(d)]);
    else if (ru(o) !== ru(d)) out.push(["plan", "plan", ttl, "Automation rule changed", ru(o), ru(d)]);
  }
  for (const [rid, o] of orr) if (!nrr.has(rid)) out.push(["plan", "plan", ttl, "Automation rule removed", ru(o), ""]);
  const sc = (v: unknown): string => {
    if (!isDict(v)) return "None";
    const m = get(v, "model"), f = get(v, "f"), w = get(v, "w");
    const src = (x: unknown) => (x === SP_SRC ? "Story points" : fname(x) || "?");
    const parts = isDict(f) ? ((lookup(FACTORS, m, []) as { k: string; l: string }[])).filter(x => Object.hasOwn(f, x.k)).map(x => `${x.l} = ${src(f[x.k])}`)
      : isDict(w) ? Object.entries(w).map(([k, x]) => `${src(k)} × ${s(x)}`) : [];
    return `${lookup(Object.fromEntries(MODELS), m, s(m))}${parts.length ? `: ${parts.join(", ")}` : ""}`;
  };
  if (sc(get(old, "score")) !== sc(get(nw, "score"))) out.push(["plan", "plan", ttl, "Scoring", sc(get(old, "score")), sc(get(nw, "score"))]);

  for (const [iid, it] of ni) {
    const kind = lookup(KIND, get(it, "type"), get(it, "type", ""));
    if (!oi.has(iid)) {
      out.push([iid, kind, get(it, "name", ""), "Created", "", get(it, "name", "")]);
      continue;
    }
    const was = oi.get(iid)!;
    const own = lookup(TYPE_LABEL, get(it, "type"), {}) as Record<string, string>;
    for (const [f, label] of ITEM_FIELDS) {
      const a = get(was, f), b = get(it, f);
      if (s(a) !== s(b) && !(blank(a) && blank(b))) out.push([iid, kind, get(it, "name", ""), own[f] ?? label, f === "st" ? stShow(was, a) : show(f, a), f === "st" ? stShow(it, b) : show(f, b)]);
    }
    // Custom values by field name, in the plan's field order; a removed field's values are counted on its own line.
    const ocv = get(was, "custom"), ncv = get(it, "custom");
    for (const fid of nf.keys()) {
      const a = isDict(ocv) ? get(ocv, fid as string) : undefined, b = isDict(ncv) ? get(ncv, fid as string) : undefined;
      if (s(a) !== s(b) && !(blank(a) && blank(b))) out.push([iid, kind, get(it, "name", ""), fname(fid), s(a), s(b)]);
    }
    const mp = markPos(was, names), np = markPos(it, names);
    if (mp !== np) out.push([iid, kind, get(it, "name", ""), "Position", mp, np]);
    const od = byId(get(was, "deps", []), false);
    const nd = byId(get(it, "deps", []), false);
    for (const [did, d] of nd) {
      if (!od.has(did)) out.push([iid, kind, get(it, "name", ""), "Link added", "", depTxt(d)]);
      else if (dumps(od.get(did), { sortKeys: true }) !== dumps(d, { sortKeys: true })) {
        const o = od.get(did)!;
        // Only the line's hand nudge on the map changed (planner issue #36): say so, not "Link changed".
        if (dumps(noNudge(o), { sortKeys: true }) === dumps(noNudge(d), { sortKeys: true })) {
          out.push([iid, kind, get(it, "name", ""), "Line position", depTxt(d) + pos(o), depTxt(d) + pos(d)]);
        } else {
          out.push([iid, kind, get(it, "name", ""), "Link changed", depTxt(o) + note(o), depTxt(d) + note(d)]);
        }
      }
    }
    for (const [did, d] of od) {
      if (!nd.has(did)) out.push([iid, kind, get(it, "name", ""), "Link removed", depTxt(d), ""]);
    }
  }
  for (const [iid, it] of oi) {
    if (!ni.has(iid)) out.push([iid, lookup(KIND, get(it, "type"), ""), get(it, "name", ""), "Deleted", get(it, "name", ""), ""]);
  }

  const orl = byId(get(old, "releases", []), false);
  const nrl = byId(get(nw, "releases", []), false);
  for (const [rid, r] of nrl) {
    if (!orl.has(rid)) {
      out.push([rid, "release", get(r, "name", ""), "Created", "", get(r, "name", "")]);
      continue;
    }
    for (const [f, label] of REL_FIELDS) {
      if (s(get(orl.get(rid), f)) !== s(get(r, f))) {
        out.push([rid, "release", get(r, "name", ""), label, s(get(orl.get(rid), f)), s(get(r, f))]);
      }
    }
  }
  for (const [rid, r] of orl) {
    if (!nrl.has(rid)) out.push([rid, "release", get(r, "name", ""), "Deleted", get(r, "name", ""), ""]);
  }
  decisionChanges(old, nw, names, out);
  raidChanges(old, nw, names, out);
  roadmapChanges(old, nw, names, rels, out);
  return out;
}

const DEC_FIELDS: [string, string][] = [["title", "Title"], ["date", "Date"], ["by", "Decided by"], ["status", "Status"],
  ["supersededBy", "Replaced by"], ["items", "Linked items"], ["decision", "Decision"], ["why", "Why"], ["options", "Options considered"], ["archived", "Archived"]];
const DEC_STATUS: Record<string, string> = { proposed: "Proposed", decided: "Decided", superseded: "Superseded" };
// Plan-data entries' fields aren't validated by checkPlan(), so a list or object here reads as nothing rather than throwing.
const scalarKey = (v: unknown) => (v !== null && typeof v === "object" ? undefined : v);
const itemNames = (names: Map<unknown, unknown>, v: unknown) => Array.isArray(v) ? v.map(x => s(names.get(scalarKey(x)) ?? "?")).join(", ") : "";

/** One line per entry added or deleted, and per field changed, under item_type `type`; name: the entry's name. */
function entryChanges(od: Map<unknown, Dict>, nd: Map<unknown, Dict>, type: string, fields: [string, string][], show: (f: string, v: unknown) => string, out: Change[], name = (d: Dict) => get(d, "title", "")) {
  for (const [id, d] of nd) {
    const o = od.get(id), nm = name(d);
    if (!o) { out.push([id, type, nm, "Created", "", nm]); continue }
    for (const [f, label] of fields) {
      const a = show(f, get(o, f)), b = show(f, get(d, f));
      if (a !== b) out.push([id, type, nm, label, a, b]);
    }
  }
  for (const [id, o] of od) if (!nd.has(id)) out.push([id, type, name(o), "Deleted", name(o), ""]);
}

/** The Decision log (#330). */
function decisionChanges(old: Dict, nw: Dict, names: Map<unknown, unknown>, out: Change[]) {
  const od = byId(get(old, "decisions", []), true), nd = byId(get(nw, "decisions", []), true);
  const title = (id: unknown) => s(get(nd.get(scalarKey(id)) ?? od.get(scalarKey(id)) ?? {}, "title"));
  entryChanges(od, nd, "decision", DEC_FIELDS, (f, v) => {
    if (f === "status") return lookup(DEC_STATUS, v, s(v));
    if (f === "supersededBy") return blank(v) ? "" : title(v);
    if (f === "items") return itemNames(names, v);
    if (f === "archived") return v === true ? "Yes" : "";
    return s(v);
  }, out);
}

const RAID_FIELDS: [string, string][] = [["title", "Title"], ["type", "Type"], ["owner", "Owner"], ["due", "Due"], ["impact", "Impact"],
  ["likelihood", "Likelihood"], ["status", "Status"], ["roam", "ROAM"], ["items", "Linked items"], ["notes", "Notes"], ["archived", "Archived"]];
const RAID_WORDS: Record<string, string> = { risk: "Risk", assumption: "Assumption", issue: "Issue", dependency: "Dependency", open: "Open", closed: "Closed",
  resolved: "Resolved", owned: "Owned", accepted: "Accepted", mitigated: "Mitigated", low: "Low", medium: "Medium", high: "High" };

/** Risks & issues (#328). */
function raidChanges(old: Dict, nw: Dict, names: Map<unknown, unknown>, out: Change[]) {
  const od = byId(get(old, "raid", []), true), nd = byId(get(nw, "raid", []), true);
  entryChanges(od, nd, "raid", RAID_FIELDS, (f, v) => f === "archived" ? (v === true ? "Yes" : "") : f === "items" ? itemNames(names, v) : ["title", "owner", "due", "notes"].includes(f) ? s(v) : lookup(RAID_WORDS, v, s(v)), out);
}

/** Where a milestone or external shows (planner issue #175), or "" for other items: in its top section, last in its
 * objective or feature, or on its own row there or between objectives, first or after the row its `after` names. */
function markPos(it: Dict, names: Map<unknown, unknown>): string {
  if (get(it, "type") !== "ms" && get(it, "type") !== "ext") return "";
  const p = truthy(get(it, "parent")), a = get(it, "after");
  if (typeof a !== "string") return p ? "Last" : "Top section";
  const at = a === "" ? "First" : `After ${str(names.has(a) ? names.get(a) : "?")}`;
  return p ? at : `Between objectives, ${at[0]!.toLowerCase()}${at.slice(1)}`;
}

/** A plan's priority list: task ids in rank order, each once, leaving out tasks not in `keep` (deleted ones). */
function prio(d: Dict, items: Map<unknown, Dict>, keep: Map<unknown, Dict>): string[] {
  const v = get(d, "prio");
  const out: string[] = [];
  const seen = new Set<string>();
  for (const i of Array.isArray(v) ? v : []) {
    if (typeof i === "string" && !seen.has(i) && keep.has(i) && get(items.get(i) ?? {}, "type") === "task") {
      seen.add(i);
      out.push(i);
    }
  }
  return out;
}

const listEq = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The change-log row for priority list a becoming b, or null when it's the same. */
function prioChange(a: string[], b: string[], items: Map<unknown, Dict>, ttl: unknown): Change | null {
  if (listEq(a, b)) return null;
  const n = Math.min(a.length, b.length);
  let lo = 0;
  while (lo < n && a[lo] === b[lo]) lo++;
  let hi = 0;
  while (hi < n - lo && a[a.length - 1 - hi] === b[b.length - 1 - hi]) hi++;
  // A task whose move alone explains the change (two neighbours swapping give two: the larger move, then the one
  // that went up, wins). Ranks are 1-based; a task off the list counts as after the end.
  const cands = [...new Set([...a.slice(lo, a.length - hi), ...b.slice(lo, b.length - hi)])]
    .filter(t => listEq(a.filter(x => x !== t), b.filter(x => x !== t)));
  const pos = (l: string[], t: string) => (l.includes(t) ? l.indexOf(t) : l.length);
  if (cands.length) {
    // max() keeps the first of equal keys; the key is (size of the move, moved up).
    let t = cands[0]!;
    const key = (t: string): [number, number] => [Math.abs(pos(a, t) - pos(b, t)), pos(a, t) > pos(b, t) ? 1 : 0];
    for (const c of cands.slice(1)) {
      const [k0, k1] = key(c), [m0, m1] = key(t);
      if (k0 > m0 || (k0 === m0 && k1 > m1)) t = c;
    }
    const rank = (l: string[]) => (l.includes(t) ? String(l.indexOf(t) + 1) : "Not prioritized");
    return [t, KIND.task!, get(items.get(t), "name", ""), "Priority", rank(a), rank(b)];
  }
  const lbl = (t: string) => strip(str(truthy(get(items.get(t), "key")) ? items.get(t)!.key : "")) || str(get(items.get(t), "name", ""));
  const top = (l: string[]) => l.map((t, i) => `${i + 1} ${lbl(t)}`).join(", ") || "None";
  return ["plan", "plan", ttl, "Priority order", top(a), top(b)];
}

const note = (d: Dict) => (truthy(get(d, "note")) ? ` (${str(d.note)})` : "");

const noNudge = (d: Dict): Dict => Object.fromEntries(Object.entries(d).filter(([k]) => k !== "nudge"));

const pos = (d: Dict) => (truthy(get(d, "nudge")) ? ", adjusted" : ", automatic");

// The roadmap isn't checked by checkPlan() (the page's norm() makes it whole): only entries with a text id count.
const arr = (v: unknown): JsonVal[] => (Array.isArray(v) ? v.filter(x => isDict(x) && typeof x.id === "string") : []);
const RM_LANE_FIELDS: [string, string][] = [["name", "Name"], ["color", "Color"], ["fill", "Background"], ["h", "Height"]];
const RM_FIELDS: [string, string][] = [["label", "Label"], ["short", "Short name"], ["lane", "Lane"], ["start", "Start"], ["end", "End"], ["links", "Linked to"], ["color", "Color"],
  ["rag", "Status"], ["team", "Team"], ["ref", "Their ticket"], ["xs", "Their status"], ["dec", "Decision"], ["from", "Needed from"], ["done", "Done"],
  ["y", "Place"], ["h", "Size"], ["shape", "Shape"], ["fill", "Fill"], ["lp", "Name position"], ["ink", "Name color"], ["dates", "Dates shown"], ["dash", "Line style"], ["ends", "Arrowheads"]];
const RM_WORDS: Record<string, string> = { red: "Red", amber: "Amber", green: "Green", open: "Open", decided: "Decided", };
const RM_KIND: Record<string, string> = { bar: "Bar", rel: "Release", ms: "Milestone", ext: "External dependency", dec: "Decision", sym: "Symbol", text: "Text", line: "Line" };
/** How an entry looks (#554), in words, by field. */
const RM_LOOK: Record<string, Record<string, string>> = {
  shape: { arrow: "Arrow", rect: "Box", round: "Rounded", diamond: "Diamond", circle: "Circle", square: "Square", tri: "Triangle", "tri-down": "Triangle down", star: "Star", "arrow-up": "Arrow up", "arrow-down": "Arrow down" },
  fill: { hatch: "Hatched", outline: "Outline", fade: "Fade" }, lp: { in: "In", above: "Above", below: "Below", right: "Beside", none: "Hidden" },
  dash: { dashed: "Dashed", dotted: "Dotted" }, ends: { end: "At the end", both: "Both ends" }, route: { straight: "Straight", down: "Down and across" } };
const RM_ARROW_FIELDS: [string, string][] = [["to", "To"], ["color", "Color"], ["dash", "Line style"], ["route", "Route"], ["leg", "Place"]];

/** The High-level roadmap (#397): its lanes and entries as entries of their own (item_type `roadmap lane`, `roadmap`),
 * and its overall status as a plan line (its scale, range and folds are view state, rmView: no lines). A link shows the plan names it points to. */
function roadmapChanges(old: Dict, nw: Dict, names: Map<unknown, unknown>, rels: Map<unknown, unknown>, out: Change[]) {
  const o = get(old, "roadmap"), n = get(nw, "roadmap"), od: Dict = isDict(o) ? o : {}, nd: Dict = isDict(n) ? n : {};
  const ol = byId(arr(get(od, "lanes")), true), nl = byId(arr(get(nd, "lanes")), true);
  // A lane by its name now (its old name if it was deleted), so a renamed lane doesn't read as a move.
  const lname = (v: unknown) => s(get(nl.get(scalarKey(v)) ?? ol.get(scalarKey(v)) ?? {}, "name"));
  entryChanges(ol, nl, "roadmap lane", RM_LANE_FIELDS, (f, v) => f === "h" ? (blank(v) ? "Automatic" : "Set by hand") : s(v), out, d => s(get(d, "name", "")));
  const decs = byId([...arr(get(old, "decisions")), ...arr(get(nw, "decisions"))], true);
  const linked = (v: unknown) => Array.isArray(v) ? v.map(x => { const k = scalarKey(x); return s(names.get(k) ?? rels.get(k) ?? get(decs.get(k) ?? {}, "title", "?")) }).join(", ") : "";
  const ens = (d: Dict) => byId(arr(get(d, "entries")), true), oe = ens(od), ne = ens(nd);
  const ename = (d: Dict) => truthy(get(d, "label")) ? s(get(d, "label")) : s(lookup(RM_KIND, scalarKey(get(d, "kind")), "Entry"));
  const look = (f: string, v: unknown) => f === "y" ? (blank(v) ? "Automatic" : "Placed by hand") : f === "dates" || f === "done" ? (v === true ? "Yes" : "") : s(lookup(RM_LOOK[f] ?? {}, scalarKey(v), v));
  entryChanges(oe, ne, "roadmap", RM_FIELDS,
    (f, v) => f === "lane" ? lname(v) : f === "links" ? linked(v) : ["rag", "dec"].includes(f) ? s(lookup(RM_WORDS, scalarKey(v), v)) : f === "xs" ? s(lookup(STATUS, scalarKey(v), v))
      : Object.hasOwn(RM_LOOK, f) || f === "y" || f === "dates" || f === "done" ? look(f, v) : s(v),
    out, ename);
  // The arrows between entries (#554), each named by the entries it joins.
  const ent = (v: unknown) => { const d = ne.get(scalarKey(v)) ?? oe.get(scalarKey(v)); return d ? ename(d) : "?" };
  entryChanges(byId(arr(get(od, "arrows")), true), byId(arr(get(nd, "arrows")), true), "roadmap arrow", RM_ARROW_FIELDS,
    (f, v) => f === "to" ? ent(v) : f === "color" ? s(v) : f === "leg" ? (blank(v) ? "Automatic" : "Moved by hand") : look(f, v), out, d => `${ent(get(d, "from"))} to ${ent(get(d, "to"))}`);
  const ttl = get(nw, "title", "");
  const say = (_f: string, v: unknown) => blank(v) ? "From the entries" : s(lookup(RM_WORDS, scalarKey(v), v));
  for (const [f, label] of [["rag", "Roadmap status"]] as const) {
    const a = say(f, get(od, f)), b = say(f, get(nd, f));
    if (isDict(o) && isDict(n) && a !== b) out.push(["plan", "plan", ttl, label, a, b]);
  }
}
