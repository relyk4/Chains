// Prioritisation score formulas (#388) the page and the server share: a plan's task scores (web/src/model/score.ts)
// and an idea's (#390, server/ideas.ts).

/** Each model's factor keys in formula order. */
export const SCORE_KEYS = { rice: ["reach", "impact", "confidence", "effort"], wsjf: ["value", "time", "risk", "size"] } as const;
export type FactorModel = keyof typeof SCORE_KEYS;

const round = (n: number) => Math.round(n * 100) / 100;

/** A score from its factors in SCORE_KEYS order; null when one is unset or the divisor isn't above 0.
 * RICE: reach × impact × confidence % ÷ effort. WSJF: (value + time criticality + risk reduction) ÷ job size. */
export function scoreFrom(model: FactorModel, v: readonly (number | undefined)[]): number | null {
  if (v.length !== 4 || v.some(x => x === undefined)) return null;
  const [a, b, x, d] = v as [number, number, number, number];
  if (d <= 0) return null;
  return round(model === "rice" ? a * b * (x / 100) / d : (a + b + x) / d);
}
