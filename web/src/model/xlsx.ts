// .xlsx import's reader (import.js): the first sheet as rows. It needs the browser's DOMParser, so it lives apart from
// import.ts, which the server imports through the model (decision 190); only the page's Import dialog reads sheets.
import { FileError, unguard, type Rows } from './import';

const colIdx = (s: string) => { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1 };
/** The first sheet of an .xlsx as rows: the zip read by hand, deflate by DecompressionStream, XML by DOMParser. */
export async function readXlsx(buf: ArrayBuffer): Promise<Rows> {
  const u8 = new Uint8Array(buf), dv = new DataView(buf); let e = u8.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new FileError('it is not an Excel (.xlsx) file');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files: Record<string, { meth: number; csz: number; lo: number }> = {}, td2 = new TextDecoder();
  for (let i = 0; i < n; i++) { const meth = dv.getUint16(p + 10, true), csz = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true); files[td2.decode(u8.subarray(p + 46, p + 46 + nl))] = { meth, csz, lo }; p += 46 + nl + el + cl }
  const read = async (name: string) => {
    const f = files[name]; if (!f) return null; const st = f.lo + 30 + dv.getUint16(f.lo + 26, true) + dv.getUint16(f.lo + 28, true), data = u8.slice(st, st + f.csz);
    if (f.meth === 0) return td2.decode(data); if (typeof DecompressionStream === 'undefined') throw new FileError('this browser cannot open .xlsx files. Save the sheet as CSV instead');
    return td2.decode(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  };
  const X = (s: string | null) => new DOMParser().parseFromString(s || '', 'application/xml');
  const wb = X(await read('xl/workbook.xml')), sh = wb.getElementsByTagName('sheet')[0];
  const rid = sh && (sh.getAttribute('r:id') || [...sh.attributes].find(a => a.localName === 'id')?.value);
  let target = 'worksheets/sheet1.xml'; const relx = await read('xl/_rels/workbook.xml.rels');
  if (relx) for (const r of X(relx).getElementsByTagName('Relationship')) if (r.getAttribute('Id') === rid) target = r.getAttribute('Target')!;
  const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  const ssx = await read('xl/sharedStrings.xml'), ss = ssx ? [...X(ssx).getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
  const sx = X(await read(path)), rows: Rows = [];
  for (const r of sx.getElementsByTagName('row')) {
    const row: string[] = [];
    for (const c of r.getElementsByTagName('c')) {
      const col = colIdx((c.getAttribute('r') || 'A').replace(/\d+/g, '')); const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      row[col] = t === 's' ? (ss[+v] ?? '') : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map(x => x.textContent).join('') : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v;
    }
    // A download of ours saved again by a spreadsheet keeps the ' that guards a formula-like cell (#661).
    rows.push(Array.from(row, v => unguard(v ?? '')));
  }
  return rows.filter(r => r.some(v => String(v).trim() !== ''));
}
