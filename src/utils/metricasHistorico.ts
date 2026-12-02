/**
 * Métricas de validación para el histórico Predicción vs Real.
 * Todas las fórmulas siguen las definiciones de /conoceme (sección Validación).
 */

export interface FilaHistorico {
  prospectivo: boolean;
  fechaEmision: string; // YYYY-MM-DD
  semanaRef: string; // YYYY-MM-DD (domingo)
  h: 0 | 1 | 2 | 3;
  municipio: string; // clave INEGI
  probabilidad: number;
  irv: number;
  casosEsperados: number; // semana t+h
  umbral: number;
  casosRealesVentana: number | null;
  casosRealesSemana: number | null; // semana t+h
  brote: 0 | 1 | null;
  estado: 0 | 1 | 2 | 3; // 0 definitivo, 1 provisional, 2 pendiente, 3 sin dato
  oficial: boolean;
}

/** Formato columnar publicado por el pipeline (public/data/v1/historico/evaluacion_AAAA.json). */
export interface ArchivoEvaluacion {
  t: number[];
  fe: string[];
  sr: string[];
  h: number[];
  m: number[];
  p: number[];
  i: number[];
  ce: number[];
  u: number[];
  cr: (number | null)[];
  cs: (number | null)[];
  b: (number | null)[];
  e: number[];
  o: number[];
}

export function desempacar(a: ArchivoEvaluacion, municipios: string[]): FilaHistorico[] {
  const n = a.t.length;
  const filas: FilaHistorico[] = new Array(n);
  for (let k = 0; k < n; k++) {
    filas[k] = {
      prospectivo: a.t[k] === 1,
      fechaEmision: a.fe[k],
      semanaRef: a.sr[k],
      h: a.h[k] as 0 | 1 | 2 | 3,
      municipio: municipios[a.m[k]],
      probabilidad: a.p[k],
      irv: a.i[k],
      casosEsperados: a.ce[k],
      umbral: a.u[k],
      casosRealesVentana: a.cr[k],
      casosRealesSemana: a.cs[k],
      brote: a.b[k] as 0 | 1 | null,
      estado: a.e[k] as 0 | 1 | 2 | 3,
      oficial: a.o[k] === 1,
    };
  }
  return filas;
}

export interface Metricas {
  n: number;
  brotes: number;
  alertas: number;
  vp: number;
  fp: number;
  fn: number;
  vn: number;
  sensibilidad: number | null; // VP / (VP + FN)
  precision: number | null; // VP / (VP + FP)
  especificidad: number | null; // VN / (VN + FP)
  vpn: number | null; // VN / (VN + FN)
  exactitud: number | null; // (VP + VN) / n
  f1: number | null;
  mcc: number | null; // coeficiente de correlación de Matthews
  auc: number | null; // área bajo la curva ROC (Mann-Whitney)
  prevalencia: number | null;
  mae: number | null; // error absoluto medio de casos (semana t+h)
  r2Log: number | null; // R² de log(1 + casos)
}

const div = (a: number, b: number) => (b > 0 ? a / b : null);

/** AUC por rangos (Mann-Whitney) con empates. */
export function auc(puntajes: number[], y: number[]): number | null {
  const pos = y.filter((v) => v === 1).length;
  const neg = y.length - pos;
  if (pos === 0 || neg === 0) return null;
  const orden = puntajes.map((s, i) => [s, y[i]] as const).sort((a, b) => a[0] - b[0]);
  let sumaRangosPos = 0;
  let i = 0;
  while (i < orden.length) {
    let j = i;
    while (j + 1 < orden.length && orden[j + 1][0] === orden[i][0]) j++;
    const rangoMedio = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (orden[k][1] === 1) sumaRangosPos += rangoMedio;
    i = j + 1;
  }
  return (sumaRangosPos - (pos * (pos + 1)) / 2) / (pos * neg);
}

export function calcularMetricas(filas: FilaHistorico[], umbralAlerta: number): Metricas {
  let vp = 0, fp = 0, fn = 0, vn = 0;
  const puntajes: number[] = [];
  const ys: number[] = [];
  let sumaAbs = 0, nCasos = 0;
  const logReal: number[] = [];
  const logPred: number[] = [];
  for (const f of filas) {
    if (f.brote === null) continue;
    const alerta = f.irv >= umbralAlerta;
    if (alerta && f.brote === 1) vp++;
    else if (alerta) fp++;
    else if (f.brote === 1) fn++;
    else vn++;
    puntajes.push(f.probabilidad);
    ys.push(f.brote);
    if (f.casosRealesSemana !== null) {
      sumaAbs += Math.abs(f.casosEsperados - f.casosRealesSemana);
      nCasos++;
      logReal.push(Math.log1p(f.casosRealesSemana));
      logPred.push(Math.log1p(Math.max(0, f.casosEsperados)));
    }
  }
  const n = vp + fp + fn + vn;
  const sens = div(vp, vp + fn);
  const prec = div(vp, vp + fp);
  const denomMcc = Math.sqrt((vp + fp) * (vp + fn) * (vn + fp) * (vn + fn));
  let r2: number | null = null;
  if (logReal.length > 2) {
    const media = logReal.reduce((a, b) => a + b, 0) / logReal.length;
    const ssTot = logReal.reduce((a, v) => a + (v - media) ** 2, 0);
    const ssRes = logReal.reduce((a, v, k) => a + (v - logPred[k]) ** 2, 0);
    r2 = ssTot > 0 ? 1 - ssRes / ssTot : null;
  }
  return {
    n,
    brotes: vp + fn,
    alertas: vp + fp,
    vp,
    fp,
    fn,
    vn,
    sensibilidad: sens,
    precision: prec,
    especificidad: div(vn, vn + fp),
    vpn: div(vn, vn + fn),
    exactitud: div(vp + vn, n),
    f1: sens !== null && prec !== null && sens + prec > 0 ? (2 * sens * prec) / (sens + prec) : null,
    mcc: denomMcc > 0 ? (vp * vn - fp * fn) / denomMcc : null,
    auc: auc(puntajes, ys),
    prevalencia: div(vp + fn, n),
    mae: nCasos ? sumaAbs / nCasos : null,
    r2Log: r2,
  };
}

/** Clave de periodo para agrupar. */
export type Agregacion = "dia" | "semana" | "mes" | "anio";

export function clavePeriodo(f: FilaHistorico, ag: Agregacion): string {
  switch (ag) {
    case "dia":
      return f.fechaEmision;
    case "semana":
      return f.semanaRef;
    case "mes":
      return f.semanaRef.slice(0, 7);
    case "anio":
      return f.semanaRef.slice(0, 4);
  }
}

export function sumarSemanas(fechaIso: string, semanas: number): string {
  const d = new Date(`${fechaIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 * semanas);
  return d.toISOString().slice(0, 10);
}

export interface InicioBrote {
  municipio: string;
  semana: string;
  casos: number;
  umbral: number;
  anticipado: boolean;
  diasAnticipacion: number | null;
  irvPrevio: number | null;
}

/**
 * Inicios de brote (semana con brote sin brote en las 2 previas) y si el sistema emitió alerta
 * 14 a 21 días antes (horizonte +21 o "hoy" con 3 semanas, o +14 / "hoy" con 2 semanas).
 */
export function iniciosDeBrote(filas: FilaHistorico[], umbralAlerta: number): InicioBrote[] {
  // Verdad semanal: de los pronósticos +7 días, la semana t+1 y sus casos reales
  const semanal = new Map<string, Map<string, { casos: number; umbral: number }>>();
  const pronostico = new Map<string, number>(); // municipio|semanaRef|h → IRV
  for (const f of filas) {
    if (!f.oficial) continue;
    pronostico.set(`${f.municipio}|${f.semanaRef}|${f.h}`, f.irv);
    if (f.h === 1 && f.casosRealesSemana !== null && (f.estado === 0 || f.estado === 1)) {
      const w = sumarSemanas(f.semanaRef, 1);
      if (!semanal.has(f.municipio)) semanal.set(f.municipio, new Map());
      semanal.get(f.municipio)!.set(w, { casos: f.casosRealesSemana, umbral: f.umbral });
    }
  }
  const salida: InicioBrote[] = [];
  for (const [municipio, semanas] of semanal) {
    for (const [w, v] of semanas) {
      if (v.casos < v.umbral) continue;
      const prev1 = semanas.get(sumarSemanas(w, -1));
      const prev2 = semanas.get(sumarSemanas(w, -2));
      if (!prev1 || !prev2) continue;
      if (prev1.casos >= prev1.umbral || prev2.casos >= prev2.umbral) continue;
      let dias: number | null = null;
      let irvPrevio: number | null = null;
      for (const [h, antes] of [[3, 3], [0, 3], [2, 2], [0, 2]] as const) {
        const irv = pronostico.get(`${municipio}|${sumarSemanas(w, -antes)}|${h}`);
        if (irv !== undefined && (irvPrevio === null || irv > irvPrevio)) irvPrevio = irv;
        if (irv !== undefined && irv >= umbralAlerta) {
          dias = 7 * antes;
          break;
        }
      }
      salida.push({
        municipio,
        semana: w,
        casos: v.casos,
        umbral: v.umbral,
        anticipado: dias !== null,
        diasAnticipacion: dias,
        irvPrevio,
      });
    }
  }
  return salida.sort((a, b) => (a.semana < b.semana ? 1 : -1));
}

export function aCsv(filas: (string | number | null)[][]): string {
  return filas
    .map((r) => r.map((c) => (c === null ? "" : /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(","))
    .join("\n");
}
