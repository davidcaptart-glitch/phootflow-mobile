// Los escaneos guardados en el móvil (IndexedDB). Un rostro o un antebrazo, cifrados con una clave que no se puede sacar de aquí;
// `remove` borra primero la clave y después las fotos.
import type { ScanKind } from "./guides";
import { newId, seal, sha256, unseal, type Bytes, type Consent, type PackInfo } from "./pack";
import type { Facing } from "./ring";

export interface ScanShot { file: string; sha256: string; lap: number; at: Facing | null; when: number;
  /** De qué apertura de la cámara: los sensores empiezan a contar los grados de nuevo cada vez. */
  run: number; }
export interface ScanSession {
  id: string; kind: ScanKind; name: string; created: number; shots: ScanShot[]; consent?: Consent; camera: string;
  /** Cuántas de estas fotos ya están en el PC. */
  sent: number;
}

const DB = "phootflow-escaneos";
let opened: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  return (opened ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { for (const s of ["sessions", "photos", "keys"]) r.result.createObjectStore(s); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { opened = null; no(r.error); };
  }));
}
async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode, { durability: "strict" } as IDBTransactionOptions), q = fn(t.objectStore(store));
    t.oncomplete = () => ok(q.result);
    t.onerror = t.onabort = () => no(t.error?.name === "QuotaExceededError" ? new Error("No queda sitio en el móvil. Borra algo y sigue: lo hecho está guardado.") : t.error);
  });
}

export async function create(kind: ScanKind, name: string, consent?: Consent): Promise<ScanSession> {
  if (kind !== "object" && !(consent?.adult && consent.agrees)) throw new Error("Hace falta el permiso de la persona.");
  const s: ScanSession = { id: newId(), kind, name, created: Date.now(), shots: [], consent, camera: "", sent: 0 };
  if (kind !== "object") {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await run("keys", "readwrite", (k) => k.put(key, s.id));
  }
  await save(s);
  return s;
}

export const save = (s: ScanSession) => run("sessions", "readwrite", (o) => o.put(s, s.id)).then(() => undefined);
export const list = async (): Promise<ScanSession[]> => (await run<ScanSession[]>("sessions", "readonly", (o) => o.getAll())).sort((a, b) => b.created - a.created);

/** La foto ya limpia. Se guarda antes de contarla: si se cierra la app, no se pierde ni se cuenta de más. */
export async function addShot(s: ScanSession, jpeg: Bytes, lap: number, at: Facing | null, opening = 0): Promise<ScanShot> {
  const last = s.shots.length ? Number(s.shots[s.shots.length - 1].file.slice(6, 10)) : 0;
  const shot: ScanShot = { file: `fotos/${String(last + 1).padStart(4, "0")}.jpg`, sha256: await sha256(jpeg), lap, at, when: Date.now(), run: opening };
  const key = s.kind === "object" ? null : await run<CryptoKey>("keys", "readonly", (o) => o.get(s.id));
  if (s.kind !== "object" && !key) throw new Error("Este escaneo ya no se puede abrir.");
  const body = key ? await seal(key, jpeg, shot.file) : jpeg;
  await run("photos", "readwrite", (o) => o.put(body, `${s.id}/${shot.file}`));
  s.shots.push(shot);
  await save(s);
  return shot;
}

export async function photo(s: ScanSession, file: string): Promise<Bytes> {
  const b = await run<Bytes | undefined>("photos", "readonly", (o) => o.get(`${s.id}/${file}`));
  if (!b) throw new Error("Falta una foto de este escaneo.");
  return s.kind === "object" ? b : unseal(await run<CryptoKey>("keys", "readonly", (o) => o.get(s.id)), b, file);
}

export async function dropShot(s: ScanSession, file: string): Promise<void> {
  s.shots = s.shots.filter((x) => x.file !== file);
  await save(s);
  await run("photos", "readwrite", (o) => o.delete(`${s.id}/${file}`));
}

export async function remove(s: ScanSession): Promise<void> {
  await run("keys", "readwrite", (o) => o.delete(s.id));
  await run("photos", "readwrite", (o) => o.delete(IDBKeyRange.bound(`${s.id}/`, `${s.id}/\uffff`)));
  await run("sessions", "readwrite", (o) => o.delete(s.id));
}

export function info(s: ScanSession, device: string): PackInfo {
  return {
    schema: "phootflow-scan", version: 1, id: s.id, kind: s.kind, name: s.name, device, camera: s.camera,
    photos: s.shots.map((x) => ({ file: x.file, sha256: x.sha256, lap: x.lap, at: x.when, ...(x.at ? { yaw: Math.round(x.at.yaw * 10) / 10, pitch: Math.round(x.at.tilt * 10) / 10 } : {}) })),
    ...(s.consent ? { consent: s.consent } : {}),
  };
}
