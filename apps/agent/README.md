# terraco_agent

Agente local (Windows, bandeja). Núcleo sem interface (T1.4): fila local em SQLite, etapas em
subprocesso, leitura de `progress.jsonl`, retomada após reinício, outbox sem internet e cliente HTTP
da API agente ↔ painel. A interface PySide6 (telas A1–A5, T1.5) fica para a próxima tarefa.

```bash
pip install -e ../../packages/pipeline -e ".[dev]" && pytest
python -m terraco_agent pair 123456 --panel http://localhost:3000 --name Marcos-PC
python -m terraco_agent run            # serviço: heartbeat, busca jobs, processa
python -m terraco_agent run --dry-run  # sem Agisoft (Metashape simulado)
python -m terraco_agent.devserver      # painel falso para testar sem o painel web
```
