/**
 * Mi cuenta › Licencias. El armazón es de IDENTITY; lo de dentro es de licencias-web (LICENSING, función `tienda`:
 * `mis_licencias`, `vincular`; acordado en docs/licencias_web.md §2.3, commit 84d2ec6; la forma de la respuesta es la
 * de la 008). Hoy, contra el servidor simulado. Comprar, cambiar de plan, facturas y tarjeta también irán aquí, cuando los haga licencias-web.
 */
import { useEffect, useState } from "preact/hooks";
import { api, Aviso, Boton, WEB } from "../app";
import { mensaje } from "../api";
import { Cabeza } from "./micuenta";

// La respuesta de `tienda` › `mis_licencias` (licencia.mis_licencias de la 008).
type Contratacion = { producto: string; nombre: string; estado: string; fin_periodo: string | null;
  gracia_hasta: string | null; cancelar_al_final: boolean; origen: string; periodo: string | null };
type Licencia = { licencia: string; producto: string; origen: string; estado: string; clave_fin: string;
  caduca: string | null; equipos_max: number; equipos_usados: number; contrataciones: Contratacion[];
  prueba_hasta: string | null; suscripcion: string | null };

const fecha = (d: string) => new Date(d).toLocaleDateString("es-ES", { day: "numeric", month: "long" });
const dias = (d: string) => Math.max(0, Math.ceil((Date.parse(d) - Date.now()) / 86400000));

// [clase de la píldora, texto, detalle]
function estado(l: Licencia): [string, string, string] {
  const vivas = l.contrataciones.filter((c) => c.estado !== "terminada");
  if (l.estado === "revocada") return ["", "Revocada", ""];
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
  return ["", "Caducada", ""];
}

export function Licencias() {
  const [lics, setLics] = useState<Licencia[] | null>(null);
  const [error, setError] = useState("");
  const [clave, setClave] = useState("");
  const [aviso, setAviso] = useState<{ tipo: "ok" | "err"; texto: string } | null>(null);

  const cargar = () => api.tienda("mis_licencias").then((r) => setLics(r.licencias)).catch((ex) => setError(mensaje(ex)));
  useEffect(() => { cargar(); }, []);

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

  return (
    <>
      <Cabeza titulo="Licencias" />
      {error && <Aviso tipo="err">{error}</Aviso>}
      {!lics ? !error && <p class="muted">Cargando…</p> : (
        <ul class="panel lista" aria-label="Tus licencias">
          {lics.length === 0 && <li class="item muted">Aún no tienes licencias en tu cuenta.</li>}
          {lics.map((l) => {
            const [t, txt, detalle] = estado(l);
            return (
              <li class="item" key={l.licencia}>
                <span class="ico rosa" aria-hidden="true">◆</span>
                <div class="crece"><h3>{l.producto}</h3>
                  <div class="small muted">{[`Licencia PF-••••-${l.clave_fin}`, detalle,
                    `${l.equipos_usados} de ${l.equipos_max} equipos`].filter(Boolean).join(" · ")}</div></div>
                <span class={"pill " + t}><span class="dot" />{txt}</span>
                {txt === "Prueba" && <a class="btn sm primary" href={WEB + "/precios"}>Ver precios</a>}
              </li>
            );
          })}
        </ul>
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
