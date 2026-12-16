import { describe, expect, it } from "vitest";
import * as F from "../packages/core/src/fashion/garment";

/** Prenda mínima como la escribe fashion_mobile.py: un cuadrado de dos triángulos y una capa. */
function make(): Uint8Array {
  const chunks: Uint8Array[] = [];
  let len = 0;
  const add = (a: ArrayBufferView): [number, number] => {
    len += (4 - (len % 4)) % 4;
    while (chunks.reduce((s, c) => s + c.length, 0) < len) chunks.push(new Uint8Array(1));
    const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength).slice();
    chunks.push(b);
    const r: [number, number] = [len, b.length];
    len += b.length;
    return r;
  };
  const pos = new Float32Array([0, 0, 0, 100, 0, 0, 100, 100, 0, 0, 100, 0]);
  const head = {
    format: F.FORMAT, version: 1, project: { id: "p1", name: "Colección" },
    garment: { id: "g1", name: "Camiseta", model: "tee-classic", size: "M", material: "cotton", pose: "worn" },
    bbox: [[0, 0, 0], [100, 100, 0]], wrinkle_levels: { none: 0, soft: 1.2, strong: 2.6 },
    washes: [["none", "Sin lavado"], ["acid", "Lavado ácido"]],
    pieces: [{
      id: "front", name: "Delantero", role: "front", draft: "body", inside: false, outline: [[0, 0], [100, 0], [100, 100], [0, 100]],
      look: { color: "#F4F4F1", material: "cotton", visual: {} }, count: 4, tris: 2, index: "u16",
      pos: add(pos), base: add(pos), wr: add(new Float32Array([0, 1, 1, 0])), uv: add(new Float32Array([0, 0, 100, 0, 100, 100, 0, 100])),
      edge: add(new Uint8Array(8).fill(255)), ao: add(new Uint8Array(8).fill(255)), tri: add(new Uint16Array([0, 1, 2, 0, 2, 3])), levels: {},
    }],
    layers: [{ id: "L1", piece: "front", name: "Logo", type: "shape", x: 50, y: 60, w: 40, h: 20, rot: 0, flip: false, opacity: 1, visible: true,
      fixed: false, box: [-20, -10, 20, 10], png: add(new Uint8Array([0x89, 0x50, 0x4e, 0x47])) }],
    colorways: [{ id: "c1", name: "Marino", swatches: ["#1D3557"], data: { base: "#1D3557", pieces: {}, lining: null } }],
    state: { color: "#F4F4F1", pieces: {}, wash: { id: "none", amount: 0.6 }, lining: null, wrinkles: "soft",
      layers: { L1: { x: 50, y: 60, w: 40, rot: 0, visible: true } } },
    added: [], colorway: null,
  };
  const blob = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) { blob.set(c, o); o += c.length; }
  const enc = new TextEncoder();
  let h = enc.encode(JSON.stringify(head));
  const m = enc.encode(F.MAGIC);
  const pad = (4 - ((m.length + 4 + h.length) % 4)) % 4;
  if (pad) { const t = new Uint8Array(h.length + pad).fill(32); t.set(h); h = t; }
  const out = new Uint8Array(m.length + 4 + h.length + blob.length);
  out.set(m); new DataView(out.buffer).setUint32(m.length, h.length, true); out.set(h, m.length + 4); out.set(blob, m.length + 4 + h.length);
  return out;
}

describe("Moda: prendas .pfgarment", () => {
  it("lee la malla, el contorno y las capas", () => {
    const g = F.parse(make());
    expect(g.pieces).toHaveLength(1);
    const p = g.pieces[0];
    expect(p.tri).toBeInstanceOf(Uint16Array);
    expect(Array.from(p.uv)).toEqual([0, 0, 100, 0, 100, 100, 0, 100]);
    expect(p.rect).toEqual([0, 0, 100, 100]);
    expect(Array.from(F.bytesOf(g, g.head.layers[0].png))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(F.changed(g)).toBe(false);
  });

  it("rechaza lo que no es una prenda", () => {
    expect(() => F.parse(new TextEncoder().encode("hola"))).toThrow(/No es una prenda/);
  });

  it("las arrugas siguen la normal de la caída base", () => {
    const g = F.parse(make());
    const p = g.pieces[0];
    expect(F.positions(g, p, "none")).toBe(p.base);
    const s = F.positions(g, p, "strong");
    // cuadrado en z = 0 con normal +z: el vértice con wr = 1 sube 2,6 mm
    expect(s[3 * 1 + 2]).toBeCloseTo(2.6, 4);
    expect(s[2]).toBeCloseTo(0, 6);
  });

  it("los cambios vuelven en el archivo con las imágenes añadidas", () => {
    const g = F.parse(make());
    F.setColor(g, "#c8102e");
    g.head.state.wash = { id: "acid", amount: 0.8 };
    F.setLayer(g, g.head.layers[0], { x: 30, w: 60 });
    F.addImage(g, "front", "Foto", new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), 50, 50, 30);
    expect(F.changed(g)).toBe(true);
    const back = F.parse(F.serialize(g));
    expect(back.head.state.color).toBe("#C8102E");
    expect(back.head.state.wash.id).toBe("acid");
    expect(back.head.state.layers.L1).toMatchObject({ x: 30, y: 60, w: 60 });
    expect(back.head.added).toHaveLength(1);
    expect(Array.from(back.addedBytes[0])).toEqual([0xff, 0xd8, 0xff, 1, 2, 3]);
    // la malla sigue intacta
    expect(Array.from(back.pieces[0].uv)).toEqual(Array.from(g.pieces[0].uv));
    expect(() => F.addImage(g, "front", "x", new Uint8Array([1, 2, 3]), 0, 0, 10)).toThrow(/PNG o JPEG/);
  });

  it("una capa girada se elige donde se ve y los ribetes no se mueven", () => {
    const g = F.parse(make());
    const L = g.head.layers[0];
    F.setLayer(g, L, { rot: 90 });
    const st = F.layerState(g, L);
    // 40 × 20 girada 90°: ahora alta y estrecha alrededor de (50, 60)
    expect(F.hitLayer(L, st, 50, 60 + 15)).toBe(true);
    expect(F.hitLayer(L, st, 50 + 15, 60)).toBe(false);
    const trim = { ...L, id: "T", fixed: true, rect: [0, 0, 100, 10] as [number, number, number, number], box: undefined };
    F.setLayer(g, trim, { x: 99, w: 500 });
    expect(F.layerState(g, trim)).toMatchObject({ x: 50, w: 40 });
  });

  it("combinación de color y color por pieza", () => {
    const g = F.parse(make());
    F.applyColorway(g, "c1");
    expect(g.head.state.color).toBe("#1D3557");
    expect(g.head.colorway).toBe("c1");
    expect(F.pieceColor(g, g.pieces[0])).toBe("#1D3557");
    F.setColor(g, "#FFFFFF", "front");
    expect(F.pieceColor(g, g.pieces[0])).toBe("#FFFFFF");
    expect(g.head.colorway).toBeNull();
    F.clearPieceColor(g, "front");
    expect(F.pieceColor(g, g.pieces[0])).toBe("#1D3557");
  });

  it("dentro del contorno", () => {
    expect(F.insideOutline([[0, 0], [10, 0], [10, 10], [0, 10]], 5, 5)).toBe(true);
    expect(F.insideOutline([[0, 0], [10, 0], [10, 10], [0, 10]], 15, 5)).toBe(false);
  });
});
