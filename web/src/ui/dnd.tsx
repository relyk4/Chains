// The shared drag and drop layer (#480) on @dnd-kit (decision 166). Every sortable surface uses it, so pointer, touch
// and keyboard drags, the screen reader's words, auto-scroll and the lifted overlay behave the same everywhere.
// SortableList orders one list (or a wrapping grid); SortableGroups moves items within and between containers (kanban columns). Items
// call useSortableItem(id) and spread `handle` on their grip; drops are reported once, on release, so the caller
// makes one mutate() and Undo sees one step. A keyboard drag keeps its own place (dndKeys.ts): each arrow moves it one, and
// that place is what shows, what is said and where it drops; only a pointer's place comes from what it is over.
import {
  closestCenter, closestCorners, DndContext, DragOverlay, KeyboardSensor, pointerWithin, PointerSensor, TouchSensor,
  useDroppable, useSensor, useSensors, type Announcements, type CollisionDetection, type DragEndEvent,
  type DragOverEvent, type DragStartEvent, type KeyboardCoordinateGetter, type Modifier, type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  arrayMove, horizontalListSortingStrategy, rectSortingStrategy, SortableContext, useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { createContext, use, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isArrow, listStep, nextPlace, placed, type Axis, type Box, type Groups, type Place } from './dndKeys';
import { Ico } from './Icon';

type Id = string;
const sid = (x: UniqueIdentifier) => String(x);
/** A group's own drop zone, so an empty column still takes a drop; prefixed so it can't clash with an item id. */
const GROUP = 'dnd-group:';

const INSTRUCTIONS = {
  draggable: 'To pick up an item, press Space or Enter. While dragging, use the arrow keys to move it. Press Space or Enter again to drop it in its new place, or Escape to cancel.',
};

/** Whether a drag was started with the keyboard. */
const byKey = (e: Event) => e.type === 'keydown';

function useDndSensors(keys: KeyboardCoordinateGetter) {
  return useSensors(
    // A few pixels of travel before a drag starts, so a click on the grip is still a click.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    // A short press before a touch drag, so a swipe still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keys }),
  );
}

/** The motion length in ms from --dur, which reduced motion sets to 0s (then no animation). Read at drag start. */
function durMs() {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--dur').trim();
  return v.endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000;
}
/** That length, for the items' own slide into place (useSortableItem). */
const DurCtx = createContext(0);
/** The item a keyboard drag carries between groups, a new object at each place. It is shown there itself, ringed, with
 * no lifted copy: a copy follows moves on screen, and the item's own column or page moves under it as it goes. */
const CarryCtx = createContext<{ id: Id } | null>(null);
/** The item being dragged, by pointer or keyboard. */
const ActiveCtx = createContext<Id | null>(null);
/** Its id, for a list that doesn't draw all its rows: this one has to be. */
export const useDraggedId = () => use(ActiveCtx);
const CARRIED: CSSProperties = { opacity: 1, outline: 'var(--focus)', outlineOffset: '-2px', borderRadius: 'var(--r-2)' };

const onlyY: Modifier = ({ transform }) => ({ ...transform, x: 0 });
const onlyX: Modifier = ({ transform }) => ({ ...transform, y: 0 });

interface Pos { container: Id | null; index: number; size: number }
/** Scrolling while a card is held by the edge of what scrolls, for `aim`: close to it (a share of the box) and slow
 * enough to aim (#831); the defaults are a fifth of the box and twice as fast, which a phone's narrow Board needs. */
const EDGE_SCROLL = { threshold: { x: 0.05, y: 0.1 }, acceleration: 5 };

/** Where a draggable or droppable sits, from the sortable data @dnd-kit keeps on each one. */
function posOf(data: { current?: Record<string, unknown> | undefined } | undefined): Pos | null {
  const s = data?.current?.['sortable'] as { containerId: UniqueIdentifier; index: number; items: unknown[] } | undefined;
  if (s) return { container: sid(s.containerId), index: s.index, size: s.items.length };
  const g = data?.current?.['group'];
  return typeof g === 'string' ? { container: g, index: 0, size: 0 } : null;
}

const placeSay = (index: number, size: number, group?: string) => `position ${index + 1} of ${Math.max(size, index + 1)}${group === undefined ? '' : ` in ${group}`}`;

/** keyed: a keyboard drag, whose moves and drop the surface says itself (Said). */
function announcements(name: (id: Id) => string, keyed: boolean, groupName?: (c: Id) => string, ordered = true): Announcements {
  const where = (p: Pos | null) => !p ? 'outside the list' : !ordered && groupName && p.container !== null ? groupName(p.container) : placeSay(p.index, p.size, groupName && p.container !== null ? groupName(p.container) : undefined);
  const nm = (x: UniqueIdentifier) => name(sid(x)) || 'Item';
  return {
    onDragStart: ({ active }) => `Picked up ${nm(active.id)} at ${where(posOf(active.data))}.`,
    onDragOver: ({ active, over }) => keyed ? undefined : over ? `${nm(active.id)} moved to ${where(posOf(over.data))}.` : `${nm(active.id)} is outside the list.`,
    onDragEnd: ({ active, over }) => keyed ? undefined : over ? `${nm(active.id)} dropped at ${where(posOf(over.data))}.` : `${nm(active.id)} dropped back where it was.`,
    onDragCancel: ({ active }) => `Moving ${nm(active.id)} was cancelled. It is back where it was.`,
  };
}

/** What a keyboard drag says as it goes. */
const Said = ({ children }: { children: string }) => <span className="vh" role="status" aria-live="assertive">{children}</span>;

interface Shared {
  /** The item's name for the screen reader ("Picked up In review…"). */
  name: (id: Id) => string;
  /** What follows the pointer while dragging; the item's place stays as a dimmed gap. */
  overlay: (id: Id) => ReactNode;
  children: ReactNode;
}

let drags = 0;
/** Whether an item is being carried, by pointer or keyboard: other people's changes wait for the drop (#972). */
export const carrying = () => drags > 0;

/** While dragging: counts it for carrying(), and Esc cancels the drag only: marked handled before a Radix dialog or
 * popover sees it and closes. */
function useDragging(dragging: boolean) {
  useEffect(() => {
    if (!dragging) return;
    drags++;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') e.preventDefault() };
    window.addEventListener('keydown', k, true);
    return () => { drags--; window.removeEventListener('keydown', k, true) };
  }, [dragging]);
}

function Overlay({ id, ms, render }: { id: Id | null; ms: number; render: (id: Id) => ReactNode }) {
  // Portalled so a transformed ancestor (a dialog) can't offset the fixed-position overlay.
  return createPortal(<DragOverlay dropAnimation={ms > 0 ? { duration: ms, easing: 'ease-out' } : null} className="drag-overlay">
    {id === null ? null : render(id)}</DragOverlay>, document.body);
}

/** One sortable list. `onMove` fires once on drop, with the item's new index in `ids`. */
export function SortableList({ ids, onMove, axis = 'y', name, overlay, children }: Shared & {
  ids: readonly Id[];
  onMove: (id: Id, toIndex: number) => void;
  /** 'grid': items wrap in rows and columns (a dashboard), so the drag moves freely. */
  axis?: Axis;
}) {
  // key: where a keyboard drag is, for the key handler; at: the same, to draw it (null: no drag, or a pointer's).
  const key = useRef<number | null>(null), [at, setAt] = useState<number | null>(null), [said, setSaid] = useState('');
  const [active, setActive] = useState<Id | null>(null), [ms, setMs] = useState(0);
  useDragging(active !== null);
  const go = (n: number | null) => { key.current = n; setAt(n) };
  const sensors = useDndSensors((e, { active: id, context: { collisionRect, droppableRects } }) => {
    if (key.current === null || !isArrow(e.code)) return;
    e.preventDefault();
    const d = listStep(e.code, axis), to = key.current + d;
    if (!d || to < 0 || to >= ids.length) return;
    go(to);
    setSaid(`${name(sid(id)) || 'Item'} moved to ${placeSay(to, ids.length)}.`);
    const r = droppableRects.get(ids[to]!);
    return r && collisionRect ? { x: r.left + (r.width - collisionRect.width) / 2, y: r.top + (r.height - collisionRect.height) / 2 } : undefined;
  });
  const start = ({ active: a, activatorEvent }: DragStartEvent) => {
    setMs(durMs()); setActive(sid(a.id)); setSaid(''); go(byKey(activatorEvent) ? ids.indexOf(sid(a.id)) : null);
  };
  const end = ({ active: a, over }: DragEndEvent) => {
    const id = sid(a.id), k = key.current, from = ids.indexOf(id), to = k ?? (over ? ids.indexOf(sid(over.id)) : -1);
    setActive(null); go(null);
    if (k !== null) setSaid(`${name(id) || 'Item'} dropped ${to === from ? 'back where it was' : `at ${placeSay(to, ids.length)}`}.`);
    if (to >= 0 && to !== from) onMove(id, to);
  };
  return <DndContext sensors={sensors} modifiers={axis === 'grid' ? [] : [axis === 'y' ? onlyY : onlyX]}
    collisionDetection={args => at !== null && ids[at] !== undefined ? [{ id: ids[at] }] : closestCenter(args)}
    accessibility={{ announcements: announcements(name, at !== null), screenReaderInstructions: INSTRUCTIONS }}
    onDragStart={start} onDragEnd={end} onDragCancel={() => { setActive(null); setSaid(''); go(null) }}>
    <DurCtx value={ms}><SortableContext items={ids as Id[]} strategy={axis === 'grid' ? rectSortingStrategy : axis === 'y' ? verticalListSortingStrategy : horizontalListSortingStrategy}>{children}</SortableContext></DurCtx>
    <Overlay id={active} ms={ms} render={overlay} />
    <Said>{said}</Said>
  </DndContext>;
}

const NONE: readonly Id[] = [];
const GroupsCtx = createContext<Groups>({});
const OrderedCtx = createContext(true);
/** Nothing makes room in a container without an order. */
const still = () => null;
const find = (g: Groups, id: Id) => g[id] ? id : id.startsWith(GROUP) ? id.slice(GROUP.length) : Object.keys(g).find(k => g[k]!.includes(id));

/**
 * What a drag between groups is over: the group under the pointer, and within it the item nearest the dragged one; the
 * group's own zone while it shows no item (empty or collapsed). Nearest corners across all groups (#579) let a tall
 * empty column or a narrow collapsed strip lose to the top cards of the column next to it. Outside every
 * group, the nearest corners.
 */
export const groupCollision: CollisionDetection = args => {
  const zone = pointerWithin(args).find(c => sid(c.id).startsWith(GROUP));
  if (!zone) return closestCorners(args);
  const g = sid(zone.id).slice(GROUP.length);
  const items = args.droppableContainers.filter(d => d.id !== zone.id && posOf(d.data)?.container === g);
  return items.length ? closestCorners({ ...args, droppableContainers: items }) : [zone];
};

/**
 * Items in several containers (kanban columns). Render each container with <SortableGroup>; while dragging, the item
 * shows in the container it is over. `onMove(id, toContainer, toIndex)` fires once on drop, only when something moved;
 * toIndex is its index in that container after the move.
 */
export function SortableGroups({ groups, onMove, name, groupName, overlay, aim = false, ordered = true, children }: Shared & {
  groups: Groups;
  onMove: (id: Id, toContainer: Id, toIndex: number) => void;
  /** The container's name for the screen reader ("…in Doing"). */
  groupName: (container: Id) => string;
  /** Scroll late and slowly at the edges (EDGE_SCROLL). */
  aim?: boolean;
  /** False when the containers keep no order of their own: an item goes to a container, not to a place in it. */
  ordered?: boolean;
}) {
  const [active, setActive] = useState<Id | null>(null), [ms, setMs] = useState(0), [said, setSaid] = useState('');
  const [live, setLive] = useState<Groups | null>(null), g = live ?? groups;
  useDragging(active !== null);
  const where = (at: number, n: number, group: Id) => ordered ? placeSay(at, n, groupName(group)) : groupName(group);
  // A keyboard drag's place and the groups with the item there, for the key handler; carry: one is under way.
  const key = useRef<{ groups: Groups; p: Place } | null>(null), [carry, setCarry] = useState<{ id: Id } | null>(null);
  const sensors = useDndSensors((e, { active: a, context: { droppableContainers } }) => {
    const k = key.current, id = sid(a);
    if (!k || !isArrow(e.code)) return;
    e.preventDefault();
    const boxes = new Map<Id, Box>();
    for (const c of Object.keys(k.groups)) { const b = droppableContainers.get(GROUP + c)?.node.current?.getBoundingClientRect(); if (b) boxes.set(c, b) }
    const p = nextPlace(k.groups, k.p, e.code, boxes, ordered);
    if (!p) return;
    const next = placed(k.groups, id, p);
    key.current = { groups: next, p };
    setLive(next); setCarry({ id });
    setSaid(`${name(id) || 'Item'} moved to ${where(p.at, next[p.group]!.length, p.group)}.`);
  });
  const start = ({ active: a, activatorEvent }: DragStartEvent) => {
    const id = sid(a.id), group = find(groups, id), k = byKey(activatorEvent) && group !== undefined;
    setMs(durMs()); setActive(id); setSaid(''); setCarry(k ? { id } : null);
    key.current = k ? { groups, p: { group, at: groups[group]!.indexOf(id) } } : null;
  };
  const stop = () => { setActive(null); setLive(null); setCarry(null); key.current = null };
  const over = ({ active: a, over: o }: DragOverEvent) => {
    if (!o || key.current) return;
    const id = sid(a.id), from = find(g, id), to = find(g, sid(o.id));
    if (!from || !to || from === to) return;
    // Over an item: go before it, or after it once the dragged copy's centre is past the item's (dnd-kit's
    // multi-container example), so the placement settles instead of flipping each frame.
    const dest = g[to]!, oi = dest.indexOf(sid(o.id)), r = a.rect.current.translated;
    const below = oi >= 0 && r !== null && r.top + r.height / 2 > o.rect.top + o.rect.height / 2;
    const at = oi < 0 || !ordered ? dest.length : oi + (below ? 1 : 0);
    setLive({ ...g, [from]: g[from]!.filter(x => x !== id), [to]: [...dest.slice(0, at), id, ...dest.slice(at)] });
  };
  const end = ({ active: a, over: o }: DragEndEvent) => {
    const id = sid(a.id), k = key.current, c = find(g, id);
    stop();
    if (k) {
      const { group, at } = k.p, same = groups[group]?.indexOf(id) === at;
      setSaid(`${name(id) || 'Item'} dropped ${same ? 'back where it was' : `${ordered ? 'at' : 'in'} ${where(at, k.groups[group]!.length, group)}`}.`);
      if (!same) onMove(id, group, at);
      return;
    }
    if (!o || !c) return;
    let list = g[c]!;
    const oi = list.indexOf(sid(o.id)), ai = list.indexOf(id);
    if (ordered && oi >= 0 && oi !== ai) list = arrayMove([...list], ai, oi);
    const to = list.indexOf(id);
    if (c !== find(groups, id) || to !== groups[c]!.indexOf(id)) onMove(id, c, to);
  };
  // Carried by keyboard, the item is over itself, or over a collapsed group that doesn't show it.
  const hit: CollisionDetection = args => !carry ? groupCollision(args)
    : [{ id: args.droppableContainers.some(d => d.id === carry.id) ? carry.id : GROUP + (find(g, carry.id) ?? '') }];
  return <DndContext sensors={sensors} collisionDetection={hit} autoScroll={aim ? EDGE_SCROLL : true}
    accessibility={{ announcements: announcements(name, carry !== null, groupName, ordered), screenReaderInstructions: INSTRUCTIONS }}
    onDragStart={start} onDragOver={over} onDragEnd={end} onDragCancel={() => { stop(); setSaid('') }}>
    <DurCtx value={ms}><GroupsCtx value={g}><OrderedCtx value={ordered}><CarryCtx value={carry}><ActiveCtx value={active}>{children}</ActiveCtx></CarryCtx></OrderedCtx></GroupsCtx></DurCtx>
    <Overlay id={carry ? null : active} ms={ms} render={overlay} />
    <Said>{said}</Said>
  </DndContext>;
}
/**
 * One container inside <SortableGroups>. `children` gets the ids to render (live while dragging), the ref for the
 * container's drop zone (so an empty one still takes a drop) and whether a drag is over it.
 */
export function SortableGroup({ id, axis = 'y', children }: {
  id: Id;
  axis?: 'x' | 'y';
  children: (ids: readonly Id[], dropRef: (el: HTMLElement | null) => void, isOver: boolean) => ReactNode;
}) {
  const ids = use(GroupsCtx)[id] ?? NONE, ordered = use(OrderedCtx);
  const { setNodeRef, isOver } = useDroppable({ id: GROUP + id, data: { group: id } });
  return <SortableContext id={id} items={ids as Id[]} strategy={!ordered ? still : axis === 'y' ? verticalListSortingStrategy : horizontalListSortingStrategy}>
    {children(ids, setNodeRef, isOver)}
  </SortableContext>;
}

type HandleProps = ReturnType<typeof useSortableItem>['handle'];

/** The shared grip (.drag-handle) that starts a drag: <DragHandle {...item.handle} />. */
export function DragHandle({ setActivator, label, ...rest }: HandleProps) {
  return <button ref={setActivator} type="button" className="drag-handle" {...rest} aria-label={label}><Ico n="grip" /></button>;
}

/**
 * For one sortable item: `setNode` (as ref) and `style` go on the item, `handle` on <DragHandle>, which carries the keyboard pick-up, the pointer listeners and the label. `dragging` dims the left-behind gap.
 */
export function useSortableItem(id: Id, label: string) {
  const dur = use(DurCtx);
  const { node, setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } =
    useSortable({ id, transition: dur > 0 ? { duration: dur, easing: 'ease' } : null });
  const carry = use(CarryCtx), carried = carry?.id === id;
  useEffect(() => { if (carried) node.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [carry, carried, node]);
  const style: CSSProperties = carried ? CARRIED : { transform: CSS.Translate.toString(transform), transition };
  // Kept stable while dnd-kit's parts are, so a memoized row or card doesn't re-render for a new object.
  const handle = useMemo(() => ({ ...attributes, ...listeners, setActivator: setActivatorNodeRef, label }), [attributes, listeners, setActivatorNodeRef, label]);
  return {
    setNode: setNodeRef,
    style,
    dragging: isDragging,
    handle,
  };
}
