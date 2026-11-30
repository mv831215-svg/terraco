"""Checagens de fim de etapa: transformam as métricas da etapa em alertas (só códigos da tabela fixa).

O agente chama isto ao fim de cada etapa e envia os alertas ao painel (POST /jobs/{id}/alerts).
São funções puras: dá para testar sem Metashape.
"""
from __future__ import annotations

from typing import Any

from .alerts import (
    CONTOUR_CORRECTED_LIMIT_PCT,
    DISK_LOW_LIMIT_GB,
    TRIAL_ENDING_LIMIT_DAYS,
    Alert,
    make_alert,
)


def disk_alert(free_gb: float) -> Alert | None:
    return make_alert("DISK_LOW", gb=round(free_gb)) if free_gb < DISK_LOW_LIMIT_GB else None


def license_alerts(license_status: str | None, trial_days_left: int | None) -> list[Alert]:
    if license_status == "demo":
        return [make_alert("LICENSE_DEMO")]
    if license_status == "trial" and trial_days_left is not None and trial_days_left < TRIAL_ENDING_LIMIT_DAYS:
        return [make_alert("LICENSE_TRIAL_ENDING", d=trial_days_left)]
    return []


def derive_alerts(stage: str, metrics: dict[str, Any], options: dict[str, Any] | None = None) -> list[Alert]:
    options = options or {}
    out: list[Alert] = []

    lic = metrics.get("license") or {}
    out += license_alerts(lic.get("status"), lic.get("trial_days_left"))
    if (free := metrics.get("free_disk_gb")) is not None and (a := disk_alert(free)):
        out.append(a)

    if stage == "photo_check":
        out += [Alert(**a) for a in metrics.get("photo_alerts", [])]
    elif stage == "align":
        total, aligned = metrics.get("total"), metrics.get("aligned")
        if total and aligned is not None and aligned < total:
            out.append(make_alert("ALIGN_PARTIAL", n=total - aligned, total=total))
        if metrics.get("gcp_count") == 0:
            out.append(make_alert("NO_GCP"))
    elif stage == "contours":
        c = metrics.get("contours")
        if c:
            a = make_alert("CONTOUR_RESULT", antes=c["antes"], depois=c["depois"])
            a.data["antes_origem"] = c.get("antes_origem")
            out.append(a)
            if c.get("corrigido_pct", 0) > CONTOUR_CORRECTED_LIMIT_PCT:
                out.append(make_alert("CONTOUR_TERRAIN_CORRECTED", pct=c["corrigido_pct"]))
    elif stage == "vegetation_index":
        if str(options.get("requested_index", "")).upper() == "NDVI":
            out.append(make_alert("RGB_NO_NDVI"))
    return out
