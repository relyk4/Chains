// Markdown in notes (#416, decision 146): a small, safe subset parsed into a tree that MdText draws as React elements,
// never HTML (rule 6). Blocks: paragraphs, `-`/`*` and `1.` lists, ``` code blocks. Inline: **bold**, *italic* or
// _italic_, `code`, [text](https://…) and bare http(s) addresses, plus the `[[item:…]]` links of #353. Anything else
// stays text. Pure and linear-ish: a delimiter with no closer is remembered, so hostile input can't make it quadratic.

/** at: where the node starts in its text, a stable key while the text is drawn. */
export type Inline = { t: 'text'; s: string; at: number } | { t: 'b' | 'i'; c: Inline[]; at: number } | { t: 'code'; s: string; at: number }
  | { t: 'a'; href: string; c: Inline[]; at: number } | { t: 'ref'; kind: 'item' | 'dec' | 'raid'; id: string; at: number };
export type Block = { t: 'p'; c: Inline[]; at: number } | { t: 'ul' | 'ol'; items: { c: Inline[]; at: number }[]; at: number; start?: number }
  | { t: 'pre'; s: string; at: number };

/** How deep bold and italic nest before the rest is text. */
const DEPTH = 4;
const REF = /\[\[(item|dec|raid):([\w-]{1,64})\]\]/y;
const URL_RE = /https?:\/\/[^\s<>"'`]+/iy;
/** A link target the page may open: http(s) only, no spaces or quotes. */
export const okHref = (u: string) => /^https?:\/\/[^\s<>"'`]+$/i.test(u);
/** Where a link address that starts at from ends: the ')' that closes it, with balanced pairs inside it allowed
 * (`https://en.wikipedia.org/wiki/Foo_(bar)`); -1 at a space or past 2048 characters. */
function addrEnd(s: string, from: number): number {
  for (let k = from, depth = 0; k < s.length && k - from < 2048; k++) {
    const c = s[k]!;
    if (/\s/.test(c)) return -1;
    if (c === '(') depth++;
    else if (c === ')') { if (!depth) return k; depth-- }
  }
  return -1;
}
/** A bare address without the punctuation after it; a closing ')' stays only when it closes one inside. */
function trimAddr(u: string): string {
  for (;;) {
    const t = u.replace(/[.,;:!?\]]+$/, '');
    if (t.endsWith(')') && t.split('(').length < t.split(')').length) { u = t.slice(0, -1); continue }
    return t;
  }
}
const word = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** s split into text and its bare http(s) addresses as links, no other markup (a chat message, #863). */
export function bareLinks(s: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of s.matchAll(new RegExp(URL_RE.source, 'gi'))) {
    const u = trimAddr(m[0]);
    if (word(s[m.index - 1]) || u.length <= 8) continue;
    if (m.index > at) out.push({ t: 'text', s: s.slice(at, m.index), at });
    out.push({ t: 'a', href: u, c: [{ t: 'text', s: u, at: m.index }], at: m.index });
    at = m.index + u.length;
  }
  if (at < s.length) out.push({ t: 'text', s: s.slice(at), at });
  return out;
}

/** Inline markup in s; off: s's offset in the whole text, for keys. */
export function parseInline(s: string, off = 0, depth = 0): Inline[] {
  const out: Inline[] = [], seen = new Map<string, number>();
  let buf = '', bufAt = 0, i = 0;
  const flush = () => { if (buf) out.push({ t: 'text', s: buf, at: off + bufAt }); buf = '' };
  const push = (n: Inline, to: number) => { flush(); out.push(n); i = to; bufAt = i };
  // The next d at or after from. The last answer per delimiter is reused while it still lies ahead (-1: none left), so
  // a run of openers with no closer, or the same far closer, is searched once rather than once per opener.
  const close = (d: string, from: number) => { const k = seen.get(d); if (k !== undefined && (k < 0 || k >= from)) return k; const j = s.indexOf(d, from); seen.set(d, j); return j };
  while (i < s.length) {
    const ch = s[i]!, at = off + i;
    if (ch === '[' && s[i + 1] === '[') { REF.lastIndex = i; const m = REF.exec(s); if (m) { push({ t: 'ref', kind: m[1] as 'item', id: m[2]!, at }, i + m[0].length); continue } }
    if (ch === '`') { const j = close('`', i + 1); if (j > i + 1) { push({ t: 'code', s: s.slice(i + 1, j), at }, j + 1); continue } }
    if (ch === '*' && s[i + 1] === '*' && depth < DEPTH) {
      const j = close('**', i + 2);
      if (j > i + 2 && !/\s/.test(s[i + 2]!)) { push({ t: 'b', c: parseInline(s.slice(i + 2, j), off + i + 2, depth + 1), at }, j + 2); continue }
    }
    if ((ch === '*' || ch === '_') && s[i + 1] !== ch && depth < DEPTH && !(ch === '_' && word(s[i - 1]))) {
      const j = close(ch, i + 1);
      if (j > i + 1 && !/\s/.test(s[i + 1]!) && !(ch === '_' && word(s[j + 1]))) { push({ t: 'i', c: parseInline(s.slice(i + 1, j), off + i + 1, depth + 1), at }, j + 1); continue }
    }
    if (ch === '[') {
      const j = close('](', i + 1), k = j < 0 ? -1 : addrEnd(s, j + 2);
      if (j > i + 1 && k > 0 && okHref(s.slice(j + 2, k)) && !s.slice(i + 1, j).includes('[')) {
        push({ t: 'a', href: s.slice(j + 2, k), c: depth < DEPTH ? parseInline(s.slice(i + 1, j), off + i + 1, depth + 1) : [{ t: 'text', s: s.slice(i + 1, j), at: off + i + 1 }], at }, k + 1); continue;
      }
    }
    if ((ch === 'h' || ch === 'H') && !word(s[i - 1])) {
      URL_RE.lastIndex = i; const m = URL_RE.exec(s);
      if (m) { const u = trimAddr(m[0]); if (okHref(u) && u.length > 8) { push({ t: 'a', href: u, c: [{ t: 'text', s: u, at }], at }, i + u.length); continue } }
    }
    if (!buf) bufAt = i;
    buf += ch; i++;
  }
  flush();
  return out;
}

const LI = /^\s{0,3}([-*]|(\d{1,9})[.)])\s+(.*)$/;
/** The text's blocks. Lines in a paragraph keep their breaks. */
export function parseMd(text: string): Block[] {
  const out: Block[] = [], lines = text.split('\n');
  // In an object: the closures below change these, which narrowing of plain locals wouldn't see.
  const o: { para: { s: string; at: number } | null; list: Extract<Block, { t: 'ul' | 'ol' }> | null } = { para: null, list: null };
  let at = 0;
  const endPara = () => { if (o.para) out.push({ t: 'p', c: parseInline(o.para.s, o.para.at), at: o.para.at }); o.para = null };
  const endList = () => { if (o.list) out.push(o.list); o.list = null };
  for (let n = 0; n < lines.length; n++) {
    const l = lines[n]!, start = at; at += l.length + 1;
    if (/^\s{0,3}```/.test(l)) {
      endPara(); endList();
      let j = n + 1; while (j < lines.length && !/^\s{0,3}```/.test(lines[j]!)) j++;
      const body = lines.slice(n + 1, j).join('\n');
      out.push({ t: 'pre', s: body, at: start });
      for (let x = n + 1; x <= j && x < lines.length; x++) at += lines[x]!.length + 1;
      n = j; continue;
    }
    if (!l.trim()) { endPara(); endList(); continue }
    const m = LI.exec(l);
    if (m) {
      endPara();
      const t = m[2] ? 'ol' : 'ul', bodyAt = start + l.length - m[3]!.length;
      if (o.list?.t !== t) { endList(); o.list = { t, items: [], at: start, ...(m[2] && +m[2] !== 1 ? { start: +m[2] } : {}) } }
      o.list.items.push({ c: parseInline(m[3]!, bodyAt), at: start });
      continue;
    }
    endList();
    if (o.para) o.para.s += '\n' + l; else o.para = { s: l, at: start };
  }
  endPara(); endList();
  return out;
}

/** Whether the text uses any markup worth drawing (else it shows as typed). */
export const hasMd = (s: string) => /[*_`[]|https?:\/\/|^\s{0,3}([-*]|\d{1,9}[.)])\s/m.test(s);
