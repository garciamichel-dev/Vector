import { describe, expect, it } from "vitest";
import { puntuacionPrioridad, topPrioridades } from "../components/tablero/PrioridadesSemana";
import type { RiskProps } from "../data/types";

const m = (id: string, irv: number, orden?: number | null, irv14 = irv): RiskProps => ({
  id, nombre: `M${id}`, tipo: "municipio", irv, nivel: "verde", tendencia: "estable",
  componentes: { clima: 50, casos: 50, estructura: 50, reportes: 0 }, es_estimacion: false,
  pronostico: [{ horizonte_dias: 14, irv: irv14, nivel: "verde" }], irv_14_orden: orden,
});

describe("Top municipios prioritarios", () => {
  it("ordena por el IRV a +14 días sin confirmación y desempata con el IRV de hoy", () => {
    const lista = [m("a", 40, 55), m("b", 60, 55), m("c", 30, 80), m("d", 90, 10)];
    expect(topPrioridades(lista, 3).map((x) => x.id)).toEqual(["c", "b", "a"]);
  });
  it("sin puntuación de orden usa el pronóstico a +14 días", () => {
    expect(puntuacionPrioridad(m("x", 20, null, 64))).toBe(64);
    expect(puntuacionPrioridad(m("y", 20, undefined, 33))).toBe(33);
  });
  it("respeta el tamaño pedido", () => {
    const lista = Array.from({ length: 20 }, (_, i) => m(String(i), i, i));
    expect(topPrioridades(lista, 7)).toHaveLength(7);
  });
});
