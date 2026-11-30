# Terraço - instala e conecta o agente neste computador (Windows).
# Faz tudo sozinho: confere Python e Git, baixa o Terraço, instala, conecta ao painel,
# abre uma janela para você escolher a pasta das fotos e deixa o agente processando.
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

Passo "2/6  Baixando o Terraço (o GitHub pode pedir login no navegador)"
if (Test-Path "$Destino\.git") { git -C $Destino fetch origin; git -C $Destino checkout instalador; git -C $Destino pull }
else { git clone -b instalador https://github.com/mv831215-svg/terraco $Destino }

Passo "3/6  Instalando"
if (-not (Test-Path "$Destino\.venv")) { & $py @($pyArgs) -m venv "$Destino\.venv"; if ($LASTEXITCODE -ne 0) { throw "Não consegui criar o ambiente do Python." } }
$vpy = "$Destino\.venv\Scripts\python.exe"
if (-not (Test-Path $vpy)) { throw "O ambiente do Python não foi criado. Apague a pasta $Destino\.venv e rode de novo." }
& $vpy -m pip install --quiet --upgrade pip
& $vpy -m pip install --quiet -e "$Destino\packages\pipeline" -e "$Destino\apps\agent"

Passo "4/6  Conectando ao painel"
$cfgArq = Join-Path $env:APPDATA "Terraco\config.json"
$jaPareada = (Test-Path $cfgArq) -and ((Get-Content $cfgArq -Raw) -match '"agent_token":\s*"')
Write-Host "No painel da SUA conta: Máquinas > Conectar máquina. Copie o código de 6 dígitos."
if ($jaPareada) {
  Write-Host "Esta máquina já está conectada a uma conta." -ForegroundColor Yellow
  $codigo = (Read-Host "Para trocar de conta digite um código novo; para manter, só aperte Enter").Trim()
} else {
  $codigo = (Read-Host "Digite o código").Trim()
}
if ($codigo) {
  $extra = @(); if ($Simulado) { $extra += "--dry-run" }
  & $vpy -m terraco_agent pair $codigo --panel $Painel --name $env:COMPUTERNAME @extra
  if ($LASTEXITCODE -ne 0) { throw "Não consegui conectar. Gere um código novo no painel e tente de novo." }
}

Passo "5/6  Iniciando o agente em segundo plano"
$agente = Start-Process -FilePath $vpy -ArgumentList @("-m","terraco_agent","run") -WindowStyle Minimized -PassThru
Add-Type -AssemblyName System.Windows.Forms

Passo "6/6  Vigiando projetos novos (deixe esta janela aberta; Ctrl+C para parar)"
Write-Host "Crie o projeto no painel (Novo projeto). Quando ele chegar aqui, abro a janela para você escolher a pasta das fotos."
$jaPerguntei = @{}
try {
  while ($true) {
    $lista = $null
    try { $lista = (& $vpy -m terraco_agent waiting 2>$null) | ConvertFrom-Json } catch { }
    foreach ($p in @($lista)) {
      if (-not $p -or $jaPerguntei.ContainsKey($p.project_id)) { continue }
      $jaPerguntei[$p.project_id] = $true
      $d = New-Object System.Windows.Forms.FolderBrowserDialog
      $d.Description = "Escolha a pasta com as fotos do projeto: " + $p.name
      $d.ShowNewFolderButton = $false
      $dono = New-Object System.Windows.Forms.Form; $dono.TopMost = $true; $dono.ShowInTaskbar = $false
      if ($d.ShowDialog($dono) -eq "OK") {
        & $vpy -m terraco_agent folder $p.project_id $d.SelectedPath
        Write-Host ("Pasta registrada para " + $p.name + ". O processamento começa sozinho.") -ForegroundColor Green
      } else { Write-Host ("Pulei o projeto " + $p.name + " (feche e abra o instalador para escolher depois).") -ForegroundColor Yellow }
    }
    Start-Sleep -Seconds 10
  }
} finally {
  if ($agente -and -not $agente.HasExited) { Stop-Process -Id $agente.Id -Force }
}
