// Picking from a list you can type into (decision 277), both on cmdk (cmd.tsx has the rules):
// - SuggestInput: a text box that offers values and takes anything typed. Focus never leaves the box, nothing is marked
//   until an arrow key marks it, and Enter without a mark is the field's own.
// - PickList: the search box and list inside a popover, for a button that opens one. The value now is marked first.
import * as PO from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import { useId, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import { Cmd, CmdInput, CmdItem, CmdList } from './cmd';
import { Ico } from './Icon';
import { inFlow, POP_PAD, usePopClass } from './menus';

/** v: the text a pick puts in the box; note: more to know it by, found by typing too. */
export interface Suggestion { v: string; note?: string }
/** The most rows a list draws: typing finds the rest. */
const MAX = 50;

/** onText: what is typed. onPick: a row taken, by key or by pointer; without it a pick is typed text. */
export function SuggestInput({ value, onText, options, onPick, onKeyDown, onBlur, ...rest }: {
  value: string; onText: (v: string) => void; options: readonly Suggestion[]; onPick?: (v: string, byKey: boolean) => void;
} & Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'onClick' | 'list' | 'type'>) {
  // typed: the list narrows to what is typed; opened by a click or an arrow it offers everything.
  const [list, setList] = useState<{ typed: boolean } | null>(null), [at, setAt] = useState(''), id = useId(), cls = usePopClass('menu sug-m');
  // cmdk marks its first row by itself; only a key may, or Enter would take a row nobody chose.
  const byKey = useRef(false);
  const q = list?.typed ? value.trim().toLowerCase() : '';
  const hits = list ? options.filter(o => !q || `${o.v} ${o.note ?? ''}`.toLowerCase().includes(q)).slice(0, MAX) : [];
  const open = hits.length > 0 && !(q && hits.length === 1 && hits[0]!.v === value), mark = open ? hits.findIndex(o => o.v === at) : -1;
  const show = (l: typeof list) => { setList(l); setAt('') };
  const pick = (v: string, key: boolean) => { show(null); if (onPick) onPick(v, key); else onText(v) };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    const arrow = (e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
    if (!e.nativeEvent.isComposing) {
      if (open && arrow) return;
      if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); show(null); return }
      if (mark >= 0 && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); pick(hits[mark]!.v, true); return }
      if (arrow && options.length) { e.preventDefault(); e.stopPropagation(); show({ typed: false }); return }
      if (e.key === 'Enter') show(null);
    }
    // cmdk would take these from the box.
    if (/^(Enter|Home|End|Arrow)/.test(e.key)) e.stopPropagation();
    onKeyDown?.(e);
  };
  return <Command className="sug" shouldFilter={false} loop vimBindings={false} disablePointerSelection value={mark < 0 ? '' : at} onValueChange={v => { if (byKey.current) setAt(v) }}
    onKeyDown={() => { byKey.current = true; queueMicrotask(() => { byKey.current = false }) }}>
    <PO.Root open={open} onOpenChange={o => { if (!o) show(null) }}>
      <PO.Anchor asChild>
        <input {...rest} type="text" value={value} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={mark < 0 ? undefined : `${id}-${mark}`}
          onChange={e => { onText(e.target.value); show({ typed: true }) }} onClick={() => { if (!open) show({ typed: false }) }} onKeyDown={key} onBlur={e => { show(null); onBlur?.(e) }} />
      </PO.Anchor>
      <PO.Portal>
        <PO.Content className={cls} side="bottom" align="start" sideOffset={4} collisionPadding={POP_PAD} style={inFlow('popover')} role="presentation"
          onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()} onEscapeKeyDown={e => e.preventDefault()}
          onInteractOutside={e => { if (e.target === document.activeElement) e.preventDefault() }}
          // A press on a row keeps focus in the box: leaving it would save the text first.
          onMouseDown={e => e.preventDefault()}>
          {/* cmdk gives the list an id only its own input can read. */}
          <Command.List label="Suggestions" ref={el => { if (el) el.id = id }}>
            {hits.map((o, i) => <Command.Item asChild key={o.v} value={o.v} onSelect={() => pick(o.v, false)}><div id={`${id}-${i}`} className="pick-o">{o.v}{o.note ? <span className="pick-note">{o.note}</span> : null}</div></Command.Item>)}
          </Command.List>
        </PO.Content>
      </PO.Portal>
    </PO.Root>
  </Command>;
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
  return <Cmd label={label} className="pick" groups={[rows.map(key)]} start={'v' + cur} reset={q}>
    <CmdInput ref={focus} className="pick-q" value={q} onValueChange={setQ} maxLength={200} placeholder={placeholder} aria-label={label} />
    <CmdList label={listLabel}>
      {rows.map(c => <CmdItem key={key(c)} k={key(c)} className="pick-o" onPick={() => onPick(c.v)}>{c.icon}{c.l}{c.v === cur ? <Ico n="check" c="pick-on" /> : null}</CmdItem>)}
      {rows.length ? null : <p className="empty">Nothing matches.</p>}
    </CmdList>
  </Cmd>;
}
