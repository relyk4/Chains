// A feature's or objective's story points (#565), added up from its tasks.
import { tasksUnder } from './compute';
import type { Computed, Item } from './types';

/** The total of its tasks' points; undefined when none has any. */
export const spSum = (C: Computed, it: Item) => { const s = tasksUnder(C, it).filter(t => t.sp !== undefined); return s.length ? s.reduce((n, t) => n + t.sp!, 0) : undefined };
