// El camino entero, del paquete del móvil al PC de verdad (scan/ de PhootFlow de escritorio, si está al lado): por archivo y por red, en este mismo equipo.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { cleanJpeg, pack, parsePairing, sendToPc, sha256, type Bytes, type PackInfo, type Put } from "../packages/core/src/scan";

const PC = resolve(__dirname, "../../PhootFlow"), dir = mkdtempSync(join(tmpdir(), "pf-scan-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const PY = `
import sys, json, io, base64
sys.path.insert(0, sys.argv[1])
import numpy as np
from PIL import Image
from scan import package as PK, receive as RX
ph = []
for i in range(3):
    f, e = io.BytesIO(), Image.Exif()
    e[0x0112] = 6
    e.get_ifd(0x8769)[0xA405] = 24
    e.get_ifd(0x8825).update({1: "N", 2: (43.0, 21.0, 9.0)})
    Image.fromarray(np.random.default_rng(i).integers(0, 255, (60, 80, 3), np.uint8)).resize((960, 720)).save(f, "JPEG", exif=e.tobytes())
    ph.append(base64.b64encode(f.getvalue()).decode())
r = RX.Receiver(None, ("object", "forearm"), address="127.0.0.1")
r.start()
say = lambda **k: print(json.dumps(k), flush=True)
say(url=r.url, photos=ph)
for line in sys.stdin:
    c = json.loads(line)
    if c["do"] == "file":
        try:
            a = PK.read(c["path"], lambda p: r.key if p == r.pair else None)
            say(kind=a.info["kind"], name=a.info["name"], n=len(a.photos), bad=len(a.bad), gps=any(b"GPS" in b or len(Image.open(io.BytesIO(b)).getexif().get_ifd(0x8825)) for b in a.photos.values()),
                turn=[Image.open(io.BytesIO(b)).getexif().get(0x0112) for b in a.photos.values()], at=[x.get("yaw") for x in a.info["photos"]])
        except Exception as e:
            say(error=str(e))
    elif c["do"] == "net":
        a = r.arrival()
        say(n=len(a.photos), sealed=r.sealed, done=r.done, consent=a.info.get("consent", {}).get("agrees"))
    else:
        r.stop()
        break
`;

describe.skipIf(!existsSync(join(PC, "scan", "receive.py")))("del móvil al PC", () => {
  it("por archivo y por la red", async () => {
    writeFileSync(join(dir, "pc.py"), PY);
    const py = spawn("python", [join(dir, "pc.py"), PC], { stdio: ["pipe", "pipe", "inherit"] });
    let buf = "";
    const lines: string[] = [], wait: ((s: string) => void)[] = [];
    py.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); (wait.shift() ?? ((x) => lines.push(x)))(l); } });
    const read = async () => JSON.parse(lines.shift() ?? (await new Promise<string>((r) => wait.push(r))));
    const ask = async (o: object) => { py.stdin.write(JSON.stringify(o) + "\n"); return read(); };
    try {
      const hi = await read(), to = parsePairing(hi.url)!;
      const photos: Bytes[] = hi.photos.map((s: string) => cleanJpeg(new Uint8Array(Buffer.from(s, "base64"))) as Bytes);
      const names = photos.map((_, i) => `fotos/000${i + 1}.jpg`), get = async (f: string) => photos[names.indexOf(f)];
      const info: PackInfo = { schema: "phootflow-scan", version: 1, id: "cd".repeat(16), kind: "object", name: "Táza ñ", device: "x", camera: "",
        photos: await Promise.all(names.map(async (file, i) => ({ file, sha256: await sha256(photos[i]), lap: 0, yaw: i * 10 }))) };
      const save = async (n: string, b: Blob) => { const p = join(dir, n); writeFileSync(p, new Uint8Array(await b.arrayBuffer())); return p; };
      const good = { kind: "object", name: "Táza ñ", n: 3, bad: 0, gps: false, turn: [6, 6, 6], at: [0, 10, 20] };
      expect(await ask({ do: "file", path: await save("claro.pfscan", await pack(info, get)) })).toEqual(good);
      expect(await ask({ do: "file", path: await save("cifrado.pfscan", await pack(info, get, to)) })).toEqual(good);
      expect((await ask({ do: "file", path: await save("otro.pfscan", await pack(info, get, { ...to, pair: "00000000" })) })).error).toContain("otro PC");

      const arm: PackInfo = { ...info, kind: "forearm", consent: { adult: true, agrees: true, who: "", at: "" } };
      let cut = true;
      const put: Put = async (url, body, sealed) => {
        if (cut && url.endsWith("0002.jpg")) { cut = false; throw new TypeError("se cae la Wi-Fi"); }
        const r = await fetch(url, { method: "PUT", body, headers: sealed ? { "X-Sealed": "1" } : {} });
        return { status: r.status, data: await r.json() };
      };
      expect(await sendToPc(arm, get, to, { put, wait: async () => 0 })).toMatchObject({ have: 3, of: 3, bad: [] });
      expect(await ask({ do: "net" })).toEqual({ n: 3, sealed: true, done: true, consent: true });
      await expect(sendToPc({ ...arm, id: "ef".repeat(16) }, get, to, { put })).rejects.toThrow("ya se ha usado");
    } finally { py.stdin.end(JSON.stringify({ do: "end" }) + "\n"); }
  }, 60000);
});
