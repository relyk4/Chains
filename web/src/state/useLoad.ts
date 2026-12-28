// What a page or dialog reads from the server for itself. ui/parts.tsx's LoadState draws the waiting and the failing.
import { useEffect, useEffectEvent, useState } from 'react';

/** data: null until it is in. err: why the last read failed; what an earlier one brought stays in data. put: what a
 * change here made of it. */
export interface Loaded<T> { data: T | null; err: string; retry: () => void; put: (data: T) => void }

/** What `load` brings for `key` (null: nothing to read), never another key's, however late its reply. Read again when
 * `again` changes, with what is there still showing. */
export function useLoad<T>(key: string | null, load: () => Promise<T>, again?: unknown): Loaded<T> {
  const none = { key, data: null, err: '' };
  const [got, setGot] = useState<{ key: string | null; data: T | null; err: string }>(none), [tries, setTries] = useState(0);
  const mine = key !== null && got.key === key ? got : none, ask = useEffectEvent(load);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    ask().then(data => { if (live) setGot({ key, data, err: '' }) },
      (e: Error) => { if (live) setGot(g => ({ key, data: g.key === key ? g.data : null, err: e.message })) });
    return () => { live = false };
  }, [key, again, tries]);
  return {
    data: mine.data, err: mine.err,
    retry: () => { setGot({ ...mine, key, err: '' }); setTries(n => n + 1) },
    put: data => setGot(g => (g.key === key ? { key, data, err: '' } : g)),
  };
}
