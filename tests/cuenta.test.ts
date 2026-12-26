// Web de la cuenta PHOOTFLOW (apps/cuenta): la lógica sin pantalla. El recorrido completo con la web de verdad está
// en PhootFlow (tests/test_cuenta_e2e.py, con Edge sin ventana y el servidor falso).
import { describe, expect, it } from "vitest";
import { alPropioPC, Api, ApiError, hace, joinDevices, mensaje, typoHint } from "../apps/cuenta/src/api";

class Mem {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

function fakeFetch(routes: Record<string, (body: any, init: RequestInit) => [number, unknown]>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) return new Response("{}", { status: 404 });
    const [st, body] = routes[key](init.body ? JSON.parse(String(init.body)) : null, init);
    return new Response(body === null ? null : JSON.stringify(body), { status: st });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("cuenta · lógica", () => {
  it("pista de errata en el dominio, sin bloquear", () => {
    expect(typoHint("ana@gmial.com")).toBe("gmail.com");
    expect(typoHint("ana@gmal.com")).toBe("gmail.com");
    expect(typoHint("ana@hotmial.com")).toBe("hotmail.com");
    expect(typoHint("ana@gmail.com")).toBeNull();
    expect(typoHint("ana@estudio.es")).toBeNull();
    expect(typoHint("ana")).toBeNull();
  });

  it("una sola lista: dispositivos con sus equipos y los equipos sin cuenta", () => {
    const filas = joinDevices(
      [{ dispositivo_id: "web", nombre: "Chrome", tipo: "navegador", app: "cuenta-web", version: "", actual: true },
        { dispositivo_id: "pc", nombre: "Estudio", tipo: "escritorio", app: "phootflow-desktop", version: "0.4" }],
      [{ equipo_id: "e1", licencia: "L", producto: "COMPLETE", dispositivo_id: "pc", nombre: "Estudio", version: "0.4" },
        { equipo_id: "e2", licencia: "L", producto: "COMPLETE", dispositivo_id: null, nombre: "Viejo", version: "0.3" },
        { equipo_id: "e3", licencia: "L2", producto: "COMPLETE", dispositivo_id: "revocado", nombre: "Otro", version: "0.4" },
        { equipo_id: "e4", licencia: "L3", producto: "PHOTO", dispositivo_id: "pc", nombre: "Estudio", version: "0.4" },
        { equipo_id: "e5", licencia: "L3", producto: "PHOTO", dispositivo_id: "revocado", nombre: "Otro", version: "0.4" }]);
    expect(filas[0].dispositivo?.dispositivo_id).toBe("web");       // el actual, primero
    expect(filas[1].equipos.map((e) => e.equipo_id)).toEqual(["e1", "e4"]); // un PC puede ocupar equipo en dos licencias
    // revocado: una fila con sus dos líneas, antes de los equipos sin cuenta (docs/licencias_web.md §6.2)
    expect(filas.slice(2).map((f) => [!!f.revocado, f.equipos.map((e) => e.equipo_id)])).toEqual(
      [[true, ["e3", "e5"]], [false, ["e2"]]]);
  });

  it("liberar sin liberaciones: el error dice cuándo, sin más datos del servidor", async () => {
    const { f } = fakeFetch({ "/functions/v1/tienda": () => [429, { error: "limite", proxima: "2027-01-05T10:00:00Z", x: "<b>" }] });
    const st = new Mem();
    st.setItem("pf-cuenta-sesion", JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 99999 }));
    const e = await new Api("https://x", "", st, f, () => 1000).tienda("liberar", { equipo_id: "e1" }).catch((x) => x);
    expect(e.code).toBe("limite");
    expect(mensaje(e)).toContain("el 5 de enero");
    const malo = new ApiError(429, "limite");
    expect(mensaje(malo)).toContain("escribe a soporte");
  });

  it("hace …", () => {
    const now = Date.parse("2026-12-22T12:00:00Z");
    expect(hace("2026-12-22T11:59:30Z", now)).toBe("ahora");
    expect(hace("2026-12-22T11:57:00Z", now)).toBe("hace 3 min");
    expect(hace("2026-12-10T12:00:00Z", now)).toBe("hace 12 días");
  });

  it("la vuelta del correo guarda la sesión y quita los tokens", () => {
    const st = new Mem();
    const api = new Api("https://x", "", st, fakeFetch({}).f, () => 1000);
    expect(api.fromHash("#access_token=a&refresh_token=r&expires_in=3600&type=signup")).toEqual({ type: "signup" });
    expect(api.session()).toEqual({ access_token: "a", refresh_token: "r", expires_at: 4600 });
    expect(api.fromHash("#error=access_denied&error_code=otp_expired")).toEqual({ type: "error", error: "otp_expired" });
    expect(api.fromHash("#otra=cosa")).toBeNull();
  });

  it("renueva antes de caducar y repite una vez con 401", async () => {
    const st = new Mem();
    let n = 0;
    const { f, calls } = fakeFetch({
      "grant_type=refresh_token": () => [200, { access_token: "a" + ++n, refresh_token: "r" + n, expires_in: 3600 }],
      "/functions/v1/cuenta": (_b, init) => ((init.headers as any).Authorization === "Bearer a1" ? [200, { ok: 1 }] : [401, { error: "sin_sesion" }]),
    });
    let t = 1000;
    const api = new Api("https://x/", "anon", st, f, () => t);
    st.setItem("pf-cuenta-sesion", JSON.stringify({ access_token: "a0", refresh_token: "r0", expires_at: 4600 }));
    expect(await api.cuenta("perfil")).toEqual({ ok: 1 });      // a0 → 401 → renueva → a1
    expect(calls.map((c) => c.url)).toEqual(["https://x/functions/v1/cuenta", "https://x/auth/v1/token?grant_type=refresh_token",
      "https://x/functions/v1/cuenta"]);
    expect((calls[0].init.headers as any).apikey).toBe("anon");
    t = 4600 - 30;                                              // a punto de caducar: renueva antes
    await api.cuenta("perfil").catch(() => {});
    expect(calls[3].url).toContain("refresh_token");
  });

  it("si la renovación la rechaza el servidor, la sesión se olvida", async () => {
    const st = new Mem();
    const { f } = fakeFetch({ "refresh_token": () => [400, { error_code: "refresh_token_not_found" }],
      "/functions/v1/cuenta": () => [401, {}] });
    const api = new Api("https://x", "", st, f, () => 1000);
    st.setItem("pf-cuenta-sesion", JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 99999 }));
    await expect(api.cuenta("perfil")).rejects.toMatchObject({ status: 401, code: "sin_sesion" });
    expect(api.session()).toBeNull();
  });

  it("los errores son códigos, nunca el texto del servidor", async () => {
    const { f } = fakeFetch({ "grant_type=password": () => [400, { error_code: "invalid_credentials", msg: "SELECT * …" }],
      "/auth/v1/recover": () => [500, { error: "Traceback: algo con a@b.c" }] });
    const api = new Api("https://x", "", new Mem(), f);
    const e1 = await api.signIn("a@b.c", "x").catch((e) => e);
    expect(e1).toBeInstanceOf(ApiError);
    expect(mensaje(e1)).toBe("El correo o la contraseña no son correctos.");
    const e2 = await api.recover("a@b.c", "https://w").catch((e) => e);
    expect(e2.code).toBe("correo_no_enviado");
    expect(mensaje(e2)).not.toContain("a@b.c");
    const offline = new Api("https://x", "", new Mem(), (async () => { throw new TypeError("fail"); }) as any);
    expect(mensaje(await offline.resend("a").catch((e) => e))).toContain("Sin conexión");
  });
});

describe("volver al programa", () => {
  it("solo a este mismo PC", () => {
    expect(alPropioPC("http://127.0.0.1:47821/callback?code=x")).toBe(true);
    for (const u of ["https://127.0.0.1/", "http://127.0.0.1.malo.com/", "http://malo.com/127.0.0.1", "javascript:alert(1)", "", null, undefined])
      expect(alPropioPC(u)).toBe(false);
  });
});
