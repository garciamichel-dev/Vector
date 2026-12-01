import type { Nivel } from "../data/types";

/** Definición accesible y centralizada del semáforo de riesgo vectorial (4 niveles). */
export interface NivelConfig {
  nivel: Nivel;
  min: number;
  max: number;
  color: string;
  borderColor: string;
  bgSoft: string;
  textColor: string;
  badgeTextColor: string;
  simbolo: string;
  labelKey: string;
  shortLabelKey: string;
}

export const SEMAFORO: Record<Nivel, NivelConfig> = {
  verde: {
    nivel: "verde",
    min: 0,
    max: 24,
    color: "#2E9E5B",
    borderColor: "#1D6B3C",
    bgSoft: "#EAF7EF",
    textColor: "#165730",
    badgeTextColor: "#FFFFFF",
    simbolo: "✓",
    labelKey: "semaforo.verde",
    shortLabelKey: "semaforo.verdeCorto",
  },
  amarillo: {
    nivel: "amarillo",
    min: 25,
    max: 49,
    color: "#F2C230",
    borderColor: "#A67F0A",
    bgSoft: "#FEF9E3",
    textColor: "#785A04",
    badgeTextColor: "#1E293B",
    simbolo: "ojo",
    labelKey: "semaforo.amarillo",
    shortLabelKey: "semaforo.amarilloCorto",
  },
  naranja: {
    nivel: "naranja",
    min: 50,
    max: 69,
    color: "#F07C1E",
    borderColor: "#A84E06",
    bgSoft: "#FFF1E6",
    textColor: "#8C3F04",
    badgeTextColor: "#FFFFFF",
    simbolo: "!",
    labelKey: "semaforo.naranja",
    shortLabelKey: "semaforo.naranjaCorto",
  },
  rojo: {
    nivel: "rojo",
    min: 70,
    max: 100,
    color: "#D7263D",
    borderColor: "#8E1222",
    bgSoft: "#FDECEF",
    textColor: "#8E1222",
    badgeTextColor: "#FFFFFF",
    simbolo: "⚠",
    labelKey: "semaforo.rojo",
    shortLabelKey: "semaforo.rojoCorto",
  },
};

export const NIVELES_ORDEN: Nivel[] = ["rojo", "naranja", "amarillo", "verde"];
export const NIVELES_LEYENDA: Nivel[] = ["verde", "amarillo", "naranja", "rojo"];

/** Convierte un valor IRV (0-100) en su nivel de semáforo correspondiente. */
export function irvANivel(irv: number): Nivel {
  if (irv >= 70) return "rojo";
  if (irv >= 50) return "naranja";
  if (irv >= 25) return "amarillo";
  return "verde";
}
