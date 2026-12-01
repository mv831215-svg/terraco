"""Executor de UMA etapa do pipeline.

Uso (as três formas fazem o mesmo):
    python -m terraco_pipeline.run_stage --job job.json [--dry-run]
    python run_stage.py --job job.json                       (dentro do Python do Metashape)
    metashape.exe -r run_stage.py --job job.json             (no Linux, acrescentar -platform offscreen)

Fluxo: lê job.json → confere licença → abre o .psx → roda a etapa com os parâmetros do perfil → salva →
escreve progress.jsonl (pelo callback) e result.json (métricas, arquivos, alertas). Uma etapa por processo: se travar
ou o computador desligar, a fila retoma da última etapa salva (terraco_state.json).

Códigos de saída: 0 = concluída ou pulada; 2 = falhou ou foi cancelada.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
import traceback
from pathlib import Path

if __package__ in (None, ""):  # rodando como script (metashape.exe -r run_stage.py): põe o pacote no caminho
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    # numpy, pydantic etc. vêm do ambiente do agente (mesma versão de Python do Metashape). Vão no fim do caminho,
    # para os pacotes do próprio Metashape terem preferência.
    sys.path.extend(p for p in os.environ.get("TERRACO_SITE_PACKAGES", "").split(os.pathsep) if p and p not in sys.path)

from terraco_pipeline.alerts import make_alert  # noqa: E402
from terraco_pipeline.jobspec import (  # noqa: E402
    STAGE_ORDER,
    Job,
    ProgressWriter,
    ProjectState,
    StageCancelled,
    StageError,
    StageResult,
    next_stage,
    now_iso,
)
from terraco_pipeline.metashape_api import FakeMetashape, MetashapeAPI, MetashapeError, RealMetashape  # noqa: E402
from terraco_pipeline.stage_checks import derive_alerts  # noqa: E402
from terraco_pipeline.stages import StageContext, get_stage  # noqa: E402

NO_PROJECT_STAGES = ("photo_check",)  # etapas que não abrem o .psx


def _write_result(job: Job, result: StageResult) -> None:
    p = job.result_path
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(result.model_dump_json(indent=2), encoding="utf-8")
    os.replace(tmp, p)


def _log_error(job: Job, stage: str, tb: str) -> None:
    d = job.project_dir / "logs"
    d.mkdir(parents=True, exist_ok=True)
    (d / f"{stage}-tentativa{job.attempt}.log").write_text(tb, encoding="utf-8")


def run_stage(job: Job, api: MetashapeAPI | None = None, *, dry_run: bool = False) -> StageResult:
    """Roda a etapa de ``job.stage`` e devolve o resultado (também gravado em result.json)."""
    started = now_iso()
    t0 = time.monotonic()
    stage = job.stage
    state = ProjectState.load(job.state_path)
    metrics: dict = {}
    outputs: list = []
    status, error_code, error_message, cancelled = "done", None, None, False

    def finish() -> StageResult:
        result = StageResult(
            job_id=job.job_id, stage=stage, status=status, started_at=started, finished_at=now_iso(),
            duration_s=round(time.monotonic() - t0, 2), attempt=job.attempt, metrics=metrics, outputs=outputs,
            alerts=derive_alerts(stage, metrics, job.options) if status in ("done", "failed") else [],
            error_code=error_code, error_message=error_message, cancelled=cancelled,
        )
        if status == "failed" and error_code == "LICENSE_DEMO":  # o alerta já é o erro; evita duplicar
            result.alerts = [a for a in result.alerts if a.code != "LICENSE_DEMO"] + [make_alert("LICENSE_DEMO")]
        if status == "done":
            state.done[stage] = {"attempt": job.attempt, "finished_at": result.finished_at, "metrics": metrics}
            state.save(job.state_path)
            result.next_stage = next_stage(state, profile) if profile else None
        _write_result(job, result)
        return result

    profile = None
    progress = ProgressWriter(job.progress_path, stage, job.cancel_path)
    try:
        if stage not in STAGE_ORDER:
            raise StageError(f"'{stage}' não é uma etapa do pipeline. Etapas: {', '.join(STAGE_ORDER)}.")
        profile = job.resolve_profile()
        if profile.skips(stage):
            status = "skipped"
            return finish()

        if job.options.get("reprocess"):  # "Reprocessar a partir de uma etapa": esquece o 'feito' desta e das seguintes
            state.invalidate_from(stage)
            state.save(job.state_path)

        # Etapas anteriores (as que o perfil não pula) precisam estar feitas.
        for prev in STAGE_ORDER[: STAGE_ORDER.index(stage)]:
            if prev != "photo_check" and not profile.skips(prev) and prev not in state.done:
                raise StageError(f"A etapa anterior '{prev}' ainda não foi concluída.")

        progress(0, "Iniciando")
        try:
            free_gb = shutil.disk_usage(job.project_dir if job.project_dir.exists() else job.project_dir.parent).free / 1e9
            metrics["free_disk_gb"] = round(free_gb, 1)
        except OSError:
            pass

        if stage not in NO_PROJECT_STAGES and api is None:
            api = FakeMetashape(job.options.get("fake")) if dry_run else RealMetashape()
        if api is not None and stage not in NO_PROJECT_STAGES:
            lic = api.license()
            metrics["license"] = {"status": lic.status, "trial_days_left": lic.trial_days_left}
            metrics["metashape_version"] = api.version()
            if lic.status == "demo":
                raise StageError(make_alert("LICENSE_DEMO").message, code="LICENSE_DEMO")
            if lic.status == "missing":
                raise StageError("Não encontramos a licença do Agisoft nesta máquina. Ative a licença e tente de novo.", code="LICENSE_MISSING")
            if stage != "align":
                if not job.psx_path.exists():
                    raise StageError("O projeto do Metashape não existe. Rode o alinhamento antes.")
                api.open_project(job.psx_path)

        ctx = StageContext(
            job=job, profile=profile, params=profile.stage_params(stage), api=api if stage not in NO_PROJECT_STAGES else api,
            state=state, progress=progress, dry_run=dry_run, metrics=metrics, outputs=outputs,
        )
        get_stage(stage)(ctx)
        if api is not None and stage not in NO_PROJECT_STAGES:
            progress(98, "Salvando o projeto")
            api.save()  # cada etapa salva ao terminar, para poder retomar
        progress(100, "Concluída")
    except StageCancelled:
        status, error_code, error_message, cancelled = "failed", "CANCELLED", "Cancelado pelo operador.", True
    except StageError as e:
        status, error_code, error_message = "failed", e.code, str(e)
    except MetashapeError as e:
        status = "failed"
        if str(e) == "LICENSE_DEMO":
            error_code, error_message = "LICENSE_DEMO", make_alert("LICENSE_DEMO").message
        else:
            error_message = f"O Metashape recusou a operação: {e}"
            _log_error(job, stage, traceback.format_exc())
    except Exception as e:  # noqa: BLE001 - queremos gravar qualquer falha no result.json
        status = "failed"
        if any(code in str(e) for code in ("(1224)", "WinError 32", "WinError 1224")):  # Windows: arquivo em uso
            error_message = f"Um arquivo do projeto está aberto em outro programa. Feche-o e tente de novo. Detalhe: {e}"
        else:
            error_message = f"Erro inesperado na etapa {stage}: {e}"
        _log_error(job, stage, traceback.format_exc())
    return finish()


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Executa uma etapa do pipeline do Aeromi")
    ap.add_argument("--job", required=True, help="caminho do job.json")
    ap.add_argument("--dry-run", action="store_true", help="usa um Metashape simulado (sem Agisoft)")
    args, _ = ap.parse_known_args(argv)  # o Metashape passa também suas próprias opções (-platform offscreen)
    job = Job.load(args.job)
    res = run_stage(job, dry_run=args.dry_run)
    print(json.dumps({"stage": res.stage, "status": res.status, "error": res.error_message, "result": str(job.result_path)}, ensure_ascii=False))
    return 0 if res.status in ("done", "skipped") else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
