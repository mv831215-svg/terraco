"""Importação das fotos: copia do cartão do drone (ou de qualquer pasta) para este computador.

Nada sobe para a nuvem (regra 6). A cópia vai primeiro para uma pasta ``.parcial``: se o cartão for retirado no meio,
o projeto não começa com fotos faltando.
"""
from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path
from typing import Callable, Iterable

from terraco_pipeline.naming import safe_project_name

PHOTO_EXTS = (".jpg", ".jpeg")
_CHUNK = 4 * 1024 * 1024


class ImportFailed(Exception):
    """Mensagem pronta para o operador (pt-BR)."""


def photos_root() -> Path:
    """Fora de Documentos/Imagens, que costumam ser sincronizados com a nuvem."""
    return Path(os.environ.get("TERRACO_PHOTOS_DIR") or Path.home() / "AeromiFotos")


def drone_card_dir() -> Path | None:
    """Pasta das fotos mais recentes num cartão de memória (unidade removível com DCIM), se houver."""
    if not sys.platform.startswith("win"):
        return None
    import ctypes

    kernel32 = ctypes.windll.kernel32
    mask = kernel32.GetLogicalDrives()
    for i in range(26):
        root = f"{chr(65 + i)}:\\"
        if not mask >> i & 1 or kernel32.GetDriveTypeW(root) != 2:  # 2 = removível
            continue
        dcim = Path(root) / "DCIM"
        try:
            if not dcim.is_dir():
                continue
            subs = [d for d in dcim.iterdir() if d.is_dir() and any(f.suffix.lower() in PHOTO_EXTS for f in d.iterdir())]
            return max(subs, key=lambda d: d.stat().st_mtime) if subs else dcim
        except OSError:
            continue
    return None


def only_photos(paths: Iterable[str | Path]) -> list[Path]:
    """Só JPG, sem repetir o mesmo arquivo."""
    seen: dict[str, Path] = {}
    for raw in paths:
        p = Path(raw)
        if p.suffix.lower() in PHOTO_EXTS and not p.name.startswith("._"):
            seen.setdefault(os.path.normcase(os.path.abspath(p)), p)
    return list(seen.values())


def destination(project_name: str, project_id: str, root: Path | None = None) -> Path:
    base = (root or photos_root()) / f"{safe_project_name(project_name)}_{project_id[:8]}"
    dest, n = base, 2
    while dest.exists() and any(dest.iterdir()):  # importação anterior: não mistura nem apaga
        dest, n = base.with_name(f"{base.name}_{n}"), n + 1
    return dest


def _unique_name(name: str, used: set[str]) -> str:
    """Cartões com várias pastas (100MEDIA, 101MEDIA) repetem nomes."""
    stem, ext = os.path.splitext(name)
    candidate, n = name, 2
    while candidate.lower() in used:
        candidate, n = f"{stem}_{n}{ext}", n + 1
    used.add(candidate.lower())
    return candidate


def import_photos(files: Iterable[str | Path], dest: Path, progress: Callable[[int, int, str], None] | None = None) -> Path:
    """Copia as fotos para ``dest``. ``progress(bytes_copiados, bytes_totais, nome)``."""
    photos = only_photos(files)
    if not photos:
        raise ImportFailed("Nenhuma foto JPG foi selecionada.")
    try:
        total = sum(p.stat().st_size for p in photos)
    except OSError as e:
        raise ImportFailed(f"Não consegui ler as fotos. Confira se o cartão continua conectado.\n{e}") from e
    dest.parent.mkdir(parents=True, exist_ok=True)
    free = shutil.disk_usage(dest.parent).free
    if free < total * 1.05:
        need, have = (f"{n / 1e9:.1f}".replace(".", ",") for n in (total, free))
        raise ImportFailed(f"Falta espaço em disco: as fotos ocupam {need} GB e há {have} GB livres.")
    partial = dest.with_name(dest.name + ".parcial")
    shutil.rmtree(partial, ignore_errors=True)
    partial.mkdir(parents=True)
    done, used = 0, set()
    try:
        for src in photos:
            target = partial / _unique_name(src.name, used)
            with open(src, "rb") as fin, open(target, "wb") as fout:
                while chunk := fin.read(_CHUNK):
                    fout.write(chunk)
                    done += len(chunk)
                    if progress:
                        progress(done, total, src.name)
            if target.stat().st_size != src.stat().st_size:
                raise OSError(f"cópia incompleta de {src.name}")
            shutil.copystat(src, target, follow_symlinks=True)
        if dest.exists():
            dest.rmdir()  # destination() só devolve pasta inexistente ou vazia
        os.replace(partial, dest)
    except OSError as e:
        shutil.rmtree(partial, ignore_errors=True)
        raise ImportFailed(f"A cópia parou. Confira se o cartão continua conectado e tente de novo.\n{e}") from e
    return dest
