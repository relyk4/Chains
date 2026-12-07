/** A short, stable, non-cryptographic hash: FNV-1a over UTF-16 code units, 32 bits, in base 36 (at most 7
 * characters). For telling whether a value is still what it was, never for security. */
export function shortHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}
