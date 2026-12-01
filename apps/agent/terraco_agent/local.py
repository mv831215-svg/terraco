"""Comandos usados pelo programa instalado (apps/desktop). As respostas saem em JSON, uma por linha."""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

from . import photo_import, sysinfo
from .client import PanelAuthError, PanelRejected, PanelUnavailable
from .config import AgentConfig, ConfigStore
from .service import AgentService
from .store import Store


def _say(**data) -> None:
    print(json.dumps(data, ensure_ascii=False), flush=True)


def _setup(cs: ConfigStore, cfg: AgentConfig, code: str) -> int:
    pid_file = cs.home / "agent.pid"  # um serviço que sobrou de uma abertura anterior mexeria na mesma fila
    if pid_file.exists():
        old = pid_file.read_text().strip()
        if old.isdigit() and int(old) != os.getpid():
            sysinfo.terminate_pid(int(old))
        pid_file.unlink(missing_ok=True)
    cfg.poll_s = 2.0  # o painel está no mesmo computador: começar logo depois de adicionar as fotos
    svc = AgentService(cs.home, config=cfg)
    try:
        if cfg.paired:
            try:
                svc.heartbeat()
                if svc.link.online:
                    _say(ok=True, paired="mantido")
                    return 0
                _say(error="O painel local não respondeu.")
                return 1
            except PanelAuthError:
                pass
        svc.pair(code, os.environ.get("COMPUTERNAME"))
        svc.heartbeat()  # informa a licença logo, para o "Novo projeto" já estar liberado
        _say(ok=True, paired="novo")
        return 0
    except (PanelUnavailable, PanelRejected, PanelAuthError) as e:
        _say(error=str(e))
        return 1
    finally:
        svc.close()


def _import(cs: ConfigStore, project_id: str, name: str) -> int:
    try:
        files = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        photos = photo_import.only_photos(files)
        dest = photo_import.destination(name, project_id)
        last = [0.0]

        def progress(done: int, total: int, _name: str) -> None:
            if time.monotonic() - last[0] > 0.2 or done >= total:
                last[0] = time.monotonic()
                _say(done=done, total=total)

        photo_import.import_photos(photos, dest, progress)
        svc = AgentService(cs.home)
        try:
            svc.set_project_folder(project_id, dest, name)
            svc.store.kv_set("last_photo_dir", str(photos[0].parent))
        finally:
            svc.close()
        _say(ok=True, count=len(photos), folder=str(dest))
        return 0
    except photo_import.ImportFailed as e:
        _say(error=str(e))
        return 1
    except (OSError, ValueError) as e:
        _say(error=f"Não consegui importar as fotos: {e}")
        return 1


def _spray() -> int:
    """Procura manchas no mapa em alta resolução. Pedido em JSON na entrada padrão; progresso e resultado em linhas JSON."""
    from terraco_pipeline import spray

    try:
        req = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        result = spray.detect(
            Path(req["mbtiles"]), boundary=req.get("boundary"), sensitivity=req.get("sensitivity", "media"),
            min_area_m2=req.get("min_area_m2"), margin_m=req.get("margin_m"),
            progress=lambda p: _say(progress=round(p)),
        )
        _say(ok=True, result=result)
        return 0
    except spray.SprayError as e:
        _say(error=str(e))
        return 1
    except MemoryError:
        _say(error="A área é grande demais para a memória deste computador. Desenhe um talhão menor.")
        return 1
    except Exception as e:  # arquivo corrompido ou pedido inesperado: o programa mostra a mensagem
        _say(error=f"Não consegui procurar as manchas: {e}")
        return 1


def run(args: argparse.Namespace, cs: ConfigStore, cfg: AgentConfig) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    if args.cmd == "spray-detect":
        return _spray()
    if args.cmd == "local-setup":
        return _setup(cs, cfg, args.code)
    if args.cmd == "import-photos":
        return _import(cs, args.project_id, args.name)
    store = Store(cs.home / "queue.sqlite")
    try:
        last = store.kv_get("last_photo_dir")
    finally:
        store.close()
    start = photo_import.drone_card_dir() or (Path(last) if last and Path(last).is_dir() else Path.home() / "Pictures")
    _say(folder=str(start))
    return 0
