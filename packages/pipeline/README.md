# terraco_pipeline

Código único usado pelo agente local e pelo plugin do Metashape.

- `crs.py` — SIRGAS 2000 / UTM automático pela posição das fotos (UFRR → EPSG:31974).
- `profiles.py` — carrega `perfis_padrao.json`, resolve `herda` e `pular`.
- `alerts.py` — tabela fixa de códigos de alerta e textos.
- `contours/` — limpeza de curvas M1–M9 (extraída de `reference/curvas_limpas.py`).
- `photo_check/` — checagem das fotos (EXIF/XMP DJI, borrão, sobreposição, borda, GSD).
- `stages/`, `run_stage.py`, `metashape_api.py` — executor de etapas no Metashape (com `--dry-run`).

```bash
pip install -e ".[dev]" && pytest
```
