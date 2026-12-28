// Moving a Backlog row (#377, #742): one move for a drag, Shift+Up and Down, the row's Move menu and its Sprint field, as
// one plan edit, one Undo step. A done task shows only in the current sprint, so taking one out of it asks first.
import { backlogPlace, backlogSame, backlogTasks, UNPLANNED, type BkSection } from '../model/backlog';
import { cell } from '../state/cell';
import { usePlan } from '../state/hooks';
import { calNames, type CalNames, sprintLbl } from '../state/planCal';
import { shownRows } from '../state/shownRows';
import { filterHides, mutate, store, toast } from '../state/store';
import { DialogShell } from '../ui/Dialog';

export const secName = (s: string, cal: CalNames | null) => s === UNPLANNED ? 'Backlog' : sprintLbl(cal, s);
/** The tasks the Backlog lists now, as its sections are cut from. */
export const listed = () => backlogTasks(store.get().plan.C, calNames.get()?.now);

interface Move { id: string; to: string; before: string | null }
/** The move of a done task waiting on the user's word. */
const asking = cell<Move | null>(null);

const focusRow = (id: string) => requestAnimationFrame(() => { shownRows.backlog?.draw(id); document.querySelector<HTMLElement>(`#bkv .bk-row[data-id="${id}"] .bk-name`)?.focus() });
/** Every task the Backlog has, those the filter hides too: what a move is ranked among. */
export const everyTask = () => backlogTasks(store.get().plan.C, calNames.get()?.now, true);
// A press under way: from the pointer going down until it is up again.
let pressing = false;
document.addEventListener('pointerdown', () => { pressing = true }, true);
for (const e of ['pointerup', 'pointercancel']) document.addEventListener(e, () => { pressing = false }, true);
/** Runs f, but not before the press that blurred the field it came from is over (#743): moving a row shifts the list, so
 * the click would land on another row than the one pressed, or on none. */
export function afterPress(f: () => void) {
  if (!pressing) { f(); return }
  const over = new AbortController(), run = () => { over.abort(); setTimeout(f) };
  for (const e of ['pointerup', 'pointercancel']) document.addEventListener(e, run, { signal: over.signal });
}
/** The move as one plan edit; a row that was shown and that the filter hides where it went says so (#744), even while it
 * is open in the panel, which keeps it listed only until that closes. */
function put({ id, to, before }: Move, shown: boolean) {
  const all = everyTask(), hid = filterHides(id);
  mutate((S, C) => backlogPlace(S, C, all, id, to, before));
  const { C } = store.get().plan, t = C.map[id];
  if (shown && !hid && t && filterHides(id)) toast(`${C.lbl[id] ?? ''} ${t.name || 'Untitled'} moved to ${secName(to, calNames.get())}, but the filter hides it. Clear the filter to see it.`);
}
/** Moves a task to section `to`, before task `before` (null: its end), and keeps focus on it unless told not to. */
export function bkMove(id: string, to: string, before: string | null, focus = true) {
  // A task the list leaves out (done in another sprint, or filtered) can still be open in the panel, and moves too.
  const list = listed(), shown = list.some(x => x.id === id), t = store.get().plan.C.map[id];
  if (!t || (shown ? backlogSame(list, id, to, before) : (t.sprint || UNPLANNED) === to)) return;
  if (shown && t.status === 'done' && (t.sprint || UNPLANNED) !== to) { asking.set({ id, to, before }); return }
  put({ id, to, before }, shown);
  if (focus) focusRow(id);
}

/** Shift+Up or Down: one place up or down the list; past a section's first or last row, into the section before or after. */
export function bkStep(secs: readonly BkSection[], id: string, d: -1 | 1) {
  const si = secs.findIndex(s => s.tasks.some(t => t.id === id)), s = secs[si]; if (!s) return;
  const ts = s.tasks.map(t => t.id), i = ts.indexOf(id), j = i + d;
  if (j >= 0 && j < ts.length) { bkMove(id, s.sprint, d < 0 ? ts[j]! : ts[j + 1] ?? null); return }
  const n = secs[si + d]; if (!n) return;
  bkMove(id, n.sprint, d < 0 ? null : n.tasks[0]?.id ?? null);
}

export function MoveDoneAsk() {
  const m = asking.use(), { C } = usePlan(), cal = calNames.use(), t = m && C.map[m.id];
  if (!m || !t) return null;
  const close = () => { asking.set(null); focusRow(m.id) };
  const go = () => {
    // The row leaves the list, so focus goes to the one after it, or before it, or else its section's header.
    const row = document.querySelector(`#bkv .bk-row[data-id="${m.id}"]`), sec = row?.closest('.bk-sec'), rows = [...sec?.querySelectorAll<HTMLElement>('.bk-row') ?? []], i = rows.findIndex(r => r === row), near = rows[i + 1] ?? rows[i - 1];
    put(m, true);
    asking.set(null);
    if (near?.dataset.id) focusRow(near.dataset.id); else requestAnimationFrame(() => sec?.querySelector<HTMLElement>('.bk-tog')?.focus());
  };
  return <DialogShell open onClose={close} id="bk-done-dlg" labelledBy="bk-done-h" className="sm" dismiss="backdrop">
    <h2 id="bk-done-h">Move a finished task?</h2>
    <p>{`${C.lbl[t.id] ?? ''} ${t.name || 'Untitled'} is done in ${secName(t.sprint ?? UNPLANNED, cal)}. Moving it to ${secName(m.to, cal)} takes its points out of that sprint, and it leaves this list, which shows finished tasks in the current sprint only.`}</p>
    <div className="btns">
      <button type="button" className="btn pri" id="bk-done-go" onClick={go}>Move it</button>
      <button type="button" className="btn" id="bk-done-no" onClick={close}>Cancel</button>
    </div>
  </DialogShell>;
}
