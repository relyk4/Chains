// Calendar sync (#358), the outside half: the admin's allowed calendar hosts, each person's secret iCal address and
// filters, and the fetch (on demand and every few hours, only with --integrations). The address is a secret: it lives
// in the secrets file (not planner.db, so not in backups), the page only ever gets it masked, and errors name the host,
// never the address. What the feed's events turn into is calimport.ts's job.
import type { Database } from "bun:sqlite";
import { CFG } from "../config";
import { secretCalendar, setSecretCalendar, tx } from "../db";
import { dayNum, isoDay, today } from "../../shared/dates";
import { applyCal, CAL_DEFAULTS, CAL_SOURCE, calRow, filtersOf, keywordList, type CalFilters } from "../calimport";
import { parseIcs, type IcsResult } from "../ics";
import { setting } from "../groups";
import { moduleOn } from "../modules";
import { isFile } from "../static";
import { now, BadValue, type Dict } from "../compat";
import { err, type Reply } from "../routes";
import type { Person } from "../access";
import { recentSay } from "./common";
import { httpText, IntError, webUrl, type IntCfg } from "./http";

const KEY = "calendar_sync";
/** Largest feed read: a busy calendar's year is well under this. */
const ICS_CAP = 5 * 1024 * 1024;
/** Days back and ahead a sync reads. */
const BACK = 30, AHEAD = 365;
/** Minutes between background syncs of one person's calendar. */
export const CAL_EVERY = 180;
const CTRL_RE = /[\x00-\x20\x7f]/;
const IP_RE = /^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$/;
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/;

interface CalAdmin { enabled: boolean; hosts: string[]; ca_file: string; allow_http: boolean }

function adminCfg(con: Database): CalAdmin {
  const v = setting(con, KEY);
  const c = v ? JSON.parse(v) as Partial<CalAdmin> : {};
  const hosts = Array.isArray(c.hosts) ? c.hosts.filter(h => typeof h === "string") : [];
  // Settings saved before the switch (#398) have no `enabled`: sync was on exactly when hosts were listed.
  return { enabled: typeof c.enabled === "boolean" ? c.enabled : hosts.length > 0, hosts, ca_file: typeof c.ca_file === "string" ? c.ca_file : "", allow_http: c.allow_http === true };
}

/** The calendar part of GET /api/integrations. */
export const calAdminPublic = (con: Database): Dict => ({ ...adminCfg(con) });

/** PUT /api/integrations/calendar {enabled, hosts, ca_file, allow_http}: the admin's settings (the caller checked the token). */
export function putCalAdmin(con: Database, b: Dict): Dict {
  const old = adminCfg(con), next = { ...old };
  if (Object.hasOwn(b, "hosts")) {
    const raw = Array.isArray(b.hosts) ? b.hosts : typeof b.hosts === "string" ? b.hosts.split(/[\s,]+/) : null;
    if (!raw) throw new BadValue("hosts must be a list of host names");
    const hosts = [...new Set(raw.map(h => (typeof h === "string" ? h.trim().toLowerCase().replace(/\.$/, "") : "")).filter(h => h))];
    const bad = hosts.find(h => !HOST_RE.test(h));
    if (bad !== undefined) throw new BadValue(`"${bad.slice(0, 80)}" isn't a host name, like calendar.google.com`, "hosts");
    if (hosts.length > 50) throw new BadValue("At most 50 calendar hosts", "hosts");
    next.hosts = hosts;
  }
  if (Object.hasOwn(b, "ca_file")) {
    const f = typeof b.ca_file === "string" ? b.ca_file.trim() : "";
    if (f && !isFile(f)) throw new BadValue("No CA bundle at that path on the server", "ca_file");
    next.ca_file = f;
  }
  if (Object.hasOwn(b, "allow_http")) next.allow_http = b.allow_http === true;
  // Without `enabled`, the hosts decide as they did before the switch: listing the first turns sync on, none turns it off.
  if (Object.hasOwn(b, "enabled")) next.enabled = b.enabled === true;
  else if (!next.hosts.length || !old.hosts.length) next.enabled = next.hosts.length > 0;
  if (next.enabled && !next.hosts.length) throw new BadValue("List at least one calendar host to turn calendar sync on", "hosts");
  // An IP address skips the name an admin can read and check; it's for test setups, like plain http.
  const ip = next.hosts.find(h => IP_RE.test(h));
  if (ip !== undefined && !next.allow_http) throw new BadValue(`${ip} is an IP address; list calendar hosts by name (IP addresses only with plain http allowed, in a test setup)`, "hosts");
  con.query("INSERT INTO team_settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, rev=rev+1").run(KEY, JSON.stringify(next));
  return calAdminPublic(con);
}

/** Why `url` can't be used under `a`, or "" when it can. */
function urlProblem(url: string, a: CalAdmin): string {
  if (!a.hosts.length) return "Calendar sync is off: the server's admin hasn't allowed any calendar hosts yet (Settings > Integrations)";
  if (!a.enabled) return "Calendar sync is off on this server: the server's admin can turn it on in Settings > Integrations";
  // webUrl is the parser fetch() uses: a backslash, user name or password can't make it check one host and call another.
  const u = webUrl(url);
  if (!u || !(u.protocol === "https:" || a.allow_http)) return "Paste your calendar's secret address, starting with https://";
  const host = u.hostname.replace(/\.$/, ""), net = u.port ? `${host}:${u.port}` : host;
  if (!a.hosts.some(h => h === host || h === net || host.endsWith("." + h))) {
    return `Calendars from ${host} aren't allowed on this server. Allowed: ${a.hosts.join(", ")}. Ask the server's admin to add it.`;
  }
  return "";
}

/** The address with everything after the host hidden. */
function masked(url: string): string {
  const u = webUrl(url);
  return u ? `${u.protocol}//${u.host}/…` : "";
}

/** What the page shows in the person's Calendar sync dialog. */
function personState(con: Database, me: Person): Dict {
  const r = calRow(con, me.id), url = secretCalendar(me.id), a = adminCfg(con);
  const count = (con.query("SELECT COUNT(*) n FROM ooo WHERE person_id=? AND source=?").get(me.id, CAL_SOURCE) as { n: number }).n;
  return {
    enabled: a.enabled, hosts: a.hosts, has_url: !!url, url: url ? masked(url) : "", filters: filtersOf(r), defaults: CAL_DEFAULTS,
    ts: r?.ts ?? null, error: r?.error ?? null, error_ts: r?.error_ts ?? null,
    warnings: r?.warnings ? JSON.parse(r.warnings) as string[] : [], imported: count,
    every: CAL_EVERY,
  };
}

/** The filters from a PUT body, on top of the stored ones. */
function filtersFrom(b: unknown, was: CalFilters): CalFilters {
  if (b === undefined) return was;
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new BadValue("filters must be an object");
  const f = { ...was }, o = b as Dict;
  if (Object.hasOwn(o, "keywords")) {
    if (typeof o.keywords !== "string") throw new BadValue("keywords must be text, separated by commas");
    if (o.keywords.length > 500) throw new BadValue("Keywords can be at most 500 characters");
    f.keywords = keywordList(o.keywords).join(", ");
  }
  for (const k of ["all_day_only", "include_free"] as const) {
    if (Object.hasOwn(o, k)) {
      if (typeof o[k] !== "boolean") throw new BadValue(`${k} must be true or false`);
      f[k] = o[k];
    }
  }
  return f;
}

function savePerson(con: Database, me: Person, b: Dict): Reply {
  const r = calRow(con, me.id), filters = filtersFrom(b.filters, filtersOf(r));
  let url: string | null = null;
  if (b.clear_url === true) url = "";
  else if (b.url !== undefined && b.url !== null && b.url !== "") {
    if (typeof b.url !== "string" || b.url.length > 2000) return err(400, "Paste your calendar's secret address, starting with https://");
    const u = b.url.trim();
    if (CTRL_RE.test(u)) return err(400, "The address can't contain spaces or line breaks");
    const why = urlProblem(u, adminCfg(con));
    if (why) return err(400, why);
    url = u;
  }
  const moved = url !== null && url !== secretCalendar(me.id);
  con.query("INSERT INTO cal_feeds(person_id, filters) VALUES (?, ?) ON CONFLICT(person_id) DO UPDATE SET filters=excluded.filters").run(me.id, JSON.stringify(filters));
  // A new or removed address drops what the old one brought in; the next sync fills it again.
  if (moved) con.query("UPDATE cal_feeds SET events=NULL, ts=NULL, error=NULL, error_ts=NULL, warnings=NULL WHERE person_id=?").run(me.id);
  applyCal(con, me.id);
  // Last, after the database work, so a failed save leaves the old address in place.
  if (moved) {
    setSecretCalendar(me.id, url!);
    // An address corrected after a failed try may sync at once; any other change waits, so changing it is no way round the gap.
    if (r?.error) MANUAL.delete(me.id);
  }
  return [personState(con, me), 200];
}

const RUNNING = new Set<number>(), MANUAL = new Map<number, number>();

/** Fetch and apply one person's calendar now. Throws IntError with a message safe to show. */
async function syncPerson(person: number, manual: boolean): Promise<"done" | "running" | "recent"> {
  if (RUNNING.has(person)) return "running";
  if (manual && now() - (MANUAL.get(person) ?? 0) < CFG.sync_gap) return "recent";
  RUNNING.add(person);
  if (manual) MANUAL.set(person, now());
  let error: string | null = null;
  try {
    const url = secretCalendar(person), a = tx(adminCfg);
    const host = webUrl(url)?.hostname ?? "";
    const why = url ? urlProblem(url, a) : "Paste your calendar's secret address first";
    let parsed: IcsResult | null = null;
    if (why) error = why;
    else {
      const cfg: IntCfg = { allow_http: a.allow_http, ca_file: a.ca_file, _deadline: now() + Math.min(CFG.pull_timeout, 60) };
      try {
        const text = await httpText(cfg, url, ICS_CAP, "text/calendar, text/plain;q=0.5");
        const day = dayNum(today(CFG.timezone))!;
        try {
          parsed = parseIcs(text, { tz: CFG.timezone, from: isoDay(day - BACK), to: isoDay(day + AHEAD) });
        } catch {
          error = `${host} didn't send a calendar (.ics). Check the address is the calendar's secret iCal address.`;
        }
      } catch (e) {
        if (!(e instanceof IntError)) throw e;
        error = e.message;
      }
    }
    const at = now();
    tx(con => {
      if (!con.query("SELECT 1 FROM people WHERE id=?").get(person)) return; // deleted meanwhile
      // The address changed or went while this fetch ran: what it got belongs to the old one, so it is dropped.
      if (secretCalendar(person) !== url) { error = null; return }
      con.query("INSERT INTO cal_feeds(person_id) VALUES (?) ON CONFLICT(person_id) DO NOTHING").run(person);
      if (parsed) {
        con.query("UPDATE cal_feeds SET events=?, ts=?, error=NULL, error_ts=NULL, warnings=? WHERE person_id=?")
          .run(JSON.stringify(parsed.events), at, parsed.warnings.length ? JSON.stringify(parsed.warnings) : null, person);
        applyCal(con, person);
      } else con.query("UPDATE cal_feeds SET error=?, error_ts=? WHERE person_id=?").run(error, at, person);
    });
  } finally {
    RUNNING.delete(person);
  }
  if (error) throw new IntError(error);
  return "done";
}

/** /api/integrations/calendar/me and …/me/sync. The caller has checked integrations are on. */
export async function routeCalendar(method: string, p: string[], b: Dict, me: Person | null): Promise<Reply> {
  if (!me) return err(404, "Calendar sync needs a sign-in proxy (--trust-user-header)");
  if (!tx(con => moduleOn(con, "calendar"))) return err(404, "Unknown endpoint");
  if (p.length === 3 && method === "GET") return [tx(con => personState(con, me)), 200];
  if (p.length === 3 && method === "PUT") return tx(con => savePerson(con, me, b));
  if (p.length === 4 && p[3] === "sync" && method === "POST") {
    let how: string;
    try {
      how = await syncPerson(me.id, true);
    } catch (e) {
      if (!(e instanceof IntError)) throw e;
      return [{ ...tx(con => personState(con, me)), error: e.message }, 502];
    }
    const st = tx(con => personState(con, me));
    if (how === "running") return [{ ...st, running: true }, 202];
    if (how === "recent") return [{ ...st, error: recentSay() }, 429];
    return [st, 200];
  }
  return err(404, "Unknown endpoint");
}

/** Background sync: every few minutes, each calendar not synced (or tried) in the last CAL_EVERY minutes. */
async function calOnce(): Promise<void> {
  const due = tx(con => {
    if (!moduleOn(con, "calendar") || !adminCfg(con).enabled) return [];
    const at = now() - CAL_EVERY * 60;
    return (con.query("SELECT id FROM people").all() as { id: number }[]).map(r => r.id)
      .filter(id => secretCalendar(id))
      .filter(id => { const r = calRow(con, id); return Math.max(r?.ts ?? 0, r?.error_ts ?? 0) <= at });
  });
  for (const id of due) {
    try { // one failing calendar must not stop the others
      await syncPerson(id, false);
    } catch (e) {
      if (!(e instanceof IntError)) process.stderr.write(`calendar sync failed (${(e as Error)?.constructor?.name ?? "Error"})\n`);
    }
  }
}

export async function calLoop(): Promise<void> {
  for (;;) {
    await Bun.sleep(5 * 60_000);
    try {
      await calOnce();
    } catch (e) { // a failed round must never stop the server
      process.stderr.write(`calendar sync round failed: ${(e as Error)?.constructor?.name ?? "Error"}\n`);
    }
  }
}
