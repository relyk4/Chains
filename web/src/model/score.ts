// Prioritisation scores (#388): a per-plan scoring model, RICE, WSJF or a weighted sum, over the plan's number custom
// fields (and story points for effort or job size). A task's score is computed, never stored; *Rank by score* seeds the
// priority list (S.prio) from it. Imports only types, so core.ts (norm) can use it.
import type { CField, Item, Plan } from './types';

export type ScoreModel = 'rice' | 'wsjf' | 'custom';
/** Story points as a factor's source, in place of a custom field. */
export const SP_SRC = 'sp';
/** The plan's scoring: the model; f: each factor's source, a number field's id or SP_SRC; w: for the weighted model,
 * each number field's weight (absent or 0: not counted). */
export interface ScoreCfg { model: ScoreModel; f?: Record<string, string>; w?: Record<string, number> }

/** A model's factors in formula order: key, name (also the name of the field Add fields makes) and what it means. */
export const FACTORS: Record<Exclude<ScoreModel, 'custom'>, { k: string; l: string; hint: string }[]> = {
  rice: [
    { k: 'reach', l: 'Reach', hint: 'People or events it affects in a period' },
    { k: 'impact', l: 'Impact', hint: 'How much each one gains, e.g. 0.25 to 3' },
    { k: 'confidence', l: 'Confidence', hint: 'How sure you are of the others, in %' },
    { k: 'effort', l: 'Effort', hint: 'The work it takes' },
  ],
  wsjf: [
    { k: 'value', l: 'Business value', hint: 'Value to users or the business' },
    { k: 'time', l: 'Time criticality', hint: 'How much waiting costs' },
    { k: 'risk', l: 'Risk reduction', hint: 'Risk it removes or opportunity it opens' },
    { k: 'size', l: 'Job size', hint: 'The work it takes' },
  ],
};
export const MODELS: [ScoreModel, string][] = [['rice', 'RICE'], ['wsjf', 'WSJF'], ['custom', 'Weighted fields']];
export const MAX_WEIGHT = 1000;

const isNum = (f: CField | undefined) => f?.type === 'number';

/** A stored setting made whole: an unknown model is none; sources and weights only for number fields the plan has. */
export function normScore(v: unknown, fields: readonly CField[], sid: (x: unknown) => string): ScoreCfg | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as { model?: unknown; f?: unknown; w?: unknown };
  if (s.model !== 'rice' && s.model !== 'wsjf' && s.model !== 'custom') return null;
  const num = new Set(fields.filter(isNum).map(f => f.id)), out: ScoreCfg = { model: s.model };
  if (s.model !== 'custom' && s.f && typeof s.f === 'object') {
    const f: Record<string, string> = {}, src = s.f as Record<string, unknown>;
    for (const { k } of FACTORS[s.model]) { const x = src[k] === SP_SRC ? SP_SRC : sid(src[k]); if (x === SP_SRC || num.has(x)) f[k] = x }
    if (Object.keys(f).length) out.f = f;
  }
  if (s.model === 'custom' && s.w && typeof s.w === 'object') {
    const w: Record<string, number> = {};
    for (const [k, x] of Object.entries(s.w as Record<string, unknown>)) { const id = sid(k), n = Number(x); if (num.has(id) && Number.isFinite(n) && n !== 0) w[id] = Math.max(-MAX_WEIGHT, Math.min(MAX_WEIGHT, n)) }
    if (Object.keys(w).length) out.w = w;
  }
  return out;
}

/** A factor's value on a task: its story points or its number field's; undefined when unset. */
function val(it: Item, src: string | undefined): number | undefined {
  if (!src) return undefined;
  const v = src === SP_SRC ? it.sp : it.custom?.[src];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** A task's score under the plan's model; null for other items, with no model, or when a factor it needs is unset or
 * the divisor isn't above 0. RICE: reach × impact × confidence % ÷ effort. WSJF: (value + time criticality + risk
 * reduction) ÷ job size. Weighted: the sum of weight × value over the weighted fields that have a value. */
export function scoreOf(S: Plan, it: Item): number | null {
  const c = S.score;
  if (!c || it.type !== 'task') return null;
  if (c.model === 'custom') {
    let sum = 0, any = false;
    for (const [id, w] of Object.entries(c.w ?? {})) { const v = val(it, id); if (v !== undefined) { sum += w * v; any = true } }
    return any ? round(sum) : null;
  }
  const v = FACTORS[c.model].map(f => val(it, c.f?.[f.k]));
  if (v.some(x => x === undefined)) return null;
  const [a, b, x, d] = v as [number, number, number, number];
  if (d <= 0) return null;
  return round(c.model === 'rice' ? a * b * (x / 100) / d : (a + b + x) / d);
}
const round = (n: number) => Math.round(n * 100) / 100;

/** The priority list ranked by score: unfinished tasks with a score, highest first (ties keep their rank, then plan
 * order), then the rest of the list as it was. */
export function rankByScore(S: Plan, rank: Readonly<Record<string, number>>): string[] {
  const at = new Map(S.items.map((it, i) => [it.id, i]));
  const pos = (id: string) => rank[id] ?? Number.MAX_SAFE_INTEGER;
  const scored = S.items.flatMap(it => { const s = it.status !== 'done' ? scoreOf(S, it) : null; return s === null ? [] : [{ id: it.id, s }] })
    .sort((a, b) => b.s - a.s || pos(a.id) - pos(b.id) || at.get(a.id)! - at.get(b.id)!);
  const ids = new Set(scored.map(x => x.id));
  return [...scored.map(x => x.id), ...S.prio.filter(id => !ids.has(id))];
}

/** How many unfinished tasks have a score: what Rank by score would put at the top. */
export const scoredCount = (S: Plan) => S.score ? S.items.filter(it => it.status !== 'done' && scoreOf(S, it) !== null).length : 0;

/** The number fields the plan has, which a factor or weight can use. */
export const numFields = (S: Plan) => (S.fields ?? []).filter(isNum);

/** A model as first picked: each factor's source a number field of the same name (any case) if the plan has one, and
 * effort or job size story points otherwise; for the weighted model, no weights yet. */
export function scoreStart(S: Plan, model: ScoreModel): ScoreCfg {
  if (model === 'custom') return { model };
  const by = new Map(numFields(S).map(f => [f.name.toLowerCase(), f.id])), f: Record<string, string> = {};
  for (const x of FACTORS[model]) { const id = by.get(x.l.toLowerCase()) ?? (x.k === 'effort' || x.k === 'size' ? SP_SRC : undefined); if (id) f[x.k] = id }
  return Object.keys(f).length ? { model, f } : { model };
}
