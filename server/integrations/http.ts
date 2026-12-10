// The one place the server calls out: a provider request with its guards (integrations on, https unless
// allowed, TLS checked against the system or an admin's CA bundle, same-host redirects only, a deadline for the
// whole sync, a size cap) and its error wording, which never quotes the token.
import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { CFG, VERSION } from "../config";
import { dumps, now, str as pyText, type Dict, type JsonVal } from "../compat";

/** A provider call failed; the message is safe to show (it never holds the token). */
/** A failed outside call, said for people; `status` is the HTTP status when the tracker answered one (0 otherwise). */
export class IntError extends Error {
  constructor(message: string, readonly status = 0) { super(message); }
}

const INT_BODY = 20 * 1024 * 1024; // largest provider reply read

/** Settings a provider call uses: the stored ones, the token and, during a sync, its deadline. */
export type IntCfg = Dict & { _deadline?: number };

/** A short message from a provider's error body (Jira errorMessages/errors, GitHub/GitLab message). */
function errText(raw: string): string {
  let j: unknown;
  try {
    j = JSON.parse(raw);
  } catch {
    return raw.replace(/[\t\n\x0b\x0c\r\x1c-\x1f \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/g, " ").slice(0, 200);
  }
  if (j !== null && typeof j === "object" && !Array.isArray(j)) {
    const d = j as Dict;
    const parts: string[] = [];
    const em = d.errorMessages;
    if (em) parts.push(...(Array.isArray(em) ? em.map(x => pyText(x)) : typeof em === "string" ? [...em] : Object.keys(em)));
    for (const k of ["errors", "message", "error"]) {
      const v = d[k];
      if (v !== null && typeof v === "object" && !Array.isArray(v)) parts.push(...Object.entries(v).map(([a, b]) => `${a}: ${pyText(b)}`));
      else if (Array.isArray(v)) parts.push(...v.map(x => pyText(x)));
      else if (v) parts.push(pyText(v));
    }
    if (parts.length) return parts.join("; ").slice(0, 300);
  }
  return pyText(j).slice(0, 200);
}

const DEADLINE = (host: string) => `${host} took longer than the server allows for one sync`;

// The OS's own wording for connection failures, as admins have seen it (strerror only: never the request).
const STRERROR: Record<string, string> = {
  ECONNREFUSED: "Connection refused",
  ECONNRESET: "Connection reset by peer",
  EHOSTUNREACH: "No route to host",
  ENETUNREACH: "Network is unreachable",
  ENOTFOUND: process.platform === "darwin" ? "nodename nor servname provided, or not known" : "Name or service not known",
  EAI_AGAIN: "Temporary failure in name resolution",
  EADDRNOTAVAIL: "Cannot assign requested address",
  EPIPE: "Broken pipe",
};

/** The CA bundle as PEM text, refused the way ssl.create_default_context(cafile=…) refused an unreadable one. */
function caBundle(path: string): string {
  const pem = readFileSync(path, "utf-8");
  const certs = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
  if (!certs) throw new Error("no certificates");
  for (const c of certs) new X509Certificate(c);
  return pem;
}

class Timeout extends Error {}

/** fetch with a deadline that covers connecting and the response head. */
async function fetchBy(url: string, init: RequestInit, seconds: number): Promise<Response> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Timeout()), seconds * 1000);
  try {
    return await fetch(url, { ...init, signal: ac.signal });
  } catch (e) {
    if (ac.signal.aborted) throw new Timeout();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** One read of the body, bounded like a socket read with a timeout. */
async function readBy(r: { read(): Promise<{ done: boolean; value?: Uint8Array }> }, seconds: number) {
  const { promise, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new Timeout()), seconds * 1000);
  try {
    return await Promise.race([r.read(), promise]);
  } finally {
    clearTimeout(timer);
  }
}

/** Up to cap bytes of r's body, read in chunks so a server that trickles bytes still hits the deadline, then the rest
 * cancelled. Returns more than cap bytes (cap plus the last chunk) when the body is longer. */
async function readCapped(r: Response, cap: number, left: () => number, host: string): Promise<Uint8Array> {
  const reader = r.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let n = 0;
  try {
    while (n <= cap) {
      if (left() <= 0) throw new IntError(DEADLINE(host));
      const { done, value } = await readBy(reader, Math.max(1, Math.min(30, left())));
      if (done || !value) return Buffer.concat(chunks);
      chunks.push(value);
      n += value.length;
    }
    return Buffer.concat(chunks);
  } finally {
    // Done or not, let go of the connection: an endless body must not keep it open.
    reader.cancel().catch(() => {});
  }
}

const ERR_BODY = 4000;

class HttpStatus extends Error {
  constructor(readonly code: number, readonly body: string) { super(String(code)); }
}

const REDIRECTS = [301, 302, 303, 307, 308];

/** An outside address as fetch() will read it (WHATWG URL), or null when it isn't http(s), has no host, or carries a
 * user name or password. Every host decision uses this one parser, so a check can't pass on a host fetch() won't call
 * (`https://evil.example\\@good.example/` is evil.example to fetch()). */
export function webUrl(url: string): URL | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname || u.username || u.password) return null;
  return u;
}

/** One provider call. Returns the decoded JSON reply (null when empty) or throws IntError.
 *
 * cfg._deadline (set by intPull) bounds the whole pull, not just each socket operation. */
export async function http(cfg: IntCfg, method: string, url: string, headers: Record<string, string> = {}, body?: unknown): Promise<JsonVal> {
  const host = webUrl(url)?.host ?? "";
  const raw = await call(cfg, method, url, headers, body, INT_BODY);
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
    if (!text.trim()) return null;
    return JSON.parse(text);
  } catch {
    throw new IntError(`${host} did not answer with JSON; check the base URL`);
  }
}

/** A GET of up to `cap` bytes of text (a calendar feed, #358), with the same guards as http(). Its errors name only
 * the host name and never quote the reply: the address is a secret and the reply could echo it. */
export async function httpText(cfg: IntCfg, url: string, cap: number, accept: string): Promise<string> {
  const raw = await call(cfg, "GET", url, { Accept: accept }, undefined, cap, true);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    throw new IntError(`${webUrl(url)?.hostname ?? ""} sent something that isn't UTF-8 text`);
  }
}

/** A JSON POST whose reply is read only up to 8 KB (a chat webhook answers "ok", #415). Errors name only the
 * host: the address itself is the secret. */
export async function httpPost(cfg: IntCfg, url: string, body: unknown): Promise<void> {
  await call(cfg, "POST", url, {}, body, 8 * 1024, true);
}

/** The request itself: the raw reply body, at most `cap` bytes. */
async function call(cfg: IntCfg, method: string, url: string, headers: Record<string, string>, body: unknown, cap: number, quiet = false): Promise<Uint8Array> {
  if (!CFG.integrations) throw new IntError("Integrations are off on this server");
  const first = webUrl(url);
  if (!first) throw new IntError("The address must be an http:// or https:// address with a host and no user name or password");
  const host = quiet ? first.hostname : first.host;
  if (first.protocol !== "https:" && !cfg.allow_http) throw new IntError(`Only https:// addresses are allowed for ${host}`);
  const deadline = cfg._deadline;
  const left = () => (deadline ? deadline - now() : 30);
  if (left() <= 0) throw new IntError(DEADLINE(host));
  let tls: { ca?: string; rejectUnauthorized?: boolean } | undefined;
  if (first.protocol === "https:") {
    tls = {};
    if (cfg.ca_file) {
      try {
        tls.ca = caBundle(String(cfg.ca_file));
      } catch {
        throw new IntError(`Could not read the CA bundle ${String(cfg.ca_file)}`);
      }
    }
    if (cfg.insecure) tls.rejectUnauthorized = false;
  }
  // Defaults: identity encoding and a closed connection, so nothing is decompressed or pooled across settings.
  const h: Record<string, string> = { Accept: "application/json", "User-Agent": "Relyk-Chains/" + VERSION, ...headers,
    "Accept-Encoding": "identity", Connection: "close" };
  let data: string | undefined;
  if (body !== undefined) {
    data = dumps(body);
    h["Content-Type"] = "application/json";
  }
  // Error and redirect bodies: the first ERR_BODY bytes are enough for the message.
  const errBody = async (r: Response) => new TextDecoder("utf-8").decode((await readCapped(r, ERR_BODY, left, host)).slice(0, ERR_BODY));
  let raw: Uint8Array;
  try {
    let cur = first.href, m = method, hops = 0;
    const seen = new Map<string, number>();
    let r: Response;
    for (;;) {
      r = await fetchBy(cur, { method: m, headers: h, body: data, redirect: "manual", tls, keepalive: false, decompress: false } as RequestInit,
        Math.max(1, Math.min(30, left())));
      const loc = r.headers.get("location") ?? r.headers.get("uri");
      if (!REDIRECTS.includes(r.status) || loc === null) break;
      // Follow a redirect only on the same scheme and host, so the token is never sent anywhere else; each hop is
      // checked by the same parser fetch() uses.
      let to: URL;
      try {
        to = new URL(loc, cur);
      } catch {
        throw new HttpStatus(r.status, await errBody(r));
      }
      const b = webUrl(to.href);
      if (!b) throw new HttpStatus(r.status, await errBody(r));
      if (b.protocol !== first.protocol || b.host !== first.host) {
        throw new IntError(`The server redirected to another address (${quiet ? b.hostname : b.host}); set the base URL to that address`);
      }
      const next = b.href;
      // Follow GET and HEAD on every redirect code, and POST on 301-303 as a GET; anything else is an error.
      if (!((["GET", "HEAD"].includes(m)) || ([301, 302, 303].includes(r.status) && m === "POST"))) {
        throw new HttpStatus(r.status, await errBody(r));
      }
      seen.set(next, (seen.get(next) ?? 0) + 1);
      if (++hops > 10 || seen.get(next)! > 4) throw new HttpStatus(r.status, await errBody(r));
      r.body?.cancel().catch(() => {});
      if (m !== "HEAD") m = "GET";
      data = undefined;
      delete h["Content-Type"];
      cur = next;
    }
    if (r.status < 200 || r.status >= 300) {
      throw new HttpStatus(r.status, await errBody(r));
    }
    raw = await readCapped(r, cap, left, host);
  } catch (e) {
    if (e instanceof IntError) throw e;
    if (e instanceof HttpStatus) {
      const hint = ({ 401: " (check the token)", 403: " (the token lacks permission)", 404: " (check the base URL)" } as Record<number, string>)[e.code] ?? "";
      if (quiet) throw new IntError(`${host} answered ${e.code}`, e.code);
      throw new IntError(`${host} answered ${e.code}${hint}: ${errText(e.body)}`, e.code);
    }
    if (e instanceof Timeout) throw new IntError(left() <= 1 ? DEADLINE(host) : `${host} did not answer in time`);
    const code = e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : "";
    if (STRERROR[code]) throw new IntError(`Could not reach ${host}: ${STRERROR[code]}`);
    if (/CERT|SELF_SIGNED|VERIFY|ALTNAME|ISSUER/.test(code)) {
      throw new IntError(`Could not reach ${host}: [SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: ${(e as Error).message}`); // code set means an Error
    }
    throw new IntError(`Could not reach ${host}: connection or request failed`);
  }
  if (raw.length > cap) throw new IntError(`${host} sent a reply larger than ${cap >= 1048576 ? `${Math.floor(cap / 1048576)} MB` : `${Math.floor(cap / 1024)} KB`}`);
  return raw;
}
