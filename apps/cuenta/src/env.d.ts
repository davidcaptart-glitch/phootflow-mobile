/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_CUENTA_SERVER?: string;   // https://<proyecto>.supabase.co (o el servidor falso)
  readonly VITE_CUENTA_ANON?: string;     // clave pública (anon) de Supabase; nunca la de servicio
  readonly VITE_TURNSTILE_SITE?: string;  // clave pública del CAPTCHA; sin ella, el hueco
}
