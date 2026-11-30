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

## O que NÃO foi feito

- **T1.3 — validação no Metashape real.** Nada aqui rodou dentro do Agisoft. `RealMetashape` está escrito, mas as
  assinaturas da API 2.3 estão listadas como *a confirmar* no topo de `metashape_api.py`. Até a T1.3, o processamento só é
  provado com o Metashape simulado (`FakeMetashape`, que gera rasters sintéticos reais e roda a limpeza de curvas de verdade).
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

1. **A etapa `contours` (6) vem antes de `dsm` (7), mas a limpeza M3 usa o MDS.** No piloto UFRR o resultado "15,5% tratado
   como vegetação" só existe porque o MDS já estava pronto. Na ordem da spec, a primeira execução roda as curvas **sem**
   o MDS (o painel/agente registram `mds_used: false` nas métricas). Opções: (a) trocar a ordem para MDS antes das curvas;
   (b) gerar o MDS dentro da etapa `contours` quando faltar; (c) aceitar e reprocessar as curvas depois do MDS. Implementei
   a ordem da spec; recomendo (a) ou (b).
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

1. **T1.3** numa máquina com Agisoft: rodar `scripts` de diagnóstico, confirmar as 16 assinaturas, rodar as 11 etapas no UFRR
   (102/102 fotos, ~48 milhões de pontos, 14 curvas) e decidir o ponto 1 acima.
2. **T1.5** interface do agente + `.exe`.
3. Ligar o painel ao Supabase (Auth, Storage, Realtime) reaproveitando as migrações e os testes de RLS.
4. T1.6, T3.2, T3.3.
