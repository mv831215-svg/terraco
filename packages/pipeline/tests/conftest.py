"""Fixtures compartilhadas: MDT sintético (cone + ruído) gravado como GeoTIFF com georreferência."""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

from terraco_pipeline.dev.terrain_factory import make_cone, write_geotiff  # noqa: F401  (reexportado para os testes)
from terraco_pipeline.profiles import get_profile

REPO = Path(__file__).resolve().parents[3]


@pytest.fixture(scope="session")
def contour_params():
    return get_profile("topografia_plana").stage_params("contours")


@pytest.fixture()
def cone_tif(tmp_path):
    p = tmp_path / "cone.tif"
    write_geotiff(p, make_cone())
    return p


@pytest.fixture(scope="session")
def reference_module():
    spec = importlib.util.spec_from_file_location("curvas_limpas_ref", REPO / "reference" / "curvas_limpas.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
