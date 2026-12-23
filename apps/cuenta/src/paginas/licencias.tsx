/**
 * Mi cuenta › Licencias. El armazón es de IDENTITY; lo de dentro es de licencias-web (LICENSING, función `tienda`:
 * `mis_licencias`, `vincular`, `portal`; lámina WebPrecios aprobada, D-274). Una fila por familia de la suscripción
 * (`familias` de cada contratación, 013) con su estado; «Se acaba» si se ha quitado al final del periodo; las demás
 * licencias (legado, founder, prueba) como antes; y, sin nada de eso, la **versión gratuita** (ya no hay «Caducada»
 * ni «Aún no tienes licencias», D-143/D-274).
 */
import { useEffect, useState } from "preact/hooks";
import { api, Aviso, Boton, Enlace, WEB } from "../app";
import { mensaje } from "../api";
import { Cabeza } from "./micuenta";
import { euros, gratuita, lista, sufijo, tieneAlgo } from "../tienda";
import type { Licencia, MisLicencias, Tarifa } from "../tienda";

const fecha = (d: string) => new Date(d).toLocaleDateString("es-ES", { day: "numeric", month: "long" });
const dias = (d: string) => Math.max(0, Math.ceil((Date.parse(d) - Date.now()) / 86400000));

// [clase de la píldora, texto, detalle] de una licencia que no es la suscripción (legado, manual, prueba, founder)
function estado(l: Licencia): [string, string, string] {
  const vivas = l.contrataciones.filter((c) => c.estado !== "terminada");
  if (l.estado === "revocada") return ["", "Revocada", ""];
  if (l.founder) {
    return ["ok", "Founder", `Gratis: ${lista(l.founder.nombres)} · ${l.founder.hasta ? "hasta el " + fecha(l.founder.hasta) : "sin fecha de fin"}`];
  }
  const impago = vivas.find((c) => c.estado === "impagada");
  if (impago) return ["warn", "Pago pendiente", impago.gracia_hasta ? `la tienes hasta el ${fecha(impago.gracia_hasta)}` : ""];
  if (vivas.some((c) => c.estado === "suspendida")) return ["warn", "En revisión", "en pausa mientras se revisa un pago"];
  if (vivas.length) {
    const fin = vivas.find((c) => c.cancelar_al_final && c.fin_periodo);
    if (fin) return ["", "Se acaba", `cancelada · la tienes hasta el ${fecha(fin.fin_periodo!)}`];
    if (l.caduca) return ["ok", "Activa", `hasta el ${fecha(l.caduca)}`];
    return ["ok", "Activa", "sin caducidad"];
  }
  if (l.prueba_hasta && Date.parse(l.prueba_hasta) > Date.now()) {
    const n = dias(l.prueba_hasta);
    return ["warn", "Prueba", `te ${n === 1 ? "queda 1 día" : `quedan ${n} días`} · hasta el ${fecha(l.prueba_hasta)}`];
  }
  return ["", "Terminada", ""];
}

/** La suscripción: cabecera con el importe y una fila por familia. */
function Suscripcion(p: { l: Licencia }) {
  const pago = p.l.pago!;
  const c = p.l.contrataciones.find((x) => x.origen === "stripe" && x.estado !== "terminada");
  const fams = c?.familias ?? [];
  const queda = pago.programado?.familias;
  const [aviso, setAviso] = useState("");
  const portal = () => api.tienda("portal").then((r) => location.assign(r.url)).catch((e) => setAviso(mensaje(e)));
  const deFam = (f: { modulos: string[]; producto: string }) =>
    lista([...f.modulos, ...(f.producto === "PF-PHO" ? ["el espacio Retrato"] : [])]);
  return (
    <section class="panel mb12" aria-label="Tu suscripción">
      <div class="ph sus">
        <div class="crece"><h3>Tu suscripción</h3>
          <div class="small muted">{euros(pago.precio_cent)} {sufijo(pago.periodo)}{pago.renueva ? ` · se renueva el ${fecha(pago.renueva)}` : ""}</div></div>
        <div class="acciones">
          <Enlace to={`/precios?f=${fams.map((f) => f.producto).join(",")}&p=${pago.periodo}`} class="btn sm">Cambiar de plan</Enlace>
          <Boton tipo="sm" onClick={portal}>Facturas y tarjeta ›</Boton>
        </div>
      </div>
      {aviso && <div class="pb"><Aviso tipo="err">{aviso}</Aviso></div>}
      <ul class="lista">
        {fams.map((f) => {
          const sale = queda && !queda.includes(f.producto);
          return (
            <li class="item" key={f.producto}>
              <span class="ico rosa" aria-hidden="true">◆</span>
              <div class="crece"><h3>{f.nombre}</h3>
                <div class="small muted">{sale
                  ? `La has quitado. La tienes hasta el ${fecha(pago.programado!.desde || pago.renueva!)}; después, solo ${lista(fams.filter((x) => queda!.includes(x.producto)).map((x) => x.nombre))}.`
                  : deFam(f)}</div></div>
              {sale ? <span class="pill"><span class="dot" />Se acaba</span> : c?.estado === "impagada"
                ? <span class="pill warn"><span class="dot" />Pago pendiente</span>
                : <span class="pill ok"><span class="dot" />Activa</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Licencias() {
  const [mis, setMis] = useState<MisLicencias | null>(null);
  const [tarifa, setTarifa] = useState<Tarifa | null>(null);
  const [error, setError] = useState("");
  const [clave, setClave] = useState("");
  const [aviso, setAviso] = useState<{ tipo: "ok" | "err"; texto: string } | null>(null);

  const cargar = () => api.tienda("mis_licencias").then(setMis).catch((ex) => setError(mensaje(ex)));
  useEffect(() => {
    cargar();
    api.tiendaPublica("precios").then((r) => setTarifa(r.tarifa)).catch(() => {});
  }, []);

  const vincular = async (e: Event) => {
    e.preventDefault();
    setAviso(null);
    try {
      await api.tienda("vincular", { clave: clave.trim().toUpperCase() });
      setAviso({ tipo: "ok", texto: "Licencia añadida a tu cuenta." });
      setClave("");
      cargar();
    } catch (ex) {
      setAviso({ tipo: "err", texto: mensaje(ex) });
    }
  };

  const subs = mis?.licencias.filter((l) => l.pago) ?? [];
  const otras = mis?.licencias.filter((l) => !l.pago) ?? [];
  const pruebaDias = tarifa?.prueba_dias ?? 30;
  return (
    <>
      <Cabeza titulo="Licencias" />
      {error && <Aviso tipo="err">{error}</Aviso>}
      {!mis ? !error && <p class="muted">Cargando…</p> : (
        <>
          {subs.map((l) => <Suscripcion key={l.licencia} l={l} />)}
          {(otras.length > 0 || !tieneAlgo(mis)) && (
            <ul class="panel lista" aria-label="Tus licencias">
              {otras.map((l) => {
                const [t, txt, detalle] = estado(l);
                return (
                  <li class="item" key={l.licencia}>
                    <span class="ico rosa" aria-hidden="true">◆</span>
                    <div class="crece"><h3>{l.founder ? "Founder" : l.producto}</h3>
                      <div class="small muted">{[`Licencia PF-••••-${l.clave_fin}`, detalle,
                        `${l.equipos_usados} de ${l.equipos_max} equipos`].filter(Boolean).join(" · ")}</div></div>
                    <span class={"pill " + t}><span class="dot" />{txt}</span>
                    {txt === "Prueba" && <Enlace class="btn sm primary" to="/precios">Ver precios</Enlace>}
                  </li>
                );
              })}
              {!tieneAlgo(mis) && (() => {
                const [pill, texto, probar] = gratuita(mis, pruebaDias);
                return (
                  <li class="item">
                    <span class="ico" aria-hidden="true">◇</span>
                    <div class="crece"><h3>Versión gratuita</h3><div class="small muted">{texto}</div></div>
                    <span class={"pill" + (pill === "Gratis" ? " ok" : "")}><span class="dot" />{pill}</span>
                    <div class="acciones">
                      {probar && <a class="btn sm" href={WEB + "/#descargar"}>Probar {pruebaDias} días</a>}
                      <Enlace class="btn sm primary" to="/precios">Ver precios</Enlace>
                    </div>
                  </li>
                );
              })()}
            </ul>
          )}
        </>
      )}
      <form class="panel mt20" onSubmit={vincular}>
        <div class="ph"><h3 id="anadir">Añadir una licencia que ya tengo</h3></div>
        <div class="pb">
          <p class="muted small">Pega la clave que recibiste por correo (empieza por PF-). Tu licencia sigue funcionando
            igual en tus PCs; además la verás aquí.</p>
          <div class="fila mt12">
            <label class="oculto" for="clave-lic">Clave de licencia</label>
            <input id="clave-lic" class="input-sm crece mono" placeholder="PF-XXXX-XXXX-XXXX-XXXX" value={clave}
              aria-describedby="anadir" onInput={(e) => setClave((e.target as HTMLInputElement).value)} />
            <Boton type="submit" tipo="primary" disabled={!/^PF-/i.test(clave.trim())}>Añadir</Boton>
          </div>
          {aviso && <div class="mt12"><Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso></div>}
        </div>
      </form>
    </>
  );
}
