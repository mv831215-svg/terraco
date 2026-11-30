"""Outbox: eventos que não chegaram ao painel (sem internet) ficam em outbox.sqlite e seguem depois, na ordem.

Só vão para o outbox os eventos que importam (início, alertas, arquivos, fim). Progresso e batimento são
"perecíveis": se não deu para enviar, o próximo substitui, então são descartados.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Callable

from .client import PanelAuthError, PanelClient, PanelRejected, PanelUnavailable

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT UNIQUE NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL,
  body TEXT, meta TEXT, created_at REAL NOT NULL, attempts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS dead_letters (
  seq INTEGER, event_id TEXT, method TEXT, path TEXT, body TEXT, meta TEXT, reason TEXT, created_at REAL);
"""


class Outbox:
    def __init__(self, path: str | Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(self.path), check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.RLock()
        with self._lock:
            self._db.execute("PRAGMA journal_mode=WAL")
            self._db.executescript(SCHEMA)

    def close(self) -> None:
        with self._lock:
            self._db.close()

    def put(self, method: str, path: str, body: Any = None, meta: dict | None = None, event_id: str | None = None) -> str:
        event_id = event_id or uuid.uuid4().hex
        with self._lock:
            self._db.execute(
                "INSERT INTO events(event_id,method,path,body,meta,created_at) VALUES(?,?,?,?,?,?)",
                (event_id, method, path, json.dumps(body), json.dumps(meta or {}), time.time()),
            )
        return event_id

    def pending(self) -> list[dict]:
        with self._lock:
            return [dict(r) for r in self._db.execute("SELECT * FROM events ORDER BY seq").fetchall()]

    def count(self) -> int:
        with self._lock:
            return self._db.execute("SELECT COUNT(*) FROM events").fetchone()[0]

    def dead_letters(self) -> list[dict]:
        with self._lock:
            return [dict(r) for r in self._db.execute("SELECT * FROM dead_letters ORDER BY seq").fetchall()]

    def _drop(self, seq: int) -> None:
        with self._lock:
            self._db.execute("DELETE FROM events WHERE seq=?", (seq,))

    def _dead(self, ev: dict, reason: str) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO dead_letters(seq,event_id,method,path,body,meta,reason,created_at) VALUES(?,?,?,?,?,?,?,?)",
                (ev["seq"], ev["event_id"], ev["method"], ev["path"], ev["body"], ev["meta"], reason, time.time()),
            )
            self._db.execute("DELETE FROM events WHERE seq=?", (ev["seq"],))

    def send_one(self, client: PanelClient, ev: dict, on_response: Callable[[dict, Any], None] | None = None) -> None:
        body = json.loads(ev["body"]) if ev["body"] is not None else None
        _, data = client.request(ev["method"], ev["path"], body, idempotency_key=ev["event_id"])
        if on_response:
            on_response(ev, data)

    def flush(self, client: PanelClient, on_response: Callable[[dict, Any], None] | None = None) -> int:
        """Envia em ordem. Para no primeiro erro de rede (a ordem importa). Devolve quantos foram entregues.

        Recusa definitiva do painel (4xx) vai para dead_letters e a fila segue; token recusado interrompe tudo.
        """
        sent = 0
        for ev in self.pending():
            try:
                self.send_one(client, ev, on_response)
            except PanelUnavailable:
                with self._lock:
                    self._db.execute("UPDATE events SET attempts=attempts+1 WHERE seq=?", (ev["seq"],))
                break
            except PanelRejected as e:
                self._dead(ev, str(e))
                continue
            except PanelAuthError:
                raise
            self._drop(ev["seq"])
            sent += 1
        return sent
