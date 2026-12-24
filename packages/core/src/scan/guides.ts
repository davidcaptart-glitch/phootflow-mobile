// Lo que dice la guía de captura en cada tipo de escaneo, como datos. Las vueltas son las mismas que comprueba el PC (scan/build.py LAPS).
export type ScanKind = "object" | "forearm" | "face";
export const PRIVATE: ScanKind[] = ["forearm", "face"];

export interface Lap {
  /** Grados que baja la vista: 0 = a la altura del objeto, 90 = desde arriba. */
  tilt: number;
  name: string;
  how: string;
  /** Grados que hay que rodear: 360 = la vuelta entera; en un rostro, de oreja a oreja. */
  arc: number;
  /** Fotos para darla por hecha. */
  shots: number;
}

export interface Guide {
  kind: ScanKind;
  name: string;
  what: string;
  /** Antes de empezar. */
  before: string[];
  /** El marco del visor, en fracción del lado corto. */
  frame: { w: number; h: number };
  laps: Lap[];
}

export const GUIDES: Record<ScanKind, Guide> = {
  object: {
    kind: "object",
    name: "Objeto",
    what: "Una taza, un zapato, una pieza",
    before: [
      "Ponlo sobre una mesa con sitio para dar la vuelta. No lo muevas hasta terminar.",
      "Debajo, algo con dibujo: una hoja de periódico o un mantel. Ayuda a situar las fotos.",
      "Luz pareja, sin sol directo ni flash. Lo que brilla, es liso o transparente sale mal.",
      "Mide una cosa con una regla, el alto o el ancho. Te la pedirá el PC.",
    ],
    frame: { w: 0.72, h: 0.72 },
    laps: [
      { tilt: 5, name: "A su altura", how: "Baja el móvil a la altura del objeto y da la vuelta despacio.", arc: 360, shots: 22 },
      { tilt: 35, name: "Desde media altura", how: "Sube el móvil y mira el objeto en diagonal. Otra vuelta.", arc: 360, shots: 22 },
      { tilt: 62, name: "Casi desde arriba", how: "Sube más y mira hacia abajo. La última vuelta.", arc: 360, shots: 12 },
    ],
  },
  forearm: {
    kind: "forearm",
    name: "Antebrazo",
    what: "De la muñeca al codo, para probar un tatuaje",
    before: [
      "Hace falta otra persona que haga las fotos.",
      "Quita reloj y pulseras y recoge la manga hasta el codo.",
      "Apoya el codo en una mesa, con el antebrazo hacia arriba y la mano relajada. Que no se mueva: si se cansa, descansad entre vueltas.",
      "Mide el ancho de la muñeca con una regla.",
    ],
    frame: { w: 0.5, h: 1.05 },
    laps: [
      { tilt: 0, name: "A su altura", how: "Rodea el brazo con el móvil derecho, de la muñeca al codo dentro del marco.", arc: 360, shots: 20 },
      { tilt: 30, name: "Desde arriba", how: "Sube el móvil y mira el brazo en diagonal. Otra vuelta.", arc: 360, shots: 16 },
    ],
  },
  face: {
    kind: "face",
    name: "Rostro",
    what: "De oreja a oreja, para esculpir",
    before: [
      "Hace falta otra persona que haga las fotos.",
      "Aparta el pelo de la cara y quita gafas y pendientes.",
      "Siéntate, mira a un punto fijo y no cambies el gesto. Se puede parpadear entre fotos.",
      "Luz pareja de frente, sin flash. Mide la distancia entre las pupilas o el ancho de la cara.",
    ],
    frame: { w: 0.66, h: 0.92 },
    laps: [
      { tilt: 0, name: "De frente", how: "Empieza en una oreja y rodea la cara despacio hasta la otra.", arc: 200, shots: 16 },
      { tilt: 25, name: "Desde arriba", how: "Sube el móvil y repite de oreja a oreja.", arc: 200, shots: 12 },
      { tilt: -20, name: "Desde abajo", how: "Baja el móvil, que se vea bajo la barbilla, y repite.", arc: 200, shots: 12 },
    ],
  },
};
