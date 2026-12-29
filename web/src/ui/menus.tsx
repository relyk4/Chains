// The popover patterns (web/ARCHITECTURE.md, Radix): Menu for role=menu lists (More, View, Add), Pop for popovers
// holding fields (account, Filter, Legend), PopAt for one opened at a place rather than by its own button (quick edit,
// a Grid cell), and Ctx* for right-click menus. Pages import these, never Radix (a lint rule). Menu and Pop render the
// classic markup's ids and classes on Radix parts:
// - the trigger is your own <button> with its id and classes; it toggles on click (as
//   tests/ui/smoke.mjs drives it), and Enter, Space or ArrowDown open a Menu on its first item;
// - the content is portalled into <body>, carries the classic id, class (.menu) and aria-label, sits 6px under its
//   button and stays POP_PAD inside the window, opening upward when there's more room above (the account menu);
// - it's mounted only while open, so a closed menu's id is absent.
import * as CM from '@radix-ui/react-context-menu';
import * as DM from '@radix-ui/react-dropdown-menu';
import * as PO from '@radix-ui/react-popover';
import { createContext, isValidElement, useContext, useRef, useState, type ComponentProps, type ReactElement, type ReactNode, type RefObject } from 'react';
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

type Body = Omit<ComponentProps<typeof PO.Content>, 'className' | 'style'>;
/** The box of every popover: portalled into <body>, in flow, over a dialog it was opened from and inside the window.
 * Placement, names and focus are the caller's, on Radix's own props. */
export function PopBody({ className = 'menu', ...p }: Body & { className?: string }) {
  return <PO.Portal><PO.Content side="bottom" align="start" collisionPadding={POP_PAD} {...p} className={usePopClass(className)} style={inFlow('popover')} /></PO.Portal>;
}

/** A popover under its button; labelledBy names its heading instead of label, data its data-* attributes (the Legend's
 * data-view). back takes the focus as it closes, in place of its button, unless a click put it elsewhere (the emoji
 * picker, #863). at changes its place: the sidebar's Inbox opens beside its button, over the page. field: it
 * is one field to fill in, which takes the focus as it opens. */
export function Pop(p: Common & { labelledBy?: string; at?: Pick<Body, 'side' | 'sideOffset'>; back?: () => void; field?: boolean; data?: Partial<Record<`data-${string}`, string>> }) {
  const [open, setOpen] = useOpen(p);
  return <PO.Root open={open} onOpenChange={setOpen}>
    <PO.Trigger asChild aria-controls={p.id}>{p.trigger}</PO.Trigger>
    <PopBody {...p.data} id={p.id} className={p.className} aria-label={p.label} aria-labelledby={p.labelledBy} role="dialog" tabIndex={-1} {...place} {...p.at}
      onCloseAutoFocus={p.back && (e => { e.preventDefault(); if (!document.activeElement || document.activeElement === document.body) p.back!() })}
      // Popovers focus themselves, not their first field.
      onOpenAutoFocus={p.field ? undefined : e => { e.preventDefault(); (e.currentTarget as HTMLElement).focus() }}>
      {p.children}
    </PopBody>
  </PO.Root>;
}

/** A small popover on a day of a calendar: 4px under its button and moving with it, with focus on its first control. */
export function DayPop({ trigger, label, className, align, open, onOpenChange, children }: Omit<Common, 'id'> & { align?: 'center' }) {
  return <PO.Root open={open} onOpenChange={onOpenChange}>
    <PO.Trigger asChild>{trigger}</PO.Trigger>
    <PopBody className={className} role="dialog" aria-label={label} align={align ?? 'start'} sideOffset={4}>{children}</PopBody>
  </PO.Root>;
}
/** A button in a popover that also closes it. */
export const PopClose = ({ children }: { children: ReactElement }) => <PO.Close asChild>{children}</PO.Close>;

/** A popover with no button of its own, open while it's drawn unless `open` says otherwise. at: the element it opens
 * under, drawn where PopAt stands, or a box measured as it opens (an item drawn by another view). onClose runs for Esc
 * and an outside press that the handlers passed on didn't prevent. */
export function PopAt({ at, open = true, onClose, ...body }: Body & { className?: string; at: ReactElement | RefObject<{ getBoundingClientRect: () => DOMRect }>; open?: boolean; onClose?: () => void }) {
  return <PO.Root open={open} onOpenChange={o => { if (!o) onClose?.() }}>
    {isValidElement(at) ? <PO.Anchor asChild>{at}</PO.Anchor> : <PO.Anchor virtualRef={at} />}
    <PopBody {...body} />
  </PO.Root>;
}

// ------------------------------------------------------------------ context menus (surfaces/ContextMenus.tsx)
/** The page's right-click menu, #cm. A contextmenu event sent to `trigger` opens it at that point. */
export function CtxMenu({ trigger, onClose, onCloseAutoFocus, children }: { trigger: ReactElement; onClose: () => void; onCloseAutoFocus: (e: Event) => void; children: ReactNode }) {
  return <CM.Root modal={false} onOpenChange={o => { if (!o) onClose() }}>
    <CM.Trigger asChild>{trigger}</CM.Trigger>
    <CM.Portal>
      <CM.Content id="cm" className="menu" aria-label="Actions" collisionPadding={POP_PAD} loop style={inFlow('context-menu')} onCloseAutoFocus={onCloseAutoFocus}>{children}</CM.Content>
    </CM.Portal>
  </CM.Root>;
}
/** Above | Below at the top of the context menu's Add list; picking one keeps the menu open. */
export function CtxWhere({ below, onPick }: { below: boolean; onPick: (below: boolean) => void }) {
  const pick = (b: boolean) => (e: Event) => { e.preventDefault(); onPick(b) };
  return <CM.RadioGroup className="seg cm-seg" value={below ? 'below' : 'above'} aria-label="Where">
    <CM.RadioItem asChild value="above" onSelect={pick(false)}><button data-ins="above"><Ico n="arrow-up" />Above</button></CM.RadioItem>
    <CM.RadioItem asChild value="below" onSelect={pick(true)}><button data-ins="below"><Ico n="arrow-down" />Below</button></CM.RadioItem>
  </CM.RadioGroup>;
}
/** A context menu item, as Item: a <button role=menuitem>; onSelect runs as the menu closes. onFocus and onBlur follow
 * its highlight, by pointer or keys. */
export function CtxItem({ onSelect, disabled, children, ...rest }: { onSelect?: () => void; disabled?: boolean; children: ReactNode; onFocus?: () => void; onBlur?: () => void } & Partial<Record<`data-${string}` | 'id' | 'className' | 'title' | 'aria-label', string>>) {
  return <CM.Item asChild disabled={disabled} onSelect={onSelect}><button {...rest} aria-disabled={disabled ? 'true' : undefined}>{children}</button></CM.Item>;
}
export const CtxSep = () => <CM.Separator asChild><hr /></CM.Separator>;
/** A submenu in the same .menu shell; its trigger opens it on hover, Right or Enter. */
export function CtxSub({ label, icon, id, className, children }: { label: string; icon?: string; id: string; className?: string; children: ReactNode }) {
  return <CM.Sub>
    <CM.SubTrigger asChild><button data-sub={id} className={className} aria-controls={'cm-' + id}>{icon ? <Ico n={icon} /> : null}{label}<Ico n="chev-right" c="sub-chev" /></button></CM.SubTrigger>
    <CM.Portal><CM.SubContent id={'cm-' + id} className="menu" sideOffset={4} collisionPadding={POP_PAD} loop style={inFlow('context-menu')}>{children}</CM.SubContent></CM.Portal>
  </CM.Sub>;
}
