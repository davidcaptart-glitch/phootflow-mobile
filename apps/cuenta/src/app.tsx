/** Web de la cuenta PHOOTFLOW: rutas, sesión y piezas comunes (pantallas aprobadas por David, D-261). */
import { createContext } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";
import type { ComponentChildren, JSX } from "preact";
import { Api } from "./api";
import { Acceso } from "./paginas/acceso";
import { Founder } from "./paginas/founder";
import { MiCuenta } from "./paginas/micuenta";
import { Compra, Precios } from "./paginas/tienda";

const SERVER = import.meta.env.VITE_CUENTA_SERVER || "";
export const api = new Api(SERVER, import.meta.env.VITE_CUENTA_ANON || "", window.localStorage);
export const TURNSTILE_SITE = import.meta.env.VITE_TURNSTILE_SITE || "";
export const WEB = "https://phootflow.com";

// ---------------------------------------------------------------- rutas (history API, sin librerías)
type Ruta = { path: string; q: URLSearchParams };
const RutaCtx = createContext<{ ruta: Ruta; ir: (to: string, replace?: boolean) => void }>(null!);

export function useRuta() {
  return useContext(RutaCtx);
}

export function Enlace(p: { to: string; class?: string; children: ComponentChildren }) {
  const { ir } = useRuta();
  return (
    <a href={p.to} class={p.class} onClick={(e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      ir(p.to);
    }}>{p.children}</a>
  );
}

function leer(): Ruta {
  return { path: location.pathname.replace(/\/+$/, "") || "/", q: new URLSearchParams(location.search) };
}

export function App() {
  const [ruta, setRuta] = useState<Ruta>(leer);
  const [vuelta, setVuelta] = useState<{ type: string; error?: string } | null>(null);

  const ir = (to: string, replace = false) => {
    history[replace ? "replaceState" : "pushState"](null, "", to);
    setRuta(leer());
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    const h = location.hash ? api.fromHash(location.hash) : null;   // vuelta de un enlace de correo
    if (h) {
      history.replaceState(null, "", location.pathname + location.search);
      setVuelta(h);
      if (h.type === "recovery") ir("/nueva-contrasena", true);
      else if (h.type === "signup") ir("/confirmado", true);
      else if (h.type === "error") ir("/enlace-caducado", true);
    }
    const on = () => setRuta(leer());
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);

  useEffect(() => {
    document.title = (TITULOS[ruta.path] ? TITULOS[ruta.path] + " · " : "") + "Cuenta PhootFlow";
  }, [ruta.path]);

  if (!SERVER) {
    return <Marco><Tarjeta><h1>Cuenta PhootFlow</h1><p class="muted mt8">Esta web aún no está conectada a su servidor.</p></Tarjeta></Marco>;
  }
  const acceso = ACCESO.includes(ruta.path);
  return (
    <RutaCtx.Provider value={{ ruta, ir }}>
      {ruta.path === "/precios" ? <Precios /> : ruta.path === "/comprar" ? <Compra /> :
        ruta.path === "/founder" ? <Founder /> :
        acceso ? <Acceso vuelta={vuelta} /> : <MiCuenta />}
    </RutaCtx.Provider>
  );
}

const ACCESO = ["/registro", "/confirmar", "/confirmado", "/enlace-caducado", "/entrar", "/recuperar",
  "/nueva-contrasena", "/oauth/consent"];
const TITULOS: Record<string, string> = {
  "/registro": "Crear cuenta", "/confirmar": "Revisa tu correo", "/confirmado": "Cuenta activa",
  "/entrar": "Entrar", "/recuperar": "Recuperar la contraseña", "/nueva-contrasena": "Nueva contraseña",
  "/oauth/consent": "Permitir", "/": "Perfil", "/perfil": "Perfil", "/licencias": "Licencias",
  "/dispositivos": "Dispositivos", "/precios": "Precios", "/comprar": "Revisa tu plan", "/founder": "Invitación founder", "/seguridad": "Seguridad", "/privacidad": "Privacidad y datos",
};

// ---------------------------------------------------------------- piezas
export function Cabecera(p: { children?: ComponentChildren }) {
  return (
    <header class="top">
      <Enlace to="/" class="marca"><img src="/logo.png" alt="" width={26} height={26} /><span>PHOOTFLOW</span></Enlace>
      <nav class="top-der" aria-label="Cuenta">{p.children}</nav>
    </header>
  );
}

export function Marco(p: { children: ComponentChildren; cabecera?: ComponentChildren }) {
  return (
    <div class="pagina">
      <Cabecera>{p.cabecera}</Cabecera>
      <main class="centro" id="principal">{p.children}</main>
    </div>
  );
}

export function Tarjeta(p: { children: ComponentChildren; ancho?: boolean }) {
  return <section class={"tarjeta" + (p.ancho ? " ancha" : "")}>{p.children}</section>;
}

export function Campo(p: { etiqueta: string; tipo?: string; valor: string; set: (v: string) => void; error?: boolean;
  auto?: string; id: string; pista?: string; requerido?: boolean; foco?: boolean; max?: number }) {
  return (
    <div class="campo">
      <label for={p.id}>{p.etiqueta}</label>
      <input id={p.id} type={p.tipo || "text"} value={p.valor} autoComplete={p.auto} required={p.requerido}
        autoFocus={p.foco} maxLength={p.max} aria-invalid={p.error ? "true" : undefined}
        aria-describedby={p.pista ? p.id + "-pista" : undefined} class={p.error ? "err" : ""}
        onInput={(e) => p.set((e.target as HTMLInputElement).value)} />
      {p.pista && <div class="pista" id={p.id + "-pista"}>{p.pista}</div>}
    </div>
  );
}

export function Aviso(p: { tipo?: "warn" | "err" | "ok" | ""; children: ComponentChildren }) {
  return <div class={"nota " + (p.tipo || "")} role={p.tipo === "err" ? "alert" : "status"}>{p.children}</div>;
}

export function Boton(p: JSX.ButtonHTMLAttributes<HTMLButtonElement> & { tipo?: string; ocupado?: boolean }) {
  const { tipo, ocupado, children, disabled, ...rest } = p;
  return (
    <button type="button" {...rest} class={"btn " + (tipo || "") + " " + (rest.class || "")}
      disabled={!!disabled || ocupado} aria-busy={ocupado ? "true" : undefined}>{children}</button>
  );
}

export function iniciales(nombre: string, correo: string): string {
  return ((nombre || correo || "?").trim()[0] || "?").toUpperCase();
}
