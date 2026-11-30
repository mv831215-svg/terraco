"""Ligação com o painel: eventos importantes nunca se perdem (outbox); progresso e batimento são perecíveis."""
from __future__ import annotations

import logging
import uuid
from pathlib import Path
from typing import Any

from .client import PanelAuthError, PanelClient, PanelRejected, PanelUnavailable
from .outbox import Outbox

log = logging.getLogger("terraco.agent")


class PanelLink:
    def __init__(self, client: PanelClient, outbox: Outbox):
        self.client = client
        self.outbox = outbox
        self.online = True
        self.auth_failed = False

    # --- envio ----------------------------------------------------------------------------------
    def critical(self, method: str, path: str, body: Any = None, meta: dict | None = None) -> Any:
        """Entrega garantida e em ordem: se há eventos pendentes ou a rede cai, vai para o outbox."""
        event_id = uuid.uuid4().hex
        if self.outbox.count() == 0:
            try:
                _, data = self.client.request(method, path, body, idempotency_key=event_id)
                self.online = True
                self._after({"path": path, "meta": __import__("json").dumps(meta or {})}, data)
                return data
            except PanelUnavailable:
                self.online = False
            except PanelRejected as e:
                log.warning("Painel recusou %s %s: %s", method, path, e)
                return None
            except PanelAuthError:
                self.auth_failed = True
                raise
        self.outbox.put(method, path, body, meta, event_id=event_id)
        return None

    def perishable(self, method: str, path: str, body: Any = None) -> Any:
        """Progresso e batimento: se não deu, descarta (o próximo substitui)."""
        try:
            _, data = self.client.request(method, path, body)
            self.online = True
            return data
        except PanelUnavailable:
            self.online = False
        except PanelRejected as e:
            log.warning("Painel recusou %s %s: %s", method, path, e)
        except PanelAuthError:
            self.auth_failed = True
            raise
        return None

    def flush(self) -> int:
        if self.outbox.count() == 0:
            return 0
        try:
            sent = self.outbox.flush(self.client, self._after)
            self.online = self.outbox.count() == 0 or sent > 0
            return sent
        except PanelAuthError:
            self.auth_failed = True
            raise

    # --- pós-processamento: envio de arquivo leve à URL assinada ----------------------------------------
    def _after(self, ev: dict, data: Any) -> None:
        import json

        meta = json.loads(ev.get("meta") or "{}")
        f, url = meta.get("upload_file"), (data or {}).get("upload_url") if isinstance(data, dict) else None
        if f and url:
            try:
                self.client.upload(url, Path(f))
            except (PanelUnavailable, PanelRejected, OSError) as e:  # a entrega ao cliente envia de novo o que faltar
                log.warning("Upload de %s falhou: %s", f, e)
