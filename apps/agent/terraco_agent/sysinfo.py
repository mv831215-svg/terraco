"""Informações da máquina para o pareamento e o painel (sem dependências obrigatórias)."""
from __future__ import annotations

import os
import platform
import shutil
import socket
import subprocess
import sys
from pathlib import Path

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)  # sem janela preta piscando quando o agente roda sem terminal


def ram_gb() -> float | None:
    try:
        import psutil  # type: ignore

        return round(psutil.virtual_memory().total / 1e9, 1)
    except ImportError:
        pass
    try:
        if sys.platform.startswith("win"):
            import ctypes

            class MEM(ctypes.Structure):
                _fields_ = [("l", ctypes.c_ulong), ("m", ctypes.c_ulong), ("total", ctypes.c_ulonglong)] + [(f"x{i}", ctypes.c_ulonglong) for i in range(5)]

            m = MEM()
            m.l = ctypes.sizeof(MEM)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))  # type: ignore[attr-defined]
            return round(m.total / 1e9, 1)
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemTotal:"):
                return round(int(line.split()[1]) * 1024 / 1e9, 1)
    except Exception:  # noqa: BLE001
        pass
    return None


def cpu_name() -> str:
    try:
        if Path("/proc/cpuinfo").exists():
            for line in Path("/proc/cpuinfo").read_text().splitlines():
                if line.lower().startswith("model name"):
                    return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or platform.machine() or "desconhecida"


def gpu_name() -> str | None:
    exe = shutil.which("nvidia-smi")
    if not exe:
        return None
    try:
        out = subprocess.run([exe, "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True, timeout=5, creationflags=NO_WINDOW)
        name = out.stdout.strip().splitlines()[0].strip() if out.returncode == 0 and out.stdout.strip() else None
        return name or None
    except (OSError, subprocess.SubprocessError):
        return None


def free_disk_gb(path: str | Path) -> float:
    p = Path(path)
    while not p.exists() and p != p.parent:
        p = p.parent
    return round(shutil.disk_usage(p).free / 1e9, 1)


def machine_info(name: str | None, metashape_version: str | None, agent_version: str) -> dict:
    return {
        "name": name or socket.gethostname(),
        "os": f"{platform.system()} {platform.release()}",
        "cpu": cpu_name(),
        "gpu": gpu_name(),
        "ram_gb": ram_gb(),
        "metashape_version": metashape_version,
        "agent_version": agent_version,
    }


def _windows_image(pid: int) -> str | None:
    """Nome do executável de um processo vivo; None se não existe. (No Windows, os.kill(pid, 0) não serve para testar.)"""
    import ctypes
    from ctypes import wintypes

    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.OpenProcess.restype = wintypes.HANDLE
    k.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
    k.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
    k.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = k.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return "" if ctypes.get_last_error() == 5 else None  # 5: existe, mas sem permissão
    try:
        code = wintypes.DWORD()
        if not k.GetExitCodeProcess(handle, ctypes.byref(code)) or code.value != 259:  # 259 = ainda rodando
            return None
        buf, size = ctypes.create_unicode_buffer(1024), wintypes.DWORD(1024)
        return Path(buf.value).name.lower() if k.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)) else ""
    finally:
        k.CloseHandle(handle)


def pid_alive(pid: int | None) -> bool:
    if not pid:
        return False
    if sys.platform.startswith("win"):
        return _windows_image(pid) is not None
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False
    return True


def terminate_pid(pid: int | None) -> None:
    """Encerra um processo de etapa que sobrou de uma execução anterior do agente."""
    if not pid_alive(pid):
        return
    try:
        if sys.platform.startswith("win"):
            # Depois de reiniciar o computador o número pode ser de outro programa: só encerra o que o agente abre.
            if (_windows_image(pid) or "").startswith(("metashape", "python")):
                subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True, creationflags=NO_WINDOW)
        else:
            os.kill(pid, 15)
    except OSError:
        pass
