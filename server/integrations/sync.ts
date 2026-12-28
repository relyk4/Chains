// Pulls: one scope at a time per provider, cached in int_pulls; the scopes open plans follow (capped, first come
// first served); and the background poll.
import type { Database } from "bun:sqlite";
import { CFG } from "../config";
import { db, tx } from "../db";
import { dumps, isDict, loads, now, strip, type Dict } from "../compat";
import { IntError } from "./http";
import { INT_KINDS, intCfg, intRow } from "./registry";
import { syncAllTeams } from "./jirasprints";
import { syncAllIterations } from "./gitlabsprints";
import { fieldMapOf } from "./fieldmap";

const INT_SCOPES = 50;                    // distinct scopes per integration that plans may follow
const INT_POLLED = new Map<string, number>();   // kind -> time of the last background pull
const INT_RUNNING = new Set<string>();          // (kind, scope) pulls in progress: one at a time each
const INT_MANUAL = new Map<string, number>();   // (kind, scope) -> time of the last manual sync

interface PullRow { ts: number | null; records: string | null; error: string | null; error_ts: number | null; warnings: string | null }

export function intState(con: Database, kind: string, scope: string): Dict {
  const r = intRow(con, kind);
  const c = con.query("SELECT * FROM int_pulls WHERE int_id=? AND scope=?").get(kind, scope) as PullRow | null;
  const p = INT_KINDS.get(kind)!;
  return {
    int: kind, label: p.label, scope, enabled: !!(r && r.enabled),
    can_write: !!(r && r.can_write), can_create: !!(r && r.can_create),
    owns: r ? p.owns(intCfg(r)) : [], ts: c ? c.ts : null,
    // Mapped Jira fields (#360): the page makes each a plan custom field; write says Send changes may write it back.
    fields: r ? fieldMapOf(loads(r.cfg || "{}") as Dict).map(({ name, type, write }) => ({ name, type, write: write && !!r.can_write })) : [],
    records: c && c.records ? loads(c.records) : null,
    error: c ? c.error : null, error_ts: c ? c.error_ts : null,
    // What the last good pull skipped (#360), such as a mapped Jira field that no longer exists.
    warnings: c && c.warnings ? loads(c.warnings) : [],
  };
}

/** intState for one plan: an issue's sprint by its name on the Calendar of the plan's team, which may have renamed it since
 * the tracker did (#746). By the tracker's id, or for a pull from before ids were kept, by the name it last sent. */
export function planState(con: Database, plan: { id: string; team_id?: number | null; scenario_of?: string | null }, kind: string, scope: string): Dict {
  const st = intState(con, kind, scope);
  if (!Array.isArray(st.records) || plan.team_id === null || plan.team_id === undefined) return st;
  const own = (con.query("SELECT name, ext_id, synced FROM sprints WHERE team_id=? AND ext_id IS NOT NULL AND synced IS NOT NULL").all(plan.team_id) as { name: string; ext_id: string; synced: string }[])
    .filter(s => s.ext_id.startsWith("gl:") === (kind === "gitlab"));
  const byId = new Map(own.map(s => [s.ext_id, s.name])), bySent = new Map(own.map(s => [(loads(s.synced) as Dict).name, s.name]));
  for (const r of st.records as Dict[]) if (r.sprint) r.sprint = (typeof r.sprint_id === "string" ? byId.get(r.sprint_id) : bySent.get(r.sprint)) ?? r.sprint;
  return st;
}

/** Pull one scope now and cache the result or the error.
 *
 * One pull per (kind, scope) runs at a time, and a manual one waits CFG.sync_gap seconds after the last.
 * Returns "done", "running" (another pull is under way) or "recent" (a manual sync just ran). */
export async function intPull(kind: string, scope: string, manual = false): Promise<"done" | "running" | "recent"> {
  const key = JSON.stringify([kind, scope]);
  if (INT_RUNNING.has(key)) return "running";
  if (manual && now() - (INT_MANUAL.get(key) ?? 0) < CFG.sync_gap) return "recent";
  INT_RUNNING.add(key);
  if (manual) INT_MANUAL.set(key, now());
  let err: string | null = null;
  try {
    const r = intRow(db(), kind);
    let recs: unknown[] | null = null, warn: unknown[] = [];
    const p = INT_KINDS.get(kind)!;
    if (!r || !r.enabled) err = `${p.label} is turned off in Settings > Integrations`;
    else {
      const cfg = intCfg(r);
      cfg._deadline = now() + CFG.pull_timeout;
      try {
        ({ records: recs, warnings: warn = [] } = await p.pull(cfg, scope));
      } catch (e) {
        if (e instanceof IntError) err = e.message;
        else { // a malformed reply: cache a plain message, log only its type
          process.stderr.write(`integration ${kind}: unexpected reply (${(e as Error)?.constructor?.name ?? "Error"})\n`);
          err = `${p.label} sent a reply the server could not read`;
        }
      }
    }
    const at = now();
    tx(con => {
      if (recs !== null) {
        con.query("INSERT OR REPLACE INTO int_pulls(int_id,scope,ts,records,error,error_ts,warnings) VALUES(?,?,?,?,NULL,NULL,?)")
          .run(kind, scope, at, dumps(recs, { compact: true }), warn.length ? dumps(warn, { compact: true }) : null);
      } else if (!con.query("UPDATE int_pulls SET error=?,error_ts=? WHERE int_id=? AND scope=?").run(err, at, kind, scope).changes) {
        con.query("INSERT INTO int_pulls(int_id,scope,error,error_ts) VALUES(?,?,?,?)").run(kind, scope, err, at);
      }
    });
  } finally {
    INT_RUNNING.delete(key);
  }
  if (err) throw new IntError(err);
  return "done";
}

/** kind -> the scopes open plans follow, at most INT_SCOPES each (the rest are never pulled).
 *
 * First come, first served: a scope keeps its slot (int_follow) while any plan links it, and a scope
 * first linked past the cap gets none until another is dropped by every plan. */
export function intLinks(con: Database): Map<string, string[]> {
  const out = new Map<string, Set<string>>();
  for (const r of con.query("SELECT data FROM plans WHERE archived=0 AND scenario_of IS NULL").all() as { data: string }[]) {
    let s: unknown;
    try {
      const d = loads(r.data);
      if (!isDict(d)) throw new TypeError("plan is not an object");
      s = d.sync;
    } catch (e) {
      if (e instanceof SyntaxError) continue;
      throw e;
    }
    if (isDict(s) && typeof s.int === "string" && INT_KINDS.has(s.int) && typeof s.scope === "string" && strip(s.scope)) {
      if (!out.has(s.int)) out.set(s.int, new Set());
      out.get(s.int)!.add(s.scope);
    }
  }
  const have = new Map<string, string[]>();
  for (const f of con.query("SELECT int_id,scope FROM int_follow ORDER BY first_ts, scope").all() as { int_id: string; scope: string }[]) {
    if (out.get(f.int_id)?.has(f.scope)) {
      if (!have.has(f.int_id)) have.set(f.int_id, []);
      have.get(f.int_id)!.push(f.scope);
    } else con.query("DELETE FROM int_follow WHERE int_id=? AND scope=?").run(f.int_id, f.scope);
  }
  const at = now();
  for (const [k, ss] of out) {
    if (!have.has(k)) have.set(k, []);
    const got = have.get(k)!;
    for (const s of [...ss].filter(s => !got.includes(s)).sort()) {
      if (got.length >= INT_SCOPES) break;
      con.query("INSERT INTO int_follow(int_id,scope,first_ts) VALUES(?,?,?)").run(k, s, at);
      got.push(s);
    }
  }
  return new Map([...have].filter(([, v]) => v.length));
}

/** Drop cached pulls no open plan follows any more. */
export function intPrune(con: Database, links: Map<string, string[]>): void {
  const keep = new Set([...links].flatMap(([k, ss]) => ss.map(s => JSON.stringify([k, s]))));
  for (const r of con.query("SELECT int_id,scope FROM int_pulls").all() as { int_id: string; scope: string }[]) {
    if (!keep.has(JSON.stringify([r.int_id, r.scope]))) con.query("DELETE FROM int_pulls WHERE int_id=? AND scope=?").run(r.int_id, r.scope);
  }
}

/** Background pull for every provider whose interval has passed, for each scope a plan links to. */
async function pollOnce(at = now()): Promise<void> {
  let links = new Map<string, string[]>();
  const due = tx(con => {
    const d = (con.query("SELECT id,interval FROM integrations WHERE enabled=1 AND interval>0").all() as { id: string; interval: number }[])
      .filter(r => INT_KINDS.has(r.id) && at - (INT_POLLED.get(r.id) ?? 0) >= r.interval * 60).map(r => r.id);
    if (d.length) {
      links = intLinks(con);
      intPrune(con, links);
    }
    return d;
  });
  for (const kind of due) {
    INT_POLLED.set(kind, at);
    if (kind === "jira") await syncAllTeams();
    if (kind === "gitlab") await syncAllIterations();
    for (const scope of links.get(kind) ?? []) {
      try { // one failing scope must not stop the others
        await intPull(kind, scope);
      } catch (e) {
        process.stderr.write(`integration ${kind}: ${e instanceof IntError ? e.message : (e as Error)?.constructor?.name}\n`);
      }
    }
  }
}

export async function pollLoop(): Promise<void> {
  for (;;) {
    await Bun.sleep(20_000);
    try {
      await pollOnce();
    } catch (e) { // a failed poll must never stop the server
      process.stderr.write(`integration poll failed: ${String(e)}\n`);
    }
  }
}

export { INT_SCOPES };
