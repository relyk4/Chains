// Small pieces used by more than one surface.
import type { Ref } from 'react';
import { USER_NAME_MAX } from '../../../shared/plan';
import { useStore } from '../state/hooks';
import type { Theme } from '../state/prefs';
import { saveMe, typeMe } from '../state/store';
import { Segmented } from '../ui/controls';
import { Ico } from '../ui/Icon';
import { Tip } from '../ui/Tip';

/** Where plans are kept: one line in the account menu and in Settings (every .conn). store.js connSet(). */
export function Conn({ id }: { id: string }) {
  const up = useStore(s => s.server.up);
  return <Tip tip={up ? 'Plans, versions and the change log are kept on the server' : 'The server cannot be reached'}><div id={id} className={'conn' + (up ? '' : ' off')}>
    <Ico n={up ? 'server' : 'alert'} />{up ? 'Saved on the local server' : 'Cannot reach the server'}
  </div></Tip>;
}

const THEMES = ([['system', 'monitor', 'System'], ['light', 'sun', 'Light'], ['dark', 'moon', 'Dark']] as const).map(([v, icon, l]) => ({ v, label: <><Ico n={icon} />{l}</> }));
export function ThemeSeg({ labelledBy, theme, onPick }: { labelledBy: string; theme: Theme; onPick: (t: Theme) => void }) {
  return <Segmented className="thm" aria-labelledby={labelledBy} attr="data-thm" choices={THEMES} value={theme} onPick={onPick} />;
}

/** Your name: typed into either field (account menu, Settings) both show it; saved when the field commits (change). */
export function NameInput({ id, placeholder }: { id: string; placeholder: string }) {
  const me = useStore(s => s.me), si = useStore(s => s.signin) !== null;
  // React's onChange is the input event; fields save on the native change event (on blur after an edit).
  const ref: Ref<HTMLInputElement> = el => { if (el) el.onchange = saveMe };
  // Behind a sign-in proxy the server's name shows, read only.
  return <Tip tip={si ? 'From your sign-in. The server records your changes under this name.' : undefined}><input id={id} ref={ref} placeholder={placeholder} autoComplete="name" maxLength={USER_NAME_MAX} value={me} readOnly={si} onChange={e => typeMe(e.target.value)} /></Tip>;
}
/** The hint under Your name (wiring.js meLoad). */
export function MeHint({ id }: { id?: string }) {
  const si = useStore(s => s.signin);
  return <p className="hint" id={id}>{si === null ? 'Shown next to your changes in History.' : si ? 'From your sign-in. Shown next to your changes in History.' : 'Your sign-in did not reach the server. Reload the page, or sign in again.'}</p>;
}
