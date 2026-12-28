// Writes an animated WebP from still ones: a RIFF file holding one frame per changed rectangle. The browser that takes
// the pictures already encodes each frame, so no video tool is needed.

/** A frame: a still WebP placed at x, y (both even), shown for ms. */
export interface Frame { webp: Uint8Array; x: number; y: number; w: number; h: number; ms: number }

const chunk = (id: string, data: Uint8Array) => {
  const out = new Uint8Array(8 + data.length + data.length % 2), v = new DataView(out.buffer);
  out.set(new TextEncoder().encode(id)); v.setUint32(4, data.length, true); out.set(data, 8);
  return out;
};
const cat = (parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length } return out };
const u24 = (v: DataView, at: number, n: number) => { v.setUint16(at, n & 0xffff, true); v.setUint8(at + 2, n >> 16) };

/** The image data of a still WebP: its VP8 or VP8L chunk, and the ALPH one before it when there is one. */
function image(webp: Uint8Array) {
  const v = new DataView(webp.buffer, webp.byteOffset, webp.length), out: Uint8Array[] = [];
  for (let at = 12; at + 8 <= webp.length;) {
    const id = String.fromCharCode(...webp.subarray(at, at + 4)), n = v.getUint32(at + 4, true), end = at + 8 + n + n % 2;
    if (id === 'VP8 ' || id === 'VP8L' || id === 'ALPH') out.push(webp.subarray(at, end));
    at = end;
  }
  if (!out.length) throw new Error('not a WebP picture');
  return cat(out);
}

/** Plays once and stays on its last frame. */
export function animated(w: number, h: number, frames: Frame[]): Uint8Array {
  const head = new Uint8Array(10), hv = new DataView(head.buffer);
  hv.setUint8(0, 0x02); u24(hv, 4, w - 1); u24(hv, 7, h - 1);
  const anim = new Uint8Array(6); new DataView(anim.buffer).setUint16(4, 1, true);
  const body = cat([new TextEncoder().encode('WEBP'), chunk('VP8X', head), chunk('ANIM', anim), ...frames.map(f => {
    const m = new Uint8Array(16), v = new DataView(m.buffer);
    u24(v, 0, f.x / 2); u24(v, 3, f.y / 2); u24(v, 6, f.w - 1); u24(v, 9, f.h - 1); u24(v, 12, f.ms);
    v.setUint8(15, 0x02); // drawn over what is there, and left there
    return chunk('ANMF', cat([m, image(f.webp)]));
  })]);
  return chunk('RIFF', body);
}
