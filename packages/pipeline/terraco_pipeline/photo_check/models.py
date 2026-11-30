"""Modelos de saída da checagem das fotos (pydantic)."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from ..alerts import Alert

CheckStatus = Literal["ok", "review", "info"]  # pílulas da tela A4: OK / Conferir / Info


class PhotoInfo(BaseModel):
    path: str
    name: str
    lat: float | None = None
    lon: float | None = None
    gps_altitude_m: float | None = None
    rel_altitude_m: float | None = None  # XMP DJI (RelativeAltitude)
    taken_at: datetime | None = None
    camera_make: str | None = None
    camera_model: str | None = None
    focal_mm: float | None = None
    focal_35mm: float | None = None
    width_px: int | None = None
    height_px: int | None = None
    sharpness: float | None = None  # variância do Laplaciano (imagem reduzida a 1.000 px)
    blurry: bool = False
    thumbnail: str | None = None

    @property
    def has_gps(self) -> bool:
        return self.lat is not None and self.lon is not None


class CheckItem(BaseModel):
    key: Literal["gps", "altitude", "blur", "overlap", "edge", "camera", "gsd"]
    label: str
    status: CheckStatus
    value: str
    detail: str = ""


class PhotoCheckLimits(BaseModel):
    """Limites padrão da tabela "Checagem das fotos"."""

    gps_min_pct: float = 100.0
    altitude_variation_max_pct: float = 15.0
    blur_ratio_of_median: float = 0.40
    overlap_frontal_min_pct: float = 70.0
    overlap_lateral_min_pct: float = 60.0
    edge_weak_max_pct: float = 10.0
    edge_min_photos: int = 3
    line_gap_factor: float = 0.15  # separa linhas de voo: salto lateral > fator × pegada lateral


class PhotoCheckResult(BaseModel):
    n_photos: int
    n_with_gps: int
    checks: list[CheckItem]
    alerts: list[Alert]
    metrics: dict[str, Any] = Field(default_factory=dict)
    photos: list[PhotoInfo]
    center_lat: float | None = None
    center_lon: float | None = None
    suggested_epsg: int | None = None
    flight_height_m: float | None = None
    gsd_cm: float | None = None

    def check(self, key: str) -> CheckItem:
        return next(c for c in self.checks if c.key == key)

    @property
    def has_danger(self) -> bool:
        return any(a.severity == "danger" for a in self.alerts)
