// The Grid's column by type matrix (#565, decision 252), as reviewed: what each cell does for each kind of item.
//   edit  changed in place, with the item editor's own control
//   src   worked out from other data: opens what it comes from
//   none  doesn't apply to that kind: a muted dash that says why
// Custom fields are `edit` on every kind. A followed external's status, dates and step stay read only whatever this says.
import type { ItemType } from '../src/model/types';

export type Mode = 'edit' | 'src' | 'none';
export const TYPES: ItemType[] = ['obj', 'feat', 'task', 'ms', 'ext'];

const T = `
column      obj    feat   task   ms     ext
name        edit   edit   edit   edit   edit
key         edit   edit   edit   edit   edit
kind        edit   edit   edit   edit   edit
parent      none   edit   edit   edit   edit
owner       edit   edit   edit   edit   edit
status      src    src    edit   edit   edit
startBy     edit   edit   edit   none   edit
due         edit   edit   edit   edit   edit
startedOn   src    src    edit   none   none
doneOn      src    src    edit   none   edit
rel         edit   edit   edit   edit   edit
pi          none   edit   edit   edit   none
sprint      none   edit   edit   edit   none
labels      edit   edit   edit   edit   edit
deps        none   edit   edit   edit   edit
step        src    src    edit   edit   edit
prio        none   none   edit   none   none
score       none   none   src    none   none
sp          src    src    edit   none   none
est         src    src    edit   none   none
logged      src    src    edit   none   none
left        src    src    edit   none   none
check       src    src    src    src    src
flags       src    src    src    src    src
notes       edit   edit   edit   edit   edit
`;
export const MATRIX: Record<string, Record<ItemType, Mode>> = Object.fromEntries(T.trim().split('\n').slice(1).map(l => {
  const [k, ...m] = l.trim().split(/\s+/);
  return [k!, Object.fromEntries(TYPES.map((t, i) => [t, m[i] as Mode])) as Record<ItemType, Mode>];
}));
