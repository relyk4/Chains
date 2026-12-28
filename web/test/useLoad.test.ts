import { afterAll, afterEach, expect, test } from 'bun:test';
import { act, createElement, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useLoad, type Loaded } from '../src/state/useLoad';

// Nothing is drawn, so React needs only an element to hold its root, and a window to ask for the event it is in.
const g = globalThis as Record<string, unknown>;
Object.assign(g, { IS_REACT_ACT_ENVIRONMENT: true, window: { HTMLIFrameElement: class {} } });
afterAll(() => { delete g.window; delete g.IS_REACT_ACT_ENVIRONMENT });
const box = () => { const el = { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', addEventListener() {}, removeEventListener() {} }; return { ...el, ownerDocument: { ...el, nodeType: 9, activeElement: null } } as unknown as Element };

let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null });
/** A page showing `key`: reads waits for its replies in order, now is what it shows. */
function page() {
  const reads: { ok: (v: string) => Promise<void>; no: (e: Error) => Promise<void>; live: () => boolean }[] = [];
  let now!: Loaded<string>;
  const Page = ({ k, again }: { k: string | null; again: unknown }) => {
    now = useLoad(k, live => { const p = Promise.withResolvers<string>(); reads.push({ ok: v => act(async () => p.resolve(v)), no: e => act(async () => p.reject(e)), live }); return p.promise }, again);
    return null;
  };
  root = createRoot(box());
  return { reads, get now() { return now }, show: (k: string | null, again?: unknown) => act(() => root!.render(createElement(Page, { k, again }))), do: (f: () => void) => act(f), strict: (k: string) => act(() => root!.render(createElement(StrictMode, null, createElement(Page, { k, again: 0 })))) };
}
const says = (l: Loaded<string>) => [l.data, l.err, l.busy];

test('another key shows nothing of the last one, and its late reply is dropped', async () => {
  const p = page();
  p.show('a'); await p.reads[0]!.ok('A'); expect(says(p.now)).toEqual(['A', '', false]);
  p.show('a', 1); p.show('b'); expect(p.now.data).toBeNull();
  await p.reads[1]!.ok('A2'); expect(p.now.data).toBeNull();
  await p.reads[2]!.ok('B'); expect(p.now.data).toBe('B');
  p.show(null); expect(p.now.data).toBeNull(); expect(p.reads.length).toBe(3);
});
test('a failed refresh keeps the data; Try again is busy, with the reason up, until its reply', async () => {
  const p = page();
  p.show('a'); await p.reads[0]!.ok('A'); p.show('a', 1); await p.reads[1]!.no(new Error('down'));
  expect(says(p.now)).toEqual(['A', 'down', false]);
  p.do(() => p.now.retry()); expect(says(p.now)).toEqual(['A', 'down', true]);
  await p.reads[2]!.no(new Error('still down')); expect(says(p.now)).toEqual(['A', 'still down', false]);
  p.do(() => p.now.retry()); await p.reads[3]!.ok('A2'); expect(says(p.now)).toEqual(['A2', '', false]);
});
test('a retry held from an earlier render brings back no old data, nor another key\'s', async () => {
  const p = page();
  p.show('a'); await p.reads[0]!.ok('v1'); const old = p.now.retry;
  p.show('a', 1); await p.reads[1]!.ok('v2'); p.do(old); expect(p.now.data).toBe('v2');
  await p.reads[2]!.no(new Error('down')); expect(says(p.now)).toEqual(['v2', 'down', false]);
  p.show('b', 1); await p.reads[3]!.ok('B'); p.do(old); expect(says(p.now)).toEqual(['B', '', false]);
});
test('a change put in drops the read already running, but not one that starts after it', async () => {
  const p = page();
  p.show('a'); await p.reads[0]!.ok('v1'); p.show('a', 1); p.do(() => p.now.put('saved'));
  await p.reads[1]!.ok('v1'); expect(p.now.data).toBe('saved');
  p.show('a', 2); p.do(() => p.now.put('saved 2')); await p.reads[2]!.no(new Error('down')); expect(says(p.now)).toEqual(['saved 2', '', false]);
  p.show('a', 3); await p.reads[3]!.ok('v3'); expect(p.now.data).toBe('v3');
});
test('a refresh answered with 401, 403 or 404 takes the data away; another failure keeps it', async () => {
  for (const [status, left] of [[401, null], [403, null], [404, null], [500, 'A'], [0, 'A']] as const) {
    const p = page();
    p.show('a'); await p.reads[0]!.ok('A'); p.show('a', 1); await p.reads[1]!.no(Object.assign(new Error('no'), { status }));
    expect(says(p.now)).toEqual([left, 'no', false]);
    act(() => root!.unmount()); root = null;
  }
});
test('a read that a newer one replaced knows it, so it can stop', () => {
  const p = page();
  p.show('a'); expect(p.reads[0]!.live()).toBe(true);
  p.show('a', 1); expect(p.reads.map(r => r.live())).toEqual([false, true]);
});
test('StrictMode reads twice and shows the second', async () => {
  const p = page();
  p.strict('a'); expect(p.reads.length).toBe(2);
  await p.reads[0]!.ok('first'); expect(p.now.data).toBeNull(); await p.reads[1]!.ok('second'); expect(p.now.data).toBe('second');
});
