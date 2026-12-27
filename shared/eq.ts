// Equality of JSON values, for the server (is a save a change?) and the page's model (did a sync change anything?).
const dict = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const at = (o: Record<string, unknown>, k: string) => (Object.hasOwn(o, k) ? o[k] : undefined);

/** Equality for JSON values: objects ignore key order, true equals 1, and a key holding undefined is absent, as JSON
 * writes it. */
export function eq(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const sa = typeof a, sb = typeof b;
  if ((sa === "number" || sa === "boolean") && (sb === "number" || sb === "boolean")) return Number(a) === Number(b);
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => eq(x, b[i]));
  return dict(a) && dict(b) && Object.keys(a).every(k => eq(a[k], at(b, k))) && Object.keys(b).every(k => Object.hasOwn(a, k) || b[k] === undefined);
}
