import { CheckCircle2, Download, FlaskConical, Info, Loader2, XCircle } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { baseDatos } from "../config/datos";
import type { ClaveGlosario } from "../config/glosario";
import { Termino } from "./Termino";
import { useI18n } from "../i18n";
import { useAyuda } from "../config/ayudas";
import {
  type Agregacion,
  type ArchivoEvaluacion,
  type FilaHistorico,
  type IntervalosConfianza,
  aCsv,
  bootstrapIC,
  calcularMetricas,
  confiabilidad,
  clavePeriodo,
  desempacar,
  iniciosDeBrote,
  sumarSemanas,
} from "../utils/metricasHistorico";

/**
 * Histórico Predicción vs Real: compara cada pronóstico guardado (retrospectivo o emitido en vivo)
 * con lo que realmente ocurrió según la Secretaría de Salud. Datos: public/data/v1/historico/.
 */


interface IndiceHistorico {
  generado_en: string;
  version_modelo: string;
  ultima_semana_con_datos: string;
  anios: number[];
  municipios: { id: string; nombre: string; entidad: string }[];
  conteos: {
    pronosticos: number;
    retrospectivos: number;
    prospectivos: number;
    dias_emision_prospectiva: number;
    primera_emision_prospectiva: string | null;
  };
}

type Tipo = "retrospectivo" | "prospectivo" | "ambos";
type L = "es" | "en";

const ENTIDADES: Record<string, string> = { "04": "Campeche", "23": "Quintana Roo", "31": "Yucatán" };
const HORIZONTES: Record<L, string[]> = {
  es: ["Hoy (próximo mes)", "+7 días", "+14 días", "+21 días"],
  en: ["Today (next month)", "+7 days", "+14 days", "+21 days"],
};
const pct = (x: number | null) => (x === null ? "—" : `${(x * 100).toFixed(1)} %`);
const num = (x: number | null, d = 3) => (x === null ? "—" : x.toFixed(d));
/** Descargas grandes del histórico: se publican en GitHub Releases en cada corrida (no se versionan en Git). */
const DESCARGAS_RELEASE = "https://github.com/garciamichel-dev/Vector/releases/download/descargas-historico";

function descargarCsv(nombre: string, contenido: string) {
  const blob = new Blob(["﻿" + contenido], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

const Kpi: React.FC<{ etiqueta: string; valor: string; ayuda?: React.ReactNode; termino?: ClaveGlosario }> = ({ etiqueta, valor, ayuda, termino }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-3">
    <div className="text-[11px] font-semibold text-slate-600">
      {termino ? <Termino id={termino}>{etiqueta}</Termino> : etiqueta}
    </div>
    <div className="text-lg font-bold text-slate-900 tabular-nums">{valor}</div>
    {ayuda && <div className="text-[10px] text-slate-500 leading-snug mt-0.5">{ayuda}</div>}
  </div>
);

export const HistoricoPanel: React.FC<{ municipioInicial: string }> = ({ municipioInicial }) => {
  const { idioma } = useI18n();
  const ay = useAyuda();
  const l: L = idioma === "en" ? "en" : "es";
  const tx = (es: string, en: string) => (l === "es" ? es : en);

  const [BASE, setBASE] = useState<string | null>(null);
  const [indice, setIndice] = useState<IndiceHistorico | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [anios, setAnios] = useState<number[]>([]);
  const [datos, setDatos] = useState<Record<number, FilaHistorico[]>>({});
  const [cargando, setCargando] = useState(false);

  const [tipo, setTipo] = useState<Tipo>("retrospectivo");
  const [h, setH] = useState<0 | 1 | 2 | 3>(0);
  const [umbral, setUmbral] = useState<50 | 70>(50);
  const [ambito, setAmbito] = useState<string>("todo"); // todo | 04 | 23 | 31 | clave de municipio
  const [ag, setAg] = useState<Agregacion>("mes");
  const [soloDefinitivos, setSoloDefinitivos] = useState(false);
  const [municipioGrafica, setMunicipioGrafica] = useState(municipioInicial);

  useEffect(() => setMunicipioGrafica(municipioInicial), [municipioInicial]);

  useEffect(() => {
    baseDatos().then((b) => setBASE(`${b}/historico`));
  }, []);

  useEffect(() => {
    if (!BASE) return;
    fetch(`${BASE}/index.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((ix: IndiceHistorico) => {
        setIndice(ix);
        setAnios(ix.anios);
        // Si ya hay suficientes pronósticos en vivo con resultado, empezar por ellos
        if (ix.conteos.dias_emision_prospectiva >= 56) setTipo("prospectivo");
      })
      .catch(() => setError(tx("El histórico aún no está publicado.", "The history has not been published yet.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [BASE]);

  useEffect(() => {
    if (!indice || !BASE) return;
    const faltan = anios.filter((a) => !datos[a]);
    if (!faltan.length) return;
    setCargando(true);
    const ids = indice.municipios.map((m) => m.id);
    Promise.all(
      faltan.map((a) =>
        fetch(`${BASE}/evaluacion_${a}.json`)
          .then((r) => r.json() as Promise<ArchivoEvaluacion>)
          .then((arch) => [a, desempacar(arch, ids)] as const)
      )
    )
      .then((res) => setDatos((prev) => ({ ...prev, ...Object.fromEntries(res) })))
      .catch(() => setError(tx("No se pudo cargar el histórico.", "Could not load the history.")))
      .finally(() => setCargando(false));
  }, [indice, anios, datos, l, BASE]);

  const nombreMun = useMemo(
    () => new Map((indice?.municipios ?? []).map((m) => [m.id, m.nombre])),
    [indice]
  );

  // Filtro base (sin horizonte) para poder comparar horizontes
  const base = useMemo(() => {
    const filas: FilaHistorico[] = [];
    for (const a of anios) for (const f of datos[a] ?? []) filas.push(f);
    return filas.filter((f) => {
      if (tipo !== "ambos" && f.prospectivo !== (tipo === "prospectivo")) return false;
      if (soloDefinitivos ? f.estado !== 0 : f.estado > 1) return false;
      if (ambito === "todo") return true;
      return ambito.length === 2 ? f.municipio.startsWith(ambito) : f.municipio === ambito;
    });
  }, [datos, anios, tipo, ambito, soloDefinitivos]);

  const filas = useMemo(
    () => base.filter((f) => f.h === h && (ag === "dia" || f.oficial)),
    [base, h, ag]
  );
  const global = useMemo(() => calcularMetricas(filas, umbral), [filas, umbral]);
  const curvaConf = useMemo(() => confiabilidad(filas), [filas]);

  // Intervalos de confianza (bootstrap por municipio): se calculan en segundo plano para no trabar la vista
  const [ic, setIc] = useState<IntervalosConfianza | null>(null);
  useEffect(() => {
    setIc(null);
    if (!filas.length) return;
    const id = window.setTimeout(() => setIc(bootstrapIC(filas, umbral, 200)), 50);
    return () => window.clearTimeout(id);
  }, [filas, umbral]);
  const conIc = (clave: keyof IntervalosConfianza, fmt: (x: number) => string) => {
    if (ic === null) return tx("IC 95 %: calculando…", "95% CI: computing…");
    const r = ic[clave];
    return r ? `IC 95 %: ${fmt(r[0])} – ${fmt(r[1])}` : "";
  };

  const porHorizonte = useMemo(
    () =>
      ([0, 1, 2, 3] as const).map((hh) =>
        calcularMetricas(base.filter((f) => f.h === hh && f.oficial), umbral)
      ),
    [base, umbral]
  );

  const porPeriodo = useMemo(() => {
    const grupos = new Map<string, FilaHistorico[]>();
    for (const f of filas) {
      const k = clavePeriodo(f, ag);
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k)!.push(f);
    }
    return [...grupos.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([k, fs]) => ({ periodo: k, m: calcularMetricas(fs, umbral) }));
  }, [filas, ag, umbral]);

  const porMunicipio = useMemo(() => {
    const grupos = new Map<string, FilaHistorico[]>();
    for (const f of filas) {
      if (!grupos.has(f.municipio)) grupos.set(f.municipio, []);
      grupos.get(f.municipio)!.push(f);
    }
    return [...grupos.entries()]
      .map(([id, fs]) => ({ id, m: calcularMetricas(fs, umbral) }))
      .filter((x) => x.m.brotes > 0)
      .sort((a, b) => b.m.brotes - a.m.brotes);
  }, [filas, umbral]);

  const calibracion = useMemo(() => {
    const bins = Array.from({ length: 10 }, (_, k) => ({ desde: k * 10, n: 0, brotes: 0 }));
    for (const f of filas) {
      if (f.brote === null) continue;
      const b = bins[Math.min(9, Math.floor(f.irv / 10))];
      b.n++;
      b.brotes += f.brote;
    }
    return bins;
  }, [filas]);

  const inicios = useMemo(() => iniciosDeBrote(base, umbral), [base, umbral]);
  const anticipacion = useMemo(() => {
    const a = inicios.filter((x) => x.anticipado).length;
    return { total: inicios.length, anticipados: a, pct: inicios.length ? a / inicios.length : null };
  }, [inicios]);

  // Serie Predicción vs Real del municipio elegido (o suma del ámbito)
  const serie = useMemo(() => {
    const objetivo = ambito.length === 5 ? ambito : municipioGrafica;
    const puntos = new Map<string, { semana: string; real: number | null; esperado: number; irv: number; umbral: number }>();
    for (const a of anios)
      for (const f of datos[a] ?? []) {
        if (!f.oficial || f.h !== h || f.municipio !== objetivo) continue;
        if (tipo !== "ambos" && f.prospectivo !== (tipo === "prospectivo")) continue;
        const semana = sumarSemanas(f.semanaRef, h);
        puntos.set(semana, {
          semana,
          real: f.casosRealesSemana,
          esperado: Math.round(f.casosEsperados * 10) / 10,
          irv: f.irv,
          umbral: f.umbral,
        });
      }
    return [...puntos.values()].sort((a, b) => (a.semana < b.semana ? -1 : 1));
  }, [datos, anios, h, tipo, ambito, municipioGrafica]);

  const descargarTablaPeriodos = () => {
    const encabezado = ["periodo", "pronosticos", "brotes", "alertas", "VP", "FP", "FN", "VN", "sensibilidad", "precision",
      "especificidad", "VPN", "F1", "MCC", "PR_AUC", "AUC", "MAE_casos", "R2_log_casos"];
    descargarCsv(
      `vigivector_metricas_${tipo}_h${h}_irv${umbral}_${ag}.csv`,
      aCsv([
        encabezado,
        ...porPeriodo.map(({ periodo, m }) => [periodo, m.n, m.brotes, m.alertas, m.vp, m.fp, m.fn, m.vn, m.sensibilidad,
          m.precision, m.especificidad, m.vpn, m.f1, m.mcc, m.prAuc, m.auc, m.mae, m.r2Log]),
      ])
    );
  };

  if (error) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700 flex items-center gap-2">
        <Info className="w-4 h-4 text-[#0E5A6B]" /> {error}
      </div>
    );
  }
  if (!indice) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700 flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> {tx("Cargando histórico…", "Loading history…")}
      </div>
    );
  }

  const selectCls =
    "min-h-[40px] px-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]";

  return (
    <div className="space-y-5">
      {/* Encabezado y explicación */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <FlaskConical className="w-5 h-5 text-[#0E5A6B]" />
          {tx("Histórico: Predicción vs Real", "History: Prediction vs Actual")}
        </h2>
        <p className="text-sm text-slate-700">
          {tx(
            "Cada pronóstico que emite VigiVector se guarda con su fecha y después se compara con los casos que realmente publicó la Secretaría de Salud. Los retrospectivos son simulados semana a semana con un modelo que no había visto ese año; los prospectivos son los que el sistema emitió en vivo, cada día, y quedan registrados en GitHub antes de conocerse el resultado.",
            "Every forecast VigiVector issues is stored with its date and later compared with the cases actually published by the Ministry of Health. Retrospective forecasts are simulated week by week with a model that had not seen that year; prospective ones were issued live, daily, and are recorded on GitHub before the outcome is known."
          )}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <Kpi etiqueta={tx("Pronósticos guardados", "Stored forecasts")} valor={indice.conteos.pronosticos.toLocaleString("es-MX")} />
          <Kpi termino="retrospectivo" etiqueta={tx("Retrospectivos", "Retrospective")} valor={indice.conteos.retrospectivos.toLocaleString("es-MX")} />
          <Kpi
            termino="retrospectivo"
            etiqueta={tx("Prospectivos (en vivo)", "Prospective (live)")}
            valor={indice.conteos.prospectivos.toLocaleString("es-MX")}
            ayuda={
              indice.conteos.primera_emision_prospectiva
                ? tx(`Desde ${indice.conteos.primera_emision_prospectiva}, ${indice.conteos.dias_emision_prospectiva} días`, `Since ${indice.conteos.primera_emision_prospectiva}, ${indice.conteos.dias_emision_prospectiva} days`)
                : undefined
            }
          />
          <Kpi
            etiqueta={tx("Casos reales hasta", "Actual cases up to")}
            valor={indice.ultima_semana_con_datos}
            ayuda={tx("Semana más reciente con conteo completo", "Most recent week with complete count")}
          />
        </div>
        {tipo !== "retrospectivo" && global.n === 0 && (
          <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2">
            {tx(
              "Los pronósticos en vivo necesitan entre 1 y 6 semanas para tener resultado, más el retraso de notificación. Aparecerán aquí conforme la Secretaría de Salud publique los casos.",
              "Live forecasts need 1–6 weeks to have an outcome, plus reporting delay. They will appear here as the Ministry of Health publishes cases."
            )}
          </p>
        )}
      </div>

      {/* Filtros */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-end gap-3">
        <label className="text-[11px] font-semibold text-slate-600 flex flex-col gap-1">
          <Termino id="retrospectivo">{tx("Tipo", "Type")}</Termino>
          <select className={selectCls} value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>
            <option value="retrospectivo">{tx("Retrospectivo (simulado)", "Retrospective (simulated)")}</option>
            <option value="prospectivo">{tx("Prospectivo (en vivo)", "Prospective (live)")}</option>
            <option value="ambos">{tx("Ambos", "Both")}</option>
          </select>
        </label>
        <label className="text-[11px] font-semibold text-slate-600 flex flex-col gap-1">
          <Termino id="horizonte">{tx("Horizonte", "Horizon")}</Termino>
          <select className={selectCls} value={h} onChange={(e) => setH(Number(e.target.value) as 0 | 1 | 2 | 3)}>
            {HORIZONTES[l].map((lab, k) => (
              <option key={k} value={k}>{lab}</option>
            ))}
          </select>
        </label>
        <label className="text-[11px] font-semibold text-slate-600 flex flex-col gap-1">
          <Termino id="alertas">{tx("Alerta", "Alert")}</Termino>
          <select className={selectCls} value={umbral} onChange={(e) => setUmbral(Number(e.target.value) as 50 | 70)}>
            <option value={50}>{tx("Naranja o roja (IRV ≥ 50)", "Orange or red (IRV ≥ 50)")}</option>
            <option value={70}>{tx("Solo roja (IRV ≥ 70)", "Red only (IRV ≥ 70)")}</option>
          </select>
        </label>
        <label className="text-[11px] font-semibold text-slate-600 flex flex-col gap-1">
          {tx("Ámbito", "Scope")}
          <select className={selectCls} value={ambito} onChange={(e) => setAmbito(e.target.value)}>
            <option value="todo">{tx("Península completa", "Whole Peninsula")}</option>
            {Object.entries(ENTIDADES).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
            {indice.municipios
              .slice()
              .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
              .map((m) => (
                <option key={m.id} value={m.id}>{m.nombre} ({ENTIDADES[m.id.slice(0, 2)]})</option>
              ))}
          </select>
        </label>
        <label className="text-[11px] font-semibold text-slate-600 flex flex-col gap-1">
          {tx("Agrupar por", "Group by")}
          <select className={selectCls} value={ag} onChange={(e) => setAg(e.target.value as Agregacion)}>
            <option value="dia">{tx("Día de emisión", "Issue day")}</option>
            <option value="semana">{tx("Semana", "Week")}</option>
            <option value="mes">{tx("Mes", "Month")}</option>
            <option value="anio">{tx("Año", "Year")}</option>
          </select>
        </label>
        <fieldset className="text-[11px] font-semibold text-slate-600 flex flex-col gap-1">
          <legend>{tx("Años", "Years")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {indice.anios.map((a) => (
              <label key={a} className="inline-flex items-center gap-1 min-h-[40px] px-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={anios.includes(a)}
                  onChange={(e) => setAnios((prev) => (e.target.checked ? [...prev, a].sort() : prev.filter((x) => x !== a)))}
                />
                {a}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="inline-flex items-center gap-2 min-h-[40px] text-xs font-semibold text-slate-700">
          <input type="checkbox" checked={soloDefinitivos} onChange={(e) => setSoloDefinitivos(e.target.checked)} />
          <Termino id="definitivo">{tx("Solo resultados definitivos", "Final outcomes only")}</Termino>
        </label>
        {cargando && <Loader2 className="w-4 h-4 animate-spin text-[#0E5A6B]" />}
      </div>

      {/* Métricas globales */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <Kpi termino="n" etiqueta={tx("Pronósticos evaluados", "Forecasts scored")} valor={global.n.toLocaleString("es-MX")} />
        <Kpi termino="brotes" etiqueta={tx("Brotes reales", "Actual outbreaks")} valor={global.brotes.toLocaleString("es-MX")} ayuda={<Termino id="prevalencia">{tx(`Prevalencia ${pct(global.prevalencia)}`, `Prevalence ${pct(global.prevalencia)}`)}</Termino>} />
        <Kpi termino="prAuc" etiqueta={tx("PR-AUC (principal)", "PR-AUC (main)")} valor={num(global.prAuc)} ayuda={[conIc("prAuc", (x) => num(x)), tx(`sin información: ${num(global.prevalencia)}`, `uninformed: ${num(global.prevalencia)}`)].filter(Boolean).join(" · ")} />
        <Kpi termino="mcc" etiqueta={tx("MCC (principal)", "MCC (main)")} valor={num(global.mcc)} ayuda={conIc("mcc", (x) => num(x))} />
        <Kpi termino="sensibilidad" etiqueta={tx("Detecta (sensibilidad)", "Detects (sensitivity)")} valor={pct(global.sensibilidad)} ayuda={conIc("sensibilidad", (x) => pct(x))} />
        <Kpi termino="precision" etiqueta={tx("Acierta (precisión)", "Correct (precision)")} valor={pct(global.precision)} ayuda={conIc("precision", (x) => pct(x))} />
        <Kpi termino="especificidad" etiqueta={tx("Especificidad", "Specificity")} valor={pct(global.especificidad)} ayuda={conIc("especificidad", (x) => pct(x))} />
        <Kpi termino="auc" etiqueta="AUC" valor={num(global.auc)} ayuda={conIc("auc", (x) => num(x))} />
        <Kpi termino="vpn" etiqueta={tx("Valor predictivo negativo", "Negative predictive value")} valor={pct(global.vpn)} />
        <Kpi termino="f1" etiqueta="F1" valor={num(global.f1)} ayuda={conIc("f1", (x) => num(x))} />
        <Kpi termino="brier" etiqueta="Brier" valor={num(global.brier, 4)} ayuda={tx("0 = perfecto", "0 = perfect")} />
        <Kpi termino="brierSkill" etiqueta={tx("Habilidad de Brier", "Brier skill")} valor={num(global.brierSkill)} ayuda={tx("> 0 = mejor que la climatología", "> 0 = better than climatology")} />
        <Kpi termino="fpAccion" etiqueta={tx("Falsas alarmas con acción", "False alarms with action")} valor={global.fp ? `${global.fpConAccion} / ${global.fp}` : "—"} ayuda={tx("Posibles brotes evitados", "Possible prevented outbreaks")} />
        <Kpi termino="exactitud" etiqueta={tx("Exactitud", "Accuracy")} valor={pct(global.exactitud)} />
        <Kpi termino="mae" etiqueta={tx("Error medio de casos", "Mean case error")} valor={global.mae === null ? "—" : global.mae.toFixed(1)} ayuda={tx("Casos por semana (MAE)", "Cases per week (MAE)")} />
        <Kpi
          termino="anticipacion"
          etiqueta={tx("Anticipación 14–21 días", "Lead time 14–21 days")}
          valor={pct(anticipacion.pct)}
          ayuda={tx(`${anticipacion.anticipados} de ${anticipacion.total} inicios de brote`, `${anticipacion.anticipados} of ${anticipacion.total} outbreak onsets`)}
        />
      </div>

      {/* Matriz de confusión y comparación por horizonte */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-slate-900 mb-2"><Termino id="matriz">{tx("Matriz de confusión", "Confusion matrix")}</Termino></h3>
          <table className="w-full text-xs text-center border-collapse">
            <thead>
              <tr>
                <th />
                <th className="p-2 text-slate-600">{tx("Hubo brote", "Outbreak")}</th>
                <th className="p-2 text-slate-600">{tx("No hubo", "No outbreak")}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th className="p-2 text-left text-slate-600">{tx("Alerta", "Alert")}</th>
                <td className="p-3 bg-emerald-50 font-bold text-emerald-900">{global.vp}<div className="text-[10px] font-normal"><Termino id="vp">{tx("Aciertos (VP)", "True positives (TP)")}</Termino></div></td>
                <td className="p-3 bg-amber-50 font-bold text-amber-900">{global.fp}<div className="text-[10px] font-normal"><Termino id="fp">{tx("Falsas alarmas (FP)", "False alarms (FP)")}</Termino></div></td>
              </tr>
              <tr>
                <th className="p-2 text-left text-slate-600">{tx("Sin alerta", "No alert")}</th>
                <td className="p-3 bg-red-50 font-bold text-red-900">{global.fn}<div className="text-[10px] font-normal"><Termino id="fn">{tx("Brotes sin aviso (FN)", "Missed (FN)")}</Termino></div></td>
                <td className="p-3 bg-slate-50 font-bold text-slate-900">{global.vn}<div className="text-[10px] font-normal"><Termino id="vn">{tx("Correctos sin alerta (VN)", "True negatives (TN)")}</Termino></div></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-4 overflow-x-auto">
          <h3 className="text-sm font-bold text-slate-900 mb-2">{tx("Comparación por horizonte", "Comparison by horizon")}</h3>
          <table className="w-full min-w-[520px] text-xs border-collapse">
            <thead>
              <tr className="text-left text-slate-600 border-b border-slate-200">
                <th className="py-1.5 pr-2"><Termino id="horizonte">{tx("Horizonte", "Horizon")}</Termino></th>
                <th className="py-1.5 pr-2"><Termino id="n">n</Termino></th>
                <th className="py-1.5 pr-2"><Termino id="brotes">{tx("Brotes", "Outbreaks")}</Termino></th>
                <th className="py-1.5 pr-2"><Termino id="sensibilidad">{tx("Detecta", "Detects")}</Termino></th>
                <th className="py-1.5 pr-2"><Termino id="precision">{tx("Acierta", "Correct")}</Termino></th>
                <th className="py-1.5 pr-2"><Termino id="especificidad">{tx("Especif.", "Specif.")}</Termino></th>
                <th className="py-1.5 pr-2"><Termino id="prAuc">PR-AUC</Termino></th>
                <th className="py-1.5 pr-2"><Termino id="mcc">MCC</Termino></th>
                <th className="py-1.5 pr-2"><Termino id="auc">AUC</Termino></th>
                <th className="py-1.5"><Termino id="r2log">R² log</Termino></th>
              </tr>
            </thead>
            <tbody>
              {porHorizonte.map((m, k) => (
                <tr key={k} className={`border-b border-slate-100 ${k === h ? "bg-[#0E5A6B]/5 font-semibold" : ""}`}>
                  <td className="py-1.5 pr-2">{HORIZONTES[l][k]}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{m.n.toLocaleString("es-MX")}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{m.brotes}</td>
                  <td className="py-1.5 pr-2">{pct(m.sensibilidad)}</td>
                  <td className="py-1.5 pr-2">{pct(m.precision)}</td>
                  <td className="py-1.5 pr-2">{pct(m.especificidad)}</td>
                  <td className="py-1.5 pr-2">{num(m.prAuc)}</td>
                  <td className="py-1.5 pr-2">{num(m.mcc)}</td>
                  <td className="py-1.5 pr-2">{num(m.auc)}</td>
                  <td className="py-1.5">{num(m.r2Log)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Gráfica Predicción vs Real */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="text-sm font-bold text-slate-900">
            {tx("Predicción vs Real por semana", "Prediction vs Actual by week")} · {HORIZONTES[l][h]}
          </h3>
          {ambito.length !== 5 && (
            <select className={selectCls} value={municipioGrafica} onChange={(e) => setMunicipioGrafica(e.target.value)}>
              {indice.municipios
                .slice()
                .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
                .map((m) => (
                  <option key={m.id} value={m.id}>{m.nombre}</option>
                ))}
            </select>
          )}
        </div>
        <p className="text-xs text-slate-600 mb-2">
          {tx(
            "Barras: casos reales de la semana. Línea azul: casos que el modelo esperaba para esa semana (cifra muy incierta: compárela con las barras para ver cuánto se equivoca). Línea naranja: IRV emitido (eje derecho). Línea punteada roja: umbral de brote del municipio.",
            "Bars: actual weekly cases. Blue line: cases the model expected for that week (highly uncertain: compare it with the bars to see how far off it is). Orange line: issued IRV (right axis). Dashed red line: municipal outbreak threshold."
          )}
        </p>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={serie} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="semana" tick={{ fontSize: 10 }} minTickGap={24} />
              <YAxis yAxisId="c" tick={{ fontSize: 10 }} />
              <YAxis yAxisId="i" orientation="right" domain={[0, 100]} tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={{ fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar yAxisId="c" dataKey="real" name={tx("Casos reales", "Actual cases")} fill="#D7263D" opacity={0.75} />
              <Line yAxisId="c" dataKey="esperado" name={tx("Casos esperados", "Expected cases")} stroke="#0E5A6B" dot={false} strokeWidth={2} />
              <Line yAxisId="i" dataKey="irv" name="IRV" stroke="#F07C1E" dot={false} strokeWidth={1.5} />
              {serie.length > 0 && (
                <ReferenceLine yAxisId="c" y={serie[serie.length - 1].umbral} stroke="#D7263D" strokeDasharray="4 4" />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Calibración por rango de IRV */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 overflow-x-auto">
        <h3 className="text-sm font-bold text-slate-900 mb-1"><Termino id="calibracion">{tx("Calibración", "Calibration")}</Termino>{tx(": ¿qué tan seguido hubo brote según el IRV?", ": how often an outbreak occurred by IRV")}</h3>
        <p className="text-xs text-slate-600 mb-2">
          {tx("Si el IRV funciona, el porcentaje de brotes reales debe subir con el IRV.", "If the IRV works, the share of actual outbreaks should rise with IRV.")}
        </p>
        <table className="w-full min-w-[560px] text-xs border-collapse">
          <thead>
            <tr className="text-left text-slate-600 border-b border-slate-200">
              <th className="py-1.5 pr-2"><Termino id="irv">IRV</Termino></th>
              {calibracion.map((b) => (
                <th key={b.desde} className="py-1.5 pr-2 text-center">{b.desde}–{b.desde + 9 + (b.desde === 90 ? 1 : 0)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-slate-100">
              <td className="py-1.5 pr-2 text-slate-600">{tx("Pronósticos", "Forecasts")}</td>
              {calibracion.map((b) => (
                <td key={b.desde} className="py-1.5 pr-2 text-center tabular-nums">{b.n.toLocaleString("es-MX")}</td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-2 text-slate-600">{tx("Con brote real", "With actual outbreak")}</td>
              {calibracion.map((b) => (
                <td key={b.desde} className="py-1.5 pr-2 text-center font-semibold tabular-nums">{b.n ? pct(b.brotes / b.n) : "—"}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Curva de confiabilidad de las probabilidades */}
      {curvaConf.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-slate-900 mb-1"><Termino id="curvaConfiabilidad">{tx("Curva de confiabilidad", "Reliability curve")}</Termino></h3>
          <p className="text-xs text-slate-600 mb-2">
            {tx("Cada punto es un decil de pronósticos: probabilidad promedio pronosticada contra frecuencia real de brotes. La diagonal es la calibración perfecta.",
                "Each point is a forecast decile: average forecast probability versus actual outbreak frequency. The diagonal is perfect calibration.")}
          </p>
          <div className="h-64 max-w-xl">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={curvaConf.map((c) => ({ p: Math.round(c.p * 1000) / 10, obs: Math.round(c.obs * 1000) / 10, ideal: Math.round(c.p * 1000) / 10, n: c.n }))}
                margin={{ top: 8, right: 8, left: -12, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="p" type="number" domain={[0, "dataMax"]} tick={{ fontSize: 10 }} unit=" %" name={tx("Pronosticado", "Forecast")} />
                <YAxis type="number" domain={[0, "dataMax"]} tick={{ fontSize: 10 }} unit=" %" />
                <Tooltip contentStyle={{ fontSize: 12 }} formatter={(v, k) => [`${v} %`, String(k)]} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line dataKey="ideal" name={tx("Calibración perfecta", "Perfect calibration")} stroke="#94a3b8" strokeDasharray="4 4" dot={false} />
                <Line dataKey="obs" name={tx("Frecuencia observada", "Observed frequency")} stroke="#0E5A6B" strokeWidth={2} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Tabla por periodo */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="text-sm font-bold text-slate-900">
            {tx("Métricas por periodo", "Metrics by period")} ({{ dia: tx("día de emisión", "issue day"), semana: tx("semana", "week"), mes: tx("mes", "month"), anio: tx("año", "year") }[ag]})
          </h3>
          <button data-ayuda={ay("tablero.descargarPeriodos")} type="button" onClick={descargarTablaPeriodos} className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-[#0E5A6B] hover:bg-slate-50">
            <Download className="w-4 h-4" /> CSV
          </button>
        </div>
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full min-w-[820px] text-xs border-collapse">
            <thead className="sticky top-0 bg-white">
              <tr className="text-left text-slate-600 border-b border-slate-200">
                {([
                  [tx("Periodo", "Period"), null], ["n", "n"], [tx("Brotes", "Outbreaks"), "brotes"], [tx("Alertas", "Alerts"), "alertas"],
                  [tx("VP", "TP"), "vp"], ["FP", "fp"], ["FN", "fn"], [tx("VN", "TN"), "vn"],
                  [tx("Detecta", "Detects"), "sensibilidad"], [tx("Acierta", "Correct"), "precision"],
                  [tx("Especif.", "Specif."), "especificidad"], ["AUC", "auc"], ["MAE", "mae"],
                ] as [string, ClaveGlosario | null][]).map(([c, id]) => (
                  <th key={c} className="py-1.5 pr-2">{id ? <Termino id={id}>{c}</Termino> : c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {porPeriodo.map(({ periodo, m }) => (
                <tr key={periodo} className="border-b border-slate-100 tabular-nums">
                  <td className="py-1.5 pr-2 font-semibold">{periodo}</td>
                  <td className="py-1.5 pr-2">{m.n}</td>
                  <td className="py-1.5 pr-2">{m.brotes}</td>
                  <td className="py-1.5 pr-2">{m.alertas}</td>
                  <td className="py-1.5 pr-2">{m.vp}</td>
                  <td className="py-1.5 pr-2">{m.fp}</td>
                  <td className="py-1.5 pr-2">{m.fn}</td>
                  <td className="py-1.5 pr-2">{m.vn}</td>
                  <td className="py-1.5 pr-2">{pct(m.sensibilidad)}</td>
                  <td className="py-1.5 pr-2">{pct(m.precision)}</td>
                  <td className="py-1.5 pr-2">{pct(m.especificidad)}</td>
                  <td className="py-1.5 pr-2">{num(m.auc)}</td>
                  <td className="py-1.5 pr-2">{m.mae === null ? "—" : m.mae.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Registro de brotes */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-bold text-slate-900 mb-1"><Termino id="anticipacion">{tx("Registro de brotes: ¿se anticiparon?", "Outbreak log: were they anticipated?")}</Termino></h3>
        <p className="text-xs text-slate-600 mb-2">
          {tx(
            "Cada inicio de brote real (semana que alcanza el umbral sin brote en las 2 previas) y si hubo alerta 14 a 21 días antes.",
            "Each actual outbreak onset (week reaching the threshold with no outbreak in the previous 2) and whether there was an alert 14–21 days earlier."
          )}
        </p>
        <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
          <table className="w-full min-w-[640px] text-xs border-collapse">
            <thead className="sticky top-0 bg-white">
              <tr className="text-left text-slate-600 border-b border-slate-200">
                <th className="py-1.5 pr-2">{tx("Semana de inicio", "Onset week")}</th>
                <th className="py-1.5 pr-2">{tx("Municipio", "Municipality")}</th>
                <th className="py-1.5 pr-2"><Termino id="umbral">{tx("Casos / umbral", "Cases / threshold")}</Termino></th>
                <th className="py-1.5 pr-2">{tx("¿Anticipado?", "Anticipated?")}</th>
                <th className="py-1.5 pr-2">{tx("Días antes", "Days ahead")}</th>
                <th className="py-1.5">{tx("IRV previo más alto", "Highest prior IRV")}</th>
              </tr>
            </thead>
            <tbody>
              {inicios.map((b) => (
                <tr key={`${b.municipio}-${b.semana}`} className="border-b border-slate-100">
                  <td className="py-1.5 pr-2 tabular-nums">{b.semana}</td>
                  <td className="py-1.5 pr-2">{nombreMun.get(b.municipio) ?? b.municipio}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{b.casos} / {b.umbral}</td>
                  <td className="py-1.5 pr-2">
                    {b.anticipado ? (
                      <span className="inline-flex items-center gap-1 text-emerald-800"><CheckCircle2 className="w-3.5 h-3.5" />{tx("Sí", "Yes")}</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-red-800"><XCircle className="w-3.5 h-3.5" />No</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2 tabular-nums">{b.diasAnticipacion ?? "—"}</td>
                  <td className="py-1.5 tabular-nums">{b.irvPrevio === null ? "—" : Math.round(b.irvPrevio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Desempeño por municipio */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-bold text-slate-900 mb-2">{tx("Desempeño por municipio (con al menos un brote)", "Performance by municipality (with at least one outbreak)")}</h3>
        <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
          <table className="w-full min-w-[620px] text-xs border-collapse">
            <thead className="sticky top-0 bg-white">
              <tr className="text-left text-slate-600 border-b border-slate-200">
                {([
                  [tx("Municipio", "Municipality"), null], ["n", "n"], [tx("Brotes", "Outbreaks"), "brotes"], [tx("Alertas", "Alerts"), "alertas"],
                  [tx("Detecta", "Detects"), "sensibilidad"], [tx("Acierta", "Correct"), "precision"], ["AUC", "auc"],
                ] as [string, ClaveGlosario | null][]).map(([c, id]) => (
                  <th key={c} className="py-1.5 pr-2">{id ? <Termino id={id}>{c}</Termino> : c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {porMunicipio.map(({ id, m }) => (
                <tr key={id} className="border-b border-slate-100 tabular-nums">
                  <td className="py-1.5 pr-2 font-semibold">{nombreMun.get(id) ?? id} <span className="text-slate-500 font-normal">({ENTIDADES[id.slice(0, 2)]})</span></td>
                  <td className="py-1.5 pr-2">{m.n}</td>
                  <td className="py-1.5 pr-2">{m.brotes}</td>
                  <td className="py-1.5 pr-2">{m.alertas}</td>
                  <td className="py-1.5 pr-2">{pct(m.sensibilidad)}</td>
                  <td className="py-1.5 pr-2">{pct(m.precision)}</td>
                  <td className="py-1.5 pr-2">{num(m.auc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Descargas */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <h3 className="text-sm font-bold text-slate-900">{tx("Datos completos para análisis y publicación", "Full data for analysis and publication")}</h3>
        <p className="text-xs text-slate-600">
          {tx(
            "Cada fila es un pronóstico con su resultado real. Incluye probabilidad, IRV, casos esperados, umbral, componentes, casos reales, estado del resultado y versión del modelo. Consulte el diccionario de datos.",
            "Each row is a forecast with its actual outcome. Includes probability, IRV, expected cases, threshold, components, actual cases, outcome status and model version. See the data dictionary."
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          {indice.anios.map((a) => (
            <a key={a} href={`${DESCARGAS_RELEASE}/pronosticos_vs_real_municipios_${a}.csv.gz`} rel="noopener noreferrer" className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-[#0E5A6B] hover:bg-slate-50">
              <Download className="w-4 h-4" /> {tx("Pronósticos vs real", "Forecasts vs actual")} {a}
            </a>
          ))}
          <a href={`${BASE}/descargas/DICCIONARIO.md`} download className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-[#0E5A6B] hover:bg-slate-50">
            <Download className="w-4 h-4" /> {tx("Diccionario de datos", "Data dictionary")}
          </a>
          <a href={`${DESCARGAS_RELEASE}/casos_observados_ultimo_corte.csv.gz`} rel="noopener noreferrer" className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-[#0E5A6B] hover:bg-slate-50">
            <Download className="w-4 h-4" /> {tx("Casos observados", "Observed cases")}
          </a>
          <a href={`${BASE}/descargas/colonias_ajustes.csv`} download className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-[#0E5A6B] hover:bg-slate-50">
            <Download className="w-4 h-4" /> {tx("Ajustes por colonia (AGEB)", "Neighborhood (AGEB) adjustments")}
          </a>
        </div>
        <p className="text-[11px] text-slate-500">
          {tx("Modelo", "Model")} {indice.version_modelo} · {tx("Actualizado", "Updated")} {indice.generado_en.replace("T", " ").slice(0, 16)}
        </p>
      </div>
    </div>
  );
};
