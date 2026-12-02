import { Info } from "lucide-react";
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GLOSARIO, type ClaveGlosario } from "../config/glosario";
import { useI18n } from "../i18n";

/**
 * Término con explicación emergente. Se abre al pasar el ratón, al enfocarlo con el teclado
 * (Tab) o al tocarlo en el celular; se cierra al salir, con Esc o tocando fuera.
 * La ventana se dibuja en un portal con posición fija para que no la recorten las tablas con scroll.
 */
export const Termino: React.FC<{
  id: ClaveGlosario;
  /** Texto visible; si se omite, se usa el título del glosario. */
  children?: React.ReactNode;
  className?: string;
}> = ({ id, children, className = "" }) => {
  const { idioma } = useI18n();
  const l = idioma === "en" ? "en" : "es";
  const e = GLOSARIO[id];
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; ancho: number } | null>(null);
  const ancla = useRef<HTMLSpanElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const cierre = useRef<number | null>(null);
  const fijado = useRef(false); // abierto por toque/clic: no se cierra al salir el ratón
  const idCaja = useId();

  const cancelarCierre = () => {
    if (cierre.current !== null) {
      window.clearTimeout(cierre.current);
      cierre.current = null;
    }
  };
  const abrir = useCallback(() => {
    cancelarCierre();
    setAbierto(true);
  }, []);
  const cerrarLuego = useCallback(() => {
    if (fijado.current) return;
    cancelarCierre();
    cierre.current = window.setTimeout(() => setAbierto(false), 150);
  }, []);
  const cerrar = useCallback(() => {
    fijado.current = false;
    cancelarCierre();
    setAbierto(false);
  }, []);

  const colocar = useCallback(() => {
    const a = ancla.current?.getBoundingClientRect();
    if (!a) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const ancho = Math.min(340, vw - 16);
    const alto = caja.current?.offsetHeight ?? 220;
    const left = Math.max(8, Math.min(a.left + a.width / 2 - ancho / 2, vw - ancho - 8));
    const abajo = a.bottom + 8;
    const top = abajo + alto > vh - 8 && a.top - alto - 8 > 8 ? a.top - alto - 8 : Math.min(abajo, vh - alto - 8);
    setPos({ top: Math.max(8, top), left, ancho });
  }, []);

  useLayoutEffect(() => {
    if (abierto) colocar();
  }, [abierto, colocar]);

  useEffect(() => {
    if (!abierto) return;
    const tecla = (ev: KeyboardEvent) => ev.key === "Escape" && cerrar();
    const fuera = (ev: PointerEvent) => {
      const t = ev.target as Node;
      if (!ancla.current?.contains(t) && !caja.current?.contains(t)) cerrar();
    };
    const mover = () => colocar();
    window.addEventListener("keydown", tecla);
    window.addEventListener("pointerdown", fuera);
    window.addEventListener("scroll", mover, true);
    window.addEventListener("resize", mover);
    return () => {
      window.removeEventListener("keydown", tecla);
      window.removeEventListener("pointerdown", fuera);
      window.removeEventListener("scroll", mover, true);
      window.removeEventListener("resize", mover);
    };
  }, [abierto, cerrar, colocar]);

  useEffect(() => cancelarCierre, []);

  return (
    <>
      <span
        ref={ancla}
        role="button"
        tabIndex={0}
        aria-describedby={abierto ? idCaja : undefined}
        aria-expanded={abierto}
        onMouseEnter={abrir}
        onMouseLeave={cerrarLuego}
        onFocus={abrir}
        onBlur={cerrarLuego}
        onClick={(ev) => {
          // Dentro de un <label>, evita que el clic active el control (p. ej. marcar una casilla)
          ev.preventDefault();
          ev.stopPropagation();
          if (abierto && fijado.current) {
            cerrar();
          } else {
            fijado.current = true;
            abrir();
          }
        }}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            fijado.current = !abierto;
            if (abierto) cerrar();
            else abrir();
          }
        }}
        className={`inline-flex items-center gap-0.5 cursor-help underline decoration-dotted decoration-slate-400 underline-offset-2 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A6B] ${className}`}
      >
        {children ?? e.titulo[l]}
        <Info className="w-3 h-3 shrink-0 text-slate-400" aria-hidden="true" />
      </span>
      {abierto &&
        createPortal(
          <div
            ref={caja}
            id={idCaja}
            role="tooltip"
            onMouseEnter={abrir}
            onMouseLeave={cerrarLuego}
            style={{
              position: "fixed",
              top: pos?.top ?? -9999,
              left: pos?.left ?? -9999,
              width: pos?.ancho ?? 340,
              visibility: pos ? "visible" : "hidden",
            }}
            className="z-[1000] rounded-xl border border-slate-200 bg-white p-3 shadow-xl text-left normal-case font-normal tracking-normal"
          >
            <div className="text-xs font-bold text-slate-900">{e.titulo[l]}</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-700">{e.que[l]}</p>
            {"formula" in e && e.formula && (
              <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5 font-mono text-[11px] leading-snug text-slate-800">
                {typeof e.formula === "string" ? e.formula : e.formula[l]}
              </pre>
            )}
            <p className="mt-2 text-xs leading-relaxed text-slate-700">
              <span className="font-semibold text-[#0E5A6B]">{l === "es" ? "Cómo leerlo: " : "How to read it: "}</span>
              {e.lectura[l]}
            </p>
          </div>,
          document.body
        )}
    </>
  );
};
