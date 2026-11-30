"""Isolamento entre organizações (regra 5). Cada teste age como um usuário real, com o papel `authenticated`."""
from __future__ import annotations

import psycopg
import pytest

BUSINESS = ["clients", "machines", "projects", "jobs", "alerts", "outputs", "deliveries", "audit_log", "subscriptions"]


def orgs_seen(db, uid, table):
    col = "org_id"
    return {r[0] for r in db.q(uid, f"select distinct {col}::text from public.{table}")}


def test_toda_tabela_do_schema_public_tem_rls_ligado_e_forcado(db):
    rows = db.admin("select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace "
                    "where n.nspname='public' and c.relkind='r'")
    assert len(rows) >= 13
    assert [r[0] for r in rows if not (r[1] and r[2])] == []


def test_toda_tabela_com_org_id_tem_politica_de_leitura(db):
    tabelas = {r[0] for r in db.admin("select table_name from information_schema.columns where table_schema='public' and column_name='org_id'")}
    com_politica = {r[0] for r in db.admin("select tablename from pg_policies where schemaname='public' and cmd in ('SELECT','ALL')")}
    assert tabelas and tabelas <= com_politica, tabelas - com_politica


@pytest.mark.parametrize("table", BUSINESS)
def test_cada_empresa_so_ve_as_proprias_linhas(db, world, table):
    assert orgs_seen(db, world["a_owner"], table) == {world["A"]}
    assert orgs_seen(db, world["a_view"], table) <= {world["A"]}
    assert orgs_seen(db, world["b_owner"], table) <= {world["B"]}
    assert db.q(world["outsider"], f"select 1 from public.{table}") == []


def test_usuario_sem_organizacao_e_anonimo_nao_veem_nada(db, world):
    for t in ("organizations", "projects", "memberships", "deliveries"):
        assert db.q(world["outsider"], f"select 1 from public.{t}") == []
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(None, "select 1 from public.projects", role="anon")


def test_organizations_e_memberships(db, world):
    assert {r[0] for r in db.q(world["a_owner"], "select id::text from public.organizations")} == {world["A"]}
    assert {r[0] for r in db.q(world["b_owner"], "select id::text from public.organizations")} == {world["B"]}
    assert {r[0] for r in db.q(world["a_owner"], "select distinct org_id::text from public.memberships")} == {world["A"]}


def test_revendedor_ve_as_filhas_mas_nao_escreve_nelas(db, world):
    assert {r[0] for r in db.q(world["r_owner"], "select id::text from public.organizations")} == {world["R"], world["A"]}  # filha A, nunca B
    assert orgs_seen(db, world["r_owner"], "projects") == {world["R"], world["A"]}
    assert world["B"] not in orgs_seen(db, world["r_owner"], "clients")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["r_owner"], "insert into public.clients(org_id,name) values (%s,'invasor')", (world["A"],))
    assert db.q(world["r_owner"], "update public.projects set name='x' where org_id=%s", (world["A"],)) == 0
    assert db.q(world["r_owner"], "delete from public.projects where org_id=%s", (world["A"],)) == 0
    # a empresa filha não enxerga a mãe
    assert world["R"] not in orgs_seen(db, world["a_owner"], "projects")
    # a lista de equipe da filha não vaza para a revendedora
    assert {r[0] for r in db.q(world["r_owner"], "select distinct org_id::text from public.memberships")} == {world["R"]}


def test_nao_escreve_em_outra_organizacao(db, world):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "insert into public.clients(org_id,name) values (%s,'x')", (world["B"],))
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "insert into public.projects(org_id,name) values (%s,'x')", (world["B"],))
    assert db.q(world["a_owner"], "update public.projects set name='hack' where id=%s", (world["proj_B"],)) == 0
    assert db.q(world["a_owner"], "delete from public.projects where id=%s", (world["proj_B"],)) == 0
    assert db.q(world["a_owner"], "update public.organizations set name='hack' where id=%s", (world["B"],)) == 0
    # mover uma linha própria para a organização alheia também é barrado
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "update public.clients set org_id=%s where id=%s", (world["B"], world["client_A"]))
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "insert into public.memberships(org_id,user_id,role) values (%s,%s,'owner')", (world["B"], world["a_owner"]))


def test_papeis_viewer_operator_admin(db, world):
    A = world["A"]
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_view"], "insert into public.clients(org_id,name) values (%s,'x')", (A,))
    assert db.q(world["a_view"], "update public.projects set name='x' where org_id=%s", (A,)) == 0
    assert db.q(world["a_op"], "insert into public.clients(org_id,name) values (%s,'novo') returning id", (A,))
    assert db.q(world["a_op"], "update public.projects set name='Renomeado' where id=%s", (world["proj_A"],)) == 1
    assert db.q(world["a_op"], "delete from public.projects where id=%s", (world["proj_A"],)) == 0   # apagar é de owner/admin
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_op"], "insert into public.memberships(org_id,user_id,role) values (%s,%s,'viewer')", (A, world["outsider"]))
    assert db.q(world["a_op"], "update public.organizations set brand_name='x' where id=%s", (A,)) == 0
    assert db.q(world["a_admin"], "update public.organizations set brand_name='Marca A', brand_color='#0E7C66' where id=%s", (A,)) == 1
    assert db.q(world["a_admin"], "insert into public.memberships(org_id,user_id,role) values (%s,%s,'viewer')", (A, world["outsider"])) == 1
    with pytest.raises(psycopg.errors.CheckViolation):
        db.q(world["a_owner"], "update public.organizations set brand_color='verde' where id=%s", (A,))


def test_hash_do_token_do_agente_nao_vai_para_o_navegador(db, world):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "select agent_token_hash from public.machines")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "select * from public.machines")
    assert db.q(world["a_owner"], "select id, name, license_status, status, last_seen_at from public.machines")
    assert db.q(world["a_owner"], "update public.machines set name='Marcos-PC' where id=%s", (world["machine_A"],)) == 1   # renomear
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "update public.machines set license_status='active', agent_token_hash='x' where id=%s", (world["machine_A"],))
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "insert into public.machines(org_id,name) values (%s,'x')", (world["A"],))


def test_perfis_do_sistema_sao_so_leitura_e_os_da_empresa_sao_isolados(db, world):
    slugs = lambda uid: {r[0] for r in db.q(uid, "select slug from public.processing_profiles where org_id is null")}  # noqa: E731
    assert len(slugs(world["a_view"])) == 5 and len(slugs(world["b_owner"])) == 5 and len(slugs(world["outsider"])) == 5
    assert db.q(world["a_owner"], "update public.processing_profiles set name='x' where org_id is null") == 0
    assert db.q(world["a_owner"], "delete from public.processing_profiles where org_id is null") == 0
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "insert into public.processing_profiles(org_id,slug,name) values (null,'hack','x')")
    names = {r[0] for r in db.q(world["a_owner"], "select name from public.processing_profiles where org_id is not null")}
    assert names == {"Perfil A"}
    # duplicar um perfil do sistema para a empresa e salvar nova versão
    assert db.q(world["a_owner"], "insert into public.processing_profiles(org_id,name,params,version) values (%s,'Meu perfil','{}',1)", (world["A"],)) == 1
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_op"], "insert into public.processing_profiles(org_id,name) values (%s,'x')", (world["A"],))


def test_gatilhos_de_org_id_e_referencias_cruzadas(db, world):
    # jobs/alerts/outputs/deliveries herdam o org_id do projeto
    row = db.admin("insert into public.jobs(project_id,stage) values (%s,'dtm') returning org_id::text", (world["proj_B"],))[0][0]
    assert row == world["B"]
    with pytest.raises(psycopg.errors.RaiseException):
        db.admin("insert into public.jobs(org_id,project_id,stage) values (%s,%s,'dtm')", (world["A"], world["proj_B"]))
    # projeto de A não pode apontar para cliente, máquina ou perfil de B
    for col, val in (("client_id", world["client_B"]), ("machine_id", world["machine_B"]), ("profile_id", world["profile_B"])):
        with pytest.raises(psycopg.errors.RaiseException):
            db.admin(f"insert into public.projects(org_id,name,{col}) values (%s,'x',%s)", (world["A"], val))
    # perfil do sistema vale para qualquer organização
    sys_id = db.admin("select id::text from public.processing_profiles where slug='agricola'")[0][0]
    assert db.admin("insert into public.projects(org_id,name,profile_id) values (%s,'ok',%s) returning id", (world["A"], sys_id))


def test_check_constraints_do_modelo(db, world):
    A = world["A"]
    for sql in ("insert into public.projects(org_id,name,status) values (%s,'x','inexistente')",
                "insert into public.projects(org_id,name,current_stage) values (%s,'x','etapa_x')",
                "insert into public.machines(org_id,name,license_status) values (%s,'x','pirata')",
                "insert into public.memberships(org_id,user_id,role) select %s, id, 'chefe' from auth.users limit 1",
                "insert into public.organizations(name,plan) values ('x','gratis') returning %s"):
        with pytest.raises(psycopg.errors.CheckViolation):
            db.admin(sql, (A,))
    with pytest.raises(psycopg.errors.CheckViolation):
        db.admin("insert into public.alerts(project_id,code,severity,title,message) values (%s,'X','grave','t','m')", (world["proj_A"],))
    with pytest.raises(psycopg.errors.CheckViolation):
        db.admin("insert into public.jobs(project_id,stage,status) values (%s,'align','pendente')", (world["proj_A"],))
    with pytest.raises(psycopg.errors.CheckViolation):
        db.admin("insert into public.outputs(project_id,type,filename) values (%s,'foto_raw','x')", (world["proj_A"],))
    with pytest.raises(psycopg.errors.CheckViolation):
        db.admin("insert into public.pairing_codes(code,org_id,expires_at) values ('12345',%s,now())", (A,))


def test_token_da_entrega_e_aleatorio_e_unico(db, world):
    toks = [r[0] for r in db.admin("select token from public.deliveries")]
    assert len(toks) >= 3 and len(set(toks)) == len(toks) and all(len(t) == 64 and all(c in "0123456789abcdef" for c in t) for t in toks)


def test_criar_conta_cria_organizacao_dono_e_assinatura(db):
    uid = db.user("novo@teste.com")
    with db.as_user(uid) as c:
        oid = c.execute("select public.create_organization_with_owner('Minha Topografia', 'Fulano')").fetchone()[0]
        assert c.execute("select role from public.memberships where org_id=%s", (oid,)).fetchone()[0] == "owner"
        assert c.execute("select plan, machines_limit, status from public.subscriptions where org_id=%s", (oid,)).fetchone() == ("basico", 1, "trialing")
        assert c.execute("select full_name from public.profiles_user where id=%s", (uid,)).fetchone()[0] == "Fulano"
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(uid, "insert into public.organizations(name) values ('direto')")  # só pela função
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(None, "select public.create_organization_with_owner('x')", role="anon")


def test_codigo_de_pareamento(db, world):
    code = db.q(world["a_owner"], "select public.create_pairing_code(%s)", (world["A"],))[0][0]
    assert len(code) == 6 and code.isdigit()
    with pytest.raises(psycopg.errors.RaiseException):
        db.q(world["a_op"], "select public.create_pairing_code(%s)", (world["A"],))
    with pytest.raises(psycopg.errors.RaiseException):
        db.q(world["a_owner"], "select public.create_pairing_code(%s)", (world["B"],))
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "insert into public.pairing_codes(code,org_id,expires_at) values ('111111',%s,now())", (world["A"],))


def test_revenda_cria_organizacao_cliente_e_audita_o_suporte(db, world):
    with db.as_user(world["r_owner"]) as c:
        child = c.execute("select public.reseller_create_child(%s, 'Cliente Novo', 2)", (world["R"],)).fetchone()[0]
        assert c.execute("select parent_org_id::text, plan from public.organizations where id=%s", (child,)).fetchone() == (world["R"], "empresa")
        ov = c.execute("select name, plan, machines_limit from public.reseller_overview(%s) order by name", (world["R"],)).fetchall()
        assert ("Cliente Novo", "empresa", 2) in ov and any(r[0] == "Empresa A" for r in ov) and all(r[0] != "Empresa B" for r in ov)
        c.execute("select public.log_support_access(%s, 'ajuda com o perfil')", (world["A"],))
        n = c.execute("select count(*) from public.audit_log where action='support.access'").fetchone()[0]
        assert n == 1  # a revendedora vê a linha dela...
        c.execute("select set_config('request.jwt.claim.sub', %s, true)", (world["a_owner"],))  # ...e agora quem é da empresa A
        assert c.execute("select count(*) from public.audit_log where action='support.access'").fetchone()[0] == 1  # a empresa vê que houve acesso
        assert c.execute("select (data->>'by_org') from public.audit_log where action='support.access'").fetchone()[0] == world["R"]
    with pytest.raises(psycopg.errors.RaiseException):
        db.q(world["b_owner"], "select public.reseller_create_child(%s,'x')", (world["R"],))
    with pytest.raises(psycopg.errors.RaiseException):   # B não é revenda
        db.q(world["b_owner"], "select public.reseller_create_child(%s,'x')", (world["B"],))
    with pytest.raises(psycopg.errors.RaiseException):   # só a mãe pode registrar suporte
        db.q(world["b_owner"], "select public.log_support_access(%s)", (world["A"],))
    assert db.q(world["b_owner"], "select * from public.reseller_overview(%s)", (world["R"],)) == []


def test_equipe_so_aparece_para_quem_divide_organizacao(db, world):
    seen = {r[0] for r in db.q(world["a_op"], "select id::text from public.profiles_user")}
    assert world["a_owner"] in seen and world["b_owner"] not in seen
    assert db.q(world["a_op"], "update public.profiles_user set full_name='eu' where id=%s", (world["a_owner"],)) == 0
    assert db.q(world["a_op"], "update public.profiles_user set full_name='eu mesmo' where id=%s", (world["a_op"],)) == 1


def test_audit_log_so_para_administradores_e_sem_escrita(db, world):
    assert db.q(world["a_op"], "select 1 from public.audit_log") == []
    assert db.q(world["a_owner"], "select 1 from public.audit_log")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "delete from public.audit_log")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.q(world["a_owner"], "update public.subscriptions set machines_limit=999")
