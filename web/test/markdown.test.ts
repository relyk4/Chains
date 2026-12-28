// Markdown in notes (#416): the parser behind MdText. Only http(s) links; anything else stays text.
import { describe, expect, test } from 'bun:test';
import { hasMd, parseInline, parseMd, type Inline } from '../src/model/markdown';
import { cpu } from './cpu';

/** A compact form: text as is, others as [tag, ...]. */
const f = (xs: Inline[]): unknown[] => xs.map(x => x.t === 'text' ? x.s : x.t === 'code' ? ['code', x.s] : x.t === 'ref' ? ['ref', x.kind, x.id] : x.t === 'a' ? ['a', x.href, ...f(x.c)] : [x.t, ...f(x.c)]);
const P = (s: string) => f(parseInline(s));

describe('inline', () => {
  test('bold, italic, code and nesting', () => {
    expect(P('a **b** *c* _d_ `e*f*`')).toEqual(['a ', ['b', 'b'], ' ', ['i', 'c'], ' ', ['i', 'd'], ' ', ['code', 'e*f*']]);
    expect(P('**bold _and italic_**')).toEqual([['b', 'bold ', ['i', 'and italic']]]);
  });
  test('unclosed or spaced markers and snake_case stay text', () => {
    expect(P('2 * 3 * 4')).toEqual(['2 * 3 * 4']);
    expect(P('**open')).toEqual(['**open']);
    expect(P('my_var_name and `tick')).toEqual(['my_var_name and `tick']);
  });
  test('links are http(s) only', () => {
    expect(P('[site](https://ex.com/a?b=1)')).toEqual([['a', 'https://ex.com/a?b=1', 'site']]);
    for (const bad of ['[x](javascript:alert(1))', '[x](data:text/html,hi)', '[x](//evil.com)', '[x](vbscript:y)', '[x](JaVaScRiPt:alert(1))'])
      expect(P(bad)).toEqual([bad]);
    // A space ends the address: the bracket text stays text and only the http(s) part links.
    expect(P('[x](https://a b)')).toEqual(['[x](', ['a', 'https://a', 'https://a'], ' b)']);
  });
  test('balanced parentheses stay in an address', () => {
    expect(P('[w](https://en.wikipedia.org/wiki/Foo_(bar))')).toEqual([['a', 'https://en.wikipedia.org/wiki/Foo_(bar)', 'w']]);
    expect(P('(see https://ex.com/Foo_(bar)).')).toEqual(['(see ', ['a', 'https://ex.com/Foo_(bar)', 'https://ex.com/Foo_(bar)'], ').']);
    expect(P('(https://ex.com/x)')).toEqual(['(', ['a', 'https://ex.com/x', 'https://ex.com/x'], ')']);
  });
  test('bare addresses link without trailing punctuation; other schemes don\'t', () => {
    expect(P('see https://ex.com/x.')).toEqual(['see ', ['a', 'https://ex.com/x', 'https://ex.com/x'], '.']);
    expect(P('javascript:alert(1) ftp://x')).toEqual(['javascript:alert(1) ftp://x']);
    expect(P('xhttps://ex.com')).toEqual(['xhttps://ex.com']);
  });
  test('item links stay chips, inside bold too', () => {
    expect(P('**see [[item:a-1]]** [[dec:x]]')).toEqual([['b', 'see ', ['ref', 'item', 'a-1']], ' ', ['ref', 'dec', 'x']]);
  });
  test('html is text, never markup', () => {
    expect(P('<img src=x onerror=alert(1)> <script>x</script>')).toEqual(['<img src=x onerror=alert(1)> <script>x</script>']);
  });
});

describe('blocks', () => {
  test('paragraphs keep line breaks; lists and code blocks', () => {
    const b = parseMd('one\ntwo\n\n- a\n* **b**\n\n3. x\n4. y\n```\n**not bold**\n```\nafter');
    expect(b.map(x => x.t)).toEqual(['p', 'ul', 'ol', 'pre', 'p']);
    expect(f((b[0] as { c: Inline[] }).c)).toEqual(['one\ntwo']);
    expect((b[1] as { items: { c: Inline[] }[] }).items.map(i => f(i.c))).toEqual([['a'], [['b', 'b']]]);
    expect(b[2]).toMatchObject({ start: 3 });
    expect(b[3]).toMatchObject({ s: '**not bold**' });
  });
  test('an unclosed code block runs to the end; keys are unique offsets', () => {
    const b = parseMd('a\n```\nx\n- y');
    expect(b.map(x => x.t)).toEqual(['p', 'pre']);
    const all = parseMd('- a\n- b\n\nc **d** e').flatMap(x => x.t === 'ul' ? x.items.map(i => i.at) : [x.at]);
    expect(new Set(all).size).toBe(all.length);
  });
  test('hostile input stays fast and bounded', () => {
    for (const s of ['*'.repeat(50000), '['.repeat(20000) + '](x)'.repeat(5000), '**_'.repeat(20000), '`'.repeat(30000) + 'a', 'https://'.repeat(10000), '- '.repeat(20000), '_a'.repeat(30000)]) {
      const t = cpu(); parseMd(s); // Linear work finishes in milliseconds; quadratic work on these sizes would take far longer than this.
      expect(cpu() - t).toBeLessThan(5000);
    }
    let deep = 'x'; for (let i = 0; i < 200; i++) deep = `**${deep}**`;
    expect(() => parseMd(deep)).not.toThrow();
  });
  test('hasMd spots markup only', () => {
    expect(['plain words.', 'a - b'].map(hasMd)).toEqual([false, false]);
    expect(['**x**', '- item', '1. one', 'https://x.y'].map(hasMd)).toEqual([true, true, true, true]);
  });
});
