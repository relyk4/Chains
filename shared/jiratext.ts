// Jira rich text as an item's plain notes (#360): Cloud's REST v3 sends Atlassian Document Format (ADF) JSON, Data
// Center's v2 wiki markup. Both become plain text with light Markdown: paragraphs, headings, lists, code blocks, quotes
// and links. Anything else keeps its text and drops its formatting.

/** Longest text kept from one field, so a huge description can't fill the plan. */
export const JIRA_TEXT_MAX = 20000;
const DEPTH = 40;

type Node = { type?: unknown; text?: unknown; content?: unknown; attrs?: unknown; marks?: unknown };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const kids = (n: Node): Node[] => Array.isArray(n.content) ? n.content.filter(isObj) : [];
const attr = (n: Node, k: string): unknown => isObj(n.attrs) ? n.attrs[k] : undefined;
const s = (v: unknown) => typeof v === 'string' ? v : '';

function mark(t: string, m: unknown): string {
  if (!isObj(m) || !t) return t;
  if (m.type === 'code') return '`' + t + '`';
  if (m.type === 'strong') return `**${t}**`;
  if (m.type === 'em') return `*${t}*`;
  if (m.type === 'strike') return `~~${t}~~`;
  if (m.type === 'link') { const href = s(isObj(m.attrs) ? m.attrs.href : ''); return !href || href === t ? (href || t) : `[${t}](${href})` }
  return t;
}
/** Inline text; d counts nesting from the document, so a hostile or broken document can't exhaust the stack. */
function inline(n: Node, d: number): string {
  if (d > DEPTH) return '';
  switch (n.type) {
    case 'text': {
      // Code first, so a link around code reads [`x`](url).
      const ms = Array.isArray(n.marks) ? [...(n.marks as unknown[])].sort((a, b) => (isObj(b) && b.type === 'code' ? 1 : 0) - (isObj(a) && a.type === 'code' ? 1 : 0)) : [];
      return ms.reduce<string>(mark, s(n.text));
    }
    case 'hardBreak': return '\n';
    case 'mention': return s(attr(n, 'text')) || '@' + s(attr(n, 'id'));
    case 'emoji': return s(attr(n, 'text')) || s(attr(n, 'shortName'));
    case 'inlineCard': case 'blockCard': case 'embedCard': return s(attr(n, 'url'));
    case 'status': return s(attr(n, 'text'));
    case 'date': { const t = Number(attr(n, 'timestamp')); return Number.isFinite(t) && t > 0 ? new Date(t).toISOString().slice(0, 10) : '' }
    default: return kids(n).map(c => inline(c, d + 1)).join('');
  }
}
const indent = (t: string, pad: string) => t.split('\n').map((l, i) => i && l ? pad + l : l).join('\n');
function list(n: Node, ordered: boolean, d: number): string {
  const start = Number(attr(n, 'order')), first = Number.isInteger(start) && start >= 0 ? start : 1;
  return kids(n).map((li, i) => {
    const mk = ordered ? `${first + i}. ` : '- ';
    return mk + indent(kids(li).map(c => block(c, d + 1)).filter(Boolean).join('\n'), ' '.repeat(mk.length));
  }).join('\n');
}
function block(n: Node, d: number): string {
  if (d > DEPTH) return '';
  switch (n.type) {
    case 'paragraph': return inline(n, d);
    case 'heading': { const l = Number(attr(n, 'level')); return '#'.repeat(l >= 1 && l <= 6 ? l : 1) + ' ' + inline(n, d) }
    case 'bulletList': return list(n, false, d);
    case 'orderedList': return list(n, true, d);
    case 'taskList': return kids(n).map(t => (attr(t, 'state') === 'DONE' ? '- [x] ' : '- [ ] ') + inline(t, d + 1)).join('\n');
    case 'codeBlock': return '```' + s(attr(n, 'language')) + '\n' + kids(n).map(c => inline(c, d + 1)).join('') + '\n```';
    case 'blockquote': return blocks(n, d).split('\n').map(l => '> ' + l).join('\n');
    case 'rule': return '---';
    case 'table': return kids(n).map(r => kids(r).map(c => blocks(c, d).replace(/\n+/g, ' ')).join(' | ')).join('\n');
    case 'media': case 'mediaSingle': case 'mediaGroup': case 'mediaInline': return '';
    case 'text': case 'hardBreak': case 'mention': case 'emoji': case 'inlineCard': case 'status': case 'date': return inline(n, d);
    // Panels, expands, layouts and anything newer: their blocks.
    default: return blocks(n, d);
  }
}
const blocks = (n: Node, d: number) => kids(n).map(c => block(c, d + 1)).filter(Boolean).join('\n\n');

/** An ADF document (or any ADF node) as plain text with light Markdown; '' for anything that isn't one. */
export function adfText(doc: unknown): string {
  if (!isObj(doc)) return '';
  return (doc.type === 'doc' ? blocks(doc, 0) : block(doc, 0)).trim().slice(0, JIRA_TEXT_MAX);
}

const CODE_RE = /^\{(code|noformat)(?::([^}|]*))?[^}]*\}(.*)$/;
/** Jira wiki markup (Data Center, REST v2) as plain text with light Markdown. Plain text passes through. */
export function wikiText(src: string): string {
  const out: string[] = []; let code = '';
  for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
    if (code) {
      const end = raw.indexOf(`{${code}}`);
      if (end < 0) { out.push(raw); continue }
      if (end > 0) out.push(raw.slice(0, end));
      out.push('```'); code = ''; continue;
    }
    const c = CODE_RE.exec(raw.trim());
    if (c) {
      code = c[1]!; const lang = c[1] === 'code' && c[2] && !c[2].includes('=') ? c[2].trim() : '';
      out.push('```' + lang); const rest = c[3]!, end = rest.indexOf(`{${code}}`);
      if (end >= 0) { if (end > 0) out.push(rest.slice(0, end)); out.push('```'); code = '' } else if (rest) out.push(rest);
      continue;
    }
    let l = raw;
    const h = /^h([1-6])\.\s+(.*)$/.exec(l), li = /^([*#-]+)\s+(.*)$/.exec(l);
    if (h) l = '#'.repeat(+h[1]!) + ' ' + h[2];
    else if (/^bq\.\s+/.test(l)) l = '> ' + l.replace(/^bq\.\s+/, '');
    else if (li && !/^-{2,}$/.test(li[1]!)) l = '  '.repeat(li[1]!.length - 1) + (li[1]!.endsWith('#') ? '1. ' : '- ') + li[2];
    else if (/^-{4,}\s*$/.test(l)) l = '---';
    // [text|url] and [url]; {{mono}}.
    l = l.replace(/\[([^\]|[]+)\|([^\]\s]+)\]/g, '[$1]($2)').replace(/\[(https?:\/\/[^\]\s]+)\]/g, '$1').replace(/\{\{([^}]+)\}\}/g, '`$1`');
    out.push(l);
  }
  if (code) out.push('```');
  return out.join('\n').trim().slice(0, JIRA_TEXT_MAX);
}

/** Longest option, user or key name kept. */
const NAME_MAX = 200;
/** A Jira field's value as text: ADF to Markdown, wiki markup (when `wiki`) to Markdown, options and users by their
 * value or name, lists joined with commas. '' for empty, and for lists nested past DEPTH. */
export function jiraText(v: unknown, wiki: boolean, d = 0): string {
  if (v === null || v === undefined || d > DEPTH) return '';
  if (typeof v === 'string') return wiki ? wikiText(v) : v.trim().slice(0, JIRA_TEXT_MAX);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map(x => jiraText(x, wiki, d + 1)).filter(Boolean).join(', ').slice(0, JIRA_TEXT_MAX);
  if (isObj(v)) {
    if (v.type === 'doc') return adfText(v);
    for (const k of ['value', 'name', 'displayName', 'key']) { const x = v[k]; if (typeof x === 'string') return x.trim().slice(0, NAME_MAX) }
  }
  return '';
}
