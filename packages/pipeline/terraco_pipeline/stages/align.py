"""Etapa 1 — align: cria/abre o .psx, adiciona as fotos, converte coordenadas e alinha."""
from __future__ import annotations

from .. import crs
from ..jobspec import StageError
from ..photo_check.checks import list_photos
from ..photo_check.exif import read_photo_info
from .base import StageContext


def resolve_epsg(ctx: StageContext, paths: list[str]) -> int:
    """EPSG do job > EPSG da checagem das fotos > calculado agora pela posição das fotos."""
    epsg = ctx.job.crs_epsg or ctx.state.crs_epsg
    if epsg:
        return epsg
    pos = []
    for p in paths:
        info = read_photo_info(p)
        if info.has_gps:
            pos.append((info.lat, info.lon))
    try:
        return crs.epsg_from_positions(pos)
    except (ValueError, crs.UnsupportedZoneError) as e:
        raise StageError(f"Não foi possível definir o sistema de coordenadas: {e}") from e


def run(ctx: StageContext) -> None:
    ctx.need("precisao", "preselecao_generica", "preselecao_referencia", "pontos_chave", "pontos_ligacao")
    api = ctx.api_
    all_photos = [str(p) for p in list_photos(ctx.job.paths.photos_dir)]
    if not all_photos:
        raise StageError(f"Nenhuma foto JPG encontrada em {ctx.job.paths.photos_dir}.")
    ignored = set(ctx.state.ignored_photos) | set(ctx.job.options.get("ignore_photos", []))
    no_gps = set(ctx.state.no_gps_photos)
    paths = [p for p in all_photos if p.rsplit("/", 1)[-1].rsplit("\\", 1)[-1] not in ignored | no_gps]
    if not paths:
        raise StageError("Todas as fotos ficaram de fora (sem GPS ou ignoradas).")
    ctx.progress(3, "Criando o projeto")
    if ctx.job.psx_path.exists():  # nova tentativa (a anterior parou no meio): recomeça sem duplicar fotos
        api.reset_project(ctx.job.psx_path)
    api.open_project(ctx.job.psx_path, create=True)
    api.add_photos(paths)
    epsg = resolve_epsg(ctx, paths)
    ctx.state.crs_epsg = epsg
    ctx.progress(8, f"Convertendo coordenadas para EPSG:{epsg}")
    api.convert_coordinates(4326, epsg)  # câmeras e marcadores, ANTES do alinhamento
    r = api.match_and_align(
        precisao=ctx.params["precisao"], preselecao_generica=ctx.params["preselecao_generica"],
        preselecao_referencia=ctx.params["preselecao_referencia"], pontos_chave=ctx.params["pontos_chave"],
        pontos_ligacao=ctx.params["pontos_ligacao"], progress=ctx.sub_progress(10, 95),
    )
    if r["aligned"] == 0:
        raise StageError("Nenhuma foto alinhou. Confira a sobreposição e o foco das fotos.")
    ctx.metrics.update(
        crs_epsg=epsg, total=r["total"], aligned=r["aligned"], aligned_pct=round(100 * r["aligned"] / r["total"], 1),
        excluded_no_gps=len(no_gps), excluded_ignored=len(ignored), gcp_count=api.control_point_count(),
    )
