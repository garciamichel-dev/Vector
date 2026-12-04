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
  /** Acciones de brigada registradas entre la emisión y el fin de la ventana objetivo. */
  acciones: number;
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
  a?: number[];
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
      acciones: a.a ? a.a[k] : 0,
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
  prAuc: number | null; // área bajo la curva precisión-sensibilidad (precisión promedio)
  prevalencia: number | null;
  mae: number | null; // error absoluto medio de casos (semana t+h)
  r2Log: number | null; // R² de log(1 + casos)
  brier: number | null; // media de (probabilidad − resultado)²
  brierSkill: number | null; // 1 − Brier / Brier de la prevalencia (climatología)
  fpConAccion: number; // falsas alarmas con acción de brigada registrada (posibles brotes evitados)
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

/**
 * PR-AUC como precisión promedio (igual que sklearn.metrics.average_precision_score):
 * Σ (Rₖ − Rₖ₋₁) · Pₖ recorriendo los umbrales de mayor a menor; los empates se tratan como un solo umbral.
 */
export function prAuc(puntajes: number[], y: number[]): number | null {
  const pos = y.filter((v) => v === 1).length;
  if (pos === 0 || pos === y.length) return null;
  const orden = puntajes.map((s, i) => [s, y[i]] as const).sort((a, b) => b[0] - a[0]);
  let vp = 0, fp = 0, recallPrevio = 0, area = 0;
  let i = 0;
  while (i < orden.length) {
    let j = i;
    while (j + 1 < orden.length && orden[j + 1][0] === orden[i][0]) j++;
    for (let k = i; k <= j; k++) {
      if (orden[k][1] === 1) vp++;
      else fp++;
    }
    const recall = vp / pos;
    area += (recall - recallPrevio) * (vp / (vp + fp));
    recallPrevio = recall;
    i = j + 1;
  }
  return area;
}

export function calcularMetricas(filas: FilaHistorico[], umbralAlerta: number): Metricas {
  let vp = 0, fp = 0, fn = 0, vn = 0;
  const puntajes: number[] = [];
  const ys: number[] = [];
  let sumaAbs = 0, nCasos = 0;
  let sumaBrier = 0, fpAccion = 0;
  const logReal: number[] = [];
  const logPred: number[] = [];
  for (const f of filas) {
    if (f.brote === null) continue;
    const alerta = f.irv >= umbralAlerta;
    if (alerta && f.brote === 1) vp++;
    else if (alerta) fp++;
    else if (f.brote === 1) fn++;
    else vn++;
    // AUC con el IRV (igual que el pipeline); la probabilidad desempata
    puntajes.push(f.irv + f.probabilidad * 1e-3);
    ys.push(f.brote);
    sumaBrier += (f.probabilidad - f.brote) ** 2;
    if (alerta && f.brote === 0 && f.acciones > 0) fpAccion++;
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
    prAuc: prAuc(puntajes, ys),
    prevalencia: div(vp + fn, n),
    mae: nCasos ? sumaAbs / nCasos : null,
    r2Log: r2,
    brier: n ? sumaBrier / n : null,
    brierSkill: (() => {
      const prev = div(vp + fn, n);
      if (!n || prev === null) return null;
      const ref = prev * (1 - prev); // Brier de pronosticar siempre la prevalencia
      return ref > 0 ? 1 - sumaBrier / n / ref : null;
    })(),
    fpConAccion: fpAccion,
  };
}

/** Curva de confiabilidad: deciles de probabilidad pronosticada vs frecuencia observada. */
export function confiabilidad(filas: FilaHistorico[], grupos = 10): { p: number; obs: number; n: number }[] {
  const v = filas.filter((f) => f.brote !== null).map((f) => [f.probabilidad, f.brote as number] as const);
  if (v.length < grupos) return [];
  v.sort((a, b) => a[0] - b[0]);
  const salida: { p: number; obs: number; n: number }[] = [];
  for (let g = 0; g < grupos; g++) {
    const parte = v.slice(Math.floor((g * v.length) / grupos), Math.floor(((g + 1) * v.length) / grupos));
    if (!parte.length) continue;
    salida.push({
      p: parte.reduce((a, x) => a + x[0], 0) / parte.length,
      obs: parte.reduce((a, x) => a + x[1], 0) / parte.length,
      n: parte.length,
    });
  }
  return salida;
}

export type IntervalosConfianza = Partial<Record<"sensibilidad" | "precision" | "especificidad" | "auc" | "prAuc" | "f1" | "mcc", [number, number]>>;

/**
 * Intervalos de confianza del 95 % por bootstrap por conglomerados: se remuestrean municipios
 * completos (sus semanas están correlacionadas) y se toman los percentiles 2.5 y 97.5.
 */
export function bootstrapIC(filas: FilaHistorico[], umbralAlerta: number, replicas = 200, semilla = 20251): IntervalosConfianza {
  const porMun = new Map<string, FilaHistorico[]>();
  for (const f of filas) {
    if (f.brote === null) continue;
    if (!porMun.has(f.municipio)) porMun.set(f.municipio, []);
    porMun.get(f.municipio)!.push(f);
  }
  const grupos = [...porMun.values()];
  if (grupos.length < 5) return {};
  let x = semilla >>> 0;
  const azar = () => {
    // xorshift32: reproducible
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
  const claves = ["sensibilidad", "precision", "especificidad", "auc", "prAuc", "f1", "mcc"] as const;
  const reps: Record<string, number[]> = Object.fromEntries(claves.map((k) => [k, []]));
  for (let r = 0; r < replicas; r++) {
    const muestra: FilaHistorico[] = [];
    for (let k = 0; k < grupos.length; k++) muestra.push(...grupos[Math.floor(azar() * grupos.length)]);
    const m = calcularMetricas(muestra, umbralAlerta);
    for (const c of claves) {
      const v = m[c];
      if (v !== null && Number.isFinite(v)) reps[c].push(v);
    }
  }
  const salida: IntervalosConfianza = {};
  for (const c of claves) {
    const v = reps[c].sort((a, b) => a - b);
    if (v.length > replicas / 2) {
      salida[c] = [v[Math.floor(0.025 * (v.length - 1))], v[Math.ceil(0.975 * (v.length - 1))]];
    }
  }
  return salida;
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
