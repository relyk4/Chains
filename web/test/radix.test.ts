// One copy of each part the Radix packages share (decision 269): two react-dismissable-layers wouldn't know of each
// other's open layers, and one Esc would close both.
import { expect, test } from 'bun:test';

test('the lockfile holds one version of each Radix package', async () => {
  const lock = await Bun.file(new URL('../bun.lock', import.meta.url)).text(), names = new Map<string, Set<string>>();
  for (const [, name, v] of lock.matchAll(/\["(@radix-ui\/[\w-]+)@([\d.]+)"/g)) names.set(name!, (names.get(name!) ?? new Set()).add(v!));
  expect(names.has('@radix-ui/react-dismissable-layer')).toBe(true);
  expect([...names].filter(([, v]) => v.size > 1).map(([n, v]) => `${n}: ${[...v].join(', ')}`)).toEqual([]);
});
