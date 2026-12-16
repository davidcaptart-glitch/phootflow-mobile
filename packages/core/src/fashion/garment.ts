// Prendas de PhootFlow FASHION en el móvil (fase 6 de docs/fashion_referencias.md del escritorio).
// El escritorio exporta la prenda ya caída sobre el cuerpo a un `.pfgarment` (fashion_mobile.py): aquí no se simula
// nada, se pinta. Contenedor: MAGIC · uint32 LE con el largo de la cabecera JSON · cabecera · bloque binario.
// Lo que se cambia aquí vuelve al escritorio en `state` (colores, lavado, forro, arrugas y sitio de las capas)
// y `added` (imágenes nuevas); el resto del archivo no se toca.

export const MAGIC = "PFGARMENT1\n";
export const FORMAT = "phootflow-garment";
export const VERSION = 1;
export const EXT = ".pfgarment";

export type Ref = [number, number];

export interface PieceHead {
  id: string; name: string; role: string | null; draft: string | null; inside: boolean;
  outline: [number, number][];
  look: { color: string; material: string | null; visual: Record<string, number | string> };
  count: number; tris: number; index: "u16" | "u32";
  pos: Ref; base: Ref; wr: Ref; uv: Ref; edge: Ref; ao: Ref; tri: Ref;
  levels?: Record<string, Ref>;
}

export interface LayerHead {
  id: string; piece: string; name: string; type: string;
  x: number; y: number; w: number; h: number; rot: number; flip: boolean; opacity: number; visible: boolean;
  /** Los ribetes van pegados a su borde: `rect` en mm del patrón (x0, y0, x1, y1). */
  fixed: boolean; rect?: [number, number, number, number];
  /** Las demás: caja de la imagen en mm locales (centro en 0, x a la derecha, y hacia abajo) al ancho `w`. */
  box?: [number, number, number, number];
  png: Ref;
}

export interface LayerState { x: number; y: number; w: number; rot: number; visible: boolean }

export interface GarmentState {
  color: string;
  pieces: Record<string, string>;
  wash: { id: string; amount: number };
  lining: string | null;
  wrinkles: string;
  layers: Record<string, LayerState>;
}

export interface Added { piece: string; name: string; img: Ref; x: number; y: number; w: number; rot: number }

export interface Colorway { id: string; name: string; swatches: string[]; data: { base?: string; pieces?: Record<string, string>; lining?: string | null } }

export interface GarmentHeader {
  format: string; version: number;
  project: { id: string; name: string };
  garment: { id: string; name: string; model: string; size: string; material: string; pose: string };
  bbox: [[number, number, number], [number, number, number]];
  wrinkle_levels: Record<string, number>;
  washes: [string, string][];
  pieces: PieceHead[];
  layers: LayerHead[];
  colorways: Colorway[];
  state: GarmentState;
  added: Added[];
  colorway: string | null;
}

export interface Piece {
  head: PieceHead;
  base: Float32Array; wr: Float32Array; uv: Float32Array; edge: Uint8Array; ao: Uint8Array;
  tri: Uint16Array | Uint32Array;
  levels: Record<string, Float32Array>;
  /** Caja del patrón (mm): x0, y0, x1, y1. */
  rect: [number, number, number, number];
}

export interface Garment {
  head: GarmentHeader;
  /** Estado de partida (para saber si hay cambios). */
  initial: GarmentState;
  pieces: Piece[];
  blob: Uint8Array;
  /** Imágenes añadidas aquí (bytes PNG o JPEG), en el orden de `head.added`. */
  addedBytes: Uint8Array[];
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function slice(blob: Uint8Array, ref: Ref): Uint8Array {
  const [off, n] = ref;
  if (!(off >= 0 && n >= 0 && off + n <= blob.length)) throw new Error("Referencia fuera del archivo de la prenda.");
  return blob.subarray(off, off + n);
}

function f32(blob: Uint8Array, ref: Ref): Float32Array {
  const b = slice(blob, ref);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

export function bytesOf(g: Garment, ref: Ref): Uint8Array {
  return slice(g.blob, ref);
}

export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

/** Lee un `.pfgarment`. Lanza un Error con un mensaje para el usuario si no lo es. */
export function parse(data: ArrayBuffer | Uint8Array): Garment {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  const m = enc.encode(MAGIC);
  if (u8.length < m.length + 4 || !m.every((b, i) => u8[i] === b)) throw new Error("No es una prenda de PhootFlow (.pfgarment).");
  const n = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(m.length, true);
  const start = m.length + 4;
  if (start + n > u8.length) throw new Error("El archivo de la prenda está cortado.");
  const head = JSON.parse(dec.decode(u8.subarray(start, start + n))) as GarmentHeader;
  if (head.format !== FORMAT) throw new Error("No es una prenda de PhootFlow (.pfgarment).");
  if ((head.version ?? 0) > VERSION) throw new Error("Esta prenda viene de una versión más nueva de PhootFlow. Actualiza la app.");
  const blob = u8.slice(start + n);
  const pieces = head.pieces.map((h): Piece => {
    const uv = f32(blob, h.uv);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of h.outline) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const tb = slice(blob, h.tri);
    const tri = h.index === "u16"
      ? new Uint16Array(tb.buffer.slice(tb.byteOffset, tb.byteOffset + tb.byteLength))
      : new Uint32Array(tb.buffer.slice(tb.byteOffset, tb.byteOffset + tb.byteLength));
    const levels: Record<string, Float32Array> = {};
    for (const [k, r] of Object.entries(h.levels ?? {})) levels[k] = f32(blob, r);
    return {
      head: h, base: f32(blob, h.base), wr: f32(blob, h.wr), uv,
      edge: slice(blob, h.edge).slice(), ao: slice(blob, h.ao).slice(), tri, levels, rect: [x0, y0, x1, y1],
    };
  });
  // lo añadido en el móvil y no traído todavía al escritorio sigue en el archivo
  const addedBytes = (head.added ?? []).map((a) => slice(blob, a.img).slice());
  return { head, initial: clone(head.state), pieces, blob, addedBytes };
}

/** El archivo con el estado actual y las imágenes añadidas (para volver al escritorio). */
export function serialize(g: Garment): Uint8Array {
  const extra: Uint8Array[] = [];
  let len = g.blob.length;
  const added = g.head.added.map((a, i) => {
    len += (4 - (len % 4)) % 4;
    const ref: Ref = [len, g.addedBytes[i].length];
    extra.push(g.addedBytes[i]);
    len += g.addedBytes[i].length;
    return { ...a, img: ref };
  });
  const head = { ...g.head, added };
  let h = enc.encode(JSON.stringify(head));
  const m = enc.encode(MAGIC);
  const padH = (4 - ((m.length + 4 + h.length) % 4)) % 4;
  if (padH) { const t = new Uint8Array(h.length + padH); t.set(h); t.fill(32, h.length); h = t; }
  const out = new Uint8Array(m.length + 4 + h.length + len);
  out.set(m, 0);
  new DataView(out.buffer).setUint32(m.length, h.length, true);
  out.set(h, m.length + 4);
  let o = m.length + 4 + h.length;
  out.set(g.blob, o);
  let at = g.blob.length;
  for (const b of extra) {
    at += (4 - (at % 4)) % 4;
    out.set(b, o + at);
    at += b.length;
  }
  return out;
}

/** ¿Hay algo que llevar al escritorio? */
export function changed(g: Garment): boolean {
  return JSON.stringify(g.head.state) !== JSON.stringify(g.initial) || g.head.added.length > 0 || !!g.head.colorway;
}

// ------------------------------------------------------------------ geometría

export function vertexNormals(pos: Float32Array, tri: Uint16Array | Uint32Array): Float32Array {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;   // por área
    for (const i of [a, b, c]) { n[i] += nx; n[i + 1] += ny; n[i + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

/** Posiciones con un nivel de arrugas: base + normal · wr · k (como fashion_sim.apply_wrinkles). */
export function positions(g: Garment, p: Piece, level: string): Float32Array {
  if (p.levels[level]) return p.levels[level];
  const k = g.head.wrinkle_levels[level] ?? 0;
  if (!k || p.head.draft === "patch") return p.base;
  const nb = vertexNormals(p.base, p.tri);
  const out = new Float32Array(p.base.length);
  for (let i = 0, v = 0; v < p.wr.length; v++, i += 3) {
    const d = p.wr[v] * k;
    out[i] = p.base[i] + nb[i] * d; out[i + 1] = p.base[i + 1] + nb[i + 1] * d; out[i + 2] = p.base[i + 2] + nb[i + 2] * d;
  }
  return out;
}

/** Color de una pieza con el estado actual: el suyo si lo tiene, si no el de la prenda (la etiqueta, el suyo). */
export function pieceColor(g: Garment, p: Piece): string {
  const s = g.head.state;
  if (s.pieces[p.head.id]) return s.pieces[p.head.id];
  if (p.head.id === "label_in") return p.head.look.color;
  return s.color;
}

// ------------------------------------------------------------------ capas

/** Transformación 2D (canvas) de mm locales de la capa a mm del patrón con y hacia abajo (−y del patrón):
 *  [a, b, c, d, e, f] como setTransform: x' = a·lx + c·ly + e, y' = b·lx + d·ly + f. Con el mismo giro horario que
 *  fashion_design.local_matrix. */
export function layerMatrix(L: LayerHead, st: LayerState): [number, number, number, number, number, number] {
  const k = L.w > 0 ? st.w / L.w : 1;
  const a = (st.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [c * k, s * k, -s * k, c * k, st.x, -st.y];
}

/** ¿El punto (mm del patrón, y arriba) cae dentro de la capa? */
export function hitLayer(L: LayerHead, st: LayerState, x: number, y: number): boolean {
  if (L.fixed || !L.box) {
    const r = L.rect;
    return !!r && x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
  }
  const [a, b, c, d, e, f] = layerMatrix(L, st);
  const px = x - e, py = -y - f, det = a * d - b * c;
  const lx = (d * px - c * py) / det, ly = (-b * px + a * py) / det;
  const [x0, y0, x1, y1] = L.box;
  return lx >= x0 && lx <= x1 && ly >= y0 && ly <= y1;
}

export function layerState(g: Garment, L: LayerHead): LayerState {
  return g.head.state.layers[L.id] ?? { x: L.x, y: L.y, w: L.w, rot: L.rot, visible: L.visible };
}

/** Punto dentro del contorno (mm del patrón). */
export function insideOutline(outline: [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = outline[i], [xj, yj] = outline[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ------------------------------------------------------------------ cambios

export function setColor(g: Garment, color: string, piece?: string): void {
  const c = color.toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(c)) return;
  if (piece) g.head.state.pieces[piece] = c;
  else g.head.state.color = c;
  g.head.colorway = null;
}

export function clearPieceColor(g: Garment, piece: string): void {
  delete g.head.state.pieces[piece];
}

export function applyColorway(g: Garment, id: string): void {
  const cw = g.head.colorways.find((c) => c.id === id);
  if (!cw) return;
  const s = g.head.state;
  if (cw.data.base) s.color = cw.data.base;
  s.pieces = { ...(cw.data.pieces ?? {}) };
  s.lining = cw.data.lining ?? null;
  g.head.colorway = id;   // el escritorio la aplica entera, también a los colores del arte
}

export function setLayer(g: Garment, L: LayerHead, patch: Partial<LayerState>): void {
  const cur = layerState(g, L);
  const next = { ...cur, ...patch };
  if (L.fixed) { next.x = cur.x; next.y = cur.y; next.w = cur.w; next.rot = cur.rot; }
  next.w = Math.max(5, Math.min(2000, next.w));
  g.head.state.layers[L.id] = next;
}

/** Imagen nueva (PNG o JPEG) en una pieza, centrada en `x, y` (mm del patrón) con ancho `w`. */
export function addImage(g: Garment, piece: string, name: string, bytes: Uint8Array, x: number, y: number, w: number): void {
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50, isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!isPng && !isJpg) throw new Error("Solo imágenes PNG o JPEG.");
  g.head.added.push({ piece, name: name.slice(0, 80), img: [0, 0], x, y, w, rot: 0 });
  g.addedBytes.push(bytes);
}

export function removeAdded(g: Garment, i: number): void {
  g.head.added.splice(i, 1);
  g.addedBytes.splice(i, 1);
}
