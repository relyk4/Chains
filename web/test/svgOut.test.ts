// The downloaded roadmap SVG (#577): plain attributes that any program draws.
import { describe, expect, test } from 'bun:test';
import { boxAt, clipLines, middleToBase, paint, plainColor, svgText, textAt, type TextLine } from '../src/model/svgOut';

describe('an SVG with plain attributes (#577)', () => {
  test('computed colours become hex and an opacity; nothing to see is null', () => {
    expect(plainColor('rgb(5, 136, 240)')).toEqual({ c: '#0588f0', a: 1 });
    expect(plainColor('rgba(0, 0, 0, 0.5)')).toEqual({ c: '#000000', a: 0.5 });
    // What color-mix() computes to.
    expect(plainColor('color(srgb 1 0.5 0 / 0.25)')).toEqual({ c: '#ff8000', a: 0.25 });
    expect(plainColor('oklab(0.627955 0.224863 0.125846)')).toEqual({ c: '#ff0000', a: 1 });
    expect(plainColor('oklab(1 0 0 / 0.5)')).toEqual({ c: '#ffffff', a: 0.5 });
    for (const v of ['rgba(0, 0, 0, 0)', 'transparent', 'none', '']) expect(plainColor(v)).toBeNull();
  });
  test('a shape carries its paint, a pattern by its id; one drawn only to be picked by is left out', () => {
    expect(paint({ fill: 'url("#a1p")', stroke: 'rgb(0, 0, 0)', 'stroke-width': '1.5px', 'stroke-dasharray': '4px, 3px', 'stroke-linecap': 'round', 'stroke-linejoin': 'miter' }))
      .toEqual({ fill: 'url(#a1p)', 'fill-opacity': undefined, stroke: '#000000', 'stroke-opacity': undefined, 'stroke-width': 1.5, 'stroke-dasharray': '4, 3', 'stroke-linecap': 'round', 'stroke-linejoin': undefined });
    expect(paint({ fill: 'none', stroke: 'rgb(0, 0, 0)' })).toMatchObject({ fill: 'none', stroke: '#000000' });
    expect(paint({ fill: 'rgba(0, 0, 0, 0)', stroke: 'none' })).toBeNull();
  });
  test('text with a halo is written twice, the halo under it, so no program needs paint-order; names are escaped', () => {
    const s = { fill: 'rgb(0, 0, 0)', stroke: 'rgb(255, 255, 255)', 'stroke-width': '3px', 'paint-order': 'stroke', 'font-family': '"A B", sans-serif', 'font-size': '13px', 'font-weight': '600', 'text-anchor': 'middle' };
    const out = textAt('R&D <x>', 10, 20.004, s).map(svgText);
    expect(out).toEqual(['<text x="10" y="20" font-family="&quot;A B&quot;, sans-serif" font-size="13" font-weight="600" text-anchor="middle" fill="none" stroke="#ffffff" stroke-width="3">R&amp;D &lt;x&gt;</text>',
      '<text x="10" y="20" font-family="&quot;A B&quot;, sans-serif" font-size="13" font-weight="600" text-anchor="middle" fill="#000000">R&amp;D &lt;x&gt;</text>']);
    expect(middleToBase(12, 4)).toBe(4);
  });
  test('a box: one outline when its borders are alike, else a rectangle per side, and its left stripe', () => {
    const side = (k: string, w: number, st = 'solid') => ({ [`border-${k}-width`]: w + 'px', [`border-${k}-style`]: w ? st : 'none', [`border-${k}-color`]: 'rgb(1, 1, 1)' });
    const all = (w: number, st?: string) => ({ ...side('top', w, st), ...side('right', w, st), ...side('bottom', w, st), ...side('left', w, st) });
    expect(boxAt(0, 0, 50, 20, { ...all(1, 'dashed'), 'border-top-left-radius': '4px', 'background-color': 'rgb(255, 255, 255)' }).map(svgText))
      .toEqual(['<rect x="0.5" y="0.5" width="49" height="19" rx="3.5" fill="#ffffff" stroke="#010101" stroke-width="1" stroke-dasharray="3 2"/>']);
    expect(boxAt(0, 0, 50, 20, { ...all(0), ...side('bottom', 1), 'box-shadow': 'rgb(5, 136, 240) 3px 0px 0px 0px inset' }).map(svgText))
      .toEqual(['<rect x="0" y="0" width="3" height="20" fill="#0588f0"/>', '<rect x="0" y="19" width="50" height="1" fill="#010101"/>']);
    expect(boxAt(0, 0, 50, 20, all(0))).toEqual([]);
  });
  test('text past its box is cut with an ellipsis, as the page cuts it', () => {
    // 10px a character.
    const line = (t: string, top: number): TextLine => ({ chars: [...t], ends: [...t].map((_, i) => 10 * (i + 1)), x: 0, top, h: 15 });
    const cut = (ls: TextLine[], right: number, bottom: number) => clipLines(ls, right, bottom, 10).map(l => l.chars.join(''));
    expect(cut([line('Data', 0)], 40, 15)).toEqual(['Data']);
    expect(cut([line('Data platform', 0)], 70, 15)).toEqual(['Data p…']);
    expect(cut([line('Customer', 0), line('onboarding', 15), line('and more', 30)], 200, 32)).toEqual(['Customer', 'onboarding…']);
  });
});
