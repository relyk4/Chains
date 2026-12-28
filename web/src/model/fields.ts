// Custom fields (#360, decision 112): the plan's optional `fields` list and each item's optional `custom` values, keyed
// by field id. norm() runs normFields() and normCustom(); the editor, Grid, export, import and live sync read them here.
// Imports no other model module, so core.ts can use it without an import cycle.
import type { CField, CFieldType, CValue, Item, Plan } from './types';

export const CF_TYPES: [CFieldType, string][] = [['text', 'Text'], ['number', 'Number'], ['date', 'Date'], ['select', 'Choice from a list']];
export const MAX_FIELDS = 50, CF_NAME = 80, CF_TEXT = 20000, CF_OPT = 120, MAX_OPTS = 100;
/** A Grid column key for a custom field: 'cf:' and its id. */
export const CF = 'cf:';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** A select field's choices: trimmed, unique (ignoring case), none empty. */
export const cfOpts = (v: unknown): string[] => {
  const seen = new Set<string>(), out: string[] = [];
  for (const x of Array.isArray(v) ? v : []) { const s = String(x ?? '').trim().slice(0, CF_OPT), k = s.toLowerCase(); if (s && !seen.has(k)) { seen.add(k); out.push(s) } if (out.length === MAX_OPTS) break }
  return out;
};
/** The stored fields made whole: ids kept to [\w-]{1,64} (sid), names on one line, unknown types read as text. */
export function normFields(v: unknown, sid: (x: unknown) => string): CField[] {
  const seen = new Set<string>(), out: CField[] = [];
  for (const f of Array.isArray(v) ? v : []) {
    if (!f || typeof f !== 'object' || !(f as CField).id) continue;
    const x = f as Record<string, unknown>, id = sid(x.id);
    if (seen.has(id)) continue; seen.add(id);
    const type = CF_TYPES.some(t => t[0] === x.type) ? x.type as CFieldType : 'text';
    const o: CField = { id, name: String(x.name ?? '').replace(/\s+/g, ' ').trim().slice(0, CF_NAME) || 'Untitled field', type };
    if (type === 'select') o.options = cfOpts(x.options);
    out.push(o);
    if (out.length === MAX_FIELDS) break;
  }
  return out;
}

/** Why cfParse() took nothing for field f. */
export const cfWhy = (f: CField) => f.type === 'number' ? `${f.name} takes a number.` : f.type === 'date' ? `${f.name} takes a date.` : `${f.name} is one of: ${(f.options ?? []).join(', ') || 'no choices yet'}.`;
/** A value for field f from a stored value or typed text: '' when empty (the value is cleared), null when it doesn't fit
 * the field (not a number, not a YYYY-MM-DD date, not one of the choices). */
export function cfParse(f: CField, raw: unknown): CValue | null {
  if (raw === null || raw === undefined) return '';
  if (f.type === 'number') {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    const s = String(raw).trim(); if (!s) return '';
    const n = Number(s); return Number.isFinite(n) ? n : null;
  }
  const s = typeof raw === 'string' ? raw : String(raw);
  if (!s.trim()) return '';
  if (f.type === 'date') return ISO.test(s.trim()) ? s.trim() : null;
  if (f.type === 'select') { const t = s.trim().toLowerCase(); return f.options?.find(o => o.toLowerCase() === t) ?? null }
  return s.slice(0, CF_TEXT);
}
/** An item's stored values made whole: only fields the plan has, each value fitting its field; undefined when none. */
export function normCustom(v: unknown, fields: readonly CField[]): Record<string, CValue> | undefined {
  if (!v || typeof v !== 'object' || !fields.length) return undefined;
  const o: Record<string, CValue> = {}, raw = v as Record<string, unknown>;
  for (const f of fields) if (Object.hasOwn(raw, f.id)) { const x = cfParse(f, raw[f.id]); if (x !== '' && x !== null) o[f.id] = x }
  return Object.keys(o).length ? o : undefined;
}
/** Sets (or with '' clears) one value on an item, dropping `custom` once it's empty. */
export function setCustom(it: Item, id: string, v: CValue) {
  if (v === '') { if (it.custom) { delete it.custom[id]; if (!Object.keys(it.custom).length) delete it.custom } }
  else (it.custom ??= {})[id] = v;
}
/** A value as text: numbers in plain digits, dates as YYYY-MM-DD; '' when unset. */
export const cfText = (it: Item, f: CField) => { const v = it.custom?.[f.id]; return v === undefined ? '' : String(v) };
/** The plan's field with this name, ignoring case and spaces at the ends. */
export const cfNamed = (S: Plan, name: string) => { const n = name.trim().toLowerCase(); return S.fields?.find(f => f.name.toLowerCase() === n) };
/** The field a Grid column key names, if the plan still has it. */
export const cfOfKey = (S: Plan, k: string) => k.startsWith(CF) ? S.fields?.find(f => f.id === k.slice(CF.length)) : undefined;
