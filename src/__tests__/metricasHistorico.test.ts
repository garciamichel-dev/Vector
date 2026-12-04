import { describe, expect, it } from "vitest";
import { auc, bootstrapIC, calcularMetricas, confiabilidad, prAuc, type FilaHistorico } from "../utils/metricasHistorico";

function fila(p: Partial<FilaHistorico>): FilaHistorico {
  return {
    prospectivo: false, fechaEmision: "2025-01-12", semanaRef: "2025-01-05", h: 0, municipio: "31050",
    probabilidad: 0.1, irv: 10, casosEsperados: 1, umbral: 3, casosRealesVentana: 0, casosRealesSemana: 0,
    brote: 0, estado: 0, oficial: true, acciones: 0, ...p,
  };
}

describe("calcularMetricas", () => {
  it("cuenta la matriz de confusión y deriva las métricas", () => {
    const filas = [
      fila({ irv: 80, brote: 1, probabilidad: 0.8 }), // VP
      fila({ irv: 60, brote: 0, probabilidad: 0.6, acciones: 2 }), // FP con acción
      fila({ irv: 20, brote: 1, probabilidad: 0.2 }), // FN
      fila({ irv: 10, brote: 0, probabilidad: 0.1 }), // VN
      fila({ irv: 5, brote: null }), // pendiente: no cuenta
    ];
    const m = calcularMetricas(filas, 50);
    expect([m.vp, m.fp, m.fn, m.vn]).toEqual([1, 1, 1, 1]);
    expect(m.n).toBe(4);
    expect(m.sensibilidad).toBeCloseTo(0.5);
    expect(m.precision).toBeCloseTo(0.5);
    expect(m.especificidad).toBeCloseTo(0.5);
    expect(m.mcc).toBeCloseTo(0);
    expect(m.fpConAccion).toBe(1);
    // Brier = ((0.8-1)² + 0.6² + (0.2-1)² + 0.1²) / 4
    expect(m.brier).toBeCloseTo((0.04 + 0.36 + 0.64 + 0.01) / 4);
  });
});

describe("auc", () => {
  it("vale 1 si todos los positivos puntúan más alto y 0.5 con empates totales", () => {
    expect(auc([0.1, 0.2, 0.8, 0.9], [0, 0, 1, 1])).toBe(1);
    expect(auc([0.5, 0.5, 0.5, 0.5], [0, 1, 0, 1])).toBe(0.5);
    expect(auc([1, 2], [0, 0])).toBeNull();
  });
});

describe("confiabilidad y bootstrap", () => {
  const filas: FilaHistorico[] = [];
  for (let m = 0; m < 20; m++) {
    for (let k = 0; k < 20; k++) {
      const p = k / 20;
      filas.push(fila({ municipio: String(31000 + m), probabilidad: p, irv: p * 100, brote: k % 5 === 0 ? 1 : 0 }));
    }
  }
  it("agrupa en deciles", () => {
    const c = confiabilidad(filas, 10);
    expect(c).toHaveLength(10);
    expect(c.reduce((a, x) => a + x.n, 0)).toBe(filas.length);
  });
  it("da intervalos que contienen la estimación puntual", () => {
    const ic = bootstrapIC(filas, 50, 100);
    const m = calcularMetricas(filas, 50);
    expect(ic.sensibilidad![0]).toBeLessThanOrEqual(m.sensibilidad!);
    expect(ic.sensibilidad![1]).toBeGreaterThanOrEqual(m.sensibilidad!);
  });
});

describe("PR-AUC (precisión promedio, igual que scikit-learn)", () => {
  it("coincide con average_precision_score sin y con empates", () => {
    // Valores de referencia calculados con sklearn.metrics.average_precision_score
    expect(prAuc([0.9, 0.8, 0.7, 0.6, 0.5, 0.4], [1, 0, 1, 0, 0, 1])).toBeCloseTo(0.7222222, 6);
    expect(prAuc([0.9, 0.9, 0.5, 0.5], [1, 0, 1, 0])).toBeCloseTo(0.5, 6);
    expect(prAuc([0.2, 0.2, 0.9, 0.4, 0.2], [0, 1, 1, 0, 1])).toBeCloseTo(0.7333333, 6);
  });
  it("es nula sin brotes o sin semanas sin brote", () => {
    expect(prAuc([0.1, 0.2], [0, 0])).toBeNull();
    expect(prAuc([0.1, 0.2], [1, 1])).toBeNull();
  });
});
