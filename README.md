# Terraço (nome provisório)

Trabalha junto com o Agisoft Metashape Professional para transformar fotos de drone em mapas prontos (ortomosaico, MDT,
curvas de nível limpas, índice de vegetação), com painel web para gestão e revenda. Não substitui nem distribui o Agisoft.

A especificação completa está em [`docs/especificacao.md`](docs/especificacao.md) (PDF original: `docs/especificacao.pdf`).
**O que está pronto, o que não está e o que precisa da sua decisão:** [`docs/PENDENCIAS.md`](docs/PENDENCIAS.md).

![Projeto no painel](docs/capturas/06-projeto-mapa.webp)

## Experimente em 5 minutos (sem drone e sem Agisoft)

O Metashape é simulado (`--dry-run`), mas o resto é de verdade: a checagem das fotos, a limpeza de curvas M1–M9, o agente,
a fila, os alertas, os arquivos, a entrega e o portal do cliente.

```bash
# 1) Python: pipeline + agente
python -m venv .venv && source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -e "packages/pipeline[dev]" -e "apps/agent[dev]" "psycopg[binary]"

# 2) Painel
cd apps/web && pnpm install && pnpm build && pnpm start     # abre em http://localhost:3000
```

No navegador, **Entrar com a conta de demonstração** (projetos em vários estados, com mapa e arquivos) ou **Criar conta**.

Para ver o processamento de ponta a ponta com o agente:

```bash
# fotos de exemplo (voo sintético de 28 fotos)
python -c "from terraco_pipeline.dev.photo_factory import grid_flight; grid_flight('fotos-exemplo', lines=4, per_line=7)"
```

1. No painel: **Máquinas → Conectar máquina** e copie o código de 6 dígitos.
2. `python -m terraco_agent pair 123456 --panel http://localhost:3000 --name Meu-PC --dry-run`
3. `python -m terraco_agent once` (primeiro batimento: a máquina aparece online com licença ativa)
4. No painel: **Novo projeto**. Depois: `python -m terraco_agent once` e `python -m terraco_agent folder <id-do-projeto> fotos-exemplo`
   (o id está na URL do projeto), e de novo `python -m terraco_agent once`. As 11 etapas rodam e o projeto aparece com mapa.
5. Confira os alertas, **Conferir e entregar**, rode `python -m terraco_agent once` (sobe os arquivos grandes) e abra o link `/p/...`.

## Testes

```bash
PYTHON=python scripts/test-all.sh           # pipeline (68) + agente (21) + banco/RLS (29, precisa de Postgres) + painel (55)
PYTHON=python scripts/test-all.sh --e2e     # + ponta a ponta no Chromium: painel + agente + pipeline
```

Sem Postgres a suíte do banco é pulada. Para rodar contra um servidor seu: `TERRACO_TEST_PG="host=... user=... dbname=postgres"`.

## Estrutura

```
CLAUDE.md                       regras e convenções (o Claude Code lê sozinho)
docs/                           especificação, pendências, capturas de tela
design/                         tokens.css, tokens.json, tailwind.preset.js (única fonte de cor, fonte, espaço e raio)
packages/pipeline/              terraco_pipeline: crs, perfis, alertas, limpeza de curvas, checagem de fotos, etapas
apps/agent/                     agente local (fila SQLite, subprocesso por etapa, outbox sem internet, cliente HTTP)
apps/web/                       painel + portal do cliente (Next.js 15, Tailwind pelos tokens, MapLibre)
apps/plugin-metashape/          menu "Terraço" dentro do Metashape (T1.6, pendente)
supabase/                       migrações SQL, RLS, semente dos perfis e testes de isolamento
reference/                      scripts validados no piloto UFRR (o algoritmo de curvas não muda sem teste comparativo)
```
