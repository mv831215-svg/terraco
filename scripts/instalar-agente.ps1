# Aeromi - instala e conecta o agente neste computador (Windows).
# Faz tudo sozinho: confere Python e Git, baixa o Aeromi, instala, cria os atalhos e liga o agente em segundo plano.
# O código de conexão e as fotos são pedidos pelo próprio agente, em janelas (sem digitar nada aqui).
param(
  [string]$Painel = "https://terraco-demo.onrender.com",
  [switch]$Simulado   # usa um Agisoft de mentira (para testar sem a licença)
)
$ErrorActionPreference = "Stop"
function Passo($t) { Write-Host "`n== $t" -ForegroundColor Green }
function Tem($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function AtualizaPath { $env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User") }

$Destino = Join-Path $env:USERPROFILE "Terraco"

Passo "1/6  Conferindo Git e Python"
# O "python" do Windows pode ser só um atalho da Microsoft Store: por isso testamos se ele roda de verdade (3.11 ou mais novo).
function AchaPython {
  $cands = @(@{c="py"; a=@("-3")}, @{c="python"; a=@()}, @{c="$env:LOCALAPPDATA\Programs\Python\Python312\python.exe"; a=@()}, @{c="$env:LOCALAPPDATA\Programs\Python\Python311\python.exe"; a=@()})
  foreach ($x in $cands) {
    try {
      $o = & $x.c @($x.a) --version 2>&1
      if ($LASTEXITCODE -eq 0 -and ("$o" -match "Python 3\.(1[1-9]|[2-9][0-9])")) { return $x }
    } catch { }
  }
  return $null
}
if (-not (Tem git)) { winget install --id Git.Git -e --accept-package-agreements --accept-source-agreements; AtualizaPath }
$pyInfo = AchaPython
if (-not $pyInfo) { winget install --id Python.Python.3.12 -e --accept-package-agreements --accept-source-agreements; AtualizaPath; $pyInfo = AchaPython }
if (-not (Tem git)) { throw "Instalei o Git, mas preciso que você feche esta janela e rode o instalador de novo." }
if (-not $pyInfo)  { throw "Instalei o Python, mas preciso que você feche esta janela e rode o instalador de novo." }
$py = $pyInfo.c; $pyArgs = $pyInfo.a
Write-Host ("Python OK: " + (& $py @($pyArgs) --version))

Passo "2/6  Baixando o Aeromi (o GitHub pode pedir login no navegador)"
if (Test-Path "$Destino\.git") { git -C $Destino fetch origin; git -C $Destino checkout instalador; git -C $Destino pull }
else { git clone -b instalador https://github.com/mv831215-svg/terraco $Destino }

Passo "3/6  Instalando"
if (-not (Test-Path "$Destino\.venv")) { & $py @($pyArgs) -m venv "$Destino\.venv"; if ($LASTEXITCODE -ne 0) { throw "Não consegui criar o ambiente do Python." } }
$vpy = "$Destino\.venv\Scripts\python.exe"
if (-not (Test-Path $vpy)) { throw "O ambiente do Python não foi criado. Apague a pasta $Destino\.venv e rode de novo." }
& $vpy -m pip install --quiet --upgrade pip
& $vpy -m pip install --quiet -e "$Destino\packages\pipeline" -e "$Destino\apps\agent"

Passo "4/6  Desligando a versão anterior do agente, se estiver aberta"
Get-CimInstance Win32_Process -Filter "Name like 'python%'" |
  Where-Object { $_.CommandLine -match '-m terraco_agent (app|run)' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Passo "5/6  Criando os atalhos (área de trabalho e início automático com o Windows)"
$vpyw = "$Destino\.venv\Scripts\pythonw.exe"
$shell = New-Object -ComObject WScript.Shell
function NovoAtalho($pasta, $argumentos) {
  $a = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath($pasta)) "Aeromi.lnk"))
  $a.TargetPath = $vpyw; $a.Arguments = $argumentos; $a.WorkingDirectory = $Destino; $a.Description = "Agente do Aeromi"
  $a.Save()
}
NovoAtalho "Desktop" "-m terraco_agent app --show"
NovoAtalho "Startup" "-m terraco_agent app"

Passo "6/6  Ligando o Aeromi"
$argumentos = @("-m","terraco_agent","app","--show","--panel",$Painel); if ($Simulado) { $argumentos += "--dry-run" }
Start-Process -FilePath $vpyw -ArgumentList $argumentos -WorkingDirectory $Destino
Write-Host "Pronto. O Aeromi abre sozinho junto com o Windows e pede o que precisar em janelas." -ForegroundColor Green
Write-Host "Esta janela pode ser fechada."
