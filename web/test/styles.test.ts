// The stylesheet's generated and data parts: radix.css matches @radix-ui/colors, and a plan saved with an earlier
// palette's colour shows today's.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { radixCss } from '../scripts/radix';
import { PAL, PAL_OLD, palNow } from '../src/styles/palette';
import { decl, ratio, token } from './colour';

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

// Small text and the grounds it is drawn on, painted bottom first (#675).
const bar = (state: string) => decl('map.css', '.b.' + state, 'background'), sp = decl('map.css', '.b:is(.doing,.done) .bsp', 'color');
const PAIRS: [string, string, string[]][] = [
  ['SP on a done bar', sp, ['var(--bg)', bar('done')]],
  ['SP on a done bar over a band', sp, ['var(--pane)', bar('done')]],
  ['SP on an in-progress bar', sp, [bar('doing')]],
  ['SP on a waiting bar', decl('map.css', '.b .bsp', 'color'), [bar('waiting')]],
  ['SP on a blocked bar', decl('map.css', '.b .bsp', 'color'), [bar('blocked')]],
  ['FS tag on the page', 'var(--FS)', ['var(--bg)']],
  ['FS tag in a panel', 'var(--FS)', ['var(--raised)']],
  ['FS tag on a panel band', 'var(--FS)', ['var(--raised2)']],
  ['Downstream chip', decl('components.css', '.chip.dir.fdn', 'color'), [decl('components.css', '.chip.dir.fdn', 'background')]],
  ['holiday on its ground', 'var(--cal-holink)', ['var(--cal-hol)']],
  ['holiday on the page', 'var(--cal-holink)', ['var(--bg)']],
  ['holiday on a band', 'var(--cal-holink)', ['var(--pane)']],
  ['primary button', 'var(--on-solid)', ['var(--solid)']],
  ['primary button, hovered', 'var(--on-solid)', ['var(--solid-hover)']],
  ['primary button, held down', 'var(--on-solid)', ['var(--solid)', 'var(--press-solid)']],
  ['primary button, hovered and held down', 'var(--on-solid)', ['var(--solid-hover)', 'var(--press-solid)']],
  ['sidebar button, hovered', 'var(--railstrong)', ['var(--brandhi)']],
];
for (const theme of ['light', 'dark'] as const) test(`small text is at least 4.5:1 on its ground (${theme})`, () => {
  expect(PAIRS.map(([what, fg, bg]) => ({ what, ratio: ratio(fg, bg, theme) })).filter(p => p.ratio < 4.5)).toEqual([]);
});

// Controls drawn smaller than 24px that a clear box or a taller lane makes easier to press (#676).
test('small controls take a press over at least 24px', () => {
  const area = (sel: string) => decl('components.css', sel, 'inset');
  expect(area(':is(.ck,.lnk:is(.bare,.inl),.pmx,.to-pick,.tk,.tmk,.lk)::after,.hit')).toBe('min(0px,calc(50% - var(--hit,var(--ctl-xs))/2))');
  expect(area('.sep-v:not(.gcw)::before')).toBe('0 calc(50% - var(--ctl-xs)/2)');
  const px = (t: string) => +/^(\d+)px$/.exec(token(t))![1]!;
  expect(px('--ctl-xs')).toBeGreaterThanOrEqual(24);
  expect(px('--om-bar')).toBeGreaterThanOrEqual(24);
  expect(2 * px('--grab')).toBeGreaterThanOrEqual(24);
});

test('an error line directly in a dialog is red, not the grey of the dialog\'s text (#847)', () => {
  const css = readFileSync(join(import.meta.dir, '..', 'src', 'styles', 'components.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  // The colour rules that match <p class="ferr"> as a child of .dlg: the most specific wins, then the last.
  const hit = ['p', '.ferr', 'p.ferr', '.dlg>p', '.dlg>.ferr', '.dlg>p.ferr', '.dlg p', '.dlg .ferr'];
  const rank = (s: string) => (s.match(/\./g)?.length ?? 0) * 10 + (/(^|[>\s])p/.test(s) ? 1 : 0);
  let best = -1, color = '';
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const c = /(?:^|;)color:([^;]+)/.exec(body!)?.[1];
    if (c) for (const s of sel!.split(',').map(x => x.trim())) if (hit.includes(s) && rank(s) >= best) { best = rank(s); color = c }
  }
  expect(color).toBe('var(--red)');
});
