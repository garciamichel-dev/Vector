"""Metadatos de publicación: CITATION.cff, .zenodo.json y cita.json para la app.

Los autores se editan desde el panel de administración de la app (Firestore: config/publicacion); el
pipeline los descarga en data/processed/publicacion.json. Si no hay, se usa pipeline/publicacion_default.json.
Zenodo crea un DOI nuevo en cada "release" de GitHub (hay que conectar el repositorio una vez en
zenodo.org → GitHub). Cuando exista el DOI, se escribe en el panel y aparece en la cita.
"""
from __future__ import annotations

import datetime as dt
import json
import logging

from . import __version__, config

log = logging.getLogger("vigivector.publicacion")


def _datos() -> dict:
    base = json.loads((config.RAIZ_PIPELINE / "publicacion_default.json").read_text())
    ruta = config.PROCESADOS / "publicacion.json"
    if ruta.exists():
        remoto = json.loads(ruta.read_text())
        base.update({k: v for k, v in remoto.items() if v not in (None, "", [])})
    base["autores"] = [a for a in base.get("autores", []) if a.get("apellidos") or a.get("nombres")]
    return base


def _yaml(s: str) -> str:
    return '"' + str(s).replace("\\", "\\\\").replace('"', '\\"') + '"'


def cita_texto(d: dict, version: str, anio: int) -> str:
    nombres = []
    for a in d["autores"]:
        iniciales = " ".join(f"{n[0]}." for n in a.get("nombres", "").split() if n)
        nombres.append(f"{a.get('apellidos', '')}, {iniciales}".strip(", "))
    autores = "; ".join(nombres)
    doi = f" https://doi.org/{d['doi']}" if d.get("doi") else f" {d.get('repositorio', '')}"
    return f"{autores} ({anio}). {d['titulo']} (versión {version}) [Software y datos].{doi}"


def ejecutar() -> None:
    d = _datos()
    hoy = dt.date.today()
    version_app = (config.RAIZ_REPO / "src" / "version.ts").read_text().split('"')[1]
    # CITATION.cff (formato Citation File Format 1.2.0)
    lineas = ["cff-version: 1.2.0", 'message: "Si usa VigiVector, cítelo con estos metadatos."',
              f"title: {_yaml(d['titulo'])}", f"version: {_yaml(version_app)}",
              f"date-released: {hoy.isoformat()}", f"license: {d['licencia_codigo']}",
              f"repository-code: {_yaml(d['repositorio'])}", f"url: {_yaml(d['url'])}",
              f"abstract: {_yaml(d['descripcion'])}", "keywords:"]
    lineas += [f"  - {_yaml(k)}" for k in d.get("palabras_clave", [])]
    if d.get("doi"):
        lineas.append(f"doi: {_yaml(d['doi'])}")
    lineas.append("authors:")
    for a in d["autores"]:
        lineas.append(f"  - family-names: {_yaml(a.get('apellidos', ''))}")
        lineas.append(f"    given-names: {_yaml(a.get('nombres', ''))}")
        if a.get("institucion"):
            lineas.append(f"    affiliation: {_yaml(a['institucion'])}")
        if a.get("orcid"):
            lineas.append(f"    orcid: {_yaml('https://orcid.org/' + a['orcid'].split('/')[-1])}")
    # Solo se reescribe si cambió algo además de la fecha (evita un commit diario)
    ruta_cff = config.RAIZ_REPO / "CITATION.cff"
    nuevo = "\n".join(lineas) + "\n"
    sin_fecha = lambda t: "\n".join(x for x in t.splitlines() if not x.startswith("date-released"))  # noqa: E731
    if not ruta_cff.exists() or sin_fecha(ruta_cff.read_text()) != sin_fecha(nuevo):
        ruta_cff.write_text(nuevo)
    else:
        hoy = dt.date.fromisoformat(next(x.split(": ")[1] for x in ruta_cff.read_text().splitlines()
                                         if x.startswith("date-released")))

    zenodo = {
        "title": d["titulo"],
        "description": d["descripcion"],
        "upload_type": "software",
        "license": d["licencia_codigo"].lower(),
        "keywords": d.get("palabras_clave", []),
        "creators": [{"name": f"{a.get('apellidos', '')}, {a.get('nombres', '')}",
                      **({"affiliation": a["institucion"]} if a.get("institucion") else {}),
                      **({"orcid": a["orcid"].split("/")[-1]} if a.get("orcid") else {})} for a in d["autores"]],
        "language": "spa",
        "notes": f"Datos publicados bajo {d['licencia_datos']}; código bajo {d['licencia_codigo']}. "
                 f"Pipeline {__version__}.",
    }
    (config.RAIZ_REPO / ".zenodo.json").write_text(json.dumps(zenodo, ensure_ascii=False, indent=2) + "\n")

    cita = {**{k: d[k] for k in ("titulo", "descripcion", "autores", "licencia_codigo", "licencia_datos",
                                 "doi", "repositorio", "url")},
            "version": version_app, "fecha": hoy.isoformat(), "cita": cita_texto(d, version_app, hoy.year)}
    destino = config.SALIDA_WEB / "cita.json"
    destino.write_text(json.dumps(cita, ensure_ascii=False))
    log.info("Publicación: %d autores, DOI %s", len(d["autores"]), d.get("doi") or "(pendiente)")
