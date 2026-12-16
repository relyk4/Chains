// GET /api/search (#242): the page's search box asks here for what it can't see itself: other plans' items, decisions and RAID entries (notes
// included), plans by name and, behind a sign-in, people. Same plans as GET /api/plans (archived ones and those you can't view left out); people
// only as canSee() allows, which is who the Calendar shows. The open plan is searched in the page, with its computed
// states, so `exclude` leaves it out. late and at-risk need computed dates, so with either, no other plan's item
// matches.
import type { Database } from "bun:sqlite";
import { isEmpty, itemOnly, matches, MAX_Q, parseQuery, snippet, tooLong, TOO_LONG, type Fields } from "../shared/search";
import { canSee, type Person } from "./access";
import { isDict, loads, toInt, type Dict } from "./compat";
import { BY_NAME, display } from "./people";
import { listedFilter } from "./groups";
import { err, type Reply } from "./routes";
import { mayView, moduleOn } from "./modules";
import { CFG } from "./config";
import { planLevel, type AccessRow } from "./planaccess";

const low = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).toLowerCase() : "");
const str = (v: unknown) => (typeof v === "string" ? v : "");

interface Entry { id: string; type: string; name: string; f: Fields; notes: string; extra: Dict }
/** Each plan's findable things, made once per rev: parsing every plan's JSON on each keystroke was most of the cost.
 * Least recently searched first (a Map keeps insertion order), at most MAX_CACHED plans. */
const prepared = new Map<string, { rev: number; name: string; entries: Entry[] }>(), MAX_CACHED = 50;

function prepare(con: Database, id: string, rev: number, name: string): Entry[] {
  const hit = prepared.get(id);
  prepared.delete(id);
  if (hit && hit.rev === rev && hit.name === name) { prepared.set(id, hit); return hit.entries }
  const row = con.query("SELECT data FROM plans WHERE id=?").get(id) as { data: string } | null;
  const d = (row ? loads(row.data) : {}) as Dict, pn = name.toLowerCase();
  const items = (Array.isArray(d.items) ? d.items : []).filter(isDict), rels = (Array.isArray(d.releases) ? d.releases : []).filter(isDict);
  const relName = new Map(rels.map(x => [str(x.id), str(x.name)])), byId = new Map(items.map(i => [str(i.id), i]));
  // A plan's own task statuses (#389): a task is found by its status's name too; without st, by its category's first.
  const sts = (Array.isArray(d.statuses) ? d.statuses : []).filter(isDict), stName = (i: Dict) => low((sts.find(x => x.id === i.st && x.cat === i.status) ?? sts.find(x => x.cat === i.status))?.name);
  // A task without its own release is in its feature's (the page's relOf); '-' opts it out.
  const relOf = (i: Dict): string => { for (let x: Dict | undefined = i, n = 0; x && n < 50; x = byId.get(str(x.parent)), n++) { const v = str(x.rel); if (v) return v === "-" ? "" : relName.get(v) ?? "" } return "" };
  const entries: Entry[] = items.map(i => {
    const key = str(i.type === "ext" ? i.ref : i.key), rel = relOf(i), labels = (Array.isArray(i.labels) ? i.labels : []).map(low);
    return { id: str(i.id), type: str(i.type), name: str(i.name), notes: str(i.notes), extra: { key, owner: str(i.owner), status: str(i.status) }, f: {
      type: str(i.type), status: [low(i.status), ...(i.type === "task" && sts.length ? [stName(i)] : [])].filter(Boolean), owner: low(i.owner), release: rel.toLowerCase(), plan: pn,
      hay: [i.name, i.id, key, i.owner, i.team, i.status, rel, ...labels].map(low).join("\n"), notes: low(i.notes), labels,
      sprint: str(i.sprint), pi: str(i.pi), due: str(i.due), start: str(i.startBy), started: str(i.startedOn), done: str(i.doneOn), ...(typeof i.sp === "number" ? { sp: i.sp } : {}) } };
  });
  for (const x of rels) entries.push({ id: str(x.id), type: "rel", name: str(x.name), notes: str(x.notes), extra: { key: "", owner: "", status: str(x.status) }, f: {
    type: "rel", status: [low(x.status)], owner: "", release: low(x.name), plan: pn, hay: [x.name, "release", x.target, x.status].map(low).join("\n"), notes: low(x.notes) } });
  // The Decision log (#330): what was decided, why and the options are its notes. Left out at search time while the module is off.
  // Archived entries (#355) are left out of search.
  for (const x of (Array.isArray(d.decisions) ? d.decisions : []).filter(isDict).filter(e => e.archived !== true)) {
    const notes = [x.decision, x.why, x.options].map(str).join("\n");
    entries.push({ id: str(x.id), type: "dec", name: str(x.title), notes, extra: { key: "", owner: str(x.by), status: str(x.status) }, f: {
      type: "dec", status: [low(x.status)], owner: low(x.by), release: "", plan: pn, hay: [x.title, "decision", x.status, x.by, x.date].map(low).join("\n"), notes: notes.toLowerCase() } });
  }
  // Risks & issues (#328): its notes are the entry's notes. Left out at search time while the module is off.
  for (const x of (Array.isArray(d.raid) ? d.raid : []).filter(isDict).filter(e => e.archived !== true)) {
    const st = str(x.roam) || str(x.status);
    entries.push({ id: str(x.id), type: "raid", name: str(x.title), notes: str(x.notes), extra: { key: "", owner: str(x.owner), status: st }, f: {
      type: "raid", status: [low(x.status), low(x.roam)], owner: low(x.owner), release: "", plan: pn, hay: [x.title, "raid", x.type, st, x.owner, x.due].map(low).join("\n"), notes: low(x.notes) } });
  }
  prepared.set(id, { rev, name, entries });
  if (prepared.size > MAX_CACHED) prepared.delete(prepared.keys().next().value!);
  return entries;
}

export function routeSearch(method: string, p: string[], q: Map<string, string>, con: Database, me: Person | null): Reply | null {
  if (!(p.length === 1 && p[0] === "search" && method === "GET")) return null;
  const raw = q.get("q") ?? "";
  if (raw.length > MAX_Q) return err(400, TOO_LONG);
  const query = parseQuery(raw), limit = Math.max(1, Math.min(toInt(q.get("limit") ?? 50), 500)), skip = q.get("exclude") ?? "";
  if (tooLong(raw, query)) return err(400, TOO_LONG);
  const out = { plans: [] as Dict[], items: [] as Dict[], items_total: 0, people: [] as Dict[] };
  if (isEmpty(query)) return [out, 200];
  const all = con.query("SELECT id,name,rev,access,creator_id,team_id FROM plans WHERE archived=0 AND scenario_of IS NULL ORDER BY updated DESC").all() as ({ id: string; name: string; rev: number } & AccessRow)[];
  const live = new Set(all.map(r => r.id));
  // Plans they can't view (#375) are left out, names included; the cache still keeps them for those who can.
  const rows = all.filter(r => planLevel(me, r) !== "none");
  for (const id of prepared.keys()) if (!live.has(id)) prepared.delete(id);
  const only = itemOnly(query);
  // Without a sign-in only the server's lock (--modules-off) turns the Decision log or Risks & issues off; with one, a
  // module only PMs and admins may use (#429) is off for members too.
  const on = (m: string) => me ? moduleOn(con, m) && mayView(con, me, m) : !CFG.modules_off.has(m), decOn = on("decisions"), raidOn = on("raid");
  for (const r of rows) {
    const pn = r.name.toLowerCase();
    if (!only && (!query.f.plan || pn.includes(query.f.plan)) && query.words.every(w => pn.includes(w))) out.plans.push({ id: r.id, name: r.name });
    if (r.id === skip || query.late || query.risk || (query.f.plan && !pn.includes(query.f.plan))) continue;
    for (const e of prepare(con, r.id, r.rev, r.name)) {
      if ((e.type === "dec" && !decOn) || (e.type === "raid" && !raidOn) || !matches(e.f, query)) continue;
      if (out.items.length < limit) out.items.push({ plan: r.id, plan_name: r.name, id: e.id, type: e.type, name: e.name, ...e.extra, snippet: snippet(e.notes, e.f.hay, query.words) });
      out.items_total++;
    }
  }
  if (me && !only && !query.f.plan) {
    const ppl = (con.query(`SELECT * FROM people ORDER BY ${BY_NAME}`).all() as Person[]).filter(listedFilter(con, me));
    for (const x of ppl) {
      const nm = display(x), hay = (nm + "\n" + x.login).toLowerCase();
      if (canSee(me, { team_id: x.team_id, person_id: x.id }) && query.words.every(w => hay.includes(w))) out.people.push({ id: x.id, name: nm, team_id: x.team_id });
      if (out.people.length >= limit) break;
    }
  }
  return [out, 200];
}
