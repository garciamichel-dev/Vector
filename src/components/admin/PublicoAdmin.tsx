/** Aviso temporal en el mapa y contenido institucional (documento público config/publico). */
import { Plus, Trash2 } from "lucide-react";
import React, { useEffect, useState } from "react";
import { guardarConfigPublica, leerConfigPublica, type ConfigPublica } from "../../services/configuracion";
import { BannerMapa } from "../AvisoMapa";
import { BotonGuardar, Campo, Cargando, estiloCampo, Interruptor, intentar, Mensaje, Tarjeta, useTx, type Aviso } from "./ui";

function usePublica() {
  const [cfg, setCfg] = useState<ConfigPublica | null>(null);
  useEffect(() => {
    void leerConfigPublica().then((c) => setCfg(c ?? {}));
  }, []);
  const guardar = async (parcial: Partial<ConfigPublica>, resumen: string) => {
    const leido = { ...((await leerConfigPublica()) ?? {}) } as ConfigPublica & { actualizado_en?: unknown };
    delete leido.actualizado_en;
    const nuevo = { ...leido, ...parcial };
    await guardarConfigPublica(nuevo, resumen);
    setCfg(nuevo);
  };
  return { cfg, guardar };
}

const urlValida = (u: string) => !u || /^https:\/\/[^\s]+$/i.test(u);

export const AvisoMapaAdmin: React.FC = () => {
  const tx = useTx();
  const { cfg, guardar } = usePublica();
  const [a, setA] = useState<NonNullable<ConfigPublica["aviso_mapa"]>>({ activo: false, texto: "", nivel: "info", hasta: "" });
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  useEffect(() => {
    if (cfg?.aviso_mapa) setA({ hasta: "", ...cfg.aviso_mapa });
  }, [cfg]);
  if (!cfg) return <Cargando />;
  return (
    <Tarjeta titulo={tx("Aviso en el mapa", "Map banner")}
      descripcion={tx(
        "Mensaje breve que todos ven sobre el mapa público (por ejemplo, una campaña de descacharrización o un mantenimiento). Se quita solo en la fecha indicada.",
        "Short message everyone sees on the public map (e.g. a clean-up campaign or maintenance). It disappears on the given date."
      )}>
      <Interruptor etiqueta={tx("Mostrar aviso", "Show banner")} valor={a.activo} onCambio={(v) => setA({ ...a, activo: v })} />
      <Campo etiqueta={tx("Texto (máx. 280 caracteres)", "Text (max. 280 characters)")}>
        <textarea maxLength={280} className={`${estiloCampo} min-h-[72px] py-2`} value={a.texto} onChange={(e) => setA({ ...a, texto: e.target.value })} />
      </Campo>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Campo etiqueta={tx("Tipo", "Type")}>
          <select className={estiloCampo} value={a.nivel} onChange={(e) => setA({ ...a, nivel: e.target.value as "info" | "importante" })}>
            <option value="info">{tx("Informativo (azul)", "Information (blue)")}</option>
            <option value="importante">{tx("Importante (ámbar)", "Important (amber)")}</option>
          </select>
        </Campo>
        <Campo etiqueta={tx("Mostrar hasta (opcional)", "Show until (optional)")}>
          <input type="date" className={estiloCampo} value={a.hasta ?? ""} onChange={(e) => setA({ ...a, hasta: e.target.value })} />
        </Campo>
      </div>
      {a.activo && a.texto.trim() && <BannerMapa aviso={a} />}
      <div className="flex flex-wrap items-center gap-3">
        <BotonGuardar guardando={guardando} ayuda={tx("Publica o retira el aviso. Lo ven al instante quienes abran el mapa.", "Publishes or removes the banner. Visible right away to anyone opening the map.")} onClick={async () => {
          if (a.activo && !a.texto.trim()) {
            setAviso({ ok: false, texto: tx("Escribe el texto del aviso.", "Write the banner text.") });
            return;
          }
          setGuardando(true);
          setAviso(await intentar(() => guardar({ aviso_mapa: { ...a, texto: a.texto.trim() } }, "aviso_mapa"), tx("Aviso guardado.", "Banner saved.")));
          setGuardando(false);
        }} />
        <Mensaje aviso={aviso} />
      </div>
    </Tarjeta>
  );
};

export const ContenidoAdmin: React.FC = () => {
  const tx = useTx();
  const { cfg, guardar } = usePublica();
  const [legal, setLegal] = useState("");
  const [contacto, setContacto] = useState<NonNullable<ConfigPublica["contacto"]>>({});
  const [inst, setInst] = useState<NonNullable<ConfigPublica["instituciones"]>>([]);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  useEffect(() => {
    if (!cfg) return;
    setLegal(cfg.aviso_legal ?? "");
    setContacto(cfg.contacto ?? {});
    setInst(cfg.instituciones ?? []);
  }, [cfg]);
  if (!cfg) return <Cargando />;

  return (
    <Tarjeta titulo={tx("Contenido institucional", "Institutional content")}
      descripcion={tx(
        "Aviso legal (pie de la barra lateral y Conóceme), datos de contacto e instituciones participantes con su logotipo. Vacío = se usa el texto original de la plataforma.",
        "Legal notice (sidebar footer and About), contact details and participating institutions with their logo. Empty = the platform's original text."
      )}>
      <Campo etiqueta={tx("Aviso legal", "Legal notice")}>
        <textarea maxLength={600} className={`${estiloCampo} min-h-[72px] py-2`} value={legal} onChange={(e) => setLegal(e.target.value)}
          placeholder="Herramienta de apoyo preventivo. No sustituye la información oficial de la Secretaría de Salud." />
      </Campo>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Campo etiqueta={tx("Responsable del proyecto", "Project lead")}>
          <input className={estiloCampo} maxLength={160} value={contacto.responsable ?? ""} onChange={(e) => setContacto({ ...contacto, responsable: e.target.value })} />
        </Campo>
        <Campo etiqueta={tx("Correo de contacto público", "Public contact email")}>
          <input type="email" className={estiloCampo} maxLength={200} value={contacto.correo ?? ""} onChange={(e) => setContacto({ ...contacto, correo: e.target.value })} />
        </Campo>
        <Campo etiqueta={tx("Teléfono (opcional)", "Phone (optional)")}>
          <input className={estiloCampo} maxLength={20} value={contacto.telefono ?? ""} onChange={(e) => setContacto({ ...contacto, telefono: e.target.value })} />
        </Campo>
      </div>
      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-700">{tx("Instituciones participantes", "Participating institutions")}</div>
        {inst.map((x, i) => (
          <div key={i} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
            <Campo etiqueta={tx("Nombre", "Name")}><input className={estiloCampo} maxLength={160} value={x.nombre} onChange={(e) => setInst(inst.map((y, k) => (k === i ? { ...y, nombre: e.target.value } : y)))} /></Campo>
            <Campo etiqueta={tx("Sitio web (https://…)", "Website (https://…)")}><input className={estiloCampo} maxLength={300} value={x.url ?? ""} onChange={(e) => setInst(inst.map((y, k) => (k === i ? { ...y, url: e.target.value } : y)))} /></Campo>
            <Campo etiqueta={tx("Logotipo (URL https de la imagen)", "Logo (https image URL)")}><input className={estiloCampo} maxLength={500} value={x.logo ?? ""} onChange={(e) => setInst(inst.map((y, k) => (k === i ? { ...y, logo: e.target.value } : y)))} /></Campo>
            <button type="button" aria-label={tx("Quitar", "Remove")} data-ayuda={tx("Quita esta institución de la lista.", "Removes this institution.")} onClick={() => setInst(inst.filter((_, k) => k !== i))}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-300 text-rose-700"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
        <button type="button" data-ayuda={tx("Agrega una institución participante con su sitio web y logotipo.", "Adds a participating institution with its website and logo.")} onClick={() => setInst([...inst, { nombre: "", url: "", logo: "" }])}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-dashed border-slate-400 text-xs font-semibold text-slate-700">
          <Plus className="w-4 h-4" /> {tx("Agregar institución", "Add institution")}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <BotonGuardar guardando={guardando} ayuda={tx("Guarda el aviso legal, el contacto y las instituciones. Se ven al instante en la barra lateral y en Conóceme.", "Saves the legal notice, contact and institutions. They show right away in the sidebar and About.")} onClick={async () => {
          if (inst.some((x) => !x.nombre.trim() || !urlValida(x.url ?? "") || !urlValida(x.logo ?? ""))) {
            setAviso({ ok: false, texto: tx("Cada institución necesita nombre; las direcciones deben empezar con https://", "Each institution needs a name; addresses must start with https://") });
            return;
          }
          setGuardando(true);
          setAviso(await intentar(() => guardar({ aviso_legal: legal.trim(), contacto, instituciones: inst }, "contenido"), tx("Contenido guardado.", "Content saved.")));
          setGuardando(false);
        }} />
        <Mensaje aviso={aviso} />
      </div>
    </Tarjeta>
  );
};
