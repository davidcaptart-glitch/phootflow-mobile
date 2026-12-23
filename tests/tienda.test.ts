// Precios, Compra y Licencias (licencias-web, D-274): lo que no es pantalla. Los totales nunca se calculan aquí.
import { describe, expect, it } from "vitest";
import { cambio, euros, familiasDe, fraseDescuentos, gratuita, lineaDescuento, lista, tieneAlgo } from "../apps/cuenta/src/tienda";
import type { MisLicencias, Tarifa } from "../apps/cuenta/src/tienda";

const T = { oferta: [
  { producto: "PF-PHO", papel: "familia", estado: "venta" }, { producto: "PF-CRV", papel: "familia", estado: "venta" },
  { producto: "PF-FSH", papel: "familia", estado: "venta" }, { producto: "PF-3D", papel: "familia", estado: "proximamente" },
  { producto: "WS-LIVE", papel: "espacio", estado: "proximamente" }] } as unknown as Tarifa;

describe("tienda", () => {
  it("euros con coma, punto de miles y menos tipográfico", () => {
    expect(euros(2331)).toBe("23,31 €");
    expect(euros(-1165, true)).toBe("−11,65 €");
    expect(euros(23310)).toBe("233,10 €");
    expect(euros(0)).toBe("0,00 €");
  });
  it("la frase de los descuentos sale de la tarifa", () => {
    expect(fraseDescuentos({ "3": 30, "2": 10 })).toBe("Con dos familias pagas un 10 % menos; con tres, un 30 % menos.");
  });
  it("la línea del descuento, solo si lo hay", () => {
    const p = { descuento_cent: 259, descuento_pct: 10, lineas: [{ producto: "PF-PHO" }, { producto: "PF-CRV" }] } as any;
    expect(lineaDescuento(p)).toBe("2 familias, 10 % menos");
    expect(lineaDescuento({ ...p, descuento_cent: 0 })).toBeNull();
  });
  it("las familias de la URL: solo las que se venden, en su orden", () => {
    expect(familiasDe("PF-FSH,PF-PHO,PF-3D,WS-LIVE,xx", T)).toEqual(["PF-PHO", "PF-FSH"]);
    expect(familiasDe(null, T)).toEqual([]);
  });
  it("añadir, quitar, igual o cambiar una por otra", () => {
    expect(cambio([], ["PF-PHO"]).tipo).toBe("nuevo");
    expect(cambio(["PF-PHO"], ["PF-PHO", "PF-CRV"])).toEqual({ tipo: "anadir", mas: ["PF-CRV"], menos: [] });
    expect(cambio(["PF-PHO", "PF-CRV"], ["PF-PHO"])).toEqual({ tipo: "quitar", mas: [], menos: ["PF-CRV"] });
    expect(cambio(["PF-PHO"], ["PF-PHO"]).tipo).toBe("igual");
    expect(cambio(["PF-PHO", "PF-CRV"], ["PF-PHO", "PF-FSH"]).tipo).toBe("cambiar");
  });
  it("lista en castellano", () => {
    expect(lista(["Events", "Studio", "Edits"])).toBe("Events, Studio y Edits");
    expect(lista(["Creative"])).toBe("Creative");
  });
  it("la versión gratuita según lo que haya pasado", () => {
    const vacia: MisLicencias = { licencias: [] };
    expect(tieneAlgo(vacia)).toBe(false);
    expect(gratuita(vacia, 30)[0]).toBe("Gratis");
    expect(gratuita({ ...vacia, prueba_hasta: "2020-01-01T00:00:00Z" }, 30)[1]).toMatch(/30 días de prueba/);
    expect(gratuita({ ...vacia, pago_terminado: true }, 30)[0]).toBe("Caducada la de pago");
    const prueba = { licencias: [{ estado: "activa", contrataciones: [], prueba_hasta: "2999-01-01T00:00:00Z" }] } as any;
    expect(tieneAlgo(prueba)).toBe(true);
  });
});
