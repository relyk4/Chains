// A date field drawn by the design system (docs/DESIGN.md, Date field): a text input that takes a typed date in the
// formats Import reads, a calendar popover on Radix Popover following the WAI-ARIA date picker dialog pattern, and a
// clear button. Weeks start on Monday, as the Gantt's week columns do. Values are YYYY-MM-DD or '' (no date); the box
// shows one as the app writes dates, always with its year (Nov 21, 2026, decision 267).
import * as PO from '@radix-ui/react-popover';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEventHandler, type KeyboardEvent, type KeyboardEventHandler, type ReactNode, type Ref } from 'react';
import { dn, dObj, DOW, MONTHS } from '../model/core';
import { DATE_NEEDED, dateWhy, readDate } from '../model/dateText';
import { isoDay, today, weekday as wd, yearDay, ymdNum } from '../../../shared/dates';
import { FieldErr } from './fields';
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
/** A value as the box shows it. */
const show = (v: string) => v && yearDay(v);
const NO_MARK = { why: '', value: '' };
const longDate = (n: number) => { const d = dObj(n); return `${DOW[wd(n)]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}` };
/**
 * onChange runs while typing at the text's end whenever it is a whole date (for soft() edits) and on a pick or clear; onCommit when
 * the field commits (blur or Enter, the native change event), a day is picked or the date cleared. Text that isn't a
 * date (#613), a date that can't be (Feb 31, month 13, #578) or one outside min and max is refused when the field
 * commits: the typed text stays, marked, with a message saying what the field takes (`outside` for a date outside
 * min..max, else the range), and the date from before the typing is put back if typing had changed it. `check` is the
 * field's own rule (an end after its start, #612): the message for a date it refuses, '' for one it takes; a picked
 * day goes through it too. A `required` field has no clear button and refuses being left empty. With onRefuse the
 * caller says why instead (the Grid's toast) and no message shows. A refused text also makes the input invalid to its
 * form (#826), so a dialog's Save doesn't submit the date from before: the browser stops it and the field gets focus. A
 * button that uses a date field's value therefore submits a <form> around both. onFocus also runs as the calendar opens, so a
 * picked date has its undo snapshot. `typed` is text the field opens with as if typed over the value (a Grid cell's
 * first key). `label` names the input alone (give it an id); without one, use aria-label.
 */
export function DateField({ value, onChange, onCommit, onFocus, onRefuse, min, max, outside, check, required, clearable = !required, typed, label, ref, id, disabled, ...rest }: {
  label?: ReactNode; value: string; onChange?: (v: string) => void; onCommit?: (v: string) => void; onFocus?: () => void; onRefuse?: (why: string) => void; min?: string; max?: string;
  outside?: string; check?: (v: string) => string; required?: boolean; clearable?: boolean; typed?: string; ref?: Ref<HTMLInputElement>; id?: string; disabled?: boolean; placeholder?: string; 'aria-label'?: string;
  'aria-describedby'?: string; 'aria-invalid'?: boolean; onKeyDown?: KeyboardEventHandler<HTMLInputElement>; onBlur?: FocusEventHandler<HTMLInputElement>;
} & Data) {
  const inp = useRef<HTMLInputElement>(null), cb = useRef({ value, onChange, onCommit, onRefuse, min, max, outside, check, required });
  // from: the value before this edit's typing; keep: a value put back after a refusal, which leaves the typed text up;
  // refused: the text refused and why, so the mark goes while the text is another and is back if it's typed again.
  const from = useRef<string | null>(typed === undefined ? null : value), shown = useRef(value), keep = useRef<string | null>(null), refused = useRef({ text: '', why: '' });
  const [open, setOpen] = useState(false), [mark, setMark] = useState(NO_MARK), cls = usePopClass('menu dcal'), uid = useId(), errId = (id ?? uid) + '-err';
  useLayoutEffect(() => { cb.current = { value, onChange, onCommit, onRefuse, min, max, outside, check, required } });
  /** What the text means now: its date, or why it's refused. */
  const read = (text: string) => {
    const c = cb.current, empty = c.required && !text.trim(), v = empty ? null : readDate(text, false, c.min, c.max);
    return { v, why: empty ? DATE_NEEDED : v === null ? dateWhy(text, c.min, c.max, c.outside) : v && c.check ? c.check(v) : '' };
  };
  // value: what the field held when it refused. Another value since (Undo, a quick pick) replaced the refused text.
  if (mark.why && mark.value !== value) setMark(NO_MARK);
  const bad = mark.why;
  useLayoutEffect(() => { inp.current!.setCustomValidity(bad) }, [bad]);
  // Show the value when it changed elsewhere (Undo, Use today), but not over a typed text that already means it.
  useEffect(() => {
    const el = inp.current!;
    if (shown.current === value) return;
    shown.current = value;
    if (keep.current === value) { keep.current = null; return }
    if (readDate(el.value, false) !== value) { el.value = show(value); from.current = null }
  }, [value]);
  useEffect(() => {
    const el = inp.current!;
    el.onchange = () => {
      const c = cb.current, { v, why } = read(el.value), f = from.current ?? c.value;
      from.current = null;
      if (why || v === null) {
        if (f !== c.value) { keep.current = f; c.onChange?.(f) }
        // Set at once too: Enter submits the form right after this event, before the page renders again.
        refused.current = { text: el.value, why }; setMark({ why, value: f }); el.setCustomValidity(why); c.onRefuse?.(why); return;
      }
      refused.current = { text: '', why: '' }; setMark(NO_MARK); el.setCustomValidity(''); el.value = show(v); if (v !== c.value) c.onChange?.(v); c.onCommit?.(v);
    };
    return () => { el.onchange = null };
  }, []);
  // A refused text left in the field is read again when what decides it changes (the other end's date, the year shown):
  // valid now, it goes in as if just typed; else the message follows. Runs each render, since check is new each time.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- it settles: a mark is set only when its message changed
  useEffect(() => {
    const el = inp.current!; if (!bad || el.value !== refused.current.text) return;
    const { v, why } = read(el.value); if (why === bad) return;
    if (!why && v !== null) { el.onchange?.(new Event('change')); return }
    refused.current.why = why; setMark({ why, value });
  });
  const put = (v: string) => {
    const el = inp.current!, why = v && check ? check(v) : '';
    from.current = null; el.value = show(v);
    if (why) { refused.current = { text: el.value, why }; setMark({ why, value }); onRefuse?.(why); return }
    refused.current = { text: '', why: '' }; setMark(NO_MARK); if (v !== value) onChange?.(v); onCommit?.(v);
  };
  const setRef = (el: HTMLInputElement | null) => { inp.current = el; if (typeof ref === 'function') ref(el); else if (ref) ref.current = el };
  const say = bad && !onRefuse, desc = [rest['aria-describedby'], say ? errId : ''].filter(Boolean).join(' ') || undefined;
  const field = <PO.Root open={open} onOpenChange={o => { if (o) onFocus?.(); setOpen(o) }}>
    <PO.Anchor asChild><span className="datef">
      <input {...rest} ref={setRef} id={id} type="text" defaultValue={typed ?? show(value)} disabled={disabled} autoComplete="off" spellCheck={false}
        placeholder={rest.placeholder ?? 'No date'} onFocus={onFocus} aria-invalid={bad ? true : rest['aria-invalid']} aria-describedby={desc}
        onInvalid={e => {
          // Focus in place of the browser's own bubble; the message is already under the field.
          e.preventDefault();
          const el = e.currentTarget, first = [...el.form?.elements ?? []].find(x => (x as HTMLInputElement).validity?.valid === false);
          if (first === el) el.focus();
        }}
        onChange={e => {
          const r = refused.current;
          if (r.why) setMark({ why: e.currentTarget.value === r.text ? read(r.text).why : '', value });
          from.current ??= value;
          // Halfway through changing the text (Nov 21 to Nov 25) it can be another whole date (Nov 2): only text typed to its
          // end goes in now, the rest when the field commits.
          if (e.currentTarget.selectionStart !== e.currentTarget.value.length) return;
          const v = readDate(e.currentTarget.value, true, min, max); if (v !== null && v !== value && (v ? !check?.(v) : !required)) onChange?.(v);
        }} aria-required={required || undefined} />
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
  const msg = say ? <FieldErr id={errId} msg={bad} /> : null;
  // A label of its own, pointed at the input: a wrapping one would also take in the buttons' names.
  return label ? <div className="field"><label htmlFor={id}>{label}</label>{field}{msg}</div> : <>{field}{msg}</>;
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
