// Moda (FASHION en el móvil): abre una prenda exportada desde PhootFlow de escritorio (Fashion › Móvil › «Exportar
// la prenda para el móvil…»), la enseña en 3D tal como cayó allí y deja cambiar color, combinaciones, lavado, forro,
// arrugas y el sitio, tamaño y giro del arte, o añadir imágenes. «Enviar al PC» devuelve el mismo archivo con los
// cambios; en el escritorio, Móvil › «Traer los cambios del móvil…». Aquí no se simula ni se repinta el arte.
import { useEffect, useRef, useState } from "preact/hooks";
import { fashion as F, platform, setUnsavedWork } from "@phootflow/core";
import { Icon } from "@phootflow/core/ui";
import { PSlider, Sheet } from "./ui";

type Tab = "color" | "wash" | "wrinkles" | "art";
const TABS: [Tab, string, string][] = [["color", "palette", "Color"], ["wash", "color", "Lavado"], ["wrinkles", "styles", "Arrugas"], ["art", "image", "Arte"]];
const WRINKLES: [string, string][] = [["none", "Ninguna"], ["soft", "Suaves"], ["strong", "Fuertes"]];
const VIEWS: [string, number, number][] = [["Frente", 0, 4], ["Tres cuartos", 35, 10], ["Lado", 90, 4], ["Espalda", 180, 4]];
const SWATCHES = ["#F4F4F1", "#111111", "#1D3557", "#C8102E", "#2A9D8F", "#E9C46A", "#6D597A", "#8D99AE", "#3A5A40", "#F28482"];

interface Snap { state: F.GarmentState; added: F.Added[]; bytes: Uint8Array[]; colorway: string | null }

export function Fashion({ onOpen }: { onOpen: (open: boolean) => void }) {
  const [g, setG] = useState<F.Garment | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("color");
  const [piece, setPiece] = useState<string | null>(null);      // null = toda la prenda
  const [layer, setLayer] = useState<string | null>(null);
  const [tick, setTick] = useState(0);                            // repintar tras cambiar el estado
  const [hist, setHist] = useState<Snap[]>([]);
  const [idx, setIdx] = useState(0);
  const [sheet, setSheet] = useState<"" | "close">("");
  const [toast, setToast] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<F.GarmentViewer | null>(null);
  const images = useRef<F.Images>(new Map());
  const fileIn = useRef<HTMLInputElement>(null);
  const imgIn = useRef<HTMLInputElement>(null);
  const gRef = useRef(g);
  gRef.current = g;
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(""), 1800); };
  const dirty = !!g && F.changed(g);

  useEffect(() => { onOpen(!!g); setUnsavedWork(dirty); }, [!!g, dirty]);
  useEffect(() => () => { viewer.current?.dispose(); setUnsavedWork(false); }, []);

  // ---- abrir
  const open = async (file: File) => {
    setBusy(true); setError("");
    try {
      const gm = F.parse(await file.arrayBuffer());
      images.current = await F.loadImages(gm);
      setFileName(file.name);
      setPiece(null); setLayer(null); setTab("color");
      setHist([snap(gm)]); setIdx(0);
      setG(gm);
    } catch (e) {
      setError((e as Error).message || "No se pudo abrir la prenda.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!g || !canvas.current) return;
    try {
      viewer.current ??= new F.GarmentViewer(canvas.current);
      viewer.current.load(g);
      for (const p of g.pieces) refreshArt(p.head.id);
    } catch (e) {
      setError((e as Error).message);
    }
    const ro = new ResizeObserver(() => viewer.current?.request());
    ro.observe(canvas.current);
    return () => ro.disconnect();
  }, [g]);

  const refreshArt = (pid: string) => {
    const gm = gRef.current, v = viewer.current;
    const p = gm?.pieces.find((x) => x.head.id === pid);
    if (!gm || !v || !p) return;
    const art = F.composePiece(gm, p, images.current);
    v.setArt(pid, art?.canvas ?? null, art?.rect ?? null);
  };

  // ---- historial (estado + añadidas)
  const snap = (gm: F.Garment): Snap => ({ state: F.clone(gm.head.state), added: F.clone(gm.head.added), bytes: [...gm.addedBytes], colorway: gm.head.colorway });
  const commit = (label: string) => {
    const gm = gRef.current;
    if (!gm) return;
    const h = [...hist.slice(0, idx + 1), snap(gm)].slice(-60);
    setHist(h); setIdx(h.length - 1);
    void label;
    setTick((t) => t + 1);
  };
  const go = (i: number) => {
    const gm = gRef.current, s = hist[i];
    if (!gm || !s) return;
    gm.head.state = F.clone(s.state); gm.head.added = F.clone(s.added); gm.addedBytes = [...s.bytes]; gm.head.colorway = s.colorway;
    setIdx(i);
    viewer.current?.setWrinkles(gm.head.state.wrinkles);
    for (const p of gm.pieces) refreshArt(p.head.id);
    setTick((t) => t + 1);
  };

  const live = () => { viewer.current?.request(); setTick((t) => t + 1); };

  // ---- 3D: girar con un dedo, acercar con dos
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const onDown = (e: PointerEvent) => { (e.target as Element).setPointerCapture(e.pointerId); pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch.current = 0; };
  const onMove = (e: PointerEvent) => {
    const m = pts.current, prev = m.get(e.pointerId);
    if (!prev || !viewer.current) return;
    m.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (m.size === 1) viewer.current.orbit(e.clientX - prev.x, e.clientY - prev.y);
    else if (m.size === 2) {
      const [a, b] = [...m.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current) viewer.current.zoom(d / pinch.current);
      pinch.current = d;
    }
  };
  const onUp = (e: PointerEvent) => { pts.current.delete(e.pointerId); pinch.current = 0; };
  const onWheel = (e: WheelEvent) => { e.preventDefault(); viewer.current?.zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1); };

  // ---- enviar al PC / imagen
  const send = async () => {
    if (!g) return;
    const name = (fileName || g.head.garment.name + F.EXT).replace(/(\.pfgarment)?$/i, F.EXT);
    const file = new File([F.serialize(g) as BlobPart], name, { type: "application/octet-stream" });
    const r = await platform.share([file], `${g.head.garment.name} · PhootFlow Moda`);
    if (r === "cancelled") return;
    g.initial = F.clone(g.head.state);
    setTick((t) => t + 1);
    flash(r === "saved" ? "Guardada. Tráela al PC con Móvil › «Traer los cambios del móvil…»." : "Enviada. En el PC: Móvil › «Traer los cambios del móvil…».");
  };
  const photo = async () => {
    const b = await viewer.current?.snapshot();
    if (!b || !g) return;
    await platform.share([new File([b], `${g.head.garment.name}.png`, { type: "image/png" })]);
  };

  const close = () => { viewer.current?.dispose(); setG(null); setSheet(""); setFileName(""); };

  if (!g) {
    return (
      <div class="screen fashion lib">
        <div class="lib-empty">
          <Icon name="shirt" size={56} />
          <h1>Moda</h1>
          <p class="muted">Abre una prenda de PhootFlow para el PC (Fashion › Móvil › «Exportar la prenda para el móvil…»).
            Aquí la ves en 3D y cambias el color, el lavado, las arrugas y el arte; luego la envías de vuelta.</p>
          <button class="btn primary" disabled={busy} onClick={() => fileIn.current?.click()}>
            {busy ? <div class="spinner sm" /> : <Icon name="library" size={18} />}Abrir prenda
          </button>
          {error && <p class="fa-error">{error}</p>}
        </div>
        <input ref={fileIn} type="file" accept=".pfgarment,application/octet-stream" hidden
          onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ""; if (f) void open(f); }} />
      </div>
    );
  }

  const st = g.head.state;
  const pieces = g.pieces.filter((p) => p.head.id !== "label_in");
  const hasHood = g.pieces.some((p) => p.head.id.startsWith("hood"));
  const curPiece = piece ? g.pieces.find((p) => p.head.id === piece) ?? null : null;
  const color = curPiece ? F.pieceColor(g, curPiece) : st.color;
  const setSel = (pid: string | null) => {
    setPiece(pid); setLayer(null);
    if (viewer.current) { viewer.current.selected = pid; viewer.current.request(); }
  };

  return (
    <div class="screen fashion">
      <div class="topbar">
        <button class="icon-btn" onClick={() => (dirty ? setSheet("close") : close())} aria-label="Cerrar la prenda"><Icon name="back" /></button>
        <div class="title">
          <span class="ellipsis">{g.head.garment.name}</span>
          <span class="sub-t">{g.head.project.name} · talla {g.head.garment.size}</span>
        </div>
        <button class="icon-btn plain" disabled={idx <= 0} onClick={() => go(idx - 1)} aria-label="Deshacer"><Icon name="undo" size={18} /></button>
        <button class="icon-btn plain" disabled={idx >= hist.length - 1} onClick={() => go(idx + 1)} aria-label="Rehacer"><Icon name="redo" size={18} /></button>
        <button class="btn primary sm" onClick={() => void send()}>Enviar al PC</button>
      </div>

      <div class="stage fa-stage">
        <canvas ref={canvas} class="fa-canvas" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel} />
        {error && <div class="stage-msg"><p class="fa-error">{error}</p></div>}
        <div class="fa-views">
          {VIEWS.map(([n, y, p]) => <button class="chip" onClick={() => viewer.current?.setView(y, p)}>{n}</button>)}
          <button class="chip" onClick={() => viewer.current?.fit()} aria-label="Encuadrar"><Icon name="target" size={16} /></button>
          <button class="chip" onClick={() => void photo()} aria-label="Compartir imagen"><Icon name="share" size={16} /></button>
        </div>
        {tab === "art" && curPiece && (
          <PiecePlan key={curPiece.head.id + ":" + tick} g={g} piece={curPiece} images={images.current} layer={layer} setLayer={setLayer}
            onLive={() => refreshArt(curPiece.head.id)} onCommit={() => commit("Mover arte")} />
        )}
      </div>

      <div class="chips fa-pieces">
        <button class={"chip" + (piece == null ? " on" : "")} onClick={() => setSel(null)}>Toda la prenda</button>
        {pieces.map((p) => (
          <button class={"chip" + (piece === p.head.id ? " on" : "")} onClick={() => setSel(p.head.id)}>
            <span class="dot-c" style={{ background: F.pieceColor(g, p) }} />{p.head.name}
          </button>
        ))}
      </div>

      <div class="panel fa-panel">
        {tab === "color" && (
          <>
            <div class="sub">{curPiece ? `Color de ${curPiece.head.name.toLowerCase()}` : "Color de la prenda"}</div>
            <div class="fa-swatches">
              {SWATCHES.map((c) => (
                <button class={"fa-sw" + (c === color ? " on" : "")} style={{ background: c }} aria-label={c}
                  onClick={() => { F.setColor(g, c, piece ?? undefined); live(); commit("Color"); }} />
              ))}
              <label class="fa-sw fa-pick" aria-label="Otro color">
                <Icon name="dropper" size={16} />
                <input type="color" value={color} onInput={(e) => { F.setColor(g, (e.target as HTMLInputElement).value, piece ?? undefined); live(); }}
                  onChange={() => commit("Color")} />
              </label>
            </div>
            {curPiece && st.pieces[curPiece.head.id] && (
              <div class="chips"><button class="chip" onClick={() => { F.clearPieceColor(g, curPiece.head.id); live(); commit("Color"); }}>Como la prenda</button></div>
            )}
            {g.head.colorways.length > 0 && !curPiece && (
              <>
                <div class="sub">Combinaciones</div>
                <div class="chips">
                  {g.head.colorways.map((c) => (
                    <button class={"chip" + (g.head.colorway === c.id ? " on" : "")} onClick={() => { F.applyColorway(g, c.id); live(); commit("Combinación"); }}>
                      {c.swatches.slice(0, 4).map((s) => <span class="dot-c" style={{ background: s }} />)}{c.name}
                    </button>
                  ))}
                </div>
                <p class="hint">Los colores del arte de una combinación se ven en el PC al traer los cambios.</p>
              </>
            )}
            {hasHood && !curPiece && (
              <>
                <div class="sub">Forro de la capucha</div>
                <div class="fa-swatches">
                  <button class={"fa-sw fa-none" + (!st.lining ? " on" : "")} aria-label="Sin forro" onClick={() => { st.lining = null; live(); commit("Forro"); }}><Icon name="close" size={14} /></button>
                  {SWATCHES.map((c) => (
                    <button class={"fa-sw" + (c === st.lining ? " on" : "")} style={{ background: c }} aria-label={c}
                      onClick={() => { st.lining = c; live(); commit("Forro"); }} />
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {tab === "wash" && (
          <>
            <div class="chips" style={{ paddingTop: "8px" }}>
              {g.head.washes.map(([id, name]) => (
                <button class={"chip" + (st.wash.id === id ? " on" : "")} onClick={() => { st.wash = { ...st.wash, id }; live(); commit("Lavado"); }}>{name}</button>
              ))}
            </div>
            {st.wash.id !== "none" && (
              <PSlider label="Intensidad" min={0} max={100} def={60} value={Math.round(st.wash.amount * 100)}
                onInput={(v) => { st.wash = { ...st.wash, amount: v / 100 }; live(); }} onCommit={() => commit("Lavado")} />
            )}
          </>
        )}
        {tab === "wrinkles" && (
          <>
            <div class="chips" style={{ paddingTop: "8px" }}>
              {WRINKLES.map(([id, name]) => (
                <button class={"chip" + (st.wrinkles === id ? " on" : "")} onClick={() => { st.wrinkles = id; viewer.current?.setWrinkles(id); commit("Arrugas"); }}>{name}</button>
              ))}
            </div>
            <p class="hint">La caída es la del PC ({g.head.garment.pose === "hanging" ? "colgada en percha" : g.head.garment.pose === "relaxed" ? "brazos bajados" : "puesta"}).</p>
          </>
        )}
        {tab === "art" && (
          <ArtPanel g={g} piece={curPiece} images={images.current} layer={layer} setLayer={setLayer}
            onChange={(pid) => refreshArt(pid)} onCommit={commit}
            onAdd={() => imgIn.current?.click()} pickPiece={() => setSel(pieces.find((p) => p.head.role === "front" || p.head.id === "front")?.head.id ?? pieces[0]?.head.id ?? null)} />
        )}
      </div>

      <nav class="tabs" aria-label="Herramientas">
        {TABS.map(([t, ico, name]) => (
          <button class={"tab" + (tab === t ? " on" : "")} onClick={() => setTab(t)}><Icon name={ico} size={20} />{name}</button>
        ))}
      </nav>

      <input ref={imgIn} type="file" accept="image/png,image/jpeg" hidden onChange={async (e) => {
        const inp = e.target as HTMLInputElement, f = inp.files?.[0];
        inp.value = "";
        if (!f || !curPiece) return;
        try {
          const [x0, y0, x1, y1] = curPiece.rect;
          F.addImage(g, curPiece.head.id, f.name.replace(/\.\w+$/, ""), new Uint8Array(await f.arrayBuffer()), (x0 + x1) / 2, (y0 + y1) / 2 + (y1 - y0) * 0.15, Math.min(250, (x1 - x0) * 0.4));
          await F.loadAdded(g, images.current);
          setLayer(F.ADDED + (g.head.added.length - 1));
          refreshArt(curPiece.head.id);
          commit("Añadir imagen");
        } catch (err) {
          flash((err as Error).message);
        }
      }} />

      {sheet === "close" && (
        <Sheet title="¿Cerrar sin enviar?" onClose={() => setSheet("")}>
          <p class="muted">Los cambios de esta prenda no se han enviado al PC. Si la cierras, se pierden.</p>
          <button class="btn primary" onClick={() => { setSheet(""); void send(); }}>Enviar al PC</button>
          <button class="btn" onClick={close}>Cerrar sin enviar</button>
        </Sheet>
      )}
      {toast && <div class="toast">{toast}</div>}
    </div>
  );
}

/** Capas de la pieza elegida: elegir, ver u ocultar, tamaño y giro, añadir y quitar imágenes. */
function ArtPanel({ g, piece, images, layer, setLayer, onChange, onCommit, onAdd, pickPiece }: {
  g: F.Garment; piece: F.Piece | null; images: F.Images; layer: string | null; setLayer: (id: string | null) => void;
  onChange: (pid: string) => void; onCommit: (label: string) => void; onAdd: () => void; pickPiece: () => void;
}) {
  if (!piece) {
    return (
      <div class="fa-empty">
        <p class="hint">Elige una pieza para ver su arte en plano y moverlo con el dedo.</p>
        <div class="chips"><button class="chip" onClick={pickPiece}>Delantero</button></div>
      </div>
    );
  }
  const layers = F.artLayers(g, images, piece.head.id);
  const al = layers.find((a) => a.L.id === layer) ?? null;
  const upd = (patch: Partial<F.LayerState>) => { if (al) { F.updateLayer(g, al, patch); onChange(piece.head.id); } };
  return (
    <>
      <div class="chips" style={{ paddingTop: "8px" }}>
        {layers.map((a) => (
          <button class={"chip" + (a.L.id === layer ? " on" : "") + (a.st.visible ? "" : " fa-off")} onClick={() => setLayer(a.L.id)}>
            {a.added != null ? <Icon name="plus" size={14} /> : null}{a.L.name || "Capa"}
          </button>
        ))}
        <button class="chip" onClick={onAdd}><Icon name="image" size={16} />Añadir imagen</button>
      </div>
      {!layers.length && <p class="hint">Esta pieza no tiene arte. Añade una imagen PNG o JPEG.</p>}
      {al && !al.L.fixed && (
        <>
          <PSlider label="Ancho" min={10} max={600} def={al.L.w} value={Math.round(al.st.w)} fmt={(v) => `${(v / 10).toFixed(1).replace(".", ",")} cm`}
            onInput={(v) => upd({ w: v })} onCommit={() => onCommit("Ancho")} />
          <PSlider label="Giro" min={-180} max={180} def={al.added != null ? 0 : al.L.rot} value={Math.round(al.st.rot)} fmt={(v) => `${Math.round(v)}°`}
            onInput={(v) => upd({ rot: v })} onCommit={() => onCommit("Giro")} />
        </>
      )}
      {al && (
        <div class="chips">
          {al.added == null && (
            <button class="chip" onClick={() => { F.setLayer(g, al.L, { visible: !al.st.visible }); onChange(piece.head.id); onCommit("Ver capa"); }}>
              <Icon name={al.st.visible ? "eye" : "eyeOff"} size={16} />{al.st.visible ? "Ocultar" : "Mostrar"}
            </button>
          )}
          {al.added != null && (
            <button class="chip" onClick={() => { F.removeAdded(g, al.added!); rebuildAdded(g, images); setLayer(null); onChange(piece.head.id); onCommit("Quitar imagen"); }}>
              <Icon name="trash" size={16} />Quitar
            </button>
          )}
          {al.L.fixed && <span class="hint">Los ribetes van pegados a su borde.</span>}
        </div>
      )}
    </>
  );
}

/** Tras quitar una añadida, las imágenes de las siguientes cambian de índice. */
function rebuildAdded(g: F.Garment, images: F.Images) {
  const keep = [...images.entries()].filter(([k]) => !k.startsWith(F.ADDED));
  images.clear();
  for (const [k, v] of keep) images.set(k, v);
  void Promise.all(g.addedBytes.map(async (b, i) => {
    try { images.set(F.ADDED + i, await createImageBitmap(new Blob([b as BlobPart]))); } catch { /* imagen dañada */ }
  }));
}

/** La pieza en plano sobre el 3D: el arte se arrastra con el dedo (en mm del patrón). */
function PiecePlan({ g, piece, images, layer, setLayer, onLive, onCommit }: {
  g: F.Garment; piece: F.Piece; images: F.Images; layer: string | null; setLayer: (id: string | null) => void;
  onLive: () => void; onCommit: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef({ s: 1, ox: 0, oy: 0 });
  const drag = useRef<{ id: number; al: F.ArtLayer; x: number; y: number; lx: number; ly: number } | null>(null);
  const draw = () => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    c.width = Math.round(c.clientWidth * dpr); c.height = Math.round(c.clientHeight * dpr);
    const ctx = c.getContext("2d")!;
    const [x0, y0, x1, y1] = piece.rect;
    const s = Math.min(c.width / (x1 - x0), c.height / (y1 - y0)) * 0.88;
    const ox = (c.width - (x1 - x0) * s) / 2, oy = (c.height - (y1 - y0) * s) / 2;
    view.current = { s: s / dpr, ox: ox / dpr, oy: oy / dpr };
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(s, 0, 0, s, ox - x0 * s, oy + y1 * s);
    F.outlinePath(ctx, piece.head.outline);
    ctx.fillStyle = F.pieceColor(g, piece);
    ctx.fill();
    ctx.save();
    ctx.clip();
    F.drawLayers(ctx, F.artLayers(g, images, piece.head.id));
    ctx.restore();
    ctx.lineWidth = 1.5 / s;
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    F.outlinePath(ctx, piece.head.outline);
    ctx.stroke();
    const al = F.artLayers(g, images, piece.head.id).find((a) => a.L.id === layer);
    if (al && al.L.box && !al.L.fixed) {
      ctx.save();
      const [a, b, cc, d, e, f] = F.layerMatrix(al.L, al.st);
      ctx.transform(a, b, cc, d, e, f);
      const [bx0, by0, bx1, by1] = al.L.box;
      ctx.lineWidth = 2 / (s * Math.hypot(a, b));
      ctx.setLineDash([8 / s, 6 / s]);
      ctx.strokeStyle = "#f50d8a";
      ctx.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);
      ctx.restore();
    }
  };
  useEffect(draw);
  const toMM = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect(), { s, ox, oy } = view.current;
    return { x: (e.clientX - r.left - ox) / s + piece.rect[0], y: piece.rect[3] - (e.clientY - r.top - oy) / s };
  };
  const down = (e: PointerEvent) => {
    const p = toMM(e);
    const hit = F.artLayers(g, images, piece.head.id).reverse().find((a) => !a.L.fixed && a.st.visible && F.hitLayer(a.L, a.st, p.x, p.y));
    if (!hit) { setLayer(null); return; }
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    setLayer(hit.L.id);
    drag.current = { id: e.pointerId, al: hit, x: p.x, y: p.y, lx: hit.st.x, ly: hit.st.y };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    e.stopPropagation();
    const p = toMM(e);
    F.updateLayer(g, d.al, { x: d.lx + p.x - d.x, y: d.ly + p.y - d.y });
    onLive();
    draw();
  };
  const up = (e: PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    onCommit();
  };
  return <canvas ref={ref} class="fa-plan" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />;
}
