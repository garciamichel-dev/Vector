import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import es from "../i18n/es.json";
import yua from "../i18n/yua.json";
import { GLOSARIO } from "../config/glosario";

function claves(o: Record<string, unknown>, prefijo = ""): string[] {
  return Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === "object" ? claves(v as Record<string, unknown>, `${prefijo}${k}.`) : [`${prefijo}${k}`]);
}

describe("traducciones", () => {
  const base = claves(es);
  it("inglés tiene todas las claves del español", () => {
    const faltan = base.filter((k) => !claves(en).includes(k));
    expect(faltan).toEqual([]);
  });
  it("maya no tiene claves que no existan en español (las faltantes se muestran en español y se listan en la revisión)", () => {
    const sobran = claves(yua).filter((k) => !k.startsWith("_") && !base.includes(k));
    expect(sobran).toEqual([]);
  });
});

describe("glosario", () => {
  it("cada término tiene título, explicación y lectura en español e inglés", () => {
    for (const [id, e] of Object.entries(GLOSARIO)) {
      for (const campo of [e.titulo, e.que, e.lectura]) {
        expect(campo.es.trim().length, id).toBeGreaterThan(1);
        expect(campo.en.trim().length, id).toBeGreaterThan(1);
      }
    }
  });
});
