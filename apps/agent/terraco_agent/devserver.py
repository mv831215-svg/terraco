"""Painel falso para desenvolver e testar o agente sem o painel web.

Implementa a API entre agente e painel (/api/agent/*) com o contrato da especificação, mais:
- ``Idempotency-Key``: o mesmo evento reenviado (outbox) não é aplicado duas vezes;
- criação do job da etapa seguinte quando uma etapa termina (respeitando as etapas que o perfil pula);
- URL de envio para arquivos leves (``/storage/<id>``).

Uso:  python -m terraco_agent.devserver [--port 8787]   →  imprime um código de pareamento.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import secrets
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import httpx
from terraco_pipeline.jobspec import STAGE_ORDER
from terraco_pipeline.profiles import get_profile


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class FakePanel:
    def __init__(self, base_url: str = "http://panel.test"):
        self.base_url = base_url.rstrip("/")
        self.online = True
        self.org = {"id": "org-1", "name": "Topografia Exemplo", "brand_name": "Topografia Exemplo", "brand_color": "#0E7C66"}
        self.codes: dict[str, float] = {}
        self.machines: dict[str, dict] = {}
        self.projects: dict[str, dict] = {}
        self.jobs: dict[str, dict] = {}
        self.alerts: list[dict] = []
        self.outputs: list[dict] = []
        self.progress: list[dict] = []
        self.uploads: dict[str, bytes] = {}
        self.log: list[tuple[str, str]] = []  # (método, caminho) de cada requisição aplicada, em ordem
        self._seen: dict[str, tuple[int, Any]] = {}
        self._order = 0

    # --- ações do "lado do painel" --------------------------------------------------------------
    def new_pairing_code(self, ttl_s: float = 600) -> str:
        code = f"{secrets.randbelow(10**6):06d}"
        self.codes[code] = time.time() + ttl_s
        return code

    def add_job(self, project_id: str, stage: str, attempt: int = 1, options: dict | None = None) -> dict:
        self._order += 1
        job = {"id": str(uuid.uuid4()), "project_id": project_id, "stage": stage, "status": "queued", "attempt": attempt,
               "progress": 0, "eta_seconds": None, "metrics": {}, "error_message": None, "machine_id": None,
               "cancel_requested": False, "order": self._order, "options": options or {}}
        self.jobs[job["id"]] = job
        return job

    def add_project(self, name: str, local_path: str | None = None, profile_id: str = "topografia_plana", photos_count: int = 0) -> str:
        pid = str(uuid.uuid4())
        self.projects[pid] = {"id": pid, "name": name, "local_path": local_path, "profile_id": profile_id, "photos_count": photos_count, "status": "queued"}
        self.add_job(pid, STAGE_ORDER[0])
        return pid

    def request_cancel(self, job_id: str) -> None:
        self.jobs[job_id]["cancel_requested"] = True

    def stage_jobs(self, project_id: str) -> list[dict]:
        return sorted((j for j in self.jobs.values() if j["project_id"] == project_id), key=lambda j: j["order"])

    # --- HTTP ---------------------------------------------------------------------------------------------
    def handle(self, method: str, path: str, headers: dict[str, str], body: Any = None, raw: bytes = b"") -> tuple[int, Any]:
        h = {k.lower(): v for k, v in headers.items()}
        if method == "PUT" and path.startswith("/storage/"):
            self.uploads[path.rsplit("/", 1)[-1]] = raw
            return 200, {"ok": True}
        if not path.startswith("/api/agent"):
            return 404, {"error": "não encontrado"}
        route = path[len("/api/agent"):]
        key = h.get("idempotency-key")
        if key and key in self._seen:
            return self._seen[key]
        machine = None
        if route != "/pair":
            tok = (h.get("authorization") or "").removeprefix("Bearer ").strip()
            machine = next((m for m in self.machines.values() if m["token_hash"] == _hash(tok) and not m["revoked"]), None) if tok else None
            if machine is None:
                return 401, {"error": "token inválido"}
        status, data = self._route(method, route, body, machine)
        if status < 400:
            self.log.append((method, route))
            if key:
                self._seen[key] = (status, data)
        return status, data

    def _route(self, method: str, route: str, body: Any, machine: dict | None) -> tuple[int, Any]:
        if route == "/pair" and method == "POST":
            code = (body or {}).get("code")
            if code not in self.codes or self.codes[code] < time.time():
                return 400, {"error": "Código inválido ou vencido."}
            del self.codes[code]
            mid, token = str(uuid.uuid4()), secrets.token_hex(32)
            self.machines[mid] = {"id": mid, "token_hash": _hash(token), "revoked": False, "status": "online", "info": (body or {}).get("machine", {}), "license_status": None, "last_seen": time.time()}
            return 200, {"machine_id": mid, "agent_token": token, "org": self.org}
        assert machine is not None
        machine["last_seen"] = time.time()
        if route == "/heartbeat" and method == "POST":
            machine.update(status=body["status"], license_status=body["license_status"], current_job_id=body.get("current_job_id"), free_disk_gb=body.get("free_disk_gb"))
            pending = sum(1 for j in self.jobs.values() if j["status"] == "queued")
            return 200, {"server_time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "pending_jobs": pending}
        if route == "/projects" and method == "POST":
            pid = str(uuid.uuid4())
            self.projects[pid] = {"id": pid, "name": body["name"], "local_path": body.get("local_path"), "profile_id": body.get("profile_id") or "topografia_plana",
                                  "photos_count": body.get("photos_count", 0), "status": "queued", "machine_id": machine["id"]}
            self.add_job(pid, STAGE_ORDER[0])
            return 200, {"project_id": pid}
        if route == "/jobs/next" and method == "GET":
            for j in sorted(self.jobs.values(), key=lambda j: j["order"]):
                if j["status"] == "queued" and j["machine_id"] in (None, machine["id"]):
                    j["machine_id"] = machine["id"]
                    p = self.projects[j["project_id"]]
                    return 200, {"id": j["id"], "project_id": j["project_id"], "project_name": p["name"], "stage": j["stage"], "attempt": j["attempt"],
                                 "profile_id": p["profile_id"], "options": j["options"]}
            return 204, None
        if route.startswith("/jobs/"):
            _, _, jid, action = route.split("/", 3)
            job = self.jobs.get(jid)
            if job is None:
                return 404, {"error": "job não encontrado"}
            return self._job_action(job, action, method, body)
        return 404, {"error": "rota não encontrada"}

    def _job_action(self, job: dict, action: str, method: str, body: Any) -> tuple[int, Any]:
        if action == "start":
            job.update(status="running", attempt=job["attempt"])
            self.projects[job["project_id"]]["status"] = "running"
            self.projects[job["project_id"]]["current_stage"] = job["stage"]
            return 200, {"ok": True}
        if action == "progress":
            job.update(progress=body["percent"], eta_seconds=body.get("eta_seconds"))
            self.progress.append({"job_id": job["id"], **body})
            return 200, {"cancel": job["cancel_requested"]}
        if action == "alerts":
            for a in body:
                self.alerts.append({"project_id": job["project_id"], "job_id": job["id"], **a})
            return 200, {"ok": True}
        if action == "outputs":
            existing = next((o for o in self.outputs if o["project_id"] == job["project_id"] and o["filename"] == body["filename"] and o["type"] == body["type"]), None)
            if existing:  # mesmo arquivo reenviado (ex.: na entrega): atualiza, não duplica
                oid = existing["id"]
                existing.update(body)
            else:
                oid = str(uuid.uuid4())
                self.outputs.append({"id": oid, "project_id": job["project_id"], "job_id": job["id"], **body})
            data: dict[str, Any] = {"output_id": oid}
            if body.get("upload"):
                data["upload_url"] = f"{self.base_url}/storage/{oid}"
            return 200, data
        if action == "finish":
            job.update(status=body["status"], metrics=body.get("metrics", {}), error_message=body.get("error_message"), progress=100 if body["status"] != "failed" else job["progress"])
            proj = self.projects[job["project_id"]]
            nxt = None
            if job["stage"] == "deliver":
                if body["status"] == "done":
                    proj["status"] = "delivered"
            elif body["status"] in ("done", "skipped"):
                prof = get_profile(proj["profile_id"])
                for s in STAGE_ORDER[STAGE_ORDER.index(job["stage"]) + 1:]:
                    if not prof.skips(s):
                        nxt = s
                        break
                if nxt:
                    self.add_job(job["project_id"], nxt)
                else:
                    proj["status"] = "done"
            else:
                proj["status"] = "failed"
            return 200, {"next_stage": nxt}
        return 404, {"error": "ação não encontrada"}


def make_transport(panel: FakePanel) -> httpx.MockTransport:
    """Transporte em memória para o httpx. ``panel.online = False`` simula falta de internet."""

    def handler(request: httpx.Request) -> httpx.Response:
        if not panel.online:
            raise httpx.ConnectError("sem internet", request=request)
        raw = request.read()
        body = json.loads(raw) if raw and request.headers.get("content-type", "").startswith("application/json") else None
        status, data = panel.handle(request.method, request.url.path, dict(request.headers), body, raw)
        return httpx.Response(status, json=data) if data is not None else httpx.Response(status)

    return httpx.MockTransport(handler)


def serve(panel: FakePanel, host: str = "127.0.0.1", port: int = 8787) -> ThreadingHTTPServer:
    class H(BaseHTTPRequestHandler):
        def _go(self, method: str) -> None:
            n = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(n) if n else b""
            body = json.loads(raw) if raw and "json" in (self.headers.get("Content-Type") or "") else None
            if method == "GET" and self.path == "/dev/state":
                status, data = 200, {"projects": panel.projects, "jobs": list(panel.jobs.values()), "alerts": panel.alerts, "outputs": panel.outputs}
            else:
                status, data = panel.handle(method, self.path.split("?")[0], dict(self.headers), body, raw)
            out = json.dumps(data).encode() if data is not None else b""
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(out)))
            self.end_headers()
            self.wfile.write(out)

        do_GET = lambda self: self._go("GET")  # noqa: E731
        do_POST = lambda self: self._go("POST")  # noqa: E731
        do_PUT = lambda self: self._go("PUT")  # noqa: E731

        def log_message(self, *a: Any) -> None:
            pass

    srv = ThreadingHTTPServer((host, port), H)
    panel.base_url = f"http://{host}:{srv.server_address[1]}"
    return srv


def main() -> None:
    ap = argparse.ArgumentParser(description="Painel falso do Terraço (só para testar o agente)")
    ap.add_argument("--port", type=int, default=8787)
    a = ap.parse_args()
    panel = FakePanel()
    srv = serve(panel, port=a.port)
    print(f"Painel falso em {panel.base_url}  |  código de pareamento: {panel.new_pairing_code()}  |  estado: {panel.base_url}/dev/state")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
