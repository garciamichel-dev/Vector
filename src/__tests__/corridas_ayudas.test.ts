import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../services/firebase", () => ({ auth: {}, db: {} }));
vi.mock("../services/appcheck", () => ({ cabeceraAppCheck: async () => ({}) }));
vi.mock("firebase/firestore", () => ({ doc: () => ({}), onSnapshot: () => () => {} }));
vi.mock("../i18n", () => ({ useI18n: () => ({ idioma: "es" }) }));

const { avance, describirCorrida, formatoDuracion } = await import("../services/corridas");
const { AYUDAS } = await import("../config/ayudas");

const base = {
  id: 1, titulo: "Datos · todo · manual", etapas: "todo", programada: false, rama: "main", estado: "in_progress",
  conclusion: null, creada: "2026-12-03T10:00:00Z", iniciada: "2026-12-03T10:00:00Z", actualizada: "2026-12-03T10:05:00Z",
  url: "", duracion_s: null, estimado_s: 600,
};

describe("avance de una corrida", () => {
  it("estima con la mediana de corridas anteriores", () => {
    const a = avance(base, [], null, Date.parse("2026-12-03T10:05:00Z"));
    expect(a.fraccion).toBeCloseTo(0.5, 2);
    expect(a.restante).toBe(300);
    expect(a.excedido).toBe(false);
  });
  it("nunca llega a 100% antes de terminar y avisa si tarda de más", () => {
    const a = avance(base, [], null, Date.parse("2026-12-03T10:30:00Z"));
    expect(a.fraccion).toBeLessThan(1);
    expect(a.excedido).toBe(true);
  });
  it("sin estimación usa las etapas del proceso", () => {
    const a = avance({ ...base, estimado_s: null }, [], { etapas_total: 10, etapa_indice: 6 }, Date.parse("2026-12-03T10:05:00Z"));
    expect(a.fraccion).toBeCloseTo(0.55, 2);
    expect(a.restante).toBeNull();
  });
  it("en cola: 0%; terminada: 100%", () => {
    expect(avance({ ...base, estado: "queued" }, [], null).fraccion).toBe(0);
    expect(avance({ ...base, estado: "completed", conclusion: "success", duracion_s: 420 }, [], null).fraccion).toBe(1);
  });
  it("describe y formatea", () => {
    expect(describirCorrida("todo")).toMatch(/Actualización/);
    expect(describirCorrida("boletin", true)).toBe("Weekly bulletin");
    expect(formatoDuracion(75)).toBe("1 min 15 s");
    expect(formatoDuracion(3725)).toBe("1 h 02 min");
  });
});

describe("textos de ayuda de los botones", () => {
  it("todas las ayudas tienen español e inglés", () => {
    for (const [k, [es, en]] of Object.entries(AYUDAS)) {
      expect(es.trim().length, k).toBeGreaterThan(10);
      expect(en.trim().length, k).toBeGreaterThan(10);
    }
  });
  it("cada clave usada en el código existe", () => {
    const raiz = path.resolve(__dirname, "..");
    const archivos: string[] = [];
    const recorrer = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
      const p = path.join(d, e.name);
      if (e.isDirectory()) recorrer(p);
      else if (p.endsWith(".tsx")) archivos.push(p);
    });
    recorrer(raiz);
    const usadas = new Set<string>();
    for (const f of archivos) {
      const s = fs.readFileSync(f, "utf8");
      for (const m of s.matchAll(/\bay\("([a-zA-Z.]+)"/g)) usadas.add(m[1]);
      for (const m of s.matchAll(/\? "([a-z]+\.[a-zA-Z.]+)" : "([a-z]+\.[a-zA-Z.]+)"/g)) { usadas.add(m[1]); usadas.add(m[2]); }
    }
    for (const id of ["mapa", "reportar", "tablero", "simulador", "conoceme", "administracion"]) usadas.add(`nav.${id}`);
    for (const id of ["rutas", "bandeja", "brigadas", "comparar", "historico", "boletines", "avisos"]) usadas.add(`tablero.tab.${id}`);
    const faltan = [...usadas].filter((k) => !(k in AYUDAS) && /^(barra|nav|general|mapa|ficha|reportar|acceso|tablero|simulador|admin)\./.test(k));
    expect(faltan).toEqual([]);
    expect(usadas.size).toBeGreaterThan(50);
  });
});
