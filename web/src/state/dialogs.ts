// The dialogs on screen (ui/Dialog.tsx puts each in here), for a step of the browser's Back or Forward (addrRoute.ts).
// It means to a dialog what a click on its backdrop does: a changed form, and one that must be answered, stay.
export interface OpenDialog { holds: () => boolean; nudge: () => void; close: () => void }
export const dialogs = new Set<OpenDialog>();

/** Closes the dialogs on screen. false: one of them holds, so all of them stay and it says why. */
export function closeDialogs(): boolean {
  const on = [...dialogs], held = on.filter(d => d.holds());
  for (const d of held) d.nudge();
  if (!held.length) for (const d of on) d.close();
  return !held.length;
}
