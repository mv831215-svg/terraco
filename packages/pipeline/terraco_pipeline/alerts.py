"""Alertas (códigos fixos). Regra 8: não inventar códigos sem atualizar a tabela da especificação.

Os textos são os da tabela "Alertas (códigos fixos)" de docs/especificacao.md. Os títulos curtos
(coluna ``title`` do banco) são uma proposta nossa: a tabela da especificação só traz o texto.
Números saem em pt-BR (vírgula decimal, ponto de milhar).
"""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

Severity = Literal["info", "warning", "danger"]

# código -> (severidade, título, texto)
ALERT_TABLE: dict[str, tuple[Severity, str, str]] = {
    "PHOTOS_NO_GPS": ("danger", "Fotos sem GPS", "{n} fotos sem GPS. Elas ficam fora do alinhamento."),
    "PHOTOS_BLURRY": ("warning", "Fotos borradas", "{n} fotos borradas. Recomendado ignorar."),
    "PHOTOS_LOW_OVERLAP": (
        "warning",
        "Sobreposição baixa",
        "Sobreposição estimada de {f}% frontal e {l}% lateral. Pode haver falhas.",
    ),
    "FLIGHT_EDGE_WEAK": (
        "warning",
        "Borda do voo fraca",
        "Bordas com pouca cobertura em {pct}% da área. Espere manchas nas extremidades.",
    ),
    "ALIGN_PARTIAL": ("danger", "Alinhamento parcial", "{n} de {total} fotos não alinharam."),
    "LICENSE_DEMO": (
        "danger",
        "Agisoft em modo demonstração",
        "O Agisoft está em modo demonstração: não salva nem exporta. Ative a licença.",
    ),
    "LICENSE_TRIAL_ENDING": (
        "warning",
        "Licença de avaliação acabando",
        "A licença de avaliação vence em {d} dias.",
    ),
    "CONTOUR_TERRAIN_CORRECTED": (
        "warning",
        "Terreno corrigido nas curvas",
        "{pct}% do terreno foi corrigido. Confira valas e leiras nas áreas marcadas.",
    ),
    "CONTOUR_RESULT": ("info", "Resultado das curvas", "{antes} linhas brutas viraram {depois} curvas."),
    "RGB_NO_NDVI": (
        "info",
        "NDVI indisponível",
        "Câmera RGB: entregue VARI. NDVI exige câmera multiespectral.",
    ),
    "NO_GCP": ("info", "Sem pontos de controle", "Sem pontos de controle: precisão absoluta de 1 a 3 m."),
    "DISK_LOW": ("warning", "Pouco espaço em disco", "Pouco espaço em disco: {gb} GB livres."),
}

# Limites padrão das checagens que disparam alerta (ver "Pipeline e algoritmos").
CONTOUR_CORRECTED_LIMIT_PCT = 3.0
DISK_LOW_LIMIT_GB = 50.0
TRIAL_ENDING_LIMIT_DAYS = 7


class Alert(BaseModel):
    code: str
    severity: Severity
    title: str
    message: str
    data: dict[str, Any] = Field(default_factory=dict)


def fmt_num(value: float | int, decimals: int | None = None) -> str:
    """Número em pt-BR: vírgula decimal e ponto de milhar. Inteiros não ganham casas."""
    if decimals is None:
        decimals = 0 if float(value).is_integer() else 1
    text = f"{value:,.{decimals}f}"
    return text.replace(",", "§").replace(".", ",").replace("§", ".")


def make_alert(code: str, **values: Any) -> Alert:
    """Monta o alerta com os valores do texto. ``data`` guarda os valores originais (sem formatar)."""
    try:
        severity, title, template = ALERT_TABLE[code]
    except KeyError:
        raise KeyError(f"Código de alerta desconhecido: {code}. Atualize a tabela da especificação antes.") from None
    shown = {k: fmt_num(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else v for k, v in values.items()}
    try:
        message = template.format(**shown)
    except KeyError as e:
        raise KeyError(f"Faltou o valor {e} para o alerta {code}.") from None
    return Alert(code=code, severity=severity, title=title, message=message, data=dict(values))
