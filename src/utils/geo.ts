import type { FeatureCollection, GeoFeature, RiskProps } from "../data/types";

/** Redondea coordenadas a ~100 m (3 decimales ≈ 110 m en latitud de Mérida) para privacidad pública. */
export function redondearUbicacionPublica(lat: number, lng: number): {
  lat_publica: number;
  lng_publica: number;
} {
  return {
    lat_publica: Math.round(lat * 1000) / 1000,
    lng_publica: Math.round(lng * 1000) / 1000,
  };
}

/** Calcula el centroide aproximado [lng, lat] de un polígono GeoJSON. */
export function getCentroidePoligono(coords: number[][][]): [number, number] {
  const anillo = coords[0] ?? [];
  if (anillo.length === 0) return [-89.5926, 20.9674];
  let sumLng = 0;
  let sumLat = 0;
  const count = anillo.length > 1 ? anillo.length - 1 : anillo.length;
  for (let i = 0; i < count; i++) {
    sumLng += anillo[i][0];
    sumLat += anillo[i][1];
  }
  return [sumLng / count, sumLat / count];
}

/** Determina si un punto [lng, lat] está dentro de un anillo poligonal (ray-casting). */
export function puntoEnPoligono(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Encuentra la zona (colonia o municipio) que contiene o está más cerca de una coordenada. */
export function encontrarZonaPorCoordenada(
  lat: number,
  lng: number,
  coleccion: FeatureCollection<RiskProps>
): GeoFeature<RiskProps> | null {
  for (const feat of coleccion.features) {
    const ring = feat.geometry.coordinates[0];
    if (ring && puntoEnPoligono(lng, lat, ring)) {
      return feat;
    }
  }
  // Respaldo por cercanía si el punto cae justo en el borde o ligeramente fuera
  let mejor: GeoFeature<RiskProps> | null = null;
  let mejorDist = Infinity;
  for (const feat of coleccion.features) {
    const [cLng, cLat] = getCentroidePoligono(feat.geometry.coordinates);
    const d = Math.hypot(cLng - lng, cLat - lat);
    if (d < mejorDist) {
      mejorDist = d;
      mejor = feat;
    }
  }
  return mejorDist < 0.35 ? mejor : null;
}

/** Distancia Haversine en kilómetros entre dos coordenadas. */
export function distanciaKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/** Calcula los límites [[minLng, minLat], [maxLng, maxLat]] de un conjunto de features. */
export function calcularBounds(
  features: GeoFeature<RiskProps>[]
): [[number, number], [number, number]] | null {
  if (features.length === 0) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const feat of features) {
    for (const pt of feat.geometry.coordinates[0] ?? []) {
      if (pt[0] < minLng) minLng = pt[0];
      if (pt[1] < minLat) minLat = pt[1];
      if (pt[0] > maxLng) maxLng = pt[0];
      if (pt[1] > maxLat) maxLat = pt[1];
    }
  }
  if (!Number.isFinite(minLng)) return null;
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}
