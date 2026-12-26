/**
 * Cliente de la cuenta PHOOTFLOW para la web (sin dependencias: `fetch`). Habla con Supabase Auth (GoTrue) y con
 * las funciones `cuenta` (IDENTITY) y `tienda` (LICENSING). En pruebas, con el servidor falso de PhootFlow
 * (`tests/fake_cuenta_web.py`), que imita las mismas rutas.
 *
 * La sesión vive en el almacenamiento del navegador (como hace supabase-js) y se renueva sola antes de caducar.
 * Nada de lo que devuelve un error lleva tokens ni datos del servidor: solo un código (`ApiError.code`).
 */

export type Session = { access_token: string; refresh_token: string; expires_at: number };
export type User = { id: string; email: string; email_confirmed_at: string | null; user_metadata?: Record<string, unknown> };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export class ApiError extends Error {
  /** Solo con el error `limite` de `liberar`: la fecha en que vuelve a haber liberaciones (validada, nada más). */
  proxima?: string;
  constructor(public status: number, public code: string) {
    super(code);
  }
}

const KEY = "pf-cuenta-sesion";
const MARGIN = 60;                       // s antes de caducar se renueva

export class Api {
  private refreshing: Promise<Session | null> | null = null;

  constructor(
    public base: string,
    private anon: string,
    private store: Store,
    private fetchFn: typeof fetch = (...a) => fetch(...a),
    private now: () => number = () => Date.now() / 1000,
  ) {
    this.base = base.replace(/\/+$/, "");
  }

  // ---- sesión guardada
  session(): Session | null {
    try {
      const s = JSON.parse(this.store.getItem(KEY) || "null");
      return s && typeof s.access_token === "string" && typeof s.refresh_token === "string" ? s : null;
    } catch {
      return null;
    }
  }

  private save(t: { access_token: string; refresh_token: string; expires_in?: number | string }): Session {
    const s = { access_token: t.access_token, refresh_token: t.refresh_token,
      expires_at: Math.floor(this.now()) + Number(t.expires_in || 3600) };
    this.store.setItem(KEY, JSON.stringify(s));
    return s;
  }

  forget(): void {
    this.store.removeItem(KEY);
  }

  /** Vuelta de un enlace de correo (`#access_token=…&type=signup|recovery|magiclink` o `#error_code=…`). */
  fromHash(hash: string): { type: string; error?: string } | null {
    const p = new URLSearchParams(hash.replace(/^#/, ""));
    if (p.get("error_code") || p.get("error")) return { type: "error", error: p.get("error_code") || p.get("error") || "" };
    const a = p.get("access_token"), r = p.get("refresh_token");
    if (!a || !r) return null;
    this.save({ access_token: a, refresh_token: r, expires_in: p.get("expires_in") || 3600 });
    return { type: p.get("type") || "magiclink" };
  }

  // ---- red
  private async call(path: string, opts: { method?: string; body?: unknown; token?: string | null } = {}) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.anon) headers.apikey = this.anon;
    if (opts.token) headers.Authorization = "Bearer " + opts.token;
    let r: Response;
    try {
      r = await this.fetchFn(this.base + path, { method: opts.method || "POST", headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body), redirect: "error" });
    } catch {
      throw new ApiError(0, "sin_conexion");
    }
    let data: any = null;
    const txt = await r.text().catch(() => "");
    try {
      data = txt ? JSON.parse(txt) : null;
    } catch {
      data = null;
    }
    if (!r.ok) {
      const code = String((data && (data.error_code || data.error)) || "servidor");
      const e = new ApiError(r.status, /^[a-z0-9_]{1,48}$/.test(code) ? code : "servidor");
      const p = data && data.proxima;
      if (typeof p === "string" && /^\d{4}-\d{2}-\d{2}/.test(p) && !isNaN(Date.parse(p))) e.proxima = p;
      throw e;
    }
    return data;
  }

  /** Un token de acceso vivo (renueva si hace falta). Sin sesión, ApiError 401. */
  async token(): Promise<string> {
    const s = this.session();
    if (!s) throw new ApiError(401, "sin_sesion");
    if (s.expires_at - MARGIN > this.now()) return s.access_token;
    const n = await this.refresh();
    if (!n) throw new ApiError(401, "sin_sesion");
    return n.access_token;
  }

  async refresh(): Promise<Session | null> {
    if (this.refreshing) return this.refreshing;
    const s = this.session();
    if (!s) return null;
    this.refreshing = (async () => {
      try {
        const t = await this.call("/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: s.refresh_token } });
        return this.save(t);
      } catch (e) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500) this.forget();   // la sesión ya no vale
        if (e instanceof ApiError && e.status === 0) throw e;
        return null;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  /** Con sesión; si el servidor dice 401, renueva una vez y repite. */
  private async authed(path: string, opts: { method?: string; body?: unknown } = {}) {
    try {
      return await this.call(path, { ...opts, token: await this.token() });
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) throw e;
      const n = await this.refresh();
      if (!n) throw new ApiError(401, "sin_sesion");
      return this.call(path, { ...opts, token: n.access_token });
    }
  }

  /** Lo que acaba en un correo: si el servidor falla, lo que ha fallado es enviarlo, y se dice. */
  private async conCorreo(path: string, opts: { body: unknown }) {
    try {
      return await this.call(path, opts);
    } catch (e) {
      if (e instanceof ApiError && e.status >= 500) throw new ApiError(e.status, "correo_no_enviado");
      throw e;
    }
  }

  // ---- Auth
  signUp(email: string, password: string, captcha: string, redirect: string) {
    return this.conCorreo("/auth/v1/signup?redirect_to=" + encodeURIComponent(redirect), {
      body: { email, password, gotrue_meta_security: { captcha_token: captcha },
        data: { condiciones: { aceptadas: new Date(this.now() * 1000).toISOString() } } } });
  }

  /* Con el CAPTCHA activado, Supabase lo pide en todo esto, no solo en el registro. */
  async signIn(email: string, password: string, captcha: string): Promise<Session> {
    return this.save(await this.call("/auth/v1/token?grant_type=password", {
      body: { email, password, gotrue_meta_security: { captcha_token: captcha } } }));
  }

  magicLink(email: string, redirect: string, captcha: string) {
    return this.conCorreo("/auth/v1/otp", { body: { email, create_user: false, redirect_to: redirect,
      gotrue_meta_security: { captcha_token: captcha } } });
  }

  recover(email: string, redirect: string, captcha: string) {
    return this.conCorreo("/auth/v1/recover?redirect_to=" + encodeURIComponent(redirect), {
      body: { email, gotrue_meta_security: { captcha_token: captcha } } });
  }

  resend(email: string, captcha: string) {
    return this.conCorreo("/auth/v1/resend", { body: { type: "signup", email, gotrue_meta_security: { captcha_token: captcha } } });
  }

  user(): Promise<User> {
    return this.authed("/auth/v1/user", { method: "GET" });
  }

  updateUser(fields: { password?: string; email?: string }): Promise<User> {
    return this.authed("/auth/v1/user", { method: "PUT", body: fields });
  }

  async signOut(scope: "local" | "global" = "local"): Promise<void> {
    try {
      await this.call("/auth/v1/logout?scope=" + scope, { token: this.session()?.access_token, body: {} });
    } catch {
      /* se sale aquí igual */
    }
    this.forget();
  }

  // ---- servidor OAuth (el programa pide entrar: /oauth/consent?authorization_id=…)
  authorization(id: string) {
    return this.authed("/auth/v1/oauth/authorizations/" + encodeURIComponent(id), { method: "GET" });
  }

  consent(id: string, approve: boolean): Promise<{ redirect_url: string }> {
    return this.authed("/auth/v1/oauth/authorizations/" + encodeURIComponent(id) + "/consent",
      { body: { action: approve ? "approve" : "deny" } });
  }

  // ---- funciones
  cuenta(accion: string, campos: Record<string, unknown> = {}): Promise<any> {
    return this.authed("/functions/v1/cuenta", { body: { accion, ...campos } });
  }

  tienda(accion: string, campos: Record<string, unknown> = {}): Promise<any> {
    return this.authed("/functions/v1/tienda", { body: { accion, ...campos } });
  }

  /** `tienda` sin sesión: `precios` (la tarifa) y `presupuesto` (el total lo calcula el servidor; D-274). */
  tiendaPublica(accion: "precios" | "presupuesto", campos: Record<string, unknown> = {}): Promise<any> {
    return this.call("/functions/v1/tienda", { body: { accion, ...campos } });
  }
}

// ---------------------------------------------------------------- lógica sin pantalla (probada en tests/cuenta.test.ts)

const DOMINIOS = ["gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "yahoo.es", "icloud.com", "hotmail.es",
  "live.com", "protonmail.com"];

/** «¿Querías decir gmail.com?» para un dominio a una letra de uno conocido. Nunca bloquea. */
export function typoHint(email: string): string | null {
  const d = email.split("@")[1]?.toLowerCase().trim();
  if (!d || DOMINIOS.includes(d)) return null;
  for (const k of DOMINIOS) if (lev(d, k) === 1 || (d.length === k.length && swapped(d, k))) return k;
  return null;
}

function swapped(a: string, b: string): boolean {
  const diff = [...a].map((c, i) => (c === b[i] ? -1 : i)).filter((i) => i >= 0);
  return diff.length === 2 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]];
}

function lev(a: string, b: string): number {
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return m[a.length][b.length];
}

export type Dispositivo = { dispositivo_id: string; nombre: string; tipo: string; app: string; app_nombre?: string;
  version: string; ultimo_uso?: string; actual?: boolean };
export type Equipo = { equipo_id: string; licencia: string | null; producto: string; dispositivo_id: string | null;
  nombre: string; version: string; ultimo_uso?: string };
export type Fila = { dispositivo: Dispositivo | null; equipos: Equipo[]; revocado?: boolean };

/**
 * «Mis dispositivos» = una sola lista (acordado con licencias-web, docs/licencias_web.md §6.2): cada dispositivo de
 * IDENTITY con los equipos de licencia que ocupa (`equipos.dispositivo_id`, su 005); después los dispositivos
 * revocados que aún ocupan un equipo (al revocar, `dispositivo_id` no pasa a null: así se libera el de un PC
 * robado), uno por dispositivo con todas sus líneas; y al final los equipos sin dispositivo («Equipo sin cuenta»).
 * Cerrar la sesión no libera.
 */
export function joinDevices(devs: Dispositivo[], equipos: Equipo[]): Fila[] {
  const by = new Map(devs.map((d) => [d.dispositivo_id, [] as Equipo[]]));
  const revocados = new Map<string, Equipo[]>();
  const sueltos: Fila[] = [];
  for (const e of equipos) {
    const list = e.dispositivo_id ? by.get(e.dispositivo_id) : undefined;
    if (list) list.push(e);
    else if (e.dispositivo_id) {
      if (!revocados.has(e.dispositivo_id)) revocados.set(e.dispositivo_id, []);
      revocados.get(e.dispositivo_id)!.push(e);
    } else sueltos.push({ dispositivo: null, equipos: [e] });
  }
  const filas: Fila[] = devs.map((d) => ({ dispositivo: d, equipos: by.get(d.dispositivo_id)! }));
  filas.sort((a, b) => Number(!!b.dispositivo?.actual) - Number(!!a.dispositivo?.actual));
  const rev: Fila[] = [...revocados.values()].map((eqs) => ({ dispositivo: null, equipos: eqs, revocado: true }));
  return [...filas, ...rev, ...sueltos];
}

/** «hace 3 min», «hace 12 días»… (sin librerías). */
export function hace(iso: string | undefined, now = Date.now()): string {
  if (!iso) return "";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return "ahora";
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

/** ¿La vuelta al programa va a este mismo PC? Nunca se manda el código a otro sitio. */
export function alPropioPC(url: unknown): boolean {
  try {
    const u = new URL(String(url));
    return u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

/** Lo que se le dice a la persona por cada código. Nunca el detalle del servidor. */
export const ERRORES: Record<string, string> = {
  invalid_credentials: "El correo o la contraseña no son correctos.",
  email_not_confirmed: "Aún no has confirmado tu correo. Te podemos mandar otro enlace.",
  weak_password: "La contraseña es demasiado corta: al menos 10 caracteres.",
  validation_failed: "Revisa el correo.",
  correo_no_enviado: "Ahora mismo no podemos enviarte el correo. Vuelve a probar en unos minutos; si sigue igual, escribe a hola@phootflow.com.",
  captcha_failed: "Falta la comprobación de que no eres un robot.",
  over_request_rate_limit: "Demasiados intentos. Espera unos minutos o entra con un enlace.",
  over_email_send_rate_limit: "Hemos mandado varios correos seguidos. Espera un minuto.",
  demasiadas: "Demasiados intentos. Espera un rato y vuelve a probar.",
  limite: "Ya has liberado 3 equipos en los últimos 30 días. Si lo necesitas antes, escribe a soporte.",
  solo_administrador: "Este equipo es de una licencia de organización: solo puede liberarlo su administrador.",
  no_encontrado: "Ese equipo ya no está en tus licencias.",
  sin_conexion: "Sin conexión. Comprueba tu red y vuelve a probar.",
  sin_sesion: "Tu sesión ha terminado. Vuelve a entrar.",
  cuenta_inactiva: "Tu cuenta no está activa.",
  reautenticar: "Por seguridad, vuelve a entrar con tu contraseña y repite.",
  pendiente_decision: "La baja todavía no está disponible.",
  no_existe: "Ya no existe.",
  campo_no_valido: "Hay un dato que no se puede guardar.",
  otp_expired: "Este enlace ya no sirve.",
  // founder (D-272): la página /founder pone su propio texto; estos, por si salen en otro sitio
  invitacion_no_valida: "Este enlace de invitación no vale.",
  caducada: "Esta invitación caducó.",
  usada: "Esta invitación ya se aceptó.",
  retirada: "Esta invitación ya no está disponible.",
  otro_correo: "La invitación es para otro correo.",
  correo_sin_verificar: "Confirma tu correo primero.",
  clave_no_valida: "Esa clave no es válida. Revisa que esté completa.",
  de_otra_cuenta: "Esta licencia ya pertenece a otra cuenta PhootFlow. Si es tuya, escríbenos a soporte.",
};

export function mensaje(e: unknown): string {
  if (e instanceof ApiError && e.code === "limite" && e.proxima) {
    return `Ya has liberado 3 equipos en los últimos 30 días. Podrás liberar otro el ${fecha(e.proxima)}. Si lo necesitas antes, escribe a soporte.`;
  }
  if (e instanceof ApiError) return ERRORES[e.code] || (e.status === 429 ? ERRORES.demasiadas : "No se ha podido hacer. Inténtalo otra vez.");
  return "No se ha podido hacer. Inténtalo otra vez.";
}

export const EVENTOS: Record<string, string> = {
  registro: "Cuenta creada", correo_verificado: "Correo confirmado", acceso: "Entraste en la web",
  acceso_fallido: "Intento de entrada fallido", cierre_sesion: "Cerraste la sesión",
  cierre_todas: "Cerraste la sesión en los demás dispositivos", contrasena_cambiada: "Contraseña cambiada",
  recuperacion_pedida: "Pediste recuperar la contraseña", recuperacion_usada: "Recuperaste la contraseña",
  correo_cambio_pedido: "Pediste cambiar el correo", correo_cambiado: "Correo cambiado",
  mfa_activado: "Verificación en dos pasos activada", mfa_desactivado: "Verificación en dos pasos desactivada",
  dispositivo_vinculado: "Entraste en un dispositivo nuevo", dispositivo_revocado: "Cerraste la sesión de un dispositivo",
  sesion_sospechosa: "Entrada poco habitual", cuenta_suspendida: "Cuenta suspendida", cuenta_reactivada: "Cuenta reactivada",
  baja_pedida: "Pediste la baja", baja_cancelada: "Cancelaste la baja", datos_exportados: "Descargaste tus datos",
  licencia_vinculada: "Añadiste una licencia",
};

/** «5 de enero» */
export function fecha(iso: string): string {
  return new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "long" });
}
