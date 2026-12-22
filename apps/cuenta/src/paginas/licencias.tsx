/**
 * Mi cuenta › Licencias. El armazón es de IDENTITY; lo de dentro es de licencias-web (LICENSING, función `tienda`:
 * `mis_licencias`, `vincular`; acordado en docs/licencias_web.md §2.3, commit 84d2ec6). Hoy, contra el servidor
 * simulado. Comprar, cambiar de plan, facturas y tarjeta también irán aquí, cuando los haga licencias-web.
 */
import { useEffect, useState } from "preact/hooks";
import { api, Aviso, Boton, WEB } from "../app";
import { mensaje } from "../api";
import { Cabeza } from "./micuenta";

type Licencia = { licencia: string | null; producto: string; estado: string; hasta: string | null;
  equipos_max: number; equipos_usados: number; origen: string };

const ESTADO: Record<string, [string, string]> = {
  activa: ["ok", "Activa"], prueba: ["warn", "Prueba"], caducada: ["", "Caducada"], revocada: ["", "Revocada"],
};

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
          {lics.map((l, i) => {
            const [t, txt] = ESTADO[l.estado] || ["", l.estado];
            return (
              <li class="item" key={i}>
                <span class="ico rosa" aria-hidden="true">◆</span>
                <div class="crece"><h3>{l.producto}</h3>
                  <div class="small muted">{[l.licencia && `Licencia ${l.licencia}`,
                    l.hasta ? `hasta el ${new Date(l.hasta).toLocaleDateString("es-ES", { day: "numeric", month: "long" })}` : "sin caducidad",
                    `${l.equipos_usados} de ${l.equipos_max} equipos`].filter(Boolean).join(" · ")}</div></div>
                <span class={"pill " + t}><span class="dot" />{txt}</span>
                {l.estado === "prueba" && <a class="btn sm primary" href={WEB + "/precios"}>Ver precios</a>}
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
