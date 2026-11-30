"""Cliente HTTP da API entre agente e painel (base /api/agent, Bearer <agent_token>, JSON)."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import httpx


class PanelUnavailable(Exception):
    """Sem internet, painel fora do ar ou erro 5xx: tentar de novo depois."""


class PanelAuthError(Exception):
    """Token do agente recusado (revogado?): precisa parear de novo."""


class PanelRejected(Exception):
    """O painel recusou o pedido (4xx): repetir não adianta."""

    def __init__(self, status: int, body: Any):
        super().__init__(f"Painel recusou ({status}): {body}")
        self.status = status
        self.body = body


class PanelClient:
    def __init__(self, panel_url: str, token: str | None = None, *, timeout: float = 10.0, transport: httpx.BaseTransport | None = None):
        self.base = panel_url.rstrip("/") + "/api/agent"
        self.token = token
        self._http = httpx.Client(timeout=timeout, transport=transport)

    def close(self) -> None:
        self._http.close()

    def request(self, method: str, path: str, body: Any = None, *, idempotency_key: str | None = None) -> tuple[int, Any]:
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        try:
            r = self._http.request(method, self.base + path, json=body, headers=headers)
        except (httpx.TransportError, httpx.TimeoutException) as e:
            raise PanelUnavailable(str(e)) from e
        if r.status_code in (401, 403):
            raise PanelAuthError(r.text)
        if r.status_code >= 500:
            raise PanelUnavailable(f"HTTP {r.status_code}")
        data: Any = None
        if r.content:
            try:
                data = r.json()
            except ValueError:
                data = r.text
        if r.status_code >= 400:
            raise PanelRejected(r.status_code, data)
        return r.status_code, data

    # --- rotas da especificação -----------------------------------------------------------------
    def pair(self, code: str, machine: dict) -> dict:
        return self.request("POST", "/pair", {"code": code, "machine": machine})[1]

    def heartbeat(self, status: str, license_status: str, current_job_id: str | None, free_disk_gb: float) -> dict:
        return self.request("POST", "/heartbeat", {"status": status, "license_status": license_status, "current_job_id": current_job_id, "free_disk_gb": free_disk_gb})[1]

    def next_job(self) -> dict | None:
        code, data = self.request("GET", "/jobs/next")
        return None if code == 204 else data

    def create_project(self, body: dict) -> dict:
        return self.request("POST", "/projects", body)[1]

    def upload(self, url: str, source: "bytes | Path", content_type: str = "application/octet-stream") -> None:
        """PUT numa URL assinada de curta duração (Storage privado). Não leva o token do agente.

        Arquivo em disco vai por streaming (ortomosaicos têm GBs): nada é carregado inteiro na memória.
        """
        headers = {"Content-Type": content_type}
        try:
            if isinstance(source, (bytes, bytearray)):
                r = self._http.put(url, content=bytes(source), headers=headers)
            else:
                path = Path(source)
                headers["Content-Length"] = str(path.stat().st_size)

                def chunks():
                    with open(path, "rb") as f:
                        while block := f.read(1 << 20):
                            yield block

                r = self._http.put(url, content=chunks(), headers=headers)
        except (httpx.TransportError, httpx.TimeoutException) as e:
            raise PanelUnavailable(str(e)) from e
        if r.status_code >= 500:
            raise PanelUnavailable(f"HTTP {r.status_code}")
        if r.status_code >= 400:
            raise PanelRejected(r.status_code, r.text)
