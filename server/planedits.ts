// POST /api/plans/{id}/edits (#717): a list of small edits to one plan, applied together as one save, with the page's
// own model (decision 190): its id function, its status stamping, item placing and deleting, link loop check, field
// normalisation, automation rules and repeating tasks. All or nothing: the first edit refused stops the request, which
// names it. History, versions, watchers and live updates come from savePlan(), as for any save.
import type { Database } from "bun:sqlite";
import { ID } from "../shared/dashboard";
import { clampLag, link, mk, nid, okd, okSp, okUrl, psName, REPEAT_KEYS, replacedVia, stampStatus, XS } from "../web/src/model/core";
import { compute, downOf, linkBase } from "../web/src/model/compute";
import { delApply, delPlan, placeItem } from "../web/src/model/items";
import { normLabels } from "../web/src/model/labels";
import { normCustom } from "../web/src/model/fields";
import { statuses } from "../web/src/model/statuses";
import { okHrs, roundHrs } from "../web/src/model/time";
import { ruleSnap, runRules } from "../web/src/model/rules";
import { doneBefore, spawnRepeats } from "../web/src/model/repeat";
import type { Item, ItemType, LinkType, Plan, Release } from "../web/src/model/types";
import { VIEW_KEYS } from "../shared/plan";
import { lockedChange, lockedSay, normLocks } from "../shared/locks";
import { today } from "../shared/dates";
import type { Person } from "./access";
import { isDict, loads, type Dict } from "./compat";
import { CFG } from "./config";
import { planLevel } from "./planaccess";
import { checkPlan, savePlan, type PlanRow } from "./plans";
import { computePlan, loadPlan, storedPlan } from "./planmodel";
import { err, type Reply } from "./routes";
import { caused } from "./planeffects";

/** The most edits one request applies. */
const MAX_EDITS = 200;
const KINDS = ["item", "release", "decision", "raid", "roadmap_lane", "roadmap_entry"] as const;
type Kind = (typeof KINDS)[number];
const TYPE_NAME: Record<ItemType, string> = { obj: "an objective", feat: "a feature", task: "a task", ms: "a milestone", ext: "an external" };
/** Where each type may sit: its parent's type, or null for the top level. */
const PARENTS: Record<ItemType, (ItemType | null)[]> = { obj: [null], feat: ["obj"], task: ["feat"], ms: [null, "obj", "feat"], ext: [null, "obj", "feat"] };
const PLACE: Record<ItemType, string> = { obj: "An objective sits at the top level", feat: "A feature goes under an objective", task: "A task goes under a feature",
  ms: "A milestone goes at the top level or under an objective or feature", ext: "An external goes at the top level or under an objective or feature" };
const EXT_STATUS = XS.map(x => x[0]);

/** A refusal of edit n (from 0), named as "Edit 3: …". */
class Refused extends Error { constructor(readonly n: number, msg: string, readonly code = 400) { super(msg) } }

const text = (v: unknown, k: string, max: number): string => {
  if (typeof v !== "string") throw new Error(`${k} must be text`);
  if (v.length > max) throw new Error(`${k} can be at most ${max} characters`);
  return v;
};
const day = (v: unknown, k: string): string => {
  if (v === "" || v === null) return "";
  const d = okd(v);
  if (d !== v) throw new Error(`${k} must be a date, YYYY-MM-DD, or empty`);
  return d;
};

/** The plan's item, or a refusal naming the id. */
function itemOf(S: Plan, id: unknown): Item {
  const it = typeof id === "string" ? S.items.find(i => i.id === id) : undefined;
  if (!it) throw new Error(`There's no item ${JSON.stringify(id)} in this plan`);
  return it;
}

/** Sets item fields from `f`, each checked as the page would allow it. */
function setItem(S: Plan, it: Item, f: Dict, td: string): void {
  for (const [k, v] of Object.entries(f)) {
    switch (k) {
      case "name": it.name = text(v, k, 500).trim(); break;
      case "owner": it.owner = text(v, k, 200).trim(); delete it.ownerId; break;
      case "team": case "blocker": case "key": it[k] = text(v, k, 500).trim(); break;
      case "notes": it.notes = text(v, k, 20000); break;
      case "ref": if (it.type !== "ext") throw new Error("ref is for externals"); it.ref = text(v, k, 500).trim(); break;
      case "url": { const s = text(v, k, 2000).trim(); if (s && !okUrl(s)) throw new Error("url must be an http or https address"); it.url = s; break }
      case "startBy": case "due": case "startedOn": case "doneOn": case "target":
        if (it.xref && (k === "due" || k === "doneOn")) throw new Error("This external follows an item in another plan: its dates come from there");
        it[k] = day(v, k); break;
      case "pi": case "sprint": { const s = psName(text(v, k, 120)); if (s) it[k] = s; else delete it[k]; break }
      case "status": setStatus(S, it, v, td); break;
      case "sp":
        if (it.type !== "task") throw new Error("Story points are for tasks");
        if (v === null) delete it.sp; else if (okSp(v)) it.sp = v; else throw new Error("sp must be 0 to 999, in halves, or null");
        break;
      case "est": case "logged": case "left":
        if (it.type !== "task") throw new Error("Hours are for tasks");
        if (v === null) delete it[k]; else if (okHrs(v)) it[k] = roundHrs(v); else throw new Error(`${k} must be a number of hours, 0 to 99999, or null`);
        break;
      case "repeat":
        if (it.type !== "task") throw new Error("Only a task repeats");
        if (v === null) { delete it.repeat; delete it.repeatDay; delete it.repeatStartDay } else if (REPEAT_KEYS.includes(v as never)) it.repeat = v as Item["repeat"]; else throw new Error(`repeat must be one of: ${REPEAT_KEYS.join(", ")}, or null`);
        break;
      case "rel": {
        const r = text(v, k, 64);
        if (r && r !== "-" && !S.releases.some(x => x.id === r)) throw new Error(`There's no release ${JSON.stringify(r)} in this plan`);
        if (r === "-" && it.type !== "task") throw new Error('rel "-" (out of its feature\'s release) is for tasks');
        it.rel = r; break;
      }
      case "labels": { if (!Array.isArray(v) || v.some(x => typeof x !== "string")) throw new Error("labels must be a list of text"); const l = normLabels(v); if (l.length) it.labels = l; else delete it.labels; break }
      case "custom": setCustom(S, it, v); break;
      default: throw new Error(`An item has no field ${k} that edits can set`);
    }
  }
}

function setStatus(S: Plan, it: Item, v: unknown, td: string): void {
  if (it.type === "obj" || it.type === "feat") throw new Error(`The status of ${TYPE_NAME[it.type]} comes from its tasks`);
  if (it.xref) throw new Error("This external follows an item in another plan: its status comes from there");
  const L = statuses(S), ok = it.type === "task" ? [...new Set([...L.map(s => s.id), ...L.map(s => s.cat)])] : it.type === "ext" ? EXT_STATUS : ["todo", "done"];
  if (typeof v !== "string" || !ok.includes(v)) throw new Error(`status must be one of: ${ok.join(", ")}`);
  stampStatus(it, v, L, td);
}

function setCustom(S: Plan, it: Item, v: unknown): void {
  if (!isDict(v)) throw new Error("custom must be an object of the plan's field ids");
  const fields = S.fields ?? [], next: Dict = { ...it.custom };
  for (const [id, x] of Object.entries(v)) {
    const f = fields.find(y => y.id === id);
    if (!f) throw new Error(`There's no custom field ${JSON.stringify(id)} in this plan`);
    if (x === null || x === "") { delete next[id]; continue }
    const one = normCustom({ [id]: x }, [f]);
    if (!one || one[id] === undefined) throw new Error(`${f.name} can't be ${JSON.stringify(x)}`);
    next[id] = one[id];
  }
  const c = normCustom(next, fields);
  if (c && Object.keys(c).length) it.custom = c; else delete it.custom;
}

/** Adds an item of `e.type` under e.parent, after e.after (or last), with e.set's fields. Returns its id. */
function addItem(S: Plan, e: Dict, td: string): string {
  const type = e.type as ItemType;
  if (!Object.hasOwn(PARENTS, type)) throw new Error("type must be one of: obj, feat, task, ms, ext");
  const id = e.id === undefined ? nid() : e.id;
  if (typeof id !== "string" || !ID.test(id)) throw new Error("id must be 1 to 64 letters, digits, _ or -");
  if (S.items.some(i => i.id === id) || S.releases.some(r => r.id === id)) throw new Error(`The plan already has ${JSON.stringify(id)}`);
  const parent = e.parent === undefined || e.parent === null ? null : itemOf(S, e.parent);
  if (!PARENTS[type].includes(parent?.type ?? null)) throw new Error(PLACE[type]);
  const it = mk(id, type, parent?.id ?? null, "");
  if (type === "ext") it.status = "pending";
  S.items.push(it);
  if (e.after !== undefined) place(S, it, parent?.id ?? null, e.after);
  setItem(S, it, isDict(e.set) ? e.set : {}, td);
  if (!it.name) it.name = `New ${type === "obj" ? "objective" : type === "feat" ? "feature" : type === "ms" ? "milestone" : type === "ext" ? "external item" : "task"}`;
  return id;
}

/** Puts `it` under parent p after sibling `after` (null: first; an id: right after it). */
function place(S: Plan, it: Item, p: string | null, after: unknown): void {
  const C = compute(S), sibs = S.items.filter(i => i.parent === p && i.type === it.type && i.id !== it.id);
  if (after === null) { placeItem(S, C, it.id, p, sibs[0]?.id ?? null); return }
  const ref = itemOf(S, after);
  if (ref.parent !== p || ref.type !== it.type) throw new Error(`after must name ${TYPE_NAME[it.type]} beside it under the same parent`);
  placeItem(S, C, it.id, p, ref.id, true);
}

/** Moves an item under e.parent (null: top level), after e.after (null: first; absent: last). */
function moveItem(S: Plan, e: Dict): void {
  const it = itemOf(S, e.id), parent = e.parent === undefined ? (it.parent === null ? null : itemOf(S, it.parent)) : e.parent === null ? null : itemOf(S, e.parent);
  if (!PARENTS[it.type].includes(parent?.type ?? null)) throw new Error(PLACE[it.type]);
  if (parent && (parent.id === it.id || isUnder(S, parent, it.id))) throw new Error("An item can't go under itself");
  if (e.after === undefined) placeItem(S, compute(S), it.id, parent?.id ?? null, null);
  else place(S, it, parent?.id ?? null, e.after);
  if (it.type === "ms" || it.type === "ext") delete it.after;
}
const isUnder = (S: Plan, n: Item, id: string): boolean => { for (let p = n.parent; p; p = S.items.find(i => i.id === p)?.parent ?? null) if (p === id) return true; return false };

/** Adds or changes the link "e.id waits on e.on", or removes it (unlink). */
function linkItem(S: Plan, e: Dict, remove: boolean): void {
  const it = itemOf(S, e.id), on = itemOf(S, e.on);
  if (remove) {
    if (!it.deps.some(l => l.id === on.id)) throw new Error(`${it.id} has no link to ${on.id}`);
    it.deps = it.deps.filter(l => l.id !== on.id); return;
  }
  if (it.type === "obj") throw new Error("An objective can't wait on anything: link its tasks");
  const C = compute(S);
  if (!C.isN(on.id)) throw new Error(`Link its tasks, not the ${on.type === "feat" ? "feature" : "objective"}`);
  const base = linkBase(C, it);
  if (base.includes(on.id) || downOf(C, base).has(on.id)) throw new Error("That link would create a loop");
  const old = it.deps.find(l => l.id === on.id);
  const type = e.type === undefined ? old?.type ?? "FS" : e.type;
  if (!["FS", "SS", "FF", "SF"].includes(type as string)) throw new Error("type must be one of: FS, SS, FF, SF");
  if (e.lag !== undefined && (typeof e.lag !== "number" || clampLag(e.lag) !== e.lag)) throw new Error("lag must be a whole number of steps, -9 to 9");
  if (e.blocked !== undefined && typeof e.blocked !== "boolean") throw new Error("blocked must be true or false");
  const l = link(on.id, type as LinkType, e.lag ?? old?.lag ?? 0, e.blocked === undefined ? old?.st ?? "auto" : e.blocked ? "blocked" : "auto",
    e.note === undefined ? old?.note ?? "" : text(e.note, "note", 2000));
  if (old?.nudge) l.nudge = old.nudge;
  it.deps = old ? it.deps.map(x => (x === old ? l : x)) : [...it.deps, l];
}

/** Release fields, as the Releases page sets them. */
function setRelease(r: Release, f: Dict): void {
  for (const [k, v] of Object.entries(f)) {
    if (k === "name") r.name = text(v, k, 200).trim();
    else if (k === "notes") r.notes = text(v, k, 20000);
    else if (k === "target") r.target = text(v, k, 200);
    else if (k === "due") r.due = day(v, k);
    else if (k === "status") { if (!["planned", "active", "released"].includes(v as string)) throw new Error("status must be one of: planned, active, released"); r.status = v as Release["status"] }
    else throw new Error(`A release has no field ${k} that edits can set`);
  }
}

const LOGS = { decision: "decisions", raid: "raid" } as const;
/** Decision and Risks & issues fields: set as given, then checked by the model's own norm (enums, item links, lengths). */
function setEntry(S: Plan, kind: "decision" | "raid", entry: Dict, f: Dict): void {
  const allowed = kind === "decision" ? ["title", "date", "by", "decision", "why", "options", "status", "items", "supersededBy", "archived"]
    : ["type", "title", "owner", "due", "impact", "likelihood", "status", "roam", "notes", "items", "archived"];
  for (const [k, v] of Object.entries(f)) {
    if (!allowed.includes(k)) throw new Error(`A ${kind === "decision" ? "decision" : "risks & issues entry"} has no field ${k} that edits can set`);
    if (k === "items") { if (!Array.isArray(v)) throw new Error("items must be a list of item ids"); for (const id of v) itemOf(S, id) }
    if (k === "archived") { if (typeof v !== "boolean") throw new Error("archived must be true or false"); if (v) entry.archived = true; else delete entry.archived; continue }
    if (k === "supersededBy") continue;
    entry[k] = v;
  }
  const one = loadPlan({ items: S.items, [LOGS[kind]]: [entry] })?.[LOGS[kind]]?.[0] as Dict | undefined;
  for (const k of Object.keys(f)) {
    if (k !== "archived" && k !== "supersededBy" && JSON.stringify(one?.[k] ?? null) !== JSON.stringify(k === "items" ? [...new Set(entry[k] as string[])] : entry[k] ?? null)) {
      throw new Error(`${k} can't be ${JSON.stringify(f[k])}`);
    }
  }
  if (kind === "decision") setReplacement(S, entry, f);
}

/** What replaced a decision (#827), as the page's *Replaced by* sets it: naming one marks this one superseded, and any
 * other status takes the name away. Checked here, since the model's norm drops a name it can't keep without saying why. */
function setReplacement(S: Plan, entry: Dict, f: Dict): void {
  const by = f.supersededBy;
  if (by === "" || by === null) delete entry.supersededBy;
  else if (by !== undefined) {
    if (typeof by !== "string" || !S.decisions?.some(d => d.id === by)) throw new Error(`There's no decision ${JSON.stringify(by)} in this plan`);
    if (by === entry.id) throw new Error("A decision can't be replaced by itself");
    if (replacedVia(S.decisions, entry.id as string).has(by)) throw new Error(`supersededBy can't be ${JSON.stringify(by)}: this decision already replaces it, directly or through others, so that would make a loop`);
    if (f.status !== undefined && f.status !== "superseded") throw new Error("supersededBy goes only with the status superseded");
    entry.status = "superseded"; entry.supersededBy = by;
  }
  if (entry.status !== "superseded") delete entry.supersededBy;
}

const LANE_FIELDS = ["name", "color"], ENTRY_FIELDS = ["lane", "kind", "label", "start", "end", "links", "color", "rag", "dec", "from", "done", "short", "team", "ref", "xs"];
/** A High-level roadmap lane or entry (#723): added, changed or deleted as given, then checked by the model's own
 * normRoadmap (kinds, dates, lanes, lengths); deleting a lane takes its entries with it, as the page does. */
function roadmapEdit(S: Plan, kind: "roadmap_lane" | "roadmap_entry", e: Dict): string | null {
  const rm = S.roadmap ??= { lanes: [], entries: [] }, lane = kind === "roadmap_lane", list = (lane ? rm.lanes : rm.entries) as unknown as Dict[];
  const f = isDict(e.set) ? e.set : {}, allowed = lane ? LANE_FIELDS : ENTRY_FIELDS;
  for (const k of Object.keys(f)) if (!allowed.includes(k)) throw new Error(`A roadmap ${lane ? "lane" : "entry"} has no field ${k} that edits can set`);
  let x: Dict | undefined, id: string | null = null;
  if (e.op === "add") {
    id = e.id === undefined ? nid() : e.id as string;
    if (typeof id !== "string" || !ID.test(id)) throw new Error("id must be 1 to 64 letters, digits, _ or -");
    if (list.some(y => y.id === id)) throw new Error(`The roadmap already has ${JSON.stringify(id)}`);
    if (!lane && !rm.lanes.length) throw new Error("Add a roadmap lane first");
    x = lane ? { id, name: "", color: "" } : { id, lane: rm.lanes[0]!.id, kind: "bar", label: "", start: "", end: "" };
    list.push(x);
  } else {
    x = list.find(y => y.id === e.id);
    if (!x) throw new Error(`There's no roadmap ${lane ? "lane" : "entry"} ${JSON.stringify(e.id)}`);
    if (e.op === "delete") {
      list.splice(list.indexOf(x), 1);
      if (lane) rm.entries = rm.entries.filter(y => y.lane !== x!.id);
      return null;
    }
    if (e.op !== "set") throw new Error("op must be one of: add, set, delete for a roadmap lane or entry");
  }
  if (!lane && f.lane !== undefined && !rm.lanes.some(l => l.id === f.lane)) throw new Error(`There's no roadmap lane ${JSON.stringify(f.lane)}`);
  Object.assign(x, f);
  const back = loadPlan({ items: S.items, releases: S.releases, roadmap: rm })?.roadmap, now = ((lane ? back?.lanes : back?.entries) ?? []).find(y => y.id === x.id) as Dict | undefined;
  for (const k of Object.keys(f)) if (k !== "color" && JSON.stringify(now?.[k] ?? null) !== JSON.stringify(f[k] ?? null)) throw new Error(`${k} can't be ${JSON.stringify(f[k])}`);
  if (now) Object.assign(x, now);
  return id;
}

/** One edit, applied to S in place. Returns the id it added, if any. */
function applyOne(S: Plan, e: Dict, td: string): string | null {
  const op = e.op, kind = (e.kind ?? "item") as Kind;
  if (!KINDS.includes(kind)) throw new Error(`kind must be one of: ${KINDS.join(", ")}`);
  if (kind === "roadmap_lane" || kind === "roadmap_entry") return roadmapEdit(S, kind, e);
  if (kind === "item") {
    if (op === "add") return addItem(S, e, td);
    if (op === "set") { if (!isDict(e.set)) throw new Error("set must be an object of fields"); setItem(S, itemOf(S, e.id), e.set, td); return null }
    if (op === "move") { moveItem(S, e); return null }
    if (op === "delete") { itemOf(S, e.id); const { gone, back } = delPlan(S, e.id as string); delApply(S, gone, back); return null }
    if (op === "link" || op === "unlink") { linkItem(S, e, op === "unlink"); return null }
    throw new Error("op must be one of: add, set, move, delete, link, unlink");
  }
  const list = (kind === "release" ? S.releases : (S[LOGS[kind]] ??= [])) as unknown as Dict[];
  if (op === "add") {
    const id = e.id === undefined ? nid() : e.id;
    if (typeof id !== "string" || !ID.test(id)) throw new Error("id must be 1 to 64 letters, digits, _ or -");
    if (list.some(x => x.id === id) || (kind === "release" && S.items.some(i => i.id === id))) throw new Error(`The plan already has ${JSON.stringify(id)}`);
    const entry: Dict = kind === "release" ? { id, name: `R${S.releases.length + 1}`, target: "", status: "planned", notes: "" } : { id, items: [] };
    list.push(entry);
    if (kind === "release") setRelease(entry as unknown as Release, isDict(e.set) ? e.set : {}); else setEntry(S, kind, entry, isDict(e.set) ? e.set : {});
    return id;
  }
  const x = list.find(y => y.id === e.id);
  if (!x) throw new Error(`There's no ${kind === "raid" ? "risks & issues entry" : kind} ${JSON.stringify(e.id)} in this plan`);
  if (op === "set") {
    if (!isDict(e.set)) throw new Error("set must be an object of fields");
    if (kind === "release") setRelease(x as unknown as Release, e.set); else setEntry(S, kind, x, e.set);
    return null;
  }
  if (op === "delete") {
    list.splice(list.indexOf(x), 1);
    if (kind === "release") for (const i of S.items) if (i.rel === x.id) i.rel = "";
    return null;
  }
  throw new Error(`op must be one of: add, set, delete for a ${kind}`);
}

/** The edits request for plan r, by `me` (recorded as `user`). */
export function planEdits(con: Database, r: PlanRow, b: Dict, me: Person | null, user: string): Reply {
  const edits = b.edits;
  if (!Array.isArray(edits) || !edits.length) return err(400, "edits must be a list of at least one edit");
  if (edits.length > MAX_EDITS) return err(400, `At most ${MAX_EDITS} edits at once`);
  if (Object.hasOwn(b, "base_rev") && b.base_rev !== r.rev) {
    if (typeof b.base_rev !== "number" || !Number.isInteger(b.base_rev)) return err(400, "base_rev must be a whole number");
    return err(409, "conflict", { rev: r.rev, updated: r.updated, updated_by: r.updated_by });
  }
  const note = b.note === undefined || b.note === null ? null : typeof b.note === "string" ? b.note.trim().slice(0, 200) || null : undefined;
  if (note === undefined) return err(400, "note must be text");
  const stored = loads(r.data) as Dict, base = storedPlan(stored), S = structuredClone(base), td = today(CFG.timezone);
  // Field locks bind people with edit access (not managers) on a live plan (#421); a scenario's are checked when applied.
  const locks = !r.scenario_of && planLevel(me, r) !== "manage" ? normLocks(loads(r.locks ?? "[]")) : [];
  const added: string[] = [];
  try {
    edits.forEach((e: unknown, n) => {
      if (!isDict(e)) throw new Refused(n, "Each edit must be an object");
      const was = locks.length ? JSON.stringify(S) : "";
      try {
        const id = applyOne(S, e, td);
        if (id) added.push(id);
      } catch (x) {
        if (x instanceof Refused) throw x;
        throw new Refused(n, (x as Error).message);
      }
      const hit = locks.length ? lockedChange(JSON.parse(was), S, locks) : null;
      if (hit) throw new Refused(n, lockedSay(hit), 403);
    });
  } catch (x) {
    if (x instanceof Refused) return err(x.code, `Edit ${x.n + 1}: ${x.message}`, { edit: x.n });
    throw x;
  }
  // What the page does after every edit: the plan's rules (an action on a locked field is skipped), then the next copy
  // of a repeating task marked done.
  const L = statuses(S);
  runRules(S, ruleSnap(base), (it, v) => stampStatus(it, v, L, td), locks);
  spawnRepeats(S, sprintNames(con, r.team_id), doneBefore(base));
  const data = loadPlan(S)! as unknown as Dict;
  // View state stays as it was stored: an edit never changes it.
  for (const k of VIEW_KEYS) { if (Object.hasOwn(stored, k)) data[k] = stored[k]; else delete data[k] }
  const keep = new Map((Array.isArray(stored.items) ? stored.items : []).filter(isDict).map(i => [String(i.id), !!i.collapsed]));
  for (const i of data.items as Item[]) i.collapsed = keep.get(i.id) ?? false;
  checkPlan(data);
  const [rev, updated, n] = savePlan(con, r.id, data, user, note, false, me);
  const after = loadPlan(data)!;
  return [{ rev, updated, changes: n, added, items: changedItems(base, after), caused: caused(computePlan(base, td), after, computePlan(after, td)) }, 200];
}

/** The plan team's sprint names in order, for a repeating task's next sprint; null without a team. */
function sprintNames(con: Database, team: number | null): string[] | null {
  if (team === null) return null;
  return (con.query("SELECT name FROM sprints WHERE team_id=? ORDER BY start").all(team) as { name: string }[]).map(s => s.name);
}

/** The ids of items added, changed or deleted between two versions of a plan. */
function changedItems(a: Plan, b: Plan): string[] {
  const m = new Map(a.items.map(i => [i.id, JSON.stringify(i)])), out = new Set<string>();
  for (const i of b.items) if (m.get(i.id) !== JSON.stringify(i)) out.add(i.id);
  for (const id of m.keys()) if (!b.items.some(i => i.id === id)) out.add(id);
  return [...out];
}
