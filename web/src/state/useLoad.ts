// What a page or dialog reads from the server for itself. ui/parts.tsx's LoadState draws the waiting and the failing.
import { useEffect, useEffectEvent, useState } from 'react';

/** data: null until it is in. err: why the last read failed; what an earlier one brought stays in data, unless you may no
 * longer see it. busy: retry is waiting for its reply. put: what a change here made of it; a read already running is dropped. */
export interface Loaded<T> { data: T | null; err: string; busy: boolean; retry: () => void; put: (data: T) => void }

/** Signed out, not allowed, or gone (an ApiError's status). */
const lost = (e: Error & { status?: number }) => [401, 403, 404].includes(e.status ?? 0);

/** What `load` brings for `key` (null: nothing to read), never another key's, however late its reply. Read again when
 * `again` changes, with what is there still showing: compared by identity, so an object made on each render would read
 * without end. load's live(): is this read still the one waited for? */
export function useLoad<T>(key: string | null, load: (live: () => boolean) => Promise<T>, again?: unknown): Loaded<T> {
  // puts: how many changes were put in, so a read that began before one is known by it.
  const [got, setGot] = useState({ key, data: null as T | null, err: '', busy: false, puts: 0 }), [tries, setTries] = useState(0);
  const mine = key !== null && got.key === key ? got : { data: null, err: '', busy: false };
  const ask = useEffectEvent((live: () => boolean) => ({ puts: got.puts, reply: load(live) }));
  useEffect(() => {
    if (key === null) return;
    let live = true;
    const { puts, reply } = ask(() => live);
    const land = (f: (had: T | null) => { data: T | null; err: string }) => {
      if (live) setGot(g => (g.puts === puts ? { key, ...f(g.key === key ? g.data : null), busy: false, puts } : g));
    };
    reply.then(data => land(() => ({ data, err: '' })), (e: Error) => land(had => ({ data: lost(e) ? null : had, err: e.message })));
    return () => { live = false };
  }, [key, again, tries]);
  return {
    data: mine.data, err: mine.err, busy: mine.busy,
    retry: () => { setGot(g => (g.key === key ? { ...g, busy: true } : g)); setTries(n => n + 1) },
    put: data => setGot(g => (g.key === key ? { key, data, err: '', busy: false, puts: g.puts + 1 } : g)),
  };
}
