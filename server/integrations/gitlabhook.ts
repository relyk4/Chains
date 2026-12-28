// GitLab webhooks (#541): GitLab calls Chains when an issue, merge request or milestone changes, and the plans that
// follow that project are pulled early instead of at the next background poll. The payload is only a trigger: its
// project or group path picks the followed scopes, and the pull itself is the normal one (allow-list, token,
// int_pulls). Nothing from the payload is stored, echoed or fetched.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { CFG } from "../config";
import { secretToken, setSecretToken, tx } from "../db";
import { BadValue, isDict, loads, type Dict } from "../compat";
import { refScope } from "./common";
import { intRow } from "./registry";
import { intLinks, intPull } from "./sync";

const SECRET = "gitlab_hook";        // its key in the secrets file, beside the integrations' tokens
const HOOK_MAX = 2 * 1024 * 1024;    // bytes; GitLab's issue and merge request events are far smaller
const HOOK_MIN = 16;                 // characters a hook token needs, so it can't be guessed
const DEBOUNCE = 2000;               // ms: a burst of events for one scope becomes one pull after the last quiet gap
const BURST = 20, REFILL = 1;        // calls that proved the token: 20 at once, then one a second, for the whole server
const REPLAY = 5 * 60;               // seconds a signed call's timestamp may be off
const READ_MS = 10_000;              // ms an unverified body may take to arrive
const READS = 4;                     // signed bodies read at once; calls that proved the plain token never wait for one
const TRIES = 10, WINDOW = 60;       // failed or signature-only calls one address may make per WINDOW seconds
const FAILS_MAX = 10_000;            // addresses tracked at once; past it, new addresses wait
const SCOPES_MS = 5000;              // ms the followed scopes are cached between calls

let bucket = BURST, filled = Date.now(), reading = 0, swept = 0;
let scopesAt = 0, scopesNow: string[] = [];
const PENDING = new Map<string, Timer>();   // scope -> its scheduled pull
const LAST = new Map<string, number>();     // scope -> ms of its last hook-triggered pull
const FAILS = new Map<string, [number, number]>();  // address -> [start of its window, calls counted]

export const hasHook = () => !!secretToken(SECRET);

/** PUT /api/integrations/gitlab's hook_token: a string sets it, "" clears it. Returns whether it changed. */
export function putHookToken(b: Dict): boolean {
  if (!Object.hasOwn(b, "hook_token")) return false;
  const v = typeof b.hook_token === "string" ? b.hook_token.trim() : "";
  if (v && v.length < HOOK_MIN) throw new BadValue(`The webhook token must be at least ${HOOK_MIN} characters`, "hook_token");
  const changed = v !== secretToken(SECRET);
  setSecretToken(SECRET, v);
  return changed;
}

/** Constant time whatever the lengths: both sides are hashed to 32 bytes first. */
const same = (a: string | Uint8Array, b: string | Uint8Array) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

function take(): boolean {
  const at = Date.now();
  bucket = Math.min(BURST, bucket + (at - filled) / 1000 * REFILL);
  filled = at;
  if (bucket < 1) return false;
  bucket -= 1;
  return true;
}

/** The key an address is counted under: IPv6 by its /64, since one host may hold a whole one. */
function keyOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.split("::");
  const h = head ? head.split(":") : [], t = tail ? tail.split(":") : [];
  const all = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  return all.slice(0, 4).map(s => s.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** Count an unverified call from this address; null once it has used up its window (or too many addresses are
 * tracked), else the key, to give the try back with forgive() if the call proves right. */
function tryFrom(ip: string): string | null {
  const at = Date.now() / 1000, k = keyOf(ip);
  if (FAILS.size >= FAILS_MAX && at - swept >= 1) {
    swept = at;
    for (const [key, v] of FAILS) if (at - v[0] >= WINDOW) FAILS.delete(key);
  }
  let f = FAILS.get(k);
  if (!f || at - f[0] >= WINDOW) {
    if (!f && FAILS.size >= FAILS_MAX) return null;
    FAILS.set(k, (f = [at, 0]));
  }
  return ++f[1] <= TRIES ? k : null;
}

function forgive(k: string): void {
  const f = FAILS.get(k);
  if (f && --f[1] <= 0) FAILS.delete(k);
}

const fresh = (ts: string | null) => !!ts && /^\d{1,12}$/.test(ts) && Math.abs(Date.now() / 1000 - Number(ts)) <= REPLAY;

/** Standard Webhooks, as GitLab 19 signs: base64 HMAC-SHA256 of "id.timestamp.body", the key a whsec_ secret's
 * base64 bytes when they are a real key (24 or more), or the token's own bytes otherwise. */
function signed(h: Headers, raw: Uint8Array, tok: string): boolean {
  const id = h.get("webhook-id"), ts = h.get("webhook-timestamp"), sigs = h.get("webhook-signature");
  if (!id || !sigs || !fresh(ts)) return false;
  const dec = tok.startsWith("whsec_") ? Buffer.from(tok.slice(6), "base64") : null;
  const key = dec && dec.length >= 24 ? dec : Buffer.from(tok, "utf8");
  const want = createHmac("sha256", key).update(`${id}.${ts}.`).update(raw).digest("base64");
  // Every candidate is compared, so the time taken doesn't say which one matched.
  return sigs.split(" ").reduce((ok, s) => s.startsWith("v1,") && same(s.slice(3), want) || ok, false);
}

/** The body; "big" once it passes the cap (counted as it arrives, so a chunked body is never held whole), "slow"
 * when it doesn't arrive within READ_MS. Returns only once the read has stopped. */
async function capped(req: Request): Promise<Uint8Array | "big" | "slow"> {
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0, late = false;
  const timer = setTimeout(() => {
    late = true;
    // A stream that already ended may refuse the cancel; the read loop below sees late either way and answers "slow".
    reader.cancel().catch(() => undefined);
  }, READ_MS);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (late) return "slow";
      if (done) break;
      size += value.byteLength;
      if (size > HOOK_MAX) { await reader.cancel(); return "big" }
      parts.push(value);
    }
  } catch (e) {
    if (late) return "slow";
    throw e;
  } finally {
    clearTimeout(timer);
  }
  const raw = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { raw.set(part, at); at += part.byteLength }
  return raw;
}

/** The lower-cased project and group paths an event names. */
function paths(b: unknown): { projects: string[]; groups: string[] } {
  const pick = (o: unknown, k: string) => isDict(o) && typeof o[k] === "string" ? [o[k].toLowerCase()] : [];
  return isDict(b) ? { projects: pick(b.project, "path_with_namespace"), groups: [...pick(b.group, "full_path"), ...pick(b.group, "group_path")] }
    : { projects: [], groups: [] };
}

/** Pull a scope after the debounce, and at least sync_gap seconds after its last hook-triggered pull; calls while
 * one is scheduled join it, so a burst ends in one trailing pull. */
function schedule(scope: string): void {
  if (PENDING.has(scope)) return;
  const wait = Math.max(DEBOUNCE, (LAST.get(scope) ?? 0) + CFG.sync_gap * 1000 - Date.now());
  PENDING.set(scope, setTimeout(() => {
    PENDING.delete(scope);
    LAST.set(scope, Date.now());
    intPull("gitlab", scope).then(r => { if (r === "running") schedule(scope) })
      // A failed pull is cached in int_pulls for the plans to show, as a background poll's is; only its type is logged.
      .catch((e: unknown) => process.stderr.write(`gitlab hook: pull failed (${(e as Error)?.constructor?.name ?? "Error"})\n`));
  }, wait));
}

/** The scopes plans follow on an enabled GitLab, cached for SCOPES_MS. */
function followed(): string[] {
  if (Date.now() - scopesAt > SCOPES_MS) {
    scopesNow = tx(con => {
      const r = intRow(con, "gitlab");
      return r && r.enabled ? intLinks(con).get("gitlab") ?? [] : [];
    });
    scopesAt = Date.now();
  }
  return scopesNow;
}

const SLOW: [number, string, boolean] = [429, "Too many webhook calls; try again shortly", false];

/** POST /api/integrations/gitlab/hook, answered without a sign-in. peer: the caller's address.
 * [status, error message or "" for 204, whether the body was read]. */
export async function gitlabHook(req: Request, peer: string): Promise<[number, string, boolean]> {
  const tok = secretToken(SECRET);
  if (!CFG.integrations || !tok) return [404, "Not found", false];
  if (Number(req.headers.get("content-length") ?? 0) > HOOK_MAX) return [413, "Request is too large", false];
  // The plain token needs no body, so a proved caller is checked first and has its own bucket: strangers' failed
  // calls are throttled per address and never use up GitLab's.
  const plain = req.headers.get("x-gitlab-token");
  let raw: Uint8Array | "big" | "slow", tried: string | null = null;
  if (plain !== null) {
    if (!same(plain, tok)) return tryFrom(peer) ? [401, "Wrong webhook token", false] : SLOW;
    if (!take()) return SLOW;
    raw = await capped(req);
  } else {
    tried = tryFrom(peer);
    if (!tried) return SLOW;
    if (!req.headers.get("webhook-signature")) return [401, "Missing webhook token", false];
    if (!fresh(req.headers.get("webhook-timestamp"))) return [401, "Wrong webhook signature", false];
    if (reading >= READS) return SLOW;
    reading++;
    try {
      raw = await capped(req);
    } finally {
      reading--;
    }
  }
  if (raw === "big") return [413, "Request is too large", false];
  if (raw === "slow") return [408, "The request took too long to arrive", false];
  if (tried) {
    if (!signed(req.headers, raw, tok)) return [401, "Wrong webhook signature", true];
    forgive(tried); // a signed GitLab is never throttled as a stranger
  }
  let b: unknown;
  try {
    b = loads(new TextDecoder().decode(raw));
  } catch (e) {
    if (e instanceof SyntaxError || e instanceof RangeError) return [400, "Body is not valid JSON", true];
    throw e;
  }
  const { projects, groups } = paths(b);
  if (!projects.length && !groups.length) return [204, "", true];
  for (const s of followed()) {
    let p: string;
    try {
      p = refScope(s, ["project", "group/project"])[0].toLowerCase();
    } catch {
      continue; // a plan's scope that doesn't parse is never pulled anyway
    }
    if (projects.includes(p) || groups.some(g => p.startsWith(g + "/"))) schedule(s);
  }
  return [204, "", true];
}
