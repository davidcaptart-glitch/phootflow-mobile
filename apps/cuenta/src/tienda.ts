/**
 * Precios, Compra y Licencias (D-274, lámina WebPrecios aprobada). Lo que no es pantalla: formatos, textos de error y
 * cómo se lee lo que manda la función `tienda`. **Aquí no se calcula ningún precio**: los totales los da el servidor
 * (`presupuesto`); el navegador solo los enseña. Probado en tests/cuenta.test.ts.
 */

export type Oferta = { producto: string; papel: "familia" | "espacio" | "completo"; nombre: string; resumen: string;
  modulos: string[]; incluye: string[]; estado: "venta" | "proximamente"; sobre: string[] };
export type Tarifa = { version: number; moneda: string; familia_cent: number; espacio_cent: number;
  descuentos: Record<string, number>; completo_cent: number; meses_anual: number; prueba_dias: number; pcs: number;
  equipo_min: number; oferta: Oferta[] };
export type Presupuesto = { periodo: "mensual" | "anual"; familias: string[]; espacios: string[];
  lineas: { producto: string; nombre: string; cent: number }[]; familias_cent: number; descuento_pct: number;
  descuento_cent: number; espacios_cent: number; mensual_cent: number; meses: number; total_cent: number;
  completo: boolean; supera_completo: boolean };
export type Periodo = "mensual" | "anual";

/** 2331 → «23,31 €»; con signo, −259 → «−2,59 €». */
export function euros(cent: number, signo = false): string {
  const t = (Math.abs(cent) / 100).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2,
    useGrouping: true });
  return (signo && cent < 0 ? "−" : "") + t + " €";
}

/** «Al mes, con IVA» / «Al año, con IVA» */
export const cadaCuanto = (p: Periodo) => (p === "anual" ? "Al año, con IVA" : "Al mes, con IVA");
export const sufijo = (p: Periodo) => (p === "anual" ? "al año" : "al mes");

/** «2 familias, 10 % menos» (solo si hay descuento). */
export function lineaDescuento(p: Presupuesto): string | null {
  if (!p.descuento_cent) return null;
  const n = p.lineas.filter((l) => l.producto.startsWith("PF-")).length;
  return `${n} familias, ${p.descuento_pct} % menos`;
}

/** {"2": 10, "3": 30} → «Con dos familias pagas un 10 % menos; con tres, un 30 % menos.» */
export function fraseDescuentos(d: Record<string, number>): string {
  const num: Record<string, string> = { "2": "dos", "3": "tres", "4": "cuatro" };
  const xs = Object.entries(d).sort((a, b) => +a[0] - +b[0]);
  if (!xs.length) return "";
  return xs.map(([n, pc], i) => i ? `con ${num[n] ?? n}, un ${pc} % menos` : `Con ${num[n] ?? n} familias pagas un ${pc} % menos`)
    .join("; ") + ".";
}

/** Los módulos como se dicen: «Events, Studio y Edits». */
export function lista(xs: string[]): string {
  return xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " y " + xs[xs.length - 1];
}

/** Familias de una URL (`?f=PF-PHO,PF-CRV`) que existan en la oferta y estén a la venta, en su orden. */
export function familiasDe(q: string | null, t: Tarifa): string[] {
  const pedidas = new Set((q || "").split(",").map((x) => x.trim()).filter(Boolean));
  return t.oferta.filter((o) => o.papel === "familia" && o.estado === "venta" && pedidas.has(o.producto))
    .map((o) => o.producto);
}

export const ERRORES_TIENDA: Record<string, string> = {
  periodo_distinto: "Elige el mismo periodo que ya pagas: mensual o anual.",
  proveedor: "El pago no está disponible ahora mismo. Inténtalo en unos minutos.",
  precio_no_listo: "El pago no está disponible ahora mismo. Inténtalo en unos minutos.",
  de_una_en_una: "Cambia las familias de una en una: primero añade la nueva y después quita la otra.",
  proximamente: "Eso aún no está a la venta.",
  ya_incluido: "Eso ya está en tu plan.",
  falta_desistimiento: "Marca la casilla para seguir.",
  sin_sesion: "Entra con tu cuenta para seguir.",
};

/** Qué cambia respecto de lo que ya paga: añadir, quitar, lo mismo o cambiar una por otra. */
export function cambio(tiene: string[], quiere: string[]): { tipo: "nuevo" | "anadir" | "quitar" | "igual" | "cambiar";
  mas: string[]; menos: string[] } {
  const mas = quiere.filter((x) => !tiene.includes(x));
  const menos = tiene.filter((x) => !quiere.includes(x));
  const tipo = !tiene.length ? "nuevo" : !mas.length && !menos.length ? "igual" : !menos.length ? "anadir"
    : !mas.length ? "quitar" : "cambiar";
  return { tipo, mas, menos };
}

// ---------------------------------------------------------------- Licencias
export type FamiliaLic = { producto: string; nombre: string; modulos: string[] };
export type Contratacion = { producto: string; nombre: string; estado: string; fin_periodo: string | null;
  gracia_hasta: string | null; cancelar_al_final: boolean; origen: string; periodo: string | null;
  familias?: FamiliaLic[] | null };
export type Pago = { precio_cent: number; moneda: string; periodo: Periodo; renueva: string | null;
  familias: string[] | null; programado: { familias: string[] | null; precio_cent: number; periodo: Periodo;
    desde: string | null } | null };
export type Founder = { licencia: string; hasta: string | null; nombres: string[]; desde: string | null };
export type Licencia = { licencia: string; producto: string; origen: string; estado: string; clave_fin: string;
  caduca: string | null; equipos_max: number; equipos_usados: number; contrataciones: Contratacion[];
  prueba_hasta: string | null; suscripcion: string | null; founder?: Founder | null; pago?: Pago | null };
export type MisLicencias = { licencias: Licencia[]; prueba_hasta?: string | null; pago_terminado?: boolean };

/** ¿Tiene algo que da más que la versión gratuita? (pago, legado, founder o prueba en curso) */
export function tieneAlgo(m: MisLicencias, ahora = Date.now()): boolean {
  return m.licencias.some((l) => l.estado !== "revocada" && (
    l.contrataciones.some((c) => c.estado !== "terminada") || !!l.founder ||
    (!!l.prueba_hasta && Date.parse(l.prueba_hasta) > ahora)));
}

/** La fila «Versión gratuita» cuando no tiene nada más: [píldora, texto, ofrecer prueba]. */
export function gratuita(m: MisLicencias, dias: number, ahora = Date.now()): [string, string, boolean] {
  if (m.pago_terminado) {
    return ["Caducada la de pago", "Tu licencia de pago se acabó. Tus archivos siguen en tu PC y puedes abrirlos, " +
      "con los límites de la versión gratuita.", false];
  }
  if (m.prueba_hasta && Date.parse(m.prueba_hasta) <= ahora) {
    return ["Prueba terminada", `Se acabaron tus ${dias} días de prueba. Sigues con todos los módulos, con límites ` +
      "al exportar.", false];
  }
  return ["Gratis", "Todos los módulos, con límites al exportar. Aún no has probado lo de pago.", true];
}
