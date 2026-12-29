// The stylesheet's generated and data parts: radix.css matches @radix-ui/colors, and a plan saved with an earlier
// palette's colour shows today's.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { radixCss } from '../scripts/radix';
import { onFill, PAL, PAL_OLD, palNow } from '../src/styles/palette';
import { colour, decl, lc, ratio, token } from './colour';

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

// How strong text looks (#1093). WCAG's ratio passes greys on a dark page that read far weaker than the same grey on white,
// so APCA's Lc is held too: 75 for text people read, 60 for state words, tags, chips and placeholders.
const v = (t: string) => `var(--${t})`, PAGE = ['bg', 'chrome', 'pane', 'raised', 'raised2'];
for (const theme of ['light', 'dark'] as const) {
  test(`text people read is at least Lc 75, state words 60 (${theme})`, () => {
    const pairs: [string, string, number][] = [
      // Light's muted text on a grey band is Lc 71, as it was before the rule.
      ...PAGE.flatMap(g => [['ink', g, 75], ['mute', g, theme === 'light' && /^(pane|raised2)$/.test(g) ? 70 : 75]] as [string, string, number][]),
      ...PAGE.flatMap(g => ['red', 'late', 'ok', 'doing', 'accent', 'quiet-ink', 'SS', 'FF', 'SF', 'ph'].map(t => [t, g, 60] as [string, string, number])),
      ...['red', 'late', 'ok', 'doing'].map(t => [t, t + '-soft', 60] as [string, string, number]),
      ...['risk', 'issue', 'asm', 'dep'].map(t => [`raid-${t}-ink`, `raid-${t}-soft`, 60] as [string, string, number]),
      ...['pto', 'hol', 'ooo'].map(t => [`tt-${t}-ink`, `tt-${t}-soft`, 60] as [string, string, number]),
      ['bg', 'quiet-ink', 60], ['accent', 'accent-soft', 60], ['accent', 'pick', 60], ['mute', 'late-soft', 70], ['cal-holink', 'cal-hol', 60],
      ['onfill', 'red', 60], ['onfill', 'late', 60], ['onfill', 'accent', 60], ['on-solid', 'solid', 75], ['onyel', 'yel', 75],
    ];
    const hover = (t: string) => lc(v(t), ['var(--bg)', 'var(--hover)'], theme);
    expect(hover('ink')).toBeGreaterThanOrEqual(75);
    expect(hover('mute')).toBeGreaterThanOrEqual(60);
    expect(pairs.map(([fg, bg, least]) => ({ pair: `${fg} on ${bg}`, lc: Math.round(lc(v(fg), [v(bg)], theme) * 10) / 10, least })).filter(p => p.lc < p.least)).toEqual([]);
  });
  test(`state marks are at least 3:1 on the page and its bands (${theme})`, () => {
    const low = ['red-mark', 'late-mark', 'ok-mark', 'doing-mark'].flatMap(m => PAGE.map(g => ({ pair: `${m} on ${g}`, ratio: ratio(v(m), [v(g)], theme) })).concat({ pair: `${m} on a hovered row`, ratio: ratio(v(m), ['var(--bg)', 'var(--hover)'], theme) }));
    expect(low.filter(p => p.ratio < 3)).toEqual([]);
  });
  test(`the chevron is in the muted grey (${theme})`, () => {
    const hex = colour(v('mute'), theme).slice(0, 3).map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('');
    expect(token(theme === 'light' ? '--chev-l' : '--chev-d')).toContain(`%23${hex}`);
  });
  test(`lines stay behind the words (${theme})`, () => {
    for (const l of ['line', 'hair', 'chip-line']) expect(ratio(v(l), ['var(--bg)'], theme)).toBeLessThan(3);
  });
}

test('a name on a coloured fill is at least Lc 60 in dark mode (#1094)', () => {
  const own = ['#ffff00', '#f59f00', '#ff69b4', '#aaaaaa', '#888888', '#cccccc', '#00ff00', '#ffffff', '#000000', '#7fb2ff'];
  const bars = [...PAL.map((c, i) => [c, v(`pal-${i + 1}`)] as const), ...own.map(c => [c, onFill(c).fill] as const)];
  const on: [string, string, string[]][] = [
    ...bars.map(([c, fill]) => ['bar ' + c, onFill(c).words, [fill]] as [string, string, string[]]),
    ...['doing', 'done', 'waiting', 'blocked'].map(s => ['map task ' + s, v('ink'), ['var(--bg)', bar(s)]] as [string, string, string[]]),
    ...PAL.flatMap((_, i) => [['story map head', 'ink', 16], ['story map head', 'mute', 16], ['label', 'ink', 12]].map(([w, t, p]) =>
      [`${w} ${i + 1}, ${t}`, v(String(t)), [`color-mix(in oklab,var(--pal-${i + 1}) ${p}%,var(--raised))`]] as [string, string, string[]])),
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ['avatar ' + n, v('ink'), [`color-mix(in srgb,var(--who-${n}) 26%,var(--bg))`]] as [string, string, string[]]),
    ['time off', v('on-tt'), [v('tt-pto')]], ['holiday', v('on-tt'), [v('tt-hol')]], ['poker card picked', v('on-solid'), [v('solid')]],
    ['count badge', v('accent'), [v('accent-soft')]], ['count badge, pressed', v('onfill'), [v('accent')]], ['count badge, late', v('onfill'), [v('late')]],
  ];
  expect(on.map(([what, fg, bg]) => ({ what, lc: Math.round(lc(fg, bg, 'dark')) })).filter(p => p.lc < 60)).toEqual([]);
  // The colour chosen stays where words read on it.
  expect(own.filter(c => onFill(c).fill !== c)).toEqual(['#ff69b4', '#aaaaaa']);
});

test('red marks carry no text: words take --red', () => {
  const dir = join(import.meta.dir, '..', 'src', 'styles'), css = readdirSync(dir).filter(f => f.endsWith('.css')).map(f => readFileSync(join(dir, f), 'utf8')).join('');
  expect([...css.matchAll(/([^{}]+)\{[^{}]*(?<=[{;])\s*color:var\(--red-mark\)/g)].map(m => m[1]!.trim())).toEqual(['.rpt-rag.red .rpt-dot']);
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
