// Escanear: lo que se mide en el visor, cuándo dispara sola, el anillo, la limpieza de las fotos y el paquete para el PC. Imágenes inventadas.
import { describe, expect, it, vi } from "vitest";
import * as scan from "../packages/core/src/scan";
const { GUIDES, RULES, Ring, Shooter, Watcher, cleanJpeg, crc32, facing, parsePairing, seal, sharpness, sendToPc, toGray, turn, unseal, zip, pack, utf8, sha256, Refused, NoRoad } = scan;
import type { Frame, Gray, PackInfo, Put, ScanKind } from "../packages/core/src/scan";

/** Una pared con dibujo, vista desde (x, y) y con un aumento. */
const TEX = (() => { let s = 7; const v = new Float32Array(256 * 256); for (let i = 0; i < v.length; i++) { s = (s * 16807) % 2147483647; v[i] = (s % 256); } return v; })();
const tex = (x: number, y: number) => {
  const u = x / 5 + 100, w = y / 5 + 100, i = Math.floor(u), j = Math.floor(w), a = u - i, b = w - j, at = (p: number, q: number) => TEX[(q & 255) * 256 + (p & 255)];
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
};
const W = 160, H = 120;
function view(x = 0, y = 0, k = 1, blur = 0): Gray {
  const d = new Uint8Array(W * H);
  for (let q = 0; q < H; q++) for (let p = 0; p < W; p++) {
    let v = 0;
    for (let b = -blur; b <= blur; b++) v += tex((p + b - W / 2) / k + W / 2 + x, (q - H / 2) / k + H / 2 + y);
    d[q * W + p] = v / (2 * blur + 1);
  }
  return { w: W, h: H, d };
}

describe("lo que se mide en el visor", () => {
  it("una imagen movida es menos nítida", () => expect(sharpness(view(0, 0, 1, 4))).toBeLessThan(sharpness(view()) * 0.7));

  it("quieto no se mueve, y el temblor de la mano no suma", () => {
    const w = new Watcher();
    w.see(view());
    expect(w.see(view()).motion).toBe(0);
    let s = w.see(view());
    for (let i = 0; i < 24; i++) s = w.see(view(i % 2 ? 1.5 : 0, i % 3 ? 1 : 0));
    expect(s.travel).toBeLessThan(0.02);
  });

  it("avanza lo que avanza, y vuelve a cero al hacer la foto", () => {
    const w = new Watcher();
    w.see(view());
    let s = w.see(view(1));
    for (let i = 2; i <= 16; i++) s = w.see(view(i));
    expect(s.travel).toBeGreaterThan(0.085);
    expect(s.travel).toBeLessThan(0.115);
    expect(s.pan).toBeGreaterThan(0.085);
    expect(s.motion).toBeCloseTo(1 / W, 2);
    w.mark();
    expect(w.see(view(16)).travel).toBeLessThan(0.005);
  });

  it("nota que se acerca o se aleja", () => {
    const near = new Watcher(), far = new Watcher();
    let a = near.see(view()), b = far.see(view());
    for (let i = 1; i <= 12; i++) { a = near.see(view(0, 0, 1 + i * 0.02)); b = far.see(view(0, 0, 1 - i * 0.015)); }
    expect(a.zoom).toBeGreaterThan(1.15);
    expect(b.zoom).toBeLessThan(0.88);
  });

  it("un salto brusco es movimiento, no avance", () => {
    const w = new Watcher();
    w.see(view());
    expect(w.see(view(900, 700)).motion).toBe(1);
  });

  it("luz y brillos", () => {
    const g = toGray(new Uint8ClampedArray(W * H * 4).fill(255), W, H);
    expect(new Watcher().see(g)).toMatchObject({ burnt: 1 });
    expect(new Watcher().see({ ...g, d: new Uint8Array(W * H) }).light).toBe(0);
  });
});

describe("cuándo dispara", () => {
  const f = (t: number, more: Partial<Frame> = {}): Frame => ({ t, sharp: 20, light: 120, burnt: 0, motion: 0, travel: 0, pan: 0, zoom: 1, at: null, ...more });
  const lap = GUIDES.object.laps[0];
  const go = (s: InstanceType<typeof Shooter>, list: Frame[]) => list.map((x) => { const r = s.see(x); if (r.shoot) s.shot(x); return r; });

  it("la primera, al quedarse quieto; la siguiente, con otro ángulo", () => {
    const s = new Shooter(lap);
    expect(go(s, [f(0), f(100)]).map((r) => r.say)).toEqual(["start", "start"]);
    expect(go(s, [f(200)])[0].shoot).toBe(true);
    expect(go(s, [f(1000), f(1100), f(1200), f(1300)]).some((r) => r.shoot)).toBe(false);
    expect(go(s, [f(2000, { travel: 0.06, motion: 0.01 }), f(2100, { travel: 0.06 }), f(2200, { travel: 0.06 }), f(2300, { travel: 0.06 })]).map((r) => r.shoot)).toEqual([false, false, false, true]);
  });

  it("movida o peor que las de hace un momento, no", () => {
    const s = new Shooter(lap);
    expect(go(s, [f(0), f(100), f(200, { sharp: 12 })])[2].shoot).toBe(false);
    go(s, [f(300)]);
    const r = go(s, [f(1000, { travel: 0.09, motion: 0.03 })])[0];
    expect(r).toEqual({ shoot: false, say: "slower" });
  });

  it("con sensores manda el ángulo, y girar en el sitio no vale", () => {
    const at = (yaw: number, tilt = 5) => ({ yaw, tilt });
    const s = new Shooter(lap);
    go(s, [f(0, { at: at(0) }), f(100, { at: at(0) }), f(200, { at: at(0) })]);
    expect(go(s, [f(900, { at: at(5) }), f(1000, { at: at(5) }), f(1100, { at: at(5) })]).some((r) => r.shoot)).toBe(false);
    expect(go(s, [f(2000, { at: at(346), pan: 0.2, travel: 0.2 })])[0].say).toBe("pivot");
    expect(go(s, [f(2100, { at: at(345), pan: 0.03 }), f(2200, { at: at(345), pan: 0.03 }), f(2300, { at: at(345), pan: 0.03 })]).some((r) => r.shoot)).toBe(true);
  });

  it("avisa de la luz, la distancia y la altura", () => {
    const s = new Shooter(lap), say = (m: Partial<Frame>) => s.see(f(5000, m)).say;
    go(s, [f(0), f(100), f(200)]);
    expect(say({ light: 10 })).toBe("dark");
    expect(say({ light: 38 })).toBe("dark");
    expect(say({ burnt: 0.3 })).toBe("burnt");
    expect(say({ zoom: 1.5 })).toBe("back");
    expect(say({ zoom: 0.6 })).toBe("closer");
    expect(say({ at: { yaw: 0, tilt: 40 } })).toBe("down");
    expect(say({ at: { yaw: 0, tilt: -30 } })).toBe("up");
    // la distancia se acumula de foto en foto
    for (const t of [6000, 7000, 8000]) s.shot(f(t, { zoom: 1.12 }));
    expect(say({ zoom: 1 })).toBe("back");
    s.start(GUIDES.object.laps[1]);
    expect(say({})).toBe("start");
  });
  it("todos los avisos tienen su frase", () => expect(Object.values(scan.SAY).every((t) => t.length > 5)).toBe(true));
});

describe("el anillo", () => {
  it("la dirección de la cámara", () => {
    expect(facing(0, 90, 0).tilt).toBeCloseTo(0);
    expect(facing(0, 90, 0).yaw % 360).toBeCloseTo(0);
    expect(facing(0, 0, 0).tilt).toBeCloseTo(90);
    expect(facing(0, 55, 0).tilt).toBeCloseTo(35);
    expect(facing(90, 90, 0).yaw).toBeCloseTo(270);                     // alpha crece hacia la izquierda; la brújula, hacia la derecha
    expect(facing(0, 0, 90).tilt).toBeCloseTo(0);                        // tumbado
    expect(turn(350, 10)).toBe(20);
  });
  it("una vuelta entera se completa; con un lado sin hacer, dice hacia dónde", () => {
    const r = new Ring(GUIDES.object.laps);
    for (let a = 0; a < 360; a += 16) r.add(0, { yaw: (40 + a) % 360, tilt: 5 });
    expect([r.done(0), r.next(), r.hole(0)]).toEqual([true, 1, null]);
    const q = new Ring(GUIDES.object.laps);
    for (let a = 0; a <= 260; a += 12) q.add(0, { yaw: a, tilt: 5 });
    expect(q.done(0)).toBe(false);
    const h = q.hole(0, 250)!;
    expect(h.size).toBeGreaterThanOrEqual(60);
    expect(h.turn).toBeLessThan(0);                                      // sigue por donde ibas: el yaw crecía, así que ibas hacia tu izquierda
    expect(Math.abs(h.turn)).toBeGreaterThan(40);
  });
  it("un rostro va de oreja a oreja, empiece donde empiece", () => {
    for (const s of [1, -1]) {
      const r = new Ring(GUIDES.face.laps);
      for (let a = 0; a <= 190; a += 13) r.add(0, { yaw: (300 + s * a + 360) % 360, tilt: 0 });
      expect(r.done(0)).toBe(true);
      const half = new Ring(GUIDES.face.laps);
      for (let a = 0; a <= 90; a += 7) half.add(0, { yaw: (300 + s * a + 360) % 360, tilt: 0 });
      expect(half.done(0)).toBe(false);
    }
  });
  it("al abrir la cámara otra vez no mezcla los grados de antes", () => {
    const shot = (yaw: number, run: number) => ({ lap: 0, at: { yaw, tilt: 5 }, run }), list = [];
    for (let a = 0; a < 180; a += 12) list.push(shot(a, 1), shot(180 + a, 2));
    for (let a = 0; a < 90; a += 12) list.push(shot(a, 3));
    const r = new Ring(GUIDES.object.laps, scan.together(GUIDES.object.laps, list));
    expect([r.shots[0].length, r.done(0)]).toEqual([15, false]);
  });
  it("sin sensores se llena por número de fotos", () => {
    const r = new Ring(GUIDES.object.laps);
    for (let i = 0; i < 11; i++) r.add(0, null);
    expect(r.cells(0).filter(Boolean).length).toBe(12);
    for (let i = 0; i < 11; i++) r.add(0, null);
    expect([r.done(0), r.count()]).toEqual([true, 22]);
  });
});

/** Un JPEG mínimo por dentro: no se decodifica, solo se recorre. */
function jpeg({ gps = true, turn: t = 6, f35 = 24 } = {}): Uint8Array<ArrayBuffer> {
  const seg = (m: number, d: number[]) => [0xff, m, (d.length + 2) >> 8, (d.length + 2) & 255, ...d];
  const le16 = (v: number) => [v & 255, v >> 8], le32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24];
  const tag = (id: number, ty: number, v: number[]) => [...le16(id), ...le16(ty), ...le32(1), ...v];
  const n = gps ? 3 : 2, sub = 8 + 2 + n * 12 + 4;
  const tiff = [0x49, 0x49, 42, 0, 8, 0, 0, 0, ...le16(n), ...tag(0x0112, 3, [...le16(t), 0, 0]), ...tag(0x8769, 4, le32(sub)),
    ...(gps ? tag(0x8825, 4, le32(sub + 18)) : []), 0, 0, 0, 0, ...le16(1), ...tag(0xa405, 3, [...le16(f35), 0, 0]), 0, 0, 0, 0, ...utf8("43.3520N 8.4000W")];
  return new Uint8Array([0xff, 0xd8, ...seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0]), ...seg(0xe1, [...utf8("Exif\0\0"), ...tiff]), ...seg(0xe1, [...utf8("http://ns.adobe.com/xap/1.0/\0<gps 43.3520N>")]),
    ...seg(0xe2, [...utf8("ICC_PROFILE\0"), 1, 1, 9]), ...seg(0xe2, [...utf8("MPF\0"), 1]), ...seg(0xfe, [...utf8("MarcaInventada")]), ...seg(0xdb, [1, 2, 3]),
    ...seg(0xda, [1, 2]), 5, 0xff, 0, 6, 0xff, 0xd0, 7, 0xff, 0xd9, ...utf8("ftypmp42 43.3520N")]) as Uint8Array<ArrayBuffer>;
}

describe("las fotos, sin ubicación", () => {
  it("queda la imagen, el color, el giro y la focal", () => {
    const b = cleanJpeg(jpeg()), s = Buffer.from(b).toString("latin1");
    for (const no of ["43.35", "MarcaInventada", "adobe", "MPF", "ftyp"]) expect(s).not.toContain(no);
    for (const yes of ["ICC_PROFILE", "JFIF", "Exif"]) expect(s).toContain(yes);
    expect(s.endsWith("\x05\xff\x00\x06\xff\xd0\x07\xff\xd9")).toBe(true);
    expect(cleanJpeg(b)).toEqual(b);
    expect(cleanJpeg(cleanJpeg(jpeg({ turn: 1, f35: 0 })))).not.toEqual(b);
  });
  it("cortada, no", () => {
    const b = jpeg();
    for (const n of [0, 1, 3, 40, b.length - 22]) expect(() => cleanJpeg(b.subarray(0, n))).toThrow();
    expect(() => cleanJpeg(utf8("<html>"))).toThrow();
  });
});

const KEY = new Uint8Array(32).fill(7) as Uint8Array<ArrayBuffer>, k64 = Buffer.from(KEY).toString("base64url");
const URL_ = `http://192.168.1.20:51234/${"a".repeat(24)}#k=${k64}&p=0011223344556677`;
const info = async (n = 3, kind: ScanKind = "object"): Promise<PackInfo> => ({
  schema: "phootflow-scan", version: 1, id: "ab".repeat(16), kind, name: "Taza", device: "", camera: "",
  photos: await Promise.all(Array.from({ length: n }, async (_, i) => ({ file: `fotos/${String(i + 1).padStart(4, "0")}.jpg`, sha256: await sha256(utf8("foto" + (i + 1))) }))),
});
const get = async (f: string) => utf8("foto" + Number(f.slice(6, 10)));

describe("la foto de la cámara", () => {
  /** Un JPEG con ese tamaño escrito dentro (la imagen da igual). */
  const sized = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc4, 0, 3, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0,
    0xff, 0xda, 0, 3, 0, 1, 2, 3, 0xff, 0xd9]);
  const cam = (still: object, size?: object) => Object.assign(Object.create(scan.Camera.prototype), { still, size, video: { videoWidth: 960, videoHeight: 1280 }, limits: { frames: false, motion: true } });
  it("sabe su tamaño sin abrirla", () => {
    expect([scan.jpegSize(sized(4080, 3072)), scan.jpegSize(new Uint8Array(4))]).toEqual([[4080, 3072], [0, 0]]);
  });
  it("pide la más grande y, si llega una diminuta, saca el visor y lo dice", async () => {
    const asked: unknown[] = [], big = { imageWidth: 4080, imageHeight: 3072 };
    const good = cam({ takePhoto: async (o: unknown) => (asked.push(o), new Blob([sized(4080, 3072)], { type: "image/jpeg" })) }, big);
    expect(scan.jpegSize(await good.photo())).toEqual([4080, 3072]);
    expect([asked, good.limits.frames]).toEqual([[big], false]);
    const from: unknown[] = [], shown = { getContext: () => ({ drawImage: (v: unknown) => from.push(v) }), toBlob: (f: (b: Blob) => void) => f(new Blob([sized(960, 1280)], { type: "image/jpeg" })) };
    vi.stubGlobal("document", { createElement: () => shown });
    try {
      const small = cam({ takePhoto: async () => new Blob([sized(240, 320)], { type: "image/jpeg" }) });
      expect(scan.jpegSize(await small.photo())).toEqual([960, 1280]);
      expect([from, small.limits.frames, small.still]).toEqual([[small.video], true, null]);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe("al PC", () => {
  it("solo a una red de casa", () => {
    const p = parsePairing(` ${URL_}\n`)!;
    expect([p.base, p.pair, p.key]).toEqual([`http://192.168.1.20:51234/${"a".repeat(24)}`, "0011223344556677", KEY]);
    for (const bad of ["", "hola", URL_.replace("192.168.1.20", "8.8.8.8"), URL_.replace("192.168.1.20", "malo.com"), URL_.replace("http:", "https:"), URL_.split("#")[0], URL_.replace("192.168.1.20", "192.168.1.20@8.8.8.8")])
      expect(parsePairing(bad)).toBeNull();
  });
  it("lo cifrado solo se abre con su nombre", async () => {
    const b = await seal(KEY, utf8("hola"), "uno");
    expect(Buffer.from(await unseal(KEY, b, "uno")).toString()).toBe("hola");
    await expect(unseal(KEY, b, "dos")).rejects.toThrow();
  });
  it("el ZIP", async () => {
    expect(crc32(utf8("123456789"))).toBe(0xcbf43926);
    const b = Buffer.from(await (await zip(["a.txt"], async () => utf8("hola"), "x")).arrayBuffer());
    expect([b.readUInt32LE(0), b.readUInt32LE(b.length - 22), b.readUInt16LE(b.length - 12)]).toEqual([0x04034b50, 0x06054b50, 1]);
  });
  it("una persona no sale sin cifrar ni sin permiso", async () => {
    await expect(pack(await info(1, "face"), get)).rejects.toThrow("cifrados");
    await expect(pack(await info(1, "face"), get, parsePairing(URL_)!)).rejects.toThrow("permiso");
  });
  it("envía lo que falta, insiste si se corta y para si el código ya no vale", async () => {
    const to = parsePairing(URL_)!, seen: string[] = [];
    let cut = 2;
    const put: Put = async (url, body, sealed) => {
      const name = url.slice(to.base.length + 1);
      if (name === "fotos/0002.jpg" && cut-- > 0) throw new TypeError("red");
      seen.push(name);
      if (name === "lista") { expect(sealed).toBe(true); expect(JSON.parse(Buffer.from(await unseal(KEY, body, "scan.json")).toString()).name).toBe("Taza"); return { status: 200, data: { missing: ["fotos/0002.jpg", "fotos/0003.jpg"] } }; }
      if (name === "fotos/0003.jpg") return { status: 422, data: { error: "no" } };
      if (name === "fin") return { status: 200, data: { have: 2, of: 3, missing: ["fotos/0003.jpg"], text: "Han llegado 2 de 3." } };
      expect(Buffer.from(await unseal(KEY, body, name)).toString()).toBe("foto2");
      return { status: 200, data: {} };
    };
    const steps: number[] = [], wait = async () => 0;
    expect(await sendToPc(await info(), get, to, { put, wait, progress: (d) => steps.push(d) })).toEqual({ have: 2, of: 3, text: "Han llegado 2 de 3.", bad: ["fotos/0003.jpg"] });
    expect([seen, steps]).toEqual([["lista", "fotos/0002.jpg", "fotos/0003.jpg", "fin"], [1, 2, 2]]);
    await expect(sendToPc(await info(), get, to, { put: async () => ({ status: 410, data: { error: "ha caducado" } }), wait })).rejects.toThrow(Refused);
    await expect(sendToPc(await info(), get, to, { put: async () => { throw new TypeError(); }, wait })).rejects.toThrow(NoRoad);
  });
  it("las vueltas son las que espera el PC", () => {
    expect(GUIDES.object.laps.map((l) => l.tilt)).toEqual([5, 35, 62]);
    expect(RULES.step).toBe(0.05);
  });
});
