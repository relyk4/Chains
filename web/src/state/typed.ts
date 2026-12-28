// A search box's text (#387, #744): what's typed applies after a pause, on Enter or on leaving the box, so each key
// doesn't refilter every view; a value set from outside (a saved filter, Clear) replaces it.
import { useEffect, useRef, useState } from 'react';

export function useTyped(value: string, apply: (v: string) => void) {
  const [txt, setTxt] = useState(value), [was, setWas] = useState(value), tm = useRef<ReturnType<typeof setTimeout>>(undefined), last = useRef(apply);
  if (value !== was) { setWas(value); setTxt(value) }
  // The filter can change during the pause (a chip), so the text goes on top of the filter as it is then.
  useEffect(() => { last.current = apply });
  useEffect(() => () => clearTimeout(tm.current), []);
  return {
    txt,
    type(v: string) { setTxt(v); clearTimeout(tm.current); tm.current = setTimeout(() => last.current(v), 250) },
    now() { clearTimeout(tm.current); if (txt !== value) apply(txt) },
  };
}
