import { BookOpen, Loader2, Plus, Save, Trash2, ArrowUp, ArrowDown } from "lucide-react";
import React, { useEffect, useState } from "react";
import type { AutorPublicacion, Publicacion } from "../../data/types";
import { useI18n } from "../../i18n";
import { guardarPublicacion, leerPublicacion } from "../../services/gestion";
import { useAyuda } from "../../config/ayudas";

/** Autores predeterminados (los mismos de pipeline/publicacion_default.json). */
const PREDETERMINADOS: AutorPublicacion[] = [
  { titulo: "Dr.", nombres: "Michel", apellidos: "García García", institucion: "Universidad Autónoma de Yucatán", orcid: "0000-0003-2003-8412" },
  { titulo: "Dra.", nombres: "Cinhtia Maribel", apellidos: "González Segura", institucion: "Universidad Autónoma de Yucatán", orcid: "0000-0002-9042-8320" },
];

const ORCID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

/**
 * Editor de la cita oficial (administradores): autores en orden, institución, ORCID y DOI. El
 * pipeline lo lee cada día y regenera CITATION.cff, .zenodo.json y la sección "Cómo citar".
 */
export const EditorPublicacion: React.FC = () => {
  const { idioma } = useI18n();
  const ay = useAyuda();
  const tx = (es: string, en: string) => (idioma === "en" ? en : es);
  const [autores, setAutores] = useState<AutorPublicacion[] | null>(null);
  const [doi, setDoi] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    leerPublicacion()
      .then((p) => {
        setAutores(p?.autores?.length ? p.autores : PREDETERMINADOS);
        setDoi(p?.doi ?? "");
      })
      .catch(() => setAutores(PREDETERMINADOS));
  }, []);

  if (!autores) return <Loader2 className="w-5 h-5 animate-spin text-[#0E5A6B]" />;

  const cambiar = (i: number, campo: keyof AutorPublicacion, valor: string) =>
    setAutores(autores.map((a, k) => (k === i ? { ...a, [campo]: valor } : a)));
  const mover = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= autores.length) return;
    const nuevo = [...autores];
    [nuevo[i], nuevo[j]] = [nuevo[j], nuevo[i]];
    setAutores(nuevo);
  };
  const invalidos = autores.filter((a) => !a.nombres.trim() || !a.apellidos.trim() || (a.orcid && !ORCID.test(a.orcid.trim())));

  const guardar = async () => {
    setGuardando(true);
    setMensaje(null);
    try {
      const p: Publicacion = { autores, doi };
      await guardarPublicacion(p);
      setMensaje({ ok: true, texto: tx("Guardado. La cita se actualizará en la próxima corrida automática.", "Saved. The citation will update on the next automatic run.") });
    } catch (e) {
      setMensaje({ ok: false, texto: e instanceof Error ? e.message : tx("No se pudo guardar.", "Could not save.") });
    } finally {
      setGuardando(false);
    }
  };

  const campo = "min-h-[40px] px-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 w-full";
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 space-y-4">
      <div>
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#0E5A6B]" /> {tx("Cita y autores", "Citation and authors")}
        </h2>
        <p className="text-xs text-slate-600 mt-1">
          {tx("Autores en el orden en que deben aparecer en la cita (CITATION.cff, Zenodo y la sección «Cómo citar»).",
              "Authors in citation order (CITATION.cff, Zenodo and the «How to cite» section).")}
        </p>
      </div>
      <div className="space-y-3">
        {autores.map((a, i) => (
          <div key={i} className="rounded-xl border border-slate-200 p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <label className="sm:col-span-1 text-[11px] font-semibold text-slate-600">{tx("Título", "Title")}
              <input className={campo} value={a.titulo ?? ""} maxLength={20} onChange={(e) => cambiar(i, "titulo", e.target.value)} placeholder="Dr." /></label>
            <label className="sm:col-span-3 text-[11px] font-semibold text-slate-600">{tx("Nombre(s)", "Given names")}
              <input className={campo} value={a.nombres} onChange={(e) => cambiar(i, "nombres", e.target.value)} /></label>
            <label className="sm:col-span-2 text-[11px] font-semibold text-slate-600">{tx("Apellidos", "Family names")}
              <input className={campo} value={a.apellidos} onChange={(e) => cambiar(i, "apellidos", e.target.value)} /></label>
            <label className="sm:col-span-3 text-[11px] font-semibold text-slate-600">{tx("Institución", "Affiliation")}
              <input className={campo} value={a.institucion ?? ""} onChange={(e) => cambiar(i, "institucion", e.target.value)} /></label>
            <label className="sm:col-span-3 text-[11px] font-semibold text-slate-600">ORCID
              <input className={`${campo} font-mono text-xs ${a.orcid && !ORCID.test(a.orcid.trim()) ? "border-rose-500" : ""}`} value={a.orcid ?? ""}
                placeholder="0000-0000-0000-0000" onChange={(e) => cambiar(i, "orcid", e.target.value)} /></label>
            <div className="sm:col-span-12 flex gap-1 justify-end">
              <button data-ayuda={ay("admin.subirAutor")} type="button" onClick={() => mover(i, -1)} aria-label={tx("Subir", "Move up")} className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-100"><ArrowUp className="w-4 h-4" /></button>
              <button data-ayuda={ay("admin.bajarAutor")} type="button" onClick={() => mover(i, 1)} aria-label={tx("Bajar", "Move down")} className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-100"><ArrowDown className="w-4 h-4" /></button>
              <button data-ayuda={ay("admin.quitarAutor")} type="button" onClick={() => setAutores(autores.filter((_, k) => k !== i))} aria-label={tx("Quitar autor", "Remove author")}
                className="w-9 h-9 flex items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"><Trash2 className="w-4 h-4" /></button>
            </div>
          </div>
        ))}
        <button data-ayuda={ay("admin.agregarAutor")} type="button" onClick={() => setAutores([...autores, { nombres: "", apellidos: "", institucion: "", orcid: "" }])}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-dashed border-slate-400 text-xs font-semibold text-slate-700">
          <Plus className="w-4 h-4" /> {tx("Agregar autor", "Add author")}
        </button>
      </div>
      <label className="block text-[11px] font-semibold text-slate-600 max-w-md">
        DOI {tx("(cuando Zenodo lo asigne)", "(once Zenodo assigns it)")}
        <input className={campo} value={doi} placeholder="10.5281/zenodo.0000000" onChange={(e) => setDoi(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button data-ayuda={ay("admin.guardarCita")} type="button" onClick={() => void guardar()} disabled={guardando || invalidos.length > 0 || autores.length === 0}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#0E5A6B] text-white text-sm font-semibold disabled:opacity-50">
          {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {tx("Guardar", "Save")}
        </button>
        {invalidos.length > 0 && (
          <span className="text-xs text-rose-800">{tx("Revise nombres, apellidos y ORCID (formato 0000-0000-0000-0000).", "Check names and ORCID (format 0000-0000-0000-0000).")}</span>
        )}
        {mensaje && <span role="status" className={`text-xs font-semibold ${mensaje.ok ? "text-emerald-800" : "text-rose-800"}`}>{mensaje.texto}</span>}
      </div>
    </div>
  );
};
