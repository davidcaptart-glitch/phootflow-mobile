/** Registro, confirmar el correo, entrar, recuperar, nueva contraseña y «Permitir» al programa. */
import { useEffect, useRef, useState } from "preact/hooks";
import { api, Aviso, Boton, Campo, Enlace, Marco, Tarjeta, TURNSTILE_SITE, useRuta } from "../app";
import { alPropioPC, ApiError, mensaje, typoHint } from "../api";
import { invitacionPendiente } from "./founder";

const ORIGEN = () => location.origin;

export function Acceso(p: { vuelta: { type: string; error?: string } | null }) {
  const { ruta } = useRuta();
  switch (ruta.path) {
    case "/registro": return <Registro />;
    case "/confirmar": return <Confirmar />;
    case "/confirmado": return <Confirmado />;
    case "/enlace-caducado": return <Caducado />;
    case "/entrar": return <Entrar />;
    case "/recuperar": return <Recuperar />;
    case "/nueva-contrasena": return <NuevaContrasena />;
    case "/oauth/consent": return <Permitir />;
  }
  return null;
}

function Pie(p: { pregunta: string; to: string; texto: string }) {
  return <><span class="muted solo-ancho">{p.pregunta}</span><Enlace to={p.to} class="btn sm ghost">{p.texto}</Enlace></>;
}

/** CAPTCHA: Cloudflare Turnstile. Sin clave pública (pruebas), un hueco y un testigo de relleno que el servidor de verdad
 *  rechaza. Cada testigo vale una vez: tras cada envío se pide otro con `usado()`. */
const TURNSTILE_JS = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let cargando: Promise<any> | null = null;
function turnstile(): Promise<any> {
  if (!cargando) cargando = new Promise((ok, mal) => {
    const s = document.createElement("script");
    s.src = TURNSTILE_JS;
    s.async = true;
    s.onload = () => { const t = (window as any).turnstile; t ? ok(t) : mal(new Error("turnstile")); };
    s.onerror = () => { cargando = null; s.remove(); mal(new Error("turnstile")); };
    document.head.appendChild(s);
  });
  return cargando;
}

const ESPERA = "Estamos comprobando que no eres un robot. Espera un momento y vuelve a pulsar.";

function useCaptcha() {
  const [token, setToken] = useState(TURNSTILE_SITE ? "" : "hueco");
  const [vez, setVez] = useState(0);
  return { token, setToken, vez, usado: () => { if (TURNSTILE_SITE) { setToken(""); setVez((v) => v + 1); } } };
}

function Captcha(p: { c: ReturnType<typeof useCaptcha>; discreto?: boolean }) {
  const sitio = useRef<HTMLDivElement>(null);
  const id = useRef<string | null>(null);
  const [fallo, setFallo] = useState(false);
  useEffect(() => {
    if (!TURNSTILE_SITE) return;
    let vivo = true;
    turnstile().then((t) => {
      if (!vivo || !sitio.current) return;
      id.current = t.render(sitio.current, {
        sitekey: TURNSTILE_SITE, language: "es", theme: "dark", size: "flexible",
        appearance: p.discreto ? "interaction-only" : "always",
        callback: (k: string) => { setFallo(false); p.c.setToken(k); },
        "expired-callback": () => p.c.setToken(""),
        "error-callback": () => { p.c.setToken(""); setFallo(true); },
      });
    }).catch(() => vivo && setFallo(true));
    return () => {
      vivo = false;
      if (id.current) (window as any).turnstile?.remove(id.current);
      id.current = null;
    };
  }, []);
  useEffect(() => {
    if (p.c.vez && id.current) (window as any).turnstile?.reset(id.current);
  }, [p.c.vez]);
  if (!TURNSTILE_SITE) return p.discreto ? null
    : <div class="captcha" aria-label="Comprobación de que no eres un robot">Comprobación de que no eres un robot</div>;
  return <div class="mt12">
    <div ref={sitio} />
    {fallo && <Aviso tipo="err">No se ha podido cargar la comprobación de que no eres un robot. Recarga la página; si
      tienes un bloqueador de anuncios, desactívalo aquí.</Aviso>}
  </div>;
}

// ---------------------------------------------------------------- registro
function Registro() {
  const { ir } = useRuta();
  const [correo, setCorreo] = useState("");
  const [clave, setClave] = useState("");
  const [acepto, setAcepto] = useState(false);
  const c = useCaptcha();
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const pista = typoHint(correo);

  const crear = async (e: Event) => {
    e.preventDefault();
    setError("");
    if (clave.length < 10) return setError("La contraseña es demasiado corta: al menos 10 caracteres.");
    if (!acepto) return setError("Para crear la cuenta hay que aceptar las condiciones y la política de privacidad.");
    if (!c.token) return setError(ESPERA);
    setOcupado(true);
    try {
      await api.signUp(correo.trim(), clave, c.token, ORIGEN() + "/confirmado");
      ir("/confirmar?correo=" + encodeURIComponent(correo.trim()));
    } catch (ex) {
      setError(mensaje(ex));
    } finally {
      c.usado();
      setOcupado(false);
    }
  };

  const enlace = async () => {
    if (!correo.includes("@")) return setError("Escribe tu correo y te mandamos el enlace.");
    if (!c.token) return setError(ESPERA);
    setOcupado(true);
    try {
      await api.magicLink(correo.trim(), ORIGEN() + "/", c.token);
      ir("/confirmar?correo=" + encodeURIComponent(correo.trim()) + "&enlace=1");
    } catch (ex) {
      setError(mensaje(ex));
    } finally {
      c.usado();
      setOcupado(false);
    }
  };

  return (
    <Marco cabecera={<Pie pregunta="¿Ya tienes cuenta?" to="/entrar" texto="Entrar" />}>
      <Tarjeta>
        <h1>Crea tu cuenta PhootFlow</h1>
        <p class="muted mt8">Para compartir con tus clientes, trabajar en equipo y entrar en el programa sin clave. Tu
          licencia sigue funcionando con o sin cuenta.</p>
        <form onSubmit={crear} noValidate>
          <Campo id="correo" etiqueta="Correo" tipo="email" auto="email" valor={correo} set={setCorreo} requerido foco
            pista={pista ? `¿Querías decir ${correo.split("@")[0]}@${pista}?` : undefined} />
          <Campo id="clave" etiqueta="Contraseña" tipo="password" auto="new-password" valor={clave} set={setClave}
            requerido pista="Mínimo 10 caracteres. Mejor una frase que recuerdes." />
          <Captcha c={c} />
          <label class="check">
            <input type="checkbox" checked={acepto} onChange={(e) => setAcepto((e.target as HTMLInputElement).checked)} />
            <span>Acepto las <a class="link" href="https://phootflow.com/condiciones" target="_blank" rel="noopener">condiciones</a> y
              la <a class="link" href="https://phootflow.com/privacidad" target="_blank" rel="noopener">política de privacidad</a>.</span>
          </label>
          {error && <div class="mt12"><Aviso tipo="err">{error}</Aviso></div>}
          <Boton type="submit" tipo="primary block mt20" ocupado={ocupado}>Crear cuenta</Boton>
        </form>
        <div class="sep">o</div>
        <Boton tipo="block" onClick={enlace} ocupado={ocupado}>Enviarme un enlace para entrar sin contraseña</Boton>
      </Tarjeta>
    </Marco>
  );
}

// ---------------------------------------------------------------- confirmar
function Confirmar() {
  const { ruta } = useRuta();
  const correo = ruta.q.get("correo") || "";
  const [espera, setEspera] = useState(60);
  const [aviso, setAviso] = useState("");
  const c = useCaptcha();
  useEffect(() => {
    const t = setInterval(() => setEspera((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  const otro = async () => {
    if (!c.token) return setAviso(ESPERA);
    try {
      await (ruta.q.get("enlace") ? api.magicLink(correo, ORIGEN() + "/", c.token) : api.resend(correo, c.token));
      setAviso("Te hemos mandado otro.");
      setEspera(60);
    } catch (ex) {
      setAviso(mensaje(ex));
    } finally {
      c.usado();
    }
  };
  return (
    <Marco>
      <Tarjeta>
        <div class="icono-grande" aria-hidden="true">✉</div>
        <h1 class="mt16">Revisa tu correo</h1>
        <p class="muted mt8">Te hemos enviado un enlace a <b class="fuerte">{correo || "tu correo"}</b>. Ábrelo para
          terminar. Puedes abrirlo en el móvil: no hace falta que sea este navegador.</p>
        <div class="mt20"><Aviso>¿No llega? Mira en spam o en «Promociones». Tarda menos de un minuto.</Aviso></div>
        <Captcha c={c} discreto />
        <div class="fila mt20">
          <Boton onClick={otro} disabled={espera > 0 || !correo}>Enviarme otro</Boton>
          <span class="small muted" aria-live="polite">{aviso || (espera > 0 ? `Podrás pedir otro en ${espera} s` : "")}</span>
        </div>
        <p class="small muted mt20">¿Está mal el correo? <Enlace to="/registro" class="link">Vuelve a empezar</Enlace>. Si
          no se confirma en 7 días, el registro se borra solo.</p>
      </Tarjeta>
    </Marco>
  );
}

function Confirmado() {
  return (
    <Marco>
      <Tarjeta>
        <span class="pill ok"><span class="dot" />Correo confirmado</span>
        <h1 class="mt12">¡Listo! Tu cuenta está activa</h1>
        <p class="muted mt8">Ya puedes entrar en PhootFlow con tu cuenta desde Ajustes › Cuenta y licencia.</p>
        {invitacionPendiente()
          ? <Enlace to="/founder" class="btn primary block mt20">Seguir con tu invitación founder</Enlace>
          : <Enlace to="/" class="btn primary block mt20">Ir a Mi cuenta</Enlace>}
      </Tarjeta>
    </Marco>
  );
}

function Caducado() {
  const [correo, setCorreo] = useState("");
  const [hecho, setHecho] = useState("");
  const c = useCaptcha();
  const otro = async (e: Event) => {
    e.preventDefault();
    if (!c.token) return setHecho(ESPERA);
    try {
      await api.resend(correo.trim(), c.token);
      setHecho("Si hay un registro pendiente con ese correo, te llegará un enlace nuevo.");
    } catch (ex) {
      setHecho(mensaje(ex));
    } finally {
      c.usado();
    }
  };
  return (
    <Marco>
      <Tarjeta>
        <span class="pill warn"><span class="dot" />Enlace caducado</span>
        <h1 class="mt12">Este enlace ya no sirve</h1>
        <p class="muted mt8">Caducó o ya se usó. Te enviamos uno nuevo y el anterior deja de valer.</p>
        <form onSubmit={otro}>
          <Campo id="correo" etiqueta="Correo" tipo="email" auto="email" valor={correo} set={setCorreo} requerido />
          <Captcha c={c} discreto />
          <Boton type="submit" tipo="primary block mt20">Enviarme otro enlace</Boton>
        </form>
        {hecho && <div class="mt12"><Aviso tipo="ok">{hecho}</Aviso></div>}
        <p class="small muted mt20">¿Ya lo habías abierto? <Enlace to="/entrar" class="link">Entra</Enlace>.</p>
      </Tarjeta>
    </Marco>
  );
}

// ---------------------------------------------------------------- entrar y recuperar
function Entrar() {
  const { ruta, ir } = useRuta();
  const sigue = ruta.q.get("sigue") || "/";
  const [correo, setCorreo] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState("");
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const c = useCaptcha();

  const entrar = async (e: Event) => {
    e.preventDefault();
    setError("");
    if (!c.token) return setError(ESPERA);
    setOcupado(true);
    try {
      await api.signIn(correo.trim(), clave, c.token);
      ir(sigue.startsWith("/") && !sigue.startsWith("//") ? sigue : "/", true);
    } catch (ex) {
      setError(mensaje(ex));
    } finally {
      c.usado();
      setOcupado(false);
    }
  };
  const enlace = async () => {
    if (!correo.includes("@")) return setError("Escribe tu correo y te mandamos el enlace.");
    if (!c.token) return setError(ESPERA);
    try {
      await api.magicLink(correo.trim(), ORIGEN() + sigue, c.token);
      setNota("Si hay una cuenta con ese correo, te llegará un enlace para entrar.");
    } catch (ex) {
      setError(mensaje(ex));
    } finally {
      c.usado();
    }
  };
  return (
    <Marco cabecera={<Pie pregunta="¿No tienes cuenta?" to="/registro" texto="Crear cuenta" />}>
      <Tarjeta>
        <h1>Entrar</h1>
        {sigue.startsWith("/oauth/") && <p class="muted mt8">Entra para dar acceso a PhootFlow.</p>}
        <form onSubmit={entrar} noValidate>
          <Campo id="correo" etiqueta="Correo" tipo="email" auto="email" valor={correo} set={setCorreo} requerido foco
            error={!!error} />
          <Campo id="clave" etiqueta="Contraseña" tipo="password" auto="current-password" valor={clave} set={setClave}
            requerido error={!!error} />
          {error && <div class="mt8"><Aviso tipo="err">{error}</Aviso></div>}
          <div class="fila mt8"><Enlace to="/recuperar" class="small link derecha">¿Olvidaste la contraseña?</Enlace></div>
          <Captcha c={c} discreto />
          <Boton type="submit" tipo="primary block mt20" ocupado={ocupado}>Entrar</Boton>
        </form>
        <div class="sep">o</div>
        <Boton tipo="block" onClick={enlace}>Enviarme un enlace para entrar</Boton>
        {nota && <div class="mt12"><Aviso tipo="ok">{nota}</Aviso></div>}
      </Tarjeta>
    </Marco>
  );
}

function Recuperar() {
  const [correo, setCorreo] = useState("");
  const [hecho, setHecho] = useState("");
  const [error, setError] = useState("");
  const c = useCaptcha();
  const enviar = async (e: Event) => {
    e.preventDefault();
    setError("");
    if (!c.token) return setError(ESPERA);
    try {
      await api.recover(correo.trim(), ORIGEN() + "/nueva-contrasena", c.token);
      setHecho("Si hay una cuenta con ese correo, te llegará el enlace.");
    } catch (ex) {
      setError(mensaje(ex));
    } finally {
      c.usado();
    }
  };
  return (
    <Marco cabecera={<Pie pregunta="¿Te acuerdas?" to="/entrar" texto="Entrar" />}>
      <Tarjeta>
        <h1>Recuperar la contraseña</h1>
        <p class="muted mt8">Escribe tu correo y te mandamos un enlace para poner una nueva.</p>
        <form onSubmit={enviar}>
          <Campo id="correo" etiqueta="Correo" tipo="email" auto="email" valor={correo} set={setCorreo} requerido foco />
          <Captcha c={c} discreto />
          <Boton type="submit" tipo="primary block mt20">Enviar enlace</Boton>
        </form>
        {hecho && <div class="mt20"><Aviso tipo="ok">{hecho}</Aviso></div>}
        {error && <div class="mt20"><Aviso tipo="err">{error}</Aviso></div>}
      </Tarjeta>
    </Marco>
  );
}

function NuevaContrasena() {
  const { ir } = useRuta();
  const [clave, setClave] = useState("");
  const [todos, setTodos] = useState(true);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  if (!api.session()) {
    return <Marco><Tarjeta><h1>Este enlace ya no sirve</h1><p class="muted mt8">Pide otro en
      <Enlace to="/recuperar" class="link"> Recuperar la contraseña</Enlace>.</p></Tarjeta></Marco>;
  }
  const guardar = async (e: Event) => {
    e.preventDefault();
    setError("");
    if (clave.length < 10) return setError("La contraseña es demasiado corta: al menos 10 caracteres.");
    setOcupado(true);
    try {
      await api.updateUser({ password: clave });
      if (todos) await api.cuenta("cerrar_otras");
      ir("/seguridad?hecho=contrasena", true);
    } catch (ex) {
      setError(mensaje(ex));
    } finally {
      setOcupado(false);
    }
  };
  return (
    <Marco>
      <Tarjeta>
        <h1>Pon una contraseña nueva</h1>
        <form onSubmit={guardar}>
          <Campo id="clave" etiqueta="Nueva contraseña" tipo="password" auto="new-password" valor={clave} set={setClave}
            requerido foco pista="Mínimo 10 caracteres." />
          <label class="check">
            <input type="checkbox" checked={todos} onChange={(e) => setTodos((e.target as HTMLInputElement).checked)} />
            <span>Cerrar la sesión en todos mis dispositivos (recomendado)</span>
          </label>
          {error && <div class="mt12"><Aviso tipo="err">{error}</Aviso></div>}
          <Boton type="submit" tipo="primary block mt16" ocupado={ocupado}>Guardar</Boton>
        </form>
      </Tarjeta>
    </Marco>
  );
}

// ---------------------------------------------------------------- «PhootFlow para Windows quiere entrar en tu cuenta»
function Permitir() {
  const { ruta, ir } = useRuta();
  const id = ruta.q.get("authorization_id") || "";
  const [info, setInfo] = useState<any>(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [hecho, setHecho] = useState(false);

  useEffect(() => {
    if (!api.session()) {
      ir("/entrar?sigue=" + encodeURIComponent(location.pathname + location.search), true);
      return;
    }
    api.authorization(id).then((r: any) => {
      if (r?.redirect_url) volver(r.redirect_url);        // ya lo permitió otra vez: el servidor no vuelve a preguntar
      else setInfo(r);
    }).catch((ex) => {
      if (ex instanceof ApiError && ex.status === 401) ir("/entrar?sigue=" + encodeURIComponent(location.pathname + location.search), true);
      else setError(ex instanceof ApiError && (ex.status === 404 || ex.code === "validation_failed") ? "Esta petición ya no vale. Vuelve a intentarlo desde PhootFlow." : mensaje(ex));
    });
  }, [id]);

  const volver = (url: string, si = true) => {
    if (!alPropioPC(url)) return setError(mensaje(new ApiError(400, "peticion")));
    setHecho(si);
    location.assign(url);
  };

  const decidir = async (si: boolean) => {
    setOcupado(true);
    try {
      volver((await api.consent(id, si)).redirect_url, si);
    } catch (ex) {
      setError(ex instanceof ApiError && ex.code === "validation_failed"
        ? "Esta petición ya no vale. Vuelve a intentarlo desde PhootFlow." : mensaje(ex));
      setOcupado(false);
    }
  };

  const otra = async () => {
    await api.signOut();
    ir("/entrar?sigue=" + encodeURIComponent(location.pathname + location.search));
  };

  const app = info?.client?.name || "PhootFlow";
  return (
    <Marco>
      <Tarjeta>
        {error ? <><h1>No se ha podido</h1><div class="mt12"><Aviso tipo="err">{error}</Aviso></div></> : hecho ? (
          <><span class="pill ok"><span class="dot" />Hecho</span><h1 class="mt12">Vuelve a PhootFlow</h1>
            <p class="muted mt8">Ya puedes cerrar esta pestaña.</p></>
        ) : !info ? (
          <p class="muted" aria-live="polite">Cargando…</p>
        ) : (
          <>
            <div class="fila"><img src="/logo.png" alt="" width={40} height={40} /><span class="muted" aria-hidden="true">⟶</span>
              <span class="av" aria-hidden="true">{(info.user?.email || "?")[0].toUpperCase()}</span></div>
            <h1 class="mt20 h1-sm">{app} quiere entrar en tu cuenta</h1>
            <p class="muted mt12">Entrarás como <b class="fuerte">{info.user?.email}</b>.</p>
            <div class="mt16"><Aviso>Podrá ver tu perfil y tus licencias, y aparecerá en «Dispositivos». Puedes quitarle el
              acceso cuando quieras.</Aviso></div>
            <div class="fila mt24">
              <Boton tipo="ghost crece" onClick={() => decidir(false)} ocupado={ocupado}>No, gracias</Boton>
              <Boton tipo="primary crece" onClick={() => decidir(true)} ocupado={ocupado} autoFocus>Permitir</Boton>
            </div>
            <p class="small muted mt16">¿No eres tú? <button type="button" class="link sin-boton" onClick={otra}>Entrar con otra cuenta</button></p>
          </>
        )}
      </Tarjeta>
    </Marco>
  );
}
