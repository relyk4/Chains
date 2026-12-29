// The browser's history as numbered entries, so a step of Back or Forward that a changed form holds is undone by stepping
// the other way: the entries before and after stay as they were. Each entry keeps its number (n) in its state, next to
// what route.ts and itemRoute.ts keep there; one without a number is new, right after the one the page was at.
const num = () => (history.state as { n?: number } | null)?.n;
// here: the entry the page is at. holding: a step off it is being undone, so the address is ahead of the page.
let here = { hash: location.hash, n: num() ?? 0 }, holding = false, undoT: ReturnType<typeof setTimeout> | undefined;

/** Is a step being undone? */
export const stepHeld = () => holding;
/** The address of the entry the page is at, also once a step off it has landed. */
export const entryHash = () => here.hash;
/** The address of the page shown: the address bar's, but not while a held step is being undone. */
export const pageHash = () => holding ? here.hash : location.hash;
/** The page is at the address bar's entry now. */
export function keepEntry() {
  if (holding) return;
  const n = num() ?? here.n + 1;
  if (num() === undefined) history.replaceState({ ...(history.state as object | null), n }, '');
  here = { hash: location.hash, n };
}
/** Undoes the step that has just landed: once more steps pressed meanwhile have landed too. */
export function holdStep() {
  holding = true; clearTimeout(undoT);
  undoT = setTimeout(() => history.go(here.n - (num() ?? here.n + 1)));
}
/** A step landed while one is being undone: true once the page is back at its entry. */
export function undone() {
  if (num() !== here.n) { holdStep(); return false }
  clearTimeout(undoT); holding = false; return true;
}
