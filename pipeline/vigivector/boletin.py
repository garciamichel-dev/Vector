"""Boletín semanal en PDF (viernes 8:00, hora de Mérida).

Se genera con los archivos que ya publica la app (riesgo vigente, series, meta) y se guarda en
public/data/v1/boletines/AAAA-MM-DD.pdf (fecha = semana vigente) con su índice. Se envía por correo a
los usuarios municipales y administradores que tengan activado el boletín (por defecto, sí).

En las corridas diarias solo se genera el viernes y una vez por semana vigente. La etapa explícita
`python -m vigivector boletin` lo genera siempre (sin enviarlo, salvo VV_BOLETIN_ENVIAR=1).
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import os
from zoneinfo import ZoneInfo

import numpy as np

from . import config

log = logging.getLogger("vigivector.boletin")

COLORES = {"verde": "#2E9E5B", "amarillo": "#F2C230", "naranja": "#F07C1E", "rojo": "#D7263D"}
# Día y hora de envío: Administración → Boletín (predeterminado viernes a partir de las 8:00, Mérida)


def _dibujar(destino, vigente: str, munis: dict, previa: dict | None, geo: dict, meta: dict) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.backends.backend_pdf import PdfPages
    from matplotlib.patches import Polygon

    zonas = sorted(munis.values(), key=lambda z: -z["irv"])
    cuenta = {n: sum(1 for z in zonas if z["nivel"] == n) for n in COLORES}
    subieron = [z for z in zonas if previa and z["id"] in previa
                and z["irv"] - previa[z["id"]]["irv"] >= 10]
    with PdfPages(destino) as pdf:
        # Página 1: resumen, mapa y municipios con mayor riesgo
        fig = plt.figure(figsize=(8.27, 11.69))  # A4
        fig.text(0.06, 0.955, "VigiVector · Boletín semanal", fontsize=18, weight="bold", color="#0E5A6B")
        fig.text(0.06, 0.93, f"Península de Yucatán · semana del {vigente} · generado "
                 f"{dt.datetime.now(ZoneInfo(config.ZONA_HORARIA)):%d/%m/%Y %H:%M} (hora de Mérida)",
                 fontsize=9, color="#334155")
        texto = (f"Municipios en rojo: {cuenta['rojo']} · naranja: {cuenta['naranja']} · amarillo: "
                 f"{cuenta['amarillo']} · verde: {cuenta['verde']}")
        fig.text(0.06, 0.905, texto, fontsize=10.5, weight="bold", color="#0f172a")
        ax = fig.add_axes([0.06, 0.48, 0.88, 0.41])
        for f in geo["features"]:
            z = munis.get(f["properties"]["id"])
            color = COLORES.get(z["nivel"], "#cbd5e1") if z else "#cbd5e1"
            geom = f["geometry"]
            polis = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
            for poli in polis:
                ax.add_patch(Polygon(np.array(poli[0]), closed=True, facecolor=color, edgecolor="white", lw=0.3))
        ax.autoscale_view()
        ax.set_aspect("equal")
        ax.axis("off")
        for i, (n, c) in enumerate(COLORES.items()):
            ax.add_patch(Polygon([[0, 0]], closed=True, facecolor=c, label=n.capitalize()))
        ax.legend(loc="lower left", fontsize=8, frameon=False, ncol=4)
        filas = [[z["nombre"][:28], z["nivel"].capitalize(), str(z["irv"]), z["tendencia"],
                  "—" if z.get("casos_semana") is None else f"{z['casos_semana']}{'*' if z.get('es_estimacion') else ''}",
                  " / ".join(str(p["irv"]) for p in z.get("pronostico", [])), _casos_14(z)] for z in zonas[:18]]
        axt = fig.add_axes([0.06, 0.06, 0.88, 0.39])
        axt.axis("off")
        axt.set_title("Municipios con mayor Índice de Riesgo Vectorial (IRV)", fontsize=11, loc="left", weight="bold")
        tabla = axt.table(cellText=filas, colLabels=["Municipio", "Nivel", "IRV", "Tendencia", "Casos/sem",
                                                     "IRV +7/+14/+21 d", "Casos +14 d †"],
                          loc="upper left", cellLoc="left", colWidths=[0.28, 0.11, 0.07, 0.11, 0.1, 0.17, 0.16])
        tabla.auto_set_font_size(False)
        tabla.set_fontsize(8)
        tabla.scale(1, 1.25)
        for (r, c), celda in tabla.get_celld().items():
            celda.set_edgecolor("#e2e8f0")
            if r == 0:
                celda.set_text_props(weight="bold")
            elif c == 1:
                celda.set_facecolor(COLORES.get(filas[r - 1][1].lower(), "white"))
        fig.text(0.06, 0.035, "* Casos repartidos por población en municipios que la Secretaría de Salud registra "
                 "junto con su municipio de origen.", fontsize=7, color="#64748b")
        fig.text(0.06, 0.022, "† Casos esperados a +14 días: cifra aproximada y muy incierta (en Mérida el error supera al de "
                 "suponer el promedio).", fontsize=7, color="#64748b")
        fig.text(0.06, 0.010, "  «↑ riesgo»: el IRV a +14 días sube más de 5 puntos sobre el de hoy. Ver Conóceme → Validación.",
                 fontsize=7, color="#64748b")
        pdf.savefig(fig)
        plt.close(fig)

        # Página 2: cambios, fuentes y nota metodológica
        fig = plt.figure(figsize=(8.27, 11.69))
        y = 0.95
        fig.text(0.06, y, "Cambios respecto a la semana anterior", fontsize=13, weight="bold", color="#0E5A6B")
        y -= 0.03
        if subieron:
            for z in subieron[:20]:
                fig.text(0.07, y, f"• {z['nombre']}: IRV {previa[z['id']]['irv']} → {z['irv']} ({z['nivel']})",
                         fontsize=9.5)
                y -= 0.022
        else:
            fig.text(0.07, y, "Ningún municipio subió 10 puntos o más.", fontsize=9.5)
            y -= 0.022
        y -= 0.02
        fig.text(0.06, y, "Fuentes de datos y última actualización", fontsize=13, weight="bold", color="#0E5A6B")
        y -= 0.03
        estados = {"al_dia": "al día", "retrasada": "atrasada", "sin_datos": "sin datos"}
        for fuente in meta.get("fuentes", []):
            u = fuente.get("ultima_actualizacion")
            cuando = ("datos de " + u[:4]) if u and fuente.get("frecuencia") == "estatica" else (
                dt.datetime.fromisoformat(u).strftime("%d/%m/%Y %H:%M") if u else "sin registros")
            fig.text(0.07, y, f"• {fuente['nombre']}: {cuando} ({estados.get(fuente.get('estado'), '')})", fontsize=9)
            y -= 0.022
        y -= 0.02
        nota = ("Cómo leer el IRV: 0–24 verde (riesgo bajo), 25–49 amarillo (vigilancia), 50–69 naranja (precaución, "
                "intensificar control larvario), 70–100 rojo (alerta). El IRV resume la probabilidad de que el "
                "municipio supere su umbral de brote en el próximo mes, calculada con casos de la Secretaría de "
                "Salud (corregidos por retraso de notificación), clima y lluvia satelital de la NASA, vulnerabilidad "
                "del Censo 2020 y, cuando existen, reportes ciudadanos y datos entomológicos. Sin casos recientes el "
                "IRV no pasa de amarillo." + (f" Metodología, validación y datos abiertos: {config_url('/conoceme')}"
                                              if _mostrar_sitio() else ""))
        import textwrap
        for linea in textwrap.wrap(nota, 105):
            fig.text(0.06, y, linea, fontsize=8.8, color="#0f172a")
            y -= 0.019
        y -= 0.02
        aviso = ("Herramienta de apoyo preventivo desarrollada con datos abiertos. No sustituye la información oficial "
                 "de la Secretaría de Salud ni el criterio de las autoridades sanitarias.")
        for linea in textwrap.wrap(aviso, 110):
            fig.text(0.06, y, linea, fontsize=8, color="#64748b")
            y -= 0.017
        pdf.savefig(fig)
        plt.close(fig)


# El boletín no menciona ni enlaza el sitio web mientras no esté en su dirección definitiva.
# Para incluirlo: Administración → Boletín → «Mostrar el sitio» (o la variable VV_BOLETIN_CON_SITIO=1),
# con VV_URL_APP apuntando a la dirección final.
def _mostrar_sitio() -> bool:
    from . import operacion
    return os.environ.get("VV_BOLETIN_CON_SITIO") == "1" or operacion.cargar()["boletin"]["mostrar_sitio"]


def config_url(ruta: str) -> str:
    return os.environ.get("VV_URL_APP", "https://vigivector.ai.studio") + ruta


def _casos_14(z: dict) -> str:
    """Casos esperados a +14 días como «≈ N» (cifra muy incierta) y «↑ riesgo» si el IRV a +14 días sube."""
    p = next((c for c in z.get("casos_pronostico", []) if c["horizonte_dias"] == 14), None)
    texto = "—" if p is None else f"≈ {p['casos']}"
    return texto + (" ↑ riesgo" if z.get("riesgo_sube_14d") else "")


def ejecutar(forzar: bool = False) -> None:
    ahora = dt.datetime.now(ZoneInfo(config.ZONA_HORARIA))
    salida = config.SALIDA_WEB
    idx = json.loads((salida / "riesgo" / "index.json").read_text())
    vigente = idx["vigente"]
    carpeta = salida / "boletines"
    destino = carpeta / f"{vigente}.pdf"
    from . import operacion
    op = operacion.cargar()["boletin"]
    if not op["activo"] and not forzar:
        log.info("Boletín pausado desde Administración")
        return
    toca = ahora.weekday() == op["dia"] and ahora.hour >= op["hora"] and not destino.exists()
    if not (forzar or toca):
        log.info("Boletín: no toca ahora (día %d desde las %d h; semana %s %s)", op["dia"], op["hora"], vigente,
                 "ya generada" if destino.exists() else "pendiente")
        return
    munis = json.loads((salida / "riesgo" / vigente / "municipios.json").read_text())
    fechas = idx.get("fechas", [])
    previa = None
    if vigente in fechas and fechas.index(vigente) > 0:
        ant = salida / "riesgo" / fechas[fechas.index(vigente) - 1] / "municipios.json"
        previa = json.loads(ant.read_text()) if ant.exists() else None
    geo = json.loads((salida / "geo" / "municipios.json").read_text())
    meta = json.loads((salida / "meta.json").read_text())
    carpeta.mkdir(parents=True, exist_ok=True)
    _dibujar(destino, vigente, munis, previa, geo, meta)
    lista = sorted((p.stem for p in carpeta.glob("*.pdf")), reverse=True)
    (carpeta / "index.json").write_text(json.dumps({"boletines": lista}, ensure_ascii=False))
    log.info("Boletín %s generado", destino.name)

    if toca or os.environ.get("VV_BOLETIN_ENVIAR") == "1":
        from .avisos import _usuarios, enviar_correo
        import html as _html
        dest = [u["email"] for u in _usuarios() if u.get("rol") in ("municipio", "admin", "brigadista", "consulta")
                and (u.get("avisos") or {}).get("boletin", True)] + op["correos_extra"]
        sitio = _mostrar_sitio()
        enlace_html = (f"<p>También en la app: <a href=\"{config_url('/tablero')}\">Tablero → Boletines</a>.</p>"
                       if sitio else "")
        enlace_txt = f" Tablero: {config_url('/tablero')}" if sitio else ""
        intro = op["introduccion"].strip()
        intro_html = "".join(f"<p>{_html.escape(p)}</p>" for p in intro.split("\n") if p.strip())
        n = enviar_correo(dest, f"VigiVector · Boletín semanal ({vigente})",
                          f"{intro_html}<p>Adjuntamos el boletín semanal de riesgo de dengue de la Península de Yucatán "
                          f"(semana del {vigente}).</p>{enlace_html}",
                          f"{intro + chr(10) * 2 if intro else ''}Boletín semanal VigiVector ({vigente}).{enlace_txt}",
                          adjuntos=[(destino.name, destino.read_bytes(), "application/pdf")])
        log.info("Boletín enviado a %d destinatarios", n)
