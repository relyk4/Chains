// The two popover patterns (web/ARCHITECTURE.md, Radix): Menu for role=menu lists (More, View, Add), Pop for popovers
// holding fields (account, Filter, Legend). Both render the classic markup's ids and classes on Radix parts:
// - the trigger is your own <button> with its id and classes; it toggles on click (as
//   tests/ui/smoke.mjs drives it), and Enter, Space or ArrowDown open a Menu on its first item;
// - the content is portalled into <body>, carries the classic id, class (.menu) and aria-label, sits 6px under its
//   button and stays POP_PAD inside the window, opening upward when there's more room above (the account menu);
// - it's mounted only while open, so a closed menu's id is absent.
import * as CM from '@radix-ui/react-context-menu';
import * as DM from '@radix-ui/react-dropdown-menu';
import * as PO from '@radix-ui/react-popover';
import { createContext, useContext, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Ico } from './Icon';
import { Tip } from './Tip';

interface Common { id: string; label?: string; className?: string; trigger: ReactElement; children: ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void }

function useOpen(p: Common) {
  const [own, setOwn] = useState(false);
  const open = p.open ?? own;
  return [open, (o: boolean) => { if (p.open === undefined) setOwn(o); p.onOpenChange?.(o) }] as const;
}
/** How far every pop-up stays inside the window: --s5 (16px), clear of a classic scrollbar drawn over the page's edge. */
export const POP_PAD = 16;
// sticky always: a menu slides fully into the window even off its button's edge.
const place = { side: 'bottom', align: 'start', sideOffset: 6, collisionPadding: POP_PAD, sticky: 'always' } as const;
/** .menu is position:fixed for its own placement. Inside Radix's positioned wrapper it must stay in flow,
 * or the wrapper measures 0×0: no collision handling, and the menu shrinks to its min-width. */
export const inFlow = (avail: string) => ({ position: 'relative', maxHeight: `max(160px, var(--radix-${avail}-content-available-height))` } as const);
/** True inside a DialogShell. React context crosses portals, so a pop-up portalled into <body> still knows it was
 * opened from a dialog and takes .indlg, drawn on --z-menu-dlg over the dialog rather than under its backdrop. */
export const InDialog = createContext(false);
export const usePopClass = (cls: string) => useContext(InDialog) ? cls + ' indlg' : cls;

export function Menu(p: Common) {
  const [open, setOpen] = useOpen(p), tref = useRef<HTMLButtonElement>(null), cls = usePopClass(p.className ?? 'menu');
  return <DM.Root open={open} onOpenChange={setOpen} modal={false}>
    {/* Radix opens on pointerdown; menus (and the smoke test) toggle on click, so pointerdown is taken over. */}
    <DM.Trigger asChild ref={tref} aria-controls={p.id} onPointerDown={e => e.preventDefault()} onClick={() => setOpen(!open)}>{p.trigger}</DM.Trigger>
    <DM.Portal>
      <DM.Content id={p.id} className={cls} aria-label={p.label} aria-labelledby={undefined} {...place} loop
        style={inFlow('dropdown-menu')}
        onPointerDownOutside={e => { if (tref.current?.contains(e.target as Node)) e.preventDefault() }}>
        {p.children}
      </DM.Content>
    </DM.Portal>
  </DM.Root>;
}
/** A menu item: a <button role=menuitem>. onSelect runs as the menu closes; its event's preventDefault keeps it open. */
export function Item({ onSelect, disabled, tip, children, ...rest }: { onSelect?: (e: Event) => void; disabled?: boolean; tip?: string; children: ReactNode } & Partial<Record<`data-${string}` | 'id' | 'className' | 'aria-label', string>>) {
  return <Tip tip={tip} side="right"><DM.Item asChild disabled={disabled} onSelect={onSelect}><button {...rest} aria-disabled={disabled ? 'true' : undefined}>{children}</button></DM.Item></Tip>;
}
export function Check({ id, checked, onSelect, disabled, tip, children }: { id: string; checked: boolean; onSelect: () => void; disabled?: boolean; tip?: string; children: ReactNode }) {
  return <Tip tip={tip} side="right"><DM.CheckboxItem asChild checked={checked} disabled={disabled} onSelect={onSelect}><button className="vck" id={id}>{children}</button></DM.CheckboxItem></Tip>;
}
export const Sep = () => <DM.Separator asChild><hr /></DM.Separator>;

/** A popover; labelledBy names its heading instead of label, data its data-* attributes (the Legend's data-view). */
/** back: takes the focus as it closes, in place of its button, unless a click put it elsewhere (the emoji picker, #863). */
/** side 'right' opens beside its trigger (the sidebar's Inbox, so it covers the page rather than the sidebar's buttons). */
export function Pop(p: Common & { role?: string; labelledBy?: string; side?: 'right'; back?: () => void; data?: Partial<Record<`data-${string}`, string>> }) {
  const [open, setOpen] = useOpen(p), cls = usePopClass(p.className ?? 'menu');
  return <PO.Root open={open} onOpenChange={setOpen}>
    <PO.Trigger asChild aria-controls={p.id}>{p.trigger}</PO.Trigger>
    <PO.Portal>
      <PO.Content {...p.data} id={p.id} className={cls} aria-label={p.label} aria-labelledby={p.labelledBy} role={p.role ?? 'dialog'} tabIndex={-1} {...place} {...(p.side ? { side: p.side, sideOffset: 12 } : {})}
        style={inFlow('popover')}
        onCloseAutoFocus={p.back && (e => { e.preventDefault(); if (!document.activeElement || document.activeElement === document.body) p.back!() })}
        // Popovers focus themselves, not their first field.
        onOpenAutoFocus={e => { e.preventDefault(); (e.currentTarget as HTMLElement).focus() }}>
        {p.children}
      </PO.Content>
    </PO.Portal>
  </PO.Root>;
}

// ------------------------------------------------------------------ context menus (surfaces/ContextMenus.tsx)
/** A context menu item, as Item: a <button role=menuitem>; onSelect runs as the menu closes. onFocus and onBlur follow
 * its highlight, by pointer or keys. */
export function CtxItem({ onSelect, disabled, children, ...rest }: { onSelect?: () => void; disabled?: boolean; children: ReactNode; onFocus?: () => void; onBlur?: () => void } & Partial<Record<`data-${string}` | 'id' | 'className' | 'title' | 'aria-label', string>>) {
  return <CM.Item asChild disabled={disabled} onSelect={onSelect}><button {...rest} aria-disabled={disabled ? 'true' : undefined}>{children}</button></CM.Item>;
}
export const CtxSep = () => <CM.Separator asChild><hr /></CM.Separator>;
/** A submenu in the same .menu shell; its trigger opens it on hover, Right or Enter. */
export function CtxSub({ label, icon, id, className, children }: { label: string; icon?: string; id: string; className?: string; children: ReactNode }) {
  return <CM.Sub>
    <CM.SubTrigger asChild><button data-sub={id} className={className}>{icon ? <Ico n={icon} /> : null}{label}<Ico n="chev-right" c="sub-chev" /></button></CM.SubTrigger>
    <CM.Portal><CM.SubContent id={'cm-' + id} className="menu" sideOffset={4} collisionPadding={POP_PAD} loop style={inFlow('context-menu')}>{children}</CM.SubContent></CM.Portal>
  </CM.Sub>;
}
