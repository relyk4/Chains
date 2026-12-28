export interface ToastAct { label: string; run: () => void }
/** act: its one button, whose run may come after other changes, so it undoes only its own change, or says it can't.
 * err: it says something failed. still: it took another's place, so it appears without motion. */
export interface ToastMsg { msg: string; n: number; act?: ToastAct; err?: boolean; still?: boolean }
/** How many show at once; the rest wait. */
export const TOASTS_MAX = 3;

/** The messages with one more. A plain one gives way to the next that has no button, or to any when the stack is full.
 * An error gives way only to another error, once it has shown. One with a button never does. */
export function stacked(xs: readonly ToastMsg[], m: ToastMsg): ToastMsg[] {
  const full = xs.length >= TOASTS_MAX;
  const kept = xs.filter((x, i) => x.act ? true : x.err ? !m.err || (i >= TOASTS_MAX && x.msg !== m.msg) : !!m.act && !full);
  return [...kept, !m.act && kept.length < xs.length ? { ...m, still: true } : m];
}
