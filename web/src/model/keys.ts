// Shortcut labels (#277). Descriptors are platform-neutral ('Mod K', 'Mod Enter', 'Shift', 'Mod click'); keyLabel()
// renders them for the person's platform: ⌘K, ⇧, ⌥ on a Mac, iPhone or iPad, Ctrl+K, Shift, Alt elsewhere.

const MAC: Record<string, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Mod: '⌘' };
const PC: Record<string, string> = { Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Mod: 'Ctrl' };
// Apple's modifier order (⌃⌥⇧⌘); elsewhere Ctrl, Alt, Shift.
const ORDER = ['Ctrl', 'Mod', 'Alt', 'Shift'], MAC_ORDER = ['Ctrl', 'Alt', 'Shift', 'Mod'];

/** Mac, iPhone, iPad or iPod, from the platform strings a browser reports (first one present wins). */
export const macLike = (...platforms: (string | undefined)[]) => /Mac|iPhone|iPad|iPod/i.test(platforms.find(p => p) ?? '');

/** 'Mod K' → '⌘K' on a Mac, 'Ctrl+K' elsewhere; 'Mod click' → '⌘-click' / 'Ctrl+click'; 'G M' stays 'G M'. */
export function keyLabel(desc: string, mac: boolean) {
  const t = desc.split(' '), mods: string[] = [];
  while (t.length && t[0]! in PC) mods.push(t.shift()!);
  if (!mods.length) return desc;
  mods.sort((a, b) => (mac ? MAC_ORDER : ORDER).indexOf(a) - (mac ? MAC_ORDER : ORDER).indexOf(b));
  const rest = t.join(' ');
  if (mac) return mods.map(m => MAC[m]).join('') + (/^[a-z]/.test(rest) ? '-' : '') + rest;
  return [...mods.map(m => PC[m]), ...rest ? [rest] : []].join('+');
}
