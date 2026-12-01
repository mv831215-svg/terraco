// Monta o que vai dentro do programa: build/panel (painel autocontido) e build/python (Python + processamento).
// Uso: node build.mjs   (Windows). O Python embutido vem de python.org; as bibliotecas, do .venv do repositório.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const build = path.join(here, "build");
const PY_VERSION = "3.12.10"; // mesma série do Python do Metashape 2.3 (3.12)
const pyZip = process.env.AEROMI_PYTHON_ZIP || path.join(here, "cache", `python-${PY_VERSION}-embed-amd64.zip`);
const sitePackages = process.env.AEROMI_SITE_PACKAGES || path.join(repo, ".venv", "Lib", "site-packages");

const step = (t) => console.log(`\n== ${t}`);
const copy = (from, to, skip = () => false) =>
  fs.cpSync(from, to, { recursive: true, filter: (src) => path.basename(src) !== "__pycache__" && !skip(path.relative(from, src)) });
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", ...opts });
const corepack = path.join(path.dirname(process.execPath), "node_modules", "corepack", "dist", "corepack.js");

fs.rmSync(build, { recursive: true, force: true });

step("Painel");
const src = path.join(build, "web-src");
const web = path.join(src, "apps", "web");
copy(path.join(repo, "apps", "web"), web, (rel) => /^(node_modules|\.next|\.data|tests)([\\/]|$)/.test(rel));
copy(path.join(repo, "design"), path.join(src, "design"));
const env = { ...process.env, AEROMI_DESKTOP: "1", AEROMI_TRACE_ROOT: src, NEXT_TELEMETRY_DISABLED: "1", COREPACK_ENABLE_DOWNLOAD_PROMPT: "0" };
// node-linker=hoisted: arquivos de verdade, sem atalhos que o instalador do Windows não copia
run(process.execPath, [corepack, "pnpm", "install", "--frozen-lockfile", "--config.node-linker=hoisted"], { cwd: web, env });
run(process.execPath, [path.join(web, "node_modules", "next", "dist", "bin", "next"), "build"], { cwd: web, env });
const panel = path.join(build, "panel");
copy(path.join(web, ".next", "standalone"), panel);
copy(path.join(web, ".next", "static"), path.join(panel, "apps", "web", ".next", "static"));
if (fs.existsSync(path.join(web, "public"))) copy(path.join(web, "public"), path.join(panel, "apps", "web", "public"));
if (!fs.existsSync(path.join(panel, "apps", "web", "server.js"))) throw new Error("o painel autocontido não foi gerado");

step("Python embutido");
if (!fs.existsSync(pyZip)) {
  fs.mkdirSync(path.dirname(pyZip), { recursive: true });
  const res = await fetch(`https://www.python.org/ftp/python/${PY_VERSION}/${path.basename(pyZip)}`);
  if (!res.ok) throw new Error(`não consegui baixar o Python (${res.status})`);
  fs.writeFileSync(pyZip, Buffer.from(await res.arrayBuffer()));
}
const python = path.join(build, "python");
run("powershell.exe", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${pyZip}' -DestinationPath '${python}' -Force`]);
// o ._pth define onde o Python embutido procura os módulos
const pth = fs.readdirSync(python).find((f) => f.endsWith("._pth"));
fs.writeFileSync(path.join(python, pth), [pth.replace("._pth", ".zip"), ".", "Lib\\site-packages", "app", "import site", ""].join("\r\n"));
copy(sitePackages, path.join(python, "Lib", "site-packages"), (rel) => /^(pip|pip-[^\\/]*|__editable__[^\\/]*|terraco_(agent|pipeline)[^\\/]*|_pytest|pytest[^\\/]*)([\\/]|$)/.test(rel));
// o código fica separado das bibliotecas: dentro do Metashape só ele passa à frente dos pacotes do próprio Metashape
copy(path.join(repo, "packages", "pipeline", "terraco_pipeline"), path.join(python, "app", "terraco_pipeline"));
copy(path.join(repo, "apps", "agent", "terraco_agent"), path.join(python, "app", "terraco_agent"));
copy(path.join(repo, "design"), path.join(build, "design"));
run(path.join(python, "python.exe"), ["-B", "-c", "import numpy, scipy.ndimage, skimage.measure, tifffile, PIL.Image, pydantic, httpx, terraco_pipeline.run_stage, terraco_agent.local; print('Python embutido: bibliotecas ok')"]);

fs.rmSync(src, { recursive: true, force: true });
console.log("\nPronto: build/panel e build/python");
