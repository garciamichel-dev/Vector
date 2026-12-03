/**
 * Estado compartido de las corridas del proceso de datos para todo el sitio: indicador en la barra
 * superior, panel en vivo de Administración y aviso al terminar.
 *
 * Consulta /api/corridas cada 6 s mientras hay una corrida en curso (o se acaba de lanzar una) y cada
 * 60 s en reposo; solo con la pestaña visible.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { obtenerCorridas, type Corrida, type Paso, type RespuestaCorridas } from "../services/corridas";

export interface AvisoTermino { corrida: Corrida; visto: boolean }

interface Contexto {
  datos: RespuestaCorridas | null;
  activa: Corrida | null;
  pasos: Paso[];
  /** Momento en que este navegador lanzó una corrida que todavía no aparece en GitHub. */
  esperandoDesde: number | null;
  marcarLanzada: () => void;
  refrescar: () => Promise<void>;
  termino: AvisoTermino | null;
  cerrarTermino: () => void;
}

const Ctx = createContext<Contexto | null>(null);

export const CorridasProvider: React.FC<{ esAdmin: boolean; children: React.ReactNode }> = ({ esAdmin, children }) => {
  const [datos, setDatos] = useState<RespuestaCorridas | null>(null);
  const [esperandoDesde, setEsperando] = useState<number | null>(null);
  const [termino, setTermino] = useState<AvisoTermino | null>(null);
  const activaPrevia = useRef<Corrida | null>(null);
  const esAdminRef = useRef(esAdmin);
  esAdminRef.current = esAdmin;

  const refrescar = useCallback(async () => {
    try {
      const d = await obtenerCorridas();
      setDatos(d);
      const previa = activaPrevia.current;
      // ¿Terminó la corrida que estaba en curso?
      if (previa && (!d.activa || d.activa.id !== previa.id)) {
        const fin = d.recientes.find((c) => c.id === previa.id);
        if (fin && fin.estado === "completed") {
          setTermino({ corrida: fin, visto: false });
          notificarNavegador(fin, esAdminRef.current);
        }
      }
      activaPrevia.current = d.activa;
      if (d.activa) setEsperando(null);
    } catch {
      /* sin conexión o GitHub no responde: se reintenta en la siguiente vuelta */
    }
  }, []);

  useEffect(() => {
    let vivo = true;
    let temporizador: number | undefined;
    const ciclo = async () => {
      if (document.visibilityState === "visible") await refrescar();
      if (!vivo) return;
      const rapido = activaPrevia.current || (esperandoDesde && Date.now() - esperandoDesde < 3 * 60 * 1000);
      temporizador = window.setTimeout(ciclo, rapido ? 6000 : 60000);
    };
    void ciclo();
    const alVolver = () => document.visibilityState === "visible" && void refrescar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      vivo = false;
      window.clearTimeout(temporizador);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [refrescar, esperandoDesde]);

  const marcarLanzada = useCallback(() => {
    setEsperando(Date.now());
    // Pedir permiso para avisar con una notificación del navegador cuando termine
    if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission().catch(() => {});
  }, []);

  return (
    <Ctx.Provider value={{
      datos, activa: datos?.activa ?? null, pasos: datos?.pasos_activa ?? [], esperandoDesde, marcarLanzada, refrescar,
      termino, cerrarTermino: () => setTermino(null),
    }}>
      {children}
    </Ctx.Provider>
  );
};

function notificarNavegador(c: Corrida, esAdmin: boolean) {
  if (!esAdmin || !("Notification" in window) || Notification.permission !== "granted") return;
  const ok = c.conclusion === "success";
  try {
    new Notification(ok ? "VigiVector: corrida terminada" : "VigiVector: la corrida no terminó bien", {
      body: ok ? "Los datos y el pronóstico se actualizaron." : `Resultado: ${c.conclusion ?? "desconocido"}. Revise Administración → Modelo y corridas.`,
      icon: "/pwa-192x192.png",
      tag: `corrida-${c.id}`,
    });
  } catch {
    /* algunos navegadores solo permiten notificaciones desde el service worker */
  }
}

export function useCorridas(): Contexto {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCorridas fuera de CorridasProvider");
  return c;
}

/** Versión segura para componentes que pueden montarse sin el proveedor (p. ej. en pruebas). */
export function useCorridasOpcional(): Contexto | null {
  return useContext(Ctx);
}
