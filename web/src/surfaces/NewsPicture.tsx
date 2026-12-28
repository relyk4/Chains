// One picture of What's new (#989, decision 280), in the page's theme, fetched when it comes near the screen. One that moves
// waits as a still until Play, goes back to it on Stop, rests on its last picture at its own end, and stays a still for someone who asked for less motion.
import { useEffect, useState } from 'react';
import type { Picture } from '../model/news';
import { useStore } from '../state/hooks';
import { Ico } from '../ui/Icon';
import { useMedia } from '../ui/useMedia';

export function NewsPicture({ pic }: { pic: Picture }) {
  const system = useMedia('(prefers-color-scheme: dark)'), calm = useMedia('(prefers-reduced-motion: reduce)'), theme = useStore(s => s.theme);
  const [play, setPlay] = useState(0), [on, setOn] = useState(false), [ready, setReady] = useState(false);
  const file = `pictures/${pic.name}-${theme === 'dark' || theme === 'system' && system ? 'dark' : 'light'}`, clip = play > 0 && !calm;
  // It plays once from when it has loaded.
  useEffect(() => { if (!on || !ready) return; const t = setTimeout(() => setOn(false), pic.moves! * 1000); return () => clearTimeout(t) }, [on, ready, pic.moves]);
  return <figure className="news-pic">
    {/* The time makes it a new picture to the browser: an animation it has already shown would stay at its end. */}
    <img src={clip ? `${file}-play.webp?${play}` : file + '.webp'} alt={pic.alt} width={480} height={300} loading="lazy" decoding="async" onLoad={() => { if (clip) setReady(true) }} />
    {pic.moves && !calm ? <button type="button" className="btn sm" data-news-play={pic.name} aria-label={`${on ? 'Stop' : 'Play'}: ${pic.alt}`} onClick={() => { setReady(false); setPlay(on ? 0 : Date.now()); setOn(!on) }}><Ico n={on ? 'x' : 'chev-right'} />{on ? 'Stop' : 'Play'}</button> : null}
  </figure>;
}
