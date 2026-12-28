// Form controls drawn by the design system instead of the browser (docs/DESIGN.md, Components): Select and Checkbox on
// Radix, NumberField a text input with steppers. Each passes ids, data-* and aria-* to the element tests and labels
// find: Select's trigger button (its `value` attribute is the chosen value), Checkbox's button (aria-checked), and
// NumberField's input.
import * as RC from '@radix-ui/react-checkbox';
import * as RS from '@radix-ui/react-select';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEventHandler, type InputHTMLAttributes, type KeyboardEventHandler, type ReactNode, type Ref } from 'react';
import { Ico } from './Icon';
import { PAL } from '../styles/palette';
import { inFlow, POP_PAD, Pop, usePopClass } from './menus';
import { Tip } from './Tip';

type Data = Partial<Record<`data-${string}`, string>>;

/** One choice of a Select: its value and the words it shows. */
export interface Opt { v: string; l: string }
// Radix keeps '' for "no value", so a choice whose value is '' (No release, Nothing) is stored under this stand-in.
const NONE = '\u2400';
const enc = (v: string) => v === '' ? NONE : v, dec = (v: string) => v === NONE ? '' : v;

/** Names an open list after its field, as the button that opened it is named: by its aria-label, what labels it, or the
 * <label> around it, without the controls in there. */
function nameList(list: HTMLElement | null) {
  const btn = list && document.querySelector<HTMLButtonElement>(`button[aria-controls="${list.id}"]`); if (!btn) return;
  const by = btn.getAttribute('aria-labelledby'), field = btn.labels[0]?.cloneNode(true) as HTMLElement | undefined;
  field?.querySelectorAll('button,input').forEach(x => x.remove());
  const label = btn.getAttribute('aria-label') ?? field?.textContent?.trim();
  if (by) list.setAttribute('aria-labelledby', by); else if (label) list.setAttribute('aria-label', label);
}

/**
 * A select (.sel): a button showing the chosen words and a chevron that opens a listbox in a .menu, portalled into
 * <body>. Radix gives it keyboard use and typeahead; wrap it in a <label> to name it. Uncontrolled with defaultValue.
 */
export function Select({ value, defaultValue, options, onChange, className, disabled, defaultOpen, onOpenChange, onListKeyDown, focusOnClose, ref, ...rest }: {
  value?: string; defaultValue?: string; options: readonly Opt[]; onChange?: (v: string) => void; className?: string; disabled?: boolean;
  defaultOpen?: boolean; onOpenChange?: (open: boolean) => void; onListKeyDown?: KeyboardEventHandler<HTMLDivElement>; focusOnClose?: () => void; ref?: Ref<HTMLButtonElement>; id?: string; title?: string; 'aria-label'?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean;
  onFocus?: FocusEventHandler<HTMLButtonElement>; onBlur?: FocusEventHandler<HTMLButtonElement>; onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
} & Data) {
  const [own, setOwn] = useState(defaultValue ?? '');
  const v = value ?? own, cls = usePopClass('menu sel-m'), says = options.find(o => o.v === v)?.l ?? '';
  return <RS.Root value={enc(v)} onValueChange={x => { const n = dec(x); if (value === undefined) setOwn(n); onChange?.(n) }} disabled={disabled} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
    <RS.Trigger data-tip={says || undefined} data-tipcut="child" {...rest} ref={ref} className={'sel' + (className ? ' ' + className : '')} value={v}>
      <RS.Value>{says}</RS.Value>
    </RS.Trigger>
    <RS.Portal>
      <RS.Content ref={nameList} className={cls} position="popper" side="bottom" align="start" sideOffset={4} collisionPadding={POP_PAD} style={inFlow('select')}
        onKeyDownCapture={onListKeyDown} onCloseAutoFocus={focusOnClose ? e => { e.preventDefault(); focusOnClose() } : undefined}>
        <RS.Viewport>{options.map(o => <RS.Item key={o.v} value={enc(o.v)} data-v={o.v}><RS.ItemText>{o.l}</RS.ItemText></RS.Item>)}</RS.Viewport>
      </RS.Content>
    </RS.Portal>
  </RS.Root>;
}

/** A checkbox (.ck): a button with role=checkbox (or role=switch with className "tgl"), checked read from aria-checked.
 * checked 'indeterminate' shows a dash (aria-checked="mixed"), for a group partly ticked; a click on it ticks. */
export function Checkbox({ checked, defaultChecked, onChange, className, ...rest }: {
  checked?: boolean | 'indeterminate'; defaultChecked?: boolean; onChange?: (v: boolean) => void; className?: string; disabled?: boolean; id?: string;
  role?: 'switch'; 'aria-label'?: string; 'aria-labelledby'?: string; onFocus?: FocusEventHandler<HTMLButtonElement>;
} & Data) {
  return <RC.Root {...rest} className={'ck' + (className ? ' ' + className : '')} checked={checked} defaultChecked={defaultChecked} onCheckedChange={c => onChange?.(c === true)} />;
}

/**
 * A field's refusal, under the field (docs/DESIGN.md, Field): what was refused and what the field takes, in .fmsg.ferr.
 * The control carries aria-invalid and points aria-describedby at `id`; what was stored before stays.
 */
export function FieldErr({ id, msg }: { id: string; msg: string }) {
  return msg ? <span className="fmsg ferr" id={id} role="alert">{msg}</span> : null;
}

/** A NumberField value kept within min and max. */
function clampNum(n: number, min?: number, max?: number) { return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n)) }

/**
 * A number field (.numf): a text input with role=spinbutton and inputMode=numeric, shown between − and + buttons. The
 * input comes first in the DOM, so a wrapping label names and focuses it; the buttons are a pointer aid kept out of the
 * accessibility tree (ArrowUp/ArrowDown do the same) and placed with CSS order. A value out of min..max is clamped when
 * the field commits (blur or Enter) or loses focus; one that's refused shows `value` again once the field is left.
 * With `check` (the field's rule: the message for a value it refuses, '' for one it takes) nothing is clamped (#584):
 * a refused value stays as typed, marked, with the message under the field (FieldErr), or said by onRefuse instead
 * (a table cell's toast), and onCommit doesn't run. `err` is a message the caller found (a dialog's Save), shown the
 * same way. onInput gets every keystroke (for soft() edits), onCommit the settled value and the input (the native change
 * event, as CommitInput): a caller that knows what it stored at once can show it there while the field keeps focus.
 * onFocus also runs as a button is pressed, so an edit begun with + gets its undo snapshot.
 */
export function NumberField({ value, onInput, onCommit, min, max, step = 1, onFocus, className, downOff, check, err, onRefuse, ...rest }: {
  value: string; onInput?: (v: string) => void; onCommit?: (v: string, el: HTMLInputElement) => void; min?: number; max?: number; step?: number;
  /** Turns − off above min: a lower value may still be typed, to be refused or snapped with a reason. */
  downOff?: boolean;
  check?: (v: string) => string; err?: string; onRefuse?: (why: string) => void;
  onFocus?: () => void; className?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'min' | 'max' | 'step' | 'onInput' | 'onFocus' | 'type'> & Data) {
  const ref = useRef<HTMLInputElement>(null), cb = useRef({ value, onInput, onCommit, min, max, check, onRefuse }), back = useRef<number | undefined>(undefined);
  // refused: the text refused, so the mark goes once it's changed.
  const refused = useRef<string | null>(null), [bad, setBad] = useState(''), uid = useId(), errId = (rest.id ?? uid) + '-err';
  useLayoutEffect(() => { cb.current = { value, onInput, onCommit, min, max, check, onRefuse } });
  useEffect(() => { const el = ref.current!; if (el.value !== value) el.value = value }, [value]);
  /** Clamps what's typed, unless the field refuses instead; a blank or non-number is left for the caller to refuse. */
  const settle = (s: string) => { const n = Number(s); const c = cb.current; return c.check || s.trim() === '' || !Number.isFinite(n) ? s : String(clampNum(n, c.min, c.max)) };
  /** After the caller has taken or refused a value, a field no longer focused shows the stored one; a value the field
   * refused stays up, marked. */
  const restore = () => { clearTimeout(back.current); back.current = window.setTimeout(() => { const el = ref.current; if (el && document.activeElement !== el && el.value !== cb.current.value && el.value !== refused.current) el.value = cb.current.value }) };
  useEffect(() => {
    const el = ref.current!;
    el.onchange = () => {
      const s = settle(el.value), c = cb.current; if (s !== el.value) { el.value = s; c.onInput?.(s) }
      const why = c.check?.(s) ?? '';
      if (why) { refused.current = s; setBad(why); c.onRefuse?.(why); return }
      refused.current = null; setBad(''); c.onCommit?.(s, el); restore();
    };
    return () => { el.onchange = null; clearTimeout(back.current) };
  }, []);
  const msg = bad || err || '', say = msg && !(bad && onRefuse), desc = [rest['aria-describedby'], say ? errId : ''].filter(Boolean).join(' ') || undefined;
  const bump = (d: number) => {
    const el = ref.current!, n = Number(el.value), base = el.value.trim() === '' || !Number.isFinite(n) ? (d > 0 ? min ?? 0 : max ?? 0) - d * step : n;
    const s = String(clampNum(Math.round((base + d * step) * 1e6) / 1e6, min, max));
    if (s === el.value) return;
    refused.current = null; setBad('');
    el.value = s; onInput?.(s); onCommit?.(s, el);
  };
  const key: KeyboardEventHandler<HTMLInputElement> = e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); bump(e.key === 'ArrowUp' ? 1 : -1) } };
  const n = Number(value), atMin = min !== undefined && value !== '' && n <= min, atMax = max !== undefined && value !== '' && n >= max;
  // Pressing a button keeps focus in the input (and takes the undo snapshot there, as Safari doesn't focus buttons).
  const stepper = (d: number, icon: string, off: boolean): ReactNode =>
    <button type="button" className={'numf-b' + (d < 0 ? ' dn' : '')} tabIndex={-1} aria-hidden="true" disabled={off || rest.disabled}
      onPointerDown={e => { e.preventDefault(); onFocus?.() }} onClick={() => bump(d)}><Ico n={icon} /></button>;
  return <><span className={'numf' + (className ? ' ' + className : '')}>
    <input {...rest} ref={ref} type="text" role="spinbutton" inputMode={Number.isInteger(step) ? 'numeric' : 'decimal'} defaultValue={value} aria-valuenow={value !== '' && Number.isFinite(n) ? n : undefined}
      aria-valuemin={min} aria-valuemax={max} onFocus={onFocus} onKeyDown={key} aria-invalid={msg ? true : rest['aria-invalid']} aria-describedby={desc}
      onChange={e => { const t = e.currentTarget.value; if (bad && t !== refused.current) { refused.current = null; setBad('') } onInput?.(t) }}
      onBlur={e => { const el = e.currentTarget, s = settle(el.value); if (s !== el.value) { el.value = s; onInput?.(s) } restore() }} />
    {stepper(-1, 'minus', atMin || !!downOff)}{stepper(1, 'plus', atMax)}
  </span>{say ? <FieldErr id={errId} msg={msg} /> : null}</>;
}

/**
 * The feature colour picker (.swp): a button showing the colour that opens a popover of the palette PAL, No color, and
 * a hex field for any other colour (one typed before, or from an imported plan). onPick saves a swatch at once; onHex
 * runs while a full #rrggbb is typed, after onFocus took the undo snapshot.
 */
export function SwatchPicker({ value, onPick, onHex, onFocus }: { value: string; onPick: (c: string) => void; onHex: (c: string) => void; onFocus: () => void }) {
  const [open, setOpen] = useState(false), custom = value !== '' && !PAL.includes(value);
  const sw = (c: string, label: string, inner?: ReactNode) => <Tip key={c || 'none'} tip={label}><button className={'sw2' + (value === c ? ' on' : '')} data-col={c} style={c ? { background: c } : undefined}
    aria-label={label} aria-pressed={value === c} onClick={() => { setOpen(false); onPick(c) }}>{inner}</button></Tip>;
  return <Pop id="f-colors" label="Feature color" className="menu swp" open={open} onOpenChange={setOpen}
    trigger={<Tip tip="The feature's colour on the map and Gantt"><button id="f-colbtn" className="btn swp-t" aria-label={'Color: ' + (value || 'none')}><span className={'sw2' + (value ? '' : ' none')} style={value ? { background: value } : undefined}>{value ? null : <Ico n="x" />}</span><Ico n="chev-down" /></button></Tip>}>
    <div className="sws" role="group" aria-label="Palette">{PAL.map(c => sw(c, 'Color ' + c))}{sw('', 'No color', <Ico n="x" />)}</div>
    <label className="field">Any other color<input id="f-color" data-f="color" defaultValue={custom ? value : ''} placeholder="#RRGGBB" maxLength={7} autoComplete="off" spellCheck={false}
      onFocus={onFocus} onChange={e => { const v = e.currentTarget.value.trim(); if (/^#[0-9a-f]{6}$/i.test(v)) onHex(v.toLowerCase()) }} /></label>
  </Pop>;
}
