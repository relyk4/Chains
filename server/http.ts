// The request handler: security headers on every reply, the Host/Origin/Content-Type gate, body limits, the page's
// files, and dispatch to the plan and integration endpoints.
import type { Server } from "bun";
import { USER_NAME_MAX } from "../shared/plan";
import { CFG, MAX_BODY, VERSION, WRITE_METHODS } from "./config";
import { tx } from "./db";
import { display, personById, signed, signIn } from "./people";
import { cookie, routeAuth, sessionOf, tokenOf, type AuthCtx } from "./accounts";
import { parseGroups } from "./groups";
import { DEMO_PEOPLE } from "./demo";
import type { Person } from "./access";
import { isIntPath, routeInt } from "./integrations/routes";
import { gitlabHook } from "./integrations/gitlabhook";
import { dumps, head, isDict, loads, lower, lstripChars, parseQs, strftime, strip, unquote, urlparse, BadValue, type Dict } from "./compat";
import { feedFor } from "./feed";
import { REFUSED, tokenAuth, tokenRefused, type TokenUse } from "./tokens";
import { mcp } from "./mcp/index";
import { notable, route, type Reply } from "./routes";
import { blocked, refreshCsp } from "./security";
import { disposition, FileBody } from "./attachments";
import { contentType, type StaticFiles } from "./static";

const SERVER = "Relyk-Chains/" + VERSION;
/** On every /api/ reply to someone signed in: their person id. A request that sends one is refused (412) when it isn't
 * whoever is signed in now. */
const PERSON_HEADER = "X-Chains-Person";
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

function log(line: string): void {
  if (process.env.PLANNER_QUIET) return;
  process.stderr.write(`${strftime("%H:%M:%S")} ${line}\n`);
}

/** Header bytes arrive as Latin-1; proxies send UTF-8. Text that isn't UTF-8 keeps the Latin-1 reading, as the
 * existing clients rely on. */
function utf8(s: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(s, "latin1"));
  } catch {
    return s;
  }
}

/** The display name from --name-header, or "" without one. Two copies (a browser's passed on) are ignored. */
function proxyNameOf(h: Headers): string {
  const raw = CFG.name_header ? h.get(CFG.name_header) : null;
  return raw === null || raw.includes(", ") ? "" : head(strip(utf8(raw)), 80);
}

/** The groups from --groups-header, or null without one (the mapping is then left alone). A request without the
 * header has no groups; with --demo-users it has the sample person's. */
function groupsOf(h: Headers, login: string): string[] | null {
  if (!CFG.groups_header) return null;
  const raw = h.get(CFG.groups_header);
  if (raw === null) return CFG.demo ? [...DEMO_PEOPLE.find(p => lower(p.id) === lower(login))?.groups ?? []] : [];
  return parseGroups(utf8(raw));
}

/** Who is asking. With --trust-user-header, the sign-in id from the proxy's header, or null when the request doesn't
 * carry exactly one or (with --trusted-proxies) comes from elsewhere; X-User is ignored. With --demo-users the same, from
 * the page's X-Demo-User (a sample person's id). With only --local-accounts, null: the session cookie says who. Else
 * the name typed in the page, from X-User. */
function userOf(h: Headers, ip: string): string | null {
  const name = CFG.user_header;
  if (!name) return CFG.local ? null : head(strip(unquote(h.get("x-user") ?? "")) || "unknown", USER_NAME_MAX);
  if (CFG.proxies.size && !CFG.proxies.has(ip)) return null;
  // Bun joins repeated headers with ", ", so two copies (the proxy passed on one the client sent instead of replacing
  // it) show as a comma; trust neither. A single value with ", " in it is refused too: sign-in names don't have one.
  const raw = h.get(name);
  const u = raw === null || raw.includes(", ") ? "" : utf8(strip(raw));
  if (!u) return null;
  // Demo sign-in knows only its sample people.
  if (CFG.demo && !CFG.users.has(lower(u))) return null;
  return u;
}

function sendBytes(code: number, data: Uint8Array | string, ctype: string, cache = "no-store", close = false): Response {
  const h: Record<string, string> = {
    Server: SERVER,
    "Content-Type": ctype,
    "Cache-Control": cache,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": CFG.csp,
  };
  if (close) h.Connection = "close";
  return new Response(data, { status: code, headers: h });
}


/** BaseHTTPRequestHandler's reply to a method it has no do_ handler for. */
function unsupported(method: string): Response {
  const esc = method.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
  const body = `<!DOCTYPE HTML>
<html lang="en">
    <head>
        <meta charset="utf-8">
        <title>Error response</title>
    </head>
    <body>
        <h1>Error response</h1>
        <p>Error code: 501</p>
        <p>Message: Unsupported method (&#x27;${esc}&#x27;).</p>
        <p>Error code explanation: 501 - Server does not support this operation.</p>
    </body>
</html>
`;
  return new Response(method === "HEAD" ? null : body, {
    status: 501, headers: { Server: SERVER, Connection: "close", "Content-Type": "text/html;charset=utf-8" },
  });
}

/** The first UTF-8 error in b, worded as clients have always seen it, or null. */
export function utf8Error(b: Uint8Array): string | null {
  const cont = (i: number, lo = 0x80, hi = 0xbf) => i < b.length && b[i]! >= lo && b[i]! <= hi;
  for (let i = 0; i < b.length;) {
    const c = b[i]!;
    let need = 0, lo = 0x80, hi = 0xbf;
    if (c < 0x80) { i++; continue; }
    if (c >= 0xc2 && c <= 0xdf) need = 1;
    else if (c >= 0xe0 && c <= 0xef) { need = 2; if (c === 0xe0) lo = 0xa0; if (c === 0xed) hi = 0x9f; }
    else if (c >= 0xf0 && c <= 0xf4) { need = 3; if (c === 0xf0) lo = 0x90; if (c === 0xf4) hi = 0x8f; }
    const msg = (n: number, why: string) => (n > 1
      ? `'utf-8' codec can't decode bytes in position ${i}-${i + n - 1}: ${why}`
      : `'utf-8' codec can't decode byte 0x${c.toString(16).padStart(2, "0")} in position ${i}: ${why}`);
    if (!need) return msg(1, "invalid start byte");
    for (let k = 1; k <= need; k++) {
      if (i + k >= b.length) return msg(b.length - i, "unexpected end of data");
      if (!cont(i + k, k === 1 ? lo : 0x80, k === 1 ? hi : 0xbf)) return msg(k, "invalid continuation byte");
    }
    i += need + 1;
  }
  return null;
}

/** As long as a silent connection is kept (idleTimeout, main.ts). */
const DISCARD_MS = 30_000;

async function readBody(req: Request): Promise<Dict> {
  const cl = req.headers.get("content-length");
  let raw: Uint8Array;
  if (!cl && req.body) {
    // A chunked body has no length up front: read it chunk by chunk and stop once it passes the cap. A reader, not
    // for await, which would cancel the rest and leave discard() nothing to read.
    const parts: Uint8Array[] = [], from = (req.body as ReadableStream<Uint8Array>).getReader();
    let size = 0;
    try {
      for (let r = await from.read(); !r.done; r = await from.read()) {
        size += r.value.byteLength;
        if (size > MAX_BODY) throw new BadValue("Request is too large");
        parts.push(r.value);
      }
    } finally { from.releaseLock() }
    raw = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { raw.set(part, at); at += part.byteLength }
  } else {
    // Bun refuses any Content-Length that isn't plain digits before the handler runs (tests/api/transport.test.ts).
    const n = cl ? Number(cl) : 0;
    if (n > MAX_BODY) throw new BadValue("Request is too large");
    raw = n ? new Uint8Array(await req.arrayBuffer()) : new Uint8Array();
  }
  const bad = utf8Error(raw);
  if (bad) throw new BadValue(bad);
  const b = loads(new TextDecoder().decode(raw) || "{}");
  if (!isDict(b)) throw new BadValue("Body must be a JSON object");
  return b;
}

/** Reads what is left of a refused request's body and drops it. Closing while the client still sends resets the
 * connection, and most clients then report that instead of the refusal. It gives up after two bodies' worth, a second
 * with nothing sent (a client waiting for the answer first) or DISCARD_MS. */
async function discard(req: Request): Promise<void> {
  if (!req.body || req.body.locked) return;
  const from = (req.body as ReadableStream<Uint8Array>).getReader(), end = Date.now() + DISCARD_MS;
  let left = 2 * MAX_BODY, timer: Timer | undefined;
  try {
    while (left > 0 && Date.now() < end) {
      const r = await Promise.race([from.read(), new Promise<null>(ok => { timer = setTimeout(() => ok(null), 1000) })]);
      clearTimeout(timer);
      if (!r || r.done) break;
      left -= r.value.byteLength;
    }
  } catch { /* the client has gone */ }
  void from.cancel().catch(() => {});
}

/** The request target: path and query as the client sent them (Bun has already resolved dot segments), with a
 * leading "//" reduced to "/" as http.server does, so it never reads as a host name. */
function target(url: string): string {
  const at = url.indexOf("/", url.indexOf("//") + 2);
  const t = at < 0 ? "/" : url.slice(at);
  return t.startsWith("//") ? "/" + lstripChars(t, "/") : t;
}

export function makeHandler(files: StaticFiles) {
  /** Replies the log skips: Scrum poker, Retrospectives, Standup, Health check and Ideas polls with nothing new. */
  const quiet = new WeakSet<Response>();
  /** Meeting chat (#863) leaves no trace of who talked when, however its request ends, so its path says it. Only an error
   * of the server's own, or a request that also changed the meeting (loud), is logged. */
  const CHAT = /^\/+(?:ext\/+)?api\/+chat(?:[/?#]|$)/, loud = new WeakSet<Response>();

  return async function handle(req: Request, server: Server<unknown>): Promise<Response> {
    const method = req.method;
    const path = target(req.url);
    const res = await handleAny(req, server, method, path);
    if (res.headers.get("connection") === "close") await discard(req);
    // Scrum poker's once-a-second session polls (#157) would flood the log: those that found nothing new are left out.
    // One that changed something (a timer reveal can save a plan through auto-point) is logged.
    if (quiet.has(res) || CHAT.test(path) && res.status < 500 && !loud.has(res)) return res;
    // A feed address is its own password (#205): keep it out of the log.
    log(`"${method} ${path.startsWith("/feed/") ? "/feed/…" : path} HTTP/1.1" ${res.status} -`);
    return res;
  };

  async function handleAny(req: Request, server: Server<unknown>, method: string, path: string): Promise<Response> {
    let me: Person | null = null;
    if (!METHODS.includes(method)) return unsupported(method);
    // http.server answers "Connection: close" when the client asked for it, as well as when it will close itself.
    const clientClose = strip(req.headers.get("connection") ?? "").toLowerCase() === "close";
    const sendJson = (obj: unknown, code = 200, close = false) => {
      const out = sendBytes(code, dumps(obj), "application/json; charset=utf-8", "no-store", close || clientClose);
      if (me && !ext) out.headers.set(PERSON_HEADER, String(me.id));
      return out;
    };
    // close: the request body (if any) was not read, so the connection can't be reused.
    const fail = (code: number, msg: string, close = false) => sendJson({ error: msg }, code, close);
    const url = urlparse(path);
    const q = parseQs(url.query);
    const parts = url.path.split("/").filter(p => p);
    // Access tokens (#707): /ext/api/… is /api/… signed in by a token instead of the proxy's header or the cookie.
    const ext = parts[0] === "ext";
    if (ext) parts.shift();
    const stop = blocked(method, req.headers);
    if (stop) return fail(stop[0], stop[1], true);
    // The calendar feed (#205) signs in by the token in its address, not the proxy's header.
    if (!ext && parts.length === 2 && parts[0] === "feed" && method === "GET") {
      const text = tx(con => feedFor(con, parts[1]!));
      if (text === null) return fail(404, "Not found");
      return sendBytes(200, text, "text/calendar; charset=utf-8", "no-store", clientClose);
    }
    const ip0 = server.requestIP(req)?.address ?? "", peer = ip0.startsWith("::ffff:") ? ip0.slice(7) : ip0;
    const who = userOf(req.headers, peer);
    // Behind a trusted proxy every request comes from the proxy: the client is the last address it added to
    // X-Forwarded-For, so sign-in limits count per person's computer rather than all at once. Anyone else's header is
    // ignored, since a client could write any address there.
    const fwd = CFG.proxies.has(peer) ? strip((req.headers.get("x-forwarded-for") ?? "").split(",").pop() ?? "") : "";
    const ip = fwd ? lower(fwd.startsWith("::ffff:") ? fwd.slice(7) : fwd) : peer;
    // GitLab's webhook (#541) has no sign-in: it proves itself with its own token, after the Host and Origin gate above.
    if (!ext && parts.length === 4 && parts[0] === "api" && parts[1] === "integrations" && parts[2] === "gitlab" && parts[3] === "hook" && method === "POST") {
      const [code, msg, read] = await gitlabHook(req, ip);
      return code === 204 ? sendBytes(204, "", "text/plain", "no-store", clientClose) : fail(code, msg, !read);
    }
    // The MCP endpoint (#711) is /ext/mcp; everything else under /ext/ is the API.
    const mcpPath = ext && parts.length === 1 && parts[0] === "mcp";
    if (ext && parts[0] !== "api" && !mcpPath) return fail(404, "Not found", true);
    if (!ext && (!parts.length || parts[0] !== "api")) {
      if (method !== "GET") return fail(405, "Method not allowed", true);
      const got = files.resolve(lstripChars(url.path, "/") || "index.html");
      if (!got) return fail(404, "Not found");
      // From disk the page can be rebuilt while the server runs (`bun run dev`), so hash the page actually served.
      if (got.name.endsWith(".html")) refreshCsp(got.data);
      return sendBytes(200, got.data, contentType(got.name), "no-cache", clientClose);
    }
    // Behind a sign-in, the person is looked up (and added on their first request) before anything else, and named
    // by their display name (decision 62). Without the proxy's header, built-in accounts (#395) go by the session cookie.
    let user = ext ? null : who, via: AuthCtx["via"] = null, renew: string | null = null, used: TokenUse | null = null;
    const token = CFG.local && !ext ? tokenOf(req.headers) : null;
    // Behind --trusted-proxies the cookie is Secure whatever the proxy says: such a proxy is expected to serve https.
    const secure = req.url.startsWith("https:") || CFG.proxies.size > 0 || lower(req.headers.get("x-forwarded-proto") ?? "") === "https";
    if (ext) {
      // On /ext/ only the token says who: the proxy's header, X-User, X-Demo-User and the cookie are ignored.
      const t = tx(con => tokenAuth(con, req.headers.get("authorization"), ip));
      if (Array.isArray(t)) {
        const out = fail(t[0], t[1], true);
        if (t[2]) out.headers.set("WWW-Authenticate", t[2]);
        return out;
      }
      used = t;
      me = { ...t.person, via_token: t.name };
      // What it changes is recorded as "Kyler Smith (via token "Claude")" (#708).
      user = signed(me);
      via = "token";
      // A token's reads don't put its owner on a plan's viewers (#418).
      q.delete("open");
    } else if (CFG.user_header && who !== null) {
      const p = tx(con => signIn(con, who, proxyNameOf(req.headers), groupsOf(req.headers, who), "proxy"));
      me = p;
      user = head(display(p), 80);
      via = "proxy";
    } else if (CFG.local) {
      const s = tx(con => sessionOf(con, token));
      if (s) {
        me = s.person;
        user = head(display(s.person), 80);
        via = "local";
        if (s.renew) renew = cookie(token, secure);
      }
    }
    const health = parts.length === 2 && parts[1] === "health", auth = CFG.local && parts[1] === "auth";
    // Health stays open so container health checks and the page's first probe work without a sign-in.
    if (user === null && !health && !auth) {
      if (CFG.local) return fail(401, "Not signed in", true);
      return fail(401, `Not signed in: this server takes your name from the sign-in proxy's ${CFG.user_header} header, `
        + "and this request has no single one", true);
    }
    // The page still open is another person's: the browser signed in as someone else since. Nothing of it may be read or
    // saved as this one (#679); the page starts over when it sees the header.
    const as = ext ? null : req.headers.get(PERSON_HEADER);
    if (me && as !== null && as !== String(me.id)) return fail(412, "Someone else is signed in on this browser now. Reload the page.", true);
    // A token can't make tokens, sign in, set passwords or switch its own module (epic #706, decision 5).
    if (used && tokenRefused(method, parts.slice(1))) return fail(403, REFUSED, true);
    const mustChange = (via === "local" || via === "token") && me?.pw_temp === 1;
    if (mustChange && !health && !auth) return sendJson({ error: "Change your temporary password first", must_change: true }, 403, true);
    if (mcpPath && me && user !== null) {
      if (method !== "POST") {
        const out = fail(405, "Method not allowed", true);
        out.headers.set("Allow", "POST");
        return out;
      }
      // A body that isn't one JSON object is MCP's own error (parse error or invalid request), not the API's.
      let mb: Dict | Error;
      try {
        mb = await readBody(req);
      } catch (e) {
        if (!(e instanceof SyntaxError || e instanceof RangeError || e instanceof BadValue)) throw e;
        mb = e;
      }
      const [code, out] = await mcp(req.headers, mb, me, user);
      return code === 202 ? sendBytes(202, "", "text/plain", "no-store", clientClose) : sendJson(out, code);
    }
    // Read the body before touching the database, and answer after, so one slow client can't stall everyone.
    let b: Dict = {};
    if (WRITE_METHODS.includes(method)) {
      try {
        b = await readBody(req);
      } catch (e) {
        if (e instanceof SyntaxError) return fail(400, "Body is not valid JSON", true);
        if (e instanceof RangeError) return fail(400, "Body is nested too deeply", true);
        if (e instanceof BadValue) return fail(400, e.message, true);
        throw e;
      }
    }
    let res: Reply, setCookie = renew;
    try {
      const out = CFG.local ? await routeAuth(method, parts.slice(1), b, { ip, token, me, via, secure }) : null;
      if (out) {
        res = out.reply;
        if (out.cookie) setCookie = out.cookie;
      } else if (isIntPath(parts.slice(1))) {
        // Integration calls wait on outside servers, so they run their own short transactions between calls.
        res = await routeInt(method, parts.slice(1), b, user ?? "", ip, req.headers.get("x-admin-token") ?? "", me, q);
      } else {
        // The person again inside the transaction, so a role or team changed since the lookup above counts at once.
        res = tx(con => {
          const fresh = me && personById(con, me.id);
          return route(method, parts.slice(1), q, b, con, user, fresh && used ? { ...fresh, via_token: used.name } : fresh, CFG.local ? { via, must_change: mustChange } : null);
        });
      }
    } catch (e) {
      // A stored blob that doesn't parse is a 400 with the parse error, as before.
      if (e instanceof BadValue || e instanceof SyntaxError) res = [{ error: e.message, ...(e instanceof BadValue && e.field ? { field: e.field } : {}) }, 400];
      else { // keep the server up; details go to the log, not the client
        log(`error: ${e instanceof Error ? `${e.constructor.name}(${JSON.stringify(e.message)})` : String(e)}`);
        res = [{ error: "Server error" }, 500];
      }
    }
    // An attachment (#417) goes out as a download only: never shown inline, never sniffed into a page.
    if (res[0] instanceof FileBody) {
      const out = sendBytes(200, res[0].data, "application/octet-stream", "private, no-store", clientClose);
      out.headers.set("Content-Disposition", disposition(res[0].name));
      return out;
    }
    const out = sendJson(res[0], res[1]);
    if (setCookie) out.headers.append("Set-Cookie", setCookie);
    if (method === "GET" && (parts[1] === "poker" || parts[1] === "retros" || parts[1] === "standups" || parts[1] === "pulse" || parts[1] === "ideas") && res[1] === 200 && (res[0] as { unchanged?: unknown }).unchanged === true) quiet.add(out);
    if (notable.has(res)) loud.add(out);
    return out;
  }
}
