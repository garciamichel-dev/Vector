import { GitCompareArrows, Loader2, X } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { dataProvider } from "../../data/DataProvider";
import type { GeoFeature, RiskProps, SeriePunto } from "../../data/types";
import { useI18n } from "../../i18n";
import { Termino } from "../Termino";
import { useAyuda } from "../../config/ayudas";

const COLORES = ["#0E5A6B", "#D7263D", "#7C3AED"];

/**
 * Compara hasta 3 municipios: IRV semanal (historia y pronóstico) y casos con el canal endémico
 * (cuartiles de los 5 años previos) de cada uno.
 */
export const CompararMunicipios: React.FC<{ municipios: GeoFeature<RiskProps>[]; inicial: string }> = ({
  municipios,
  inicial,
}) => {
  const { idioma } = useI18n();
  const ay = useAyuda();
  const tx = (es: string, en: string) => (idioma === "en" ? en : es);
  const [sel, setSel] = useState<string[]>([inicial]);
  const [series, setSeries] = useState<Record<string, SeriePunto[]>>({});
  const [cargando, setCargando] = useState(false);
  const nombre = useMemo(() => new Map(municipios.map((m) => [m.properties.id, m.properties.nombre])), [municipios]);
  const props = useMemo(() => new Map(municipios.map((m) => [m.properties.id, m.properties])), [municipios]);

  useEffect(() => setSel((s) => (s.includes(inicial) ? s : [inicial, ...s].slice(0, 3))), [inicial]);

  useEffect(() => {
    const faltan = sel.filter((id) => !series[id]);
    if (!faltan.length) return;
    setCargando(true);
    Promise.all(faltan.map((id) => dataProvider.getSerie(id).then((s) => [id, s] as const).catch(() => [id, []] as const)))
      .then((res) => setSeries((prev) => ({ ...prev, ...Object.fromEntries(res) })))
      .finally(() => setCargando(false));
  }, [sel, series]);

  const datosIrv = useMemo(() => {
    const fechas = [...new Set(sel.flatMap((id) => (series[id] ?? []).map((p) => p.fecha)))].sort();
    return fechas.map((f) => {
      const fila: Record<string, string | number | null> = { fecha: f.slice(5) };
      for (const id of sel) {
        const p = (series[id] ?? []).find((x) => x.fecha === f);
        fila[id] = p ? p.irv : null;
      }
      return fila;
    });
  }, [sel, series]);

  const primeraPronostico = useMemo(() => {
    const s = series[sel[0]] ?? [];
    const i = s.findIndex((p) => p.es_pronostico);
    return i >= 0 ? s[i].fecha.slice(5) : undefined;
  }, [series, sel]);

  const agregar = (id: string) => {
    if (id && !sel.includes(id)) setSel((s) => [...s, id].slice(0, 3));
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
        <GitCompareArrows className="w-4 h-4 text-[#0E5A6B]" /> {tx("Comparar municipios", "Compare municipalities")}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        {sel.map((id, k) => (
          <span key={id} className="inline-flex items-center gap-1.5 pl-3 pr-1 min-h-[36px] rounded-full text-xs font-semibold text-white"
            style={{ backgroundColor: COLORES[k] }}>
            {nombre.get(id) ?? id} · IRV {props.get(id)?.irv ?? "—"}
            {sel.length > 1 && (
              <button data-ayuda={ay("tablero.quitarMunicipio")} type="button" aria-label={tx("Quitar", "Remove")} onClick={() => setSel((s) => s.filter((x) => x !== id))}
                className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-white/20"><X className="w-3.5 h-3.5" /></button>
            )}
          </span>
        ))}
        {sel.length < 3 && (
          <select value="" onChange={(e) => agregar(e.target.value)} aria-label={tx("Agregar municipio", "Add municipality")}
            className="min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900">
            <option value="">{tx("+ Agregar municipio", "+ Add municipality")}</option>
            {municipios.filter((m) => !sel.includes(m.properties.id)).map((m) => (
              <option key={m.properties.id} value={m.properties.id}>{m.properties.nombre}</option>
            ))}
          </select>
        )}
        {cargando && <Loader2 className="w-4 h-4 animate-spin text-[#0E5A6B]" />}
      </div>

      <div>
        <h3 className="text-sm font-bold text-slate-900 mb-1"><Termino id="irv">{tx("Índice de riesgo semanal", "Weekly risk index")}</Termino></h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={datosIrv} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <ReferenceArea y1={70} y2={100} fill="#D7263D" fillOpacity={0.06} />
              <ReferenceArea y1={50} y2={70} fill="#F07C1E" fillOpacity={0.06} />
              <XAxis dataKey="fecha" tick={{ fontSize: 10 }} minTickGap={18} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={{ fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 11 }} formatter={(v) => nombre.get(String(v)) ?? v} />
              {primeraPronostico && <ReferenceArea x1={primeraPronostico} fill="#64748b" fillOpacity={0.07} />}
              {sel.map((id, k) => (
                <Line key={id} type="monotone" dataKey={id} name={id} stroke={COLORES[k]} strokeWidth={2} dot={false} connectNulls />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="text-[11px] text-slate-500">{tx("La zona gris a la derecha es el pronóstico (+7, +14 y +21 días).", "The grey area on the right is the forecast (+7, +14 and +21 days).")}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {sel.map((id, k) => {
          const datos = (series[id] ?? []).filter((p) => !p.es_pronostico).map((p) => ({
            fecha: p.fecha.slice(5),
            casos: p.casos ?? null,
            banda: p.canal ? [p.canal[0], p.canal[2]] : null,
            mediana: p.canal ? p.canal[1] : null,
          }));
          return (
            <div key={id} className="rounded-xl border border-slate-200 p-3">
              <div className="text-xs font-bold mb-1" style={{ color: COLORES[k] }}>{nombre.get(id) ?? id}</div>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={datos} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="fecha" tick={{ fontSize: 9 }} minTickGap={16} />
                    <YAxis tick={{ fontSize: 9 }} allowDecimals={false} />
                    <Tooltip contentStyle={{ fontSize: 11 }} />
                    <Area dataKey="banda" name={tx("Canal endémico (Q1–Q3)", "Endemic channel (Q1–Q3)")} stroke="none" fill="#F2C230" fillOpacity={0.35} />
                    <Line dataKey="mediana" name={tx("Mediana histórica", "Historical median")} stroke="#a16207" strokeDasharray="3 3" dot={false} strokeWidth={1} />
                    <Line dataKey="casos" name={tx("Casos", "Cases")} stroke={COLORES[k]} strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-500">
        <Termino id="canalEndemico">{tx("Canal endémico", "Endemic channel")}</Termino>
        {tx(": banda amarilla entre el cuartil 1 y el 3 de los casos de esa semana en los 5 años previos. Casos por encima de la banda indican una semana epidémica.",
            ": yellow band between the 1st and 3rd quartiles of that week's cases in the previous 5 years. Cases above the band indicate an epidemic week.")}
      </p>
    </div>
  );
};
