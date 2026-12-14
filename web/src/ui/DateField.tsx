// A date field drawn by the design system (docs/DESIGN.md, Date field): a text input that takes a typed date in the
// formats Import reads, a calendar popover on Radix Popover following the WAI-ARIA date picker dialog pattern, and a
// clear button. Weeks start on Monday, as the Gantt's week columns do. Values are YYYY-MM-DD or '' (no date).
import * as PO from '@radix-ui/react-popover';
import { useEffect, useLayoutEffect, useRef, useState, type FocusEventHandler, type KeyboardEvent, type KeyboardEventHandler, type ReactNode, type Ref } from 'react';
import { dn, dObj, DOW, MONTHS } from '../model/core';
import { isoDay, MON, today, weekday as wd, ymdNum } from '../../../shared/dates';
import { Ico } from './Icon';
import { inFlow, POP_PAD, usePopClass } from './menus';
import { Tip } from './Tip';

type Data = Partial<Record<`data-${string}`, string>>;
const monthStart = (n: number) => { const d = dObj(n); return ymdNum(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) };
/** The same day of the month `k` months on, kept inside the shorter month. */
function addMonths(n: number, k: number) {
  const d = dObj(n), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1 + k, last = dObj(ymdNum(y, m + 1, 0)).getUTCDate();
  return ymdNum(y, m, Math.min(d.getUTCDate(), last));
}
const longDate = (n: number) => { const d = dObj(n); return `${DOW[wd(n)]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}` };
const MON3 = MON.map(m => m.toLowerCase());
/** Year, month (1-12) and day as a date, or '' when that day doesn't exist (Feb 31, month 13) or is out of range. */
function ymd(y: number, m: number, d: number) {
  const n = ymdNum(y, m, d), t = dObj(n);
  return y >= 1900 && y <= 2200 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? isoDay(n) : '';
}
/**
 * Typed text as a date: ISO (2026-12-24), M/D/YYYY (D/M/YYYY when the first part can't be a month), or a month name
 * with the day (24 Dec 2026, Dec 24 2026). A day that doesn't exist is refused, never rolled over. Without a year
 * (Dec 24, 12/24) it's the next time that day comes, today included. While typing only text with a four-digit year
 * counts, so "1/2/20" or "Dec 2" isn't saved halfway through.
 */
export function readDate(s: string, typing: boolean, min?: string, max?: string): string | null {
  const t = s.trim().toLowerCase(); if (!t) return '';
  let y: number | null = null, mo: number, d: number, r: RegExpMatchArray | null;
  if ((r = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +r[1]!; mo = +r[2]!; d = +r[3]! }
  else if ((r = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/))) { const a = +r[1]!, b = +r[2]!; [mo, d] = a > 12 ? [b, a] : [a, b]; if (r[3]) y = r[3].length === 2 ? 2000 + +r[3] : +r[3] }
  else if ((r = t.match(/^(\d{1,2})[\s-]+([a-z]{3})[a-z]*\.?(?:[\s,-]+(\d{4}))?$/))) { d = +r[1]!; mo = MON3.indexOf(r[2]!) + 1; if (r[3]) y = +r[3] }
  else if ((r = t.match(/^([a-z]{3})[a-z]*\.?[\s-]+(\d{1,2})(?:[\s,-]+(\d{4}))?$/))) { mo = MON3.indexOf(r[1]!) + 1; d = +r[2]!; if (r[3]) y = +r[3] }
  else return null;
  if (typing && (y === null || !/\d{4}/.test(t))) return null;
  let v: string;
  if (y !== null) v = ymd(y, mo, d);
  else { const now = today(), ty = +now.slice(0, 4); v = ymd(ty, mo, d); if (v && v < now) v = ymd(ty + 1, mo, d); if (!v) v = ymd(ty + 1, mo, d) }
  return v && (!min || v >= min) && (!max || v <= max) ? v : null;
}

/**
 * onChange runs while typing whenever the text is a whole date (for soft() edits) and on a pick or clear; onCommit when
 * the field commits (blur or Enter, the native change event), a day is picked or the date cleared. A text that isn't a
 * date when the field commits goes back to the last value. onFocus also runs as the calendar opens, so a picked date
 * has its undo snapshot. `label` names the input alone (give it an id); without one, use aria-label. onRefuse runs when
 * the committed text is a date outside min and max, so the caller can say why it went back.
 */
export function DateField({ value, onChange, onCommit, onFocus, onRefuse, min, max, clearable = true, label, ref, id, disabled, ...rest }: {
  label?: ReactNode; value: string; onChange?: (v: string) => void; onCommit?: (v: string) => void; onFocus?: () => void; onRefuse?: () => void; min?: string; max?: string;
  clearable?: boolean; ref?: Ref<HTMLInputElement>; id?: string; disabled?: boolean; placeholder?: string; 'aria-label'?: string;
  'aria-describedby'?: string; onKeyDown?: KeyboardEventHandler<HTMLInputElement>; onBlur?: FocusEventHandler<HTMLInputElement>;
} & Data) {
  const inp = useRef<HTMLInputElement>(null), cb = useRef({ value, onChange, onCommit, onRefuse, min, max });
  const [open, setOpen] = useState(false), cls = usePopClass('menu dcal');
  useLayoutEffect(() => { cb.current = { value, onChange, onCommit, onRefuse, min, max } });
  // Show the value when it changed elsewhere (Undo, Use today), but not over a typed text that already means it.
  useEffect(() => { const el = inp.current!; if (readDate(el.value, false) !== value) el.value = value }, [value]);
  useEffect(() => {
    const el = inp.current!;
    el.onchange = () => {
      const c = cb.current, v = readDate(el.value, false, c.min, c.max);
      if (v === null) { if (readDate(el.value, false)) c.onRefuse?.(); el.value = c.value; return }
      el.value = v; if (v !== c.value) c.onChange?.(v); c.onCommit?.(v);
    };
    return () => { el.onchange = null };
  }, []);
  const put = (v: string) => { const el = inp.current!; el.value = v; if (v !== value) onChange?.(v); onCommit?.(v) };
  const setRef = (el: HTMLInputElement | null) => { inp.current = el; if (typeof ref === 'function') ref(el); else if (ref) ref.current = el };
  const field = <PO.Root open={open} onOpenChange={o => { if (o) onFocus?.(); setOpen(o) }}>
    <PO.Anchor asChild><span className="datef">
      <input {...rest} ref={setRef} id={id} type="text" defaultValue={value} disabled={disabled} autoComplete="off" spellCheck={false}
        placeholder={rest.placeholder ?? 'YYYY-MM-DD'} onFocus={onFocus}
        onChange={e => { const v = readDate(e.currentTarget.value, true, min, max); if (v !== null && v !== value) onChange?.(v) }} />
      {clearable && value && !disabled ? <Tip tip="Clear date"><button type="button" className="datef-b" aria-label="Clear date" onClick={() => { onFocus?.(); put(''); inp.current!.focus() }}><Ico n="x" /></button></Tip> : null}
      <Tip tip="Pick from a calendar"><PO.Trigger asChild><button type="button" className="datef-b" aria-label={'Choose date' + (value ? ', ' + longDate(dn(value)!) : '')} disabled={disabled}><Ico n="calendar" /></button></PO.Trigger></Tip>
    </span></PO.Anchor>
    <PO.Portal>
      <PO.Content className={cls} role="dialog" aria-label="Choose date" side="bottom" align="end" sideOffset={4} collisionPadding={POP_PAD} style={inFlow('popover')}
        onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => { e.preventDefault(); inp.current?.focus() }}>
        <Calendar value={value} min={min} max={max} onPick={v => { put(v); setOpen(false) }} />
      </PO.Content>
    </PO.Portal>
  </PO.Root>;
  // A label of its own, pointed at the input: a wrapping one would also take in the buttons' names.
  return label ? <div className="field"><label htmlFor={id}>{label}</label>{field}</div> : field;
}

/** The month grid: one focusable day (roving tabindex), moved by arrows, PageUp/PageDown (Shift for a year), Home/End. */
function Calendar({ value, min, max, onPick }: { value: string; min?: string; max?: string; onPick: (v: string) => void }) {
  const tdy = dn(today())!, lo = min ? dn(min) : null, hi = max ? dn(max) : null;
  const clamp = (n: number) => Math.min(hi ?? Infinity, Math.max(lo ?? -Infinity, n));
  const [focus, setFocus] = useState(() => clamp(dn(value) ?? tdy));
  const grid = useRef<HTMLTableElement>(null), ms = monthStart(focus), first = ms - wd(ms), m = dObj(ms).getUTCMonth();
  useLayoutEffect(() => { grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus() }, [focus]);
  const off = (n: number) => (lo !== null && n < lo) || (hi !== null && n > hi);
  const key = (e: KeyboardEvent) => {
    const k = e.key, mv: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -wd(focus), End: 6 - wd(focus) };
    let n: number | null = k in mv ? focus + mv[k]! : k === 'PageUp' || k === 'PageDown' ? addMonths(focus, (k === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1)) : null;
    if (n === null) { if ((k === 'Enter' || k === ' ') && !off(focus)) { e.preventDefault(); onPick(isoDay(focus)) } return }
    e.preventDefault(); n = clamp(n); setFocus(n);
  };
  const weeks = [0, 1, 2, 3, 4, 5].map(w => [0, 1, 2, 3, 4, 5, 6].map(d => first + w * 7 + d));
  const label = `${MONTHS[m]} ${dObj(ms).getUTCFullYear()}`;
  return <>
    <div className="dcal-hd">
      <Tip tip="Previous month"><button type="button" className="btn icon quiet sm" aria-label="Previous month" onClick={() => setFocus(clamp(addMonths(focus, -1)))}><Ico n="chev-left" /></button></Tip>
      <h3 id="dcal-l" aria-live="polite">{label}</h3>
      <Tip tip="Next month"><button type="button" className="btn icon quiet sm" aria-label="Next month" onClick={() => setFocus(clamp(addMonths(focus, 1)))}><Ico n="chev-right" /></button></Tip>
    </div>
    <table ref={grid} role="grid" aria-labelledby="dcal-l" onKeyDown={key}>
      <thead><tr>{DOW.map(d => <th key={d} scope="col" abbr={d}>{d.slice(0, 2)}</th>)}</tr></thead>
      <tbody>{weeks.map(wk => <tr key={wk[0]}>{wk.map(n => {
        const v = isoDay(n), cls = [dObj(n).getUTCMonth() !== m && 'out', n === tdy && 'tdy'].filter(Boolean).join(' ');
        return <td key={n} data-date={v} className={cls || undefined} tabIndex={n === focus ? 0 : -1} aria-selected={v === value} aria-current={n === tdy ? 'date' : undefined}
          aria-disabled={off(n) || undefined} aria-label={longDate(n)} onClick={() => { if (!off(n)) onPick(v) }}>{dObj(n).getUTCDate()}</td>;
      })}</tr>)}</tbody>
    </table>
    <div className="dcal-ft"><button type="button" className="btn sm" disabled={off(tdy)} onClick={() => onPick(isoDay(tdy))}>Today</button></div>
  </>;
}
