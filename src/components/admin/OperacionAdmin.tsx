/** Avisos, boletín, señal de campo y municipios (documento config/operacion). */
import { MapPin, Plus, Trash2 } from "lucide-react";
import React, { useEffect, useState } from "react";
import {
  guardarConfigMunicipios, guardarConfigOperacion, leerConfigMunicipios, leerConfigOperacion, OPERACION_PREDETERMINADA,
  type ConfigMunicipios, type ConfigOperacion, type PuntoSalida,
} from "../../services/configuracion";
import {
  BotonGuardar, Campo, Cargando, estiloCampo, Interruptor, intentar, listaCorreos, Mensaje, nombreMunicipio, Tarjeta,
  useMunicipios, useTx, type Aviso,
} from "./ui";

/** Carga config/operacion una vez y guarda el documento completo con la sección cambiada. */
function useOperacion() {
  const [cfg, setCfg] = useState<ConfigOperacion | null>(null);
  useEffect(() => {
    void leerConfigOperacion().then((c) => setCfg({ ...OPERACION_PREDETERMINADA, ...(c ?? {}) }));
  }, []);
  const guardar = async (parcial: Partial<ConfigOperacion>, resumen: string) => {
    const leido = await leerConfigOperacion();
    const nuevo: ConfigOperacion = { ...OPERACION_PREDETERMINADA, ...(leido ?? {}), ...parcial };
    delete (nuevo as Record<string, unknown>).actualizado_en;
    await guardarConfigOperacion(nuevo, resumen);
    setCfg(nuevo);
  };
  return { cfg, guardar };
}

const NOTA_PIPELINE = (tx: (a: string, b: string) => string) =>
  tx("Se aplica en la siguiente actualización automática (el proceso lee esta configuración cada corrida).",
    "Applied on the next automatic update (the pipeline reads this configuration every run).");

// ---------------------------------------------------------------- Avisos

export const AvisosAdmin: React.FC = () => {
  const tx = useTx();
  const { cfg, guardar } = useOperacion();
  const [a, setA] = useState(OPERACION_PREDETERMINADA.avisos);
  const [extra, setExtra] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  useEffect(() => {
    if (cfg?.avisos) {
      setA({ ...OPERACION_PREDETERMINADA.avisos, ...cfg.avisos });
      setExtra((cfg.avisos.correos_extra ?? []).join("\n"));
    }
  }, [cfg]);
  if (!cfg) return <Cargando />;

  return (
    <Tarjeta titulo={tx("Avisos automáticos", "Automatic alerts")}
      descripcion={tx(
        "Cuando un municipio sube de nivel se avisa a sus usuarios municipales y brigadistas aprobados y a todos los administradores (cada quien elige sus canales en Tablero → Mis avisos). Un aviso por subida: no se repite mientras el municipio se mantenga en ese nivel.",
        "When a municipality goes up a level, its approved municipal users and brigade members and all administrators are alerted (each one picks channels in Dashboard → My alerts). One alert per rise; it does not repeat while the level holds."
      ) + " " + NOTA_PIPELINE(tx)}>
      <Interruptor etiqueta={tx("Pausar todos los avisos", "Pause all alerts")} valor={a.pausados} onCambio={(v) => setA({ ...a, pausados: v })}
        ayuda={tx("Útil durante pruebas o mantenimiento. Las subidas se registran pero no se envía nada.", "Useful during tests or maintenance. Rises are recorded but nothing is sent.")} />
      <Campo etiqueta={tx("Avisar a partir de", "Alert from level")}>
        <select className={estiloCampo} value={a.nivel_minimo} onChange={(e) => setA({ ...a, nivel_minimo: e.target.value as "naranja" | "rojo" })}>
          <option value="naranja">{tx("Naranja (precaución) o rojo", "Orange (caution) or red")}</option>
          <option value="rojo">{tx("Solo rojo (alerta)", "Red only (alert)")}</option>
        </select>
      </Campo>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1">
        <Interruptor etiqueta={tx("Correo", "Email")} valor={a.correo} onCambio={(v) => setA({ ...a, correo: v })} />
        <Interruptor etiqueta={tx("Notificación push", "Push notification")} valor={a.push} onCambio={(v) => setA({ ...a, push: v })} />
        <Interruptor etiqueta="WhatsApp" valor={a.whatsapp} onCambio={(v) => setA({ ...a, whatsapp: v })}
          ayuda={tx("Requiere los secretos de WhatsApp Business (aún no configurados).", "Requires the WhatsApp Business secrets (not configured yet).")} />
      </div>
      <Campo etiqueta={tx("Correos adicionales (reciben todos los avisos)", "Extra emails (receive every alert)")}
        ayuda={tx("Uno por línea o separados por comas. Ej. jurisdicciones sanitarias.", "One per line or comma-separated, e.g. health districts.")}>
        <textarea className={`${estiloCampo} min-h-[88px] py-2 font-mono text-xs`} value={extra} onChange={(e) => setExtra(e.target.value)} />
      </Campo>
      <div className="flex flex-wrap items-center gap-3">
        <BotonGuardar guardando={guardando} ayuda={tx("Guarda la configuración de avisos. El proceso la aplica en la siguiente actualización automática.", "Saves alert settings. The pipeline applies them on the next automatic update.")} onClick={async () => {
          setGuardando(true);
          const nuevo = { ...a, correos_extra: listaCorreos(extra) };
          setAviso(await intentar(() => guardar({ avisos: nuevo }, "avisos"), tx("Configuración de avisos guardada.", "Alert settings saved.")));
          setGuardando(false);
        }} />
        <Mensaje aviso={aviso} />
      </div>
    </Tarjeta>
  );
};

// ---------------------------------------------------------------- Boletín

const DIAS = [
  ["Lunes", "Monday"], ["Martes", "Tuesday"], ["Miércoles", "Wednesday"], ["Jueves", "Thursday"],
  ["Viernes", "Friday"], ["Sábado", "Saturday"], ["Domingo", "Sunday"],
];

export const BoletinAdmin: React.FC = () => {
  const tx = useTx();
  const { cfg, guardar } = useOperacion();
  const [b, setB] = useState(OPERACION_PREDETERMINADA.boletin);
  const [extra, setExtra] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  useEffect(() => {
    if (cfg?.boletin) {
      setB({ ...OPERACION_PREDETERMINADA.boletin, ...cfg.boletin });
      setExtra((cfg.boletin.correos_extra ?? []).join("\n"));
    }
  }, [cfg]);
  if (!cfg) return <Cargando />;

  return (
    <Tarjeta titulo={tx("Boletín semanal (PDF)", "Weekly bulletin (PDF)")}
      descripcion={tx(
        "Se genera una vez por semana epidemiológica y se envía por correo a los usuarios aprobados que no lo desactivaron. Sale con la primera actualización automática a partir de la hora elegida (las actualizaciones corren alrededor de las 5:20, 8:05, 11:50 y 17:50, hora de Mérida).",
        "Generated once per epidemiological week and emailed to approved users who did not turn it off. It goes out with the first automatic update after the chosen hour (updates run around 5:20, 8:05, 11:50 and 17:50 Mérida time)."
      )}>
      <Interruptor etiqueta={tx("Boletín activo", "Bulletin active")} valor={b.activo} onCambio={(v) => setB({ ...b, activo: v })} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Campo etiqueta={tx("Día de envío", "Send day")}>
          <select className={estiloCampo} value={b.dia} onChange={(e) => setB({ ...b, dia: Number(e.target.value) })}>
            {DIAS.map(([es, en], i) => <option key={es} value={i}>{tx(es, en)}</option>)}
          </select>
        </Campo>
        <Campo etiqueta={tx("A partir de la hora (Mérida)", "From hour (Mérida)")}>
          <select className={estiloCampo} value={b.hora} onChange={(e) => setB({ ...b, hora: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
          </select>
        </Campo>
      </div>
      <Interruptor etiqueta={tx("Mencionar y enlazar el sitio web", "Mention and link the website")} valor={b.mostrar_sitio}
        onCambio={(v) => setB({ ...b, mostrar_sitio: v })}
        ayuda={tx("Déjelo apagado hasta que el sitio tenga su dirección definitiva.", "Keep it off until the site has its final address.")} />
      <Campo etiqueta={tx("Texto de presentación del correo (opcional)", "Email intro text (optional)")}>
        <textarea maxLength={600} className={`${estiloCampo} min-h-[88px] py-2`} value={b.introduccion} onChange={(e) => setB({ ...b, introduccion: e.target.value })} />
      </Campo>
      <Campo etiqueta={tx("Correos adicionales que reciben el boletín", "Extra emails that get the bulletin")}
        ayuda={tx("Uno por línea. No necesitan cuenta en la plataforma.", "One per line. They do not need an account.")}>
        <textarea className={`${estiloCampo} min-h-[88px] py-2 font-mono text-xs`} value={extra} onChange={(e) => setExtra(e.target.value)} />
      </Campo>
      <div className="flex flex-wrap items-center gap-3">
        <BotonGuardar guardando={guardando} ayuda={tx("Guarda la configuración del boletín: se usa desde el próximo boletín.", "Saves bulletin settings: used from the next bulletin on.")} onClick={async () => {
          setGuardando(true);
          setAviso(await intentar(() => guardar({ boletin: { ...b, correos_extra: listaCorreos(extra) } }, "boletin"),
            tx("Configuración del boletín guardada.", "Bulletin settings saved.")));
          setGuardando(false);
        }} />
        <Mensaje aviso={aviso} />
      </div>
    </Tarjeta>
  );
};

// ---------------------------------------------------------------- Señal de campo

const CAMPOS_SENAL: { k: keyof NonNullable<ConfigOperacion["campo"]>; es: string; en: string; paso: number }[] = [
  { k: "indice_casa_nivel_1", es: "Índice de casa, nivel 1 (%)", en: "House index, level 1 (%)", paso: 0.5 },
  { k: "ajuste_nivel_1", es: "Puntos que suma el nivel 1", en: "Points added at level 1", paso: 0.5 },
  { k: "indice_casa_nivel_2", es: "Índice de casa, nivel 2 (%)", en: "House index, level 2 (%)", paso: 0.5 },
  { k: "ajuste_nivel_2", es: "Puntos que suma el nivel 2", en: "Points added at level 2", paso: 0.5 },
  { k: "ovitrampas_positivas", es: "Fracción de ovitrampas positivas que suma 5 puntos", en: "Positive ovitrap share that adds 5 points", paso: 0.05 },
  { k: "reportes_por_10mil_por_punto", es: "Reportes ciudadanos por 10 mil hab. por punto", en: "Citizen reports per 10k pop. per point", paso: 0.5 },
  { k: "ajuste_reportes_max", es: "Máximo por reportes ciudadanos", en: "Max from citizen reports", paso: 0.5 },
  { k: "ajuste_total_max", es: "Máximo total de la señal de campo", en: "Max total field signal", paso: 0.5 },
];

export const CampoAdmin: React.FC = () => {
  const tx = useTx();
  const { cfg, guardar } = useOperacion();
  const [c, setC] = useState(OPERACION_PREDETERMINADA.campo);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  useEffect(() => {
    if (cfg?.campo) setC({ ...OPERACION_PREDETERMINADA.campo, ...cfg.campo });
  }, [cfg]);
  if (!cfg) return <Cargando />;
  return (
    <Tarjeta titulo={tx("Señal de campo", "Field signal")}
      descripcion={tx(
        "Ajuste que suman al IRV los datos entomológicos (encuestas larvarias, ovitrampas) y los reportes ciudadanos de las últimas 4 semanas. Es una regla de experto, separada del modelo validado: cambie estos valores solo con el criterio del programa estatal de control de vectores.",
        "Adjustment added to the VRI by entomological data (larval surveys, ovitraps) and citizen reports from the last 4 weeks. It is an expert rule, separate from the validated model: change these values only following the state vector-control programme."
      ) + " " + NOTA_PIPELINE(tx)}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {CAMPOS_SENAL.map((f) => (
          <Campo key={f.k} etiqueta={tx(f.es, f.en)}>
            <input type="number" min={0} max={100} step={f.paso} className={estiloCampo} value={c[f.k]}
              onChange={(e) => setC({ ...c, [f.k]: Number(e.target.value) })} />
          </Campo>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <BotonGuardar guardando={guardando} ayuda={tx("Guarda los umbrales. La señal de campo se recalcula en la siguiente actualización automática.", "Saves thresholds. The field signal is recomputed on the next automatic update.")} onClick={async () => {
          if (Object.values(c).some((v) => !Number.isFinite(v) || v < 0 || v > 100)) {
            setAviso({ ok: false, texto: tx("Todos los valores deben estar entre 0 y 100.", "All values must be between 0 and 100.") });
            return;
          }
          setGuardando(true);
          setAviso(await intentar(() => guardar({ campo: c }, "campo"), tx("Umbrales guardados.", "Thresholds saved.")));
          setGuardando(false);
        }} />
        <button type="button" onClick={() => setC(OPERACION_PREDETERMINADA.campo)} data-ayuda={tx("Vuelve a poner los valores originales en el formulario (no se guardan hasta pulsar Guardar).", "Puts the original values back in the form (not saved until you press Save).")}
          className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-800">
          {tx("Restaurar valores originales", "Restore defaults")}
        </button>
        <Mensaje aviso={aviso} />
      </div>
    </Tarjeta>
  );
};

// ---------------------------------------------------------------- Municipios

type DatosMunicipio = ConfigMunicipios[string];

export const MunicipiosAdmin: React.FC = () => {
  const tx = useTx();
  const municipios = useMunicipios();
  const [cfg, setCfg] = useState<ConfigMunicipios | null>(null);
  useEffect(() => {
    void leerConfigMunicipios().then(setCfg);
  }, []);
  const [sel, setSel] = useState("31050");
  const [d, setD] = useState<DatosMunicipio>({});
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  useEffect(() => {
    setD(cfg?.[sel] ?? {});
    setAviso(null);
  }, [cfg, sel]);
  if (!cfg) return <Cargando />;
  const puntos = d.puntos_salida ?? [];
  const setPunto = (i: number, p: Partial<PuntoSalida>) => setD({ ...d, puntos_salida: puntos.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  const configurados = Object.keys(cfg).filter((k) => {
    const m = cfg[k];
    return m && ((m.puntos_salida?.length ?? 0) > 0 || m.responsable || m.correo || m.telefono);
  });

  return (
    <Tarjeta titulo={tx("Municipios", "Municipalities")}
      descripcion={tx(
        "Puntos de salida de las brigadas (los usa el optimizador de rutas del Tablero) y contacto del responsable municipal. Si un municipio no tiene puntos, la ruta sale del centro de su cabecera (en Mérida, de las bases predeterminadas).",
        "Brigade departure points (used by the Dashboard route optimizer) and the municipal contact. Without points, routes start from the municipal seat (in Mérida, from the default bases)."
      )}>
      <Campo etiqueta={tx("Municipio", "Municipality")}>
        <select className={estiloCampo} value={sel} onChange={(e) => setSel(e.target.value)}>
          {municipios.map((m) => (
            <option key={m.id} value={m.id}>{nombreMunicipio(m)}{configurados.includes(m.id) ? " ✓" : ""}</option>
          ))}
        </select>
      </Campo>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Campo etiqueta={tx("Responsable", "Contact person")}><input className={estiloCampo} maxLength={120} value={d.responsable ?? ""} onChange={(e) => setD({ ...d, responsable: e.target.value })} /></Campo>
        <Campo etiqueta={tx("Correo", "Email")}><input type="email" className={estiloCampo} maxLength={200} value={d.correo ?? ""} onChange={(e) => setD({ ...d, correo: e.target.value })} /></Campo>
        <Campo etiqueta={tx("Teléfono", "Phone")}><input className={estiloCampo} maxLength={20} value={d.telefono ?? ""} onChange={(e) => setD({ ...d, telefono: e.target.value })} /></Campo>
      </div>
      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"><MapPin className="w-4 h-4" /> {tx("Puntos de salida de brigadas", "Brigade departure points")}</div>
        {puntos.map((p, i) => (
          <div key={i} className="grid grid-cols-1 sm:grid-cols-[1fr_130px_130px_auto] gap-2 items-end">
            <Campo etiqueta={tx("Nombre", "Name")}><input className={estiloCampo} maxLength={80} value={p.nombre} onChange={(e) => setPunto(i, { nombre: e.target.value })} /></Campo>
            <Campo etiqueta={tx("Latitud", "Latitude")}><input type="number" step="0.00001" className={estiloCampo} value={p.lat} onChange={(e) => setPunto(i, { lat: Number(e.target.value) })} /></Campo>
            <Campo etiqueta={tx("Longitud", "Longitude")}><input type="number" step="0.00001" className={estiloCampo} value={p.lng} onChange={(e) => setPunto(i, { lng: Number(e.target.value) })} /></Campo>
            <button type="button" aria-label={tx("Quitar punto", "Remove point")} data-ayuda={tx("Quita este punto de salida.", "Removes this departure point.")} onClick={() => setD({ ...d, puntos_salida: puntos.filter((_, k) => k !== i) })}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-300 text-rose-700"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
        <button type="button" data-ayuda={tx("Agrega un lugar desde donde salen las brigadas (base, centro de salud…).", "Adds a place where brigades start from (base, health centre…).")} onClick={() => setD({ ...d, puntos_salida: [...puntos, { id: `p${Date.now().toString(36)}`, nombre: "", lat: 20.97, lng: -89.62 }] })}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-dashed border-slate-400 text-xs font-semibold text-slate-700">
          <Plus className="w-4 h-4" /> {tx("Agregar punto de salida", "Add departure point")}
        </button>
        <p className="text-[11px] text-slate-500">{tx("Para obtener las coordenadas: en Google Maps, clic derecho sobre el lugar y copie los dos números.", "To get coordinates: right-click the place in Google Maps and copy both numbers.")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <BotonGuardar guardando={guardando} ayuda={tx("Guarda los puntos de salida y el contacto de este municipio. El Tablero los usa de inmediato.", "Saves this municipality's departure points and contact. The Dashboard uses them right away.")} onClick={async () => {
          const malos = puntos.filter((p) => !p.nombre.trim() || !(p.lat > 14 && p.lat < 23) || !(p.lng > -93 && p.lng < -86));
          if (malos.length) {
            setAviso({ ok: false, texto: tx("Cada punto necesita nombre y coordenadas dentro de la Península.", "Each point needs a name and coordinates inside the Peninsula.") });
            return;
          }
          setGuardando(true);
          const todos = { ...(await leerConfigMunicipios()), [sel]: { ...d, puntos_salida: puntos.map((p) => ({ ...p, nombre: p.nombre.trim() })) } };
          const r = await intentar(() => guardarConfigMunicipios(todos, `municipio ${sel}`), tx("Datos del municipio guardados.", "Municipality data saved."));
          if (r?.ok) setCfg(todos);
          setAviso(r);
          setGuardando(false);
        }} />
        <Mensaje aviso={aviso} />
      </div>
    </Tarjeta>
  );
};
