// Escanear: elegir qué, prepararlo, dar las vueltas con la cámara (dispara sola) y pasar las fotos al PC, que hace el modelo 3D.
// De fábrica solo hay «Objeto». Un antebrazo o un rostro se encienden aquí, piden permiso cada vez, se guardan cifrados y solo salen cifrados.
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import * as S from "../scan";
import { platform } from "../platform";
import { Icon } from "./Icon";
import "./scan.css";

type Step = "home" | "before" | "camera" | "review" | "send";
const PEOPLE = "scan.people";
const CALM: S.Say[] = ["start", "hold", "walk"];
const { scans, GUIDES } = S;

export function Scan({ onBack, onOpen }: { onBack?: () => void; onOpen?: (open: boolean) => void }) {
  const [step, setStep] = useState<Step>("home");
  const [kind, setKind] = useState<S.ScanKind>("object");
  const [ses, setSes] = useState<S.ScanSession | null>(null);
  const go = (s: Step) => { setStep(s); onOpen?.(s !== "home"); };
  const home = () => { setSes(null); go("home"); };

  if (step === "before") return <Before kind={kind} onBack={home} onStart={(s) => { setSes(s); go("camera"); }} />;
  if (ses && step === "camera") return <Capture key={ses.id} ses={ses} onDone={() => go("review")} />;
  if (ses && step === "review") return <Review ses={ses} onBack={home} onMore={() => go("camera")} onSend={() => go("send")} onGone={home} />;
  if (ses && step === "send") return <Send ses={ses} onBack={() => go("review")} onGone={home} />;
  return <Home onBack={onBack} onNew={(k) => { setKind(k); go("before"); }} onResume={(s) => { setSes(s); go("review"); }} />;
}

function Page({ title, onBack, children, foot }: { title: string; onBack?: () => void; children: ComponentChildren; foot?: ComponentChildren }) {
  return (
    <div class="screen">
      <header class="topbar">
        {onBack ? <button class="icon-btn plain" aria-label="Volver" onClick={onBack}><Icon name="back" /></button> : <span style={{ width: "44px" }} />}
        <div class="title">{title}</div>
        <span style={{ width: "44px" }} />
      </header>
      <div class="scroll pad" style={{ display: "grid", gap: "14px", alignContent: "start", paddingBottom: foot ? "20px" : "110px" }}>{children}</div>
      {foot && <div class="bottombar" style={{ display: "grid", gap: "8px" }}>{foot}</div>}
    </div>
  );
}

function Home({ onBack, onNew, onResume }: { onBack?: () => void; onNew: (k: S.ScanKind) => void; onResume: (s: S.ScanSession) => void }) {
  const [people, setPeople] = useState(false);
  const [old, setOld] = useState<S.ScanSession[]>([]);
  useEffect(() => {
    void platform.kvGet<boolean>(PEOPLE).then((v) => setPeople(v === true));
    void scans.list().then(setOld, () => undefined);
  }, []);
  const allow = (box: HTMLInputElement) => {
    const on = box.checked;
    if (on && !confirm("Un rostro o un cuerpo son datos personales. Las fotos se guardan cifradas en este móvil y solo salen cifradas hacia tu PC. Se pedirá permiso cada vez, y solo valen para personas adultas.")) { box.checked = false; return; }
    setPeople(on);
    void platform.kvSet(PEOPLE, on);
  };
  return (
    <Page title="Escanear" onBack={onBack}>
      <p class="muted" style={{ margin: 0 }}>Da la vuelta con el móvil y las fotos se hacen solas. El modelo 3D lo hace PhootFlow en tu PC.</p>
      {Object.values(GUIDES).map((g) => {
        const off = S.PRIVATE.includes(g.kind) && !people;
        return (
          <button class="choice" disabled={off} style={off ? { opacity: 0.5 } : undefined} onClick={() => onNew(g.kind)}>
            <span class="ico-box"><Icon name={S.PRIVATE.includes(g.kind) ? "lock" : "scan"} /></span>
            <span class="grow" style={{ textAlign: "left" }}><b>{g.name}</b><br /><span class="muted small">{g.what}{S.PRIVATE.includes(g.kind) ? ". Privado" : ""}</span></span>
          </button>
        );
      })}
      <label class="row small"><input type="checkbox" checked={people} onChange={(e) => allow(e.target as HTMLInputElement)} /> Permitir escanear a personas (antebrazo y rostro)</label>
      {old.length > 0 && <h2 style={{ marginTop: "8px" }}>En este móvil</h2>}
      {old.map((s) => (
        <button class="choice" onClick={() => onResume(s)}>
          <span class="grow" style={{ textAlign: "left" }}><b>{s.name}</b><br />
            <span class="muted small">{GUIDES[s.kind].name} · {s.shots.length} fotos{s.sent >= s.shots.length && s.shots.length ? " · ya en el PC" : ""}</span></span>
          <Icon name="forward" />
        </button>
      ))}
    </Page>
  );
}

function Before({ kind, onBack, onStart }: { kind: S.ScanKind; onBack: () => void; onStart: (s: S.ScanSession) => void }) {
  const g = GUIDES[kind], person = S.PRIVATE.includes(kind);
  const [name, setName] = useState("");
  const [adult, setAdult] = useState(false);
  const [agrees, setAgrees] = useState(false);
  const [err, setErr] = useState("");
  const start = async () => {
    try {
      onStart(await scans.create(kind, name.trim() || g.name, person ? { adult: true, agrees: true, who: name.trim(), at: new Date().toISOString() } : undefined));
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Page title={g.name} onBack={onBack} foot={<button class="btn primary block" disabled={person && !(adult && agrees)} onClick={start}>Abrir la cámara</button>}>
      <h2>Antes de empezar</h2>
      <ol class="scan-steps">{g.before.map((t) => <li>{t}</li>)}</ol>
      <input class="field" placeholder={person ? "De quién es (opcional)" : "Nombre (opcional)"} value={name} maxLength={80} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      {person && (
        <div class="card" style={{ padding: "14px", display: "grid", gap: "10px" }}>
          <label class="row"><input type="checkbox" checked={adult} onChange={(e) => setAdult((e.target as HTMLInputElement).checked)} /> Es una persona adulta</label>
          <label class="row"><input type="checkbox" checked={agrees} onChange={(e) => setAgrees((e.target as HTMLInputElement).checked)} /> Ha dado su permiso para este escaneo</label>
          <span class="muted small">Las fotos van cifradas, no se suben a ninguna nube y las borras cuando quieras.</span>
        </div>
      )}
      <p class="muted small" style={{ margin: 0 }}>La ubicación no se guarda nunca en estas fotos.</p>
      {err && <div class="error">{err}</div>}
    </Page>
  );
}

const buzz = (p: number | number[]) => { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(p); };

const ringOf = (s: S.ScanSession) => new S.Ring(GUIDES[s.kind].laps, S.together(GUIDES[s.kind].laps, s.shots));
/** Al abrir la cámara otra vez, una vuelta a medias empieza de nuevo: los sensores ya no saben dónde se quedó. */
function reopened(s: S.ScanSession): S.Ring {
  const r = ringOf(s);
  r.shots.forEach((l, i) => { if (!r.done(i) && l.some((x) => x)) r.shots[i] = []; });
  return r;
}

/** Las vueltas, de fuera adentro: lo hecho en verde, la de ahora más gruesa. */
function RingView({ ring, lap, count }: { ring: S.Ring; lap: number; count: number }) {
  const say = ring.laps.map((l, i) => `${l.name}: ${ring.done(i) ? "hecha" : `${ring.cells(i).filter(Boolean).length} de ${ring.cells(i).length} partes`}`).join(". ");
  return (
    <svg class="scan-ring" viewBox="-52 -52 104 104" role="img" aria-label={say}>
      {ring.laps.map((l, i) => {
        const cells = ring.cells(i), r = 46 - i * 9, a0 = -90 - (l.arc >= 360 ? 0 : l.arc / 2);
        return cells.map((on, k) => {
          const a = ((a0 + k * S.SECTOR + 1.5) * Math.PI) / 180, b = ((a0 + (k + 1) * S.SECTOR - 1.5) * Math.PI) / 180;
          return <path d={`M${r * Math.cos(a)} ${r * Math.sin(a)}A${r} ${r} 0 0 1 ${r * Math.cos(b)} ${r * Math.sin(b)}`} fill="none"
            stroke={on ? "var(--ok)" : i === lap ? "rgba(255,255,255,.55)" : "rgba(255,255,255,.22)"} stroke-width={i === lap ? 6 : 4} />;
        });
      })}
      <text y="7">{count}</text>
    </svg>
  );
}

function Capture({ ses, onDone }: { ses: S.ScanSession; onDone: () => void }) {
  const g = GUIDES[ses.kind], ring = useMemo(() => reopened(ses), [ses]);
  const [lap, setLap] = useState(() => ring.next() ?? 0);
  const [say, setSay] = useState<S.Say>("start");
  const [note, setNote] = useState(() => (ses.shots.some((s) => s.lap === lap) && !ring.done(lap) ? "No sé dónde te quedaste: da esta vuelta entera. Lo que ya tienes se guarda" : ""));
  const [no, setNo] = useState<S.NoCamera | null>(null);
  const [ready, setReady] = useState(false);
  const [auto, setAuto] = useState(true);
  const [err, setErr] = useState("");
  const [flash, setFlash] = useState(0);
  const [, again] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const limits = useRef<S.Limits>({ frames: false, motion: true });
  const live = useRef({ lap, auto, take: async (_hand: boolean) => {} });
  live.current.lap = lap;
  live.current.auto = auto;

  useEffect(() => {
    const cam = new S.Camera(), eye = new S.Watcher(), shoot = new S.Shooter(g.laps[live.current.lap]);
    const small = document.createElement("canvas"), ctx = small.getContext("2d", { willReadFrequently: true })!;
    const run = Date.now();
    let busy = false, off = false, worst = 0, last: S.Frame | null = null, told: S.Say = "start", toldAt = 0, cur = live.current.lap;
    const take = async (hand: boolean) => {
      if (busy || off || !last) return;
      busy = true; worst = 0;
      const f = last, n = live.current.lap, at = cam.at;
      try {
        const b = await cam.photo();
        if (!hand && worst > 0.03) { setSay("slower"); return; }             // se ha movido mientras la cámara la hacía
        if (!ses.camera) ses.camera = cam.model;
        await scans.addShot(ses, b, n, at, run);
        ring.add(n, at);
        shoot.shot(f);
        eye.mark();
        buzz(18);
        setFlash((v) => v + 1);
        setErr("");
        if (ring.done(n)) {
          const next = ring.next();
          buzz([30, 60, 30]);
          if (next === null) setNote("Las vueltas están hechas. Puedes terminar o añadir alguna más.");
          else if (next !== n) { live.current.lap = cur = next; shoot.start(g.laps[next]); setLap(next); setNote(g.laps[next].how); }
        } else setNote("");
        again((v) => v + 1);
      } catch (e) { setErr((e as Error).message || "No se ha podido guardar la foto."); }
      finally { busy = false; }
    };
    live.current.take = take;
    const tick = () => {
      const v = cam.video;
      if (off || !v.videoWidth || document.hidden) return;
      if (!cam.alive) { setNo("none"); return; }
      const k = 160 / Math.min(v.videoWidth, v.videoHeight), w = Math.round(v.videoWidth * k * 0.75), h = Math.round(v.videoHeight * k * 0.75);
      if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
      ctx.drawImage(v, 0, 0, w, h);
      last = { ...eye.see(S.toGray(ctx.getImageData(0, 0, w, h).data, w, h)), t: performance.now(), at: cam.at };
      worst = Math.max(worst, last.motion);
      if (cur !== live.current.lap) { cur = live.current.lap; shoot.start(g.laps[cur]); }
      const r = shoot.see(last);
      // un aviso se queda el tiempo de leerlo
      if (r.say !== told && (last.t - toldAt > 700 || r.say === "slower")) { told = r.say; toldAt = last.t; setSay(r.say); }
      if (r.shoot && live.current.auto && !busy) void take(false);
    };
    void cam.open().then((e) => {
      if (off) return;
      if (e) { setNo(e); return; }
      box.current?.prepend(cam.video);
      setReady(true);
      setTimeout(() => !off && again((v) => v + 1), 1700);
    });
    limits.current = cam.limits;
    const t = setInterval(tick, 90);
    return () => { off = true; clearInterval(t); cam.close(); };
  }, []);
  if (no) return <ByHand ses={ses} why={no} lap={lap} onDone={onDone} />;
  const calm = CALM.includes(say), l = g.laps[lap], hole = ring.done(lap) ? null : ring.hole(lap);
  const lost = [limits.current.frames && S.LOST.frames, !limits.current.motion && S.LOST.motion].filter(Boolean).join(" ");
  return (
    <div class="scan-view" ref={box}>
      <div class={"scan-frame" + (calm ? (say === "walk" && ses.shots.length ? " good" : "") : " warn")} style={{ width: `${g.frame.w * 100}vmin`, height: `${g.frame.h * 100}vmin` }} />
      <div class={"scan-flash" + (flash ? " on" : "")} key={flash} />
      <div class="top row">
        <button class="icon-btn" aria-label="Terminar" onClick={onDone}><Icon name="close" /></button>
        <div class="grow" style={{ textAlign: "center" }}><b>{l.name}</b><br /><span class="small">Vuelta {lap + 1} de {g.laps.length}</span></div>
        <button class={"chip" + (auto ? " on" : "")} aria-pressed={auto} onClick={() => setAuto(!auto)}>Sola</button>
      </div>
      <div class="low">
        <div class={"scan-say" + (calm ? "" : " warn")} role="status" aria-live="polite">
          {err || (!ready ? "Abriendo la cámara…" : !calm ? S.SAY[say] : note || (say === "walk" && !ses.shots.length ? l.how : say === "walk" && hole && ring.shots[lap].length > 12 ? "Parece que falta un lado. Sigue hasta cerrar el anillo" : S.SAY[say]))}
        </div>
        {lost && ses.shots.length < 3 && <div class="muted small" style={{ textAlign: "center", maxWidth: "340px" }}>{lost}</div>}
        <div class="scan-low-row">
          <RingView ring={ring} lap={lap} count={ses.shots.length} />
          <button class="scan-shot" aria-label="Hacer una foto" disabled={!ready} onClick={() => void live.current.take(true)} />
          <div style={{ display: "grid", gap: "8px", justifyItems: "end" }}>
            {g.laps.length > 1 && <button class="btn sm" onClick={() => { const n = (lap + 1) % g.laps.length; setLap(n); setNote(g.laps[n].how); }}>Otra vuelta</button>}
            <button class="btn sm" disabled={!ses.shots.length} onClick={onDone}>Terminar</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Sin acceso a la cámara desde aquí: las fotos se hacen con la del móvil, y se dice lo que se pierde. */
function ByHand({ ses, why, lap, onDone }: { ses: S.ScanSession; why: S.NoCamera; lap: number; onDone: () => void }) {
  const g = GUIDES[ses.kind];
  const [busy, setBusy] = useState("");
  const [bad, setBad] = useState(0);
  const [k, setK] = useState(lap);
  const add = async (e: Event) => {
    const el = e.target as HTMLInputElement, files = Array.from(el.files ?? []);
    let no = 0;
    for (const [i, f] of files.entries()) {
      setBusy(`Guardando ${i + 1} de ${files.length}…`);
      try { await scans.addShot(ses, await S.fromFile(f), k, null); } catch { no++; }
    }
    el.value = "";
    setBad(no);
    setBusy("");
  };
  return (
    <Page title={ses.name} onBack={onDone} foot={<button class="btn primary block" disabled={!ses.shots.length || !!busy} onClick={onDone}>Terminar</button>}>
      <div class="card" style={{ padding: "14px" }}>
        <b>{S.LOST.camera[why]}</b>
        <p class="muted small" style={{ margin: "6px 0 0" }}>Puedes hacer las fotos con la cámara del móvil. Se pierde el disparo solo y los avisos de luz, distancia y lados que faltan: cuéntalas tú.</p>
      </div>
      {S.PRIVATE.includes(ses.kind) && <p class="muted small" style={{ margin: 0 }}>Ojo: las que hagas con la cámara del móvil pueden quedarse también en su galería y en su copia en la nube. Bórralas de allí.</p>}
      <ol class="scan-steps">
        {g.laps.map((l, i) => <li><b>{l.name}</b>: {l.how} Unas {l.shots} fotos. <span class="muted">Llevas {ses.shots.filter((s) => s.lap === i).length}.</span></li>)}
      </ol>
      <div class="chips" style={{ padding: 0 }}>{g.laps.map((l, i) => <button class={"chip" + (k === i ? " on" : "")} onClick={() => setK(i)}>{l.name}</button>)}</div>
      <label class="btn block">Hacer una foto<input type="file" accept="image/*" capture="environment" hidden onChange={add} disabled={!!busy} /></label>
      <label class="btn block">Elegir fotos ya hechas<input type="file" accept="image/*" multiple hidden onChange={add} disabled={!!busy} /></label>
      <p class="muted small" role="status" style={{ margin: 0 }}>{busy || (bad ? `${bad} no se han podido abrir.` : `${ses.shots.length} fotos. Se guardan sin su ubicación.`)}</p>
    </Page>
  );
}

function Review({ ses, onBack, onMore, onSend, onGone }: { ses: S.ScanSession; onBack: () => void; onMore: () => void; onSend: () => void; onGone: () => void }) {
  const g = GUIDES[ses.kind];
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [, again] = useState(0);
  const ring = ringOf(ses);
  useEffect(() => {
    let off = false;
    void (async () => {
      for (const s of ses.shots) {                                            // pequeñas y de una en una: 60 fotos enteras no caben
        if (off) return;
        try {
          const im = await createImageBitmap(new Blob([await scans.photo(ses, s.file)], { type: "image/jpeg" }), { resizeWidth: 160, resizeQuality: "low" });
          const c = document.createElement("canvas");
          c.width = im.width; c.height = im.height;
          c.getContext("2d")!.drawImage(im, 0, 0);
          im.close();
          const u = c.toDataURL("image/jpeg", 0.7);
          if (!off) setUrls((o) => ({ ...o, [s.file]: u }));
        } catch { /* se ve el hueco */ }
      }
    })();
    return () => { off = true; };
  }, []);
  const todo = g.laps.map((l, i) => ({ l, i, n: ses.shots.filter((s) => s.lap === i).length })).filter(({ i }) => !ring.done(i));
  const drop = async (f: string) => {
    if (!confirm("¿Quitar esta foto?")) return;
    await scans.dropShot(ses, f);
    again((v) => v + 1);
  };
  const gone = async () => {
    if (!confirm("Se borran las fotos de este móvil para siempre. Lo que ya esté en el PC no se toca.")) return;
    await scans.remove(ses);
    onGone();
  };
  return (
    <Page title={ses.name} onBack={onBack} foot={<>
      <button class="btn primary block" disabled={!ses.shots.length} onClick={onSend}>Pasar al PC</button>
      <button class="btn block" onClick={onMore}>{ses.shots.length ? "Hacer más fotos" : "Abrir la cámara"}</button>
    </>}>
      <div class="row">
        <RingView ring={ring} lap={ring.next() ?? 0} count={ses.shots.length} />
        <div class="grow">
          <b>{ses.shots.length} fotos</b>
          {todo.length ? <p class="muted small" style={{ margin: "4px 0 0" }}>Parece que falta: {todo.map(({ l, n }) => `${l.name.toLowerCase()} (${n} de ${l.shots})`).join(", ")}. Se puede enviar igual; el PC te dirá con más seguridad lo que falta.</p>
            : <p class="muted small" style={{ margin: "4px 0 0" }}>Las vueltas están hechas.</p>}
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px" }}>
        {ses.shots.map((s, i) => (
          <button aria-label={`Foto ${i + 1}: quitar`} onClick={() => void drop(s.file)}
            style={{ aspectRatio: "1", borderRadius: "10px", border: 0, padding: 0, overflow: "hidden", background: "var(--surface-2)" }}>
            {urls[s.file] && <img src={urls[s.file]} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
          </button>
        ))}
      </div>
      <button class="btn ghost sm" onClick={gone}><Icon name="trash" size={18} /> Borrar este escaneo del móvil</button>
    </Page>
  );
}

interface Detector { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]>; }
declare const BarcodeDetector: { new (o: { formats: string[] }): Detector } | undefined;

function Send({ ses, onBack, onGone }: { ses: S.ScanSession; onBack: () => void; onGone: () => void }) {
  const [code, setCode] = useState("");
  const [look, setLook] = useState(false);
  const [busy, setBusy] = useState("");
  const [bar, setBar] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const stop = useRef(false), box = useRef<HTMLDivElement>(null);
  const person = S.PRIVATE.includes(ses.kind), can = typeof BarcodeDetector !== "undefined";
  useEffect(() => () => { stop.current = true; }, []);

  useEffect(() => {
    if (!look) return;
    const cam = new S.Camera();
    let off = false;
    void cam.open().then(async (e) => {
      if (e || off) { setLook(false); if (e) setMsg({ ok: false, text: S.LOST.camera[e] }); return; }
      cam.video.style.cssText = "width:100%;border-radius:18px";
      box.current?.append(cam.video);
      const d = new BarcodeDetector!({ formats: ["qr_code"] });
      while (!off) {
        const got = await d.detect(cam.video).catch(() => []);
        const hit = got.map((x) => x.rawValue).find(S.parsePairing);
        if (hit && !off) { setCode(hit); setLook(false); void send(hit); return; }
        await new Promise((r) => setTimeout(r, 200));
      }
    });
    return () => { off = true; cam.close(); };
  }, [look]);

  const to = S.parsePairing(code);
  const send = async (c: string) => {
    const p = S.parsePairing(c);
    if (!p || busy) return;
    setMsg(null); setBusy("Enviando…"); setBar(0);
    stop.current = false;
    try {
      const r = await S.sendToPc(scans.info(ses, platform.deviceName()), (f) => scans.photo(ses, f), p,
        { put: platform.kind === "web" ? S.webPut : S.nativePut, cancelled: () => stop.current, progress: (d, n) => { setBusy(`Enviando: ${d} de ${n}`); setBar(d / n); } });
      if (r.have >= r.of) { ses.sent = ses.shots.length; await scans.save(ses); }
      setMsg({ ok: r.have >= r.of, text: r.text });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy("");
  };
  const file = async () => {
    setMsg(null); setBusy("Preparando el archivo…"); setBar(0);
    try {
      const b = await S.pack(scans.info(ses, platform.deviceName()), (f) => scans.photo(ses, f), to ?? undefined, setBar);
      const how = await platform.share([new File([b], `${ses.name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "Escaneo"}.pfscan`, { type: "application/octet-stream" })]);
      if (how !== "cancelled") setMsg({ ok: true, text: "Pasa ese archivo al PC y ábrelo en «Escanear › Abrir un archivo del móvil»." });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy("");
  };
  const gone = async () => { await scans.remove(ses); onGone(); };
  return (
    <Page title="Pasar al PC" onBack={() => { stop.current = true; onBack(); }}>
      <ol class="scan-steps">
        <li>En el PC, abre PhootFlow › LIBRARY › Añadir › «Escanear un objeto…» y elige {GUIDES[ses.kind].name}. Saldrá un código QR.</li>
        <li>El móvil y el PC tienen que estar en la misma Wi-Fi.</li>
        <li>{can ? "Lee aquí el código." : "Apunta al código con la cámara del móvil, copia el texto que sale y pégalo aquí."}</li>
      </ol>
      {can && !busy && <button class="btn primary block" onClick={() => setLook(!look)}>{look ? "Cerrar la cámara" : "Leer el código del PC"}</button>}
      <div ref={box} />
      <textarea class="field scan-code" placeholder="O pega aquí el código" value={code} spellcheck={false} autocomplete="off" aria-label="Código del PC"
        onInput={(e) => setCode((e.target as HTMLTextAreaElement).value)} />
      {code.trim() && !to && <div class="error">Ese texto no es un código de PhootFlow. Cópialo entero, desde «http».</div>}
      <button class={"btn block" + (can ? "" : " primary")} disabled={!to || !!busy} onClick={() => void send(code)}>Enviar por la Wi-Fi</button>
      <button class="btn ghost block" disabled={!!busy || (person && !to)} onClick={file}>Enviar como archivo</button>
      {person && !to && <p class="muted small" style={{ margin: 0 }}>Para un archivo también hace falta el código del PC: va cifrado solo para él.</p>}
      {busy && <div role="status"><div class="muted">{busy}</div><div class="progress" style={{ width: "100%" }}><div style={{ width: `${bar * 100}%` }} /></div>
        <button class="btn ghost sm" onClick={() => { stop.current = true; }}>Parar</button></div>}
      {msg && <div class={msg.ok ? "card" : "error"} style={msg.ok ? { padding: "14px" } : undefined} role="status">{msg.text}</div>}
      {ses.sent >= ses.shots.length && ses.shots.length > 0 && <button class={"btn block" + (person ? " primary" : "")} onClick={gone}>Ya está en el PC: borrarlo del móvil</button>}
    </Page>
  );
}
