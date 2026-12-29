// Which element a focus inside a sideways-scrolled view should bring into view (#344). Apart from hscroll.ts, which
// touches the DOM at load, so it can be tested on its own.
interface Near<E> { closest(sel: string): E | null }
/** What a focusin in box b should reveal, or null: nothing while a press is down, for the box itself, its scrollbar or the Grid's
 * whole table, which its tab gives the focus. */
export function focusTarget<E extends Near<E>>(b: E, tg: E, down: boolean): E | null {
  return down || tg === b || tg.closest('.hsb') || tg.closest('.gt') === tg ? null : tg.closest('td,th') ?? tg;
}
