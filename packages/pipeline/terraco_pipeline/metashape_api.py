"""Única porta para o Agisoft Metashape (regra 7: toda chamada à API passa por aqui).

Funções finas, sem lógica de negócio, para poder simular nos testes (``FakeMetashape``) e para o
``--dry-run`` do executor de etapas. A lógica das etapas fica em ``stages/``.

ASSINATURAS DA VERSÃO 2.3 (Metashape Professional 2.3.x) — tarefa T1.3
-----------------------------------------------------------------------
Em 30/11/2026 as 11 etapas rodaram num Metashape 2.3.2 (Windows) com um voo sintético de 28 fotos, cobrindo os itens
1–13 e a segunda forma do item 15; no mesmo dia rodaram também com as 102 fotos do piloto UFRR. Continuam sem execução
real: o item 14 e o estado de avaliação do item 2 (ver docs/PENDENCIAS.md).

 1. Metashape.Document().open(path) / .save(path) / .chunk / .addChunk() / .path
 2. Metashape.license / Metashape.app.activated   (estado da licença e dias de avaliação)
 3. chunk.addPhotos(filenames)                    (2.x: lista de caminhos)
 4. chunk.crs = Metashape.CoordinateSystem("EPSG::<n>") e CoordinateSystem.transform(...) para converter câmeras
 5. chunk.matchPhotos(downscale=, generic_preselection=, reference_preselection=, keypoint_limit=,
                      tiepoint_limit=, progress=)  + chunk.alignCameras(progress=)
 6. chunk.optimizeCameras(fit_f=, fit_cx=, fit_cy=, fit_k1=, fit_k2=, fit_k3=, fit_p1=, fit_p2=, ...)
 7. chunk.buildDepthMaps(downscale=, filter_mode=, progress=)
 8. chunk.buildPointCloud(point_confidence=, progress=)            (2.x; era buildDenseCloud na 1.x)
 9. chunk.point_cloud.classifyGroundPoints(max_angle=, max_distance=, max_terrain_slope=?, cell_size=)
    (o parâmetro de declividade só existe em algumas versões: confirmar o nome)
10. chunk.buildDem(source_data=, interpolation=, classes=, resolution=, progress=)
    e COMO obter a chave do MDE criado (chunk.elevation / chunk.elevations / elevation key): a especificação
    manda guardar as chaves do MDT e do MDS em job.metrics
11. chunk.buildOrthomosaic(surface_data=, blending_mode=, fill_holes=, refine_seams=, resolution=, progress=)
12. chunk.exportRaster(path=, source_data=, resolution=, nodata_value=, save_alpha=, image_compression=,
                       raster_transform=, save_world=, progress=)
13. chunk.raster_transform (formula, palette, calibrateRange) para o VARI = (B2 - B1) / (B2 + B1 - B3)
14. chunk.importShapes(path=, replace=)
15. Executar o módulo de etapa: pelo módulo Python do Metashape num processo separado E por
    `metashape.exe -r run_stage.py --job job.json` (no Windows sem `-platform offscreen`, que não existe lá)
16. numpy, scipy, scikit-image etc.: vêm do ambiente do agente por TERRACO_SITE_PACKAGES (mesma versão de Python).
"""
from __future__ import annotations

import json
import math
import os
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

import numpy as np

Progress = Callable[[float, str], None]


def _noop(percent: float, message: str = "") -> None:
    return None


class MetashapeError(Exception):
    """Erro vindo do Metashape (ou da simulação)."""


@dataclass
class LicenseInfo:
    status: str  # 'active' | 'trial' | 'demo' | 'missing'
    trial_days_left: int | None = None


class MetashapeAPI(ABC):
    """Operações de que o pipeline precisa. Cada uma é uma chamada fina."""

    # --- ambiente -------------------------------------------------------------------------
    @abstractmethod
    def version(self) -> str: ...

    @abstractmethod
    def license(self) -> LicenseInfo: ...

    # --- projeto --------------------------------------------------------------------------
    @abstractmethod
    def open_project(self, psx: Path, create: bool = False) -> None: ...

    @abstractmethod
    def save(self) -> None: ...

    @abstractmethod
    def is_saved(self) -> bool: ...

    @abstractmethod
    def reset_project(self, psx: Path) -> None:
        """Apaga o .psx e a pasta .files para recomeçar o alinhamento do zero (nova tentativa sem duplicar fotos)."""

    # --- fotos e alinhamento -------------------------------------------------------------------
    @abstractmethod
    def add_photos(self, paths: list[str]) -> int: ...

    @abstractmethod
    def convert_coordinates(self, epsg_from: int, epsg_to: int) -> None: ...

    @abstractmethod
    def match_and_align(self, *, precisao: str, preselecao_generica: bool, preselecao_referencia: str | bool,
                        pontos_chave: int, pontos_ligacao: int, progress: Progress = _noop) -> dict[str, int]: ...

    @abstractmethod
    def optimize_cameras(self, ajustar: list[str]) -> None: ...

    @abstractmethod
    def control_point_count(self) -> int: ...

    # --- nuvem e terreno ----------------------------------------------------------------------
    @abstractmethod
    def build_point_cloud(self, *, qualidade: str, filtragem: str, calcular_confianca: bool, progress: Progress = _noop) -> dict[str, int]: ...

    @abstractmethod
    def classify_ground(self, *, max_angle_graus: float, max_distance_m: float, max_slope_graus: float, cell_size_m: float, progress: Progress = _noop) -> None: ...

    @abstractmethod
    def build_dem(self, *, classes: list[str] | None, interpolacao: str, resolucao_m: float | str, progress: Progress = _noop) -> int:
        """Gera o MDE e devolve a chave dele. ``classes=['ground']`` = MDT; ``None`` = todas as classes (MDS)."""

    # --- ortomosaico e índice ------------------------------------------------------------------
    @abstractmethod
    def build_orthomosaic(self, *, surface_key: int | None, modo: str, refinar_costura: bool, preencher_buracos: bool, pixel_m: float | str, progress: Progress = _noop) -> None: ...

    @abstractmethod
    def export_raster(self, path: Path, *, source: str, key: int | None = None, resolution_m: float | None = None,
                      compressao: str = "LZW", tiled: bool = True, overviews: bool = True, alfa: bool = True,
                      nodata: float | None = None, progress: Progress = _noop) -> None:
        """Exporta GeoTIFF. ``source``: 'dem' (com ``key``) ou 'orthomosaic'."""

    @abstractmethod
    def export_vegetation_index(self, path_color: Path, path_values: Path, *, formula: str, faixa: tuple[float, float], progress: Progress = _noop) -> None: ...

    @abstractmethod
    def export_tiles(self, path: Path, progress: Progress = _noop) -> None:
        """Ortomosaico em blocos (MBTiles com WebP, Web Mercator) até a resolução original: o mapa amplia sem borrar."""
        ...

    def export_preview(self, path: Path, max_side_px: int = 2048) -> list[tuple[float, float]] | None:
        """Grava a prévia (WebP) e devolve os cantos (lon, lat) em graus: topo-esquerdo, topo-direito, base-direita, base-esquerda."""

    @abstractmethod
    def import_shapes(self, path: Path) -> None: ...


# ==========================================================================================
# Metashape real
# ==========================================================================================
_PRECISAO_DOWNSCALE = {"altissima": 0, "alta": 1, "media": 2, "baixa": 4, "baixissima": 8}  # A CONFIRMAR 2.3 (item 5)
_QUALIDADE_DOWNSCALE = {"ultra": 1, "alta": 2, "media": 4, "baixa": 8}  # A CONFIRMAR 2.3 (item 7)
VARI_RAMP = [(140, 81, 10), (216, 179, 101), (245, 240, 220), (145, 207, 96), (26, 152, 80)]  # tokens.json: vari_ramp


class RealMetashape(MetashapeAPI):
    """Implementação sobre o módulo ``Metashape``. O que já foi executado está na lista no topo (T1.3)."""

    def __init__(self) -> None:
        try:
            import Metashape  # type: ignore
        except ImportError as e:  # pragma: no cover - só dentro do Metashape
            raise MetashapeError("Módulo Metashape não encontrado. Rode pelo Metashape (metashape.exe -r) ou pelo Python dele.") from e
        self.M = Metashape
        self.doc = Metashape.Document()
        self._psx: Path | None = None

    # util
    @property
    def chunk(self):
        chunk = self.doc.chunk
        if chunk is None:
            raise MetashapeError("O projeto não tem chunk. Rode a etapa de alinhamento primeiro.")
        return chunk

    def _cb(self, progress: Progress, lo: float = 0.0, hi: float = 100.0):
        """Cada chamada do Metashape conta de 0 a 100; ``lo``–``hi`` é a parte da barra que cabe a ela."""
        return lambda p: progress(lo + (hi - lo) * float(p) / 100.0, "")

    def version(self) -> str:
        return str(self.M.app.version)

    def license(self) -> LicenseInfo:
        # A CONFIRMAR 2.3 (item 2): app.activated indica licença ativa; o modo trial não tem API pública conhecida.
        return LicenseInfo("active" if self.M.app.activated else "demo")

    def open_project(self, psx: Path, create: bool = False) -> None:
        self._psx = Path(psx)
        if self._psx.exists():
            self.doc.open(str(self._psx), read_only=False)  # A CONFIRMAR 2.3 (item 1)
        else:
            if not create:
                raise MetashapeError(f"Projeto não encontrado: {psx}")
            self._psx.parent.mkdir(parents=True, exist_ok=True)
            self.doc.addChunk()
            self.doc.save(str(self._psx))

    def save(self) -> None:
        self.doc.save()

    def is_saved(self) -> bool:
        return bool(self._psx and self._psx.exists())

    def reset_project(self, psx: Path) -> None:
        import shutil

        psx = Path(psx)
        psx.unlink(missing_ok=True)
        shutil.rmtree(psx.with_suffix(".files"), ignore_errors=True)
        self.doc = self.M.Document()

    def add_photos(self, paths: list[str]) -> int:
        self.chunk.addPhotos(paths)  # A CONFIRMAR 2.3 (item 3)
        return len(self.chunk.cameras)

    def convert_coordinates(self, epsg_from: int, epsg_to: int) -> None:
        M, chunk = self.M, self.chunk
        src, dst = M.CoordinateSystem(f"EPSG::{epsg_from}"), M.CoordinateSystem(f"EPSG::{epsg_to}")  # A CONFIRMAR 2.3 (item 4)
        for cam in chunk.cameras:
            if cam.reference.location is not None:
                cam.reference.location = M.CoordinateSystem.transform(cam.reference.location, src, dst)
        for marker in chunk.markers:
            if marker.reference.location is not None:
                marker.reference.location = M.CoordinateSystem.transform(marker.reference.location, src, dst)
        chunk.crs = dst

    def match_and_align(self, *, precisao, preselecao_generica, preselecao_referencia, pontos_chave, pontos_ligacao, progress=_noop):
        chunk, M = self.chunk, self.M
        kw: dict[str, Any] = dict(
            downscale=_PRECISAO_DOWNSCALE[precisao], generic_preselection=bool(preselecao_generica),
            reference_preselection=bool(preselecao_referencia), keypoint_limit=pontos_chave, tiepoint_limit=pontos_ligacao,
            progress=self._cb(progress, 0, 60),
        )
        if preselecao_referencia == "origem":  # preseleção por posição das câmeras (origem = fonte)
            kw["reference_preselection_mode"] = M.ReferencePreselectionSource  # A CONFIRMAR 2.3 (item 5)
        chunk.matchPhotos(**kw)
        chunk.alignCameras(progress=self._cb(progress, 60, 100))
        total = len(chunk.cameras)
        aligned = sum(1 for c in chunk.cameras if c.transform is not None)
        return {"aligned": aligned, "total": total}

    def optimize_cameras(self, ajustar):
        flags = {f"fit_{k}": (k in ajustar) for k in ("f", "cx", "cy", "k1", "k2", "k3", "k4", "p1", "p2", "b1", "b2")}
        self.chunk.optimizeCameras(**flags)  # A CONFIRMAR 2.3 (item 6)

    def control_point_count(self) -> int:
        return sum(1 for m in self.chunk.markers if m.reference.location is not None)

    def build_point_cloud(self, *, qualidade, filtragem, calcular_confianca, progress=_noop):
        chunk, M = self.chunk, self.M
        filtros = {"sem": M.NoFiltering, "leve": M.MildFiltering, "moderada": M.ModerateFiltering, "agressiva": M.AggressiveFiltering}
        chunk.buildDepthMaps(downscale=_QUALIDADE_DOWNSCALE[qualidade], filter_mode=filtros[filtragem], progress=self._cb(progress, 0, 60))  # item 7
        chunk.buildPointCloud(point_confidence=bool(calcular_confianca), progress=self._cb(progress, 60, 100))  # item 8
        return {"points": int(chunk.point_cloud.point_count)}

    def classify_ground(self, *, max_angle_graus, max_distance_m, max_slope_graus, cell_size_m, progress=_noop):
        self.chunk.point_cloud.classifyGroundPoints(
            max_angle=max_angle_graus, max_distance=max_distance_m, max_terrain_slope=max_slope_graus, cell_size=cell_size_m,
            progress=self._cb(progress),
        )

    def build_dem(self, *, classes, interpolacao, resolucao_m, progress=_noop):
        M, chunk = self.M, self.chunk
        interp = {"ativada": M.EnabledInterpolation, "extrapolada": M.Extrapolated, "desativada": M.DisabledInterpolation}[interpolacao]
        kw: dict[str, Any] = dict(source_data=M.PointCloudData, interpolation=interp, progress=self._cb(progress))
        if classes:
            kw["classes"] = [M.PointClass.Ground if c == "ground" else c for c in classes]
        if resolucao_m != "auto":
            kw["resolution"] = float(resolucao_m)
        before = {e.key for e in chunk.elevations}
        chunk.buildDem(**kw)  # cria um MDE novo, sem substituir o anterior (replace_asset=False)
        new = [e for e in chunk.elevations if e.key not in before]
        if not new:
            raise MetashapeError("O Metashape não criou o modelo de elevação.")
        chunk.elevation = new[-1]
        return int(new[-1].key)

    def build_orthomosaic(self, *, surface_key, modo, refinar_costura, preencher_buracos, pixel_m, progress=_noop):
        M, chunk = self.M, self.chunk
        kw: dict[str, Any] = dict(
            surface_data=M.ElevationData, blending_mode=M.MosaicBlending if modo == "mosaico" else M.AverageBlending,
            fill_holes=bool(preencher_buracos), refine_seamlines=bool(refinar_costura), progress=self._cb(progress),
        )
        if pixel_m != "auto":
            kw["resolution"] = float(pixel_m)
        if surface_key is not None:
            chunk.elevation = self._elevation(surface_key)  # o ortomosaico usa o MDE ativo
        chunk.buildOrthomosaic(**kw)

    def _elevation(self, key: int):
        for e in self.chunk.elevations:
            if e.key == key:
                return e
        raise MetashapeError(f"MDE {key} não existe neste projeto.")

    def export_raster(self, path, *, source, key=None, resolution_m=None, compressao="LZW", tiled=True, overviews=True, alfa=True, nodata=None, progress=_noop):
        M, chunk = self.M, self.chunk
        comp = M.ImageCompression()
        comp.tiff_compression = {"LZW": M.ImageCompression.TiffCompressionLZW}[compressao]
        comp.tiff_tiled, comp.tiff_overviews = bool(tiled), bool(overviews)
        kw: dict[str, Any] = dict(
            path=str(path), source_data=M.ElevationData if source == "dem" else M.OrthomosaicData,
            image_compression=comp, save_alpha=bool(alfa), save_world=False, progress=self._cb(progress),
        )
        if nodata is not None:
            kw["nodata_value"] = nodata
        if resolution_m:
            kw["resolution"] = float(resolution_m)
        if source == "dem" and key is not None:
            kw["asset"] = self._elevation(key).key  # sem isto sairia o MDE ativo (o MDS, depois da etapa dsm)
        chunk.exportRaster(**kw)

    def export_vegetation_index(self, path_color, path_values, *, formula, faixa, progress=_noop):
        M, chunk = self.M, self.chunk
        rt = chunk.raster_transform
        lo, hi = float(faixa[0]), float(faixa[1])
        rt.formula = [formula.replace(" ", "")]  # lista: uma string seria lida letra por letra
        rt.range = (lo, hi)
        # As chaves da paleta são a posição dentro da faixa (0 a 1), não o valor do índice.
        rt.palette = {i / (len(VARI_RAMP) - 1): color for i, color in enumerate(VARI_RAMP)}
        rt.enabled = True
        try:
            exports = ((path_color, M.RasterTransformPalette, 0, 50), (path_values, M.RasterTransformValue, 50, 100))
            for path, mode, a, b in exports:
                chunk.exportRaster(path=str(path), source_data=M.OrthomosaicData, raster_transform=mode, progress=self._cb(progress, a, b))
        finally:
            rt.enabled = False

    def export_tiles(self, path, progress=_noop):
        M, chunk = self.M, self.chunk
        ortho = chunk.orthomosaic
        if ortho is None:
            raise MetashapeError("Não há ortomosaico para gerar o mapa.")
        middle = M.Vector([(ortho.left + ortho.right) / 2, (ortho.top + ortho.bottom) / 2, 0.0])
        lat = M.CoordinateSystem.transform(middle, ortho.crs, M.CoordinateSystem("EPSG::4326")).y
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.stem + "_tmp.mbtiles")
        tmp.unlink(missing_ok=True)
        chunk.exportRaster(
            path=str(tmp), format=M.RasterFormatMBTiles, image_format=M.ImageFormatWebP, source_data=M.OrthomosaicData,
            save_alpha=True, white_background=False, tile_width=256, tile_height=256,
            max_zoom_level=tile_zoom(ortho.resolution, lat), progress=self._cb(progress),
        )
        os.replace(tmp, path)

    def export_preview(self, path, max_side_px=2048):
        from PIL import Image

        M, chunk = self.M, self.chunk
        ortho = chunk.orthomosaic
        if ortho is None:
            raise MetashapeError("Não há ortomosaico para gerar a prévia.")
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.stem + "_tmp.png")
        world = tmp.with_suffix(".pgw")  # georreferência exata do PNG: tamanho do pixel e centro do 1º pixel
        side = max(ortho.right - ortho.left, ortho.top - ortho.bottom)
        resolution = max(side / max_side_px, ortho.resolution)
        chunk.exportRaster(path=str(tmp), source_data=M.OrthomosaicData, resolution=resolution, save_alpha=True, save_world=True)
        try:
            Image.MAX_IMAGE_PIXELS = None  # arquivo nosso; o arredondamento pode passar um pouco do lado pedido
            with Image.open(tmp) as im:
                im.thumbnail((max_side_px, max_side_px))
                im.save(path, "WEBP", quality=70)
            with Image.open(tmp) as full:
                w, h = full.size
            a, d, b, e, c, f = (float(v) for v in world.read_text().split())
        finally:
            for extra in (tmp, world, tmp.with_suffix(".prj")):
                extra.unlink(missing_ok=True)
        wgs84 = M.CoordinateSystem("EPSG::4326")
        corners = []
        for col, row in ((-0.5, -0.5), (w - 0.5, -0.5), (w - 0.5, h - 0.5), (-0.5, h - 0.5)):
            p = M.CoordinateSystem.transform(M.Vector([a * col + b * row + c, d * col + e * row + f, 0.0]), ortho.crs, wgs84)
            corners.append((float(p.x), float(p.y)))
        return corners

    def import_shapes(self, path):
        self.chunk.importShapes(path=str(path), replace=False)  # A CONFIRMAR 2.3 (item 14)


def tile_zoom(resolution_m: float, lat: float) -> int:
    """Nível de zoom (blocos de 256 px) com pixel mais próximo do ortomosaico; acima disso só se repete informação."""
    zoom = round(math.log2(156543.03392 * math.cos(math.radians(lat)) / resolution_m))
    return max(14, min(24, zoom))


# ==========================================================================================
# Simulação (testes e --dry-run)
# ==========================================================================================
class FakeMetashape(MetashapeAPI):
    """Metashape de mentira, com as mesmas regras que importam: precisa estar salvo para gerar MDE e
    ortomosaico, modo demonstração não salva nem exporta, e o estado persiste entre processos (``.psx.fake.json``).

    Os rasters exportados são reais (GeoTIFF sintético) para a limpeza de curvas rodar de verdade no dry-run.

    ``options`` (job.options["fake"]): ``license`` ('active'|'trial'|'demo'|'missing'), ``trial_days``,
    ``not_aligned`` (fotos que não alinham), ``gcp`` (pontos de controle), ``delay_s`` (tempo simulado por chamada),
    ``dem_extent_m``, ``fail_on`` (nome do método que lança erro).
    """

    def __init__(self, options: dict | None = None):
        self.options = dict(options or {})
        self.calls: list[tuple[str, dict]] = []
        self._psx: Path | None = None
        self._m: dict[str, Any] = {}
        self._saved = False

    # util
    def _call(self, name: str, **kw) -> None:
        self.calls.append((name, kw))
        if self.options.get("fail_on") == name:
            raise MetashapeError(f"Falha simulada em {name}.")
        delay = float(self.options.get("delay_s", 0))
        if delay:
            time.sleep(delay)

    def _ticks(self, progress: Progress, label: str, n: int = 4) -> None:
        for i in range(1, n + 1):
            progress(100.0 * i / n, label)

    def _require_license(self) -> None:
        if self.license().status in ("demo", "missing"):
            raise MetashapeError("LICENSE_DEMO")

    def _require_saved(self, what: str) -> None:
        if not self._saved:
            raise MetashapeError(f"O Metashape exige o projeto salvo para gerar {what}.")

    def version(self) -> str:
        return "2.3.2-fake"

    def license(self) -> LicenseInfo:
        st = self.options.get("license", "active")
        return LicenseInfo(st, int(self.options.get("trial_days", 30)) if st == "trial" else None)

    # --- projeto ----------------------------------------------------------------------------
    @property
    def _side(self) -> Path:
        assert self._psx is not None
        return self._psx.with_suffix(".fake.json")

    def open_project(self, psx: Path, create: bool = False) -> None:
        self._call("open_project", psx=str(psx), create=create)
        self._psx = Path(psx)
        if self._psx.exists() and self._side.exists():
            self._m = json.loads(self._side.read_text(encoding="utf-8"))
            self._saved = True
        elif create or not self._psx.exists():
            if not create:
                raise MetashapeError(f"Projeto não encontrado: {psx}")
            self._m = {"photos": [], "crs": 4326, "aligned": 0, "optimized": False, "points": 0, "ground": False,
                       "elevations": {}, "next_key": 1, "ortho": None}
            self._saved = False

    def save(self) -> None:
        self._call("save")
        if self.license().status in ("demo", "missing"):
            raise MetashapeError("LICENSE_DEMO")
        assert self._psx is not None
        self._psx.parent.mkdir(parents=True, exist_ok=True)
        self._psx.write_text("fake-psx\n", encoding="utf-8")
        self._side.write_text(json.dumps(self._m), encoding="utf-8")
        self._saved = True

    def is_saved(self) -> bool:
        return self._saved

    def reset_project(self, psx: Path) -> None:
        self._call("reset_project", psx=str(psx))
        psx = Path(psx)
        psx.unlink(missing_ok=True)
        psx.with_suffix(".fake.json").unlink(missing_ok=True)
        self._saved = False

    # --- alinhamento --------------------------------------------------------------------------
    def add_photos(self, paths: list[str]) -> int:
        self._call("add_photos", n=len(paths))
        self._m["photos"] = list(paths)
        return len(paths)

    def convert_coordinates(self, epsg_from: int, epsg_to: int) -> None:
        self._call("convert_coordinates", epsg_from=epsg_from, epsg_to=epsg_to)
        self._m["crs"] = epsg_to

    def match_and_align(self, *, precisao, preselecao_generica, preselecao_referencia, pontos_chave, pontos_ligacao, progress=_noop):
        self._call("match_and_align", precisao=precisao, pontos_chave=pontos_chave, pontos_ligacao=pontos_ligacao)
        total = len(self._m["photos"])
        self._ticks(progress, "Alinhando fotos")
        aligned = max(0, total - int(self.options.get("not_aligned", 0)))
        self._m["aligned"] = aligned
        return {"aligned": aligned, "total": total}

    def optimize_cameras(self, ajustar: list[str]) -> None:
        self._call("optimize_cameras", ajustar=list(ajustar))
        self._m["optimized"] = True

    def control_point_count(self) -> int:
        return int(self.options.get("gcp", 0))

    # --- terreno ------------------------------------------------------------------------------
    def build_point_cloud(self, *, qualidade, filtragem, calcular_confianca, progress=_noop):
        self._call("build_point_cloud", qualidade=qualidade, filtragem=filtragem)
        self._ticks(progress, "Nuvem densa")
        self._m["points"] = 48_000_000
        return {"points": self._m["points"]}

    def classify_ground(self, *, max_angle_graus, max_distance_m, max_slope_graus, cell_size_m, progress=_noop):
        self._call("classify_ground", max_angle_graus=max_angle_graus, max_distance_m=max_distance_m, cell_size_m=cell_size_m)
        self._ticks(progress, "Classificando solo", 2)
        self._m["ground"] = True

    def build_dem(self, *, classes, interpolacao, resolucao_m, progress=_noop):
        self._call("build_dem", classes=classes, interpolacao=interpolacao, resolucao_m=resolucao_m)
        self._require_license()
        self._require_saved("MDE")
        if classes and not self._m["ground"]:
            raise MetashapeError("Não há pontos classificados como solo. Rode a classificação de solo antes.")
        key = self._m["next_key"]
        self._m["next_key"] = key + 1
        self._m["elevations"][str(key)] = {"classes": classes, "res": resolucao_m, "interp": interpolacao}
        self._ticks(progress, "MDE", 2)
        return key

    def build_orthomosaic(self, *, surface_key, modo, refinar_costura, preencher_buracos, pixel_m, progress=_noop):
        self._call("build_orthomosaic", surface_key=surface_key, modo=modo, pixel_m=pixel_m)
        self._require_license()
        self._require_saved("ortomosaico")
        if surface_key is None or str(surface_key) not in self._m["elevations"]:
            raise MetashapeError("O ortomosaico precisa de um MDE como superfície (MDS).")
        self._m["ortho"] = {"surface": surface_key}
        self._ticks(progress, "Ortomosaico")

    # --- exportações (rasters sintéticos reais) -----------------------------------------------------------
    def _georef(self) -> tuple[float, float]:
        from . import crs as _crs

        lat, lon = 2.869, -60.71
        epsg = self._m.get("crs") or 31974
        try:
            zone, north = _crs.zone_from_epsg(epsg)
            e, n, _, _ = _crs.wgs84_to_utm(lat, lon, zone)
        except Exception:  # EPSG ainda 4326: usa a UFRR em UTM 20N
            e, n, _, _ = _crs.wgs84_to_utm(lat, lon)
        return e, n

    def export_raster(self, path, *, source, key=None, resolution_m=None, compressao="LZW", tiled=True, overviews=True, alfa=True, nodata=None, progress=_noop):
        self._call("export_raster", path=str(path), source=source, key=key)
        self._require_license()
        from .dev.terrain_factory import make_cone, write_geotiff, write_rgb_geotiff

        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        e, n = self._georef()
        extent = float(self.options.get("dem_extent_m", 180.0))
        if source == "dem":
            if key is None or str(key) not in self._m["elevations"]:
                raise MetashapeError(f"MDE {key} não existe neste projeto.")
            px = max(float(resolution_m or self._m["elevations"][str(key)]["res"] if self._m["elevations"][str(key)]["res"] != "auto" else 0.5), 0.25)
            nn = int(extent / px)
            is_dtm = bool(self._m["elevations"][str(key)]["classes"])
            # MDT: solo com pequenas imperfeições (que a limpeza M2 corrige); MDS: mesma base + vegetação/prédios.
            ptos = [(0.3 * nn, 0.3 * nn, 3.0, 2.5), (0.7 * nn, 0.4 * nn, 4.0, 3.0)]
            veg = [(y, x, 5.0, 6.0) for y in np.linspace(0.15 * nn, 0.85 * nn, 4) for x in np.linspace(0.15 * nn, 0.85 * nn, 4)]
            z = make_cone(n=nn, px=px, noise=0.02, calombos=ptos if is_dtm else ptos + veg)
            write_geotiff(path, z, x0=e - extent / 2, y0=n + extent / 2, px=px, nodata=nodata if nodata is not None else -32767.0)
        else:
            nn = 256
            px = extent / nn
            yy, xx = np.mgrid[0:nn, 0:nn]
            rgb = np.stack([(xx * 255 // nn), (yy * 255 // nn), np.full_like(xx, 120)], axis=-1).astype(np.uint8)
            write_rgb_geotiff(path, rgb, e - extent / 2, n + extent / 2, px)
        self._ticks(progress, "Exportando", 2)

    def export_vegetation_index(self, path_color, path_values, *, formula, faixa, progress=_noop):
        self._call("export_vegetation_index", formula=formula)
        self._require_license()
        from .dev.terrain_factory import write_geotiff, write_rgb_geotiff

        e, n = self._georef()
        extent, nn = float(self.options.get("dem_extent_m", 180.0)), 128
        px = extent / nn
        yy, xx = np.mgrid[0:nn, 0:nn]
        vals = faixa[0] + (faixa[1] - faixa[0]) * (0.5 + 0.5 * np.sin(xx / 17.0) * np.cos(yy / 23.0))
        write_geotiff(path_values, vals, x0=e - extent / 2, y0=n + extent / 2, px=px)
        step = np.clip(((vals - faixa[0]) / (faixa[1] - faixa[0]) * 5).astype(int), 0, 4)
        ramp = np.array(VARI_RAMP, dtype=np.uint8)
        write_rgb_geotiff(path_color, ramp[step], e - extent / 2, n + extent / 2, px)
        self._ticks(progress, "Índice de vegetação", 2)

    def export_tiles(self, path, progress=_noop):
        self._call("export_tiles", path=str(path))
        import io
        import sqlite3

        from PIL import Image

        from . import crs as _crs

        e, n = self._georef()
        h = float(self.options.get("dem_extent_m", 180.0)) / 2
        zone, north = _crs.zone_from_epsg(self._m.get("crs") if self._m.get("crs") in range(31971, 31986) else 31974)
        (s_lat, w_lon), (n_lat, e_lon) = _crs.utm_to_wgs84(e - h, n - h, zone, north), _crs.utm_to_wgs84(e + h, n + h, zone, north)
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.unlink(missing_ok=True)
        db = sqlite3.connect(path)
        db.execute("CREATE TABLE metadata (name TEXT, value TEXT)")
        db.execute("CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)")
        db.executemany("INSERT INTO metadata VALUES (?,?)", [("format", "webp"), ("bounds", f"{w_lon},{s_lat},{e_lon},{n_lat}")])
        for z in (16, 17, 18):
            size = 2 ** z
            column = lambda lon: int((lon + 180) / 360 * size)
            row = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * size)
            for x in range(column(w_lon), column(e_lon) + 1):
                for y in range(row(n_lat), row(s_lat) + 1):
                    data = io.BytesIO()
                    Image.new("RGB", (256, 256), ((x * 40) % 256, (y * 40) % 256, 120)).save(data, "WEBP")
                    db.execute("INSERT INTO tiles VALUES (?,?,?,?)", (z, x, size - 1 - y, data.getvalue()))
        db.commit()
        db.close()
        self._ticks(progress, "Mapa em alta resolução", 2)

    def export_preview(self, path, max_side_px=2048):
        self._call("export_preview", path=str(path))
        from PIL import Image

        nn = min(512, max_side_px)
        yy, xx = np.mgrid[0:nn, 0:nn]
        rgb = np.stack([(xx * 255 // nn), (yy * 255 // nn), np.full_like(xx, 120)], axis=-1).astype(np.uint8)
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(rgb).save(path, "WEBP", quality=70)
        from . import crs as _crs

        e, n = self._georef()
        h = float(self.options.get("dem_extent_m", 180.0)) / 2
        zone, north = _crs.zone_from_epsg(self._m.get("crs") if self._m.get("crs") in range(31971, 31986) else 31974)
        corners = [(e - h, n + h), (e + h, n + h), (e + h, n - h), (e - h, n - h)]
        return [(lon, lat) for lat, lon in (_crs.utm_to_wgs84(x, y, zone, north) for x, y in corners)]

    def import_shapes(self, path: Path) -> None:
        self._call("import_shapes", path=str(path))
