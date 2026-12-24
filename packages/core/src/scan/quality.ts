// Lo que se mide en cada fotograma del visor: nitidez, luz, cuánto se mueve y cuánto ha avanzado la vista desde la última foto. Sin DOM.
// Trabaja sobre una imagen de grises pequeña (unos 160 px de ancho): menos de 2 ms en un móvil corriente.

export interface Gray { w: number; h: number; d: Uint8Array; }

export interface Seen {
  /** Solo se compara con los fotogramas de alrededor: depende de lo que se ve. */
  sharp: number;
  /** 0..255. */
  light: number;
  /** Parte de la imagen quemada. */
  burnt: number;
  /** Lo que se ha movido desde el fotograma anterior, en fracción del ancho. */
  motion: number;
  /** Lo que ha avanzado la vista desde la última foto, en fracción del ancho. El temblor de la mano no suma. */
  travel: number;
  /** Lo mismo, si toda la imagen se ha ido a la vez en la misma dirección: el móvil ha girado sin moverse del sitio. */
  pan: number;
  /** Tamaño de lo que se ve respecto a la última foto: > 1 = más cerca. */
  zoom: number;
}

export function toGray(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Gray {
  const d = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < d.length; i++, j += 4) d[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return { w, h, d };
}

/** Energía de detalle del centro, que es donde está lo que se escanea. */
export function sharpness({ w, h, d }: Gray): number {
  const x0 = Math.floor(w * 0.2), x1 = Math.ceil(w * 0.8), y0 = Math.floor(h * 0.2), y1 = Math.ceil(h * 0.8);
  let s = 0, n = 0;
  for (let y = Math.max(1, y0); y < Math.min(h - 1, y1); y++)
    for (let x = Math.max(1, x0), i = y * w + x; x < Math.min(w - 1, x1); x++, i++) {
      const v = 4 * d[i] - d[i - 1] - d[i + 1] - d[i - w] - d[i + w];
      s += v * v;
      n++;
    }
  return n ? Math.sqrt(s / n) : 0;
}

function light({ d }: Gray) {
  let s = 0, b = 0;
  for (const v of d) { s += v; if (v >= 250) b++; }
  return { light: s / d.length, burnt: b / d.length };
}

const HALF = 5, REACH = 8, COLS = 8, ROWS = 8;
interface Spot { x0: number; y0: number; x: number; y: number; }

function median(v: number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function sad(a: Gray, ax: number, ay: number, b: Gray, bx: number, by: number, stop: number): number {
  let s = 0;
  for (let y = -HALF; y <= HALF; y++) {
    let i = (ay + y) * a.w + ax - HALF, j = (by + y) * b.w + bx - HALF;
    for (let x = -HALF; x <= HALF; x++) s += Math.abs(a.d[i++] - b.d[j++]);
    if (s > stop) return s;
  }
  return s;
}

const inside = (g: Gray, x: number, y: number) => x >= HALF && y >= HALF && x < g.w - HALF && y < g.h - HALF;

/** Sigue unos cuantos puntos de la imagen de un fotograma al siguiente. `mark()` = se acaba de hacer una foto. */
export class Watcher {
  private last: Gray | null = null;
  private spots: Spot[] = [];
  private was = { travel: 0, pan: 0, zoom: 1 };

  mark(): void {
    this.was = { travel: 0, pan: 0, zoom: 1 };
    this.spots = this.last ? this.seed(this.last) : [];
  }

  private seed(g: Gray): Spot[] {
    const out: Spot[] = [];
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        // en cada casilla, el punto con más detalle; una pared lisa no se puede seguir
        let best = 14, bx = -1, by = -1;
        const ax = Math.floor((c * g.w) / COLS), ay = Math.floor((r * g.h) / ROWS);
        for (let y = ay; y < ay + g.h / ROWS; y += 2)
          for (let x = ax; x < ax + g.w / COLS; x += 2) {
            if (!inside(g, x, y)) continue;
            const i = y * g.w + x;
            const e = Math.min(Math.abs(g.d[i - 3] - g.d[i + 3]) + Math.abs(g.d[i] - g.d[i + 3]), Math.abs(g.d[i - 3 * g.w] - g.d[i + 3 * g.w]) + Math.abs(g.d[i] - g.d[i + 3 * g.w]));
            if (e > best) { best = e; bx = x; by = y; }
          }
        if (bx >= 0) out.push({ x0: bx, y0: by, x: bx, y: by });
      }
    return out;
  }

  see(g: Gray): Seen {
    const base = { sharp: sharpness(g), ...light(g) }, old = this.last;
    this.last = g;
    if (!old || old.w !== g.w || old.h !== g.h) {
      this.spots = this.seed(g);
      this.was = { travel: 0, pan: 0, zoom: 1 };
      return { ...base, motion: 0, ...this.was };
    }
    const step: number[] = [], live: Spot[] = [];
    for (const s of this.spots) {
      const x = Math.round(s.x), y = Math.round(s.y);
      if (!inside(old, x, y) || !inside(g, x, y)) continue;
      let best = sad(old, x, y, g, x, y, Infinity), bx = 0, by = 0;
      const still = best;
      for (let dy = -REACH; dy <= REACH; dy++)
        for (let dx = -REACH; dx <= REACH; dx++) {
          if ((!dx && !dy) || !inside(g, x + dx, y + dy)) continue;
          const v = sad(old, x, y, g, x + dx, y + dy, best);
          if (v < best) { best = v; bx = dx; by = dy; }
        }
      const area = (2 * HALF + 1) ** 2;
      if (best / area > 22) continue;                             // ya no es el mismo sitio
      if (still - best < area * 0.4) bx = by = 0;                 // el ruido de la imagen no es movimiento
      let fx = bx, fy = by;
      if (bx || by) {                                             // un poco más fino que un píxel, con los dos de al lado
        const at = (p: number, q: number) => (inside(g, x + p, y + q) ? sad(old, x, y, g, x + p, y + q, Infinity) : best * 2);
        const fine = (a: number, b: number) => { const k = a + b - 2 * best; return k > 0 ? Math.max(-0.5, Math.min(0.5, (a - b) / (2 * k))) : 0; };
        fx += fine(at(bx - 1, by), at(bx + 1, by));
        fy += fine(at(bx, by - 1), at(bx, by + 1));
      }
      step.push(Math.hypot(fx, fy));
      live.push({ ...s, x: s.x + fx, y: s.y + fy });
    }
    const lost = this.spots.length >= 8 && live.length < this.spots.length / 3;
    const dx = live.map((s) => s.x - s.x0), dy = live.map((s) => s.y - s.y0);
    if (live.length >= 6) {
      const mx = median(dx), my = median(dy);
      const cy = median(live.map((s) => s.y0));
      const far = live.filter((s) => Math.abs(s.y0 - cy) > g.h * 0.15);
      this.was = {
        travel: Math.max(median(live.map((s) => Math.hypot(s.x - s.x0, s.y - s.y0))) / g.w, lost ? this.was.travel : 0),
        pan: Math.hypot(mx, my) / g.w,
        // solo en vertical: al rodear un objeto, en horizontal todo se estrecha
        zoom: far.length >= 6 ? 1 + median(far.map((s) => (s.y - s.y0 - my) / (s.y0 - cy))) : this.was.zoom,
      };
    }
    this.spots = live;
    // de golpe ya no se reconoce nada: movimiento muy rápido
    return { ...base, motion: lost ? 1 : median(step) / g.w, ...this.was };
  }
}
