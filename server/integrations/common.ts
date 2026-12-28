// Pieces every provider shares: the admin's allow-list, normalized issue records, git paths and keys.
import { D, get, isDict, or, str, strip, stripChars, truthy, W, WS, type Dict, type JsonVal } from "../compat";
import { IntError, type IntCfg } from "./http";
import { CFG } from "../config";
import { MAX_SP } from "../../shared/plan";

export const INT_MAX = 2000;   // issues per pull, so one huge scope can't fill the database
export const INT_PAGES = 40;   // pages per provider loop, whatever the replies say

/** Every page of a git provider's list (100 a page, page=1…), up to INT_PAGES pages: stops at a short page or once
 * INT_MAX kept entries are in. fetch(page) makes the call; bad is the error when a reply isn't a list. */
export async function pages(fetch: (page: number) => Promise<JsonVal>, bad: string, keep: (x: JsonVal) => boolean = () => true): Promise<JsonVal[]> {
  const out: JsonVal[] = [];
  for (let page = 1; page <= INT_PAGES; page++) {
    const got = or(await fetch(page), []);
    if (!Array.isArray(got)) throw new IntError(bad);
    out.push(...got.filter(keep));
    if (got.length < 100 || out.length >= INT_MAX) break;
  }
  return out;
}

/** The admin's allow-list for this integration: project keys (Jira) or owner/repo and group prefixes. */
export function allow(cfg: Dict): string[] {
  const v = cfg.allow;
  return (v ? String(v) : "").split(new RegExp(`[${WS},]+`)).filter(a => a);
}

/** The 429's text for a Sync now pressed again within CFG.sync_gap. */
export function recentSay(): string {
  const s = CFG.sync_gap;
  return `Synced moments ago. Try again in ${s === 30 ? "half a minute" : s < 60 ? `${s} ${s === 1 ? "second" : "seconds"}` : s < 90 ? "a minute" : `${Math.round(s / 60)} minutes`}.`;
}

export function needAllow(cfg: Dict, label: string): void {
  if (!allow(cfg).length) {
    throw new IntError(`No projects are allowed for ${label} yet. An admin sets them in Settings > Integrations.`);
  }
}

const DAY_RE = new RegExp(`^${D}{4}-${D}{2}-${D}{2}`, "u");

/** Story points as plans keep them (#538): halves, 0 to MAX_SP; null when the tracker sent none (GitLab Free has no
 * weight), which leaves the plan's own value alone. */
export function spOf(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(MAX_SP, Math.round(v * 2) / 2) : null;
}

export function day(v: unknown): string {
  const s = typeof v === "string" ? v : "";
  return DAY_RE.test(s) ? Array.from(s).slice(0, 10).join("") : "";
}

/** A GitLab iteration's name (#539): its title, or its dates when it has none (iterations in a cadence often don't). */
export function iterName(it: Dict): string {
  const title = typeof it.title === "string" ? it.title.trim() : "";
  return Array.from(title).slice(0, 80).join("") || `${day(it.start_date)} to ${day(it.due_date)}`;
}

export interface Rec {
  key: string; url: string; title: string; type: string; status: string; status_category: string; assignee: string;
  due: string; start: string; done: string; parent_key: string; blocks: string[]; labels: string[]; release: string;
  /** The sprint's name (#336), with a sprint field set, or GitLab's iteration; sprint_id: its id there as sprints.ext_id
   * keeps it, when known. */
  sprint: string; sprint_id?: string;
  /** The issue's description as plain text with light Markdown (#360); Jira only. */
  notes: string;
  /** Mapped Jira fields (#360) by plan field name: text, a number or a YYYY-MM-DD date; empty ones left out. */
  custom: Record<string, string | number>;
  /** Story points (#538): Jira's story points field, GitLab's weight; null when the issue has none. */
  sp: number | null;
}

/** A normalized issue: the one shape every provider returns and the page turns into import rows. */
export function rec(kw: Partial<Record<keyof Rec, JsonVal>>): Rec {
  return { key: "", url: "", title: "", type: "", status: "", status_category: "todo", assignee: "", due: "", start: "",
    done: "", parent_key: "", blocks: [], labels: [], release: "", sprint: "", notes: "", custom: {}, sp: null, ...kw };
}

export type StepResult = [field: string, ok: boolean, error: string];

/** Run one write and record (field, ok, error). A reply of the wrong shape fails only that field, so the
 * writes that did land still reach the change log. */
export async function step(out: StepResult[], label: string, field: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
    out.push([field, true, ""]);
  } catch (e) {
    if (e instanceof IntError) out.push([field, false, e.message]);
    else { // log only its type: the message could quote the reply
      process.stderr.write(`integration ${label}: unexpected reply (${(e as Error)?.constructor?.name ?? "Error"})\n`);
      out.push([field, false, `${label} sent a reply the server could not read`]);
    }
  }
}

// Stored patterns expect `$` to also matches before one trailing newline; the lookahead keeps that.
const SEG_RE = new RegExp(`^[${W}.\\-]{1,100}(?=\\n?$)`, "u");

/** A safe group/project path: word segments only, never "." or "..", and nothing URL-special. */
export function gitPath(p: string, what: [string, string]): string {
  const segs = stripChars(p, "/").split("/");
  if (segs.length < 2 || segs.some(s => !SEG_RE.test(s) || s === "." || s === "..")) {
    throw new IntError(`Enter a ${what[0]} path, like ${what[1]}, optionally followed by milestone:Title`);
  }
  return segs.join("/");
}

/** Whether an allow-list entry can match a path at all: an owner or group, or a path under one, of at most `max` segments. */
export function gitEntry(a: string, max = Infinity): boolean {
  const segs = stripChars(a, "/").split("/");
  return segs.length <= max && segs.every(s => SEG_RE.test(s) && s !== "." && s !== "..");
}

/** The first read of a project's own address: a 404 there means the path, not the base URL. */
export async function findProject<T>(label: string, what: string, path: string, read: Promise<T>): Promise<T> {
  try {
    return await read;
  } catch (e) {
    if (e instanceof IntError && e.status === 404) throw new IntError(`${label} has no ${what} ${path}, or its token can't see it. Check the path.`, 404);
    throw e;
  }
}

/** The path is one of the admin's allowed owner/repo entries, or inside an allowed group prefix. */
export function gitAllowed(cfg: Dict, path: string, label: string): string {
  needAllow(cfg, label);
  const low = path.toLowerCase();
  if (!allow(cfg).some(a => low === stripChars(a.toLowerCase(), "/") || low.startsWith(stripChars(a.toLowerCase(), "/") + "/"))) {
    throw new IntError(`${path} is not in the ${label === "GitHub" ? "repositories" : "projects"} an admin allowed for ${label}`);
  }
  return path;
}

const SCOPE_RE = new RegExp(`^([^${WS}]+)(?:[${WS}]+milestone:[${WS}]*(.+))?(?=\\n?$)`, "u");

/** Split "owner/repo milestone:Title" into [path, milestone or ""]. */
export function refScope(scope: string, what: [string, string]): [string, string] {
  const m = SCOPE_RE.exec(strip(scope));
  if (!m) throw new IntError(`Enter a ${what[0]} path, like ${what[1]}, optionally followed by milestone:Title`);
  return [gitPath(m[1]!, what), strip(m[2] ?? "")];
}

const REF_RE = new RegExp(`^([${W}.\\-]+(?:/[${W}.\\-]+)+)#(${D}{1,9})(?=\\n?$)`, "u");

/** "group/project#12" -> ["group/project", "12"], or null for anything else (".." segments included). */
export function refKey(key: unknown): [string, string] | null {
  const m = REF_RE.exec(typeof key === "string" ? key : key ? str(key) : "");
  if (!m || m[1]!.split("/").some(s => s === "." || s === "..")) return null;
  return [m[1]!, m[2]!];
}

/** An owner/repo#n key whose repository the admin allows now. */
export function gitKeyOk(cfg: Dict, key: string): boolean {
  const ref = refKey(key);
  try {
    return !!ref && !!gitAllowed(cfg, ref[0], "this tracker");
  } catch (e) {
    if (e instanceof IntError) return false;
    throw e;
  }
}

export function num(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v)) throw new IntError("The tracker sent an issue without a usable number");
  return v;
}

export function gitCat(state: unknown, labels: string[]): string {
  if (state === "closed") return "done";
  return labels.some(l => /progress|doing/i.test(l)) ? "doing" : "todo";
}

/** for x in v: lists, the characters of a string, the keys of a dict; anything else isn't iterable. */
export function iter(v: unknown): JsonVal[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") return Array.from(v);
  if (v !== null && typeof v === "object") return Object.keys(v);
  throw new TypeError("not iterable");
}


/** What a provider offers; registered in INT_KINDS. */
export interface Provider {
  kind: string;
  label: string;
  scope_hint: string;
  deployments: [string, string][];
  cloud_base: string | null;
  cloud_hosts: string[];
  fields: string[];
  hints: Record<string, string>;
  effective?(c: IntCfg): void;
  key_ok(cfg: IntCfg, key: string): boolean;
  /** Whether an entry of the admin's allow-list has the form hints.allow_say describes. */
  entry_ok(entry: string): boolean;
  owns(cfg: IntCfg): string[];
  test(cfg: IntCfg): Promise<string>;
  /** The records, and what the pull skipped (#360) to say in Live sync. */
  pull(cfg: IntCfg, scope: string): Promise<{ records: Rec[]; warnings?: string[] }>;
  push(cfg: IntCfg, ch: Dict): Promise<StepResult[]>;
  create(cfg: IntCfg, it: Dict): Promise<[string, string]>;
}

/** (x or {}).get(k, def): a falsy value reads as an empty dict, anything else must be one. */
export const og = (v: unknown, k: string, def: unknown = null): JsonVal => get(truthy(v) ? v : {}, k, def);

/** d[k]: KeyError (a TypeError here) when d isn't a dict or lacks k. */
export function at(d: unknown, k: string): JsonVal {
  if (!isDict(d) || !Object.hasOwn(d, k)) throw new TypeError(`KeyError: ${k}`);
  return d[k];
}

/** "%d" % v: numbers (and bools) truncate, anything else is a TypeError. */
export function pd(v: unknown): string {
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v !== "number") throw new TypeError("%d format: a real number is required");
  return String(Math.trunc(v));
}
