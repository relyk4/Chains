// What a plan keeps beside its items (#723): the Decision log, Risks & issues and the High-level roadmap, which are plan
// data and change through the edits endpoint (#717), and the saved status reports, with their own routes. Each tool
// belongs to its module (decisions, raid, roadmap, reports), offered while it is on and open to the token's owner.
// A status report is built as the page builds it (model/report.ts buildReport, defaultSince; planRag; freezeLinks).
import { buildReport, defaultSince } from "../../web/src/model/report";
import { planRag } from "../../web/src/model/roadmapView";
import { freezeLinks } from "../../web/src/model/textLinks";
import type { Dict, JsonVal } from "../compat";
import { mayView, moduleOn } from "../modules";
import { computePlan, storedPlan } from "../planmodel";
import { call, DAY, pick, type Ctx, type Out, type Tool } from "./kit";
import { editRun } from "./planedit";
import { nid } from "../../web/src/model/core";
import { at, findItem, isOut, openPlan, PLAN, planHead, plural, type Opened } from "./planread";

const ITEMS = { type: "string", description: "plan items it concerns, by number or name, comma-separated (replaces them)" };
/** Item ids for comma-separated refs. */
function itemIds(o: Opened, refs: unknown): string[] | Out {
  const out: string[] = [];
  for (const ref of String(refs).split(",").map(s => s.trim()).filter(Boolean)) { const it = findItem(o, ref); if (isOut(it)) return it; out.push(it.id) }
  return out;
}
const names = (o: Opened, ids: readonly string[]) => ids.map(id => o.C.lbl[id] ? `${o.C.lbl[id]} ${o.C.map[id]!.name}` : id);
/** The fields of `a` among `keys`, as the edit sets them; items and the decision that replaced it resolved. */
function setOf(o: Opened, a: Dict, keys: readonly string[]): Dict | Out {
  const set: Dict = Object.fromEntries(keys.filter(k => a[k] !== undefined).map(k => [k, a[k]]));
  if (a.items !== undefined) { const ids = itemIds(o, a.items); if (isOut(ids)) return ids; set.items = ids }
  if (typeof a.replaced_by === "string" && !a.replaced_by.trim()) set.supersededBy = "";
  else if (a.replaced_by !== undefined) { const by = entryOf(o.S.decisions, a.replaced_by, "decision"); if (isOut(by)) return by; set.supersededBy = by.id }
  return set;
}

const DEC_KEYS = ["title", "date", "by", "decision", "why", "options", "status", "archived"];
const DEC = { title: { type: "string" }, decision: { type: "string", description: "what was decided" }, why: { type: "string" }, options: { type: "string", description: "the options considered" },
  status: { type: "string", enum: ["proposed", "decided", "superseded"] }, by: { type: "string", description: "who decided" }, date: DAY, items: ITEMS,
  replaced_by: { type: "string", description: "the decision that replaced it, by title (or part of it) or id; marks this one superseded; \"\" clears it" }, archived: { type: "boolean" } };
const RAID_KEYS = ["type", "title", "owner", "due", "impact", "likelihood", "status", "roam", "notes", "archived"];
const RAID = { type: { type: "string", enum: ["risk", "assumption", "issue", "dependency"] }, title: { type: "string" }, owner: { type: "string" }, due: DAY,
  impact: { type: "string", enum: ["low", "medium", "high"] }, likelihood: { type: "string", enum: ["low", "medium", "high"] }, status: { type: "string", enum: ["open", "closed"] },
  roam: { type: "string", enum: ["resolved", "owned", "accepted", "mitigated"], description: "a risk's ROAM answer" }, notes: { type: "string" }, items: ITEMS, archived: { type: "boolean" } };
const ENTRY = { label: { type: "string", description: "its name" }, kind: { type: "string", enum: ["bar", "rel", "ms", "ext", "dec", "sym", "text", "line"], description: "bar (a phase), rel, ms, ext or dec (a marker), sym, text or line" },
  start: DAY, end: { ...DAY, description: "a bar's or line's end" }, lane: { type: "string", description: "its lane, by name (made if missing)" },
  links: { type: "string", description: "plan items or releases it follows, by number or name, comma-separated" }, rag: { type: "string", enum: ["red", "amber", "green"] } };

const decOut = (o: Opened, d: JsonVal) => ({ id: d.id, title: d.title, status: d.status, ...(d.date ? { date: d.date } : {}), ...(d.by ? { by: d.by } : {}), ...(d.decision ? { decision: d.decision } : {}),
  ...(d.why ? { why: d.why } : {}), items: names(o, d.items as string[]), ...(d.supersededBy ? { replaced_by: d.supersededBy } : {}), ...(d.archived ? { archived: true } : {}) });
const raidOut = (o: Opened, r: JsonVal) => ({ id: r.id, type: r.type, title: r.title, status: r.status, ...(r.owner ? { owner: r.owner } : {}), ...(r.due ? { due: r.due } : {}),
  ...(r.impact ? { impact: r.impact } : {}), ...(r.likelihood ? { likelihood: r.likelihood } : {}), ...(r.roam ? { roam: r.roam } : {}), ...(r.notes ? { notes: r.notes } : {}),
  items: names(o, r.items as string[]), ...(r.archived ? { archived: true } : {}) });

/** A tool that changes a log entry named by `ref`: the edit for it, or why not. */
const entryOf = (list: readonly JsonVal[] | undefined, ref: unknown, what: string) => pick(list ?? [], ref, ["title"], what);

/** Roadmap entry edits from the tool's words: the lane by name (a new one added first when missing) and links by item or release. */
function rmEdits(o: Opened, a: Dict, id: string | null): Dict[] | Out {
  const rm = o.S.roadmap ?? { lanes: [], entries: [] }, edits: Dict[] = [], set: Dict = Object.fromEntries(["label", "kind", "start", "end", "rag"].filter(k => a[k] !== undefined).map(k => [k, a[k]]));
  if (a.lane !== undefined) {
    const low = String(a.lane).trim().toLowerCase(), l = rm.lanes.find(x => x.id === a.lane || x.name.toLowerCase() === low);
    if (l) set.lane = l.id;
    else { const lid = nid(); edits.push({ op: "add", kind: "roadmap_lane", id: lid, set: { name: String(a.lane).trim() } }); set.lane = lid }
  } else if (id === null && !rm.lanes.length) {
    const lid = nid(); edits.push({ op: "add", kind: "roadmap_lane", id: lid, set: { name: "Roadmap" } }); set.lane = lid;
  }
  if (a.links !== undefined) {
    const out: string[] = [];
    for (const ref of String(a.links).split(",").map(s => s.trim()).filter(Boolean)) {
      const rel = o.S.releases.find(r => r.id === ref || r.name.toLowerCase() === ref.toLowerCase());
      if (rel) { out.push(rel.id); continue }
      const it = findItem(o, ref); if (isOut(it)) return it; out.push(it.id);
    }
    set.links = out;
  }
  edits.push(id === null ? { op: "add", kind: "roadmap_entry", set } : { op: "set", kind: "roadmap_entry", id, set });
  return edits;
}

/** Whether the token's owner sees a module (for what a report includes). */
const sees = (ctx: Ctx, m: string) => ctx.read(con => moduleOn(con, m) && mayView(con, ctx.me, m));

export const PLAN_LOGS: Tool[] = [
  {
    name: "plan_decisions", title: "Decision log", module: "decisions", description: "A plan's Decision log: each decision's title, status, date, who decided, what and why, and the items it concerns.",
    input: { type: "object", properties: { plan: PLAN, archived: { type: "boolean", description: "include archived ones" } }, required: ["plan"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const ds = (o.S.decisions ?? []).filter(d => a.archived === true || !d.archived);
      return { summary: `${plural(ds.length, "decision")}.`, data: { plan: planHead(o), decisions: ds.map(d => decOut(o, d)) } };
    },
  },
  {
    name: "plan_add_decision", title: "Log a decision", module: "decisions", writes: true, description: "Add a decision to a plan's Decision log.",
    input: { type: "object", properties: { plan: PLAN, ...DEC }, required: ["plan", "title"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => { const set = setOf(o, a, DEC_KEYS); return isOut(set) ? set : [{ op: "add", kind: "decision", set }] }),
  },
  {
    name: "plan_change_decision", title: "Change a decision", module: "decisions", writes: true, description: "Change a decision: its status, what was decided and why, the items it concerns, or archive it.",
    input: { type: "object", properties: { plan: PLAN, decision_ref: { type: "string", description: "the decision, by title (or part of it) or id" }, ...DEC }, required: ["plan", "decision_ref"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => {
      const d = entryOf(o.S.decisions, a.decision_ref, "decision"); if (isOut(d)) return d;
      const set = setOf(o, a, DEC_KEYS); return isOut(set) ? set : [{ op: "set", kind: "decision", id: d.id, set }];
    }),
  },
  {
    name: "plan_risks", title: "Risks & issues", module: "raid", description: "A plan's Risks & issues: risks, assumptions, issues and dependencies with owner, due date, impact, likelihood, status and the items they concern.",
    input: { type: "object", properties: { plan: PLAN, type: RAID.type, status: RAID.status, archived: { type: "boolean", description: "include archived ones" } }, required: ["plan"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const rs = (o.S.raid ?? []).filter(r => (a.archived === true || !r.archived) && (a.type === undefined || r.type === a.type) && (a.status === undefined || r.status === a.status));
      return { summary: `${plural(rs.length, "entry", "entries")}.`, data: { plan: planHead(o), entries: rs.map(r => raidOut(o, r)) } };
    },
  },
  {
    name: "plan_add_risk", title: "Add a risk or issue", module: "raid", writes: true, description: "Add a risk, assumption, issue or dependency to a plan's Risks & issues.",
    input: { type: "object", properties: { plan: PLAN, ...RAID }, required: ["plan", "type", "title"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => { const set = setOf(o, a, RAID_KEYS); return isOut(set) ? set : [{ op: "add", kind: "raid", set }] }),
  },
  {
    name: "plan_change_risk", title: "Change a risk or issue", module: "raid", writes: true, description: "Change a Risks & issues entry: owner, due date, status, impact, likelihood, ROAM, notes or items, or archive it.",
    input: { type: "object", properties: { plan: PLAN, entry: { type: "string", description: "the entry, by title (or part of it) or id" }, ...RAID }, required: ["plan", "entry"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => {
      const r = entryOf(o.S.raid, a.entry, "entry"); if (isOut(r)) return r;
      const set = setOf(o, a, RAID_KEYS); return isOut(set) ? set : [{ op: "set", kind: "raid", id: r.id, set }];
    }),
  },
  {
    name: "plan_roadmap", title: "High-level roadmap", module: "roadmap", description: "A plan's High-level roadmap: its lanes and their bars and markers, with dates and the plan items each follows.",
    input: { type: "object", properties: { plan: PLAN }, required: ["plan"], additionalProperties: false },
    covers: [],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const rm = o.S.roadmap;
      if (!rm?.lanes.length) return { summary: "This plan has no roadmap yet.", data: { plan: planHead(o), lanes: [] } };
      const lanes = rm.lanes.map(l => ({ id: l.id, name: l.name, entries: rm.entries.filter(e => e.lane === l.id).map(e => ({ id: e.id, kind: e.kind, label: e.label || (e.links?.length ? names(o, e.links.filter(x => o.C.map[x]))[0] ?? o.S.releases.find(r => r.id === e.links![0])?.name ?? "" : ""),
        start: e.start, ...(e.end ? { end: e.end } : {}), ...(e.rag ? { rag: e.rag } : {}), ...(e.links?.length ? { follows: [...names(o, e.links.filter(x => o.C.map[x])), ...o.S.releases.filter(r => e.links!.includes(r.id)).map(r => r.name)] } : {}) })) }));
      return { summary: `${plural(lanes.length, "lane")}, ${plural(rm.entries.length, "entry", "entries")}.`, data: { plan: planHead(o), lanes } };
    },
  },
  {
    name: "plan_add_roadmap_entry", title: "Add a roadmap entry", module: "roadmap", writes: true, description: "Add a bar or marker to a plan's High-level roadmap, in a lane (made if missing), following plan items if you like.",
    input: { type: "object", properties: { plan: PLAN, ...ENTRY }, required: ["plan", "label", "kind", "start"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => rmEdits(o, a, null)),
  },
  {
    name: "plan_change_roadmap_entry", title: "Change a roadmap entry", module: "roadmap", writes: true, description: "Change a roadmap entry's name, dates, lane, RAG or what it follows.",
    input: { type: "object", properties: { plan: PLAN, entry: { type: "string", description: "the entry, by name or id" }, ...ENTRY }, required: ["plan", "entry"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => {
      const e = pick(o.S.roadmap?.entries ?? [], a.entry, ["label"], "roadmap entry"); if (isOut(e)) return e;
      return rmEdits(o, a, e.id as string);
    }),
  },
  {
    name: "plan_delete_roadmap_entry", title: "Remove a roadmap entry", module: "roadmap", writes: true, destructive: true, description: "Remove an entry from a plan's High-level roadmap.",
    input: { type: "object", properties: { plan: PLAN, entry: { type: "string", description: "the entry, by name or id" } }, required: ["plan", "entry"], additionalProperties: false },
    covers: [],
    run: editRun((o, a) => { const e = pick(o.S.roadmap?.entries ?? [], a.entry, ["label"], "roadmap entry"); return isOut(e) ? e : [{ op: "delete", kind: "roadmap_entry", id: e.id }] }),
  },
  {
    name: "plan_reports", title: "Status reports", module: "reports", description: "A plan's saved status reports, newest first: when, who, the RAG and whether archived.",
    input: { type: "object", properties: { plan: PLAN }, required: ["plan"], additionalProperties: false },
    covers: ["GET /api/plans/{id}/reports"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const r = await call(ctx, "GET", `/api/plans/${o.id}/reports`); if (isOut(r)) return r;
      return { summary: `${plural((r as unknown[]).length, "report")}.`, data: { reports: (r as JsonVal[]).map(x => ({ id: x.id, at: at(x.ts), by: x.user, rag: x.rag, ...(x.archived ? { archived: true } : {}) })) } };
    },
  },
  {
    name: "plan_report", title: "A status report", module: "reports", description: "One saved status report (the newest when left out): its RAG, summary, progress, what finished, slipped, was added or removed, milestones, externals, risks and decisions.",
    input: { type: "object", properties: { plan: PLAN, report: { type: "integer", description: "its id (default the newest)" } }, required: ["plan"], additionalProperties: false },
    covers: ["GET /api/plans/{id}/reports/{rid}"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      let id = a.report as number | undefined;
      if (id === undefined) { const l = await call(ctx, "GET", `/api/plans/${o.id}/reports`); if (isOut(l)) return l; id = (l as JsonVal[])[0]?.id; if (id === undefined) return { summary: "This plan has no saved report.", error: true } }
      const r = await call(ctx, "GET", `/api/plans/${o.id}/reports/${id}`); if (isOut(r)) return r;
      return { summary: `Report of ${at(r.ts as number).slice(0, 10)}: ${String(r.rag)}.`, data: { id: r.id, at: at(r.ts), by: r.user, rag: r.rag, summary: r.summary, report: r.data?.report, since: r.data?.since } };
    },
  },
  {
    name: "plan_make_report", title: "Save a status report", module: "reports", writes: true,
    description: "Save a status report for a plan, built as the page builds it: progress, and what finished, slipped, was added or removed since an earlier version (default: the last report's, else a week ago), with your summary and RAG (default the plan's own).",
    input: { type: "object", properties: { plan: PLAN, summary: { type: "string", description: "the report's text" }, rag: { type: "string", enum: ["red", "amber", "green"] },
      since_version: { type: "integer", description: "the version to compare with (plan_versions)" } }, required: ["plan", "summary"], additionalProperties: false },
    covers: ["POST /api/plans/{id}/reports"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const vs = await call(ctx, "GET", `/api/plans/${o.id}/versions?limit=2000`); if (isOut(vs)) return vs;
      const rs = await call(ctx, "GET", `/api/plans/${o.id}/reports`); if (isOut(rs)) return rs;
      const list = rs as JsonVal[], lastAt = (list.find(x => !x.archived) ?? list[0])?.at_vid ?? null;
      const since = (a.since_version as number | undefined) ?? defaultSince(vs as { id: number; ts: number }[], lastAt, Date.now() / 1000);
      let B = o.S, bc = o.C;
      if (since !== null) { const v = await call(ctx, "GET", `/api/plans/${o.id}/versions/${since}`); if (isOut(v)) return v; B = storedPlan(v.data); bc = computePlan(B) }
      const report = buildReport(B, o.S, { raid: sees(ctx, "raid"), dec: sees(ctx, "decisions") }, bc, o.C), v = (vs as JsonVal[]).find(x => x.id === since);
      const summary = String(a.summary).trim();
      const r = await call(ctx, "POST", `/api/plans/${o.id}/reports`, { rag: a.rag ?? planRag(o.C), summary, since_vid: since,
        data: { report, since: v ? { vid: v.id, ts: v.ts, note: v.note } : null, links: freezeLinks(summary, o.S, o.C) } });
      if (isOut(r)) return r;
      return { summary: `Report saved (${String(r.rag)}).`, data: { id: r.id, rag: r.rag, progress: report.progress, finished: report.finished.length, slipped: report.slipped.length } };
    },
  },
  {
    name: "plan_archive_report", title: "Archive a status report", module: "reports", writes: true, description: "Archive a saved status report, or bring it back with restore.",
    input: { type: "object", properties: { plan: PLAN, report: { type: "integer" }, restore: { type: "boolean" } }, required: ["plan", "report"], additionalProperties: false },
    covers: ["PATCH /api/plans/{id}/reports/{rid}"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const r = await call(ctx, "PATCH", `/api/plans/${o.id}/reports/${String(a.report)}`, { archived: a.restore !== true }); if (isOut(r)) return r;
      return { summary: a.restore === true ? "Report restored." : "Report archived." };
    },
  },
  {
    name: "plan_delete_report", title: "Delete a status report", module: "reports", writes: true, destructive: true, description: "Delete a saved status report for good.",
    input: { type: "object", properties: { plan: PLAN, report: { type: "integer" } }, required: ["plan", "report"], additionalProperties: false },
    covers: ["DELETE /api/plans/{id}/reports/{rid}"],
    async run(ctx, a) {
      const o = await openPlan(ctx, a); if (isOut(o)) return o;
      const r = await call(ctx, "DELETE", `/api/plans/${o.id}/reports/${String(a.report)}`); if (isOut(r)) return r;
      return { summary: "Report deleted." };
    },
  },
];
