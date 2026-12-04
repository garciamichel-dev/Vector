import { ListOrdered, MapPin, TrendingUp } from "lucide-react";
import React, { useMemo, useState } from "react";
import { useAyuda } from "../../config/ayudas";
import type { GeoFeature, RiskProps } from "../../data/types";
import { useI18n } from "../../i18n";
import { NivelBadge } from "../NivelBadge";
import { Termino } from "../Termino";

const ESTADOS: Record<string, string> = { "04": "Campeche", "23": "Quintana Roo", "31": "Yucatán" };
const OPCIONES = [5, 7, 10, 15];
/** 7 = 5 % de los 130 municipios: el presupuesto semanal evaluado en la versión 0.4 (experimento E1). */
const POR_OMISION = 7;

/** Puntuación con la que se ordena: IRV a +14 días sin confirmación; si falta, el del pronóstico o el de hoy. */
export function puntuacionPrioridad(p: RiskProps): number {
  if (typeof p.irv_14_orden === "number") return p.irv_14_orden;
  return p.pronostico.find((x) => x.horizonte_dias === 14)?.irv ?? p.irv;
}

/** Los n municipios de mayor prioridad (empates: mayor IRV de hoy, luego nombre). */
export function topPrioridades(municipios: RiskProps[], n: number): RiskProps[] {
  return [...municipios]
    .sort((a, b) => puntuacionPrioridad(b) - puntuacionPrioridad(a) || b.irv - a.irv || a.nombre.localeCompare(b.nombre, "es"))
    .slice(0, n);
}

/**
 * Vista operativa «Top municipios prioritarios de la semana» para brigadas con presupuesto fijo.
 * No reemplaza al semáforo oficial (naranja confirmado + rojo inmediato): lo complementa con un orden.
 */
export const PrioridadesSemana: React.FC<{
  municipios: GeoFeature<RiskProps>[];
  asignados: string[];
  onVerEnMapa: (id: string, tipo: "municipio" | "colonia") => void;
}> = ({ municipios, asignados, onVerEnMapa }) => {
  const { idioma } = useI18n();
  const ay = useAyuda();
  const tx = (es: string, en: string) => (idioma === "en" ? en : es);
  const [n, setN] = useState(POR_OMISION);
  const lista = useMemo(() => topPrioridades(municipios.map((m) => m.properties), n), [municipios, n]);
  const propios = new Set(asignados);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <ListOrdered className="w-4 h-4 text-[#0E5A6B]" /> {tx("Top municipios prioritarios de la semana", "Top priority municipalities this week")}
        </h2>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          {tx("Mostrar", "Show")}
          <select
            data-ayuda={tx("Cuántos municipios caben en el presupuesto semanal de brigadas. 7 equivale al 5 % de los 130 municipios.", "How many municipalities fit in the weekly brigade budget. 7 equals 5% of the 130 municipalities.")}
            value={n}
            onChange={(e) => setN(Number(e.target.value))}
            className="min-h-[40px] px-2 rounded-xl border border-slate-300 bg-white text-sm"
          >
            {OPCIONES.map((o) => (
              <option key={o} value={o}>
                {o}{o === POR_OMISION ? tx(" (5 %)", " (5%)") : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xs text-slate-600 leading-relaxed">
        {tx(
          "Ordena los municipios por su riesgo a +14 días para repartir un número fijo de visitas de brigada cada semana. No sustituye al semáforo oficial (naranja confirmado en dos semanas o rojo inmediato). En la validación de la versión 0.4, atender cada semana al 5 % superior mantuvo una carga estable (5.5 alertas por cada 100 municipio-semanas) y obtuvo un MCC de 0.253 en 2026 (regla del semáforo: 0.192), pero en 2025 detectó la mitad de los brotes (51 % frente a 71 %).",
          "Ranks municipalities by +14-day risk to allocate a fixed number of brigade visits each week. It does not replace the official traffic light (orange confirmed over two weeks or immediate red). In version 0.4 validation, attending the top 5% each week kept a stable load (5.5 alerts per 100 municipality-weeks) and achieved an MCC of 0.253 in 2026 (traffic-light rule: 0.192), but in 2025 it detected half of the outbreaks (51% vs 71%)."
        )}
      </p>
      {lista.length === 0 ? (
        <p className="text-sm text-slate-600">{tx("Aún no hay pronóstico publicado.", "No forecast published yet.")}</p>
      ) : (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full min-w-[560px] text-xs border-collapse">
            <thead>
              <tr className="text-left text-slate-600 border-b border-slate-200">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">{tx("Municipio", "Municipality")}</th>
                <th className="py-2 pr-2"><Termino id="irv">{tx("Semáforo hoy", "Light today")}</Termino></th>
                <th className="py-2 pr-2"><Termino id="irv">{tx("Riesgo +14 días", "Risk +14 days")}</Termino></th>
                <th className="py-2 pr-2">{tx("Señal", "Signal")}</th>
                <th className="py-2 pr-2">{tx("Casos semana", "Cases week")}</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {lista.map((m, i) => (
                <tr key={m.id} className={`border-b border-slate-100 ${propios.has(m.id) ? "bg-[#0E5A6B]/5 font-semibold" : ""}`}>
                  <td className="py-2 pr-2 tabular-nums">{i + 1}</td>
                  <td className="py-2 pr-2">
                    {m.nombre} <span className="text-slate-500 font-normal">({ESTADOS[m.id.slice(0, 2)] ?? ""})</span>
                  </td>
                  <td className="py-2 pr-2"><NivelBadge nivel={m.nivel} irv={m.irv} /></td>
                  <td className="py-2 pr-2 tabular-nums font-mono">{puntuacionPrioridad(m)}</td>
                  <td className="py-2 pr-2">
                    {m.riesgo_sube_14d ? (
                      <span className="inline-flex items-center gap-1 text-orange-900 font-bold">
                        <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" /> {tx("sube", "rising")}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-2 pr-2 tabular-nums">{m.casos_semana ?? "—"}</td>
                  <td className="py-2">
                    <button
                      type="button"
                      data-ayuda={ay("tablero.prioridades.mapa")}
                      onClick={() => onVerEnMapa(m.id, "municipio")}
                      className="inline-flex items-center gap-1 min-h-[36px] px-2 rounded-lg border border-slate-300 text-[11px] font-semibold text-[#0E5A6B] hover:bg-slate-50"
                    >
                      <MapPin className="w-3.5 h-3.5" /> {tx("Mapa", "Map")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {asignados.length > 0 && (
        <p className="text-[11px] text-slate-500">{tx("Resaltados: sus municipios asignados.", "Highlighted: your assigned municipalities.")}</p>
      )}
    </div>
  );
};
