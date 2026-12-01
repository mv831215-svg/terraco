# Pendências, decisões e pontos da especificação a confirmar

Estado depois da primeira sessão de construção. A especificação manda **perguntar ou propor a correção, sem improvisar em
silêncio**: tudo o que fugiu do texto ou que o texto deixou aberto está aqui.

## O que está pronto e testado

| Peça | Estado | Como foi verificado |
|---|---|---|
| T0.1 monorepo, tokens, referência | feito | arquivos de design e referência extraídos do PDF; JSON/CSS/Python validados; todo `var()` do preset existe nos tokens |
| T0.2 `terraco_pipeline` | feito | 68 testes (pytest); **teste comparativo**: o pacote gera exatamente as mesmas curvas de `reference/curvas_limpas.py` |
| T1.1 checagem das fotos | feito | JPEGs sintéticos com EXIF/XMP DJI; 100 fotos em menos de 30 s; textos dos alertas idênticos à tabela |
| T1.2 executor de etapas | feito, **só em `--dry-run`** | ordem das 11 etapas, "salvar antes do MDE", retomada, licença demo, cancelamento, perfis que pulam etapas |
| T1.4 agente (núcleo, sem interface) | feito | 21 testes: pareamento, fila SQLite, retomada após o agente morrer, outbox sem internet, entrega por streaming |
| T2.1 banco e RLS | feito | 29 testes contra **Postgres 16 de verdade**: aplica do zero, isolamento entre empresas, revendedor vê as filhas |
| T2.2–T2.6 painel web | feito em **modo demonstração** | 55 testes (Vitest) + roteiro ponta a ponta no Chromium com o agente Python (`scripts/e2e.sh`) |
| T3.1 marca própria | parcial | aba Marca, derivação de hover/subtle, contraste 4,5:1, logotipo no menu e no portal. Falta logotipo no relatório e no agente |

## Metashape real (30/11/2026, Windows 11, Metashape Pro 2.3.2, RTX 4070)

Corrigido e verificado rodando as 11 etapas pelo executor do agente, com um voo **sintético** de 28 fotos:

- `-platform offscreen` não existe no Windows: a detecção da licença falhava ("não respondeu à verificação").
- O Python do Metashape não traz numpy, pydantic etc.: o agente passa o ambiente dele em `TERRACO_SITE_PACKAGES`.
- A exportação do MDT ignorava a chave e sairia o MDE ativo (o MDS), contaminando as curvas.
- `refine_seams` → `refine_seamlines`; `max_slope_graus` do perfil passa a chegar na classificação do solo.
- VARI: `min_value/max_value` não existem; paleta usa posições de 0 a 1; saídas em cores e em valores separadas.
- Prévia WebP implementada (com os cantos em lon/lat).

**Proposta de correção da especificação:** em "Pipeline" e no roteiro (T1.3), `-platform offscreen` vale só para Linux.

### Piloto UFRR (102 fotos, perfil `topografia_plana`)

As 11 etapas rodaram pelo executor do agente, **sem o painel**, em cerca de 21 minutos: 102/102 alinhadas, EPSG:31974,
GSD 1,79 cm, 48,1 milhões de pontos. Na primeira passada as curvas falharam (o MDS tem 204 Mpx, acima do limite do
Pillow); corrigido em `contours/raster_io.py` e retomado dessa etapa.

| | Piloto | Aeromi |
|---|---|---|
| Curvas | 14 (2,85 km) | 11 (2,77 km) |
| Curvas somando 0,128 m ao MDT e ao MDS | — | 12 (2,84 km) |

O MDT saiu 0,128 m abaixo do MDT do piloto (mediana; sem pontos de controle), com forma quase igual (desvio mediano de
0,016 m depois de tirar a diferença). Essa diferença explica o deslocamento das curvas (mediana de 2,25 m; 0,23 m com o
ajuste). Das 14 do piloto, 5 têm menos de 100 m, nas bordas. O progresso de alinhamento, nuvem e VARI voltava para zero
entre as chamadas do Metashape; corrigido e verificado só com um Metashape simulado.

O instalador não instala o extra `plots` (matplotlib): a imagem de comparação das curvas não é gerada.

### Agente sem terminal (provisório, pedido do operador em 30/11/2026)

`pythonw -m terraco_agent app` (`desktop.py`, Tkinter): fica em segundo plano, inicia com o Windows (atalhos criados pelo
instalador), pede o código de conexão e as fotos em janelas. As fotos são escolhidas como no "Add Photos" do Agisoft e
copiadas para `~/AeromiFotos` (`photo_import.py`). Testado contra o painel falso com Metashape simulado; **ainda sem um
projeto real**. Divergências da especificação a confirmar: Tkinter no lugar de PySide6 (sem ícone de bandeja, tema só
claro); em W4 passo 3, propor "importar as fotos" no lugar de "escolher a pasta". O primeiro uso do instalador ainda
exige rodar o `.ps1` (o `.exe` fica na T1.5).

**Ainda por verificar:** os testes `pytest` não foram rodados nesta máquina (pytest não está instalado); a ligação
agente ↔ painel durante um processamento real; `import_shapes`; licença de avaliação. O venv do agente precisa ser da
mesma versão de Python do Metashape (3.12): o instalador aceita 3.11+ e deveria preferir 3.12.

## Novo visual do painel (30/11/2026)

Aplicado a partir da prévia aprovada pelo operador. Verificado nesta máquina com Node 22 portátil: `check-design`, `tsc`,
55 testes (Vitest), `next build` e conferência no navegador (visão geral, projeto, projetos, modal, tema claro, celular).
Não rodou: o roteiro `tests/e2e/flow.cjs` (precisa do Playwright). Nos cartões "Modelo do terreno" e "Vegetação" há uma
ilustração, porque esses rasters ficam na máquina (regra 6); para mostrar imagem real, o agente teria de enviar
miniaturas leves. As janelas do agente usam as cores do tema escuro.

## Programa instalável (30/11/2026, pedido do operador): `apps/desktop`

Electron 45: sobe o painel (Next autocontido) só em 127.0.0.1 e o agente com um Python 3.12 embutido; sem login
(`AEROMI_LOCAL=1`, chave por abertura no `middleware.ts`), pareamento automático, "Adicionar fotos" e "Abrir pasta"
pela ponte `window.aeromi`. Dados em `%APPDATA%\Aeromi`; fotos e projetos em `~\Aeromi`. Instalador NSIS por usuário.
Testado com Metashape simulado (código-fonte e executável empacotado): 11 etapas, reabertura com os dados, pedidos sem a
chave recusados.

**Falta:** assinatura de código (o Windows avisa "aplicativo desconhecido" em outro computador); atualização automática;
instalar num computador limpo (sem Python nem este repositório); teste automático da janela real de escolher arquivos
(o teste usa a variável `AEROMI_TESTE_FOTOS`); licença do Metashape ativada depois que o programa já está aberto;
miniaturas do MDT e do VARI; entrega ao cliente (não existe no modo local). O `build.mjs` copia as bibliotecas do
`.venv` do repositório. **Especificação:** este modo diverge do painel on-line com revenda; confirmar se o on-line
continua no plano.

### Mapa em alta resolução (30/11/2026)

A exportação passou a gerar `<PROJETO>_mapa.mbtiles` (WebP, até o zoom mais próximo do GSD; no UFRR: zoom 23, 66 MB,
6 s) e o mapa do programa instalado usa esses blocos (`/api/tiles`, só no modo local). Projetos antigos têm o botão
"Gerar mapa em alta resolução", que roda a exportação com `only_map` sem regravar os outros arquivos: regravar o MDS
falhou no UFRR com o erro 1224 do Windows (arquivo aberto em outro programa, não identificado). O painel on-line segue
com a prévia reduzida; o tipo `map_tiles` não sobe para a nuvem.

## Aplicação localizada e exportação de dados (01/12/2026, pedido do operador; prévia aprovada)

Aba "Pulverização" e botão "Exportar dados" (docs/especificacao.md, "Aplicação localizada"). Verificado: busca no UFRR
real em cerca de 3 s; testes da busca com mapa sintético (rodados sem pytest, que não está instalado); 63 testes
Vitest; roteiro no programa compilado (desenhar, apagar, desfazer, taxa, gravação em pasta, cópia dos dados); os
Shapefiles exportados abriram no importador do Metashape com os atributos.

**Falta confirmar com o equipamento:** nenhum arquivo foi importado num controle de drone. O caminho `DJI/ShapeFile` e
o Shapefile com vários polígonos vêm de documentação de terceiros (PIX4Dfields e ferramenta comunitária), não da DJI.
XAG não foi pesquisado. A posição do mapa sem RTK/pontos de controle pode errar metros: avaliar um ajuste de
deslocamento. Sensibilidade validada só em solo seco (UFRR). A migração `spray_plans` do Supabase não foi executada.

## Novo layout (01/12/2026, a partir de uma imagem de referência; prévia aprovada)

Aplicado ao painel e ao programa (0.3.0). Verificado: `check-design`, `tsc`, 68 testes Vitest, todas as telas no
programa compilado sem erros nem rolagem lateral, e os mapas conferidos num navegador sem janela. A previsão do tempo
foi testada só com respostas de exemplo: **nunca consultou o serviço real** (falta o contato do operador). Ficaram de
fora, por não existirem dados: sensores de solo, gráfico de crescimento, aparelhos IoT e aplicativo de celular. As
cores da seção "Design system" da especificação ficaram desatualizadas; a fonte é `design/tokens.css`. O roteiro
`tests/e2e/flow.cjs` não foi rodado.

## O que NÃO foi feito

- **T1.3 — validação com o piloto.** O UFRR rodou sem o painel (ver acima); as curvas saíram 11, não 14.
- **T1.5 — interface PySide6 do agente (A1–A5) e o `.exe` (PyInstaller).** O agente funciona por linha de comando.
- **T1.6 — plugin do Metashape.** Só o script de referência.
- **Painel ligado ao Supabase.** O modo demonstração usa as mesmas tabelas num arquivo JSON (`TERRACO_DATA_DIR`). Trocar por
  Supabase é mecânico (cada função de `lib/server/store.ts` vira uma consulta), mas **não foi feito nem testado**: Auth,
  Storage e Realtime reais ficam para a T2.x seguinte. Em produção, tempo real = Supabase Realtime (hoje o painel
  reconsulta a cada 2 s enquanto há algo em andamento).
- **T3.2** cobrança (Stripe/Asaas/Mercado Pago: a spec manda "definir") e **T3.3** relatório PDF próprio.
- `design/prototipo.html` não veio no PDF; as telas seguem as descrições de "Telas e funções".
- Telas/ações simplificadas: arrastar para reordenar a fila virou botões Subir/Descer; "Abrir pasta na máquina" não existe
  (só o agente sabe abrir pastas); entrar como suporte troca a sessão e registra no `audit_log`, sem tela dedicada.

## Pontos da especificação para você decidir

1. **Resolvido: MDS antes das curvas.** A ordem agora é `... dtm, dsm, contours, orthomosaic ...` (docs/especificacao.md atualizado). A limpeza M3 passa a receber o MDS na primeira execução (`mds_used: true`).
2. **"608 → 14" depende das curvas brutas do Agisoft.** O pipeline não pede ao Metashape para gerar contornos; quando não há
   `.shp` bruto, o "antes" é o marching squares direto no MDT (`curvas_brutas_ms`), marcado como `antes_origem:
   "marching_squares"` no alerta `CONTOUR_RESULT`. Para igualar o piloto, exportar as curvas do Agisoft na etapa 6.
3. **Modelo de dados.** Ajustes marcados com `[AJUSTE]` em `supabase/migrations/`: `org_id` em `jobs`, `alerts`, `outputs`,
   `deliveries` (a regra 5 pede RLS em toda tabela com `org_id`); `processing_profiles.slug` e `skip_stages`;
   `projects.paused`; `jobs.options`; CHECK em `plan` e em `subscriptions.status`.
4. **Privacidade do revendedor.** Seguindo a spec ("o revendedor vê as filhas"), o revendedor tem **leitura** dos dados das
   organizações-filhas (projetos, arquivos, entregas). Isso é mais do que o W12 descreve (planos, máquinas, pagamento).
   Se não for a intenção, restringir a `organizations`/`subscriptions` e usar só `reseller_overview()` + acesso de suporte
   (já existe, com `audit_log` nas duas organizações).
5. **Shapefile.** Um shapefile são 4 arquivos; entregar só o `.shp` deixaria o cliente sem `.shx/.dbf/.prj`. O output
   `contours_shp` é um `<PROJETO>_curvas_shp.zip` (a spec diz `_curvas.shp`).
6. **Sistema de coordenadas.** A fórmula da spec (`31954 + zona`) para o hemisfério norte só vale nas zonas 17–22; a 23N em
   diante daria 31977+, que colide com 17S. `crs.py` levanta `UnsupportedZoneError` em vez de devolver um código errado.
7. **Textos propostos por mim** (a spec só traz a mensagem dos alertas, não o título): títulos dos 12 alertas
   (`alerts.py`), explicações e **faixas seguras** dos parâmetros dos perfis (`profile-meta.ts`). Só `topografia_plana`
   foi validado; as faixas são ponto de partida.
8. **Sobreposição e borda** (`photo_check`) são estimativas com premissas escritas em `geometry.py` (câmera na horizontal,
   lado maior na lateral, área = retângulo das posições). Calibrar com voos reais.
9. **Token do agente** fica em `config.json` com permissão 0600. Falta o Cofre de Credenciais do Windows (T1.5).
10. **`RGB_NO_NDVI`** só dispara quando o job traz `options.requested_index = "NDVI"`; o painel ainda não tem onde pedir o índice.
11. **Limite de plano na hora de parear:** o plano Básico permite 1 máquina; a 2ª recebe erro 402 com mensagem clara.

## Próximos passos sugeridos (nesta ordem)

1. **T1.3**: repetir o UFRR pelo painel (agente ligado) e aprovar a comparação das curvas.
2. **T1.5** interface do agente + `.exe`.
3. Ligar o painel ao Supabase (Auth, Storage, Realtime) reaproveitando as migrações e os testes de RLS.
4. T1.6, T3.2, T3.3.
