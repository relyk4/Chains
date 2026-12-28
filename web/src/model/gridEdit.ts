// What each Grid cell does for each kind of item (#565, decision 252): changed in place, worked out from other data, or
// not part of that kind, with the reason. web/test/gridMatrix.ts holds the reviewed table this must match.
import { FOLLOWED_KEYS } from '../../../shared/xref';
import { CF } from './fields';
import type { Item, ItemType } from './types';

export type CellMode = 'edit' | 'src' | 'none';
type Row = Partial<Record<ItemType, CellMode>> & { all?: CellMode };
const groups = (task: CellMode, rest: CellMode): Row => ({ obj: 'src', feat: 'src', task, all: rest });
const taskSum = groups('edit', 'none');
const CELLS: Record<string, Row> = Object.assign(Object.create(null) as Record<string, Row>, {
  name: { all: 'edit' }, kind: { all: 'edit' }, parent: { all: 'edit', obj: 'none' }, key: { all: 'edit' }, owner: { all: 'edit' }, due: { all: 'edit' }, rel: { all: 'edit' }, labels: { all: 'edit' }, notes: { all: 'edit' },
  status: groups('edit', 'edit'), step: groups('edit', 'edit'),
  startBy: { all: 'edit', ms: 'none' }, startedOn: taskSum, doneOn: { ...taskSum, ext: 'edit' },
  pi: { all: 'edit', obj: 'none', ext: 'none' }, sprint: { all: 'edit', obj: 'none', ext: 'none' }, deps: { all: 'edit', obj: 'none' },
  prio: { task: 'edit' }, score: { task: 'src' }, sp: taskSum, est: taskSum, logged: taskSum, left: taskSum,
  check: { all: 'src' }, flags: { all: 'src' },
} satisfies Record<string, Row>);

/** What column k's cell does for an item of this type. A custom field (#360) is editable on every kind. */
export const cellMode = (t: ItemType, k: string): CellMode => k.startsWith(CF) ? 'edit' : CELLS[k]?.[t] ?? CELLS[k]?.all ?? 'none';
/** Whether the cell is changed in place now. ro: the plan is view only for you (#375). A followed external's status,
 * dates and step come from the item it follows (#380, #506). */
export const cellEditable = (it: Item | undefined, k: string, ro: boolean) => !ro && !!it && !(it.xref && (k === 'step' || FOLLOWED_KEYS.includes(k))) && cellMode(it.type, k) === 'edit';

/** Whether the cell opens what its value is worked out from (surfaces/GridSource.tsx). */
export const cellOpens = (it: Item | undefined, k: string, ro: boolean) => !ro && !!it && cellMode(it.type, k) === 'src';
/** The tip of a worked-out cell; '' for a list of its own (Checklist) and for flags, whose chips say it. */
export const srcTip = (t: ItemType, k: string) => cellMode(t, k) !== 'src' || k === 'check' || k === 'flags' ? '' : k === 'score' ? 'Worked out from this task\'s fields. Enter opens them' : 'Worked out from its tasks. Enter opens them';

const KINDS: Record<ItemType, string> = { obj: 'Objectives', feat: 'Features', task: 'Tasks', ms: 'Milestones', ext: 'External dependencies' };
/** Why column k doesn't apply to an item of this type; '' when it does. */
export function whyNone(t: ItemType, k: string): string {
  if (cellMode(t, k) !== 'none' || !CELLS[k]) return '';
  if (k === 'pi' || k === 'sprint') return `${KINDS[t]} have no ${k === 'pi' ? 'PI' : 'sprint'}: ${t === 'obj' ? 'set it on their features or tasks' : 'they are another team\'s work'}`;
  if (k === 'parent') return 'Objectives are the top level';
  if (k === 'deps') return 'Objectives don\'t wait on anything themselves: link their features or tasks';
  if (k === 'prio' || k === 'score') return `Only tasks are ${k === 'prio' ? 'prioritized' : 'scored'}`;
  if (t === 'ms') return k === 'startBy' || k === 'startedOn' || k === 'doneOn' ? 'Milestones have one date: Target end' : 'Milestones have no work of their own to estimate';
  return k === 'startedOn' ? 'External dependencies have an Actual end only: the day they were delivered' : 'Their work isn\'t estimated in this plan';
}
