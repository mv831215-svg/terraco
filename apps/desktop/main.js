// Aeromi para Windows: liga o painel (só neste computador) e o processamento, e mostra tudo numa janela própria.
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, powerSaveBlocker, session, shell } = require("electron");
const { spawn, execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");

app.setName("Aeromi");
if (process.env.AEROMI_DATA) app.setPath("userData", process.env.AEROMI_DATA); // testes: dados separados

const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, "build");
const PANEL = path.join(RES, "panel", "apps", "web");
const PYTHON = path.join(RES, "python", "python.exe");
const DATA = app.getPath("userData"); // %APPDATA%\Aeromi: banco do painel, fila, registros
const FILES = process.env.AEROMI_FILES || path.join(os.homedir(), "Aeromi"); // fotos e resultados, à vista do operador
const AGENT_HOME = path.join(DATA, "agente");
const ICON = path.join(__dirname, "assets", "icon.ico");
const KEY = crypto.randomBytes(32).toString("hex");
const SIMULATED = process.env.AEROMI_SIMULADO === "1"; // Metashape simulado, só para testes

let url = "";
let win = null;
let tray = null;
let panel = null;
let agent = null;
let running = 0;
let blocker = null;
let quitting = false;
let importing = false;

function logStream(name) {
  const dir = path.join(DATA, "logs");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  try { if (fs.statSync(file).size > 5e6) fs.renameSync(file, file + ".antigo"); } catch { /* ainda não existe */ }
  return fs.createWriteStream(file, { flags: "a" });
}
let mainLog;
const log = (msg) => mainLog?.write(`${new Date().toISOString()} ${msg}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort(preferred) {
  const tryPort = (port) => new Promise((resolve, reject) => {
    const s = net.createServer().once("error", reject).listen(port, "127.0.0.1", () => {
      const chosen = s.address().port;
      s.close(() => resolve(chosen));
    });
  });
  return tryPort(preferred).catch(() => tryPort(0));
}

const api = (route, init = {}) => fetch(url + route, { ...init, headers: { "x-aeromi-key": KEY, ...init.headers } });

async function startPanel() {
  const port = await freePort(47615);
  url = `http://127.0.0.1:${port}`;
  const out = logStream("painel.log");
  panel = spawn(process.execPath, [path.join(PANEL, "server.js")], {
    cwd: PANEL,
    windowsHide: true,
    env: {
      ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
      PORT: String(port), HOSTNAME: "127.0.0.1", TERRACO_DATA_DIR: path.join(DATA, "dados"),
      TERRACO_SECRET: crypto.randomBytes(32).toString("hex"), TERRACO_DEMO: "0", AEROMI_LOCAL: "1", AEROMI_KEY: KEY,
    },
  });
  panel.stdout.pipe(out, { end: false });
  panel.stderr.pipe(out, { end: false });
  panel.on("exit", (code) => {
    log(`painel saiu (${code})`);
    if (!quitting) fail("O painel do Aeromi parou. Abra o programa de novo.");
  });
  for (let i = 0; i < 200; i++) {
    try { if ((await api("/api/local/health")).ok) return; } catch { /* ainda subindo */ }
    await sleep(300);
  }
  throw new Error("o painel não respondeu em 60 s");
}

const pyEnv = () => ({
  ...process.env, PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1", NO_PROXY: "127.0.0.1,localhost",
  TERRACO_PHOTOS_DIR: path.join(FILES, "Fotos"),
});
const py = (args) => spawn(PYTHON, ["-m", "terraco_agent", "--home", AGENT_HOME, ...args], { env: pyEnv(), windowsHide: true });

/** Roda um comando curto do agente e devolve as linhas JSON que ele escreveu. */
function pyJson(args, { input, onLine } = {}) {
  return new Promise((resolve) => {
    const child = py(args);
    const lines = [];
    let buf = "";
    let errors = "";
    child.stdout.on("data", (d) => {
      buf += d.toString("utf8");
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const raw = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        try { const o = JSON.parse(raw); lines.push(o); onLine?.(o); } catch { /* não é JSON */ }
      }
    });
    child.stderr.on("data", (d) => { errors += d; });
    child.on("error", (e) => resolve({ code: -1, lines, errors: String(e) }));
    child.on("close", (code) => resolve({ code, lines, errors }));
    child.stdin.end(input ?? "");
  });
}

/** Mantém o processamento ligado: conecta ao painel local sozinho e religa se ele cair. */
async function agentLoop() {
  const out = logStream("agente.log");
  const dry = SIMULATED ? ["--dry-run"] : [];
  while (!quitting) {
    try {
      const { code } = await (await api("/api/local/pair-code", { method: "POST" })).json();
      const setup = await pyJson(["local-setup", "--panel", url, "--code", code, "--work-dir", path.join(FILES, "Projetos"), ...dry]);
      if (setup.code !== 0) {
        log(`preparo do agente falhou: ${setup.lines.at(-1)?.error ?? setup.errors.slice(-800)}`);
        await sleep(10000);
        continue;
      }
      agent = py(["run", "--panel", url, ...dry]);
      agent.stdout.pipe(out, { end: false });
      agent.stderr.pipe(out, { end: false });
      await new Promise((resolve) => { agent.on("close", resolve); agent.on("error", resolve); });
      log("o serviço de processamento parou");
    } catch (e) {
      log(`agente: ${e}`);
    }
    agent = null;
    await sleep(5000);
  }
}

/** Com processamento em andamento o computador não suspende. */
async function watchActivity() {
  while (!quitting) {
    try { running = (await (await api("/api/local/health")).json()).running; } catch { /* tenta de novo */ }
    if (running && blocker === null) blocker = powerSaveBlocker.start("prevent-app-suspension");
    if (!running && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
    tray?.setToolTip(running ? "Aeromi — processando" : "Aeromi");
    await sleep(5000);
  }
}

function inside(base, target) {
  const rel = path.relative(base, target);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

const fromPanel = (event) => Boolean(url) && event.senderFrame?.url.startsWith(url + "/");

ipcMain.handle("add-photos", async (event, projectId, projectName) => {
  if (!fromPanel(event) || !/^[0-9a-f-]{36}$/.test(projectId) || typeof projectName !== "string") return { ok: false, error: "Pedido inválido." };
  if (importing) return { ok: false, error: "Já há uma importação em andamento." };
  importing = true;
  try {
    let files;
    if (process.env.AEROMI_TESTE_FOTOS) { // teste automático: sem a janela do Windows
      const dir = process.env.AEROMI_TESTE_FOTOS;
      files = fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).map((f) => path.join(dir, f));
    } else {
      const source = (await pyJson(["photo-source"])).lines.at(-1)?.folder;
      const picked = await dialog.showOpenDialog(win, {
        title: "Adicionar fotos (Ctrl+A seleciona todas)", defaultPath: source, buttonLabel: "Adicionar",
        properties: ["openFile", "multiSelections"], filters: [{ name: "Fotos JPG", extensions: ["jpg", "jpeg"] }],
      });
      if (picked.canceled || !picked.filePaths.length) return { ok: false, canceled: true };
      files = picked.filePaths;
    }
    const result = await pyJson(["import-photos", projectId, "--name", projectName], {
      input: JSON.stringify(files),
      onLine: (o) => { if (o.total) event.sender.send("import-progress", { projectId, done: o.done, total: o.total }); },
    });
    const last = result.lines.at(-1);
    if (result.code === 0 && last?.ok) return { ok: true, count: last.count };
    log(`importação falhou: ${last?.error ?? result.errors.slice(-800)}`);
    return { ok: false, error: last?.error ?? "Não consegui importar as fotos." };
  } finally {
    importing = false;
  }
});

ipcMain.handle("open-folder", async (event, target) => {
  if (!fromPanel(event) || typeof target !== "string") return { ok: false, error: "Pedido inválido." };
  const full = path.resolve(target);
  if (!inside(FILES, full)) return { ok: false, error: "Este arquivo não está na pasta do Aeromi." };
  if (fs.existsSync(full)) { shell.showItemInFolder(full); return { ok: true }; }
  return { ok: false, error: "O arquivo não está mais neste lugar." };
});

// ---------------------------------------------------------------- aplicação localizada e exportação de dados
const isId = (v) => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);

async function panelJson(route) {
  const r = await api(route);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? "O painel não respondeu.");
  return body;
}

/** Pasta de destino escolhida pelo operador (cartão SD, pendrive ou qualquer pasta). null = desistiu. */
async function pickFolder(title, buttonLabel) {
  if (process.env.AEROMI_TESTE_DESTINO) return process.env.AEROMI_TESTE_DESTINO; // teste automático
  const picked = await dialog.showOpenDialog(win, { title, buttonLabel, properties: ["openDirectory", "createDirectory"] });
  return picked.canceled ? null : picked.filePaths[0];
}

const showFolder = (folder) => { if (!process.env.AEROMI_TESTE_DESTINO) shell.openPath(folder); };

const friendly = (e) => ({
  ENOSPC: "Não há espaço suficiente no destino.", EPERM: "O Windows não deixou gravar neste destino.", EACCES: "O Windows não deixou gravar neste destino.",
  EROFS: "O destino está protegido contra gravação (confira a trava do cartão).", EFBIG: "O arquivo é grande demais para este pendrive (formato FAT32).",
  EEXIST: "Já existe um arquivo com o mesmo nome no destino. Tente de novo.",
}[e?.code] ?? e?.message ?? String(e));

ipcMain.handle("detect-spots", async (event, projectId, options) => {
  if (!fromPanel(event) || !isId(projectId) || typeof options !== "object" || !options) return { ok: false, error: "Pedido inválido." };
  try {
    const info = await panelJson(`/api/local/project-files?project=${projectId}`);
    const tiles = info.files.find((f) => f.type === "map_tiles");
    if (!tiles || !inside(FILES, path.resolve(tiles.path)) || !fs.existsSync(tiles.path)) return { ok: false, error: "Gere o mapa em alta resolução deste projeto antes de procurar as manchas." };
    const { boundary, sensitivity, min_area_m2, margin_m } = options;
    const result = await pyJson(["spray-detect"], {
      input: JSON.stringify({ mbtiles: tiles.path, boundary, sensitivity, min_area_m2, margin_m }),
      onLine: (o) => { if (typeof o.progress === "number") event.sender.send("spot-progress", { projectId, percent: o.progress }); },
    });
    const last = result.lines.at(-1);
    if (result.code === 0 && last?.ok) return { ok: true, result: last.result };
    log(`busca de manchas falhou: ${last?.error ?? result.errors.slice(-800)}`);
    return { ok: false, error: last?.error ?? "Não consegui procurar as manchas." };
  } catch (e) {
    log(`busca de manchas: ${e}`);
    return { ok: false, error: friendly(e) };
  }
});

ipcMain.handle("export-spray", async (event, projectId) => {
  if (!fromPanel(event) || !isId(projectId)) return { ok: false, error: "Pedido inválido." };
  try {
    const { files } = await panelJson(`/api/local/spray-export?project=${projectId}`);
    let base = await pickFolder("Escolha o cartão SD do controle (ou uma pasta)", "Gravar aqui");
    if (!base) return { ok: false, canceled: true };
    // se a pessoa entrou na pasta DJI do cartão, não criar DJI\DJI
    if (/^shapefile$/i.test(path.basename(base)) && /^dji$/i.test(path.basename(path.dirname(base)))) base = path.dirname(path.dirname(base));
    else if (/^dji$/i.test(path.basename(base))) base = path.dirname(base);
    for (const f of files) {
      const target = path.resolve(base, f.path);
      if (!inside(path.resolve(base), target)) throw new Error("Nome de arquivo inválido.");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(f.data, "base64"), { flag: "wx" }); // nunca substitui o que já está no cartão
    }
    showFolder(base);
    return { ok: true, folder: base, count: files.length };
  } catch (e) {
    log(`exportação para o drone: ${e}`);
    return { ok: false, error: friendly(e) };
  }
});

let exporting = false;
ipcMain.handle("export-files", async (event, projectId, ids) => {
  if (!fromPanel(event) || !isId(projectId) || !Array.isArray(ids) || !ids.every(isId)) return { ok: false, error: "Pedido inválido." };
  if (exporting) return { ok: false, error: "Já há uma cópia em andamento." };
  exporting = true;
  try {
    const info = await panelJson(`/api/local/project-files?project=${projectId}`);
    const files = info.files.filter((f) => ids.includes(f.id) && inside(FILES, path.resolve(f.path)));
    const missing = files.filter((f) => !fs.existsSync(f.path));
    if (!files.length || missing.length) return { ok: false, error: missing.length ? `Arquivo não encontrado: ${missing[0].filename}` : "Escolha ao menos um arquivo." };
    const base = await pickFolder("Escolha onde copiar os dados do projeto", "Copiar para cá");
    if (!base) return { ok: false, canceled: true };
    const total = files.reduce((s, f) => s + fs.statSync(f.path).size, 0);
    try {
      const disk = fs.statfsSync(base);
      if (disk.bavail * disk.bsize < total) return { ok: false, error: "Não há espaço suficiente no destino." };
    } catch { /* destino que não informa o espaço: a cópia avisa se faltar */ }
    const d = new Date();
    const two = (n) => String(n).padStart(2, "0");
    const dest = path.join(base, `Aeromi_${info.name}_${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`);
    fs.mkdirSync(dest);
    let done = 0;
    let told = 0;
    for (const f of files) {
      const target = path.join(dest, path.basename(f.path));
      try {
        const count = new Transform({
          transform(chunk, _enc, next) {
            done += chunk.length;
            if (Date.now() - told > 250) { told = Date.now(); event.sender.send("export-progress", { projectId, percent: (100 * done) / Math.max(total, 1), file: f.filename }); }
            next(null, chunk);
          },
        });
        await pipeline(fs.createReadStream(f.path), count, fs.createWriteStream(target, { flags: "wx" }));
      } catch (e) {
        fs.rmSync(target, { force: true }); // não deixar arquivo pela metade
        throw e;
      }
    }
    showFolder(dest);
    return { ok: true, folder: dest, count: files.length };
  } catch (e) {
    log(`exportação dos dados: ${e}`);
    return { ok: false, error: friendly(e) };
  } finally {
    exporting = false;
  }
});

// Janela grande, interface maior: acompanha o tamanho da janela. Ctrl +, Ctrl − e Ctrl 0 ajustam; F11 é tela cheia.
const zoomFile = () => path.join(DATA, "zoom.json");
let userZoom = 1;
function fitZoom() {
  if (!win || win.isDestroyed() || !win.webContents.getURL().startsWith("http")) return;
  const [width, height] = win.getContentSize();
  win.webContents.setZoomFactor(Math.max(1, Math.min(width / 1440, height / 860, 1.5)) * userZoom);
}
function zoomKeys(event, input) {
  if (input.type !== "keyDown") return;
  if (input.key === "F11") { event.preventDefault(); win.setFullScreen(!win.isFullScreen()); return; }
  if (!input.control) return;
  if (input.key === "+" || input.key === "=") userZoom = Math.min(1.6, userZoom + 0.1);
  else if (input.key === "-") userZoom = Math.max(0.7, userZoom - 0.1);
  else if (input.key === "0") userZoom = 1;
  else return;
  event.preventDefault();
  fitZoom();
  try { fs.writeFileSync(zoomFile(), JSON.stringify({ zoom: userZoom })); } catch (e) { log(`zoom: ${e}`); }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 680, show: false, title: "Aeromi", icon: ICON,
    backgroundColor: "#0E1D13", autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once("ready-to-show", () => win.show());
  try { userZoom = Math.min(1.6, Math.max(0.7, Number(JSON.parse(fs.readFileSync(zoomFile(), "utf8")).zoom) || 1)); } catch { /* primeira vez */ }
  win.on("resize", fitZoom);
  win.webContents.on("did-finish-load", fitZoom);
  win.webContents.on("before-input-event", zoomKeys);
  win.webContents.setWindowOpenHandler(({ url: to }) => {
    if (/^https?:\/\//.test(to) && !to.startsWith(url)) shell.openExternal(to);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, to) => { if (!to.startsWith(url + "/")) e.preventDefault(); });
  win.on("close", (e) => {
    if (quitting || (!running && !exporting)) return;
    e.preventDefault(); // processando: fecha só a janela
    win.hide();
    tray?.displayBalloon({ title: "Aeromi", content: "O trabalho continua. Abra de novo pelo ícone ao lado do relógio." });
  });
  win.on("closed", () => { win = null; if (!quitting) app.quit(); });
  win.loadFile(path.join(__dirname, "splash.html"));
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function fail(message) {
  log(message);
  dialog.showErrorBox("Aeromi", `${message}\n\nDetalhes em ${path.join(DATA, "logs")}`);
  quitting = true;
  app.quit();
}

const killTree = (child) => {
  if (!child || child.exitCode !== null) return;
  try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); } catch { /* já saiu */ }
};

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.on("before-quit", (e) => {
    if (!quitting && exporting) {
      e.preventDefault();
      dialog.showMessageBoxSync({ type: "info", title: "Aeromi", message: "Ainda estou copiando os arquivos.", detail: "Espere a cópia terminar antes de sair e de retirar o pendrive." });
      return;
    }
    if (!quitting && running) {
      const choice = dialog.showMessageBoxSync({
        type: "warning", title: "Aeromi", message: "Há um processamento em andamento.",
        detail: "Se sair agora, ele para e recomeça da etapa atual na próxima abertura.",
        buttons: ["Continuar processando", "Sair assim mesmo"], defaultId: 0, cancelId: 0,
      });
      if (choice === 0) { e.preventDefault(); return; }
    }
    quitting = true;
  });
  app.on("will-quit", () => { killTree(agent); killTree(panel); });
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(async () => {
    mainLog = logStream("programa.log");
    log(`Aeromi ${app.getVersion()} iniciando`);
    Menu.setApplicationMenu(null);
    fs.mkdirSync(FILES, { recursive: true });
    createWindow();
    tray = new Tray(ICON);
    tray.setToolTip("Aeromi");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Abrir o Aeromi", click: showWindow },
      { label: "Abrir a pasta dos projetos", click: () => shell.openPath(FILES) },
      { type: "separator" },
      { label: "Sair", click: () => app.quit() },
    ]));
    tray.on("click", showWindow);
    try {
      await startPanel();
      session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${url}/*`] }, (details, done) => {
        done({ requestHeaders: { ...details.requestHeaders, "x-aeromi-key": KEY } });
      });
      agentLoop();
      watchActivity();
      await win.loadURL(url + "/");
      log(`aberto em ${url}`);
    } catch (e) {
      fail(`Não consegui abrir o Aeromi: ${e.message ?? e}`);
    }
  });
}
