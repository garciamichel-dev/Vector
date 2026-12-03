#!/usr/bin/env node
/**
 * Revisión de la traducción al maya por un hablante nativo.
 *
 *   node scripts/traducciones.mjs exportar            → docs/traduccion_maya.csv
 *   node scripts/traducciones.mjs importar <archivo>  → aplica la columna "maya_revisado" a src/i18n/yua.json
 *
 * La hoja tiene: clave, español, inglés, maya actual, estado (falta / revisar) y dos columnas para el
 * revisor: maya_revisado y comentario. Se abre en Excel o Google Sheets (UTF-8, separado por comas).
 */
import fs from "node:fs";
import path from "node:path";

const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const leer = (l) => JSON.parse(fs.readFileSync(path.join(raiz, "src/i18n", `${l}.json`), "utf8"));
const plano = (o, p = "") =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? plano(v, `${p}${k}.`) : [[`${p}${k}`, String(v)]]));
const csv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

function exportar() {
  const es = plano(leer("es"));
  const en = Object.fromEntries(plano(leer("en")));
  const yua = Object.fromEntries(plano(leer("yua")));
  const filas = [["clave", "espanol", "ingles", "maya_actual", "estado", "maya_revisado", "comentario"]];
  let faltan = 0;
  for (const [k, v] of es) {
    const actual = yua[k] ?? "";
    if (!actual) faltan++;
    filas.push([k, v, en[k] ?? "", actual, actual ? "revisar" : "falta", "", ""]);
  }
  const destino = path.join(raiz, "docs", "traduccion_maya.csv");
  fs.writeFileSync(destino, "﻿" + filas.map((f) => f.map(csv).join(",")).join("\n") + "\n");
  console.log(`Exportado ${destino}: ${es.length} textos, ${faltan} sin traducción al maya.`);
}

function parsearCsv(texto) {
  const filas = [];
  let fila = [], campo = "", comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === ",") { fila.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      fila.push(campo); filas.push(fila); fila = []; campo = "";
    } else campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter((f) => f.some((x) => x.trim()));
}

function importar(archivo) {
  const filas = parsearCsv(fs.readFileSync(archivo, "utf8").replace(/^﻿/, ""));
  const enc = filas[0];
  const iClave = enc.indexOf("clave"), iRev = enc.indexOf("maya_revisado");
  if (iClave < 0 || iRev < 0) throw new Error("El archivo debe tener las columnas «clave» y «maya_revisado».");
  const yua = leer("yua");
  let n = 0;
  for (const f of filas.slice(1)) {
    const clave = f[iClave], valor = (f[iRev] ?? "").trim();
    if (!clave || !valor) continue;
    const partes = clave.split(".");
    let nodo = yua;
    for (const p of partes.slice(0, -1)) nodo = nodo[p] ??= {};
    nodo[partes.at(-1)] = valor;
    n++;
  }
  yua._revision = `revisado por hablante nativo (${new Date().toISOString().slice(0, 10)}, ${n} textos)`;
  fs.writeFileSync(path.join(raiz, "src/i18n/yua.json"), JSON.stringify(yua, null, 2) + "\n");
  console.log(`Aplicados ${n} textos revisados a src/i18n/yua.json`);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "exportar") exportar();
else if (cmd === "importar" && arg) importar(arg);
else console.log("Uso: node scripts/traducciones.mjs exportar | importar <archivo.csv>");
