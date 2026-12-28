// The shared drag and drop layer (#480) on @dnd-kit (decision 166). Every sortable surface uses it, so pointer, touch
// and keyboard drags, the screen reader's words, auto-scroll and the lifted overlay behave the same everywhere.
// SortableList orders one list (or a wrapping grid); SortableGroups moves items within and between containers (kanban columns). Items
// call useSortableItem(id) and spread `handle` on their grip; drops are reported once, on release, so the caller
// makes one mutate() and Undo sees one step.
import {
  closestCenter, closestCorners, DndContext, DragOverlay, KeyboardSensor, pointerWithin, PointerSensor, TouchSensor,
  useDroppable, useSensor, useSensors, type Announcements, type CollisionDetection, type DragEndEvent,
  type DragOverEvent, type KeyboardCoordinateGetter, type Modifier, type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  arrayMove, horizontalListSortingStrategy, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { createContext, use, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Ico } from './Icon';

type Id = string;
const sid = (x: UniqueIdentifier) => String(x);
/** A group's own drop zone, so an empty column still takes a drop; prefixed so it can't clash with an item id. */
const GROUP = 'dnd-group:';

const INSTRUCTIONS = {
  draggable: 'To pick up an item, press Space or Enter. While dragging, use the arrow keys to move it. Press Space or Enter again to drop it in its new place, or Escape to cancel.',
};

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
/** Arrow keys in a wrapping grid (#684): one place later or earlier. By the places on screen, cards of different widths
 * sent the moved one the wrong way. The moved card is centred on the place, which closestCenter() then picks. */
export const gridKeys: KeyboardCoordinateGetter = (e, { context: { active, over, collisionRect, droppableRects } }) => {
  const d = STEP[e.code], items = (active?.data.current?.['sortable'] as { items: UniqueIdentifier[] } | undefined)?.items;
  if (!d || !active || !items || !collisionRect) return;
  e.preventDefault();
  const to = items[items.indexOf((over ?? active).id) + d], r = to === undefined ? undefined : droppableRects.get(to);
  return r && { x: r.left + (r.width - collisionRect.width) / 2, y: r.top + (r.height - collisionRect.height) / 2 };
};

function useDndSensors(keys: KeyboardCoordinateGetter = sortableKeyboardCoordinates) {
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

function announcements(name: (id: Id) => string, groupName?: (c: Id) => string): Announcements {
  const where = (p: Pos | null) => !p ? 'outside the list'
    : `position ${p.index + 1} of ${Math.max(p.size, p.index + 1)}${groupName && p.container !== null ? ` in ${groupName(p.container)}` : ''}`;
  const nm = (x: UniqueIdentifier) => name(sid(x)) || 'Item';
  return {
    onDragStart: ({ active }) => `Picked up ${nm(active.id)} at ${where(posOf(active.data))}.`,
    onDragOver: ({ active, over }) => over ? `${nm(active.id)} moved to ${where(posOf(over.data))}.` : `${nm(active.id)} is outside the list.`,
    onDragEnd: ({ active, over }) => over ? `${nm(active.id)} dropped at ${where(posOf(over.data))}.` : `${nm(active.id)} dropped back where it was.`,
    onDragCancel: ({ active }) => `Moving ${nm(active.id)} was cancelled. It is back where it was.`,
  };
}

interface Shared {
  /** The item's name for the screen reader ("Picked up In review…"). */
  name: (id: Id) => string;
  /** What follows the pointer while dragging; the item's place stays as a dimmed gap. */
  overlay: (id: Id) => ReactNode;
  children: ReactNode;
}

/** While dragging, Esc cancels the drag only: marked handled before a Radix dialog or popover sees it and closes. */
function useEscGuard(dragging: boolean) {
  useEffect(() => {
    if (!dragging) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') e.preventDefault() };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [dragging]);
}

function Overlay({ id, ms, render }: { id: Id | null; ms: number; render: (id: Id) => ReactNode }) {
  useEscGuard(id !== null);
  // Portalled so a transformed ancestor (a dialog) can't offset the fixed-position overlay.
  return createPortal(<DragOverlay dropAnimation={ms > 0 ? { duration: ms, easing: 'ease-out' } : null} className="drag-overlay">
    {id === null ? null : render(id)}</DragOverlay>, document.body);
}

/** One sortable list. `onMove` fires once on drop, with the item's new index in `ids`. */
export function SortableList({ ids, onMove, axis = 'y', name, overlay, children }: Shared & {
  ids: readonly Id[];
  onMove: (id: Id, toIndex: number) => void;
  /** 'grid': items wrap in rows and columns (a dashboard), so the drag moves freely. */
  axis?: 'x' | 'y' | 'grid';
}) {
  const sensors = useDndSensors(axis === 'grid' ? gridKeys : undefined), [active, setActive] = useState<Id | null>(null), [ms, setMs] = useState(0);
  const end = ({ active: a, over }: DragEndEvent) => {
    setActive(null);
    if (!over || a.id === over.id) return;
    const to = ids.indexOf(sid(over.id));
    if (to >= 0) onMove(sid(a.id), to);
  };
  return <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={axis === 'grid' ? [] : [axis === 'y' ? onlyY : onlyX]}
    accessibility={{ announcements: announcements(name), screenReaderInstructions: INSTRUCTIONS }}
    onDragStart={({ active: a }) => { setMs(durMs()); setActive(sid(a.id)) }} onDragEnd={end} onDragCancel={() => setActive(null)}>
    <DurCtx value={ms}><SortableContext items={ids as Id[]} strategy={axis === 'grid' ? rectSortingStrategy : axis === 'y' ? verticalListSortingStrategy : horizontalListSortingStrategy}>{children}</SortableContext></DurCtx>
    <Overlay id={active} ms={ms} render={overlay} />
  </DndContext>;
}

type Groups = Readonly<Record<Id, readonly Id[]>>;
const NONE: readonly Id[] = [];
const GroupsCtx = createContext<Groups>({});
const find = (g: Groups, id: Id) => g[id] ? id : id.startsWith(GROUP) ? id.slice(GROUP.length) : Object.keys(g).find(k => g[k]!.includes(id));

/**
 * What a drag between groups is over: the group under the pointer, and within it the item nearest the dragged one; the
 * group's own zone while it shows no item (empty or collapsed). Nearest corners across all groups (#579) let a tall
 * empty column or a narrow collapsed strip lose to the top cards of the column next to it. Without a pointer (a
 * keyboard drag) or outside every group, the nearest corners as before.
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
export function SortableGroups({ groups, onMove, name, groupName, overlay, aim = false, children }: Shared & {
  groups: Groups;
  onMove: (id: Id, toContainer: Id, toIndex: number) => void;
  /** The container's name for the screen reader ("…in Doing"). */
  groupName: (container: Id) => string;
  /** Scroll late and slowly at the edges (EDGE_SCROLL). */
  aim?: boolean;
}) {
  const sensors = useDndSensors(), [active, setActive] = useState<Id | null>(null), [ms, setMs] = useState(0);
  const [live, setLive] = useState<Groups | null>(null), g = live ?? groups;
  const over = ({ active: a, over: o }: DragOverEvent) => {
    if (!o) return;
    const id = sid(a.id), from = find(g, id), to = find(g, sid(o.id));
    if (!from || !to || from === to) return;
    // Over an item: go before it, or after it once the dragged copy's centre is past the item's (dnd-kit's
    // multi-container example), so the placement settles instead of flipping each frame.
    const dest = g[to]!, oi = dest.indexOf(sid(o.id)), r = a.rect.current.translated;
    const below = oi >= 0 && r !== null && r.top + r.height / 2 > o.rect.top + o.rect.height / 2;
    const at = oi < 0 ? dest.length : oi + (below ? 1 : 0);
    setLive({ ...g, [from]: g[from]!.filter(x => x !== id), [to]: [...dest.slice(0, at), id, ...dest.slice(at)] });
  };
  const end = ({ active: a, over: o }: DragEndEvent) => {
    const id = sid(a.id), c = find(g, id);
    setActive(null); setLive(null);
    if (!o || !c) return;
    let list = g[c]!;
    const oi = list.indexOf(sid(o.id)), ai = list.indexOf(id);
    if (oi >= 0 && oi !== ai) list = arrayMove([...list], ai, oi);
    const to = list.indexOf(id);
    if (c !== find(groups, id) || to !== groups[c]!.indexOf(id)) onMove(id, c, to);
  };
  return <DndContext sensors={sensors} collisionDetection={groupCollision} autoScroll={aim ? EDGE_SCROLL : true}
    accessibility={{ announcements: announcements(name, groupName), screenReaderInstructions: INSTRUCTIONS }}
    onDragStart={({ active: a }) => { setMs(durMs()); setActive(sid(a.id)) }} onDragOver={over} onDragEnd={end}
    onDragCancel={() => { setActive(null); setLive(null) }}>
    <DurCtx value={ms}><GroupsCtx value={g}>{children}</GroupsCtx></DurCtx>
    <Overlay id={active} ms={ms} render={overlay} />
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
  const ids = use(GroupsCtx)[id] ?? NONE;
  const { setNodeRef, isOver } = useDroppable({ id: GROUP + id, data: { group: id } });
  return <SortableContext id={id} items={ids as Id[]} strategy={axis === 'y' ? verticalListSortingStrategy : horizontalListSortingStrategy}>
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
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } =
    useSortable({ id, transition: dur > 0 ? { duration: dur, easing: 'ease' } : null });
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };
  // Kept stable while dnd-kit's parts are, so a memoized row or card doesn't re-render for a new object.
  const handle = useMemo(() => ({ ...attributes, ...listeners, setActivator: setActivatorNodeRef, label }), [attributes, listeners, setActivatorNodeRef, label]);
  return {
    setNode: setNodeRef,
    style,
    dragging: isDragging,
    handle,
  };
}
