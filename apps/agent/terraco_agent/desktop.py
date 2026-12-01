"""Agente com janelas, sem terminal: ``pythonw -m terraco_agent app``.

Roda o serviço em segundo plano e só aparece quando precisa do operador: código de conexão ou fotos de um projeto novo.
Versão provisória em Tkinter (já vem com o Python); a interface definitiva da T1.5 é em PySide6.
"""
from __future__ import annotations

import json
import logging
import logging.handlers
import os
import threading
import time
import tkinter as tk
import webbrowser
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

from . import photo_import, sysinfo
from .client import PanelAuthError, PanelClient, PanelRejected, PanelUnavailable
from .config import ConfigStore
from .service import AgentService

log = logging.getLogger("terraco.agent")

STAGE_LABELS = {
    "photo_check": "Checagem das fotos", "align": "Alinhamento", "optimize": "Otimização", "point_cloud": "Nuvem de pontos",
    "classify_ground": "Classificação do solo", "dtm": "Modelo do terreno", "dsm": "Modelo da superfície",
    "contours": "Curvas de nível", "orthomosaic": "Ortomosaico", "vegetation_index": "Índice de vegetação",
    "export": "Exportação", "deliver": "Envio ao cliente",
}
SNOOZE_S = 600
_FALLBACK_COLORS: dict[str, str] = {}


def load_colors() -> dict[str, str]:
    """Cores só pelos tokens (regra 1). Sem o arquivo, ficam as cores padrão do Windows."""
    try:
        tokens = Path(__file__).resolve().parents[3] / "design" / "tokens.json"
        return json.loads(tokens.read_text(encoding="utf-8"))["dark"]
    except (OSError, ValueError, KeyError):
        return _FALLBACK_COLORS


class SingleInstance:
    """Trava de arquivo: dois agentes na mesma fila mexeriam no mesmo projeto do Metashape."""

    def __init__(self, home: Path):
        self._f = open(home / "app.lock", "a+b")

    def acquire(self) -> bool:
        try:
            if os.name == "nt":
                import msvcrt

                self._f.seek(0)
                msvcrt.locking(self._f.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(self._f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except OSError:
            return False


class AgentWorker:
    """O serviço numa thread própria, com as suas conexões. Reinicia sozinho se cair por erro inesperado."""

    RETRY_S = 30

    def __init__(self, home: Path):
        self.home = home
        self.thread: threading.Thread | None = None
        self.auth_failed = False
        self.online = True
        self._died_at = 0.0
        self._stop = threading.Event()

    @property
    def running(self) -> bool:
        return bool(self.thread and self.thread.is_alive())

    def ensure_running(self) -> None:
        if self.running or self.auth_failed or time.monotonic() - self._died_at < self.RETRY_S and self._died_at:
            return
        self._stop = threading.Event()
        self.thread = threading.Thread(target=self._run, name="terraco-agente", daemon=True)
        self.thread.start()

    def _run(self) -> None:
        svc = None
        try:
            svc = AgentService(self.home)
            self.link = svc.link
            svc.serve_forever(self._stop)
            self.auth_failed = svc.link.auth_failed
        except PanelAuthError:
            self.auth_failed = True
        except Exception:  # noqa: BLE001 - o agente não pode morrer calado
            log.exception("O agente parou; tentando de novo em %s s", self.RETRY_S)
        finally:
            self._died_at = time.monotonic()
            self._stop.set()
            if svc is not None:
                svc.close()

    def reset(self) -> None:
        self.auth_failed, self._died_at = False, 0.0


class App:
    def __init__(self, home: str | Path | None = None, *, root: tk.Tk | None = None, worker: AgentWorker | None = None,
                 ask_files=filedialog.askopenfilenames, ask_yes_no=messagebox.askyesno, show_error=messagebox.showerror,
                 client_factory=lambda url: PanelClient(url, None, timeout=90)):
        self.cfgs = ConfigStore(home)
        self.home = self.cfgs.home
        self.root = root or tk.Tk()
        self.root.withdraw()
        self.worker = worker or AgentWorker(self.home)
        self.ask_files, self.ask_yes_no, self.show_error = ask_files, ask_yes_no, show_error
        self.client_factory = client_factory
        self.colors = load_colors()
        self.queue = AgentService(self.home)  # só lê a fila local e registra a pasta das fotos
        self.windows: dict[str, tk.Toplevel] = {}
        self.snoozed: dict[str, float] = {}
        self.busy = False  # um diálogo ou uma cópia por vez
        self.copying: dict = {}

    # --- janelas ---------------------------------------------------------------------------------
    def _color(self, **kw: str) -> dict[str, str]:
        return {option: self.colors[token] for option, token in kw.items() if token in self.colors}

    def _window(self, key: str, title: str, on_close) -> tuple[tk.Toplevel, tk.Frame]:
        self._close(key)
        win = tk.Toplevel(self.root, **self._color(bg="surface"))
        win.title(title)
        win.resizable(False, False)
        win.protocol("WM_DELETE_WINDOW", on_close)
        frame = tk.Frame(win, padx=24, pady=20, **self._color(bg="surface"))
        frame.pack(fill="both", expand=True)
        self.windows[key] = win
        win.attributes("-topmost", True)
        win.after(600, lambda: win.winfo_exists() and win.attributes("-topmost", False))
        return win, frame

    def _close(self, key: str) -> None:
        win = self.windows.pop(key, None)
        if win is not None and win.winfo_exists():
            win.destroy()

    def _label(self, parent, text: str, *, size: int = 10, bold: bool = False, token: str = "text", **kw) -> tk.Label:
        lb = tk.Label(parent, text=text, justify="left", anchor="w", wraplength=400, font=("Segoe UI", size, "bold" if bold else "normal"),
                      **self._color(bg="surface", fg=token), **kw)
        lb.pack(fill="x", pady=(0, 8))
        return lb

    def _button(self, parent, text: str, command, *, primary: bool = False) -> tk.Button:
        colors = self._color(bg="brand", fg="brand_fg", activebackground="brand_hover", activeforeground="brand_fg") if primary \
            else self._color(bg="surface_sunken", fg="text", activebackground="border", activeforeground="text")
        b = tk.Button(parent, text=text, command=command, relief="flat", padx=16, pady=6, cursor="hand2", font=("Segoe UI", 10), **colors)
        b.pack(side="right", padx=(8, 0))
        return b

    def _row(self, parent) -> tk.Frame:
        row = tk.Frame(parent, **self._color(bg="surface"))
        row.pack(fill="x", pady=(12, 0))
        return row

    # --- conectar (A1) ------------------------------------------------------------------------------
    def show_pairing(self, reason: str = "") -> None:
        def later():
            self.snoozed["pair"] = time.monotonic()
            self._close("pair")

        win, f = self._window("pair", "Aeromi — Conectar", later)
        self._label(f, "Conectar esta máquina ao painel", size=14, bold=True)
        if reason:
            self._label(f, reason, token="warning")
        self._label(f, "No painel: Máquinas > Conectar máquina. Digite ou cole o código de 6 dígitos.", token="text_secondary")
        code = tk.StringVar()
        entry = tk.Entry(f, textvariable=code, font=("Consolas", 20), justify="center", width=10, relief="flat", bd=6,
                         **self._color(bg="surface_sunken", fg="text", insertbackground="text"))
        entry.pack(pady=4)
        status = self._label(f, "", token="text_muted")
        row = self._row(f)
        result: dict = {}

        def connect():
            digits = "".join(c for c in code.get() if c.isdigit())
            if len(digits) != 6:
                status.config(text="O código tem 6 dígitos.")
                return
            button.config(state="disabled")
            status.config(text="Conectando… o painel pode levar até um minuto para acordar.")
            threading.Thread(target=self._pair, args=(digits, result), daemon=True).start()
            wait()

        def wait():
            if not win.winfo_exists():
                return
            if not result:
                win.after(200, wait)
            elif result.get("ok"):
                self._close("pair")
                self.worker.reset()
                self.snoozed.pop("pair", None)
                self.show_status()
            else:
                status.config(text=result["error"])
                result.clear()
                button.config(state="normal")

        button = self._button(row, "Conectar", connect, primary=True)
        self._button(row, "Depois", later)
        entry.bind("<Return>", lambda _e: connect())
        entry.focus_set()

    def _pair(self, code: str, result: dict) -> None:
        svc = None
        try:
            cfg = self.cfgs.load()
            svc = AgentService(self.home, config=cfg, client=self.client_factory(cfg.panel_url))
            svc.pair(code, os.environ.get("COMPUTERNAME"))
            result["ok"] = True
        except PanelUnavailable:
            result["error"] = "O painel não respondeu. Confira a internet e tente de novo."
        except (PanelRejected, PanelAuthError) as e:
            log.warning("Pareamento recusado: %s", e)
            result["error"] = "Código recusado. Gere um código novo no painel e tente de novo."
        except Exception:  # noqa: BLE001
            log.exception("Falha ao conectar")
            result["error"] = "Não consegui conectar. Veja o arquivo agent.log."
        finally:
            if svc is not None:
                svc.close()

    # --- adicionar fotos -------------------------------------------------------------------------------
    def show_photo_request(self, project: dict) -> None:
        pid = project["project_id"]

        def later():
            self.snoozed[pid] = time.monotonic()
            self._close("photos")

        win, f = self._window("photos", "Aeromi — Adicionar fotos", later)
        win.project_id = pid
        self._label(f, f"Projeto “{project['name']}”", size=14, bold=True)
        self._label(f, "Conecte o cartão do drone, clique em Adicionar fotos e selecione todas (Ctrl+A). "
                       "O Aeromi copia para este computador e começa a processar sozinho.", token="text_secondary")
        row = self._row(f)
        self._button(row, "Adicionar fotos", lambda: self.add_photos(project), primary=True)
        self._button(row, "Depois", later)

    def _choose_photos(self, parent) -> list[Path]:
        last = self.queue.store.kv_get("last_photo_dir")
        start = photo_import.drone_card_dir() or (Path(last) if last and Path(last).is_dir() else Path.home() / "Pictures")
        chosen: list[Path] = []
        while True:
            picked = self.ask_files(parent=parent, title="Adicionar fotos (Ctrl+A seleciona todas)", initialdir=str(start),
                                    filetypes=[("Fotos JPG", "*.jpg *.jpeg")])
            if not picked:
                return chosen
            chosen = photo_import.only_photos([*chosen, *picked])
            start = Path(picked[0]).parent
            if not self.ask_yes_no("Aeromi", f"{len(chosen)} fotos selecionadas.\n\nAdicionar fotos de outra pasta também?\n"
                                              "Responda Não para importar agora.", parent=parent, default="no"):
                return chosen

    def add_photos(self, project: dict) -> None:
        if self.busy:
            return
        self.busy = True
        win = self.windows.get("photos")
        try:
            files = self._choose_photos(win)
            if not files:
                self.busy = False
                return
            self.queue.store.kv_set("last_photo_dir", str(files[0].parent))
            self._start_copy(project, files)
        except Exception:
            self.busy = False
            raise

    def _start_copy(self, project: dict, files: list[Path]) -> None:
        dest = photo_import.destination(project["name"], project["project_id"])
        state = self.copying = {"done": 0, "total": 1, "name": "", "finished": False, "error": None, "count": len(files)}

        def run():
            try:
                photo_import.import_photos(files, dest, lambda d, t, n: state.update(done=d, total=t, name=n))
            except photo_import.ImportFailed as e:
                state["error"] = str(e)
            except Exception:  # noqa: BLE001
                log.exception("Falha ao importar")
                state["error"] = "Não consegui importar as fotos. Veja o arquivo agent.log."
            finally:
                state["finished"] = True

        win, f = self._window("photos", "Aeromi — Importando fotos", lambda: None)  # não fecha no meio da cópia
        win.project_id = project["project_id"]
        self._label(f, f"Copiando {len(files)} fotos", size=14, bold=True)
        bar = ttk.Progressbar(f, length=400, maximum=100)
        bar.pack(pady=4)
        text = self._label(f, "Não retire o cartão.", token="text_secondary")
        threading.Thread(target=run, daemon=True).start()

        def poll():
            if not state["finished"]:
                bar["value"] = 100 * state["done"] / max(state["total"], 1)
                text.config(text=f"Não retire o cartão. {state['name']}")
                self.root.after(200, poll)
                return
            self._close("photos")
            self.busy = False
            if state["error"]:
                self.show_error("Aeromi", state["error"])
                return
            self.queue.set_project_folder(project["project_id"], dest, project["name"])
            log.info("%s fotos importadas para %s", state["count"], dest)
            self.show_status()

        poll()

    # --- situação (A2 resumida) -----------------------------------------------------------------------------
    def status_text(self) -> str:
        cfg = self.cfgs.load()
        if not cfg.paired:
            return "✖ Esta máquina ainda não está conectada ao painel."
        lines = ["✖ O painel não reconhece mais esta máquina." if self.worker.auth_failed else
                 f"✔ Conectada: {cfg.machine_name} → {cfg.org_name or 'sua conta'}"]
        link = getattr(self.worker, "link", None)
        if link is not None and not link.online:
            lines.append("⚠ Sem resposta do painel. O processamento continua e é enviado depois.")
        running = self.queue.store.jobs("running")
        for j in running:
            name = j["payload"].get("project_name") or "projeto"
            lines.append(f"▶ {name}: {STAGE_LABELS.get(j['stage'], j['stage'])} — {j['progress'] or 0:.0f}%")
        waiting = self.queue.waiting_for_folder()
        for p in waiting:
            lines.append(f"⚠ {p['name']}: esperando as fotos")
        if not running and not waiting:
            done = [j for j in self.queue.store.jobs() if j["status"] in ("done", "failed", "skipped")]
            last = max(done, key=lambda j: j["updated_at"], default=None)
            if last and last["status"] == "failed":
                lines.append(f"✖ {STAGE_LABELS.get(last['stage'], last['stage'])} falhou: {last['error']}")
            lines.append("● Aguardando projeto. Crie um no painel (Novo projeto).")
        return "\n".join(lines)

    def show_status(self) -> None:
        win, f = self._window("status", "Aeromi", lambda: self._close("status"))
        self._label(f, "Aeromi", size=14, bold=True)
        body = self._label(f, self.status_text())
        self._label(f, "Pode fechar esta janela: o Aeromi continua em segundo plano.", token="text_muted")
        row = self._row(f)

        def photos():
            waiting = self.queue.waiting_for_folder()
            if waiting:
                self.snoozed.pop(waiting[0]["project_id"], None)
                self.show_photo_request(waiting[0])
            else:
                webbrowser.open(self.cfgs.load().panel_url)

        main = self._button(row, "", photos, primary=True)
        self._button(row, "Encerrar", self.quit)
        if not self.cfgs.load().paired or self.worker.auth_failed:
            self._button(row, "Conectar", self.show_pairing)

        def refresh():
            if win.winfo_exists():
                body.config(text=self.status_text())
                main.config(text="Adicionar fotos" if self.queue.waiting_for_folder() else "Abrir painel")
                win.after(1500, refresh)

        refresh()

    def quit(self) -> None:
        running = self.queue.store.jobs("running")
        text = "Há um processamento em andamento. Ele para agora e recomeça da etapa atual na próxima vez.\n\nEncerrar?" if running \
            else "Sem o Aeromi aberto, nenhum projeto é processado.\n\nEncerrar?"
        if not self.ask_yes_no("Aeromi", text, default="no"):
            return
        for j in running:
            sysinfo.terminate_pid(j["pid"])
        self.root.quit()

    # --- laço --------------------------------------------------------------------------------------------
    def step(self) -> None:
        flag = self.home / "app.show"
        if flag.exists():
            flag.unlink(missing_ok=True)
            self.snoozed.clear()
            self.show_status()
        if self.busy:
            return
        now = time.monotonic()
        if not self.cfgs.load().paired or self.worker.auth_failed:
            if "pair" not in self.windows and now - self.snoozed.get("pair", -SNOOZE_S) >= SNOOZE_S:
                self.show_pairing("O painel não reconhece mais esta máquina. Conecte de novo." if self.worker.auth_failed else "")
            return
        self.worker.ensure_running()
        waiting = self.queue.waiting_for_folder()
        win = self.windows.get("photos")
        if win is not None:
            if win.project_id not in {p["project_id"] for p in waiting}:
                self._close("photos")
            return
        for p in waiting:
            if now - self.snoozed.get(p["project_id"], -SNOOZE_S) >= SNOOZE_S:
                self.show_photo_request(p)
                break

    def _loop(self) -> None:
        try:
            self.step()
        except Exception:  # noqa: BLE001
            log.exception("Erro na janela do agente")
        self.root.after(2000, self._loop)

    def run(self) -> None:
        self._loop()
        self.root.mainloop()


def setup_logging(home: Path) -> None:
    handler = logging.handlers.RotatingFileHandler(home / "agent.log", maxBytes=2_000_000, backupCount=3, encoding="utf-8")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", handlers=[handler], force=True)


def main(home: str | Path | None = None, *, show: bool = False) -> int:
    cfgs = ConfigStore(home)
    setup_logging(cfgs.home)
    lock = SingleInstance(cfgs.home)
    if not lock.acquire():
        if show:  # já está rodando: pede para a janela aparecer
            (cfgs.home / "app.show").write_text("1")
        return 0
    (cfgs.home / "app.show").unlink(missing_ok=True)
    app = App(cfgs.home)
    if show and cfgs.load().paired:
        app.show_status()
    log.info("Aeromi iniciado")
    app.run()
    log.info("Aeromi encerrado")
    return 0
