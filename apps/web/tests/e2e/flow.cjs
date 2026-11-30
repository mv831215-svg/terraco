/* Teste ponta a ponta: painel (Chromium) + agente Python em --dry-run + pipeline.
 *   BASE=http://localhost:3100 DATA=/tmp/terraco-e2e/data PY=/caminho/python SHOTS=/pasta node tests/e2e/flow.cjs
 */
const { chromium } = require("playwright");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const BASE = process.env.BASE ?? "http://localhost:3100";
const DATA = process.env.DATA ?? "/tmp/terraco-e2e/data";
const PY = process.env.PY ?? "python3";
const SHOTS = process.env.SHOTS ?? "/tmp/terraco-e2e/shots";
const HOME = path.join(path.dirname(DATA), "agent-home");
const PHOTOS = path.join(path.dirname(DATA), "fotos");
fs.mkdirSync(SHOTS, { recursive: true });
const env = { ...process.env, NO_PROXY: "localhost,127.0.0.1", no_proxy: "localhost,127.0.0.1" };

const agent = (...args) => {
  const r = spawnSync(PY, ["-m", "terraco_agent", "--home", HOME, ...args], { env, encoding: "utf8", timeout: 240000 });
  if (r.status !== 0) throw new Error(`agente ${args.join(" ")} falhou (${r.status}): ${r.stderr}\n${r.stdout}`);
  return r.stdout;
};
const db = () => JSON.parse(fs.readFileSync(path.join(DATA, "db.json"), "utf8"));
let step = 0;
const ok = (msg) => console.log(`  ✓ ${String(++step).padStart(2, "0")} ${msg}`);

(async () => {
  spawnSync(PY, ["-c", `from terraco_pipeline.dev.photo_factory import grid_flight; grid_flight(r"${PHOTOS}", lines=4, per_line=7)`], { env, stdio: "inherit" });
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: "pt-BR" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${n}.png`), fullPage: false });

  // W1 — criar conta
  await page.goto(`${BASE}/criar-conta`);
  await page.getByLabel("Seu nome").fill("Marcos Souza");
  await page.getByLabel("Empresa").fill("Topografia E2E");
  await page.getByLabel("E-mail").fill("e2e@teste.com");
  await page.getByLabel("Senha").fill("senha-forte-123");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await page.getByRole("heading", { name: "Visão geral" }).waitFor();
  await page.getByText("Crie seu primeiro projeto").waitFor();
  await shot("01-visao-geral-vazia");
  ok("criar conta e ver a visão geral vazia (estado vazio)");

  // W7 — conectar máquina
  await page.goto(`${BASE}/maquinas`);
  await page.getByRole("button", { name: "Conectar máquina" }).click();
  const codeEl = page.locator('[aria-label^="Código de pareamento"]');
  await codeEl.waitFor();
  const code = (await codeEl.textContent()).trim();
  assert.match(code, /^\d{6}$/);
  await shot("02-codigo-de-pareamento");
  ok(`código de pareamento ${code}`);
  agent("pair", code, "--panel", BASE, "--name", "Marcos-PC", "--dry-run");
  agent("once"); // primeiro batimento: licença e disco
  await page.goto(`${BASE}/maquinas`);
  await page.getByRole("heading", { name: "Marcos-PC" }).waitFor();
  await page.getByText("Licença ativa").first().waitFor();
  await page.getByText("Online").first().waitFor();
  await shot("03-maquinas");
  ok("máquina pareada pelo agente, online e com licença ativa");

  // código só vale uma vez + token só como hash
  const d0 = db();
  assert.equal(d0.machines.length, 1);
  assert.equal(d0.machines[0].agent_token_hash.length, 64);
  assert.ok(!JSON.stringify(d0).includes(JSON.parse(fs.readFileSync(path.join(HOME, "config.json"), "utf8")).agent_token), "o banco não pode guardar o token em claro");
  ok("banco guarda só o hash do token do agente");

  // W4 — novo projeto
  await page.goto(`${BASE}/`);
  await page.getByRole("button", { name: "Novo projeto" }).click();
  await page.locator("#np-name").fill("Levantamento E2E");
  await page.locator("#np-newclient").fill("Fazenda Teste");
  assert.ok(await page.locator("#np-name").isVisible(), "passo 1 visível");
  await page.getByRole("button", { name: "Continuar" }).click();
  assert.ok(!(await page.locator("#np-name").isVisible()), "o passo 1 deve sumir no passo 2");
  assert.ok(await page.getByText("Perfil de processamento").isVisible(), "passo 2 visível");
  assert.ok(!(await page.getByText("A pasta das fotos fica no computador do operador").isVisible()), "o passo 3 não pode aparecer antes da hora");
  await shot("04-novo-projeto-passo-2");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByText("vai pedir a pasta das fotos").waitFor();
  await page.getByRole("button", { name: "Criar projeto" }).click();
  await page.waitForURL(/\/projetos\/[0-9a-f-]{36}/);
  const pid = page.url().match(/projetos\/([0-9a-f-]{36})/)[1];
  await page.getByText("Aguardando a máquina").first().waitFor();
  await shot("05-projeto-rascunho");
  ok(`projeto criado no painel (${pid.slice(0, 8)}), esperando a pasta de fotos`);

  // agente: busca o job, pede a pasta; operador escolhe; processa tudo
  const st = JSON.parse(agent("status"));
  agent("once");
  assert.equal(JSON.parse(agent("status")).aguardando_pasta.length, 1, "o job deve esperar a pasta");
  agent("folder", pid, PHOTOS);
  const t0 = Date.now();
  agent("once");
  ok(`agente processou as etapas em dry-run (${Math.round((Date.now() - t0) / 1000)} s)`);

  // W5 — projeto
  await page.goto(`${BASE}/projetos/${pid}`);
  await page.getByText("Conferir", { exact: true }).first().waitFor();
  const jobs = db().jobs.filter((j) => j.project_id === pid);
  assert.equal(jobs.filter((j) => j.status === "done").length, 11);
  await page.waitForTimeout(2500); // MapLibre carregar
  await shot("06-projeto-mapa");
  assert.ok(await page.locator('[data-testid="map"] canvas').count() > 0, "o mapa deve ter canvas");
  const metrics = db().projects.find((p) => p.id === pid);
  assert.equal(metrics.crs_epsg, 31974);
  assert.ok(metrics.gsd_cm > 1.5 && metrics.gsd_cm < 2.2 && metrics.area_ha > 1, JSON.stringify(metrics));
  ok(`11 etapas concluídas; EPSG:${metrics.crs_epsg}, GSD ${metrics.gsd_cm} cm/px, ${metrics.area_ha} ha; mapa renderizado`);

  await page.getByRole("link", { name: "Etapas" }).click();
  await page.getByText("Parâmetros usados").waitFor();
  await shot("07-etapas");
  await page.goto(`${BASE}/projetos/${pid}?aba=alertas`);
  await page.getByText("Terreno corrigido nas curvas").first().waitFor();
  await shot("08-alertas");
  await page.goto(`${BASE}/projetos/${pid}?aba=arquivos`);
  await page.getByText("Teste").first().waitFor().catch(() => {});
  await page.getByText("Na máquina Marcos-PC").first().waitFor();
  await shot("09-arquivos");
  await page.goto(`${BASE}/projetos/${pid}?aba=registro`);
  await page.getByText("concluída").first().waitFor();
  ok("abas Etapas, Alertas, Arquivos e Registro");

  // entrega bloqueada até conferir os alertas
  await page.goto(`${BASE}/projetos/${pid}`);
  await page.getByRole("button", { name: "Conferir e entregar" }).click();
  assert.ok(await page.getByRole("button", { name: "Criar entrega" }).isDisabled(), "a entrega deve ficar bloqueada com alertas abertos");
  await shot("10-entrega-bloqueada");
  await page.keyboard.press("Escape");
  ok("entrega bloqueada enquanto há alerta de conferência aberto");

  await page.goto(`${BASE}/projetos/${pid}?aba=alertas`);
  // Em repouso a página não pode remontar (nada de piscar sob o cursor do operador).
  await page.evaluate(() => { window.__removed = 0; new MutationObserver((ms) => ms.forEach((m) => m.removedNodes.forEach((n) => { if (n.nodeType === 1 && (n.matches?.("button") || n.querySelector?.("button"))) window.__removed++; }))).observe(document.body, { childList: true, subtree: true }); });
  await page.waitForTimeout(5000);
  const removed = await page.evaluate(() => window.__removed);
  assert.equal(removed, 0, `a página remontou ${removed} vez(es) em repouso`);
  for (let i = 0; i < 10; i++) {
    const left = await page.getByRole("button", { name: "Marcar como conferido" }).count();
    if (!left) break;
    // O servidor responde tão rápido que o botão some durante a checagem de estabilidade do Playwright:
    // o clique vale mesmo assim; conferimos o efeito (menos alertas abertos), não o retorno do clique.
    await page.getByRole("button", { name: "Marcar como conferido" }).first().click({ timeout: 5000 }).catch(() => {});
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(300);
  }
  assert.equal(await page.getByRole("button", { name: "Marcar como conferido" }).count(), 0, "todos os alertas deveriam estar conferidos");
  assert.ok(db().alerts.every((a) => a.resolved_at), "o banco deve registrar a conferência");
  await page.goto(`${BASE}/projetos/${pid}`);
  await page.getByText("Concluído", { exact: true }).first().waitFor();
  ok("alertas conferidos → projeto Concluído");

  await page.getByRole("button", { name: "Conferir e entregar" }).click();
  await page.getByText("Todos os alertas foram conferidos").waitFor();
  await page.locator("#dl-msg").fill("Olá! Segue o levantamento da sua área.");
  await shot("11-entrega-modal");
  await page.getByRole("button", { name: "Criar entrega" }).click();
  await page.getByText("Entrega criada").waitFor();
  const dlv = db().deliveries.find((x) => x.project_id === pid);
  assert.equal(dlv.token.length, 64);
  assert.ok(db().jobs.some((j) => j.project_id === pid && j.stage === "deliver" && j.status === "queued"), "deve haver job de entrega para a máquina");
  ok("entrega criada; arquivos grandes ainda só na máquina");

  const before = db().outputs.filter((o) => o.project_id === pid && o.storage_path).map((o) => o.type).sort();
  assert.ok(!before.includes("orthomosaic_tif"), "ortomosaico não deve estar na nuvem antes da entrega");
  agent("once");
  const after = db().outputs.filter((o) => o.project_id === pid && o.storage_path).map((o) => o.type).sort();
  for (const t of ["orthomosaic_tif", "dtm_tif", "dsm_tif", "contours_shp", "contours_dxf"]) assert.ok(after.includes(t), `${t} deveria ter subido`);
  assert.ok(!after.includes("project_psx"), "o .psx nunca sobe");
  assert.equal(db().projects.find((p) => p.id === pid).status, "delivered");
  ok("agente subiu os arquivos da entrega (e só eles); .psx ficou na máquina");

  await page.goto(`${BASE}/entregas`);
  await page.getByText("Ativa", { exact: true }).waitFor();
  await shot("12-entregas");

  // W13 — portal, em contexto limpo (sem login)
  const anon = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR" });
  const pp = await anon.newPage();
  const perr = [];
  pp.on("pageerror", (e) => perr.push(String(e)));
  await pp.goto(`${BASE}/p/${dlv.token}`);
  await pp.getByRole("heading", { name: "Levantamento E2E" }).waitFor();
  await pp.getByText("Olá! Segue o levantamento da sua área.").waitFor();
  await pp.waitForTimeout(2500);
  await pp.screenshot({ path: path.join(SHOTS, "13-portal-cliente.png") });
  const href = await pp.getByRole("link", { name: "Baixar", exact: true }).first().getAttribute("href");
  assert.match(href, /^\/api\/storage\//);
  const res = await anon.request.get(`${BASE}${href}`);
  assert.equal(res.status(), 200);
  assert.ok((await res.body()).length > 100);
  const bad = await anon.request.get(`${BASE}${href.replace(/s=[0-9a-f]+/, "s=" + "0".repeat(64))}`);
  assert.equal(bad.status(), 403, "assinatura inválida deve ser recusada");
  const views = db().deliveries.find((x) => x.id === dlv.id).views;
  assert.ok(views >= 1);
  ok(`portal abre sem login, baixa por URL assinada (assinatura adulterada → 403) e conta visualização (${views})`);

  // desativar o link
  await page.goto(`${BASE}/entregas`);
  await page.getByRole("button", { name: "Desativar" }).click();
  await page.waitForLoadState("networkidle");
  await pp.goto(`${BASE}/p/${dlv.token}`);
  await pp.getByText(/Este link não está mais disponível\. Fale com/).waitFor();
  await pp.screenshot({ path: path.join(SHOTS, "14-portal-indisponivel.png") });
  ok("link desativado → “Este link não está mais disponível”");

  // outras telas
  for (const [url, name, text] of [["/projetos", "15-projetos", "Levantamento E2E"], ["/fila", "16-fila", "A fila está vazia"], ["/perfis", "17-perfis", "Topografia — terreno plano"], ["/clientes", "18-clientes", "Fazenda Teste"], ["/configuracoes?aba=marca", "19-marca", "Marca própria"]]) {
    await page.goto(`${BASE}${url}`);
    await page.getByText(text).first().waitFor();
    await shot(name);
  }
  await page.goto(`${BASE}/perfis`);
  await page.getByRole("link", { name: "Ver parâmetros" }).first().click();
  await page.getByText("Perfis do sistema não são editáveis").waitFor();
  await shot("20-perfil-sistema");
  ok("telas Projetos, Fila, Perfis, Clientes, Marca e perfil do sistema (somente leitura)");

  await browser.close();
  if (errors.length || perr.length) { console.error("Erros no navegador:", errors, perr); process.exit(2); }
  console.log(`\nE2E OK — ${step} verificações. Capturas em ${SHOTS}`);
})().catch((e) => { console.error("\nE2E FALHOU:", e); process.exit(1); });
