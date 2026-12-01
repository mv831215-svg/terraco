"""Fila local em SQLite: sobrevive a reinício e à queda de energia. Só o agente mexe nela."""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
  job_id TEXT PRIMARY KEY, project_id TEXT, stage TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','done','failed','skipped')),
  attempt INTEGER NOT NULL DEFAULT 1, payload TEXT NOT NULL, pid INTEGER, progress REAL DEFAULT 0, eta_seconds INTEGER,
  error TEXT, position INTEGER NOT NULL DEFAULT 0, created_at REAL NOT NULL, updated_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS projects (
  project_id TEXT PRIMARY KEY, name TEXT NOT NULL, local_path TEXT NOT NULL, profile_id TEXT, crs_epsg INTEGER, created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
"""


class Store:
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

    def _row(self, r: sqlite3.Row | None) -> dict[str, Any] | None:
        if r is None:
            return None
        d = dict(r)
        d["payload"] = json.loads(d["payload"])
        return d

    # --- jobs ---------------------------------------------------------------------------------
    def enqueue(self, spec: dict[str, Any]) -> dict[str, Any]:
        """Guarda o job (idempotente por job_id: não reabre um job já concluído)."""
        now = time.time()
        with self._lock:
            cur = self._db.execute("SELECT * FROM jobs WHERE job_id=?", (spec["id"],)).fetchone()
            if cur:
                return self._row(cur)
            pos = (self._db.execute("SELECT COALESCE(MAX(position),0)+1 FROM jobs").fetchone()[0])
            self._db.execute(
                "INSERT INTO jobs(job_id,project_id,stage,status,attempt,payload,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
                (spec["id"], spec.get("project_id"), spec["stage"], "queued", int(spec.get("attempt", 1)), json.dumps(spec), pos, now, now),
            )
            return self.get_job(spec["id"])

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            return self._row(self._db.execute("SELECT * FROM jobs WHERE job_id=?", (job_id,)).fetchone())

    def jobs(self, status: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            q, a = ("SELECT * FROM jobs WHERE status=? ORDER BY position", (status,)) if status else ("SELECT * FROM jobs ORDER BY position", ())
            return [self._row(r) for r in self._db.execute(q, a).fetchall()]

    def next_queued(self) -> dict[str, Any] | None:
        with self._lock:
            return self._row(self._db.execute("SELECT * FROM jobs WHERE status='queued' ORDER BY position LIMIT 1").fetchone())

    def update_job(self, job_id: str, **fields: Any) -> None:
        if not fields:
            return
        fields["updated_at"] = time.time()
        with self._lock:
            sets = ",".join(f"{k}=?" for k in fields)
            self._db.execute(f"UPDATE jobs SET {sets} WHERE job_id=?", (*fields.values(), job_id))

    def mark_running(self, job_id: str, pid: int | None = None) -> None:
        self.update_job(job_id, status="running", pid=pid, progress=0.0, error=None)

    def finish_job(self, job_id: str, status: str, error: str | None = None) -> None:
        self.update_job(job_id, status=status, error=error, pid=None, progress=100.0 if status in ("done", "skipped") else None)

    def requeue(self, job_id: str, bump_attempt: bool = True) -> None:
        with self._lock:
            job = self.get_job(job_id)
            if job:
                self.update_job(job_id, status="queued", pid=None, attempt=job["attempt"] + (1 if bump_attempt else 0), progress=0.0)

    def drop_job(self, job_id: str) -> None:
        with self._lock:
            self._db.execute("DELETE FROM jobs WHERE job_id=? AND status='queued'", (job_id,))

    def drop_pending(self) -> None:
        """Pareamento novo: etapas pendentes da conta anterior não existem mais no painel."""
        with self._lock:
            self._db.execute("DELETE FROM jobs WHERE status IN ('queued','running')")

    def reorder(self, job_id: str, new_position: int) -> None:
        """Move um job dentro da fila (arrastar para reordenar, tela W6)."""
        with self._lock:
            q = [j["job_id"] for j in self.jobs("queued")]
            if job_id not in q:
                return
            q.remove(job_id)
            q.insert(max(0, min(new_position, len(q))), job_id)
            base = self._db.execute("SELECT COALESCE(MIN(position),0) FROM jobs WHERE status='queued'").fetchone()[0]
            for i, jid in enumerate(q):
                self.update_job(jid, position=base + i)

    # --- projetos locais ---------------------------------------------------------------------------
    def save_project(self, project_id: str, name: str, local_path: str, profile_id: str | None = None, crs_epsg: int | None = None) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO projects(project_id,name,local_path,profile_id,crs_epsg,created_at) VALUES(?,?,?,?,?,?) "
                "ON CONFLICT(project_id) DO UPDATE SET name=excluded.name, local_path=excluded.local_path, profile_id=excluded.profile_id, crs_epsg=excluded.crs_epsg",
                (project_id, name, local_path, profile_id, crs_epsg, time.time()),
            )

    def get_project(self, project_id: str) -> dict[str, Any] | None:
        with self._lock:
            r = self._db.execute("SELECT * FROM projects WHERE project_id=?", (project_id,)).fetchone()
            return dict(r) if r else None

    # --- chave/valor ---------------------------------------------------------------------------
    def kv_get(self, k: str, default: str | None = None) -> str | None:
        with self._lock:
            r = self._db.execute("SELECT v FROM kv WHERE k=?", (k,)).fetchone()
            return r["v"] if r else default

    def kv_set(self, k: str, v: str) -> None:
        with self._lock:
            self._db.execute("INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, v))
