"""Padrão de arquivos de entrega: <PROJETO>_<produto>.<ext> na pasta saida/."""
from __future__ import annotations

import re
import unicodedata

# produto -> (sufixo, tipo em outputs.type)
PRODUCTS = {
    "orthomosaic": ("_ortomosaico.tif", "orthomosaic_tif"),
    "dtm": ("_MDT.tif", "dtm_tif"),
    "dsm": ("_MDS.tif", "dsm_tif"),
    "vari_color": ("_VARI_cores.tif", "vari_color_tif"),
    "vari_values": ("_VARI_valores.tif", "vari_values_tif"),
    "contours_base": ("_curvas", None),  # .shp/.dxf/.geojson e _comparacao.png gerados pelo módulo de curvas
    "contours_shp_zip": ("_curvas_shp.zip", "contours_shp"),  # .shp + .shx + .dbf + .prj juntos
    "report": ("_relatorio.pdf", "report_pdf"),
    "preview": ("_previa.webp", "preview_png"),
    "map": ("_mapa.mbtiles", "map_tiles"),  # blocos em alta resolução; ficam na máquina do operador
}
OUTPUT_TYPES = (
    "orthomosaic_tif", "dtm_tif", "dsm_tif", "vari_color_tif", "vari_values_tif", "contours_shp",
    "contours_dxf", "contours_geojson", "report_pdf", "preview_png", "preview_tiles", "map_tiles", "comparison_png", "project_psx",
)


def safe_project_name(name: str) -> str:
    """Nome de projeto seguro para arquivo: sem acentos, espaços viram '_'."""
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"[^A-Za-z0-9._-]+", "_", s).strip("._-")
    return s or "projeto"


def output_name(project_name: str, product: str) -> str:
    return safe_project_name(project_name) + PRODUCTS[product][0]
