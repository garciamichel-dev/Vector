import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { SEMAFORO } from "../config/semaforo";
import type { Meta, ReporteCiudadano, RiskProps } from "../data/types";
import { formatearFechaMerida } from "./fechas";
import type { RutaOptimizada } from "./rutas";
import { APP_VERSION } from "../version";

/** Exporta la ruta optimizada de brigadas a un PDF operativo listo para campo. */
export function exportarRutaBrigadaPdf(
  ruta: RutaOptimizada,
  generadoEnIso: string
): void {
  const doc = new jsPDF({ unit: "mm", format: "letter" });

  doc.setFillColor(14, 90, 107);
  doc.rect(0, 0, 216, 26, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("VigiVector — Hoja de Ruta de Brigadas", 14, 13);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    `Mérida, Yucatán · Corte de datos: ${formatearFechaMerida(generadoEnIso, "es")} (hora de Mérida)`,
    14,
    20
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.text(`Punto de salida: ${ruta.salida.nombre}`, 14, 36);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(
    `Distancia estimada: ${ruta.distanciaTotalKm} km · Paradas prioritarias: ${ruta.paradas.length}`,
    14,
    42
  );

  let y = 52;
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y - 5, 188, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("#", 16, y);
  doc.text("Colonia", 25, y);
  doc.text("IRV", 98, y);
  doc.text("Nivel", 114, y);
  doc.text("Esc/Clín", 145, y);
  doc.text("Tramo (km)", 174, y);

  y += 7;
  doc.setFont("helvetica", "normal");

  for (const p of ruta.paradas) {
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
    const cfg = SEMAFORO[p.zona.nivel];
    doc.text(String(p.orden), 16, y);
    doc.text(p.zona.nombre.slice(0, 34), 25, y);
    doc.text(String(p.zona.irv), 98, y);
    doc.text(
      p.zona.nivel.toUpperCase(),
      114,
      y
    );
    doc.text(
      `${p.zona.escuelas_cercanas ?? 0} / ${p.zona.clinicas_cercanas ?? 0}`,
      148,
      y
    );
    doc.text(`${p.distanciaDesdeAnteriorKm} km`, 176, y);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, y + 2, 202, y + 2);
    void cfg;
    y += 8;
  }

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Herramienta de apoyo preventivo VigiVector v${APP_VERSION}. No sustituye la información oficial de la Secretaría de Salud.`,
    14,
    268
  );

  doc.save(`Ruta_Brigadas_VigiVector_${new Date().toISOString().slice(0, 10)}.pdf`);
}

/** Genera el reporte mensual epidemiológico en PDF con portada, mapa, KPIs y ranking. */
export async function generarReporteMensualPdf(params: {
  meta: Meta | null;
  colonias: RiskProps[];
  reportes: ReporteCiudadano[];
  mapContainer: HTMLElement | null;
  esDemo: boolean;
  /** Municipio del reporte, p. ej. "Mérida, Yucatán". */
  municipioNombre?: string;
}): Promise<void> {
  const { meta, colonias, reportes, mapContainer, esDemo } = params;
  const lugar = params.municipioNombre ?? "Península de Yucatán";
  const doc = new jsPDF({ unit: "mm", format: "letter" });
  const fechaCorte = meta
    ? `${formatearFechaMerida(meta.generado_en, "es")} (hora de Mérida)`
    : formatearFechaMerida(new Date().toISOString(), "es");

  // Portada institucional limpia
  doc.setFillColor(14, 90, 107);
  doc.rect(0, 0, 216, 72, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(24);
  doc.text("VigiVector Web", 18, 28);
  doc.setFontSize(14);
  doc.setFont("helvetica", "normal");
  doc.text("Reporte Mensual de Vigilancia Epidemiológica", 18, 38);
  doc.setFontSize(10);
  doc.text(`${lugar} · Dengue, Zika y Chikungunya`, 18, 47);
  doc.text(`Fecha/hora de datos: ${fechaCorte}`, 18, 56);
  if (esDemo) {
    doc.text("MODO: DATOS DE DEMOSTRACIÓN", 18, 63);
  }

  // KPIs resumen en portada
  const enAlerta = colonias.filter((c) => c.nivel === "rojo").length;
  const enPrecaucion = colonias.filter((c) => c.nivel === "naranja").length;
  const poblacionRoja = colonias
    .filter((c) => c.nivel === "rojo")
    .reduce((acc, c) => acc + (c.poblacion ?? 0), 0);
  const atendidos = reportes.filter((r) => r.estado === "atendido").length;

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Resumen Ejecutivo de Indicadores", 18, 86);

  const kpis = [
    { label: "Colonias de prioridad alta (rojo)", val: String(enAlerta) },
    { label: "Colonias de prioridad media (naranja)", val: String(enPrecaucion) },
    { label: "Población en colonias de prioridad alta", val: poblacionRoja.toLocaleString("es-MX") },
    { label: "Reportes ciudadanos atendidos", val: `${atendidos} / ${reportes.length}` },
  ];

  kpis.forEach((k, idx) => {
    const x = 18 + (idx % 2) * 92;
    const y = 93 + Math.floor(idx / 2) * 22;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, 86, 18, 2, 2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(k.label, x + 4, y + 6);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(14, 90, 107);
    doc.text(k.val, x + 4, y + 14);
  });

  // Captura del mapa si está disponible en DOM
  if (mapContainer) {
    try {
      const webglCanvas = mapContainer.querySelector("canvas");
      let imgData: string | null = null;
      if (webglCanvas) {
        try {
          imgData = webglCanvas.toDataURL("image/png");
        } catch {
          imgData = null;
        }
      }
      if (!imgData) {
        const rendered = await html2canvas(mapContainer, {
          useCORS: true,
          logging: false,
          scale: 1.5,
        });
        imgData = rendered.toDataURL("image/png");
      }
      if (imgData) {
        doc.setTextColor(15, 23, 42);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.text(`Mapa Territorial de Riesgo (${lugar})`, 18, 146);
        doc.addImage(imgData, "PNG", 18, 150, 180, 95);
      }
    } catch {
      // Continuar sin captura si el navegador bloquea el canvas
    }
  }

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `VigiVector v${APP_VERSION} · Herramienta de apoyo preventivo. No sustituye la información oficial de la Secretaría de Salud.`,
    18,
    268
  );

  // Página 2: Ranking de colonias y reportes atendidos
  doc.addPage();
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Colonias por prioridad estructural dentro del municipio (Top 20)", 18, 20);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text("No es un pronóstico por colonia: el riesgo de brote es el del municipio; la colonia se ordena por su vulnerabilidad.", 18, 25);
  doc.setFont("helvetica", "bold");

  let y = 33;
  doc.setFillColor(241, 245, 249);
  doc.rect(18, y - 5, 180, 8, "F");
  doc.setFontSize(9);
  doc.text("#", 20, y);
  doc.text("Colonia", 30, y);
  doc.text("IRV", 108, y);
  doc.text("Nivel", 124, y);
  doc.text("Tendencia", 152, y);
  doc.text("Población", 176, y);
  y += 7;
  doc.setFont("helvetica", "normal");

  const ordenadas = [...colonias].sort((a, b) => b.irv - a.irv).slice(0, 20);
  ordenadas.forEach((col, i) => {
    doc.text(String(i + 1), 20, y);
    doc.text(col.nombre.slice(0, 36), 30, y);
    doc.text(String(col.irv), 108, y);
    doc.text(col.nivel.toUpperCase(), 124, y);
    doc.text(col.tendencia, 152, y);
    doc.text((col.poblacion ?? 0).toLocaleString("es-MX"), 176, y);
    doc.setDrawColor(226, 232, 240);
    doc.line(18, y + 2, 198, y + 2);
    y += 8;
  });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Resumen de Reportes Ciudadanos Atendidos", 18, y + 10);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const listaAtendidos = reportes.filter((r) => r.estado === "atendido").slice(0, 8);
  if (listaAtendidos.length === 0) {
    doc.text("Sin reportes marcados como atendidos en el periodo actual.", 18, y + 18);
  } else {
    listaAtendidos.forEach((rep, idx) => {
      const ry = y + 18 + idx * 7;
      if (ry < 262) {
        doc.text(
          `• ${rep.colonia_nombre ?? rep.colonia_id} (${rep.tipo}) — ${formatearFechaMerida(
            rep.creado_en,
            "es"
          )}`,
          18,
          ry
        );
      }
    });
  }

  doc.save(`Reporte_Mensual_VigiVector_${new Date().toISOString().slice(0, 7)}.pdf`);
}
