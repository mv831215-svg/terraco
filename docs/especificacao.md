Para o Claude Code 

# Aeromi — especificação completa para o Claude Code 

## Como usar este documento 

Esta aba reúne toda a especificação do sistema num só lugar, pronta para o Claude Code. A primeira aba (Sistema de automação) guarda o histórico do piloto UFRR; esta aqui é a que se envia. 

1. **Exportar:** no menu do documento, exporte como Markdown (.md). Salve na pasta do projeto como `docs/especificacao.md` . 

2. **Criar o CLAUDE.md:** copie o bloco de código da seção "CLAUDE.md" abaixo para um arquivo `CLAUDE.md` na raiz do projeto. O Claude Code lê esse arquivo sozinho em toda sessão. 

3. **Criar os arquivos de design e código:** cada bloco de código com nome de arquivo no título ( `design/tokens.css` , `pipeline/perfis_padrao.json` , `reference/curvas_limpas.py` etc.) vira um arquivo com esse caminho. Ou peça ao 

próprio Claude Code: "crie os arquivos dos blocos de código de docs/especificacao.md nos caminhos indicados". 

4. **Trabalhar por tarefa:** uma tarefa do roteiro por sessão, colando o prompt indicado. Comece pela T0.1. 

Se preferir não exportar, também funciona colar o texto desta aba direto no chat do Claude Code na primeira sessão, pedindo que ele salve tudo em `docs/especificacao.md` e crie os arquivos dos blocos de código. 

O kit com os mesmos arquivos separados e o protótipo navegável está em Projeto UFRR drone → `kit_terraco` . 

## CLAUDE.md 

Copie o bloco abaixo inteiro para o arquivo `CLAUDE.md` na raiz do repositório. 

```
# CLAUDE.md — Aeromi (nome provisório)
```

```
Sistema que trabalha junto com o Agisoft Metashape Professional para
transformar fotos de drone em mapas prontos (ortomosaico, MDT, curvas de
nível limpas, índice de vegetação), com painel web para gestão e revenda. Não
substitui nem distribui o Agisoft.
```

```
## Especificação
```

Page 1 of 42 

Para o Claude Code 

```
Tudo está em docs/especificacao.md. Leia a seção indicada antes de cada
tarefa:
```

- `"Visão do produto": funcionalidades novas, perfis de usuário, planos` 

- `"Arquitetura": estrutura, stack, banco de dados, API agente ↔ painel,` 

##### `segurança` 

- `"Design system": qualquer interface (cores, tipografia, componentes, tokens)` 

- `"Telas e funções": qualquer tela (W1–W13 web, A1–A5 agente, plugin)` 

- `"Pipeline e algoritmos": Metashape, checagens, limpeza de curvas, alertas,` 

- `perfis` 

- `"Roteiro de tarefas": ordem das tarefas e critérios de aceite` 

- `design/prototipo.html: referência visual das telas, quando existir` 

##### `## Peças` 

- `apps/web — painel web e portal do cliente: Next.js 15 (App Router), TypeScript, Tailwind com design/tailwind.preset.js, shadcn/ui, MapLibre GL, Supabase.` 

- `apps/agent — agente local Windows: Python 3.11, PySide6, httpx, pydantic, SQLite; empacotado com PyInstaller.` 

- `apps/plugin-metashape — menu "Aeromi" dentro do Metashape.` 

- `packages/pipeline — terraco_pipeline, usado pelo agente e pelo plugin.` 

- `supabase/ — migrações SQL, RLS e seed.` 

- `reference/ — scripts validados no piloto UFRR. Não alterar o algoritmo de curvas_limpas.py sem teste comparativo.` 

##### `## Regras invioláveis` 

`1. Cores, fontes, espaçamentos e raios só pelos tokens (design/tokens.css, design/tokens.json, preset Tailwind). Nunca bg-green-600, text-gray-500 ou hex em componente.` 

`2. Um botão principal (bg-brand) por tela. O resto é secundário ou fantasma.` 

`3. Estado nunca só por cor: ícone + palavra.` 

`4. Interface em português do Brasil. Código, variáveis, tabelas e rotas de API em inglês. Rotas de página em português (/projetos, /maquinas).` 

`5. RLS em toda tabela com org_id. Nenhuma chave de serviço no navegador.` 

`6. Arquivos grandes ficam na máquina do operador. A nuvem recebe status, alertas, prévias, GeoJSON e PDF; o resto só sobe na entrega.` 

`7. Toda chamada à API do Metashape passa por` 

- `terraco_pipeline/metashape_api.py.` 

`8. Códigos de alerta e textos são os da tabela de alertas da especificação. Não inventar códigos sem atualizar a tabela.` 

`9. Parâmetros de processamento vêm de perfis (perfis_padrao.json / tabela processing_profiles). Nunca fixos no código.` 

Page 2 of 42 

Para o Claude Code 

```
10. Sistema de coordenadas automático (SIRGAS 2000 / UTM pela posição das
fotos). Teste: UFRR → EPSG:31974.
```

##### `## Comandos` 

- `pipeline: cd packages/pipeline && pip install -e ".[dev]" && pytest - agente: cd apps/agent && pip install -e ".[dev]" && pytest && python -m terraco_agent` 

- `web: cd apps/web && pnpm install && pnpm dev && pnpm test && pnpm lint` 

- `banco: supabase start && supabase db reset` 

```
## Dados do piloto para testes
```

- `Projeto UFRR, Boa Vista/RR: 102 fotos DJI Air 2S, lat 2,869 / lon −60,71, EPSG:31974, GSD 1,82 cm.` 

- `Resultado de referência (perfil topografia_plana): 102/102 alinhadas; ~48 milhões de pontos; MDT 51,0–68,3 m; curvas 608 brutas → 14 limpas, 2 mestras (60 e 65 m), 2,85 km.` 

- `Fotos e projeto ficam fora do repositório (pasta local do operador).` 

##### `## Como trabalhar` 

- `Uma tarefa do roteiro por sessão; ao terminar, confira os critérios de aceite e faça o commit.` 

- `Antes de criar uma tela, reproduza a hierarquia do protótipo (título, ação principal, conteúdo, estados vazio/carregando/erro).` 

- `Se algo na especificação estiver ambíguo ou errado, pergunte ou proponha a correção em docs/especificacao.md; não improvise em silêncio.` 

- `Atualize este arquivo quando mudar uma convenção ou comando.` 

## Visão do produto 

**Aeromi** (nome provisório) trabalha junto com o Agisoft Metashape Professional para transformar fotos de drone em mapas prontos, sem que o operador precise escolher parâmetros, vigiar o processamento ou limpar curvas de nível à mão. É vendido por assinatura e pode ser revendido com a marca de outra empresa. Não substitui nem distribui o Agisoft: usa a licença que o cliente já tem, na máquina dele. 

Page 3 of 42 

Para o Claude Code 

### Para quem 

|Perfil|Quem é|O que quer|
|---|---|---|
|Operador|Piloto ou técnico que voa e<br>processa|Apertar um botão e receber o<br>mapa certo; saber cedo se o voo<br>tem problema|
|Dono da empresa|Gerencia operadores, máquinas<br>e clientes|Ver tudo num lugar, padronizar<br>entregas, cobrar por projeto|
|Cliente final|Fazendeiro, construtora,<br>prefeitura|Abrir o mapa no navegador, medir<br>e baixar, sem instalar nada|
|Revendedor|Empresa que vende o Aeromi<br>com a própria marca|Criar contas de clientes, controlar<br>licenças, ganhar por máquina ativa|
|Administrador|Nós|Gerir planos, revendedores e|
|Aeromi||suporte|



### Dores do operador → funcionalidades 

Estas dores saíram do piloto UFRR (Boa Vista, 102 fotos, Air 2S). 

|Dor|Funcionalidade|Prioridade|
|---|---|---|
|Não sabe quais parâmetros usar (a v1<br>do UFRR saiu com árvores derretidas)|Perfis prontos por terreno e entrega,<br>com parâmetros validados|MVP|
|Descobre falha do voo só depois de<br>horas|Checagem das fotos ao importar:<br>GPS, borrão, sobreposição, borda|MVP|
|Processamento trava ou para sem<br>aviso|Fila com retomada, tempo estimado,<br>notificação|MVP|
|Erra o sistema de coordenadas (no<br>piloto, 31976 no lugar de 31974)|Zona UTM SIRGAS 2000 automática<br>pelo GPS|MVP|
|Curvas cheias de bolinhas, poços<br>falsos e serrilhado (608 linhas no<br>UFRR)|Limpeza automática de curvas M1–M9<br>(validado: 608 → 14)|MVP|
|Licença do Agisoft falha na ativação|Verificação de licença com guia de<br>ativação offline|MVP|
|Cada operador entrega de um jeito|Padrão de entrega da empresa:<br>nomes, formatos, relatório|MVP|



Page 4 of 42 

Para o Claude Code 

|Dor|Funcionalidade|Prioridade|
|---|---|---|
|Pedem NDVI com drone RGB|Explicar no relatório: VARI para RGB,<br>NDVI só com multiespectral|MVP|
|Cliente não sabe abrir GeoTIFF|Portal do cliente com mapa, medição<br>e download|Fase 2|
|Pontos voando e vegetação mal<br>classificada no 3D|Limpeza de nuvem por confiança e<br>outliers|Fase 2|
|Bordas com buracos|Alerta e recorte automático da área<br>bem coberta|Fase 2|
|Computador fraco|Indicador de hardware e<br>processamento terceirizado|Fase 3|



### As três peças 

1. **Agente local** (Windows, bandeja): roda o pipeline no Agisoft da máquina, mantém a fila, envia status ao painel. 

2. **Plugin do Agisoft** : menu "Aeromi" dentro do Metashape para quem prefere trabalhar lá. 

3. **Painel web** : projetos, máquinas, perfis, clientes, entregas, equipe, marca e cobrança. É o que torna o sistema revendável. 

### Planos (proposta) 

|Plano|Inclui|Cobrança|
|---|---|---|
|Básico|Agente, pipeline, perfis, checagem de<br>fotos, 1 máquina|Mensal por máquina|
|Profissional|Básico + limpeza de curvas + VARI +<br>relatório próprio|Mensal por máquina|
|Empresa|Profissional + painel de equipe + portal<br>do cliente|Mensal por máquina, com mínimo|
|Revenda|Empresa + marca própria + gestão de<br>clientes|Por máquina ativa dos clientes do<br>revendedor|



Antes do lançamento: ler os termos de licença da Agisoft, principalmente para processamento terceirizado. 

Page 5 of 42 

Para o Claude Code 

**Fora do escopo por enquanto:** motor próprio de fotogrametria, NDVI com câmera RGB, laudo com responsabilidade técnica, planejamento de voo. 

**Metas:** menos de 10 minutos de trabalho manual por projeto; zero projetos refeitos por erro de parâmetro; mais de 90% dos projetos com curvas entregues sem edição manual. 

## Arquitetura 

O processamento pesado e os arquivos grandes ficam no computador do operador. A nuvem recebe status, alertas, métricas e arquivos leves (prévias, curvas em GeoJSON, relatório); arquivos grandes só sobem quando o operador manda entregar ao cliente. `Computador do operador (Windows) Agente Aeromi (bandeja) --executa--> Agisoft Metashape Pro (licença do cliente) fila de jobs, checagem de fotos,       <-- Plugin "Aeromi" (menu no Agisoft) pipeline + limpeza de curvas, prévias | | HTTPS (token do agente): status, progresso, alertas, prévias v Nuvem Painel web (Next.js) <--> Supabase (Postgres, Auth, Storage, Realtime, RLS por organização) empresa, equipe, perfis, projetos, máquinas, fila, portal do cliente` 

### Stack 

|Peça|Tecnologia|Motivo|
|---|---|---|
|Painel web|Next.js 15 (App Router),<br>TypeScript, Tailwind com o<br>preset do design system,<br>shadcn/ui|Padrão de mercado, fácil de<br>hospedar (Vercel)|
|Mapa no navegador|MapLibre GL JS|Gratuito, lê GeoJSON e blocos<br>de imagem|
|Banco, login,<br>arquivos, tempo real|Supabase|Um serviço só; segurança por<br>organização com RLS|
|Agente local|Python 3.11, PySide6, httpx,<br>pydantic, SQLite; PyInstaller|Mesma linguagem da API do<br>Metashape|
|Pipeline|Pacote Python terraco_pipeline|Um código para agente e plugin|



Page 6 of 42 

Para o Claude Code 

|Peça|Tecnologia|Motivo|
|---|---|---|
|Raster|numpy, scipy, scikit-image,|Já usados e testados no|
||tifffile, Pillow|curvas_limpas.py|



### Estrutura do repositório 

- `terraco/ ├─ CLAUDE.md ├─ docs/especificacao.md        ← este documento exportado ├─ design/                      ← tokens.css, tokens.json, tailwind.preset.js, prototipo.html ├─ apps/ │  ├─ web/                      ← painel web + portal do cliente (Next.js) │  ├─ agent/                    ← agente local (Python, PySide6) │  └─ plugin-metashape/         ← menu do Metashape` 

- `├─ packages/pipeline/terraco_pipeline/` 

- `│  ├─ stages/                   ← uma etapa por arquivo` 

- `│  ├─ contours/                 ← método M1–M9` 

- `│  ├─ photo_check/              ← checagem das fotos` 

- `│  ├─ crs.py, profiles.py, metashape_api.py, run_stage.py` 

- `│  └─ perfis_padrao.json` 

- `├─ supabase/migrations/, supabase/seed.sql` 

```
└─ reference/                   ← scripts do piloto UFRR
```

### Como o agente executa uma etapa no Agisoft 

1. Grava `job.json` (projeto, etapa, perfil, caminhos) na pasta do projeto. 

2. Chama o Metashape com o script de etapa: pelo módulo Python do Metashape num `-` 

processo separado, ou por `metashape.exe -r run_stage.py --job job.json` com `platform offscreen` . Validar as duas formas na máquina do piloto antes de escolher. 

3. `run_stage.py` abre o `.psx` , executa a etapa com os parâmetros do perfil, salva e escreve progresso em `progress.jsonl` pelo callback da API. 

4. O agente lê o progresso, repassa ao painel e, no fim, roda as checagens da etapa e envia alertas. 

5. Uma etapa por processo: se travar ou o computador desligar, a fila retoma da última etapa salva. 

### Modelo de dados (Postgres) 

Toda tabela de negócio tem `org_id` e política RLS: o usuário só vê a própria organização; o revendedor vê as organizações filhas. 

Page 7 of 42 

Para o Claude Code 

```
organizations   (id, name, parent_org_id null, plan, brand_name,
brand_logo_url, brand_color, created_at)
profiles_user   (id = auth.users.id, full_name, phone, avatar_url)
memberships     (org_id, user_id, role check in
('owner','admin','operator','viewer'))
machines        (id, org_id, name, os, cpu, gpu, ram_gb, metashape_version,
                 license_status check in ('active','trial','demo','missing'),
                 agent_version, status check in ('online','busy','offline'),
                 last_seen_at, agent_token_hash, created_at)
clients         (id, org_id, name, document, email, phone, notes)
processing_profiles (id, org_id null = padrão do sistema, name, terrain_type,
description,
                 params jsonb, is_default, version, created_at)
projects        (id, org_id, client_id, machine_id, profile_id, name,
location_name, photos_count,
                 local_path, area_ha, crs_epsg, gsd_cm,
                 status check in
('draft','queued','running','needs_review','done','failed','delivered'),
                 current_stage, created_by, created_at, updated_at)
jobs            (id, project_id, stage, status check in
('queued','running','done','failed','skipped'),
                 progress numeric, eta_seconds, started_at, finished_at,
attempt, error_message, metrics jsonb)
alerts          (id, project_id, job_id, code, severity check in
('info','warning','danger'),
                 title, message, data jsonb, resolved_at, resolved_by)
outputs         (id, project_id, type, filename, size_bytes, sha256,
local_path, storage_path null, created_at)
deliveries      (id, project_id, token unique, expires_at, allow_download
bool, views int, created_by, created_at)
pairing_codes   (code, org_id, expires_at, used_at)
subscriptions   (org_id, plan, machines_limit, status, current_period_end)
audit_log       (id, org_id, user_id, action, entity, entity_id, data jsonb,
created_at)
```

Valores de `stage` : `photo_check` , `align` , `optimize` , `point_cloud` , `classify_ground` , `dtm` , `contours` , `dsm` , `orthomosaic` , `vegetation_index` , `export` , `deliver` . 

Valores de `outputs.type` : `orthomosaic_tif` , `dtm_tif` , `dsm_tif` , `vari_color_tif` , `vari_values_tif` , `contours_shp` , `contours_dxf` , `contours_geojson` , `report_pdf` , `preview_png` , `preview_tiles` , `comparison_png` , `project_psx` . 

Page 8 of 42 

Para o Claude Code 

### API entre agente e painel 

Base `/api/agent` . Autenticação `Authorization: Bearer <agent_token>` (o banco guarda só o hash). JSON em tudo. 

|Rota|Corpo|Resposta|Quando|
|---|---|---|---|
|`POST /pair`|`{code, machine:{name,`<br>`os, cpu, gpu, ram_gb,`<br>`metashape_version,`<br>`agent_version}}`|`{machine_id,`<br>`agent_token,`<br>`org}`|Primeira<br>abertura;<br>código de 6<br>dígitos do<br>painel|
|`POST /heartbeat`|`{status,`<br>`license_status,`<br>`current_job_id,`<br>`free_disk_gb}`|`{server_time,`<br>`pending_jobs}`|A cada 30 s|
|`GET /jobs/next`|—|job ou 204|Ocioso, a cada<br>15 s|
|`POST`<br>`/jobs/{id}/start`|`{stage}`|`{ok}`|Início da etapa|
|`POST`<br>`/jobs/{id}/progress`|`{stage, percent,`<br>`eta_seconds, message}`|`{cancel}`|No máximo 1 a<br>cada 2 s|
|`POST`<br>`/jobs/{id}/alerts`|`[{code, severity,`<br>`title, message,`<br>`data}]`|`{ok}`|Fim das<br>checagens|
|`POST`<br>`/jobs/{id}/outputs`|`{type, filename,`<br>`size_bytes, sha256,`<br>`local_path, upload}`|`{output_id,`<br>`upload_url?}`|Cada arquivo<br>gerado|
|`POST`<br>`/jobs/{id}/finish`|`{status, metrics,`<br>`error_message?}`|`{next_stage?}`|Fim da etapa|
|`POST /projects`|`{name, local_path,`<br>`photos_count,`<br>`profile_id?,`<br>`client_id?}`|`{project_id}`|Projeto criado<br>pelo agente|



O painel atualiza em tempo real pelo Supabase Realtime ( `jobs` , `alerts` , `machines` ). Sem internet, o agente continua processando e guarda eventos em `outbox.sqlite` . 

Page 9 of 42 

Para o Claude Code 

### Segurança e marca própria 

RLS em todas as tabelas, com teste automático de que uma organização não lê dados de outra. 

- Token do agente revogável, um por máquina. Links do portal com token aleatório de 32 bytes, validade e opção de bloquear download. 

- Nenhuma senha ou chave do Agisoft passa pelo Aeromi. Storage em bucket privado com URL assinada de curta duração. 

- `brand_color` sobrescreve `--brand` , `--brand-hover` e `--brand-subtle` (contraste 

- mínimo 4,5:1 contra branco; se falhar, usa a cor padrão). Logotipo e nome no menu, portal, relatório e agente. Domínio próprio: fase 3. 

## Design system 

**Programa instalável (30/11/2026, aprovado pelo operador):** o Aeromi passa a ser distribuído também como programa do
Windows (`apps/desktop`), com painel e processamento no mesmo computador, sem login e sem nuvem. Entrega ao cliente por
link, acesso remoto e revenda ficam só no painel on-line.

**Atualização de 30/11/2026 (visual aprovado pelo operador; substitui o que divergir abaixo):** paleta verde-escuro com
destaque verde-limão; tema escuro por padrão (o claro continua no botão de tema); menu no topo em pílulas, com
Configurações destacado à direita, no lugar do menu lateral; conteúdo até 1360 px; botões e etiquetas arredondados
(raios 10/16/22 px); a visão geral abre com um destaque grande sobre a prévia do último levantamento e quatro cartões
de produtos. Os valores válidos de cor e raio são os de `design/tokens.css` e `design/tokens.json`.

Tudo o que é visual vem dos tokens ( `design/tokens.css` na web, `design/tokens.json` no agente). Nenhum componente usa cor, tamanho de fonte ou raio escrito à mão. 

### Princípios 

1. O operador sempre sabe onde está e o que fazer agora: toda tela de trabalho mostra a etapa atual e a próxima ação. 

2. O sistema avisa antes do problema: alertas na importação das fotos, não depois de horas. 

3. Calmo por padrão: fundo neutro; cor da marca em uma ação principal por tela; cores de estado só em estados. 

4. Funciona em campo: contraste alto, alvos de no mínimo 36 px, modo claro como padrão. 

5. Marca própria sem quebrar nada: revendedores trocam só `--brand-*` e o logotipo. 

### Cores 

|Token|Claro|Escuro|Uso|
|---|---|---|---|
|`--brand`|`#0E7C66`|`#3FAF94`|Botão principal, item ativo, links, progresso|
|`--brand-hover`|`#0B6352`|`#96D8C7`|Hover do botão principal|
|`--brand-subtle`|`#E8F6F2`|verde<br>14%|Item selecionado, chip de perfil|
|`--accent`|`#C2620A`|`#F0962F`|Destaque secundário, números em<br>destaque|



Page 10 of 42 

Para o Claude Code 

|Token|Claro|Escuro|Uso|
|---|---|---|---|
|`--bg`|`#F4F6F6`|`#0C0F0E`|Fundo da página|
|`--surface`|`#FFFFFF`|`#151A19`|Cartões, painéis, tabelas|
|`--surface-muted`|`#FAFBFB`|`#111615`|Barra lateral, cabeçalho de tabela|
|`--border`|`#D5DCDA`|`#2A3230`|Bordas de 1 px|
|`--text`|`#151A19`|`#E8EDEB`|Texto principal|
|`--text-`|`#4B5753`|`#A9B5B1`|Texto de apoio|
|`secondary`||||
|`--text-muted`|`#66746F`|`#85928E`|Legendas, metadados|



|Estado|Texto|Fundo|Quando|
|---|---|---|---|
|Sucesso|`#15803D`|`#DCFCE7`|Etapa concluída, entrega enviada, licença ativa|
|Aviso|`#B45309`|`#FEF3C7`|Precisa de conferência|
|Erro|`#B91C1C`|`#FEE2E2`|Falhou, bloqueia o andamento|
|Informação|`#0369A1`|`#E0F2FE`|Dicas, novidades|
|Processando|`#6D28D9`|`#EDE9FE`|Etapa em execução, máquina ocupada|



Estado nunca só por cor: sempre ícone + palavra (Concluído, Conferir, Falhou, Processando). 

|Mapa|Valor|Uso|
|---|---|---|
|Curva mestra|`#7A3E12`|1,6 px, com rótulo de altitude|
|Curva intermediária|`#B8742E`|0,8 px, sem rótulo|
|Linha removida|`#DC2626`|Tracejada, só no modo comparar|
|Vegetação|verde 25%|Área tratada como vegetação (M3)|
|Borda do voo|`#6D28D9`|Faixa de baixa sobreposição|
|VARI|`#8C510A`→<br>`#1A9850`|Rampa de −0,2 a 0,2 em 5 passos|



Tipografia, espaço e forma 

Interface em **Inter** ; coordenadas, logs, EPSG e números de tabela em **JetBrains Mono** . 

Page 11 of 42 

Para o Claude Code 

Escala: 12 rótulos · 13 texto padrão · 14 campos e botões · 16 título de cartão · 18 seção · 22 página · 28 número de destaque. Pesos 400, 500 e 600. 

Grade de 4 px. Padding de cartão 20 px; espaço entre cartões 16 px. 

- Raios: 6 px (botões, campos, pílulas), 10 px (cartões), 14 px (modais e janela do agente). Sombras só em elementos flutuantes. 

Layout do painel: menu lateral de 232 px, barra superior de 56 px, conteúdo até 1440 px com padding de 24 px. Até 1024 px o menu vira ícones; abaixo de 768 px vira gaveta. 

### Componentes 

|Componente|Especificação|
|---|---|
|Botão principal|Fundo<br>`--brand`, texto<br>`--brand-fg`, altura 36, raio<br>6, peso 500. Um por tela|
|Botão secundário|Fundo<br>`--surface`, borda<br>`--border-strong`|
|Botão fantasma|Sem fundo nem borda; hover<br>`--surface-sunken`|
|Botão perigoso|Texto<br>`--danger`, borda<br>`--danger-border`;<br>confirmação obrigatória|
|Campo|Altura 36, borda<br>`--border`, foco<br>`--focus-ring`,<br>rótulo 13/500 acima, ajuda 12 abaixo|
|Pílula de estado|Altura 22, raio 6, ícone 14 + texto 12/500 com o par<br>de cores do estado|
|Cartão de métrica|Rótulo 12 muted, número 28/600, variação 12 com<br>cor de estado|
|Tabela|Cabeçalho<br>`--surface-muted`12/500; linhas de 44<br>px; números à direita em mono|
|Linha de etapas|Blocos iguais: concluído = sucesso, atual =<br>processando com barra, futuro =<br>`--surface-`<br>`sunken`; clique abre o detalhe|
|Alerta|Barra esquerda de 3 px na cor do estado, fundo do<br>estado, título 13/600|
|Painel de mapa|Fundo<br>`--surface-sunken`; controles no canto<br>superior direito; legenda no inferior esquerdo|
|Barra de progresso|Trilho 6 px, preenchimento<br>`--running`em<br>execução; percentual e tempo restante|



Page 12 of 42 

Para o Claude Code 

|Componente|Especificação|
|---|---|
|Modal|480 px (simples) ou 720 px (formulário); título|
||18/600; ações à direita|



Ícones Lucide, 16 px no texto e 20 px no menu: projetos `folder` , fila `list-ordered` , máquinas `monitor` , perfis `sliders-horizontal` , clientes `users` , entregas `send` , configurações `settings` , alerta `triangle-alert` , sucesso `circle-check` , erro `circlex` , processando `loader-circle` . 

**Texto da interface:** português do Brasil, curto, verbo primeiro em botões ("Criar projeto", "Enviar ao cliente"); erros dizem o que aconteceu e o que fazer; unidades sempre visíveis ("1,82 cm/px", "14 curvas"); vírgula decimal e ponto de milhar. 

### design/tokens.css 

```
:root {
```

```
  --green-50:#E8F6F2; --green-100:#C8EBE2; --green-200:#96D8C7; --green-
400:#3FAF94; --green-500:#1A957B;
  --green-600:#0E7C66; --green-700:#0B6352; --green-800:#094E41; --green-
900:#06352C;
  --amber-50:#FEF6EC; --amber-100:#FDEBD3; --amber-400:#F0962F; --amber-
500:#E07B14; --amber-600:#C2620A; --amber-700:#9A4C08;
  --slate-0:#FFFFFF; --slate-25:#FAFBFB; --slate-50:#F4F6F6; --slate-
100:#E9EDEC; --slate-200:#D5DCDA; --slate-300:#B4BFBC;
  --slate-400:#8A9894; --slate-500:#66746F; --slate-600:#4B5753; --slate-
700:#36403D; --slate-800:#232A28; --slate-900:#151A19; --slate-950:#0C0F0E;
  /* Marca (white-label sobrescreve só este bloco) */
  --brand:var(--green-600); --brand-hover:var(--green-700); --brand-
fg:#FFFFFF;
  --brand-subtle:var(--green-50); --brand-subtle-fg:var(--green-800); --
brand-border:var(--green-200);
  --bg:var(--slate-50); --surface:var(--slate-0); --surface-muted:var(--
slate-25); --surface-sunken:var(--slate-100);
  --border:var(--slate-200); --border-strong:var(--slate-300);
  --text:var(--slate-900); --text-secondary:var(--slate-600); --text-
muted:var(--slate-500); --text-disabled:var(--slate-400);
  --focus-ring:0 0 0 3px rgba(14,124,102,0.28);
  --accent:var(--amber-600); --accent-subtle:var(--amber-50); --accent-
subtle-fg:var(--amber-700);
```

```
  --success:#15803D; --success-bg:#DCFCE7; --success-border:#A7E3BC;
  --warning:#B45309; --warning-bg:#FEF3C7; --warning-border:#F6D98B;
```

Page 13 of 42 

Para o Claude Code 

```
  --danger:#B91C1C;  --danger-bg:#FEE2E2;  --danger-border:#F5B5B5;
  --info:#0369A1;    --info-bg:#E0F2FE;    --info-border:#A9D8F5;
  --running:#6D28D9; --running-bg:#EDE9FE; --running-border:#CDBEF7;
```

```
  --map-contour-index:#7A3E12; --map-contour-minor:#B8742E; --map-contour-
removed:#DC2626;
```

```
  --map-vegetation:rgba(47,158,68,0.25); --map-flight-edge:#6D28D9; --map-
low-confidence:rgba(180,83,9,0.30);
```

```
  --vari-1:#8C510A; --vari-2:#D8B365; --vari-3:#F5F0DC; --vari-4:#91CF60; --
vari-5:#1A9850;
```

- `--font-sans:"Inter",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; --font-mono:"JetBrains Mono",ui-monospace,"Cascadia` 

```
Mono",Consolas,monospace;
```

- `--text-xs:12px; --text-sm:13px; --text-md:14px; --text-lg:16px; --textxl:18px; --text-2xl:22px; --text-3xl:28px; --weight-regular:400; --weight-medium:500; --weight-semibold:600; -- leading-tight:1.25; --leading-normal:1.5;` 

```
  --space-1:4px; --space-2:8px; --space-3:12px; --space-4:16px; --space-
5:20px; --space-6:24px; --space-8:32px; --space-10:40px; --space-12:48px;
```

- `--radius-sm:6px; --radius-md:10px; --radius-lg:14px;` 

- `--shadow-sm:0 1px 2px rgba(12,15,14,0.06); --shadow-md:0 4px 16px rgba(12,15,14,0.08); --shadow-lg:0 12px 32px rgba(12,15,14,0.14);` 

- `--h-control:36px; --h-control-sm:30px; --sidebar-w:232px; --topbar-h:56px; }` 

```
[data-theme="dark"] {
```

- `--brand:var(--green-400); --brand-hover:var(--green-200); --brand-fg:var(-slate-950); --brand-subtle:rgba(63,175,148,0.14); --brand-subtle-fg:var(--green-200); - -brand-border:rgba(63,175,148,0.35);` 

- `--bg:var(--slate-950); --surface:var(--slate-900); --surface-muted:#111615; --surface-sunken:var(--slate-800);` 

- `--border:#2A3230; --border-strong:#3A4542;` 

- `--text:#E8EDEB; --text-secondary:#A9B5B1; --text-muted:#85928E; --textdisabled:#5C6865;` 

- `--focus-ring:0 0 0 3px rgba(63,175,148,0.35);` 

- `--accent:var(--amber-400); --accent-subtle:rgba(240,150,47,0.14); --accentsubtle-fg:#F7C27F;` 

- `--success:#4ADE80; --success-bg:rgba(74,222,128,0.12);  --successborder:rgba(74,222,128,0.30);` 

- `--warning:#FBBF24; --warning-bg:rgba(251,191,36,0.12);  --warningborder:rgba(251,191,36,0.30); --danger:#F87171;  --danger-bg:rgba(248,113,113,0.12);  --dangerborder:rgba(248,113,113,0.30);` 

```
  --info:#38BDF8;    --info-bg:rgba(56,189,248,0.12);     --info-
```

Page 14 of 42 

Para o Claude Code 

```
border:rgba(56,189,248,0.30);
  --running:#A78BFA; --running-bg:rgba(167,139,250,0.14); --running-
border:rgba(167,139,250,0.32);
  --map-contour-index:#E2A36B; --map-contour-minor:#C08552;
  --shadow-sm:0 1px 2px rgba(0,0,0,0.4); --shadow-md:0 4px 16px
rgba(0,0,0,0.45); --shadow-lg:0 12px 32px rgba(0,0,0,0.55);
}
```

### design/tailwind.preset.js 

```
// Uso no tailwind.config.ts: presets:
[require("../design/tailwind.preset.js")]
// Nunca usar cores do Tailwind padrão (bg-green-600, text-gray-500...). Só
as classes abaixo.
module.exports = {
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: { extend: {
    colors: {
      brand: { DEFAULT:"var(--brand)", hover:"var(--brand-hover)", fg:"var(--
brand-fg)", subtle:"var(--brand-subtle)", "subtle-fg":"var(--brand-subtle-
fg)", border:"var(--brand-border)" },
      accent: { DEFAULT:"var(--accent)", subtle:"var(--accent-subtle)",
"subtle-fg":"var(--accent-subtle-fg)" },
      bg: "var(--bg)",
      surface: { DEFAULT:"var(--surface)", muted:"var(--surface-muted)",
sunken:"var(--surface-sunken)" },
      border: { DEFAULT:"var(--border)", strong:"var(--border-strong)" },
      text: { DEFAULT:"var(--text)", secondary:"var(--text-secondary)",
muted:"var(--text-muted)", disabled:"var(--text-disabled)" },
      success: { DEFAULT:"var(--success)", bg:"var(--success-bg)",
border:"var(--success-border)" },
      warning: { DEFAULT:"var(--warning)", bg:"var(--warning-bg)",
border:"var(--warning-border)" },
      danger:  { DEFAULT:"var(--danger)",  bg:"var(--danger-bg)",
border:"var(--danger-border)" },
      info:    { DEFAULT:"var(--info)",    bg:"var(--info-bg)",
border:"var(--info-border)" },
      running: { DEFAULT:"var(--running)", bg:"var(--running-bg)",
border:"var(--running-border)" },
      map: { "contour-index":"var(--map-contour-index)", "contour-
minor":"var(--map-contour-minor)", "contour-removed":"var(--map-contour-
removed)", vegetation:"var(--map-vegetation)", "flight-edge":"var(--map-
flight-edge)" },
    },
    fontFamily: { sans:["var(--font-sans)"], mono:["var(--font-mono)"] },
    fontSize: { xs:["12px","16px"], sm:["13px","18px"], md:["14px","20px"],
```

Page 15 of 42 

Para o Claude Code 

```
lg:["16px","22px"], xl:["18px","24px"], "2xl":["22px","28px"], "3xl":
["28px","34px"] },
    borderRadius: { sm:"var(--radius-sm)", md:"var(--radius-md)", lg:"var(--
radius-lg)" },
    boxShadow: { sm:"var(--shadow-sm)", md:"var(--shadow-md)", lg:"var(--
shadow-lg)", focus:"var(--focus-ring)" },
    height: { control:"var(--h-control)", "control-sm":"var(--h-control-sm)"
},
    width: { sidebar:"var(--sidebar-w)" },
  } },
};
```

### design/tokens.json (agente em Python) 

```
{
  "light": {
    "brand": "#0E7C66", "brand_hover": "#0B6352", "brand_fg": "#FFFFFF",
"brand_subtle": "#E8F6F2", "brand_subtle_fg": "#094E41",
    "bg": "#F4F6F6", "surface": "#FFFFFF", "surface_muted": "#FAFBFB",
"surface_sunken": "#E9EDEC",
    "border": "#D5DCDA", "border_strong": "#B4BFBC",
    "text": "#151A19", "text_secondary": "#4B5753", "text_muted": "#66746F",
"text_disabled": "#8A9894",
    "accent": "#C2620A", "accent_subtle": "#FEF6EC",
    "success": "#15803D", "success_bg": "#DCFCE7", "warning": "#B45309",
"warning_bg": "#FEF3C7",
    "danger": "#B91C1C", "danger_bg": "#FEE2E2", "info": "#0369A1",
"info_bg": "#E0F2FE", "running": "#6D28D9", "running_bg": "#EDE9FE"
  },
  "dark": {
    "brand": "#3FAF94", "brand_hover": "#96D8C7", "brand_fg": "#0C0F0E",
"brand_subtle": "#16302A", "brand_subtle_fg": "#96D8C7",
    "bg": "#0C0F0E", "surface": "#151A19", "surface_muted": "#111615",
"surface_sunken": "#232A28",
    "border": "#2A3230", "border_strong": "#3A4542",
    "text": "#E8EDEB", "text_secondary": "#A9B5B1", "text_muted": "#85928E",
"text_disabled": "#5C6865",
    "accent": "#F0962F", "accent_subtle": "#2B2114",
    "success": "#4ADE80", "success_bg": "#14271B", "warning": "#FBBF24",
"warning_bg": "#2A2412",
    "danger": "#F87171", "danger_bg": "#2C1717", "info": "#38BDF8",
"info_bg": "#10242F", "running": "#A78BFA", "running_bg": "#1F1A33"
  },
  "map": {
    "contour_index": "#7A3E12", "contour_minor": "#B8742E",
"contour_removed": "#DC2626",
```

Page 16 of 42 

Para o Claude Code 

```
    "vegetation": "rgba(47,158,68,0.25)", "flight_edge": "#6D28D9",
"low_confidence": "rgba(180,83,9,0.30)",
```

```
    "vari_ramp": ["#8C510A", "#D8B365", "#F5F0DC", "#91CF60", "#1A9850"]
  },
```

```
  "type": { "font_sans": "Inter", "font_mono": "JetBrains Mono", "size": {
"xs": 12, "sm": 13, "md": 14, "lg": 16, "xl": 18, "2xl": 22, "3xl": 28 } },
  "space": [4, 8, 12, 16, 20, 24, 32, 40, 48],
  "radius": { "sm": 6, "md": 10, "lg": 14 }
}
```

## Telas e funções 

`--` Cada tela lista rota, layout, dados, ações e estados. "Ação principal" é o único botão `brand` da tela. Toda tela tem estados vazio, carregando e erro. 

### Painel web 

- **W1. Entrar e criar conta** ( `/entrar` , `/criar-conta` ) 

   - Cartão centralizado de 400 px. Campos e-mail e senha; "Esqueci a senha". Criar conta: nome, empresa, e-mail, senha → cria `organization` e `membership(owner)` . Erro: "E-mail ou senha não conferem." 

- **W2. Visão geral** ( `/` ) 

   - Quatro cartões de métrica: Em processamento, Precisam de conferência, Entregues no mês, Hectares no mês. 

   - Abaixo, à esquerda (2/3): projetos em andamento com etapa, barra de progresso, tempo restante e máquina. À direita (1/3): máquinas com estado e alertas abertos. 

   - Ação principal: Novo projeto. Atualiza em tempo real. Vazio: "Crie seu primeiro projeto" e "Conectar uma máquina". 

#### **W3. Projetos** ( `/projetos` ) 

- Tabela: Nome · Cliente · Etapa atual (pílula) · Progresso · Máquina · Área (ha) · Atualizado. 

- Filtros por estado, cliente, máquina e período; busca. Ações por linha: Abrir, Duplicar configuração, Arquivar. 

#### **W4. Novo projeto** (modal de 720 px, 3 passos) 

1. Dados: nome, cliente (busca ou novo), local. 

2. Processamento: perfil em cartões (nome, terreno, o que entrega) e máquina (online primeiro, com GPU e licença). 

Page 17 of 42 

Para o Claude Code 

3. Fotos: a pasta é escolhida no computador do operador ("A máquina Marcos-PC vai pedir a pasta das fotos"). 

   - Cria `projects(status='draft')` e um job `photo_check` . Máquina com licença `missing` ou `demo` mostra aviso e bloqueia exportação. 

- **W5. Projeto** ( `/projetos/[id]` , a tela mais importante) 

   - Cabeçalho: nome; linha de metadados (fotos, perfil, máquina, sistema de coordenadas em mono, GSD); ações Pausar e Conferir e entregar (principal). 

   - Faixa de aviso quando `needs_review` ; faixa de erro com "Tentar de novo" quando `failed` . 

   - Linha de etapas com as 11 etapas; clique abre parâmetros usados, tempo, métricas e log. 

Abas: Mapa · Etapas · Alertas · Arquivos · Registro. 

- Mapa (à esquerda): camadas ortomosaico, MDT sombreado, curvas mestra/intermediária, vegetação, borda do voo, VARI; "Comparar antes/depois" mostra as linhas removidas em vermelho tracejado; "Medir" distância e área. 

- Coluna direita de 300 px: alertas com ação ("Ver no mapa", "Marcar como conferido", "Reprocessar com outro perfil") e cartão de resultado das curvas (608 → 14, mestras, km, downloads DXF/SHP). 

- Arquivos: tabela de `outputs` com local (máquina/nuvem), "Abrir pasta na máquina" e "Enviar à nuvem". Registro: logs em mono. 

Outras ações: Cancelar, Reprocessar a partir de uma etapa, Trocar perfil. 

#### **W6. Fila** ( `/fila` ) 

Uma coluna por máquina com cartões de job em ordem; arrastar para reordenar dentro da máquina; pausar e cancelar. 

- **W7. Máquinas** ( `/maquinas` ) 

   - Cartões com nome, estado, GPU, RAM, versão do Metashape, licença (pílula), versão do agente, disco livre, último contato. 

   - Ação principal: Conectar máquina → código de 6 dígitos válido por 10 minutos e link de download do agente. Renomear; Revogar acesso com confirmação. 

   - Alertas automáticos: avaliação com menos de 7 dias, disco com menos de 50 GB, agente desatualizado. 

- **W8. Perfis** ( `/perfis` , `/perfis/[id]` ) 

   - Perfis do sistema com cadeado (não editáveis, duplicáveis) e perfis da empresa. Editor com menu de seções à esquerda seguindo o pipeline: Alinhamento, Nuvem de pontos, Classificação de solo, MDT, Curvas de nível, Ortomosaico, Índice, Exportação. 

Page 18 of 42 

Para o Claude Code 

   - Cada parâmetro com nome, valor, unidade, explicação de uma linha e valor recomendado; fora da faixa segura fica em aviso. Salvar cria nova versão. 

- **W9. Clientes** ( `/clientes` ) 

   - Tabela com nome, documento, contato, número de projetos, última entrega; detalhe com projetos e entregas. 

- **W10. Entregas** ( `/entregas` e modal Conferir e entregar) 

   - Modal: checklist (alertas resolvidos), arquivos a incluir, validade do link, permitir download, mensagem ao cliente. 

   - Cria `deliveries` , sobe os arquivos escolhidos, gera o link `/p/[token]` e texto pronto para WhatsApp/e-mail. 

Lista: projeto, cliente, criada em, validade, visualizações, Copiar link, Desativar. 

- **W11. Configurações** ( `/configuracoes` ) 

Abas: Empresa · Marca (logotipo, cor com prévia e aviso de contraste) · Equipe (convites e papéis) · Padrão de entrega · Plano e cobrança. 

- **W12. Revenda** ( `/revenda` , só plano Revenda) 

   - Organizações clientes com plano, máquinas ativas/limite e pagamento; criar organização; entrar como suporte com registro em `audit_log` . 

- **W13. Portal do cliente** ( `/p/[token]` , público) 

   - Topo com logotipo e cor da empresa, nome do projeto e data do voo; botões Medir e Baixar arquivos. 

   - Mapa ocupando a tela; painel lateral de 300 px com resumo (área, resolução, intervalo das curvas, sistema), downloads e contato. 

Expirado: "Este link não está mais disponível. Fale com <empresa>." 

### Agente local (Windows) 

Janela de 420 × 640 px, raio 14, aberta pelo ícone da bandeja. Cores de `tokens.json` ; segue o tema do Windows. Ícone da bandeja: verde ocioso, roxo processando, âmbar alerta, vermelho erro. 

- **A1. Conectar:** campo do código de 6 dígitos; depois mostra a organização e a cor da marca. Checagens listadas: Metashape encontrado (caminho e versão), licença, GPU, disco livre. 

- **A2. Principal:** estado da conexão; cartões Agisoft (versão) e Licença; cartão "Agora" com projeto, etapa (ex.: 7 de 11), barra, tempo restante e Pausar; fila; último alerta; botões Novo projeto nesta máquina (principal) e Abrir painel. Notificações do Windows em etapas importantes, alertas e fim do projeto. 

Page 19 of 42 

Para o Claude Code 

- **A3. Novo projeto nesta máquina:** escolher pasta → checagem rápida (contagem, GPS, câmera, data) → nome, cliente, perfil → Criar e iniciar. 

- **A4. Checagem das fotos:** lista com pílulas OK/Conferir/Info (GPS, altura de voo, sobreposição, bordas, fotos borradas com miniaturas, GSD previsto); ações Ignorar borradas e seguir, Seguir assim, Cancelar. 

- **A5. Configurações:** pasta de trabalho, caminho do Metashape, iniciar com o Windows, processar só fora do horário, notificações, sair da conta. 

### Plugin do Agisoft 

- Menu Aeromi: Aplicar perfil · Rodar pipeline a partir daqui · Limpar curvas de nível (M1–M9) · Checar fotos do projeto · Enviar status ao painel. 

- Fase 2: painel lateral encaixável com a linha de etapas e os alertas do projeto aberto. 

## Pipeline e algoritmos 

Validado no piloto UFRR (Agisoft Metashape Professional 2.3.2, 102 fotos do DJI Air 2S, Boa Vista/RR), exceto o que está marcado "a validar". 

### Etapas 

|#|`stage`|O que faz|Parâmetros do perfil<br>topografia_plana|Tempo no<br>piloto|
|---|---|---|---|---|
|0|`photo_check`|Fora do Metashape:<br>EXIF e pixels das<br>fotos|ver Checagem das<br>fotos|segundos|
|1|`align`|Cria/abre o .psx,<br>adiciona fotos,<br>converte<br>coordenadas, alinha|precisão Alta; pré-<br>seleção genérica e de<br>referência; 40.000<br>pontos-chave; 4.000 de<br>ligação|~1 min|
|2|`optimize`|Otimiza câmeras|f, cx, cy, k1, k2, k3, p1, p2|segundos|
|3|`point_cloud`|Mapas de<br>profundidade e<br>nuvem densa|qualidade Alta;<br>filtragem Leve; calcular<br>confiança|~15 min|
|4|`classify_ground`|Classifica pontos de<br>solo|ângulo 10°; distância 0,5<br>m; declividade 10°;<br>célula 50 m|<1 min|



Page 20 of 42 

Para o Claude Code 

|#|`stage`|O que faz|Parâmetros do perfil<br>topografia_plana|Tempo no<br>piloto|
|---|---|---|---|---|
|5|`dtm`|MDE só com classe<br>Ground|interpolação ativada;<br>0,10 m; não substitui o<br>MDS|<1 min|
|6|`dsm`|MDE com todas as<br>classes|interpolação<br>Extrapolada; resolução<br>automática (~3,6 cm)|<1 min|
|7|`contours`|Exporta o MDT (e o MDS) e<br>roda a limpeza M1–M9|ver Limpeza de curvas|~3 s|
|8|`orthomosaic`|Ortomosaico sobre o<br>MDS|Mosaico; refinar linhas<br>de costura; preencher<br>buracos; pixel = GSD|~3 min|
|9|`vegetation_index`|Calculadora raster|VARI = (B2 − B1) / (B2 +<br>B1 − B3); paleta −0,2 a<br>0,2|segundos|
|10|`export`|GeoTIFF e relatório<br>PDF|ver Padrão de arquivos|~3 min|



- Salvar o .psx antes da etapa 5: o Metashape exige projeto salvo para MDE e ortomosaico. Modo demo não salva → bloquear com erro claro ( `LICENSE_DEMO` ). Cada etapa salva o projeto ao terminar, para poder retomar. 

- O MDT da etapa 5 vira o MDE ativo; a etapa 6 gera o MDS; a etapa 7 (curvas) usa MDT e MDS, e a etapa 8 usa o MDS. **Ordem trocada em relação ao PDF original** (MDS antes das curvas): a suavização M3 precisa do MDS para achar a vegetação. Guardar as chaves dos dois MDEs em `job.metrics` . 

### Sistema de coordenadas automático (crs.py) 

1. Latitude e longitude médias das fotos (EXIF GPS, WGS 84). 

2. Zona UTM = `floor((lon + 180) / 6) + 1` ; hemisfério pelo sinal da latitude. 

3. EPSG SIRGAS 2000 / UTM: norte `31954 + zona` ; sul `31960 + zona` . Conferir com a tabela: 

|Zona|Norte|Sul|
|---|---|---|
|17|31971|31977|
|18|31972|31978|
|19|31973|31979|



Page 21 of 42 

Para o Claude Code 

|Zona|Norte|Sul|
|---|---|---|
|20|31974|31980|
|21|31975|31981|
|22|31976|31982|
|23|—|31983|
|24|—|31984|
|25|—|31985|



4. Teste obrigatório: UFRR (lat 2,869, lon −60,71) → zona 20N → EPSG:31974. 

5. Converter câmeras e marcadores de EPSG:4326 para o código encontrado antes do alinhamento. 

### Checagem das fotos (photo_check) 

|Checagem|Como|Limite padrão|
|---|---|---|
|GPS presente|EXIF GPSLatitude/GPSLongitude|100% das fotos|
|Altura de voo|RelAltitude do XMP DJI|variação < 15%|
|Fotos borradas|Variância do Laplaciano na imagem<br>reduzida para 1.000 px|< 40% da mediana do<br>voo|
|Sobreposição<br>estimada|Pegada = altura × sensor / focal; distância<br>entre fotos e entre linhas|frontal ≥ 70%, lateral ≥<br>60%|
|Cobertura de borda|Envelope das pegadas encolhido em 1<br>pegada; área fora com < 3 fotos|< 10% da área|
|Câmera|Modelo e focal do EXIF|avisar se<br>desconhecida|
|GSD previsto|altura × pixel / focal|informativo|



### Limpeza de curvas de nível (M1–M9) 

Implementação de referência: `reference/curvas_limpas.py` (UFRR: 608 → 14 curvas em ~3 s). Entrada: MDT e, se houver, MDS. Saída: SHP, DXF (camadas CURVAS_MESTRAS e CURVAS_INTERMEDIARIAS), GeoJSON para o painel, imagem de comparação e relatório JSON. 

Page 22 of 42 

Para o Claude Code 

|Etapa|Parâmetro|Padrão|O que faz|
|---|---|---|---|
|M1 Reamostragem|`grade_m`|0,5|Média em blocos para a<br>escala da curva|
|M2 Calombos|`janela_mediana_m`,|4,0 ·|Troca pela mediana o|
|pequenos|`limite_residuo_m`|0,25|ponto que foge dela|
|M2b Calombos|`janela_mediana2_m`,|15,0 ·|Mesma lógica em|
|grandes|`limite_residuo2_m`|0,40|escala maior +<br>dilatação de 2 células|
|M3 Suavização<br>adaptativa|`sigma_solo_m`,<br>`sigma_vegetacao_m`,<br>`altura_vegetacao_m`|0,75 · 3,0<br>· 1,0|Leve no solo, forte<br>onde MDS − MDT > 1 m|
|M4 Borda|`borda_m`|3,0|Erosão da área válida|
|M5 Geração|`intervalo_m`|1,0|Marching squares nos<br>níveis múltiplos do<br>intervalo|
|M6 Fechadas<br>pequenas|`area_min_fechada_m2`|100|Remove bolinhas|
|M7 Fragmentos|`compr_min_aberta_m`|15|Remove trechos soltos|
|M8 Traço|`tolerancia_simpl_m`,<br>`chaikin_iter`|0,10 · 2|Douglas-Peucker +<br>Chaikin|
|M9 Classificação|`mestra_cada`|5|Mestra a cada 5<br>intervalos|



Resultado no UFRR: 4,7% do terreno corrigido, 15,5% tratado como vegetação, 11 fechadas e 19 fragmentos removidos, 14 curvas, 2,85 km. Risco: M2/M2b podem achatar valas e leiras reais com menos de ~10 m e 0,4 m → alerta `CONTOUR_TERRAIN_CORRECTED` quando a área corrigida passar de 3%. 

### Alertas (códigos fixos) 

|Código|Severidade|Quando|Texto para o usuário|
|---|---|---|---|
|`PHOTOS_NO_GPS`|danger|Foto sem GPS|"{n} fotos sem GPS. Elas<br>ficam fora do<br>alinhamento."|



Page 23 of 42 

Para o Claude Code 

|Código|Severidade|Quando|Texto para o usuário|
|---|---|---|---|
|`PHOTOS_BLURRY`|warning|Fotos borradas|"{n} fotos borradas.<br>Recomendado ignorar."|
|`PHOTOS_LOW_OVERLAP`|warning|Sobreposição<br>abaixo do limite|"Sobreposição estimada<br>de {f}% frontal e {l}%<br>lateral. Pode haver<br>falhas."|
|`FLIGHT_EDGE_WEAK`|warning|Borda com < 3<br>fotos > 10%|"Bordas com pouca<br>cobertura em {pct}% da<br>área. Espere manchas<br>nas extremidades."|
|`ALIGN_PARTIAL`|danger|Fotos não<br>alinhadas|"{n} de {total} fotos não<br>alinharam."|
|`LICENSE_DEMO`|danger|Metashape em<br>modo demo|"O Agisoft está em<br>modo demonstração:<br>não salva nem exporta.<br>Ative a licença."|
|`LICENSE_TRIAL_ENDING`|warning|Avaliação com < 7<br>dias|"A licença de avaliação<br>vence em {d} dias."|
|`CONTOUR_TERRAIN_CORRECTED`|warning|Área corrigida ><br>3%|"{pct}% do terreno foi<br>corrigido. Confira valas<br>e leiras nas áreas<br>marcadas."|
|`CONTOUR_RESULT`|info|Sempre|"{antes} linhas brutas<br>viraram {depois}<br>curvas."|
|`RGB_NO_NDVI`|info|Índice pedido<br>com câmera RGB|"Câmera RGB: entregue<br>VARI. NDVI exige<br>câmera multiespectral."|
|`NO_GCP`|info|Sem pontos de<br>controle|"Sem pontos de<br>controle: precisão<br>absoluta de 1 a 3 m."|
|`DISK_LOW`|warning|Disco < 50 GB|"Pouco espaço em<br>disco: {gb} GB livres."|



Page 24 of 42 

Para o Claude Code 

### Padrão de arquivos 

`<PROJETO>_<produto>.<ext>` na pasta `saida/` : `_ortomosaico.tif` , `_MDT.tif` , `_MDS.tif` , `_VARI_cores.tif` , `_VARI_valores.tif` , `_curvas.shp/.dxf/.geojson` , `_curvas_comparacao.png` , `_relatorio.pdf` , `_previa.webp` . GeoTIFF com LZW, tiled, overviews e canal alfa; MDE com nodata −32767; sistema do projeto. 

### Aplicação localizada em taxa fixa (acrescentada em 01/12/2026, pedido do operador)

Aba "Pulverização" do projeto (`/projetos/{id}?aba=pulverizacao`). O operador marca as áreas a pulverizar e informa uma
única taxa (L/ha); não há taxa variável.

- **Talhão** (opcional): polígono desenhado no mapa; limita a busca e serve de área de referência.
- **Busca automática** (só no programa instalado, sobre `<PROJETO>_mapa.mbtiles`): excesso de verde
  (2g − r − b)/(r+g+b), para verde sobre solo exposto. Parâmetros: sensibilidade, menor mancha (m²) e margem (m), com
  valores iniciais em `pulverizacao_padrao.json`. Não separa planta daninha de cultura.
- **Revisão**: desenhar e apagar manchas; desfazer. O plano é salvo sozinho (um por projeto, tabela `spray_plans`).
- **Exportação**: `DJI/ShapeFile/<PROJETO>_manchas_<data-hora>.shp/.shx/.dbf/.prj` (polígonos, WGS 84; campos ID,
  AREA_M2, TAXA_L_HA, CALDA_L) e `_talhao_`, mais pasta `Aeromi_<PROJETO>_<data-hora>/` com KML, GeoJSON, CSV e
  LEIA-ME. No programa grava no cartão SD sem substituir arquivos; no site baixa um ZIP.
- **Exportar dados** (programa instalado): copia os resultados escolhidos para uma pasta, pendrive ou HD externo.

### Painel e navegação (revisão de 01/12/2026, pedido do operador; substitui o visual de 30/11/2026)

Menu lateral de vidro translúcido (Painel, Projetos, Pulverização, Fila, Perfis, Máquinas, Clientes, Entregas e Revenda no
site, Configurações), barra superior com busca, alertas, tema e usuário; tema claro por padrão. **Painel** (`/`):
quatro totais, mapa do talhão em destaque, tempo para pulverizar, dados do levantamento, alertas recentes, projetos e
computador. **Pulverização** (`/pulverizacao`): lista dos levantamentos com o resumo de cada plano.

**Tempo para pulverizar:** MET Norway (uso comercial permitido, atribuição obrigatória, exige contato no pedido).
Desligado por padrão. Painel "Tempo no talhão": temperatura, umidade, vento e direção, chuva, Delta T e ponto de
orvalho (calculados), nuvens, pressão, 24 horas com a indicação de cada uma, melhor janela (2 h ou mais) e 5 dias; o serviço não informa rajada nem probabilidade de
chuva fora dos países nórdicos. "Favorável" segue `spray-weather.json` (referência geral, a confirmar com agrônomo).

### A validar no Metashape (antes de fechar a fase 1) 

- Rodar `run_stage.py` pelo módulo Python e por `metashape.exe -r` (com `-platform offscreen` ). 

- Assinaturas de `classifyGroundPoints` , `buildDem(classes=...)` , `exportRaster` e `importShapes` na versão 2.3. 

- Callback de progresso nas chamadas longas. 

- Instalação de scipy e scikit-image no Python do Metashape. 

### pipeline/perfis_padrao.json 

Só `topografia_plana` foi validado; os outros são pontos de partida para calibrar em campo. 

```
{
  "perfis": [
    {
      "id": "topografia_plana",
      "nome": "Topografia — terreno plano",
      "terreno": "Plano ou suave, vegetação esparsa, construções baixas",
      "entrega": "Ortomosaico, MDT, curvas de 1 m, VARI, relatório",
      "validado": "UFRR, Boa Vista/RR, 102 fotos, Air 2S",
      "params": {
        "align": { "precisao": "alta", "preselecao_generica": true,
"preselecao_referencia": "origem", "pontos_chave": 40000, "pontos_ligacao":
4000 },
        "optimize": { "ajustar": ["f", "cx", "cy", "k1", "k2", "k3", "p1",
"p2"] },
        "point_cloud": { "qualidade": "alta", "filtragem": "leve",
"calcular_confianca": true },
        "classify_ground": { "max_angle_graus": 10, "max_distance_m": 0.5,
"max_slope_graus": 10, "cell_size_m": 50 },
        "dtm": { "classes": ["ground"], "interpolacao": "ativada",
"resolucao_m": 0.10 },
        "contours": {
          "intervalo_m": 1.0, "mestra_cada": 5, "grade_m": 0.5,
          "janela_mediana_m": 4.0, "limite_residuo_m": 0.25,
          "janela_mediana2_m": 15.0, "limite_residuo2_m": 0.40,
```

Page 25 of 42 

Para o Claude Code 

```
          "sigma_solo_m": 0.75, "sigma_vegetacao_m": 3.0,
"altura_vegetacao_m": 1.0,
          "borda_m": 3.0, "area_min_fechada_m2": 100, "compr_min_aberta_m":
15,
          "tolerancia_simpl_m": 0.10, "chaikin_iter": 2
        },
        "dsm": { "interpolacao": "extrapolada", "resolucao_m": "auto" },
        "orthomosaic": { "superficie": "dsm", "modo": "mosaico",
"refinar_costura": true, "preencher_buracos": true, "pixel_m": "auto" },
        "vegetation_index": { "indice": "VARI", "formula": "(B2-B1)/(B2+B1-
B3)", "faixa": [-0.2, 0.2] },
        "export": { "compressao": "LZW", "tiled": true, "overviews": true,
"alfa": true, "nodata_mde": -32767 }
      }
    },
    {
      "id": "topografia_encosta", "nome": "Topografia — encosta", "terreno":
"Declividade média a forte, taludes, morros",
      "entrega": "Ortomosaico, MDT, curvas de 1 m, relatório", "validado":
"não (ponto de partida)", "herda": "topografia_plana",
      "params": {
        "classify_ground": { "max_angle_graus": 15, "max_distance_m": 1.0,
"max_slope_graus": 25, "cell_size_m": 40 },
        "contours": { "limite_residuo2_m": 0.80, "sigma_solo_m": 0.5,
"area_min_fechada_m2": 60 }
      }
    },
    {
      "id": "agricola", "nome": "Agrícola — vigor e falhas", "terreno":
"Lavoura ou pasto",
      "entrega": "Ortomosaico, VARI em cores e em valores, relatório",
"validado": "não (ponto de partida)", "herda": "topografia_plana",
      "params": { "point_cloud": { "qualidade": "media", "filtragem":
"moderada" } },
      "pular": ["classify_ground", "dtm", "contours"]
    },
    {
      "id": "obra_urbana", "nome": "Obra e área urbana", "terreno":
"Construções, pátios, terraplenagem",
      "entrega": "Ortomosaico, MDS, MDT, curvas de 0,5 m, relatório",
"validado": "não (ponto de partida)", "herda": "topografia_plana",
      "params": {
        "classify_ground": { "max_angle_graus": 10, "max_distance_m": 0.3,
"cell_size_m": 80 },
        "contours": { "intervalo_m": 0.5, "mestra_cada": 5, "grade_m": 0.25,
"area_min_fechada_m2": 40, "compr_min_aberta_m": 8 }
```

Page 26 of 42 

Para o Claude Code 

```
      }
    },
    {
      "id": "previa_rapida", "nome": "Prévia rápida (conferência em campo)",
"terreno": "Qualquer",
      "entrega": "Ortomosaico de baixa resolução para conferir cobertura",
"validado": "não (ponto de partida)", "herda": "topografia_plana",
      "params": { "align": { "precisao": "media" }, "point_cloud": {
"qualidade": "baixa", "filtragem": "moderada" } },
      "pular": ["classify_ground", "dtm", "contours", "vegetation_index"]
    }
  ]
}
```

## Roteiro de tarefas 

Uma tarefa por sessão do Claude Code, na ordem. Comece cada sessão com `/clear` e cole o prompt; o Claude Code lê o CLAUDE.md sozinho. Só passe para a próxima quando os critérios de aceite estiverem cumpridos. 

### Fase 0 — Base 

#### **T0.1 Montar o monorepo** 

Leia CLAUDE.md e a seção "Arquitetura" de docs/especificacao.md. Crie a estrutura de pastas do monorepo descrita em "Estrutura do repositório", com README em cada app e package. Crie os arquivos dos blocos de código da especificação nos caminhos indicados nos títulos (design/tokens.css, design/tailwind.preset.js, design/tokens.json, packages/pipeline/terraco_pipeline/perfis_padrao.json, reference/curvas_limpas.py, reference/limpeza_curvas_metashape.py). Configure .gitignore (Python, Node, .psx/.files do Metashape, GeoTIFF). Não crie funcionalidades ainda. 

Aceite: estrutura igual à do documento; arquivos de design e referência idênticos aos blocos; nenhum arquivo grande versionado. 

#### **T0.2 Pacote de pipeline com testes** 

Page 27 of 42 

Para o Claude Code 

Crie packages/pipeline como pacote Python terraco_pipeline (pyproject.toml, Python 3.11). Mova reference/curvas_limpas.py para terraco_pipeline/contours/ sem mudar o algoritmo, separando em módulos (raster_io, terrain, vectors, writers). Crie crs.py conforme "Sistema de coordenadas automático" e profiles.py que carrega perfis_padrao.json resolvendo "herda". Testes pytest: UFRR = EPSG 31974; tabela de zonas 17–25; herança de perfis; limpeza de curvas num MDT sintético (cone + ruído) que deve gerar curvas concêntricas e remover os calombos. 

Aceite: pytest verde; teste do UFRR passa; sem dependência de GDAL. 

Fase 1 — Agente local e pipeline (uso interno) 

**T1.1 Checagem das fotos** 

Implemente terraco_pipeline/photo_check conforme "Checagem das fotos": EXIF/XMP DJI com Pillow, borrão por variância do Laplaciano, sobreposição e cobertura de borda, GSD previsto. Saída em pydantic com métricas e alertas usando os códigos fixos. Teste com JPEGs sintéticos com EXIF GPS. 

Aceite: menos de 30 s para 100 fotos; códigos e textos exatos da tabela de alertas. 

**T1.2 Executor de etapas no Metashape** 

Crie terraco_pipeline/run_stage.py e stages/*.py conforme a tabela "Etapas". Cada etapa recebe job.json, abre o .psx, aplica o perfil, salva e escreve progress.jsonl via callback. Isole a API do Metashape em metashape_api.py com funções finas, para simular nos testes. Modo --dry-run sem Metashape. Liste no topo de metashape_api.py as assinaturas a confirmar na versão 2.3. 

Aceite: dry-run funciona; testes cobrem ordem das etapas, "salvar antes do MDE" e retomada. 

**T1.3 Validação real no Metashape (sessão acompanhada)** 

Vamos validar run_stage.py no Metashape real com as fotos do UFRR. Gere um roteiro passo a passo para eu executar etapa por etapa e um script de diagnóstico que imprime versão, estado da licença e testa cada assinatura de metashape_api.py. 

Aceite: as 11 etapas rodam no UFRR com resultado comparável ao piloto (102/102 fotos, ~48 milhões de pontos, 14 curvas). 

**T1.4 Agente: núcleo** 

Page 28 of 42 

Para o Claude Code 

Crie apps/agent (Python 3.11): fila local em SQLite, etapas em subprocesso, leitura de progress.jsonl, retomada após reinício, outbox sem internet, cliente HTTP da "API entre agente e painel" com servidor falso para testes. Detecte o Metashape no Windows e o estado da licença. 

Aceite: matar o processo no meio de uma etapa e reabrir retoma; eventos sem rede chegam depois. 

**T1.5 Agente: interface** 

Crie a interface do agente com PySide6 conforme as telas A1–A5 e as cores de design/tokens.json (claro e escuro). Ícone da bandeja com as 4 cores de estado, notificações do Windows, janela 420×640. Empacote com PyInstaller. 

Aceite: telas como o protótipo; .exe abre numa máquina limpa. 

#### **T1.6 Plugin do Metashape** 

Transforme reference/limpeza_curvas_metashape.py em apps/plugin-metashape usando terraco_pipeline. Menu "Aeromi" com os itens da seção "Plugin do Agisoft". Instruções de instalação das dependências no Python do Metashape. 

Aceite: menu aparece; "Limpar curvas de nível" no UFRR gera as mesmas 14 curvas. 

### Fase 2 — Painel web 

**T2.1 Supabase: banco e segurança** 

Crie supabase/migrations com o "Modelo de dados", enums como CHECK, índices por org_id, RLS em todas as tabelas (membro vê só a própria organização; revendedor vê as filhas). seed.sql com os perfis de perfis_padrao.json como perfis do sistema. Testes provando que uma organização não lê dados de outra. 

Aceite: migrações aplicam do zero; testes de isolamento passam. 

**T2.2 Next.js: base, tokens e layout** 

Crie apps/web com Next.js 15, TypeScript, Tailwind usando design/tailwind.preset.js e importando design/tokens.css, shadcn/ui ajustado aos tokens, fontes Inter e JetBrains Mono. Layout base do design system (menu 232 px, barra 56 px, responsivo), tema claro/escuro, login e criação de conta (W1) com Supabase Auth. Proibido usar cores do Tailwind padrão. 

Page 29 of 42 

Para o Claude Code 

Aceite: layout como o protótipo; troca de tema funciona; nenhuma classe -gray-, -greenou -slate- no código. 

**T2.3 API do agente** 

Implemente as rotas /api/agent/* com token hasheado, validação zod, limite de taxa no /progress e testes de integração. Tela W7 com código de pareamento. 

Aceite: o agente da fase 1 conecta, manda heartbeat e progresso; a máquina aparece online. 

**T2.4 Projetos e tempo real** 

Implemente W2, W3, W4 e W5 com Supabase Realtime. Mapa MapLibre com prévia do ortomosaico e curvas em GeoJSON nas cores de mapa dos tokens; modo "Comparar antes/depois". 

Aceite: um projeto processado pelo agente aparece com a linha de etapas andando sozinha. 

**T2.5 Perfis, fila, clientes** 

Implemente W6, W8 (editor por seções com a explicação de cada parâmetro) e W9. 

Aceite: perfis do sistema não editáveis e duplicáveis; salvar cria nova versão. 

**T2.6 Entregas e portal do cliente** 

Implemente W10 e W13 (/p/[token] público) com marca da organização, mapa, medição e downloads por URL assinada. 

Aceite: link abre sem login, expira na data e conta visualizações. 

### Fase 3 — Revenda 

- **T3.1 Marca própria:** W11 com aba Marca, cálculo de hover/subtle, contraste 4,5:1, logotipo no menu, portal, relatório e agente. 

- **T3.2 Revenda e cobrança:** W12 e `subscriptions` com limite de máquinas; integração de pagamento (definir: Stripe, Asaas ou Mercado Pago). 

- **T3.3 Relatório PDF próprio:** em português, com marca, mapas, parâmetros, alertas e o aviso `NO_GCP` quando aplicável. 

Page 30 of 42 

Para o Claude Code 

### Definição de pronto (toda tarefa) 

Testes passando, com testes novos para o que foi criado. 

Textos em português do Brasil, seguindo "Texto da interface". 

Só tokens de design; nenhuma cor escrita à mão. 

Estados vazio, carregando e erro. 

Commit claro; CLAUDE.md atualizado se mudou alguma convenção. 

## Código de referência 

Scripts validados no piloto UFRR. O algoritmo de `curvas_limpas.py` gerou o resultado 608 → 14 curvas e não deve mudar sem teste comparativo. `limpeza_curvas_metashape.py` ainda não rodou dentro do Metashape (tarefa T1.3). 

### reference/curvas_limpas.py 

```
#!/usr/bin/env python3
"""
curvas_limpas.py — limpeza automática de curvas de nível geradas por drone.
Entrada:  MDT (GeoTIFF, só solo) e, opcionalmente, MDS (GeoTIFF com
vegetação)
```

```
Saída:    curvas limpas em SHP e DXF, imagem de comparação e relatório
```

```
Métodos (na ordem): M1 reamostragem; M2/M2b calombos e poços; M3 suavização
adaptativa;
M4 borda; M5 geração; M6 fechadas pequenas; M7 fragmentos; M8 simplificação e
Chaikin;
```

```
M9 mestras e intermediárias.
```

```
Dependências: numpy, scipy, scikit-image, tifffile, Pillow, matplotlib (só
para a imagem).
Não depende de GDAL nem de bibliotecas de shapefile.
"""
import argparse, json, math, os, struct, datetime
import numpy as np
import tifffile
from scipy import ndimage
from skimage import measure
```

```
PADRAO = {
    "intervalo_m": 1.0,          # equidistância das curvas
    "mestra_cada": 5,            # curva mestra a cada N intervalos
    "grade_m": 0.5,              # M1: resolução de trabalho
```

Page 31 of 42 

Para o Claude Code 

```
    "janela_mediana_m": 4.0,     # M2: tamanho da vizinhança
    "limite_residuo_m": 0.25,    # M2: desvio máximo aceito em relação à
mediana
    "janela_mediana2_m": 15.0,   # M2b: vizinhança maior, para poços/calombos
de ~10 m
    "limite_residuo2_m": 0.40,   # M2b: desvio máximo na escala maior
    "sigma_solo_m": 0.75,        # M3: suavização em solo exposto
    "sigma_vegetacao_m": 3.0,    # M3: suavização sob vegetação
    "altura_vegetacao_m": 1.0,   # M3: MDS - MDT acima disso =
vegetação/construção
    "borda_m": 3.0,              # M4: faixa removida na borda do voo
    "area_min_fechada_m2": 100,  # M6: curva fechada menor que isso é
removida
    "compr_min_aberta_m": 15,    # M7: fragmento aberto menor que isso é
removido
    "tolerancia_simpl_m": 0.10,  # M8: Douglas-Peucker
    "chaikin_iter": 2,           # M8: suavização do traço
}
def ler_geotiff(caminho):
    t = tifffile.TiffFile(caminho)
    p = t.pages[0]
    try:
        z = p.asarray().astype(np.float64)
    except ValueError:  # compressão sem o pacote imagecodecs: lê pelo Pillow
        from PIL import Image
        z = np.array(Image.open(caminho)).astype(np.float64)
    sx, sy, _ = p.tags["ModelPixelScaleTag"].value
    tp = p.tags["ModelTiepointTag"].value
    x0, y0 = tp[3] - tp[0] * sx, tp[4] + tp[1] * sy
    nodata = float(p.tags["GDAL_NODATA"].value) if "GDAL_NODATA" in p.tags
else None
    if nodata is not None:
        z[z == nodata] = np.nan
    z[z < -1e4] = np.nan
    return z, (x0, y0, sx, sy)
def reamostrar_media(z, geo, passo_m):
    """M1: média em blocos, ignorando células sem dado."""
    x0, y0, sx, sy = geo
    k = max(1, int(round(passo_m / sx)))
    h, w = (z.shape[0] // k) * k, (z.shape[1] // k) * k
    zz = z[:h, :w].reshape(h // k, k, w // k, k)
    valid = np.isfinite(zz)
    soma = np.where(valid, zz, 0).sum(axis=(1, 3))
    n = valid.sum(axis=(1, 3))
```

Page 32 of 42 

Para o Claude Code 

```
    with np.errstate(invalid="ignore", divide="ignore"):
        out = soma / n
    out[n < (k * k) / 2] = np.nan
    return out, (x0, y0, sx * k, sy * k)
```

```
def amostrar_em(z_src, geo_src, geo_dst, shape_dst):
    """Lê z_src nas coordenadas dos centros da grade destino (vizinho mais
próximo)."""
    x0, y0, sx, sy = geo_dst
    X0, Y0, SX, SY = geo_src
    cols = (x0 + (np.arange(shape_dst[1]) + 0.5) * sx - X0) / SX
    rows = (Y0 - (y0 - (np.arange(shape_dst[0]) + 0.5) * sy)) / SY
    ci = np.clip(cols.astype(int), 0, z_src.shape[1] - 1)
    ri = np.clip(rows.astype(int), 0, z_src.shape[0] - 1)
    return z_src[np.ix_(ri, ci)]
```

```
def suavizar_com_lacunas(z, sigma_px):
    valid = np.isfinite(z)
    num = ndimage.gaussian_filter(np.where(valid, z, 0.0), sigma_px)
    den = ndimage.gaussian_filter(valid.astype(float), sigma_px)
    with np.errstate(invalid="ignore", divide="ignore"):
        out = num / den
    out[~valid] = np.nan
    return out
```

```
def tratar_terreno(mdt, geo, mds=None, geo_mds=None, P=PADRAO, log=None):
    log = log if log is not None else {}
    z, g = reamostrar_media(mdt, geo, P["grade_m"])                        #
M1
    px = g[2]
    valid = np.isfinite(z)
    # M2: calombos e poços residuais
    fill = np.where(valid, z, np.nanmedian(z))
    w = max(3, int(round(P["janela_mediana_m"] / px)) | 1)
    med = ndimage.median_filter(fill, size=w)
    resid = z - med
    outl = valid & (np.abs(resid) > P["limite_residuo_m"])
    z2 = np.where(outl, med, z)
    # M2b: segunda passada em escala maior (poços e calombos de ~10 m)
    fill2 = np.where(valid, z2, np.nanmedian(z2))
    w2 = max(3, int(round(P["janela_mediana2_m"] / px)) | 1)
    med2 = ndimage.median_filter(fill2, size=w2)
    resid2 = z2 - med2
    outl2 = valid & (np.abs(resid2) > P["limite_residuo2_m"])
    outl2 = ndimage.binary_dilation(outl2, iterations=2) & valid   # pega a
```

Page 33 of 42 

Para o Claude Code 

```
encosta do poço
    z2 = np.where(outl2, med2, z2)
    log["M2_celulas_corrigidas_pct"] = round(100 * (outl | outl2).sum() /
valid.sum(), 2)
    # M3: suavização adaptativa
    s_solo = suavizar_com_lacunas(z2, P["sigma_solo_m"] / px)
    s_veg = suavizar_com_lacunas(z2, P["sigma_vegetacao_m"] / px)
    peso = np.zeros_like(z2)
    if mds is not None:
        mds_g = amostrar_em(mds, geo_mds, g, z2.shape)
        chm = mds_g - z2
        veg = np.isfinite(chm) & (chm > P["altura_vegetacao_m"])
        peso = ndimage.gaussian_filter(veg.astype(float), 2.0)
        log["M3_area_vegetacao_pct"] = round(100 * veg.sum() / valid.sum(),
1)
    zt = (1 - peso) * s_solo + peso * s_veg
    # M4: faixa de borda
    nb = int(round(P["borda_m"] / px))
    interior = ndimage.binary_erosion(valid, iterations=nb) if nb > 0 else
valid
    zt[~interior] = np.nan
    return zt, g, peso, log
def comprimento(xy):
    d = np.diff(xy, axis=0)
    return float(np.hypot(d[:, 0], d[:, 1]).sum())
def area_poligono(xy):
    x, y = xy[:, 0], xy[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))
def fechada(xy, tol=1e-6):
    return len(xy) > 3 and np.hypot(*(xy[0] - xy[-1])) < tol
def douglas_peucker(xy, tol):
    if len(xy) < 3:
        return xy
    keep = np.zeros(len(xy), bool); keep[0] = keep[-1] = True
    pilha = [(0, len(xy) - 1)]
    while pilha:
        i, j = pilha.pop()
        if j <= i + 1:
            continue
        a, b = xy[i], xy[j]
```

Page 34 of 42 

Para o Claude Code 

```
        ab = b - a; L = np.hypot(*ab)
        seg = xy[i + 1:j]
        if L == 0:
            d = np.hypot(*(seg - a).T)
        else:
            d = np.abs(ab[0] * (seg[:, 1] - a[1]) - ab[1] * (seg[:, 0] -
a[0])) / L
        k = int(np.argmax(d))
        if d[k] > tol:
            m = i + 1 + k; keep[m] = True
            pilha += [(i, m), (m, j)]
    return xy[keep]
def chaikin(xy, it, closed):
    for _ in range(it):
        if len(xy) < 3:
            break
        pts = xy[:-1] if closed else xy
        p0 = pts; p1 = np.roll(pts, -1, axis=0)
        if not closed:
            p0, p1 = pts[:-1], pts[1:]
        q = 0.75 * p0 + 0.25 * p1
        r = 0.25 * p0 + 0.75 * p1
        novo = np.empty((2 * len(q), 2)); novo[0::2] = q; novo[1::2] = r
        if closed:
            novo = np.vstack([novo, novo[:1]])
        else:
            novo = np.vstack([xy[:1], novo, xy[-1:]])
        xy = novo
    return xy
def gerar_curvas(zt, g, P=PADRAO, log=None):
    log = log if log is not None else {}
    x0, y0, sx, sy = g
    zmin, zmax = np.nanmin(zt), np.nanmax(zt)
    I = P["intervalo_m"]
    niveis = np.arange(math.ceil(zmin / I) * I, zmax + 1e-9, I)
    campo = np.where(np.isfinite(zt), zt, np.nan)
    brutas, finais = 0, []
    cont = {"M6_fechadas_pequenas": 0, "M7_fragmentos_curtos": 0}
    for nv in niveis:
        for c in measure.find_contours(campo, nv):
            brutas += 1
            xy = np.column_stack([x0 + (c[:, 1] + 0.5) * sx, y0 - (c[:, 0] +
0.5) * sy])
            fe = fechada(xy, tol=sx * 0.01)
```

Page 35 of 42 

Para o Claude Code 

```
            if fe and area_poligono(xy) < P["area_min_fechada_m2"]:
# M6
                cont["M6_fechadas_pequenas"] += 1; continue
            if not fe and comprimento(xy) < P["compr_min_aberta_m"]:
# M7
                cont["M7_fragmentos_curtos"] += 1; continue
            xy = douglas_peucker(xy, P["tolerancia_simpl_m"])
# M8
            xy = chaikin(xy, P["chaikin_iter"], fe)
            idx = int(round(nv / I))
            tipo = "MESTRA" if idx % P["mestra_cada"] == 0 else
"INTERMEDIARIA"   # M9
            finais.append({"elev": float(nv), "tipo": tipo, "xy": xy,
"fechada": fe})
    log.update(cont)
    log["curvas_geradas_antes_dos_filtros"] = brutas
    log["curvas_finais"] = len(finais)
    return finais, log
def ler_shp_linhas(caminho):
    with open(caminho, "rb") as f:
        dados = f.read()
    pos, linhas = 100, []
    while pos < len(dados):
        _, tam = struct.unpack(">ii", dados[pos:pos + 8]); pos += 8
        rec = dados[pos:pos + tam * 2]; pos += tam * 2
        tipo = struct.unpack("<i", rec[:4])[0]
        if tipo not in (3, 13, 23):
            continue
        npart, npts = struct.unpack("<ii", rec[36:44])
        partes = struct.unpack("<%di" % npart, rec[44:44 + 4 * npart])
        o = 44 + 4 * npart
        pts = np.frombuffer(rec[o:o + 16 * npts], "<f8").reshape(-1, 2)
        lim = list(partes) + [npts]
        for a, b in zip(lim[:-1], lim[1:]):
            linhas.append(pts[a:b])
    return linhas
def escrever_shp(base, curvas, prj_origem=None):
    recs = []
    for c in curvas:
        xy = c["xy"]
        conteudo = struct.pack("<i4d", 3, xy[:, 0].min(), xy[:, 1].min(),
xy[:, 0].max(), xy[:, 1].max())
        conteudo += struct.pack("<iii", 1, len(xy), 0) + xy.astype("
<f8").tobytes()
```

Page 36 of 42 

Para o Claude Code 

```
        recs.append(conteudo)
    allxy = np.vstack([c["xy"] for c in curvas])
    bbox = (allxy[:, 0].min(), allxy[:, 1].min(), allxy[:, 0].max(), allxy[:,
1].max())
    def cab(tam_bytes):
        return struct.pack(">7i", 9994, 0, 0, 0, 0, 0, tam_bytes // 2) +
struct.pack("<2i4d4d", 1000, 3, *bbox, 0, 0, 0, 0)
    corpo, idx, off = b"", b"", 50
    for i, r in enumerate(recs, 1):
        corpo += struct.pack(">ii", i, len(r) // 2) + r
        idx += struct.pack(">ii", off, len(r) // 2)
        off += 4 + len(r) // 2
    with open(base + ".shp", "wb") as f:
        f.write(cab(100 + len(corpo)) + corpo)
    with open(base + ".shx", "wb") as f:
        f.write(cab(100 + len(idx)) + idx)
    campos = [("ELEV", "N", 10, 2), ("TIPO", "C", 13, 0), ("COMPR_M", "N",
12, 2)]
    hoje = datetime.date.today()
    tam_reg = 1 + sum(c[2] for c in campos)
    cab_dbf = struct.pack("<BBBBIHH20x", 3, hoje.year - 1900, hoje.month,
hoje.day,
                          len(curvas), 32 + 32 * len(campos) + 1, tam_reg)
    for nome, t, tam, dec in campos:
        cab_dbf += struct.pack("<11sc4xBB14x", nome.encode(), t.encode(),
tam, dec)
    cab_dbf += b"\r"
    regs = b""
    for c in curvas:
        regs += b" " + ("%10.2f" % c["elev"]).encode() +
c["tipo"].ljust(13).encode()[:13] \
                + ("%12.2f" % comprimento(c["xy"])).encode()
    with open(base + ".dbf", "wb") as f:
        f.write(cab_dbf + regs + b"\x1a")
    if prj_origem and os.path.exists(prj_origem):
        with open(prj_origem, "rb") as a, open(base + ".prj", "wb") as b:
            b.write(a.read())
def escrever_dxf(caminho, curvas):
    L = ["0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70",
"2"]
    for nome, cor in (("CURVAS_MESTRAS", 1), ("CURVAS_INTERMEDIARIAS", 8)):
        L += ["0", "LAYER", "2", nome, "70", "0", "62", str(cor), "6",
"CONTINUOUS"]
    L += ["0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"]
    for c in curvas:
```

Page 37 of 42 

Para o Claude Code 

```
        camada = "CURVAS_MESTRAS" if c["tipo"] == "MESTRA" else
"CURVAS_INTERMEDIARIAS"
        L += ["0", "POLYLINE", "8", camada, "66", "1", "70", "9" if
c["fechada"] else "8"]
        for x, y in (c["xy"][:-1] if c["fechada"] else c["xy"]):
            L += ["0", "VERTEX", "8", camada, "10", "%.3f" % x, "20", "%.3f"
% y,
                  "30", "%.3f" % c["elev"], "70", "32"]
        L += ["0", "SEQEND", "8", camada]
    L += ["0", "ENDSEC", "0", "EOF"]
    with open(caminho, "w") as f:
        f.write("\n".join(L) + "\n")
def imagem_comparacao(caminho, zt, g, brutas, curvas, peso, titulo_antes,
titulo_depois):
    import matplotlib; matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    x0, y0, sx, sy = g
    ext = [x0, x0 + zt.shape[1] * sx, y0 - zt.shape[0] * sy, y0]
    zf = np.where(np.isfinite(zt), zt, np.nanmean(zt))
    gy, gx = np.gradient(zf, sy, sx)
    hs = np.clip(0.6 - (gx - gy) * 0.8, 0, 1); hs[~np.isfinite(zt)] = np.nan
    fig, axs = plt.subplots(1, 2, figsize=(16, 8.4), dpi=110)
    for ax, linhas, tit, cor in ((axs[0], brutas, titulo_antes, "#c0392b"),
                                 (axs[1], curvas, titulo_depois, "#1f4e79")):
        ax.imshow(hs, extent=ext, cmap="gray", vmin=0, vmax=1)
        if peso is not None and ax is axs[1]:
            ax.imshow(np.where(peso > 0.3, 1, np.nan), extent=ext,
cmap="Greens", alpha=0.25, vmin=0, vmax=1.5)
        for l in linhas:
            xy = l["xy"] if isinstance(l, dict) else l
            lw = 1.3 if isinstance(l, dict) and l["tipo"] == "MESTRA" else
0.6
            ax.plot(xy[:, 0], xy[:, 1], color=cor, lw=lw)
        ax.set_title(tit, fontsize=13); ax.set_aspect("equal")
        ax.set_xlim(ext[0], ext[1]); ax.set_ylim(ext[2], ext[3])
        ax.tick_params(labelsize=8)
    fig.tight_layout(); fig.savefig(caminho); plt.close(fig)
```

```
def main():
    ap = argparse.ArgumentParser(description="Limpeza automática de curvas de
nível")
    ap.add_argument("mdt"); ap.add_argument("--mds"); ap.add_argument("--
brutas")
    ap.add_argument("--saida", required=True); ap.add_argument("--prj")
    ap.add_argument("--param", help="JSON com parâmetros a sobrescrever")
```

Page 38 of 42 

Para o Claude Code 

```
    a = ap.parse_args()
    P = dict(PADRAO); P.update(json.loads(a.param) if a.param else {})
    mdt, geo = ler_geotiff(a.mdt)
    mds, geo_mds = (ler_geotiff(a.mds) if a.mds else (None, None))
    log = {"parametros": P}
    zt, g, peso, log = tratar_terreno(mdt, geo, mds, geo_mds, P, log)
    curvas, log = gerar_curvas(zt, g, P, log)
    escrever_shp(a.saida, curvas, a.prj)
    escrever_dxf(a.saida + ".dxf", curvas)
    brutas = ler_shp_linhas(a.brutas) if a.brutas else []
    log["curvas_brutas_entrada"] = len(brutas)
    log["mestras"] = sum(c["tipo"] == "MESTRA" for c in curvas)
    log["comprimento_total_km"] = round(sum(comprimento(c["xy"]) for c in
curvas) / 1000, 2)
    imagem_comparacao(a.saida + "_comparacao.png", zt, g, brutas, curvas,
peso,
                      "Antes: %d linhas (curvas brutas do Agisoft)" %
len(brutas),
                      "Depois: %d curvas limpas (mestras a cada %g m)" %
(len(curvas), P["intervalo_m"] * P["mestra_cada"]))
    with open(a.saida + "_relatorio.json", "w") as f:
        json.dump(log, f, indent=2, ensure_ascii=False)
    print(json.dumps(log, indent=2, ensure_ascii=False))
if __name__ == "__main__":
    main()
```

Uso: `python curvas_limpas.py UFRR_MDT_solo.tif --mds UFRR_MDE.tif --brutas UFRR_curvas_MDT_brutas.shp --prj UFRR_MDT_solo.prj --saida UFRR_curvas_limpas` 

### reference/limpeza_curvas_metashape.py 

```
"""
```

```
limpeza_curvas_metashape.py — integra o curvas_limpas.py ao Agisoft Metashape
Professional.
```

```
Instalação (uma vez por computador):
```

`1. No Prompt de Comando como administrador:` 

- `"C:\\Program Files\\Agisoft\\Metashape Pro\\python\\python.exe" -m pip install scipy scikit-image tifffile pillow matplotlib` 

`2. Deixar este arquivo e o curvas_limpas.py na mesma pasta.` 

`3. Metashape: Ferramentas → Executar Script… → este arquivo. Cria o menu "Sistema UFRR → Limpar curvas de nível".` 

```
     Para carregar sempre: copiar os dois arquivos para
```

```
%LOCALAPPDATA%\\Agisoft\\Metashape Pro\\scripts\\
```

Page 39 of 42 

Para o Claude Code 

```
No projeto aberto: (A) classifica solo, (B) gera o MDT só com solo sem apagar
o MDS, (C) exporta MDT e MDS,
```

```
(D) roda M1–M9, (E) importa as curvas limpas e salva SHP, DXF, imagem e
relatório.
```

```
As chamadas da API seguem a referência da versão 2.x e precisam ser validadas
na primeira execução.
"""
import os, sys, json, traceback
import Metashape
PASTA_SCRIPT = os.path.dirname(os.path.abspath(__file__))
if PASTA_SCRIPT not in sys.path:
    sys.path.insert(0, PASTA_SCRIPT)
CONFIG = {
    "classificar_solo": True,
    "solo_max_angle": 10.0,          # graus
    "solo_max_distance": 0.5,        # metros (terreno plano; encosta: 1.0)
    "solo_cell_size": 50.0,          # metros (maior que o maior prédio)
    "mdt_resolucao_m": 0.10,
    "parametros_metodo": {},         # sobrescreve PADRAO do curvas_limpas.py
}
def _pasta_saida(doc):
    base = os.path.dirname(doc.path) if doc.path else os.path.expanduser("~")
    pasta = os.path.join(base, "curvas_limpas")
    os.makedirs(pasta, exist_ok=True)
    return pasta
def limpar_curvas(config=None):
    cfg = dict(CONFIG); cfg.update(config or {})
    doc = Metashape.app.document
    chunk = doc.chunk
    if chunk is None or chunk.point_cloud is None:
        Metashape.app.messageBox("Abra um projeto com nuvem de pontos
gerada.")
        return
    try:
        import curvas_limpas as cl
    except ImportError as e:
        Metashape.app.messageBox("Faltam bibliotecas no Python do Metashape
(scipy, scikit-image, tifffile, pillow).\n%s" % e)
        return
    pasta = _pasta_saida(doc)
    nome = os.path.splitext(os.path.basename(doc.path or "projeto"))[0]
```

Page 40 of 42 

Para o Claude Code 

```
    mdt_tif = os.path.join(pasta, nome + "_MDT_solo.tif")
    mds_tif = os.path.join(pasta, nome + "_MDS.tif")
    saida = os.path.join(pasta, nome + "_curvas_limpas")
    crs_wkt = chunk.crs.wkt if chunk.crs else None
    tem_mds = chunk.elevation is not None
    if tem_mds:
        chunk.exportRaster(path=mds_tif, source_data=Metashape.ElevationData,
                           resolution=max(cfg["mdt_resolucao_m"], 0.05))
    if cfg["classificar_solo"]:
chunk.point_cloud.classifyGroundPoints(max_angle=cfg["solo_max_angle"],
max_distance=cfg["solo_max_distance"],
cell_size=cfg["solo_cell_size"])
    chunk.buildDem(source_data=Metashape.PointCloudData,
                   interpolation=Metashape.EnabledInterpolation,
                   classes=[Metashape.PointClass.Ground],
                   resolution=cfg["mdt_resolucao_m"])
    chunk.exportRaster(path=mdt_tif, source_data=Metashape.ElevationData,
                       resolution=cfg["mdt_resolucao_m"], save_world=True)
    P = dict(cl.PADRAO); P.update(cfg["parametros_metodo"])
    mdt, geo = cl.ler_geotiff(mdt_tif)
    mds, geo_mds = cl.ler_geotiff(mds_tif) if tem_mds and
os.path.exists(mds_tif) else (None, None)
    log = {"parametros": P, "config": {k: v for k, v in cfg.items() if k !=
"parametros_metodo"}}
    zt, g, peso, log = cl.tratar_terreno(mdt, geo, mds, geo_mds, P, log)
    curvas, log = cl.gerar_curvas(zt, g, P, log)
    if not curvas:
        Metashape.app.messageBox("Nenhuma curva gerada. Confira o intervalo e
o MDT.")
        return
    cl.escrever_shp(saida, curvas)
    if crs_wkt:
        with open(saida + ".prj", "w") as f:
            f.write(crs_wkt)
    cl.escrever_dxf(saida + ".dxf", curvas)
    try:
        cl.imagem_comparacao(saida + "_comparacao.png", zt, g, [], curvas,
peso,
```

Page 41 of 42 

Para o Claude Code 

```
                             "Terreno tratado", "%d curvas limpas" %
len(curvas))
    except Exception:
        pass  # matplotlib é opcional
    with open(saida + "_relatorio.json", "w", encoding="utf-8") as f:
        json.dump(log, f, indent=2, ensure_ascii=False)
    chunk.importShapes(path=saida + ".shp", replace=False)
    doc.save()
    Metashape.app.messageBox("Curvas limpas: %d (antes dos filtros:
%d).\nArquivos em:\n%s"
                             % (log["curvas_finais"],
log["curvas_geradas_antes_dos_filtros"], pasta))
```

```
def _executar():
    try:
        limpar_curvas()
    except Exception:
        Metashape.app.messageBox("Erro na limpeza de curvas:\n\n" +
traceback.format_exc())
Metashape.app.addMenuItem("Sistema UFRR/Limpar curvas de nível", _executar)
print("Menu 'Sistema UFRR → Limpar curvas de nível' adicionado.")
```

Page 42 of 42 

