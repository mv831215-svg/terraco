import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from gen_seed import build  # noqa: E402
from terraco_pipeline.profiles import get_profile  # noqa: E402


def test_seed_sql_esta_em_dia_com_o_json_de_perfis():
    assert (ROOT / "seed.sql").read_text(encoding="utf-8") == build(), "rode: python supabase/gen_seed.py"


def test_perfis_do_sistema_no_banco_batem_com_o_pacote(db):
    rows = db.admin("select slug, name, params, skip_stages, is_default, version from public.processing_profiles where org_id is null order by created_at, slug")
    assert {r[0] for r in rows} == {"topografia_plana", "topografia_encosta", "agricola", "obra_urbana", "previa_rapida"}
    by = {r[0]: r for r in rows}
    for slug, r in by.items():
        p = get_profile(slug)
        assert r[2] == json.loads(json.dumps(p.params)), slug          # herança já resolvida
        assert list(r[3]) == p.pular and r[5] == 1
    assert by["topografia_plana"][4] is True and sum(r[4] for r in rows) == 1
    assert by["topografia_encosta"][2]["contours"]["intervalo_m"] == 1.0  # veio do pai


def test_semente_pode_rodar_duas_vezes(db):
    before = db.admin("select count(*) from public.processing_profiles where org_id is null")[0][0]
    db.admin((ROOT / "seed.sql").read_text(encoding="utf-8"))
    assert db.admin("select count(*) from public.processing_profiles where org_id is null")[0][0] == before == 5
