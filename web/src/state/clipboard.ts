import { toast } from './store';

/** Copies text. False where the browser doesn't allow it (no navigator.clipboard on a plain-http page, or permission
 * refused): the caller says how to copy it by hand. */
export const copyText = async (text: string) => { try { await navigator.clipboard.writeText(text); return true } catch { return false } };
/** Copies a link and says so, or shows it after `failed`. */
export const copyLink = async (link: string, done: string, failed: string) => toast(await copyText(link) ? done : `${failed} ${link}`);
