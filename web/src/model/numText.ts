// A typed number (#584): the one check every number field uses, so a value it can't hold is refused with the field's
// message rather than changed to fit (-3 to 0, 1000 to 999). Pure.

/** Typed text as a number from min to max in whole steps of `step` (1: whole numbers, 0.5: halves, 0: any number);
 * null when it isn't one, blank included. */
export function numIn(s: string, min: number, max: number, step = 1): number | null {
  const t = s.trim(), n = Number(t);
  if (!t || !Number.isFinite(n) || n < min || n > max) return null;
  if (!step) return n;
  const k = n / step;
  return Math.abs(k - Math.round(k)) < 1e-9 ? n : null;
}
