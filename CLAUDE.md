# CLAUDE.md — Aeromi (nome provisório)

Sistema que trabalha junto com o Agisoft Metashape Professional para transformar fotos de drone em mapas prontos (ortomosaico, MDT, curvas de nível limpas, índice de vegetação), com painel web para gestão e revenda. Não substitui nem distribui o Agisoft.

## Especificação
Tudo está em docs/especificacao.md. Leia a seção indicada antes de cada tarefa:

- "Visão do produto": funcionalidades novas, perfis de usuário, planos
- "Arquitetura": estrutura, stack, banco de dados, API agente ↔ painel, segurança
- "Design system": qualquer interface (cores, tipografia, componentes, tokens)
- "Telas e funções": qualquer tela (W1–W13 web, A1–A5 agente, plugin)
- "Pipeline e algoritmos": Metashape, checagens, limpeza de curvas, alertas, perfis
- "Roteiro de tarefas": ordem das tarefas e critérios de aceite
- design/prototipo.html: referência visual das telas, quando existir

## Peças

- apps/web — painel web e portal do cliente: Next.js 15 (App Router), TypeScript, Tailwind com design/tailwind.preset.js, shadcn/ui, MapLibre GL, Supabase.
- apps/agent — agente local Windows: Python 3.11, PySide6, httpx, pydantic, SQLite; empacotado com PyInstaller.
- apps/plugin-metashape — menu "Aeromi" dentro do Metashape.
- packages/pipeline — terraco_pipeline, usado pelo agente e pelo plugin.
- supabase/ — migrações SQL, RLS e seed.
- reference/ — scripts validados no piloto UFRR. Não alterar o algoritmo de curvas_limpas.py sem teste comparativo.

## Regras invioláveis

1. Cores, fontes, espaçamentos e raios só pelos tokens (design/tokens.css, design/tokens.json, preset Tailwind). Nunca bg-green-600, text-gray-500 ou hex em componente.
2. Um botão principal (bg-brand) por tela. O resto é secundário ou fantasma.
3. Estado nunca só por cor: ícone + palavra.
4. Interface em português do Brasil. Código, variáveis, tabelas e rotas de API em inglês. Rotas de página em português (/projetos, /maquinas).
5. RLS em toda tabela com org_id. Nenhuma chave de serviço no navegador.
6. Arquivos grandes ficam na máquina do operador. A nuvem recebe status, alertas, prévias, GeoJSON e PDF; o resto só sobe na entrega.
7. Toda chamada à API do Metashape passa por terraco_pipeline/metashape_api.py.
8. Códigos de alerta e textos são os da tabela de alertas da especificação. Não inventar códigos sem atualizar a tabela.
9. Parâmetros de processamento vêm de perfis (perfis_padrao.json / tabela processing_profiles). Nunca fixos no código.
10. Sistema de coordenadas automático (SIRGAS 2000 / UTM pela posição das fotos). Teste: UFRR → EPSG:31974.

## Comandos

- pipeline: cd packages/pipeline && pip install -e ".[dev]" && pytest
- agente: cd apps/agent && pip install -e ".[dev]" && pytest && python -m terraco_agent
- web: cd apps/web && pnpm install && pnpm dev && pnpm test && pnpm lint
- banco: supabase start && supabase db reset
- tudo de uma vez: PYTHON=python scripts/test-all.sh [--e2e]   (ver README.md)
- banco sem Supabase (só Postgres): cd supabase && pytest   (TERRACO_TEST_PG aponta o servidor)
- painel em modo demonstração (sem Supabase): cd apps/web && pnpm build && pnpm start; login de demonstração na tela de entrada
- agente sem Agisoft: python -m terraco_agent pair <código> --panel <url> --dry-run; python -m terraco_agent once

## Dados do piloto para testes

- Projeto UFRR, Boa Vista/RR: 102 fotos DJI Air 2S, lat 2,869 / lon −60,71, EPSG:31974, GSD 1,82 cm.
- Resultado de referência (perfil topografia_plana): 102/102 alinhadas; ~48 milhões de pontos; MDT 51,0–68,3 m; curvas 608 brutas → 14 limpas, 2 mestras (60 e 65 m), 2,85 km.
- Fotos e projeto ficam fora do repositório (pasta local do operador).

## Como trabalhar

- Uma tarefa do roteiro por sessão; ao terminar, confira os critérios de aceite e faça o commit.
- Antes de criar uma tela, reproduza a hierarquia do protótipo (título, ação principal, conteúdo, estados vazio/carregando/erro).
- Se algo na especificação estiver ambíguo ou errado, pergunte ou proponha a correção em docs/especificacao.md; não improvise em silêncio.
- Atualize este arquivo quando mudar uma convenção ou comando.

## Convenções adicionadas (primeira sessão de construção)

- Nome do produto: **Aeromi** (desde 30/11/2026; antes "Terraço"). Os identificadores internos continuam `terraco`
  (pacotes, variáveis TERRACO_*, pastas, repositório, endereço no Render) até haver decisão de renomeá-los.
- Estado real do projeto e decisões a confirmar: docs/PENDENCIAS.md. Leia antes de começar uma tarefa nova.
- Nada do Metashape roda sem passar por `metashape_api.py`; os testes e o `--dry-run` usam `FakeMetashape`
  (rasters sintéticos reais). API 2.3.2 exercitada com voo sintético e com o UFRR sem o painel (30/11/2026); falta o
  teste pelo painel e aprovar a comparação das curvas (T1.3).
- No Windows o Metashape roda como `metashape.exe -r <script>` (sem `-platform offscreen`).
- Programa instalável (`apps/desktop`): com Node 22 e pnpm no PATH, `cd apps/desktop && pnpm install && pnpm
  instalador` gera `dist/Aeromi-Setup-*.exe`. `build.mjs` monta o painel e o Python embutido (bibliotecas do `.venv`).
  No programa vale `AEROMI_LOCAL=1`; mudança no painel precisa funcionar nos dois modos (site e programa).
- Agente no dia a dia: `pythonw -m terraco_agent app` (sem terminal; log em `%APPDATA%\Terraco\agent.log`). Não rodar
  `run` junto: as duas formas usam a mesma fila.
- Textos de alerta: só `terraco_pipeline/alerts.py` (tabela fixa). Números em pt-BR (vírgula decimal).
- Visual aprovado em 01/12/2026: estilo vidro (02/12/2026): foto de lavoura `public/fundo.jpg` sob véu verde-escuro, cartões translúcidos com desfoque, texto branco, destaque verde-limão #CDF27F (tokens `--surface*`, `--veil-*`, `--side-*`; `bg-surface` já desfoca o fundo), Painel com cartões, mapa do
  talhão, tempo e alertas (`lib/server/dashboard.ts`). O tema escuro continua; a marca própria entra por `brandCss` em
  `.brand-scope`. Não mostrar dado que o sistema não mede (sensores, solo, crescimento).
- Previsão do tempo (`lib/server/weather.ts`): MET Norway, desligada até o operador informar um contato; envia só a
  posição com 2 casas e respeita o intervalo mínimo de 3 h. Limites para pulverizar em `lib/data/spray-weather.json`.
  O Open-Meteo gratuito não permite uso comercial.
- Aplicação localizada (taxa fixa): busca em `terraco_pipeline/spray.py` (valores em `pulverizacao_padrao.json`, com
  cópia em `apps/web/lib/data/spray-defaults.json`); contas e arquivos para o drone em `apps/web/lib/spray.ts`. O plano
  fica em um arquivo por projeto (`TERRACO_DATA_DIR/spray/`), fora do `db.json`, que é lido a cada bloco do mapa.
- Design: `pnpm lint` roda `scripts/check-design.mjs` (falha com cor escrita à mão ou classe de cor padrão do Tailwind).
  O Tailwind do painel não tem paleta padrão: só os tokens.
- Painel em modo demonstração guarda as mesmas tabelas num JSON (`TERRACO_DATA_DIR`); trocar por Supabase = reescrever
  `lib/server/store.ts` e `agent-api.ts` com consultas. Não existe chave de serviço no navegador.
- Formulários que trocam botão `type="button"` por `type="submit"` (passos de modal) precisam de `key` própria em cada
  botão, senão o formulário é enviado no próprio clique. Elementos com `display` por classe não obedecem ao atributo `hidden`.
- Uma etapa por processo; o estado que sobrevive a reinício é `terraco_state.json` (escrita atômica).
- Ao mudar o JSON de perfis: `python supabase/gen_seed.py` e regenerar `apps/web/lib/data/system-profiles.json`
  (`tests/design-system.test.ts` e `supabase/tests/test_seed.py` falham se ficarem fora de sincronia).
