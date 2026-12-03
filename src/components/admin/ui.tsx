/** Piezas compartidas del panel de administración. */
import { CheckCircle2, Loader2, Save, XCircle } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { dataProvider } from "../../data/DataProvider";
import { useI18n } from "../../i18n";
import { getHoyMeridaIso } from "../../utils/fechas";

export function useTx() {
  const { idioma } = useI18n();
  return (es: string, en: string) => (idioma === "en" ? en : es);
}

export const estiloCampo =
  "w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#0E5A6B]";

export const Tarjeta: React.FC<{ titulo: string; descripcion?: React.ReactNode; children: React.ReactNode; acciones?: React.ReactNode }> = ({
  titulo, descripcion, children, acciones,
}) => (
  <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="text-base font-bold text-slate-900">{titulo}</h2>
        {descripcion && <p className="text-xs text-slate-600 mt-0.5 max-w-3xl">{descripcion}</p>}
      </div>
      {acciones}
    </div>
    {children}
  </section>
);

export const Campo: React.FC<{ etiqueta: string; ayuda?: string; children: React.ReactNode }> = ({ etiqueta, ayuda, children }) => (
  <label className="block text-xs font-semibold text-slate-700 space-y-1">
    <span>{etiqueta}</span>
    {children}
    {ayuda && <span className="block font-normal text-[11px] text-slate-500">{ayuda}</span>}
  </label>
);

export const Interruptor: React.FC<{ etiqueta: string; valor: boolean; onCambio: (v: boolean) => void; ayuda?: string }> = ({
  etiqueta, valor, onCambio, ayuda,
}) => (
  <label className="flex items-start gap-3 py-1.5 cursor-pointer">
    <input type="checkbox" className="mt-1 w-4 h-4 accent-[#0E5A6B]" checked={valor} onChange={(e) => onCambio(e.target.checked)} />
    <span>
      <span className="block text-sm font-semibold text-slate-900">{etiqueta}</span>
      {ayuda && <span className="block text-xs text-slate-600">{ayuda}</span>}
    </span>
  </label>
);

export type Aviso = { ok: boolean; texto: string } | null;

export const Mensaje: React.FC<{ aviso: Aviso }> = ({ aviso }) =>
  aviso ? (
    <p role={aviso.ok ? "status" : "alert"} className={`flex items-start gap-1.5 text-xs font-semibold ${aviso.ok ? "text-emerald-800" : "text-rose-800"}`}>
      {aviso.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
      {aviso.texto}
    </p>
  ) : null;

export const BotonGuardar: React.FC<{ guardando: boolean; onClick: () => void; texto?: string; disabled?: boolean; ayuda?: string }> = ({
  guardando, onClick, texto, disabled, ayuda,
}) => {
  const tx = useTx();
  return (
    <button type="button" onClick={onClick} disabled={guardando || disabled}
      data-ayuda={ayuda ?? tx("Guarda los cambios de esta sección. Queda registrado en la bitácora.", "Saves this section's changes. It is recorded in the audit log.")}
      className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#0E5A6B] text-white text-sm font-semibold disabled:opacity-60">
      {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
      {texto ?? tx("Guardar", "Save")}
    </button>
  );
};

export const Cargando: React.FC = () => (
  <div className="py-10 flex justify-center" role="status"><Loader2 className="w-6 h-6 animate-spin text-[#0E5A6B]" /></div>
);

/** Ejecuta una acción de guardado y devuelve el aviso a mostrar. */
export async function intentar(fn: () => Promise<unknown>, ok: string): Promise<Aviso> {
  try {
    await fn();
    return { ok: true, texto: ok };
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    return { ok: false, texto: m.startsWith("{") ? "Permiso denegado o datos inválidos." : m };
  }
}

export function descargarArchivo(nombre: string, contenido: string, tipo = "text/csv;charset=utf-8") {
  const blob = new Blob(["﻿" + contenido], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function aCsv(encabezados: string[], filas: unknown[][]): string {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [encabezados, ...filas].map((f) => f.map(esc).join(",")).join("\n");
}

export const listaCorreos = (texto: string) =>
  [...new Set(texto.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))];

/** Municipios de la Península (nombre y clave INEGI), ordenados. */
export function useMunicipios(): { id: string; nombre: string }[] {
  const [m, setM] = useState<{ id: string; nombre: string }[]>([]);
  useEffect(() => {
    dataProvider.getMunicipios(getHoyMeridaIso())
      .then((fc) => setM(fc.features.map((f) => ({ id: f.properties.id, nombre: f.properties.nombre }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))))
      .catch(() => setM([]));
  }, []);
  return m;
}

const ESTADOS: Record<string, string> = { "04": "Camp.", "23": "Q. Roo", "31": "Yuc." };
export const nombreMunicipio = (m: { id: string; nombre: string }) => `${m.nombre} (${ESTADOS[m.id.slice(0, 2)] ?? ""})`;

export const SelectorMunicipios: React.FC<{ opciones: { id: string; nombre: string }[]; valor: string[]; onCambio: (v: string[]) => void }> = ({
  opciones, valor, onCambio,
}) => {
  const tx = useTx();
  const [filtro, setFiltro] = useState("");
  const visibles = useMemo(
    () => opciones.filter((o) => o.nombre.toLowerCase().includes(filtro.toLowerCase())),
    [opciones, filtro]
  );
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <input className={estiloCampo} placeholder={tx("Buscar municipio…", "Search municipality…")} value={filtro} onChange={(e) => setFiltro(e.target.value)} />
        <span className="text-xs font-semibold text-slate-600 whitespace-nowrap">{valor.length} {tx("elegidos", "selected")}</span>
      </div>
      <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 p-2 grid grid-cols-1 sm:grid-cols-2 gap-1">
        {visibles.map((o) => (
          <label key={o.id} className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={valor.includes(o.id)}
              onChange={(e) => onCambio(e.target.checked ? [...valor, o.id] : valor.filter((x) => x !== o.id))} />
            {nombreMunicipio(o)}
          </label>
        ))}
      </div>
    </div>
  );
};

export const formatoFecha = (iso?: string) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("es-MX", { timeZone: "America/Merida", dateStyle: "medium", timeStyle: "short" });
};
