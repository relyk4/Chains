// The info button (docs/DESIGN.md, Info): a small (i) whose explanation opens in a popover anchored to it, on hover
// after the tooltips' delay and on click, tap, Enter or Space, instead of text that opens into the layout and pushes it
// around. Hover opens it lightly (it closes when the pointer leaves); a click pins it until a click outside, Esc or
// another click. Focus stays on the button; a visually hidden copy of the explanation beside it is the button's
// aria-describedby, so a screen reader reads it with the button whether or not the popover is open.
import * as PO from '@radix-ui/react-popover';
import { useEffect, useId, useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from 'react';
import { Ico } from './Icon';
import { inFlow, POP_PAD, usePopClass } from './menus';

const OPEN = 400, CLOSE = 150;

/** label: the button's accessible name ("About sizes and zoom"); children: the explanation; id: the popover's id
 * (its button gets `${id}-btn`); className: extra classes for the button. */
export function Info({ label, children, id, className, side = 'bottom' }: { label: string; children: ReactNode; id?: string; className?: string; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  const [open, setOpen] = useState(false), pinned = useRef(false), timer = useRef(0), cls = usePopClass('menu infop'), own = useId(), cid = id ?? own, did = useId();
  useEffect(() => () => clearTimeout(timer.current), []);
  const later = (o: boolean, ms: number) => { clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(o), ms) };
  const enter = (e: RPointerEvent) => { if (e.pointerType === 'mouse') later(true, open ? 0 : OPEN) };
  const leave = (e: RPointerEvent) => { if (e.pointerType === 'mouse' && !pinned.current) later(false, CLOSE) };
  const change = (o: boolean) => { clearTimeout(timer.current); if (!o) pinned.current = false; setOpen(o) };
  return <PO.Root open={open} onOpenChange={change}>
    <PO.Trigger asChild aria-controls={cid}>
      <button type="button" className={'btn quiet icon sm infob' + (className ? ' ' + className : '')} id={id ? id + '-btn' : undefined} aria-label={label} aria-describedby={did}
        onPointerEnter={enter} onPointerLeave={leave}
        // A click on a hover-opened popover keeps it open (pins it) rather than closing what the user just read.
        onClick={e => { e.preventDefault(); clearTimeout(timer.current); if (open && !pinned.current) pinned.current = true; else { pinned.current = !open; setOpen(!open) } }}>
        <Ico n="info" /></button>
    </PO.Trigger>
    <PO.Portal>
      <PO.Content id={cid} className={cls} aria-label={label} side={side} align="start" sideOffset={6} collisionPadding={POP_PAD} style={inFlow('popover')}
        onPointerEnter={enter} onPointerLeave={leave}
        onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()}>
        {children}
      </PO.Content>
    </PO.Portal>
    {/* aria-hidden: read only as the description, not again as the header or row text it sits in. */}
    <div className="vh" id={did} aria-hidden="true">{children}</div>
  </PO.Root>;
}
