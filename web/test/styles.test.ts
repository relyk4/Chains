// The stylesheet's generated and data parts: radix.css matches @radix-ui/colors, and a plan saved with an earlier
// palette's colour shows today's.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { radixCss } from '../scripts/radix';
import { PAL, PAL_OLD, palNow } from '../src/styles/palette';

const RADIX = readFileSync(join(import.meta.dir, '..', 'src', 'styles', 'radix.css'), 'utf8');

test('radix.css is the generated file (run bun scripts/radix.ts)', () => {
  expect(RADIX).toBe(radixCss());
});

test('PAL is the light Radix steps palette.ts names', () => {
  const steps = ['blue-10', 'teal-10', 'violet-10', 'ruby-10', 'amber-11', 'grass-10', 'lime-11', 'plum-10', 'cyan-10', 'slate-11'];
  expect(steps.map(s => RADIX.match(new RegExp(`--${s}:light-dark\\((#\\w+)`))![1])).toEqual(PAL);
});

test('earlier palettes map slot for slot onto PAL; other colours are kept', () => {
  for (const p of PAL_OLD) p.forEach((c, i) => expect(palNow(c)).toBe(PAL[i]!));
  expect(palNow('#123456')).toBe('#123456');
});

test('tokens.css defines each token once in :root', () => {
  const css = readFileSync(join(import.meta.dir, '..', 'src', 'styles', 'tokens.css'), 'utf8');
  // The first rule is the base :root block; later rules are theme and motion overrides.
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const root = bare.slice(bare.indexOf('{') + 1, bare.indexOf('}'));
  const seen = new Set<string>(), twice: string[] = [];
  for (const m of root.matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:/g)) {
    const name = m[1]!;
    if (seen.has(name)) twice.push(name); else seen.add(name);
  }
  expect(twice).toEqual([]);
});
