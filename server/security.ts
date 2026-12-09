// Who may talk to the server: the CSP, the Host and Origin checks, and the admin token with its lockout.
import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { CFG, WRITE_METHODS } from "./config";
import { hostname, strftime, strip, urlparse, BadValue } from "./compat";

/** CSP for the page; hashes index.html's inline scripts (the theme-before-paint one) so they still run. */
export function inlineScriptCsp(html: string | null): string {
  const hashes = [...(html ?? "").matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(m => `'sha256-${createHash("sha256").update(m[1]!, "utf8").digest("base64")}'`);
  // Inline style attributes are used throughout the page, so styles stay 'unsafe-inline'.
  return (`default-src 'self'; script-src 'self' ${hashes.join(" ")}; style-src 'self' 'unsafe-inline'; `
    + "img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; "
    + "form-action 'none'; frame-ancestors 'none'").replaceAll("  ", " ");
}

let cspPage: Uint8Array | null = null;
/** Re-hash when the served page differs from the last one hashed (a dev rebuild); the embedded page never changes. */
export function refreshCsp(page: Uint8Array): void {
  if (cspPage && Buffer.compare(cspPage, page) === 0) return;
  cspPage = page;
  CFG.csp = inlineScriptCsp(new TextDecoder().decode(page));
}

/** ipaddress.ip_address(name) succeeds: IPv4 in dotted quads, IPv6 with an optional %scope. */
const ipLiteral = (name: string) => isIP(name) !== 0;

function isLoopback(name: string): boolean {
  const v = isIP(name);
  if (v === 4) return name.startsWith("127.");
  if (v !== 6) return false;
  const bare = name.split("%")[0]!;
  // ::1 written any way: every group zero but a final 1.
  const [l, r = ""] = bare.split("::");
  const groups = bare.includes("::") ? [...(l ? l.split(":") : []), ...(r ? r.split(":") : [])] : bare.split(":");
  if (groups.some(g => g.includes("."))) {
    // ::ffff:127.0.0.1: the mapped IPv4 address decides, so local clients over IPv6 count as local.
    const pre = groups.slice(0, -1);
    return pre.at(-1)?.toLowerCase() === "ffff" && pre.slice(0, -1).every(g => parseInt(g, 16) === 0)
      && groups.at(-1)!.startsWith("127.");
  }
  return groups.length > 0 && parseInt(groups[groups.length - 1]!, 16) === 1 && groups.slice(0, -1).every(g => parseInt(g, 16) === 0);
}

/** A host name this server answers to. DNS rebinding needs a DNS name, so IP literals are always fine. */
export const nameOk = (name: string | null) => !!name && (name === "localhost" || ipLiteral(name) || CFG.allowed.has(name));

/** A write's Origin: the page this server served (exact Host match), an allowed name, or this machine. Not any IP,
 * as for Host: a page on another address is another site. */
export function originOk(origin: string, host: string | null): boolean {
  const o = urlparse(origin);
  if (host !== null && o.netloc.toLowerCase() === strip(host).toLowerCase()) return true;
  const name = hostname(o.netloc);
  if (!name) return false;
  if (name === "localhost" || CFG.allowed.has(name)) return true;
  return isLoopback(name);
}

/** email.message's get_content_type(): the media type in lower case, text/plain when missing or malformed. */
function contentTypeOf(v: string | null): string {
  if (v === null) return "text/plain";
  const t = strip(v.split(";")[0]!).toLowerCase();
  return t.split("/").length === 2 ? t : "text/plain";
}

/** [code, message] when the request must be refused before anything is read. */
export function blocked(method: string, h: Headers): [number, string] | null {
  const host = h.get("host");
  // A Host we don't answer to is a DNS-rebinding page reaching us under its own name.
  try {
    if (host !== null && !CFG.any_host && !nameOk(hostname(urlparse("//" + strip(host)).netloc))) return [403, "Host not allowed"];
    if (WRITE_METHODS.includes(method)) {
      const origin = h.get("origin");
      if (origin !== null && (strip(origin) === "null" || !originOk(strip(origin), host))) return [403, "Cross-site request refused"];
    }
  } catch (e) {
    if (e instanceof BadValue) return [403, "Host not allowed"]; // urlparse refuses malformed bracketed hosts
    throw e;
  }
  if (WRITE_METHODS.includes(method) && contentTypeOf(h.get("content-type")) !== "application/json") {
    return [415, "Send Content-Type: application/json"];
  }
  return null;
}

// ------------------------------------------------------------------ admin token

const ADMIN_TRIES = 10;          // distinct wrong admin tokens one client may send per window
export const ADMIN_WINDOW = 15 * 60;    // seconds; after ADMIN_TRIES the client is locked out until the window ends
// client address -> [time of its first failure, {sha256 of each wrong token}]
const ADMIN_FAILS = new Map<string, [number, Set<string>]>();

/** "ok", "wrong" or "locked" for the admin token a client sent. Only distinct wrong tokens count, so a tab
 * re-sending one stale token doesn't lock its admin out; guessing needs new ones. */
export function adminCheck(client: string, got: string, at = Date.now() / 1000): "ok" | "wrong" | "locked" {
  const t = CFG.admin_token;
  if (!t || !got) return "wrong";
  let f = ADMIN_FAILS.get(client);
  if (f && at - f[0] >= ADMIN_WINDOW) ADMIN_FAILS.delete(client);
  else if (f && f[1].size >= ADMIN_TRIES) return "locked";
  const a = Buffer.from(got, "utf8"), b = Buffer.from(t, "utf8");
  if (a.length === b.length && timingSafeEqual(a, b)) {
    ADMIN_FAILS.delete(client);
    return "ok";
  }
  const h = createHash("sha256").update(got, "utf8").digest("hex");
  if (ADMIN_FAILS.size > 10000) {
    for (const [k, v] of ADMIN_FAILS) if (at - v[0] >= ADMIN_WINDOW) ADMIN_FAILS.delete(k);
  }
  f = ADMIN_FAILS.get(client);
  if (!f) ADMIN_FAILS.set(client, (f = [at, new Set()]));
  if (f[1].has(h)) return "wrong";
  f[1].add(h);
  const n = f[1].size;
  process.stderr.write(`${strftime("%H:%M:%S")} wrong integrations admin token from ${client} (${n} of ${ADMIN_TRIES})\n`);
  if (n >= ADMIN_TRIES) {
    process.stderr.write(`${strftime("%H:%M:%S")} ${client} locked out of the admin token for ${ADMIN_WINDOW / 60} minutes\n`);
  }
  return "wrong";
}

/** For tests: forget every failure. */
export const adminReset = () => ADMIN_FAILS.clear();

// ------------------------------------------------------------------ sign-in throttle (#395)

// key ("ip:…" or "login:…") -> [time of its first failure in the window, failures since]
const FAILS = new Map<string, [number, number]>();

/** Has any of these [key, most failures allowed] pairs used up its tries in the last ADMIN_WINDOW seconds? */
export function limited(keys: [string, number][], at = Date.now() / 1000): boolean {
  return keys.some(([k, max]) => {
    const f = FAILS.get(k);
    if (f && at - f[0] >= ADMIN_WINDOW) FAILS.delete(k);
    else if (f && f[1] >= max) return true;
    return false;
  });
}

/** Count a failure against each key. */
export function noteFail(keys: [string, number][], at = Date.now() / 1000): void {
  if (FAILS.size > 10000) {
    for (const [k, v] of FAILS) if (at - v[0] >= ADMIN_WINDOW) FAILS.delete(k);
  }
  for (const [k] of keys) {
    const f = FAILS.get(k);
    if (f) f[1]++;
    else FAILS.set(k, [at, 1]);
  }
}

/** A success forgets the failures of this key (the account's, not the address's). */
export const clearFails = (key: string) => FAILS.delete(key);

/** Take back one counted try (it turned out right), for keys counted before the check. */
export function forgive(keys: [string, number][]): void {
  for (const [k] of keys) { const f = FAILS.get(k); if (f && --f[1] <= 0) FAILS.delete(k) }
}
