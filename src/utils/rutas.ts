import type { GeoFeature, RiskProps } from "../data/types";
import { distanciaKm, getCentroidePoligono } from "./geo";

export interface PuntoSalidaBrigada {
  id: string;
  nombre: string;
  lat: number;
  lng: number;
}

export const PUNTOS_SALIDA_MERIDA: PuntoSalidaBrigada[] = [
  { id: "centro", nombre: "Palacio Municipal / Base Centro", lat: 20.9674, lng: -89.6238 },
  { id: "jurisdiccion", nombre: "Jurisdicción Sanitaria No. 1 (Norte)", lat: 21.0052, lng: -89.6194 },
  { id: "sur", nombre: "Base Operativa Sur (Cinco Colonias)", lat: 20.9332, lng: -89.6175 },
  { id: "oriente", nombre: "Base Oriente (Pacabtún)", lat: 20.9712, lng: -89.5675 },
  { id: "poniente", nombre: "Base Poniente (Juan Pablo II)", lat: 20.9615, lng: -89.6775 },
];

export interface ParadaRuta {
  orden: number;
  zona: RiskProps;
  lat: number;
  lng: number;
  distanciaDesdeAnteriorKm: number;
  prioridadScore: number;
}

export interface RutaOptimizada {
  salida: PuntoSalidaBrigada;
  paradas: ParadaRuta[];
  distanciaTotalKm: number;
  enlacesGoogleMaps: { tramo: number; url: string; etiquetas: string[] }[];
}

/**
 * Selecciona el 15 % de colonias más críticas (priorizando las que tienen escuelas
 * o clínicas cercanas) y las ordena mediante algoritmo del vecino más cercano.
 */
export function optimizarRutaBrigadas(
  colonias: GeoFeature<RiskProps>[],
  salida: PuntoSalidaBrigada
): RutaOptimizada {
  if (colonias.length === 0) {
    return { salida, paradas: [], distanciaTotalKm: 0, enlacesGoogleMaps: [] };
  }

  const cantidadObjetivo = Math.max(3, Math.ceil(colonias.length * 0.15));

  const candidatas = colonias
    .map((feat) => {
      const p = feat.properties;
      const infraCount = (p.escuelas_cercanas ?? 0) + (p.clinicas_cercanas ?? 0) * 2;
      // Score compuesto: IRV + bono de prioridad por escuelas/clínicas
      const prioridadScore = p.irv + Math.min(18, infraCount * 0.75);
      const [lng, lat] = getCentroidePoligono(feat.geometry.coordinates);
      return { zona: p, lat, lng, prioridadScore };
    })
    .sort((a, b) => b.prioridadScore - a.prioridadScore)
    .slice(0, cantidadObjetivo);

  const restantes = [...candidatas];
  const paradas: ParadaRuta[] = [];
  let actualLat = salida.lat;
  let actualLng = salida.lng;
  let distanciaTotalKm = 0;

  while (restantes.length > 0) {
    let mejorIdx = 0;
    let mejorDist = Infinity;
    for (let i = 0; i < restantes.length; i++) {
      const d = distanciaKm(actualLat, actualLng, restantes[i].lat, restantes[i].lng);
      if (d < mejorDist) {
        mejorDist = d;
        mejorIdx = i;
      }
    }
    const elegida = restantes.splice(mejorIdx, 1)[0];
    distanciaTotalKm += mejorDist;
    paradas.push({
      orden: paradas.length + 1,
      zona: elegida.zona,
      lat: elegida.lat,
      lng: elegida.lng,
      distanciaDesdeAnteriorKm: Number(mejorDist.toFixed(2)),
      prioridadScore: Number(elegida.prioridadScore.toFixed(1)),
    });
    actualLat = elegida.lat;
    actualLng = elegida.lng;
  }

  // Exportación a Google Maps en tramos de máximo 9 paradas por enlace
  const enlacesGoogleMaps: RutaOptimizada["enlacesGoogleMaps"] = [];
  const tamTramo = 9;
  for (let i = 0; i < paradas.length; i += tamTramo) {
    const chunk = paradas.slice(i, i + tamTramo);
    const origin =
      i === 0
        ? `${salida.lat.toFixed(5)},${salida.lng.toFixed(5)}`
        : `${paradas[i - 1].lat.toFixed(5)},${paradas[i - 1].lng.toFixed(5)}`;
    const dest = chunk[chunk.length - 1];
    const waypoints = chunk
      .slice(0, -1)
      .map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
      .join("|");
    const params = new URLSearchParams({
      api: "1",
      origin,
      destination: `${dest.lat.toFixed(5)},${dest.lng.toFixed(5)}`,
      travelmode: "driving",
    });
    if (waypoints) {
      params.set("waypoints", waypoints);
    }
    enlacesGoogleMaps.push({
      tramo: enlacesGoogleMaps.length + 1,
      url: `https://www.google.com/maps/dir/?${params.toString()}`,
      etiquetas: chunk.map((p) => `${p.orden}. ${p.zona.nombre}`),
    });
  }

  return {
    salida,
    paradas,
    distanciaTotalKm: Number(distanciaTotalKm.toFixed(2)),
    enlacesGoogleMaps,
  };
}
