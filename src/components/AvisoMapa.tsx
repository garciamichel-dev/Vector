/** Aviso temporal sobre el mapa público (Administración → Aviso en el mapa). */
import { X } from "lucide-react";
import React, { useEffect, useState } from "react";
import { leerConfigPublica, type ConfigPublica } from "../services/configuracion";

type AvisoConfig = NonNullable<ConfigPublica["aviso_mapa"]>;

/** ¿El aviso sigue vigente? (sin fecha límite, o hasta el final de ese día en Mérida). */
export function avisoVigente(a?: ConfigPublica["aviso_mapa"]): boolean {
  if (!a?.activo || !a.texto?.trim()) return false;
  if (!a.hasta) return true;
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Merida" });
  return hoy <= a.hasta;
}

export const BannerMapa: React.FC<{ aviso: AvisoConfig; onCerrar?: () => void }> = ({ aviso, onCerrar }) => (
  <div role="status" className={`flex items-start gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold shadow-md ${
    aviso.nivel === "importante" ? "bg-amber-50 border-amber-300 text-amber-950" : "bg-sky-50 border-sky-300 text-sky-950"
  }`}>
    <span className="flex-1">{aviso.texto}</span>
    {onCerrar && (
      <button type="button" onClick={onCerrar} aria-label="Cerrar aviso" data-ayuda="Oculta este aviso mientras navegas." className="-mr-1.5 -my-1 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-black/5">
        <X className="w-4 h-4" />
      </button>
    )}
  </div>
);

/** Carga el aviso público y lo muestra mientras esté vigente (la persona puede cerrarlo). */
export const AvisoMapa: React.FC = () => {
  const [aviso, setAviso] = useState<AvisoConfig | null>(null);
  const [cerrado, setCerrado] = useState(false);
  useEffect(() => {
    leerConfigPublica()
      .then((c) => setAviso(avisoVigente(c?.aviso_mapa) ? c!.aviso_mapa! : null))
      .catch(() => {});
  }, []);
  if (!aviso || cerrado) return null;
  return (
    <div className="pointer-events-auto max-w-xl">
      <BannerMapa aviso={aviso} onCerrar={() => setCerrado(true)} />
    </div>
  );
};
