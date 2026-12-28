import { useSyncExternalStore } from 'react';

/** Whether a media query matches, kept up to date. False where there is no matchMedia (jsdom). */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(cb => { const m = window.matchMedia?.(query); m?.addEventListener('change', cb); return () => m?.removeEventListener('change', cb) }, () => !!window.matchMedia?.(query).matches);
}
