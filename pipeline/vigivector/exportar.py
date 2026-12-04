"""Pronóstico vigente y archivos JSON estáticos que consume la app (public/data/v1/).

Estructura:
  meta.json                       Meta (fecha/hora de actualización y estado de cada fuente)
  geo/municipios.json                      FeatureCollection de municipios (id, nombre)
  geo/colonias/<municipio>.json            AGEB urbanas y rurales del municipio (id, nombre, municipio_id)
  geo/indice.json                          [[id, nombre, municipio_id, lon, lat], ...] para el buscador
  riesgo/index.json                        fechas disponibles (domingos) y la vigente
  riesgo/AAAA-MM-DD/municipios.json        {id: RiskProps sin geometría}
  riesgo/AAAA-MM-DD/colonias/<mun>.json    {id: RiskProps} de las AGEB del municipio
  series/<municipio>.json                  SeriePunto[] (historia + pronóstico); la de cada colonia se
                                           obtiene sumando su "ajuste_irv" a la serie del municipio

Historial congelado: una semana se reescribe solo mientras es la vigente; las semanas pasadas
conservan lo que el modelo pronosticó en su momento (registro auditable). Para regenerarlas:
VV_RECALCULAR_HISTORIAL=1.
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import os
import shutil
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

from . import config
from .modelo import (IRV_MAX_SIN_CASOS, PARAMS_CLF, PARAMS_REG, SENSIBILIDAD_ANCLAS, UMBRAL_ALERTA, entrenar,
                     direccion_riesgo)
from .panel import GRUPOS, HORIZONTES, MODO_CASOS, OPCIONES, REZAGO_CASOS, VENTANAS, construir, etiquetar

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


def _z_por_municipio(df: pd.DataFrame, col: str) -> pd.Series:
    g = df.groupby("municipio_id")[col]
    return ((df[col] - g.transform("mean")) / g.transform("std").replace(0, np.nan)).fillna(0)


def _colonias_base(nombres_mun: dict[str, str]) -> pd.DataFrame:
    """AGEB (urbanas y rurales) con vulnerabilidad estructural relativa a su municipio, nombre y
    escuelas/clínicas cercanas."""
    feats = json.loads((config.PROCESADOS / "agebs.geojson").read_text())["features"]
    ag = pd.DataFrame([f["properties"] for f in feats])
    geoms = [shape(f["geometry"]) for f in feats]
    censo = pd.read_csv(config.PROCESADOS / "censo_agebs.csv", dtype={"id": str})
    ag = ag.merge(censo.drop_duplicates("id"), on="id", how="left")
    ag = _imputar_agebs(ag)
    ag["densidad_log"] = np.log10((ag["poblacion"] / ag["area_km2"].clip(lower=0.01)).clip(lower=1))
    ag["vuln"] = (_z_por_municipio(ag, "pct_sin_agua_dentro") + _z_por_municipio(ag, "pct_sin_drenaje")
                  + _z_por_municipio(ag, "pct_piso_tierra") - _z_por_municipio(ag, "escolaridad")
                  + 0.5 * _z_por_municipio(ag, "densidad_log")) / 4.5

    # Nombres: colonia de OpenStreetMap (urbanas), si no, la localidad del INEGI
    osm: dict[int, str] = {}
    ruta_col = config.PROCESADOS / "colonias_osm.csv"
    urbanas = ag.index[ag["tipo_ageb"] == "urbana"]
    if ruta_col.exists():
        col = pd.read_csv(ruta_col)
        arbol = STRtree([geoms[i] for i in urbanas])
        for _, c in col.iterrows():
            for k in arbol.query(Point(c["lon"], c["lat"]), predicate="intersects"):
                osm.setdefault(int(urbanas[k]), c["nombre"])
        if len(col):
            clon, clat = col["lon"].values, col["lat"].values
            for i in urbanas:
                if i not in osm:
                    cx, cy = geoms[i].centroid.x, geoms[i].centroid.y
                    d = np.hypot(clon - cx, clat - cy)
                    if d.min() < 0.012:  # ~1.2 km
                        osm[i] = col["nombre"].iloc[int(d.argmin())]
    nombres = []
    for i, r in ag.iterrows():
        loc = r.get("localidad") if isinstance(r.get("localidad"), str) and r.get("localidad") else None
        if r["tipo_ageb"] == "rural":
            base = f"Zona rural · {loc}" if loc else f"Zona rural de {nombres_mun.get(r['municipio_id'], '')}".strip()
        else:
            base = osm.get(i) or (loc.title() if loc and loc.isupper() else loc) or nombres_mun.get(r["municipio_id"], "")
        if base and base.isupper():  # algunos nombres de OSM vienen en mayúsculas
            base = base.title()
        nombres.append(f"{base} (AGEB {r['ageb']})" if base else f"AGEB {r['ageb']}")
    ag["nombre"] = nombres

    ag["escuelas_cercanas"], ag["clinicas_cercanas"] = 0, 0
    ruta_inf = config.PROCESADOS / "infraestructura.csv"
    if ruta_inf.exists():
        inf = pd.read_csv(ruta_inf)
        amplios = STRtree([g.buffer(0.002) for g in geoms])  # ~200 m alrededor del AGEB
        esc = np.zeros(len(ag), dtype=int)
        cli = np.zeros(len(ag), dtype=int)
        for lon, lat, tipo in zip(inf["lon"], inf["lat"], inf["tipo"]):
            for i in amplios.query(Point(lon, lat), predicate="intersects"):
                if tipo == "escuela":
                    esc[i] += 1
                else:
                    cli[i] += 1
        ag["escuelas_cercanas"], ag["clinicas_cercanas"] = esc, cli
    return ag


INDICADORES_AGEB = ["pct_sin_agua_dentro", "pct_tinaco", "pct_cisterna", "pct_sin_drenaje", "pct_piso_tierra",
                    "escolaridad", "pct_sin_servicios_salud"]


def _imputar_agebs(ag: pd.DataFrame, k: int = 5) -> pd.DataFrame:
    """AGEB sin datos del Censo 2020 (creadas después o sin viviendas registradas): sus indicadores se
    estiman con el promedio ponderado por distancia de las k AGEB más cercanas del mismo municipio que sí
    tienen datos. La población no se imputa. Se marca con estructura_imputada = True."""
    ag = ag.copy()
    falta = ag[INDICADORES_AGEB].isna().all(axis=1)
    ag["estructura_imputada"] = False
    for mid, idx in ag[falta].groupby("municipio_id").groups.items():
        donantes = ag[(ag["municipio_id"] == mid) & ~falta]
        if donantes.empty:
            continue
        dx = np.radians(donantes["lon"].values)[None, :] - np.radians(ag.loc[idx, "lon"].values)[:, None]
        dy = np.radians(donantes["lat"].values)[None, :] - np.radians(ag.loc[idx, "lat"].values)[:, None]
        dist = np.hypot(dx * np.cos(np.radians(ag.loc[idx, "lat"].values))[:, None], dy) * 6371
        cerca = np.argsort(dist, axis=1)[:, :k]
        for fila, (i, vec) in enumerate(zip(idx, cerca)):
            w = 1 / np.maximum(dist[fila, vec], 0.2)
            for col in INDICADORES_AGEB:
                v = donantes[col].values[vec]
                ok = ~np.isnan(v)
                if ok.any():
                    ag.at[i, col] = float(np.sum(v[ok] * w[ok]) / np.sum(w[ok]))
            ag.at[i, "estructura_imputada"] = True
    # Sin vecinas con datos (p. ej. un municipio nuevo): valores del municipio completo
    aun = ag[INDICADORES_AGEB].isna().all(axis=1)
    if aun.any():
        mun = pd.read_csv(config.PROCESADOS / "censo_municipios.csv", dtype={"id": str}).set_index("id")
        for col in INDICADORES_AGEB:
            if col in mun:
                ag.loc[aun, col] = ag.loc[aun, "municipio_id"].map(mun[col])
        ag.loc[aun, "estructura_imputada"] = True
    log.info("AGEB sin Censo con indicadores imputados: %d", int(ag["estructura_imputada"].sum()))
    return ag


def _infra_municipios() -> dict[str, dict[str, int]]:
    """Escuelas y clínicas (OpenStreetMap) dentro de cada municipio."""
    ruta = config.PROCESADOS / "infraestructura.csv"
    if not ruta.exists():
        return {}
    feats = json.loads((config.PROCESADOS / "municipios.geojson").read_text())["features"]
    ids = [f["properties"]["id"] for f in feats]
    arbol = STRtree([shape(f["geometry"]) for f in feats])
    out = {m: {"escuelas_cercanas": 0, "clinicas_cercanas": 0} for m in ids}
    inf = pd.read_csv(ruta)
    for lon, lat, tipo in zip(inf["lon"], inf["lat"], inf["tipo"]):
        hits = arbol.query(Point(lon, lat), predicate="intersects")
        if len(hits):
            out[ids[int(hits[0])]]["escuelas_cercanas" if tipo == "escuela" else "clinicas_cercanas"] += 1
    return out


def _props_municipio(fila, irv: dict[int, float], comp, irv_prev: float, infra: dict | None = None) -> dict:
    casos_pron = []
    for h in (1, 2, 3):
        c = fila.get(f"casos_pred_h{h}")
        if c is not None and not pd.isna(c):
            casos_pron.append({"horizonte_dias": 7 * h, "casos": int(round(c))})
    return {
        **(infra or {}),
        "id": fila["municipio_id"],
        "nombre": fila["nombre"],
        "tipo": "municipio",
        "irv": int(round(irv[0])),
        "nivel": config.nivel_de(irv[0]),
        "tendencia": _tendencia(irv[0], irv_prev),
        "componentes": {"clima": int(comp["comp_clima"]), "casos": int(comp["comp_casos"]),
                        "estructura": int(comp["comp_estructura"]),
                        "reportes": int(comp.get("comp_reportes", 0) or 0)},
        "casos_semana": None if pd.isna(fila["casos_ult"]) else int(round(fila["casos_ult"])),
        "poblacion": None if pd.isna(fila["poblacion"]) else int(fila["poblacion"]),
        # En municipios combinados (p. ej. Calkiní + Dzitbalché) los casos se reparten por población
        "es_estimacion": bool(fila.get("fraccion_poblacion", 1.0) < 1),
        "pronostico": [{"horizonte_dias": 7 * h, "irv": int(round(irv[h])), "nivel": config.nivel_de(irv[h])}
                       for h in (1, 2, 3)],
        # Casos esperados por semana: cifra aproximada y muy incierta (0.4); se muestra con un aviso.
        "casos_pronostico": casos_pron,
        # Señal de aumento: IRV a +14 días más de 5 puntos sobre el de hoy. Validada en el backtesting (en 2025–2026
        # esas semanas tuvieron 2.8 a 5.5 veces más brotes que las demás). La «baja» no se publica: no anticipa descensos.
        "irv_14_orden": None if pd.isna(fila.get("irvb_h2", np.nan)) else int(round(fila["irvb_h2"])),
        "riesgo_sube_14d": bool(direccion_riesgo(np.array([irv[2]]), np.array([irv[0]]))[0] == "ascenso"),
    }


def _aplicar_campo(ventana: pd.DataFrame, fechas) -> pd.DataFrame:
    """Suma al IRV la señal de campo (reportes, ovitrampas, encuestas) de cada semana escrita."""
    from .fuentes import app_firestore
    partes = []
    for f in fechas:
        s = app_firestore.senal_municipal(f)
        if len(s):
            partes.append(s.assign(semana=f))
    ventana = ventana.copy()
    ventana["ajuste_campo"], ventana["comp_reportes"] = 0.0, 0
    if not partes:
        return ventana
    campo = pd.concat(partes).set_index(["municipio_id", "semana"])
    clave = pd.MultiIndex.from_arrays([ventana["municipio_id"], ventana["semana"]])
    ventana["ajuste_campo"] = campo["ajuste_campo"].reindex(clave).fillna(0).values
    ventana["comp_reportes"] = campo["comp_reportes"].reindex(clave).fillna(0).astype(int).values
    sin_casos = (ventana["casos_4s_log"] == 0).values
    for h in HORIZONTES:
        ajustado = (ventana[f"irv_h{h}"] + ventana["ajuste_campo"]).clip(0, 100)
        ventana[f"irv_h{h}"] = np.where(sin_casos, np.minimum(ajustado, np.maximum(ventana[f"irv_h{h}"],
                                                                                    IRV_MAX_SIN_CASOS)), ajustado)
    log.info("Señal de campo aplicada a %d municipio-semanas", int((ventana["ajuste_campo"] > 0).sum()))
    return ventana


def _ajuste(c) -> float:
    return 15 * float(np.clip(c["vuln"], -2, 2))   # ±30 puntos máximo por vulnerabilidad estructural


def _props_colonia(c, mun: dict) -> dict:
    ajuste = _ajuste(c)
    irv0 = float(np.clip(mun["irv"] + ajuste, 0, 100))
    return {
        "ajuste_irv": round(ajuste, 1),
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
        **({"estructura_imputada": True} if bool(c.get("estructura_imputada", False)) else {}),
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
        # Reportes, ovitrampas y brigadas: los lee el pipeline desde Firestore (etapa "app"). Si no hay
        # credenciales, la app los muestra en el mapa pero no entran al IRV: se marca "sin datos".
        {"id": "reportes", "nombre": "Reportes ciudadanos (en el cálculo del IRV)", "frecuencia": "diaria",
         "ultima_actualizacion": estado.get("app", {}).get("ultima_actualizacion")},
        {"id": "brigadas", "nombre": "Brigadas: ovitrampas, encuestas y acciones", "frecuencia": "diaria",
         "ultima_actualizacion": estado.get("app", {}).get("ultima_actualizacion")},
    ]
    for f in fuentes:
        if f["frecuencia"] == "estatica":
            f["estado"] = "al_dia"
        else:
            f["estado"] = estado_de(f["ultima_actualizacion"], 3 if f["frecuencia"] == "diaria" else 10)
        if f["id"] in ("reportes", "brigadas") and str(estado.get("app", {}).get("detalle", "")).startswith("omitida"):
            f["estado"] = "sin_datos"
    return {"generado_en": ahora.isoformat(timespec="seconds"),
            "region": "Península de Yucatán (piloto: Mérida)", "fuentes": fuentes}


# ---------------------------------------------------------------- modelo vigente guardado (plan 2.1)

ARCHIVO_MODELOS = config.CACHE / "modelos_vigentes.pkl"
DIAS_MAX_MODELO = 8   # si la corrida semanal falló o GitHub la omitió, la diaria reentrena


def modelos_vigentes(p: pd.DataFrame, anio_calib: int, ahora: pd.Timestamp | None = None) -> dict:
    """Modelos del pronóstico vigente: los guardados por la última corrida semanal si siguen siendo válidos
    (misma versión del modelo, mismo año de calibración y menos de DIAS_MAX_MODELO días); si no, se entrenan
    y se guardan. VV_REENTRENAR=1 obliga a reentrenar (corrida semanal)."""
    import pickle

    from .historico import version_modelo
    ahora = ahora or pd.Timestamp.now()
    version = version_modelo()
    if os.environ.get("VV_REENTRENAR") != "1" and ARCHIVO_MODELOS.exists():
        try:
            with open(ARCHIVO_MODELOS, "rb") as fh:
                guardado = pickle.load(fh)
            edad = (ahora - pd.Timestamp(guardado["entrenado"])).days
            if guardado["version"] == version and guardado["anio_calib"] == anio_calib and edad <= DIAS_MAX_MODELO:
                log.info("Modelo vigente reutilizado (entrenado %s, hace %d días)", guardado["entrenado"], edad)
                return guardado["modelos"]
            log.info("Modelo guardado no válido (versión %s, calibración %s, %d días): se reentrena",
                     guardado["version"], guardado["anio_calib"], edad)
        except Exception as e:  # noqa: BLE001 — archivo dañado o de otra versión de las librerías
            log.warning("No se pudo leer el modelo guardado (%s): se reentrena", e)
    modelos = entrenar(p, anio_calib, incluir_posteriores=True)
    ARCHIVO_MODELOS.parent.mkdir(parents=True, exist_ok=True)
    with open(ARCHIVO_MODELOS, "wb") as fh:
        pickle.dump({"version": version, "anio_calib": anio_calib, "entrenado": ahora.isoformat(timespec="seconds"),
                     "modelos": modelos}, fh)
    log.info("Modelo vigente entrenado y guardado")
    return modelos


def ejecutar() -> None:
    hoy = pd.Timestamp.today().normalize()
    p = construir()
    ultimo_anio_completo = hoy.year - 1
    p = etiquetar(p, hasta_anio=ultimo_anio_completo)
    # Modelo vigente: calibra los colores con el último año completo y entrena con todos los demás.
    # Se reentrena una vez por semana (corrida «todo» de los viernes); las corridas diarias lo reutilizan.
    modelos = modelos_vigentes(p, ultimo_anio_completo)

    vigente = p["semana"].max()
    fechas = [vigente - pd.Timedelta(weeks=k) for k in range(SEMANAS_HISTORIA_MAPA, -1, -1)]
    ventana = p[p["semana"] >= vigente - pd.Timedelta(weeks=max(SEMANAS_SERIE, SEMANAS_HISTORIA_MAPA) + 1)].copy()
    for h in HORIZONTES:
        ventana[f"irv_h{h}"] = modelos[h].irv(ventana, contexto=p)
    ventana = ventana.join(modelos[0].componentes(ventana).add_prefix("comp_"))
    for h in (1, 2, 3):
        ventana[f"casos_pred_h{h}"] = modelos[h].casos(ventana) * ventana["fraccion_poblacion"].values
    # Puntuación +14 días sin la regla de confirmación: ordena la vista «Top municipios de la semana»
    # (el presupuesto semanal del experimento E1 ordenaba con esta misma puntuación)
    ventana["irvb_h2"] = modelos[2].irv_base(ventana)
    ventana = _aplicar_campo(ventana, fechas)
    # Casos de la última semana con datos (la semana t-1 puede estar incompleta)
    ventana["casos_ult"] = ventana.groupby("municipio_id")["casos"].ffill() * ventana["fraccion_poblacion"]

    gm = json.loads((config.PROCESADOS / "municipios.geojson").read_text())
    nombres_mun = {f["properties"]["id"]: f["properties"]["nombre"] for f in gm["features"]}
    colonias = _colonias_base(nombres_mun)
    infra = _infra_municipios()
    salida = config.SALIDA_WEB
    recalcular = os.environ.get("VV_RECALCULAR_HISTORIAL") == "1"

    # Migración desde el formato anterior (un archivo por fecha, colonias de Mérida)
    for viejo in list((salida / "riesgo").glob("*.json")) if (salida / "riesgo").exists() else []:
        if viejo.name != "index.json":
            viejo.unlink()
    for viejo in (salida / "geo" / "colonias.json",):
        if viejo.exists():
            viejo.unlink()
    if recalcular:
        shutil.rmtree(salida / "riesgo", ignore_errors=True)

    escritas = 0
    for f in fechas:
        carpeta = salida / "riesgo" / str(f.date())
        if f != vigente and (carpeta / "municipios.json").exists():
            continue  # semana pasada ya registrada: se conserva lo que se pronosticó entonces
        shutil.rmtree(carpeta, ignore_errors=True)
        d = ventana[ventana["semana"] == f]
        previa = ventana[ventana["semana"] == f - pd.Timedelta(weeks=1)].set_index("municipio_id")["irv_h0"]
        munis = {}
        for _, r in d.iterrows():
            irv = {h: r[f"irv_h{h}"] for h in HORIZONTES}
            munis[r["municipio_id"]] = _props_municipio(r, irv, r, previa.get(r["municipio_id"], np.nan),
                                                        infra.get(r["municipio_id"]))
        _escribir(carpeta / "municipios.json", munis)
        for mid, grupo in colonias.groupby("municipio_id"):
            if mid in munis:
                _escribir(carpeta / "colonias" / f"{mid}.json",
                          {c["id"]: _props_colonia(c, munis[mid]) for _, c in grupo.iterrows()})
        escritas += 1
    # Fechas disponibles: todas las semanas registradas (las más recientes alimentan la línea de tiempo).
    # Los mapas por colonia fuera de la línea de tiempo pasan a GitHub Releases (archivo.py, plan 5).
    from . import archivo
    archivo.archivar_colonias(salida)
    disponibles = sorted(d.name for d in (salida / "riesgo").iterdir() if (d / "municipios.json").exists())
    _escribir(salida / "riesgo" / "index.json", {"vigente": str(vigente.date()), "fechas": disponibles,
                                                 "fechas_colonias": archivo.semanas_con_colonias(salida)})

    # Series por municipio: IRV registrado en cada semana congelada; antes de eso, el del modelo vigente
    registrado: dict[str, dict[str, int]] = {}
    for fecha in disponibles:
        datos = json.loads((salida / "riesgo" / fecha / "municipios.json").read_text())
        for mid, props in datos.items():
            registrado.setdefault(mid, {})[fecha] = props["irv"]
    shutil.rmtree(salida / "series", ignore_errors=True)
    # Canal endémico (cuartiles de los 5 años previos) para dibujarlo junto a los casos
    from . import estadistica
    canal = estadistica.canal_endemico(p.loc[~p["es_combinado_nuevo"], ["municipio_id", "semana", "casos"]])
    canal = canal.set_index(["municipio_id", "anio", "sem"])
    for mid, d in ventana[ventana["semana"] >= vigente - pd.Timedelta(weeks=SEMANAS_SERIE)].groupby("municipio_id"):
        d = d.sort_values("semana")
        serie = []
        for _, r in d.iterrows():
            fecha = str(r["semana"].date())
            punto = {"fecha": fecha, "irv": int(registrado.get(mid, {}).get(fecha, round(r["irv_h0"]))),
                     "casos": None if pd.isna(r["casos"]) else int(round(r["casos"] * r["fraccion_poblacion"])),
                     "es_pronostico": False}
            clave = (r["grupo_casos"], r["semana"].year, min(52, (r["semana"].dayofyear - 1) // 7 + 1))
            if clave in canal.index:
                q = canal.loc[clave] * r["fraccion_poblacion"]
                punto["canal"] = [round(float(q["q1"]), 1), round(float(q["q2"]), 1), round(float(q["q3"]), 1)]
            serie.append(punto)
        u = d.iloc[-1]
        serie += [{"fecha": str((u["semana"] + pd.Timedelta(weeks=h)).date()), "irv": int(round(u[f"irv_h{h}"])),
                   "casos": int(round(modelos[h].casos(d.iloc[[-1]])[0] * u["fraccion_poblacion"])),
                   "es_pronostico": True} for h in (1, 2, 3)]
        _escribir(salida / "series" / f"{mid}.json", serie)

    # Geometrías (cambian rara vez) e índice del buscador
    for f in gm["features"]:
        f["properties"] = {"id": f["properties"]["id"], "nombre": f["properties"]["nombre"]}
    _escribir(salida / "geo" / "municipios.json", gm)
    ga = json.loads((config.PROCESADOS / "agebs.geojson").read_text())["features"]
    nombre_por_id = dict(zip(colonias["id"], colonias["nombre"]))
    shutil.rmtree(salida / "geo" / "colonias", ignore_errors=True)
    por_mun: dict[str, list] = {}
    indice = []
    for f in ga:
        pr = f["properties"]
        nombre = nombre_por_id.get(pr["id"], f"AGEB {pr['ageb']}")
        por_mun.setdefault(pr["municipio_id"], []).append({
            "type": "Feature", "geometry": f["geometry"],
            "properties": {"id": pr["id"], "nombre": nombre, "municipio_id": pr["municipio_id"]},
        })
        indice.append([pr["id"], nombre, pr["municipio_id"], pr["lon"], pr["lat"]])
    for mid, feats in por_mun.items():
        _escribir(salida / "geo" / "colonias" / f"{mid}.json", {"type": "FeatureCollection", "features": feats})
    _escribir(salida / "geo" / "indice.json", indice)
    # Escuelas y clínicas (OpenStreetMap) para la capa del mapa: [tipo, nombre, lon, lat, municipio]
    ruta_inf = config.PROCESADOS / "infraestructura.csv"
    if ruta_inf.exists():
        inf = pd.read_csv(ruta_inf).fillna({"nombre": ""})
        ids_m = [f["properties"]["id"] for f in gm["features"]]
        arbol_m = STRtree([shape(f["geometry"]) for f in json.loads(
            (config.PROCESADOS / "municipios.geojson").read_text())["features"]])
        puntos = []
        for tipo, nombre, lon, lat in zip(inf["tipo"], inf["nombre"], inf["lon"], inf["lat"]):
            hits = arbol_m.query(Point(lon, lat), predicate="intersects")
            puntos.append([tipo, nombre, round(lon, 5), round(lat, 5),
                           nombres_mun.get(ids_m[int(hits[0])], "") if len(hits) else ""])
        _escribir(salida / "geo" / "infraestructura.json", puntos)
    _metodologia(salida, p, modelos, ultimo_anio_completo)
    # Histórico permanente: lo que el sistema pronosticó hoy (para compararlo después con lo real)
    from . import historico
    if os.environ.get("VV_REGISTRAR_EMISION", "1") == "1":   # las ramas de prueba no registran emisiones
        historico.registrar_emision(ventana[ventana["semana"] == vigente], modelos, ultimo_anio_completo, colonias,
                                    contexto=ventana)
    else:
        log.info("Emisión no registrada en el histórico (VV_REGISTRAR_EMISION=0)")
    _escribir(salida / "meta.json", _meta(p))
    log.info("Exportado: %d semanas escritas (%d registradas), %d municipios, %d AGEB (vigente %s)", escritas,
             len(disponibles), ventana["municipio_id"].nunique(), len(colonias), vigente.date())


def _metodologia(salida, p: pd.DataFrame, modelos, anio_calib: int) -> None:
    """Material para la sección Conóceme: parámetros del modelo, métricas, gráficas y datos descargables."""
    met = salida / "metodologia"
    met.mkdir(parents=True, exist_ok=True)
    for nombre in ("metricas.json", "backtesting_merida.png", "backtesting_peninsula.png", "experimentos.json"):
        origen = config.REPORTES / nombre
        if origen.exists():
            shutil.copy(origen, met / nombre)
    umbrales = p.groupby("municipio_id")["umbral_brote"].first()
    modelo = {
        "version_pipeline": __import__("vigivector").__version__,
        "generado_en": pd.Timestamp.now(tz=config.ZONA_HORARIA).isoformat(timespec="seconds"),
        "region": {"entidades": config.ENTIDADES, "municipios": int(p["municipio_id"].nunique())},
        "periodo_datos": {"inicio": str(p["semana"].min().date()), "semana_vigente": str(p["semana"].max().date())},
        "anio_calibracion_modelo_vigente": anio_calib,
        "rezago_casos_semanas": REZAGO_CASOS,
        "horizontes": {str(h): {"dias": 7 * h, "semanas_objetivo": [int(k) for k in VENTANAS[h]]} for h in HORIZONTES},
        "variables": GRUPOS,
        "opciones": list(OPCIONES),
        "modo_casos": MODO_CASOS[0],
        "xgboost_clasificador": {k: v for k, v in PARAMS_CLF.items() if k != "n_jobs"},
        "xgboost_casos": {k: v for k, v in PARAMS_REG.items() if k != "n_jobs"},
        "sensibilidad_por_ancla_irv": {str(k): v for k, v in SENSIBILIDAD_ANCLAS.items()},
        "anclas_probabilidad": {str(h): [round(float(a), 6) for a in m.anclas] for h, m in modelos.items()},
        "irv_maximo_sin_casos_recientes": IRV_MAX_SIN_CASOS,
        "umbral_alerta_irv": UMBRAL_ALERTA,
    }
    _escribir(met / "modelo.json", modelo)
    # Datos descargables: una sola copia, en pipeline/data/processed (Conóceme enlaza a GitHub).
    # Antes se duplicaban en public/data/v1/metodologia/datos (6 MB por corrida).
    shutil.rmtree(met / "datos", ignore_errors=True)
    umbrales.rename("umbral_brote_casos_semana").reset_index().to_csv(
        config.PROCESADOS / "umbrales_brote.csv", index=False)
