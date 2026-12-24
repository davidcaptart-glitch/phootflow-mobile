// Las fotos al PC por la Wi-Fi de casa, cifradas y sin pasar por internet. Lo que ya ha llegado no se repite.
import { seal, utf8, type Bytes, type PackInfo, type Pairing } from "./pack";

export type Put = (url: string, body: Bytes, sealed: boolean) => Promise<{ status: number; data: Record<string, unknown> }>;
/** El PC ha contestado que no; con otro tipo de error, no se ha podido hablar con él. */
export class Refused extends Error { constructor(m: string, readonly status: number) { super(m); } }
export class NoRoad extends Error {}

/** Desde el navegador. Chrome pide permiso para hablar con la red de casa; Safari no deja, y entonces se envía por archivo. */
export const webPut: Put = async (url, body, sealed) => {
  const r = await fetch(url, { method: "PUT", body, headers: sealed ? { "X-Sealed": "1" } : {}, targetAddressSpace: "local" } as RequestInit);
  return { status: r.status, data: await r.json().catch(() => ({})) };
};

/** Desde la app nativa: la petición la hace Android o iOS, que sí pueden hablar con la red de casa. */
export const nativePut: Put = async (url, body, sealed) => {
  const { CapacitorHttp } = await import("@capacitor/core");
  let s = "";
  for (let i = 0; i < body.length; i += 0x8000) s += String.fromCharCode(...body.subarray(i, i + 0x8000));
  const r = await CapacitorHttp.request({
    url, method: "PUT", dataType: "file", data: btoa(s), responseType: "json", connectTimeout: 6000, readTimeout: 60000,
    headers: { "Content-Type": "application/octet-stream", ...(sealed ? { "X-Sealed": "1" } : {}) },
  });
  return { status: r.status, data: typeof r.data === "string" ? JSON.parse(r.data || "{}") : r.data ?? {} };
};

export interface Sent { have: number; of: number; text: string; bad: string[]; }

export async function sendToPc(
  info: PackInfo, get: (file: string) => Promise<Bytes>, to: Pairing,
  { put = webPut, progress, cancelled, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }:
  { put?: Put; progress?: (done: number, of: number) => void; cancelled?: () => boolean; wait?: (ms: number) => Promise<unknown> } = {},
): Promise<Sent> {
  const call = async (name: string, body: Bytes, entry: string) => {
    const b = await seal(to.key, body, entry);
    for (let t = 0; ; t++) {
      try {
        const r = await put(`${to.base}/${name}`, b, true);
        if (r.status >= 400) throw new Refused(String(r.data.error || "El PC no ha podido guardarla."), r.status);
        return r.data;
      } catch (e) {
        if (e instanceof Refused) throw e;
        if (t >= 2) throw new NoRoad("No se llega al PC. Comprueba que los dos están en la misma Wi-Fi, o envíalo como archivo.");
        await wait(700 * (t + 1));
      }
    }
  };
  const missing = (await call("lista", utf8(JSON.stringify(info)), "scan.json")).missing as string[], bad: string[] = [];
  let done = info.photos.length - missing.length;
  progress?.(done, info.photos.length);
  for (const f of missing) {
    if (cancelled?.()) return { have: done, of: info.photos.length, text: "Envío parado. Lo que ha llegado no se repite.", bad };
    try {
      await call(f, await get(f), f);
      done++;
    } catch (e) {
      if (!(e instanceof Refused) || e.status === 404 || e.status === 410) throw e;
      bad.push(f);                                         // esa foto no vale: las demás siguen
    }
    progress?.(done, info.photos.length);
  }
  const r = await put(`${to.base}/fin`, new Uint8Array(), false);
  if (r.status >= 400) throw new Refused(String(r.data.error || "El PC no contesta."), r.status);
  return { have: Number(r.data.have), of: Number(r.data.of), text: String(r.data.text ?? ""), bad: (r.data.missing as string[]) ?? bad };
}
