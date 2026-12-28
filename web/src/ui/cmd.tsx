// A searchable list on cmdk (decision 276): a box that keeps the focus, and rows the arrow keys walk. cmdk keeps the marked
// row, its keys and roles; what is listed, in what order, is ours (its own filter is off). It sits in our DialogShell or a
// popover, never cmdk's own dialog. What cmdk gets wrong for us is put right here, in one place:
// - the marked row is held here and moves only by a key, the pointer or a pick: cmdk also marks its first row by itself after
//   the text changes, and the next Enter would take a row nobody chose. When the marked row leaves the list, the row now in
//   its place in the group takes over (after Show all, the first new one), else the first row;
// - a held Enter picks once: its repeats would go on to whatever came up next;
// - each row has an id we know, so the box's aria-activedescendant always names the marked row (cmdk's own lags behind);
// - Home and End move the caret, and Page Up and Page Down go between groups;
// - only the box's keys drive the list: other controls inside it go in a CmdAside.
import { Command, useCommandState } from 'cmdk';
import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode, type Ref } from 'react';

const Base = createContext(''), Active = createContext<string | undefined>(undefined), Mark = createContext<(k: string) => void>(() => {});
// A key can hold any text, spaces too, which an id can't.
const rowId = (base: string, key: string) => base + encodeURIComponent(key);
const all = () => 1;

/** groups: each group's row keys, in the order drawn. reset: marks the first row again when it changes (what is typed). start:
 * the row marked until the mark is moved (the value now); null for none, so Enter does nothing; left out, the first. */
export function Cmd({ label, groups, reset, start, onKeyDown, children, ...rest }: {
  label: string; groups: readonly (readonly string[])[]; reset: string; start?: string | null | undefined; className?: string; children: ReactNode;
  /** The box's keys, before the list's own; marked is the marked row's key. */
  onKeyDown?: (e: KeyboardEvent, marked: string | undefined) => void;
}) {
  const base = useId(), [at, setAt] = useState<{ k: string; head: string; i: number } | null>(null), [was, setWas] = useState(reset);
  if (was !== reset) { setWas(reset); setAt(null) }
  const mark = (k: string) => { if (k === at?.k) return; const g = groups.find(g => g.includes(k)); if (g) setAt({ k, head: g[0]!, i: g.indexOf(k) }) };
  const held = at && (groups.some(g => g.includes(at.k)) ? at.k : groups.find(g => g[0] === at.head)?.[at.i]), sel = held ?? (start === null ? undefined : start !== undefined && groups.some(g => g.includes(start)) ? start : groups.find(g => g.length)?.[0]);
  // True while cmdk answers an arrow key.
  const byKey = useRef(false);
  // cmdk has already moved its own mark when it asks, and reads ours again only when the text differs: a space it trims.
  const [again, setAgain] = useState(false);
  const active = sel === undefined ? undefined : rowId(base, sel);
  useLayoutEffect(() => {
    const el = active && document.getElementById(active); if (!el) return;
    // A group's first row brings its heading with it.
    if (!el.previousElementSibling) el.closest('[cmdk-group]')?.firstElementChild?.scrollIntoView?.({ block: 'nearest' });
    el.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' && e.repeat) { e.preventDefault(); return }
    onKeyDown?.(e, sel);
    // Not for Enter: what a pick brings up is drawn before the microtask runs, and cmdk would mark its first row.
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { byKey.current = true; queueMicrotask(() => { byKey.current = false }) }
    if (e.defaultPrevented || e.key !== 'PageDown' && e.key !== 'PageUp') return;
    e.preventDefault();
    // The first row of the next (Page Up: previous) group that has any.
    const gs = groups.filter(g => g.length), i = gs.findIndex(g => g.includes(sel!));
    if (gs.length) mark(gs[i < 0 ? 0 : (i + (e.key === 'PageUp' ? -1 : 1) + gs.length) % gs.length]![0]!);
  };
  return <Base value={base}><Active value={active}><Mark value={mark}>
    <Command {...rest} label={label} value={(sel ?? '') + (again ? ' ' : '')} onValueChange={v => { if (byKey.current) mark(v); else setAgain(x => !x) }} shouldFilter={false} filter={all} loop disablePointerSelection vimBindings={false} onKeyDown={key}>{children}</Command>
  </Mark></Active></Base>;
}

/** The box. Its id is cmdk's own, which finds it by that. */
export function CmdInput({ value, onValueChange, ...rest }: { value: string; onValueChange: (v: string) => void; ref?: Ref<HTMLInputElement> } & Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type' | 'id'>) {
  const active = useContext(Active);
  return <Command.Input asChild value={value} onValueChange={onValueChange}>
    <input {...rest} aria-activedescendant={active} onKeyDown={e => { if (e.key === 'Home' || e.key === 'End') e.stopPropagation() }} />
  </Command.Input>;
}

export const CmdList = ({ label, children }: { label: string; children: ReactNode }) => <Command.List label={label}>{children}</Command.List>;

/** id goes on the heading. */
export const CmdGroup = ({ id, title, children, ...rest }: { id?: string; title: ReactNode; children: ReactNode } & Partial<Record<`data-${string}`, string>>) =>
  <Command.Group {...rest} heading={<span id={id}>{title}</span>}>{children}</Command.Group>;

/** One row; k is its key among Cmd's groups. */
export function CmdItem({ k, onPick, disabled, children, ...rest }: { k: string; onPick: () => void; disabled?: boolean } & Omit<ComponentProps<'div'>, 'id' | 'role' | 'onSelect'> & Partial<Record<`data-${string}`, string>>) {
  const base = useContext(Base), mark = useContext(Mark);
  return <Command.Item asChild value={k} onSelect={() => { mark(k); onPick() }} disabled={disabled}><div {...rest} onPointerMove={disabled ? undefined : () => mark(k)} id={rowId(base, k)}>{children}</div></Command.Item>;
}

/** The marked row's key, for a part inside Cmd that shows it. */
export const useMarked = (): string => useCommandState((s: { value: string }) => s.value);

/** Buttons inside Cmd but outside the list: their Enter, Space and arrows are their own. */
export const CmdAside = ({ children, ...rest }: ComponentProps<'div'>) =>
  <div {...rest} onKeyDown={e => { if (/^(Enter|Home|End|Page|Arrow)/.test(e.key)) e.stopPropagation() }}>{children}</div>;
