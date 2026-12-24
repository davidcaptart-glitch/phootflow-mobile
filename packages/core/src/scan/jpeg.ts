// Deja en la foto solo la imagen: fuera la ubicación, el modelo del móvil, la fecha y lo que venga detrás (el vídeo de las fotos con
// movimiento). Los píxeles no se tocan. Se vuelven a escribir solo dos datos que hacen falta: el giro y la focal equivalente.

export class NotJpeg extends Error {}

interface Exif { turn: number; f35: number; }

function exif(b: Uint8Array): Exif {
  const out = { turn: 1, f35: 0 };
  if (b.length < 14 || String.fromCharCode(...b.subarray(0, 4)) !== "Exif") return out;
  const v = new DataView(b.buffer, b.byteOffset + 6, b.length - 6), le = v.getUint16(0) === 0x4949;
  const read = (at: number, deep: boolean) => {
    const n = v.getUint16(at, le);
    for (let i = 0, p = at + 2; i < n; i++, p += 12) {
      const tag = v.getUint16(p, le);
      if (tag === 0x0112) { const t = v.getUint16(p + 8, le); if (t >= 1 && t <= 8) out.turn = t; }
      else if (tag === 0xa405) { const f = v.getUint16(p + 8, le); if (f >= 5 && f <= 1000) out.f35 = f; }
      else if (tag === 0x8769 && deep) read(v.getUint32(p + 8, le), false);
    }
  };
  try { read(v.getUint32(4, le), true); } catch { /* unos datos dañados no impiden usar la foto */ }
  return out;
}

function makeExif({ turn, f35 }: Exif): Uint8Array {
  // II · IFD0 {giro, puntero} · IFD Exif {focal}
  const d = new DataView(new ArrayBuffer(4 + 6 + 8 + 30 + 18));
  d.setUint16(0, 0xffe1); d.setUint16(2, d.byteLength - 2);
  [0x45, 0x78, 0x69, 0x66, 0, 0].forEach((c, i) => d.setUint8(4 + i, c));
  const o = 10, tag = (p: number, id: number, type: number, val: number) => {
    d.setUint16(p, id, true); d.setUint16(p + 2, type, true); d.setUint32(p + 4, 1, true);
    if (type === 3) d.setUint16(p + 8, val, true); else d.setUint32(p + 8, val, true);
  };
  d.setUint16(o, 0x4949); d.setUint16(o + 2, 42, true); d.setUint32(o + 4, 8, true);
  d.setUint16(o + 8, 2, true); tag(o + 10, 0x0112, 3, turn); tag(o + 22, 0x8769, 4, 38);
  d.setUint16(o + 38, 1, true); tag(o + 40, 0xa405, 3, f35);
  return new Uint8Array(d.buffer);
}

/** Ancho y alto de un JPEG, sin abrirlo; [0, 0] si no se sabe. */
export function jpegSize(b: Uint8Array): [number, number] {
  for (let p = 2; p + 9 < b.length && b[p] === 0xff;) {
    const m = b[p + 1];
    if (m === 0xff) { p++; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [(b[p + 7] << 8) | b[p + 8], (b[p + 5] << 8) | b[p + 6]];
    p += 2 + ((b[p + 2] << 8) | b[p + 3]);
  }
  return [0, 0];
}

const KEEP_ICC = "ICC_PROFILE";

export function cleanJpeg(b: Uint8Array): Uint8Array {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw new NotJpeg("no es un JPEG");
  const parts: Uint8Array[] = [], info: Exif = { turn: 1, f35: 0 };
  let p = 2;
  for (;;) {
    if (p + 4 > b.length || b[p] !== 0xff) throw new NotJpeg("está cortada");
    const m = b[p + 1];
    if (m === 0xff) { p++; continue; }
    const n = (b[p + 2] << 8) | b[p + 3], seg = b.subarray(p, p + 2 + n);
    if (n < 2 || seg.length < n + 2) throw new NotJpeg("está cortada");
    p += 2 + n;
    if (m === 0xda) {                                      // los datos de la imagen, hasta el final de verdad
      let q = p;
      for (;;) {
        q = b.indexOf(0xff, q);
        if (q < 0 || q + 1 >= b.length) throw new NotJpeg("está cortada");
        const k = b[q + 1];
        if (k === 0 || k === 0xff || (k >= 0xd0 && k <= 0xd7)) { q += k === 0xff ? 1 : 2; continue; }
        break;
      }
      parts.push(b.subarray(p - 2 - n, q));
      p = q;
      if (b[p + 1] === 0xd9) break;
      continue;
    }
    if (m === 0xe1) { const e = exif(seg.subarray(4)); if (e.turn !== 1) info.turn = e.turn; if (e.f35) info.f35 = e.f35; continue; }
    if (m === 0xe2 ? !String.fromCharCode(...seg.subarray(4, 15)).startsWith(KEEP_ICC) : (m >= 0xe3 && m <= 0xef && m !== 0xee) || m === 0xfe) continue;
    parts.push(seg);
  }
  const head = info.turn !== 1 || info.f35 ? [makeExif(info)] : [];
  const all = [new Uint8Array([0xff, 0xd8]), ...head, ...parts, new Uint8Array([0xff, 0xd9])];
  const out = new Uint8Array(all.reduce((s, x) => s + x.length, 0));
  let o = 0;
  for (const x of all) { out.set(x, o); o += x.length; }
  return out;
}
