"""Pronóstico vigente y archivos JSON estáticos que consume la app (public/data/v1/).

Estructura:
  meta.json                       Meta (fecha/hora de actualización y estado de cada fuente)
  geo/municipios.json             FeatureCollection de municipios (solo id y nombre)
  geo/colonias.json               FeatureCollection de AGEB urbanas de la zona de Mérida
  riesgo/index.json               lista de fechas disponibles (domingos) y la vigente
  riesgo/AAAA-MM-DD.json          {municipios: {id: RiskProps sin geometría}, colonias: {...}}
  series/<id>.json                SeriePunto[] (historia + pronóstico)
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import shutil
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

from . import config
from .modelo import entrenar
from .panel import HORIZONTES, construir, etiquetar

log = logging.getLogger("vigivector.exportar")
SEMANAS_HISTORIA_MAPA = 8
SEMANAS_SERIE = 26


def _escribir(ruta, obj) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))


def _tendencia(actual: float, previo: float) -> str:
    if np.isnan(previo) or abs(actual - previo) < 5:
        return "estable"
    return "sube" if actual > previo else "baja"


def _z(s: pd.Series) -> pd.Series:
    return ((s - s.mean()) / (s.std() or 1)).fillna(0)


def _colonias_base() -> pd.DataFrame:
    """AGEB con vulnerabilidad estructural relativa, nombre de colonia y escuelas/clínicas cercanas."""
    feats = json.loads((config.PROCESADOS / "agebs.geojson").read_text())["features"]
    ag = pd.DataFrame([f["properties"] for f in feats])
    geoms = [shape(f["geometry"]) for f in feats]
    censo = pd.read_csv(config.PROCESADOS / "censo_agebs.csv", dtype={"id": str})
    ag = ag.merge(censo, on="id", how="left")
    dens = np.log10((ag["poblacion"] / ag["area_km2"].clip(lower=0.01)).clip(lower=1))
    ag["vuln"] = (_z(ag["pct_sin_agua_dentro"]) + _z(ag["pct_sin_drenaje"]) + _z(ag["pct_piso_tierra"])
                  - _z(ag["escolaridad"]) + 0.5 * _z(dens)) / 4.5
    arbol = STRtree(geoms)

    # Nombre: colonia de OSM dentro del AGEB (o la más cercana a 400 m)
    ag["nombre"] = "AGEB " + ag["ageb"].astype(str)
    ruta_col = config.PROCESADOS / "colonias_osm.csv"
    if ruta_col.exists():
        col = pd.read_csv(ruta_col)
        asignados: dict[int, str] = {}
        for _, c in col.iterrows():
            pt = Point(c["lon"], c["lat"])
            for i in arbol.query(pt, predicate="intersects"):
                asignados.setdefault(int(i), c["nombre"])
        for i, g in enumerate(geoms):
            if i not in asignados and ruta_col.exists() and len(col):
                d = ((col["lon"] - g.centroid.x) ** 2 + (col["lat"] - g.centroid.y) ** 2) ** 0.5
                if d.min() < 0.012:  # ~1.2 km
                    asignados[i] = col.loc[d.idxmin(), "nombre"]
        for i, n in asignados.items():
            ag.loc[i, "nombre"] = f"{n} (AGEB {ag.loc[i, 'ageb']})"

    ag["escuelas_cercanas"], ag["clinicas_cercanas"] = 0, 0
    ruta_inf = config.PROCESADOS / "infraestructura.csv"
    if ruta_inf.exists():
        inf = pd.read_csv(ruta_inf)
        amplios = STRtree([g.buffer(0.002) for g in geoms])  # ~200 m alrededor del AGEB
        for _, r in inf.iterrows():
            col_nombre = "escuelas_cercanas" if r["tipo"] == "escuela" else "clinicas_cercanas"
            for i in amplios.query(Point(r["lon"], r["lat"]), predicate="intersects"):
                ag.loc[int(i), col_nombre] += 1
    return ag


def _infra_municipios() -> dict[str, dict[str, int]]:
    """Escuelas y clínicas (OSM) dentro de cada municipio; solo donde se descargó OSM (zona de Mérida)."""
    ruta = config.PROCESADOS / "infraestructura.csv"
    if not ruta.exists():
        return {}
    feats = json.loads((config.PROCESADOS / "municipios.geojson").read_text())["features"]
    ids = set(config.MUNICIPIOS_COLONIAS)
    geoms = {f["properties"]["id"]: shape(f["geometry"]) for f in feats if f["properties"]["id"] in ids}
    out = {m: {"escuelas_cercanas": 0, "clinicas_cercanas": 0} for m in geoms}
    for _, r in pd.read_csv(ruta).iterrows():
        pt = Point(r["lon"], r["lat"])
        for m, g in geoms.items():
            if g.contains(pt):
                out[m]["escuelas_cercanas" if r["tipo"] == "escuela" else "clinicas_cercanas"] += 1
                break
    return out


def _props_municipio(fila, irv: dict[int, float], comp, irv_prev: float, infra: dict | None = None) -> dict:
    return {
        **(infra or {}),
        "id": fila["municipio_id"],
        "nombre": fila["nombre"],
        "tipo": "municipio",
        "irv": int(round(irv[0])),
        "nivel": config.nivel_de(irv[0]),
        "tendencia": _tendencia(irv[0], irv_prev),
        "componentes": {"clima": int(comp["comp_clima"]), "casos": int(comp["comp_casos"]),
                        "estructura": int(comp["comp_estructura"]), "reportes": 0},
        "casos_semana": None if pd.isna(fila["casos_ult"]) else int(fila["casos_ult"]),
        "poblacion": None if pd.isna(fila["poblacion"]) else int(fila["poblacion"]),
        "es_estimacion": False,
        "pronostico": [{"horizonte_dias": 7 * h, "irv": int(round(irv[h])), "nivel": config.nivel_de(irv[h])}
                       for h in (1, 2, 3)],
    }


def _props_colonia(c, mun: dict) -> dict:
    ajuste = 15 * float(np.clip(c["vuln"], -2, 2))   # ±30 puntos máximo por vulnerabilidad estructural
    irv0 = float(np.clip(mun["irv"] + ajuste, 0, 100))
    return {
        "id": c["id"],
        "nombre": c["nombre"],
        "tipo": "colonia",
        "irv": int(round(irv0)),
        "nivel": config.nivel_de(irv0),
        "tendencia": mun["tendencia"],
        "componentes": {**mun["componentes"], "estructura": int(np.clip(50 + 25 * c["vuln"], 0, 100))},
        "poblacion": None if pd.isna(c["poblacion"]) else int(c["poblacion"]),
        "escuelas_cercanas": int(c["escuelas_cercanas"]),
        "clinicas_cercanas": int(c["clinicas_cercanas"]),
        "es_estimacion": True,
        "pronostico": [{"horizonte_dias": x["horizonte_dias"], "irv": int(round(np.clip(x["irv"] + ajuste, 0, 100))),
                        "nivel": config.nivel_de(float(np.clip(x["irv"] + ajuste, 0, 100)))} for x in mun["pronostico"]],
    }


def _meta(p: pd.DataFrame) -> dict:
    tz = ZoneInfo(config.ZONA_HORARIA)
    ahora = dt.datetime.now(tz)
    estado = json.loads((config.PROCESADOS / "estado_fuentes.json").read_text()) \
        if (config.PROCESADOS / "estado_fuentes.json").exists() else {}
    dge = json.loads((config.PROCESADOS / "dge_fuentes.json").read_text()) \
        if (config.PROCESADOS / "dge_fuentes.json").exists() else {}
    corte_dge = max((v["corte"] for v in dge.values()), default=None)

    def fecha_iso(d) -> str | None:
        if d is None or (isinstance(d, float) and np.isnan(d)):
            return None
        d = pd.Timestamp(d)
        return d.tz_localize(tz).isoformat() if d.tzinfo is None else d.isoformat()

    def estado_de(ultima: str | None, max_dias: int) -> str:
        if not ultima:
            return "sin_datos"
        return "al_dia" if (ahora - pd.Timestamp(ultima)).days <= max_dias else "retrasada"

    ult_clima = p.loc[p["t_media"].notna(), "semana"].max() + pd.Timedelta(days=6) if p["t_media"].notna().any() else None
    ult_lluvia = p.loc[p["lluvia"].notna(), "semana"].max() + pd.Timedelta(days=6) if p["lluvia"].notna().any() else None
    clima_iso = fecha_iso(min(ult_clima, pd.Timestamp(ahora.date()))) if ult_clima is not None else None
    lluvia_iso = estado.get("imerg", {}).get("ultima_actualizacion") or fecha_iso(ult_lluvia)
    fuentes = [
        {"id": "nasa_clima", "nombre": "NASA POWER (temperatura y humedad)", "frecuencia": "diaria",
         "ultima_actualizacion": estado.get("power", {}).get("ultima_actualizacion") or clima_iso},
        {"id": "nasa_lluvia", "nombre": "NASA GPM IMERG (lluvia satelital)", "frecuencia": "diaria",
         "ultima_actualizacion": lluvia_iso},
        {"id": "salud", "nombre": "Secretaría de Salud — DGE (casos de dengue)", "frecuencia": "semanal",
         "ultima_actualizacion": fecha_iso(corte_dge)},
        {"id": "inegi", "nombre": "INEGI — Censo 2020 y Marco Geoestadístico", "frecuencia": "estatica",
         "ultima_actualizacion": "2020-03-15T00:00:00-06:00"},
        {"id": "reportes", "nombre": "Reportes ciudadanos", "frecuencia": "tiempo_real",
         "ultima_actualizacion": ahora.isoformat(timespec="seconds")},
        {"id": "brigadas", "nombre": "Brigadas municipales", "frecuencia": "semanal",
         "ultima_actualizacion": None},
    ]
    for f in fuentes:
        if f["frecuencia"] == "estatica":
            f["estado"] = "al_dia"
        elif f["frecuencia"] == "tiempo_real":
            f["estado"] = "al_dia"
        else:
            f["estado"] = estado_de(f["ultima_actualizacion"], 3 if f["frecuencia"] == "diaria" else 10)
    return {"generado_en": ahora.isoformat(timespec="seconds"),
            "region": "Península de Yucatán (piloto: Mérida)", "fuentes": fuentes}


def ejecutar() -> None:
    hoy = pd.Timestamp.today().normalize()
    p = construir()
    ultimo_anio_completo = hoy.year - 1
    p = etiquetar(p, hasta_anio=ultimo_anio_completo)
    # Modelo vigente: calibra los colores con el último año completo y entrena con todos los demás
    modelos = entrenar(p, ultimo_anio_completo, incluir_posteriores=True)

    vigente = p["semana"].max()
    fechas = [vigente - pd.Timedelta(weeks=k) for k in range(SEMANAS_HISTORIA_MAPA, -1, -1)]
    ventana = p[p["semana"] >= vigente - pd.Timedelta(weeks=max(SEMANAS_SERIE, SEMANAS_HISTORIA_MAPA) + 1)].copy()
    for h in HORIZONTES:
        ventana[f"irv_h{h}"] = modelos[h].irv(ventana)
    ventana = ventana.join(modelos[0].componentes(ventana).add_prefix("comp_"))
    # Casos de la última semana con datos (la semana t-1 puede estar incompleta)
    ventana["casos_ult"] = ventana.groupby("municipio_id")["casos"].ffill()

    colonias = _colonias_base()
    infra = _infra_municipios()
    salida = config.SALIDA_WEB
    for sub in ("riesgo", "series"):
        shutil.rmtree(salida / sub, ignore_errors=True)

    for f in fechas:
        d = ventana[ventana["semana"] == f]
        previa = ventana[ventana["semana"] == f - pd.Timedelta(weeks=1)].set_index("municipio_id")["irv_h0"]
        munis = {}
        for _, r in d.iterrows():
            irv = {h: r[f"irv_h{h}"] for h in HORIZONTES}
            munis[r["municipio_id"]] = _props_municipio(r, irv, r, previa.get(r["municipio_id"], np.nan),
                                                        infra.get(r["municipio_id"]))
        cols = {c["id"]: _props_colonia(c, munis[c["municipio_id"]])
                for _, c in colonias.iterrows() if c["municipio_id"] in munis}
        _escribir(salida / "riesgo" / f"{f.date()}.json",
                  {"fecha": str(f.date()), "municipios": munis, "colonias": cols})
    _escribir(salida / "riesgo" / "index.json",
              {"vigente": str(vigente.date()), "fechas": [str(f.date()) for f in fechas]})

    # Series: historia de IRV (nowcast) y casos + 3 puntos de pronóstico
    for mid, d in ventana[ventana["semana"] >= vigente - pd.Timedelta(weeks=SEMANAS_SERIE)].groupby("municipio_id"):
        d = d.sort_values("semana")
        serie = [{"fecha": str(r["semana"].date()), "irv": int(round(r["irv_h0"])),
                  "casos": None if pd.isna(r["casos"]) else int(r["casos"]), "es_pronostico": False}
                 for _, r in d.iterrows()]
        u = d.iloc[-1]
        serie += [{"fecha": str((u["semana"] + pd.Timedelta(weeks=h)).date()), "irv": int(round(u[f"irv_h{h}"])),
                   "casos": int(round(modelos[h].casos(d.iloc[[-1]])[0])), "es_pronostico": True} for h in (1, 2, 3)]
        _escribir(salida / "series" / f"{mid}.json", serie)
        for _, c in colonias[colonias["municipio_id"] == mid].iterrows():
            aj = 15 * float(np.clip(c["vuln"], -2, 2))
            _escribir(salida / "series" / f"{c['id']}.json",
                      [{**s, "irv": int(np.clip(s["irv"] + aj, 0, 100)), "casos": None} for s in serie])

    # Geometrías (cambian rara vez)
    gm = json.loads((config.PROCESADOS / "municipios.geojson").read_text())
    for f in gm["features"]:
        f["properties"] = {"id": f["properties"]["id"], "nombre": f["properties"]["nombre"]}
    _escribir(salida / "geo" / "municipios.json", gm)
    ga = json.loads((config.PROCESADOS / "agebs.geojson").read_text())
    for f, (_, c) in zip(ga["features"], colonias.iterrows()):
        f["properties"] = {"id": c["id"], "nombre": c["nombre"], "municipio_id": c["municipio_id"]}
    _escribir(salida / "geo" / "colonias.json", ga)
    _escribir(salida / "meta.json", _meta(p))
    log.info("Exportado: %d fechas, %d municipios, %d colonias (vigente %s)", len(fechas),
              ventana["municipio_id"].nunique(), len(colonias), vigente.date())
