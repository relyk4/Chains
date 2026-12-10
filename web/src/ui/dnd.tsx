// The shared drag and drop layer (#480) on @dnd-kit (decision 166). Every sortable surface uses it, so pointer, touch
// and keyboard drags, the screen reader's words, auto-scroll and the lifted overlay behave the same everywhere.
// SortableList orders one list; SortableGroups moves items within and between containers (kanban columns). Items
// call useSortableItem(id) and spread `handle` on their grip; drops are reported once, on release, so the caller
// makes one mutate() and Undo sees one step.
import {
  closestCenter, closestCorners, DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, useDroppable,
  useSensor, useSensors, type Announcements, type DragEndEvent, type DragOverEvent,
  type DropAnimation, type Modifier, type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  arrayMove, horizontalListSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { createContext, use, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Ico } from './Icon';

type Id = string;
const sid = (x: UniqueIdentifier) => String(x);
/** A group's own drop zone, so an empty column still takes a drop; prefixed so it can't clash with an item id. */
const GROUP = 'dnd-group:';

const INSTRUCTIONS = {
  draggable: 'To pick up an item, press Space or Enter. While dragging, use the arrow keys to move it. Press Space or Enter again to drop it in its new place, or Escape to cancel.',
};

function useDndSensors() {
  return useSensors(
    // A few pixels of travel before a drag starts, so a click on the grip is still a click.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    // A short press before a touch drag, so a swipe still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
}

/** The drop animation, timed by --dur, which reduced motion sets to 0s (then none at all). Read in a handler. */
function dropAnim(): DropAnimation | null {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--dur').trim();
  const ms = v.endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000;
  return ms > 0 ? { duration: ms, easing: 'ease-out' } : null;
}

const onlyY: Modifier = ({ transform }) => ({ ...transform, x: 0 });
const onlyX: Modifier = ({ transform }) => ({ ...transform, y: 0 });

interface Pos { container: Id | null; index: number; size: number }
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

function Overlay({ id, anim, render }: { id: Id | null; anim: DropAnimation | null; render: (id: Id) => ReactNode }) {
  useEscGuard(id !== null);
  // Portalled so a transformed ancestor (a dialog) can't offset the fixed-position overlay.
  return createPortal(<DragOverlay dropAnimation={anim} className="drag-overlay">{id === null ? null : render(id)}</DragOverlay>, document.body);
}

/** One sortable list. `onMove` fires once on drop, with the item's new index in `ids`. */
export function SortableList({ ids, onMove, axis = 'y', name, overlay, children }: Shared & {
  ids: readonly Id[];
  onMove: (id: Id, toIndex: number) => void;
  axis?: 'x' | 'y';
}) {
  const sensors = useDndSensors(), [active, setActive] = useState<Id | null>(null), [anim, setAnim] = useState<DropAnimation | null>(null);
  const end = ({ active: a, over }: DragEndEvent) => {
    setActive(null);
    if (!over || a.id === over.id) return;
    const to = ids.indexOf(sid(over.id));
    if (to >= 0) onMove(sid(a.id), to);
  };
  return <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[axis === 'y' ? onlyY : onlyX]}
    accessibility={{ announcements: announcements(name), screenReaderInstructions: INSTRUCTIONS }}
    onDragStart={({ active: a }) => { setAnim(dropAnim()); setActive(sid(a.id)) }} onDragEnd={end} onDragCancel={() => setActive(null)}>
    <SortableContext items={ids as Id[]} strategy={axis === 'y' ? verticalListSortingStrategy : horizontalListSortingStrategy}>{children}</SortableContext>
    <Overlay id={active} anim={anim} render={overlay} />
  </DndContext>;
}

type Groups = Readonly<Record<Id, readonly Id[]>>;
const NONE: readonly Id[] = [];
const GroupsCtx = createContext<Groups>({});
const find = (g: Groups, id: Id) => g[id] ? id : id.startsWith(GROUP) ? id.slice(GROUP.length) : Object.keys(g).find(k => g[k]!.includes(id));

/**
 * Items in several containers (kanban columns). Render each container with <SortableGroup>; while dragging, the item
 * shows in the container it is over. `onMove(id, toContainer, toIndex)` fires once on drop, only when something moved;
 * toIndex is its index in that container after the move.
 */
export function SortableGroups({ groups, onMove, name, groupName, overlay, children }: Shared & {
  groups: Groups;
  onMove: (id: Id, toContainer: Id, toIndex: number) => void;
  /** The container's name for the screen reader ("…in Doing"). */
  groupName: (container: Id) => string;
}) {
  const sensors = useDndSensors(), [active, setActive] = useState<Id | null>(null), [anim, setAnim] = useState<DropAnimation | null>(null);
  const [live, setLive] = useState<Groups | null>(null), g = live ?? groups;
  const over = ({ active: a, over: o }: DragOverEvent) => {
    if (!o) return;
    const id = sid(a.id), from = find(g, id), to = find(g, sid(o.id));
    if (!from || !to || from === to) return;
    const dest = g[to]!, at = dest.indexOf(sid(o.id));
    setLive({ ...g, [from]: g[from]!.filter(x => x !== id), [to]: [...dest.slice(0, at < 0 ? dest.length : at), id, ...dest.slice(at < 0 ? dest.length : at)] });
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
  return <DndContext sensors={sensors} collisionDetection={closestCorners}
    accessibility={{ announcements: announcements(name, groupName), screenReaderInstructions: INSTRUCTIONS }}
    onDragStart={({ active: a }) => { setAnim(dropAnim()); setActive(sid(a.id)) }} onDragOver={over} onDragEnd={end}
    onDragCancel={() => { setActive(null); setLive(null) }}>
    <GroupsCtx value={g}>{children}</GroupsCtx>
    <Overlay id={active} anim={anim} render={overlay} />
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
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id });
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };
  return {
    setNode: setNodeRef,
    style,
    dragging: isDragging,
    handle: { ...attributes, ...listeners, setActivator: setActivatorNodeRef, label },
  };
}
