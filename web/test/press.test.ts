// The rules every drag of a shape or an edge shares (ui/press.ts), on a window of plain event targets with frames run by hand.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { dragging, edgeScroll, letGo, press, pressed, SLOP, twice, type At, type Drag } from '../src/ui/press';

const real = { window: globalThis.window, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
let win: EventTarget, frames: Map<number, () => void>, seen: string[], captured: number[], ids = 0;
/** What the page would get: a listener behind the helper's, on the same window. */
const reaches = (type: string) => { let n = 0; win.addEventListener(type, () => { n++ }, { once: true }); return () => n > 0 };
const frame = () => { const f = [...frames.values()]; frames.clear(); for (const x of f) x() };
const send = (type: string, o: object = {}) => { const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: 0, clientY: 0, ...o }); win.dispatchEvent(e); return e };
const to = (x: number, y = 0, pointerId = 1) => send('pointermove', { clientX: x, clientY: y, pointerId });
/** The view the dragged thing is in. */
const view = { id: 'cal-p-week', isConnected: true, hidden: false, closest: (s: string) => s === '[hidden]' && view.hidden ? view : null };
const el = { setPointerCapture: (id: number) => { captured.push(id) }, closest: () => view } as unknown as Element;
const say = (w: string) => (a: At) => { seen.push(`${w} ${a.dx},${a.dy}`) };
/** A press at 0,0 whose drag writes down what it is told. */
const down = (o: Partial<Drag> = {}, e: object = {}) => {
  const ev = send('pointerdown', e) as unknown as PointerEvent;
  return press(ev, { el, start: say('start'), move: say('move'), end: (ok, a) => { seen.push(`${ok ? 'drop' : 'back'} ${a.dx},${a.dy}`) }, ...o });
};
/** Whether a click sent now is swallowed. */
const swallowed = () => { const got = reaches('click'); send('click'); return !got() };

beforeEach(() => {
  Object.assign(view, { id: 'cal-p-week', isConnected: true, hidden: false }); win = new EventTarget(); frames = new Map(); seen = []; captured = [];
  Object.assign(globalThis, { window: win, requestAnimationFrame: (f: () => void) => { frames.set(++ids, f); return ids }, cancelAnimationFrame: (id: number) => { frames.delete(id) } });
});
afterEach(() => { send('pointercancel'); send('pointerdown'); Object.assign(globalThis, { window: real.window, requestAnimationFrame: real.raf, cancelAnimationFrame: real.caf }) });

describe('start distance', () => {
  test('less than SLOP is a click, which reaches the page', () => {
    down(); to(SLOP - 1); send('pointerup');
    expect(seen).toEqual([]); expect(swallowed()).toBe(false);
  });
  test('at SLOP it starts, once, and the pointer stays with the element', () => {
    down(); expect(captured).toEqual([]);
    to(3, 4); frame(); to(9); frame();
    expect(seen).toEqual(['start 3,4', 'move 3,4', 'move 9,0']); expect(captured).toEqual([1]);
  });
  test('along one axis only, a swipe the other way starts nothing and is left to scroll', () => {
    down({ axis: 'y' }); to(80, 2); expect(seen).toEqual([]); expect(pressed()).toBe(false);
    to(80, 6); expect(seen[0]).toBe('start 80,6'); expect(pressed()).toBe(true);
  });
  test('0 starts with the press', () => { down({ slop: 0 }); expect(seen).toEqual(['start 0,0', 'move 0,0']) });
  test('a start that says false gives the press up', () => {
    down({ start: () => false }); to(20); to(40); send('pointerup');
    expect(seen).toEqual([]); expect(dragging()).toBe(false);
  });
});

describe('one move per frame', () => {
  test('moves within a frame become one, at the last place', () => {
    down(); to(10); to(20); to(30); expect(seen).toEqual(['start 10,0', 'move 10,0']);
    frame(); expect(seen.slice(2)).toEqual(['move 30,0']);
    frame(); expect(seen.length).toBe(3); expect(frames.size).toBe(0);
  });
  test('letting go first draws the move still waiting', () => {
    down(); to(10); to(20); send('pointerup');
    expect(seen).toEqual(['start 10,0', 'move 10,0', 'move 20,0', 'drop 20,0']); expect(frames.size).toBe(0);
  });
  test('a move that says true goes on by itself while the pointer rests', () => {
    let left = 3; down({ move: () => { seen.push('move'); return --left > 0 } });
    to(10); frame(); frame(); frame(); expect(seen.filter(x => x === 'move').length).toBe(3);
  });
});

describe('called off', () => {
  test('Esc puts it back, keeps the key from the page, and the release after it neither drops nor clicks', () => {
    down(); to(10);
    const got = reaches('keydown'), e = send('keydown', { key: 'Escape' });
    expect(got()).toBe(false); expect(e.defaultPrevented).toBe(true); expect(seen.at(-1)).toBe('back 10,0');
    to(50); send('pointerup'); expect(seen.length).toBe(3); expect(swallowed()).toBe(true);
  });
  test('a cancelled pointer puts it back', () => { down(); to(10); send('pointercancel'); send('pointerup'); expect(seen.slice(2)).toEqual(['back 10,0']) });
  test('so does the window losing focus', () => { down(); to(10); send('blur'); send('pointerup'); expect(seen.slice(2)).toEqual(['back 10,0']) });
  test('so does letGo(), once, whichever finger pressed since', () => {
    down({}, { pointerId: 5 }); to(10, 0, 5); down({}, { pointerId: 6 }); letGo(); letGo();
    expect(seen.slice(2)).toEqual(['back 10,0']); expect(dragging()).toBe(false);
  });
  for (const [how, go] of [['leaves the page', { isConnected: false }], ['is hidden', { hidden: true }], ['gives its place to another', { id: 'cal-p-month' }]] as const) {
    test(`a view that ${how} saves nothing on release`, () => { down(); to(10); Object.assign(view, go); send('pointerup', { clientX: 10 }); expect(seen.slice(2)).toEqual(['back 10,0']) });
    test(`nor is anything drawn once it ${how}`, () => { down(); to(10); frame(); Object.assign(view, go); to(50); expect(seen.slice(2)).toEqual(['back 50,0']) });
  }
  test('a mouse or pen that moves with no button down was let go unseen; a finger has none to tell by', () => {
    for (const pointerType of ['mouse', 'pen']) {
      seen = []; down({}, { pointerType }); send('pointermove', { pointerType, clientX: 10, buttons: 1 }); send('pointermove', { pointerType, clientX: 90, buttons: 0 });
      expect(seen.at(-1)).toBe('back 10,0'); send('pointerup', { button: 2 }); expect(seen.at(-1)).toBe('back 10,0');
    }
    seen = []; down({}, { pointerType: 'touch' }); send('pointermove', { pointerType: 'touch', clientX: 10, buttons: 0 }); expect(dragging()).toBe(true);
  });
  test('Esc with nothing pressed is the page\'s', () => { down(); send('pointerup'); const got = reaches('keydown'); send('keydown', { key: 'Escape' }); expect(got()).toBe(true) });
});

describe('a second finger', () => {
  test('neither moves, ends nor cancels the drag, nor starts its own', () => {
    down({}, { pointerId: 5 }); to(10, 0, 5);
    down({ start: say('other') }, { pointerId: 6 }); to(90, 0, 6); send('pointerup', { pointerId: 6 }); send('pointercancel', { pointerId: 6 });
    expect(seen).toEqual(['start 10,0', 'move 10,0']);
    to(20, 0, 5); send('pointerup', { pointerId: 5 }); expect(seen.at(-1)).toBe('drop 20,0');
  });
  test('the same pointer pressed again means its release was missed: the first drag goes back', () => {
    down(); to(10); down(); expect(seen.at(-1)).toBe('back 10,0');
    to(10); expect(seen.at(-1)).toBe('move 10,0');
  });
});

describe('the click after a drag', () => {
  test('is swallowed, and only that one', () => { down(); to(10); send('pointerup'); expect(swallowed()).toBe(true); expect(swallowed()).toBe(false) });
  test('one that never came doesn\'t cost the next real one', async () => {
    down(); to(10); send('pointerup'); await new Promise(r => setTimeout(r, 5)); expect(swallowed()).toBe(false);
  });
  test('after Esc, a new press or a key means it never came', () => {
    down(); to(10); send('keydown', { key: 'Escape' }); send('pointerdown'); expect(swallowed()).toBe(false);
    down(); to(10); send('keydown', { key: 'Escape' }); send('keydown', { key: 'Enter' }); expect(swallowed()).toBe(false);
  });
  test('a finger\'s comes a moment later', async () => {
    down({}, { pointerType: 'touch' }); to(10); send('pointerup'); await new Promise(r => setTimeout(r, 30)); expect(swallowed()).toBe(true);
  });
  test('a handle that is never clicked swallows it without a drag too', () => { down({ mute: true }); send('pointerup'); expect(swallowed()).toBe(true); expect(seen).toEqual([]) });
});

describe('scrolling by an edge', () => {
  const at = (p: number, by: number, from = 100, max = 1000, hi = 500) => { let n = from; const moved = edgeScroll(p, by, 0, hi, { at: () => n, to: v => { n = Math.max(0, Math.min(max, v)) } }); return [moved, n - from] };
  test('near either end, toward it', () => { expect(at(490, 50)).toEqual([true, 14]); expect(at(10, -50)).toEqual([true, -14]); expect(at(250, 50)).toEqual([false, 0]) });
  test('not for a drag that starts there and hasn\'t gone that way', () => { expect(at(490, 0)).toEqual([false, 0]); expect(at(490, -30)).toEqual([false, 0]) });
  test('says no once there is nothing left to scroll', () => { expect(at(490, 50, 1000)).toEqual([false, 0]) });
  test('not in a box with no room between its ends', () => { expect(at(5, 50, 100, 1000, 10)).toEqual([false, 0]) });
});

test('twice: two quick presses on the same spot of the same thing, not after a drag', () => {
  const t = twice(), at = (timeStamp: number, clientX = 0) => ({ timeStamp, clientX, clientY: 0 }) as PointerEvent;
  expect([t.hit(at(0)), t.hit(at(100)), t.hit(at(200))]).toEqual([false, true, false]);
  expect(t.hit(at(900))).toBe(false); expect(t.hit(at(950, 40))).toBe(false); expect(t.hit(at(960, 40), 'b')).toBe(false);
  t.clear(); expect(t.hit(at(970, 40), 'b')).toBe(false);
});
