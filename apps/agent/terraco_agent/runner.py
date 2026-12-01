"""Executa UMA etapa em subprocesso, repassa o progresso e lê o resultado."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import sysconfig
import time
from pathlib import Path
from typing import Callable

from terraco_pipeline.jobspec import Job, StageResult, now_iso

from .metashape_detect import headless_args

ProgressCb = Callable[[dict], None]


def python_command(job_json: Path, *, dry_run: bool) -> list[str]:
    """Modo módulo Python (o do Metashape ou o do sistema, num processo separado)."""
    cmd = [sys.executable, "-m", "terraco_pipeline.run_stage", "--job", str(job_json)]
    return cmd + ["--dry-run"] if dry_run else cmd


def metashape_command(exe: str, job_json: Path) -> list[str]:
    """Modo `metashape.exe -r run_stage.py` (validar as duas formas no piloto: tarefa T1.3)."""
    import terraco_pipeline.run_stage as rs

    return [exe, "-r", rs.__file__, "--job", str(job_json), *headless_args()]


def stage_env() -> dict[str, str]:
    """O Python do Metashape não traz numpy, pydantic etc.: o run_stage usa os do ambiente do agente."""
    dirs = dict.fromkeys((sysconfig.get_paths()["purelib"], sysconfig.get_paths()["platlib"]))
    return {**os.environ, "TERRACO_SITE_PACKAGES": os.pathsep.join(dirs)}


class StageRunner:
    def __init__(self, command_builder: Callable[[Path], list[str]], *, poll_s: float = 0.3, grace_s: float = 10.0):
        self.command_builder = command_builder
        self.poll_s = poll_s
        self.grace_s = grace_s

    def run(self, job: Job, *, on_progress: ProgressCb | None = None, should_cancel: Callable[[], bool] | None = None,
            on_start: Callable[[int], None] | None = None) -> StageResult:
        job_json = job.save()
        job.result_path.unlink(missing_ok=True)
        job.cancel_path.unlink(missing_ok=True)
        prog = job.progress_path
        offset = prog.stat().st_size if prog.exists() else 0  # ignora linhas de execuções anteriores
        logs = job.project_dir / "logs"
        logs.mkdir(parents=True, exist_ok=True)
        t0 = time.monotonic()
        started = now_iso()
        with open(logs / f"{job.stage}-tentativa{job.attempt}.out", "ab") as out:
            proc = subprocess.Popen(self.command_builder(job_json), stdout=out, stderr=subprocess.STDOUT, env=stage_env())
            if on_start:
                on_start(proc.pid)
            cancel_sent_at: float | None = None
            while True:
                code = proc.poll()
                offset = self._drain(prog, offset, job.stage, on_progress)
                if code is not None:
                    break
                if should_cancel and should_cancel() and cancel_sent_at is None:
                    job.cancel_path.write_text("cancel")
                    cancel_sent_at = time.monotonic()
                if cancel_sent_at is not None and time.monotonic() - cancel_sent_at > self.grace_s:
                    proc.terminate()
                    try:
                        proc.wait(5)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                time.sleep(self.poll_s)
        self._drain(prog, offset, job.stage, on_progress)
        return self._result(job, code, started, time.monotonic() - t0, cancelled=cancel_sent_at is not None)

    @staticmethod
    def _drain(path: Path, offset: int, stage: str, cb: ProgressCb | None) -> int:
        if not path.exists() or path.stat().st_size <= offset:
            return offset
        with open(path, "rb") as f:
            f.seek(offset)
            data = f.read()
        end = data.rfind(b"\n")
        if end < 0:  # linha ainda sendo escrita
            return offset
        for raw in data[: end + 1].splitlines():
            try:
                line = json.loads(raw)
            except ValueError:
                continue
            if cb and line.get("stage") == stage:
                cb(line)
        return offset + end + 1

    @staticmethod
    def _result(job: Job, code: int | None, started: str, duration: float, *, cancelled: bool) -> StageResult:
        rp = job.result_path
        if rp.exists():
            try:
                res = StageResult.model_validate_json(rp.read_text(encoding="utf-8"))
                if res.job_id == job.job_id and res.stage == job.stage:
                    return res
            except ValueError:
                pass
        msg = "Cancelado pelo operador." if cancelled else f"O processamento parou sem responder (código {code}). A etapa será tentada de novo."
        return StageResult(job_id=job.job_id, stage=job.stage, status="failed", started_at=started, finished_at=now_iso(),
                           duration_s=round(duration, 2), attempt=job.attempt, error_code="CANCELLED" if cancelled else "PROCESS_DIED",
                           error_message=msg, cancelled=cancelled)
