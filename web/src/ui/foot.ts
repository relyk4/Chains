// Messages sit above whatever bar is at the foot of the window (.toasts in components.css): a bar takes `ref={footBar}`.
// Shown, resized or gone, it moves them; a bar beside them (the side panel's foot on a wide window) doesn't.
const bars = new Set<HTMLElement>();
/** The widest a message gets (.toasts), and the space it needs under it before a bar is in its way. */
const WIDE = 560, LOW = 80;

/** Sets --foot, how far up the messages start, and --foot-x, how far a floating bar is from the window's middle. */
export function footSet() {
  let up = 0, x = 0;
  for (const el of bars) {
    const r = el.getBoundingClientRect(), panel = el.closest<HTMLElement>('.panel'), mid = innerWidth / 2;
    // The panel slides in from the right, so where it is now isn't where it ends. An editor outside one has no foot.
    const at = !r.height ? innerWidth : panel ? innerWidth - panel.offsetWidth : el.classList.contains('bulk') ? r.left : innerWidth;
    if (at >= mid + Math.min(WIDE, innerWidth * .92) / 2 || innerHeight - r.bottom > LOW || innerHeight - r.top <= up) continue;
    up = innerHeight - r.top; x = panel ? 0 : r.left + r.width / 2 - mid;
  }
  const root = document.documentElement.style;
  if (up) { root.setProperty('--foot', up + 'px'); root.setProperty('--foot-x', x + 'px') } else { root.removeProperty('--foot'); root.removeProperty('--foot-x') }
}

const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(footSet);
addEventListener('resize', footSet);

export function footBar(el: HTMLElement | null) {
  if (!el) return;
  const panel = el.closest('.panel');
  bars.add(el); seen?.observe(el); if (panel) seen?.observe(panel);
  footSet();
  return () => { bars.delete(el); seen?.unobserve(el); if (panel) seen?.unobserve(panel); footSet() };
}
