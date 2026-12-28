// Semantics the API and storage contract fix: replies, stored JSON and change-log text must stay byte-identical across releases, so
// these helpers pin the JSON formatting, value printing, truthiness, whitespace stripping, URL parsing and integer parsing.

import { MON } from "../shared/dates";

/** A rejected input value: the request handler turns it into a 400 with this message. */
export class BadValue extends Error {
  /** field: the body's key the value is under, where a form can mark it (sent as `field` beside the 400's error). */
  constructor(message?: string, readonly field?: string) { super(message) }
}

export type Dict = Record<string, unknown>;
// A value read out of parsed JSON whose shape is checked at runtime, where it is used (or fails with
// a TypeError there); this keeps which bad inputs give a 400 and which a 500 stable.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type JsonVal = any;

export const isDict = (v: unknown): v is Dict => v !== null && typeof v === "object" && !Array.isArray(v);

/** Read key k: a TypeError when v isn't an object, so input of the wrong shape keeps failing the same way. */
export function get(d: unknown, k: string, def: unknown = null): JsonVal {
  if (!isDict(d)) throw new TypeError("not a dict");
  return Object.hasOwn(d, k) ? d[k] : def;
}


/** A value used as a dict key: lists and objects are rejected (TypeError, so a 500). */
export function hkey(v: unknown): unknown {
  if (v !== null && typeof v === "object") throw new TypeError("unhashable type");
  return v;
}

export function truthy(v: unknown): boolean {
  if (v === null || v === undefined || v === false || v === 0 || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
}

/** `a` when truthy, else `b` (truthiness as truthy() defines it). */
export const or = (a: unknown, b: unknown): JsonVal => (truthy(a) ? a : b);

// ------------------------------------------------------------------ strings

// str.isspace() characters: what str.strip(), str.split() and \s in a str pattern use.
export const WS = "\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
// \w and \d in a str pattern (Unicode letters and digits); use with the u flag.
export const W = "\\p{L}\\p{N}_";
export const D = "\\p{Nd}";
const STRIP_RE = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");

export const strip = (s: string) => s.replace(STRIP_RE, "");

export function stripChars(s: string, chars: string): string {
  let a = 0, b = s.length;
  while (a < b && chars.includes(s[a]!)) a++;
  while (b > a && chars.includes(s[b - 1]!)) b--;
  return s.slice(a, b);
}

export function lstripChars(s: string, chars: string): string {
  let a = 0;
  while (a < s.length && chars.includes(s[a]!)) a++;
  return s.slice(a);
}

const ASTRAL = /[\ud800-\udfff]/;

/** len() in code points. */
export const len = (s: string) => (ASTRAL.test(s) ? Array.from(s).length : s.length);

/** s[:n] in code points. */
export function head(s: string, n: number): string {
  if (!ASTRAL.test(s)) return s.slice(0, n);
  const cps = Array.from(s);
  return cps.length <= n ? s : cps.slice(0, n).join("");
}

/** Text from a body, trimmed and cut to n code points; "" for anything that isn't text. */
export const txt = (v: unknown, n: number) => (typeof v === "string" ? head(strip(v), n) : "");

/** A new record's id: 12 hex digits. */
export const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

/** A string method on something that isn't a string fails with a TypeError, as it always has. */
export function lower(v: unknown): string {
  if (typeof v !== "string") throw new TypeError("not a str");
  return v.toLowerCase();
}

export const capitalize = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1).toLowerCase() : s);

// ------------------------------------------------------------- str / repr

function floatRepr(n: number): string {
  if (Number.isNaN(n)) return "nan";
  if (!Number.isFinite(n)) return n > 0 ? "inf" : "-inf";
  const [m, e] = n.toExponential().split("e") as [string, string];
  const exp = Number(e);
  if (exp < -4 || exp >= 16) return `${m}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
  const s = String(n);
  return s.includes(".") ? s : s + ".0";
}

/** A JSON number as stored output prints it. JSON.parse can't tell 2.0 from 2, so integral values print as ints. */
function num(n: number): string {
  // Past 1e16 a whole number was a float in the JSON (or lost its digits in any case): print it in float form, as stored output has.
  if (Number.isInteger(n) && Math.abs(n) < 1e16) return String(n);
  return floatRepr(n);
}

export function repr(v: unknown): string {
  if (typeof v === "string") return strRepr(v);
  if (Array.isArray(v)) return "[" + v.map(repr).join(", ") + "]";
  if (isDict(v)) return "{" + keysOf(v).map(k => strRepr(k) + ": " + repr(v[k])).join(", ") + "}";
  return str(v);
}

function strRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = q;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === "\\" || ch === q) out += "\\" + ch;
    else if (ch === "\t") out += "\\t";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (c < 0x20 || (c >= 0x7f && c <= 0xa0) || c === 0xad) out += "\\x" + c.toString(16).padStart(2, "0");
    else if ((c >= 0xd800 && c <= 0xdfff) || c === 0x2028 || c === 0x2029 || c === 0xfeff) out += "\\u" + c.toString(16).padStart(4, "0");
    else out += ch;
  }
  return out + q;
}

/** str(v). */
export function str(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (v === true) return "True";
  if (v === false) return "False";
  if (typeof v === "number") return num(v);
  if (typeof v === "string") return v;
  return repr(v);
}

// ------------------------------------------------------------- json.dumps

const NON_ASCII = /[\u007f-\uffff]/g;
const esc = (c: string) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0");

/** json.dumps(v) with ensure_ascii. compact: separators=(",", ":"). */
export function dumps(v: unknown, opt: { compact?: boolean; sortKeys?: boolean } = {}): string {
  const is = opt.compact ? "," : ", ", ks = opt.compact ? ":" : ": ", sort = !!opt.sortKeys;
  const out: string[] = [];
  const walk = (x: unknown): void => {
    if (x === null || x === undefined) out.push("null");
    else if (x === true) out.push("true");
    else if (x === false) out.push("false");
    else if (typeof x === "number") out.push(Number.isFinite(x) ? num(x) : Number.isNaN(x) ? "NaN" : x > 0 ? "Infinity" : "-Infinity");
    else if (typeof x === "string") out.push(JSON.stringify(x).replace(NON_ASCII, esc));
    else if (Array.isArray(x)) {
      out.push("[");
      x.forEach((y, i) => { if (i) out.push(is); walk(y); });
      out.push("]");
    } else {
      let keys = keysOf(x as Dict);
      if (sort) keys = keys.sort();
      out.push("{");
      keys.forEach((k, i) => {
        if (i) out.push(is);
        out.push(JSON.stringify(k).replace(NON_ASCII, esc), ks);
        walk((x as Dict)[k]);
      });
      out.push("}");
    }
  };
  walk(v);
  return out.join("");
}

// JS objects list integer-like keys ("2", "10") first and in numeric order, whatever order the JSON had; stored plans
// keep the order they were written in (a plan's stepW {"10": 5, "2": 3}). Objects parsed with such keys carry their
// written order under ORDER (an enumerable symbol, so {...spread} copies keep it, as dict(d) does), and dumps() and
// repr() write keys in that order, new keys after, as stored files expect.
const ORDER = Symbol("keyOrder");
const INDEX_KEY = /^(?:0|[1-9]\d{0,9})$/;
const HAS_INDEX_KEY = /"(?:0|[1-9]\d{0,9})"\s*:/;

/** The keys of d in their written order. */
function keysOf(d: Dict): string[] {
  const keys = Object.keys(d);
  const order = (d as { [ORDER]?: string[] })[ORDER];
  if (!order) return keys;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of order) if (Object.hasOwn(d, k) && !seen.has(k)) { seen.add(k); out.push(k); }
  for (const k of keys) if (!seen.has(k)) out.push(k);
  return out;
}

/** JSON.parse for text known to be valid, recording key order on objects that have integer-like keys. */
function parseOrdered(t: string): unknown {
  let i = 0;
  const LIT = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
  const ws = () => { while (i < t.length && " \t\n\r".includes(t[i]!)) i++; };
  const string = (): string => {
    let j = i + 1;
    while (t[j] !== '"') j += t[j] === "\\" ? 2 : 1;
    const s = JSON.parse(t.slice(i, j + 1)) as string;
    i = j + 1;
    return s;
  };
  const value = (): unknown => {
    ws();
    const c = t[i];
    if (c === "{") {
      i++;
      const o: Dict = {};
      const order: string[] = [];
      ws();
      if (t[i] === "}") { i++; return o; }
      for (;;) {
        ws();
        const k = string();
        ws();
        i++; // the colon
        const v = value();
        if (!Object.hasOwn(o, k)) order.push(k);
        Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
        ws();
        if (t[i++] === ",") continue;
        break;
      }
      if (order.some(k => INDEX_KEY.test(k))) Object.defineProperty(o, ORDER, { value: order, writable: true, enumerable: true, configurable: true });
      return o;
    }
    if (c === "[") {
      i++;
      const a: unknown[] = [];
      ws();
      if (t[i] === "]") { i++; return a; }
      for (;;) {
        a.push(value());
        ws();
        if (t[i++] === ",") continue;
        break;
      }
      return a;
    }
    if (c === '"') return string();
    LIT.lastIndex = i;
    const m = LIT.exec(t)![0];
    i += m.length;
    return m === "true" ? true : m === "false" ? false : m === "null" ? null : Number(m);
  };
  return value();
}

// A depth limit so deep nesting fails cleanly instead of overflowing the stack; files written by older
// releases never nest past about 1,000. No plan comes near either.
const MAX_DEPTH = 50_000;

/** How deep brackets nest in valid JSON text, counted outside strings. */
function depth(t: string): number {
  let d = 0, max = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c === 34) { // a string: skip to its closing quote
      for (i++; t.charCodeAt(i) !== 34; i++) if (t.charCodeAt(i) === 92) i++;
    } else if (c === 91 || c === 123) { if (++d > max) max = d; }
    else if (c === 93 || c === 125) d--;
  }
  return max;
}

/** json.loads for request bodies and stored blobs. */
export function loads(text: string): unknown {
  let v = JSON.parse(text);
  if (typeof v === "object" && v !== null && depth(text) > MAX_DEPTH) throw new RangeError("nested too deeply");
  if (HAS_INDEX_KEY.test(text)) v = parseOrdered(text);
  return v;
}

// -------------------------------------------------------------------- int()

export function toInt(v: unknown): number {
  if (typeof v === "number" && Number.isInteger(v)) return v;
  const s = typeof v === "string" ? strip(v) : "";
  if (typeof v === "string" && /^[+-]?\d+(_\d+)*$/.test(s)) return Number(s.replace(/_/g, ""));
  throw new BadValue(`invalid literal for int() with base 10: ${repr(v)}`);
}

// ------------------------------------------------------------ urllib.parse

const SCHEME_RE = /^([A-Za-z][A-Za-z0-9+.-]*):/;

interface Split { scheme: string; netloc: string; path: string; params: string; query: string; fragment: string }

/** urlparse(url): scheme, netloc, path, params, query, fragment, as urllib.parse splits them. */
export function urlparse(url: string): Split {
  url = url.replace(/^[\x00-\x20]+/, "").replace(/[\t\r\n]/g, "");
  let scheme = "", netloc = "", query = "", fragment = "", params = "";
  const m = SCHEME_RE.exec(url);
  if (m) { scheme = m[1]!.toLowerCase(); url = url.slice(m[0].length); }
  if (url.startsWith("//")) {
    let end = url.length;
    for (const c of "/?#") { const i = url.indexOf(c, 2); if (i >= 0 && i < end) end = i; }
    netloc = url.slice(2, end);
    url = url.slice(end);
    if ((netloc.includes("[") && !netloc.includes("]")) || (netloc.includes("]") && !netloc.includes("["))) {
      throw new BadValue("Invalid IPv6 URL");
    }
  }
  let i = url.indexOf("#");
  if (i >= 0) { fragment = url.slice(i + 1); url = url.slice(0, i); }
  i = url.indexOf("?");
  if (i >= 0) { query = url.slice(i + 1); url = url.slice(0, i); }
  if (url.includes(";")) {
    const slash = url.lastIndexOf("/");
    const semi = url.indexOf(";", slash < 0 ? 0 : slash);
    if (semi >= 0) { params = url.slice(semi + 1); url = url.slice(0, semi); }
  }
  return { scheme, netloc, path: url, params, query, fragment };
}

/** ParseResult.hostname: lower case, brackets and port removed, None when empty. */
export function hostname(netloc: string): string | null {
  let h = netloc.slice(netloc.lastIndexOf("@") + 1);
  if (h.startsWith("[")) {
    const end = h.indexOf("]");
    if (end < 0) throw new BadValue("Invalid IPv6 URL");
    h = h.slice(1, end);
  } else {
    const c = h.indexOf(":");
    if (c >= 0) h = h.slice(0, c);
  }
  return h ? h.toLowerCase() : null;
}

/** unquote(s): %XX runs decoded as UTF-8 with U+FFFD for bad bytes; anything else left as is. */
export function unquote(s: string): string {
  if (!s.includes("%")) return s;
  return s.replace(/(?:%[0-9A-Fa-f]{2})+/g, run => {
    const bytes = new Uint8Array(run.length / 3);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(run.slice(i * 3 + 1, i * 3 + 3), 16);
    return new TextDecoder("utf-8").decode(bytes);
  });
}

/** parse_qs(q) reduced to its last value per name, so a repeated name keeps its last value; blank values are dropped. */
export function parseQs(q: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of q.split("&")) {
    const eqAt = part.indexOf("=");
    if (eqAt < 0) continue;
    const v = part.slice(eqAt + 1);
    if (!v) continue;
    out.set(unquote(part.slice(0, eqAt).replace(/\+/g, " ")), unquote(v.replace(/\+/g, " ")));
  }
  return out;
}

const UNRESERVED = /[A-Za-z0-9_.~-]/;

/** quote(s, safe): UTF-8, everything outside letters, digits, _.-~ and `safe` escaped. */
export function quote(s: string, safe = "/"): string {
  let out = "";
  for (const b of new TextEncoder().encode(s)) {
    const c = String.fromCharCode(b);
    out += b < 128 && (UNRESERVED.test(c) || safe.includes(c)) ? c : "%" + b.toString(16).toUpperCase().padStart(2, "0");
  }
  return out;
}

const quotePlus = (s: string) => quote(s, " ").replace(/ /g, "+");

/** urlencode(dict): quote_plus of str() of each key and value, in order. */
export const urlencode = (q: [string, unknown][]) => q.map(([k, v]) => quotePlus(k) + "=" + quotePlus(str(v))).join("&");

// ------------------------------------------------------------------- time

const p2 = (n: number) => String(n).padStart(2, "0");

/** time.strftime with the C locale, local time, for the few formats replies and logs use. */
export function strftime(fmt: string, secs = now()): string {
  const d = new Date(secs * 1000);
  return fmt.replace(/%([YmdeHIMSpb])/g, (_, c: string) => {
    switch (c) {
      case "Y": return String(d.getFullYear());
      case "m": return p2(d.getMonth() + 1);
      case "d": return p2(d.getDate());
      case "H": return p2(d.getHours());
      case "e": return String(d.getDate());
      case "I": return String(d.getHours() % 12 || 12);
      case "p": return d.getHours() < 12 ? "AM" : "PM";
      case "M": return p2(d.getMinutes());
      case "S": return p2(d.getSeconds());
      default: return MON[d.getMonth()]!;
    }
  });
}

/** time.time(), with sub-millisecond precision so rows saved in one millisecond still sort. */
export const now = () => (performance.timeOrigin + performance.now()) / 1000;
