/**
 * Founder (D-272): la página a la que lleva el correo de invitación (`/founder?t=<token>`) y el bloque «Founder» de
 * Mi cuenta. El contrato es de licencias-web (docs/licencias_web.md §8.3 bis, migración 011): `tienda founder {token}`
 * con la sesión de la cuenta → {licencia, ya, hasta, nombres}; errores invitacion_no_valida, caducada, usada,
 * retirada, otro_correo, correo_sin_verificar, cuenta_inactiva. La invitación solo la acepta una cuenta con ese correo
 * verificado, vale 14 días y se usa una vez. Con sesión, antes de aceptar se consulta sin aceptar
 * (`{token, ver: true}`, 014: estado, ya, nombres, hasta, caduca y correo tuyo | otro | sin_verificar, nunca el correo
 * invitado) y se enseña qué incluye y hasta cuándo; si la consulta no está (014 sin aplicar), se acepta a ciegas.
 *
 * El token no se queda en la dirección: se guarda en este navegador (como mucho un día, para el registro y la
 * confirmación del correo) y se quita de la barra y del historial. Se borra al aceptar o si ya no sirve.
 */
import { useEffect, useState } from "preact/hooks";
import { api, Aviso, Boton, Enlace, Marco, Tarjeta, useRuta } from "../app";
import { ApiError, mensaje } from "../api";
import { lista } from "../tienda";

const CLAVE = "pf-founder-invitacion";
const DURA_MS = 24 * 3600 * 1000;
const FORMATO = /^[A-Za-z0-9_-]{40,60}$/;
// Como el correo de la invitación y el backoffice: el fin es el final del día en UTC («31 de diciembre de 2027»).
const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "long",
  year: "numeric", timeZone: "UTC" });

/** El token pendiente de este navegador, o null. */
export function invitacionPendiente(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) || "null");
    if (v && typeof v.t === "string" && FORMATO.test(v.t) && Date.now() < v.hasta) return v.t;
  } catch { /* nada */ }
  localStorage.removeItem(CLAVE);
  return null;
}
function guardar(t: string) {
  localStorage.setItem(CLAVE, JSON.stringify({ t, hasta: Date.now() + DURA_MS }));
}
function olvidar() {
  localStorage.removeItem(CLAVE);
}

type Hecha = { ya: boolean; hasta: string | null; nombres: string[] };
type Vista = { nombres: string[]; hasta: string | null; caduca: string | null };
type Fallo = { codigo: string; titulo: string; texto: string; pill: string; otra?: boolean; guardar?: boolean };

// Lo que ve la persona en cada caso. Nunca se dice el correo de la invitación ni de quién es la cuenta que la usó.
const FALLOS: Record<string, Omit<Fallo, "codigo">> = {
  caducada: { pill: "Caducada", titulo: "Esta invitación caducó",
    texto: "Las invitaciones valen 14 días. Pide a quien te invitó que te la vuelva a enviar: te llegará un enlace nuevo." },
  usada: { pill: "Ya usada", titulo: "Esta invitación ya se aceptó",
    texto: "Se aceptó con otra cuenta PhootFlow y solo vale una vez. Si fuiste tú, entra con esa cuenta: lo verás en Mi cuenta › Licencias." },
  retirada: { pill: "Retirada", titulo: "Esta invitación ya no está disponible",
    texto: "Quien te invitó la ha retirado. Si crees que es un error, escríbele." },
  invitacion_no_valida: { pill: "No vale", titulo: "Este enlace de invitación no vale",
    texto: "Comprueba que lo has abierto entero desde el correo. Si te enviaron otro después, solo vale el último." },
  otro_correo: { pill: "Otra cuenta", otra: true, guardar: true, titulo: "La invitación es para otro correo",
    texto: "Has entrado con una cuenta que no es la del correo donde recibiste la invitación. Sal y entra (o crea la cuenta) con ese correo." },
  correo_sin_verificar: { pill: "Falta confirmar", guardar: true, titulo: "Confirma tu correo primero",
    texto: "Tu cuenta aún no tiene el correo confirmado. Abre el enlace que te mandamos al crearla y vuelve aquí." },
  cuenta_inactiva: { pill: "Cuenta no activa", titulo: "Tu cuenta no está activa",
    texto: "Con la cuenta en baja o suspendida no se puede aceptar. Si has pedido la baja, cancélala en Privacidad y datos." },
};

function fallo(codigo: string): Fallo {
  return { codigo, ...(FALLOS[codigo] || FALLOS.invitacion_no_valida) };
}

export function Founder() {
  const { ruta, ir } = useRuta();
  const [token, setToken] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const [correo, setCorreo] = useState("");
  const [hecha, setHecha] = useState<Hecha | null>(null);
  const [error, setError] = useState<Fallo | null>(null);
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [vista, setVista] = useState<Vista | null>(null);
  const [mirando, setMirando] = useState(false);

  // Lo que pasa cuando la tienda dice que no: 401 = a entrar; los códigos de la invitación, su pantalla.
  const tratar = (ex: unknown) => {
    if (ex instanceof ApiError && ex.status === 401) {
      ir("/entrar?sigue=/founder", true);
    } else if (ex instanceof ApiError && FALLOS[ex.code]) {
      const f = fallo(ex.code);
      if (!f.guardar) olvidar();
      setError(f);
    } else {
      setAviso(mensaje(ex));
    }
  };

  // Ver la invitación sin aceptarla (014). Si no se puede (sin la 014, sin red), se sigue como antes: aceptar a ciegas.
  const consultar = async (t: string) => {
    setMirando(true);
    try {
      const r = await api.tienda("founder", { token: t, ver: true });
      const nombres = Array.isArray(r.nombres) ? r.nombres : [];
      if (r.estado === "aceptada" && r.ya) {
        olvidar();
        setHecha({ ya: true, hasta: r.hasta ?? null, nombres });
      } else if (r.correo === "otro") setError(fallo("otro_correo"));
      else if (r.correo === "sin_verificar") setError(fallo("correo_sin_verificar"));
      else setVista({ nombres, hasta: r.hasta ?? null, caduca: r.caduca ?? null });
    } catch (ex) {
      if (ex instanceof ApiError && (ex.status === 401 || FALLOS[ex.code])) tratar(ex);
    } finally {
      setMirando(false);
    }
  };

  useEffect(() => {
    const t = ruta.q.get("t");
    if (t !== null) {
      history.replaceState(null, "", "/founder");        // fuera de la barra, del historial y del Referer
      if (FORMATO.test(t)) guardar(t);
      else { olvidar(); setError(fallo("invitacion_no_valida")); }
    }
    const p = invitacionPendiente();
    setToken(p);
    if (p && api.session()) {
      api.cuenta("perfil").then((r) => setCorreo(r.perfil?.email || "")).catch(() => setCorreo(""));
      consultar(p);
    }
    setListo(true);
  }, []);

  const aceptar = async () => {
    if (!token) return;
    setOcupado(true);
    setAviso("");
    try {
      const r = await api.tienda("founder", { token });
      olvidar();
      setHecha({ ya: !!r.ya, hasta: r.hasta ?? null, nombres: Array.isArray(r.nombres) ? r.nombres : [] });
    } catch (ex) {
      tratar(ex);
    } finally {
      setOcupado(false);
    }
  };

  const otraCuenta = async () => {
    await api.signOut();
    ir("/entrar?sigue=/founder");
  };

  if (!listo || mirando) return <Marco><Tarjeta><p class="muted">Cargando…</p></Tarjeta></Marco>;

  // Aceptada (o ya lo estaba con esta cuenta)
  if (hecha) {
    return (
      <Marco>
        <Tarjeta>
          <span class="pill ok"><span class="dot" />Founder</span>
          <h1 class="mt12">{hecha.ya ? "Ya eras founder de PhootFlow" : "¡Bienvenido a PhootFlow como founder!"}</h1>
          <p class="muted mt8">{hecha.ya ? "Esta invitación ya la habías aceptado con esta cuenta." :
            "Ya lo tienes en tu cuenta. No hay que pagar nada ni poner ninguna tarjeta."}</p>
          <Incluye nombres={hecha.nombres} hasta={hecha.hasta} />
          <p class="small muted mt16">En PhootFlow, entra con tu cuenta desde Ajustes › Cuenta y licencia y lo tendrás
            en tus PCs.</p>
          <Enlace to="/licencias" class="btn primary block mt20">Ver mis licencias</Enlace>
        </Tarjeta>
      </Marco>
    );
  }

  // La invitación no sirve
  if (error) {
    return (
      <Marco>
        <Tarjeta>
          <span class={"pill " + (error.guardar ? "warn" : "")}><span class="dot" />{error.pill}</span>
          <h1 class="mt12">{error.titulo}</h1>
          <p class="muted mt8">{error.texto}</p>
          {error.otra ? (
            <>
              {correo && <p class="small muted mt12">Ahora estás con <b class="fuerte">{correo}</b>.</p>}
              <Boton tipo="primary block mt20" onClick={otraCuenta}>Entrar con otra cuenta</Boton>
            </>
          ) : error.codigo === "correo_sin_verificar" ? (
            <Boton tipo="primary block mt20" onClick={() => { setError(null); if (token) consultar(token); }}>Ya lo he confirmado</Boton>
          ) : error.codigo === "cuenta_inactiva" ? (
            <Enlace to="/privacidad" class="btn primary block mt20">Ir a Privacidad y datos</Enlace>
          ) : (
            <Enlace to="/" class="btn block mt20">Ir a Mi cuenta</Enlace>
          )}
        </Tarjeta>
      </Marco>
    );
  }

  // Sin invitación en este navegador
  if (!token) {
    return (
      <Marco>
        <Tarjeta>
          <div class="icono-grande" aria-hidden="true">✉</div>
          <h1 class="mt16">Abre la invitación desde tu correo</h1>
          <p class="muted mt8">No encontramos ninguna invitación founder en este navegador. Vuelve a abrir el enlace del
            correo «Te invitamos a PhootFlow como founder». Si lo abriste en otro navegador o en el móvil, sigue allí o
            ábrelo aquí otra vez.</p>
          <Enlace to="/" class="btn block mt20">Ir a Mi cuenta</Enlace>
        </Tarjeta>
      </Marco>
    );
  }

  // Con invitación: sin sesión, entrar o crear la cuenta; con sesión, aceptar
  const sesion = !!api.session();
  return (
    <Marco>
      <Tarjeta>
        <span class="pill ok"><span class="dot" />Invitación founder</span>
        <h1 class="mt12">Te invitamos a PhootFlow como founder</h1>
        <p class="muted mt8">Usarás PhootFlow gratis{vista ? "" : " con lo que te hayan preparado"}, sin precio ni
          tarjeta y sin los límites de la versión gratuita.{sesion && vista ? "" : " Al aceptarla verás qué incluye y hasta cuándo."}</p>
        {sesion && vista && <>
          <Incluye nombres={vista.nombres} hasta={vista.hasta} />
          {vista.caduca && <p class="small muted mt12">Puedes aceptarla hasta el {fecha(vista.caduca)}.</p>}
        </>}
        {sesion ? (
          <>
            <div class="mt20"><Aviso>Se aceptará con {correo ? <b class="fuerte">{correo}</b> : "tu cuenta"}.{vista
              ? " Es el correo de la invitación." : " Tiene que ser el mismo correo donde recibiste la invitación."}</Aviso></div>
            {aviso && <div class="mt12"><Aviso tipo="err">{aviso}</Aviso></div>}
            <Boton tipo="primary block mt20" onClick={aceptar} ocupado={ocupado}>Aceptar la invitación</Boton>
            <Boton tipo="block ghost mt8" onClick={otraCuenta}>No es mi cuenta: entrar con otra</Boton>
          </>
        ) : (
          <>
            <div class="mt20"><Aviso>Entra con tu cuenta PhootFlow del correo donde recibiste la invitación. Si aún no la
              tienes, créala con ese mismo correo.</Aviso></div>
            <Enlace to="/entrar?sigue=/founder" class="btn primary block mt20">Entrar</Enlace>
            <Enlace to="/registro" class="btn block mt8">Crear la cuenta</Enlace>
            <p class="small muted mt16">La invitación es solo para ti, vale 14 días y se usa una vez.</p>
          </>
        )}
      </Tarjeta>
    </Marco>
  );
}

/** Qué incluye y hasta cuándo. */
function Incluye(p: { nombres: string[]; hasta: string | null; desde?: string | null; pegado?: boolean }) {
  return (
    <dl class={"founder-dl" + (p.pegado ? "" : " mt20")}>
      <dt>Incluye</dt><dd>{p.nombres.length ? lista(p.nombres) : "Lo que te hayan preparado"}</dd>
      <dt>Hasta</dt><dd>{p.hasta ? `el ${fecha(p.hasta)}` : "Sin fecha de fin"}</dd>
      {p.desde && <><dt>Desde</dt><dd>el {fecha(p.desde)}</dd></>}
      <dt>Precio</dt><dd>Gratis, sin tarjeta</dd>
    </dl>
  );
}

/** Bloque «Founder» de Mi cuenta (arriba de Perfil): solo si la cuenta tiene un founder vivo. */
export function FounderBloque() {
  const [fs, setFs] = useState<{ hasta: string | null; nombres: string[]; desde: string | null }[]>([]);
  const { ir } = useRuta();
  const pendiente = invitacionPendiente();
  useEffect(() => {
    api.tienda("mis_licencias").then((r) => setFs((r.licencias || []).map((l: any) => l.founder).filter(Boolean)))
      .catch(() => setFs([]));
  }, []);
  if (!fs.length && !pendiente) return null;
  return (
    <>
      {pendiente && !fs.length && (
        <div class="mb12"><Aviso tipo="warn">Tienes una invitación founder sin aceptar.{" "}
          <a class="link" href="/founder" onClick={(e) => { e.preventDefault(); ir("/founder"); }}>Aceptarla ›</a></Aviso></div>
      )}
      {fs.map((f, i) => (
        <section class="panel founder mb12" aria-label="Founder" key={i}>
          <div class="ph"><span class="mi" aria-hidden="true" /><h3 class="crece">Eres founder de PhootFlow</h3>
            <span class="pill ok"><span class="dot" />Founder</span></div>
          <div class="pb"><Incluye nombres={f.nombres || []} hasta={f.hasta} desde={f.desde} pegado />
            <p class="small muted mt12">Lo ves también en <Enlace to="/licencias" class="link">Licencias</Enlace>. Si te
              lo cambian o lo retiran, aquí se actualiza.</p></div>
        </section>
      ))}
    </>
  );
}
