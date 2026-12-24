// Hacia dónde mira el móvil y qué parte de cada vuelta está hecha. La posición sale de los sensores de orientación: es aproximada y así se dice.
import type { Lap } from "./guides";

export interface Facing {
  /** Grados alrededor de la vertical. */
  yaw: number;
  /** Grados que baja la vista: 0 = al frente, 90 = al suelo. */
  tilt: number;
}

/** La dirección de la cámara de atrás a partir de `deviceorientation`; vale con el móvil derecho, tumbado o inclinado. */
export function facing(alpha: number, beta: number, gamma: number): Facing {
  const k = Math.PI / 180, [a, b, g] = [alpha * k, beta * k, gamma * k];
  // tercera columna de R = Rz(a)·Rx(b)·Ry(g), cambiada de signo
  const x = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g));
  const y = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g));
  const z = -(Math.cos(b) * Math.cos(g));
  return { yaw: (Math.atan2(x, y) / k + 360) % 360, tilt: Math.asin(Math.max(-1, Math.min(1, -z))) / k };
}

/** De -180 a 180. */
export const turn = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

export const SECTOR = 15;
/** Un hueco menor que esto no se nota. */
export const GAP = 30;

/** Las fotos de cada vuelta que se pueden comparar entre sí: las de la apertura de la cámara que más vuelta ha dado. */
export function together(laps: Lap[], shots: { lap: number; at: Facing | null; run: number }[]): (Facing | null)[][] {
  return laps.map((_, i) => {
    const mine = shots.filter((s) => s.lap === i);
    if (mine.filter((s) => s.at).length < mine.length / 2) return mine.map((s) => s.at);
    let best: (Facing | null)[] = [], most = -1;
    for (const run of new Set(mine.map((s) => s.run))) {
      const list = mine.filter((s) => s.run === run).map((s) => s.at), n = new Ring([laps[i]], [list]).cells(0).filter(Boolean).length;
      if (n > most) { most = n; best = list; }
    }
    return best;
  });
}

export class Ring {
  /** Lo que mira cada foto, por vuelta. Sin sensores, `null`. */
  shots: (Facing | null)[][];

  constructor(readonly laps: Lap[], shots?: (Facing | null)[][]) {
    this.shots = laps.map((_, i) => [...(shots?.[i] ?? [])]);
  }

  add(lap: number, at: Facing | null): void {
    this.shots[lap].push(at);
  }

  /** Dónde está el centro de un recorrido que no da la vuelta entera: la mitad de lo recorrido. */
  private start(lap: number): number {
    return this.shots[lap].find((s) => s)?.yaw ?? 0;
  }

  /** Las casillas de la vuelta, hechas o no, desde la primera foto. Sin sensores se rellenan en orden, por número de fotos. */
  cells(lap: number): boolean[] {
    const { arc, shots: want } = this.laps[lap], n = Math.round(arc / SECTOR), out = new Array<boolean>(n).fill(false);
    const seen = this.shots[lap].filter((s): s is Facing => !!s);
    if (seen.length < this.shots[lap].length / 2 || !seen.length) {
      const k = Math.min(n, Math.round((this.shots[lap].length / want) * n));
      return out.map((_, i) => i < k);
    }
    const s0 = this.start(lap);
    if (arc < 360) {                                       // de lado a lado: cuenta lo que abarca, sin huecos por medio
      const t = seen.map((s) => turn(s0, s.yaw)).sort((a, b) => a - b), from = t[0] + t[t.length - 1] >= 0 ? t[0] : t[t.length - 1] - arc;
      for (const v of t) for (let i = 0; i < n; i++) if (Math.abs(v - (from + (i + 0.5) * SECTOR)) <= SECTOR) out[i] = true;
      return out;
    }
    for (const s of seen) {
      const v = ((s.yaw - s0) % 360 + 360) % 360;
      for (let i = 0; i < n; i++) if (Math.abs(turn(v, i * SECTOR + SECTOR / 2)) <= SECTOR) out[i] = true;
    }
    return out;
  }

  /** El hueco más grande de la vuelta: cuánto mide y cuánto hay que girar desde `yaw` hasta su mitad (+ = hacia tu derecha). */
  hole(lap: number, yaw?: number): { size: number; turn: number } | null {
    const c = this.cells(lap), n = c.length, whole = this.laps[lap].arc >= 360;
    if (!this.shots[lap].some((s) => s) || c.every(Boolean)) return null;
    let best = 0, at = 0;
    for (let i = 0; i < n; i++) {
      let k = 0;
      while (k < n && !c[whole ? (i + k) % n : i + k] && (whole || i + k < n)) k++;
      if (k > best) { best = k; at = i; }
    }
    const size = best * SECTOR;
    if (size < GAP) return null;
    const mid = this.start(lap) + (at + best / 2) * SECTOR;
    // al rodear algo hacia tu derecha, el móvil gira hacia tu izquierda
    return { size, turn: yaw === undefined ? 0 : -turn(yaw, mid) };
  }

  done(lap: number): boolean {
    const { shots, arc } = this.laps[lap], c = this.cells(lap);
    const enough = this.shots[lap].length >= Math.ceil(shots * 0.7);
    return enough && c.filter(Boolean).length * SECTOR >= arc - SECTOR * 1.5 && !this.hole(lap);
  }

  /** La primera vuelta sin terminar, o `null` si están todas. */
  next(): number | null {
    const i = this.laps.findIndex((_, k) => !this.done(k));
    return i < 0 ? null : i;
  }

  count(): number {
    return this.shots.reduce((n, l) => n + l.length, 0);
  }
}
