// Prioritisation score factors and formulas (#388) the page and the server share: a plan's task scores
// (web/src/model/score.ts) and an idea's (#390, server/ideas.ts).

export type FactorModel = "rice" | "wsjf";

/** A model's factors in formula order: key, name (also the name of the field Add fields makes) and what it means. */
export const FACTORS: Record<FactorModel, readonly { k: string; l: string; hint: string }[]> = {
  rice: [
    { k: "reach", l: "Reach", hint: "People or events it affects in a period" },
    { k: "impact", l: "Impact", hint: "How much each one gains, e.g. 0.25 to 3" },
    { k: "confidence", l: "Confidence", hint: "How sure you are of the others, in %" },
    { k: "effort", l: "Effort", hint: "The work it takes" },
  ],
  wsjf: [
    { k: "value", l: "Business value", hint: "Value to users or the business" },
    { k: "time", l: "Time criticality", hint: "How much waiting costs" },
    { k: "risk", l: "Risk reduction", hint: "Risk it removes or opportunity it opens" },
    { k: "size", l: "Job size", hint: "The work it takes" },
  ],
};
/** Each model's factor keys in formula order. */
export const SCORE_KEYS: Record<FactorModel, readonly string[]> = { rice: FACTORS.rice.map(f => f.k), wsjf: FACTORS.wsjf.map(f => f.k) };

const round = (n: number) => Math.round(n * 100) / 100;

/** A score from its factors in FACTORS order; null when one is unset or the divisor isn't above 0.
 * RICE: reach × impact × confidence % ÷ effort. WSJF: (value + time criticality + risk reduction) ÷ job size. */
export function scoreFrom(model: FactorModel, v: readonly (number | undefined)[]): number | null {
  if (v.length !== 4 || v.some(x => x === undefined)) return null;
  const [a, b, x, d] = v as [number, number, number, number];
  if (d <= 0) return null;
  return round(model === "rice" ? a * b * (x / 100) / d : (a + b + x) / d);
}
