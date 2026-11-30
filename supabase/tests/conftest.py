"""Sobe um banco limpo, aplica auth_stub + migrações + seed e entrega ajudantes para agir como cada usuário.

Precisa de um Postgres acessível. Variável TERRACO_TEST_PG com o DSN de um superusuário
(padrão: socket em /tmp/pgdata, porta 54329). Sem Postgres, os testes são pulados.
"""
from __future__ import annotations

import contextlib
import os
import uuid
from pathlib import Path

import psycopg
import pytest

ROOT = Path(__file__).resolve().parents[1]
BASE_DSN = os.environ.get("TERRACO_TEST_PG", "host=/tmp/pgdata port=54329 user=postgres dbname=postgres")


def _dsn(db: str) -> str:
    return BASE_DSN.replace("dbname=postgres", f"dbname={db}")


@pytest.fixture(scope="session")
def dbname():
    try:
        admin = psycopg.connect(BASE_DSN, autocommit=True)
    except psycopg.OperationalError as e:
        pytest.skip(f"Sem Postgres para testar as migrações: {e}")
    name = "terraco_test_" + uuid.uuid4().hex[:8]
    admin.execute(f'create database "{name}"')
    with psycopg.connect(_dsn(name), autocommit=True) as c:
        for f in [ROOT / "tests" / "auth_stub.sql", *sorted((ROOT / "migrations").glob("*.sql")), ROOT / "seed.sql"]:
            c.execute(f.read_text(encoding="utf-8"))
    yield name
    admin.execute(f'drop database if exists "{name}" with (force)')
    admin.close()


class DB:
    def __init__(self, dsn: str):
        self.dsn = dsn
        self.conn = psycopg.connect(dsn, autocommit=True)

    def admin(self, sql: str, params=()):
        """Como superusuário (o servidor com a chave de serviço): ignora RLS."""
        cur = self.conn.execute(sql, params)
        return cur.fetchall() if cur.description else None

    @contextlib.contextmanager
    def as_user(self, uid: str | None, role: str = "authenticated"):
        """Transação que age como ``role`` com auth.uid() = uid e sempre desfaz no fim."""
        self.conn.execute("begin")
        try:
            self.conn.execute(f"set local role {role}")
            self.conn.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid or "",))
            yield self.conn
        finally:
            self.conn.execute("rollback")

    def q(self, uid, sql, params=(), role="authenticated"):
        with self.as_user(uid, role) as c:
            cur = c.execute(sql, params)
            return cur.fetchall() if cur.description else cur.rowcount

    def user(self, email: str) -> str:
        return self.admin("insert into auth.users(email) values (%s) returning id::text", (email,))[0][0]


@pytest.fixture(scope="session")
def db(dbname):
    d = DB(_dsn(dbname))
    yield d
    d.conn.close()


@pytest.fixture(scope="session")
def world(db):
    """Duas empresas isoladas (A e B), uma revendedora (R) mãe de A, e usuários de cada papel."""
    w: dict = {}
    for k in ("a_owner", "a_admin", "a_op", "a_view", "b_owner", "r_owner", "outsider"):
        w[k] = db.user(f"{k}@teste.com")

    def org(name, parent=None, plan="basico"):
        return db.admin("insert into public.organizations(name, parent_org_id, plan) values (%s,%s,%s) returning id::text", (name, parent, plan))[0][0]

    w["R"] = org("Revenda R", plan="revenda")
    w["A"] = org("Empresa A", parent=w["R"], plan="empresa")
    w["B"] = org("Empresa B", plan="empresa")
    for uid, oid, role in [(w["a_owner"], w["A"], "owner"), (w["a_admin"], w["A"], "admin"), (w["a_op"], w["A"], "operator"),
                           (w["a_view"], w["A"], "viewer"), (w["b_owner"], w["B"], "owner"), (w["r_owner"], w["R"], "owner")]:
        db.admin("insert into public.memberships(org_id,user_id,role) values (%s,%s,%s)", (oid, uid, role))
        db.admin("insert into public.profiles_user(id, full_name) values (%s,%s) on conflict do nothing", (uid, f"Nome {role}"))
    for key in ("A", "B", "R"):
        o = w[key]
        db.admin("insert into public.subscriptions(org_id, plan, machines_limit, status) values (%s,'empresa',3,'active')", (o,))
        cl = db.admin("insert into public.clients(org_id, name) values (%s,%s) returning id::text", (o, f"Cliente {key}"))[0][0]
        m = db.admin("insert into public.machines(org_id,name,license_status,agent_token_hash) values (%s,%s,'active',%s) returning id::text", (o, f"PC-{key}", f"hash-{key}"))[0][0]
        pr = db.admin("insert into public.processing_profiles(org_id,name,params) values (%s,%s,'{}') returning id::text", (o, f"Perfil {key}"))[0][0]
        p = db.admin("insert into public.projects(org_id,client_id,machine_id,profile_id,name) values (%s,%s,%s,%s,%s) returning id::text", (o, cl, m, pr, f"Projeto {key}"))[0][0]
        j = db.admin("insert into public.jobs(project_id,stage) values (%s,'align') returning id::text", (p,))[0][0]
        db.admin("insert into public.alerts(project_id,job_id,code,severity,title,message) values (%s,%s,'NO_GCP','info','t','m')", (p, j))
        db.admin("insert into public.outputs(project_id,type,filename) values (%s,'preview_png','a.webp')", (p,))
        db.admin("insert into public.deliveries(project_id,expires_at) values (%s, now() + interval '7 days')", (p,))
        db.admin("insert into public.audit_log(org_id,action) values (%s,'teste')", (o,))
        w[f"proj_{key}"], w[f"client_{key}"], w[f"machine_{key}"], w[f"profile_{key}"] = p, cl, m, pr
    return w
