"""Histórico de pronósticos (Predicción) y su comparación con lo que realmente ocurrió (Real).

Archivo permanente en el repositorio (pipeline/historico/), solo se agregan archivos; nunca se
reescriben los de días anteriores. La fecha de cada commit en GitHub certifica que el pronóstico se
emitió antes de conocerse el resultado.

  historico/
    prospectivo/municipios/AAAA/AAAA-MM-DD.csv.gz   pronósticos emitidos en vivo ese día (130 mun × 4 horizontes)
    prospectivo/colonias/AAAA/AAAA-MM-DD.csv.gz     ídem para cada AGEB (solo registro: no hay casos por colonia)
    retrospectivo/municipios_AAAA.csv.gz            pronósticos simulados semana a semana (origen móvil)
    retrospectivo/VERSION                           versión de modelo con la que se generaron
    observados/corte_AAAA-MM-DD.csv.gz              casos semanales tal como los publicó la DGE en cada corte
    colonias_ajustes.csv                            ajuste de IRV de cada AGEB respecto a su municipio

Para la app se publica una versión compacta con el resultado real de cada pronóstico en
public/data/v1/historico/ y archivos descargables para análisis científico.
"""
from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import json
import logging
import shutil
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from . import __version__, config
from .modelo import (CONFIRMACION, IRV_MAX_SIN_CASOS, PARAMS_CLF, PARAMS_REG, SENSIBILIDAD_ANCLAS, UMBRAL_ALERTA,
                     ModeloHorizonte, entrenar)
from .panel import HORIZONTES, MODO_CASOS, OPCIONES, VARIABLES, VENTANAS, construir, etiquetar

log = logging.getLogger("vigivector.historico")

HIST = config.RAIZ_PIPELINE / "historico"
SALIDA = config.SALIDA_WEB / "historico"
ANIO_INICIO_RETRO = 2022          # 2020-2021 se usan solo para entrenar/calibrar
SEMANAS_PARA_DEFINITIVO = 8       # después de 8 semanas el conteo de casos ya casi no cambia
ALERTA_ROJA = 70


def version_modelo() -> str:
    """Identificador del modelo: cambia si cambian variables, hiperparámetros o reglas del IRV."""
    firma = json.dumps({
        "variables": VARIABLES, "clf": PARAMS_CLF, "reg": PARAMS_REG, "anclas": SENSIBILIDAD_ANCLAS,
        "ventanas": {str(k): v for k, v in VENTANAS.items()}, "irv_max_sin_casos": IRV_MAX_SIN_CASOS,
        "confirmacion_naranja": CONFIRMACION,
        **({"opciones": OPCIONES, "modo_casos": MODO_CASOS[0]} if OPCIONES or MODO_CASOS[0] != "final" else {}),
    }, sort_keys=True, default=str)
    return f"vv{__version__}-{hashlib.sha1(firma.encode()).hexdigest()[:8]}"


def _ahora() -> dt.datetime:
    return dt.datetime.now(ZoneInfo(config.ZONA_HORARIA))


def _csv_gz(df: pd.DataFrame, ruta) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    # mtime=0: el archivo comprimido no cambia si los datos no cambian (commits limpios)
    with gzip.GzipFile(ruta, "wb", mtime=0) as f:
        f.write(df.to_csv(index=False).encode("utf-8"))


def tabla_pronosticos(filas: pd.DataFrame, modelos: dict[int, ModeloHorizonte], tipo: str,
                      fecha_emision: pd.Series, version: str, anio_calib: int,
                      contexto: pd.DataFrame | None = None) -> pd.DataFrame:
    """Una fila por municipio × semana de referencia × horizonte, con todo lo que el modelo dijo.

    contexto: panel con la semana anterior de cada fila (para la regla de confirmación del naranja)."""
    comp = modelos[0].componentes(filas)
    partes = []
    for h in HORIZONTES:
        m = modelos[h]
        prob = m.clf.predict_proba(filas[VARIABLES])[:, 1]
        irv = m.irv(filas, contexto=contexto)
        # Señal de campo (reportes y entomología) sumada al IRV en la emisión en vivo
        ajuste = filas["ajuste_campo"].fillna(0).values if "ajuste_campo" in filas else np.zeros(len(filas))
        if ajuste.any():
            aj = np.clip(irv + ajuste, 0, 100)
            sin = (filas["casos_4s_log"] == 0).values
            irv = np.where(sin, np.minimum(aj, np.maximum(irv, IRV_MAX_SIN_CASOS)), aj)
        sem = filas["semana"]
        d = pd.DataFrame({
            "tipo": tipo,
            "fecha_emision": fecha_emision.values,
            "version_modelo": version,
            "anio_calibracion": anio_calib,
            "semana_referencia": sem.dt.date.values,
            "horizonte": h,
            "dias_horizonte": 7 * h,
            "objetivo_inicio": (sem + pd.Timedelta(weeks=min(VENTANAS[h]))).dt.date.values,
            "objetivo_fin": (sem + pd.Timedelta(weeks=max(VENTANAS[h]), days=6)).dt.date.values,
            "municipio_id": filas["municipio_id"].values,
            "grupo_casos": filas["grupo_casos"].values if "grupo_casos" in filas else filas["municipio_id"].values,
            "entidad": filas["municipio_id"].str[:2].values,
            "probabilidad": np.round(prob, 6),
            "probabilidad_calibrada": np.round(m.probabilidad(filas), 6),
            "ajuste_campo": np.round(ajuste, 2),
            "irv": np.round(irv, 2),
            "nivel": [config.nivel_de(v) for v in irv],
            "alerta_naranja": (irv >= UMBRAL_ALERTA).astype(int),
            "alerta_roja": (irv >= ALERTA_ROJA).astype(int),
            "regla_sin_casos": (filas["casos_4s_log"] == 0).astype(int).values,
            "casos_esperados_semana_h": np.round(m.casos(filas), 2),
            "umbral_brote": filas["umbral_brote"].values,
            "casos_recientes_4s": np.round(np.expm1(filas["casos_4s_log"]).values, 1),
            "comp_clima": comp["clima"].values if h == 0 else np.nan,
            "comp_casos": comp["casos"].values if h == 0 else np.nan,
            "comp_estructura": comp["estructura"].values if h == 0 else np.nan,
        })
        partes.append(d)
    return pd.concat(partes, ignore_index=True)


# ---------------------------------------------------------------- Prospectivo (en vivo)

def registrar_emision(filas_vigentes: pd.DataFrame, modelos: dict[int, ModeloHorizonte], anio_calib: int,
                      colonias: pd.DataFrame, contexto: pd.DataFrame | None = None) -> None:
    """Guarda los pronósticos emitidos hoy (se llama desde exportar.ejecutar)."""
    ahora = _ahora()
    hoy = ahora.date()
    version = version_modelo()
    t = tabla_pronosticos(filas_vigentes, modelos, "prospectivo",
                          pd.Series([hoy] * len(filas_vigentes)), version, anio_calib, contexto=contexto)
    t.insert(2, "hora_emision", ahora.strftime("%H:%M"))
    _csv_gz(t, HIST / "prospectivo" / "municipios" / str(hoy.year) / f"{hoy}.csv.gz")

    # Colonias: IRV municipal + ajuste por vulnerabilidad del AGEB (mismo cálculo que el mapa)
    base = t[["horizonte", "semana_referencia", "municipio_id", "irv"]]
    col = colonias[["id", "municipio_id", "vuln"]].copy()
    col["ajuste_irv"] = 15 * col["vuln"].clip(-2, 2)
    c = col.merge(base, on="municipio_id")
    c["irv_ageb"] = (c["irv"] + c["ajuste_irv"]).clip(0, 100).round(2)
    c["nivel"] = [config.nivel_de(v) for v in c["irv_ageb"]]
    c = c.rename(columns={"id": "ageb_id", "irv": "irv_municipio"})
    c.insert(0, "fecha_emision", hoy)
    c.insert(1, "version_modelo", version)
    _csv_gz(c[["fecha_emision", "version_modelo", "semana_referencia", "horizonte", "ageb_id", "municipio_id",
               "irv_municipio", "ajuste_irv", "irv_ageb", "nivel"]].round({"ajuste_irv": 2}),
            HIST / "prospectivo" / "colonias" / str(hoy.year) / f"{hoy}.csv.gz")
    col[["id", "municipio_id", "vuln", "ajuste_irv"]].round(4).rename(columns={"id": "ageb_id"}).to_csv(
        HIST / "colonias_ajustes.csv", index=False)
    log.info("Histórico: emisión %s registrada (%d pronósticos municipales, %d de colonias)", hoy, len(t), len(c))


def registrar_observados() -> None:
    """Guarda los casos tal como los publicó la DGE en cada corte (permite estudiar el retraso)."""
    fuentes = json.loads((config.PROCESADOS / "dge_fuentes.json").read_text())
    corte = max(v["corte"] for v in fuentes.values())
    destino = HIST / "observados" / f"corte_{corte}.csv.gz"
    if not destino.exists():
        _csv_gz(pd.read_csv(config.PROCESADOS / "casos_semanales.csv", dtype={"municipio_id": str}), destino)
        log.info("Histórico: casos observados del corte %s guardados", corte)


# ---------------------------------------------------------------- Retrospectivo (simulado)

def generar_retrospectivo(forzar: bool = False) -> None:
    """Pronósticos semana a semana con origen móvil: para cada año Y, el modelo se entrena con los años
    anteriores a Y-1, se calibra con Y-1 y pronostica cada semana de Y sin haber visto ese año."""
    version = version_modelo()
    marca = HIST / "retrospectivo" / "VERSION"
    if not forzar and marca.exists() and marca.read_text().strip() == version:
        log.info("Retrospectivo vigente (%s); no se regenera", version)
        return
    shutil.rmtree(HIST / "retrospectivo", ignore_errors=True)
    base = construir()
    # Las semanas pronosticadas usan siempre los casos tal como se conocían entonces (si hay cortes)
    base_prueba = construir(modo_casos="tiempo_real")
    if base_prueba["casos_en_tiempo_real"].sum() == 0:
        base_prueba = base
    hoy = pd.Timestamp.today()
    for anio in range(ANIO_INICIO_RETRO, hoy.year + 1):
        p = etiquetar(base, hasta_anio=anio - 1)   # umbrales con datos previos al año pronosticado
        modelos = entrenar(p, anio - 1)
        pp = etiquetar(base_prueba, hasta_anio=anio - 1)
        filas = pp[(pp["semana"].dt.year == anio) & pp["inc_l4"].notna()].copy()
        if filas.empty:
            continue
        emision = (filas["semana"] + pd.Timedelta(days=7)).dt.date   # domingo siguiente a la semana de referencia
        t = tabla_pronosticos(filas, modelos, "retrospectivo", emision, version, anio - 1, contexto=pp)
        t.insert(2, "hora_emision", "")
        _csv_gz(t, HIST / "retrospectivo" / f"municipios_{anio}.csv.gz")
        log.info("Retrospectivo %d: %d pronósticos (entrenado < %d, calibrado %d)", anio, len(t), anio - 1, anio - 1)
    marca.parent.mkdir(parents=True, exist_ok=True)
    marca.write_text(version + "\n")


# ---------------------------------------------------------------- Evaluación (Predicción vs Real)

def _leer_todo() -> pd.DataFrame:
    archivos = sorted((HIST / "retrospectivo").glob("municipios_*.csv.gz")) + \
        sorted((HIST / "prospectivo" / "municipios").glob("*/*.csv.gz"))
    if not archivos:
        return pd.DataFrame()
    df = pd.concat([pd.read_csv(a, dtype={"municipio_id": str, "entidad": str}) for a in archivos], ignore_index=True)
    for c in ("fecha_emision", "semana_referencia", "objetivo_inicio", "objetivo_fin"):
        df[c] = pd.to_datetime(df[c])
    return df


def evaluar() -> pd.DataFrame:
    """Agrega a cada pronóstico lo que realmente pasó, con los datos de casos más recientes."""
    df = _leer_todo()
    if df.empty:
        return df
    base = construir()
    obs = base[["municipio_id", "semana", "casos"]]
    # Municipios nuevos combinados con su origen: sus casos son los del origen; se excluyen de la
    # evaluación para no contar dos veces el mismo brote
    nuevos = set(base.loc[base["es_combinado_nuevo"], "municipio_id"])
    ultima_completa = obs.loc[obs["casos"].notna(), "semana"].max()
    casos = obs.set_index(["municipio_id", "semana"])["casos"]

    # Casos reales de cada semana objetivo (hasta 4 por ventana)
    brote = np.zeros(len(df))
    falta = np.zeros(len(df), dtype=bool)
    suma = np.zeros(len(df))
    maximo = np.zeros(len(df))
    for h, semanas in VENTANAS.items():
        sel = (df["horizonte"] == h).values
        for k in semanas:
            clave = pd.MultiIndex.from_arrays([df.loc[sel, "municipio_id"],
                                               df.loc[sel, "semana_referencia"] + pd.Timedelta(weeks=k)])
            v = casos.reindex(clave).values
            falta[sel] |= np.isnan(v)
            v0 = np.nan_to_num(v)
            suma[sel] += v0
            maximo[sel] = np.maximum(maximo[sel], v0)
            brote[sel] = np.maximum(brote[sel], (v0 >= df.loc[sel, "umbral_brote"].values).astype(float))
    clave_h = pd.MultiIndex.from_arrays([df["municipio_id"], df["semana_referencia"] + pd.to_timedelta(df["horizonte"] * 7, unit="D")])
    df["casos_reales_semana_h"] = casos.reindex(clave_h).values
    falta |= df["municipio_id"].isin(nuevos).values
    df["casos_reales_ventana"] = np.where(falta, np.nan, suma)
    df["casos_max_semanal_ventana"] = np.where(falta, np.nan, maximo)
    df["brote_real"] = np.where(falta, np.nan, brote)
    limite_def = ultima_completa - pd.Timedelta(weeks=SEMANAS_PARA_DEFINITIVO)
    # Sin dato: semanas objetivo ya pasadas pero sin conteo completo (fin de año en la base de la DGE)
    ya_paso = df["objetivo_fin"] <= ultima_completa + pd.Timedelta(days=6)
    df["estado_resultado"] = np.where(falta, np.where(ya_paso, "sin_dato", "pendiente"),
                                      np.where(df["objetivo_fin"] <= limite_def, "definitivo", "provisional"))
    # Emisión oficial: la primera emitida para cada municipio, semana de referencia y horizonte
    df = df.sort_values(["tipo", "municipio_id", "horizonte", "semana_referencia", "fecha_emision"])
    df["emision_oficial"] = (~df.duplicated(["tipo", "municipio_id", "horizonte", "semana_referencia"])).astype(int)
    # Acciones de brigada registradas entre la emisión y el fin de la ventana objetivo: una "falsa
    # alarma" con acción puede ser un brote evitado (no se puede distinguir con los datos)
    df["acciones_brigada"] = 0
    ruta_acc = config.PROCESADOS / "app_acciones_semanal.csv"
    if ruta_acc.exists():
        acc = pd.read_csv(ruta_acc, dtype={"municipio_id": str}, parse_dates=["semana"])
        if len(acc):
            acc = acc.groupby(["municipio_id", "semana"])["acciones"].sum()
            for mid, g in df.groupby("municipio_id"):
                if mid not in acc.index.get_level_values(0):
                    continue
                serie = acc.loc[mid]
                cum = serie.sort_index().cumsum()
                def tot(hasta, desde):
                    a = cum.reindex(cum.index.union([hasta])).sort_index().ffill().fillna(0).loc[hasta]
                    b = cum.reindex(cum.index.union([desde])).sort_index().ffill().fillna(0).loc[desde]
                    return a - b
                df.loc[g.index, "acciones_brigada"] = [
                    int(tot(fin, ref)) for ref, fin in zip(g["semana_referencia"], g["objetivo_fin"])]
    df.attrs["ultima_semana_con_datos"] = str(ultima_completa.date())
    return df.reset_index(drop=True)


def _publicar(df: pd.DataFrame) -> None:
    for viejo in SALIDA.glob("**/*") if SALIDA.exists() else []:
        if viejo.is_file():
            viejo.unlink()
    SALIDA.mkdir(parents=True, exist_ok=True)
    munis = sorted(df["municipio_id"].unique())
    idx_mun = {m: i for i, m in enumerate(munis)}
    nombres = {f["properties"]["id"]: f["properties"]["nombre"] for f in
               json.loads((config.PROCESADOS / "municipios.geojson").read_text())["features"]}
    estados = {"definitivo": 0, "provisional": 1, "pendiente": 2, "sin_dato": 3}
    anios = []
    for anio, d in df.groupby(df["semana_referencia"].dt.year):
        d = d.sort_values(["fecha_emision", "municipio_id", "horizonte"])
        col = {
            "t": (d["tipo"] == "prospectivo").astype(int).tolist(),
            "fe": d["fecha_emision"].dt.strftime("%Y-%m-%d").tolist(),
            "sr": d["semana_referencia"].dt.strftime("%Y-%m-%d").tolist(),
            "h": d["horizonte"].astype(int).tolist(),
            "m": d["municipio_id"].map(idx_mun).astype(int).tolist(),
            "p": (d["probabilidad_calibrada"].fillna(d["probabilidad"]) if "probabilidad_calibrada" in d
                  else d["probabilidad"]).round(4).tolist(),
            "i": d["irv"].round(0).astype(int).tolist(),
            "ce": d["casos_esperados_semana_h"].round(1).tolist(),
            "u": d["umbral_brote"].astype(int).tolist(),
            "cr": [None if pd.isna(x) else int(x) for x in d["casos_reales_ventana"]],
            "cs": [None if pd.isna(x) else int(x) for x in d["casos_reales_semana_h"]],
            "b": [None if pd.isna(x) else int(x) for x in d["brote_real"]],
            "e": d["estado_resultado"].map(estados).astype(int).tolist(),
            "a": d["acciones_brigada"].astype(int).tolist(),
            "o": d["emision_oficial"].astype(int).tolist(),
        }
        (SALIDA / f"evaluacion_{anio}.json").write_text(json.dumps(col, separators=(",", ":")))
        anios.append(int(anio))
    indice = {
        "generado_en": _ahora().isoformat(timespec="seconds"),
        "version_modelo": version_modelo(),
        "ultima_semana_con_datos": df.attrs.get("ultima_semana_con_datos"),
        "anios": anios,
        "municipios": [{"id": m, "nombre": nombres.get(m, m), "entidad": config.ENTIDADES.get(m[:2], "")} for m in munis],
        "conteos": {
            "pronosticos": int(len(df)),
            "retrospectivos": int((df["tipo"] == "retrospectivo").sum()),
            "prospectivos": int((df["tipo"] == "prospectivo").sum()),
            "dias_emision_prospectiva": int(df.loc[df["tipo"] == "prospectivo", "fecha_emision"].nunique()),
            "primera_emision_prospectiva": (str(df.loc[df["tipo"] == "prospectivo", "fecha_emision"].min().date())
                                            if (df["tipo"] == "prospectivo").any() else None),
        },
        "estados": list(estados),
        "umbral_alerta_naranja": UMBRAL_ALERTA,
        "umbral_alerta_roja": ALERTA_ROJA,
        "ventanas": {str(h): [int(k) for k in v] for h, v in VENTANAS.items()},
    }
    (SALIDA / "index.json").write_text(json.dumps(indice, ensure_ascii=False, separators=(",", ":")))

    # Descargas completas para análisis científico. Los archivos grandes van a GitHub Releases (archivo.py):
    # cambian en cada corrida y, comprimidos, Git no puede guardarlos por diferencias.
    from . import archivo
    desc = SALIDA / "descargas"
    desc.mkdir(parents=True, exist_ok=True)
    grandes = archivo.CARPETA / "descargas"
    grandes.mkdir(parents=True, exist_ok=True)
    salida = df.copy()
    for c in ("fecha_emision", "semana_referencia", "objetivo_inicio", "objetivo_fin"):
        salida[c] = salida[c].dt.date
    salida.insert(salida.columns.get_loc("municipio_id") + 1, "municipio", salida["municipio_id"].map(nombres))
    for anio, d in salida.groupby(pd.to_datetime(salida["semana_referencia"]).dt.year):
        _csv_gz(d, grandes / f"pronosticos_vs_real_municipios_{anio}.csv.gz")
    cortes = sorted((HIST / "observados").glob("corte_*.csv.gz"))
    if cortes:
        shutil.copy(cortes[-1], grandes / "casos_observados_ultimo_corte.csv.gz")
    for viejo in desc.glob("*.csv.gz"):   # antes se versionaban en el sitio
        viejo.unlink()
    ajustes = HIST / "colonias_ajustes.csv"
    if ajustes.exists():
        shutil.copy(ajustes, desc / "colonias_ajustes.csv")
    (desc / "DICCIONARIO.md").write_text(DICCIONARIO.replace("{version}", version_modelo()), encoding="utf-8")
    log.info("Histórico publicado: %d pronósticos, años %s", len(df), anios)


def ejecutar() -> None:
    registrar_observados()
    generar_retrospectivo()
    _publicar(evaluar())


DICCIONARIO = """# VigiVector — Diccionario de datos del histórico Predicción vs Real

Versión de modelo vigente: `{version}`

Archivos `pronosticos_vs_real_municipios_AAAA.csv.gz` (uno por año de la semana de referencia): una fila por pronóstico (municipio × semana de
referencia × horizonte × fecha de emisión). Se descargan de la release `descargas-historico` del repositorio
(https://github.com/garciamichel-dev/Vector/releases/tag/descargas-historico), que se actualiza en cada corrida.
Los mapas por colonia de semanas anteriores a la línea de tiempo están en la release `archivo-colonias` (Parquet).

| Columna | Descripción |
|---|---|
| tipo | `prospectivo` = emitido en vivo por el sistema ese día; `retrospectivo` = simulado con origen móvil (modelo entrenado con años previos al pronosticado, sin ver ese año) |
| fecha_emision | Día en que se emitió el pronóstico (retrospectivo: domingo siguiente a la semana de referencia) |
| hora_emision | Hora de Mérida de la emisión (solo prospectivos) |
| version_modelo | Identificador del modelo (cambia si cambian variables, hiperparámetros o reglas) |
| anio_calibracion | Año usado para fijar las anclas del IRV |
| semana_referencia | Domingo de la última semana epidemiológica completa al emitir (semana t) |
| horizonte | 0 = hoy (brote en t+1…t+4, 7–28 días); 1, 2, 3 = brote en t+h±1 semana (+7, +14, +21 días) |
| dias_horizonte | 0, 7, 14 o 21 |
| objetivo_inicio / objetivo_fin | Primer y último día de las semanas que cuentan como acierto |
| municipio_id / municipio / entidad | Clave INEGI (5 dígitos), nombre y clave de entidad |
| probabilidad | Salida cruda del clasificador XGBoost (no calibrada como probabilidad) |
| probabilidad_calibrada | Probabilidad de brote calibrada con regresión isotónica en el año de calibración (úsela para Brier y confiabilidad) |
| ajuste_campo | Puntos sumados al IRV por reportes ciudadanos, ovitrampas y encuestas larvarias (regla experta; 0 si no hubo datos) |
| grupo_casos | Municipio cuyos casos se usaron (distinto del propio en municipios nuevos que la DGE registra con su municipio de origen) |
| irv | Índice de Riesgo Vectorial 0–100 emitido (desde la 0.4, con la regla de confirmación del naranja; ver /conoceme) |
| nivel | verde (0–24), amarillo (25–49), naranja (50–69), rojo (70–100) |
| alerta_naranja / alerta_roja | 1 si IRV ≥ 50 / IRV ≥ 70 |
| regla_sin_casos | 1 si no hubo casos en t−2…t−5 y el IRV se limitó a 49 |
| casos_esperados_semana_h | Casos pronosticados para la semana t+h |
| umbral_brote | Umbral de brote del municipio usado en ese pronóstico: max(3, ⌈P90⌉ de casos semanales hasta el año de calibración) |
| casos_recientes_4s | Casos de t−2 a t−5 conocidos al emitir |
| comp_clima / comp_casos / comp_estructura | Contribución de cada grupo de variables (0–100, 50 = neutral); solo horizonte 0 |
| casos_reales_semana_h | Casos reales (DGE, base más reciente) en la semana t+h |
| casos_reales_ventana | Casos reales sumados en las semanas objetivo |
| casos_max_semanal_ventana | Máximo semanal real dentro de las semanas objetivo |
| brote_real | 1 si alguna semana objetivo alcanzó el umbral de brote; vacío si aún no hay datos |
| estado_resultado | `definitivo` (semanas objetivo con más de 8 semanas de antigüedad), `provisional` (aún puede cambiar por notificación tardía), `pendiente` (sin datos todavía) o `sin_dato` (semanas de fin de año que la DGE no publica completas; se excluyen) |
| acciones_brigada | Acciones de brigada registradas en la app entre la semana de referencia y el fin de la ventana objetivo |
| emision_oficial | 1 para la primera emisión de cada municipio, semana de referencia y horizonte (evita contar varias veces los pronósticos diarios de la misma semana) |

Otros archivos:
- `casos_observados_ultimo_corte.csv.gz`: casos semanales por municipio del último corte de la DGE.
  Los cortes anteriores están en el repositorio (pipeline/historico/observados/) para estudiar el retraso de notificación.
- `colonias_ajustes.csv`: ajuste de IRV de cada AGEB respecto a su municipio. Los pronósticos diarios por AGEB
  están en el repositorio (pipeline/historico/prospectivo/colonias/).

Notas metodológicas:
- Los resultados reales usan la base de la DGE más reciente (casos probables y confirmados, sin descartados).
- Desde la versión 0.2 los pronósticos retrospectivos usan los casos tal como existían cada semana (cortes
  semanales de la DGE corregidos por retraso de notificación), igual que en la operación real. Aun así,
  deben reportarse por separado de los prospectivos, que son la evidencia más fuerte.
- Municipios nuevos combinados con su origen (Seybaplaya, Dzitbalché) aparecen como `sin_dato`: sus casos
  ya cuentan en el municipio de origen.
- Para métricas por semana, mes o año use solo `emision_oficial = 1`.
"""
