/**
 * Descripción emergente de los botones de toda la plataforma.
 *
 * Cualquier elemento con el atributo data-ayuda="…" muestra ese texto:
 *   - con ratón: al pasar encima (tras un instante),
 *   - con teclado: al enfocarlo,
 *   - en celular: al mantenerlo presionado (medio segundo); soltar no activa el botón.
 * Un solo componente para todo el sitio, montado una vez en App.
 */
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const RETRASO_MS = 350;
const PRESION_MS = 500;
const ID = "vv-ayuda-flotante";

interface Estado { texto: string; x: number; y: number; arriba: boolean }

function objetivo(e: EventTarget | null): HTMLElement | null {
  return e instanceof Element ? (e.closest("[data-ayuda]") as HTMLElement | null) : null;
}

function posicion(el: HTMLElement, texto: string): Estado {
  const r = el.getBoundingClientRect();
  const arriba = r.bottom + 90 > window.innerHeight && r.top > 100;
  return { texto, x: r.left + r.width / 2, y: arriba ? r.top - 8 : r.bottom + 8, arriba };
}

export const AyudaFlotante: React.FC = () => {
  const [estado, setEstado] = useState<Estado | null>(null);
  const actual = useRef<HTMLElement | null>(null);
  const temporizador = useRef<number | undefined>(undefined);
  const porPresion = useRef(false);
  const caja = useRef<HTMLDivElement>(null);
  const [desplazamiento, setDesplazamiento] = useState(0);

  useEffect(() => {
    const ocultar = () => {
      window.clearTimeout(temporizador.current);
      if (actual.current?.getAttribute("aria-describedby") === ID) actual.current.removeAttribute("aria-describedby");
      actual.current = null;
      setEstado(null);
    };
    const mostrar = (el: HTMLElement) => {
      const texto = el.getAttribute("data-ayuda")?.trim();
      if (!texto) return;
      actual.current = el;
      if (!el.hasAttribute("aria-describedby")) el.setAttribute("aria-describedby", ID);
      setDesplazamiento(0);
      setEstado(posicion(el, texto));
    };

    const alEntrar = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const el = objetivo(e.target);
      if (!el || el === actual.current) return;
      window.clearTimeout(temporizador.current);
      setEstado(null);
      actual.current = el;
      temporizador.current = window.setTimeout(() => mostrar(el), RETRASO_MS);
    };
    const alSalir = (e: PointerEvent) => {
      if (e.pointerType === "touch" || !actual.current) return;
      const hacia = e.relatedTarget instanceof Node ? e.relatedTarget : null;
      if (hacia && actual.current.contains(hacia)) return;
      ocultar();
    };
    const alEnfocar = (e: FocusEvent) => {
      const el = objetivo(e.target);
      if (!el) return;
      // Solo con teclado (no al hacer clic con el ratón)
      try {
        if (!(e.target as HTMLElement).matches(":focus-visible")) return;
      } catch {
        /* navegadores sin :focus-visible */
      }
      window.clearTimeout(temporizador.current);
      mostrar(el);
    };
    const alDesenfocar = () => {
      if (!porPresion.current) ocultar();
    };

    // Celular: mantener presionado
    const alPresionar = (e: PointerEvent) => {
      if (e.pointerType !== "touch") {
        if (estadoVisible()) ocultar();
        return;
      }
      if (porPresion.current) {
        porPresion.current = false;
        ocultar();
      }
      const el = objetivo(e.target);
      if (!el) return;
      window.clearTimeout(temporizador.current);
      temporizador.current = window.setTimeout(() => {
        porPresion.current = true;
        mostrar(el);
        if (navigator.vibrate) navigator.vibrate(10);
      }, PRESION_MS);
    };
    const alSoltar = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      window.clearTimeout(temporizador.current);
      if (porPresion.current) window.setTimeout(() => porPresion.current && ocultar(), 4000);
    };
    // Si se mostró por presión larga, el clic que sigue no activa el botón
    const alClic = (e: MouseEvent) => {
      if (porPresion.current && objetivo(e.target) === actual.current) {
        e.preventDefault();
        e.stopPropagation();
        porPresion.current = false;
      }
    };
    const alMenu = (e: Event) => {
      if (porPresion.current || objetivo(e.target)) {
        if (objetivo(e.target)) e.preventDefault();
      }
    };
    const alTecla = (e: KeyboardEvent) => e.key === "Escape" && ocultar();
    const estadoVisible = () => !!actual.current;

    document.addEventListener("pointerover", alEntrar, true);
    document.addEventListener("pointerout", alSalir, true);
    document.addEventListener("focusin", alEnfocar, true);
    document.addEventListener("focusout", alDesenfocar, true);
    document.addEventListener("pointerdown", alPresionar, true);
    document.addEventListener("pointerup", alSoltar, true);
    document.addEventListener("pointercancel", alSoltar, true);
    document.addEventListener("click", alClic, true);
    document.addEventListener("contextmenu", alMenu, true);
    document.addEventListener("keydown", alTecla, true);
    window.addEventListener("scroll", ocultar, true);
    window.addEventListener("resize", ocultar);
    return () => {
      window.clearTimeout(temporizador.current);
      document.removeEventListener("pointerover", alEntrar, true);
      document.removeEventListener("pointerout", alSalir, true);
      document.removeEventListener("focusin", alEnfocar, true);
      document.removeEventListener("focusout", alDesenfocar, true);
      document.removeEventListener("pointerdown", alPresionar, true);
      document.removeEventListener("pointerup", alSoltar, true);
      document.removeEventListener("pointercancel", alSoltar, true);
      document.removeEventListener("click", alClic, true);
      document.removeEventListener("contextmenu", alMenu, true);
      document.removeEventListener("keydown", alTecla, true);
      window.removeEventListener("scroll", ocultar, true);
      window.removeEventListener("resize", ocultar);
    };
  }, []);

  // Mantener la caja dentro de la pantalla
  useEffect(() => {
    if (!estado || !caja.current) return;
    const r = caja.current.getBoundingClientRect();
    const margen = 8;
    let dx = 0;
    if (r.left < margen) dx = margen - r.left;
    else if (r.right > window.innerWidth - margen) dx = window.innerWidth - margen - r.right;
    setDesplazamiento(dx);
  }, [estado]);

  if (!estado) return null;
  return createPortal(
    <div
      ref={caja}
      id={ID}
      role="tooltip"
      style={{
        position: "fixed",
        left: estado.x + desplazamiento,
        top: estado.y,
        transform: `translate(-50%, ${estado.arriba ? "-100%" : "0"})`,
      }}
      className="z-[100] pointer-events-none max-w-[300px] w-max rounded-xl bg-slate-900 text-white text-xs leading-snug font-medium px-3 py-2 shadow-xl"
    >
      {estado.texto}
    </div>,
    document.body,
  );
};
