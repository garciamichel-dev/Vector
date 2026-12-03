import React, { createContext, useContext, useEffect, useState } from "react";
import en from "./en.json";
import es from "./es.json";
import yua from "./yua.json";

export type Idioma = "es" | "en" | "yua";

const STORAGE_KEY = "vigivector_idioma";

const DICCIONARIOS: Record<Idioma, Record<string, unknown>> = {
  es,
  en,
  yua,
};

function buscarClave(obj: Record<string, unknown>, path: string): string | undefined {
  const parts = path.split(".");
  let cursor: unknown = obj;
  for (const part of parts) {
    if (!cursor || typeof cursor !== "object") return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === "string" ? cursor : undefined;
}

function interpolar(texto: string, vars?: Record<string, string | number>): string {
  if (!vars) return texto;
  return texto.replace(/\{\{(\w+)\}\}/g, (_, k: string) =>
    k in vars ? String(vars[k]) : `{{${k}}}`
  );
}

interface I18nContextValue {
  idioma: Idioma;
  setIdioma: (idioma: Idioma) => void;
  t: (clave: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [idioma, setIdiomaState] = useState<Idioma>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "es" || saved === "en" || saved === "yua") return saved;
    } catch {
      // Sin acceso a localStorage
    }
    return "es";
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, idioma);
    } catch {
      // Ignorar si está restringido
    }
    document.documentElement.lang = idioma === "yua" ? "yua" : idioma;
  }, [idioma]);

  const setIdioma = (nuevo: Idioma) => {
    setIdiomaState(nuevo);
  };

  // Textos en maya revisados por hablantes nativos (cargados desde Administración → Traducción maya)
  const [mayaRevisado, setMayaRevisado] = useState<Record<string, string>>({});
  useEffect(() => {
    if (idioma !== "yua") return;
    let activo = true;
    import("../services/configuracion")
      .then((m) => m.leerTraduccion())
      .then((x) => {
        if (activo) setMayaRevisado(x);
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [idioma]);

  const t = (clave: string, vars?: Record<string, string | number>): string => {
    const revisado = idioma === "yua" ? mayaRevisado[clave] : undefined;
    if (revisado) return interpolar(revisado, vars);
    const seleccionado = buscarClave(DICCIONARIOS[idioma], clave);
    // Respaldo automático al español si la clave no existe en maya u otro idioma
    const respaldo = seleccionado ?? buscarClave(DICCIONARIOS.es, clave) ?? clave;
    return interpolar(respaldo, vars);
  };

  return (
    <I18nContext.Provider value={{ idioma, setIdioma, t }}>
      {children}
    </I18nContext.Provider>
  );
};

export function traducirEstatico(
  clave: string,
  vars?: Record<string, string | number>
): string {
  let lang: Idioma = "es";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "es" || saved === "en" || saved === "yua") {
      lang = saved;
    }
  } catch {
    // Sin acceso a localStorage
  }
  const seleccionado = buscarClave(DICCIONARIOS[lang], clave);
  const respaldo = seleccionado ?? buscarClave(DICCIONARIOS.es, clave) ?? clave;
  return interpolar(respaldo, vars);
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n debe usarse dentro de I18nProvider.");
  }
  return ctx;
}
