// Cuándo dispara la app sola y qué le dice a quien hace las fotos. Sin DOM ni relojes propios: recibe cada fotograma ya medido.
// Reglas de docs/PHOOTFLOW_SCAN_BODY.md §4.5: quieta, nítida respecto a los últimos segundos y con un ángulo nuevo.
import type { Lap } from "./guides";
import type { Seen } from "./quality";
import { turn, type Facing } from "./ring";

export interface Frame extends Seen {
  /** Milisegundos. */
  t: number;
  at: Facing | null;
}

/** Lo que se dice en pantalla. `calm` = va bien. */
export type Say = "start" | "hold" | "walk" | "slower" | "dark" | "burnt" | "blurry" | "closer" | "back" | "up" | "down" | "pivot";

export const SAY: Record<Say, string> = {
  start: "Mételo en el marco, con aire alrededor, y quédate quieto un momento",
  hold: "Quieto…",
  walk: "Sigue rodeándolo despacio",
  slower: "Más despacio: sale movida",
  dark: "Falta luz. Enciende otra lámpara o acércate a una ventana",
  burnt: "Hay un brillo muy fuerte. Cambia la luz de sitio",
  blurry: "No enfoca. Sepárate un poco",
  closer: "Te has alejado. Acércate hasta llenar el marco",
  back: "Te has acercado mucho. Da un paso atrás",
  up: "Sube el móvil y mira más hacia abajo",
  down: "Baja el móvil",
  pivot: "Camina alrededor: girar el móvil sin moverte no sirve",
};

export const RULES = {
  still: 0.006, calm: 3, sharp: 0.85, memory: 2500, step: 0.05, angle: 360 / 26, rest: 450,
  dark: 45, black: 20, burnt: 0.14, zoom: 1.35, tilt: 16, soft: 3,
};

export class Shooter {
  private recent: { t: number; sharp: number }[] = [];
  private quiet = 0;
  private last: { t: number; at: Facing | null } | null = null;
  /** Lo que ha cambiado la distancia desde la primera foto de la vuelta. */
  private zoom = 1;

  constructor(public lap: Lap) {}

  /** Otra vuelta: la distancia y la altura vuelven a empezar. */
  start(lap: Lap): void {
    this.lap = lap;
    this.last = null;
    this.zoom = 1;
    this.quiet = 0;
  }

  /** Se ha hecho una foto, sola o con el botón. */
  shot(f: Frame): void {
    if (this.last) this.zoom *= f.zoom;
    this.last = { t: f.t, at: f.at };
    this.quiet = 0;
  }

  see(f: Frame): { shoot: boolean; say: Say } {
    this.recent = this.recent.filter((r) => f.t - r.t <= RULES.memory);
    this.recent.push({ t: f.t, sharp: f.sharp });
    this.quiet = f.motion <= RULES.still ? this.quiet + 1 : 0;
    const best = Math.max(...this.recent.map((r) => r.sharp)), sharp = f.sharp >= best * RULES.sharp;
    const say = (s: Say) => ({ shoot: false, say: s });
    if (f.light < RULES.black) return say("dark");
    const off = f.at ? f.at.tilt - this.lap.tilt : 0;
    const zoom = this.zoom * f.zoom, seen = this.last;
    const gone = seen && f.at && seen.at ? Math.abs(turn(seen.at.yaw, f.at.yaw)) : null;
    // girado en el sitio: toda la imagen se ha ido de lado tanto como el móvil ha girado (unos 65° de visión)
    if (gone !== null && gone > 8 && f.pan > (gone / 65) * 0.6) return say("pivot");
    const part = seen ? Math.max(gone === null ? 0 : gone / RULES.angle, gone === null || gone > RULES.angle / 2 ? f.travel / RULES.step : 0) : 1;
    if (part >= 1) {
      if (f.motion > RULES.still * 3 || (part > 1.7 && !this.quiet)) return say("slower");
      if (this.quiet < RULES.calm) return say(seen ? "hold" : "start");
      if (f.sharp < RULES.soft) return say(f.light < RULES.dark ? "dark" : "blurry");
      // una altura muy distinta no llena esta vuelta
      if (Math.abs(off) > RULES.tilt * 1.5) return say(off < 0 ? "up" : "down");
      if (sharp && (!seen || f.t - seen.t >= RULES.rest)) return { shoot: true, say: "walk" };
      return say("hold");
    }
    if (f.light < RULES.dark) return say("dark");
    if (f.burnt > RULES.burnt) return say("burnt");
    if (zoom > RULES.zoom) return say("back");
    if (zoom < 1 / RULES.zoom) return say("closer");
    if (Math.abs(off) > RULES.tilt) return say(off < 0 ? "up" : "down");
    return say("walk");
  }
}
