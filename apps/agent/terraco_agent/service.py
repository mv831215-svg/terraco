"""Serviço do agente: pareia, bate o coração, busca jobs no painel, roda uma etapa por vez e reporta."""
from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import Any, Callable

from terraco_pipeline.jobspec import Job, JobPaths, StageResult
from terraco_pipeline.naming import safe_project_name

from . import __version__, metashape_detect, sysinfo
from .client import PanelAuthError, PanelClient, PanelRejected, PanelUnavailable
from .config import AgentConfig, ConfigStore
from .link import PanelLink
from .outbox import Outbox
from .runner import StageRunner, metashape_command, python_command
from .store import Store

log = logging.getLogger("terraco.agent")

# Só arquivos leves sobem sozinhos (regra 6). Ortomosaico, MDT/MDS e .psx só sobem na entrega ao cliente.
AUTO_UPLOAD_TYPES = {"preview_png", "preview_tiles", "contours_geojson", "comparison_png", "report_pdf"}


class AgentService:
    def __init__(self, home: str | Path | None = None, *, config: AgentConfig | None = None, client: PanelClient | None = None,
                 runner: StageRunner | None = None):
        self.cfgs = ConfigStore(home)
        self.config = config or self.cfgs.load()
        if config:
            self.cfgs.save(config)
        self.home = self.cfgs.home
        self.store = Store(self.home / "queue.sqlite")
        self.outbox = Outbox(self.home / "outbox.sqlite")
        self.client = client or PanelClient(self.config.panel_url, self.config.agent_token, timeout=self.config.http_timeout_s)
        self.link = PanelLink(self.client, self.outbox)
        self.runner = runner or StageRunner(self._command)
        self._cancel = False
        self._current: str | None = None
        self._last_progress_sent = 0.0
        self._last_heartbeat = 0.0
        self._last_poll = 0.0
        self._mi: metashape_detect.MetashapeInfo | None = None
        self._lock = threading.Lock()

    # ------------------------------------------------------------------------------------------
    def close(self) -> None:
        self.client.close()
        self.store.close()
        self.outbox.close()

    def _command(self, job_json: Path) -> list[str]:
        cfg = self.config
        if cfg.dry_run or not cfg.metashape_path:
            return python_command(job_json, dry_run=cfg.dry_run)
        return metashape_command(cfg.metashape_path, job_json)

    @property
    def work_dir(self) -> Path:
        d = Path(self.config.work_dir or self.home / "projetos")
        d.mkdir(parents=True, exist_ok=True)
        return d

    def metashape_info(self, refresh: bool = False) -> metashape_detect.MetashapeInfo:
        if self._mi is None or refresh:
            self._mi = metashape_detect.detect(self.config.metashape_path, dry_run=self.config.dry_run, fake=self.config.fake)
            if self._mi.found and not self.config.metashape_path and not self.config.dry_run:
                self.config.metashape_path = self._mi.path
                self.cfgs.save(self.config)
        return self._mi

    # --- pareamento ---------------------------------------------------------------------------
    def pair(self, code: str, machine_name: str | None = None) -> dict:
        info = self.metashape_info()
        machine = sysinfo.machine_info(machine_name or self.config.machine_name, info.version, __version__)
        data = self.client.pair(code, machine)
        if self.config.machine_id and self.config.machine_id != data["machine_id"]:
            self.store.drop_pending()
        self.config.agent_token = data["agent_token"]
        self.config.machine_id = data["machine_id"]
        self.config.machine_name = machine["name"]
        org = data.get("org") or {}
        self.config.org_name = org.get("brand_name") or org.get("name")
        self.config.brand_color = org.get("brand_color")
        self.cfgs.save(self.config)
        self.client.token = self.config.agent_token
        return data

    # --- recuperação depois de reinício ou queda ----------------------------------------------------
    def recover(self) -> list[str]:
        """Jobs que estavam 'running' quando o agente morreu voltam para a fila (mesma etapa, tentativa + 1)."""
        revived = []
        for row in self.store.jobs("running"):
            sysinfo.terminate_pid(row["pid"])  # não deixa duas instâncias mexendo no mesmo .psx
            self.store.requeue(row["job_id"], bump_attempt=True)
            revived.append(row["job_id"])
            log.info("Retomando %s (%s) após reinício", row["job_id"], row["stage"])
        return revived

    # --- painel -------------------------------------------------------------------------------------------
    def heartbeat(self) -> dict | None:
        mi = self.metashape_info()
        data = self.link.perishable("POST", "/heartbeat", {
            "status": "busy" if self._current else "online", "license_status": mi.license_status,
            "current_job_id": self._current, "free_disk_gb": sysinfo.free_disk_gb(self.work_dir),
        })
        self._last_heartbeat = time.monotonic()
        if isinstance(data, dict) and data.get("pending_jobs") == 0:
            # Projeto cancelado ou arquivado no painel: não continuar pedindo as fotos dele.
            for row in self.store.jobs("queued"):
                if not self._local_path(row["payload"]):
                    self.store.drop_job(row["job_id"])
                    log.info("O painel não tem mais a etapa de “%s”; retirada da fila", row["payload"].get("project_name"))
        return data

    def fetch_job(self) -> dict | None:
        self._last_poll = time.monotonic()
        try:
            spec = self.client.next_job()
        except PanelUnavailable:
            self.link.online = False
            return None
        if not spec:
            return None
        return self.store.enqueue(spec)

    def create_project(self, folder: str | Path, name: str, profile_id: str | None = None, client_id: str | None = None) -> dict:
        """A3: projeto novo nesta máquina. As fotos ficam na pasta do operador; a nuvem só recebe o resumo."""
        from terraco_pipeline.photo_check.checks import list_photos

        photos = list_photos(folder)
        data = self.client.create_project({"name": name, "local_path": str(folder), "photos_count": len(photos),
                                           "profile_id": profile_id, "client_id": client_id})
        self.store.save_project(data["project_id"], name, str(folder), profile_id)
        return data

    # --- processamento -------------------------------------------------------------------------------
    def _job_from_row(self, row: dict) -> Job | None:
        spec = row["payload"]
        proj = self.store.get_project(spec.get("project_id")) if spec.get("project_id") else None
        local = (proj or {}).get("local_path") or spec.get("local_path")
        if not local:
            return None
        name = (proj or {}).get("name") or spec.get("project_name") or "projeto"
        pdir = self.work_dir / f"{safe_project_name(name)}_{str(spec.get('project_id') or row['job_id'])[:8]}"
        options = dict(spec.get("options") or {})
        if self.config.dry_run and self.config.fake:
            options.setdefault("fake", self.config.fake)
        return Job(job_id=row["job_id"], project_id=spec.get("project_id"), project_name=name, stage=row["stage"],
                   profile_id=spec.get("profile_id") or (proj or {}).get("profile_id") or "topografia_plana", profile=spec.get("profile"),
                   paths=JobPaths(project_dir=str(pdir), photos_dir=str(local)), crs_epsg=(proj or {}).get("crs_epsg"),
                   attempt=row["attempt"], options=options)

    def _on_progress(self, job: Job, line: dict) -> None:
        self.store.update_job(job.job_id, progress=line.get("percent"), eta_seconds=line.get("eta_seconds"))
        now = time.monotonic()
        if now - self._last_progress_sent < self.config.progress_every_s and line.get("percent") not in (0, 100):
            return
        self._last_progress_sent = now
        data = self.link.perishable("POST", f"/jobs/{job.job_id}/progress", {
            "stage": job.stage, "percent": line.get("percent"), "eta_seconds": line.get("eta_seconds"), "message": line.get("message", "")})
        if isinstance(data, dict) and data.get("cancel"):
            self._cancel = True

    def _local_path(self, spec: dict) -> str | None:
        proj = self.store.get_project(spec.get("project_id")) if spec.get("project_id") else None
        return (proj or {}).get("local_path") or spec.get("local_path")

    def waiting_for_folder(self) -> list[dict]:
        """Projetos criados no painel cuja pasta de fotos ainda não foi escolhida neste computador (W4, passo 3)."""
        seen: dict[str, dict] = {}
        for row in self.store.jobs("queued"):
            spec = row["payload"]
            if not self._local_path(spec) and spec.get("project_id"):
                seen.setdefault(spec["project_id"], {"project_id": spec["project_id"], "name": spec.get("project_name") or "projeto"})
        return list(seen.values())

    def set_project_folder(self, project_id: str, folder: str | Path, name: str | None = None) -> None:
        """O operador escolheu a pasta das fotos deste projeto neste computador."""
        known = self.store.get_project(project_id)
        pname = name or (known or {}).get("name")
        if pname is None:
            pname = next((r["payload"].get("project_name") for r in self.store.jobs() if r["project_id"] == project_id), None) or "projeto"
        self.store.save_project(project_id, pname, str(folder), (known or {}).get("profile_id"), (known or {}).get("crs_epsg"))

    def _next_runnable(self) -> dict | None:
        for row in self.store.jobs("queued"):
            if self._local_path(row["payload"]):
                return row
        return None

    def process_next(self) -> dict | None:
        """Roda a próxima etapa da fila local (bloqueia até terminar). Devolve o job no estado final.

        Jobs de projetos sem pasta de fotos neste computador ficam esperando (não falham) até o operador escolher a pasta.
        """
        row = self._next_runnable()
        if row is None:
            return None
        if row["stage"] == "deliver":
            return self._run_deliver(row)
        job = self._job_from_row(row)
        jid = row["job_id"]
        assert job is not None
        self._current, self._cancel = jid, False
        self.store.mark_running(jid)
        self.link.critical("POST", f"/jobs/{jid}/start", {"stage": job.stage})
        try:
            result = self.runner.run(job, on_progress=lambda l: self._on_progress(job, l), should_cancel=lambda: self._cancel,
                                     on_start=lambda pid: self.store.update_job(jid, pid=pid))
        finally:
            self._current = None
        self._report(job, result)
        self.store.finish_job(jid, result.status, result.error_message)
        self._last_poll = 0.0  # busca a próxima etapa já, sem esperar o intervalo
        return self.store.get_job(jid)

    def _run_deliver(self, row: dict) -> dict | None:
        """Entrega ao cliente: só agora os arquivos grandes sobem à nuvem (regra 6), por streaming, em URL assinada."""
        from terraco_pipeline.jobspec import describe_file

        jid, spec = row["job_id"], row["payload"]
        self._current, self._cancel = jid, False
        self.store.mark_running(jid)
        self.link.critical("POST", f"/jobs/{jid}/start", {"stage": "deliver"})
        outs = (spec.get("options") or {}).get("outputs", [])
        missing, sent = [], 0
        for i, o in enumerate(outs):
            path = Path(o.get("local_path") or "")
            if not path.is_file():
                missing.append(o.get("filename", "?"))
                continue
            d = describe_file(o["type"], path)
            self.link.perishable("POST", f"/jobs/{jid}/progress", {"stage": "deliver", "percent": 100.0 * i / max(len(outs), 1), "message": f"Enviando {d.filename}"})
            self.link.critical("POST", f"/jobs/{jid}/outputs", {"type": d.type, "filename": d.filename, "size_bytes": d.size_bytes, "sha256": d.sha256,
                                                              "local_path": d.local_path, "upload": True}, meta={"upload_file": d.local_path})
            sent += 1
        self._current = None
        body: dict[str, Any] = {"status": "failed" if missing else "done", "metrics": {"uploaded": sent}}
        if missing:
            body["error_message"] = "Arquivos não encontrados nesta máquina: " + ", ".join(missing)
        self.link.critical("POST", f"/jobs/{jid}/finish", body)
        self.store.finish_job(jid, body["status"], body.get("error_message"))
        return self.store.get_job(jid)

    def _report(self, job: Job, result: StageResult) -> None:
        jid = job.job_id
        if result.alerts:
            self.link.critical("POST", f"/jobs/{jid}/alerts", [a.model_dump(mode="json") for a in result.alerts])
        for o in result.outputs:
            up = o.type in AUTO_UPLOAD_TYPES
            self.link.critical("POST", f"/jobs/{jid}/outputs", {**o.model_dump(), "upload": up}, meta={"upload_file": o.local_path} if up else None)
        body: dict[str, Any] = {"status": result.status, "metrics": {**result.metrics, "duration_s": result.duration_s}}
        if result.error_message:
            body["error_message"] = result.error_message
        self.link.critical("POST", f"/jobs/{jid}/finish", body)

    # --- laço principal ---------------------------------------------------------------------------------------
    def tick(self, now: float | None = None, *, force_poll: bool = False) -> dict | None:
        """Um passo do serviço: entrega o outbox, bate o coração, busca job se ocioso e processa uma etapa."""
        now = time.monotonic() if now is None else now
        try:
            self.link.flush()
            if now - self._last_heartbeat >= self.config.heartbeat_s or self._last_heartbeat == 0:
                self.heartbeat()
            # Um projeto esperando fotos não pode impedir a busca dos outros.
            if self._next_runnable() is None and (force_poll or now - self._last_poll >= self.config.poll_s or self._last_poll == 0):
                self.fetch_job()
        except PanelAuthError:
            log.error("O painel recusou o token da máquina. Pareie de novo.")
            return None
        return self.process_next()

    def serve_forever(self, stop: threading.Event | None = None, idle_sleep_s: float = 1.0) -> None:
        stop = stop or threading.Event()
        self.recover()
        hb = threading.Thread(target=self._heartbeat_loop, args=(stop,), daemon=True)
        hb.start()
        while not stop.is_set():
            if self.link.auth_failed:
                break
            if self.tick() is None:
                stop.wait(idle_sleep_s)

    def _heartbeat_loop(self, stop: threading.Event) -> None:
        while not stop.wait(self.config.heartbeat_s):
            try:
                self.heartbeat()
            except PanelAuthError:
                return
