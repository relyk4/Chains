// The dates along a chart's foot never touch or leave the chart (#968), whatever its width and with or without years.
import { expect, test } from 'bun:test';
import { fitLabels, textW } from '../src/ui/chartAxis';

const box = (l: ReturnType<typeof fitLabels>[number]) => { const n = textW(l.t), a = l.anchor === 'start' ? l.x : l.anchor === 'end' ? l.x - n : l.x - n / 2; return [a, a + n] as const };

test('labels keep clear of each other and inside the chart at every width', () => {
  for (const t of ['Dec 28', 'Dec 28, 2026']) for (const n of [1, 2, 10, 60]) for (let w = 288; w < 1300; w += 7) {
    const all = Array.from({ length: n }, (_, i) => ({ x: 36 + (w - 48) * (n > 1 ? i / (n - 1) : 0.5), t })), got = fitLabels(all, w), at = got.map(box);
    expect(got.length).toBeGreaterThan(0);
    expect([at[0]![0] >= 0, at.at(-1)![1] <= w, at.every((b, i) => !i || b[0] > at[i - 1]![1])]).toEqual([true, true, true]);
  }
});
test('every label shows when there is room, and the last always does', () => {
  const at = (w: number) => fitLabels(['a', 'b', 'c', 'd'].map((t, i) => ({ x: i * w / 3, t })), w).map(l => l.t).join('');
  expect([at(300), at(40), at(20)]).toEqual(['abcd', 'bd', 'd']);
});
test('a label to keep shows, the ones it would touch do not, and the rest are spaced among themselves', () => {
  const at = ['a', 'b', 'c', 'd'].map((t, i) => ({ x: 10 + i * 20, t }));
  expect(fitLabels(at, 300, { x: 280, t: 'end' }).map(l => l.t)).toEqual(['a', 'b', 'c', 'd', 'end']);
  expect(fitLabels(at, 84, { x: 74, t: 'end' }).map(l => l.t)).toEqual(['a', 'b', 'end']);
});
