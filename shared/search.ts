// Search (#242): the query language and the matching rule, shared by the page (the open plan, with its computed
// states and dates) and the server (other plans, from their stored JSON), so both find the same things.
// A query is words plus filters: type:task, status:blocked, owner:jo, release:R2, label:backend, plan:"Data platform", late, at-risk.
// Every word must appear somewhere (case-insensitive); every filter must hold.

export const FILTER_KEYS = ["type", "status", "owner", "release", "plan", "label"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export interface Query { words: string[]; f: Partial<Record<FilterKey, string>>; late: boolean; risk: boolean }

/** What a type: filter may say, to the stored type. */
const TYPES: Record<string, string> = {
  task: "task", tasks: "task", feature: "feat", feat: "feat", features: "feat", objective: "obj", obj: "obj", objectives: "obj",
  milestone: "ms", ms: "ms", milestones: "ms", external: "ext", ext: "ext", externals: "ext", release: "rel", releases: "rel",
  decision: "dec", dec: "dec", decisions: "dec", raid: "raid",
};

/** Split a query into words and filters. A filter's value may be quoted to hold spaces; an unknown key is a word. */
export function parseQuery(s: string): Query {
  const q: Query = { words: [], f: {}, late: false, risk: false };
  for (const m of s.toLowerCase().matchAll(/(\w+):(?:"([^"]*)"?|(\S*))|"([^"]*)"?|(\S+)/g)) {
    const key = m[1], val = (m[2] ?? m[3] ?? "").trim();
    if (key && (FILTER_KEYS as readonly string[]).includes(key)) { if (val) q.f[key as FilterKey] = val; continue }
    const w = m[1] ? m[0] : (m[4] ?? m[5] ?? "").trim();
    if (w === "late") q.late = true;
    else if (w === "at-risk" || w === "atrisk") q.risk = true;
    else if (w) q.words.push(w);
  }
  return q;
}

/** The longest search, in characters and in words plus filters; the server refuses longer ones and the page says so. */
const MAX_Q = 200, MAX_WORDS = 10;
export const tooLong = (raw: string, q: Query) => raw.length > MAX_Q || q.words.length + Object.keys(q.f).length > MAX_WORDS;
export const TOO_LONG = `A search can be at most ${MAX_Q} characters and ${MAX_WORDS} words`;

/** The stored type a type: filter names, or the filter itself when it names none (so it matches nothing). */
export const typeOf = (v: string) => TYPES[v] ?? v;

/** The query has nothing in it. */
export const isEmpty = (q: Query) => !q.words.length && !Object.keys(q.f).length && !q.late && !q.risk;

/** One findable thing, in lower case: hay is what words match (name, ids, owner, team…); notes are searched too. */
export interface Fields { type: string; status: string[]; owner: string; release: string; plan: string; hay: string; notes: string; late?: boolean; risk?: boolean; labels?: string[] }

export function matches(x: Fields, q: Query): boolean {
  const { f } = q;
  if (f.type && typeOf(f.type) !== x.type) return false;
  if (f.status && !x.status.some(s => s.startsWith(f.status!))) return false;
  if (f.owner && !x.owner.includes(f.owner)) return false;
  if (f.release && !x.release.includes(f.release)) return false;
  if (f.plan && !x.plan.includes(f.plan)) return false;
  if (f.label && !(x.labels ?? []).some(l => l.includes(f.label!))) return false;
  if (q.late && !x.late) return false;
  if (q.risk && !x.risk) return false;
  return q.words.every(w => x.hay.includes(w) || x.notes.includes(w));
}

/** A short piece of the notes starting just before the first word found there but not in hay; '' when the notes add nothing. */
export function snippet(notes: string, hay: string, words: string[], len = 90, lead = 20): string {
  const lo = notes.toLowerCase(), w = words.find(w => !hay.includes(w) && lo.includes(w));
  if (!w) return "";
  const at = lo.indexOf(w), from = Math.max(0, at - Math.min(lead, Math.max(0, len - w.length))), to = Math.min(notes.length, from + len);
  return (from ? "…" : "") + notes.slice(from, to).replace(/\s+/g, " ").trim() + (to < notes.length ? "…" : "");
}
