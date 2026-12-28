// Whether a media query matches, kept up to date.
import { useCallback, useSyncExternalStore } from 'react';

export function useMedia(query: string): boolean {
  const sub = useCallback((f: () => void) => {
    const m = window.matchMedia?.(query);
    m?.addEventListener('change', f);
    return () => m?.removeEventListener('change', f);
  }, [query]);
  return useSyncExternalStore(sub, () => !!window.matchMedia?.(query).matches);
}
