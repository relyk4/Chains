// Links typed into text (#353): the token, the picker's trigger and its ranking (model/textLinks.ts).
import { describe, expect, test } from 'bun:test';
import { norm } from '../src/model/core';
import { freezeLinks, linkedItems, linksText, linkToken, linkTrigger, mentionTrigger, missedMentions, parseLinks, rankLinks, splitMentions, whoFits, withTextLinks, type LinkHit } from '../src/model/textLinks';
import { csv } from '../src/model/export';
import { planCalc } from '../src/model/compute';

describe('mentions', () => {
  test('@ at the start of a word asks for people, with no space in the search', () => {
    expect(mentionTrigger('ask @mo', 7)).toEqual({ start: 4, q: 'mo' });
    expect(mentionTrigger('@', 1)).toEqual({ start: 0, q: '' });
    expect([mentionTrigger('a@mo', 4), mentionTrigger('@mo m', 5)]).toEqual([null, null]);
  });
  test('people found for an earlier search stay only while their name fits what is typed now', () => {
    const ps = ['Ada Admin', 'Sam Member'].map(name => ({ name }));
    expect([whoFits(ps, ''), whoFits(ps, 'sam'), whoFits(ps, 'zed')].map(x => x.map(p => p.name))).toEqual([['Ada Admin', 'Sam Member'], ['Sam Member'], []]);
  });
  test('the people reached are marked, longest name first, and the other @words named', () => {
    const s = 'Hi @Mo Member, @Mo and @Zed. me@mo.io', names = ['mo', 'mo member'];
    expect(splitMentions(s, names).filter(x => x.hit).map(x => x.s)).toEqual(['@Mo Member', '@Mo']);
    expect(splitMentions(s, names).map(x => x.s).join('')).toBe(s);
    expect(missedMentions(s, names)).toEqual(['@Zed']);
    expect(missedMentions('@Mona', ['mo'])).toEqual(['@Mona']);
  });
});

describe('the token', () => {
  test('round-trips through parse, between text', () => {
    const s = `See ${linkToken('item', 't-1')} and ${linkToken('dec', 'd_2')}.`;
    expect(s).toBe('See [[item:t-1]] and [[dec:d_2]].');
    expect(parseLinks(s)).toEqual([{ t: 'text', s: 'See ', at: 0 }, { t: 'link', kind: 'item', id: 't-1', at: 4 }, { t: 'text', s: ' and ', at: 16 }, { t: 'link', kind: 'dec', id: 'd_2', at: 21 }, { t: 'text', s: '.', at: 32 }]);
  });
  test('text without links, and look-alikes, stay plain', () => {
    expect(parseLinks('a [[b]] [[item:]] [[task:x]] [[item:a b]]')).toEqual([{ t: 'text', s: 'a [[b]] [[item:]] [[task:x]] [[item:a b]]', at: 0 }]);
    expect(parseLinks('')).toEqual([{ t: 'text', s: '', at: 0 }]);
  });
  test('linked items: once each, items only', () => {
    expect(linkedItems('[[item:a]] [[raid:r]] [[item:b]] [[item:a]]')).toEqual(['a', 'b']);
  });
  test('typed links join the linked items once, only while they exist; removing the text keeps them', () => {
    const S = norm({ items: [{ id: 'a', type: 'task', name: 'A' }, { id: 'b', type: 'task', name: 'B' }] })!;
    expect(withTextLinks(['a'], '[[item:a]] [[item:b]] [[item:gone]]', S)).toEqual(['a', 'b']);
    const same = ['a', 'b'];
    expect(withTextLinks(same, '', S)).toBe(same);
  });
});

describe('the trigger', () => {
  const at = (s: string) => linkTrigger(s.replace('|', ''), s.indexOf('|'));
  test('# or [[ at a word start, with what follows up to the caret', () => {
    expect(at('#|')).toEqual({ start: 0, q: '' });
    expect(at('see #log|')).toEqual({ start: 4, q: 'log' });
    expect(at('see [[lo|')).toEqual({ start: 4, q: 'lo' });
    expect(at('(#1.2|')).toEqual({ start: 1, q: '1.2' });
    expect(at('a\n#x|')).toEqual({ start: 2, q: 'x' });
  });
  test('none mid-word, after a space, or with the caret before the trigger', () => {
    expect(at('a#b|')).toBeNull();
    expect(at('x[[b|')).toBeNull();
    expect(at('#ab c|')).toBeNull();
    expect(at('#ab |')).toBeNull();
    expect(at('|#ab')).toBeNull();
    expect(at('plain|')).toBeNull();
  });
});

describe('linksText', () => {
  const S = norm({
    items: [{ id: 'a', type: 'task', name: 'Login page', key: 'WEB-7' }, { id: 'b', type: 'task', name: 'API' }, { id: 'm', type: 'ms', name: 'Go live', notes: 'See [[item:b]].' }],
    decisions: [{ id: 'd', title: 'Use the feed', status: 'decided', items: [] }], raid: [{ id: 'r', type: 'issue', title: 'Feed late', status: 'open', items: [] }],
  })!, C = planCalc(S);
  test('items read as KEY name or name, decisions and RAID entries with their type, deleted ones by kind', () => {
    expect(linksText('[[item:a]], [[item:b]], [[dec:d]], [[raid:r]], [[item:x]]', S, C)).toBe('WEB-7 Login page, API, Decision: Use the feed, Issue: Feed late, (item gone)');
    expect(linksText('No links [[here]]', S, C)).toBe('No links [[here]]');
  });
  test('frozen labels keep chip text, and a deleted target as empty', () => {
    expect(freezeLinks('[[item:a]] [[dec:d]] [[raid:x]]', S, C)).toEqual({ 'item:a': 'WEB-7', 'dec:d': 'Decision: Use the feed', 'raid:x': '' });
  });
  test('the CSV export writes links as text', () => {
    expect(csv(S, C)).toContain('See API.');
  });
});

describe('rankLinks', () => {
  const h = (name: string, code: string, key = ''): LinkHit => ({ kind: 'item', id: name, key, code, name, type: '' });
  const pool = [h('Login page', '1.1'), h('Billing login', '1.2'), h('Load generator', '2.1'), h('Docs', '3', 'LGN-7')];
  const names = (q: string) => rankLinks(pool, q).map(x => x.name);
  test('a prefix, then a word inside, then letters in order; a key or outline number counts as a field', () => {
    expect(names('log')).toEqual(['Login page', 'Billing login', 'Load generator']);
    expect(names('lg')).toEqual(['Docs', 'Login page', 'Billing login', 'Load generator']);
    expect(names('2.1')).toEqual(['Load generator']);
  });
  test('an empty query keeps the order; max caps it; no match is empty', () => {
    expect(names('')).toEqual(pool.map(x => x.name));
    expect(rankLinks(pool, '', 2)).toHaveLength(2);
    expect(names('zzz')).toEqual([]);
  });
});
