// El escaneo para el PC: la lista con la huella de cada foto, el cifrado y el archivo .pfscan. Lo lee scan/package.py en PhootFlow de escritorio.
import type { ScanKind } from "./guides";

export type Bytes = Uint8Array<ArrayBuffer>;
export interface PackPhoto { file: string; sha256: string; lap?: number; yaw?: number; pitch?: number; at?: number; }
export interface Consent { adult: true; agrees: true; who: string; at: string; }
export interface PackInfo {
  schema: "phootflow-scan"; version: 1; id: string; kind: ScanKind; name: string; device: string; camera: string; photos: PackPhoto[]; consent?: Consent;
}

/** Lo que dice el QR del PC. La clave va detrás de «#» y no viaja por la red. */
export interface Pairing { base: string; key: Bytes; pair: string; }

const text = new TextEncoder();
export const utf8 = (s: string): Bytes => text.encode(s) as Bytes;

export async function sha256(b: Bytes): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
}

export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Solo direcciones de una red de casa: un código manipulado no puede mandar las fotos a internet. */
export function parsePairing(s: string): Pairing | null {
  let u: URL;
  try { u = new URL(s.trim()); } catch { return null; }
  const ip = u.hostname.split(".").map(Number), h = new URLSearchParams(u.hash.slice(1)), token = u.pathname.replace(/^\/+|\/+$/g, "");
  if (u.protocol !== "http:" || !/^\d+(\.\d+){3}$/.test(u.hostname) || !/^[\w-]{16,64}$/.test(token)) return null;
  if (!(ip[0] === 10 || ip[0] === 127 || (ip[0] === 192 && ip[1] === 168) || (ip[0] === 172 && ip[1] >= 16 && ip[1] <= 31))) return null;
  const k = h.get("k") ?? "", pair = h.get("p") ?? "";
  if (!/^[\w-]{43}$/.test(k) || !/^[0-9a-f]{8,64}$/.test(pair)) return null;
  const raw = atob(k.replace(/-/g, "+").replace(/_/g, "/") + "=");
  return { base: `${u.origin}/${token}`, key: Uint8Array.from(raw, (c) => c.charCodeAt(0)) as Bytes, pair };
}

/** Número de un solo uso + cifrado + sello, atado al nombre de lo que lleva. */
export async function seal(key: Bytes | CryptoKey, data: Bytes, name: string): Promise<Bytes> {
  const k = key instanceof Uint8Array ? await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]) : key;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(name) }, k, data));
  const out = new Uint8Array(12 + c.length);
  out.set(iv); out.set(c, 12);
  return out;
}

export async function unseal(key: Bytes | CryptoKey, data: Bytes, name: string): Promise<Bytes> {
  const k = key instanceof Uint8Array ? await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]) : key;
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12), additionalData: utf8(name) }, k, data.slice(12)));
}

const CRC = /* @__PURE__ */ (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();

export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Un ZIP sin comprimir. Cada foto se pide cuando toca y pasa a un Blob, que el navegador puede tener en el disco. */
export async function zip(names: string[], get: (name: string) => Promise<Bytes>, type: string, progress?: (x: number) => void): Promise<Blob> {
  const parts: BlobPart[] = [], dir: Bytes[] = [];
  let at = 0;
  for (const [i, n] of names.entries()) {
    const b = await get(n), nb = utf8(n), h = new DataView(new ArrayBuffer(30 + nb.length)), crc = crc32(b);
    const common = (v: DataView, o: number) => {
      v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); v.setUint16(o + 4, 0, true); v.setUint32(o + 6, 0x00210000, true);
      v.setUint32(o + 10, crc, true); v.setUint32(o + 14, b.length, true); v.setUint32(o + 18, b.length, true); v.setUint16(o + 22, nb.length, true);
    };
    h.setUint32(0, 0x04034b50, true); common(h, 4);
    new Uint8Array(h.buffer).set(nb, 30);
    const c = new DataView(new ArrayBuffer(46 + nb.length));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); common(c, 6); c.setUint32(42, at, true);
    new Uint8Array(c.buffer).set(nb, 46);
    parts.push(h.buffer, new Blob([b])); dir.push(new Uint8Array(c.buffer));
    at += h.byteLength + b.length;
    progress?.((i + 1) / names.length);
  }
  const size = dir.reduce((s, d) => s + d.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, names.length, true); e.setUint16(10, names.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...dir, e.buffer], { type });
}

/** El .pfscan. Con `to`, cifrado para ese PC; un rostro o un antebrazo no sale de otra manera. */
export async function pack(info: PackInfo, get: (file: string) => Promise<Bytes>, to?: Pairing, progress?: (x: number) => void): Promise<Blob> {
  if (info.kind !== "object" && (!to || !info.consent)) throw new Error("Un rostro o un cuerpo solo salen cifrados y con su permiso.");
  const names = [...(to ? ["sobre.json"] : []), "scan.json", ...info.photos.map((p) => p.file)];
  return zip(names, async (n) => {
    if (n === "sobre.json") return utf8(JSON.stringify({ schema: info.schema, version: info.version, pair: to!.pair }));
    const b = n === "scan.json" ? utf8(JSON.stringify(info)) : await get(n);
    return to ? seal(to.key, b, n) : b;
  }, "application/octet-stream", progress);
}
