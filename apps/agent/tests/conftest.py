from __future__ import annotations

import pytest

from terraco_agent.client import PanelClient
from terraco_agent.config import AgentConfig
from terraco_agent.devserver import FakePanel, make_transport
from terraco_agent.service import AgentService
from terraco_pipeline.dev.photo_factory import grid_flight


@pytest.fixture(autouse=True)
def _no_proxy(monkeypatch):
    monkeypatch.setenv("NO_PROXY", "localhost,127.0.0.1")
    monkeypatch.setenv("no_proxy", "localhost,127.0.0.1")


@pytest.fixture()
def panel():
    return FakePanel()


@pytest.fixture()
def photos(tmp_path):
    grid_flight(tmp_path / "fotos", lines=3, per_line=5)
    return tmp_path / "fotos"


class Env:
    def __init__(self, tmp_path, panel):
        self.tmp_path, self.panel, self.home = tmp_path, panel, tmp_path / "agent"
        self.services: list[AgentService] = []

    def service(self, **cfg) -> AgentService:
        base = dict(panel_url=panel_url(self.panel), dry_run=True, work_dir=str(self.tmp_path / "projetos"), poll_s=0.0,
                    heartbeat_s=0.0, progress_every_s=0.0, machine_name="Marcos-PC")
        base.update(cfg)
        c = AgentConfig(**base)
        client = PanelClient(c.panel_url, c.agent_token, transport=make_transport(self.panel))
        svc = AgentService(self.home, config=c, client=client)
        self.services.append(svc)
        return svc

    def paired(self, **cfg) -> AgentService:
        svc = self.service(**cfg)
        svc.pair(self.panel.new_pairing_code())
        return svc

    def close(self):
        for s in self.services:
            try:
                s.close()
            except Exception:  # noqa: BLE001
                pass


def panel_url(panel):
    return panel.base_url


@pytest.fixture()
def env(tmp_path, panel):
    e = Env(tmp_path, panel)
    yield e
    e.close()
