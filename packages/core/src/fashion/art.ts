// Arte de las piezas en el móvil: cada capa viene del escritorio ya pintada (PNG en su propio marco) y aquí solo se
// coloca (sitio, ancho, giro) y se compone por pieza, recortada a su contorno, para el visor y la vista en plano.
import { bytesOf, layerMatrix, layerState, setLayer, type Garment, type LayerHead, type LayerState, type Piece } from "./garment";

export const ADDED = "added:";
export const ART_PPM = 2;            // px por mm de la textura de cada pieza (como PPM_VIEW del escritorio)
const MAX_SIDE = 2048;

export interface ArtLayer { L: LayerHead; st: LayerState; img: ImageBitmap | null; added: number | null }

export type Images = Map<string, ImageBitmap>;

async function bitmap(bytes: Uint8Array, type: string): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  } catch {
    return null;
  }
}

/** Decodifica las imágenes de todas las capas (y de las añadidas aquí). */
export async function loadImages(g: Garment): Promise<Images> {
  const out: Images = new Map();
  await Promise.all(g.head.layers.map(async (L) => {
    const b = await bitmap(bytesOf(g, L.png), "image/png");
    if (b) out.set(L.id, b);
  }));
  await Promise.all(g.addedBytes.map(async (bytes, i) => {
    const b = await bitmap(bytes, bytes[0] === 0xff ? "image/jpeg" : "image/png");
    if (b) out.set(ADDED + i, b);
  }));
  return out;
}

/** Añade al mapa la imagen de la última añadida. */
export async function loadAdded(g: Garment, images: Images): Promise<void> {
  const i = g.addedBytes.length - 1;
  if (i < 0) return;
  const bytes = g.addedBytes[i];
  const b = await bitmap(bytes, bytes[0] === 0xff ? "image/jpeg" : "image/png");
  if (b) images.set(ADDED + i, b);
}

/** Las capas en orden de pintado (las del escritorio y encima las añadidas aquí). */
export function artLayers(g: Garment, images: Images, piece?: string): ArtLayer[] {
  const out: ArtLayer[] = g.head.layers
    .filter((L) => !piece || L.piece === piece)
    .map((L) => ({ L, st: layerState(g, L), img: images.get(L.id) ?? null, added: null }));
  g.head.added.forEach((a, i) => {
    if (piece && a.piece !== piece) return;
    const img = images.get(ADDED + i) ?? null;
    const h = img ? (a.w * img.height) / img.width : a.w;
    const L: LayerHead = {
      id: ADDED + i, piece: a.piece, name: a.name, type: "image", x: a.x, y: a.y, w: a.w, h, rot: a.rot, flip: false,
      opacity: 1, visible: true, fixed: false, box: [-a.w / 2, -h / 2, a.w / 2, h / 2], png: [0, 0],
    };
    // las añadidas guardan su sitio en `added`: el estado es el de ahora con el ancho de la caja
    out.push({ L: { ...L, w: a.w }, st: { x: a.x, y: a.y, w: a.w, rot: a.rot, visible: true }, img, added: i });
  });
  return out;
}

/** Mueve, escala o gira una capa (del escritorio o añadida aquí). */
export function updateLayer(g: Garment, al: ArtLayer, patch: Partial<LayerState>): void {
  if (al.added == null) { setLayer(g, al.L, patch); return; }
  const a = g.head.added[al.added];
  if (!a) return;
  if (patch.x != null) a.x = patch.x;
  if (patch.y != null) a.y = patch.y;
  if (patch.rot != null) a.rot = patch.rot;
  if (patch.w != null) a.w = Math.max(5, Math.min(2000, patch.w));
}

/** Pinta las capas de una pieza en un contexto cuyo sistema ya es «mm del patrón con y hacia abajo». */
export function drawLayers(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, layers: ArtLayer[]): void {
  for (const al of layers) {
    const { L, st, img } = al;
    if (!img || !st.visible) continue;
    ctx.save();
    ctx.globalAlpha = L.opacity;
    if (L.fixed || !L.box) {
      const r = L.rect!;
      ctx.drawImage(img, r[0], -r[3], r[2] - r[0], r[3] - r[1]);
    } else {
      const [a, b, c, d, e, f] = layerMatrix(L, st);
      ctx.transform(a, b, c, d, e, f);
      const [x0, y0, x1, y1] = L.box;
      ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0);
    }
    ctx.restore();
  }
}

export function outlinePath(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, outline: [number, number][]): void {
  ctx.beginPath();
  outline.forEach(([x, y], i) => (i ? ctx.lineTo(x, -y) : ctx.moveTo(x, -y)));
  ctx.closePath();
}

/** Textura de la pieza para el visor: lienzo con la fila 0 arriba de `rect`, o null si no tiene arte visible. */
export function composePiece(g: Garment, piece: Piece, images: Images, ppm = ART_PPM):
  { canvas: HTMLCanvasElement; rect: [number, number, number, number] } | null {
  const layers = artLayers(g, images, piece.head.id).filter((a) => a.img && a.st.visible);
  if (!layers.length) return null;
  const [x0, y0, x1, y1] = piece.rect;
  const k = Math.min(ppm, MAX_SIDE / Math.max(x1 - x0, y1 - y0, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil((x1 - x0) * k));
  canvas.height = Math.max(1, Math.ceil((y1 - y0) * k));
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(k, 0, 0, k, -x0 * k, y1 * k);      // mm del patrón (y abajo = −y) → píxel
  outlinePath(ctx, piece.head.outline);
  ctx.clip();
  drawLayers(ctx, layers);
  return { canvas, rect: [x0, y0, x1, y1] };
}
