import { describe, expect, it } from "vitest";
import { leerCsv } from "../utils/csv";

describe("leerCsv", () => {
  it("lee comillas, comas y saltos de línea dentro de celdas", () => {
    const t = '﻿"clave","maya_revisado"\r\n"nav.mapa","Mapa, ""u"" k\'aba\'"\n"x","línea 1\nlínea 2"\n\n';
    expect(leerCsv(t)).toEqual([
      ["clave", "maya_revisado"],
      ["nav.mapa", 'Mapa, "u" k\'aba\''],
      ["x", "línea 1\nlínea 2"],
    ]);
  });
  it("acepta la última fila sin salto de línea y celdas vacías", () => {
    expect(leerCsv("a,b,c\n1,,3")).toEqual([["a", "b", "c"], ["1", "", "3"]]);
  });
});
