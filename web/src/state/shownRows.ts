// The rows a view's long list shows, in order, drawn or not (decision 286): what reads the rows on screen (select all, a
// range, a drag, Go to) asks here, as the page only holds the ones near the window.
import type { View } from '../model/types';

export interface ShownRows {
  /** Every row's id, top to bottom, headings included. */
  ids: readonly string[];
  /** Draws row id wherever the page is scrolled to, at once, and keeps it drawn until the next one asked for. */
  draw: (id: string) => void;
  /** Where row id is in the window, drawn or not. */
  place: (id: string) => { top: number; bottom: number } | null;
  /** The last row that starts at or above y in the window, drawn or not, by its place in ids, or -1. */
  over: (y: number) => number;
}
export const shownRows: Partial<Record<View, ShownRows>> = {};
