// The one resize handle: drag it, press its arrow keys (Shift for the other step), or press it twice, or Delete, to go
// back to the usual size. It is a focusable separator that says its size; its place and look are .sep and the caller's class.
import { useEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type PointerEvent, type Ref } from 'react';
import { press, twice } from './press';

/** One drag of the handle: the size it starts from, each size on the way, and its end; not ok puts the size back. */
export interface Sizing { from: number; to: (n: number) => void; end?: (ok: boolean) => void }

interface Props extends Omit<HTMLAttributes<HTMLDivElement>, 'onKeyDown' | 'onPointerDown'> {
  ref?: Ref<HTMLDivElement>;
  label: string;
  /** x: dragged sideways, for a width; y: up and down, for a height. */
  axis?: 'x' | 'y';
  /** Dragging this way along the axis makes it larger: -1 for a panel on the right. */
  grow?: 1 | -1;
  now: number; min: number; max: number;
  /** Pixels per arrow key, and with Shift. */
  steps?: readonly [number, number];
  /** el: the handle. */
  sizing: (el: HTMLElement) => Sizing;
  onStep: (n: number) => void;
  onReset: () => void;
}

const KEYS = { x: ['ArrowLeft', 'ArrowRight'], y: ['ArrowUp', 'ArrowDown'] } as const;

type Grip = Pick<Props, 'axis' | 'grow' | 'sizing' | 'onReset'>;

function useGrip({ axis = 'x', grow = 1, sizing, onReset }: Grip) {
  const [taps] = useState(twice), off = useRef<(() => void) | null>(null);
  // Its panel can close mid-drag, from a key.
  useEffect(() => () => off.current?.(), []);
  return (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.preventDefault();
    if (taps.hit(e)) onReset();
    const el = e.currentTarget, root = document.documentElement.classList, cls = axis === 'x' ? 'sizing-x' : 'sizing-y';
    let s: Sizing;
    off.current = press(e, {
      mute: true, axis,
      start: () => { taps.clear(); s = sizing(el); root.add(cls); el.classList.add('on') },
      move: at => s.to(s.from + grow * (axis === 'x' ? at.dx : at.dy)),
      end: ok => { root.remove(cls); el.classList.remove('on'); s.end?.(ok) },
    });
  };
}

export function Resizer({ ref, label, axis = 'x', grow = 1, now, min, max, steps = [10, 50], sizing, onStep, onReset, className = '', ...rest }: Props) {
  const down = useGrip({ axis, grow, sizing, onReset });
  const key = (e: KeyboardEvent) => {
    const i = (KEYS[axis] as readonly string[]).indexOf(e.key);
    if (i >= 0) onStep(now + (i ? grow : -grow) * steps[e.shiftKey ? 1 : 0]);
    else if (e.key === 'Delete' || e.key === 'Backspace') onReset();
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  return <div {...rest} ref={ref} className={`sep sep-${axis === 'x' ? 'v' : 'h'} ${className}`} role="separator" tabIndex={0} aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
    aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={now} onPointerDown={down} onKeyDown={key} />;
}

/** More of a handle that is elsewhere: for the pointer only, as the handle has the keys and says the size. */
export function ResizerTwin({ axis, grow, sizing, onReset, ...rest }: Grip & HTMLAttributes<HTMLDivElement>) {
  // Chrome gives a finger's press to the nearest thing that takes clicks, so without onClick a button beside it wins.
  return <div {...rest} aria-hidden="true" onClick={e => e.stopPropagation()} onPointerDown={useGrip({ axis, grow, sizing, onReset })} />;
}
