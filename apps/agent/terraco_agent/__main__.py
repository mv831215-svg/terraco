"""python -m terraco_agent <comando>: app | pair | run | once | status | new-project"""
from __future__ import annotations

import argparse
import json
import logging
import os
import sys

from .config import ConfigStore
from .service import AgentService


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="terraco_agent", description="Agente local do Aeromi")
    ap.add_argument("--home", help="pasta de dados do agente (padrão: %%APPDATA%%\\Terraco)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pair", help="conecta esta máquina ao painel com o código de 6 dígitos")
    p.add_argument("code")
    p.add_argument("--panel", help="endereço do painel (ex.: http://localhost:3000)")
    p.add_argument("--name", help="nome da máquina")
    p.add_argument("--dry-run", action="store_true", help="Metashape simulado (sem Agisoft)")
    for name in ("run", "once"):
        r = sub.add_parser(name, help="serviço contínuo" if name == "run" else "processa a fila uma vez e sai")
        r.add_argument("--dry-run", action="store_true")
        r.add_argument("--panel")
    g = sub.add_parser("app", help="agente em segundo plano com janelas (use com pythonw; não precisa de terminal)")
    g.add_argument("--show", action="store_true", help="abre a janela de situação")
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--panel")
    ls = sub.add_parser("local-setup", help="programa instalado: conecta ao painel local (usa --code se precisar)")
    ls.add_argument("--panel", required=True)
    ls.add_argument("--code", required=True)
    ls.add_argument("--work-dir", required=True)
    ls.add_argument("--dry-run", action="store_true")
    ip = sub.add_parser("import-photos", help="copia as fotos (lista JSON na entrada padrão) e registra no projeto")
    ip.add_argument("project_id")
    ip.add_argument("--name", required=True)
    sub.add_parser("photo-source", help="pasta sugerida para escolher as fotos (cartão do drone, se houver)")
    sub.add_parser("spray-detect", help="aplicação localizada: procura manchas no mapa (pedido JSON na entrada padrão)")
    sub.add_parser("status")
    sub.add_parser("waiting", help="lista (JSON) os projetos que esperam a pasta das fotos")
    f = sub.add_parser("folder", help="escolhe a pasta das fotos de um projeto criado no painel")
    f.add_argument("project_id")
    f.add_argument("path")
    n = sub.add_parser("new-project", help="projeto novo nesta máquina (A3)")
    n.add_argument("folder")
    n.add_argument("--name", required=True)
    n.add_argument("--profile", default="topografia_plana")
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    cs = ConfigStore(a.home)
    cfg = cs.load()
    if getattr(a, "panel", None):
        cfg.panel_url = a.panel
    if getattr(a, "dry_run", False):
        cfg.dry_run = True
    if getattr(a, "work_dir", None):
        cfg.work_dir = a.work_dir
    if a.cmd not in ("import-photos", "photo-source", "spray-detect"):  # não disputar o config.json com o serviço que está rodando
        cs.save(cfg)
    if a.cmd == "app":
        from . import desktop

        return desktop.main(a.home, show=a.show)
    if a.cmd in ("local-setup", "import-photos", "photo-source", "spray-detect"):
        from . import local

        return local.run(a, cs, cfg)
    svc = AgentService(a.home, config=cfg)
    try:
        if a.cmd == "pair":
            data = svc.pair(a.code, a.name)
            print(f"Conectada: {svc.config.machine_name} → {svc.config.org_name or data.get('org', {}).get('name', '')}")
        elif a.cmd == "status":
            mi = svc.metashape_info()
            print(json.dumps({"pareada": svc.config.paired, "painel": svc.config.panel_url, "maquina": svc.config.machine_name,
                              "metashape": mi.__dict__, "fila": [(j["stage"], j["status"]) for j in svc.store.jobs()],
                              "aguardando_pasta": svc.waiting_for_folder(),
                              "outbox": svc.outbox.count()}, ensure_ascii=False, indent=2))
        elif a.cmd == "waiting":
            print(json.dumps(svc.waiting_for_folder(), ensure_ascii=False))
        elif a.cmd == "folder":
            svc.set_project_folder(a.project_id, a.path)
            print("Pasta registrada.")
        elif a.cmd == "new-project":
            print(json.dumps(svc.create_project(a.folder, a.name, a.profile), ensure_ascii=False))
        else:
            if not svc.config.paired:
                print("Esta máquina ainda não está pareada. Use: python -m terraco_agent pair <código>", file=sys.stderr)
                return 1
            (cs.home / "agent.pid").write_text(str(os.getpid()))
            svc.recover()
            if a.cmd == "once":
                while svc.tick(force_poll=True) is not None:  # busca no painel e processa até acabar o trabalho
                    pass
            else:
                try:
                    svc.serve_forever()
                except KeyboardInterrupt:
                    pass
    finally:
        svc.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
