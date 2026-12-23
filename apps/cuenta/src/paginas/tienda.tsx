/**
 * Precios y Compra (licencias-web, D-274; lámina WebPrecios aprobada). La tarifa y cada total los da la función
 * `tienda` (`precios`, `presupuesto`): aquí no se suma nada. Comprar = `tienda comprar {familias, periodo}`; si ya
 * paga, añadir se cobra ya (la parte que falta) y quitar va al final del periodo.
 */
import { useEffect, useMemo, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { api, Aviso, Boton, Cabecera, Enlace, useRuta, WEB } from "../app";
import { ApiError, fecha } from "../api";
import { cadaCuanto, cambio, ERRORES_TIENDA, euros, familiasDe, fraseDescuentos, lineaDescuento, lista, sufijo } from "../tienda";
import type { MisLicencias, Oferta, Periodo, Presupuesto, Tarifa } from "../tienda";

const textoError = (e: unknown) => e instanceof ApiError ? (ERRORES_TIENDA[e.code] ||
  (e.status === 503 ? ERRORES_TIENDA.proveedor : "No se ha podido hacer. Inténtalo otra vez."))
  : "No se ha podido hacer. Inténtalo otra vez.";

function useTarifa() {
  const [t, setT] = useState<Tarifa | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.tiendaPublica("precios").then((r) => r.tarifa ? setT(r.tarifa) : setError("Los precios no están disponibles ahora mismo."))
      .catch(() => setError("Los precios no están disponibles ahora mismo."));
  }, []);
  return { t, error };
}

/** El total de lo elegido, pedido al servidor cada vez que cambia. */
function usePresupuesto(familias: string[], periodo: Periodo) {
  const [p, setP] = useState<Presupuesto | null>(null);
  const [error, setError] = useState("");
  const clave = familias.join(",") + "|" + periodo;
  useEffect(() => {
    if (!familias.length) { setP(null); setError(""); return; }
    let vivo = true;
    api.tiendaPublica("presupuesto", { familias, periodo }).then((r) => vivo && (setP(r), setError("")))
      .catch((e) => vivo && (setP(null), setError(textoError(e))));
    return () => { vivo = false; };
  }, [clave]);
  return { p, error };
}

function Interruptor(p: { periodo: Periodo; set: (p: Periodo) => void }) {
  return (
    <div class="seg" role="group" aria-label="Periodo">
      {(["mensual", "anual"] as Periodo[]).map((x) => (
        <button type="button" key={x} class={p.periodo === x ? "on" : ""} aria-pressed={p.periodo === x}
          onClick={() => p.set(x)}>{x === "mensual" ? "Mensual" : "Anual"}</button>
      ))}
    </div>
  );
}

function Proximamente() {
  return <span class="pill">Próximamente</span>;
}

export function Modulos(p: { nombres: string[] }) {
  return <div class="mods">{p.nombres.map((m) => <span key={m} class="mod"><i class={"mi " + m.toLowerCase()} />{m}</span>)}</div>;
}

/** El resumen «Tu plan» con lo que dice el servidor. */
export function TuPlan(p: { pre: Presupuesto | null; error?: string; vacio?: string }) {
  if (p.error) return <Aviso tipo="err">{p.error}</Aviso>;
  if (!p.pre) return <p class="muted small">{p.vacio || "Elige al menos una familia."}</p>;
  const d = lineaDescuento(p.pre);
  return (
    <div class="plan">
      <div class="small fuerte">Tu plan</div>
      {p.pre.lineas.map((l) => <div class="lin" key={l.producto}><span>{l.nombre}</span><span>{euros(l.cent)}</span></div>)}
      {d && <div class="lin verde"><span>{d}</span><span>{euros(-p.pre.descuento_cent, true)}</span></div>}
      {p.pre.supera_completo && <div class="lin verde"><span>Nunca pagas más que Completo</span><span /></div>}
      <div class="total"><span class="muted small">{cadaCuanto(p.pre.periodo)}</span>
        <strong>{euros(p.pre.total_cent)}</strong></div>
      {p.pre.periodo === "anual" && <div class="small muted">Pagas {p.pre.meses} meses y usas 12.</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Precios
export function Precios() {
  const { ruta, ir } = useRuta();
  const { t, error } = useTarifa();
  const [periodo, setPeriodo] = useState<Periodo>(ruta.q.get("p") === "anual" ? "anual" : "mensual");
  const [elegidas, setElegidas] = useState<string[] | null>(null);
  useEffect(() => {
    if (t && elegidas === null) {
      const de = familiasDe(ruta.q.get("f"), t);
      setElegidas(de.length ? de : [t.oferta.find((o) => o.papel === "familia" && o.estado === "venta")!.producto]);
    }
  }, [t]);
  const fams = elegidas ?? [];
  const { p, error: perr } = usePresupuesto(fams, periodo);
  const ejemplos = useMemo(() => t ? t.oferta.filter((o) => o.papel === "familia" && o.estado === "venta")
    .map((_, i, xs) => xs.slice(0, i + 1).map((o) => o.producto)) : [], [t]);

  if (error) return <Pagina><Aviso tipo="err">{error}</Aviso></Pagina>;
  if (!t) return <Pagina><p class="muted">Cargando…</p></Pagina>;
  const of = (papel: string) => t.oferta.filter((o) => o.papel === papel);
  const completo = of("completo")[0];
  const marcar = (o: Oferta) => o.estado === "venta" &&
    setElegidas(fams.includes(o.producto) ? fams.filter((x) => x !== o.producto)
      : t.oferta.filter((x) => x.producto === o.producto || fams.includes(x.producto)).map((x) => x.producto));
  const comprar = () => ir(`/comprar?f=${fams.join(",")}&p=${periodo}`);
  const desc = fraseDescuentos(t.descuentos);

  return (
    <Pagina>
      <div class="precios">
        <div class="cab-precios">
          <div><h1>Elige lo que usas</h1><p class="muted mt8">{desc}</p></div>
          <Interruptor periodo={periodo} set={setPeriodo} />
        </div>
        <div class="rej-precios">
          <div class="col-izq">
            <div class="gratis">
              <strong class="cero">0 €</strong><span class="fuerte">Versión gratuita</span>
              <span class="muted small crece">Todos los módulos, sin marca de agua. Exporta hasta 2048 px.</span>
              <Enlace to="/registro" class="btn sm">Empezar gratis</Enlace>
            </div>
            <div class="familias">
              {of("familia").map((o) => {
                const on = fams.includes(o.producto);
                const prox = o.estado !== "venta";
                return (
                  <label key={o.producto} class={"fam" + (on ? " on" : "") + (prox ? " prox" : "")}>
                    <div class="fila-fam">
                      {!prox && <input type="checkbox" checked={on} onChange={() => marcar(o)} />}
                      <span class="fuerte">{o.nombre}</span>
                      <span class="derecha">{prox ? <Proximamente /> :
                        <><strong>{euros(t.familia_cent)}</strong> <span class="muted small">al mes</span></>}</span>
                    </div>
                    <p class="muted small">{o.resumen}</p>
                    <Modulos nombres={o.modulos} />
                  </label>
                );
              })}
            </div>
            {completo && (
              <div class="fam ancha prox">
                <div class="fila-fam"><span class="fuerte">{completo.nombre}</span>
                  <span class="derecha"><strong>{euros(t.completo_cent)}</strong> {completo.estado !== "venta" && <Proximamente />}</span></div>
                <p class="muted small">Todas las familias y todos los espacios. Nunca pagarás más de {euros(t.completo_cent)} al mes.</p>
              </div>
            )}
            <div class="espacios mt16">
              <div class="fila"><span class="fuerte">Espacios para tu oficio</span>
                <span class="muted small">{euros(t.espacio_cent)} al mes cada uno</span>
                {of("espacio").every((e) => e.estado !== "venta") && <Proximamente />}</div>
              {of("familia").map((f) => {
                const es = of("espacio").filter((e) => e.sobre.includes(f.producto));
                return es.length ? <p key={f.producto} class="muted small">Con {f.nombre}: {lista(es.map((e) => e.nombre))}.</p> : null;
              })}
            </div>
          </div>
          <aside class="col-der">
            <div class="caja">
              <TuPlan pre={p} error={perr} />
              <Boton tipo="primary block mt16" disabled={!p} onClick={comprar}>Comprar</Boton>
              <p class="small muted mt8">Cancela cuando quieras. Vale para {t.pcs} PC.</p>
            </div>
            <div class="caja mt16">
              <div class="fuerte">Pruébalo todo {t.prueba_dias} días</div>
              <p class="small muted mt8">Sin tarjeta. Al acabar, sigues con la versión gratuita.</p>
              <a class="btn block mt12" href={WEB + "/#descargar"}>Probar gratis</a>
            </div>
          </aside>
        </div>

        <h2 class="mt24">Gratis o de pago</h2>
        <table class="comparar mt12">
          <thead><tr><th /><th>Versión gratuita</th><th>De pago</th></tr></thead>
          <tbody>
            <tr><th>Módulos</th><td>Todos, también los de 3D</td><td>Tus familias, sin límites; los demás, como en la gratuita</td></tr>
            <tr><th>Exportar fotos y diseños</th><td>Hasta 2048 px, sin marca de agua</td><td>A tamaño completo</td></tr>
            <tr><th>Imprenta y taller</th><td>No</td><td>PDF de imprenta, paños, ficha técnica, DTF y láser</td></tr>
            <tr><th>Vectores y 3D para producción</th><td>No</td><td>DXF, EPS y archivos de taller</td></tr>
            <tr><th>Espacios para tu oficio</th><td>No</td><td>{euros(t.espacio_cent)} al mes cada uno <Proximamente /></td></tr>
            <tr><th>Precio</th><td>0 €</td><td>Desde {euros(t.familia_cent)} al mes, con IVA</td></tr>
          </tbody>
        </table>
        <p class="small muted mt8">Las condiciones de la versión gratuita pueden cambiar más adelante.</p>

        <h3 class="mt24">El total, según lo que elijas</h3>
        <div class="ejemplos mt12">
          {ejemplos.map((e) => <Ejemplo key={e.join()} familias={e} periodo={periodo}
            comprar={() => ir(`/comprar?f=${e.join(",")}&p=${periodo}`)} />)}
        </div>
      </div>
      {/* móvil: el total y Comprar siempre a mano */}
      <div class="barra-movil">
        <div><div class="small muted">{p ? lineaDescuento(p) || cadaCuanto(periodo) : "Elige una familia"}</div>
          <strong>{p ? euros(p.total_cent) : "—"}</strong> <span class="small muted">{sufijo(periodo)}, con IVA</span></div>
        <Boton tipo="primary" disabled={!p} onClick={comprar}>Comprar</Boton>
      </div>
    </Pagina>
  );
}

function Ejemplo(p: { familias: string[]; periodo: Periodo; comprar: () => void }) {
  const { p: pre, error } = usePresupuesto(p.familias, p.periodo);
  return (
    <div class="caja ejemplo">
      <TuPlan pre={pre} error={error} />
      <Boton tipo="primary block mt12" disabled={!pre} onClick={p.comprar}>Comprar</Boton>
    </div>
  );
}

// ---------------------------------------------------------------- Compra
export function Compra() {
  const { ruta, ir } = useRuta();
  const { t, error } = useTarifa();
  const [periodo, setPeriodo] = useState<Periodo>(ruta.q.get("p") === "anual" ? "anual" : "mensual");
  const [email, setEmail] = useState("");
  const [mis, setMis] = useState<MisLicencias | null>(null);
  const [acepto, setAcepto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "err"; texto: string } | null>(null);

  useEffect(() => {
    if (!api.session()) { ir("/entrar?sigue=" + encodeURIComponent(location.pathname + location.search), true); return; }
    api.cuenta("perfil").then((r) => setEmail(r.perfil?.email || "")).catch(() => {});
    api.tienda("mis_licencias").then(setMis).catch(() => setMis({ licencias: [] }));
  }, []);

  const fams = t ? familiasDe(ruta.q.get("f"), t) : [];
  const { p, error: perr } = usePresupuesto(fams, periodo);
  const pagada = mis?.licencias.find((l) => l.pago);
  const tiene = pagada?.pago?.familias ?? [];
  const actual = pagada?.pago;
  const c = cambio(tiene, p?.familias ?? fams);
  const nombre = (cod: string) => t?.oferta.find((o) => o.producto === cod)?.nombre ?? cod;

  if (error) return <Pagina><Aviso tipo="err">{error}</Aviso></Pagina>;
  if (!t || !mis) return <Pagina><p class="muted">Cargando…</p></Pagina>;
  if (!fams.length) {
    return <Pagina><Aviso tipo="warn">Elige primero qué quieres en <Enlace to="/precios" class="link">Precios</Enlace>.</Aviso></Pagina>;
  }

  const pagar = async () => {
    setAviso(null);
    setOcupado(true);
    try {
      const r = await api.tienda("comprar", { familias: fams, periodo, desistimiento: c.tipo === "quitar" ? undefined : acepto,
        bajar: c.tipo === "quitar" ? true : undefined });
      if (r.url) { location.assign(r.url); return; }
      setAviso({ tipo: "ok", texto: r.cuando === "fin"
        ? `Hecho. Sigues con todo hasta el ${fecha(r.fin)}; después, ${lista(p!.familias.map(nombre))}.`
        : `Hecho. Ya tienes ${lista(c.mas.map(nombre))}.` });
      api.tienda("mis_licencias").then(setMis).catch(() => {});
    } catch (e) {
      setAviso({ tipo: "err", texto: textoError(e) });
    } finally {
      setOcupado(false);
    }
  };

  const boton = c.tipo === "anadir" ? `Añadir ${lista(c.mas.map(nombre))}` : c.tipo === "quitar"
    ? `Quitar ${lista(c.menos.map(nombre))}` : "Ir al pago seguro";
  const puede = !!p && (c.tipo === "quitar" || acepto) && c.tipo !== "igual" && c.tipo !== "cambiar" &&
    aviso?.tipo !== "ok" && !(actual && actual.periodo !== periodo);

  return (
    <Pagina>
      <ol class="pasos" aria-label="Pasos">
        <li class="hecho">Elegir plan</li><li class="hecho">Tu cuenta</li><li class="on" aria-current="step">Revisar</li>
        <li>Pagar en Stripe</li>
      </ol>
      <div class="rej-compra">
        <section class="caja">
          <div class="cab-precios"><h1 class="h1-sm">Revisa tu plan</h1>
            <Interruptor periodo={periodo} set={setPeriodo} /></div>
          <div class="caja dentro mt16"><TuPlan pre={p} error={perr} /></div>
          <dl class="datos mt16">
            <dt>Para</dt><dd>{email || "—"}</dd>
            <dt>Equipos</dt><dd>{t.pcs} PC</dd>
            <dt>Se renueva</dt><dd>{periodo === "anual" ? "cada año" : "cada mes"}, hasta que canceles</dd>
          </dl>
          {c.tipo !== "quitar" && c.tipo !== "igual" && (
            <label class="check">
              <input type="checkbox" checked={acepto} onChange={(e) => setAcepto((e.target as HTMLInputElement).checked)} />
              <span>Quiero empezar a usar PhootFlow ya y sé que, al empezar, pierdo el derecho a desistir en 14 días.</span>
            </label>
          )}
          <Boton tipo="primary block mt16" disabled={!puede} ocupado={ocupado} onClick={pagar}>{boton}</Boton>
          {c.tipo === "nuevo" && <p class="small muted mt8">Los impuestos se calculan con tu dirección en el siguiente paso. Si eres empresa, pon allí tu NIF-IVA.</p>}
          {aviso && <div class="mt12"><Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso></div>}
        </section>
        <aside class="col-der">
          {c.tipo === "nuevo" && p && (
            <div class="caja">
              <div class="fuerte">Lo que tendrás</div>
              {p.familias.map((f) => {
                const o = t.oferta.find((x) => x.producto === f);
                return o ? <div key={f} class="mt12"><div class="small">{o.nombre}</div><Modulos nombres={o.modulos} /></div> : null;
              })}
              <p class="small muted mt12">Los demás módulos siguen como en la versión gratuita.</p>
            </div>
          )}
          {c.tipo === "anadir" && actual && p && (
            <div class="caja">
              <div class="fuerte">Si ya pagas {lista(tiene.map(nombre))} y añades {lista(c.mas.map(nombre))}</div>
              <div class="lin mt12"><span class="muted">Ahora</span><span>{euros(actual.precio_cent)} {sufijo(actual.periodo)}</span></div>
              <div class="lin"><span class="muted">Con {lista(c.mas.map(nombre))}</span><strong>{euros(p.total_cent)} {sufijo(periodo)}</strong></div>
              <p class="small muted mt8">Son {euros(p.total_cent - actual.precio_cent)} más {sufijo(periodo)}. Hoy pagas solo la
                parte que falta hasta tu próxima renovación.</p>
            </div>
          )}
          {c.tipo === "quitar" && actual && p && (
            <div class="caja">
              <div class="fuerte">Si quitas {lista(c.menos.map(nombre))}</div>
              <p class="small muted mt8">Sigues con todo hasta el {actual.renueva ? fecha(actual.renueva) : "final del periodo"}.
                Después pagarás {euros(p.total_cent)} {sufijo(periodo)}.</p>
            </div>
          )}
          {c.tipo === "igual" && (
            <div class="caja"><div class="fila"><span>{lista(tiene.map(nombre))} ya {tiene.length > 1 ? "están" : "está"} en tu plan.</span>
              <span class="pill ok"><span class="dot" />Ya lo tienes</span></div></div>
          )}
          {c.tipo === "cambiar" && <Aviso tipo="err">{ERRORES_TIENDA.de_una_en_una}</Aviso>}
          {actual && actual.periodo !== periodo && <Aviso tipo="err">{ERRORES_TIENDA.periodo_distinto}</Aviso>}
        </aside>
      </div>
    </Pagina>
  );
}

function Pagina(p: { children: ComponentChildren }) {
  const s = api.session();
  return (
    <div class="pagina">
      <Cabecera>
        <a class="muted solo-ancho" href={WEB + "/#descargar"}>Descargar PhootFlow</a>
        {s ? <Enlace to="/licencias" class="btn sm">Mi cuenta</Enlace>
          : <Enlace to="/entrar" class="btn sm">Entrar</Enlace>}
      </Cabecera>
      <main class="tienda" id="principal">{p.children}</main>
    </div>
  );
}
