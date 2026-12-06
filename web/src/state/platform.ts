// The platform, detected once, and shortcut labels for it (model/keys.ts).
import { keyLabel, macLike } from '../model/keys';

const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
/** A Mac, iPhone or iPad: modifier labels read ⌘ ⇧ ⌥. Handlers still take Ctrl or ⌘ on every platform. */
export const isMac = macLike(nav.userAgentData?.platform, nav.platform, nav.userAgent);
/** A shortcut descriptor ('Mod K') as this platform writes it. */
export const kl = (desc: string) => keyLabel(desc, isMac);
