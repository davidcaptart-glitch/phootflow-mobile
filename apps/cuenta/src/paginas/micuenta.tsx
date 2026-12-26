/** «Mi cuenta»: Perfil, Licencias (hueco de licencias-web), Dispositivos, Seguridad y Privacidad y datos. */
import { useEffect, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { api, Aviso, Boton, Cabecera, Campo, Enlace, iniciales, useRuta, WEB } from "../app";
import { ApiError, EVENTOS, fecha, hace, joinDevices, mensaje } from "../api";
import type { Dispositivo, Equipo, Fila } from "../api";
import { FounderBloque } from "./founder";
import { Licencias } from "./licencias";

/** El plazo de la baja (D-457): un solo valor, el mismo que `CUENTA_BAJA_DIAS` en el servidor. Con null no se enseña ningún número. */
export const BAJA_DIAS: number | null = 30;

const SECCIONES = [
  ["/perfil", "Perfil"], ["/licencias", "Licencias"], ["/dispositivos", "Dispositivos"],
  ["/seguridad", "Seguridad"], ["/privacidad", "Privacidad y datos"],
] as const;

export function MiCuenta() {
  const { ruta, ir } = useRuta();
  const [perfil, setPerfil] = useState<any>(null);
  const [error, setError] = useState("");

  const cargar = () => api.cuenta("perfil").then((r) => setPerfil(r.perfil)).catch((ex) => {
    if (ex instanceof ApiError && ex.status === 401) ir("/entrar?sigue=" + encodeURIComponent(location.pathname), true);
    else setError(mensaje(ex));
  });

  useEffect(() => {
    if (!api.session()) {
      ir("/entrar?sigue=" + encodeURIComponent(location.pathname), true);
      return;
    }
    cargar();
    // la web es un dispositivo más («Mi cuenta (web)»), idempotente por sesión
    api.cuenta("registrar_dispositivo", { tipo: "navegador", app: "cuenta-web", version: "web",
      nombre: navegador() }).catch(() => {});
  }, []);

  const salir = async () => {
    await api.signOut();
    ir("/entrar", true);
  };

  const seccion = ruta.path === "/" ? "/perfil" : ruta.path;
  const nombre = perfil ? (perfil.nombre ? `${perfil.nombre} ${perfil.apellidos || ""}`.trim() : perfil.nombre_publico) : "";
  return (
    <div class="pagina">
      <Cabecera>
        <a class="muted solo-ancho" href={WEB + "/#descargar"}>Descargar PhootFlow</a>
        {perfil && <span class="av sm" aria-hidden="true">{iniciales(nombre, perfil.email)}</span>}
      </Cabecera>
      <div class="cuenta">
        <aside class="lado">
          {perfil && <div class="quien"><span class="av" aria-hidden="true">{iniciales(nombre, perfil.email)}</span>
            <div><div class="fuerte">{nombre || perfil.email}</div><div class="small muted">{perfil.email}</div></div></div>}
          <nav class="nav" aria-label="Secciones de Mi cuenta">
            {SECCIONES.map(([to, t]) => (
              <Enlace key={to} to={to} class={seccion === to ? "on" : ""}>{t}</Enlace>
            ))}
          </nav>
          <button type="button" class="salir small muted" onClick={salir}>Cerrar sesión</button>
        </aside>
        <main class="main" id="principal">
          {error ? <Aviso tipo="err">{error}</Aviso> : !perfil ? <p class="muted" aria-live="polite">Cargando…</p> : (
            seccion === "/licencias" ? <Licencias /> :
            seccion === "/dispositivos" ? <Dispositivos /> :
            seccion === "/seguridad" ? <Seguridad perfil={perfil} /> :
            seccion === "/privacidad" ? <Privacidad perfil={perfil} cambiar={setPerfil} /> :
            <Perfil perfil={perfil} cambiar={setPerfil} />
          )}
        </main>
      </div>
    </div>
  );
}

function navegador(): string {
  const ua = navigator.userAgent;
  const b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  const so = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return so ? `${b} en ${so}` : b;
}

export function Cabeza(p: { titulo: string; children?: ComponentChildren; texto?: string }) {
  return (
    <div class="cabeza">
      <h1>{p.titulo}</h1>
      {p.texto && <span class="muted">{p.texto}</span>}
      {p.children && <div class="cabeza-der">{p.children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Perfil
function Perfil(p: { perfil: any; cambiar: (x: any) => void }) {
  const [d, setD] = useState({ ...p.perfil });
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const set = (k: string) => (v: string) => setD({ ...d, [k]: v });
  const pub = (k: string) => (d.publico || []).includes(k);
  const togglePub = (k: string) => setD({ ...d, publico: pub(k) ? d.publico.filter((x: string) => x !== k) : [...(d.publico || []), k] });

  const guardar = async (e: Event) => {
    e.preventDefault();
    setOcupado(true);
    setEstado("");
    try {
      const datos = { nombre: d.nombre, apellidos: d.apellidos, nombre_publico: d.nombre_publico,
        descripcion: d.descripcion, pais: (d.pais || "").toUpperCase() || "", idioma: d.idioma,
        zona_horaria: d.zona_horaria, publico: d.publico || [] };
      const r = await api.cuenta("perfil_guardar", { datos });
      p.cambiar(r.perfil);
      setEstado("Guardado.");
    } catch (ex) {
      setEstado(mensaje(ex));
    } finally {
      setOcupado(false);
    }
  };

  const Pub = (q: { k: string }) => (
    <label class="pub"><input type="checkbox" checked={pub(q.k)} onChange={() => togglePub(q.k)} />
      <span>{pub(q.k) ? "Público" : "Privado"}</span></label>
  );
  return (
    <>
      <Cabeza titulo="Perfil" texto="Lo que pones aquí es privado salvo lo que marques como público." />
      <FounderBloque />
      <form class="panel pb" onSubmit={guardar}>
        <div class="fila">
          <span class="av grande" aria-hidden="true">{iniciales(d.nombre || d.nombre_publico, p.perfil.email)}</span>
          <div class="small muted">La foto de perfil llegará pronto. Le quitaremos los datos de la cámara y la ubicación.</div>
        </div>
        <div class="grid2">
          <Campo id="nombre" etiqueta="Nombre" auto="given-name" valor={d.nombre || ""} set={set("nombre")} max={120} />
          <Campo id="apellidos" etiqueta="Apellidos" auto="family-name" valor={d.apellidos || ""} set={set("apellidos")} max={120} />
          <div><Campo id="nombre_publico" etiqueta="Nombre profesional" auto="organization" valor={d.nombre_publico || ""}
            set={set("nombre_publico")} max={120} /><Pub k="nombre_publico" /></div>
          <div><Campo id="pais" etiqueta="País (código de 2 letras, p. ej. ES)" auto="country" valor={d.pais || ""}
            set={set("pais")} max={2} /><Pub k="pais" /></div>
          <div class="ancho2">
            <div class="campo"><label for="descripcion">Sobre ti</label>
              <textarea id="descripcion" rows={3} maxLength={1000} value={d.descripcion || ""}
                onInput={(e) => set("descripcion")((e.target as HTMLTextAreaElement).value)} /></div>
            <Pub k="descripcion" />
          </div>
          <Campo id="idioma" etiqueta="Idioma" valor={d.idioma || "es"} set={set("idioma")} max={12} />
          <Campo id="zona" etiqueta="Zona horaria" valor={d.zona_horaria || ""} set={set("zona_horaria")} max={64} />
        </div>
        <div class="fila mt24">
          <Boton type="submit" tipo="primary" ocupado={ocupado}>Guardar</Boton>
          <span class="small muted" aria-live="polite">{estado}</span>
          <span class="small muted">Correo y contraseña, en <Enlace to="/seguridad" class="link">Seguridad</Enlace>.</span>
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------- Dispositivos (+ equipos de la licencia)
const ICONO: Record<string, string> = { escritorio: "🖥", movil: "📱", navegador: "🌐", otro: "◻" };

function Dispositivos() {
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [editando, setEditando] = useState<string | null>(null);
  const [nombre, setNombre] = useState("");

  const cargar = async () => {
    try {
      const [s, e] = await Promise.all([
        api.cuenta("sesiones"),
        api.tienda("mis_equipos").catch(() => ({ equipos: [] })),   // sin LICENSING: solo los dispositivos
      ]);
      setFilas(joinDevices(s.sesiones as Dispositivo[], e.equipos as Equipo[]));
    } catch (ex) {
      setError(mensaje(ex));
    }
  };
  useEffect(() => { cargar(); }, []);

  const hacer = async (f: () => Promise<unknown>, ok: string | ((r: any) => string)) => {
    setAviso("");
    try {
      const r = await f();
      await cargar();                            // el aviso, con la lista ya al día (si no, se veía la de antes)
      setAviso(typeof ok === "string" ? ok : ok(r));
    } catch (ex) {
      setAviso(mensaje(ex));
    }
  };
  const cerrar = (d: Dispositivo) => {
    if (!confirm(`¿Cerrar la sesión en «${d.nombre || d.app_nombre}»? Tendrá que volver a entrar con tu cuenta.`)) return;
    hacer(() => api.cuenta("dispositivo_revocar", { dispositivo_id: d.dispositivo_id }), `Sesión cerrada en «${d.nombre}».`);
  };
  const liberar = (e: Equipo) => {
    if (!confirm(`¿Liberar «${e.nombre}» de tu licencia ${e.producto}? Ese hueco queda libre para otro PC.`)) return;
    hacer(() => api.tienda("liberar", { equipo_id: e.equipo_id }), (r) => "Equipo liberado. " +
      (typeof r?.quedan === "number" ? (r.quedan === 1 ? "Te queda 1 liberación" : `Te quedan ${r.quedan} liberaciones`) +
        (r.proxima ? ` hasta el ${fecha(r.proxima)}.` : ".") : ""));
  };
  const renombrar = (d: Dispositivo) =>
    hacer(() => api.cuenta("dispositivo_renombrar", { dispositivo_id: d.dispositivo_id, nombre }), "Nombre cambiado.")
      .then(() => setEditando(null));
  const otras = () => {
    if (!confirm("¿Cerrar la sesión en todos tus dispositivos menos en este navegador?")) return;
    hacer(() => api.cuenta("cerrar_otras"), "Sesión cerrada en los demás dispositivos.");
  };

  return (
    <>
      <Cabeza titulo="Dispositivos" texto="Dónde has entrado con tu cuenta. Si no reconoces uno, ciérralo.">
        <Boton tipo="sm danger" onClick={otras}>Cerrar sesión en todos los demás</Boton>
      </Cabeza>
      {error && <Aviso tipo="err">{error}</Aviso>}
      {aviso && <div class="mb12"><Aviso>{aviso}</Aviso></div>}
      {!filas ? <p class="muted">Cargando…</p> : (
        <ul class="panel lista" aria-label="Dispositivos">
          {filas.map((f) => f.dispositivo ? (
            <li class="item" key={f.dispositivo.dispositivo_id}>
              <span class="ico" aria-hidden="true">{ICONO[f.dispositivo.tipo] || "◻"}</span>
              <div class="crece">
                {editando === f.dispositivo.dispositivo_id ? (
                  <form class="fila" onSubmit={(e) => { e.preventDefault(); renombrar(f.dispositivo!); }}>
                    <label class="oculto" for="nuevo-nombre">Nombre del dispositivo</label>
                    <input id="nuevo-nombre" class="input-sm" value={nombre} maxLength={80} autoFocus
                      onInput={(e) => setNombre((e.target as HTMLInputElement).value)} />
                    <Boton type="submit" tipo="sm primary">Guardar</Boton>
                    <Boton tipo="sm ghost" onClick={() => setEditando(null)}>Cancelar</Boton>
                  </form>
                ) : (
                  <div class="fila"><h3>{f.dispositivo.nombre || f.dispositivo.app_nombre}</h3>
                    {f.dispositivo.actual && <span class="pill ok"><span class="dot" />Aquí</span>}</div>
                )}
                <div class="small muted">{[f.dispositivo.app_nombre, f.dispositivo.version && f.dispositivo.tipo !== "navegador" ? f.dispositivo.version : "",
                  hace(f.dispositivo.ultimo_uso) && "usado " + hace(f.dispositivo.ultimo_uso)].filter(Boolean).join(" · ")}</div>
                {f.equipos.map((e) => (
                  <div class="equipo" key={e.equipo_id}>
                    <span class="small verde">Ocupa un equipo de tu licencia {e.producto}</span>
                    <Boton tipo="sm danger" onClick={() => liberar(e)}>Liberar el equipo de la licencia</Boton>
                  </div>
                ))}
              </div>
              <div class="acciones">
                {f.dispositivo.tipo !== "navegador" && editando !== f.dispositivo.dispositivo_id &&
                  <Boton tipo="sm ghost" onClick={() => { setNombre(f.dispositivo!.nombre); setEditando(f.dispositivo!.dispositivo_id); }}>Renombrar</Boton>}
                {!f.dispositivo.actual && <Boton tipo="sm" onClick={() => cerrar(f.dispositivo!)}>Cerrar sesión ahí</Boton>}
              </div>
            </li>
          ) : f.revocado ? (
            <li class="item" key={"rev-" + f.equipos[0].dispositivo_id}>
              <span class="ico" aria-hidden="true">🖥</span>
              <div class="crece">
                <div class="fila"><h3>{f.equipos[0].nombre || "PC"}</h3>
                  <span class="pill">Revocado</span></div>
                <div class="small muted">Ya no tiene sesión con tu cuenta
                  {f.equipos[0].ultimo_uso ? " · usado " + hace(f.equipos[0].ultimo_uso) : ""}</div>
                {f.equipos.map((e) => (
                  <div class="equipo" key={e.equipo_id}>
                    <span class="small">Sigue ocupando un equipo de tu licencia {e.producto}</span>
                    <Boton tipo="sm danger" onClick={() => liberar(e)}>Liberar el equipo de la licencia</Boton>
                  </div>
                ))}
              </div>
            </li>
          ) : (
            <li class="item" key={f.equipos[0].equipo_id}>
              <span class="ico" aria-hidden="true">🖥</span>
              <div class="crece">
                <h3>{f.equipos[0].nombre || "Equipo sin cuenta"}</h3>
                <div class="small muted">Equipo sin cuenta · {f.equipos[0].producto}
                  {f.equipos[0].ultimo_uso ? " · usado " + hace(f.equipos[0].ultimo_uso) : ""}</div>
              </div>
              <div class="acciones"><Boton tipo="sm danger" onClick={() => liberar(f.equipos[0])}>Liberar</Boton></div>
            </li>
          ))}
        </ul>
      )}
      <div class="mt16"><Aviso>«Liberar» deja ese hueco de la licencia libre para otro PC (3 veces cada 30 días; más,
        por soporte). Sirve aunque el PC ya no exista o lo hayas formateado. Cerrar la sesión no lo libera.</Aviso></div>
    </>
  );
}

// ---------------------------------------------------------------- Seguridad
function Seguridad(p: { perfil: any }) {
  const { ruta } = useRuta();
  const [eventos, setEventos] = useState<any[] | null>(null);
  const [abierto, setAbierto] = useState<"" | "clave" | "correo">("");
  const [valor, setValor] = useState("");
  const [aviso, setAviso] = useState(ruta.q.get("hecho") === "contrasena" ? "Contraseña cambiada." : "");
  useEffect(() => {
    api.cuenta("eventos", { limite: 20 }).then((r) => setEventos(r.eventos)).catch(() => setEventos([]));
  }, []);
  const guardar = async (e: Event) => {
    e.preventDefault();
    try {
      if (abierto === "clave") {
        if (valor.length < 10) return setAviso("La contraseña es demasiado corta: al menos 10 caracteres.");
        await api.updateUser({ password: valor });
        setAviso("Contraseña cambiada.");
      } else {
        await api.updateUser({ email: valor.trim() });
        setAviso("Te hemos mandado un enlace a las dos direcciones para confirmar el cambio.");
      }
      setAbierto("");
      setValor("");
    } catch (ex) {
      setAviso(mensaje(ex));
    }
  };
  const fila = (k: "clave" | "correo", titulo: string, texto: ComponentChildren, ico: string) => (
    <li class="item">
      <span class="ico" aria-hidden="true">{ico}</span>
      <div class="crece"><h3>{titulo}</h3><div class="small muted">{texto}</div>
        {abierto === k && (
          <form class="fila mt12" onSubmit={guardar}>
            <label class="oculto" for={"nuevo-" + k}>{k === "clave" ? "Contraseña nueva" : "Correo nuevo"}</label>
            <input id={"nuevo-" + k} class="input-sm crece" type={k === "clave" ? "password" : "email"} autoFocus
              autoComplete={k === "clave" ? "new-password" : "email"} value={valor}
              onInput={(e) => setValor((e.target as HTMLInputElement).value)} />
            <Boton type="submit" tipo="sm primary">Guardar</Boton>
            <Boton tipo="sm ghost" onClick={() => setAbierto("")}>Cancelar</Boton>
          </form>
        )}</div>
      {abierto !== k && <Boton tipo="sm" onClick={() => { setValor(""); setAbierto(k); }}>Cambiar</Boton>}
    </li>
  );
  return (
    <>
      <Cabeza titulo="Seguridad" />
      {aviso && <div class="mb12"><Aviso>{aviso}</Aviso></div>}
      <ul class="panel lista">
        {fila("correo", "Correo", <>{p.perfil.email} · <span class="verde">confirmado</span></>, "@")}
        {fila("clave", "Contraseña", "Mejor una frase larga que recuerdes.", "🔑")}
        <li class="item"><span class="ico" aria-hidden="true">②</span>
          <div class="crece"><h3>Verificación en dos pasos</h3><div class="small muted">Con una app de códigos
            (Google Authenticator, Authy, 1Password…)</div></div><span class="pill">Llegará pronto</span></li>
      </ul>
      <section class="panel mt20" aria-labelledby="actividad">
        <div class="ph"><h3 id="actividad">Actividad reciente</h3><span class="small muted derecha">Últimos 90 días</span></div>
        {!eventos ? <p class="muted pb">Cargando…</p> : eventos.length === 0 ? <p class="muted pb">Nada todavía.</p> : (
          <ul class="lista">{eventos.map((e, i) => (
            <li class="item small" key={i}><span class="crece">{EVENTOS[e.tipo] || e.tipo}
              {e.detalle?.nombre ? ` · ${e.detalle.nombre}` : ""}</span>
              <span class="muted">{new Date(e.cuando).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" })}</span></li>
          ))}</ul>
        )}
      </section>
      <p class="small muted mt12">Nunca guardamos tu IP en claro ni te pedimos la contraseña por correo.</p>
    </>
  );
}

// ---------------------------------------------------------------- Privacidad y datos
function Privacidad(p: { perfil: any; cambiar: (x: any) => void }) {
  const [aviso, setAviso] = useState("");
  const [baja, setBaja] = useState(false);
  const [escrito, setEscrito] = useState("");
  const avisos = p.perfil.preferencias?.avisos_seguridad !== false;

  const toggle = async () => {
    try {
      const r = await api.cuenta("perfil_guardar", { datos: { preferencias: { ...(p.perfil.preferencias || {}), avisos_seguridad: !avisos } } });
      p.cambiar(r.perfil);
    } catch (ex) {
      setAviso(mensaje(ex));
    }
  };
  const descargar = async () => {
    try {
      const r = await api.cuenta("exportar");
      const blob = new Blob([JSON.stringify(r.datos, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "mis-datos-phootflow.json";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (ex) {
      setAviso(mensaje(ex));
    }
  };
  const pedirBaja = async () => {
    try {
      await api.cuenta("baja_pedir");
      setAviso("Has pedido la baja. Puedes cancelarla entrando antes de que termine el plazo.");
    } catch (ex) {
      setAviso(mensaje(ex));
    }
    setBaja(false);
  };
  const plazo = BAJA_DIAS ? `durante ${BAJA_DIAS} días` : "un tiempo";
  return (
    <>
      <Cabeza titulo="Privacidad y datos" />
      {aviso && <div class="mb12"><Aviso>{aviso}</Aviso></div>}
      <ul class="panel lista">
        <li class="item"><div class="crece"><h3>Perfil público</h3><div class="small muted">Lo que ven las personas con
          las que compartes: {(p.perfil.publico || []).length ? (p.perfil.publico as string[]).map((k) => PUBLICO[k] || k).join(", ") : "nada"}.</div></div>
          <Enlace to="/perfil" class="btn sm ghost">Elegir qué se ve</Enlace></li>
        <li class="item"><div class="crece"><h3 id="avisos-t">Avisos de seguridad por correo</h3><div class="small muted">Nuevo
          dispositivo, contraseña cambiada</div></div>
          <button type="button" role="switch" aria-checked={avisos} aria-labelledby="avisos-t"
            class={"switch" + (avisos ? " on" : "")} onClick={toggle} /></li>
        <li class="item"><div class="crece"><h3>Descargar mis datos</h3><div class="small muted">Perfil, dispositivos y
          actividad en un archivo.</div></div><Boton tipo="sm" onClick={descargar}>Descargar</Boton></li>
      </ul>
      <section class="panel mt20 peligro pb" aria-labelledby="baja-t">
        <h3 id="baja-t" class="rojo">Dar de baja la cuenta</h3>
        <p class="small muted mt8">Tu cuenta queda en pausa {plazo} y luego se borra. En ese tiempo puedes volver atrás
          entrando. <b class="fuerte">Tus licencias siguen funcionando con su clave</b>, y lo que compartiste con otros
          se queda con ellos sin tu nombre.</p>
        {!baja ? (
          <div class="fila mt16"><Boton tipo="danger" onClick={() => setBaja(true)}>Dar de baja…</Boton>
            <span class="small muted">Te pediremos escribir tu correo.</span></div>
        ) : (
          <form class="mt16" onSubmit={(e) => { e.preventDefault(); pedirBaja(); }}>
            <Campo id="baja-correo" etiqueta={`Escribe ${p.perfil.email} para confirmar`} tipo="email" valor={escrito}
              set={setEscrito} foco />
            <div class="fila mt12">
              <Boton type="submit" tipo="danger" disabled={escrito.trim().toLowerCase() !== p.perfil.email.toLowerCase()}>Pedir la baja</Boton>
              <Boton tipo="ghost" onClick={() => setBaja(false)}>Cancelar</Boton>
            </div>
          </form>
        )}
      </section>
    </>
  );
}

const PUBLICO: Record<string, string> = { nombre_publico: "nombre profesional", foto: "foto", descripcion: "sobre ti",
  pais: "país", contacto: "contacto" };
