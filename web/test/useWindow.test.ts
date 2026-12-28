// The rows of a long list that are drawn (#655, #859): the slice in view and the row that has the focus. What the keys do
// with them needs a laid-out page, so it was checked in a browser (the PR for #859).
import { describe, expect, test } from 'bun:test';
import { rowKeys, windowParts, type Part } from '../src/ui/useWindow';

/** The parts in short: "8+" and a gap's key for rows left out, "[8-41]" for rows drawn. */
const say = (ps: Part[]) => ps.reduce<string[]>((out, p) => {
  if ('gap' in p) return [...out, `${p.gap} ${p.k}`];
  const last = out.at(-1)?.match(/^\[(\d+)-(\d+)\]$/);
  if (last && +last[2]! === p.row - 1) out.pop();
  return [...out, `[${last && +last[2]! === p.row - 1 ? last[1] : p.row}-${p.row}]`];
}, []);

describe('the rows of a long list that are drawn (#859)', () => {
  test('the row with the focus is drawn too, wherever the list is scrolled', () => {
    expect(say(windowParts(20000, 0, 32))).toEqual(['[0-31]', '19968 end']);
    expect(say(windowParts(20000, 0, 32, 5))).toEqual(['[0-31]', '19968 end']);
    expect(say(windowParts(20000, 96, 144, 5))).toEqual(['5 top', '[5-5]', '90 below', '[96-143]', '19856 end']);
    expect(say(windowParts(20000, 0, 32, 19999))).toEqual(['[0-31]', '19967 above', '[19999-19999]']);
    expect(say(windowParts(20000, 96, 144, 95))).toEqual(['95 top', '[95-143]', '19856 end']);
  });
  test('rows drawn and rows left out are always the whole list, and no two gaps share a key', () => {
    for (const pin of [-1, 0, 7, 8, 39, 40, 299, 300]) for (const [from, to] of [[0, 32], [8, 40], [268, 300]] as const) {
      const ps = windowParts(300, from, to, pin), ks = ps.flatMap(p => 'gap' in p ? [p.k] : []);
      expect([ps.reduce((s, p) => s + ('gap' in p ? p.gap : 1), 0), new Set(ks).size]).toEqual([300, ks.length]);
    }
  });
});
test('Tab is the browser\'s own while the row with the focus is in the box, also under the sticky head (#859)', () => {
  // A box from 100 to 500 with a head of 40, and a row 36 tall at `top`. true: the list took the key over.
  const taken = (key: string, top: number) => {
    let took = false; const at = { top, bottom: top + 36, height: 36 }, ctl = { closest: () => ({ getBoundingClientRect: () => at }), className: '' };
    const box = { contains: () => true, querySelector: () => ({ offsetHeight: 40 }), querySelectorAll: () => [], getBoundingClientRect: () => ({ top: 100 }), clientHeight: 400, focus: () => { /* the box itself */ } };
    rowKeys({ key, target: ctl, preventDefault: () => { took = true } } as unknown as Parameters<typeof rowKeys>[0], box as unknown as HTMLElement, 'tr');
    return took;
  };
  expect([200, 104, 80, 470].map(y => taken('Tab', y))).toEqual([false, false, false, false]);
  // Scrolled away from it, above or below, Tab goes to the rows in view.
  expect([40, 520].map(y => taken('Tab', y))).toEqual([true, true]);
});
