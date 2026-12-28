// A searchable list on cmdk (decision 276): a box that keeps the focus, and rows the arrow keys walk. cmdk keeps the marked
// row, its keys and roles; what is listed, in what order, is ours (its own filter is off). It sits in our DialogShell or a
// popover, never cmdk's own dialog. What cmdk gets wrong for us is put right here, in one place:
// - the marked row is held here, so when it leaves the list (the server's results replace it) the first row takes over;
// - each row has an id we know, so the box's aria-activedescendant always names the marked row (cmdk's own lags behind);
// - Home and End move the caret, and Page Up and Page Down go between groups;
// - only the box's keys drive the list: other controls inside it go in a CmdAside.
import { Command, useCommandState } from 'cmdk';
import { createContext, useContext, useId, useLayoutEffect, useMemo, useState, type ComponentProps, type KeyboardEvent, type ReactNode, type Ref } from 'react';

const Base = createContext(''), Active = createContext<string | undefined>(undefined);
// A key can hold any text, spaces too, which an id can't.
const rowId = (base: string, key: string) => base + encodeURIComponent(key);
const all = () => 1;

/** groups: each group's row keys, in the order drawn. reset: marks the first row again when it changes (what is typed). start: the row
 * marked until a key moves it (the value now); without one, the first. */
export function Cmd({ label, groups, reset, start, onKeyDown, children, ...rest }: {
  label: string; groups: readonly (readonly string[])[]; reset: string; start?: string | undefined; className?: string; children: ReactNode;
  /** The box's keys, before the list's own; marked is the marked row's key. */
  onKeyDown?: (e: KeyboardEvent, marked: string | undefined) => void;
}) {
  const base = useId(), [at, setAt] = useState<string | null>(null), [was, setWas] = useState(reset);
  if (was !== reset) { setWas(reset); setAt(null) }
  const keys = useMemo(() => new Set(groups.flat()), [groups]), first = groups.find(g => g.length)?.[0], sel = [at, start].find(k => k != null && keys.has(k)) ?? first;
  const active = sel === undefined ? undefined : rowId(base, sel);
  useLayoutEffect(() => {
    const el = active && document.getElementById(active); if (!el) return;
    // A group's first row brings its heading with it.
    if (!el.previousElementSibling) el.closest('[cmdk-group]')?.firstElementChild?.scrollIntoView?.({ block: 'nearest' });
    el.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e, sel);
    if (e.defaultPrevented || e.key !== 'PageDown' && e.key !== 'PageUp') return;
    e.preventDefault();
    // The first row of the next (Page Up: previous) group that has any.
    const gs = groups.filter(g => g.length), i = gs.findIndex(g => g.includes(sel!));
    if (i >= 0) setAt(gs[(i + (e.key === 'PageUp' ? -1 : 1) + gs.length) % gs.length]![0]!);
  };
  return <Base value={base}><Active value={active}>
    <Command {...rest} label={label} value={sel ?? ''} onValueChange={setAt} shouldFilter={false} filter={all} loop vimBindings={false} onKeyDown={key}>{children}</Command>
  </Active></Base>;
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
  const base = useContext(Base);
  return <Command.Item asChild value={k} onSelect={onPick} disabled={disabled}><div {...rest} id={rowId(base, k)}>{children}</div></Command.Item>;
}

/** The marked row's key, for a part inside Cmd that shows it. */
export const useMarked = (): string => useCommandState((s: { value: string }) => s.value);

/** Buttons inside Cmd but outside the list: their Enter, Space and arrows are their own. */
export const CmdAside = ({ children, ...rest }: ComponentProps<'div'>) =>
  <div {...rest} onKeyDown={e => { if (/^(Enter|Home|End|Page|Arrow)/.test(e.key)) e.stopPropagation() }}>{children}</div>;
