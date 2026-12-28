// Search (#242) and the query language (#387): parsing and the matching rule, shared by the page (the open plan, with
// its computed states and dates, and the views' filters) and the server (other plans, from their stored JSON), so all
// find the same things. A query is words and filters (type:task, status:blocked, owner:jo, release:R2, label:backend,
// sprint:"Sprint 4", pi:"PI 2", plan:"Data platform", late, at-risk) and comparisons on dates and story points
// (due<2027-01-15 on the target end, start>=2027-01-01 the target start, started>2027-01-01 the actual start,
// done<=2027-02-01 the actual end, sp>=5; due:none for none), joined by AND (or nothing), OR and NOT, with parentheses.
// Words and filter values match in any case; a filter's value may be quoted to hold spaces.
import { dayNum } from "./dates";

export const FILTER_KEYS = ["type", "status", "owner", "release", "plan", "label", "sprint", "pi"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
/** Keys compared with <, <=, >, >= or = (':' is =): four dates (YYYY-MM-DD) and story points. */
export const CMP_KEYS = ["due", "start", "started", "done", "sp"] as const;
export type CmpKey = (typeof CMP_KEYS)[number];
export type Op = "<" | "<=" | ">" | ">=" | "=";
/** The longest search, in characters and in terms (words, filters and comparisons); the server refuses longer ones and the page says so. */
export const MAX_Q = 200;
const MAX_WORDS = 10;
export type Node =
  | { t: "and" | "or"; a: Node[] } | { t: "not"; a: Node } | { t: "w"; w: string } | { t: "f"; k: FilterKey; v: string }
  | { t: "cmp"; k: CmpKey; op: Op; v: string } | { t: "late" } | { t: "risk" };
/** expr: the whole query, null when empty. words, f, late and risk: its terms not under NOT, for ranking, snippets and
 * the search box's chips. adv: it uses OR, NOT or a comparison. err: what couldn't be read, '' when all could. */
export interface Query { words: string[]; f: Partial<Record<FilterKey, string>>; late: boolean; risk: boolean; expr: Node | null; adv: boolean; err: string }

/** What a type: filter may say, to the stored type. */
const TYPES: Record<string, string> = {
  task: "task", tasks: "task", feature: "feat", feat: "feat", features: "feat", objective: "obj", obj: "obj", objectives: "obj",
  milestone: "ms", ms: "ms", milestones: "ms", external: "ext", ext: "ext", externals: "ext", release: "rel", releases: "rel",
  decision: "dec", dec: "dec", decisions: "dec", raid: "raid",
};
const isKey = <K extends string>(ks: readonly K[], k: string): k is K => (ks as readonly string[]).includes(k);

type Tok = { k: "(" | ")" | "and" | "or" | "not" } | { k: "t"; n: Node };
/** One term: a filter or comparison (an unknown key, or a comparison that isn't one, is a word), late, at-risk or a word. */
function term(key: string | undefined, op: string | undefined, val: string, raw: string, bad: string[]): Node | null {
  if (key) {
    const k = key.toLowerCase(), v = val.trim().toLowerCase();
    if (isKey(FILTER_KEYS, k) && op === ":") return v ? { t: "f", k, v } : null;
    if (isKey(CMP_KEYS, k)) {
      const o = (op === ":" ? "=" : op) as Op;
      if (v === "none" && o === "=") return { t: "cmp", k, op: o, v: "" };
      // A date must be a real day: 2027-13-45 is refused like due<banana, not compared as text.
      if (k === "sp" ? Number.isFinite(Number(v)) && v !== "" : dayNum(v) !== null) return { t: "cmp", k, op: o, v };
      bad.push(raw); return null;
    }
  }
  const w = raw.trim().toLowerCase().replace(/^"|"$/g, "");
  return !w ? null : w === "late" ? { t: "late" } : w === "at-risk" || w === "atrisk" ? { t: "risk" } : { t: "w", w };
}
/** A query's pieces: a parenthesis, key-operator-value (quoted or not), a quoted phrase or a word. */
const PIECES = /([()])|(\w+)(<=|>=|<|>|=|:)(?:"([^"]*)"?|([^\s()]*))|"([^"]*)"?|([^\s()]+)/g;
/** The query with its sprint:"old" filters naming the new (#746), by `names` of old to new, whatever the case; as it was
 * when a new name can't be written in a query or the query would then be too long to run. A filter on part of a name
 * stays: it wasn't this sprint's. `hit` hears each old name changed. */
export function renameInQuery(q: string, names: ReadonlyMap<string, string>, hit?: (from: string) => void): string {
  const by = new Map([...names].filter(([, to]) => !to.includes('"')).map(n => [n[0].trim().toLowerCase(), n])), was: string[] = [];
  const out = q.replace(PIECES, (m, _p, key?: string, op?: string, quoted?: string, bare?: string) => {
    const n = key?.toLowerCase() === "sprint" && op === ":" ? by.get((quoted ?? bare ?? "").trim().toLowerCase()) : undefined;
    if (!n) return m;
    was.push(n[0]);
    return `${key}:"${n[1]}"`;
  });
  if (out.length > MAX_Q) return q;
  if (hit) was.forEach(hit);
  return out;
}
function lex(s: string, bad: string[]): Tok[] {
  const out: Tok[] = [];
  for (const m of s.matchAll(PIECES)) {
    if (m[1]) { out.push({ k: m[1] as "(" | ")" }); continue }
    const word = m[7];
    // Only upper-case AND, OR and NOT join terms, so "and" and "or" stay searchable words.
    if (word === "AND" || word === "OR" || word === "NOT") { out.push({ k: word.toLowerCase() as "and" | "or" | "not" }); continue }
    const n = m[2] ? term(m[2], m[3], m[4] ?? m[5] ?? "", m[0], bad) : term(undefined, undefined, "", m[6] ?? word ?? "", bad);
    if (n) out.push({ k: "t", n });
  }
  return out;
}
/** or := and (OR and)*; and := unary ([AND] unary)*; unary := NOT unary | ( or ) | term. A missing ) closes at the end;
 * a stray ), AND or OR with nothing to join is skipped. */
function parse(ts: Tok[]): Node | null {
  let i = 0;
  const join = (t: "and" | "or", a: Node[]): Node | null => a.length > 1 ? { t, a } : a[0] ?? null;
  const unary = (): Node | null => {
    const x = ts[i]; if (!x) return null;
    if (x.k === "not") { i++; const a = unary(); return a && { t: "not", a } }
    if (x.k === "(") { i++; const a = or(); if (ts[i]?.k === ")") i++; return a }
    if (x.k === "t") { i++; return x.n }
    return null;
  };
  const and = (): Node | null => {
    const a: Node[] = [];
    for (;;) {
      const x = ts[i]; if (!x || x.k === ")" || x.k === "or") break;
      if (x.k === "and") { i++; continue }
      const n = unary(); if (n) a.push(n);
    }
    return join("and", a);
  };
  const or = (): Node | null => {
    const a: Node[] = [];
    for (;;) { const n = and(); if (n) a.push(n); if (ts[i]?.k !== "or") break; i++ }
    return join("or", a);
  };
  const a: Node[] = [];
  while (i < ts.length) { const n = or(); if (n) a.push(n); if (ts[i]?.k === ")") i++ }
  return join("and", a);
}

/** Reads a query. An unknown key is a word; a date (a real day) or SP comparison that isn't one is left out and named in err. */
export function parseQuery(s: string): Query {
  // A query past the limit isn't read at all (tooLong() says so), so a long one costs nothing.
  if (s.length > MAX_Q) return { words: [], f: {}, late: false, risk: false, expr: null, adv: false, err: TOO_LONG };
  const bad: string[] = [], expr = parse(lex(s, bad));
  const q: Query = { words: [], f: {}, late: false, risk: false, expr, adv: false, err: bad.length ? `Not understood: ${bad.join(", ")}. Dates are YYYY-MM-DD; sp takes a number.` : "" };
  const walk = (n: Node, neg: boolean) => {
    if (n.t === "and" || n.t === "or") { if (n.t === "or") q.adv = true; n.a.forEach(x => walk(x, neg)); return }
    if (n.t === "not") { q.adv = true; walk(n.a, true); return }
    if (n.t === "cmp") q.adv = true;
    if (neg) return;
    if (n.t === "w") q.words.push(n.w); else if (n.t === "f") q.f[n.k] = n.v; else if (n.t === "late") q.late = true; else if (n.t === "risk") q.risk = true;
  };
  if (expr) walk(expr, false);
  return q;
}

/** The terms in a query, for its length limit. */
const terms = (n: Node | null): number => !n ? 0 : n.t === "and" || n.t === "or" ? n.a.reduce((s, x) => s + terms(x), 0) : n.t === "not" ? terms(n.a) : 1;
/** Whether a query has a word anywhere (under NOT too): only then are notes worth reading. */
export const hasWords = (n: Node | null): boolean => !!n && (n.t === "w" || (n.t === "and" || n.t === "or" ? n.a.some(hasWords) : n.t === "not" && hasWords(n.a)));
export const tooLong = (raw: string, q: Query) => raw.length > MAX_Q || terms(q.expr) > MAX_WORDS;
export const TOO_LONG = `A search can be at most ${MAX_Q} characters and ${MAX_WORDS} words`;

/** The stored type a type: filter names, or the filter itself when it names none (so it matches nothing). */
export const typeOf = (v: string) => TYPES[v] ?? v;

/** The query has nothing in it. */
export const isEmpty = (q: Query) => !q.expr;
/** The query narrows to items (filters, comparisons, late, at-risk or operators), so plans and people don't match it. */
export const itemOnly = (q: Query) => q.adv || q.late || q.risk || Object.keys(q.f).some(k => k !== "plan");

/** One findable thing, in lower case: hay is what words match (name, ids, owner, team…); notes are searched too. Dates
 * are YYYY-MM-DD, '' or absent for none. status lists every name its status goes by. */
export interface Fields {
  type: string; status: string[]; owner: string; release: string; plan: string; hay: string; notes: string; late?: boolean; risk?: boolean;
  labels?: string[]; sprint?: string; pi?: string; due?: string; start?: string; started?: string; done?: string; sp?: number;
}

function cmp(x: Fields, k: CmpKey, op: Op, v: string): boolean {
  const have = k === "sp" ? x.sp : x[k] || undefined;
  if (v === "") return have === undefined;
  if (have === undefined) return false;
  const c = k === "sp" ? (have as number) - Number(v) : (have as string) < v ? -1 : (have as string) > v ? 1 : 0;
  return op === "<" ? c < 0 : op === "<=" ? c <= 0 : op === ">" ? c > 0 : op === ">=" ? c >= 0 : c === 0;
}
function hold(x: Fields, n: Node): boolean {
  switch (n.t) {
    case "and": return n.a.every(y => hold(x, y));
    case "or": return n.a.some(y => hold(x, y));
    case "not": return !hold(x, n.a);
    case "w": return x.hay.includes(n.w) || x.notes.includes(n.w);
    case "late": return !!x.late;
    case "risk": return !!x.risk;
    case "cmp": return cmp(x, n.k, n.op, n.v);
    case "f": {
      const v = n.v;
      switch (n.k) {
        case "type": return typeOf(v) === x.type;
        case "status": return x.status.some(s => s.startsWith(v));
        case "label": return (x.labels ?? []).some(l => l.includes(v));
        case "sprint": case "pi": return (x[n.k] ?? "").toLowerCase().includes(v);
        default: return x[n.k].includes(v);
      }
    }
  }
}
export const matches = (x: Fields, q: Query): boolean => !q.expr || hold(x, q.expr);

/** A short piece of the notes starting just before the first word found there but not in hay; '' when the notes add nothing. */
export function snippet(notes: string, hay: string, words: string[], len = 90, lead = 20): string {
  const lo = notes.toLowerCase(), w = words.find(w => !hay.includes(w) && lo.includes(w));
  if (!w) return "";
  const at = lo.indexOf(w), from = Math.max(0, at - Math.min(lead, Math.max(0, len - w.length))), to = Math.min(notes.length, from + len);
  return (from ? "…" : "") + notes.slice(from, to).replace(/\s+/g, " ").trim() + (to < notes.length ? "…" : "");
}
