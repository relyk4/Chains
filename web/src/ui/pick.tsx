// Picking from a list you can type into (decision 277):
// - SuggestInput: a text box that offers values and takes anything typed. Focus never leaves the box, nothing is marked
//   until an arrow key marks it, and only the keys the list uses are kept from the page. That is why it isn't on cmdk,
//   which answers every Enter, Home and arrow under it and marks its first row by itself.
// - PickList: the search box and list inside a popover, for a button that opens one, on cmdk (cmd.tsx). The value now is
//   marked first.
import { useEffect, useId, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Cmd, CmdInput, CmdItem, CmdList } from './cmd';
import { Ico } from './Icon';
import { PopAt } from './menus';

/** v: the text a pick puts in the box; note: more to know it by, found by typing too. Two rows may share a v. */
export interface Suggestion { v: string; note?: string }
/** The most rows a list draws: typing finds the rest. */
const MAX = 50;

/** onText: what is typed. onPick: a row taken, by key or by pointer; without it a pick is typed text. */
export function SuggestInput({ value, onText, options, onPick, onKeyDown, onBlur, ref, ...rest }: {
  ref?: RefObject<HTMLInputElement | null>; value: string; onText: (v: string) => void; options: readonly Suggestion[]; onPick?: (v: string, byKey: boolean) => void;
} & Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'onClick' | 'list' | 'type' | 'ref'>) {
  // typed: the list narrows to what is typed; opened by a click or an arrow it offers everything. at: the marked row, -1 for none.
  const [list, setList] = useState<{ typed: boolean; at: number } | null>(null), id = useId(), box = useRef<HTMLDivElement>(null), mine = useRef<HTMLInputElement>(null), input = ref ?? mine;
  const q = list?.typed ? value.trim().toLowerCase() : '';
  // Those whose own text has it come first: "mo" is also in every demo.example login.
  const own = (o: Suggestion) => o.v.toLowerCase().includes(q), hits = !list ? [] : !q ? options.slice(0, MAX) : [...options.filter(own), ...options.filter(o => !own(o) && o.note?.toLowerCase().includes(q))].slice(0, MAX);
  const open = hits.length > 0 && !(q && hits.length === 1 && hits[0]!.v === value), at = open && list && list.at < hits.length ? list.at : -1;
  useEffect(() => { if (at >= 0) box.current?.children[at]?.scrollIntoView?.({ block: 'nearest' }) }, [at]);
  const pick = (v: string, byKey: boolean) => { setList(null); if (onPick) onPick(v, byKey); else onText(v) };
  /** What the list does with a key; false: it has no use for it. */
  const used = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!open) { if (!options.length) return false; setList({ typed: false, at: -1 }); return true }
      const n = hits.length; setList({ typed: !!list?.typed, at: e.key === 'ArrowDown' ? (at + 1) % n : (at < 0 ? n : at) - 1 + (at === 0 ? n : 0) }); return true;
    }
    if (open && e.key === 'Escape') { setList(null); return true }
    if (at >= 0 && e.key === 'Enter') { if (!e.repeat) pick(hits[at]!.v, true); return true }
    if (e.key === 'Enter') setList(null);
    return false;
  };
  // Beside the popover, not inside it as its anchor: Radix draws an anchor again on its own, which could put the old
  // text back under a key just typed.
  return <><input {...rest} ref={input} type="text" value={value} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={at < 0 ? undefined : `${id}-${at}`}
    onChange={e => { onText(e.target.value); setList({ typed: true, at: -1 }) }} onClick={() => { if (!open) setList({ typed: false, at: -1 }) }}
    onKeyDown={e => { if (used(e)) { e.preventDefault(); e.stopPropagation() } else onKeyDown?.(e) }} onBlur={e => { setList(null); onBlur?.(e) }} />
  <PopAt open={open} onClose={() => setList(null)} className="menu sug-m" sideOffset={4} role="presentation" at={input as RefObject<HTMLInputElement>}
    onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()} onEscapeKeyDown={e => e.preventDefault()}
    onInteractOutside={e => { if (e.target === document.activeElement) e.preventDefault() }}
    // A press on a row keeps focus in the box: leaving it would save the text first.
    onMouseDown={e => e.preventDefault()}>
    <div ref={box} id={id} role="listbox" aria-label="Suggestions">
      {/* Two can be alike, and a row holds no state of its own. */}
      {/* eslint-disable-next-line @eslint-react/no-array-index-key */}
      {hits.map((o, i) => <div key={i} id={`${id}-${i}`} role="option" aria-selected={i === at} className="pick-o" onClick={() => pick(o.v, false)}>{o.v}{o.note ? <span className="pick-note">{o.note}</span> : null}</div>)}
    </div>
  </PopAt></>;
}

export interface Choice { v: string; l: string; icon?: ReactNode }
// cmdk never marks a row whose value is empty.
const key = (c: Choice) => 'v' + c.v;
/** Mount it as the popover opens. free: what a name that isn't listed is offered as ("Assign to …"); without it only
 * listed values can be picked. none: the empty value's row, offered until something is typed. */
export function PickList({ label, listLabel, placeholder, cur, choices, none, free, onPick }: {
  label: string; listLabel: string; placeholder: string; cur: string; choices: readonly Choice[]; none?: Choice; free?: (typed: string) => string; onPick: (v: string) => void;
}) {
  const [q, setQ] = useState(''), typed = q.trim(), k = typed.toLowerCase();
  const rows = choices.filter(c => !k || c.l.toLowerCase().includes(k));
  if (none && !k) rows.unshift(none);
  if (free && k && !choices.some(c => c.l.trim().toLowerCase() === k)) rows.push({ v: typed, l: free(typed), icon: <Ico n="plus" /> });
  // The popover takes focus itself as it opens; the box is where typing goes.
  const focus = (el: HTMLInputElement | null) => { if (!el) return; const f = requestAnimationFrame(() => el.focus()); return () => cancelAnimationFrame(f) };
  return <Cmd label={label} className="picklist" groups={[rows.map(key)]} start={'v' + cur} reset={q}>
    <CmdInput ref={focus} className="pick-q" value={q} onValueChange={setQ} maxLength={200} placeholder={placeholder} aria-label={label} />
    <CmdList label={listLabel}>
      {rows.map(c => <CmdItem key={key(c)} k={key(c)} className="pick-o" onPick={() => onPick(c.v)}>{c.icon}{c.l}{c.v === cur ? <Ico n="check" c="pick-on" /> : null}</CmdItem>)}
      {rows.length ? null : <p className="empty">Nothing matches.</p>}
    </CmdList>
  </Cmd>;
}
